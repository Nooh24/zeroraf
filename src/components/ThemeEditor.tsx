// Make a new theme from the platform screen: pick a colour, sounds, music and
// shelf shape, see and hear each one right away, then save it under a name.
// Closing without saving puts the look back as it was.

import { useRef, useState } from "react";
import type { Settings, ShelfLayout } from "../types";
import { Dialog, Field, SaveButton } from "./Dialog";
import { BUILT_IN, applyLook, lookOf } from "../lib/themes";
import { SOUND_PACKS, previewPack } from "../lib/sound";
import { MUSIC_STYLES, configureMusic, playMusic } from "../lib/music";
import { tr } from "../lib/i18n";

const COLORS = ["#5ab0ff", "#3fd6d0", "#6fd3a8", "#4fd18b", "#f2b84b", "#ff9e4a", "#ff6b7a", "#ff3df0", "#b48cff", "#8aa8ff"];

interface Props {
  settings: Settings;
  /** Show a look without saving it. */
  onPreview: (s: Settings) => void;
  onSave: (s: Settings) => void;
  onClose: () => void;
  toast: (msg: string, error?: boolean) => void;
}

export function ThemeEditor({ settings: s, onPreview, onSave, onClose, toast }: Props) {
  const before = useRef(lookOf(s)).current;
  const mine = s.themes ?? [];
  const taken = new Set([...BUILT_IN, ...mine].map((t) => t.name));
  const [name, setName] = useState(() => {
    let n = 1;
    while (taken.has(`${tr("ثيمي")} ${n}`)) n++;
    return `${tr("ثيمي")} ${n}`;
  });
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onPreview({ ...s, [k]: v });

  const cancel = () => {
    onPreview(applyLook(s, before));
    onClose();
  };
  const save = () => {
    const n = name.trim();
    if (!n) return toast("اكتب اسماً للثيم", true);
    if (taken.has(n)) return toast("فيه ثيم بنفس الاسم، اختر اسم ثاني", true);
    onSave({ ...s, themes: [...mine, { name: n, look: lookOf(s) }] });
    toast(`تم حفظ الثيم «${n}»`);
    onClose();
  };

  return (
    <Dialog title="ثيم جديد" onClose={cancel} className="side theme-editor"
      footer={<div className="btn-row">
        <SaveButton row="f" onClick={save} label="حفظ الثيم" />
        <button data-nav data-nav-row="f" className="btn" onClick={cancel}>إلغاء</button>
      </div>}>
      <p className="muted">كل تغيير تشوفه وتسمعه مباشرة. الثيم ينحفظ مع الثيمات في الصفحة الرئيسية.</p>
      <Field label="اسم الثيم">
        <input data-nav value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="لون الواجهة">
        <div className="chip-row">
          {COLORS.map((c, i) => (
            <button key={c} data-nav data-nav-row="tc" data-autofocus={i === 0 ? true : undefined} aria-label={c}
              className={`theme-color ${s.accentColor === c ? "on" : ""}`} style={{ background: c }} onClick={() => set("accentColor", c)} />
          ))}
          <input data-nav data-nav-row="tc" type="color" aria-label="لون من اختيارك" value={s.accentColor} onChange={(e) => set("accentColor", e.target.value)} />
        </div>
      </Field>
      <Field label="مجموعة الأصوات">
        <div className="chip-row">
          {SOUND_PACKS.map((p) => (
            <button key={p.id} data-nav data-nav-row="ts" className={`chip ${s.soundPack === p.id ? "on" : ""}`}
              onClick={() => { set("soundPack", p.id); previewPack(p.id); }}>{p.name}</button>
          ))}
        </div>
      </Field>
      <Field label="نوع الموسيقى">
        <div className="chip-row">
          {MUSIC_STYLES.map((m) => (
            <button key={m.id} data-nav data-nav-row="tm" className={`chip ${(s.musicStyle ?? "platform") === m.id ? "on" : ""}`}
              onClick={() => { set("musicStyle", m.id); if (s.music) { configureMusic(true, s.musicVolume, m.id); playMusic("home"); } }}>{m.name}</button>
          ))}
        </div>
      </Field>
      <Field label="شكل الرف">
        <select data-nav value={s.shelfLayout} onChange={(e) => set("shelfLayout", e.target.value as ShelfLayout)}>
          <option value="arc">قوس ثلاثي الأبعاد (الألعاب تلتف للخلف)</option>
          <option value="big">علب كبيرة (لعبة واحدة بحجم كبير)</option>
          <option value="coverflow">كلاسيكي (Cover Flow)</option>
        </select>
      </Field>
      <Field label="شكل العلب">
        <select data-nav value={s.caseStyle} onChange={(e) => set("caseStyle", e.target.value as Settings["caseStyle"])}>
          <option value="physical">علب حقيقية (مقاس علبة كل منصة: DVD، Blu-ray، CD…)</option>
          <option value="digital">أغلفة رقمية (2:3 مثل Steam)</option>
        </select>
      </Field>
      <Field label={`وضوح صورة الخلفية (${Math.round(s.bgStrength * 100)}%)`}>
        <input data-nav type="range" min={0} max={1} step={0.05} value={s.bgStrength} onChange={(e) => set("bgStrength", Number(e.target.value))} />
      </Field>
      <Field label={`سرعة الحركة (${s.animationSpeed.toFixed(1)}×)`}>
        <input data-nav type="range" min={0.5} max={2} step={0.1} value={s.animationSpeed} onChange={(e) => set("animationSpeed", Number(e.target.value))} />
      </Field>
    </Dialog>
  );
}
