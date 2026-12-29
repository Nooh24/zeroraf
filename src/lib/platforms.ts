// Generic platform styling. ZERORAF draws its own coloured band on each
// case: no official logos are used, only a name and a colour.

import { boxOf, boxPlatform } from "./boxes";
import { collectionOf } from "./collections";

export interface PlatformInfo {
  label: string; // text printed on the case band
  color: string; // band colour
  text: string; // band text colour
}

export const PLATFORMS: Record<string, PlatformInfo> = {
  steam: { label: "STEAM", color: "#1b2838", text: "#c7d5e0" },
  epic: { label: "EPIC", color: "#2a2a2a", text: "#ffffff" },
  gog: { label: "GOG", color: "#5c2d91", text: "#ffffff" },
  xbox: { label: "XBOX PC", color: "#107c10", text: "#ffffff" },
  ea: { label: "EA", color: "#ff4747", text: "#ffffff" },
  ubisoft: { label: "UBISOFT", color: "#0070ff", text: "#ffffff" },
  battlenet: { label: "BATTLE.NET", color: "#148eff", text: "#ffffff" },
  amazon: { label: "AMAZON", color: "#ff9900", text: "#111111" },
  riot: { label: "RIOT", color: "#d13639", text: "#ffffff" },
  itch: { label: "ITCH.IO", color: "#fa5c5c", text: "#ffffff" },
  pc: { label: "PC", color: "#3a4450", text: "#ffffff" },
  ps1: { label: "PS1", color: "#7a7a85", text: "#ffffff" },
  ps2: { label: "PS2", color: "#1a3d8f", text: "#ffffff" },
  ps3: { label: "PS3", color: "#111111", text: "#e6e6e6" },
  ps4: { label: "PS4", color: "#00439c", text: "#ffffff" },
  ps5: { label: "PS5", color: "#f2f2f2", text: "#111111" },
  psp: { label: "PSP", color: "#2b2b2b", text: "#ffffff" },
  vita: { label: "PS VITA", color: "#1c3f94", text: "#ffffff" },
  xboxog: { label: "XBOX", color: "#1e6b1e", text: "#ffffff" },
  xone: { label: "XBOX ONE", color: "#107c10", text: "#ffffff" },
  xseries: { label: "XBOX SERIES", color: "#0e7a0d", text: "#ffffff" },
  "3ds": { label: "3DS", color: "#d12228", text: "#ffffff" },
  saturn: { label: "SATURN", color: "#2d2d6b", text: "#ffffff" },
  gamecube: { label: "GAMECUBE", color: "#6a5acd", text: "#ffffff" },
  wii: { label: "WII", color: "#e8e8e8", text: "#1c88c7" },
  wiiu: { label: "WII U", color: "#1aa3d9", text: "#ffffff" },
  switch: { label: "SWITCH", color: "#e60012", text: "#ffffff" },
  switch2: { label: "SWITCH 2", color: "#e60012", text: "#ffffff" },
  x360: { label: "XBOX 360", color: "#5dc21e", text: "#ffffff" },
  retro: { label: "RETRO", color: "#8b4513", text: "#ffffff" },
  snes: { label: "SNES", color: "#5a4e9e", text: "#ffffff" },
  nes: { label: "NES", color: "#b22222", text: "#ffffff" },
  n64: { label: "N64", color: "#2e7d32", text: "#ffffff" },
  gba: { label: "GBA", color: "#4b0082", text: "#ffffff" },
  gb: { label: "GAME BOY", color: "#8b9a46", text: "#111111" },
  nds: { label: "DS", color: "#9e9e9e", text: "#111111" },
  genesis: { label: "MEGA DRIVE", color: "#000000", text: "#ffffff" },
  dreamcast: { label: "DREAMCAST", color: "#f57c00", text: "#ffffff" },
};

export function platformInfo(key: string): PlatformInfo {
  return PLATFORMS[key] ?? { label: key.toUpperCase() || "PC", color: "#3a4450", text: "#ffffff" };
}

/** Where a game is from: PC games show their store (STEAM, EPIC…), others their console. */
export function homeOf(g: { platform: string; source: string }): PlatformInfo {
  if (g.platform === "pc" && PLATFORMS[g.source]) return PLATFORMS[g.source];
  return platformInfo(g.platform);
}

/** Band shown on a case: where the game is from, or the strip that belongs to the box. */
export function caseBand(g: { platform: string; source: string; boxFrom?: string; boxCase?: string }): PlatformInfo {
  return boxOf(g).band ? platformInfo(boxPlatform(g)) : homeOf(g);
}

/**
 * Width / height of a whole case (band included).
 * "digital": the 2:3 store-art look. "physical": the real box of each platform:
 * DVD cases, the slightly wider Blu-ray cases, near-square CD cases, tall
 * Switch / PSP cases, and so on.
 */
export const DIGITAL_RATIO = 0.64;
export const PHYSICAL_MAX_RATIO = 0.8; // shelf spacing is based on the common widest case
const PHYSICAL: Record<string, number> = {
  ps3: 0.8, ps4: 0.8, ps5: 0.8, xone: 0.8, xseries: 0.8, // Blu-ray
  ps1: 0.9, saturn: 0.9, dreamcast: 0.9, nds: 0.88, "3ds": 0.88, // CD / DS cases
  switch: 0.62, switch2: 0.62, vita: 0.62, psp: 0.58, // tall cases
  gba: 0.84, gb: 0.84, snes: 0.74, n64: 0.74,
  wiiu: 0.72,
};
export function caseRatio(platform: string, style: "physical" | "digital"): number {
  if (style === "digital") return DIGITAL_RATIO;
  return PHYSICAL[platform] ?? 0.71; // DVD: PC, PS2, Xbox, 360, GameCube, Wii…
}

// ---------------------------------------------------------------------------
// Platform home screen: one tile per platform the library has games for.

export type Family = "pc" | "xbox" | "playstation" | "nintendo" | "sega" | "retro";

export interface GroupInfo {
  label: string; // big text on the tile and the boot screen
  name: string; // Arabic / full name under it
  family: Family;
  colors: [string, string]; // tile gradient
}

export const GROUPS: Record<string, GroupInfo> = {
  pc: { label: "PC", name: "ألعاب الكمبيوتر", family: "pc", colors: ["#2b3a55", "#0d1320"] },
  xbox: { label: "XBOX", name: "Xbox", family: "xbox", colors: ["#138a13", "#06260a"] },
  ps5: { label: "PS5", name: "PlayStation 5", family: "playstation", colors: ["#dfe6f2", "#46566e"] },
  ps4: { label: "PS4", name: "PlayStation 4", family: "playstation", colors: ["#0a4fb5", "#04163a"] },
  ps3: { label: "PS3", name: "PlayStation 3", family: "playstation", colors: ["#3a3f48", "#07080a"] },
  ps2: { label: "PS2", name: "PlayStation 2", family: "playstation", colors: ["#1f47a8", "#060f2e"] },
  ps1: { label: "PS1", name: "PlayStation", family: "playstation", colors: ["#8d8f99", "#2a2b31"] },
  psp: { label: "PSP", name: "PlayStation Portable", family: "playstation", colors: ["#4a4a4a", "#101010"] },
  vita: { label: "VITA", name: "PlayStation Vita", family: "playstation", colors: ["#2856b8", "#0a1a40"] },
  switch2: { label: "SWITCH 2", name: "Nintendo Switch 2", family: "nintendo", colors: ["#d3121c", "#140607"] },
  switch: { label: "SWITCH", name: "Nintendo Switch", family: "nintendo", colors: ["#e60012", "#5a0008"] },
  wiiu: { label: "WII U", name: "Nintendo Wii U", family: "nintendo", colors: ["#1aa3d9", "#073a4f"] },
  wii: { label: "WII", name: "Nintendo Wii", family: "nintendo", colors: ["#c9d3dc", "#4b5560"] },
  gamecube: { label: "GAMECUBE", name: "Nintendo GameCube", family: "nintendo", colors: ["#6a5acd", "#1d1640"] },
  "3ds": { label: "3DS", name: "Nintendo 3DS", family: "nintendo", colors: ["#d12228", "#3e070a"] },
  nds: { label: "DS", name: "Nintendo DS", family: "nintendo", colors: ["#9ea4ab", "#33373c"] },
  n64: { label: "N64", name: "Nintendo 64", family: "nintendo", colors: ["#2e7d32", "#0b240d"] },
  snes: { label: "SNES", name: "Super Nintendo", family: "nintendo", colors: ["#5a4e9e", "#1a1630"] },
  nes: { label: "NES", name: "Nintendo Entertainment System", family: "nintendo", colors: ["#b22222", "#300808"] },
  gba: { label: "GBA", name: "Game Boy Advance", family: "nintendo", colors: ["#4b0082", "#16002a"] },
  gb: { label: "GAME BOY", name: "Game Boy", family: "nintendo", colors: ["#8b9a46", "#2a2f14"] },
  genesis: { label: "MEGA DRIVE", name: "Sega Mega Drive / Genesis", family: "sega", colors: ["#2a2a2a", "#000000"] },
  saturn: { label: "SATURN", name: "Sega Saturn", family: "sega", colors: ["#2d2d6b", "#0b0b22"] },
  dreamcast: { label: "DREAMCAST", name: "Sega Dreamcast", family: "sega", colors: ["#f57c00", "#3d1f00"] },
  retro: { label: "RETRO", name: "ألعاب كلاسيكية", family: "retro", colors: ["#8b4513", "#2a1406"] },
};
const GROUP_ORDER = Object.keys(GROUPS);

/** What covers can be looked up for, the newest of each family first. */
export const CONSOLES = [
  "pc", "ps5", "ps4", "ps3", "ps2", "ps1", "psp", "vita", "xseries", "xone", "x360", "xboxog",
  "switch2", "switch", "wiiu", "wii", "gamecube", "3ds", "nds", "n64", "snes", "nes", "gba", "gb", "genesis", "saturn", "dreamcast",
];

/** Which home-screen tile a game belongs to. Xbox app (PC) games go with the Xbox consoles. */
export function platformGroup(g: { platform: string; source: string }): string {
  if (g.source === "xbox" || ["xboxog", "x360", "xone", "xseries"].includes(g.platform)) return "xbox";
  return GROUPS[g.platform] ? g.platform : g.platform === "pc" ? "pc" : "retro";
}

export function groupInfo(key: string): GroupInfo {
  const mine = collectionOf(key);
  if (mine) return { label: mine.name.trim() || "مجموعة", name: mine.name.trim() || "مجموعة", family: "playstation", colors: [mine.color ?? "#3f6fb5", "#0d1320"] };
  return GROUPS[key] ?? { label: key.toUpperCase(), name: key, family: "retro", colors: ["#3a4450", "#0d1117"] };
}

export function sortGroups(keys: string[]): string[] {
  return [...keys].sort((a, b) => GROUP_ORDER.indexOf(a) - GROUP_ORDER.indexOf(b));
}

/** Arabic display name for the source badge. */
export function sourceLabel(source: string): string {
  if (source.startsWith("emu:")) return "محاكي";
  const map: Record<string, string> = {
    steam: "Steam", epic: "Epic", gog: "GOG", xbox: "Xbox", ea: "EA", ubisoft: "Ubisoft",
    battlenet: "Battle.net", amazon: "Amazon", riot: "Riot", itch: "itch.io",
    indie: "مستقلة", manual: "يدوية",
  };
  return map[source] ?? source;
}
