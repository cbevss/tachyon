// Startup apps, read from the same places Task Manager uses. Enabling/disabling writes the
// StartupApproved flags exactly like Task Manager does, so nothing is deleted.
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
        $items += @{ id = "$($l.loc)|$n"; name = $n; command = [string]$k.GetValue($n); location = $l.loc; enabled = (Test-On (Read-Reg $l.approved $n)) }
      }
      $k.Close()
    }
    foreach ($f in ${psq(FOLDERS)}) {
      $dir = [Environment]::GetFolderPath($f.special)
      if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { continue }
      foreach ($file in @(Get-ChildItem -LiteralPath $dir -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'desktop.ini' })) {
        $items += @{ id = "$($f.loc)|$($file.Name)"; name = $file.BaseName; command = $file.FullName; location = $f.loc; enabled = (Test-On (Read-Reg $f.approved $file.Name)) }
      }
    }
    return ,$items`)
  const list = Array.isArray(r) ? r : r ? [r] : []
  // Some apps register under a name with a random suffix or their file name; show the readable part.
  for (const i of list) i.name = i.name.replace(/_[0-9A-F]{16,}$/i, '').replace(/\.exe$/i, '').replace(/^MicrosoftEdgeAutoLaunch$/, 'Microsoft Edge')
  return list.sort((a, b) => a.name.localeCompare(b.name))
}

export async function setStartup(id: string, enabled: boolean): Promise<void> {
  const [loc, ...rest] = id.split('|')
  const name = rest.join('|')
  const approved = [...LOCATIONS, ...FOLDERS].find((l) => l.loc === loc)?.approved
  if (!approved) throw new Error('Unknown startup location')
  await ps.run(String.raw`
    $ft = [BitConverter]::ToString([BitConverter]::GetBytes([DateTime]::UtcNow.ToFileTimeUtc())) -replace '-', ''
    $v = $(if (${enabled ? '$true' : '$false'}) { '020000000000000000000000' } else { '03000000' + $ft })
    Write-Reg ${psq(approved)} ${psq(name)} 'Binary' $v
    return $true`)
}
