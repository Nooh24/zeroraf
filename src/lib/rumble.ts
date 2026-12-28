// Controller vibration. Xbox pads (and PlayStation pads the browser sees) use
// the Gamepad API; PlayStation pads read natively over HID get it from the
// backend. Keyboard and mouse input never vibrate anything.

import { api } from "../api";

export type Buzz = "tick" | "select" | "launch" | "spin" | "land";

let enabled = true;
let viaNative = false;

export function configureRumble(on: boolean) { enabled = on; }
/** Called by the input layer: which path sent the last controller input. */
export function setRumblePath(native: boolean) { viaNative = native; }

const PATTERNS: Record<Buzz, [strong: number, weak: number, ms: number]> = {
  tick: [0, 0.18, 35],
  select: [0.25, 0.4, 70],
  spin: [0, 0.3, 30],
  land: [0.55, 0.6, 180],
  launch: [0.8, 0.7, 320],
};

export function rumble(kind: Buzz) {
  if (!enabled) return;
  const [strong, weak, ms] = PATTERNS[kind];
  if (viaNative) {
    api.rumble(Math.round(strong * 255), Math.round(weak * 255), ms).catch(() => {});
    return;
  }
  for (const pad of navigator.getGamepads?.() ?? []) {
    const act = (pad as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    act?.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
  }
}

/** Both motors, one after the other (controller test); works with vibration off too. */
export function testRumble(native: boolean) {
  const go = (strong: number, weak: number) => {
    if (native) { api.rumble(strong * 255, weak * 255, 450).catch(() => {}); return; }
    for (const pad of navigator.getGamepads?.() ?? []) {
      const act = (pad as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null)?.vibrationActuator;
      act?.playEffect?.("dual-rumble", { duration: 450, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
    }
  };
  go(1, 0);
  setTimeout(() => go(0, 1), 700);
}
