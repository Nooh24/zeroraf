// The page below the shelf: the focused game's hours (in ZERORAF and in its
// own launcher), when it was last played, and its achievements as the
// launcher keeps them on this PC (Steam; see extras.rs).

import { useEffect, useRef, useState } from "react";
import type { Achievement, Game, GameExtras } from "../types";
import { api } from "../api";
import { formatDate, formatPlaytime } from "../lib/color";
import { IGNORED, useActions } from "../input/input";
import { SLIDE_MS } from "./Levels";

const cache = new Map<number, GameExtras>();
/** Forget a game's figures (it was just played: hours and unlocks changed). */
export function forgetExtras(id: number) { cache.delete(id); }

export function useGameExtras(game: Game | undefined, active: boolean) {
  const [data, setData] = useState<GameExtras | null>(() => (game ? cache.get(game.id) ?? null : null));
  useEffect(() => {
    if (!game) { setData(null); return; }
    const hit = cache.get(game.id);
    setData(hit ?? null);
    if (hit || !active) return;
    let alive = true;
    // A short wait, so scrolling through the shelf reads nothing.
    const t = setTimeout(() => {
      api.gameExtras(game.id)
        .then((x) => { cache.set(game.id, x); if (alive) setData(x); })
        .catch(() => { if (alive) setData({ launcher: "", launcherMinutes: null, launcherLastPlayed: null, achievements: null }); });
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [game?.id, active]); // eslint-disable-line react-hooks/exhaustive-deps
  return data;
}

interface Props {
  game: Game;
  /** This page is the one showing (takes the controller). */
  active: boolean;
  onUp: () => void;
}

export function GameExtrasPage({ game, active, onUp }: Props) {
  // Read only once you go down to this page.
  const data = useGameExtras(game, active);
  const scroller = useRef<HTMLDivElement>(null);
  // Input is ignored while the page slides in (a held stick does not carry on).
  const since = useRef(0);
  useEffect(() => { if (active) since.current = performance.now(); }, [active]);

  useActions((a) => {
    if (a !== "guide" && a !== "start" && performance.now() - since.current < SLIDE_MS) return IGNORED;
    const el = scroller.current;
    switch (a) {
      case "up":
        if (el && el.scrollTop > 4) { el.scrollBy({ top: -220, behavior: "smooth" }); return; }
        return onUp();
      case "down":
        if (el && el.scrollTop + el.clientHeight < el.scrollHeight - 4) { el.scrollBy({ top: 220, behavior: "smooth" }); return; }
        return IGNORED;
      case "b": return onUp();
      case "guide": case "start": return false; // the menus still open
      default: return IGNORED;
    }
  }, active, 0);

  useEffect(() => { if (!active) scroller.current?.scrollTo({ top: 0 }); }, [active]);

  const ach = data?.achievements;
  const pct = ach ? Math.round((ach.achieved / ach.total) * 100) : 0;
  const unlocked = ach?.list.filter((x) => x.achieved) ?? [];
  const locked = ach?.list.filter((x) => !x.achieved) ?? [];
  const lastPlayed = Math.max(game.lastPlayed, data?.launcherLastPlayed ?? 0);

  return (
    <div className="extras" dir="rtl" ref={scroller}>
      <div className="extras-inner">
        <h2 className="extras-title">{game.title}</h2>

        <div className="extras-stats">
          <Stat label="اللعب في ARCADE N&H" value={formatPlaytime(game.playtime)} />
          {data?.launcherMinutes != null && <Stat label={`اللعب في ${data.launcher}`} value={formatPlaytime(data.launcherMinutes * 60)} />}
          <Stat label="آخر مرة" value={lastPlayed ? formatDate(lastPlayed) : "لم تُلعب بعد"} />
          {ach && <Stat label="الإنجازات" value={`${ach.achieved} / ${ach.total}`} />}
        </div>

        {!data ? (
          <p className="muted extras-note">جارٍ القراءة…</p>
        ) : ach ? (
          <>
            <div className="ach-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ width: `${pct}%` }} />
              <span>{pct}%</span>
            </div>
            {unlocked.length > 0 && <>
              <h3 className="extras-h">آخر ما فتحته</h3>
              <div className="ach-grid">{unlocked.map((x) => <AchCard key={x.id} a={x} />)}</div>
            </>}
            {locked.length > 0 && <>
              <h3 className="extras-h">التالي</h3>
              <div className="ach-grid">{locked.map((x) => <AchCard key={x.id} a={x} />)}</div>
            </>}
            {ach.list.length < ach.total && (
              <p className="muted extras-note">يحفظ {data.launcher} على جهازك جزءاً من القائمة فقط، والقائمة الكاملة في صفحة اللعبة داخل {data.launcher}.</p>
            )}
          </>
        ) : (
          <p className="muted extras-note">{noAchievements(game, data)}</p>
        )}
      </div>
    </div>
  );
}

function noAchievements(game: Game, data: GameExtras): string {
  if (data.launcher === "Steam") return "لا توجد إنجازات محفوظة لهذه اللعبة. إن كان لها إنجازات، افتح صفحتها في Steam مرة واحدة وستظهر هنا.";
  if (data.launcher === "RetroAchievements") return "لم تُلعب هذه اللعبة بحسابك في RetroAchievements بعد، أو اسمها هناك مختلف.";
  if (data.launcher) return `${data.launcher} لا يحفظ الإنجازات على جهازك، لذلك تظهر هنا الساعات فقط.`;
  if (game.source.startsWith("emu:")) return "لإنجازات ألعاب المحاكيات: اربط حسابك في RetroAchievements من الإعدادات ← المحاكيات، وفعّل الإنجازات داخل المحاكي نفسه.";
  if (game.source === "steam" || game.source === "gog") return "لم يُعثر على بيانات المنصة على هذا الجهاز.";
  return "هذه المنصة تحفظ الساعات والإنجازات على الإنترنت فقط، فيظهر هنا ما سجّله ARCADE N&H.";
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="extras-stat">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

function AchCard({ a }: { a: Achievement }) {
  return (
    <div className={`ach ${a.achieved ? "got" : "locked"}`}>
      {a.image ? <img src={a.image} alt="" loading="lazy" draggable={false} /> : <div className="ach-img-blank" aria-hidden>★</div>}
      <div className="ach-text">
        <b>{a.name}</b>
        {a.description && <span>{a.description}</span>}
        <small>
          {a.achieved && a.unlockedAt ? formatDate(a.unlockedAt) : ""}
          {a.rarity > 0 && <>{a.achieved && a.unlockedAt ? " · " : ""}يملكه {a.rarity.toFixed(1)}% من اللاعبين</>}
        </small>
      </div>
    </div>
  );
}
