// "How the games are shown": pick a layout, then say where it applies: every
// folder, or only the one in front of you. Opened from the platform screen
// or inside a folder (LayoutButton, L1 + R1) and from the menu.

import { useState } from "react";
import type { HomeLayout, Settings, ShelfLayout } from "../types";
import { HOME_LAYOUTS, LAYOUTS, layoutOf, withLayout } from "../lib/layouts";
import { groupInfo } from "../lib/platforms";
import { Dialog } from "./Dialog";

interface Props {
  settings: Settings;
  /** The folder in front of the user ("all" = All games), if there is one. */
  folder: string | null;
  /** On the platform screen: also how the folders themselves look. */
  home?: boolean;
  onApply: (s: Settings) => void;
  onClose: () => void;
}

export function LayoutPicker({ settings, folder, home, onApply, onClose }: Props) {
  const now = layoutOf(settings, folder);
  const [picked, setPicked] = useState<ShelfLayout | null>(null);
  const folderName = folder && (settings.folders?.[folder]?.name?.trim() || (folder === "all" ? "كل الألعاب" : groupInfo(folder).name));
  const apply = (where: string | null) => { onApply(withLayout(settings, picked!, where)); onClose(); };

  if (picked) {
    return (
      <Dialog key="where" title="وين تطبّقها؟" onClose={() => setPicked(null)}>
        <div className="layout-where">
          <LayoutSketch id={picked} />
          <b>{nameOf(picked)}</b>
        </div>
        <div className="menu-list">
          <button data-nav data-autofocus className="menu-btn" onClick={() => apply(null)}>📚 على كل المجلدات</button>
          {folder && <button data-nav className="menu-btn" onClick={() => apply(folder)}>📁 <span>على هذا المجلد فقط:</span> <bdi>{folderName}</bdi></button>}
        </div>
      </Dialog>
    );
  }
  const homeNow = settings.homeLayout ?? "arc";
  return (
    <Dialog key="pick" title="طريقة العرض" onClose={onClose} wide>
      {home && <>
        <h4 className="layout-head">شكل المجلدات</h4>
        <div className="layout-cards three">
          {HOME_LAYOUTS.map(([id, name]) => (
            <button key={id} data-nav data-nav-row="homes" data-autofocus={id === homeNow ? "" : undefined} className={`layout-card ${id === homeNow ? "on" : ""}`}
              onClick={() => { onApply({ ...settings, homeLayout: id }); onClose(); }}>
              <HomeSketch id={id} />
              <b>{name.split(" (")[0]}</b>
              <small>{id === homeNow ? "✓ الحالية" : name.split(" (")[1].replace(")", "")}</small>
            </button>
          ))}
        </div>
        <h4 className="layout-head">شكل الألعاب داخل المجلد</h4>
      </>}
      <div className="layout-cards">
        {LAYOUTS.map(([id]) => (
          <button key={id} data-nav data-nav-row="layouts" data-autofocus={!home && id === now ? "" : undefined} className={`layout-card ${id === now ? "on" : ""}`} onClick={() => setPicked(id)}>
            <LayoutSketch id={id} />
            <b>{nameOf(id)}</b>
            <small>{id === now ? "✓ الحالية" : noteOf(id)}</small>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

/** "رف المكتبة (العلب واقفة جنب بعض)" → its name, and the note in brackets. */
const full = (id: ShelfLayout) => LAYOUTS.find((l) => l[0] === id)![1];
const nameOf = (id: ShelfLayout) => full(id).split(" (")[0];
const noteOf = (id: ShelfLayout) => (full(id).split(" (")[1] ?? "").replace(")", "");

function HomeSketch({ id }: { id: HomeLayout }) {
  if (id === "arc") return <LayoutSketch id="arc" />;
  if (id === "simple") return (
    <svg className="layout-sketch" viewBox="0 0 120 70" aria-hidden>
      {[5, 25, 81, 101].map((x) => <rect key={x} x={x} y="20" width="15" height="15" rx="4" />)}
      <rect className="on" x="48" y="13" width="25" height="25" rx="6" />
      <rect x="45" y="46" width="31" height="3" rx="1.5" />{[36, 47, 58, 69, 80].map((x) => <rect key={`c${x}`} x={x - 2} y="54" width="8" height="11" rx="1" />)}
    </svg>
  );
  const machine = (x: number, y: number, s: number, on: boolean) => (
    <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M0 0H26V9H23V30H28V36H25V60H1V36H-2V30H3V9H0Z" className={on ? "on" : ""} />
      <rect x="6" y="12" width="14" height="14" rx="1.5" style={{ fill: "rgba(0,0,0,0.55)" }} />
    </g>
  );
  return <svg className="layout-sketch" viewBox="0 0 120 70" aria-hidden>{machine(12, 15, 0.8, false)}{machine(87, 15, 0.8, false)}{machine(46, 3, 1.05, true)}</svg>;
}

/** A small drawing of each layout. */
function LayoutSketch({ id }: { id: ShelfLayout }) {
  const r = (x: number, y: number, w: number, h: number, on = false, skew = 0) => (
    <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx="2" className={on ? "on" : ""} transform={skew ? `skewY(${skew})` : undefined} style={{ transformBox: "fill-box", transformOrigin: "center" }} />
  );
  return (
    <svg className="layout-sketch" viewBox="0 0 120 70" aria-hidden>
      {id === "arc" && [r(8, 22, 11, 26, false, 14), r(23, 17, 17, 36, false, 7), r(80, 17, 17, 36, false, -7), r(101, 22, 11, 26, false, -14), r(44, 10, 32, 48, true)]}
      {id === "library" && [...[4, 13, 22, 31].map((x) => r(x, 14, 7, 44)), r(42, 9, 33, 50, true), ...[79, 88, 97, 106].map((x) => r(x, 14, 7, 44)), <path key="b" d="M0 62H120" />]}
      {id === "grid" && [0, 1, 2, 3, 4].flatMap((c) => [0, 1].map((n) => r(12 + c * 20, 7 + n * 30, 16, 26, c === 2 && n === 0)))}
      {id === "big" && [r(6, 20, 20, 32), r(94, 20, 20, 32), r(37, 4, 46, 62, true)]}
      {id === "coverflow" && [r(6, 18, 12, 34, false, 12), r(17, 18, 12, 34, false, 12), r(28, 18, 12, 34, false, 12), r(80, 18, 12, 34, false, -12), r(91, 18, 12, 34, false, -12), r(102, 18, 12, 34, false, -12), r(44, 12, 32, 46, true)]}
    </svg>
  );
}
