// What is inside the box: the game's own disc or cartridge (a cut-out picture
// of the real one), or one drawn from its cover until there is a picture.

import { useEffect, useState } from "react";
import type { Game } from "../types";
import { fileUrl } from "../api";
import { fallbackColors } from "../lib/color";
import { boxOf, boxPlatform } from "../lib/boxes";

type Kind = "disc" | "mini" | "cart" | "card";

/** Console → what its games came on. PC and the disc consoles: a disc. */
const KIND: Record<string, Kind> = {
  gamecube: "mini", psp: "mini",
  switch: "card", switch2: "card", vita: "card", nds: "card", "3ds": "card",
  nes: "cart", snes: "cart", n64: "cart", genesis: "cart", gba: "cart", gb: "cart", retro: "cart",
};
/** Cartridge: width and height (share of the case height), and its plastic. */
const CART: Record<string, [number, number, string]> = {
  nes: [0.5, 0.55, "#8d8c89"], snes: [0.6, 0.4, "#b4b2b8"], n64: [0.52, 0.36, "#56585c"], genesis: [0.55, 0.36, "#1d1e21"],
  gba: [0.46, 0.28, "#3c3a48"], gb: [0.4, 0.45, "#9b9aa0"], retro: [0.52, 0.42, "#4b4a4d"],
  switch: [0.2, 0.28, "#26272b"], switch2: [0.2, 0.28, "#d3121c"], vita: [0.2, 0.28, "#22242c"], nds: [0.26, 0.28, "#2c2d31"], "3ds": [0.26, 0.28, "#c9cbd0"],
};

export const mediaKind = (g: Game): Kind => KIND[boxPlatform(g)] ?? "disc";
export const isDisc = (g: Game) => ["disc", "mini"].includes(mediaKind(g));

/** Width / height of a picture, once it has loaded. */
const shapes = new Map<string, number>();
function shapeOf(src: string | null | undefined) { return src ? shapes.get(src) : undefined; }
export function useShape(src: string | null | undefined): number | undefined {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!src || shapes.has(src)) return;
    let alive = true;
    const img = new Image();
    img.onload = () => { if (img.naturalHeight) { shapes.set(src, img.naturalWidth / img.naturalHeight); if (alive) redraw((n) => n + 1); } };
    img.src = src;
    return () => { alive = false; };
  }, [src]);
  return shapeOf(src);
}

const discSrc = (g: Game) => fileUrl(g.discArt ?? null, g.updatedAt);
/** A cut-out has see-through corners; anything else is only a label. */
const isCutout = (g: Game) => /\.png($|\?)/i.test(g.discArt ?? "");
/** The picture is of another box's kind: a round disc (as wide as it is high)
    where a card goes, or a cartridge where a disc goes (a PSP one has its shell). */
const isStray = (g: Game) => {
  const shape = isCutout(g) ? shapeOf(discSrc(g)) : undefined;
  if (!shape) return false;
  const off = Math.abs(shape - 1);
  return isDisc(g) ? boxPlatform(g) !== "psp" && off > 0.1 : off < 0.02;
};

/** Size of the disc or cartridge in a case of width W and height H. */
export function mediaSize(g: Game, W: number, H: number): { w: number; h: number; t: number } {
  const kind = mediaKind(g);
  if (kind === "disc" || kind === "mini") {
    const d = kind === "mini" ? Math.min(W, H) * 0.6 : boxOf(g).type === "jewel" ? Math.min(W * 0.86, H * 0.9) : Math.min(W, H) * 0.88;
    return { w: d, h: d, t: Math.max(2, H * 0.005) };
  }
  let [w, h] = CART[boxPlatform(g)] ?? CART.retro;
  // The real one keeps its own shape.
  const shape = isCutout(g) && !isStray(g) ? shapeOf(discSrc(g)) : undefined;
  if (shape) { const area = w * h; h = Math.sqrt(area / shape); w = h * shape; }
  const fit = Math.min(1, (W * 0.84) / (w * H));
  return { w: w * H * fit, h: h * H * fit, t: H * (kind === "card" ? 0.014 : 0.045) };
}

/** Where it sits in the tray, from the middle. */
export function mediaSeat(g: Game, W: number, H: number): { x: number; y: number } {
  const type = boxOf(g).type;
  if (type === "jewel") return { x: W * 0.045, y: 0 };
  if (type === "card") return { x: 0, y: -H * 0.17 };
  return { x: 0, y: 0 };
}

export function CaseMedia({ game, W, H }: { game: Game; W: number; H: number }) {
  const picture = discSrc(game);
  useShape(picture);
  const real = isStray(game) ? null : picture;
  const { w, h, t } = mediaSize(game, W, H);
  const [a, b] = game.colors.length >= 2 ? game.colors : fallbackColors(game.title);
  const cover = real ?? fileUrl(game.coverFull ?? game.coverThumb, game.updatedAt);
  const art: React.CSSProperties = cover ? { backgroundImage: `url("${cover}")` } : { background: `linear-gradient(150deg, ${a}, ${b})` };
  const style = { width: w, height: h, "--m": `${w}px`, "--mh": `${h}px`, "--c1": a, "--c2": b } as React.CSSProperties;

  if (isDisc(game)) {
    // A PSP disc is in its own shell: not round.
    const shelled = boxPlatform(game) === "psp" && !!real;
    return (
      <div className={`media disc ${boxPlatform(game) === "ps1" ? "dark" : ""} ${shelled ? "shelled" : ""}`} style={style}>
        <div className="m-face" style={{ transform: `translateZ(${t / 2}px)` }}>
          {real ? <div className="disc-real" style={art} /> : <><div className="disc-print" style={art} /><div className="disc-hub" /></>}
          {!shelled && <div className="disc-shine" />}
        </div>
        <div className="m-face disc-data" style={{ transform: `rotateY(180deg) translateZ(${t / 2}px)`, ...(shelled ? { maskImage: `url("${cover}")` } : {}) }}>
          <div className="disc-shine" />
        </div>
      </div>
    );
  }
  const plastic = (CART[boxPlatform(game)] ?? CART.retro)[2];
  // On a scan of the box its strip is left out of the label.
  const label = game.boxScan && boxOf(game).band ? { ...art, backgroundPosition: "center 55%" } : art;
  if (real && isCutout(game)) {
    // The real cartridge: its picture, made thick by darker copies behind it.
    const layers = 7;
    return (
      <div className="media cart real" style={{ ...style, "--plastic": plastic } as React.CSSProperties}>
        {Array.from({ length: layers }, (_, i) => (
          <div key={i} className="cart-layer" style={{ transform: `translateZ(${(t / 2) * ((2 * i) / layers - 1)}px)`, maskImage: `url("${real}")` }} />
        ))}
        <div className="m-face cart-front" style={{ ...art, transform: `translateZ(${t / 2}px)` }} />
        <div className="m-face cart-back" style={{ transform: `rotateY(180deg) translateZ(${t / 2}px)`, maskImage: `url("${real}")` }}><div className="cart-plate" /></div>
      </div>
    );
  }
  const side = (tr: string, sw: number, sh: number, key: string) => (
    <div key={key} className="m-side" style={{ width: sw, height: sh, left: (w - sw) / 2, top: (h - sh) / 2, transform: tr }} />
  );
  return (
    <div className={`media cart ${mediaKind(game)}`} style={{ ...style, "--plastic": plastic } as React.CSSProperties}>
      <div className="m-face" style={{ transform: `translateZ(${t / 2}px)` }}>
        <div className="cart-ribs" />
        <div className="cart-label" style={label} />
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

/** The tray: the case's own plastic, and the place the disc or cartridge sits in. */
export function Tray({ game, W, H }: { game: Game; W: number; H: number }) {
  const { w, h } = mediaSize(game, W, H);
  const at = mediaSeat(game, W, H);
  const round = isDisc(game);
  return (
    <div className={`tray tray-${boxOf(game).type}`}>
      {round && <><i className="tray-notch one" /><i className="tray-notch two" /></>}
      <div className={`tray-seat ${round ? "round" : ""}`} style={{ width: w * 1.05, height: h * 1.05, transform: `translate(${at.x}px, ${at.y}px)` }}>
        {round && <i />}
      </div>
      {boxOf(game).type === "jewel" && <div className="tray-hinge" />}
    </div>
  );
}
