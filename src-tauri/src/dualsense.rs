//! PlayStation 5 (DualSense / DualSense Edge) and PlayStation 4 (DualShock 4)
//! controllers, read directly over HID, by USB cable or Bluetooth.
//!
//! Why: without Steam Input or DS4Windows these pads are not XInput devices,
//! and the webview's Gamepad API may not map them (or not at all over
//! Bluetooth), and it stops reading them while ZERORAF is minimised.
//!
//! The thread sends the set of pressed buttons to the UI as "ps-pad" events
//! (the UI uses them only when the Gamepad API doesn't already see the pad),
//! and the PS button always brings ZERORAF to the front, like Guide on Xbox.

use hidapi::{HidApi, HidDevice};
use std::sync::Mutex;
use std::time::{Duration, Instant};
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
    for (bit, name) in [(0, "lb"), (1, "rb"), (2, "lt"), (3, "rt"), (4, "select"), (5, "start"), (7, "r3")] {
        // L1, R1, L2, R2, Create/Share, Options
        if b1 & (1 << bit) != 0 { out.push(name) }
    }
    if b2 & 0x02 != 0 {
        out.push("start"); // touchpad click opens the menu too
    }
    out.sort_unstable();
    out.dedup();
    Some((out, b2 & 0x01 != 0)) // PS button
}

/// Pending vibration request from the UI: (strong motor, weak motor, length).
static RUMBLE: Mutex<Option<(u8, u8, Duration)>> = Mutex::new(None);

/// Vibrate a PlayStation pad read over HID (strong/weak 0..255).
/// Battery from a full input report: (percent, charging). The short
/// Bluetooth reports carry no battery.
fn battery(model: Model, report: &[u8]) -> Option<(u8, bool)> {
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
            Some((pct, status == 1))
        }
        // Low nibble: 0..10 on battery, 0..11 on the cable; bit 4 = cable.
        Model::DualShock4 => {
            let cable = b & 0x10 != 0;
            let lvl = b & 0x0f;
            let pct = if cable { (lvl.min(11) as u16 * 100 / 11) as u8 } else { lvl.min(10) * 10 };
            Some((pct.max(5), cable && lvl < 11))
        }
    }
}

/// Sent to the UI as "pad-battery".
#[derive(Clone, serde::Serialize, PartialEq)]
pub struct PadBattery {
    pub kind: &'static str, // "playstation" | "xbox"
    pub percent: Option<u8>, // None = on a cable without a battery reading
    pub charging: bool,
}

pub fn rumble(strong: u8, weak: u8, ms: u64) {
    *RUMBLE.lock().unwrap() = Some((strong, weak, Duration::from_millis(ms.min(2000))));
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

fn open(api: &mut HidApi) -> Option<(HidDevice, Model)> {
    let _ = api.refresh_devices();
    for d in api.device_list() {
        if d.vendor_id() != SONY {
            continue;
        }
        let model = if DUALSENSE.contains(&d.product_id()) {
            Model::DualSense
        } else if DUALSHOCK4.contains(&d.product_id()) {
            Model::DualShock4
        } else {
            continue;
        };
        if let Ok(dev) = d.open_device(api) {
            log::info!("PlayStation controller connected: {model:?}");
            return Some((dev, model));
        }
    }
    None
}

pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || {
        let Ok(mut api) = HidApi::new() else {
            log::warn!("HID unavailable; PlayStation controllers only work through the Gamepad API");
            return;
        };
        let mut buf = [0u8; 128];
        loop {
            let Some((dev, model)) = open(&mut api) else {
                std::thread::sleep(Duration::from_secs(2));
                continue;
            };
            let mut last: Vec<&'static str> = vec![];
            let mut ps_was = false;
            let mut last_report = Instant::now();
            let mut bluetooth = false;
            let mut rumble_off: Option<Instant> = None;
            let mut last_battery: Option<(u8, bool)> = None;
            *RUMBLE.lock().unwrap() = None;
            loop {
                if let Some((s, w, len)) = RUMBLE.lock().unwrap().take() {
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
                            break;
                        }
                    }
                    Ok(n) => {
                        last_report = Instant::now();
                        bluetooth = n < 64 || buf[0] == 0x31 || buf[0] == 0x11;
                        if let Some(b) = battery(model, &buf[..n]) {
                            if last_battery != Some(b) {
                                last_battery = Some(b);
                                let _ = app.emit("pad-battery", PadBattery { kind: "playstation", percent: Some(b.0), charging: b.1 });
                            }
                        }
                        let Some((pressed, ps)) = parse(model, &buf[..n]) else { continue };
                        if ps && !ps_was {
                            crate::show_main_window(&app);
                            let _ = app.emit("guide-pressed", ());
                        }
                        ps_was = ps;
                        if pressed != last {
                            let _ = app.emit("ps-pad", &pressed);
                            last = pressed;
                        }
                    }
                    Err(_) => break, // unplugged / out of range
                }
            }
            let _ = app.emit("ps-pad", Vec::<&str>::new());
            let _ = app.emit("pad-battery", Option::<PadBattery>::None);
            log::info!("PlayStation controller disconnected");
            std::thread::sleep(Duration::from_millis(500));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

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
        assert_eq!(battery(Model::DualSense, &r), Some((70, false)));
        r[53] = 0x13; // charging, 30 %
        assert_eq!(battery(Model::DualSense, &r), Some((30, true)));
        r[53] = 0x20; // full
        assert_eq!(battery(Model::DualSense, &r), Some((100, false)));
        let mut d = [0u8; 64];
        d[0] = 0x01;
        d[30] = 0x05; // DualShock 4 on battery, 50 %
        assert_eq!(battery(Model::DualShock4, &d), Some((50, false)));
        d[30] = 0x1b; // cable, full
        assert_eq!(battery(Model::DualShock4, &d), Some((100, false)));
        // Short Bluetooth report: no battery.
        assert_eq!(battery(Model::DualSense, &r[..10]), None);
    }
}
