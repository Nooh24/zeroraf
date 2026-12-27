//! The phone page: a small web page served to phones at home, to pick a game,
//! press the buttons and type.
//!
//! Off until it is turned on in the settings; off means no open port at all.
//! Who gets in:
//!  - only addresses of the home network (nothing from the internet);
//!  - only phones that scanned the code shown on this PC's screen (it works
//!    once, and only while that page is open) and were then let in on the PC;
//!  - each phone gets its own random key, kept here only as a fingerprint, and
//!    can be removed in the settings.
//! What a phone can do is the short list in `api`: it names games by their
//! number and buttons by their name, never files or commands. The kids lock
//! and a kids profile count here as they do on the PC.

use crate::models::{now, Game};
use crate::{audio, commands, db, paths, AppState};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddrV4, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

type R<T> = Result<T, String>;

const KEY: &str = "phone";
const PORT: u16 = 8791;
const MAX_HEAD: usize = 16 * 1024;
const MAX_BODY: usize = 4 * 1024;
const MAX_PHONES: usize = 10;
/// Requests being answered at the same time.
const MAX_BUSY: usize = 40;
/// How long a phone may take to send its request.
const PATIENCE: Duration = Duration::from_secs(6);
/// The code on the screen is replaced by a new one after this.
const CODE_LIFE: Duration = Duration::from_secs(180);
/// The settings page asks every second; silent for longer = it was closed.
const PAGE_GONE: Duration = Duration::from_secs(4);
/// Time to answer "let this phone in?".
const ASK_LIFE: Duration = Duration::from_secs(120);

// ---------------------------------------------------------------------------
// What is kept (beside the settings, see db::get_value)

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Store {
    on: bool,
    port: u16,
    phones: Vec<Phone>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Phone {
    id: String,
    name: String,
    /// SHA-256 of its key.
    print: String,
    seen: i64,
}

fn load(app: &AppHandle) -> Store {
    let state = app.state::<AppState>();
    let conn = state.db.lock().unwrap();
    db::get_value(&conn, KEY).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

/// Change what is kept, in one step.
fn change<T>(app: &AppHandle, f: impl FnOnce(&mut Store) -> T) -> R<T> {
    let state = app.state::<AppState>();
    let conn = state.db.lock().unwrap();
    let mut s: Store = db::get_value(&conn, KEY).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let out = f(&mut s);
    db::set_value(&conn, KEY, &serde_json::to_string(&s).map_err(|e| e.to_string())?)?;
    Ok(out)
}

/// `n` random bytes as text.
fn random(n: usize) -> R<String> {
    let mut b = vec![0u8; n];
    getrandom::fill(&mut b).map_err(|e| e.to_string())?;
    Ok(hex(&b))
}
fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
fn print_of(key: &str) -> String {
    hex(&Sha256::digest(key.as_bytes()))
}

// ---------------------------------------------------------------------------
// Letting a phone in

#[derive(Default)]
struct Pairing {
    code: Option<(String, Instant)>,
    /// Last time the page with the code was seen open.
    page: Option<Instant>,
    ask: Option<Ask>,
    /// Wrong codes in this minute.
    wrong: (u32, Option<Instant>),
}

struct Ask {
    id: String,
    name: String,
    at: Instant,
    /// The answer given on the PC.
    yes: Option<bool>,
}

static PAIRING: Mutex<Pairing> = Mutex::new(Pairing { code: None, page: None, ask: None, wrong: (0, None) });

impl Pairing {
    fn open(&self) -> bool {
        self.page.is_some_and(|t| t.elapsed() < PAGE_GONE)
    }

    /// Called by the settings page while it shows the code.
    fn keep_open(&mut self) -> R<String> {
        if !self.open() {
            // Opened again: whatever was going on before is over.
            self.code = None;
            self.ask = None;
        }
        self.page = Some(Instant::now());
        if self.ask.as_ref().is_some_and(|a| a.at.elapsed() > ASK_LIFE) {
            self.ask = None;
        }
        match &self.code {
            Some((c, t)) if t.elapsed() < CODE_LIFE => Ok(c.clone()),
            _ => {
                let c = random(16)?;
                self.code = Some((c.clone(), Instant::now()));
                Ok(c)
            }
        }
    }

    /// A phone sends the code it scanned. Each code works once.
    fn try_code(&mut self, code: &str, name: &str) -> Result<String, (u16, &'static str)> {
        if self.wrong.1.is_none_or(|t| t.elapsed() > Duration::from_secs(60)) {
            self.wrong = (0, Some(Instant::now()));
        }
        if self.wrong.0 >= 10 {
            return Err((429, "slow"));
        }
        let good = self.open() && self.code.as_ref().is_some_and(|(c, t)| t.elapsed() < CODE_LIFE && same(c, code));
        if !good {
            self.wrong.0 += 1;
            return Err((403, "code"));
        }
        self.code = None;
        let id = random(16).map_err(|_| (500, "error"))?;
        self.ask = Some(Ask { id: id.clone(), name: clean_name(name), at: Instant::now(), yes: None });
        Ok(id)
    }

    /// The phone asks whether it was let in: None = still waiting.
    fn answer_for(&mut self, id: &str) -> Option<Result<String, ()>> {
        let ours = self.ask.as_ref().filter(|a| same(&a.id, id) && a.at.elapsed() < ASK_LIFE);
        match ours.map(|a| a.yes) {
            Some(None) => None,
            Some(Some(true)) => self.ask.take().map(|a| Ok(a.name)),
            Some(Some(false)) => {
                self.ask = None;
                Some(Err(()))
            }
            None => Some(Err(())),
        }
    }
}

/// Compare without telling by the time it took how much was right.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |x, (p, q)| x | (p ^ q)) == 0
}

/// A phone's name for itself, as plain short text.
fn clean_name(s: &str) -> String {
    let s: String = s.chars().filter(|c| c.is_alphanumeric() || " -_.()".contains(*c)).take(30).collect();
    let s = s.trim().to_string();
    if s.is_empty() { "Phone".into() } else { s }
}

// ---------------------------------------------------------------------------
// The settings page

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    pub on: bool,
    /// The port could not be opened.
    pub error: String,
    /// "http://192.168.1.5:8791", one for each network the PC is on.
    pub address: String,
    pub networks: Vec<Network>,
    pub qr: Option<Qr>,
    pub ask: Option<AskInfo>,
    pub phones: Vec<PhoneInfo>,
}
#[derive(Serialize, Clone)]
pub struct Network {
    pub ip: String,
    pub name: String,
}
/// The code to scan: `size` × `size` squares, "1" = dark.
#[derive(Serialize)]
pub struct Qr {
    pub size: usize,
    pub bits: String,
}
#[derive(Serialize)]
pub struct AskInfo {
    pub id: String,
    pub name: String,
}
#[derive(Serialize)]
pub struct PhoneInfo {
    pub id: String,
    pub name: String,
    pub seen: i64,
}

pub fn info(app: &AppHandle, pairing: bool, ip: Option<String>) -> Info {
    let store = load(app);
    let port = SERVER.lock().unwrap().as_ref().map(|s| s.port);
    let networks = if store.on { networks() } else { vec![] };
    let net = networks.iter().find(|n| Some(&n.ip) == ip.as_ref()).or(networks.first());
    let address = match (net, port) {
        (Some(n), Some(p)) => format!("http://{}:{p}", n.ip),
        _ => String::new(),
    };
    let mut out = Info {
        on: store.on,
        error: if store.on && port.is_none() { "port".into() } else if store.on && networks.is_empty() { "network".into() } else { String::new() },
        address,
        networks: networks.clone(),
        qr: None,
        ask: None,
        phones: store.phones.iter().map(|p| PhoneInfo { id: p.id.clone(), name: p.name.clone(), seen: p.seen }).collect(),
    };
    if pairing && store.on && !out.address.is_empty() {
        let mut p = PAIRING.lock().unwrap();
        if let Ok(code) = p.keep_open() {
            // After "#" it stays in the phone: it is never part of an address asked for.
            out.qr = qr(&format!("{}/#{code}", out.address));
        }
        out.ask = p.ask.as_ref().filter(|a| a.yes.is_none()).map(|a| AskInfo { id: a.id.clone(), name: a.name.clone() });
    }
    out
}

fn qr(text: &str) -> Option<Qr> {
    let c = qrcode::QrCode::with_error_correction_level(text.as_bytes(), qrcode::EcLevel::M).ok()?;
    Some(Qr { size: c.width(), bits: c.to_colors().iter().map(|x| if *x == qrcode::Color::Dark { '1' } else { '0' }).collect() })
}

pub fn answer(id: &str, yes: bool) {
    if let Some(a) = PAIRING.lock().unwrap().ask.as_mut().filter(|a| a.id == id) {
        a.yes = Some(yes);
    }
}

pub fn forget(app: &AppHandle, id: &str) -> R<()> {
    change(app, |s| s.phones.retain(|p| p.id != id))
}

pub fn set(app: &AppHandle, on: bool) -> R<()> {
    if on {
        let port = start(app)?;
        change(app, |s| { s.on = true; s.port = port; })
    } else {
        stop();
        change(app, |s| s.on = false)
    }
}

/// At start-up: on again if it was on.
pub fn resume(app: &AppHandle) {
    if load(app).on {
        if let Err(e) = start(app) {
            log::warn!("phone page: {e}");
        }
    }
}

// ---------------------------------------------------------------------------
// The text field being filled on the PC

#[derive(Clone, Serialize)]
struct Typing {
    label: String,
    value: String,
}
static TYPING: Mutex<Option<Typing>> = Mutex::new(None);

pub fn typing(label: Option<String>, value: Option<String>) {
    let short = |s: String, n: usize| s.chars().take(n).collect::<String>();
    *TYPING.lock().unwrap() = value.map(|v| Typing { label: short(label.unwrap_or_default(), 80), value: short(v, 300) });
}

// ---------------------------------------------------------------------------
// The server

struct Server {
    port: u16,
    stop: Arc<AtomicBool>,
    thread: std::thread::JoinHandle<()>,
}
static SERVER: Mutex<Option<Server>> = Mutex::new(None);
static BUSY: AtomicUsize = AtomicUsize::new(0);

/// For trying it out: answer this PC only, never the network.
fn this_pc_only() -> bool {
    std::env::var_os("ARCADE_PHONE_LOCAL").is_some()
}

fn start(app: &AppHandle) -> R<u16> {
    let mut server = SERVER.lock().unwrap();
    if let Some(s) = &*server {
        return Ok(s.port);
    }
    let on = if this_pc_only() { Ipv4Addr::LOCALHOST } else { Ipv4Addr::UNSPECIFIED };
    let kept = load(app).port;
    // The same port as before, so that phones find it where it was.
    let (listener, port) = std::iter::once(kept)
        .chain(PORT..PORT + 10)
        .filter(|p| *p >= 1024)
        .find_map(|p| TcpListener::bind((on, p)).ok().map(|l| (l, p)))
        .ok_or("تعذّر فتح منفذ للجوال")?;
    let stop = Arc::new(AtomicBool::new(false));
    let (app, flag) = (app.clone(), stop.clone());
    let thread = std::thread::spawn(move || {
        // Asleep until someone comes.
        for stream in listener.incoming() {
            if flag.load(Ordering::SeqCst) {
                break;
            }
            let Ok(stream) = stream else {
                std::thread::sleep(Duration::from_millis(50));
                continue;
            };
            if !stream.peer_addr().is_ok_and(|a| at_home(a.ip())) {
                continue;
            }
            if BUSY.fetch_add(1, Ordering::SeqCst) >= MAX_BUSY {
                BUSY.fetch_sub(1, Ordering::SeqCst);
                continue;
            }
            let app = app.clone();
            std::thread::spawn(move || {
                struct Done;
                impl Drop for Done {
                    fn drop(&mut self) {
                        BUSY.fetch_sub(1, Ordering::SeqCst);
                    }
                }
                let _done = Done;
                serve(&app, stream, port);
            });
        }
    });
    *server = Some(Server { port, stop, thread });
    Ok(port)
}

fn stop() {
    let Some(s) = SERVER.lock().unwrap().take() else { return };
    s.stop.store(true, Ordering::SeqCst);
    // Wake it up so that it sees the flag and lets the port go.
    let _ = TcpStream::connect_timeout(&SocketAddrV4::new(Ipv4Addr::LOCALHOST, s.port).into(), Duration::from_secs(1));
    let _ = s.thread.join();
    *PAIRING.lock().unwrap() = Pairing::default();
}

/// This PC or the home network (192.168…, 10…, 172.16-31…).
pub(crate) fn at_home(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => v.is_loopback() || v.is_private() || v.is_link_local(),
        IpAddr::V6(_) => false,
    }
}

#[derive(Debug, Default, PartialEq)]
pub(crate) struct Req {
    pub method: String,
    pub path: String,
    pub query: String,
    pub host: String,
    pub origin: String,
    pub kind: String,
    pub cookie: String,
    pub body: Vec<u8>,
}

/// Read one request; the error is the answer to give.
pub(crate) fn read(stream: &mut impl Read, mut before: impl FnMut() -> bool) -> Result<Req, u16> {
    let mut buf: Vec<u8> = Vec::with_capacity(1024);
    let mut chunk = [0u8; 2048];
    loop {
        let mut headers = [httparse::EMPTY_HEADER; 48];
        let mut p = httparse::Request::new(&mut headers);
        match p.parse(&buf) {
            Err(_) => return Err(400),
            Ok(httparse::Status::Complete(head)) => {
                let get = |name: &str| -> Result<String, u16> {
                    let mut all = p.headers.iter().filter(|h| h.name.eq_ignore_ascii_case(name));
                    let Some(h) = all.next() else { return Ok(String::new()) };
                    if all.next().is_some() {
                        return Err(400); // said twice
                    }
                    std::str::from_utf8(h.value).map(|s| s.trim().to_string()).map_err(|_| 400)
                };
                if !get("transfer-encoding")?.is_empty() {
                    return Err(400);
                }
                let length = match get("content-length")? {
                    s if s.is_empty() => 0,
                    s if s.bytes().all(|b| b.is_ascii_digit()) => s.parse::<usize>().map_err(|_| 413u16)?,
                    _ => return Err(400),
                };
                if length > MAX_BODY {
                    return Err(413);
                }
                let target = p.path.unwrap_or("/");
                let (path, query) = target.split_once('?').unwrap_or((target, ""));
                let mut req = Req {
                    method: p.method.unwrap_or("").into(),
                    path: path.into(),
                    query: query.into(),
                    host: get("host")?,
                    origin: get("origin")?,
                    kind: get("content-type")?,
                    cookie: get("cookie")?,
                    body: vec![],
                };
                let mut body = buf[head..].to_vec();
                while body.len() < length {
                    if !before() {
                        return Err(408);
                    }
                    match stream.read(&mut chunk) {
                        Ok(0) | Err(_) => return Err(408),
                        Ok(n) => body.extend_from_slice(&chunk[..n]),
                    }
                }
                body.truncate(length);
                req.body = body;
                return Ok(req);
            }
            Ok(httparse::Status::Partial) => {}
        }
        if buf.len() > MAX_HEAD {
            return Err(431);
        }
        if !before() {
            return Err(408);
        }
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => return Err(408),
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
        }
    }
}

struct Reply {
    code: u16,
    kind: &'static str,
    body: Vec<u8>,
    /// Extra header lines.
    more: String,
    /// Done once the answer has been sent.
    then: Option<Box<dyn FnOnce() + Send>>,
}

impl Reply {
    fn new(code: u16, kind: &'static str, body: impl Into<Vec<u8>>) -> Self {
        Reply { code, kind, body: body.into(), more: "Cache-Control: no-store\r\n".into(), then: None }
    }
    fn json(v: Value) -> Self {
        Self::new(200, "application/json", v.to_string())
    }
    fn no(code: u16, why: &str) -> Self {
        Self::new(code, "application/json", json!({ "error": why }).to_string())
    }
}

fn serve(app: &AppHandle, mut stream: TcpStream, port: u16) {
    let started = Instant::now();
    let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));
    let handle = stream.try_clone();
    let Ok(handle) = handle else { return };
    // One time limit for the whole request, however slowly it trickles in.
    let req = read(&mut stream, || {
        let left = PATIENCE.saturating_sub(started.elapsed());
        !left.is_zero() && handle.set_read_timeout(Some(left)).is_ok()
    });
    let reply = match req {
        Ok(r) => answer_to(app, &r, port),
        Err(code) => Reply::no(code, "bad"),
    };
    let head = format!(
        "HTTP/1.1 {} -\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\n\
         X-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Resource-Policy: same-origin\r\n\
         Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\n{}\r\n",
        reply.code, reply.kind, reply.body.len(), reply.more
    );
    if stream.write_all(head.as_bytes()).and_then(|_| stream.write_all(&reply.body)).is_ok() {
        let _ = stream.flush();
        let _ = stream.shutdown(std::net::Shutdown::Write);
    }
    if let Some(f) = reply.then {
        f();
    }
}

/// The address the phone asked for must be this PC's own: a page elsewhere
/// that points its name at this PC gets nothing.
pub(crate) fn host_ok(host: &str, port: u16) -> bool {
    host.parse::<SocketAddrV4>().is_ok_and(|a| a.port() == port && at_home(IpAddr::V4(*a.ip())))
}

const PAGE: &str = include_str!("phone/index.html");
const SCRIPT: &str = include_str!("phone/page.js");
const STYLE: &str = include_str!("phone/page.css");
const ICON: &[u8] = include_bytes!("../icons/128x128.png");

fn answer_to(app: &AppHandle, r: &Req, port: u16) -> Reply {
    if !host_ok(&r.host, port) {
        return Reply::no(403, "host");
    }
    match (r.method.as_str(), r.path.as_str()) {
        // The page itself holds nothing of the user's.
        ("GET", "/") => return Reply::new(200, "text/html; charset=utf-8", PAGE),
        ("GET", "/page.js") => return Reply::new(200, "text/javascript; charset=utf-8", SCRIPT),
        ("GET", "/page.css") => return Reply::new(200, "text/css; charset=utf-8", STYLE),
        ("GET", "/icon.png") => return Reply::new(200, "image/png", ICON),
        ("GET", "/api/state" | "/api/games" | "/api/cover") => {}
        ("POST", p) if p.starts_with("/api/") => {
            // Only our own page may send anything (never a page of another site).
            if r.origin != format!("http://{}", r.host) || !r.kind.starts_with("application/json") {
                return Reply::no(403, "origin");
            }
        }
        _ => return Reply::no(404, "none"),
    }
    let body: Value = if r.method == "POST" {
        match serde_json::from_slice(&r.body) {
            Ok(v @ Value::Object(_)) => v,
            _ => return Reply::no(400, "bad"),
        }
    } else {
        Value::Null
    };
    match r.path.as_str() {
        "/api/pair" => return pair(&body),
        "/api/pair/wait" => return pair_wait(app, &body),
        _ => {}
    }
    if !known(app, &r.cookie) {
        return Reply::no(401, "who");
    }
    api(app, r, &body)
}

fn pair(body: &Value) -> Reply {
    let text = |k: &str| body[k].as_str().unwrap_or("");
    match PAIRING.lock().unwrap().try_code(text("code"), text("name")) {
        Ok(id) => Reply::json(json!({ "id": id })),
        Err((code, why)) => Reply::no(code, why),
    }
}

fn pair_wait(app: &AppHandle, body: &Value) -> Reply {
    let answer = PAIRING.lock().unwrap().answer_for(body["id"].as_str().unwrap_or(""));
    match answer {
        None => Reply::json(json!({ "wait": true })),
        Some(Err(())) => Reply::no(403, "no"),
        Some(Ok(name)) => {
            let made = random(32).and_then(|key| {
                let phone = Phone { id: random(8)?, name, print: print_of(&key), seen: now() };
                change(app, |s| {
                    s.phones.push(phone);
                    // The one not used for longest makes room.
                    while s.phones.len() > MAX_PHONES {
                        let old = s.phones.iter().enumerate().min_by_key(|(_, p)| p.seen).map(|(i, _)| i).unwrap_or(0);
                        s.phones.remove(old);
                    }
                })?;
                Ok(key)
            });
            match made {
                Ok(key) => {
                    let mut r = Reply::json(json!({ "ok": true }));
                    // Out of reach of scripts, and never sent along from another site.
                    r.more += &format!("Set-Cookie: arcade={key}; Max-Age=34560000; Path=/; HttpOnly; SameSite=Strict\r\n");
                    r
                }
                Err(_) => Reply::no(500, "error"),
            }
        }
    }
}

/// Is this one of the phones that were let in?
fn known(app: &AppHandle, cookie: &str) -> bool {
    let Some(key) = cookie.split(';').find_map(|c| c.trim().strip_prefix("arcade=")).filter(|k| k.len() == 64) else { return false };
    let print = print_of(key);
    let store = load(app);
    let Some(p) = store.phones.iter().find(|p| same(&p.print, &print)) else { return false };
    if now() - p.seen > 60 {
        let id = p.id.clone();
        let _ = change(app, |s| s.phones.iter_mut().filter(|x| x.id == id).for_each(|x| x.seen = now()));
    }
    true
}

// ---------------------------------------------------------------------------
// What a phone can do

/// The games on the shelf, as the active profile sees them.
fn games(app: &AppHandle) -> Vec<Game> {
    let state = app.state::<AppState>();
    let conn = state.db.lock().unwrap();
    let me = db::active_profile(&conn);
    let kids = db::list_profiles(&conn).unwrap_or_default().iter().any(|p| p.id == me && p.kids);
    on_shelf(db::list_games(&conn).unwrap_or_default(), kids)
}

pub(crate) fn on_shelf(all: Vec<Game>, kids: bool) -> Vec<Game> {
    all.into_iter().filter(|g| g.installed && !g.hidden && g.merged_into.is_none() && !(kids && g.adult)).collect()
}

/// Buttons a phone may press.
const BUTTONS: &[&str] = &["up", "down", "left", "right", "a", "b", "x", "y", "lb", "rb", "start", "select", "layout", "guide"];

fn api(app: &AppHandle, r: &Req, body: &Value) -> Reply {
    let state = app.state::<AppState>();
    let running: Vec<i64> = state.running.lock().unwrap().iter().copied().collect();
    let front = app.get_webview_window("main").is_some_and(|w| w.is_focused().unwrap_or(false));
    let ok = || Reply::json(json!({ "ok": true }));
    match r.path.as_str() {
        "/api/state" => {
            let (settings, locked, title, count, newest, profile) = {
                let conn = state.db.lock().unwrap();
                let title = running.first().and_then(|id| db::get_game(&conn, *id).ok()).map(|g| g.title);
                let (count, newest) = conn
                    .query_row(
                        "SELECT COUNT(*) + 10000 * COUNT(merged_into), COALESCE(MAX(updated_at), 0) + COALESCE(SUM(last_played + installed + 2 * hidden + 4 * favorite + 8 * adult), 0) FROM games",
                        [],
                        |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)),
                    )
                    .unwrap_or((0, 0));
                (db::get_settings(&conn), locked(&conn), title, count, newest, db::active_profile(&conn))
            };
            let sound = audio::master();
            Reply::json(json!({
                "lang": if settings.language == "en" { "en" } else { "ar" },
                "accent": settings.accent_color,
                "game": title,
                "front": front,
                "typing": if running.is_empty() || front { TYPING.lock().unwrap().clone() } else { None },
                "locked": locked,
                "volume": sound.map(|s| s.0),
                "muted": sound.is_some_and(|s| s.1),
                // Changes when the list has to be asked for again.
                "list": format!("{count}-{newest}-{profile}"),
            }))
        }
        "/api/games" => Reply::json(json!(games(app)
            .into_iter()
            .map(|g| json!({ "id": g.id, "title": g.title, "platform": g.platform, "fav": g.favorite, "last": g.last_played, "v": if g.cover_thumb.is_some() { g.updated_at } else { 0 } }))
            .collect::<Vec<_>>())),
        "/api/cover" => {
            let id = r.query.split('&').find_map(|q| q.strip_prefix("id=")).and_then(|v| v.parse::<i64>().ok());
            let file = id.and_then(|id| games(app).into_iter().find(|g| g.id == id)).and_then(|g| g.cover_thumb);
            match file.and_then(|f| picture(&f)) {
                Some((kind, bytes)) => {
                    let mut out = Reply::new(200, kind, bytes);
                    out.more = "Cache-Control: private, max-age=604800\r\n".into();
                    out
                }
                None => Reply::no(404, "none"),
            }
        }
        "/api/launch" => {
            if !running.is_empty() {
                return Reply::no(409, "busy");
            }
            let Some(g) = body["id"].as_i64().and_then(|id| games(app).into_iter().find(|g| g.id == id)) else { return Reply::no(404, "none") };
            // Started by the screen itself, the same way as with a controller.
            crate::show_main_window(app);
            let _ = app.emit("phone-launch", json!({ "id": g.id }));
            ok()
        }
        "/api/close" => {
            if running.is_empty() {
                return Reply::no(409, "idle");
            }
            state.close_requests.lock().unwrap().extend(running);
            ok()
        }
        "/api/key" => {
            let key = body["key"].as_str().unwrap_or("");
            if !BUTTONS.contains(&key) {
                return Reply::no(400, "bad");
            }
            if key == "guide" {
                crate::show_main_window(app);
                let _ = app.emit("guide-pressed", ());
                return ok();
            }
            // Never into a screen that lies behind a game.
            if !front && !running.is_empty() {
                return Reply::no(409, "game");
            }
            if !front {
                crate::show_main_window(app);
            }
            let _ = app.emit("phone-key", key);
            ok()
        }
        "/api/text" => {
            if !front && !running.is_empty() {
                return Reply::no(409, "game");
            }
            if TYPING.lock().unwrap().is_none() {
                return Reply::no(409, "field");
            }
            let value: String = body["value"].as_str().unwrap_or("").chars().filter(|c| !c.is_control()).take(300).collect();
            let _ = app.emit("phone-text", json!({ "value": value, "done": body["done"] == true }));
            ok()
        }
        "/api/volume" => {
            let level = body["value"].as_f64().map(|v| v.clamp(0.0, 1.0) as f32);
            audio::set_master(level, body["mute"].as_bool());
            ok()
        }
        "/api/power" => {
            let action = body["action"].as_str().unwrap_or("").to_string();
            if !["sleep", "shutdown"].contains(&action.as_str()) {
                return Reply::no(400, "bad");
            }
            if locked(&state.db.lock().unwrap()) {
                return Reply::no(403, "locked");
            }
            let mut out = ok();
            out.then = Some(Box::new(move || {
                std::thread::sleep(Duration::from_millis(500));
                if let Err(e) = commands::power(action) {
                    log::warn!("phone page: {e}");
                }
            }));
            out
        }
        _ => Reply::no(404, "none"),
    }
}

/// The kids lock is on, or a kids profile is active: nothing here turns the PC off.
fn locked(conn: &rusqlite::Connection) -> bool {
    commands::CHILD_LOCK.load(Ordering::Relaxed) || db::kids_locked(conn)
}

/// A cover from the app's own folder, and nothing from anywhere else.
fn picture(file: &str) -> Option<(&'static str, Vec<u8>)> {
    let file = std::path::Path::new(file).canonicalize().ok()?;
    if !file.starts_with(paths::data_dir().canonicalize().ok()?) {
        return None;
    }
    let kind = match file.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        _ => return None,
    };
    Some((kind, std::fs::read(file).ok()?))
}

// ---------------------------------------------------------------------------
// The PC's own addresses at home

#[cfg(windows)]
fn networks() -> Vec<Network> {
    use windows_sys::Win32::NetworkManagement::IpHelper::*;
    use windows_sys::Win32::Networking::WinSock::{AF_INET, SOCKADDR_IN};
    if this_pc_only() {
        return vec![Network { ip: "127.0.0.1".into(), name: "PC".into() }];
    }
    let mut out: Vec<(u32, Network)> = vec![];
    unsafe {
        let flags = GAA_FLAG_INCLUDE_GATEWAYS | GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
        let mut size: u32 = 32 * 1024;
        // u64s, for the alignment the structures need.
        let mut buf: Vec<u64> = vec![];
        let mut done = false;
        for _ in 0..3 {
            buf = vec![0; size as usize / 8 + 1];
            match GetAdaptersAddresses(AF_INET as u32, flags, std::ptr::null(), buf.as_mut_ptr() as _, &mut size) {
                0 => { done = true; break }
                111 => continue, // a bigger buffer, `size` says how big
                _ => break,
            }
        }
        if !done {
            return vec![];
        }
        let mut a = buf.as_ptr() as *const IP_ADAPTER_ADDRESSES_LH;
        while !a.is_null() {
            let ad = &*a;
            // Up, wired (6) or Wi-Fi (71), and with a way out: a router is on it.
            if ad.OperStatus == 1 && [6, 71].contains(&ad.IfType) && !ad.FirstGatewayAddress.is_null() {
                let mut u = ad.FirstUnicastAddress;
                while !u.is_null() {
                    let sa = (*u).Address.lpSockaddr;
                    if !sa.is_null() && (*sa).sa_family == AF_INET {
                        let ip = Ipv4Addr::from(u32::from_be((*(sa as *const SOCKADDR_IN)).sin_addr.S_un.S_addr));
                        if ip.is_private() {
                            let mut n = 0;
                            while *ad.FriendlyName.add(n) != 0 {
                                n += 1;
                            }
                            out.push((ad.Ipv4Metric, Network { ip: ip.to_string(), name: String::from_utf16_lossy(std::slice::from_raw_parts(ad.FriendlyName, n)) }));
                        }
                    }
                    u = (*u).Next;
                }
            }
            a = ad.Next;
        }
    }
    // The one Windows itself prefers comes first.
    out.sort_by_key(|(m, _)| *m);
    out.into_iter().map(|(_, n)| n).collect()
}

#[cfg(not(windows))]
fn networks() -> Vec<Network> {
    vec![]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(raw: &str) -> Result<Req, u16> {
        read(&mut raw.as_bytes(), || true)
    }

    #[test]
    fn requests_are_read_strictly() {
        let r = parse("POST /api/key?x=1 HTTP/1.1\r\nHost: 192.168.1.5:8791\r\nOrigin: http://192.168.1.5:8791\r\nContent-Length: 4\r\n\r\nabcdEXTRA").unwrap();
        assert_eq!((r.method.as_str(), r.path.as_str(), r.query.as_str(), r.body.as_slice()), ("POST", "/api/key", "x=1", b"abcd".as_slice()));
        assert_eq!(parse("nonsense\r\n\r\n"), Err(400));
        assert_eq!(parse("POST / HTTP/1.1\r\nContent-Length: 99999\r\n\r\n"), Err(413));
        assert_eq!(parse("POST / HTTP/1.1\r\nContent-Length: -1\r\n\r\n"), Err(400));
        assert_eq!(parse("POST / HTTP/1.1\r\nContent-Length: 1\r\nContent-Length: 2\r\n\r\nab"), Err(400));
        assert_eq!(parse("POST / HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n"), Err(400));
        // Cut off, and a head that never ends.
        assert_eq!(parse("GET / HTTP/1.1\r\nHost: a"), Err(408));
        assert_eq!(parse(&format!("GET / HTTP/1.1\r\nA: {}", "x".repeat(40_000))), Err(431));
        // Out of time.
        assert_eq!(read(&mut "GET / HTTP/1.1\r\n".as_bytes(), || false), Err(408));
    }

    #[test]
    fn only_the_home_network_and_this_address() {
        for ip in ["127.0.0.1", "192.168.1.20", "10.0.0.4", "172.16.3.3"] {
            assert!(at_home(ip.parse().unwrap()), "{ip}");
        }
        for ip in ["8.8.8.8", "172.32.0.1", "100.64.0.1", "::1", "2001:db8::1", "0.0.0.0"] {
            assert!(!at_home(ip.parse().unwrap()), "{ip}");
        }
        assert!(host_ok("192.168.1.5:8791", 8791));
        for h in ["", "192.168.1.5", "192.168.1.5:80", "evil.example:8791", "8.8.8.8:8791", "localhost:8791"] {
            assert!(!host_ok(h, 8791), "{h}");
        }
    }

    #[test]
    fn a_code_works_once_and_only_while_the_page_is_open() {
        let mut p = Pairing::default();
        assert_eq!(p.try_code("", "x"), Err((403, "code")));
        let code = p.keep_open().unwrap();
        assert_eq!(code.len(), 32);
        assert_eq!(p.keep_open().unwrap(), code);
        assert_eq!(p.try_code("nope", "x"), Err((403, "code")));
        let id = p.try_code(&code, "iPhone <b>\"'\n").unwrap();
        assert_eq!(p.ask.as_ref().unwrap().name, "iPhone b");
        // The same code again, and nobody has answered yet.
        assert_eq!(p.try_code(&code, "x"), Err((403, "code")));
        assert_eq!(p.answer_for(&id), None);
        assert_eq!(p.answer_for("someone else"), Some(Err(())));
        p.ask.as_mut().unwrap().yes = Some(true);
        assert_eq!(p.answer_for(&id), Some(Ok("iPhone b".into())));
        // Let in once, not twice.
        assert_eq!(p.answer_for(&id), Some(Err(())));
        // Refused.
        let code = p.keep_open().unwrap();
        let id = p.try_code(&code, "").unwrap();
        p.ask.as_mut().unwrap().yes = Some(false);
        assert_eq!(p.answer_for(&id), Some(Err(())));
        // The page was closed: its code is worth nothing.
        let code = p.keep_open().unwrap();
        p.page = Instant::now().checked_sub(PAGE_GONE * 2);
        assert_eq!(p.try_code(&code, "x"), Err((403, "code")));
        assert_ne!(p.keep_open().unwrap(), code);
        // Guessing is cut short.
        for _ in 0..12 {
            let _ = p.try_code("guess", "x");
        }
        let code = p.keep_open().unwrap();
        assert_eq!(p.try_code(&code, "x"), Err((429, "slow")));
    }

    #[test]
    fn the_code_can_be_drawn() {
        let q = qr(&format!("http://192.168.100.200:8791/#{}", "a".repeat(32))).unwrap();
        assert_eq!(q.bits.len(), q.size * q.size);
        assert!(q.bits.starts_with("1111111"));
    }

    /// The addresses this PC would offer.
    #[test]
    #[ignore]
    fn list_networks() {
        for n in networks() {
            println!("network {} {}", n.name, at_home(n.ip.parse().unwrap()));
        }
    }

    #[test]
    fn kids_see_no_adult_games() {
        let g = |id, adult, hidden, installed, merged_into| Game { id, adult, hidden, installed, merged_into, ..Default::default() };
        let all = vec![g(1, false, false, true, None), g(2, true, false, true, None), g(3, false, true, true, None), g(4, false, false, false, None), g(5, false, false, true, Some(1))];
        let ids = |kids| on_shelf(all.clone(), kids).iter().map(|g| g.id).collect::<Vec<_>>();
        assert_eq!(ids(false), [1, 2]);
        assert_eq!(ids(true), [1]);
    }
}
