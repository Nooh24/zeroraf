// Controller battery, next to the clock: Xbox pads through XInput, PS4 / PS5
// pads from their own reports (see guide.rs and dualsense.rs).

import { useSyncExternalStore } from "react";
import { onEvent } from "../api";

export interface Battery { kind: "xbox" | "playstation"; percent: number | null; charging: boolean }

let current: Battery | null = null;
const listeners = new Set<() => void>();
const set = (b: Battery | null) => { current = b; listeners.forEach((l) => l()); };
let started = false;
function start() {
  if (started) return;
  started = true;
  onEvent<Battery | null>("pad-battery", set);
  // Development: window.__padBattery({ kind: "xbox", percent: 40, charging: false })
  (window as unknown as { __padBattery: typeof set }).__padBattery = set;
}

export function usePadBattery(): Battery | null {
  start();
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => current);
}

export function PadBatteryIcon() {
  const b = usePadBattery();
  if (!b) return null;
  const pct = b.percent;
  const low = pct !== null && pct <= 20 && !b.charging;
  const title = pct === null ? "يد التحكم موصولة بالكيبل" : `بطارية يد التحكم: ${pct}%${b.charging ? " (يشحن)" : ""}`;
  return (
    <div className={`pad-battery ${low ? "low" : ""}`} title={title} aria-label={title}>
      <svg viewBox="0 0 32 20" aria-hidden>
        <path d="M9 3h14a6 6 0 0 1 5.6 3.9l2 6.2A3.4 3.4 0 0 1 25 16l-3.2-3H10.2L7 16a3.4 3.4 0 0 1-5.6-2.9l2-6.2A6 6 0 0 1 9 3z" />
      </svg>
      <span className="pad-battery-cell">
        <i style={{ width: `${pct ?? 100}%` }} />
      </span>
      <span className="pad-battery-text">{pct === null ? "🔌" : `${pct}%`}{b.charging ? " ⚡" : ""}</span>
    </div>
  );
}
