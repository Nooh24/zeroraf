// Folder emblems on the platform screen: simple device shapes drawn for
// ZERORAF (a computer, a tower console, a handheld, a cartridge...). They are
// generic silhouettes, not any maker's logo or artwork.

import { collectionOf } from "../lib/collections";
import { StickerArt } from "../lib/stickers";

type Shape =
  | "library" | "pc" | "tower" | "slab" | "boxlid" | "grooved" | "winged"
  | "handheld" | "hybrid" | "stand" | "dual" | "slim" | "cube" | "cart" | "pocket" | "disc" | "joystick";

const FAMILY: Record<string, Shape> = {
  pc: "pc", steam: "pc", epic: "pc", gog: "pc", ea: "pc", ubisoft: "pc", battlenet: "pc", amazon: "pc", riot: "pc", itch: "pc",
  xbox: "tower", xseries: "tower", xone: "slab", x360: "slab", xboxog: "boxlid",
  ps1: "boxlid", ps2: "grooved", ps3: "slab", ps4: "slab", ps5: "winged",
  psp: "handheld", vita: "handheld",
  switch: "hybrid", switch2: "stand", wiiu: "hybrid", wii: "slim", gamecube: "cube",
  snes: "cart", nes: "cart", n64: "cart", genesis: "cart",
  gb: "pocket", gba: "handheld", nds: "dual", "3ds": "dual",
  saturn: "disc", dreamcast: "disc",
  retro: "joystick",
};

const CUT = "rgba(8, 12, 20, 0.55)";

function Drawing({ shape }: { shape: Shape }) {
  switch (shape) {
    case "pc": // monitor and keyboard
      return (<>
        <rect x="8" y="8" width="48" height="32" rx="3" />
        <rect x="12" y="12" width="40" height="24" rx="1.5" fill={CUT} />
        <path d="M28 40h8l2 7H26z" />
        <rect x="10" y="50" width="44" height="7" rx="2" />
        <path d="M14 53.5h36" stroke={CUT} strokeWidth="1.6" strokeDasharray="2.5 2" />
      </>);
    case "tower": // tall console with a round top vent
      return (<>
        <rect x="19" y="5" width="26" height="54" rx="4" />
        <circle cx="32" cy="12" r="5" fill={CUT} />
        <circle cx="32" cy="12" r="2.4" />
        <rect x="22" y="22" width="20" height="2.6" rx="1.3" fill={CUT} />
        <circle cx="38.5" cy="52" r="1.8" fill={CUT} />
      </>);
    case "slab": // flat console with a disc slot and a light line
      return (<>
        <path d="M6 26 14 18h44l-6 26H6z" />
        <path d="M6 44h46l6-26v8l-6 26H6z" opacity="0.72" />
        <rect x="14" y="31" width="28" height="2.4" rx="1.2" fill={CUT} />
        <circle cx="47" cy="32" r="1.8" fill={CUT} />
      </>);
    case "boxlid": // square console with a round lid
      return (<>
        <rect x="6" y="14" width="52" height="38" rx="4" />
        <circle cx="26" cy="31" r="12" fill={CUT} />
        <circle cx="26" cy="31" r="9.5" />
        <circle cx="26" cy="31" r="2" fill={CUT} />
        <rect x="44" y="20" width="8" height="5" rx="1.5" fill={CUT} />
        <rect x="44" y="42" width="8" height="4" rx="1.5" fill={CUT} />
      </>);
    case "grooved": // upright slab with horizontal grooves
      return (<>
        <rect x="17" y="4" width="30" height="56" rx="3" />
        {[14, 22, 30, 38, 46].map((y) => <rect key={y} x="21" y={y} width="22" height="2" rx="1" fill={CUT} />)}
        <rect x="21" y="7" width="22" height="3" rx="1.5" fill={CUT} />
      </>);
    case "winged": // upright console between two curved side panels
      return (<>
        <path d="M14 6c6 0 9 6 9 26s-3 26-9 26c-4 0-6-2-6-6V12c0-4 2-6 6-6z" />
        <path d="M50 6c-6 0-9 6-9 26s3 26 9 26c4 0 6-2 6-6V12c0-4-2-6-6-6z" />
        <rect x="25" y="8" width="14" height="48" rx="3" opacity="0.72" />
        <rect x="30" y="14" width="4" height="36" rx="2" fill={CUT} />
      </>);
    case "handheld": // wide handheld, screen in the middle
      return (<>
        <rect x="3" y="18" width="58" height="28" rx="14" />
        <rect x="17" y="22" width="30" height="20" rx="2" fill={CUT} />
        <path d="M9.5 28.5v7M6 32h7" stroke={CUT} strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="54" cy="28" r="1.9" fill={CUT} /><circle cx="54" cy="36" r="1.9" fill={CUT} />
        <circle cx="50.5" cy="32" r="1.9" fill={CUT} /><circle cx="57.5" cy="32" r="1.9" fill={CUT} />
      </>);
    case "hybrid": // tablet with a controller on each side
      return (<>
        <path d="M14 16h4v32h-4a8 8 0 0 1-8-8V24a8 8 0 0 1 8-8z" />
        <path d="M50 16h-4v32h4a8 8 0 0 0 8-8V24a8 8 0 0 0-8-8z" />
        <rect x="19" y="16" width="26" height="32" rx="2" opacity="0.8" />
        <rect x="21.5" y="19" width="21" height="26" rx="1" fill={CUT} />
        <circle cx="12" cy="26" r="2.6" fill={CUT} />
        <circle cx="52" cy="38" r="2.6" fill={CUT} />
      </>);
    case "stand": // wide tablet on its leg, a slim controller on each side
      return (<>
        <path d="M9 14h4v32H9a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6z" />
        <path d="M55 14h-4v32h4a6 6 0 0 0 6-6V20a6 6 0 0 0-6-6z" />
        <rect x="14" y="14" width="36" height="32" rx="2" opacity="0.8" />
        <rect x="16" y="16.5" width="32" height="27" rx="1" fill={CUT} />
        <circle cx="8.2" cy="23" r="2.3" fill={CUT} />
        <circle cx="55.8" cy="35" r="2.3" fill={CUT} />
        <path d="M21 48h22l4 6H17z" opacity="0.72" />
      </>);
    case "dual": // clamshell with two screens
      return (<>
        <rect x="13" y="4" width="38" height="27" rx="3" />
        <rect x="17" y="8" width="30" height="19" rx="1" fill={CUT} />
        <rect x="13" y="33" width="38" height="27" rx="3" />
        <rect x="21" y="37" width="22" height="16" rx="1" fill={CUT} />
        <path d="M16.5 43v6M13.5 46h6" stroke={CUT} strokeWidth="2" strokeLinecap="round" />
      </>);
    case "slim": // slim upright console and a pointer remote
      return (<>
        <rect x="14" y="6" width="16" height="52" rx="3" />
        <rect x="17" y="12" width="10" height="2" rx="1" fill={CUT} />
        <rect x="38" y="14" width="12" height="40" rx="6" />
        <circle cx="44" cy="22" r="2.6" fill={CUT} />
        <circle cx="44" cy="40" r="1.4" fill={CUT} /><circle cx="44" cy="45" r="1.4" fill={CUT} />
      </>);
    case "cube": // cube with a carry handle
      return (<>
        <path d="M18 18V12a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4v6" fill="none" stroke="rgba(255, 255, 255, 0.92)" strokeWidth="4" />
        <rect x="8" y="18" width="48" height="40" rx="5" />
        <circle cx="32" cy="37" r="10" fill={CUT} />
        <circle cx="32" cy="37" r="4" />
      </>);
    case "cart": // game cartridge with a label and grip lines
      return (<>
        <path d="M10 6h44v44l-6 8H16l-6-8z" />
        <rect x="16" y="12" width="32" height="24" rx="2" fill={CUT} />
        <rect x="19" y="15" width="26" height="18" rx="1" />
        {[42, 46].map((y) => <rect key={y} x="18" y={y} width="28" height="1.8" rx="0.9" fill={CUT} />)}
      </>);
    case "pocket": // upright pocket handheld
      return (<>
        <path d="M14 4h36a4 4 0 0 1 4 4v42c0 6-4 10-10 10H14a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z" />
        <rect x="16" y="9" width="32" height="24" rx="2" fill={CUT} />
        <path d="M21 42v8M17 46h8" stroke={CUT} strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="43" cy="43" r="2.6" fill={CUT} /><circle cx="37" cy="48" r="2.6" fill={CUT} />
      </>);
    case "disc": // game disc
      return (<>
        <circle cx="32" cy="32" r="26" />
        <circle cx="32" cy="32" r="9" fill={CUT} />
        <circle cx="32" cy="32" r="4" />
        <path d="M32 10a22 22 0 0 1 20 13" fill="none" stroke={CUT} strokeWidth="2" strokeLinecap="round" />
      </>);
    case "joystick": // arcade stick
      return (<>
        <rect x="6" y="40" width="52" height="16" rx="4" />
        <rect x="29.5" y="20" width="5" height="22" rx="2" />
        <circle cx="32" cy="16" r="8" />
        <circle cx="45" cy="47" r="3" fill={CUT} /><circle cx="52" cy="47" r="3" fill={CUT} />
      </>);
    default: // the library: three cases on a shelf
      return (<>
        <rect x="6" y="14" width="14" height="40" rx="2.5" />
        <rect x="24" y="10" width="14" height="44" rx="2.5" />
        <rect x="43" y="15" width="13" height="39" rx="2.5" transform="rotate(12 49 34)" />
        <path d="M4 58h56" stroke="rgba(255, 255, 255, 0.92)" strokeWidth="3" strokeLinecap="round" />
      </>);
  }
}

export function FolderEmblem({ platform }: { platform: string | null }) {
  const icon = platform ? collectionOf(platform)?.icon : undefined;
  if (icon) return <span className="tile-emblem emblem-icon"><StickerArt s={icon} /></span>;
  const shape: Shape = platform ? FAMILY[platform] ?? "library" : "library";
  return (
    <svg className={`tile-emblem emblem-${shape}`} viewBox="0 0 64 64" aria-hidden>
      <Drawing shape={shape} />
    </svg>
  );
}
