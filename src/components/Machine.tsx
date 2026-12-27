// The machine a game's disc or cartridge goes into, as a 3D scene part: used
// by the start animation and by the page where its look is chosen.

import type { Device } from "../lib/devices";
import type { Sticker } from "../types";
import { StickerSheet } from "../lib/stickers";

/** Colours of a machine painted by the user (white-panelled ones: their panels). */
export function painted(dev: Device, color?: string): Device {
  if (!color) return dev;
  return dev.look === "plates" ? { ...dev, trim: color } : { ...dev, body: color, trim: `color-mix(in srgb, ${color} 62%, #000)` };
}

export function Machine({ dev, W, H, D, slotY, disc, cart, art, stickers = [], selected }: { stickers?: Sticker[]; selected?: string | null; dev: Device; W: number; H: number; D: number; slotY: number; disc: number; cart: number; art: string | null }) {
  const face = (cls: string, w: number, h: number, transform: string, children?: React.ReactNode) => (
    <div className={`ld-face ${cls}`} style={{ width: w, height: h, left: -w / 2, top: -h / 2, transform }}>{children}</div>
  );
  const vars = { "--body": dev.body, "--trim": dev.trim, "--light": dev.light, "--u": `${H}px` } as React.CSSProperties;
  const hand = dev.entry === "hand";
  const lid = disc * 1.12;
  // The sheet of stickers covers the top and folds down over the front.
  const sheet = (x: number, y: number) => <StickerSheet list={stickers} w={W} d={D} h={H} x={x} y={y} selected={selected} />;
  return (
    <div className={`ld-3d ld-machine look-${dev.look ?? "plain"} in-${dev.entry} ${H > W ? "tall" : ""}`} style={vars}>
      {face("floor", W * 1.5, D * 1.6, `translateY(${H / 2 + 2}px) rotateX(90deg)`)}
      {face("side", D, H, `rotateY(90deg) translateZ(${W / 2}px)`)}
      {face("side", D, H, `rotateY(-90deg) translateZ(${W / 2}px)`)}
      {face("top", W, D + 2, `rotateX(90deg) translateZ(${H / 2}px)`, <>
        {sheet(0, 0)}
        {dev.entry === "lid" && <i className="ld-well" style={{ width: lid, height: lid }} />}
        {dev.entry === "top" && <i className="ld-mouth" style={{ width: cart * 1.1, height: D * 0.13, top: "42%" }} />}
        {hand && <i className="ld-mouth" style={{ width: cart * 1.08, height: "60%", top: "50%" }} />}
      </>)}
      {face("front", W, H + 2, `translateZ(${D / 2}px)`, hand ? <>
        {sheet(0, -D)}
        <i className="ld-screen"><i className="ld-art" data-m="screen" style={art ? { backgroundImage: `url("${art}")` } : undefined} /></i>
        <i className="ld-pad" /><i className="ld-keys" />
      </> : <>
        {dev.look === "ribs" && <i className="ld-ribs" />}
        {dev.look === "split" && <i className="ld-split" />}
        {dev.look === "plates" && <><i className="ld-plate up" /><i className="ld-plate down" /></>}
        {dev.look === "buttons" && <i className="ld-buttons" />}
        {sheet(0, -D)}
        {dev.entry === "slot" && <i className="ld-slot" style={{ width: disc * 1.05, top: H / 2 + slotY }} />}
        {dev.entry === "tray" && <i className="ld-door" style={{ width: disc * 1.1, height: Math.max(8, H * (dev.look === "tower" ? 0.1 : 0.22)), top: H / 2 + slotY }} />}
        <i className={`ld-light ${dev.look === "ring" ? "ring" : ""}`} data-m="light" />
      </>)}
      {dev.entry === "tray" && (
        <div className="ld-3d" data-m="trayin"><div className="ld-3d" data-m="tray" style={{ transform: `translate3d(0, ${slotY}px, ${D / 2 - disc * 0.56}px)` }}>
          {face("tray", disc * 1.08, disc * 1.12, "rotateX(90deg)", <i />)}
          {face("lip", disc * 1.1, Math.max(8, H * (dev.look === "tower" ? 0.1 : 0.22)), `translateZ(${disc * 0.565}px)`)}
        </div></div>
      )}
      {dev.entry === "lid" && (
        // Hinged at the back edge of the well.
        <div className="ld-3d" style={{ transform: `translate3d(0, ${-H / 2 - 4}px, ${-lid / 2}px)` }}>
          <div className="ld-3d" data-m="lidin"><div className="ld-3d" data-m="lid">
            <div className="ld-face lid" style={{ width: lid, height: lid, left: -lid / 2, top: -lid / 2, transform: `translateZ(${lid / 2}px) rotateX(90deg)` }}>{sheet((lid - W) / 2, (lid - D) / 2)}</div>
          </div></div>
        </div>
      )}
    </div>
  );
}
