//! GOG Galaxy: HKLM\SOFTWARE\WOW6432Node\GOG.com\Games\<gameID>.
//! Launch: the game exe directly (default), or through Galaxy if installed.

use super::util::reg;
use crate::models::ScannedGame;
use std::path::PathBuf;

pub fn galaxy_exe() -> Option<PathBuf> {
    let k = reg::open(&reg::hklm(), r"SOFTWARE\WOW6432Node\GOG.com\GalaxyClient\paths")?;
    let dir = reg::string(&k, "client")?;
    let p = PathBuf::from(dir).join("GalaxyClient.exe");
    p.is_file().then_some(p)
}

pub fn scan() -> Result<Vec<ScannedGame>, String> {
    let Some(root) = reg::open(&reg::hklm(), r"SOFTWARE\WOW6432Node\GOG.com\Games") else { return Ok(vec![]) };
    let mut out = vec![];
    for (id, k) in reg::subkeys(&root) {
        let Some(title) = reg::string(&k, "gameName").or_else(|| reg::string(&k, "GAMENAME")) else { continue };
        // DLC entries carry a dependsOn pointing at the base game.
        if reg::string(&k, "dependsOn").is_some() {
            continue;
        }
        let game_id = reg::string(&k, "gameID").unwrap_or(id);
        let path = reg::string(&k, "path").or_else(|| reg::string(&k, "PATH")).unwrap_or_default();
        let exe = reg::string(&k, "exe").or_else(|| reg::string(&k, "EXE")).unwrap_or_default();
        let work = reg::string(&k, "workingDir").unwrap_or_else(|| path.clone());
        let mut g = ScannedGame::new("gog", &game_id, title.trim());
        g.install_dir = path.clone();
        g.work_dir = work;
        g.args = reg::string(&k, "launchParam").unwrap_or_default();
        if !exe.is_empty() && PathBuf::from(&exe).is_file() {
            g.launch_type = "exe".into();
            g.launch_target = exe.clone();
            g.icon_source = Some(PathBuf::from(&exe));
        } else if let Some(galaxy) = galaxy_exe() {
            // Fallback through Galaxy.
            g.launch_type = "exe".into();
            g.launch_target = galaxy.to_string_lossy().to_string();
            g.args = format!("/command=runGame /gameId={game_id} /path=\"{path}\"");
        } else {
            continue;
        }
        out.push(g);
    }
    Ok(out)
}
