//! PlayStation 5 (DualSense / DualSense Edge) and PlayStation 4 (DualShock 4)
//! controllers, read directly over HID, by USB cable or Bluetooth.
//!
//! Why: without Steam Input or DS4Windows these pads are not XInput devices,
//! and the webview's Gamepad API may not map them (or not at all over
//! Bluetooth), and it stops reading them while ZERORAF is minimised.
//!
//! Every pad gets its own thread. Each sends its pressed buttons to the UI as
//! "ps-pad" events tagged with the pad's id (the UI combines the pads), its
//! battery as "pad-battery", and the quick-menu press brings ZERORAF to the
//! front, like Guide on Xbox.

use hidapi::{HidApi, HidDevice};
use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use crate::battery::Level;
use tauri::{AppHandle, Emitter};

const SONY: u16 = 0x054C;
const DUALSENSE: &[u16] = &[0x0CE6, 0x0DF2]; // DualSense, DualSense Edge
const DUALSHOCK4: &[u16] = &[0x05C4, 0x09CC, 0x0BA0]; // DS4 v1, v2, USB adapter

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Model {
    DualSense,
    DualShock4,
}

/// Where the sticks and the three button bytes sit in one input report.
fn layout(model: Model, report: &[u8]) -> Option<(usize, usize)> {
    let id = *report.first()?;
    let (sticks, buttons) = match (model, id) {
        (Model::DualSense, 0x01) if report.len() >= 64 => (1, 8), // USB
        (Model::DualSense, 0x01) => (1, 5),                       // Bluetooth, simple report
        (Model::DualSense, 0x31) => (2, 9),                       // Bluetooth, full report
        (Model::DualShock4, 0x01) => (1, 5),                      // USB / Bluetooth simple
        (Model::DualShock4, 0x11) => (3, 7),                      // Bluetooth, full report
        _ => return None,
    };
    (report.len() > buttons + 2).then_some((sticks, buttons))
}

/// L2 / R2 pull, 0..255.
fn triggers(model: Model, report: &[u8]) -> Option<(u8, u8)> {
    let (s, b) = layout(model, report)?;
    // Full DualSense reports keep the triggers right after the sticks; the
    // short and DualShock 4 reports keep them after the three button bytes.
    let at = match (model, report[0]) {
        (Model::DualSense, 0x31) => s + 4,
        (Model::DualSense, 0x01) if report.len() >= 64 => s + 4,
        _ => b + 3,
    };
    Some((*report.get(at)?, *report.get(at + 1)?))
}

/// Pressed past 60 %, released under 30 % (so resting noise never fires).
fn trigger_state(was: bool, v: u8) -> bool {
    if was { v > 76 } else { v > 153 }
}

/// Right stick, -1..1 on each axis (for turning the box).
fn right_stick(model: Model, report: &[u8]) -> Option<(f32, f32)> {
    let (s, _) = layout(model, report)?;
    let v = |b: u8| (b as f32 - 128.0) / 127.0;
    Some((v(*report.get(s + 2)?).clamp(-1.0, 1.0), v(*report.get(s + 3)?).clamp(-1.0, 1.0)))
}

/// Pressed logical actions (same names as the UI's Action type).
fn parse(model: Model, report: &[u8]) -> Option<(Vec<&'static str>, bool)> {
    let (s, b) = layout(model, report)?;
    let (lx, ly) = (report[s], report[s + 1]);
    let (b0, b1, b2) = (report[b], report[b + 1], report[b + 2]);
    let mut out = vec![];
    // D-pad: hat switch in the low nibble (0 = up, clockwise, 8 = released).
    match b0 & 0x0F {
        0 => out.push("up"),
        1 => out.extend(["up", "right"]),
        2 => out.push("right"),
        3 => out.extend(["down", "right"]),
        4 => out.push("down"),
        5 => out.extend(["down", "left"]),
        6 => out.push("left"),
        7 => out.extend(["up", "left"]),
        _ => {}
    }
    // Left stick as directions.
    if lx < 64 { out.push("left") }
    if lx > 192 { out.push("right") }
    if ly < 64 { out.push("up") }
    if ly > 192 { out.push("down") }
    for (bit, name) in [(4, "x"), (5, "a"), (6, "b"), (7, "y")] {
        // square, cross, circle, triangle
        if b0 & (1 << bit) != 0 { out.push(name) }
    }
    // L2 / R2 come from their analog values (see `triggers`), not these bits,
    // which are set by the lightest touch.
    for (bit, name) in [(0, "lb"), (1, "rb"), (4, "select"), (5, "start"), (7, "r3")] {
        // L1, R1, Create/Share, Options, R3
        if b1 & (1 << bit) != 0 { out.push(name) }
    }
    if b2 & 0x02 != 0 {
        out.push("start"); // touchpad click opens the menu too
    }
    out.sort_unstable();
    out.dedup();
    Some((out, b2 & 0x01 != 0)) // PS button
}

/// Everything as the pad sends it, for the controller test.
fn raw(model: Model, report: &[u8], id: &str) -> Option<crate::padraw::RawPad> {
    let (s, b) = layout(model, report)?;
    let (b0, b1, b2) = (report[b], report[b + 1], report[b + 2]);
    let hat = b0 & 0x0F;
    let mut buttons = vec![];
    for (on, name) in [
        (matches!(hat, 7 | 0 | 1), "up"), (matches!(hat, 1..=3), "right"), (matches!(hat, 3..=5), "down"), (matches!(hat, 5..=7), "left"),
        (b0 & 0x10 != 0, "x"), (b0 & 0x20 != 0, "a"), (b0 & 0x40 != 0, "b"), (b0 & 0x80 != 0, "y"),
        (b1 & 0x01 != 0, "lb"), (b1 & 0x02 != 0, "rb"), (b1 & 0x10 != 0, "select"), (b1 & 0x20 != 0, "start"),
        (b1 & 0x40 != 0, "l3"), (b1 & 0x80 != 0, "r3"), (b2 & 0x01 != 0, "guide"),
    ] {
        if on { buttons.push(name) }
    }
    let (l, r) = triggers(model, report).unwrap_or((0, 0));
    let v = |i: usize| crate::padraw::axis8(report[s + i]);
    Some(crate::padraw::RawPad {
        id: id.into(),
        kind: "playstation",
        sticks: [v(0), v(1), v(2), v(3)],
        triggers: [l as f32 / 255.0, r as f32 / 255.0],
        buttons,
    })
}

/// Pending vibration request from the UI: (strong motor, weak motor, length).
/// Last rumble request; every pad thread plays each one once (by number).
static RUMBLE: Mutex<(u8, u8, Duration)> = Mutex::new((0, 0, Duration::ZERO));
static RUMBLE_N: AtomicU64 = AtomicU64::new(0);

/// Battery from a full input report. The short
/// Bluetooth reports carry no battery.
fn battery(model: Model, report: &[u8]) -> Option<Level> {
    let at = match (model, report.first()?) {
        (Model::DualSense, 0x01) if report.len() >= 64 => 53,
        (Model::DualSense, 0x31) => 54,
        (Model::DualShock4, 0x01) if report.len() >= 64 => 30,
        (Model::DualShock4, 0x11) => 32,
        _ => return None,
    };
    let b = *report.get(at)?;
    match model {
        // Low nibble: 0..10 (tenths); high nibble: 0 = on battery, 1 = charging, 2 = full.
        Model::DualSense => {
            let status = b >> 4;
            let pct = if status == 2 { 100 } else { ((b & 0x0f).min(10) * 10).max(5) };
            Some(Level { percent: pct, charging: status == 1, full: status == 2, coarse: false })
        }
        // Low nibble: 0..10 on battery, 0..11 on the cable; bit 4 = cable.
        Model::DualShock4 => {
            let cable = b & 0x10 != 0;
            let lvl = b & 0x0f;
            let pct = if cable { (lvl.min(11) as u16 * 100 / 11) as u8 } else { lvl.min(10) * 10 };
            Some(Level { percent: pct.max(5), charging: cable && lvl < 11, full: cable && lvl >= 11, coarse: false })
        }
    }
}

/// Vibrate a PlayStation pad read over HID (strong/weak 0..255).
pub fn rumble(strong: u8, weak: u8, ms: u64) {
    *RUMBLE.lock().unwrap() = (strong, weak, Duration::from_millis(ms.min(2000)));
    RUMBLE_N.fetch_add(1, Ordering::SeqCst);
}

fn crc32(parts: &[&[u8]]) -> u32 {
    let mut c = 0xFFFF_FFFFu32;
    for p in parts {
        for &b in *p {
            c ^= b as u32;
            for _ in 0..8 {
                c = if c & 1 != 0 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 };
            }
        }
    }
    !c
}

/// Output report that sets the two rumble motors.
fn rumble_report(model: Model, bluetooth: bool, strong: u8, weak: u8) -> Vec<u8> {
    match (model, bluetooth) {
        (Model::DualSense, false) => {
            let mut r = vec![0u8; 48];
            r[0] = 0x02;
            r[1] = 0x03; // compatible vibration + haptics select
            r[3] = weak;
            r[4] = strong;
            r
        }
        (Model::DualSense, true) => {
            let mut r = vec![0u8; 78];
            r[0] = 0x31;
            r[1] = 0x02;
            r[2] = 0x03;
            r[4] = weak;
            r[5] = strong;
            let crc = crc32(&[&[0xA2], &r[..74]]);
            r[74..].copy_from_slice(&crc.to_le_bytes());
            r
        }
        (Model::DualShock4, false) => {
            let mut r = vec![0u8; 32];
            r[0] = 0x05;
            r[1] = 0x01; // rumble only
            r[4] = weak;
            r[5] = strong;
            r
        }
        (Model::DualShock4, true) => {
            let mut r = vec![0u8; 78];
            r[0] = 0x11;
            r[1] = 0xC0;
            r[3] = 0x01;
            r[6] = weak;
            r[7] = strong;
            let crc = crc32(&[&[0xA2], &r[..74]]);
            r[74..].copy_from_slice(&crc.to_le_bytes());
            r
        }
    }
}

/// Sony pads not opened yet: (path, model).
fn new_pads(api: &mut HidApi, open: &HashSet<std::ffi::CString>) -> Vec<(std::ffi::CString, Model)> {
    let _ = api.refresh_devices();
    let mut out = vec![];
    for d in api.device_list() {
        if d.vendor_id() != SONY || open.contains(d.path()) {
            continue;
        }
        let model = if DUALSENSE.contains(&d.product_id()) {
            Model::DualSense
        } else if DUALSHOCK4.contains(&d.product_id()) {
            Model::DualShock4
        } else {
            continue;
        };
        if !out.iter().any(|(p, _)| p == d.path()) {
            out.push((d.path().to_owned(), model));
        }
    }
    out
}

fn prepare(dev: &HidDevice, model: Model) {
    // Over Bluetooth the pad starts with short reports (buttons only);
    // reading its calibration feature report switches it to full reports
    // (0x31 / 0x11) with the battery. Harmless over USB. (DualSense: 0x05.
    // DualShock 4: 0x02 over USB, 0x05 over Bluetooth; both are tried, a
    // failure is only logged.)
    let ids: &[u8] = if model == Model::DualSense { &[0x05] } else { &[0x02, 0x05] };
    for &id in ids {
        let mut feat = [0u8; 64];
        feat[0] = id;
        if let Err(e) = dev.get_feature_report(&mut feat) {
            log::info!("feature report {id:#04x}: {e}");
        }
    }
}

/// Pressed buttons of one pad, sent as "ps-pad".
#[derive(Clone, serde::Serialize)]
struct PadState<'a> {
    id: &'a str,
    pressed: &'a [&'static str],
}
#[derive(Clone, serde::Serialize)]
struct StickState<'a> {
    id: &'a str,
    x: f32,
    y: f32,
}

pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || {
        let Ok(mut api) = HidApi::new() else {
            log::warn!("HID unavailable; PlayStation controllers only work through the Gamepad API");
            return;
        };
        let open: Arc<Mutex<HashSet<std::ffi::CString>>> = Arc::new(Mutex::new(HashSet::new()));
        let mut next = 1u32;
        loop {
            let known = open.lock().unwrap().clone();
            for (path, model) in new_pads(&mut api, &known) {
                let Ok(dev) = api.open_path(&path) else { continue };
                log::info!("PlayStation controller connected: {model:?}");
                prepare(&dev, model);
                open.lock().unwrap().insert(path.clone());
                let id = format!("p{next}");
                next += 1;
                let (app, open) = (app.clone(), open.clone());
                std::thread::spawn(move || {
                    read_pad(&app, dev, model, &id);
                    open.lock().unwrap().remove(&path);
                    let _ = app.emit("ps-pad", PadState { id: &id, pressed: &[] });
                    crate::battery::gone(&app, &id);
                    crate::padraw::gone(&id);
                    log::info!("PlayStation controller disconnected ({id})");
                });
            }
            std::thread::sleep(Duration::from_secs(2));
        }
    });
}

/// Read one pad until it is unplugged or goes quiet.
fn read_pad(app: &AppHandle, dev: HidDevice, model: Model, id: &str) {
    let mut buf = [0u8; 128];
    let mut last: Vec<&'static str> = vec![];
    let mut menu_was = false;
    let mut last_report = Instant::now();
    let mut bluetooth = false;
    let mut rumble_seen = RUMBLE_N.load(Ordering::SeqCst);
    let mut rumble_off: Option<Instant> = None;
    let mut last_battery: Option<Level> = None;
    // The same pad comes back under a new id: its serial number tells.
    let key = format!("ps:{model:?}:{}", dev.get_serial_number_string().ok().flatten().unwrap_or_default());
    let mut last_stick = (0.0f32, 0.0f32);
    let (mut l2, mut r2) = (false, false);
    loop {
        let n_now = RUMBLE_N.load(Ordering::SeqCst);
        if n_now != rumble_seen {
            rumble_seen = n_now;
            let (s, w, len) = *RUMBLE.lock().unwrap();
            let _ = dev.write(&rumble_report(model, bluetooth, s, w));
            rumble_off = Some(Instant::now() + len);
        }
        if rumble_off.is_some_and(|t| Instant::now() >= t) {
            let _ = dev.write(&rumble_report(model, bluetooth, 0, 0));
            rumble_off = None;
        }
        match dev.read_timeout(&mut buf, if rumble_off.is_some() { 20 } else { 40 }) {
            Ok(0) => {
                // Bluetooth pads go quiet when idle; reopen if silent for long.
                if last_report.elapsed() > Duration::from_secs(30) {
                    return;
                }
            }
            Ok(n) => {
                last_report = Instant::now();
                bluetooth = n < 64 || buf[0] == 0x31 || buf[0] == 0x11;
                if let Some(b) = battery(model, &buf[..n]) {
                    if last_battery != Some(b) {
                        last_battery = Some(b);
                        crate::battery::report(app, id, "playstation", &key, Some(b));
                    }
                }
                if let Some(p) = raw(model, &buf[..n], id) {
                    crate::padraw::playstation(p);
                }
                if let Some((x, y)) = right_stick(model, &buf[..n]) {
                    let dz = |v: f32| if v.abs() < 0.18 { 0.0 } else { v };
                    let now = (dz(x), dz(y));
                    if (now.0 - last_stick.0).abs() > 0.04 || (now.1 - last_stick.1).abs() > 0.04 || (now != last_stick && now == (0.0, 0.0)) {
                        last_stick = now;
                        let _ = app.emit("ps-stick", StickState { id, x: now.0, y: now.1 });
                    }
                }
                let Some((mut pressed, ps)) = parse(model, &buf[..n]) else { continue };
                if let Some((lv, rv)) = triggers(model, &buf[..n]) {
                    l2 = trigger_state(l2, lv);
                    r2 = trigger_state(r2, rv);
                    if l2 { pressed.push("lt") }
                    if r2 { pressed.push("rt") }
                    pressed.sort_unstable();
                }
                // Quick menu: the PS button and / or Share + Options together.
                let combo = pressed.contains(&"select") && pressed.contains(&"start");
                let menu = (crate::guide::button_opens() && ps) || (crate::guide::combo_opens() && combo);
                if menu && !menu_was {
                    crate::show_main_window(app);
                    let _ = app.emit("guide-pressed", ());
                }
                menu_was = menu;
                if pressed != last {
                    let _ = app.emit("ps-pad", PadState { id, pressed: &pressed });
                    last = pressed;
                }
            }
            Err(_) => return, // unplugged / out of range
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn level(percent: u8, charging: bool, full: bool) -> Level {
        Level { percent, charging, full, coarse: false }
    }

    #[test]
    fn dualsense_usb_report() {
        let mut r = [0u8; 64];
        r[0] = 0x01;
        r[1] = 128; // lx centred
        r[2] = 128;
        r[8] = 0x20 | 0x02; // cross + d-pad right
        r[9] = 0x02; // R1
        r[10] = 0x01; // PS
        let (p, ps) = parse(Model::DualSense, &r).unwrap();
        assert_eq!(p, vec!["a", "rb", "right"]);
        assert!(ps);
    }

    #[test]
    fn raw_reading() {
        let mut r = [0u8; 64];
        r[0] = 0x01;
        (r[1], r[2], r[3], r[4], r[6]) = (147, 0, 127, 255, 255);
        r[8] = 0x07 | 0x20; // up-left + cross
        r[9] = 0x40; // L3
        let p = raw(Model::DualSense, &r, "p1").unwrap();
        assert!((p.sticks[0] - 0.153).abs() < 0.001, "15 % drift stays 15 %");
        assert_eq!((p.sticks[1], p.sticks[3], p.triggers), (-1.0, 1.0, [0.0, 1.0]));
        assert_eq!(p.buttons, vec!["up", "left", "a", "l3"]);
    }

    #[test]
    fn dualsense_bluetooth_full_report() {
        let mut r = [0u8; 78];
        r[0] = 0x31;
        r[2] = 10; // stick left
        r[3] = 128;
        r[9] = 0x08 | 0x40; // released hat + circle
        let (p, ps) = parse(Model::DualSense, &r).unwrap();
        assert_eq!(p, vec!["b", "left"]);
        assert!(!ps);
    }

    #[test]
    fn dualshock4_usb_report() {
        let mut r = [0u8; 64];
        r[0] = 0x01;
        r[1] = 128;
        r[2] = 128;
        r[5] = 0x08 | 0x80; // triangle
        r[6] = 0x20; // options
        let (p, _) = parse(Model::DualShock4, &r).unwrap();
        assert_eq!(p, vec!["start", "y"]);
    }

    #[test]
    fn battery_levels() {
        let mut r = [0u8; 64];
        r[0] = 0x01;
        r[53] = 0x07; // DualSense on battery, 70 %
        assert_eq!(battery(Model::DualSense, &r), Some(level(70, false, false)));
        r[53] = 0x13; // charging, 30 %
        assert_eq!(battery(Model::DualSense, &r), Some(level(30, true, false)));
        r[53] = 0x20; // full
        assert_eq!(battery(Model::DualSense, &r), Some(level(100, false, true)));
        let mut d = [0u8; 64];
        d[0] = 0x01;
        d[30] = 0x05; // DualShock 4 on battery, 50 %
        assert_eq!(battery(Model::DualShock4, &d), Some(level(50, false, false)));
        d[30] = 0x1b; // cable, full
        assert_eq!(battery(Model::DualShock4, &d), Some(level(100, false, true)));
        // Short Bluetooth report: no battery.
        assert_eq!(battery(Model::DualSense, &r[..10]), None);
    }

    #[test]
    fn triggers_need_a_real_pull() {
        let mut r = [0u8; 64];
        r[0] = 0x01;
        r[5] = 40; // L2 resting a little
        r[6] = 200; // R2 pulled
        assert_eq!(triggers(Model::DualSense, &r), Some((40, 200)));
        assert!(!trigger_state(false, 40));
        assert!(trigger_state(false, 200));
        assert!(trigger_state(true, 100), "stays down until under 30 %");
        assert!(!trigger_state(true, 60));
        let mut d = [0u8; 64];
        d[0] = 0x01;
        d[8] = 255; // DualShock 4 USB L2
        assert_eq!(triggers(Model::DualShock4, &d), Some((255, 0)));
        // The L2 / R2 bits alone no longer count.
        let mut b = [0u8; 64];
        b[0] = 0x01;
        b[1] = 128; b[2] = 128;
        b[8] = 0x08; // d-pad released
        b[9] = 0x0C; // L2 + R2 bits
        assert!(parse(Model::DualSense, &b).unwrap().0.is_empty());
    }
}
