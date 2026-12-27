// Interface sounds, synthesised with the Web Audio API (no audio files):
// a choice of sound packs (classic, soft, retro 8-bit, crystal bells, wood
// marimba, space sweeps), plus a "swish" for moving through the 3D carousels
// and longer ambient chords for the start-up intro and platform boots.

import type { SoundPack } from "../types";

export type Sfx = "move" | "select" | "back" | "open" | "jump" | "error" | "launch" | "swish";

export const SOUND_PACKS: { id: SoundPack; name: string }[] = [
  { id: "classic", name: "كلاسيك" },
  { id: "soft", name: "ناعم" },
  { id: "retro", name: "ريترو 8-بت" },
  { id: "crystal", name: "كريستال" },
  { id: "wood", name: "خشبي (ماريمبا)" },
  { id: "space", name: "فضائي" },
];

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;
let volume = 0.6;
let pack: SoundPack = "classic";
/** Where sounds go while one that can be cut short is being made. */
let bus: GainNode | null = null;
function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (!enabled) return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = volume;
      // Gentle compression keeps stacked sounds from clipping.
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp).connect(ctx.destination);
      const sync = () => {
        if (!ctx) return;
        if (document.hidden || !document.hasFocus()) ctx.suspend().catch(() => {});
        else ctx.resume().catch(() => {});
      };
      document.addEventListener("visibilitychange", sync);
      window.addEventListener("blur", sync);
      window.addEventListener("focus", sync);
    } catch {
      return null;
    }
  }
  if (ctx.state === "suspended" && document.hasFocus()) ctx.resume().catch(() => {});
  return { ctx, out: bus ?? master! };
}

export function configureSound(on: boolean, vol: number, p?: SoundPack) {
  enabled = on;
  if (p) pack = p;
  volume = Math.max(0, Math.min(1, vol));
  if (master && ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.02);
}

/** One enveloped oscillator note. */
function tone(freq: number, start: number, dur: number, opts: { type?: OscillatorType; gain?: number; to?: number; attack?: number } = {}) {
  const a = audio();
  if (!a) return;
  const t0 = a.ctx.currentTime + start;
  const osc = a.ctx.createOscillator();
  const g = a.ctx.createGain();
  osc.type = opts.type ?? "sine";
  osc.frequency.setValueAtTime(freq, t0);
  if (opts.to) osc.frequency.exponentialRampToValueAtTime(opts.to, t0 + dur);
  const peak = opts.gain ?? 0.2;
  const attack = opts.attack ?? 0.004;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(peak, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(a.out);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

/** A short burst of filtered noise sweeping from `from` to `to` Hz. */
function noise(start: number, dur: number, from: number, to: number, gain = 0.05) {
  const a = audio();
  if (!a) return;
  const t0 = a.ctx.currentTime + start;
  const len = Math.ceil(a.ctx.sampleRate * dur);
  const buf = a.ctx.createBuffer(1, len, a.ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = a.ctx.createBufferSource();
  src.buffer = buf;
  const f = a.ctx.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = 1.4;
  f.frequency.setValueAtTime(from, t0);
  f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const g = a.ctx.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + dur * 0.35);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(a.out);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

/** Bell: a few inharmonic partials with a quick decay. */
function bell(freq: number, start: number, dur: number, gain = 0.08) {
  tone(freq, start, dur, { gain, attack: 0.002 });
  tone(freq * 2.76, start, dur * 0.5, { gain: gain * 0.35, attack: 0.002 });
  tone(freq * 5.4, start, dur * 0.25, { gain: gain * 0.15, attack: 0.002 });
}

/** Marimba-ish: sine with a short knock on top. */
function mallet(freq: number, start: number, gain = 0.12) {
  tone(freq, start, 0.32, { gain, attack: 0.002 });
  tone(freq * 4, start, 0.05, { gain: gain * 0.4, attack: 0.001 });
  noise(start, 0.025, 2500, 1800, gain * 0.25);
}

type Pack = Record<Exclude<Sfx, "move" | "swish">, () => void> & { move: () => void; swish: () => void };

const PACKS: Record<SoundPack, Pack> = {
  classic: {
    move: () => { tone(2100, 0, 0.045, { gain: 0.07, to: 1500 }); tone(4200, 0, 0.02, { gain: 0.02 }); },
    swish: () => noise(0, 0.22, 600, 2400, 0.05),
    jump: () => { tone(1500, 0, 0.05, { gain: 0.08 }); tone(2000, 0.05, 0.07, { gain: 0.07 }); },
    select: () => { tone(880, 0, 0.12, { gain: 0.13, type: "triangle" }); tone(1320, 0.06, 0.2, { gain: 0.11, type: "triangle" }); },
    back: () => tone(700, 0, 0.13, { gain: 0.11, type: "triangle", to: 480 }),
    open: () => { tone(523, 0, 0.18, { gain: 0.08, attack: 0.02 }); tone(784, 0.04, 0.22, { gain: 0.08, attack: 0.02 }); },
    error: () => tone(220, 0, 0.16, { gain: 0.1, type: "square", to: 160 }),
    launch: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.07, 0.5, { gain: 0.1, type: "triangle", attack: 0.01 })),
  },
  soft: {
    move: () => tone(660, 0, 0.07, { gain: 0.07, to: 600, attack: 0.008 }),
    swish: () => noise(0, 0.3, 300, 900, 0.04),
    jump: () => { tone(587, 0, 0.09, { gain: 0.07 }); tone(784, 0.06, 0.1, { gain: 0.06 }); },
    select: () => { tone(523, 0, 0.2, { gain: 0.1, attack: 0.01 }); tone(784, 0.07, 0.28, { gain: 0.09, attack: 0.01 }); },
    back: () => tone(440, 0, 0.18, { gain: 0.09, to: 330, attack: 0.01 }),
    open: () => { tone(392, 0, 0.25, { gain: 0.07, attack: 0.03 }); tone(587, 0.05, 0.3, { gain: 0.06, attack: 0.03 }); },
    error: () => tone(196, 0, 0.25, { gain: 0.09, to: 150, attack: 0.01 }),
    launch: () => [392, 494, 587, 784].forEach((f, i) => tone(f, i * 0.11, 0.7, { gain: 0.08, attack: 0.03 })),
  },
  retro: {
    move: () => tone(1200, 0, 0.035, { gain: 0.035, type: "square" }),
    swish: () => { tone(400, 0, 0.12, { gain: 0.03, type: "square", to: 1600 }); },
    jump: () => { tone(988, 0, 0.05, { gain: 0.04, type: "square" }); tone(1319, 0.05, 0.06, { gain: 0.04, type: "square" }); },
    select: () => { tone(988, 0, 0.07, { gain: 0.05, type: "square" }); tone(1319, 0.07, 0.14, { gain: 0.05, type: "square" }); },
    back: () => { tone(660, 0, 0.07, { gain: 0.05, type: "square" }); tone(440, 0.07, 0.1, { gain: 0.05, type: "square" }); },
    open: () => [523, 784, 1047].forEach((f, i) => tone(f, i * 0.05, 0.07, { gain: 0.04, type: "square" })),
    error: () => { tone(147, 0, 0.12, { gain: 0.06, type: "square" }); tone(110, 0.12, 0.2, { gain: 0.06, type: "square" }); },
    launch: () => [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, i * 0.06, 0.12, { gain: 0.045, type: "square" })),
  },
  crystal: {
    move: () => bell(2637, 0, 0.18, 0.04),
    swish: () => { noise(0, 0.25, 3000, 7000, 0.025); bell(3136, 0.08, 0.3, 0.02); },
    jump: () => { bell(2093, 0, 0.25, 0.05); bell(2637, 0.06, 0.3, 0.04); },
    select: () => { bell(1568, 0, 0.5, 0.07); bell(2093, 0.08, 0.6, 0.06); },
    back: () => { bell(1760, 0, 0.3, 0.05); bell(1319, 0.07, 0.4, 0.05); },
    open: () => [1319, 1760, 2349].forEach((f, i) => bell(f, i * 0.05, 0.5, 0.05)),
    error: () => { bell(370, 0, 0.4, 0.08); bell(349, 0.08, 0.4, 0.07); },
    launch: () => [1047, 1319, 1568, 2093, 2637].forEach((f, i) => bell(f, i * 0.08, 0.9, 0.06)),
  },
  wood: {
    move: () => mallet(880, 0, 0.07),
    swish: () => noise(0, 0.2, 900, 400, 0.05),
    jump: () => { mallet(784, 0, 0.08); mallet(1047, 0.06, 0.07); },
    select: () => { mallet(659, 0, 0.12); mallet(988, 0.08, 0.11); },
    back: () => { mallet(587, 0, 0.1); mallet(440, 0.08, 0.1); },
    open: () => [523, 659, 784].forEach((f, i) => mallet(f, i * 0.06, 0.09)),
    error: () => { mallet(196, 0, 0.14); mallet(185, 0.1, 0.12); },
    launch: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => mallet(f, i * 0.09, 0.1)),
  },
  space: {
    move: () => tone(300, 0, 0.07, { gain: 0.05, to: 900 }),
    swish: () => { noise(0, 0.35, 200, 3000, 0.04); tone(180, 0, 0.35, { gain: 0.03, type: "sawtooth", to: 700 }); },
    jump: () => tone(500, 0, 0.12, { gain: 0.06, to: 1600 }),
    select: () => { tone(400, 0, 0.2, { gain: 0.08, to: 1200, type: "triangle" }); tone(1200, 0.12, 0.25, { gain: 0.05 }); },
    back: () => tone(900, 0, 0.2, { gain: 0.07, to: 250, type: "triangle" }),
    open: () => { tone(200, 0, 0.3, { gain: 0.05, to: 800, type: "sawtooth" }); tone(800, 0.15, 0.3, { gain: 0.04 }); },
    error: () => tone(160, 0, 0.3, { gain: 0.08, type: "sawtooth", to: 80 }),
    launch: () => { tone(120, 0, 1.0, { gain: 0.06, type: "sawtooth", to: 1400, attack: 0.05 }); noise(0, 1.0, 200, 6000, 0.04); },
  },
};

let lastMove = 0;

export function play(s: Sfx, p: SoundPack = pack) {
  if (s === "move" || s === "swish") {
    // Rate-limit while scrolling fast so it stays a soft patter.
    const now = performance.now();
    if (now - lastMove < 40) return;
    lastMove = now;
  }
  (PACKS[p] ?? PACKS.classic)[s]();
}

/** Short demo of a pack (settings). */
export function previewPack(p: SoundPack) {
  const P = PACKS[p];
  P.move();
  setTimeout(() => P.move(), 140);
  setTimeout(() => P.select(), 320);
}

/**
 * A disc drawn into the machine (or a cartridge pushed in): a short whirr and
 * a clunk, `at` seconds from now, then a disc spins up.
 */
export const insertSound = (disc: boolean, at: number) => stoppable(() => {
  noise(0.25, 0.3, 900, 2600, 0.035); // out of the box
  if (disc) {
    noise(at - 0.42, 0.42, 380, 900, 0.05);
    tone(92, at - 0.42, 0.42, { gain: 0.035, type: "sawtooth", to: 128, attack: 0.05 });
  } else noise(at - 0.2, 0.18, 700, 1500, 0.05);
  tone(150, at - 0.03, 0.09, { gain: 0.2, to: 60 });
  noise(at - 0.03, 0.05, 2400, 900, 0.12);
  if (disc) noise(at + 0.1, 0.9, 260, 3200, 0.03);
});

/** A dry click: a grain of noise and a tiny knock. */
function click(at: number, freq: number, gain: number) {
  noise(at, 0.018, freq * 1.6, freq, gain);
  tone(freq * 0.5, at, 0.03, { gain: gain * 0.5, to: freq * 0.3, attack: 0.001 });
}
const vary = (v: number) => v * (0.94 + Math.random() * 0.12); // never twice the same

/**
 * A game's box in the hand, by what it is made of: the snap of a plastic case,
 * the brittle tick of a CD case, the rustle of cardboard; and a disc leaving
 * its hub or a cartridge sliding out. The moves take about 0.8 s.
 */
export function boxSound(type: string, disc: boolean, act: "open" | "close" | "take" | "put") {
  if (act === "take" || act === "put") {
    const t = act === "take" ? 0 : 0.6;
    if (disc) {
      click(t, vary(2600), 0.3); // the hub lets go, and the disc rings a little
      noise(act === "take" ? 0.06 : 0.1, 0.4, 1800, 5200, 0.04);
      bell(vary(3300), t + 0.03, 0.45, 0.012);
    } else {
      noise(act === "take" ? 0.02 : 0.25, 0.3, vary(650), act === "take" ? 1700 : 480, 0.16); // plastic along plastic
      tone(vary(170), act === "take" ? 0 : 0.56, 0.08, { gain: 0.22, to: 70 });
      click(act === "take" ? 0.3 : 0.56, vary(1300), 0.22);
    }
    return;
  }
  const open = act === "open";
  if (type === "carton") {
    // The flap: short uneven rustles, and a soft thump.
    for (let i = 0; i < 7; i++) noise(i * 0.055 + Math.random() * 0.03, 0.05 + Math.random() * 0.06, vary(1500), vary(700), 0.05 + Math.random() * 0.08);
    noise(open ? 0.3 : 0, 0.32, 420, open ? 1100 : 300, 0.1);
    tone(vary(110), open ? 0.02 : 0.62, 0.12, { gain: 0.24, to: 55 });
  } else if (type === "jewel") {
    // Hard, thin plastic: high ticks and a small creak of the hinge.
    const t = open ? 0 : 0.66;
    click(t, vary(3400), 0.32); click(t + 0.035, vary(4300), 0.2);
    for (let i = 0; i < 4; i++) click(0.16 + i * 0.1 + Math.random() * 0.03, vary(2700), 0.05);
    if (open) click(0.72, vary(2100), 0.14);
  } else {
    // A keep case: the lips part one after the other, and the hollow shell answers.
    const small = type === "card", t = open ? 0 : 0.62, f = small ? 1900 : type === "clam" ? 1100 : 1400;
    click(t, vary(f), 0.42); click(t + 0.05, vary(f * 0.82), 0.34);
    tone(vary(small ? 320 : 190), t, 0.11, { gain: small ? 0.12 : 0.2, to: small ? 180 : 95 });
    noise(open ? 0.1 : 0.05, 0.5, 500, 1000, 0.035); // the wrap bends
    if (open) tone(vary(small ? 240 : 140), 0.74, 0.07, { gain: 0.1, to: 80 });
  }
}

/** Make sounds that can be cut short: returns what silences them. */
export function stoppable(make: () => void): () => void {
  const a = audio();
  if (!a) return () => {};
  const own = a.ctx.createGain();
  own.connect(a.out);
  bus = own;
  try { make(); } finally { bus = null; }
  return () => own.disconnect();
}

/**
 * A slow ambient chord with a shimmer on top: used by the intro (root C) and
 * the platform boot screens (a different root per platform family).
 */
export function chord(rootHz = 130.81, length = 3.2, shimmer = true) {
  const a = audio();
  if (!a) return;
  const t0 = a.ctx.currentTime + 0.05;
  const filter = a.ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(400, t0);
  filter.frequency.exponentialRampToValueAtTime(3200, t0 + length * 0.45);
  filter.frequency.exponentialRampToValueAtTime(900, t0 + length);
  const bus = a.ctx.createGain();
  bus.gain.setValueAtTime(0, t0);
  bus.gain.linearRampToValueAtTime(0.16, t0 + length * 0.35);
  bus.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
  filter.connect(bus).connect(a.out);
  // Root, fifth, octave, major ninth, a little detune for width.
  for (const [mult, detune] of [[1, -6], [1.5, 4], [2, -3], [2.25, 7], [3, 0]] as const) {
    for (const type of ["sawtooth", "sine"] as const) {
      const osc = a.ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = rootHz * mult;
      osc.detune.value = detune;
      const g = a.ctx.createGain();
      g.gain.value = type === "sawtooth" ? 0.05 : 0.12;
      osc.connect(g).connect(filter);
      osc.start(t0);
      osc.stop(t0 + length + 0.1);
    }
  }
  if (shimmer) {
    [4, 5, 6, 8].forEach((m, i) => tone(rootHz * m, length * 0.3 + i * 0.14, 1.2, { gain: 0.035, attack: 0.05 }));
  }
}
