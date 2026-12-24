//! Windows HDR on or off (the same switch as Windows Settings -> Display ->
//! HDR, or Win + Alt + B). ZERORAF can turn it on for a game and puts every
//! screen back the way it was when the game closes.

use serde::Serialize;

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct HdrState {
    /// At least one connected screen can show HDR.
    pub supported: bool,
    /// HDR is on, on at least one of them.
    pub on: bool,
}

/// What a game wants: its own choice first ("on" / "off"), else the general
/// setting. None = leave the screen alone.
pub fn wanted(game: &str, for_all: bool) -> Option<bool> {
    match game {
        "on" => Some(true),
        "off" => Some(false),
        _ => for_all.then_some(true),
    }
}

#[cfg(windows)]
mod imp {
    use super::HdrState;
    use std::sync::Mutex;
    use windows_sys::Win32::Devices::Display::*;
    use windows_sys::Win32::Foundation::LUID;

    #[derive(Clone, Copy)]
    struct Screen {
        adapter: LUID,
        id: u32,
        on: bool,
        /// Windows 11 24H2 and later have a switch of their own for HDR.
        new_api: bool,
    }

    /// Screens changed for a game, with the state to go back to.
    static CHANGED: Mutex<Vec<Screen>> = Mutex::new(Vec::new());

    // Windows 11 24H2 requests (types 15 and 16), not in the bindings yet.
    #[repr(C)]
    struct Info2 { header: DISPLAYCONFIG_DEVICE_INFO_HEADER, flags: u32, encoding: i32, bits: u32, mode: i32 }
    #[repr(C)]
    struct Info1 { header: DISPLAYCONFIG_DEVICE_INFO_HEADER, flags: u32, encoding: i32, bits: u32 }
    #[repr(C)]
    struct Switch { header: DISPLAYCONFIG_DEVICE_INFO_HEADER, on: u32 }

    fn header<T>(kind: i32, adapter: LUID, id: u32) -> DISPLAYCONFIG_DEVICE_INFO_HEADER {
        DISPLAYCONFIG_DEVICE_INFO_HEADER { r#type: kind, size: std::mem::size_of::<T>() as u32, adapterId: adapter, id }
    }

    /// The connected screens that can show HDR.
    fn screens() -> Vec<Screen> {
        unsafe {
            let (mut np, mut nm) = (0u32, 0u32);
            if GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut np, &mut nm) != 0 {
                return vec![];
            }
            let mut paths: Vec<DISPLAYCONFIG_PATH_INFO> = vec![std::mem::zeroed(); np as usize];
            let mut modes: Vec<DISPLAYCONFIG_MODE_INFO> = vec![std::mem::zeroed(); nm as usize];
            if QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &mut np, paths.as_mut_ptr(), &mut nm, modes.as_mut_ptr(), std::ptr::null_mut()) != 0 {
                return vec![];
            }
            paths.truncate(np as usize);
            let mut out = Vec::new();
            for p in &paths {
                let (adapter, id) = (p.targetInfo.adapterId, p.targetInfo.id);
                let mut i2 = Info2 { header: header::<Info2>(15, adapter, id), flags: 0, encoding: 0, bits: 0, mode: 0 };
                if DisplayConfigGetDeviceInfo(&mut i2.header) == 0 {
                    // bit 3: blocked by policy, bit 4: HDR supported, bit 5: HDR switched on.
                    if i2.flags & 0x10 != 0 && i2.flags & 0x08 == 0 {
                        out.push(Screen { adapter, id, on: i2.flags & 0x20 != 0, new_api: true });
                    }
                    continue;
                }
                let mut i1 = Info1 { header: header::<Info1>(9, adapter, id), flags: 0, encoding: 0, bits: 0 };
                // bit 0: supported, bit 1: on, bit 2: wide colour only, bit 3: force-disabled.
                if DisplayConfigGetDeviceInfo(&mut i1.header) == 0 && i1.flags & 0x01 != 0 && i1.flags & 0x0c == 0 {
                    out.push(Screen { adapter, id, on: i1.flags & 0x02 != 0, new_api: false });
                }
            }
            out
        }
    }

    fn switch(s: &Screen, on: bool) -> Result<(), String> {
        let kind = if s.new_api { 16 } else { 10 };
        let req = Switch { header: header::<Switch>(kind, s.adapter, s.id), on: on as u32 };
        match unsafe { DisplayConfigSetDeviceInfo(&req.header) } {
            0 => Ok(()),
            e => Err(format!("HDR: {}", std::io::Error::from_raw_os_error(e))),
        }
    }

    pub fn state() -> HdrState {
        let s = screens();
        HdrState { supported: !s.is_empty(), on: s.iter().any(|x| x.on) }
    }

    /// The user's own switch: stays as set, also after the game.
    pub fn set(on: bool) -> Result<HdrState, String> {
        CHANGED.lock().unwrap().clear();
        for s in screens().iter().filter(|s| s.on != on) {
            switch(s, on)?;
        }
        Ok(state())
    }

    /// Switch for a game, remembering how the screens were. True = something changed.
    pub fn for_game(on: bool) -> bool {
        let mut changed = CHANGED.lock().unwrap();
        let mut any = false;
        for s in screens().iter().filter(|s| s.on != on) {
            match switch(s, on) {
                Ok(()) => {
                    any = true;
                    if !changed.iter().any(|c| same(c, s)) {
                        changed.push(*s);
                    }
                }
                Err(e) => log::warn!("{e}"),
            }
        }
        any
    }

    /// Put back every screen `for_game` changed.
    pub fn restore() {
        let before: Vec<Screen> = std::mem::take(&mut *CHANGED.lock().unwrap());
        if before.is_empty() {
            return;
        }
        for s in screens() {
            if let Some(b) = before.iter().find(|b| same(b, &s)) {
                if b.on != s.on {
                    if let Err(e) = switch(&s, b.on) {
                        log::warn!("{e}");
                    }
                }
            }
        }
    }

    #[cfg(test)]
    pub fn resend() -> Vec<(bool, Result<(), String>)> {
        screens().iter().map(|s| (s.new_api, switch(s, s.on))).collect()
    }

    fn same(a: &Screen, b: &Screen) -> bool {
        a.id == b.id && a.adapter.LowPart == b.adapter.LowPart && a.adapter.HighPart == b.adapter.HighPart
    }
}

#[cfg(not(windows))]
mod imp {
    use super::HdrState;
    pub fn state() -> HdrState { HdrState { supported: false, on: false } }
    pub fn set(_: bool) -> Result<HdrState, String> { Ok(state()) }
    pub fn for_game(_: bool) -> bool { false }
    pub fn restore() {}
}

pub use imp::{for_game, restore, set, state};

#[cfg(all(test, windows))]
mod tests {
    /// Sends each real screen the state it is already in: checks that Windows
    /// accepts the request without changing the picture.
    #[test]
    #[ignore]
    fn live_switch_same_state() {
        let before = super::state();
        for (new_api, r) in super::imp::resend() {
            println!("new api {new_api}: {r:?}");
            assert!(r.is_ok());
        }
        assert_eq!(super::state(), before);
    }
}
