//! LaunchBox Games Database (gamesdb.launchbox-app.com): box fronts and backs,
//! fan-art backgrounds and screenshots for almost every console and PC game.
//!
//! There is no public API, so the public search and image pages are read, the
//! way a browser would (the site's robots.txt allows it). Parsed results are
//! cached on disk for 30 days and requests are spaced out, so a library is
//! only looked up once.

use crate::paths;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const SITE: &str = "https://gamesdb.launchbox-app.com";
const CACHE_DAYS: u64 = 30;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LbGame {
    /// "85-god-of-war-ii"
    pub id: String,
    pub title: String,
    /// LaunchBox platform name, e.g. "Sony Playstation 2".
    pub platform: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ImgKind {
    Front,
    FrontReconstructed,
    Back,
    Spine,
    Disc,
    Cart,
    Fanart,
    Screenshot,
    TitleScreen,
    Other,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LbImage {
    pub url: String,
    pub kind: ImgKind,
    pub region: String,
}

fn client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) ZERORAF/0.5 (game launcher)")
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|e| e.to_string())
}

/// GET a page, at most one request every 350 ms.
fn fetch(url: &str) -> Result<String, String> {
    static LAST: Mutex<Option<Instant>> = Mutex::new(None);
    {
        let mut last = LAST.lock().unwrap();
        if let Some(t) = *last {
            let gap = Duration::from_millis(350);
            if t.elapsed() < gap {
                std::thread::sleep(gap - t.elapsed());
            }
        }
        *last = Some(Instant::now());
    }
    let resp = client()?.get(url).send().map_err(|e| e.to_string())?;
    // How the site says "nothing found".
    if resp.status().as_u16() == 404 {
        return Ok(String::new());
    }
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    resp.text().map_err(|e| e.to_string())
}

fn cache_file(name: &str) -> std::path::PathBuf {
    let safe: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).take(120).collect();
    paths::data_dir().join("cache").join("launchbox").join(format!("{safe}.json"))
}

/// Parsed page kept on disk for 30 days (one that had nothing: for a day).
fn cached<T: Serialize + for<'de> Deserialize<'de>>(name: &str, load: impl FnOnce() -> Result<Vec<T>, String>) -> Result<Vec<T>, String> {
    let file = cache_file(name);
    let age = std::fs::metadata(&file).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).unwrap_or(Duration::MAX);
    if age < Duration::from_secs(CACHE_DAYS * 86400) {
        if let Some(v) = std::fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str::<Vec<T>>(&s).ok()) {
            if !v.is_empty() || age < Duration::from_secs(86400) {
                return Ok(v);
            }
        }
    }
    let v = load()?;
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(s) = serde_json::to_string(&v) {
        let _ = std::fs::write(&file, s);
    }
    Ok(v)
}

fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// Text of a page as it is read: "Pok&#xE9;mon" -> "Pokémon".
pub fn unescape(s: &str) -> String {
    let s = s.replace("&amp;", "&").replace("&quot;", "\"").replace("&lt;", "<").replace("&gt;", ">");
    let mut parts = s.split("&#");
    let mut out = parts.next().unwrap_or_default().to_string();
    for p in parts {
        // A character by its number: "39;" or "x2B;".
        let sign = p.split_once(';').and_then(|(n, rest)| {
            let n = n.strip_prefix('x').map_or_else(|| n.parse().ok(), |h| u32::from_str_radix(h, 16).ok())?;
            Some((char::from_u32(n)?, rest))
        });
        match sign {
            Some((c, rest)) => { out.push(c); out.push_str(rest); }
            None => { out.push_str("&#"); out.push_str(p); }
        }
    }
    out.trim().to_string()
}

/// Text between `open` (searched from `from`) and `close`.
fn between<'a>(s: &'a str, open: &str, close: &str) -> Option<&'a str> {
    let a = s.find(open)? + open.len();
    let b = s[a..].find(close)? + a;
    Some(&s[a..b])
}

/// Inner text of the first `<tag ...>...</tag>` in `s`.
fn tag_text(s: &str, tag: &str) -> Option<String> {
    let start = s.find(&format!("<{tag}"))?;
    let rest = &s[start..];
    let gt = rest.find('>')? + 1;
    let end = rest.find(&format!("</{tag}>"))?;
    (end > gt).then(|| unescape(&rest[gt..end]))
}

pub fn parse_search(html: &str) -> Vec<LbGame> {
    let mut out = vec![];
    for chunk in html.split("href=\"/games/details/").skip(1) {
        let Some(id) = chunk.split('"').next() else { continue };
        // Each card: <h3>Title</h3><p>Platform</p>, within the next few hundred bytes.
        let card = &chunk[..chunk.len().min(2500)];
        let (Some(title), Some(platform)) = (tag_text(card, "h3"), tag_text(card, "p")) else { continue };
        if out.iter().any(|g: &LbGame| g.id == id) {
            continue;
        }
        out.push(LbGame { id: id.to_string(), title, platform });
    }
    out
}

pub fn parse_images(html: &str) -> Vec<LbImage> {
    let mut out = vec![];
    for chunk in html.split("href=\"https://images.launchbox-app.com/").skip(1) {
        let Some(file) = chunk.split('"').next() else { continue };
        let head = &chunk[..chunk.len().min(800)];
        let Some(title) = between(head, "data-title=\"", "\"") else { continue };
        let title = unescape(title);
        let region = if title.ends_with(')') {
            title.rsplit_once('(').map(|(_, r)| r.trim_end_matches(')').to_string()).unwrap_or_default()
        } else {
            String::new()
        };
        let kind = if title.contains("Fanart - Box") || title.contains("Fanart - Cart") || title.contains("Fanart - Disc") {
            ImgKind::Other
        } else if title.contains("Box - Front - Reconstructed") {
            ImgKind::FrontReconstructed
        } else if title.contains("Box - Front Image") {
            ImgKind::Front
        } else if title.contains("Box - Back Image") {
            ImgKind::Back
        } else if title.contains("Box - Spine Image") {
            ImgKind::Spine
        } else if title.contains(" - Disc Image") {
            ImgKind::Disc
        } else if title.contains(" - Cart - Front Image") {
            ImgKind::Cart
        } else if title.contains("Fanart - Background") {
            ImgKind::Fanart
        } else if title.contains("Screenshot - Gameplay") {
            ImgKind::Screenshot
        } else if title.contains("Screenshot - Game Title") {
            ImgKind::TitleScreen
        } else {
            ImgKind::Other
        };
        if kind == ImgKind::Other {
            continue;
        }
        out.push(LbImage { url: format!("https://images.launchbox-app.com/{file}"), kind, region });
    }
    out
}

/// Every result for a name, on every platform (the site gives 100 a page).
pub fn search(term: &str) -> Result<Vec<LbGame>, String> {
    search_all(term, false)
}

/// `whole`: a page that fails to load is an error, not a shorter list.
fn search_all(term: &str, whole: bool) -> Result<Vec<LbGame>, String> {
    let term = term.replace(['™', '®', '©'], "");
    let term = term.trim();
    if term.is_empty() {
        return Ok(vec![]);
    }
    let mut all: Vec<LbGame> = vec![];
    for page in 1..=30 {
        let got = cached(&format!("s3_{}_{page}", crate::covers::slug(term)), || {
            Ok(parse_search(&fetch(&format!("{SITE}/games/results/{}%7C{page}", encode(term)))?))
        });
        let got = match got {
            Ok(v) => v,
            Err(e) if page == 1 || whole => return Err(e),
            Err(_) => break,
        };
        let (full, before) = (got.len() >= 100, all.len());
        for mut g in got {
            if !all.iter().any(|o| o.id == g.id) {
                g.title = unescape(&g.title); // (one kept from before all signs were read)
                all.push(g);
            }
        }
        if !full || all.len() == before {
            break;
        }
    }
    Ok(all)
}

/// Consoles whose box a PC game may use: Sony's first, the newest first.
const SONY: [&str; 7] = ["Sony Playstation 5", "Sony Playstation 4", "Sony Playstation 3", "Sony Playstation 2", "Sony Playstation", "Sony PSP", "Sony Playstation Vita"];
const XBOX: [&str; 4] = ["Microsoft Xbox Series X/S", "Microsoft Xbox One", "Microsoft Xbox 360", "Microsoft Xbox"];

/// Place of a platform in that order; None for every other platform.
fn console_rank(platform: &str) -> Option<usize> {
    SONY.iter().chain(&XBOX).position(|p| p.eq_ignore_ascii_case(platform))
}

/// The PlayStation versions of a PC game, then the Xbox ones: the same game
/// by its exact name only, never a lookalike. An error when the site did not
/// answer, so a missing page never looks like "no PlayStation version".
pub fn console_versions(title: &str) -> Result<Vec<LbGame>, String> {
    let mut list = vec![];
    for t in terms(title) {
        list.extend(search_all(&t, true)?);
    }
    Ok(sort_consoles(title, list))
}

pub fn sort_consoles(title: &str, list: Vec<LbGame>) -> Vec<LbGame> {
    let remaster = |t: &str| {
        let t = t.to_lowercase();
        t.contains("remaster") || t.contains("definitive")
    };
    let mut v: Vec<((bool, bool, usize, bool), LbGame)> = vec![];
    for g in list {
        let Some(rank) = console_rank(&g.platform) else { continue };
        if crate::art::same_game(title, &g.title) && !v.iter().any(|(_, o)| o.id == g.id) {
            // The original's box for the original, the remaster's for the remaster.
            v.push(((rank >= SONY.len(), remaster(title) != remaster(&g.title), rank, crate::covers::slug(title) != crate::covers::slug(&g.title)), g));
        }
    }
    v.sort_by_key(|(k, _)| *k);
    v.into_iter().map(|(_, g)| g).collect()
}

/// What to search for: the name, then the name without edition words and
/// without its subtitle.
fn terms(title: &str) -> Vec<String> {
    let mut v = vec![title.to_string(), crate::art::plain_title(title)];
    if let Some((main, _)) = title.split_once([':', '-', '–']) {
        if main.trim().len() >= 3 {
            v.push(main.trim().to_string());
        }
    }
    let mut seen = std::collections::HashSet::new();
    v.retain(|t| !t.trim().is_empty() && seen.insert(crate::covers::slug(t)));
    v
}

/// Everything the site has for a name, for the picker, closest names first:
/// on every platform, this one first (a PC game: PlayStation, then Xbox), or
/// on this one `only`.
pub fn everything(title: &str, platform: &str, only: bool) -> Vec<LbGame> {
    let own = platform_names(platform).unwrap_or(&[]);
    let mut v: Vec<(i32, usize, LbGame)> = vec![];
    for g in terms(title).iter().flat_map(|t| search(t).unwrap_or_default()) {
        let mine = own.iter().any(|n| n.eq_ignore_ascii_case(&g.platform));
        if (only && !mine) || v.iter().any(|(_, _, o)| o.id == g.id) {
            continue;
        }
        let score = if crate::art::same_game(title, &g.title) { 100 } else { (crate::art::similarity(title, &g.title) * 90.0) as i32 };
        let place = match console_rank(&g.platform) {
            Some(r) if platform == "pc" => r,
            _ if mine => if platform == "pc" { 20 } else { 0 },
            Some(r) => 30 + r,
            None => 50,
        };
        v.push((-score, place, g));
    }
    v.sort_by_key(|(s, p, _)| (*s, *p));
    v.into_iter().map(|(_, _, g)| g).collect()
}

pub fn images(game_id: &str) -> Result<Vec<LbImage>, String> {
    cached(&format!("i3_{game_id}"), || Ok(parse_images(&fetch(&format!("{SITE}/games/images/{}", encode(game_id)))?)))
}

/// What the site writes about a game, for its booklet.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LbAbout {
    pub overview: String,
    pub developer: String,
    pub publisher: String,
    pub released: String,
    pub players: String,
    pub rating: String,
    pub genres: Vec<String>,
}

/// The page's data: one flat list where every value is an index into the list.
pub fn parse_about(html: &str) -> Option<LbAbout> {
    use serde_json::Value;
    let data = &html[html.find("id=\"__NUXT_DATA__\"")?..];
    let all: Vec<Value> = serde_json::from_str(between(data, ">", "</script>")?).ok()?;
    let page = all.iter().find_map(|v| v.as_object().filter(|o| o.contains_key("overview") && o.contains_key("gameDevelopers")))?;
    let at = |v: Option<&Value>| v.and_then(Value::as_u64).and_then(|i| all.get(i as usize));
    let text = |v: Option<&Value>| match at(v) {
        Some(Value::String(s)) => unescape(s),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    };
    let names = |key: &str| -> Vec<String> {
        let list = at(page.get(key)).and_then(Value::as_array).cloned().unwrap_or_default();
        list.iter().filter_map(|i| at(Some(i))?.as_object()).map(|o| text(o.get("name"))).filter(|s| !s.is_empty()).collect()
    };
    Some(LbAbout {
        overview: text(page.get("overview")),
        developer: names("gameDevelopers").into_iter().next().unwrap_or_default(),
        publisher: names("gamePublishers").pop().unwrap_or_default(),
        released: text(page.get("releaseDate")),
        players: text(page.get("maxPlayers")),
        rating: at(page.get("esrbName")).and_then(Value::as_object).map(|o| text(o.get("name"))).unwrap_or_default(),
        genres: names("gameGenres"),
    })
}

pub fn about(game_id: &str) -> Result<Option<LbAbout>, String> {
    let v = cached(&format!("a1_{game_id}"), || Ok(parse_about(&fetch(&format!("{SITE}/games/details/{}", encode(game_id)))?).into_iter().collect::<Vec<_>>()))?;
    Ok(v.into_iter().next())
}

/// Our code of a LaunchBox platform name.
pub fn platform_code(name: &str) -> Option<&'static str> {
    const CODES: [&str; 27] = ["ps1", "ps2", "ps3", "ps4", "ps5", "psp", "vita", "xboxog", "x360", "xone", "xseries", "gamecube", "wii", "wiiu", "switch", "switch2", "3ds", "nds", "gba", "gb", "snes", "nes", "n64", "genesis", "saturn", "dreamcast", "pc"];
    CODES.into_iter().find(|c| platform_names(c).is_some_and(|l| l.iter().any(|n| n.eq_ignore_ascii_case(name))))
}

/// LaunchBox's name of one of our platform codes.
pub fn platform_name(code: &str) -> Option<&'static str> {
    platform_names(code).map(|n| n[0])
}

/// LaunchBox platform names for one of our platform codes (None = any).
fn platform_names(code: &str) -> Option<&'static [&'static str]> {
    Some(match code {
        "pc" => &["Windows", "MS-DOS", "Windows 3.X"],
        "ps1" => &["Sony Playstation"],
        "ps2" => &["Sony Playstation 2"],
        "ps3" => &["Sony Playstation 3"],
        "ps4" => &["Sony Playstation 4"],
        "ps5" => &["Sony Playstation 5"],
        "psp" => &["Sony PSP"],
        "vita" => &["Sony Playstation Vita"],
        "xbox" | "xboxog" => &["Microsoft Xbox"],
        "x360" => &["Microsoft Xbox 360"],
        "xone" => &["Microsoft Xbox One"],
        "xseries" => &["Microsoft Xbox Series X/S"],
        "gamecube" => &["Nintendo GameCube"],
        "wii" => &["Nintendo Wii"],
        "wiiu" => &["Nintendo Wii U"],
        "switch" => &["Nintendo Switch"],
        "switch2" => &["Nintendo Switch 2"],
        "3ds" => &["Nintendo 3DS"],
        "nds" => &["Nintendo DS"],
        "gba" => &["Nintendo Game Boy Advance"],
        "gbc" => &["Nintendo Game Boy Color"],
        "gb" => &["Nintendo Game Boy"],
        "snes" => &["Super Nintendo Entertainment System"],
        "nes" => &["Nintendo Entertainment System"],
        "n64" => &["Nintendo 64"],
        "genesis" => &["Sega Genesis"],
        "saturn" => &["Sega Saturn"],
        "dreamcast" => &["Sega Dreamcast"],
        _ => return None,
    })
}

fn region_rank(r: &str) -> u8 {
    match r {
        "North America" | "United States" => 0,
        "" | "World" => 1,
        "Europe" | "United Kingdom" => 2,
        "Australia" | "Canada" => 3,
        "Japan" => 5,
        _ => 4,
    }
}

/// Best LaunchBox entries for a game title on a platform, with their match
/// score (0..1), best first. Tries the full name, then the name without its
/// subtitle ("Halo: Reach" -> "Halo") so the search page still finds it.
pub fn find(title: &str, platform: &str) -> Vec<(f32, LbGame)> {
    let wanted = platform_names(platform);
    let mut out: Vec<(f32, LbGame)> = vec![];
    for term in terms(title) {
        let Ok(list) = search(&term) else { continue };
        for g in list {
            if let Some(names) = wanted {
                if !names.iter().any(|n| n.eq_ignore_ascii_case(&g.platform)) {
                    continue;
                }
            }
            let s = crate::art::similarity(title, &g.title);
            if s >= 0.5 && !out.iter().any(|(_, o)| o.id == g.id) {
                out.push((s, g));
            }
        }
        if out.iter().any(|(s, _)| *s >= 0.99) {
            break;
        }
    }
    out.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    out
}

/// Images of one kind group, best region first.
pub fn pick(imgs: &[LbImage], kinds: &[ImgKind]) -> Vec<LbImage> {
    let mut v: Vec<LbImage> = imgs.iter().filter(|i| kinds.contains(&i.kind)).cloned().collect();
    v.sort_by_key(|i| (kinds.iter().position(|k| *k == i.kind).unwrap_or(9), region_rank(&i.region)));
    v
}
