import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, net as web, Notification, powerMonitor, shell, Tray } from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { TachyonApi, ApiEvent } from '@shared/api'
import { API_METHODS } from '@shared/api'
import type {
  ActivityEntry,
  AppSettings,
  ApplyResult,
  BoostGroup,
  BoostRun,
  GameEntry,
  GameModeSettings,
  GameView,
  Profile,
  RunningProcess,
  TweakState,
  TweakView
} from '@shared/types'
import { DEFAULT_GAME_MODE, DEFAULT_SETTINGS, NEW_IN_THIS_VERSION } from '@shared/catalog-meta'
import { SHARING_SERVER } from '@shared/sharing'
import { JsonFile } from './store'
import { ps, psq } from './ps'
import * as native from './native'
import { TWEAKS } from './tweaks/catalog'
import { TweakEngine, createRestorePoint, type Backup } from './tweaks/engine'
import { GameMode, restoreSession, setKeepTimer, type Session } from './gamemode'
import { customGame, detectGames, readGameTweaks, setGameTweak } from './games'
import { BOOST_MAP, BOOST_TASKS, BUILTIN_GROUPS, SCHEDULE_MS } from './boosts'
import { BoostRunner } from './boost-runs'
import { EMPTY_SHARING, Sharing, type SharingStore } from './sharing'
import { listStartup, setStartup } from './startup'
import { getSystemInfo, liveStats, setLaunchAtStartup } from './system'
import { decodeShare, encodeShare } from './sharecode'
import * as updater from './updater'
import * as net from './network'
import { openPanel } from './panels'
import { BLOAT_APPS, installedBloat, removeBloat, reinstallUrl, restoreBloat } from './debloat'
import { collectFacts, evaluate, EXTERNAL_PAGES, setRefreshRate } from './checkup'
import { runScan, stopScan } from './scan'
import { shareRead } from './shared-read'
import { runRepair, undoRepair, type StoredRepair } from './scan/fixes'
import { UNDOABLE, type Finding } from './scan/judge'
import { countSpikes, pingStats } from '@shared/netstats'
import { advise } from '@shared/advice'
import type { CheckItem, MatchPing, NetworkState, ScanProgress, ScanReport, ScanState, SystemInfo } from '@shared/types'

const hidden = process.argv.includes('--hidden')
// The uninstaller starts Tachyon this way to put Windows back before the files go.
const cleanupMode = process.argv.includes('--uninstall-cleanup')

// Tachyon needs administrator rights for nearly everything it does. The exe itself runs as the
// invoking user (Chromium's sandboxed helper processes cannot start from a requireAdministrator
// exe), so it asks for elevation here and hands over to the elevated copy.
if (app.isPackaged && !cleanupMode && !process.argv.includes('--no-elevate') && !native.isElevated()) {
  if (native.relaunchElevated(process.execPath, process.argv.slice(1))) {
    app.exit(0)
    process.exit(0)
  }
}

if (!cleanupMode && !app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}
// Dev runs get their own identity: Windows ties an app ID to the first Start
// menu shortcut that carries it, and a dev run's shortcut points at electron.exe,
// which would make the installed app show Electron's name and icon.
app.setAppUserModelId(app.isPackaged ? 'gg.tachyon.app' : 'gg.tachyon.app.dev')

const dataDir = app.getPath('userData')
const store = {
  settings: new JsonFile<AppSettings>(join(dataDir, 'settings.json'), DEFAULT_SETTINGS),
  gameMode: new JsonFile<GameModeSettings>(join(dataDir, 'gamemode.json'), DEFAULT_GAME_MODE),
  backups: new JsonFile<Record<string, Backup>>(join(dataDir, 'backups.json'), {}),
  profiles: new JsonFile<Profile[]>(join(dataDir, 'profiles.json'), []),
  known: new JsonFile<{ version: string; ids: string[]; added: string[] }>(join(dataDir, 'known.json'), { version: '', ids: [], added: [] }),
  boosts: new JsonFile<{ groups: BoostGroup[]; history: BoostRun[]; seenBuiltins: string[] }>(join(dataDir, 'boosts.json'), { groups: BUILTIN_GROUPS, history: [], seenBuiltins: [] }),
  games: new JsonFile<{ detected: GameEntry[]; custom: GameEntry[]; noTrigger: string[] }>(join(dataDir, 'games.json'), {
    detected: [],
    custom: [],
    noTrigger: []
  }),
  activity: new JsonFile<ActivityEntry[]>(join(dataDir, 'activity.json'), []),
  session: new JsonFile<{ session: Session | null }>(join(dataDir, 'session.json'), { session: null }),
  network: new JsonFile<{ dnsBackup?: net.DnsBackup; dnsProvider?: string; matches?: MatchPing[] }>(join(dataDir, 'network.json'), {}),
  debloat: new JsonFile<{ removed: Record<string, number> }>(join(dataDir, 'debloat.json'), { removed: {} }),
  scan: new JsonFile<{ report: ScanReport | null }>(join(dataDir, 'scan.json'), { report: null }),
  repairs: new JsonFile<{ done: StoredRepair[] }>(join(dataDir, 'repairs.json'), { done: [] }),
  timings: new JsonFile<{ runs: Record<string, number[]> }>(join(dataDir, 'timings.json'), { runs: {} }),
  sharing: new JsonFile<SharingStore>(join(dataDir, 'sharing.json'), EMPTY_SHARING)
}

// Built-in routines added by a newer version reach people who already have a saved list.
// Each one is offered once, so a routine the user deleted stays deleted.
store.boosts.update((b) => {
  for (const g of BUILTIN_GROUPS) {
    if (b.seenBuiltins.includes(g.id)) continue
    b.seenBuiltins.push(g.id)
    if (!b.groups.some((x) => x.id === g.id)) b.groups.push(structuredClone(g))
  }
  // Drop steps that no longer exist so a routine never fails on a removed task.
  for (const g of b.groups) g.tasks = g.tasks.filter((t) => BOOST_MAP.has(t))
})

const engine = new TweakEngine(TWEAKS, {
  get: (id) => store.backups.get()[id],
  set: (id, b) => store.backups.update((d) => void (d[id] = b)),
  delete: (id) => store.backups.update((d) => void delete d[id])
})

let win: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
// Which changes arrived with the version running now. Worked out once per version from the list
// the previous version knew; a copy that never kept that list falls back to this release's own.
const newIds = ((): Set<string> => {
  const known = store.known.get()
  if (known.version !== app.getVersion()) {
    const all = TWEAKS.map((t) => t.id)
    const existing = Object.keys(store.backups.get()).length > 0
    const added = known.ids.length ? all.filter((id) => !known.ids.includes(id)) : existing ? NEW_IN_THIS_VERSION.filter((id) => all.includes(id)) : []
    store.known.set({ version: app.getVersion(), ids: all, added })
  }
  return new Set(store.known.get().added)
})()
let statusCache: Record<string, TweakState> = {}
let errors: Record<string, string> = {}
let restorePointDone = false
/** Specs the per-PC advice is worked out from. */
let sysInfo: SystemInfo | null = null

function emit(event: ApiEvent, payload: unknown): void {
  if (win && !win.isDestroyed()) win.webContents.send(`evt:${event}`, payload)
}

function log(kind: ActivityEntry['kind'], text: string, ok = true): void {
  const entry: ActivityEntry = { at: Date.now(), kind, text, ok }
  store.activity.update((a) => {
    a.unshift(entry)
    a.splice(300)
  })
  emit('activity', entry)
}

function notify(title: string, body: string): void {
  if (!Notification.isSupported()) return
  new Notification({ title, body, icon: iconPath(), silent: true }).show()
}

function iconPath(): string {
  const p = join(app.isPackaged ? process.resourcesPath : join(__dirname, '../../resources'), 'icon.png')
  return existsSync(p) ? p : ''
}

/* ---------------- Sharing ---------------- */

const sharing = new Sharing({
  store: store.sharing,
  server: SHARING_SERVER,
  enabled: () => store.settings.get().shareResults,
  version: app.getVersion(),
  system: async () => sysInfo ?? (await getSystemInfo()),
  known: { boosts: new Set(BOOST_TASKS.map((t) => t.id)), changes: new Set(TWEAKS.map((t) => t.id)) },
  fetch: (url, init) => web.fetch(url, { ...init, credentials: 'omit' })
})

let noticeOnPage = false

/* ---------------- Tweaks ---------------- */

const TWEAK_MAP = new Map(TWEAKS.map((t) => [t.id, t]))
/** Changes a revert found still on with nothing of Tachyon's left to undo: Windows has them on by itself. */
const nativeOn = new Set<string>()

function tweakViews(): TweakView[] {
  const backups = store.backups.get()
  return TWEAKS.map(({ id, category, title, description, impact, risk, reboot, warning }) => ({
    id,
    category,
    title,
    description,
    impact,
    risk,
    reboot,
    warning,
    state: statusCache[id] ?? 'unknown',
    error: errors[id],
    hasBackup: !!backups[id],
    advice: advise(id, sysInfo),
    isNew: newIds.has(id) || undefined,
    locked: statusCache[id] === 'applied' && !backups[id] && (nativeOn.has(id) || !!TWEAK_MAP.get(id)?.inherent)
  }))
}

/** Reading every change takes a while. At launch the app, its window and a scan may all want it at the same time. */
const status = shareRead(async (): Promise<TweakView[]> => {
  // Advice needs the PC's specs; a failed read only means changes show without it.
  sysInfo ??= await getSystemInfo().catch(() => null)
  statusCache = await engine.statusAll((done) => {
    statusCache = { ...statusCache, ...done }
    emit('tweaks', tweakViews())
  })
  emit('tweaks', tweakViews())
  return tweakViews()
})
const refreshStatus = (): Promise<TweakView[]> => status.get()

async function ensureRestorePoint(): Promise<void> {
  if (restorePointDone || !store.settings.get().restorePointBeforeApply) return
  restorePointDone = true
  try {
    await createRestorePoint('Before Tachyon optimizations')
    log('system', 'Created a restore point')
  } catch (e) {
    log('system', `Restore point skipped: ${(e as Error).message}`, false)
  }
}

/** Everything Tachyon changed, plus anything else on its list that is on and can be put back to the Windows default. */
function revertable(): string[] {
  const backups = store.backups.get()
  return TWEAKS.filter((t) => backups[t.id] || (statusCache[t.id] === 'applied' && !t.inherent && !nativeOn.has(t.id))).map((t) => t.id)
}

async function runTweaks(ids: string[], mode: 'apply' | 'revert'): Promise<ApplyResult[]> {
  if (mode === 'apply' && ids.length) await ensureRestorePoint()
  const results: ApplyResult[] = []
  for (const id of ids) {
    // The Cloudflare DNS change backs up whatever DNS is set, so the Network page's choice goes first.
    if (mode === 'apply' && id === 'net.dns' && store.network.get().dnsBackup) await undoDnsChoice()
    const r = mode === 'apply' ? await engine.apply(id) : await engine.revert(id)
    status.changed()
    statusCache[id] = r.state
    if (mode === 'revert' && r.native) nativeOn.add(id)
    else nativeOn.delete(id)
    // Changing the plan by hand mid-game is the user's choice: Game Mode must not undo it afterwards.
    if (id === 'power.plan' && r.ok) gameMode.forgetPlan()
    if (r.ok) delete errors[id]
    else errors[id] = r.error ?? 'Failed'
    results.push(r)
    emit('tweaks', tweakViews())
  }
  sharing.changes(results.map((r) => ({ id: r.id, on: mode === 'apply', ok: r.ok })))
  const ok = results.filter((r) => r.ok).length
  const failed = results.length - ok
  if (results.length) {
    const name = results.length === 1 ? TWEAKS.find((t) => t.id === results[0].id)?.title : `${ok} optimizations`
    log(mode, `${mode === 'apply' ? 'Applied' : 'Reverted'} ${name}${failed ? ` (${failed} failed)` : ''}`, failed === 0)
  }
  return results
}

/* ---------------- System scan ---------------- */

/** Findings of the scan made since Tachyon started, with the steps that fix them. A report read back from disk has none. */
let findings = new Map<string, Finding>()
let scanning: Promise<ScanState> | null = null
let scanProgress: ScanProgress | null = null

function scanState(): ScanState {
  const report = store.scan.get().report
  return {
    report: report && { ...report, live: findings.size > 0 },
    progress: scanProgress,
    repairs: store.repairs.get().done.map(({ id, title, at, restart }) => ({ id, title, at, restart }))
  }
}

function markFixed(ids: string[], restart: boolean): ScanState {
  store.scan.update((s) => {
    for (const i of s.report?.items ?? []) if (ids.includes(i.id)) i.fixed = restart ? 'restart' : 'now'
  })
  return scanState()
}

/** The ordinary checkup: the setup mistakes that cost the most, such as a wrong refresh rate or slow memory. */
async function basicChecks(sys: SystemInfo): Promise<CheckItem[]> {
  const [facts, startup] = await Promise.all([collectFacts(), listStartup().catch(() => [])])
  facts.startupEnabled = startup.filter((i) => i.enabled).length
  return evaluate(facts, statusCache, sys)
}

async function deepScan(): Promise<ScanState> {
  const progress = (p: ScanProgress | null): void => {
    scanProgress = p
    emit('scan', p)
  }
  try {
    progress({ done: 0, total: 1, now: 'Reading your changes', measuring: false })
    await refreshStatus()
    const sys = sysInfo ?? (await getSystemInfo())
    const game = gameMode.status().game ?? gameMode.detect()
    const report = await runScan({
      ctx: {
        laptop: sys.isLaptop,
        cpu: sys.cpu,
        tweaks: statusCache,
        backups: new Set(Object.keys(store.backups.get())),
        defs: TWEAKS,
        games: allGames().map((g) => ({ name: g.name, dir: g.installDir, exe: g.exe ?? '' })),
        now: new Date()
      },
      sys,
      basics: () => basicChecks(sys),
      game: game?.name ?? null,
      progress
    })
    findings = new Map(report.items.map((i) => [i.id, i]))
    store.scan.set({ report: { ...report, items: report.items.map(({ repair: _steps, ...i }) => i) } })
    const found = report.items.filter((i) => i.status === 'warn').length
    log('system', `Scanned this PC: ${report.checks.toLocaleString('en-US')} checks, ${found ? `${found} problem${found === 1 ? '' : 's'}` : 'no problems'}`)
  } finally {
    progress(null)
  }
  return scanState()
}

/* ---------------- Network ---------------- */

const monitor = new net.PingMonitor()
monitor.on('sample', (s) => emit('netmon', s))

async function undoDnsChoice(): Promise<void> {
  const n = store.network.get()
  await net.restoreDns(n.dnsBackup)
  store.network.update((x) => {
    delete x.dnsBackup
    delete x.dnsProvider
  })
}

/* ---------------- Match ping log ---------------- */

// Pings the chosen server once a second while Game Mode runs and keeps a summary of each session.
const matchMon = new net.PingMonitor()
let match: { game: string; target: string; since: number; samples: (number | null)[] } | null = null
matchMon.on('sample', (s) => match?.samples.push(s.ms))

function startMatchPing(game: string): void {
  const s = store.settings.get()
  if (!s.matchPing || !s.matchPingTarget) return
  match = { game, target: s.matchPingTarget, since: Date.now(), samples: [] }
  matchMon.start(s.matchPingTarget).catch((e) => {
    match = null
    log('gamemode', `Could not start the match ping log: ${(e as Error).message}`, false)
  })
}

function endMatchPing(): void {
  matchMon.stop()
  const m = match
  match = null
  if (!m || m.samples.length < 30) return
  const entry: MatchPing = {
    ...pingStats(m.samples),
    at: m.since,
    game: m.game,
    target: m.target,
    minutes: Math.round((Date.now() - m.since) / 60_000),
    spikes: countSpikes(m.samples)
  }
  store.network.update((n) => {
    n.matches = [entry, ...(n.matches ?? [])].slice(0, 50)
  })
  log('gamemode', `${m.game}: average ping ${entry.avg ?? '–'} ms, ${entry.loss}% loss, ${entry.spikes} spikes`)
}

/* ---------------- Hotkeys ---------------- */

async function toggleGameMode(): Promise<void> {
  if (gameMode.isActive()) await api.stopGameMode()
  else await api.startGameMode()
}

/** Registers the hotkeys in settings. Returns the ones Windows would not give Tachyon. */
function registerHotkeys(): string[] {
  globalShortcut.unregisterAll()
  const s = store.settings.get()
  const failed: string[] = []
  const add = (accel: string, fn: () => void): void => {
    if (!accel) return
    try {
      if (!globalShortcut.register(accel, fn)) failed.push(accel)
    } catch {
      failed.push(accel)
    }
  }
  add(s.hotkeyGameMode, () => void toggleGameMode().catch(() => undefined))
  add(s.hotkeyBoost, () => {
    void runGroup('quick').then((r) => {
      const freed = r.results.reduce((a, x) => a + (x.freedBytes ?? 0), 0)
      notify('Quick boost done', freed ? `Freed ${fmtBytes(freed)}` : 'Memory and network caches refreshed')
    })
  })
  return failed
}


/* ---------------- Debloat ---------------- */

let bloatInstalled: Set<string> | null = null

async function bloatViews(refresh: boolean): Promise<import('@shared/types').BloatView[]> {
  if (!bloatInstalled || refresh) bloatInstalled = await installedBloat()
  const removed = store.debloat.get().removed
  return BLOAT_APPS.map(({ match: _m, store: _s, own: _o, ...a }) => ({ ...a, installed: bloatInstalled!.has(a.id), removedAt: bloatInstalled!.has(a.id) ? undefined : removed[a.id] }))
}

/* ---------------- Games ---------------- */

let gamesLoaded = false
async function loadGames(refresh: boolean): Promise<void> {
  if (gamesLoaded && !refresh) return
  const detected = await detectGames()
  store.games.update((g) => (g.detected = detected))
  gamesLoaded = true
}

function allGames(): GameEntry[] {
  const g = store.games.get()
  return [...g.detected, ...g.custom]
}

async function gameViews(): Promise<GameView[]> {
  const games = allGames()
  const states = await readGameTweaks(games.map((g) => g.exe).filter((e): e is string => !!e))
  const noTrigger = new Set(store.games.get().noTrigger)
  return Promise.all(
    games.map(async (g) => {
      let icon: string | undefined
      if (g.exe) {
        try {
          icon = (await app.getFileIcon(g.exe, { size: 'large' })).toDataURL()
        } catch {
          /* no icon */
        }
      }
      const st = g.exe ? states[g.exe] : undefined
      return {
        ...g,
        icon,
        tweaks: {
          highPriority: !!st?.highPriority,
          disableFso: !!st?.disableFso,
          highPerfGpu: !!st?.highPerfGpu,
          netPriority: !!st?.netPriority,
          classicHeap: !!st?.classicHeap,
          gameModeTrigger: !noTrigger.has(g.id)
        }
      }
    })
  )
}

/* ---------------- Game Mode ---------------- */

const gameMode = new GameMode(
  () => store.gameMode.get(),
  {
    exePaths: () => {
      const no = new Set(store.games.get().noTrigger)
      return new Set(allGames().filter((g) => g.exe && !no.has(g.id)).map((g) => g.exe!.toLowerCase()))
    },
    installDirs: () => {
      const no = new Set(store.games.get().noTrigger)
      return allGames()
        .filter((g) => !no.has(g.id) && g.installDir.length > 6)
        .map((g) => g.installDir.toLowerCase().replace(/\\+$/, ''))
    },
    nameFor: (path) => allGames().find((g) => g.exe?.toLowerCase() === path || path.startsWith(g.installDir.toLowerCase() + '\\'))?.name,
    disabled: () => {
      const no = new Set(store.games.get().noTrigger)
      return new Set(allGames().filter((g) => no.has(g.id) && g.exe).map((g) => g.exe!.toLowerCase()))
    }
  },
  (s) => store.session.set({ session: s }),
  (game) => {
    for (const g of store.boosts.get().groups.filter((x) => x.schedule === 'gameStart')) void runGroup(g.id, true)
    if (store.gameMode.get().notify) notify('Game Mode on', game ? `Tuned for ${game.name}` : 'Started manually')
  }
)
gameMode.on('status', (s) => {
  emit('gamemode', s)
  updateTray()
})
gameMode.on('error', (e) => log('gamemode', `Game Mode hit an error: ${(e as Error)?.message ?? e}`, false))
gameMode.on('warning', (text) => log('gamemode', `Game Mode could not finish a step. ${text}`, false))
gameMode.on('activated', (g) => {
  log('gamemode', g ? `Game Mode started for ${g.name}` : 'Game Mode started manually')
  startMatchPing(g?.name ?? 'Manual session')
})
gameMode.on('deactivated', (g, reason) => {
  endMatchPing()
  if (reason !== 'quit') log('gamemode', reason === 'game-closed' && g ? `Game Mode ended after ${g.name} closed` : 'Game Mode stopped')
  if (store.gameMode.get().notify) notify('Game Mode off', 'Background apps and settings are back to normal')
})

/* ---------------- Boost-Ups ---------------- */

const boosts = new BoostRunner({
  knowledge: () => ({ runs: store.timings.get().runs, others: sharing.typical(), slowDisk: sysInfo?.systemDisk === 'HDD' }),
  save: (runs) => store.timings.set({ runs }),
  emit: (p) => emit('boostProgress', p),
  finished: (s) => sharing.boost(s)
})

async function runGroup(id: string, background = false): Promise<BoostRun> {
  const g = store.boosts.get().groups.find((x) => x.id === id)
  if (!g) throw new Error('Unknown Boost-Up')
  const tasks = g.tasks.map((t) => BOOST_MAP.get(t)).filter((t) => t !== undefined)
  const joined = boosts.running(id)
  const results = await boosts.run(id, g.title, tasks, background)
  // Someone else asked for this run first, and writes it down.
  if (joined) return { groupId: id, at: Date.now(), results }
  const run: BoostRun = { groupId: id, at: Date.now(), results }
  store.boosts.update((b) => {
    const gg = b.groups.find((x) => x.id === id)
    if (gg) gg.lastRun = run.at
    b.history.unshift(run)
    b.history.splice(100)
  })
  const freed = results.reduce((s, r) => s + (r.freedBytes ?? 0), 0)
  const failed = results.filter((r) => !r.ok).length
  log('boost', `${g.title}: ${results.length - failed}/${results.length} tasks${freed ? `, freed ${fmtBytes(freed)}` : ''}`, failed === 0)
  return run
}

function fmtBytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`
  return `${Math.round(n / 1024)} KB`
}

function scheduleBoosts(): void {
  setTimeout(() => {
    for (const g of store.boosts.get().groups.filter((x) => x.schedule === 'startup')) void runGroup(g.id, true)
  }, 30_000)
  setInterval(() => {
    const now = Date.now()
    for (const g of store.boosts.get().groups) {
      const every = SCHEDULE_MS[g.schedule]
      if (every && now - (g.lastRun ?? 0) >= every && !gameMode.isActive()) void runGroup(g.id, true)
    }
  }, 60_000)
}

/* ---------------- Realtime: timer + standby cleaner ---------------- */

function applyRealtime(): void {
  const s = store.settings.get()
  setKeepTimer(s.holdTimerResolution)
  if (s.holdTimerResolution) native.holdTimerResolution(true)
  else if (!gameMode.isActive()) native.holdTimerResolution(false)
}

let lastPurge = 0
setInterval(() => {
  const s = store.settings.get()
  if (!s.standbyCleaner || Date.now() - lastPurge < 15_000) return
  const m = native.memoryLists()
  if (!m) return
  if (m.standbyBytes > s.standbyThresholdMb * 1024 ** 2 && m.freeBytes < s.freeMemoryThresholdMb * 1024 ** 2) {
    if (native.purgeStandbyList()) {
      lastPurge = Date.now()
      log('boost', `Standby cleaner freed ${fmtBytes(m.standbyBytes)}`)
    }
  }
}, 5_000)

/* ---------------- API ---------------- */

/** The page replaces its whole state with this, so every caller returns the connection too. */
async function networkState(): Promise<NetworkState> {
  return { dnsProvider: store.network.get().dnsProvider, connection: await net.connectionInfo().catch(() => undefined) }
}

const api: TachyonApi = {
  systemInfo: () => getSystemInfo(),
  liveStats: async () => liveStats(),

  tweaks: async (refresh) => {
    // Asked for after something changed: a read that is already running may have missed it.
    if (refresh) status.changed()
    return refresh || !Object.keys(statusCache).length ? refreshStatus() : tweakViews()
  },
  apply: (ids) => runTweaks(ids, 'apply'),
  revert: (ids) => runTweaks(ids, 'revert'),
  revertAll: () => runTweaks(revertable(), 'revert'),
  restorePoint: async () => {
    try {
      await createRestorePoint('Tachyon manual restore point')
      log('system', 'Created a restore point')
      return { ok: true }
    } catch (e) {
      log('system', `Restore point failed: ${(e as Error).message}`, false)
      return { ok: false, error: (e as Error).message }
    }
  },

  gameMode: async () => ({ settings: store.gameMode.get(), status: gameMode.status() }),
  setGameMode: async (patch) => {
    const next = store.gameMode.update((g) => Object.assign(g, patch))
    updateTray()
    return next
  },
  startGameMode: async () => {
    if (!gameMode.isActive()) {
      gameMode.clearDismissed()
      const game = gameMode.detect()
      await gameMode.activate(game, !game)
    }
    return gameMode.status()
  },
  stopGameMode: async () => {
    await gameMode.deactivate()
    return gameMode.status()
  },
  runningApps: async () => {
    const windowed = native.windowedPids()
    const mySession = native.sessionOf(process.pid)
    const seen = new Map<string, RunningProcess>()
    for (const p of native.listProcesses()) {
      const exe = p.exe.toLowerCase()
      if (!exe.endsWith('.exe') || native.sessionOf(p.pid) !== mySession) continue
      const prev = seen.get(exe)
      if (prev) {
        if (windowed.has(p.pid)) prev.windowed = true
        continue
      }
      const path = native.processPath(p.pid)
      if (path && /^c:\\windows\\/i.test(path)) continue
      seen.set(exe, { exe, pid: p.pid, path, windowed: windowed.has(p.pid) })
    }
    return [...seen.values()].sort((a, b) => Number(b.windowed) - Number(a.windowed) || a.exe.localeCompare(b.exe))
  },
  pickExe: async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Choose an app', filters: [{ name: 'Programs', extensions: ['exe'] }], properties: ['openFile'] })
    return r.canceled ? null : r.filePaths[0]
  },

  games: async (refresh) => {
    await loadGames(!!refresh)
    return gameViews()
  },
  setGameTweak: async (id, key, on) => {
    const g = allGames().find((x) => x.id === id)
    if (!g) throw new Error('Game not found')
    if (key === 'gameModeTrigger') {
      store.games.update((s) => {
        s.noTrigger = s.noTrigger.filter((x) => x !== id)
        if (!on) s.noTrigger.push(id)
      })
    } else {
      if (!g.exe) throw new Error('Tachyon could not find this game’s executable. Add it as a custom game instead.')
      await setGameTweak(g.exe, key, on)
      log('apply', `${on ? 'Turned on' : 'Turned off'} ${labelFor(key)} for ${g.name}`)
    }
    return gameViews()
  },
  addGame: async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Add a game', filters: [{ name: 'Games', extensions: ['exe'] }], properties: ['openFile'] })
    if (!r.canceled && r.filePaths[0]) {
      const g = customGame(r.filePaths[0])
      store.games.update((s) => {
        if (!s.custom.some((x) => x.id === g.id)) s.custom.push(g)
      })
    }
    return gameViews()
  },
  removeGame: async (id) => {
    store.games.update((s) => (s.custom = s.custom.filter((x) => x.id !== id)))
    return gameViews()
  },

  boostTasks: async () => BOOST_TASKS.map(({ run: _r, ...t }) => t),
  boostGroups: async () => store.boosts.get().groups,
  saveBoostGroup: async (g) => {
    store.boosts.update((b) => {
      const clean: BoostGroup = { ...g, id: g.id || randomUUID(), tasks: g.tasks.filter((t) => BOOST_MAP.has(t) && !BOOST_MAP.get(t)!.solo), title: g.title.slice(0, 40) || 'Untitled' }
      const i = b.groups.findIndex((x) => x.id === clean.id)
      if (i >= 0) b.groups[i] = { ...b.groups[i], ...clean, builtin: b.groups[i].builtin }
      else b.groups.push(clean)
    })
    return store.boosts.get().groups
  },
  deleteBoostGroup: async (id) => {
    store.boosts.update((b) => (b.groups = b.groups.filter((x) => x.id !== id)))
    return store.boosts.get().groups
  },
  runBoostGroup: (id) => runGroup(id),
  runBoostTask: async (id) => {
    const t = BOOST_MAP.get(id)
    if (!t) throw new Error('Unknown task')
    const joined = boosts.running(`task:${id}`)
    const [result] = await boosts.run(`task:${id}`, t.title, [t], false)
    if (joined) return { groupId: `task:${id}`, at: Date.now(), results: [result] }
    const run: BoostRun = { groupId: `task:${id}`, at: Date.now(), results: [result] }
    store.boosts.update((b) => {
      b.history.unshift(run)
      b.history.splice(100)
    })
    log('boost', `${t.title}${result.freedBytes ? `: freed ${fmtBytes(result.freedBytes)}` : result.message ? `: ${result.message}` : ''}`, result.ok)
    return run
  },
  boostHistory: async () => store.boosts.get().history,
  boostProgress: async () => boosts.list(),

  startupItems: () => listStartup(),
  setStartupItem: async (id, enabled) => {
    await setStartup(id, enabled)
    log('apply', `${enabled ? 'Enabled' : 'Disabled'} startup ${id.startsWith('task|') ? 'task' : id.startsWith('service|') ? 'service' : 'app'} ${id.split('|').slice(id.startsWith('task|') ? 2 : 1).join('|')}`)
    return listStartup()
  },

  settings: async () => store.settings.get(),
  setSettings: async (patch) => {
    const prev = store.settings.get()
    if (patch.launchAtStartup !== undefined && patch.launchAtStartup !== prev.launchAtStartup) {
      await setLaunchAtStartup(patch.launchAtStartup, process.execPath)
    }
    const next = store.settings.update((s) => Object.assign(s, patch))
    if (patch.hotkeyGameMode !== undefined || patch.hotkeyBoost !== undefined) {
      const failed = registerHotkeys()
      const bad = [patch.hotkeyGameMode, patch.hotkeyBoost].filter((k): k is string => !!k && failed.includes(k))
      if (bad.length) {
        store.settings.update((s) => {
          if (patch.hotkeyGameMode !== undefined && bad.includes(patch.hotkeyGameMode)) s.hotkeyGameMode = prev.hotkeyGameMode
          if (patch.hotkeyBoost !== undefined && bad.includes(patch.hotkeyBoost)) s.hotkeyBoost = prev.hotkeyBoost
        })
        registerHotkeys()
        throw new Error(`${bad.join(' and ')} is already used by Windows or another app. Pick another shortcut.`)
      }
    }
    if (patch.autoUpdate !== undefined) updater.setAutoDownload(patch.autoUpdate)
    if (patch.shareResults !== undefined) {
      sharing.noticeAnswered()
      if (!patch.shareResults) sharing.forget()
    }
    applyRealtime()
    return next
  },
  sharing: () => sharing.state(),
  sharingNotice: async (what) => {
    if (what === 'answered') return sharing.noticeAnswered()
    // Tachyon can start in the tray, where the page loads but nobody sees it.
    noticeOnPage = true
    if (win?.isVisible()) sharing.noticeShown()
  },

  profiles: async () => store.profiles.get(),
  saveProfile: async (name, includeGameMode) => {
    const gm = store.gameMode.get()
    const p: Profile = {
      id: randomUUID(),
      name: name.trim().slice(0, 60) || 'My setup',
      createdAt: Date.now(),
      tweaks: Object.entries(statusCache)
        .filter(([, s]) => s === 'applied')
        .map(([id]) => id),
      gameMode: includeGameMode ? { profile: gm.profile, custom: gm.custom, pauseList: gm.pauseList, exclusions: gm.exclusions } : undefined
    }
    store.profiles.update((l) => l.unshift(p))
    log('profile', `Saved profile ${p.name}`)
    return store.profiles.get()
  },
  deleteProfile: async (id) => {
    store.profiles.update((l) => {
      const i = l.findIndex((p) => p.id === id)
      if (i >= 0) l.splice(i, 1)
    })
    return store.profiles.get()
  },
  shareCode: async (profileId) => {
    if (profileId) {
      const p = store.profiles.get().find((x) => x.id === profileId)
      if (!p) throw new Error('Profile not found')
      return encodeShare({ v: 1, name: p.name, tweaks: p.tweaks, gameMode: p.gameMode })
    }
    const gm = store.gameMode.get()
    return encodeShare({
      v: 1,
      name: 'My Tachyon setup',
      tweaks: Object.entries(statusCache)
        .filter(([, s]) => s === 'applied')
        .map(([id]) => id),
      gameMode: { profile: gm.profile, custom: gm.custom, pauseList: gm.pauseList, exclusions: gm.exclusions }
    })
  },
  readShareCode: async (code) => decodeShare(code, new Set(TWEAKS.map((t) => t.id))),
  applyProfile: async (payload, opts) => {
    const want = new Set(payload.tweaks)
    const toApply = payload.tweaks.filter((id) => statusCache[id] !== 'applied' && statusCache[id] !== 'unsupported')
    const toRevert = opts.revertOthers ? Object.keys(store.backups.get()).filter((id) => !want.has(id)) : []
    const results = [...(await runTweaks(toRevert, 'revert')), ...(await runTweaks(toApply, 'apply'))]
    if (opts.includeGameMode && payload.gameMode) {
      store.gameMode.update((g) => Object.assign(g, payload.gameMode))
      emit('gamemode', gameMode.status())
    }
    log('profile', `Applied setup ${payload.name}`)
    return results
  },

  netRegions: async () => net.REGIONS,
  scanRegions: () => net.scanRegions(),
  startMonitor: (target) => monitor.start(target),
  stopMonitor: async () => monitor.stop(),
  traceRoute: (target) => net.traceRoute(target),
  dnsBenchmark: async () => net.benchmarkDns(await net.currentDnsServers().catch(() => [])),
  networkState: () => networkState(),
  useDns: async (providerId) => {
    const p = net.DNS_PROVIDERS.find((x) => x.id === providerId)
    if (!p) throw new Error('Unknown DNS provider')
    if (statusCache['net.dns'] === 'applied' || statusCache['net.dns'] === 'partial') await runTweaks(['net.dns'], 'revert')
    const backup = await net.setDns(p.servers)
    // Keep the oldest backup: it holds the DNS from before Tachyon changed anything.
    store.network.update((n) => {
      n.dnsBackup ??= backup
      n.dnsProvider = p.id
    })
    log('apply', `Switched DNS to ${p.title}`)
    return networkState()
  },
  restoreDns: async () => {
    await undoDnsChoice()
    log('revert', 'Put your previous DNS back')
    return networkState()
  },
  gameConnections: async () => {
    const g = gameMode.status().game ?? gameMode.detect()
    if (!g) return []
    return net.connectionsOf(g.pid, g.name)
  },

  bufferbloatTest: async () => {
    const r = await net.bufferbloatTest()
    log('system', `Bufferbloat test: grade ${r.grade}${r.added !== undefined ? `, +${r.added} ms under load` : ''}`)
    return r
  },
  matchHistory: async () => store.network.get().matches ?? [],

  scanState: async () => scanState(),
  scan: () => (scanning ??= deepScan().finally(() => (scanning = null))),
  fixFinding: async (id) => {
    const f = findings.get(id)
    if (!f?.repair?.length) throw new Error('This report is from before Tachyon was last closed. Scan again, then fix it.')
    await ensureRestorePoint()
    const restart = f.fix?.kind === 'repair' && !!f.fix.restart
    try {
      const state = await runRepair(f.repair)
      if (f.repair.every((s) => UNDOABLE.includes(s.do))) store.repairs.update((r) => void r.done.unshift({ id: randomUUID(), finding: id, title: f.title, at: Date.now(), steps: f.repair!, state, ...(restart ? { restart } : {}) }))
    } catch (e) {
      sharing.repairs(f.repair.map((s) => s.do), false)
      log('system', `Could not fix: ${f.title} (${(e as Error).message})`, false)
      throw e
    }
    sharing.repairs(f.repair.map((s) => s.do), true)
    log('apply', `Fixed: ${f.title}`)
    return markFixed([id], restart)
  },
  markFixed: async (ids, restart) => markFixed(ids, restart),
  undoRepair: async (id) => {
    const r = store.repairs.get().done.find((x) => x.id === id)
    if (!r) throw new Error('That fix was already undone')
    await undoRepair(r)
    store.repairs.update((x) => (x.done = x.done.filter((y) => y.id !== id)))
    store.scan.update((x) => {
      for (const i of x.report?.items ?? []) if (i.id === r.finding) delete i.fixed
    })
    log('revert', `Undid the fix for: ${r.title}`)
    return scanState()
  },
  openPanel,
  openSettings: async (uri) => {
    if (/^(ms-settings:[a-z-]+|windowsdefender:)$/.test(uri)) await shell.openExternal(uri)
  },
  clearForcedPriority: async (exes) => {
    const names = exes.filter((e) => /^[\w .()-]+$/.test(e))
    await ps.run(
      `foreach ($n in ${psq(names)}) { $p = "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\$n\\PerfOptions"; Remove-Reg $p 'CpuPriorityClass'; Remove-Reg $p 'IoPriority'; Remove-Reg $p 'PagePriority' }; return $true`
    )
    log('system', `Removed forced priority from ${names.join(', ')}`)
  },
  setRefreshRate: async (device, hz) => {
    await setRefreshRate(device, hz)
    log('apply', `Set ${device.replace(/^\\\\\.\\/, '')} to ${hz} Hz`)
  },

  bloatApps: (refresh) => bloatViews(!!refresh),
  removeBloat: async (ids, everyone) => {
    const results = []
    for (const id of ids) {
      const r = await removeBloat(id, everyone)
      if (r.ok) store.debloat.update((d) => void (d.removed[id] = Date.now()))
      results.push(r)
    }
    bloatInstalled = null
    const ok = results.filter((r) => r.ok).length
    if (results.length) log('apply', `Removed ${ok} of ${results.length} preinstalled apps`, ok === results.length)
    return results
  },
  restoreBloat: async (id) => {
    const r = await restoreBloat(id)
    const title = BLOAT_APPS.find((a) => a.id === id)?.title ?? id
    // Its links have to reach it again.
    if (r.ok && id === 'gamebar' && store.backups.get()['visuals.gamebarlink']) await runTweaks(['visuals.gamebarlink'], 'revert')
    if (r.ok && r.via !== 'local') await shell.openExternal(reinstallUrl(id))
    if (r.ok && r.via === 'local') store.debloat.update((d) => void delete d.removed[id])
    bloatInstalled = null
    log('revert', r.ok ? (r.via === 'local' ? `Reinstalled ${title}` : `Opened ${r.via === 'web' ? 'Microsoft’s download page' : 'the Microsoft Store'} to reinstall ${title}`) : `Could not reinstall ${title}`, r.ok)
    return r
  },

  activity: async () => store.activity.get(),

  updateState: async () => updater.getState(),
  checkForUpdates: () => updater.check(),
  downloadUpdate: async () => {
    await updater.download()
    return updater.getState()
  },
  installUpdate: async () => {
    quitting = true
    updater.install()
  },

  copy: async (text) => clipboard.writeText(text),
  paste: async () => clipboard.readText(),
  openExternal: async (url) => {
    if (/^https:\/\/(github\.com|learn\.microsoft\.com)\//.test(url) || EXTERNAL_PAGES.includes(url)) await shell.openExternal(url)
  },
  windowControl: async (action) => {
    if (!win || win.isDestroyed()) return
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize') (win.isMaximized() ? win.unmaximize() : win.maximize())
    else win.close()
  },
  restartPc: async () => {
    // Run directly rather than through Start-Process, which joined the arguments without quoting
    // the comment, so shutdown.exe printed its help and did nothing.
    const exe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'shutdown.exe')
    await new Promise<void>((resolve, reject) =>
      execFile(exe, ['/r', '/t', '5', '/d', 'p:4:1', '/c', 'Restarting to finish Tachyon optimizations'], { windowsHide: true }, (err, stdout, stderr) =>
        err ? reject(new Error(`Windows would not restart: ${(stderr || stdout).trim().split(/\r?\n/)[0] || err.message}`)) : resolve()
      )
    )
  }
}

function labelFor(k: string): string {
  return { highPriority: 'high CPU priority', disableFso: 'fullscreen optimizations off', highPerfGpu: 'high-performance GPU', netPriority: 'network priority', classicHeap: 'the classic memory allocator' }[k] ?? k
}

for (const m of API_METHODS) {
  ipcMain.handle(`api:${m}`, async (_e, ...args: unknown[]) => {
    const fn = api[m] as (...a: unknown[]) => Promise<unknown>
    return fn(...args)
  })
}

/* ---------------- Window & tray ---------------- */

function createWindow(show: boolean): void {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    frame: false,
    backgroundColor: '#0c1430',
    title: 'Tachyon',
    icon: iconPath() || undefined,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })
  win.once('ready-to-show', () => {
    if (show) win?.show()
  })
  win.on('close', (e) => {
    if (!quitting && store.settings.get().closeToTray) {
      e.preventDefault()
      win?.hide()
    }
  })
  win.on('show', () => {
    if (noticeOnPage) sharing.noticeShown()
  })
  win.on('closed', () => {
    win = null
    if (!quitting) {
      quitting = true
      app.quit()
    }
  })
  win.on('maximize', () => emit('navigate', { maximized: true }))
  win.on('unmaximize', () => emit('navigate', { maximized: false }))
  win.webContents.setWindowOpenHandler(({ url }) => {
    void api.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

function showWindow(page?: string): void {
  if (!win || win.isDestroyed()) createWindow(true)
  win!.show()
  win!.focus()
  if (page) emit('navigate', { page })
}

function updateTray(): void {
  if (!tray) return
  const gm = store.gameMode.get()
  const active = gameMode.isActive()
  tray.setToolTip(active ? `Tachyon · Game Mode on` : 'Tachyon')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Tachyon', click: () => showWindow() },
      { type: 'separator' },
      {
        label: 'Game Mode starts with games',
        type: 'checkbox',
        checked: gm.enabled,
        click: (i) => void api.setGameMode({ enabled: i.checked }).then(() => emit('gamemode', gameMode.status()))
      },
      active
        ? { label: 'Stop Game Mode now', click: () => void api.stopGameMode() }
        : { label: 'Start Game Mode now', click: () => void api.startGameMode() },
      { label: 'Run Quick boost', click: () => void runGroup('quick') },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          quitting = true
          app.quit()
        }
      }
    ])
  )
}

function createTray(): void {
  const icon = iconPath()
  tray = new Tray(icon ? nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }) : nativeImage.createEmpty())
  tray.on('click', () => showWindow())
  updateTray()
}

/* ---------------- Connection changes ---------------- */

// Adapter tweaks follow the connection Windows routes through, so plugging in a cable or moving to
// Wi-Fi changes which of them apply. Check every 30 s while the window is open, and re-read tweak
// status when the connection moves.
let primaryId: string | null = null
function watchConnection(): void {
  setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible() || gameMode.isActive()) return
    void net
      .primaryAdapterId()
      .then(async (id) => {
        const changed = primaryId !== null && id !== primaryId
        primaryId = id
        if (!changed) return
        const info = await net.connectionInfo().catch(() => undefined)
        if (info) {
          emit('connection', info)
          log('system', info.type === 'none' ? 'Network disconnected' : `Now connected through ${info.name}${info.type === 'wifi' ? ' (Wi-Fi)' : info.type === 'ethernet' ? ' (cable)' : ''}`)
        }
        status.changed()
        await refreshStatus()
      })
      .catch(() => undefined)
  }, 30_000)
}

/* ---------------- Lifecycle ---------------- */

/**
 * Run by the uninstaller. Puts back what Tachyon changed (unless the user chose to keep the
 * changes) and removes what would otherwise outlive the app: the sign-in task, per-game
 * options, the DNS choice and a Game Mode session cut short.
 */
async function uninstallCleanup(keepTweaks: boolean): Promise<void> {
  const tryTo = async (fn: () => Promise<unknown>): Promise<void> => {
    await fn().catch(() => undefined)
  }
  const stale = store.session.get().session
  if (stale) {
    await tryTo(() => restoreSession(stale))
    store.session.set({ session: null })
  }
  await tryTo(() => setLaunchAtStartup(false, process.execPath))
  if (keepTweaks) return
  for (const g of allGames()) {
    if (!g.exe) continue
    for (const key of ['highPriority', 'disableFso', 'highPerfGpu', 'netPriority', 'classicHeap'] as const) await tryTo(() => setGameTweak(g.exe!, key, false))
  }
  if (store.network.get().dnsBackup) await tryTo(() => undoDnsChoice())
  await tryTo(() => runTweaks(Object.keys(store.backups.get()), 'revert'))
}

app.on('second-instance', () => showWindow())

app.whenReady().then(async () => {
  if (cleanupMode) {
    // No window: do the work and leave. A watchdog keeps a stuck step from hanging the uninstaller.
    const watchdog = setTimeout(() => app.exit(1), 180_000)
    await uninstallCleanup(process.argv.includes('--keep-tweaks')).catch(() => undefined)
    clearTimeout(watchdog)
    ps.dispose()
    app.exit(0)
    return
  }
  Menu.setApplicationMenu(null)
  // A previous run may have ended mid-game (crash, power loss). Put everything back.
  const stale = store.session.get().session
  if (stale) {
    await restoreSession(stale).catch(() => undefined)
    store.session.set({ session: null })
    log('gamemode', 'Restored apps and settings left over from an interrupted Game Mode session')
  }
  const s = store.settings.get()
  createWindow(!hidden && !s.startMinimized)
  createTray()
  applyRealtime()
  const taken = registerHotkeys()
  if (taken.length) log('system', `Hotkey ${taken.join(' and ')} is used by another app, so Tachyon could not claim it`, false)
  gameMode.start()
  scheduleBoosts()
  updater.initUpdater((u) => emit('update', u), s.autoUpdate)
  setInterval(() => {
    if (win && !win.isDestroyed() && win.isVisible()) emit('stats', liveStats())
  }, 2000)
  void refreshStatus().catch(() => undefined)
  void loadGames(false).catch(() => undefined)
  watchConnection()
  powerMonitor.on('suspend', () => boosts.slept())
  // Never during a game: a report can wait.
  const share = (): void => void (gameMode.isActive() || sharing.tick())
  setTimeout(share, 120_000)
  setInterval(share, 3_600_000)
})

app.on('before-quit', (e) => {
  quitting = true
  if (gameMode.isActive()) {
    e.preventDefault()
    void gameMode.deactivate('quit').finally(() => app.quit())
    return
  }
  native.holdTimerResolution(false)
  monitor.stop()
  matchMon.stop()
  globalShortcut.unregisterAll()
  updater.stopUpdater()
  stopScan()
  ps.dispose()
})

app.on('window-all-closed', () => {
  if (quitting) app.quit()
})
