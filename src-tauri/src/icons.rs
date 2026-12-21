//! Exe icon extraction (for colouring generated covers). One hidden
//! PowerShell call handles a whole batch through System.Drawing, which keeps
//! this free of fragile GDI code.

use crate::paths;
use std::path::PathBuf;

/// Extract icons for (game id, exe) pairs; returns (game id, png path) for successes.
pub fn extract_icons(items: &[(i64, PathBuf)]) -> Vec<(i64, PathBuf)> {
    if items.is_empty() {
        return vec![];
    }
    let dir = paths::icons_dir();
    let _ = std::fs::create_dir_all(&dir);
    // Pass the list through a temp file to avoid command-line length/quoting issues.
    let list: String = items
        .iter()
        .map(|(id, exe)| format!("{}\t{}\n", exe.display(), dir.join(format!("{id}.png")).display()))
        .collect();
    let list_file = std::env::temp_dir().join(format!("gameshelf_icons_{}.txt", std::process::id()));
    if std::fs::write(&list_file, list).is_err() {
        return vec![];
    }
    let script = format!(
        r#"
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Drawing
Get-Content -LiteralPath '{}' -Encoding UTF8 | ForEach-Object {{
  $p = $_ -split "`t"
  if ($p.Length -eq 2 -and (Test-Path -LiteralPath $p[0])) {{
    $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($p[0])
    if ($icon) {{ $bmp = $icon.ToBitmap(); $bmp.Save($p[1], [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose(); $icon.Dispose() }}
  }}
}}
"#,
        list_file.display().to_string().replace('\'', "''")
    );
    let _ = crate::scanners::xbox::run_powershell(&script);
    let _ = std::fs::remove_file(&list_file);
    items
        .iter()
        .map(|(id, _)| (*id, dir.join(format!("{id}.png"))))
        .filter(|(_, p)| p.is_file())
        .collect()
}
