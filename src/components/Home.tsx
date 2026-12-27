// Home screen: the platforms seen "from outside". Each platform is a tall
// cover on a 3D arc that curves back into the screen; moving spins the arc
// (spring animation, swish sound). Choosing a cover plays that platform's boot
// animation and opens its shelf. The first cover is "Continue playing": the
// last game played, launched straight from here.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Game, Profile, Settings } from "../types";
import { IGNORED, fireAction, useActions } from "../input/input";
import { groupInfo, platformGroup, sortGroups } from "../lib/platforms";
import { collectionKeys, inCollection, isMine, keyOf } from "../lib/collections";
import { gamesCount } from "../lib/library";
import { formatPlaytime } from "../lib/color";
import { play } from "../lib/sound";
import { fileUrl } from "../api";
import { ButtonGlyph } from "./ButtonGlyph";
import { LayoutButton } from "./LayoutButton";
import { Avatar } from "./Avatar";
import { PadBatteryIcon } from "./PadBattery";
import { FolderEmblem } from "./FolderEmblem";
import { CABINET_RATIO, Cabinet } from "./Cabinet";
import { LevelPeek, LevelTabs, useLevelLock } from "./Levels";
import { HomeMore } from "./HomeMore";
import type { Tab as SettingsTab } from "./AppSettings";
import logoMark from "../assets/logo.webp";
import { LiveScene } from "./LiveScene";

interface Props {
  games: Game[];
  lastGroup: string | null;
  onEnter: (group: string | null) => void; // null = all games
  onMenu: () => void;
  onSettings: (tab?: SettingsTab) => void;
  /** Save a settings change made here (a theme from the lower page). */
  onApplySettings: (s: Settings) => void;
  onLaunch: (g: Game) => void;
  onFeedback: () => void;
  onQuit: () => void;
  onNewTheme: () => void;
  onProfiles: () => void;
  /** Choose how the games are shown, for this folder or all of them. */
  onLayout: (folder: string | null) => void;
  onStats: () => void;
  onRandom: () => void;
  profile: Profile | null;
  settings: Settings;
  /** Make a new folder of games (the last tile). */
  onAddFolder: () => void;
  /** Open the platform-screen customise panel, for the selected folder. */
  onCustomize: (folder: string | null) => void;
  covered: boolean; // a dialog lies over the page
}

interface Tile {
  key: string | null;
  label: string;
  name: string;
  count: number;
  colors: [string, string];
  covers: string[];
  resume?: Game;
  add?: boolean; // the empty folder that makes a new one
  art?: string; // picture behind the screen while the tile is selected
  image?: string; // folder picture chosen by the user
  emblem?: string; // the user's own logo for the folder
  bgPos?: [number, number];
}

/** Key of the last tile, the empty folder that makes a new one. */
const ADD = "__add";

/**
 * The platform folders in the order the user set ("all" = All games), the
 * rest after them in the usual order. Hidden folders are left out.
 */
export function folderKeys(games: Game[], settings: Settings): string[] {
  const folders = settings.folders ?? {};
  const live = games.filter((g) => g.mergedInto === null && g.installed && !g.hidden);
  const keys = [...sortGroups([...new Set(live.map(platformGroup))]), ...collectionKeys(live)].filter((k) => !folders[k]?.hidden);
  if (!folders.all?.hidden) keys.push("all");
  const order = settings.folderOrder ?? [];
  const rank = (k: string) => { const r = order.indexOf(k); return r < 0 ? order.length + keys.indexOf(k) : r; };
  return [...keys].sort((a, b) => rank(a) - rank(b));
}

/** Move one folder a place to the left (-1) or right (+1); returns the new order. */
export function moveFolder(keys: string[], key: string, dir: -1 | 1): string[] {
  const i = keys.indexOf(key), j = i + dir;
  if (i < 0 || j < 0 || j >= keys.length) return keys;
  const out = [...keys];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export function Home({ games, lastGroup, onEnter, onMenu, onSettings, onApplySettings, onLaunch, onFeedback, onQuit, onNewTheme, onProfiles, onLayout, onStats, onRandom, profile, settings, onAddFolder, onCustomize, covered }: Props) {
  // Lower page: settings, controllers, themes (see HomeMore.tsx).
  const [level, setLevel] = useState(0);
  const lock = useLevelLock();
  const goLevel = (n: number) => {
    if (n === level || lock.busy()) return IGNORED;
    lock.start();
    play(n ? "open" : "back");
    setLevel(n);
  };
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
        emblem: f.emblem ? fileUrl(f.emblem, 1) ?? undefined : undefined,
        art: f.background ? fileUrl(f.background, 1) ?? t.art : t.art,
        bgPos: f.background && f.bgX !== undefined ? [f.bgX, f.bgY ?? 50] : undefined,
      };
    };
    const out: Tile[] = folderKeys(games, settings).map((k) => {
      if (k === "all") return styled({ key: null, label: "ALL", name: "كل الألعاب", count: live.length, colors: ["#5ab0ff", "#0b1a2e"], covers: coversOf(live, 9), art: artOf(live) });
      const info = groupInfo(k);
      const list = isMine(k) ? live.filter((g) => inCollection(k, g)) : by.get(k)!;
      return styled({ key: k, label: info.label, name: info.name, count: list.length, colors: info.colors, covers: coversOf(list, 9), art: artOf(list) });
    });
    // "Continue playing": the last game played, first in the row.
    const last = [...live].filter((g) => g.lastPlayed > 0).sort((a, b) => b.lastPlayed - a.lastPlayed)[0];
    if (last) {
      const info = groupInfo(platformGroup(last));
      const cover = fileUrl(last.coverFull ?? last.coverThumb, last.updatedAt);
      out.unshift({
        key: "__resume", label: "", name: last.title, count: 0, colors: info.colors, covers: cover ? [cover] : [], resume: last,
        art: fileUrl(last.background, last.updatedAt) ?? undefined, // behind the screen, not on the tile
      });
    }
    out.push({ key: ADD, label: "إضافة مجلد", name: "إضافة مجلد", count: 0, colors: ["#4a5a78", "#121a2b"], covers: [], add: true });
    return out;
  }, [games, folders, settings.folderOrder, settings.collections]);

  const [i, setI] = useState(() => (tiles[0]?.resume ? 0 : Math.max(0, tiles.findIndex((t) => t.key === lastGroup))));
  const idx = Math.min(i, tiles.length - 1);
  const go = (n: number) => {
    const next = Math.max(0, Math.min(tiles.length - 1, n));
    if (next !== idx) play("swish");
    setI(next);
  };
  // When the folders are reordered the selection follows its folder.
  const selKey = useRef<string | null | undefined>(tiles[idx]?.key);
  const made = useRef(settings.collections?.length ?? 0);
  useEffect(() => {
    // A folder just made from the empty one is the one selected.
    const mine = settings.collections ?? [];
    if (mine.length > made.current && selKey.current === ADD) selKey.current = keyOf(mine[mine.length - 1]);
    made.current = mine.length;
    const k = selKey.current;
    if (tiles[idx]?.key === k) return;
    const j = tiles.findIndex((t) => t.key === k);
    if (j >= 0) setI(j);
  }, [tiles]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { selKey.current = tiles[idx]?.key; }, [idx]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- 3D arc, spring-animated (same approach as the shelf) ----
  const nodes = useRef(new Map<number, HTMLDivElement>());
  const pos = useRef(idx);
  const vel = useRef(0);
  const target = useRef(idx);
  target.current = idx;
  const arcade = settings.homeLayout === "arcade";
  const simple = settings.homeLayout === "simple";
  const put = arcade ? placeMachine : simple ? placeIcon : place;
  const share = settings.homeSize ?? 0.58;
  const top = settings.homeTop ?? 20;
  const [size, setSize] = useState(() => measure(share, top));
  useEffect(() => {
    setSize(measure(share, top));
    const r = () => setSize(measure(share, top));
    window.addEventListener("resize", r);
    return () => window.removeEventListener("resize", r);
  }, [share, top]);
  // Standing still needs no work; any redraw of the page places the tiles once more.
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
      const k = 150, c = 2 * Math.sqrt(k) * 0.8;
      const x = pos.current - target.current;
      vel.current += (-k * x - c * vel.current) * dt;
      pos.current += vel.current * dt;
      if (Math.abs(x) < 0.0005 && Math.abs(vel.current) < 0.001) { pos.current = target.current; vel.current = 0; settled.current = true; }
      nodes.current.forEach((el, n) => put(el, n - pos.current, size));
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [size, put]);

  // "Continue playing" stands for the folder its game is in.
  const at = tiles[idx];
  const curFolder = at ? (at.resume ? platformGroup(at.resume) : at.add ? null : at.key ?? "all") : null;
  const enter = (t: Tile) => (t.resume ? onLaunch(t.resume) : t.add ? onAddFolder() : onEnter(t.key));
  // In the arcade you walk up to the machine, into its screen.
  const stage = useRef<HTMLDivElement>(null);
  const walking = useRef(false);
  const open = (t: Tile) => {
    if (!arcade || t.resume || t.add || !stage.current) return enter(t);
    if (walking.current) return;
    walking.current = true;
    play("open");
    const a = stage.current.animate([{ transform: "none", opacity: 1 }, { transform: "scale(3.4)", opacity: 0 }], { duration: 420, easing: "cubic-bezier(0.6, 0, 0.9, 0.5)", fill: "forwards" });
    const done = () => { walking.current = false; enter(t); };
    a.finished.then(done, done);
  };

  useActions((a) => {
    switch (a) {
      case "down": return goLevel(1);
      case "up": return IGNORED;
      case "left": return go(idx - 1);
      case "right": return go(idx + 1);
      case "a": return tiles[idx] && open(tiles[idx]);
      case "y": return onProfiles();
      case "layout": return level ? IGNORED : onLayout(curFolder);
      case "select": return onStats();
      case "r3": return onRandom();
      case "start": return onMenu();
      case "x": return onSettings();
      case "guide": return fireGuide();
      case "l3": return onCustomize(tiles[idx] ? (tiles[idx].resume || tiles[idx].add ? null : tiles[idx].key ?? "all") : null);
      default: return IGNORED;
    }
  }, true, 0);

  const wheelLock = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    const now = performance.now();
    if (now - wheelLock.current < 120) return;
    wheelLock.current = now;
    const d = Math.sign(e.deltaY || e.deltaX);
    if (d) go(idx + d);
  };

  const cur = tiles[idx];
  const homeArt = settings.homeBg === "default" || settings.homeBg === "logo" ? null
    : settings.homeBg === "image" ? fileUrl(settings.homeBgFile || null, settings.homeBgFile ? 1 : 0)
    : cur?.art ?? null;

  return (
    <div className="home" onWheel={onWheel}>
      <div className="home-glow" style={{ background: `radial-gradient(ellipse at 50% 55%, ${cur?.colors[0]}66, transparent 62%)` }} />
      {homeArt && (
        <div className="home-art" key={homeArt}
          style={{ backgroundImage: `url("${homeArt}")`, backgroundPosition: settings.homeBg === "game" && cur?.bgPos ? `${cur.bgPos[0]}% ${cur.bgPos[1]}%` : `${settings.homeBgX ?? 50}% ${settings.homeBgY ?? 40}%`, opacity: 1 - (settings.homeBgDim ?? 0.55) }} />
      )}
      {settings.homeBg === "logo" && (
        // The logo scene, once behind each page: it slides along with them.
        <div className={`home-logo ${level ? "down" : ""}`} style={{ "--dim": settings.homeLogoDim ?? 0.35 } as React.CSSProperties} aria-hidden>
          <LiveScene shown={!level} live={settings.homeLive !== false} paused={covered} />
          <LiveScene shown={!!level} live={settings.homeLive !== false} paused={covered} />
        </div>
      )}
      {simple && <div className="home-calm" aria-hidden />}
      <div className="home-battery"><PadBatteryIcon /></div>
      <LayoutButton hidden={!!level} onClick={() => onLayout(curFolder)} />
      <div className="home-head" dir="ltr">
        <img className="brand-mark" src={logoMark} alt="" draggable={false} />
        <span className="home-brand-block">
          <span className="home-brand">ARCADE N&H</span>
          <span className="app-credits" data-no-tr>by Nooh24 · KIRA</span>
          <span className="home-tabs">
            <LevelTabs levels={["المنصات", "الإعدادات والثيمات"]} level={level} onPick={goLevel} />
            {profile && (
              <button className="home-profile" tabIndex={-1} onClick={onProfiles}>
                <Avatar profile={profile} small />
                <span dir="auto">{profile.name}</span>
              </button>
            )}
          </span>
        </span>
      </div>
      <div className={`level-page top ${level ? "away" : ""}`}>
      <div className={`home-stage ${arcade ? "arcade" : simple ? "simple" : ""}`} ref={stage} style={{ "--tile-w": `${size.w}px`, "--tile-h": `${size.h}px` } as React.CSSProperties}>
        {arcade ? tiles.map((t, n) => (
          <div key={t.key ?? "all"} className="cab-spot"
            ref={(el) => {
              if (el) { nodes.current.set(n, el); put(el, n - pos.current, size); } else nodes.current.delete(n);
            }}
            onClick={() => (n === idx ? open(t) : go(n))}>
            {/* Only the machines near the middle can be seen. */}
            {Math.abs(n - idx) <= 5 && (
              <Cabinet h={size.h} label={t.resume ? "▶ تابع اللعب" : t.key === null && t.label === "ALL" ? "كل الألعاب" : t.label} colors={t.colors} covers={t.covers} image={t.image}
                emblem={t.emblem ? <img className="tile-emblem custom" src={t.emblem} alt="" draggable={false} /> : <FolderEmblem platform={t.resume ? platformGroup(t.resume) : t.key} />}
                on={n === idx} playing={!covered && !level} start={t.resume ? "اضغط للتشغيل" : t.add ? "اضغط للإضافة" : "اضغط للدخول"} />
            )}
          </div>
        )) : simple ? tiles.map((t, n) => (
          <div key={t.key ?? "all"} className={`icon-tile ${n === idx ? "on" : ""} ${t.add ? "add" : ""}`} style={{ "--c1": t.colors[0], "--c2": t.colors[1] } as React.CSSProperties}
            ref={(el) => {
              if (el) { nodes.current.set(n, el); put(el, n - pos.current, size); } else nodes.current.delete(n);
            }}
            onClick={() => (n === idx ? open(t) : go(n))}>
            {t.resume ? <>{(t.covers[0] || t.art) && <div className="tile-art" style={{ backgroundImage: `url("${t.covers[0] || t.art}")` }} />}<span className="icon-play" aria-hidden>▶</span></>
              : t.image ? <div className="tile-art" style={{ backgroundImage: `url("${t.image}")` }} />
              : t.emblem ? <img className="tile-emblem custom" src={t.emblem} alt="" draggable={false} /> : <FolderEmblem platform={t.key} />}
          </div>
        )) : tiles.map((t, n) => (
          <div key={t.key ?? "all"} className={`home-tile ${n === idx ? "focused" : ""} ${t.resume ? "resume" : ""} ${t.key === null ? "all" : ""} ${t.add ? "add" : ""}`}
            style={{ "--c1": t.colors[0], "--c2": t.colors[1] } as React.CSSProperties}
            ref={(el) => {
              if (el) { nodes.current.set(n, el); put(el, n - pos.current, size); } else nodes.current.delete(n);
            }}
            onClick={() => (n === idx ? open(t) : go(n))}>
            <TileFace t={t} />
          </div>
        ))}
      </div>
      {cur && (
        <div className="home-info" key={cur.key ?? "all"}>
          <h1 dir="auto">{cur.name}</h1>
          <p>{cur.resume ? `تابع اللعب · ${formatPlaytime(cur.resume.playtime)}` : cur.add ? "سمّه واختر ألعابه، ويطلع هنا مع المنصات" : gamesCount(cur.count)}</p>
        </div>
      )}
      {simple && cur && !cur.resume && (
        // The folder's last games, small, under its name.
        <div className="home-strip" key={`s${cur.key ?? "all"}`} style={{ "--tile-h": `${size.h}px` } as React.CSSProperties} aria-hidden>
          {cur.covers.slice(0, 7).map((c) => <img key={c} src={c} alt="" draggable={false} />)}
        </div>
      )}
      <LevelPeek label="الإعدادات والثيمات" onClick={() => goLevel(1)} />
      </div>
      <div className={`level-page lower ${level ? "here" : ""}`} aria-hidden={!level}>
        <HomeMore settings={settings} active={level === 1} onUp={() => goLevel(0)}
          onOpenSettings={(t) => onSettings(t)} onApply={onApplySettings} profile={profile} onProfiles={onProfiles}
          onFeedback={onFeedback} onQuit={onQuit} onNewTheme={onNewTheme} />
      </div>
      <footer className="bottombar home-hints">
        <div className="hints">
          {(level ? ([
            ["a", "اختيار", "a"],
            ["dpad", "تنقّل", null],
            ["b", "رجوع للأعلى", "b"],
            ["start", "القائمة", "start"],
          ] as const) : ([
            ["a", cur?.resume ? "تشغيل" : cur?.add ? "إضافة" : "دخول", "a"],
            ["dpad", "تصفح", null],
            ["y", "الملف الشخصي", "y"],
            ["select", "إحصائيات", "select"],
            ["r3", "وش ألعب؟", "r3"],
            ["x", "الإعدادات", "x"],
            ["l3", "تخصيص", "l3"],
            ["start", "القائمة", "start"],
          ] as const)).map(([b, label, act], k) => (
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
        {/* The game's cover; its background art only when it has no cover. */}
        {(t.covers[0] || t.art) && <div className="tile-art" style={{ backgroundImage: `url("${t.covers[0] || t.art}")` }} />}
        <div className="tile-shade" />
        <div className="tile-label small">▶ تابع اللعب</div>
      </div>
    );
  }
  // Every folder: a mosaic of its games (or the user's own picture) behind
  // an emblem of its kind of device (All games: the library), and its name.
  return (
    <div className="tile-face">
      {t.image ? <div className="tile-art" style={{ backgroundImage: `url("${t.image}")` }} /> : !t.add && (
        <div className="tile-mosaic">
          {Array.from({ length: 9 }, (_, k) => t.covers[k % Math.max(1, t.covers.length)]).map((c, k) =>
            c ? <img key={k} src={c} alt="" draggable={false} /> : <i key={k} />)}
        </div>
      )}
      <div className="tile-shade" />
      {!t.image && (t.emblem
        ? <img className="tile-emblem custom" src={t.emblem} alt="" draggable={false} />
        : <FolderEmblem platform={t.key} />)}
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

/** Place a machine in the row: the one in front faces you, the others stand
 *  further back, turned to it. Each has its own eye, as on the library shelf. */
function placeMachine(el: HTMLDivElement, d: number, { h }: Size) {
  const w = h * CABINET_RATIO;
  const ad = Math.abs(d), s = Math.sign(d), t = Math.min(ad, 1);
  const x = s * (t * w * 1.42 + Math.max(ad - 1, 0) * w * 1.12);
  const z = -t * h * 0.42 - Math.max(ad - 1, 0) * h * 0.12;
  el.style.transform = `translateX(${x.toFixed(1)}px) perspective(${(h * 2.6).toFixed(0)}px) translateZ(${z.toFixed(1)}px) rotateY(${(-s * t * 30).toFixed(2)}deg)`;
  el.style.zIndex = String(1000 - Math.round(ad * 10));
  el.style.visibility = Math.abs(x) > window.innerWidth * 0.5 + w ? "hidden" : "visible";
  // Fading or a filter would flatten the machine.
  el.style.opacity = ""; el.style.filter = "";
}

/** Simple look: one flat row of icons, the chosen one larger. */
function placeIcon(el: HTMLDivElement, d: number, { h }: Size) {
  const s = h * 0.3, ad = Math.abs(d), t = Math.min(ad, 1);
  const x = Math.sign(d) * (t * s * 1.42 + Math.max(ad - 1, 0) * s * 1.18);
  el.style.transform = `translateX(${x.toFixed(1)}px) scale(${(1.4 - 0.4 * t).toFixed(3)})`;
  el.style.zIndex = String(1000 - Math.round(ad * 10));
  el.style.visibility = Math.abs(x) > window.innerWidth * 0.5 + s ? "hidden" : "visible";
  el.style.opacity = ""; el.style.filter = "";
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
