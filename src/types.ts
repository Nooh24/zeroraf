import type { MusicStyle } from "./lib/music";
// Shared data shapes. These mirror the Rust structs in src-tauri/src/models.rs
// (serde serialises them in camelCase).

export type LaunchType = "exe" | "uri" | "shell" | "emulator" | "command";

export interface Game {
  id: number;
  source: string; // steam | epic | gog | xbox | ea | ubisoft | battlenet | amazon | riot | itch | emu:<id> | indie | manual
  sourceId: string;
  title: string;
  platform: string; // display platform key, see lib/platforms.ts
  launchType: LaunchType;
  launchTarget: string;
  args: string;
  workDir: string;
  runAsAdmin: boolean;
  preScript: string;
  postScript: string;
  installDir: string;
  installSize: number; // bytes, 0 = unknown
  region: string;
  serial: string;
  tags: string[];
  badges: string[];
  favorite: boolean;
  hidden: boolean;
  installed: boolean;
  coverFull: string | null; // absolute path to 1000px cover
  coverThumb: string | null; // absolute path to 400px cover
  coverSpine?: string | null; // spine of a full cover
  discArt?: string | null; // its own disc or cartridge: a cut-out (.png) or a label (.jpg)
  boxFrom?: string; // console whose box a PC game wears
  boxCase?: string; // kind of box chosen by the user, "" = automatic
  boxScan?: boolean; // the cover is a scan of the real box: shown whole
  coverSource: string; // none | local | folder | user | sgdb
  background: string | null;
  coverBack?: string | null; // back of the box, set by the user
  colors: string[]; // [dominant, secondary] hex colors (cover or icon)
  emulatorId: number | null;
  core: string;
  romPath: string;
  playtime: number; // seconds
  lastPlayed: number; // unix seconds, 0 = never
  addedAt: number;
  updatedAt: number; // used for cache busting images
  mergedInto: number | null;
  status?: PlayStatus; // per profile
  rating?: number; // 0 = not rated, 1..5
  bgX?: number; // background focus point, %
  bgY?: number;
  adult?: boolean; // hidden from kids profiles
  arabic?: "" | "on" | "off"; // translated to Arabic; "" = as its name says (lib/tidy.ts)
  hdr?: "" | "on" | "off"; // Windows HDR while it runs; "" = as in the settings
}

export interface EmulatorProfile {
  id: number;
  name: string;
  preset: string;
  exePath: string;
  argsTemplate: string;
  romDirs: string[];
  extensions: string[];
  platform: string;
  defaultCore: string;
  enabled: boolean;
}

/** A sticker on the machine: x in % of the width, y 0-100 down its top and 100-200 down its front. */
export interface Sticker { id: string; s: string; x: number; y: number; r: number; k: number; /** the user's own picture */ file?: string }
export interface DeviceLook { color?: string; stickers?: Sticker[] }

/** A folder of games made by the user. Its key as a group is "my-<id>". */
export interface Collection { id: string; name: string; color?: string; /** a sticker as its badge */ icon?: string; games: number[] }

export interface Settings {
  childLock: boolean; // the app cannot be closed or left
  raUser: string; // RetroAchievements
  raKey: string;
  /** Notice when a controller's battery is low or charged. */
  batteryAlerts: boolean;
  /** Where downloaded emulators go (empty = the usual place). */
  emulatorsDir: string;
  /** Starting a game: the disc goes into the machine, the box comes closer, or nothing. */
  launchStyle: "disc" | "zoom" | "off";
  /** Colour and stickers of the machine a game goes into, by console ("all" = every one). */
  deviceLooks: Record<string, DeviceLook>;
  /** Boxes sound like what they are made of when opened. */
  boxSounds: boolean;
  /** The user's own folders of games. */
  collections: Collection[];
  achievementAlerts: boolean; // Windows notification while playing
  scanners: Record<string, boolean>;
  indieFolders: string[];
  accentColor: string;
  animationSpeed: number; // 0.5 .. 2
  showPerf: boolean;
  autostart: boolean;
  fullscreen: boolean;
  scanOnStart: boolean;
  sgdbKey: string;
  sgdbAuto: boolean;
  minimizeOnLaunch: boolean;
  autoArt: boolean; // fetch missing covers / backgrounds online
  caseStyle: "physical" | "digital"; // real box proportions per platform, or 2:3
  showBand: boolean; // platform band on top of each case
  bgStrength: number; // background image visibility 0..1
  sounds: boolean;
  soundVolume: number; // 0..1
  intro: boolean; // start-up animation
  homeScreen: boolean; // start on the platform screen
  updateUrl: string; // latest.json address for in-app updates ("" = built-in)
  music: boolean; // generated music on shelves and the platform screen
  musicVolume: number;
  gameMusic: boolean; // the selected game's own music, when it is found
  rumble: boolean; // controller vibration
  discord: boolean; // "Playing" status on Discord
  discordAppId: string;
  askProfile: boolean; // ask who is playing at start-up
  soundPack: SoundPack;
  shelfLayout: ShelfLayout;
  language: "ar" | "en";
  musicStyle: MusicStyle;
  /** Per platform folder on the platform screen, keyed by group. */
  folders: Record<string, FolderStyle>;
  uiScale: number; // 0 = automatic
  themes: SavedTheme[];
  breakMinutes: number; // break reminder, 0 = off
  seenVersion: string; // last version whose "What's new" was shown
  /** Quick menu from a pad: Select + Start together, the Xbox / PS button, or both. */
  guideMode: "combo" | "button" | "both";
  /** Platform folders in the user's order ("all" = All games). */
  folderOrder: string[];
  /** Keyboard keys the user changed: button -> key (e.key, lower case). */
  keyBindings: Partial<Record<Action, string>>;
  tvMargin: number; // % of the screen kept clear at the edges
  fontAr: string;
  fontEn: string;
  shelfTop: number; // % of screen height
  shelfSize: number; // share of screen height
  focusStyle: "pop" | "flat";
  homeLayout: HomeLayout;
  homeTop: number;
  homeSize: number;
  homeBg: "logo" | "default" | "image" | "game";
  homeBgFile: string;
  homeBgX: number;
  homeBgY: number;
  homeBgDim: number;
  homeLogoDim: number; // the same for the logo picture
  homeLive: boolean; // the logo picture moves
  hdrGames: boolean; // Windows HDR on while a game runs
  boost: boolean; // performance mode: close these programs while a game runs
  boostApps: BoostApp[];
}
export interface BoostApp { name: string; path: string }

export type SoundPack = "classic" | "soft" | "retro" | "crystal" | "wood" | "space";
/** The platform folders: covers on an arc, or arcade machines. */
export type HomeLayout = "arc" | "arcade" | "simple";

/** A game's own music (songs.rs): clips on Deezer, or the user's file. */
export interface Song { id: number; title: string; artist: string; album: string; url: string }
export interface GameSongs { mode: "auto" | "off" | "song" | "file"; songs: Song[] }

/** What is in a game's box besides the disc (contents.rs). */
export interface Manual { id: string; title: string; pages: number; base: string; cover: string | null; coverSpread: boolean; spreads: boolean; shape: number; coverShape: number }
export interface AboutGame { overview: string; developer: string; publisher: string; released: string; players: string; rating: string; genres: string[] }
export interface BookletData { manual: Manual | null; about: AboutGame | null; shots: string[] }
export type ShelfLayout = "arc" | "coverflow" | "big" | "library" | "grid";

export interface PerfStats {
  cpu: number;
  gpu: number | null;
  ramUsed: number;
  ramTotal: number;
}

export interface IndieCandidate {
  folder: string;
  title: string;
  exes: { path: string; size: number }[];
  suggested: string;
  alreadyAdded: boolean;
  hasMods: boolean;
}

/** A cover / background choice from Steam, libretro or SteamGridDB. */
export interface ArtOption {
  url: string;
  thumb: string;
  width: number;
  height: number;
  source: string;
}

export type ArtKind = "cover" | "background" | "back" | "wrap" | "disc" | "spine" | "booklet";

/** One line of the emulators page (see src-tauri/src/emudl.rs). */
export interface EmulatorCard {
  preset: string;
  name: string;
  console: string;
  needs: "" | "bios" | "firmware";
  site: string;
  profile: EmulatorProfile | null;
  ready: boolean;
  managed: boolean;
  version: string;
  downloading: boolean;
  /** The program chosen for it is another emulator (its name). */
  wrong: string;
}
export interface EmulatorsPageInfo { cards: EmulatorCard[]; dir: string; noRuntime: boolean }

export interface ScanReport {
  found: Record<string, number>;
  errors: string[];
  total: number;
}

export type SortMode = "alpha" | "recent" | "playtime" | "added" | "rating";

/** Logical input actions produced by the gamepad / keyboard layer. */
/** Customisation of one platform folder; empty values keep the default. */
export interface FolderStyle {
  name?: string;
  color?: string;
  image?: string; // picture on the tile instead of the covers
  background?: string; // platform-screen background while it is selected
  bgX?: number;
  bgY?: number;
  emblem?: string; // the user's own logo instead of the drawn device shape
  intro?: string; // the user's own intro: picture, GIF / WebP, or MP4 / WebM video
  hidden?: boolean;
  layout?: ShelfLayout; // its own way of showing the games
}

export type Action =
  | "up" | "down" | "left" | "right"
  | "a" | "b" | "x" | "y"
  | "lb" | "rb" | "lt" | "rt" | "r3" | "l3"
  | "start" | "select" | "guide"
  | "layout"; // L1 + R1 together

export type PlayStatus = "" | "playing" | "completed" | "backlog" | "dropped";

export interface Profile { id: number; name: string; color: string; avatar?: string | null; avatarV?: number; hasPin?: boolean; kids?: boolean; /** only when saving: "" removes */ pin?: string | null }
export interface Profiles { profiles: Profile[]; active: number }

export interface Stats {
  totalSecs: number;
  weekSecs: number;
  monthSecs: number;
  gamesPlayed: number;
  sessions: number;
  days: { start: number; secs: number }[];
  topGames: { id: number; title: string; platform: string; secs: number }[];
  topPlatforms: { platform: string; secs: number }[];
}
export interface SavedTheme { name: string; look: Partial<Settings> }

/** Hours and achievements the game's own launcher keeps on this PC. */
export interface Achievement {
  id: string;
  name: string;
  description: string;
  image: string;
  achieved: boolean;
  unlockedAt: number; // unix seconds, 0 = locked
  rarity: number; // % of players who have it
}
export interface GameExtras {
  launcher: string; // "Steam" | "GOG Galaxy" | "" (keeps nothing on the PC)
  launcherMinutes: number | null;
  launcherLastPlayed: number | null;
  achievements: { total: number; achieved: number; list: Achievement[] } | null;
}
