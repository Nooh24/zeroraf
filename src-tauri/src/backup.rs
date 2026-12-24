//! Backup and restore: one .zip with the database (library, settings,
//! profiles, play time) and every picture ZERORAF keeps (covers, backgrounds,
//! avatars, chosen pictures). The download cache is left out.
//!
//! Restoring cannot replace the database while it is open, so the backup is
//! unpacked into `restore_pending` and swapped in at the next start, before
//! the database is opened (`apply_pending`).

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

const DB_NAME: &str = "gameshelf.db";
const PENDING: &str = "restore_pending";
/// Inside the backup: the data folder it was made in (picture paths in the
/// database start with it).
const INFO: &str = "zeroraf-backup.txt";
/// After a restore, until the paths are fixed: the old data folder.
const RESTORED_FROM: &str = "restored_from.txt";
/// Never packed: rebuilt on demand, or part of the live database / a restore.
const SKIP: &[&str] = &["cache", PENDING, "gameshelf.db", "gameshelf.db-wal", "gameshelf.db-shm", "gameshelf.db-journal"];

/// Write a backup of `data` to `dest`; the database is copied with
/// `VACUUM INTO` so the copy is consistent while the app runs.
#[cfg(test)]
pub fn create(conn: &rusqlite::Connection, data: &Path, dest: &Path) -> Result<u64, String> {
    let tmp = snapshot(conn)?;
    pack(&tmp, data, dest)
}

/// A consistent copy of the database (quick); the lock can be released after.
pub fn snapshot(conn: &rusqlite::Connection) -> Result<PathBuf, String> {
    let tmp = std::env::temp_dir().join(format!(
        "zeroraf_backup_{}_{}.db",
        std::process::id(),
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
    ));
    let _ = fs::remove_file(&tmp);
    conn.execute("VACUUM INTO ?1", [tmp.to_string_lossy().as_ref()]).map_err(|e| e.to_string())?;
    Ok(tmp)
}

/// Zip the snapshot and the pictures (slow; no database lock needed). Removes the snapshot.
pub fn pack(tmp: &Path, data: &Path, dest: &Path) -> Result<u64, String> {
    let result = (|| {
        let file = fs::File::create(dest).map_err(|e| e.to_string())?;
        let mut zip = zip::ZipWriter::new(file);
        let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        // Pictures are already compressed: storing them is faster and as small.
        let stored = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        add_file(&mut zip, tmp, DB_NAME, opts)?;
        zip.start_file(INFO, opts).map_err(|e| e.to_string())?;
        zip.write_all(data.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
        for entry in walkdir::WalkDir::new(data).min_depth(1).into_iter().filter_entry(|e| {
            !(e.depth() == 1 && SKIP.iter().any(|s| e.file_name().eq_ignore_ascii_case(s)))
        }) {
            let entry = entry.map_err(|e| e.to_string())?;
            if !entry.file_type().is_file() {
                continue;
            }
            let rel = entry.path().strip_prefix(data).map_err(|e| e.to_string())?;
            let name = rel.to_string_lossy().replace('\\', "/");
            let pic = matches!(
                entry.path().extension().and_then(|x| x.to_str()).map(|x| x.to_ascii_lowercase()).as_deref(),
                Some("jpg" | "jpeg" | "png" | "webp" | "gif")
            );
            add_file(&mut zip, entry.path(), &name, if pic { stored } else { opts })?;
        }
        zip.finish().map_err(|e| e.to_string())?;
        Ok::<_, String>(())
    })();
    let _ = fs::remove_file(tmp);
    if result.is_err() {
        let _ = fs::remove_file(dest);
    }
    result?;
    fs::metadata(dest).map(|m| m.len()).map_err(|e| e.to_string())
}

fn add_file(zip: &mut zip::ZipWriter<fs::File>, path: &Path, name: &str, opts: zip::write::SimpleFileOptions) -> Result<(), String> {
    zip.start_file(name, opts).map_err(|e| e.to_string())?;
    let mut f = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    f.read_to_end(&mut buf).map_err(|e| e.to_string())?;
    zip.write_all(&buf).map_err(|e| e.to_string())
}

/// Check `src` is a ZERORAF backup and unpack it into `data/restore_pending`.
pub fn stage(data: &Path, src: &Path) -> Result<(), String> {
    let file = fs::File::open(src).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(file).map_err(|_| "هذا الملف ليس نسخة احتياطية من ARCADE N&H".to_string())?;
    if zip.by_name(DB_NAME).is_err() {
        return Err("هذا الملف ليس نسخة احتياطية من ARCADE N&H".into());
    }
    let pending = data.join(PENDING);
    let _ = fs::remove_dir_all(&pending);
    fs::create_dir_all(&pending).map_err(|e| e.to_string())?;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
        // enclosed_name() refuses "../" and absolute paths.
        let Some(rel) = entry.enclosed_name() else { continue };
        let out = pending.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(&out).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut f = fs::File::create(&out).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut f).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// At start-up, before the database is opened: swap a staged backup in.
/// Everything the backup holds replaces what is there; the cache stays.
pub fn apply_pending(data: &Path) {
    let pending = data.join(PENDING);
    if !pending.join(DB_NAME).is_file() {
        let _ = fs::remove_dir_all(&pending);
        return;
    }
    // The database first. Right after a restart the old process may still be
    // closing it: retry for a while, and if it still can't be replaced,
    // change nothing and keep the backup staged for the next start.
    let old_db = data.join("gameshelf.db.before-restore");
    let _ = fs::remove_file(&old_db);
    let mut swapped = false;
    for _ in 0..40 {
        let live = data.join(DB_NAME);
        let moved_old = !live.exists() || fs::rename(&live, &old_db).is_ok();
        if moved_old {
            if fs::rename(pending.join(DB_NAME), &live).is_ok() {
                swapped = true;
                break;
            }
            // Put the old one back and try again.
            let _ = fs::rename(&old_db, &live);
        }
        std::thread::sleep(std::time::Duration::from_millis(250));
    }
    if !swapped {
        log::warn!("restore: the database is still in use; trying again at the next start");
        return;
    }
    for name in ["gameshelf.db-wal", "gameshelf.db-shm", "gameshelf.db-journal"] {
        let _ = fs::remove_file(data.join(name));
    }
    let _ = fs::remove_file(&old_db);
    // Remember where the backup was made, for fix_paths.
    let info = pending.join(INFO);
    if let Ok(old) = fs::read_to_string(&info) {
        let _ = fs::write(data.join(RESTORED_FROM), old);
    }
    let _ = fs::remove_file(&info);
    let entries: Vec<PathBuf> = fs::read_dir(&pending).map(|rd| rd.flatten().map(|e| e.path()).collect()).unwrap_or_default();
    for from in entries {
        let Some(name) = from.file_name() else { continue };
        let to = data.join(name);
        if to.is_dir() {
            let _ = fs::remove_dir_all(&to);
        } else {
            let _ = fs::remove_file(&to);
        }
        if fs::rename(&from, &to).is_err() {
            log::warn!("restore: could not move {}", from.display());
        }
    }
    let _ = fs::remove_dir_all(&pending);
}

/// After `apply_pending` and opening the database: if the backup came from
/// another data folder (another PC or user), point the stored picture paths
/// at this one.
pub fn fix_paths(conn: &rusqlite::Connection, data: &Path) {
    let marker = data.join(RESTORED_FROM);
    let Ok(old) = fs::read_to_string(&marker) else { return };
    let _ = fs::remove_file(&marker);
    let old = old.trim().trim_end_matches('\\').to_string();
    let new = data.to_string_lossy().trim_end_matches('\\').to_string();
    if old.is_empty() || old.eq_ignore_ascii_case(&new) {
        return;
    }
    rewrite(conn, &old, &new);
}

fn rewrite(conn: &rusqlite::Connection, old: &str, new: &str) {
    for col in ["cover_full", "cover_thumb", "background"] {
        let sql = format!("UPDATE games SET {col} = ?2 || substr({col}, length(?1) + 1) WHERE lower(substr({col}, 1, length(?1))) = lower(?1)");
        let _ = conn.execute(&sql, [old, new]);
    }
    // Settings are JSON, where a backslash is written twice.
    let (oj, nj) = (old.replace('\\', "\\\\"), new.replace('\\', "\\\\"));
    let _ = conn.execute("UPDATE settings SET value = replace(value, ?1, ?2)", [&oj, &nj]);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_round_trip_and_path_fix() {
        let base = std::env::temp_dir().join(format!("zeroraf_bk_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let old = base.join("old");
        let new = base.join("new");
        fs::create_dir_all(old.join("covers")).unwrap();
        fs::create_dir_all(old.join("cache")).unwrap();
        fs::write(old.join("covers").join("1.jpg"), b"jpg").unwrap();
        fs::write(old.join("cache").join("x.json"), b"{}").unwrap();
        let conn = crate::db::open_at(&old.join(DB_NAME)).unwrap();
        let cover = old.join("covers").join("1.jpg").to_string_lossy().into_owned();
        conn.execute("INSERT INTO games (source, source_id, title, cover_full) VALUES ('m','1','T',?1)", [&cover]).unwrap();
        let mut st = crate::models::Settings::default();
        st.home_bg_file = old.join("pictures").join("home_1.jpg").to_string_lossy().into_owned();
        crate::db::save_settings(&conn, &st).unwrap();

        let zip_path = base.join("b.zip");
        assert!(create(&conn, &old, &zip_path).unwrap() > 0);
        drop(conn);

        // Restore into another folder, as on another PC.
        fs::create_dir_all(&new).unwrap();
        stage(&new, &zip_path).unwrap();
        apply_pending(&new);
        assert!(new.join(DB_NAME).is_file());
        assert!(new.join("covers").join("1.jpg").is_file());
        assert!(!new.join("cache").exists(), "the cache is not backed up");
        let conn = crate::db::open_at(&new.join(DB_NAME)).unwrap();
        fix_paths(&conn, &new);
        let got: String = conn.query_row("SELECT cover_full FROM games", [], |r| r.get(0)).unwrap();
        assert_eq!(got, new.join("covers").join("1.jpg").to_string_lossy());
        let st = crate::db::get_settings(&conn);
        assert_eq!(st.home_bg_file, new.join("pictures").join("home_1.jpg").to_string_lossy());
        // A file that isn't a backup is refused.
        fs::write(base.join("x.zip"), b"nope").unwrap();
        assert!(stage(&new, &base.join("x.zip")).is_err());
        drop(conn);
        let _ = fs::remove_dir_all(&base);
    }

    /// The old database still open (old process closing): nothing is
    /// replaced and the backup stays staged for the next start.
    #[cfg(windows)]
    #[test]
    fn restore_waits_for_an_open_database() {
        let base = std::env::temp_dir().join(format!("zeroraf_bk_open_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let data = base.join("data");
        fs::create_dir_all(data.join("covers")).unwrap();
        fs::write(data.join("covers").join("old.jpg"), b"old").unwrap();
        let conn = crate::db::open_at(&data.join(DB_NAME)).unwrap();
        // A staged backup with a new picture.
        let pending = data.join(PENDING);
        fs::create_dir_all(pending.join("covers")).unwrap();
        fs::write(pending.join("covers").join("new.jpg"), b"new").unwrap();
        fs::copy(data.join(DB_NAME), pending.join(DB_NAME)).unwrap();
        apply_pending(&data);
        assert!(pending.join(DB_NAME).is_file(), "the backup is kept");
        assert!(data.join("covers").join("old.jpg").is_file(), "pictures are untouched");
        assert!(!data.join("covers").join("new.jpg").exists());
        drop(conn);
        // Next start: it goes through.
        apply_pending(&data);
        assert!(!pending.exists());
        assert!(data.join("covers").join("new.jpg").is_file());
        assert!(data.join(DB_NAME).is_file());
        let _ = fs::remove_dir_all(&base);
    }
}
