//! What is inside a game's box: its disc or cartridge (LaunchBox pictures) and
//! its booklet: the manual scanned page by page in the Internet Archive's
//! console manuals, or else what LaunchBox writes about the game. Looked up
//! when a box is opened, and kept on disk.

use crate::art::{self, same_game};
use crate::launchbox::{self, ImgKind, LbAbout, LbGame};
use crate::models::Game;
use crate::{covers, db, paths};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::Duration;

/// The console whose box the game is in: the one the user chose, or the one
/// of its cover (a PC game may wear a PS4 one).
pub fn shown_platform(g: &Game) -> &str {
    [&g.box_case, &g.box_from].into_iter().find(|p| !p.is_empty()).unwrap_or(&g.platform)
}

/// Do this game's boxes hold a disc (not a cartridge or a card)?
pub fn on_disc(g: &Game) -> bool {
    !matches!(shown_platform(g), "switch" | "vita" | "nds" | "3ds" | "nes" | "snes" | "n64" | "genesis" | "gba" | "gb" | "retro")
}

/// Consoles of today, whose games come out on all of them: a PC game has no
/// disc of its own, so its PlayStation or Xbox one is shown.
const TODAY: [&str; 7] = ["ps4", "xone", "ps5", "xseries", "x360", "ps3", "pc"];

/// Where to look for a game, best first: the console of its box, its own, then
/// (games of today only) the others, those of the same maker first.
pub fn where_to_look(shown: &str, own: &str) -> Vec<String> {
    let mut out = vec![shown.to_string()];
    if own != shown {
        out.push(own.to_string());
    }
    if TODAY.contains(&shown) {
        let xbox = |p: &str| p.starts_with('x');
        let mut rest: Vec<&str> = TODAY.into_iter().filter(|p| *p != shown && *p != own).collect();
        rest.sort_by_key(|p| shown != "pc" && xbox(p) != xbox(shown));
        out.extend(rest.into_iter().map(String::from));
    }
    out
}

/// This very game on LaunchBox, on each console it is looked for on.
fn entries(g: &Game) -> Vec<LbGame> {
    let all: Vec<LbGame> = launchbox::find(&g.title, "any").into_iter().map(|(_, l)| l).filter(|l| same_game(&g.title, &l.title)).collect();
    where_to_look(shown_platform(g), &g.platform)
        .iter()
        .filter_map(|p| all.iter().find(|l| launchbox::platform_code(&l.platform) == Some(p.as_str())).cloned())
        .collect()
}

fn disc_url(g: &Game) -> Option<String> {
    let kind = if on_disc(g) { ImgKind::Disc } else { ImgKind::Cart };
    entries(g).iter().take(5).find_map(|e| {
        let imgs = launchbox::images(&e.id).ok()?;
        launchbox::pick(&imgs, &[kind]).into_iter().next().map(|i| i.url)
    })
}

/// Fetch the disc of one game, unless it has one or the user removed it.
pub fn fill_disc(db_m: &Mutex<Connection>, id: i64) -> Result<Option<Game>, String> {
    let game = {
        let conn = db_m.lock().unwrap();
        if !db::get_settings(&conn).auto_art {
            return Ok(None);
        }
        db::get_game(&conn, id)?
    };
    if game.disc_art.is_some() || paths::is_own_disc(id) {
        return Ok(None);
    }
    let Some(url) = disc_url(&game) else { return Ok(None) };
    let bytes = covers::download(&url)?;
    let conn = db_m.lock().unwrap();
    // The user may have chosen one meanwhile.
    if paths::is_own_disc(id) {
        return Ok(None);
    }
    art::apply_disc(&conn, id, &bytes, on_disc(&game))?;
    Ok(Some(db::get_game(&conn, id)?))
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Booklet {
    pub manual: Option<Manual>,
    pub about: Option<LbAbout>,
    pub shots: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manual {
    /// Item on archive.org; page n is <base>/n<n>_w800.jpg.
    pub id: String,
    pub title: String,
    pub pages: usize,
    pub base: String,
    /// The front, kept on this PC.
    #[serde(default)]
    pub cover: Option<String>,
    /// The first picture shows the back (left half) and the front (right half).
    #[serde(default)]
    pub cover_spread: bool,
    /// The pictures inside show two pages each.
    #[serde(default)]
    pub spreads: bool,
    /// Width / height of one page.
    #[serde(default)]
    pub shape: f32,
    /// And of the front.
    #[serde(default)]
    pub cover_shape: f32,
}

pub fn booklet(g: &Game) -> Booklet {
    // The manual first; the rest is only needed without one.
    if let Ok(Some(m)) = manual(g) {
        return Booklet { manual: Some(m), ..Default::default() };
    }
    let Some(e) = entries(g).into_iter().next() else { return Booklet::default() };
    let shots = launchbox::images(&e.id).map(|i| launchbox::pick(&i, &[ImgKind::Screenshot, ImgKind::TitleScreen])).unwrap_or_default();
    Booklet { manual: None, about: launchbox::about(&e.id).ok().flatten(), shots: shots.into_iter().take(8).map(|i| i.url).collect() }
}

/// Collections of the Internet Archive's console manuals by console, the
/// start of their item names, and how titles name the console.
fn shelf(platform: &str) -> Option<(&'static [&'static str], &'static [&'static str], &'static [&'static str])> {
    Some(match platform {
        "ps1" => (&["playstationmanuals", "sonyplaystationmanuals"], &["ps1_", "psx_"], &["playstation", "ps1", "psx", "ps 1"]),
        "ps2" => (&["ps2-kirklands-manual-labor", "sonyplaystation2manuals"], &["ps2_"], &["playstation 2", "ps2"]),
        "ps3" => (&["ps3manuals", "playstation3manuals"], &["ps3_"], &["playstation 3", "ps3"]),
        "ps4" => (&[], &["ps4_"], &["playstation 4", "ps4"]),
        "psp" => (&["pspmanuals", "sonypspmanuals"], &["psp_"], &["playstation portable", "psp"]),
        "vita" => (&[], &["vita_"], &["vita"]),
        "xbox" | "xboxog" => (&["xboxmanuals"], &["xboxmanual_", "xbox_"], &["xbox"]),
        "x360" => (&["xbox360manuals"], &["xbox360_", "x360_"], &["xbox 360", "xbox360", "x360"]),
        "xone" => (&[], &["xboxone_"], &["xbox one"]),
        "gamecube" => (&["gamecubemanuals"], &["gc_", "gcn_"], &["gamecube", "game cube", "gcn"]),
        "wii" => (&["wiimanuals"], &["wii_"], &["wii"]),
        "wiiu" => (&[], &["wiiu_"], &["wii u", "wiiu"]),
        "snes" => (&["snes-kirklands-manual-labor", "snesmanuals"], &["snes_"], &["snes", "super nintendo"]),
        "nes" => (&["nesmanuals", "nes-kirklands-manual-labor"], &["nes_"], &["nes", "nintendo entertainment system"]),
        "n64" => (&["n64manuals", "n64-kirklands-manual-labor"], &["n64_"], &["n64", "nintendo 64"]),
        "gba" => (&["gbamanuals"], &["gba_"], &["gba", "game boy advance", "gameboy advance"]),
        "gb" => (&["gameboymanuals"], &["gb_"], &["game boy", "gameboy"]),
        "nds" => (&["nintendodsmanuals"], &["nds_", "ds_"], &["nintendo ds", "nds"]),
        "3ds" => (&[], &["3ds_"], &["3ds"]),
        "genesis" => (&["segagenesismanuals", "sega_genesis_manuals"], &["genesis_"], &["genesis", "mega drive", "megadrive"]),
        "saturn" => (&["segasaturnmanuals"], &["saturn_"], &["saturn"]),
        "dreamcast" => (&["dreamcastmanuals", "segadreamcastmanuals"], &["dreamcast_"], &["dreamcast"]),
        _ => return None,
    })
}

#[derive(Debug, Clone, Default)]
pub struct Found {
    pub id: String,
    pub title: String,
    pub shelves: Vec<String>,
}

/// Words of a title that only say what the item is or which console it is on.
/// Longer names first, so "Xbox 360" does not leave "360" behind.
const NOISE: [&str; 46] = [
    "official instruction manual", "instruction booklet", "instruction manual", "instructions booklet", "operation manual", "game manual", "users manual", "user manual", "manual scan", "instructions", "booklet", "manual", "scan",
    "microsoft", "sony", "nintendo entertainment system", "super nintendo", "nintendo gamecube", "nintendo game cube", "nintendo 64", "nintendo ds", "nintendo 3ds", "nintendo wii", "sega", "nintendo switch",
    "playstation portable", "playstation 2", "playstation 3", "playstation 4", "playstation", "ps1", "ps2", "ps3", "psx", "psp", "xbox 360", "xbox360", "xbox one", "xbox", "gamecube", "game cube", "dreamcast", "saturn", "wii u", "snes", "n64",
];

/// "XBOX Manual: Halo 2 (2004)(Microsoft)(US)" -> "halo 2".
pub fn manual_title(s: &str) -> String {
    let mut depth = 0;
    let mut out = String::from(" ");
    for c in s.to_lowercase().chars() {
        match c {
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => depth = (depth - 1).max(0),
            _ if depth > 0 => {}
            c if c.is_alphanumeric() => out.push(c),
            '\'' | '’' | '™' | '®' => {}
            _ => {
                if !out.ends_with(' ') {
                    out.push(' ');
                }
            }
        }
    }
    out.push(' ');
    for n in NOISE {
        out = out.replace(&format!(" {n} "), " ");
    }
    out.trim().to_string()
}

/// How well an item fits: None when it is another game or another console;
/// lower is better (an American or English copy first).
pub fn manual_rank(title: &str, platform: &str, f: &Found) -> Option<u32> {
    let (shelves, starts, names) = shelf(platform)?;
    let (low, id) = (f.title.to_lowercase(), f.id.to_lowercase());
    let own = manual_title(&f.title);
    // The console's own words are dropped from both names alike.
    if own.is_empty() || !(same_game(title, &own) || same_game(&manual_title(title), &own)) {
        return None;
    }
    let shelved = f.shelves.iter().any(|s| shelves.contains(&s.as_str())) || starts.iter().any(|s| id.starts_with(s));
    let word = |n: &str| format!(" {} ", low.replace(|c: char| !c.is_alphanumeric(), " ")).contains(&format!(" {n} "));
    // "PlayStation 2" also says "PlayStation": the number must be the right one.
    let other = match platform {
        "ps1" => ["playstation 2", "playstation 3", "playstation 4", "playstation portable"].iter().any(|n| word(n)),
        "xbox" | "xboxog" => word("xbox 360") || word("xbox one"),
        "wii" => word("wii u"),
        "gb" => word("game boy advance") || word("gameboy advance"),
        _ => false,
    };
    if other || !(shelved || names.iter().any(|n| word(n))) {
        return None;
    }
    let tag = |list: &[&str]| list.iter().any(|t| low.contains(t));
    let foreign = tag(&["(j)", "jp", "japan", "ntsc-j", "pal", "esp", "(es", "france", "fra", "deutsch", "spielanleitung", "mode d", "ita", "pt-", "(cs", "dutch", "chinese", "korea"]);
    let usa = tag(&["(usa)", "(us)", "(u)", "[u]", "english", "eng)"]) || id.ends_with("_usa");
    Some(if usa { 0 } else if foreign { 200 } else { 100 } + (f.title.len() as u32).min(99))
}

fn ask(url: &str, q: &[(&str, &str)]) -> Result<serde_json::Value, String> {
    let r = reqwest::blocking::Client::builder()
        .user_agent(covers::USER_AGENT)
        .timeout(Duration::from_secs(20))
        .build()
        .and_then(|c| c.get(url).query(q).send())
        .map_err(|e| e.to_string())?;
    if !r.status().is_success() {
        return Err(format!("HTTP {}", r.status()));
    }
    r.json().map_err(|e| e.to_string())
}

fn manual_file(id: i64) -> std::path::PathBuf {
    paths::data_dir().join("cache").join("manuals").join(format!("{id}.json"))
}

#[derive(Serialize, Deserialize)]
struct Kept {
    /// What was looked up: a renamed game is looked up again.
    key: String,
    manual: Option<Manual>,
}

/// The scanned manual of this game on this console, kept for good; one that
/// was not there is looked for again after two weeks.
fn manual(g: &Game) -> Result<Option<Manual>, String> {
    let platform = shown_platform(g);
    if shelf(platform).is_none() {
        return Ok(None);
    }
    let key = format!("{platform}|{}", g.title);
    let file = manual_file(g.id);
    if let Some(k) = std::fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str::<Kept>(&s).ok()).filter(|k| k.key == key) {
        let age = std::fs::metadata(&file).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).unwrap_or_default();
        if k.manual.is_some() || age < Duration::from_secs(14 * 86400) {
            return Ok(k.manual);
        }
    }
    let _ = std::fs::create_dir_all(file.parent().unwrap_or(std::path::Path::new("")));
    let manual = match find_manual(&g.title, platform)? {
        Some(mut m) => {
            look_at(&mut m, &file.with_extension("jpg"))?;
            Some(m)
        }
        None => None,
    };
    if let Ok(s) = serde_json::to_string(&Kept { key, manual: manual.clone() }) {
        let _ = std::fs::write(&file, s);
    }
    Ok(manual)
}

pub fn find_manual(title: &str, platform: &str) -> Result<Option<Manual>, String> {
    let plain = art::plain_title(title);
    // Only letters and digits go in: the rest has a meaning in a query.
    let words: Vec<String> = plain.split(|c: char| !c.is_alphanumeric() && c != '\'').map(|w| w.replace('\'', " ")).filter(|w| !w.trim().is_empty()).take(8).collect();
    if words.is_empty() {
        return Ok(None);
    }
    let q = format!("mediatype:texts AND collection:consolemanuals AND title:({})", words.join(" ").to_lowercase());
    let v = ask("https://archive.org/advancedsearch.php", &[("q", &q), ("fl[]", "identifier"), ("fl[]", "title"), ("fl[]", "collection"), ("rows", "80"), ("output", "json")])?;
    let mut hits: Vec<(u32, Found)> = v["response"]["docs"]
        .as_array()
        .map(|a| a.as_slice())
        .unwrap_or_default()
        .iter()
        .map(|d| Found {
            id: d["identifier"].as_str().unwrap_or_default().to_string(),
            title: d["title"].as_str().unwrap_or_default().to_string(),
            shelves: match &d["collection"] {
                serde_json::Value::Array(a) => a.iter().filter_map(|s| s.as_str().map(String::from)).collect(),
                serde_json::Value::String(s) => vec![s.clone()],
                _ => vec![],
            },
        })
        .filter_map(|f| manual_rank(title, platform, &f).map(|r| (r, f)))
        .collect();
    hits.sort_by_key(|(r, _)| *r);
    for (_, f) in hits.into_iter().take(3) {
        let files = ask(&format!("https://archive.org/metadata/{}/files", f.id), &[])?;
        // The scanned pages are kept in one archive, a file for each page.
        let pages = files["result"].as_array().into_iter().flatten().find_map(|x| {
            let page_zip = x["format"].as_str().is_some_and(|f| f.contains("JP2 ZIP"));
            page_zip.then(|| x["filecount"].as_str().and_then(|n| n.parse::<usize>().ok()).or(x["filecount"].as_u64().map(|n| n as usize))).flatten()
        });
        if let Some(pages) = pages.filter(|n| (2..=400).contains(n)) {
            return Ok(Some(Manual { base: format!("https://archive.org/download/{}/page", f.id), id: f.id, title: f.title, pages, cover: None, cover_spread: false, spreads: false, shape: 0.0, cover_shape: 0.0 }));
        }
    }
    Ok(None)
}

/// Without the plain bars a scanner leaves at the left and right.
pub fn trim_bars(img: &image::RgbImage) -> image::RgbImage {
    let (w, h) = img.dimensions();
    let plain = |x: u32, like: u32| (0..h).step_by(4).all(|y| img.get_pixel(x, y).0.iter().zip(img.get_pixel(like, h / 2).0).all(|(a, b)| a.abs_diff(b) < 14));
    let left = (0..w / 3).take_while(|x| plain(*x, 0)).count() as u32;
    let right = (0..w / 3).take_while(|x| plain(w - 1 - *x, w - 1)).count() as u32;
    // Both sides, or it is part of the picture.
    if left < w / 20 || right < w / 20 {
        return img.clone();
    }
    image::imageops::crop_imm(img, left, 0, w - left - right, h).to_image()
}

/// How the manual was scanned (one page a picture, or two), from its first
/// pictures; its front is saved as `cover`.
pub fn look_at(m: &mut Manual, cover: &std::path::Path) -> Result<(), String> {
    const WIDE: f32 = 1.2;
    let get = |n: usize| -> Result<image::RgbImage, String> {
        let b = covers::download(&format!("{}/n{n}_w800.jpg", m.base))?;
        Ok(image::load_from_memory(&b).map_err(|e| e.to_string())?.to_rgb8())
    };
    let inside = m.pages.saturating_sub(1).min(3);
    let (first, page) = std::thread::scope(|s| {
        let page = s.spawn(|| get(inside));
        (get(0), page.join().unwrap_or_else(|_| Err("scan".into())))
    });
    let (first, page) = (trim_bars(&first?), page?);
    let shape = |i: &image::RgbImage| i.width() as f32 / i.height() as f32;
    m.spreads = shape(&page) > WIDE;
    m.shape = if m.spreads { shape(&page) / 2.0 } else { shape(&page) };
    m.cover_spread = shape(&first) > WIDE;
    let front = if m.cover_spread {
        let half = first.width() / 2;
        image::imageops::crop_imm(&first, first.width() - half, 0, half, first.height()).to_image()
    } else {
        first
    };
    m.cover_shape = shape(&front);
    image::DynamicImage::ImageRgb8(front).save_with_format(cover, image::ImageFormat::Jpeg).map_err(|e| e.to_string())?;
    m.cover = Some(cover.to_string_lossy().into_owned());
    Ok(())
}
