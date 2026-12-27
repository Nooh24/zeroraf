// "Not games?": programs found among the games, to hide in one go.
// "Translated games": tick the ones that are in Arabic.

import { useMemo, useState } from "react";
import type { Game } from "../types";
import { api, fileUrl } from "../api";
import { gamesCount, normalize, sortTitle } from "../lib/library";
import { platformInfo } from "../lib/platforms";
import { arabicChoice, isArabic, keepPrograms, programs } from "../lib/tidy";
import { Dialog, SaveButton } from "./Dialog";

interface Props {
  games: Game[];
  onSaved: (g: Game) => void;
  onClose: () => void;
  toast: (msg: string, error?: boolean) => void;
}
const MOST = 150;

function Row({ game, checked, onChange, first }: { game: Game; checked: boolean; onChange: (v: boolean) => void; first?: boolean }) {
  const src = fileUrl(game.coverThumb, game.updatedAt);
  return (
    <label className="toggle-row">
      {src ? <img src={src} alt="" loading="lazy" draggable={false} /> : <i />}
      <span data-no-tr dir="auto">{game.title}</span><small data-no-tr>{platformInfo(game.platform).label}</small>
      <input type="checkbox" className="toggle" data-nav data-autofocus={first || undefined} checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** Save each changed game; the first failure is told and stops the rest. */
async function saveAll(list: Game[], onSaved: (g: Game) => void) {
  for (const g of list) onSaved(await api.updateGame(g));
}

export function ProgramsPanel({ games, onSaved, onClose, toast }: Props) {
  const [found] = useState(() => programs(games));
  const [hide, setHide] = useState(() => new Set(found.map((g) => g.id)));
  const [busy, setBusy] = useState(false);
  const flip = (id: number, on: boolean) => setHide((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const apply = async () => {
    setBusy(true);
    try {
      await saveAll(games.filter((g) => hide.has(g.id)).map((g) => ({ ...g, hidden: true })), onSaved);
      keepPrograms(found.filter((g) => !hide.has(g.id)).map((g) => g.id));
      toast("تم الحفظ");
      onClose();
    } catch (e) { setBusy(false); toast(`تعذّر الحفظ: ${e}`, true); }
  };
  return (
    <Dialog title="برامج مو ألعاب" onClose={onClose} footer={found.length > 0 && <SaveButton label="إخفاء المحدد" onClick={apply} disabled={busy} />}>
      {found.length ? <>
        <p className="muted">هذي تبدو برامج، مو ألعاب. المحدد ينخفي من الرف، والباقي يبقى وما نسألك عنه مرة ثانية. ما ينحذف شي من جهازك.</p>
        <div className="coll-games">{found.map((g, i) => <Row key={g.id} game={g} first={i === 0} checked={hide.has(g.id)} onChange={(v) => flip(g.id, v)} />)}</div>
      </> : <p className="muted">ما لقينا برامج بين ألعابك. الرف مرتب.</p>}
      <p className="muted">ترجّع أي شي مخفي من القائمة ← «إظهار الألعاب المخفية»، ثم إعدادات اللعبة.</p>
    </Dialog>
  );
}

export function ArabicPanel({ games, onSaved, onClose, toast }: Props) {
  const live = useMemo(() => games.filter((g) => g.installed && !g.hidden && g.mergedInto === null), [games]);
  const [was] = useState(() => new Set(live.filter(isArabic).map((g) => g.id)));
  const [on, setOn] = useState(was);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const flip = (id: number, v: boolean) => setOn((s) => { const n = new Set(s); if (v) n.add(id); else n.delete(id); return n; });
  const rows = useMemo(() => {
    const words = normalize(query).split(" ").filter(Boolean);
    return live.filter((g) => { const h = normalize(g.title); return words.every((w) => h.includes(w)); })
      .sort((a, b) => Number(was.has(b.id)) - Number(was.has(a.id)) || sortTitle(a.title).localeCompare(sortTitle(b.title)));
  }, [live, query, was]);
  const apply = async () => {
    setBusy(true);
    try {
      await saveAll(live.filter((g) => on.has(g.id) !== isArabic(g)).map((g) => ({ ...g, arabic: arabicChoice(g, on.has(g.id)) })), onSaved);
      toast("تم الحفظ");
      onClose();
    } catch (e) { setBusy(false); toast(`تعذّر الحفظ: ${e}`, true); }
  };
  return (
    <Dialog title="الألعاب المعرّبة" onClose={onClose} footer={<SaveButton onClick={apply} disabled={busy} />}>
      <p className="muted">حدد ألعابك المعرّبة، وتطلع عليها علامة «معرّبة». اللي اسمها أو ملفها ينتهي بـ AR نحددها لك.</p>
      <h3>{gamesCount(on.size)}</h3>
      <input data-nav value={query} placeholder="ابحث عن لعبة…" aria-label="ابحث عن لعبة" onChange={(e) => setQuery(e.target.value)} />
      <div className="coll-games">
        {rows.slice(0, MOST).map((g, i) => <Row key={g.id} game={g} first={i === 0} checked={on.has(g.id)} onChange={(v) => flip(g.id, v)} />)}
        {rows.length > MOST && <p className="muted">اكتب اسم اللعبة في البحث لترى الباقي.</p>}
      </div>
    </Dialog>
  );
}
