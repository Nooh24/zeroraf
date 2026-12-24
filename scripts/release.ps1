# Builds a signed ARCADE N&H (formerly ZERORAF) installer and writes latest.json next to it.
# Usage (from the project folder):  .\scripts\release.ps1 -Notes "What's new"
# Output: dist-installers\ARCADE-NH_<ver>_x64-setup.exe, .sig and latest.json,
# ready to attach to a GitHub release tagged v<ver>.
param([string]$Notes = "")

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

$key = Join-Path $root ".tauri-keys\zeroraf-updater.key"
if (-not (Test-Path $key)) { throw "Signing key not found: $key" }

$conf = Get-Content "src-tauri\tauri.conf.json" -Raw | ConvertFrom-Json
$ver = $conf.version
$name = $conf.productName
Write-Host "Building $name $ver ..."

$env:TAURI_SIGNING_PRIVATE_KEY = $key
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""
# tauri prints progress on stderr; don't let PowerShell treat that as an error.
$ErrorActionPreference = "Continue"
npx tauri build
if ($LASTEXITCODE -ne 0) { throw "tauri build failed" }
$ErrorActionPreference = "Stop"

$target = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { Join-Path $root "src-tauri\target" }
$bundle = Join-Path $target "release\bundle\nsis"
$exe = "${name}_${ver}_x64-setup.exe"
# Published under the app's shown name. The installer itself keeps the
# ZERORAF product name (install folder, registry keys), so updates replace
# the installed copy instead of adding a second one. No spaces or "&" in the
# file name: GitHub would rename the asset and the update link would break.
$pub = "ARCADE-NH_${ver}_x64-setup.exe"

$out = Join-Path $root "dist-installers"
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item (Join-Path $bundle $exe) (Join-Path $out $pub) -Force
Copy-Item (Join-Path $bundle "$exe.sig") (Join-Path $out "$pub.sig") -Force

$sig = (Get-Content (Join-Path $out "$pub.sig") -Raw).Trim()
$latest = [ordered]@{
  version   = $ver
  notes     = $Notes
  pub_date  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  platforms = [ordered]@{
    "windows-x86_64" = [ordered]@{
      signature = $sig
      url       = "https://github.com/Nooh24/zeroraf/releases/download/v$ver/$pub"
    }
  }
}
$json = $latest | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText((Join-Path $out "latest.json"), $json, (New-Object Text.UTF8Encoding $false))

Write-Host ""
Write-Host "Done. Create a GitHub release tagged v$ver and attach:"
Write-Host "  $out\$pub"
Write-Host "  $out\latest.json"
