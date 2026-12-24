//! Emulator profiles and ROM scanning.
//!
//! A profile = emulator exe + command template + ROM folders + extensions.
//! Template variables: {emu} {rom} {core} {core_path} {emu_dir} {rom_dir} {rom_name}

use super::util;
use crate::models::{EmulatorProfile, Game, ScannedGame};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

/// Ready-made profiles. The user only needs to point at the exe and ROM folders.
pub fn presets() -> Vec<EmulatorProfile> {
    let p = |preset: &str, name: &str, args: &str, ext: &[&str], platform: &str| EmulatorProfile {
        id: 0,
        name: name.into(),
        preset: preset.into(),
        exe_path: String::new(),
        args_template: args.into(),
        rom_dirs: vec![],
        extensions: ext.iter().map(|s| s.to_string()).collect(),
        platform: platform.into(),
        default_core: String::new(),
        enabled: true,
    };
    vec![
        p("pcsx2", "PCSX2 (PS2)", r#""{emu}" -fullscreen -nogui "{rom}""#, &["iso", "chd", "cso", "zso", "gz", "bin", "elf"], "ps2"),
        p("rpcs3", "RPCS3 (PS3)", r#""{emu}" --no-gui "{rom}""#, &["bin", "iso", "pkg"], "ps3"),
        p("dolphin", "Dolphin (GameCube / Wii)", r#""{emu}" -b -e "{rom}""#, &["iso", "gcm", "rvz", "wbfs", "ciso", "gcz", "wia", "wad", "dol", "elf"], "gamecube"),
        p("duckstation", "DuckStation (PS1)", r#""{emu}" -fullscreen -batch "{rom}""#, &["cue", "chd", "pbp", "m3u", "iso", "ecm", "mds", "img"], "ps1"),
        p("ppsspp", "PPSSPP (PSP)", r#""{emu}" --fullscreen "{rom}""#, &["iso", "cso", "pbp", "chd", "elf"], "psp"),
        p("ryujinx", "Ryujinx-style (Switch)", r#""{emu}" --fullscreen "{rom}""#, &["nsp", "xci", "nca", "nro", "nso"], "switch"),
        p("cemu", "Cemu (Wii U)", r#""{emu}" -f -g "{rom}""#, &["wua", "wud", "wux", "rpx"], "wiiu"),
        p("xenia", "Xenia (Xbox 360)", r#""{emu}" --fullscreen=true "{rom}""#, &["iso", "xex", "zar"], "x360"),
        p("xemu", "xemu (Xbox)", r#""{emu}" -full-screen -dvd_path "{rom}""#, &["iso", "xiso"], "xboxog"),
        p("shadps4", "shadPS4 (PS4)", r#""{emu}" -f true -g "{rom}""#, &["bin"], "ps4"),
        p("vita3k", "Vita3K (PS Vita)", r#""{emu}" -F -r "{rom}""#, &["vpk", "zip"], "vita"),
        p(
            "retroarch",
            "RetroArch",
            r#""{emu}" -L "{core_path}" -f "{rom}""#,
            &["nes", "fds", "sfc", "smc", "gb", "gbc", "gba", "n64", "z64", "v64", "md", "gen", "smd", "sms", "gg", "pce", "nds", "a26", "zip", "7z"],
            "retro",
        ),
    ]
}

/// RetroArch: core chosen from the ROM's extension when none is set.
pub fn default_core_for(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "nes" | "fds" => "mesen",
        "sfc" | "smc" => "snes9x",
        "gb" | "gbc" => "gambatte",
        "gba" => "mgba",
        "n64" | "z64" | "v64" => "mupen64plus_next",
        "md" | "gen" | "smd" | "sms" | "gg" => "genesis_plus_gx",
        "pce" => "mednafen_pce_fast",
        "nds" => "melonds",
        "a26" => "stella",
        "cue" | "chd" | "pbp" => "swanstation",
        _ => return None,
    })
}

/// Platform key for a RetroArch ROM (so the case band shows the real system).
fn retro_platform(ext: &str) -> &'static str {
    match ext {
        "nes" | "fds" => "nes",
        "sfc" | "smc" => "snes",
        "gb" | "gbc" => "gb",
        "gba" => "gba",
        "n64" | "z64" | "v64" => "n64",
        "md" | "gen" | "smd" => "genesis",
        "nds" => "nds",
        _ => "retro",
    }
}

/// List installed RetroArch cores (cores\<name>_libretro.dll next to the exe).
pub fn retroarch_cores(emu: &EmulatorProfile) -> Vec<String> {
    let dir = Path::new(&emu.exe_path).parent().map(|p| p.join("cores")).unwrap_or_default();
    let mut v: Vec<String> = std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .filter_map(|e| {
                    let n = e.file_name().to_string_lossy().to_string();
                    n.strip_suffix("_libretro.dll").map(String::from)
                })
                .collect()
        })
        .unwrap_or_default();
    v.sort();
    v
}

/// Serial of a PlayStation 1 / 2 disc image, read from SYSTEM.CNF on the
/// disc ("BOOT2 = cdrom0:\\SLUS_219.38;1" -> "SLUS-21938"). Works on plain
/// .iso images (2048-byte sectors) and raw .bin / .img images (2352-byte
/// sectors); compressed images (.chd, .cso) are skipped.
pub fn read_disc_serial(path: &Path) -> Option<String> {
    use std::io::{Read, Seek, SeekFrom};
    let mut f = std::fs::File::open(path).ok()?;
    // (sector size, offset of the user data inside a sector)
    let layouts = [(2048u64, 0u64), (2352, 24), (2352, 16)];
    let read = |f: &mut std::fs::File, sec: u64, size: u64, off: u64, len: usize| -> Option<Vec<u8>> {
        let mut out = Vec::with_capacity(len);
        let mut s = sec;
        while out.len() < len {
            f.seek(SeekFrom::Start(s * size + off)).ok()?;
            let mut buf = vec![0u8; 2048];
            f.read_exact(&mut buf).ok()?;
            out.extend_from_slice(&buf);
            s += 1;
        }
        out.truncate(len);
        Some(out)
    };
    for (size, off) in layouts {
        let Some(pvd) = read(&mut f, 16, size, off, 2048) else { continue };
        if &pvd[1..6] != b"CD001" {
            continue;
        }
        let root = &pvd[156..190];
        let lba = u32::from_le_bytes(root[2..6].try_into().ok()?) as u64;
        let len = (u32::from_le_bytes(root[10..14].try_into().ok()?) as usize).min(64 * 2048);
        let dir = read(&mut f, lba, size, off, len)?;
        let mut i = 0;
        while i < dir.len() {
            let rec = dir[i] as usize;
            if rec == 0 {
                // Records never cross a sector: skip to the next one.
                i = (i / 2048 + 1) * 2048;
                continue;
            }
            if i + 33 > dir.len() || i + rec > dir.len() {
                break;
            }
            let nlen = dir[i + 32] as usize;
            let name = String::from_utf8_lossy(&dir[i + 33..(i + 33 + nlen).min(dir.len())]).to_ascii_uppercase();
            if name.starts_with("SYSTEM.CNF") {
                let flba = u32::from_le_bytes(dir[i + 2..i + 6].try_into().ok()?) as u64;
                let flen = (u32::from_le_bytes(dir[i + 10..i + 14].try_into().ok()?) as usize).min(4096);
                let cnf = read(&mut f, flba, size, off, flen)?;
                return serial_from_cnf(&String::from_utf8_lossy(&cnf));
            }
            i += rec;
        }
        return None;
    }
    None
}

/// "BOOT2 = cdrom0:\SLUS_219.38;1" (or BOOT for PS1) -> "SLUS-21938".
pub fn serial_from_cnf(cnf: &str) -> Option<String> {
    let re = regex::Regex::new(r"(?i)BOOT2?\s*=\s*cdrom0?:\\?([A-Z]{4})[_-](\d{3})\.?(\d{2})").ok()?;
    let c = re.captures(cnf)?;
    Some(format!("{}-{}{}", c[1].to_ascii_uppercase(), &c[2], &c[3]))
}

/// Extract region / serial from No-Intro / Redump style names:
/// "Game Name (USA) [SLUS-20312]" -> ("USA", "SLUS-20312")
fn region_serial(name: &str) -> (String, String) {
    let regions = [
        ("usa", "USA"), ("us", "USA"), ("ntsc-u", "USA"), ("europe", "Europe"), ("eur", "Europe"), ("pal", "Europe"),
        ("japan", "Japan"), ("jpn", "Japan"), ("ntsc-j", "Japan"), ("world", "World"), ("korea", "Korea"),
        ("asia", "Asia"), ("germany", "Germany"), ("france", "France"), ("spain", "Spain"), ("italy", "Italy"),
    ];
    let lower = name.to_ascii_lowercase();
    let mut region = String::new();
    for cap in regex::Regex::new(r"\(([^)]*)\)").unwrap().captures_iter(&lower) {
        for part in cap[1].split(',') {
            if let Some((_, r)) = regions.iter().find(|(k, _)| *k == part.trim()) {
                region = r.to_string();
                break;
            }
        }
        if !region.is_empty() {
            break;
        }
    }
    let serial = regex::Regex::new(r"(?i)\b([A-Z]{4})[-_ ]?(\d{3})\.?(\d{2})\b")
        .unwrap()
        .captures(name)
        .map(|c| format!("{}-{}{}", c[1].to_ascii_uppercase(), &c[2], &c[3]))
        .unwrap_or_default();
    (region, serial)
}

/// Minimal PARAM.SFO reader for PS3 games: returns (TITLE, TITLE_ID).
fn read_param_sfo(path: &Path) -> Option<(String, String)> {
    let d = std::fs::read(path).ok()?;
    if d.len() < 20 || &d[0..4] != b"\0PSF" {
        return None;
    }
    fn u32le(d: &[u8], o: usize) -> Option<usize> {
        Some(u32::from_le_bytes(d.get(o..o + 4)?.try_into().ok()?) as usize)
    }
    fn u16le(d: &[u8], o: usize) -> Option<usize> {
        Some(u16::from_le_bytes(d.get(o..o + 2)?.try_into().ok()?) as usize)
    }
    let key_table = u32le(&d, 8)?;
    let data_table = u32le(&d, 12)?;
    let count = u32le(&d, 16)?;
    let (mut title, mut id) = (String::new(), String::new());
    for i in 0..count.min(64) {
        let e = 20 + i * 16;
        let key_off = u16le(&d, e)?;
        let len = u32le(&d, e + 4)?;
        let data_off = u32le(&d, e + 12)?;
        let key_start = key_table + key_off;
        let key_end = d.get(key_start..)?.iter().position(|&b| b == 0)? + key_start;
        let key = std::str::from_utf8(&d[key_start..key_end]).ok()?;
        let val = d.get(data_table + data_off..data_table + data_off + len)?;
        let val = String::from_utf8_lossy(val).trim_end_matches('\0').trim().to_string();
        match key {
            "TITLE" => title = val,
            "TITLE_ID" => id = val,
            _ => {}
        }
    }
    (!title.is_empty()).then_some((title, id))
}

/// Scan every ROM folder of one profile.
pub fn scan_profile(emu: &EmulatorProfile) -> Vec<ScannedGame> {
    let exts: HashSet<String> = emu.extensions.iter().map(|e| e.trim_start_matches('.').to_ascii_lowercase()).collect();
    let source = format!("emu:{}", emu.id);
    let mut out = vec![];
    let mut seen = HashSet::new();
    for dir in &emu.rom_dirs {
        let root = PathBuf::from(dir);
        // Files referenced by a .cue / .m3u are skipped so multi-file games appear once.
        let mut referenced: HashSet<PathBuf> = HashSet::new();
        let files: Vec<PathBuf> = WalkDir::new(&root)
            .max_depth(6)
            .into_iter()
            .flatten()
            .filter(|e| e.file_type().is_file())
            .map(|e| e.into_path())
            .collect();
        for f in &files {
            let ext = f.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            if ext == "cue" || ext == "m3u" {
                if let Ok(text) = std::fs::read_to_string(f) {
                    let base = f.parent().unwrap_or(Path::new(""));
                    for line in text.lines() {
                        let l = line.trim();
                        let name = if ext == "cue" {
                            l.strip_prefix("FILE ").and_then(|r| r.split('"').nth(1))
                        } else if !l.starts_with('#') && !l.is_empty() {
                            Some(l)
                        } else {
                            None
                        };
                        if let Some(n) = name {
                            referenced.insert(base.join(n));
                        }
                    }
                }
            }
        }
        for f in files {
            let ext = f.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            if !exts.contains(&ext) || referenced.contains(&f) {
                continue;
            }
            let file_name = f.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
            let mut g;
            if emu.preset == "rpcs3" && ext == "bin" {
                // PS3 games: only EBOOT.BIN inside PS3_GAME\USRDIR (or USRDIR for HDD games).
                if !file_name.eq_ignore_ascii_case("EBOOT.BIN") {
                    continue;
                }
                let usrdir = f.parent().unwrap_or(Path::new(""));
                let game_dir = usrdir.parent().unwrap_or(usrdir);
                let (title, serial) = read_param_sfo(&game_dir.join("PARAM.SFO")).unwrap_or_else(|| {
                    let folder = game_dir.parent().unwrap_or(game_dir);
                    (util::clean_title(&folder.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default()), String::new())
                });
                g = ScannedGame::new(&source, f.to_string_lossy(), title);
                g.serial = serial;
            } else if emu.preset == "shadps4" && ext == "bin" {
                // PS4 games: a CUSAxxxxx folder with eboot.bin and sce_sys\param.sfo.
                if !file_name.eq_ignore_ascii_case("eboot.bin") {
                    continue;
                }
                let game_dir = f.parent().unwrap_or(Path::new(""));
                let (title, serial) = read_param_sfo(&game_dir.join("sce_sys").join("param.sfo")).unwrap_or_else(|| {
                    (util::clean_title(&game_dir.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default()), String::new())
                });
                g = ScannedGame::new(&source, f.to_string_lossy(), title);
                g.serial = serial;
            } else {
                let stem = f.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
                let (region, serial) = region_serial(&stem);
                let title = util::clean_title(&stem);
                g = ScannedGame::new(&source, f.to_string_lossy(), if title.is_empty() { stem } else { title });
                g.region = region;
                g.serial = serial;
            }
            if !seen.insert(g.source_id.clone()) {
                continue;
            }
            g.platform = if emu.preset == "retroarch" { retro_platform(&ext).to_string() } else { emu.platform.clone() };
            if g.serial.is_empty() && matches!(g.platform.as_str(), "ps1" | "ps2") {
                if let Some(s) = read_disc_serial(&f) {
                    g.serial = s;
                }
            }
            if g.serial.is_empty() {
                g.serial = crate::wraps::read_rom_id(&f, &g.platform).unwrap_or_default();
            }
            g.launch_type = "emulator".into();
            g.rom_path = f.to_string_lossy().to_string();
            g.emulator_id = Some(emu.id);
            g.install_size = std::fs::metadata(&f).map(|m| m.len() as i64).unwrap_or(0);
            g.badges.push("محاكي".into());
            out.push(g);
        }
    }
    out
}

/// Build the command line for an emulated game from its profile's template.
pub fn build_command(emu: &EmulatorProfile, game: &Game) -> Result<String, String> {
    if emu.exe_path.is_empty() || !Path::new(&emu.exe_path).is_file() {
        return Err(format!("ملف المحاكي غير موجود: {}", emu.exe_path));
    }
    let rom = Path::new(&game.rom_path);
    let ext = rom.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let emu_dir = Path::new(&emu.exe_path).parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
    let core = if !game.core.is_empty() {
        game.core.clone()
    } else if !emu.default_core.is_empty() {
        emu.default_core.clone()
    } else {
        default_core_for(&ext).unwrap_or("").to_string()
    };
    let core_path = Path::new(&emu_dir).join("cores").join(format!("{core}_libretro.dll"));
    if emu.args_template.contains("{core_path}") && !core_path.is_file() {
        return Err(format!("الـ Core غير مثبت: {core}"));
    }
    let mut cmd = emu
        .args_template
        .replace("{emu}", &emu.exe_path)
        .replace("{rom}", &game.rom_path)
        .replace("{core_path}", &core_path.to_string_lossy())
        .replace("{core}", &core)
        .replace("{emu_dir}", &emu_dir)
        .replace("{rom_dir}", &rom.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default())
        .replace("{rom_name}", &rom.file_stem().map(|p| p.to_string_lossy().to_string()).unwrap_or_default());
    if !game.args.trim().is_empty() {
        cmd.push(' ');
        cmd.push_str(game.args.trim());
    }
    Ok(cmd)
}
