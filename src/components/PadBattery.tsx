// Controller batteries, next to the clock: every connected pad, each with
// its battery when Windows knows it. Xbox pads come from XInput (slots
// "x0".."x3"), PS4 / PS5 pads from their own reports ("p1", "p2"...; see
// battery.rs and dualsense.rs).
//
// A PlayStation pad that a remapper (Steam Input, DS4Windows) also turns into
// an Xbox pad shows twice; that is better than hiding a real pad. With no
// backend (the browser preview) the webview's own pad list is used.

import { useSyncExternalStore } from "react";
import { api, onEvent } from "../api";
import { detectStyle } from "../input/input";

export interface Battery { id?: string; kind: "xbox" | "playstation"; percent: number | null; charging: boolean; full?: boolean }

const pads = new Map<string, Battery>();
let current: Battery[] = [];
const listeners = new Set<() => void>();

/** Pads the webview itself sees (used only when the backend reports none). */
let seen: Battery[] = [];
function scan() {
  const found: Battery[] = [];
  for (const p of navigator.getGamepads?.() ?? []) {
    if (p && p.connected) found.push({ id: `g${p.index}`, kind: detectStyle(p.id) === "playstation" ? "playstation" : "xbox", percent: null, charging: false });
  }
  if (JSON.stringify(found) !== JSON.stringify(seen)) { seen = found; update(); }
}

function update() {
  const all = [...pads.values()].sort((a, b) => (a.id ?? "").localeCompare(b.id ?? ""));
  // Every pad shows (an Xbox pad on a cable or Bluetooth has no battery
  // reading either, so a pad with none is never taken for a duplicate).
  const list = all.length ? [...all.filter((b) => b.kind === "xbox"), ...all.filter((b) => b.kind === "playstation")] : seen;
  if (JSON.stringify(list) === JSON.stringify(current)) return;
  current = list;
  listeners.forEach((l) => l());
}

/** One pad's reading; `null` with an id removes that pad (null alone: all). */
function receive(b: Battery | null, id?: string) {
  if (b) pads.set(b.id ?? b.kind, b);
  else if (id) pads.delete(id);
  else pads.clear();
  update();
}

let started = false;
function start() {
  if (started) return;
  started = true;
  // Listen first, then ask for what was sent before this page was listening.
  Promise.all([
    onEvent<Battery>("pad-battery", (b) => receive(b)),
    onEvent<string>("pad-battery-gone", (id) => receive(null, id)),
  ]).then(() => api.padBatteries()).then((l) => l.forEach((b) => receive(b))).catch(() => {});
  window.addEventListener("gamepadconnected", scan);
  window.addEventListener("gamepaddisconnected", scan);
  setInterval(scan, 3000);
  scan();
  // Development: window.__padBattery({ id: "x0", kind: "xbox", percent: 40, charging: false })
  (window as unknown as { __padBattery: (b: Battery | null, id?: string) => void }).__padBattery = receive;
}

export function usePadBatteries(): Battery[] {
  start();
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => current);
}

/** Simple pad outlines drawn for ZERORAF (not any maker's artwork). */
function PadShape({ kind }: { kind: Battery["kind"] }) {
  if (kind === "playstation") {
    // Long grips, a touch pad between the two halves, sticks low and in line.
    return (
      <svg viewBox="0 0 40 26" className="pad-shape" aria-hidden>
        <path className="pad-body" d="M11 3h18c3.2 0 5.6 1.8 6.6 4.8l3.2 10.6c.9 3-1 5.6-3.8 5.6-1.6 0-2.8-.8-3.6-2.2L28.6 18H11.4l-2.8 3.8C7.8 23.2 6.6 24 5 24c-2.8 0-4.7-2.6-3.8-5.6L4.4 7.8C5.4 4.8 7.8 3 11 3z" />
        <rect className="pad-detail" x="15" y="5" width="10" height="6" rx="1.6" />
        <circle className="pad-detail" cx="14.5" cy="14.5" r="2.2" />
        <circle className="pad-detail" cx="25.5" cy="14.5" r="2.2" />
        <path className="pad-detail" d="M7.5 8.6v3.8M5.6 10.5h3.8" strokeWidth="1.4" strokeLinecap="round" />
        <circle className="pad-dot" cx="32.5" cy="8.6" r="1" /><circle className="pad-dot" cx="32.5" cy="12.4" r="1" />
        <circle className="pad-dot" cx="30.6" cy="10.5" r="1" /><circle className="pad-dot" cx="34.4" cy="10.5" r="1" />
      </svg>
    );
  }
  // Rounder body, offset sticks (left stick high, right stick low), a round centre button.
  return (
    <svg viewBox="0 0 40 26" className="pad-shape" aria-hidden>
      <path className="pad-body" d="M12 3.5c2.6 0 4.2 1.2 8 1.2s5.4-1.2 8-1.2c3.6 0 6 2.2 7.2 5.8l2.6 8.4c1.1 3.6-.9 6.3-3.8 6.3-2 0-3.2-1.2-4.4-3.2l-1.4-2.4h-16.4l-1.4 2.4c-1.2 2-2.4 3.2-4.4 3.2-2.9 0-4.9-2.7-3.8-6.3l2.6-8.4C6 5.7 8.4 3.5 12 3.5z" />
      <circle className="pad-detail" cx="20" cy="8.6" r="1.9" />
      <circle className="pad-detail" cx="11.6" cy="10" r="2.3" />
      <circle className="pad-detail" cx="24.6" cy="15" r="2.1" />
      <path className="pad-detail" d="M15.2 13.4v3.8M13.3 15.3h3.8" strokeWidth="1.4" strokeLinecap="round" />
      <circle className="pad-dot" cx="29.6" cy="8.2" r="1" /><circle className="pad-dot" cx="29.6" cy="12" r="1" />
      <circle className="pad-dot" cx="27.7" cy="10.1" r="1" /><circle className="pad-dot" cx="31.5" cy="10.1" r="1" />
    </svg>
  );
}

/** One pad: its shape, and its battery when known. */
export function PadBatteryOne({ b, n }: { b: Battery; n?: number }) {
  const pct = b.percent;
  const label = n ? `يد ${n}` : "يد التحكم";
  if (pct === null) {
    return (
      <div className="pad-battery" title={`${label} متصلة`} aria-label={`${label} متصلة`}>
        <PadShape kind={b.kind} />
      </div>
    );
  }
  const low = pct <= 20 && !b.charging;
  const title = `${label}: ${pct}%${b.charging ? " (يشحن)" : b.full ? " (مشحونة)" : ""}`;
  return (
    <div className={`pad-battery ${low ? "low" : ""} ${b.charging ? "charging" : ""}`} title={title} aria-label={title}>
      <PadShape kind={b.kind} />
      <span className="pad-battery-cell">
        <i style={{ width: `${pct}%` }} />
        {b.charging && (
          <svg className="pad-bolt" viewBox="0 0 10 14" aria-hidden><path d="M6 0 1 8h3.2L3.4 14 9 5.6H5.6z" /></svg>
        )}
      </span>
      <span className="pad-battery-text">{pct}%</span>
    </div>
  );
}

/** Every connected pad, side by side (next to the clock). */
export function PadBatteryIcon() {
  const list = usePadBatteries();
  if (!list.length) return null;
  return (
    <div className="pad-batteries">
      {list.map((b, i) => <PadBatteryOne key={b.id ?? i} b={b} n={list.length > 1 ? i + 1 : undefined} />)}
    </div>
  );
}
