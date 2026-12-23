// Game Mode: watches for games, then raises the game, lowers or pauses background apps,
// switches the power plan and holds the timer resolution. Everything it changes is
// recorded (and persisted, so a crash can be cleaned up next launch) and undone when
// the game closes.
import { EventEmitter } from 'node:events'
import { basename } from 'node:path'
import type { BackgroundAction, GameModeActions, GameModeSettings, GameModeStatus } from '@shared/types'
import { actionsFor } from '@shared/catalog-meta'
import * as native from './native'
import { ps, psq } from './ps'
import { HIGH_PLAN, TACHYON_PLAN, ULTIMATE_PLAN } from './tweaks/catalog'
import { KNOWN_GAME_EXES } from './games'

/** Never touched, whatever the user's lists say. */
export const PROTECTED = new Set([
  'system', 'registry', 'idle', 'memory compression', 'secure system', 'smss.exe', 'csrss.exe', 'wininit.exe',
  'winlogon.exe', 'services.exe', 'lsass.exe', 'lsaiso.exe', 'svchost.exe', 'dwm.exe', 'explorer.exe',
  'fontdrvhost.exe', 'audiodg.exe', 'sihost.exe', 'ctfmon.exe', 'taskhostw.exe', 'runtimebroker.exe',
  'shellexperiencehost.exe', 'startmenuexperiencehost.exe', 'textinputhost.exe', 'searchindexer.exe',
  'securityhealthservice.exe', 'securityhealthsystray.exe', 'msmpeng.exe', 'nissrv.exe', 'mpdefendercoreservice.exe',
  'smartscreen.exe', 'conhost.exe', 'dllhost.exe', 'wudfhost.exe', 'spoolsv.exe', 'applicationframehost.exe',
  'systemsettings.exe', 'lockapp.exe', 'logonui.exe', 'userinit.exe', 'wmiprvse.exe', 'dashost.exe',
  'vgc.exe', 'vgtray.exe', 'vgm.exe', 'easyanticheat.exe', 'easyanticheat_eos.exe', 'beservice.exe', 'beservice_x64.exe',
  'faceit.exe', 'faceitservice.exe', 'eaanticheat.gameservice.exe', 'gameguard.des', 'ricochet.exe',
  'tachyon.exe', 'electron.exe', 'powershell.exe', 'pwsh.exe', 'cmd.exe', 'windowsterminal.exe', 'openconsole.exe',
  'nvcontainer.exe', 'nvdisplay.container.exe', 'atiesrxx.exe', 'atieclxx.exe', 'amdfendrsr.exe',
  'lghub.exe', 'lghub_agent.exe', 'lghub_system_tray.exe', 'icue.exe', 'steelseriesgg.exe', 'steelseriesengine.exe',
  'razer synapse service.exe', 'razercentralservice.exe', 'rzsynapse.exe', 'autohotkey.exe', 'autohotkey64.exe',
  'autohotkeyu64.exe', 'msedgewebview2.exe', 'searchhost.exe', 'gamebar.exe', 'gamebarftserver.exe', 'gameinputsvc.exe', 'xboxpcappft.exe'
])

const PAUSABLE_SERVICES = ['wuauserv', 'BITS', 'DoSvc', 'WSearch', 'SysMain', 'UsoSvc']

export interface GameRef {
  name: string
  exe: string
  pid: number
}

export interface GameSource {
  /** Lower-case full exe paths of known games (with Game Mode trigger on). */
  exePaths(): Set<string>
  /** Lower-case install folders of known games. */
  installDirs(): string[]
  nameFor(path: string): string | undefined
  /** Lower-case exe paths whose trigger the user turned off. */
  disabled(): Set<string>
}

interface Touched {
  pid: number
  exe: string
  action: BackgroundAction
  prevPriority?: number
  /** Put in efficiency mode as well as lowered. */
  eco?: boolean
}

export interface Session {
  game?: GameRef
  manual: boolean
  since: number
  prevPlan?: string
  touched: Touched[]
  services: string[]
  timer: boolean
  gamePrevPriority?: number
  /** The game was told to prefer the fast cores. */
  pinned?: boolean
  awake?: boolean
}

const HELPER_RE = /(crash|report|helper|launcher|easyanticheat|beservice|battleye|webhelper|unitycrashhandler|cefprocess|bootstrap)/i

export class GameMode extends EventEmitter {
  private timer: NodeJS.Timeout | null = null
  private paths = new Map<number, string | null>()
  private session: Session | null = null
  private missing = 0
  private userResumed = new Set<string>()
  private busy = false
  /** Games the user stopped Game Mode for by hand: not picked up again until they exit. */
  private dismissed = new Set<number>()

  constructor(
    private getSettings: () => GameModeSettings,
    private games: GameSource,
    private persist: (s: Session | null) => void,
    private onActivate: (game?: GameRef) => void
  ) {
    super()
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.tick(), 2000)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  status(): GameModeStatus {
    const s = this.session
    return {
      active: !!s,
      manual: s?.manual ?? false,
      game: s?.game ? { name: s.game.name, exe: s.game.exe, pid: s.game.pid, since: s.since } : undefined,
      touched: (s?.touched ?? []).map((t) => ({ exe: t.exe, pid: t.pid, action: t.action })),
      pausedServices: s?.services ?? [],
      timerResolutionMs: s?.timer ? native.queryTimerResolution()?.currentMs : undefined
    }
  }

  private pathOf(pid: number): string | null {
    if (!this.paths.has(pid)) this.paths.set(pid, native.processPath(pid)?.toLowerCase() ?? null)
    return this.paths.get(pid) ?? null
  }

  /** Finds a running game, if any. */
  detect(procs = native.listProcesses()): GameRef | undefined {
    const settings = this.getSettings()
    const custom = new Set(settings.customGames.map((x) => x.toLowerCase()))
    const known = this.games.exePaths()
    const dirs = this.games.installDirs()
    const disabled = this.games.disabled()
    const live = new Set(procs.map((p) => p.pid))
    for (const pid of this.paths.keys()) if (!live.has(pid)) this.paths.delete(pid)
    for (const pid of this.dismissed) if (!live.has(pid)) this.dismissed.delete(pid)

    for (const p of procs) {
      const exe = p.exe.toLowerCase()
      if (PROTECTED.has(exe) || this.dismissed.has(p.pid)) continue
      const byName = KNOWN_GAME_EXES.has(exe) || custom.has(exe)
      let path: string | null = null
      if (!byName) {
        // Only resolve paths for processes that could plausibly be games.
        path = this.pathOf(p.pid)
        if (!path) continue
        if (path.startsWith('c:\\windows\\')) continue
        if (custom.has(path)) {
          return { name: basename(path, '.exe'), exe: p.exe, pid: p.pid }
        }
        if (!known.has(path) && !(dirs.some((d) => path!.startsWith(d + '\\')) && !HELPER_RE.test(exe))) continue
      } else {
        path = this.pathOf(p.pid)
      }
      if (path && disabled.has(path)) continue
      return { name: (path && this.games.nameFor(path)) || basename(p.exe, '.exe'), exe: p.exe, pid: p.pid }
    }
    return undefined
  }

  private async tick(): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      const settings = this.getSettings()
      const procs = native.listProcesses()
      if (this.session) {
        if (this.session.manual) {
          this.watchForeground()
          return
        }
        const alive = procs.some((p) => p.pid === this.session!.game?.pid)
        if (alive) {
          this.missing = 0
          this.watchForeground()
          return
        }
        // The game may have restarted under a new pid (launcher hand-off); keep the session if so.
        const again = this.detect(procs)
        if (again) {
          this.session.game = again
          this.raiseGame(again.pid)
          this.persist(this.session)
          this.emit('status', this.status())
          return
        }
        if (++this.missing >= 2) await this.deactivate('game-closed')
        return
      }
      if (!settings.enabled) return
      const game = this.detect(procs)
      if (game) await this.activate(game, false)
    } catch (e) {
      this.emit('error', e)
    } finally {
      this.busy = false
    }
  }

  /** If the user switches to an app Game Mode paused, wake it and leave it alone. */
  private watchForeground(): void {
    const s = this.session
    if (!s) return
    const fg = native.foregroundPid()
    if (!fg) return
    const hit = s.touched.find((t) => t.pid === fg && t.action === 'suspend')
    if (!hit) return
    for (const t of s.touched.filter((x) => x.exe === hit.exe && x.action === 'suspend')) native.resumeProcess(t.pid)
    s.touched = s.touched.filter((x) => !(x.exe === hit.exe && x.action === 'suspend'))
    this.userResumed.add(hit.exe)
    this.persist(s)
    this.emit('status', this.status())
  }

  private raiseGame(pid: number): void {
    const a = actionsFor(this.getSettings())
    if (!this.session) return
    if (a.gamePriority) {
      this.session.gamePrevPriority = native.getPriority(pid)
      // Above normal is as far as this goes. At high priority a game that fills every core can
      // starve input, audio and driver threads until the whole PC stops responding.
      native.setPriority(pid, native.PRIORITY.aboveNormal)
    }
    if (a.preferPCores) {
      // A preference, not a hard limit: Windows still spills onto the other cores when these are full.
      const fast = native.performanceCpuSets()
      this.session.pinned = !!fast && native.setCpuSets(pid, fast)
    }
  }

  async activate(game: GameRef | undefined, manual: boolean): Promise<void> {
    if (this.session) return
    const settings = this.getSettings()
    const a: GameModeActions = actionsFor(settings)
    const s: Session = { game, manual, since: Date.now(), touched: [], services: [], timer: false }
    this.session = s
    this.missing = 0
    this.userResumed.clear()

    this.persist(s)
    // One failing step must not leave a half-started session behind: log it and carry on.
    const step = (name: string, fn: () => void): void => {
      try {
        fn()
      } catch (e) {
        this.emit('warning', `${name}: ${(e as Error).message}`)
      }
    }
    if (game) step('Raise game priority', () => this.raiseGame(game.pid))
    if (a.timerResolution)
      step('Timer resolution', () => {
        native.holdTimerResolution(true)
        s.timer = true
      })
    if (a.keepAwake)
      step('Keep the PC awake', () => {
        native.keepAwake(true)
        s.awake = true
      })
    this.persist(s)

    const tasks: Promise<unknown>[] = []
    if (a.powerPlan) tasks.push(this.switchPlan().then((p) => (s.prevPlan = p)).catch(() => undefined))
    if (a.pauseServices) tasks.push(this.pauseServices().then((list) => (s.services = list)).catch(() => undefined))
    if (a.flushDns) tasks.push(ps.run('Clear-DnsClientCache -ErrorAction SilentlyContinue; return $true').catch(() => undefined))
    if (a.purgeStandby) step('Free standby memory', () => native.purgeStandbyList())
    if (a.background !== 'none') step('Background apps', () => this.handleBackground(a, game))
    await Promise.all(tasks)
    this.persist(s)
    this.emit('status', this.status())
    this.emit('activated', game)
    this.onActivate(game)
  }

  private handleBackground(a: GameModeActions, game: GameRef | undefined): void {
    const s = this.session!
    const settings = this.getSettings()
    const excl = new Set(settings.exclusions.map((x) => x.toLowerCase()))
    const pause = new Set(settings.pauseList.map((x) => x.toLowerCase()))
    const procs = native.listProcesses()
    const gameTree = new Set<number>()
    if (game) {
      gameTree.add(game.pid)
      // Children of the game (and their children) stay untouched.
      let grew = true
      while (grew) {
        grew = false
        for (const p of procs) if (!gameTree.has(p.pid) && gameTree.has(p.ppid)) (gameTree.add(p.pid), (grew = true))
      }
    }
    const mySession = native.sessionOf(process.pid)
    const windowed = a.aggressive ? native.windowedPids() : new Set<number>()
    const gameExe = game?.exe.toLowerCase()
    for (const p of procs) {
      const exe = p.exe.toLowerCase()
      if (p.pid === process.pid || gameTree.has(p.pid) || exe === gameExe) continue
      if (PROTECTED.has(exe) || excl.has(exe) || KNOWN_GAME_EXES.has(exe)) continue
      if (!pause.has(exe) && !(a.aggressive && windowed.has(p.pid))) continue
      if (native.sessionOf(p.pid) !== mySession) continue
      if (a.aggressive && !pause.has(exe)) {
        const path = this.pathOf(p.pid)
        if (!path || path.startsWith('c:\\windows\\')) continue
      }
      const t: Touched = { pid: p.pid, exe, action: a.background }
      let ok = false
      if (a.background === 'lower') {
        t.prevPriority = native.getPriority(p.pid)
        ok = native.setPriority(p.pid, native.PRIORITY.belowNormal)
        if (ok && a.efficiency) t.eco = native.setEfficiencyMode(p.pid, true)
      } else if (a.background === 'suspend') ok = native.suspendProcess(p.pid)
      else if (a.background === 'close') ok = native.terminateProcess(p.pid)
      if (ok) s.touched.push(t)
    }
  }

  private async switchPlan(): Promise<string | undefined> {
    return ps.run<string | null>(String.raw`
      $prev = Get-ActiveSchemeGuid
      $all = Get-SchemeGuids
      $target = $null
      foreach ($g in @('${TACHYON_PLAN}', '${ULTIMATE_PLAN}', '${HIGH_PLAN}')) { if ($all -contains $g) { $target = $g; break } }
      if ($null -eq $target -or $target -eq $prev) { return $null }
      Assert-Native 'powercfg.exe' @('/setactive', $target) | Out-Null
      Write-Reg 'HKCU\Software\Tachyon' 'GameModePrevPlan' 'String' $prev
      Write-Reg 'HKCU\Software\Tachyon' 'GameModeOwner' 'DWord' ${process.pid}
      return $prev`).then((r) => r ?? undefined)
  }

  private async pauseServices(): Promise<string[]> {
    const r = await ps.run<string[] | string | null>(String.raw`
      $stopped = @()
      foreach ($n in ${psq(PAUSABLE_SERVICES)}) {
        $s = Get-Service -Name $n -ErrorAction SilentlyContinue
        if ($s -and $s.Status -eq 'Running' -and $s.CanStop) {
          try { Stop-Service -Name $n -Force -ErrorAction Stop; $stopped += $n } catch {}
        }
      }
      return ,$stopped`)
    return Array.isArray(r) ? r : r ? [r] : []
  }

  /** reason 'user' also keeps the running game from starting Game Mode again until it exits. */
  async deactivate(reason: 'user' | 'game-closed' | 'quit' = 'user'): Promise<void> {
    const s = this.session
    if (!s) return
    if (reason === 'user' && s.game) this.dismissed.add(s.game.pid)
    if (reason === 'quit') this.stop()
    this.session = null
    this.persist(null)
    await restoreSession(s)
    this.emit('status', this.status())
    this.emit('deactivated', s.game, reason)
  }

  /** The user changed power plans themselves mid-game: leave their choice alone when the game ends. */
  forgetPlan(): void {
    if (!this.session?.prevPlan) return
    this.session.prevPlan = undefined
    this.persist(this.session)
  }

  /** Starting by hand overrides an earlier stop. */
  clearDismissed(): void {
    this.dismissed.clear()
  }

  isActive(): boolean {
    return !!this.session
  }
}

/** Undoes everything a session changed. Safe to call with a session loaded from disk after a crash. */
export async function restoreSession(s: Session): Promise<void> {
  for (const t of s.touched) {
    if (t.action === 'suspend') native.resumeProcess(t.pid)
    else if (t.action === 'lower') native.setPriority(t.pid, t.prevPriority ?? native.PRIORITY.normal)
    if (t.eco) native.setEfficiencyMode(t.pid, false)
  }
  if (s.game && s.pinned) native.setCpuSets(s.game.pid, null)
  if (s.awake) native.keepAwake(false)
  if (s.game && s.gamePrevPriority) native.setPriority(s.game.pid, s.gamePrevPriority)
  if (s.timer && !keepTimer) native.holdTimerResolution(false)
  const jobs: Promise<unknown>[] = []
  // Always clear the marker, so power settings are read from the active plan again.
  jobs.push(
    ps
      .run(
        String.raw`Remove-Reg 'HKCU\Software\Tachyon' 'GameModePrevPlan'; Remove-Reg 'HKCU\Software\Tachyon' 'GameModeOwner'
        $p = ${psq(s.prevPlan ?? '')}
        if ($p -and (Get-SchemeGuids) -contains $p) { Assert-Native 'powercfg.exe' @('/setactive', $p) | Out-Null }
        return $true`
      )
      .catch(() => undefined)
  )
  if (s.services.length) {
    jobs.push(
      ps.run(`foreach ($n in ${psq(s.services)}) { Start-Service -Name $n -ErrorAction SilentlyContinue }; return $true`).catch(() => undefined)
    )
  }
  await Promise.all(jobs)
}

let keepTimer = false
/** When the user holds the timer resolution globally, Game Mode must not release it. */
export function setKeepTimer(v: boolean): void {
  keepTimer = v
}
