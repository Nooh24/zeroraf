import { dateLocale } from "./i18n";
// Colour helpers. Dominant cover colours are computed in Rust on import and
// stored in the DB; these helpers only derive fallbacks and glow tints.

/** Deterministic pleasant colour pair from a string (for games without icon colours). */
export function fallbackColors(seed: string): [string, string] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return [`hsl(${hue} 65% 45%)`, `hsl(${(hue + 40) % 360} 70% 18%)`];
}

/** Colour used for the background glow of a game. */
export function glowColor(colors: string[], title: string, accent: string): string {
  if (colors.length) return colors[0];
  return fallbackColors(title)[0] ?? accent;
}

export function formatBytes(n: number): string {
  if (!n) return "";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n >= 10 || i < 3 ? 0 : 1)} ${units[i]}`;
}

export function formatPlaytime(secs: number): string {
  if (!secs) return "لم تُلعب بعد";
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60);
  if (h === 0) return `${m} دقيقة`;
  return `${h} ساعة${m ? ` و ${m} دقيقة` : ""}`;
}

export function formatDate(unix: number): string {
  if (!unix) return "أبداً";
  return new Date(unix * 1000).toLocaleDateString(dateLocale(), { year: "numeric", month: "short", day: "numeric" });
}
