//! Mute the running game while ZERORAF is in front ("browse ZERORAF"), so the
//! two never play over each other. Only the game's own audio sessions in the
//! Windows mixer are touched (by process id, from the tracker), and they are
//! unmuted again when the player goes back, when the game ends and when
//! ZERORAF closes.

use std::collections::HashSet;
use std::sync::mpsc::{channel, Sender};
use std::sync::Mutex;

/// One worker applies the requests in order (mute then unmute never swap).
static WORKER: Mutex<Option<Sender<(HashSet<u32>, bool)>>> = Mutex::new(None);

fn send(targets: HashSet<u32>, mute: bool) {
    let mut w = WORKER.lock().unwrap();
    let tx = w.get_or_insert_with(|| {
        let (tx, rx) = channel::<(HashSet<u32>, bool)>();
        std::thread::spawn(move || {
            for (targets, mute) in rx {
                if let Err(e) = apply(&targets, mute) {
                    log::warn!("game audio {}: {e}", if mute { "mute" } else { "unmute" });
                }
            }
        });
        tx
    });
    let _ = tx.send((targets, mute));
}

/// Process ids whose sessions ZERORAF muted (to undo exactly those).
static MUTED: Mutex<Option<HashSet<u32>>> = Mutex::new(None);

/// Mute (or unmute) every audio session that belongs to one of `pids`.
pub fn set_muted(pids: HashSet<u32>, mute: bool) {
    let targets: HashSet<u32> = if mute {
        pids
    } else {
        // Unmute what we muted, plus the game's current processes.
        let mut all = MUTED.lock().unwrap().take().unwrap_or_default();
        all.extend(pids);
        all
    };
    if targets.is_empty() {
        return;
    }
    if mute {
        MUTED.lock().unwrap().get_or_insert_with(HashSet::new).extend(targets.iter().copied());
    }
    send(targets, mute);
}

/// Undo every mute ZERORAF made (game exit, app exit).
pub fn restore() {
    set_muted(HashSet::new(), false);
}

#[cfg(windows)]
fn apply(pids: &HashSet<u32>, mute: bool) -> windows::core::Result<()> {
    use windows::core::Interface;
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::*;
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let devices = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        for i in 0..devices.GetCount()? {
            let Ok(dev) = devices.Item(i) else { continue };
            let Ok(mgr) = dev.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
            let Ok(sessions) = mgr.GetSessionEnumerator() else { continue };
            for j in 0..sessions.GetCount().unwrap_or(0) {
                let Ok(ctl) = sessions.GetSession(j) else { continue };
                let Ok(ctl2) = ctl.cast::<IAudioSessionControl2>() else { continue };
                let Ok(pid) = ctl2.GetProcessId() else { continue };
                if pids.contains(&pid) {
                    if let Ok(vol) = ctl.cast::<ISimpleAudioVolume>() {
                        let _ = vol.SetMute(mute, std::ptr::null());
                    }
                }
            }
        }
        CoUninitialize();
    }
    Ok(())
}

#[cfg(not(windows))]
fn apply(_: &HashSet<u32>, _: bool) -> Result<(), String> {
    Ok(())
}
