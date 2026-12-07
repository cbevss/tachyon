import os from 'node:os'
import type { LiveStats, SystemInfo } from '@shared/types'
import { ps, psq } from './ps'
import * as native from './native'

export async function getSystemInfo(): Promise<SystemInfo> {
  const r = await ps.run<{
    cpu: string
    cores: number
    threads: number
    gpus: string[] | string
    ram: number
    os: string
    build: string
    display: string
    admin: boolean
    laptop: boolean
  }>(String.raw`
    $p = Get-CimInstance Win32_Processor | Select-Object -First 1
    $g = @(Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Basic Display|Remote|Virtual|Parsec|Meta' } | ForEach-Object { $_.Name })
    $cs = Get-CimInstance Win32_ComputerSystem
    $o = Get-CimInstance Win32_OperatingSystem
    $enc = Get-CimInstance Win32_SystemEnclosure -ErrorAction SilentlyContinue
    $bat = @(Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue).Count -gt 0
    $laptop = $bat -or (@($enc.ChassisTypes) | Where-Object { $_ -in 8,9,10,11,14,30,31,32 }).Count -gt 0
    $cv = 'HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
    return @{
      cpu = ($p.Name -replace '\s+', ' ').Trim(); cores = [int]$p.NumberOfCores; threads = [int]$p.NumberOfLogicalProcessors
      gpus = $g; ram = [int64]$cs.TotalPhysicalMemory; os = $o.Caption -replace '^Microsoft ', ''
      build = "$((Read-Reg $cv 'CurrentBuild').value).$((Read-Reg $cv 'UBR').value)"; display = [string](Read-Reg $cv 'DisplayVersion').value
      admin = (Test-Admin); laptop = $laptop
    }`)
  const gpus = Array.isArray(r.gpus) ? r.gpus : r.gpus ? [r.gpus] : []
  return {
    cpu: r.cpu,
    cores: r.cores,
    threads: r.threads,
    gpus,
    ramGb: Math.round(r.ram / 1024 ** 3),
    os: r.display ? `${r.os} ${r.display}` : r.os,
    build: r.build,
    machine: os.hostname(),
    isAdmin: !!r.admin,
    isLaptop: !!r.laptop,
    gpuVendors: gpus.map((g) => (/nvidia|geforce|rtx|gtx/i.test(g) ? 'nvidia' : /amd|radeon/i.test(g) ? 'amd' : /intel|arc/i.test(g) ? 'intel' : 'other'))
  }
}

let last = os.cpus().map((c) => c.times)
export function liveStats(): LiveStats {
  const now = os.cpus().map((c) => c.times)
  let idle = 0
  let total = 0
  now.forEach((t, i) => {
    const p = last[i] ?? t
    const d = (k: keyof typeof t): number => t[k] - p[k]
    const sum = d('user') + d('nice') + d('sys') + d('idle') + d('irq')
    total += sum
    idle += d('idle')
  })
  last = now
  const mem = native.memoryLists()
  return {
    cpu: total > 0 ? Math.max(0, Math.min(100, 100 * (1 - idle / total))) : 0,
    ramTotal: os.totalmem(),
    ramUsed: os.totalmem() - os.freemem(),
    standby: mem?.standbyBytes,
    uptime: os.uptime(),
    timerResolutionMs: native.queryTimerResolution()?.currentMs
  }
}

/** Registers or removes a logon task that starts Tachyon elevated without a UAC prompt. */
export async function setLaunchAtStartup(on: boolean, exe: string): Promise<void> {
  if (on) {
    await ps.run(String.raw`
      $a = New-ScheduledTaskAction -Execute ${psq(exe)} -Argument '--hidden'
      $t = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
      $t.Delay = 'PT10S'
      $p = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Highest
      $s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
      Register-ScheduledTask -TaskName 'Tachyon' -Action $a -Trigger $t -Principal $p -Settings $s -Description 'Starts Tachyon at sign-in' -Force | Out-Null
      return $true`)
  } else {
    await ps.run(`Unregister-ScheduledTask -TaskName 'Tachyon' -Confirm:$false -ErrorAction SilentlyContinue; return $true`)
  }
}
