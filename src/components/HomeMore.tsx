// The page below the platform screen: on the left every settings page (one
// press opens it); on the right the controllers with their batteries, the
// themes, and the credits.
//
// Controller: up / down move within a column, left / right switch columns,
// up at the top (or B) goes back up to the folders.

import { useEffect, useRef, useState } from "react";
import type { Profile, Settings } from "../types";
import { Avatar } from "./Avatar";
import { IGNORED, useActions } from "../input/input";
import { TABS, type Tab } from "./AppSettings";
import { BUILT_IN, applyLook, isActive } from "../lib/themes";
import { PadBatteryOne, usePadBatteries } from "./PadBattery";
import { SLIDE_MS } from "./Levels";
import { play } from "../lib/sound";

const TAB_ICONS: Record<Tab, string> = {
  "عام": "⚙", "الشكل والصوت": "🎨", "المنصات": "🧩", "المجلدات": "📁", "المحاكيات": "🕹",
  "الأغلفة": "🖼", "الجوال": "📱", "البيانات": "💾", "التحديثات": "⟳", "التعليمات": "?",
};

interface Props {
  settings: Settings;
  active: boolean;
  onUp: () => void;
  onOpenSettings: (t: Tab) => void;
  onApply: (s: Settings) => void;
  profile: Profile | null;
  onProfiles: () => void;
  onPadTest: () => void;
  onFeedback: () => void;
  onQuit: () => void;
  onNewTheme: () => void;
}

export function HomeMore({ settings, active, onUp, onOpenSettings, onApply, profile, onProfiles, onPadTest, onFeedback, onQuit, onNewTheme }: Props) {
  const pads = usePadBatteries();
  const themes = [...BUILT_IN, ...(settings.themes ?? [])];
  // col 0 = settings (left), col 1 = themes (right).
  const [col, setCol] = useState(0);
  const [row, setRow] = useState(0);
  const since = useRef(0);
  useEffect(() => { if (active) { since.current = performance.now(); setCol(0); setRow(0); } }, [active]);
  // Right column: profile, controller test, music, feedback, close the app, the themes, then "new theme".
  const EXTRA = 5;
  const len = col === 0 ? TABS.length : themes.length + EXTRA + 1;
  const r = Math.min(row, len - 1);
  const toggleMusic = () => onApply({ ...settings, music: !settings.music });

  const activate = () => {
    if (col === 0) onOpenSettings(TABS[r]);
    else if (r === 0) onProfiles();
    else if (r === 1) onPadTest();
    else if (r === 2) toggleMusic();
    else if (r === 3) onFeedback();
    else if (r === 4) onQuit();
    else if (r === themes.length + EXTRA) onNewTheme();
    else { onApply(applyLook(settings, themes[r - EXTRA].look)); play("select"); }
  };

  useActions((a) => {
    if (a !== "guide" && a !== "start" && performance.now() - since.current < SLIDE_MS) return IGNORED;
    switch (a) {
      case "up": if (r === 0) return onUp(); setRow(r - 1); return;
      case "down": if (r >= len - 1) return IGNORED; setRow(r + 1); return;
      case "left": if (col === 0) return IGNORED; setCol(0); setRow(Math.min(r, TABS.length - 1)); return;
      case "right": if (col === 1) return IGNORED; setCol(1); setRow(Math.min(r, themes.length + EXTRA)); return;
      case "a": return activate();
      case "b": return onUp();
      case "guide": case "start": return false;
      default: return IGNORED;
    }
  }, active, 0);

  // Keep the focused line in view (long lists on short screens).
  useEffect(() => {
    if (active) document.querySelector(".home-more .focused")?.scrollIntoView({ block: "nearest" });
  }, [active, col, r, themes.length]);

  const focus = (c: number, n: number) => (active && col === c && r === n ? "focused" : "");

  return (
    <div className="home-more" dir="ltr">
      <section className="more-box more-settings" dir="rtl">
        <h3>الإعدادات</h3>
        <div className="more-list">
          {TABS.map((t, n) => (
            <button key={t} className={`more-item ${focus(0, n)}`} tabIndex={-1}
              onMouseEnter={() => { setCol(0); setRow(n); }} onClick={() => onOpenSettings(t)}>
              <span className="more-icon" aria-hidden>{TAB_ICONS[t]}</span>{t}<span className="more-go" aria-hidden>‹</span>
            </button>
          ))}
        </div>
      </section>

      <section className="more-side" dir="rtl">
        <div className="more-box more-me">
          <button className={`more-item more-profile ${focus(1, 0)}`} tabIndex={-1}
            onMouseEnter={() => { setCol(1); setRow(0); }} onClick={onProfiles}>
            {profile && <Avatar profile={profile} small />}
            <span className="more-profile-text"><small>الملف الشخصي</small><b><bdi>{profile?.name ?? "—"}</bdi></b></span>
            <span className="more-go" aria-hidden>‹</span>
          </button>
          <button className={`more-item ${focus(1, 1)}`} tabIndex={-1}
            onMouseEnter={() => { setCol(1); setRow(1); }} onClick={onPadTest}>
            <span className="more-icon" aria-hidden>🎮</span>فحص يد التحكم<span className="more-go" aria-hidden>‹</span>
          </button>
          <button className={`more-item ${focus(1, 2)}`} tabIndex={-1}
            onMouseEnter={() => { setCol(1); setRow(2); }} onClick={toggleMusic}>
            <span className="more-icon" aria-hidden>{settings.music ? "🎵" : "🔇"}</span>
            الموسيقى
            <span className={`more-switch ${settings.music ? "on" : ""}`} aria-hidden><i /></span>
          </button>
          <button className={`more-item ${focus(1, 3)}`} tabIndex={-1}
            onMouseEnter={() => { setCol(1); setRow(3); }} onClick={onFeedback}>
            <span className="more-icon" aria-hidden>✉</span>أرسل ملاحظة أو اقتراح<span className="more-go" aria-hidden>‹</span>
          </button>
          <button className={`more-item ${focus(1, 4)}`} tabIndex={-1}
            onMouseEnter={() => { setCol(1); setRow(4); }} onClick={onQuit}>
            <span className="more-icon" aria-hidden>⏻</span>إغلاق البرنامج<span className="more-go" aria-hidden>‹</span>
          </button>
        </div>
        {pads.length > 0 && (
          <div className="more-box more-pads-box">
            <h3>يدات التحكم</h3>
            <div className="more-pads">{pads.map((b, n) => <PadBatteryOne key={b.id ?? n} b={b} n={pads.length > 1 ? n + 1 : undefined} />)}</div>
          </div>
        )}
        <div className="more-box more-themes-box">
          <h3>الثيمات</h3>
          <div className="more-themes">
            {themes.map((t, n) => (
              <button key={t.name} className={`more-theme ${focus(1, n + EXTRA)} ${isActive(settings, t) ? "on" : ""}`} tabIndex={-1}
                style={{ ["--c" as string]: t.look.accentColor ?? settings.accentColor }}
                onMouseEnter={() => { setCol(1); setRow(n + EXTRA); }} onClick={() => { onApply(applyLook(settings, t.look)); play("select"); }}>
                <i aria-hidden />{t.name}
              </button>
            ))}
          </div>
          <button className={`more-theme new ${focus(1, themes.length + EXTRA)}`} tabIndex={-1}
            onMouseEnter={() => { setCol(1); setRow(themes.length + EXTRA); }} onClick={onNewTheme}>
            <i aria-hidden>＋</i>تخصيص ثيم جديد
          </button>
        </div>
        <div className="more-credits" dir="ltr" data-no-tr>
          <b>ARCADE N&H</b> · by Nooh24 · KIRA
        </div>
      </section>
    </div>
  );
}
