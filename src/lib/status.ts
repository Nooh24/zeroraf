// Play status and star rating shown on cases, details and filters.

import type { PlayStatus } from "../types";

export const STATUSES: { key: Exclude<PlayStatus, "">; label: string; icon: string; color: string }[] = [
  { key: "playing", label: "ألعبها الآن", icon: "▶", color: "#5ab0ff" },
  { key: "completed", label: "خلّصتها", icon: "✓", color: "#4fd18b" },
  { key: "backlog", label: "مؤجلة", icon: "⏳", color: "#f2b84b" },
  { key: "dropped", label: "تركتها", icon: "✕", color: "#ff6b7a" },
];

export function statusInfo(s: PlayStatus | undefined) {
  return STATUSES.find((x) => x.key === s) ?? null;
}

export function stars(n: number | undefined): string {
  const r = Math.max(0, Math.min(5, n ?? 0));
  return r ? "★".repeat(r) + "☆".repeat(5 - r) : "";
}
