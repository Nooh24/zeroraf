// The page a phone shows: games, buttons, the PC's sound and power. Everything
// that comes from the PC is put in as text, never as page code.
"use strict";

const TEXT = {
  ar: {
    games: "الألعاب", control: "التحكم", device: "الجهاز", search: "ابحث عن لعبة…", all: "الكل", fav: "المفضلة", recent: "آخر لعب",
    none: "ما فيه ألعاب بهذا البحث", noGames: "ما فيه ألعاب على الرف", play: "تشغيل", cancel: "إلغاء", close: "إغلاق", playing: "شغالة الحين",
    busy: "فيه لعبة شغالة. أغلقها أول.", closeAsk: "إغلاق اللعبة؟", closeNote: "أي تقدّم ما انحفظ بيضيع.", closing: "جارٍ إغلاق اللعبة…", starting: "جارٍ التشغيل…",
    typing: "اكتب هنا ويطلع على الشاشة", done: "تم", view: "طريقة العرض", menu: "القائمة السريعة", behind: "اللعبة على الشاشة. افتح «القائمة السريعة» عشان ترجع لـ ARCADE N&H.",
    sound: "صوت الجهاز", mute: "كتم", unmute: "رجّع الصوت", power: "الطاقة", sleep: "سكون", shutdown: "إيقاف التشغيل", sleepAsk: "وضع الجهاز في السكون؟", offAsk: "إيقاف تشغيل الجهاز؟",
    offNote: "ما تقدر تشغّله من الجوال بعدها.", gameNote: "فيه لعبة شغالة، وأي تقدّم ما انحفظ بيضيع.", yes: "نعم", locked: "مقفلة: قفل الأطفال أو ملف طفل مفعّل.",
    lost: "ما فيه اتصال بالجهاز. نحاول من جديد…", failed: "ما نجحت العملية. جرّب مرة ثانية.",
    joinTitle: "اربط جوالك", join: "في الكمبيوتر افتح: الإعدادات ← الجوال، وصوّر الرمز اللي على الشاشة.", waitTitle: "وافق من الكمبيوتر", wait: "طلع سؤال على شاشة الجهاز. اضغط «سماح» عشان يدخل هذا الجوال.",
    refused: "ما انسمح لهذا الجوال. صوّر الرمز من جديد إذا تبي تحاول.", expired: "الرمز انتهى. صوّر الرمز الجديد من الشاشة.", slow: "محاولات كثيرة. انتظر دقيقة وصوّر الرمز.",
  },
  en: {
    games: "Games", control: "Control", device: "PC", search: "Search for a game…", all: "All", fav: "Favourites", recent: "Recent",
    none: "No games match", noGames: "No games on the shelf", play: "Play", cancel: "Cancel", close: "Close", playing: "Playing now",
    busy: "A game is running. Close it first.", closeAsk: "Close the game?", closeNote: "Progress that isn't saved will be lost.", closing: "Closing the game…", starting: "Starting…",
    typing: "Type here and it shows on the screen", done: "Done", view: "View", menu: "Quick menu", behind: "The game is on the screen. Open the quick menu to go back to ARCADE N&H.",
    sound: "PC volume", mute: "Mute", unmute: "Unmute", power: "Power", sleep: "Sleep", shutdown: "Shut down", sleepAsk: "Put the PC to sleep?", offAsk: "Shut the PC down?",
    offNote: "The phone can't turn it on again.", gameNote: "A game is running: progress that isn't saved will be lost.", yes: "Yes", locked: "Locked: the kids lock or a kids profile is on.",
    lost: "Can't reach the PC. Trying again…", failed: "That didn't work. Try again.",
    joinTitle: "Connect your phone", join: "On the PC open Settings → Phone and scan the code on the screen.", waitTitle: "Allow it on the PC", wait: "The PC is asking about this phone. Press “Allow” there.",
    refused: "This phone was not let in. Scan the code again to retry.", expired: "That code has expired. Scan the new one on the screen.", slow: "Too many tries. Wait a minute, then scan the code.",
  },
};
const PLATFORM = {
  pc: "PC", ps1: "PS1", ps2: "PS2", ps3: "PS3", ps4: "PS4", ps5: "PS5", psp: "PSP", vita: "PS Vita", xbox: "Xbox", xseries: "Xbox Series", xone: "Xbox One", x360: "Xbox 360", xboxog: "Xbox",
  switch: "Switch", switch2: "Switch 2", wii: "Wii", wiiu: "Wii U", gamecube: "GameCube", n64: "N64", snes: "SNES", nes: "NES", gb: "Game Boy", gba: "GBA", nds: "DS", "3ds": "3DS",
  genesis: "Mega Drive", saturn: "Saturn", dreamcast: "Dreamcast", retro: "Retro", steam: "Steam", epic: "Epic", gog: "GOG", ea: "EA", ubisoft: "Ubisoft", battlenet: "Battle.net", amazon: "Amazon", riot: "Riot", itch: "itch.io",
};

let lang = (navigator.language || "ar").toLowerCase().startsWith("ar") ? "ar" : "en";
const t = (k) => TEXT[lang][k];

/** Make an element: el("button", { class: "btn", onclick: f }, "text", child) */
function el(tag, props, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k in e && typeof v !== "string") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}

class Refused extends Error { constructor(code, why) { super(why); this.code = code; this.why = why; } }
async function ask(path, body) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 7000);
  try {
    const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: stop.signal } : { signal: stop.signal });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Refused(r.status, data.error || "");
    return data;
  } finally { clearTimeout(timer); }
}

const root = document.getElementById("app");
let toastTimer = 0;
function toast(text) {
  document.querySelector(".toast")?.remove();
  document.body.append(el("div", { class: "toast", role: "status" }, text));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => document.querySelector(".toast")?.remove(), 2600);
}
/** Do something on the PC, and say so when it did not work. */
async function run(path, body, good) {
  try {
    await ask(path, body);
    if (good) toast(good);
    return true;
  } catch (e) {
    if (e.code === 401) join(t("join"));
    else toast(e.why === "busy" ? t("busy") : e.why === "game" ? t("behind") : e.why === "locked" ? t("locked") : e.code ? t("failed") : t("lost"));
    return false;
  }
}

// ---------------------------------------------------------------------------
// Connecting

let connected = false;
function page(title, text, waiting) {
  connected = false;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  document.querySelector(".shade")?.remove();
  root.replaceChildren(el("div", { class: "join" }, el("img", { src: "/icon.png", alt: "" }), el("h1", null, title), el("p", null, text), waiting ? el("div", { class: "spin" }) : null));
}
const join = (text) => page(t("joinTitle"), text, false);

function phoneName() {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  const model = /Android[^;]*;\s*([^;)]+)/.exec(ua)?.[1]?.replace(/ Build.*/, "").trim();
  return model && model.length > 2 ? model : /Android/.test(ua) ? "Android" : "Browser";
}

async function pair(code) {
  let id;
  try { id = (await ask("/api/pair", { code, name: phoneName() })).id; }
  catch (e) { return join(e.why === "slow" ? t("slow") : e.code ? t("expired") : t("lost")); }
  page(t("waitTitle"), t("wait"), true);
  for (;;) {
    await new Promise((r) => setTimeout(r, 1000));
    try { if ((await ask("/api/pair/wait", { id })).ok) return begin(); }
    catch (e) { if (e.code) return join(t("refused")); }
  }
}

// ---------------------------------------------------------------------------
// The page itself

let state = {};
let games = [];
let listOf = "";
let tab = "games";
let query = "", filter = "all";
const ui = {};

function begin() {
  connected = true;
  listOf = "";
  build();
  poll();
}

function build() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  ui.dot = el("span", { class: "dot" });
  ui.lost = el("div", { class: "bar off", role: "status", hidden: true }, el("span", null, t("lost")));
  ui.nowTitle = el("b", null);
  ui.now = el("div", { class: "bar", hidden: true }, el("span", null, el("small", null, t("playing")), ui.nowTitle),
    el("button", { class: "btn small bad", onclick: () => confirm(t("closeAsk"), t("closeNote"), t("close"), () => run("/api/close", {}, t("closing"))) }, t("close")));
  ui.typeLabel = el("label", { for: "type" });
  ui.typeInput = el("input", { type: "text", id: "type", autocomplete: "off", autocapitalize: "off", spellcheck: "false", dir: "auto", placeholder: t("typing"), oninput: () => sendText(false), onkeydown: (e) => { if (e.key === "Enter") sendText(true); } });
  ui.type = el("div", { class: "bar type", hidden: true }, ui.typeLabel, el("div", null, ui.typeInput, el("button", { class: "btn go", onclick: () => sendText(true) }, t("done"))));
  ui.main = el("main", null);
  ui.nav = el("nav", null, [["games", "🎮"], ["control", "🕹"], ["device", "🖥"]].map(([k, icon]) => el("button", { "data-tab": k, onclick: () => show(k) }, el("i", { "aria-hidden": "true" }, icon), t(k))));
  root.replaceChildren(el("header", { class: "head", dir: "ltr" }, el("img", { src: "/icon.png", alt: "" }), el("b", null, "ARCADE N&H"), ui.dot), ui.lost, ui.now, ui.main, ui.type, ui.nav);
  show(tab);
}

function show(k) {
  tab = k;
  for (const b of ui.nav.children) b.classList.toggle("on", b.dataset.tab === k);
  ui.main.replaceChildren(...(k === "games" ? gamesPage() : k === "control" ? [controlPage()] : devicePage()));
  ui.main.scrollTop = 0;
  if (k === "games") drawGames();
  refresh();
}

// --- games ---

const plain = (s) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f\u064b-\u0652]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
function gamesPage() {
  const find = el("input", { type: "search", value: query, placeholder: t("search"), "aria-label": t("search"), dir: "auto", autocomplete: "off", oninput: (e) => { query = e.target.value; drawGames(); } });
  ui.chips = el("div", { class: "chips" });
  ui.grid = el("div", { class: "grid" });
  ui.none = el("p", { class: "empty", hidden: true });
  return [el("div", { class: "find" }, find, ui.chips), ui.grid, ui.none];
}
function cover(g) {
  const box = el("span", { class: "box" }, el("b", { dir: "auto" }, g.title));
  if (g.v) box.append(el("img", { src: `/api/cover?id=${g.id}&v=${g.v}`, alt: "", loading: "lazy", onerror: (e) => e.target.remove() }));
  return box;
}
function drawGames() {
  if (tab !== "games") return;
  const kinds = [...new Set(games.map((g) => g.platform))].sort();
  if (!["all", "fav", "recent"].includes(filter) && !kinds.includes(filter)) filter = "all";
  const options = [["all", t("all")], ["recent", t("recent")]];
  if (games.some((g) => g.fav)) options.push(["fav", t("fav")]);
  if (kinds.length > 1) options.push(...kinds.map((k) => [k, PLATFORM[k] || k]));
  ui.chips.replaceChildren(...options.map(([k, name]) => el("button", { class: `chip ${filter === k ? "on" : ""}`, onclick: () => { filter = k; drawGames(); } }, name)));
  const words = plain(query).split(/\s+/).filter(Boolean);
  let list = games.filter((g) => words.every((w) => plain(g.title).includes(w)));
  if (filter === "fav") list = list.filter((g) => g.fav);
  else if (filter === "recent") list = list.filter((g) => g.last > 0).sort((a, b) => b.last - a.last);
  else if (filter !== "all") list = list.filter((g) => g.platform === filter);
  ui.grid.replaceChildren(...list.map((g) => el("button", { class: "game", onclick: () => pick(g) }, cover(g), el("span", { dir: "auto" }, g.title))));
  ui.none.hidden = list.length > 0;
  ui.none.textContent = games.length ? t("none") : t("noGames");
}
function pick(g) {
  sheet(
    el("div", { class: "pick" }, cover(g), el("div", null, el("h2", { dir: "auto" }, g.title), el("p", null, PLATFORM[g.platform] || g.platform))),
    state.game ? el("p", null, t("busy")) : null,
    el("button", { class: "btn go", disabled: !!state.game, onclick: () => { hideSheet(); run("/api/launch", { id: g.id }, t("starting")); } }, `▶ ${t("play")}`),
    el("button", { class: "btn", onclick: hideSheet }, t("cancel")),
  );
}

function sheet(...children) {
  hideSheet();
  const s = el("div", { class: "shade", onclick: (e) => { if (e.target === s) hideSheet(); } }, el("div", { class: "sheet", role: "dialog", "aria-modal": "true" }, children));
  document.body.append(s);
}
function hideSheet() { document.querySelector(".shade")?.remove(); }
function confirm(title, note, yes, act) {
  sheet(el("h2", null, title), note ? el("p", null, note) : null,
    el("button", { class: "btn bad", onclick: () => { hideSheet(); act(); } }, yes),
    el("button", { class: "btn", onclick: hideSheet }, t("cancel")));
}

// --- buttons ---

const queue = [];
let sending = false;
/** One press after another, in order; held directions never pile up. */
async function press(key, repeat) {
  if (repeat ? sending || queue.length : queue.length > 5) return;
  queue.push(key);
  if (sending) return;
  sending = true;
  while (queue.length) if (!(await run("/api/key", { key: queue.shift() }))) queue.length = 0;
  sending = false;
}
const REPEATS = new Set(["up", "down", "left", "right", "lb", "rb"]);
function key(name, label, cls, aria) {
  let wait = 0, every = 0;
  const b = el("button", { class: `key ${cls}`, "aria-label": aria || label }, label);
  const up = () => { clearTimeout(wait); clearInterval(every); b.classList.remove("down-now"); };
  b.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    b.setPointerCapture?.(e.pointerId);
    b.classList.add("down-now");
    navigator.vibrate?.(8);
    press(name);
    if (REPEATS.has(name)) wait = setTimeout(() => { every = setInterval(() => press(name, true), 110); }, 380);
  });
  for (const x of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(x, up);
  b.addEventListener("contextmenu", (e) => e.preventDefault());
  // A keyboard or a screen reader presses it without a pointer.
  b.addEventListener("click", (e) => { if (e.detail === 0) press(name); });
  return b;
}
function controlPage() {
  ui.behind = el("p", { class: "empty", hidden: true }, t("behind"));
  ui.pad = el("div", { class: "pad" },
    el("div", { class: "row" }, key("lb", "LB", "wide"), key("layout", t("view"), "wide"), key("rb", "RB", "wide")),
    el("div", { class: "row" },
      el("div", { class: "cross" }, key("up", "▲", "up", "up"), key("left", "◀", "left", "left"), el("span", { class: "hub" }), key("right", "▶", "right", "right"), key("down", "▼", "down", "down")),
      el("div", { class: "cross face" }, key("y", "Y", "up"), key("x", "X", "left"), key("b", "B", "right"), key("a", "A", "down"))),
    el("div", { class: "row" }, key("select", "Select", "wide"), key("start", "Start", "wide")));
  return el("div", null, ui.behind, ui.pad, el("div", { class: "pad" }, el("div", { class: "row" }, key("guide", `⌂ ${t("menu")}`, "wide"))));
}

// --- the PC ---

function devicePage() {
  let timer = 0;
  ui.volume = el("input", { type: "range", min: "0", max: "100", step: "1", "aria-label": t("sound"), oninput: () => { ui.touched = Date.now(); clearTimeout(timer); timer = setTimeout(() => run("/api/volume", { value: ui.volume.value / 100, mute: false }), 70); } });
  ui.level = el("span", { dir: "ltr" });
  ui.mute = el("button", { class: "btn", onclick: () => run("/api/volume", { mute: !state.muted }).then(poll) });
  const power = (action, title, note) => () => confirm(title, [note, state.game ? t("gameNote") : ""].filter(Boolean).join(" "), t("yes"), () => run("/api/power", { action }));
  ui.powerRow = el("div", { class: "line" },
    el("button", { class: "btn", onclick: power("sleep", t("sleepAsk"), "") }, `🌙 ${t("sleep")}`),
    el("button", { class: "btn bad", onclick: power("shutdown", t("offAsk"), t("offNote")) }, `⏻ ${t("shutdown")}`));
  ui.powerLocked = el("p", { hidden: true }, `🔒 ${t("locked")}`);
  ui.soundBox = el("section", { class: "set" }, el("h3", null, `🔊 ${t("sound")}`), el("div", { class: "line", dir: "ltr" }, ui.volume, ui.level), ui.mute);
  return [ui.soundBox, el("section", { class: "set" }, el("h3", null, t("power")), ui.powerRow, ui.powerLocked)];
}

// --- typing ---

let textTimer = 0, textBusy = false, textNext = null, typeLabel = null;
function sendText(done) {
  clearTimeout(textTimer);
  textNext = { value: ui.typeInput.value, done };
  if (done) ui.typeInput.blur();
  textTimer = setTimeout(async () => {
    if (textBusy) return;
    textBusy = true;
    while (textNext) { const m = textNext; textNext = null; await run("/api/text", m); }
    textBusy = false;
  }, done ? 0 : 90);
}

// --- what the PC says ---

function refresh() {
  if (!connected) return;
  ui.now.hidden = !state.game;
  ui.nowTitle.textContent = state.game || "";
  const f = state.typing;
  const label = f ? f.label : null;
  ui.type.hidden = !f;
  if (f) {
    ui.typeLabel.textContent = f.label;
    // What is being typed here wins over what the PC still shows.
    if (label !== typeLabel || (document.activeElement !== ui.typeInput && !textBusy && !textNext)) ui.typeInput.value = f.value;
  }
  typeLabel = label;
  if (tab === "control") { const behind = !!state.game && !state.front; ui.behind.hidden = !behind; ui.pad.hidden = behind; }
  if (tab === "device") {
    ui.soundBox.hidden = state.volume === null || state.volume === undefined;
    const v = Math.round((state.volume || 0) * 100);
    if (Date.now() - (ui.touched || 0) > 1500) ui.volume.value = v;
    ui.level.textContent = `${ui.volume.value}%`;
    ui.mute.textContent = state.muted ? `🔇 ${t("unmute")}` : t("mute");
    ui.powerRow.hidden = !!state.locked;
    ui.powerLocked.hidden = !state.locked;
  }
}

let pollTimer = 0, polling = false, missed = 0;
async function poll() {
  clearTimeout(pollTimer);
  if (!connected || polling || document.hidden) return;
  polling = true;
  try {
    const s = await ask("/api/state");
    missed = 0;
    if (/^#[0-9a-f]{6}$/i.test(s.accent)) document.documentElement.style.setProperty("--accent", s.accent);
    state = s;
    if (s.lang !== lang) { lang = s.lang; build(); }
    if (s.list !== listOf) { games = (await ask("/api/games")).sort((a, b) => a.title.localeCompare(b.title)); listOf = s.list; drawGames(); }
    refresh();
  } catch (e) {
    if (e.code === 401) { polling = false; return join(t("join")); }
    missed++;
  }
  polling = false;
  ui.lost.hidden = missed < 2;
  ui.dot.classList.toggle("off", missed > 0);
  pollTimer = setTimeout(poll, missed > 1 ? 3000 : 1500);
}
// Nothing is asked for while the phone is in a pocket.
document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });

(async () => {
  const code = location.hash.slice(1);
  if (code) history.replaceState(null, "", "/");
  try { await ask("/api/state"); return begin(); }
  catch (e) {
    if (e.code === 401 && code) return pair(code);
    if (e.code === 401) return join(t("join"));
    page(t("joinTitle"), t("lost"), true);
    setTimeout(() => location.reload(), 4000);
  }
})();
