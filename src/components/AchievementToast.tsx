// "New achievement!" — shown when you come back from a game, for each
// achievement unlocked during that session (compared with the list read when
// the game started). The app is behind the game while you play, so it shows
// them as soon as you are back.

import { useEffect, useState } from "react";
import type { Achievement } from "../types";
import { play } from "../lib/sound";
import { rumble } from "../lib/rumble";

export function AchievementToast({ game, items, onDone }: { game: string; items: Achievement[]; onDone: () => void }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (i >= items.length) { onDone(); return; }
    play("launch");
    rumble("land");
    const t = setTimeout(() => setI((n) => n + 1), 4200);
    return () => clearTimeout(t);
  }, [i, items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const a = items[i];
  if (!a) return null;
  return (
    <div className="ach-toast" key={i} onClick={() => setI((n) => n + 1)}>
      <div className="ach-toast-badge">
        {a.image ? <img src={a.image} alt="" draggable={false} /> : <span>🏆</span>}
        <i className="ach-toast-ring" />
      </div>
      <div className="ach-toast-text">
        <small>🏆 إنجاز جديد! {items.length > 1 ? <span dir="ltr">{i + 1} / {items.length}</span> : null}</small>
        <b dir="auto">{a.name}</b>
        <span dir="auto">{a.description || game}</span>
      </div>
    </div>
  );
}
