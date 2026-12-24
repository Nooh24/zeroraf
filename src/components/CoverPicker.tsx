// "Change cover" / "Change background" dialog.
// Online choices (Steam, libretro box scans, SteamGridDB with a key) load as
// soon as it opens; the user can still drop, pick, paste or type their own.

import { useEffect, useRef, useState } from "react";
import type { ArtKind, ArtOption, Game } from "../types";
import { api, blobToBase64, fileUrl } from "../api";
import { Dialog, Field } from "./Dialog";
import { BackCase, GameCase } from "./GameCase";
import { IMAGE_FILTER, listenDrop, pickFile } from "../lib/files";
import { caseBand } from "../lib/platforms";

interface Props {
  game: Game;
  kind: ArtKind;
  caseStyle: "physical" | "digital";
  showBand: boolean;
  onClose: () => void;
  onChanged: (g: Game) => void;
  toast: (msg: string, error?: boolean) => void;
}

import { BgPosition } from "./BgPosition";

export function CoverPicker({ game, kind, caseStyle, showBand, onClose, onChanged, toast }: Props) {
  const isCover = kind === "cover";
  const isBack = kind === "back";
  // Full cover: one scan with the back, spine and front side by side.
  const isWrap = kind === "wrap";
  // Background position: shown at once, saved shortly after the last change.
  const [pos, setPos] = useState({ x: game.bgX ?? 50, y: game.bgY ?? 30 });
  const posTimer = useRef(0);
  const movePos = (x: number, y: number) => {
    setPos({ x, y });
    onChanged({ ...game, bgX: x, bgY: y });
    clearTimeout(posTimer.current);
    posTimer.current = window.setTimeout(() => {
      api.updateGame({ ...game, bgX: x, bgY: y }).then(onChanged).catch((e) => toast(String(e), true));
    }, 400);
  };
  const what = isCover ? "الغلاف" : isBack ? "الغلاف الخلفي" : isWrap ? "الغلاف الكامل" : "الخلفية";
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [hover, setHover] = useState(false);
  const [options, setOptions] = useState<ArtOption[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState(game.title);

  const run = async (p: Promise<Game>, ok = `تم تحديث ${what}`) => {
    setBusy(true);
    try {
      onChanged(await p);
      toast(ok);
    } catch (e) {
      toast(`تعذّر تحديث ${what}: ${e}`, true);
    } finally {
      setBusy(false);
    }
  };

  const setFromPath = (p: string) => run(isWrap ? api.setWrap(game.id, { path: p }) : isCover ? api.setCoverFromPath(game.id, p) : isBack ? api.setBackFromPath(game.id, p) : api.setBackgroundFromPath(game.id, p));
  const fromFile = async (f: File) => {
    const data = await blobToBase64(f);
    run(isWrap ? api.setWrap(game.id, { data }) : isCover ? api.setCoverFromBytes(game.id, data) : isBack ? api.setBackFromBytes(game.id, data) : api.setBackgroundFromBytes(game.id, data));
  };
  const fromUrl = (u: string) => {
    if (!u.trim()) return;
    run(isWrap ? api.setWrap(game.id, { url: u.trim() }) : isCover ? api.setCoverFromUrl(game.id, u.trim()) : isBack ? api.setBackFromUrl(game.id, u.trim()) : api.setBackgroundFromUrl(game.id, u.trim()));
  };
  const remove = () => run(isWrap ? api.setWrap(game.id, {}) : isCover ? api.clearCover(game.id) : isBack ? api.setBackFromPath(game.id, null) : api.setBackgroundFromPath(game.id, null), `تمت إزالة ${what}`);

  const search = async (q?: string) => {
    setSearching(true);
    setOptions(null);
    try {
      setOptions(await api.artOptions(game.id, kind, q && q !== game.title ? q : undefined));
    } catch (e) {
      toast(`تعذّر البحث: ${e}`, true);
      setOptions([]);
    } finally {
      setSearching(false);
    }
  };

  // Online choices right away.
  useEffect(() => { search(); }, [game.id, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drag & drop anywhere while the dialog is open.
  useEffect(() => listenDrop(({ paths, files, url }) => {
    if (paths[0]) setFromPath(paths[0]);
    else if (files[0]) fromFile(files[0]);
    else if (url) fromUrl(url);
  }, setHover), [game.id, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl+V: image data or an image URL.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items ?? []);
      const img = items.find((i) => i.type.startsWith("image/"));
      if (img) { const f = img.getAsFile(); if (f) { e.preventDefault(); fromFile(f); } return; }
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (/^https?:\/\//i.test(text.trim()) && (document.activeElement as HTMLElement)?.tagName !== "INPUT") {
        e.preventDefault();
        fromUrl(text);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [game.id, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const pasteFromClipboard = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find((t) => t.startsWith("image/"));
        if (type) return fromFile(new File([await it.getType(type)], "clip", { type }));
      }
      const text = await navigator.clipboard.readText();
      if (/^https?:\/\//i.test(text.trim())) return fromUrl(text);
      toast("لا توجد صورة أو رابط في الحافظة", true);
    } catch {
      toast("اضغط Ctrl+V للصق الصورة", true);
    }
  };

  const choose = async () => {
    const r = await pickFile([IMAGE_FILTER]);
    if (typeof r === "string") setFromPath(r);
    else if (r) fromFile(r);
  };

  const bg = fileUrl(game.background, game.updatedAt);
  const perRow = isCover || isBack ? 5 : 3;
  // Extra for back covers: search the web, then paste or drop the image here.
  const webSearch = (q: string) => api.openUrl(`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}`).catch((e) => toast(String(e), true));
  const platformName = caseBand(game).label;

  return (
    <Dialog title={`تغيير ${what}`} onClose={onClose} wide>
      <div className={`cover-picker ${isCover || isBack ? "" : "bg-mode"} ${hover ? "drop-hover" : ""}`}>
        <div className="cover-preview">
          {isCover || isBack || isWrap ? (
            <div className={`picker-case ${caseStyle === "physical" ? "physical" : ""}`}>
              {isBack
                ? <BackCase game={game} caseStyle={caseStyle} showBand={showBand} />
                : <GameCase game={game} hi caseStyle={caseStyle} showBand={showBand} />}
            </div>
          ) : (
            bg ? (
              <>
                <h3>موضع الخلفية</h3>
                <BgPosition url={bg} x={pos.x} y={pos.y} onChange={movePos} />
              </>
            ) : (
              <div className="bg-preview"><span className="muted">لا توجد خلفية</span></div>
            )
          )}
          {busy && <div className="spinner" />}
        </div>
        <div className="cover-actions">
          {(
          <div className="art-options">
            <div className="art-options-head">
              <h3>اختيارات من الإنترنت</h3>
              <div className="inline">
                <input data-nav aria-label="اسم اللعبة للبحث" value={query} onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); search(query); } }} />
                <button data-nav className="btn" onClick={() => search(query)} disabled={searching}>بحث</button>
              </div>
            </div>
            {isWrap && <p className="muted">كل خيار غلاف كامل لنفس اللعبة ونفس الجهاز: الخلف والجنب والأمام، ويلتف على العلبة قطعة وحدة.</p>}
            {searching ? <div className="spinner small" /> : options && options.length === 0 ? (
              <p className="muted">لم يُعثر على صور لهذا الاسم. جرّب الاسم الإنجليزي الكامل للعبة، أو أضف صورتك بالطرق في الأسفل.</p>
            ) : options && (
              <div className={`art-grid ${isCover || isBack ? "" : "wide"}`}>
                {options.map((o, i) => (
                  <button key={o.url} data-nav data-nav-row={`g${Math.floor(i / perRow)}`} data-autofocus={i === 0 || undefined}
                    className="art-item" onClick={() => fromUrl(o.url)} title={o.source}>
                    {o.url.startsWith("set|") ? <WrapStrip set={o.url} /> : <img src={o.thumb} alt="" loading="lazy" onError={(e) => ((e.target as HTMLElement).parentElement!.style.display = "none")} />}
                    <span className="art-source">{o.source}</span>
                  </button>
                ))}
              </div>
            )}
            {isWrap && (
              <div className="btn-row">
                <button data-nav data-nav-row="w" className="btn" onClick={() => api.openUrl(`https://www.thecoverproject.net/view.php?searchstring=${encodeURIComponent(game.title)}`).catch(() => {})}>The Cover Project</button>
                <button data-nav data-nav-row="w" className="btn" onClick={() => api.openUrl(`https://www.mobygames.com/search/?q=${encodeURIComponent(game.title)}&type=game`).catch(() => {})}>MobyGames</button>
                <button data-nav data-nav-row="w" className="btn" onClick={() => webSearch(`${game.title} ${platformName} full cover scan`)}>🔍 Google</button>
              </div>
            )}
            {isBack && (
              <div className="btn-row">
                <button data-nav data-nav-row="w" className="btn" onClick={() => webSearch(`${game.title} ${platformName} back cover`)}>🔍 بحث في Google</button>
                <button data-nav data-nav-row="w" className="btn" onClick={() => webSearch(`${game.title} ${platformName} box art back scan`)}>بحث عن سكان العلبة</button>
              </div>
            )}
          </div>
          )}
          <div className="dropzone">أو اسحب صورة وأفلتها هنا، أو الصق صورة / رابطاً بـ Ctrl+V</div>
          <div className="btn-row">
            <button data-nav data-nav-row="c" className="btn" onClick={choose}>📂 اختيار ملف</button>
            <button data-nav data-nav-row="c" className="btn" onClick={pasteFromClipboard}>📋 لصق من الحافظة</button>
            <button data-nav data-nav-row="c" className="btn" onClick={remove}>✕ إزالة {what}</button>
          </div>
          <Field label="رابط صورة">
            <div className="inline">
              <input data-nav aria-label="رابط صورة" dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
              <button data-nav className="btn" onClick={() => fromUrl(url)}>تحميل</button>
            </div>
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

/** A full cover made of separate scans, shown the way it is printed: back, spine, front. */
function WrapStrip({ set }: { set: string }) {
  const [, front, spine, back] = set.split("|");
  return (
    <span className="wrap-strip">
      {back ? <img src={back} alt="" loading="lazy" /> : <i />}
      {spine && <img className="spine" src={spine} alt="" loading="lazy" />}
      <img src={front} alt="" loading="lazy" />
    </span>
  );
}
