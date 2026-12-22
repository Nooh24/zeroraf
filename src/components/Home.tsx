// Home screen: the platforms seen "from outside". Each platform is a tall
// cover on a 3D arc that curves back into the screen; moving spins the arc
// (spring animation, swish sound). Choosing a cover plays that platform's boot
// animation and opens its shelf. The first cover is "Continue playing": the
// last game played, launched straight from here.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Game, Profile, Settings } from "../types";
import { IGNORED, fireAction, useActions } from "../input/input";
import { groupInfo, platformGroup, sortGroups } from "../lib/platforms";
import { gamesCount } from "../lib/library";
import { formatPlaytime } from "../lib/color";
import { play } from "../lib/sound";
import { fileUrl } from "../api";
import { ButtonGlyph } from "./ButtonGlyph";
import { Avatar } from "./Avatar";
import { PadBatteryIcon } from "./PadBattery";

interface Props {
  games: Game[];
  lastGroup: string | null;
  onEnter: (group: string | null) => void; // null = all games
  onMenu: () => void;
  onSettings: () => void;
  onLaunch: (g: Game) => void;
  onProfiles: () => void;
  onStats: () => void;
  onRandom: () => void;
  profile: Profile | null;
  settings: Settings;
  /** Open the platform-screen customise panel, for the selected folder. */
  onCustomize: (folder: string | null) => void;
}

interface Tile {
  key: string | null;
  label: string;
  name: string;
  count: number;
  colors: [string, string];
  covers: string[];
  resume?: Game;
  art?: string; // full-bleed background (resume tile)
  image?: string; // folder picture chosen by the user
  bgPos?: [number, number];
}

export function Home({ games, lastGroup, onEnter, onMenu, onSettings, onLaunch, onProfiles, onStats, onRandom, profile, settings, onCustomize }: Props) {
  const folders = settings.folders ?? {};
  const tiles = useMemo<Tile[]>(() => {
    const live = games.filter((g) => g.mergedInto === null && g.installed && !g.hidden);
    const by = new Map<string, Game[]>();
    for (const g of live) {
      const k = platformGroup(g);
      if (!by.has(k)) by.set(k, []);
      by.get(k)!.push(g);
    }
    const coversOf = (list: Game[], n: number) =>
      [...list].sort((a, b) => b.lastPlayed - a.lastPlayed || b.playtime - a.playtime).filter((g) => g.coverThumb).slice(0, n)
        .map((g) => fileUrl(g.coverFull ?? g.coverThumb, g.updatedAt)!);
    // Background of a tile: the most recently played game of it that has one.
    const artOf = (list: Game[]) => {
      const g = [...list].sort((a, b) => b.lastPlayed - a.lastPlayed || b.playtime - a.playtime).find((x) => x.background);
      return g ? fileUrl(g.background, g.updatedAt) ?? undefined : undefined;
    };
    // Folder customisation: name, colour, own picture, background, hidden.
    const styled = (t: Tile): Tile => {
      const f = folders[t.key ?? "all"];
      if (!f) return t;
      return {
        ...t,
        name: f.name?.trim() || t.name,
        label: f.name?.trim() || t.label,
        colors: f.color ? [f.color, t.colors[1]] : t.colors,
        image: f.image ? fileUrl(f.image, 1) ?? undefined : undefined,
        art: f.background ? fileUrl(f.background, 1) ?? t.art : t.art,
        bgPos: f.background && f.bgX !== undefined ? [f.bgX, f.bgY ?? 50] : undefined,
      };
    };
    const out: Tile[] = sortGroups([...by.keys()]).filter((k) => !folders[k]?.hidden).map((k) => {
      const info = groupInfo(k);
      const list = by.get(k)!;
      return styled({ key: k, label: info.label, name: info.name, count: list.length, colors: info.colors, covers: coversOf(list, 9), art: artOf(list) });
    });
    if (!folders.all?.hidden) out.push(styled({ key: null, label: "ALL", name: "كل الألعاب", count: live.length, colors: ["#5ab0ff", "#0b1a2e"], covers: coversOf(live, 9), art: artOf(live) }));
    // "Continue playing": the last game played, first in the row.
    const last = [...live].filter((g) => g.lastPlayed > 0).sort((a, b) => b.lastPlayed - a.lastPlayed)[0];
    if (last) {
      const info = groupInfo(platformGroup(last));
      const cover = fileUrl(last.coverFull ?? last.coverThumb, last.updatedAt);
      out.unshift({
        key: "__resume", label: "", name: last.title, count: 0, colors: info.colors, covers: cover ? [cover] : [], resume: last,
        art: fileUrl(last.background, last.updatedAt) ?? undefined,
      });
    }
    return out;
  }, [games, folders]);

  const [i, setI] = useState(() => (tiles[0]?.resume ? 0 : Math.max(0, tiles.findIndex((t) => t.key === lastGroup))));
  const idx = Math.min(i, tiles.length - 1);
  const go = (n: number) => {
    const next = Math.max(0, Math.min(tiles.length - 1, n));
    if (next !== idx) play("swish");
    setI(next);
  };

  // ---- 3D arc, spring-animated (same approach as the shelf) ----
  const nodes = useRef(new Map<number, HTMLDivElement>());
  const pos = useRef(idx);
  const vel = useRef(0);
  const target = useRef(idx);
  target.current = idx;
  const share = settings.homeSize ?? 0.58;
  const top = settings.homeTop ?? 20;
  const [size, setSize] = useState(() => measure(share, top));
  useEffect(() => {
    setSize(measure(share, top));
    const r = () => setSize(measure(share, top));
    window.addEventListener("resize", r);
    return () => window.removeEventListener("resize", r);
  }, [share, top]);
  useLayoutEffect(() => {
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const k = 150, c = 2 * Math.sqrt(k) * 0.8;
      const x = pos.current - target.current;
      vel.current += (-k * x - c * vel.current) * dt;
      pos.current += vel.current * dt;
      if (Math.abs(x) < 0.0005 && Math.abs(vel.current) < 0.001) { pos.current = target.current; vel.current = 0; }
      nodes.current.forEach((el, n) => place(el, n - pos.current, size));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  const open = (t: Tile) => (t.resume ? onLaunch(t.resume) : onEnter(t.key));

  useActions((a) => {
    switch (a) {
      case "left": return go(idx - 1);
      case "right": return go(idx + 1);
      case "a": return tiles[idx] && open(tiles[idx]);
      case "y": return onProfiles();
      case "select": return onStats();
      case "r3": return onRandom();
      case "start": return onMenu();
      case "x": return onSettings();
      case "guide": return fireGuide();
      case "l3": return onCustomize(tiles[idx] ? (tiles[idx].resume ? null : tiles[idx].key ?? "all") : null);
      default: return IGNORED;
    }
  });

  const wheelLock = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    const now = performance.now();
    if (now - wheelLock.current < 120) return;
    wheelLock.current = now;
    const d = Math.sign(e.deltaY || e.deltaX);
    if (d) go(idx + d);
  };

  const cur = tiles[idx];
  const homeArt = settings.homeBg === "default" ? null
    : settings.homeBg === "image" ? fileUrl(settings.homeBgFile || null, settings.homeBgFile ? 1 : 0)
    : cur?.art ?? null;

  return (
    <div className="home" onWheel={onWheel}>
      <div className="home-glow" style={{ background: `radial-gradient(ellipse at 50% 55%, ${cur?.colors[0]}66, transparent 62%)` }} />
      {homeArt && (
        <div className="home-art" key={homeArt}
          style={{ backgroundImage: `url("${homeArt}")`, backgroundPosition: settings.homeBg === "game" && cur?.bgPos ? `${cur.bgPos[0]}% ${cur.bgPos[1]}%` : `${settings.homeBgX ?? 50}% ${settings.homeBgY ?? 40}%`, opacity: 1 - (settings.homeBgDim ?? 0.55) }} />
      )}
      <div className="home-battery"><PadBatteryIcon /></div>
      <div className="home-head" dir="ltr">
        <span className="home-brand">ZERORAF</span>
        {profile && (
          <button className="home-profile" tabIndex={-1} onClick={onProfiles}>
            <Avatar profile={profile} small />
            <span dir="auto">{profile.name}</span>
          </button>
        )}
      </div>
      <div className="home-stage" style={{ "--tile-w": `${size.w}px`, "--tile-h": `${size.h}px` } as React.CSSProperties}>
        {tiles.map((t, n) => (
          <div key={t.key ?? "all"} className={`home-tile ${n === idx ? "focused" : ""} ${t.resume ? "resume" : ""} ${t.key === null ? "all" : ""}`}
            style={{ "--c1": t.colors[0], "--c2": t.colors[1] } as React.CSSProperties}
            ref={(el) => {
              if (el) { nodes.current.set(n, el); place(el, n - pos.current, size); } else nodes.current.delete(n);
            }}
            onClick={() => (n === idx ? open(t) : go(n))}>
            <TileFace t={t} />
          </div>
        ))}
      </div>
      {cur && (
        <div className="home-info" key={cur.key ?? "all"}>
          <h1 dir="auto">{cur.name}</h1>
          <p>{cur.resume ? `تابع اللعب · ${formatPlaytime(cur.resume.playtime)}` : gamesCount(cur.count)}</p>
        </div>
      )}
      <footer className="bottombar home-hints">
        <div className="hints">
          {([
            ["a", cur?.resume ? "تشغيل" : "دخول", "a"],
            ["dpad", "تصفح", null],
            ["y", "الملف الشخصي", "y"],
            ["select", "إحصائيات", "select"],
            ["r3", "وش ألعب؟", "r3"],
            ["x", "الإعدادات", "x"],
            ["l3", "تخصيص", "l3"],
            ["start", "القائمة", "start"],
          ] as const).map(([b, label, act], k) => (
            <button key={k} className="hint" tabIndex={-1} onClick={() => act && fireAction(act)}>
              <ButtonGlyph b={b} /><span>{label}</span>
            </button>
          ))}
        </div>
      </footer>
    </div>
  );
}

/** Guide on the platform screen: the same quick menu as from a game. */
function fireGuide() {
  window.dispatchEvent(new CustomEvent("zeroraf-guide"));
}

/** What is drawn on one platform cover. */
function TileFace({ t }: { t: Tile }) {
  if (t.resume) {
    return (
      <div className="tile-face">
        {/* One picture only: the game's background art, or its cover when it has none. */}
        {(t.art || t.covers[0]) && <div className="tile-art" style={{ backgroundImage: `url("${t.art || t.covers[0]}")` }} />}
        <div className="tile-shade" />
        <div className="tile-label small">▶ تابع اللعب</div>
      </div>
    );
  }
  // Every folder (and All games) has the same face: a mosaic of its games
  // (or the user's own picture) behind the library emblem, and its name.
  return (
    <div className="tile-face">
      {t.image ? <div className="tile-art" style={{ backgroundImage: `url("${t.image}")` }} /> : (
        <div className="tile-mosaic">
          {Array.from({ length: 9 }, (_, k) => t.covers[k % Math.max(1, t.covers.length)]).map((c, k) =>
            c ? <img key={k} src={c} alt="" draggable={false} /> : <i key={k} />)}
        </div>
      )}
      <div className="tile-shade" />
      {!t.image && (
        <svg className="tile-emblem" viewBox="0 0 64 64" aria-hidden>
          <rect x="6" y="14" width="14" height="40" rx="2.5" />
          <rect x="24" y="10" width="14" height="44" rx="2.5" />
          <rect x="43" y="15" width="13" height="39" rx="2.5" transform="rotate(12 49 34)" />
          <path d="M4 58h56" strokeWidth="3" strokeLinecap="round" />
        </svg>
      )}
      <div className="tile-label">{t.key === null && t.label === "ALL" ? "كل الألعاب" : t.label}</div>
    </div>
  );
}

interface Size { w: number; h: number }

/** Covers fill most of the height (the hints and title sit under them). */
function measure(share: number, topVh = 20): Size {
  const vh = window.innerHeight;
  // Room left under the tiles for the name and the button hints (short
  // screens such as 720p, or TV mode with a margin).
  const room = vh * (1 - topVh / 100 - 0.05) - 175;
  const h = Math.round(Math.max(200, Math.min(vh * share, window.innerWidth * share * 0.85, room)));
  return { w: Math.round(h * 0.66), h };
}

/** Place a cover on the arc at signed distance `d` from the centre. */
function place(el: HTMLDivElement, d: number, { w }: Size) {
  const ad = Math.abs(d);
  const step = 0.42; // radians between covers
  const radius = w * 2.1;
  const a = Math.max(-1.45, Math.min(1.45, d * step));
  const x = Math.sin(a) * radius;
  const z = (Math.cos(a) - 1) * radius - Math.min(ad, 1) * w * 0.25;
  const scale = 1 - Math.min(ad, 1) * 0.08;
  const fade = Math.max(0, 1 - Math.max(0, ad - 2.2) * 0.8);
  el.style.transform = `translate3d(${x.toFixed(1)}px,0,${z.toFixed(1)}px) rotateY(${(a * 57.3 * 0.9).toFixed(2)}deg) scale(${scale.toFixed(3)})`;
  el.style.opacity = fade.toFixed(3);
  el.style.zIndex = String(1000 - Math.round(ad * 10));
  el.style.visibility = fade <= 0.001 ? "hidden" : "visible";
  el.style.filter = ad < 0.5 ? "none" : `brightness(${(1 - Math.min(ad, 2) * 0.22).toFixed(2)}) saturate(${(1 - Math.min(ad, 1) * 0.3).toFixed(2)})`;
}
