// Unified input layer: Web Gamepad API (XInput / DualSense, "standard" mapping)
// plus keyboard, both turned into logical Actions.
//
// Screens register handlers on a stack; only the top-most handler receives
// actions, so an open dialog automatically captures the controller.

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { Action } from "../types";
import { play, type Sfx } from "../lib/sound";
import { rumble, setRumblePath, type Buzz } from "../lib/rumble";

export type PadStyle = "xbox" | "playstation" | "keyboard";
/** Return `false` to let the action fall through to the handler below. */
type Handler = (a: Action) => unknown;

/**
 * Return this from a handler for a button that has no job on that screen:
 * it is swallowed without sound, rumble or any movement.
 */
export const IGNORED = Symbol("ignored");

// ---------------------------------------------------------------------------
// Handler stack

interface Entry { id: number; layer: number; handler: { current: Handler } }
const stack: Entry[] = [];
let nextId = 1;

const SOUND: Partial<Record<Action, Sfx>> = {
  up: "move", down: "move", left: "move", right: "move",
  a: "select", b: "back", lb: "jump", rb: "jump", lt: "jump", rt: "jump",
  start: "open", x: "open", y: "open", select: "open", r3: "open", layout: "open",
};

const BUZZ: Partial<Record<Action, Buzz>> = {
  up: "tick", down: "tick", left: "tick", right: "tick", lb: "tick", rb: "tick", a: "select",
};

// Controller / keyboard mode: while the user drives with the pad, the mouse
// is ignored (a cursor resting on the screen must not steal the selection as
// things slide under it). Moving the mouse for real gives it back.
let padMode = false;
let mouseMoved = 0;
function enterPadMode() {
  if (padMode) return;
  padMode = true;
  mouseMoved = 0;
  document.documentElement.classList.add("pad-mode");
}
function leavePadMode() {
  if (!padMode) return;
  padMode = false;
  document.documentElement.classList.remove("pad-mode");
}

function dispatch(action: Action, fromPad = false) {
  if (fromPad) enterPadMode();
  // Top of stack first; a handler may return false to let it fall through,
  // or IGNORED for a button that does nothing there.
  for (let i = stack.length - 1; i >= 0; i--) {
    const r = stack[i].handler.current(action);
    if (r === false) continue;
    if (r === IGNORED) return;
    const sfx = SOUND[action];
    if (sfx) play(sfx);
    const buzz = BUZZ[action];
    if (fromPad && buzz) rumble(buzz);
    return;
  }
}

/**
 * Receive actions while `active` is true. The most recently activated
 * handler wins, which matches how overlays open on top of each other. Whole
 * screens use layer 0: one that opens under a dialog (picking a folder in the
 * menu does that) never takes the buttons away from the dialog.
 */
export function useActions(handler: Handler, active = true, layer = 1) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return;
    const entry: Entry = { id: nextId++, layer, handler: ref };
    let at = stack.length;
    while (at > 0 && stack[at - 1].layer > layer) at--;
    stack.splice(at, 0, entry);
    return () => {
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [active, layer]);
}

/** Fire an action programmatically (e.g. from mouse clicks on hint buttons). */
export function fireAction(a: Action) { dispatch(a); }
/** A button pressed on the phone page: like a controller's. */
export function pressAction(a: Action) { enterPadMode(); dispatch(a); }

// ---------------------------------------------------------------------------
// Controller style (drives which glyphs the hint bar shows)

let style: PadStyle = "keyboard";
const styleListeners = new Set<() => void>();
function setStyle(s: PadStyle) {
  if (s === style) return;
  style = s;
  styleListeners.forEach((l) => l());
}
export function usePadStyle(): PadStyle {
  return useSyncExternalStore(
    (l) => { styleListeners.add(l); return () => styleListeners.delete(l); },
    () => style,
  );
}

/** Sony vendor id 054c, or the names DualSense / DualShock / "Wireless Controller". */
export function detectStyle(id: string): PadStyle {
  const s = id.toLowerCase();
  if (s.includes("054c") || s.includes("dualsense") || s.includes("dualshock") || s.includes("wireless controller") || s.includes("playstation")) {
    return "playstation";
  }
  return "xbox";
}

// ---------------------------------------------------------------------------
// Gamepad polling with key-repeat for held directions

// Standard mapping button indices -> actions.
const BUTTONS: [number, Action][] = [
  [0, "a"], [1, "b"], [2, "x"], [3, "y"], [4, "lb"], [5, "rb"], [6, "lt"], [7, "rt"],
  [8, "select"], [9, "start"], [10, "l3"], [11, "r3"], [12, "up"], [13, "down"], [14, "left"], [15, "right"], [16, "guide"],
];
const REPEATABLE = new Set<Action>(["up", "down", "left", "right", "lb", "rb", "lt", "rt"]);
// Triggers are analog: pressed past 60 %, released under 30 %, so resting
// noise or a light touch never fires L2 / R2.
const TRIGGER_ON = 0.6, TRIGGER_OFF = 0.3;
const triggerDown = new Map<string, boolean>();
const REPEAT_DELAY = 380;
const STICK = 0.55;

const held = new Map<Action, { since: number; last: number }>();
let polling = false;

function pressedActions(pad: Gamepad): Set<Action> {
  const out = new Set<Action>();
  for (const [i, a] of BUTTONS) {
    const btn = pad.buttons[i];
    if (!btn) continue;
    if (i === 6 || i === 7) {
      const key = `${pad.index}:${i}`;
      const was = triggerDown.get(key) ?? false;
      const now = was ? btn.value > TRIGGER_OFF : btn.value > TRIGGER_ON;
      triggerDown.set(key, now);
      if (now) out.add(a);
    } else if (btn.pressed) out.add(a);
  }
  const [x = 0, y = 0] = pad.axes;
  if (x < -STICK) out.add("left");
  if (x > STICK) out.add("right");
  if (y < -STICK) out.add("up");
  if (y > STICK) out.add("down");
  return out;
}

// PS5 / PS4 pad state read natively over HID by the backend ("ps-pad" events).
// Merged with the Gamepad API as a set, so a press seen by both still counts
// once. Over Bluetooth Windows may give the webview the pad with a
// non-standard button layout: such a pad is left to the native reading.
// Several PlayStation pads can be read at once: buttons are kept per pad and
// combined, so one pad's report never releases another pad's held button.
let nativePad = new Set<Action>();
const nativeByPad = new Map<string, Action[]>();
export function setNativePad(id: string, pressed: string[]) {
  if (pressed.length) nativeByPad.set(id, pressed as Action[]);
  else nativeByPad.delete(id);
  nativePad = new Set([...nativeByPad.values()].flat());
  if (pressed.length) setStyle("playstation");
}

// Right stick of a PlayStation pad read over HID ("ps-stick" events).
let nativeStick = { x: 0, y: 0 };
const sticksByPad = new Map<string, { x: number; y: number }>();
export function setNativeStick(id: string, x: number, y: number) {
  if (x || y) sticksByPad.set(id, { x, y });
  else sticksByPad.delete(id);
  // The pad pushed furthest wins.
  nativeStick = { x: 0, y: 0 };
  for (const s of sticksByPad.values()) if (Math.hypot(s.x, s.y) > Math.hypot(nativeStick.x, nativeStick.y)) nativeStick = s;
}

/** Right stick (-1..1 each axis, dead zone applied), for free rotation. */
export function getRightStick(): { x: number; y: number } {
  if (!document.hasFocus()) return { x: 0, y: 0 };
  let x = nativeStick.x, y = nativeStick.y;
  for (const pad of navigator.getGamepads?.() ?? []) {
    if (!pad || !pad.connected) continue;
    if (pad.mapping !== "standard" && detectStyle(pad.id) === "playstation") continue;
    const ax = pad.axes[2] ?? 0, ay = pad.axes[3] ?? 0;
    if (Math.abs(ax) > Math.abs(x)) x = ax;
    if (Math.abs(ay) > Math.abs(y)) y = ay;
  }
  const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
  return { x: dz(x), y: dz(y) };
}

// How the quick menu opens from a pad: "combo" = Select + Start (View + Menu,
// Share/Create + Options) held together; "button" = the Xbox / PS button;
// "both". With the combo on, Select and Start act when released, so pressing
// the pair never also opens search or the menu.
export type GuideMode = "combo" | "button" | "both";
let guideMode: GuideMode = "combo";
export function setGuideMode(m: GuideMode) { guideMode = m; }
let comboLatch = false;
const deferred = new Set<Action>();
// L3 + R3 (both sticks pressed in) together: the kids lock. Each stick
// alone acts on release, so pressing the pair never also opens anything.
let lockLatch = false;
const deferredSticks = new Set<Action>();
// L1 + R1 together: how the games are shown. One of them alone acts a moment
// later (or when released), so pressing the pair never also jumps.
const PAIR_WAIT = 90;
let pairLatch = false;
const pairSince = new Map<Action, number>();
/** Kids lock combo: L3 + R3 on a pad, Ctrl + L on the keyboard. */
export const LOCK_EVENT = "arcade-lock-combo";

function poll(t: number) {
  // Only the window in front gets the pad: nothing reaches ZERORAF while a
  // game (or any other app) is in front. Select + Start still opens the quick
  // menu from inside a game: the backend reads that one itself.
  if (!document.hasFocus()) {
    held.clear();
    deferred.clear();
    comboLatch = false;
    deferredSticks.clear();
    lockLatch = false;
    pairSince.clear();
    pairLatch = false;
    requestAnimationFrame(poll);
    return;
  }
  const pads = navigator.getGamepads?.() ?? [];
  const now = new Set<Action>();
  let sonySeen = false;
  let fromApi = false;
  for (const pad of pads) {
    if (!pad || !pad.connected) continue;
    const sony = detectStyle(pad.id) === "playstation";
    if (sony && pad.mapping !== "standard") continue; // garbled layout: use the HID reading
    if (sony) sonySeen = true;
    const acts = pressedActions(pad);
    if (acts.size) { setStyle(detectStyle(pad.id)); fromApi = true; }
    acts.forEach((a) => now.add(a));
  }
  if (document.hasFocus()) nativePad.forEach((a) => now.add(a));
  if (guideMode === "combo") now.delete("guide");
  if (guideMode !== "button") {
    const sel = now.has("select"), st = now.has("start");
    if (sel && st) comboLatch = true;
    if (comboLatch) {
      if (sel && st) now.add("guide");
      if (!sel && !st) comboLatch = false;
      deferred.clear();
      now.delete("select");
      now.delete("start");
    } else {
      // Select / Start alone: act on release.
      for (const a of ["select", "start"] as Action[]) {
        if (now.has(a)) { deferred.add(a); now.delete(a); }
        else if (deferred.has(a)) { deferred.delete(a); dispatch(a, true); }
      }
    }
  }
  {
    const l = now.has("l3"), r = now.has("r3");
    if (l && r && !lockLatch) { lockLatch = true; window.dispatchEvent(new CustomEvent(LOCK_EVENT)); }
    if (lockLatch) {
      if (!l && !r) lockLatch = false;
      deferredSticks.clear();
      now.delete("l3");
      now.delete("r3");
    } else {
      for (const a of ["l3", "r3"] as Action[]) {
        if (now.has(a)) { deferredSticks.add(a); now.delete(a); }
        else if (deferredSticks.has(a)) { deferredSticks.delete(a); dispatch(a, true); }
      }
    }
  }
  {
    const l = now.has("lb"), r = now.has("rb");
    if (l && r && !pairLatch) { pairLatch = true; dispatch("layout", true); }
    if (pairLatch) {
      if (!l && !r) pairLatch = false;
      pairSince.clear();
      now.delete("lb");
      now.delete("rb");
    } else {
      for (const a of ["lb", "rb"] as Action[]) {
        if (now.has(a)) {
          if (!pairSince.has(a)) pairSince.set(a, t);
          if (t - pairSince.get(a)! < PAIR_WAIT) now.delete(a);
        } else if (pairSince.delete(a) && !held.has(a)) dispatch(a, true);
      }
    }
  }
  if (fromApi) setRumblePath(false);
  else if (nativePad.size && !sonySeen) setRumblePath(true);
  // Releases
  for (const a of [...held.keys()]) if (!now.has(a)) held.delete(a);
  // Presses and repeats
  for (const a of now) {
    const h = held.get(a);
    if (!h) {
      held.set(a, { since: t, last: t });
      dispatch(a, true);
    } else if (REPEATABLE.has(a)) {
      const heldFor = t - h.since;
      // Repeat accelerates the longer a direction is held (fast scrolling through 1000+ games).
      const interval = heldFor > 2000 ? 45 : heldFor > 1000 ? 70 : 110;
      if (heldFor > REPEAT_DELAY && t - h.last > interval) {
        h.last = t;
        dispatch(a, true);
      }
    }
  }
  requestAnimationFrame(poll);
}

// ---------------------------------------------------------------------------
// Keyboard mapping

function isTextField(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") {
    const t = (el as HTMLInputElement).type;
    return !["checkbox", "radio", "range", "button", "color"].includes(t);
  }
  return (el as HTMLElement).isContentEditable;
}

// ---------------------------------------------------------------------------
// Keyboard keys: letters every keyboard has (even small laptop ones), and
// each can be changed in Settings -> General. Arrows, Enter and Esc always work.

/** Default letter of each button (e.key, lower case). */
export const DEFAULT_KEYS: Partial<Record<Action, string>> = {
  x: "e", y: "i", lb: "q", rb: "w", lt: "a", rt: "s", start: "m", select: "f", r3: "r", l3: "c", guide: "h",
};
let customKeys: Partial<Record<Action, string>> = {};
let byKey = new Map<string, Action>();
let keysVersion = 0;
const keyListeners = new Set<() => void>();
function rebuildKeys() {
  byKey = new Map();
  const all = { ...DEFAULT_KEYS, ...customKeys } as Record<string, string>;
  for (const [a, k] of Object.entries(all)) if (k && !byKey.has(k)) byKey.set(k, a as Action);
  // A changed key wins over a default letter that is the same key.
  for (const [a, k] of Object.entries(customKeys)) if (k) byKey.set(k, a as Action);
  keysVersion++;
  keyListeners.forEach((l) => l());
}
rebuildKeys();
export function setKeyBindings(map: Partial<Record<Action, string>> | undefined) {
  customKeys = { ...(map ?? {}) };
  rebuildKeys();
}
/** The key shown for a button in the hints. */
export function keyFor(a: Action): string | undefined {
  const k = customKeys[a] ?? DEFAULT_KEYS[a];
  if (k === "") return "—"; // its key was given to another button
  return k ? keyName(k) : undefined;
}
export function keyName(k: string): string {
  const names: Record<string, string> = { " ": "Space", tab: "Tab", pageup: "PgUp", pagedown: "PgDn", home: "Home", end: "End", insert: "Ins", delete: "Del", shift: "Shift", control: "Ctrl", alt: "Alt" };
  return names[k] ?? (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1));
}
export function useKeysVersion() {
  return useSyncExternalStore((l) => { keyListeners.add(l); return () => keyListeners.delete(l); }, () => keysVersion);
}

function keyToAction(e: KeyboardEvent): Action | null {
  const typing = isTextField(document.activeElement);
  switch (e.key) {
    case "ArrowUp": return "up";
    case "ArrowDown": return "down";
    case "ArrowLeft": return typing ? null : "left";
    case "ArrowRight": return typing ? null : "right";
    case "Enter": return "a";
    case "Escape": return "b";
    case "Backspace": return typing ? null : "b";
  }
  if (typing || e.ctrlKey || e.altKey || e.metaKey) {
    if (e.ctrlKey && e.key.toLowerCase() === "f") return "select";
    return null;
  }
  const k = e.key.toLowerCase();
  const mine = byKey.get(k);
  if (mine) return mine;
  // Extras for big keyboards (when not taken by a changed key).
  switch (k) {
    case " ": return "a";
    case "pageup": return "lt";
    case "pagedown": return "rt";
    case "home": return "guide";
    // In a dialog Tab keeps moving between the fields (START saves there).
    case "tab": return document.querySelector(".dialog") ? null : "start";
    case "/": return "select";
  }
  return null;
}

// The same pair on the keyboard (Q + W unless changed).
const pairKeys = new Set<Action>();
const pairTimers = new Map<Action, number>();
let pairKeyLatch = false;
function pairKeyDown(a: Action, repeat: boolean) {
  if (repeat) { if (!pairKeyLatch && !pairTimers.has(a)) dispatch(a); return; }
  pairKeys.add(a);
  if (pairKeys.size === 2) {
    pairTimers.forEach((id) => clearTimeout(id));
    pairTimers.clear();
    if (!pairKeyLatch) { pairKeyLatch = true; dispatch("layout"); }
    return;
  }
  pairTimers.set(a, window.setTimeout(() => { pairTimers.delete(a); dispatch(a); }, PAIR_WAIT));
}
function pairKeyUp(a?: Action) {
  if (a) pairKeys.delete(a);
  else pairKeys.clear();
  if (!pairKeys.size) pairKeyLatch = false;
}

export function startInput() {
  if (polling) return;
  polling = true;
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "l") {
      e.preventDefault();
      if (!e.repeat) window.dispatchEvent(new CustomEvent(LOCK_EVENT));
      return;
    }
    const a = keyToAction(e);
    if (!a) return;
    e.preventDefault();
    setStyle("keyboard");
    enterPadMode();
    if (a === "lb" || a === "rb") pairKeyDown(a, e.repeat);
    else dispatch(a);
  });
  window.addEventListener("keyup", (e) => {
    const a = byKey.get(e.key.toLowerCase());
    if (a === "lb" || a === "rb") pairKeyUp(a);
  });
  window.addEventListener("blur", () => pairKeyUp());
  // Only real movement counts: browsers also send mousemove (with zero
  // movement) when content scrolls under a still cursor.
  window.addEventListener("mousemove", (e) => {
    if (!padMode) return;
    mouseMoved += Math.abs(e.movementX) + Math.abs(e.movementY);
    if (mouseMoved > 14) leavePadMode();
  }, { passive: true });
  window.addEventListener("mousedown", leavePadMode, { passive: true });
  window.addEventListener("wheel", leavePadMode, { passive: true });
  window.addEventListener("gamepadconnected", (e) => setStyle(detectStyle((e as GamepadEvent).gamepad.id)));
  requestAnimationFrame(poll);
}
