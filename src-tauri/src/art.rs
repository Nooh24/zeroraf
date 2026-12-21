//! Online artwork: covers and backgrounds from free sources, no account needed.
//!
//!   Steam      PC games. Steam app id from the scan, or found with the store
//!              search by title. Cover = library_600x900, background =
//!              library_hero (wide key art) and store screenshots.
//!   libretro   Console games. Scans of the real boxes (libretro-thumbnails on
//!              GitHub), matched by ROM / game name. Background = in-game snaps.
//!   SteamGridDB  Extra options when the user added a key.
//!
//! `options` lists choices for the picker; `auto_fill` applies the best match to
//! games that have no cover / background yet (runs in the background).

use crate::models::{now, ArtOption, Game};
use crate::{covers, db, paths, sgdb};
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
}

impl Kind {
    pub fn parse(s: &str) -> Kind {
        if s == "background" { Kind::Background } else { Kind::Cover }
    }
}

fn client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .user_agent("ZERORAF/0.2 (game launcher)")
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
    let want = key(term);
    let items: Vec<(u64, String)> = v["items"]
        .as_array()
        .map(|a| a.iter().filter_map(|i| Some((i["id"].as_u64()?, key(i["name"].as_str()?)))).collect())
        .unwrap_or_default();
    let mut out: Vec<u64> = items.iter().filter(|(_, k)| *k == want).map(|(id, _)| *id).collect();
    if loose {
        for (id, _) in &items {
            if !out.contains(id) && out.len() < 5 {
                out.push(*id);
            }
        }
    }
    out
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
    };
    // name key -> paths
    let mut by_key: HashMap<String, Vec<&String>> = HashMap::new();
    for p in index.iter().filter(|p| folders.iter().any(|f| p.starts_with(f))) {
        let stem = p.rsplit('/').next().unwrap_or(p).trim_end_matches(".png");
        by_key.entry(key(stem)).or_default().push(p);
    }
    for n in names(game, query) {
        let k = key(&n);
        if k.is_empty() {
            continue;
        }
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

/// Every option for the picker (cover or background), best first.
pub fn options(game: &Game, kind: Kind, sgdb_key: &str, query: Option<&str>) -> Vec<ArtOption> {
    let mut v = vec![];
    // Console games: box scans first.
    v.extend(libretro(game, query, kind));
    for (i, id) in steam_ids(game, query, true).into_iter().enumerate() {
        match kind {
            Kind::Cover => v.push(steam_cover(id)),
            Kind::Background => v.extend(steam_backgrounds(id, i == 0)),
        }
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

/// The option used when filling automatically (exact matches only).
fn best(game: &Game, kind: Kind, sgdb_key: &str) -> Vec<ArtOption> {
    let mut v = libretro(game, None, kind);
    if let Some(id) = steam_ids(game, None, false).into_iter().next() {
        match kind {
            Kind::Cover => v.push(steam_cover(id)),
            Kind::Background => v.extend(steam_backgrounds(id, false)),
        }
    }
    if v.is_empty() && !sgdb_key.trim().is_empty() {
        if let Ok(more) = sgdb::search(sgdb_key, game, None, kind) {
            v.extend(more.into_iter().take(1));
        }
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
        let _ = db::set_art_tried(&db_m.lock().unwrap(), game.id);
        if changed >= 4 {
            on_progress();
            changed = 0;
        }
    }
    on_progress();
}
