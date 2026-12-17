import type { TweakDef } from './types'
import { nvidiaDrs } from '../nvidia'
import { setMouseAcceleration } from '../native'

const MM = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile'
const GAMES_TASK = `${MM}\\Tasks\\Games`
const DWM_USER_GPU = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences'
const POL = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows'
const CDM = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager'
// Power plan: Wireless Adapter Settings > Power Saving Mode (0 = Maximum Performance).
const WIFI_SUB = '19cbb8fa-5279-450e-9fac-8a3d5fedd0c1'
const WIFI_POWER = '12bbebe6-58d6-4636-95bb-3217ef867c1a'
const DISPLAY_CLASS = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'

export const TACHYON_PLAN = '7ac40de1-7a2c-4b8e-9d1a-0c4f0b1e5d27'
export const ULTIMATE_PLAN = 'e9a42b02-d5df-448d-aa00-03f14749eb61'
export const HIGH_PLAN = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c'
export const BALANCED_PLAN = '381b4222-f694-41f0-9685-ff5bb260df2e'

/** Builds a script tweak that sets one power setting (AC) on the active plan. */
/** Some plan settings do not exist on some CPUs or chipsets; those tweaks show as not available. */
function planSettingExists(sub: string, setting: string): string {
  return String.raw`return ($null -ne (Get-PowerValue 'SCHEME_CURRENT' '${sub}' '${setting}'))`
}

/**
 * A setting on the power plan the user keeps (see Get-TweakScheme). Turning it off puts back the
 * saved value, or the Balanced plan's when the saved value is the tuned one or there is none.
 */
function currentPlanSetting(sub: string, setting: string, value: number, def: number) {
  return {
    check: String.raw`$v = Get-PowerValue (Get-TweakScheme) '${sub}' '${setting}'; return ($null -ne $v -and $v[0] -eq ${value})`,
    apply: String.raw`
      $scheme = Get-TweakScheme
      $v = Get-PowerValue $scheme '${sub}' '${setting}'
      if ($null -eq $v) { throw 'This power setting is not available on this PC' }
      Set-PowerValue $scheme '${sub}' '${setting}' ${value} $null
      if ((Get-ActiveSchemeGuid) -eq $scheme) { Assert-Native 'powercfg.exe' @('/setactive', $scheme) | Out-Null }
      return @{ scheme = $scheme; ac = $v[0] }`,
    revert: String.raw`
      $to = $null
      if ($null -ne $State -and $null -ne $State.ac -and [uint32]$State.ac -ne ${value}) { $to = [uint32]$State.ac }
      if ($null -eq $to) {
        $b = Get-PowerValue '${BALANCED_PLAN}' '${sub}' '${setting}'
        if ($null -ne $b) { $to = [uint32]$b[0] } else { $to = [uint32]${def} }
      }
      $all = Get-SchemeGuids
      $active = Get-ActiveSchemeGuid
      $targets = @(Get-TweakScheme)
      if ($null -ne $State -and $State.scheme -and $all -contains ([string]$State.scheme)) { $targets += [string]$State.scheme }
      foreach ($s in @($targets | Select-Object -Unique)) {
        Set-PowerValue $s '${sub}' '${setting}' $to $null
        if ($active -eq $s) { Assert-Native 'powercfg.exe' @('/setactive', $s) | Out-Null }
      }`
  }
}

export const TWEAKS: TweakDef[] = [
  /* ============================== POWER ============================== */
  {
    id: 'power.plan',
    category: 'power',
    title: 'Tachyon performance power plan',
    description:
      'Creates and activates a plan built on Ultimate Performance: CPU never drops below full clocks, every core stays unparked, and PCIe, USB and disk power saving are off. Your previous plan is restored when you turn this off.',
    impact: 3,
    risk: 'safe',
    reboot: false,
    script: {
      check: String.raw`return ((Get-TweakScheme) -eq '${TACHYON_PLAN}')`,
      apply: String.raw`
        $ours = '${TACHYON_PLAN}'
        $prev = Get-TweakScheme
        Remove-Reg 'HKCU\Software\Tachyon' 'GameModePrevPlan'
        if ($prev -eq $ours) { $prev = '${BALANCED_PLAN}' }
        if ((Get-SchemeGuids) -notcontains $ours) {
          $r = Invoke-Native 'powercfg.exe' @('/duplicatescheme', '${ULTIMATE_PLAN}', $ours)
          if ($r.code -ne 0) { $r = Invoke-Native 'powercfg.exe' @('/duplicatescheme', '${HIGH_PLAN}', $ours) }
          if ($r.code -ne 0) { $r = Invoke-Native 'powercfg.exe' @('/duplicatescheme', '${BALANCED_PLAN}', $ours) }
          if ($r.code -ne 0) { throw "Windows would not create a power plan: $($r.out)" }
        }
        Invoke-Native 'powercfg.exe' @('/changename', $ours, 'Tachyon Performance', 'Full clocks, no core parking, no PCIe/USB/disk power saving. Created by Tachyon.') | Out-Null
        $set = @(
          @('SUB_PROCESSOR','PROCTHROTTLEMIN','100'), @('SUB_PROCESSOR','PROCTHROTTLEMAX','100'),
          @('SUB_PROCESSOR','CPMINCORES','100'), @('SUB_PROCESSOR','PERFBOOSTMODE','2'),
          @('SUB_PCIEXPRESS','ASPM','0'), @('SUB_DISK','DISKIDLE','0'),
          @('2a737441-1930-4402-8d77-b2bebba308a3','48e6b7a6-50f5-4782-a5d4-53bb8f07e226','0')
        )
        foreach ($s in $set) { Invoke-Native 'powercfg.exe' @('/setacvalueindex', $ours, $s[0], $s[1], $s[2]) | Out-Null }
        Assert-Native 'powercfg.exe' @('/setactive', $ours) | Out-Null
        return @{ prev = $prev }`,
      revert: String.raw`
        $ours = '${TACHYON_PLAN}'
        $target = '${BALANCED_PLAN}'
        Remove-Reg 'HKCU\Software\Tachyon' 'GameModePrevPlan'
        if ($null -ne $State -and $State.prev) { $target = [string]$State.prev }
        $all = Get-SchemeGuids
        if ($all -notcontains $target) { $target = '${BALANCED_PLAN}' }
        Assert-Native 'powercfg.exe' @('/setactive', $target) | Out-Null
        if ($all -contains $ours) { Invoke-Native 'powercfg.exe' @('/delete', $ours) | Out-Null }`
    }
  },
  {
    id: 'power.throttling',
    category: 'power',
    title: 'Turn off power throttling',
    description:
      'Stops Windows from moving background and minimized apps onto efficiency mode. Keeps game launchers, voice chat and capture software at full speed.',
    impact: 2,
    risk: 'safe',
    reboot: true,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Power\\PowerThrottling', name: 'PowerThrottlingOff', kind: 'DWord', value: 1 }]
  },
  {
    id: 'power.parking',
    category: 'power',
    title: 'Keep all CPU cores unparked',
    description:
      'Sets the minimum unparked cores on your current plan to 100%, so a sudden load spike never waits for a sleeping core to wake. Already included in the Tachyon plan.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    applicable: planSettingExists('SUB_PROCESSOR', 'CPMINCORES'),
    script: currentPlanSetting('SUB_PROCESSOR', 'CPMINCORES', 100, 50)
  },
  {
    id: 'power.usb',
    category: 'power',
    title: 'Turn off USB selective suspend',
    description:
      'Stops Windows from putting USB ports to sleep on your current plan. Prevents mice, headsets and controllers from dropping out or waking up slowly.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    applicable: planSettingExists('2a737441-1930-4402-8d77-b2bebba308a3', '48e6b7a6-50f5-4782-a5d4-53bb8f07e226'),
    script: currentPlanSetting('2a737441-1930-4402-8d77-b2bebba308a3', '48e6b7a6-50f5-4782-a5d4-53bb8f07e226', 0, 1)
  },
  {
    id: 'power.aspm',
    category: 'power',
    title: 'Turn off PCIe link power saving',
    description:
      'Disables Link State Power Management on your current plan so the GPU and NVMe drives never pay the wake-up penalty of a low-power PCIe link.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: planSettingExists('SUB_PCIEXPRESS', 'ASPM'),
    script: currentPlanSetting('SUB_PCIEXPRESS', 'ASPM', 0, 1)
  },
  {
    id: 'power.faststartup',
    category: 'power',
    title: 'Turn off Fast Startup',
    description:
      'Makes Shut down a real shutdown. Fast Startup hibernates the kernel, which carries stale driver state and uptime over to the next boot.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power', name: 'HiberbootEnabled', kind: 'DWord', value: 0, def: 1 }]
  },
  {
    id: 'power.hibernate',
    category: 'power',
    title: 'Turn off hibernation',
    description:
      'Deletes hiberfil.sys, which frees disk space equal to a large share of your RAM. Leave this off on laptops that rely on hibernating when the battery runs low.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    script: {
      check: String.raw`$r = Read-Reg 'HKLM\SYSTEM\CurrentControlSet\Control\Power' 'HibernateEnabled'; return ($r.exists -and [int]$r.value -eq 0)`,
      apply: String.raw`
        $r = Read-Reg 'HKLM\SYSTEM\CurrentControlSet\Control\Power' 'HibernateEnabled'
        Assert-Native 'powercfg.exe' @('/hibernate', 'off') | Out-Null
        return @{ wasOn = (-not $r.exists -or [int]$r.value -ne 0) }`,
      revert: String.raw`if ($null -eq $State -or $State.wasOn) { Assert-Native 'powercfg.exe' @('/hibernate', 'on') | Out-Null }`
    }
  },

  /* ============================== LATENCY ============================== */
  {
    id: 'latency.priosep',
    category: 'latency',
    title: 'Favor the foreground app in the scheduler',
    description:
      'Sets Win32PrioritySeparation to 0x26: short, variable quanta with a 3x boost for the window you are using. The game gets CPU time first.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl', name: 'Win32PrioritySeparation', kind: 'DWord', value: 0x26, def: 2 }]
  },
  {
    id: 'latency.sysresp',
    category: 'latency',
    title: 'Reserve less CPU for background multimedia',
    description:
      'Lowers SystemResponsiveness from 20% to 10%, the minimum Windows honors, so the multimedia scheduler leaves more CPU for games.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    reg: [{ path: MM, name: 'SystemResponsiveness', kind: 'DWord', value: 10, def: 20 }]
  },
  {
    id: 'latency.mmcss',
    category: 'latency',
    title: 'Give games top multimedia priority',
    description:
      'Raises the MMCSS "Games" task to high scheduling category, CPU priority 6 and high I/O priority, which games that register with MMCSS get automatically.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: GAMES_TASK, name: 'GPU Priority', kind: 'DWord', value: 8, def: 8 },
      { path: GAMES_TASK, name: 'Priority', kind: 'DWord', value: 6, def: 2 },
      { path: GAMES_TASK, name: 'Scheduling Category', kind: 'String', value: 'High', def: 'Medium' },
      { path: GAMES_TASK, name: 'SFIO Priority', kind: 'String', value: 'High', def: 'Normal' }
    ]
  },
  {
    id: 'latency.gamemode',
    category: 'latency',
    title: 'Turn on Windows Game Mode',
    description:
      'Makes sure the built-in Game Mode is on. It pauses Windows Update installs and driver installs while a game runs. Works alongside Tachyon Game Mode.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\GameBar', name: 'AutoGameModeEnabled', kind: 'DWord', value: 1 },
      { path: 'HKCU\\Software\\Microsoft\\GameBar', name: 'AllowAutoGameMode', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'latency.timerglobal',
    category: 'latency',
    title: 'Let games set a global timer resolution',
    description:
      'Since Windows 10 2004 a timer request only affects the app that made it. This restores the old global behavior so 0.5 ms requests (from Tachyon or the game) reach everything.',
    impact: 2,
    risk: 'safe',
    reboot: true,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel', name: 'GlobalTimerResolutionRequests', kind: 'DWord', value: 1 }]
  },
  {
    id: 'latency.dyntick',
    category: 'latency',
    title: 'Turn off dynamic tick',
    description:
      'Keeps the system timer ticking at a steady rate instead of pausing it when idle. Reduces timer jitter on some boards at the cost of slightly higher idle power.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Changes the boot configuration. If BitLocker is on, Tachyon refuses until you suspend it, otherwise Windows would ask for your recovery key.',
    applicable: String.raw`return (Test-Admin)`,
    script: {
      check: String.raw`$v = Get-BcdValue 'disabledynamictick'; return ($null -ne $v -and $v -notmatch '^(No|Nein|Non|Nee|N.o|Nie)$')`,
      apply: String.raw`
        if (Test-BitLockerOn) { throw 'BitLocker is protecting the system drive. Suspend BitLocker first, then apply this.' }
        $prev = Get-BcdValue 'disabledynamictick'
        Assert-Native 'bcdedit.exe' @('/set', 'disabledynamictick', 'yes') | Out-Null
        # bcdedit prints Yes/No in the display language; store it as a boolean.
        return @{ had = ($null -ne $prev); on = ($null -ne $prev -and $prev -notmatch '^(No|Nein|Non|Nee|N.o|Nie)$') }`,
      revert: String.raw`
        if (Test-BitLockerOn) { throw 'BitLocker is protecting the system drive. Suspend BitLocker first, then revert this.' }
        if ($null -ne $State -and $State.had) {
          Assert-Native 'bcdedit.exe' @('/set', 'disabledynamictick', $(if ($State.on) { 'yes' } else { 'no' })) | Out-Null
        } else {
          Invoke-Native 'bcdedit.exe' @('/deletevalue', 'disabledynamictick') | Out-Null
        }`
    }
  },
  {
    id: 'latency.hpet',
    inherent: true,
    category: 'latency',
    title: 'Stop forcing the HPET platform clock',
    description:
      'Removes the "useplatformclock" boot flag if a tool or guide set it. Forcing HPET makes every timer read slower; modern Windows picks a better clock on its own.',
    impact: 2,
    risk: 'safe',
    reboot: true,
    applicable: String.raw`return (Test-Admin)`,
    script: {
      check: String.raw`return ($null -eq (Get-BcdValue 'useplatformclock'))`,
      // On by default: Windows only uses the platform clock when something forced it.
      apply: String.raw`
        $prev = Get-BcdValue 'useplatformclock'
        if ($null -ne $prev) {
          if (Test-BitLockerOn) { throw 'BitLocker is protecting the system drive. Suspend BitLocker first, then apply this.' }
          Assert-Native 'bcdedit.exe' @('/deletevalue', 'useplatformclock') | Out-Null
        }
        return @{ had = ($null -ne $prev) }`,
      revert: String.raw`
        if ($null -ne $State -and $State.had) { Assert-Native 'bcdedit.exe' @('/set', 'useplatformclock', 'true') | Out-Null }`
    }
  },

  {
    id: 'latency.hvci',
    category: 'latency',
    title: 'Turn off Memory Integrity',
    description:
      'Memory Integrity (HVCI) runs kernel code checks inside a virtual machine, which Microsoft notes can cost performance in games. Turning it off removes that overhead after a restart. Windows Security will show a warning while it is off.',
    impact: 2,
    risk: 'advanced',
    reboot: true,
    warning:
      'Memory Integrity blocks malicious and vulnerable drivers from taking over the Windows kernel. Turning it off lowers that protection. Some anti-cheat systems and work or school PCs require it; if a game refuses to start, turn this off again. If your organization enforces it, this change has no effect.',
    applicable: String.raw`return (Test-Path 'HKLM:\SYSTEM\CurrentControlSet\Control\DeviceGuard')`,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity', name: 'Enabled', kind: 'DWord', value: 0 }]
  },

  {
    id: 'latency.fth',
    category: 'latency',
    title: 'Turn off the Fault Tolerant Heap',
    description:
      'After an app crashes a few times, Windows quietly moves it to a slower, padded memory mode and keeps it there. Games that crashed once during a bad patch stay slow for good. This turns the feature off so every game uses the fast path.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\FTH', name: 'Enabled', kind: 'DWord', value: 0, def: 1 }]
  },

  /* ============================== GRAPHICS ============================== */
  {
    id: 'graphics.hags',
    category: 'graphics',
    title: 'Hardware-accelerated GPU scheduling',
    description:
      'Lets the GPU manage its own memory and work queue, which trims a little CPU overhead and latency. Required for DLSS Frame Generation.',
    impact: 2,
    risk: 'safe',
    reboot: true,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', name: 'HwSchMode', kind: 'DWord', value: 2 }]
  },
  {
    id: 'graphics.windowed',
    category: 'graphics',
    title: 'Optimizations for windowed games',
    description:
      'Upgrades older DirectX 10/11 games in borderless windows to the flip presentation model, which gives them fullscreen-level latency and allows VRR.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`return ([Environment]::OSVersion.Version.Build -ge 22000)`,
    script: {
      check: String.raw`$r = Read-Reg '${DWM_USER_GPU}' 'DirectXUserGlobalSettings'; return ($r.exists -and ([string]$r.value) -match 'SwapEffectUpgradeEnable=1;')`,
      apply: String.raw`
        $r = Read-Reg '${DWM_USER_GPU}' 'DirectXUserGlobalSettings'
        $cur = ''
        if ($r.exists) { $cur = [string]$r.value }
        $new = (($cur -replace 'SwapEffectUpgradeEnable=\d;', '') + 'SwapEffectUpgradeEnable=1;')
        Write-Reg '${DWM_USER_GPU}' 'DirectXUserGlobalSettings' 'String' $new
        return @{ saved = $r }`,
      revert: String.raw`
        if ($null -ne $State) { Restore-Reg '${DWM_USER_GPU}' 'DirectXUserGlobalSettings' $State.saved; return }
        $r = Read-Reg '${DWM_USER_GPU}' 'DirectXUserGlobalSettings'
        if ($r.exists) { Write-Reg '${DWM_USER_GPU}' 'DirectXUserGlobalSettings' 'String' (([string]$r.value) -replace 'SwapEffectUpgradeEnable=\d;', '') }`
    }
  },
  {
    id: 'graphics.gamedvr',
    category: 'graphics',
    title: 'Turn off background recording',
    description:
      'Disables Game DVR, which silently keeps encoding the last minutes of gameplay. Frees GPU encoder time and VRAM. Use OBS or your GPU app for clips instead.',
    impact: 3,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\System\\GameConfigStore', name: 'GameDVR_Enabled', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR', name: 'AppCaptureEnabled', kind: 'DWord', value: 0 },
      { path: `${POL}\\GameDVR`, name: 'AllowGameDVR', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'graphics.gamebar',
    category: 'graphics',
    title: 'Stop the Xbox Game Bar overlay',
    description: 'Stops Win+G and controller Xbox button from opening Game Bar, and hides its startup tips. Removes an overlay hook from every game.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\GameBar', name: 'UseNexusForGameBarEnabled', kind: 'DWord', value: 0 },
      { path: 'HKCU\\Software\\Microsoft\\GameBar', name: 'ShowStartupPanel', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'graphics.fso',
    category: 'graphics',
    title: 'Turn off fullscreen optimizations everywhere',
    description:
      'Gives exclusive-fullscreen games real exclusive fullscreen instead of a borderless window in disguise. Helps some older titles; per-game control is on the Games page.',
    impact: 2,
    risk: 'moderate',
    reboot: false,
    reg: [
      { path: 'HKCU\\System\\GameConfigStore', name: 'GameDVR_FSEBehaviorMode', kind: 'DWord', value: 2 },
      { path: 'HKCU\\System\\GameConfigStore', name: 'GameDVR_FSEBehavior', kind: 'DWord', value: 2 },
      { path: 'HKCU\\System\\GameConfigStore', name: 'GameDVR_HonorUserFSEBehaviorMode', kind: 'DWord', value: 1 },
      { path: 'HKCU\\System\\GameConfigStore', name: 'GameDVR_DXGIHonorFSEWindowsCompatible', kind: 'DWord', value: 1 },
      { path: 'HKCU\\System\\GameConfigStore', name: 'GameDVR_EFSEFeatureFlags', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'graphics.msi',
    category: 'graphics',
    title: 'Message-signaled interrupts for the GPU',
    description:
      'Switches your graphics card from shared line-based interrupts to MSI, which cuts interrupt latency and DPC spikes. Most new drivers already do this; Tachyon makes sure.',
    impact: 2,
    risk: 'moderate',
    reboot: true,
    inherent: true,
    applicable: String.raw`return (@(Get-PnpDevice -Class Display -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -like 'PCI\*' }).Count -gt 0)`,
    script: {
      check: String.raw`
        $devs = @(Get-PnpDevice -Class Display -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -like 'PCI\*' })
        if ($devs.Count -eq 0) { return $false }
        foreach ($d in $devs) {
          if (-not (Test-RegEq "HKLM\SYSTEM\CurrentControlSet\Enum\$($d.InstanceId)\Device Parameters\Interrupt Management\MessageSignaledInterruptProperties" 'MSISupported' 1)) { return $false }
        }
        return $true`,
      apply: String.raw`
        $saved = @()
        foreach ($d in @(Get-PnpDevice -Class Display -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -like 'PCI\*' })) {
          $p = "HKLM\SYSTEM\CurrentControlSet\Enum\$($d.InstanceId)\Device Parameters\Interrupt Management\MessageSignaledInterruptProperties"
          $saved += @{ path = $p; prev = (Read-Reg $p 'MSISupported') }
          Write-Reg $p 'MSISupported' 'DWord' 1
        }
        return @{ items = $saved }`,
      revert: String.raw`
        if ($null -eq $State) { return }
        foreach ($i in @($State.items)) { Restore-Reg $i.path 'MSISupported' $i.prev }`
    }
  },
  {
    id: 'graphics.ulps',
    category: 'graphics',
    title: 'Turn off AMD ULPS',
    description:
      'Disables Ultra Low Power State on AMD Radeon cards, which can cause clock drops, flicker and slow wake-ups on secondary monitors and multi-GPU systems.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    applicable: String.raw`
      foreach ($s in (Get-SubKeyNames '${DISPLAY_CLASS}' | Where-Object { $_ -match '^\d{4}$' })) {
        if ((Read-Reg "${DISPLAY_CLASS}\$s" 'EnableUlps').exists) { return $true }
      }
      return $false`,
    script: {
      check: String.raw`
        $found = $false
        foreach ($s in (Get-SubKeyNames '${DISPLAY_CLASS}' | Where-Object { $_ -match '^\d{4}$' })) {
          $r = Read-Reg "${DISPLAY_CLASS}\$s" 'EnableUlps'
          if ($r.exists) { $found = $true; if ([int]$r.value -ne 0) { return $false } }
        }
        return $found`,
      apply: String.raw`
        $saved = @()
        foreach ($s in (Get-SubKeyNames '${DISPLAY_CLASS}' | Where-Object { $_ -match '^\d{4}$' })) {
          $p = "${DISPLAY_CLASS}\$s"
          $r = Read-Reg $p 'EnableUlps'
          if ($r.exists) { $saved += @{ path = $p; prev = $r }; Write-Reg $p 'EnableUlps' 'DWord' 0 }
        }
        return @{ items = $saved }`,
      revert: String.raw`
        if ($null -ne $State) { foreach ($i in @($State.items)) { Restore-Reg $i.path 'EnableUlps' $i.prev }; return }
        foreach ($s in (Get-SubKeyNames '${DISPLAY_CLASS}' | Where-Object { $_ -match '^\d{4}$' })) {
          if ((Read-Reg "${DISPLAY_CLASS}\$s" 'EnableUlps').exists) { Write-Reg "${DISPLAY_CLASS}\$s" 'EnableUlps' 'DWord' 1 }
        }`
    }
  },
  {
    id: 'graphics.nvidia',
    category: 'graphics',
    title: 'NVIDIA global profile for performance',
    description:
      'Edits the NVIDIA driver global profile: prefer maximum performance, Low Latency Mode on, threaded optimization on, texture filtering set to high performance. Original values are restored when you turn it off.',
    impact: 3,
    risk: 'safe',
    reboot: false,
    native: nvidiaDrs
  },
  {
    id: 'graphics.nvtelemetry',
    category: 'graphics',
    title: 'Turn off NVIDIA telemetry',
    description: 'Opts out of NVIDIA driver data collection and disables the telemetry container on drivers that still ship it.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`return (Test-Path 'HKLM:\SOFTWARE\NVIDIA Corporation')`,
    reg: [
      { path: 'HKLM\\SOFTWARE\\NVIDIA Corporation\\NvControlPanel2\\Client', name: 'OptInOrOutPreference', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\NVIDIA Corporation\\Global\\FTS', name: 'EnableRID44231', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\NVIDIA Corporation\\Global\\FTS', name: 'EnableRID64640', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\NVIDIA Corporation\\Global\\FTS', name: 'EnableRID66610', kind: 'DWord', value: 0 }
    ],
    services: [{ name: 'NvTelemetryContainer', start: 4, def: 2 }]
  },

  {
    id: 'graphics.mpo',
    category: 'graphics',
    title: 'Turn off multiplane overlays',
    description:
      'Multiplane overlays let Windows hand windowed games and video straight to the display. On some NVIDIA and AMD drivers they cause flicker, black flashes and stutter in borderless games and browsers. Turn this on only if you see those; otherwise overlays are the faster path.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\Dwm', name: 'OverlayTestMode', kind: 'DWord', value: 5 }]
  },

  /* ============================== INPUT ============================== */
  {
    id: 'input.mouseaccel',
    category: 'input',
    title: 'Turn off mouse acceleration',
    description:
      'Disables "Enhance pointer precision" so the cursor moves the same distance for the same hand movement, whatever the speed. Essential for consistent aim.',
    impact: 3,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Control Panel\\Mouse', name: 'MouseSpeed', kind: 'String', value: '0', def: '1' },
      { path: 'HKCU\\Control Panel\\Mouse', name: 'MouseThreshold1', kind: 'String', value: '0', def: '6' },
      { path: 'HKCU\\Control Panel\\Mouse', name: 'MouseThreshold2', kind: 'String', value: '0', def: '10' }
    ],
    after: { apply: () => setMouseAcceleration(false), revert: () => setMouseAcceleration(true) }
  },
  {
    id: 'input.keyboard',
    category: 'input',
    title: 'Fastest key repeat',
    description: 'Sets the shortest repeat delay and the fastest repeat rate, so held keys respond sooner in menus, chat and builders.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Control Panel\\Keyboard', name: 'KeyboardDelay', kind: 'String', value: '0', def: '1' },
      { path: 'HKCU\\Control Panel\\Keyboard', name: 'KeyboardSpeed', kind: 'String', value: '31', def: '31' }
    ]
  },
  {
    id: 'input.stickykeys',
    category: 'input',
    title: 'Stop Sticky Keys pop-ups',
    description: 'Turns off the shortcuts that open Sticky, Filter and Toggle Keys when you tap Shift five times or hold it, which alt-tabs you out mid-match.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Control Panel\\Accessibility\\StickyKeys', name: 'Flags', kind: 'String', value: '506', def: '510' },
      { path: 'HKCU\\Control Panel\\Accessibility\\Keyboard Response', name: 'Flags', kind: 'String', value: '122', def: '126' },
      { path: 'HKCU\\Control Panel\\Accessibility\\ToggleKeys', name: 'Flags', kind: 'String', value: '58', def: '62' }
    ]
  },

  {
    id: 'input.usbpower',
    category: 'input',
    title: 'Keep controllers and USB devices awake',
    description:
      'Clears "Allow the computer to turn off this device to save power" on USB hubs, input devices and Bluetooth radios. Stops controllers, wireless dongles and headsets from dropping out or taking a moment to wake after you stop touching them.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`return (@(Get-UsbPowerDevices).Count -gt 0)`,
    script: {
      check: String.raw`
        $d = @(Get-UsbPowerDevices)
        if ($d.Count -eq 0) { return $false }
        foreach ($x in $d) { if ($x.Enable) { return $false } }
        return $true`,
      apply: String.raw`
        $saved = @()
        try {
          foreach ($x in @(Get-UsbPowerDevices)) {
            if (-not $x.Enable) { continue }
            Set-CimInstance -InputObject $x -Property @{ Enable = $false } -ErrorAction Stop
            $saved += @{ name = [string]$x.InstanceName }
          }
        } catch {
          foreach ($x in @(Get-UsbPowerDevices)) {
            if (@($saved | ForEach-Object { $_.name }) -contains [string]$x.InstanceName) { Set-CimInstance -InputObject $x -Property @{ Enable = $true } -ErrorAction SilentlyContinue }
          }
          throw
        }
        return @{ items = $saved }`,
      revert: String.raw`
        # Without a backup, turn it back on everywhere: Windows enables it by default.
        $names = $null
        if ($null -ne $State) { $names = @(@($State.items) | ForEach-Object { [string]$_.name }) }
        foreach ($x in @(Get-UsbPowerDevices)) {
          if ($x.Enable) { continue }
          if ($null -eq $names -or $names -contains [string]$x.InstanceName) { Set-CimInstance -InputObject $x -Property @{ Enable = $true } -ErrorAction SilentlyContinue }
        }`
    }
  },
  {
    id: 'input.swiftpair',
    category: 'input',
    title: 'Stop Bluetooth pairing scans',
    description:
      'Turns off Swift Pair, which keeps the Bluetooth radio scanning for nearby devices to offer pairing pop-ups. Leaves more radio time for a Bluetooth controller or headset, and no pop-ups mid-match. Pairing from Settings still works.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Bluetooth', name: 'QuickPair', kind: 'DWord', value: 0, def: 1 }]
  },

  /* ============================== NETWORK ============================== */
  // Adapter tweaks only touch the connection Windows routes internet traffic through (see
  // Get-PrimaryAdapter), so a Wi-Fi card is left alone while you play on a cable and the other
  // way round. Re-applying after switching connections adds the new adapter's originals to the
  // backup instead of replacing it.
  {
    id: 'net.nagle',
    category: 'network',
    title: "Turn off Nagle's algorithm",
    description:
      'Sends small packets immediately and acknowledges every packet instead of batching them. Lowers latency for games that use TCP. Applied to the connection you are using.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`return ($null -ne (Get-PrimaryAdapter))`,
    script: {
      check: String.raw`
        $a = Get-PrimaryAdapter
        if (-not $a) { return $false }
        $p = "HKLM\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces\$($a.InterfaceGuid)"
        return ((Test-RegEq $p 'TcpAckFrequency' 1) -and (Test-RegEq $p 'TCPNoDelay' 1))`,
      apply: String.raw`
        $a = Get-PrimaryAdapter
        if (-not $a) { throw 'No connected network adapter found' }
        $p = "HKLM\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces\$($a.InterfaceGuid)"
        $saved = @(@{ path = $p; ack = (Read-Reg $p 'TcpAckFrequency'); nd = (Read-Reg $p 'TCPNoDelay') })
        Write-Reg $p 'TcpAckFrequency' 'DWord' 1
        Write-Reg $p 'TCPNoDelay' 'DWord' 1
        return @{ items = $saved }`,
      revert: String.raw`
        if ($null -ne $State) {
          foreach ($i in @($State.items)) { Restore-Reg $i.path 'TcpAckFrequency' $i.ack; Restore-Reg $i.path 'TCPNoDelay' $i.nd }
          return
        }
        $a = Get-PrimaryAdapter
        if (-not $a) { return }
        $p = "HKLM\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces\$($a.InterfaceGuid)"
        Remove-Reg $p 'TcpAckFrequency'; Remove-Reg $p 'TCPNoDelay'`
    }
  },
  {
    id: 'net.throttle',
    category: 'network',
    title: 'Turn off network throttling',
    description:
      'Removes the cap Windows puts on non-multimedia network traffic while audio or video plays, so game packets are never held back by a music stream.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    reg: [{ path: MM, name: 'NetworkThrottlingIndex', kind: 'DWord', value: 0xffffffff, def: 10 }]
  },
  {
    id: 'net.tcp',
    inherent: true,
    category: 'network',
    title: 'Tune the TCP stack',
    description:
      'Sets receive-window auto-tuning to Normal, turns on Receive Side Scaling so packet work spreads across cores, and turns off window-scaling heuristics.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    script: {
      // These are also the Windows defaults, so on most PCs there is nothing to undo.
      check: String.raw`
        $t = Get-NetTCPSetting -SettingName Internet -ErrorAction SilentlyContinue
        $g = Get-NetOffloadGlobalSetting -ErrorAction SilentlyContinue
        return ($null -ne $t -and "$($t.AutoTuningLevelLocal)" -eq 'Normal' -and "$($g.ReceiveSideScaling)" -eq 'Enabled')`,
      apply: String.raw`
        $t = Get-NetTCPSetting -SettingName Internet -ErrorAction SilentlyContinue
        $g = Get-NetOffloadGlobalSetting -ErrorAction SilentlyContinue
        $st = @{ tuning = "$($t.AutoTuningLevelLocal)"; rss = "$($g.ReceiveSideScaling)" }
        Assert-Native 'netsh.exe' @('int', 'tcp', 'set', 'global', 'autotuninglevel=normal') | Out-Null
        Set-NetOffloadGlobalSetting -ReceiveSideScaling Enabled -ErrorAction Stop
        Invoke-Native 'netsh.exe' @('int', 'tcp', 'set', 'heuristics', 'disabled') | Out-Null
        return $st`,
      revert: String.raw`
        if ($null -eq $State) { return }
        if ($State.tuning) { Invoke-Native 'netsh.exe' @('int', 'tcp', 'set', 'global', "autotuninglevel=$($State.tuning.ToLowerInvariant())") | Out-Null }
        if ($State.rss -eq 'Disabled') { Set-NetOffloadGlobalSetting -ReceiveSideScaling Disabled -ErrorAction SilentlyContinue }`
    }
  },
  {
    id: 'net.nicpower',
    category: 'network',
    title: 'Turn off network adapter power saving',
    description:
      'Disables Energy-Efficient Ethernet, Green Ethernet, driver power saving and "allow the computer to turn off this device" on the adapter you are connected through. Prevents link micro-sleeps that show up as ping spikes.',
    impact: 2,
    risk: 'safe',
    reboot: true,
    applicable: String.raw`return ($null -ne (Get-PrimaryAdapter))`,
    script: {
      check: String.raw`
        $keys = @('*EEE','EEELinkAdvertisement','AdvancedEEE','EnableGreenEthernet','GreenEthernet','PowerSavingMode','ULPMode')
        $a = Get-PrimaryAdapter
        if (-not $a) { return $false }
        foreach ($p in @(Get-NetAdapterAdvancedProperty -Name $a.Name -AllProperties -ErrorAction SilentlyContinue | Where-Object { $keys -contains $_.RegistryKeyword })) {
          if ("$($p.RegistryValue)" -ne '0') { return $false }
        }
        return -not (Test-AdapterMaySleep $a)`,
      apply: String.raw`
        $keys = @('*EEE','EEELinkAdvertisement','AdvancedEEE','EnableGreenEthernet','GreenEthernet','PowerSavingMode','ULPMode')
        $a = Get-PrimaryAdapter
        if (-not $a) { throw 'No connected network adapter found' }
        $saved = @()
        foreach ($p in @(Get-NetAdapterAdvancedProperty -Name $a.Name -AllProperties -ErrorAction SilentlyContinue | Where-Object { $keys -contains $_.RegistryKeyword })) {
          $saved += @{ adapter = $a.Name; key = $p.RegistryKeyword; value = "$($p.RegistryValue)" }
          Set-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $p.RegistryKeyword -RegistryValue '0' -NoRestart -ErrorAction SilentlyContinue
        }
        $k = Get-AdapterDriverKey $a
        if ($k -and (Test-AdapterMaySleep $a)) {
          $prev = (Get-ItemProperty -LiteralPath $k -Name PnPCapabilities -ErrorAction SilentlyContinue).PnPCapabilities
          $saved += @{ adapter = $a.Name; key = '@pm'; path = $k; value = $prev }
          Set-ItemProperty -LiteralPath $k -Name PnPCapabilities -Value ([int](([uint32]$prev) -bor 0x18)) -Type DWord -ErrorAction Stop
        }
        return @{ items = $saved }`,
      revert: String.raw`
        if ($null -eq $State) {
          # No backup: put back what the driver ships with.
          $keys = @('*EEE','EEELinkAdvertisement','AdvancedEEE','EnableGreenEthernet','GreenEthernet','PowerSavingMode','ULPMode')
          $a = Get-PrimaryAdapter
          if (-not $a) { return }
          foreach ($p in @(Get-NetAdapterAdvancedProperty -Name $a.Name -AllProperties -ErrorAction SilentlyContinue | Where-Object { $keys -contains $_.RegistryKeyword })) {
            $def = "$($p.DefaultRegistryValue)"
            if ($def) { Set-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $p.RegistryKeyword -RegistryValue $def -NoRestart -ErrorAction SilentlyContinue }
          }
          $k = Get-AdapterDriverKey $a
          if ($k) { Remove-ItemProperty -LiteralPath $k -Name PnPCapabilities -ErrorAction SilentlyContinue }
          return
        }
        foreach ($i in @($State.items)) {
          if ($i.key -eq '@pm') {
            if (-not $i.path -or -not (Test-Path -LiteralPath $i.path)) { continue }
            if ($null -eq $i.value) { Remove-ItemProperty -LiteralPath $i.path -Name PnPCapabilities -ErrorAction SilentlyContinue }
            else { Set-ItemProperty -LiteralPath $i.path -Name PnPCapabilities -Value ([int]$i.value) -Type DWord }
          }
          else { Set-NetAdapterAdvancedProperty -Name $i.adapter -RegistryKeyword $i.key -RegistryValue $i.value -NoRestart -ErrorAction SilentlyContinue }
        }`
    }
  },
  {
    id: 'net.niclatency',
    category: 'network',
    title: 'Low-latency Ethernet settings',
    description:
      'Turns off interrupt moderation, flow control and large send offload on your wired adapter, so each packet is handed to Windows the moment it arrives instead of being batched. Trades a little CPU time for steadier ping. Only offered while you are on a cable.',
    impact: 2,
    risk: 'moderate',
    reboot: true,
    applicable: String.raw`
      $a = Get-PrimaryAdapter
      if (-not $a -or "$($a.PhysicalMediaType)" -notmatch '802\.3') { return $false }
      $keys = @('*InterruptModeration','*FlowControl','*LsoV2IPv4','*LsoV2IPv6')
      return (@(Get-NetAdapterAdvancedProperty -Name $a.Name -AllProperties -ErrorAction SilentlyContinue | Where-Object { $keys -contains $_.RegistryKeyword }).Count -gt 0)`,
    script: {
      check: String.raw`
        $keys = @('*InterruptModeration','*FlowControl','*LsoV2IPv4','*LsoV2IPv6')
        $a = Get-PrimaryAdapter
        if (-not $a) { return $false }
        $seen = 0
        foreach ($p in @(Get-NetAdapterAdvancedProperty -Name $a.Name -AllProperties -ErrorAction SilentlyContinue | Where-Object { $keys -contains $_.RegistryKeyword })) {
          $seen++
          if ("$($p.RegistryValue)" -ne '0') { return $false }
        }
        return ($seen -gt 0)`,
      apply: String.raw`
        $keys = @('*InterruptModeration','*FlowControl','*LsoV2IPv4','*LsoV2IPv6')
        $a = Get-PrimaryAdapter
        if (-not $a) { throw 'No connected network adapter found' }
        $saved = @()
        try {
          foreach ($p in @(Get-NetAdapterAdvancedProperty -Name $a.Name -AllProperties -ErrorAction SilentlyContinue | Where-Object { $keys -contains $_.RegistryKeyword })) {
            $v = "$($p.RegistryValue)"
            if ($v -eq '0') { continue }
            Set-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $p.RegistryKeyword -RegistryValue '0' -NoRestart -ErrorAction Stop
            $saved += @{ adapter = $a.Name; key = $p.RegistryKeyword; value = $v }
          }
        } catch {
          foreach ($i in $saved) { Set-NetAdapterAdvancedProperty -Name $i.adapter -RegistryKeyword $i.key -RegistryValue $i.value -NoRestart -ErrorAction SilentlyContinue }
          throw
        }
        return @{ items = $saved }`,
      revert: String.raw`
        if ($null -eq $State) {
          # No backup: drivers ship with all of these on.
          $keys = @('*InterruptModeration','*FlowControl','*LsoV2IPv4','*LsoV2IPv6')
          $a = Get-PrimaryAdapter
          if (-not $a) { return }
          foreach ($p in @(Get-NetAdapterAdvancedProperty -Name $a.Name -AllProperties -ErrorAction SilentlyContinue | Where-Object { $keys -contains $_.RegistryKeyword })) {
            $def = "$($p.DefaultRegistryValue)"
            if ($def) { Set-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $p.RegistryKeyword -RegistryValue $def -NoRestart -ErrorAction SilentlyContinue }
          }
          return
        }
        foreach ($i in @($State.items)) { Set-NetAdapterAdvancedProperty -Name $i.adapter -RegistryKeyword $i.key -RegistryValue $i.value -NoRestart -ErrorAction SilentlyContinue }`
    }
  },
  {
    id: 'net.wifi',
    category: 'network',
    title: 'Low-latency Wi-Fi settings',
    description:
      'Sets the Wi-Fi driver to roam as little as possible, prefer 5 GHz, and stop power saving, packet coalescing and MIMO power save. Background roaming scans are the usual cause of a ping spike every minute or so on Wi-Fi. Wi-Fi reconnects once, for a few seconds, when this changes. Only offered while you are on Wi-Fi.',
    impact: 3,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`
      $a = Get-PrimaryAdapter
      if (-not $a -or "$($a.PhysicalMediaType)" -notmatch '802\.11') { return $false }
      return (@(Get-WifiTuning $a).Count -gt 0)`,
    script: {
      check: String.raw`
        $a = Get-PrimaryAdapter
        if (-not $a) { return $false }
        $t = @(Get-WifiTuning $a)
        if ($t.Count -eq 0) { return $false }
        foreach ($x in $t) { if ($x.current -ne $x.want) { return $false } }
        return $true`,
      apply: String.raw`
        $a = Get-PrimaryAdapter
        if (-not $a) { throw 'No connected network adapter found' }
        $saved = @()
        try {
          foreach ($x in @(Get-WifiTuning $a)) {
            if ($x.current -eq $x.want) { continue }
            Set-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $x.key -RegistryValue $x.want -NoRestart -ErrorAction Stop
            $saved += @{ adapter = $a.Name; key = $x.key; value = $x.current }
          }
        } catch {
          foreach ($i in $saved) { Set-NetAdapterAdvancedProperty -Name $i.adapter -RegistryKeyword $i.key -RegistryValue $i.value -NoRestart -ErrorAction SilentlyContinue }
          throw
        }
        # The driver picks the new values up when the adapter restarts; this drops Wi-Fi for a few seconds.
        if ($saved.Count -gt 0) { Restart-AdapterAndWait $a.Name }
        return @{ items = $saved }`,
      revert: String.raw`
        $names = @()
        if ($null -eq $State) {
          $a = Get-PrimaryAdapter
          if (-not $a) { return }
          foreach ($x in @(Get-WifiTuning $a)) {
            $p = Get-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $x.key -ErrorAction SilentlyContinue
            $def = "$($p.DefaultRegistryValue)"
            if ($def) { Set-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $x.key -RegistryValue $def -NoRestart -ErrorAction SilentlyContinue; $names += $a.Name }
          }
        } else {
          foreach ($i in @($State.items)) {
            Set-NetAdapterAdvancedProperty -Name $i.adapter -RegistryKeyword $i.key -RegistryValue $i.value -NoRestart -ErrorAction SilentlyContinue
            $names += $i.adapter
          }
        }
        foreach ($n in @($names | Select-Object -Unique)) {
          if (Get-NetAdapter -Name $n -ErrorAction SilentlyContinue) { Restart-AdapterAndWait $n }
        }`
    }
  },
  {
    id: 'net.wifipower',
    category: 'network',
    title: 'Wi-Fi at maximum performance',
    description:
      'Sets "Wireless Adapter Settings" on your current power plan to Maximum Performance, so Windows never asks the Wi-Fi card to doze between packets. Only offered while you are on Wi-Fi.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`
      if ((Get-ConnectionType) -ne 'wifi') { return $false }
      return ($null -ne (Get-PowerValue 'SCHEME_CURRENT' '${WIFI_SUB}' '${WIFI_POWER}'))`,
    script: currentPlanSetting(WIFI_SUB, WIFI_POWER, 0, 0)
  },
  {
    id: 'net.dns',
    category: 'network',
    title: 'Use Cloudflare DNS',
    description:
      'Points the connection you are using at 1.1.1.1 / 1.0.0.1 (and the IPv6 equivalents), usually the fastest public resolver. Turning this off restores your previous DNS, including automatic DHCP.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`return ($null -ne (Get-PrimaryAdapter))`,
    script: {
      check: String.raw`
        $a = Get-PrimaryAdapter
        if (-not $a) { return $false }
        $s = @((Get-DnsClientServerAddress -InterfaceIndex $a.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue).ServerAddresses)
        return ($s.Count -gt 0 -and $s[0] -eq '1.1.1.1')`,
      apply: String.raw`
        $a = Get-PrimaryAdapter
        if (-not $a) { throw 'No connected network adapter found' }
        $g = $a.InterfaceGuid
        $v4 = Read-Reg "HKLM\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces\$g" 'NameServer'
        $v6 = Read-Reg "HKLM\SYSTEM\CurrentControlSet\Services\Tcpip6\Parameters\Interfaces\$g" 'NameServer'
        $saved = @(@{ index = $a.InterfaceIndex; v4 = $(if ($v4.exists) { [string]$v4.value } else { '' }); v6 = $(if ($v6.exists) { [string]$v6.value } else { '' }) })
        Set-DnsClientServerAddress -InterfaceIndex $a.InterfaceIndex -ServerAddresses @('1.1.1.1', '1.0.0.1', '2606:4700:4700::1111', '2606:4700:4700::1001') -ErrorAction Stop
        Clear-DnsClientCache -ErrorAction SilentlyContinue
        return @{ items = $saved }`,
      revert: String.raw`
        $items = @()
        if ($null -ne $State) { $items = @($State.items) }
        else { $a = Get-PrimaryAdapter; if ($a) { $items = @(@{ index = $a.InterfaceIndex; v4 = ''; v6 = '' }) } }
        foreach ($i in $items) {
          $list = @(([string]$i.v4 + ',' + [string]$i.v6) -split '[,\s]+' | Where-Object { $_ })
          if ($list.Count -eq 0) { Set-DnsClientServerAddress -InterfaceIndex $i.index -ResetServerAddresses -ErrorAction SilentlyContinue }
          else { Set-DnsClientServerAddress -InterfaceIndex $i.index -ServerAddresses $list -ErrorAction SilentlyContinue }
        }
        Clear-DnsClientCache -ErrorAction SilentlyContinue`
    }
  },
  {
    id: 'net.qos',
    category: 'network',
    title: 'Release reserved QoS bandwidth',
    description: 'Sets the QoS Packet Scheduler bandwidth limit to 0%, so no share of your connection is held back for prioritized system traffic.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\Psched`, name: 'NonBestEffortLimit', kind: 'DWord', value: 0 }]
  },
  {
    id: 'net.do',
    category: 'network',
    title: 'Stop peer-to-peer update sharing',
    description:
      'Delivery Optimization uploads Windows updates to other PCs on the internet using your bandwidth. This keeps downloads, but only from Microsoft.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\DeliveryOptimization`, name: 'DODownloadMode', kind: 'DWord', value: 0 }]
  },

  /* ============================== MEMORY & STORAGE ============================== */
  {
    id: 'memory.pagingexec',
    category: 'memory',
    title: 'Keep the kernel in RAM',
    description: 'Stops Windows from paging kernel-mode drivers and system code to disk, avoiding hitches when they are needed again. Best with 16 GB of RAM or more.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management', name: 'DisablePagingExecutive', kind: 'DWord', value: 1, def: 0 }]
  },
  {
    id: 'memory.compression',
    category: 'memory',
    title: 'Turn off memory compression',
    description:
      'Stops Windows from compressing idle memory pages, which costs CPU time. Only worth it with 32 GB of RAM or more; with less RAM, compression helps.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    applicable: String.raw`return (Test-Admin)`,
    script: {
      check: String.raw`return (-not (Get-MMAgent).MemoryCompression)`,
      apply: String.raw`Disable-MMAgent -MemoryCompression -ErrorAction Stop; return @{ ok = $true }`,
      revert: String.raw`Enable-MMAgent -MemoryCompression -ErrorAction Stop`
    }
  },
  {
    id: 'memory.lastaccess',
    category: 'memory',
    title: 'Stop last-access timestamps',
    description: 'Stops NTFS from writing a timestamp every time a file is read. Fewer disk writes while games stream assets.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem', name: 'NtfsDisableLastAccessUpdate', kind: 'DWord', value: 0x80000001, def: 0x80000002 }]
  },
  {
    id: 'memory.8dot3',
    category: 'memory',
    title: 'Stop creating 8.3 short file names',
    description: 'Stops NTFS from generating legacy DOS-style names for every new file, which speeds up folders with many files such as shader caches.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem', name: 'NtfsDisable8dot3NameCreation', kind: 'DWord', value: 1, def: 2 }]
  },

  /* ============================== SERVICES ============================== */
  {
    id: 'services.sysmain',
    category: 'services',
    title: 'Turn off SysMain (Superfetch)',
    description:
      'SysMain preloads apps into RAM and can cause disk and CPU bursts mid-game. On an SSD the speed-up it gives is small. Keep it if Windows is on a hard drive.',
    impact: 2,
    risk: 'moderate',
    reboot: false,
    services: [{ name: 'SysMain', start: 4, def: 2 }]
  },
  {
    id: 'services.search',
    category: 'services',
    title: 'Turn off search indexing',
    description: 'Stops the Windows Search indexer from crawling your files in the background. Start menu file search becomes slower; app search still works.',
    impact: 2,
    risk: 'advanced',
    reboot: false,
    services: [{ name: 'WSearch', start: 4, def: 2 }]
  },
  {
    id: 'services.spooler',
    category: 'services',
    title: 'Turn off the print spooler',
    description: 'Only if you never print. Frees a background service and closes a long history of spooler security holes.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    services: [{ name: 'Spooler', start: 4, def: 2 }]
  },
  {
    id: 'services.unused',
    category: 'services',
    title: 'Turn off rarely used services',
    description: 'Disables Fax, Downloaded Maps Manager and Retail Demo, which almost no gaming PC uses.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    services: [
      { name: 'Fax', start: 4, def: 3 },
      { name: 'MapsBroker', start: 4, def: 2 },
      { name: 'RetailDemo', start: 4, def: 3 }
    ]
  },

  {
    id: 'services.xbox',
    category: 'services',
    title: 'Turn off Xbox services',
    description:
      'Disables Xbox Live sign-in, cloud saves and networking services. They start in the background on every PC, including ones that never use Xbox or Game Pass. Steam, Epic and other launchers are not affected.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Games that sign in with an Xbox account, such as Minecraft, Forza and anything from Game Pass, cannot sign in or sync saves while this is on.',
    services: [
      { name: 'XblAuthManager', start: 4, def: 3 },
      { name: 'XblGameSave', start: 4, def: 3 },
      { name: 'XboxNetApiSvc', start: 4, def: 3 }
    ]
  },

  /* ============================== PRIVACY & BACKGROUND ============================== */
  {
    id: 'privacy.telemetry',
    category: 'privacy',
    title: 'Minimize Windows telemetry',
    description:
      'Sets diagnostic data to the lowest level your edition allows and disables the Connected User Experiences service that uploads it in the background.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: `${POL}\\DataCollection`, name: 'AllowTelemetry', kind: 'DWord', value: 0 },
      { path: `${POL}\\DataCollection`, name: 'DoNotShowFeedbackNotifications', kind: 'DWord', value: 1 }
    ],
    services: [
      { name: 'DiagTrack', start: 4, def: 2 },
      { name: 'dmwappushservice', start: 4, def: 3 }
    ]
  },
  {
    id: 'privacy.adid',
    category: 'privacy',
    title: 'Turn off the advertising ID',
    description: 'Stops apps from using a per-user ID to personalize ads across apps.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo', name: 'Enabled', kind: 'DWord', value: 0, def: 1 },
      { path: `${POL}\\AdvertisingInfo`, name: 'DisabledByGroupPolicy', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'privacy.activity',
    category: 'privacy',
    title: 'Turn off activity history',
    description: 'Stops Windows from recording which apps and files you open and uploading the timeline.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: `${POL}\\System`, name: 'EnableActivityFeed', kind: 'DWord', value: 0 },
      { path: `${POL}\\System`, name: 'PublishUserActivities', kind: 'DWord', value: 0 },
      { path: `${POL}\\System`, name: 'UploadUserActivities', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'privacy.bing',
    category: 'privacy',
    title: 'Keep Start search local',
    description: 'Removes Bing web results from Start menu search, which makes search faster and keeps what you type on your PC.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Policies\\Microsoft\\Windows\\Explorer', name: 'DisableSearchBoxSuggestions', kind: 'DWord', value: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Search', name: 'BingSearchEnabled', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'privacy.tips',
    category: 'privacy',
    title: 'Turn off tips, suggestions and silent app installs',
    description: 'Stops Start, Settings and the lock screen from showing promotions, and stops Windows from installing suggested apps on its own.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: CDM, name: 'SubscribedContent-338388Enabled', kind: 'DWord', value: 0, def: 1 },
      { path: CDM, name: 'SubscribedContent-338389Enabled', kind: 'DWord', value: 0, def: 1 },
      { path: CDM, name: 'SubscribedContent-353694Enabled', kind: 'DWord', value: 0, def: 1 },
      { path: CDM, name: 'SubscribedContent-353696Enabled', kind: 'DWord', value: 0, def: 1 },
      { path: CDM, name: 'SystemPaneSuggestionsEnabled', kind: 'DWord', value: 0, def: 1 },
      { path: CDM, name: 'SilentInstalledAppsEnabled', kind: 'DWord', value: 0, def: 1 },
      { path: CDM, name: 'SoftLandingEnabled', kind: 'DWord', value: 0, def: 1 }
    ]
  },
  {
    id: 'privacy.bgapps',
    category: 'privacy',
    title: 'Stop Store apps running in the background',
    description:
      'Blocks Microsoft Store apps from running when you are not using them. Desktop apps are not affected. Store apps such as Phone Link stop sending notifications.',
    impact: 2,
    risk: 'moderate',
    reboot: false,
    reg: [
      { path: `${POL}\\AppPrivacy`, name: 'LetAppsRunInBackground', kind: 'DWord', value: 2 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications', name: 'GlobalUserDisabled', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'privacy.copilot',
    category: 'privacy',
    title: 'Turn off Copilot in Windows',
    description: 'Applies the Windows policy that turns off the built-in Copilot sidebar and its taskbar button.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Policies\\Microsoft\\Windows\\WindowsCopilot', name: 'TurnOffWindowsCopilot', kind: 'DWord', value: 1 },
      { path: `${POL}\\WindowsCopilot`, name: 'TurnOffWindowsCopilot', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'privacy.recall',
    category: 'privacy',
    title: 'Turn off Recall snapshots',
    description: 'Stops Windows Recall from taking and analyzing screenshots of your activity on Copilot+ PCs.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Policies\\Microsoft\\Windows\\WindowsAI', name: 'DisableAIDataAnalysis', kind: 'DWord', value: 1 },
      { path: `${POL}\\WindowsAI`, name: 'DisableAIDataAnalysis', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'privacy.widgets',
    category: 'privacy',
    title: 'Turn off Widgets',
    description:
      'Removes the Widgets board and its news feed, which keeps a WebView process and network traffic running all the time. Newer Windows 11 builds protect this setting from apps; there, turn Widgets off in Settings, Personalization, Taskbar.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    // Windows' User Choice Protection driver blocks every app from writing this policy. Tachyon does not work around it.
    applicable: String.raw`$d = Get-Service UCPD -ErrorAction SilentlyContinue; return (-not $d -or $d.Status -ne 'Running')`,
    reg: [{ path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Dsh', name: 'AllowNewsAndInterests', kind: 'DWord', value: 0 }]
  },
  {
    id: 'privacy.edge',
    category: 'privacy',
    title: 'Stop Edge running in the background',
    description: 'Turns off Startup Boost and background mode, so Microsoft Edge uses no RAM or CPU when its window is closed.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge', name: 'StartupBoostEnabled', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge', name: 'BackgroundModeEnabled', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'privacy.wer',
    category: 'privacy',
    title: 'Turn off error reporting uploads',
    description: 'Stops Windows Error Reporting from collecting crash dumps and sending them to Microsoft after an app crashes.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\Windows Error Reporting', name: 'Disabled', kind: 'DWord', value: 1, def: 0 }]
  },
  {
    id: 'privacy.feedback',
    category: 'privacy',
    title: 'Stop feedback requests',
    description: 'Stops Windows from asking you to rate it and send feedback.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Siuf\\Rules', name: 'NumberOfSIUFInPeriod', kind: 'DWord', value: 0 }]
  },

  {
    id: 'privacy.typing',
    category: 'privacy',
    title: 'Stop sending typing, inking and speech data',
    description:
      'Stops Windows from collecting what you type and write to build a personal dictionary, and from sending your voice to Microsoft for online speech recognition. Typing and dictation on this PC keep working.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\InputPersonalization', name: 'RestrictImplicitInkCollection', kind: 'DWord', value: 1, def: 0 },
      { path: 'HKCU\\Software\\Microsoft\\InputPersonalization', name: 'RestrictImplicitTextCollection', kind: 'DWord', value: 1, def: 0 },
      { path: 'HKCU\\Software\\Microsoft\\InputPersonalization\\TrainedDataStore', name: 'HarvestContacts', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Personalization\\Settings', name: 'AcceptedPrivacyPolicy', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Speech_OneCore\\Settings\\OnlineSpeechPrivacy', name: 'HasAccepted', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'privacy.lockscreen',
    category: 'privacy',
    title: 'Lock screen without tips and promotions',
    description: 'Stops the lock screen from showing "fun facts", tips and Microsoft promotions over your picture. Your lock screen picture and widgets stay as they are.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: CDM, name: 'RotatingLockScreenOverlayEnabled', kind: 'DWord', value: 0, def: 1 },
      { path: CDM, name: 'SubscribedContent-338387Enabled', kind: 'DWord', value: 0, def: 1 }
    ]
  },
  {
    id: 'privacy.location',
    category: 'privacy',
    title: 'Turn off location',
    description:
      'Turns off the Windows location service for every app, and the background checks that go with it. Weather, Maps and time zone settings ask you for a place instead of finding it.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    reg: [{ path: `${POL}\\LocationAndSensors`, name: 'DisableLocation', kind: 'DWord', value: 1 }]
  },

  /* ============================== VISUALS & RESPONSIVENESS ============================== */
  {
    id: 'visuals.effects',
    category: 'visuals',
    title: 'Visual effects for performance',
    description:
      'Turns off window animations, fades, shadows and Aero Peek, but keeps font smoothing and thumbnails. Windows feel snappier. Takes effect after you sign out.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects', name: 'VisualFXSetting', kind: 'DWord', value: 3, def: 0 },
      { path: 'HKCU\\Control Panel\\Desktop', name: 'UserPreferencesMask', kind: 'Binary', value: '9012038010000000', def: '9E3E078012000000' },
      { path: 'HKCU\\Control Panel\\Desktop\\WindowMetrics', name: 'MinAnimate', kind: 'String', value: '0', def: '1' },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'TaskbarAnimations', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\DWM', name: 'EnableAeroPeek', kind: 'DWord', value: 0, def: 1 }
    ]
  },
  {
    id: 'visuals.transparency',
    category: 'visuals',
    title: 'Turn off transparency',
    description: 'Removes the blur behind the taskbar, Start and windows, which saves a little GPU time on every frame the desktop composes.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', name: 'EnableTransparency', kind: 'DWord', value: 0, def: 1 }]
  },
  {
    id: 'visuals.menudelay',
    category: 'visuals',
    title: 'Instant menus',
    description: 'Removes the 400 ms delay before submenus open.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Control Panel\\Desktop', name: 'MenuShowDelay', kind: 'String', value: '0', def: '400' }]
  },
  {
    id: 'visuals.startupdelay',
    category: 'visuals',
    title: 'Start apps without the sign-in delay',
    description: 'Windows deliberately waits before launching startup apps. This removes the wait so your desktop is ready sooner.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Serialize', name: 'StartupDelayInMSec', kind: 'DWord', value: 0 }]
  },
  {
    id: 'visuals.shutdown',
    category: 'visuals',
    title: 'Faster shutdown and hung-app timeouts',
    description: 'Gives frozen apps and services 2 seconds instead of up to 20 before Windows moves on at shutdown or offers to close them.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    reg: [
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control', name: 'WaitToKillServiceTimeout', kind: 'String', value: '2000', def: '5000' },
      { path: 'HKCU\\Control Panel\\Desktop', name: 'HungAppTimeout', kind: 'String', value: '2000' },
      { path: 'HKCU\\Control Panel\\Desktop', name: 'WaitToKillAppTimeout', kind: 'String', value: '2000' }
    ]
  },

  {
    id: 'visuals.contextmenu',
    category: 'visuals',
    title: 'Full right-click menu',
    description:
      'Brings back the complete right-click menu in File Explorer and on the desktop, so you do not have to click "Show more options" first. Takes effect after you sign out or restart.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    applicable: String.raw`return ([Environment]::OSVersion.Version.Build -ge 22000)`,
    script: {
      check: String.raw`
        $k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32', $false)
        if ($null -eq $k) { return $false }
        try { return ($k.GetValueNames() -contains '' -and [string]$k.GetValue('') -eq '') } finally { $k.Close() }`,
      apply: String.raw`
        $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32', $true)
        try { $k.SetValue('', '', [Microsoft.Win32.RegistryValueKind]::String) } finally { $k.Close() }
        return @{ created = $true }`,
      revert: String.raw`
        [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}', $false)`
    }
  },
  {
    id: 'visuals.endtask',
    category: 'visuals',
    title: 'End task from the taskbar',
    description: 'Adds "End task" to the right-click menu of every taskbar button, so you can kill a frozen game without opening Task Manager.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`return ([Environment]::OSVersion.Version.Build -ge 22631)`,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced\\TaskbarDeveloperSettings', name: 'TaskbarEndTask', kind: 'DWord', value: 1, def: 0 }]
  },

  /* ============================== UPDATES ============================== */
  {
    id: 'updates.drivers',
    category: 'updates',
    title: 'Stop Windows Update replacing drivers',
    description: 'Windows Update often swaps your GPU driver for an older one. This keeps the drivers you installed yourself. Security updates are unaffected.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\WindowsUpdate`, name: 'ExcludeWUDriversInQualityUpdate', kind: 'DWord', value: 1 }]
  },
  {
    id: 'updates.reboot',
    category: 'updates',
    title: 'No automatic restarts while signed in',
    description: 'Windows Update waits for you to restart instead of rebooting the PC overnight with your game or downloads open.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\WindowsUpdate\\AU`, name: 'NoAutoRebootWithLoggedOnUsers', kind: 'DWord', value: 1 }]
  },
  {
    id: 'updates.store',
    category: 'updates',
    title: 'Stop Store apps auto-updating',
    description: 'Prevents the Microsoft Store from downloading app updates in the background. Update from the Store library when it suits you.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\WindowsStore', name: 'AutoDownload', kind: 'DWord', value: 2 }]
  },

  {
    id: 'updates.defer',
    category: 'updates',
    title: 'Delay feature updates by a year',
    description:
      'Big Windows feature upgrades wait 365 days, after their early bugs and performance regressions are fixed. Security updates still install, four days after release so a bad patch is caught before it reaches you.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    reg: [
      { path: `${POL}\\WindowsUpdate`, name: 'DeferFeatureUpdates', kind: 'DWord', value: 1 },
      { path: `${POL}\\WindowsUpdate`, name: 'DeferFeatureUpdatesPeriodInDays', kind: 'DWord', value: 365 },
      { path: `${POL}\\WindowsUpdate`, name: 'DeferQualityUpdates', kind: 'DWord', value: 1 },
      { path: `${POL}\\WindowsUpdate`, name: 'DeferQualityUpdatesPeriodInDays', kind: 'DWord', value: 4 }
    ]
  },

  /* ============================== DEBLOAT ============================== */
  {
    id: 'debloat.appraiser',
    category: 'debloat',
    title: 'Stop compatibility and telemetry scans',
    description:
      'Disables the scheduled tasks behind CompatTelRunner.exe and the Customer Experience program, which wake up to scan every installed program and can hold a core and the disk busy for minutes. Also stops disk diagnostics, feedback and map-update tasks.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`return ((Test-Admin) -and @(Get-TachyonTasks).Count -gt 0)`,
    script: {
      check: String.raw`
        $list = @(Get-TachyonTasks)
        if ($list.Count -eq 0) { return $false }
        foreach ($t in $list) { if ("$($t.State)" -ne 'Disabled') { return $false } }
        return $true`,
      apply: String.raw`
        $saved = @()
        try {
          foreach ($t in @(Get-TachyonTasks)) {
            $was = "$($t.State)"
            if ($was -eq 'Disabled') { continue }
            Disable-ScheduledTask -TaskPath $t.TaskPath -TaskName $t.TaskName -ErrorAction Stop | Out-Null
            $saved += @{ path = $t.TaskPath; name = $t.TaskName }
          }
        } catch {
          foreach ($i in $saved) { Enable-ScheduledTask -TaskPath $i.path -TaskName $i.name -ErrorAction SilentlyContinue | Out-Null }
          throw
        }
        return @{ items = $saved }`,
      revert: String.raw`
        $items = @()
        if ($null -ne $State) { $items = @($State.items) } else { $items = @(Get-TachyonTasks | ForEach-Object { @{ path = $_.TaskPath; name = $_.TaskName } }) }
        foreach ($i in $items) { Enable-ScheduledTask -TaskPath $i.path -TaskName $i.name -ErrorAction SilentlyContinue | Out-Null }`
    }
  },
  {
    id: 'debloat.oem',
    category: 'debloat',
    title: 'Block manufacturer bloatware auto-installs',
    description:
      'Stops Windows from running the installer some motherboard and laptop makers hide in the firmware (the WPBT table that brings back vendor control panels after every reinstall), and from downloading manufacturer apps for devices you plug in. Drivers still install.',
    impact: 2,
    risk: 'moderate',
    reboot: true,
    warning:
      'Some anti-theft services, such as Absolute (Computrace), use the same firmware mechanism and stop reinstalling themselves. Leave this off if your work or school manages this PC.',
    reg: [
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager', name: 'DisableWpbtExecution', kind: 'DWord', value: 1 },
      { path: `${POL}\\Device Metadata`, name: 'PreventDeviceMetadataFromNetwork', kind: 'DWord', value: 1 },
      { path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Device Metadata', name: 'PreventDeviceMetadataFromNetwork', kind: 'DWord', value: 1, def: 0 }
    ]
  },
  {
    id: 'debloat.consumer',
    category: 'debloat',
    title: 'Stop Windows installing promoted apps',
    description:
      'Turns off "Microsoft consumer experiences", the feature that installs games and third-party apps from the Store on its own, along with preinstalled OEM suggestions. Apps you removed in Debloat stay removed.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: `${POL}\\CloudContent`, name: 'DisableWindowsConsumerFeatures', kind: 'DWord', value: 1 },
      { path: `${POL}\\CloudContent`, name: 'DisableConsumerAccountStateContent', kind: 'DWord', value: 1 },
      { path: `${POL}\\CloudContent`, name: 'DisableCloudOptimizedContent', kind: 'DWord', value: 1 },
      { path: CDM, name: 'OemPreInstalledAppsEnabled', kind: 'DWord', value: 0, def: 1 },
      { path: CDM, name: 'PreInstalledAppsEnabled', kind: 'DWord', value: 0, def: 1 },
      { path: CDM, name: 'PreInstalledAppsEverEnabled', kind: 'DWord', value: 0, def: 1 }
    ]
  },
  {
    id: 'debloat.onedrive',
    category: 'debloat',
    title: 'Turn off OneDrive',
    description:
      'Applies the Windows policy that stops OneDrive from starting and syncing, so it no longer uploads, indexes and holds memory in the background. OneDrive stays installed; turning this off lets it start again. Takes effect when you next sign in.',
    impact: 2,
    risk: 'moderate',
    reboot: true,
    warning:
      'Files that only live in OneDrive (shown with a cloud icon) cannot be opened from File Explorer while this is on. Make them "Always keep on this device" first, or use onedrive.com.',
    reg: [{ path: `${POL}\\OneDrive`, name: 'DisableFileSyncNGSC', kind: 'DWord', value: 1 }]
  },
  {
    id: 'debloat.reserved',
    category: 'debloat',
    title: 'Release reserved storage',
    description:
      'Windows keeps about 7 GB of your system drive set aside for updates. This gives it back. Updates still install, but on a nearly full drive Windows may ask for space first.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    // Some Windows builds refuse even to read the state, as administrator too; then it is not offered.
    applicable: String.raw`
      if (-not (Test-Admin) -or $null -eq (Get-Command Get-WindowsReservedStorageState -ErrorAction SilentlyContinue)) { return $false }
      try { $null = Get-WindowsReservedStorageState -ErrorAction Stop; return $true } catch { return $false }`,
    script: {
      check: String.raw`return ("$((Get-WindowsReservedStorageState -ErrorAction Stop).ReservedStorageState)" -eq 'Disabled')`,
      apply: String.raw`
        $was = "$((Get-WindowsReservedStorageState -ErrorAction Stop).ReservedStorageState)"
        Set-WindowsReservedStorageState -State Disabled -ErrorAction Stop | Out-Null
        return @{ was = $was }`,
      revert: String.raw`
        if ($null -ne $State -and $State.was -eq 'Disabled') { return }
        Set-WindowsReservedStorageState -State Enabled -ErrorAction Stop | Out-Null`
    }
  }
]

export const TWEAK_MAP = new Map(TWEAKS.map((t) => [t.id, t]))
