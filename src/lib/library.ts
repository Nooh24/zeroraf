// Pure helpers for filtering, sorting and jumping through the library.

import type { Game, SortMode } from "../types";
import type { FilterKind } from "../components/MainMenu";
import { platformGroup } from "./platforms";
import { isArabic } from "./tidy";
import { inCollection, isMine } from "./collections";

const collator = new Intl.Collator(["en", "ar"], { sensitivity: "base", numeric: true });

/** Title used for alphabetical sorting ("The Witcher" sorts under W). */
export function sortTitle(t: string): string {
  return t.replace(/^(the|a|an)\s+/i, "").trim();
}

export function normalize(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function visibleGames(all: Game[], filter: FilterKind, sort: SortMode, showHidden: boolean, query: string): Game[] {
  const q = normalize(query);
  let list = all.filter((g) => g.mergedInto === null && g.installed && (showHidden || !g.hidden));
  if (filter === "favorites") list = list.filter((g) => g.favorite);
  else if (filter === "arabic") list = list.filter(isArabic);
  else if (filter === "recent") list = list.filter((g) => g.lastPlayed > 0);
  else if (filter.startsWith("platform:")) {
    const p = filter.slice(9);
    list = list.filter((g) => g.platform === p);
  } else if (filter.startsWith("status:")) {
    const s = filter.slice(7);
    list = list.filter((g) => (g.status ?? "") === s);
  } else if (filter.startsWith("group:")) {
    const p = filter.slice(6);
    list = list.filter((g) => (isMine(p) ? inCollection(p, g) : platformGroup(g) === p));
  }
  if (q) {
    const words = q.split(" ");
    list = list.filter((g) => {
      const hay = normalize(`${g.title} ${g.platform} ${g.source} ${g.tags.join(" ")} ${g.serial}`);
      return words.every((w) => hay.includes(w));
    });
  }
  const effective: SortMode = filter === "recent" ? "recent" : sort;
  const byTitle = (a: Game, b: Game) => collator.compare(sortTitle(a.title), sortTitle(b.title));
  list.sort((a, b) => {
    switch (effective) {
      case "recent": return b.lastPlayed - a.lastPlayed || byTitle(a, b);
      case "playtime": return b.playtime - a.playtime || byTitle(a, b);
      case "added": return b.addedAt - a.addedAt || byTitle(a, b);
      case "rating": return (b.rating ?? 0) - (a.rating ?? 0) || byTitle(a, b);
      default: return byTitle(a, b);
    }
  });
  return list;
}

/** First letter of a title for R1 / L1 jumps ("The Witcher" → W, digits → #). */
export function letterOf(g: Game): string {
  const c = sortTitle(g.title).charAt(0).toUpperCase();
  return /[0-9]/.test(c) ? "#" : c || "#";
}

/**
 * R1 / L1: jump to the first game of the next / previous letter of the
 * alphabet that exists in the list (wrapping Z → A). Works in any sort order:
 * "first game" is the first one with that letter in the current order.
 */
/**
 * R1 / L1: always toward the right / left of the shelf (never wrapping round).
 * Sorted by name: to the next letter group (L1 inside a group first goes to
 * the group's first game). Any other order: `step` games.
 */
export function jumpIndex(list: Game[], from: number, dir: 1 | -1, byLetter = true, step = 5): number {
  if (!list.length) return 0;
  const last = list.length - 1;
  if (!byLetter) return Math.max(0, Math.min(last, from + dir * step));
  const cur = letterOf(list[from]);
  let i = from;
  if (dir > 0) {
    while (i < last && letterOf(list[i]) === cur) i++;
    return i;
  }
  // Left: start of this group, or of the previous one when already there.
  if (i > 0 && letterOf(list[i - 1]) === cur) {
    while (i > 0 && letterOf(list[i - 1]) === cur) i--;
    return i;
  }
  if (i === 0) return 0;
  i--;
  const prev = letterOf(list[i]);
  while (i > 0 && letterOf(list[i - 1]) === prev) i--;
  return i;
}

export function jumpLabel(g: Game | undefined): string {
  return g ? letterOf(g) : "";
}

/** Arabic count with the right noun form: 1 → لعبة واحدة, 2 → لعبتان, 3–10 → ألعاب, 11+ → لعبة. */
export function gamesCount(n: number): string {
  if (n === 1) return "لعبة واحدة";
  if (n === 2) return "لعبتان";
  if (n >= 3 && n <= 10) return `${n} ألعاب`;
  return `${n} لعبة`;
}
