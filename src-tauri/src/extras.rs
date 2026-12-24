//! Hours and achievements a game's own launcher keeps on this PC, read from
//! its local files only (no sign-in, nothing sent anywhere):
//!
//! - Steam: hours and last played from `userdata/<user>/config/localconfig.vdf`;
//!   achievements from the summary the Steam client keeps for its library page,
//!   `userdata/<user>/config/librarycache/<appid>.json` (totals, the unlocked
//!   ones it highlights and the next locked ones, with names and pictures).
//! - GOG Galaxy: hours and last played from its database
//!   (`ProgramData/GOG.com/Galaxy/storage/galaxy-2.0.db`, copied first, since
//!   Galaxy keeps it open). GOG keeps no achievement list on the PC.
//!
//! Epic, Xbox, EA, Ubisoft, Battle.net and the others keep these online only.

use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Achievement {
    pub id: String,
    pub name: String,
    pub description: String,
    pub image: String,
    pub achieved: bool,
    /// Unix seconds, 0 = not unlocked.
    pub unlocked_at: i64,
    /// Share of players who have it, in percent (Steam's global figure).
    pub rarity: f64,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Achievements {
    pub total: u32,
    pub achieved: u32,
    /// What the launcher keeps locally: the unlocked ones it highlights and
    /// the next locked ones (Steam keeps up to 12 of each).
    pub list: Vec<Achievement>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct GameExtras {
    /// "Steam" / "GOG Galaxy", or empty when the launcher keeps nothing here.
    pub launcher: String,
    /// Minutes the launcher counted (it also counts play outside ZERORAF).
    pub launcher_minutes: Option<i64>,
    pub launcher_last_played: Option<i64>,
    pub achievements: Option<Achievements>,
}

pub fn for_game(source: &str, source_id: &str) -> GameExtras {
    match source {
        "steam" => steam(source_id),
        "gog" => gog(source_id),
        _ => GameExtras::default(),
    }
}

/// Hours and achievements of a game, from its launcher or RetroAchievements.
pub fn load(g: &crate::models::Game, s: &crate::models::Settings) -> Result<GameExtras, String> {
    if g.source.starts_with("emu:") {
        return retro(&g.title, &g.platform, &s.ra_user, &s.ra_key);
    }
    Ok(for_game(&g.source, &g.source_id))
}

// ---------------- New achievements while playing ----------------

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Unlocked {
    id: i64,
    items: Vec<Achievement>,
}

/// What was unlocked since the last look. The first look only learns what
/// the player already had (anything unlocked after the game started is new).
pub fn newly_unlocked(seen: &mut Option<std::collections::HashSet<String>>, list: &[Achievement], since: i64) -> Vec<Achievement> {
    let had = seen.clone().unwrap_or_default();
    let fresh = list
        .iter()
        .filter(|a| a.achieved && a.unlocked_at >= since && !had.contains(&a.id))
        .cloned()
        .collect();
    seen.get_or_insert_with(Default::default).extend(list.iter().filter(|a| a.achieved).map(|a| a.id.clone()));
    fresh
}

/// While a game runs, look for new achievements every 40 seconds: a Windows
/// notification at once, and the app's own popup when the player is back.
pub fn watch(app: tauri::AppHandle, game: crate::models::Game, settings: crate::models::Settings, done: std::sync::Arc<std::sync::atomic::AtomicBool>) {
    use std::sync::atomic::Ordering::Relaxed;
    use tauri::Emitter;
    use tauri_plugin_notification::NotificationExt;
    let emu = game.source.starts_with("emu:");
    if !(game.source == "steam" || emu && !settings.ra_user.trim().is_empty() && !settings.ra_key.trim().is_empty()) {
        return;
    }
    std::thread::spawn(move || {
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
        // A minute of slack for a PC clock that runs ahead of the server's.
        let since = now - 60;
        let mut seen = None;
        loop {
            let last = done.load(Relaxed);
            if let Ok(GameExtras { achievements: Some(a), .. }) = load(&game, &settings) {
                let items = newly_unlocked(&mut seen, &a.list, since);
                if !items.is_empty() {
                    if settings.achievement_alerts && !last {
                        let head = if settings.language == "en" { "🏆 New achievement!" } else { "🏆 إنجاز جديد!" };
                        for i in items.iter().take(3) {
                            let _ = app.notification().builder().title(head).body(format!("{}\n{}", i.name, game.title)).show();
                        }
                    }
                    let _ = app.emit("achievement-unlocked", Unlocked { id: game.id, items });
                }
            }
            if last {
                return;
            }
            for _ in 0..80 {
                if done.load(Relaxed) {
                    // The last unlocks need a moment to be recorded.
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(500));
            }
        }
    });
}

// ---------------- RetroAchievements (emulator games) ----------------
//
// Uses the user's own RetroAchievements account (user name + Web API key,
// typed in Settings). The game is found by its name in the site's list for its
// console; its achievements come from API_GetGameInfoAndUserProgress.

const RA_API: &str = "https://retroachievements.org/API";

/// RetroAchievements console ids for the platforms the app knows.
fn ra_console(platform: &str) -> Option<u32> {
    Some(match platform {
        "genesis" => 1, "n64" => 2, "snes" => 3, "gb" => 4, "gba" => 5, "gbc" => 6, "nes" => 7,
        "ps1" => 12, "gamecube" => 16, "nds" => 18, "ps2" => 21, "saturn" => 39, "dreamcast" => 40,
        "psp" => 41, "3ds" => 62, "wii" => 19,
        _ => return None,
    })
}

fn ra_client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .user_agent(concat!("ARCADE-NH/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

fn ra_get(path: &str, query: &[(&str, &str)]) -> Result<serde_json::Value, String> {
    let r = ra_client()?.get(format!("{RA_API}/{path}")).query(query).send().map_err(|e| e.to_string())?;
    if r.status().as_u16() == 401 || r.status().as_u16() == 403 {
        return Err("اسم المستخدم أو مفتاح RetroAchievements غير صحيح".into());
    }
    r.error_for_status().map_err(|e| e.to_string())?.json().map_err(|e| e.to_string())
}

/// Check an account: returns the user name as RetroAchievements writes it.
pub fn ra_check(user: &str, key: &str) -> Result<String, String> {
    let v = ra_get("API_GetUserProfile.php", &[("u", user), ("y", key)])?;
    v.get("User").and_then(|u| u.as_str()).map(String::from).ok_or_else(|| "لم يُعثر على الحساب".into())
}

/// Every game with achievements on one console: (id, title), kept on disk for
/// two weeks. This finds a game before it was ever played with the account.
fn ra_games(console: u32, key: &str) -> Vec<(u64, String)> {
    let dir = crate::paths::data_dir().join("cache").join("retroachievements");
    let file = dir.join(format!("{console}.json"));
    let read = || std::fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str::<Vec<(u64, String)>>(&s).ok());
    let fresh = std::fs::metadata(&file)
        .and_then(|m| m.modified())
        .is_ok_and(|t| t.elapsed().is_ok_and(|e| e.as_secs() < 14 * 86400));
    if fresh {
        if let Some(v) = read() {
            return v;
        }
    }
    match ra_get("API_GetGameList.php", &[("i", &console.to_string()), ("f", "1"), ("y", key)]) {
        Ok(v) => {
            let list = parse_ra_games(&v);
            if !list.is_empty() {
                let _ = std::fs::create_dir_all(&dir);
                let _ = std::fs::write(&file, serde_json::to_string(&list).unwrap_or_default());
            }
            list
        }
        Err(_) => read().unwrap_or_default(),
    }
}

/// Hacks, prototypes and bonus sets are separate entries: left out.
pub fn parse_ra_games(v: &serde_json::Value) -> Vec<(u64, String)> {
    v.as_array()
        .map(|a| {
            a.iter()
                .filter_map(|g| Some((g.get("ID")?.as_u64()?, g.get("Title")?.as_str()?.to_string())))
                .filter(|(_, t)| !t.contains('~') && !t.contains("[Subset"))
                .collect()
        })
        .unwrap_or_default()
}

/// The entry with the closest name. Titles like "Pokemon Ruby | Pokemon
/// Sapphire" hold several names: each one counts.
pub fn ra_match(title: &str, list: &[(u64, String)]) -> Option<u64> {
    list.iter()
        .map(|(id, t)| (t.split('|').map(|n| crate::art::similarity(title, n)).fold(0.0f32, f32::max), *id))
        .filter(|(s, _)| *s >= crate::art::AUTO_MATCH)
        .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal))
        .map(|(_, id)| id)
}

type RaCache = Option<(String, std::time::Instant, Vec<serde_json::Value>)>;
static RA_CACHE: std::sync::Mutex<RaCache> = std::sync::Mutex::new(None);

/// The user's played games, kept 10 minutes (one call for the whole shelf).
fn ra_played(user: &str, key: &str) -> Result<Vec<serde_json::Value>, String> {
    if let Some((u, t, v)) = RA_CACHE.lock().unwrap().as_ref() {
        if u == user && t.elapsed().as_secs() < 600 {
            return Ok(v.clone());
        }
    }
    let v = ra_get("API_GetUserCompletionProgress.php", &[("u", user), ("y", key), ("c", "500")])?;
    let list = v.get("Results").and_then(|r| r.as_array()).cloned().unwrap_or_default();
    *RA_CACHE.lock().unwrap() = Some((user.to_string(), std::time::Instant::now(), list.clone()));
    Ok(list)
}

/// "2024-05-01 18:30:00" (UTC) -> Unix seconds.
fn ra_time(s: &str) -> i64 {
    let n: Vec<i64> = s.split(|c: char| !c.is_ascii_digit()).filter(|x| !x.is_empty()).filter_map(|x| x.parse().ok()).collect();
    if n.len() < 6 {
        return 0;
    }
    let (y, m, d) = (n[0], n[1], n[2]);
    // Days from 1970-01-01 (Howard Hinnant's days_from_civil).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    days * 86400 + n[3] * 3600 + n[4] * 60 + n[5]
}

pub fn retro(title: &str, platform: &str, user: &str, key: &str) -> Result<GameExtras, String> {
    let mut out = GameExtras { launcher: "RetroAchievements".into(), ..Default::default() };
    if user.trim().is_empty() || key.trim().is_empty() {
        return Ok(GameExtras::default());
    }
    let id = match ra_console(platform) {
        Some(c) => ra_match(title, &ra_games(c, key.trim())),
        // Unknown console: look among the games played with the account.
        None => {
            let played: Vec<(u64, String)> = ra_played(user.trim(), key.trim())?
                .iter()
                .filter_map(|g| Some((g.get("GameID")?.as_u64()?, g.get("Title")?.as_str()?.to_string())))
                .collect();
            ra_match(title, &played)
        }
    };
    let Some(id) = id else { return Ok(out) };
    let info = ra_get("API_GetGameInfoAndUserProgress.php", &[("g", &id.to_string()), ("u", user.trim()), ("y", key.trim())])?;
    out.achievements = Some(parse_ra_progress(&info));
    Ok(out)
}

/// Achievements of one game from API_GetGameInfoAndUserProgress.
pub fn parse_ra_progress(info: &serde_json::Value) -> Achievements {
    let date = |v: Option<&serde_json::Value>| -> i64 { v.and_then(|d| d.as_str()).map(ra_time).unwrap_or(0) };
    let players = info.get("NumDistinctPlayers").and_then(|x| x.as_f64()).unwrap_or(0.0);
    let mut list: Vec<(i64, Achievement)> = info
        .get("Achievements")
        .and_then(|a| a.as_object())
        .map(|m| {
            m.values()
                .map(|a| {
                    let s = |k: &str| a.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
                    let at = date(a.get("DateEarnedHardcore")).max(date(a.get("DateEarned")));
                    let badge = s("BadgeName");
                    let awarded = a.get("NumAwarded").and_then(|x| x.as_f64()).unwrap_or(0.0);
                    let order = a.get("DisplayOrder").and_then(|x| x.as_i64()).unwrap_or(0);
                    (order, Achievement {
                        id: a.get("ID").map(|x| x.to_string()).unwrap_or_default(),
                        name: s("Title"),
                        description: s("Description"),
                        image: if badge.is_empty() { String::new() } else if at > 0 {
                            format!("https://media.retroachievements.org/Badge/{badge}.png")
                        } else {
                            format!("https://media.retroachievements.org/Badge/{badge}_lock.png")
                        },
                        achieved: at > 0,
                        unlocked_at: at,
                        rarity: if players > 0.0 { (awarded / players * 1000.0).round() / 10.0 } else { 0.0 },
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    // Unlocked, newest first; then the locked ones in the game's own order.
    list.sort_by(|(oa, a), (ob, b)| b.achieved.cmp(&a.achieved).then(b.unlocked_at.cmp(&a.unlocked_at)).then(oa.cmp(ob)));
    let total = list.len() as u32;
    let achieved = list.iter().filter(|(_, a)| a.achieved).count() as u32;
    Achievements { total, achieved, list: list.into_iter().map(|(_, a)| a).collect() }
}

// ---------------- Steam ----------------

fn steam(appid: &str) -> GameExtras {
    let mut out = GameExtras { launcher: "Steam".into(), ..Default::default() };
    if let Some((mins, last)) = crate::scanners::steam::playtimes().get(appid) {
        out.launcher_minutes = Some(*mins);
        out.launcher_last_played = (*last > 0).then_some(*last);
    }
    let Some(root) = crate::scanners::steam::steam_root() else { return out };
    // Every Steam user on the PC may have a summary: take the newest one.
    let mut newest: Option<(std::time::SystemTime, PathBuf)> = None;
    if let Ok(users) = std::fs::read_dir(root.join("userdata")) {
        for u in users.flatten() {
            let p = u.path().join("config").join("librarycache").join(format!("{appid}.json"));
            if let Ok(t) = p.metadata().and_then(|m| m.modified()) {
                if newest.as_ref().is_none_or(|(n, _)| t > *n) {
                    newest = Some((t, p));
                }
            }
        }
    }
    if let Some((_, p)) = newest {
        if let Ok(text) = std::fs::read_to_string(&p) {
            out.achievements = parse_steam_librarycache(&text);
        }
    }
    out
}

/// The "achievements" entry of a Steam librarycache file:
/// `[["achievements", {"version":2,"data":{"nTotal":..,"nAchieved":..,
/// "vecHighlight":[..],"vecUnachieved":[..],"vecAchievedHidden":[..]}}], ...]`.
pub fn parse_steam_librarycache(text: &str) -> Option<Achievements> {
    let v: serde_json::Value = serde_json::from_str(text).ok()?;
    let data = v.as_array()?.iter().find_map(|e| {
        let e = e.as_array()?;
        (e.first()?.as_str()? == "achievements").then(|| e.get(1)?.get("data").cloned())?
    })?;
    let total = data.get("nTotal")?.as_u64()? as u32;
    if total == 0 {
        return None;
    }
    let achieved = data.get("nAchieved").and_then(|x| x.as_u64()).unwrap_or(0) as u32;
    let mut list: Vec<Achievement> = vec![];
    for key in ["vecHighlight", "vecAchievedHidden", "vecUnachieved"] {
        for a in data.get(key).and_then(|x| x.as_array()).into_iter().flatten() {
            let s = |k: &str| a.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
            let id = s("strID");
            if id.is_empty() || list.iter().any(|x| x.id == id) {
                continue;
            }
            list.push(Achievement {
                name: s("strName"),
                description: s("strDescription"),
                image: s("strImage"),
                achieved: a.get("bAchieved").and_then(|x| x.as_bool()).unwrap_or(key != "vecUnachieved"),
                unlocked_at: a.get("rtUnlocked").and_then(|x| x.as_i64()).unwrap_or(0),
                rarity: a.get("flAchieved").and_then(|x| x.as_f64()).unwrap_or(0.0),
                id,
            });
        }
    }
    // Unlocked first (newest first), then the locked ones (most common first).
    list.sort_by(|a, b| {
        b.achieved.cmp(&a.achieved).then(b.unlocked_at.cmp(&a.unlocked_at)).then(b.rarity.total_cmp(&a.rarity))
    });
    Some(Achievements { total, achieved, list })
}

// ---------------- GOG Galaxy ----------------

fn galaxy_db() -> Option<PathBuf> {
    let base = std::env::var_os("ProgramData").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(r"C:\ProgramData"));
    let p = base.join("GOG.com").join("Galaxy").join("storage").join("galaxy-2.0.db");
    p.exists().then_some(p)
}

fn gog(product_id: &str) -> GameExtras {
    let mut out = GameExtras::default();
    let Some(db) = galaxy_db() else { return out };
    out.launcher = "GOG Galaxy".into();
    if let Some((mins, last)) = galaxy_times(&db, product_id) {
        out.launcher_minutes = Some(mins);
        out.launcher_last_played = last;
    }
    out
}

/// Galaxy keys games as "gog_<product id>". Its tables have changed between
/// versions, so every read is optional and a failure just shows nothing.
fn galaxy_times(db: &Path, product_id: &str) -> Option<(i64, Option<i64>)> {
    let tmp = std::env::temp_dir().join(format!("zeroraf-galaxy-{}.db", std::process::id()));
    std::fs::copy(db, &tmp).ok()?;
    let res = (|| {
        let conn = rusqlite::Connection::open_with_flags(&tmp, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
        let key = format!("gog_{product_id}");
        let mins: i64 = conn
            .query_row("SELECT MAX(minutesInGame) FROM GameTimes WHERE releaseKey = ?1", [&key], |r| r.get::<_, Option<i64>>(0))
            .ok()
            .flatten()?;
        let last: Option<i64> = conn
            .query_row(
                "SELECT CAST(strftime('%s', MAX(lastPlayedDate)) AS INTEGER) FROM LastPlayedDates WHERE gameReleaseKey = ?1",
                [&key],
                |r| r.get::<_, Option<i64>>(0),
            )
            .ok()
            .flatten();
        Some((mins, last))
    })();
    let _ = std::fs::remove_file(&tmp);
    res
}
