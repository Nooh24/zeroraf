//! Discord "Playing" status (Rich Presence) over Discord's local IPC pipe.
//!
//! While a game runs, Discord shows the game's name, its platform and the time
//! played, under the Discord application whose ID is set in the settings.
//! Nothing is sent anywhere else: the pipe talks only to the Discord app on
//! this PC, and if Discord isn't running nothing happens.

use serde_json::json;
use std::io::{Read, Write};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, OnceLock};

enum Msg {
    Play { app_id: String, title: String, platform: String, start: i64 },
    Clear,
}

static TX: OnceLock<Mutex<Sender<Msg>>> = OnceLock::new();

fn sender() -> &'static Mutex<Sender<Msg>> {
    TX.get_or_init(|| {
        let (tx, rx) = channel::<Msg>();
        std::thread::spawn(move || {
            let mut pipe: Option<std::fs::File> = None;
            for msg in rx {
                match msg {
                    Msg::Play { app_id, title, platform, start } => {
                        pipe = None; // a new session starts clean
                        match connect(&app_id) {
                            Ok(mut p) => {
                                if let Err(e) = set_activity(&mut p, &title, &platform, start) {
                                    log::info!("discord: {e}");
                                } else {
                                    pipe = Some(p);
                                }
                            }
                            Err(e) => log::info!("discord not available: {e}"),
                        }
                    }
                    // Closing the connection removes the status.
                    Msg::Clear => pipe = None,
                }
            }
            drop(pipe);
        });
        Mutex::new(tx)
    })
}

pub fn playing(app_id: &str, title: &str, platform: &str) {
    let app_id = app_id.trim();
    if app_id.is_empty() || !app_id.chars().all(|c| c.is_ascii_digit()) {
        return;
    }
    let _ = sender().lock().unwrap().send(Msg::Play {
        app_id: app_id.to_string(),
        title: title.to_string(),
        platform: platform.to_string(),
        start: crate::models::now(),
    });
}

/// Readable platform name for the status line.
pub fn platform_label(code: &str) -> String {
    match code {
        "pc" => "PC",
        "ps1" => "PlayStation",
        "ps2" => "PlayStation 2",
        "ps3" => "PlayStation 3",
        "ps4" => "PlayStation 4",
        "ps5" => "PlayStation 5",
        "psp" => "PSP",
        "vita" => "PS Vita",
        "xboxog" => "Xbox",
        "x360" => "Xbox 360",
        "xone" => "Xbox One",
        "xseries" => "Xbox Series",
        "switch" => "Nintendo Switch",
        "switch2" => "Nintendo Switch 2",
        "wiiu" => "Wii U",
        "wii" => "Wii",
        "gamecube" => "GameCube",
        "n64" => "Nintendo 64",
        "snes" => "Super Nintendo",
        "nes" => "NES",
        "3ds" => "Nintendo 3DS",
        "nds" => "Nintendo DS",
        "gba" => "Game Boy Advance",
        "gb" | "gbc" => "Game Boy",
        "genesis" => "Mega Drive",
        "saturn" => "Saturn",
        "dreamcast" => "Dreamcast",
        other => return other.to_uppercase(),
    }
    .to_string()
}

pub fn clear() {
    if TX.get().is_some() {
        let _ = sender().lock().unwrap().send(Msg::Clear);
    }
}

fn frame(op: u32, body: &serde_json::Value) -> Vec<u8> {
    let data = body.to_string().into_bytes();
    let mut out = Vec::with_capacity(8 + data.len());
    out.extend_from_slice(&op.to_le_bytes());
    out.extend_from_slice(&(data.len() as u32).to_le_bytes());
    out.extend_from_slice(&data);
    out
}

fn read_frame(p: &mut std::fs::File) -> Result<(u32, serde_json::Value), String> {
    let mut head = [0u8; 8];
    p.read_exact(&mut head).map_err(|e| e.to_string())?;
    let op = u32::from_le_bytes([head[0], head[1], head[2], head[3]]);
    let len = u32::from_le_bytes([head[4], head[5], head[6], head[7]]) as usize;
    if len > 1 << 20 {
        return Err("reply too large".into());
    }
    let mut body = vec![0u8; len];
    p.read_exact(&mut body).map_err(|e| e.to_string())?;
    Ok((op, serde_json::from_slice(&body).unwrap_or(serde_json::Value::Null)))
}

fn connect(app_id: &str) -> Result<std::fs::File, String> {
    let mut last = String::from("no pipe");
    for i in 0..10 {
        let path = format!(r"\\.\pipe\discord-ipc-{i}");
        match std::fs::OpenOptions::new().read(true).write(true).open(&path) {
            Ok(mut p) => {
                p.write_all(&frame(0, &json!({ "v": 1, "client_id": app_id }))).map_err(|e| e.to_string())?;
                let (op, reply) = read_frame(&mut p)?;
                if op == 2 {
                    return Err(format!("discord refused: {reply}"));
                }
                return Ok(p);
            }
            Err(e) => last = e.to_string(),
        }
    }
    Err(last)
}

fn set_activity(p: &mut std::fs::File, title: &str, platform: &str, start: i64) -> Result<(), String> {
    let body = json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": std::process::id(),
            "activity": {
                "details": title,
                "state": format!("{platform} · ARCADE N&H"),
                "timestamps": { "start": start },
                "assets": { "large_image": "zeroraf", "large_text": "ARCADE N&H" }
            }
        },
        "nonce": format!("{start}")
    });
    p.write_all(&frame(1, &body)).map_err(|e| e.to_string())?;
    let (_, reply) = read_frame(p)?;
    if reply.get("evt").and_then(|v| v.as_str()) == Some("ERROR") {
        return Err(format!("discord: {reply}"));
    }
    Ok(())
}
