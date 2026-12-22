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
