import type {
  ActivityEntry,
  AppSettings,
  ApplyResult,
  BoostGroup,
  BoostRun,
  BoostTaskMeta,
  GameModeSettings,
  GameModeStatus,
  GameTweakState,
  GameView,
  LiveStats,
  Profile,
  RunningProcess,
  SharePayload,
  StartupItem,
  SystemInfo,
  TweakView,
  UpdateState
} from './types'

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

  startupItems(): Promise<StartupItem[]>
  setStartupItem(id: string, enabled: boolean): Promise<StartupItem[]>

  settings(): Promise<AppSettings>
  setSettings(patch: Partial<AppSettings>): Promise<AppSettings>

  profiles(): Promise<Profile[]>
  saveProfile(name: string, includeGameMode: boolean): Promise<Profile[]>
  deleteProfile(id: string): Promise<Profile[]>
  shareCode(profileId: string | null): Promise<string>
  readShareCode(code: string): Promise<SharePayload>
  applyProfile(payload: SharePayload, opts: { includeGameMode: boolean; revertOthers: boolean }): Promise<ApplyResult[]>

  activity(): Promise<ActivityEntry[]>

  updateState(): Promise<UpdateState>
  checkForUpdates(): Promise<UpdateState>
  installUpdate(): Promise<void>

  copy(text: string): Promise<void>
  paste(): Promise<string>
  openExternal(url: string): Promise<void>
  windowControl(action: 'minimize' | 'maximize' | 'close'): Promise<void>
  restartPc(): Promise<void>
}

export type ApiEvent = 'tweaks' | 'gamemode' | 'stats' | 'update' | 'activity' | 'boost' | 'navigate'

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
  'startupItems',
  'setStartupItem',
  'settings',
  'setSettings',
  'profiles',
  'saveProfile',
  'deleteProfile',
  'shareCode',
  'readShareCode',
  'applyProfile',
  'activity',
  'updateState',
  'checkForUpdates',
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
