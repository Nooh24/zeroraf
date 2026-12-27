// "My collections": folders the user makes, each with a name, a colour, a
// badge and the games ticked for it. Saved when the page is left.

import { useMemo, useState } from "react";
import type { Collection, Game, Settings } from "../types";
import { fileUrl } from "../api";
import { tr } from "../lib/i18n";
import { gamesCount, normalize, sortTitle } from "../lib/library";
import { platformInfo } from "../lib/platforms";
import { STICKERS, StickerArt } from "../lib/stickers";
import { Dialog, Field, SaveButton } from "./Dialog";
import { Swatches } from "./Swatches";

const IDEAS = ["ألعاب مع الأصحاب", "ألعاب قصيرة", "ألعاب العائلة"];
const MOST = 150; // rows drawn at once; the search finds the rest

/** `start` for the page of a folder that is only now being made. */
export const NEW = "new";
const blank = (n: number): Collection => ({ id: Date.now().toString(36), name: tr(`مجموعة ${n + 1}`), icon: STICKERS[n % STICKERS.length], games: [] });

export function CollectionsPanel({ settings, games, start, onApply, onClose }: {
  settings: Settings; games: Game[]; start: string | null; onApply: (s: Settings) => void; onClose: () => void;
}) {
  const [fresh] = useState(() => (start === NEW ? blank(settings.collections?.length ?? 0) : null));
  const [list, setList] = useState<Collection[]>(() => [...(settings.collections ?? []), ...(fresh ? [fresh] : [])]);
  const [openId, setOpenId] = useState<string | null>(fresh?.id ?? start);
  const [query, setQuery] = useState("");
  const [sure, setSure] = useState(false);
  const cur = list.find((c) => c.id === openId);
  const patch = (p: Partial<Collection>) => setList((l) => l.map((c) => (c.id === openId ? { ...c, ...p } : c)));

  const live = useMemo(() => games.filter((g) => g.mergedInto === null && g.installed && !g.hidden), [games]);
  // The games already in it come first, as it was when the page was opened.
  const first = useMemo(() => new Set(cur?.games ?? []), [openId]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => {
    const words = normalize(query).split(" ").filter(Boolean);
    return live.filter((g) => { const h = normalize(g.title); return words.every((w) => h.includes(w)); })
      .sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || sortTitle(a.title).localeCompare(sortTitle(b.title)));
  }, [live, query, first]);
  const count = (c: Collection) => live.filter((g) => c.games.includes(g.id)).length;

  const leave = (create = false) => {
    // Left as it was, a new folder is not made.
    if (fresh && !create && list.includes(fresh)) return onClose();
    if (JSON.stringify(list) !== JSON.stringify(settings.collections ?? [])) {
      // A removed collection takes its folder's look and place with it.
      const gone = (settings.collections ?? []).filter((c) => !list.some((x) => x.id === c.id)).map((c) => `my-${c.id}`);
      const folders = { ...(settings.folders ?? {}) };
      gone.forEach((k) => delete folders[k]);
      onApply({ ...settings, folders, folderOrder: (settings.folderOrder ?? []).filter((k) => !gone.includes(k)), collections: list.map((c) => ({ ...c, name: c.name.trim() || tr("مجموعة") })) });
    }
    onClose();
  };
  const show = (id: string | null) => { setOpenId(id); setQuery(""); setSure(false); };
  const back = () => (cur && !start ? show(null) : leave());
  const add = (name?: string) => {
    const c = blank(list.length);
    setList((l) => [...l, name ? { ...c, name } : c]);
    show(c.id);
  };

  if (!cur) return (
    <Dialog key="all" title="مجموعاتي" onClose={() => leave()}>
      <p className="muted">مجلدات تسويها بنفسك، وتطلع مع المنصات في الشاشة الرئيسية.</p>
      <div className="menu-list">
        {list.map((c) => (
          <button key={c.id} data-nav className="menu-btn coll-btn" onClick={() => show(c.id)}>
            <span className="coll-badge" style={{ background: c.color ?? "#3f6fb5" }}>{c.icon && <StickerArt s={c.icon} />}</span>
            <b data-no-tr dir="auto">{c.name}</b><span className="muted">{gamesCount(count(c))}</span>
          </button>
        ))}
        <button data-nav className="menu-btn" onClick={() => add()}>＋ مجموعة جديدة</button>
        {IDEAS.filter((n) => !list.some((c) => c.name === n || c.name === tr(n))).map((n) => (
          <button key={n} data-nav className="menu-btn" onClick={() => add(tr(n))}>{`＋ ${n}`}</button>
        ))}
      </div>
    </Dialog>
  );
  return (
    <Dialog key={cur.id} title={fresh ? "إضافة مجلد" : "المجموعة"} onClose={back}
      footer={fresh && <SaveButton label="إنشاء المجلد" onClick={() => leave(true)} />}>
      <Field label="الاسم"><input data-nav data-no-tr value={cur.name} maxLength={40} onChange={(e) => patch({ name: e.target.value })} /></Field>
      <Field label="اللون"><Swatches value={cur.color} row="cc" onChange={(color) => patch({ color })} /></Field>
      <Field label="الرمز">
        <div className="stk-pick">
          {STICKERS.map((s) => (
            <button key={s} data-nav data-nav-row="ci" aria-label={s} className={cur.icon === s ? "on" : ""} onClick={() => patch({ icon: cur.icon === s ? undefined : s })}><StickerArt s={s} /></button>
          ))}
        </div>
      </Field>
      <h3>{`الألعاب (${count(cur)})`}</h3>
      <input data-nav value={query} placeholder="ابحث عن لعبة…" aria-label="ابحث عن لعبة" onChange={(e) => setQuery(e.target.value)} />
      <div className="coll-games">
        {rows.slice(0, MOST).map((g, i) => {
          const src = fileUrl(g.coverThumb, g.updatedAt);
          return (
            <label key={g.id} className="toggle-row">
              {src ? <img src={src} alt="" loading="lazy" draggable={false} /> : <i />}
              <span data-no-tr dir="auto">{g.title}</span><small data-no-tr>{platformInfo(g.platform).label}</small>
              <input type="checkbox" className="toggle" data-nav data-autofocus={i === 0 && !fresh ? true : undefined} checked={cur.games.includes(g.id)}
                onChange={(e) => patch({ games: e.target.checked ? [...cur.games, g.id] : cur.games.filter((x) => x !== g.id) })} />
            </label>
          );
        })}
        {rows.length > MOST && <p className="muted">اكتب اسم اللعبة في البحث لترى الباقي.</p>}
      </div>
      {!fresh && <button data-nav className="btn danger" onClick={() => { if (!sure) return setSure(true); setList((l) => l.filter((c) => c.id !== cur.id)); show(null); if (start) setSure(false); }}>
        {sure ? "اضغط مرة ثانية للحذف" : "🗑 حذف المجموعة (الألعاب تبقى)"}
      </button>}
    </Dialog>
  );
}
