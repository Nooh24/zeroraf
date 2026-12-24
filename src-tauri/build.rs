fn main() {
    // The name Windows shows for the program (taskbar, Task Manager, startup
    // apps, file properties). The product name in tauri.conf.json stays ZERORAF
    // because the installer finds the installed copy by it.
    if std::env::var_os("TAURI_CONFIG").is_none() {
        std::env::set_var("TAURI_CONFIG", r#"{"productName":"ARCADE N&H"}"#);
    }
    tauri_build::build()
}
