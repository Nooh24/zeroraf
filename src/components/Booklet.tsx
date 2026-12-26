// The booklet in the lid of the box: the game's real manual, scanned page by
// page (Internet Archive), or one put together from what is known of the game.
// It is held by the lid's clips; taken out, it is leafed through like paper.

import { useEffect, useMemo, useRef, useState } from "react";
import type { BookletData, Game } from "../types";
import { api, fileUrl } from "../api";
import { formatDate, formatPlaytime, fallbackColors } from "../lib/color";
import { boxPlatform } from "../lib/boxes";
import { caseBand, platformInfo } from "../lib/platforms";
import { IGNORED, fireAction, useActions } from "../input/input";
import { ButtonGlyph } from "./ButtonGlyph";
import { play } from "../lib/sound";

const cache = new Map<string, BookletData>();
const EMPTY: BookletData = { manual: null, about: null, shots: [] };

const keyOf = (g: Game) => `${g.id}|${g.title}|${boxPlatform(g)}`;
/** The user chose another one: shown from now on. */
export function keepBooklet(game: Game, d: BookletData) { cache.set(keyOf(game), d); }
/** Tells two scans apart that are kept under the same file name. */
const stamp = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Looked up once per game, when its box is on screen. */
export function useBooklet(game: Game): BookletData | null {
  const key = keyOf(game);
  const [data, setData] = useState<BookletData | null>(() => cache.get(key) ?? null);
  useEffect(() => {
    const hit = cache.get(key);
    setData(hit ?? null);
    if (hit) return;
    let alive = true;
    api.boxBooklet(game.id).then((d) => { cache.set(key, d); if (alive) setData(d); }).catch(() => { if (alive) setData(EMPTY); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return data;
}

const scan = (d: BookletData | null, n: number, w = 800) => (d?.manual ? `${d.manual.base}/n${n}_w${w}.jpg` : null);
const coverOf = (g: Game) => fileUrl(g.coverFull ?? g.coverThumb, g.updatedAt);

/** The booklet's front, as it lies in the lid. */
export function BookletFront({ game, data }: { game: Game; data: BookletData | null }) {
  const [a, b] = game.colors.length >= 2 ? game.colors : fallbackColors(game.title);
  if (data?.manual?.cover) return <div className="bk-img" style={{ backgroundImage: `url("${fileUrl(data.manual.cover, stamp(data.manual.id))}")` }} />;
  const art = coverOf(game);
  return (
    <div className="bk-made" style={{ background: `linear-gradient(165deg, ${a}, ${b})` }}>
      {art && <div className="bk-made-art" style={{ backgroundImage: `url("${art}")` }} />}
      <div className="bk-made-foot"><b dir="auto" data-no-tr>{game.title}</b><span>كتيّب اللعبة</span></div>
    </div>
  );
}

/** Size of the booklet lying in a lid of W x H: its own shape, inside the clips. */
export function bookletSize(data: BookletData | null, W: number, H: number): { w: number; h: number } {
  const ratio = data?.manual?.coverShape || (W * 0.84) / (H * 0.9);
  const h = Math.min(H * 0.93, (W * 0.88) / ratio);
  return { w: h * ratio, h };
}

export function BookletInLid({ game, data, W, H, gone }: { game: Game; data: BookletData | null; W: number; H: number; gone: boolean }) {
  const { w, h } = bookletSize(data, W, H);
  return (
    <div className={`lid-book ${gone ? "gone" : ""}`} style={{ width: w, height: h }}>
      <BookletFront game={game} data={data} />
      <i className="bk-fold" /><i className="bk-staple one" /><i className="bk-staple two" />
    </div>
  );
}

type Page = { src: string; half?: "l" | "r" } | { node: React.ReactNode; cover?: boolean };

/** Out of the box: a full-size booklet, two pages at a time. */
export function BookletReader({ game, data, onClose, onChange }: { game: Game; data: BookletData | null; onClose: () => void; onChange: () => void }) {
  const pages = useMemo<Page[]>(() => (data?.manual ? scanned(game, data) : written(game, data)), [data, game]);
  const leaves = Math.ceil(pages.length / 2);
  // `at`: how many leaves are turned. 0 = the closed front, `leaves` = the closed back.
  const [at, setAt] = useState(0);
  const go = (n: number) => {
    if (n < 0 || n > leaves || n === at) return;
    play("swish");
    setAt(n);
  };
  const [leaving, setLeaving] = useState(false);
  const close = () => { if (leaving) return; setLeaving(true); play("back"); window.setTimeout(onClose, 260); };
  useActions((a) => {
    switch (a) {
      case "right": case "a": case "rt": case "rb": return at < leaves ? go(at + 1) : IGNORED;
      case "left": case "lt": case "lb": return at > 0 ? go(at - 1) : IGNORED;
      case "y": return go(0);
      case "x": return onChange();
      case "b": case "r3": return close();
      case "guide": case "start": return false;
      default: return IGNORED;
    }
  });
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const ratio = data?.manual?.shape || 0.66;
  const h = Math.min(view.h * 0.72, (view.w * 0.44) / ratio), w = h * ratio;
  const wheel = useRef(0);
  const shown = at === 0 ? "الوجه الأمامي" : at === leaves ? "الوجه الخلفي" : null;
  return (
    <div className={`reader ${leaving ? "leaving" : ""}`} onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => { e.stopPropagation(); if (performance.now() - wheel.current < 350) return; wheel.current = performance.now(); go(at + Math.sign(e.deltaY)); }}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="book" style={{ width: w * 2, height: h, transform: `translateX(${at === 0 ? -w / 2 : at === leaves ? w / 2 : 0}px)` }}>
        {Array.from({ length: leaves }, (_, k) => {
          // Only the leaves around the open place are drawn.
          if (k < at - 2 || k > at + 1) return null;
          const turned = k < at;
          return (
            <div key={k} className="leaf" style={{ width: w, height: h, zIndex: turned ? k + 1 : leaves - k + 1, transform: `rotateY(${turned ? -180 : 0}deg)`, "--pw": `${w}px` } as React.CSSProperties}
              onClick={() => go(turned ? at - 1 : at + 1)}>
              <PageFace page={pages[2 * k]} side="front" />
              <PageFace page={pages[2 * k + 1]} side="back" />
            </div>
          );
        })}
      </div>
      {/* The next pages are fetched ahead. */}
      {[2 * at + 2, 2 * at + 3, 2 * at + 4].map((n) => { const p = pages[n]; return p && "src" in p ? <img key={p.src + (p.half ?? "")} src={p.src} alt="" hidden /> : null; })}
      <div className="reader-foot">
        <span>{shown ?? <bdi dir="ltr">{at * 2} – {Math.min(at * 2 + 1, pages.length)} / {pages.length}</bdi>}</span>
        <small data-no-tr dir="auto">{data?.manual ? `${data.manual.title} · Internet Archive` : data?.about ? "LaunchBox Games Database" : ""}</small>
      </div>
      <footer className="bottombar viewer-hints">
        <div className="hints">
          {([["a", "الصفحة التالية", "right"], ["dpad", "تقليب", null], ["y", "الأمام", "y"], ["x", "تغيير الكتيّب", "x"], ["b", "رجّعه للعلبة", "b"]] as const).map(([b, label, act]) => (
            <button key={b} className="hint" tabIndex={-1} onClick={(e) => { e.stopPropagation(); if (act) fireAction(act); }}><ButtonGlyph b={b} /><span>{label}</span></button>
          ))}
        </div>
      </footer>
    </div>
  );
}

function PageFace({ page, side }: { page?: Page; side: "front" | "back" }) {
  return (
    <div className={`page ${side} ${page && "cover" in page && page.cover ? "stiff" : ""}`}>
      {page && ("src" in page
        ? <><div className="spinner small" /><div className={`bk-img scan ${page.half ?? ""}`} style={{ backgroundImage: `url("${page.src}")` }} /></>
        : page.node)}
      <i className="page-shade" />
    </div>
  );
}

function scanned(game: Game, d: BookletData): Page[] {
  const m = d.manual!;
  const out: Page[] = [{ node: <BookletFront game={game} data={d} />, cover: true }];
  for (let i = 1; i < m.pages; i++) {
    if (m.spreads) out.push({ src: scan(d, i)!, half: "l" }, { src: scan(d, i)!, half: "r" });
    else out.push({ src: scan(d, i)! });
  }
  if (m.coverSpread) {
    // The back cover lies on the outside of the last leaf.
    if (out.length % 2 === 0) out.push({ node: <div className="paper" /> });
    out.push({ src: scan(d, 0)!, half: "l" });
  }
  return out;
}

/** No scan of this manual: a booklet from the game's own facts, story and screenshots. */
function written(game: Game, d: BookletData | null): Page[] {
  const about = d?.about;
  const sys = platformInfo(boxPlatform(game)).label;
  const facts: [string, string][] = ([
    ["المنصة", caseBand(game).label === sys ? sys : `${caseBand(game).label} · ${sys}`],
    ["المطوّر", about?.developer ?? ""],
    ["الناشر", about?.publisher ?? ""],
    ["تاريخ الإصدار", (about?.released ?? "").slice(0, 10)],
    ["النوع", (about?.genres ?? []).join(" · ")],
    ["عدد اللاعبين", about?.players ?? ""],
    ["التصنيف العمري", about?.rating ?? ""],
    ["المنطقة", game.region], ["الرقم التسلسلي", game.serial],
  ] as [string, string][]).filter(([, v]) => v);
  const shots = d?.shots.length ? d.shots : ([fileUrl(game.background, game.updatedAt)].filter(Boolean) as string[]);
  const out: Page[] = [{ node: <BookletFront game={game} data={null} />, cover: true }];
  const paper = (key: string, title: string, body: React.ReactNode) => out.push({ node: <div className="paper" key={key}><h3>{title}</h3>{body}</div> });
  paper("facts", "عن اللعبة", <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd dir="auto">{v}</dd></div>)}</dl>);
  for (const [i, part] of split(about?.overview ?? "", 620).slice(0, 4).entries()) paper(`story${i}`, "القصة واللعب", <p dir="auto" data-no-tr>{part}</p>);
  for (let i = 0; i < shots.length; i += 2) paper(`shots${i}`, "صور من اللعبة", <div className="paper-shots">{shots.slice(i, i + 2).map((s) => <img key={s} src={s} alt="" loading="lazy" onError={(e) => { (e.target as HTMLElement).style.display = "none"; }} />)}</div>);
  paper("mine", "سجلّك", <dl>
    <div><dt>وقت اللعب</dt><dd>{formatPlaytime(game.playtime)}</dd></div>
    <div><dt>آخر مرة</dt><dd>{game.lastPlayed ? formatDate(game.lastPlayed) : "لم تُلعب بعد"}</dd></div>
    {!!game.rating && <div><dt>تقييمك</dt><dd>{"★".repeat(game.rating)}</dd></div>}
  </dl>);
  if (out.length % 2 === 0) paper("notes", "ملاحظات", <div className="paper-lines">{Array.from({ length: 12 }, (_, i) => <i key={i} />)}</div>);
  const [a, b] = game.colors.length >= 2 ? game.colors : fallbackColors(game.title);
  out.push({ node: <div className="bk-back" style={{ background: `linear-gradient(200deg, ${a}, ${b})` }}><span>ARCADE N&H</span></div>, cover: true });
  return out;
}

/** Long text into pages, at the ends of sentences. */
function split(text: string, size: number): string[] {
  const out: string[] = [];
  let page = "";
  for (const s of text.split(/(?<=[.!?])\s+/)) {
    if (page && page.length + s.length > size) { out.push(page); page = ""; }
    page += (page ? " " : "") + s;
  }
  if (page.trim()) out.push(page);
  return out;
}
