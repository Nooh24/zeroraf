//! Unofficial / indie games in user-chosen folders.
//!
//! The user gives one folder (e.g. D:\Games) and every game under it is found,
//! however the folders are nested:
//!   D:\Games\Hollow Path\Hollow Path.exe              -> one game
//!   D:\Games\Action\Iron Sky\bin\IronSky.exe          -> "Action" is a collection, descended into
//!   D:\Games\Star Drift v1.2\StarDrift\Binaries\Win64\StarDrift.exe -> one game
//! Helper exes (unins*, setup, crash handlers, redistributables...) are ignored.

use super::util;
use crate::models::{ExeInfo, IndieCandidate, IndieSelection, ScannedGame};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

/// How many collection levels are descended below a chosen folder.
const MAX_COLLECTION_DEPTH: usize = 4;
/// How deep inside one game folder its exe may sit (Game\Binaries\Win64\x.exe).
const GAME_EXE_DEPTH: usize = 4;

/// Sub-folder names that only ever appear *inside* a single game. A folder
/// whose children have these names is a game, not a collection of games.
const GAME_INNER_DIRS: &[&str] = &[
    "bin", "bin32", "bin64", "binaries", "win64", "win32", "x64", "x86", "64bit", "32bit", "game", "engine",
    "data", "content", "system", "exe", "launcher", "tools", "plugins", "mods", "retail", "release", "app",
    "program", "common", "main", "windows", "win", "pc", "client", "runtime", "_data",
];

pub fn candidates(folders: &[String], known_targets: &HashSet<String>) -> Vec<IndieCandidate> {
    let mut out = vec![];
    for root in folders {
        let root = PathBuf::from(root);
        let Some((subdirs, loose)) = list_dir(&root) else { continue };
        // The chosen folder may itself be a single game.
        if !loose.is_empty() {
            out.extend(candidate(&root, loose, known_targets));
        }
        for dir in subdirs {
            walk(&dir, 1, known_targets, &mut out);
        }
    }
    // The same folder can be reached twice when chosen folders overlap.
    let mut seen = HashSet::new();
    out.retain(|c| seen.insert(c.folder.to_ascii_lowercase()));
    out.sort_by(|a, b| a.already_added.cmp(&b.already_added).then(a.title.to_lowercase().cmp(&b.title.to_lowercase())));
    out
}

/// Decide whether `dir` is one game or a collection of games, and recurse.
fn walk(dir: &Path, depth: usize, known: &HashSet<String>, out: &mut Vec<IndieCandidate>) {
    let Some((subdirs, loose)) = list_dir(dir) else { return };
    // An exe right inside the folder: this folder is the game.
    if !loose.is_empty() {
        out.extend(candidate(dir, util::game_exes(dir, GAME_EXE_DEPTH), known));
        return;
    }
    // Children that contain a game exe somewhere.
    let kids: Vec<PathBuf> = subdirs.into_iter().filter(|d| !util::game_exes(d, GAME_EXE_DEPTH).is_empty()).collect();
    let looks_like_collection = !kids.is_empty()
        && depth < MAX_COLLECTION_DEPTH
        && kids.iter().all(|k| !GAME_INNER_DIRS.contains(&dir_name(k).as_str()));
    if looks_like_collection {
        for k in kids {
            walk(&k, depth + 1, known, out);
        }
    } else if !kids.is_empty() {
        out.extend(candidate(dir, util::game_exes(dir, GAME_EXE_DEPTH), known));
    }
}

/// (sub-folders, non-helper exes directly inside)
fn list_dir(dir: &Path) -> Option<(Vec<PathBuf>, Vec<(PathBuf, u64)>)> {
    let rd = std::fs::read_dir(dir).ok()?;
    let mut subdirs = vec![];
    let mut loose = vec![];
    for e in rd.flatten() {
        let p = e.path();
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_dir() {
            // Hidden / system folders such as $RECYCLE.BIN are skipped.
            let n = dir_name(&p);
            if !n.starts_with('$') && !n.starts_with('.') && n != "system volume information" {
                subdirs.push(p);
            }
        } else if ft.is_file() && p.extension().map(|x| x.eq_ignore_ascii_case("exe")).unwrap_or(false) && !util::is_helper_exe(&p) {
            loose.push((p, e.metadata().map(|m| m.len()).unwrap_or(0)));
        }
    }
    Some((subdirs, loose))
}

fn dir_name(p: &Path) -> String {
    p.file_name().map(|s| s.to_string_lossy().to_ascii_lowercase()).unwrap_or_default()
}

fn candidate(dir: &Path, mut exes: Vec<(PathBuf, u64)>, known: &HashSet<String>) -> Option<IndieCandidate> {
    let best = util::best_exe(dir, &exes)?;
    exes.sort_by(|a, b| b.1.cmp(&a.1));
    exes.truncate(12);
    if !exes.iter().any(|(p, _)| *p == best) {
        exes.push((best.clone(), 0));
    }
    let folder_name = dir.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let already = exes.iter().any(|(p, _)| known.contains(&p.to_string_lossy().to_ascii_lowercase()));
    let mut title = util::clean_title(&folder_name);
    if title.is_empty() {
        title = best.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    }
    Some(IndieCandidate {
        folder: dir.to_string_lossy().to_string(),
        title,
        exes: exes.iter().map(|(p, s)| ExeInfo { path: p.to_string_lossy().to_string(), size: *s }).collect(),
        suggested: best.to_string_lossy().to_string(),
        already_added: already,
        has_mods: has_mods(dir),
    })
}

fn has_mods(dir: &Path) -> bool {
    ["mods", "Mods", "BepInEx", "MelonLoader", "Data\\Mods"].iter().any(|m| dir.join(m).is_dir())
}

pub fn to_scanned(sel: &IndieSelection) -> ScannedGame {
    let mut g = ScannedGame::new("indie", sel.exe.to_ascii_lowercase(), sel.title.trim());
    g.launch_type = "exe".into();
    g.launch_target = sel.exe.clone();
    g.work_dir = Path::new(&sel.exe).parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
    g.install_dir = sel.folder.clone();
    g.icon_source = Some(PathBuf::from(&sel.exe));
    if sel.has_mods {
        g.badges.push("مودات".into());
    }
    g
}

/// A candidate as it is added without review (the suggested exe).
pub fn auto_selection(c: &IndieCandidate) -> IndieSelection {
    IndieSelection { title: c.title.clone(), exe: c.suggested.clone(), folder: c.folder.clone(), has_mods: c.has_mods }
}
