// Two small judgements about a library entry: is it a game at all, and is it
// an Arabic translation? Both only suggest; the user decides.

import type { Game } from "../types";

// Emulators, launchers and tools that stores and folders list next to games.
const PROGRAMS = /\b(duckstation|pcsx2|rpcs3|ppsspp|dolphin emulator|retroarch|xemu|xenia|cemu|ryujinx|yuzu|citra|azahar|vita3k|shadps4|melonds|mgba|snes9x|epsxe|flycast|redream|mame|wallpaper (engine|alive)|lively wallpaper|steamvr|steamworks|proton|obs studio|blender|3dmark|msi afterburner|rivatuner|cheat engine|vortex|mod organizer|reshade|dlss swapper|lossless scaling|soundpad|voicemod|discord|spotify)\b/i;
const KINDS = /\b(launcher|redistributables?|dedicated server|soundtrack|artbook|digital art book|sdk|mod(ding)? (kit|tools?)|creation kit|level editor|benchmark|crash ?reporter|uninstall(er)?|setup|configuration tool|driver booster)\b/i;

/** Looks like a program, not a game. Files played in an emulator are games. */
export function looksLikeProgram(g: Game): boolean {
  if (g.source.startsWith("emu:") || g.launchType === "emulator") return false;
  return PROGRAMS.test(g.title) || KINDS.test(g.title);
}

const KEPT = "zr.programs.kept"; // left on the shelf by the user
const LATER = "zr.programs.later"; // asked about once already
const ids = (k: string): number[] => {
  try { const v = JSON.parse(localStorage.getItem(k) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
};
const add = (k: string, more: number[]) => localStorage.setItem(k, JSON.stringify([...new Set([...ids(k), ...more])]));
export const keepPrograms = (list: number[]) => add(KEPT, list);
export const askLater = (list: number[]) => add(LATER, list);

/** Entries to ask the user about; `fresh` = only those never asked about. */
export function programs(all: Game[], fresh = false): Game[] {
  const skip = new Set([...ids(KEPT), ...(fresh ? ids(LATER) : [])]);
  return all.filter((g) => g.installed && !g.hidden && g.mergedInto === null && !skip.has(g.id) && looksLikeProgram(g));
}

const fileName = (p: string) => (p.split(/[\\/]/).pop() ?? "").replace(/\.[^.]+$/, "");
/** "Resident Evil 4AR", "Bully (Arabic).chd", "… معرّبة". */
function saysArabic(name: string): boolean {
  const n = name.replace(/[\u064B-\u0652]/g, "").trim();
  return /(^|[\s_\-([])AR[\s)\]]*$/.test(n) || /[a-z0-9]AR$/.test(n) || /\barabic\b/i.test(n) || /معرب|تعريب|عربي/.test(n);
}
/** What the names say, when the user has not said. */
export const arabicByName = (g: Game) => saysArabic(g.title) || saysArabic(fileName(g.romPath)) || saysArabic(fileName(g.installDir));
export const isArabic = (g: Game) => (g.arabic === "on" ? true : g.arabic === "off" ? false : arabicByName(g));
/** The value to keep for a choice: nothing when the names already say it. */
export const arabicChoice = (g: Game, on: boolean): Game["arabic"] => (on === arabicByName(g) ? "" : on ? "on" : "off");
