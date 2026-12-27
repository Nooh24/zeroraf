// Soft background music for the shelves and the platform screen, generated
// with the Web Audio API (no audio files, nothing copied): slow pad chords with
// a few bell notes on top. Each platform family has its own key, colour and
// rhythm; the platform screen has a calm theme of its own.

import type { Family } from "./platforms";
import { setClipVolume } from "./gameSong";

export type MusicTheme = Family | "home";

/** "platform": each platform its own tune; the others play everywhere. */
export type MusicStyle = "platform" | "calm" | "piano" | "lofi" | "synthwave" | "space" | "rain" | "chiptune";

export const MUSIC_STYLES: { id: MusicStyle; name: string }[] = [
  { id: "platform", name: "لحن لكل منصة" },
  { id: "calm", name: "هادئ" },
  { id: "piano", name: "بيانو" },
  { id: "lofi", name: "لو-فاي" },
  { id: "synthwave", name: "سينث ويف" },
  { id: "space", name: "فضاء" },
  { id: "rain", name: "مطر" },
  { id: "chiptune", name: "ألعاب قديمة 8-بت" },
];

interface Theme {
  root: number; // Hz
  chords: number[][]; // semitone offsets from the root, one chord per bar
  bar: number; // seconds per chord
  pad: OscillatorType;
  bell: OscillatorType;
  scale: number[]; // bell notes (semitones above root * 2)
  bells: number; // bell notes per bar
  cutoff: number; // pad brightness
  padLevel?: number; // 0 = no pad (default 1)
  bellDecay?: number; // seconds (default 1.6)
  bellLevel?: number; // multiplier (default 1)
  arp?: { wave: OscillatorType; per: number; octave: number; level: number }; // notes per bar from the chord
  drums?: boolean; // soft kick and hat
  noise?: "rain" | "vinyl";
}

const STYLES: Record<Exclude<MusicStyle, "platform">, Theme> = {
  calm:      { root: 130.81, chords: [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 17]], bar: 7, pad: "sawtooth", bell: "sine", scale: [0, 2, 4, 7, 9, 12, 14], bells: 3, cutoff: 900 },
  piano:     { root: 130.81, chords: [[0, 4, 7, 11], [5, 9, 12, 16], [9, 12, 16, 19], [7, 11, 14, 17]], bar: 6, pad: "sine", bell: "triangle", scale: [0, 2, 4, 7, 9, 11, 12, 14], bells: 6, cutoff: 600,
    padLevel: 0.35, bellDecay: 2.6, bellLevel: 1.6, arp: { wave: "triangle", per: 6, octave: 2, level: 0.05 } },
  lofi:      { root: 116.54, chords: [[0, 3, 7, 10, 14], [5, 8, 12, 15], [10, 14, 17, 21], [3, 7, 10, 14]], bar: 4.8, pad: "triangle", bell: "sine", scale: [0, 3, 5, 7, 10, 12], bells: 2, cutoff: 700,
    padLevel: 0.9, drums: true, noise: "vinyl" },
  synthwave: { root: 110.0, chords: [[0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17]], bar: 4, pad: "sawtooth", bell: "square", scale: [0, 3, 7, 10, 12, 15], bells: 2, cutoff: 1500,
    arp: { wave: "sawtooth", per: 8, octave: 0.5, level: 0.05 }, drums: true, bellLevel: 0.7 },
  space:     { root: 87.31, chords: [[0, 7, 12, 15], [5, 12, 17, 20], [3, 10, 15, 19], [-2, 5, 10, 14]], bar: 11, pad: "sawtooth", bell: "sine", scale: [0, 7, 12, 14, 19, 24], bells: 2, cutoff: 500,
    bellDecay: 4, bellLevel: 0.8 },
  rain:      { root: 123.47, chords: [[0, 4, 7, 11], [9, 12, 16], [5, 9, 12, 16], [4, 7, 11, 14]], bar: 8, pad: "sine", bell: "sine", scale: [0, 4, 7, 11, 12, 16], bells: 2, cutoff: 700,
    padLevel: 1.2, noise: "rain", bellDecay: 2.4 },
  chiptune:  { root: 130.81, chords: [[0, 4, 7], [9, 12, 16], [5, 9, 12], [7, 11, 14]], bar: 3.2, pad: "square", bell: "square", scale: [0, 4, 7, 12], bells: 0, cutoff: 2200,
    padLevel: 0.4, arp: { wave: "square", per: 16, octave: 2, level: 0.03 } },
};

const THEMES: Record<MusicTheme, Theme> = {
  home:        { root: 130.81, chords: [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 17]], bar: 7, pad: "sawtooth", bell: "sine", scale: [0, 2, 4, 7, 9, 12, 14], bells: 3, cutoff: 900 },
  playstation: { root: 110.0,  chords: [[0, 3, 7, 10], [5, 8, 12, 15], [8, 12, 15, 19], [7, 10, 14, 17]], bar: 8, pad: "sawtooth", bell: "sine", scale: [0, 3, 5, 7, 10, 12, 15], bells: 2, cutoff: 750 },
  xbox:        { root: 123.47, chords: [[0, 7, 12, 14], [5, 12, 17, 19], [3, 10, 15, 17], [7, 14, 19, 21]], bar: 6, pad: "sawtooth", bell: "triangle", scale: [0, 2, 7, 9, 12, 14, 19], bells: 4, cutoff: 1100 },
  nintendo:    { root: 146.83, chords: [[0, 4, 7, 12], [5, 9, 12, 17], [7, 11, 14, 19], [4, 7, 11, 16]], bar: 5, pad: "triangle", bell: "triangle", scale: [0, 2, 4, 7, 9, 12, 16], bells: 5, cutoff: 1600 },
  sega:        { root: 138.59, chords: [[0, 4, 7, 10], [5, 9, 12, 15], [2, 5, 9, 12], [7, 11, 14, 17]], bar: 5, pad: "square", bell: "square", scale: [0, 2, 4, 7, 9, 10, 12], bells: 4, cutoff: 1300 },
  retro:       { root: 130.81, chords: [[0, 4, 7], [9, 12, 16], [5, 9, 12], [7, 11, 14]], bar: 4, pad: "square", bell: "square", scale: [0, 4, 7, 12, 16, 19, 24], bells: 6, cutoff: 1800 },
  pc:          { root: 116.54, chords: [[0, 3, 7, 14], [8, 12, 15, 19], [3, 7, 10, 14], [10, 14, 17, 22]], bar: 7, pad: "sawtooth", bell: "sine", scale: [0, 3, 5, 7, 10, 12, 14], bells: 3, cutoff: 800 },
};

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;
let volume = 0.35;
let style: MusicStyle = "platform";
let current: string | null = null;
let noiseBuf: AudioBuffer | null = null;
let rainSrc: AudioBufferSourceNode | null = null;
let themeBus: GainNode | null = null;
let timer = 0;
let step = 0;

function audio(): AudioContext | null {
  if (!ctx) {
    try {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = volume * 0.5;
      master.connect(ctx.destination);
      // Silent whenever ZERORAF is not the window in front (a game, another app).
      const sync = () => {
        if (!ctx) return;
        if (document.hidden || !document.hasFocus()) ctx.suspend().catch(() => {});
        else if (current) ctx.resume().catch(() => {});
      };
      document.addEventListener("visibilitychange", sync);
      window.addEventListener("blur", sync);
      window.addEventListener("focus", sync);
    } catch {
      return null;
    }
  }
  if (ctx.state === "suspended" && !document.hidden && document.hasFocus()) ctx.resume().catch(() => {});
  return ctx;
}

export function configureMusic(on: boolean, vol: number, st: MusicStyle = "platform") {
  enabled = on;
  if (st !== style) {
    style = st;
    const was = lastTheme;
    const go = wanted ?? was;
    silence();
    if (on && go) playMusic(go);
  }
  volume = Math.max(0, Math.min(1, vol));
  if (master && ctx) master.gain.setTargetAtTime(volume * 0.5, ctx.currentTime, 0.3);
  setClipVolume(on ? volume : 0);
  if (!on) stopMusic();
}

/** A game's own music is playing: the generated tune waits, and comes back after it. */
let held = false;
let wanted: MusicTheme | null = null;
export function holdMusic(on: boolean) {
  if (held === on) return;
  held = on;
  if (on) silence();
  else if (wanted) playMusic(wanted);
}

/** Play a theme (no-op if it's already playing). */
let lastTheme: MusicTheme | null = null;

export function playMusic(theme: MusicTheme) {
  lastTheme = theme;
  wanted = theme;
  if (!enabled || held) return;
  // In a single style the tune carries on from one screen to the next.
  const key = style === "platform" ? `p:${theme}` : style;
  if (current === key) return;
  silence();
  const c = audio();
  if (!c || !master) return;
  current = key;
  step = 0;
  const bus = c.createGain();
  bus.gain.setValueAtTime(0, c.currentTime);
  bus.gain.linearRampToValueAtTime(1, c.currentTime + 3);
  // A little echo makes the bells feel spacious.
  const delay = c.createDelay(1);
  delay.delayTime.value = 0.42;
  const fb = c.createGain();
  fb.gain.value = 0.32;
  delay.connect(fb).connect(delay);
  delay.connect(bus);
  bus.connect(master);
  themeBus = bus;
  const t = style === "platform" ? THEMES[theme] : STYLES[style];
  if (t.noise === "rain") startRain(c, bus);
  const tick = () => {
    if (current !== key || themeBus !== bus) return;
    bar(c, bus, delay, t, step++);
    timer = window.setTimeout(tick, t.bar * 1000);
  };
  tick();
}

export function stopMusic() {
  wanted = null;
  silence();
}

function silence() {
  clearTimeout(timer);
  if (rainSrc) { const r = rainSrc; rainSrc = null; setTimeout(() => { try { r.stop(); } catch { /* already stopped */ } }, 4000); }
  current = null;
  if (themeBus && ctx) {
    const b = themeBus;
    b.gain.cancelScheduledValues(ctx.currentTime);
    b.gain.setTargetAtTime(0, ctx.currentTime, 0.6);
    setTimeout(() => b.disconnect(), 4000);
  }
  themeBus = null;
}

function bar(c: AudioContext, bus: GainNode, echo: DelayNode, t: Theme, n: number) {
  const t0 = c.currentTime + 0.05;
  const len = t.bar;
  const chord = t.chords[n % t.chords.length];
  // Pad: each chord fades in and overlaps the next one.
  const filter = c.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(t.cutoff * 0.6, t0);
  filter.frequency.linearRampToValueAtTime(t.cutoff, t0 + len * 0.5);
  filter.frequency.linearRampToValueAtTime(t.cutoff * 0.7, t0 + len + 2);
  const pad = c.createGain();
  pad.gain.setValueAtTime(0, t0);
  const padPeak = 0.06 * (t.padLevel ?? 1);
  pad.gain.linearRampToValueAtTime(padPeak, t0 + len * 0.35);
  pad.gain.setValueAtTime(padPeak, t0 + len * 0.8);
  pad.gain.linearRampToValueAtTime(0, t0 + len + 2.2);
  filter.connect(pad).connect(bus);
  for (const semi of chord) {
    for (const det of [-7, 7]) {
      const o = c.createOscillator();
      o.type = t.pad;
      o.frequency.value = t.root * Math.pow(2, semi / 12);
      o.detune.value = det;
      const g = c.createGain();
      g.gain.value = t.pad === "square" ? 0.18 : 0.3;
      o.connect(g).connect(filter);
      o.start(t0);
      o.stop(t0 + len + 2.4);
    }
  }
  // Soft bass on the chord's root.
  const bass = c.createOscillator();
  bass.type = "sine";
  bass.frequency.value = (t.root / 2) * Math.pow(2, chord[0] / 12);
  const bg = c.createGain();
  bg.gain.setValueAtTime(0, t0);
  bg.gain.linearRampToValueAtTime(0.12, t0 + 1.2);
  bg.gain.linearRampToValueAtTime(0, t0 + len + 1);
  bass.connect(bg).connect(bus);
  bass.start(t0);
  bass.stop(t0 + len + 1.2);
  // Bells: a few random notes from the theme's scale, two octaves up.
  for (let i = 0; i < t.bells; i++) {
    if (Math.random() < 0.25) continue;
    const at = t0 + (len / t.bells) * i + Math.random() * 0.3;
    const semi = t.scale[Math.floor(Math.random() * t.scale.length)];
    const o = c.createOscillator();
    o.type = t.bell;
    o.frequency.value = t.root * 4 * Math.pow(2, semi / 12);
    const g = c.createGain();
    const peak = (t.bell === "square" ? 0.012 : 0.03) * (t.bellLevel ?? 1);
    const decay = t.bellDecay ?? 1.6;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    o.connect(g);
    g.connect(bus);
    g.connect(echo);
    o.start(at);
    o.stop(at + decay + 0.1);
  }
  // Arpeggio: the chord's notes in turn.
  if (t.arp) {
    const a = t.arp;
    const stepLen = len / a.per;
    for (let i = 0; i < a.per; i++) {
      const at = t0 + i * stepLen;
      const semi = chord[i % chord.length] + (i % (chord.length * 2) >= chord.length ? 12 : 0);
      const o = c.createOscillator();
      o.type = a.wave;
      o.frequency.value = t.root * a.octave * Math.pow(2, semi / 12);
      const f = c.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = t.cutoff * 1.4;
      const g = c.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(a.level, at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, at + Math.min(stepLen * 1.8, 1.2));
      o.connect(f).connect(g);
      g.connect(bus);
      if (a.wave !== "sawtooth") g.connect(echo);
      o.start(at);
      o.stop(at + Math.min(stepLen * 1.8, 1.2) + 0.05);
    }
  }
  if (t.noise === "vinyl") crackle(c, bus, t0, len);
  // Soft drums: kick on 1 and 3, hat on the off-beats.
  if (t.drums) {
    const beat = len / 4;
    for (let i = 0; i < 4; i++) {
      const at = t0 + i * beat;
      if (i % 2 === 0) {
        const o = c.createOscillator();
        o.type = "sine";
        o.frequency.setValueAtTime(110, at);
        o.frequency.exponentialRampToValueAtTime(42, at + 0.18);
        const g = c.createGain();
        g.gain.setValueAtTime(0.16, at);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
        o.connect(g).connect(bus);
        o.start(at);
        o.stop(at + 0.35);
      }
      const h = c.createBufferSource();
      h.buffer = noise(c);
      const hf = c.createBiquadFilter();
      hf.type = "highpass";
      hf.frequency.value = 7000;
      const hg = c.createGain();
      const hat = at + beat / 2;
      hg.gain.setValueAtTime(0.025, hat);
      hg.gain.exponentialRampToValueAtTime(0.0001, hat + 0.06);
      h.connect(hf).connect(hg).connect(bus);
      h.start(hat, Math.random());
      h.stop(hat + 0.08);
    }
  }
}

function noise(c: AudioContext): AudioBuffer {
  if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

/** Rain under the music: looping filtered noise, stopped with the music. */
function startRain(c: AudioContext, bus: GainNode) {
  const src = c.createBufferSource();
  src.buffer = noise(c);
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 1400;
  f.Q.value = 0.5;
  const g = c.createGain();
  g.gain.value = 0.05;
  src.connect(f).connect(g).connect(bus);
  src.start();
  rainSrc = src;
}

/** Record crackle for one bar: sparse clicks. */
function crackle(c: AudioContext, bus: GainNode, t0: number, len: number) {
  const src = c.createBufferSource();
  src.buffer = noise(c);
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = "highpass";
  f.frequency.value = 2500;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t0);
  for (let at = t0; at < t0 + len; at += 0.05 + Math.random() * 0.25) {
    g.gain.setValueAtTime(0.02 + Math.random() * 0.03, at);
    g.gain.setValueAtTime(0, at + 0.004);
  }
  src.connect(f).connect(g).connect(bus);
  src.start(t0);
  src.stop(t0 + len);
}
