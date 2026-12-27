// Stickers for the machine in the start animation: drawn for this app, with a
// white die-cut edge. The user's own pictures can be stickers too.

import type { ReactNode } from "react";
import type { DeviceLook, Sticker } from "../types";
import { fileUrl } from "../api";

const P = (d: string, fill: string, more?: ReactNode): [string, string, ReactNode] => [d, fill, more];
const eye = (x: number, y: number, r = 5, c = "#1b1d24") => <circle cx={x} cy={y} r={r} fill={c} />;

/** Outline (for the white edge), colour, and what is drawn on top. 100 × 100. */
const ART: Record<string, [string, string, ReactNode]> = {
  star: P("M50 10l12 26 28 3-21 19 6 28-25-14-25 14 6-28-21-19 28-3z", "#ffc93c"),
  heart: P("M50 86C16 62 12 44 14 33c3-16 25-20 36-3 11-17 33-13 36 3 2 11-2 29-36 53z", "#ff4d6d", <path d="M28 32c3-5 8-6 11-4" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" opacity=".8" />),
  bolt: P("M58 8L22 56h22l-8 36 42-52H54z", "#ffd23f"),
  flame: P("M52 8c4 18 28 26 28 52a30 30 0 0 1-60 2c-1-14 8-20 12-32 6 5 8 9 9 15 8-8 12-20 11-37z", "#ff6b35", <path d="M51 48c3 10 13 13 13 26a14 14 0 0 1-28 0c0-9 11-12 15-26z" fill="#ffd23f" />),
  ghost: P("M20 88V46a30 30 0 0 1 60 0v42l-10-8-10 8-10-8-10 8-10-8z", "#eef2ff", <>{eye(40, 46, 6)}{eye(60, 46, 6)}<path d="M43 62q7 7 14 0" stroke="#1b1d24" strokeWidth="4" strokeLinecap="round" fill="none" /></>),
  skull: P("M50 12c-24 0-36 16-36 34 0 13 7 20 14 24v14h44V70c7-4 14-11 14-24 0-18-12-34-36-34z", "#f4f1e8", <><circle cx="35" cy="48" r="9" fill="#1b1d24" /><circle cx="65" cy="48" r="9" fill="#1b1d24" /><path d="M50 58l-5 9h10zM42 74v10M50 74v10M58 74v10" stroke="#1b1d24" strokeWidth="3" fill="#1b1d24" /></>),
  crown: P("M14 76l-4-46 22 18 18-30 18 30 22-18-4 46z", "#ffb703", <><path d="M15 67h70" stroke="#d98200" strokeWidth="5" /><circle cx="50" cy="54" r="5" fill="#e63946" /></>),
  smile: P("M50 12a38 38 0 1 0 0 76 38 38 0 0 0 0-76z", "#ffd93d", <>{eye(37, 42, 5)}{eye(63, 42, 5)}<path d="M32 58q18 20 36 0" stroke="#1b1d24" strokeWidth="5" strokeLinecap="round" fill="none" /></>),
  alien: P("M50 10c-26 0-36 18-34 36 2 22 22 44 34 44s32-22 34-44c2-18-8-36-34-36z", "#7ae582", <><ellipse cx="35" cy="50" rx="7" ry="12" transform="rotate(-28 35 50)" fill="#1b1d24" /><ellipse cx="65" cy="50" rx="7" ry="12" transform="rotate(28 65 50)" fill="#1b1d24" /></>),
  cat: P("M18 14l18 14h28l18-14v44a32 30 0 0 1-64 0z", "#6c63ff", <>{eye(38, 50, 5, "#fff")}{eye(62, 50, 5, "#fff")}<path d="M46 62h8l-4 5zM22 60l12 2M78 60l-12 2" stroke="#fff" strokeWidth="3" fill="#fff" strokeLinecap="round" /></>),
  pad: P("M28 32h44c14 0 20 14 20 30 0 12-6 16-12 14-7-2-9-12-16-12H36c-7 0-9 10-16 12-6 2-12-2-12-14 0-16 6-30 20-30z", "#3a86ff", <><path d="M31 41v14M24 48h14" stroke="#fff" strokeWidth="5" strokeLinecap="round" /><circle cx="66" cy="44" r="4" fill="#fff" /><circle cx="74" cy="52" r="4" fill="#ffd23f" /></>),
  dice: P("M22 14h56a8 8 0 0 1 8 8v56a8 8 0 0 1-8 8H22a8 8 0 0 1-8-8V22a8 8 0 0 1 8-8z", "#ef476f", <>{[[32, 32], [68, 32], [50, 50], [32, 68], [68, 68]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="7" fill="#fff" />)}</>),
  moon: P("M62 10a40 40 0 1 0 28 56A34 34 0 0 1 62 10z", "#f9e08b"),
  rainbow: P("M8 72a42 42 0 0 1 84 0z", "#ff595e", <><path d="M18 72a32 32 0 0 1 64 0z" fill="#ffca3a" /><path d="M28 72a22 22 0 0 1 44 0z" fill="#3ec1d3" /><path d="M38 72a12 12 0 0 1 24 0z" fill="#fff" /></>),
  gg: P("M10 28h80a6 6 0 0 1 6 6v32a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6V34a6 6 0 0 1 6-6z", "#111827", <text x="50" y="63" textAnchor="middle" fontSize="36" fontWeight="900" fontFamily="Segoe UI, sans-serif" fill="#7cf29c">GG</text>),
  legend: P("M10 28h80a6 6 0 0 1 6 6v32a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6V34a6 6 0 0 1 6-6z", "#7b2cbf", <text x="50" y="60" textAnchor="middle" fontSize="27" fontWeight="900" fontFamily="Segoe UI, sans-serif" fill="#ffe066">أسطورة</text>),
};
export const STICKERS = Object.keys(ART);

export function StickerArt({ s, file }: { s: string; file?: string }) {
  if (file) return <img src={fileUrl(file, 1) ?? ""} alt="" draggable={false} />;
  const [d, fill, more] = ART[s] ?? ART.star;
  return (
    <svg viewBox="-4 -4 108 108" aria-hidden data-no-tr>
      <path d={d} fill="#fff" stroke="#fff" strokeWidth="11" strokeLinejoin="round" />
      <path d={d} fill={fill} strokeLinejoin="round" />{more}
    </svg>
  );
}

/** What the user chose for a machine: its own colour, or the one for all; and the stickers of both. */
export function lookFor(looks: Record<string, DeviceLook> | undefined, platform: string): { color?: string; stickers: Sticker[] } {
  const all = looks?.all, own = platform === "all" ? undefined : looks?.[platform];
  return { color: own?.color ?? all?.color, stickers: [...(all?.stickers ?? []), ...(own?.stickers ?? [])] };
}

/** Stickers on the machine opened out flat: its top (w × d), then its front (w × h). */
export function StickerSheet({ list, w, d, h, x = 0, y = 0, selected }: { list: Sticker[]; w: number; d: number; h: number; x?: number; y?: number; selected?: string | null }) {
  if (!list.length) return null;
  return (
    <div className="stk-clip"><div className="stk-sheet" style={{ width: w, height: d + h, left: x, top: y }}>
      {list.map((t) => (
        <div key={t.id} data-stk={t.id} className={`stk ${selected === t.id ? "sel" : ""}`} style={{
          left: (t.x / 100) * w, top: t.y <= 100 ? (t.y / 100) * d : d + ((t.y - 100) / 100) * h,
          width: w * t.k, height: w * t.k, transform: `translate(-50%, -50%) rotate(${t.r}deg)`,
        }}><StickerArt s={t.s} file={t.file} /></div>
      ))}
    </div></div>
  );
}
