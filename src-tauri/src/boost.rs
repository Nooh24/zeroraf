//! Performance mode: the programs the user chose are closed before a game
//! starts and opened again after it.
//!
//! Nothing is lost on the way. A program is asked to close the way its own X
//! button does; one that still shows a window (it may be asking "save?") is
//! left alone and named to the user after the game. A browser is closed the
//! way Windows does it before a restart, so that every window and tab comes
//! back. Only a program that went to the tray is ended, after it was told and
//! had time to finish; one that is still busy closing never is.
//!
//! What the game itself needs (its store's program, its emulator, anything in
//! its folder) is never closed.

use crate::models::{now, EmulatorProfile, Game};
use crate::{db, AppState};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use sysinfo::{ProcessRefreshKind, RefreshKind, System, UpdateKind};
use tauri::{AppHandle, Emitter, Manager};

/// A program the user chose to have closed.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BoostApp {
    pub name: String,
    pub path: String,
}

/// A program that is open now, to choose from.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenApp {
    pub name: String,
    pub path: String,
    /// Memory it uses, with its helpers.
    pub mb: u64,
}

/// What was closed for a game, kept in the database until it is opened again
/// (also when the app or the PC stopped in between).
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Closed {
    at: i64,
    paths: Vec<String>,
}

const KEY: &str = "boost_closed";
/// Time every program gets to close by itself, all together.
const PATIENCE: Duration = Duration::from_secs(5);
/// Time one in the tray gets to finish after it was told.
const GOODBYE: Duration = Duration::from_secs(2);
/// A list older than this is from another day: nothing is opened from it.
const STALE: i64 = 12 * 3600;

/// Programs still showing a window when their time was up.
static LEFT: Mutex<Vec<String>> = Mutex::new(Vec::new());

// ---------------------------------------------------------------------------
// Which processes make up a program

struct Proc {
    pid: u32,
    parent: u32,
    exe: String,
    lower: String,
    mem: u64,
}

fn dir_of(path: &str) -> &str {
    path.rsplit_once('\\').map(|(d, _)| d).unwrap_or("")
}
fn file_of(path: &str) -> &str {
    path.rsplit_once('\\').map(|(_, f)| f).unwrap_or(path)
}

/// The same program? Some keep each version in its own folder
/// (`Discord\app-1.0.9\Discord.exe`), so the path changes when they update.
pub(crate) fn same_app(a: &str, b: &str) -> bool {
    let (a, b) = (a.to_lowercase(), b.to_lowercase());
    if a == b {
        return true;
    }
    let versioned = |p: &str| file_of(dir_of(p)).starts_with("app-");
    file_of(&a) == file_of(&b) && versioned(&a) && versioned(&b) && dir_of(dir_of(&a)) == dir_of(dir_of(&b))
}

/// May this program be offered and closed at all? Not Windows itself or a
/// driver's helper, not store apps (they cannot be started again by their
/// path), not ourselves.
pub(crate) fn allowed(lower: &str, windows_dir: &str, me: &str) -> bool {
    !(lower.is_empty()
        || lower == me
        || lower.starts_with(&format!("{windows_dir}\\"))
        || ["\\windowsapps\\", "\\common files\\", "\\nvidia corporation\\", "\\program files\\amd\\", "\\realtek\\", "\\program files\\intel\\"].iter().any(|d| lower.contains(d))
        || lower.ends_with("\\msedgewebview2.exe")
        // Of the browsers only Chrome was seen to come back with its tabs.
        || OTHER_BROWSERS.iter().any(|b| lower.ends_with(b)))
}

const OTHER_BROWSERS: [&str; 5] = ["\\msedge.exe", "\\brave.exe", "\\vivaldi.exe", "\\opera.exe", "\\firefox.exe"];

fn processes() -> Vec<Proc> {
    let sys = System::new_with_specifics(RefreshKind::new().with_processes(ProcessRefreshKind::new().with_exe(UpdateKind::Always).with_memory()));
    let windows_dir = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into()).to_lowercase();
    let me = std::env::current_exe().map(|p| p.to_string_lossy().to_lowercase()).unwrap_or_default();
    let mine = sys.process(sysinfo::Pid::from_u32(std::process::id())).and_then(|p| p.session_id());
    sys.processes()
        .values()
        .filter_map(|p| {
            let exe = p.exe()?.to_string_lossy().to_string();
            let lower = exe.to_lowercase();
            // Services run in a session of their own.
            (allowed(&lower, &windows_dir, &me) && p.session_id() == mine).then(|| Proc {
                pid: p.pid().as_u32(),
                parent: p.parent().map(|x| x.as_u32()).unwrap_or(0),
                exe,
                lower,
                mem: p.memory(),
            })
        })
        .collect()
}

/// For each process the one it belongs to: the program that started it, when
/// both are the same file or it is a helper from the program's own folder
/// (a game Steam started is not a part of Steam).
fn roots(list: &[Proc]) -> Vec<usize> {
    let at: HashMap<u32, usize> = list.iter().enumerate().map(|(i, p)| (p.pid, i)).collect();
    list.iter()
        .enumerate()
        .map(|(i, _)| {
            let mut cur = i;
            for _ in 0..32 {
                let p = &list[cur];
                let own = |up: &Proc| p.lower.starts_with(&format!("{}\\", dir_of(&up.lower))) && !p.lower.contains("\\steamapps\\");
                match at.get(&p.parent) {
                    Some(&up) if up != cur && (list[up].lower == p.lower || own(&list[up])) => cur = up,
                    _ => break,
                }
            }
            cur
        })
        .collect()
}

/// The programs open now, the ones with a window on screen first.
pub fn open_apps() -> Vec<OpenApp> {
    let list = processes();
    let roots = roots(&list);
    let windows = win::windows();
    struct Group { path: String, mem: u64, shown: bool, titled: bool }
    let mut groups: HashMap<String, Group> = HashMap::new();
    for (i, p) in list.iter().enumerate() {
        let root = &list[roots[i]];
        let g = groups.entry(root.lower.clone()).or_insert_with(|| Group { path: root.exe.clone(), mem: 0, shown: false, titled: false });
        g.mem += p.mem;
        for w in windows.iter().filter(|w| w.pid == p.pid) {
            g.shown |= w.shown;
            g.titled |= w.titled;
        }
    }
    // Background helpers without any window (drivers, updaters) are left out.
    let mut out: Vec<(bool, OpenApp)> = groups
        .into_values()
        .filter(|g| g.shown || g.titled)
        .map(|g| {
            let stem = file_of(&g.path).rsplit_once('.').map(|(s, _)| s).unwrap_or(&g.path).to_string();
            (g.shown, OpenApp { name: win::describe(&g.path).unwrap_or(stem), path: g.path, mb: g.mem / 1024 / 1024 })
        })
        .collect();
    out.sort_by(|a, b| b.0.cmp(&a.0).then(b.1.mb.cmp(&a.1.mb)));
    out.into_iter().map(|(_, a)| a).collect()
}

// ---------------------------------------------------------------------------
// What a game needs

/// The program of the store a game comes from.
fn clients(store: &str) -> &'static [&'static str] {
    match store {
        "steam" => &["steam.exe"],
        "epic" | "com.epicgames.launcher" => &["epicgameslauncher.exe"],
        "gog" | "goggalaxy" => &["galaxyclient.exe"],
        "ea" | "origin" | "origin2" | "link2ea" => &["eadesktop.exe", "ealauncher.exe", "origin.exe"],
        "ubisoft" | "uplay" => &["upc.exe", "ubisoftconnect.exe", "ubisoftgamelauncher.exe", "ubisoftgamelauncher64.exe"],
        "battlenet" => &["battle.net.exe", "battle.net launcher.exe"],
        "amazon" | "amazon-games" => &["amazon games.exe", "amazon games ui.exe"],
        "riot" | "riotclient" => &["riotclientservices.exe", "riotclientux.exe", "riot client.exe"],
        "itch" => &["itch.exe"],
        _ => &[],
    }
}

/// Must this program stay for the game to run?
pub(crate) fn needed(game: &Game, emu: Option<&EmulatorProfile>, exe: &str) -> bool {
    let exe = exe.to_lowercase();
    let target = game.launch_target.trim().to_lowercase();
    let scheme = target.split_once(':').map(|(s, _)| s).filter(|s| s.len() > 1).unwrap_or("");
    let file = file_of(&exe);
    if clients(&game.source).contains(&file) || clients(scheme).contains(&file) {
        return true;
    }
    // A Steam game started by its own file asks for Steam all the same.
    if file == "steam.exe" && target.contains("\\steamapps\\") {
        return true;
    }
    if exe == target || emu.is_some_and(|e| e.exe_path.to_lowercase() == exe) {
        return true;
    }
    [&game.install_dir, &game.work_dir]
        .into_iter()
        .filter(|d| crate::scanners::util::trackable_dir(d))
        .any(|d| exe.starts_with(&format!("{}\\", d.trim_end_matches('\\').to_lowercase())))
}

// ---------------------------------------------------------------------------
// Closing and opening again

/// How a program is asked to close.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Way {
    /// Its X button. It may ask to save first.
    Window,
    /// "Windows is closing": a browser keeps all its windows and tabs for the
    /// next time, where the X keeps only the last window's.
    Session,
    /// Steam's own; its X only hides it.
    Steam,
}

fn way(path: &str) -> Way {
    match file_of(path).to_ascii_lowercase().as_str() {
        "steam.exe" => Way::Steam,
        "chrome.exe" => Way::Session,
        _ => Way::Window,
    }
}

struct Job {
    name: String,
    path: String,
    pids: Vec<u32>,
    way: Way,
    /// Its windows that were asked to close; none = it was in the tray already.
    asked: Vec<isize>,
    /// When it was told that Windows wants it closed.
    told: Option<Instant>,
    /// ...and said no.
    refused: bool,
    ended: bool,
}

#[derive(Debug, PartialEq)]
enum Step {
    Wait,
    /// Tell it that Windows wants it closed.
    Tell,
    /// End it.
    End,
    /// Gone, or on its way without any window.
    Closed,
    /// Still there: it needs the user.
    Left,
}

/// What to do with a program that is still running. `tray`: it hides in the
/// tray (its window is still there, unseen); otherwise its window is gone and
/// it is finishing.
fn step(way: Way, on_screen: bool, tray: bool, first: bool, told: Option<Duration>, refused: bool, ended: bool, waited: Duration) -> Step {
    let late = waited >= PATIENCE;
    match () {
        _ if way == Way::Steam => if late { Step::Closed } else { Step::Wait },
        _ if on_screen => if late { Step::Left } else { Step::Wait },
        _ if !tray => if late { Step::Closed } else { Step::Wait },
        _ if late => Step::Left,
        // `first`: nothing was on screen from the start.
        _ if told.is_none() => if first || waited >= Duration::from_millis(600) { Step::Tell } else { Step::Wait },
        _ if !refused && !ended && told.is_some_and(|t| t >= GOODBYE) => Step::End,
        _ => Step::Wait,
    }
}

#[derive(Debug, Default, PartialEq)]
pub(crate) struct Outcome {
    /// Paths of the programs that are gone.
    pub closed: Vec<String>,
    /// Names of the ones that are still there.
    pub left: Vec<String>,
}

/// Ask every chosen program that is open to close.
fn ask(apps: &[BoostApp], stays: impl Fn(&str) -> bool) -> Vec<Job> {
    let list = processes();
    let roots = roots(&list);
    let windows = win::windows();
    let mut jobs: Vec<Job> = vec![];
    for app in apps {
        let members: Vec<usize> = (0..list.len()).filter(|&i| same_app(&app.path, &list[roots[i]].exe)).collect();
        let Some(&first) = members.first() else { continue };
        let path = list[roots[first]].exe.clone();
        if stays(&path) || jobs.iter().any(|j| same_app(&j.path, &path)) {
            continue;
        }
        let mut job = Job { name: app.name.clone(), way: way(&path), pids: members.iter().map(|&i| list[i].pid).collect(), path, asked: vec![], told: None, refused: false, ended: false };
        if job.way == Way::Steam && !win::start(&job.path, "-shutdown", true) {
            job.way = Way::Window;
        }
        job.asked = windows.iter().filter(|w| w.shown && !w.owned && job.pids.contains(&w.pid)).map(|w| w.hwnd).collect();
        match job.way {
            Way::Window => job.asked.iter().for_each(|&h| win::ask_to_close(h)),
            Way::Session => tell(&mut job, &windows),
            Way::Steam => {}
        }
        jobs.push(job);
    }
    jobs
}

/// "Windows wants you closed": what an installer or a restart says.
fn tell(job: &mut Job, windows: &[win::Win]) {
    let mut own: Vec<&win::Win> = windows.iter().filter(|w| job.pids.contains(&w.pid)).collect();
    own.sort_by_key(|w| !w.shown);
    job.refused = win::end_session(own.iter().take(16).map(|w| w.hwnd));
    job.told = Some(Instant::now());
}

/// Wait until they are gone, or their time is up.
fn wait(mut jobs: Vec<Job>) -> Outcome {
    let started = Instant::now();
    let mut out = Outcome::default();
    while !jobs.is_empty() {
        std::thread::sleep(Duration::from_millis(150));
        let windows = win::windows();
        jobs.retain_mut(|j| {
            j.pids.retain(|&pid| win::runs(pid, dir_of(&j.path)));
            let next = if j.pids.is_empty() {
                Step::Closed
            } else {
                let on_screen = windows.iter().any(|w| w.shown && j.pids.contains(&w.pid));
                let tray = j.asked.is_empty() || windows.iter().any(|w| j.asked.contains(&w.hwnd));
                step(j.way, on_screen, tray, j.asked.is_empty(), j.told.map(|t| t.elapsed()), j.refused, j.ended, started.elapsed())
            };
            match next {
                Step::Wait => {}
                Step::Tell => tell(j, &windows),
                Step::End => {
                    j.pids.iter().for_each(|&pid| win::end(pid));
                    j.ended = true;
                }
                Step::Closed => out.closed.push(j.path.clone()),
                Step::Left => out.left.push(j.name.clone()),
            }
            !matches!(next, Step::Closed | Step::Left)
        });
    }
    out
}

/// Before a game: close what the user chose. Waits until it is done.
pub fn before_game(app: &AppHandle, apps: &[BoostApp], game: &Game, emu: Option<&EmulatorProfile>) {
    let jobs = ask(apps, |exe| needed(game, emu, exe));
    if jobs.is_empty() {
        return;
    }
    let _ = app.emit("boost-closing", jobs.len());
    let out = wait(jobs);
    log::info!("performance mode: closed {:?}, left {:?}", out.closed, out.left);
    *LEFT.lock().unwrap() = out.left;
    if out.closed.is_empty() {
        return;
    }
    let state = app.state::<AppState>();
    let conn = state.db.lock().unwrap();
    let mut all = saved(&conn);
    all.at = now();
    for p in out.closed {
        if !all.paths.contains(&p) {
            all.paths.push(p);
        }
    }
    let _ = db::set_value(&conn, KEY, &serde_json::to_string(&all).unwrap_or_default());
}

fn saved(conn: &rusqlite::Connection) -> Closed {
    db::get_value(conn, KEY).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

#[derive(Serialize, Clone)]
struct Back {
    opened: usize,
    left: Vec<String>,
}

/// After the last game (or when the app starts again after it was cut off):
/// open what was closed, quietly, and once.
pub fn after_game(app: &AppHandle) {
    let left = std::mem::take(&mut *LEFT.lock().unwrap());
    let closed = {
        let state = app.state::<AppState>();
        // At the end of the app nothing may hang: the list is kept, and the
        // next start opens what is on it.
        let Some(conn) = (0..40).find_map(|n| {
            if n > 0 {
                std::thread::sleep(Duration::from_millis(50));
            }
            state.db.try_lock().ok()
        }) else {
            return;
        };
        let c = saved(&conn);
        if !c.paths.is_empty() {
            let _ = db::set_value(&conn, KEY, "");
        }
        c
    };
    let paths = if now() - closed.at > STALE { vec![] } else { closed.paths };
    let opened = open_again(&paths);
    if opened.is_empty() && left.is_empty() {
        return;
    }
    let _ = app.emit("boost-back", Back { opened: opened.len(), left });
    // Some come up in front whatever they are told: the screen stays ours.
    let app = app.clone();
    std::thread::spawn(move || {
        for _ in 0..16 {
            std::thread::sleep(Duration::from_millis(500));
            if !app.state::<AppState>().running.lock().unwrap().is_empty() {
                return;
            }
            let front = win::front();
            if front != 0 && opened.iter().any(|p| win::runs(front, dir_of(p))) {
                crate::show_main_window(&app);
            }
        }
    });
}

/// Start each program that is not running already. Returns the started ones.
pub(crate) fn open_again(paths: &[String]) -> Vec<String> {
    if paths.is_empty() {
        return vec![];
    }
    let now = processes();
    paths
        .iter()
        .filter(|p| Path::new(p).is_file() && !now.iter().any(|x| same_app(&x.exe, p)))
        .filter(|p| win::start(p, quiet_args(p), true))
        .cloned()
        .collect()
}

/// How the usual ones are told to start in the tray, or where they were.
fn quiet_args(path: &str) -> &'static str {
    match file_of(path).to_ascii_lowercase().as_str() {
        "steam.exe" | "epicgameslauncher.exe" => "-silent",
        "discord.exe" | "discordptb.exe" | "discordcanary.exe" => "--start-minimized",
        "telegram.exe" => "-startintray",
        "spotify.exe" => "--minimized",
        // Every window and tab as it was.
        "chrome.exe" => "--restore-last-session",
        _ => "",
    }
}

// ---------------------------------------------------------------------------

#[cfg(windows)]
mod win {
    use windows_sys::Win32::Foundation::*;
    use windows_sys::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
    use windows_sys::Win32::System::Threading::*;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    pub struct Win {
        pub hwnd: isize,
        pub pid: u32,
        /// Really on the screen (or minimised), not a tool or a hidden window.
        pub shown: bool,
        pub titled: bool,
        /// A dialog of another window on screen.
        pub owned: bool,
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn windows() -> Vec<Win> {
        unsafe extern "system" fn each(hwnd: HWND, out: LPARAM) -> BOOL {
            let out = &mut *(out as *mut Vec<Win>);
            let mut pid = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            let titled = GetWindowTextLengthW(hwnd) > 0;
            let mut r: RECT = std::mem::zeroed();
            GetWindowRect(hwnd, &mut r);
            let tool = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW != 0;
            // Every program with a window also has these two of Windows' own.
            let mut class = [0u16; 16];
            let n = GetClassNameW(hwnd, class.as_mut_ptr(), class.len() as i32).max(0) as usize;
            if matches!(String::from_utf16_lossy(&class[..n]).as_str(), "IME" | "MSCTFIME UI") {
                return 1;
            }
            let shown = IsWindowVisible(hwnd) != 0 && !tool && r.right > r.left && r.bottom > r.top && (titled || !GetWindow(hwnd, GW_OWNER).is_null());
            let owner = GetWindow(hwnd, GW_OWNER);
            out.push(Win { hwnd: hwnd as isize, pid, shown, titled, owned: !owner.is_null() && IsWindowVisible(owner) != 0 });
            1
        }
        let mut out: Vec<Win> = vec![];
        unsafe { EnumWindows(Some(each), &mut out as *mut _ as LPARAM) };
        out
    }

    /// The same as pressing the window's X.
    pub fn ask_to_close(hwnd: isize) {
        unsafe { PostMessageW(hwnd as HWND, WM_CLOSE, 0, 0) };
    }

    /// Tell these windows that Windows wants their program closed. True = one
    /// of them refused (then they are told that nothing happens after all).
    pub fn end_session(windows: impl Iterator<Item = isize>) -> bool {
        const CLOSE_APP: LPARAM = 1; // ENDSESSION_CLOSEAPP
        let all: Vec<HWND> = windows.map(|h| h as HWND).collect();
        // None = no answer in time, or the window is gone.
        let send = |h: HWND, msg: u32, yes: usize, l: LPARAM| -> Option<usize> {
            let mut answer = 0usize;
            unsafe { (SendMessageTimeoutW(h, msg, yes, l, SMTO_ABORTIFHUNG, 700, &mut answer) != 0).then_some(answer) }
        };
        let mut heard = vec![];
        for h in all {
            match send(h, WM_QUERYENDSESSION, 0, CLOSE_APP) {
                Some(0) => {
                    heard.iter().for_each(|&x| { send(x, WM_ENDSESSION, 0, CLOSE_APP); });
                    return true;
                }
                Some(_) => heard.push(h),
                None => {}
            }
        }
        for h in heard {
            if send(h, WM_ENDSESSION, 1, CLOSE_APP).is_none() {
                break; // it is gone, as it should be (or too busy to listen)
            }
        }
        false
    }

    /// Is `pid` still a program from `dir`? (Windows gives numbers out again.)
    pub fn runs(pid: u32, dir: &str) -> bool {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return false;
            }
            let mut code = 0;
            let mut buf = [0u16; 1024];
            let mut n = buf.len() as u32;
            let ok = GetExitCodeProcess(h, &mut code) != 0 && code == STILL_ACTIVE as u32 && QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut n) != 0;
            CloseHandle(h);
            ok && String::from_utf16_lossy(&buf[..n as usize]).to_lowercase().starts_with(&format!("{}\\", dir.to_lowercase()))
        }
    }

    pub fn end(pid: u32) {
        unsafe {
            let h = OpenProcess(PROCESS_TERMINATE, 0, pid);
            if !h.is_null() {
                TerminateProcess(h, 0);
                CloseHandle(h);
            }
        }
    }

    pub fn front() -> u32 {
        let mut pid = 0;
        unsafe { GetWindowThreadProcessId(GetForegroundWindow(), &mut pid) };
        pid
    }

    /// Start a program from its own folder; `quiet` = minimised, without
    /// taking the screen.
    pub fn start(path: &str, args: &str, quiet: bool) -> bool {
        let (file, args, dir) = (wide(path), wide(args), wide(super::dir_of(path)));
        let show = if quiet { SW_SHOWMINNOACTIVE } else { SW_SHOWNORMAL };
        // More than 32 = it worked.
        unsafe { ShellExecuteW(std::ptr::null_mut(), wide("open").as_ptr(), file.as_ptr(), args.as_ptr(), dir.as_ptr(), show) as isize > 32 }
    }

    /// The program's own name for itself ("Google Chrome").
    pub fn describe(path: &str) -> Option<String> {
        unsafe {
            let file = wide(path);
            let size = GetFileVersionInfoSizeW(file.as_ptr(), std::ptr::null_mut());
            if size == 0 {
                return None;
            }
            let mut data = vec![0u8; size as usize];
            if GetFileVersionInfoW(file.as_ptr(), 0, size, data.as_mut_ptr() as _) == 0 {
                return None;
            }
            let query = |what: &str| -> Option<(*const u16, u32)> {
                let mut p = std::ptr::null_mut();
                let mut n = 0;
                (VerQueryValueW(data.as_ptr() as _, wide(what).as_ptr(), &mut p, &mut n) != 0 && !p.is_null() && n > 0).then_some((p as *const u16, n))
            };
            let (lang, n) = query("\\VarFileInfo\\Translation")?;
            if n < 4 {
                return None;
            }
            let (l, c) = (*lang, *lang.add(1));
            let (text, n) = query(&format!("\\StringFileInfo\\{l:04x}{c:04x}\\FileDescription"))?;
            // Some give a length that runs on into what comes after it.
            let s = String::from_utf16_lossy(std::slice::from_raw_parts(text, n as usize));
            let s = s.split('\0').next().unwrap_or("").trim().to_string();
            (!s.is_empty() && s.chars().count() <= 60).then_some(s)
        }
    }
}

#[cfg(not(windows))]
mod win {
    pub struct Win { pub hwnd: isize, pub pid: u32, pub shown: bool, pub titled: bool, pub owned: bool }
    pub fn windows() -> Vec<Win> { vec![] }
    pub fn ask_to_close(_: isize) {}
    pub fn end_session(_: impl Iterator<Item = isize>) -> bool { false }
    pub fn runs(_: u32, _: &str) -> bool { false }
    pub fn end(_: u32) {}
    pub fn front() -> u32 { 0 }
    pub fn start(_: &str, _: &str, _: bool) -> bool { false }
    pub fn describe(_: &str) -> Option<String> { None }
}

#[cfg(test)]
mod tests {
    use super::*;

    const W: fn(u64) -> Duration = Duration::from_millis;

    #[test]
    fn who_may_be_closed() {
        let ok = |p: &str| allowed(&p.to_lowercase(), "c:\\windows", "c:\\app\\zeroraf.exe");
        assert!(ok("C:\\Program Files\\Google\\Chrome\\chrome.exe"));
        for p in ["", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Mozilla Firefox\\firefox.exe", "C:\\Windows\\explorer.exe", "C:\\app\\ZERORAF.exe", "C:\\Program Files\\WindowsApps\\X\\x.exe", "C:\\Program Files\\NVIDIA Corporation\\NvContainer\\nvcontainer.exe", "C:\\Program Files (x86)\\Microsoft\\EdgeWebView\\msedgewebview2.exe"] {
            assert!(!ok(p), "{p}");
        }
        // The same program in a newer version's folder, and no other.
        assert!(same_app("C:\\D\\app-1.0.9\\Discord.exe", "c:\\d\\app-1.0.10\\discord.exe"));
        assert!(!same_app("C:\\D\\app-1.0.9\\Discord.exe", "C:\\E\\app-1.0.9\\Discord.exe"));
        assert!(!same_app("C:\\D\\one\\a.exe", "C:\\D\\two\\a.exe"));
    }

    #[test]
    fn a_game_keeps_what_it_needs() {
        let steam = "C:\\Program Files (x86)\\Steam\\steam.exe";
        let epic = "C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\Binaries\\Win32\\EpicGamesLauncher.exe";
        let g = |source: &str, target: &str, dir: &str| Game { source: source.into(), launch_target: target.into(), install_dir: dir.into(), ..Default::default() };
        assert!(needed(&g("steam", "steam://rungameid/10", ""), None, steam));
        assert!(!needed(&g("steam", "steam://rungameid/10", ""), None, epic));
        assert!(needed(&g("manual", "com.epicgames.launcher://apps/x", ""), None, epic));
        assert!(needed(&g("indie", "D:\\S\\steamapps\\common\\G\\g.exe", ""), None, steam));
        // Anything from the game's own folder (one that is really there).
        let dir = std::env::temp_dir().to_string_lossy().trim_end_matches('\\').to_string();
        let own = g("indie", &format!("{dir}\\bin\\g.exe"), &dir);
        assert!(needed(&own, None, &format!("{dir}\\tools\\server.exe")));
        assert!(!needed(&own, None, &format!("{dir}thing\\x.exe")));
        assert!(!needed(&own, None, steam));
        let emu = EmulatorProfile { exe_path: "D:\\Emu\\pcsx2.exe".into(), ..Default::default() };
        assert!(needed(&g("emu:1", "", ""), Some(&emu), "d:\\emu\\PCSX2.exe"));
    }

    #[test]
    fn nobody_is_ended_while_they_need_time() {
        let s = |on_screen, tray, first, told: Option<u64>, refused, ended, waited| step(Way::Window, on_screen, tray, first, told.map(W), refused, ended, W(waited));
        // Asking "save?" for the whole time: left alone.
        for t in [0, 1000, 4900] {
            assert_eq!(s(true, true, false, None, false, false, t), Step::Wait);
        }
        assert_eq!(s(true, true, false, None, false, false, 5000), Step::Left);
        // Its window is gone and it is still writing: never ended.
        for t in [0, 1000, 3000, 4900] {
            assert_eq!(s(false, false, false, None, false, false, t), Step::Wait);
        }
        assert_eq!(s(false, false, false, None, false, false, 5000), Step::Closed);
        // Went to the tray: told, given time, then ended, once.
        assert_eq!(s(false, true, false, None, false, false, 300), Step::Wait);
        assert_eq!(s(false, true, false, None, false, false, 700), Step::Tell);
        assert_eq!(s(false, true, false, Some(1500), false, false, 2200), Step::Wait);
        assert_eq!(s(false, true, false, Some(2000), false, false, 2700), Step::End);
        assert_eq!(s(false, true, false, Some(2200), false, true, 2900), Step::Wait);
        // It said no: left alone.
        assert_eq!(s(false, true, false, Some(3000), true, false, 3700), Step::Wait);
        assert_eq!(s(false, true, false, Some(4300), true, false, 5000), Step::Left);
        // In the tray from the start: told right away.
        assert_eq!(s(false, true, true, None, false, false, 0), Step::Tell);
        // Steam goes at its own pace.
        assert_eq!(step(Way::Steam, true, true, false, None, false, false, W(5000)), Step::Closed);
    }

    /// What is open on this PC, as the list shows it.
    #[test]
    #[ignore]
    fn list_open_programs() {
        let t = Instant::now();
        let all = open_apps();
        println!("{} programs in {:?}", all.len(), t.elapsed());
        for a in all {
            println!("{:>6} MB  {:<40} {}", a.mb, a.name, a.path);
        }
    }

    /// Closes and opens the test programs in BOOST_TEST (one folder each).
    #[test]
    #[ignore]
    fn real_test_programs() {
        let dir = std::env::var("BOOST_TEST").expect("BOOST_TEST");
        let apps: Vec<BoostApp> = std::fs::read_dir(&dir).unwrap().flatten().filter(|d| d.path().is_dir())
            .map(|d| { let n = d.file_name().to_string_lossy().to_string(); BoostApp { path: d.path().join(format!("{n}.exe")).to_string_lossy().to_string(), name: n } })
            .filter(|a| Path::new(&a.path).is_file())
            .collect();
        let short = |v: &[String]| v.iter().map(|p| file_of(p).to_string()).collect::<Vec<_>>();
        let t = Instant::now();
        let out = wait(ask(&apps, |p| p.contains("needed")));
        println!("in {:?}\nclosed {:?}\nleft {:?}", t.elapsed(), short(&out.closed), out.left);
        // A browser would open with the user's own profile: not in a test.
        if std::env::var_os("BOOST_NO_OPEN").is_none() {
            println!("opened {:?}", short(&open_again(&out.closed)));
        }
    }
}
