// Interface sounds, synthesised with the Web Audio API (no audio files):
// soft ticks for moving, a two-note chime for confirming, a falling note for
// back, and longer ambient chords for the start-up intro and platform boots.

export type Sfx = "move" | "select" | "back" | "open" | "jump" | "error" | "launch";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;
let volume = 0.6;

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
    } catch {
      return null;
    }
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return { ctx, out: master! };
}

export function configureSound(on: boolean, vol: number) {
  enabled = on;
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

let lastMove = 0;

export function play(s: Sfx) {
  switch (s) {
    case "move": {
      // Rate-limit while scrolling fast so it stays a soft patter.
      const now = performance.now();
      if (now - lastMove < 40) return;
      lastMove = now;
      tone(2100, 0, 0.045, { gain: 0.07, to: 1500 });
      tone(4200, 0, 0.02, { gain: 0.02 });
      return;
    }
    case "jump":
      tone(1500, 0, 0.05, { gain: 0.08 });
      tone(2000, 0.05, 0.07, { gain: 0.07 });
      return;
    case "select":
      tone(880, 0, 0.12, { gain: 0.13, type: "triangle" });
      tone(1320, 0.06, 0.2, { gain: 0.11, type: "triangle" });
      return;
    case "back":
      tone(700, 0, 0.13, { gain: 0.11, type: "triangle", to: 480 });
      return;
    case "open":
      tone(523, 0, 0.18, { gain: 0.08, type: "sine", attack: 0.02 });
      tone(784, 0.04, 0.22, { gain: 0.08, type: "sine", attack: 0.02 });
      return;
    case "error":
      tone(220, 0, 0.16, { gain: 0.1, type: "square", to: 160 });
      return;
    case "launch":
      [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.07, 0.5, { gain: 0.1, type: "triangle", attack: 0.01 }));
      return;
  }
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
