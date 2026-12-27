// "My console": the colour and the stickers of the machine a game goes into
// when it starts, for every console or for one. Saved when the page is left.

import { useMemo, useRef, useState } from "react";
import type { DeviceLook, Game, Settings, Sticker } from "../types";
import { api } from "../api";
import { boxPlatform } from "../lib/boxes";
import { deviceOf } from "../lib/devices";
import { LOGO_FILTER, pickFile } from "../lib/files";
import { PLATFORMS, platformInfo } from "../lib/platforms";
import { play } from "../lib/sound";
import { lookFor, STICKERS, StickerArt } from "../lib/stickers";
import { IGNORED, useActions } from "../input/input";
import { ButtonGlyph } from "./ButtonGlyph";
import { Dialog, Field } from "./Dialog";
import { Machine, painted } from "./Machine";
import { Swatches } from "./Swatches";

const TILT = 30, VIEW = { w: 620, h: 300 }, MOST = 12;
// Where a new sticker goes: the corners of the top, then of the front.
const SPOTS = [[18, 40], [82, 40], [8, 150], [87, 140], [32, 72], [68, 72]];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function DevicePanel({ settings, games, onApply, onClose, toast }: {
  settings: Settings; games: Game[]; onApply: (s: Settings) => void; onClose: () => void; toast: (m: string, e?: boolean) => void;
}) {
  const [looks, setLooks] = useState<Record<string, DeviceLook>>(settings.deviceLooks ?? {});
  const [key, setKey] = useState("all");
  const [sel, setSel] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  // The consoles of the library, the most used first.
  const consoles = useMemo(() => {
    const n = new Map<string, number>();
    for (const g of games) if (g.installed && g.mergedInto === null) { const p = boxPlatform(g); if (PLATFORMS[p]) n.set(p, (n.get(p) ?? 0) + 1); }
    return [...n].sort((a, b) => b[1] - a[1]).map(([p]) => p);
  }, [games]);
  const shownAs = key === "all" ? consoles[0] ?? "ps2" : key;
  const look = looks[key] ?? {};
  const mine = look.stickers ?? [];
  const cur = mine.find((t) => t.id === sel);
  const set = (p: Partial<DeviceLook>) => setLooks((l) => ({ ...l, [key]: { ...l[key], ...p } }));
  const patch = (id: string, f: (t: Sticker) => Partial<Sticker>) =>
    setLooks((l) => ({ ...l, [key]: { ...l[key], stickers: (l[key]?.stickers ?? []).map((t) => (t.id === id ? { ...t, ...f(t) } : t)) } }));
  const shift = (id: string, dx: number, dy: number) => patch(id, (t) => ({ x: clamp(t.x + dx, 2, 98), y: clamp(t.y + dy, 4, 196) }));

  const leave = () => {
    if (JSON.stringify(looks) !== JSON.stringify(settings.deviceLooks ?? {})) onApply({ ...settings, deviceLooks: looks });
    onClose();
  };
  const full = () => { if (mine.length < MOST) return false; toast("وصلت لأكثر عدد من الملصقات. احذف واحداً أولاً.", true); return true; };
  const add = (s: string, file?: string, id = Date.now().toString(36)) => {
    const [x, y] = SPOTS[mine.length % SPOTS.length];
    set({ stickers: [...mine, { id, s, x, y, r: mine.length % 2 ? 10 : -10, k: y < 100 ? 0.2 : 0.13, file }] });
    setSel(id); setMoving(true);
  };
  const addOwn = async () => {
    if (full()) return;
    const r = await pickFile([LOGO_FILTER]);
    const path = typeof r === "string" ? r : r ? URL.createObjectURL(r) : null;
    if (!path) return;
    const id = Date.now().toString(36);
    try { add("own", (await api.saveMedia(`sticker-${id}`, path)) ?? undefined, id); } catch (e) { toast(String(e), true); }
  };
  const remove = (t: Sticker) => {
    if (t.file) api.saveMedia(`sticker-${t.id}`, null).catch(() => {});
    set({ stickers: mine.filter((x) => x.id !== t.id) });
    setSel(null); setMoving(false);
  };

  // Moving a sticker takes the whole controller.
  useActions((a) => {
    if (!cur) return setMoving(false);
    switch (a) {
      case "left": return shift(cur.id, -2, 0);
      case "right": return shift(cur.id, 2, 0);
      case "up": return shift(cur.id, 0, -6);
      case "down": return shift(cur.id, 0, 6);
      case "lb": return patch(cur.id, (t) => ({ r: t.r - 10 }));
      case "rb": return patch(cur.id, (t) => ({ r: t.r + 10 }));
      case "lt": return patch(cur.id, (t) => ({ k: clamp(t.k - 0.015, 0.05, 0.4) }));
      case "rt": return patch(cur.id, (t) => ({ k: clamp(t.k + 0.015, 0.05, 0.4) }));
      case "x": play("back"); return remove(cur);
      case "a": case "b": case "start": play("select"); return setMoving(false);
      default: return IGNORED;
    }
  }, moving);

  // ---- the machine ----
  const all = lookFor(looks, shownAs);
  const base = deviceOf(shownAs), dev = painted(base, all.color);
  const rad = (TILT * Math.PI) / 180;
  const U = Math.min((VIEW.w * 0.82) / dev.w, (VIEW.h * 0.8) / (dev.h * Math.cos(rad) + dev.d * Math.sin(rad)));
  const W = dev.w * U, H = dev.h * U, D = dev.d * U;
  const cart = dev.entry === "top" ? W * 0.46 : Math.min(W * 0.3, U * 0.17);
  const drag = useRef<{ id: string; x: number; y: number } | null>(null);
  const zoom = (e: React.PointerEvent) => e.currentTarget.getBoundingClientRect().width / (e.currentTarget as HTMLElement).offsetWidth || 1;

  return (
    <Dialog title="جهازي" wide className="device-panel" onClose={leave}>
      <div className="dev-view" style={{ height: VIEW.h }}
        onPointerDown={(e) => {
          const id = (e.target as HTMLElement).closest<HTMLElement>("[data-stk]")?.dataset.stk;
          if (!id || !mine.some((t) => t.id === id)) return;
          setSel(id); drag.current = { id, x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current; if (!d) return;
          const z = zoom(e), t = mine.find((x) => x.id === d.id);
          const tall = (t?.y ?? 0) < 100 ? D * Math.sin(rad) : H * Math.cos(rad);
          shift(d.id, ((e.clientX - d.x) / z / W) * 100, ((e.clientY - d.y) / z / tall) * 100);
          drag.current = { ...d, x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <div className="ld-world" style={{ left: "50%", top: "50%", transform: `rotateX(${-TILT}deg)` }}>
          <Machine dev={dev} W={W} H={H} D={D} slotY={dev.look === "tower" ? -H * 0.28 : dev.entry === "tray" ? -H * 0.12 : 0}
            disc={Math.min(W * 0.74, D * 0.8)} cart={cart} art={null} stickers={all.stickers} selected={sel} />
        </div>
        {moving && cur && (
          <div className="dev-hints over">
            <span><ButtonGlyph b="dpad" /> تحريك</span>
            <span><ButtonGlyph b="lb" /><ButtonGlyph b="rb" /> تدوير</span>
            <span><ButtonGlyph b="lt" /><ButtonGlyph b="rt" /> الحجم</span>
            <span><ButtonGlyph b="x" /> حذف</span>
            <span><ButtonGlyph b="a" /> تم</span>
          </div>
        )}
      </div>
      <div className="dev-hints">اختر ملصقاً ليلتصق على الجهاز، وحرّكه باليد أو اسحبه بالماوس.</div>
      <Field label="لأي جهاز؟">
        <select data-nav data-autofocus value={key} onChange={(e) => { setKey(e.target.value); setSel(null); setMoving(false); }}>
          <option value="all">كل الأجهزة</option>
          {consoles.map((p) => <option key={p} value={p}>{platformInfo(p).label}</option>)}
        </select>
      </Field>
      <Field label="اللون">
        {/* One console may keep its own colour while all the others are painted. */}
        <Swatches row="dc" value={look.color || undefined} onChange={(c) => set({ color: c ?? (key !== "all" && looks.all?.color ? "" : undefined) })} />
      </Field>
      <Field label="الملصقات">
        <div className="stk-pick">
          {STICKERS.map((s) => <button key={s} data-nav data-nav-row="sa" aria-label={s} onClick={() => !full() && add(s)}><StickerArt s={s} /></button>)}
          <button data-nav data-nav-row="sa" className="chip" onClick={addOwn}>📂 صورة من عندك</button>
        </div>
      </Field>
      {mine.length > 0 && (
        <Field label="على الجهاز">
          <div className="stk-pick">
            {mine.map((t) => (
              <button key={t.id} data-nav data-nav-row="sm" aria-label="تحريك" className={sel === t.id ? "on" : ""} onClick={() => { setSel(t.id); setMoving(true); }}><StickerArt s={t.s} file={t.file} /></button>
            ))}
          </div>
        </Field>
      )}
      {cur && (
        <div className="btn-row">
          <button data-nav data-nav-row="st" className="btn" onClick={() => patch(cur.id, (t) => ({ r: t.r - 10 }))}>↺ تدوير</button>
          <button data-nav data-nav-row="st" className="btn" onClick={() => patch(cur.id, (t) => ({ r: t.r + 10 }))}>↻ تدوير</button>
          <button data-nav data-nav-row="st" className="btn" onClick={() => patch(cur.id, (t) => ({ k: clamp(t.k + 0.02, 0.05, 0.4) }))}>＋ أكبر</button>
          <button data-nav data-nav-row="st" className="btn" onClick={() => patch(cur.id, (t) => ({ k: clamp(t.k - 0.02, 0.05, 0.4) }))}>－ أصغر</button>
          <button data-nav data-nav-row="st" className="btn danger" onClick={() => remove(cur)}>🗑 حذف الملصق</button>
        </div>
      )}
    </Dialog>
  );
}
