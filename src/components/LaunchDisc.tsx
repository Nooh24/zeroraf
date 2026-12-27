// Starting a game: its disc (or cartridge) comes out of the box, goes into
// the machine it belongs to, the machine lights up and the game opens from
// the dark. Everything moves by transforms, so it costs next to nothing.
//
// One 3D scene, seen from a little above: the disc really goes behind the
// machine's front and under its lid.

import { useLayoutEffect, useRef } from "react";
import type { DeviceLook, Game } from "../types";
import { fileUrl } from "../api";
import { boxPlatform } from "../lib/boxes";
import { fallbackColors } from "../lib/color";
import { deviceOf } from "../lib/devices";
import { lookFor } from "../lib/stickers";
import { Machine, painted } from "./Machine";
import { CaseMedia, isDisc, mediaSize } from "./CaseMedia";
import { GameCase } from "./GameCase";
import { ButtonGlyph } from "./ButtonGlyph";
import type { ZoomFrom } from "./LaunchZoom";

/** The disc is in and the machine lights up: the game is started here. */
export const DISC_IN_MS = 1750;
/** The screen is black. */
export const DISC_MS = 2450;

const TILT = 20; // degrees the scene is seen from above

/** Have the disc's picture ready, so it never comes out half drawn. */
export function readyDisc(game: Game): Promise<unknown> {
  const src = fileUrl(game.discArt ?? game.coverFull ?? game.coverThumb, game.updatedAt);
  if (!src) return Promise.resolve();
  const img = new Image();
  img.src = src;
  return Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, 250))]);
}

export function LaunchDisc({ from, leaving, caseStyle, showBand, looks }: {
  looks?: Record<string, DeviceLook>;
  from: ZoomFrom; leaving: boolean; caseStyle: "physical" | "digital"; showBand: boolean;
}) {
  const { game } = from;
  const mine = lookFor(looks, boxPlatform(game));
  const dev = painted(deviceOf(boxPlatform(game)), mine.color);
  const vw = innerWidth, vh = innerHeight;
  const U = Math.min(vw * 0.44, vh * 0.78);
  const W = dev.w * U, H = dev.h * U, D = dev.d * U;
  const flat = dev.entry === "tray" || dev.entry === "slot" || dev.entry === "lid";

  // The disc or cartridge, at the size that fits the machine.
  const ref = mediaSize(game, 700, 1000);
  const target = flat ? Math.min(W * 0.74, D * 0.8) : dev.entry === "top" ? W * 0.46 : isDisc(game) ? H * 0.62 : Math.min(W * 0.3, U * 0.17);
  const k = target / ref.w;
  const mw = ref.w * k, mh = ref.h * k;

  const cx = vw / 2, cy = vh * (dev.entry === "slot" || dev.entry === "tray" ? 0.55 : 0.66);
  const slotY = dev.look === "tower" ? -H * 0.28 : dev.entry === "tray" ? -H * 0.12 : 0;

  const root = useRef<HTMLDivElement>(null);
  const el = (name: string) => root.current?.querySelector<HTMLElement>(`[data-m="${name}"]`);
  useLayoutEffect(() => {
    const all: Animation[] = [];
    const go = (name: string, frames: Keyframe[], delay: number, duration: number, easing = "cubic-bezier(.4, 0, .2, 1)") => {
      const a = el(name)?.animate(frames, { delay, duration, easing, fill: "both" });
      if (a) all.push(a);
    };
    // Where the box is on the screen, seen in the tilted scene.
    const rad = (TILT * Math.PI) / 180;
    const X = from.x - cx, Y = (from.y - cy) * Math.cos(rad), Z = (from.y - cy) * Math.sin(rad);
    const at = (x: number, y: number, z: number, rx: number, rz: number, s = 1) => `translate3d(${x}px, ${y}px, ${z}px) rotateX(${rx}deg) rotateZ(${rz}deg) scale(${s})`;
    // Behind the box at first, so no larger than it.
    const big = Math.min((from.h * 0.6) / mw, (from.h * 0.86) / mh);

    go("dark", [{ opacity: 0 }, { opacity: 1 }], 0, 420, "ease-out");
    go("box", [{ transform: "none", opacity: 1 }, { transform: "scale(1.06)", opacity: 1, offset: 0.45 }, { transform: "translateY(-3%) scale(1.02)", opacity: 0 }], 0, 760, "ease-in-out");
    go("machine", [{ transform: `translateY(${vh * 0.75}px)` }, { transform: "none" }], 120, 860, "cubic-bezier(.16, .9, .3, 1)");

    const start = at(X, Y, Z, TILT, 0, big);
    const lifted = at(X * 0.5, Math.max(Math.min(Y, -H / 2 - mh * 0.7), mh * 0.56 - cy), flat ? D / 2 : Z * 0.4, flat ? 38 : TILT * 0.4, flat ? -24 : 0);
    let ready: string, inside: string;
    if (dev.entry === "slot") {
      const z = D / 2 + mh / 2 + U * 0.05;
      ready = at(0, slotY, z, 90, 6);
      inside = at(0, slotY, D / 2 - mh / 2 - 4, 90, 40);
    } else if (dev.entry === "tray") {
      ready = at(0, slotY - 3, D / 2 + mh * 0.56, 90, 6);
      inside = at(0, slotY - 3, D / 2 - mh * 0.56, 90, 6);
      const out = `translate3d(0, ${slotY}px, ${D / 2 + mh * 0.56}px)`, shut = `translate3d(0, ${slotY}px, ${D / 2 - mh * 0.58}px)`;
      go("tray", [{ transform: shut }, { transform: out }], 560, 420);
      go("trayin", [{ transform: "none" }, { transform: `translateZ(${-mh * 1.14}px)` }], 1290, 440, "cubic-bezier(.5, 0, .5, 1)");
    } else if (dev.entry === "lid") {
      ready = at(0, -H / 2 - U * 0.16, 0, 90, 6);
      inside = at(0, -H / 2 - 2, 0, 90, 30);
      go("lid", [{ transform: "rotateX(0deg)" }, { transform: "rotateX(72deg)" }], 500, 420);
      go("lidin", [{ transform: "none" }, { transform: "rotateX(-72deg)" }], 1400, 330, "cubic-bezier(.5, 0, .8, .6)");
    } else {
      const z = dev.entry === "top" ? -D * 0.08 : 0;
      ready = at(0, -H / 2 - mh * 0.62, z, 0, 0);
      inside = at(0, -H / 2 - mh / 2 + mh * (dev.entry === "top" ? Math.min(0.5, (H * 0.9) / mh) : isDisc(game) ? 0.95 : 0.92), z, 0, 0);
    }
    const drop = dev.entry === "lid" ? 0.77 : 1;
    go("media", [
      { transform: start, easing: "cubic-bezier(.3, 0, .3, 1)" },
      { transform: lifted, offset: 0.3, easing: "cubic-bezier(.4, 0, .3, 1)" },
      { transform: ready, offset: 0.68, easing: dev.entry === "tray" ? "cubic-bezier(.5, 0, .5, 1)" : "cubic-bezier(.6, 0, .5, 1)" },
      { transform: inside, offset: drop },
      { transform: inside },
    ], 330, DISC_IN_MS - 330 - 20, "linear");

    // Inside, it is out of sight.
    if (dev.entry === "slot" || dev.entry === "tray") go("media", [{ visibility: "visible" }, { visibility: "hidden" }], DISC_IN_MS - 20, 1, "step-end");

    // It lights up, and the picture goes into the dark.
    go("light", [{ opacity: 0.12 }, { opacity: 1 }], DISC_IN_MS, 160, "ease-out");
    go("glow", [{ opacity: 0, transform: "translate(-50%, -50%) scale(.6)" }, { opacity: 0.9, transform: "translate(-50%, -50%) scale(1)" }], DISC_IN_MS, 420, "ease-out");
    go("screen", [{ opacity: 0 }, { opacity: 1 }], DISC_IN_MS, 260, "ease-out");
    go("scene", [{ transform: "none" }, { transform: "scale(1.16)" }], DISC_IN_MS, DISC_MS - DISC_IN_MS, "cubic-bezier(.5, 0, .9, .6)");
    go("black", [{ opacity: 0 }, { opacity: 1 }], DISC_IN_MS + 330, DISC_MS - DISC_IN_MS - 330, "ease-in");
    return () => all.forEach((a) => a.cancel());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const w = from.h * 0.8;
  const [ca] = game.colors.length >= 2 ? game.colors : fallbackColors(game.title);
  return (
    <div className={`launch-zoom launch-disc ${leaving ? "leaving" : ""}`} ref={root}>
      <div className="ld-dark" data-m="dark" style={{ "--ca": ca } as React.CSSProperties} />
      <div className="ld-scene" data-m="scene">
        <div className="ld-glow" data-m="glow" style={{ left: cx, top: cy, width: U * 2.6, height: U * 1.7, "--light": dev.light } as React.CSSProperties} />
        <div className="ld-world" style={{ left: cx, top: cy, transform: `rotateX(${-TILT}deg)` }}>
          <div className="ld-3d" data-m="machine">
            <Machine stickers={mine.stickers} dev={dev} W={W} H={H} D={D} slotY={slotY} disc={Math.max(mw, mh)} cart={mw} art={fileUrl(game.background ?? game.coverFull, game.updatedAt)} />
          </div>
          <div className="ld-3d" data-m="media">
            <div className="ld-media" style={{ width: mw, height: mh, left: -mw / 2, top: -mh / 2 }}><CaseMedia game={game} W={700 * k} H={1000 * k} /></div>
          </div>
        </div>
      </div>
      <div className="ld-box" data-m="box" style={{ left: from.x - w / 2, top: from.y - from.h / 2, width: w, height: from.h, "--case-h": `${from.h}px`, "--case-w": `${w}px` } as React.CSSProperties}>
        <GameCase game={game} hi caseStyle={caseStyle} showBand={showBand} />
      </div>
      <div className="ld-black" data-m="black" />
      {!leaving && <div className="ld-skip"><ButtonGlyph b="b" /> <span>تخطي</span></div>}
    </div>
  );
}
