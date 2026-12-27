// On-screen keyboard for controller users. Opened through `editWithKeyboard()`
// for any text input; it writes back into the input so React state updates.

import { useState, useSyncExternalStore } from "react";
import { IGNORED, useActions } from "../input/input";
import { setNativeValue } from "../input/focusNav";
import { ButtonGlyph } from "./ButtonGlyph";

interface OskRequest {
  id: number;
  /** A password: never shown to the phone. */
  secret: boolean;
  value: string;
  label: string;
  onChange: (v: string) => void;
  onClose: () => void;
}

let current: OskRequest | null = null;
const subs = new Set<() => void>();
let nextId = 1;
function set(r: OskRequest | null) { current = r; subs.forEach((s) => s()); }

/** The open keyboard, for typing from the phone. */
export const openField = () => current;
export function onKeyboard(l: () => void): () => void { subs.add(l); return () => { subs.delete(l); }; }
export function writeKeyboard(value: string) {
  if (!current) return;
  set({ ...current, value });
  current.onChange(value);
}
export function closeKeyboard() {
  const c = current;
  set(null);
  c?.onClose();
}

/** Open the keyboard for an existing <input>/<textarea>. */
export function editWithKeyboard(el: HTMLInputElement | HTMLTextAreaElement) {
  set({
    id: nextId++,
    secret: el instanceof HTMLInputElement && el.type === "password",
    value: el.value,
    label: el.getAttribute("aria-label") ?? el.placeholder ?? "",
    onChange: (v) => setNativeValue(el, v),
    onClose: () => el.focus(),
  });
}
/** Open the keyboard with a callback (used by the search screen). */
export function openKeyboard(value: string, label: string, onChange: (v: string) => void, onClose: () => void = () => {}) {
  set({ id: nextId++, secret: false, value, label, onChange, onClose });
}

const LAYOUTS: Record<"en" | "ar", string[][]> = {
  en: [
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
    ["a", "s", "d", "f", "g", "h", "j", "k", "l", ":"],
    ["z", "x", "c", "v", "b", "n", "m", "-", "'", "."],
  ],
  ar: [
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    ["ض", "ص", "ث", "ق", "ف", "غ", "ع", "ه", "خ", "ح"],
    ["ش", "س", "ي", "ب", "ل", "ا", "ت", "ن", "م", "ك"],
    ["ئ", "ء", "ؤ", "ر", "ى", "ة", "و", "ز", "ظ", "د"],
  ],
};
const SPECIAL = ["⇧", "space", "⌫", "lang", "done"] as const;

export function OnScreenKeyboard() {
  const req = useSyncExternalStore((l) => { subs.add(l); return () => subs.delete(l); }, () => current);
  if (!req) return null;
  return <Keyboard key={req.id} req={req} />;
}

function Keyboard({ req }: { req: OskRequest }) {
  const value = req.value;
  const [lang, setLang] = useState<"en" | "ar">(/[\u0600-\u06FF]/.test(req.value) ? "ar" : "en");
  const [shift, setShift] = useState(false);
  const [pos, setPos] = useState<[number, number]>([1, 0]);
  const rows = [...LAYOUTS[lang], [...SPECIAL]];

  // Always the newest text, also when two keys come before the next drawing.
  const text = () => current?.value ?? value;
  const update = writeKeyboard;
  const close = closeKeyboard;
  const press = (k: string) => {
    if (k === "⌫") return update(text().slice(0, -1));
    if (k === "space") return update(text() + " ");
    if (k === "⇧") return setShift((s) => !s);
    if (k === "lang") return setLang((l) => (l === "en" ? "ar" : "en"));
    if (k === "done") return close();
    update(text() + (shift ? k.toUpperCase() : k));
    if (shift) setShift(false);
  };

  useActions((a) => {
    const [r, c] = pos;
    const clampC = (row: number, col: number) => Math.min(col, rows[row].length - 1);
    switch (a) {
      case "up": setPos([Math.max(0, r - 1), clampC(Math.max(0, r - 1), c)]); break;
      case "down": setPos([Math.min(rows.length - 1, r + 1), clampC(Math.min(rows.length - 1, r + 1), c)]); break;
      case "left": setPos([r, Math.max(0, c - 1)]); break;
      case "right": setPos([r, Math.min(rows[r].length - 1, c + 1)]); break;
      case "a": press(rows[r][c]); break;
      case "x": press("⌫"); break;
      case "y": press("space"); break;
      case "lb": press("lang"); break;
      case "rb": press("⇧"); break;
      case "b": case "start": close(); break;
      default: return IGNORED;
    }
  });

  const keyLabel = (k: string) =>
    k === "space" ? "مسافة" : k === "lang" ? (lang === "en" ? "عربي" : "EN") : k === "done" ? "تم" : shift ? k.toUpperCase() : k;

  return (
    <div className="osk-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="osk" dir="ltr">
        <div className="osk-label" dir="rtl">{req.label}</div>
        <div className="osk-value" dir="auto">{value}<span className="caret" /></div>
        {rows.map((row, ri) => (
          <div className="osk-row" key={ri}>
            {row.map((k, ci) => (
              <button
                key={k + ci}
                className={`osk-key ${ri === pos[0] && ci === pos[1] ? "focus" : ""} ${ri === rows.length - 1 ? "wide" : ""} ${k === "⇧" && shift ? "on" : ""}`}
                onMouseDown={(e) => { e.preventDefault(); setPos([ri, ci]); press(k); }}
              >{keyLabel(k)}</button>
            ))}
          </div>
        ))}
        <div className="osk-hints" dir="rtl">
          <span><ButtonGlyph b="a" /> كتابة</span><span><ButtonGlyph b="x" /> حذف</span>
          <span><ButtonGlyph b="y" /> مسافة</span><span><ButtonGlyph b="lb" /> اللغة</span>
          <span><ButtonGlyph b="rb" /> Shift</span><span><ButtonGlyph b="b" /> تم</span>
        </div>
      </div>
    </div>
  );
}
