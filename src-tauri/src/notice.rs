//! Small notices in the corner of the screen, over whatever is in front (the
//! desktop, a game in a window or borderless). Each is a tiny window of its
//! own that never takes the focus or the mouse, opened when needed and gone
//! after a few seconds. The page is public/notice.html.

use crate::battery::{Level, Notice};
use crate::{db, AppState};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager};

/// One at a time.
static SHOWING: Mutex<()> = Mutex::new(());

const WIDTH: f64 = 372.0;
const HEIGHT: f64 = 92.0;

/// The words of a notice: (title, line below).
fn words(what: Notice, level: Level, en: bool) -> (String, String) {
    match (what, en) {
        (Notice::Low, false) if level.coarse => ("بطارية اليد منخفضة".into(), "اشحنها أو غيّر البطاريات".into()),
        (Notice::Low, true) if level.coarse => ("Controller battery low".into(), "Charge it or change the batteries".into()),
        (Notice::Low, false) => ("بطارية اليد منخفضة".into(), format!("باقي {}%، اشحنها قريب", level.percent)),
        (Notice::Low, true) => ("Controller battery low".into(), format!("{}% left, charge it soon", level.percent)),
        (Notice::Full, false) => ("اكتمل شحن اليد".into(), "البطارية 100%، تقدر تفصلها".into()),
        (Notice::Full, true) => ("Controller fully charged".into(), "Battery at 100%, you can unplug it".into()),
    }
}

/// A controller's battery is low, or has finished charging.
pub fn pad(app: &AppHandle, what: Notice, kind: &'static str, level: Level) {
    let settings = db::get_settings(&app.state::<AppState>().db.lock().unwrap());
    if !settings.battery_alerts {
        return;
    }
    let en = settings.language == "en";
    let (title, body) = words(what, level, en);
    let data = serde_json::json!({
        "type": if what == Notice::Low { "low" } else { "full" },
        "pad": kind,
        "percent": if what == Notice::Full { 100 } else if level.coarse { 15 } else { level.percent },
        "title": title, "body": body, "rtl": !en,
        "volume": if settings.sounds { settings.sound_volume } else { 0.0 },
    });
    let app = app.clone();
    std::thread::spawn(move || {
        let _one = SHOWING.lock().unwrap_or_else(|e| e.into_inner());
        if let Err(e) = show(&app, &data) {
            log::warn!("notice window: {e}");
            use tauri_plugin_notification::NotificationExt;
            let _ = app.notification().builder().title(title).body(body).show();
        }
    });
}

/// Open the notice's window, wait, and close it. Not for the main thread.
#[cfg(windows)]
fn show(app: &AppHandle, data: &serde_json::Value) -> Result<(), String> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_SHOWWINDOW};

    let err = |e: tauri::Error| e.to_string();
    let w = WebviewWindowBuilder::new(app, "notice", WebviewUrl::App("notice.html".into()))
        // WebView2 wants every window of the app to start with the same arguments.
        .additional_browser_args(crate::BROWSER_ARGS)
        .initialization_script(format!("window.__NOTICE = {data};"))
        .title("ARCADE N&H")
        .inner_size(WIDTH, HEIGHT)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .visible(false)
        .build()
        .map_err(err)?;
    let result = (|| {
        w.set_ignore_cursor_events(true).map_err(err)?;
        let hwnd = w.hwnd().map_err(|e| e.to_string())?.0;
        // Bottom right of the screen being looked at, above the taskbar.
        let area = unsafe {
            let m = MonitorFromWindow(GetForegroundWindow(), MONITOR_DEFAULTTOPRIMARY);
            let mut mi: MONITORINFO = std::mem::zeroed();
            mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
            if GetMonitorInfoW(m, &mut mi) == 0 {
                return Err("no monitor".to_string());
            }
            mi.rcWork
        };
        let RECT { right, bottom, .. } = area;
        // Move there first: the scale is that screen's.
        unsafe { SetWindowPos(hwnd as _, HWND_TOPMOST, right - 10, bottom - 10, 0, 0, SWP_NOACTIVATE | 0x0001 /* NOSIZE */) };
        std::thread::sleep(Duration::from_millis(60));
        let k = w.scale_factor().map_err(err)?;
        let (cx, cy) = ((WIDTH * k) as i32, (HEIGHT * k) as i32);
        unsafe { SetWindowPos(hwnd as _, HWND_TOPMOST, right - cx, bottom - cy, cx, cy, SWP_NOACTIVATE | SWP_SHOWWINDOW) };
        std::thread::sleep(Duration::from_millis(7000));
        Ok(())
    })();
    let _ = w.destroy();
    std::thread::sleep(Duration::from_millis(300));
    result
}

#[cfg(not(windows))]
fn show(_app: &AppHandle, _data: &serde_json::Value) -> Result<(), String> {
    Err("Windows only".into())
}
