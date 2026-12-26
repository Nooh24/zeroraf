// Scans of the real box keep their own shape on the shelf (nothing is cut
// off), instead of being fitted into the platform's usual box shape.

import { useEffect, useState } from "react";
import type { Game } from "../types";
import { fileUrl } from "../api";
import { caseRatio } from "./platforms";

const shapes = new Map<string, number>();

/** Width / height of the game's box. */
export function useBoxRatio(game: Game | undefined, style: "physical" | "digital"): number {
  const src = game?.boxScan && style === "physical" ? fileUrl(game.coverThumb ?? game.coverFull, game.updatedAt) : null;
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!src || shapes.has(src)) return;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (!img.naturalHeight) return;
      shapes.set(src, Math.max(0.5, Math.min(1.1, img.naturalWidth / img.naturalHeight)));
      if (alive) redraw((n) => n + 1);
    };
    img.src = src;
    return () => { alive = false; };
  }, [src]);
  return (src && shapes.get(src)) || (game ? caseRatio(game.platform, style) : 0.64);
}
