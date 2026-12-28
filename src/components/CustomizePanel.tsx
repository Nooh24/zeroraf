// "Customise": a side panel over the live screen. The platform screen and the
// games shelf each have their own panel; on the platform screen it also
// customises the selected folder. Changes show at once and are saved on close.

import { HOME_LAYOUTS, LAYOUTS, layoutOf } from "../lib/layouts";
import { useRef } from "react";
import type { FolderStyle, Settings, ShelfLayout } from "../types";
import { api, fileUrl } from "../api";
import { Dialog, Field, Toggle, SaveButton } from "./Dialog";
import { IMAGE_FILTER, INTRO_FILTER, LOGO_FILTER, pickFile } from "../lib/files";
import { BgPosition } from "./BgPosition";
import { moveFolder } from "./Home";
import { groupInfo } from "../lib/platforms";
import { isMine, keyOf } from "../lib/collections";

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
  toast: (msg: string, error?: boolean) => void;
  /** Which screen is being customised. */
  focus: "home" | "shelf";
  /** Platform screen: the selected folder ("all" = All games), null = none. */
  folder: string | null;
  /** Picture of the last game played, for the position preview. */
  art: string | null;
  /** The platform folders in their current order (to move the selected one). */
  folderOrder?: string[];
  /** Choose the games of a folder the user made; without an id, make a new one. */
  onCollection?: (id?: string) => void;
}

const SHELF_DEFAULTS: Partial<Settings> = { shelfTop: 24, shelfSize: 0.48, focusStyle: "pop", shelfLayout: "arc" };
const HOME_DEFAULTS: Partial<Settings> = { homeLayout: "arc", homeTop: 20, homeSize: 0.58, homeBg: "logo", homeBgX: 50, homeBgY: 40, homeBgDim: 0.55, homeLogoDim: 0.35, homeLive: true };

const folderName = (k: string) => (k === "all" ? "كل الألعاب" : groupInfo(k).name);
const slotOf = (k: string, part: string) => `folder-${k.replace(/[^a-z0-9]/gi, "-")}-${part}`;

export function CustomizePanel({ settings: s, onChange, onClose, toast, focus, folder, art, folderOrder = [], onCollection }: Props) {
  const latest = useRef(s);
  latest.current = s;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...latest.current, [k]: v });

  const close = async () => {
    try { onChange(await api.saveSettings(latest.current)); } catch (e) { toast(`تعذّر الحفظ: ${e}`, true); }
    onClose();
  };

  const chooseImage = async () => {
    const r = await pickFile([IMAGE_FILTER]);
    const path = typeof r === "string" ? r : r ? URL.createObjectURL(r) : null;
    if (!path) return;
    try {
      const stored = await api.setHomeBackground(path);
      onChange({ ...latest.current, homeBg: "image", homeBgFile: stored ?? "" });
    } catch (e) { toast(String(e), true); }
  };

  const folders = s.folders ?? {};
  const setFolder = (k: string, patch: Partial<FolderStyle>) => {
    const cur = latest.current.folders ?? {};
    // The user's own folder: its name and colour are its own.
    if (isMine(k) && ("name" in patch || "color" in patch)) {
      onChange({ ...latest.current, collections: latest.current.collections.map((c) => (keyOf(c) === k ? { ...c, ...("name" in patch ? { name: patch.name ?? "" } : { color: patch.color }) } : c)) });
      return;
    }
    const next: FolderStyle = { ...cur[k], ...patch };
    onChange({ ...latest.current, folders: { ...cur, [k]: next } });
  };
  const folderPicture = async (k: string, part: "image" | "background") => {
    const r = await pickFile([IMAGE_FILTER]);
    const path = typeof r === "string" ? r : r ? URL.createObjectURL(r) : null;
    if (!path) return;
    try {
      const stored = await api.savePicture(slotOf(k, part), path);
      setFolder(k, part === "image" ? { image: stored ?? undefined } : { background: stored ?? undefined, bgX: 50, bgY: 50 });
    } catch (e) { toast(String(e), true); }
  };
  // Logo and intro are kept as they are (transparency, animation, video).
  const folderMedia = async (k: string, part: "emblem" | "intro") => {
    const r = await pickFile([part === "emblem" ? LOGO_FILTER : INTRO_FILTER]);
    const path = typeof r === "string" ? r : r ? URL.createObjectURL(r) : null;
    if (!path) return;
    try {
      const stored = await api.saveMedia(slotOf(k, part), path);
      setFolder(k, { [part]: stored ?? undefined });
    } catch (e) { toast(String(e), true); }
  };
  const clearFolderMedia = (k: string, part: "emblem" | "intro") => {
    api.saveMedia(slotOf(k, part), null).catch(() => {});
    setFolder(k, { [part]: undefined });
  };
  const clearFolderPicture = (k: string, part: "image" | "background") => {
    api.savePicture(slotOf(k, part), null).catch(() => {});
    setFolder(k, part === "image" ? { image: undefined } : { background: undefined, bgX: undefined, bgY: undefined });
  };

  const range = (label: string, k: keyof Settings, min: number, max: number, step: number, fmt: (v: number) => string) => (
    <Field label={`${label} (${fmt(s[k] as number)})`}>
      <input data-nav type="range" min={min} max={max} step={step} value={s[k] as number}
        onChange={(e) => set(k, Number(e.target.value) as never)} />
    </Field>
  );
  const pct = (v: number) => `${Math.round(v)}%`;
  const share = (v: number) => `${Math.round(v * 100)}%`;

  const shelf = (
    <section key="shelf">
      <h3>الرف</h3>
      {range("الارتفاع من أعلى الشاشة", "shelfTop", 6, 40, 1, pct)}
      {range("حجم العلب", "shelfSize", 0.3, 0.62, 0.01, share)}
      <Field label="شكل الرف">
        <select data-nav value={layoutOf(s, folder)} onChange={(e) => {
          const v = e.target.value as ShelfLayout;
          // A folder with its own way keeps it to itself.
          if (folder && folders[folder]?.layout) setFolder(folder, { layout: v }); else set("shelfLayout", v);
        }}>
          {LAYOUTS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </Field>
      <Field label="اللعبة المختارة">
        <div className="chip-row">
          <button data-nav data-nav-row="fs" className={`chip ${s.focusStyle !== "flat" ? "on" : ""}`} onClick={() => set("focusStyle", "pop")}>بارزة للأمام</button>
          <button data-nav data-nav-row="fs" className={`chip ${s.focusStyle === "flat" ? "on" : ""}`} onClick={() => set("focusStyle", "flat")}>في صف واحد مع الباقي</button>
        </div>
      </Field>
      <Toggle label="إظهار شريط اسم المنصة أعلى الغلاف" checked={s.showBand} onChange={(v) => set("showBand", v)} />
      {range("وضوح صورة الخلفية", "bgStrength", 0, 1, 0.05, share)}
    </section>
  );

  const home = (
    <section key="home">
      <h3>شاشة المنصات</h3>
      <Field label="شكل المجلدات">
        <div className="chip-row">
          {HOME_LAYOUTS.map(([id, name]) => (
            <button key={id} data-nav data-nav-row="hl" className={`chip ${(s.homeLayout ?? "arc") === id ? "on" : ""}`} onClick={() => set("homeLayout", id)}>{name.split(" (")[0]}</button>
          ))}
        </div>
      </Field>
      {range("الارتفاع من أعلى الشاشة", "homeTop", 4, 36, 1, pct)}
      {range("حجم المنصات", "homeSize", 0.35, 0.72, 0.01, share)}
      <Field label="خلفية شاشة المنصات">
        <div className="chip-row">
          <button data-nav data-nav-row="hb" className={`chip ${s.homeBg === "logo" ? "on" : ""}`} onClick={() => set("homeBg", "logo")}>شعار ARCADE N&H</button>
          <button data-nav data-nav-row="hb" className={`chip ${s.homeBg === "game" ? "on" : ""}`} onClick={() => set("homeBg", "game")}>صورة آخر لعبة لعبتها</button>
          <button data-nav data-nav-row="hb" className={`chip ${s.homeBg === "image" ? "on" : ""}`} onClick={() => (s.homeBgFile ? set("homeBg", "image") : chooseImage())}>صورة من اختيارك</button>
          <button data-nav data-nav-row="hb" className={`chip ${s.homeBg === "default" ? "on" : ""}`} onClick={() => set("homeBg", "default")}>لون فقط</button>
        </div>
      </Field>
      {s.homeBg === "image" && <button data-nav className="btn" onClick={chooseImage}>📂 اختيار صورة</button>}
      {s.homeBg === "logo" && <>
        <Toggle label="خلفية متحركة" checked={s.homeLive !== false} onChange={(v) => set("homeLive", v)} />
        {range("تعتيم", "homeLogoDim", 0, 0.9, 0.05, share)}
      </>}
      {(s.homeBg === "game" || s.homeBg === "image") && <>
        <h4>موضع الصورة</h4>
        <BgPosition url={s.homeBg === "image" ? fileUrl(s.homeBgFile || null, 1) : art} x={s.homeBgX} y={s.homeBgY}
          onChange={(x, y) => onChange({ ...latest.current, homeBgX: x, homeBgY: y })} />
        {range("تعتيم", "homeBgDim", 0, 0.9, 0.05, share)}
      </>}
    </section>
  );

  const own = folder ? s.collections?.find((c) => keyOf(c) === folder) : undefined;
  const f: FolderStyle | null = folder ? { ...folders[folder], ...(own && { name: own.name, color: own.color }) } : null;
  const folderSection = folder && f && (
    <section key="folder">
      <h3>المجلد: {folderName(folder)}</h3>
      {own && <button data-nav className="btn" onClick={async () => { await close(); onCollection?.(own.id); }}>🎮 اختيار ألعاب المجموعة</button>}
      <Field label="المكان">
        <div className="btn-row" dir="ltr">
          <button data-nav data-nav-row="fo" className="btn" disabled={folderOrder.indexOf(folder) <= 0}
            onClick={() => onChange({ ...latest.current, folderOrder: moveFolder(folderOrder, folder, -1) })}>← لليسار</button>
          <button data-nav data-nav-row="fo" className="btn" disabled={folderOrder.indexOf(folder) < 0 || folderOrder.indexOf(folder) >= folderOrder.length - 1}
            onClick={() => onChange({ ...latest.current, folderOrder: moveFolder(folderOrder, folder, 1) })}>لليمين →</button>
          {(s.folderOrder ?? []).length > 0 && (
            <button data-nav data-nav-row="fo" className="btn" onClick={() => onChange({ ...latest.current, folderOrder: [] })}>الترتيب الأصلي</button>
          )}
        </div>
      </Field>
      <Field label="الاسم">
        <input data-nav value={f.name ?? ""} placeholder={folderName(folder)} onChange={(e) => setFolder(folder, { name: e.target.value || undefined })} />
      </Field>
      <Field label="اللون">
        <div className="inline">
          <input data-nav data-nav-row="fc" type="color" value={f.color ?? groupColor(folder)} onChange={(e) => setFolder(folder, { color: e.target.value })} />
          {f.color && <button data-nav data-nav-row="fc" className="btn small" onClick={() => setFolder(folder, { color: undefined })}>اللون الأصلي</button>}
        </div>
      </Field>
      <Field label="صورة المجلد">
        <div className="btn-row">
          <button data-nav data-nav-row="fi" className="btn" onClick={() => folderPicture(folder, "image")}>📂 اختيار صورة</button>
          {f.image && <button data-nav data-nav-row="fi" className="btn" onClick={() => clearFolderPicture(folder, "image")}>أغلفة الألعاب</button>}
        </div>
      </Field>
      <Field label="شعار المجلد" hint="صورة شعار من عندك (PNG شفاف أفضل) بدل الرسمة.">
        <div className="btn-row">
          <button data-nav data-nav-row="fe" className="btn" onClick={() => folderMedia(folder, "emblem")}>📂 اختيار شعار</button>
          {f.emblem && <button data-nav data-nav-row="fe" className="btn" onClick={() => clearFolderMedia(folder, "emblem")}>الرسمة الأصلية</button>}
        </div>
      </Field>
      {folder !== "all" && (
        <Field label="انترو المجلد" hint="صورة، أو صورة متحركة GIF / WebP، أو فيديو MP4 / WebM، يظهر لما تدخل المجلد.">
          <div className="btn-row">
            <button data-nav data-nav-row="fn" className="btn" onClick={() => folderMedia(folder, "intro")}>📂 اختيار انترو</button>
            {f.intro && <button data-nav data-nav-row="fn" className="btn" onClick={() => clearFolderMedia(folder, "intro")}>الانترو الأصلي</button>}
          </div>
        </Field>
      )}
      <Field label="خلفية المجلد">
        <div className="btn-row">
          <button data-nav data-nav-row="fb" className="btn" onClick={() => folderPicture(folder, "background")}>📂 اختيار صورة</button>
          {f.background && <button data-nav data-nav-row="fb" className="btn" onClick={() => clearFolderPicture(folder, "background")}>إزالة الخلفية</button>}
        </div>
      </Field>
      {f.background && (
        <BgPosition row="fp" url={fileUrl(f.background, 1)} x={f.bgX ?? 50} y={f.bgY ?? 50} onChange={(x, y) => setFolder(folder, { bgX: x, bgY: y })} />
      )}
      {f.background && s.homeBg !== "game" && <p className="muted">تظهر خلفية المجلد عندما تكون «خلفية شاشة المنصات» على «صورة آخر لعبة لعبتها».</p>}
      <Toggle label="إخفاء هذا المجلد" checked={!!f.hidden} onChange={(v) => setFolder(folder, { hidden: v })} />
    </section>
  );
  const hidden = Object.entries(folders).filter(([, v]) => v.hidden).map(([k]) => k);
  const hiddenSection = hidden.length > 0 && (
    <section key="hidden">
      <h3>المجلدات المخفية</h3>
      <div className="chip-row">
        {hidden.map((k) => (
          <button key={k} data-nav data-nav-row="hf" className="chip" onClick={() => setFolder(k, { hidden: false })}>إظهار {folders[k].name || folderName(k)}</button>
        ))}
      </div>
    </section>
  );

  return (
    <Dialog title={focus === "home" ? "تخصيص شاشة المنصات" : "تخصيص رف الألعاب"} onClose={close} className="side"
      footer={<div className="btn-row"><SaveButton onClick={() => { close(); toast("تم الحفظ"); }} /></div>}>
      <p className="muted">تُطبَّق التغييرات مباشرة، وتُحفظ عند الإغلاق.</p>
      <div className="customize-body">
        {focus === "home" && onCollection && <button data-nav className="btn" onClick={async () => { await close(); onCollection(); }}>＋ إضافة مجلد</button>}
        {focus === "home" ? [folderSection, home, hiddenSection] : shelf}
        <button data-nav className="btn" onClick={() => onChange({ ...latest.current, ...(focus === "home" ? HOME_DEFAULTS : SHELF_DEFAULTS) })}>إعادة الافتراضي</button>
      </div>
    </Dialog>
  );
}

function groupColor(k: string): string {
  const c = k === "all" ? "#2a6fd6" : groupInfo(k).colors[0];
  return /^#[0-9a-f]{6}$/i.test(c) ? c : "#5ab0ff";
}
