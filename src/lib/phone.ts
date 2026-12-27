// The phone page's side on the screen: its buttons act like a controller's,
// what it types goes into the open text field, and it starts games. The page
// itself and who may use it are in src-tauri/src/phone.rs.

import { api, onEvent } from "../api";
import { closeKeyboard, onKeyboard, openField, writeKeyboard } from "../components/OnScreenKeyboard";
import { setNativeValue } from "../input/focusNav";
import { fireAction, pressAction } from "../input/input";
import type { Action } from "../types";

const TYPED = ["text", "search", "url", "email", "tel"];
/** The field with the cursor, unless it is a password or cannot be changed. */
function focused(): HTMLInputElement | HTMLTextAreaElement | null {
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement) return el.readOnly ? null : el;
  return el instanceof HTMLInputElement && TYPED.includes(el.type) && !el.readOnly ? el : null;
}

function field(): { label: string; value: string } | null {
  const k = openField();
  if (k) return k.secret ? null : { label: k.label, value: k.value };
  const el = focused();
  if (!el) return null;
  const label = el.getAttribute("aria-label") || el.closest(".field")?.querySelector(".field-label")?.textContent || el.placeholder || "";
  return { label, value: el.value };
}

let on = false;
let told = "null";
function tell() {
  if (!on) return;
  const f = field();
  const now = JSON.stringify(f);
  if (now === told) return;
  told = now;
  api.phoneTyping(f).catch(() => {});
}

/** The phone page was turned on or off. */
export function phoneOn(v: boolean) { on = v; told = "null"; tell(); }

function type(value: string, done: boolean) {
  if (!document.hasFocus() || !field()) return;
  if (openField()) {
    writeKeyboard(value);
    if (done) closeKeyboard();
    return;
  }
  const el = focused()!;
  setNativeValue(el, value);
  if (done && el.closest(".searchbar")) fireAction("a");
}

/** Listen to the phone. Returns the way to stop. */
export function startPhone(launch: (id: number) => void): () => void {
  const later = () => setTimeout(tell, 0); // focus moves in two steps
  const subs = [
    // The first press on a screen that lies behind something only brings it up.
    onEvent<Action>("phone-key", (a) => { if (document.hasFocus()) pressAction(a); }),
    onEvent<{ value: string; done: boolean }>("phone-text", (t) => type(t.value, t.done)),
    onEvent<{ id: number }>("phone-launch", (g) => launch(g.id)),
  ];
  const events = ["focusin", "focusout", "input"];
  events.forEach((e) => document.addEventListener(e, later));
  const stop = onKeyboard(tell);
  api.phoneState(false).then((p) => phoneOn(p.on)).catch(() => {});
  return () => {
    subs.forEach((p) => p.then((u) => u()));
    events.forEach((e) => document.removeEventListener(e, later));
    stop();
  };
}
