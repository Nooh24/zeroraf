// The button that opens "How the games are shown": the same one, in the same
// place, on the platform screen and inside a folder (L1 + R1 together).

import { ButtonGlyph } from "./ButtonGlyph";

export function LayoutButton({ hidden, onClick }: { hidden?: boolean; onClick: () => void }) {
  return (
    <button className={`home-profile home-layout ${hidden ? "away" : ""}`} dir="rtl" tabIndex={-1} onClick={onClick}>
      <span className="layout-icon" aria-hidden><i /><i /><i /></span>
      <span>طريقة العرض</span>
      <span className="glyph-pair" dir="ltr"><ButtonGlyph b="lb" />+<ButtonGlyph b="rb" /></span>
    </button>
  );
}
