import type { TweakDef } from './types'
import { hiddenPage, WINDOWS_TWEAKS } from './catalog-windows'
import { nvidiaDrs } from '../nvidia'
import { psq } from '../ps'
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

/**
 * Everything the Tachyon plan sets on top of Ultimate Performance, as [subgroup, setting, value].
 * GUIDs, not aliases: several of these are hidden and have no alias on older builds. A setting a
 * PC does not have (no hybrid cores, no NVMe, no Wi-Fi) is skipped. Plugged-in values only, so a
 * laptop on battery keeps its own limits. Idle states stay on: turning them off is the separate
 * dangerous change, not something a plan should do behind the user's back.
 */
const P_CPU = '54533251-82be-4824-96c1-47b60b740d00'
const P_DISK = '0012ee47-9041-4b5d-9b77-535fba8b1442'
const P_USB = '2a737441-1930-4402-8d77-b2bebba308a3'
const P_SLEEP = '238c9fa8-0aad-41ed-83f4-97be242c8f20'
export const PLAN_SETTINGS: [string, string, number][] = [
  // Clocks: every class of core held at 100%, never capped.
  [P_CPU, '893dee8e-2bef-41e0-89c6-b55d0929964c', 100], // minimum processor state
  [P_CPU, '893dee8e-2bef-41e0-89c6-b55d0929964d', 100], // ... efficiency class 1
  [P_CPU, '893dee8e-2bef-41e0-89c6-b55d0929964e', 100], // ... efficiency class 2
  [P_CPU, 'bc5038f7-23e0-4960-96da-33abaf5935ec', 100], // maximum processor state
  [P_CPU, 'bc5038f7-23e0-4960-96da-33abaf5935ed', 100],
  [P_CPU, 'bc5038f7-23e0-4960-96da-33abaf5935ee', 100],
  // Core parking: off for performance and efficiency cores.
  [P_CPU, '0cc5b647-c1df-4637-891a-dec35c318583', 100], // min unparked cores
  [P_CPU, '0cc5b647-c1df-4637-891a-dec35c318584', 100],
  [P_CPU, 'ea062031-0e34-4ff1-9b6d-eb1059334028', 100], // max unparked cores
  [P_CPU, 'ea062031-0e34-4ff1-9b6d-eb1059334029', 100],
  // Turbo: aggressive, boost policy at full.
  [P_CPU, 'be337238-0d82-4146-a960-4f3749d470c7', 2],
  [P_CPU, '45bcc044-d885-43e2-8605-ee0ec6e96b59', 100],
  // Energy/performance preference the CPU itself follows: all performance.
  [P_CPU, '36687f9e-e3a5-4dbf-b1dc-15eb381c6863', 0],
  [P_CPU, '36687f9e-e3a5-4dbf-b1dc-15eb381c6864', 0],
  [P_CPU, '36687f9e-e3a5-4dbf-b1dc-15eb381c6865', 0],
  // Ramp up at the first sign of load, step down slowly.
  [P_CPU, '06cadf0e-64ed-448a-8927-ce7bf90eb35d', 10], // increase threshold
  [P_CPU, '06cadf0e-64ed-448a-8927-ce7bf90eb35e', 10],
  [P_CPU, '12a0ab44-fe28-4fa9-b3bd-4b64f44960a6', 5], // decrease threshold
  [P_CPU, '12a0ab44-fe28-4fa9-b3bd-4b64f44960a7', 5],
  [P_CPU, '465e1f50-b610-473a-ab58-00d1077dc418', 2], // increase policy: rocket
  [P_CPU, '465e1f50-b610-473a-ab58-00d1077dc419', 2],
  [P_CPU, '40fbefc7-2e9d-4d25-a185-0cfd8574bac6', 1], // decrease policy: single step
  [P_CPU, '40fbefc7-2e9d-4d25-a185-0cfd8574bac7', 1],
  [P_CPU, '984cf492-3bed-4488-a8f9-4286c97bf5aa', 1], // increase time
  [P_CPU, '984cf492-3bed-4488-a8f9-4286c97bf5ab', 1],
  // Mouse and keyboard activity: full speed and every core awake.
  [P_CPU, '619b7505-003b-4e82-b7a6-4dd29c300971', 100],
  [P_CPU, '619b7505-003b-4e82-b7a6-4dd29c300972', 100],
  [P_CPU, '619b7505-003b-4e82-b7a6-4dd29c300973', 100],
  [P_CPU, '616cdaa5-695e-4545-97ad-97dc2d1bdd88', 100],
  [P_CPU, '616cdaa5-695e-4545-97ad-97dc2d1bdd89', 100],
  // Hybrid processors: game threads go to the fast cores first, efficiency cores start at full speed.
  [P_CPU, '93b8b6dc-0698-4d1c-9ee4-0644e900c85d', 2],
  [P_CPU, 'bae08b81-2d5e-4688-ad6a-13243356654b', 2],
  [P_CPU, '1facfc65-a930-4bc5-9f38-504ec097bbc0', 100],
  // No duty cycling; cool with the fans before slowing the processor.
  [P_CPU, '4e4450b3-6179-4e91-b8f1-5bb9938f81a1', 0],
  [P_CPU, '94d3a615-a899-4ac5-ae2b-e4d8f634367f', 1],
  // Drives: never spin down, no SATA link power saving, NVMe stays in its fastest state.
  [P_DISK, '6738e2c4-e8a5-4a42-b16a-e040e769756e', 0],
  [P_DISK, '0b2d69d7-a2a1-449c-9680-f91c70521c60', 0],
  [P_DISK, 'dab60367-53fe-4fbc-825e-521d069d2456', 0],
  [P_DISK, 'd639518a-e56d-4345-8af2-b9f32fb26109', 60000], // primary NVMe idle timeout: the longest Windows allows
  [P_DISK, 'd3d55efd-c1ff-424e-9dc3-441be7833010', 60000],
  [P_DISK, 'fc95af4d-40e7-4b6d-835a-56d131dbc80e', 0], // NVMe latency tolerance: none
  [P_DISK, 'dbc9e238-6de9-49e3-92cd-8c2b4946b472', 0],
  [P_DISK, 'fc7372b6-ab2d-43ee-8797-15e9841f2cca', 1],
  // PCI Express (graphics card, NVMe, network): no link power saving.
  ['501a4d13-42af-4429-9fd1-a8218c268e20', 'ee12f906-d277-404b-b6da-e5fa1a576df5', 0],
  // USB: no selective suspend, no USB 3 link power saving.
  [P_USB, '48e6b7a6-50f5-4782-a5d4-53bb8f07e226', 0],
  [P_USB, 'd4e98f31-5ffe-4ce1-be31-1b38b384c009', 0],
  // Wi-Fi radio at maximum performance.
  [WIFI_SUB, WIFI_POWER, 0],
  // Devices favour performance over idle power saving.
  ['fea3413e-7e05-4911-9a71-700331f1c294', '4faab71a-92e5-4726-b531-224559672d19', 0],
  // Graphics drivers' own power modes: AMD, Intel and switchable laptops at maximum performance.
  ['c763b4ec-0e50-4b6b-9bed-2b92a6ee884e', '7ec1751b-60ed-4588-afb5-9819d3d77d90', 3],
  ['44f3beca-a7c0-460e-9df2-bb8b99e0cba6', '3619c3f2-afb2-4afc-b0e9-e7fef372de36', 2],
  ['e276e160-7cb0-43c6-b20b-73f5dce39954', 'a1662ab2-9d34-4e53-ba8b-2639b9e20857', 3],
  // Never sleep or hibernate on its own mid-download or in a queue.
  [P_SLEEP, '29f6c1db-86da-48c5-9fdb-f2b67b1f44da', 0],
  [P_SLEEP, '9d7815a6-7ee4-497e-8888-515a05f02364', 0],
  // Video and streaming: quality over power saving.
  ['9596fb26-9850-41fd-ac3e-f7c3c00afd4b', '10778347-1370-4ee0-8bbd-33bdacaade49', 1],
  ['9596fb26-9850-41fd-ac3e-f7c3c00afd4b', '34c7b99f-9a6d-4b3c-8dc7-b6693b78cef4', 0]
]

/** Interrupt priority "high" for one kind of PCI device. Windows reads it when the device starts. */
function irqPriority(kinds: string): Pick<TweakDef, 'applicable' | 'script'> {
  return {
    applicable: `return (@(Get-IrqDevices ${kinds}).Count -gt 0)`,
    script: {
      check: String.raw`
        $devs = @(Get-IrqDevices ${kinds})
        if ($devs.Count -eq 0) { return $false }
        foreach ($d in $devs) { if (-not (Test-RegEq "$(Get-IrqKey $d)\Affinity Policy" 'DevicePriority' 3)) { return $false } }
        return $true`,
      apply: String.raw`
        $saved = @()
        foreach ($d in @(Get-IrqDevices ${kinds})) {
          $p = "$(Get-IrqKey $d)\Affinity Policy"
          $saved += @{ path = $p; prev = (Read-Reg $p 'DevicePriority') }
          Write-Reg $p 'DevicePriority' 'DWord' 3
        }
        return @{ items = $saved }`,
      revert: String.raw`
        foreach ($d in @(Get-IrqDevices ${kinds})) {
          $p = "$(Get-IrqKey $d)\Affinity Policy"
          $prev = $null
          if ($null -ne $State) { $prev = @($State.items) | Where-Object { $_.path -eq $p } | Select-Object -First 1 }
          if ($null -ne $prev) { Restore-Reg $p 'DevicePriority' $prev.prev } else { Remove-Reg $p 'DevicePriority' }
        }`
    }
  }
}

/**
 * A tweak made of registry values that are worked out on this PC. `wants` is PowerShell that adds to
 * $wants (see Test-RegWants in the prelude). With no `applicable`, it applies when there is anything to set.
 */
function wantsTweak(wants: string, applicable?: string, undo = ''): Pick<TweakDef, 'applicable' | 'script'> {
  const build = `$wants = @()\n${wants}\n`
  return {
    applicable: applicable ?? `${build}return ($wants.Count -gt 0)`,
    script: {
      check: `${build}return (Test-RegWants $wants)`,
      apply: `${build}return (Set-RegWants $wants)`,
      revert: `if ($null -ne $State) { Restore-RegWants $State; return }\n${undo}`
    }
  }
}

/** Values in the graphics driver's own registry key, for one vendor's cards. `create` also writes values the driver has not defined. */
function gpuDriverValues(vendor: string, values: Record<string, number>, create = false): Pick<TweakDef, 'applicable' | 'script'> {
  const table = Object.entries(values)
    .map(([k, v]) => `'${k}' = ${v}`)
    .join('; ')
  const wants = String.raw`
    $vals = [ordered]@{ ${table} }
    foreach ($s in (Get-SubKeyNames '${DISPLAY_CLASS}' | Where-Object { $_ -match '^\d{4}$' })) {
      $p = "${DISPLAY_CLASS}\$s"
      if (([string](Read-Reg $p 'ProviderName').value) -notmatch '${vendor}') { continue }
      foreach ($n in $vals.Keys) {
        if (${create ? '$true' : '(Read-Reg $p $n).exists'}) { $wants += @{ path = $p; name = $n; kind = 'DWord'; value = $vals[$n] } }
      }
    }`
  const applicable = create
    ? String.raw`
    foreach ($s in (Get-SubKeyNames '${DISPLAY_CLASS}' | Where-Object { $_ -match '^\d{4}$' })) {
      if (([string](Read-Reg "${DISPLAY_CLASS}\$s" 'ProviderName').value) -match '${vendor}') { return $true }
    }
    return $false`
    : undefined
  return wantsTweak(wants, applicable, create ? `$wants = @()\n${wants}\nforeach ($w in $wants) { Remove-Reg $w.path $w.name }` : '')
}

/** A recording app: on the game's graphics card, and started above normal priority. */
function captureApp(find: string, exeNames: string[]): Pick<TweakDef, 'applicable' | 'script'> {
  const wants = String.raw`
    ${find}
    foreach ($exe in $exes) {
      if (-not (Test-Path -LiteralPath $exe)) { continue }
      $wants += @(Get-GpuWant $exe 2)
      $wants += @{ path = "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options\$([IO.Path]::GetFileName($exe))\PerfOptions"; name = 'CpuPriorityClass'; kind = 'DWord'; value = 6 }
    }`
  const undo = exeNames
    .map((n) => `Remove-Reg 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\${n}\\PerfOptions' 'CpuPriorityClass'`)
    .join('\n')
  return wantsTweak(wants, `${find}\nreturn (@($exes | Where-Object { Test-Path -LiteralPath $_ }).Count -gt 0)`, `$wants = @()\n${wants}\nforeach ($w in $wants) { if ($w.kind -eq 'String') { Remove-Reg $w.path $w.name } }\n${undo}`)
}

/** The two entries that bring back the full right-click menu, as a PowerShell list. */
const CLASSIC_MENU = `@('{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}', '{51668040-5e31-4023-bbe3-149163bd80f1}')`

const AMD_TASKS = String.raw`@(@('\', 'StartDVR'), @('\', 'AMDInstallLauncher'), @('\', 'AMDLinkUpdate'), @('\', 'ModifyLinkUpdate'), @('\', 'AMDScoSupportTypeUpdate'))`

const ADOBE_SERVICES = `$adobe = [ordered]@{ AdobeARMservice = 4; AdobeUpdateService = 4; AGSService = 3; AGMService = 3 }`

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

const CV = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'
const WU_POL = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate'
const EXPLORER_ADV = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced'
const SHELL_BLOCKED = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Shell Extensions\\Blocked'
const TCPIP = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters'
const NETBT = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces'
const BRAVE_POL = 'HKLM\\SOFTWARE\\Policies\\BraveSoftware\\Brave'
const CHROME_POL = 'HKLM\\SOFTWARE\\Policies\\Google\\Chrome'
const EDGE_POL = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge'
const WU_UX = 'HKLM\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings'
const PAUSE_VALUES = ['PauseUpdatesStartTime', 'PauseUpdatesExpiryTime', 'PauseFeatureUpdatesStartTime', 'PauseFeatureUpdatesEndTime', 'PauseQualityUpdatesStartTime', 'PauseQualityUpdatesEndTime']
/** Scheduled tasks 'debloat.tasks' switches off, as [folder, name]. Missing ones are skipped. */
const MORE_TASKS: [string, string][] = [
  ['\\Microsoft\\Windows\\Power Efficiency Diagnostics\\', 'AnalyzeSystem'],
  ['\\Microsoft\\Windows\\DiskFootprint\\', 'Diagnostics'],
  ['\\Microsoft\\Windows\\Flighting\\FeatureConfig\\', 'UsageDataReporting'],
  ['\\Microsoft\\Windows\\Flighting\\FeatureConfig\\', 'UsageDataFlushing'],
  ['\\Microsoft\\Windows\\Device Information\\', 'Device'],
  ['\\Microsoft\\Windows\\Device Information\\', 'Device User'],
  ['\\Microsoft\\Windows\\Application Experience\\', 'StartupAppTask'],
  ['\\Microsoft\\Windows\\Application Experience\\', 'PcaPatchDbTask'],
  ['\\Microsoft\\Windows\\PI\\', 'Sqm-Tasks'],
  ['\\Microsoft\\Windows\\NetTrace\\', 'GatherNetworkInfo'],
  ['\\Microsoft\\XblGameSave\\', 'XblGameSaveTask']
]

export const TWEAKS: TweakDef[] = [
  /* ============================== POWER ============================== */
  {
    id: 'power.plan',
    category: 'power',
    title: 'Tachyon performance power plan',
    description:
      `Creates and activates a plan built on Ultimate Performance, then sets ${PLAN_SETTINGS.length} power settings, most of them hidden from the Windows power options: full clocks and no parking on every core, aggressive turbo, fast cores first on hybrid processors, and no power saving on the graphics card link, NVMe and SATA drives, USB, Wi-Fi or the graphics driver. Processor idle states stay on, so it does not cook an idle PC. Your previous plan is restored when you turn this off.`,
    impact: 3,
    risk: 'safe',
    reboot: false,
    script: {
      check: String.raw`return ((Get-TweakScheme) -eq '${TACHYON_PLAN}')`,
      apply: String.raw`
        $ours = '${TACHYON_PLAN}'
        $prev = Get-TweakScheme
        Remove-Reg 'HKCU\Software\Tachyon' 'GameModePrevPlan'; Remove-Reg 'HKCU\Software\Tachyon' 'GameModeOwner'
        if ($prev -eq $ours) { $prev = '${BALANCED_PLAN}' }
        if ((Get-SchemeGuids) -notcontains $ours) {
          $r = Invoke-Native 'powercfg.exe' @('/duplicatescheme', '${ULTIMATE_PLAN}', $ours)
          if ($r.code -ne 0) { $r = Invoke-Native 'powercfg.exe' @('/duplicatescheme', '${HIGH_PLAN}', $ours) }
          if ($r.code -ne 0) { $r = Invoke-Native 'powercfg.exe' @('/duplicatescheme', '${BALANCED_PLAN}', $ours) }
          if ($r.code -ne 0) { throw "Windows would not create a power plan: $($r.out)" }
        }
        Invoke-Native 'powercfg.exe' @('/changename', $ours, 'Tachyon Performance', 'Full clocks, no core parking, no power saving on PCIe, drives, USB, Wi-Fi or graphics. Created by Tachyon.') | Out-Null
        $done = 0
        foreach ($s in @(${PLAN_SETTINGS.map((s) => `@('${s[0]}','${s[1]}','${s[2]}')`).join(', ')})) {
          # A setting this PC does not have is refused by powercfg and skipped.
          if ((Invoke-Native 'powercfg.exe' @('/setacvalueindex', $ours, $s[0], $s[1], $s[2])).code -eq 0) { $done++ }
        }
        if ($done -eq 0) { throw 'Windows refused every setting of the power plan' }
        Assert-Native 'powercfg.exe' @('/setactive', $ours) | Out-Null
        return @{ prev = $prev }`,
      revert: String.raw`
        $ours = '${TACHYON_PLAN}'
        $target = '${BALANCED_PLAN}'
        Remove-Reg 'HKCU\Software\Tachyon' 'GameModePrevPlan'; Remove-Reg 'HKCU\Software\Tachyon' 'GameModeOwner'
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
    risk: 'dangerous',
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
    category: 'devices',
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
    category: 'devices',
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
    category: 'apps',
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
      // The second one is needed since the November 2026 Windows update, which ignores the first on its own.
      check: String.raw`
        foreach ($c in ${CLASSIC_MENU}) {
          $k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Software\Classes\CLSID\$c\InprocServer32", $false)
          if ($null -eq $k) { return $false }
          try { if (-not ($k.GetValueNames() -contains '' -and [string]$k.GetValue('') -eq '')) { return $false } } finally { $k.Close() }
        }
        return $true`,
      apply: String.raw`
        foreach ($c in ${CLASSIC_MENU}) {
          $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Software\Classes\CLSID\$c\InprocServer32", $true)
          try { $k.SetValue('', '', [Microsoft.Win32.RegistryValueKind]::String) } finally { $k.Close() }
        }
        return @{ created = $true }`,
      revert: String.raw`
        foreach ($c in ${CLASSIC_MENU}) { [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree("Software\Classes\CLSID\$c", $false) }`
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

  /* ============================== ADDED IN 1.5 ============================== */
  {
    id: 'power.boost',
    category: 'power',
    title: 'Aggressive processor boost',
    description:
      'Sets processor boost mode on your current plan to Aggressive, so the CPU reaches its top turbo clocks faster when a game asks for them. Uses a little more power and runs warmer.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    applicable: planSettingExists('SUB_PROCESSOR', 'PERFBOOSTMODE'),
    script: currentPlanSetting('SUB_PROCESSOR', 'PERFBOOSTMODE', 2, 1)
  },
  {
    id: 'power.epp',
    category: 'power',
    title: 'Favor performance over power saving',
    description:
      'Sets the processor energy preference on your current plan to full performance. Modern CPUs use this hint to decide how quickly to raise their clocks, so frame times get steadier at the cost of some idle power.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    applicable: planSettingExists('SUB_PROCESSOR', 'PERFEPP'),
    script: currentPlanSetting('SUB_PROCESSOR', 'PERFEPP', 0, 50)
  },
  {
    id: 'power.disk',
    category: 'power',
    title: 'Never power down drives',
    description: 'Stops Windows from switching idle drives off on your current plan. Prevents the short freeze when a game reads from a drive that had gone to sleep.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: planSettingExists('SUB_DISK', 'DISKIDLE'),
    script: currentPlanSetting('SUB_DISK', 'DISKIDLE', 0, 1200)
  },
  {
    id: 'latency.maintenance',
    category: 'latency',
    title: 'Turn off automatic maintenance',
    description:
      'Stops the daily background maintenance run, which can start drive optimization, diagnostics and scans while you are idle in a lobby or mid-game. Windows Update and Defender real-time protection are not affected.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Scheduled drive optimization (TRIM and defragmentation) and scheduled Defender scans stop running on their own while this is on. Run them yourself now and then, for example with the TRIM Boost-Up.',
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Schedule\\Maintenance', name: 'MaintenanceDisabled', kind: 'DWord', value: 1 }]
  },
  {
    id: 'latency.spectre',
    category: 'latency',
    title: 'Turn off Spectre and Meltdown mitigations',
    description:
      'Disables the Windows protections against speculative-execution attacks. They cost a few percent on older processors, mostly in disk- and system-call-heavy work. Needs a restart.',
    impact: 1,
    risk: 'dangerous',
    reboot: true,
    warning:
      'These mitigations stop websites and programs from reading memory they should not see, including passwords held by other apps. Turning them off removes that protection for a gain that is close to zero on processors made after 2019.',
    reg: [
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management', name: 'FeatureSettingsOverride', kind: 'DWord', value: 3 },
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management', name: 'FeatureSettingsOverrideMask', kind: 'DWord', value: 3 }
    ]
  },
  {
    id: 'latency.vbs',
    category: 'latency',
    title: 'Turn off virtualization-based security',
    description:
      'Stops Windows from running its security core inside a hypervisor. With it on, every game runs on top of that hypervisor, which costs some frames on older processors. Needs a restart.',
    impact: 2,
    risk: 'dangerous',
    reboot: true,
    warning:
      'Virtualization-based security protects sign-in credentials and blocks kernel-level malware. Turning it off also turns off Memory Integrity and Credential Guard. Some anti-cheat systems require it. If your organization enforces it, this change has no effect.',
    applicable: String.raw`return (Test-Path 'HKLM:\SYSTEM\CurrentControlSet\Control\DeviceGuard')`,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard', name: 'EnableVirtualizationBasedSecurity', kind: 'DWord', value: 0 }]
  },
  {
    id: 'input.winkey',
    category: 'input',
    title: 'Turn off the Windows keys',
    description:
      'Disables both Windows keys at the keyboard driver, so a slip of the thumb never throws you out of a match to the Start menu. Shortcuts that use the Windows key stop working too. Needs a restart to turn on or off.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Every Windows-key shortcut stops working, including Win+Shift+S for screenshots, Win+G for the Game Bar and Win+L to lock the PC.',
    // No def: Windows has no Scancode Map by default. A different remap the user made is kept in the backup.
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Keyboard Layout', name: 'Scancode Map', kind: 'Binary', value: '00000000000000000300000000005BE000005CE000000000' }]
  },
  {
    id: 'input.langhotkey',
    category: 'input',
    title: 'Turn off the language switch shortcut',
    description:
      'Stops Alt+Shift and Ctrl+Shift from switching your keyboard language or layout. Both are easy to hit by accident in games, and suddenly your keys type the wrong characters. You can still switch from the taskbar or with Win+Space.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [
      { path: 'HKCU\\Keyboard Layout\\Toggle', name: 'Hotkey', kind: 'String', value: '3', def: '1' },
      { path: 'HKCU\\Keyboard Layout\\Toggle', name: 'Language Hotkey', kind: 'String', value: '3', def: '1' },
      { path: 'HKCU\\Keyboard Layout\\Toggle', name: 'Layout Hotkey', kind: 'String', value: '3', def: '2' }
    ]
  },
  {
    id: 'input.ducking',
    category: 'input',
    title: 'Keep game volume up during voice chat',
    description:
      'Stops Windows from lowering every other sound by 80% whenever it thinks you are on a call. Discord and in-game voice chat trigger this, which makes footsteps and callouts hard to hear.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Multimedia\\Audio', name: 'UserDuckingPreference', kind: 'DWord', value: 3 }]
  },
  {
    id: 'net.rsc',
    category: 'network',
    title: 'Turn off receive segment coalescing',
    description:
      'Stops the network adapter from holding incoming packets back to merge them into larger ones. Merging saves processor time on big downloads but delays the small, frequent packets games send. Takes effect after a restart, so your connection is never interrupted.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    applicable: String.raw`
      $a = Get-PrimaryAdapter
      if (-not $a) { return $false }
      return (@(Get-NetAdapterRsc -Name $a.Name -ErrorAction SilentlyContinue).Count -gt 0)`,
    script: {
      check: String.raw`
        $a = Get-PrimaryAdapter
        if (-not $a) { return $false }
        $r = @(Get-NetAdapterRsc -Name $a.Name -ErrorAction SilentlyContinue)
        if ($r.Count -eq 0) { return $false }
        foreach ($x in $r) { if ($x.IPv4Enabled -or $x.IPv6Enabled) { return $false } }
        return $true`,
      apply: String.raw`
        $a = Get-PrimaryAdapter
        if (-not $a) { throw 'No connected network adapter found' }
        $r = Get-NetAdapterRsc -Name $a.Name -ErrorAction Stop | Select-Object -First 1
        $st = @{ adapter = $a.Name; v4 = [bool]$r.IPv4Enabled; v6 = [bool]$r.IPv6Enabled }
        Disable-NetAdapterRsc -Name $a.Name -NoRestart -ErrorAction Stop
        return $st`,
      revert: String.raw`
        $name = $null; $v4 = $true; $v6 = $true
        if ($null -ne $State -and $State.adapter) { $name = [string]$State.adapter; if (-not ($State.v4 -or $State.v6)) { $v4 = $true; $v6 = $true } else { $v4 = [bool]$State.v4; $v6 = [bool]$State.v6 } }
        if (-not $name -or -not (Get-NetAdapter -Name $name -ErrorAction SilentlyContinue)) { $a = Get-PrimaryAdapter; if (-not $a) { return }; $name = $a.Name }
        if ($v4) { Enable-NetAdapterRsc -Name $name -IPv4 -NoRestart -ErrorAction SilentlyContinue }
        if ($v6) { Enable-NetAdapterRsc -Name $name -IPv6 -NoRestart -ErrorAction SilentlyContinue }`
    }
  },
  {
    id: 'net.teredo',
    category: 'network',
    title: 'Turn off IPv6 tunneling',
    description:
      'Disables Teredo, 6to4 and ISATAP, old systems that tunnel IPv6 through IPv4. They add background traffic and extra network interfaces that almost no game uses. Real IPv6 from your provider keeps working.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Xbox party chat and some Xbox and Microsoft Store multiplayer games use Teredo to connect players. If you play those, leave this off.',
    reg: [
      { path: `${POL}\\TCPIP\\v6Transition`, name: 'Teredo_State', kind: 'String', value: 'Disabled' },
      { path: `${POL}\\TCPIP\\v6Transition`, name: '6to4_State', kind: 'String', value: 'Disabled' },
      { path: `${POL}\\TCPIP\\v6Transition`, name: 'ISATAP_State', kind: 'String', value: 'Disabled' }
    ]
  },
  {
    id: 'memory.svchost',
    category: 'memory',
    title: 'Group Windows services into fewer processes',
    description:
      'Windows gives almost every service its own process on PCs with more than 3.5 GB of memory. This raises that threshold to your installed memory, so services share processes again: dozens fewer background processes and a few hundred megabytes back. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'When services share a process, one crashing service takes its neighbors down with it, and Task Manager can no longer show which service is using memory.',
    script: {
      check: String.raw`
        $kb = [uint64]((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1KB)
        $r = Read-Reg 'HKLM\SYSTEM\CurrentControlSet\Control' 'SvcHostSplitThresholdInKB'
        return ($r.exists -and [uint64]$r.value -ge $kb)`,
      apply: String.raw`
        $kb = [uint64]((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1KB) + 1024
        if ($kb -gt 4294967295) { $kb = 4294967295 }
        $r = Read-Reg 'HKLM\SYSTEM\CurrentControlSet\Control' 'SvcHostSplitThresholdInKB'
        Write-Reg 'HKLM\SYSTEM\CurrentControlSet\Control' 'SvcHostSplitThresholdInKB' 'DWord' ([uint32]$kb)
        return @{ saved = $r }`,
      revert: String.raw`
        $kb = [uint64]((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1KB)
        $prev = [uint32]3670016
        if ($null -ne $State -and $State.saved -and $State.saved.exists -and [uint64]$State.saved.value -lt $kb) { $prev = [uint32]$State.saved.value }
        Write-Reg 'HKLM\SYSTEM\CurrentControlSet\Control' 'SvcHostSplitThresholdInKB' 'DWord' $prev`
    }
  },
  {
    id: 'memory.ntfsmem',
    category: 'memory',
    title: 'Larger file system cache',
    description: 'Lets NTFS keep more of its file tables in memory, which speeds up loading from large game folders with many small files. Uses some extra memory. Needs a restart.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem', name: 'NtfsMemoryUsage', kind: 'DWord', value: 2, def: 0 }]
  },
  {
    id: 'memory.longpaths',
    category: 'memory',
    title: 'Allow long file paths',
    description: 'Lifts the 260-character limit on file paths. Mod managers, shader caches and game launchers with deep folders stop failing with "path too long" errors.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem', name: 'LongPathsEnabled', kind: 'DWord', value: 1, def: 0 }]
  },
  {
    id: 'services.diag',
    category: 'services',
    title: 'Turn off diagnostics services',
    description:
      'Disables the Diagnostic Policy services and the Program Compatibility Assistant. They watch apps for problems and offer troubleshooters, which costs background processor time and the occasional pop-up after a game closes.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'The built-in Windows troubleshooters, including the network troubleshooter, stop working while this is on.',
    services: [
      { name: 'DPS', start: 4, def: 2 },
      { name: 'WdiServiceHost', start: 4, def: 3 },
      { name: 'WdiSystemHost', start: 4, def: 3 },
      { name: 'PcaSvc', start: 4, def: 3 }
    ]
  },
  {
    id: 'services.bluetooth',
    category: 'services',
    title: 'Turn off Bluetooth services',
    description: 'Disables the Bluetooth support, audio and hands-free services. Worth it only on PCs that never use a Bluetooth controller, headset, mouse or keyboard.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Every Bluetooth device stops working while this is on: controllers, headsets, mice, keyboards and phone links.',
    services: [
      { name: 'bthserv', start: 4, def: 3 },
      { name: 'BTAGService', start: 4, def: 3 },
      { name: 'BthAvctpSvc', start: 4, def: 3 }
    ]
  },
  {
    id: 'services.edgeupdate',
    category: 'services',
    title: 'Turn off Edge background updaters',
    description: 'Disables the Microsoft Edge update services that wake up on a timer whether or not you use Edge. Edge still updates when you open its About page.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Edge and the WebView2 runtime many apps and launchers are built on stop updating themselves, so security fixes arrive only when you update by hand.',
    services: [
      { name: 'edgeupdate', start: 4, def: 2 },
      { name: 'edgeupdatem', start: 4, def: 3 },
      { name: 'MicrosoftEdgeElevationService', start: 4, def: 3 }
    ]
  },
  {
    id: 'services.extras',
    category: 'services',
    title: 'Turn off phone, wallet, hotspot and media sharing services',
    description: 'Disables Phone Service, Wallet, Mobile Hotspot, Windows Media Player network sharing and the Windows Insider service. None of them are used for gaming.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Sharing this PC’s internet as a hotspot, streaming your media library to other devices and joining the Windows Insider Program stop working while this is on.',
    services: [
      { name: 'PhoneSvc', start: 4, def: 3 },
      { name: 'WalletService', start: 4, def: 3 },
      { name: 'icssvc', start: 4, def: 3 },
      { name: 'WMPNetworkSvc', start: 4, def: 3 },
      { name: 'wisvc', start: 4, def: 3 }
    ]
  },
  {
    id: 'privacy.ads',
    category: 'privacy',
    title: 'Remove ads from Start, Settings and Explorer',
    description:
      'Turns off Start menu recommendations and account nags, the suggested content in Settings, sync-provider ads in File Explorer, the "finish setting up your device" screens and experiences tailored from your diagnostic data.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'Start_IrisRecommendations', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'Start_AccountNotifications', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'ShowSyncProviderNotifications', kind: 'DWord', value: 0, def: 1 },
      { path: CDM, name: 'SubscribedContent-338393Enabled', kind: 'DWord', value: 0, def: 1 },
      { path: CDM, name: 'SubscribedContent-310093Enabled', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Privacy', name: 'TailoredExperiencesWithDiagnosticDataEnabled', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\UserProfileEngagement', name: 'ScoobeSystemSettingEnabled', kind: 'DWord', value: 0, def: 1 }
    ]
  },
  {
    id: 'privacy.search',
    category: 'privacy',
    title: 'Search without highlights and cloud results',
    description: 'Removes the daily "search highlights" artwork and news from the search box, and stops Windows Search from looking through your Microsoft and work accounts and keeping a search history on this device.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\SearchSettings', name: 'IsDynamicSearchBoxEnabled', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\SearchSettings', name: 'IsMSACloudSearchEnabled', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\SearchSettings', name: 'IsAADCloudSearchEnabled', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\SearchSettings', name: 'IsDeviceSearchHistoryEnabled', kind: 'DWord', value: 0, def: 1 }
    ]
  },
  {
    id: 'privacy.tracking',
    category: 'privacy',
    title: 'Stop app launch and language tracking',
    description: 'Stops Windows from recording which apps you open to rank Start and search results, and stops websites from reading your language list.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'Start_TrackProgs', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Control Panel\\International\\User Profile', name: 'HttpAcceptLanguageOptOut', kind: 'DWord', value: 1, def: 0 }
    ]
  },
  {
    id: 'privacy.ceip',
    category: 'privacy',
    title: 'Leave the Customer Experience Improvement Program',
    description: 'Stops Windows from collecting and uploading usage statistics for the Customer Experience Improvement Program.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\SQMClient\\Windows', name: 'CEIPEnable', kind: 'DWord', value: 0 }]
  },
  {
    id: 'privacy.clipboard',
    category: 'privacy',
    title: 'Keep the clipboard on this PC',
    description: 'Stops Windows from syncing what you copy to Microsoft’s cloud and your other devices. Clipboard history on this PC (Win+V) keeps working.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\System`, name: 'AllowCrossDeviceClipboard', kind: 'DWord', value: 0 }]
  },
  {
    id: 'privacy.remoteassist',
    category: 'privacy',
    title: 'Turn off Remote Assistance',
    description: 'Stops this PC from accepting Remote Assistance invitations, a way for someone else to view and control your desktop. Closes a door that scammers like to use.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Remote Assistance', name: 'fAllowToGetHelp', kind: 'DWord', value: 0, def: 1 }]
  },
  {
    id: 'visuals.notifications',
    category: 'visuals',
    title: 'Turn off notification pop-ups',
    description: 'Stops apps and Windows from sliding notifications over the corner of your screen, where they cover the minimap and can pull a fullscreen game out of focus.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'You stop seeing every notification pop-up, including messages, calendar reminders and download prompts. They are not kept for later.',
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications', name: 'ToastEnabled', kind: 'DWord', value: 0, def: 1 }]
  },
  {
    id: 'visuals.taskbar',
    category: 'visuals',
    title: 'Slim taskbar',
    description: 'Hides the search box and the Task View button from the taskbar. Search still opens when you press the Windows key and type.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Search', name: 'SearchboxTaskbarMode', kind: 'DWord', value: 0, def: 2 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'ShowTaskViewButton', kind: 'DWord', value: 0, def: 1 }
    ]
  },
  {
    id: 'visuals.aeroshake',
    category: 'visuals',
    title: 'Turn off shake to minimize',
    description: 'Stops Windows from minimizing every other window when you drag one back and forth quickly, which happens by accident when moving a windowed game.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'DisallowShaking', kind: 'DWord', value: 1, def: 0 }]
  },
  {
    id: 'visuals.fileext',
    category: 'visuals',
    title: 'Show file extensions',
    description: 'Shows the ending of every file name, such as .exe, .cfg or .ini. Makes editing game config files easier, and makes a "photo.jpg.exe" trick obvious.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'HideFileExt', kind: 'DWord', value: 0, def: 1 }]
  },
  {
    id: 'visuals.thispc',
    category: 'visuals',
    title: 'Open File Explorer to This PC',
    description: 'File Explorer opens on your drives instead of the Home page, which loads recent files and cloud recommendations first.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'LaunchTo', kind: 'DWord', value: 1 }]
  },
  {
    id: 'visuals.startupsound',
    category: 'visuals',
    title: 'Turn off the startup sound',
    description: 'Windows starts without playing its startup chime.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Authentication\\LogonUI\\BootAnimation', name: 'DisableStartupSound', kind: 'DWord', value: 1, def: 0 }]
  },
  {
    id: 'debloat.phonelink',
    category: 'debloat',
    title: 'Turn off Phone Link',
    description: 'Stops Windows from linking to your phone and running the Phone Link connection in the background.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Phone Link stops working: no texts, calls or phone notifications on this PC.',
    reg: [{ path: `${POL}\\System`, name: 'EnableMmx', kind: 'DWord', value: 0 }]
  },
  {
    id: 'debloat.cortana',
    category: 'debloat',
    title: 'Turn off Cortana',
    description: 'Stops Cortana from running and listening in the background on Windows 10.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`return ([Environment]::OSVersion.Version.Build -lt 22000)`,
    reg: [{ path: `${POL}\\Windows Search`, name: 'AllowCortana', kind: 'DWord', value: 0 }]
  },

  /* ============================== ADDED IN 1.6 ============================== */
  {
    id: 'power.minstate',
    category: 'power',
    title: 'Keep the processor at full speed',
    description: 'Sets the minimum processor state on your current plan to 100%, so the CPU never drops its clocks between frames. Smoother frame times in CPU-bound games, more heat and power at idle.',
    impact: 2,
    risk: 'moderate',
    reboot: false,
    warning: 'The processor runs at full clock speed all the time, so it uses more power and runs warmer even when the PC is idle.',
    applicable: planSettingExists('SUB_PROCESSOR', 'PROCTHROTTLEMIN'),
    script: currentPlanSetting('SUB_PROCESSOR', 'PROCTHROTTLEMIN', 100, 5)
  },
  {
    id: 'power.idle',
    category: 'power',
    title: 'Never let the processor idle',
    description:
      'Turns off processor idle states on your current plan, so no core ever sleeps and none has to wake up when the game needs it. The lowest wake-up latency Windows can give, at a high cost in heat.',
    impact: 2,
    risk: 'dangerous',
    reboot: false,
    warning:
      'Every core runs flat out all the time, even on an empty desktop. Task Manager shows 100% usage, the processor draws its full power around the clock and the fans stay loud. A PC with weak cooling can overheat, throttle or shut down, and a laptop battery drains in well under an hour.',
    applicable: planSettingExists('SUB_PROCESSOR', 'IDLEDISABLE'),
    script: currentPlanSetting('SUB_PROCESSOR', 'IDLEDISABLE', 1, 0)
  },
  {
    id: 'power.usblink',
    category: 'power',
    title: 'Turn off USB 3 link power saving',
    description: 'Stops USB 3 ports from dropping into low-power link states on your current plan. Prevents dropouts and wake-up delay on USB headsets, capture cards and fast external drives.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: planSettingExists('2a737441-1930-4402-8d77-b2bebba308a3', 'd4e98f31-5ffe-4ce1-be31-1b38b384c009'),
    script: currentPlanSetting('2a737441-1930-4402-8d77-b2bebba308a3', 'd4e98f31-5ffe-4ce1-be31-1b38b384c009', 0, 1)
  },
  {
    id: 'power.nosleep',
    category: 'power',
    title: 'Never sleep while plugged in',
    description: 'Stops the PC from going to sleep on its own on your current plan, so long downloads, shader builds and AFK queues are never cut off. You can still put it to sleep yourself.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: planSettingExists('SUB_SLEEP', 'STANDBYIDLE'),
    script: currentPlanSetting('SUB_SLEEP', 'STANDBYIDLE', 0, 1800)
  },
  {
    id: 'latency.mitigations',
    category: 'latency',
    title: 'Turn off exploit protection',
    description:
      'Disables the system-wide exploit mitigations Windows applies to every program, such as DEP, ASLR and Control Flow Guard. They add small checks to memory and function calls, which some tuners remove for the last percent of CPU time. Needs a restart.',
    impact: 1,
    risk: 'dangerous',
    reboot: true,
    warning:
      'These mitigations are what turns many attacks into a harmless crash. Without them, a malicious file, mod or web page that hits a bug in a program can take over the PC instead. Vanguard (Valorant), FACEIT and other anti-cheat systems refuse to start without them, and some apps crash on launch. The measurable gain in games is close to zero.',
    // No def: Windows has no system-wide override by default, so off means the value is removed.
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel', name: 'MitigationOptions', kind: 'Binary', value: '222222222222222222222222222222222222222222222222' }]
  },
  {
    id: 'latency.dep',
    category: 'latency',
    title: 'Turn off Data Execution Prevention',
    description:
      'Sets the boot option that switches Data Execution Prevention off for all of Windows. Found in old tuning guides; listed here for completeness. Windows locks this option while Secure Boot is on, so it is not available on those PCs. Needs a restart.',
    impact: 1,
    risk: 'dangerous',
    reboot: true,
    warning:
      'Data Execution Prevention stops data in memory from being run as code, the oldest and most basic defense against exploits. With it off, many games do not start at all: Vanguard, Easy Anti-Cheat and BattlEye check for it. Changes the boot configuration; if BitLocker is on, Tachyon refuses until you suspend it. There is no measurable performance gain on modern processors.',
    // Secure Boot protects nx: bcdedit refuses the change, so it is only offered where it can work (or be undone).
    applicable: String.raw`return ((Test-Admin) -and ((-not (Test-SecureBootOn)) -or ("$(Get-BcdValue 'nx')" -match '^AlwaysOff$')))`,
    script: {
      check: String.raw`$v = Get-BcdValue 'nx'; return ($null -ne $v -and $v -match '^AlwaysOff$')`,
      apply: String.raw`
        if (Test-BitLockerOn) { throw 'BitLocker is protecting the system drive. Suspend BitLocker first, then apply this.' }
        $prev = Get-BcdValue 'nx'
        Assert-Native 'bcdedit.exe' @('/set', 'nx', 'AlwaysOff') | Out-Null
        return @{ prev = "$prev" }`,
      revert: String.raw`
        if (Test-BitLockerOn) { throw 'BitLocker is protecting the system drive. Suspend BitLocker first, then revert this.' }
        $to = 'OptIn'
        if ($null -ne $State -and "$($State.prev)" -match '^(OptIn|OptOut|AlwaysOn)$') { $to = "$($State.prev)" }
        Assert-Native 'bcdedit.exe' @('/set', 'nx', $to) | Out-Null`
    }
  },
  {
    id: 'graphics.tdr',
    category: 'graphics',
    title: 'Give the graphics driver longer to respond',
    description:
      'Raises the time Windows waits before it decides the graphics driver has hung and resets it, from 2 seconds to 10. Stops heavy scenes, shader compiles and loading screens from ending in a "display driver stopped responding" crash. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'When the graphics card really does hang, the screen stays frozen for 10 seconds instead of 2 before Windows recovers it.',
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', name: 'TdrDelay', kind: 'DWord', value: 10 }]
  },
  {
    id: 'input.queue',
    category: 'devices',
    title: 'Smaller mouse and keyboard buffers',
    description: 'Shrinks the queue Windows keeps for mouse and keyboard input from 100 events to 32, so input cannot pile up behind a busy system. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'With a very high polling rate mouse (4000 Hz or 8000 Hz), a smaller buffer can drop movements when the processor is busy, which feels like the cursor skipping.',
    reg: [
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\mouclass\\Parameters', name: 'MouseDataQueueSize', kind: 'DWord', value: 32, def: 100 },
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\kbdclass\\Parameters', name: 'KeyboardDataQueueSize', kind: 'DWord', value: 32, def: 100 }
    ]
  },
  {
    id: 'net.ipv6',
    category: 'network',
    title: 'Turn off IPv6',
    description: 'Disables IPv6 on every network adapter, so Windows stops trying IPv6 routes first. Helps on connections where the provider’s IPv6 is slower or less stable than its IPv4. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Microsoft advises against turning IPv6 off. Some providers only give full connectivity over IPv6, and Xbox networking, HomeGroup-style sharing and some VPNs rely on it. If games or sites stop connecting, turn this off again.',
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip6\\Parameters', name: 'DisabledComponents', kind: 'DWord', value: 255 }]
  },
  {
    id: 'net.lso',
    category: 'network',
    title: 'Turn off large send offload',
    description:
      'Stops the network adapter from batching outgoing data into oversized packets. Buggy offload in some drivers causes lag spikes and packet loss; with it off, Windows splits packets itself. Takes effect after a restart, so your connection is never interrupted.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Uploads and large transfers use a little more processor time with offload turned off.',
    applicable: String.raw`
      $a = Get-PrimaryAdapter
      if (-not $a) { return $false }
      return (@(Get-NetAdapterLso -Name $a.Name -ErrorAction SilentlyContinue).Count -gt 0)`,
    script: {
      check: String.raw`
        $a = Get-PrimaryAdapter
        if (-not $a) { return $false }
        $r = @(Get-NetAdapterLso -Name $a.Name -ErrorAction SilentlyContinue)
        if ($r.Count -eq 0) { return $false }
        foreach ($x in $r) { if ($x.IPv4Enabled -or $x.IPv6Enabled) { return $false } }
        return $true`,
      apply: String.raw`
        $a = Get-PrimaryAdapter
        if (-not $a) { throw 'No connected network adapter found' }
        $r = Get-NetAdapterLso -Name $a.Name -ErrorAction Stop | Select-Object -First 1
        $st = @{ adapter = $a.Name; v4 = [bool]$r.IPv4Enabled; v6 = [bool]$r.IPv6Enabled }
        Disable-NetAdapterLso -Name $a.Name -NoRestart -ErrorAction Stop
        return $st`,
      revert: String.raw`
        $name = $null; $v4 = $true; $v6 = $true
        if ($null -ne $State -and $State.adapter) { $name = [string]$State.adapter; if ($State.v4 -or $State.v6) { $v4 = [bool]$State.v4; $v6 = [bool]$State.v6 } }
        if (-not $name -or -not (Get-NetAdapter -Name $name -ErrorAction SilentlyContinue)) { $a = Get-PrimaryAdapter; if (-not $a) { return }; $name = $a.Name }
        if ($v4) { Enable-NetAdapterLso -Name $name -IPv4 -NoRestart -ErrorAction SilentlyContinue }
        if ($v6) { Enable-NetAdapterLso -Name $name -IPv6 -NoRestart -ErrorAction SilentlyContinue }`
    }
  },
  {
    id: 'memory.pagefile',
    category: 'memory',
    title: 'Turn off the page file',
    description:
      'Removes the page file, so Windows can never move game memory out to the drive. Rules out stutter from paging on PCs with plenty of memory, and frees the drive space the file takes. Needs a restart.',
    impact: 1,
    risk: 'dangerous',
    reboot: true,
    warning:
      'Without a page file, Windows has nowhere to go when memory fills up: the game or the whole PC stops with an out-of-memory error and unsaved work is lost. Some games and apps refuse to start without one, and Windows can no longer write a crash dump, so blue screens cannot be diagnosed.',
    script: {
      check: String.raw`
        $cs = Get-CimInstance Win32_ComputerSystem
        return ((-not $cs.AutomaticManagedPagefile) -and (@(Get-CimInstance Win32_PageFileSetting -ErrorAction SilentlyContinue).Count -eq 0))`,
      apply: String.raw`
        $cs = Get-CimInstance Win32_ComputerSystem
        $files = @(Get-CimInstance Win32_PageFileSetting -ErrorAction SilentlyContinue | ForEach-Object { @{ name = "$($_.Name)"; initial = [int]$_.InitialSize; maximum = [int]$_.MaximumSize } })
        $st = @{ auto = [bool]$cs.AutomaticManagedPagefile; files = $files }
        if ($cs.AutomaticManagedPagefile) { Set-CimInstance -InputObject $cs -Property @{ AutomaticManagedPagefile = $false } -ErrorAction Stop }
        Get-CimInstance Win32_PageFileSetting -ErrorAction SilentlyContinue | Remove-CimInstance -ErrorAction Stop
        return $st`,
      revert: String.raw`
        $cs = Get-CimInstance Win32_ComputerSystem
        $files = @()
        if ($null -ne $State -and -not $State.auto -and $State.files) { $files = @($State.files | Where-Object { $_.name }) }
        if ($files.Count -gt 0) {
          foreach ($f in $files) {
            if (-not (Get-CimInstance Win32_PageFileSetting -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq $f.name })) {
              New-CimInstance -ClassName Win32_PageFileSetting -Property @{ Name = [string]$f.name; InitialSize = [uint32]$f.initial; MaximumSize = [uint32]$f.maximum } -ErrorAction Stop | Out-Null
            }
          }
          return
        }
        # No record of a custom page file: hand it back to Windows, which is the default.
        Set-CimInstance -InputObject $cs -Property @{ AutomaticManagedPagefile = $true } -ErrorAction Stop`
    }
  },
  {
    id: 'memory.prefetch',
    category: 'memory',
    title: 'Turn off Prefetch',
    description: 'Stops Windows from recording what each program loads at start-up and reading it ahead next time. On an SSD the read-ahead gains nothing and the tracing is background disk activity. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'On a hard drive, Windows and your apps start noticeably slower without Prefetch.',
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management\\PrefetchParameters', name: 'EnablePrefetcher', kind: 'DWord', value: 0, def: 3 }]
  },
  {
    id: 'services.remote',
    category: 'services',
    title: 'Turn off Remote Desktop services',
    description: 'Disables the services that let another computer sign in to this one with Remote Desktop. Fewer background services, and one less way in from the network.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'You can no longer connect to this PC with Remote Desktop while this is on. Connecting from this PC to others still works.',
    services: [
      { name: 'TermService', start: 4, def: 3 },
      { name: 'SessionEnv', start: 4, def: 3 },
      { name: 'UmRdpService', start: 4, def: 3 }
    ]
  },
  {
    id: 'services.rare',
    category: 'services',
    title: 'Turn off smart card, sensor and parental control services',
    description: 'Disables the smart card services, the sensor services, the AllJoyn router for smart-home devices and the parental controls monitor. A desktop gaming PC uses none of them.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Smart card and security key readers, automatic screen rotation and brightness, and Microsoft Family Safety limits stop working while this is on.',
    services: [
      { name: 'SCardSvr', start: 4, def: 3 },
      { name: 'ScDeviceEnum', start: 4, def: 3 },
      { name: 'SCPolicySvc', start: 4, def: 3 },
      { name: 'SensorService', start: 4, def: 3 },
      { name: 'SensrSvc', start: 4, def: 3 },
      { name: 'SensorDataService', start: 4, def: 3 },
      { name: 'AJRouter', start: 4, def: 3 },
      { name: 'WpcMonSvc', start: 4, def: 3 }
    ]
  },
  {
    id: 'visuals.nolock',
    category: 'visuals',
    title: 'Skip the lock screen',
    description: 'Goes straight to the sign-in box when the PC starts or wakes, without the picture-and-clock screen you have to click away first.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\Personalization`, name: 'NoLockScreen', kind: 'DWord', value: 1 }]
  },
  {
    id: 'updates.auto',
    category: 'updates',
    title: 'Turn off automatic Windows updates',
    description: 'Stops Windows from downloading and installing updates on its own, so an update never eats bandwidth mid-match or restarts the PC overnight. You can still update by hand in Settings.',
    impact: 2,
    risk: 'dangerous',
    reboot: false,
    warning:
      'Windows stops receiving security fixes until you install them yourself. Unpatched PCs are how most ransomware and account-stealing malware get in, and the holes are public within days of each monthly update. New games, drivers and anti-cheat systems can also require a recent Windows build. If you turn this on, check for updates by hand at least once a month.',
    reg: [{ path: `${POL}\\WindowsUpdate\\AU`, name: 'NoAutoUpdate', kind: 'DWord', value: 1 }]
  },
  {
    id: 'security.uacdim',
    category: 'security',
    title: 'Administrator prompts without the dimmed screen',
    description: 'Shows "Do you want to allow this app" prompts as a normal window instead of switching to a dimmed secure screen, which kicks fullscreen games to the desktop and makes some monitors flicker.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'On the normal desktop, another program could click or fake the prompt. The dimmed screen exists to prevent that.',
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System', name: 'PromptOnSecureDesktop', kind: 'DWord', value: 0, def: 1 }]
  },
  {
    id: 'security.uacsilent',
    category: 'security',
    title: 'Never ask before running as administrator',
    description: 'Lets programs get administrator rights without the "Do you want to allow this app" prompt. Launchers, mod tools and anti-cheat installers start without interruption.',
    impact: 1,
    risk: 'dangerous',
    reboot: false,
    warning:
      'That prompt is the one moment Windows asks before a program gets full control of the PC. With it off, anything you run, including a fake cheat, a cracked game or a bad mod, can silently install drivers, read saved passwords and turn off your antivirus. You will get no warning.',
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System', name: 'ConsentPromptBehaviorAdmin', kind: 'DWord', value: 0, def: 5 }]
  },
  {
    id: 'security.smartscreen',
    category: 'security',
    title: 'Turn off SmartScreen',
    description: 'Stops Windows from checking each newly downloaded program with Microsoft before it runs. Removes the launch delay and the "Windows protected your PC" screen on unsigned tools, trainers and mods.',
    impact: 1,
    risk: 'dangerous',
    reboot: false,
    warning:
      'SmartScreen is what stops a freshly downloaded, never-seen-before program from running without a warning. Game cheats, cracks and "FPS boosters" are the most common way gamers get account-stealing malware, and SmartScreen catches many of them. With it off, they run the moment you double-click.',
    reg: [{ path: `${POL}\\System`, name: 'EnableSmartScreen', kind: 'DWord', value: 0 }]
  },
  {
    id: 'security.blocklist',
    category: 'security',
    title: 'Turn off the vulnerable driver blocklist',
    description: 'Stops Windows from blocking drivers Microsoft lists as vulnerable. Some older fan-control, RGB, overclocking and hardware-monitor tools need a blocked driver to work. Needs a restart.',
    impact: 1,
    risk: 'dangerous',
    reboot: true,
    warning:
      'The blocked drivers have known holes that let any program take over the Windows kernel, and malware brings them along for exactly that purpose. With the blocklist off, such a driver loads without complaint. Kernel anti-cheat systems such as Vanguard may refuse to run. Turn this on only for a specific tool you trust that cannot work otherwise.',
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\CI\\Config', name: 'VulnerableDriverBlocklistEnable', kind: 'DWord', value: 0, def: 1 }]
  },
  {
    id: 'security.firewall',
    category: 'security',
    title: 'Turn off Windows Firewall',
    description: 'Switches the Windows Firewall off for every network type, so no game, voice chat or self-hosted server is ever blocked by a missing rule.',
    impact: 1,
    risk: 'dangerous',
    reboot: false,
    warning:
      'The firewall keeps other devices from connecting to services on this PC. With it off, anything on your network, and on public Wi-Fi everyone in the room, can reach file sharing, remote access and any game server or tool that listens for connections. It does not make games faster; allowing one game through the firewall fixes the same problems safely.',
    script: {
      check: String.raw`
        $p = @(Get-NetFirewallProfile -ErrorAction SilentlyContinue)
        if ($p.Count -eq 0) { return $false }
        return (@($p | Where-Object { "$($_.Enabled)" -eq 'True' }).Count -eq 0)`,
      apply: String.raw`
        $on = @(Get-NetFirewallProfile -ErrorAction Stop | Where-Object { "$($_.Enabled)" -eq 'True' } | ForEach-Object { "$($_.Name)" })
        Set-NetFirewallProfile -All -Enabled False -ErrorAction Stop
        return @{ on = $on }`,
      revert: String.raw`
        $names = @()
        if ($null -ne $State -and $State.on) { $names = @($State.on | Where-Object { "$_" -match '^(Domain|Private|Public)$' }) }
        # Without a record, or when every profile was already off, the Windows default is on everywhere.
        if ($names.Count -eq 0) { Set-NetFirewallProfile -All -Enabled True -ErrorAction Stop; return }
        foreach ($n in $names) { Set-NetFirewallProfile -Name "$n" -Enabled True -ErrorAction Stop }`
    }
  },

  /* ============================== ADDED IN 1.7 ============================== */
  {
    id: 'power.waketimers',
    category: 'power',
    title: 'Stop wake timers',
    description: 'Stops scheduled tasks and updates from waking the PC out of sleep on your current plan, so it does not turn itself on at night to run maintenance.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: planSettingExists('238c9fa8-0aad-41ed-83f4-97be242c8f20', 'bd3b718a-0680-4d9d-8ab2-e1d2b4ac806d'),
    script: currentPlanSetting('238c9fa8-0aad-41ed-83f4-97be242c8f20', 'bd3b718a-0680-4d9d-8ab2-e1d2b4ac806d', 0, 1)
  },
  {
    id: 'input.narrator',
    category: 'input',
    title: 'Turn off the Narrator shortcut',
    description: 'Stops Win + Ctrl + Enter from starting the Narrator screen reader, which talks over the game and steals focus when you hit it by accident.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Narrator\\NoRoam', name: 'WinEnterLaunchEnabled', kind: 'DWord', value: 0, def: 1 }]
  },
  {
    id: 'input.printscreen',
    category: 'input',
    title: 'Keep Print Screen for games',
    description: 'Stops the Print Screen key from opening the Snipping Tool overlay, which pulls you out of a fullscreen game. The key goes back to copying the screen, and game and launcher screenshot keys work again.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Control Panel\\Keyboard', name: 'PrintScreenKeyForSnippingEnabled', kind: 'DWord', value: 0, def: 1 }]
  },
  {
    id: 'net.llmnr',
    category: 'network',
    title: 'Turn off local name broadcasts',
    description: 'Stops Windows from shouting every name it cannot resolve to the whole local network (LLMNR). Less chatter on the connection, and it closes a well-known way for another device on the network to capture your sign-in.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'On a home network without its own DNS, reaching another PC or a NAS by name can stop working. Use its IP address, or turn this off again.',
    reg: [{ path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient', name: 'EnableMulticast', kind: 'DWord', value: 0 }]
  },
  {
    id: 'net.hotspot',
    category: 'network',
    title: 'Stop Wi-Fi joining suggested hotspots',
    description: 'Stops Windows from connecting on its own to open hotspots and networks it thinks are good, so the PC never hops to a slower or unsafe network behind your back.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\WcmSvc\\wifinetworkmanager\\config', name: 'AutoConnectAllowedOEM', kind: 'DWord', value: 0, def: 1 }]
  },
  {
    id: 'net.negcache',
    category: 'network',
    title: 'Do not remember failed lookups',
    description: 'Stops Windows from caching a failed name lookup. When a game or login server drops for a moment, the next attempt asks again straight away instead of failing from memory for several seconds.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Dnscache\\Parameters', name: 'MaxNegativeCacheTtl', kind: 'DWord', value: 0 }]
  },
  {
    id: 'net.ports',
    category: 'network',
    title: 'More outgoing connections',
    description: 'Raises the number of ports Windows can use for outgoing connections and frees closed ones after 30 seconds instead of two minutes. Helps when you host game servers, seed downloads or run many launchers at once. Needs a restart.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters', name: 'MaxUserPort', kind: 'DWord', value: 65534 },
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters', name: 'TcpTimedWaitDelay', kind: 'DWord', value: 30 }
    ]
  },
  {
    id: 'memory.storagesense',
    category: 'memory',
    title: 'Turn off Storage Sense',
    description: 'Stops Windows from running its automatic clean-up in the background and deleting files from Downloads and the Recycle Bin on its own. Use Boost-Ups to clean when you choose to.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Windows no longer frees space by itself when the drive fills up. Run a clean-up from Boost-Ups now and then.',
    reg: [{ path: `${POL}\\StorageSense`, name: 'AllowStorageSenseGlobal', kind: 'DWord', value: 0 }]
  },
  {
    id: 'services.hyperv',
    category: 'services',
    title: 'Turn off virtual machine guest services',
    description: 'Disables the eight services Windows only uses when it is itself running inside a Hyper-V virtual machine. On a real PC they do nothing. Hyper-V, WSL and emulators on this PC keep working.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'If this copy of Windows runs inside a virtual machine, leave this off: time sync, clean shutdown and copy and paste with the host stop working.',
    services: [
      { name: 'vmickvpexchange', start: 4, def: 3 },
      { name: 'vmicguestinterface', start: 4, def: 3 },
      { name: 'vmicshutdown', start: 4, def: 3 },
      { name: 'vmicheartbeat', start: 4, def: 3 },
      { name: 'vmicvmsession', start: 4, def: 3 },
      { name: 'vmicrdv', start: 4, def: 3 },
      { name: 'vmictimesync', start: 4, def: 3 },
      { name: 'vmicvss', start: 4, def: 3 }
    ]
  },
  {
    id: 'services.troubleshoot',
    category: 'services',
    title: 'Turn off troubleshooting services',
    description: 'Disables the services behind the automatic "recommended troubleshooting" and the diagnostics collector, which wake up in the background to look for problems to fix on their own.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'The troubleshooters in Settings and Get Help do not run while this is on.',
    services: [
      { name: 'TroubleshootingSvc', start: 4, def: 3 },
      { name: 'diagsvc', start: 4, def: 3 },
      { name: 'diagnosticshub.standardcollector.service', start: 4, def: 3 }
    ]
  },
  {
    id: 'privacy.inventory',
    category: 'privacy',
    title: 'Stop app inventory and usage recording',
    description: 'Stops the Inventory Collector that catalogs every program, driver and file on the PC for Microsoft, the Application Impact Telemetry that measures how you use them, and the Steps Recorder.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: `${POL}\\AppCompat`, name: 'DisableInventory', kind: 'DWord', value: 1 },
      { path: `${POL}\\AppCompat`, name: 'AITEnable', kind: 'DWord', value: 0 },
      { path: `${POL}\\AppCompat`, name: 'DisableUAR', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'privacy.edgedata',
    category: 'apps',
    title: 'Quiet Microsoft Edge',
    description: 'Turns off the extras Edge runs alongside browsing: diagnostic data, personalised ads from your history, the shopping assistant, the sidebar, feature recommendations and the desktop shortcut it puts back after every update.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Edge shows "Managed by your organization" in its menu while this is on, and these settings are greyed out inside Edge.',
    reg: [
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge', name: 'DiagnosticData', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge', name: 'PersonalizationReportingEnabled', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge', name: 'EdgeShoppingAssistantEnabled', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge', name: 'HubsSidebarEnabled', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge', name: 'ShowRecommendationsEnabled', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\EdgeUpdate', name: 'CreateDesktopShortcutDefault', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'privacy.chrome',
    category: 'apps',
    title: 'Stop Chrome running in the background',
    description: 'Stops Google Chrome from staying in memory after you close its last window, where its extensions and notifications keep running while you play.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Chrome shows "Managed by your organization" in its menu while this is on. Web apps and extensions that need Chrome running all the time stop when you close it.',
    reg: [{ path: 'HKLM\\SOFTWARE\\Policies\\Google\\Chrome', name: 'BackgroundModeEnabled', kind: 'DWord', value: 0 }]
  },
  {
    id: 'privacy.sync',
    category: 'privacy',
    title: 'Turn off settings sync',
    description: 'Stops Windows from uploading your settings, passwords, themes and app list to your Microsoft account and pulling them down to other PCs.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Your settings no longer follow you to another PC, and a reinstall of Windows does not bring them back from the cloud.',
    reg: [
      { path: `${POL}\\SettingSync`, name: 'DisableSettingSync', kind: 'DWord', value: 2 },
      { path: `${POL}\\SettingSync`, name: 'DisableSettingSyncUserOverride', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'privacy.experiments',
    category: 'privacy',
    title: 'Turn off Windows experiments',
    description: 'Stops Microsoft from switching features and settings on this PC on and off remotely to test them, so the PC behaves the same from one day to the next.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\PolicyManager\\current\\device\\System', name: 'AllowExperimentation', kind: 'DWord', value: 0 }]
  },
  {
    id: 'privacy.recent',
    category: 'privacy',
    title: 'Stop tracking recent files',
    description: 'Stops Windows from recording every file and folder you open for the Recent list, Start recommendations and jump lists.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Recent files in File Explorer, Start and the right-click menus of taskbar icons stay empty while this is on.',
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'Start_TrackDocs', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer', name: 'ShowRecent', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer', name: 'ShowFrequent', kind: 'DWord', value: 0, def: 1 }
    ]
  },
  {
    id: 'privacy.ai',
    category: 'privacy',
    title: 'Turn off AI extras in Windows apps',
    description: 'Turns off Click to Do, the image generator and generative fill in Paint, and the AI rewrite features in Notepad, which load cloud components and sign-in prompts into apps that used to open instantly.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: `${POL}\\WindowsAI`, name: 'DisableClickToDo', kind: 'DWord', value: 1 },
      { path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\Paint', name: 'DisableCocreator', kind: 'DWord', value: 1 },
      { path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\Paint', name: 'DisableImageCreator', kind: 'DWord', value: 1 },
      { path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\Paint', name: 'DisableGenerativeFill', kind: 'DWord', value: 1 },
      { path: 'HKLM\\SOFTWARE\\Policies\\WindowsNotepad', name: 'DisableAIFeatures', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'privacy.findmydevice',
    category: 'privacy',
    title: 'Turn off Find my device',
    description: 'Stops Windows from regularly reporting where this PC is to your Microsoft account.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'You can no longer locate or lock this PC from account.microsoft.com if it is lost or stolen.',
    reg: [{ path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\FindMyDevice', name: 'AllowFindMyDevice', kind: 'DWord', value: 0 }]
  },
  {
    id: 'visuals.snapbar',
    category: 'visuals',
    title: 'Turn off snap layout pop-ups',
    description: 'Removes the layout bar that drops down when you drag a window to the top of the screen, and the one on the maximize button. Dragging a windowed game no longer triggers it. Snapping with Win + arrow keys still works.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'EnableSnapBar', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', name: 'EnableSnapAssistFlyout', kind: 'DWord', value: 0, def: 1 }
    ]
  },
  {
    id: 'visuals.hover',
    category: 'visuals',
    title: 'Instant tooltips and taskbar previews',
    description: 'Cuts the time you have to hold the pointer still before tooltips and taskbar previews appear from 400 ms to 20 ms. Takes effect when you next sign in.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [{ path: 'HKCU\\Control Panel\\Mouse', name: 'MouseHoverTime', kind: 'String', value: '20', def: '400' }]
  },
  {
    id: 'visuals.autoplay',
    category: 'visuals',
    title: 'Turn off AutoPlay',
    description: 'Stops Windows from popping up a window or opening an app when you plug in a USB drive, phone or controller, which pulls you out of a fullscreen game.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\AutoplayHandlers', name: 'DisableAutoplay', kind: 'DWord', value: 1, def: 0 }]
  },
  {
    id: 'updates.msrt',
    category: 'updates',
    title: 'Skip the monthly malware removal scan',
    description: 'Stops Windows Update from delivering the Malicious Software Removal Tool, which runs a full background scan every month on top of your antivirus.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'The tool is a second opinion that removes a short list of widespread malware. Your antivirus keeps running; only this extra monthly scan stops.',
    reg: [{ path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\MRT', name: 'DontOfferThroughWUAU', kind: 'DWord', value: 1 }]
  },
  {
    id: 'updates.driversearch',
    category: 'updates',
    title: 'Do not fetch drivers when you plug something in',
    description: 'Stops Windows from searching Windows Update for a driver each time a new device is connected, so it uses the drivers you installed instead of downloading its own mid-session.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'A new device with no driver on this PC stays unrecognised until you install its driver yourself.',
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\DriverSearching', name: 'SearchOrderConfig', kind: 'DWord', value: 0, def: 1 }]
  },
  {
    id: 'security.zone',
    category: 'security',
    title: 'Stop marking downloaded files',
    description: 'Stops Windows from tagging files with where they were downloaded from. Removes the "Open File - Security Warning" box, the Unblock tick in Properties, and the blocks that tag puts on downloaded mods, scripts and tools.',
    impact: 1,
    risk: 'dangerous',
    reboot: false,
    warning:
      'That tag is how Windows, SmartScreen and Office know a file came from the internet. Without it, a downloaded program runs with no warning at all, downloaded Office files open with macros able to run, and scripts from the web are treated like ones you wrote. It is one of the main things standing between a bad download and your PC.',
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\Attachments', name: 'SaveZoneInformation', kind: 'DWord', value: 1 }]
  },

  /* ============================== ADDED IN 1.8 ============================== */
  {
    id: 'power.storport',
    category: 'power',
    title: 'Keep drives out of idle power saving',
    description:
      'Turns off idle power management on every drive Windows controls through its storage driver, so an NVMe or SATA SSD never has to wake up before it can load the next texture or level. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Drives use a little more power and run slightly warmer when the PC is idle. On a laptop this costs battery life.',
    applicable: String.raw`return ((Test-Admin) -and @(Get-StorPortKeys).Count -gt 0)`,
    script: {
      check: String.raw`
        $keys = @(Get-StorPortKeys)
        if ($keys.Count -eq 0) { return $false }
        foreach ($k in $keys) { $r = Read-Reg $k 'EnableIdlePowerManagement'; if (-not $r.exists -or [int]$r.value -ne 0) { return $false } }
        return $true`,
      apply: String.raw`
        $saved = @()
        foreach ($k in @(Get-StorPortKeys)) {
          $r = Read-Reg $k 'EnableIdlePowerManagement'
          if ($r.exists -and [int]$r.value -eq 0) { continue }
          $saved += @{ key = $k; had = [bool]$r.exists; value = $(if ($r.exists) { [int]$r.value } else { 0 }) }
          Write-Reg $k 'EnableIdlePowerManagement' 'DWord' 0
        }
        return @{ items = $saved }`,
      revert: String.raw`
        $keys = @(Get-StorPortKeys)
        if ($null -ne $State -and $State.items) {
          foreach ($i in @($State.items)) {
            if ($keys -notcontains [string]$i.key) { continue }
            if ($i.had -and [int]$i.value -ne 0) { Write-Reg ([string]$i.key) 'EnableIdlePowerManagement' 'DWord' ([int]$i.value) } else { Remove-Reg ([string]$i.key) 'EnableIdlePowerManagement' }
          }
        }
        # Anything still forced off goes back to the driver's own default, which is what Windows ships with.
        foreach ($k in $keys) { $r = Read-Reg $k 'EnableIdlePowerManagement'; if ($r.exists -and [int]$r.value -eq 0) { Remove-Reg $k 'EnableIdlePowerManagement' } }`
    }
  },
  {
    id: 'net.ndu',
    category: 'network',
    title: 'Turn off network usage monitoring',
    description: 'Disables the driver that counts how much data each app sends and receives. It sits in the path of every packet and is a known cause of slowly growing memory use on PCs that stay on for days. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Data usage per app in Settings and the network column for Store apps in Task Manager stay empty while this is on.',
    // Ndu is a kernel driver, not a service: asking it to stop hangs. Only its start type is changed, and the restart does the rest.
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Ndu', name: 'Start', kind: 'DWord', value: 4, def: 2 }]
  },
  {
    id: 'memory.crashdump',
    category: 'memory',
    title: 'Turn off crash dumps',
    description: 'Stops Windows from writing the contents of memory to the drive when it blue-screens. The PC restarts faster after a crash and no multi-gigabyte dump files build up. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Without a dump file, nobody can work out what caused a blue screen. Leave this off if your PC has been crashing or freezing and you still want to find out why.',
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\CrashControl', name: 'CrashDumpEnabled', kind: 'DWord', value: 0, def: 7 }]
  },
  {
    id: 'services.hello',
    category: 'services',
    title: 'Turn off the fingerprint and face sign-in service',
    description: 'Disables the Windows Biometric Service. A desktop without a fingerprint reader or Windows Hello camera never uses it.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Fingerprint and face sign-in stop working while this is on. Make sure you know your PIN or password first.',
    services: [{ name: 'WbioSrvc', start: 4, def: 3 }]
  },
  {
    id: 'services.iphelper',
    category: 'services',
    title: 'Turn off the IP Helper service',
    description: 'Disables the service that builds IPv6 tunnels over IPv4 connections (6to4, ISATAP, Teredo) and keeps them alive in the background. A normal home connection does not use them.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Xbox party chat and multiplayer on PC can report a blocked or strict NAT without it, and some VPNs rely on it.',
    services: [{ name: 'iphlpsvc', start: 4, def: 2 }]
  },
  {
    id: 'services.linktrack',
    category: 'services',
    title: 'Turn off shortcut link tracking',
    description: 'Disables Distributed Link Tracking, which watches every file you move so that shortcuts on other computers in a company network can follow it. It runs all the time and a home PC gains nothing from it.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    services: [{ name: 'TrkWks', start: 4, def: 2 }]
  },
  {
    id: 'services.scan',
    category: 'services',
    title: 'Turn off scanner and camera import services',
    description: 'Disables Windows Image Acquisition and its helper, used only to pull pictures from scanners and older cameras.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Scanning from a flatbed scanner or all-in-one printer stops working while this is on. Webcams are not affected.',
    services: [
      { name: 'stisvc', start: 4, def: 3 },
      { name: 'WiaRpc', start: 4, def: 3 }
    ]
  },
  {
    id: 'services.geo',
    category: 'services',
    title: 'Turn off the location service',
    description: 'Disables the Geolocation service itself, so nothing on the PC can work out or track where it is, whatever each app is set to.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Automatic time zone, Find my device, weather for your area and maps that follow your position stop working.',
    services: [{ name: 'lfsvc', start: 4, def: 3 }]
  },
  {
    id: 'visuals.foldertype',
    category: 'visuals',
    title: 'Open large folders faster',
    description:
      'Stops File Explorer from reading through a folder to guess whether it holds pictures, music or videos before showing it. Game, mod and download folders with thousands of files open straight away. Takes effect for folders you have not opened before.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\Bags\\AllFolders\\Shell', name: 'FolderType', kind: 'String', value: 'NotSpecified' }]
  },
  {
    id: 'visuals.gallery',
    category: 'visuals',
    title: 'Hide Gallery in File Explorer',
    description: 'Removes the Gallery entry from the left side of File Explorer, which indexes your pictures in the background to fill itself.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Classes\\CLSID\\{e88865ea-0e1c-4e20-9aa6-edcd0212c87c}', name: 'System.IsPinnedToNameSpaceTree', kind: 'DWord', value: 0 }]
  },
  {
    id: 'visuals.autoend',
    category: 'visuals',
    title: 'Close frozen apps at shutdown',
    description: 'Lets Windows close apps that do not respond when you shut down or restart, instead of stopping on a "This app is preventing shutdown" screen until you click.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'An app with unsaved work is closed without asking when you shut down.',
    reg: [{ path: 'HKCU\\Control Panel\\Desktop', name: 'AutoEndTasks', kind: 'String', value: '1' }]
  },
  {
    id: 'input.accesskeys',
    category: 'input',
    title: 'Stop Mouse Keys and High Contrast shortcuts',
    description: 'Turns off the keyboard shortcuts that switch on Mouse Keys (Left Alt + Left Shift + Num Lock) and High Contrast (Left Alt + Left Shift + Print Screen), which pop up over a game when you hit them by accident.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Control Panel\\Accessibility\\MouseKeys', name: 'Flags', kind: 'String', value: '58', def: '62' },
      { path: 'HKCU\\Control Panel\\Accessibility\\HighContrast', name: 'Flags', kind: 'String', value: '122', def: '126' }
    ]
  },
  {
    id: 'input.touchpad',
    category: 'input',
    title: 'Remove the touchpad delay while typing',
    description: 'Laptop touchpads ignore movement for a moment after every key press, so you cannot aim with the touchpad while holding movement keys. This removes that delay.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Your palm can move the pointer while you type, because the touchpad no longer ignores touches during typing.',
    applicable: String.raw`return ((Read-Reg 'HKCU\Software\Microsoft\Windows\CurrentVersion\PrecisionTouchPad' 'AAPThreshold').exists)`,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\PrecisionTouchPad', name: 'AAPThreshold', kind: 'DWord', value: 0, def: 2 }]
  },
  {
    id: 'input.btvolume',
    category: 'input',
    title: 'Fix Bluetooth headset volume',
    description: 'Turns off Bluetooth absolute volume, which ties the Windows volume slider to the headset’s own. Fixes headsets that are far too quiet, jump to full volume, or change volume in big steps. Needs a restart.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Bluetooth\\Audio\\AVRCP\\CT', name: 'DisableAbsoluteVolume', kind: 'DWord', value: 1, def: 0 }]
  },
  {
    id: 'privacy.shared',
    category: 'privacy',
    title: 'Turn off shared experiences',
    description: 'Stops Windows from announcing this PC to your other devices and listening for them, the feature behind Nearby sharing and "continue on your other device".',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Nearby sharing and Phone Link stop working while this is on.',
    reg: [{ path: `${POL}\\System`, name: 'EnableCdp', kind: 'DWord', value: 0 }]
  },
  {
    id: 'privacy.handwriting',
    category: 'privacy',
    title: 'Stop handwriting data sharing',
    description: 'Stops Windows from sending handwriting samples and recognition errors to Microsoft.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: `${POL}\\TabletPC`, name: 'PreventHandwritingDataSharing', kind: 'DWord', value: 1 },
      { path: `${POL}\\HandwritingErrorReports`, name: 'PreventHandwritingErrorReports', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'privacy.maps',
    category: 'privacy',
    title: 'Stop offline map downloads',
    description: 'Stops Windows from downloading and updating offline maps in the background, whether or not you ever open the Maps app.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: `${POL}\\Maps`, name: 'AutoDownloadAndUpdateMapData', kind: 'DWord', value: 0 },
      { path: `${POL}\\Maps`, name: 'AllowUntriggeredNetworkTrafficOnSettingsPage', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'privacy.speechmodels',
    category: 'privacy',
    title: 'Stop speech model downloads',
    description: 'Stops Windows from downloading and updating speech recognition models in the background for voice typing you may never use.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Speech', name: 'AllowSpeechModelUpdate', kind: 'DWord', value: 0 }]
  },
  {
    id: 'privacy.activation',
    category: 'privacy',
    title: 'Stop sending activation details',
    description: 'Stops Windows from regularly sending the state of its licence and hardware to Microsoft after it has been activated. Windows stays activated.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\CurrentVersion\\Software Protection Platform', name: 'NoGenTicket', kind: 'DWord', value: 1 }]
  },
  {
    id: 'privacy.edgenag',
    category: 'apps',
    title: 'Stop Edge promoting itself',
    description: 'Skips Edge’s first-run screens, stops it asking to be your default browser, hides Microsoft Rewards and removes the news feed from its new tab page.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Edge shows "Managed by your organization" in its menu while this is on.',
    reg: [
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge', name: 'HideFirstRunExperience', kind: 'DWord', value: 1 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge', name: 'DefaultBrowserSettingEnabled', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge', name: 'ShowMicrosoftRewards', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge', name: 'NewTabPageContentEnabled', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'privacy.firefox',
    category: 'apps',
    title: 'Turn off Firefox telemetry',
    description: 'Stops Firefox from sending usage data to Mozilla and from running studies that change settings remotely.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Firefox shows "Your browser is being managed by your organization" in its settings while this is on.',
    reg: [
      { path: 'HKLM\\SOFTWARE\\Policies\\Mozilla\\Firefox', name: 'DisableTelemetry', kind: 'DWord', value: 1 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Mozilla\\Firefox', name: 'DisableFirefoxStudies', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'privacy.office',
    category: 'apps',
    title: 'Turn off Microsoft Office telemetry',
    description: 'Stops Word, Excel and the other Office apps from logging how you use them and uploading it in the background.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Policies\\Microsoft\\Office\\16.0\\OSM', name: 'EnableLogging', kind: 'DWord', value: 0 },
      { path: 'HKCU\\Software\\Policies\\Microsoft\\Office\\16.0\\OSM', name: 'EnableUpload', kind: 'DWord', value: 0 },
      { path: 'HKCU\\Software\\Policies\\Microsoft\\Office\\Common\\ClientTelemetry', name: 'DisableTelemetry', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'privacy.devtools',
    category: 'privacy',
    title: 'Turn off .NET and PowerShell telemetry',
    description: 'Sets the switches that stop the .NET tools and PowerShell from sending usage data each time they run. Many launchers, mod managers and game tools are built on them. Takes effect for programs started after you next sign in.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', name: 'DOTNET_CLI_TELEMETRY_OPTOUT', kind: 'String', value: '1' },
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', name: 'POWERSHELL_TELEMETRY_OPTOUT', kind: 'String', value: '1' }
    ]
  },
  {
    id: 'updates.pause',
    category: 'updates',
    title: 'Pause Windows updates for 5 weeks',
    description:
      'Pauses all Windows updates for 35 days, the longest Windows allows, so nothing downloads or asks to restart during a tournament, a trip or a busy month. Updates resume on their own afterwards; turn this on again to pause for another 5 weeks.',
    impact: 2,
    risk: 'moderate',
    reboot: false,
    warning: 'Security fixes do not install while updates are paused. Do not keep re-pausing for months on end.',
    script: {
      check: String.raw`
        $r = Read-Reg '${WU_UX}' 'PauseUpdatesExpiryTime'
        if (-not $r.exists -or -not $r.value) { return $false }
        $d = [datetime]::MinValue
        if (-not [datetime]::TryParse([string]$r.value, [ref]$d)) { return $false }
        return ($d.ToUniversalTime() -gt [datetime]::UtcNow)`,
      apply: String.raw`
        $names = ${psq(PAUSE_VALUES)}
        $saved = @()
        foreach ($n in $names) { $r = Read-Reg '${WU_UX}' $n; $saved += @{ name = $n; had = [bool]$r.exists; value = $(if ($r.exists) { [string]$r.value } else { '' }) } }
        $from = [datetime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')
        $to = [datetime]::UtcNow.AddDays(35).ToString('yyyy-MM-ddTHH:mm:ssZ')
        foreach ($n in $names) { Write-Reg '${WU_UX}' $n 'String' $(if ($n -like '*StartTime') { $from } else { $to }) }
        return @{ items = $saved }`,
      revert: String.raw`
        $names = ${psq(PAUSE_VALUES)}
        foreach ($n in $names) { Remove-Reg '${WU_UX}' $n }
        # A pause the user had set themselves before, and that has not run out yet, is put back.
        if ($null -ne $State -and $State.items) {
          $old = @($State.items | Where-Object { $_.name -eq 'PauseUpdatesExpiryTime' -and $_.had })
          $d = [datetime]::MinValue
          if ($old.Count -gt 0 -and [datetime]::TryParse([string]$old[0].value, [ref]$d) -and $d.ToUniversalTime() -gt [datetime]::UtcNow) {
            foreach ($i in @($State.items)) { if ($i.had -and $names -contains [string]$i.name) { Write-Reg '${WU_UX}' ([string]$i.name) 'String' ([string]$i.value) } }
          }
        }`
    }
  },
  {
    id: 'security.shadowstack',
    category: 'security',
    title: 'Turn off kernel stack protection',
    description:
      'Turns off Kernel-mode Hardware-enforced Stack Protection. Some older anti-cheat, RGB and hardware-monitor drivers do not load with it on, and games that depend on them refuse to start. Needs a restart.',
    impact: 1,
    risk: 'dangerous',
    reboot: true,
    warning:
      'This protection uses the processor to stop malicious code from hijacking Windows’ own drivers, a technique used by the most serious malware. With it off, a bad driver or an exploit in a good one can take over the kernel. Turn it on only when a specific game or tool tells you it is the cause, and update that driver instead if you can.',
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\KernelShadowStacks', name: 'Enabled', kind: 'DWord', value: 0 }]
  },
  {
    id: 'debloat.tasks',
    category: 'debloat',
    title: 'Stop more background housekeeping tasks',
    description:
      'Disables scheduled tasks that wake up on their own to measure the PC: power efficiency analysis, disk footprint diagnostics, feature-experiment reporting, device information upload, the startup app scan, network information gathering and the Xbox save-game sync task.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Xbox Play Anywhere saves sync when you open the game or the Xbox app instead of in the background.',
    applicable: String.raw`return ((Test-Admin) -and @(Get-TaskList ${psq(MORE_TASKS)}).Count -gt 0)`,
    script: {
      check: String.raw`
        $list = @(Get-TaskList ${psq(MORE_TASKS)})
        if ($list.Count -eq 0) { return $false }
        foreach ($t in $list) { if ("$($t.State)" -ne 'Disabled') { return $false } }
        return $true`,
      apply: String.raw`
        $saved = @()
        try {
          foreach ($t in @(Get-TaskList ${psq(MORE_TASKS)})) {
            if ("$($t.State)" -eq 'Disabled') { continue }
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
        if ($null -ne $State) { $items = @($State.items) } else { $items = @(Get-TaskList ${psq(MORE_TASKS)} | ForEach-Object { @{ path = $_.TaskPath; name = $_.TaskName } }) }
        foreach ($i in $items) { Enable-ScheduledTask -TaskPath $i.path -TaskName $i.name -ErrorAction SilentlyContinue | Out-Null }`
    }
  },

  /* ============================== ADDED IN 1.9 ============================== */
  {
    id: 'power.pcores',
    category: 'power',
    title: 'Send game threads to the fastest cores',
    description: 'On processors that mix fast and efficient cores, tells Windows on your current plan to put running threads on the fast cores first and only spill over to the efficient ones when those are full.',
    impact: 2,
    risk: 'safe',
    reboot: false,
    applicable: planSettingExists('54533251-82be-4824-96c1-47b60b740d00', '93b8b6dc-0698-4d1c-9ee4-0644e900c85d'),
    script: currentPlanSetting('54533251-82be-4824-96c1-47b60b740d00', '93b8b6dc-0698-4d1c-9ee4-0644e900c85d', 2, 5)
  },
  {
    id: 'power.maintwake',
    category: 'power',
    title: 'Do not wake the PC for maintenance',
    description: 'Stops Windows from waking a sleeping PC in the middle of the night to run its automatic maintenance. Maintenance still runs while the PC is on and idle.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\Task Scheduler\\Maintenance', name: 'WakeUp', kind: 'DWord', value: 0 }]
  },
  {
    id: 'net.smb',
    category: 'network',
    title: 'Faster file sharing with a NAS or another PC',
    description: 'Removes the throttle Windows puts on file sharing over slower links and keeps large packets on. Helps when you load games, mods or recordings from a NAS or a second PC.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters', name: 'DisableBandwidthThrottling', kind: 'DWord', value: 1 },
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters', name: 'DisableLargeMtu', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'services.wer',
    category: 'services',
    title: 'Turn off the error reporting service',
    description: 'Disables the service that collects a report and memory snapshot each time a program crashes, which can hold the disk busy for a while after a game crash.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Crash reports are no longer saved, so a crashing game or app is harder to diagnose, for you and for its developer.',
    services: [{ name: 'WerSvc', start: 4, def: 3 }]
  },
  {
    id: 'privacy.appdiag',
    category: 'privacy',
    title: 'Stop apps reading other apps’ diagnostics',
    description: 'Stops Store apps from reading diagnostic information about the other apps you run, such as their names and how much they use.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\AppPrivacy`, name: 'LetAppsGetDiagnosticInfo', kind: 'DWord', value: 2 }]
  },
  {
    id: 'privacy.msgsync',
    category: 'privacy',
    title: 'Stop text message sync',
    description: 'Stops Windows from copying text messages from a linked phone to Microsoft’s servers and back to this PC.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Text messages from your phone no longer appear in Phone Link on this PC.',
    reg: [{ path: `${POL}\\Messaging`, name: 'AllowMessageSync', kind: 'DWord', value: 0 }]
  },
  {
    id: 'privacy.onlinetips',
    category: 'privacy',
    title: 'Stop Settings fetching online tips',
    description: 'Stops the Settings app from contacting Microsoft for tips, videos and suggestions each time you open a page.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer', name: 'AllowOnlineTips', kind: 'DWord', value: 0 }]
  },
  {
    id: 'privacy.thirdparty',
    category: 'privacy',
    title: 'No third-party suggestions in Windows',
    description: 'Stops Windows from showing suggestions and promotions from other companies in Start, on the lock screen and in notifications.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Policies\\Microsoft\\Windows\\CloudContent', name: 'DisableThirdPartySuggestions', kind: 'DWord', value: 1 }]
  },
  {
    id: 'visuals.lockblur',
    category: 'visuals',
    title: 'Sign-in screen without the blur',
    description: 'Shows the sign-in screen without the blurred background effect, so it appears a little sooner on wake and uses no graphics memory for the effect.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\System`, name: 'DisableAcrylicBackgroundOnLogon', kind: 'DWord', value: 1 }]
  },
  {
    id: 'updates.pin',
    category: 'updates',
    title: 'Stay on this version of Windows',
    description:
      'Tells Windows Update to keep this PC on the Windows version it runs now, so a big feature upgrade never installs itself and changes drivers or settings mid-season. Monthly security updates keep coming.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'When Microsoft stops supporting this version, usually after about two years, security updates end until you turn this off and upgrade.',
    applicable: String.raw`return ([bool](Read-Reg '${CV}' 'DisplayVersion').exists)`,
    script: {
      check: String.raw`
        $cur = [string](Read-Reg '${CV}' 'DisplayVersion').value
        $on = Read-Reg '${WU_POL}' 'TargetReleaseVersion'
        $ver = Read-Reg '${WU_POL}' 'TargetReleaseVersionInfo'
        return ($on.exists -and [int]$on.value -eq 1 -and $ver.exists -and [string]$ver.value -eq $cur)`,
      apply: String.raw`
        $names = @('TargetReleaseVersion', 'TargetReleaseVersionInfo', 'ProductVersion')
        $saved = @()
        foreach ($n in $names) { $r = Read-Reg '${WU_POL}' $n; $saved += @{ name = $n; had = [bool]$r.exists; kind = "$($r.kind)"; value = $(if ($r.exists) { [string]$r.value } else { '' }) } }
        $cur = [string](Read-Reg '${CV}' 'DisplayVersion').value
        if (-not $cur) { throw 'Could not read which version of Windows this is' }
        $build = [int](Read-Reg '${CV}' 'CurrentBuildNumber').value
        Write-Reg '${WU_POL}' 'ProductVersion' 'String' $(if ($build -ge 22000) { 'Windows 11' } else { 'Windows 10' })
        Write-Reg '${WU_POL}' 'TargetReleaseVersionInfo' 'String' $cur
        Write-Reg '${WU_POL}' 'TargetReleaseVersion' 'DWord' 1
        return @{ items = $saved; version = $cur }`,
      revert: String.raw`
        $names = @('TargetReleaseVersion', 'TargetReleaseVersionInfo', 'ProductVersion')
        foreach ($n in $names) { Remove-Reg '${WU_POL}' $n }
        # A different version the user (or their organization) had pinned before is put back.
        if ($null -ne $State -and $State.items) {
          $old = @($State.items | Where-Object { $_.name -eq 'TargetReleaseVersionInfo' -and $_.had })
          if ($old.Count -gt 0 -and [string]$old[0].value -ne [string]$State.version) {
            foreach ($i in @($State.items)) { if ($i.had) { Write-Reg '${WU_POL}' ([string]$i.name) $(if ("$($i.kind)" -eq 'DWord') { 'DWord' } else { 'String' }) $(if ("$($i.kind)" -eq 'DWord') { [int]$i.value } else { [string]$i.value }) } }
          }
        }`
    }
  },

  /* ============================== ADDED IN 2.0 ============================== */
  {
    id: 'power.display',
    category: 'power',
    title: 'Never turn the screen off',
    description: 'Keeps the screen on while the PC is plugged in, on your current power plan, so it does not go dark during a long cutscene, a download or while you watch a stream with a controller.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: planSettingExists('7516b95f-f776-4464-8c53-06167f40cc99', '3c0bc021-c8a8-4e07-a973-6b14cbcb2b7e'),
    script: currentPlanSetting('7516b95f-f776-4464-8c53-06167f40cc99', '3c0bc021-c8a8-4e07-a973-6b14cbcb2b7e', 0, 600)
  },
  {
    id: 'power.standbynet',
    category: 'power',
    title: 'No network activity while asleep',
    description: 'On PCs that use modern standby, stops Windows staying connected while asleep to sync mail and fetch updates. The PC stays cooler in a bag and loses less battery overnight.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Power\\PowerSettings\\f15576e8-98b7-4186-b944-eafa664402d9', name: 'ACSettingIndex', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Power\\PowerSettings\\f15576e8-98b7-4186-b944-eafa664402d9', name: 'DCSettingIndex', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'power.energy',
    category: 'power',
    title: 'Stop energy use estimation',
    description: 'Stops Windows measuring how much power each app uses for the battery report and Task Manager’s power column. A small amount of background bookkeeping that a desktop never needs.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Power', name: 'EnergyEstimationEnabled', kind: 'DWord', value: 0 }]
  },
  {
    id: 'power.s3',
    category: 'power',
    title: 'Use classic sleep instead of modern standby',
    description: 'Tells Windows to use the older, deeper sleep state instead of modern standby, which keeps parts of the PC awake and is known for draining batteries and heating laptops in bags.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Only works when the PC’s firmware still offers classic sleep. On PCs that do not, Sleep can disappear from the power menu until you turn this off and restart.',
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Power', name: 'PlatformAoAcOverride', kind: 'DWord', value: 0 }]
  },
  {
    id: 'power.wakedevices',
    category: 'devices',
    title: 'Stop devices waking the PC',
    description: 'Stops the mouse, keyboard, network adapter and other devices from waking a sleeping PC, which is the usual cause of a PC that turns itself on in the night.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    inherent: true,
    warning: 'A sleeping PC no longer wakes when you move the mouse or press a key. Press the power button instead.',
    script: {
      check: String.raw`return (@(Get-WakeArmed).Count -eq 0)`,
      apply: String.raw`
        $armed = @(Get-WakeArmed)
        foreach ($d in $armed) { & powercfg.exe /devicedisablewake "$d" 2>$null | Out-Null }
        return @{ devices = $armed }`,
      revert: String.raw`
        if ($null -ne $State -and $State.devices) {
          foreach ($d in @($State.devices)) { & powercfg.exe /deviceenablewake "$d" 2>$null | Out-Null }
        }`
    }
  },
  {
    id: 'latency.lazymode',
    category: 'latency',
    title: 'Keep the multimedia scheduler alert',
    description: 'Stops the service that prioritizes game and audio threads from dropping into its slower idle mode between bursts of work. A long-standing tweak in the competitive scene; the effect is small and not everyone can measure one.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [{ path: MM, name: 'NoLazyMode', kind: 'DWord', value: 1 }]
  },
  {
    id: 'latency.timers',
    category: 'latency',
    title: 'Spread timers across all cores',
    description: 'Lets each processor core handle its own timers instead of funnelling them through one core, which can smooth frame pacing on processors with many cores.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'This is an undocumented kernel setting. If games stutter more after a restart, turn it off.',
    // Newer builds of Windows no longer contain the name, so writing it there would do nothing. A value
    // that is already set stays listed, so it can still be turned off.
    applicable: String.raw`return ((Test-WindowsReads 'ntoskrnl.exe' 'DistributeTimers') -or (Read-Reg 'HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\kernel' 'DistributeTimers').exists)`,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel', name: 'DistributeTimers', kind: 'DWord', value: 1 }]
  },
  {
    id: 'latency.csrss',
    category: 'latency',
    title: 'Raise the priority of the input process',
    description: 'Runs the Windows process that delivers mouse and keyboard input to games at high processor and disk priority, so a busy system does not delay it.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Changes how Windows schedules one of its own core processes. It is widely used, but turn it off if the PC feels less stable.',
    reg: [
      { path: 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\csrss.exe\\PerfOptions', name: 'CpuPriorityClass', kind: 'DWord', value: 3 },
      { path: 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\csrss.exe\\PerfOptions', name: 'IoPriority', kind: 'DWord', value: 3 }
    ]
  },
  {
    id: 'graphics.gpuenergy',
    category: 'graphics',
    title: 'Turn off the GPU energy driver',
    description: 'Stops the driver that samples how much power the graphics card draws for each app. It runs all the time and only feeds the power columns in Task Manager.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Task Manager no longer shows GPU power use per app.',
    applicable: String.raw`return ($null -ne (Get-SvcStart 'GpuEnergyDrv'))`,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\GpuEnergyDrv', name: 'Start', kind: 'DWord', value: 4, def: 2 }]
  },
  {
    id: 'input.numlock',
    category: 'input',
    title: 'Num Lock on at startup',
    description: 'Turns Num Lock on when Windows starts, at the sign-in screen and after you sign in, so the number pad types numbers straight away.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Control Panel\\Keyboard', name: 'InitialKeyboardIndicators', kind: 'String', value: '2' },
      { path: 'HKU\\.DEFAULT\\Control Panel\\Keyboard', name: 'InitialKeyboardIndicators', kind: 'String', value: '2147483650', def: '2147483648' }
    ]
  },
  {
    id: 'input.edgeswipe',
    category: 'input',
    title: 'Turn off screen edge swipes',
    description: 'On touchscreens, stops a swipe from the edge of the screen opening widgets or notifications over a game.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\EdgeUI`, name: 'AllowEdgeSwipe', kind: 'DWord', value: 0 }]
  },
  {
    id: 'input.officekey',
    category: 'input',
    title: 'Stop the Office shortcut',
    description: 'Stops Ctrl+Alt+Shift+Win, a combination that is easy to hit in a game, from opening the Microsoft 365 app or its website.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Classes\\ms-officeapp\\Shell\\Open\\Command', name: '', kind: 'String', value: 'rundll32' }]
  },
  {
    id: 'input.f1help',
    category: 'input',
    title: 'Stop F1 opening Windows help',
    description: 'Stops the F1 key opening a browser window with Windows help when a game or the desktop does not handle the key itself.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Classes\\TypeLib\\{8cec5860-07a1-11d9-b15e-000d56bfe6ee}\\1.0\\0\\win32', name: '', kind: 'String', value: '' },
      { path: 'HKCU\\Software\\Classes\\TypeLib\\{8cec5860-07a1-11d9-b15e-000d56bfe6ee}\\1.0\\0\\win64', name: '', kind: 'String', value: '' }
    ]
  },
  {
    id: 'net.ttl',
    category: 'network',
    title: 'Standard packet lifetime',
    description: 'Sets how many network hops a packet may cross to 64, the value most of the internet uses, instead of the Windows default of 128.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [{ path: TCPIP, name: 'DefaultTTL', kind: 'DWord', value: 64 }]
  },
  {
    id: 'net.hostprio',
    category: 'network',
    title: 'Faster name lookups',
    description: 'Raises the priority Windows gives to looking up server names, so the local cache, the hosts file and DNS are asked ahead of slower legacy methods.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\ServiceProvider', name: 'LocalPriority', kind: 'DWord', value: 4, def: 499 },
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\ServiceProvider', name: 'HostsPriority', kind: 'DWord', value: 5, def: 500 },
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\ServiceProvider', name: 'DnsPriority', kind: 'DWord', value: 6, def: 2000 },
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\ServiceProvider', name: 'NetbtPriority', kind: 'DWord', value: 7, def: 2001 }
    ]
  },
  {
    id: 'net.netbios',
    category: 'network',
    title: 'Turn off NetBIOS',
    description: 'Turns off an old way of finding other computers by name on every network adapter. It adds broadcast chatter and a lookup delay, and modern networks do not need it.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Very old PCs, network drives and printers that can only be found by NetBIOS name stop showing up.',
    script: {
      check: String.raw`
        $keys = @(Get-SubKeyNames '${NETBT}' | Where-Object { $_ -like 'Tcpip_*' })
        if ($keys.Count -eq 0) { return $false }
        foreach ($k in $keys) { if (-not (Test-RegEq "${NETBT}\$k" 'NetbiosOptions' 2)) { return $false } }
        return $true`,
      apply: String.raw`
        $saved = @()
        foreach ($k in @(Get-SubKeyNames '${NETBT}' | Where-Object { $_ -like 'Tcpip_*' })) {
          $r = Read-Reg "${NETBT}\$k" 'NetbiosOptions'
          $saved += @{ key = $k; had = [bool]$r.exists; value = $(if ($r.exists) { [int]$r.value } else { 0 }) }
          Write-Reg "${NETBT}\$k" 'NetbiosOptions' 'DWord' 2
        }
        return @{ items = $saved }`,
      revert: String.raw`
        $old = @{}
        if ($null -ne $State -and $State.items) { foreach ($i in @($State.items)) { $old[[string]$i.key] = [int]$i.value } }
        foreach ($k in @(Get-SubKeyNames '${NETBT}' | Where-Object { $_ -like 'Tcpip_*' })) {
          $to = 0
          if ($old.ContainsKey($k) -and $old[$k] -ne 2) { $to = $old[$k] }
          Write-Reg "${NETBT}\$k" 'NetbiosOptions' 'DWord' $to
        }`
    }
  },
  {
    id: 'net.mdns',
    category: 'network',
    title: 'Turn off local device discovery broadcasts',
    description: 'Stops Windows sending and answering mDNS broadcasts, the chatter devices use to find each other on your home network.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Casting to a TV, some wireless printers and other devices found automatically on your network can stop showing up.',
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Dnscache\\Parameters', name: 'EnableMDNS', kind: 'DWord', value: 0 }]
  },
  {
    id: 'net.doh',
    category: 'network',
    title: 'Encrypt DNS lookups',
    description: 'Tells Windows to encrypt the lookups that turn server names into addresses whenever your DNS provider supports it, such as Cloudflare or Google. Your internet provider can no longer read or tamper with them.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Dnscache\\Parameters', name: 'EnableAutoDoh', kind: 'DWord', value: 2 }]
  },
  {
    id: 'net.maxconn',
    category: 'network',
    title: 'More downloads at once per server',
    description: 'Raises the number of connections Windows allows to one server from 2–6 to 10. Launchers and updaters built on the Windows web components can fetch more files in parallel.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings', name: 'MaxConnectionsPerServer', kind: 'DWord', value: 10 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings', name: 'MaxConnectionsPer1_0Server', kind: 'DWord', value: 10 }
    ]
  },
  {
    id: 'memory.explorerpreload',
    category: 'memory',
    title: 'Stop File Explorer preloading',
    description: 'Stops newer versions of Windows keeping File Explorer loaded in memory from startup just so its first window opens a little sooner.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: EXPLORER_ADV, name: 'ShouldPrelaunchFileExplorer', kind: 'DWord', value: 0 }]
  },
  {
    id: 'memory.appsarchive',
    category: 'memory',
    title: 'Stop Windows archiving unused apps',
    description: 'Stops Windows removing most of a Store app or game you have not opened for a while to save space, which forces a download the next time you start it.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\Appx`, name: 'AllowAutomaticAppArchiving', kind: 'DWord', value: 0 }]
  },
  {
    id: 'memory.sysrestore',
    category: 'memory',
    title: 'Turn off System Restore',
    description: 'Stops Windows creating restore points, which take disk space and cause a burst of disk activity when drivers and updates install.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'You can no longer roll Windows back to an earlier restore point if a driver or update goes wrong. Tachyon can still undo its own changes.',
    reg: [
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore', name: 'DisableSR', kind: 'DWord', value: 1 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore', name: 'DisableConfig', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'memory.autoencrypt',
    category: 'memory',
    title: 'Stop Windows encrypting drives on its own',
    description: 'Stops Windows switching on device encryption by itself when you sign in with a Microsoft account. Encryption can slow an SSD noticeably. Drives that are already encrypted stay as they are.',
    impact: 2,
    risk: 'moderate',
    reboot: false,
    warning: 'Without encryption, someone who takes the drive out of a lost or stolen PC can read your files. Think twice on a laptop.',
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\BitLocker', name: 'PreventDeviceEncryption', kind: 'DWord', value: 1 }]
  },
  {
    id: 'memory.swapfile',
    category: 'memory',
    title: 'Turn off the app swap file',
    description: 'Removes the second, smaller paging file Windows keeps only for suspended Store apps. Frees a little disk space and stops that file being written to.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Store apps that are suspended in the background stay in memory instead of being written to disk, so they use a little more RAM.',
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management', name: 'SwapfileControl', kind: 'DWord', value: 0 }]
  },
  {
    id: 'services.upnp',
    category: 'services',
    title: 'Turn off UPnP device discovery',
    description: 'Disables the two services that look for UPnP devices such as media servers and smart TVs on your network.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Windows features that open router ports through UPnP, including Xbox party chat and some game hosting, can stop working. Network devices may disappear from File Explorer.',
    services: [
      { name: 'SSDPSRV', start: 4, def: 3 },
      { name: 'upnphost', start: 4, def: 3 }
    ]
  },
  {
    id: 'services.discovery',
    category: 'services',
    title: 'Turn off network discovery services',
    description: 'Disables the services that announce this PC to other computers and look for shared PCs, printers and connected devices on your network.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Other PCs no longer see this one under Network, and this PC no longer finds theirs. Typing an address still works.',
    services: [
      { name: 'FDResPub', start: 4, def: 3 },
      { name: 'fdPHost', start: 4, def: 3 },
      { name: 'NcdAutoSetup', start: 4, def: 3 }
    ]
  },
  {
    id: 'services.webclient',
    category: 'services',
    title: 'Turn off web folder and NetBIOS helper services',
    description: 'Disables the service that lets Windows open web addresses as if they were folders, and the helper for NetBIOS name lookups. Neither is used by games.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'WebDAV drives, such as some cloud storage and SharePoint mapped as a drive letter, stop working.',
    services: [
      { name: 'WebClient', start: 4, def: 3 },
      { name: 'lmhosts', start: 4, def: 3 }
    ]
  },
  {
    id: 'services.aifabric',
    category: 'services',
    title: 'Stop the Windows AI service starting with the PC',
    description: 'Changes the Windows AI Fabric service from starting with Windows to starting only when something asks for it.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`return ($null -ne (Get-SvcStart 'WSAIFabricSvc'))`,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\WSAIFabricSvc', name: 'Start', kind: 'DWord', value: 3, def: 2 }]
  },
  {
    id: 'privacy.brave',
    category: 'apps',
    title: 'Quiet Brave',
    description: 'Turns off the extras Brave adds to the browser: Rewards, Wallet, VPN prompts, Leo AI, Talk and News.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: BRAVE_POL, name: 'BraveRewardsDisabled', kind: 'DWord', value: 1 },
      { path: BRAVE_POL, name: 'BraveWalletDisabled', kind: 'DWord', value: 1 },
      { path: BRAVE_POL, name: 'BraveVPNDisabled', kind: 'DWord', value: 1 },
      { path: BRAVE_POL, name: 'BraveAIChatEnabled', kind: 'DWord', value: 0 },
      { path: BRAVE_POL, name: 'BraveTalkDisabled', kind: 'DWord', value: 1 },
      { path: BRAVE_POL, name: 'BraveNewsDisabled', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'privacy.chromeai',
    category: 'apps',
    title: 'Turn off AI features in Chrome',
    description: 'Turns off Gemini, Help me write, AI history search, tab compare and AI themes in Chrome, and stops Chrome downloading its on-device AI model, which takes several gigabytes of disk.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    warning: 'Chrome shows “Managed by your organization” in its menu, because this uses Chrome’s policy settings.',
    reg: [
      { path: CHROME_POL, name: 'GenAILocalFoundationalModelSettings', kind: 'DWord', value: 1 },
      { path: CHROME_POL, name: 'GeminiSettings', kind: 'DWord', value: 1 },
      { path: CHROME_POL, name: 'AIModeSettings', kind: 'DWord', value: 1 },
      { path: CHROME_POL, name: 'HelpMeWriteSettings', kind: 'DWord', value: 2 },
      { path: CHROME_POL, name: 'HistorySearchSettings', kind: 'DWord', value: 2 },
      { path: CHROME_POL, name: 'TabCompareSettings', kind: 'DWord', value: 2 },
      { path: CHROME_POL, name: 'CreateThemesSettings', kind: 'DWord', value: 2 },
      { path: CHROME_POL, name: 'DevToolsGenAiSettings', kind: 'DWord', value: 2 }
    ]
  },
  {
    id: 'privacy.edgeai',
    category: 'apps',
    title: 'Turn off AI features in Edge',
    description: 'Stops Copilot in Edge reading the page you are on, and turns off AI history search, the inline writing helper, AI themes and Edge’s on-device AI model download.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: EDGE_POL, name: 'CopilotPageContext', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'CopilotCDPPageContext', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'EdgeHistoryAISearchEnabled', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'ComposeInlineEnabled', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'GenAILocalFoundationalModelSettings', kind: 'DWord', value: 1 },
      { path: EDGE_POL, name: 'NewTabPageBingChatEnabled', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'BuiltInAIAPIsEnabled', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'AIGenThemesEnabled', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'ShareBrowsingHistoryWithCopilotSearchAllowed', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'privacy.lockcamera',
    category: 'privacy',
    title: 'No camera on the lock screen',
    description: 'Stops the camera being opened from the lock screen before anyone has signed in.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\Personalization`, name: 'NoLockScreenCamera', kind: 'DWord', value: 1 }]
  },
  {
    id: 'privacy.appaccess',
    category: 'privacy',
    title: 'Stop Store apps reading contacts, calendar and messages',
    description: 'Blocks Store apps from reading your account details, contacts, calendar, call history, email, text messages and tasks. Programs you install from the web, including games and launchers, are not affected.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Store apps that need this information, such as Outlook, Calendar, People and Phone Link, stop working properly.',
    reg: [
      { path: `${POL}\\AppPrivacy`, name: 'LetAppsAccessAccountInfo', kind: 'DWord', value: 2 },
      { path: `${POL}\\AppPrivacy`, name: 'LetAppsAccessContacts', kind: 'DWord', value: 2 },
      { path: `${POL}\\AppPrivacy`, name: 'LetAppsAccessCalendar', kind: 'DWord', value: 2 },
      { path: `${POL}\\AppPrivacy`, name: 'LetAppsAccessCallHistory', kind: 'DWord', value: 2 },
      { path: `${POL}\\AppPrivacy`, name: 'LetAppsAccessEmail', kind: 'DWord', value: 2 },
      { path: `${POL}\\AppPrivacy`, name: 'LetAppsAccessMessaging', kind: 'DWord', value: 2 },
      { path: `${POL}\\AppPrivacy`, name: 'LetAppsAccessTasks', kind: 'DWord', value: 2 }
    ]
  },
  {
    id: 'privacy.ink',
    category: 'privacy',
    title: 'Turn off Windows Ink Workspace',
    description: 'Turns off the pen workspace and its suggested apps. Only useful on PCs with a pen, where it also runs in the background.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\WindowsInkWorkspace', name: 'AllowWindowsInkWorkspace', kind: 'DWord', value: 0 }]
  },
  {
    id: 'privacy.mediadrm',
    category: 'privacy',
    title: 'Stop media licence checks online',
    description: 'Stops Windows Media contacting Microsoft to fetch licences for protected music and video files, which identifies your PC each time.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Old protected Windows Media files that need a new licence will not play.',
    reg: [{ path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\WMDRM', name: 'DisableOnline', kind: 'DWord', value: 1 }]
  },
  {
    id: 'privacy.resume',
    category: 'privacy',
    title: 'Turn off resume from your phone',
    description: 'Stops Windows offering to continue on this PC what you were doing on your phone, which keeps a connection to your Microsoft account running.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CrossDeviceResume\\Configuration', name: 'IsResumeAllowed', kind: 'DWord', value: 0 }]
  },
  {
    id: 'privacy.promos',
    category: 'privacy',
    title: 'Stop backup reminders and promoted apps',
    description: 'Stops the reminders to back up to OneDrive, the promoted apps in the Share window, the Get Started app after updates and the suggested websites in Start.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\Windows.SystemToast.BackupReminder', name: 'Enabled', kind: 'DWord', value: 0 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CDP', name: 'EnablePromotionalAppsForShare', kind: 'DWord', value: 0 },
      { path: `${POL}\\CloudContent`, name: 'DisableGetStarted', kind: 'DWord', value: 1 },
      { path: `${POL}\\Explorer`, name: 'HideRecommendedPersonalizedSites', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'privacy.spotlight',
    category: 'privacy',
    title: 'No Windows Spotlight on the desktop',
    description: 'Stops Windows downloading a new desktop picture from Microsoft each day and removes the “Learn about this picture” icon from the desktop.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Policies\\Microsoft\\Windows\\CloudContent', name: 'DisableSpotlightCollectionOnDesktop', kind: 'DWord', value: 1 }]
  },
  {
    id: 'visuals.alttab',
    category: 'visuals',
    title: 'Alt+Tab shows windows only',
    description: 'Stops Alt+Tab listing every browser tab as if it were a window, so switching out of a game and back takes fewer presses.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: EXPLORER_ADV, name: 'MultiTaskingAltTabFilter', kind: 'DWord', value: 3 }]
  },
  {
    id: 'visuals.lastactive',
    category: 'visuals',
    title: 'Taskbar click opens the last window',
    description: 'When an app has several windows, clicking its taskbar button goes straight to the one you used last instead of showing a row of previews to pick from.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: EXPLORER_ADV, name: 'LastActiveClick', kind: 'DWord', value: 1 }]
  },
  {
    id: 'visuals.combine',
    category: 'visuals',
    title: 'Never combine taskbar buttons',
    description: 'Gives every window its own labelled button on the taskbar, on every screen, instead of stacking them behind one icon.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: EXPLORER_ADV, name: 'TaskbarGlomLevel', kind: 'DWord', value: 2, def: 0 },
      { path: EXPLORER_ADV, name: 'MMTaskbarGlomLevel', kind: 'DWord', value: 2, def: 0 }
    ]
  },
  {
    id: 'visuals.taskbarleft',
    category: 'visuals',
    title: 'Start button on the left',
    description: 'Moves Start and the taskbar icons to the left corner, where a throw of the mouse always finds them.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: EXPLORER_ADV, name: 'TaskbarAl', kind: 'DWord', value: 0, def: 1 }]
  },
  {
    id: 'visuals.darkmode',
    category: 'visuals',
    title: 'Dark mode',
    description: 'Switches Windows and apps to their dark colours. Easier on the eyes at night and it uses less power on OLED screens.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', name: 'AppsUseLightTheme', kind: 'DWord', value: 0, def: 1 },
      { path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', name: 'SystemUsesLightTheme', kind: 'DWord', value: 0, def: 1 }
    ]
  },
  {
    id: 'visuals.hidden',
    category: 'visuals',
    title: 'Show hidden files',
    description: 'Shows hidden files and folders in File Explorer, such as AppData, where most games keep their saves and settings.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: EXPLORER_ADV, name: 'Hidden', kind: 'DWord', value: 1, def: 2 }]
  },
  {
    id: 'visuals.settingshome',
    category: 'visuals',
    title: 'Hide the Settings home page',
    description: 'Removes the Home page from Settings, which mostly shows Microsoft account and subscription offers, so Settings opens on System.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    script: hiddenPage('home')
  },
  {
    id: 'visuals.verbose',
    category: 'visuals',
    title: 'Show what Windows is doing at startup and shutdown',
    description: 'Replaces the plain “Please wait” with the step Windows is on while it starts, shuts down or signs you in, so a slow start shows what is holding it up.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System', name: 'VerboseStatus', kind: 'DWord', value: 1 }]
  },
  {
    id: 'visuals.bsod',
    category: 'visuals',
    title: 'Show technical details on crash screens',
    description: 'Makes a blue or black crash screen show the error parameters instead of a sad face, which helps to work out whether a driver, memory or a game’s anti-cheat caused it.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\CrashControl', name: 'DisplayParameters', kind: 'DWord', value: 1 },
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\CrashControl', name: 'DisableEmoticon', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'visuals.wallpaper',
    category: 'visuals',
    title: 'Full-quality desktop wallpaper',
    description: 'Stops Windows compressing a JPEG wallpaper when you set it, which leaves visible blockiness on large and high-resolution screens.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Control Panel\\Desktop', name: 'JPEGImportQuality', kind: 'DWord', value: 100 }]
  },
  {
    id: 'visuals.shortcutsuffix',
    category: 'visuals',
    title: 'No “- Shortcut” on new shortcuts',
    description: 'Stops Windows adding “- Shortcut” to the name of every shortcut you create.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\NamingTemplates', name: 'ShortcutNameTemplate', kind: 'String', value: '"%s.lnk"' }]
  },
  {
    id: 'visuals.compact',
    category: 'visuals',
    title: 'Compact File Explorer rows',
    description: 'Removes the extra padding between files in File Explorer so more of a folder fits on screen.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: EXPLORER_ADV, name: 'UseCompactMode', kind: 'DWord', value: 1 }]
  },
  {
    id: 'visuals.networknav',
    category: 'visuals',
    title: 'Hide Network in File Explorer',
    description: 'Removes Network from the side pane of File Explorer, which also stops Explorer pausing to look for other computers when you scroll past it.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Classes\\CLSID\\{F02C1A0D-BE21-4350-88B0-7367FC96EF3C}', name: 'System.IsPinnedToNameSpaceTree', kind: 'DWord', value: 0 }]
  },
  {
    id: 'visuals.nosnap',
    category: 'visuals',
    title: 'Turn off window snapping',
    description: 'Stops windows resizing themselves when dragged to a screen edge, which gets in the way when you move a windowed game between monitors.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Control Panel\\Desktop', name: 'WindowArrangementActive', kind: 'String', value: '0', def: '1' }]
  },
  {
    id: 'visuals.scrollbars',
    category: 'visuals',
    title: 'Always show scrollbars',
    description: 'Keeps scrollbars at full width in Settings and Store apps instead of shrinking them to a thin line until the mouse is over them.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Control Panel\\Accessibility', name: 'DynamicScrollbars', kind: 'DWord', value: 0 }]
  },
  {
    id: 'visuals.thumbsdb',
    category: 'visuals',
    title: 'No thumbnail files on network folders',
    description: 'Stops File Explorer writing hidden Thumbs.db files into folders on a NAS or another PC, which slows browsing them and stops folders being deleted.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKCU\\Software\\Policies\\Microsoft\\Windows\\Explorer', name: 'DisableThumbsDBOnNetworkFolders', kind: 'DWord', value: 1 }]
  },
  {
    id: 'visuals.thumbkeep',
    category: 'visuals',
    title: 'Keep the thumbnail cache',
    description: 'Stops Windows’ automatic cleanup throwing away the thumbnail cache, so folders full of screenshots and clips do not have to rebuild every preview.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VolumeCaches\\Thumbnail Cache', name: 'Autorun', kind: 'DWord', value: 0 }]
  },
  {
    id: 'visuals.ctxshare',
    category: 'visuals',
    title: 'Right-click menu without sharing entries',
    description: 'Removes “Give access to”, “Share”, “Cast to Device” and “Include in library” from the right-click menu. Takes effect after you sign out or restart File Explorer.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: SHELL_BLOCKED, name: '{f81e9010-6ea4-11ce-a7ff-00aa003ca9f6}', kind: 'String', value: '' },
      { path: SHELL_BLOCKED, name: '{e2bf9676-5f8f-435c-97eb-11607a5bedf7}', kind: 'String', value: '' },
      { path: SHELL_BLOCKED, name: '{7AD84985-87B4-4a16-BE58-8B72A5B390F7}', kind: 'String', value: '' },
      { path: SHELL_BLOCKED, name: '{3dad6c5d-2167-4cae-9914-f99e41c12cfa}', kind: 'String', value: '' }
    ]
  },
  {
    id: 'visuals.ctxlegacy',
    category: 'visuals',
    title: 'Right-click menu without old extras',
    description: 'Removes “Restore previous versions” and “Troubleshoot compatibility” from the right-click menu. Takes effect after you sign out or restart File Explorer.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: SHELL_BLOCKED, name: '{596AB062-B4D2-4215-9F74-E9109B0A8153}', kind: 'String', value: '' },
      { path: SHELL_BLOCKED, name: '{1d27f844-3a1f-4410-85ac-14651078412d}', kind: 'String', value: '' }
    ]
  },
  {
    id: 'updates.asap',
    category: 'updates',
    title: 'Do not get updates before everyone else',
    description: 'Turns off “Get the latest updates as soon as they’re available”, which puts your PC first in line for new features that are still being rolled out.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: WU_UX, name: 'IsContinuousInnovationOptedIn', kind: 'DWord', value: 0 }]
  },
  {
    id: 'updates.activehours',
    category: 'updates',
    title: 'No update restarts from 9 in the morning to 3 at night',
    description: 'Sets the hours in which Windows may not restart for an update to the longest range it allows, 9:00 to 3:00, so a restart cannot land in an evening session.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: WU_POL, name: 'SetActiveHours', kind: 'DWord', value: 1 },
      { path: WU_POL, name: 'ActiveHoursStart', kind: 'DWord', value: 9 },
      { path: WU_POL, name: 'ActiveHoursEnd', kind: 'DWord', value: 3 }
    ]
  },
  {
    id: 'latency.defenderscan',
    category: 'latency',
    title: 'Limit how much CPU antivirus scans use',
    description: 'Halves the share of the processor a scheduled Microsoft Defender scan may use, to 25%, and runs those scans at low priority so one that starts mid-game is harder to notice.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Scheduled scans take longer to finish. Real-time protection is not changed. Has no effect while another antivirus is in charge.',
    reg: [
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows Defender\\Scan', name: 'AvgCPULoadFactor', kind: 'DWord', value: 25 },
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows Defender\\Scan', name: 'LowCpuPriority', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'debloat.chat',
    category: 'debloat',
    title: 'Remove the Chat icon',
    description: 'Removes the Teams Chat icon from the taskbar and stops Windows putting it back.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\Windows Chat`, name: 'ChatIcon', kind: 'DWord', value: 3 }]
  },
  {
    id: 'debloat.newoutlook',
    category: 'debloat',
    title: 'Stop the switch to the new Outlook',
    description: 'Stops classic Outlook moving you to the new Outlook app on its own and hides the “Try the new Outlook” switch.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Policies\\Microsoft\\Office\\16.0\\Outlook\\Preferences', name: 'NewOutlookMigrationUserSetting', kind: 'DWord', value: 0 },
      { path: 'HKCU\\Software\\Microsoft\\Office\\16.0\\Outlook\\Options\\General', name: 'HideNewOutlookToggle', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'debloat.storeopen',
    category: 'debloat',
    title: 'No “Look for an app in the Store”',
    description: 'Removes the Store suggestion from the window that asks which app should open a file.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: `${POL}\\Explorer`, name: 'NoUseStoreOpenWith', kind: 'DWord', value: 1 }]
  },
  {
    id: 'debloat.coinstallers',
    category: 'debloat',
    title: 'Stop devices installing their own apps',
    description: 'Stops a mouse, keyboard or headset from making Windows download and install the maker’s software, such as Razer Synapse or Armoury Crate, the moment you plug it in.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'You have to download a device’s software yourself if you want its lighting or button settings.',
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Device Installer', name: 'DisableCoInstallers', kind: 'DWord', value: 1 }]
  },
  {
    id: 'debloat.pca',
    category: 'debloat',
    title: 'Turn off the Program Compatibility Assistant',
    description: 'Stops Windows watching every program you start for known compatibility problems and popping up afterwards to ask whether it ran correctly.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Windows no longer suggests compatibility settings for old games that fail to start.',
    reg: [{ path: `${POL}\\AppCompat`, name: 'DisablePCA', kind: 'DWord', value: 1 }]
  },
  {
    id: 'debloat.autologgers',
    category: 'debloat',
    title: 'Stop background trace recordings',
    description: 'Stops several diagnostic recordings Windows starts at every boot and keeps writing to disk: quality metrics, boot tracing, first-run setup, mobile network and network tracing.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Microsoft support tools have less to go on if you ask them to diagnose a problem with startup or networking.',
    applicable: String.raw`return (@(Get-AutologgerKeys).Count -gt 0)`,
    script: {
      check: String.raw`
        $keys = @(Get-AutologgerKeys)
        if ($keys.Count -eq 0) { return $false }
        foreach ($k in $keys) { if (-not (Test-RegEq $k 'Start' 0)) { return $false } }
        return $true`,
      apply: String.raw`
        $saved = @(); $done = 0
        foreach ($k in @(Get-AutologgerKeys)) {
          $r = Read-Reg $k 'Start'
          try { Write-Reg $k 'Start' 'DWord' 0; $done++; $saved += @{ key = $k; value = [int]$r.value } } catch { }
        }
        if ($done -eq 0) { throw 'Windows did not allow any of the recordings to be changed' }
        return @{ items = $saved }`,
      revert: String.raw`
        $old = @{}
        if ($null -ne $State -and $State.items) { foreach ($i in @($State.items)) { $old[[string]$i.key] = [int]$i.value } }
        foreach ($k in @(Get-AutologgerKeys)) {
          $to = 1
          if ($old.ContainsKey($k) -and $old[$k] -ne 0) { $to = $old[$k] }
          try { Write-Reg $k 'Start' 'DWord' $to } catch { }
        }`
    }
  },

  /* ============================== ADDED IN 2.1: DEVICES ============================== */
  {
    id: 'devices.gpuprio',
    category: 'devices',
    title: 'High interrupt priority for the graphics card',
    description: 'Asks Windows to handle signals from the graphics card ahead of other devices. A popular tweak among competitive players; on most PCs the difference is too small to measure. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    ...irqPriority(`'gpu'`)
  },
  {
    id: 'devices.usbprio',
    category: 'devices',
    title: 'High interrupt priority for USB controllers',
    description: 'Asks Windows to handle signals from the USB controllers, which carry your mouse, keyboard, controller and headset, ahead of other devices. Helps some PCs with uneven input and does nothing on others. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    ...irqPriority(`'usb'`)
  },
  {
    id: 'devices.netprio',
    category: 'devices',
    title: 'High interrupt priority for the network adapter',
    description: 'Asks Windows to handle signals from the network adapter ahead of other devices, so packets wait less when the PC is busy. The effect on ping is small at best. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    ...irqPriority(`'net'`)
  },
  {
    id: 'devices.msi',
    category: 'devices',
    title: 'Message-signaled interrupts for USB and network',
    description: 'Makes sure the USB controllers and network adapter use MSI instead of shared line-based interrupts, which cuts interrupt latency. Only touches devices whose driver says it supports MSI; most modern ones already use it. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    inherent: true,
    applicable: String.raw`return (@(Get-IrqDevices 'usb','net' | Where-Object { (Read-Reg "$(Get-IrqKey $_)\MessageSignaledInterruptProperties" 'MSISupported').exists }).Count -gt 0)`,
    script: {
      check: String.raw`
        $devs = @(Get-IrqDevices 'usb','net' | Where-Object { (Read-Reg "$(Get-IrqKey $_)\MessageSignaledInterruptProperties" 'MSISupported').exists })
        if ($devs.Count -eq 0) { return $false }
        foreach ($d in $devs) { if (-not (Test-RegEq "$(Get-IrqKey $d)\MessageSignaledInterruptProperties" 'MSISupported' 1)) { return $false } }
        return $true`,
      apply: String.raw`
        $saved = @()
        foreach ($d in @(Get-IrqDevices 'usb','net')) {
          $p = "$(Get-IrqKey $d)\MessageSignaledInterruptProperties"
          $prev = Read-Reg $p 'MSISupported'
          if (-not $prev.exists -or [string]$prev.value -eq '1') { continue }
          $saved += @{ path = $p; prev = $prev }
          Write-Reg $p 'MSISupported' 'DWord' 1
        }
        return @{ items = $saved }`,
      revert: String.raw`
        if ($null -eq $State) { return }
        foreach ($i in @($State.items)) { Restore-Reg $i.path 'MSISupported' $i.prev }`
    }
  },
  {
    id: 'devices.usbidle',
    category: 'devices',
    title: 'Stop USB devices dozing',
    description: 'Turns off the per-device power saving that lets a mouse, keyboard, controller or headset doze between inputs, which can add a delay to the first movement after a pause. Applies to the devices plugged in now; unplug and replug them, or restart, for it to take effect.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    inherent: true,
    applicable: String.raw`return (@(Get-UsbIdleValues).Count -gt 0)`,
    script: {
      check: String.raw`
        $v = @(Get-UsbIdleValues)
        if ($v.Count -eq 0) { return $false }
        foreach ($x in $v) { if ([string]$x.value -notmatch '^0+$') { return $false } }
        return $true`,
      apply: String.raw`
        $saved = @()
        foreach ($x in @(Get-UsbIdleValues)) {
          if ([string]$x.value -match '^0+$') { continue }
          $saved += @{ path = $x.path; name = $x.name; prev = @{ exists = $true; kind = $x.kind; value = $x.value } }
          if ($x.kind -eq 'Binary') { Write-Reg $x.path $x.name 'Binary' ('00' * (([string]$x.value).Length / 2)) } else { Write-Reg $x.path $x.name 'DWord' 0 }
        }
        return @{ items = $saved }`,
      revert: String.raw`
        if ($null -eq $State) { return }
        foreach ($i in @($State.items)) { Restore-Reg $i.path $i.name $i.prev }`
    }
  },
  {
    id: 'devices.audioidle',
    category: 'devices',
    title: 'Keep sound devices awake',
    description: 'Stops sound devices powering down after a few seconds of silence. That power-down is what causes a pop, or a clipped first moment of sound, when audio starts again. Needs a restart.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    inherent: true,
    applicable: String.raw`return (@(Get-AudioIdleValues).Count -gt 0)`,
    script: {
      check: String.raw`
        $v = @(Get-AudioIdleValues)
        if ($v.Count -eq 0) { return $false }
        foreach ($x in $v) { if ([string]$x.value -notmatch '^0+$') { return $false } }
        return $true`,
      apply: String.raw`
        $saved = @()
        foreach ($x in @(Get-AudioIdleValues)) {
          if ([string]$x.value -match '^0+$') { continue }
          $saved += @{ path = $x.path; name = $x.name; prev = @{ exists = $true; kind = $x.kind; value = $x.value } }
          if ($x.kind -eq 'Binary') { Write-Reg $x.path $x.name 'Binary' ('00' * (([string]$x.value).Length / 2)) } else { Write-Reg $x.path $x.name 'DWord' 0 }
        }
        return @{ items = $saved }`,
      revert: String.raw`
        if ($null -eq $State) { return }
        foreach ($i in @($State.items)) { Restore-Reg $i.path $i.name $i.prev }`
    }
  },
  /* ============================== ADDED IN 2.2: APPS, GRAPHICS DRIVERS, PROCESSOR ============================== */
  {
    id: 'apps.steam',
    category: 'apps',
    title: 'Keep Steam out of the way',
    description:
      'Stops Steam opening when you sign in, and on PCs with two graphics chips moves its built-in browser (the store, friends list and overlay pages) to the power-saving one, so it stops taking video memory from the game. Steam still opens when you start it or one of its games.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    inherent: true,
    ...wantsTweak(
      String.raw`
      $steam = [string](Read-Reg 'HKCU\Software\Valve\Steam' 'SteamPath').value
      if (-not $steam) { $steam = [string](Read-Reg 'HKLM\SOFTWARE\WOW6432Node\Valve\Steam' 'InstallPath').value }
      $wants += @(Get-StartupWant 'Steam')
      if ($steam) { foreach ($d in 'cef.win64', 'cef.win7x64') { $wants += @(Get-GpuWant (Join-Path ($steam -replace '/', '\') "bin\cef\$d\steamwebhelper.exe") 1) } }`,
      String.raw`return [bool]((Read-Reg 'HKCU\Software\Valve\Steam' 'SteamPath').exists -or (Read-Reg 'HKLM\SOFTWARE\WOW6432Node\Valve\Steam' 'InstallPath').exists)`
    )
  },
  {
    id: 'apps.discord',
    category: 'apps',
    title: 'Stop Discord opening at sign-in',
    description:
      'Turns off Discord’s entry in the Windows startup list, so it and its updater no longer load every time you sign in. Discord starts, and updates, when you open it. This is the same switch as the Startup tab in Task Manager.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    inherent: true,
    ...wantsTweak(String.raw`$wants += @(Get-StartupWant 'Discord')`, String.raw`return (Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'Discord\Update.exe'))`)
  },
  {
    id: 'apps.spotify',
    category: 'apps',
    title: 'Keep Spotify out of the way',
    description:
      'Stops Spotify opening when you sign in, and on PCs with two graphics chips draws its window on the power-saving one, leaving the fast card to the game. Applies to Spotify installed from spotify.com, not the Microsoft Store version.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    inherent: true,
    ...wantsTweak(
      String.raw`
      $wants += @(Get-StartupWant 'Spotify')
      $wants += @(Get-GpuWant (Join-Path $env:APPDATA 'Spotify\Spotify.exe') 1)`,
      String.raw`return (Test-Path -LiteralPath (Join-Path $env:APPDATA 'Spotify\Spotify.exe'))`
    )
  },
  {
    id: 'apps.obs',
    category: 'apps',
    title: 'Give OBS Studio room to record',
    description:
      'Runs OBS on the high-performance graphics card, the one your game draws on, so capturing a frame does not mean copying it between two cards. Also starts OBS above normal priority, so the recording or stream keeps up when the game fills the processor.',
    impact: 2,
    risk: 'moderate',
    reboot: false,
    ...captureApp(
      String.raw`
      $obs = [string](Read-Reg 'HKLM\SOFTWARE\OBS Studio' '').value
      if (-not $obs) { $obs = Join-Path $env:ProgramFiles 'obs-studio' }
      $exes = @((Join-Path $obs 'bin\64bit\obs64.exe'))`,
      ['obs64.exe']
    )
  },
  {
    id: 'apps.streamlabs',
    category: 'apps',
    title: 'Give Streamlabs room to record',
    description:
      'Runs Streamlabs Desktop on the high-performance graphics card, the one your game draws on, and starts it above normal priority, so the stream keeps up when the game fills the processor.',
    impact: 2,
    risk: 'moderate',
    reboot: false,
    ...captureApp(
      String.raw`$exes = @((Join-Path $env:ProgramFiles 'Streamlabs OBS\Streamlabs OBS.exe'), (Join-Path $env:ProgramFiles 'Streamlabs Desktop\Streamlabs Desktop.exe'))`,
      ['Streamlabs OBS.exe', 'Streamlabs Desktop.exe']
    )
  },
  {
    id: 'apps.adobe',
    category: 'apps',
    title: 'Stop Adobe background services',
    description:
      'Turns off the Adobe update services and sets the Adobe licence-check services to start only when an Adobe app asks for them. Between them they run all day on a PC that has Acrobat or Creative Cloud installed, whether or not you open either.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Acrobat and Creative Cloud stop updating themselves while this is on. Update them from inside the app, or turn this off first.',
    applicable: `${ADOBE_SERVICES}\nforeach ($n in $adobe.Keys) { if ($null -ne (Get-SvcStart $n)) { return $true } }\nreturn $false`,
    script: {
      check: `${ADOBE_SERVICES}
        $found = $false
        foreach ($n in $adobe.Keys) { $s = Get-SvcStart $n; if ($null -ne $s) { $found = $true; if ($s -lt $adobe[$n]) { return $false } } }
        return $found`,
      apply: `${ADOBE_SERVICES}
        $saved = @()
        foreach ($n in $adobe.Keys) {
          $s = Get-SvcStart $n
          if ($null -eq $s) { continue }
          $saved += @{ name = $n; start = $s }
          if ($s -lt $adobe[$n]) { Set-SvcStart $n ([int]$adobe[$n]) $true }
        }
        return @{ items = $saved }`,
      revert: `${ADOBE_SERVICES}
        if ($null -ne $State) { foreach ($i in @($State.items)) { Set-SvcStart ([string]$i.name) ([int]$i.start) $false }; return }
        foreach ($n in $adobe.Keys) { Set-SvcStart $n 2 $false }`
    }
  },
  {
    id: 'graphics.amdpower',
    category: 'graphics',
    title: 'Keep Radeon video blocks powered',
    description:
      'Stops the Radeon driver switching off the parts of the card that encode and decode video, and slowing their clocks, between uses. Recording, streaming and video in the background then start without the short wake-up. Only changes settings your driver already has. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    inherent: true,
    ...gpuDriverValues('Advanced Micro Devices|AMD|ATI Tech', {
      DisableVCEPowerGating: 1,
      DisableSAMUPowerGating: 1,
      DisableUVDPowerGatingDynamic: 1,
      EnableUvdClockGating: 0,
      EnableVceSwClockGating: 0,
      PP_SclkDeepSleepDisable: 1
    })
  },
  {
    id: 'graphics.amdaspm',
    category: 'graphics',
    title: 'Turn off Radeon link power saving',
    description:
      'Stops the Radeon driver putting the card’s connection to the motherboard into its low-power states when the card is quiet. Waking that link takes a moment, which a few PCs show as a hitch. Uses a little more power at idle. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    inherent: true,
    ...gpuDriverValues('Advanced Micro Devices|AMD|ATI Tech', { EnableAspmL0s: 0, EnableAspmL1: 0 })
  },
  {
    id: 'graphics.amdevents',
    category: 'graphics',
    title: 'Turn off the AMD External Events service',
    description:
      'Stops the Radeon helper service (atiesrxx.exe and atieclxx.exe) from starting with Windows. On some driver versions people have measured it writing to the system drive all day, hundreds of gigabytes in the worst reports, which wears an SSD for nothing. Most PCs do not have the fault, so check Task Manager first: Details tab, add the "I/O write bytes" column and see whether atieclxx.exe keeps climbing. Takes effect after a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning:
      'This service is what switches FreeSync on. With it off, FreeSync and variable refresh rate usually stop working, and Radeon hotkeys for display settings can stop too. If you use FreeSync, leave this alone unless you have seen the disk writes yourself.',
    applicable: `return ($null -ne (Get-SvcStart 'AMD External Events Utility'))`,
    script: {
      check: `$s = Get-SvcStart 'AMD External Events Utility'; return ($null -ne $s -and $s -eq 4)`,
      apply: `$s = Get-SvcStart 'AMD External Events Utility'
        if ($null -eq $s) { throw 'The AMD External Events service is not installed' }
        Set-SvcStart 'AMD External Events Utility' 4 $false
        return @{ start = $s }`,
      revert: `$to = 2
        if ($null -ne $State -and $null -ne $State.start -and [int]$State.start -ne 4) { $to = [int]$State.start }
        Set-SvcStart 'AMD External Events Utility' $to $false`
    }
  },
  {
    id: 'graphics.amdtasks',
    category: 'graphics',
    title: 'Stop Radeon Software background tasks',
    description:
      'Disables the scheduled tasks AMD adds for its recording helper, its installer launcher and the AMD Link updater. They start at sign-in or on a timer whether or not you use those features. Radeon Software itself still starts and keeps your settings.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Instant Replay and recording from Radeon Software may not start on their own while this is on. Turn it off if you record with Radeon Software.',
    applicable: String.raw`return ((Test-Admin) -and @(Get-TaskList ${AMD_TASKS}).Count -gt 0)`,
    script: {
      check: String.raw`
        $list = @(Get-TaskList ${AMD_TASKS})
        if ($list.Count -eq 0) { return $false }
        foreach ($t in $list) { if ("$($t.State)" -ne 'Disabled') { return $false } }
        return $true`,
      apply: String.raw`
        $saved = @()
        try {
          foreach ($t in @(Get-TaskList ${AMD_TASKS})) {
            if ("$($t.State)" -eq 'Disabled') { continue }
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
        if ($null -ne $State) { $items = @($State.items) } else { $items = @(Get-TaskList ${AMD_TASKS} | ForEach-Object { @{ path = $_.TaskPath; name = $_.TaskName } }) }
        foreach ($i in $items) { Enable-ScheduledTask -TaskPath $i.path -TaskName $i.name -ErrorAction SilentlyContinue | Out-Null }`
    }
  },
  {
    id: 'graphics.nvpstate',
    category: 'graphics',
    title: 'Keep the NVIDIA card in its full power state',
    description:
      'Stops the NVIDIA driver dropping the card into lower power states between bursts of work, so it never has to climb back up when a frame arrives. Needs a restart.',
    impact: 1,
    risk: 'advanced',
    reboot: true,
    warning:
      'The card stays at full power all the time, including on the desktop: it runs warmer, its fans may never stop, and it uses noticeably more electricity. On a laptop the battery drains much faster.',
    ...gpuDriverValues('NVIDIA', { DisableDynamicPstate: 1 }, true)
  },
  {
    id: 'graphics.nvdpc',
    category: 'graphics',
    title: 'Spread NVIDIA driver work across cores',
    description:
      'Lets the NVIDIA driver queue its follow-up work on whichever core took the interrupt instead of sending all of it to one core. On processors with many cores this can smooth out frame times. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    ...gpuDriverValues('NVIDIA', { RmGpsPsEnablePerCpuCoreDpc: 1 }, true)
  },
  {
    id: 'graphics.nvhdcp',
    category: 'graphics',
    title: 'Turn off HDCP on NVIDIA cards',
    description:
      'Turns off the copy-protection handshake between an NVIDIA card and the monitor. It can cause black flickers and a short stutter when it re-checks the connection. Needs a restart.',
    impact: 1,
    risk: 'advanced',
    reboot: true,
    warning:
      'Protected video stops playing or drops to low quality: Netflix, Disney+, Prime Video and other streaming apps, and Blu-ray players. Leave this off if you watch any of them on this PC.',
    ...gpuDriverValues('NVIDIA', { RMHdcpKeyglobZero: 1 }, true)
  },
  {
    id: 'power.throttle',
    category: 'power',
    title: 'Turn off processor throttle states',
    description:
      'Sets “Allow throttle states” to off on your current plan, so Windows never uses the old clock-throttling method to slow the processor. Modern processors rarely use it, so on most PCs this only rules it out.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: planSettingExists('SUB_PROCESSOR', 'THROTTLING'),
    script: currentPlanSetting('SUB_PROCESSOR', 'THROTTLING', 0, 2)
  },
  {
    id: 'power.eventproc',
    category: 'power',
    title: 'Turn off the power event processor',
    description:
      'Stops the Windows power manager’s background event processing, which wakes the processor now and then to handle power notifications. Other tuning tools include this; any gain is too small to measure on most PCs. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Power', name: 'EventProcessorEnabled', kind: 'DWord', value: 0, def: 1 }]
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
  },
  ...WINDOWS_TWEAKS
]

export const TWEAK_MAP = new Map(TWEAKS.map((t) => [t.id, t]))
