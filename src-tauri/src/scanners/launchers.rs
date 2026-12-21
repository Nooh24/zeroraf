//! Smaller stores detected through the registry and their own data files:
//! EA app, Ubisoft Connect, Battle.net, Amazon Games, Riot and itch.io.
//! Each function is independent so one failure never blocks the others.

use super::util::{self, reg};
use crate::models::ScannedGame;
use std::path::{Path, PathBuf};

fn exe_game(source: &str, id: &str, title: &str, dir: &Path) -> Option<ScannedGame> {
    let exes = util::game_exes(dir, 3);
    let exe = util::best_exe(dir, &exes)?;
    let mut g = ScannedGame::new(source, id, title.trim());
    g.launch_type = "exe".into();
    g.launch_target = exe.to_string_lossy().to_string();
    g.work_dir = exe.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
    g.install_dir = dir.to_string_lossy().to_string();
    g.icon_source = Some(exe);
    Some(g)
}

// ---------------------------------------------------------------------------
// EA app (and legacy Origin): uninstall entries published by Electronic Arts.

pub fn scan_ea() -> Result<Vec<ScannedGame>, String> {
    let mut out = vec![];
    for (key_name, k) in reg::uninstall_entries() {
        let publisher = reg::string(&k, "Publisher").unwrap_or_default();
        if !publisher.contains("Electronic Arts") {
            continue;
        }
        let Some(title) = reg::string(&k, "DisplayName") else { continue };
        let lower = title.to_ascii_lowercase();
        if lower.contains("ea app") || lower == "origin" || lower.contains("ea desktop") || lower.contains("redistributable") {
            continue;
        }
        let Some(dir) = reg::string(&k, "InstallLocation") else { continue };
        let dir = PathBuf::from(dir);
        if !dir.is_dir() {
            continue;
        }
        // Prefer the exe named in DisplayIcon, it is usually the game itself.
        let icon_exe = reg::string(&k, "DisplayIcon").and_then(|s| util::exe_from_command(&s));
        let g = match icon_exe.filter(|p| p.is_file() && !util::is_helper_exe(p)) {
            Some(exe) => {
                let mut g = ScannedGame::new("ea", &key_name, title.trim());
                g.launch_target = exe.to_string_lossy().to_string();
                g.work_dir = exe.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
                g.install_dir = dir.to_string_lossy().to_string();
                g.icon_source = Some(exe);
                Some(g)
            }
            None => exe_game("ea", &key_name, &title, &dir),
        };
        out.extend(g);
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// Ubisoft Connect: HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs\<id>
// Launch: uplay://launch/<id>/0

pub fn scan_ubisoft() -> Result<Vec<ScannedGame>, String> {
    let Some(root) = reg::open(&reg::hklm(), r"SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs") else { return Ok(vec![]) };
    // Display names live in the matching "Uplay Install <id>" uninstall entry.
    let names: std::collections::HashMap<String, String> = reg::uninstall_entries()
        .into_iter()
        .filter_map(|(name, k)| {
            let id = name.strip_prefix("Uplay Install ")?.to_string();
            Some((id, reg::string(&k, "DisplayName")?))
        })
        .collect();
    let mut out = vec![];
    for (id, k) in reg::subkeys(&root) {
        let Some(dir) = reg::string(&k, "InstallDir") else { continue };
        let dir = PathBuf::from(dir.replace('/', "\\"));
        if !dir.is_dir() {
            continue;
        }
        let title = names
            .get(&id)
            .cloned()
            .unwrap_or_else(|| dir.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or(id.clone()));
        let mut g = ScannedGame::new("ubisoft", &id, title.trim());
        g.launch_type = "uri".into();
        g.launch_target = format!("uplay://launch/{id}/0");
        g.install_dir = dir.to_string_lossy().to_string();
        g.icon_source = util::best_exe(&dir, &util::game_exes(&dir, 2));
        out.push(g);
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// Battle.net: uninstall entries whose uninstaller is the Blizzard one.
// The "--uid=<product>" argument gives the product code used to launch:
// Battle.net.exe --exec="launch_uid <uid>"

fn battlenet_exe() -> Option<PathBuf> {
    for base in [std::env::var("ProgramFiles(x86)").ok(), std::env::var("ProgramFiles").ok()].into_iter().flatten() {
        let p = PathBuf::from(base).join(r"Battle.net\Battle.net.exe");
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

pub fn scan_battlenet() -> Result<Vec<ScannedGame>, String> {
    let Some(client) = battlenet_exe() else { return Ok(vec![]) };
    let uid_re = regex::Regex::new(r"--uid=([A-Za-z0-9_\-]+)").unwrap();
    let mut out = vec![];
    for (_, k) in reg::uninstall_entries() {
        let uninstall = reg::string(&k, "UninstallString").unwrap_or_default();
        if !uninstall.contains("Blizzard Uninstaller") && !uninstall.contains("Battle.net") {
            continue;
        }
        let Some(uid) = uid_re.captures(&uninstall).map(|c| c[1].to_string()) else { continue };
        if uid.starts_with("battle.net") || uid == "bna" {
            continue;
        }
        let Some(title) = reg::string(&k, "DisplayName") else { continue };
        let dir = reg::string(&k, "InstallLocation").unwrap_or_default();
        let mut g = ScannedGame::new("battlenet", &uid, title.trim());
        g.launch_type = "exe".into();
        g.launch_target = client.to_string_lossy().to_string();
        g.args = format!("--exec=\"launch_uid {uid}\"");
        g.install_dir = dir.clone();
        g.icon_source = reg::string(&k, "DisplayIcon").and_then(|s| util::exe_from_command(&s));
        out.push(g);
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// Amazon Games: uninstall entries using "Amazon Game Remover.exe ... -p <id>".
// Launch: amazon-games://play/<id>

pub fn scan_amazon() -> Result<Vec<ScannedGame>, String> {
    let id_re = regex::Regex::new(r"-p\s+([A-Za-z0-9\-\.]+)").unwrap();
    let mut out = vec![];
    for (_, k) in reg::uninstall_entries() {
        let uninstall = reg::string(&k, "UninstallString").unwrap_or_default();
        if !uninstall.contains("Amazon Game Remover") {
            continue;
        }
        let Some(id) = id_re.captures(&uninstall).map(|c| c[1].to_string()) else { continue };
        let Some(title) = reg::string(&k, "DisplayName") else { continue };
        let dir = reg::string(&k, "InstallLocation").unwrap_or_default();
        let mut g = ScannedGame::new("amazon", &id, title.trim());
        g.launch_type = "uri".into();
        g.launch_target = format!("amazon-games://play/{id}");
        g.install_dir = dir.clone();
        if !dir.is_empty() {
            g.icon_source = util::best_exe(Path::new(&dir), &util::game_exes(Path::new(&dir), 2));
        }
        out.push(g);
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// Riot: uninstall entries "Riot Game <product>.<patchline>" whose
// UninstallString is RiotClientServices.exe --uninstall-product=... ;
// launch with the same exe and --launch-product / --launch-patchline.

pub fn scan_riot() -> Result<Vec<ScannedGame>, String> {
    let prod_re = regex::Regex::new(r"--uninstall-product=([a-z_]+)").unwrap();
    let line_re = regex::Regex::new(r"--uninstall-patchline=([a-z_]+)").unwrap();
    let mut out = vec![];
    for (key_name, k) in reg::uninstall_entries() {
        if !key_name.starts_with("Riot Game ") {
            continue;
        }
        let uninstall = reg::string(&k, "UninstallString").unwrap_or_default();
        let Some(client) = util::exe_from_command(&uninstall).filter(|p| p.is_file()) else { continue };
        let Some(product) = prod_re.captures(&uninstall).map(|c| c[1].to_string()) else { continue };
        let patchline = line_re.captures(&uninstall).map(|c| c[1].to_string()).unwrap_or_else(|| "live".into());
        let Some(title) = reg::string(&k, "DisplayName") else { continue };
        let mut g = ScannedGame::new("riot", format!("{product}.{patchline}"), title.trim());
        g.launch_type = "exe".into();
        g.launch_target = client.to_string_lossy().to_string();
        g.args = format!("--launch-product={product} --launch-patchline={patchline}");
        g.install_dir = reg::string(&k, "InstallLocation").unwrap_or_default();
        g.icon_source = reg::string(&k, "DisplayIcon").and_then(|s| util::exe_from_command(&s));
        out.push(g);
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// itch.io: the app's butler database %APPDATA%\itch\db\butler.db (read-only).

pub fn scan_itch() -> Result<Vec<ScannedGame>, String> {
    let Some(appdata) = std::env::var_os("APPDATA") else { return Ok(vec![]) };
    let db = PathBuf::from(appdata).join(r"itch\db\butler.db");
    if !db.is_file() {
        return Ok(vec![]);
    }
    let conn = rusqlite::Connection::open_with_flags(&db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX)
        .map_err(|e| format!("itch: {e}"))?;
    let mut st = conn
        .prepare(
            "SELECT caves.id, games.title, caves.install_folder_name, install_locations.path, caves.verdict
             FROM caves JOIN games ON games.id = caves.game_id
             LEFT JOIN install_locations ON install_locations.id = caves.install_location_id",
        )
        .map_err(|e| format!("itch: {e}"))?;
    let rows = st
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<String>>(4)?,
            ))
        })
        .map_err(|e| format!("itch: {e}"))?;
    let mut out = vec![];
    for row in rows.flatten() {
        let (cave_id, title, folder, location, verdict) = row;
        let (Some(folder), Some(location)) = (folder, location) else { continue };
        let dir = PathBuf::from(location).join(folder);
        if !dir.is_dir() {
            continue;
        }
        // verdict.candidates[0].path is the main exe relative to the install folder.
        let candidate = verdict
            .and_then(|v| serde_json::from_str::<serde_json::Value>(&v).ok())
            .and_then(|v| v["candidates"][0]["path"].as_str().map(String::from))
            .map(|p| dir.join(p))
            .filter(|p| p.is_file());
        let g = match candidate {
            Some(exe) => {
                let mut g = ScannedGame::new("itch", &cave_id, title.trim());
                g.launch_target = exe.to_string_lossy().to_string();
                g.work_dir = exe.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
                g.install_dir = dir.to_string_lossy().to_string();
                g.icon_source = Some(exe);
                Some(g)
            }
            None => exe_game("itch", &cave_id, &title, &dir),
        };
        out.extend(g);
    }
    Ok(out)
}
