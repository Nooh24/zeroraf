//! Online artwork: covers and backgrounds from free sources, no account needed.
//!
//!   Steam      PC games. Steam app id from the scan, or found with the store
//!              search by title. Cover = library_600x900, background =
//!              library_hero (wide key art) and store screenshots.
//!   libretro   Console games. Scans of the real boxes (libretro-thumbnails on
//!              GitHub), matched by ROM / game name. Background = in-game snaps.
//!   LaunchBox  Console and PC games: box front / back scans, fan-art
//!              backgrounds and screenshots (gamesdb.launchbox-app.com).
//!   SteamGridDB  Extra options when the user added a key.
//!
//! Names are matched loosely (`similarity`): punctuation, "the", ™/®, regions
//! in brackets and roman vs. arabic numbers don't matter, but a different
//! sequel number does.
//!
//! `options` lists choices for the picker; `auto_fill` applies the best match to
//! games that have no cover / background yet (runs in the background).

use crate::models::{now, ArtOption, Game};
use crate::{covers, db, launchbox, paths, sgdb};
use launchbox::ImgKind;
use rusqlite::Connection;
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Cover,
    Background,
    Back,
}

impl Kind {
    pub fn parse(s: &str) -> Kind {
        match s {
            "background" => Kind::Background,
            "back" => Kind::Back,
            _ => Kind::Cover,
        }
    }
}

/// Minimum similarity to apply art automatically (the picker shows less exact
/// matches too).
pub const AUTO_MATCH: f32 = 0.82;

/// Words of a title for matching: lower-case, brackets dropped, roman numbers
/// as digits, "the" / "edition"-style noise removed.
fn words(name: &str) -> Vec<String> {
    let mut s = String::new();
    let mut depth = 0;
    for c in name.chars() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth = (depth - 1).max(0),
            _ if depth == 0 => s.push(c),
            _ => {}
        }
    }
    let s = s.to_lowercase().replace('&', " and ").replace(['™', '®', '©'], "");
    s.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(|w| match w {
            "ii" => "2", "iii" => "3", "iv" => "4", "vi" => "6", "vii" => "7", "viii" => "8", "ix" => "9", "x" => "10",
            w => w,
        }.to_string())
        .filter(|w| !matches!(w.as_str(), "the" | "a" | "of" | "edition" | "definitive" | "remastered" | "goty" | "deluxe" | "complete"))
        .collect()
}

/// How alike two game names are, 0..1. A different number (sequel) halves it.
pub fn similarity(a: &str, b: &str) -> f32 {
    let (wa, wb) = (words(a), words(b));
    if wa.is_empty() || wb.is_empty() {
        return 0.0;
    }
    if wa.concat() == wb.concat() {
        return 1.0;
    }
    let nums = |w: &[String]| -> Vec<String> { w.iter().filter(|x| x.chars().all(|c| c.is_ascii_digit())).cloned().collect() };
    let common = wa.iter().filter(|w| wb.contains(w)).count() as f32;
    let mut score = 2.0 * common / (wa.len() + wb.len()) as f32;
    // "Halo Reach" vs "Halo: Reach - Game of the Year": all of one inside the other.
    let (short, long) = if wa.len() <= wb.len() { (&wa, &wb) } else { (&wb, &wa) };
    if short.len() >= 2 && short.iter().all(|w| long.contains(w)) {
        score = score.max(0.85);
    }
    if nums(&wa) != nums(&wb) {
        score *= 0.5;
    }
    score
}

fn client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .user_agent(covers::USER_AGENT)
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|e| e.to_string())
}

fn get_json(url: &str) -> Result<Value, String> {
    let resp = client()?.get(url).send().map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    resp.json().map_err(|e| e.to_string())
}

fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// "God of War II (USA) [!]" -> "godofwarii"
fn key(name: &str) -> String {
    let mut s = String::new();
    let mut depth = 0;
    for c in name.chars() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth = (depth - 1).max(0),
            _ if depth == 0 => s.push(c),
            _ => {}
        }
    }
    covers::slug(&s.replace("&", "and"))
}

/// Names to try for a game: the user's query, the title, and the ROM file name.
fn names(game: &Game, query: Option<&str>) -> Vec<String> {
    let mut v = vec![];
    if let Some(q) = query.map(str::trim).filter(|q| !q.is_empty()) {
        v.push(q.to_string());
    }
    v.push(game.title.clone());
    if !game.rom_path.is_empty() {
        if let Some(stem) = std::path::Path::new(&game.rom_path).file_stem() {
            v.push(stem.to_string_lossy().to_string());
        }
    }
    v.dedup();
    v
}

// ---------------------------------------------------------------------------
// Steam

fn is_pc(game: &Game) -> bool {
    game.platform == "pc" && !game.source.starts_with("emu:")
}

/// Steam app ids for a game. `loose`: also accept close (not exact) name matches
/// (the picker shows them; automatic filling only takes exact ones).
fn steam_ids(game: &Game, query: Option<&str>, loose: bool) -> Vec<u64> {
    let user_query = query.map(str::trim).filter(|q| !q.is_empty());
    if game.source == "steam" && user_query.is_none() {
        if let Ok(id) = game.source_id.parse() {
            return vec![id];
        }
    }
    if !is_pc(game) && user_query.is_none() {
        return vec![];
    }
    let term = user_query.unwrap_or(&game.title);
    let url = format!("https://store.steampowered.com/api/storesearch/?term={}&l=english&cc=US", encode(term));
    let Ok(v) = get_json(&url) else { return vec![] };
    let mut items: Vec<(u64, f32)> = v["items"]
        .as_array()
        .map(|a| a.iter().filter_map(|i| Some((i["id"].as_u64()?, similarity(term, i["name"].as_str()?)))).collect())
        .unwrap_or_default();
    items.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let min = if loose { 0.0 } else { AUTO_MATCH };
    items.into_iter().filter(|(_, s)| *s >= min).take(if loose { 5 } else { 1 }).map(|(id, _)| id).collect()
}

fn steam_cover(id: u64) -> ArtOption {
    let base = format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}");
    ArtOption {
        url: format!("{base}/library_600x900_2x.jpg"),
        thumb: format!("{base}/library_600x900.jpg"),
        width: 600,
        height: 900,
        source: "Steam".into(),
    }
}

fn steam_backgrounds(id: u64, with_screens: bool) -> Vec<ArtOption> {
    let base = format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}");
    let mut v = vec![ArtOption {
        url: format!("{base}/library_hero.jpg"),
        thumb: format!("{base}/library_hero.jpg"),
        width: 1920,
        height: 620,
        source: "Steam".into(),
    }];
    if with_screens {
        if let Ok(d) = get_json(&format!("https://store.steampowered.com/api/appdetails?appids={id}&l=english")) {
            if let Some(shots) = d[id.to_string()]["data"]["screenshots"].as_array() {
                for s in shots.iter().take(8) {
                    if let (Some(full), Some(th)) = (s["path_full"].as_str(), s["path_thumbnail"].as_str()) {
                        v.push(ArtOption { url: full.into(), thumb: th.into(), width: 1920, height: 1080, source: "Steam".into() });
                    }
                }
            }
        }
    }
    v
}

// ---------------------------------------------------------------------------
// libretro-thumbnails (GitHub)

fn libretro_repo(platform: &str) -> Option<&'static str> {
    Some(match platform {
        "ps1" => "Sony_-_PlayStation",
        "ps2" => "Sony_-_PlayStation_2",
        "ps3" => "Sony_-_PlayStation_3",
        "ps4" => "Sony_-_PlayStation_4",
        "psp" => "Sony_-_PlayStation_Portable",
        "vita" => "Sony_-_PlayStation_Vita",
        "xbox" => "Microsoft_-_Xbox",
        "x360" => "Microsoft_-_Xbox_360",
        "gamecube" => "Nintendo_-_GameCube",
        "wii" => "Nintendo_-_Wii",
        "wiiu" => "Nintendo_-_Wii_U",
        "3ds" => "Nintendo_-_Nintendo_3DS",
        "nds" => "Nintendo_-_Nintendo_DS",
        "gba" => "Nintendo_-_Game_Boy_Advance",
        "gb" => "Nintendo_-_Game_Boy",
        "snes" => "Nintendo_-_Super_Nintendo_Entertainment_System",
        "nes" => "Nintendo_-_Nintendo_Entertainment_System",
        "n64" => "Nintendo_-_Nintendo_64",
        "genesis" => "Sega_-_Mega_Drive_-_Genesis",
        "saturn" => "Sega_-_Saturn",
        "dreamcast" => "Sega_-_Dreamcast",
        _ => return None,
    })
}

/// PS1 / PS2 front covers named by serial (xlenore's psx-covers / ps2-covers
/// on GitHub, the same ones the PCSX2 and DuckStation cover downloaders use).
pub fn serial_cover(game: &Game) -> Vec<ArtOption> {
    if game.platform == "ps3" {
        let s: String = game.serial.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_ascii_uppercase();
        if s.len() != 9 {
            return vec![];
        }
        let url = format!("https://raw.githubusercontent.com/aldostools/resources/master/COV/{s}.JPG");
        return vec![ArtOption { thumb: url.clone(), url, width: 0, height: 0, source: "serial".into() }];
    }
    let repo = match game.platform.as_str() {
        "ps2" => "ps2-covers",
        "ps1" => "psx-covers",
        _ => return vec![],
    };
    let s = game.serial.trim().to_ascii_uppercase();
    if !regex::Regex::new(r"^[A-Z]{4}-\d{5}$").unwrap().is_match(&s) {
        return vec![];
    }
    let url = format!("https://raw.githubusercontent.com/xlenore/{repo}/main/covers/default/{s}.jpg");
    vec![ArtOption { thumb: url.clone(), url, width: 0, height: 0, source: "serial".into() }]
}

/// File list of one repo (Named_Boxarts / Named_Snaps / Named_Titles),
/// cached on disk for two weeks: the GitHub API allows 60 calls an hour.
fn libretro_index(repo: &str) -> Result<Vec<String>, String> {
    static LOCK: Mutex<()> = Mutex::new(());
    let _g = LOCK.lock().unwrap();
    let dir = paths::data_dir().join("cache").join("libretro");
    let file = dir.join(format!("{repo}.txt"));
    let fresh = std::fs::metadata(&file)
        .and_then(|m| m.modified())
        .map(|t| t.elapsed().map(|e| e < Duration::from_secs(14 * 86400)).unwrap_or(false))
        .unwrap_or(false);
    if fresh {
        if let Ok(s) = std::fs::read_to_string(&file) {
            return Ok(s.lines().map(String::from).collect());
        }
    }
    let v = get_json(&format!("https://api.github.com/repos/libretro-thumbnails/{repo}/git/trees/master?recursive=1"))?;
    let list: Vec<String> = v["tree"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|e| e["path"].as_str())
                .filter(|p| p.ends_with(".png") && (p.starts_with("Named_Boxarts/") || p.starts_with("Named_Snaps/") || p.starts_with("Named_Titles/")))
                .map(String::from)
                .collect()
        })
        .unwrap_or_default();
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::write(&file, list.join("\n"));
    Ok(list)
}

fn region_rank(name: &str) -> u8 {
    if name.contains("(USA") { 0 } else if name.contains("(World") { 1 } else if name.contains("Europe") { 2 } else { 3 }
}

fn libretro(game: &Game, query: Option<&str>, kind: Kind) -> Vec<ArtOption> {
    let Some(repo) = libretro_repo(&game.platform) else { return vec![] };
    let Ok(index) = libretro_index(repo) else { return vec![] };
    let folders: &[&str] = match kind {
        Kind::Cover => &["Named_Boxarts/"],
        Kind::Background => &["Named_Snaps/", "Named_Titles/"],
        Kind::Back => return vec![],
    };
    // name key -> paths
    let mut by_key: HashMap<String, Vec<&String>> = HashMap::new();
    for p in index.iter().filter(|p| folders.iter().any(|f| p.starts_with(f))) {
        let stem = p.rsplit('/').next().unwrap_or(p).trim_end_matches(".png");
        by_key.entry(key(stem)).or_default().push(p);
    }
    // Exact name first, then the closest name (no-intro names have regions,
    // subtitles and articles written differently from store titles).
    let mut hit: Option<String> = None;
    for n in names(game, query) {
        let k = key(&n);
        if !k.is_empty() && by_key.contains_key(&k) {
            hit = Some(k);
            break;
        }
    }
    if hit.is_none() {
        let mut best_score = AUTO_MATCH;
        let mut stems: HashMap<String, &str> = HashMap::new();
        for p in by_key.values().flatten() {
            let stem = p.rsplit('/').next().unwrap_or(p).trim_end_matches(".png");
            stems.entry(key(stem)).or_insert(stem);
        }
        for n in names(game, query) {
            for (k, stem) in &stems {
                let s = similarity(&n, stem);
                if s > best_score {
                    best_score = s;
                    hit = Some(k.clone());
                }
            }
        }
    }
    if let Some(k) = hit {
        if let Some(found) = by_key.get(&k) {
            let mut found = found.clone();
            found.sort_by_key(|p| (folders.iter().position(|f| p.starts_with(f)).unwrap_or(9), region_rank(p)));
            return found
                .into_iter()
                .take(8)
                .map(|p| {
                    let url = format!("https://raw.githubusercontent.com/libretro-thumbnails/{repo}/master/{}", encode(p));
                    ArtOption { thumb: url.clone(), url, width: 0, height: 0, source: "libretro".into() }
                })
                .collect();
        }
    }
    vec![]
}

// ---------------------------------------------------------------------------

/// LaunchBox images of the best matching game(s) for one kind.
fn launchbox_opts(game: &Game, query: Option<&str>, kind: Kind, loose: bool) -> Vec<ArtOption> {
    let title = query.map(str::trim).filter(|q| !q.is_empty()).unwrap_or(&game.title);
    let found = launchbox::find(title, &game.platform);
    let kinds: &[ImgKind] = match kind {
        Kind::Cover => &[ImgKind::Front, ImgKind::FrontReconstructed],
        Kind::Background => &[ImgKind::Fanart, ImgKind::Screenshot, ImgKind::TitleScreen],
        Kind::Back => &[ImgKind::Back],
    };
    let mut v = vec![];
    let take = if loose { 3 } else { 1 };
    for (score, g) in found.into_iter().take(take) {
        if !loose && score < AUTO_MATCH {
            break;
        }
        let Ok(imgs) = launchbox::images(&g.id) else { continue };
        for img in launchbox::pick(&imgs, kinds).into_iter().take(if loose { 10 } else { 3 }) {
            v.push(ArtOption { thumb: img.url.clone(), url: img.url, width: 0, height: 0, source: "LaunchBox".into() });
        }
    }
    v
}

/// Every option for the picker (cover, background or back), best first.
pub fn options(game: &Game, kind: Kind, sgdb_key: &str, query: Option<&str>) -> Vec<ArtOption> {
    let mut v = vec![];
    if kind == Kind::Back {
        return launchbox_opts(game, query, kind, true);
    }
    let pc = is_pc(game);
    // PC games: Steam art first. Consoles: box scans first.
    if pc {
        for (i, id) in steam_ids(game, query, true).into_iter().enumerate() {
            match kind {
                Kind::Cover => v.push(steam_cover(id)),
                _ => v.extend(steam_backgrounds(id, i == 0)),
            }
        }
    }
    if kind == Kind::Cover {
        v.extend(serial_cover(game));
        v.extend(libretro(game, query, kind));
    }
    v.extend(launchbox_opts(game, query, kind, true));
    if !pc {
        for (i, id) in steam_ids(game, query, true).into_iter().enumerate() {
            match kind {
                Kind::Cover => v.push(steam_cover(id)),
                _ => v.extend(steam_backgrounds(id, i == 0)),
            }
        }
    }
    if kind == Kind::Background {
        v.extend(libretro(game, query, kind));
    }
    if !sgdb_key.trim().is_empty() {
        if let Ok(more) = sgdb::search(sgdb_key, game, query, kind) {
            v.extend(more);
        }
    }
    let mut seen = std::collections::HashSet::new();
    v.retain(|o| seen.insert(o.url.clone()));
    v
}

/// The options tried, in order, when filling automatically (close matches only).
fn best(game: &Game, kind: Kind, sgdb_key: &str) -> Vec<ArtOption> {
    let mut v = vec![];
    let steam = || -> Vec<ArtOption> {
        match steam_ids(game, None, false).into_iter().next() {
            Some(id) if kind == Kind::Cover => vec![steam_cover(id)],
            Some(id) => steam_backgrounds(id, false),
            None => vec![],
        }
    };
    if is_pc(game) {
        v.extend(steam());
        v.extend(launchbox_opts(game, None, kind, false));
    } else {
        if kind == Kind::Cover {
            v.extend(serial_cover(game));
            v.extend(libretro(game, None, kind));
        }
        v.extend(launchbox_opts(game, None, kind, false));
    }
    if !sgdb_key.trim().is_empty() {
        if let Ok(more) = sgdb::search(sgdb_key, game, None, kind) {
            v.extend(more.into_iter().take(1));
        }
    }
    // Low-resolution in-game snaps only when nothing better exists.
    if kind == Kind::Background {
        v.extend(libretro(game, None, kind).into_iter().take(1));
    }
    v
}

/// Store a background image: resized to at most 2560 px wide.
pub fn import_background(id: i64, bytes: &[u8]) -> Result<PathBuf, String> {
    let img = image::load_from_memory(bytes).map_err(|e| format!("unsupported image: {e}"))?;
    paths::ensure_dirs().map_err(|e| e.to_string())?;
    let img = if img.width() > 2560 { img.resize(2560, 2560, image::imageops::FilterType::Lanczos3) } else { img };
    let dest = paths::bg_dir().join(format!("{id}.jpg"));
    let file = std::fs::File::create(&dest).map_err(|e| e.to_string())?;
    let mut w = std::io::BufWriter::new(file);
    let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut w, 88);
    image::DynamicImage::ImageRgb8(img.to_rgb8()).write_with_encoder(enc).map_err(|e| e.to_string())?;
    Ok(dest)
}

/// Save the back of the box as covers\_back\<id>.jpg (at most 1400 px tall).
pub fn apply_back(conn: &Connection, id: i64, bytes: &[u8]) -> Result<(), String> {
    let img = image::load_from_memory(bytes).map_err(|e| format!("الصورة غير صالحة: {e}"))?;
    paths::ensure_dirs().map_err(|e| e.to_string())?;
    let img = if img.height() > 1400 { img.resize(4000, 1400, image::imageops::FilterType::Lanczos3) } else { img };
    let dest = paths::back_dir().join(format!("{id}.jpg"));
    let file = std::fs::File::create(&dest).map_err(|e| e.to_string())?;
    let mut w = std::io::BufWriter::new(file);
    let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut w, 90);
    image::DynamicImage::ImageRgb8(img.to_rgb8()).write_with_encoder(enc).map_err(|e| e.to_string())?;
    db::touch(conn, id)
}

/// Where the spine sits in a full cover (back | spine | front, left to
/// right) of `w` x `h`: (front width, spine width). DVD, Blu-ray, Switch, DS
/// and 3DS inserts all give the spine about 5.1% of the width.
pub fn wrap_split(w: u32, _h: u32) -> (u32, u32) {
    let spine = (w as f32 * 0.051).round().max(1.0) as u32;
    let front = (w - spine) / 2;
    (front, w - front * 2)
}

/// Save the spine of the box as covers\_back\<id>_spine.jpg.
pub fn apply_spine(id: i64, img: &image::DynamicImage) -> Result<(), String> {
    // Some spine scans lie on their side.
    let img = if img.width() > img.height() { img.rotate90() } else { img.clone() };
    let img = if img.height() > 1400 { img.resize(400, 1400, image::imageops::FilterType::Lanczos3) } else { img };
    paths::ensure_dirs().map_err(|e| e.to_string())?;
    let file = std::fs::File::create(paths::back_dir().join(format!("{id}_spine.jpg"))).map_err(|e| e.to_string())?;
    let mut w = std::io::BufWriter::new(file);
    let jpg = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut w, 90);
    image::DynamicImage::ImageRgb8(img.to_rgb8()).write_with_encoder(jpg).map_err(|e| e.to_string())
}

/// A full cover: the picture is wrapped around the box as one piece (its
/// right part on the front, the middle strip on the spine, the left part on
/// the back). `front` false leaves the current front as it is.
pub fn apply_wrap(conn: &Connection, id: i64, bytes: &[u8], source: &str, front: bool) -> Result<(), String> {
    let img = image::load_from_memory(bytes).map_err(|e| format!("الصورة غير صالحة: {e}"))?;
    let (w, h) = (img.width(), img.height());
    if (w as f32) < h as f32 * 1.1 {
        return Err("هذه ليست صورة غلاف كامل: الغلاف الكامل أعرض من طوله (خلف + جنب + أمام).".into());
    }
    let (face_w, spine) = wrap_split(w, h);
    let enc = |part: image::DynamicImage| -> Result<Vec<u8>, String> {
        let mut out = std::io::Cursor::new(Vec::new());
        part.write_to(&mut out, image::ImageFormat::Png).map_err(|e| e.to_string())?;
        Ok(out.into_inner())
    };
    if front {
        crate::covers::apply(conn, id, &enc(img.crop_imm(w - face_w, 0, face_w, h))?, source, "wrap", true)?;
    }
    apply_back(conn, id, &enc(img.crop_imm(0, 0, face_w, h))?)?;
    apply_spine(id, &img.crop_imm(face_w, 0, spine, h))?;
    db::touch(conn, id)
}

pub fn apply_background(conn: &Connection, id: i64, bytes: &[u8], source: &str) -> Result<(), String> {
    let dest = import_background(id, bytes)?;
    db::set_background(conn, id, Some(&dest.to_string_lossy()), source)
}

/// Fill missing covers / backgrounds from the online sources. Each game is
/// tried at most once a week; user choices are never replaced.
pub fn auto_fill(db_m: &Mutex<Connection>, on_progress: &dyn Fn()) {
    let (settings, queue) = {
        let conn = db_m.lock().unwrap();
        (db::get_settings(&conn), db::art_queue(&conn, now() - 7 * 86400).unwrap_or_default())
    };
    if !settings.auto_art {
        return;
    }
    let mut changed = 0;
    for (game, need_cover, need_bg) in queue {
        if need_cover {
            for opt in best(&game, Kind::Cover, &settings.sgdb_key) {
                let Ok(bytes) = covers::download(&opt.url) else { continue };
                let conn = db_m.lock().unwrap();
                if covers::apply(&conn, game.id, &bytes, "online", &opt.url, false).unwrap_or(false) {
                    changed += 1;
                    break;
                }
            }
        }
        if need_bg {
            for opt in best(&game, Kind::Background, &settings.sgdb_key) {
                let Ok(bytes) = covers::download(&opt.url) else { continue };
                let conn = db_m.lock().unwrap();
                if apply_background(&conn, game.id, &bytes, "online").is_ok() {
                    changed += 1;
                    break;
                }
            }
        }
        // LaunchBox also has the back of the box: fill it when it's missing.
        if crate::paths::back_cover(game.id).is_none() {
            for opt in launchbox_opts(&game, None, Kind::Back, false).into_iter().take(1) {
                if let Ok(bytes) = covers::download(&opt.url) {
                    let conn = db_m.lock().unwrap();
                    if apply_back(&conn, game.id, &bytes).is_ok() {
                        changed += 1;
                    }
                }
            }
        }
        let _ = db::set_art_tried(&db_m.lock().unwrap(), game.id);
        if changed >= 4 {
            on_progress();
            changed = 0;
        }
    }
    on_progress();
}
