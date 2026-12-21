//! Xbox / Microsoft Store (PC Game Pass) games.
//! `Get-AppxPackage` lists packages; a package is a game when its install
//! folder contains MicrosoftGame.config. Launch: shell:AppsFolder\<AUMID>
//! where AUMID = PackageFamilyName!AppId (AppId from AppxManifest.xml).

use crate::models::ScannedGame;
use serde::Deserialize;
use std::path::{Path, PathBuf};

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Pkg {
    name: Option<String>,
    package_family_name: Option<String>,
    install_location: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct StartApp {
    name: Option<String>,
    #[serde(rename = "AppID")]
    app_id: Option<String>,
}

#[derive(Deserialize)]
struct PsResult {
    #[serde(default)]
    pkgs: Vec<Pkg>,
    #[serde(default)]
    apps: Vec<StartApp>,
}

// Get-StartApps gives the localised display name for each AUMID, which is
// friendlier than the package name or the ms-resource strings in manifests.
const PS_SCRIPT: &str = r#"
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$pkgs = @(Get-AppxPackage | Where-Object { -not $_.IsFramework -and $_.InstallLocation -and (Test-Path (Join-Path $_.InstallLocation 'MicrosoftGame.config')) } |
  Select-Object Name, PackageFamilyName, InstallLocation)
$apps = @(Get-StartApps | Select-Object Name, AppID)
@{ pkgs = $pkgs; apps = $apps } | ConvertTo-Json -Compress -Depth 3
"#;

pub fn run_powershell(script: &str) -> Result<String, String> {
    let mut cmd = std::process::Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().map_err(|e| format!("powershell: {e}"))?;
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

/// <Application Id="..."> from AppxManifest.xml
fn app_id(dir: &Path) -> Option<String> {
    let text = std::fs::read_to_string(dir.join("AppxManifest.xml")).ok()?;
    let doc = roxmltree::Document::parse(&text).ok()?;
    doc.descendants()
        .find(|n| n.tag_name().name() == "Application")
        .and_then(|n| n.attribute("Id"))
        .map(String::from)
}

struct GameConfig {
    title: Option<String>,
    exe: Option<String>,
}

fn game_config(dir: &Path) -> GameConfig {
    let mut cfg = GameConfig { title: None, exe: None };
    let Ok(text) = std::fs::read_to_string(dir.join("MicrosoftGame.config")) else { return cfg };
    let Ok(doc) = roxmltree::Document::parse(&text) else { return cfg };
    for n in doc.descendants() {
        match n.tag_name().name() {
            "ShellVisuals" if cfg.title.is_none() => {
                cfg.title = n.attribute("DefaultDisplayName").filter(|s| !s.starts_with("ms-resource")).map(String::from)
            }
            "Executable" if cfg.exe.is_none() => cfg.exe = n.attribute("Name").map(String::from),
            _ => {}
        }
    }
    cfg
}

pub fn scan() -> Result<Vec<ScannedGame>, String> {
    let json = run_powershell(PS_SCRIPT)?;
    let json = json.trim();
    if json.is_empty() {
        return Ok(vec![]);
    }
    let res: PsResult = serde_json::from_str(json).map_err(|e| format!("xbox: {e}"))?;
    let names: std::collections::HashMap<String, String> = res
        .apps
        .into_iter()
        .filter_map(|a| Some((a.app_id?.to_ascii_lowercase(), a.name?)))
        .collect();
    let mut out = vec![];
    for p in res.pkgs {
        let (Some(family), Some(loc)) = (p.package_family_name, p.install_location) else { continue };
        let dir = PathBuf::from(&loc);
        let Some(app) = app_id(&dir) else { continue };
        let cfg = game_config(&dir);
        let aumid = format!("{family}!{app}").to_ascii_lowercase();
        let title = names
            .get(&aumid)
            .cloned()
            .or(cfg.title)
            .or(p.name.clone())
            .unwrap_or_else(|| family.clone());
        let mut g = ScannedGame::new("xbox", &family, title.trim());
        g.launch_type = "shell".into();
        g.launch_target = format!("shell:AppsFolder\\{family}!{app}");
        g.install_dir = loc.clone();
        if let Some(exe) = cfg.exe {
            g.icon_source = Some(dir.join(exe));
        }
        out.push(g);
    }
    Ok(out)
}
