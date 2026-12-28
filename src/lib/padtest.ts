// Stick drift, measured. Drift is how far a stick stands from the middle when
// nobody touches it, in percent of its full way. A worn stick comes to rest
// somewhere else each time it is let go, so it is moved and let go three
// times, and the furthest rest counts.

export interface RawPad {
  id: string;
  kind: "xbox" | "playstation";
  sticks: [number, number, number, number]; // left x, y, right x, y: -1..1, up negative
  triggers: [number, number];
  buttons: string[];
  rough?: boolean; // read through the browser part, which may hide a small drift
}

export interface StickResult {
  drift: number; // %, the furthest of the rests
  x: number; y: number; // where that rest is, -1..1
  shake: number; // %, how much it moved by itself while resting
}
export type Verdict = "great" | "normal" | "light" | "strong";
export interface DriftTest {
  phase: "move" | "still" | "done";
  round: number; // 0-based
  part: number; // 0..1 of the resting measurement
  moved: [boolean, boolean];
  results: [StickResult, StickResult] | null;
}

export const ROUNDS = 3;
const STILL_MS = 1600; // measured rest
const CALM_MS = 450; // both sticks quiet this long = let go
const PATIENCE = 9000; // not moved, or never quiet: measured as it is
const TOUCHED = 0.25; // moved this far while resting = most likely touched

type Sample = { t: number; s: number[] };
const avg = (l: Sample[], i: number) => l.reduce((n, x) => n + x.s[i], 0) / l.length;

/** One rest of one stick (0 left, 1 right): its middle place and how far it strayed from it. */
export function rest(list: Sample[], stick: 0 | 1): { x: number; y: number; stray: number } {
  const x = avg(list, stick * 2), y = avg(list, stick * 2 + 1);
  return { x, y, stray: Math.max(...list.map((p) => Math.hypot(p.s[stick * 2] - x, p.s[stick * 2 + 1] - y))) };
}

export function verdict(drift: number): Verdict {
  return drift < 5 ? "great" : drift < 10 ? "normal" : drift < 20 ? "light" : "strong";
}
/** The dead zone that hides this drift, in whole percent. */
export const deadZone = (r: StickResult) => Math.ceil(r.drift + r.shake + 1);

/** Feed it every reading with its time (ms); `state` says what to show. */
export function driftTest() {
  let state: DriftTest = { phase: "move", round: 0, part: 0, moved: [false, false], results: null };
  let recent: Sample[] = [], still: Sample[] = [];
  let since = -1, again = 0;
  const rests: { x: number; y: number; stray: number }[][] = [[], []];
  const next = (t: number) => { since = t; recent = []; still = []; };

  const step = (t: number, pad: RawPad): DriftTest => {
    if (state.phase === "done") return state;
    if (since < 0) since = t;
    const now: Sample = { t, s: pad.sticks };
    if (state.phase === "move") {
      const moved = state.moved.map((m, i) => m || Math.hypot(pad.sticks[i * 2], pad.sticks[i * 2 + 1]) > 0.7) as [boolean, boolean];
      if (moved[0] !== state.moved[0] || moved[1] !== state.moved[1]) { state = { ...state, moved }; since = t; }
      recent = [...recent.filter((x) => t - x.t < CALM_MS), now];
      const full = recent.length > 3 && t - recent[0].t > CALM_MS * 0.8;
      const calm = full && !pad.buttons.length && ([0, 1] as const).every((i) => { const r = rest(recent, i); return r.stray < 0.05 && Math.hypot(r.x, r.y) < 0.6; });
      if ((moved[0] && moved[1] && calm) || t - since > PATIENCE) { state = { ...state, phase: "still", part: 0 }; next(t); }
      return state;
    }
    still.push(now);
    const both = ([0, 1] as const).map((i) => rest(still, i));
    // Touched: this round starts again (twice at most: a very worn stick jumps by itself).
    if (again < 2 && (pad.buttons.length || both.some((r) => r.stray > TOUCHED))) {
      again++;
      state = { ...state, phase: "move", moved: [false, false], part: 0 }; next(t);
      return state;
    }
    const part = Math.min(1, (t - since) / STILL_MS);
    if (part < 1) return (state = { ...state, part });
    both.forEach((r, i) => rests[i].push(r));
    if (state.round + 1 < ROUNDS) { state = { ...state, phase: "move", round: state.round + 1, moved: [false, false], part: 0 }; next(t); return state; }
    const results = rests.map((l) => {
      const far = l.reduce((a, b) => (Math.hypot(b.x, b.y) > Math.hypot(a.x, a.y) ? b : a));
      return { drift: Math.hypot(far.x, far.y) * 100, x: far.x, y: far.y, shake: Math.max(...l.map((r) => r.stray)) * 100 };
    }) as [StickResult, StickResult];
    return (state = { ...state, phase: "done", part: 1, results });
  };
  return { step, get state() { return state; } };
}
