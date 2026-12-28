//! Raw controller readings for the controller test: sticks and triggers as the
//! pad sends them, with no dead zone. (The webview's Gamepad API may hide a
//! small drift.) Xbox pads come from XInput (16 bits a stick axis), PS4 / PS5
//! pads from their own reports (8 bits).

use std::collections::BTreeMap;
use std::sync::Mutex;

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RawPad {
    pub id: String,
    pub kind: &'static str,
    /// Left x, y, right x, y: -1..1, up is negative.
    pub sticks: [f32; 4],
    /// Left, right: 0..1.
    pub triggers: [f32; 2],
    pub buttons: Vec<&'static str>,
}

static PLAYSTATION: Mutex<BTreeMap<String, RawPad>> = Mutex::new(BTreeMap::new());

pub fn playstation(pad: RawPad) {
    PLAYSTATION.lock().unwrap().insert(pad.id.clone(), pad);
}
pub fn gone(id: &str) {
    PLAYSTATION.lock().unwrap().remove(id);
}

/// Every connected pad as it is now.
pub fn current() -> Vec<RawPad> {
    let mut all = crate::guide::raw();
    all.extend(PLAYSTATION.lock().unwrap().values().cloned());
    all
}

/// One 16-bit axis; both ends reach exactly 1.
pub fn axis16(v: i16) -> f32 {
    (v as f32 / 32767.0).max(-1.0)
}
/// One 8-bit axis (0..255); its middle lies between 127 and 128.
pub fn axis8(v: u8) -> f32 {
    (v as f32 - 127.5) / 127.5
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn axes_keep_small_offsets() {
        assert_eq!((axis16(i16::MIN), axis16(i16::MAX), axis16(0)), (-1.0, 1.0, 0.0));
        assert!((axis16(1638) - 0.05).abs() < 0.0001, "5 % stays 5 %");
        assert_eq!((axis8(0), axis8(255)), (-1.0, 1.0));
        assert!(axis8(127).abs() < 0.004 && axis8(128).abs() < 0.004);
    }

    /// The pads connected now, read for two seconds.
    #[test]
    #[ignore]
    fn live_raw() {
        for _ in 0..4 {
            crate::guide::look();
            println!("{:?}", crate::guide::raw());
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
    }
}
