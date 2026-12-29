// In-memory backend used when the UI runs in a normal browser (no Tauri).
// Gives stage-1 demo data and lets every screen be exercised without Rust.
// Add ?many=1 to the URL to generate 1500 games for performance testing.

import type { GameSongs, BookletData, EmulatorProfile, Game, Profile, Settings } from "./types";

const listeners = new Map<string, Set<(p: unknown) => void>>();
export function mockListen(name: string, cb: (p: unknown) => void): () => void {
  if (!listeners.has(name)) listeners.set(name, new Set());
  listeners.get(name)!.add(cb);
  return () => listeners.get(name)!.delete(cb);
}
function emit(name: string, payload: unknown) {
  listeners.get(name)?.forEach((cb) => cb(payload));
}

// Fictional demo titles (no real products are depicted).
const TITLES: [string, string, string][] = [
  ["Neon Drift Horizon", "steam", "pc"], ["Ashes of Valdren", "steam", "pc"],
  ["Skyward Lanterns", "epic", "pc"], ["The Hollow Crown", "gog", "pc"],
  ["Iron Tide Tactics", "xbox", "pc"], ["Pixel Garden", "itch", "pc"],
  ["Crimson Rally 3", "ea", "pc"], ["Moonwell Chronicles", "emu:1", "ps2"],
  ["Starlit Kart DX", "emu:2", "switch"], ["Echoes Below", "indie", "pc"],
  ["Frostbound", "ubisoft", "pc"], ["Tiny Knights", "emu:3", "gamecube"],
  ["Orbital Siege", "battlenet", "pc"], ["Desert Mirage", "amazon", "pc"],
  ["Arcane Arena", "riot", "pc"], ["Velvet Noir", "steam", "pc"],
  ["Blocky Builders", "manual", "pc"], ["Sunken Temple", "emu:4", "ps3"],
  ["Retro Racer", "emu:5", "snes"], ["Ghost Signal", "steam", "pc"],
  ["Copper Canyon", "gog", "pc"], ["Wild Bloom", "epic", "pc"], ["Zero Gravity Golf", "indie", "pc"],
  ["Crimson Circuit", "manual", "switch2"], ["Ember Parade", "manual", "switch2"],
];

const PALETTES = [
  ["#ff4d6d", "#3a0ca3"], ["#06d6a0", "#073b4c"], ["#ffd166", "#ef476f"], ["#4cc9f0", "#3a0ca3"],
  ["#f77f00", "#003049"], ["#90be6d", "#277da1"], ["#b5179e", "#480ca8"], ["#e9c46a", "#264653"],
];

/** Simple procedural SVG "cover art" so the demo shows real images. */
function svgCover(title: string, a: string, b: string, seed: number): string {
  const circles = Array.from({ length: 6 }, (_, i) => {
    const x = (seed * 37 + i * 71) % 400, y = (seed * 53 + i * 97) % 600, r = 30 + ((seed + i * 13) % 90);
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${i % 2 ? a : "#ffffff"}" opacity="0.18"/>`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">
<defs><linearGradient id="g" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
<rect width="400" height="600" fill="url(#g)"/>${circles}
<text x="200" y="520" font-family="Segoe UI, sans-serif" font-size="34" font-weight="800" fill="#fff" text-anchor="middle">${title.replace(/&/g, "&amp;")}</text></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

const now = Math.floor(Date.now() / 1000);
function makeGame(i: number, title: string, source: string, platform: string, withCover: boolean): Game {
  const [a, b] = PALETTES[i % PALETTES.length];
  const cover = withCover ? svgCover(title, a, b, i) : null;
  const isEmu = source.startsWith("emu:");
  return {
    id: i + 1, source, sourceId: String(i), title, platform,
    launchType: isEmu ? "emulator" : source === "steam" ? "uri" : "exe",
    launchTarget: "", args: "", workDir: "", runAsAdmin: false, preScript: "", postScript: "",
    installDir: "", installSize: (i * 7919 % 90 + 1) * 1024 ** 3 / 2,
    region: isEmu ? ["USA", "Europe", "Japan"][i % 3] : "",
    serial: platform === "ps2" ? `SLUS-2${(i * 131) % 1000}` : "",
    tags: i % 5 === 0 ? ["4K"] : i % 7 === 0 ? ["Mods"] : [],
    badges: [], favorite: i % 6 === 0, hidden: false, installed: true,
    coverFull: cover, coverThumb: cover, coverSource: cover ? "user" : "none", background: null,
    colors: [a, b], emulatorId: isEmu ? Number(source.slice(4)) : null, core: "", romPath: "",
    playtime: (i * 3571) % 200000, lastPlayed: i % 3 ? now - i * 86400 : 0,
    addedAt: now - i * 3600 * 20, updatedAt: now, mergedInto: null,
    status: (["", "playing", "completed", "backlog", ""] as const)[i % 5], rating: i % 4 === 0 ? 4 : 0,
  };
}

const phone = { on: false, error: "", networks: [{ ip: "192.168.1.20", name: "Wi-Fi" }, { ip: "10.0.0.4", name: "Ethernet" }], ask: null as { id: string; name: string } | null, phones: [] as { id: string; name: string; seen: number }[] };
if (typeof window !== "undefined") Object.assign(window, { __phone: phone, __emit: emit });
const many = typeof location !== "undefined" && location.search.includes("many");
let games: Game[] = TITLES.map(([t, s, p], i) => makeGame(i, t, s, p, i % 4 !== 3));
if (many) {
  const extra: Game[] = [];
  for (let i = games.length; i < 1500; i++) {
    const [t, s, p] = TITLES[i % TITLES.length];
    extra.push(makeGame(i, `${t} ${Math.floor(i / TITLES.length) + 1}`, s, p, i % 4 !== 3));
  }
  games = games.concat(extra);
}
// "?scan": every box has a scanned front, spine and back, like the user's PS2 games.
if (typeof location !== "undefined" && location.search.includes("scan")) {
  const strip = (g: Game) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="60" height="800"><rect width="60" height="800" fill="${g.colors[1]}"/><rect width="60" height="70" fill="#fff"/><text transform="translate(20 100) rotate(90)" font-size="30" font-weight="800" fill="#fff" font-family="Segoe UI">${g.title.replace(/&/g, "")}</text></svg>`);
  games = games.map((g, i) => ({ ...g, boxScan: true, coverFull: svgCover(g.title, g.colors[0], g.colors[1], i), coverThumb: svgCover(g.title, g.colors[0], g.colors[1], i), coverSpine: strip(g), coverBack: svgCover("BACK", g.colors[1], g.colors[0], i + 3) }));
}

// "?case=switch2": every game in the box of one console.
const inCase = typeof location !== "undefined" ? new URLSearchParams(location.search).get("case") ?? "" : "";
if (inCase) games = games.map((g) => ({ ...g, boxCase: inCase }));

// "?real": a few real games with their real box scans, from _pv/real.json (not in the repository).
const booklets = new Map<number, BookletData>();
let real = typeof location !== "undefined" && location.search.includes("real");
async function loadReal() {
  real = false;
  const list = await fetch("/_pv/real.json").then((r) => r.json());
  games = list.map((x: any, i: number) => {
    const g = makeGame(i, x.title, x.platform === "pc" ? "steam" : "emu:1", x.platform, false);
    booklets.set(g.id, { manual: x.manual ? { cover: `${x.manual.base}/n0_w800.jpg`, coverSpread: false, spreads: x.platform === "ps1", shape: x.platform === "ps1" ? 1 : 0.64, coverShape: x.platform === "ps1" ? 0.98 : x.platform === "snes" ? 0.68 : 0.63, ...x.manual } : null, about: x.about ?? null, shots: x.shots ?? [] });
    return { ...g, boxScan: true, coverFull: x.front, coverThumb: x.front, coverSpine: x.spine, coverBack: x.back, discArt: location.search.includes("nodisc") ? null : x.disc, background: x.bg, boxFrom: x.boxFrom ?? "", boxCase: new URLSearchParams(location.search).get("case") ?? "" };
  });
}

// "?made": collections and a painted machine.
const made = typeof location !== "undefined" && location.search.includes("made");
let settings: Settings = {
  scanners: { steam: true, epic: true, gog: true, xbox: true, ea: true, ubisoft: true, battlenet: true, amazon: true, riot: true, itch: true, emulators: true },
  indieFolders: [], childLock: false, raUser: "", raKey: "", achievementAlerts: true, batteryAlerts: true, emulatorsDir: "", launchStyle: (new URLSearchParams(location.search).get("launch") ?? "disc") as Settings["launchStyle"], deviceLooks: made ? { all: { color: "#e63946", stickers: [{ id: "1", s: "ghost", x: 18, y: 40, r: -10, k: 0.2 }, { id: "2", s: "crown", x: 82, y: 45, r: 10, k: 0.2 }, { id: "3", s: "gg", x: 9, y: 150, r: 0, k: 0.12 }, { id: "4", s: "star", x: 88, y: 140, r: 8, k: 0.12 }] } } : {}, boxSounds: true, boost: false, boostApps: [],
  collections: made ? [{ id: "a", name: "ألعاب قصيرة", color: "#2a9d8f", icon: "bolt", games: [1, 2, 3, 4, 5, 6] }, { id: "b", name: "ألعاب نلعبها مع الأصحاب كل ليلة خميس", games: [7, 8] }, { id: "c", name: "فاضية", games: [] }] : [], accentColor: "#5ab0ff", animationSpeed: 1, showPerf: true, autostart: false,
  fullscreen: false, scanOnStart: true, sgdbKey: "", sgdbAuto: false, minimizeOnLaunch: true,
  autoArt: true, caseStyle: "physical", showBand: true, bgStrength: 0.6, sounds: true, soundVolume: 0.6,
  intro: true, homeScreen: true, updateUrl: "",
  music: true, musicVolume: 0.35, gameMusic: true, rumble: true, discord: true, discordAppId: "", askProfile: true, soundPack: "classic", shelfLayout: (new URLSearchParams(location.search).get("layout") ?? "arc") as Settings["shelfLayout"], language: (location.search.includes("lang=en") ? "en" : "ar") as "ar" | "en", fontAr: "system", fontEn: "system", shelfTop: 24, shelfSize: 0.48, focusStyle: "pop", homeLayout: (new URLSearchParams(location.search).get("home") ?? "arc") as Settings["homeLayout"], homeTop: 20, homeSize: 0.58, homeBg: "logo", homeBgFile: "", homeBgX: 50, homeBgY: 40, homeBgDim: 0.55, homeLogoDim: 0.35, homeLive: true, hdrGames: false, musicStyle: "platform", folders: {}, uiScale: 0, tvMargin: 0, themes: [], breakMinutes: 0, seenVersion: "", guideMode: "combo", folderOrder: [], keyBindings: {},
};
let emulators: EmulatorProfile[] = [];
let profiles: Profile[] = [{ id: 1, name: "اللاعب 1", color: "#5ab0ff" }];
const pins = new Map<number, string>(); // mock only: PINs in memory
const pinOk = (id: number, pin: unknown) => !pins.get(id) || pins.get(id) === pin;
const parentOk = (pin: unknown) => profiles.some((p) => !p.kids && pins.get(p.id) && pins.get(p.id) === pin);
const kidsLocked = () => !!profiles.find((p) => p.id === activeProfile)?.kids && profiles.some((p) => !p.kids && pins.get(p.id));
const accessOk = (id: number, pin: unknown) => (kidsLocked() ? parentOk(pin) : id <= 0 || pinOk(id, pin) || parentOk(pin));
const withPin = (p: Profile): Profile => { const { pin: _pin, ...rest } = p; return { ...rest, hasPin: !!pins.get(p.id) }; };
let activeProfile = 1;
const stash = new Map<number, Pick<Game, "id" | "playtime" | "lastPlayed" | "favorite" | "status" | "rating">[]>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function mockInvoke(cmd: string, args: Record<string, unknown> = {}): Promise<unknown> {
  if (real) await loadReal();
  await sleep(10);
  const byId = (id: unknown) => games.find((g) => g.id === id)!;
  switch (cmd) {
    case "list_games": return games.map((g) => ({ ...g }));
    case "update_game": {
      const g = args.game as Game;
      games = games.map((x) => (x.id === g.id ? { ...g, updatedAt: Math.floor(Date.now() / 1000) } : x));
      return byId(g.id);
    }
    case "add_manual_game": {
      const input = args.input as { title: string; platform: string };
      const g = makeGame(games.length + 1000, input.title, "manual", input.platform, false);
      g.id = Math.max(...games.map((x) => x.id)) + 1;
      games.push(g);
      return g;
    }
    case "delete_game": games = games.filter((g) => g.id !== args.id); return null;
    case "launch_game": {
      const id = args.id as number;
      emit("game-started", { id });
      setTimeout(() => {
        const g = byId(id);
        if (g) { g.playtime += 600; g.lastPlayed = Math.floor(Date.now() / 1000); }
        emit("game-exited", { id, sessionSecs: 600 });
      }, 2500);
      return null;
    }
    case "merge_games": {
      const s = byId(args.sourceId), t = byId(args.targetId);
      if (s && t) { s.mergedInto = t.id; t.playtime += s.playtime; }
      return null;
    }
    case "unmerge_game": { const g = byId(args.id); if (g) g.mergedInto = null; return null; }
    case "scan_all": await sleep(800); return { found: { steam: 3, epic: 2 }, errors: [], total: games.length };
    case "scan_indie_folders": await sleep(500); return [
      { folder: "D:\\Games\\Echo Runner", title: "Echo Runner", exes: [{ path: "D:\\Games\\Echo Runner\\EchoRunner.exe", size: 52_000_000 }], suggested: "D:\\Games\\Echo Runner\\EchoRunner.exe", alreadyAdded: false, hasMods: true },
      { folder: "D:\\Games\\Cave Story Remix", title: "Cave Story Remix", exes: [{ path: "D:\\Games\\Cave Story Remix\\game.exe", size: 8_000_000 }, { path: "D:\\Games\\Cave Story Remix\\config.exe", size: 300_000 }], suggested: "D:\\Games\\Cave Story Remix\\game.exe", alreadyAdded: false, hasMods: false },
    ];
    case "add_indie_games": {
      const items = args.items as { title: string }[];
      items.forEach((it) => { const g = makeGame(games.length, it.title, "indie", "pc", false); g.id = Math.max(...games.map((x) => x.id)) + 1; games.push(g); });
      return items.length;
    }
    case "add_games_folder": {
      await sleep(400);
      const names = ["Hollow Path", "Iron Sky", "Star Drift"];
      names.forEach((t) => { const g = makeGame(games.length, t, "indie", "pc", false); g.id = Math.max(...games.map((x) => x.id)) + 1; games.push(g); });
      if (!settings.indieFolders.includes(args.path as string)) settings.indieFolders.push(args.path as string);
      return { added: names.length, total: names.length };
    }
    case "set_cover_from_bytes":
    case "set_cover_from_path":
    case "set_cover_from_url": {
      const g = byId(args.id);
      const url = cmd === "set_cover_from_url" ? (args.url as string)
        : cmd === "set_cover_from_bytes" ? `data:image/png;base64,${args.data}` : svgCover(g.title, "#222", "#888", g.id);
      if (url.startsWith("set|")) { // a front that brings its console's box
        const [, front, , , on] = url.split("|");
        g.coverFull = g.coverThumb = front; g.boxFrom = on; g.boxCase = ""; g.coverSource = "user"; g.updatedAt++;
        return { ...g };
      }
      g.coverFull = g.coverThumb = url; g.coverSource = "user"; g.updatedAt++;
      return { ...g };
    }
    case "clear_cover": { const g = byId(args.id); g.coverFull = g.coverThumb = null; g.coverSource = "none"; return { ...g }; }
    case "set_background_from_path": { const g = byId(args.id); g.background = (args.path as string) ?? null; g.updatedAt++; return { ...g }; }
    case "set_background_from_url": { const g = byId(args.id); g.background = args.url as string; g.updatedAt++; return { ...g }; }
    case "set_background_from_bytes": { const g = byId(args.id); g.background = `data:image/png;base64,${args.data}`; g.updatedAt++; return { ...g }; }
    case "set_back_from_path": { const g = byId(args.id); g.coverBack = (args.path as string | null) ?? null; g.updatedAt++; return { ...g }; }
    case "set_back_from_url": { const g = byId(args.id); g.coverBack = args.url as string; g.updatedAt++; return { ...g }; }
    case "set_back_from_bytes": { const g = byId(args.id); g.coverBack = `data:image/png;base64,${args.data}`; g.updatedAt++; return { ...g }; }
    case "open_url": window.open(args.url as string, "_blank"); return null;
    case "list_profiles": return { profiles: profiles.map(withPin), active: activeProfile };
    case "save_profile": {
      const p = args.profile as Profile;
      if (!accessOk(p.id, args.currentPin)) throw "رمز PIN غير صحيح";
      if (p.pin && !/^[0-9]{4,8}$/.test(p.pin)) throw "رمز PIN من 4 إلى 8 أرقام";
      let id = p.id;
      if (p.id > 0) profiles = profiles.map((x) => (x.id === p.id ? withPin(p) : x));
      else { id = Math.max(...profiles.map((x) => x.id)) + 1; profiles.push(withPin({ ...p, id })); }
      if (p.pin != null) pins.set(id, p.pin);
      return withPin(profiles.find((x) => x.id === id)!);
    }
    case "check_profile_pin": return accessOk(args.id as number, args.pin);
    case "check_parent_pin": return parentOk(args.pin);
    case "set_home_background": return (args.path as string | null) ?? null;
    case "avatar_source": return null;
    case "minimize_window": case "close_game": case "power": return null;
    case "import_steam_playtime": return 3;
    case "backup_create": return 12_400_000;
    case "backup_restore": return null;
    case "apply_ui_scale": { const z = (args.scale as number) || 1; document.body.style.zoom = String(z); return z; }
    case "save_picture": return (args.path as string | null) ?? null;
    case "set_profile_avatar": profiles = profiles.map((x) => x.id === args.id ? { ...x, avatar: (args.path as string | null) ?? null, avatarV: Date.now() } : x); return null;
    case "delete_profile":
      if (!accessOk(args.id as number, args.pin)) throw "رمز PIN غير صحيح";
      profiles = profiles.filter((x) => x.id !== args.id); return null;
    case "switch_profile": {
      const to = args.id as number;
      if (!pinOk(to, args.pin)) throw "رمز PIN غير صحيح";
      stash.set(activeProfile, games.map((g) => ({ id: g.id, playtime: g.playtime, lastPlayed: g.lastPlayed, favorite: g.favorite, status: g.status, rating: g.rating })));
      const saved = stash.get(to);
      games = games.map((g) => {
        const s = saved?.find((x) => x.id === g.id);
        return { ...g, playtime: s?.playtime ?? 0, lastPlayed: s?.lastPlayed ?? 0, favorite: s?.favorite ?? false, status: s?.status ?? "", rating: s?.rating ?? 0 };
      });
      activeProfile = to;
      return null;
    }
    case "get_stats": {
      const today = args.todayStart as number;
      const live = games.filter((g) => !g.mergedInto && g.playtime > 0);
      const byPlat = new Map<string, number>();
      live.forEach((g) => byPlat.set(g.platform, (byPlat.get(g.platform) ?? 0) + g.playtime));
      return {
        totalSecs: live.reduce((s, g) => s + g.playtime, 0), weekSecs: 9 * 3600 + 1200, monthSecs: 41 * 3600,
        gamesPlayed: live.length, sessions: 57,
        days: Array.from({ length: 14 }, (_, i) => ({ start: today - (13 - i) * 86400, secs: ((i * 7919) % 5) * 2400 })),
        topGames: [...live].sort((a, b) => b.playtime - a.playtime).slice(0, 8).map((g) => ({ id: g.id, title: g.title, platform: g.platform, secs: g.playtime })),
        topPlatforms: [...byPlat].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([platform, secs]) => ({ platform, secs })),
      };
    }
    case "rumble": return null;
    case "art_options": {
      if ((args.page as number) > 2) return null;
      const g = byId(args.id);
      await sleep(400);
      return PALETTES.slice(0, 6).map(([a, b], i) => {
        const u = svgCover(g.title, a, b, i * 11 + 3 + (args.page as number) * 100);
        return { url: args.kind === "cover" && args.console ? `set|${u}|||${args.console}` : u, thumb: u, width: args.kind === "cover" ? 600 : 1920, height: args.kind === "cover" ? 900 : 620, source: `${["Steam", "libretro", "SteamGridDB"][i % 3]}${args.console ? ` · ${args.console}` : ""}` };
      });
    }
    case "refresh_art": return null;
    case "app_version": return "0.2.0-dev";
    case "check_update": return null;
    case "install_update": return null;
    case "rescan_cover_folder": return 0;
    case "get_settings": return { ...settings };
    case "save_settings": settings = args.settings as Settings; return settings;
    case "emulators_page": {
      const list: [string, string, string, "" | "bios" | "firmware"][] = [["duckstation", "DuckStation", "ps1", "bios"], ["pcsx2", "PCSX2", "ps2", "bios"], ["rpcs3", "RPCS3", "ps3", "firmware"],
        ["shadps4", "shadPS4", "ps4", ""], ["ppsspp", "PPSSPP", "psp", ""], ["vita3k", "Vita3K", "vita", "firmware"], ["dolphin", "Dolphin", "gamecube", ""], ["cemu", "Cemu", "wiiu", ""],
        ["xemu", "xemu", "xboxog", "bios"], ["xenia", "Xenia Canary", "x360", ""], ["retroarch", "RetroArch", "retro", ""]];
      return {
        dir: "C:\\Users\\Player\\AppData\\Local\\GameShelf\\Emulators", noRuntime: location.search.includes("nocpp"),
        cards: list.map(([preset, name, console, needs]) => {
          const profile = emulators.find((e) => e.preset === preset) ?? null;
          return { preset, name, console, needs, site: "", profile, ready: !!profile, managed: !!profile, version: profile ? "v1.0" : "", downloading: false, wrong: preset === "pcsx2" && location.search.includes("wrongemu") ? "RPCS3" : "" };
        }),
      };
    }
    case "download_emulator": {
      for (const phase of ["download", "unpack"]) for (let i = 0; i <= 10; i++) { emit("emu-progress", { preset: args.preset, phase, done: i / 10 }); await new Promise((r) => setTimeout(r, 90)); }
      const had = emulators.some((e) => e.preset === args.preset);
      if (!had) emulators = emulators.concat({ id: emulators.length + 1, name: String(args.preset), preset: String(args.preset), exePath: "C:\\emu.exe", argsTemplate: "", romDirs: [], extensions: ["iso"], platform: "ps2", defaultCore: "", enabled: true });
      emit("emu-progress", { preset: args.preset, phase: "end", done: 1 });
      return !had;
    }
    case "cancel_emulator_download": case "open_emulator": return null;
    case "remove_emulator": emulators = emulators.filter((e) => e.id !== args.id); return null;
    case "pad_batteries": return [];
    case "pad_raw": { // ?pad: a worn left stick; turned for a second, then let go, again and again
      if (!location.search.includes("pad")) return [];
      const t = performance.now() / 1000 % 4.2, turn = t < 1, a = t * 6.3, n = () => (Math.random() - 0.5) * 0.008;
      return [{ id: "x0", kind: location.search.includes("pad=ps") ? "playstation" : "xbox", triggers: [turn ? 1 : 0, 0], buttons: turn && t > 0.5 ? ["rb"] : [],
        sticks: turn ? [Math.cos(a), Math.sin(a), -Math.cos(a), Math.sin(a)] : [0.12 + n(), -0.05 + n(), 0.018 + n(), 0.01 + n()] }];
    }
    case "try_notice": return null;
    case "list_emulators": return emulators;
    case "emulator_presets": return [];
    case "save_emulator": {
      const p = args.profile as EmulatorProfile;
      if (!p.id) p.id = Date.now();
      emulators = emulators.filter((e) => e.id !== p.id).concat(p);
      return p;
    }
    case "delete_emulator": emulators = emulators.filter((e) => e.id !== args.id); return null;
    case "retroarch_cores": return ["snes9x", "mesen", "mgba", "genesis_plus_gx", "mupen64plus_next"];
    case "perf_stats": return { cpu: 8 + Math.random() * 20, gpu: 3 + Math.random() * 10, ramUsed: 9.4 * 1024 ** 3, ramTotal: 32 * 1024 ** 3 };
    case "open_data_dir": case "set_fullscreen": case "show_window": case "mute_game": return null;
    case "save_media": return args.path ?? null;
    case "open_apps": return [{ name: "Google Chrome", path: "C:\\Chrome\\chrome.exe", mb: 1249 }, { name: "Telegram Desktop", path: "C:\\Telegram\\Telegram.exe", mb: 276 }, { name: "Discord", path: "C:\\Discord\\Discord.exe", mb: 410 }];
    case "phone_state": return { ...phone, qr: phone.on && args.pairing ? { size: 33, bits: Array.from({ length: 33 * 33 }, (_, i) => ((i * 7919) % 5 < 2 ? "1" : "0")).join("") } : null, address: phone.on ? "http://192.168.1.20:8791" : "" };
    case "phone_set": phone.on = !!args.on; return null;
    case "phone_answer": if (args.yes && phone.ask) phone.phones.push({ id: phone.ask.id, name: phone.ask.name, seen: Date.now() / 1000 }); phone.ask = null; return null;
    case "phone_forget": phone.phones = phone.phones.filter((p) => p.id !== args.id); return null;
    case "phone_typing": (globalThis as { __typing?: unknown }).__typing = args; return null;
    case "hdr_state": return { supported: true, on: !!(globalThis as { __hdr?: boolean }).__hdr };
    case "set_hdr": (globalThis as { __hdr?: boolean }).__hdr = !!args.on; return { supported: true, on: !!args.on };
    case "gamebar_button": return (globalThis as { __gb?: boolean }).__gb ?? true;
    case "set_gamebar_button": (globalThis as { __gb?: boolean }).__gb = !!args.on; return null;
    case "game_extras": {
      const g = byId(args.id);
      await sleep(250);
      if (g?.source !== "steam") return { launcher: g?.source === "gog" ? "GOG Galaxy" : "", launcherMinutes: g?.source === "gog" ? 420 : null, launcherLastPlayed: null, achievements: null };
      const names = ["البداية", "المستكشف", "بلا توقف", "سيد الطريق", "جامع الكنوز", "الناجي", "الأسطورة", "على الحافة", "سريع جداً", "صياد الأسرار", "المثابر", "الكمال"];
      const list = names.map((n, k) => ({
        id: `A${k}`, name: n, description: k % 2 ? "أكمل التحدي دون أن تخسر مرة واحدة." : "اوصل إلى هذه المرحلة من القصة.",
        image: "", achieved: k < 5, unlockedAt: k < 5 ? 1797800000 - k * 86400 * 3 : 0, rarity: 80 - k * 6.5,
      }));
      return { launcher: "Steam", launcherMinutes: 8281, launcherLastPlayed: 1797832893, achievements: { total: 48, achieved: 5, list } };
    }
  }
  if (cmd === "set_disc" || cmd === "set_spine") {
    const g = byId(args.id), src = (args.url as string | null) ?? (args.data ? `data:image/png;base64,${args.data}` : null);
    if (cmd === "set_disc") g.discArt = src; else g.coverSpine = src;
    g.updatedAt++;
    return { ...g };
  }
  // Game music: a short tone; every third game has none.
  if (cmd === "game_songs") {
    const id = args.id as number;
    ((globalThis as { __songs?: number[] }).__songs ??= []).push(id);
    await sleep(300);
    return songs.get(id) ?? { mode: "auto", songs: id % 3 === 0 ? [] : [0, 1].map((n) => ({ id: id * 10 + n, title: `Main Theme ${n + 1}`, artist: "Artist", album: "Original Soundtrack", url: tone(220 + id * 20 + n * 110) })) };
  }
  if (cmd === "song_options") {
    await sleep(300);
    return Array.from({ length: 12 }, (_, n) => ({ id: 900 + n, title: `${args.query} – Track ${n + 1}`, artist: "Artist", album: "Original Soundtrack", url: tone(200 + n * 40) }));
  }
  if (cmd === "set_game_song") {
    const id = args.id as number;
    if (args.track) songs.set(id, { mode: "song", songs: [{ id: args.track as number, title: "Chosen Track", artist: "Artist", album: "Original Soundtrack", url: tone(660) }] });
    else if (args.off) songs.set(id, { mode: "off", songs: [] });
    else if (args.path) songs.set(id, { mode: "file", songs: [{ id: 0, title: "my song", artist: "", album: "", url: tone(880) }] });
    else songs.delete(id);
    return null;
  }
  if (cmd === "box_disc") return null;
  if (cmd === "box_booklet") return booklets.get(args.id as number) ?? { manual: null, about: null, shots: [] };
  if (cmd === "booklet_options") {
    await sleep(400);
    return ["crash_bandicoot_english|crash bandicoot [english]", "crash-bandicoot-playstation-manual|Crash Bandicoot PlayStation Manual", "crash-bandicoot-ps-1-manual-better-quality|Crash Bandicoot (PS 1) Manual", "Half-Life_Manual|Half Life Manual", "ps2_God_of_War_II_USA|God of War II (USA)", "ps2_God_of_War_USA|God of War (USA)"]
      .map((x) => x.split("|")).map(([id, t]) => ({ url: id, thumb: `https://archive.org/services/img/${id}`, width: 0, height: 0, source: t }));
  }
  if (cmd === "set_booklet") {
    const id = args.id as number, pick = args.pick as string | null;
    const base = `https://archive.org/download/${pick}/page`;
    const d: BookletData = pick && pick !== "made" ? { manual: { id: pick, title: pick, pages: 13, base, cover: `https://archive.org/services/img/${pick}`, coverSpread: false, spreads: false, shape: 0.7, coverShape: 0.7 }, about: null, shots: [] } : { manual: null, about: null, shots: [] };
    booklets.set(id, d);
    return d;
  }
  if (cmd === "set_wrap") { const g = byId(args.id); g.updatedAt++; return { ...g }; }
  if (cmd === "lock_kids") { settings = { ...settings, childLock: !!args.on }; return settings; }
  if (cmd === "quit_app") { console.log("[mock] quit"); return null; }
  if (cmd === "ra_check") { if (!(args.key as string)) throw "اسم المستخدم أو مفتاح RetroAchievements غير صحيح"; return args.user; }
  throw new Error(`mock: unknown command ${cmd}`);
}

const songs = new Map<number, GameSongs>();
/** Four seconds of a quiet tone as a WAV file. */
function tone(hz: number): string {
  const rate = 8000, n = rate * 4, b = new DataView(new ArrayBuffer(44 + n));
  const str = (at: number, t: string) => [...t].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)));
  str(0, "RIFF"); b.setUint32(4, 36 + n, true); str(8, "WAVEfmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); str(36, "data"); b.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b.setUint8(44 + i, 128 + Math.round(20 * Math.sin((i / rate) * hz * Math.PI * 2)));
  return URL.createObjectURL(new Blob([b.buffer], { type: "audio/wav" }));
}
