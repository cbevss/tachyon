# Runs the tests that need administrator rights: a full Checkup scan, every repair with its undo, and the on/off
# test of the changes named in -Tweaks. Everything it changes is put back. Results go to test-results\.
# Usage: powershell -ExecutionPolicy Bypass -File scripts\admin-tests.ps1
param([string]$Tweaks = 'latency.csrss,latency.timers', [switch]$Elevated)
$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $root 'test-results'
New-Item -ItemType Directory -Force $out | Out-Null
$done = Join-Path $out 'done.txt'

if (-not $Elevated) {
  $game = Get-Process -Name RainbowSix*, RocketLeague*, cod, cod_*, ModernWarfare*, VALORANT*, cs2 -ErrorAction SilentlyContinue
  if ($game) { "A game is running: $(@($game.Name) -join ', '). Close it first."; exit 1 }
  Remove-Item $done -ErrorAction SilentlyContinue
  $run = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Tweaks `"$Tweaks`" -Elevated"
  try { Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList $run -ErrorAction Stop }
  catch { "Not started: $($_.Exception.Message)"; exit 2 }
  if (-not (Test-Path $done)) { 'It stopped before the end. See the logs in test-results.'; exit 3 }
  Get-Content $done, (Join-Path $out 'fixes.txt'), (Join-Path $out 'tweaks.txt') -ErrorAction SilentlyContinue
  if (Test-Path (Join-Path $out 'undo-pending.json')) { 'WARNING: a repair was not undone. undo-pending.json says what to put back.' }
  exit 0
}

Set-Location $root
$env:TACHYON_FIXES = '1'; $env:TACHYON_OUT = $out
& node node_modules\vitest\vitest.mjs run tests/fixes.test.ts *> (Join-Path $out 'fixes.log')
$fixes = $LASTEXITCODE
$env:TACHYON_FIXES = ''
$env:TACHYON_ROUNDTRIP = '1'; $env:TACHYON_ONLY = $Tweaks
$env:TACHYON_BACKUP_FILE = Join-Path $out 'tweak-backups.json'; $env:TACHYON_RESULTS = Join-Path $out 'tweaks.txt'
& node node_modules\vitest\vitest.mjs run tests/verify.test.ts *> (Join-Path $out 'tweaks.log')
"fixes and scan: $(if ($fixes) { 'FAILED' } else { 'passed' }); changes on and off: $(if ($LASTEXITCODE) { 'FAILED' } else { 'passed' })" | Out-File $done -Encoding utf8
