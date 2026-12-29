// Thin typed wrapper around the Tauri commands exposed by src-tauri/src/commands.rs.
// When the UI runs outside Tauri (plain `npm run dev` in a browser) every call is
// served by the in-memory mock in ./mock.ts, so the shelf can be developed and
// tested without the Rust side.

import type { RawPad } from "./lib/padtest";
import type {
  ArtKind, ArtOption, BookletData, EmulatorProfile, EmulatorsPageInfo, Game, IndieCandidate, PerfStats, Profile, Profiles, ScanReport, Settings, Song, GameSongs, Stats, GameExtras } from "./types";
import type { Battery } from "./components/PadBattery";
import { mockInvoke, mockListen } from "./mock";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri) return mockInvoke(cmd, args) as Promise<T>;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

/** Subscribe to a backend event. Returns an unsubscribe function. */
export async function onEvent<T>(name: string, cb: (payload: T) => void): Promise<() => void> {
  if (!isTauri) return mockListen(name, cb as (p: unknown) => void);
  const { listen } = await import("@tauri-apps/api/event");
  return listen<T>(name, (e) => cb(e.payload));
}

/** Turn a local file path into a URL the webview can load (asset protocol). */
let convert: ((p: string) => string) | null = null;
if (isTauri) {
  import("@tauri-apps/api/core").then((m) => (convert = m.convertFileSrc));
}
/** Square kept from a picture: top-left as fractions of width/height, side as a fraction of the shorter side. */
export interface AvatarCrop { x: number; y: number; size: number }

export function fileUrl(path: string | null, version?: number): string | null {
  if (!path) return null;
  if (!isTauri || /^(https?:|data:|blob:)/.test(path)) return path;
  if (!convert) return null;
  return convert(path) + (version ? `?v=${version}` : "");
}
/** Resolves once fileUrl() can produce asset URLs. */
export async function ready(): Promise<void> {
  if (!isTauri || convert) return;
  const m = await import("@tauri-apps/api/core");
  convert = m.convertFileSrc;
}

export interface ManualGameInput {
  title: string;
  platform: string;
  launchType: "exe" | "uri" | "command";
  launchTarget: string;
  args: string;
  workDir: string;
}

/** Windows HDR on the connected screens. */
export interface HdrState { supported: boolean; on: boolean }

/** A program that is open now (boost.rs). */
export interface OpenApp { name: string; path: string; mb: number }

/** The phone page (phone.rs). */
export interface PhoneInfo {
  on: boolean;
  error: "" | "port" | "network";
  address: string;
  networks: { ip: string; name: string }[];
  qr: { size: number; bits: string } | null; // "1" = dark
  ask: { id: string; name: string } | null; // a phone waiting to be let in
  phones: { id: string; name: string; seen: number }[];
}

export const api = {
  /** Full cover (back | spine | front): from a file, a link or pasted bytes; nothing = remove. */
  setWrap: (id: number, src: { path?: string; url?: string; data?: string }) =>
    call<Game>("set_wrap", { id, path: src.path ?? null, url: src.url ?? null, data: src.data ?? null }),
  /** Disc / cartridge, or only the side of the box; an empty source removes it. */
  setPart: (id: number, part: "disc" | "spine", src: { path?: string; url?: string; data?: string }) =>
    call<Game>(`set_${part}`, { id, path: src.path ?? null, url: src.url ?? null, data: src.data ?? null }),
  boxDisc: (id: number) => call<Game | null>("box_disc", { id }),
  boxBooklet: (id: number) => call<BookletData>("box_booklet", { id }),
  /** Scanned manuals to choose from (url = the scan's id). */
  bookletOptions: (id: number, query?: string) => call<ArtOption[]>("booklet_options", { id, query: query ?? null }),
  /** A scan's id, "made" = the app's own booklet, null = automatic again. */
  setBooklet: (id: number, pick: string | null) => call<BookletData>("set_booklet", { id, pick }),
  /** The game's own music, with addresses that work for some minutes. */
  gameSongs: (id: number) => call<GameSongs>("game_songs", { id }),
  songOptions: (query: string) => call<Song[]>("song_options", { query }),
  /** A track, a file, off; nothing = automatic again. */
  setGameSong: (id: number, pick: { track?: number; path?: string; off?: boolean }) =>
    call<void>("set_game_song", { id, track: pick.track ?? null, path: pick.path ?? null, off: !!pick.off }),
  lockKids: (on: boolean, pin?: string) => call<Settings>("lock_kids", { on, pin: pin ?? null }),
  quitApp: () => call<void>("quit_app"),
  openApps: () => call<OpenApp[]>("open_apps"),
  phoneState: (pairing: boolean, ip?: string) => call<PhoneInfo>("phone_state", { pairing, ip: ip ?? null }),
  phoneSet: (on: boolean) => call<void>("phone_set", { on }),
  phoneAnswer: (id: string, yes: boolean) => call<void>("phone_answer", { id, yes }),
  phoneForget: (id: string) => call<void>("phone_forget", { id }),
  phoneTyping: (f: { label: string; value: string } | null) => call<void>("phone_typing", { label: f?.label ?? null, value: f?.value ?? null }),
  raCheck: (user: string, key: string) => call<string>("ra_check", { user, key }),
  listGames: () => call<Game[]>("list_games"),
  updateGame: (game: Game) => call<Game>("update_game", { game }),
  addManualGame: (input: ManualGameInput) => call<Game>("add_manual_game", { input }),
  deleteGame: (id: number) => call<void>("delete_game", { id }),
  launchGame: (id: number) => call<void>("launch_game", { id }),
  mergeGames: (sourceId: number, targetId: number) => call<void>("merge_games", { sourceId, targetId }),
  unmergeGame: (id: number) => call<void>("unmerge_game", { id }),

  scanAll: () => call<ScanReport>("scan_all"),
  scanIndieFolders: () => call<IndieCandidate[]>("scan_indie_folders"),
  addIndieGames: (items: { title: string; exe: string; folder: string; hasMods: boolean }[]) =>
    call<number>("add_indie_games", { items }),
  /** Remember a games folder and add every game under it (nested folders included). */
  addGamesFolder: (path: string) => call<{ added: number; total: number }>("add_games_folder", { path }),

  setCoverFromPath: (id: number, path: string) => call<Game>("set_cover_from_path", { id, path }),
  setCoverFromBytes: (id: number, data: string) => call<Game>("set_cover_from_bytes", { id, data }),
  setCoverFromUrl: (id: number, url: string) => call<Game>("set_cover_from_url", { id, url }),
  clearCover: (id: number) => call<Game>("clear_cover", { id }),
  setBackgroundFromPath: (id: number, path: string | null) => call<Game>("set_background_from_path", { id, path }),
  setBackgroundFromUrl: (id: number, url: string) => call<Game>("set_background_from_url", { id, url }),
  setBackgroundFromBytes: (id: number, data: string) => call<Game>("set_background_from_bytes", { id, data }),
  /** Back of the box; `null` path removes it. */
  setBackFromPath: (id: number, path: string | null) => call<Game>("set_back_from_path", { id, path }),
  setBackFromUrl: (id: number, url: string) => call<Game>("set_back_from_url", { id, url }),
  setBackFromBytes: (id: number, data: string) => call<Game>("set_back_from_bytes", { id, data }),
  openUrl: (url: string) => call<void>("open_url", { url }),
  listProfiles: () => call<Profiles>("list_profiles"),
  saveProfile: (profile: Profile, currentPin?: string) => call<Profile>("save_profile", { profile, currentPin: currentPin ?? null }),
  deleteProfile: (id: number, pin?: string) => call<void>("delete_profile", { id, pin: pin ?? null }),
  checkProfilePin: (id: number, pin: string) => call<boolean>("check_profile_pin", { id, pin }),
  checkParentPin: (pin: string) => call<boolean>("check_parent_pin", { pin }),
  setHomeBackground: (path: string | null) => call<string | null>("set_home_background", { path }),
  savePicture: (slot: string, path: string | null) => call<string | null>("save_picture", { slot, path }),
  setProfileAvatar: (id: number, path: string | null, crop?: AvatarCrop) => call<void>("set_profile_avatar", { id, path, crop: crop ?? null }),
  avatarSource: (id: number) => call<string | null>("avatar_source", { id }),
  switchProfile: (id: number, pin?: string) => call<void>("switch_profile", { id, pin: pin ?? null }),
  getStats: (todayStart: number) => call<Stats>("get_stats", { todayStart }),
  rumble: (strong: number, weak: number, ms: number) => call<void>("rumble", { strong, weak, ms }),
  /** Choices from Steam / libretro / SteamGridDB; `query` searches a different name. */
  /** One page of choices; null = no more. `console`: those of one console only. */
  artOptions: (id: number, kind: ArtKind, query?: string, page = 0, console = "") =>
    call<ArtOption[] | null>("art_options", { id, kind, query: query ?? null, page, console: console || null }),
  /** Look online again for games still missing a cover or background. */
  refreshArt: () => call<void>("refresh_art"),
  rescanCoverFolder: () => call<number>("rescan_cover_folder"),

  getSettings: () => call<Settings>("get_settings"),
  saveSettings: (settings: Settings) => call<Settings>("save_settings", { settings }),

  emulatorsPage: () => call<EmulatorsPageInfo>("emulators_page"),
  /** False = the newest version was already there. */
  downloadEmulator: (preset: string) => call<boolean>("download_emulator", { preset }),
  cancelEmulatorDownload: () => call<void>("cancel_emulator_download"),
  openEmulator: (id: number) => call<void>("open_emulator", { id }),
  removeEmulator: (id: number) => call<void>("remove_emulator", { id }),
  /** Every pad's sticks, triggers and buttons, with no dead zone. */
  padRaw: () => call<RawPad[]>("pad_raw"),
  padBatteries: () => call<Battery[]>("pad_batteries"),
  tryNotice: (full: boolean) => call<void>("try_notice", { full }),
  listEmulators: () => call<EmulatorProfile[]>("list_emulators"),
  emulatorPresets: () => call<EmulatorProfile[]>("emulator_presets"),
  saveEmulator: (profile: EmulatorProfile) => call<EmulatorProfile>("save_emulator", { profile }),
  deleteEmulator: (id: number) => call<void>("delete_emulator", { id }),
  retroarchCores: (emulatorId: number) => call<string[]>("retroarch_cores", { emulatorId }),

  perfStats: () => call<PerfStats>("perf_stats"),
  openDataDir: () => call<void>("open_data_dir"),
  setFullscreen: (on: boolean) => call<void>("set_fullscreen", { on }),
  showWindow: () => call<void>("show_window"),
  minimizeWindow: () => call<void>("minimize_window"),
  applyUiScale: (scale: number) => call<number>("apply_ui_scale", { scale }),
  importSteamPlaytime: () => call<number>("import_steam_playtime"),
  gameExtras: (id: number) => call<GameExtras>("game_extras", { id }),
  saveMedia: (slot: string, path: string | null) => call<string | null>("save_media", { slot, path }),
  hdrState: () => call<HdrState>("hdr_state"),
  setHdr: (on: boolean) => call<HdrState>("set_hdr", { on }),
  gamebarButton: () => call<boolean>("gamebar_button"),
  setGamebarButton: (on: boolean) => call<void>("set_gamebar_button", { on }),
  backupCreate: (dest: string) => call<number>("backup_create", { dest }),
  backupRestore: (src: string) => call<void>("backup_restore", { src }),
  closeGame: (id: number) => call<void>("close_game", { id }),
  muteGame: (mute: boolean) => call<void>("mute_game", { mute }),
  power: (action: "sleep" | "restart" | "shutdown") => call<void>("power", { action }),

  appVersion: () => call<string>("app_version"),
  checkUpdate: () => call<{ version: string; notes: string } | null>("check_update"),
  installUpdate: () => call<void>("install_update"),
};

/** Base64-encode binary data (used for pasted / dropped image blobs). */
export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    bin += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  return btoa(bin);
}
