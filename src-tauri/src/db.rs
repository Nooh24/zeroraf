//! SQLite storage (rusqlite). One connection guarded by a mutex in AppState.
//!
//! Scanner data and user data live in the same row. User edits set
//! `*_locked` flags so a later rescan never overwrites a rename, a changed
//! platform or custom launch settings.

use crate::models::*;
use rusqlite::{params, Connection, OptionalExtension, Row};
use std::collections::{HashMap, HashSet};

pub type DbResult<T> = Result<T, String>;

fn e(err: rusqlite::Error) -> String {
    format!("database: {err}")
}

pub fn open() -> DbResult<Connection> {
    open_at(&crate::paths::db_path())
}

/// Open (and migrate) the database at `path`.
pub fn open_at(path: &std::path::Path) -> DbResult<Connection> {
    let conn = Connection::open(path).map_err(e)?;
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS games (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            source          TEXT NOT NULL,
            source_id       TEXT NOT NULL,
            title           TEXT NOT NULL,
            platform        TEXT NOT NULL DEFAULT 'pc',
            launch_type     TEXT NOT NULL DEFAULT 'exe',
            launch_target   TEXT NOT NULL DEFAULT '',
            args            TEXT NOT NULL DEFAULT '',
            work_dir        TEXT NOT NULL DEFAULT '',
            run_as_admin    INTEGER NOT NULL DEFAULT 0,
            pre_script      TEXT NOT NULL DEFAULT '',
            post_script     TEXT NOT NULL DEFAULT '',
            install_dir     TEXT NOT NULL DEFAULT '',
            install_size    INTEGER NOT NULL DEFAULT 0,
            region          TEXT NOT NULL DEFAULT '',
            serial          TEXT NOT NULL DEFAULT '',
            tags            TEXT NOT NULL DEFAULT '[]',
            badges          TEXT NOT NULL DEFAULT '[]',
            favorite        INTEGER NOT NULL DEFAULT 0,
            hidden          INTEGER NOT NULL DEFAULT 0,
            installed       INTEGER NOT NULL DEFAULT 1,
            cover_full      TEXT,
            cover_thumb     TEXT,
            cover_source    TEXT NOT NULL DEFAULT 'none',
            cover_origin    TEXT NOT NULL DEFAULT '',
            background      TEXT,
            colors          TEXT NOT NULL DEFAULT '[]',
            emulator_id     INTEGER,
            core            TEXT NOT NULL DEFAULT '',
            rom_path        TEXT NOT NULL DEFAULT '',
            playtime        INTEGER NOT NULL DEFAULT 0,
            last_played     INTEGER NOT NULL DEFAULT 0,
            added_at        INTEGER NOT NULL DEFAULT 0,
            updated_at      INTEGER NOT NULL DEFAULT 0,
            merged_into     INTEGER,
            merge_auto      INTEGER NOT NULL DEFAULT 0,
            no_auto_merge   INTEGER NOT NULL DEFAULT 0,
            title_locked    INTEGER NOT NULL DEFAULT 0,
            platform_locked INTEGER NOT NULL DEFAULT 0,
            launch_locked   INTEGER NOT NULL DEFAULT 0,
            UNIQUE(source, source_id)
        );
        CREATE INDEX IF NOT EXISTS idx_games_merged ON games(merged_into);

        CREATE TABLE IF NOT EXISTS emulators (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            name          TEXT NOT NULL,
            preset        TEXT NOT NULL DEFAULT 'custom',
            exe_path      TEXT NOT NULL DEFAULT '',
            args_template TEXT NOT NULL DEFAULT '',
            rom_dirs      TEXT NOT NULL DEFAULT '[]',
            extensions    TEXT NOT NULL DEFAULT '[]',
            platform      TEXT NOT NULL DEFAULT 'retro',
            default_core  TEXT NOT NULL DEFAULT '',
            enabled       INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS settings (
            key   TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        "#,
    )
    .map_err(e)?;
    // Columns added after 0.1.0 (ALTER fails harmlessly when they exist).
    // bg_source: '' = none yet, 'online' = fetched, 'user' = chosen, 'cleared' = removed by the user.
    let _ = conn.execute("ALTER TABLE games ADD COLUMN bg_source TEXT NOT NULL DEFAULT ''", []);
    // Last time online art was looked up for this game (unix seconds).
    let _ = conn.execute("ALTER TABLE games ADD COLUMN art_tried INTEGER NOT NULL DEFAULT 0", []);
    // Backgrounds chosen in 0.1.0 count as the user's.
    let _ = conn.execute("UPDATE games SET bg_source='user' WHERE background IS NOT NULL AND bg_source=''", []);
    // 0.4.0: play status ('' | playing | completed | backlog | dropped) and 0-5 star rating.
    let _ = conn.execute("ALTER TABLE games ADD COLUMN status TEXT NOT NULL DEFAULT ''", []);
    let _ = conn.execute("ALTER TABLE games ADD COLUMN rating INTEGER NOT NULL DEFAULT 0", []);
    // 0.6.0: focus point of the background art (percent).
    let _ = conn.execute("ALTER TABLE games ADD COLUMN bg_x REAL NOT NULL DEFAULT 50", []);
    let _ = conn.execute("ALTER TABLE games ADD COLUMN bg_y REAL NOT NULL DEFAULT 30", []);
    // 0.8.0: hidden from kids profiles.
    let _ = conn.execute("ALTER TABLE games ADD COLUMN adult INTEGER NOT NULL DEFAULT 0", []);
    // 1.2.0: Windows HDR while the game runs ('' = as in the settings, 'on', 'off').
    let _ = conn.execute("ALTER TABLE games ADD COLUMN hdr TEXT NOT NULL DEFAULT ''", []);
    // 1.9.0: translated to Arabic ('' = as its name says, 'on', 'off').
    let _ = conn.execute("ALTER TABLE games ADD COLUMN arabic TEXT NOT NULL DEFAULT ''", []);
    // 1.5.0: the kind of box a game is shown in ('' = by its cover and console).
    if conn.execute("ALTER TABLE games ADD COLUMN box_case TEXT NOT NULL DEFAULT ''", []).is_ok() {
        box_of_older_covers(&conn);
    }
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS sessions (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            game_id    INTEGER NOT NULL,
            profile_id INTEGER NOT NULL DEFAULT 1,
            started    INTEGER NOT NULL,
            secs       INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_profile ON sessions(profile_id, started);

        CREATE TABLE IF NOT EXISTS profiles (
            id      INTEGER PRIMARY KEY AUTOINCREMENT,
            name    TEXT NOT NULL,
            color   TEXT NOT NULL DEFAULT '#5ab0ff',
            created INTEGER NOT NULL DEFAULT 0
        );
        -- Per-profile values of the profiles that are not active right now.
        -- The active profile's values live in the games table itself.
        CREATE TABLE IF NOT EXISTS profile_games (
            profile_id  INTEGER NOT NULL,
            game_id     INTEGER NOT NULL,
            playtime    INTEGER NOT NULL DEFAULT 0,
            last_played INTEGER NOT NULL DEFAULT 0,
            favorite    INTEGER NOT NULL DEFAULT 0,
            status      TEXT NOT NULL DEFAULT '',
            rating      INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (profile_id, game_id)
        );
        "#,
    )
    .map_err(e)?;
    // 0.5.0: better online art (LaunchBox, loose name matching). Look again for
    // every game once, and replace low-resolution console snaps used as backgrounds.
    let art_rev: i64 = conn
        .query_row("SELECT value FROM settings WHERE key='art_rev'", [], |r| r.get::<_, String>(0))
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    if art_rev < 2 {
        let _ = conn.execute("UPDATE games SET art_tried=0", []);
        let _ = conn.execute("UPDATE games SET bg_source='' WHERE bg_source='online' AND platform<>'pc'", []);
        let _ = conn.execute("INSERT INTO settings (key, value) VALUES ('art_rev', '2') ON CONFLICT(key) DO UPDATE SET value='2'", []);
    }
    // 1.1.0: automatic filling never touches a box the user made. Backs from
    // before this was recorded count as the user's, unless they came with an
    // automatic full cover.
    if art_rev < 4 {
        keep_old_backs(&conn);
        let _ = conn.execute("INSERT INTO settings (key, value) VALUES ('art_rev', '4') ON CONFLICT(key) DO UPDATE SET value='4'", []);
    }
    logo_background(&conn);
    // 0.8.0: profile PIN and kids profiles.
    let _ = conn.execute("ALTER TABLE profiles ADD COLUMN pin TEXT NOT NULL DEFAULT ''", []);
    let _ = conn.execute("ALTER TABLE profiles ADD COLUMN kids INTEGER NOT NULL DEFAULT 0", []);
    let have: i64 = conn.query_row("SELECT COUNT(*) FROM profiles", [], |r| r.get(0)).map_err(e)?;
    if have == 0 {
        conn.execute("INSERT INTO profiles (id, name, color, created) VALUES (1, 'اللاعب 1', '#5ab0ff', ?1)", [now()]).map_err(e)?;
    }
    Ok(conn)
}

fn keep_old_backs(conn: &Connection) {
    let ids: Vec<i64> = conn
        .prepare("SELECT id FROM games WHERE NOT (cover_source='online' AND cover_origin LIKE 'wrap%')")
        .and_then(|mut st| st.query_map([], |r| r.get(0)).map(|r| r.filter_map(Result::ok).collect()))
        .unwrap_or_default();
    for id in ids {
        if crate::paths::back_cover(id).is_some() {
            crate::paths::set_own_box(id);
        }
    }
}

// ---------------------------------------------------------------------------
// Games

/// Full covers picked before 1.5.0 did not say whose box they are: for PC
/// games the coloured strip at the top tells (once, when the column is added).
fn box_of_older_covers(conn: &Connection) {
    let rows: Vec<(i64, String)> = conn
        .prepare("SELECT id, cover_thumb FROM games WHERE platform='pc' AND cover_origin='wrap' AND cover_thumb IS NOT NULL")
        .and_then(|mut q| q.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect())
        .unwrap_or_default();
    for (id, thumb) in rows {
        if let Some(console) = image::open(thumb).ok().and_then(|i| crate::wraps::strip_console(&i.to_rgb8())) {
            let _ = conn.execute("UPDATE games SET box_case=?2 WHERE id=?1", params![id, console]);
        }
    }
}

const GAME_COLS: &str = "id, source, source_id, title, platform, launch_type, launch_target, args, work_dir, \
    run_as_admin, pre_script, post_script, install_dir, install_size, region, serial, tags, badges, favorite, \
    hidden, installed, cover_full, cover_thumb, cover_source, background, colors, emulator_id, core, rom_path, \
    playtime, last_played, added_at, updated_at, merged_into, status, rating, bg_x, bg_y, adult, cover_origin, hdr, box_case, arabic";
/// Number of columns in GAME_COLS (queries that select more read after them).
fn game_col_count() -> usize {
    GAME_COLS.split(',').count()
}

fn json_vec(s: String) -> Vec<String> {
    serde_json::from_str(&s).unwrap_or_default()
}
fn to_json(v: &[String]) -> String {
    serde_json::to_string(v).unwrap_or_else(|_| "[]".into())
}

fn row_to_game(r: &Row) -> rusqlite::Result<Game> {
    Ok(Game {
        id: r.get(0)?,
        source: r.get(1)?,
        source_id: r.get(2)?,
        title: r.get(3)?,
        platform: r.get(4)?,
        launch_type: r.get(5)?,
        launch_target: r.get(6)?,
        args: r.get(7)?,
        work_dir: r.get(8)?,
        run_as_admin: r.get::<_, i64>(9)? != 0,
        pre_script: r.get(10)?,
        post_script: r.get(11)?,
        install_dir: r.get(12)?,
        install_size: r.get(13)?,
        region: r.get(14)?,
        serial: r.get(15)?,
        tags: json_vec(r.get(16)?),
        badges: json_vec(r.get(17)?),
        favorite: r.get::<_, i64>(18)? != 0,
        hidden: r.get::<_, i64>(19)? != 0,
        installed: r.get::<_, i64>(20)? != 0,
        cover_full: r.get(21)?,
        cover_thumb: r.get(22)?,
        cover_source: r.get(23)?,
        background: r.get(24)?,
        cover_back: crate::paths::back_cover(r.get(0)?),
        cover_spine: crate::paths::spine_cover(r.get(0)?),
        colors: json_vec(r.get(25)?),
        emulator_id: r.get(26)?,
        core: r.get(27)?,
        rom_path: r.get(28)?,
        playtime: r.get(29)?,
        last_played: r.get(30)?,
        added_at: r.get(31)?,
        updated_at: r.get(32)?,
        merged_into: r.get(33)?,
        status: r.get(34)?,
        rating: r.get(35)?,
        bg_x: r.get(36)?,
        bg_y: r.get(37)?,
        adult: r.get::<_, i64>(38)? != 0,
        hdr: r.get(40)?,
        arabic: r.get(42)?,
        box_case: r.get(41)?,
        box_from: crate::wraps::box_console(&r.get::<_, String>(39)?),
        disc_art: crate::paths::disc_art(r.get(0)?),
        box_scan: crate::covers::is_box_scan(&r.get::<_, String>(39)?),
    })
}

pub fn list_games(conn: &Connection) -> DbResult<Vec<Game>> {
    let mut st = conn.prepare(&format!("SELECT {GAME_COLS} FROM games")).map_err(e)?;
    let rows = st.query_map([], row_to_game).map_err(e)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(e)
}

pub fn get_game(conn: &Connection, id: i64) -> DbResult<Game> {
    conn.query_row(&format!("SELECT {GAME_COLS} FROM games WHERE id = ?1"), [id], row_to_game)
        .map_err(e)
}

/// Save fields the user can edit on the game settings screen.
pub fn update_game_user(conn: &Connection, g: &Game) -> DbResult<Game> {
    let old = get_game(conn, g.id)?;
    let title_locked = g.title != old.title;
    let platform_locked = g.platform != old.platform;
    let launch_locked = g.launch_target != old.launch_target
        || g.args != old.args
        || g.work_dir != old.work_dir
        || g.rom_path != old.rom_path;
    conn.execute(
        "UPDATE games SET title=?2, platform=?3, launch_target=?4, args=?5, work_dir=?6, run_as_admin=?7,
            pre_script=?8, post_script=?9, tags=?10, favorite=?11, hidden=?12, emulator_id=?13, core=?14,
            rom_path=?15, playtime=?16, updated_at=?17, status=?21, rating=?22, bg_x=?23, bg_y=?24, adult=?25, hdr=?26, box_case=?27, arabic=?28,
            title_locked = title_locked OR ?18, platform_locked = platform_locked OR ?19,
            launch_locked = launch_locked OR ?20
         WHERE id=?1",
        params![
            g.id, g.title.trim(), g.platform, g.launch_target, g.args, g.work_dir, g.run_as_admin as i64,
            g.pre_script, g.post_script, to_json(&g.tags), g.favorite as i64, g.hidden as i64,
            g.emulator_id, g.core, g.rom_path, g.playtime.max(0), now(),
            title_locked, platform_locked, launch_locked, g.status, g.rating.clamp(0, 5),
            g.bg_x.clamp(0.0, 100.0), g.bg_y.clamp(0.0, 100.0), g.adult as i64, g.hdr, g.box_case, g.arabic
        ],
    )
    .map_err(e)?;
    get_game(conn, g.id)
}

pub fn insert_manual(conn: &Connection, m: &ManualGameInput, source: &str) -> DbResult<i64> {
    let t = now();
    let work_dir = if m.work_dir.is_empty() && m.launch_type == "exe" {
        std::path::Path::new(&m.launch_target)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default()
    } else {
        m.work_dir.clone()
    };
    let install_dir = if m.launch_type == "exe" { work_dir.clone() } else { String::new() };
    conn.execute(
        "INSERT INTO games (source, source_id, title, platform, launch_type, launch_target, args, work_dir,
            install_dir, added_at, updated_at, title_locked)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10, 1)",
        params![
            source,
            format!("{}:{}", t, m.launch_target),
            m.title.trim(),
            m.platform,
            m.launch_type,
            m.launch_target,
            m.args,
            work_dir,
            install_dir,
            t
        ],
    )
    .map_err(e)?;
    Ok(conn.last_insert_rowid())
}

pub fn delete_game(conn: &Connection, id: i64) -> DbResult<()> {
    // A game removed from a scanned games folder must not come back on the
    // next automatic folder scan.
    if let Ok((source, sid)) = conn.query_row("SELECT source, source_id FROM games WHERE id = ?1", [id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    }) {
        if source == "indie" {
            let mut ignored = indie_ignored(conn);
            ignored.insert(sid);
            set_indie_ignored(conn, &ignored)?;
        }
    }
    conn.execute("UPDATE games SET merged_into = NULL WHERE merged_into = ?1", [id]).map_err(e)?;
    conn.execute("DELETE FROM games WHERE id = ?1", [id]).map_err(e)?;
    Ok(())
}

/// Insert or refresh a scanned game. Returns (id, newly_inserted).
pub fn upsert_scanned(conn: &Connection, s: &ScannedGame) -> DbResult<(i64, bool)> {
    let existing: Option<(i64, i64, i64, i64)> = conn
        .query_row(
            "SELECT id, title_locked, platform_locked, launch_locked FROM games WHERE source=?1 AND source_id=?2",
            params![s.source, s.source_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(e)?;
    let t = now();
    let badges = to_json(&s.badges);
    match existing {
        Some((id, title_locked, platform_locked, launch_locked)) => {
            conn.execute(
                "UPDATE games SET
                    title = CASE WHEN ?2 THEN title ELSE ?3 END,
                    platform = CASE WHEN ?4 THEN platform ELSE ?5 END,
                    launch_type = CASE WHEN ?6 THEN launch_type ELSE ?7 END,
                    launch_target = CASE WHEN ?6 THEN launch_target ELSE ?8 END,
                    work_dir = CASE WHEN ?6 THEN work_dir ELSE ?9 END,
                    rom_path = CASE WHEN ?6 THEN rom_path ELSE ?10 END,
                    install_dir = ?11,
                    install_size = CASE WHEN ?12 > 0 THEN ?12 ELSE install_size END,
                    region = ?13, serial = ?14, badges = ?15,
                    emulator_id = COALESCE(emulator_id, ?16),
                    installed = 1
                 WHERE id = ?1",
                params![
                    id, title_locked != 0, s.title, platform_locked != 0, s.platform, launch_locked != 0,
                    s.launch_type, s.launch_target, s.work_dir, s.rom_path, s.install_dir, s.install_size,
                    s.region, s.serial, badges, s.emulator_id
                ],
            )
            .map_err(e)?;
            if !s.args.is_empty() {
                conn.execute("UPDATE games SET args=?2 WHERE id=?1 AND args='' AND launch_locked=0", params![id, s.args])
                    .map_err(e)?;
            }
            Ok((id, false))
        }
        None => {
            conn.execute(
                "INSERT INTO games (source, source_id, title, platform, launch_type, launch_target, args, work_dir,
                    install_dir, install_size, region, serial, badges, emulator_id, rom_path, added_at, updated_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?16)",
                params![
                    s.source, s.source_id, s.title, s.platform, s.launch_type, s.launch_target, s.args, s.work_dir,
                    s.install_dir, s.install_size, s.region, s.serial, badges, s.emulator_id, s.rom_path, t
                ],
            )
            .map_err(e)?;
            Ok((conn.last_insert_rowid(), true))
        }
    }
}

/// After a scanner finished, flag games of that source it no longer reports.
pub fn mark_missing(conn: &Connection, source: &str, seen: &HashSet<String>) -> DbResult<usize> {
    let mut st = conn.prepare("SELECT id, source_id FROM games WHERE source = ?1 AND installed = 1").map_err(e)?;
    let rows: Vec<(i64, String)> = st
        .query_map([source], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(e)?
        .filter_map(Result::ok)
        .collect();
    let mut n = 0;
    for (id, sid) in rows {
        if !seen.contains(&sid) {
            conn.execute("UPDATE games SET installed = 0 WHERE id = ?1", [id]).map_err(e)?;
            n += 1;
        }
    }
    Ok(n)
}

pub fn set_cover(
    conn: &Connection,
    id: i64,
    full: Option<&str>,
    thumb: Option<&str>,
    source: &str,
    origin: &str,
    colors: &[String],
) -> DbResult<()> {
    conn.execute(
        "UPDATE games SET cover_full=?2, cover_thumb=?3, cover_source=?4, cover_origin=?5, colors=?6, updated_at=?7 WHERE id=?1",
        params![id, full, thumb, source, origin, to_json(colors), now()],
    )
    .map_err(e)?;
    Ok(())
}

pub fn cover_state(conn: &Connection, id: i64) -> DbResult<(String, String)> {
    conn.query_row("SELECT cover_source, cover_origin FROM games WHERE id=?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(e)
}

pub fn set_colors_if_empty(conn: &Connection, id: i64, colors: &[String]) -> DbResult<()> {
    conn.execute(
        "UPDATE games SET colors=?2 WHERE id=?1 AND (colors='[]' OR cover_source='none')",
        params![id, to_json(colors)],
    )
    .map_err(e)?;
    Ok(())
}

/// A cover is only a picture again, of no console's box.
pub fn forget_origin(conn: &Connection, id: i64) -> DbResult<()> {
    conn.execute("UPDATE games SET cover_origin='' WHERE id=?1", [id]).map_err(e)?;
    Ok(())
}

/// The game's box goes by its cover and platform again.
pub fn auto_box(conn: &Connection, id: i64) -> DbResult<()> {
    conn.execute("UPDATE games SET box_case='' WHERE id=?1", [id]).map_err(e)?;
    Ok(())
}

/// Bump updated_at so the UI reloads the game's images.
pub fn touch(conn: &Connection, id: i64) -> DbResult<()> {
    conn.execute("UPDATE games SET updated_at=?2 WHERE id=?1", params![id, now()]).map_err(e)?;
    Ok(())
}

pub fn set_background(conn: &Connection, id: i64, path: Option<&str>, source: &str) -> DbResult<()> {
    conn.execute(
        "UPDATE games SET background=?2, bg_source=?3, updated_at=?4 WHERE id=?1",
        params![id, path, source, now()],
    )
    .map_err(e)?;
    Ok(())
}

/// Games that still need online art: (game, needs cover, needs background).
/// Only visible installed games not tried since `tried_before`.
pub fn art_queue(conn: &Connection, tried_before: i64) -> DbResult<Vec<(Game, bool, bool)>> {
    let mut st = conn
        .prepare(&format!(
            "SELECT {GAME_COLS}, bg_source FROM games
             WHERE installed=1 AND merged_into IS NULL AND art_tried < ?1
               AND (cover_source='none' OR bg_source='')
             ORDER BY last_played DESC, title"
        ))
        .map_err(e)?;
    let rows = st
        .query_map([tried_before], |r| {
            let g = row_to_game(r)?;
            let bg: String = r.get(game_col_count())?;
            Ok((g.cover_source == "none", bg.is_empty(), g))
        })
        .map_err(e)?
        .filter_map(Result::ok)
        .map(|(c, b, g)| (g, c, b))
        .collect();
    Ok(rows)
}

pub fn set_art_tried(conn: &Connection, id: i64) -> DbResult<()> {
    conn.execute("UPDATE games SET art_tried=?2 WHERE id=?1", params![id, now()]).map_err(e)?;
    Ok(())
}

/// Console and serial of a scanned game already in the library.
pub fn disc_state(conn: &Connection, source: &str, source_id: &str) -> Option<(String, String)> {
    conn.query_row("SELECT platform, serial FROM games WHERE source=?1 AND source_id=?2", params![source, source_id], |r| Ok((r.get(0)?, r.get(1)?))).ok()
}

/// Look online again for one game.
pub fn look_again(conn: &Connection, id: i64) -> DbResult<()> {
    conn.execute("UPDATE games SET art_tried=0 WHERE id=?1", [id]).map_err(e)?;
    Ok(())
}

/// Look online again for every game (e.g. after the user turned auto art on).
pub fn reset_art_tried(conn: &Connection) -> DbResult<()> {
    conn.execute("UPDATE games SET art_tried=0", []).map_err(e)?;
    Ok(())
}

pub fn set_install_size(conn: &Connection, id: i64, size: i64) -> DbResult<()> {
    conn.execute("UPDATE games SET install_size=?2 WHERE id=?1", params![id, size]).map_err(e)?;
    Ok(())
}

pub fn record_session(conn: &Connection, id: i64, started: i64, secs: i64) -> DbResult<()> {
    if secs > 0 {
        conn.execute(
            "INSERT INTO sessions (game_id, profile_id, started, secs) VALUES (?1, ?2, ?3, ?4)",
            params![id, active_profile(conn), started, secs],
        )
        .map_err(e)?;
    }
    conn.execute(
        "UPDATE games SET playtime = playtime + ?2, last_played = ?3 WHERE id = ?1",
        params![id, secs.max(0), started],
    )
    .map_err(e)?;
    Ok(())
}

pub fn set_last_played(conn: &Connection, id: i64, t: i64) -> DbResult<()> {
    conn.execute("UPDATE games SET last_played = ?2 WHERE id = ?1", params![id, t]).map_err(e)?;
    Ok(())
}

/// Hide `source` behind `target` (user merge). Play time moves to the target.
pub fn merge(conn: &Connection, source: i64, target: i64, auto: bool) -> DbResult<()> {
    if source == target {
        return Err("cannot merge a game into itself".into());
    }
    // Anything merged into `source` follows it to `target`.
    conn.execute("UPDATE games SET merged_into=?2 WHERE merged_into=?1", params![source, target]).map_err(e)?;
    conn.execute(
        "UPDATE games SET merged_into=?2, merge_auto=?3 WHERE id=?1",
        params![source, target, auto as i64],
    )
    .map_err(e)?;
    if !auto {
        conn.execute(
            "UPDATE games SET playtime = playtime + (SELECT playtime FROM games WHERE id=?1),
                last_played = MAX(last_played, (SELECT last_played FROM games WHERE id=?1)),
                favorite = favorite OR (SELECT favorite FROM games WHERE id=?1)
             WHERE id=?2",
            params![source, target],
        )
        .map_err(e)?;
        conn.execute("UPDATE games SET playtime=0 WHERE id=?1", [source]).map_err(e)?;
    }
    Ok(())
}

pub fn unmerge(conn: &Connection, id: i64) -> DbResult<()> {
    conn.execute("UPDATE games SET merged_into=NULL, merge_auto=0, no_auto_merge=1 WHERE id=?1", [id])
        .map_err(e)?;
    Ok(())
}

/// Rows for duplicate detection: (id, source, title, merged_into, merge_auto, no_auto_merge, installed)
pub fn dedupe_rows(conn: &Connection) -> DbResult<Vec<(i64, String, String, Option<i64>, bool, bool, bool)>> {
    let mut st = conn
        .prepare("SELECT id, source, title, merged_into, merge_auto, no_auto_merge, installed FROM games")
        .map_err(e)?;
    let rows = st
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get::<_, i64>(4)? != 0,
                r.get::<_, i64>(5)? != 0,
                r.get::<_, i64>(6)? != 0,
            ))
        })
        .map_err(e)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(e)
}

pub fn clear_auto_merge(conn: &Connection, id: i64) -> DbResult<()> {
    conn.execute("UPDATE games SET merged_into=NULL, merge_auto=0 WHERE id=?1 AND merge_auto=1", [id])
        .map_err(e)?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Settings (one JSON document)

/// Steam's own play time for Steam games (active profile). Only raises:
/// time already counted in ZERORAF is kept when it is larger.
/// Returns how many games changed.
pub fn import_steam_playtime(conn: &Connection, times: &HashMap<String, (i64, i64)>) -> DbResult<usize> {
    let mut n = 0;
    for (appid, (mins, last)) in times {
        n += conn
            .execute(
                "UPDATE games SET playtime = MAX(playtime, ?2), last_played = MAX(last_played, ?3)
                 WHERE source = 'steam' AND source_id = ?1 AND merged_into IS NULL AND (playtime < ?2 OR last_played < ?3)",
                params![appid, mins * 60, last],
            )
            .map_err(e)?;
    }
    Ok(n)
}

/// 1.2.0: the platform screen shows the logo scene. Moves the old default (the
/// last game's picture) over once; a picture or a plain colour the user chose stays.
pub fn logo_background(conn: &Connection) {
    let done = conn.query_row("SELECT 1 FROM settings WHERE key='home_rev'", [], |_| Ok(())).is_ok();
    if done {
        return;
    }
    let mut s = get_settings(conn);
    if s.home_bg == "game" {
        s.home_bg = "logo".into();
        let _ = save_settings(conn, &s);
    }
    let _ = conn.execute("INSERT INTO settings (key, value) VALUES ('home_rev', '1')", []);
}

/// A small value kept beside the settings (what the settings page must not
/// write back from an old copy).
pub fn get_value(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row("SELECT value FROM settings WHERE key=?1", [key], |r| r.get(0)).ok()
}

pub fn set_value(conn: &Connection, key: &str, value: &str) -> DbResult<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        [key, value],
    )
    .map_err(e)?;
    Ok(())
}

pub fn get_settings(conn: &Connection) -> Settings {
    conn.query_row("SELECT value FROM settings WHERE key='app'", [], |r| r.get::<_, String>(0))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

/// Exes (lower-case paths) of folder games the user deleted from the library.
pub fn indie_ignored(conn: &Connection) -> HashSet<String> {
    conn.query_row("SELECT value FROM settings WHERE key='indie_ignored'", [], |r| r.get::<_, String>(0))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn set_indie_ignored(conn: &Connection, set: &HashSet<String>) -> DbResult<()> {
    let json = serde_json::to_string(set).map_err(|x| x.to_string())?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('indie_ignored', ?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        [json],
    )
    .map_err(e)?;
    Ok(())
}

pub fn save_settings(conn: &Connection, s: &Settings) -> DbResult<()> {
    let json = serde_json::to_string(s).map_err(|x| x.to_string())?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES ('app', ?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        [json],
    )
    .map_err(e)?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Emulator profiles

fn row_to_emu(r: &Row) -> rusqlite::Result<EmulatorProfile> {
    Ok(EmulatorProfile {
        id: r.get(0)?,
        name: r.get(1)?,
        preset: r.get(2)?,
        exe_path: r.get(3)?,
        args_template: r.get(4)?,
        rom_dirs: json_vec(r.get(5)?),
        extensions: json_vec(r.get(6)?),
        platform: r.get(7)?,
        default_core: r.get(8)?,
        enabled: r.get::<_, i64>(9)? != 0,
    })
}

const EMU_COLS: &str = "id, name, preset, exe_path, args_template, rom_dirs, extensions, platform, default_core, enabled";

pub fn list_emulators(conn: &Connection) -> DbResult<Vec<EmulatorProfile>> {
    let mut st = conn.prepare(&format!("SELECT {EMU_COLS} FROM emulators ORDER BY name")).map_err(e)?;
    let rows = st.query_map([], row_to_emu).map_err(e)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(e)
}

pub fn get_emulator(conn: &Connection, id: i64) -> DbResult<EmulatorProfile> {
    conn.query_row(&format!("SELECT {EMU_COLS} FROM emulators WHERE id=?1"), [id], row_to_emu)
        .map_err(e)
}

pub fn save_emulator(conn: &Connection, p: &EmulatorProfile) -> DbResult<i64> {
    if p.id > 0 {
        conn.execute(
            "UPDATE emulators SET name=?2, preset=?3, exe_path=?4, args_template=?5, rom_dirs=?6, extensions=?7,
                platform=?8, default_core=?9, enabled=?10 WHERE id=?1",
            params![
                p.id, p.name, p.preset, p.exe_path, p.args_template, to_json(&p.rom_dirs), to_json(&p.extensions),
                p.platform, p.default_core, p.enabled as i64
            ],
        )
        .map_err(e)?;
        Ok(p.id)
    } else {
        conn.execute(
            "INSERT INTO emulators (name, preset, exe_path, args_template, rom_dirs, extensions, platform, default_core, enabled)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
            params![
                p.name, p.preset, p.exe_path, p.args_template, to_json(&p.rom_dirs), to_json(&p.extensions),
                p.platform, p.default_core, p.enabled as i64
            ],
        )
        .map_err(e)?;
        Ok(conn.last_insert_rowid())
    }
}

pub fn delete_emulator(conn: &Connection, id: i64) -> DbResult<()> {
    conn.execute("UPDATE games SET installed=0 WHERE source=?1", [format!("emu:{id}")]).map_err(e)?;
    conn.execute("DELETE FROM emulators WHERE id=?1", [id]).map_err(e)?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Profiles: everyone at home gets their own play time, favourites, status and
// ratings. The active profile's values are kept in `games`; switching swaps
// them with the stored copy in `profile_games`.

pub fn active_profile(conn: &Connection) -> i64 {
    conn.query_row("SELECT value FROM settings WHERE key='active_profile'", [], |r| r.get::<_, String>(0))
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(1)
}

pub fn list_profiles(conn: &Connection) -> DbResult<Vec<Profile>> {
    let mut st = conn.prepare("SELECT id, name, color, pin <> '', kids FROM profiles ORDER BY id").map_err(e)?;
    let rows = st
        .query_map([], |r| {
            let id: i64 = r.get(0)?;
            let (avatar, avatar_v) = crate::paths::avatar(id);
            Ok(Profile {
                id,
                name: r.get(1)?,
                color: r.get(2)?,
                avatar,
                avatar_v,
                has_pin: r.get(3)?,
                kids: r.get::<_, i64>(4)? != 0,
                pin: None,
            })
        })
        .map_err(e)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(e)
}

pub fn save_profile(conn: &Connection, p: &Profile) -> DbResult<Profile> {
    let name = p.name.trim();
    if name.is_empty() {
        return Err("اكتب اسماً للملف الشخصي".into());
    }
    if let Some(pin) = &p.pin {
        if !pin.is_empty() && !(4..=8).contains(&pin.len()) || !pin.chars().all(|c| c.is_ascii_digit()) {
            return Err("رمز PIN من 4 إلى 8 أرقام".into());
        }
    }
    let id = if p.id > 0 {
        conn.execute("UPDATE profiles SET name=?2, color=?3, kids=?4 WHERE id=?1", params![p.id, name, p.color, p.kids as i64])
            .map_err(e)?;
        p.id
    } else {
        conn.execute(
            "INSERT INTO profiles (name, color, created, kids) VALUES (?1, ?2, ?3, ?4)",
            params![name, p.color, now(), p.kids as i64],
        )
        .map_err(e)?;
        conn.last_insert_rowid()
    };
    // None keeps the PIN; "" removes it.
    if let Some(pin) = &p.pin {
        conn.execute("UPDATE profiles SET pin=?2 WHERE id=?1", params![id, pin_hash(id, pin)]).map_err(e)?;
    }
    Ok(list_profiles(conn)?.into_iter().find(|x| x.id == id).ok_or("profile not found")?)
}

pub fn delete_profile(conn: &Connection, id: i64) -> DbResult<()> {
    if id == active_profile(conn) {
        return Err("لا يمكن حذف الملف الشخصي المستخدم الآن".into());
    }
    let n: i64 = conn.query_row("SELECT COUNT(*) FROM profiles", [], |r| r.get(0)).map_err(e)?;
    if n <= 1 {
        return Err("يجب أن يبقى ملف شخصي واحد على الأقل".into());
    }
    conn.execute("DELETE FROM profile_games WHERE profile_id=?1", [id]).map_err(e)?;
    conn.execute("DELETE FROM sessions WHERE profile_id=?1", [id]).map_err(e)?;
    conn.execute("DELETE FROM profiles WHERE id=?1", [id]).map_err(e)?;
    let _ = std::fs::remove_file(crate::paths::avatars_dir().join(format!("{id}.jpg")));
    let _ = std::fs::remove_file(crate::paths::avatars_dir().join(format!("{id}_src.jpg")));
    Ok(())
}

/// PINs are kept hashed (salted with the profile id), never sent to the UI.
fn pin_hash(id: i64, pin: &str) -> String {
    if pin.is_empty() {
        return String::new();
    }
    // FNV-1a, 64-bit, iterated: enough to keep a PIN from being read off the
    // database at a glance; this is a lock for children, not encryption.
    let mut h: u64 = 0xcbf29ce484222325;
    for round in 0..2000u32 {
        for b in format!("zeroraf:{id}:{round}:{pin}").bytes() {
            h ^= b as u64;
            h = h.wrapping_mul(0x100000001b3);
        }
    }
    format!("{h:016x}")
}

/// Is `pin` right for profile `id`? A profile without a PIN accepts anything.
pub fn check_pin(conn: &Connection, id: i64, pin: &str) -> bool {
    let stored: String = conn.query_row("SELECT pin FROM profiles WHERE id=?1", [id], |r| r.get(0)).unwrap_or_default();
    stored.is_empty() || stored == pin_hash(id, pin)
}

/// The PIN of any grown-up profile (not a kids one) that has a PIN.
pub fn check_parent_pin(conn: &Connection, pin: &str) -> bool {
    let Ok(mut st) = conn.prepare("SELECT id FROM profiles WHERE kids=0 AND pin<>''") else { return false };
    let ids: Vec<i64> = st.query_map([], |r| r.get(0)).map(|rows| rows.flatten().collect()).unwrap_or_default();
    ids.into_iter().any(|id| check_pin(conn, id, pin))
}

/// Does any grown-up profile have a PIN?
pub fn parent_pin_set(conn: &Connection) -> bool {
    conn.query_row("SELECT EXISTS(SELECT 1 FROM profiles WHERE kids=0 AND pin<>'')", [], |r| r.get(0)).unwrap_or(false)
}

/// Is a kids profile active while some grown-up profile has a PIN? Then
/// profile changes need a grown-up's PIN.
pub fn kids_locked(conn: &Connection) -> bool {
    let active = active_profile(conn);
    let kids: bool = conn.query_row("SELECT kids FROM profiles WHERE id=?1", [active], |r| r.get::<_, i64>(0)).map(|k| k != 0).unwrap_or(false);
    // The kids lock counts too: a new profile with its own PIN would open it.
    (kids || get_settings(conn).child_lock) && parent_pin_set(conn)
}

/// May `pin` add (target 0), change or delete profile `target`? Under the
/// kids lock only a grown-up's PIN; otherwise the profile's own PIN (none
/// needed if it has none) or a grown-up's.
pub fn profile_access(conn: &Connection, target: i64, pin: &str) -> bool {
    if kids_locked(conn) {
        return check_parent_pin(conn, pin);
    }
    target <= 0 || check_pin(conn, target, pin) || check_parent_pin(conn, pin)
}

pub fn switch_profile(conn: &mut Connection, to: i64) -> DbResult<()> {
    let from = active_profile(conn);
    if from == to {
        return Ok(());
    }
    let exists: i64 = conn.query_row("SELECT COUNT(*) FROM profiles WHERE id=?1", [to], |r| r.get(0)).map_err(e)?;
    if exists == 0 {
        return Err("الملف الشخصي غير موجود".into());
    }
    let tx = conn.transaction().map_err(e)?;
    tx.execute("DELETE FROM profile_games WHERE profile_id=?1", [from]).map_err(e)?;
    tx.execute(
        "INSERT INTO profile_games (profile_id, game_id, playtime, last_played, favorite, status, rating)
         SELECT ?1, id, playtime, last_played, favorite, status, rating FROM games
         WHERE playtime > 0 OR last_played > 0 OR favorite = 1 OR status <> '' OR rating > 0",
        [from],
    )
    .map_err(e)?;
    tx.execute(
        "UPDATE games SET
            playtime    = COALESCE((SELECT p.playtime    FROM profile_games p WHERE p.profile_id=?1 AND p.game_id=games.id), 0),
            last_played = COALESCE((SELECT p.last_played FROM profile_games p WHERE p.profile_id=?1 AND p.game_id=games.id), 0),
            favorite    = COALESCE((SELECT p.favorite    FROM profile_games p WHERE p.profile_id=?1 AND p.game_id=games.id), 0),
            status      = COALESCE((SELECT p.status      FROM profile_games p WHERE p.profile_id=?1 AND p.game_id=games.id), ''),
            rating      = COALESCE((SELECT p.rating      FROM profile_games p WHERE p.profile_id=?1 AND p.game_id=games.id), 0),
            updated_at  = ?2",
        params![to, now()],
    )
    .map_err(e)?;
    tx.execute("DELETE FROM profile_games WHERE profile_id=?1", [to]).map_err(e)?;
    tx.execute(
        "INSERT INTO settings (key, value) VALUES ('active_profile', ?1)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        [to.to_string()],
    )
    .map_err(e)?;
    tx.commit().map_err(e)
}

// ---------------------------------------------------------------------------
// Play statistics of the active profile.

pub fn stats(conn: &Connection, today_start: i64) -> DbResult<Stats> {
    let pid = active_profile(conn);
    let sum = |since: i64| -> i64 {
        conn.query_row(
            "SELECT COALESCE(SUM(secs),0) FROM sessions WHERE profile_id=?1 AND started >= ?2",
            params![pid, since],
            |r| r.get(0),
        )
        .unwrap_or(0)
    };
    let total: i64 = conn
        .query_row("SELECT COALESCE(SUM(playtime),0) FROM games WHERE merged_into IS NULL", [], |r| r.get(0))
        .map_err(e)?;
    let played: i64 = conn
        .query_row("SELECT COUNT(*) FROM games WHERE merged_into IS NULL AND playtime > 0", [], |r| r.get(0))
        .map_err(e)?;
    let sessions: i64 = conn
        .query_row("SELECT COUNT(*) FROM sessions WHERE profile_id=?1", [pid], |r| r.get(0))
        .map_err(e)?;
    let day = 86400;
    let mut days = Vec::with_capacity(14);
    for i in (0..14).rev() {
        let start = today_start - i * day;
        let secs: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(secs),0) FROM sessions WHERE profile_id=?1 AND started >= ?2 AND started < ?3",
                params![pid, start, start + day],
                |r| r.get(0),
            )
            .map_err(e)?;
        days.push(DayStat { start, secs });
    }
    let mut st = conn
        .prepare("SELECT id, title, platform, playtime FROM games WHERE merged_into IS NULL AND playtime > 0 ORDER BY playtime DESC LIMIT 8")
        .map_err(e)?;
    let top_games = st
        .query_map([], |r| Ok(GameStat { id: r.get(0)?, title: r.get(1)?, platform: r.get(2)?, secs: r.get(3)? }))
        .map_err(e)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(e)?;
    let mut st = conn
        .prepare("SELECT platform, SUM(playtime) s FROM games WHERE merged_into IS NULL AND playtime > 0 GROUP BY platform ORDER BY s DESC LIMIT 6")
        .map_err(e)?;
    let top_platforms = st
        .query_map([], |r| Ok(PlatformStat { platform: r.get(0)?, secs: r.get(1)? }))
        .map_err(e)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(e)?;
    Ok(Stats {
        total_secs: total,
        week_secs: sum(today_start - 6 * day),
        month_secs: sum(today_start - 29 * day),
        games_played: played,
        sessions,
        days,
        top_games,
        top_platforms,
    })
}