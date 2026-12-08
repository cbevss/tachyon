// Removes the Store apps Windows installs on its own (news, games with ads, promoted third-party
// apps and so on) and can bring them back. Components Windows, games or the Store depend on are
// never offered, whatever the list says.
import type { BloatApp, BloatResult } from '@shared/types'
import { ps, psq } from './ps'

/** Package names (wildcards allowed) and what people know them as. */
export const BLOAT_APPS: (BloatApp & { match: string[] })[] = [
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
    caution: 'Win+G, its performance widgets and clip capture stop working. Some games open it for Xbox party chat.',
    match: ['Microsoft.XboxGamingOverlay', 'Microsoft.XboxSpeechToTextOverlay']
  }
]

/**
 * Never removed: the Store and its installer, Xbox sign-in and Gaming Services (games need them),
 * runtime frameworks, Windows Security and the shell itself.
 */
export const PROTECTED_PACKAGES = [
  'Microsoft.WindowsStore',
  'Microsoft.StorePurchaseApp',
  'Microsoft.DesktopAppInstaller',
  'Microsoft.XboxIdentityProvider',
  'Microsoft.Xbox.TCUI',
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

/** Package match patterns that would hit a protected package. Used by the tests and checked again before every removal. */
export function protectedHits(patterns: string[]): string[] {
  const re = (p: string): RegExp => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i')
  return patterns.filter((p) => PROTECTED_PACKAGES.some((name) => re(p).test(name) || re(`${name}*`).test(p)))
}

const BY_ID = new Map(BLOAT_APPS.map((a) => [a.id, a]))

function find(id: string): (typeof BLOAT_APPS)[number] {
  const a = BY_ID.get(id)
  if (!a) throw new Error(`Unknown app ${id}`)
  if (protectedHits(a.match).length) throw new Error(`${a.title} is protected`)
  return a
}

/** Which listed apps are installed for the signed-in user. */
export async function installedBloat(): Promise<Set<string>> {
  const r = await ps.run<string[] | string | null>(
    String.raw`
    $names = @(Get-AppxPackage -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
    $out = @()
    foreach ($a in ${psq(BLOAT_APPS.map((a) => ({ id: a.id, match: a.match })))}) {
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
    await ps.run(`$Match = ${psq(a.match)}; $Everyone = ${everyone ? '$true' : '$false'}\n${REMOVE_SCRIPT}`, 300_000)
    return { id, ok: true }
  } catch (e) {
    return { id, ok: false, error: (e as Error).message }
  }
}

export async function restoreBloat(id: string): Promise<BloatResult> {
  const a = find(id)
  try {
    const local = await ps.run<boolean>(`$Match = ${psq(a.match)}\n${RESTORE_SCRIPT}`, 300_000)
    return { id, ok: true, via: local ? 'local' : 'store' }
  } catch (e) {
    return { id, ok: false, error: (e as Error).message }
  }
}

export function storeSearchUrl(id: string): string {
  return `ms-windows-store://search/?query=${encodeURIComponent(find(id).title)}`
}
