// Boost-Ups: one-shot maintenance tasks, bundled into groups that can run on demand
// or on a schedule (startup, hourly, every 6 h, daily, or when a game starts).
import type { BoostGroup, BoostTaskMeta, BoostTaskResult } from '@shared/types'
import * as native from './native'
import { ps } from './ps'
import { createRestorePoint } from './tweaks/engine'

interface BoostTask extends BoostTaskMeta {
  run(): Promise<BoostTaskResult>
}

const SHADER_DIRS = String.raw`@(
  "$env:LOCALAPPDATA\D3DSCache",
  "$env:LOCALAPPDATA\NVIDIA\DXCache",
  "$env:LOCALAPPDATA\NVIDIA\GLCache",
  "$env:LOCALAPPDATA\NVIDIA Corporation\NV_Cache",
  "$env:LOCALAPPDATA\AMD\DxCache",
  "$env:LOCALAPPDATA\AMD\DxcCache",
  "$env:LOCALAPPDATA\AMD\VkCache",
  "$env:LOCALAPPDATA\AMD\GLCache",
  "$env:LOCALAPPDATA\Intel\ShaderCache"
)`

/** Script source of every PowerShell-backed task, kept for the verification tests. */
export const BOOST_SCRIPTS: { id: string; code: string }[] = []

function psTask(meta: BoostTaskMeta, script: string, timeout = 300_000): BoostTask {
  BOOST_SCRIPTS.push({ id: meta.id, code: script })
  return {
    ...meta,
    async run() {
      try {
        const r = await ps.run<{ freed?: number; message?: string }>(script, timeout)
        return { id: meta.id, ok: true, freedBytes: r?.freed ?? undefined, message: r?.message }
      } catch (e) {
        return { id: meta.id, ok: false, message: (e as Error).message }
      }
    }
  }
}

export const BOOST_TASKS: BoostTask[] = [
  {
    id: 'ram.standby',
    title: 'Free standby memory',
    description: 'Empties the standby list, the cache of old file data that Windows is slow to give back. Prevents stutter when a game suddenly needs a lot of RAM.',
    async run() {
      const before = native.memoryLists()?.standbyBytes
      const ok = native.purgeStandbyList()
      const after = native.memoryLists()?.standbyBytes
      return {
        id: 'ram.standby',
        ok,
        freedBytes: before !== undefined && after !== undefined ? Math.max(0, before - after) : undefined,
        message: ok ? undefined : 'Windows refused. Tachyon needs to run as administrator for this.'
      }
    }
  },
  {
    id: 'ram.workingsets',
    title: 'Trim app memory',
    description: 'Asks every app to hand back memory it is not using right now. Apps page it back in when they need it, so run this before a game, not during.',
    async run() {
      const ok = native.emptyAllWorkingSets()
      return { id: 'ram.workingsets', ok, message: ok ? undefined : 'Windows refused. Tachyon needs to run as administrator for this.' }
    }
  },
  psTask(
    { id: 'clean.temp', title: 'Clean temporary files', description: 'Deletes leftover files in your temp folder and the Windows temp folder. Files in use are skipped.' },
    String.raw`$f = [int64]0; $f += Clear-Folder $env:TEMP 2; $f += Clear-Folder "$env:SystemRoot\Temp" 2; return @{ freed = $f }`
  ),
  psTask(
    {
      id: 'clean.shader',
      title: 'Clear shader caches',
      description: 'Clears DirectX, NVIDIA, AMD and Intel shader caches. Fixes stutter from corrupt caches after driver updates; games rebuild them on the next launch.'
    },
    String.raw`$f = [int64]0; foreach ($d in ${SHADER_DIRS}) { $f += Clear-Folder $d }; return @{ freed = $f }`
  ),
  psTask(
    {
      id: 'clean.wu',
      title: 'Clean Windows Update downloads',
      description: 'Deletes update packages Windows already installed. Pauses the update service for a moment while it works.',
      slow: true
    },
    String.raw`
      $svc = @('wuauserv', 'BITS') | Where-Object { (Get-Service $_ -ErrorAction SilentlyContinue).Status -eq 'Running' }
      foreach ($s in $svc) { Stop-Service $s -Force -ErrorAction SilentlyContinue }
      try { $f = Clear-Folder "$env:SystemRoot\SoftwareDistribution\Download" }
      finally { foreach ($s in $svc) { Start-Service $s -ErrorAction SilentlyContinue } }
      return @{ freed = $f }`
  ),
  psTask(
    { id: 'clean.do', title: 'Clean Delivery Optimization cache', description: 'Deletes cached update pieces Windows keeps to share with other PCs.' },
    String.raw`
      $d = "$env:SystemRoot\ServiceProfiles\NetworkService\AppData\Local\Microsoft\Windows\DeliveryOptimization\Cache"
      $before = Get-FolderSize $d
      try { Delete-DeliveryOptimizationCache -Force -ErrorAction Stop } catch { $null = Clear-Folder $d }
      return @{ freed = [math]::Max(0, $before - (Get-FolderSize $d)) }`
  ),
  psTask(
    { id: 'clean.dumps', title: 'Delete crash dumps and error reports', description: 'Removes memory dumps and queued error reports left behind by crashed apps and games.' },
    String.raw`
      $f = [int64]0
      foreach ($d in @("$env:LOCALAPPDATA\CrashDumps", "$env:SystemRoot\Minidump", "$env:ProgramData\Microsoft\Windows\WER\ReportArchive", "$env:ProgramData\Microsoft\Windows\WER\ReportQueue", "$env:LOCALAPPDATA\Microsoft\Windows\WER")) { $f += Clear-Folder $d }
      $m = "$env:SystemRoot\MEMORY.DMP"
      if (Test-Path -LiteralPath $m) { $len = (Get-Item -LiteralPath $m -Force).Length; try { Remove-Item -LiteralPath $m -Force -ErrorAction Stop; $f += $len } catch {} }
      return @{ freed = $f }`
  ),
  psTask(
    {
      id: 'clean.recycle',
      title: 'Empty the Recycle Bin',
      description: 'Permanently deletes everything in the Recycle Bin on every drive.',
      destructive: true
    },
    String.raw`
      $sh = New-Object -ComObject Shell.Application
      $f = [int64]0
      foreach ($i in @($sh.Namespace(10).Items())) { try { $f += [int64]$i.Size } catch {} }
      Clear-RecycleBin -Force -ErrorAction SilentlyContinue
      return @{ freed = $f }`
  ),
  psTask(
    { id: 'net.flush', title: 'Refresh network caches', description: 'Flushes the DNS cache and the ARP table, so stale addresses never route you to the wrong server.' },
    String.raw`
      Clear-DnsClientCache -ErrorAction SilentlyContinue
      Invoke-Native 'netsh.exe' @('interface', 'ip', 'delete', 'arpcache') | Out-Null
      return @{ message = 'DNS and ARP caches cleared' }`
  ),
  psTask(
    {
      id: 'net.winsock',
      title: 'Reset Winsock',
      description: 'Rebuilds the Windows socket catalog, which fixes "connected but no internet" after VPNs or network filters misbehave. Needs a restart.',
      destructive: true
    },
    String.raw`Assert-Native 'netsh.exe' @('winsock', 'reset') | Out-Null; return @{ message = 'Restart your PC to finish the reset' }`
  ),
  psTask(
    { id: 'sys.explorer', title: 'Restart Explorer', description: 'Restarts the taskbar and desktop shell, which clears hangs and leaks in long sessions. Open folder windows close.' },
    String.raw`
      Get-Process explorer -ErrorAction SilentlyContinue | Stop-Process -Force
      Start-Sleep -Milliseconds 1500
      if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer.exe }
      return @{ message = 'Explorer restarted' }`
  ),
  psTask(
    { id: 'sys.trim', title: 'TRIM SSDs', description: 'Tells every SSD which blocks are free, so write speed stays high. Hard drives are skipped.', slow: true },
    String.raw`
      $done = @()
      foreach ($v in @(Get-Volume -ErrorAction SilentlyContinue | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' -and $_.FileSystemType -eq 'NTFS' })) {
        $part = Get-Partition -DriveLetter $v.DriveLetter -ErrorAction SilentlyContinue
        $disk = if ($part) { Get-PhysicalDisk -ErrorAction SilentlyContinue | Where-Object { $_.DeviceId -eq "$($part.DiskNumber)" } }
        if ($disk -and "$($disk.MediaType)" -eq 'HDD') { continue }
        try { Optimize-Volume -DriveLetter $v.DriveLetter -ReTrim -ErrorAction Stop; $done += "$($v.DriveLetter):" } catch {}
      }
      return @{ message = $(if ($done.Count) { 'Trimmed ' + ($done -join ', ') } else { 'No SSD volumes found' }) }`,
    900_000
  ),
  psTask(
    {
      id: 'clean.winsxs',
      title: 'Clean up old Windows components',
      description: 'Removes superseded versions of Windows components left behind by updates. Often frees several gigabytes. Takes a few minutes, and installed updates can no longer be uninstalled afterwards.',
      slow: true
    },
    String.raw`
      $before = (Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'").FreeSpace
      $r = Invoke-Native 'dism.exe' @('/Online', '/Cleanup-Image', '/StartComponentCleanup', '/NoRestart')
      if ($r.code -ne 0 -and $r.code -ne 3010) { throw "Windows could not clean up its components (code $($r.code))" }
      $after = (Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'").FreeSpace
      return @{ freed = [math]::Max([int64]0, [int64]$after - [int64]$before) }`,
    2_700_000
  ),
  psTask(
    {
      id: 'sys.repair',
      title: 'Check and repair Windows files',
      description: 'Runs the Windows component repair (DISM) and the system file checker (SFC), which replace corrupted system files. Fixes crashes and odd behavior after bad updates or power cuts. Takes 10 to 30 minutes.',
      slow: true
    },
    String.raw`
      $d = Invoke-Native 'dism.exe' @('/Online', '/Cleanup-Image', '/RestoreHealth', '/NoRestart')
      $s = Invoke-Native 'sfc.exe' @('/scannow')
      if ($d.code -ne 0 -and $d.code -ne 3010 -and $s.code -ne 0) { throw "The repair did not finish (DISM code $($d.code), SFC code $($s.code)). Check your internet connection and try again." }
      # SFC prints UTF-16 text; its exit code is the reliable signal.
      return @{ message = $(if ($s.code -eq 0) { 'Windows files checked and repaired where needed' } else { 'Component store repaired. SFC could not fix everything; run it again after a restart.' }) }`,
    3_600_000
  ),
  psTask(
    {
      id: 'clean.resetbase',
      title: 'Make installed updates permanent',
      description: 'Deletes the copies Windows keeps so that updates can be uninstalled. Frees more than the normal component cleanup, often another few gigabytes.',
      warning: 'None of the updates installed so far can be uninstalled afterwards, even if one of them turns out to cause problems.',
      destructive: true,
      slow: true
    },
    String.raw`
      $before = (Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'").FreeSpace
      $r = Invoke-Native 'dism.exe' @('/Online', '/Cleanup-Image', '/StartComponentCleanup', '/ResetBase', '/NoRestart')
      if ($r.code -ne 0 -and $r.code -ne 3010) { throw "Windows could not do this now (code $($r.code)). Restart your PC to finish waiting updates, then try again." }
      $after = (Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'").FreeSpace
      return @{ freed = [math]::Max([int64]0, [int64]$after - [int64]$before) }`,
    2_700_000
  ),
  psTask(
    {
      id: 'clean.oldwindows',
      title: 'Remove the previous Windows and upgrade leftovers',
      description: 'Deletes the Windows.old folder, setup files and logs that a big Windows update leaves behind. They can take 20 GB or more. Your downloads and the recycle bin are not touched.',
      warning: 'You can no longer go back to the version of Windows you had before the last big update.',
      destructive: true,
      slow: true
    },
    String.raw`
      $exe = "$env:SystemRoot\System32\cleanmgr.exe"
      if (-not (Test-Path -LiteralPath $exe)) { throw 'This version of Windows has no Disk Cleanup.' }
      $root = 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\VolumeCaches'
      $have = @(Get-SubKeyNames $root)
      $want = @('Previous Installations', 'Temporary Setup Files', 'Upgrade Discarded Files', 'Windows Upgrade Log Files', 'Windows Reset Log Files', 'Setup Log Files', 'Update Cleanup', 'Old ChkDsk Files', 'RetailDemo Offline Content', 'Feedback Hub Archive log files', 'Diagnostic Data Viewer database files') | Where-Object { $have -contains $_ }
      $before = (Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'").FreeSpace
      try {
        foreach ($w in $want) { Write-Reg "$root\$w" 'StateFlags7390' 'DWord' 2 }
        $p = Start-Process -FilePath $exe -ArgumentList '/sagerun:7390' -PassThru -WindowStyle Hidden -ErrorAction Stop
        $end = [DateTime]::UtcNow.AddMinutes(40); $seen = -1.0; $idle = 0
        while (-not $p.WaitForExit(5000)) {
          # On some PCs Disk Cleanup does its work and then never closes. Two minutes without any work mean it is finished.
          $cpu = [double](Get-Process cleanmgr, DismHost, TiWorker, TrustedInstaller -ErrorAction SilentlyContinue | Measure-Object CPU -Sum).Sum
          if ([math]::Abs($cpu - $seen) -lt 0.05) { $idle += 5 } else { $idle = 0; $seen = $cpu }
          if ($idle -ge 120) {
            try { $p.Kill() } catch {}
            if ($want -contains 'Previous Installations' -and (Test-Path -LiteralPath "$env:SystemDrive\Windows.old")) { throw 'Disk Cleanup stopped before it was finished. Restart your PC and run this again.' }
            break
          }
          if ([DateTime]::UtcNow -gt $end) { throw 'Disk Cleanup is still working in the background.' }
        }
      } finally { foreach ($w in $want) { Remove-Reg "$root\$w" 'StateFlags7390' } }
      $after = (Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'").FreeSpace
      return @{ freed = [math]::Max([int64]0, [int64]$after - [int64]$before) }`,
    2_700_000
  ),
  psTask(
    {
      id: 'sys.diskcheck',
      title: 'Check your drives for errors',
      description: 'Looks through the file system of every drive while you keep using the PC, and marks damage for repair. File system errors cause crashes, missing files and games that will not update.',
      slow: true
    },
    String.raw`
      $bad = @(); $ok = @(); $no = @(); $fixed = @()
      foreach ($v in @(Get-Volume -ErrorAction SilentlyContinue | Where-Object { $_.DriveLetter -and "$($_.DriveType)" -eq 'Fixed' -and "$($_.FileSystemType)" -match '^(NTFS|ReFS)$' })) {
        $l = "$($v.DriveLetter):"; $r = 'busy'
        try { $r = Invoke-DriveRepair $v.DriveLetter 'Scan' } catch {}
        if ($r -eq 'ok') { $ok += $l } elseif ($r -eq 'fixed') { $fixed += $l } elseif ($r -eq 'busy') { $no += $l } else { $bad += $l }
      }
      if ($bad -contains $env:SystemDrive) { throw "Windows found something on $env:SystemDrive that it can only repair while it starts. Restart your PC, then run this again.$(if ($bad.Count -gt 1) { " Errors on other drives too: $(@($bad | Where-Object { $_ -ne $env:SystemDrive }) -join ', '). Checkup can repair those." })" }
      if ($bad.Count) { throw "Errors found on $($bad -join ', '). Run a full scan in Checkup to repair them." }
      if (-not $ok.Count -and -not $fixed.Count) { throw 'Windows could not check any drive.' }
      $say = @(); if ($fixed.Count) { $say += "Repaired small errors on $($fixed -join ', ')" }; if ($ok.Count) { $say += "No errors on $($ok -join ', ')" }; if ($no.Count) { $say += "Could not check $($no -join ', ')" }
      return @{ message = ($say -join '. ') }`,
    1_800_000
  ),
  psTask(
    {
      id: 'sys.winget',
      title: 'Repair the Windows app installer',
      description: 'Sets up App Installer again, the part of Windows that installs apps from the Store and from commands (winget). Fixes "winget is not recognized" and app installers that will not open.'
    },
    String.raw`
      if (-not (Get-AppxPackage Microsoft.DesktopAppInstaller -ErrorAction SilentlyContinue) -and -not (Get-AppxPackage -AllUsers Microsoft.DesktopAppInstaller -ErrorAction SilentlyContinue)) { throw 'App Installer is missing. Install "App Installer" from the Microsoft Store.' }
      Add-AppxPackage -RegisterByFamilyName -MainPackage 'Microsoft.DesktopAppInstaller_8wekyb3d8bbwe' -ErrorAction Stop
      return @{ message = 'The app installer is set up again' }`,
    300_000
  ),
  psTask(
    {
      id: 'sys.bitlocker',
      title: 'Turn off BitLocker on the Windows drive',
      description: 'Decrypts the drive Windows is on. Encryption costs some SSD speed on many PCs, and it is what asks for a recovery key after a BIOS update.',
      warning: 'Everything on the drive can then be read by anyone who gets hold of it, by putting it in another PC. Do not do this on a laptop. Decrypting runs in the background and can take an hour; keep the PC plugged in. You can switch encryption back on in Settings under Privacy and security.',
      destructive: true,
      solo: true
    },
    String.raw`
      if (-not (Get-Command Get-BitLockerVolume -ErrorAction SilentlyContinue)) { return @{ message = 'This version of Windows has no BitLocker' } }
      $v = Get-BitLockerVolume -MountPoint $env:SystemDrive -ErrorAction Stop
      if ("$($v.VolumeStatus)" -eq 'FullyDecrypted') { return @{ message = 'The Windows drive is not encrypted' } }
      if ("$($v.VolumeStatus)" -ne 'DecryptionInProgress') { Disable-BitLocker -MountPoint $env:SystemDrive -ErrorAction Stop | Out-Null }
      return @{ message = 'Windows is decrypting the drive in the background. Keep the PC on until it is done.' }`
  ),
  psTask(
    {
      id: 'sys.wureset',
      title: 'Reset Windows Update',
      description: 'Stops the update services, sets aside the update download and signature stores so Windows rebuilds them, and starts the services again. Fixes updates that are stuck downloading or fail with the same error every time.',
      destructive: true,
      slow: true
    },
    String.raw`
      $names = @('wuauserv', 'BITS', 'cryptsvc', 'UsoSvc')
      $running = @($names | Where-Object { (Get-Service $_ -ErrorAction SilentlyContinue).Status -eq 'Running' })
      foreach ($s in $names) { Stop-Service $s -Force -ErrorAction SilentlyContinue }
      $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
      $done = @()
      try {
        foreach ($d in @("$env:SystemRoot\SoftwareDistribution", "$env:SystemRoot\System32\catroot2")) {
          if (-not (Test-Path -LiteralPath $d)) { continue }
          # Only the newest set-aside copy is kept, so repeated resets do not fill the disk.
          Get-ChildItem -LiteralPath (Split-Path $d) -Directory -Filter "$(Split-Path $d -Leaf).tachyon-*" -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
          try { Rename-Item -LiteralPath $d -NewName "$(Split-Path $d -Leaf).tachyon-$stamp" -ErrorAction Stop; $done += (Split-Path $d -Leaf) } catch {}
        }
      } finally { foreach ($s in $running) { Start-Service $s -ErrorAction SilentlyContinue } }
      if ($done.Count -eq 0) { throw 'Windows would not release the update folders. Restart your PC and try again.' }
      return @{ message = 'Windows Update was reset. Check for updates in Settings to rebuild it.' }`,
    600_000
  ),
  psTask(
    {
      id: 'net.ipreset',
      title: 'Reset the network stack',
      description: 'Resets TCP/IP settings to their defaults, releases and renews your address and clears the DNS cache. Fixes connection problems that survive a router restart. Needs a restart, and drops the connection for a moment.',
      destructive: true
    },
    String.raw`
      Assert-Native 'netsh.exe' @('int', 'ip', 'reset') | Out-Null
      Invoke-Native 'netsh.exe' @('int', 'ipv6', 'reset') | Out-Null
      Invoke-Native 'ipconfig.exe' @('/release') | Out-Null
      Invoke-Native 'ipconfig.exe' @('/renew') | Out-Null
      Clear-DnsClientCache -ErrorAction SilentlyContinue
      return @{ message = 'Restart your PC to finish the reset' }`
  ),
  psTask(
    {
      id: 'clean.thumbs',
      title: 'Rebuild thumbnail and icon caches',
      description: 'Deletes the thumbnail and icon caches, which grow without limit and cause blank or wrong icons when they get damaged. Windows rebuilds them as you browse. Caches in use are skipped until the next sign-in.'
    },
    String.raw`
      $f = [int64]0
      foreach ($x in @(Get-ChildItem -LiteralPath "$env:LOCALAPPDATA\Microsoft\Windows\Explorer" -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(thumbcache|iconcache)_.*\.db$' })) {
        $len = $x.Length
        try { Remove-Item -LiteralPath $x.FullName -Force -ErrorAction Stop; $f += $len } catch {}
      }
      return @{ freed = $f }`
  ),
  psTask(
    {
      id: 'clean.prefetch',
      title: 'Clear the Prefetch folder',
      description: 'Deletes the launch traces Windows keeps for every program you have ever run. Clears out entries for games and apps you removed. The first launch of each app afterwards is slightly slower while Windows records it again.'
    },
    String.raw`return @{ freed = [int64](Clear-Folder "$env:SystemRoot\Prefetch") }`
  ),
  psTask(
    {
      id: 'clean.logs',
      title: 'Clean Windows log files',
      description: 'Deletes servicing, setup and update log files older than a day. They are only useful when diagnosing a failed update and can grow to gigabytes.'
    },
    String.raw`
      $f = [int64]0
      foreach ($d in @("$env:SystemRoot\Logs\CBS", "$env:SystemRoot\Logs\DISM", "$env:SystemRoot\Logs\WindowsUpdate", "$env:SystemRoot\Panther", "$env:SystemRoot\Logs\MoSetup")) {
        if (Test-Path -LiteralPath $d) { $f += Clear-Folder $d 24 }
      }
      return @{ freed = $f }`
  ),
  psTask(
    {
      id: 'clean.browser',
      title: 'Clear browser caches',
      description: 'Deletes cached page files from Chrome, Edge, Brave, Opera, Opera GX, Vivaldi and Firefox. Your sign-ins, history, bookmarks and passwords are not touched. Close your browsers first: files in use are skipped.'
    },
    String.raw`
      $f = [int64]0
      $roots = @(
        "$env:LOCALAPPDATA\Google\Chrome\User Data", "$env:LOCALAPPDATA\Microsoft\Edge\User Data", "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\User Data",
        "$env:LOCALAPPDATA\Vivaldi\User Data", "$env:LOCALAPPDATA\Opera Software\Opera Stable", "$env:LOCALAPPDATA\Opera Software\Opera GX Stable"
      )
      foreach ($r in $roots) {
        if (-not (Test-Path -LiteralPath $r)) { continue }
        # Profiles sit one level down in Chromium browsers and at the root in Opera.
        $profiles = @($r) + @(Get-ChildItem -LiteralPath $r -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq 'Default' -or $_.Name -like 'Profile *' } | ForEach-Object { $_.FullName })
        foreach ($p in $profiles) {
          foreach ($c in @('Cache\Cache_Data', 'Cache', 'Code Cache', 'GPUCache')) {
            $d = Join-Path $p $c
            if (Test-Path -LiteralPath $d) { $f += Clear-Folder $d }
          }
        }
      }
      $ff = "$env:LOCALAPPDATA\Mozilla\Firefox\Profiles"
      if (Test-Path -LiteralPath $ff) {
        foreach ($p in @(Get-ChildItem -LiteralPath $ff -Directory -ErrorAction SilentlyContinue)) {
          $d = Join-Path $p.FullName 'cache2'
          if (Test-Path -LiteralPath $d) { $f += Clear-Folder $d }
        }
      }
      return @{ freed = $f }`
  ),
  psTask(
    {
      id: 'clean.eventlogs',
      title: 'Clear Windows event logs',
      description: 'Empties every Windows event log. Frees a little space and makes Event Viewer quick to open, but removes the record of past crashes and errors.',
      destructive: true
    },
    String.raw`
      $n = 0
      foreach ($l in @(& wevtutil.exe el 2>$null)) {
        & wevtutil.exe cl "$l" 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { $n++ }
      }
      return @{ message = "Cleared $n logs" }`,
    600_000
  ),
  psTask(
    {
      id: 'sys.defrag',
      title: 'Defragment hard drives',
      description: 'Defragments every hard drive, so games stored on them load faster. SSDs are skipped: they do not need it. Can take a long time on a full drive.',
      slow: true
    },
    String.raw`
      $done = @()
      foreach ($d in @(Get-PhysicalDisk -ErrorAction SilentlyContinue | Where-Object { "$($_.MediaType)" -eq 'HDD' })) {
        foreach ($p in @(Get-Partition -DiskNumber ([int]$d.DeviceId) -ErrorAction SilentlyContinue | Where-Object { $_.DriveLetter })) {
          try { Optimize-Volume -DriveLetter $p.DriveLetter -Defrag -ErrorAction Stop; $done += "$($p.DriveLetter):" } catch {}
        }
      }
      if ($done.Count -eq 0) { return @{ message = 'No hard drives to defragment' } }
      return @{ message = "Defragmented $($done -join ', ')" }`,
    7_200_000
  ),
  psTask(
    {
      id: 'sys.ghostdevices',
      title: 'Remove leftover devices',
      description:
        'Deletes the records Windows keeps of USB devices, mice, keyboards, controllers, headsets and monitors that are no longer plugged in. A PC collects hundreds over the years. Plug one back in and Windows sets it up again as new, so any setting saved for that device (such as a headset volume) starts over. Bluetooth pairings, drives and printers are left alone.',
      destructive: true,
      slow: true
    },
    String.raw`
      $classes = @('USB', 'USBDevice', 'HIDClass', 'Keyboard', 'Mouse', 'Monitor', 'AudioEndpoint', 'MEDIA', 'MidiEndpoint', 'WPD', 'Image', 'Camera', 'Ports', 'XnaComposite', 'XboxComposite', 'DigitalMediaDevices')
      $gone = @(Get-PnpDevice -ErrorAction SilentlyContinue | Where-Object { -not $_.Present -and $classes -contains "$($_.Class)" -and "$($_.InstanceId)" -notmatch '^(BTH|SWD\\MMDEVAPI\\.*BTH)' })
      $n = 0
      foreach ($d in $gone) {
        & pnputil.exe /remove-device "$($d.InstanceId)" 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { $n++ }
      }
      if ($gone.Count -eq 0) { return @{ message = 'No leftover devices' } }
      return @{ message = "Removed $n of $($gone.Count) leftover devices" }`,
    900_000
  ),
  psTask(
    {
      id: 'sys.olddrivers',
      title: 'Remove old driver packages',
      description:
        'Every driver update leaves the previous version in the Windows driver store, and graphics drivers are over a gigabyte each. This deletes the older copies of each driver and keeps the newest one and any that a device is using. Windows refuses to delete a package that is in use. After this you can no longer roll a driver back to a removed version.',
      destructive: true,
      slow: true
    },
    String.raw`
      $inUse = @{}
      foreach ($d in @(Get-CimInstance Win32_PnPSignedDriver -ErrorAction SilentlyContinue)) { if ($d.InfName) { $inUse["$($d.InfName)".ToLowerInvariant()] = $true } }
      $all = @(Get-WindowsDriver -Online -ErrorAction Stop)
      $store = "$env:SystemRoot\System32\DriverStore\FileRepository"
      $n = 0; $freed = [int64]0
      foreach ($g in @($all | Group-Object { "$($_.ProviderName)|$([IO.Path]::GetFileName($_.OriginalFileName))".ToLowerInvariant() })) {
        if ($g.Count -lt 2) { continue }
        $sorted = @($g.Group | Sort-Object { [version]$_.Version }, Date -Descending)
        foreach ($old in @($sorted | Select-Object -Skip 1)) {
          if ($inUse.ContainsKey("$($old.Driver)".ToLowerInvariant())) { continue }
          $dir = Split-Path -Parent $old.OriginalFileName
          $size = $(if ($dir -like "$store\*") { Get-FolderSize $dir } else { 0 })
          & pnputil.exe /delete-driver "$($old.Driver)" 2>$null | Out-Null
          if ($LASTEXITCODE -eq 0) { $n++; $freed += [int64]$size }
        }
      }
      if ($n -eq 0) { return @{ message = 'No old driver packages to remove' } }
      return @{ freed = $freed; message = "Removed $n old driver packages" }`,
    1_800_000
  ),
  psTask(
    {
      id: 'sys.malwarescan',
      title: 'Scan for malware and adware',
      description: 'Runs a Microsoft Defender quick scan of the places malware, adware and browser hijackers hide. Anything found is handled by Windows Security, where you can review it. Takes a few minutes.',
      slow: true
    },
    String.raw`
      try { Start-MpScan -ScanType QuickScan -ErrorAction Stop }
      catch { throw 'Microsoft Defender is not running on this PC, so there is nothing to scan with. If you use another antivirus, run its scan instead.' }
      $found = @(Get-MpThreatDetection -ErrorAction SilentlyContinue | Where-Object { $_.InitialDetectionTime -gt (Get-Date).AddHours(-1) }).Count
      return @{ message = $(if ($found -gt 0) { "Scan finished: $found threats found. Open Windows Security to review them." } else { 'Scan finished: nothing found' }) }`,
    3_600_000
  ),
  {
    id: 'sys.restorepoint',
    title: 'Create a restore point',
    description: 'Saves a System Restore point you can roll back to from Windows recovery. Turns on System Restore for the system drive if it is off.',
    slow: true,
    async run() {
      try {
        await createRestorePoint('Tachyon Boost-Up')
        return { id: 'sys.restorepoint', ok: true, message: 'Restore point created' }
      } catch (e) {
        return { id: 'sys.restorepoint', ok: false, message: (e as Error).message }
      }
    }
  }
]

export const BOOST_MAP = new Map(BOOST_TASKS.map((t) => [t.id, t]))

export const BUILTIN_GROUPS: BoostGroup[] = [
  { id: 'quick', title: 'Quick boost', tasks: ['ram.standby', 'net.flush', 'clean.temp'], schedule: 'manual', builtin: true },
  { id: 'pregame', title: 'Before every game', tasks: ['ram.standby', 'net.flush'], schedule: 'gameStart', builtin: true },
  {
    id: 'deep',
    title: 'Deep clean',
    tasks: ['clean.temp', 'clean.shader', 'clean.wu', 'clean.do', 'clean.dumps', 'clean.logs', 'clean.thumbs', 'sys.trim'],
    schedule: 'manual',
    builtin: true
  },
  { id: 'network', title: 'Network refresh', tasks: ['net.flush'], schedule: 'manual', builtin: true },
  { id: 'repair', title: 'Repair Windows', tasks: ['sys.restorepoint', 'sys.repair', 'clean.winsxs'], schedule: 'manual', builtin: true }
]

export const SCHEDULE_MS: Partial<Record<BoostGroup['schedule'], number>> = {
  hourly: 3_600_000,
  every6h: 21_600_000,
  daily: 86_400_000
}
