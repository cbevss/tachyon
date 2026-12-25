// Removes the Store apps Windows installs on its own (news, games with ads, promoted third-party
// apps and so on) and can bring them back. Components Windows, games or the Store depend on are
// never offered, whatever the list says.
import type { BloatApp, BloatResult } from '@shared/types'
import { ps, psq } from './ps'

/** Package names (wildcards allowed) and what people know them as. `store` is the app's number in the Microsoft Store. */
export const BLOAT_APPS: (BloatApp & { match: string[]; store?: string; own?: 'edge' | 'onedrive' })[] = [
  { id: 'news', title: 'Microsoft News', description: 'News feed app that refreshes headlines in the background.', recommended: true, match: ['Microsoft.BingNews'] },
  { id: 'weather', title: 'Weather', description: 'MSN Weather, with its own live tile and background refresh.', recommended: true, match: ['Microsoft.BingWeather'] },
  { id: 'bingsearch', title: 'Bing Search', description: 'The Bing app newer Windows 11 builds add alongside Start search.', recommended: true, match: ['Microsoft.BingSearch'] },
  { id: 'tips', title: 'Tips', description: 'Windows tips and "get started" prompts.', recommended: true, match: ['Microsoft.Getstarted'] },
  { id: 'gethelp', title: 'Get Help', description: 'Microsoft support chat app. Help is still on the web.', recommended: true, match: ['Microsoft.GetHelp'] },
  { id: 'feedback', title: 'Feedback Hub', description: 'Sends feedback and diagnostics to Microsoft.', recommended: true, match: ['Microsoft.WindowsFeedbackHub'] },
  { id: 'solitaire', title: 'Solitaire & Casual Games', description: 'Card games with ads and an optional subscription.', recommended: true, match: ['Microsoft.MicrosoftSolitaireCollection'] },
  { id: 'officehub', title: 'Microsoft 365 (Office) hub', description: 'A launcher that promotes the Microsoft 365 subscription. Installed Office apps are not affected.', recommended: true, match: ['Microsoft.MicrosoftOfficeHub'] },
  { id: 'clipchamp', title: 'Clipchamp', description: 'Web-based video editor that pushes a paid plan.', recommended: true, match: ['Clipchamp.Clipchamp'] },
  { id: 'todo', title: 'Microsoft To Do', description: 'Task list app tied to a Microsoft account.', recommended: true, match: ['Microsoft.Todos'] },
  { id: 'powerautomate', title: 'Power Automate', description: 'Desktop automation tool aimed at businesses.', recommended: true, match: ['Microsoft.PowerAutomateDesktop'] },
  { id: 'people', title: 'People', description: 'Contacts app that Mail and Calendar used.', recommended: true, match: ['Microsoft.People'] },
  { id: 'maps', title: 'Maps', description: 'Offline maps app. Maps keep working in the browser.', recommended: true, match: ['Microsoft.WindowsMaps'] },
  { id: 'films', title: 'Films & TV', description: 'Microsoft Store video player and shop.', recommended: true, match: ['Microsoft.ZuneVideo'] },
  { id: 'mail', title: 'Mail and Calendar', description: 'Retired by Microsoft in favor of the new Outlook.', recommended: true, match: ['microsoft.windowscommunicationsapps'] },
  { id: 'cortana', title: 'Cortana', description: 'The retired voice assistant, still present on some installs.', recommended: true, match: ['Microsoft.549981C3F5F10'] },
  { id: 'teamspersonal', title: 'Teams (personal) and Chat', description: 'The consumer Teams that Windows 11 pins to the taskbar and starts at sign-in.', recommended: true, match: ['MicrosoftTeams'] },
  { id: 'family', title: 'Microsoft Family', description: 'Parental controls companion app.', recommended: true, match: ['MicrosoftCorporationII.MicrosoftFamily'] },
  { id: 'devhome', title: 'Dev Home', description: 'Developer dashboard that Microsoft has retired.', recommended: true, match: ['Microsoft.Windows.DevHome'] },
  { id: 'mixedreality', title: 'Mixed Reality Portal', description: 'Setup app for Windows Mixed Reality headsets, which Windows no longer supports.', recommended: true, match: ['Microsoft.MixedReality.Portal'] },
  { id: '3d', title: '3D Viewer and Paint 3D', description: 'Retired 3D apps from Windows 10.', recommended: true, match: ['Microsoft.Microsoft3DViewer', 'Microsoft.MSPaint', 'Microsoft.Print3D', 'Microsoft.3DBuilder'] },
  { id: 'skype', title: 'Skype', description: 'The Store version of Skype, which Microsoft has shut down.', recommended: true, match: ['Microsoft.SkypeApp'] },
  { id: 'legacy10', title: 'Windows 10 leftovers', description: 'Mobile Plans, Messaging, Wallet and Office OneNote 2016 links that Windows 10 shipped with.', recommended: true, match: ['Microsoft.OneConnect', 'Microsoft.Messaging', 'Microsoft.Wallet', 'Microsoft.Office.OneNote'] },
  {
    id: 'promoted',
    title: 'Promoted third-party apps',
    description: 'Games and apps Windows installs as "suggestions": Candy Crush, Disney+, TikTok, Facebook, Instagram, Prime Video, LinkedIn and similar.',
    recommended: true,
    match: [
      'king.com.*',
      'Disney.37853FC22B2CE',
      'BytedancePte.Ltd.TikTok',
      'Facebook.Facebook',
      'Facebook.InstagramBeta',
      'Facebook.317180B0BB486',
      'AmazonVideo.PrimeVideo',
      '7EE7776C.LinkedInforWindows',
      'Flipboard.Flipboard',
      'ShazamEntertainmentLtd.Shazam',
      'PandoraMediaInc.29680B314EFC2',
      'AdobeSystemsIncorporated.AdobePhotoshopExpress',
      'D5EA27B7.Duolingo-LearnLanguagesforFree',
      '*.BubbleWitch3Saga',
      '*.MarchofEmpires',
      'Playtika.CaesarsSlotsFreeCasino',
      'A278AB0D.DisneyMagicKingdoms',
      'A278AB0D.DragonManiaLegends'
    ]
  },
  { id: 'copilot', title: 'Copilot app', description: 'The Copilot chat app. The Copilot policy in Privacy turns off the built-in sidebar.', recommended: true, match: ['Microsoft.Copilot', 'Microsoft.Windows.Ai.Copilot.Provider'] },
  { id: 'outlooknew', title: 'Outlook (new)', description: 'The new Outlook app Windows installs for mail.', recommended: false, caution: 'Remove it only if you read mail in a browser or in classic Outlook.', match: ['Microsoft.OutlookForWindows'] },
  { id: 'phonelink', title: 'Phone Link', description: 'Connects an Android phone or iPhone and runs in the background to do it.', recommended: false, caution: 'Texts, calls and photos from your phone stop showing on the PC.', match: ['Microsoft.YourPhone', 'MicrosoftWindows.CrossDevice'] },
  { id: 'teamswork', title: 'Teams (work or school)', description: 'The new Microsoft Teams client.', recommended: false, caution: 'Remove it only if you do not use Teams for work or school.', match: ['MSTeams'] },
  { id: 'quickassist', title: 'Quick Assist', description: 'Lets someone take control of your PC to help you.', recommended: false, match: ['MicrosoftCorporationII.QuickAssist'] },
  { id: 'recorder', title: 'Sound Recorder', description: 'Simple voice recorder.', recommended: false, match: ['Microsoft.WindowsSoundRecorder'] },
  { id: 'clock', title: 'Clock', description: 'Alarms, timers and focus sessions.', recommended: false, match: ['Microsoft.WindowsAlarms'] },
  { id: 'stickynotes', title: 'Sticky Notes', description: 'Desktop notes synced with a Microsoft account.', recommended: false, match: ['Microsoft.MicrosoftStickyNotes'] },
  { id: 'mediaplayer', title: 'Media Player', description: 'The default music and video player.', recommended: false, caution: 'Music and video files will need another player.', match: ['Microsoft.ZuneMusic'] },
  { id: 'camera', title: 'Camera', description: 'Webcam app. Other apps can still use the camera.', recommended: false, match: ['Microsoft.WindowsCamera'] },
  {
    id: 'widgets',
    title: 'Widgets',
    description: 'The news and weather board behind the taskbar, with the parts that keep it up to date in the background.',
    recommended: false,
    caution: 'The Widgets button stops working. "Turn off Widgets" below only hides it and is easier to undo.',
    match: ['MicrosoftWindows.Client.WebExperience', 'Microsoft.WidgetsPlatformRuntime', 'Microsoft.StartExperiencesApp'],
    store: '9MSSGKG348SP'
  },
  { id: 'paint', title: 'Paint', description: 'The drawing app that comes with Windows.', recommended: false, caution: 'Remove it only if you edit pictures in another program.', match: ['Microsoft.Paint'], store: '9PCFS5B6T72H' },
  { id: 'notepad', title: 'Notepad', description: 'The text editor that opens config and log files.', recommended: false, caution: 'Text and config files will need another editor. Windows falls back to its old, simpler Notepad.', match: ['Microsoft.WindowsNotepad'], store: '9MSMLRH6LZF3' },
  { id: 'snipping', title: 'Snipping Tool', description: 'Takes screenshots and records the screen.', recommended: false, caution: 'Win+Shift+S and the Print Screen key no longer take a screenshot.', match: ['Microsoft.ScreenSketch'], store: '9MZ95KL8MR0L' },
  { id: 'calculator', title: 'Calculator', description: 'The calculator that comes with Windows.', recommended: false, match: ['Microsoft.WindowsCalculator'], store: '9WZDNCRFHVN5' },
  { id: 'photos', title: 'Photos', description: 'Opens pictures and short videos, and syncs them with OneDrive.', recommended: false, caution: 'Pictures will need another app to open in.', match: ['Microsoft.Windows.Photos'], store: '9WZDNCRFJBH4' },
  {
    id: 'onedrive',
    title: 'OneDrive',
    description: 'Microsoft’s cloud storage, which starts with Windows and syncs in the background. "Turn off OneDrive" below stops it without removing it.',
    recommended: false,
    caution: 'Syncing stops for good. Files on this PC stay where they are, but files that only exist in the cloud can then only be opened on onedrive.com. Tachyon refuses if your Desktop, Documents or Pictures are stored in OneDrive.',
    match: [],
    own: 'onedrive'
  },
  {
    id: 'edge',
    title: 'Microsoft Edge',
    description: 'The browser Windows comes with. The part of it that other apps use to show web pages (WebView2) stays.',
    recommended: false,
    caution: 'Windows does not expect Edge to be missing: links in Widgets, Start search and some help pages do nothing without it, and a big Windows update can bring it back. Your Edge profile stays on the PC. Tachyon refuses if Edge is your only browser.',
    match: [],
    store: 'XPFFTQ037JWMHS',
    own: 'edge'
  },
  {
    id: 'xboxsignin',
    title: 'Xbox sign-in',
    description: 'Signs you in to Xbox inside games. Only worth removing on a PC that never plays anything from Microsoft.',
    recommended: false,
    caution: 'Minecraft, Forza, Halo, Sea of Thieves, everything from Game Pass and any other game with an Xbox account can no longer sign in, on Steam too.',
    match: ['Microsoft.XboxIdentityProvider', 'Microsoft.Xbox.TCUI'],
    store: '9WZDNCRD1HKW'
  },
  {
    id: 'xboxapp',
    title: 'Xbox app',
    description: 'Storefront for PC Game Pass and Microsoft Store games.',
    recommended: false,
    caution: 'Needed to install and play PC Game Pass and many Microsoft Store games.',
    match: ['Microsoft.GamingApp']
  },
  {
    id: 'gamebar',
    title: 'Xbox Game Bar',
    description: 'The Win+G overlay. Graphics turns off its recording; this removes it.',
    recommended: false,
    caution: 'Win+G, its performance widgets and clip capture stop working. Some games open it for Xbox party chat. If Windows then keeps asking for an app to open an ms-gamebar link, Optimize has a change that stops it.',
    match: ['Microsoft.XboxGamingOverlay', 'Microsoft.XboxSpeechToTextOverlay']
  }
]

/**
 * Never removed: the Store and its installer, Gaming Services (Game Pass games need them),
 * runtime frameworks, Windows Security and the shell itself.
 */
export const PROTECTED_PACKAGES = [
  'Microsoft.WindowsStore',
  'Microsoft.StorePurchaseApp',
  'Microsoft.DesktopAppInstaller',
  'Microsoft.GamingServices',
  'Microsoft.XboxGameCallableUI',
  'Microsoft.VCLibs',
  'Microsoft.UI.Xaml',
  'Microsoft.NET.Native',
  'Microsoft.WindowsAppRuntime',
  'Microsoft.SecHealthUI',
  'Microsoft.Windows.ShellExperienceHost',
  'Microsoft.Windows.StartMenuExperienceHost',
  'MicrosoftWindows.Client',
  'Microsoft.AAD.BrokerPlugin',
  'Microsoft.AccountsControl',
  'Microsoft.Windows.CloudExperienceHost',
  'Microsoft.WindowsTerminal',
  'Microsoft.MicrosoftEdge',
  'Microsoft.WebExperience'
]

/** Parts of Windows' own "Client" family that are ordinary apps. The rest of that family is the desktop itself. */
const REMOVABLE = ['MicrosoftWindows.Client.WebExperience']

/** Package match patterns that would hit a protected package. Used by the tests and checked again before every removal. */
export function protectedHits(patterns: string[]): string[] {
  const re = (p: string): RegExp => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i')
  return patterns.filter((p) => !REMOVABLE.includes(p) && PROTECTED_PACKAGES.some((name) => re(p).test(name) || re(`${name}*`).test(p)))
}

const BY_ID = new Map(BLOAT_APPS.map((a) => [a.id, a]))

function find(id: string): (typeof BLOAT_APPS)[number] {
  const a = BY_ID.get(id)
  if (!a) throw new Error(`Unknown app ${id}`)
  if (protectedHits(a.match).length) throw new Error(`${a.title} is protected`)
  return a
}

/** Edge and OneDrive are ordinary programs, not Store apps: each has its own way in and out. */
const EDGE_DIR = String.raw`$edge = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft\Edge\Application'`
const ONEDRIVE_EXES = String.raw`@("$env:LOCALAPPDATA\Microsoft\OneDrive\OneDrive.exe", "$([Environment]::GetFolderPath('ProgramFiles'))\Microsoft OneDrive\OneDrive.exe", "$([Environment]::GetFolderPath('ProgramFilesX86'))\Microsoft OneDrive\OneDrive.exe")`

export const OWN_INSTALLED = String.raw`
  $own = @()
  ${EDGE_DIR}
  if (Test-Path -LiteralPath "$edge\msedge.exe") { $own += 'edge' }
  if (@(${ONEDRIVE_EXES} | Where-Object { Test-Path -LiteralPath $_ }).Count -gt 0) { $own += 'onedrive' }`

export const REMOVE_EDGE = String.raw`
  $others = @(@(Get-SubKeyNames 'HKLM\SOFTWARE\Clients\StartMenuInternet') + @(Get-SubKeyNames 'HKCU\SOFTWARE\Clients\StartMenuInternet') | Where-Object { $_ -and $_ -notmatch 'Edge|IEXPLORE' })
  if ($others.Count -eq 0) { throw 'Edge is the only browser on this PC. Install another one first.' }
  ${EDGE_DIR}
  if (-not (Test-Path -LiteralPath "$edge\msedge.exe")) { return $true }
  $setup = Get-ChildItem -Path "$edge\*\Installer\setup.exe" -ErrorAction SilentlyContinue | Sort-Object { try { [version]$_.Directory.Parent.Name } catch { [version]'0.0' } } -Descending | Select-Object -First 1
  if (-not $setup) { throw 'Edge has no uninstaller on this PC.' }
  Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  # The uninstaller only goes ahead when the Edge from the first Windows 10 days is there too. An empty file is enough.
  $old = "$env:SystemRoot\SystemApps\Microsoft.MicrosoftEdge_8wekyb3d8bbwe"
  $madeDir = -not (Test-Path -LiteralPath $old)
  $madeFile = -not (Test-Path -LiteralPath "$old\MicrosoftEdge.exe")
  if ($madeDir) { New-Item -ItemType Directory -Path $old -Force -ErrorAction Stop | Out-Null }
  if ($madeFile) { New-Item -ItemType File -Path "$old\MicrosoftEdge.exe" -Force -ErrorAction Stop | Out-Null }
  try {
    $p = Start-Process -FilePath $setup.FullName -ArgumentList '--uninstall', '--system-level', '--force-uninstall' -PassThru -WindowStyle Hidden -ErrorAction Stop
    for ($t = 0; $t -lt 240 -and (Test-Path -LiteralPath "$edge\msedge.exe"); $t++) {
      if ($p.HasExited -and $t -gt 20) { break }
      Start-Sleep -Seconds 1
    }
  } finally {
    if ($madeFile) { Remove-Item -LiteralPath "$old\MicrosoftEdge.exe" -Force -ErrorAction SilentlyContinue }
    if ($madeDir) { Remove-Item -LiteralPath $old -Force -ErrorAction SilentlyContinue }
  }
  if (Test-Path -LiteralPath "$edge\msedge.exe") { throw 'Windows kept Edge. Its uninstaller refused on this version of Windows.' }
  return $true`

export const REMOVE_ONEDRIVE = String.raw`
  foreach ($n in @('Desktop', 'Personal', 'My Pictures')) {
    if ([string](Read-Reg 'HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders' $n).value -match '\\OneDrive') {
      throw 'Your Desktop, Documents or Pictures folder is stored in OneDrive. First stop that in OneDrive under Settings, Sync and backup, Manage backup.'
    }
  }
  # Only installers from folders ordinary programs cannot write to are started with administrator rights.
  $jobs = @()
  $machine = Get-ChildItem -Path "$([Environment]::GetFolderPath('ProgramFiles'))\Microsoft OneDrive\*\OneDriveSetup.exe" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($machine) { $jobs += ,@($machine.FullName, @('/uninstall', '/allusers')) }
  $system = @("$env:SystemRoot\System32\OneDriveSetup.exe", "$env:SystemRoot\SysWOW64\OneDriveSetup.exe") | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if ($system -and (Test-Path -LiteralPath "$env:LOCALAPPDATA\Microsoft\OneDrive\OneDrive.exe")) { $jobs += ,@($system, @('/uninstall')) }
  if ($jobs.Count -eq 0) { throw 'Windows has no OneDrive uninstaller on this PC. Remove OneDrive in Settings under Apps, Installed apps.' }
  Get-Process OneDrive, FileCoAuth -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  foreach ($j in $jobs) { Start-Process -FilePath $j[0] -ArgumentList $j[1] -Wait -WindowStyle Hidden -ErrorAction Stop }
  $exes = ${ONEDRIVE_EXES}
  for ($t = 0; $t -lt 60 -and @($exes | Where-Object { Test-Path -LiteralPath $_ }).Count -gt 0; $t++) { Start-Sleep -Seconds 1 }
  if (@($exes | Where-Object { Test-Path -LiteralPath $_ }).Count -gt 0) { throw 'Windows kept OneDrive. Remove it in Settings under Apps, Installed apps.' }
  return $true`

export const RESTORE_ONEDRIVE = String.raw`
  $system = @("$env:SystemRoot\System32\OneDriveSetup.exe", "$env:SystemRoot\SysWOW64\OneDriveSetup.exe") | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if (-not $system) { return $false }
  Start-Process -FilePath $system -ArgumentList '/silent' -WindowStyle Hidden -ErrorAction Stop
  $exes = ${ONEDRIVE_EXES}
  for ($t = 0; $t -lt 120; $t++) {
    if (@($exes | Where-Object { Test-Path -LiteralPath $_ }).Count -gt 0) { return $true }
    Start-Sleep -Seconds 1
  }
  return $false`

/** Which listed apps are installed for the signed-in user. */
export async function installedBloat(): Promise<Set<string>> {
  const r = await ps.run<string[] | string | null>(
    String.raw`
    $names = @(Get-AppxPackage -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
    ${OWN_INSTALLED}
    $out = @($own)
    foreach ($a in ${psq(BLOAT_APPS.filter((a) => a.match.length).map((a) => ({ id: a.id, match: a.match })))}) {
      foreach ($m in @($a.match)) {
        if (@($names | Where-Object { $_ -like $m }).Count -gt 0) { $out += $a.id; break }
      }
    }
    return ,$out`,
    120_000
  )
  return new Set(Array.isArray(r) ? r : r ? [r] : [])
}

export const REMOVE_SCRIPT = String.raw`
  $errs = @()
  foreach ($m in @($Match)) {
    foreach ($p in @(Get-AppxPackage -Name $m -ErrorAction SilentlyContinue)) {
      if ($p.NonRemovable) { continue }
      try { Remove-AppxPackage -Package $p.PackageFullName -ErrorAction Stop } catch { $errs += $_.Exception.Message }
    }
    if ($Everyone) {
      foreach ($pp in @(Get-AppxProvisionedPackage -Online -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like $m })) {
        try { Remove-AppxProvisionedPackage -Online -PackageName $pp.PackageName -ErrorAction Stop | Out-Null } catch { $errs += $_.Exception.Message }
      }
    }
  }
  $left = @($Match | ForEach-Object { Get-AppxPackage -Name $_ -ErrorAction SilentlyContinue } | Where-Object { -not $_.NonRemovable })
  if ($left.Count -gt 0) { throw ("Windows kept " + (($left | ForEach-Object { $_.Name }) -join ', ') + ". " + ($errs | Select-Object -First 1)) }
  return $true`

/**
 * Registers the app again from files Windows still has (another account's copy or the copy kept
 * for new accounts). Returns $false when the files are gone and it has to come from the Store.
 */
export const RESTORE_SCRIPT = String.raw`
  $done = $false
  foreach ($m in @($Match)) {
    $manifests = @()
    foreach ($p in @(Get-AppxPackage -AllUsers -Name $m -ErrorAction SilentlyContinue)) {
      if ($p.InstallLocation) { $manifests += (Join-Path $p.InstallLocation 'AppxManifest.xml') }
    }
    foreach ($pp in @(Get-AppxProvisionedPackage -Online -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like $m })) {
      $loc = [Environment]::ExpandEnvironmentVariables([string]$pp.InstallLocation)
      if ($loc -and $loc -notlike '*.xml') { $loc = Join-Path $loc 'AppxManifest.xml' }
      if ($loc) { $manifests += $loc }
    }
    foreach ($man in @($manifests | Select-Object -Unique)) {
      if (-not (Test-Path -LiteralPath $man)) { continue }
      try { Add-AppxPackage -Register $man -DisableDevelopmentMode -ErrorAction Stop; $done = $true; break } catch {}
    }
  }
  return $done`

export async function removeBloat(id: string, everyone: boolean): Promise<BloatResult> {
  const a = find(id)
  try {
    if (a.own) await ps.run(a.own === 'edge' ? REMOVE_EDGE : REMOVE_ONEDRIVE, 300_000)
    else await ps.run(`$Match = ${psq(a.match)}; $Everyone = ${everyone ? '$true' : '$false'}\n${REMOVE_SCRIPT}`, 300_000)
    return { id, ok: true }
  } catch (e) {
    return { id, ok: false, error: (e as Error).message }
  }
}

export async function restoreBloat(id: string): Promise<BloatResult> {
  const a = find(id)
  try {
    if (a.own === 'edge') return { id, ok: true, via: 'store' }
    if (a.own === 'onedrive') return { id, ok: true, via: (await ps.run<boolean>(RESTORE_ONEDRIVE, 180_000)) ? 'local' : 'web' }
    const local = await ps.run<boolean>(`$Match = ${psq(a.match)}\n${RESTORE_SCRIPT}`, 300_000)
    return { id, ok: true, via: local ? 'local' : 'store' }
  } catch (e) {
    return { id, ok: false, error: (e as Error).message }
  }
}

/** Where to get an app again when Windows no longer has it. */
export function reinstallUrl(id: string): string {
  const a = find(id)
  if (a.own === 'onedrive') return 'https://www.microsoft.com/microsoft-365/onedrive/download'
  return a.store ? `ms-windows-store://pdp/?ProductId=${a.store}` : `ms-windows-store://search/?query=${encodeURIComponent(a.title)}`
}
