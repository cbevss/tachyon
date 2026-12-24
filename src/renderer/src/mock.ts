// In-browser stand-in for the main process, so the interface can be designed and reviewed
// without Electron. Never loaded inside the packaged app.
import type { ApiEvent, Bridge, TachyonApi } from '@shared/api'
import type { ActivityEntry, AppSettings, BoostGroup, BoostRun, GameModeSettings, GameModeStatus, GameView, Profile, ScanReport, ScanState, StartupItem, TweakMeta, TweakState, TweakView, UpdateState } from '@shared/types'
import { DEFAULT_GAME_MODE, DEFAULT_SETTINGS, CONNECTION_ONLY, PRESETS } from '@shared/catalog-meta'
import type { BloatView, CheckItem, ConnectionInfo, MatchPing, NetRegion, NetworkState, RegionResult, SystemInfo } from '@shared/types'
import meta from './mock-tweaks.json'
import { advise } from '@shared/advice'
import { TYPICAL_MS } from '@shared/eta'
import type { Report } from '@shared/sharing'
// The real one: it has no ties to Electron, and a copy would only drift.
import { BoostRunner } from '../../main/boost-runs'

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export function createMockBridge(): Bridge {
  const listeners = new Map<ApiEvent, Set<(p: unknown) => void>>()
  const emit = (e: ApiEvent, p: unknown): void => listeners.get(e)?.forEach((cb) => cb(p))

  // Preview the Wi-Fi layout with ?conn=wifi.
  const onWifi = typeof location !== 'undefined' && new URLSearchParams(location.search).get('conn') === 'wifi'
  const connection: ConnectionInfo = onWifi
    ? { type: 'wifi', name: 'Wi-Fi', description: 'Intel(R) Wi-Fi 6E AX211 160MHz', linkSpeed: '864.6 Mbps', ssid: 'Home', signal: 54, channel: 6, radio: '802.11ax', rxMbps: 864.6, txMbps: 720 }
    : { type: 'ethernet', name: 'Ethernet', description: 'Intel(R) Ethernet Controller (3) I225-V', linkSpeed: '2.5 Gbps' }
  const otherConn = onWifi ? CONNECTION_ONLY.ethernet : CONNECTION_ONLY.wifi
  // Preview how advice changes on a laptop with ?pc=laptop.
  const laptop = typeof location !== 'undefined' && new URLSearchParams(location.search).get('pc') === 'laptop'
  const sys: SystemInfo = laptop
    ? {
        cpu: 'Intel(R) Core(TM) i5-1135G7 @ 2.40GHz', cores: 4, threads: 8, gpus: ['Intel(R) Iris(R) Xe Graphics'], ramGb: 8, os: 'Windows 11 Home 25H2', build: '26200.7171',
        machine: 'LAPTOP', isAdmin: true, isLaptop: true, gpuVendors: ['intel'], vramGb: 1, systemDisk: 'SSD', win11: true, insider: false, managed: false, hasBattery: true,
        oneDriveFolders: true, printers: 1, xboxApp: true, bluetooth: true, virtualMachine: false
      }
    : {
        cpu: 'AMD Ryzen 7 7800X3D 8-Core Processor', cores: 8, threads: 16, gpus: ['AMD Radeon RX 7900 XT'], ramGb: 32, os: 'Windows 11 Pro 25H2', build: '26300.7171',
        machine: 'DESKTOP', isAdmin: true, isLaptop: false, gpuVendors: ['amd'], vramGb: 20, systemDisk: 'SSD', win11: true, insider: true, managed: false, hasBattery: false,
        oneDriveFolders: false, printers: 0, xboxApp: false, bluetooth: true, virtualMachine: false
      }
  const applied = new Set(PRESETS[0].tweaks.slice(0, 22))
  const state = (t: TweakMeta): TweakState =>
    t.id === 'graphics.nvidia' || t.id === 'graphics.nvtelemetry' || otherConn.includes(t.id)
      ? 'unsupported'
      : t.id === 'net.tcp'
        ? 'partial'
        : applied.has(t.id)
          ? 'applied'
          : 'off'
  const views = (): TweakView[] => (meta as TweakMeta[]).map((t) => ({ ...t, state: state(t), hasBackup: applied.has(t.id), advice: advise(t.id, sys) }))

  let settings: AppSettings = { ...DEFAULT_SETTINGS }
  // Boost-Ups take as long as they do on this pretend PC: a bit different every time. ?boost=fail makes one step fail, ?boost=slow drags.
  const boostDemo = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('boost') : null
  let notice = typeof location !== 'undefined' && new URLSearchParams(location.search).has('notice')
  const report: Report = { v: 1, app: '2.4.0', pc: { disk: 'SSD', cores: '5-8', ram: '17-32', gpu: 'amd', laptop: false, win: 11 }, boosts: [], changes: [{ id: 'power.plan', on: true, ok: true }], repairs: [] }
  const boostRuns: Record<string, number[]> = {}
  const runner = new BoostRunner({
    knowledge: () => ({ runs: boostRuns }),
    save: () => undefined,
    emit: (p) => emit('boostProgress', structuredClone(p)),
    finished: (s) => void report.boosts.push({ id: s.id, ms: s.ms, expected: Math.round(s.expected), ok: s.ok })
  })
  const boostTasks = async (ids: string[]): Promise<Parameters<BoostRunner['run']>[2]> => {
    const all = await api.boostTasks()
    return ids.map((id) => ({
      id,
      title: all.find((t) => t.id === id)?.title ?? id,
      run: async () => {
        await wait((TYPICAL_MS[id] ?? 3000) * (boostDemo === 'slow' ? 3 : 0.45) * (0.85 + Math.random() * 0.3))
        const ok = boostDemo !== 'fail' || id !== 'net.flush'
        return { id, ok, message: ok ? undefined : 'Windows refused', freedBytes: ok && /^(ram|clean)/.test(id) ? Math.random() * 900 * 1024 ** 2 : undefined }
      }
    }))
  }
  let gm: GameModeSettings = structuredClone(DEFAULT_GAME_MODE)
  let status: GameModeStatus = { active: false, manual: false, touched: [], pausedServices: [] }
  const activity: ActivityEntry[] = [
    { at: Date.now() - 4 * 60_000, kind: 'boost', text: 'Before every game: 2/2 tasks, freed 1.8 GB', ok: true },
    { at: Date.now() - 38 * 60_000, kind: 'gamemode', text: 'Game Mode ended after Counter-Strike 2 closed', ok: true },
    { at: Date.now() - 95 * 60_000, kind: 'gamemode', text: 'Game Mode started for Counter-Strike 2', ok: true },
    { at: Date.now() - 26 * 3_600_000, kind: 'apply', text: 'Applied 22 changes from Recommended', ok: true },
    { at: Date.now() - 26 * 3_600_000, kind: 'system', text: 'Created a restore point', ok: true }
  ]
  const games: GameView[] = [
    { id: 'cs2', name: 'Counter-Strike 2', launcher: 'steam', installDir: 'D:\\Steam\\steamapps\\common\\Counter-Strike Global Offensive', exe: 'D:\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe', tweaks: { highPriority: true, disableFso: true, highPerfGpu: true, netPriority: true, classicHeap: false, gameModeTrigger: true } },
    { id: 'val', name: 'VALORANT', launcher: 'riot', installDir: 'C:\\Riot Games\\VALORANT', exe: 'C:\\Riot Games\\VALORANT\\live\\ShooterGame\\Binaries\\Win64\\VALORANT-Win64-Shipping.exe', tweaks: { highPriority: false, disableFso: false, highPerfGpu: true, netPriority: false, classicHeap: false, gameModeTrigger: true } },
    { id: 'fn', name: 'Fortnite', launcher: 'epic', installDir: 'C:\\Program Files\\Epic Games\\Fortnite', exe: 'C:\\Program Files\\Epic Games\\Fortnite\\FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe', tweaks: { highPriority: false, disableFso: false, highPerfGpu: false, netPriority: false, classicHeap: false, gameModeTrigger: true } },
    { id: 'ow', name: 'Overwatch', launcher: 'battlenet', installDir: 'C:\\Program Files (x86)\\Overwatch', exe: 'C:\\Program Files (x86)\\Overwatch\\_retail_\\Overwatch.exe', tweaks: { highPriority: false, disableFso: false, highPerfGpu: false, netPriority: false, classicHeap: false, gameModeTrigger: false } },
    { id: 'er', name: 'ELDEN RING', launcher: 'steam', installDir: 'D:\\Steam\\steamapps\\common\\ELDEN RING', tweaks: { highPriority: false, disableFso: false, highPerfGpu: false, netPriority: false, classicHeap: false, gameModeTrigger: true } },
    { id: 'mc', name: 'Minecraft', launcher: 'custom', installDir: 'C:\\XboxGames\\Minecraft Launcher', exe: 'C:\\XboxGames\\Minecraft Launcher\\Content\\Minecraft.exe', tweaks: { highPriority: false, disableFso: false, highPerfGpu: true, netPriority: false, classicHeap: false, gameModeTrigger: true } }
  ]
  let groups: BoostGroup[] = [
    { id: 'quick', title: 'Quick boost', tasks: ['ram.standby', 'net.flush', 'clean.temp'], schedule: 'manual', builtin: true, lastRun: Date.now() - 3 * 3_600_000 },
    { id: 'pregame', title: 'Before every game', tasks: ['ram.standby', 'net.flush'], schedule: 'gameStart', builtin: true, lastRun: Date.now() - 4 * 60_000 },
    { id: 'deep', title: 'Deep clean', tasks: ['clean.temp', 'clean.shader', 'clean.wu', 'clean.do', 'clean.dumps', 'sys.trim'], schedule: 'manual', builtin: true },
    { id: 'network', title: 'Network refresh', tasks: ['net.flush'], schedule: 'manual', builtin: true }
  ]
  const history: BoostRun[] = [
    { groupId: 'pregame', at: Date.now() - 4 * 60_000, results: [{ id: 'ram.standby', ok: true, freedBytes: 1.8 * 1024 ** 3 }, { id: 'net.flush', ok: true, message: 'DNS and ARP caches cleared' }] },
    { groupId: 'quick', at: Date.now() - 3 * 3_600_000, results: [{ id: 'ram.standby', ok: true, freedBytes: 2.4 * 1024 ** 3 }, { id: 'net.flush', ok: true }, { id: 'clean.temp', ok: true, freedBytes: 412 * 1024 ** 2 }] }
  ]
  let startup: StartupItem[] = [
    { id: 'HKCU Run|Discord', kind: 'app', name: 'Discord', command: 'C:\\Users\\you\\AppData\\Local\\Discord\\Update.exe --processStart Discord.exe', location: 'HKCU Run', enabled: true },
    { id: 'HKCU Run|Spotify', kind: 'app', name: 'Spotify', command: 'C:\\Users\\you\\AppData\\Roaming\\Spotify\\Spotify.exe --autostart --minimized', location: 'HKCU Run', enabled: false },
    { id: 'HKCU Run|Steam', kind: 'app', name: 'Steam', command: '"C:\\Program Files (x86)\\Steam\\steam.exe" -silent', location: 'HKCU Run', enabled: true },
    { id: 'HKCU Run|OneDrive', kind: 'app', name: 'OneDrive', command: '"C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe" /background', location: 'HKCU Run', enabled: true },
    { id: 'HKLM Run|SecurityHealth', kind: 'app', name: 'SecurityHealth', command: '%windir%\\system32\\SecurityHealthSystray.exe', location: 'HKLM Run', enabled: true },
    { id: 'HKLM Run (32-bit)|EpicGamesLauncher', kind: 'app', name: 'EpicGamesLauncher', command: '"C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe" -silent', location: 'HKLM Run (32-bit)', enabled: false },
    { id: 'Startup folder|Logitech G HUB.lnk', kind: 'app', name: 'Logitech G HUB', command: 'C:\\Users\\you\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\Logitech G HUB.lnk', location: 'Startup folder', enabled: true }
  ]
  let profiles: Profile[] = [
    { id: 'p1', name: 'Tournament night', createdAt: Date.now() - 5 * 86_400_000, tweaks: PRESETS[1].tweaks, gameMode: { profile: 'performance', custom: gm.custom, pauseList: gm.pauseList, exclusions: gm.exclusions } }
  ]
  const update: UpdateState = { status: 'none', current: '1.0.0' }

  const regions: NetRegion[] = [
    ['us-east', 'US East', 'Virginia', 92],
    ['us-central', 'US Central', 'Ohio', 101],
    ['us-west', 'US West', 'Oregon', 148],
    ['eu-west', 'EU West', 'Ireland', 24],
    ['uk', 'United Kingdom', 'London', 14],
    ['eu-fr', 'EU France', 'Paris', 19],
    ['eu-central', 'EU Central', 'Frankfurt', 21],
    ['eu-north', 'EU North', 'Stockholm', 38],
    ['me', 'Middle East', 'UAE', 112],
    ['sg', 'Southeast Asia', 'Singapore', 171],
    ['jp', 'Japan', 'Tokyo', 228],
    ['au', 'Oceania', 'Sydney', 0]
  ].map(([id, title, area]) => ({ id: id as string, title: title as string, area: area as string, host: `dynamodb.${id}.example` }))
  const regionPing: Record<string, number> = { 'us-east': 92, 'us-central': 101, 'us-west': 148, 'eu-west': 24, uk: 14, 'eu-fr': 19, 'eu-central': 21, 'eu-north': 38, me: 112, sg: 171, jp: 228, au: 0 }
  let netState: NetworkState = { connection }
  let monitor: ReturnType<typeof setInterval> | null = null
  const matches: MatchPing[] = [
    { at: Date.now() - 2 * 3_600_000, game: 'Counter-Strike 2', target: 'dynamodb.uk.example', minutes: 41, sent: 2460, received: 2458, loss: 0.1, min: 13, avg: 15.2, max: 61, jitter: 1.1, spikes: 2 },
    { at: Date.now() - 26 * 3_600_000, game: 'VALORANT', target: 'dynamodb.uk.example', minutes: 37, sent: 2220, received: 2190, loss: 1.4, min: 14, avg: 29.8, max: 210, jitter: 12.5, spikes: 47 }
  ]
  const checks: CheckItem[] = [
    {
      id: 'power:max', area: 'processor', status: 'warn', urgent: true, title: 'The power plan holds the processor at 99%',
      detail: 'At 99% the processor never uses its boost speed at all, which is often a quarter of its performance. People set this to lower temperatures and forget about it.',
      evidence: ['Maximum processor state: 99%'], fix: { kind: 'repair', label: 'Lift the limit', undoable: true }
    },
    {
      id: 'display:\\\\.\\DISPLAY1', area: 'graphics', status: 'warn', title: 'Your display runs at 60 Hz but supports 165 Hz',
      detail: 'Windows often leaves new monitors at 60 Hz. At 165 Hz every frame reaches your eyes up to 11 ms sooner and motion is far smoother.',
      fix: { kind: 'refresh', label: 'Switch to 165 Hz', device: '\\\\.\\DISPLAY1', hz: 165 }
    },
    {
      id: 'latency:driver', area: 'stability', status: 'warn', rare: true, title: 'ndis.sys held up the whole PC for 1.8 ms',
      detail: 'This is Windows networking. While a driver does this, the core it is on can do nothing else: no game, no sound, no mouse. Frame rate counters do not show it, but you feel it as a hitch or hear it as a click.',
      evidence: ['ndis.sys (Network Driver Interface): worst 1800 µs, 0.42% of one core, 3,140 calls a second', 'dxgkrnl.sys (DirectX Graphics Kernel): worst 212 µs, 0.31% of one core, 2,050 calls a second'],
      steps: ["It usually points at the network card's driver: update it, or try a cable instead of Wi-Fi.", 'Scan again to see whether it helped.']
    },
    {
      id: 'driver:MsIo64', area: 'windows', status: 'warn', rare: true, title: 'MsIo64 is running, a driver with a known security hole',
      detail: 'Hardware monitoring, RGB lighting and fan control tools install drivers like this one to reach the hardware. Old versions let any program take over Windows, so malware brings them along on purpose.',
      evidence: ['C:\\Windows\\System32\\drivers\\MsIo64.sys'],
      fix: { kind: 'repair', label: 'Switch it off', undoable: true, restart: true, confirm: { title: 'Switch off MsIo64?', body: 'The program that installed it loses control of its hardware: lighting, fan curves or temperature readings may stop until you update or reinstall that program. You can undo this here.', confirm: 'Switch it off' } }
    },
    {
      id: 'pad:tweaks', area: 'devices', status: 'warn', title: '2 controller settings get in the way',
      detail: 'Windows may turn off USB and Bluetooth devices to save power, which drops or delays controllers. Swift Pair keeps the Bluetooth radio scanning for new devices.',
      fix: { kind: 'tweaks', label: 'Fix controller settings', ids: ['input.usbpower', 'input.swiftpair'] }
    },
    {
      id: 'net:mtu', area: 'network', status: 'info', rare: true, title: 'Your connection carries 1492-byte packets, but Windows sends 1500',
      detail: 'Some internet lines have slightly less room per packet. Full-size packets then have to be split or sent again. Matching the size avoids both.',
      evidence: ['Largest packet that got through in one piece: 1492 bytes', 'Ethernet is set to 1500 bytes'], fix: { kind: 'repair', label: 'Set it to 1492', undoable: true }
    },
    { id: 'hvci', area: 'windows', status: 'info', title: 'Memory Integrity is on', detail: 'Memory Integrity (HVCI) protects the kernel from bad drivers, but can lower game performance.', fix: { kind: 'page', label: 'Review in Optimize', page: 'optimize', focus: 'latency' } },
    { id: 'net:link', area: 'network', title: 'You are on a cable', status: 'ok', detail: 'Ethernet at 2.5 Gbps. Wi-Fi-only changes stay off while you are wired.' },
    { id: 'disk:space', area: 'storage', title: '412 GB free on the system drive', status: 'ok', detail: 'Plenty of room for updates, the page file and shader caches.' },
    { id: 'memory:bad', area: 'memory', title: 'Memory returns what was written to it', status: 'ok', detail: '49 GB of patterns written and read back without one error.' }
  ]
  const scanReport: ScanReport = {
    at: Date.now() - 3_600_000, seconds: 34, checks: 3180, items: checks, live: true, skipped: [{ title: 'Start-up options', why: 'Needs administrator rights' }],
    measures: [
      { id: 'dpc', label: 'Longest driver delay', value: '1.8 ms', normal: 'under 500 µs', status: 'warn' },
      { id: 'stall', label: 'Longest pause on any core', value: '156 µs', normal: 'under 1 ms', status: 'ok' },
      { id: 'membw', label: 'Memory speed', value: '53 GB/s', normal: 'over 40 GB/s here', status: 'ok' },
      { id: 'memns', label: 'Memory delay', value: '90 ns', normal: 'under 110 ns', status: 'ok' },
      { id: 'disk', label: 'Drive answers in', value: '88 µs', normal: 'under 200 µs', status: 'ok' }
    ]
  }
  const scanState: ScanState = { report: null, progress: null, repairs: [] }
  const bloat: BloatView[] = [
    { id: 'news', title: 'Microsoft News', description: 'News feed app that refreshes headlines in the background.', recommended: true, installed: true },
    { id: 'weather', title: 'Weather', description: 'MSN Weather, with its own live tile and background refresh.', recommended: true, installed: true },
    { id: 'solitaire', title: 'Solitaire & Casual Games', description: 'Card games with ads and an optional subscription.', recommended: true, installed: true },
    { id: 'clipchamp', title: 'Clipchamp', description: 'Web-based video editor that pushes a paid plan.', recommended: true, installed: true },
    { id: 'promoted', title: 'Promoted third-party apps', description: 'Games and apps Windows installs as "suggestions": Candy Crush, Disney+, TikTok and similar.', recommended: true, installed: true },
    { id: 'teamspersonal', title: 'Teams (personal) and Chat', description: 'The consumer Teams that Windows 11 pins to the taskbar and starts at sign-in.', recommended: true, installed: true },
    { id: 'phonelink', title: 'Phone Link', description: 'Connects an Android phone or iPhone and runs in the background to do it.', recommended: false, caution: 'Texts, calls and photos from your phone stop showing on the PC.', installed: true },
    { id: 'xboxapp', title: 'Xbox app', description: 'Storefront for PC Game Pass and Microsoft Store games.', recommended: false, caution: 'Needed to install and play PC Game Pass and many Microsoft Store games.', installed: true },
    { id: 'widgets', title: 'Widgets', description: 'The news and weather board behind the taskbar, with the parts that keep it up to date in the background.', recommended: false, caution: 'The Widgets button stops working. "Turn off Widgets" below only hides it and is easier to undo.', installed: true },
    { id: 'edge', title: 'Microsoft Edge', description: 'The browser Windows comes with. The part of it that other apps use to show web pages (WebView2) stays.', recommended: false, caution: 'Windows does not expect Edge to be missing: links in Widgets, Start search and some help pages do nothing without it, and a big Windows update can bring it back. Your Edge profile stays on the PC. Tachyon refuses if Edge is your only browser.', installed: true },
    { id: 'cortana', title: 'Cortana', description: 'The retired voice assistant.', recommended: true, installed: false, removedAt: Date.now() - 2 * 86_400_000 },
    { id: 'maps', title: 'Maps', description: 'Offline maps app.', recommended: true, installed: false }
  ]

  const api: TachyonApi = {
    systemInfo: async () => sys,
    liveStats: async () => ({
      cpu: 6 + Math.random() * 14,
      ramUsed: (13.2 + Math.random()) * 1024 ** 3,
      ramTotal: 32 * 1024 ** 3,
      standby: 7.4 * 1024 ** 3,
      uptime: 3 * 3600 + 1240,
      timerResolutionMs: status.active ? 0.5 : 15.625
    }),
    tweaks: async (refresh) => {
      if (refresh) await wait(900)
      return views()
    },
    apply: async (ids) => {
      await wait(500)
      ids.forEach((i) => applied.add(i))
      emit('tweaks', views())
      return ids.map((id) => ({ id, ok: true, state: 'applied' as const }))
    },
    revert: async (ids) => {
      await wait(400)
      ids.forEach((i) => applied.delete(i))
      emit('tweaks', views())
      return ids.map((id) => ({ id, ok: true, state: 'off' as const }))
    },
    revertAll: async () => {
      const ids = [...applied]
      applied.clear()
      emit('tweaks', views())
      return ids.map((id) => ({ id, ok: true, state: 'off' as const }))
    },
    restorePoint: async () => {
      await wait(1200)
      return { ok: true }
    },
    gameMode: async () => ({ settings: gm, status }),
    setGameMode: async (patch) => (gm = { ...gm, ...patch }),
    startGameMode: async () => {
      status = {
        active: true,
        manual: false,
        game: { name: 'Counter-Strike 2', exe: 'cs2.exe', pid: 18244, since: Date.now() - 12 * 60_000 },
        touched: [
          { exe: 'chrome.exe', pid: 1, action: 'suspend' },
          { exe: 'onedrive.exe', pid: 2, action: 'suspend' },
          { exe: 'msedgewebview2.exe', pid: 3, action: 'suspend' }
        ],
        pausedServices: ['wuauserv', 'BITS', 'WSearch'],
        timerResolutionMs: 0.5
      }
      emit('gamemode', status)
      return status
    },
    stopGameMode: async () => {
      status = { active: false, manual: false, touched: [], pausedServices: [] }
      emit('gamemode', status)
      return status
    },
    runningApps: async () =>
      ['chrome.exe', 'discord.exe', 'spotify.exe', 'steam.exe', 'onedrive.exe', 'code.exe', 'slack.exe', 'obs64.exe', 'notion.exe', 'wallpaper64.exe', 'lghub.exe'].map((exe, i) => ({
        exe,
        pid: 1000 + i,
        windowed: i < 7,
        path: `C:\\Program Files\\${exe.replace('.exe', '')}\\${exe}`
      })),
    pickExe: async () => 'C:\\Program Files\\Example\\example.exe',
    games: async (refresh) => {
      if (refresh) await wait(700)
      return games
    },
    setGameTweak: async (id, key, on) => {
      const g = games.find((x) => x.id === id)
      if (g) g.tweaks[key] = on
      return [...games]
    },
    addGame: async () => games,
    removeGame: async () => games,
    boostTasks: async () => [
      { id: 'ram.standby', title: 'Free standby memory', description: 'Empties the standby list, the cache of old file data that Windows is slow to give back.' },
      { id: 'ram.workingsets', title: 'Trim app memory', description: 'Asks every app to hand back memory it is not using right now.' },
      { id: 'clean.temp', title: 'Clean temporary files', description: 'Deletes leftover files in your temp folder and the Windows temp folder.' },
      { id: 'clean.shader', title: 'Clear shader caches', description: 'Clears DirectX, NVIDIA, AMD and Intel shader caches.' },
      { id: 'clean.wu', title: 'Clean Windows Update downloads', description: 'Deletes update packages Windows already installed.', slow: true },
      { id: 'clean.do', title: 'Clean Delivery Optimization cache', description: 'Deletes cached update pieces Windows keeps to share with other PCs.' },
      { id: 'clean.dumps', title: 'Delete crash dumps and error reports', description: 'Removes memory dumps and queued error reports.' },
      { id: 'clean.recycle', title: 'Empty the Recycle Bin', description: 'Permanently deletes everything in the Recycle Bin on every drive.', destructive: true },
      { id: 'net.flush', title: 'Refresh network caches', description: 'Flushes the DNS cache and the ARP table.' },
      { id: 'net.winsock', title: 'Reset Winsock', description: 'Rebuilds the Windows socket catalog. Needs a restart.', destructive: true },
      { id: 'sys.explorer', title: 'Restart Explorer', description: 'Restarts the taskbar and desktop shell.' },
      { id: 'sys.trim', title: 'TRIM SSDs', description: 'Tells every SSD which blocks are free.', slow: true },
      { id: 'sys.restorepoint', title: 'Create a restore point', description: 'Saves a System Restore point.', slow: true }
    ],
    boostGroups: async () => groups,
    saveBoostGroup: async (g) => {
      const i = groups.findIndex((x) => x.id === g.id)
      groups = i >= 0 ? groups.map((x) => (x.id === g.id ? { ...x, ...g } : x)) : [...groups, { ...g, id: g.id || String(Date.now()) }]
      return groups
    },
    deleteBoostGroup: async (id) => (groups = groups.filter((g) => g.id !== id)),
    boostProgress: async () => structuredClone(runner.list()),
    runBoostGroup: async (id) => {
      const g = groups.find((x) => x.id === id)!
      const run: BoostRun = { groupId: id, at: Date.now(), results: await runner.run(id, g.title, await boostTasks(g.tasks), false) }
      g.lastRun = run.at
      history.unshift(run)
      return run
    },
    runBoostTask: async (id) => {
      const [t] = await boostTasks([id])
      const run: BoostRun = { groupId: `task:${id}`, at: Date.now(), results: await runner.run(`task:${id}`, t.title, [t], false) }
      history.unshift(run)
      return run
    },
    boostHistory: async () => history,
    startupItems: async () => startup,
    setStartupItem: async (id, enabled) => (startup = startup.map((s) => (s.id === id ? { ...s, enabled } : s))),
    settings: async () => settings,
    setSettings: async (patch) => (settings = { ...settings, ...patch }),
    sharing: async () => ({ available: true, notice, next: settings.shareResults && report.boosts.length ? report : null, last: null }),
    sharingNotice: async (what) => {
      if (what === 'answered') notice = false
    },
    profiles: async () => profiles,
    saveProfile: async (name, includeGameMode) => {
      profiles = [{ id: String(Date.now()), name, createdAt: Date.now(), tweaks: [...applied], gameMode: includeGameMode ? { profile: gm.profile, custom: gm.custom, pauseList: gm.pauseList, exclusions: gm.exclusions } : undefined }, ...profiles]
      return profiles
    },
    deleteProfile: async (id) => (profiles = profiles.filter((p) => p.id !== id)),
    shareCode: async () => 'TCHY1.jZJBTsMwEEX3OYWVvRvbaZo0qtgiFlwAsYgcZ1JbjT2W7RTKAbkYbopEJUJw_77_9DS-1-Q_ozSAzJ-yHMXk-3a-TYcy4YeBkFNtm4JXLsoUUvkU_fmm5iWkk',
    readShareCode: async (code) => {
      await wait(200)
      if (!code.trim().startsWith('TCHY1.')) throw new Error('That is not a Tachyon share code. Codes start with TCHY1.')
      return { v: 1, name: 'Low-latency comp setup', tweaks: PRESETS[1].tweaks, gameMode: { profile: 'performance', custom: gm.custom, pauseList: gm.pauseList, exclusions: [...gm.exclusions, 'faceit.exe'] } }
    },
    applyProfile: async (p) => {
      await wait(1200)
      p.tweaks.forEach((t) => applied.add(t))
      emit('tweaks', views())
      return p.tweaks.map((id) => ({ id, ok: true, state: 'applied' as const }))
    },
    netRegions: async () => regions,
    scanRegions: async () => {
      await wait(1600)
      return regions
        .map((r): RegionResult => {
          const base = regionPing[r.id]
          return base
            ? { id: r.id, sent: 5, received: 5, loss: 0, min: base - 1, avg: base + Math.random() * 3, max: base + 6, jitter: 0.5 + Math.random() * (base / 20) }
            : { id: r.id, sent: 5, received: 0, loss: 100 }
        })
        .sort((a, b) => (a.avg ?? Infinity) - (b.avg ?? Infinity))
    },
    startMonitor: async (target) => {
      if (monitor) clearInterval(monitor)
      monitor = setInterval(() => emit('netmon', { target, at: Date.now(), ms: Math.random() < 0.02 ? null : 14 + Math.random() * 4 + (Math.random() < 0.08 ? 30 : 0) }), 1000)
    },
    stopMonitor: async () => {
      if (monitor) clearInterval(monitor)
      monitor = null
    },
    traceRoute: async (target) => {
      await wait(2200)
      return {
        target,
        address: '52.94.28.10',
        reached: false,
        hops: [
          { hop: 1, address: '192.168.1.1', times: [6.8, 9.1, 7.4], private: true },
          { hop: 2, address: '100.72.0.1', times: [9.6, 10.2], private: true },
          { hop: 3, address: '62.30.16.1', times: [10.4, 11.0, 10.9], private: false },
          { hop: 4, times: [], private: false },
          { hop: 5, address: '195.66.224.32', times: [14.2, 14.9, 14.0], private: false },
          { hop: 6, address: '52.95.61.17', times: [14.8, 15.1], private: false }
        ]
      }
    },
    dnsBenchmark: async () => {
      await wait(1500)
      return [
        { id: 'cloudflare', title: 'Cloudflare', servers: ['1.1.1.1', '1.0.0.1'], median: 8.4, failed: 0, total: 20, current: netState.dnsProvider === 'cloudflare' },
        { id: 'google', title: 'Google', servers: ['8.8.8.8', '8.8.4.4'], median: 11.9, failed: 0, total: 20, current: netState.dnsProvider === 'google' },
        { id: 'quad9', title: 'Quad9', servers: ['9.9.9.9', '149.112.112.112'], median: 17.3, failed: 0, total: 20, current: netState.dnsProvider === 'quad9' },
        { id: 'current', title: 'Your current DNS', servers: ['192.168.1.1'], median: 24.6, failed: 1, total: 20, current: !netState.dnsProvider },
        { id: 'adguard', title: 'AdGuard, ad filter', servers: ['94.140.14.14', '94.140.15.15'], median: 26.1, failed: 0, total: 20, blocks: 'ads and trackers. Some games and apps need those to load', current: netState.dnsProvider === 'adguard' },
        { id: 'opendns', title: 'OpenDNS', servers: ['208.67.222.222', '208.67.220.220'], median: 31.2, failed: 0, total: 20, current: netState.dnsProvider === 'opendns' }
      ]
    },
    networkState: async () => netState,
    useDns: async (id) => {
      await wait(600)
      return (netState = { dnsProvider: id, connection })
    },
    restoreDns: async () => {
      await wait(500)
      return (netState = { connection })
    },
    bufferbloatTest: async () => {
      await wait(2500)
      return {
        idle: { sent: 20, received: 20, loss: 0, min: 13, avg: 14.2, max: 17, jitter: 0.8 },
        download: { sent: 33, received: 33, loss: 0, min: 15, avg: 41.6, max: 88, jitter: 9.4, mbps: 512.3 },
        upload: { sent: 33, received: 32, loss: 3, min: 19, avg: 126.4, max: 240, jitter: 31.2, mbps: 38.7 },
        added: 112.2,
        grade: 'C' as const
      }
    },
    matchHistory: async () => matches,
    scanState: async () => structuredClone(scanState),
    scan: async () => {
      const parts = ['Checking the basics', 'Reading every device', 'Reading 30 days of logs', 'Searching for bad tweaks', 'Testing the connection', 'Watching running programs', 'Timing every driver', 'Testing each core', 'Testing memory', 'Timing the drive']
      for (const [done, now] of parts.entries()) {
        scanState.progress = { done, total: parts.length, now, measuring: done > 5 }
        emit('scan', scanState.progress)
        await wait(450)
      }
      scanState.report = { ...scanReport, at: Date.now(), items: checks.map((c) => ({ ...c, fixed: undefined })) }
      scanState.progress = null
      emit('scan', null)
      return structuredClone(scanState)
    },
    fixFinding: async (id) => {
      await wait(900)
      const it = scanState.report?.items.find((x) => x.id === id)
      if (it?.fix?.kind === 'repair') {
        it.fixed = it.fix.restart ? 'restart' : 'now'
        if (it.fix.undoable) scanState.repairs = [{ id: `r:${id}`, title: it.title, at: Date.now(), restart: it.fix.restart }, ...scanState.repairs]
      }
      return structuredClone(scanState)
    },
    markFixed: async (ids, restart) => {
      for (const it of scanState.report?.items ?? []) if (ids.includes(it.id)) it.fixed = restart ? 'restart' : 'now'
      return structuredClone(scanState)
    },
    undoRepair: async (id) => {
      await wait(500)
      scanState.repairs = scanState.repairs.filter((r) => r.id !== id)
      const it = scanState.report?.items.find((x) => `r:${x.id}` === id)
      if (it) delete it.fixed
      return structuredClone(scanState)
    },
    openSettings: async () => {},
    openPanel: async () => {},
    setRefreshRate: async (device, hz) => {
      await wait(500)
      void device
      void hz
    },
    gameConnections: async () => (status.active ? [{ address: '155.133.248.34', port: 27017, exe: 'Counter-Strike 2' }] : []),
    bloatApps: async (refresh) => {
      if (refresh) await wait(800)
      return bloat.map((b) => ({ ...b }))
    },
    removeBloat: async (ids) => {
      await wait(1200)
      for (const b of bloat) if (ids.includes(b.id)) Object.assign(b, { installed: false, removedAt: Date.now() })
      return ids.map((id) => ({ id, ok: true }))
    },
    restoreBloat: async (id) => {
      await wait(900)
      const b = bloat.find((x) => x.id === id)
      if (b) Object.assign(b, { installed: true, removedAt: undefined })
      return { id, ok: true, via: 'local' as const }
    },
    activity: async () => activity,
    updateState: async () => update,
    clearForcedPriority: async () => undefined,
    downloadUpdate: async () => ({ status: 'downloading', current: '1.4.0', progress: 0 }),
    checkForUpdates: async () => {
      await wait(800)
      return update
    },
    installUpdate: async () => {},
    copy: async (t) => navigator.clipboard?.writeText(t).catch(() => {}),
    paste: async () => (await navigator.clipboard?.readText().catch(() => '')) ?? '',
    openExternal: async (u) => void window.open(u, '_blank'),
    windowControl: async () => {},
    restartPc: async () => {}
  }

  setInterval(() => void api.liveStats().then((s) => emit('stats', s)), 1500)

  return {
    api,
    on(event, cb) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(cb)
      return () => listeners.get(event)!.delete(cb)
    }
  }
}
