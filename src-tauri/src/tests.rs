//! Unit tests for the parsing helpers, plus an opt-in smoke test that runs
//! every real scanner on this machine:  cargo test -- --ignored --nocapture

use crate::scanners::{util, vdf};

#[test]
fn vdf_parses_library_folders() {
    let text = r#"
"libraryfolders"
{
    "0"
    {
        "path"      "C:\\Program Files (x86)\\Steam"
        "apps" { "228980" "123" }
    }
    "1" { "path" "D:\\SteamLibrary" }
}"#;
    let v = vdf::parse(text);
    let lf = v.get("LibraryFolders").expect("root");
    assert_eq!(lf.get("1").and_then(|e| e.str("path")), Some("D:\\SteamLibrary"));
    assert_eq!(lf.get("0").and_then(|e| e.get("apps")).and_then(|a| a.str("228980")), Some("123"));
}

#[test]
fn clean_titles() {
    assert_eq!(util::clean_title("Some_Game-v1.2.3 (GOTY) [Repack]"), "Some Game");
    assert_eq!(util::clean_title("Cool Game (USA)"), "Cool Game");
}

#[test]
fn helper_exes_are_excluded() {
    for p in [
        r"D:\Games\X\unins000.exe",
        r"D:\Games\X\UnityCrashHandler64.exe",
        r"D:\Games\X\_CommonRedist\vcredist_x64.exe",
        r"D:\Games\X\DXSETUP.exe",
        r"D:\Games\X\setup.exe",
    ] {
        assert!(util::is_helper_exe(std::path::Path::new(p)), "{p}");
    }
    assert!(!util::is_helper_exe(std::path::Path::new(r"D:\Games\X\X.exe")));
}

#[test]
fn exe_from_registry_values() {
    assert_eq!(
        util::exe_from_command(r#""C:\Games\A\a.exe" --uninstall"#).unwrap(),
        std::path::PathBuf::from(r"C:\Games\A\a.exe")
    );
    assert_eq!(util::exe_from_command(r"C:\Games\A\a.exe,0").unwrap(), std::path::PathBuf::from(r"C:\Games\A\a.exe"));
}

#[test]
fn emulator_command_template() {
    use crate::models::{EmulatorProfile, Game};
    let exe = std::env::current_exe().unwrap();
    let emu = EmulatorProfile {
        exe_path: exe.to_string_lossy().to_string(),
        args_template: r#""{emu}" -fullscreen "{rom}""#.into(),
        ..Default::default()
    };
    let game = Game { rom_path: r"D:\ROMs\Game (USA).iso".into(), args: "-x".into(), ..Default::default() };
    let cmd = crate::scanners::emulators::build_command(&emu, &game).unwrap();
    assert_eq!(cmd, format!(r#""{}" -fullscreen "D:\ROMs\Game (USA).iso" -x"#, exe.display()));
}

#[test]
fn cover_slugs() {
    assert_eq!(crate::covers::slug("Half-Life: 2™"), "halflife2");
}

/// A games folder with mixed nesting: every game is found once, collection
/// folders are descended into, and helper exes are ignored.
#[test]
fn games_folder_nested() {
    let root = std::env::temp_dir().join(format!("gs_folder_test_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let files = [
        r"Hollow Path\Hollow Path.exe",                          // plain game
        r"Hollow Path\unins000.exe",                             // helper
        r"Action\Iron Sky\bin\IronSky.exe",                      // collection -> game with bin\
        r"Action\Iron Sky\bin\CrashHandler.exe",
        r"Action\Neon Rush v1.2\NeonRush.exe",                   // collection -> game
        r"Action\Neon Rush v1.2\_CommonRedist\vc_redist.x64.exe",
        r"Star Drift\StarDrift\Binaries\Win64\StarDrift-Win64-Shipping.exe", // UE layout
        r"Star Drift\StarDrift.exe",
        r"Old\Retro\Pack\Tiny Quest\tq.exe",                     // deep collection
        r"Empty Folder\readme.txt",                              // nothing
    ];
    for f in files {
        let p = root.join(f);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, b"MZ").unwrap();
    }
    let found = crate::scanners::indie::candidates(&[root.to_string_lossy().to_string()], &Default::default());
    let mut titles: Vec<_> = found.iter().map(|c| c.title.as_str()).collect();
    titles.sort();
    let _ = std::fs::remove_dir_all(&root);
    assert_eq!(titles, ["Hollow Path", "Iron Sky", "Neon Rush", "Star Drift", "Tiny Quest"]);
    for c in &found {
        assert!(!c.suggested.to_ascii_lowercase().contains("unins") && !c.suggested.contains("CrashHandler"), "{}", c.suggested);
    }
}

/// Runs every scanner against this PC and prints what it found.
#[test]
#[ignore]
fn smoke_scan_this_pc() {
    use crate::scanners::*;
    let all: Vec<(&str, fn() -> Result<Vec<crate::models::ScannedGame>, String>)> = vec![
        ("steam", steam::scan),
        ("epic", epic::scan),
        ("gog", gog::scan),
        ("xbox", xbox::scan),
        ("ea", launchers::scan_ea),
        ("ubisoft", launchers::scan_ubisoft),
        ("battlenet", launchers::scan_battlenet),
        ("amazon", launchers::scan_amazon),
        ("riot", launchers::scan_riot),
        ("itch", launchers::scan_itch),
    ];
    for (name, f) in all {
        match f() {
            Ok(games) => {
                println!("{name}: {} game(s)", games.len());
                for g in games.iter().take(15) {
                    println!("   - {} | {} {} | cover: {}", g.title, g.launch_type, g.launch_target, g.local_cover.is_some());
                }
            }
            Err(e) => println!("{name}: ERROR {e}"),
        }
    }
}

#[test]
fn profiles_keep_their_own_play_data() {
    use crate::db;
    use rusqlite::params;
    let dir = std::env::temp_dir().join(format!("zeroraf_test_{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("t.db");
    let _ = std::fs::remove_file(&path);
    let mut conn = db::open_at(&path).unwrap();
    conn.execute("INSERT INTO games (source, source_id, title) VALUES ('steam', '1', 'A'), ('steam', '2', 'B')", []).unwrap();
    // Profile 1 plays A for an hour and rates it.
    db::record_session(&conn, 1, 1_000_000, 3600).unwrap();
    conn.execute("UPDATE games SET favorite=1, status='playing', rating=4 WHERE id=1", []).unwrap();
    let p2 = db::save_profile(&conn, &crate::models::Profile { id: 0, name: "Sara".into(), color: "#fff".into(), avatar: None, avatar_v: 0 }).unwrap();
    db::switch_profile(&mut conn, p2.id).unwrap();
    let a = db::get_game(&conn, 1).unwrap();
    assert_eq!((a.playtime, a.favorite, a.status.as_str(), a.rating), (0, false, "", 0));
    // Profile 2 plays B.
    db::record_session(&conn, 2, 2_000_000, 600).unwrap();
    db::switch_profile(&mut conn, 1).unwrap();
    let a = db::get_game(&conn, 1).unwrap();
    let b = db::get_game(&conn, 2).unwrap();
    assert_eq!((a.playtime, a.favorite, a.status.as_str(), a.rating), (3600, true, "playing", 4));
    assert_eq!(b.playtime, 0);
    let s = db::stats(&conn, 1_000_000).unwrap();
    assert_eq!(s.total_secs, 3600);
    assert_eq!(s.sessions, 1);
    assert_eq!(s.days.len(), 14);
    assert_eq!(s.days[13].secs, 3600);
    db::switch_profile(&mut conn, p2.id).unwrap();
    assert_eq!(db::get_game(&conn, 2).unwrap().playtime, 600);
    let n: i64 = conn.query_row("SELECT COUNT(*) FROM sessions WHERE profile_id=?1", params![p2.id], |r| r.get(0)).unwrap();
    assert_eq!(n, 1);
    assert!(db::delete_profile(&conn, p2.id).is_err(), "active profile can't be deleted");
    drop(conn);
    let _ = std::fs::remove_dir_all(&dir);
}
#[test]
fn title_similarity() {
    use crate::art::similarity;
    assert_eq!(similarity("God of War II", "God of War 2"), 1.0);
    assert!(similarity("Halo: Reach", "Halo Reach - Game of the Year Edition") >= 0.82);
    assert!(similarity("Grand Theft Auto V", "Grand Theft Auto V Legacy") >= 0.82);
    assert!(similarity("God of War II", "God of War III") < 0.6, "different sequel");
    assert!(similarity("The Witcher 3: Wild Hunt", "Witcher 3 Wild Hunt") >= 0.99);
    assert!(similarity("Tekken 3 (USA)", "Tekken 3") >= 0.99);
}

#[test]
fn launchbox_parsing() {
    let search = r#"<a class="list-item" href="/games/details/85-god-of-war-ii"><div class="gameCard"><img src="x.jpg" />
        <div class="cardTitle"><h3 b-1>God of War II</h3><p b-1>Sony Playstation 2</p></div></div></a>"#;
    let g = crate::launchbox::parse_search(search);
    assert_eq!(g.len(), 1);
    assert_eq!((g[0].id.as_str(), g[0].title.as_str(), g[0].platform.as_str()), ("85-god-of-war-ii", "God of War II", "Sony Playstation 2"));
    let imgs = r#"<a href="https://images.launchbox-app.com/aaa.jpg" data-gameimageid="1" data-title="God of War II - Box - Front Image (North America)">
        <a href="https://images.launchbox-app.com/bbb.jpg" data-title="God of War II - Fanart - Background Image">
        <a href="https://images.launchbox-app.com/ccc.jpg" data-title="God of War II - Box - Back Image (Europe)">"#;
    let i = crate::launchbox::parse_images(imgs);
    use crate::launchbox::ImgKind::*;
    assert_eq!(i.iter().map(|x| x.kind).collect::<Vec<_>>(), vec![Front, Fanart, Back]);
    assert_eq!(i[0].region, "North America");
    assert_eq!(i[0].url, "https://images.launchbox-app.com/aaa.jpg");
}

/// Live lookup (network): `cargo test --lib launchbox_live -- --ignored`
#[test]
#[ignore]
fn launchbox_live() {
    let found = crate::launchbox::find("God of War II", "ps2");
    assert!(found[0].0 >= 0.99, "{found:?}");
    let imgs = crate::launchbox::images(&found[0].1.id).unwrap();
    assert!(imgs.iter().any(|i| i.kind == crate::launchbox::ImgKind::Front));
    let f = crate::launchbox::find("Halo: Reach", "x360");
    assert!(!f.is_empty(), "halo");
    println!("{:?}", f.first());
}

#[test]
fn art_queue_reads_background_source() {
    use crate::db;
    let dir = std::env::temp_dir().join(format!("zeroraf_q_{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("q.db");
    let _ = std::fs::remove_file(&path);
    let conn = db::open_at(&path).unwrap();
    // Cover missing, background chosen by the user: only the cover may be fetched.
    conn.execute("INSERT INTO games (source, source_id, title, installed, cover_source, bg_source, background) VALUES ('steam','9','Q',1,'none','user','x.jpg')", []).unwrap();
    let q = db::art_queue(&conn, i64::MAX).unwrap();
    assert_eq!(q.len(), 1);
    assert!(q[0].1, "needs cover");
    assert!(!q[0].2, "user background must not be replaced");
    let g = db::get_game(&conn, q[0].0.id).unwrap();
    assert_eq!((g.bg_x, g.bg_y), (50.0, 30.0));
    drop(conn);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn background_position_round_trip() {
    use crate::db;
    use crate::models::ManualGameInput;
    let dir = std::env::temp_dir().join(format!("zeroraf_bgpos_{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("p.db");
    let _ = std::fs::remove_file(&path);
    let conn = db::open_at(&path).unwrap();
    let input = ManualGameInput {
        title: "Pos".into(), platform: "pc".into(), launch_type: "exe".into(),
        launch_target: r"C:\G\g.exe".into(), args: String::new(), work_dir: String::new(),
    };
    let id = db::insert_manual(&conn, &input, "manual").unwrap();
    let mut g = db::get_game(&conn, id).unwrap();
    assert_eq!((g.bg_x, g.bg_y), (50.0, 30.0));
    g.bg_x = 10.0;
    g.bg_y = 70.0;
    let saved = db::update_game_user(&conn, &g).unwrap();
    assert_eq!((saved.bg_x, saved.bg_y), (10.0, 70.0));
    let listed = db::list_games(&conn).unwrap();
    let l = listed.iter().find(|x| x.id == id).unwrap();
    assert_eq!((l.bg_x, l.bg_y, l.title.as_str()), (10.0, 70.0, "Pos"));
    // Out-of-range values are clamped.
    g.bg_x = 140.0;
    assert_eq!(db::update_game_user(&conn, &g).unwrap().bg_x, 100.0);
    drop(conn);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn avatar_crop_rect() {
    use crate::commands::{crop_rect, AvatarCrop};
    // No crop: centred square.
    assert_eq!(crop_rect(400, 200, None), (100, 0, 200));
    // Half the shorter side, from the top-left.
    assert_eq!(crop_rect(400, 200, Some(AvatarCrop { x: 0.0, y: 0.0, size: 0.5 })), (0, 0, 100));
    // Pushed past the right / bottom edge: clamped inside.
    assert_eq!(crop_rect(400, 200, Some(AvatarCrop { x: 0.9, y: 0.9, size: 0.5 })), (300, 100, 100));
    // Too big: the whole shorter side.
    assert_eq!(crop_rect(300, 300, Some(AvatarCrop { x: 0.2, y: 0.1, size: 3.0 })), (0, 0, 300));
}

#[test]
fn folder_styles_in_settings() {
    let json = r##"{"folders":{"pc":{"name":"ألعابي","color":"#ff0000","hidden":true}},"musicStyle":"lofi"}"##;
    let s: crate::models::Settings = serde_json::from_str(json).unwrap();
    let pc = &s.folders["pc"];
    assert_eq!(pc.name.as_deref(), Some("ألعابي"));
    assert!(pc.hidden);
    assert_eq!(s.music_style, "lofi");
    // Older settings files without the new fields still load.
    let old: crate::models::Settings = serde_json::from_str("{}").unwrap();
    assert!(old.folders.is_empty());
    assert_eq!(old.music_style, "platform");
}
