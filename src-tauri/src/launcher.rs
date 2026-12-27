//! Launching and play-time tracking.
//!
//! Launch paths:
//!   exe / bat / lnk / url  -> CreateProcess (or ShellExecute "runas" when run as admin)
//!   uri (steam://, ...)    -> ShellExecute
//!   shell (Xbox AUMID)     -> explorer.exe shell:AppsFolder\<AUMID>
//!   emulator               -> profile command template
//!   command                -> cmd /C <command>
//!
//! Tracking: for launcher-based games the process we start is not the game,
//! so a watcher polls running processes and counts the game as running while
//! any process lives inside its install folder, or descends from the process
//! we started.

use crate::models::{now, Game};
use crate::scanners::{emulators, util};
use crate::{db, AppState};
use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;
use std::time::{Duration, Instant};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, RefreshKind, System};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ExitPayload {
    id: i64,
    session_secs: i64,
}

#[derive(Serialize, Clone)]
struct IdPayload {
    id: i64,
}

#[derive(Serialize, Clone)]
struct ErrorPayload {
    id: i64,
    message: String,
}

/// Start a game and spawn its tracker thread.
pub fn launch(app: &AppHandle, id: i64) -> Result<(), String> {
    let state = app.state::<AppState>();
    let (game, emu, settings) = {
        let conn = state.db.lock().unwrap();
        let game = db::get_game(&conn, id)?;
        let emu = match game.emulator_id {
            Some(eid) if game.launch_type == "emulator" => Some(db::get_emulator(&conn, eid)?),
            _ => None,
        };
        (game, emu, db::get_settings(&conn))
    };
    {
        let mut running = state.running.lock().unwrap();
        if running.contains(&id) {
            return Err("اللعبة قيد التشغيل بالفعل".into());
        }
        running.insert(id);
    }

    let app2 = app.clone();
    std::thread::spawn(move || {
        let state = app2.state::<AppState>();
        let result = (|| -> Result<Option<u32>, String> {
            if !game.pre_script.trim().is_empty() {
                run_script(&game.pre_script, &game.work_dir)?;
            }
            if settings.boost {
                crate::boost::before_game(&app2, &settings.boost_apps, &game, emu.as_ref());
            }
            if let Some(on) = crate::hdr::wanted(&game.hdr, settings.hdr_games) {
                if crate::hdr::for_game(on) {
                    // The screen blinks while it switches; games look for HDR when they start.
                    std::thread::sleep(Duration::from_millis(1500));
                }
            }
            start(&game, emu.as_ref())
        })();
        match result {
            Ok(pid) => {
                let _ = app2.emit("game-started", IdPayload { id: game.id });
                {
                    let conn = state.db.lock().unwrap();
                    let _ = db::set_last_played(&conn, game.id, now());
                }
                if settings.minimize_on_launch {
                    if let Some(w) = app2.get_webview_window("main") {
                        let _ = w.minimize();
                    }
                }
                if settings.discord {
                    crate::discord::playing(&settings.discord_app_id, &game.title, &crate::discord::platform_label(&game.platform));
                }
                let done = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
                crate::extras::watch(app2.clone(), game.clone(), settings.clone(), done.clone());
                track(&app2, &game, pid);
                done.store(true, std::sync::atomic::Ordering::Relaxed);
                crate::discord::clear();
            }
            Err(message) => {
                let _ = app2.emit("launch-error", ErrorPayload { id: game.id, message });
            }
        }
        let last = {
            let mut running = state.running.lock().unwrap();
            running.remove(&game.id);
            running.is_empty()
        };
        if last {
            crate::hdr::restore();
            crate::boost::after_game(&app2);
        }
    });
    Ok(())
}

/// Start the game. Returns the PID of the started process when there is one.
fn start(game: &Game, emu: Option<&crate::models::EmulatorProfile>) -> Result<Option<u32>, String> {
    let work_dir = if game.work_dir.is_empty() { None } else { Some(game.work_dir.as_str()) };
    match game.launch_type.as_str() {
        "emulator" => {
            let emu = emu.ok_or("لم يتم تحديد محاكي لهذه اللعبة")?;
            let cmdline = emulators::build_command(emu, game)?;
            let (exe, args) = split_command(&cmdline);
            let dir = work_dir.map(String::from).or_else(|| Path::new(&exe).parent().map(|p| p.to_string_lossy().to_string()));
            spawn(&exe, &args, dir.as_deref(), game.run_as_admin)
        }
        "uri" => {
            shell_open(&game.launch_target, "", None, false)?;
            Ok(None)
        }
        "shell" => {
            // Store apps are activated through explorer; the game process is found by the tracker.
            spawn("explorer.exe", &game.launch_target, None, false)?;
            Ok(None)
        }
        "command" => spawn("cmd.exe", &format!("/C {}", game.launch_target), work_dir, game.run_as_admin),
        _ => {
            let target = game.launch_target.trim();
            if target.is_empty() {
                return Err("لا يوجد ملف تشغيل لهذه اللعبة".into());
            }
            let lower = target.to_ascii_lowercase();
            if lower.contains("://") {
                shell_open(target, &game.args, work_dir, false)?;
                return Ok(None);
            }
            if !Path::new(target).exists() {
                return Err(format!("الملف غير موجود: {target}"));
            }
            if lower.ends_with(".lnk") || lower.ends_with(".url") {
                // Shortcuts are resolved by the shell.
                return shell_open(target, &game.args, work_dir, game.run_as_admin);
            }
            if lower.ends_with(".bat") || lower.ends_with(".cmd") {
                return spawn("cmd.exe", &format!("/C \"\"{target}\" {}\"", game.args), work_dir, game.run_as_admin);
            }
            spawn(target, &game.args, work_dir, game.run_as_admin)
        }
    }
}

/// Split `"C:\path\emu.exe" -a -b` into (exe, rest).
fn split_command(cmd: &str) -> (String, String) {
    let c = cmd.trim();
    if let Some(rest) = c.strip_prefix('"') {
        if let Some(end) = rest.find('"') {
            return (rest[..end].to_string(), rest[end + 1..].trim().to_string());
        }
    }
    match c.find(' ') {
        Some(i) => (c[..i].to_string(), c[i + 1..].trim().to_string()),
        None => (c.to_string(), String::new()),
    }
}

fn spawn(exe: &str, args: &str, dir: Option<&str>, admin: bool) -> Result<Option<u32>, String> {
    if admin {
        return shell_open(exe, args, dir, true);
    }
    let mut cmd = std::process::Command::new(exe);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        if !args.is_empty() {
            // Pass arguments verbatim: launch options often contain their own quoting.
            cmd.raw_arg(args);
        }
        if exe.eq_ignore_ascii_case("cmd.exe") {
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW for script wrappers
        }
    }
    if let Some(d) = dir.filter(|d| Path::new(d).is_dir()) {
        cmd.current_dir(d);
    }
    match cmd.spawn() {
        Ok(child) => Ok(Some(child.id())),
        // ERROR_ELEVATION_REQUIRED: the exe's manifest asks for admin rights.
        // CreateProcess can't show the UAC prompt, ShellExecute can (same as a
        // double click in Explorer), and it still returns the PID for tracking.
        Err(e) if e.raw_os_error() == Some(740) => shell_open(exe, args, dir.filter(|d| Path::new(d).is_dir()), false),
        Err(e) => Err(format!("تعذّر تشغيل {exe}: {e}")),
    }
}

/// Hand a link to the program Windows has for it.
pub fn open_link(url: &str) -> Result<(), String> {
    shell_open(url, "", None, false).map(|_| ())
}

/// ShellExecuteEx: opens URIs / shortcuts and supports "runas" elevation.
#[cfg(windows)]
fn shell_open(file: &str, args: &str, dir: Option<&str>, admin: bool) -> Result<Option<u32>, String> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::GetProcessId;
    use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }
    let verb = wide(if admin { "runas" } else { "open" });
    let file_w = wide(file);
    let args_w = wide(args);
    let dir_w = dir.map(wide);
    unsafe {
        let mut info: SHELLEXECUTEINFOW = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
        info.fMask = SEE_MASK_NOCLOSEPROCESS;
        info.lpVerb = verb.as_ptr();
        info.lpFile = file_w.as_ptr();
        info.lpParameters = if args.is_empty() { std::ptr::null() } else { args_w.as_ptr() };
        info.lpDirectory = dir_w.as_ref().map(|d| d.as_ptr()).unwrap_or(std::ptr::null());
        info.nShow = SW_SHOWNORMAL as _;
        if ShellExecuteExW(&mut info) == 0 {
            let err = std::io::Error::last_os_error();
            if err.raw_os_error() == Some(1223) {
                return Err("أُلغي التشغيل: لم تتم الموافقة على صلاحيات المسؤول".into());
            }
            return Err(format!("تعذّر فتح {file}: {err}"));
        }
        if info.hProcess.is_null() {
            return Ok(None);
        }
        let pid = GetProcessId(info.hProcess);
        CloseHandle(info.hProcess);
        Ok(if pid == 0 { None } else { Some(pid) })
    }
}

#[cfg(not(windows))]
fn shell_open(_: &str, _: &str, _: Option<&str>, _: bool) -> Result<Option<u32>, String> {
    Err("unsupported platform".into())
}

/// Run a pre/post script and wait for it (max 2 minutes).
fn run_script(script: &str, dir: &str) -> Result<(), String> {
    let s = script.trim();
    let mut cmd = if s.to_ascii_lowercase().ends_with(".ps1") {
        let mut c = std::process::Command::new("powershell.exe");
        c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", s]);
        c
    } else {
        let mut c = std::process::Command::new("cmd.exe");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.raw_arg(format!("/C {s}"));
        }
        c
    };
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    if !dir.is_empty() && Path::new(dir).is_dir() {
        cmd.current_dir(dir);
    }
    let mut child = cmd.spawn().map_err(|e| format!("script: {e}"))?;
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return Ok(()),
            Ok(None) if started.elapsed() > Duration::from_secs(120) => {
                let _ = child.kill();
                return Err("انتهت مهلة السكربت".into());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(200)),
            Err(e) => return Err(e.to_string()),
        }
    }
}

// ---------------------------------------------------------------------------
// Tracking

/// Watch the game's processes; record play time and restore the window after exit.
/// "Time for a break" over the game, as a Windows notification.
fn break_reminder(app: &AppHandle, title: &str, played: Duration) {
    use tauri_plugin_notification::NotificationExt;
    let mins = played.as_secs() / 60;
    let en = db::get_settings(&app.state::<AppState>().db.lock().unwrap()).language == "en";
    let time = if en {
        match (mins / 60, mins % 60) {
            (0, m) => format!("{m} min"),
            (h, 0) => format!("{h} h"),
            (h, m) => format!("{h} h {m} min"),
        }
    } else {
        match (mins / 60, mins % 60) {
            (0, m) => format!("{m} دقيقة"),
            (h, 0) => format!("{h} ساعة"),
            (h, m) => format!("{h} ساعة و{m} دقيقة"),
        }
    };
    let (head, body) = if en {
        ("Time for a break".to_string(), format!("You've been playing {title} for {time}. Rest your eyes and stretch a little."))
    } else {
        ("وقت الراحة".to_string(), format!("صار لك {time} تلعب {title}. ريّح عيونك وتحرّك شوي."))
    };
    if let Err(e) = app.notification().builder().title(head).body(body).show() {
        log::warn!("break reminder: {e}");
    }
}

fn track(app: &AppHandle, game: &Game, root_pid: Option<u32>) {
    let state = app.state::<AppState>();
    let install_dir = [&game.install_dir, &game.work_dir]
        .into_iter()
        .find(|d| util::trackable_dir(d))
        .map(|d| d.trim_end_matches('\\').to_ascii_lowercase() + "\\");
    // For emulators the emulator process itself is the game.
    let mut sys = System::new_with_specifics(RefreshKind::new().with_processes(ProcessRefreshKind::new().with_exe(sysinfo::UpdateKind::OnlyIfNotSet)));
    let mut tree: HashSet<Pid> = root_pid.map(|p| HashSet::from([Pid::from_u32(p)])).unwrap_or_default();

    let via_client = matches!(game.source.as_str(), "battlenet" | "riot") || game.args.contains("/command=runGame");
    let use_tree = root_pid.is_some() && !(via_client && install_dir.is_some());

    let poll = Duration::from_millis(1500);
    let start_timeout = Duration::from_secs(if root_pid.is_some() { 30 } else { 120 });
    let launched = Instant::now();
    let mut first_seen: Option<Instant> = None;
    let mut last_seen = Instant::now();
    let mut misses = 0;
    // Break reminder: a Windows notification every `break_minutes` of play.
    let break_every = {
        let m = db::get_settings(&state.db.lock().unwrap()).break_minutes;
        (m > 0).then(|| Duration::from_secs(m as u64 * 60))
    };
    let mut reminders = 0u32;

    loop {
        std::thread::sleep(poll);
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::new().with_exe(sysinfo::UpdateKind::OnlyIfNotSet));
        // Grow the tree with children of tracked processes (launcher -> game).
        let mut grew = true;
        while grew {
            grew = false;
            for (pid, p) in sys.processes() {
                if !tree.contains(pid) {
                    if let Some(parent) = p.parent() {
                        if tree.contains(&parent) {
                            tree.insert(*pid);
                            grew = true;
                        }
                    }
                }
            }
        }
        tree.retain(|pid| sys.process(*pid).is_some());
        let in_dir = install_dir.as_ref().map(|dir| {
            sys.processes().values().any(|p| {
                p.exe()
                    .map(|e| e.to_string_lossy().to_ascii_lowercase().starts_with(dir.as_str()))
                    .unwrap_or(false)
            })
        });
        // When we started a store client (Battle.net, Riot, Galaxy) its process
        // keeps running after the game closes, so only the folder counts.
        let alive = in_dir.unwrap_or(false) || (use_tree && !tree.is_empty());
        // The game's processes, for muting it while ZERORAF is in front.
        {
            let mut pids: HashSet<u32> = if use_tree { tree.iter().map(|p| p.as_u32()).collect() } else { HashSet::new() };
            if let Some(dir) = &install_dir {
                for (pid, p) in sys.processes() {
                    if p.exe().is_some_and(|e| e.to_string_lossy().to_ascii_lowercase().starts_with(dir.as_str())) {
                        pids.insert(pid.as_u32());
                    }
                }
            }
            pids.remove(&std::process::id());
            *state.game_pids.lock().unwrap() = pids;
        }

        if alive {
            if first_seen.is_none() {
                first_seen = Some(Instant::now());
            }
            last_seen = Instant::now();
            misses = 0;
            if let (Some(every), Some(f)) = (break_every, first_seen) {
                let played = f.elapsed();
                if played >= every * (reminders + 1) {
                    reminders += 1;
                    break_reminder(app, &game.title, played);
                }
            }
        } else if first_seen.is_some() {
            misses += 1;
            // Two consecutive misses (~3 s): some games restart themselves once.
            if misses >= 2 {
                break;
            }
        } else if launched.elapsed() > start_timeout {
            // Never saw the game (unknown folder, or the store took over). Stop tracking.
            log::info!("tracking gave up for {}", game.title);
            let _ = app.emit("game-exited", ExitPayload { id: game.id, session_secs: 0 });
            return;
        }
        if state.stop_tracking.lock().unwrap().remove(&game.id) {
            break;
        }
        // "Close the game" from the Guide menu: end its processes; the loop
        // then sees it gone and records the session as usual.
        if state.close_requests.lock().unwrap().remove(&game.id) {
            let me = std::process::id();
            for (pid, p) in sys.processes() {
                if pid.as_u32() == me {
                    continue;
                }
                let in_tree = use_tree && tree.contains(pid);
                let in_folder = install_dir.as_ref().is_some_and(|dir| {
                    p.exe().is_some_and(|e| e.to_string_lossy().to_ascii_lowercase().starts_with(dir.as_str()))
                });
                if in_tree || in_folder {
                    p.kill();
                }
            }
        }
    }

    state.game_pids.lock().unwrap().clear();
    crate::audio::restore();
    let secs = first_seen.map(|f| last_seen.duration_since(f).as_secs() as i64).unwrap_or(0);
    {
        let conn = state.db.lock().unwrap();
        let _ = db::record_session(&conn, game.id, now() - secs, secs);
    }
    if !game.post_script.trim().is_empty() {
        let _ = run_script(&game.post_script, &game.work_dir);
    }
    crate::show_main_window(app);
    let _ = app.emit("game-exited", ExitPayload { id: game.id, session_secs: secs });
}
