// The emulators page (Settings -> Emulators): one line per emulator, with
// everything it needs on it: download, choose the games folder, open, update,
// remove. The detailed profile editor stays behind "advanced".

import { useCallback, useEffect, useRef, useState } from "react";
import type { EmulatorCard, EmulatorProfile, EmulatorsPageInfo } from "../types";
import { api, onEvent } from "../api";
import { platformInfo } from "../lib/platforms";
import { pickFile } from "../lib/files";

/** What the player brings from their own console. */
const NEEDS: Record<string, string> = {
  bios: "يحتاج ملف BIOS من جهازك الأصلي",
  firmware: "يحتاج نظام الجهاز من موقع Sony الرسمي",
};
const PHASES: Record<string, string> = { find: "جارٍ البحث عن آخر نسخة…", download: "جارٍ التنزيل…", unpack: "جارٍ فك الملفات…", cores: "جارٍ تنزيل الأجهزة…" };

interface Props {
  toast: (msg: string, error?: boolean) => void;
  /** The library changed: read it again. */
  onChanged: () => void;
  /** Keep a new download place (saved at once). */
  onDir: (dir: string) => Promise<void>;
}

export function EmulatorsPage({ toast, onChanged, onDir }: Props) {
  const [page, setPage] = useState<EmulatorsPageInfo | null>(null);
  const [progress, setProgress] = useState<{ preset: string; phase: string; done: number } | null>(null);
  const [asking, setAsking] = useState<string | null>(null); // removal being confirmed
  const alive = useRef(true);
  const reload = useCallback(() => api.emulatorsPage().then((p) => { if (alive.current) setPage(p); }).catch((e) => toast(String(e), true)), [toast]);
  useEffect(() => {
    alive.current = true;
    reload();
    const off = onEvent<{ preset: string; phase: string; done: number }>("emu-progress", (p) => {
      if (p.phase === "end") { setProgress(null); reload(); } else setProgress(p);
    });
    return () => { alive.current = false; off.then((f) => f()); };
  }, [reload]);

  // The buttons of a line change with its state: keep the controller's focus on that line.
  const list = useRef<HTMLDivElement>(null);
  const last = useRef<string | null>(null);
  useEffect(() => {
    const at = document.activeElement;
    if (!last.current || (at && at !== document.body && !(at as HTMLButtonElement).disabled)) return;
    const all = [...(list.current?.querySelectorAll<HTMLButtonElement>(`[data-emu="${last.current}"] button:not(:disabled)`) ?? [])];
    (all.find((b) => b.hasAttribute("data-autofocus")) ?? all[0])?.focus();
  });

  if (!page) return <section><p className="muted">جارٍ التحميل…</p></section>;
  const busy = progress?.preset ?? page.cards.find((c) => c.downloading)?.preset ?? null;

  const download = async (c: EmulatorCard) => {
    setProgress({ preset: c.preset, phase: "find", done: 0 });
    try {
      const fresh = await api.downloadEmulator(c.preset);
      toast(!fresh ? `${c.name}: عندك آخر نسخة` : c.ready ? `${c.name}: تم التحديث` : `${c.name} جاهز. اختر مجلد ألعابه`);
      onChanged();
    } catch (e) { toast(`${c.name}: ${e}`, String(e) !== "أُلغي التنزيل"); }
    setProgress(null);
    reload();
  };
  const keep = async (p: EmulatorProfile) => { await api.saveEmulator(p); await reload(); onChanged(); };
  const pickGames = async (c: EmulatorCard) => {
    const dir = await pickFile([], true);
    if (typeof dir !== "string" || !c.profile) return;
    try {
      if (!c.profile.romDirs.includes(dir)) await keep({ ...c.profile, romDirs: [...c.profile.romDirs, dir] });
      toast("جارٍ فحص المجلد…");
      const r = await api.scanAll();
      const n = r.found[`emu:${c.profile.id}`];
      toast(n === undefined ? "اكتمل الفحص" : n ? `${c.name}: عدد الألعاب ${n}` : "لم يُعثر على ألعاب في هذا المجلد", n === 0);
      onChanged();
    } catch (e) { toast(String(e), true); }
  };
  const pickExe = async (c: EmulatorCard) => {
    const exe = await pickFile([{ name: "exe", extensions: ["exe"] }]);
    if (typeof exe !== "string") return;
    try {
      const preset = (await api.emulatorPresets()).find((p) => p.preset === c.preset);
      const base = c.profile ?? preset;
      // Another emulator had been put here: its name and console go with it.
      const own = c.wrong && preset ? { name: preset.name, platform: preset.platform } : {};
      if (base) await keep({ ...base, ...own, exePath: exe, enabled: true });
      if (c.wrong) { await api.scanAll(); await reload(); onChanged(); }
    } catch (e) { toast(String(e), true); }
  };
  const remove = async (c: EmulatorCard) => {
    setAsking(null);
    try { await api.removeEmulator(c.profile!.id); toast(`${c.name}: انتقل إلى سلة المحذوفات`); onChanged(); }
    catch (e) { toast(String(e), true); }
    reload();
  };
  const changeDir = async (dir?: string) => {
    const d = dir ?? (await pickFile([], true));
    if (typeof d !== "string") return;
    try { await onDir(d); await reload(); } catch (e) { toast(String(e), true); }
  };

  const line = (c: EmulatorCard) => {
    const info = platformInfo(c.console);
    const row = `emu-${c.preset}`;
    const now = progress?.preset === c.preset ? progress : null;
    const dirs = c.profile?.romDirs.length ?? 0;
    return (
      <div key={c.preset} data-emu={c.preset} onFocus={() => { last.current = c.preset; }} className={`emu-line ${c.ready ? "ready" : ""}`}>
        <span className="emu-console" style={{ background: info.color, color: info.text }} dir="ltr">{info.label}</span>
        <div className="emu-text">
          <b dir="ltr" data-no-tr>{c.name}</b>
          {asking === c.preset ? <small className="warn">ينتقل مجلده لسلة المحذوفات، ومعه أي حفظات داخله. ألعابك ما تنلمس.</small>
            : busy === c.preset ? <small>{PHASES[now?.phase ?? "find"] ?? ""}{now && now.phase !== "find" ? <span dir="ltr"> {Math.round(now.done * 100)}%</span> : null}</small>
            : c.wrong ? <small className="warn">{`الملف المختار هنا هو ${c.wrong}، وما يشغّل ألعاب ${info.label}. اختر ملف ${c.name}`}</small>
            : c.ready ? <small>{dirs ? <>✓ جاهز · <span>مجلدات الألعاب: {dirs}</span></> : "✓ مثبّت. باقي تختار مجلد ألعابه"}{c.version && <span dir="ltr" data-no-tr> · {c.version}</span>}</small>
            : <small>{NEEDS[c.needs] ?? "جاهز للتنزيل"}</small>}
          {busy === c.preset && <div className="emu-bar"><i style={{ transform: `scaleX(${now && now.phase !== "find" ? now.done : 0.02})` }} /></div>}
        </div>
        <div className="emu-actions">
          {asking === c.preset ? <>
            <button data-nav data-nav-row={row} className="btn danger" onClick={() => remove(c)}>احذف المحاكي</button>
            <button data-nav data-autofocus data-nav-row={row} className="btn" onClick={() => setAsking(null)}>لا</button>
          </> : busy === c.preset ? (
            <button data-nav data-nav-row={row} className="btn" onClick={() => api.cancelEmulatorDownload()}>إلغاء</button>
          ) : c.wrong ? <>
            <button data-nav data-nav-row={row} className="btn primary" onClick={() => pickExe(c)}>اختر ملف المحاكي</button>
            <button data-nav data-nav-row={row} className="btn" onClick={() => pickGames(c)}>＋ مجلد ألعاب</button>
          </> : c.ready ? <>
            <button data-nav data-nav-row={row} className={`btn ${dirs ? "" : "primary"}`} onClick={() => pickGames(c)}>{dirs ? "＋ مجلد ألعاب" : "📁 اختر مجلد الألعاب"}</button>
            <button data-nav data-nav-row={row} className="btn" onClick={() => api.openEmulator(c.profile!.id).catch((e) => toast(String(e), true))}>فتح</button>
            {c.managed && <button data-nav data-nav-row={row} className="btn" disabled={!!busy} onClick={() => download(c)}>تحديث</button>}
            {c.managed && <button data-nav data-nav-row={row} className="btn danger" disabled={!!busy} onClick={() => setAsking(c.preset)}>حذف</button>}
          </> : <>
            <button data-nav data-nav-row={row} className="btn primary" disabled={!!busy} onClick={() => download(c)}>⬇ تنزيل</button>
            <button data-nav data-nav-row={row} className="btn" onClick={() => pickExe(c)}>عندي من قبل</button>
          </>}
        </div>
      </div>
    );
  };

  return (
    <section className="emu-page">
      <p className="muted">نزّل المحاكي، اختر مجلد ألعابك، وتطلع ألعابك على الرف. التنزيل من الموقع الرسمي لكل محاكي.</p>
      {page.noRuntime && (
        <div className="emu-note">
          <span>أغلب المحاكيات تحتاج مكتبة Visual C++ من Microsoft، وهي مو موجودة في جهازك.</span>
          <button data-nav className="btn" onClick={() => api.openUrl("https://aka.ms/vs/17/release/vc_redist.x64.exe").catch((e) => toast(String(e), true))}>تنزيلها من Microsoft</button>
        </div>
      )}
      <div className="emu-list" ref={list}>{page.cards.map(line)}</div>
      <div className="toggle-row">
        <span>مكان التنزيل: <small className="muted" dir="ltr" data-no-tr>{page.dir}</small></span>
        <button data-nav className="btn" disabled={!!busy} onClick={() => changeDir()}>تغيير</button>
      </div>
    </section>
  );
}
