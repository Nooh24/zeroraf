// Fixed screen furniture around the shelf: top bar (title, clock, perf),
// game info under the focused case, and the bottom hint bar.

import { PadBatteryIcon } from "./PadBattery";
import logoMark from "../assets/logo.webp";
import { useEffect, useState } from "react";
import type { Action, Game, PerfStats } from "../types";
import { api } from "../api";
import { platformInfo, sourceLabel } from "../lib/platforms";
import { formatBytes } from "../lib/color";
import { isArabic } from "../lib/tidy";
import { stars, statusInfo } from "../lib/status";
import { ButtonGlyph } from "./ButtonGlyph";
import { LevelTabs } from "./Levels";
import { fireAction } from "../input/input";

export function TopBar({ showPerf, subtitle, levels }: {
  showPerf: boolean; subtitle: string;
  /** Pages of this screen, to show which one is in view (see Levels.tsx). */
  levels?: { names: string[]; level: number; onPick: (n: number) => unknown };
}) {
  const [now, setNow] = useState(() => new Date());
  const [perf, setPerf] = useState<PerfStats | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000 * 15);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!showPerf) return;
    let alive = true;
    const tick = () => api.perfStats().then((p) => alive && setPerf(p)).catch(() => {});
    tick();
    const t = setInterval(tick, 2000);
    return () => { alive = false; clearInterval(t); };
  }, [showPerf]);

  return (
    <header className="topbar">
      <div className="brand" dir="ltr">
        <div className="brand-name"><img className="brand-mark small" src={logoMark} alt="" draggable={false} />ARCADE N&H</div>
        <div className="app-credits" data-no-tr>by Nooh24 · KIRA</div>
        <div className="brand-tagline" dir="rtl">كل ألعابك على رف واحد</div>
        <div className="brand-sub" dir="rtl">{subtitle}</div>
        {levels && <LevelTabs levels={levels.names} level={levels.level} onPick={levels.onPick} />}
      </div>
      <div className="topbar-right" dir="ltr">
        {showPerf && perf && (
          <div className="perf">
            <PerfMeter label="CPU" value={perf.cpu} />
            {perf.gpu !== null && <PerfMeter label="GPU" value={perf.gpu} />}
            <PerfMeter label="RAM" value={(perf.ramUsed / perf.ramTotal) * 100} detail={`${(perf.ramUsed / 1024 ** 3).toFixed(1)} GB`} />
          </div>
        )}
        <PadBatteryIcon />
        <div className="clock">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
      </div>
    </header>
  );
}

function PerfMeter({ label, value, detail }: { label: string; value: number; detail?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="perf-meter" title={detail}>
      <span className="perf-label">{label}</span>
      <span className="perf-bar"><span style={{ transform: `scaleX(${v / 100})` }} /></span>
      <span className="perf-val">{Math.round(v)}%</span>
    </div>
  );
}

/** Badges shown under the title: source, emulator, tags such as 4K / Mods. */
export function gameBadges(g: Game): string[] {
  const out = [sourceLabel(g.source)];
  if (g.source.startsWith("emu:") && g.core) out.push(g.core);
  for (const b of g.badges) if (!out.includes(b)) out.push(b);
  for (const t of g.tags) {
    const T = t.trim();
    if (/^(4k|hdr|vr|mods?|مودات|60fps|120fps|ray ?tracing)$/i.test(T)) out.push(/^mods?$/i.test(T) ? "مودات" : T.toUpperCase());
  }
  if (isArabic(g)) out.push("معرّبة");
  if (g.favorite) out.push("★ مفضلة");
  const st = statusInfo(g.status);
  if (st) out.push(`${st.icon} ${st.label}`);
  if (g.rating) out.push(stars(g.rating));
  return Array.from(new Set(out));
}

export function GameInfo({ game }: { game: Game | undefined }) {
  if (!game) return <div className="game-info" />;
  const meta = [
    platformInfo(game.platform).label,
    game.region,
    game.serial,
    formatBytes(game.installSize),
  ].filter(Boolean);
  return (
    <div className="game-info" key={game.id}>
      <h1 className="game-title" dir="auto">{game.title}</h1>
      <div className="game-meta" dir="ltr">
        {meta.map((m, i) => (
          <span key={i} className="meta-item">{m}</span>
        ))}
        {gameBadges(game).map((b) => (
          <span key={b} className="badge">{b}</span>
        ))}
      </div>
    </div>
  );
}

interface Hint { b: Parameters<typeof ButtonGlyph>[0]["b"]; label: string; action?: Action }

export function BottomBar({ position, total, extra }: { position: number; total: number; extra?: string }) {
  const hints: Hint[] = [
    { b: "a", label: "تشغيل", action: "a" },
    { b: "dpad", label: "تصفح" },
    // The bar runs right to left: R before L so the pair reads "L R" on screen.
    { b: "rb", label: "", action: "rb" },
    { b: "lb", label: "قفز", action: "lb" },
    { b: "rt", label: "", action: "rt" },
    { b: "lt", label: "سريع", action: "lt" },
    { b: "b", label: "المنصات", action: "b" },
    { b: "x", label: "الإعدادات", action: "x" },
    { b: "y", label: "التفاصيل", action: "y" },
    { b: "r3", label: "العلبة", action: "r3" },
    { b: "l3", label: "تخصيص", action: "l3" },
    { b: "select", label: "بحث", action: "select" },
    { b: "start", label: "القائمة", action: "start" },
  ];
  return (
    <footer className="bottombar">
      <div className="hints">
        {hints.map((h, i) => (
          <button key={i} className="hint" onClick={() => h.action && fireAction(h.action)} tabIndex={-1}>
            <ButtonGlyph b={h.b} />
            {h.label && <span>{h.label}</span>}
          </button>
        ))}
      </div>
      <div className="counter" dir="ltr">
        {extra && <span className="counter-extra" dir="rtl">{extra}</span>}
        {total ? `${position} / ${total}` : "0 / 0"}
      </div>
    </footer>
  );
}
