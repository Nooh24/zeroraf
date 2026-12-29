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
    let p2 = db::save_profile(&conn, &crate::models::Profile { id: 0, name: "Sara".into(), color: "#fff".into(), avatar: None, avatar_v: 0, has_pin: false, kids: false, pin: None }).unwrap();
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

#[test]
fn collections_and_machine_looks_are_kept() {
    let json = r##"{"collections":[{"id":"a1","name":"قصيرة","icon":"star","games":[3,9]}],"boxSounds":false,
        "deviceLooks":{"all":{"color":"#e63946","stickers":[{"id":"s","s":"gg","x":10,"y":150,"r":-10,"k":0.13}]},"ps2":{"color":""}}}"##;
    let s: crate::models::Settings = serde_json::from_str(json).unwrap();
    let back: serde_json::Value = serde_json::from_str(&serde_json::to_string(&s).unwrap()).unwrap();
    let sent: serde_json::Value = serde_json::from_str(json).unwrap();
    for k in ["collections", "boxSounds", "deviceLooks"] {
        assert_eq!(back[k], sent[k], "{k}");
    }
    let old: crate::models::Settings = serde_json::from_str("{}").unwrap();
    assert!(old.box_sounds && old.collections.is_empty() && old.device_looks.is_empty());
}

#[test]
fn big_screen_zoom() {
    use crate::commands::auto_zoom;
    assert_eq!(auto_zoom(1920.0, 1080.0), 1.0);
    assert_eq!(auto_zoom(2560.0, 1440.0), 1.35); // 1440p at 100 %
    assert_eq!(auto_zoom(3840.0, 2160.0), 2.0); // 4K TV at 100 %
    assert_eq!(auto_zoom(2560.0, 1080.0), 1.0); // ultrawide: height decides
    assert_eq!(auto_zoom(1280.0, 720.0), 1.0); // small screens are left alone
    assert_eq!(auto_zoom(7680.0, 4320.0), 3.0);
}

#[test]
fn steam_localconfig_playtime() {
    let text = r#""UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "apps" {
        "570" { "LastPlayed" "1700000000" "Playtime" "1234" }
        "730" { "Playtime" "0" }
        "10" { "playtime" "60" "LastPlayed" "1600000000" }
    } } } } }"#;
    let mut m = std::collections::HashMap::new();
    crate::scanners::steam::merge_playtimes(&mut m, text);
    assert_eq!(m.get("570"), Some(&(1234, 1700000000)));
    assert_eq!(m.get("10"), Some(&(60, 1600000000)));
    assert!(!m.contains_key("730"));
    // A second user with more time on 570 wins; less time doesn't lower it.
    crate::scanners::steam::merge_playtimes(&mut m, r#""UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "Apps" { "570" { "Playtime" "2000" } "10" { "Playtime" "5" } } } } } }"#);
    assert_eq!(m["570"].0, 2000);
    assert_eq!(m["10"].0, 60);

    let dir = std::env::temp_dir().join(format!("zeroraf_steam_pt_{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("s.db");
    let _ = std::fs::remove_file(&path);
    let conn = crate::db::open_at(&path).unwrap();
    conn.execute("INSERT INTO games (source, source_id, title, playtime) VALUES ('steam','570','Dota',600)", []).unwrap();
    conn.execute("INSERT INTO games (source, source_id, title, playtime) VALUES ('steam','10','CS',999999)", []).unwrap();
    let n = crate::db::import_steam_playtime(&conn, &m).unwrap();
    let dota: i64 = conn.query_row("SELECT playtime FROM games WHERE source_id='570'", [], |r| r.get(0)).unwrap();
    let cs: i64 = conn.query_row("SELECT playtime FROM games WHERE source_id='10'", [], |r| r.get(0)).unwrap();
    assert_eq!(dota, 2000 * 60);
    assert_eq!(cs, 999999, "ZERORAF's larger time is kept");
    assert_eq!(n, 2); // CS still gets its last-played date
    drop(conn);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn profile_pin_and_kids() {
    use crate::models::Profile;
    let dir = std::env::temp_dir().join(format!("zeroraf_pin_{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("p.db");
    let _ = std::fs::remove_file(&path);
    let conn = crate::db::open_at(&path).unwrap();
    let blank = |id, name: &str, kids, pin: Option<&str>| Profile {
        id, name: name.into(), color: "#fff".into(), avatar: None, avatar_v: 0, has_pin: false, kids, pin: pin.map(String::from),
    };
    let dad = crate::db::save_profile(&conn, &blank(1, "Dad", false, Some("1234"))).unwrap();
    assert!(dad.has_pin && !dad.kids);
    let kid = crate::db::save_profile(&conn, &blank(0, "Kid", true, None)).unwrap();
    assert!(kid.kids && !kid.has_pin);
    assert!(crate::db::check_pin(&conn, 1, "1234"));
    assert!(!crate::db::check_pin(&conn, 1, "0000"));
    assert!(crate::db::check_pin(&conn, kid.id, ""), "no PIN: anything goes");
    assert!(crate::db::check_parent_pin(&conn, "1234"));
    assert!(!crate::db::check_parent_pin(&conn, "9999"));
    // The stored value is not the PIN itself.
    let raw: String = conn.query_row("SELECT pin FROM profiles WHERE id=1", [], |r| r.get(0)).unwrap();
    assert!(!raw.contains("1234") && !raw.is_empty());
    // Saving without a PIN keeps it; "" removes it; bad PINs are refused.
    crate::db::save_profile(&conn, &blank(1, "Dad", false, None)).unwrap();
    assert!(crate::db::check_pin(&conn, 1, "1234") && !crate::db::check_pin(&conn, 1, "1"));
    assert!(crate::db::save_profile(&conn, &blank(1, "Dad", false, Some("12"))).is_err());
    assert!(crate::db::save_profile(&conn, &blank(1, "Dad", false, Some("12ab"))).is_err());
    crate::db::save_profile(&conn, &blank(1, "Dad", false, Some(""))).unwrap();
    assert!(crate::db::check_pin(&conn, 1, "anything"));
    // Under the kids lock a PIN-less kids profile can't be unlocked with any PIN.
    crate::db::save_profile(&conn, &blank(1, "Dad", false, Some("1234"))).unwrap();
    let mut c2 = crate::db::open_at(&path).unwrap();
    crate::db::switch_profile(&mut c2, kid.id).unwrap();
    drop(c2);
    assert!(crate::db::kids_locked(&conn));
    assert!(!crate::db::profile_access(&conn, kid.id, "0000"), "kid's own empty PIN must not count");
    assert!(!crate::db::profile_access(&conn, kid.id, ""));
    assert!(!crate::db::profile_access(&conn, 0, "0000"), "no new profiles without a parent");
    assert!(crate::db::profile_access(&conn, kid.id, "1234"));
    let mut c3 = crate::db::open_at(&path).unwrap();
    crate::db::switch_profile(&mut c3, 1).unwrap();
    drop(c3);
    assert!(!crate::db::kids_locked(&conn));
    // The kids lock protects the profiles even from a grown-up's profile.
    let mut st = crate::db::get_settings(&conn);
    st.child_lock = true;
    crate::db::save_settings(&conn, &st).unwrap();
    assert_eq!(crate::db::kids_locked(&conn), crate::db::parent_pin_set(&conn));
    if crate::db::parent_pin_set(&conn) {
        assert!(!crate::db::profile_access(&conn, 0, "0000"));
    }
    crate::db::save_profile(&conn, &blank(1, "Dad", false, Some(""))).unwrap();
    // The adult flag round-trips.
    conn.execute("INSERT INTO games (source, source_id, title) VALUES ('m','a','A')", []).unwrap();
    let id = conn.last_insert_rowid();
    let mut g = crate::db::get_game(&conn, id).unwrap();
    assert!(!g.adult);
    g.adult = true;
    assert!(crate::db::update_game_user(&conn, &g).unwrap().adult);
    // So does the game's HDR choice, which wins over the general setting.
    assert_eq!(g.hdr, "");
    g.hdr = "off".into();
    assert_eq!(g.arabic, "");
    g.arabic = "on".into();
    assert_eq!(crate::db::update_game_user(&conn, &g).unwrap().arabic, "on");
    assert_eq!(crate::db::update_game_user(&conn, &g).unwrap().hdr, "off");
    assert_eq!(crate::hdr::wanted("off", true), Some(false));
    assert_eq!(crate::hdr::wanted("on", false), Some(true));
    assert_eq!(crate::hdr::wanted("", true), Some(true));
    assert_eq!(crate::hdr::wanted("", false), None);
    drop(conn);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn ps2_serial_from_system_cnf() {
    let serial_from_cnf = |s: &str| crate::scanners::disc::from_cnf(s).map(|d| d.serial);
    assert_eq!(crate::scanners::disc::from_cnf("BOOT = cdrom:\\SCES_123.45;1").unwrap().platform, "ps1");
    assert_eq!(serial_from_cnf("BOOT2 = cdrom0:\\SLUS_219.38;1\r\nVER = 1.00\r\n").as_deref(), Some("SLUS-21938"));
    assert_eq!(serial_from_cnf("BOOT = cdrom:\\SCES_123.45;1").as_deref(), Some("SCES-12345"));
    assert_eq!(serial_from_cnf("nothing"), None);
}

#[test]
fn ps2_serial_from_iso_image() {
    // A tiny ISO 9660 image: volume descriptor at sector 16, root directory
    // at sector 18 with one file, SYSTEM.CNF, at sector 19.
    let mut img = vec![0u8; 20 * 2048];
    let pvd = 16 * 2048;
    img[pvd] = 1;
    img[pvd + 1..pvd + 6].copy_from_slice(b"CD001");
    let root = pvd + 156;
    img[root] = 34;
    img[root + 2..root + 6].copy_from_slice(&18u32.to_le_bytes());
    img[root + 10..root + 14].copy_from_slice(&2048u32.to_le_bytes());
    let dir = 18 * 2048;
    let name = b"SYSTEM.CNF;1";
    img[dir] = (33 + name.len()) as u8;
    img[dir + 2..dir + 6].copy_from_slice(&19u32.to_le_bytes());
    let cnf = b"BOOT2 = cdrom0:\\SLUS_219.38;1\r\n";
    img[dir + 10..dir + 14].copy_from_slice(&(cnf.len() as u32).to_le_bytes());
    img[dir + 32] = name.len() as u8;
    img[dir + 33..dir + 33 + name.len()].copy_from_slice(name);
    img[19 * 2048..19 * 2048 + cnf.len()].copy_from_slice(cnf);
    let p = std::env::temp_dir().join("arcade-serial-test.iso");
    std::fs::write(&p, &img).unwrap();
    let got = crate::scanners::disc::read(&p);
    // A PS2 folder under a profile marked PS3 (as with RPCS3 put in PCSX2's place).
    let dir = std::env::temp_dir().join("arcade-ps2-folder");
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::copy(&p, dir.join("Some Game (USA).iso"));
    let mut emu = crate::scanners::emulators::presets().remove(0);
    emu.platform = "ps3".into();
    emu.rom_dirs = vec![dir.to_string_lossy().into_owned()];
    let games = crate::scanners::emulators::scan_profile(&emu);
    // The wrong emulator is refused by name, the right one is not.
    let try_exe = |exe: &str| {
        let at = std::env::temp_dir().join(exe);
        std::fs::write(&at, "").unwrap();
        let game = crate::models::Game { rom_path: games[0].rom_path.clone(), platform: games[0].platform.clone(), ..Default::default() };
        let r = crate::scanners::emulators::build_command(&crate::models::EmulatorProfile { exe_path: at.to_string_lossy().into_owned(), ..emu.clone() }, &game);
        let _ = std::fs::remove_file(&at);
        r
    };
    assert!(try_exe("rpcs3.exe").unwrap_err().contains("RPCS3"));
    assert!(try_exe("pcsx2-qtx64-avx2.exe").is_ok());
    let _ = std::fs::remove_dir_all(&dir);
    assert_eq!((games[0].platform.as_str(), games[0].serial.as_str()), ("ps2", "SLUS-21938"));
    let _ = std::fs::remove_file(&p);
    assert_eq!(got.unwrap().serial, "SLUS-21938");
}

/// Reads every image in ARCADE_DISCS (nothing is written).
#[test]
#[ignore]
fn list_real_discs() {
    let dir = std::env::var("ARCADE_DISCS").unwrap();
    let start = std::time::Instant::now();
    for f in std::fs::read_dir(dir).unwrap().flatten().map(|f| f.path()).filter(|p| p.is_file()) {
        let t = std::time::Instant::now();
        println!("disc {:?} {} ms {}", crate::scanners::disc::read(&f).map(|d| d.platform + " " + &d.serial), t.elapsed().as_millis(), f.file_name().unwrap().to_string_lossy());
    }
    println!("all {} ms", start.elapsed().as_millis());
}

#[test]
fn retroachievements_progress() {
    let v: serde_json::Value = serde_json::from_str(r#"{
      "Title": "Some Game", "NumDistinctPlayers": 200,
      "Achievements": {
        "11": {"ID": 11, "Title": "First", "Description": "Start", "BadgeName": "123", "NumAwarded": 150, "DisplayOrder": 1, "DateEarned": "2024-05-01 18:30:00"},
        "12": {"ID": 12, "Title": "Second", "Description": "Go on", "BadgeName": "124", "NumAwarded": 20, "DisplayOrder": 2}
      }}"#).unwrap();
    let a = crate::extras::parse_ra_progress(&v);
    assert_eq!((a.total, a.achieved), (2, 1));
    assert_eq!(a.list[0].name, "First");
    assert_eq!(a.list[0].unlocked_at, 1714588200);
    assert_eq!(a.list[0].rarity, 75.0);
    assert!(a.list[1].image.ends_with("124_lock.png"));
}

#[test]
fn retroachievements_finds_the_game() {
    use crate::extras::{parse_ra_games, ra_match};
    let v = serde_json::json!([
        {"ID": 1, "Title": "Crash Bandicoot"}, {"ID": 2, "Title": "Crash Bandicoot 2: Cortex Strikes Back"},
        {"ID": 3, "Title": "~Hack~ Crash Bandicoot"}, {"ID": 4, "Title": "Pokemon Ruby Version | Pokemon Sapphire Version"}
    ]);
    let l = parse_ra_games(&v);
    assert_eq!(l.len(), 3);
    assert_eq!(ra_match("Crash Bandicoot", &l), Some(1));
    assert_eq!(ra_match("Crash Bandicoot 2 - Cortex Strikes Back (USA)", &l), Some(2));
    assert_eq!(ra_match("Pokemon Sapphire Version", &l), Some(4));
    assert_eq!(ra_match("Tetris", &l), None);
}

#[test]
fn new_achievements_only_once() {
    use crate::extras::{newly_unlocked, Achievement};
    let a = |id: &str, at: i64| Achievement { id: id.into(), achieved: at > 0, unlocked_at: at, ..Default::default() };
    let mut seen = None;
    assert!(newly_unlocked(&mut seen, &[a("old", 50), a("x", 0)], 100).is_empty());
    let got = newly_unlocked(&mut seen, &[a("old", 50), a("x", 120)], 100);
    assert_eq!(got.len(), 1);
    assert!(newly_unlocked(&mut seen, &[a("old", 50), a("x", 120)], 100).is_empty());
}

#[cfg(windows)]
#[test]
fn kids_lock_keys() {
    use crate::kiosk::blocked;
    assert!(blocked(0x5B, false, false)); // Windows
    assert!(blocked(0x09, true, false)); // Alt+Tab
    assert!(blocked(0x73, true, false)); // Alt+F4
    assert!(blocked(0x1B, false, true)); // Ctrl+Esc
    assert!(!blocked(0x09, false, false) && !blocked(0x1B, false, false) && !blocked(0x73, false, false));
}

#[test]
fn wrap_split_finds_the_spine() {
    let (front, spine) = crate::art::wrap_split(2000, 1080);
    assert_eq!((front, spine), (949, 102));
    assert_eq!(front * 2 + spine, 2000);
}

#[test]
fn gametdb_ids_and_links() {
    use crate::wraps::{opl_url, parse_titles, read_rom_id, regions};
    let t = parse_titles("TITLES = https://www.gametdb.com (type: Switch)\r\nAAAAA = The Legend of Zelda: Breath of the Wild\r\n");
    assert_eq!(t, vec![("AAAAA".to_string(), "The Legend of Zelda: Breath of the Wild".to_string())]);
    assert_eq!(regions("wii", "RMGP01")[0], "EN");
    assert_eq!(regions("ps3", "BLUS30443")[0], "US");
    assert!(opl_url("ps2", "SLUS-21583", "LAB").unwrap().ends_with("PS2%2FSLUS_215.83%2FSLUS_215.83_LAB.png"));
    assert!(opl_url("ps2", "", "LAB").is_none());
    let mut img = vec![0u8; 0x240];
    img[0x200..0x206].copy_from_slice(b"RMGE01");
    img[0x218..0x21c].copy_from_slice(&[0x5D, 0x1C, 0x9E, 0xA3]);
    let p = std::env::temp_dir().join("arcade-id-test.wbfs");
    std::fs::write(&p, &img).unwrap();
    let id = read_rom_id(&p, "wii");
    let _ = std::fs::remove_file(&p);
    assert_eq!(id.as_deref(), Some("RMGE01"));
}

/// Real downloads: one game per kind of source.
#[test]
#[ignore]
fn live_full_covers() {
    for (title, platform, serial) in [
        ("Demon's Souls", "ps3", "BLUS30443"), ("The Legend of Zelda: Breath of the Wild", "switch", ""),
        ("Super Mario Galaxy", "wii", ""), ("Animal Crossing: Wild World", "nds", ""),
        ("Crash of the Titans", "ps2", "SLUS-21583"), ("God of War II", "ps2", ""), ("Halo 3", "x360", ""), ("Super Smash Bros. Melee", "gamecube", ""),
    ] {
        let g = crate::models::Game { title: title.into(), platform: platform.into(), serial: serial.into(), ..Default::default() };
        let t = std::time::Instant::now();
        let o = crate::wraps::options(&g, None, 0, None).unwrap();
        println!("{platform} {title} ({:.1}s, {}): {}", t.elapsed().as_secs_f32(), o.len(), o.iter().map(|x| x.url.as_str()).take(2).collect::<Vec<_>>().join("\n    "));
        assert!(!o.is_empty(), "{title}");
    }
}

#[test]
fn steam_librarycache_achievements() {
    let text = r#"[["friends",{}],["achievements",{"version":2,"data":{
        "vecHighlight":[{"strID":"A","strName":"First","strDescription":"d","strImage":"https://x/a.jpg","bAchieved":true,"rtUnlocked":1700000500,"flAchieved":50.5}],
        "vecUnachieved":[{"strID":"B","strName":"Second","strDescription":"","strImage":"","bAchieved":false,"rtUnlocked":0,"flAchieved":10},
                         {"strID":"C","strName":"Third","strDescription":"","strImage":"","bAchieved":false,"rtUnlocked":0,"flAchieved":30}],
        "vecAchievedHidden":[],"nTotal":10,"nAchieved":1}}]]"#;
    let a = crate::extras::parse_steam_librarycache(text).unwrap();
    assert_eq!((a.total, a.achieved), (10, 1));
    let ids: Vec<&str> = a.list.iter().map(|x| x.id.as_str()).collect();
    assert_eq!(ids, ["A", "C", "B"]); // unlocked first, then the most common locked
    assert!(a.list[0].achieved && a.list[0].unlocked_at == 1700000500);
    // No achievements: nothing to show.
    assert!(crate::extras::parse_steam_librarycache(r#"[["achievements",{"data":{"nTotal":0,"nAchieved":0}}]]"#).is_none());
}

/// Reads this PC's real Steam data (run by hand: cargo test -- --ignored real_steam).
#[test]
#[ignore]
fn real_steam_extras() {
    let x = crate::extras::for_game("steam", "1293830");
    println!("{x:?}");
}

/// The real keyboard hook: the Windows key is swallowed while locked and
/// works again after (run by hand; presses keys for a moment).
#[cfg(windows)]
#[test]
#[ignore]
fn live_kiosk_keys() {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
    let tap = || unsafe {
        let ms = |n| std::thread::sleep(std::time::Duration::from_millis(n));
        keybd_event(VK_LWIN as u8, 0, KEYEVENTF_EXTENDEDKEY, 0);
        ms(80);
        let down = GetAsyncKeyState(VK_LWIN as i32) as u16 & 0x8000 != 0;
        // An unused key in between keeps the Start menu closed.
        keybd_event(0xE8, 0, 0, 0);
        keybd_event(0xE8, 0, KEYEVENTF_KEYUP, 0);
        keybd_event(VK_LWIN as u8, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, 0);
        ms(80);
        down
    };
    assert!(tap(), "works before");
    crate::kiosk::set(true);
    let locked = tap();
    crate::kiosk::set(false);
    std::thread::sleep(std::time::Duration::from_millis(200));
    assert!(!locked, "blocked while locked");
    assert!(tap(), "works after");
}

#[test]
fn automatic_art_is_the_same_game_only() {
    use crate::art::{plain_title, same_game};
    for (a, b) in [
        ("Red Dead Redemption 2", "Red Dead Redemption II"),
        ("Grand Theft Auto V Legacy", "Grand Theft Auto V"),
        ("The Witcher® 3: Wild Hunt - Game of the Year Edition", "The Witcher 3: Wild Hunt"),
        ("Tom Clancy's Rainbow Six® Siege", "Rainbow Six Siege"),
        ("DEATH STRANDING DIRECTOR'S CUT", "Death Stranding"),
        ("Legend of Zelda, The - Breath of the Wild (USA)", "The Legend of Zelda: Breath of the Wild"),
        ("Pokemon Platinum", "Pokémon Platinum"),
        ("Minecraft for Windows", "Minecraft"),
        ("Minecraft for Windows", "Minecraft: PlayStation 4 Edition"),
        ("Ratchet & Clank", "Ratchet and Clank"),
        ("Skyrim Special Edition", "Skyrim"),
        ("Assassin’s Creed IV Black Flag", "Assassin's Creed IV: Black Flag"),
        ("The Legend of Zelda: Tears of the Kingdom", "The Legend of Zelda: Tears of the Kingdom: Nintendo Switch 2 Edition"),
        ("Kirby and the Forgotten Land", "Kirby and the Forgotten Land: Nintendo Switch 2 Edition + Star-Crossed World"),
        ("Hollow Knight: Silksong (USA)", "Hollow Knight: Silksong – Nintendo Switch 2 Edition (Europe)"),
        ("Minecraft", "Minecraft: Nintendo Switch Edition"),
    ] {
        assert!(same_game(a, b), "{a} = {b}");
    }
    for (a, b) in [
        ("Call of Duty", "Call of Duty: Black Ops"),
        ("God of War", "God of War Ragnarök"),
        ("Red Dead Redemption 2", "Red Dead Redemption"),
        ("Halo", "Halo Wars"),
        ("Portal", "Portal Knights"),
        ("", "Anything"),
        ("Resident Evil 4 (2005)", "Resident Evil 4"),
        ("STAR WARS Battlefront II (Classic, 2005)", "Star Wars Battlefront II"),
        ("Dead Space (2008)", "Dead Space"),
        ("Tomb Raider: Anniversary", "Tomb Raider"),
        ("Mortal Kombat Gold", "Mortal Kombat"),
        ("Xenoblade Chronicles 2", "Xenoblade Chronicles 3: Nintendo Switch 2 Edition"),
        ("Super Mario Party Jamboree", "Super Mario Party: Nintendo Switch 2 Edition"),
        ("Zelda", "Zelda: Nintendo Switch 2 Edition Upgrade Pack"),
    ] {
        assert!(!same_game(a, b), "{a} != {b}");
    }
    assert_eq!(plain_title("Minecraft for Windows"), "Minecraft");
    assert_eq!(plain_title("Cyberpunk 2077: Ultimate Edition"), "Cyberpunk 2077");
    assert_eq!(plain_title("Metroid Prime 4: Beyond – Nintendo Switch 2 Edition"), "Metroid Prime 4: Beyond");
    // The console's number is not a sequel's: the search keeps these as well.
    assert_eq!(crate::art::similarity("Metroid Prime 4: Beyond", "Metroid Prime 4: Beyond: Nintendo Switch 2 Edition"), 1.0);
}

#[test]
fn switch_2_is_a_console_of_its_own() {
    use crate::launchbox::{platform_code, platform_name};
    assert_eq!((platform_code("Nintendo Switch 2"), platform_code("Nintendo Switch")), (Some("switch2"), Some("switch")));
    assert_eq!((platform_name("switch2"), platform_name("steam")), (Some("Nintendo Switch 2"), None));
    let g = crate::models::Game { platform: "switch2".into(), ..Default::default() };
    assert!(!crate::contents::on_disc(&g));
    // Its games come on a card: no other console's disc is shown for it.
    assert_eq!(crate::contents::where_to_look("switch2", "pc"), ["switch2", "pc"]);
    assert_eq!(crate::discord::platform_label("switch2"), "Nintendo Switch 2");
}

#[test]
fn names_on_a_page_are_read_whole() {
    use crate::launchbox::unescape;
    assert_eq!(unescape(" Kirby and the Forgotten Land: Nintendo Switch 2 Edition &#x2B; Star-Crossed World "), "Kirby and the Forgotten Land: Nintendo Switch 2 Edition + Star-Crossed World");
    assert_eq!(unescape("Pok&#xE9;mon &amp; Tom Clancy&#39;s &quot;X&quot;"), "Pokémon & Tom Clancy's \"X\"");
    assert_eq!(unescape("a &# b &#zz; c &#x110000; d"), "a &# b &#zz; c &#x110000; d");
}

#[test]
fn a_picked_front_brings_its_box() {
    use crate::wraps::{box_console, picked_front, picked_origin, set_url};
    let scan = "https://images.launchbox-app.com/f.jpg";
    let sw2 = set_url(scan, "s", "b", "Nintendo Switch 2");
    // A PC game in no console's box: the whole Switch 2 box comes.
    let p = picked_front(&sw2, "pc", "pc");
    assert_eq!((p.url, p.origin.as_str(), p.moves), (scan, "wrap:Nintendo Switch 2", Some(("switch2", "s", "b"))));
    assert_eq!(box_console(&p.origin), "switch2");
    assert!(crate::covers::is_box_scan(&p.origin));
    // Another front of the box it is in: the sides stay.
    assert_eq!(picked_front(&sw2, "pc", "switch2").moves, None);
    // The game's own console needs no note of it.
    assert_eq!(picked_front(&sw2, "switch2", "switch2").origin, scan);
    // A plain picture in that box is no scan: the app draws the box's strip.
    let p = picked_front("set|https://cdn.cloudflare.steamstatic.com/a.jpg|||Nintendo Switch 2", "pc", "ps5");
    assert_eq!((p.origin.as_str(), p.moves), ("art:Nintendo Switch 2", Some(("switch2", "", ""))));
    assert!(box_console(&p.origin) == "switch2" && !crate::covers::is_box_scan(&p.origin));
    // Any other address stays as it is.
    let p = picked_front("https://x/y.png", "pc", "ps5");
    assert_eq!((p.url, p.origin.as_str(), p.moves), ("https://x/y.png", "https://x/y.png", None));
    // A single full scan of another console.
    assert_eq!(picked_origin("full|https://art.gametdb.com/a.jpg|Nintendo Switch", "pc"), "wrap:Nintendo Switch");
    assert_eq!(picked_origin("https://art.gametdb.com/a.jpg", "switch"), "wrap");
}

/// The sides the user gave a box are put away when the game goes into another
/// console's, and are back when it is.
#[test]
fn the_users_sides_wait_for_their_box() {
    use crate::wraps::move_sides;
    let dir = std::env::temp_dir().join(format!("zeroraf_sides_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let put = |name: &str, text: &str| std::fs::write(dir.join(name), text).unwrap();
    let read = |name: &str| std::fs::read_to_string(dir.join(name)).ok();
    put("6.jpg", "my back"); put("6_spine.jpg", "my spine"); put("6.user", "");
    put("61.jpg", "another game's");
    assert!(!move_sides(&dir, 6, "ps4", "switch2")); // nothing of the user's there yet
    assert_eq!((read("6.jpg"), read("6_spine.jpg"), read("6.user")), (None, None, None));
    // Sides found for the new box are not the user's: they give way.
    put("6_spine.jpg", "found");
    assert!(move_sides(&dir, 6, "switch2", "ps4"));
    assert_eq!((read("6.jpg").as_deref(), read("6_spine.jpg").as_deref(), read("6.user").as_deref()), (Some("my back"), Some("my spine"), Some("")));
    assert_eq!(read("61.jpg").as_deref(), Some("another game's"));
    // A side the user removed is still removed.
    std::fs::remove_file(dir.join("6.jpg")).unwrap();
    assert!(!move_sides(&dir, 6, "ps4", "ps5"));
    put("6.jpg", "found");
    assert!(move_sides(&dir, 6, "ps5", "ps4"));
    assert_eq!((read("6.jpg"), read("6_spine.jpg").as_deref()), (None, Some("my spine")));
    let _ = std::fs::remove_dir_all(&dir);
}

/// Two finds at the same time: the second does not take the first one's place.
#[test]
fn a_cover_found_online_stays() {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    conn.execute_batch("CREATE TABLE games(id INTEGER, cover_source TEXT, cover_origin TEXT);
        INSERT INTO games VALUES (1,'online','wrap:Nintendo Switch 2'), (2,'none',''), (3,'online','art:Nintendo Switch 2'), (4,'online','https://x/steam.jpg');").unwrap();
    let comes = |id: i64, source: &str| crate::covers::apply(&conn, id, b"no picture", source, "https://x/store.jpg", false);
    assert_eq!(comes(1, "online"), Ok(false));
    assert!(comes(2, "online").is_err()); // (taken, and only then found to be no picture)
    // The store's own picture on the next scan: not over a box, nor over a picture put into one.
    assert_eq!((comes(1, "local"), comes(3, "local")), (Ok(false), Ok(false)));
    assert!(comes(4, "local").is_err());
}

/// A game moved in and out of a Switch 2 box (real lookups).
#[test]
#[ignore]
fn live_covers_follow_the_box() {
    use crate::wraps::{suited, Wrap};
    // Title, platform, box chosen, origin of its cover before -> origin after.
    let cases = [
        ("Cyberpunk 2077", "pc", "switch2", "wrap:Sony Playstation 5", "wrap:Nintendo Switch 2"),
        ("Split Fiction", "pc", "switch2", "", "wrap:Nintendo Switch 2"), // (only its front is there)
        ("Half-Life 2", "pc", "switch2", "wrap:Microsoft Xbox", "art:Nintendo Switch 2"),
        ("Cyberpunk 2077", "pc", "", "wrap:Nintendo Switch 2", "wrap:Sony Playstation"),
        ("Stardew Valley", "pc", "ps5", "art:Nintendo Switch 2", "wrap:"),
        ("Portal 2", "switch2", "", "wrap:Sony Playstation 3", "https://cdn.cloudflare.steamstatic.com/"),
        ("Mario Kart World", "switch2", "", "", "wrap"),
        ("God of War II", "ps1", "", "https://x/ps2.jpg", "none"), // nothing there: its own cover stays
    ];
    std::thread::scope(|s| {
        for (title, platform, box_case, from, want) in cases {
            s.spawn(move || {
                let g = crate::models::Game { title: title.into(), platform: platform.into(), box_case: box_case.into(), source: "manual".into(), ..Default::default() };
                let got = suited(&g, from, "");
                let sides = match &got { Some((Wrap::Set { spine, back, .. }, _)) => format!("spine {} back {}", spine.is_some(), back.is_some()), Some(_) => "full".into(), None => String::new() };
                let origin = got.map_or("none".to_string(), |(_, o)| o);
                println!("{title} on {platform} in [{box_case}] from [{from}] -> {origin} ({sides})");
                assert!(origin.starts_with(want), "{title}: {origin}");
            });
        }
    });
}

/// Real lookups on LaunchBox: `cargo test --lib live_switch_2 -- --ignored --nocapture`
#[test]
#[ignore]
fn live_switch_2() {
    let g = |title: &str, platform: &str| crate::models::Game { title: title.into(), platform: platform.into(), source: "manual".into(), ..Default::default() };
    let show = |u: &str| u.replace("https://images.launchbox-app.com/", "");
    for t in ["Mario Kart World", "Donkey Kong Bananza", "The Legend of Zelda: Tears of the Kingdom", "Kirby and the Forgotten Land", "Cyberpunk 2077", "Hogwarts Legacy", "Split Fiction"] {
        // On the console: found without asking. On PC: picked from the list of that console.
        let own = crate::wraps::own_set(&g(t, "switch2")).map(|o| show(&o.url));
        let picker = crate::wraps::options(&g(t, "pc"), None, 0, Some("switch2")).unwrap_or_default();
        let fronts = crate::art::options(&g(t, "pc"), crate::art::Kind::Cover, "", None, 0, Some("switch2")).unwrap_or_default();
        println!("{t}\n   own: {own:?}\n   full: {:?}\n   fronts: {:?}", picker.iter().map(|o| &o.source).take(3).collect::<Vec<_>>(), fronts.iter().map(|o| &o.source).take(4).collect::<Vec<_>>());
        assert!(picker.iter().chain(&fronts).filter(|o| o.source.contains(" · ")).all(|o| o.source.ends_with("Nintendo Switch 2")));
    }
}

#[test]
fn pc_games_take_playstation_then_xbox() {
    let g = |id: &str, title: &str, platform: &str| crate::launchbox::LbGame { id: id.into(), title: title.into(), platform: platform.into() };
    let order = |t: &str, l| crate::launchbox::sort_consoles(t, l).into_iter().map(|g| g.id).collect::<Vec<_>>();
    let l = vec![
        g("xone", "Red Dead Redemption II", "Microsoft Xbox One"), g("win", "Red Dead Redemption 2", "Windows"),
        g("ps4", "Red Dead Redemption II", "Sony Playstation 4"), g("other", "Red Dead Redemption", "Sony Playstation 4"),
    ];
    assert_eq!(order("Red Dead Redemption 2", l), ["ps4", "xone"]);
    // Only on Xbox; and only on PC: nothing.
    assert_eq!(order("Halo Infinite", vec![g("x", "Halo Infinite", "Microsoft Xbox Series X/S"), g("w", "Halo Infinite", "Windows")]), ["x"]);
    assert!(order("Valorant", vec![g("w", "Valorant", "Windows"), g("v", "Valor", "Sony Playstation 4")]).is_empty());
    // The original keeps the original's box, even on an older console.
    let l = vec![g("de", "Mafia II: Definitive Edition", "Sony Playstation 4"), g("og", "Mafia II", "Sony Playstation 3")];
    assert_eq!(order("Mafia II", l), ["og", "de"]);
}

#[test]
#[ignore]
fn live_pc_boxes() {
    for t in [
        "Red Dead Redemption 2", "Grand Theft Auto V Legacy", "Cyberpunk 2077", "ELDEN RING", "Marvel's Spider-Man Remastered", "Forza Horizon 5",
        "Halo Infinite", "Call of Duty®", "The Witcher 3: Wild Hunt", "Minecraft for Windows", "Forza Horizon 4", "Counter-Strike 2", "VALORANT", "God of War", "EA SPORTS FC™ 25", "Fortnite",
    ] {
        match crate::wraps::console_box(t) {
            Ok(Some((o, c))) => println!("{t} -> {c}: {} | {}", o.source, o.url.replace("https://images.launchbox-app.com/", "")),
            r => println!("{t} -> none {:?}", r.err()),
        }
    }
}

#[test]
fn the_users_box_is_never_touched() {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    conn.execute_batch(
        "CREATE TABLE games(id INTEGER, cover_source TEXT, cover_origin TEXT);
         INSERT INTO games VALUES (900001,'user','paste|1'), (900002,'user','cleared'), (900003,'folder','x'),
         (900004,'none',''), (900005,'local','x'), (900006,'online','x');",
    )
    .unwrap();
    let own = |id| crate::wraps::users_box(&conn, id);
    assert!(own(900001) && own(900002) && own(900003), "chosen, removed, covers folder");
    assert!(!own(900004) && !own(900005) && !own(900006), "automatic ones may be improved");
}

/// 1.2.0: the old default background moves to the logo once; a choice stays.
#[test]
fn logo_background_once() {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    conn.execute_batch("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)").unwrap();
    let mut s = crate::models::Settings { home_bg: "image".into(), ..Default::default() };
    crate::db::save_settings(&conn, &s).unwrap();
    crate::db::logo_background(&conn);
    assert_eq!(crate::db::get_settings(&conn).home_bg, "image");
    conn.execute("DELETE FROM settings WHERE key='home_rev'", []).unwrap();
    s.home_bg = "game".into();
    s.home_bg_dim = 0.75;
    crate::db::save_settings(&conn, &s).unwrap();
    crate::db::logo_background(&conn);
    let now = crate::db::get_settings(&conn);
    assert_eq!((now.home_bg.as_str(), now.home_bg_dim), ("logo", 0.75));
    // Going back to the game's picture later is the user's choice.
    crate::db::save_settings(&conn, &s).unwrap();
    crate::db::logo_background(&conn);
    assert_eq!(crate::db::get_settings(&conn).home_bg, "game");
}

/// Reads the real screens' HDR state (changes nothing).
#[test]
#[ignore]
fn live_hdr_state() {
    println!("{:?}", crate::hdr::state());
}

#[test]
fn telegram_links_open_in_the_app() {
    use crate::commands::telegram_app_link as f;
    assert_eq!(f("https://t.me/V3VNL").as_deref(), Some("tg://resolve?domain=V3VNL"));
    assert_eq!(f("https://t.me/V3VNL?text=a%20b%26c").as_deref(), Some("tg://resolve?domain=V3VNL&text=a%20b%26c"));
    assert_eq!(f("https://t.me/a/b"), None);
    assert_eq!(f("https://example.com/V3VNL"), None);
}

/// Opens a long local address in the default browser and checks that all of it
/// arrives. Run by hand: cargo test --lib -- --ignored long_links_arrive
#[test]
#[ignore]
fn long_links_arrive_whole() {
    use std::io::{Read, Write};
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let path = format!("/?text={}", "%D8%A7".repeat(310));
    let url = format!("http://{}{path}", server.local_addr().unwrap());
    crate::launcher::open_link(&url).unwrap();
    let (mut s, _) = server.accept().unwrap();
    let mut buf = [0u8; 8192];
    let n = s.read(&mut buf).unwrap();
    let page = "<title>OK</title>OK";
    let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}", page.len());
    let got = String::from_utf8_lossy(&buf[..n]).to_string();
    println!("link of {} characters", url.len());
    assert!(got.starts_with(&format!("GET {path} ")), "{}", &got[..200.min(got.len())]);
}

#[test]
fn discs_and_carts_are_read_but_not_fan_made_ones() {
    use crate::launchbox::ImgKind::*;
    let a = |t: &str| format!(r#"<a href="https://images.launchbox-app.com/x.png" data-title="Halo 2 - {t}">"#);
    let html = ["Disc Image (Japan)", "Cart - Front Image (World)", "Fanart - Cart - Front Image", "Fanart - Disc Image", "Cart - 3D Image"].map(a).concat();
    assert_eq!(crate::launchbox::parse_images(&html).iter().map(|x| x.kind).collect::<Vec<_>>(), vec![Disc, Cart]);
}

#[test]
fn about_page_is_read() {
    let html = r#"<script type="application/json" id="__NUXT_DATA__">[{"x":1},{"overview":2,"gameDevelopers":3,"gamePublishers":3,"gameGenres":6,"maxPlayers":9,"releaseDate":10,"esrbName":11},"A hero &amp; a sword.",[4],{"name":5,"key":9},"Studio One",[7],{"name":8},"Action",2,"2004-11-09",null]</script>"#;
    let a = crate::launchbox::parse_about(html).unwrap();
    assert_eq!((a.overview.as_str(), a.developer.as_str(), a.players.as_str(), a.released.as_str()), ("A hero & a sword.", "Studio One", "2", "2004-11-09"));
    assert_eq!(a.genres, vec!["Action"]);
    assert_eq!(a.rating, "");
}

#[test]
fn manuals_match_the_game_and_its_console() {
    use crate::contents::{manual_rank, Found};
    let f = |id: &str, title: &str, shelf: &str| Found { id: id.into(), title: title.into(), shelves: vec![shelf.into(), "consolemanuals".into()] };
    let r = |t: &str, p: &str, x: &Found| manual_rank(t, p, x);
    let vc = f("ps2_Grand_Theft_Auto-_Vice_City_USA", "Grand Theft Auto Vice City (USA)", "ps2-kirklands-manual-labor");
    assert!(r("Grand Theft Auto: Vice City", "ps2", &vc).is_some());
    assert!(r("Grand Theft Auto: Vice City", "xboxog", &vc).is_none());
    let stories = f("ps2_Grand_Theft_Auto-_Vice_City_Stories_USA", "Grand Theft Auto Vice City Stories (USA)", "ps2-kirklands-manual-labor");
    assert!(r("Grand Theft Auto: Vice City", "ps2", &stories).is_none());
    let xb = f("xboxmanual_Grand_Theft_Auto_Vice_City", "XBOX Manual: Grand Theft Auto - Vice City", "xboxmanuals");
    assert!(r("Grand Theft Auto: Vice City", "xboxog", &xb).is_some());
    let cb = f("crash-bandicoot-playstation-manual", "Crash Bandicoot PlayStation Manual", "playstationmanuals");
    assert!(r("Crash Bandicoot", "ps1", &cb).is_some());
    assert!(r("Crash Bandicoot 2", "ps1", &cb).is_none());
    // The American copy comes before the Japanese one.
    let jp = f("gta-vc-jp", "Grand Theft Auto Vice City (Japanese, PlayStation 2)", "sonyplaystation2manuals");
    assert!(r("Grand Theft Auto: Vice City", "ps2", &vc) < r("Grand Theft Auto: Vice City", "ps2", &jp));
}

#[test]
fn booklets_to_choose_from_put_this_game_first() {
    use crate::contents::{in_order, is_item, Found};
    let f = |id: &str, title: &str, shelf: &str| Found { id: id.into(), title: title.into(), shelves: vec![shelf.into()] };
    let got = in_order("Half-Life", "ps2", vec![
        f("of", "Half Life Opposing Force Manual", "gamemanuals"),
        f("pc", "Half Life Manual", "gamemanuals"),
        f("ps2", "Half-Life PS2 Manual", "sonyplaystation2manuals"),
    ]);
    assert_eq!(got.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), ["ps2", "pc", "of"]);
    assert!(is_item("ps2_God_of_War-II.USA"));
    assert!(!is_item("../x") && !is_item("a/b") && !is_item("") && !is_item("a?b"));
}

/// Live (network), in a folder of its own: choose a scan, the app's booklet, automatic again.
#[test]
#[ignore]
fn choose_booklet_live() {
    use crate::contents::{booklet, choices, choose};
    let g = |title: &str, platform: &str| crate::models::Game { id: 990077, title: title.into(), platform: platform.into(), ..Default::default() };
    for (t, p) in [("Crash Bandicoot", "ps1"), ("Half-Life", "pc"), ("Minecraft", "pc"), ("Forza Horizon 4", "x360"), ("Grand Theft Auto: San Andreas", "ps2")] {
        let c = choices(&g(t, p), None).unwrap();
        println!("{t} [{p}] {}: {:?}", c.len(), c.iter().take(6).map(|o| &o.source).collect::<Vec<_>>());
    }
    let game = g("Half-Life", "pc");
    choose(game.id, Some("Half-Life_Manual")).unwrap();
    let m = booklet(&game, false).manual.expect("shown even with looking online off");
    println!("{m:?}");
    assert!(std::path::Path::new(m.cover.as_deref().unwrap()).is_file());
    choose(game.id, Some("made")).unwrap();
    assert!(booklet(&game, false).manual.is_none());
    choose(game.id, None).unwrap();
}

#[test]
fn a_flat_disc_picture_becomes_a_round_disc_with_a_hole() {
    let img = image::DynamicImage::ImageRgb8(image::RgbImage::from_pixel(600, 400, image::Rgb([200, 30, 30])));
    let (cut, d) = crate::art::disc_picture(&img, true);
    let d = d.to_rgba8();
    assert!(cut && d.dimensions() == (400, 400));
    let a = |x, y| d.get_pixel(x, y).0[3];
    assert_eq!((a(0, 0), a(200, 200), a(200, 60)), (0, 0, 255));
    // A flat picture for a cartridge stays whole: it is the label.
    assert!(!crate::art::disc_picture(&img, false).0);
}

#[test]
fn the_console_of_a_worn_box_is_known() {
    use crate::wraps::{box_console, picked_origin};
    assert_eq!(box_console("wrap:Sony Playstation 4"), "ps4");
    assert_eq!(box_console("wrap"), "");
    assert_eq!(picked_origin("set|a|b|c|Sony Playstation 4", "pc"), "wrap:Sony Playstation 4");
    assert_eq!(picked_origin("set|a|b|c|Sony Playstation 2", "ps2"), "wrap");
    assert_eq!(picked_origin("https://x/y.png", "pc"), "wrap");
}

#[test]
fn a_game_is_looked_for_on_consoles_of_its_time() {
    use crate::contents::where_to_look;
    assert_eq!(where_to_look("ps1", "ps1"), ["ps1"]);
    assert_eq!(where_to_look("snes", "pc"), ["snes", "pc"]);
    let xbox = where_to_look("x360", "x360");
    assert_eq!(xbox[..3], ["x360", "xone", "xseries"]);
    assert_eq!(where_to_look("ps4", "pc")[..3], ["ps4", "pc", "ps5"]);
    assert_eq!(where_to_look("pc", "pc")[..2], ["pc", "ps4"]);
}

#[test]
fn the_strip_tells_the_console() {
    let art = |x: u32, y: u32| image::Rgb([(x * 7 % 250) as u8, (y * 5 % 250) as u8, 90]);
    let with = |c: [u8; 3]| image::RgbImage::from_fn(400, 500, |x, y| if y < 45 { image::Rgb(if x < 90 { [255; 3] } else { c }) } else { art(x, y) });
    assert_eq!(crate::wraps::strip_console(&with([0, 92, 185])), Some("ps4"));
    assert_eq!(crate::wraps::strip_console(&with([16, 124, 16])), Some("xone"));
    assert_eq!(crate::wraps::strip_console(&with([245, 245, 245])), None);
}

#[test]
fn scanner_bars_are_cut_from_a_manual_cover() {
    let page = |x: u32, y: u32| image::Rgb([(x * 7 % 250) as u8, (y * 5 % 250) as u8, 90]);
    let barred = image::RgbImage::from_fn(700, 500, |x, y| if (180..520).contains(&x) { page(x, y) } else { image::Rgb([0, 0, 0]) });
    assert_eq!(crate::contents::trim_bars(&barred).dimensions(), (340, 500));
    let full = image::RgbImage::from_fn(700, 500, page);
    assert_eq!(crate::contents::trim_bars(&full).dimensions(), (700, 500));
}

/// Live lookup (network): `cargo test --lib box_contents_live -- --ignored --nocapture`
#[test]
#[ignore]
fn box_contents_live() {
    for (t, p) in [("God of War II", "ps2"), ("Crash Bandicoot", "ps1"), ("Halo 3", "x360"), ("Halo 2", "xboxog"), ("Super Mario World", "snes"), ("Metroid Prime", "gamecube"), ("Gran Turismo 4", "ps2"), ("Resident Evil 4", "ps2"), ("The Legend of Zelda: Ocarina of Time", "n64"), ("Uncharted 2: Among Thieves", "ps3")] {
        let mut found = crate::contents::find_manual(t, p);
        if let Ok(Some(m)) = &mut found {
            let front = std::env::temp_dir().join("lbt").join(format!("front_{p}_{}.jpg", t.len()));
            if let Err(e) = crate::contents::look_at(m, &front) {
                println!("  look_at: {e}");
            }
        }
        println!("{t} [{p}] -> {found:?}");
    }
}
