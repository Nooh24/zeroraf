// "Change booklet": the scanned manuals found for the game, to pick one from;
// or the booklet the app puts together; or back to the automatic choice.

import { useEffect, useRef, useState } from "react";
import type { ArtOption, BookletData, Game } from "../types";
import { api } from "../api";
import { Dialog } from "./Dialog";
import { BookletFront, bookletSize, keepBooklet, useBooklet } from "./Booklet";

interface Props {
  game: Game;
  onClose: () => void;
  toast: (msg: string, error?: boolean) => void;
}

export function BookletPicker({ game, onClose, toast }: Props) {
  const found = useBooklet(game);
  const [picked, setPicked] = useState<BookletData | null>(null);
  const now = picked ?? found;
  const [query, setQuery] = useState(game.title);
  const [options, setOptions] = useState<ArtOption[] | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useRef(0);

  const search = (q?: string) => {
    const mine = ++run.current;
    setOptions(null);
    api.bookletOptions(game.id, q && q.trim() !== game.title ? q.trim() : undefined)
      .then((o) => { if (mine === run.current) setOptions(o); })
      .catch((e) => { if (mine === run.current) { setOptions([]); toast(`تعذّر البحث: ${e}`, true); } });
  };
  useEffect(() => { search(); return () => { run.current++; }; }, [game.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (choice: string | null) => {
    if (busy) return;
    setBusy(true);
    try {
      const d = await api.setBooklet(game.id, choice);
      keepBooklet(game, d);
      setPicked(d);
      toast(choice || d.manual ? "تم تحديث الكتيّب" : "ما فيه كتيّب أصلي لهذه اللعبة، طلع كتيّب التطبيق");
    } catch (e) {
      toast(`تعذّر تحديث الكتيّب: ${e}`, true);
    } finally {
      setBusy(false);
    }
  };

  const size = bookletSize(now, 290, 420);
  return (
    <Dialog title="تغيير الكتيّب" onClose={onClose} wide>
      <div className="cover-picker">
        <div className="cover-preview">
          <div className="lid-book picker-book" style={{ width: size.w, height: size.h }}>
            <BookletFront game={game} data={now} /><i className="bk-fold" />
          </div>
          {now?.manual && <p className="muted picker-book-name" dir="auto" data-no-tr>{now.manual.title}</p>}
          {busy && <div className="spinner" />}
        </div>
        <div className="cover-actions">
          <div className="btn-row">
            <button data-nav data-nav-row="c" className="btn" onClick={() => pick(null)}>✨ اختيار تلقائي</button>
            <button data-nav data-nav-row="c" className="btn" onClick={() => pick("made")}>📝 كتيّب التطبيق</button>
          </div>
          <div className="art-options">
            <div className="art-options-head">
              <h3>الكتيّبات الموجودة</h3>
              <div className="inline">
                <input data-nav data-nav-row="q" aria-label="اسم اللعبة للبحث" value={query} onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); search(query); } }} />
                <button data-nav data-nav-row="q" className="btn" onClick={() => search(query)}>بحث</button>
              </div>
            </div>
            {!options ? <div className="spinner small" /> : options.length === 0 ? (
              <p className="muted">ما لقينا كتيّباً بهذا الاسم. جرّب الاسم الإنجليزي، أو جزءاً منه.</p>
            ) : (
              <div className="art-grid booklet">
                {options.map((o, i) => (
                  <button key={o.url} data-nav data-nav-row={`g${Math.floor(i / 5)}`} data-autofocus={i === 0 || undefined}
                    className={`art-item ${now?.manual?.id === o.url ? "on" : ""}`} onClick={() => pick(o.url)} title={o.source}>
                    <img src={o.thumb} alt="" loading="lazy" onError={(e) => { (e.target as HTMLElement).style.visibility = "hidden"; }} />
                    <span className="art-source" dir="auto" data-no-tr>{o.source}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <p className="muted">الصور من Internet Archive.</p>
        </div>
      </div>
    </Dialog>
  );
}
