// Per-game settings (X / □): name, platform, cover, background, launch
// options, emulator/core, tags, favourite, hidden, playtime, merge.

import { tr } from "../lib/i18n";
import { useEffect, useState } from "react";
import type { ArtKind, Collection, EmulatorProfile, Game, PlayStatus } from "../types";
import { BOX_CHOICES } from "../lib/boxes";
import { isDisc } from "./CaseMedia";
import { arabicChoice, isArabic } from "../lib/tidy";
import { STATUSES } from "../lib/status";
import { api } from "../api";
import { Dialog, Field, Toggle, SaveButton } from "./Dialog";
import { GameCase } from "./GameCase";
import { PLATFORMS } from "../lib/platforms";
import { formatPlaytime } from "../lib/color";
import { pickFile } from "../lib/files";

interface Props {
  game: Game;
  allGames: Game[];
  emulators: EmulatorProfile[];
  onClose: () => void;
  onSaved: (g: Game) => void;
  onDeleted: (id: number) => void;
  onChangeArt: (kind: ArtKind) => void;
  onMusic: () => void;
  onLibraryChanged: () => void;
  /** The form as it was left to choose a picture, for when it is back. */
  written: React.MutableRefObject<Written | null>;
  toast: (msg: string, error?: boolean) => void;
  caseStyle: "physical" | "digital";
  showBand: boolean;
  collections: Collection[];
  onCollections: (c: Collection[]) => void;
}

/** What is in the form and not saved yet; `from`: the game as it was then. */
export interface Written { from: Game; g: Game; tags: string; colls: string[] }

/** The game as it is now, with what was written in the form. A picture that
    brought its console's box takes the place of the box chosen before it. */
function resumed({ from, g }: Written, now: Game): Game {
  const boxed = !!now.boxFrom && now.updatedAt !== from.updatedAt;
  const mine = (Object.keys(g) as (keyof Game)[]).filter((k) => g[k] !== from[k] && !(boxed && k === "boxCase"));
  return { ...now, ...(Object.fromEntries(mine.map((k) => [k, g[k]])) as Partial<Game>) };
}

export function GameSettings({ game, allGames, emulators, onClose, onSaved, onDeleted, onChangeArt, onMusic, onLibraryChanged, written, toast, caseStyle, showBand, collections, onCollections }: Props) {
  const left = written.current?.from.id === game.id ? written.current : null;
  const [g, setG] = useState<Game>(() => (left ? resumed(left, game) : game));
  const [tags, setTags] = useState(() => left?.tags ?? game.tags.join(", "));
  const [colls, setColls] = useState(() => left?.colls ?? collections.filter((c) => c.games.includes(game.id)).map((c) => c.id));
  const [cores, setCores] = useState<string[]>([]);
  const [mergeTarget, setMergeTarget] = useState<number>(0);
  const set = <K extends keyof Game>(k: K, v: Game[K]) => setG((x) => ({ ...x, [k]: v }));

  // Keep cover/background in sync when changed from the cover picker.
  useEffect(() => setG((x) => ({ ...x, coverFull: game.coverFull, coverThumb: game.coverThumb, coverSource: game.coverSource, coverBack: game.coverBack, coverSpine: game.coverSpine, discArt: game.discArt, boxFrom: game.boxFrom, boxScan: game.boxScan, colors: game.colors, background: game.background, updatedAt: game.updatedAt })), [game]);

  const emu = emulators.find((e) => e.id === g.emulatorId);
  useEffect(() => {
    if (emu?.preset === "retroarch") api.retroarchCores(emu.id).then(setCores).catch(() => setCores([]));
    else setCores([]);
  }, [emu?.id, emu?.preset]);

  const keep = () => { written.current = { from: game, g, tags, colls }; };
  const art = (kind: ArtKind) => { keep(); onChangeArt(kind); };

  const save = async () => {
    try {
      const saved = await api.updateGame({ ...g, tags: tags.split(/[,،]/).map((t) => t.trim()).filter(Boolean) });
      onSaved(saved);
      const next = collections.map((c) => (colls.includes(c.id) === c.games.includes(g.id) ? c : { ...c, games: colls.includes(c.id) ? [...c.games, g.id] : c.games.filter((x) => x !== g.id) }));
      if (next.some((c, i) => c !== collections[i])) onCollections(next);
      toast("تم الحفظ");
      onClose();
    } catch (e) { toast(`تعذّر الحفظ: ${e}`, true); }
  };

  const pickTarget = async (key: "launchTarget" | "workDir" | "preScript" | "postScript", dir = false) => {
    const r = await pickFile([{ name: "ملفات", extensions: ["exe", "bat", "cmd", "lnk", "url", "ps1"] }], dir);
    if (typeof r === "string") set(key, r);
  };

  const merge = async () => {
    if (!mergeTarget) return;
    await api.mergeGames(g.id, mergeTarget);
    toast("تم الدمج");
    onLibraryChanged();
    onClose();
  };

  const del = async () => {
    if (!confirm(tr(`حذف "${g.title}" من المكتبة؟ (لن تُحذف ملفات اللعبة)`))) return;
    await api.deleteGame(g.id);
    onDeleted(g.id);
    onClose();
  };

  const isEmu = g.launchType === "emulator";
  const mergeCandidates = allGames.filter((x) => x.id !== g.id && x.mergedInto === null).sort((a, b) => a.title.localeCompare(b.title));

  return (
    <Dialog title="إعدادات اللعبة" onClose={onClose} wide
      footer={<div className="btn-row">
        <SaveButton row="f" onClick={save} />
        <button data-nav data-nav-row="f" className="btn" onClick={onClose}>إلغاء</button>
        <button data-nav data-nav-row="f" className="btn danger" onClick={del}>حذف من المكتبة</button>
      </div>}>
      <div className="settings-layout">
        <div className="settings-side">
          <div className={`picker-case ${caseStyle === "physical" ? "physical" : ""}`}>
            <GameCase whole game={g} hi caseStyle={caseStyle} showBand={showBand} />
          </div>
          <button data-nav className="btn block" onClick={() => art("cover")}>🖼 تغيير الغلاف</button>
          <button data-nav className="btn block" onClick={() => art("back")}>🔁 تغيير الغلاف الخلفي</button>
          <button data-nav className="btn block" onClick={() => art("spine")}>📏 تغيير جانب الغلاف</button>
          <button data-nav className="btn block" onClick={() => art("disc")}>{isDisc(g) ? "💿 تغيير صورة القرص" : "🕹 تغيير صورة الشريط"}</button>
          <button data-nav className="btn block" onClick={() => art("booklet")}>📕 تغيير الكتيّب</button>
          <button data-nav className="btn block" onClick={() => art("wrap")}>📖 غلاف كامل (خلف + جنب + أمام)</button>
          <button data-nav className="btn block" onClick={() => art("background")}>🌄 تغيير الخلفية</button>
          <button data-nav className="btn block" onClick={() => { keep(); onMusic(); }}>🎵 موسيقى اللعبة</button>
        </div>
        <div className="settings-main">
          <section>
            <h3>عام</h3>
            <Field label="الاسم"><input data-nav data-autofocus aria-label="اسم اللعبة" value={g.title} onChange={(e) => set("title", e.target.value)} /></Field>
            <Field label="المنصة">
              <select data-nav value={g.platform} onChange={(e) => set("platform", e.target.value)}>
                {Object.entries(PLATFORMS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
              </select>
            </Field>
            <Field label="نوع العلبة" hint="لون البلاستيك وطريقة الفتح، مثل العلبة الحقيقية. وعلبة Switch 2 تجيب غلافها معها، إلا إذا الغلاف من اختيارك.">
              <select data-nav value={g.boxCase ?? ""} onChange={(e) => set("boxCase", e.target.value)}>
                {BOX_CHOICES.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
              </select>
            </Field>
            <Field label="الوسوم" hint="مفصولة بفواصل، مثل: 4K, Mods, HDR">
              <input data-nav aria-label="الوسوم" value={tags} onChange={(e) => setTags(e.target.value)} />
            </Field>
            <Field label="الحالة">
              <select data-nav value={g.status ?? ""} onChange={(e) => set("status", e.target.value as PlayStatus)}>
                <option value="">بدون حالة</option>
                {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.icon} {s.label}</option>)}
              </select>
            </Field>
            <Field label="تقييمي">
              <div className="stars-input" dir="ltr">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} data-nav data-nav-row="stars" className={`star ${n <= (g.rating ?? 0) ? "on" : ""}`}
                    aria-label={`${n} نجوم`} onClick={() => set("rating", g.rating === n ? 0 : n)}>★</button>
                ))}
              </div>
            </Field>
            <Toggle label="في المفضلة" checked={g.favorite} onChange={(v) => set("favorite", v)} />
            <Toggle label="معرّبة" checked={isArabic(g)} onChange={(v) => set("arabic", arabicChoice(g, v))} />
            <Toggle label="إخفاء من الرف" checked={g.hidden} onChange={(v) => set("hidden", v)} />
            <Toggle label="للكبار فقط (لا تظهر في ملفات الأطفال)" checked={!!g.adult} onChange={(v) => set("adult", v)} />
          </section>

          <section>
            <h3>مجموعاتي</h3>
            {collections.length ? (
              <div data-no-tr>
                {collections.map((c) => (
                  <Toggle key={c.id} label={c.name} checked={colls.includes(c.id)} onChange={(v) => setColls((l) => (v ? [...l, c.id] : l.filter((x) => x !== c.id)))} />
                ))}
              </div>
            ) : <p className="muted">تسوي مجموعة من القائمة ← «مجموعاتي»، وبعدها تضيف اللعبة لها من هنا.</p>}
          </section>

          <section>
            <h3>التشغيل</h3>
            {isEmu ? (
              <>
                <Field label="المحاكي">
                  <select data-nav value={g.emulatorId ?? 0} onChange={(e) => set("emulatorId", Number(e.target.value) || null)}>
                    {emulators.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </Field>
                {emu?.preset === "retroarch" && (
                  <Field label="الـ Core" hint="اتركه فارغاً لاستخدام الافتراضي">
                    <select data-nav value={g.core} onChange={(e) => set("core", e.target.value)}>
                      <option value="">(افتراضي: {emu.defaultCore || "حسب الامتداد"})</option>
                      {cores.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </Field>
                )}
                <Field label="ملف اللعبة (ROM)"><input data-nav dir="ltr" aria-label="ROM" value={g.romPath} onChange={(e) => set("romPath", e.target.value)} /></Field>
              </>
            ) : (
              <Field label={g.launchType === "uri" || g.launchType === "shell" ? "رابط التشغيل" : "ملف التشغيل / الأمر"}>
                <div className="inline">
                  <input data-nav dir="ltr" aria-label="ملف التشغيل" value={g.launchTarget} onChange={(e) => set("launchTarget", e.target.value)} />
                  {g.launchType === "exe" && <button data-nav className="btn" onClick={() => pickTarget("launchTarget")}>…</button>}
                </div>
              </Field>
            )}
            <Field label="معاملات التشغيل" hint={isEmu ? "تُضاف بعد قالب المحاكي" : undefined}>
              <input data-nav dir="ltr" aria-label="معاملات التشغيل" value={g.args} onChange={(e) => set("args", e.target.value)} />
            </Field>
            <Field label="مجلد العمل">
              <div className="inline">
                <input data-nav dir="ltr" aria-label="مجلد العمل" value={g.workDir} onChange={(e) => set("workDir", e.target.value)} />
                <button data-nav className="btn" onClick={() => pickTarget("workDir", true)}>…</button>
              </div>
            </Field>
            <Toggle label="التشغيل كمسؤول" checked={g.runAsAdmin} onChange={(v) => set("runAsAdmin", v)} />
            <Field label="HDR أثناء اللعب" hint="يشغّل HDR في ويندوز قبل اللعبة، ويرجّع الشاشة مثل ما كانت بعد إغلاقها.">
              <select data-nav value={g.hdr ?? ""} onChange={(e) => set("hdr", e.target.value as Game["hdr"])}>
                <option value="">حسب الإعدادات العامة</option>
                <option value="on">تشغيل HDR</option>
                <option value="off">بدون HDR</option>
              </select>
            </Field>
            <Field label="سكربت قبل التشغيل" hint="أمر أو ملف bat/ps1 ينتظر ARCADE N&H انتهاءه">
              <input data-nav dir="ltr" aria-label="سكربت قبل التشغيل" value={g.preScript} onChange={(e) => set("preScript", e.target.value)} />
            </Field>
            <Field label="سكربت بعد الإغلاق">
              <input data-nav dir="ltr" aria-label="سكربت بعد الإغلاق" value={g.postScript} onChange={(e) => set("postScript", e.target.value)} />
            </Field>
          </section>

          <section>
            <h3>وقت اللعب</h3>
            <div className="toggle-row"><span>{formatPlaytime(g.playtime)}</span>
              <button data-nav className="btn" onClick={() => set("playtime", 0)}>تصفير</button>
            </div>
          </section>

          <section>
            <h3>دمج مع لعبة أخرى</h3>
            <p className="muted">إذا ظهرت نفس اللعبة من أكثر من منصة، ادمج هذه النسخة في الأخرى. تبقى النسخة الأخرى ظاهرة ويُضاف وقت اللعب إليها.</p>
            <div className="inline">
              <select data-nav value={mergeTarget} onChange={(e) => setMergeTarget(Number(e.target.value))}>
                <option value={0}>— اختر اللعبة —</option>
                {mergeCandidates.map((x) => <option key={x.id} value={x.id}>{x.title} ({x.source})</option>)}
              </select>
              <button data-nav className="btn" onClick={merge} disabled={!mergeTarget}>دمج</button>
            </div>
            {allGames.some((x) => x.mergedInto === g.id) && (
              <div className="merged-list">
                {allGames.filter((x) => x.mergedInto === g.id).map((x) => (
                  <div key={x.id} className="toggle-row"><span>{x.title} ({x.source})</span>
                    <button data-nav className="btn" onClick={async () => { await api.unmergeGame(x.id); onLibraryChanged(); }}>فصل</button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </Dialog>
  );
}
