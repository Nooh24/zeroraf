// The Guide / Home button menu: back to the game, close the game, open
// ZERORAF, and the PC's power options. Anything that ends something asks once
// more before doing it.

import { useState } from "react";
import type { Game } from "../types";
import { api } from "../api";
import { Dialog } from "./Dialog";

type Confirm = null | "close" | "sleep" | "restart" | "shutdown";

interface Props {
  game: Game | undefined; // the running game, if any
  onClose: () => void;
  /** Stay in ZERORAF while the game keeps running. */
  onOpenZeroraf: () => void;
  toast: (msg: string, error?: boolean) => void;
}

const ASK: Record<Exclude<Confirm, null>, string> = {
  close: "إغلاق اللعبة؟ أي تقدّم غير محفوظ قد يضيع.",
  sleep: "وضع الجهاز في وضع السكون؟",
  restart: "إعادة تشغيل الجهاز الآن؟",
  shutdown: "إيقاف تشغيل الجهاز الآن؟",
};

export function GuideMenu({ game, onClose, onOpenZeroraf, toast }: Props) {
  const [confirm, setConfirm] = useState<Confirm>(null);

  const run = async (c: Exclude<Confirm, null>) => {
    try {
      if (c === "close") {
        await api.closeGame(game!.id);
        toast("جارٍ إغلاق اللعبة…");
      } else await api.power(c);
      onClose();
    } catch (e) { toast(String(e), true); setConfirm(null); }
  };

  if (confirm) {
    return (
      <Dialog title="تأكيد" onClose={() => setConfirm(null)} className="guide-menu">
        <p className="guide-ask">{ASK[confirm]}</p>
        <div className="menu-section">
          <button data-nav data-autofocus className="menu-btn" onClick={() => setConfirm(null)}>لا، رجوع</button>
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
          <button data-nav className="menu-btn" onClick={onOpenZeroraf}>🏠 تصفح ZERORAF واللعبة شغالة</button>
          <button data-nav className="menu-btn danger" onClick={() => setConfirm("close")}>✕ إغلاق اللعبة</button>
        </>}
        {!game && <button data-nav data-autofocus className="menu-btn" onClick={onClose}>↩ رجوع</button>}
      </div>
      <h4 className="guide-sub">الجهاز</h4>
      <div className="menu-section">
        <button data-nav className="menu-btn" onClick={() => setConfirm("sleep")}>🌙 سكون</button>
        <button data-nav className="menu-btn" onClick={() => setConfirm("restart")}>🔄 إعادة التشغيل</button>
        <button data-nav className="menu-btn danger" onClick={() => setConfirm("shutdown")}>⏻ إيقاف التشغيل</button>
      </div>
    </Dialog>
  );
}
