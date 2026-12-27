// Full-screen boot animations, drawn on a canvas with a synthesised chord:
//  * "intro": ZERORAF start-up. Light particles gather into a ring, the ring
//    flashes, and the name writes itself out.
//  * platform boots, when entering a platform from the home screen, themed
//    per family: drifting light motes (PlayStation), expanding rings (Xbox),
//    a bright colour wipe (Nintendo), a light sweep over a grid (PC), and
//    scanlines (Sega / retro).
// All original artwork; no console logos or start-up sounds are reproduced.
// Any button skips.

import { useEffect, useRef, useState } from "react";
import { IGNORED, useActions } from "../input/input";
import { chord, play } from "../lib/sound";
import introVideo from "../assets/intro.mp4";
import type { Family } from "../lib/platforms";

export type BootVariant = "intro" | Family;

interface Props {
  variant: BootVariant;
  title: string;
  subtitle?: string;
  colors: [string, string];
  onDone: () => void;
}

const ROOT_HZ: Record<BootVariant, number> = {
  intro: 130.81, // C
  playstation: 146.83, // D
  xbox: 110, // A
  nintendo: 196, // G
  pc: 164.81, // E
  sega: 174.61, // F
  retro: 174.61,
};

export function Boot({ variant, title, subtitle, colors, onDone }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [leaving, setLeaving] = useState(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const duration = variant === "intro" ? 5000 : 2300;

  const finish = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(() => doneRef.current(), 380);
  };

  // Swallow every input while booting; any button skips.
  useActions((a) => {
    if (["a", "b", "start", "select", "x", "y"].includes(a)) finish();
    else return IGNORED;
  });

  useEffect(() => {
    chord(ROOT_HZ[variant], variant === "intro" ? 4.8 : 2.6, variant !== "nintendo");
    if (variant === "nintendo") play("launch");
    const t = setTimeout(finish, duration);
    const onClick = () => finish();
    window.addEventListener("pointerdown", onClick);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", onClick); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const c = canvas.current!;
    const ctx = c.getContext("2d")!;
    let raf = 0;
    const start = performance.now();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      c.width = window.innerWidth * dpr;
      c.height = window.innerHeight * dpr;
    };
    resize();
    window.addEventListener("resize", resize);
    const W = () => c.width, H = () => c.height;
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const parts = Array.from({ length: variant === "intro" ? 260 : 140 }, () => ({
      x: Math.random(), y: Math.random(), r: rnd(0.6, 2.6), s: rnd(0.2, 1), a: rnd(0, Math.PI * 2), d: rnd(0.25, 1),
    }));

    const draw = (now: number) => {
      const t = (now - start) / 1000;
      const w = W(), h = H(), cx = w / 2, cy = h * 0.46, m = Math.min(w, h);
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";

      if (variant === "intro") {
        // Particles spiral in to a ring (0–1.8 s), the ring flashes, then drifts.
        const gather = Math.min(1, t / 1.8);
        const ease = 1 - Math.pow(1 - gather, 3);
        for (const p of parts) {
          const ang = p.a + t * 0.6 * p.s;
          const ringR = m * 0.16 * (0.92 + p.d * 0.16);
          const fx = p.x * w, fy = p.y * h;
          const rx = cx + Math.cos(ang) * ringR, ry = cy + Math.sin(ang) * ringR;
          const x = fx + (rx - fx) * ease, y = fy + (ry - fy) * ease;
          // The ring dissolves once the name starts writing itself out.
          const fade = t > 1.8 ? Math.max(0.12, 1 - (t - 1.8) / 0.9) : 1;
          const alpha = (0.25 + 0.75 * ease) * fade;
          ctx.fillStyle = `rgba(120, 190, 255, ${alpha * p.d})`;
          ctx.beginPath(); ctx.arc(x, y, p.r * dpr, 0, Math.PI * 2); ctx.fill();
        }
        if (t > 1.7) {
          const k = Math.max(0, 1 - (t - 1.7) / 1.4);
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, m * 0.5);
          g.addColorStop(0, `rgba(160, 215, 255, ${0.55 * k})`);
          g.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        }
      } else if (variant === "playstation") {
        // Soft motes drifting up through a deep colour wash.
        for (const p of parts) {
          const y = ((p.y - t * 0.05 * p.s) % 1 + 1) % 1;
          const x = p.x + Math.sin(t * 0.7 + p.a) * 0.01;
          ctx.fillStyle = `rgba(170, 200, 255, ${0.15 + 0.45 * p.d})`;
          ctx.beginPath(); ctx.arc(x * w, y * h, p.r * 1.8 * dpr, 0, Math.PI * 2); ctx.fill();
        }
      } else if (variant === "xbox") {
        // Rings expanding from the centre.
        for (let i = 0; i < 5; i++) {
          const r = ((t * 0.55 + i * 0.22) % 1.1) * m * 0.75;
          const a = Math.max(0, 1 - r / (m * 0.75));
          ctx.strokeStyle = `rgba(120, 255, 120, ${a * 0.55})`;
          ctx.lineWidth = (2 + 6 * a) * dpr;
          ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
        }
      } else if (variant === "pc") {
        // Perspective grid with a light sweeping across it.
        ctx.strokeStyle = "rgba(120, 170, 255, 0.18)";
        ctx.lineWidth = 1 * dpr;
        for (let i = -12; i <= 12; i++) {
          ctx.beginPath(); ctx.moveTo(cx + i * w * 0.02, cy); ctx.lineTo(cx + i * w * 0.12, h); ctx.stroke();
        }
        for (let j = 0; j < 12; j++) {
          const y = cy + Math.pow(((j / 12 + t * 0.25) % 1), 2) * (h - cy);
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        }
        const sx = ((t / 1.6) % 1) * w * 1.4 - w * 0.2;
        const g = ctx.createLinearGradient(sx - w * 0.15, 0, sx + w * 0.15, 0);
        g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(0.5, "rgba(140, 190, 255, 0.25)"); g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      } else if (variant === "sega" || variant === "retro") {
        ctx.fillStyle = "rgba(255,255,255,0.05)";
        for (let y = (t * 40 * dpr) % (4 * dpr); y < h; y += 4 * dpr) ctx.fillRect(0, y, w, 1 * dpr);
      }
      ctx.globalCompositeOperation = "source-over";
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", resize); };
  }, [variant]);

  const style = {
    "--c1": colors[0],
    "--c2": colors[1],
  } as React.CSSProperties;

  return (
    <div className={`boot boot-${variant} ${leaving ? "leaving" : ""}`} style={style}>
      <canvas ref={canvas} className="boot-canvas" />
      {variant === "nintendo" && <div className="boot-wipe" />}
      <div className="boot-center">
        {variant === "intro" ? (
          <div className="boot-logo" dir="ltr">
            <span className="boot-zero">ARCADE</span>
            {"\u00a0N&H".split("").map((ch, i) => (
              <span key={i} className="boot-letter" style={{ animationDelay: `${2.0 + i * 0.12}s` }}>{ch}</span>
            ))}
          </div>
        ) : (
          <div className="boot-title" dir="ltr" style={title.length > 14 ? { zoom: Math.max(0.4, 14 / title.length) } : undefined}>{title}</div>
        )}
        {subtitle && <div className="boot-sub">{subtitle}</div>}
      </div>
    </div>
  );
}

/**
 * The user's own folder intro: a picture (shown 2.5 s), an animated picture
 * (4 s) or a video (until it ends, 20 s at most). Any button skips it.
 */
export function MediaIntro({ src, onDone, volume = 1, onFail }: { src: string; onDone: () => void; volume?: number; onFail?: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const left = useRef(false);
  const finish = () => {
    if (left.current) return;
    left.current = true;
    setLeaving(true);
    setTimeout(() => doneRef.current(), 380);
  };
  const ext = (src.split("?")[0].split(".").pop() ?? "").toLowerCase();
  const video = ext === "mp4" || ext === "webm";
  const animated = ext === "gif" || ext === "webp";

  useActions((a) => {
    if (["a", "b", "start", "select", "x", "y"].includes(a)) finish();
    else return IGNORED;
  });
  useEffect(() => {
    const t = setTimeout(finish, video ? 20000 : animated ? 4000 : 2500);
    const onClick = () => finish();
    window.addEventListener("pointerdown", onClick);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", onClick); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Playback that is refused gives no error event: show the fallback instead.
  const player = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = player.current;
    if (!v) return;
    v.volume = Math.max(0, Math.min(1, volume));
    v.play().catch((e) => { if (e?.name === "NotAllowedError") (onFail ?? finish)(); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`media-intro ${leaving ? "leaving" : ""}`}>
      {video
        ? <video src={src} autoPlay playsInline onEnded={finish} onError={onFail ?? finish} muted={volume === 0}
            ref={player} />
        : <img src={src} alt="" draggable={false} onError={finish} />}
      <div className="skip">أي زر للتخطي</div>
    </div>
  );
}

/**
 * The app's opening video (walking down the street to the ARCADE N&H shop),
 * with its own sound at the volume of the app's sounds. Any button skips it;
 * if it cannot play, the drawn intro is shown instead.
 */
export function AppIntro({ sound, title, colors, onDone }: { sound: number; title: string; colors: [string, string]; onDone: () => void }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Boot variant="intro" title={title} colors={colors} onDone={onDone} />;
  return <MediaIntro src={introVideo} volume={sound} onDone={onDone} onFail={() => setFailed(true)} />;
}
