// Themes: a named copy of everything that sets the look and sound, so a
// whole style can be saved and switched in one press.

import type { SavedTheme, Settings } from "../types";

export const LOOK_KEYS = [
  "accentColor", "animationSpeed", "caseStyle", "showBand", "bgStrength", "soundPack", "shelfLayout",
  "musicStyle", "fontAr", "fontEn", "shelfTop", "shelfSize", "focusStyle", "homeLayout", "homeTop", "homeSize",
  "homeBg", "homeBgFile", "homeBgX", "homeBgY", "homeBgDim", "homeLogoDim", "folders",
] as const satisfies readonly (keyof Settings)[];

export function lookOf(s: Settings): Partial<Settings> {
  const out: Record<string, unknown> = {};
  for (const k of LOOK_KEYS) out[k] = structuredClone(s[k]);
  return out as Partial<Settings>;
}

export function applyLook(s: Settings, look: Partial<Settings>): Settings {
  const next = { ...s } as Record<string, unknown>;
  for (const k of LOOK_KEYS) if (look[k] !== undefined) next[k] = structuredClone(look[k]);
  return next as unknown as Settings;
}

/** Ready-made themes (only the keys they change). */
export const BUILT_IN: SavedTheme[] = [
  { name: "ARCADE N&H", look: { accentColor: "#5ab0ff", soundPack: "classic", musicStyle: "platform", shelfLayout: "arc", focusStyle: "pop", caseStyle: "physical", homeBg: "logo", homeLogoDim: 0.35, bgStrength: 0.6 } },
  { name: "نيون", look: { accentColor: "#ff3df0", soundPack: "space", musicStyle: "synthwave", shelfLayout: "coverflow", focusStyle: "pop", homeBg: "logo", homeLogoDim: 0.35, bgStrength: 0.45 } },
  { name: "هادئ", look: { accentColor: "#6fd3a8", soundPack: "soft", musicStyle: "calm", shelfLayout: "arc", focusStyle: "flat", homeBg: "logo", homeLogoDim: 0.45, bgStrength: 0.5, animationSpeed: 0.8 } },
  { name: "ريترو", look: { accentColor: "#ffb347", soundPack: "retro", musicStyle: "chiptune", shelfLayout: "big", focusStyle: "pop", caseStyle: "physical", bgStrength: 0.65 } },
  { name: "ليلة ممطرة", look: { accentColor: "#8aa8ff", soundPack: "crystal", musicStyle: "rain", shelfLayout: "arc", focusStyle: "flat", homeBg: "logo", homeLogoDim: 0.55, bgStrength: 0.4 } },
];

/** Does the current look match this theme (for the "on" mark)? */
export function isActive(s: Settings, t: SavedTheme): boolean {
  return Object.entries(t.look).every(([k, v]) => JSON.stringify((s as unknown as Record<string, unknown>)[k]) === JSON.stringify(v));
}
