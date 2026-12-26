// What is inside the box: a disc or a cartridge, drawn from the game's own
// cover (nothing official is copied), and the printed inside of the lid.

import type { Game } from "../types";
import { fileUrl } from "../api";
import { caseBand } from "../lib/platforms";
import { fallbackColors, formatBytes, formatPlaytime } from "../lib/color";

type Kind = "disc" | "mini" | "cart" | "card";

/** Console → what its games came on. PC and the disc consoles: a disc. */
const KIND: Record<string, Kind> = {
  gamecube: "mini", psp: "mini",
  switch: "card", vita: "card", nds: "card", "3ds": "card",
  nes: "cart", snes: "cart", n64: "cart", genesis: "cart", gba: "cart", gb: "cart", retro: "cart",
};
/** Cartridge: width and height (share of the case height), and its plastic. */
const CART: Record<string, [number, number, string]> = {
  nes: [0.5, 0.55, "#8d8c89"], snes: [0.6, 0.4, "#b4b2b8"], n64: [0.52, 0.36, "#56585c"], genesis: [0.55, 0.36, "#1d1e21"],
  gba: [0.46, 0.28, "#3c3a48"], gb: [0.4, 0.45, "#9b9aa0"], retro: [0.52, 0.42, "#4b4a4d"],
  switch: [0.2, 0.28, "#26272b"], vita: [0.2, 0.28, "#22242c"], nds: [0.26, 0.28, "#2c2d31"], "3ds": [0.26, 0.28, "#c9cbd0"],
};

export const mediaKind = (g: Game): Kind => KIND[g.platform] ?? "disc";
export const isDisc = (g: Game) => ["disc", "mini"].includes(mediaKind(g));

/** Size of the disc or cartridge in a case of width W and height H. */
export function mediaSize(g: Game, W: number, H: number): { w: number; h: number; t: number } {
  const kind = mediaKind(g);
  if (kind === "disc" || kind === "mini") {
    const d = Math.min(W, H) * (kind === "mini" ? 0.6 : 0.86);
    return { w: d, h: d, t: Math.max(2, H * 0.005) };
  }
  const [w, h] = CART[g.platform] ?? CART.retro;
  const fit = Math.min(1, (W * 0.84) / (w * H));
  return { w: w * H * fit, h: h * H * fit, t: H * (kind === "card" ? 0.014 : 0.045) };
}

export function CaseMedia({ game, W, H }: { game: Game; W: number; H: number }) {
  const { w, h, t } = mediaSize(game, W, H);
  const p = caseBand(game);
  const [a, b] = game.colors.length >= 2 ? game.colors : fallbackColors(game.title);
  const cover = fileUrl(game.coverFull ?? game.coverThumb, game.updatedAt);
  const art: React.CSSProperties = cover ? { backgroundImage: `url("${cover}")` } : { background: `linear-gradient(150deg, ${a}, ${b})` };
  const style = { width: w, height: h, "--m": `${w}px`, "--mh": `${h}px`, "--c1": a, "--c2": b } as React.CSSProperties;

  if (isDisc(game)) {
    return (
      <div className={`media disc ${game.platform === "ps1" ? "dark" : ""}`} style={style}>
        <div className="m-face" style={{ transform: `translateZ(${t / 2}px)` }}>
          <div className="disc-print" style={art} />
          <div className="disc-shade" />
          <div className="disc-text top" dir="auto" data-no-tr>{game.title}</div>
          <div className="disc-text low"><span style={{ background: p.color, color: p.text }}>{p.label}</span></div>
          <div className="disc-hub" />
          <div className="disc-shine" />
        </div>
        <div className="m-face disc-data" style={{ transform: `rotateY(180deg) translateZ(${t / 2}px)` }}>
          <div className="disc-hub" />
          <div className="disc-shine" />
        </div>
      </div>
    );
  }
  const plastic = (CART[game.platform] ?? CART.retro)[2];
  const side = (tr: string, sw: number, sh: number, key: string) => (
    <div key={key} className="m-side" style={{ width: sw, height: sh, left: (w - sw) / 2, top: (h - sh) / 2, transform: tr }} />
  );
  return (
    <div className={`media cart ${mediaKind(game)}`} style={{ ...style, "--plastic": plastic } as React.CSSProperties}>
      <div className="m-face" style={{ transform: `translateZ(${t / 2}px)` }}>
        <div className="cart-ribs" />
        <div className="cart-label" style={art}>
          <div className="cart-strip" style={{ background: p.color, color: p.text }}>{p.label}</div>
          <div className="cart-title" dir="auto" data-no-tr>{game.title}</div>
        </div>
      </div>
      <div className="m-face cart-back" style={{ transform: `rotateY(180deg) translateZ(${t / 2}px)` }}>
        <div className="cart-plate" />
        <div className="cart-pins">{Array.from({ length: 12 }, (_, i) => <i key={i} />)}</div>
      </div>
      {side(`rotateY(90deg) translateZ(${w / 2}px)`, t, h, "r")}
      {side(`rotateY(-90deg) translateZ(${w / 2}px)`, t, h, "l")}
      {side(`rotateX(90deg) translateZ(${h / 2}px)`, w, t, "t")}
      {side(`rotateX(-90deg) translateZ(${h / 2}px)`, w, t, "b")}
    </div>
  );
}

/** The inside of the lid: the sheet behind the clear plastic, with the game's facts. */
export function LidInside({ game }: { game: Game }) {
  const [a, b] = game.colors.length >= 2 ? game.colors : fallbackColors(game.title);
  const art = fileUrl(game.background ?? game.coverFull ?? game.coverThumb, game.updatedAt);
  const facts = [
    caseBand(game).label,
    game.playtime > 0 ? formatPlaytime(game.playtime) : "",
    game.installSize > 0 ? formatBytes(game.installSize) : "",
    "★".repeat(game.rating ?? 0),
  ].filter(Boolean);
  return (
    <div className="lid-in">
      <div className={`lid-sheet ${game.background ? "" : "soft"}`} style={art ? { backgroundImage: `url("${art}")` } : { background: `linear-gradient(200deg, ${a}, ${b})` }} />
      <div className="lid-text">
        <b dir="auto" data-no-tr>{game.title}</b>
        <span>{facts.map((f) => <i key={f} dir="auto">{f}</i>)}</span>
      </div>
      <em className="lid-clip one" /><em className="lid-clip two" />
    </div>
  );
}

/** The tray: art under the clear plastic, and the place the disc or cartridge sits in. */
export function Tray({ game, W, H }: { game: Game; W: number; H: number }) {
  const { w, h } = mediaSize(game, W, H);
  const [a, b] = game.colors.length >= 2 ? game.colors : fallbackColors(game.title);
  const cover = fileUrl(game.coverFull ?? game.coverThumb, game.updatedAt);
  return (
    <div className="tray">
      <div className="tray-art" style={cover ? { backgroundImage: `url("${cover}")` } : { background: `linear-gradient(150deg, ${a}, ${b})` }} />
      <div className={`tray-seat ${isDisc(game) ? "round" : ""}`} style={{ width: w * 1.05, height: h * 1.05 }}>
        {isDisc(game) && <i />}
      </div>
    </div>
  );
}
