// A generated "game case": plastic frame + optional coloured platform band on
// top + the cover. Its width follows the case style: the real box shape of the
// platform ("physical") or the 2:3 store-art look ("digital").
// Games without a cover get a generated one (gradient from the game's icon
// colours with the title written on it).
// The case is a real 3D box: spine (platform colour + title), opening edge,
// top, bottom and back faces give it its thickness when it turns.

import { memo, useState } from "react";
import type { Game } from "../types";
import { fileUrl } from "../api";
import { caseBand } from "../lib/platforms";
import { useBoxRatio } from "../lib/boxShape";
import { fallbackColors } from "../lib/color";

interface Props {
  game: Game;
  hi?: boolean; // use the 1000px cover (focused case)
  caseStyle: "physical" | "digital";
  showBand: boolean;
}

export const GameCase = memo(function GameCase({ game, hi, caseStyle, showBand: band }: Props) {
  // A scan of the real box already has its platform strip.
  const showBand = band && !game.boxScan;
  const p = caseBand(game);
  const src = fileUrl(hi ? game.coverFull ?? game.coverThumb : game.coverThumb ?? game.coverFull, game.updatedAt);
  const [failed, setFailed] = useState<string | null>(null);
  const showImg = src && failed !== src;
  const ratio = useBoxRatio(game, caseStyle);

  return (
    <div className={`case ${showBand ? "" : "no-band"}`} style={{ "--ar": ratio } as React.CSSProperties}>
      {showBand && (
        <div className="case-band" style={{ background: p.color, color: p.text }}>
          <span>{p.label}</span>
        </div>
      )}
      <div className="case-cover">
        {showImg ? (
          <img src={src} alt="" draggable={false} decoding="async" onError={() => setFailed(src)} />
        ) : (
          <GeneratedCover game={game} />
        )}
        <div className="case-sheen" />
      </div>
      <CaseDepth game={game} band={p.color} bandText={p.text} />
    </div>
  );
});

/** The sides of the box (drawn behind the front, so the case has thickness). */
function CaseDepth({ game, band, bandText }: { game: Game; band: string; bandText: string }) {
  return (
    <div className="case-depth" aria-hidden>
      {game.coverSpine ? (
        <i className="cd-spine art" style={{ backgroundImage: `url("${fileUrl(game.coverSpine, game.updatedAt)}")` }} />
      ) : (
        <i className="cd-spine">
          <b style={{ background: band, color: bandText }} />
          <span dir="auto">{game.title}</span>
        </i>
      )}
      <i className="cd-edge" />
      <i className="cd-top" />
      <i className="cd-bottom" />
      <i className="cd-back" />
    </div>
  );
}

/**
 * Back of the box: the user's back-cover image, or a generated one built from
 * the game's background, title and library info.
 */
export const BackCase = memo(function BackCase({ game, caseStyle, showBand: band }: Omit<Props, "hi">) {
  const showBand = band && !game.boxScan && !game.coverSpine;
  const p = caseBand(game);
  const src = fileUrl(game.coverBack ?? null, game.updatedAt);
  const [failed, setFailed] = useState<string | null>(null);
  const ratio = useBoxRatio(game, caseStyle);
  return (
    <div className={`case case-back ${showBand ? "" : "no-band"}`} style={{ "--ar": ratio } as React.CSSProperties}>
      {showBand && (
        <div className="case-band" style={{ background: p.color, color: p.text }}>
          <span>{p.label}</span>
        </div>
      )}
      <div className="case-cover">
        {src && failed !== src ? (
          <img src={src} alt="" draggable={false} decoding="async" onError={() => setFailed(src)} />
        ) : (
          <GeneratedBack game={game} />
        )}
        <div className="case-sheen" />
      </div>
    </div>
  );
});

function GeneratedBack({ game }: { game: Game }) {
  const [a, b] = game.colors.length >= 2 ? game.colors : fallbackColors(game.title);
  const bg = fileUrl(game.background, game.updatedAt);
  const cover = fileUrl(game.coverThumb ?? game.coverFull, game.updatedAt);
  const p = caseBand(game);
  const hours = game.playtime >= 3600 ? `${Math.floor(game.playtime / 3600)} ساعة لعب` : game.playtime > 0 ? `${Math.max(1, Math.round(game.playtime / 60))} دقيقة لعب` : "لم تُلعب بعد";
  const facts = [p.label, game.region, game.serial, hours].filter(Boolean);
  // Stable pseudo-barcode from the title.
  const bars = Array.from(game.title + game.id).map((ch, i) => 1 + ((ch.charCodeAt(0) * (i + 7)) % 4));
  return (
    <div className="gen-back" style={{ background: `linear-gradient(170deg, ${b} 0%, #07090d 75%)` }}>
      <div className="gb-hero" style={bg ? { backgroundImage: `url("${bg}")` } : { background: `linear-gradient(135deg, ${a}, ${b})` }} />
      <div className="gb-body">
        <div className="gb-title" dir="auto">{game.title}</div>
        <div className="gb-shots">
          {[0, 1, 2].map((i) => (
            <div key={i} className="gb-shot" style={(bg || cover) ? { backgroundImage: `url("${bg ?? cover}")`, backgroundPosition: `${15 + i * 35}% ${30 + i * 20}%` } : { background: a }} />
          ))}
        </div>
        <ul className="gb-facts">{facts.map((f) => <li key={f} dir="auto">{f}</li>)}</ul>
      </div>
      <div className="gb-foot" dir="ltr">
        <div className="gb-barcode">{bars.map((w, i) => <i key={i} style={{ width: w }} />)}</div>
        <span>ARCADE N&H</span>
      </div>
    </div>
  );
}

function GeneratedCover({ game }: { game: Game }) {
  const [a, b] = game.colors.length >= 2 ? game.colors : fallbackColors(game.title);
  const p = caseBand(game);
  return (
    <div className="gen-cover" style={{ background: `linear-gradient(160deg, ${a} 0%, ${b} 100%)` }}>
      <div className="gen-pattern" />
      <div className="gen-title" dir="auto">{game.title}</div>
      <div className="gen-platform">{p.label}</div>
    </div>
  );
}
