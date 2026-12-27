// The selected game's own music. It starts a moment after the shelf stops on a
// game, takes the place of the generated tune only once it can really be heard,
// and gives it back when the player moves on, or when nothing is found.
// The clips are streamed from Deezer (songs.rs); nothing is saved.

import type { Game, GameSongs, Song } from "../types";
import { api, fileUrl } from "../api";
import { holdMusic } from "./music";

const WAIT = 800; // ms on a game before anything is asked for
const FADE = 1.4; // seconds
const FRESH = 8 * 60_000; // the addresses work for about 15 minutes

const kept = new Map<number, { at: number; data: GameSongs }>();
async function songsOf(id: number): Promise<GameSongs> {
  const k = kept.get(id);
  if (k && Date.now() - k.at < FRESH) return k.data;
  const data = await api.gameSongs(id);
  kept.set(id, { at: Date.now(), data });
  return data;
}
export const forgetSongs = (id: number) => { kept.delete(id); };

let volume = 0.35;
let playing: Player | null = null;
/** Follows the music volume in the settings; 0 = music is off. */
export function setClipVolume(v: number) { volume = Math.max(0, Math.min(1, v)); }

/** One list of clips, each fading into the next, until stopped. */
class Player {
  private a = new Audio();
  private i = 0;
  private level = 0;
  private timer = 0;
  private last = 0;
  private gone = false;
  private stopping = false;
  private heard = false;

  constructor(private songs: Song[], private onSong: (s: Song | null) => void, private loop = true, private loud = 0) {
    this.a.preload = "auto";
    this.a.addEventListener("playing", () => {
      if (this.gone || this.stopping) return;
      this.heard = true;
      holdMusic(true);
      this.onSong(this.songs[this.i]);
      this.run();
    });
    this.a.addEventListener("ended", () => this.next());
    this.a.addEventListener("error", () => { if (!this.gone) this.fail(); });
    for (const e of ["blur", "focus"]) window.addEventListener(e, this.sync);
    document.addEventListener("visibilitychange", this.sync);
    this.load();
  }

  // Silent whenever this window is not the one in front, like the other music.
  private front = () => !document.hidden && document.hasFocus();
  private sync = () => {
    if (this.gone) return;
    if (!this.front()) { this.a.pause(); this.level = 0; clearInterval(this.timer); this.timer = 0; if (this.stopping) this.end(); }
    else if (this.a.paused && !this.stopping) this.play();
  };

  private load() {
    this.level = 0;
    this.a.volume = 0;
    this.a.src = fileUrl(this.songs[this.i].url) ?? "";
    if (this.front()) this.play();
  }
  private play() {
    this.a.play().catch((e) => { if (!this.gone && (e as Error).name === "NotAllowedError") this.end(); });
  }
  private next() {
    if (this.gone) return;
    if (this.stopping || (!this.loop && this.i === this.songs.length - 1)) { this.end(); return; }
    this.i = (this.i + 1) % this.songs.length;
    this.load();
  }
  /** A clip that will not play is dropped; with none left the tune comes back. */
  private fail() {
    this.songs = this.songs.filter((_, n) => n !== this.i);
    if (!this.songs.length || this.stopping) { this.end(); return; }
    this.i %= this.songs.length;
    this.load();
  }

  private run() {
    if (this.timer) return;
    this.last = performance.now();
    this.timer = window.setInterval(() => {
      const now = performance.now(), dt = (now - this.last) / 1000;
      this.last = now;
      const left = this.a.duration - this.a.currentTime;
      const out = this.stopping || left < FADE;
      this.level = Math.max(0, Math.min(1, this.level + (out ? -1 : 1) * (dt / (this.stopping ? 0.5 : FADE))));
      this.a.volume = this.level * Math.max(volume * 0.8, this.loud);
      if (this.stopping && this.level === 0) this.end();
    }, 50);
  }

  /** Fade out, then let the other music back in. */
  stop() {
    if (this.gone || this.stopping) return;
    this.stopping = true;
    this.onSong(null);
    if (!this.heard || this.a.paused || this.level === 0) this.end();
  }
  private end() {
    if (this.gone) return;
    this.gone = true;
    clearInterval(this.timer);
    this.a.pause();
    this.a.removeAttribute("src");
    this.a.load();
    for (const e of ["blur", "focus"]) window.removeEventListener(e, this.sync);
    document.removeEventListener("visibilitychange", this.sync);
    if (!this.stopping) this.onSong(null);
    if (playing === this) { playing = null; holdMusic(false); }
  }
}

function start(songs: Song[], onSong: (s: Song | null) => void, loop = true, loud = 0): Player | null {
  const before = playing;
  playing = null; // the one before fades out without waking the tune
  before?.stop();
  if (!songs.length) { holdMusic(false); return null; }
  return (playing = new Player([...songs], onSong, loop, loud));
}

/** Play a game's music after a short wait. Returns what stops it. */
export function playGameSong(game: Game, onSong: (s: Song | null) => void): () => void {
  let off = false;
  let player: Player | null = null;
  const t = window.setTimeout(async () => {
    try {
      const d = await songsOf(game.id);
      if (!off && d.songs.length) player = start(d.songs, onSong);
    } catch { /* offline: the usual music goes on */ }
  }, WAIT);
  return () => { off = true; clearTimeout(t); player?.stop(); };
}

/** Listen to one track in the picker. Returns what stops it. */
export function listen(s: Song, onEnd: () => void): () => void {
  const p = start([s], (now) => { if (!now) onEnd(); }, false, 0.25); // heard even with the music off
  return () => p?.stop();
}
