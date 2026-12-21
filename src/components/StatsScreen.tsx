// Play statistics of the current profile: totals, the last 14 days, the most
// played games and platforms.

import { useEffect, useState } from "react";
import type { Stats } from "../types";
import { api } from "../api";
import { Dialog } from "./Dialog";
import { platformInfo } from "../lib/platforms";

interface Props {
  profileName: string;
  onClose: () => void;
}

function hours(secs: number): string {
  if (secs <= 0) return "0";
  const h = secs / 3600;
  if (h < 1) return `${Math.max(1, Math.round(secs / 60))} د`;
  return h < 10 ? `${h.toFixed(1)} س` : `${Math.round(h)} س`;
}

const DAY_NAMES = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];

export function StatsScreen({ profileName, onClose }: Props) {
  const [s, setS] = useState<Stats | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    api.getStats(Math.floor(d.getTime() / 1000)).then(setS).catch((e) => setErr(String(e)));
  }, []);

  const maxDay = Math.max(1, ...(s?.days.map((d) => d.secs) ?? [1]));
  const maxGame = Math.max(1, ...(s?.topGames.map((g) => g.secs) ?? [1]));
  const totalPlat = Math.max(1, (s?.topPlatforms ?? []).reduce((a, p) => a + p.secs, 0));

  return (
    <Dialog title={`إحصائيات اللعب · ${profileName}`} onClose={onClose} wide>
      {err && <p className="muted">{err}</p>}
      {!s ? <div className="spinner" /> : (
        <div className="stats">
          <div className="stat-cards">
            <Card label="هذا الأسبوع" value={hours(s.weekSecs)} />
            <Card label="آخر 30 يوماً" value={hours(s.monthSecs)} />
            <Card label="المجموع" value={hours(s.totalSecs)} />
            <Card label="ألعاب لعبتها" value={String(s.gamesPlayed)} />
            <Card label="جلسات لعب" value={String(s.sessions)} />
          </div>

          <section>
            <h3>آخر 14 يوماً</h3>
            <div className="day-bars" dir="ltr">
              {s.days.map((d) => {
                const date = new Date(d.start * 1000);
                return (
                  <div key={d.start} className="day" title={`${date.toLocaleDateString()} · ${hours(d.secs)}`}>
                    <div className="day-bar"><span style={{ height: `${(d.secs / maxDay) * 100}%` }} /></div>
                    <small>{DAY_NAMES[date.getDay()].slice(0, 2)}</small>
                  </div>
                );
              })}
            </div>
            {s.sessions === 0 && <p className="muted">تُسجَّل الجلسات من هذا الإصدار فصاعداً، فيمتلئ الرسم مع اللعب.</p>}
          </section>

          <div className="stats-cols">
            <section>
              <h3>أكثر الألعاب لعباً</h3>
              {s.topGames.length === 0 ? <p className="muted">لا يوجد وقت لعب بعد.</p> : (
                <ol className="rank">
                  {s.topGames.map((g) => (
                    <li key={g.id}>
                      <span className="rank-title" dir="auto">{g.title}</span>
                      <span className="rank-bar"><span style={{ width: `${(g.secs / maxGame) * 100}%` }} /></span>
                      <span className="rank-val">{hours(g.secs)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <section>
              <h3>المنصات</h3>
              {s.topPlatforms.length === 0 ? <p className="muted">—</p> : (
                <ol className="rank">
                  {s.topPlatforms.map((p) => (
                    <li key={p.platform}>
                      <span className="rank-title">{platformInfo(p.platform).label}</span>
                      <span className="rank-bar"><span style={{ width: `${(p.secs / totalPlat) * 100}%`, background: platformInfo(p.platform).color }} /></span>
                      <span className="rank-val">{Math.round((p.secs / totalPlat) * 100)}%</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function Card({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat-card">
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}
