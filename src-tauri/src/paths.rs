//! Data locations: everything lives under %APPDATA%\GameShelf.
//!
//! ```text
//! %APPDATA%\GameShelf\
//!   gameshelf.db          SQLite library
//!   covers\               user-named covers: covers\<Game Name>.png|jpg|webp
//!   covers\_store\        imported cover originals (one per game id)
//!   covers\_thumbs\       400 px and 1000 px cached thumbnails
//!   covers\_bg\           background images
//!   covers\_back\         back covers (one per game id)
//!   covers\_icons\        extracted exe icons (for generated covers)
//! ```

use std::path::PathBuf;

pub fn data_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir());
    base.join("GameShelf")
}

pub fn db_path() -> PathBuf {
    data_dir().join("gameshelf.db")
}
pub fn covers_dir() -> PathBuf {
    data_dir().join("covers")
}
pub fn store_dir() -> PathBuf {
    covers_dir().join("_store")
}
pub fn thumbs_dir() -> PathBuf {
    covers_dir().join("_thumbs")
}
pub fn bg_dir() -> PathBuf {
    covers_dir().join("_bg")
}
pub fn back_dir() -> PathBuf {
    covers_dir().join("_back")
}
/// Back cover of a game, if the user set one.
pub fn back_cover(id: i64) -> Option<String> {
    let p = back_dir().join(format!("{id}.jpg"));
    p.is_file().then(|| p.to_string_lossy().into_owned())
}
/// Marks a game whose back or full cover the user set or removed: automatic
/// filling then leaves its box alone.
fn own_box_mark(id: i64) -> PathBuf {
    back_dir().join(format!("{id}.user"))
}
pub fn set_own_box(id: i64) {
    let _ = std::fs::create_dir_all(back_dir());
    let _ = std::fs::write(own_box_mark(id), "");
}
pub fn is_own_box(id: i64) -> bool {
    own_box_mark(id).is_file()
}
/// Spine of a game's box, cut from a full cover (wrap) the user set.
pub fn spine_cover(id: i64) -> Option<String> {
    let p = back_dir().join(format!("{id}_spine.jpg"));
    p.is_file().then(|| p.to_string_lossy().into_owned())
}
/// Picture of the game's disc or cartridge: a cut-out with see-through
/// corners (.png), or a flat picture for a cartridge's label (.jpg).
pub fn disc_art(id: i64) -> Option<String> {
    ["png", "jpg"].iter().map(|e| back_dir().join(format!("{id}_disc.{e}"))).find(|p| p.is_file()).map(|p| p.to_string_lossy().into_owned())
}
/// Marks a disc the user set or removed: automatic filling leaves it alone.
fn own_disc_mark(id: i64) -> PathBuf {
    back_dir().join(format!("{id}_disc.user"))
}
pub fn set_own_disc(id: i64) {
    let _ = std::fs::create_dir_all(back_dir());
    let _ = std::fs::write(own_disc_mark(id), "");
}
pub fn is_own_disc(id: i64) -> bool {
    own_disc_mark(id).is_file()
}
pub fn icons_dir() -> PathBuf {
    covers_dir().join("_icons")
}

/// Create every directory ZERORAF writes to.
pub fn avatars_dir() -> PathBuf {
    data_dir().join("avatars")
}
/// Profile picture (path, change time) if set.
pub fn avatar(id: i64) -> (Option<String>, i64) {
    let p = avatars_dir().join(format!("{id}.jpg"));
    let v = std::fs::metadata(&p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64);
    match v {
        Some(v) => (Some(p.to_string_lossy().into_owned()), v),
        None => (None, 0),
    }
}

pub fn ensure_dirs() -> std::io::Result<()> {
    for d in [data_dir(), covers_dir(), store_dir(), thumbs_dir(), bg_dir(), back_dir(), icons_dir()] {
        std::fs::create_dir_all(d)?;
    }
    Ok(())
}
