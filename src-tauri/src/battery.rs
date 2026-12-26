//! Controller batteries: what every connected pad has left, and the "battery
//! low" / "fully charged" notices.
//!
//! PlayStation pads report from their own threads (dualsense.rs). Xbox-type
//! pads are looked after here, on their own thread, from the best source
//! there is for each:
//!  * GameSir pads tell Windows they are wired and full. The real level is
//!    asked for on their own HID channel.
//!  * Xbox pads give Windows a level and whether they charge
//!    (Windows.Gaming.Input).
//!  * Everything else: the four steps of XInput.
//!
//! The readings are kept here as well as sent to the UI ("pad-battery"),
//! because the UI starts listening only after the first ones have gone out.

use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// Sent to the UI as "pad-battery".
#[derive(Clone, Debug, Default, serde::Serialize, PartialEq)]
pub struct PadBattery {
    /// Which pad: "x0".."x3" (XInput slot) or "p1", "p2"... (PlayStation over HID).
    pub id: String,
    pub kind: &'static str, // "playstation" | "xbox"
    pub percent: Option<u8>, // None = no reading (a real cable, or an unknown pad)
    pub charging: bool,
    /// On the cable and done charging.
    pub full: bool,
    /// One of four steps rather than a real percentage.
    pub coarse: bool,
}

/// One reading of a battery.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Level {
    pub percent: u8,
    pub charging: bool,
    pub full: bool,
    pub coarse: bool,
}

static PADS: Mutex<BTreeMap<String, PadBattery>> = Mutex::new(BTreeMap::new());
static ALERTS: Mutex<Option<Alerts>> = Mutex::new(None);

/// Every pad's latest reading.
pub fn current() -> Vec<PadBattery> {
    PADS.lock().unwrap().values().cloned().collect()
}

/// A pad and its reading (None: connected, battery unknown). `key` names the
/// same pad across reconnects, so it is not announced again each time.
pub fn report(app: &AppHandle, id: &str, kind: &'static str, key: &str, level: Option<Level>) {
    let l = level.unwrap_or_default();
    let now = PadBattery { id: id.into(), kind, percent: level.map(|l| l.percent), charging: l.charging, full: l.full, coarse: l.coarse };
    let changed = {
        let mut pads = PADS.lock().unwrap();
        let changed = pads.get(id) != Some(&now);
        pads.insert(id.into(), now.clone());
        changed
    };
    if !changed {
        return;
    }
    let _ = app.emit("pad-battery", &now);
    if let Some(level) = level {
        let notice = ALERTS.lock().unwrap().get_or_insert_with(Alerts::default).update(key, level);
        if let Some(n) = notice {
            crate::notice::pad(app, n, kind, level);
        }
    }
}

pub fn gone(app: &AppHandle, id: &str) {
    if PADS.lock().unwrap().remove(id).is_some() {
        let _ = app.emit("pad-battery-gone", id);
    }
}

// ---------------------------------------------------------------------------
// When to tell the player

pub const LOW: u8 = 20;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Notice {
    Low,
    Full,
}

#[derive(Default)]
struct PadAlert {
    low_told: bool,
    was_charging: bool,
}

/// One notice per discharge and one per charge, for each pad.
#[derive(Default)]
pub struct Alerts(HashMap<String, PadAlert>);

impl Alerts {
    pub fn update(&mut self, key: &str, l: Level) -> Option<Notice> {
        let a = self.0.entry(key.into()).or_default();
        let full = l.full || (l.charging && l.percent >= 100);
        if full {
            a.low_told = false;
            // Already full when first seen: nothing has just finished.
            return std::mem::take(&mut a.was_charging).then_some(Notice::Full);
        }
        a.was_charging = l.charging;
        if l.charging {
            a.low_told = false;
            return None;
        }
        // The steps are 5, 30, 65, 100: 30 is what the pad itself calls "low".
        let low = l.percent <= if l.coarse { 30 } else { LOW };
        if low && !a.low_told {
            a.low_told = true;
            return Some(Notice::Low);
        }
        // Readings waver: only a clear rise counts as a fresh battery.
        if l.percent >= if l.coarse { 65 } else { LOW + 10 } {
            a.low_told = false;
        }
        None
    }
}

// ---------------------------------------------------------------------------
// GameSir

const GAMESIR: u16 = 0x3537;

/// The request that makes a GameSir pad send its state (report 0x12). Only for
/// models it is known to work on; the others are sent nothing.
///  * 0F F2: 1033 (tried on the pad itself) and the Cyclone 2.
///  * 0F 0B: the G7 Pro 8K family.
fn gamesir_request(pid: u16) -> Option<[u8; 64]> {
    let mut r = [0u8; 64];
    r[0] = 0x0F;
    r[1] = match pid {
        0x1033 | 0x100B | 0x102A | 0x101D | 0x1053 => 0xF2,
        0x10B7 | 0x10B9 | 0x10C5 | 0x10C7..=0x10CE | 0x10FD | 0x10FE | 0x1035 => 0x0B,
        _ => return None,
    };
    Some(r)
}

/// Report 0x12: byte 35 = 0 on battery, 2 full, else charging; byte 36 = percent.
fn gamesir_level(r: &[u8]) -> Option<Level> {
    // A receiver whose pad is off answers with zeros, sticks included.
    if r.len() < 37 || r[0] != 0x12 || r[1..5].iter().all(|&b| b == 0) || r[36] > 100 {
        return None;
    }
    Some(Level { percent: r[36], charging: !matches!(r[35], 0 | 2), full: r[35] == 2, coarse: false })
}

/// Ask every GameSir pad of this model that is connected.
fn read_gamesir(api: &mut hidapi::HidApi, pid: u16) -> Vec<Level> {
    let Some(ask) = gamesir_request(pid) else { return vec![] };
    let _ = api.refresh_devices();
    let paths: Vec<_> = api
        .device_list()
        .filter(|d| d.vendor_id() == GAMESIR && d.product_id() == pid && d.usage_page() == 0xFFF0 && d.usage() == 0x40)
        .map(|d| d.path().to_owned())
        .collect();
    let mut out = vec![];
    for path in paths {
        let Ok(dev) = api.open_path(&path) else { continue };
        if let Err(e) = dev.write(&ask) {
            log::info!("GameSir battery request: {e}");
            continue;
        }
        let until = Instant::now() + Duration::from_millis(1500);
        let mut buf = [0u8; 64];
        while Instant::now() < until {
            match dev.read_timeout(&mut buf, 200) {
                Ok(n) => {
                    if let Some(l) = gamesir_level(&buf[..n]) {
                        out.push(l);
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    }
    out
}

/// The level of the only GameSir pad connected, whatever its model.
fn lone_gamesir(api: &mut hidapi::HidApi) -> Option<Level> {
    let _ = api.refresh_devices();
    let pids: Vec<u16> = api.device_list().filter(|d| d.vendor_id() == GAMESIR && d.usage_page() == 0xFFF0).map(|d| d.product_id()).collect();
    match pids[..] {
        [pid] => read_gamesir(api, pid).first().copied(),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// XInput

#[repr(C)]
#[derive(Default, Clone, Copy)]
struct BatteryInfo {
    kind: u8,  // 0 disconnected, 1 wired, 2 alkaline, 3 NiMH, 0xFF unknown
    level: u8, // 0 empty, 1 low, 2 medium, 3 full
}

/// XInput reports four steps; shown as a percentage.
fn xinput_level(b: BatteryInfo) -> Option<Level> {
    match b.kind {
        2 | 3 => Some(Level { percent: [5, 30, 65, 100][b.level.min(3) as usize], coarse: true, ..Default::default() }),
        _ => None, // wired or unknown
    }
}

/// XINPUT_CAPABILITIES followed by the ids (undocumented ordinal 108).
#[repr(C)]
#[derive(Default, Clone, Copy)]
struct CapsEx {
    caps: [u16; 10],
    vendor: u16,
    product: u16,
    version: u16,
    _a: u16,
    _b: u32,
}

#[cfg(windows)]
struct XInput {
    state: unsafe extern "system" fn(u32, *mut [u32; 4]) -> u32,
    battery: unsafe extern "system" fn(u32, u8, *mut BatteryInfo) -> u32,
    caps_ex: Option<unsafe extern "system" fn(u32, u32, u32, *mut CapsEx) -> u32>,
}

#[cfg(windows)]
impl XInput {
    fn load() -> Option<Self> {
        use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
        for dll in ["xinput1_4.dll", "xinput1_3.dll"] {
            let name: Vec<u16> = dll.encode_utf16().chain(std::iter::once(0)).collect();
            unsafe {
                let h = LoadLibraryW(name.as_ptr());
                if h.is_null() {
                    continue;
                }
                let state = GetProcAddress(h, c"XInputGetState".as_ptr() as *const u8);
                let battery = GetProcAddress(h, c"XInputGetBatteryInformation".as_ptr() as *const u8);
                if let (Some(s), Some(b)) = (state, battery) {
                    // Only 1.4 has the ids.
                    let ex = if dll == "xinput1_4.dll" { GetProcAddress(h, 108usize as *const u8) } else { None };
                    return Some(Self {
                        state: std::mem::transmute::<_, unsafe extern "system" fn(u32, *mut [u32; 4]) -> u32>(s),
                        battery: std::mem::transmute::<_, unsafe extern "system" fn(u32, u8, *mut BatteryInfo) -> u32>(b),
                        caps_ex: ex.map(|f| std::mem::transmute::<_, unsafe extern "system" fn(u32, u32, u32, *mut CapsEx) -> u32>(f)),
                    });
                }
            }
        }
        None
    }
    fn connected(&self, slot: u32) -> bool {
        unsafe { (self.state)(slot, &mut [0; 4]) == 0 }
    }
    fn level(&self, slot: u32) -> Option<Level> {
        let mut b = BatteryInfo::default();
        // 0 = BATTERY_DEVTYPE_GAMEPAD
        (unsafe { (self.battery)(slot, 0, &mut b) } == 0).then(|| xinput_level(b)).flatten()
    }
    /// (vendor, product) of the pad in a slot.
    fn ids(&self, slot: u32) -> Option<(u16, u16)> {
        let mut c = CapsEx::default();
        let ok = unsafe { self.caps_ex?(1, slot, 0, &mut c) } == 0;
        (ok && c.vendor != 0).then_some((c.vendor, c.product))
    }
}

// ---------------------------------------------------------------------------
// Xbox pads through Windows

const MICROSOFT: u16 = 0x045E;

/// Battery of every Microsoft pad Windows lists. A pad on a plain cable
/// answers "full" for want of a battery: those are left out.
#[cfg(windows)]
fn read_microsoft() -> Vec<(u16, Option<Level>)> {
    use windows::Gaming::Input::RawGameController;
    use windows::System::Power::BatteryStatus;
    let read = |c: &RawGameController| -> windows::core::Result<Option<Level>> {
        let r = c.TryGetBatteryReport()?;
        let (left, all) = (r.RemainingCapacityInMilliwattHours()?.Value()?, r.FullChargeCapacityInMilliwattHours()?.Value()?);
        Ok(microsoft_level(c.IsWireless()?, r.Status()? == BatteryStatus::Charging, r.Status()? == BatteryStatus::Idle, left, all))
    };
    let Ok(list) = RawGameController::RawGameControllers() else { return vec![] };
    list.into_iter()
        .filter(|c| c.HardwareVendorId().is_ok_and(|v| v == MICROSOFT))
        .map(|c| (c.HardwareProductId().unwrap_or(0), read(&c).ok().flatten()))
        .collect()
}

fn microsoft_level(wireless: bool, charging: bool, idle: bool, left: i32, all: i32) -> Option<Level> {
    if all <= 0 || left < 0 || (!wireless && !charging) {
        return None;
    }
    let percent = ((left as i64 * 100 + all as i64 / 2) / all as i64).min(100) as u8;
    Some(Level { percent, charging, full: idle && percent >= 95, coarse: false })
}

// ---------------------------------------------------------------------------

/// Watch the Xbox-type pads: every 3 s for pads coming and going, every
/// minute for their batteries (sooner while one has not answered yet).
#[cfg(windows)]
pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || {
        let Some(x) = XInput::load() else { return };
        let mut hid = hidapi::HidApi::new().ok();
        // The first call starts Windows' own pad list, which fills a little later.
        let _ = read_microsoft();
        let mut was = [false; 4];
        let mut next = Instant::now();
        let mut early = 0; // quick retries left
        loop {
            let now: [bool; 4] = std::array::from_fn(|i| x.connected(i as u32));
            if now != was {
                next = Instant::now();
                early = 5;
            }
            for i in 0..4 {
                if was[i] && !now[i] {
                    gone(&app, &format!("x{i}"));
                }
            }
            was = now;
            if Instant::now() >= next {
                let missing = read_all(&app, &x, hid.as_mut(), &now);
                let soon = missing && early > 0;
                early -= soon as i32;
                next = Instant::now() + Duration::from_secs(if soon { 4 } else { 60 });
            }
            std::thread::sleep(Duration::from_secs(3));
        }
    });
}

#[cfg(not(windows))]
pub fn spawn(_app: AppHandle) {}

/// Read every connected slot. True when a pad that should have a battery gave none.
#[cfg(windows)]
fn read_all(app: &AppHandle, x: &XInput, mut hid: Option<&mut hidapi::HidApi>, connected: &[bool; 4]) -> bool {
    let slots: Vec<(u32, Option<(u16, u16)>)> = (0..4).filter(|&i| connected[i as usize]).map(|i| (i, x.ids(i))).collect();
    let mut gamesir: HashMap<u16, Vec<Level>> = HashMap::new();
    let mut microsoft: Option<Vec<(u16, Option<Level>)>> = None;
    let mut missing = false;
    for &(slot, ids) in &slots {
        let mut level = None;
        match ids {
            Some((GAMESIR, pid)) => {
                if let Some(api) = hid.as_deref_mut() {
                    let got = gamesir.entry(pid).or_insert_with(|| read_gamesir(api, pid));
                    let same = slots.iter().filter(|s| s.1 == ids).count();
                    // Two alike of which one is silent: whose level it is cannot be told.
                    if got.len() == same {
                        // Taken in turn; the list keeps its length for the next one alike.
                        got.rotate_left(1);
                        level = got.last().copied();
                    }
                }
                missing |= level.is_none();
            }
            Some((MICROSOFT, pid)) => {
                let list = microsoft.get_or_insert_with(read_microsoft);
                let all = slots.iter().filter(|s| s.1.is_some_and(|v| v.0 == MICROSOFT)).count();
                // By model; a lone pad needs no matching (its number can differ by driver).
                let at = if all == 1 && list.len() == 1 { Some(0) } else { list.iter().position(|c| c.0 == pid) };
                level = at.and_then(|i| list.remove(i).1);
                missing |= level.is_none();
            }
            _ => {}
        }
        let mut level = level.or_else(|| x.level(slot));
        // A lone pad whose maker XInput does not tell: a GameSir on the PC is this one.
        if level.is_none() && slots.len() == 1 && ids.is_none_or(|v| v.0 != GAMESIR) {
            level = hid.as_deref_mut().and_then(lone_gamesir);
        }
        let key = match ids {
            Some((v, p)) => format!("x{slot}:{v:04x}:{p:04x}"),
            None => format!("x{slot}"),
        };
        report(app, &format!("x{slot}"), "xbox", &key, level);
    }
    missing
}

#[cfg(test)]
mod tests {
    use super::*;

    fn on_battery(percent: u8) -> Level {
        Level { percent, ..Default::default() }
    }
    fn charging(percent: u8) -> Level {
        Level { percent, charging: true, ..Default::default() }
    }
    const FULL: Level = Level { percent: 100, charging: false, full: true, coarse: false };

    #[test]
    fn low_is_told_once_per_discharge() {
        let mut a = Alerts::default();
        assert_eq!(a.update("p", on_battery(40)), None);
        assert_eq!(a.update("p", on_battery(20)), Some(Notice::Low));
        assert_eq!(a.update("p", on_battery(19)), None);
        assert_eq!(a.update("p", on_battery(22)), None, "wavering is not a fresh battery");
        assert_eq!(a.update("p", on_battery(20)), None);
        assert_eq!(a.update("p", charging(21)), None);
        assert_eq!(a.update("p", on_battery(18)), Some(Notice::Low), "charged a little, then low again");
        assert_eq!(a.update("other", on_battery(10)), Some(Notice::Low), "each pad on its own");
    }

    #[test]
    fn full_is_told_after_charging_only() {
        let mut a = Alerts::default();
        assert_eq!(a.update("p", FULL), None, "already full when the app starts");
        assert_eq!(a.update("p", on_battery(100)), None);
        assert_eq!(a.update("p", charging(90)), None);
        assert_eq!(a.update("p", FULL), Some(Notice::Full));
        assert_eq!(a.update("p", FULL), None);
        // Pulled off the cable early: nothing finished.
        assert_eq!(a.update("q", charging(50)), None);
        assert_eq!(a.update("q", on_battery(60)), None);
        assert_eq!(a.update("q", FULL), None);
        // A pad that never says "full", only 100 % while charging.
        assert_eq!(a.update("r", charging(95)), None);
        assert_eq!(a.update("r", charging(100)), Some(Notice::Full));
        assert_eq!(a.update("r", charging(100)), None);
    }

    #[test]
    fn four_step_pads_are_low_at_the_low_step() {
        let mut a = Alerts::default();
        let step = |level| xinput_level(BatteryInfo { kind: 2, level }).unwrap();
        assert_eq!(a.update("p", step(2)), None);
        assert_eq!(a.update("p", step(1)), Some(Notice::Low));
        assert_eq!(a.update("p", step(0)), None);
        assert_eq!(xinput_level(BatteryInfo { kind: 1, level: 3 }), None, "wired");
    }

    #[test]
    fn gamesir_reports() {
        // The start of a real answer (PID 1033, 93 % on battery).
        let mut r = [0u8; 64];
        r[..6].copy_from_slice(&[0x12, 0x80, 0x80, 0x80, 0x80, 0x0f]);
        r[36] = 0x5d;
        assert_eq!(gamesir_level(&r), Some(on_battery(93)));
        r[35] = 1;
        assert_eq!(gamesir_level(&r), Some(charging(93)));
        r[35] = 2;
        r[36] = 100;
        assert_eq!(gamesir_level(&r), Some(FULL));
        r[36] = 255;
        assert_eq!(gamesir_level(&r), None);
        let mut off = [0u8; 64];
        off[0] = 0x12;
        assert_eq!(gamesir_level(&off), None, "receiver with its pad off");
        assert!(gamesir_request(0x1033).is_some());
        assert!(gamesir_request(0x9999).is_none(), "unknown models are sent nothing");
    }

    #[test]
    fn microsoft_reports() {
        assert_eq!(microsoft_level(true, false, false, 550, 1000), Some(on_battery(55)));
        assert_eq!(microsoft_level(false, false, false, 1000, 1000), None, "a plain cable");
        assert_eq!(microsoft_level(false, true, false, 300, 1000), Some(charging(30)));
        assert_eq!(microsoft_level(true, false, true, 1000, 1000), Some(FULL));
        assert_eq!(microsoft_level(true, false, false, 5, 0), None);
    }

    /// Reads the pads connected to this PC: cargo test --lib live_pads -- --ignored --nocapture
    #[test]
    #[ignore]
    fn live_pads() {
        let x = XInput::load().unwrap();
        let mut api = hidapi::HidApi::new().unwrap();
        let _ = read_microsoft();
        std::thread::sleep(Duration::from_secs(1));
        for s in 0..4 {
            if x.connected(s) {
                let ids = x.ids(s);
                println!("slot {s}: ids {ids:04x?} xinput {:?}", x.level(s));
                if let Some((GAMESIR, pid)) = ids {
                    println!("  GameSir {:?}", read_gamesir(&mut api, pid));
                }
            }
        }
        println!("Microsoft {:?}", read_microsoft());
    }
}
