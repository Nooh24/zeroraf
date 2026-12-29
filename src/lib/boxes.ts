// The real box each console's games came in: its plastic, how it opens and
// what holds the game inside. Colours are those of the retail cases.

import type { Game } from "../types";

export type BoxType =
  | "keep" //   DVD / Blu-ray case: the spine folds, the disc on the right
  | "jewel" //  CD case: a clear lid over the booklet, black tray, fixed spine
  | "card" //   case with a small slot for a card
  | "clam" //   plastic case for a cartridge
  | "carton"; // printed cardboard: opens at the top, the game slides out

export interface Box {
  type: BoxType;
  shell: string; // the plastic seen from outside
  inner: string; // and inside
  clear?: boolean; // see-through plastic
  /** Its wide strip is part of the box: there for any game in it. */
  band?: boolean;
}

const BLACK: Box = { type: "keep", shell: "#1b1c1f", inner: "#17181b" };
const JEWEL: Box = { type: "jewel", shell: "#98a1a9", inner: "#151619", clear: true };
const CARTON: Box = { type: "carton", shell: "#8d8272", inner: "#a8977c" };

const BOXES: Record<string, Box> = {
  pc: BLACK,
  ps1: JEWEL, saturn: JEWEL, dreamcast: JEWEL,
  ps2: BLACK, gamecube: BLACK,
  ps3: { type: "keep", shell: "#a3adb6", inner: "#7f8992", clear: true },
  ps4: { type: "keep", shell: "#1c5fc4", inner: "#184f9f", clear: true },
  ps5: { type: "keep", shell: "#3f86dc", inner: "#2f6cb8", clear: true },
  xboxog: { type: "keep", shell: "#3f8f2a", inner: "#2f7220", clear: true },
  x360: { type: "keep", shell: "#7cc42c", inner: "#64a424", clear: true },
  xone: { type: "keep", shell: "#2f9a32", inner: "#267d29", clear: true },
  xseries: { type: "keep", shell: "#259a2b", inner: "#1c7a22", clear: true },
  wii: { type: "keep", shell: "#eceef0", inner: "#d9dcdf" },
  wiiu: { type: "keep", shell: "#27a5d8", inner: "#1f87b3", clear: true },
  psp: { type: "keep", shell: "#99a2aa", inner: "#747d86", clear: true },
  vita: { type: "card", shell: "#2b72d6", inner: "#225cb0", clear: true },
  switch: { type: "card", shell: "#b4bcc3", inner: "#939ca4", clear: true },
  switch2: { type: "card", shell: "#c8181e", inner: "#a21318", clear: true, band: true },
  "3ds": { type: "card", shell: "#e4e7ea", inner: "#cfd3d7" },
  nds: { type: "card", shell: "#1d1e21", inner: "#191a1d" },
  genesis: { type: "clam", shell: "#18191b", inner: "#141517" },
  snes: CARTON, nes: CARTON, n64: CARTON, gba: CARTON, gb: CARTON, retro: CARTON,
};

/** What the box setting of a game offers ("" = by its cover and console). */
export const BOX_CHOICES: [string, string][] = [
  ["", "تلقائي (حسب الغلاف والمنصة)"],
  ["ps1", "PS1: علبة شفافة"], ["ps2", "PS2 / PC: علبة سوداء"], ["ps3", "PS3: علبة شفافة"], ["ps4", "PS4: علبة زرقاء"], ["ps5", "PS5: علبة زرقاء فاتحة"],
  ["xboxog", "Xbox: علبة خضراء"], ["x360", "Xbox 360: علبة خضراء فاتحة"], ["xone", "Xbox One: علبة خضراء"],
  ["wii", "Wii: علبة بيضاء"], ["wiiu", "Wii U: علبة سماوية"], ["switch", "Switch: علبة شفافة صغيرة"], ["switch2", "Switch 2: علبة حمراء"],
  ["genesis", "Mega Drive: علبة بلاستيك"], ["snes", "علبة كرتون (SNES وN64 وGBA)"],
];

type Boxed = Pick<Game, "platform"> & Partial<Pick<Game, "boxFrom" | "boxCase">>;

/** The console whose box the game is shown in. */
export const boxPlatform = (g: Boxed) => g.boxCase || g.boxFrom || g.platform;
export const boxOf = (g: Boxed): Box => BOXES[boxPlatform(g)] ?? BLACK;
export const boxClass = (b: Box) => `box-${b.type} ${b.clear ? "box-clear" : ""} ${b.band ? "box-band" : ""}`;
export const boxVars = (b: Box) => ({ "--shell": b.shell, "--inner": b.inner }) as React.CSSProperties;
