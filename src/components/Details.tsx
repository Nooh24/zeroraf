// Details screen (Y / △): everything known about the focused game.

import type { Game } from "../types";
import { Dialog } from "./Dialog";
import { GameCase } from "./GameCase";
import { platformInfo, sourceLabel } from "../lib/platforms";
import { formatBytes, formatDate, formatPlaytime } from "../lib/color";
import { gameBadges } from "./Chrome";
import { stars, statusInfo } from "../lib/status";

interface Props {
  game: Game;
  mergedFrom: Game[];
  onClose: () => void;
  onLaunch: () => void;
  onToggleFavorite: () => void;
  onSettings: () => void;
  onViewCase: () => void;
  caseStyle: "physical" | "digital";
  showBand: boolean;
}

export function Details({ game, mergedFrom, onClose, onLaunch, onToggleFavorite, onSettings, onViewCase, caseStyle, showBand }: Props) {
  const rows: [string, string][] = [
    ["المنصة", platformInfo(game.platform).label],
    ["المصدر", [game.source, ...mergedFrom.map((g) => g.source)].map(sourceLabel).join("، ")],
    ["وقت اللعب", formatPlaytime(game.playtime)],
    ["الحالة", statusInfo(game.status)?.label ?? ""],
    ["تقييمي", stars(game.rating)],
    ["آخر تشغيل", formatDate(game.lastPlayed)],
    ["تاريخ الإضافة", formatDate(game.addedAt)],
    ["حجم التثبيت", formatBytes(game.installSize) || "غير معروف"],
    ["المنطقة", game.region],
    ["رقم اللعبة", game.serial],
    ["مجلد التثبيت", game.installDir],
    ["ملف التشغيل", game.romPath || game.launchTarget],
    ["الوسوم", game.tags.join("، ")],
  ];
  return (
    <Dialog title="تفاصيل اللعبة" onClose={onClose} wide>
      <div className="details">
        <div className="details-case" onClick={onViewCase} title="عرض العلبة من كل الجهات"><GameCase whole game={game} hi caseStyle={caseStyle} showBand={showBand} /></div>
        <div className="details-body">
          <h1 dir="auto">{game.title}</h1>
          <div className="game-meta">{gameBadges(game).map((b) => <span key={b} className="badge">{b}</span>)}</div>
          <dl className="details-grid">
            {rows.filter(([, v]) => v).map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd dir="auto">{v}</dd></div>
            ))}
          </dl>
          <div className="btn-row">
            <button data-nav data-nav-row="d" data-autofocus className="btn primary" onClick={onLaunch}>▶ تشغيل</button>
            <button data-nav data-nav-row="d" className="btn" onClick={onToggleFavorite}>{game.favorite ? "★ إزالة من المفضلة" : "☆ إضافة للمفضلة"}</button>
            <button data-nav data-nav-row="d" className="btn" onClick={onSettings}>⚙ إعدادات اللعبة</button>
            <button data-nav data-nav-row="d" className="btn" onClick={onViewCase}>🔄 عرض العلبة</button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
