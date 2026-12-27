// "Game music": what plays while the game is selected on the shelf. Found
// automatically, or a track the user picks, a file of theirs, or nothing.

import { useEffect, useRef, useState } from "react";
import type { Game, GameSongs, Song } from "../types";
import { api } from "../api";
import { AUDIO_FILTER, pickFile } from "../lib/files";
import { forgetSongs, listen } from "../lib/gameSong";
import { Dialog } from "./Dialog";

interface Props {
  game: Game;
  onClose: () => void;
  toast: (msg: string, error?: boolean) => void;
}

const by = (s: Song) => [s.artist, s.album].filter(Boolean).join(" · ");

export function SongPicker({ game, onClose, toast }: Props) {
  const [now, setNow] = useState<GameSongs | null>(null);
  const [query, setQuery] = useState(() => `${game.title.replace(/\s*[([].*$/, "")} soundtrack`);
  const [options, setOptions] = useState<Song[] | null>(null);
  const [heard, setHeard] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const run = useRef(0);

  const quiet = () => { stop.current?.(); stop.current = null; setHeard(null); };
  const toggle = (s: Song, key: string) => {
    if (heard === key) { quiet(); return; }
    quiet();
    setHeard(key);
    stop.current = listen(s, () => setHeard((h) => (h === key ? null : h)));
  };

  const search = (q: string) => {
    const mine = ++run.current;
    setOptions(null);
    api.songOptions(q)
      .then((o) => { if (mine === run.current) setOptions(o); })
      .catch((e) => { if (mine === run.current) { setOptions([]); toast(`تعذّر البحث: ${e}`, true); } });
  };
  const current = () => api.gameSongs(game.id).then(setNow).catch(() => setNow({ mode: "auto", songs: [] }));
  useEffect(() => { current(); search(query); return () => { run.current++; stop.current?.(); }; }, [game.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (choice: { track?: number; path?: string; off?: boolean }) => {
    if (busy) return;
    setBusy(true);
    quiet();
    try {
      await api.setGameSong(game.id, choice);
      forgetSongs(game.id);
      await current();
      toast("تم تحديث موسيقى اللعبة");
    } catch (e) {
      toast(`تعذّر تحديث الموسيقى: ${e}`, true);
    } finally {
      setBusy(false);
    }
  };
  const pickOwn = async () => {
    const f = await pickFile([AUDIO_FILTER]);
    if (f) pick({ path: typeof f === "string" ? f : f.name });
  };

  const first = now?.songs[0];
  return (
    <Dialog title="موسيقى اللعبة" onClose={onClose} wide>
      <div className="song-now">
        {!now ? <div className="spinner small" /> : first ? (
          <>
            <button data-nav data-nav-row="n" className="btn" onClick={() => toggle(first, "now")}>{heard === "now" ? "⏹ إيقاف" : "▶ استماع"}</button>
            <div className="song-text" dir="auto" data-no-tr><b>{first.title}</b><span className="muted">{by(first)}</span></div>
          </>
        ) : <p className="muted">{now.mode === "off" ? "بدون موسيقى لهذه اللعبة." : now.mode === "file" ? "الملف اللي اخترته غير موجود. اختره من جديد." : "ما لقينا لها موسيقى رسمية تلقائياً. اختر من القائمة تحت، أو من ملفاتك."}</p>}
      </div>
      <div className="btn-row">
        <button data-nav data-nav-row="c" className={`chip ${now?.mode === "auto" ? "on" : ""}`} onClick={() => pick({})}>✨ اختيار تلقائي</button>
        <button data-nav data-nav-row="c" className={`chip ${now?.mode === "file" ? "on" : ""}`} onClick={pickOwn}>📁 ملف من جهازي</button>
        <button data-nav data-nav-row="c" className={`chip ${now?.mode === "off" ? "on" : ""}`} onClick={() => pick({ off: true })}>🔇 بدون موسيقى</button>
      </div>
      <div className="art-options song-options">
        <div className="art-options-head">
          <h3>اختر بنفسك</h3>
          <div className="inline">
            <input data-nav data-nav-row="q" aria-label="اسم اللعبة للبحث" dir="auto" value={query} onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); search(query); } }} />
            <button data-nav data-nav-row="q" className="btn" onClick={() => search(query)}>بحث</button>
          </div>
        </div>
        {!options ? <div className="spinner small" /> : options.length === 0 ? (
          <p className="muted">ما لقينا شي بهذا الاسم. جرّب الاسم الإنجليزي، أو جزءاً منه.</p>
        ) : options.map((s, i) => (
          <div key={s.id} className={`song-row ${now?.mode === "song" && first?.id === s.id ? "on" : ""}`}>
            <button data-nav data-nav-row={`s${i}`} className="btn" aria-label={`استماع ${s.title}`} onClick={() => toggle(s, `s${s.id}`)}>{heard === `s${s.id}` ? "⏹" : "▶"}</button>
            <div className="song-text" dir="auto" data-no-tr><b>{s.title}</b><span className="muted">{by(s)}</span></div>
            <button data-nav data-nav-row={`s${i}`} className="btn" disabled={busy} onClick={() => pick({ track: s.id })}>اختيار</button>
          </div>
        ))}
      </div>
      <p className="muted">مقاطع قصيرة (30 ثانية) من Deezer، تشتغل من الإنترنت وما تنحفظ عندك.</p>
    </Dialog>
  );
}
