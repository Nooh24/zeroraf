// Generic button glyphs drawn by ZERORAF (no official artwork). The glyph set
// follows whichever controller sent the last input: Xbox-style letters,
// PlayStation-style shapes, or keyboard keys.

import { usePadStyle, keyFor, useKeysVersion } from "../input/input";

type B = "a" | "b" | "x" | "y" | "lb" | "rb" | "lt" | "rt" | "start" | "select" | "dpad" | "guide" | "r3" | "l3";

const XBOX: Record<string, { t: string; c: string }> = {
  a: { t: "A", c: "#5fb847" }, b: { t: "B", c: "#e3453b" }, x: { t: "X", c: "#3b8ee3" }, y: { t: "Y", c: "#e8b830" },
};
const PS: Record<string, { t: string; c: string }> = {
  a: { t: "✕", c: "#8fa8ff" }, b: { t: "○", c: "#ff7a8a" }, x: { t: "□", c: "#ff9ee0" }, y: { t: "△", c: "#45d6b5" },
};
const KEYS: Record<B, string> = {
  a: "Enter", b: "Esc", x: "E", y: "I", lb: "Q", rb: "W", lt: "A", rt: "S",
  start: "M", select: "F", dpad: "←→", guide: "H", r3: "R", l3: "C",
};
const SHOULDER: Record<string, Record<"xbox" | "playstation", string>> = {
  lb: { xbox: "LB", playstation: "L1" }, rb: { xbox: "RB", playstation: "R1" },
  lt: { xbox: "LT", playstation: "L2" }, rt: { xbox: "RT", playstation: "R2" },
  start: { xbox: "☰", playstation: "OPTIONS" }, select: { xbox: "⧉", playstation: "CREATE" },
  guide: { xbox: "⌂", playstation: "PS" }, r3: { xbox: "RS", playstation: "R3" }, l3: { xbox: "LS", playstation: "L3" },
};

export function ButtonGlyph({ b }: { b: B }) {
  const style = usePadStyle();
  useKeysVersion();
  if (style === "keyboard") return <kbd className="glyph key">{(b !== "dpad" && b !== "a" && b !== "b" && keyFor(b)) || KEYS[b]}</kbd>;
  if (b === "dpad") {
    return (
      <svg className="glyph" viewBox="0 0 24 24" width="22" height="22" aria-hidden>
        <path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    );
  }
  const face = (style === "playstation" ? PS : XBOX)[b];
  if (face) {
    return (
      <span className="glyph face" style={{ color: face.c, borderColor: face.c }}>{face.t}</span>
    );
  }
  return <span className="glyph pill">{SHOULDER[b]?.[style] ?? b.toUpperCase()}</span>;
}
