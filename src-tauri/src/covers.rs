//! Cover handling: import from file / bytes / URL, normalise to 2:3,
//! write 400 px and 1000 px thumbnails, compute dominant colours for the glow,
//! and pick up user-named files from the covers folder.
//!
//! Priority (higher wins): user/sgdb (3) > folder (2) > local launcher art (1) > none (0).

use crate::{db, paths};
use image::{imageops::FilterType, DynamicImage, GenericImageView, ImageFormat, RgbImage};
use rusqlite::Connection;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

pub const THUMB_SMALL: u32 = 400;
pub const THUMB_LARGE: u32 = 1000;

pub fn priority(source: &str) -> u8 {
    match source {
        "user" | "sgdb" => 3,
        "folder" => 2,
        "local" | "online" => 1,
        _ => 0,
    }
}

/// Normalise any image to a portrait cover of `height` px.
/// Box-like shapes (from tall Switch/PSP cases up to square CD cases) keep
/// their own proportions, the shelf crops them to its case shape. Other
/// shapes (wide banners, icons) are fitted over a blurred fill of themselves.
fn to_portrait(img: &DynamicImage, height: u32) -> RgbImage {
    let (w, h) = img.dimensions();
    let aspect = w as f32 / h as f32;
    if (0.55..=1.15).contains(&aspect) {
        let width = (height as f32 * aspect).round() as u32;
        return img.resize_exact(width.max(1), height, FilterType::Lanczos3).to_rgb8();
    }
    let width = height * 7 / 10;
    // Blurred background: blur a tiny version, then scale up (cheap and smooth).
    let bg_small = img.resize_to_fill(49, 70, FilterType::Triangle).blur(3.0);
    let mut canvas = bg_small.resize_exact(width, height, FilterType::Triangle).to_rgb8();
    // Darken the fill so the fitted image stands out.
    for p in canvas.pixels_mut() {
        for c in p.0.iter_mut() {
            *c = (*c as f32 * 0.6) as u8;
        }
    }
    let fg = img.resize(width, height, FilterType::Lanczos3).to_rgb8();
    let x = (width - fg.width()) / 2;
    let y = (height - fg.height()) / 2;
    image::imageops::overlay(&mut canvas, &fg, x as i64, y as i64);
    canvas
}

/// Dominant + secondary colour as hex strings. Colours are bucketed in a
/// coarse RGB grid; buckets are weighted by saturation so the glow picks the
/// cover's accent colour rather than a dull background.
pub fn dominant_colors(img: &DynamicImage) -> Vec<String> {
    let small = img.resize_exact(40, 60, FilterType::Triangle).to_rgb8();
    let mut buckets: HashMap<(u8, u8, u8), (f32, [f32; 3])> = HashMap::new();
    for p in small.pixels() {
        let [r, g, b] = p.0;
        let max = r.max(g).max(b) as f32 / 255.0;
        let min = r.min(g).min(b) as f32 / 255.0;
        let sat = if max > 0.0 { (max - min) / max } else { 0.0 };
        // Skip near-black / near-white pixels; they make poor glows.
        if max < 0.12 || (min > 0.92) {
            continue;
        }
        let weight = 0.15 + sat * sat * 2.0 + max * 0.3;
        let key = (r / 32, g / 32, b / 32);
        let e = buckets.entry(key).or_insert((0.0, [0.0; 3]));
        e.0 += weight;
        e.1[0] += r as f32 * weight;
        e.1[1] += g as f32 * weight;
        e.1[2] += b as f32 * weight;
    }
    let mut v: Vec<_> = buckets.into_values().collect();
    v.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    let hex = |(w, s): &(f32, [f32; 3])| format!("#{:02x}{:02x}{:02x}", (s[0] / w) as u8, (s[1] / w) as u8, (s[2] / w) as u8);
    let mut out: Vec<String> = v.iter().take(1).map(hex).collect();
    // Secondary: the next bucket that differs enough from the first.
    if let Some(first) = v.first() {
        let f = [first.1[0] / first.0, first.1[1] / first.0, first.1[2] / first.0];
        if let Some(sec) = v.iter().skip(1).find(|c| {
            let s = [c.1[0] / c.0, c.1[1] / c.0, c.1[2] / c.0];
            (f[0] - s[0]).abs() + (f[1] - s[1]).abs() + (f[2] - s[2]).abs() > 90.0
        }) {
            out.push(hex(sec));
        } else {
            // Darker variant of the dominant colour.
            out.push(format!("#{:02x}{:02x}{:02x}", (f[0] * 0.3) as u8, (f[1] * 0.3) as u8, (f[2] * 0.3) as u8));
        }
    }
    if out.is_empty() {
        out = vec!["#3a4450".into(), "#11151b".into()];
    }
    out
}

pub struct ImportedCover {
    pub full: PathBuf,
    pub thumb: PathBuf,
    pub colors: Vec<String>,
}

/// Decode, normalise and write the stored cover + both thumbnails for a game.
pub fn import_bytes(id: i64, bytes: &[u8]) -> Result<ImportedCover, String> {
    let img = image::load_from_memory(bytes).map_err(|e| format!("unsupported image: {e}"))?;
    let (w, h) = img.dimensions();
    if w < 16 || h < 16 {
        return Err("image is too small".into());
    }
    paths::ensure_dirs().map_err(|e| e.to_string())?;
    let colors = dominant_colors(&img);
    let full = paths::thumbs_dir().join(format!("{id}_{THUMB_LARGE}.jpg"));
    let thumb = paths::thumbs_dir().join(format!("{id}_{THUMB_SMALL}.jpg"));
    // 1000 px = height of the large cover (≈667×1000).
    let large = to_portrait(&img, THUMB_LARGE.min(h.max(600)));
    save_jpeg(&DynamicImage::ImageRgb8(large), &full, 90)?;
    let small = to_portrait(&img, (THUMB_SMALL * 3 / 2).min(h.max(300)));
    save_jpeg(&DynamicImage::ImageRgb8(small), &thumb, 85)?;
    // Keep the original so covers can be re-processed later.
    let _ = std::fs::write(paths::store_dir().join(format!("{id}.img")), bytes);
    Ok(ImportedCover { full, thumb, colors })
}

fn save_jpeg(img: &DynamicImage, path: &Path, quality: u8) -> Result<(), String> {
    let file = std::fs::File::create(path).map_err(|e| e.to_string())?;
    let mut w = std::io::BufWriter::new(file);
    let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut w, quality);
    img.write_with_encoder(enc).map_err(|e| e.to_string())
}

/// Does the game keep the cover it has? A box found online also stays when
/// the store's own picture (Steam's library art) comes by on the next scan,
/// and a cover found online when another one is found at the same time.
fn keeps(conn: &Connection, id: i64, source: &str, origin: &str) -> Result<bool, String> {
    let (cur, cur_origin) = db::cover_state(conn, id)?;
    Ok(priority(source) < priority(&cur)
        || (source == cur && (source == "online" || origin == cur_origin))
        || (source == "local" && cur == "online" && (is_box_scan(&cur_origin) || !crate::wraps::box_console(&cur_origin).is_empty())))
}

/// Import and record in the DB if `source` has at least the current priority.
pub fn apply(conn: &Connection, id: i64, bytes: &[u8], source: &str, origin: &str, force: bool) -> Result<bool, String> {
    if !force && keeps(conn, id, source, origin)? {
        return Ok(false);
    }
    let c = import_bytes(id, bytes)?;
    db::set_cover(
        conn,
        id,
        Some(&c.full.to_string_lossy()),
        Some(&c.thumb.to_string_lossy()),
        source,
        origin,
        &c.colors,
    )?;
    Ok(true)
}

pub fn apply_path(conn: &Connection, id: i64, path: &Path, source: &str, force: bool) -> Result<bool, String> {
    let origin = origin_of(path);
    if !force && keeps(conn, id, source, &origin)? {
        return Ok(false);
    }
    let bytes = std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
    apply(conn, id, &bytes, source, &origin, true)
}

/// Path + modification time, so a replaced file is picked up again.
fn origin_of(path: &Path) -> String {
    let mtime = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{}|{}", path.display(), mtime)
}

pub fn clear(conn: &Connection, id: i64) -> Result<(), String> {
    for p in [
        paths::thumbs_dir().join(format!("{id}_{THUMB_LARGE}.jpg")),
        paths::thumbs_dir().join(format!("{id}_{THUMB_SMALL}.jpg")),
        paths::store_dir().join(format!("{id}.img")),
    ] {
        let _ = std::fs::remove_file(p);
    }
    // "cleared" has the user priority so folder/local covers don't immediately return.
    db::set_cover(conn, id, None, None, "user", "cleared", &[])
}

/// Drop a cover and box sides that were found automatically, so better ones
/// can be looked for.
pub fn forget(conn: &Connection, id: i64) -> Result<(), String> {
    for p in [
        paths::thumbs_dir().join(format!("{id}_{THUMB_LARGE}.jpg")),
        paths::thumbs_dir().join(format!("{id}_{THUMB_SMALL}.jpg")),
        paths::store_dir().join(format!("{id}.img")),
        paths::back_dir().join(format!("{id}.jpg")),
        paths::back_dir().join(format!("{id}_spine.jpg")),
    ] {
        let _ = std::fs::remove_file(p);
    }
    if !paths::is_own_disc(id) {
        crate::art::clear_disc(id);
    }
    db::set_cover(conn, id, None, None, "none", "", &[])
}

/// How the app names itself to the picture sites.
pub const USER_AGENT: &str = concat!("ARCADE-NH/", env!("CARGO_PKG_VERSION"), " (game launcher)");

/// Is this cover a scan of the real box (from where it was downloaded)?
pub fn is_box_scan(origin: &str) -> bool {
    origin.starts_with("wrap") || ["/xlenore/", "/libretro-thumbnails/", "launchbox-app.com", "gametdb.com", "/aldostools/", "/OPLM_ART"].iter().any(|s| origin.contains(s))
}

/// Download an image (user-initiated: pasted URL or a SteamGridDB pick).
pub fn download(url: &str) -> Result<Vec<u8>, String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("only http(s) URLs are supported".into());
    }
    let client = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client.get(url).send().map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    let bytes = resp.bytes().map_err(|e| e.to_string())?;
    if bytes.len() > 40 * 1024 * 1024 {
        return Err("image is larger than 40 MB".into());
    }
    Ok(bytes.to_vec())
}

// ---------------------------------------------------------------------------
// covers\<Game Name>.png|jpg|webp naming convention

/// Lower-case alphanumerics only: "Half-Life: 2™" -> "halflife2".
pub fn slug(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

/// Map of slug -> file for every image directly inside covers\.
pub fn folder_covers() -> HashMap<String, PathBuf> {
    let mut map = HashMap::new();
    if let Ok(rd) = std::fs::read_dir(paths::covers_dir()) {
        for entry in rd.flatten() {
            let p = entry.path();
            if !p.is_file() {
                continue;
            }
            let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp") {
                continue;
            }
            if let Some(stem) = p.file_stem().and_then(|s| s.to_str()) {
                map.insert(slug(stem), p.clone());
            }
        }
    }
    map
}

/// Apply folder covers to every game whose title (or source id) matches.
pub fn apply_folder_covers(conn: &Connection) -> Result<usize, String> {
    let map = folder_covers();
    if map.is_empty() {
        return Ok(0);
    }
    let games = db::list_games(conn)?;
    let mut n = 0;
    for g in games {
        let file = map.get(&slug(&g.title)).or_else(|| map.get(&slug(&g.source_id)));
        if let Some(f) = file {
            match apply_path(conn, g.id, f, "folder", false) {
                Ok(true) => n += 1,
                Ok(false) => {}
                Err(e) => log::warn!("folder cover for {}: {e}", g.title),
            }
        }
    }
    Ok(n)
}

/// Colours from an icon image (for the generated cover of games without art).
pub fn icon_colors(path: &Path) -> Option<Vec<String>> {
    let img = image::open(path).ok()?;
    Some(dominant_colors(&img))
}

/// Read a cover format from bytes, used to validate clipboard data quickly.
#[allow(dead_code)]
pub fn guess_format(bytes: &[u8]) -> Option<ImageFormat> {
    image::guess_format(bytes).ok()
}
