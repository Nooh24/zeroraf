// The shelf carousel, built with CSS 3D transforms.
//
// Performance notes (1000+ games at 60 fps):
//  * Only ~19 cases around the selection are mounted (virtualisation).
//  * One float `pos` is spring-animated toward the selected index in a single
//    requestAnimationFrame loop; transforms are written straight to the DOM
//    through refs, so React re-renders only when the selection changes.
//  * Only transform/opacity change per frame (GPU-composited properties).

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Game, ShelfLayout } from "../types";
import { GameCase } from "./GameCase";
import { DIGITAL_RATIO, PHYSICAL_MAX_RATIO } from "../lib/platforms";

const WINDOW = 9; // cases mounted on each side of the selection

interface Props {
  games: Game[];
  index: number;
  speed: number; // animation speed multiplier from settings
  onSelect: (i: number) => void;
  onLaunch: (i: number) => void;
  caseStyle: "physical" | "digital";
  showBand: boolean;
  layout: ShelfLayout;
  /** Height share of the selected case. */
  sizeShare: number;
  /** "pop": space around the selected game and brought forward; "flat": in line with the rest. */
  focusStyle: "pop" | "flat";
}

export function Shelf({ games, index, speed, onSelect, onLaunch, caseStyle, showBand, layout, sizeShare, focusStyle }: Props) {
  const nodes = useRef(new Map<number, HTMLDivElement>());
  const pos = useRef(index);
  const vel = useRef(0);
  const target = useRef(index);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const [size, setSize] = useState(() => measure(caseStyle, layout, sizeShare, focusStyle));
  useEffect(() => setSize(measure(caseStyle, layout, sizeShare, focusStyle)), [caseStyle, layout, sizeShare, focusStyle]);

  target.current = index;

  // When the list itself changes (filter / sort), jump instead of animating across it.
  const listKey = games.length ? `${games.length}:${games[0].id}:${games[games.length - 1].id}` : "empty";
  const lastKey = useRef(listKey);
  if (lastKey.current !== listKey) {
    lastKey.current = listKey;
    pos.current = index;
    vel.current = 0;
  }

  // Publish the case size so the title block under the shelf can line up with it.
  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty("--case-w", `${size.w}px`);
    root.setProperty("--case-h", `${size.h}px`);
  }, [size]);

  useEffect(() => {
    const onResize = () => setSize(measure(caseStyle, layout, sizeShare, focusStyle));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [caseStyle, layout]);

  // Spring animation loop.
  useLayoutEffect(() => {
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const k = 190 * speedRef.current * speedRef.current; // stiffness
      const c = 2 * Math.sqrt(k) * 0.86; // slightly under-damped for a soft settle
      const x = pos.current - target.current;
      vel.current += (-k * x - c * vel.current) * dt;
      pos.current += vel.current * dt;
      if (Math.abs(x) < 0.0005 && Math.abs(vel.current) < 0.001) {
        pos.current = target.current;
        vel.current = 0;
      }
      layoutAll(nodes.current, pos.current, size);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  // Mouse wheel scrolls the shelf.
  const wheelLock = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    const now = performance.now();
    if (now - wheelLock.current < 70) return;
    wheelLock.current = now;
    const d = Math.sign(e.deltaY || e.deltaX);
    if (d) onSelect(Math.max(0, Math.min(games.length - 1, index + d)));
  };

  const from = Math.max(0, index - WINDOW);
  const to = Math.min(games.length - 1, index + WINDOW);
  const visible: number[] = [];
  for (let i = from; i <= to; i++) visible.push(i);

  return (
    <div className={`shelf layout-${layout}`} onWheel={onWheel}>
      <div className="shelf-floor" />
      <div className="shelf-stage">
        {visible.map((i) => (
          <div
            key={games[i].id}
            data-i={i}
            className={`shelf-item ${i === index ? "selected" : ""}`}
            ref={(el) => {
              if (el) {
                nodes.current.set(i, el);
                placeOne(el, i - pos.current, size);
              } else nodes.current.delete(i);
            }}
            onClick={() => (i === index ? onLaunch(i) : onSelect(i))}
          >
            <GameCase game={games[i]} hi={Math.abs(i - index) <= 1} caseStyle={caseStyle} showBand={showBand} />
          </div>
        ))}
      </div>
    </div>
  );
}

interface Size { w: number; h: number; vw: number; layout: ShelfLayout; pop: boolean }

function measure(style: "physical" | "digital", layout: ShelfLayout, sizeShare = 0.48, focus: "pop" | "flat" = "pop"): Size {
  const vh = window.innerHeight, vw = window.innerWidth;
  // Focused case: ~50% of the viewport height (60% in the "big" layout). The
  // slot width (and so the spacing) fits the widest common case of the chosen
  // style; each case is then drawn at its own platform's width inside the slot.
  const share = layout === "big" ? sizeShare * 1.2 : sizeShare;
  const h = Math.max(220, Math.min(vh * share, vw * (style === "physical" ? 0.36 : 0.42) * (layout === "big" ? 1.2 : 1)));
  return { w: Math.round(h * (style === "physical" ? PHYSICAL_MAX_RATIO : DIGITAL_RATIO)), h: Math.round(h), vw, layout, pop: focus !== "flat" };
}

function layoutAll(nodes: Map<number, HTMLDivElement>, pos: number, size: Size) {
  nodes.forEach((el, i) => placeOne(el, i - pos, size));
}

/** Compute the 3D placement of one case at signed distance `d` from the centre. */
function placeOne(el: HTMLDivElement, d: number, { w, vw, layout, pop }: Size) {
  const ad = Math.abs(d);
  const s = Math.sign(d);
  const t = Math.min(ad, 1);
  let x: number, z: number, rot: number;
  if (layout === "arc") {
    // Cases stand on a curve that bends back into the screen.
    const a = Math.max(-1.5, Math.min(1.5, d * 0.44));
    const radius = w * 2.2;
    x = Math.sin(a) * radius;
    z = (Math.cos(a) - 1) * radius - t * w * 0.2;
    rot = -a * 57.3 * 0.9; // faces turn away with the curve: the sides of the boxes show
  } else if (!pop) {
    // In line: every case keeps the same spacing and depth.
    x = d * w * (layout === "big" ? 0.78 : 0.66);
    rot = -s * t * 24;
    z = -t * w * 0.2;
  } else if (layout === "big") {
    // One big case in front, the next ones slightly turned at the sides.
    x = s * (t * w * 1.2 + Math.max(ad - 1, 0) * w * 0.62);
    rot = -s * t * 28;
    z = -t * w * 0.55 - Math.max(ad - 1, 0) * 30;
  } else {
    const gapFirst = w * 0.95;
    const gap = w * 0.4;
    x = s * (t * gapFirst + Math.max(ad - 1, 0) * gap);
    rot = -s * t * 52;
    z = -t * w * 0.6 - Math.max(ad - 1, 0) * 14;
  }
  if (pop) {
    // The selected game steps forward with room on both sides.
    x += s * t * w * 0.24;
    z += (1 - t) * w * 0.32;
  }
  const half = vw / 2;
  // Fade out toward the screen edges.
  const fade = Math.max(0, Math.min(1, (half * 0.98 - Math.abs(x)) / (half * 0.38)));
  el.style.transform = `translate3d(${x.toFixed(1)}px,0,${z.toFixed(1)}px) rotateY(${rot.toFixed(2)}deg)`;
  el.style.opacity = fade.toFixed(3);
  el.style.zIndex = String(1000 - Math.round(ad * 10));
  el.style.visibility = fade <= 0.001 ? "hidden" : "visible";
}
