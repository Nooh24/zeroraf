//! Full box covers (back | spine | front), for the exact game on the exact
//! platform:
//!  * GameTDB: one full scan per game id (Wii, GameCube, Wii U, Switch, DS,
//!    3DS, PS3). The id comes from the disc / ROM itself; without one, from
//!    GameTDB's own title list for that console.
//!  * Everything else (PS1, PS2, PSP, Xbox, PC boxes...): LaunchBox's front,
//!    spine and back scans of the same game, put together. For PS1 / PS2 the
//!    front comes by serial (xlenore) and missing sides from the OPL art pack
//!    on archive.org, also by serial.
//! MobyGames and The Cover Project refuse automatic downloads, so the app
//! only opens their pages for the user.

use crate::art::{self, same_game, similarity};
use crate::contents::shown_platform;
use crate::launchbox::{self, ImgKind, LbImage};
use crate::models::{ArtOption, Game};
use crate::{covers, db, paths};
use rusqlite::Connection;
use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

/// Prefix of an option made of separate scans: "set|front|spine|back", and
/// the console it is from when that is known ("…|Sony Playstation 4").
pub const SET: &str = "set|";
/// Prefix of one full scan of another console's box: "full|address|console".
const FULL: &str = "full|";

/// (folder on art.gametdb.com, file type, title list) of a platform.
fn tdb(platform: &str) -> Option<(&'static str, &'static str, &'static str)> {
    Some(match platform {
        "wii" | "gamecube" => ("wii", "png", "wiitdb"),
        "wiiu" => ("wiiu", "jpg", "wiiutdb"),
        "switch" => ("switch", "jpg", "switchtdb"),
        "nds" => ("ds", "jpg", "dstdb"),
        "3ds" => ("3ds", "jpg", "3dstdb"),
        "ps3" => ("ps3", "jpg", "ps3tdb"),
        _ => return None,
    })
}

/// "ID = Title" lines of a GameTDB list.
pub fn parse_titles(text: &str) -> Vec<(String, String)> {
    text.lines()
        .filter_map(|l| l.split_once(" = "))
        .filter(|(id, _)| *id != "TITLES")
        .map(|(id, t)| (id.trim().to_string(), t.trim().to_string()))
        .collect()
}

/// GameTDB's title list of one console, kept on disk for 30 days.
fn titles(list: &str) -> Vec<(String, String)> {
    static LOCK: Mutex<()> = Mutex::new(());
    let _g = LOCK.lock().unwrap();
    let dir = paths::data_dir().join("cache").join("gametdb");
    let file = dir.join(format!("{list}.txt"));
    let fresh = std::fs::metadata(&file)
        .and_then(|m| m.modified())
        .is_ok_and(|t| t.elapsed().is_ok_and(|e| e < Duration::from_secs(30 * 86400)));
    if !fresh {
        if let Ok(b) = covers::download(&format!("https://www.gametdb.com/{list}.txt?LANG=EN")) {
            let text = String::from_utf8_lossy(&b).to_string();
            if text.starts_with("TITLES") {
                let _ = std::fs::create_dir_all(&dir);
                let _ = std::fs::write(&file, text);
            }
        }
    }
    parse_titles(&std::fs::read_to_string(&file).unwrap_or_default())
}

/// Region folders to look in for a GameTDB id, likeliest first.
pub fn regions(platform: &str, id: &str) -> Vec<&'static str> {
    let first = match platform {
        "ps3" => match id.get(2..3) {
            Some("U") => "US",
            Some("E") => "EN",
            Some("J") => "JA",
            Some("K") => "KO",
            _ => "US",
        },
        "switch" => "US",
        _ => match id.get(3..4) {
            Some("E") => "US",
            Some("J") => "JA",
            Some("K") => "KO",
            Some("D") => "DE",
            Some("F") => "FR",
            Some("S") => "ES",
            Some("I") => "IT",
            _ => "EN",
        },
    };
    let mut v = vec![first];
    for r in ["US", "EN", "JA"] {
        if !v.contains(&r) {
            v.push(r);
        }
    }
    v
}

/// The game's id as GameTDB writes it, from its serial.
fn own_id(game: &Game) -> Option<String> {
    let s: String = game.serial.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_ascii_uppercase();
    let ok = match game.platform.as_str() {
        "wii" | "gamecube" => s.len() == 6,
        "nds" | "3ds" => s.len() == 4,
        "ps3" => s.len() == 9,
        _ => false,
    };
    ok.then_some(s)
}

/// GameTDB ids for a game: its own id first, then ids with the same title.
fn tdb_ids(game: &Game, query: Option<&str>, loose: bool) -> Vec<String> {
    let Some((_, _, list)) = tdb(&game.platform) else { return vec![] };
    let mut out: Vec<String> = vec![];
    let query = query.map(str::trim).filter(|q| !q.is_empty());
    if query.is_none() {
        out.extend(own_id(game));
    }
    let title = query.unwrap_or(&game.title);
    let mut hits: Vec<(f32, u8, String)> = titles(list)
        .into_iter()
        // Wii and GameCube share one list: GameCube ids start with G, D or P.
        .filter(|(id, _)| match game.platform.as_str() {
            "gamecube" => id.len() == 6 && id.starts_with(['G', 'D', 'P']),
            "wii" => id.len() == 6 && !id.starts_with(['G', 'D']),
            _ => true,
        })
        .filter(|(_, t)| if loose { similarity(title, t) >= 0.5 } else { same_game(title, t) })
        .map(|(id, t)| (similarity(title, &t), region_order(&game.platform, &id), id))
        .collect();
    hits.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
    for (_, _, id) in hits.into_iter().take(if loose { usize::MAX } else { 3 }) {
        if !out.contains(&id) {
            out.push(id);
        }
    }
    out
}

fn region_order(platform: &str, id: &str) -> u8 {
    match regions(platform, id)[0] {
        "US" => 0,
        "EN" => 1,
        "JA" | "KO" => 3,
        _ => 2,
    }
}

/// Does this address answer with a picture?
fn exists(url: &str) -> bool {
    reqwest::blocking::Client::builder()
        .user_agent(covers::USER_AGENT)
        .timeout(Duration::from_secs(12))
        .build()
        .and_then(|c| c.head(url).send())
        .is_ok_and(|r| r.status().is_success())
}

/// The full scan of one GameTDB id: the large one, else the normal one.
fn tdb_scan(platform: &str, id: &str) -> Option<ArtOption> {
    let (dir, ext, _) = tdb(platform)?;
    for size in ["coverfullHQ", "coverfull"] {
        for r in regions(platform, id) {
            let url = format!("https://art.gametdb.com/{dir}/{size}/{r}/{id}.{ext}");
            if exists(&url) {
                return Some(ArtOption { thumb: url.clone(), url, width: 0, height: 0, source: "GameTDB".into() });
            }
        }
    }
    None
}

/// Address of one picture in the OPL Manager art pack (PS1 / PS2, by serial).
pub fn opl_url(platform: &str, serial: &str, part: &str) -> Option<String> {
    let dir = match platform {
        "ps1" => "PS1",
        "ps2" => "PS2",
        _ => return None,
    };
    // "SLUS-21583" -> "SLUS_215.83"
    let (a, n) = serial.split_once('-')?;
    if a.len() != 4 || n.len() != 5 {
        return None;
    }
    let id = format!("{a}_{}.{}", &n[..3], &n[3..]);
    Some(format!("https://archive.org/download/OPLM_ART_2024_09/OPLM_ART_2024_09.zip/{dir}%2F{id}%2F{id}_{part}.png"))
}

/// Front, spine and back scans of one LaunchBox game: empty when missing.
fn sides(imgs: &[LbImage]) -> (String, String, String) {
    // Sides of the same release: prefer the region that has the spine.
    let region = launchbox::pick(imgs, &[ImgKind::Spine]).first().map(|s| s.region.clone());
    let one = |kinds: &[ImgKind]| -> String {
        let v = launchbox::pick(imgs, kinds);
        v.iter().find(|i| Some(&i.region) == region.as_ref()).or(v.first()).map(|i| i.url.clone()).unwrap_or_default()
    };
    (one(&[ImgKind::Front, ImgKind::FrontReconstructed]), one(&[ImgKind::Spine]), one(&[ImgKind::Back]))
}

/// Spine and back to go with a front of this region.
pub fn beside(imgs: &[LbImage], region: &str) -> (String, String) {
    let one = |kind: ImgKind| -> String {
        let v = launchbox::pick(imgs, &[kind]);
        v.iter().find(|i| i.region == region).or(v.first()).map(|i| i.url.clone()).unwrap_or_default()
    };
    (one(ImgKind::Spine), one(ImgKind::Back))
}

pub fn set_url(front: &str, spine: &str, back: &str, console: &str) -> String {
    format!("{SET}{front}|{spine}|{back}|{console}")
}

fn set_option(front: String, spine: &str, back: &str, source: String) -> ArtOption {
    ArtOption { url: format!("{SET}{front}|{spine}|{back}"), thumb: front, width: 0, height: 0, source }
}

/// The scans of this exact game on its own platform, put together.
pub fn own_set(game: &Game) -> Option<ArtOption> {
    let hit = launchbox::find(&game.title, &game.platform).into_iter().find(|(_, g)| same_game(&game.title, &g.title));
    let (mut front, mut spine, mut back) = hit.and_then(|(_, g)| launchbox::images(&g.id).ok()).map(|i| sides(&i)).unwrap_or_default();
    // PS1 / PS2: by serial, so it is this very release.
    if let Some(s) = art::serial_cover(game).into_iter().next().filter(|s| exists(&s.url)) {
        front = s.url;
    }
    let opl = |p: &str| opl_url(&game.platform, &game.serial, p).filter(|u| exists(u)).unwrap_or_default();
    if spine.is_empty() {
        spine = opl("LAB");
    }
    if back.is_empty() {
        back = opl("COV2");
    }
    (!front.is_empty() && (!spine.is_empty() || !back.is_empty())).then(|| set_option(front, &spine, &back, game.title.clone()))
}

/// The box a PC game has on PlayStation, else on Xbox (exact name only).
/// Gives the option and the console it is from.
/// (An error, not Xbox, when the PlayStation page could not be read.)
pub fn console_box(title: &str) -> Result<Option<(ArtOption, String)>, String> {
    for g in launchbox::console_versions(title)? {
        let (front, spine, back) = sides(&launchbox::images(&g.id)?);
        if !front.is_empty() {
            return Ok(Some((set_option(front, &spine, &back, format!("{} · {}", g.title, g.platform)), g.platform)));
        }
    }
    Ok(None)
}

/// One page of full covers for the picker, best first; None past the end.
/// `console`: those of one console only.
pub fn options(game: &Game, query: Option<&str>, page: usize, console: Option<&str>) -> Option<Vec<ArtOption>> {
    const IDS: usize = 12;
    let on = console.map(|c| art::on_console(game, c));
    let (game, only) = (on.as_ref().unwrap_or(game), on.is_some());
    // The two sites are asked at the same time.
    let (found, scans) = std::thread::scope(|s| {
        let lb = s.spawn(|| art::lb_page(game, query, page, only));
        let ids: Vec<String> = tdb_ids(game, query, true).into_iter().skip(page * IDS).take(IDS).collect();
        let any = !ids.is_empty();
        let jobs: Vec<_> = ids.into_iter().map(|id| s.spawn(move || tdb_scan(&game.platform, &id))).collect();
        let scans = any.then(|| jobs.into_iter().filter_map(|j| j.join().ok().flatten()).collect::<Vec<_>>());
        (lb.join().ok().flatten(), scans)
    });
    if page > 0 && found.is_none() && scans.is_none() {
        return None;
    }
    let mut v: Vec<ArtOption> = scans.unwrap_or_default();
    if let Some(name) = console.and_then(launchbox::platform_name) {
        v.iter_mut().for_each(|o| o.url = format!("{FULL}{}|{name}", o.url));
    }
    if page == 0 && !only && query.is_none() && !art::is_pc(game) {
        v.extend(own_set(game));
    }
    for (g, imgs) in found.unwrap_or_default() {
        let (front, spine, back) = sides(&imgs);
        if !front.is_empty() && (!spine.is_empty() || !back.is_empty()) {
            let mut o = set_option(front, &spine, &back, format!("{} · {}", g.title, g.platform));
            o.url = format!("{}|{}", o.url, g.platform);
            v.push(o);
        }
    }
    let mut seen = std::collections::HashSet::new();
    v.retain(|o| seen.insert(o.url.clone()));
    Some(v)
}

/// The full cover to use without asking, and where it is from: the exact id
/// or the exact title only.
fn best(game: &Game) -> Result<Option<(ArtOption, String)>, String> {
    if art::is_pc(game) {
        if let Some((o, console)) = console_box(&game.title)? {
            return Ok(Some((o, format!("{CONSOLE}{console}"))));
        }
    }
    Ok(tdb_ids(game, None, false).iter().find_map(|id| tdb_scan(&game.platform, id)).or_else(|| own_set(game)).map(|o| (o, "wrap".into())))
}

/// Origin of a cover that is another console's box than the game's own (a PC
/// game's PlayStation or Xbox one).
const CONSOLE: &str = "wrap:";
/// Origin of a plain picture put into another console's box: no scan, so the
/// app draws the box's own strip on it.
const DRESSED: &str = "art:";

/// The console (our code) whose box a cover origin names: "wrap:Sony
/// Playstation 4" -> "ps4"; "" when it is the game's own box.
pub fn box_console(origin: &str) -> String {
    origin.strip_prefix(CONSOLE).or(origin.strip_prefix(DRESSED)).and_then(launchbox::platform_code).unwrap_or_default().to_string()
}

/// The console whose strip is at the top of a front: PS4 blue, Xbox One green.
pub fn strip_console(front: &image::RgbImage) -> Option<&'static str> {
    let (w, h) = front.dimensions();
    let (mut blue, mut green, mut all) = (0u32, 0u32, 0u32);
    for y in (h / 50..h / 14).step_by(2) {
        for x in (w / 30..w - w / 30).step_by(3) {
            let [r, g, b] = front.get_pixel(x, y).0.map(i32::from);
            all += 1;
            blue += (b > 130 && b > r * 3 / 2 && b * 10 > g * 12) as u32;
            green += (g > 90 && g > r * 3 / 2 && g > b * 3 / 2) as u32;
        }
    }
    if all == 0 { None } else if blue * 10 > all * 6 { Some("ps4") } else if green * 10 > all * 6 { Some("xone") } else { None }
}

/// The console a picked option says it is from: its name is the last part
/// ("set|front|spine|back|Sony Playstation 4").
fn picked_name(url: &str) -> Option<&str> {
    let name = match url.strip_prefix(SET) {
        Some(s) => s.split('|').nth(3),
        None => url.strip_prefix(FULL).and_then(|s| s.split('|').nth(1)),
    };
    name.filter(|n| launchbox::platform_code(n).is_some())
}

/// Origin of a full cover picked by the user.
pub fn picked_origin(url: &str, platform: &str) -> String {
    match picked_name(url).filter(|p| launchbox::platform_code(p) != Some(platform)) {
        Some(p) => format!("{CONSOLE}{p}"),
        None => "wrap".into(),
    }
}

/// What picking a front means.
#[derive(Debug, PartialEq)]
pub struct Front<'a> {
    pub url: &'a str,
    pub origin: String,
    /// It is of another console's box than the one the game is in: that
    /// console, with the spine and back that go along.
    pub moves: Option<(&'static str, &'a str, &'a str)>,
}

/// `shown`: the console whose box the game is in.
pub fn picked_front<'a>(url: &'a str, platform: &str, shown: &str) -> Front<'a> {
    let Some(set) = url.strip_prefix(SET) else { return Front { url, origin: url.into(), moves: None } };
    let mut p = set.split('|');
    let mut next = || p.next().unwrap_or_default();
    let (url_, spine, back) = (next(), next(), next());
    let name = picked_name(url);
    let console = name.and_then(launchbox::platform_code);
    let origin = match name.filter(|_| console != Some(platform)) {
        Some(n) if covers::is_box_scan(url_) => format!("{CONSOLE}{n}"),
        Some(n) => format!("{DRESSED}{n}"),
        None => url_.into(),
    };
    Front { url: url_, origin, moves: console.filter(|c| *c != shown).map(|c| (c, spine, back)) }
}

/// Store a front the user picked. One from another console's box brings that
/// box along: its colour, its spine and its back.
pub fn pick_front(db_m: &Mutex<Connection>, id: i64, url: &str) -> Result<Game, String> {
    let was = db::get_game(&db_m.lock().unwrap(), id)?;
    let shown = shown_platform(&was);
    let p = picked_front(url, &was.platform, shown);
    // The pictures first: without them nothing changes.
    let front = covers::download(p.url)?;
    let sides = p.moves.map(|(c, s, b)| (c, [s, b].map(|u| if u.is_empty() { None } else { covers::download(u).ok() })));
    let conn = db_m.lock().unwrap();
    covers::apply(&conn, id, &front, "user", &p.origin, true)?;
    if let Some((console, [spine, back])) = &sides {
        if !move_sides(&paths::back_dir(), id, shown, console) {
            put_sides(&conn, id, spine.as_deref(), back.as_deref());
        }
    }
    settle(&conn, &was)
}

/// The spine and back of the box the game is in now, in place of those of the
/// box before it.
fn put_sides(conn: &Connection, id: i64, spine: Option<&[u8]>, back: Option<&[u8]>) {
    for f in ["_spine.jpg", ".jpg"] {
        let _ = std::fs::remove_file(paths::back_dir().join(format!("{id}{f}")));
    }
    // One that cannot be read is left out: the app draws that side.
    if let Some(img) = spine.and_then(|s| image::load_from_memory(s).ok()) {
        let _ = art::apply_spine(id, &img);
    }
    if let Some(b) = back {
        let _ = art::apply_back(conn, id, b);
    }
}

/// The game goes from one console's box to another's. The sides the user gave
/// the old one (its back, its spine, and the sign that they are the user's)
/// are put away under that console's name, and are there again when the game
/// is back. True: the new box has such sides.
pub fn move_sides(dir: &Path, id: i64, from: &str, to: &str) -> bool {
    let files = |at: String| [".jpg", "_spine.jpg", ".user"].map(|end| dir.join(format!("{id}{at}{end}")));
    let put = |from: &[PathBuf; 3], to: &[PathBuf; 3]| {
        for (a, b) in from.iter().zip(to) {
            let _ = std::fs::remove_file(b);
            let _ = std::fs::rename(a, b);
        }
    };
    let (here, old, new) = (files(String::new()), files(format!("@{from}")), files(format!("@{to}")));
    if here[2].is_file() {
        put(&here, &old);
    }
    let kept = new[2].is_file();
    if kept {
        put(&new, &here);
    }
    kept
}

/// After a cover was picked: one from another console's box puts the game in
/// that box, whichever was chosen before.
fn settle(conn: &Connection, was: &Game) -> Result<Game, String> {
    if !box_console(&db::cover_state(conn, was.id)?.1).is_empty() {
        db::auto_box(conn, was.id)?;
    }
    crate::contents::new_box(was, &db::get_game(conn, was.id)?);
    db::touch(conn, was.id)?;
    db::get_game(conn, was.id)
}

/// Store a full cover the user picked (`url`: the option it was picked from).
pub fn pick_wrap(conn: &Connection, id: i64, w: &Wrap, url: Option<&str>) -> Result<Game, String> {
    let was = db::get_game(conn, id)?;
    let origin = url.map_or("wrap".into(), |u| picked_origin(u, &was.platform));
    let shown = shown_platform(&was);
    let to = url.and_then(picked_name).and_then(launchbox::platform_code).filter(|c| *c != shown);
    if let Some(to) = to {
        move_sides(&paths::back_dir(), id, shown, to);
    }
    let own = paths::is_own_box(id);
    if let Err(e) = store(conn, id, w, "user", &origin, true) {
        if let Some(to) = to {
            move_sides(&paths::back_dir(), id, to, shown);
        }
        return Err(e);
    }
    let now = settle(conn, &was)?;
    // A back found for the box before it does not belong to this one.
    if !own && matches!(w, Wrap::Set { back: None, .. }) && shown_platform(&was) != shown_platform(&now) {
        let _ = std::fs::remove_file(paths::back_dir().join(format!("{id}.jpg")));
    }
    paths::set_own_box(id);
    db::get_game(conn, id)
}

/// A downloaded full cover, ready to store.
pub enum Wrap {
    Full(Vec<u8>),
    Set { front: Vec<u8>, spine: Option<Vec<u8>>, back: Option<Vec<u8>> },
}

pub fn fetch(url: &str) -> Result<Wrap, String> {
    if let Some(scan) = url.strip_prefix(FULL) {
        return Ok(Wrap::Full(covers::download(scan.split('|').next().unwrap_or_default())?));
    }
    let Some(set) = url.strip_prefix(SET) else { return Ok(Wrap::Full(covers::download(url)?)) };
    let mut p = set.split('|');
    let front = covers::download(p.next().unwrap_or_default())?;
    let mut side = || p.next().filter(|u| !u.is_empty()).and_then(|u| covers::download(u).ok());
    Ok(Wrap::Set { front, spine: side(), back: side() })
}

/// Store a full cover. `front` false keeps the game's current front (one the
/// user chose, or a PC game's store art) and fills in only the sides.
pub fn store(conn: &Connection, id: i64, w: &Wrap, source: &str, origin: &str, front: bool) -> Result<(), String> {
    match w {
        Wrap::Full(b) => art::apply_wrap(conn, id, b, source, origin, front),
        Wrap::Set { front: f, spine, back } => {
            if front {
                covers::apply(conn, id, f, source, origin, true)?;
                // The old side strip belonged to another box.
                if spine.is_none() {
                    let _ = std::fs::remove_file(paths::back_dir().join(format!("{id}_spine.jpg")));
                }
                // So did the PC box's back, behind a console front.
                if back.is_none() && source != "user" && origin.starts_with(CONSOLE) {
                    let _ = std::fs::remove_file(paths::back_dir().join(format!("{id}.jpg")));
                }
            }
            if let Some(s) = spine {
                art::apply_spine(id, &image::load_from_memory(s).map_err(|e| e.to_string())?)?;
            }
            if let Some(b) = back {
                art::apply_back(conn, id, b)?;
            }
            db::touch(conn, id)
        }
    }
}

/// Ids already looked up (id -> when): a game with no cover yet is looked up
/// again the next day.
fn tried_file() -> std::path::PathBuf {
    paths::data_dir().join("cache").join("wraps-tried2.json")
}

/// Forget which games were looked up ("find missing covers now").
pub fn reset_tried() {
    let _ = std::fs::remove_file(tried_file());
}

/// Did the user choose (or remove) this game's cover, back or full cover?
/// Then nothing automatic may change any side of its box.
pub fn users_box(conn: &Connection, id: i64) -> bool {
    paths::is_own_box(id) || db::cover_state(conn, id).map(|(s, _)| covers::priority(&s) >= 2).unwrap_or(true)
}

/// The box whose strip is printed on the cover: the two come and go together.
pub const STRIP_BOX: &str = "switch2";

/// The cover for the box a game is in now: the whole box, else its front, else
/// the store's picture of the game (in place of another console's box).
/// `from`: the origin of the cover it has.
pub fn suited(game: &Game, from: &str, sgdb_key: &str) -> Option<(Wrap, String)> {
    let console = if game.box_case == STRIP_BOX { STRIP_BOX } else { game.platform.as_str() };
    let (there, away) = (art::on_console(game, console), console != game.platform);
    let store_first = !away && art::is_pc(game); // (as when a PC game is first added)
    let name = |kind: &str| format!("{kind}{}", launchbox::platform_name(console).unwrap_or_default());
    let front = |v: Vec<ArtOption>, kind: &str| {
        v.into_iter().find_map(|o| Some((Wrap::Set { front: covers::download(&o.url).ok()?, spine: None, back: None }, if away { name(kind) } else { o.url })))
    };
    let whole = if away { own_set(&there).map(|o| (o, name(CONSOLE))) } else { best(game).ok().flatten().filter(|(_, o)| !store_first || o.starts_with(CONSOLE)) };
    if let Some(w) = whole.and_then(|(o, origin)| Some((fetch(&o.url).ok()?, origin))) {
        return Some(w);
    }
    if let Some(w) = (!store_first).then(|| front(art::launchbox_exact(&there, art::Kind::Cover), CONSOLE)).flatten() {
        return Some(w);
    }
    (away || !box_console(from).is_empty()).then(|| front(art::best(&art::on_console(game, "pc"), art::Kind::Cover, sgdb_key), DRESSED)).flatten()
}

/// The user moved a game to another console, or in or out of the box with the
/// strip: it gets the cover of the box it is in now, unless the one it has is
/// the user's. True = changed.
pub fn refit(db_m: &Mutex<Connection>, id: i64) -> bool {
    let state = |conn: &Connection| {
        let s = db::get_settings(conn);
        let game = db::get_game(conn, id).ok().filter(|_| s.auto_art && !users_box(conn, id))?;
        Some((game, db::cover_state(conn, id).map(|(_, o)| o).unwrap_or_default(), s.sgdb_key))
    };
    let Some((game, from, key)) = state(&db_m.lock().unwrap()) else { return false };
    let found = suited(&game, &from, &key);
    let conn = db_m.lock().unwrap();
    // The user may have chosen a picture, or another box, meanwhile.
    if !state(&conn).is_some_and(|(g, ..)| g.platform == game.platform && g.box_case == game.box_case) {
        return false;
    }
    match found {
        Some((w, origin)) => {
            let _ = std::fs::remove_file(paths::back_dir().join(format!("{id}.jpg")));
            store(&conn, id, &w, "online", &origin, true).is_ok()
        }
        // Nothing to be had: a plain picture stays, but not in a box it has left.
        None => game.box_case != STRIP_BOX && from.starts_with(DRESSED) && db::forget_origin(&conn, id).is_ok(),
    }
}

/// Fill in full covers for the games on the shelf that have none.
pub fn auto_fill(db_m: &Mutex<Connection>, on_progress: &dyn Fn()) {
    let (settings, games) = {
        let conn = db_m.lock().unwrap();
        (db::get_settings(&conn), db::list_games(&conn).unwrap_or_default())
    };
    if !settings.auto_art {
        return;
    }
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let mut tried: HashMap<String, u64> = std::fs::read_to_string(tried_file()).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let mut changed = 0;
    let mut failed = 0;
    for game in games {
        if !game.installed || game.merged_into.is_some() {
            continue;
        }
        // PC games get their console box in place of the store's picture;
        // the user's own pictures always stay.
        let pc = art::is_pc(&game);
        let (own, from) = {
            let conn = db_m.lock().unwrap();
            (users_box(&conn, game.id), db::cover_state(&conn, game.id).map(|(_, o)| o).unwrap_or_default())
        };
        let boxed = from.starts_with(CONSOLE) || from.starts_with(DRESSED);
        if own || if pc { boxed } else { game.cover_spine.is_some() } {
            continue;
        }
        // A PC-only game that has its scans: look for a console box weekly.
        let wait = if pc && game.cover_spine.is_some() { 7 * 86400 } else { 86400 };
        // A disc that turned out to be another one is looked up again.
        let key = if matches!(game.platform.as_str(), "ps1" | "ps2") { format!("{}:{}:{}", game.id, game.platform, game.serial) } else { game.id.to_string() };
        if tried.get(&key).is_some_and(|t| now.saturating_sub(*t) < wait) {
            continue;
        }
        let looked = if game.box_case == STRIP_BOX {
            changed += refit(db_m, game.id) as i32;
            Ok(None)
        } else {
            best(&game)
        };
        let found = match looked {
            Ok(f) => f,
            Err(_) => {
                // The site did not answer: not counted as tried.
                failed += 1;
                if failed >= 3 {
                    break;
                }
                continue;
            }
        };
        if let Some((opt, origin)) = found {
            if let Ok(w) = fetch(&opt.url) {
                let conn = db_m.lock().unwrap();
                // The user may have chosen a picture meanwhile.
                if users_box(&conn, game.id) {
                    continue;
                }
                // A game that is only on PC keeps its store art on the front.
                let keep = pc && !origin.starts_with(CONSOLE) && game.cover_source != "none";
                if store(&conn, game.id, &w, "online", &origin, !keep).is_ok() {
                    changed += 1;
                }
            }
        }
        tried.insert(key, now);
        if let Ok(s) = serde_json::to_string(&tried) {
            let _ = std::fs::create_dir_all(tried_file().parent().unwrap_or(Path::new("")));
            let _ = std::fs::write(tried_file(), s);
        }
        if changed >= 3 {
            on_progress();
            changed = 0;
        }
    }
    if changed > 0 {
        on_progress();
    }
}

/// Game id stored in a Nintendo disc or ROM image ("RMGE01", "ADME"), so its
/// covers are the ones of this exact game and region.
pub fn read_rom_id(path: &Path, platform: &str) -> Option<String> {
    let mut f = std::fs::File::open(path).ok()?;
    let mut at = |off: u64, n: usize| -> Option<Vec<u8>> {
        let mut b = vec![0u8; n];
        f.seek(SeekFrom::Start(off)).ok()?;
        f.read_exact(&mut b).ok()?;
        Some(b)
    };
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    let raw = match platform {
        "wii" | "gamecube" => {
            // Where the disc header sits in each kind of image.
            let off = match ext.as_str() {
                "iso" | "gcm" => 0,
                "wbfs" => 0x200,
                "ciso" => 0x8000,
                "rvz" | "wia" => 0x58,
                _ => return None,
            };
            let h = at(off, 0x20)?;
            if h[0x18..0x1c] != [0x5D, 0x1C, 0x9E, 0xA3] && h[0x1c..0x20] != [0xC2, 0x33, 0x9F, 0x3D] {
                return None;
            }
            h[..6].to_vec()
        }
        "nds" if ext == "nds" => at(0x0C, 4)?,
        "3ds" if matches!(ext.as_str(), "3ds" | "cci") => {
            // "CTR-P-AREE" in the first partition's header.
            let code = at(0x4150, 10)?;
            if !code.starts_with(b"CTR-") {
                return None;
            }
            code[6..10].to_vec()
        }
        _ => return None,
    };
    raw.iter().all(u8::is_ascii_alphanumeric).then(|| String::from_utf8_lossy(&raw).to_ascii_uppercase())
}
