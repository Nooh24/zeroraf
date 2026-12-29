// The four thin sides of a game box, shared by the shelf and the 3D viewer:
//  * spine: the scan when there is one, otherwise a printed one: the cover art
//    carried round the fold, the platform's label, the title and our mark;
//  * opening edge: the two plastic shells with the seam between them, the
//    clasps and the thumb notch the case is opened with;
//  * top and bottom: the same two shells seen from above and below.
// They hang behind the front face, `--thick` deep (see .case-depth).

import { memo } from "react";
import type { Game } from "../types";
import { fileUrl } from "../api";
import { caseBand } from "../lib/platforms";
import { fallbackColors } from "../lib/color";
import { boxOf } from "../lib/boxes";

/** Title size as a share of the box height: one line, or two when it is long. */
function titleFit(title: string): { size: number; two: boolean } {
  const n = Math.max(4, Array.from(title).length);
  const one = Math.min(0.054, 0.68 / (n * 0.6));
  if (one >= 0.03) return { size: one, two: false };
  return { size: Math.max(0.017, Math.min(0.03, (0.66 * 2) / (n * 0.72))), two: true };
}

const artOf = (game: Game): React.CSSProperties => {
  const [a, b] = game.colors.length >= 2 ? game.colors : fallbackColors(game.title);
  const cover = fileUrl(game.coverThumb ?? game.coverFull, game.updatedAt);
  return cover ? { backgroundImage: `url("${cover}")` } : { background: `linear-gradient(160deg, ${a}, ${b})` };
};

/** What is printed on the spine. */
export function SpineFace({ game, showBand }: { game: Game; showBand: boolean }) {
  const p = caseBand(game);
  const art = artOf(game);
  const fit = titleFit(game.title);
  return (
    <>
      {game.coverSpine ? (
        <div className="sp-scan" style={{ backgroundImage: `url("${fileUrl(game.coverSpine, game.updatedAt)}")` }} />
      ) : (
        <div className={`sp-print ${boxOf(game).band ? "banded" : ""}`}>
          <div className="sp-art" style={art} />
          {showBand && <div className="sp-band" style={{ background: p.color, color: p.text }}><span>{p.label}</span></div>}
          <div className={`sp-title ${fit.two ? "two" : ""}`} style={{ fontSize: `calc(var(--case-h) * ${fit.size.toFixed(4)})` }}>
            <span dir="auto" data-no-tr>{game.title}</span>
          </div>
          {showBand && boxOf(game).band && <div className="sp-band end" style={{ background: p.color }} />}
        </div>
      )}
      <div className="sp-gloss" />
    </>
  );
}

/** The opening edge: the lid's shell is its left half, the tray's its right half. */
export function EdgeFace({ game }: { game: Game }) {
  const art = artOf(game);
  const type = boxOf(game).type;
  // Cardboard: the picture runs round the corner, nothing opens here.
  if (type === "carton") return <div className="ed-carton" style={art} />;
  // CD case: the clear lid over the dark tray, and the two small finger tabs.
  if (type === "jewel") {
    return (
      <div className="ed-jewel">
        <i className="lid" /><i className="tray-dark" /><i className="base" />
        <b style={{ top: "9%" }} /><b style={{ bottom: "9%" }} />
      </div>
    );
  }
  return (
    <>
      {/* The printed sheet shows at both rims, under the clear sleeve. */}
      <div className="ed-sheet front" style={art} />
      <div className="ed-sheet rear" style={art} />
      <svg viewBox="0 0 100 1000" preserveAspectRatio="none">
        {/* seam between the lid and the tray */}
        <rect x="47" y="0" width="6" height="1000" fill="#020304" />
        <rect x="45.4" y="0" width="1.6" height="1000" fill="#fff" opacity="0.28" />
        <rect x="53" y="0" width="1.6" height="1000" fill="#fff" opacity="0.16" />
        {/* clasps */}
        {[190, 750].map((y) => (
          <g key={y}>
            <rect x="30" y={y} width="40" height="60" rx="5" ry="5" fill="#000" opacity="0.6" />
            <rect x="33" y={y + 4} width="34" height="50" rx="4" ry="4" className="ed-clasp" />
            <rect x="33" y={y + 4} width="34" height="3" fill="#fff" opacity="0.4" />
            <rect x="33" y={y + 27} width="34" height="3" fill="#000" opacity="0.55" />
          </g>
        ))}
        {/* thumb notch: cut into both shells */}
        <path d="M22 400 C22 380 78 380 78 400 V600 C78 620 22 620 22 600 Z" fill="#000" opacity="0.55" />
        <path d="M27 408 C27 390 73 390 73 408 V592 C73 610 27 610 27 592 Z" fill="#07090c" />
        <path d="M27 520 V592 C27 610 73 610 73 592 V520 C73 575 27 575 27 520 Z" className="ed-notch" />
        <rect x="48.5" y="394" width="3" height="212" fill="#000" />
        <path d="M22 600 C22 620 78 620 78 600" fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="2.5" />
        {/* grip ribs above and below the notch */}
        {[352, 364, 376, 624, 636, 648].map((y) => <rect key={y} x="28" y={y} width="44" height="4" fill="#fff" opacity="0.16" />)}
      </svg>
    </>
  );
}

export const BoxSides = memo(function BoxSides({ game, showBand }: { game: Game; showBand: boolean }) {
  return (
    <div className="case-depth" aria-hidden>
      <div className="cd cd-spine"><SpineFace game={game} showBand={showBand} /></div>
      <div className="cd cd-edge"><EdgeFace game={game} /></div>
      <div className="cd cd-top" />
      <div className="cd cd-bottom" />
      <div className="cd cd-back" />
    </div>
  );
});
