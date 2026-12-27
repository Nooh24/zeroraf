// Global settings: scanners, folders, emulator profiles, SteamGridDB key,
// appearance, performance overlay, autostart and fullscreen.
// LB / RB switch tabs.

import { LAYOUTS } from "../lib/layouts";
import { useEffect, useRef, useState } from "react";
import type { EmulatorProfile, Settings, Action } from "../types";
import { api, type HdrState } from "../api";
import { Dialog, Field, Toggle, SaveButton } from "./Dialog";
import { PLATFORMS } from "../lib/platforms";
import { DEFAULT_KEYS, keyName } from "../input/input";
import { pickFile } from "../lib/files";
import { gamesCount } from "../lib/library";
import { ButtonGlyph } from "./ButtonGlyph";
import { SOUND_PACKS, previewPack } from "../lib/sound";
import type { ShelfLayout, SoundPack } from "../types";
import { FONTS_AR, FONTS_EN } from "../lib/fonts";
import { MUSIC_STYLES, configureMusic, playMusic } from "../lib/music";
import { EmulatorsPage } from "./Emulators";
import { PhonePage } from "./PhonePage";
import { BoostApps } from "./BoostApps";
import { HelpPages } from "./Help";
import { WhatsNew } from "./WhatsNew";
import { APP_VERSION, CHANGELOG } from "../lib/changelog";
import { BUILT_IN, applyLook, isActive, lookOf } from "../lib/themes";

export const TABS = ["عام", "الشكل والصوت", "المنصات", "المجلدات", "المحاكيات", "الأغلفة", "الجوال", "البيانات", "التحديثات", "التعليمات"] as const;
export type Tab = (typeof TABS)[number];

const SCANNERS: [string, string][] = [
  ["steam", "Steam"], ["epic", "Epic Games"], ["gog", "GOG Galaxy"], ["xbox", "Xbox / Microsoft Store"],
  ["ea", "EA app"], ["ubisoft", "Ubisoft Connect"], ["battlenet", "Battle.net"], ["amazon", "Amazon Games"],
  ["riot", "Riot"], ["itch", "itch.io"], ["indie", "مجلدات الألعاب التي أضفتها"], ["emulators", "المحاكيات (ROMs)"],
];

interface Props {
  settings: Settings;
  onClose: () => void;
  onSaved: (s: Settings) => void;
  onEmulatorsChanged: () => void;
  onRescan: () => void;
  toast: (msg: string, error?: boolean) => void;
  /** The page to open on (the platform screen's settings list). */
  startTab?: Tab;
}

export function AppSettings({ settings, onClose, onSaved, onEmulatorsChanged, onRescan, toast, startTab }: Props) {
  const [s, setS] = useState<Settings>(settings);
  const [advanced, setAdvanced] = useState(false); // emulators: the profile editor
  const [tab, setTab] = useState<Tab>(startTab ?? "عام");
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => ({ ...x, [k]: v }));
  // A music style tried here but not saved goes back to the saved one.
  useEffect(() => () => {
    configureMusic(settings.music, settings.musicVolume, settings.musicStyle ?? "platform");
    api.applyUiScale(settings.uiScale ?? 0).catch(() => {});
    document.documentElement.style.setProperty("--safe", `${settings.tvMargin ?? 0}vmin`);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    try {
      const saved = await api.saveSettings(s);
      onSaved(saved);
      toast("تم حفظ الإعدادات");
      onClose();
    } catch (e) { toast(`تعذّر الحفظ: ${e}`, true); }
  };

  const tabsRef = useRef<HTMLDivElement>(null);
  const switchTab = (d: number) => setTab((t) => TABS[(TABS.indexOf(t) + d + TABS.length) % TABS.length]);

  return (
    <Dialog title="الإعدادات العامة" onClose={onClose} wide className="app-settings"
      onAction={(a) => {
        // R1 to the tab on the right, L1 to the left, in either reading direction.
        if (a === "lb" || a === "rb") {
          const rtl = getComputedStyle(tabsRef.current ?? document.body).direction === "rtl";
          const right = a === "rb";
          switchTab(right === rtl ? -1 : 1);
          return true;
        }
      }}
      footer={<div className="btn-row">
        <SaveButton row="f" onClick={save} />
        <button data-nav data-nav-row="f" className="btn" onClick={onClose}>إلغاء</button>
      </div>}>
      <div className="tabs" ref={tabsRef}>
        {/* L1 on the left end, R1 on the right end. */}
        <span className="tab-glyph-left"><ButtonGlyph b="lb" /></span>
        {TABS.map((t) => (
          <button key={t} className={`tab ${t === tab ? "active" : ""}`} onClick={() => setTab(t)} tabIndex={-1}>{t}</button>
        ))}
        <span className="tab-glyph-right"><ButtonGlyph b="rb" /></span>
      </div>

      {tab === "عام" && (
        <section>
          <Field label="اللغة">
            <select data-nav data-autofocus data-no-tr value={s.language ?? "ar"} onChange={(e) => set("language", e.target.value as "ar" | "en")}>
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </select>
          </Field>
          <Field label="خط العربية">
            <select data-nav value={s.fontAr ?? "system"} onChange={(e) => set("fontAr", e.target.value)}>
              {FONTS_AR.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </Field>
          <p className="font-sample" data-no-tr style={{ fontFamily: (FONTS_AR.find((f) => f.id === s.fontAr) ?? FONTS_AR[0]).family }}>كل ألعابك على رف واحد · ٠١٢٣</p>
          <Field label="خط الإنجليزية">
            <select data-nav value={s.fontEn ?? "system"} onChange={(e) => set("fontEn", e.target.value)}>
              {FONTS_EN.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </Field>
          <p className="font-sample" data-no-tr dir="ltr" style={{ fontFamily: (FONTS_EN.find((f) => f.id === s.fontEn) ?? FONTS_EN[0]).family }}>All your games on one shelf · 0123</p>
          <Field label="لون الواجهة">
            <input data-nav type="color" value={s.accentColor} onChange={(e) => set("accentColor", e.target.value)} />
          </Field>
          <Field label="حركة تشغيل اللعبة" hint="حركة القرص مع العلب المجسّمة. زر B يتخطّاها. لون الجهاز وملصقاته من القائمة ← «جهازي».">
            <select data-nav value={s.launchStyle ?? "disc"} onChange={(e) => set("launchStyle", e.target.value as Settings["launchStyle"])}>
              <option value="disc">القرص أو الشريط يدخل الجهاز</option>
              <option value="zoom">العلبة تقترب</option>
              <option value="off">بدون حركة</option>
            </select>
          </Field>
          <Field label={`سرعة الحركة (${s.animationSpeed.toFixed(1)}×)`}>
            <input data-nav type="range" min={0.5} max={2} step={0.1} value={s.animationSpeed} onChange={(e) => set("animationSpeed", Number(e.target.value))} />
          </Field>
          <Toggle label="إظهار مؤشرات الأداء (المعالج، كرت الشاشة، الرام)" checked={s.showPerf} onChange={(v) => set("showPerf", v)} />
          <Toggle label="التشغيل مع بدء ويندوز" checked={s.autostart} onChange={(v) => set("autostart", v)} />
          <Field label="تذكير الراحة" hint="إشعار من Windows بعد هذه المدة من اللعب، ويتكرر بنفس المدة. إذا كان «عدم الإزعاج» مفعّلاً في Windows أثناء الألعاب، يُحفظ الإشعار في مركز الإشعارات بدل ظهوره.">
            <select data-nav value={s.breakMinutes ?? 0} onChange={(e) => set("breakMinutes", Number(e.target.value))}>
              <option value={0}>بدون تذكير</option>
              {[30, 45, 60, 90, 120, 180].map((m) => <option key={m} value={m}>{m < 60 ? `كل ${m} دقيقة` : m % 60 ? `كل ${m / 60} ساعة` : m === 60 ? "كل ساعة" : m === 120 ? "كل ساعتين" : `كل ${m / 60} ساعات`}</option>)}
            </select>
          </Field>
          <Toggle label="التشغيل بملء الشاشة" checked={s.fullscreen} onChange={(v) => set("fullscreen", v)} />
          <HdrSettings games={!!s.hdrGames} onGames={(v) => set("hdrGames", v)} toast={toast} />
          <Toggle label="فحص الألعاب عند تشغيل البرنامج" checked={s.scanOnStart} onChange={(v) => set("scanOnStart", v)} />
          <Toggle label="شاشة المنصات عند التشغيل (PC، Xbox، PS1…PS5…)" checked={s.homeScreen} onChange={(v) => set("homeScreen", v)} />
          <Toggle label="انترو التشغيل (صورة وصوت)" checked={s.intro} onChange={(v) => set("intro", v)} />
          <Toggle label="تصغير ARCADE N&H أثناء اللعب" checked={s.minimizeOnLaunch} onChange={(v) => set("minimizeOnLaunch", v)} />
          <Toggle label="وضع الأداء: يقفل برامج تختارها قبل اللعبة، ويرجّعها بعدها" checked={!!s.boost} onChange={(v) => set("boost", v)} />
          {s.boost && <BoostApps value={s.boostApps ?? []} onChange={(v) => set("boostApps", v)} toast={toast} />}
          <Toggle label="اسأل «من يلعب؟» عند التشغيل (إذا كان هناك أكثر من ملف شخصي)" checked={s.askProfile} onChange={(v) => set("askProfile", v)} />
          <Toggle label="إظهار «يلعب الآن» في Discord" checked={s.discord} onChange={(v) => set("discord", v)} />
          {s.discord && (
            <Field label="Discord Application ID" hint="أنشئ تطبيقاً باسم ARCADE N&H في discord.com/developers ← Applications، وانسخ الـ Application ID هنا. يظهر لأصحابك: يلعب ARCADE N&H، مع اسم اللعبة والمنصة ووقت اللعب.">
              <input data-nav dir="ltr" aria-label="Discord Application ID" value={s.discordAppId} inputMode="numeric"
                onChange={(e) => set("discordAppId", e.target.value.replace(/\D/g, ""))} placeholder="123456789012345678" />
            </Field>
          )}
          <button data-nav className="btn" onClick={() => api.openDataDir()}>فتح مجلد البيانات</button>
          <KeyBindings value={s.keyBindings ?? {}} onChange={(v) => set("keyBindings", v)} />
        </section>
      )}

      {tab === "الشكل والصوت" && (
        <section>
          <Themes s={s} onApply={async (next) => {
            try { const saved = await api.saveSettings(next); setS(saved); onSaved(saved); configureMusic(saved.music, saved.musicVolume, saved.musicStyle); }
            catch (e) { toast(`تعذّر الحفظ: ${e}`, true); }
          }} toast={toast} />
          <Field label="شكل العلب">
            <select data-nav data-autofocus value={s.caseStyle} onChange={(e) => set("caseStyle", e.target.value as Settings["caseStyle"])}>
              <option value="physical">علب حقيقية (مقاس علبة كل منصة: DVD، Blu-ray، CD…)</option>
              <option value="digital">أغلفة رقمية (2:3 مثل Steam)</option>
            </select>
          </Field>
          <Field label="حجم الواجهة" hint="«تلقائي» يكبّر الواجهة في الشاشات الكبيرة (مثل تلفزيون 4K) لتبدو كما في شاشة 1080p.">
            <select data-nav value={s.uiScale ?? 0} onChange={(e) => { const v = Number(e.target.value); set("uiScale", v); api.applyUiScale(v).catch(() => {}); }}>
              <option value={0}>تلقائي</option>
              {[1, 1.25, 1.5, 1.75, 2, 2.5].map((z) => <option key={z} value={z}>{Math.round(z * 100)}%</option>)}
            </select>
          </Field>
          <Field label={`هامش التلفزيون (${s.tvMargin ?? 0})`} hint="إذا كانت أطراف الواجهة مقصوصة في التلفزيون، كبّر الهامش حتى تظهر كاملة.">
            <input data-nav type="range" min={0} max={6} step={0.5} value={s.tvMargin ?? 0}
              onChange={(e) => { const v = Number(e.target.value); set("tvMargin", v); document.documentElement.style.setProperty("--safe", `${v}vmin`); }} />
          </Field>
          <Field label="شكل الرف">
            <select data-nav value={s.shelfLayout} onChange={(e) => set("shelfLayout", e.target.value as ShelfLayout)}>
              {LAYOUTS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </Field>
          <Toggle label="إظهار شريط اسم المنصة أعلى الغلاف" checked={s.showBand} onChange={(v) => set("showBand", v)} />
          <Field label={`وضوح صورة الخلفية (${Math.round(s.bgStrength * 100)}%)`}>
            <input data-nav type="range" min={0} max={1} step={0.05} value={s.bgStrength} onChange={(e) => set("bgStrength", Number(e.target.value))} />
          </Field>
          <Toggle label="أصوات التنقل" checked={s.sounds} onChange={(v) => set("sounds", v)} />
          <Field label="مجموعة الأصوات" hint="اختر مجموعة وستسمعها مباشرة.">
            <div className="chip-row">
              {SOUND_PACKS.map((p) => (
                <button key={p.id} data-nav data-nav-row="sp" className={`chip ${s.soundPack === p.id ? "on" : ""}`}
                  onClick={() => { set("soundPack", p.id as SoundPack); previewPack(p.id); }}>{p.name}</button>
              ))}
            </div>
          </Field>
          <Field label={`مستوى الصوت (${Math.round(s.soundVolume * 100)}%)`}>
            <input data-nav type="range" min={0} max={1} step={0.05} value={s.soundVolume} onChange={(e) => set("soundVolume", Number(e.target.value))} />
          </Field>

          <Toggle label="أصوات العلب (بلاستيك، كرتون، شريط)" checked={s.boxSounds !== false} onChange={(v) => set("boxSounds", v)} />
          <Toggle label="🎵 تشغيل الموسيقى" checked={s.music} onChange={(v) => { set("music", v); configureMusic(v, s.musicVolume, s.musicStyle ?? "platform"); }} />
          <Toggle label="موسيقى اللعبة عند الوقوف عليها" checked={s.gameMusic !== false} onChange={(v) => set("gameMusic", v)} />
          <p className="muted">مقاطع من الموسيقى الرسمية للعبة، تجي من Deezer بالإنترنت (يُرسل له اسم اللعبة فقط). تغيّرها لأي لعبة من إعدادات اللعبة ← «موسيقى اللعبة».</p>
          <Field label="نوع الموسيقى" hint="اختر نوعاً وستسمعه مباشرة.">
            <div className="chip-row">
              {MUSIC_STYLES.map((m) => (
                <button key={m.id} data-nav data-nav-row="ms" className={`chip ${(s.musicStyle ?? "platform") === m.id ? "on" : ""}`}
                  onClick={() => { set("musicStyle", m.id); if (s.music) { configureMusic(true, s.musicVolume, m.id); playMusic("home"); } }}>{m.name}</button>
              ))}
            </div>
          </Field>
          <Field label={`مستوى الموسيقى (${Math.round(s.musicVolume * 100)}%)`}>
            <input data-nav type="range" min={0} max={1} step={0.05} value={s.musicVolume} onChange={(e) => set("musicVolume", Number(e.target.value))} />
          </Field>
          <Toggle label="اهتزاز يد التحكم" checked={s.rumble} onChange={(v) => set("rumble", v)} />
          <Toggle label="إشعار بطارية اليد: عند 20% وعند اكتمال الشحن" checked={s.batteryAlerts} onChange={(v) => set("batteryAlerts", v)} />
          <div className="btn-row">
            <button data-nav data-nav-row="bn" className="btn" onClick={() => api.tryNotice(false)}>تجربة إشعار البطارية المنخفضة</button>
            <button data-nav data-nav-row="bn" className="btn" onClick={() => api.tryNotice(true)}>تجربة إشعار اكتمال الشحن</button>
          </div>
          <Field label="فتح القائمة السريعة من اليد">
            <select data-nav value={s.guideMode ?? "combo"} onChange={(e) => set("guideMode", e.target.value as "combo" | "button" | "both")}>
              <option value="combo">Select + Start معاً</option>
              <option value="button">زر Xbox / PS</option>
              <option value="both">الاثنين</option>
            </select>
          </Field>
          <GameBarToggle toast={toast} />
          <p className="muted small">زر Xbox يفتح شريط ألعاب Windows إذا ما أوقفته من هنا، وزر PS يفتح Steam إذا كان Steam شغالاً (أوقفه من Steam ← الإعدادات ← يد التحكم ← «زر Guide يفتح Steam»). مع «Select + Start» ما يتعارض مع أي قائمة ثانية.</p>
        </section>
      )}

      {tab === "الجوال" && <PhonePage toast={toast} />}
      {tab === "البيانات" && <DataTab toast={toast} />}
      {tab === "التعليمات" && <HelpPages />}
      {tab === "التحديثات" && <UpdateTab url={s.updateUrl} onUrl={(v) => set("updateUrl", v)} toast={toast} />}

      {tab === "المنصات" && (
        <section>
          <p className="muted">اختر المنصات التي يفحصها ARCADE N&H تلقائياً.</p>
          {SCANNERS.map(([k, label]) => (
            <Toggle key={k} label={label} checked={s.scanners[k] !== false} onChange={(v) => set("scanners", { ...s.scanners, [k]: v })} />
          ))}
          <button data-nav className="btn" onClick={async () => { await api.saveSettings(s); onSaved(s); onRescan(); }}>حفظ وإعادة الفحص الآن</button>
        </section>
      )}

      {tab === "المجلدات" && (
        <section>
          <p className="muted">مجلدات ألعابك من خارج المتاجر. عند إضافة مجلد تُضاف كل الألعاب التي بداخله مباشرة، حتى لو كانت داخل مجلدات فرعية، وتُضاف الألعاب الجديدة التي تضعها فيه عند كل فحص. يمكنك أيضاً سحب المجلد وإفلاته على الرف.</p>
          {s.indieFolders.map((f, i) => (
            <div key={f} className="toggle-row">
              <span dir="ltr">{f}</span>
              <button data-nav className="btn" onClick={() => set("indieFolders", s.indieFolders.filter((_, j) => j !== i))}>إزالة</button>
            </div>
          ))}
          <button data-nav className="btn" onClick={async () => {
            const r = await pickFile([], true);
            if (typeof r !== "string") return;
            toast("جارٍ فحص المجلد…");
            try {
              const res = await api.addGamesFolder(r);
              if (!s.indieFolders.includes(r)) set("indieFolders", [...s.indieFolders, r]);
              toast(res.total ? `وُجدت ${gamesCount(res.total)}، والجديد منها ${res.added}` : "لم يُعثر على ألعاب في هذا المجلد", !res.total);
              onEmulatorsChanged(); // reloads the library
            } catch (e) { toast(`تعذّرت إضافة المجلد: ${e}`, true); }
          }}>＋ إضافة مجلد وكل ألعابه</button>
        </section>
      )}

      {tab === "المحاكيات" && <>
        <EmulatorsPage toast={toast} onChanged={onEmulatorsChanged} onDir={async (emulatorsDir) => {
          const saved = await api.saveSettings({ ...settings, emulatorsDir });
          onSaved(saved);
          set("emulatorsDir", emulatorsDir);
        }} />
        <div className="btn-row">
          <button data-nav className="btn" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>{advanced ? "إخفاء الخيارات المتقدمة" : "خيارات متقدمة ومحاكيات ثانية"}</button>
        </div>
        {advanced && <EmulatorTab onChanged={onEmulatorsChanged} toast={toast} />}
        <RetroAccount user={s.raUser ?? ""} apiKey={s.raKey ?? ""} toast={toast}
          onChange={(u, k) => setS((x) => ({ ...x, raUser: u, raKey: k }))} />
        <Toggle label="إشعار وأنا ألعب عند الحصول على إنجاز (ألعاب المحاكيات و Steam)" checked={s.achievementAlerts} onChange={(v) => set("achievementAlerts", v)} />
      </>}

      {tab === "الأغلفة" && (
        <section>
          <Field label="مفتاح SteamGridDB API" hint="من steamgriddb.com ← Preferences ← API. يُستخدم فقط عندما تطلب ذلك.">
            <input data-nav dir="ltr" aria-label="مفتاح SteamGridDB" type="password" value={s.sgdbKey} onChange={(e) => set("sgdbKey", e.target.value)} />
          </Field>
          <Toggle label="جلب الأغلفة والخلفيات تلقائياً من الإنترنت (Steam، libretro، SteamGridDB)" checked={s.autoArt} onChange={(v) => set("autoArt", v)} />
          <p className="muted">ألعاب PC تأخذ غلاف نسختها على PlayStation، وإذا ما لها نسخة تأخذ غلاف Xbox، بالاسم المطابق فقط. وإذا ما لها علبة عندهم يبقى غلاف المتجر الرسمي. ألعاب المحاكيات من مكتبة libretro، وأغلفة PS1 و PS2 برقم السيريال من مكتبة xlenore (يقرأ البرنامج الرقم من ملف اللعبة نفسه)، ومن SteamGridDB إذا أضفت المفتاح. والغلاف الكامل (خلف + جنب + أمام) يجي تلقائياً من GameTDB و LaunchBox حسب اللعبة وجهازها. لتغييره: X على اللعبة ← غلاف كامل. لتغيير غلاف أو خلفية لعبة: اضغط X على اللعبة ← تغيير الغلاف / تغيير الخلفية.</p>
          <p className="muted">أو ضع صوراً في مجلد covers باسم اللعبة (مثل covers/Hollow Knight.png) وسيلتقطها ARCADE N&H تلقائياً.</p>
          <div className="btn-row">
            <button data-nav data-nav-row="cv" className="btn" onClick={async () => { await api.saveSettings(s); onSaved(s); await api.refreshArt(); toast("جارٍ البحث عن أغلفة وخلفيات لكل الألعاب…"); }}>البحث عن الأغلفة الناقصة الآن</button>
            <button data-nav data-nav-row="cv" className="btn" onClick={() => api.openDataDir()}>فتح مجلد البيانات</button>
            <button data-nav data-nav-row="cv" className="btn" onClick={async () => toast(`تم التقاط ${await api.rescanCoverFolder()} غلاف`)}>إعادة فحص مجلد الأغلفة</button>
          </div>
        </section>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

function EmulatorTab({ onChanged, toast }: { onChanged: () => void; toast: Props["toast"] }) {
  const [list, setList] = useState<EmulatorProfile[]>([]);
  const [presets, setPresets] = useState<EmulatorProfile[]>([]);
  const [edit, setEdit] = useState<EmulatorProfile | null>(null);
  const [cores, setCores] = useState<string[]>([]);

  const reload = () => api.listEmulators().then(setList);
  useEffect(() => { reload(); api.emulatorPresets().then(setPresets); }, []);
  useEffect(() => {
    if (edit?.preset === "retroarch" && edit.id) api.retroarchCores(edit.id).then(setCores).catch(() => setCores([]));
  }, [edit?.id, edit?.preset]);

  const blank: EmulatorProfile = { id: 0, name: "محاكي جديد", preset: "custom", exePath: "", argsTemplate: '"{emu}" "{rom}"', romDirs: [], extensions: [], platform: "retro", defaultCore: "", enabled: true };

  const save = async () => {
    if (!edit) return;
    if (!edit.exePath) return toast("حدد ملف exe للمحاكي", true);
    await api.saveEmulator(edit);
    toast("تم حفظ المحاكي. أعد الفحص لإضافة الألعاب.");
    setEdit(null);
    reload();
    onChanged();
  };

  if (edit) {
    const E = edit;
    const set = <K extends keyof EmulatorProfile>(k: K, v: EmulatorProfile[K]) => setEdit({ ...E, [k]: v });
    return (
      <section>
        <Field label="الاسم"><input data-nav data-autofocus aria-label="اسم المحاكي" value={E.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="ملف المحاكي (exe)">
          <div className="inline">
            <input data-nav dir="ltr" aria-label="ملف المحاكي" value={E.exePath} onChange={(e) => set("exePath", e.target.value)} />
            <button data-nav className="btn" onClick={async () => {
              const r = await pickFile([{ name: "exe", extensions: ["exe"] }]);
              if (typeof r !== "string") return;
              set("exePath", r);
              // A custom emulator goes in its console's folder (PCSX2 -> PS2...).
              const guess = consoleOfEmulator(r);
              if (guess && E.platform === "retro") set("platform", guess);
            }}>…</button>
          </div>
        </Field>
        <Field label="قالب أمر التشغيل" hint="المتغيرات: {emu} {rom} {core} {core_path} {emu_dir} {rom_dir} {rom_name}">
          <input data-nav dir="ltr" aria-label="قالب أمر التشغيل" value={E.argsTemplate} onChange={(e) => set("argsTemplate", e.target.value)} />
        </Field>
        <Field label="امتدادات الملفات" hint="مفصولة بفواصل: iso, chd, cso">
          <input data-nav dir="ltr" aria-label="الامتدادات" value={E.extensions.join(", ")} onChange={(e) => set("extensions", e.target.value.split(/[,\s]+/).map((x) => x.replace(/^\./, "").toLowerCase()).filter(Boolean))} />
        </Field>
        <Field label="المنصة">
          <select data-nav value={E.platform} onChange={(e) => set("platform", e.target.value)}>
            {Object.entries(PLATFORMS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
          </select>
        </Field>
        {E.preset === "retroarch" && (
          <Field label="الـ Core الافتراضي" hint="اتركه فارغاً لاختيار الـ Core حسب امتداد الملف">
            {cores.length ? (
              <select data-nav value={E.defaultCore} onChange={(e) => set("defaultCore", e.target.value)}>
                <option value="">(حسب الامتداد)</option>
                {cores.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            ) : (
              <input data-nav dir="ltr" aria-label="Core" value={E.defaultCore} onChange={(e) => set("defaultCore", e.target.value)} placeholder="snes9x" />
            )}
          </Field>
        )}
        <h3>مجلدات الـ ROMs</h3>
        {E.romDirs.map((d, i) => (
          <div key={d} className="toggle-row"><span dir="ltr">{d}</span>
            <button data-nav className="btn" onClick={() => set("romDirs", E.romDirs.filter((_, j) => j !== i))}>إزالة</button>
          </div>
        ))}
        <button data-nav className="btn" onClick={async () => { const r = await pickFile([], true); if (typeof r === "string") set("romDirs", [...E.romDirs, r]); }}>＋ إضافة مجلد ROMs</button>
        <Toggle label="مفعّل" checked={E.enabled} onChange={(v) => set("enabled", v)} />
        <div className="btn-row">
          <SaveButton row="e" onClick={save} label="حفظ المحاكي" />
          <button data-nav data-nav-row="e" className="btn" onClick={() => setEdit(null)}>رجوع</button>
          {E.id > 0 && <button data-nav data-nav-row="e" className="btn danger" onClick={async () => { await api.deleteEmulator(E.id); setEdit(null); reload(); onChanged(); }}>حذف</button>}
        </div>
      </section>
    );
  }

  return (
    <section>
      <p className="muted">ملف تعريف المحاكي = ملف exe + قالب أمر التشغيل + مجلدات الـ ROMs.</p>
      {list.map((e) => (
        <div key={e.id} className="toggle-row">
          <span>{e.name} <small className="muted">({e.romDirs.length} مجلد، {e.extensions.join(", ")})</small></span>
          <button data-nav className="btn" onClick={() => setEdit(e)}>تعديل</button>
        </div>
      ))}
      <h3>إضافة من إعداد جاهز</h3>
      <div className="preset-grid">
        {presets.map((p) => (
          <button key={p.preset} data-nav data-nav-row={`p${Math.floor(presets.indexOf(p) / 3)}`} className="btn" onClick={() => setEdit({ ...p, id: 0 })}>{p.name}</button>
        ))}
        <button data-nav className="btn" onClick={() => setEdit(blank)}>مخصص…</button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------

function UpdateTab({ url, onUrl, toast }: { url: string; onUrl: (v: string) => void; toast: Props["toast"] }) {
  const [showNews, setShowNews] = useState(false);
  const [version, setVersion] = useState("");
  const [state, setState] = useState<"idle" | "checking" | "none" | "available" | "installing">("idle");
  const [found, setFound] = useState("");
  useEffect(() => { api.appVersion().then(setVersion).catch(() => {}); }, []);
  const check = async () => {
    setState("checking");
    try {
      const u = await api.checkUpdate();
      if (u) { setFound(u.version); setState("available"); } else setState("none");
    } catch (e) { setState("idle"); toast(`تعذّر التحقق من التحديثات: ${e}`, true); }
  };
  return (
    <section>
      <p>الإصدار الحالي: <b dir="ltr">{version || "—"}</b></p>
      <p className="muted">يتحقق ARCADE N&H من وجود إصدار جديد عند كل تشغيل، ويظهر لك شريط «تحديث جديد متوفر». التحديث يُنزَّل ويُثبَّت من داخل البرنامج ثم يعيد تشغيله، بدون تحميل المثبّت من جديد. لا يُقبل إلا تحديث موقّع بمفتاح ARCADE N&H.</p>
      <div className="btn-row">
        <button data-nav data-nav-row="u" className="btn primary" disabled={state === "checking" || state === "installing"} onClick={check}>
          {state === "checking" ? "جارٍ التحقق…" : "التحقق من التحديثات"}
        </button>
        {state === "available" && (
          <button data-nav data-nav-row="u" className="btn" onClick={async () => {
            setState("installing");
            try { await api.installUpdate(); } catch (e) { setState("available"); toast(`تعذّر التحديث: ${e}`, true); }
          }}>تثبيت {found}</button>
        )}
      </div>
      {state === "none" && <p className="muted">أنت على أحدث إصدار.</p>}
      {state === "installing" && <p className="muted">جارٍ التنزيل والتثبيت… سيُعاد تشغيل البرنامج.</p>}
      <Field label="رابط ملف التحديثات (latest.json)" hint="اتركه فارغاً لاستخدام الرابط المدمج في البرنامج.">
        <input data-nav dir="ltr" aria-label="رابط التحديثات" value={url} onChange={(e) => onUrl(e.target.value)} placeholder="github.com/Nooh24/zeroraf (الافتراضي)" />
      </Field>
      <div className="btn-row">
        <button data-nav className="btn" onClick={() => setShowNews(true)}>📋 ما الجديد في هذه النسخة</button>
      </div>
      {showNews && <WhatsNew releases={CHANGELOG} onClose={() => setShowNews(false)} />}
      <div className="about">
        <h3 dir="ltr">ARCADE N&H <small className="muted">{APP_VERSION}</small></h3>
        <p dir="ltr" className="muted">© 2026 Nooh24 & KIRA. All rights reserved. · جميع الحقوق محفوظة</p>
        <p dir="ltr" className="muted" data-no-tr>Developed by Nooh24 · KIRA</p>
        <div className="btn-row">
          <button data-nav className="btn" onClick={() => api.openUrl("https://t.me/V3VNL").catch(() => {})}>
            💬 للاقتراحات: تيليجرام <span dir="ltr">@V3VNL</span>
          </button>
        </div>
        <div dir="ltr" className="muted font-credits" data-no-tr>
          <p>Fonts, licensed under the SIL Open Font License 1.1 (openfontlicense.org):</p>
          <p>Cairo © 2009 The Cairo Project Authors · Tajawal © Google Inc. · IBM Plex Sans Arabic © 2019 IBM Corp.</p>
          <p>Inter © 2016 The Inter Project Authors · Poppins © 2020 The Poppins Project Authors · Rajdhani © 2014 Indian Type Foundry</p>
        </div>
        <p className="muted">برنامج مملوك لمطوّريه. يُمنع نسخه أو تعديله أو إعادة توزيعه أو بيعه بدون إذن كتابي. اسم ARCADE N&H وشعاره علامتان لمطوّري البرنامج. أسماء المنصات والألعاب والأغلفة ملك لأصحابها.</p>
        <p dir="ltr" className="muted">github.com/Nooh24/zeroraf</p>
      </div>
    </section>
  );
}

/** Backup / restore, and Steam's play time. */
function DataTab({ toast }: { toast: (msg: string, error?: boolean) => void }) {
  const [busy, setBusy] = useState("");
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);

  const backup = async () => {
    const day = new Date().toISOString().slice(0, 10);
    let dest: string | null = null;
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      dest = await save({ defaultPath: `ARCADE-NH-backup-${day}.zip`, filters: [{ name: "ZIP", extensions: ["zip"] }] });
    } catch { dest = null; }
    if (!dest) return;
    setBusy("backup");
    try {
      const bytes = await api.backupCreate(dest);
      toast(`تم حفظ النسخة الاحتياطية (${(bytes / 1024 ** 2).toFixed(1)} MB)`);
    } catch (e) { toast(`تعذّر حفظ النسخة: ${e}`, true); }
    setBusy("");
  };
  const chooseRestore = async () => {
    const r = await pickFile([{ name: "ZIP", extensions: ["zip"] }]);
    if (typeof r === "string") setConfirmRestore(r);
  };
  const restore = async () => {
    if (!confirmRestore) return;
    setBusy("restore");
    try { await api.backupRestore(confirmRestore); } // ARCADE N&H restarts
    catch (e) { toast(String(e), true); setBusy(""); setConfirmRestore(null); }
  };
  const steam = async () => {
    setBusy("steam");
    try {
      const n = await api.importSteamPlaytime();
      toast(n ? `تم تحديث وقت لعب ${gamesCount(n)} من Steam` : "وقت اللعب محدّث، لا يوجد جديد من Steam");
    } catch (e) { toast(String(e), true); }
    setBusy("");
  };

  return (
    <section>
      <h3>النسخ الاحتياطي</h3>
      <p className="muted">ملف واحد فيه المكتبة والإعدادات والملفات الشخصية ووقت اللعب والأغلفة والخلفيات والصور. احفظه خارج الجهاز، واستعده بعد الفرمتة أو في جهاز جديد.</p>
      <div className="btn-row">
        <button data-nav data-nav-row="bk" className="btn" disabled={!!busy} onClick={backup}>{busy === "backup" ? "جارٍ الحفظ…" : "💾 حفظ نسخة احتياطية"}</button>
        <button data-nav data-nav-row="bk" className="btn" disabled={!!busy} onClick={chooseRestore}>♻ استعادة نسخة</button>
      </div>
      {confirmRestore && (
        <div className="confirm-box">
          <p>ستُستبدل كل بيانات ARCADE N&H الحالية بما في النسخة، ثم يُعاد تشغيل البرنامج. متأكد؟</p>
          <div className="btn-row">
            <button data-nav data-nav-row="rc" className="btn danger" disabled={busy === "restore"} onClick={restore}>نعم، استعد النسخة</button>
            <button data-nav data-nav-row="rc" className="btn" onClick={() => setConfirmRestore(null)}>إلغاء</button>
          </div>
        </div>
      )}
      <h3>وقت اللعب من Steam</h3>
      <p className="muted">يأخذ الساعات التي سجّلها Steam لألعابك ويضيفها للملف الشخصي الحالي. إذا كان الوقت في ARCADE N&H أكبر يبقى كما هو.</p>
      <button data-nav className="btn" disabled={!!busy} onClick={steam}>{busy === "steam" ? "جارٍ القراءة…" : "⏱ سحب وقت اللعب من Steam"}</button>
    </section>
  );
}

/** Saved looks: apply in one press, save the current look, delete. */
function Themes({ s, onApply, toast }: { s: Settings; onApply: (next: Settings) => void; toast: (msg: string, error?: boolean) => void }) {
  const [name, setName] = useState("");
  const mine = s.themes ?? [];
  const saveCurrent = () => {
    const n = name.trim();
    if (!n) { toast("اكتب اسماً للثيم", true); return; }
    const themes = [...mine.filter((t) => t.name !== n), { name: n, look: lookOf(s) }];
    onApply({ ...s, themes });
    setName("");
    toast(`تم حفظ الثيم «${n}»`);
  };
  return (
    <div className="themes">
      <h3>الثيمات</h3>
      <div className="chip-row">
        {BUILT_IN.map((t) => (
          <button key={t.name} data-nav data-nav-row="th1" className={`chip theme-chip ${isActive(s, t) ? "on" : ""}`}
            style={{ ["--c" as string]: t.look.accentColor }} onClick={() => onApply(applyLook(s, t.look))}>{t.name}</button>
        ))}
      </div>
      {mine.length > 0 && (
        <div className="chip-row">
          {mine.map((t) => (
            <span key={t.name} className="theme-mine">
              <button data-nav data-nav-row="th2" className={`chip theme-chip ${isActive(s, t) ? "on" : ""}`}
                style={{ ["--c" as string]: t.look.accentColor }} onClick={() => onApply(applyLook(s, t.look))}>{t.name}</button>
              <button data-nav data-nav-row="th2" className="chip theme-del" aria-label={`حذف ${t.name}`}
                onClick={() => onApply({ ...s, themes: mine.filter((x) => x.name !== t.name) })}>✕</button>
            </span>
          ))}
        </div>
      )}
      <div className="btn-row">
        <input data-nav data-nav-row="th3" className="theme-name" placeholder="اسم الثيم الجديد" value={name} maxLength={30}
          onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveCurrent(); }} />
        <button data-nav data-nav-row="th3" className="btn" onClick={saveCurrent}>💾 حفظ الشكل الحالي كثيم</button>
      </div>
      <p className="muted">الثيم يحفظ اللون والخط والأصوات والموسيقى وشكل الرف وشاشة المنصات وتخصيص المجلدات.</p>
    </div>
  );
}

/** Windows' own switch: does the Xbox button open the Game Bar? */
/** Windows HDR: for every game, and the switch itself. */
function HdrSettings({ games, onGames, toast }: { games: boolean; onGames: (v: boolean) => void; toast: (msg: string, error?: boolean) => void }) {
  const [hdr, setHdr] = useState<HdrState | null>(null);
  useEffect(() => { api.hdrState().then(setHdr).catch(() => setHdr(null)); }, []);
  if (!hdr) return null;
  if (!hdr.supported) return <p className="muted small">HDR: شاشتك الحالية ما تدعم HDR، أو الدعم مقفل من إعدادات العرض في ويندوز.</p>;
  return <>
    <Toggle label="تشغيل HDR تلقائياً مع الألعاب (ويرجع مثل ما كان بعد اللعب)" checked={games} onChange={onGames} />
    <Toggle label="HDR في ويندوز الآن" checked={hdr.on} onChange={async (v) => {
      try { setHdr(await api.setHdr(v)); } catch (e) { toast(`تعذّر التغيير: ${e}`, true); }
    }} />
  </>;
}

function GameBarToggle({ toast }: { toast: (msg: string, error?: boolean) => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { api.gamebarButton().then(setOn).catch(() => setOn(null)); }, []);
  if (on === null) return null;
  return (
    <Toggle label="زر Xbox يفتح شريط ألعاب Windows (Game Bar)" checked={on} onChange={async (v) => {
      try { await api.setGamebarButton(v); setOn(v); toast(v ? "شريط ألعاب Windows يرجع لزر Xbox" : "زر Xbox ما يفتح شريط ألعاب Windows بعد الآن"); }
      catch (e) { toast(`تعذّر التغيير: ${e}`, true); }
    }} />
  );
}

/** The console an emulator runs, from its program name (custom emulators). */
export function consoleOfEmulator(exe: string): string | null {
  const n = exe.split(/[\\/]/).pop()!.toLowerCase();
  const rules: [RegExp, string][] = [
    [/pcsx2|aethersx2|nethersx2/, "ps2"], [/rpcs3/, "ps3"], [/shadps4|spine|fpps4/, "ps4"],
    [/duckstation|epsxe|pcsx|mednafen|beetle/, "ps1"], [/ppsspp/, "psp"], [/vita3k/, "vita"],
    [/ryujinx|yuzu|suyu|sudachi|citron|torzu/, "switch"], [/cemu|decaf/, "wiiu"], [/dolphin/, "gamecube"],
    [/xenia/, "x360"], [/xemu|cxbx/, "xboxog"], [/citra|lime3ds|azahar|panda3ds/, "3ds"], [/melonds|desmume|nogba/, "nds"],
    [/mgba|visualboy|vba/, "gba"], [/snes9x|bsnes|higan|zsnes/, "snes"], [/project64|mupen|simple64|rmg|ares/, "n64"],
    [/fceux|nestopia|mesen/, "nes"], [/redream|flycast|demul|nulldc/, "dreamcast"], [/kega|gens|blastem/, "genesis"],
    [/ssf|yabause|kronos/, "saturn"],
  ];
  return rules.find(([re]) => re.test(n))?.[1] ?? null;
}

const KEY_ACTIONS: [Action, string][] = [
  ["x", "إعدادات اللعبة / الإعدادات"], ["y", "التفاصيل / الملفات الشخصية"], ["select", "بحث / إحصائيات"],
  ["start", "القائمة"], ["guide", "القائمة السريعة"], ["lb", "قفز لليسار"], ["rb", "قفز لليمين"],
  ["lt", "10 ألعاب لليسار"], ["rt", "10 ألعاب لليمين"], ["r3", "عرض العلبة / وش ألعب؟"], ["l3", "التخصيص"],
];

/** Keyboard keys: press a button, then the new key. */
function KeyBindings({ value, onChange }: { value: Partial<Record<Action, string>>; onChange: (v: Partial<Record<Action, string>>) => void }) {
  const [waiting, setWaiting] = useState<Action | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const onKey = (e: KeyboardEvent) => {
      // Caught before the app's own keys, so the press does nothing else.
      e.preventDefault();
      e.stopImmediatePropagation();
      const k = e.key.toLowerCase();
      if (k === "escape") { setWaiting(null); return; }
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", "enter", "backspace"].includes(k)) return;
      // A key moves from the button that had it.
      const next: Partial<Record<Action, string>> = {};
      for (const [a, key] of Object.entries(value)) if (key !== k) next[a as Action] = key;
      for (const [a, key] of Object.entries(DEFAULT_KEYS)) if (key === k && a !== waiting && !value[a as Action]) next[a as Action] = "";
      next[waiting] = k;
      onChange(next);
      setWaiting(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [waiting, value, onChange]);

  const shown = (a: Action) => {
    const k = value[a] ?? DEFAULT_KEYS[a];
    return k ? keyName(k) : "—";
  };
  return (
    <div className="keybinds">
      <h3>أزرار الكيبورد</h3>
      <p className="muted small">الأسهم وEnter وEsc تعمل دائماً. اضغط على زر ثم اضغط المفتاح الجديد (Esc للإلغاء).</p>
      <div className="keybind-grid">
        {KEY_ACTIONS.map(([a, label]) => (
          <button key={a} data-nav data-nav-row={`kb${KEY_ACTIONS.findIndex((x) => x[0] === a) >> 1}`} className={`keybind ${waiting === a ? "waiting" : ""}`}
            onClick={() => setWaiting(waiting === a ? null : a)}>
            <span>{label}</span>
            <kbd className="glyph key">{waiting === a ? "…" : shown(a)}</kbd>
          </button>
        ))}
      </div>
      {Object.keys(value).length > 0 && <button data-nav className="btn small" onClick={() => onChange({})}>المفاتيح الأصلية</button>}
    </div>
  );
}

/** RetroAchievements account: achievements of emulator games. */
function RetroAccount({ user, apiKey, onChange, toast }: {
  user: string; apiKey: string; onChange: (user: string, key: string) => void; toast: (m: string, e?: boolean) => void;
}) {
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    try { toast(`✓ الحساب صحيح: ${await api.raCheck(user, apiKey)}`); }
    catch (e) { toast(String(e), true); }
    finally { setChecking(false); }
  };
  return (
    <section>
      <h3>إنجازات المحاكيات (RetroAchievements)</h3>
      <p className="muted">تظهر إنجازات ألعاب المحاكيات في صفحة الساعات والإنجازات تحت الرف، من حسابك في retroachievements.org. فعّل الإنجازات وسجّل دخولك داخل المحاكي نفسه (RetroArch، PCSX2، DuckStation، PPSSPP، Dolphin…)، ثم اكتب هنا اسمك ومفتاح Web API من صفحة الإعدادات في الموقع.</p>
      <Field label="اسم المستخدم">
        <input data-nav dir="ltr" aria-label="اسم مستخدم RetroAchievements" value={user} onChange={(e) => onChange(e.target.value, apiKey)} />
      </Field>
      <Field label="مفتاح Web API" hint="retroachievements.org ← Settings ← Keys. يبقى على جهازك ولا يُرسل إلا لموقع RetroAchievements.">
        <input data-nav dir="ltr" type="password" aria-label="مفتاح RetroAchievements" value={apiKey} onChange={(e) => onChange(user, e.target.value)} />
      </Field>
      <div className="btn-row">
        <button data-nav data-nav-row="ra" className="btn" disabled={!user.trim() || !apiKey.trim() || checking} onClick={check}>{checking ? "جارٍ التحقق…" : "تحقق من الحساب"}</button>
        <button data-nav data-nav-row="ra" className="btn" onClick={() => api.openUrl("https://retroachievements.org/settings").catch(() => {})}>فتح صفحة المفتاح</button>
      </div>
    </section>
  );
}
