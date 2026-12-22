//! Steam: libraryfolders.vdf -> every library -> appmanifest_*.acf.
//! Launch: steam://rungameid/<appid>. Local cover art comes from Steam's own
//! library cache (appcache\librarycache), so no download is needed.

use super::util;
use super::vdf;
use crate::models::ScannedGame;
use std::path::{Path, PathBuf};

/// Non-game apps that appear as manifests.
const SKIP_IDS: &[&str] = &["228980", "1070560", "1391110", "1628350", "1493710", "1826330", "250820", "1007", "1113280"];

pub fn steam_root() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        use util::reg;
        let candidates = [
            reg::open(&reg::hkcu(), r"Software\Valve\Steam").and_then(|k| reg::string(&k, "SteamPath")),
            reg::open(&reg::hklm(), r"SOFTWARE\WOW6432Node\Valve\Steam").and_then(|k| reg::string(&k, "InstallPath")),
            reg::open(&reg::hklm(), r"SOFTWARE\Valve\Steam").and_then(|k| reg::string(&k, "InstallPath")),
        ];
        for c in candidates.into_iter().flatten() {
            let p = PathBuf::from(c.replace('/', "\\"));
            if p.join("steamapps").is_dir() {
                return Some(p);
            }
        }
    }
    let p = PathBuf::from(r"C:\Program Files (x86)\Steam");
    p.join("steamapps").is_dir().then_some(p)
}

fn libraries(root: &Path) -> Vec<PathBuf> {
    let mut libs = vec![root.to_path_buf()];
    let file = root.join("steamapps").join("libraryfolders.vdf");
    if let Ok(text) = std::fs::read_to_string(file) {
        let v = vdf::parse(&text);
        let lf = v.get("libraryfolders").or_else(|| v.get("LibraryFolders"));
        if let Some(lf) = lf {
            for (_, entry) in lf.entries() {
                // New format: "0" { "path" "D:\\SteamLibrary" }; old format: "1" "D:\\SteamLibrary"
                let path = match entry {
                    vdf::Vdf::Str(s) => Some(s.clone()),
                    obj => obj.str("path").map(String::from),
                };
                if let Some(p) = path {
                    let p = PathBuf::from(p.replace("\\\\", "\\"));
                    if p.join("steamapps").is_dir() && !libs.iter().any(|l| same_path(l, &p)) {
                        libs.push(p);
                    }
                }
            }
        }
    }
    libs
}

fn same_path(a: &Path, b: &Path) -> bool {
    a.to_string_lossy().trim_end_matches('\\').eq_ignore_ascii_case(b.to_string_lossy().trim_end_matches('\\'))
}

/// Find Steam's cached portrait art for an app (old and new cache layouts).
fn library_art(root: &Path, appid: &str) -> (Option<PathBuf>, Option<PathBuf>) {
    let cache = root.join("appcache").join("librarycache");
    let flat_cover = cache.join(format!("{appid}_library_600x900.jpg"));
    let flat_icon = cache.join(format!("{appid}_icon.jpg"));
    let mut cover = flat_cover.is_file().then_some(flat_cover);
    let mut icon = flat_icon.is_file().then_some(flat_icon);
    let dir = cache.join(appid);
    if dir.is_dir() && (cover.is_none() || icon.is_none()) {
        for e in walkdir::WalkDir::new(&dir).max_depth(3).into_iter().flatten() {
            let name = e.file_name().to_string_lossy().to_ascii_lowercase();
            if cover.is_none() && name.starts_with("library_600x900") {
                cover = Some(e.path().to_path_buf());
            }
            // Icons in the new layout are <sha1>.jpg directly in the app folder.
            if icon.is_none() && name.len() == 44 && name.ends_with(".jpg") && e.depth() == 1 {
                icon = Some(e.path().to_path_buf());
            }
        }
    }
    (cover, icon)
}

pub fn scan() -> Result<Vec<ScannedGame>, String> {
    let Some(root) = steam_root() else { return Ok(vec![]) };
    let mut out = vec![];
    for lib in libraries(&root) {
        let apps = lib.join("steamapps");
        let Ok(rd) = std::fs::read_dir(&apps) else { continue };
        for entry in rd.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !(name.starts_with("appmanifest_") && name.ends_with(".acf")) {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(entry.path()) else { continue };
            let v = vdf::parse(&text);
            let Some(app) = v.get("AppState") else { continue };
            let (Some(appid), Some(title)) = (app.str("appid"), app.str("name")) else { continue };
            if SKIP_IDS.contains(&appid)
                || title.starts_with("Proton")
                || title.starts_with("Steam Linux Runtime")
                || title.starts_with("Steamworks")
                || title.contains("Redistributable")
            {
                continue;
            }
            // StateFlags bit 4 = fully installed.
            let flags: u32 = app.str("StateFlags").and_then(|s| s.parse().ok()).unwrap_or(4);
            if flags & 4 == 0 {
                continue;
            }
            let install_dir = app
                .str("installdir")
                .map(|d| apps.join("common").join(d))
                .unwrap_or_default();
            let mut g = ScannedGame::new("steam", appid, title.trim());
            g.launch_type = "uri".into();
            g.launch_target = format!("steam://rungameid/{appid}");
            g.install_dir = install_dir.to_string_lossy().to_string();
            g.install_size = app.str("SizeOnDisk").and_then(|s| s.parse().ok()).unwrap_or(0);
            let (cover, icon) = library_art(&root, appid);
            g.local_cover = cover;
            g.icon_source = icon;
            if install_dir.join("mods").is_dir() || install_dir.join("Mods").is_dir() {
                g.badges.push("مودات".into());
            }
            out.push(g);
        }
    }
    Ok(out)
}

/// Play time Steam recorded for each app, from every Steam user on this PC
/// (userdata/<user>/config/localconfig.vdf): app id -> (minutes, last played).
/// With several users the larger value wins.
pub fn playtimes() -> std::collections::HashMap<String, (i64, i64)> {
    let mut out = std::collections::HashMap::new();
    let Some(root) = steam_root() else { return out };
    let Ok(users) = std::fs::read_dir(root.join("userdata")) else { return out };
    for u in users.flatten() {
        let Ok(text) = std::fs::read_to_string(u.path().join("config").join("localconfig.vdf")) else { continue };
        merge_playtimes(&mut out, &text);
    }
    out
}

pub fn merge_playtimes(out: &mut std::collections::HashMap<String, (i64, i64)>, text: &str) {
    let v = vdf::parse(text);
    let apps = v
        .get("UserLocalConfigStore")
        .and_then(|x| x.get("Software"))
        .and_then(|x| x.get("Valve"))
        .and_then(|x| x.get("Steam"))
        .and_then(|x| x.get("apps"));
    let Some(apps) = apps else { return };
    for (id, app) in apps.entries() {
        let mins: i64 = app.str("Playtime").and_then(|s| s.parse().ok()).unwrap_or(0);
        let last: i64 = app.str("LastPlayed").and_then(|s| s.parse().ok()).unwrap_or(0);
        if mins <= 0 && last <= 0 {
            continue;
        }
        let e = out.entry(id.clone()).or_insert((0, 0));
        e.0 = e.0.max(mins);
        e.1 = e.1.max(last);
    }
}
