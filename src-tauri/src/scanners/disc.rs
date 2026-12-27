//! What a PlayStation 1 / 2 disc image says about itself: its console and its
//! serial, from SYSTEM.CNF on the disc ("BOOT2 = cdrom0:\SLUS_219.38;1").
//! Reads .iso (2048-byte sectors), raw .bin / .img (2352) and .chd images.

use crate::paths;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;
use std::sync::Mutex;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Disc {
    /// "ps1" or "ps2".
    pub platform: String,
    /// "SLUS-21938"
    pub serial: String,
}

/// An image as plain bytes, whatever it is packed in.
trait Image {
    fn at(&mut self, off: u64, buf: &mut [u8]) -> Option<()>;
}

impl Image for File {
    fn at(&mut self, off: u64, buf: &mut [u8]) -> Option<()> {
        self.seek(SeekFrom::Start(off)).ok()?;
        self.read_exact(buf).ok()
    }
}

struct Chd {
    chd: chd::Chd<BufReader<File>>,
    /// The unpacked hunk kept, and its number.
    hunk: Vec<u8>,
    now: Option<u32>,
    packed: Vec<u8>,
}

impl Chd {
    fn open(f: File) -> Option<Chd> {
        let chd = chd::Chd::open(BufReader::new(f), None).ok()?;
        let hunk = chd.get_hunksized_buffer();
        (!hunk.is_empty()).then_some(Chd { chd, hunk, now: None, packed: vec![] })
    }
}

impl Image for Chd {
    fn at(&mut self, off: u64, buf: &mut [u8]) -> Option<()> {
        let size = self.hunk.len() as u64;
        let mut done = 0;
        while done < buf.len() {
            let pos = off + done as u64;
            let n = u32::try_from(pos / size).ok()?;
            if self.now != Some(n) {
                self.now = None;
                self.chd.hunk(n).ok()?.read_hunk_in(&mut self.packed, &mut self.hunk).ok()?;
                self.now = Some(n);
            }
            let from = (pos % size) as usize;
            let len = (buf.len() - done).min(self.hunk.len() - from);
            buf[done..done + len].copy_from_slice(&self.hunk[from..from + len]);
            done += len;
        }
        Some(())
    }
}

/// Read a disc image. None when it is not a PlayStation 1 / 2 disc.
pub fn read(path: &Path) -> Option<Disc> {
    let f = File::open(path).ok()?;
    if path.extension()?.eq_ignore_ascii_case("chd") {
        // (sector size, offset of the user data inside a sector): DVDs, then
        // CDs, whose sectors are kept with 96 more bytes each.
        // A damaged file must not take the whole scan down.
        return catch_unwind(AssertUnwindSafe(|| look(&mut Chd::open(f)?, &[(2048, 0), (2448, 24), (2448, 16), (2448, 0), (2448, 8)]))).ok()?;
    }
    look(&mut { f }, &[(2048, 0), (2352, 24), (2352, 16)])
}

fn sectors(img: &mut dyn Image, first: u64, (size, off): (u64, u64), len: usize) -> Option<Vec<u8>> {
    let mut out = vec![0u8; len.div_ceil(2048) * 2048];
    for (i, s) in out.chunks_mut(2048).enumerate() {
        img.at((first + i as u64) * size + off, s)?;
    }
    out.truncate(len);
    Some(out)
}

fn look(img: &mut dyn Image, layouts: &[(u64, u64)]) -> Option<Disc> {
    let u32le = |b: &[u8], at: usize| Some(u32::from_le_bytes(b.get(at..at + 4)?.try_into().ok()?));
    for &layout in layouts {
        let Some(pvd) = sectors(img, 16, layout, 2048) else { continue };
        if &pvd[1..6] != b"CD001" {
            continue;
        }
        let root = &pvd[156..190];
        let len = (u32le(root, 10)? as usize).min(64 * 2048);
        let dir = sectors(img, u32le(root, 2)? as u64, layout, len)?;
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
            let end = (i + 33 + dir[i + 32] as usize).min(dir.len());
            if String::from_utf8_lossy(&dir[i + 33..end]).to_ascii_uppercase().starts_with("SYSTEM.CNF") {
                let len = (u32le(&dir, i + 10)? as usize).min(4096);
                let cnf = sectors(img, u32le(&dir, i + 2)? as u64, layout, len)?;
                return from_cnf(&String::from_utf8_lossy(&cnf));
            }
            i += rec;
        }
        return None;
    }
    None
}

/// "BOOT2 = cdrom0:\SLUS_219.38;1" is a PS2 disc, "BOOT = cdrom:\..." a PS1 one.
pub fn from_cnf(cnf: &str) -> Option<Disc> {
    let re = regex::Regex::new(r"(?i)BOOT(2?)\s*=\s*cdrom0?:\\?([A-Z]{4})[_-](\d{3})\.?(\d{2})").ok()?;
    let c = re.captures(cnf)?;
    Some(Disc { platform: if c[1].is_empty() { "ps1" } else { "ps2" }.into(), serial: format!("{}-{}{}", c[2].to_ascii_uppercase(), &c[3], &c[4]) })
}

/// Size, time changed, and what the image said.
type Known = HashMap<String, (u64, u64, Option<Disc>)>;

/// `read`, remembered between starts: opening a big library's images one by
/// one takes a while on a hard disk.
pub fn read_kept(path: &Path) -> Option<Disc> {
    static KNOWN: Mutex<Option<Known>> = Mutex::new(None);
    if cfg!(test) {
        return read(path);
    }
    let file = paths::data_dir().join("cache").join("discs.json");
    let m = std::fs::metadata(path).ok()?;
    let changed = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
    let key = path.to_string_lossy().to_string();
    let load = || std::fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    if let Some((s, t, d)) = KNOWN.lock().unwrap().get_or_insert_with(load).get(&key) {
        if (*s, *t) == (m.len(), changed) {
            return d.clone();
        }
    }
    // One that can't be opened now (still being copied) is read next time.
    File::open(path).ok()?;
    let disc = read(path);
    let mut k = KNOWN.lock().unwrap();
    let known = k.get_or_insert_with(load);
    known.insert(key, (m.len(), changed, disc.clone()));
    if let Ok(s) = serde_json::to_string(known) {
        let _ = std::fs::create_dir_all(file.parent().unwrap_or(Path::new("")));
        let _ = std::fs::write(&file, s);
    }
    disc
}
