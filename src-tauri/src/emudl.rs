//! The emulators page: a list of well-known emulators, each downloaded from
//! its makers' own address, unpacked into a folder of ours, and set up as a
//! profile ready for a games folder. No games, BIOS files or firmware are
//! offered or fetched.

use crate::models::EmulatorProfile;
use crate::scanners::emulators;
use crate::{db, AppState};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

type R<T> = Result<T, String>;

enum Source {
    /// Newest release of a GitHub repository: the file whose name has all of
    /// `with`, none of `without`, and ends with `ext`.
    GitHub { repo: &'static str, with: &'static [&'static str], without: &'static [&'static str], ext: &'static str },
    Dolphin,
    RetroArch,
}

struct Entry {
    preset: &'static str,
    name: &'static str,
    console: &'static str,
    /// What the player must bring from their own console: "" | "bios" | "firmware".
    needs: &'static str,
    site: &'static str,
    exe: &'static [&'static str],
    source: Source,
}

const NO_ARM: &[&str] = &["arm64", "aarch64", "symbols", "dbg", "sse2", "installer", "linux", "macos", "ubuntu"];

fn catalog() -> Vec<Entry> {
    let gh = |repo, with, ext| Source::GitHub { repo, with, without: NO_ARM, ext };
    vec![
        Entry { preset: "duckstation", name: "DuckStation", console: "ps1", needs: "bios", site: "https://www.duckstation.org",
            exe: &["duckstation-qt-x64-ReleaseLTCG.exe"], source: gh("stenzek/duckstation", &["windows", "x64", "release"], ".zip") },
        Entry { preset: "pcsx2", name: "PCSX2", console: "ps2", needs: "bios", site: "https://pcsx2.net",
            exe: &["pcsx2-qt.exe"], source: gh("PCSX2/pcsx2", &["windows", "x64", "qt"], ".7z") },
        Entry { preset: "rpcs3", name: "RPCS3", console: "ps3", needs: "firmware", site: "https://rpcs3.net",
            exe: &["rpcs3.exe"], source: gh("RPCS3/rpcs3-binaries-win", &["win64"], ".7z") },
        Entry { preset: "shadps4", name: "shadPS4", console: "ps4", needs: "", site: "https://shadps4.net",
            exe: &["shadPS4.exe"], source: gh("shadps4-emu/shadPS4", &["win64", "sdl"], ".zip") },
        Entry { preset: "ppsspp", name: "PPSSPP", console: "psp", needs: "", site: "https://www.ppsspp.org",
            exe: &["PPSSPPWindows64.exe"], source: gh("hrydgard/ppsspp", &["windows", "x64"], ".zip") },
        Entry { preset: "vita3k", name: "Vita3K", console: "vita", needs: "firmware", site: "https://vita3k.org",
            exe: &["Vita3K.exe"], source: gh("Vita3K/Vita3K", &["windows-latest"], ".zip") },
        Entry { preset: "dolphin", name: "Dolphin", console: "gamecube", needs: "", site: "https://dolphin-emu.org",
            exe: &["Dolphin.exe"], source: Source::Dolphin },
        Entry { preset: "cemu", name: "Cemu", console: "wiiu", needs: "", site: "https://cemu.info",
            exe: &["Cemu.exe"], source: gh("cemu-project/Cemu", &["windows", "x64"], ".zip") },
        Entry { preset: "xemu", name: "xemu", console: "xboxog", needs: "bios", site: "https://xemu.app",
            exe: &["xemu.exe"], source: gh("xemu-project/xemu", &["xemu-win-x86_64-release"], ".zip") },
        Entry { preset: "xenia", name: "Xenia Canary", console: "x360", needs: "", site: "https://github.com/xenia-canary/xenia-canary-releases",
            exe: &["xenia_canary.exe"], source: gh("xenia-canary/xenia-canary-releases", &["xenia_canary", "windows"], ".zip") },
        Entry { preset: "retroarch", name: "RetroArch", console: "retro", needs: "", site: "https://www.retroarch.com",
            exe: &["retroarch.exe"], source: Source::RetroArch },
    ]
}

/// Which known emulator a program is, by its file name: (preset, name).
pub fn known_exe(exe: &str) -> Option<(&'static str, &'static str)> {
    let file = Path::new(exe).file_name()?.to_string_lossy().to_ascii_lowercase();
    catalog().into_iter().find(|e| file.starts_with(e.preset)).map(|e| (e.preset, e.name))
}

fn entry(preset: &str) -> R<Entry> {
    catalog().into_iter().find(|e| e.preset == preset).ok_or_else(|| "محاكي غير معروف".into())
}

/// One card of the page.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    preset: &'static str,
    name: &'static str,
    console: &'static str,
    needs: &'static str,
    site: &'static str,
    /// The user's profile for it, if any.
    profile: Option<EmulatorProfile>,
    /// Its program is there.
    ready: bool,
    /// Downloaded by us (can be updated and removed here).
    managed: bool,
    version: String,
    downloading: bool,
    /// The program chosen for it is another emulator ("RPCS3").
    wrong: &'static str,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    cards: Vec<Card>,
    dir: String,
    /// Windows' C++ runtime, which most emulators need, is missing.
    no_runtime: bool,
}

// ---------------------------------------------------------------------------
// Folders

/// Outside the data folder, so that backups stay small.
fn root(app: &AppHandle) -> PathBuf {
    let own = db::get_settings(&app.state::<AppState>().db.lock().unwrap()).emulators_dir;
    if !own.trim().is_empty() {
        return PathBuf::from(own.trim());
    }
    let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    base.join("GameShelf").join("Emulators")
}

/// Written into the folder of every emulator we unpack: its version.
const MARK: &str = ".arcade-nh";

/// The folder of ours an emulator's program sits in.
fn managed_dir(exe: &str, preset: &str) -> Option<PathBuf> {
    let dir = Path::new(exe).ancestors().skip(1).take(4).find(|d| d.join(MARK).is_file())?;
    (dir.file_name()?.to_str()? == preset).then(|| dir.to_path_buf())
}

fn is_ready(p: &EmulatorProfile) -> bool {
    !p.exe_path.is_empty() && Path::new(&p.exe_path).is_file()
}

/// The user's profile for an emulator: one that works, else any.
fn profile_of(all: &[EmulatorProfile], preset: &str) -> Option<EmulatorProfile> {
    let mut of = all.iter().filter(|p| p.preset == preset);
    of.clone().find(|p| is_ready(p)).or_else(|| of.next()).cloned()
}

/// The path of an archive entry, or None for one that would land elsewhere.
fn safe_path(name: &str) -> Option<PathBuf> {
    let name = name.replace('\\', "/");
    let mut out = PathBuf::new();
    for c in Path::new(&name).components() {
        match c {
            Component::Normal(s) if !s.to_string_lossy().contains(':') => out.push(s),
            Component::CurDir => {}
            _ => return None,
        }
    }
    (!out.as_os_str().is_empty()).then_some(out)
}

// ---------------------------------------------------------------------------
// Download

/// The makers' own servers (and GitHub's file servers); nothing else, also
/// when an address forwards to another.
fn allowed(url: &reqwest::Url) -> bool {
    let Some(h) = url.host_str() else { return false };
    url.scheme() == "https"
        && (matches!(h, "github.com" | "api.github.com" | "dolphin-emu.org" | "dl.dolphin-emu.org" | "buildbot.libretro.com")
            || h.ends_with(".githubusercontent.com"))
}

fn client() -> R<reqwest::blocking::Client> {
    reqwest::blocking::Client::builder()
        .user_agent(concat!("ARCADE-NH/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .timeout(None)
        .redirect(reqwest::redirect::Policy::custom(|a| {
            if a.previous().len() > 6 { a.error("too many redirects") } else if allowed(a.url()) { a.follow() } else { a.error("unexpected address") }
        }))
        .build()
        .map_err(|e| e.to_string())
}

fn get(c: &reqwest::blocking::Client, url: &str) -> R<reqwest::blocking::Response> {
    let u = reqwest::Url::parse(url).map_err(|e| e.to_string())?;
    if !allowed(&u) {
        return Err(format!("عنوان غير متوقع: {}", u.host_str().unwrap_or("")));
    }
    let r = c.get(u).send().map_err(|_| "تعذّر الاتصال. تأكد من الإنترنت وجرّب مرة ثانية".to_string())?;
    match r.status().as_u16() {
        200 => Ok(r),
        403 | 429 => Err("الموقع مشغول الحين، جرّب بعد شوي".into()),
        s => Err(format!("رد الموقع: {s}")),
    }
}

#[derive(Debug)]
struct Found {
    url: String,
    file: String,
    version: String,
    sha256: Option<String>,
}

/// The right file among a release's assets.
fn pick_asset(assets: &[serde_json::Value], with: &[&str], without: &[&str], ext: &str) -> Option<(String, String, Option<String>)> {
    let mut fit: Vec<_> = assets
        .iter()
        .filter_map(|a| {
            let name = a["name"].as_str()?;
            let l = name.to_ascii_lowercase();
            let ok = l.ends_with(ext) && with.iter().all(|w| l.contains(w)) && !without.iter().any(|w| l.contains(w));
            let sha = a["digest"].as_str().and_then(|d| d.strip_prefix("sha256:")).map(|d| d.to_ascii_lowercase());
            ok.then(|| (name.to_string(), a["browser_download_url"].as_str().unwrap_or("").to_string(), sha))
        })
        .collect();
    fit.sort_by_key(|f| f.0.len());
    fit.into_iter().next()
}

fn find(c: &reqwest::blocking::Client, e: &Entry) -> R<Found> {
    let json = |url: &str| -> R<serde_json::Value> { get(c, url)?.json().map_err(|e| e.to_string()) };
    let none = || "ما لقيت نسخة ويندوز في صفحة المحاكي الرسمية".to_string();
    match e.source {
        Source::GitHub { repo, with, without, ext } => {
            let r = json(&format!("https://api.github.com/repos/{repo}/releases/latest"))?;
            let (file, url, sha256) = pick_asset(r["assets"].as_array().ok_or_else(none)?, with, without, ext).ok_or_else(none)?;
            let tag = r["tag_name"].as_str().unwrap_or("").to_string();
            // Rolling releases keep one tag: their date tells them apart.
            let version = if tag.chars().filter(char::is_ascii_digit).count() < 2 || tag.starts_with("build-") {
                r["published_at"].as_str().unwrap_or("").chars().take(10).collect()
            } else {
                tag
            };
            Ok(Found { url, file, version, sha256 })
        }
        Source::Dolphin => {
            let r = json("https://dolphin-emu.org/update/latest/beta/")?;
            let url = r["artifacts"].as_array().and_then(|a| a.iter().find(|x| x["system"] == "Windows x64")).and_then(|x| x["url"].as_str()).ok_or_else(none)?;
            Ok(Found { file: url.rsplit('/').next().unwrap_or("").into(), url: url.into(), version: r["shortrev"].as_str().unwrap_or("").into(), sha256: None })
        }
        Source::RetroArch => {
            let r = json("https://api.github.com/repos/libretro/RetroArch/releases/latest")?;
            let v = r["tag_name"].as_str().unwrap_or("").trim_start_matches('v').to_string();
            if v.is_empty() || !v.chars().all(|c| c.is_ascii_digit() || c == '.') {
                return Err(none());
            }
            Ok(Found { url: format!("https://buildbot.libretro.com/stable/{v}/windows/x86_64/RetroArch.7z"), file: "RetroArch.7z".into(), version: v, sha256: None })
        }
    }
}

static CANCEL: AtomicBool = AtomicBool::new(false);
/// The emulator being downloaded (one at a time).
static BUSY: Mutex<Option<String>> = Mutex::new(None);

const CANCELLED: &str = "أُلغي التنزيل";
fn stop_if_cancelled() -> R<()> {
    if CANCEL.load(Ordering::Relaxed) { Err(CANCELLED.into()) } else { Ok(()) }
}

/// Free bytes for this user on the disk of `dir` (which may not exist yet).
#[cfg(windows)]
fn free_space(dir: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    let at = dir.ancestors().find(|d| d.is_dir())?;
    let w: Vec<u16> = at.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut free = 0u64;
    let ok = unsafe { windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(w.as_ptr(), &mut free, std::ptr::null_mut(), std::ptr::null_mut()) };
    (ok != 0).then_some(free)
}
#[cfg(not(windows))]
fn free_space(_dir: &Path) -> Option<u64> {
    None
}

/// Download to a file, checking its size and checksum. `step(0..1)`.
fn fetch(c: &reqwest::blocking::Client, f: &Found, to: &Path, step: &dyn Fn(f64)) -> R<()> {
    let mut r = get(c, &f.url)?;
    let total = r.content_length().unwrap_or(0);
    // The archive, what it unpacks to (four times is plenty), and some air.
    if let Some(free) = free_space(to) {
        let need = total * 5 + 300_000_000;
        if free < need {
            return Err(format!("المساحة ما تكفي: يحتاج حوالي {} ميقا فاضية، والموجود {} ميقا. غيّر مكان التنزيل أو فضّي مساحة", need / 1_000_000, free / 1_000_000));
        }
    }
    let mut out = fs::File::create(to).map_err(|e| e.to_string())?;
    let (mut hash, mut done, mut buf) = (Sha256::new(), 0u64, vec![0u8; 256 * 1024]);
    let mut told = 0.0;
    loop {
        stop_if_cancelled()?;
        let n = r.read(&mut buf).map_err(|_| "انقطع التنزيل. جرّب مرة ثانية".to_string())?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        hash.update(&buf[..n]);
        done += n as u64;
        let p = if total > 0 { done as f64 / total as f64 } else { 0.0 };
        if p - told > 0.005 {
            told = p;
            step(p);
        }
    }
    if total > 0 && done != total {
        return Err("انقطع التنزيل. جرّب مرة ثانية".into());
    }
    let sum: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if f.sha256.as_ref().is_some_and(|s| *s != sum) {
        return Err("الملف وصل ناقص أو متغيّر، فما ثبّته. جرّب مرة ثانية".into());
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Unpack

fn unpack(archive: &Path, dest: &Path, step: &dyn Fn(f64)) -> R<()> {
    fs::create_dir_all(dest).map_err(|e| e.to_string())?;
    let bad = |n: &str| format!("ملف غير متوقع في الحزمة: {n}");
    let write = |rel: &Path, r: &mut dyn Read| -> R<()> {
        let to = dest.join(rel);
        if let Some(d) = to.parent() {
            fs::create_dir_all(d).map_err(|e| e.to_string())?;
        }
        let mut f = fs::File::create(&to).map_err(|e| e.to_string())?;
        std::io::copy(r, &mut f).map_err(|e| e.to_string())?;
        Ok(())
    };
    if archive.extension().is_some_and(|x| x.eq_ignore_ascii_case("7z")) {
        let mut a = sevenz_rust2::ArchiveReader::open(archive, sevenz_rust2::Password::empty()).map_err(|e| e.to_string())?;
        let total = a.archive().files.iter().map(|f| f.size()).sum::<u64>().max(1);
        let mut done = 0u64;
        let mut failed: Option<String> = None;
        a.for_each_entries(|e, r| {
            let res = stop_if_cancelled().and_then(|_| {
                let rel = safe_path(e.name()).ok_or_else(|| bad(e.name()))?;
                if e.is_directory() { fs::create_dir_all(dest.join(rel)).map_err(|e| e.to_string()) } else { write(&rel, r) }
            });
            done += e.size();
            step(done as f64 / total as f64);
            match res {
                Ok(()) => Ok(true),
                Err(m) => {
                    failed = Some(m);
                    Ok(false)
                }
            }
        })
        .map_err(|e| failed.take().unwrap_or_else(|| e.to_string()))?;
        return failed.map_or(Ok(()), Err);
    }
    let mut z = zip::ZipArchive::new(fs::File::open(archive).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let n = z.len();
    for i in 0..n {
        stop_if_cancelled()?;
        let mut f = z.by_index(i).map_err(|e| e.to_string())?;
        let name = f.name().to_string();
        let rel = safe_path(&name).ok_or_else(|| bad(&name))?;
        if f.is_dir() {
            fs::create_dir_all(dest.join(rel)).map_err(|e| e.to_string())?;
        } else {
            write(&rel, &mut f)?;
        }
        step((i + 1) as f64 / n as f64);
    }
    Ok(())
}

/// The folder that really holds the files (many archives have one folder at the top).
fn top(dir: &Path) -> PathBuf {
    let items: Vec<_> = fs::read_dir(dir).map(|r| r.flatten().collect()).unwrap_or_default();
    match items.as_slice() {
        [one] if one.path().is_dir() => one.path(),
        _ => dir.to_path_buf(),
    }
}

/// Move the unpacked files over the emulator's folder. Nothing is ever removed
/// there (saves and settings often live beside the program), and settings
/// files the player already has are kept.
fn merge(from: &Path, to: &Path) -> R<()> {
    let files: Vec<_> = walkdir::WalkDir::new(from).into_iter().flatten().filter(|e| e.file_type().is_file()).map(|e| e.into_path()).collect();
    for f in files {
        let rel = f.strip_prefix(from).map_err(|e| e.to_string())?;
        let dest = to.join(rel);
        let settings = rel.components().count() == 1
            && rel.extension().and_then(|x| x.to_str()).is_some_and(|x| matches!(x.to_ascii_lowercase().as_str(), "cfg" | "ini" | "toml" | "yml" | "xml" | "json"));
        if settings && dest.exists() {
            continue;
        }
        if let Some(d) = dest.parent() {
            fs::create_dir_all(d).map_err(|e| e.to_string())?;
        }
        fs::rename(&f, &dest).map_err(|_| format!("ما قدرت أستبدل {}. إذا المحاكي مفتوح سكّره وجرّب مرة ثانية", rel.display()))?;
    }
    Ok(())
}

fn find_exe(dir: &Path, names: &[&str]) -> Option<PathBuf> {
    let all: Vec<_> = walkdir::WalkDir::new(dir).max_depth(3).into_iter().flatten().filter(|e| e.file_type().is_file()).collect();
    names.iter().find_map(|n| all.iter().find(|e| e.file_name().to_string_lossy().eq_ignore_ascii_case(n)).map(|e| e.path().to_path_buf()))
}

/// RetroArch comes without the consoles themselves ("cores"): the ones our
/// profile picks by itself are added, each from the same official server.
fn add_cores(c: &reqwest::blocking::Client, dir: &Path, tmp: &Path, step: &dyn Fn(f64)) -> R<()> {
    let exts = emulators::presets().into_iter().find(|p| p.preset == "retroarch").map(|p| p.extensions).unwrap_or_default();
    let mut seen = HashSet::new();
    let cores: Vec<_> = exts.iter().filter_map(|x| emulators::default_core_for(x)).filter(|c| seen.insert(*c)).collect();
    let to = dir.join("cores");
    fs::create_dir_all(&to).map_err(|e| e.to_string())?;
    let mut failed = vec![];
    for (i, core) in cores.iter().enumerate() {
        stop_if_cancelled()?;
        let f = Found { url: format!("https://buildbot.libretro.com/nightly/windows/x86_64/latest/{core}_libretro.dll.zip"), file: String::new(), version: String::new(), sha256: None };
        let zip = tmp.join(format!("{core}.zip"));
        if let Err(e) = fetch(c, &f, &zip, &|_| {}).and_then(|_| unpack(&zip, &to, &|_| {})) {
            log::warn!("RetroArch core {core}: {e}");
            failed.push(*core);
        }
        step((i + 1) as f64 / cores.len() as f64);
    }
    stop_if_cancelled()?;
    if failed.len() == cores.len() { Err("ما قدرت أنزّل أجهزة RetroArch. جرّب مرة ثانية".into()) } else { Ok(()) }
}

/// Download and unpack one emulator into `root/<preset>`: (program, version).
/// None when the newest version is already there.
fn install(e: &Entry, root: &Path, step: &dyn Fn(&str, f64)) -> R<Option<(PathBuf, String)>> {
    let c = client()?;
    step("find", 0.0);
    let found = find(&c, e)?;
    let dir = root.join(e.preset);
    if fs::read_to_string(dir.join(MARK)).is_ok_and(|v| v == found.version) && find_exe(&dir, e.exe).is_some() {
        return Ok(None);
    }
    // A folder of that name with someone else's files in it is not touched.
    if dir.exists() && !dir.join(MARK).is_file() && fs::read_dir(&dir).is_ok_and(|mut d| d.next().is_some()) {
        return Err(format!("المجلد {} فيه ملفات ثانية. غيّر مكان التنزيل", dir.display()));
    }
    let tmp = root.join(format!(".tmp-{}", e.preset));
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp).map_err(|e| format!("ما قدرت أكتب في مكان التنزيل: {e}"))?;
    let result = (|| {
        let ext = if found.file.to_ascii_lowercase().ends_with(".7z") { "7z" } else { "zip" };
        let archive = tmp.join(format!("package.{ext}"));
        fetch(&c, &found, &archive, &|p| step("download", p))?;
        let files = tmp.join("files");
        unpack(&archive, &files, &|p| step("unpack", p))?;
        let from = top(&files);
        if find_exe(&from, e.exe).is_none() {
            return Err("ما لقيت ملف تشغيل المحاكي داخل الحزمة".into());
        }
        if matches!(e.source, Source::RetroArch) {
            add_cores(&c, &from, &tmp, &|p| step("cores", p))?;
        }
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        // Marked first: a half-replaced folder is still ours to finish.
        if !dir.join(MARK).is_file() {
            fs::write(dir.join(MARK), "").map_err(|e| e.to_string())?;
        }
        merge(&from, &dir)?;
        fs::write(dir.join(MARK), &found.version).map_err(|e| e.to_string())?;
        let exe = find_exe(&dir, e.exe).ok_or("ما لقيت ملف تشغيل المحاكي")?;
        Ok(Some((exe, found.version.clone())))
    })();
    let _ = fs::remove_dir_all(&tmp);
    result
}

// ---------------------------------------------------------------------------
// The page's actions

pub fn page(app: &AppHandle) -> R<Page> {
    let all = db::list_emulators(&app.state::<AppState>().db.lock().unwrap())?;
    let busy = BUSY.lock().unwrap().clone();
    let cards = catalog()
        .into_iter()
        .map(|e| {
            let profile = profile_of(&all, e.preset);
            let ready = profile.as_ref().is_some_and(is_ready);
            let dir = profile.as_ref().filter(|_| ready).and_then(|p| managed_dir(&p.exe_path, e.preset));
            Card {
                preset: e.preset, name: e.name, console: e.console, needs: e.needs, site: e.site, ready,
                managed: dir.is_some(),
                version: dir.and_then(|d| fs::read_to_string(d.join(MARK)).ok()).unwrap_or_default(),
                downloading: busy.as_deref() == Some(e.preset),
                wrong: profile.as_ref().filter(|_| ready).and_then(|p| known_exe(&p.exe_path)).filter(|(p, _)| *p != e.preset).map_or("", |(_, n)| n),
                profile,
            }
        })
        .collect();
    let sys = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| "C:\\Windows".into()).join("System32");
    let no_runtime = cfg!(windows) && !(sys.join("msvcp140.dll").is_file() && sys.join("vcruntime140_1.dll").is_file());
    Ok(Page { cards, dir: root(app).to_string_lossy().into_owned(), no_runtime })
}

pub fn cancel() {
    CANCEL.store(true, Ordering::Relaxed);
}

/// Download (or update) an emulator and set its profile up. False when the
/// newest version was already there. Progress goes out as "emu-progress".
pub fn download(app: &AppHandle, preset: &str) -> R<bool> {
    let e = entry(preset)?;
    {
        let mut b = BUSY.lock().unwrap();
        if b.is_some() {
            return Err("فيه محاكي ثاني يتنزّل، انتظره يخلص".into());
        }
        *b = Some(preset.to_string());
        CANCEL.store(false, Ordering::Relaxed);
    }
    let result = (|| {
        let all = db::list_emulators(&app.state::<AppState>().db.lock().unwrap())?;
        let mine = profile_of(&all, preset);
        let ready = mine.as_ref().is_some_and(is_ready);
        let old = mine.as_ref().filter(|_| ready).map(|p| managed_dir(&p.exe_path, preset));
        // An update goes where the emulator already is; the user's own copy is left alone.
        let base = match old {
            Some(Some(dir)) => dir.parent().map(Path::to_path_buf).unwrap_or_else(|| root(app)),
            Some(None) => return Err("المحاكي موجود عندك من قبل".into()),
            None => root(app),
        };
        let done = install(&e, &base, &|phase, p| {
            let _ = app.emit("emu-progress", serde_json::json!({ "preset": preset, "phase": phase, "done": p }));
        })?;
        let new = done.is_some();
        let exe = match done {
            Some((exe, _)) => Some(exe),
            None => find_exe(&base.join(preset), e.exe),
        };
        if let (false, Some(exe)) = (ready, exe) {
            let mut p = match mine {
                Some(p) => p,
                None => emulators::presets().into_iter().find(|p| p.preset == preset).ok_or("محاكي غير معروف")?,
            };
            p.exe_path = exe.to_string_lossy().into_owned();
            p.enabled = true;
            db::save_emulator(&app.state::<AppState>().db.lock().unwrap(), &p)?;
        }
        Ok(new || !ready)
    })();
    *BUSY.lock().unwrap() = None;
    let _ = app.emit("emu-progress", serde_json::json!({ "preset": preset, "phase": "end", "done": 1.0 }));
    result
}

/// Open the emulator itself (its first set-up, its settings).
pub fn open(app: &AppHandle, id: i64) -> R<()> {
    let p = db::get_emulator(&app.state::<AppState>().db.lock().unwrap(), id)?;
    if !is_ready(&p) {
        return Err(format!("ملف المحاكي غير موجود: {}", p.exe_path));
    }
    let dir = Path::new(&p.exe_path).parent().unwrap_or(Path::new("."));
    std::process::Command::new(&p.exe_path).current_dir(dir).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Take an emulator we downloaded off the PC: its folder goes to the Recycle
/// Bin. The profile stays (switched off) when it has games folders, so that
/// downloading it again brings the games back with their play time.
pub fn remove(app: &AppHandle, id: i64) -> R<()> {
    let state = app.state::<AppState>();
    let mut p = db::get_emulator(&state.db.lock().unwrap(), id)?;
    let dir = managed_dir(&p.exe_path, &p.preset).ok_or("هذا المحاكي مو منزّل من هنا")?;
    recycle(&dir)?;
    let conn = state.db.lock().unwrap();
    if p.rom_dirs.is_empty() {
        return db::delete_emulator(&conn, id);
    }
    p.exe_path = String::new();
    p.enabled = false;
    db::save_emulator(&conn, &p)?;
    conn.execute("UPDATE games SET installed=0 WHERE source=?1", [format!("emu:{id}")]).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(windows)]
fn recycle(dir: &Path) -> R<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::{SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE, SHFILEOPSTRUCTW};
    let from: Vec<u16> = dir.as_os_str().encode_wide().chain([0, 0]).collect();
    let mut op: SHFILEOPSTRUCTW = unsafe { std::mem::zeroed() };
    op.wFunc = FO_DELETE;
    op.pFrom = from.as_ptr();
    op.fFlags = (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT) as u16;
    let code = unsafe { SHFileOperationW(&mut op) };
    if code != 0 || op.fAnyOperationsAborted != 0 || dir.exists() {
        return Err("ما قدرت أحذفه. إذا المحاكي مفتوح سكّره وجرّب مرة ثانية".into());
    }
    Ok(())
}
#[cfg(not(windows))]
fn recycle(_dir: &Path) -> R<()> {
    Err("Windows only".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("arcade_emu_{}_{name}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn every_entry_has_a_profile() {
        let presets = emulators::presets();
        for e in catalog() {
            assert!(presets.iter().any(|p| p.preset == e.preset), "{}", e.preset);
        }
    }

    #[test]
    fn archive_paths_stay_inside() {
        assert_eq!(safe_path("a/b.dll"), Some(PathBuf::from("a").join("b.dll")));
        assert_eq!(safe_path("a\\b.dll"), Some(PathBuf::from("a").join("b.dll")));
        for bad in ["../x", "a/../../x", "/x", "C:/x", "C:\\x", "\\\\srv\\x", "a/b:stream", ""] {
            assert_eq!(safe_path(bad), None, "{bad}");
        }
    }

    #[test]
    fn a_zip_that_escapes_is_refused() {
        let d = temp("escape");
        let mut z = zip::ZipWriter::new(fs::File::create(d.join("p.zip")).unwrap());
        z.start_file("../evil.txt", zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(b"x").unwrap();
        z.finish().unwrap();
        assert!(unpack(&d.join("p.zip"), &d.join("out"), &|_| {}).is_err());
        assert!(!d.join("evil.txt").exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn picks_the_windows_file() {
        let a = |n: &str| serde_json::json!({ "name": n, "browser_download_url": format!("https://github.com/{n}"), "digest": "sha256:AB" });
        let list: Vec<_> = ["duckstation-mac-release.zip", "duckstation-windows-arm64-release.zip", "duckstation-windows-x64-sse2-release.zip",
            "duckstation-windows-x64-release-symbols.zip", "duckstation-windows-x64-installer.exe", "duckstation-windows-x64-release.zip"].map(a).to_vec();
        let got = pick_asset(&list, &["windows", "x64", "release"], NO_ARM, ".zip").unwrap();
        assert_eq!((got.0.as_str(), got.2.as_deref()), ("duckstation-windows-x64-release.zip", Some("ab")));
        assert!(pick_asset(&list, &["windows"], NO_ARM, ".7z").is_none());
    }

    #[test]
    fn only_official_addresses() {
        let ok = |u: &str| allowed(&reqwest::Url::parse(u).unwrap());
        assert!(ok("https://github.com/x") && ok("https://release-assets.githubusercontent.com/x") && ok("https://dl.dolphin-emu.org/x"));
        assert!(!ok("http://github.com/x") && !ok("https://github.com.evil.net/x") && !ok("https://evilgithubusercontent.com/x"));
    }

    #[test]
    fn an_update_keeps_saves_and_settings() {
        let d = temp("merge");
        let (from, to) = (d.join("new"), d.join("emu"));
        for (p, t) in [(from.join("emu.exe"), "2"), (from.join("emu.cfg"), "default"), (from.join("sys").join("data.ini"), "2"),
            (to.join("emu.exe"), "1"), (to.join("emu.cfg"), "mine"), (to.join("sys").join("data.ini"), "1"), (to.join("saves").join("a.sav"), "save")] {
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, t).unwrap();
        }
        merge(&from, &to).unwrap();
        let read = |p: PathBuf| fs::read_to_string(p).unwrap();
        assert_eq!(read(to.join("emu.exe")), "2");
        assert_eq!(read(to.join("emu.cfg")), "mine");
        assert_eq!(read(to.join("sys").join("data.ini")), "2");
        assert_eq!(read(to.join("saves").join("a.sav")), "save");
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn only_our_folders_are_managed() {
        let d = temp("managed");
        let dir = d.join("pcsx2");
        fs::create_dir_all(dir.join("bin")).unwrap();
        let exe = dir.join("bin").join("x.exe").to_string_lossy().into_owned();
        assert_eq!(managed_dir(&exe, "pcsx2"), None);
        fs::write(dir.join(MARK), "1").unwrap();
        assert_eq!(managed_dir(&exe, "pcsx2"), Some(dir.clone()));
        assert_eq!(managed_dir(&exe, "rpcs3"), None);
        fs::remove_dir_all(d).unwrap();
    }

    /// The real downloads, into a folder of its own that is removed after:
    /// EMU=pcsx2,ppsspp cargo test --lib live_emulators -- --ignored --nocapture
    #[test]
    #[ignore]
    fn live_emulators() {
        let want = std::env::var("EMU").unwrap_or_default();
        let d = temp("live");
        let mut bad = vec![];
        for e in catalog().into_iter().filter(|e| want.is_empty() || want.split(',').any(|w| w == e.preset)) {
            let t = std::time::Instant::now();
            match install(&e, &d, &|_, _| {}) {
                Ok(Some((exe, v))) => {
                    let files: Vec<_> = walkdir::WalkDir::new(d.join(e.preset)).into_iter().flatten().filter(|x| x.file_type().is_file()).collect();
                    let size: u64 = files.iter().filter_map(|x| x.metadata().ok()).map(|m| m.len()).sum();
                    let root: Vec<_> = files.iter().filter(|x| x.depth() == 1).map(|x| x.file_name().to_string_lossy().into_owned()).filter(|n| !n.ends_with(".dll")).collect();
                    println!("OK {} {v}: {} | {} files {} MB, {:.0?} | {root:?}", e.preset, exe.strip_prefix(&d).unwrap().display(), files.len(), size / 1_000_000, t.elapsed());
                    assert!(fs::read(&exe).unwrap().starts_with(b"MZ"));
                    assert!(matches!(install(&e, &d, &|_, _| {}), Ok(None)), "a second time there is nothing to do");
                }
                other => {
                    println!("BAD {}: {other:?}", e.preset);
                    bad.push(e.preset);
                }
            }
            let _ = fs::remove_dir_all(d.join(e.preset));
        }
        fs::remove_dir_all(d).unwrap();
        assert!(bad.is_empty(), "{bad:?}");
    }
}
