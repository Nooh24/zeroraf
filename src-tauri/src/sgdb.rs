//! SteamGridDB (optional, user's own API key): extra cover (grid) and
//! background (hero) options next to the free sources in `art.rs`.
//! API docs: https://www.steamgriddb.com/api/v2

use crate::art::Kind;
use crate::models::{ArtOption, Game};
use serde_json::Value;

const BASE: &str = "https://www.steamgriddb.com/api/v2";
/// Portrait grids suitable for game cases.
const GRID_DIMENSIONS: &str = "600x900,342x482,660x930";

fn get(key: &str, path: &str) -> Result<Value, String> {
    let client = reqwest::blocking::Client::builder()
        .user_agent(crate::covers::USER_AGENT)
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .get(format!("{BASE}{path}"))
        .bearer_auth(key)
        .send()
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    if status.as_u16() == 401 {
        return Err("مفتاح SteamGridDB غير صالح".into());
    }
    let v: Value = resp.json().map_err(|e| e.to_string())?;
    if !status.is_success() || v["success"] == Value::Bool(false) {
        return Err(format!("HTTP {status}"));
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

fn list(key: &str, path: &str) -> Result<Vec<ArtOption>, String> {
    let v = get(key, path)?;
    Ok(v["data"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|g| {
                    Some(ArtOption {
                        url: g["url"].as_str()?.to_string(),
                        thumb: g["thumb"].as_str().unwrap_or(g["url"].as_str()?).to_string(),
                        width: g["width"].as_i64().unwrap_or(0),
                        height: g["height"].as_i64().unwrap_or(0),
                        source: "SteamGridDB".into(),
                    })
                })
                .collect()
        })
        .unwrap_or_default())
}

/// Options for a game (50 a page): by Steam app id when known, else by name
/// search. `exact`: only when the site has this very name.
pub fn search(key: &str, game: &Game, query: Option<&str>, kind: Kind, page: usize, exact: bool) -> Result<Vec<ArtOption>, String> {
    if key.trim().is_empty() {
        return Err("أضف مفتاح SteamGridDB في الإعدادات".into());
    }
    let (what, filter) = match kind {
        Kind::Cover => ("grids", format!("?dimensions={GRID_DIMENSIONS}&types=static")),
        Kind::Background => ("heroes", "?types=static".to_string()),
        Kind::Back | Kind::Disc | Kind::Spine => return Ok(vec![]),
    };
    let filter = format!("{filter}&page={page}");
    let custom_query = query.map(str::trim).filter(|q| !q.is_empty() && *q != game.title);
    if game.source == "steam" && custom_query.is_none() {
        if let Ok(v) = list(key, &format!("/{what}/steam/{}{filter}", game.source_id)) {
            // Past the end of the list by app id (when it has one): done.
            let first = format!("/{what}/steam/{}{}", game.source_id, filter.replace(&format!("&page={page}"), "&page=0"));
            if !v.is_empty() || (page > 0 && list(key, &first).is_ok_and(|f| !f.is_empty())) {
                return Ok(v);
            }
        }
    }
    let term = custom_query.unwrap_or(&game.title);
    let found = get(key, &format!("/search/autocomplete/{}", encode(term)))?;
    let hit = found["data"].as_array().and_then(|a| {
        a.iter().find(|g| crate::art::same_game(term, g["name"].as_str().unwrap_or(""))).or(if exact { None } else { a.first() })
    });
    let Some(id) = hit.and_then(|g| g["id"].as_i64()) else { return Ok(vec![]) };
    list(key, &format!("/{what}/game/{id}{filter}"))
}
