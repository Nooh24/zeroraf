//! Epic Games: JSON manifests in C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests\*.item
//! Launch: com.epicgames.launcher://apps/<AppName>?action=launch&silent=true

use crate::models::ScannedGame;
use serde_json::Value;
use std::path::PathBuf;

fn manifests_dir() -> PathBuf {
    let program_data = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());
    PathBuf::from(program_data).join(r"Epic\EpicGamesLauncher\Data\Manifests")
}

pub fn scan() -> Result<Vec<ScannedGame>, String> {
    let dir = manifests_dir();
    let Ok(rd) = std::fs::read_dir(&dir) else { return Ok(vec![]) };
    let mut out = vec![];
    for entry in rd.flatten() {
        let p = entry.path();
        if p.extension().map(|e| e != "item").unwrap_or(true) {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&p) else { continue };
        let Ok(v) = serde_json::from_str::<Value>(&text) else { continue };
        let s = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or("").to_string();
        let app_name = s("AppName");
        let title = s("DisplayName");
        if app_name.is_empty() || title.is_empty() {
            continue;
        }
        // Skip DLC / add-ons that live inside another game's folder, and incomplete installs.
        if v.get("bIsIncompleteInstall").and_then(Value::as_bool).unwrap_or(false) {
            continue;
        }
        let main_app = s("MainGameAppName");
        if !main_app.is_empty() && main_app != app_name {
            continue;
        }
        let cats: Vec<String> = v
            .get("AppCategories")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
            .unwrap_or_default();
        if !cats.is_empty() && !cats.iter().any(|c| c == "games") {
            continue;
        }
        let install = s("InstallLocation");
        let mut g = ScannedGame::new("epic", &app_name, title.trim());
        g.launch_type = "uri".into();
        g.launch_target = format!("com.epicgames.launcher://apps/{app_name}?action=launch&silent=true");
        g.install_dir = install.clone();
        g.install_size = v.get("InstallSize").and_then(Value::as_i64).unwrap_or(0);
        let exe = s("LaunchExecutable");
        if !exe.is_empty() && !install.is_empty() {
            g.icon_source = Some(PathBuf::from(&install).join(exe));
        }
        out.push(g);
    }
    Ok(out)
}
