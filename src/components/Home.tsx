// Home screen: the platforms seen "from outside", one tile per platform that
// has games, plus "all games". Choosing a tile plays that platform's boot
// animation and opens its shelf. The first tile is "Continue playing": the
// last game played, launched straight from here.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Game, Profile } from "../types";
import { fireAction, useActions } from "../input/input";
import { groupInfo, platformGroup, sortGroups } from "../lib/platforms";
import { gamesCount } from "../lib/library";
import { formatPlaytime } from "../lib/color";
import { fileUrl } from "../api";
import { ButtonGlyph } from "./ButtonGlyph";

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
}

interface Tile {
  key: string | null;
  label: string;
  name: string;
  count: number;
  colors: [string, string];
  covers: string[];
  resume?: Game;
}

export function Home({ games, lastGroup, onEnter, onMenu, onSettings, onLaunch, onProfiles, onStats, onRandom, profile }: Props) {
  const tiles = useMemo<Tile[]>(() => {
    const live = games.filter((g) => g.mergedInto === null && g.installed && !g.hidden);
    const by = new Map<string, Game[]>();
    for (const g of live) {
      const k = platformGroup(g);
      if (!by.has(k)) by.set(k, []);
      by.get(k)!.push(g);
    }
    const coversOf = (list: Game[]) =>
      [...list].sort((a, b) => b.lastPlayed - a.lastPlayed || b.playtime - a.playtime).filter((g) => g.coverThumb).slice(0, 3)
        .map((g) => fileUrl(g.coverThumb, g.updatedAt)!);
    const out: Tile[] = sortGroups([...by.keys()]).map((k) => {
      const info = groupInfo(k);
      const list = by.get(k)!;
      return { key: k, label: info.label, name: info.name, count: list.length, colors: info.colors, covers: coversOf(list) };
    });
    out.push({ key: null, label: "ALL", name: "كل الألعاب", count: live.length, colors: ["#5ab0ff", "#0b1a2e"], covers: coversOf(live) });
    // "Continue playing": the last game played, first in the row.
    const last = [...live].filter((g) => g.lastPlayed > 0).sort((a, b) => b.lastPlayed - a.lastPlayed)[0];
    if (last) {
      const info = groupInfo(platformGroup(last));
      const cover = fileUrl(last.coverFull ?? last.coverThumb, last.updatedAt);
      out.unshift({ key: "__resume", label: "", name: last.title, count: 0, colors: info.colors, covers: cover ? [cover] : [], resume: last });
    }
    return out;
  }, [games]);

  const [i, setI] = useState(() => (tiles[0]?.resume ? 0 : Math.max(0, tiles.findIndex((t) => t.key === lastGroup))));
  const idx = Math.min(i, tiles.length - 1);
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    row.current?.children[idx]?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [idx]);

  const open = (t: Tile) => (t.resume ? onLaunch(t.resume) : onEnter(t.key));

  useActions((a) => {
    switch (a) {
      case "left": return setI(Math.max(0, idx - 1));
      case "right": return setI(Math.min(tiles.length - 1, idx + 1));
      case "lb": return setI(0);
      case "rb": case "rt": return setI(tiles.length - 1);
      case "a": return tiles[idx] && open(tiles[idx]);
      case "y": return onProfiles();
      case "select": return onStats();
      case "lt": case "r3": return onRandom();
      case "start": return onMenu();
      case "x": return onSettings();
    }
  });

  const cur = tiles[idx];

  return (
    <div className="home">
      <div className="home-glow" style={{ background: `radial-gradient(ellipse at 50% 60%, ${cur?.colors[0]}55, transparent 65%)` }} />
      <div className="home-head" dir="ltr">
        <span className="home-brand">ZERORAF</span>
        {profile && (
          <button className="home-profile" tabIndex={-1} onClick={onProfiles}>
            <span className="avatar small" style={{ background: profile.color }}>{profile.name.trim().charAt(0)}</span>
            <span dir="auto">{profile.name}</span>
          </button>
        )}
      </div>
      <div className="home-row" ref={row} dir="ltr">
        {tiles.map((t, n) => (
          <button key={t.key ?? "all"} className={`home-tile ${n === idx ? "focused" : ""} ${t.resume ? "resume" : ""}`} tabIndex={-1}
            style={{ "--c1": t.colors[0], "--c2": t.colors[1] } as React.CSSProperties}
            onMouseEnter={() => setI(n)} onClick={() => open(t)}>
            <div className="home-covers">
              {t.covers.map((c, k) => <img key={k} src={c} alt="" draggable={false} style={{ "--k": k } as React.CSSProperties} />)}
            </div>
            <div className="home-tile-label">{t.resume ? "▶ تابع اللعب" : t.label}</div>
          </button>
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
