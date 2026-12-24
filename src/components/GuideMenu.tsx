// The Guide / Home button menu: back to the game, close the game, open
// ZERORAF, and the PC's power options. Anything that ends something asks once
// more before doing it.

import { useEffect, useState } from "react";
import type { Game } from "../types";
import { api, type HdrState } from "../api";
import { Dialog } from "./Dialog";

type Confirm = null | "close" | "quit" | "sleep" | "restart" | "shutdown";

interface Props {
  game: Game | undefined; // the running game, if any
  onClose: () => void;
  /** Stay in ZERORAF while the game keeps running. */
  onOpenZeroraf: () => void;
  /** Kids lock on: nothing here leaves the app or turns the PC off. */
  locked: boolean;
  /** Turn the kids lock on or off (off asks for the parent PIN). */
  onToggleLock: () => void;
  toast: (msg: string, error?: boolean) => void;
  /** Open straight on "Close the app?" (the platform screen's lower page). */
  askQuit?: boolean;
}

const ASK: Record<Exclude<Confirm, null>, string> = {
  close: "إغلاق اللعبة؟ أي تقدّم غير محفوظ قد يضيع.",
  quit: "إغلاق ARCADE N&H؟",
  sleep: "وضع الجهاز في وضع السكون؟",
  restart: "إعادة تشغيل الجهاز الآن؟",
  shutdown: "إيقاف تشغيل الجهاز الآن؟",
};

export function GuideMenu({ game, onClose, onOpenZeroraf, toast, locked, onToggleLock, askQuit }: Props) {
  const [confirm, setConfirm] = useState<Confirm>(askQuit && !locked ? "quit" : null);

  const [hdr, setHdr] = useState<HdrState | null>(null);
  useEffect(() => { api.hdrState().then(setHdr).catch(() => {}); }, []);
  const toggleHdr = async () => {
    try { setHdr(await api.setHdr(!hdr!.on)); } catch (e) { toast(`تعذّر التغيير: ${e}`, true); }
  };

  const run = async (c: Exclude<Confirm, null>) => {
    try {
      if (c === "close") {
        await api.closeGame(game!.id);
        toast("جارٍ إغلاق اللعبة…");
      } else if (c === "quit") await api.quitApp();
      else await api.power(c);
      onClose();
    } catch (e) { toast(String(e), true); setConfirm(null); }
  };

  if (confirm) {
    // Asked from the lower page: "no" goes straight back there.
    const back = askQuit ? onClose : () => setConfirm(null);
    return (
      <Dialog title="تأكيد" onClose={back} className="guide-menu">
        <p className="guide-ask">{ASK[confirm]}</p>
        <div className="menu-section">
          <button data-nav data-autofocus className="menu-btn" onClick={back}>لا، رجوع</button>
          <button data-nav className="menu-btn danger" onClick={() => run(confirm)}>نعم</button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title={game ? game.title : "القائمة السريعة"} onClose={onClose} className="guide-menu">
      <div className="menu-section">
        {game && <>
          <button data-nav data-autofocus className="menu-btn" onClick={() => { api.minimizeWindow().catch(() => {}); onClose(); }}>▶ الرجوع للعبة</button>
          <button data-nav className="menu-btn" onClick={onOpenZeroraf}>🏠 تصفح ARCADE N&H واللعبة شغالة</button>
          <button data-nav className="menu-btn danger" onClick={() => setConfirm("close")}>✕ إغلاق اللعبة</button>
        </>}
        {!game && <button data-nav data-autofocus className="menu-btn" onClick={onClose}>↩ رجوع</button>}
      </div>
      {locked ? (
        <div className="menu-section">
          <p className="guide-lock">🔒 قفل الأطفال مفعّل: الخروج من البرنامج وإطفاء الجهاز مقفلة.</p>
          <button data-nav className="menu-btn" onClick={onToggleLock}>🔓 فتح القفل</button>
        </div>
      ) : <>
        <div className="menu-section">
          <button data-nav className="menu-btn" onClick={onToggleLock}>🔒 قفل الأطفال (L3 + R3)</button>
          <button data-nav className="menu-btn danger" onClick={() => setConfirm("quit")}>✕ إغلاق ARCADE N&H</button>
        </div>
        <h4 className="guide-sub">الجهاز</h4>
        <div className="menu-section">
          {hdr?.supported && <button data-nav className="menu-btn" onClick={toggleHdr}>{hdr.on ? "☀ إيقاف HDR" : "☀ تشغيل HDR"}</button>}
          <button data-nav className="menu-btn" onClick={() => setConfirm("sleep")}>🌙 سكون</button>
          <button data-nav className="menu-btn" onClick={() => setConfirm("restart")}>🔄 إعادة التشغيل</button>
          <button data-nav className="menu-btn danger" onClick={() => setConfirm("shutdown")}>⏻ إيقاف التشغيل</button>
        </div>
      </>}
    </Dialog>
  );
}
