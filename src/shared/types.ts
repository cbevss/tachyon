// Types shared by the main process, preload bridge and renderer.

export type CategoryId =
  | 'power'
  | 'latency'
  | 'input'
  | 'network'
  | 'graphics'
  | 'memory'
  | 'services'
  | 'privacy'
  | 'visuals'
  | 'updates'

export interface CategoryInfo {
  id: CategoryId
  title: string
  blurb: string
}

export type Impact = 1 | 2 | 3
export type Risk = 'safe' | 'moderate' | 'advanced'

export interface TweakMeta {
  id: string
  category: CategoryId
  title: string
  description: string
  impact: Impact
  risk: Risk
  reboot: boolean
  /** Extra caution shown before applying (security tradeoffs etc). */
  warning?: string
}

export type TweakState = 'applied' | 'off' | 'partial' | 'unsupported' | 'unknown'

export interface TweakStatus {
  id: string
  state: TweakState
  /** Present when the last apply/revert failed. */
  error?: string
}

export interface TweakView extends TweakMeta {
  state: TweakState
  error?: string
  hasBackup: boolean
}

export interface ApplyResult {
  id: string
  ok: boolean
  state: TweakState
  error?: string
}

export interface PresetDef {
  id: string
  title: string
  description: string
  tweaks: string[]
}

/* ---------------- Game Mode ---------------- */

export type GameModeProfile = 'balanced' | 'performance' | 'custom'
export type BackgroundAction = 'none' | 'lower' | 'suspend' | 'close'

export interface GameModeActions {
  powerPlan: boolean
  gamePriority: boolean
  timerResolution: boolean
  purgeStandby: boolean
  background: BackgroundAction
  /** Pause every non-excluded app with a window, not only the pause list. */
  aggressive: boolean
  pauseServices: boolean
  flushDns: boolean
}

export interface GameModeSettings {
  enabled: boolean
  profile: GameModeProfile
  custom: GameModeActions
  /** Apps paused / lowered while a game runs (exe names, lower-case). */
  pauseList: string[]
  /** Apps Game Mode never touches (exe names, lower-case). */
  exclusions: string[]
  /** Extra executables that count as games. */
  customGames: string[]
  notify: boolean
}

export interface GameModeStatus {
  active: boolean
  manual: boolean
  game?: { name: string; exe: string; pid: number; since: number }
  touched: { exe: string; pid: number; action: BackgroundAction }[]
  pausedServices: string[]
  timerResolutionMs?: number
}

/* ---------------- Games ---------------- */

export type Launcher = 'steam' | 'epic' | 'riot' | 'battlenet' | 'ea' | 'ubisoft' | 'gog' | 'xbox' | 'custom' | 'other'

export interface GameEntry {
  id: string
  name: string
  launcher: Launcher
  installDir: string
  exe?: string
  icon?: string
}

export interface GameTweakState {
  highPriority: boolean
  disableFso: boolean
  highPerfGpu: boolean
  gameModeTrigger: boolean
}

export interface GameView extends GameEntry {
  tweaks: GameTweakState
}

/* ---------------- Boost-Ups ---------------- */

export interface BoostTaskMeta {
  id: string
  title: string
  description: string
  destructive?: boolean
  slow?: boolean
}

export type BoostSchedule = 'manual' | 'startup' | 'hourly' | 'every6h' | 'daily' | 'gameStart'

export interface BoostGroup {
  id: string
  title: string
  tasks: string[]
  schedule: BoostSchedule
  builtin?: boolean
  lastRun?: number
}

export interface BoostTaskResult {
  id: string
  ok: boolean
  freedBytes?: number
  message?: string
}

export interface BoostRun {
  groupId: string
  at: number
  results: BoostTaskResult[]
}

/* ---------------- Startup apps ---------------- */

export interface StartupItem {
  id: string
  name: string
  command: string
  location: 'HKCU Run' | 'HKLM Run' | 'HKLM Run (32-bit)' | 'Startup folder' | 'Common Startup folder'
  enabled: boolean
}

/* ---------------- System ---------------- */

export interface SystemInfo {
  cpu: string
  cores: number
  threads: number
  gpus: string[]
  ramGb: number
  os: string
  build: string
  machine: string
  isAdmin: boolean
  isLaptop: boolean
  gpuVendors: ('nvidia' | 'amd' | 'intel' | 'other')[]
}

export interface LiveStats {
  cpu: number
  ramUsed: number
  ramTotal: number
  standby?: number
  uptime: number
  timerResolutionMs?: number
}

/* ---------------- Settings / profiles ---------------- */

export interface AppSettings {
  launchAtStartup: boolean
  startMinimized: boolean
  closeToTray: boolean
  autoUpdate: boolean
  restorePointBeforeApply: boolean
  holdTimerResolution: boolean
  standbyCleaner: boolean
  standbyThresholdMb: number
  freeMemoryThresholdMb: number
}

export interface Profile {
  id: string
  name: string
  createdAt: number
  tweaks: string[]
  gameMode?: Pick<GameModeSettings, 'profile' | 'custom' | 'pauseList' | 'exclusions'>
}

export interface SharePayload {
  v: 1
  name: string
  tweaks: string[]
  gameMode?: Profile['gameMode']
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'none' | 'error' | 'dev'
  version?: string
  progress?: number
  error?: string
  current: string
}

export interface ActivityEntry {
  at: number
  kind: 'apply' | 'revert' | 'boost' | 'gamemode' | 'profile' | 'system'
  text: string
  ok: boolean
}

export interface RunningProcess {
  exe: string
  pid: number
  path?: string
  windowed: boolean
}
