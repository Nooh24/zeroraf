//! A game's own music, played while it is selected on the shelf.
//!
//! Found on Deezer's public API, as 30-second clips: the game's own soundtrack,
//! else what comes closest (HAND, the film it was made from, its series). The clips are streamed, never saved (Deezer's terms), and
//! their addresses expire within minutes, so only the album or track number is
//! kept and fresh addresses are asked for each time. The user can choose
//! another track, a file of their own, or none:
//!
//! - `music\<id>.json`  the user's choice (no file = automatic)
//! - `music\<id>.<ext>` the user's own file
//! - `cache\songs2.json` which album or track was found for a title (0 = none)

use crate::{art, models::now, paths};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const API: &str = "https://api.deezer.com";
pub const AUDIO: [&str; 8] = ["mp3", "m4a", "aac", "ogg", "opus", "flac", "wav", "webm"];
/// Look again for a soundtrack that was not there after this long.
const AGAIN: i64 = 21 * 24 * 3600;
/// Clips of the album played one after the other.
const CLIPS: usize = 6;

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Song {
    pub id: u64,
    pub title: String,
    pub artist: String,
    pub album: String,
    /// Address of the clip, or the path of the user's file.
    pub url: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct GameSongs {
    /// auto | off | song | file
    pub mode: String,
    pub songs: Vec<Song>,
}

fn dir() -> PathBuf {
    paths::data_dir().join("music")
}
fn choice_file(id: i64) -> PathBuf {
    dir().join(format!("{id}.json"))
}

fn choice(id: i64) -> Option<GameSongs> {
    serde_json::from_str(&std::fs::read_to_string(choice_file(id)).ok()?).ok()
}

/// Back to automatic; also when the game leaves the library.
pub fn forget(id: i64) {
    let _ = std::fs::remove_file(choice_file(id));
    for ext in AUDIO {
        let _ = std::fs::remove_file(dir().join(format!("{id}.{ext}")));
    }
}

fn keep(id: i64, c: &GameSongs) -> Result<(), String> {
    std::fs::create_dir_all(dir()).map_err(|e| e.to_string())?;
    std::fs::write(choice_file(id), serde_json::to_string(c).unwrap()).map_err(|e| e.to_string())
}

pub fn set_off(id: i64) -> Result<(), String> {
    forget(id);
    keep(id, &GameSongs { mode: "off".into(), songs: vec![] })
}

pub fn set_song(id: i64, track: u64) -> Result<(), String> {
    let mut s = track_of(track)?.ok_or("ما فيه مقطع لهذه الأغنية")?;
    s.url.clear();
    forget(id);
    keep(id, &GameSongs { mode: "song".into(), songs: vec![s] })
}

/// Copy the user's file next to the library (the window may only read there).
pub fn set_file(id: i64, from: &Path) -> Result<(), String> {
    let ext = from.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if !AUDIO.contains(&ext.as_str()) {
        return Err("الملف ليس ملف صوت".into());
    }
    if std::fs::metadata(from).map_err(|e| e.to_string())?.len() > 100 * 1024 * 1024 {
        return Err("الملف أكبر من 100 ميجابايت".into());
    }
    std::fs::create_dir_all(dir()).map_err(|e| e.to_string())?;
    // Copied first, so a failed copy leaves the earlier choice as it was.
    let part = dir().join(format!("{id}.part"));
    std::fs::copy(from, &part).map_err(|e| { let _ = std::fs::remove_file(&part); e.to_string() })?;
    forget(id);
    std::fs::rename(&part, dir().join(format!("{id}.{ext}"))).map_err(|e| e.to_string())?;
    let title = from.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    keep(id, &GameSongs { mode: "file".into(), songs: vec![Song { title, ..Default::default() }] })
}

/// What to play for a game, with addresses that work now.
pub fn for_game(id: i64, title: &str, platform: &str) -> Result<GameSongs, String> {
    match choice(id) {
        Some(c) if c.mode == "off" => Ok(c),
        Some(mut c) if c.mode == "file" => {
            let file = AUDIO.iter().map(|e| dir().join(format!("{id}.{e}"))).find(|p| p.is_file());
            match (file, c.songs.first_mut()) {
                (Some(f), Some(s)) => s.url = f.to_string_lossy().into_owned(),
                _ => c.songs.clear(),
            }
            Ok(c)
        }
        Some(mut c) if c.mode == "song" => {
            let track = c.songs.first().map(|s| s.id).unwrap_or(0);
            c.songs = track_of(track)?.into_iter().collect();
            Ok(c)
        }
        _ => Ok(GameSongs { mode: "auto".into(), songs: automatic(title, platform)? }),
    }
}

// ---------------- Deezer ----------------

/// Ok(None) = Deezer has no such thing; Err = could not ask.
fn ask(path: &str) -> Result<Option<Value>, String> {
    let v = art::get_json(&format!("{API}/{path}"))?;
    match v.get("error").and_then(|e| e.get("code")).and_then(Value::as_i64) {
        Some(800) => Ok(None),
        Some(c) => Err(format!("Deezer {c}")),
        None if v.get("error").is_some() => Err("Deezer".into()),
        None => Ok(Some(v)),
    }
}

fn text(v: &Value, k: &str) -> String {
    v[k].as_str().unwrap_or("").to_string()
}

fn song(v: &Value, album: &str) -> Option<Song> {
    let url = text(v, "preview");
    if !url.starts_with("https://") {
        return None;
    }
    let of = text(&v["album"], "title");
    Some(Song { id: v["id"].as_u64()?, title: text(v, "title"), artist: text(&v["artist"], "name"), album: if of.is_empty() { album.into() } else { of }, url })
}

fn track_of(id: u64) -> Result<Option<Song>, String> {
    Ok(ask(&format!("track/{id}"))?.and_then(|v| song(&v, "")))
}

/// Tracks to choose from.
pub fn search(query: &str) -> Result<Vec<Song>, String> {
    let v = ask(&format!("search?limit=40&q={}", art::encode(query)))?.unwrap_or_default();
    Ok(v["data"].as_array().into_iter().flatten().filter_map(|t| song(t, "")).collect())
}

/// An album, or a single track; both 0 = nothing found.
#[derive(Serialize, Deserialize, Clone, Copy, Default, Debug, PartialEq)]
#[serde(default)]
struct Found {
    album: u64,
    track: u64,
    at: i64,
}
static CACHE: Mutex<()> = Mutex::new(());
fn cache_file() -> PathBuf {
    paths::data_dir().join("cache").join("songs2.json")
}
fn known() -> HashMap<String, Found> {
    std::fs::read_to_string(cache_file()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}
fn remember(name: &str, found: Found) {
    let _one = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    let mut all = known();
    all.insert(name.into(), Found { at: now(), ..found });
    let _ = std::fs::create_dir_all(paths::data_dir().join("cache"));
    let _ = std::fs::write(cache_file(), serde_json::to_string(&all).unwrap());
}

fn automatic(title: &str, platform: &str) -> Result<Vec<Song>, String> {
    let name = plain(title);
    let key = if is_old(platform) { format!("{name}|old") } else { name.clone() };
    if let Some(f) = known().get(&key).copied().filter(|f| now() - f.at < AGAIN || f.album + f.track != 0) {
        let songs = songs_of(f, &name)?;
        if !songs.is_empty() || f.album + f.track == 0 {
            return Ok(songs);
        } // taken down: look again
    }
    let (found, songs) = look(&name, platform)?;
    remember(&key, found);
    Ok(songs)
}

fn songs_of(f: Found, name: &str) -> Result<Vec<Song>, String> {
    if f.track != 0 {
        return Ok(track_of(f.track)?.into_iter().collect());
    }
    if f.album == 0 {
        return Ok(vec![]);
    }
    Ok(ask(&format!("album/{}", f.album))?.map(|v| clips(&v, name)).unwrap_or_default())
}

/// The closest music there is, best first: the game's own, chosen by hand,
/// the film's, the series'.
fn look(name: &str, platform: &str) -> Result<(Found, Vec<Song>), String> {
    let album = |a: &Album| Found { album: a.id, ..Default::default() };
    let work = work_name(name);
    let all = albums(name)?;
    let mut ways: Vec<Found> = pick(name, platform, &all).map(album).into_iter().chain(by_hand(name)).collect();
    if ways.is_empty() {
        let more = if work.eq_ignore_ascii_case(name) { vec![] } else { albums(&work)? };
        ways.extend(film(&work, platform, &all).or_else(|| film(&work, platform, &more)).map(album));
        if let Some(s) = series(name).filter(|_| ways.is_empty()) {
            ways.extend(of_series(&s, &albums(&s)?).map(album));
        }
    }
    for f in ways {
        let songs = songs_of(f, name)?;
        if !songs.is_empty() {
            return Ok((f, songs));
        }
    }
    Ok((Found::default(), vec![]))
}

/// The clips of an album to play: its main theme first, then the best known.
pub fn clips(album: &Value, game: &str) -> Vec<Song> {
    let of = text(album, "title");
    let mut list: Vec<(u8, i64, Song)> = album["tracks"]["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|t| {
            let s = song(t, &of)?;
            let low = s.title.to_lowercase();
            let main = ["main theme", "main title", "title theme", "title screen", "theme of", "main menu"].iter().any(|w| low.contains(w));
            let first = if main || art::same_game(&s.title, game) { 0 } else if low.contains("theme") { 1 } else { 2 };
            Some((first, -t["rank"].as_i64().unwrap_or(0), s))
        })
        .collect();
    list.sort_by_key(|(first, rank, _)| (*first, *rank));
    list.into_iter().map(|(_, _, s)| s).take(CLIPS).collect()
}

#[derive(Clone, Debug)]
pub struct Album {
    pub id: u64,
    pub title: String,
    pub artist: String,
    pub tracks: u64,
}

fn albums(name: &str) -> Result<Vec<Album>, String> {
    let v = ask(&format!("search/album?limit=50&q={}", art::encode(&format!("{name} soundtrack"))))?.unwrap_or_default();
    Ok(v["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| Some(Album { id: a["id"].as_u64()?, title: text(a, "title"), artist: text(&a["artist"], "name"), tracks: a["nb_tracks"].as_u64().unwrap_or(0) }))
        .collect())
}

/// Lower-case words, without the studio in front ("Disney-Pixar Cars").
fn words(name: &str) -> Vec<String> {
    let low = name.to_lowercase().replace("'s", "").replace("\u{2019}s", "");
    let mut w: Vec<String> = low.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(String::from).collect();
    while w.len() > 1 && matches!(w[0].as_str(), "disney" | "pixar" | "dreamworks" | "the") {
        w.remove(0);
    }
    w
}

/// The film or show a game is named after: no studio, no "The Videogame".
fn work_name(name: &str) -> String {
    let mut w = words(name);
    while w.len() > 1 && matches!(w[w.len() - 1].as_str(), "game" | "videogame" | "video" | "the") {
        w.pop();
    }
    w.join(" ")
}

enum By {
    Album(u64),
    Track(u64),
}
use By::{Album as A, Track as T};
/// Well-known games whose music the search cannot find by name: the original
/// work's, the series', or a version of the theme. (First words of the title;
/// the longer names first.)
const HAND: [(&str, By); 45] = [
    ("007 quantum of solace", A(7066058)),
    ("007", T(3200573)), // the James Bond theme
    ("james bond", T(3200573)),
    ("batman vengeance", A(90276202)), // the animated series
    ("batman rise of sin tzu", A(90276202)),
    ("ben 10 alien force", T(3368334821)),
    ("ben 10", A(757177211)),
    ("bolt", A(302668)),
    ("bee movie", A(1208769)),
    ("cars", A(13632934)),
    ("crash of the titans", A(190092182)),
    ("crash bandicoot", A(190092182)),
    ("crash nitro kart", A(190092182)),
    ("crash tag team racing", A(190092182)),
    ("crash mind over mutant", A(190092182)),
    ("crash twinsanity", A(739632641)),
    ("forza horizon 4", A(437086567)),
    ("forza horizon 5", A(436648487)),
    ("grand theft auto san andreas", T(90426719)),
    ("grand theft auto vice city", T(90426729)),
    ("incredibles", A(2310491)),
    ("iron man", T(4191978)), // Black Sabbath, as in the film
    ("kim possible", A(303229)),
    ("lego batman", A(90119782)),
    ("matrix", A(189250552)),
    ("max payne 2", A(6030387)),
    ("max payne", T(117921482)), // by its composer
    ("minecraft", A(894481382)),
    ("mortal kombat", A(216216262)), // the arcade game
    ("need for speed underground 2", T(1116032962)),
    ("outlast trials", A(632924001)),
    ("pirates of the caribbean", A(2313131)),
    ("prince of persia", A(1317124)), // the trilogy
    ("ratchet clank", A(712038401)),
    ("resident evil 4", A(487254415)), // the remake's
    ("resident evil code veronica", T(3592857542)),
    ("scarface", A(342918347)),
    ("secret saturdays", T(80057046)),
    ("spider man 2", A(75281)),
    ("spider man", A(1401753)),
    ("tarzan", A(74437962)),
    ("taz", T(123836478)),
    ("teenage mutant ninja turtles", A(323137107)),
    ("tmnt", A(323137107)),
    ("wallace gromit", T(3124369381)),
];

fn by_hand(name: &str) -> Option<Found> {
    let w = words(name).join(" ");
    let (_, by) = HAND.iter().find(|(n, _)| w == *n || w.strip_prefix(n).is_some_and(|r| r.starts_with(' ')))?;
    Some(match by {
        A(id) => Found { album: *id, ..Default::default() },
        T(id) => Found { track: *id, ..Default::default() },
    })
}

/// The music of the film an old console game was made from. (Newer games often
/// only share a film's name.)
fn film<'a>(work: &str, platform: &str, all: &'a [Album]) -> Option<&'a Album> {
    let of_film = |a: &Album| {
        let low = a.title.to_lowercase();
        ["motion picture", "film", "movie", "original score"].iter().any(|w| low.contains(w))
    };
    if !is_old(platform) {
        return None;
    }
    let good = |a: &&Album| a.tracks >= 5 && of_film(a) && !changed(a, work) && album_game(&a.title).is_some_and(|n| art::same_game(&n, work) || words(&n) == words(work));
    all.iter().find(good)
}

/// "Need for Speed" of "Need for Speed - Carbon", "Tekken" of "Tekken 5".
fn series(name: &str) -> Option<String> {
    let number = |w: &str| (w.len() < 3 && w.parse::<u32>().is_ok()) || matches!(w, "II" | "III" | "IV" | "V" | "VI" | "VII" | "VIII" | "IX" | "X");
    let head = name.split([':', '–']).next()?.split(" - ").next()?.trim();
    let mut w: Vec<&str> = head.split_whitespace().collect();
    if w.len() > 1 && number(w[w.len() - 1]) {
        w.pop();
    }
    let s = w.join(" ");
    (s.len() >= 4 && s != name).then_some(s)
}

/// Another game of the series: only an album that is certainly a game's.
fn of_series<'a>(s: &str, all: &'a [Album]) -> Option<&'a Album> {
    let head = words(s);
    all.iter().find(|a| {
        let low = format!("{} {}", a.title, a.artist).to_lowercase();
        let game = low.split(|c: char| !c.is_alphanumeric()).any(|w| w == "game" || w == "games") || HOUSES.iter().any(|h| a.artist.to_lowercase().contains(h));
        game && a.tracks >= 5 && !FILM.iter().any(|w| low.contains(w)) && !changed(a, s) && album_game(&a.title).is_some_and(|n| words(&n).starts_with(&head))
    })
}

/// Covers, remixes, karaoke… (unless the game's own name has the word).
fn changed(a: &Album, game: &str) -> bool {
    let (s, game) = (format!("{} {}", a.title, a.artist).to_lowercase(), game.to_lowercase());
    OTHER.iter().any(|w| !game.contains(w) && s.contains(w))
}

/// The title as a soundtrack would carry it: no brackets, disc number, or the
/// "AR" some translated copies end with ("Resident Evil 4AR").
pub fn plain(title: &str) -> String {
    let mut t = art::plain_title(title.split(['(', '[']).next().unwrap_or(title));
    if let Some((a, last)) = t.rsplit_once(' ') {
        let l = last.to_ascii_lowercase();
        let disc = ["d", "cd", "dvd", "disc"].iter().any(|p| l.strip_prefix(p).is_some_and(|n| n.len() == 1 && n.chars().all(|c| c.is_ascii_digit())));
        if disc || last == "AR" {
            t = a.trim_end_matches([' ', '-']).to_string();
        }
    }
    if let Some(a) = t.strip_suffix("AR") {
        if a.ends_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit()) {
            t = a.to_string();
        }
    }
    t
}

/// The game an album is the soundtrack of: what stands before "Original
/// Soundtrack", "OST", "(Official Score)"… None = not named as a soundtrack.
fn album_game(title: &str) -> Option<String> {
    let low = title.to_lowercase().replace(['（', '）', '(', ')', '[', ']', ':', ',', '-', '–', '|', '.'], " ");
    let words: Vec<&str> = low.split_whitespace().collect();
    let sound = |i: usize| matches!(words[i], "soundtrack" | "soundtracks" | "ost" | "score") || (words[i] == "sound" && words.get(i + 1) == Some(&"track"));
    let at = (0..words.len()).find(|&i| sound(i))?;
    let mut end = at;
    while end > 0 && matches!(words[end - 1], "original" | "official" | "the" | "video" | "game" | "playstation" | "complete" | "full" | "motion" | "picture" | "movie" | "film" | "from" | "music") {
        end -= 1;
    }
    // "The Music of Red Dead Redemption 2 (Original Score)"
    let mut start = usize::from(words[0] == "the");
    start = if words.get(start) == Some(&"music") && matches!(words.get(start + 1), Some(&"of" | &"from")) { start + 2 } else { 0 };
    (end > start).then(|| words[start..end].join(" "))
}

/// Consoles from before the remakes and reboots that share a game's name.
fn is_old(platform: &str) -> bool {
    !matches!(platform, "" | "pc" | "steam" | "ps4" | "ps5" | "xone" | "xseries" | "xbox" | "switch" | "switch2" | "epic" | "gog" | "ea" | "ubisoft" | "battlenet" | "amazon" | "riot" | "itch" | "indie")
}

/// Same name, another work: (game, artist, only wrong for the old console game).
const WRONG: [(&str, &str, bool); 4] = [
    ("God of War", "bear mccreary", true),          // the 2018 game
    ("Resident Evil 4", "capcom", true),            // the 2023 remake
    ("Devil May Cry", "noisia", false),             // DmC (2013)
    ("Ratchet & Clank", "evan wise", false),        // the film
];
/// The game's, though a film of the same name exists.
const RIGHT: [(&str, &str); 1] = [("Bully", "shawn lee")];

fn year(w: &str) -> Option<u32> {
    (w.len() == 4).then(|| w.parse().ok()).flatten().filter(|y| (1980..2100).contains(y))
}

const FILM: [&str; 8] = ["motion picture", "film", "movie", "television", "tv series", "netflix", "stage play", "musical"];
const OTHER: [&str; 18] = [
    "karaoke", "tribute", "piano", "cover", "lofi", "lo-fi", "remix", "8-bit", "8 bit", "music box", "inspired", "metal version", "guitar", "relax", "ringtone", "synthwave",
    "fan made", "unofficial",
];
/// Labels that publish their own games' music.
const HOUSES: [&str; 11] = ["capcom", "konami", "sega", "square enix", "nintendo", "atlus", "bandai", "ea games", "ubisoft", "xbox", "rockstar"];

/// The game's own soundtrack among the results, or nothing: another game of
/// the series, the film of the same name, a remake's music for the old game
/// and fan versions are not it.
pub fn pick<'a>(game: &str, platform: &str, all: &'a [Album]) -> Option<&'a Album> {
    let old = is_old(platform);
    let has = |a: &Album, words: &[&str]| {
        let s = format!("{} {}", a.title, a.artist).to_lowercase();
        words.iter().any(|w| s.contains(w))
    };
    let artist = |a: &Album, w: &str| a.artist.to_lowercase().contains(w);
    let same: Vec<&Album> = all
        .iter()
        .filter(|a| {
            album_game(&a.title).is_some_and(|n| {
                // "God of War (2005)"; "Cyberpunk 2077" keeps its number.
                let bare = n.rsplit_once(' ').filter(|(_, y)| year(y).is_some()).map(|(b, _)| b.to_string());
                art::same_game(&n, game) || bare.is_some_and(|b| art::same_game(&b, game))
            })
        })
        .collect();
    // A year in the album's name that is not in the game's: which version it is.
    let version = |a: &Album| a.title.split(|c: char| !c.is_alphanumeric()).filter_map(year).find(|y| !game.contains(&y.to_string()));
    let film = same.iter().any(|a| has(a, &FILM));
    let mut good: Vec<&Album> = same
        .into_iter()
        // The game's own name may hold such a word ("Piano Tiles").
        .filter(|a| a.tracks >= 3 && !has(a, &FILM) && !changed(a, game))
        .filter(|a| {
            !film
                || a.title.to_lowercase().split(|c: char| !c.is_alphanumeric()).any(|w| w == "game")
                || HOUSES.iter().any(|w| artist(a, w))
                || RIGHT.iter().any(|(g, w)| art::same_game(g, game) && artist(a, w))
        })
        .filter(|a| !WRONG.iter().any(|(g, w, only_old)| (old || !only_old) && art::same_game(g, game) && artist(a, w)))
        .filter(|a| !old || version(a).is_none_or(|y| y < 2014))
        .collect();
    // Stable: Deezer's order otherwise.
    good.sort_by_key(|a| {
        let older = version(a).is_some_and(|y| y < 2014);
        (if old { !older } else { older }, !HOUSES.iter().any(|w| artist(a, w)))
    });
    good.first().copied()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn al(title: &str, artist: &str, tracks: u64) -> Album {
        Album { id: 1, title: title.into(), artist: artist.into(), tracks }
    }
    fn hit(game: &str, all: &[Album]) -> Option<String> {
        hit_on(game, "ps2", all)
    }
    fn hit_on(game: &str, platform: &str, all: &[Album]) -> Option<String> {
        pick(&plain(game), platform, all).map(|a| a.artist.clone())
    }

    #[test]
    fn soundtrack_of_the_very_game() {
        assert!(hit("God of War II", &[al("God of War II (Original Video Game Soundtrack)", "Various Artists", 27)]).is_some());
        assert!(hit_on("Resident Evil 4AR", "pc", &[al("RESIDENT EVIL 4 Original Sound Track", "Capcom Sound Team", 80)]).is_some());
        assert!(hit("Silent Hill 3", &[al("SILENT HILL3 （Original Soundtrack）", "Akira Yamaoka", 26)]).is_some());
        assert!(hit_on("Silent Hill 2", "pc", &[al("SILENT HILL 2 ORIGINAL SOUNDTRACK -2024-", "Akira Yamaoka", 93)]).is_some());
        assert!(hit("Red Dead Redemption 2", &[al("The Music of Red Dead Redemption 2 (Original Score)", "Various Artists", 20)]).is_some());
        assert!(hit("Sonic Unleashed", &[al("SONIC UNLEASHED ORIGINAL SOUNDTRACK PLANETARY PIECES Vol. 1", "SEGA", 31)]).is_some());
        assert!(hit("Medal of Honor - Rising Sun (USA)", &[al("Medal of Honor: Rising Sun (Original Soundtrack)", "Christopher Lennertz", 31)]).is_some());
        assert_eq!(hit("Devil May Cry", &[al("Devil May Cry (Original Game Soundtrack)", "Noisia", 36), al("Devil May Cry Original Soundtrack", "Capcom Sound Team", 73)]).unwrap(), "Capcom Sound Team");
    }

    #[test]
    fn not_another_game_a_film_or_a_song() {
        assert!(hit("25 to Life", &[al("25 To Life", "P$C", 15)]).is_none());
        assert!(hit("Devil May Cry 2 D1", &[al("DEVIL MAY CRY 5 Original SoundTrack", "Capcom Sound Team", 136), al("Devil May Cry Original Soundtrack", "Capcom Sound Team", 73)]).is_none());
        assert!(hit("Batman Begins", &[al("Batman Begins (Original Motion Picture Soundtrack)", "Hans Zimmer", 12)]).is_none());
        // The film exists: only an album that says "game" will do.
        let film = al("Iron Man (Original Motion Picture Soundtrack)", "Ramin Djawadi", 19);
        // The series' volumes, not the game.
        assert!(hit("Iron Man", &[al("Iron Man, Vol. 1 (Original Soundtrack)", "Keith Emerson", 6)]).is_none());
        assert!(hit("Iron Man", &[film.clone(), al("Iron Man (Original Soundtrack)", "Someone", 6)]).is_none());
        assert_eq!(hit("Iron Man", &[film, al("Iron Man (Original Game Soundtrack)", "X", 6)]).unwrap(), "X");
        assert!(hit("Grand Theft Auto VI", &[al("Grand Theft Auto VI Soundtrack", "Someone", 1)]).is_none());
        assert!(hit("Bully", &[al("Bully Soundtrack Piano Cover", "Someone", 9)]).is_none());
    }

    #[test]
    fn the_version_of_the_console() {
        let id = |t: &str, a: &str, n| Album { id: n, ..al(t, a, 20) };
        let pick = |g: &str, p: &str, l: &[Album]| pick(g, p, l).map(|a| a.id);
        let gow = [id("God of War (PlayStation Soundtrack)", "Bear McCreary", 1), id("God of War (2005) (Original Soundtrack from the Video Game)", "Various Artists", 2)];
        assert_eq!((pick("God of War", "ps2", &gow), pick("God of War", "ps3", &gow), pick("God of War", "pc", &gow), pick("God of War", "ps4", &gow)), (Some(2), Some(2), Some(1), Some(1)));
        assert_eq!(pick("God of War", "ps2", &gow[..1]), None);
        let sh = [id("SILENT HILL 2 ORIGINAL SOUNDTRACK -2024-", "Akira Yamaoka", 1), id("SILENT HILL2 （Original Soundtrack）", "Akira Yamaoka", 2)];
        assert_eq!(pick("Silent Hill 2", "ps2", &sh), Some(2));
        assert_eq!(pick("Resident Evil 4", "ps2", &[id("RESIDENT EVIL 4 Original Sound Track", "Capcom Sound Team", 1)]), None);
        assert_eq!(pick("Ratchet & Clank", "ps2", &[id("Ratchet & Clank (Original Soundtrack Album)", "Evan Wise & Jingle Punks", 1)]), None);
        assert_eq!(pick("Bully", "ps2", &[id("Bully (Original Movie Soundtrack)", "Various Artists", 1), id("Bully (Original Soundtrack)", "Shawn Lee", 2)]), Some(2));
        let dmc = [id("Devil May Cry (Soundtrack from the Netflix Series)", "Power Glove", 1), id("Devil May Cry (Original Game Soundtrack)", "Noisia", 2), id("Devil May Cry Original Soundtrack", "Capcom Sound Team", 3)];
        assert_eq!(pick("Devil May Cry", "ps2", &dmc), Some(3));
        assert_eq!(pick("Cyberpunk 2077", "pc", &[id("Cyberpunk 2077 - Original Score EP", "Marcin Przybyłowicz", 1)]), Some(1));
    }

    #[test]
    fn the_closest_music() {
        let hand = |t: &str| by_hand(&plain(t)).map(|f| f.album + f.track);
        assert_eq!(hand("Disney-Pixar Cars - Race-O-Rama"), Some(13632934));
        assert_eq!(hand("Disney's Kim Possible - What's the Switch"), Some(303229));
        assert_eq!(hand("007 Quantum of Solace"), Some(7066058));
        assert_eq!(hand("007 Nightfire"), Some(3200573));
        assert_eq!(hand("Grand Theft Auto - San AndreasAR"), Some(90426719));
        assert_eq!(hand("Ben 10 - Protector of Earth"), Some(757177211));
        assert_eq!(hand("Boltgun"), None);
        assert_eq!(work_name("DreamWorks Shrek 2 The Videogame"), "shrek 2");
        let films = [al("Shrek (Original Motion Picture Score)", "HGW", 27), al("Shrek 2 (Original Motion Picture Soundtrack)", "Various Artists", 14)];
        assert_eq!(film("shrek 2", "ps2", &films).unwrap().tracks, 14);
        assert!(film("shrek 2", "pc", &films).is_none());
        let rings = [al("The Lord of the Rings: The Two Towers (Original Motion Picture Soundtrack)", "Howard Shore", 20)];
        assert!(film(&work_name("The Lord of the Rings The Two Towers"), "ps2", &rings).is_some());
        assert_eq!(series("Need for Speed - Underground").as_deref(), Some("Need for Speed"));
        assert_eq!(series("Tekken 5").as_deref(), Some("Tekken"));
        assert_eq!(series("Bully"), None);
        let nfs = [al("Need for Speed (Original Motion Picture Soundtrack)", "X", 20), al("Need for Speed: Carbon (Original Soundtrack)", "EA Games Soundtrack", 17)];
        assert_eq!(of_series("Need for Speed", &nfs).unwrap().tracks, 17);
        assert!(of_series("Tekken", &nfs).is_none());
    }

    #[test]
    fn main_theme_first_then_best_known() {
        let v = serde_json::json!({"title": "G OST", "tracks": {"data": [
            {"id": 1, "title": "Boss", "rank": 900, "preview": "https://a", "artist": {"name": "A"}},
            {"id": 2, "title": "Nothing to hear", "rank": 999, "preview": "", "artist": {"name": "A"}},
            {"id": 3, "title": "G - Main Titles", "rank": 5, "preview": "https://c", "artist": {"name": "A"}},
            {"id": 4, "title": "Village", "rank": 950, "preview": "https://d", "artist": {"name": "A"}}]}});
        let s = clips(&v, "G");
        assert_eq!(s.iter().map(|s| s.id).collect::<Vec<_>>(), [3, 4, 1]);
        assert_eq!(s[0].album, "G OST");
    }

    /// TITLES=file with "platform|title" lines: what is found on Deezer.
    #[test]
    #[ignore]
    fn live_titles() {
        let list = std::fs::read_to_string(std::env::var("TITLES").unwrap()).unwrap();
        for t in list.lines().filter(|t| !t.is_empty()) {
            let (platform, t) = t.split_once('|').unwrap();
            match look(&plain(t), platform) {
                Ok((f, s)) if !s.is_empty() => println!("+ {t} | {} {} | {} | {} | {}", f.album, f.track, s[0].album, s[0].title, s[0].artist),
                Ok(_) => println!("- {t}"),
                Err(e) => println!("! {t} {e}"),
            }
        }
    }
}
