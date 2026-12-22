// "Customise": a side panel over the live screen (platform screen or shelf).
// Every change shows at once behind the panel; settings are saved on close.

import { useRef } from "react";
import type { Settings, ShelfLayout } from "../types";
import { api, fileUrl } from "../api";
import { Dialog, Field, Toggle } from "./Dialog";
import { IMAGE_FILTER, pickFile } from "../lib/files";
import { BgPosition } from "./BgPosition";

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
  toast: (msg: string, error?: boolean) => void;
  /** Which part to show first. */
  focus: "home" | "shelf";
  /** Picture of the last game played, for the position preview. */
  art: string | null;
}

const DEFAULTS: Partial<Settings> = {
  shelfTop: 24, shelfSize: 0.48, focusStyle: "pop", shelfLayout: "arc",
  homeTop: 20, homeSize: 0.58, homeBg: "game", homeBgX: 50, homeBgY: 40, homeBgDim: 0.55,
};

export function CustomizePanel({ settings: s, onChange, onClose, toast, focus, art }: Props) {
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
        <select data-nav value={s.shelfLayout} onChange={(e) => set("shelfLayout", e.target.value as ShelfLayout)}>
          <option value="arc">قوس ثلاثي الأبعاد (الألعاب تلتف للخلف)</option>
          <option value="big">علب كبيرة (لعبة واحدة بحجم كبير)</option>
          <option value="coverflow">كلاسيكي (Cover Flow)</option>
        </select>
      </Field>
      <Field label="اللعبة المختارة">
        <div className="chip-row">
          <button data-nav data-nav-row="fs" className={`chip ${s.focusStyle !== "flat" ? "on" : ""}`} onClick={() => set("focusStyle", "pop")}>بارزة مع فراغ حولها</button>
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
      {range("الارتفاع من أعلى الشاشة", "homeTop", 4, 36, 1, pct)}
      {range("حجم المنصات", "homeSize", 0.35, 0.72, 0.01, share)}
      <Field label="خلفية شاشة المنصات">
        <div className="chip-row">
          <button data-nav data-nav-row="hb" className={`chip ${s.homeBg === "game" ? "on" : ""}`} onClick={() => set("homeBg", "game")}>صورة آخر لعبة لعبتها</button>
          <button data-nav data-nav-row="hb" className={`chip ${s.homeBg === "image" ? "on" : ""}`} onClick={() => (s.homeBgFile ? set("homeBg", "image") : chooseImage())}>صورة من اختيارك</button>
          <button data-nav data-nav-row="hb" className={`chip ${s.homeBg === "default" ? "on" : ""}`} onClick={() => set("homeBg", "default")}>لون فقط</button>
        </div>
      </Field>
      {s.homeBg === "image" && <button data-nav className="btn" onClick={chooseImage}>📂 اختيار صورة</button>}
      {s.homeBg !== "default" && <>
        <h4>موضع الصورة</h4>
        <BgPosition url={s.homeBg === "image" ? fileUrl(s.homeBgFile || null, 1) : art} x={s.homeBgX} y={s.homeBgY}
          onChange={(x, y) => onChange({ ...latest.current, homeBgX: x, homeBgY: y })} />
        {range("تعتيم", "homeBgDim", 0, 0.9, 0.05, share)}
      </>}
    </section>
  );

  return (
    <Dialog title="التخصيص" onClose={close} className="side">
      <p className="muted">تُطبَّق التغييرات مباشرة، وتُحفظ عند الإغلاق.</p>
      <div className="customize-body">
        {focus === "home" ? [home, shelf] : [shelf, home]}
        <button data-nav className="btn" onClick={() => onChange({ ...latest.current, ...DEFAULTS })}>إعادة الافتراضي</button>
      </div>
    </Dialog>
  );
}
