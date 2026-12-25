// More Windows settings: its optional features, update modes, and the desktop, privacy and network
// switches that sit outside the gaming catalog. Same rules as catalog.ts, which includes this list.
import type { ScriptOp, TweakDef } from './types'

const POL = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows'
const EDGE_POL = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge'
const BRAVE_POL = 'HKLM\\SOFTWARE\\Policies\\BraveSoftware\\Brave'
const EXPLORER_ADV = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced'
const TCPIP6 = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip6\\Parameters'
const TIME = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\W32Time\\Parameters'
const DEFENDER_CLOUD = 'HKLM\\SOFTWARE\\Microsoft\\Windows Defender\\Spynet'
const START_CSP = 'HKLM\\SOFTWARE\\Microsoft\\PolicyManager\\current\\device'

/** Where Tachyon keeps notes of its own that have to outlive a reinstall. */

/** File system rights, as the numbers Windows stores. */
const WRITE = 278
const CREATE_FILES = 2
const READ_WRITE_DATA = 7

/** Features can be a download of a few hundred megabytes. */
const FEATURE_TIMEOUT = 1_800_000

/** Hides one page of the Settings app. Windows keeps all of them in a single value, so each change only touches its own page. */
export function hiddenPage(page: string): ScriptOp {
  return {
    check: `return (@(Get-HiddenPages) -contains '${page}')`,
    apply: `Set-PageHidden '${page}' $true; return @{ page = '${page}' }`,
    revert: `Set-PageHidden '${page}' $false`
  }
}

/** Switches parts of Windows on. A feature is listed before the parts that belong to it. */
function feature(names: string[]): Pick<TweakDef, 'applicable' | 'script' | 'timeout' | 'inherent'> {
  const list = `@(${names.map((n) => `'${n}'`).join(', ')})`
  return {
    timeout: FEATURE_TIMEOUT,
    // One that was there before Tachyon has something using it. "Undo every change" must not take it away.
    inherent: true,
    applicable: `$l = Get-FeatureList; return (@(${list} | Where-Object { $l.ContainsKey($_) }).Count -gt 0)`,
    script: {
      check: `return (Test-Features ${list} $true)`,
      apply: `return (Switch-Features ${list} $true)`,
      revert: `Undo-Features $State ${list} $true`
    }
  }
}

const NFS_KEY = 'HKLM\\SOFTWARE\\Microsoft\\ClientForNFS\\CurrentVersion\\Default'
const NFS_NAMES = ['ServicesForNFS-ClientOnly', 'ClientForNFS-Infrastructure', 'NFS-Administration']
const NFS_PARTS = `@(${NFS_NAMES.map((n) => `'${n}'`).join(', ')})`
const NFS = feature(NFS_NAMES)

/** Keeps an installer from coming back by leaving it a folder nobody can write to. */
function blockedFolder(dir: string): ScriptOp {
  return {
    check: `return (Test-Denied ${dir} ${WRITE})`,
    apply: String.raw`
      $dir = ${dir}
      $made = -not (Test-Path -LiteralPath $dir)
      if ($made) { New-Item -ItemType Directory -Path $dir -Force -ErrorAction Stop | Out-Null }
      Set-Denied $dir ${WRITE} $true 'ContainerInherit, ObjectInherit'
      return @{ made = $made }`,
    revert: String.raw`
      $dir = ${dir}
      if (-not (Test-Path -LiteralPath $dir)) { return }
      Set-Denied $dir ${WRITE} $false
      if (($null -eq $State -or $State.made) -and -not (Get-ChildItem -LiteralPath $dir -Force | Select-Object -First 1)) { Remove-Item -LiteralPath $dir -Force }`
  }
}

const STORE_DATA = `"$env:LOCALAPPDATA\\Packages\\Microsoft.WindowsStore_8wekyb3d8bbwe\\LocalState"`

/** The links games, controllers and Win+G open for Game Bar, and a Windows program that starts, does nothing and ends. */
const GAMEBAR_LINKS = String.raw`$links = @('ms-gamebar', 'ms-gamebarservices', 'ms-gamingoverlay' | ForEach-Object { "HKCU\Software\Classes\$_" })
      $quiet = "$env:SystemRoot\System32\systray.exe"
      $mine = @($links | Where-Object { Test-RegEq "$_\shell\open\command" '' $quiet }).Count`

export const WINDOWS_TWEAKS: TweakDef[] = [
  /* ---------------- Windows features ---------------- */
  {
    id: 'features.dotnet35',
    category: 'features',
    title: 'Support for older games and tools (.NET 3.5)',
    description: 'Adds .NET Framework 2.0 to 3.5, which many older games, launchers and mod tools ask for when they start. Windows downloads it, which can take a few minutes.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    ...feature(['NetFx3'])
  },
  {
    id: 'features.directplay',
    category: 'features',
    title: 'Support for classic multiplayer games (DirectPlay)',
    description: 'Adds DirectPlay, the networking part of old DirectX versions. Games from the late 1990s and early 2000s need it to start or to play online.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    ...feature(['LegacyComponents', 'DirectPlay'])
  },
  {
    id: 'features.mediaplayer',
    category: 'features',
    title: 'Classic Windows Media Player',
    description: 'Adds the old Windows Media Player and its playback parts. Some older games use them for their intro videos and cutscenes, and show a black screen without them.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    ...feature(['MediaPlayback', 'WindowsMediaPlayer'])
  },
  {
    id: 'features.hyperv',
    category: 'features',
    title: 'Hyper-V virtual machines',
    description: 'Adds Microsoft’s own virtual machine system, to run other operating systems inside a window. Needs Windows Pro and a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'With Hyper-V on, Windows itself runs on top of the virtual machine layer. Games lose a few percent, other virtual machine programs and some emulators run slower, and a few anti-cheat systems refuse to start.',
    ...feature(['Microsoft-Hyper-V-All'])
  },
  {
    id: 'features.wsl',
    category: 'features',
    title: 'Linux inside Windows (WSL)',
    description: 'Adds the Windows Subsystem for Linux, which runs Linux programs and command lines next to your Windows ones. Needs a restart, then a Linux version from the Microsoft Store.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'It switches on the virtual machine layer in Windows, which costs games a few percent and which some emulators and anti-cheat systems do not like.',
    ...feature(['Microsoft-Windows-Subsystem-Linux', 'VirtualMachinePlatform'])
  },
  {
    id: 'features.sandbox',
    category: 'features',
    title: 'Windows Sandbox',
    description: 'Adds a throwaway copy of Windows that opens in a window, for trying a program you do not trust. Everything in it is gone when you close it. Needs Windows Pro and a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'It switches on the virtual machine layer in Windows, which costs games a few percent and which some emulators and anti-cheat systems do not like.',
    ...feature(['Containers-DisposableClientVM'])
  },
  {
    id: 'features.nfs',
    category: 'features',
    title: 'Network drives from Linux and NAS boxes (NFS)',
    description: 'Adds the NFS client, so Windows can open folders shared by a Linux PC or a NAS that uses NFS, with the right to write to them. Needs Windows Pro.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'NFS has no password or encryption of its own: anyone on your home network can read what goes over it. Only use it on a network you trust.',
    ...NFS,
    script: {
      // Without a user of its own to show, Windows asks as "nobody", who may only read. 0 is the owner of the shared folder.
      check: `if (-not (Test-RegEq '${NFS_KEY}' 'AnonymousUid' 0)) { return $false }; ${NFS.script!.check}`,
      // The key belongs to the feature: it has to be there first, and stay until the feature is gone.
      apply: String.raw`
        $st = Switch-Features ${NFS_PARTS} $true
        $st.uid = Read-Reg '${NFS_KEY}' 'AnonymousUid'
        $st.gid = Read-Reg '${NFS_KEY}' 'AnonymousGid'
        try {
          Write-Reg '${NFS_KEY}' 'AnonymousUid' 'DWord' 0
          Write-Reg '${NFS_KEY}' 'AnonymousGid' 'DWord' 0
        } catch { Undo-Features $st ${NFS_PARTS} $true; throw }
        return $st`,
      revert: String.raw`
        Undo-Features $State ${NFS_PARTS} $true
        if ($null -ne $State -and $State.uid) { Restore-Reg '${NFS_KEY}' 'AnonymousUid' $State.uid; Restore-Reg '${NFS_KEY}' 'AnonymousGid' $State.gid }
        else { Remove-Reg '${NFS_KEY}' 'AnonymousUid'; Remove-Reg '${NFS_KEY}' 'AnonymousGid' }`
    }
  },
  {
    id: 'features.regbackup',
    category: 'features',
    title: 'Daily copy of the registry',
    description: 'Windows stopped keeping its own copy of the registry in 2018. This switches it back on and makes a fresh copy every night at half past twelve, or the next time the PC is on, so a damaged registry can be put back from the recovery screen.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Configuration Manager', name: 'EnablePeriodicBackup', kind: 'DWord', value: 1 },
      { path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Configuration Manager', name: 'BackupCount', kind: 'DWord', value: 2 }
    ],
    script: {
      check: String.raw`return (@(Get-TaskList @(,@('\', 'Tachyon registry backup')) | Where-Object { $_.State -ne 'Disabled' }).Count -gt 0)`,
      apply: String.raw`
        $do = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\schtasks.exe" -Argument '/run /i /tn "\Microsoft\Windows\Registry\RegIdleBackup"'
        $when = New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.AddMinutes(30))
        $as = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
        $how = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
        Register-ScheduledTask -TaskName 'Tachyon registry backup' -Description 'Asks Windows to make its nightly copy of the registry.' -Action $do -Trigger $when -Principal $as -Settings $how -Force -ErrorAction Stop | Out-Null
        return @{ made = $true }`,
      revert: String.raw`Unregister-ScheduledTask -TaskName 'Tachyon registry backup' -Confirm:$false -ErrorAction SilentlyContinue`
    }
  },
  {
    id: 'features.f8',
    category: 'features',
    title: 'F8 opens the recovery menu',
    description: 'Brings back the old start menu for repairs: press F8 while the PC starts to reach Safe Mode, without Windows having to start first. Handy when a driver or an overclock keeps it from booting.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Changes the boot configuration. If BitLocker is on, Tachyon refuses until you suspend it, otherwise Windows would ask for your recovery key.',
    applicable: String.raw`return (Test-Admin)`,
    script: {
      check: String.raw`return ([string](Get-BcdValue 'bootmenupolicy') -match '^Legacy')`,
      apply: String.raw`
        if (Test-BitLockerOn) { throw 'BitLocker is protecting the system drive. Suspend BitLocker first, then apply this.' }
        Assert-Native 'bcdedit.exe' @('/set', '{current}', 'bootmenupolicy', 'legacy') | Out-Null
        return @{ made = $true }`,
      revert: String.raw`
        if (Test-BitLockerOn) { throw 'BitLocker is protecting the system drive. Suspend BitLocker first, then revert this.' }
        Assert-Native 'bcdedit.exe' @('/set', '{current}', 'bootmenupolicy', 'standard') | Out-Null`
    }
  },
  {
    id: 'features.ssh',
    category: 'features',
    title: 'Sign in to this PC from another one (SSH server)',
    description: 'Adds the OpenSSH server and starts it with Windows, so you can open a command line on this PC from another device. On its own it only answers on networks marked private.',
    impact: 1,
    risk: 'dangerous',
    reboot: false,
    warning:
      'Anyone who can reach this PC over the network and knows or guesses your Windows password gets a full command line on it, with administrator rights if your account has them. Programs on the internet try passwords on open SSH ports all day long. Only turn this on if you will use it, have a strong password, and never forward port 22 on your router.',
    timeout: FEATURE_TIMEOUT,
    // Someone who set up their own server would lose their way into the PC.
    inherent: true,
    applicable: String.raw`return ([Environment]::OSVersion.Version.Build -ge 17763)`,
    script: {
      check: String.raw`return ((Get-SvcStart 'sshd') -eq 2)`,
      apply: String.raw`
        $was = Get-SvcStart 'sshd'
        if ($null -eq $was) {
          $r = Invoke-Native 'dism.exe' @('/Online', '/Add-Capability', '/CapabilityName:OpenSSH.Server~~~~0.0.1.0', '/NoRestart', '/Quiet')
          if ($r.code -ne 0 -and $r.code -ne 3010) { throw ('Windows could not add the SSH server (0x{0:X8}). It downloads this from Windows Update, so check your internet connection and that Windows Update is not turned off.' -f $r.code) }
          if ($null -eq (Get-SvcStart 'sshd')) { throw 'The SSH server needs a restart before it can be switched on. Restart, then turn this on again.' }
        }
        $rule = Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP', 'sshd' -ErrorAction SilentlyContinue | Select-Object -First 1
        $ruleOff = $false
        if ($rule) {
          $ruleOff = "$($rule.Enabled)" -ne 'True'
          if ($ruleOff) { Enable-NetFirewallRule -Name $rule.Name -ErrorAction Stop }
        } else {
          New-NetFirewallRule -Name 'Tachyon-SSH' -DisplayName 'OpenSSH server' -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22 -Profile Private -ErrorAction Stop | Out-Null
        }
        Set-SvcStart 'sshd' 2 $false
        return @{ was = $was; rule = $(if ($rule) { [string]$rule.Name }); ruleOff = $ruleOff }`,
      revert: String.raw`
        Set-SvcStart 'sshd' $(if ($null -ne $State -and $State.was -eq 4) { 4 } else { 3 }) $true
        Remove-NetFirewallRule -Name 'Tachyon-SSH' -ErrorAction SilentlyContinue
        if ($null -ne $State -and $State.rule -and $State.ruleOff) { Disable-NetFirewallRule -Name ([string]$State.rule) -ErrorAction SilentlyContinue }
        if ($null -ne $State -and $null -eq $State.was) {
          # Tachyon added it, so it goes again. Left behind it is only a stopped service.
          Invoke-Native 'dism.exe' @('/Online', '/Remove-Capability', '/CapabilityName:OpenSSH.Server~~~~0.0.1.0', '/NoRestart', '/Quiet') | Out-Null
        }`
    }
  },

  /* ---------------- Updates ---------------- */
  {
    id: 'updates.ask',
    category: 'updates',
    title: 'Ask before installing updates',
    description: 'Windows still finds and downloads updates, then waits for you to start the installation instead of picking its own moment. It also no longer wakes the PC to install them.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: `${POL}\\WindowsUpdate\\AU`, name: 'AUOptions', kind: 'DWord', value: 3 },
      { path: `${POL}\\WindowsUpdate\\AU`, name: 'AUPowerManagement', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'updates.driverwizard',
    category: 'updates',
    title: 'Never look online for device drivers',
    description: 'Closes the other ways Windows goes to Windows Update for a driver: when it finds a new device, and when you update a driver by hand in Device Manager. It uses the drivers you installed.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'A new device with no driver on this PC stays unrecognised until you download its driver from the maker’s website.',
    reg: [
      { path: `${POL}\\DriverSearching`, name: 'DontPromptForWindowsUpdate', kind: 'DWord', value: 1 },
      { path: `${POL}\\DriverSearching`, name: 'DontSearchWindowsUpdate', kind: 'DWord', value: 1 },
      { path: `${POL}\\DriverSearching`, name: 'DriverUpdateWizardWuSearchEnabled', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'updates.off',
    category: 'updates',
    title: 'Switch Windows Update off completely',
    description: 'Disables the update services and the scheduled tasks behind them, so nothing is searched for, downloaded or installed, not even by hand. "Turn off automatic Windows updates" is the milder choice that keeps the button in Settings working.',
    impact: 2,
    risk: 'dangerous',
    reboot: true,
    warning:
      'This PC gets no security fixes at all while this is on, and known holes in Windows are how most malware gets in. The Microsoft Store and the Xbox app use the same services, so they can no longer download or update games and apps, and Microsoft Defender may stop getting new virus definitions. Windows can also switch parts of this back on by itself. Turn it off again regularly to catch up.',
    services: [
      { name: 'wuauserv', start: 4, def: 3 },
      { name: 'UsoSvc', start: 4, def: 2 },
      { name: 'BITS', start: 4, def: 3 }
    ],
    script: {
      check: String.raw`return ((Get-SvcStart 'wuauserv') -eq 4)`,
      apply: String.raw`
        $off = @()
        foreach ($t in @(Get-UpdateTasks)) {
          if (-not $t.task.Enabled) { continue }
          # Windows guards a few of them. With the services off they have nothing left to start.
          try { $t.task.Enabled = $false; $off += @{ path = $t.path; name = $t.name } } catch {}
        }
        return @{ items = $off }`,
      revert: String.raw`
        $mine = @()
        if ($null -ne $State) { $mine = @(@($State.items) | Where-Object { $_ } | ForEach-Object { "$($_.path)\$($_.name)" }) }
        foreach ($t in @(Get-UpdateTasks)) {
          if ($t.task.Enabled -or ($null -ne $State -and $mine -notcontains "$($t.path)\$($t.name)")) { continue }
          try { $t.task.Enabled = $true } catch {}
        }`
    }
  },

  /* ---------------- Privacy ---------------- */
  {
    id: 'privacy.storesearch',
    category: 'privacy',
    title: 'No Store apps in Start search',
    description: 'Stops Start search from suggesting apps you do not have, by keeping it away from the list the Microsoft Store leaves for it. Apps you installed still show up.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'The Store can no longer save new files at the top of its own data folder. If the Store misbehaves, turn this off again.',
    applicable: `return (Test-Path -LiteralPath ${STORE_DATA})`,
    script: {
      check: String.raw`
        $dir = ${STORE_DATA}
        if (-not (Test-Denied $dir ${CREATE_FILES})) { return $false }
        foreach ($f in @(Get-ChildItem -LiteralPath $dir -File -Force -Filter 'store*.db' -ErrorAction SilentlyContinue)) { if (-not (Test-Denied $f.FullName ${READ_WRITE_DATA})) { return $false } }
        return $true`,
      apply: String.raw`
        $dir = ${STORE_DATA}
        foreach ($f in @(Get-ChildItem -LiteralPath $dir -File -Force -Filter 'store*.db' -ErrorAction SilentlyContinue)) { Set-Denied $f.FullName ${READ_WRITE_DATA} $true }
        Set-Denied $dir ${CREATE_FILES} $true
        return @{ made = $true }`,
      revert: String.raw`
        $dir = ${STORE_DATA}
        Set-Denied $dir ${CREATE_FILES} $false
        foreach ($f in @(Get-ChildItem -LiteralPath $dir -File -Force -Filter 'store*.db' -ErrorAction SilentlyContinue)) { Set-Denied $f.FullName ${READ_WRITE_DATA} $false }`
    }
  },
  {
    id: 'privacy.typingdata',
    category: 'privacy',
    title: 'Stop typing and leftover diagnostic uploads',
    description: 'Turns off "Improve inking and typing", which sends samples of what you type to Microsoft, and sets the second place where Windows keeps its diagnostic data level to the minimum.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: 'HKCU\\Software\\Microsoft\\Input\\TIPC', name: 'Enabled', kind: 'DWord', value: 0 },
      { path: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\DataCollection', name: 'AllowTelemetry', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'privacy.aipage',
    category: 'privacy',
    title: 'Hide the AI components page in Settings',
    description: 'Removes the page in Settings that lists the AI models Windows downloads for itself. It only hides the page; "Turn off AI extras in Windows apps" and "Stop the Windows AI service" do the rest.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`return ([Environment]::OSVersion.Version.Build -ge 26100)`,
    script: hiddenPage('aicomponents')
  },
  {
    id: 'privacy.recallremove',
    category: 'privacy',
    title: 'Remove Recall from Windows',
    description: 'Takes the Recall feature out of Windows instead of only switching it off, so there is nothing left that could take snapshots of your screen. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Snapshots Recall already took are deleted. Putting it back later needs a download from Windows Update.',
    timeout: FEATURE_TIMEOUT,
    // Off to begin with on most PCs, and undoing that would add it.
    inherent: true,
    applicable: `return ($null -ne (Get-RecallState))`,
    script: {
      check: `return ((Get-RecallState) -eq $false)`,
      apply: `$was = Get-RecallState; if ($was) { Set-OneFeature 'Recall' $false $true }; return @{ was = $was }`,
      revert: `if ((Get-RecallState) -eq $false) { Set-OneFeature 'Recall' $true }`
    }
  },
  {
    id: 'privacy.bravedata',
    category: 'apps',
    title: 'Stop Brave sending usage data',
    description: 'Turns off Brave’s usage statistics, its daily "I am in use" signal, crash reports, the web addresses it can collect to improve searches, and the extra data sent with unsafe site warnings.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [
      { path: BRAVE_POL, name: 'BraveP3AEnabled', kind: 'DWord', value: 0 },
      { path: BRAVE_POL, name: 'BraveStatsPingEnabled', kind: 'DWord', value: 0 },
      { path: BRAVE_POL, name: 'MetricsReportingEnabled', kind: 'DWord', value: 0 },
      { path: BRAVE_POL, name: 'UrlKeyedAnonymizedDataCollectionEnabled', kind: 'DWord', value: 0 },
      { path: BRAVE_POL, name: 'SafeBrowsingExtendedReportingEnabled', kind: 'DWord', value: 0 }
    ]
  },
  {
    id: 'privacy.bravetor',
    category: 'apps',
    title: 'Remove Tor windows from Brave',
    description: 'Takes the "New private window with Tor" option out of Brave, along with the Tor program it downloads and runs in the background for it.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    reg: [{ path: BRAVE_POL, name: 'TorDisabled', kind: 'DWord', value: 1 }]
  },
  {
    id: 'privacy.edgeextras',
    category: 'apps',
    title: 'Strip more extras out of Edge',
    description: 'Turns off Edge’s Collections, desktop search bar, feedback button, donation prompts, "make Edge your default" campaigns, ads for its test versions, extra downloads and suggested pages when a site is down. It also asks websites not to track you.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Edge shows "Managed by your organization" in its menu while this is on. Collections you saved are hidden until you turn it off again.',
    reg: [
      { path: EDGE_POL, name: 'UserFeedbackAllowed', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'ConfigureDoNotTrack', kind: 'DWord', value: 1 },
      { path: EDGE_POL, name: 'AlternateErrorPagesEnabled', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'EdgeCollectionsEnabled', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'MicrosoftEdgeInsiderPromotionEnabled', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'WebWidgetAllowed', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'EdgeAssetDeliveryServiceEnabled', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'WalletDonationEnabled', kind: 'DWord', value: 0 },
      { path: EDGE_POL, name: 'DefaultBrowserSettingsCampaignEnabled', kind: 'DWord', value: 0 }
    ]
  },

  /* ---------------- Services, network, graphics ---------------- */
  {
    id: 'services.offline',
    category: 'services',
    title: 'Turn off Offline Files and internet sharing',
    description: 'Disables the services that keep copies of company network folders and that share this PC’s internet connection, and lets the storage service start only when something needs it. On a PC with Hyper-V, Linux or Windows Sandbox, internet sharing stays on, because their network runs on it.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'The mobile hotspot and sharing your connection with a console over a cable stop working while this is on. Turn it off before you add Hyper-V, Linux or Windows Sandbox: their network needs it.',
    services: [
      { name: 'CscService', start: 4, def: 3 },
      // Hyper-V, Linux and Windows Sandbox reach the internet through it, and Windows switches it back on for them.
      { name: 'SharedAccess', start: 4, def: 3, unless: 'hns' },
      { name: 'StorSvc', start: 3, def: 2 }
    ]
  },
  {
    id: 'net.ipv4first',
    category: 'network',
    title: 'Try IPv4 before IPv6',
    description: 'Keeps IPv6 working but makes Windows use IPv4 first when a server offers both. Helps when your provider’s IPv6 route is the slower one, without the side effects of turning IPv6 off. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'If your provider’s IPv6 route is the faster one, this makes connections slower. Compare your ping before and after.',
    // With IPv6 off altogether there is nothing to prefer.
    applicable: `return (([int64](Read-Reg '${TCPIP6}' 'DisabledComponents').value -band 0xFF) -ne 0xFF)`,
    script: {
      // One value, one bit per preference: 0x20 is "IPv4 first".
      check: `return (([int64](Read-Reg '${TCPIP6}' 'DisabledComponents').value -band 0x20) -ne 0)`,
      apply: String.raw`
        $v = [int64](Read-Reg '${TCPIP6}' 'DisabledComponents').value
        Write-Reg '${TCPIP6}' 'DisabledComponents' 'DWord' ($v -bor 0x20)
        return @{ made = $true }`,
      revert: String.raw`
        $v = [int64](Read-Reg '${TCPIP6}' 'DisabledComponents').value
        if (($v -band 0xFF) -eq 0xFF) { return }
        if (($v -band 0x20) -ne 0) { $v -= 0x20 }
        if ($v -eq 0) { Remove-Reg '${TCPIP6}' 'DisabledComponents' } else { Write-Reg '${TCPIP6}' 'DisabledComponents' 'DWord' $v }`
    }
  },
  {
    id: 'net.ntp',
    category: 'network',
    title: 'Set the clock from pool.ntp.org',
    description: 'Takes the time from the large public pool of time servers instead of Microsoft’s single one, which is often busy. A clock that is off breaks sign-ins, matchmaking and website certificates.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    // On a work network the domain hands out the time.
    applicable: `return ([string](Read-Reg '${TIME}' 'Type').value -ne 'NT5DS')`,
    script: {
      check: `return ([string](Read-Reg '${TIME}' 'NtpServer').value -match '(^|\\s)pool\\.ntp\\.org')`,
      apply: String.raw`
        $st = @{ server = (Read-Reg '${TIME}' 'NtpServer'); type = (Read-Reg '${TIME}' 'Type') }
        Write-Reg '${TIME}' 'NtpServer' 'String' 'pool.ntp.org,0x9'
        Write-Reg '${TIME}' 'Type' 'String' 'NTP'
        Start-Service W32Time -ErrorAction SilentlyContinue
        Invoke-Native 'w32tm.exe' @('/config', '/update') | Out-Null
        Invoke-Native 'w32tm.exe' @('/resync', '/nowait') | Out-Null
        return $st`,
      revert: String.raw`
        if ($null -ne $State -and $State.server.exists -and [string]$State.server.value -notmatch 'pool\.ntp\.org') {
          Restore-Reg '${TIME}' 'NtpServer' $State.server
          Restore-Reg '${TIME}' 'Type' $State.type
        } else {
          Write-Reg '${TIME}' 'NtpServer' 'String' 'time.windows.com,0x9'
          Write-Reg '${TIME}' 'Type' 'String' 'NTP'
        }
        Invoke-Native 'w32tm.exe' @('/config', '/update') | Out-Null`
    }
  },
  {
    id: 'graphics.mpofull',
    category: 'graphics',
    title: 'Turn off display overlays completely',
    description: 'The stronger version of "Turn off multiplane overlays", for flicker, black flashes or stutter that stayed with that one on. The graphics driver then never uses an overlay for games or video. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Overlays are the fast path for borderless games and video. Without them those take slightly longer to reach the screen, so only use this against a problem you actually see.',
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', name: 'DisableOverlays', kind: 'DWord', value: 1 }]
  },

  /* ---------------- Desktop ---------------- */
  {
    id: 'visuals.effectsmore',
    category: 'visuals',
    title: 'Even fewer desktop effects',
    description: 'Goes one step past "Visual effects for performance": windows move as an outline, the selection box is a plain line and desktop icons lose their shadow. Takes effect after you sign out.',
    impact: 1,
    risk: 'safe',
    reboot: true,
    reg: [
      { path: 'HKCU\\Control Panel\\Desktop', name: 'DragFullWindows', kind: 'String', value: '0', def: '1' },
      { path: EXPLORER_ADV, name: 'ListviewAlphaSelect', kind: 'DWord', value: 0, def: 1 },
      { path: EXPLORER_ADV, name: 'ListviewShadow', kind: 'DWord', value: 0, def: 1 }
    ]
  },
  {
    id: 'visuals.gamebarlink',
    category: 'visuals',
    title: 'No "Get an app to open this ms-gamebar link" pop-ups',
    description: 'Without Xbox Game Bar, Windows asks you to get an app for "ms-gamebar" or "ms-gamingoverlay" links when you start a game, press Win+G or press the Xbox button on a controller. This makes those links do nothing. It only shows when Game Bar is not installed; turn it off before you install Game Bar again from the Store.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: `${GAMEBAR_LINKS}
      if ($mine -gt 0) { return $true }
      return (@(Get-SubKeyNames 'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages' | Where-Object { $_ -like 'Microsoft.XboxGamingOverlay_*' }).Count -eq 0)`,
    script: {
      // Windows leaves an empty entry of its own behind after the pop-up, so only the program counts.
      check: `${GAMEBAR_LINKS}\nreturn ($mine -eq $links.Count)`,
      apply: `${GAMEBAR_LINKS}
        $wants = @(); foreach ($l in $links) {
          $wants += @{ path = $l; name = 'URL Protocol'; kind = 'String'; value = '' }
          $wants += @{ path = $l; name = 'NoOpenWith'; kind = 'String'; value = '' }
          $wants += @{ path = "$l\\shell\\open\\command"; name = ''; kind = 'String'; value = $quiet }
        }
        return (Set-RegWants $wants)`,
      revert: `if ($null -ne $State) { Restore-RegWants $State }
        ${GAMEBAR_LINKS}
        foreach ($l in $links) { if (Test-RegEq "$l\\shell\\open\\command" '' $quiet) { foreach ($n in 'URL Protocol', 'NoOpenWith') { Remove-Reg $l $n }; Remove-Reg "$l\\shell\\open\\command" ''; Remove-EmptyKeys "$l\\shell\\open\\command" $l } }`
    }
  },
  {
    id: 'visuals.homenav',
    category: 'visuals',
    title: 'Hide Home in File Explorer',
    description: 'Removes the Home entry with its recent and recommended files from the left side of File Explorer. Turn on "Open File Explorer to This PC" as well, so new windows have somewhere to open.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`return ([Environment]::OSVersion.Version.Build -ge 22000)`,
    reg: [{ path: 'HKCU\\Software\\Classes\\CLSID\\{f874310e-b6b7-47dc-bc84-b9e6b38f5903}', name: 'System.IsPinnedToNameSpaceTree', kind: 'DWord', value: 0 }]
  },
  {
    id: 'visuals.notifcenter',
    category: 'visuals',
    title: 'Remove the notification center and calendar',
    description: 'Clicking the clock no longer opens the panel with notifications and the calendar, and Windows stops collecting notifications for it. Takes effect after you sign out.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'You can no longer look back at a notification you missed, and the calendar behind the clock is gone too.',
    reg: [{ path: 'HKCU\\Software\\Policies\\Microsoft\\Windows\\Explorer', name: 'DisableNotificationCenter', kind: 'DWord', value: 1 }]
  },
  {
    id: 'visuals.startrecommend',
    category: 'visuals',
    title: 'Remove "Recommended" from the Start menu',
    description: 'Takes the whole Recommended section out of the Start menu, which leaves more room for your own apps. Takes effect after you sign out.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Windows only allows this on school PCs, so it is told that this is one. The rotating pictures on the lock screen (Windows Spotlight) stop as a side effect.',
    applicable: String.raw`return ([Environment]::OSVersion.Version.Build -ge 22000)`,
    reg: [
      { path: `${START_CSP}\\Start`, name: 'HideRecommendedSection', kind: 'DWord', value: 1 },
      { path: `${START_CSP}\\Education`, name: 'IsEducationEnvironment', kind: 'DWord', value: 1 },
      { path: `${POL}\\Explorer`, name: 'HideRecommendedSection', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'visuals.oldstart',
    category: 'visuals',
    title: 'Previous Start menu layout',
    description: 'Goes back to the Start menu from before the redesign with the app list on the first page. Works on Windows versions 24H2 and 25H2, where Microsoft is still rolling the new one out. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'It overrides one of Windows’ own feature switches. A later update can ignore it, and then the new Start menu comes back.',
    applicable: String.raw`$b = [Environment]::OSVersion.Version.Build; return ($b -ge 26100 -and $b -lt 26300)`,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FeatureManagement\\Overrides\\8\\3036241548', name: 'EnabledState', kind: 'DWord', value: 1 }]
  },
  {
    id: 'visuals.battery',
    category: 'visuals',
    title: 'Battery percentage in the taskbar',
    description: 'Shows the battery level as a number next to the battery icon, so you can see at a glance whether it lasts another match.',
    impact: 1,
    risk: 'safe',
    reboot: false,
    applicable: String.raw`return ([Environment]::OSVersion.Version.Build -ge 26100 -and $null -ne (Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1))`,
    reg: [{ path: EXPLORER_ADV, name: 'IsBatteryPercentageEnabled', kind: 'DWord', value: 1 }]
  },
  {
    id: 'visuals.utcclock',
    category: 'visuals',
    title: 'Right time when you also run Linux',
    description: 'Tells Windows that the clock inside the PC runs on universal time, the way Linux sets it. Without this, a PC with both shows the wrong time in Windows after every switch. Needs a restart.',
    impact: 1,
    risk: 'moderate',
    reboot: true,
    warning: 'Only for PCs that start both Windows and Linux. On a PC with just Windows the clock can be hours off after a restart until it syncs, and sign-ins and matchmaking fail that long.',
    // Already on means a PC with Linux next to Windows, where going back would break the clock.
    inherent: true,
    reg: [{ path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\TimeZoneInformation', name: 'RealTimeIsUniversal', kind: 'DWord', value: 1 }]
  },

  /* ---------------- Debloat ---------------- */
  {
    id: 'debloat.razer',
    category: 'debloat',
    title: 'Block the Razer installer',
    description: 'Plugging in a Razer mouse, keyboard or headset normally makes Windows start the Synapse installer. This leaves it nowhere to put its files, so it never opens. The device works fine without it.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'Installing or updating Razer Synapse yourself fails too while this is on. Synapse that is already installed keeps working; uninstall it in Settings if you do not want it.',
    script: blockedFolder('"$env:SystemRoot\\Installer\\Razer"')
  },
  {
    id: 'debloat.logitech',
    category: 'debloat',
    title: 'Block the Logitech download assistant',
    description: 'Windows Update brings the Logi Download Assistant along with Logitech drivers, and it opens at sign-in to offer more software. This keeps it from being installed again. Your devices keep working.',
    impact: 1,
    risk: 'moderate',
    reboot: false,
    warning: 'It only blocks the assistant. Logitech G HUB and Options are separate programs and can still be installed by hand.',
    script: blockedFolder('"$([Environment]::GetFolderPath(\'ProgramFiles\'))\\LogiDownloadAssistant"')
  },

  /* ---------------- Security trade-offs ---------------- */
  {
    id: 'security.samples',
    category: 'security',
    title: 'Stop Defender uploading files for analysis',
    description: 'Microsoft Defender sends files it does not recognise to Microsoft to check them. This stops that, so none of your files leave the PC, mods and tools you built yourself included.',
    impact: 1,
    risk: 'dangerous',
    reboot: false,
    warning:
      'Brand new malware is usually caught because Defender can send a suspicious file in and get an answer within seconds. Without that, Defender only recognises what it already has a definition for, so a fresh virus hidden in a cheat, crack or mod has a better chance of getting through. Real-time protection itself stays on.',
    applicable: String.raw`return ("$((Get-Service WinDefend -ErrorAction SilentlyContinue).Status)" -eq 'Running' -and $null -ne (Get-Command Set-MpPreference -ErrorAction SilentlyContinue))`,
    script: {
      check: `return (Test-RegEq '${DEFENDER_CLOUD}' 'SubmitSamplesConsent' 2)`,
      apply: String.raw`
        $was = [int](Get-MpPreference -ErrorAction Stop).SubmitSamplesConsent
        Set-MpPreference -SubmitSamplesConsent 2 -ErrorAction Stop
        if ([int](Get-MpPreference).SubmitSamplesConsent -ne 2) { throw 'Windows Security kept its setting. Another program or your organization manages it.' }
        return @{ was = $was }`,
      revert: String.raw`
        $to = 1
        if ($null -ne $State -and $null -ne $State.was -and [int]$State.was -ne 2) { $to = [int]$State.was }
        Set-MpPreference -SubmitSamplesConsent $to -ErrorAction Stop`
    }
  },
  {
    id: 'security.rdpwarn',
    category: 'security',
    title: 'No warning for remote desktop files',
    description: 'Windows shows a warning with everything a remote desktop file wants to share before it connects. This goes back to the short question from before, for people who open their own files every day.',
    impact: 1,
    risk: 'dangerous',
    reboot: false,
    warning:
      'A remote desktop file from an email or a website can connect this PC to an attacker’s computer and hand over your drives, clipboard and sign-in. That trick has been used in large attacks, and this warning is what Microsoft added against it. Only turn it on if every remote desktop file you open is one you made yourself.',
    reg: [
      { path: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Terminal Services\\Client', name: 'RedirectionWarningDialogVersion', kind: 'DWord', value: 1 },
      { path: 'HKCU\\SOFTWARE\\Microsoft\\Terminal Server Client', name: 'RdpLaunchConsentAccepted', kind: 'DWord', value: 1 }
    ]
  },
  {
    id: 'security.autologon',
    category: 'security',
    title: 'Allow signing in automatically',
    description: 'Windows hides the option to start without asking for a password. This brings it back: open "User accounts" under Windows tools in Settings and clear the box that says users must enter a name and password.',
    impact: 1,
    risk: 'dangerous',
    reboot: false,
    warning:
      'Once you set up automatic sign-in, anyone who presses the power button is inside your account, with your saved passwords, chats, game libraries and payment details. Windows also has to keep your password on the PC to do it. Never use it on a laptop or on a PC other people can get to.',
    reg: [{ path: 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\PasswordLess\\Device', name: 'DevicePasswordLessBuildVersion', kind: 'DWord', value: 0, def: 2 }]
  }
]
