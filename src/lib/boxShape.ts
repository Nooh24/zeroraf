// Scans of the real box keep their own shape on the shelf (nothing is cut
// off), instead of being fitted into the platform's usual box shape.

import { useEffect, useState } from "react";
import type { Game } from "../types";
import { fileUrl } from "../api";
import { caseRatio } from "./platforms";
import { boxOf, boxPlatform } from "./boxes";

const shapes = new Map<string, number>();

/** Width / height of the game's box. */
export function useBoxRatio(game: Game | undefined, style: "physical" | "digital", widest = 1.1): number {
  const src = game?.boxScan && style === "physical" ? fileUrl(game.coverThumb ?? game.coverFull, game.updatedAt) : null;
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!src || shapes.has(src)) return;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (!img.naturalHeight) return;
      shapes.set(src, Math.max(0.5, Math.min(1.5, img.naturalWidth / img.naturalHeight)));
      if (alive) redraw((n) => n + 1);
    };
    img.src = src;
    return () => { alive = false; };
  }, [src]);
  if (!game) return 0.64;
  const own = src ? shapes.get(src) : undefined;
  // Very wide boxes (SNES) are kept narrower on the shelf, whole in the viewer.
  const scan = own && Math.min(widest, own);
  // A CD case is wider than its booklet: the hinge strip stands beside it.
  if (scan) return boxOf(game).type === "jewel" ? Math.min(1.14, scan * 1.1) : scan;
  return caseRatio(boxPlatform(game), style);
}
