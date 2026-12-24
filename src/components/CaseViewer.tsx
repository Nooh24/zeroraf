// Full-screen 3D box viewer (R3 / RS / R on the shelf, or from Details):
// the game's case with front, back, spine and edges, turned freely with the
// right stick, the d-pad, or by dragging with the mouse; A flips it over.

import { useEffect, useRef, useState } from "react";
import type { Game } from "../types";
import { BackCase, GameCase } from "./GameCase";
import { ButtonGlyph } from "./ButtonGlyph";
import { IGNORED, fireAction, getRightStick, useActions } from "../input/input";
import { caseBand } from "../lib/platforms";
import { useBoxRatio } from "../lib/boxShape";
import { fallbackColors } from "../lib/color";
import { fileUrl } from "../api";

interface Props {
  game: Game;
  caseStyle: "physical" | "digital";
  showBand: boolean;
  onClose: () => void;
  onChangeBack: () => void;
}

export function CaseViewer({ game, caseStyle, showBand, onClose, onChangeBack }: Props) {
  const box = useRef<HTMLDivElement>(null);
  // Current and target angles (degrees); the frame loop eases one toward the other.
  const cur = useRef({ y: -38, x: 8, z: 0.85 });
  const target = useRef({ y: 0, x: 0, z: 1 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [side, setSide] = useState<"front" | "back">("front");

  const [size, setSize] = useState(() => dims());
  useEffect(() => {
    const on = () => setSize(dims());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const H = size;
  const W = H * useBoxRatio(game, caseStyle);
  const D = H * (caseStyle === "physical" ? 0.075 : 0.035);

  // Frame loop: right stick + easing.
  useEffect(() => {
    let raf = 0, last = performance.now();
    const tick = (t: number) => {
      const dt = Math.min(50, t - last) / 1000;
      last = t;
      const s = getRightStick();
      if (s.x || s.y) {
        target.current.y += s.x * 220 * dt;
        target.current.x = clamp(target.current.x - s.y * 120 * dt, -40, 40);
      }
      const c = cur.current, g = target.current;
      const k = drag.current ? 1 : 1 - Math.pow(0.0015, dt); // ~smooth spring-like ease
      c.y += (g.y - c.y) * k;
      c.x += (g.x - c.x) * k;
      c.z += (g.z - c.z) * k;
      if (box.current) box.current.style.transform = `scale(${c.z}) rotateX(${c.x}deg) rotateY(${c.y}deg)`;
      const a = ((c.y % 360) + 360) % 360;
      setSide(a > 90 && a < 270 ? "back" : "front");
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const turn = (deg: number) => { target.current.y = Math.round((target.current.y + deg) / 15) * 15; };
  useActions((a) => {
    switch (a) {
      case "left": return turn(-45);
      case "right": return turn(45);
      case "up": target.current.x = clamp(target.current.x + 15, -40, 40); return;
      case "down": target.current.x = clamp(target.current.x - 15, -40, 40); return;
      case "a": return turn(180);
      case "y": {
        // Back to the nearest front view.
        const g = target.current;
        g.y = Math.round(g.y / 360) * 360; g.x = 0; g.z = 1;
        return;
      }
      case "lb": target.current.z = clamp(target.current.z - 0.12, 0.6, 1.5); return;
      case "rb": target.current.z = clamp(target.current.z + 0.12, 0.6, 1.5); return;
      case "x": return onChangeBack();
      case "b": case "r3": return onClose();
      default: return IGNORED;
    }
  });

  const onDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    target.current.y += (e.clientX - d.x) * 0.45;
    target.current.x = clamp(target.current.x - (e.clientY - d.y) * 0.3, -40, 40);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onUp = () => { drag.current = null; };
  const onWheel = (e: React.WheelEvent) => {
    target.current.z = clamp(target.current.z - Math.sign(e.deltaY) * 0.08, 0.6, 1.5);
  };

  const p = caseBand(game);
  const [ca, cb] = game.colors.length >= 2 ? game.colors : fallbackColors(game.title);
  const bg = fileUrl(game.background, game.updatedAt);
  const faceVars = { "--case-h": `${H}px`, "--case-w": `${W}px` } as React.CSSProperties;

  return (
    <div className="viewer" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}>
      {bg && <div className="viewer-bg" style={{ backgroundImage: `url("${bg}")` }} />}
      <div className="viewer-glow" style={{ color: ca }} />
      <div className="viewer-title">
        <h2 dir="auto">{game.title}</h2>
        <span className="viewer-side">{side === "front" ? "الوجه الأمامي" : "الوجه الخلفي"}{side === "back" && !game.coverBack ? " · مولّد تلقائياً" : ""}</span>
      </div>
      <div className="viewer-stage">
        <div className="viewer-box" ref={box} style={{ width: W, height: H }}>
          {/* front */}
          <div className="vf" style={{ ...faceVars, width: W, height: H, transform: `translateZ(${D / 2}px)` }}>
            <GameCase game={game} hi caseStyle={caseStyle} showBand={showBand} />
          </div>
          {/* back */}
          <div className="vf" style={{ ...faceVars, width: W, height: H, transform: `rotateY(180deg) translateZ(${D / 2}px)` }}>
            <BackCase game={game} caseStyle={caseStyle} showBand={showBand} />
          </div>
          {/* spine (left when facing the front) */}
          {game.coverSpine ? (
            <div className="vf v-spine" style={{ width: D, height: H, left: (W - D) / 2, transform: `rotateY(-90deg) translateZ(${W / 2}px)`, background: `center / 100% 100% url("${fileUrl(game.coverSpine, game.updatedAt)}")` }} />
          ) : (
          <div className="vf v-spine" style={{ width: D, height: H, left: (W - D) / 2, transform: `rotateY(-90deg) translateZ(${W / 2}px)`, background: `linear-gradient(90deg, ${cb}, ${ca} 50%, ${cb})` }}>
            {showBand && <div className="v-spine-band" style={{ background: p.color, color: p.text }}>{p.label}</div>}
            <div className="v-spine-title" dir="auto" style={{ fontSize: Math.max(9, D * 0.42) }}>{game.title}</div>
          </div>
          )}
          {/* opening edge (right) */}
          <div className="vf v-edge" style={{ width: D, height: H, left: (W - D) / 2, transform: `rotateY(90deg) translateZ(${W / 2}px)` }} />
          {/* top and bottom */}
          <div className="vf v-edge" style={{ width: W, height: D, top: (H - D) / 2, transform: `rotateX(90deg) translateZ(${H / 2}px)` }} />
          <div className="vf v-edge" style={{ width: W, height: D, top: (H - D) / 2, transform: `rotateX(-90deg) translateZ(${H / 2}px)` }} />
        </div>
        <div className="viewer-floor" style={{ width: W * 1.3 }} />
      </div>
      <footer className="bottombar viewer-hints">
        <div className="hints">
          {([
            ["r3", "", null], ["dpad", "تدوير", null], ["a", "اقلب", "a"], ["y", "الأمام", "y"],
            ["lb", "", "lb"], ["rb", "تكبير", "rb"], ["x", "تغيير الخلفي", "x"], ["b", "رجوع", "b"],
          ] as const).map(([b, label, act], i) => (
            <button key={i} className="hint" tabIndex={-1} onPointerDown={(e) => e.stopPropagation()} onClick={() => act && fireAction(act)}>
              <ButtonGlyph b={b} />{label && <span>{label}</span>}
            </button>
          ))}
        </div>
        <div className="counter">العصا اليمنى أو السحب بالماوس للتدوير الحر</div>
      </footer>
    </div>
  );
}

function dims() {
  return Math.round(Math.min(window.innerHeight * 0.66, window.innerWidth * 0.5, 760));
}
function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }
