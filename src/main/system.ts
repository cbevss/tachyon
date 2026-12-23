import os from 'node:os'
import type { LiveStats, SystemInfo } from '@shared/types'
import { ps, psq } from './ps'
import * as native from './native'

let sysCache: Promise<SystemInfo> | null = null

/** Hardware and Windows facts. Read once per run: none of it changes while Tachyon is open. */
export function getSystemInfo(refresh = false): Promise<SystemInfo> {
  if (!sysCache || refresh) {
    sysCache = readSystemInfo().catch((e) => {
      sysCache = null
      throw e
    })
  }
  return sysCache
}

async function readSystemInfo(): Promise<SystemInfo> {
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
    battery: boolean
    vram: number
    disk: string
    insider: boolean
    managed: boolean
    oneDrive: boolean
    printers: number
    xbox: boolean
    bluetooth: boolean
    vm: boolean
  }>(
    String.raw`
    $p = Get-CimInstance Win32_Processor | Select-Object -First 1
    $g = @(Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Basic Display|Remote|Virtual|Parsec|Meta' } | ForEach-Object { $_.Name })
    $cs = Get-CimInstance Win32_ComputerSystem
    $o = Get-CimInstance Win32_OperatingSystem
    $enc = Get-CimInstance Win32_SystemEnclosure -ErrorAction SilentlyContinue
    $bat = @(Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue).Count -gt 0
    $laptop = $bat -or (@($enc.ChassisTypes) | Where-Object { $_ -in 8,9,10,11,14,30,31,32 }).Count -gt 0
    $cv = 'HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion'

    # Installed memory. TotalPhysicalMemory leaves out what the firmware and integrated graphics reserve, so 32 GB reads as 31.
    $ram = [int64]0
    try { $ram = [int64](Get-CimInstance Win32_PhysicalMemory -ErrorAction Stop | Measure-Object Capacity -Sum).Sum } catch {}
    if ($ram -lt [int64]$cs.TotalPhysicalMemory) { $ram = [int64]$cs.TotalPhysicalMemory }

    # Win32_VideoController caps AdapterRAM at 4 GB, so read the driver's own 64-bit figure.
    $vram = [int64]0
    foreach ($k in @(Get-SubKeyNames 'HKLM\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}')) {
      if ($k -notmatch '^\d{4}$') { continue }
      $q = Read-Reg "HKLM\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\$k" 'HardwareInformation.qwMemorySize'
      if ($q.exists) { try { $n = [int64]$q.value; if ($n -gt $vram) { $vram = $n } } catch {} }
    }

    $disk = 'Unknown'
    try {
      $num = (Get-Partition -DriveLetter ($env:SystemDrive.TrimEnd(':')) -ErrorAction Stop).DiskNumber
      $pd = Get-PhysicalDisk -ErrorAction Stop | Where-Object { [string]$_.DeviceId -eq [string]$num } | Select-Object -First 1
      if ($pd -and ("$($pd.MediaType)" -eq 'SSD' -or "$($pd.MediaType)" -eq 'HDD')) { $disk = "$($pd.MediaType)" }
      elseif ($pd -and "$($pd.BusType)" -eq 'NVMe') { $disk = 'SSD' }
    } catch {}

    $od = $false
    foreach ($f in @('MyDocuments', 'Desktop')) { if ([Environment]::GetFolderPath($f) -match '\\OneDrive( |\\|$)') { $od = $true } }

    $printers = 0
    try { $printers = @(Get-CimInstance Win32_Printer -ErrorAction Stop | Where-Object { "$($_.Name) $($_.DriverName)" -notmatch 'PDF|XPS|OneNote|Fax|Send To|Microsoft Shared|Root Print Queue' }).Count } catch {}

    $xbox = $false
    try { $xbox = @(Get-AppxPackage -Name 'Microsoft.GamingApp' -ErrorAction Stop).Count -gt 0 } catch {}

    $bt = $false
    try { $bt = @(Get-PnpDevice -Class Bluetooth -PresentOnly -ErrorAction Stop).Count -gt 0 } catch {}

    return @{
      cpu = ($p.Name -replace '\s+', ' ').Trim(); cores = [int]$p.NumberOfCores; threads = [int]$p.NumberOfLogicalProcessors
      gpus = $g; ram = $ram; os = $o.Caption -replace '^Microsoft ', ''
      build = "$((Read-Reg $cv 'CurrentBuild').value).$((Read-Reg $cv 'UBR').value)"; display = [string](Read-Reg $cv 'DisplayVersion').value
      admin = (Test-Admin); laptop = $laptop; battery = $bat
      vram = $vram; disk = $disk
      insider = (Read-Reg 'HKLM\SOFTWARE\Microsoft\WindowsSelfHost\Applicability' 'BranchName').exists
      managed = [bool]$cs.PartOfDomain
      oneDrive = $od; printers = $printers; xbox = $xbox; bluetooth = $bt
      vm = ("$($cs.Manufacturer) $($cs.Model)" -match 'Virtual|VMware|VirtualBox|KVM|QEMU|Xen|Parallels')
    }`,
    60_000
  )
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
    gpuVendors: gpus.map((g) => (/nvidia|geforce|rtx|gtx/i.test(g) ? 'nvidia' : /amd|radeon/i.test(g) ? 'amd' : /intel|arc/i.test(g) ? 'intel' : 'other')),
    vramGb: Math.round(Number(r.vram || 0) / 1024 ** 3),
    systemDisk: r.disk === 'SSD' || r.disk === 'HDD' ? r.disk : 'Unknown',
    win11: Number.parseInt(r.build, 10) >= 22000,
    insider: !!r.insider,
    managed: !!r.managed,
    hasBattery: !!r.battery,
    oneDriveFolders: !!r.oneDrive,
    printers: Number(r.printers) || 0,
    xboxApp: !!r.xbox,
    bluetooth: !!r.bluetooth,
    virtualMachine: !!r.vm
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
    timerResolutionMs: native.queryTimerResolution()?.currentMs,
    gpus: native.gpuSensors()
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
