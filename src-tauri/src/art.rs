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
use crate::{covers, db, launchbox, paths, sgdb, wraps};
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
    /// The disc, or the cartridge.
    Disc,
    Spine,
}

impl Kind {
    pub fn parse(s: &str) -> Kind {
        match s {
            "background" => Kind::Background,
            "back" => Kind::Back,
            "disc" => Kind::Disc,
            "spine" => Kind::Spine,
            _ => Kind::Cover,
        }
    }
}

/// Minimum similarity to apply art automatically (the picker shows less exact
/// matches too).
pub const AUTO_MATCH: f32 = 0.82;

/// "Zelda: Nintendo Switch 2 Edition + Extra Story" is Zelda on that console:
/// its name ends before the console's, and what was added stands after it.
fn before_console(name: &str) -> &str {
    let low = name.to_ascii_lowercase(); // (the same length as the name)
    for c in ["nintendo switch 2 edition", "nintendo switch edition"] {
        if let Some(i) = low.find(c).filter(|i| *i > 0) {
            let rest = name[i + c.len()..].trim_start();
            if rest.is_empty() || rest.starts_with(['+', '(', '[']) {
                return &name[..i];
            }
        }
    }
    name
}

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
    let s = before_console(&s).to_lowercase().replace('&', " and ").replace(['™', '®', '©'], "");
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

/// Words that name an edition, not another game.
const EDITIONS: [&str; 22] = [
    "ultimate", "gold", "standard", "premium", "enhanced", "legacy", "special", "collectors", "legendary", "anniversary", "digital", "hd", "bundle",
    "directors", "director", "cut", "pc", "windows", "steam", "launch", "limited", "remaster",
];

/// Edition words that count even without "Edition" after them. (Not "Gold" or
/// "Anniversary": "Tomb Raider: Anniversary" is a game of its own.)
const ALWAYS_EDITIONS: [&str; 9] = ["enhanced", "legacy", "directors", "director", "cut", "pc", "windows", "steam", "remaster"];

/// Title words with edition names and publisher prefixes taken out.
fn core_words(name: &str) -> Vec<String> {
    let low: String = before_console(name).to_lowercase().chars().filter(|c| !matches!(c, '’' | '\'')).map(plain_letter).collect();
    let low = low.replace("game of the year", "").replace(" for windows", "").replace("tom clancys", "").replace("sid meiers", "");
    // "Minecraft: PlayStation 4 Edition" is Minecraft.
    let low = ["playstation 5", "playstation 4", "playstation 3", "xbox one", "xbox 360"].iter().fold(low, |s, c| s.replace(&format!("{c} edition"), ""));
    let edition = |w: &str| if low.contains("edition") { EDITIONS.contains(&w) } else { ALWAYS_EDITIONS.contains(&w) };
    let all = words(&low);
    let kept: Vec<String> = all.iter().filter(|w| !edition(w)).map(|w| if w == "v" { "5".into() } else { w.clone() }).collect();
    if kept.is_empty() { all } else { kept }
}

fn plain_letter(c: char) -> char {
    match c {
        'à'..='å' | 'ā' => 'a',
        'ç' => 'c',
        'è'..='ë' | 'ē' => 'e',
        'ì'..='ï' => 'i',
        'ñ' => 'n',
        'ò'..='ö' | 'ø' | 'ō' => 'o',
        'ù'..='ü' | 'ū' => 'u',
        c => c,
    }
}

/// A year in brackets: "Dead Space (2008)" is not the new "Dead Space".
fn bracket_year(name: &str) -> Option<String> {
    name.split(['(', '[']).skip(1).filter_map(|p| p.split([')', ']']).next()).flat_map(|p| p.split(|c: char| !c.is_alphanumeric())).find(|w| {
        w.len() == 4 && w.parse::<u32>().is_ok_and(|y| (1970..2100).contains(&y))
    }).map(str::to_string)
}

/// Are these two names the same game? Only the edition may differ: "Call of
/// Duty" is not "Call of Duty: Black Ops". Used wherever art is applied
/// without asking, so no game ever gets another game's cover.
pub fn same_game(a: &str, b: &str) -> bool {
    if bracket_year(a) != bracket_year(b) {
        return false;
    }
    let (a, b) = (core_words(a).concat(), core_words(b).concat());
    !a.is_empty() && a == b
}

/// The name without edition words, to search for.
pub fn plain_title(name: &str) -> String {
    let drop = |w: &str| {
        let w: String = w.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect();
        EDITIONS.contains(&w.as_str()) || matches!(w.as_str(), "edition" | "definitive" | "remastered" | "goty" | "deluxe" | "complete")
    };
    let name = before_console(name).replace(['™', '®', '©'], "").replace("Game of the Year", "").replace(" for Windows", "");
    name.split_whitespace().filter(|w| !drop(w)).collect::<Vec<_>>().join(" ").trim_matches([' ', '-', ':', '–']).to_string()
}

fn client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .user_agent(covers::USER_AGENT)
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|e| e.to_string())
}

pub fn get_json(url: &str) -> Result<Value, String> {
    let resp = client()?.get(url).send().map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    resp.json().map_err(|e| e.to_string())
}

pub fn encode(s: &str) -> String {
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

pub fn is_pc(game: &Game) -> bool {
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
        .map(|a| a.iter().filter_map(|i| {
            let name = i["name"].as_str()?;
            (loose || same_game(term, name)).then(|| i["id"].as_u64().map(|id| (id, similarity(term, name))))?
        }).collect())
        .unwrap_or_default();
    items.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    items.into_iter().take(if loose { usize::MAX } else { 1 }).map(|(id, _)| id).collect()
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

fn libretro(game: &Game, query: Option<&str>, kind: Kind, loose: bool) -> Vec<ArtOption> {
    let Some(repo) = libretro_repo(&game.platform) else { return vec![] };
    let Ok(index) = libretro_index(repo) else { return vec![] };
    let folders: &[&str] = match kind {
        Kind::Cover => &["Named_Boxarts/"],
        Kind::Background => &["Named_Snaps/", "Named_Titles/"],
        Kind::Back | Kind::Disc | Kind::Spine => return vec![],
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
                if s > best_score && (loose || same_game(&n, stem)) {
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

fn lb_kinds(kind: Kind) -> &'static [ImgKind] {
    match kind {
        Kind::Cover => &[ImgKind::Front, ImgKind::FrontReconstructed],
        Kind::Background => &[ImgKind::Fanart, ImgKind::Screenshot, ImgKind::TitleScreen],
        Kind::Back => &[ImgKind::Back],
        Kind::Disc => &[ImgKind::Disc, ImgKind::Cart],
        Kind::Spine => &[ImgKind::Spine],
    }
}

/// LaunchBox images of exactly this game on its own platform.
pub fn launchbox_exact(game: &Game, kind: Kind) -> Vec<ArtOption> {
    let Some((_, g)) = launchbox::find(&game.title, &game.platform).into_iter().find(|(_, g)| same_game(&game.title, &g.title)) else { return vec![] };
    let imgs = launchbox::images(&g.id).unwrap_or_default();
    launchbox::pick(&imgs, lb_kinds(kind)).into_iter().take(3).map(|i| lb_option(i.url, &g)).collect()
}

pub fn lb_option(url: String, g: &launchbox::LbGame) -> ArtOption {
    ArtOption { thumb: url.clone(), url, width: 0, height: 0, source: format!("{} · {}", g.title, g.platform) }
}

/// Games looked up on LaunchBox for one page of the picker.
pub const PAGE: usize = 8;

/// The game as it would be on another console, to look up that one's covers.
pub fn on_console(game: &Game, console: &str) -> Game {
    let mut g = game.clone();
    if g.platform != console {
        (g.platform, g.serial) = (console.into(), String::new());
    }
    (g.box_case, g.box_from) = Default::default();
    g
}

/// One page of LaunchBox games for the picker, with their images; None past
/// the end. There is no limit on how far it goes. The console whose box the
/// game is in comes first (`only`: no other one).
pub fn lb_page(game: &Game, query: Option<&str>, page: usize, only: bool) -> Option<Vec<(launchbox::LbGame, Vec<launchbox::LbImage>)>> {
    let title = query.map(str::trim).filter(|q| !q.is_empty()).unwrap_or(&game.title);
    let games: Vec<_> = launchbox::everything(title, crate::contents::shown_platform(game), only).into_iter().skip(page * PAGE).take(PAGE).collect();
    if games.is_empty() {
        return None;
    }
    // Asked for together; launchbox.rs spaces the requests out.
    Some(std::thread::scope(|s| {
        let jobs: Vec<_> = games.into_iter().map(|g| s.spawn(move || { let i = launchbox::images(&g.id).unwrap_or_default(); (g, i) })).collect();
        jobs.into_iter().filter_map(|j| j.join().ok()).collect()
    }))
}

/// One page of options for the picker (cover, background or back), best
/// first; None when there is nothing more. `console`: those of one console
/// only, and for a front also plain pictures to put in its box.
pub fn options(game: &Game, kind: Kind, sgdb_key: &str, query: Option<&str>, page: usize, console: Option<&str>) -> Option<Vec<ArtOption>> {
    let on = console.map(|c| on_console(game, c));
    let there = on.as_ref().unwrap_or(game);
    let found = lb_page(there, query, page, on.is_some());
    let sg = if sgdb_key.trim().is_empty() || !matches!(kind, Kind::Cover | Kind::Background) { vec![] } else { sgdb::search(sgdb_key, game, query, kind, page, false).unwrap_or_default() };
    if page > 0 && found.is_none() && sg.is_empty() {
        return None;
    }
    let lb: Vec<ArtOption> = found
        .unwrap_or_default()
        .into_iter()
        .flat_map(|(g, imgs)| {
            let one = |i: launchbox::LbImage| {
                let o = lb_option(i.url, &g);
                if kind != Kind::Cover {
                    return o;
                }
                // The rest of its box goes along with a front.
                let (spine, back) = wraps::beside(&imgs, &i.region);
                ArtOption { url: wraps::set_url(&o.url, &spine, &back, &g.platform), ..o }
            };
            launchbox::pick(&imgs, lb_kinds(kind)).into_iter().map(one).collect::<Vec<_>>()
        })
        .collect();
    // A picture that is no console's: it goes into the box that was asked for.
    let into_box = |v: Vec<ArtOption>| -> Vec<ArtOption> {
        let Some(name) = on.as_ref().filter(|_| kind == Kind::Cover).and_then(|g| launchbox::platform_name(&g.platform)) else { return v };
        v.into_iter().map(|o| ArtOption { url: wraps::set_url(&o.url, "", "", name), ..o }).collect()
    };
    let mut v = vec![];
    if page == 0 && kind == Kind::Cover {
        v.extend(into_box(serial_cover(there)));
        v.extend(into_box(libretro(there, query, kind, true)));
    }
    let steam = || -> Vec<ArtOption> {
        steam_ids(game, query, true)
            .into_iter()
            .enumerate()
            .flat_map(|(i, id)| if kind == Kind::Cover { vec![steam_cover(id)] } else { steam_backgrounds(id, i == 0) })
            .collect()
    };
    // Covers: real boxes first, then Steam's. PC backgrounds: Steam's first.
    let steam_first = kind == Kind::Background && is_pc(game);
    if page == 0 && steam_first {
        v.extend(steam());
    }
    v.extend(lb);
    if page == 0 && kind == Kind::Cover {
        v.extend(into_box(steam()));
    }
    if page == 0 && kind == Kind::Background {
        v.extend(libretro(game, query, kind, true));
    }
    v.extend(into_box(sg));
    let mut seen = std::collections::HashSet::new();
    v.retain(|o| seen.insert(o.url.clone()));
    Some(v)
}

/// The options tried, in order, when filling automatically: this exact game
/// only. (A PC game's PlayStation / Xbox box comes from wraps.rs, before this.)
pub fn best(game: &Game, kind: Kind, sgdb_key: &str) -> Vec<ArtOption> {
    let mut v = vec![];
    if is_pc(game) {
        match steam_ids(game, None, false).into_iter().next() {
            Some(id) if kind == Kind::Cover => v.push(steam_cover(id)),
            Some(id) => v.extend(steam_backgrounds(id, false)),
            None => {}
        }
    } else if kind == Kind::Cover {
        v.extend(serial_cover(game));
        v.extend(libretro(game, None, kind, false));
    }
    v.extend(launchbox_exact(game, kind));
    if !sgdb_key.trim().is_empty() {
        v.extend(sgdb::search(sgdb_key, game, None, kind, 0, true).unwrap_or_default().into_iter().take(1));
    }
    // Low-resolution in-game snaps only when nothing better exists.
    if kind == Kind::Background {
        v.extend(libretro(game, None, kind, false).into_iter().take(1));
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

/// Save the picture of the disc (`round`) or cartridge. A disc always ends up
/// as a cut-out: trimmed to its edge, round, with its hole. A cartridge stays
/// a cut-out if it is one; a flat picture becomes its label.
pub fn apply_disc(conn: &Connection, id: i64, bytes: &[u8], round: bool) -> Result<(), String> {
    let img = image::load_from_memory(bytes).map_err(|e| format!("الصورة غير صالحة: {e}"))?;
    paths::ensure_dirs().map_err(|e| e.to_string())?;
    let (cut, img) = disc_picture(&img, round);
    clear_disc(id);
    let dest = paths::back_dir().join(format!("{id}_disc.{}", if cut { "png" } else { "jpg" }));
    let file = std::fs::File::create(&dest).map_err(|e| e.to_string())?;
    let mut w = std::io::BufWriter::new(file);
    if cut {
        img.write_to(&mut w, image::ImageFormat::Png).map_err(|e| e.to_string())?;
    } else {
        let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut w, 90);
        image::DynamicImage::ImageRgb8(img.to_rgb8()).write_with_encoder(enc).map_err(|e| e.to_string())?;
    }
    db::touch(conn, id)
}

pub fn clear_disc(id: i64) {
    for e in ["png", "jpg"] {
        let _ = std::fs::remove_file(paths::back_dir().join(format!("{id}_disc.{e}")));
    }
}

/// The picture to keep, and whether it is a cut-out (has see-through parts).
pub fn disc_picture(img: &image::DynamicImage, round: bool) -> (bool, image::DynamicImage) {
    const SIZE: u32 = 1000;
    let mut px = img.to_rgba8();
    let (w, h) = px.dimensions();
    let corners = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)];
    let cut = corners.iter().filter(|(x, y)| px.get_pixel(*x, *y).0[3] < 40).count() >= 3;
    if cut {
        // Trim the empty margin.
        let (mut x0, mut y0, mut x1, mut y1) = (w, h, 0, 0);
        for (x, y, p) in px.enumerate_pixels() {
            if p.0[3] > 60 {
                (x0, y0, x1, y1) = (x0.min(x), y0.min(y), x1.max(x), y1.max(y));
            }
        }
        if x1 > x0 && y1 > y0 {
            px = image::imageops::crop_imm(&px, x0, y0, x1 - x0 + 1, y1 - y0 + 1).to_image();
        }
    }
    let (w, h) = px.dimensions();
    let shape = w as f32 / h as f32;
    // A cut-out that is not round (a PSP disc in its shell) stays as it is.
    let round = round && !(cut && !(0.93..1.07).contains(&shape));
    let mut img = image::DynamicImage::ImageRgba8(px);
    if round {
        let d = w.min(h);
        img = if cut { img.resize_exact(d.min(SIZE), d.min(SIZE), image::imageops::FilterType::Lanczos3) } else { img.resize_to_fill(d.min(SIZE), d.min(SIZE), image::imageops::FilterType::Lanczos3) };
        let mut px = img.to_rgba8();
        let r = px.width() as f32 / 2.0;
        // A disc is 120 mm across and its hole 15 mm. A square cut-out (a PSP
        // disc in its shell) has corners far outside the circle: left alone.
        let solid = px.get_pixel((r * 0.27) as u32, (r * 0.27) as u32).0[3] > 200;
        if !(cut && solid) {
            for (x, y, p) in px.enumerate_pixels_mut() {
                let at = ((x as f32 + 0.5 - r).powi(2) + (y as f32 + 0.5 - r).powi(2)).sqrt();
                let keep = (r - at).clamp(0.0, 1.0) * (at - r * 0.125 + 0.5).clamp(0.0, 1.0);
                p.0[3] = (p.0[3] as f32 * keep) as u8;
            }
        }
        return (true, image::DynamicImage::ImageRgba8(px));
    }
    if img.width().max(img.height()) > SIZE {
        img = img.resize(SIZE, SIZE, image::imageops::FilterType::Lanczos3);
    }
    (cut, img)
}

/// A full cover: the picture is wrapped around the box as one piece (its
/// right part on the front, the middle strip on the spine, the left part on
/// the back). `front` false leaves the current front as it is.
pub fn apply_wrap(conn: &Connection, id: i64, bytes: &[u8], source: &str, origin: &str, front: bool) -> Result<(), String> {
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
        crate::covers::apply(conn, id, &enc(img.crop_imm(w - face_w, 0, face_w, h))?, source, origin, true)?;
    }
    apply_back(conn, id, &enc(img.crop_imm(0, 0, face_w, h))?)?;
    apply_spine(id, &img.crop_imm(face_w, 0, spine, h))?;
    db::touch(conn, id)
}

pub fn apply_background(conn: &Connection, id: i64, bytes: &[u8], source: &str) -> Result<(), String> {
    let dest = import_background(id, bytes)?;
    db::set_background(conn, id, Some(&dest.to_string_lossy()), source)
}

/// First of all the fronts whose exact address is known (PS1 / PS2 / PS3 by
/// serial), a few at a time: a big folder has its covers within a minute,
/// and the slower lookups follow.
pub fn quick_fronts(db_m: &Mutex<Connection>, on_progress: &(dyn Fn() + Sync)) {
    let queue: Vec<(i64, String)> = {
        let conn = db_m.lock().unwrap();
        if !db::get_settings(&conn).auto_art {
            return;
        }
        let due = db::art_queue(&conn, now() - 86400).unwrap_or_default();
        due.into_iter().filter(|(_, cover, _)| *cover).filter_map(|(g, ..)| Some((g.id, serial_cover(&g).into_iter().next()?.url))).collect()
    };
    let next = std::sync::atomic::AtomicUsize::new(0);
    let done = std::sync::atomic::AtomicUsize::new(0);
    let order = std::sync::atomic::Ordering::Relaxed;
    std::thread::scope(|s| {
        for _ in 0..4.min(queue.len()) {
            s.spawn(|| {
                while let Some((id, url)) = queue.get(next.fetch_add(1, order)) {
                    let Ok(bytes) = covers::download(url) else { continue };
                    let stored = covers::apply(&db_m.lock().unwrap(), *id, &bytes, "online", url, false).unwrap_or(false);
                    if stored && done.fetch_add(1, order) % 8 == 7 {
                        on_progress();
                    }
                }
            });
        }
    });
    if done.load(order) > 0 {
        on_progress();
    }
}

/// Fill missing covers / backgrounds from the online sources. Each game is
/// tried again the next day when something is missing; user choices are never replaced.
pub fn auto_fill(db_m: &Mutex<Connection>, on_progress: &dyn Fn()) {
    let (settings, queue) = {
        let conn = db_m.lock().unwrap();
        (db::get_settings(&conn), db::art_queue(&conn, now() - 86400).unwrap_or_default())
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
        // (Not the PC box's back behind a PlayStation or Xbox front.)
        let own = crate::wraps::users_box(&db_m.lock().unwrap(), game.id);
        if !own && crate::paths::back_cover(game.id).is_none() && !(is_pc(&game) && game.box_scan) {
            for opt in launchbox_exact(&game, Kind::Back).into_iter().take(1) {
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
