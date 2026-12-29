// ZERORAF root: owns the library state, routes controller input to the shelf
// or to whichever overlay is open, and reacts to backend events.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Song, Achievement, ArtKind, EmulatorProfile, Game, Profile, Profiles, Settings, SortMode } from "./types";
import { StatsScreen } from "./components/StatsScreen";
import { ProfilePicker } from "./components/ProfilePicker";
import { configureMusic, playMusic, stopMusic } from "./lib/music";
import { playGameSong } from "./lib/gameSong";
import { ArabicPanel, ProgramsPanel } from "./components/Tidy";
import { askLater, programs } from "./lib/tidy";
import { SongPicker } from "./components/SongPicker";
import { configureRumble, rumble } from "./lib/rumble";
import { setLanguage } from "./lib/i18n";
import { applyFont } from "./lib/fonts";
import { CustomizePanel } from "./components/CustomizePanel";
import { LayoutPicker } from "./components/LayoutPicker";
import { layoutOf } from "./lib/layouts";
import { PinPad } from "./components/PinPad";
import { WhatsNew } from "./components/WhatsNew";
import { APP_VERSION, CHANGELOG, changesSince, type Release } from "./lib/changelog";
import { GuideMenu } from "./components/GuideMenu";
import { ButtonGlyph } from "./components/ButtonGlyph";
import { Feedback } from "./components/Feedback";
import { AchievementToast } from "./components/AchievementToast";
import { LaunchZoom, ZOOM_MS, zoomFrom, type ZoomFrom } from "./components/LaunchZoom";
import { LaunchDisc, readyDisc, DISC_IN_MS, DISC_MS } from "./components/LaunchDisc";
import { GameExtrasPage, forgetExtras } from "./components/GameExtras";
import type { Tab as SettingsTab } from "./components/AppSettings";
import { LevelPeek, useLevelLock } from "./components/Levels";
import { api, fileUrl, onEvent, ready } from "./api";
import { IGNORED, LOCK_EVENT, setGuideMode, setKeyBindings, setNativePad, setNativeStick, useActions } from "./input/input";
import { Home, folderKeys } from "./components/Home";
import { ThemeEditor } from "./components/ThemeEditor";
import { AppIntro, Boot, MediaIntro } from "./components/Boot";
import { configureSound, insertSound, play, stoppable } from "./lib/sound";
import { groupInfo } from "./lib/platforms";
import { syncCollections } from "./lib/collections";
import { CollectionsPanel, NEW } from "./components/CollectionsPanel";
import { DevicePanel } from "./components/DevicePanel";
import { PadTest } from "./components/PadTest";
import { Shelf } from "./components/Shelf";
import { Grid } from "./components/Grid";
import { BottomBar, GameInfo, TopBar } from "./components/Chrome";
import { MainMenu, FilterKind, filterLabel, SORT_LABELS } from "./components/MainMenu";
import { SearchBar } from "./components/SearchBar";
import { Details } from "./components/Details";
import { CaseViewer } from "./components/CaseViewer";
import { GameSettings, type Written } from "./components/GameSettings";
import { CoverPicker } from "./components/CoverPicker";
import { isDisc } from "./components/CaseMedia";
import { BookletPicker } from "./components/BookletPicker";
import { LayoutButton } from "./components/LayoutButton";
import { AppSettings } from "./components/AppSettings";
import { AddGame } from "./components/AddGame";
import { IndieReview } from "./components/IndieReview";
import { OnScreenKeyboard } from "./components/OnScreenKeyboard";
import { SelectList } from "./components/SelectList";
import { startPhone } from "./lib/phone";
import { glowColor } from "./lib/color";
import { listenDrop, pickFile } from "./lib/files";
import { gamesCount, jumpIndex, jumpLabel, visibleGames } from "./lib/library";

const LOCKED_OVERLAYS = new Set<string>(["game", "cover", "app", "add", "indie", "customize", "layout", "theme", "collections", "device", "song", "programs", "arabic"]);
// The game's music stops for these: they play sounds or tunes of their own.
const QUIET_OVERLAYS = new Set<string>(["app", "theme", "song", "game", "cover"]);
type Overlay = null | "feedback" | "quit" | "menu" | "details" | "game" | "cover" | "app" | "add" | "indie" | "viewer" | "stats" | "profiles" | "whoplays" | "customize" | "layout" | "theme" | "guide" | "collections" | "device" | "song" | "programs" | "arabic" | "padtest";
type View = "loading" | "intro" | "home" | "boot" | "shelf";
interface Toast { id: number; msg: string; error?: boolean }

const DEFAULT_SETTINGS: Settings = {
  childLock: false, raUser: "", raKey: "", achievementAlerts: true, batteryAlerts: true, emulatorsDir: "", launchStyle: "disc", deviceLooks: {}, boxSounds: true, collections: [],
  scanners: {}, indieFolders: [], accentColor: "#5ab0ff", animationSpeed: 1, showPerf: false,
  autostart: false, fullscreen: false, scanOnStart: true, sgdbKey: "", sgdbAuto: false, minimizeOnLaunch: true,
  autoArt: true, caseStyle: "physical", showBand: true, bgStrength: 0.6, sounds: true, soundVolume: 0.6,
  intro: true, homeScreen: true, updateUrl: "",
  music: true, musicVolume: 0.35, gameMusic: true, rumble: true, discord: true, discordAppId: "", askProfile: true, soundPack: "classic", shelfLayout: "arc",
  language: "ar", fontAr: "system", fontEn: "system", shelfTop: 24, shelfSize: 0.48, focusStyle: "pop",
  homeLayout: "arc", homeTop: 20, homeSize: 0.58, homeBg: "logo", homeBgFile: "", homeBgX: 50, homeBgY: 40, homeBgDim: 0.55, homeLogoDim: 0.35, homeLive: true, hdrGames: false, boost: false, boostApps: [], musicStyle: "platform", folders: {}, uiScale: 0, tvMargin: 0, themes: [], breakMinutes: 0, seenVersion: "", guideMode: "combo", folderOrder: [], keyBindings: {},
};

// UI state that survives restarts (view choices only; library data lives in SQLite).
const VIEW_KEY = "gameshelf.view";
function loadView(): { filter: FilterKind; sort: SortMode; selected: number | null } {
  try { return { filter: "all", sort: "alpha", selected: null, ...JSON.parse(localStorage.getItem(VIEW_KEY) ?? "{}") }; }
  catch { return { filter: "all", sort: "alpha", selected: null }; }
}

export default function App() {
  const initial = useRef(loadView()).current;
  const [games, setGames] = useState<Game[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [emulators, setEmulators] = useState<EmulatorProfile[]>([]);
  const [filter, setFilter] = useState<FilterKind>(initial.filter);
  const [sort, setSort] = useState<SortMode>(initial.sort);
  const [showHidden, setShowHidden] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(initial.selected);
  const [overlay, setOverlayRaw] = useState<Overlay>(null);
  // Kids profile: these screens need a grown-up's PIN (once per 10 minutes).
  const [kidsLock, setKidsLock] = useState(false);
  const [kidsMode, setKidsMode] = useState(false);
  const [pinFor, setPinFor] = useState<(() => void) | null>(null);
  const unlockedUntil = useRef(0);
  const guard = useCallback((fn: () => void) => {
    if (!(kidsLock || settings.childLock) || Date.now() < unlockedUntil.current) fn();
    else setPinFor(() => fn);
  }, [kidsLock, settings.childLock]);
  const setOverlay = useCallback((o: Overlay) => {
    if (o && LOCKED_OVERLAYS.has(o)) guard(() => setOverlayRaw(o));
    else setOverlayRaw(o);
  }, [guard]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  // Achievements unlocked while playing, shown once you are back.
  const [unlocks, setUnlocks] = useState<{ id: number; items: Achievement[] }[]>([]);
  // Browser preview only: show the popup by hand.
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__unlock = setUnlocks;
  const [scanning, setScanning] = useState(false);
  const [running, setRunning] = useState<number | null>(null);
  // "Browse ZERORAF while the game runs": hide the running screen but keep
  // the game, so the quick menu can still go back to it or close it.
  const [browsing, setBrowsing] = useState(false);
  useEffect(() => { if (running === null) setBrowsing(false); }, [running]);
  const [loaded, setLoaded] = useState(false);
  const [jumpHint, setJumpHint] = useState("");
  const [view, setView] = useState<View>("loading");
  const [bootGroup, setBootGroup] = useState<string | null>(null);
  const [artKind, setArtKind] = useState<ArtKind>("cover");
  const [pickerReturn, setPickerReturn] = useState<Overlay>("game");
  // What is written in a game's settings waits while its pictures are chosen.
  const written = useRef<Written | null>(null);
  useEffect(() => { if (overlay !== "game" && overlay !== "cover" && overlay !== "song") written.current = null; }, [overlay]);
  const [update, setUpdate] = useState<{ version: string; notes: string } | null>(null);
  const [updating, setUpdating] = useState<number | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const applyProfiles = useCallback((p: Profiles) => {
    const me = p.profiles.find((x) => x.id === p.active) ?? null;
    setProfile(me);
    setKidsMode(!!me?.kids);
    setKidsLock(!!me?.kids && p.profiles.some((x) => !x.kids && x.hasPin));
  }, []);
  const [askWho, setAskWho] = useState(false);
  // "What's new" after an update: waiting for the first screen, then shown.
  const [news, setNews] = useState<Release[] | null>(null);
  const [newsPending, setNewsPending] = useState<Release[] | null>(null);
  const [spinning, setSpinning] = useState(false);

  const toast = useCallback((msg: string, error = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, msg, error }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), error ? 6000 : 3200);
  }, []);

  const reload = useCallback(async () => {
    const [g, e] = await Promise.all([api.listGames(), api.listEmulators()]);
    setGames(g);
    setEmulators(e);
  }, []);

  const rescan = useCallback(async () => {
    setScanning(true);
    try {
      const r = await api.scanAll();
      await reload();
      const parts = Object.entries(r.found).filter(([, n]) => n).map(([k, n]) => `${k}: ${n}`);
      toast(parts.length ? `اكتمل الفحص — ${parts.join("، ")}` : "اكتمل الفحص");
      r.errors.slice(0, 2).forEach((e) => toast(e, true));
    } catch (e) {
      toast(`فشل الفحص: ${e}`, true);
    } finally {
      setScanning(false);
    }
  }, [reload, toast]);

  // A whole games folder: every game inside (nested folders included) is added
  // at once, and the folder is remembered so later rescans pick up new games.
  const addFolder = useCallback(async (path?: string) => {
    if (!path) {
      const r = await pickFile([], true);
      if (typeof r !== "string") return;
      path = r;
    }
    setScanning(true);
    toast("جارٍ فحص المجلد…");
    try {
      const r = await api.addGamesFolder(path);
      setSettings(await api.getSettings());
      await reload();
      toast(r.added
        ? `أُضيفت ${gamesCount(r.added)} من المجلد`
        : r.total ? `كل ألعاب المجلد (${r.total}) موجودة على الرف مسبقاً` : "لم يُعثر على ألعاب في هذا المجلد", !r.total);
    } catch (e) {
      toast(`تعذّرت إضافة المجلد: ${e}`, true);
    } finally {
      setScanning(false);
    }
  }, [reload, toast]);

  // Dropping folders on the shelf adds them the same way (dialogs such as the
  // cover picker handle their own drops).
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  useEffect(() => listenDrop(({ paths }) => {
    if (overlayRef.current !== null) return;
    paths.forEach((p) => addFolder(p));
  }), [addFolder]);

  // Startup (guarded: React StrictMode runs effects twice in development).
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      await ready();
      let s = await api.getSettings().catch(() => DEFAULT_SETTINGS);
      // The 1.0.0 trial changed the default blue: put it back.
      if (s.seenVersion === "1.0.0" && s.accentColor.toLowerCase() === "#35e0ff") {
        s = { ...s, accentColor: "#5ab0ff" };
        api.saveSettings(s).catch(() => {});
      }
      setSettings(s);
      configureSound(s.sounds, s.soundVolume, s.soundPack);
      setLanguage(s.language === "en" ? "en" : "ar");
      configureMusic(s.music, s.musicVolume, s.musicStyle ?? "platform");
      configureRumble(s.rumble);
      api.listProfiles().then((p) => {
        applyProfiles(p);
        if (s.askProfile && p.profiles.length > 1) setAskWho(true);
      }).catch(() => {});
      setView(s.intro ? "intro" : s.homeScreen ? "home" : "shelf");
      await reload();
      setLoaded(true);
      if (s.seenVersion !== APP_VERSION) {
        // Upgraded from a version before 0.8.1 (nothing recorded): this version's list.
        // A first install (empty library) only records the version.
        const hadLibrary = (await api.listGames().catch(() => [])).length > 0;
        const list = s.seenVersion ? changesSince(s.seenVersion) : hadLibrary ? CHANGELOG.filter((r) => r.version === APP_VERSION) : [];
        if (list.length) setNewsPending(list);
        else api.saveSettings({ ...s, seenVersion: APP_VERSION }).then(setSettings).catch(() => {});
      }
      if (s.scanOnStart) rescan();
      // In-app updates: quietly ask whether a newer version is published.
      api.checkUpdate().then((u) => u && setUpdate(u)).catch(() => {});
    })();
  }, [reload, rescan]);

  // Backend events.
  useEffect(() => {
    const subs = [
      onEvent<{ id: number }>("game-started", ({ id }) => setRunning(id)),
      onEvent<{ id: number; sessionSecs: number }>("game-exited", ({ id, sessionSecs }) => {
        setRunning(null);
        forgetExtras(id);
        reload();
        if (sessionSecs > 60) toast(`جلسة لعب: ${Math.round(sessionSecs / 60)} دقيقة`);
      }),
      onEvent<{ id: number; items: Achievement[] }>("achievement-unlocked", (u) => { forgetExtras(u.id); setUnlocks((q) => [...q, u]); }),
      onEvent<{ id: number; message: string }>("launch-error", ({ message }) => { setRunning(null); setZoom(null); toast(message, true); }),
      onEvent("library-changed", () => reload()),
      onEvent("boost-closing", () => toast("وضع الأداء: جارٍ قفل البرامج…")),
      onEvent<{ opened: number; left: string[] }>("boost-back", ({ opened, left }) => {
        if (opened) toast("وضع الأداء: رجعت البرامج");
        if (left.length) toast(`ما انقفلت قبل اللعبة: ${left.join("، ")}`, true);
      }),
      // Guide / Home: the quick menu (back to the game, close it, power).
      onEvent("guide-pressed", () => setOverlay("guide")),
      onEvent<{ id: string; pressed: string[] }>("ps-pad", (p) => setNativePad(p.id, p.pressed)),
      onEvent<{ id: string; x: number; y: number }>("ps-stick", (v) => setNativeStick(v.id, v.x, v.y)),
      onEvent<number>("update-progress", (p) => setUpdating(p)),
    ];
    return () => { subs.forEach((p) => p.then((u) => u())); };
  }, [reload, toast]);

  useEffect(() => {
    const open = () => setOverlay("guide");
    window.addEventListener("zeroraf-guide", open);
    return () => window.removeEventListener("zeroraf-guide", open);
  }, []);

  // Kids lock (L3 + R3, or Ctrl + L): the app cannot be closed or left, and
  // settings need the PIN. It always has a PIN: without a grown-up's one, the
  // first time asks for it (it becomes the PIN of a grown-up profile).
  const [lockPin, setLockPin] = useState<null | "open" | "new" | { again: string }>(null);
  const setLock = useCallback(async (on: boolean, pin?: string) => {
    try { setSettings(await api.lockKids(on, pin)); }
    catch (e) { toast(String(e), true); return; }
    unlockedUntil.current = 0;
    setLockPin(null);
    play(on ? "select" : "back");
    toast(on ? "🔒 قفل الأطفال مفعّل. للفتح: L3 + R3 ثم رمز ولي الأمر" : "🔓 انفتح قفل الأطفال");
  }, [toast]);
  const lockedRef = useRef(false);
  lockedRef.current = settings.childLock;
  const toggleLock = useCallback(async () => {
    const p = await api.listProfiles().catch(() => null);
    const hasPin = !!p?.profiles.some((x) => !x.kids && x.hasPin);
    if (lockedRef.current) { if (hasPin) setLockPin("open"); else setLock(false); }
    else if (hasPin) setLock(true);
    else setLockPin("new");
  }, [setLock]);
  const saveLockPin = async (pin: string) => {
    const p = await api.listProfiles();
    const adults = p.profiles.filter((x) => !x.kids);
    const me = adults.find((x) => x.id === p.active) ?? adults[0];
    if (!me) { toast("أضف ملفاً لأحد الكبار من الملفات الشخصية أولاً", true); setLockPin(null); return; }
    await api.saveProfile({ ...me, pin });
    await setLock(true);
  };
  useEffect(() => {
    const h = () => { toggleLock(); };
    window.addEventListener(LOCK_EVENT, h);
    return () => window.removeEventListener(LOCK_EVENT, h);
  }, [toggleLock]);

  useEffect(() => { setGuideMode(settings.guideMode ?? "combo"); }, [settings.guideMode]);

  // A game is running and ZERORAF is in front (browsing it, or the quick
  // menu): the game is muted; back in the game (ZERORAF loses focus) it
  // plays again. ZERORAF's own sounds stop while it is not in front.
  const overGame = running !== null && (browsing || overlay === "guide");
  useEffect(() => {
    if (!overGame) return;
    const sync = () => { api.muteGame(document.hasFocus()).catch(() => {}); };
    sync();
    window.addEventListener("focus", sync);
    window.addEventListener("blur", sync);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("blur", sync);
      api.muteGame(false).catch(() => {});
    };
  }, [overGame]);

  // Accent colour as a CSS variable.
  useEffect(() => {
    document.documentElement.style.setProperty("--accent", settings.accentColor);
  }, [settings.accentColor]);
  useEffect(() => {
    document.documentElement.style.setProperty("--bg-strength", String(settings.bgStrength));
  }, [settings.bgStrength]);
  useEffect(() => configureSound(settings.sounds, settings.soundVolume, settings.soundPack), [settings.sounds, settings.soundVolume, settings.soundPack]);
  useEffect(() => configureMusic(settings.music, settings.musicVolume, settings.musicStyle ?? "platform"), [settings.music, settings.musicVolume, settings.musicStyle]);
  useEffect(() => setKeyBindings(settings.keyBindings), [settings.keyBindings]);
  useEffect(() => setLanguage(settings.language === "en" ? "en" : "ar"), [settings.language]);
  useEffect(() => applyFont(settings.language === "en" ? "en" : "ar", settings.fontAr, settings.fontEn), [settings.language, settings.fontAr, settings.fontEn]);
  // Big screens and TVs: interface size and a safe margin at the edges.
  useEffect(() => { api.applyUiScale(settings.uiScale ?? 0).catch(() => {}); }, [settings.uiScale]);
  useEffect(() => {
    document.documentElement.style.setProperty("--safe", `${settings.tvMargin ?? 0}vmin`);
  }, [settings.tvMargin]);
  useEffect(() => {
    const r = document.documentElement.style;
    r.setProperty("--home-top", `${settings.homeTop ?? 20}vh`);
  }, [settings.homeTop]);
  useEffect(() => configureRumble(settings.rumble), [settings.rumble]);

  // "Who's playing?" once the intro is over (only with more than one profile).
  useEffect(() => {
    if (askWho && (view === "home" || view === "shelf")) { setAskWho(false); setOverlay("whoplays"); }
    else if (newsPending && !overlay && (view === "home" || view === "shelf")) { setNews(newsPending); setNewsPending(null); }
  }, [askWho, view, newsPending, overlay]);

  // Background music follows the screen: calm theme on the platform screen,
  // the platform family's theme on a shelf, silence while a game runs.
  useEffect(() => {
    // While browsing over a running game the game is muted, so ZERORAF's own music plays.
    if ((running !== null && !browsing) || view === "intro" || view === "boot" || view === "loading") { stopMusic(); return; }
    if (view === "home") { playMusic("home"); return; }
    playMusic(filter.startsWith("group:") && !filter.startsWith("group:my-") ? groupInfo(filter.slice(6)).family : "home");
  }, [view, running, browsing, filter, settings.music]);


  const onProfileSwitched = useCallback(async (p: Profile) => {
    setProfile(p);
    unlockedUntil.current = 0;
    api.listProfiles().then(applyProfiles).catch(() => {});
    await reload();
    toast(`مرحباً ${p.name}`);
  }, [reload, toast]);

  const toMiddle = useRef(false);
  // Home screen -> platform: boot animation, then that platform's shelf, with
  // the game in the middle of the folder selected.
  const enterGroup = useCallback((key: string | null) => {
    toMiddle.current = true;
    setFilter(key ? `group:${key}` : "all");
    setQuery("");
    if (key) { setBootGroup(key); setView("boot"); }
    else setView("shelf");
  }, []);
  const goHome = useCallback(() => { setOverlay(null); setSearchOpen(false); setView("home"); }, []);

  const installUpdate = async () => {
    setUpdating(0);
    try { await api.installUpdate(); }
    catch (e) { setUpdating(null); toast(`تعذّر التحديث: ${e}`, true); }
  };

  syncCollections(settings.collections, games);
  // Kids profile: games marked "adults only" are left out everywhere.
  const shown = useMemo(() => (kidsMode ? games.filter((g) => !g.adult) : games), [games, kidsMode]);
  // Programs among the games: asked about once, then only from the menu.
  const [askedPrograms, setAskedPrograms] = useState(0);
  const newPrograms = useMemo(() => (loaded && !kidsMode && !settings.childLock ? programs(games, true) : []), [loaded, kidsMode, settings.childLock, games, askedPrograms]);
  const laterPrograms = () => { askLater(newPrograms.map((g) => g.id)); setAskedPrograms((n) => n + 1); };
  const list = useMemo(() => visibleGames(shown, filter, sort, showHidden && !kidsMode, query), [shown, filter, sort, showHidden, kidsMode, query, settings.collections]);
  // A collection that is gone (or came with older settings) leaves no empty shelf behind.
  useEffect(() => {
    if (loaded && filter.startsWith("group:my-") && !settings.collections?.some((c) => `group:my-${c.id}` === filter)) setFilter("all");
  }, [loaded, filter, settings.collections]);
  useEffect(() => {
    if (!toMiddle.current) return;
    toMiddle.current = false;
    if (list.length) setSelectedId(list[Math.floor(list.length / 2)].id);
  });
  const index = Math.max(0, list.findIndex((g) => g.id === selectedId));
  const game = list[index] as Game | undefined;

  useEffect(() => {
    localStorage.setItem(VIEW_KEY, JSON.stringify({ filter, sort, selected: game?.id ?? null }));
  }, [filter, sort, game?.id]);

  // The selected game's own music, a moment after the shelf stops on it.
  const [song, setSong] = useState<Song | null>(null);
  const songOn = settings.music && settings.gameMusic !== false && loaded && view === "shelf" && (running === null || browsing) && !(overlay && QUIET_OVERLAYS.has(overlay));
  useEffect(() => {
    if (!songOn || !game) return;
    const near = [list[index + 1], list[index - 1], list[index + 2], list[index - 2]].filter(Boolean) as Game[];
    return playGameSong(game, setSong, near);
  }, [songOn, game?.id, game?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = useCallback((i: number) => {
    const g = list[Math.max(0, Math.min(list.length - 1, i))];
    if (g) setSelectedId(g.id);
  }, [list]);

  // Starting a game: its disc goes into the machine (LaunchDisc) or its box
  // flies at the screen (LaunchZoom), then it opens.
  const [zoom, setZoom] = useState<(ZoomFrom & { style: Settings["launchStyle"]; leaving?: boolean }) | null>(null);
  const skipLaunch = useRef<(() => void) | null>(null);
  const launchStyle = settings.launchStyle === "disc" && settings.caseStyle !== "physical" ? "zoom" : settings.launchStyle;
  const launching = useRef(false);
  const launch = useCallback(async (g: Game | undefined) => {
    if (!g || launching.current) return;
    launching.current = true;
    const pause = (ms: number) => new Promise<boolean>((r) => { const t = setTimeout(() => r(false), ms); skipLaunch.current = () => { clearTimeout(t); r(true); }; });
    const disc = launchStyle === "disc";
    let skipped = false;
    const from = zoomFrom(g);
    // The sounds end with the animation: on B, or once the game is in front.
    const sounds: (() => void)[] = [];
    const hush = () => sounds.splice(0).forEach((stop) => stop());
    window.addEventListener("blur", hush);
    if (disc) await readyDisc(g);
    if (disc) sounds.push(insertSound(isDisc(g), DISC_IN_MS / 1000));
    else { play("launch"); rumble("launch"); }
    if (launchStyle !== "off") {
      setZoom({ ...from, style: launchStyle });
      skipped = await pause(disc ? DISC_IN_MS : ZOOM_MS);
    }
    skipLaunch.current = null;
    if (skipped) hush();
    else if (disc) { sounds.push(stoppable(() => play("launch"))); rumble("launch"); }
    try {
      await api.launchGame(g.id);
      // Black for a moment, so the game opens from the dark.
      if (launchStyle !== "off") await new Promise((r) => setTimeout(r, disc ? DISC_MS - DISC_IN_MS + 500 : 900));
      setZoom((z) => z && { ...z, leaving: true });
      setTimeout(() => setZoom(null), 420);
    } catch (e) { hush(); setZoom(null); play("error"); toast(`تعذّر التشغيل: ${e}`, true); }
    finally { launching.current = false; window.removeEventListener("blur", hush); }
  }, [toast, launchStyle]);
  // The phone page: its buttons, its typing, and the games it starts.
  const fromPhone = useRef<(id: number) => void>(() => {});
  fromPhone.current = (id) => { launch(games.find((g) => g.id === id)); };
  useEffect(() => startPhone((id) => fromPhone.current(id)), []);
  // Nothing else is pressed meanwhile; B goes straight on to the game.
  useActions((a) => { if (a === "b" && skipLaunch.current) { skipLaunch.current(); setZoom((z) => z && { ...z, style: "off" }); } return IGNORED; }, zoom !== null && !zoom.leaving);

  const patchGame = useCallback((g: Game) => setGames((all) => all.map((x) => (x.id === g.id ? g : x))), []);

  // "What should I play?": the shelf spins through random games, slowing
  // down until it lands on one (prefers games not played for a while).
  const [pendingSpin, setPendingSpin] = useState(false);
  const spin = useCallback(() => {
    if (list.length < 2 || spinning) return;
    const pool = list.filter((g) => g.status !== "completed" && g.status !== "dropped");
    const candidates = pool.length ? pool : list;
    const weights = candidates.map((g) => 1 + Math.min(30, (Date.now() / 1000 - g.lastPlayed) / 86400) / 10);
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    const target = candidates.find((_, k) => (r -= weights[k]) <= 0) ?? candidates[0];
    setSpinning(true);
    const steps = 18;
    let n = 0;
    const next = () => {
      n++;
      if (n >= steps) {
        setSelectedId(target.id);
        play("select");
        rumble("land");
        toast(`🎲 جرّب: ${target.title}`);
        setSpinning(false);
        return;
      }
      setSelectedId(list[Math.floor(Math.random() * list.length)].id);
      play("move");
      rumble("spin");
      setTimeout(next, 45 + Math.pow(n / steps, 2.2) * 380);
    };
    next();
  }, [list, spinning, toast]);
  const randomPick = useCallback(() => {
    setOverlay(null);
    if (view !== "shelf") {
      setFilter("all");
      setQuery("");
      setView("shelf");
      setPendingSpin(true);
    } else spin();
  }, [view, spin]);
  useEffect(() => {
    if (pendingSpin && view === "shelf" && list.length) { setPendingSpin(false); setTimeout(spin, 350); }
  }, [pendingSpin, view, list.length, spin]);

  const toggleFavorite = async () => {
    if (!game) return;
    patchGame(await api.updateGame({ ...game, favorite: !game.favorite }));
  };

  // Which settings page to open on (the platform screen's lower page picks one).
  const [settingsTab, setSettingsTab] = useState<SettingsTab | undefined>(undefined);
  const openSettings = (t?: SettingsTab) => { setSettingsTab(t); setOverlay("app"); };
  useEffect(() => { if (overlay !== "app") setSettingsTab(undefined); }, [overlay]);
  // A change made outside the settings dialog (a theme from the platform
  // screen's lower page): needs a grown-up's PIN in a kids profile too.
  const applySettings = (next: Settings) => {
    const save = () => {
      setSettings(next);
      api.saveSettings(next).then(setSettings).catch((e) => toast(`تعذّر الحفظ: ${e}`, true));
    };
    // Turning the music on or off needs no PIN.
    const onlyMusic = JSON.stringify({ ...next, music: settings.music }) === JSON.stringify(settings);
    if (onlyMusic) save(); else guard(save);
  };

  // The shelf's lower page (the focused game's hours and achievements).
  const [shelfLevel, setShelfLevel] = useState(0);
  const shelfLock = useLevelLock();
  const goShelfLevel = (n: number) => {
    if (n === shelfLevel || shelfLock.busy() || (n === 1 && !game)) return IGNORED;
    shelfLock.start();
    play(n ? "open" : "back");
    setShelfLevel(n);
  };
  useEffect(() => { if (view !== "shelf" || !game) setShelfLevel(0); }, [view, game]);

  // Shelf input (bottom of the handler stack).
  // The open folder may show its games its own way.
  const openFolder = filter.startsWith("group:") ? filter.slice(6) : filter === "all" ? "all" : null;
  const layout = layoutOf(settings, openFolder);
  const grid = layout === "grid";
  const [columns, setColumns] = useState(6);
  const [customFolder, setCustomFolder] = useState<string | null>(null);
  const [collection, setCollection] = useState<string | null>(null); // the one to open
  const [layoutFolder, setLayoutFolder] = useState<string | null>(null);
  const jumpTimer = useRef<number>();
  const openLayout = () => { setLayoutFolder(openFolder); setOverlay("layout"); };
  useActions((a) => {
    switch (a) {
      case "left": return select(index - 1);
      case "right": return select(index + 1);
      // In the grid up / down change row; past the last one is the page below.
      case "up": return grid && index >= columns ? select(index - columns) : IGNORED;
      case "down":
        if (grid && Math.floor(index / columns) < Math.floor((list.length - 1) / columns)) return select(index + columns);
        return goShelfLevel(1);
      case "a": return launch(game);
      case "x": return game && setOverlay("game");
      case "y": return game && setOverlay("details");
      case "r3": return game && setOverlay("viewer");
      case "l3": setCustomFolder(null); return setOverlay("customize");
      case "layout": return openLayout();
      case "start": return setOverlay("menu");
      case "select": return setSearchOpen(true);
      case "b":
        if (query) setQuery("");
        else if (settings.homeScreen) setView("home");
        return;
      // R2 / L2: fast moves, 10 games right / left (held: repeats).
      case "lt": case "rt": {
        const i = Math.max(0, Math.min(list.length - 1, index + (a === "rt" ? 10 : -10)));
        if (i === index) return IGNORED;
        return select(i);
      }
      case "lb": case "rb": {
        const byLetter = filter !== "recent" && sort === "alpha";
        const i = jumpIndex(list, index, a === "rb" ? 1 : -1, byLetter);
        if (i === index) return IGNORED;
        select(i);
        setJumpHint(byLetter ? jumpLabel(list[i]) : "");
        clearTimeout(jumpTimer.current);
        jumpTimer.current = window.setTimeout(() => setJumpHint(""), 700);
        return;
      }
      case "guide": return setOverlay("guide");
      default: return IGNORED;
    }
  }, view === "shelf" && !spinning, 0);

  // Home screen keys (B / Guide there do nothing harmful).
  const homeVisible = view === "home";

  const glow = game ? glowColor(game.colors, game.title, settings.accentColor) : settings.accentColor;
  const bg = game?.background ? fileUrl(game.background, game.updatedAt) : null;
  const platforms = useMemo(() => Array.from(new Set(games.filter((g) => !g.mergedInto).map((g) => g.platform))).sort(), [games]);
  const subtitle = `${filterLabel(filter)} · ${SORT_LABELS[filter === "recent" ? "recent" : sort]}${scanning ? " · جارٍ الفحص…" : ""}`;
  const runningGame = running ? games.find((g) => g.id === running) : undefined;

  const bootInfo = bootGroup ? groupInfo(bootGroup) : null;

  return (
    <div className="app">
      {view === "loading" && <div className="boot" />}
      {view === "intro" && (
        <AppIntro sound={settings.sounds ? settings.soundVolume : 0} title="ARCADE N&H" colors={["#5ab0ff", "#02060d"]}
          onDone={() => setView(settings.homeScreen ? "home" : "shelf")} />
      )}
      {view === "boot" && bootGroup && settings.folders?.[bootGroup]?.intro && (
        <MediaIntro src={fileUrl(settings.folders[bootGroup].intro!, 1) ?? ""} onDone={() => setView("shelf")} />
      )}
      {view === "boot" && bootInfo && !settings.folders?.[bootGroup!]?.intro && (
        <Boot variant={bootInfo.family} title={bootInfo.label} subtitle={bootInfo.name === bootInfo.label ? undefined : bootInfo.name} colors={bootInfo.colors}
          onDone={() => setView("shelf")} />
      )}

      {homeVisible && (
        <Home games={shown} lastGroup={filter.startsWith("group:") ? filter.slice(6) : null} onEnter={enterGroup}
          onMenu={() => setOverlay("menu")} onSettings={openSettings} onApplySettings={applySettings} onLaunch={launch}
          onFeedback={() => setOverlay("feedback")} onQuit={() => setOverlay("quit")} onNewTheme={() => setOverlay("theme")}
          onProfiles={() => setOverlay("profiles")} onPadTest={() => setOverlay("padtest")} onLayout={(f) => { setLayoutFolder(f); setOverlay("layout"); }} onStats={() => setOverlay("stats")} onRandom={randomPick} profile={profile}
          settings={settings} onCustomize={(f) => { setCustomFolder(f); setOverlay("customize"); }}
          covered={(overlay !== null && overlay !== "customize") || news !== null || runningGame !== undefined} />
      )}

      {update && view !== "intro" && view !== "boot" && (
        <div className="update-banner">
          {updating === null ? (
            <>
              <span>تحديث جديد متوفر: <b dir="ltr">{update.version}</b></span>
              <button onClick={installUpdate}>تحديث الآن</button>
              <button className="ghost" onClick={() => setUpdate(null)}>لاحقاً</button>
            </>
          ) : (
            <span>جارٍ تنزيل التحديث… {Math.round(updating * 100)}%</span>
          )}
        </div>
      )}
      {!update && newPrograms.length > 0 && !overlay && !news && !runningGame && (view === "home" || view === "shelf") && (
        <div className="update-banner">
          <span>{newPrograms.length === 1 ? "لقينا برنامج بين ألعابك" : "لقينا برامج بين ألعابك"}</span>
          <button onClick={() => { laterPrograms(); setOverlay("programs"); }}>راجعها</button>
          <button className="ghost" onClick={laterPrograms}>لاحقاً</button>
        </div>
      )}

      {view === "shelf" && <>
      {/* Default backdrop: slow-moving light in the focused game's colours.
          A game with its own background art replaces it completely. */}
      <div className={`bg-base ${bg ? "hidden" : ""}`} style={{ "--g1": glow, "--g2": game?.colors[1] ?? settings.accentColor } as React.CSSProperties}>
        <i className="bg-blob b1" /><i className="bg-blob b2" /><i className="bg-blob b3" />
        <div className="bg-grid" />
      </div>
      {bg && <div className="bg-image" key={bg} style={{ backgroundImage: `url("${bg}")`, backgroundPosition: `${game?.bgX ?? 50}% ${game?.bgY ?? 30}%` }} />}
      <div className="bg-vignette" />

      <TopBar showPerf={settings.showPerf} subtitle={subtitle}
        levels={list.length ? { names: ["الألعاب", "الساعات والإنجازات"], level: shelfLevel, onPick: goShelfLevel } : undefined} />

      <LayoutButton hidden={!!shelfLevel || searchOpen} onClick={openLayout} />

      {searchOpen && (
        <SearchBar query={query} results={list.length} onChange={setQuery}
          onClose={(keep) => { setSearchOpen(false); if (!keep) setQuery(""); }} />
      )}

      {list.length > 0 ? (
        <>
          <div className={`level-page top ${shelfLevel ? "away" : ""}`}>
            {grid ? (
              <Grid games={list} index={index} speed={settings.animationSpeed} caseStyle={settings.caseStyle} showBand={settings.showBand} sizeShare={settings.shelfSize ?? 0.48}
                onSelect={select} onLaunch={(i) => launch(list[i])} onColumns={setColumns} />
            ) : <Shelf games={list} index={index} speed={settings.animationSpeed} caseStyle={settings.caseStyle} showBand={settings.showBand} layout={layout} sizeShare={settings.shelfSize ?? 0.48} top={settings.shelfTop ?? 24} focusStyle={settings.focusStyle ?? "pop"}
              spinActive={!overlay && !searchOpen && !spinning && shelfLevel === 0}
              onSelect={select} onLaunch={(i) => launch(list[i])} />}
            <GameInfo game={game} />
            {song && <div className="now-song" dir="ltr" data-no-tr><i aria-hidden>♪</i><span>{song.title}{song.artist && ` – ${song.artist}`}</span>{song.id > 0 && <small>Deezer</small>}</div>}
            {game && <LevelPeek label="الساعات والإنجازات" onClick={() => goShelfLevel(1)} />}
          </div>
          <div className={`level-page lower ${shelfLevel ? "here" : ""}`} aria-hidden={!shelfLevel}>
            {game && <GameExtrasPage game={game} active={shelfLevel === 1 && !overlay && !searchOpen} onUp={() => goShelfLevel(0)} />}
          </div>
        </>
      ) : loaded ? (
        <div className="empty">
          <h2>{query ? "لا توجد نتائج" : filter.startsWith("group:my-") ? "المجموعة فارغة" : "الرف فارغ"}</h2>
          <p>{query ? "جرّب كلمات أخرى." : filter.startsWith("group:my-") ? "أضف لها ألعاباً من القائمة ← «مجموعاتي»." : scanning ? "جارٍ البحث عن الألعاب المثبتة…" : "اضغط القائمة لإضافة لعبة أو إعادة الفحص."}</p>
        </div>
      ) : null}

      {jumpHint && <div className="jump-hint">{jumpHint}</div>}

      <BottomBar position={list.length ? index + 1 : 0} total={list.length} extra={query ? `بحث: ${query}` : undefined} />
      </>}

      {overlay === "menu" && (
        <MainMenu filter={filter} sort={sort} showHidden={showHidden} platforms={platforms} collections={settings.collections ?? []} onCollections={() => { setCollection(null); setOverlay("collections"); }} onDevice={() => setOverlay("device")} onPadTest={() => setOverlay("padtest")} onArabic={() => setOverlay("arabic")} onPrograms={() => setOverlay("programs")} scanning={scanning}
          onFilter={(f) => { setFilter(f); if (view === "home") setView("shelf"); }} onSort={setSort}
          onHome={goHome} onShowHidden={setShowHidden} onClose={() => setOverlay(null)}
          onRandom={randomPick} onStats={() => setOverlay("stats")} onProfiles={() => setOverlay("profiles")}
          onCustomize={() => { setCustomFolder(null); setOverlay("customize"); }}
          onLayout={() => { setLayoutFolder(view === "shelf" ? openFolder : null); setOverlay("layout"); }}
          profileName={profile?.name ?? ""}
          onRescan={() => { setOverlay(null); rescan(); }}
          onAddFolder={() => { setOverlay(null); guard(addFolder); }}
          onOpen={(s) => {
            if (s === "search") { setOverlay(null); setSearchOpen(true); }
            else setOverlay(s === "settings" ? "app" : s);
          }} />
      )}
      {overlay === "details" && game && (
        <Details game={game} caseStyle={settings.caseStyle} showBand={settings.showBand} mergedFrom={games.filter((g) => g.mergedInto === game.id)} onClose={() => setOverlay(null)}
          onLaunch={() => { setOverlay(null); launch(game); }} onToggleFavorite={toggleFavorite} onSettings={() => setOverlay("game")}
          onViewCase={() => setOverlay("viewer")} />
      )}
      {overlay === "game" && game && (
        <GameSettings game={game} allGames={games} emulators={emulators} onClose={() => setOverlay(null)}
          collections={settings.collections ?? []} onCollections={(collections) => applySettings({ ...settings, collections })}
          onSaved={patchGame} onDeleted={(id) => setGames((all) => all.filter((g) => g.id !== id))}
          caseStyle={settings.caseStyle} showBand={settings.showBand}
          onMusic={() => setOverlay("song")}
          onChangeArt={(k) => { setArtKind(k); setPickerReturn("game"); setOverlay("cover"); }} onLibraryChanged={reload} written={written} toast={toast} />
      )}
      {overlay === "song" && game && <SongPicker game={game} onClose={() => setOverlay("game")} toast={toast} />}
      {overlay === "cover" && game && artKind === "booklet" && <BookletPicker game={game} onClose={() => setOverlay(pickerReturn)} toast={toast} />}
      {overlay === "cover" && game && artKind !== "booklet" && (
        <CoverPicker game={game} wanted={written.current?.g} kind={artKind} caseStyle={settings.caseStyle} showBand={settings.showBand} onClose={() => setOverlay(pickerReturn)} onChanged={patchGame} toast={toast} />
      )}
      {overlay === "customize" && (
        <CustomizePanel settings={settings} onChange={setSettings} onClose={() => setOverlay(null)} toast={toast} focus={view === "home" ? "home" : "shelf"} folder={view === "home" ? customFolder : openFolder}
          folderOrder={folderKeys(shown, settings)} onCollection={(id) => { setCollection(id ?? NEW); setOverlay("collections"); }}
          art={(() => { const g = [...games].filter((x) => x.background).sort((a, b) => b.lastPlayed - a.lastPlayed)[0]; return g ? fileUrl(g.background, g.updatedAt) : null; })()} />
      )}
      {overlay === "collections" && <CollectionsPanel settings={settings} games={shown} start={collection} onApply={applySettings} onClose={() => setOverlay(null)} />}
      {overlay === "programs" && <ProgramsPanel games={shown} onSaved={patchGame} onClose={() => setOverlay(null)} toast={toast} />}
      {overlay === "arabic" && <ArabicPanel games={shown} onSaved={patchGame} onClose={() => setOverlay(null)} toast={toast} />}
      {overlay === "device" && <DevicePanel settings={settings} games={shown} onApply={applySettings} onClose={() => setOverlay(null)} toast={toast} />}
      {overlay === "padtest" && <PadTest onClose={() => setOverlay(null)} />}
      {overlay === "layout" && <LayoutPicker settings={settings} folder={layoutFolder} home={view === "home"} onApply={applySettings} onClose={() => setOverlay(null)} />}
      {overlay === "theme" && (
        <ThemeEditor settings={settings} onPreview={setSettings} onSave={applySettings} onClose={() => setOverlay(null)} toast={toast} />
      )}
      {overlay === "stats" && <StatsScreen profileName={profile?.name ?? ""} onClose={() => setOverlay(null)} />}
      {(overlay === "profiles" || overlay === "whoplays") && (
        <ProfilePicker childLock={settings.childLock} welcome={overlay === "whoplays"} onClose={() => {
          setOverlay(null);
          // Name or picture may have changed.
          api.listProfiles().then(applyProfiles).catch(() => {});
        }} onSwitched={onProfileSwitched} toast={toast} />
      )}
      {overlay === "viewer" && game && (
        <CaseViewer sounds={settings.boxSounds !== false} game={game} caseStyle={settings.caseStyle} showBand={settings.showBand} onClose={() => setOverlay(null)}
          onChanged={patchGame} onChangeArt={(k) => { setArtKind(k); setPickerReturn("viewer"); setOverlay("cover"); }} />
      )}
      {overlay === "app" && (
        <AppSettings settings={settings} onClose={() => setOverlay(null)} onSaved={setSettings} startTab={settingsTab}
          onEmulatorsChanged={reload} onRescan={() => { setOverlay(null); rescan(); }} toast={toast} />
      )}
      {overlay === "add" && <AddGame onClose={() => setOverlay(null)} toast={toast} onAdded={(g) => { setGames((all) => [...all, g]); setSelectedId(g.id); }}
        onAddFolder={() => { setOverlay(null); addFolder(); }} />}
      {overlay === "indie" && (
        <IndieReview hasFolders={settings.indieFolders.length > 0} onClose={() => setOverlay(null)} onAdded={reload}
          onOpenSettings={() => setOverlay("app")} toast={toast} />
      )}

      {runningGame && !browsing && (
        <RunningScreen title={runningGame.title} active={!overlay}
          onBack={() => api.minimizeWindow().catch(() => {})}
          onMenu={() => setOverlay("guide")}
          onBrowse={() => setBrowsing(true)} />
      )}

      {news && (
        <WhatsNew releases={news} onClose={() => {
          setNews(null);
          api.saveSettings({ ...settings, seenVersion: APP_VERSION }).then(setSettings).catch(() => {});
        }} />
      )}
      {pinFor && (
        <PinPad title="رمز ولي الأمر" hint="الإعدادات تحتاج رمز ملف أحد الكبار."
          onCancel={() => setPinFor(null)}
          onSubmit={async (pin) => {
            if (!(await api.checkParentPin(pin))) return false;
            unlockedUntil.current = Date.now() + 10 * 60_000;
            const fn = pinFor;
            setPinFor(null);
            fn();
            return true;
          }} />
      )}
      {lockPin === "open" && (
        <PinPad title="فتح قفل الأطفال" hint="أدخل رمز ملف أحد الكبار."
          onCancel={() => setLockPin(null)}
          onSubmit={async (pin) => { if (!(await api.checkParentPin(pin))) return false; await setLock(false, pin); return true; }} />
      )}
      {lockPin === "new" && (
        <PinPad key="new" title="رمز جديد لقفل الأطفال" hint="القفل يحتاج رمزاً ما يعرفه الطفل. يصير رمز ملفك الشخصي أيضاً."
          onCancel={() => setLockPin(null)}
          onSubmit={async (pin) => { setLockPin({ again: pin }); return true; }} />
      )}
      {lockPin !== null && typeof lockPin === "object" && (
        <PinPad key="again" title="أعد كتابة الرمز للتأكيد"
          onCancel={() => setLockPin(null)}
          onSubmit={async (pin) => { if (pin !== lockPin.again) return false; await saveLockPin(pin); return true; }} />
      )}
      {settings.childLock && view !== "intro" && <div className="lock-badge" title="قفل الأطفال">🔒</div>}
      {overlay === "feedback" && <Feedback onClose={() => setOverlay(null)} toast={toast} />}
      {(overlay === "guide" || overlay === "quit") && (
        <GuideMenu key={overlay} askQuit={overlay === "quit"} game={runningGame} toast={toast} onClose={() => setOverlay(null)}
          locked={settings.childLock} onToggleLock={() => { setOverlay(null); toggleLock(); }}
          onOpenZeroraf={() => { setOverlay(null); setBrowsing(true); }} />
      )}

      {zoom?.style === "zoom" && <LaunchZoom from={zoom} leaving={!!zoom.leaving} caseStyle={settings.caseStyle} showBand={settings.showBand} />}
      {zoom?.style === "disc" && <LaunchDisc looks={settings.deviceLooks} from={zoom} leaving={!!zoom.leaving} caseStyle={settings.caseStyle} showBand={settings.showBand} />}
      {zoom?.style === "off" && <div className={`launch-zoom ld-off ${zoom.leaving ? "leaving" : ""}`} />}
      {unlocks.length > 0 && running === null && !zoom && (
        <AchievementToast key={unlocks[0].id + unlocks[0].items[0].id} game={games.find((g) => g.id === unlocks[0].id)?.title ?? ""} items={unlocks[0].items}
          onDone={() => setUnlocks((q) => q.slice(1))} />
      )}

      <OnScreenKeyboard />
      <SelectList />

      <div className="toasts">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.error ? "error" : ""}`}>{t.msg}</div>)}
      </div>
    </div>
  );
}

/**
 * ZERORAF came to the front while a game runs (a launcher took the
 * controller's home button, or the game was minimised): never a dead end.
 */
function RunningScreen({ title, active, onBack, onMenu, onBrowse }: {
  title: string; active: boolean; onBack: () => void; onMenu: () => void; onBrowse: () => void;
}) {
  useActions((a) => {
    switch (a) {
      case "a": case "b": return onBack();
      case "start": case "guide": case "select": return onMenu();
      case "y": return onBrowse();
      default: return IGNORED;
    }
  }, active);
  return (
    <div className="running">
      <div className="running-card">
        <div className="pulse" />
        <div>قيد التشغيل: <b dir="auto">{title}</b></div>
        <small>يرجع ARCADE N&H تلقائياً بعد إغلاق اللعبة.</small>
        <div className="running-actions">
          <button className="btn primary" onClick={onBack}><ButtonGlyph b="a" /> الرجوع للعبة</button>
          <button className="btn" onClick={onMenu}><ButtonGlyph b="start" /> القائمة السريعة</button>
          <button className="btn" onClick={onBrowse}><ButtonGlyph b="y" /> تصفح ARCADE N&H</button>
        </div>
      </div>
    </div>
  );
}
