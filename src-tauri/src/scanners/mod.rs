//! Game discovery. Each store lives in its own module and returns
//! `ScannedGame`s; this module runs the enabled scanners in parallel, writes
//! results to the DB, fetches local art / icon colours and removes duplicates.

pub mod disc;
pub mod emulators;
pub mod epic;
pub mod gog;
pub mod indie;
pub mod launchers;
pub mod steam;
pub mod util;
pub mod vdf;
pub mod xbox;

use crate::models::{EmulatorProfile, ScanReport, ScannedGame, Settings};
use crate::{covers, db, icons};
use rusqlite::Connection;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;

type ScanFn = fn() -> Result<Vec<ScannedGame>, String>;

/// (settings key, source name, scanner)
const STORES: &[(&str, &str, ScanFn)] = &[
    ("steam", "steam", steam::scan),
    ("epic", "epic", epic::scan),
    ("gog", "gog", gog::scan),
    ("xbox", "xbox", xbox::scan),
    ("ea", "ea", launchers::scan_ea),
    ("ubisoft", "ubisoft", launchers::scan_ubisoft),
    ("battlenet", "battlenet", launchers::scan_battlenet),
    ("amazon", "amazon", launchers::scan_amazon),
    ("riot", "riot", launchers::scan_riot),
    ("itch", "itch", launchers::scan_itch),
];

/// Source priority used when the same game is found in several stores:
/// the first one in this list stays visible, the others are merged into it.
const PRIORITY: &[&str] = &["steam", "epic", "gog", "xbox", "ea", "ubisoft", "battlenet", "amazon", "riot", "itch", "indie", "manual"];

fn priority(source: &str) -> usize {
    PRIORITY.iter().position(|s| *s == source).unwrap_or(PRIORITY.len())
}

/// Run every enabled scanner and store the results.
pub fn scan_all(db: &Mutex<Connection>, settings: &Settings, emus: &[EmulatorProfile]) -> ScanReport {
    let mut report = ScanReport::default();

    // 1. Run store scanners in parallel (registry / file IO bound).
    let results: Vec<(String, Result<Vec<ScannedGame>, String>)> = std::thread::scope(|s| {
        let mut handles = vec![];
        for (key, source, f) in STORES {
            if !settings.scanner_enabled(key) {
                continue;
            }
            let f = *f;
            handles.push((source.to_string(), s.spawn(move || f())));
        }
        if settings.scanner_enabled("emulators") {
            for emu in emus.iter().filter(|e| e.enabled) {
                let source = format!("emu:{}", emu.id);
                handles.push((source, s.spawn(move || Ok(emulators::scan_profile(emu)))));
            }
        }
        handles
            .into_iter()
            .map(|(src, h)| (src, h.join().unwrap_or_else(|_| Err("scanner crashed".into()))))
            .collect()
    });

    // 2. Write to the DB.
    let mut to_art: Vec<(i64, ScannedGame)> = vec![];
    {
        let conn = db.lock().unwrap();
        for (source, res) in results {
            match res {
                Ok(games) => {
                    let mut seen = HashSet::new();
                    for g in &games {
                        match store_emulated(&conn, g) {
                            Ok(id) => {
                                seen.insert(g.source_id.clone());
                                to_art.push((id, g.clone()));
                            }
                            Err(e) => report.errors.push(format!("{source}: {e}")),
                        }
                    }
                    let _ = db::mark_missing(&conn, &source, &seen);
                    let key = if source.starts_with("emu:") { "emulators".to_string() } else { source.clone() };
                    *report.found.entry(key).or_default() += games.len();
                }
                Err(e) => report.errors.push(format!("{source}: {e}")),
            }
        }
    }

    // 2b. Games folders chosen by the user: new games are added on their own,
    //     games whose exe was removed from disk are hidden.
    if settings.scanner_enabled("indie") && !settings.indie_folders.is_empty() {
        match add_folder_games(db, &settings.indie_folders, true) {
            Ok(added) => {
                *report.found.entry("indie".into()).or_default() += added.len();
                to_art.extend(added);
            }
            Err(e) => report.errors.push(format!("indie: {e}")),
        }
        let conn = db.lock().unwrap();
        let present: HashSet<String> = db::list_games(&conn)
            .unwrap_or_default()
            .into_iter()
            .filter(|g| g.source == "indie" && std::path::Path::new(&g.launch_target).is_file())
            .map(|g| g.source_id)
            .collect();
        let _ = db::mark_missing(&conn, "indie", &present);
    }

    // 3. Local launcher art (e.g. Steam's cached 600x900 covers).
    for (id, g) in &to_art {
        if let Some(cover) = &g.local_cover {
            let conn = db.lock().unwrap();
            if let Err(e) = covers::apply_path(&conn, *id, cover, "local", false) {
                log::warn!("local cover {}: {e}", g.title);
            }
        }
    }

    // 4. Covers dropped in the covers folder by name.
    {
        let conn = db.lock().unwrap();
        let _ = covers::apply_folder_covers(&conn);
    }

    // 5. Icon colours for games that still have no cover (generated covers).
    icon_colours(db, &to_art);

    // 6. Remove duplicates across stores.
    {
        let conn = db.lock().unwrap();
        if let Err(e) = dedupe(&conn) {
            report.errors.push(e);
        }
        report.total = db::list_games(&conn).map(|g| g.iter().filter(|g| g.installed && g.merged_into.is_none()).count()).unwrap_or(0);
    }
    report
}

/// Store a scanned game. When it turns out to be another console's (or its
/// disc could be read now), its art is looked for again, and art found for
/// the wrong console goes. What the user chose stays.
fn store_emulated(conn: &Connection, g: &ScannedGame) -> Result<i64, String> {
    let before = db::disc_state(conn, &g.source, &g.source_id);
    let (id, _) = db::upsert_scanned(conn, g)?;
    let (Some(old), Some(new)) = (before, db::disc_state(conn, &g.source, &g.source_id)) else { return Ok(id) };
    let moved = old.0 != new.0;
    if moved || (old.1.is_empty() && !new.1.is_empty()) {
        if moved && !crate::wraps::users_box(conn, id) {
            covers::forget(conn, id)?;
        }
        db::look_again(conn, id)?;
    }
    Ok(id)
}

/// Find every game under `folders` and add the ones not in the library yet,
/// each with its suggested exe. The folder walk runs without holding the DB
/// lock. `skip_ignored`: leave out games the user deleted before (automatic
/// rescans); an explicit "add this folder" brings them back.
pub fn add_folder_games(db: &Mutex<Connection>, folders: &[String], skip_ignored: bool) -> Result<Vec<(i64, ScannedGame)>, String> {
    let (known, mut ignored) = {
        let conn = db.lock().unwrap();
        // Uninstalled entries don't count, so a game copied back is re-enabled.
        let known: HashSet<String> = db::list_games(&conn)?
            .into_iter()
            .filter(|g| g.installed)
            .map(|g| g.launch_target.to_ascii_lowercase())
            .collect();
        (known, db::indie_ignored(&conn))
    };
    let found = indie::candidates(folders, &known);
    let conn = db.lock().unwrap();
    let mut added = vec![];
    let mut restored = false;
    for c in found.iter().filter(|c| !c.already_added) {
        let key = c.suggested.to_ascii_lowercase();
        if ignored.contains(&key) {
            if skip_ignored {
                continue;
            }
            ignored.remove(&key);
            restored = true;
        }
        let g = indie::to_scanned(&indie::auto_selection(c));
        let (id, _) = db::upsert_scanned(&conn, &g)?;
        added.push((id, g));
    }
    if restored {
        db::set_indie_ignored(&conn, &ignored)?;
    }
    Ok(added)
}

pub fn icon_colours(db: &Mutex<Connection>, games: &[(i64, ScannedGame)]) {
    let need: Vec<(i64, PathBuf)> = {
        let conn = db.lock().unwrap();
        games
            .iter()
            .filter_map(|(id, g)| {
                let src = g.icon_source.clone()?;
                let game = db::get_game(&conn, *id).ok()?;
                (game.cover_source == "none" && game.colors.is_empty()).then_some((*id, src))
            })
            .collect()
    };
    if need.is_empty() {
        return;
    }
    // Images can be read directly; exes need their icon extracted first.
    let mut images: Vec<(i64, PathBuf)> = vec![];
    let mut exes: Vec<(i64, PathBuf)> = vec![];
    for (id, p) in need {
        let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
        if matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "ico" | "bmp" | "webp") {
            images.push((id, p));
        } else if p.is_file() {
            exes.push((id, p));
        }
    }
    images.extend(icons::extract_icons(&exes));
    let conn = db.lock().unwrap();
    for (id, img) in images {
        if let Some(colors) = covers::icon_colors(&img) {
            let _ = db::set_colors_if_empty(&conn, id, &colors);
        }
    }
}

/// Hide duplicates of the same title found in several stores behind the
/// highest-priority copy. Users can split them again (unmerge), which sets
/// `no_auto_merge` so they stay apart.
pub fn dedupe(conn: &Connection) -> Result<(), String> {
    let rows = db::dedupe_rows(conn)?;
    // Reset previous automatic merges; they're recomputed below.
    for (id, _, _, _, auto, _, _) in &rows {
        if *auto {
            db::clear_auto_merge(conn, *id)?;
        }
    }
    let mut groups: HashMap<String, Vec<(i64, String)>> = HashMap::new();
    for (id, source, title, merged, auto, no_auto, installed) in rows {
        // Emulated games are never merged with PC releases.
        if !installed || no_auto || (merged.is_some() && !auto) || source.starts_with("emu:") {
            continue;
        }
        let key = covers::slug(&title.replace(['™', '®', '©'], ""));
        if key.is_empty() {
            continue;
        }
        groups.entry(key).or_default().push((id, source));
    }
    for (_, mut list) in groups {
        if list.len() < 2 {
            continue;
        }
        list.sort_by_key(|(id, s)| (priority(s), *id));
        let keeper = list[0].0;
        for (id, _) in list.into_iter().skip(1) {
            db::merge(conn, id, keeper, true)?;
        }
    }
    Ok(())
}

/// Fill install sizes the stores didn't report (runs in the background).
pub fn fill_sizes(db: &Mutex<Connection>) {
    let todo: Vec<(i64, String)> = {
        let conn = db.lock().unwrap();
        db::list_games(&conn)
            .unwrap_or_default()
            .into_iter()
            .filter(|g| g.install_size == 0 && g.installed && util::trackable_dir(&g.install_dir))
            .map(|g| (g.id, g.install_dir))
            .collect()
    };
    for (id, dir) in todo {
        let size = util::dir_size(std::path::Path::new(&dir)) as i64;
        if size > 0 {
            let conn = db.lock().unwrap();
            let _ = db::set_install_size(&conn, id, size);
        }
    }
}
