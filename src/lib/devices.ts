// The machine a game's disc or cartridge goes into when it is started: plain
// shapes drawn for this app (no maker's logo or artwork), told apart by how
// they take a game, their proportions and their colours.

export type Entry =
  | "tray" // a drawer slides out for the disc
  | "slot" // the disc is drawn in at the front
  | "lid" //  a round lid on top opens over the disc
  | "top" //  a cartridge is pushed in from above
  | "hand"; // a handheld: the card goes in at its top edge

export interface Device {
  entry: Entry;
  /** Width, height and depth, as shares of the scene's unit. */
  w: number; h: number; d: number;
  body: string;
  trim: string;
  light: string;
  look?: "ribs" | "split" | "plates" | "ring" | "buttons" | "tower";
}

const DEVICES: Record<string, Device> = {
  pc: { entry: "tray", w: 0.78, h: 0.72, d: 0.8, body: "#1b1e25", trim: "#30353f", light: "#6fb4ff", look: "tower" },
  ps1: { entry: "lid", w: 1, h: 0.2, d: 0.74, body: "#b4b6bb", trim: "#8e9197", light: "#6be07a", look: "buttons" },
  ps2: { entry: "tray", w: 1.02, h: 0.27, d: 0.64, body: "#17181c", trim: "#2b2d34", light: "#4a8dff", look: "ribs" },
  ps3: { entry: "slot", w: 1.05, h: 0.24, d: 0.8, body: "#15161a", trim: "#3a3d45", light: "#ff5247" },
  ps4: { entry: "slot", w: 1.02, h: 0.19, d: 0.88, body: "#1a1b1f", trim: "#2c2e34", light: "#4f9dff", look: "split" },
  ps5: { entry: "slot", w: 1.16, h: 0.27, d: 0.84, body: "#16171b", trim: "#eef0f4", light: "#7db8ff", look: "plates" },
  xboxog: { entry: "tray", w: 1.02, h: 0.32, d: 0.82, body: "#1b1c1b", trim: "#2f332f", light: "#7be04a", look: "ring" },
  x360: { entry: "tray", w: 1.02, h: 0.27, d: 0.8, body: "#dfe1dd", trim: "#b9bdb8", light: "#8ee34c", look: "ring" },
  xone: { entry: "slot", w: 1.08, h: 0.24, d: 0.86, body: "#1a1b1c", trim: "#303234", light: "#f2f6f2", look: "split" },
  xseries: { entry: "slot", w: 1, h: 0.44, d: 0.86, body: "#17181a", trim: "#2a2c2f", light: "#f2f6f2" },
  gamecube: { entry: "lid", w: 0.76, h: 0.48, d: 0.74, body: "#4b4683", trim: "#36325f", light: "#ffa24a", look: "buttons" },
  wii: { entry: "slot", w: 0.9, h: 0.22, d: 0.86, body: "#e9ebee", trim: "#c3c8ce", light: "#5cc9ff" },
  wiiu: { entry: "slot", w: 0.98, h: 0.2, d: 0.9, body: "#17191c", trim: "#2c3035", light: "#5cc9ff" },
  saturn: { entry: "lid", w: 1, h: 0.24, d: 0.76, body: "#2b2c31", trim: "#1c1d21", light: "#6be07a", look: "buttons" },
  dreamcast: { entry: "lid", w: 0.9, h: 0.27, d: 0.78, body: "#e6e7e6", trim: "#bcbebd", light: "#ff8c3c", look: "buttons" },
  snes: { entry: "top", w: 0.94, h: 0.26, d: 0.66, body: "#c6c4cd", trim: "#77709c", light: "#ff5b4d", look: "buttons" },
  nes: { entry: "top", w: 0.96, h: 0.3, d: 0.66, body: "#c9c7c1", trim: "#3b3a3c", light: "#ff4a3c", look: "split" },
  n64: { entry: "top", w: 0.94, h: 0.26, d: 0.62, body: "#3c3f45", trim: "#26282c", light: "#ff5b4d", look: "buttons" },
  genesis: { entry: "top", w: 0.98, h: 0.22, d: 0.68, body: "#1a1b1e", trim: "#303237", light: "#ff4a3c", look: "buttons" },
  retro: { entry: "top", w: 0.94, h: 0.27, d: 0.66, body: "#55555c", trim: "#35353b", light: "#ffc24a", look: "buttons" },
  gb: { entry: "hand", w: 0.42, h: 0.66, d: 0.12, body: "#c5c6c1", trim: "#8f928b", light: "#c6dc7a" },
  gba: { entry: "hand", w: 0.92, h: 0.5, d: 0.12, body: "#4d4a8c", trim: "#37346a", light: "#8fd0ff" },
  nds: { entry: "hand", w: 0.72, h: 0.44, d: 0.11, body: "#d5d8dc", trim: "#a4a9af", light: "#8fd0ff" },
  "3ds": { entry: "hand", w: 0.76, h: 0.44, d: 0.11, body: "#2b8fa3", trim: "#1e6877", light: "#8fd0ff" },
  psp: { entry: "hand", w: 1, h: 0.45, d: 0.12, body: "#17181b", trim: "#303238", light: "#8fd0ff" },
  vita: { entry: "hand", w: 1, h: 0.46, d: 0.1, body: "#15171b", trim: "#2d3037", light: "#7db8ff" },
  switch: { entry: "hand", w: 1.1, h: 0.46, d: 0.09, body: "#24262b", trim: "#3a3d44", light: "#ff6a5e" },
  switch2: { entry: "hand", w: 1.2, h: 0.51, d: 0.09, body: "#17181b", trim: "#2c2e33", light: "#ff5a4e" },
};

export const deviceOf = (platform: string): Device => DEVICES[platform] ?? DEVICES.pc;
