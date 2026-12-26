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
        let mut was_down = [false; 4];
        loop {
            let mut any_connected = false;
            for (i, prev) in was_down.iter_mut().enumerate() {
                let mut st = XInputStateEx::default();
                // 0 = ERROR_SUCCESS (controller connected)
                if unsafe { get_state(i as u32, &mut st) } != 0 {
                    *prev = false;
                    continue;
                }
                any_connected = true;
                let down = (button_opens() && st.buttons & GUIDE != 0)
                    || (combo_opens() && st.buttons & (BACK | START) == BACK | START);
                if down && !*prev {
                    crate::show_main_window(&app);
                    let _ = app.emit("guide-pressed", ());
                }
                *prev = down;
            }
            // Poll slowly when no controller is connected.
            std::thread::sleep(Duration::from_millis(if any_connected { 60 } else { 1500 }));
        }
    });
}
