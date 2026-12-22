// Move a background picture left / right / up / down: arrow buttons (pad or
// mouse) or dragging the preview. Values are background-position percentages.

import { useRef } from "react";

interface Props {
  url: string | null;
  x: number;
  y: number;
  onChange: (x: number, y: number) => void;
  /** Arrow-row id prefix for pad navigation. */
  row?: string;
}

const STEP = 5;
const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

export function BgPosition({ url, x, y, onChange, row = "bp" }: Props) {
  const drag = useRef<{ sx: number; sy: number; x: number; y: number; w: number; h: number } | null>(null);
  // The arrows move the view over the picture: → shows more of its right
  // side, ↓ more of its bottom (dragging still moves the picture itself).
  const move = (dx: number, dy: number) => onChange(clamp(x + dx * STEP), clamp(y + dy * STEP));

  return (
    <div className="bg-pos-wrap">
      <div className="bg-pos-preview" title="حرّك الخلفية بالأسهم أو اسحبها بالماوس."
        style={{ backgroundImage: url ? `url("${url}")` : undefined, backgroundPosition: `${x}% ${y}%`, "--px": `${x}%`, "--py": `${y}%` } as React.CSSProperties}
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          drag.current = { sx: e.clientX, sy: e.clientY, x, y, w: r.width, h: r.height };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          onChange(clamp(d.x - ((e.clientX - d.sx) / d.w) * 100), clamp(d.y - ((e.clientY - d.sy) / d.h) * 100));
        }}
        onPointerUp={() => (drag.current = null)} />
      <div className="bg-pos" dir="ltr">
        <span />
        <button data-nav data-nav-row={`${row}1`} className="btn small" aria-label="فوق" onClick={() => move(0, -1)}>↑</button>
        <span />
        <button data-nav data-nav-row={`${row}2`} className="btn small" aria-label="يسار" onClick={() => move(-1, 0)}>←</button>
        <button data-nav data-nav-row={`${row}2`} className="btn small" aria-label="توسيط" onClick={() => onChange(50, 50)}>●</button>
        <button data-nav data-nav-row={`${row}2`} className="btn small" aria-label="يمين" onClick={() => move(1, 0)}>→</button>
        <span />
        <button data-nav data-nav-row={`${row}3`} className="btn small" aria-label="تحت" onClick={() => move(0, 1)}>↓</button>
        <span />
      </div>
    </div>
  );
}
