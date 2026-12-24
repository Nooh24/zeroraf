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
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    resp.text().map_err(|e| e.to_string())
}

fn cache_file(name: &str) -> std::path::PathBuf {
    let safe: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).take(120).collect();
    paths::data_dir().join("cache").join("launchbox").join(format!("{safe}.json"))
}

fn cached<T: Serialize + for<'de> Deserialize<'de>>(name: &str, load: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    let file = cache_file(name);
    let fresh = std::fs::metadata(&file)
        .and_then(|m| m.modified())
        .map(|t| t.elapsed().map(|e| e < Duration::from_secs(CACHE_DAYS * 86400)).unwrap_or(false))
        .unwrap_or(false);
    if fresh {
        if let Some(v) = std::fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str(&s).ok()) {
            return Ok(v);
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

fn unescape(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&#x27;", "'")
        .replace("&#39;", "'")
        .replace("&quot;", "\"")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .trim()
        .to_string()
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
        let kind = if title.contains("Fanart - Box") {
            ImgKind::Other
        } else if title.contains("Box - Front - Reconstructed") {
            ImgKind::FrontReconstructed
        } else if title.contains("Box - Front Image") {
            ImgKind::Front
        } else if title.contains("Box - Back Image") {
            ImgKind::Back
        } else if title.contains("Box - Spine Image") {
            ImgKind::Spine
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

pub fn search(term: &str) -> Result<Vec<LbGame>, String> {
    let term = term.trim();
    if term.is_empty() {
        return Ok(vec![]);
    }
    cached(&format!("s_{}", crate::covers::slug(term)), || {
        Ok(parse_search(&fetch(&format!("{SITE}/games/results/{}", encode(term)))?))
    })
}

pub fn images(game_id: &str) -> Result<Vec<LbImage>, String> {
    cached(&format!("i2_{game_id}"), || Ok(parse_images(&fetch(&format!("{SITE}/games/images/{}", encode(game_id)))?)))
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
    let mut terms = vec![title.to_string()];
    if let Some((main, _)) = title.split_once([':', '-', '–']) {
        if main.trim().len() >= 3 {
            terms.push(main.trim().to_string());
        }
    }
    let mut out: Vec<(f32, LbGame)> = vec![];
    for term in terms {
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
