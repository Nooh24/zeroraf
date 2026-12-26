// Starting a game: its glow goes out, the box comes toward you, slowly at
// first and then fast and out of focus, while the screen goes black; the game
// opens from the black. Games only: folders keep their own animations.

import type { Game } from "../types";
import { GameCase } from "./GameCase";

/** From pressing A to a black screen. */
export const ZOOM_MS = 760;

export interface ZoomFrom { game: Game; x: number; y: number; h: number }

/** Where the selected box is on the screen (the middle when it isn't shown). */
export function zoomFrom(game: Game): ZoomFrom {
  const r = document.querySelector(".shelf-item.selected .case, .grid-item.selected .case")?.getBoundingClientRect();
  if (r && r.height > 40) return { game, x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height };
  return { game, x: innerWidth / 2, y: innerHeight * 0.45, h: innerHeight * 0.48 };
}

export function LaunchZoom({ from, leaving, caseStyle, showBand }: {
  from: ZoomFrom; leaving: boolean; caseStyle: "physical" | "digital"; showBand: boolean;
}) {
  const w = from.h * 0.8;
  return (
    <div className={`launch-zoom ${leaving ? "leaving" : ""}`} style={{ "--zoom-ms": `${ZOOM_MS}ms` } as React.CSSProperties}>
      <div className="lz-black" />
      <div className="lz-box" style={{
        left: from.x - w / 2, top: from.y - from.h / 2, width: w, height: from.h,
        "--case-h": `${from.h}px`, "--case-w": `${w}px`,
        "--to-x": `${(innerWidth / 2 - from.x) * 0.6}px`, "--to-y": `${(innerHeight / 2 - from.y) * 0.6}px`,
      } as React.CSSProperties}>
        <GameCase game={from.game} hi caseStyle={caseStyle} showBand={showBand} />
      </div>
    </div>
  );
}
