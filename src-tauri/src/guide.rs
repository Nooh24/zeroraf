//! Guide / Home button watcher.
//!
//! The Web Gamepad API doesn't expose the Guide button reliably, and the
//! webview stops reading gamepads while ZERORAF is minimised behind a game.
//! This thread reads XInput directly through the undocumented ordinal 100
//! (XInputGetStateEx), which includes the Guide button, and brings ZERORAF
//! back to the front when it is pressed.
//!
//! PlayStation pads are handled in `dualsense.rs` (direct HID).

use std::sync::atomic::{AtomicU8, Ordering};
use std::time::Duration;

/// 0 = Select + Start together, 1 = the Xbox / PS button, 2 = both.
static MODE: AtomicU8 = AtomicU8::new(0);

pub fn set_mode(mode: &str) {
    MODE.store(match mode { "button" => 1, "both" => 2, _ => 0 }, Ordering::Relaxed);
}
pub fn button_opens() -> bool { MODE.load(Ordering::Relaxed) != 0 }
pub fn combo_opens() -> bool { MODE.load(Ordering::Relaxed) != 1 }

const BACK: u16 = 0x0020;
const START: u16 = 0x0010;
use tauri::{AppHandle, Emitter};

#[repr(C)]
#[derive(Default, Clone, Copy)]
struct XInputStateEx {
    packet: u32,
    buttons: u16,
    left_trigger: u8,
    right_trigger: u8,
    thumb_lx: i16,
    thumb_ly: i16,
    thumb_rx: i16,
    thumb_ry: i16,
    _reserved: u32,
}

const GUIDE: u16 = 0x0400;

type GetStateEx = unsafe extern "system" fn(u32, *mut XInputStateEx) -> u32;

#[repr(C)]
#[derive(Default, Clone, Copy)]
struct BatteryInfo {
    kind: u8,  // 0 disconnected, 1 wired, 2 alkaline, 3 NiMH, 0xFF unknown
    level: u8, // 0 empty, 1 low, 2 medium, 3 full
}
type GetBattery = unsafe extern "system" fn(u32, u8, *mut BatteryInfo) -> u32;

/// XInput reports four steps; shown as a percentage.
fn battery_percent(b: BatteryInfo) -> Option<u8> {
    match b.kind {
        2 | 3 => Some([5, 30, 65, 100][b.level.min(3) as usize]),
        _ => None, // wired or unknown: no battery to show
    }
}

#[cfg(windows)]
fn load_battery() -> Option<GetBattery> {
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
    for dll in ["xinput1_4.dll", "xinput1_3.dll"] {
        let name: Vec<u16> = dll.encode_utf16().chain(std::iter::once(0)).collect();
        unsafe {
            let h = LoadLibraryW(name.as_ptr());
            if h.is_null() {
                continue;
            }
            if let Some(f) = GetProcAddress(h, c"XInputGetBatteryInformation".as_ptr() as *const u8) {
                return Some(std::mem::transmute::<_, GetBattery>(f));
            }
        }
    }
    None
}

#[cfg(not(windows))]
fn load_battery() -> Option<GetBattery> {
    None
}

#[cfg(windows)]
fn load() -> Option<GetStateEx> {
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
    for dll in ["xinput1_4.dll", "xinput1_3.dll"] {
        let name: Vec<u16> = dll.encode_utf16().chain(std::iter::once(0)).collect();
        unsafe {
            let h = LoadLibraryW(name.as_ptr());
            if h.is_null() {
                continue;
            }
            // Ordinal 100 passed as the "name" pointer (MAKEINTRESOURCEA).
            if let Some(f) = GetProcAddress(h, 100usize as *const u8) {
                return Some(std::mem::transmute::<_, GetStateEx>(f));
            }
        }
    }
    None
}

#[cfg(not(windows))]
fn load() -> Option<GetStateEx> {
    None
}

pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || {
        let Some(get_state) = load() else {
            log::warn!("XInputGetStateEx unavailable; Guide button only works while focused");
            return;
        };
        let get_battery = load_battery();
        let mut was_down = [false; 4];
        let mut last_battery: [Option<crate::dualsense::PadBattery>; 4] = Default::default();
        let mut last_connected = [false; 4];
        let mut battery_check = std::time::Instant::now() - Duration::from_secs(60);
        loop {
            let mut connected = [false; 4];
            let mut any_connected = false;
            for (i, prev) in was_down.iter_mut().enumerate() {
                let mut st = XInputStateEx::default();
                // 0 = ERROR_SUCCESS (controller connected)
                if unsafe { get_state(i as u32, &mut st) } != 0 {
                    *prev = false;
                    continue;
                }
                any_connected = true;
                connected[i] = true;
                let down = (button_opens() && st.buttons & GUIDE != 0)
                    || (combo_opens() && st.buttons & (BACK | START) == BACK | START);
                if down && !*prev {
                    crate::show_main_window(&app);
                    let _ = app.emit("guide-pressed", ());
                }
                *prev = down;
            }
            // Battery of every Xbox pad (slots 0-3), every 20 s and when pads come and go.
            if let Some(get_battery) = get_battery {
                let changed = connected != last_connected;
                if changed || battery_check.elapsed() > Duration::from_secs(20) {
                    battery_check = std::time::Instant::now();
                    for slot in 0..4u32 {
                        let now = connected[slot as usize].then(|| {
                            let mut b = BatteryInfo::default();
                            // 0 = BATTERY_DEVTYPE_GAMEPAD
                            let ok = unsafe { get_battery(slot, 0, &mut b) } == 0;
                            let percent = if ok { battery_percent(b) } else { None };
                            crate::dualsense::PadBattery { id: format!("x{slot}"), kind: "xbox", percent, charging: false }
                        });
                        let prev = &mut last_battery[slot as usize];
                        if *prev != now {
                            match &now {
                                Some(b) => { let _ = app.emit("pad-battery", b); }
                                None => { let _ = app.emit("pad-battery-gone", format!("x{slot}")); }
                            }
                            *prev = now;
                        }
                    }
                    last_connected = connected;
                }
            }
            // Poll slowly when no controller is connected.
            std::thread::sleep(Duration::from_millis(if any_connected { 60 } else { 1500 }));
        }
    });
}
