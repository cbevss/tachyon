// Finds installed games (Steam, Epic, Riot, Battle.net, EA, Ubisoft, GOG, Rockstar, Xbox, Roblox, FiveM) and manages
// per-game Windows settings: CPU priority, fullscreen optimizations and GPU preference.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { createHash } from 'node:crypto'
import type { GameEntry, GameTweakState, Launcher } from '@shared/types'
import { ps, psq } from './ps'

/** Executables that live in game folders but are not the game. */
const HELPER_RE =
  /(unins\d*|uninstall|crash|report|redist|vc_?redist|dxsetup|directx|setup|installer|easyanticheat|eac_|beservice|battleye|cefsharp|helper|updater|update|prereq|dotnet|vcredist|ue4prereq|launcherpatcher|bugsplat|crs-handler|webhelper|overlay|benchmark|server|editor|touchup|activation|cleanup|7za?|repair|unitycrashhandler|placeholderstub)/i

/** Exe names that are always games, even when launched from an unknown folder. */
export const KNOWN_GAME_EXES = new Set(
  [
    'fortniteclient-win64-shipping.exe',
    'valorant-win64-shipping.exe',
    'cs2.exe',
    'csgo.exe',
    'r5apex.exe',
    'r5apex_dx12.exe',
    'league of legends.exe',
    'overwatch.exe',
    'robloxplayerbeta.exe',
    'rocketleague.exe',
    'dota2.exe',
    'rustclient.exe',
    'tslgame.exe',
    'destiny2.exe',
    'cod.exe',
    'cod24-cod.exe',
    'modernwarfare.exe',
    'blackops6.exe',
    'gta5.exe',
    'gta5_enhanced.exe',
    'rdr2.exe',
    'marvel-win64-shipping.exe',
    'eldenring.exe',
    'minecraft.windows.exe',
    'javaw.exe@minecraft',
    'r6-siege.exe',
    'rainbowsix.exe',
    'rainbowsix_vulkan.exe',
    'deltaforceclient-win64-shipping.exe',
    'thefinals.exe',
    'escapefromtarkov.exe',
    'fallguys_client_game.exe',
    'pathofexile.exe',
    'pathofexile_x64.exe',
    'pathofexilesteam.exe',
    'wow.exe',
    'diablo iv.exe',
    'hearthstone.exe',
    'starcraft ii.exe',
    'sc2_x64.exe',
    'helldivers2.exe',
    'cyberpunk2077.exe',
    'witcher3.exe',
    'bf2042.exe',
    'bf6.exe',
    'battlefield6.exe',
    'fc25.exe',
    'fc26.exe',
    'nba2k25.exe',
    'nba2k26.exe',
    'forzahorizon5.exe',
    'acc.exe',
    'iracingsim64dx11.exe',
    'deadlock.exe',
    'project8.exe',
    'osu!.exe',
    'fallout4.exe',
    'starfield.exe',
    'skyrimse.exe',
    'baldur\'s gate 3.exe',
    'bg3.exe',
    'bg3_dx11.exe',
    'palworld-win64-shipping.exe',
    'arc raiders.exe',
    'pioneergame.exe',
    'warframe.x64.exe',
    'lostark.exe',
    'genshinimpact.exe',
    'zenlesszonezero.exe',
    'starrail.exe',
    'wutheringwaves.exe',
    'client-win64-shipping.exe',
    'splitgate-win64-shipping.exe',
    'xdefiant.exe',
    'halo infinite.exe',
    'haloinfinite.exe',
    'mcc-win64-shipping.exe',
    'dbd-win64-shipping.exe',
    'deadbydaylight-win64-shipping.exe',
    'squadgame.exe',
    'hll-win64-shipping.exe',
    'arma3_x64.exe',
    'dayz_x64.exe',
    'stalker2-win64-shipping.exe'
  ].filter((e) => !e.includes('@'))
)

/** Known sub-paths for games whose main exe is not in the install root. */
const EXE_HINTS: Record<string, string[]> = {
  'counter-strike global offensive': ['game\\bin\\win64\\cs2.exe'],
  'dota 2 beta': ['game\\bin\\win64\\dota2.exe'],
  fortnite: ['FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe'],
  valorant: ['ShooterGame\\Binaries\\Win64\\VALORANT-Win64-Shipping.exe', 'live\\ShooterGame\\Binaries\\Win64\\VALORANT-Win64-Shipping.exe'],
  'league of legends': ['Game\\League of Legends.exe'],
  apex: ['r5apex_dx12.exe', 'r5apex.exe'],
  pubg: ['TslGame\\Binaries\\Win64\\TslGame.exe'],
  rocketleague: ['Binaries\\Win64\\RocketLeague.exe'],
  rust: ['RustClient.exe']
}

export function gameId(launcher: string, dir: string): string {
  return createHash('sha1').update(`${launcher}|${dir.toLowerCase()}`).digest('hex').slice(0, 12)
}

/** Picks the most likely game executable inside an install folder. */
export function findGameExe(dir: string, name: string): string | undefined {
  if (!existsSync(dir)) return undefined
  const key = Object.keys(EXE_HINTS).find((k) => name.toLowerCase().includes(k) || basename(dir).toLowerCase().includes(k))
  if (key) {
    for (const rel of EXE_HINTS[key]) {
      const p = join(dir, rel)
      if (existsSync(p)) return p
    }
  }
  const found: { path: string; size: number; depth: number }[] = []
  let budget = 4000
  const walk = (d: string, depth: number): void => {
    if (depth > 4 || budget <= 0) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (--budget <= 0) return
      const p = join(d, e.name)
      if (e.isDirectory()) {
        if (/^(redist|_commonredist|directx|support|prereq|__installer|engine\\extras|docs?|manual|eac|easyanticheat|battleye)$/i.test(e.name)) continue
        walk(p, depth + 1)
      } else if (e.name.toLowerCase().endsWith('.exe') && !HELPER_RE.test(e.name)) {
        try {
          found.push({ path: p, size: statSync(p).size, depth })
        } catch {
          /* ignore */
        }
      }
    }
  }
  walk(dir, 0)
  if (!found.length) return undefined
  const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const n = norm(name)
  const score = (f: (typeof found)[number]): number => {
    const b = norm(basename(f.path, '.exe'))
    let s = Math.log10(f.size + 1) * 10
    if (/-win64-shipping\.exe$/i.test(f.path)) s += 60
    if (b && (n.includes(b) || b.includes(n))) s += 40
    if (/launcher/i.test(f.path)) s -= 25
    if (f.size < 1_000_000) s -= 30
    s -= f.depth * 2
    return s
  }
  return found.sort((a, b) => score(b) - score(a))[0].path
}

/* ---------------- Detection ---------------- */

function parseVdfPaths(text: string): string[] {
  return [...text.matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replace(/\\\\/g, '\\'))
}

function acfField(text: string, field: string): string | undefined {
  return new RegExp(`"${field}"\\s+"([^"]*)"`, 'i').exec(text)?.[1]
}

const NOT_GAMES =
  /redistributable|proton|steam linux runtime|steamvr|dedicated server|sdk|soundtrack|wallpaper engine|steamworks|benchmark|demo$|anti-?cheat|battleye|vanguard|launcher$|redist|runtime|tools?$|toolkit|editor$|driver/i

function steamGames(steamPath: string | undefined): GameEntry[] {
  if (!steamPath) return []
  const libs = new Set<string>([steamPath])
  const vdf = join(steamPath, 'steamapps', 'libraryfolders.vdf')
  if (existsSync(vdf)) parseVdfPaths(readFileSync(vdf, 'utf8')).forEach((p) => libs.add(p))
  const out: GameEntry[] = []
  for (const lib of libs) {
    const apps = join(lib, 'steamapps')
    let files: string[] = []
    try {
      files = readdirSync(apps).filter((f) => /^appmanifest_\d+\.acf$/.test(f))
    } catch {
      continue
    }
    for (const f of files) {
      try {
        const t = readFileSync(join(apps, f), 'utf8')
        const name = acfField(t, 'name')
        const dir = acfField(t, 'installdir')
        if (!name || !dir || NOT_GAMES.test(name)) continue
        const installDir = join(apps, 'common', dir)
        if (!existsSync(installDir)) continue
        out.push({ id: gameId('steam', installDir), name, launcher: 'steam', installDir })
      } catch {
        /* skip unreadable manifest */
      }
    }
  }
  return out
}

function epicGames(): GameEntry[] {
  const dir = join(process.env.ProgramData ?? 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests')
  if (!existsSync(dir)) return []
  const out: GameEntry[] = []
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.item'))) {
    try {
      const j = JSON.parse(readFileSync(join(dir, f), 'utf8'))
      if (j.bIsIncompleteInstall || !j.InstallLocation || !existsSync(j.InstallLocation)) continue
      const cats: string[] = j.AppCategories ?? []
      if (cats.length && !cats.includes('games')) continue
      if (NOT_GAMES.test(j.DisplayName ?? '')) continue
      const exe = j.LaunchExecutable ? join(j.InstallLocation, j.LaunchExecutable) : undefined
      out.push({
        id: gameId('epic', j.InstallLocation),
        name: j.DisplayName ?? basename(j.InstallLocation),
        launcher: 'epic',
        installDir: j.InstallLocation,
        exe: exe && existsSync(exe) && !/launcher/i.test(exe) ? exe : undefined
      })
    } catch {
      /* skip */
    }
  }
  return out
}

interface UninstallEntry {
  name: string
  dir: string
  publisher: string
  icon: string
}

const PUBLISHERS: { re: RegExp; launcher: Launcher; skip: RegExp }[] = [
  { re: /riot games/i, launcher: 'riot', skip: /riot client|vanguard/i },
  { re: /blizzard/i, launcher: 'battlenet', skip: /^battle\.net$/i },
  { re: /electronic arts|^ea$/i, launcher: 'ea', skip: /^ea( app|desktop)?$|origin/i },
  { re: /ubisoft/i, launcher: 'ubisoft', skip: /ubisoft connect|uplay/i },
  { re: /gog\.com/i, launcher: 'gog', skip: /galaxy/i },
  { re: /rockstar/i, launcher: 'rockstar', skip: /launcher|social club/i }
]

async function uninstallEntries(): Promise<{ steamPath?: string; entries: UninstallEntry[] }> {
  const r = await ps.run<{ steam?: string; entries?: UninstallEntry[] }>(String.raw`
    $roots = @('HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall','HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall','HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall')
    $list = @()
    foreach ($root in $roots) {
      foreach ($k in (Get-SubKeyNames $root)) {
        $p = "$root\$k"
        $pub = (Read-Reg $p 'Publisher').value
        if (-not $pub -or $pub -notmatch 'riot|blizzard|electronic arts|^ea$|ubisoft|gog|rockstar') { continue }
        $loc = (Read-Reg $p 'InstallLocation').value
        $name = (Read-Reg $p 'DisplayName').value
        if (-not $loc -or -not $name) { continue }
        $list += @{ name = [string]$name; dir = ([string]$loc).Trim('"').TrimEnd('\'); publisher = [string]$pub; icon = [string](Read-Reg $p 'DisplayIcon').value }
      }
    }
    $steam = (Read-Reg 'HKCU\Software\Valve\Steam' 'SteamPath').value
    if (-not $steam) { $steam = (Read-Reg 'HKLM\SOFTWARE\WOW6432Node\Valve\Steam' 'InstallPath').value }
    return @{ steam = $(if ($steam) { ([string]$steam) -replace '/', '\' } else { $null }); entries = @($list) }`)
  return { steamPath: r?.steam ?? undefined, entries: r?.entries ?? [] }
}

/** Xbox app and PC Game Pass games, from the XboxGames folder on each drive. Games kept only in the locked WindowsApps folder cannot be read. */
function xboxGames(): GameEntry[] {
  const out: GameEntry[] = []
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    const root = `${letter}:\\XboxGames`
    if (!existsSync(root)) continue
    let names: string[] = []
    try {
      names = readdirSync(root)
    } catch {
      continue
    }
    for (const n of names) {
      const content = join(root, n, 'Content')
      if (/^gamesave$/i.test(n) || NOT_GAMES.test(n) || !existsSync(content)) continue
      // A folder with no game file in it is a placeholder for something installed elsewhere.
      const exe = findGameExe(content, n)
      if (exe) out.push({ id: gameId('xbox', content), name: n, launcher: 'xbox', installDir: content, exe })
    }
  }
  return out
}

/** Roblox and FiveM install into the user's own folder and never appear in a launcher's library. */
function userFolderGames(): GameEntry[] {
  const out: GameEntry[] = []
  const local = process.env.LOCALAPPDATA
  const bases = [local && join(local, 'Roblox', 'Versions'), join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Roblox', 'Versions')]
  for (const base of bases) {
    if (!base || !existsSync(base)) continue
    try {
      // Roblox keeps one folder per version; the newest one holding the player is the game.
      const exe = readdirSync(base)
        .map((d) => join(base, d, 'RobloxPlayerBeta.exe'))
        .filter((p) => existsSync(p))
        .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
      if (exe) {
        out.push({ id: gameId('roblox', base), name: 'Roblox', launcher: 'roblox', installDir: base, exe })
        break
      }
    } catch {
      /* unreadable folder */
    }
  }
  const fivem = local && join(local, 'FiveM')
  if (fivem && existsSync(join(fivem, 'FiveM.exe'))) out.push({ id: gameId('fivem', fivem), name: 'FiveM', launcher: 'fivem', installDir: fivem, exe: join(fivem, 'FiveM.exe') })
  return out
}

export async function detectGames(): Promise<GameEntry[]> {
  const { steamPath, entries } = await uninstallEntries()
  const games: GameEntry[] = [...steamGames(steamPath), ...epicGames(), ...xboxGames(), ...userFolderGames()]
  for (const e of entries) {
    const pub = PUBLISHERS.find((p) => p.re.test(e.publisher))
    if (!pub || pub.skip.test(e.name) || NOT_GAMES.test(e.name) || !existsSync(e.dir)) continue
    let exe: string | undefined
    const icon = e.icon?.split(',')[0]?.replace(/"/g, '')
    if (icon && icon.toLowerCase().endsWith('.exe') && existsSync(icon) && !HELPER_RE.test(basename(icon)) && !/launcher/i.test(icon)) exe = icon
    games.push({ id: gameId(pub.launcher, e.dir), name: e.name, launcher: pub.launcher, installDir: e.dir, exe })
  }
  // De-duplicate by folder and resolve executables.
  const seen = new Map<string, GameEntry>()
  for (const g of games) {
    const k = g.installDir.toLowerCase()
    if (seen.has(k)) continue
    if (!g.exe) g.exe = findGameExe(g.installDir, g.name)
    seen.set(k, g)
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function customGame(exe: string): GameEntry {
  return { id: gameId('custom', exe), name: basename(exe, '.exe'), launcher: 'custom', installDir: dirname(exe), exe }
}

/* ---------------- Per-game Windows settings ---------------- */

const IFEO = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options'
const LAYERS = 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers'
const GPU_PREFS = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences'
const FSO_FLAG = 'DISABLEDXMAXIMIZEDWINDOWEDMODE'
const QOS_PREFIX = 'Tachyon '
const QOS_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\QoS'
const MARKER = 'HKLM\\SOFTWARE\\Tachyon'

/**
 * Policy-based QoS: Windows tags every packet the game sends with DSCP 46 (Expedited Forwarding),
 * the class routers and Wi-Fi access points (WMM "voice") send first when the link is busy. On a PC
 * that is not joined to a domain Windows only honours these policies with "Do not use NLA" set,
 * which Tachyon sets with the first policy and removes with the last if it was the one to set it.
 */
export const QOS_ON = String.raw`
  $name = [IO.Path]::GetFileName($Exe)
  $policy = '${QOS_PREFIX}' + $name
  Get-NetQosPolicy -Name $policy -ErrorAction SilentlyContinue | Remove-NetQosPolicy -Confirm:$false -ErrorAction SilentlyContinue
  New-NetQosPolicy -Name $policy -AppPathNameMatchCondition $name -IPProtocolMatchCondition Both -NetworkProfile All -DSCPAction 46 -Confirm:$false -ErrorAction Stop | Out-Null
  if (-not (Test-RegEq '${QOS_KEY}' 'Do not use NLA' '1')) {
    Write-Reg '${MARKER}' 'QosNlaWas' 'String' $(if ((Read-Reg '${QOS_KEY}' 'Do not use NLA').exists) { [string](Read-Reg '${QOS_KEY}' 'Do not use NLA').value } else { '-' })
    Write-Reg '${QOS_KEY}' 'Do not use NLA' 'String' '1'
  }
  return $true`

export const QOS_OFF = String.raw`
  $name = [IO.Path]::GetFileName($Exe)
  Get-NetQosPolicy -Name ('${QOS_PREFIX}' + $name) -ErrorAction SilentlyContinue | Remove-NetQosPolicy -Confirm:$false -ErrorAction Stop
  $left = @(Get-NetQosPolicy -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '${QOS_PREFIX}*' })
  $was = Read-Reg '${MARKER}' 'QosNlaWas'
  if ($left.Count -eq 0 -and $was.exists) {
    if ([string]$was.value -eq '-') { Remove-Reg '${QOS_KEY}' 'Do not use NLA' } else { Write-Reg '${QOS_KEY}' 'Do not use NLA' 'String' ([string]$was.value) }
    Remove-Reg '${MARKER}' 'QosNlaWas'
  }
  return $true`

export async function readGameTweaks(exes: string[]): Promise<Record<string, Omit<GameTweakState, 'gameModeTrigger'>>> {
  if (!exes.length) return {}
  const r = await ps.run<Record<string, { hp: boolean; fso: boolean; gpu: boolean; qos: boolean; heap: boolean }>>(String.raw`
    $qos = @()
    try { $qos = @(Get-NetQosPolicy -ErrorAction Stop | Where-Object { $_.Name -like '${QOS_PREFIX}*' } | ForEach-Object { $n = $_.AppPathNameMatchCondition; if (-not $n) { $n = $_.AppPathName }; ([string]$n).ToLowerInvariant() }) } catch {}
    $out = @{}
    foreach ($exe in ${psq(exes)}) {
      $name = [IO.Path]::GetFileName($exe)
      $hp = (Test-RegEq "${IFEO}\$name\PerfOptions" 'CpuPriorityClass' 6) -or (Test-RegEq "${IFEO}\$name\PerfOptions" 'CpuPriorityClass' 3)
      $l = Read-Reg '${LAYERS}' $exe
      $fso = ($l.exists -and ([string]$l.value) -match '${FSO_FLAG}')
      $g = Read-Reg '${GPU_PREFS}' $exe
      $gpu = ($g.exists -and ([string]$g.value) -match 'GpuPreference=2;')
      $out[$exe] = @{ hp = $hp; fso = $fso; gpu = $gpu; qos = ($qos -contains $name.ToLowerInvariant()); heap = (Test-RegEq "${IFEO}\$name" 'FrontEndHeapDebugOptions' 4) }
    }
    return $out`)
  const out: Record<string, Omit<GameTweakState, 'gameModeTrigger'>> = {}
  for (const exe of exes) {
    const v = r?.[exe]
    out[exe] = { highPriority: !!v?.hp, disableFso: !!v?.fso, highPerfGpu: !!v?.gpu, netPriority: !!v?.qos, classicHeap: !!v?.heap }
  }
  return out
}

export async function setGameTweak(exe: string, key: 'highPriority' | 'disableFso' | 'highPerfGpu' | 'netPriority' | 'classicHeap', on: boolean): Promise<void> {
  const name = basename(exe)
  if (key === 'classicHeap') {
    // Bit 0x04 of FrontEndHeapDebugOptions opts one program out of the segment heap. Windows reads it when the program starts.
    const path = psq(`${IFEO}\\${name}`)
    await ps.run(on ? `Write-Reg ${path} 'FrontEndHeapDebugOptions' 'DWord' 4; return $true` : `Remove-Reg ${path} 'FrontEndHeapDebugOptions'; return $true`)
    return
  }
  if (key === 'netPriority') {
    await ps.run(`$Exe = ${psq(exe)}\n${on ? QOS_ON : QOS_OFF}`)
  } else if (key === 'highPriority') {
    const path = psq(`${IFEO}\\${name}\\PerfOptions`)
    await ps.run(
      on
        ? // 6 is above normal. High (3) lets a game that fills every core starve the rest of Windows.
          `Write-Reg ${path} 'CpuPriorityClass' 'DWord' 6; Remove-Reg ${path} 'IoPriority'; return $true`
        : `Remove-Reg ${path} 'CpuPriorityClass'; Remove-Reg ${path} 'IoPriority'; return $true`
    )
  } else if (key === 'disableFso') {
    await ps.run(String.raw`
      $exe = ${psq(exe)}
      $l = Read-Reg '${LAYERS}' $exe
      $flags = @()
      if ($l.exists) { $flags = @(([string]$l.value) -split '\s+' | Where-Object { $_ -and $_ -ne '~' -and $_ -ne '${FSO_FLAG}' }) }
      if (${on ? '$true' : '$false'}) { $flags += '${FSO_FLAG}' }
      if ($flags.Count -eq 0) { Remove-Reg '${LAYERS}' $exe } else { Write-Reg '${LAYERS}' $exe 'String' ('~ ' + ($flags -join ' ')) }
      return $true`)
  } else {
    await ps.run(
      on
        ? String.raw`Write-Reg '${GPU_PREFS}' ${psq(exe)} 'String' 'GpuPreference=2;'; return $true`
        : String.raw`Remove-Reg '${GPU_PREFS}' ${psq(exe)}; return $true`
    )
  }
}
