// The platform folders as arcade machines ("صالة أركيد"): a real 3D cabinet per
// folder with a lit marquee, a tube screen, a stick and buttons, and a coin
// door. The machine in front is switched on and shows its games one by one.
// The shape is our own; no maker's machine or artwork is copied.

import { useEffect, useId, useState } from "react";

/** The side outline from the back top corner round to the back bottom one:
 *  [depth, height], as shares of the cabinet's height. */
const PROFILE: [number, number][] = [
  [0, 0], [0.4, 0], [0.42, 0.14], [0.27, 0.165], [0.31, 0.56], [0.46, 0.615], [0.46, 0.66], [0.38, 0.69], [0.38, 1], [0, 1],
];
const DEPTH = 0.46;
/** Front panels: which part each step of the outline is. */
const PARTS = ["top", "marquee", "under", "screen", "panel", "lip", "under", "body"] as const;
export const CABINET_RATIO = 0.56; // width to height

interface Props {
  h: number;
  label: string;
  colors: [string, string];
  covers: string[];
  /** Picture chosen by the user (or the game's cover): shown on the screen by itself. */
  image?: string;
  emblem: React.ReactNode;
  on: boolean;
  /** Changing pictures on the screen (off while a dialog covers the page). */
  playing: boolean;
  start: string;
}

export function Cabinet({ h, label, colors, covers, image, emblem, on, playing, start }: Props) {
  const w = h * CABINET_RATIO;
  const [k, setK] = useState(0);
  const clip = useId();
  const shows = image ? [image] : covers;
  useEffect(() => {
    if (!on || !playing || shows.length < 2) return;
    const t = window.setInterval(() => setK((n) => n + 1), 2600);
    return () => clearInterval(t);
  }, [on, playing, shows.length]);
  const at = (n: number) => shows[(k + n + shows.length) % shows.length];
  const pic = shows.length ? at(0) : null;
  const size = Math.min(0.075, 0.62 / Math.max(4, Array.from(label).length)) * h;

  const inside = (part: (typeof PARTS)[number]) => {
    switch (part) {
      case "marquee": return <div className="cab-sign"><span dir="auto" style={{ fontSize: size }}>{label}</span></div>;
      case "screen": return (
        <div className="cab-bezel">
          <div className="cab-tube">
            {on ? pic && <>
              <div className="cab-blur" style={{ backgroundImage: `url("${pic}")` }} />
              {/* The games before and after it, dim at the sides. */}
              {shows.length > 2 && <><img key={`p${at(-1)}`} className="side l" src={at(-1)} alt="" draggable={false} /><img key={`n${at(1)}`} className="side r" src={at(1)} alt="" draggable={false} /></>}
              <img key={pic} className={image ? "fill" : ""} src={pic} alt="" draggable={false} />
            </> : pic && <div className="cab-idle" style={{ backgroundImage: `url("${pic}")` }} />}
            {(!on || !pic) && emblem}
            {on && <div className="cab-start">{start}</div>}
            <div className="cab-lines" />
          </div>
        </div>
      );
      case "panel": return (
        <div className="cab-deck">
          <i className="cab-boot" />
          <span className="cab-buttons">{Array.from({ length: 6 }, (_, i) => <i key={i} />)}</span>
        </div>
      );
      case "body": return <>
        <div className="cab-stripe" />
        <div className="cab-badge">{emblem}</div>
        <div className="cab-coin"><i /><i /></div>
      </>;
      default: return null;
    }
  };

  const outline = PROFILE.map(([z, y]) => `${(z * 100).toFixed(1)},${(y * 100).toFixed(1)}`).join(" ");
  const side = (key: "l" | "r") => (
    <svg key={key} className={`cab-side ${key}`} viewBox={`0 0 ${DEPTH * 100} 100`} preserveAspectRatio="none" aria-hidden
      style={{ width: DEPTH * h, height: h, transform: `translate3d(${key === "l" ? 0 : w}px,0,${(-DEPTH / 2) * h}px) rotateY(-90deg)` }}>
      <polygon points={outline} fill="var(--c2)" />
      <polygon points={outline} fill="#05070c" opacity="0.45" />
      <clipPath id={clip + key}><polygon points={outline} /></clipPath>
      <g clipPath={`url(#${clip + key})`}>
      <path d="M0 62 L46 24 V38 L0 76 Z" fill="var(--neon)" opacity="0.8" />
      <path d="M0 80 L46 42 V47 L0 85 Z" fill="#fff" opacity="0.5" />
      <path d="M0 89 L46 51 V54 L0 92 Z" fill="var(--neon)" opacity="0.6" />
      </g>
      <polygon points={outline} fill="none" stroke="var(--neon)" strokeWidth="1.4" />
    </svg>
  );
  return (
    <div className={`cab ${on ? "on" : ""}`} style={{ width: w, height: h, "--ch": `${h}px`, "--c1": colors[0], "--c2": colors[1] } as React.CSSProperties}>
      <div className="cab-pool" />
      {side("l")}
      {side("r")}
      {PARTS.map((part, i) => {
        const [z1, y1] = PROFILE[i], [z2, y2] = PROFILE[i + 1];
        const len = Math.hypot(z2 - z1, y2 - y1) * h;
        const tilt = (Math.atan2(z2 - z1, y2 - y1) * 180) / Math.PI;
        return (
          <div key={i} className={`cab-part ${part}`} style={{ width: w, height: len, transform: `translate3d(0,${y1 * h}px,${(z1 - DEPTH / 2) * h}px) rotateX(${tilt.toFixed(2)}deg)` }}>
            {inside(part)}
          </div>
        );
      })}
      {/* The stick stands up from the panel. */}
      <div className="cab-stick" style={{ transform: `translateZ(${(0.39 - DEPTH / 2) * h}px)` }}><i /><b /></div>
    </div>
  );
}
