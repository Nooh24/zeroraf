//! A game's own music, played while it is selected on the shelf.
//!
//! Found on Deezer's public API: the official soundtrack album of the game, as
//! 30-second clips. The clips are streamed, never saved (Deezer's terms), and
//! their addresses expire within minutes, so only the album or track number is
//! kept and fresh addresses are asked for each time. The user can choose
//! another track, a file of their own, or none:
//!
//! - `music\<id>.json`  the user's choice (no file = automatic)
//! - `music\<id>.<ext>` the user's own file
//! - `cache\songs.json` which album was found for a title (0 = none)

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
pub fn for_game(id: i64, title: &str) -> Result<GameSongs, String> {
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
        _ => Ok(GameSongs { mode: "auto".into(), songs: automatic(title)? }),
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

#[derive(Serialize, Deserialize, Clone, Copy)]
struct Found {
    album: u64,
    at: i64,
}
static CACHE: Mutex<()> = Mutex::new(());
fn cache_file() -> PathBuf {
    paths::data_dir().join("cache").join("songs.json")
}
fn known() -> HashMap<String, Found> {
    std::fs::read_to_string(cache_file()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}
fn remember(name: &str, album: u64) {
    let _one = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    let mut all = known();
    all.insert(name.into(), Found { album, at: now() });
    let _ = std::fs::create_dir_all(paths::data_dir().join("cache"));
    let _ = std::fs::write(cache_file(), serde_json::to_string(&all).unwrap());
}

fn automatic(title: &str) -> Result<Vec<Song>, String> {
    let name = plain(title);
    let was = known().get(&name).copied().filter(|f| f.album != 0 || now() - f.at < AGAIN);
    let album = match was {
        Some(f) => f.album,
        None => {
            let a = find_album(&name)?.map(|a| a.id).unwrap_or(0);
            remember(&name, a);
            a
        }
    };
    if album == 0 {
        return Ok(vec![]);
    }
    let Some(v) = ask(&format!("album/{album}"))? else {
        remember(&name, 0); // taken down
        return Ok(vec![]);
    };
    Ok(clips(&v, &name))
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

pub fn find_album(name: &str) -> Result<Option<Album>, String> {
    let v = ask(&format!("search/album?limit=50&q={}", art::encode(&format!("{name} soundtrack"))))?.unwrap_or_default();
    let all: Vec<Album> = v["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| Some(Album { id: a["id"].as_u64()?, title: text(a, "title"), artist: text(&a["artist"], "name"), tracks: a["nb_tracks"].as_u64().unwrap_or(0) }))
        .collect();
    Ok(pick(name, &all).cloned())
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

/// The game's own soundtrack among the results, or nothing: another game of
/// the series, the film of the same name and fan versions are not it.
pub fn pick<'a>(game: &str, all: &'a [Album]) -> Option<&'a Album> {
    const FILM: [&str; 6] = ["motion picture", "film", "movie", "television", "tv series", "musical"];
    const OTHER: [&str; 18] = [
        "karaoke", "tribute", "piano", "cover", "lofi", "lo-fi", "remix", "8-bit", "8 bit", "music box", "inspired", "metal version", "guitar", "relax", "ringtone", "synthwave",
        "fan made", "unofficial",
    ];
    /// Labels that publish their own games' music.
    const HOUSES: [&str; 12] = ["capcom", "konami", "sega", "square enix", "nintendo", "atlus", "bandai", "ea games", "ubisoft", "playstation", "xbox", "rockstar"];
    let has = |a: &Album, words: &[&str]| {
        let s = format!("{} {}", a.title, a.artist).to_lowercase();
        words.iter().any(|w| s.contains(w))
    };
    let same: Vec<&Album> = all.iter().filter(|a| album_game(&a.title).is_some_and(|n| art::same_game(&n, game))).collect();
    let film = same.iter().any(|a| has(a, &FILM));
    let mut good: Vec<&Album> = same
        .into_iter()
        // The game's own name may hold such a word ("Piano Tiles").
        .filter(|a| a.tracks >= 3 && !has(a, &FILM) && !OTHER.iter().any(|w| !game.to_lowercase().contains(w) && has(a, &[w])))
        .filter(|a| !film || a.title.to_lowercase().split(|c: char| !c.is_alphanumeric()).any(|w| w == "game"))
        .collect();
    good.sort_by_key(|a| !has(a, &HOUSES)); // stable: Deezer's order otherwise
    good.first().copied()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn al(title: &str, artist: &str, tracks: u64) -> Album {
        Album { id: 1, title: title.into(), artist: artist.into(), tracks }
    }
    fn hit(game: &str, all: &[Album]) -> Option<String> {
        pick(&plain(game), all).map(|a| a.artist.clone())
    }

    #[test]
    fn soundtrack_of_the_very_game() {
        assert!(hit("God of War II", &[al("God of War II (Original Video Game Soundtrack)", "Various Artists", 27)]).is_some());
        assert!(hit("Resident Evil 4AR", &[al("RESIDENT EVIL 4 Original Sound Track", "Capcom Sound Team", 80)]).is_some());
        assert!(hit("Silent Hill 3", &[al("SILENT HILL3 （Original Soundtrack）", "Akira Yamaoka", 26)]).is_some());
        assert!(hit("Silent Hill 2", &[al("SILENT HILL 2 ORIGINAL SOUNDTRACK -2024-", "Akira Yamaoka", 93)]).is_some());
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

    /// TITLES=file with a title per line: what is found on Deezer.
    #[test]
    #[ignore]
    fn live_titles() {
        let list = std::fs::read_to_string(std::env::var("TITLES").unwrap()).unwrap();
        for t in list.lines().filter(|t| !t.is_empty()) {
            match find_album(&plain(t)) {
                Ok(Some(a)) => println!("+ {t} | {} | {} | {}", a.title, a.artist, a.tracks),
                Ok(None) => println!("- {t}"),
                Err(e) => println!("! {t} {e}"),
            }
        }
    }
}
