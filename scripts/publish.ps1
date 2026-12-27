# Publishes the version that is already built in dist-installers to GitHub,
# after checking it. Opened by "نشر التحديث.cmd" in the project folder.
#   -DryRun   checks everything and shows what it would do; sends nothing.
param([switch]$DryRun, [switch]$NoWindow)

$repo = "Nooh24/zeroraf"
$root = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $root
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

function Read-Json([string]$path) { [IO.File]::ReadAllText((Join-Path $root $path), [Text.Encoding]::UTF8) | ConvertFrom-Json }
# Runs a program; its answer and errors as one text, and whether it worked.
function Invoke-Tool([string]$exe, [string[]]$with) {
  $old = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  $text = (& $exe @with 2>&1 | ForEach-Object { "$_" }) -join "`n"
  $code = $LASTEXITCODE; $ErrorActionPreference = $old
  [pscustomobject]@{ Ok = ($code -eq 0); Text = $text.Trim() }
}
function Stop-With([string]$text) { throw [InvalidOperationException]::new($text) }

function Get-Plan {
  foreach ($t in "git", "gh", "node") { if (-not (Get-Command $t -ErrorAction SilentlyContinue)) { Stop-With "البرنامج $t غير مثبّت على الجهاز." } }
  $ver = (Read-Json "src-tauri\tauri.conf.json").version
  if ((Read-Json "package.json").version -ne $ver) { Stop-With "رقم الإصدار في package.json يختلف عن tauri.conf.json." }
  $cargo = [regex]::Match([IO.File]::ReadAllText((Join-Path $root "src-tauri\Cargo.toml")), '(?m)^version\s*=\s*"([^"]+)"').Groups[1].Value
  if ($cargo -ne $ver) { Stop-With "رقم الإصدار في Cargo.toml يختلف عن tauri.conf.json." }

  $name = "ARCADE-NH_${ver}_x64-setup.exe"
  $files = @("dist-installers\$name", "dist-installers\$name.sig", "dist-installers\latest.json")
  foreach ($f in $files) { if (-not (Test-Path -LiteralPath (Join-Path $root $f))) { Stop-With "الملف $f غير موجود. ابنِ النسخة أولاً." } }
  $latest = Read-Json "dist-installers\latest.json"
  if ($latest.version -ne $ver) { Stop-With "ملف latest.json لنسخة $($latest.version) وليس $ver. ابنِ النسخة من جديد." }
  $sig = [IO.File]::ReadAllText((Join-Path $root "dist-installers\$name.sig")).Trim()
  if ($latest.platforms."windows-x86_64".signature -ne $sig) { Stop-With "التوقيع في latest.json يختلف عن توقيع الملف. ابنِ النسخة من جديد." }
  $check = Invoke-Tool "node" @("scripts/check-signature.mjs", "src-tauri/tauri.conf.json", "dist-installers/latest.json", "dist-installers/$name")
  if (-not $check.Ok) { Stop-With "توقيع المثبّت غير صحيح. لا تنشره.`n$($check.Text)" }

  if ((Invoke-Tool "git" @("branch", "--show-current")).Text -ne "next") { Stop-With "المشروع ليس على الفرع next." }
  $changes = (Invoke-Tool "git" @("status", "--porcelain")).Text
  if ($changes) { Stop-With "فيه تعديلات ما انحفظت في git:`n$changes" }

  if (-not (Invoke-Tool "gh" @("auth", "status", "--hostname", "github.com")).Ok) { Stop-With "ما سجّلت دخولك في GitHub على هذا الجهاز.`n`nافتح Terminal واكتب:`n    gh auth login`nواختر GitHub.com ثم HTTPS ثم Login with a web browser، وبعدها ارجع هنا." }
  $who = (Invoke-Tool "gh" @("api", "user", "--jq", ".login")).Text
  $may = Invoke-Tool "gh" @("api", "repos/$repo", "--jq", ".permissions.push")
  if ($may.Text -ne "true") { Stop-With "الحساب $who ما يقدر ينشر في $repo. سجّل الدخول بحساب Nooh24." }

  $now = Invoke-Tool "gh" @("release", "view", "--repo", $repo, "--json", "tagName", "--jq", ".tagName")
  if (-not $now.Ok) { Stop-With "تعذّر الوصول إلى GitHub. تأكد من الإنترنت.`n$($now.Text)" }
  $online = $now.Text.TrimStart("v")
  if ([version]$ver -le [version]$online) { Stop-With "المنشور الآن هو $online، ونسختك $ver ليست أحدث منه." }

  $f = Invoke-Tool "git" @("fetch", "origin", "main")
  if (-not $f.Ok) { Stop-With "تعذّر الوصول إلى GitHub.`n$($f.Text)" }
  if (-not (Invoke-Tool "git" @("merge-base", "--is-ancestor", "origin/main", "HEAD")).Ok) { Stop-With "في GitHub تعديلات ليست عندك. لا تنشر قبل دمجها." }
  # Nothing secret may go out with the code, nor in an earlier commit of it.
  $sent = (Invoke-Tool "git" @("-c", "core.quotepath=off", "log", "--name-only", "--format=", "origin/main..HEAD")).Text
  if ($sent -match '(?m)(\.key$|\.tauri-keys|(^|/)\.env)') { Stop-With "فيه ملف سري ضمن الملفات اللي بترتفع. لا تنشر:`n$sent" }

  $note = Invoke-Tool "node" @("scripts/release-notes.mjs", $ver)
  if (-not $note.Ok) { Stop-With "ما لقيت ملخص النسخة $ver في changelog.ts." }
  [pscustomobject]@{ Version = $ver; Online = $online; Account = $who; Files = $files; Notes = $note.Text; Installer = $name }
}

function Publish-Plan($p, $say) {
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("arcade-publish-" + [guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory $tmp | Out-Null
  try {
    & $say "أرفع الكود…"
    $r = Invoke-Tool "git" @("push", "origin", "next:main")
    if (-not $r.Ok) { Stop-With "ما ارتفع الكود، وما انتشر شي.`n$($r.Text)" }
    & $say "أرفع المثبّت… (ممكن ياخذ دقايق، والنافذة تبين كأنها معلقة. لا تقفلها)"
    $notes = Join-Path $tmp "notes.md"
    [IO.File]::WriteAllText($notes, $p.Notes, (New-Object Text.UTF8Encoding $false))
    $commit = (Invoke-Tool "git" @("rev-parse", "HEAD")).Text
    $r = Invoke-Tool "gh" (@("release", "create", "v$($p.Version)", "--repo", $repo, "--target", $commit, "--title", "ARCADE N&H $($p.Version)", "--notes-file", $notes, "--latest") + $p.Files)
    if (-not $r.Ok) { Stop-With "ارتفع الكود، لكن ما انتشرت النسخة.`n$($r.Text)" }
    & $say "أتأكد من اللي انتشر…"
    $r = Invoke-Tool "gh" @("release", "download", "v$($p.Version)", "--repo", $repo, "--dir", $tmp, "--pattern", $p.Installer, "--pattern", "latest.json")
    if (-not $r.Ok) { Stop-With "انتشرت النسخة، لكن ما قدرت أتأكد منها.`n$($r.Text)" }
    foreach ($n in $p.Installer, "latest.json") {
      $a = (Get-FileHash -LiteralPath (Join-Path $tmp $n)).Hash; $b = (Get-FileHash -LiteralPath (Join-Path $root "dist-installers\$n")).Hash
      if ($a -ne $b) { Stop-With "الملف المنشور $n يختلف عن ملفك. احذف النسخة من GitHub وانشر من جديد." }
    }
  } finally { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

if ($NoWindow) {
  # For checking from a terminal: never publishes.
  try { Get-Plan | Format-List | Out-String | Write-Output; exit 0 } catch { Write-Output $_.Exception.Message; exit 1 }
}

$form = New-Object Windows.Forms.Form -Property @{ Text = "نشر تحديث ARCADE N&H"; ClientSize = "620,470"; StartPosition = "CenterScreen"; FormBorderStyle = "FixedDialog"; MaximizeBox = $false; RightToLeft = "Yes"; Font = (New-Object Drawing.Font "Segoe UI", 11) }
$box = New-Object Windows.Forms.TextBox -Property @{ Multiline = $true; ReadOnly = $true; ScrollBars = "Vertical"; Location = "16,16"; Size = "588,380"; TabStop = $false; BackColor = "White" }
$go = New-Object Windows.Forms.Button -Property @{ Text = "نشر"; Location = "444,412"; Size = "160,42"; Enabled = $false }
$close = New-Object Windows.Forms.Button -Property @{ Text = "إغلاق"; Location = "16,412"; Size = "160,42" }
$form.Controls.AddRange(@($box, $go, $close))
$say = { param($t) $box.AppendText("$t`r`n"); [Windows.Forms.Application]::DoEvents() }
$script:plan = $null
$close.Add_Click({ $form.Close() })
$form.Add_Shown({
  & $say "أفحص النسخة…`r`n"
  try {
    $script:plan = Get-Plan; $p = $script:plan
    & $say "النسخة الجديدة: $($p.Version)`r`nالمنشورة الآن: $($p.Online)`r`nالحساب: $($p.Account)`r`n`r`nالملخص:`r`n$($p.Notes -replace "`r?`n", "`r`n")`r`n"
    if ($DryRun) { & $say "تجربة فقط: كل شي جاهز، وما راح ينتشر شي." } else { & $say "كل شي جاهز. اضغط «نشر» وتوصل النسخة لكل المستخدمين."; $go.Enabled = $true }
  } catch { & $say "✖ $($_.Exception.Message -replace "`r?`n", "`r`n")" }
})
$go.Add_Click({
  $p = $script:plan
  $sure = [Windows.Forms.MessageBox]::Show($form, "تنشر النسخة $($p.Version) لكل المستخدمين؟", "تأكيد", "YesNo", "Question", "Button2", "RightAlign, RtlReading")
  if ($sure -ne "Yes" -or $DryRun) { return }
  $go.Enabled = $false; $close.Enabled = $false
  try { Publish-Plan $p $say; & $say "`r`n✔ انتشرت النسخة $($p.Version).`r`nhttps://github.com/$repo/releases/latest" }
  catch { & $say "`r`n✖ $($_.Exception.Message -replace "`r?`n", "`r`n")" }
  $close.Enabled = $true
})
[void]$form.ShowDialog()
