// Types shared by the main process, preload bridge and renderer.

export type CategoryId =
  | 'power'
  | 'latency'
  | 'input'
  | 'devices'
  | 'apps'
  | 'network'
  | 'graphics'
  | 'memory'
  | 'services'
  | 'privacy'
  | 'visuals'
  | 'updates'
  | 'debloat'
  | 'features'
  | 'security'

export interface CategoryInfo {
  id: CategoryId
  title: string
  blurb: string
}

export type Impact = 1 | 2 | 3
/** 'dangerous' changes can cost security, stability or hardware health, and are never turned on without their own warning. */
export type Risk = 'safe' | 'moderate' | 'advanced' | 'dangerous'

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

/** How well a change fits this PC, worked out from its hardware and Windows setup. */
export interface Advice {
  level: 'recommended' | 'neutral' | 'avoid'
  /** Why, in a sentence. Always present for 'avoid'. */
  reason?: string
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
  advice: Advice
  /** Added by the update the user is on now, so it was not there to turn on before. */
  isNew?: boolean
  /** On because Windows or a driver set it, not Tachyon. It cannot be turned off here. */
  locked?: boolean
}

export interface ApplyResult {
  id: string
  ok: boolean
  state: TweakState
  error?: string
  /** A revert found the setting still on with nothing of Tachyon's left to undo. */
  native?: boolean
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
  /** Stop the PC and screen sleeping while the game runs. */
  keepAwake: boolean
  /** Also put lowered background apps in Windows efficiency mode. */
  efficiency: boolean
  /** On processors with two kinds of cores, keep the game on the fast ones. */
  preferPCores: boolean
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

export type Launcher = 'steam' | 'epic' | 'riot' | 'battlenet' | 'ea' | 'ubisoft' | 'gog' | 'xbox' | 'rockstar' | 'fivem' | 'roblox' | 'custom' | 'other'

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
  /** Windows marks the game's packets as Expedited Forwarding (DSCP 46). */
  netPriority: boolean
  /** Starts the game on the classic Windows memory allocator instead of the segment heap. */
  classicHeap: boolean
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
  /** Shown before it runs, for a task that does more than tidy up. */
  warning?: string
  /** Only ever run by hand: not offered in a Boost-Up, where a schedule could start it. */
  solo?: boolean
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

export interface BoostStep {
  id: string
  title: string
  /** Expected time, in ms. */
  expected: number
  /** How far a run usually lands from that, as a share of it. */
  spread: number
  /** Earlier times on this PC, in ms. */
  past: number[]
  /** How long it took, once it is done. */
  took?: number
}

/** A Boost-Up that is running, or has just ended. */
export interface BoostProgress {
  /** The routine's id, or task:<id> for a single task. */
  key: string
  title: string
  since: number
  steps: BoostStep[]
  /** Which step is running, and since when. */
  at: number
  stepSince: number
  /** Started by a schedule or a game, not by hand. */
  background: boolean
  ended?: { at: number; failed: number }
}

/* ---------------- Startup apps ---------------- */

export interface StartupItem {
  id: string
  name: string
  command: string
  location: string
  /** An app in the places Task Manager shows, a scheduled task that runs at sign-in or boot, or a background service. */
  kind: 'app' | 'task' | 'service'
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
  /** Dedicated memory of the largest graphics card, in GB. 0 when unknown. */
  vramGb: number
  /** What Windows is installed on. */
  systemDisk: 'SSD' | 'HDD' | 'Unknown'
  win11: boolean
  /** Windows Insider Preview build. */
  insider: boolean
  /** Joined to a work or school domain. */
  managed: boolean
  hasBattery: boolean
  /** Desktop or Documents live inside the OneDrive folder. */
  oneDriveFolders: boolean
  /** Real printers installed (PDF and XPS writers are not counted). */
  printers: number
  /** The Xbox app or Game Pass is installed. */
  xboxApp: boolean
  bluetooth: boolean
  virtualMachine: boolean
}

export interface LiveStats {
  cpu: number
  ramUsed: number
  ramTotal: number
  standby?: number
  uptime: number
  timerResolutionMs?: number
  /** Graphics cards that report a temperature, hottest-working first. */
  gpus?: { name: string; tempC: number; fanRpm: number }[]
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
  /** Electron accelerator, such as Ctrl+Shift+G. Empty when off. */
  hotkeyGameMode: string
  hotkeyBoost: string
  /** Record ping, jitter and loss while Game Mode runs. */
  matchPing: boolean
  /** Server or region host pinged during games. */
  matchPingTarget: string
  /** Send anonymous timings and results, so estimates and fixes get better for everyone. */
  shareResults: boolean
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

/* ---------------- Network ---------------- */

export interface NetRegion {
  id: string
  title: string
  /** Game regions this endpoint is a stand-in for. */
  area: string
  host: string
}

/** Round-trip times in ms; null marks a probe that got no answer. */
export type PingSamples = (number | null)[]

export interface PingStats {
  sent: number
  received: number
  /** Percent of probes with no answer. */
  loss: number
  min?: number
  avg?: number
  max?: number
  /** Mean change between consecutive answers, in ms. */
  jitter?: number
}

export interface RegionResult extends PingStats {
  id: string
}

export interface TraceHop {
  hop: number
  address?: string
  /** Round-trip times of the probes that came back, in ms. */
  times: number[]
  private: boolean
}

export interface TraceResult {
  target: string
  address: string
  reached: boolean
  hops: TraceHop[]
}

export interface DnsProvider {
  id: string
  title: string
  servers: string[]
  /** What it refuses to look up. Such a DNS is a choice, not simply a faster one. */
  blocks?: string
}

export interface DnsResult {
  id: string
  title: string
  servers: string[]
  blocks?: string
  /** Median lookup time in ms. */
  median?: number
  failed: number
  total: number
  current?: boolean
}

export type ConnectionType = 'ethernet' | 'wifi' | 'other' | 'none'

/** The adapter Windows routes internet traffic through, and its Wi-Fi details when it is Wi-Fi. */
export interface ConnectionInfo {
  type: ConnectionType
  /** Adapter name, such as "Ethernet" or "Wi-Fi". */
  name: string
  /** Driver description, such as "Intel(R) Ethernet Controller I225-V". */
  description: string
  /** As Windows reports it, such as "1 Gbps". */
  linkSpeed: string
  ssid?: string
  /** Signal quality, 0-100 %. */
  signal?: number
  channel?: number
  band?: string
  radio?: string
  rxMbps?: number
  txMbps?: number
}

export interface NetworkState {
  /** DNS provider Tachyon switched to, when it has. */
  dnsProvider?: string
  connection?: ConnectionInfo
}

export interface MonitorSample {
  target: string
  at: number
  ms: number | null
}

export interface GameConnection {
  address: string
  port: number
  exe: string
}

/* ---------------- Debloat ---------------- */

export interface BloatApp {
  id: string
  title: string
  description: string
  /** Picked by default when choosing what to remove. */
  recommended: boolean
  /** Shown before removal when the app does something people may rely on. */
  caution?: string
}

export interface BloatView extends BloatApp {
  installed: boolean
  /** Tachyon removed it, so it can offer to bring it back. */
  removedAt?: number
}

export interface BloatResult {
  id: string
  ok: boolean
  error?: string
  /** For reinstall: whether Windows still had the files, or the Store had to be opened. */
  via?: 'local' | 'store' | 'web'
}

export interface BloatTestPhase extends PingStats {
  mbps?: number
}

export interface BloatTestResult {
  idle: PingStats
  download: BloatTestPhase
  upload: BloatTestPhase
  /** Extra delay under load, in ms: the worse of download and upload. */
  added?: number
  grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F' | '?'
}

export interface MatchPing extends PingStats {
  at: number
  game: string
  target: string
  minutes: number
  /** Probes more than 50 ms above the median. */
  spikes: number
}

/* ---------------- Checkup ---------------- */

export type CheckStatus = 'ok' | 'warn' | 'info'

export type CheckFix =
  | { kind: 'tweaks'; label: string; ids: string[] }
  | { kind: 'refresh'; label: string; device: string; hz: number }
  | { kind: 'page'; label: string; page: string; focus?: string }
  | { kind: 'link'; label: string; url: string }
  | { kind: 'restart'; label: string }
  | { kind: 'priority'; label: string; exes: string[] }
  /** Something the deep scan can put right itself. The steps stay in the main process; the page only sends the finding's id. */
  | { kind: 'repair'; label: string; undoable: boolean; restart?: boolean; confirm?: RepairConfirm }
  /** Turn off changes made with Tachyon that cause the finding. */
  | { kind: 'untweak'; label: string; ids: string[] }
  /** Open a page of Windows Settings. */
  | { kind: 'settings'; label: string; uri: string }
  | { kind: 'boost'; label: string; id: string; confirm?: RepairConfirm }

/** Shown before a fix that could cost the user something. */
export interface RepairConfirm {
  title: string
  body: string
  confirm: string
}

export interface CheckItem {
  id: string
  title: string
  status: CheckStatus
  detail: string
  fix?: CheckFix
  area?: ScanArea
  /** The readings behind the finding, one per line. */
  evidence?: string[]
  /** What to do by hand, in order, when Tachyon cannot do it. */
  steps?: string[]
  /** Not something the usual tools or guides look at. */
  rare?: boolean
  /** Failing hardware or data at risk: shown first. */
  urgent?: boolean
  /** Dealt with since the scan, now or from the next restart on. */
  fixed?: 'now' | 'restart'
}

export type ScanArea = 'stability' | 'processor' | 'memory' | 'graphics' | 'devices' | 'storage' | 'network' | 'windows'

/** A number the deep scan measured on this PC. */
export interface ScanMeasure {
  id: string
  label: string
  value: string
  /** What a healthy PC shows, in a few words. */
  normal: string
  status: CheckStatus
}

export interface ScanReport {
  at: number
  seconds: number
  /** How many separate things were looked at. */
  checks: number
  items: CheckItem[]
  measures: ScanMeasure[]
  /** Parts that could not be read, with the reason. Never counted as fine. */
  skipped: { title: string; why: string }[]
  /** Something that made the timed tests less exact. */
  note?: string
  /** False for a report read back from disk: its fixes need a fresh scan. */
  live: boolean
}

export interface ScanProgress {
  /** Parts finished and in total. */
  done: number
  total: number
  /** What is being read now. */
  now: string
  /** Measuring needs the PC left alone. */
  measuring: boolean
}

/** What the Checkup page shows: the last report, a scan in progress, and the fixes made so far. */
export interface ScanState {
  report: ScanReport | null
  progress: ScanProgress | null
  repairs: RepairRecord[]
}

/** A fix the deep scan made, kept so it can be undone. */
export interface RepairRecord {
  id: string
  title: string
  at: number
  restart?: boolean
}

export interface DisplayFact {
  device: string
  name: string
  width: number
  height: number
  hz: number
  maxHz: number
}

export interface MemoryFact {
  /** Current speed in MT/s. */
  configured: number
  /** Speed the module reports in its standard (JEDEC) profile. */
  rated: number
  /** 26 DDR4, 34 DDR5, 0 unknown. */
  type: number
  capacityGb: number
}

export interface GpuFact {
  name: string
  driverVersion: string
  /** ISO date. */
  driverDate?: string
  /** Largest memory window Windows gave the card, in MB. 256 or less means Resizable BAR is off. */
  barMb?: number
}

/** Raw readings the checkup is judged on. */
export interface ControllerFact {
  name: string
  bluetooth: boolean
}

export interface CheckupFacts {
  displays: DisplayFact[]
  memory: MemoryFact[]
  gpus: GpuFact[]
  hvci: boolean
  systemDiskType: 'SSD' | 'HDD' | 'Unknown'
  systemFreeGb: number
  systemSizeGb: number
  rebootPending: boolean
  connection: ConnectionInfo
  controllers: ControllerFact[]
  startupEnabled: number
  /** Switched off by hand; Windows has it on by default. */
  gameModeOff?: boolean
  /** Game Bar keeps recording in the background; Windows has this off by default. */
  recording?: boolean
  uptimeDays: number
  /** Processes another tool pinned to high (3) or realtime (4) CPU priority. */
  forcedPriority?: { exe: string; cls: number }[]
}
