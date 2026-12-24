import type {
  ActivityEntry,
  AppSettings,
  ApplyResult,
  BloatResult,
  BloatTestResult,
  BloatView,
  MatchPing,
  DnsResult,
  GameConnection,
  NetRegion,
  NetworkState,
  RegionResult,
  TraceResult,
  BoostGroup,
  BoostProgress,
  BoostRun,
  BoostTaskMeta,
  GameModeSettings,
  GameModeStatus,
  GameTweakState,
  GameView,
  LiveStats,
  Profile,
  RunningProcess,
  ScanState,
  SharePayload,
  StartupItem,
  SystemInfo,
  TweakView,
  UpdateState
} from './types'
import type { SharingState } from './sharing'

/** Everything the renderer can ask the main process to do. */
export interface TachyonApi {
  systemInfo(): Promise<SystemInfo>
  liveStats(): Promise<LiveStats>

  tweaks(refresh?: boolean): Promise<TweakView[]>
  apply(ids: string[]): Promise<ApplyResult[]>
  revert(ids: string[]): Promise<ApplyResult[]>
  revertAll(): Promise<ApplyResult[]>
  restorePoint(): Promise<{ ok: boolean; error?: string }>

  gameMode(): Promise<{ settings: GameModeSettings; status: GameModeStatus }>
  setGameMode(patch: Partial<GameModeSettings>): Promise<GameModeSettings>
  startGameMode(): Promise<GameModeStatus>
  stopGameMode(): Promise<GameModeStatus>
  runningApps(): Promise<RunningProcess[]>
  pickExe(): Promise<string | null>

  games(refresh?: boolean): Promise<GameView[]>
  setGameTweak(id: string, key: keyof GameTweakState, on: boolean): Promise<GameView[]>
  addGame(): Promise<GameView[]>
  removeGame(id: string): Promise<GameView[]>

  boostTasks(): Promise<BoostTaskMeta[]>
  boostGroups(): Promise<BoostGroup[]>
  saveBoostGroup(g: BoostGroup): Promise<BoostGroup[]>
  deleteBoostGroup(id: string): Promise<BoostGroup[]>
  runBoostGroup(id: string): Promise<BoostRun>
  runBoostTask(id: string): Promise<BoostRun>
  boostHistory(): Promise<BoostRun[]>
  /** What is running right now. Updates arrive through the 'boostProgress' event. */
  boostProgress(): Promise<BoostProgress[]>

  startupItems(): Promise<StartupItem[]>
  setStartupItem(id: string, enabled: boolean): Promise<StartupItem[]>

  settings(): Promise<AppSettings>
  setSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  /** What is shared, and what goes out next. */
  sharing(): Promise<SharingState>
  /** The notice about sharing is on screen, or was answered. */
  sharingNotice(what: 'shown' | 'answered'): Promise<void>

  profiles(): Promise<Profile[]>
  saveProfile(name: string, includeGameMode: boolean): Promise<Profile[]>
  deleteProfile(id: string): Promise<Profile[]>
  shareCode(profileId: string | null): Promise<string>
  readShareCode(code: string): Promise<SharePayload>
  applyProfile(payload: SharePayload, opts: { includeGameMode: boolean; revertOthers: boolean }): Promise<ApplyResult[]>

  netRegions(): Promise<NetRegion[]>
  scanRegions(): Promise<RegionResult[]>
  startMonitor(target: string): Promise<void>
  stopMonitor(): Promise<void>
  traceRoute(target: string): Promise<TraceResult>
  dnsBenchmark(): Promise<DnsResult[]>
  networkState(): Promise<NetworkState>
  useDns(providerId: string): Promise<NetworkState>
  restoreDns(): Promise<NetworkState>
  gameConnections(): Promise<GameConnection[]>
  bufferbloatTest(): Promise<BloatTestResult>
  matchHistory(): Promise<MatchPing[]>

  /** The last report and any scan in progress; reading it starts nothing. */
  scanState(): Promise<ScanState>
  /** Reads and measures everything. Progress arrives through the 'scan' event. */
  scan(): Promise<ScanState>
  /** Carries out the repair a finding offers. Only the id crosses over; the steps stay in the main process. */
  fixFinding(id: string): Promise<ScanState>
  /** Notes that findings were dealt with another way, so the report shows it. */
  markFixed(ids: string[], restart: boolean): Promise<ScanState>
  undoRepair(id: string): Promise<ScanState>
  openSettings(uri: string): Promise<void>
  /** Opens one of Windows' own settings windows (see PANELS). */
  openPanel(id: string): Promise<void>
  setRefreshRate(device: string, hz: number): Promise<void>
  /** Removes CPU and disk priority overrides another tool pinned on these processes. */
  clearForcedPriority(exes: string[]): Promise<void>

  bloatApps(refresh?: boolean): Promise<BloatView[]>
  removeBloat(ids: string[], everyone: boolean): Promise<BloatResult[]>
  restoreBloat(id: string): Promise<BloatResult>

  activity(): Promise<ActivityEntry[]>

  updateState(): Promise<UpdateState>
  checkForUpdates(): Promise<UpdateState>
  /** Downloads an update that was found while automatic downloads are off. */
  downloadUpdate(): Promise<UpdateState>
  installUpdate(): Promise<void>

  copy(text: string): Promise<void>
  paste(): Promise<string>
  openExternal(url: string): Promise<void>
  windowControl(action: 'minimize' | 'maximize' | 'close'): Promise<void>
  restartPc(): Promise<void>
}

export type ApiEvent = 'tweaks' | 'gamemode' | 'stats' | 'update' | 'activity' | 'boostProgress' | 'navigate' | 'netmon' | 'connection' | 'scan'

export const API_METHODS: (keyof TachyonApi)[] = [
  'systemInfo',
  'liveStats',
  'tweaks',
  'apply',
  'revert',
  'revertAll',
  'restorePoint',
  'gameMode',
  'setGameMode',
  'startGameMode',
  'stopGameMode',
  'runningApps',
  'pickExe',
  'games',
  'setGameTweak',
  'addGame',
  'removeGame',
  'boostTasks',
  'boostGroups',
  'saveBoostGroup',
  'deleteBoostGroup',
  'runBoostGroup',
  'runBoostTask',
  'boostHistory',
  'boostProgress',
  'startupItems',
  'setStartupItem',
  'settings',
  'setSettings',
  'sharing',
  'sharingNotice',
  'profiles',
  'saveProfile',
  'deleteProfile',
  'shareCode',
  'readShareCode',
  'applyProfile',
  'netRegions',
  'scanRegions',
  'startMonitor',
  'stopMonitor',
  'traceRoute',
  'dnsBenchmark',
  'networkState',
  'useDns',
  'restoreDns',
  'gameConnections',
  'bufferbloatTest',
  'matchHistory',
  'scanState',
  'scan',
  'fixFinding',
  'markFixed',
  'undoRepair',
  'openSettings',
  'openPanel',
  'setRefreshRate',
  'clearForcedPriority',
  'bloatApps',
  'removeBloat',
  'restoreBloat',
  'activity',
  'updateState',
  'checkForUpdates',
  'downloadUpdate',
  'installUpdate',
  'copy',
  'paste',
  'openExternal',
  'windowControl',
  'restartPc'
]

export interface Bridge {
  api: TachyonApi
  on(event: ApiEvent, cb: (payload: unknown) => void): () => void
}
