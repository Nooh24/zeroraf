// The shelf carousel, built with CSS 3D transforms.
//
// Performance notes (1000+ games at 60 fps):
//  * Only the cases around the selection are mounted (virtualisation).
//  * One float `pos` is spring-animated toward the selected index in a single
//    requestAnimationFrame loop; transforms are written straight to the DOM
//    through refs, so React re-renders only when the selection changes.
//  * Only transform/opacity change per frame (GPU-composited properties).

import { useBoxRatio } from "../lib/boxShape";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Game, ShelfLayout } from "../types";
import { BackCase, GameCase } from "./GameCase";
import { getRightStick } from "../input/input";
import { DIGITAL_RATIO, PHYSICAL_MAX_RATIO } from "../lib/platforms";

/** Cases mounted on each side of the selection. On the library shelf they stand
 *  side by side, so it takes more of them to reach the edges of the screen. */
const windowOf = (s: Size) => (s.layout === "library" ? Math.min(32, Math.ceil(s.vw / 2 / librarySpots(s).step)) : 9);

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
  /** Distance of the shelf from the top, % of the screen height. */
  top: number;
  /** "pop": space around the selected game and brought forward; "flat": in line with the rest. */
  focusStyle: "pop" | "flat";
  /** Right stick turns the focused box in place (off while a dialog is open). */
  spinActive?: boolean;
}

export function Shelf({ games, index, speed, onSelect, onLaunch, caseStyle, showBand, layout, sizeShare, top, focusStyle, spinActive = true }: Props) {
  const nodes = useRef(new Map<number, HTMLDivElement>());
  const pos = useRef(index);
  const vel = useRef(0);
  const target = useRef(index);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const [size, setSize] = useState(() => measure(caseStyle, layout, sizeShare, focusStyle, top));
  useEffect(() => {
    const fit = () => setSize(measure(caseStyle, layout, sizeShare, focusStyle, top));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [caseStyle, layout, sizeShare, focusStyle, top]);

  target.current = index;
  // Redraws the shelf when the chosen case turns out wider: the next ones make room.
  useBoxRatio(games[index], caseStyle);

  // When the list itself changes (filter / sort), jump instead of animating across it.
  const listKey = games.length ? `${games.length}:${games[0].id}:${games[games.length - 1].id}` : "empty";
  const lastKey = useRef(listKey);
  if (lastKey.current !== listKey) {
    lastKey.current = listKey;
    pos.current = index;
    vel.current = 0;
  }

  // Publish the case size and place so the title block under the shelf can line up with it.
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    root.setProperty("--case-w", `${size.w}px`);
    root.setProperty("--case-h", `${size.h}px`);
    root.setProperty("--shelf-y", `${size.y}px`);
    root.setProperty("--info-y", `${size.info}px`);
  }, [size]);

  // Spring animation loop. Standing still needs no work; any redraw of the
  // shelf places the cases once more.
  const settled = useRef(false);
  useLayoutEffect(() => { settled.current = false; });
  useLayoutEffect(() => {
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      raf = requestAnimationFrame(step);
      if (settled.current) return;
      const k = 190 * speedRef.current * speedRef.current; // stiffness
      const c = 2 * Math.sqrt(k) * 0.86; // slightly under-damped for a soft settle
      const x = pos.current - target.current;
      vel.current += (-k * x - c * vel.current) * dt;
      pos.current += vel.current * dt;
      if (Math.abs(x) < 0.0005 && Math.abs(vel.current) < 0.001) {
        pos.current = target.current;
        vel.current = 0;
        settled.current = true;
      }
      layoutAll(nodes.current, pos.current, size);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  // Right stick: the focused box turns in place among the others (free turn
  // left / right, a little tilt up / down); let go and it settles back to its
  // front after a moment.
  const spin = useRef<HTMLDivElement | null>(null);
  const spinOn = useRef(spinActive);
  spinOn.current = spinActive;
  const turn = useRef({ cur: { y: 0, x: 0 }, goal: { y: 0, x: 0 } });
  const turned = useRef(false); // the box on screen carries a turn
  // A newly focused box starts from its front.
  useEffect(() => { turn.current = { cur: { y: 0, x: 0 }, goal: { y: 0, x: 0 } }; turned.current = true; }, [index]);
  useEffect(() => {
    let raf = 0, last = performance.now(), idle = 0;
    const tick = (t: number) => {
      const dt = Math.min(50, t - last) / 1000;
      last = t;
      const { cur, goal } = turn.current;
      const s = spinOn.current ? getRightStick() : { x: 0, y: 0 };
      if (s.x || s.y) {
        idle = 0;
        goal.y += s.x * 240 * dt;
        goal.x = Math.max(-30, Math.min(30, goal.x - s.y * 140 * dt));
      } else if ((idle += dt) > 1.2) {
        goal.y = Math.round(goal.y / 360) * 360; // back to the front, the short way
        goal.x = 0;
      }
      const k = 1 - Math.pow(0.002, dt);
      cur.y += (goal.y - cur.y) * k;
      cur.x += (goal.x - cur.x) * k;
      const el = spin.current;
      const turning = Math.abs(cur.y % 360) > 0.5 || Math.abs(cur.x) > 0.5;
      if (el && (turning || turned.current)) {
        turned.current = turning;
        el.style.transform = turning ? `rotateX(${cur.x.toFixed(2)}deg) rotateY(${cur.y.toFixed(2)}deg)` : "";
        el.parentElement?.classList.toggle("spinning", turning);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Mouse wheel scrolls the shelf.
  const wheelLock = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    const now = performance.now();
    if (now - wheelLock.current < 70) return;
    wheelLock.current = now;
    const d = Math.sign(e.deltaY || e.deltaX);
    if (d) onSelect(Math.max(0, Math.min(games.length - 1, index + d)));
  };

  const reach = windowOf(size);
  const from = Math.max(0, index - reach);
  const to = Math.min(games.length - 1, index + reach);
  const visible: number[] = [];
  for (let i = from; i <= to; i++) visible.push(i);

  return (
    <div className={`shelf layout-${layout}`} onWheel={onWheel}>
      <div className="shelf-floor" />
      <div className="shelf-stage">
        {layout === "library" && <div className="lib-board" />}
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
            {i === index ? (
              <div className="case-spin" ref={spin}>
                <GameCase game={games[i]} hi caseStyle={caseStyle} showBand={showBand} />
                <div className="spin-back"><BackCase game={games[i]} caseStyle={caseStyle} showBand={showBand} /></div>
              </div>
            ) : (
              <GameCase game={games[i]} hi={Math.abs(i - index) <= 1} caseStyle={caseStyle} showBand={showBand} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

interface Size { cw?: number; w: number; h: number; vw: number; layout: ShelfLayout; pop: boolean; y: number; info: number }

/** Same values as `perspective` in the styles. */
const PERSPECTIVE: Record<ShelfLayout, number> = { arc: 1700, coverflow: 1400, big: 1200, library: 1600, grid: 1400 };
const HEADER = 120; // px kept for the name and page tabs
const INFO = 150; // px kept for the title, its details and the button bar

function measure(style: "physical" | "digital", layout: ShelfLayout, sizeShare = 0.48, focus: "pop" | "flat" = "pop", top = 24): Size {
  const vh = window.innerHeight, vw = window.innerWidth;
  // Focused case: ~50% of the viewport height (60% in the "big" layout). The
  // slot width (and so the spacing) fits the widest common case of the chosen
  // style; each case is then drawn at its own platform's width inside the slot.
  const share = layout === "big" ? sizeShare * 1.2 : sizeShare;
  let h = Math.max(220, Math.min(vh * share, vw * (style === "physical" ? 0.36 : 0.42) * (layout === "big" ? 1.2 : 1)));
  const ratio = style === "physical" ? PHYSICAL_MAX_RATIO : DIGITAL_RATIO;
  const pop = focus !== "flat";
  // The selected case stands nearer than the shelf, so it is drawn larger than
  // `h`: find where its top and bottom really land on the screen.
  const drawn = (h: number, y: number) => {
    const z = layout === "library"
      ? LIB_OUT(pop) * h * ratio + (h * ratio / 2) * Math.sin(LIB_FRONT) + 34 // its near edge
      : (pop ? h * ratio * 0.22 : 0) + 30; // + the floating
    const scale = PERSPECTIVE[layout] / (PERSPECTIVE[layout] - z);
    const at = y + vh * 0.04;
    const eye = layout === "library" ? at + h / 2 : y + (h + vh * 0.18) * 0.4;
    return { top: eye + (at - eye) * scale, bottom: eye + (at + h - eye) * scale };
  };
  // It must end above the title: move the shelf up into free space first, and
  // only then make the cases smaller.
  const gap = vh * 0.02, floor = vh - INFO;
  let y = (vh * top) / 100;
  for (;;) {
    const d = drawn(h, y);
    const over = d.bottom + gap - floor;
    if (over <= 0) break;
    const up = Math.min(over, Math.max(0, d.top - HEADER));
    y -= up;
    if (up >= over || h <= 160) break;
    h -= 4;
  }
  const info = Math.min(floor, Math.max(y + vh * 0.072 + h, drawn(h, y).bottom + gap));
  return { w: Math.round(h * ratio), h: Math.round(h), vw, layout, pop, y: Math.round(y), info: Math.round(info) };
}

// The library shelf: the cases stand side by side like books, spines out; the
// chosen one slides out and turns its cover to you.
const LIB_FRONT = 0.42; // turn of the chosen case (radians)
const LIB_SPINE = 1.13; // turn of the others
const LIB_OUT = (pop: boolean) => (pop ? 0.34 : 0.16); // how far the chosen one comes out, in case widths

/** Where the near left edges of the cases stand. */
function librarySpots({ w, h, cw = w }: { w: number; h: number; cw?: number }) {
  const thick = h * 0.085;
  return { step: (thick / Math.sin(LIB_SPINE)) * 1.05, right: Math.max(w * 0.6, (cw - w / 2) * Math.cos(LIB_FRONT) + w * 0.1), left: (w / 2) * Math.cos(LIB_FRONT) + thick * 1.5 };
}

function placeInLibrary(el: HTMLDivElement, d: number, { w, h, vw, pop, cw }: Size) {
  const ad = Math.abs(d), s = Math.sign(d), t = Math.min(ad, 1);
  const e = t * t * (3 - 2 * t); // slides out and in softly
  const spots = librarySpots({ w, h, cw });
  const rot = LIB_FRONT + (LIB_SPINE - LIB_FRONT) * e;
  // The near left edge: of the chosen case (e = 0), and of one on the shelf (e = 1).
  const x0 = (-w / 2) * Math.cos(LIB_FRONT), z0 = LIB_OUT(pop) * w + (w / 2) * Math.sin(LIB_FRONT);
  const x1 = (s < 0 ? -spots.left : spots.right) + s * Math.max(ad - 1, 0) * spots.step;
  const x = x0 + (x1 - x0) * e, z = z0 * (1 - e);
  // The case turns about its middle: move that so the edge lands there. Each has
  // its own eye straight in front of it: with one eye for the whole shelf, the
  // cases far to the right showed the dark back of their covers on wide screens.
  el.style.transform = `translateX(${(x + (w / 2) * Math.cos(rot)).toFixed(1)}px) perspective(${PERSPECTIVE.library}px) translateZ(${(z - (w / 2) * Math.sin(rot)).toFixed(1)}px) rotateY(${(rot * 57.2958).toFixed(2)}deg)`;
  // Never see-through: that would flatten the box and hide its spine.
  el.style.opacity = "1";
  // Each case lies over the one to its left, and the chosen one over them all.
  el.style.zIndex = String(ad < 0.5 ? 2000 : 1000 + Math.round(d * 10));
  el.style.visibility = Math.abs(x) > vw * 0.62 ? "hidden" : "visible";
}

function layoutAll(nodes: Map<number, HTMLDivElement>, pos: number, size: Size) {
  if (size.layout === "library") {
    // Width of the chosen case, passing smoothly from one to the next.
    const width = (i: number) => size.h * (Number(nodes.get(i)?.querySelector<HTMLElement>(".case")?.style.getPropertyValue("--ar")) || size.w / size.h);
    const a = Math.floor(pos), part = pos - a;
    size = { ...size, cw: width(a) * (1 - part) + width(a + 1) * part };
  }
  nodes.forEach((el, i) => placeOne(el, i - pos, size));
}

/** Compute the 3D placement of one case at signed distance `d` from the centre. */
function placeOne(el: HTMLDivElement, d: number, size: Size) {
  if (size.layout === "library") return placeInLibrary(el, d, size);
  const { w, vw, layout, pop } = size;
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
  // "pop": the selected game steps forward; the cases stay side by side.
  if (pop) z += (1 - t) * w * 0.22;
  const half = vw / 2;
  // Fade out toward the screen edges.
  const fade = Math.max(0, Math.min(1, (half * 0.98 - Math.abs(x)) / (half * 0.38)));
  el.style.transform = `translate3d(${x.toFixed(1)}px,0,${z.toFixed(1)}px) rotateY(${rot.toFixed(2)}deg)`;
  el.style.opacity = fade.toFixed(3);
  el.style.zIndex = String(1000 - Math.round(ad * 10));
  el.style.visibility = fade <= 0.001 ? "hidden" : "visible";
}
