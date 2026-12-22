// Screens with a second page below the first (the shelf: games / their hours
// and achievements; the platform screen: folders / settings, controllers and
// themes). Down on the controller slides the whole screen up to the lower
// page, nothing shrinks; up or B slides back.
//
// - <LevelTabs>: the small list under the app name that shows which page you
//   are on (each one clickable).
// - <LevelPeek>: the edge of the lower page, shown at the bottom of the top one.
// - useLevelLock(): ignore input for the length of the slide.

import { useRef } from "react";

export const SLIDE_MS = 420;

export function LevelTabs({ levels, level, onPick }: { levels: string[]; level: number; onPick: (n: number) => unknown }) {
  return (
    <nav className="level-tabs" dir="rtl" aria-label="المستوى">
      {levels.map((name, n) => (
        <button key={name} className={n === level ? "on" : ""} onClick={() => onPick(n)} tabIndex={-1}>
          <i aria-hidden />{name}
        </button>
      ))}
    </nav>
  );
}

export function LevelPeek({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className="level-peek" onClick={onClick} tabIndex={-1}>
      <span className="level-peek-arrow" aria-hidden>▼</span>
      <span>{label}</span>
    </button>
  );
}

/** true while a slide is under way (input is ignored then). */
export function useLevelLock() {
  const until = useRef(0);
  return {
    busy: () => performance.now() < until.current,
    start: () => { until.current = performance.now() + SLIDE_MS; },
  };
}
