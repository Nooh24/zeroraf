// Full-screen 3D box viewer (R3 / RS / R on the shelf, or from Details):
// the game's case with front, back, spine and edges, turned freely with the
// right stick, the d-pad, or by dragging with the mouse. A opens it, then takes
// the disc or cartridge out to look at (B goes back a step); R2 flips over.
// X takes the booklet out of the open box, or changes the picture in view.
// Each console's box is built and opens like its real one (lib/boxes.ts).

import { useEffect, useRef, useState } from "react";
import type { ArtKind, Game } from "../types";
import { BackCase, GameCase } from "./GameCase";
import { EdgeFace, SpineFace } from "./BoxSides";
import { CaseMedia, Tray, isDisc, mediaSeat, mediaSize } from "./CaseMedia";
import { BookletFront, BookletInLid, BookletReader, bookletSize, useBooklet } from "./Booklet";
import { boxClass, boxOf, boxVars } from "../lib/boxes";
import { boxSound, play } from "../lib/sound";
import { ButtonGlyph } from "./ButtonGlyph";
import { IGNORED, fireAction, getRightStick, useActions } from "../input/input";
import { useBoxRatio } from "../lib/boxShape";
import { fallbackColors } from "../lib/color";
import { api, fileUrl } from "../api";

interface Props {
  game: Game;
  /** Boxes sound like what they are made of. */
  sounds: boolean;
  caseStyle: "physical" | "digital";
  showBand: boolean;
  onClose: () => void;
  onChanged: (g: Game) => void;
  onChangeArt: (kind: ArtKind) => void;
}

export function CaseViewer({ sounds, game, caseStyle, showBand, onClose, onChanged, onChangeArt }: Props) {
  // Its own disc and booklet are looked up the first time the box is shown.
  useEffect(() => {
    let alive = true;
    if (!game.discArt) api.boxDisc(game.id).then((g) => { if (g && alive) onChanged(g); }).catch(() => {});
    return () => { alive = false; };
  }, [game.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const booklet = useBooklet(game);
  const [reading, setReading] = useState(false);
  const kind = boxOf(game);
  const box = useRef<HTMLDivElement>(null);
  // Current and target angles (degrees); the frame loop eases one toward the other.
  const cur = useRef({ y: -38, x: 8, z: 0.85 });
  const target = useRef({ y: 0, x: 0, z: 1 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [side, setSide] = useState<"front" | "back" | "spine" | "edge">("front");
  // 0 = closed, 1 = open, 2 = the disc / cartridge is out, in the hand.
  const [step, setStep] = useState(0);
  const stepRef = useRef(0);
  const hinge = useRef<HTMLDivElement>(null);
  const lid = useRef<HTMLDivElement>(null);
  const media = useRef<HTMLDivElement>(null);
  const veil = useRef<HTMLDivElement>(null);
  const flaps = useRef<HTMLDivElement>(null); // cardboard: the top
  const bookUp = useRef<HTMLDivElement>(null); // cardboard: the booklet slides out too
  const openness = useRef(0); // how far the lid is open, 0..1
  const lift = useRef(0); // how far the disc is out, 0..1
  const hand = useRef({ y: 0, x: 0 }); // turn of the disc in the hand
  const handTo = useRef({ y: 0, x: 0 });
  const moved = useRef(0);

  const [size, setSize] = useState(() => dims());
  useEffect(() => {
    const on = () => setSize(dims());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const H = size;
  const W = H * useBoxRatio(game, caseStyle, 1.5);
  const D = H * (caseStyle === "physical" ? 0.085 : 0.06);
  const disc = isDisc(game);
  const M = mediaSize(game, W, H);
  // Open it is twice as wide: it steps back until both halves fit.
  const open = kind.type === "carton" ? 0.66 : Math.min(0.88, (window.innerWidth * 0.8) / (2 * W + D));
  // Small cards come closer to the eye; a big disc never covers the title or the buttons.
  const near = 1800 / (1800 - W * 0.86 * open); // the stage's perspective
  const held = Math.min(clamp((0.9 * W) / Math.max(M.w, M.h), 1.12, 2), (window.innerHeight * 0.64) / (Math.max(M.w, M.h) * open * near));
  const seatAt = mediaSeat(game, W, H);
  const B = bookletSize(booklet, W, H);
  const facts = { W, H, D, t: M.t, mh: M.h, disc, held, open, type: kind.type, at: seatAt };
  const geo = useRef(facts);
  geo.current = facts;

  const goStep = (n: number) => {
    if (n < 0 || n > 2 || n === stepRef.current) return;
    const was = stepRef.current;
    if (sounds) boxSound(geo.current.type, geo.current.disc, n === 2 ? "take" : was === 2 ? "put" : n ? "open" : "close");
    else play(n > was ? "open" : "back");
    stepRef.current = n;
    setStep(n);
    // Faces you while open; turning belongs to the disc once it is out.
    const g = target.current;
    g.y = Math.round(g.y / 360) * 360; g.x = n === 1 ? (geo.current.type === "carton" ? -16 : 10) : 0; g.z = 1;
    handTo.current = { y: Math.round(handTo.current.y / 360) * 360, x: 0 };
    if (n === 2) { hand.current = { y: 0, x: 0 }; handTo.current = { y: 0, x: 0 }; }
  };
  /** What the stick, the d-pad and the mouse turn at the moment. */
  const turning = () => (stepRef.current === 2 ? handTo.current : target.current);
  const tilt = () => (stepRef.current === 2 ? 80 : 40);

  // Frame loop: right stick + easing.
  useEffect(() => {
    let raf = 0, last = performance.now();
    const tick = (t: number) => {
      const dt = Math.min(50, t - last) / 1000;
      last = t;
      const s = getRightStick();
      if (s.x || s.y) {
        const g = turning();
        g.y += s.x * 220 * dt;
        g.x = clamp(g.x - s.y * 120 * dt, -tilt(), tilt());
      }
      const c = cur.current, g = target.current;
      const k = drag.current ? 1 : 1 - Math.pow(0.0015, dt); // ~smooth spring-like ease
      c.y += (g.y - c.y) * k;
      c.x += (g.x - c.x) * k;
      c.z += (g.z - c.z) * k;
      // Opening and taking out: steady moves with soft ends.
      const toward = (v: number, goal: number, secs: number) => (v < goal ? Math.min(goal, v + dt / secs) : Math.max(goal, v - dt / secs));
      // The disc is put back before the lid closes.
      if (stepRef.current > 0 || lift.current === 0) openness.current = toward(openness.current, stepRef.current > 0 ? 1 : 0, 0.8);
      if (stepRef.current < 2 || openness.current === 1) lift.current = toward(lift.current, stepRef.current === 2 ? 1 : 0, 0.75);
      const o = ease(openness.current), p = ease(lift.current), q = geo.current;
      // The open box is twice as wide: it turns about its hinge, a little smaller.
      const carton = q.type === "carton", jewel = q.type === "jewel";
      const wide = carton ? 0 : jewel ? q.W : q.W + q.D; // how much wider it gets
      const drop = carton ? q.H * 0.26 : 0; // cardboard moves down: things come out of its top
      if (box.current) box.current.style.transform = `scale(${c.z * (1 - (1 - q.open) * o)}) rotateX(${c.x}deg) rotateY(${c.y}deg) translate3d(${(o * wide) / 2}px,${drop * o}px,${carton ? 0 : (o * q.D) / 2}px)`;
      if (carton) {
        // The top folds back, and the game and its booklet slide up.
        flaps.current?.style.setProperty("--open", String(Math.min(1, o * 2)));
        if (bookUp.current) bookUp.current.style.transform = `translate3d(0,${-q.H * 0.5 * Math.max(0, o * 1.6 - 0.6)}px,${-q.D * 0.3}px)`;
      } else if (jewel) {
        // The spine stays on the tray; the clear lid turns over beside it.
        if (hinge.current) hinge.current.style.transform = `translateZ(${-q.D / 2}px)`;
        if (lid.current) lid.current.style.transform = `translateZ(${q.D * 0.5}px) rotateY(${-176 * o}deg) translateZ(${q.D * 0.5}px)`;
      } else {
        // The spine lies down beside the tray, and the lid beside the spine.
        if (hinge.current) hinge.current.style.transform = `translateZ(${-q.D / 2}px) rotateY(${-86 * o}deg)`;
        if (lid.current) lid.current.style.transform = `translateZ(${q.D}px) rotateY(${-82 * o}deg)`;
      }
      if (veil.current) { veil.current.style.opacity = (p * 0.72).toFixed(3); veil.current.style.visibility = p > 0 ? "visible" : "hidden"; }
      const m = hand.current, mg = handTo.current;
      m.y += (mg.y - m.y) * k; m.x += (mg.x - m.x) * k;
      if (media.current) {
        const seat = carton ? q.D * 0.12 : -q.D / 2 + 3 + q.t / 2;
        const upY = carton ? -(q.H + q.mh) / 2 * 0.86 * Math.max(0, o * 1.6 - 0.6) : q.at.y;
        const x = q.at.x * (1 - p) - (p * wide) / 2, y = upY * (1 - p) - p * drop;
        media.current.classList.toggle("out", p > 0);
        media.current.style.visibility = o > 0.02 ? "visible" : "hidden";
        media.current.style.transform = `translate3d(${x}px,${y}px,${seat + (q.W * 0.86 - seat) * p}px) rotateX(${m.x * p}deg) rotateY(${m.y * p}deg) rotateZ(${q.disc ? (p - 1) * 360 : 0}deg) scale(${1 + (q.held - 1) * p})`;
      }
      const a = ((c.y % 360) + 360) % 360;
      setSide(a > 65 && a < 115 ? "spine" : a > 245 && a < 295 ? "edge" : a > 90 && a < 270 ? "back" : "front");
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const canRead = step === 1;
  const picture: ArtKind = step === 2 ? "disc" : side === "back" ? "back" : side === "spine" ? "spine" : "cover";
  const onX = () => { if (canRead) { play("open"); setReading(true); } else onChangeArt(picture); };
  const turn = (deg: number) => { const g = turning(); g.y = Math.round((g.y + deg) / 15) * 15; };
  useActions((a) => {
    switch (a) {
      case "left": return turn(-45);
      case "right": return turn(45);
      case "up": turning().x = clamp(turning().x + 15, -tilt(), tilt()); return;
      case "down": turning().x = clamp(turning().x - 15, -tilt(), tilt()); return;
      case "a": return goStep(stepRef.current === 2 ? 1 : stepRef.current + 1);
      case "rt": case "lt": return turn(a === "rt" ? 180 : -180);
      case "y": {
        // Back to the nearest front view.
        const g = turning();
        g.y = Math.round(g.y / 360) * 360; g.x = 0; target.current.z = 1;
        return;
      }
      case "lb": target.current.z = clamp(target.current.z - 0.12, 0.6, 1.5); return;
      case "rb": target.current.z = clamp(target.current.z + 0.12, 0.6, 1.5); return;
      case "x": return onX();
      case "b": if (stepRef.current) return goStep(stepRef.current - 1); return onClose();
      case "r3": return onClose();
      default: return IGNORED;
    }
  });

  const onDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY };
    moved.current = 0;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    moved.current += Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y);
    const g = turning();
    g.y += (e.clientX - d.x) * 0.45;
    g.x = clamp(g.x - (e.clientY - d.y) * 0.3, -tilt(), tilt());
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: React.PointerEvent) => {
    // A click on the box (not a drag) does what A does.
    if (e.type === "pointerup" && drag.current && moved.current < 6 && (e.target as HTMLElement).closest(".viewer-box")) fireAction(stepRef.current === 1 && (e.target as HTMLElement).closest(".lid-book") ? "x" : "a");
    drag.current = null;
  };
  const onWheel = (e: React.WheelEvent) => {
    target.current.z = clamp(target.current.z - Math.sign(e.deltaY) * 0.08, 0.6, 1.5);
  };

  const [ca] = game.colors.length >= 2 ? game.colors : fallbackColors(game.title);
  const bg = fileUrl(game.background, game.updatedAt);
  const faceVars = { "--case-h": `${H}px`, "--case-w": `${W}px` } as React.CSSProperties;

  return (
    <div className="viewer" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}>
      {bg && <div className="viewer-bg" style={{ backgroundImage: `url("${bg}")` }} />}
      <div className="viewer-glow" style={{ color: ca }} />
      <div className="viewer-title">
        <h2 dir="auto">{game.title}</h2>
        <span className="viewer-side">{step === 2 ? (disc ? "القرص" : "الشريط") : step === 1 && side !== "back" ? "داخل العلبة" : side === "front" ? "الوجه الأمامي" : side === "spine" ? "جانب الغلاف" : side === "edge" ? "جهة الفتح" : "الوجه الخلفي"}{!step && side === "back" && !game.coverBack ? " · مولّد تلقائياً" : ""}</span>
      </div>
      <div className="viewer-stage">
        <div className={`viewer-box ${boxClass(kind)}`} ref={box} style={{ width: W, height: H, ...boxVars(kind) }}>
          {kind.type === "carton" ? <Carton W={W} H={H} D={D} game={game} caseStyle={caseStyle} showBand={showBand} faceVars={faceVars} flaps={flaps} book={
            <div className="carton-book" ref={bookUp} style={{ width: B.w, height: B.h, left: (W - B.w) / 2, top: (H - B.h) / 2 }}><div className={`lid-book ${reading ? "gone" : ""}`} style={{ width: B.w, height: B.h }}><BookletFront game={game} data={booklet} /><i className="bk-fold" /></div></div>
          } /> : <>
          {/* The box is three real parts: the tray with the back cover, the
              spine hinged on it, and the lid hinged on the spine. */}
          <div className="bx-part">
            <div className="vf" style={{ ...faceVars, width: W, height: H, transform: `translateZ(${-D / 2}px) rotateY(180deg)` }}>
              <BackCase game={game} caseStyle={caseStyle} showBand={showBand} />
            </div>
            <div className="bx" style={{ width: W, height: H, transform: `translateZ(${-D / 2 + 2}px)` }}><Tray game={game} W={W} H={H} /></div>
            <Shell W={W} H={H} D={D} from={-D / 2} to={0} game={game} part="tray" />
          </div>
          <div className="bx-part" ref={hinge} style={{ transform: `translateZ(${-D / 2}px)` }}>
            <div className="bx bx-spine" style={{ ...faceVars, width: D, height: H, transform: "rotateY(-90deg)" }}><SpineFace game={game} showBand={showBand} /></div>
            <div className="bx bx-in" style={{ width: D, height: H, transform: `translate3d(1px,0,${D}px) rotateY(90deg)` }} />
            <div className="bx-part" ref={lid} style={{ transform: `translateZ(${D}px)` }}>
              <div className="vf" style={{ ...faceVars, width: W, height: H }}>
                <GameCase game={game} hi caseStyle={caseStyle} showBand={showBand} />
              </div>
              <div className="vf" style={{ width: W, height: H, transform: "translateZ(-2px) rotateY(180deg)" }}><div className={`lid-in lid-${kind.type}`}><BookletInLid game={game} data={booklet} W={W} H={H} gone={reading} /><em className="lid-clip one" /><em className="lid-clip two" /><em className="lid-clip three" /><em className="lid-clip four" /></div></div>
              <Shell W={W} H={H} D={D} from={-D / 2} to={0} game={game} part="lid" />
            </div>
          </div>
          </>}
          <div className="v-veil" ref={veil} style={{ transform: `translate3d(-50%,-50%,${W * 0.34}px)` }} />
          <div className="v-media" ref={media} style={{ width: M.w, height: M.h, left: (W - M.w) / 2, top: (H - M.h) / 2 }}><CaseMedia game={game} W={W} H={H} /></div>
        </div>
        <div className="viewer-floor" style={{ width: W * 1.3 }} />
      </div>
      {!reading && <footer className="bottombar viewer-hints">
        <div className="hints">
          {([
            ["a", step === 0 ? "افتح العلبة" : step === 1 ? (disc ? "طلّع القرص" : "طلّع الشريط") : "رجّعه مكانه", "a"], ["r3", "", null], ["dpad", "تدوير", null], ["rt", "اقلب", "rt"], ["y", "الأمام", "y"],
            ["lb", "", "lb"], ["rb", "تكبير", "rb"], ["x", canRead ? "تصفّح الكتيّب" : picture === "disc" ? (disc ? "تغيير صورة القرص" : "تغيير صورة الشريط") : picture === "back" ? "تغيير الخلفي" : picture === "spine" ? "تغيير الجانب" : "تغيير الغلاف", "x"], ["b", step === 1 ? "سكّر العلبة" : "رجوع", "b"],
          ] as const).map(([b, label, act], i) => (
            <button key={i} className="hint" tabIndex={-1} onPointerDown={(e) => e.stopPropagation()} onClick={() => act && fireAction(act)}>
              <ButtonGlyph b={b} />{label && <span>{label}</span>}
            </button>
          ))}
        </div>
        <div className="counter">العصا اليمنى أو السحب بالماوس للتدوير الحر</div>
      </footer>}
      {reading && <BookletReader game={game} data={booklet} onClose={() => setReading(false)} onChange={() => onChangeArt("booklet")} />}
    </div>
  );
}

/** A cardboard box: printed all round, its top opens in three flaps. */
function Carton({ W, H, D, game, caseStyle, showBand, faceVars, flaps, book }: { W: number; H: number; D: number; game: Game; caseStyle: Props["caseStyle"]; showBand: boolean; faceVars: React.CSSProperties; flaps: React.RefObject<HTMLDivElement>; book: React.ReactNode }) {
  const z = D / 2;
  const face = (w: number, h: number, transform: string, cls: string, children?: React.ReactNode) => (
    <div className={`bx ${cls}`} style={{ ...faceVars, width: w, height: h, transform }}>{children}</div>
  );
  return (
    <>
      <div className="vf" style={{ ...faceVars, width: W, height: H, transform: `translateZ(${z}px)` }}><GameCase game={game} hi caseStyle={caseStyle} showBand={showBand} /></div>
      <div className="vf" style={{ ...faceVars, width: W, height: H, transform: `translateZ(${-z}px) rotateY(180deg)` }}><BackCase game={game} caseStyle={caseStyle} showBand={showBand} /></div>
      {face(D, H, `translateZ(${-z}px) rotateY(-90deg)`, "bx-spine", <SpineFace game={game} showBand={showBand} />)}
      {face(D, H, `translate3d(${W}px,0,${z}px) rotateY(90deg)`, "", <EdgeFace game={game} />)}
      {face(W, D, `translate3d(0,${H}px,${z}px) rotateX(-90deg)`, "bx-card")}
      {/* the bare card inside */}
      {face(W, H, `translateZ(${1 - z}px)`, "bx-card in")}
      {face(W, H, `translate3d(${W}px,0,${z - 1}px) rotateY(180deg)`, "bx-card in")}
      {face(D, H, `translate3d(1px,0,${z}px) rotateY(90deg)`, "bx-card in")}
      {face(D, H, `translate3d(${W - 1}px,0,${-z}px) rotateY(-90deg)`, "bx-card in")}
      {book}
      <div className="bx-part flaps" ref={flaps} style={{ "--open": 0 } as React.CSSProperties}>
        <div className="flap side" style={{ width: D * 0.9, height: D, transform: `translate3d(0,0.5px,${-z}px) rotateX(90deg) rotateY(calc(var(--open) * -118deg))` }} />
        <div className="flap side" style={{ width: D * 0.9, height: D, transform: `translate3d(${W}px,0.5px,${-z}px) rotateX(90deg) rotateY(calc(180deg + var(--open) * 118deg))` }} />
        <div className="flap top" style={{ width: W, height: D, transform: `translate3d(0,0,${-z}px) rotateX(calc(90deg + var(--open) * 112deg))` }} />
      </div>
    </>
  );
}

/** One half of the box: its walls outside and inside, `from`..`to` deep, and the
 *  rim they end in. The closed edge is drawn once; each half shows its own side of it. */
function Shell({ W, H, D, from, to, game, part }: { W: number; H: number; D: number; from: number; to: number; game: Game; part: "lid" | "tray" }) {
  const d = to - from, T = Math.max(3, H * 0.008); // how thick the plastic is
  const tray = part === "tray";
  const wall = (key: string, w: number, h: number, transform: string, cls: string, children?: React.ReactNode) => (
    <div key={key} className={`bx ${cls} ${part}`} style={{ width: w, height: h, transform }}>{children}</div>
  );
  return (
    <>
      {wall("r", d, H, `translate3d(${W}px,0,${to}px) rotateY(90deg)`, "bx-edge",
        <div className="cd-edge bx-edge-art" style={{ width: D, height: H, left: tray ? d - D : 0 }}><EdgeFace game={game} /></div>)}
      {wall("t", W, d, `translate3d(0,0,${from}px) rotateX(90deg)`, "bx-top")}
      {wall("b", W, d, `translate3d(0,${H}px,${to}px) rotateX(-90deg)`, "bx-bottom")}
      {wall("ri", d, H, `translate3d(${W - T}px,0,${from}px) rotateY(-90deg)`, "bx-in")}
      {wall("ti", W, d, `translate3d(0,${T}px,${to}px) rotateX(-90deg)`, "bx-in")}
      {wall("bi", W, d, `translate3d(0,${H - T}px,${from}px) rotateX(90deg)`, "bx-in")}
      {/* the rim: up from the tray, down from the lid */}
      <div className="bx-rim" style={{ width: W, height: H, borderWidth: `${T}px ${T}px ${T}px 0`, transform: `translateZ(${tray ? to - 0.4 : from + 0.4}px)` }} />
    </>
  );
}

function dims() {
  return Math.round(Math.min(window.innerHeight * 0.66, window.innerWidth * 0.5, 760));
}
const ease = (t: number) => t * t * (3 - 2 * t);
function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }
