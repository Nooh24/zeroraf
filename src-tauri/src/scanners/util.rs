//! Helpers shared by the scanners: registry access, exe heuristics, sizes.

use std::path::{Path, PathBuf};
use walkdir::WalkDir;

#[cfg(windows)]
pub mod reg {
    use winreg::enums::*;
    use winreg::RegKey;

    pub fn hklm() -> RegKey {
        RegKey::predef(HKEY_LOCAL_MACHINE)
    }
    pub fn hkcu() -> RegKey {
        RegKey::predef(HKEY_CURRENT_USER)
    }

    pub fn open(root: &RegKey, path: &str) -> Option<RegKey> {
        root.open_subkey_with_flags(path, KEY_READ).ok()
    }

    pub fn string(key: &RegKey, name: &str) -> Option<String> {
        key.get_value::<String, _>(name).ok().filter(|s| !s.trim().is_empty())
    }

    pub fn subkeys(key: &RegKey) -> Vec<(String, RegKey)> {
        key.enum_keys()
            .filter_map(Result::ok)
            .filter_map(|name| key.open_subkey_with_flags(&name, KEY_READ).ok().map(|k| (name, k)))
            .collect()
    }

    /// Every entry of the "Uninstall" lists (64-bit, 32-bit and per-user).
    pub fn uninstall_entries() -> Vec<(String, RegKey)> {
        let mut out = vec![];
        for (root, path) in [
            (hklm(), r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            (hklm(), r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
            (hkcu(), r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        ] {
            if let Some(k) = open(&root, path) {
                out.extend(subkeys(&k));
            }
        }
        out
    }
}

/// File names (lower-case, without .exe) that are never the game itself.
const EXCLUDE_EXACT: &[&str] = &[
    "unitycrashhandler64", "unitycrashhandler32", "crashhandler", "crashreporter", "crashreportclient",
    "dxsetup", "dxwebsetup", "vcredist_x64", "vcredist_x86", "vc_redist.x64", "vc_redist.x86", "oalinst",
    "physxsetup", "ue4prereqsetup_x64", "ueprereqsetup_x64", "dotnetfx35setup", "ndp48-x86-x64-allos-enu",
    "notification_helper", "cefsharp.browsersubprocess", "qtwebengineprocess", "steamerrorreporter",
    "steamerrorreporter64", "easyanticheat_setup", "easyanticheat_eos_setup", "beservice", "beservice_x64",
    "start_protected_game", "zfgamebrowser", "dowser", "uninstall", "uninst", "setup", "install", "installer",
    "config", "configtool", "settings", "launcherpatcher", "updater", "update", "patcher", "redist",
    "python", "pythonw", "7z", "7za", "unrar", "crs-handler", "crs-uploader", "gamelaunchhelper",
    "ubisoftgamelauncher", "eosbootstrapper", "eadesktop", "origin", "battle.net", "launcherhelper",
    "cefprocess", "subprocess", "werfault", "touchup", "cleanup", "activation", "registration",
];

/// Prefix / substring patterns that mark helper executables.
const EXCLUDE_PREFIX: &[&str] = &["unins", "setup", "vcredist", "vc_redist", "dxsetup", "dotnet", "directx", "physx", "ue4prereq", "ueprereq", "oalinst", "crashpad"];
const EXCLUDE_CONTAINS: &[&str] = &["crashhandler", "crashreport", "redist", "uninstall", "installer", "launcherhelper", "errorreport", "anticheat", "_setup", "-setup", "webhelper", "browsersubprocess"];
/// Folders whose contents are never games.
const EXCLUDE_DIRS: &[&str] = &[
    "_commonredist", "commonredist", "redist", "redistributables", "directx", "dotnet", "vcredist", "support",
    "__installer", "installer", "_installer", "easyanticheat", "battleye", "prereqs", "prerequisites",
    "engine\\binaries\\thirdparty", "crashreport", "crashpad",
];

pub fn is_helper_exe(path: &Path) -> bool {
    let name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if EXCLUDE_EXACT.contains(&name.as_str()) {
        return true;
    }
    if EXCLUDE_PREFIX.iter().any(|p| name.starts_with(p)) || EXCLUDE_CONTAINS.iter().any(|p| name.contains(p)) {
        return true;
    }
    let full = path.to_string_lossy().to_ascii_lowercase();
    EXCLUDE_DIRS.iter().any(|d| full.contains(&format!("\\{d}\\")))
}

/// All non-helper exes under `dir` (bounded depth).
pub fn game_exes(dir: &Path, max_depth: usize) -> Vec<(PathBuf, u64)> {
    let mut out = vec![];
    for entry in WalkDir::new(dir)
        .max_depth(max_depth)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            let n = e.file_name().to_string_lossy().to_ascii_lowercase();
            !(e.file_type().is_dir() && EXCLUDE_DIRS.contains(&n.as_str()))
        })
        .flatten()
    {
        let p = entry.path();
        if entry.file_type().is_file()
            && p.extension().map(|e| e.eq_ignore_ascii_case("exe")).unwrap_or(false)
            && !is_helper_exe(p)
        {
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            out.push((p.to_path_buf(), size));
        }
    }
    out
}

/// Pick the most likely main executable of a game folder.
/// Score: name similar to the folder > shallow depth > large file.
pub fn best_exe(dir: &Path, exes: &[(PathBuf, u64)]) -> Option<PathBuf> {
    let folder = crate::covers::slug(&dir.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default());
    exes.iter()
        .max_by_key(|(p, size)| {
            let stem = crate::covers::slug(&p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default());
            let depth = p.strip_prefix(dir).map(|r| r.components().count()).unwrap_or(9) as i64;
            let mut score: i64 = 0;
            if !folder.is_empty() && !stem.is_empty() && (folder.contains(&stem) || stem.contains(&folder)) {
                score += 5_000;
            }
            let lname = p.to_string_lossy().to_ascii_lowercase();
            if lname.contains("win64") || lname.contains("x64") || lname.contains("shipping") {
                score += 800;
            }
            if lname.contains("launcher") {
                score -= 600;
            }
            score -= depth * 400;
            score += ((*size as f64).max(1.0).log2() * 60.0) as i64;
            score
        })
        .map(|(p, _)| p.clone())
}

/// Total size of a directory in bytes (used when the store doesn't tell us).
pub fn dir_size(dir: &Path) -> u64 {
    WalkDir::new(dir)
        .follow_links(false)
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| e.metadata().ok())
        .map(|m| m.len())
        .sum()
}

/// "Some_Game-v1.2 (GOTY)" -> "Some Game"
pub fn clean_title(raw: &str) -> String {
    // Version numbers first, while their dots are still there.
    let ver = regex::Regex::new(r"(?i)[\s_\-]*\bv\d+(\.\d+)*[a-z]?\b").unwrap();
    let mut s = ver.replace_all(raw, " ").replace(['_', '.'], " ");
    for (open, close) in [('(', ')'), ('[', ']'), ('{', '}')] {
        while let (Some(a), Some(b)) = (s.find(open), s.find(close)) {
            if b > a {
                s.replace_range(a..=b, " ");
            } else {
                break;
            }
        }
    }
    let re = regex::Regex::new(r"(?i)\b(v\d+(\.\d+)*[a-z]?|build \d+|repack|portable|gog|steam|win64|x64)\b").unwrap();
    let s = re.replace_all(&s, " ");
    s.split_whitespace().collect::<Vec<_>>().join(" ").trim_matches(['-', ' ']).to_string()
}

/// Strip quotes and arguments from a registry DisplayIcon / UninstallString value.
pub fn exe_from_command(cmd: &str) -> Option<PathBuf> {
    let c = cmd.trim();
    let path = if let Some(rest) = c.strip_prefix('"') {
        rest.split('"').next().unwrap_or("")
    } else {
        let lower = c.to_ascii_lowercase();
        match lower.find(".exe") {
            Some(i) => &c[..i + 4],
            None => c.split(',').next().unwrap_or(c),
        }
    };
    let p = PathBuf::from(path.split(',').next().unwrap_or(path).trim());
    if p.as_os_str().is_empty() { None } else { Some(p) }
}

/// A directory is a sensible root for process tracking only if it is a real
/// game folder and not something like C:\ or Program Files.
pub fn trackable_dir(dir: &str) -> bool {
    let p = Path::new(dir);
    if dir.len() < 6 || !p.is_dir() {
        return false;
    }
    let l = dir.trim_end_matches('\\').to_ascii_lowercase();
    !(l.ends_with("program files") || l.ends_with("program files (x86)") || l.ends_with("windowsapps") || l.ends_with("steamapps\\common") || l.len() <= 3)
}
