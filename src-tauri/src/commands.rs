//! Tauri commands called from the frontend (see src/api.ts).
//! Slow work (scans, downloads, image processing) runs on blocking threads so
//! the UI never stalls.

use crate::models::*;
use crate::scanners::{self, emulators, indie};
use crate::{covers, db, launcher, paths, AppState};
use base64::Engine;
use std::collections::HashSet;
use tauri::{AppHandle, Emitter, Manager, State};

type R<T> = Result<T, String>;

/// Run a closure with the DB on a blocking thread.
async fn blocking<T: Send + 'static>(app: &AppHandle, f: impl FnOnce(&AppHandle) -> R<T> + Send + 'static) -> R<T> {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || f(&app)).await.map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------------------
// Library

#[tauri::command]
pub fn list_games(state: State<'_, AppState>) -> R<Vec<Game>> {
    db::list_games(&state.db.lock().unwrap())
}

#[tauri::command]
pub fn update_game(app: AppHandle, state: State<'_, AppState>, game: Game) -> R<Game> {
    let conn = state.db.lock().unwrap();
    let was = db::get_game(&conn, game.id)?;
    let now = db::update_game_user(&conn, &game)?;
    crate::contents::new_box(&was, &now);
    let strip = |g: &Game| g.box_case == crate::wraps::STRIP_BOX;
    if was.platform != now.platform || strip(&was) != strip(&now) {
        // Its covers are looked for again: those of the box it is in now.
        db::look_again(&conn, now.id)?;
        dress(&app, now.id);
    }
    db::get_game(&conn, game.id)
}

/// A game that is new, or in another box now: its own cover first, without
/// waiting for a run that is going, then whatever else is missing.
fn dress(app: &AppHandle, id: i64) {
    let app = app.clone();
    std::thread::spawn(move || {
        if crate::wraps::refit(&app.state::<AppState>().db, id) {
            let _ = app.emit("library-changed", ());
        }
        spawn_followups(&app);
    });
}

#[tauri::command]
pub async fn add_manual_game(app: AppHandle, input: ManualGameInput) -> R<Game> {
    blocking(&app, move |app| {
        let state = app.state::<AppState>();
        let id = {
            let conn = state.db.lock().unwrap();
            let source = "manual";
            let id = db::insert_manual(&conn, &input, source)?;
            let _ = covers::apply_folder_covers(&conn);
            id
        };
        // Icon colours for the generated cover.
        if input.launch_type == "exe" && input.launch_target.to_ascii_lowercase().ends_with(".exe") {
            let icons = crate::icons::extract_icons(&[(id, input.launch_target.clone().into())]);
            if let Some((_, png)) = icons.first() {
                if let Some(colors) = covers::icon_colors(png) {
                    let _ = db::set_colors_if_empty(&state.db.lock().unwrap(), id, &colors);
                }
            }
        }
        dress(app, id); // (not at the next start)
        let conn = state.db.lock().unwrap();
        db::get_game(&conn, id)
    })
    .await
}

#[tauri::command]
pub fn delete_game(state: State<'_, AppState>, id: i64) -> R<()> {
    db::delete_game(&state.db.lock().unwrap(), id)?;
    crate::songs::forget(id);
    Ok(())
}

#[tauri::command]
pub fn launch_game(app: AppHandle, id: i64) -> R<()> {
    launcher::launch(&app, id)
}

#[tauri::command]
pub fn merge_games(state: State<'_, AppState>, source_id: i64, target_id: i64) -> R<()> {
    db::merge(&state.db.lock().unwrap(), source_id, target_id, false)
}

#[tauri::command]
pub fn unmerge_game(state: State<'_, AppState>, id: i64) -> R<()> {
    db::unmerge(&state.db.lock().unwrap(), id)
}

// ---------------------------------------------------------------------------
// Scanning

#[tauri::command]
pub async fn scan_all(app: AppHandle) -> R<ScanReport> {
    blocking(&app, |app| {
        let state = app.state::<AppState>();
        // Only one scan at a time.
        let _guard = state.scan_lock.lock().unwrap();
        let (settings, emus) = {
            let conn = state.db.lock().unwrap();
            (db::get_settings(&conn), db::list_emulators(&conn)?)
        };
        let report = scanners::scan_all(&state.db, &settings, &emus);
        // Background follow-ups: install sizes and online art.
        let _ = settings;
        spawn_followups(app);
        Ok(report)
    })
    .await
}

/// After the library changed: fetch missing art, then fill install sizes.
/// The UI is told to reload as covers arrive.
fn spawn_followups(app: &AppHandle) {
    // Asked for while a run is going (games added meanwhile): one more run
    // follows it, or the new games would wait for the next start.
    static ASKED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    let order = std::sync::atomic::Ordering::SeqCst;
    ASKED.store(true, order);
    let app2 = app.clone();
    std::thread::spawn(move || {
        let state = app2.state::<AppState>();
        // One art run at a time (scans and folder adds can overlap).
        while ASKED.load(order) {
            let Ok(_g) = state.art_lock.try_lock() else { return };
            ASKED.store(false, order);
            let notify = || {
                let _ = app2.emit("library-changed", ());
            };
            // Boxes first: a PC game gets its PlayStation / Xbox box, not the
            // store picture and then the box.
            crate::art::quick_fronts(&state.db, &notify);
            crate::wraps::auto_fill(&state.db, &notify);
            crate::art::auto_fill(&state.db, &notify);
            scanners::fill_sizes(&state.db);
            notify();
        }
    });
}

/// Look online again for every game that still lacks a cover or background.
#[tauri::command]
pub fn refresh_art(app: AppHandle, state: State<'_, AppState>) -> R<()> {
    db::reset_art_tried(&state.db.lock().unwrap())?;
    crate::wraps::reset_tried();
    spawn_followups(&app);
    Ok(())
}

#[tauri::command]
pub async fn scan_indie_folders(app: AppHandle) -> R<Vec<IndieCandidate>> {
    blocking(&app, |app| {
        let state = app.state::<AppState>();
        let (folders, known) = {
            let conn = state.db.lock().unwrap();
            let s = db::get_settings(&conn);
            let known: HashSet<String> = db::list_games(&conn)?
                .into_iter()
                .map(|g| g.launch_target.to_ascii_lowercase())
                .collect();
            (s.indie_folders, known)
        };
        Ok(indie::candidates(&folders, &known))
    })
    .await
}

/// One step: remember `path` as a games folder and add every game found
/// under it (nested folders included). Returns how many were new.
#[tauri::command]
pub async fn add_games_folder(app: AppHandle, path: String) -> R<FolderAddResult> {
    blocking(&app, move |app| {
        if !std::path::Path::new(&path).is_dir() {
            return Err("هذا ليس مجلداً".into());
        }
        let state = app.state::<AppState>();
        let _guard = state.scan_lock.lock().unwrap();
        {
            let conn = state.db.lock().unwrap();
            let mut s = db::get_settings(&conn);
            if !s.indie_folders.iter().any(|f| f.eq_ignore_ascii_case(&path)) {
                s.indie_folders.push(path.clone());
                db::save_settings(&conn, &s)?;
            }
        }
        let added = scanners::add_folder_games(&state.db, std::slice::from_ref(&path), false)?;
        let total = {
            let conn = state.db.lock().unwrap();
            let _ = covers::apply_folder_covers(&conn);
            let _ = scanners::dedupe(&conn);
            let known: HashSet<String> = db::list_games(&conn)?.into_iter().map(|g| g.launch_target.to_ascii_lowercase()).collect();
            drop(conn);
            indie::candidates(std::slice::from_ref(&path), &known).len()
        };
        scanners::icon_colours(&state.db, &added);
        spawn_followups(app);
        Ok(FolderAddResult { added: added.len(), total })
    })
    .await
}

#[tauri::command]
pub async fn add_indie_games(app: AppHandle, items: Vec<IndieSelection>) -> R<usize> {
    blocking(&app, move |app| {
        let state = app.state::<AppState>();
        let mut added = vec![];
        {
            let conn = state.db.lock().unwrap();
            for it in &items {
                let g = indie::to_scanned(it);
                let (id, _) = db::upsert_scanned(&conn, &g)?;
                added.push((id, std::path::PathBuf::from(&it.exe)));
            }
            let _ = covers::apply_folder_covers(&conn);
            let _ = scanners::dedupe(&conn);
        }
        for (id, png) in crate::icons::extract_icons(&added) {
            if let Some(colors) = covers::icon_colors(&png) {
                let _ = db::set_colors_if_empty(&state.db.lock().unwrap(), id, &colors);
            }
        }
        Ok(added.len())
    })
    .await
}

// ---------------------------------------------------------------------------
// Covers

#[tauri::command]
pub async fn set_cover_from_path(app: AppHandle, id: i64, path: String) -> R<Game> {
    blocking(&app, move |app| {
        let state = app.state::<AppState>();
        let conn = state.db.lock().unwrap();
        covers::apply_path(&conn, id, std::path::Path::new(&path), "user", true)?;
        db::get_game(&conn, id)
    })
    .await
}

#[tauri::command]
pub async fn set_cover_from_bytes(app: AppHandle, id: i64, data: String) -> R<Game> {
    blocking(&app, move |app| {
        let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim()).map_err(|e| e.to_string())?;
        let state = app.state::<AppState>();
        let conn = state.db.lock().unwrap();
        covers::apply(&conn, id, &bytes, "user", &format!("paste|{}", now()), true)?;
        db::get_game(&conn, id)
    })
    .await
}

#[tauri::command]
pub async fn set_cover_from_url(app: AppHandle, id: i64, url: String) -> R<Game> {
    blocking(&app, move |app| {
        // Picked by the user, whatever the site: rescans never replace it.
        crate::wraps::pick_front(&app.state::<AppState>().db, id, url.trim())
    })
    .await
}

#[tauri::command]
pub fn clear_cover(state: State<'_, AppState>, id: i64) -> R<Game> {
    let conn = state.db.lock().unwrap();
    covers::clear(&conn, id)?;
    db::get_game(&conn, id)
}

/// Background from a local file, or `None` to remove it (it then stays empty:
/// automatic filling won't bring one back).
#[tauri::command]
pub async fn set_background_from_path(app: AppHandle, id: i64, path: Option<String>) -> R<Game> {
    blocking(&app, move |app| {
        let state = app.state::<AppState>();
        let conn = state.db.lock().unwrap();
        match path {
            Some(p) => {
                let bytes = std::fs::read(&p).map_err(|e| format!("{p}: {e}"))?;
                crate::art::apply_background(&conn, id, &bytes, "user")?;
            }
            None => {
                let _ = std::fs::remove_file(paths::bg_dir().join(format!("{id}.jpg")));
                db::set_background(&conn, id, None, "cleared")?;
            }
        }
        db::get_game(&conn, id)
    })
    .await
}

#[tauri::command]
pub async fn set_background_from_url(app: AppHandle, id: i64, url: String) -> R<Game> {
    blocking(&app, move |app| {
        let bytes = covers::download(url.trim())?;
        let state = app.state::<AppState>();
        let conn = state.db.lock().unwrap();
        crate::art::apply_background(&conn, id, &bytes, "user")?;
        db::get_game(&conn, id)
    })
    .await
}

#[tauri::command]
pub async fn set_background_from_bytes(app: AppHandle, id: i64, data: String) -> R<Game> {
    blocking(&app, move |app| {
        let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim()).map_err(|e| e.to_string())?;
        let state = app.state::<AppState>();
        let conn = state.db.lock().unwrap();
        crate::art::apply_background(&conn, id, &bytes, "user")?;
        db::get_game(&conn, id)
    })
    .await
}

/// Back cover from a local file, or `None` to remove it (the generated back
/// is shown instead).
#[tauri::command]
pub async fn set_back_from_path(app: AppHandle, id: i64, path: Option<String>) -> R<Game> {
    blocking(&app, move |app| {
        let state = app.state::<AppState>();
        let conn = state.db.lock().unwrap();
        match path {
            Some(p) => {
                let bytes = std::fs::read(&p).map_err(|e| format!("{p}: {e}"))?;
                crate::art::apply_back(&conn, id, &bytes)?;
                paths::set_own_box(id);
            }
            None => {
                let _ = std::fs::remove_file(paths::back_dir().join(format!("{id}.jpg")));
                paths::set_own_box(id);
                db::touch(&conn, id)?;
            }
        }
        db::get_game(&conn, id)
    })
    .await
}

#[tauri::command]
pub async fn set_back_from_url(app: AppHandle, id: i64, url: String) -> R<Game> {
    blocking(&app, move |app| {
        let bytes = covers::download(url.trim())?;
        let state = app.state::<AppState>();
        let conn = state.db.lock().unwrap();
        crate::art::apply_back(&conn, id, &bytes)?;
        paths::set_own_box(id);
        db::get_game(&conn, id)
    })
    .await
}

#[tauri::command]
pub async fn set_back_from_bytes(app: AppHandle, id: i64, data: String) -> R<Game> {
    blocking(&app, move |app| {
        let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim()).map_err(|e| e.to_string())?;
        let state = app.state::<AppState>();
        let conn = state.db.lock().unwrap();
        crate::art::apply_back(&conn, id, &bytes)?;
        paths::set_own_box(id);
        db::get_game(&conn, id)
    })
    .await
}

/// The bytes of a picture from a file, a link or pasted data; None = remove.
fn picture_bytes(path: Option<String>, url: Option<String>, data: Option<String>) -> R<Option<Vec<u8>>> {
    Ok(if let Some(p) = path {
        Some(std::fs::read(&p).map_err(|e| format!("{p}: {e}"))?)
    } else if let Some(u) = url {
        Some(covers::download(u.trim())?)
    } else if let Some(d) = data {
        Some(base64::engine::general_purpose::STANDARD.decode(d.trim()).map_err(|e| e.to_string())?)
    } else {
        None
    })
}

/// The picture of the disc or cartridge; nothing = remove (it is then drawn
/// from the cover, and stays that way).
#[tauri::command]
pub async fn set_disc(app: AppHandle, id: i64, path: Option<String>, url: Option<String>, data: Option<String>) -> R<Game> {
    blocking(&app, move |app| {
        let bytes = picture_bytes(path, url, data)?;
        let state = app.state::<AppState>();
        let conn = state.db.lock().unwrap();
        match bytes {
            Some(b) => crate::art::apply_disc(&conn, id, &b, crate::contents::on_disc(&db::get_game(&conn, id)?))?,
            None => {
                crate::art::clear_disc(id);
                db::touch(&conn, id)?;
            }
        }
        paths::set_own_disc(id);
        db::get_game(&conn, id)
    })
    .await
}

/// Only the side of the box; nothing = remove.
#[tauri::command]
pub async fn set_spine(app: AppHandle, id: i64, path: Option<String>, url: Option<String>, data: Option<String>) -> R<Game> {
    blocking(&app, move |app| {
        let bytes = picture_bytes(path, url, data)?;
        let state = app.state::<AppState>();
        let conn = state.db.lock().unwrap();
        match bytes {
            Some(b) => crate::art::apply_spine(id, &image::load_from_memory(&b).map_err(|e| format!("الصورة غير صالحة: {e}"))?)?,
            None => {
                let _ = std::fs::remove_file(paths::back_dir().join(format!("{id}_spine.jpg")));
            }
        }
        paths::set_own_box(id);
        db::touch(&conn, id)?;
        db::get_game(&conn, id)
    })
    .await
}

/// The disc of a game whose box is being opened, looked up the first time.
/// None = nothing new.
#[tauri::command]
pub async fn box_disc(app: AppHandle, id: i64) -> R<Option<Game>> {
    blocking(&app, move |app| crate::contents::fill_disc(&app.state::<AppState>().db, id)).await
}

/// The booklet in the box: the scanned manual, or what is known of the game.
#[tauri::command]
pub async fn box_booklet(app: AppHandle, id: i64) -> R<crate::contents::Booklet> {
    blocking(&app, move |app| {
        let (game, on) = {
            let state = app.state::<AppState>();
            let conn = state.db.lock().unwrap();
            (db::get_game(&conn, id)?, db::get_settings(&conn).auto_art)
        };
        Ok(crate::contents::booklet(&game, on))
    })
    .await
}

/// Scanned manuals to choose the game's booklet from.
#[tauri::command]
pub async fn booklet_options(app: AppHandle, id: i64, query: Option<String>) -> R<Vec<ArtOption>> {
    blocking(&app, move |app| {
        let game = db::get_game(&app.state::<AppState>().db.lock().unwrap(), id)?;
        crate::contents::choices(&game, query.as_deref())
    })
    .await
}

/// The game's own music, to play now (see songs.rs).
#[tauri::command]
pub async fn game_songs(app: AppHandle, id: i64) -> R<crate::songs::GameSongs> {
    blocking(&app, move |app| {
        let game = db::get_game(&app.state::<AppState>().db.lock().unwrap(), id)?;
        crate::songs::for_game(id, &game.title, &game.platform)
    })
    .await
}

/// Tracks to choose from by name.
#[tauri::command]
pub async fn song_options(app: AppHandle, query: String) -> R<Vec<crate::songs::Song>> {
    blocking(&app, move |_| crate::songs::search(query.trim())).await
}

/// The user's choice: a track, a file, "off", or nothing = automatic again.
#[tauri::command]
pub async fn set_game_song(app: AppHandle, id: i64, track: Option<u64>, path: Option<String>, off: bool) -> R<()> {
    blocking(&app, move |_| match (track, path) {
        (Some(t), _) => crate::songs::set_song(id, t),
        (_, Some(p)) => crate::songs::set_file(id, std::path::Path::new(&p)),
        _ if off => crate::songs::set_off(id),
        _ => {
            crate::songs::forget(id);
            Ok(())
        }
    })
    .await
}

/// The booklet the user wants: a scan's id, "made" = the app's own one,
/// nothing = found automatically again.
#[tauri::command]
pub async fn set_booklet(app: AppHandle, id: i64, pick: Option<String>) -> R<crate::contents::Booklet> {
    blocking(&app, move |app| {
        let (game, on) = {
            let state = app.state::<AppState>();
            let conn = state.db.lock().unwrap();
            (db::get_game(&conn, id)?, db::get_settings(&conn).auto_art)
        };
        crate::contents::choose(id, pick.as_deref())?;
        Ok(crate::contents::booklet(&game, on))
    })
    .await
}

/// Full cover (back | spine | front) from a file, a link (or one of the
/// picker's options) or pasted bytes; nothing = remove.
#[tauri::command]
pub async fn set_wrap(app: AppHandle, id: i64, path: Option<String>, url: Option<String>, data: Option<String>) -> R<Game> {
    blocking(&app, move |app| {
        use crate::wraps::{self, Wrap};
        let state = app.state::<AppState>();
        let wrap = if let Some(p) = path {
            Wrap::Full(std::fs::read(&p).map_err(|e| format!("{p}: {e}"))?)
        } else if let Some(u) = &url {
            wraps::fetch(u.trim())?
        } else if let Some(d) = data {
            Wrap::Full(base64::engine::general_purpose::STANDARD.decode(d.trim()).map_err(|e| e.to_string())?)
        } else {
            // Remove: the spine and back go; the front stays.
            let conn = state.db.lock().unwrap();
            let _ = std::fs::remove_file(paths::back_dir().join(format!("{id}_spine.jpg")));
            let _ = std::fs::remove_file(paths::back_dir().join(format!("{id}.jpg")));
            paths::set_own_box(id);
            db::touch(&conn, id)?;
            return db::get_game(&conn, id);
        };
        let conn = state.db.lock().unwrap();
        wraps::pick_wrap(&conn, id, &wrap, url.as_deref().map(str::trim))
    })
    .await
}

/// Open a web page in the default browser (http/https only). Telegram chats
/// open in the Telegram app when it is installed.
/// (Not through explorer.exe: it opens the Documents folder instead of any
/// link longer than about 260 characters.)
#[tauri::command]
pub async fn open_url(app: AppHandle, url: String) -> R<()> {
    not_locked()?;
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("رابط غير مسموح".into());
    }
    blocking(&app, move |_| {
        if let Some(chat) = telegram_app_link(&url).filter(|_| telegram_installed()) {
            if crate::launcher::open_link(&chat).is_ok() {
                return Ok(());
            }
        }
        crate::launcher::open_link(&url)
    })
    .await
}

/// https://t.me/name?text=... -> tg://resolve?domain=name&text=...
pub(crate) fn telegram_app_link(url: &str) -> Option<String> {
    let rest = url.strip_prefix("https://t.me/")?;
    let (name, query) = rest.split_once('?').unwrap_or((rest, ""));
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    Some(if query.is_empty() { format!("tg://resolve?domain={name}") } else { format!("tg://resolve?domain={name}&{query}") })
}

/// Is there a program for tg:// links, and is it still on the disk?
#[cfg(windows)]
fn telegram_installed() -> bool {
    use winreg::{enums::HKEY_CLASSES_ROOT, RegKey};
    let Ok(key) = RegKey::predef(HKEY_CLASSES_ROOT).open_subkey(r"tg\shell\open\command") else { return false };
    let command: String = key.get_value("").unwrap_or_default();
    let exe = match command.trim().strip_prefix('"') {
        Some(rest) => rest.split('"').next().unwrap_or(""),
        None => command.split_whitespace().next().unwrap_or(""),
    };
    !exe.is_empty() && std::path::Path::new(exe).is_file()
}
#[cfg(not(windows))]
fn telegram_installed() -> bool { false }

/// One page of cover or background choices (null: no more).
/// `kind`: "cover" | "background". `query`: a different name to search for.
#[tauri::command]
pub async fn art_options(app: AppHandle, id: i64, kind: String, query: Option<String>, page: Option<usize>, console: Option<String>) -> R<Option<Vec<ArtOption>>> {
    blocking(&app, move |app| {
        let (key, game) = {
            let state = app.state::<AppState>();
            let conn = state.db.lock().unwrap();
            (db::get_settings(&conn).sgdb_key, db::get_game(&conn, id)?)
        };
        let console = console.as_deref().filter(|c| crate::launchbox::platform_name(c).is_some());
        if kind == "wrap" {
            return Ok(crate::wraps::options(&game, query.as_deref(), page.unwrap_or(0), console));
        }
        Ok(crate::art::options(&game, crate::art::Kind::parse(&kind), &key, query.as_deref(), page.unwrap_or(0), console))
    })
    .await
}

#[tauri::command]
pub async fn rescan_cover_folder(app: AppHandle) -> R<usize> {
    blocking(&app, |app| covers::apply_folder_covers(&app.state::<AppState>().db.lock().unwrap())).await
}

// ---------------------------------------------------------------------------
// Settings

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Settings {
    let s = db::get_settings(&state.db.lock().unwrap());
    s
}

/// Turn the kids lock on or off (window, quitting and keyboard).
pub fn set_child_lock(on: bool) {
    CHILD_LOCK.store(on, std::sync::atomic::Ordering::Relaxed);
    crate::kiosk::set(on);
}

/// Kids lock: while on, the window cannot be closed (Alt+F4 included) and
/// the app cannot be quit from the quick menu.
pub static CHILD_LOCK: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Refuses anything that would leave the app while the kids lock is on.
fn not_locked() -> R<()> {
    if CHILD_LOCK.load(std::sync::atomic::Ordering::Relaxed) {
        return Err("قفل الأطفال مفعّل".into());
    }
    Ok(())
}

/// Quit the app (the quick menu's "Close ARCADE N&H").
#[tauri::command]
pub fn quit_app(app: AppHandle) -> R<()> {
    not_locked()?;
    app.exit(0);
    Ok(())
}

/// Turn the kids lock on or off. Turning it off needs a grown-up's PIN when a
/// grown-up profile has one.
#[tauri::command]
pub fn lock_kids(app: AppHandle, state: State<'_, AppState>, on: bool, pin: Option<String>) -> R<Settings> {
    let conn = state.db.lock().unwrap();
    if !on && db::parent_pin_set(&conn) && !db::check_parent_pin(&conn, pin.as_deref().unwrap_or("")) {
        return Err("رمز PIN غير صحيح".into());
    }
    let mut s = db::get_settings(&conn);
    s.child_lock = on;
    db::save_settings(&conn, &s)?;
    drop(conn);
    set_child_lock(on);
    // Full screen while locked, so the taskbar is out of reach.
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_fullscreen(s.fullscreen || on);
    }
    Ok(s)
}

#[tauri::command]
pub fn save_settings(app: AppHandle, state: State<'_, AppState>, mut settings: Settings) -> R<Settings> {
    // Only lock_kids changes the lock: a settings page opened before it was
    // turned on must not turn it off again when saved.
    settings.child_lock = CHILD_LOCK.load(std::sync::atomic::Ordering::Relaxed);
    db::save_settings(&state.db.lock().unwrap(), &settings)?;
    crate::guide::set_mode(&settings.guide_mode);
    if let Err(e) = crate::set_autostart(settings.autostart) {
        log::warn!("autostart: {e}");
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_fullscreen(settings.fullscreen || settings.child_lock);
    }
    Ok(settings)
}

// ---------------------------------------------------------------------------
// Emulators

#[tauri::command]
pub fn list_emulators(state: State<'_, AppState>) -> R<Vec<EmulatorProfile>> {
    db::list_emulators(&state.db.lock().unwrap())
}

#[tauri::command]
pub fn emulator_presets() -> Vec<EmulatorProfile> {
    emulators::presets()
}

#[tauri::command]
pub fn save_emulator(state: State<'_, AppState>, profile: EmulatorProfile) -> R<EmulatorProfile> {
    let conn = state.db.lock().unwrap();
    let id = db::save_emulator(&conn, &profile)?;
    db::get_emulator(&conn, id)
}

#[tauri::command]
pub fn delete_emulator(state: State<'_, AppState>, id: i64) -> R<()> {
    db::delete_emulator(&state.db.lock().unwrap(), id)
}

#[tauri::command]
pub fn retroarch_cores(state: State<'_, AppState>, emulator_id: i64) -> R<Vec<String>> {
    let emu = db::get_emulator(&state.db.lock().unwrap(), emulator_id)?;
    Ok(emulators::retroarch_cores(&emu))
}

// ---------------------------------------------------------------------------
// System

#[tauri::command]
pub async fn emulators_page(app: AppHandle) -> R<crate::emudl::Page> {
    blocking(&app, |app| crate::emudl::page(app)).await
}

/// Download or update one of the listed emulators. False = already the newest.
#[tauri::command]
pub async fn download_emulator(app: AppHandle, preset: String) -> R<bool> {
    not_locked()?;
    blocking(&app, move |app| crate::emudl::download(app, &preset)).await
}

#[tauri::command]
pub fn cancel_emulator_download() {
    crate::emudl::cancel();
}

#[tauri::command]
pub async fn open_emulator(app: AppHandle, id: i64) -> R<()> {
    not_locked()?;
    blocking(&app, move |app| crate::emudl::open(app, id)).await
}

#[tauri::command]
pub async fn remove_emulator(app: AppHandle, id: i64) -> R<()> {
    not_locked()?;
    blocking(&app, move |app| crate::emudl::remove(app, id)).await
}

/// Every connected pad's battery (the events only carry changes).
#[tauri::command]
pub fn pad_batteries() -> Vec<crate::battery::PadBattery> {
    crate::battery::current()
}

/// Sticks, triggers and buttons as the pads send them (controller test).
#[tauri::command]
pub fn pad_raw() -> Vec<crate::padraw::RawPad> {
    crate::padraw::current()
}

/// Show a battery notice as a trial (the settings' "Try it" button).
#[tauri::command]
pub fn try_notice(app: AppHandle, full: bool) {
    use crate::battery::{Level, Notice};
    let level = Level { percent: if full { 100 } else { 20 }, full, ..Default::default() };
    let kind = crate::battery::current().first().map_or("xbox", |p| p.kind);
    crate::notice::pad(&app, if full { Notice::Full } else { Notice::Low }, kind, level);
}

#[tauri::command]
pub fn perf_stats(state: State<'_, AppState>) -> R<PerfStats> {
    let mut perf = state.perf.lock().unwrap();
    let p = perf.get_or_insert_with(crate::perf::Perf::new);
    Ok(p.sample())
}

#[tauri::command]
pub fn open_data_dir() -> R<()> {
    not_locked()?;
    std::process::Command::new("explorer.exe")
        .arg(paths::data_dir())
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_fullscreen(app: AppHandle, on: bool) -> R<()> {
    if let Some(w) = app.get_webview_window("main") {
        w.set_fullscreen(on).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Interface size for big screens. `scale` 0 = automatic: on a screen wider
/// than 1920 logical pixels (a 4K TV at 100 % scaling, say) everything is
/// enlarged to look as it does on a 1080p screen. Returns the zoom applied.
#[tauri::command]
pub fn apply_ui_scale(app: AppHandle, scale: f64) -> R<f64> {
    let Some(w) = app.get_webview_window("main") else { return Ok(1.0) };
    let zoom = if scale > 0.0 {
        scale.clamp(0.75, 3.0)
    } else {
        let mon = w.current_monitor().ok().flatten().or_else(|| w.primary_monitor().ok().flatten());
        match mon {
            Some(m) => {
                let f = m.scale_factor().max(0.5);
                let lw = m.size().width as f64 / f;
                let lh = m.size().height as f64 / f;
                auto_zoom(lw, lh)
            }
            None => 1.0,
        }
    };
    w.set_zoom(zoom).map_err(|e| e.to_string())?;
    Ok(zoom)
}

/// Zoom that makes a `w`×`h` logical-pixel screen look like 1920×1080.
pub fn auto_zoom(w: f64, h: f64) -> f64 {
    let z = (w / 1920.0).min(h / 1080.0);
    if z < 1.15 { 1.0 } else { (z * 20.0).round() / 20.0 }.min(3.0)
}

/// Can a connected screen show HDR, and is it on?
#[tauri::command]
pub async fn hdr_state() -> crate::hdr::HdrState {
    crate::hdr::state()
}

/// Turn Windows HDR on or off (stays as set).
#[tauri::command]
pub async fn set_hdr(on: bool) -> R<crate::hdr::HdrState> {
    crate::hdr::set(on)
}

/// Does Windows' Xbox Game Bar open on the controller's Xbox button?
/// (HKCU\Software\Microsoft\GameBar\UseNexusForGameBarEnabled; missing = on.)
#[tauri::command]
pub fn gamebar_button() -> bool {
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_CURRENT_USER, RegKey};
        return RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey(r"Software\Microsoft\GameBar")
            .and_then(|k| k.get_value::<u32, _>("UseNexusForGameBarEnabled"))
            .map(|v| v != 0)
            .unwrap_or(true);
    }
    #[allow(unreachable_code)]
    false
}

/// Turn the Game Bar's use of the Xbox button on or off (the same switch as
/// Windows Settings -> Gaming -> Xbox Game Bar), for the signed-in user only.
#[tauri::command]
pub fn set_gamebar_button(on: bool) -> R<()> {
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_CURRENT_USER, RegKey};
        let (k, _) = RegKey::predef(HKEY_CURRENT_USER)
            .create_subkey(r"Software\Microsoft\GameBar")
            .map_err(|e| e.to_string())?;
        k.set_value("UseNexusForGameBarEnabled", &(on as u32)).map_err(|e| e.to_string())?;
    }
    let _ = on;
    Ok(())
}

/// Hours and achievements the game's own launcher keeps on this PC
/// (Steam, GOG Galaxy). Reads files, so it runs off the UI thread.
#[tauri::command]
pub async fn game_extras(state: State<'_, AppState>, id: i64) -> R<crate::extras::GameExtras> {
    let (g, s) = {
        let conn = state.db.lock().unwrap();
        (db::get_game(&conn, id).map_err(|e| e.to_string())?, db::get_settings(&conn))
    };
    tauri::async_runtime::spawn_blocking(move || crate::extras::load(&g, &s))
    .await
    .map_err(|e| e.to_string())?
}

/// Check a RetroAchievements account (Settings).
#[tauri::command]
pub async fn ra_check(user: String, key: String) -> R<String> {
    tauri::async_runtime::spawn_blocking(move || crate::extras::ra_check(user.trim(), key.trim()))
        .await
        .map_err(|e| e.to_string())?
}

/// Steam's recorded play time into the library (active profile).
#[tauri::command]
pub fn import_steam_playtime(app: AppHandle, state: State<'_, AppState>) -> R<usize> {
    let times = crate::scanners::steam::playtimes();
    if times.is_empty() {
        return Err("لم يُعثر على وقت لعب في Steam على هذا الجهاز".into());
    }
    let n = db::import_steam_playtime(&state.db.lock().unwrap(), &times)?;
    let _ = app.emit("library-changed", ());
    Ok(n)
}

/// Save a backup (.zip) of the library, settings, profiles and pictures.
/// Runs off the main thread; the database is locked only for the snapshot.
#[tauri::command(async)]
pub fn backup_create(state: State<'_, AppState>, dest: String) -> R<u64> {
    let tmp = crate::backup::snapshot(&state.db.lock().unwrap())?;
    crate::backup::pack(&tmp, &crate::paths::data_dir(), std::path::Path::new(&dest))
}

/// Check a backup and restart ZERORAF to swap it in.
#[tauri::command(async)]
pub fn backup_restore(app: AppHandle, src: String) -> R<()> {
    crate::backup::stage(&crate::paths::data_dir(), std::path::Path::new(&src))?;
    app.restart();
}

/// Hide ZERORAF behind the running game again.
#[tauri::command]
pub fn minimize_window(app: AppHandle) -> R<()> {
    if let Some(w) = app.get_webview_window("main") {
        w.minimize().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Mute the running game while ZERORAF is in front, unmute when it goes back.
#[tauri::command]
pub fn mute_game(state: State<'_, AppState>, mute: bool) {
    let pids = state.game_pids.lock().unwrap().clone();
    crate::audio::set_muted(pids, mute);
}

/// Ask the tracker of a running game to end it.
#[tauri::command]
pub fn close_game(state: State<'_, AppState>, id: i64) -> R<()> {
    if !state.running.lock().unwrap().contains(&id) {
        return Err("اللعبة ليست قيد التشغيل".into());
    }
    state.close_requests.lock().unwrap().insert(id);
    Ok(())
}

/// Sleep, restart or shut down the PC (the UI asks for confirmation first).
#[tauri::command]
pub fn power(action: String) -> R<()> {
    not_locked()?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const NO_WINDOW: u32 = 0x0800_0000;
        match action.as_str() {
            "sleep" => {
                // SetSuspendState needs SE_SHUTDOWN_NAME enabled on our token.
                enable_shutdown_privilege();
                // SetSuspendState(hibernate = false, force = false, disable wake events = false)
                let ok = unsafe { windows_sys::Win32::System::Power::SetSuspendState(0, 0, 0) };
                if ok == 0 {
                    return Err("تعذّر وضع الجهاز في وضع السكون".into());
                }
                Ok(())
            }
            "restart" | "shutdown" => {
                let flag = if action == "restart" { "/r" } else { "/s" };
                std::process::Command::new("shutdown.exe")
                    .args([flag, "/t", "0"])
                    .creation_flags(NO_WINDOW)
                    .spawn()
                    .map(|_| ())
                    .map_err(|e| e.to_string())
            }
            _ => Err("bad action".into()),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = action;
        Err("Windows only".into())
    }
}

/// Programs open now, for the performance mode's list.
#[tauri::command]
pub async fn open_apps(app: AppHandle) -> R<Vec<crate::boost::OpenApp>> {
    blocking(&app, |_| Ok(crate::boost::open_apps())).await
}

// ---------------------------------------------------------------------------
// The phone (see phone.rs)

/// `pairing`: the page with the code to scan is open. `ip`: the address to
/// put in it when the PC has more than one.
#[tauri::command]
pub async fn phone_state(app: AppHandle, pairing: bool, ip: Option<String>) -> R<crate::phone::Info> {
    blocking(&app, move |app| Ok(crate::phone::info(app, pairing, ip))).await
}

#[tauri::command]
pub async fn phone_set(app: AppHandle, on: bool) -> R<()> {
    blocking(&app, move |app| crate::phone::set(app, on)).await
}

/// Let the phone that asked in, or not.
#[tauri::command]
pub fn phone_answer(id: String, yes: bool) {
    crate::phone::answer(&id, yes);
}

#[tauri::command]
pub fn phone_forget(app: AppHandle, id: String) -> R<()> {
    crate::phone::forget(&app, &id)
}

/// The text field being filled on the screen, for typing from the phone.
#[tauri::command]
pub fn phone_typing(label: Option<String>, value: Option<String>) {
    crate::phone::typing(label, value);
}

#[tauri::command]
pub fn show_window(app: AppHandle) -> R<()> {
    crate::show_main_window(&app);
    Ok(())
}

// ---------------------------------------------------------------------------
// In-app updates (tauri-plugin-updater). Releases are signed; the public key
// is in tauri.conf.json, so only builds signed with our private key install.

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub notes: String,
}

fn updater(app: &AppHandle) -> R<tauri_plugin_updater::Updater> {
    use tauri_plugin_updater::UpdaterExt;
    let url = {
        let state = app.state::<AppState>();
        let s = db::get_settings(&state.db.lock().unwrap());
        let u = s.update_url.trim().to_string();
        if u.is_empty() { crate::models::DEFAULT_UPDATE_URL.to_string() } else { u }
    };
    let mut b = app.updater_builder();
    {
        let u: tauri::Url = url.parse().map_err(|e| format!("رابط التحديثات غير صالح: {e}"))?;
        b = b.endpoints(vec![u]).map_err(|e| e.to_string())?;
    }
    b.build().map_err(|e| e.to_string())
}

/// Is a newer version published? `None` when up to date.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> R<Option<UpdateInfo>> {
    let up = updater(&app)?;
    match up.check().await {
        Ok(Some(u)) => Ok(Some(UpdateInfo { version: u.version.clone(), notes: u.body.clone().unwrap_or_default() })),
        Ok(None) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Download, verify and install the update, then restart ZERORAF.
/// Progress is sent as "update-progress" events (0..1).
#[tauri::command]
pub async fn install_update(app: AppHandle) -> R<()> {
    let up = updater(&app)?;
    let Some(u) = up.check().await.map_err(|e| e.to_string())? else { return Ok(()) };
    let app2 = app.clone();
    let mut done: usize = 0;
    u.download_and_install(
        move |chunk, total| {
            done += chunk;
            if let Some(t) = total {
                let _ = app2.emit("update-progress", done as f64 / t as f64);
            }
        },
        || {},
    )
    .await
    .map_err(|e| e.to_string())?;
    app.restart();
}

#[tauri::command]
pub fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

// ---------------------------------------------------------------------------
// Profiles, statistics, controller rumble

#[tauri::command]
pub fn list_profiles(state: State<'_, AppState>) -> R<Profiles> {
    let conn = state.db.lock().unwrap();
    Ok(Profiles { profiles: db::list_profiles(&conn)?, active: db::active_profile(&conn) })
}

/// Changing a profile that has a PIN (or its PIN) needs that PIN, or a
/// parent's PIN for a kids profile.
#[tauri::command]
pub fn save_profile(state: State<'_, AppState>, profile: Profile, current_pin: Option<String>) -> R<Profile> {
    let conn = state.db.lock().unwrap();
    if !db::profile_access(&conn, profile.id, current_pin.as_deref().unwrap_or("")) {
        return Err("رمز PIN غير صحيح".into());
    }
    db::save_profile(&conn, &profile)
}

/// Before editing or deleting a profile: its own PIN, or a parent's.
#[tauri::command]
pub fn check_profile_pin(state: State<'_, AppState>, id: i64, pin: String) -> R<bool> {
    let conn = state.db.lock().unwrap();
    Ok(db::profile_access(&conn, id, &pin))
}

/// A kids profile opening settings: does this PIN belong to a grown-up profile?
#[tauri::command]
pub fn check_parent_pin(state: State<'_, AppState>, pin: String) -> R<bool> {
    Ok(db::check_parent_pin(&state.db.lock().unwrap(), &pin))
}

/// Store a picture the user chose for part of the interface (the platform
/// screen, a folder's tile or background) under `pictures/<slot>_<time>.jpg`,
/// at most 2560 px wide, and return its path; None removes the slot's picture.
/// A new name each time keeps the interface from showing a cached old one.
#[tauri::command]
pub fn save_picture(state: State<'_, AppState>, slot: String, path: Option<String>) -> R<Option<String>> {
    // Pictures a saved theme still uses are kept when replaced.
    let themes = serde_json::to_string(&db::get_settings(&state.db.lock().unwrap()).themes).unwrap_or_default();
    let in_theme = |p: &std::path::Path| {
        let quoted = serde_json::to_string(&p.to_string_lossy()).unwrap_or_default();
        themes.contains(&quoted)
    };
    if slot.is_empty() || !slot.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err("bad slot".into());
    }
    let dir = crate::paths::data_dir().join("pictures");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let prefix = format!("{slot}_");
    let old: Vec<_> = std::fs::read_dir(&dir)
        .map(|rd| {
            rd.flatten()
                .map(|e| e.path())
                .filter(|p| {
                    p.file_name().and_then(|n| n.to_str()).is_some_and(|n| {
                        n.strip_prefix(&prefix).and_then(|r| r.strip_suffix(".jpg")).is_some_and(|t| t.chars().all(|c| c.is_ascii_digit()))
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let old: Vec<std::path::PathBuf> = old.into_iter().filter(|p: &std::path::PathBuf| !in_theme(p)).collect();
    let Some(path) = path else {
        for p in old {
            let _ = std::fs::remove_file(p);
        }
        return Ok(None);
    };
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    let img = image::load_from_memory(&bytes).map_err(|e| format!("الصورة غير صالحة: {e}"))?;
    let img = if img.width() > 2560 { img.resize(2560, 2560, image::imageops::FilterType::Lanczos3) } else { img };
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let dest = dir.join(format!("{slot}_{stamp}.jpg"));
    let file = std::fs::File::create(&dest).map_err(|e| e.to_string())?;
    let mut w = std::io::BufWriter::new(file);
    let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut w, 90);
    image::DynamicImage::ImageRgb8(img.to_rgb8()).write_with_encoder(enc).map_err(|e| e.to_string())?;
    drop(w);
    for p in old {
        let _ = std::fs::remove_file(p);
    }
    Ok(Some(dest.to_string_lossy().into_owned()))
}

/// Keep a file exactly as it is (a transparent PNG logo, an animated GIF /
/// WebP, or a short video for a folder intro) under the data folder, in
/// `slot`; `None` removes it. Returns the stored path.
#[tauri::command]
pub fn save_media(slot: String, path: Option<String>) -> R<Option<String>> {
    const KINDS: &[&str] = &["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "mp4", "webm"];
    if slot.is_empty() || !slot.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err("bad slot".into());
    }
    let dir = crate::paths::data_dir().join("media");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let prefix = format!("{slot}_");
    let old: Vec<std::path::PathBuf> = std::fs::read_dir(&dir)
        .map(|rd| rd.flatten().map(|e| e.path()).filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(&prefix))).collect())
        .unwrap_or_default();
    let Some(path) = path else {
        for p in old {
            let _ = std::fs::remove_file(p);
        }
        return Ok(None);
    };
    let src = std::path::Path::new(&path);
    let ext = src.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).unwrap_or_default();
    if !KINDS.contains(&ext.as_str()) {
        return Err("نوع الملف غير مدعوم".into());
    }
    let size = std::fs::metadata(src).map_err(|e| e.to_string())?.len();
    if size > 200 * 1024 * 1024 {
        return Err("الملف أكبر من 200 ميقا".into());
    }
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let dest = dir.join(format!("{slot}_{stamp}.{ext}"));
    std::fs::copy(src, &dest).map_err(|e| e.to_string())?;
    for p in old {
        let _ = std::fs::remove_file(p);
    }
    Ok(Some(dest.to_string_lossy().into_owned()))
}

/// 0.6.0 name for the platform-screen picture.
#[tauri::command]
pub fn set_home_background(state: State<'_, AppState>, path: Option<String>) -> R<Option<String>> {
    save_picture(state, "home".into(), path)
}

/// Part of a picture kept as a profile picture: the top-left corner as a
/// fraction of the width and height, and the side of the square as a fraction
/// of the picture's shorter side. Out-of-range values are clamped.
#[derive(Debug, Clone, Copy, serde::Deserialize)]
pub struct AvatarCrop {
    pub x: f64,
    pub y: f64,
    pub size: f64,
}

/// Square in pixels for `crop` inside a `w`×`h` picture (None = the centre).
pub fn crop_rect(w: u32, h: u32, crop: Option<AvatarCrop>) -> (u32, u32, u32) {
    let m = w.min(h).max(1) as f64;
    let Some(c) = crop else {
        let side = m as u32;
        return ((w - side) / 2, (h - side) / 2, side);
    };
    let side = (c.size.clamp(0.05, 1.0) * m).round().max(1.0);
    let x = (c.x * w as f64).round().clamp(0.0, w as f64 - side);
    let y = (c.y * h as f64).round().clamp(0.0, h as f64 - side);
    (x as u32, y as u32, side as u32)
}

/// Set (`path`) or remove (None) a profile picture. The full picture is kept
/// as `<id>_src.jpg` so its borders can be adjusted again later; `crop` picks
/// the square that is shown (None = the centre).
#[tauri::command]
pub fn set_profile_avatar(id: i64, path: Option<String>, crop: Option<AvatarCrop>) -> R<()> {
    let dir = crate::paths::avatars_dir();
    let dest = dir.join(format!("{id}.jpg"));
    let src = dir.join(format!("{id}_src.jpg"));
    let Some(path) = path else {
        let _ = std::fs::remove_file(&dest);
        let _ = std::fs::remove_file(&src);
        return Ok(());
    };
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    let img = image::load_from_memory(&bytes).map_err(|e| format!("الصورة غير صالحة: {e}"))?;
    let img = if img.width().max(img.height()) > 1600 { img.resize(1600, 1600, image::imageops::FilterType::Lanczos3) } else { img };
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let write = |p: &std::path::Path, im: &image::DynamicImage| -> R<()> {
        let file = std::fs::File::create(p).map_err(|e| e.to_string())?;
        let mut w = std::io::BufWriter::new(file);
        let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut w, 90);
        image::DynamicImage::ImageRgb8(im.to_rgb8()).write_with_encoder(enc).map_err(|e| e.to_string())
    };
    write(&src, &img)?;
    let (x, y, side) = crop_rect(img.width(), img.height(), crop);
    let face = img.crop_imm(x, y, side, side).resize_exact(320, 320, image::imageops::FilterType::Lanczos3);
    write(&dest, &face)
}

/// The full picture behind a profile picture, for adjusting its borders.
#[tauri::command]
pub fn avatar_source(id: i64) -> Option<String> {
    let dir = crate::paths::avatars_dir();
    [dir.join(format!("{id}_src.jpg")), dir.join(format!("{id}.jpg"))]
        .into_iter()
        .find(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn delete_profile(state: State<'_, AppState>, id: i64, pin: Option<String>) -> R<()> {
    let conn = state.db.lock().unwrap();
    let pin = pin.unwrap_or_default();
    if !db::profile_access(&conn, id, &pin) {
        return Err("رمز PIN غير صحيح".into());
    }
    db::delete_profile(&conn, id)
}

/// Make `id` the active profile; the UI reloads the library afterwards.
#[tauri::command]
pub fn switch_profile(state: State<'_, AppState>, id: i64, pin: Option<String>) -> R<()> {
    if !state.running.lock().unwrap().is_empty() {
        return Err("أغلق اللعبة المفتوحة أولاً".into());
    }
    let mut conn = state.db.lock().unwrap();
    if !db::check_pin(&conn, id, pin.as_deref().unwrap_or("")) {
        return Err("رمز PIN غير صحيح".into());
    }
    db::switch_profile(&mut conn, id)
}

/// `today_start`: local midnight in unix seconds (the UI knows the time zone).
#[tauri::command]
pub fn get_stats(state: State<'_, AppState>, today_start: i64) -> R<Stats> {
    db::stats(&state.db.lock().unwrap(), today_start)
}

/// Vibrate a PlayStation pad read over HID (XInput pads vibrate from the UI).
#[tauri::command]
pub fn rumble(strong: u8, weak: u8, ms: u64) {
    crate::dualsense::rumble(strong, weak, ms);
}
/// Turn on SeShutdownPrivilege for this process (users have it, disabled).
#[cfg(windows)]
fn enable_shutdown_privilege() {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, LUID};
    use windows_sys::Win32::Security::{
        AdjustTokenPrivileges, LookupPrivilegeValueW, LUID_AND_ATTRIBUTES, SE_PRIVILEGE_ENABLED, TOKEN_ADJUST_PRIVILEGES,
        TOKEN_PRIVILEGES, TOKEN_QUERY,
    };
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    let name: Vec<u16> = "SeShutdownPrivilege".encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let mut token: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &mut token) == 0 {
            return;
        }
        let mut luid = LUID { LowPart: 0, HighPart: 0 };
        if LookupPrivilegeValueW(std::ptr::null(), name.as_ptr(), &mut luid) != 0 {
            let tp = TOKEN_PRIVILEGES {
                PrivilegeCount: 1,
                Privileges: [LUID_AND_ATTRIBUTES { Luid: luid, Attributes: SE_PRIVILEGE_ENABLED }],
            };
            AdjustTokenPrivileges(token, 0, &tp, 0, std::ptr::null_mut(), std::ptr::null_mut());
        }
        CloseHandle(token);
    }
}
