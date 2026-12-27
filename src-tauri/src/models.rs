//! Data types shared between the database, scanners and the frontend.
//! Everything crossing the IPC boundary is serialised in camelCase to match
//! `src/types.ts`.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;

/// A game as stored in SQLite and shown on the shelf.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    pub id: i64,
    pub source: String,
    pub source_id: String,
    pub title: String,
    pub platform: String,
    pub launch_type: String,
    pub launch_target: String,
    pub args: String,
    pub work_dir: String,
    pub run_as_admin: bool,
    pub pre_script: String,
    pub post_script: String,
    pub install_dir: String,
    pub install_size: i64,
    pub region: String,
    pub serial: String,
    pub tags: Vec<String>,
    pub badges: Vec<String>,
    pub favorite: bool,
    pub hidden: bool,
    pub installed: bool,
    pub cover_full: Option<String>,
    pub cover_thumb: Option<String>,
    pub cover_source: String,
    pub background: Option<String>,
    /// Back of the box (covers\_back\<id>.jpg), set by the user.
    #[serde(default)]
    pub cover_back: Option<String>,
    /// Spine cut from a full cover (back | spine | front), if one was set.
    #[serde(default)]
    pub cover_spine: Option<String>,
    /// The game's own disc or cartridge (see paths::disc_art).
    #[serde(default)]
    pub disc_art: Option<String>,
    /// Console whose box a PC game wears ("ps4"), "" when it is its own.
    #[serde(default)]
    pub box_from: String,
    /// Kind of box the user chose for it: a platform code, "" = automatic.
    #[serde(default)]
    pub box_case: String,
    /// The cover is a scan of the real box (its own platform strip included),
    /// so the app shows it whole and draws no strip of its own.
    #[serde(default)]
    pub box_scan: bool,
    pub colors: Vec<String>,
    pub emulator_id: Option<i64>,
    pub core: String,
    pub rom_path: String,
    pub playtime: i64,
    pub last_played: i64,
    pub added_at: i64,
    pub updated_at: i64,
    pub merged_into: Option<i64>,
    /// '' | playing | completed | backlog | dropped (per profile).
    #[serde(default)]
    pub status: String,
    /// 0 = not rated, 1..5 stars (per profile).
    #[serde(default)]
    pub rating: i64,
    /// Focus point of the background art, in % (0 = left / top, 100 = right / bottom).
    #[serde(default = "half")]
    pub bg_x: f64,
    #[serde(default = "third")]
    pub bg_y: f64,
    /// Hidden from kids profiles.
    #[serde(default)]
    pub adult: bool,
    /// Windows HDR while this game runs: "" = as in the settings, "on", "off".
    #[serde(default)]
    pub hdr: String,
    /// Translated to Arabic: "" = as its name says, "on", "off".
    #[serde(default)]
    pub arabic: String,
}

fn half() -> f64 {
    50.0
}
fn third() -> f64 {
    30.0
}

/// What a scanner reports for one installed game. Upserted into `games`
/// without touching user-owned fields (title if renamed, favourite, cover...).
#[derive(Debug, Clone, Default)]
pub struct ScannedGame {
    pub source: String,
    pub source_id: String,
    pub title: String,
    pub platform: String,
    pub launch_type: String,
    pub launch_target: String,
    pub args: String,
    pub work_dir: String,
    pub install_dir: String,
    pub install_size: i64,
    pub region: String,
    pub serial: String,
    pub badges: Vec<String>,
    pub emulator_id: Option<i64>,
    pub rom_path: String,
    /// A cover image already on disk (e.g. Steam's library cache).
    pub local_cover: Option<PathBuf>,
    /// An exe or image used to derive colours for the generated cover.
    pub icon_source: Option<PathBuf>,
}

impl ScannedGame {
    pub fn new(source: &str, source_id: impl Into<String>, title: impl Into<String>) -> Self {
        ScannedGame {
            source: source.to_string(),
            source_id: source_id.into(),
            title: title.into(),
            platform: "pc".into(),
            launch_type: "exe".into(),
            ..Default::default()
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct EmulatorProfile {
    pub id: i64,
    pub name: String,
    pub preset: String,
    pub exe_path: String,
    pub args_template: String,
    pub rom_dirs: Vec<String>,
    pub extensions: Vec<String>,
    pub platform: String,
    pub default_core: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub scanners: HashMap<String, bool>,
    pub indie_folders: Vec<String>,
    pub accent_color: String,
    pub animation_speed: f64,
    pub show_perf: bool,
    pub autostart: bool,
    pub fullscreen: bool,
    pub scan_on_start: bool,
    pub sgdb_key: String,
    pub sgdb_auto: bool,
    pub minimize_on_launch: bool,
    /// Fetch missing covers / backgrounds from Steam, libretro (and SGDB with a key).
    pub auto_art: bool,
    /// "physical" (real box proportions per platform) or "digital" (2:3).
    pub case_style: String,
    /// Coloured platform band on top of each case.
    pub show_band: bool,
    /// Background image visibility, 0..1.
    pub bg_strength: f64,
    /// Interface sounds and their volume (0..1).
    pub sounds: bool,
    pub sound_volume: f64,
    /// Start-up animation.
    pub intro: bool,
    /// Start on the platform screen instead of the shelf of all games.
    pub home_screen: bool,
    /// latest.json of the published releases (empty = use the built-in address).
    pub update_url: String,
    /// Soft generated music on the shelves and the platform screen.
    pub music: bool,
    pub music_volume: f64,
    /// The selected game's own music instead, when it is found (songs.rs).
    pub game_music: bool,
    /// Controller vibration on navigation and launch.
    pub rumble: bool,
    /// Show "Playing <game>" on Discord; needs the Application ID of a Discord app.
    pub discord: bool,
    pub discord_app_id: String,
    /// Ask who is playing at start-up when there is more than one profile.
    pub ask_profile: bool,
    /// Interface sound set: classic | soft | retro | crystal | wood | space.
    pub sound_pack: String,
    /// Shelf layout: arc (curved, going back) | coverflow | big.
    pub shelf_layout: String,
    /// Interface language: "ar" | "en".
    pub language: String,
    /// Font for each language: "system" or a bundled font id.
    pub font_ar: String,
    pub font_en: String,
    /// Shelf: top of the cases (% of the screen height) and their size (share of the height).
    pub shelf_top: f64,
    pub shelf_size: f64,
    /// Selected game: "pop" = space around it and brought forward, "flat" = in line with the others.
    pub focus_style: String,
    /// Platform screen: top (%), size, and background ("logo" | "default" | "image" | "game").
    pub home_top: f64,
    /// The platform folders: "arc" (covers) or "arcade" (arcade machines).
    pub home_layout: String,
    pub home_size: f64,
    pub home_bg: String,
    /// Picture used when `home_bg` is "image".
    pub home_bg_file: String,
    pub home_bg_x: f64,
    pub home_bg_y: f64,
    /// How dark the platform screen's picture is drawn (0..1).
    pub home_bg_dim: f64,
    /// The same for the logo picture ("logo"), which has its own amount.
    pub home_logo_dim: f64,
    /// The logo picture on the platform screen moves.
    pub home_live: bool,
    /// Turn Windows HDR on while any game runs (a game can choose otherwise).
    pub hdr_games: bool,
    /// Background music: "platform" (a tune per platform) or one style everywhere.
    pub music_style: String,
    /// Customisation of each platform folder, keyed by group.
    pub folders: HashMap<String, FolderStyle>,
    /// Interface size: 0 = automatic (enlarged on big screens), else a zoom.
    pub ui_scale: f64,
    /// Saved looks: { name, look: {...settings subset} }, kept as the UI wrote them.
    pub themes: Vec<serde_json::Value>,
    /// Break reminder after this many minutes of play (0 = off).
    pub break_minutes: i64,
    /// Last version whose "What's new" list was shown.
    pub seen_version: String,
    /// How a pad opens the quick menu: "combo" (Select + Start), "button" (Xbox / PS), "both".
    pub guide_mode: String,
    /// Platform folders in the user's order ("all" = All games).
    pub folder_order: Vec<String>,
    /// Keyboard keys the user changed: button -> key.
    pub key_bindings: HashMap<String, String>,
    /// TV mode: keep everything this far (% of the screen) from the edges.
    pub tv_margin: f64,
    /// Kids lock: the app cannot be closed or left until it is unlocked.
    pub child_lock: bool,
    /// RetroAchievements account (user name and the user's own Web API key).
    pub ra_user: String,
    pub ra_key: String,
    /// Windows notification when a game unlocks an achievement.
    pub achievement_alerts: bool,
    /// Notice when a controller's battery is low or has finished charging.
    pub battery_alerts: bool,
    /// Where downloaded emulators go (empty = the usual place).
    pub emulators_dir: String,
    /// Starting a game: "disc" (goes into the machine), "zoom" (the box comes
    /// closer) or "off".
    pub launch_style: String,
    /// Colour and stickers of the machine a game goes into, by console, kept
    /// as the UI wrote them.
    pub device_looks: HashMap<String, serde_json::Value>,
    /// Boxes sound like what they are made of when opened.
    pub box_sounds: bool,
    /// The user's own folders of games: { id, name, color, games }.
    pub collections: Vec<serde_json::Value>,
    /// Performance mode: close these programs before a game, open them after it.
    pub boost: bool,
    pub boost_apps: Vec<crate::boost::BoostApp>,
}

/// One platform folder's look on the platform screen. Empty = default.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FolderStyle {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bg_x: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bg_y: Option<f64>,
    /// The user's own emblem (a logo) in place of the drawn device shape.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub emblem: Option<String>,
    /// The user's own intro (picture, animated picture or video) when the folder opens.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intro: Option<String>,
    /// Its own way of showing the games ("library", "grid"…).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layout: Option<String>,
    pub hidden: bool,
}

/// Where ZERORAF looks for updates when the setting is left empty: the
/// latest.json attached to the newest GitHub release.
pub const DEFAULT_UPDATE_URL: &str =
    "https://github.com/Nooh24/zeroraf/releases/latest/download/latest.json";

impl Default for Settings {
    fn default() -> Self {
        Settings {
            auto_art: true,
            case_style: "physical".into(),
            show_band: true,
            bg_strength: 0.6,
            sounds: true,
            sound_volume: 0.6,
            intro: true,
            home_screen: true,
            update_url: String::new(),
            music: true,
            music_volume: 0.35,
            game_music: true,
            rumble: true,
            discord: true,
            discord_app_id: String::new(),
            ask_profile: true,
            sound_pack: "classic".into(),
            shelf_layout: "arc".into(),
            language: "ar".into(),
            font_ar: "system".into(),
            font_en: "system".into(),
            shelf_top: 24.0,
            shelf_size: 0.48,
            focus_style: "pop".into(),
            home_top: 20.0,
            home_layout: "arc".into(),
            home_size: 0.58,
            home_bg: "logo".into(),
            home_bg_file: String::new(),
            home_bg_x: 50.0,
            home_bg_y: 40.0,
            home_bg_dim: 0.55,
            home_logo_dim: 0.35,
            home_live: true,
            hdr_games: false,
            music_style: "platform".into(),
            folders: HashMap::new(),
            ui_scale: 0.0,
            themes: Vec::new(),
            break_minutes: 0,
            seen_version: String::new(),
            guide_mode: "combo".into(),
            folder_order: Vec::new(),
            key_bindings: HashMap::new(),
            tv_margin: 0.0,
            child_lock: false,
            ra_user: String::new(),
            ra_key: String::new(),
            achievement_alerts: true,
            battery_alerts: true,
            emulators_dir: String::new(),
            launch_style: "disc".into(),
            device_looks: HashMap::new(),
            box_sounds: true,
            collections: vec![],
            boost: false,
            boost_apps: vec![],
            scanners: HashMap::new(),
            indie_folders: vec![],
            accent_color: "#5ab0ff".into(),
            animation_speed: 1.0,
            show_perf: false,
            autostart: false,
            fullscreen: false,
            scan_on_start: true,
            sgdb_key: String::new(),
            sgdb_auto: false,
            minimize_on_launch: true,
        }
    }
}

impl Settings {
    pub fn scanner_enabled(&self, key: &str) -> bool {
        *self.scanners.get(key).unwrap_or(&true)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManualGameInput {
    pub title: String,
    pub platform: String,
    pub launch_type: String,
    pub launch_target: String,
    pub args: String,
    pub work_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExeInfo {
    pub path: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndieCandidate {
    pub folder: String,
    pub title: String,
    pub exes: Vec<ExeInfo>,
    pub suggested: String,
    pub already_added: bool,
    pub has_mods: bool,
}

/// Result of adding a whole games folder.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderAddResult {
    /// Games newly added to the library.
    pub added: usize,
    /// Games found under the folder (new and already present).
    pub total: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndieSelection {
    pub title: String,
    pub exe: String,
    pub folder: String,
    pub has_mods: bool,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ScanReport {
    pub found: HashMap<String, usize>,
    pub errors: Vec<String>,
    pub total: usize,
}

/// One cover / background choice offered by the art picker.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtOption {
    pub url: String,
    pub thumb: String,
    pub width: i64,
    pub height: i64,
    /// "Steam", "libretro" or "SteamGridDB"
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PerfStats {
    pub cpu: f32,
    pub gpu: Option<f32>,
    pub ram_used: u64,
    pub ram_total: u64,
}

pub fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: i64,
    pub name: String,
    pub color: String,
    /// Picture file (avatars\<id>.jpg), if the profile has one.
    #[serde(default)]
    pub avatar: Option<String>,
    /// Picture change time, so the UI reloads a replaced picture.
    #[serde(default)]
    pub avatar_v: i64,
    #[serde(default)]
    pub has_pin: bool,
    /// Kids profile: "adult" games are hidden and settings need a parent's PIN.
    #[serde(default)]
    pub kids: bool,
    /// Only from the UI when saving: None keeps the PIN, "" removes it.
    #[serde(default, skip_serializing)]
    pub pin: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profiles {
    pub profiles: Vec<Profile>,
    pub active: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayStat {
    pub start: i64,
    pub secs: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStat {
    pub id: i64,
    pub title: String,
    pub platform: String,
    pub secs: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformStat {
    pub platform: String,
    pub secs: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub total_secs: i64,
    pub week_secs: i64,
    pub month_secs: i64,
    pub games_played: i64,
    pub sessions: i64,
    /// Last 14 days, oldest first.
    pub days: Vec<DayStat>,
    pub top_games: Vec<GameStat>,
    pub top_platforms: Vec<PlatformStat>,
}