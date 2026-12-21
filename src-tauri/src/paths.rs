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
pub fn icons_dir() -> PathBuf {
    covers_dir().join("_icons")
}

/// Create every directory ZERORAF writes to.
pub fn ensure_dirs() -> std::io::Result<()> {
    for d in [data_dir(), covers_dir(), store_dir(), thumbs_dir(), bg_dir(), back_dir(), icons_dir()] {
        std::fs::create_dir_all(d)?;
    }
    Ok(())
}
