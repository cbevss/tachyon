// In-browser stand-in for the main process, so the interface can be designed and reviewed
// without Electron. Never loaded inside the packaged app.
import type { ApiEvent, Bridge, TachyonApi } from '@shared/api'
import type {
  ActivityEntry,
  AppSettings,
  BoostGroup,
  BoostRun,
  GameModeSettings,
  GameModeStatus,
  GameView,
  Profile,
  StartupItem,
  TweakMeta,
  TweakState,
  TweakView,
  UpdateState
} from '@shared/types'
import { DEFAULT_GAME_MODE, DEFAULT_SETTINGS, PRESETS } from '@shared/catalog-meta'
import meta from './mock-tweaks.json'

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export function createMockBridge(): Bridge {
  const listeners = new Map<ApiEvent, Set<(p: unknown) => void>>()
  const emit = (e: ApiEvent, p: unknown): void => listeners.get(e)?.forEach((cb) => cb(p))

  const applied = new Set(PRESETS[0].tweaks.slice(0, 22))
  const state = (t: TweakMeta): TweakState =>
    t.id === 'graphics.nvidia' || t.id === 'graphics.nvtelemetry' ? 'unsupported' : t.id === 'net.tcp' ? 'partial' : applied.has(t.id) ? 'applied' : 'off'
  const views = (): TweakView[] => (meta as TweakMeta[]).map((t) => ({ ...t, state: state(t), hasBackup: applied.has(t.id) }))

  let settings: AppSettings = { ...DEFAULT_SETTINGS }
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
    { id: 'cs2', name: 'Counter-Strike 2', launcher: 'steam', installDir: 'D:\\Steam\\steamapps\\common\\Counter-Strike Global Offensive', exe: 'D:\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe', tweaks: { highPriority: true, disableFso: true, highPerfGpu: true, gameModeTrigger: true } },
    { id: 'val', name: 'VALORANT', launcher: 'riot', installDir: 'C:\\Riot Games\\VALORANT', exe: 'C:\\Riot Games\\VALORANT\\live\\ShooterGame\\Binaries\\Win64\\VALORANT-Win64-Shipping.exe', tweaks: { highPriority: false, disableFso: false, highPerfGpu: true, gameModeTrigger: true } },
    { id: 'fn', name: 'Fortnite', launcher: 'epic', installDir: 'C:\\Program Files\\Epic Games\\Fortnite', exe: 'C:\\Program Files\\Epic Games\\Fortnite\\FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe', tweaks: { highPriority: false, disableFso: false, highPerfGpu: false, gameModeTrigger: true } },
    { id: 'ow', name: 'Overwatch', launcher: 'battlenet', installDir: 'C:\\Program Files (x86)\\Overwatch', exe: 'C:\\Program Files (x86)\\Overwatch\\_retail_\\Overwatch.exe', tweaks: { highPriority: false, disableFso: false, highPerfGpu: false, gameModeTrigger: false } },
    { id: 'er', name: 'ELDEN RING', launcher: 'steam', installDir: 'D:\\Steam\\steamapps\\common\\ELDEN RING', tweaks: { highPriority: false, disableFso: false, highPerfGpu: false, gameModeTrigger: true } },
    { id: 'mc', name: 'Minecraft', launcher: 'custom', installDir: 'C:\\XboxGames\\Minecraft Launcher', exe: 'C:\\XboxGames\\Minecraft Launcher\\Content\\Minecraft.exe', tweaks: { highPriority: false, disableFso: false, highPerfGpu: true, gameModeTrigger: true } }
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
    { id: 'HKCU Run|Discord', name: 'Discord', command: 'C:\\Users\\you\\AppData\\Local\\Discord\\Update.exe --processStart Discord.exe', location: 'HKCU Run', enabled: true },
    { id: 'HKCU Run|Spotify', name: 'Spotify', command: 'C:\\Users\\you\\AppData\\Roaming\\Spotify\\Spotify.exe --autostart --minimized', location: 'HKCU Run', enabled: false },
    { id: 'HKCU Run|Steam', name: 'Steam', command: '"C:\\Program Files (x86)\\Steam\\steam.exe" -silent', location: 'HKCU Run', enabled: true },
    { id: 'HKCU Run|OneDrive', name: 'OneDrive', command: '"C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe" /background', location: 'HKCU Run', enabled: true },
    { id: 'HKLM Run|SecurityHealth', name: 'SecurityHealth', command: '%windir%\\system32\\SecurityHealthSystray.exe', location: 'HKLM Run', enabled: true },
    { id: 'HKLM Run (32-bit)|EpicGamesLauncher', name: 'EpicGamesLauncher', command: '"C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe" -silent', location: 'HKLM Run (32-bit)', enabled: false },
    { id: 'Startup folder|Logitech G HUB.lnk', name: 'Logitech G HUB', command: 'C:\\Users\\you\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\Logitech G HUB.lnk', location: 'Startup folder', enabled: true }
  ]
  let profiles: Profile[] = [
    { id: 'p1', name: 'Tournament night', createdAt: Date.now() - 5 * 86_400_000, tweaks: PRESETS[1].tweaks, gameMode: { profile: 'performance', custom: gm.custom, pauseList: gm.pauseList, exclusions: gm.exclusions } }
  ]
  const update: UpdateState = { status: 'none', current: '1.0.0' }

  const api: TachyonApi = {
    systemInfo: async () => ({
      cpu: 'AMD Ryzen 7 7800X3D 8-Core Processor',
      cores: 8,
      threads: 16,
      gpus: ['AMD Radeon RX 7900 XT'],
      ramGb: 32,
      os: 'Windows 11 Pro 25H2',
      build: '26300.7171',
      machine: 'DESKTOP',
      isAdmin: true,
      isLaptop: false,
      gpuVendors: ['amd']
    }),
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
    runBoostGroup: async (id) => {
      await wait(1400)
      const g = groups.find((x) => x.id === id)!
      const run: BoostRun = { groupId: id, at: Date.now(), results: g.tasks.map((t) => ({ id: t, ok: true, freedBytes: t.startsWith('ram') || t.startsWith('clean') ? Math.random() * 900 * 1024 ** 2 : undefined })) }
      g.lastRun = run.at
      history.unshift(run)
      return run
    },
    runBoostTask: async (id) => {
      await wait(900)
      const run: BoostRun = { groupId: `task:${id}`, at: Date.now(), results: [{ id, ok: true, freedBytes: 312 * 1024 ** 2 }] }
      history.unshift(run)
      return run
    },
    boostHistory: async () => history,
    startupItems: async () => startup,
    setStartupItem: async (id, enabled) => (startup = startup.map((s) => (s.id === id ? { ...s, enabled } : s))),
    settings: async () => settings,
    setSettings: async (patch) => (settings = { ...settings, ...patch }),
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
    activity: async () => activity,
    updateState: async () => update,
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
