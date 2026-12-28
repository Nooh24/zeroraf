//! Guide / Home button watcher.
//!
//! The Web Gamepad API doesn't expose the Guide button reliably, and the
//! webview stops reading gamepads while ZERORAF is minimised behind a game.
//! This thread reads XInput directly through the undocumented ordinal 100
//! (XInputGetStateEx), which includes the Guide button, and brings ZERORAF
//! back to the front when it is pressed.
//!
//! PlayStation pads are handled in `dualsense.rs` (direct HID).

use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::OnceLock;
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

static GET_STATE: OnceLock<Option<GetStateEx>> = OnceLock::new();
fn get_state() -> Option<GetStateEx> { *GET_STATE.get_or_init(load) }
/// Slots with a pad, kept by the watcher (asking an empty slot is slow).
static CONNECTED: [AtomicBool; 4] = [const { AtomicBool::new(false) }; 4];

const NAMES: [(u16, &str); 15] = [
    (0x0001, "up"), (0x0002, "down"), (0x0004, "left"), (0x0008, "right"), (START, "start"), (BACK, "select"),
    (0x0040, "l3"), (0x0080, "r3"), (0x0100, "lb"), (0x0200, "rb"), (GUIDE, "guide"),
    (0x1000, "a"), (0x2000, "b"), (0x4000, "x"), (0x8000, "y"),
];

/// The Xbox pads as they are now, for the controller test.
pub fn raw() -> Vec<crate::padraw::RawPad> {
    let Some(get) = get_state() else { return vec![] };
    (0..4u32)
        .filter(|&i| CONNECTED[i as usize].load(Ordering::Relaxed))
        .filter_map(|i| {
            let mut st = XInputStateEx::default();
            (unsafe { get(i, &mut st) } == 0).then(|| raw_pad(i, &st))
        })
        .collect()
}
fn raw_pad(slot: u32, st: &XInputStateEx) -> crate::padraw::RawPad {
    use crate::padraw::axis16;
    crate::padraw::RawPad {
        id: format!("x{slot}"),
        kind: "xbox",
        // XInput counts up as positive.
        sticks: [axis16(st.thumb_lx), 0.0 - axis16(st.thumb_ly), axis16(st.thumb_rx), 0.0 - axis16(st.thumb_ry)],
        triggers: [st.left_trigger as f32 / 255.0, st.right_trigger as f32 / 255.0],
        buttons: NAMES.iter().filter(|(bit, _)| st.buttons & bit != 0).map(|(_, n)| *n).collect(),
    }
}

/// Finds the connected slots once (the watcher does it all the time).
#[cfg(test)]
pub fn look() {
    let Some(get) = get_state() else { return };
    for i in 0..4 {
        CONNECTED[i as usize].store(unsafe { get(i, &mut XInputStateEx::default()) } == 0, Ordering::Relaxed);
    }
}

pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || {
        let Some(get_state) = get_state() else {
            log::warn!("XInputGetStateEx unavailable; Guide button only works while focused");
            return;
        };
        let mut was_down = [false; 4];
        loop {
            let mut any_connected = false;
            for (i, prev) in was_down.iter_mut().enumerate() {
                let mut st = XInputStateEx::default();
                // 0 = ERROR_SUCCESS (controller connected)
                let here = unsafe { get_state(i as u32, &mut st) } == 0;
                CONNECTED[i].store(here, Ordering::Relaxed);
                if !here {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn raw_reading_has_no_dead_zone() {
        let st = XInputStateEx { buttons: 0x1000 | 0x0200, left_trigger: 255, thumb_lx: 1638, thumb_ly: 32767, ..Default::default() };
        let p = raw_pad(0, &st);
        assert!((p.sticks[0] - 0.05).abs() < 0.0001);
        assert_eq!((p.sticks[1], p.sticks[2], p.triggers), (-1.0, 0.0, [1.0, 0.0]));
        assert_eq!(p.buttons, vec!["rb", "a"]);
    }
}
