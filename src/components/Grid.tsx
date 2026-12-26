// The games as rows of covers. Only the rows on and around the screen are
// mounted; moving slides one layer (a transform), so it stays smooth with
// thousands of games.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Game } from "../types";
import { GameCase } from "./GameCase";
import { DIGITAL_RATIO, PHYSICAL_MAX_RATIO } from "../lib/platforms";

interface Props {
  games: Game[];
  index: number;
  caseStyle: "physical" | "digital";
  showBand: boolean;
  /** Height share chosen for the shelf's cases; the grid's follow it, smaller. */
  sizeShare: number;
  speed: number;
  onSelect: (i: number) => void;
  onLaunch: (i: number) => void;
  /** Games per row, for moving up and down. */
  onColumns: (n: number) => void;
}

const HEADER = 164; // name, folder and page tabs
const INFO = 158; // title, its details and the button bar

function measure(style: Props["caseStyle"], share: number) {
  const vw = window.innerWidth, vh = window.innerHeight;
  const area = vh - HEADER - INFO;
  // About two rows at the usual size; never taller than the space for one.
  const h = Math.round(Math.max(120, Math.min(area * 0.86, area * share * 1.05)));
  const w = Math.round(h * (style === "physical" ? PHYSICAL_MAX_RATIO : DIGITAL_RATIO));
  const gap = Math.round(h * 0.11);
  const cols = Math.max(3, Math.floor((vw * 0.92 + gap) / (w + gap)));
  return { w, h, gap, cols, area, rowH: h + gap, left: Math.round((vw - cols * (w + gap) + gap) / 2), info: vh - INFO + 8 };
}

export function Grid({ games, index, caseStyle, showBand, sizeShare, speed, onSelect, onLaunch, onColumns }: Props) {
  const [m, setM] = useState(() => measure(caseStyle, sizeShare));
  useEffect(() => {
    const fit = () => setM(measure(caseStyle, sizeShare));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [caseStyle, sizeShare]);
  useLayoutEffect(() => {
    onColumns(m.cols);
    const root = document.documentElement.style;
    root.setProperty("--case-w", `${m.w}px`);
    root.setProperty("--case-h", `${m.h}px`);
    root.setProperty("--info-y", `${m.info}px`);
  }, [m, onColumns]);

  const rows = Math.ceil(games.length / m.cols);
  const row = Math.floor(index / m.cols);
  // The chosen row in the middle, without empty space past the ends.
  const total = rows * m.rowH - m.gap, pad = m.h * 0.1;
  const y = total + pad * 2 <= m.area ? (m.area - total) / 2 : Math.max(m.area - total - pad, Math.min(pad, m.area / 2 - (row * m.rowH + m.h / 2)));
  const near = Math.ceil(m.area / m.rowH) + 1;
  const from = Math.max(0, row - near) * m.cols, to = Math.min(games.length, (row + near + 1) * m.cols);

  const wheelLock = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    const now = performance.now();
    if (now - wheelLock.current < 110 || !e.deltaY) return;
    wheelLock.current = now;
    const i = index + Math.sign(e.deltaY) * m.cols;
    if (i >= 0 && Math.floor(i / m.cols) < rows) onSelect(Math.min(games.length - 1, i));
  };

  return (
    <div className="games-grid" style={{ top: HEADER, height: m.area }} onWheel={onWheel}>
      <div className="games-grid-layer" style={{ transform: `translate3d(0, ${Math.round(y)}px, 0)`, transitionDuration: `${Math.round(260 / Math.max(0.4, speed))}ms` }}>
        {games.slice(from, to).map((g, k) => {
          const i = from + k, on = i === index;
          return (
            <div key={g.id} className={`grid-item ${on ? "selected" : ""}`}
              style={{ left: m.left + (i % m.cols) * (m.w + m.gap), top: Math.floor(i / m.cols) * m.rowH, width: m.w, height: m.h }}
              onClick={() => (on ? onLaunch(i) : onSelect(i))}>
              <GameCase whole game={g} hi={on} caseStyle={caseStyle} showBand={showBand} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
