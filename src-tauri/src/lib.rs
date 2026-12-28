//! ZERORAF backend entry point: app state, window helpers, autostart and
//! command registration. (Internally the data folder is still %APPDATA%\GameShelf
//! so libraries from 0.1.0 carry over.)

mod art;
mod audio;
mod battery;
mod extras;
mod commands;
mod covers;
mod db;
mod contents;
mod discord;
mod launchbox;
mod kiosk;
mod wraps;
mod dualsense;
mod emudl;
mod guide;
mod padraw;
mod hdr;
mod backup;
mod boost;
mod icons;
mod launcher;
mod models;
mod notice;
mod paths;
mod perf;
mod phone;
mod scanners;
mod sgdb;
mod songs;
#[cfg(test)]
mod tests;

use rusqlite::Connection;
use std::collections::HashSet;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// The same as `additionalBrowserArgs` of the main window in tauri.conf.json.
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required";

pub struct AppState {
    pub db: Mutex<Connection>,
    /// Game ids currently launched (prevents double launches).
    pub running: Mutex<HashSet<i64>>,
    /// Ids whose tracker should stop early.
    pub stop_tracking: Mutex<HashSet<i64>>,
    /// Ids whose game the user asked to close (from the Guide menu).
    pub close_requests: Mutex<HashSet<i64>>,
    /// Serialises library scans.
    pub scan_lock: Mutex<()>,
    /// One online-art run at a time.
    pub art_lock: Mutex<()>,
    pub perf: perf::PerfState,
    /// Processes of the running game (for muting it while ZERORAF is in front).
    pub game_pids: Mutex<HashSet<u32>>,
}

/// Restore, focus and bring ZERORAF to the front (after a game exits or on Guide).
pub fn show_main_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        // Re-apply fullscreen in case the game changed display modes.
        let fullscreen = app
            .try_state::<AppState>()
            .map(|s| { let s = db::get_settings(&s.db.lock().unwrap()); s.fullscreen || s.child_lock })
            .unwrap_or(false);
        if fullscreen {
            let _ = w.set_fullscreen(true);
        }
    }
}

/// Start with Windows via HKCU\...\Run.
#[cfg(windows)]
pub fn set_autostart(on: bool) -> Result<(), String> {
    use winreg::enums::*;
    let run = winreg::RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(r"Software\Microsoft\Windows\CurrentVersion\Run", KEY_READ | KEY_WRITE)
        .map_err(|e| e.to_string())?;
    // Entry written by 0.1.0 under the old name.
    let _ = run.delete_value("GameShelf");
    let _ = run.delete_value("0.SHELF");
    if on {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        run.set_value("ZERORAF", &format!("\"{}\"", exe.display())).map_err(|e| e.to_string())
    } else {
        match run.delete_value("ZERORAF") {
            Ok(_) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[cfg(not(windows))]
pub fn set_autostart(_on: bool) -> Result<(), String> {
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if let Err(e) = paths::ensure_dirs() {
        eprintln!("ZERORAF: cannot create data folder: {e}");
    }
    // A backup chosen in "restore" is swapped in before the database opens.
    backup::apply_pending(&paths::data_dir());
    let conn = db::open().expect("failed to open the ZERORAF database");
    backup::fix_paths(&conn, &paths::data_dir());
    let settings = db::get_settings(&conn);
    guide::set_mode(&settings.guide_mode);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .manage(AppState {
            db: Mutex::new(conn),
            running: Mutex::new(HashSet::new()),
            stop_tracking: Mutex::new(HashSet::new()),
            close_requests: Mutex::new(HashSet::new()),
            scan_lock: Mutex::new(()),
            art_lock: Mutex::new(()),
            perf: Mutex::new(None),
            game_pids: Mutex::new(HashSet::new()),
        })
        .setup(move |app| {
            // Pictures are shown from the folder really in use, also when
            // %APPDATA% was pointed elsewhere.
            let _ = app.asset_protocol_scope().allow_directory(paths::data_dir(), true);
            if let Some(w) = app.get_webview_window("main") {
                if settings.fullscreen || settings.child_lock {
                    let _ = w.set_fullscreen(true);
                }
            }
            commands::set_child_lock(settings.child_lock);
            guide::spawn(app.handle().clone());
            dualsense::spawn(app.handle().clone());
            battery::spawn(app.handle().clone());
            // Programs closed for a game that was cut off (the PC or the app stopped).
            let handle = app.handle().clone();
            std::thread::spawn(move || boost::after_game(&handle));
            phone::resume(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_games,
            commands::update_game,
            commands::add_manual_game,
            commands::delete_game,
            commands::launch_game,
            commands::merge_games,
            commands::unmerge_game,
            commands::scan_all,
            commands::scan_indie_folders,
            commands::add_indie_games,
            commands::add_games_folder,
            commands::set_cover_from_path,
            commands::set_cover_from_bytes,
            commands::set_cover_from_url,
            commands::clear_cover,
            commands::set_background_from_path,
            commands::set_background_from_url,
            commands::set_background_from_bytes,
            commands::set_back_from_path,
            commands::set_back_from_url,
            commands::set_back_from_bytes,
            commands::open_url,
            commands::list_profiles,
            commands::save_profile,
            commands::delete_profile,
            commands::set_profile_avatar,
            commands::set_home_background,
            commands::save_picture,
            commands::avatar_source,
            commands::switch_profile,
            commands::get_stats,
            commands::rumble,
            commands::art_options,
            commands::refresh_art,
            commands::rescan_cover_folder,
            commands::get_settings,
            commands::save_settings,
            commands::list_emulators,
            commands::emulator_presets,
            commands::save_emulator,
            commands::delete_emulator,
            commands::retroarch_cores,
            commands::pad_batteries,
            commands::pad_raw,
            commands::emulators_page,
            commands::download_emulator,
            commands::cancel_emulator_download,
            commands::open_emulator,
            commands::remove_emulator,
            commands::try_notice,
            commands::perf_stats,
            commands::open_data_dir,
            commands::set_fullscreen,
            commands::lock_kids,
            commands::show_window,
            commands::minimize_window,
            commands::apply_ui_scale,
            commands::check_parent_pin,
            commands::check_profile_pin,
            commands::import_steam_playtime,
            commands::game_extras,
            commands::save_media,
            commands::hdr_state,
            commands::set_hdr,
            commands::gamebar_button,
            commands::set_gamebar_button,
            commands::backup_create,
            commands::backup_restore,
            commands::close_game,
            commands::mute_game,
            commands::power,
            commands::check_update,
            commands::install_update,
            commands::app_version,
            commands::quit_app,
            commands::set_wrap,
            commands::set_disc,
            commands::set_spine,
            commands::box_disc,
            commands::box_booklet,
            commands::booklet_options,
            commands::set_booklet,
            commands::game_songs,
            commands::song_options,
            commands::set_game_song,
            commands::ra_check,
            commands::open_apps,
            commands::phone_state,
            commands::phone_set,
            commands::phone_answer,
            commands::phone_forget,
            commands::phone_typing,
        ])
        .build(tauri::generate_context!())
        .expect("error while running ZERORAF")
        .run(|app, event| {
            // Kids lock: the window stays open (Alt+F4, the close button).
            if let tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::CloseRequested { api, .. }, .. } = &event {
                if label == "main" && commands::CHILD_LOCK.load(std::sync::atomic::Ordering::Relaxed) {
                    api.prevent_close();
                }
            }
            // Never leave a game muted behind us.
            if let tauri::RunEvent::Exit = event {
                audio::restore();
                hdr::restore();
                boost::after_game(app);
                std::thread::sleep(std::time::Duration::from_millis(300));
            }
        });
}
