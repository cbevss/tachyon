// Startup apps, read from the same places Task Manager uses. Enabling/disabling writes the
// StartupApproved flags exactly like Task Manager does, so nothing is deleted.
// Below those: scheduled tasks that run at sign-in or boot, and background services that are not
// part of Windows. Neither shows in Task Manager's Startup tab.
import type { StartupItem } from '@shared/types'
import { ps, psq } from './ps'

const APPROVED = 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved'

const LOCATIONS = [
  { loc: 'HKCU Run', key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', approved: `HKCU\\${APPROVED}\\Run` },
  { loc: 'HKLM Run', key: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run', approved: `HKLM\\${APPROVED}\\Run` },
  {
    loc: 'HKLM Run (32-bit)',
    key: 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run',
    approved: `HKLM\\${APPROVED}\\Run32`
  }
] as const

/** Services Tachyon has switched to start on demand are remembered here, so they stay on the list. */
const HELD = 'HKLM\\SOFTWARE\\Tachyon\\StartupServices'

const FOLDERS = [
  { loc: 'Startup folder', special: 'Startup', approved: `HKCU\\${APPROVED}\\StartupFolder` },
  { loc: 'Common Startup folder', special: 'CommonStartup', approved: `HKLM\\${APPROVED}\\StartupFolder` }
] as const

export async function listStartup(): Promise<StartupItem[]> {
  const r = await ps.run<StartupItem[] | StartupItem | null>(String.raw`
    function Test-On($a) {
      if ($a.exists -and $a.kind -eq 'Binary' -and ([string]$a.value).Length -ge 2) {
        return (([Convert]::ToByte(([string]$a.value).Substring(0, 2), 16) -band 1) -eq 0)
      }
      return $true
    }
    $items = @()
    foreach ($l in ${psq(LOCATIONS)}) {
      $hive, $sub = $l.key -split '\\', 2
      $k = (Get-RootKey $hive).OpenSubKey($sub, $false)
      if ($null -eq $k) { continue }
      foreach ($n in $k.GetValueNames()) {
        if (-not $n) { continue }
        $items += @{ id = "$($l.loc)|$n"; kind = 'app'; name = $n; command = [string]$k.GetValue($n); location = $l.loc; enabled = (Test-On (Read-Reg $l.approved $n)) }
      }
      $k.Close()
    }
    foreach ($f in ${psq(FOLDERS)}) {
      $dir = [Environment]::GetFolderPath($f.special)
      if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { continue }
      foreach ($file in @(Get-ChildItem -LiteralPath $dir -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'desktop.ini' })) {
        $items += @{ id = "$($f.loc)|$($file.Name)"; kind = 'app'; name = $file.BaseName; command = $file.FullName; location = $f.loc; enabled = (Test-On (Read-Reg $f.approved $file.Name)) }
      }
    }
    foreach ($t in @(Get-ScheduledTask -ErrorAction SilentlyContinue)) {
      if ($t.TaskPath -like '\Microsoft\*' -or $t.TaskName -eq 'Tachyon') { continue }
      $when = @($t.Triggers | ForEach-Object { $_.CimClass.CimClassName })
      $at = $(if ($when -contains 'MSFT_TaskBootTrigger') { 'Runs when Windows starts' } elseif ($when -contains 'MSFT_TaskLogonTrigger') { 'Runs at sign-in' } else { $null })
      if (-not $at) { continue }
      $a = @($t.Actions)[0]
      $items += @{ id = "task|$($t.TaskPath)|$($t.TaskName)"; kind = 'task'; name = ($t.TaskName -replace '[-_ ]?S-1-5-21[-0-9]+$', ''); command = ("$($a.Execute) $($a.Arguments)").Trim(); location = $at; enabled = ("$($t.State)" -ne 'Disabled') }
    }
    $held = @{}
    $hk = (Get-RootKey 'HKLM').OpenSubKey('SOFTWARE\Tachyon\StartupServices', $false)
    if ($null -ne $hk) { foreach ($n in $hk.GetValueNames()) { $held[$n] = $true }; $hk.Close() }
    foreach ($s in @(Get-CimInstance Win32_Service -ErrorAction SilentlyContinue)) {
      $on = ("$($s.StartMode)" -eq 'Auto')
      if (-not $on -and -not $held.ContainsKey($s.Name)) { continue }
      $path = [string]$s.PathName
      $exe = $(if ($path -match '^"([^"]+)"') { $Matches[1] } elseif ($path -match '^(.+?\.exe)') { $Matches[1] } else { $path })
      $by = ''
      try { $by = [string](Get-Item -LiteralPath $exe -ErrorAction Stop).VersionInfo.CompanyName } catch {}
      # Security software and anti-cheat are never offered: switching them off here would be a mistake, not a tune-up.
      if ("$by $($s.DisplayName) $($s.Name)" -match 'Norton|Antivirus|Anti-Virus|Firewall|McAfee|Kaspersky|Bitdefender|\bESET\b|Avast|AVG |Avira|Malwarebytes|Sophos|Trend Micro|Webroot|F-Secure|Gen Digital|EasyAntiCheat|BattlEye|BEService|\bvgc\b|FACEIT|ESEA|Windows \(R\)') { continue }
      if ($by -match 'Microsoft' -or $exe -match '\\(svchost|lsass|services)\.exe$' -or $s.Name -like 'Tachyon*') { continue }
      $items += @{ id = "service|$($s.Name)"; kind = 'service'; name = [string]$s.DisplayName; command = $path; location = $(if ($by) { $by } else { 'Background service' }); enabled = $on }
    }
    return ,$items`)
  const list = Array.isArray(r) ? r : r ? [r] : []
  // Some apps register under a name with a random suffix or their file name; show the readable part.
  for (const i of list) i.name = i.name.replace(/_[0-9A-F]{16,}$/i, '').replace(/\.exe$/i, '').replace(/^MicrosoftEdgeAutoLaunch$/, 'Microsoft Edge')
  const order = { app: 0, task: 1, service: 2 }
  return list.sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name))
}

export async function setStartup(id: string, enabled: boolean): Promise<void> {
  const [loc, ...rest] = id.split('|')
  const name = rest.join('|')
  if (loc === 'task') {
    const path = rest[0]
    const task = rest.slice(1).join('|')
    await ps.run(`
      $(if (${enabled ? '$true' : '$false'}) { Enable-ScheduledTask -TaskPath ${psq(path)} -TaskName ${psq(task)} -ErrorAction Stop } else { Disable-ScheduledTask -TaskPath ${psq(path)} -TaskName ${psq(task)} -ErrorAction Stop }) | Out-Null
      return $true`)
    return
  }
  if (loc === 'service') {
    // Off means "start only when something asks for it", not disabled, and the running copy is left alone.
    await ps.run(`
      if ($null -eq (Get-SvcStart ${psq(name)})) { throw 'That service is no longer installed' }
      if (${enabled ? '$true' : '$false'}) { Set-SvcStart ${psq(name)} 2 $false; Remove-Reg ${psq(HELD)} ${psq(name)} }
      else { Write-Reg ${psq(HELD)} ${psq(name)} 'DWord' 2; Set-SvcStart ${psq(name)} 3 $false }
      return $true`)
    return
  }
  const approved = [...LOCATIONS, ...FOLDERS].find((l) => l.loc === loc)?.approved
  if (!approved) throw new Error('Unknown startup location')
  await ps.run(String.raw`
    $ft = [BitConverter]::ToString([BitConverter]::GetBytes([DateTime]::UtcNow.ToFileTimeUtc())) -replace '-', ''
    $v = $(if (${enabled ? '$true' : '$false'}) { '020000000000000000000000' } else { '03000000' + $ft })
    Write-Reg ${psq(approved)} ${psq(name)} 'Binary' $v
    return $true`)
}
