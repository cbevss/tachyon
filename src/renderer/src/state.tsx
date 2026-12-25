import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  ActivityEntry,
  AppSettings,
  ApplyResult,
  BoostProgress,
  GameModeSettings,
  GameModeStatus,
  LiveStats,
  SystemInfo,
  TweakView,
  UpdateState
} from '@shared/types'
import { api, on } from './bridge'

export type PageId = 'overview' | 'checkup' | 'optimize' | 'network' | 'debloat' | 'gamemode' | 'games' | 'boosts' | 'startup' | 'profiles' | 'settings'

export interface Toast {
  id: number
  text: string
  kind: 'ok' | 'error' | 'info'
}

export interface ConfirmOpts {
  title: string
  body: ReactNode
  confirm: string
  danger?: boolean
  /** A third choice between Cancel and the confirm button. With one, it is the suggested answer. */
  alt?: string
}

export type Answer = 'confirm' | 'alt' | 'cancel'

interface Ctx {
  page: PageId
  go(p: PageId, focus?: string): void
  focus?: string
  sys: SystemInfo | null
  stats: LiveStats | null
  /** Recent processor and memory load, in percent, oldest first. */
  history: { cpu: number[]; ram: number[] }
  tweaks: TweakView[]
  tweaksLoading: boolean
  refreshTweaks(): Promise<void>
  busy: Set<string>
  /** Turning on changes that are not recommended for this PC asks first. Returns [] when the user cancels. */
  setTweaks(ids: string[], on: boolean): Promise<ApplyResult[]>
  rebootNeeded: boolean
  /** Something other than an optimization needs a restart before it counts. */
  noteReboot(): void
  gm: { settings: GameModeSettings; status: GameModeStatus } | null
  patchGameMode(p: Partial<GameModeSettings>): Promise<void>
  settings: AppSettings | null
  patchSettings(p: Partial<AppSettings>): Promise<void>
  update: UpdateState | null
  setUpdate(u: UpdateState): void
  activity: ActivityEntry[]
  /** Boost-Ups that are running or have just ended. */
  boosts: BoostProgress[]
  /** The notice that anonymous results are shared still needs an answer. */
  sharingNotice: boolean
  answerSharing(on: boolean): Promise<void>
  toasts: Toast[]
  toast(text: string, kind?: Toast['kind']): void
  confirm(o: ConfirmOpts): Promise<boolean>
  /** Like confirm, with an optional third choice. */
  ask(o: ConfirmOpts): Promise<Answer>
  /** Shows the not-recommended warning for these changes when any need it. Returns the ids to go ahead with, or null to cancel. */
  checkAdvice(ids: string[]): Promise<string[] | null>
  pendingConfirm: (ConfirmOpts & { resolve(v: Answer): void }) | null
  maximized: boolean
}

const AppCtx = createContext<Ctx>(null as unknown as Ctx)
export const useApp = (): Ctx => useContext(AppCtx)

export function AppProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [page, setPage] = useState<PageId>('overview')
  const [focus, setFocus] = useState<string>()
  const [sys, setSys] = useState<SystemInfo | null>(null)
  const [stats, setStats] = useState<LiveStats | null>(null)
  const [history, setHistory] = useState<Ctx['history']>({ cpu: [], ram: [] })
  const pushStats = useCallback((s: LiveStats) => {
    setStats(s)
    setHistory((h) => ({ cpu: [...h.cpu, s.cpu].slice(-40), ram: [...h.ram, (s.ramUsed / s.ramTotal) * 100].slice(-40) }))
  }, [])
  const [tweaks, setTweakList] = useState<TweakView[]>([])
  const [tweaksLoading, setTweaksLoading] = useState(true)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [rebootNeeded, setRebootNeeded] = useState(false)
  const [gm, setGm] = useState<Ctx['gm']>(null)
  const [settings, setSettingsState] = useState<AppSettings | null>(null)
  const [update, setUpdate] = useState<UpdateState | null>(null)
  const [activity, setActivity] = useState<ActivityEntry[]>([])
  const [boosts, setBoosts] = useState<BoostProgress[]>([])
  const [sharingNotice, setSharingNotice] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [pendingConfirm, setPendingConfirm] = useState<Ctx['pendingConfirm']>(null)
  const [maximized, setMaximized] = useState(false)
  const toastId = useRef(0)

  const toast = useCallback((text: string, kind: Toast['kind'] = 'ok') => {
    const id = ++toastId.current
    setToasts((t) => [...t.slice(-3), { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3800)
  }, [])

  const ask = useCallback(
    (o: ConfirmOpts) =>
      new Promise<Answer>((resolve) =>
        setPendingConfirm({
          ...o,
          resolve: (v) => {
            setPendingConfirm(null)
            resolve(v)
          }
        })
      ),
    []
  )
  const confirm = useCallback((o: ConfirmOpts) => ask(o).then((a) => a === 'confirm'), [ask])

  const refreshTweaks = useCallback(async () => {
    setTweaksLoading(true)
    try {
      setTweakList(await api.tweaks(true))
    } finally {
      setTweaksLoading(false)
    }
  }, [])

  const refreshGm = useCallback(async () => setGm(await api.gameMode()), [])

  useEffect(() => {
    void api.systemInfo().then(setSys)
    void api.liveStats().then(pushStats)
    void api.tweaks().then((t) => {
      setTweakList(t)
      setTweaksLoading(false)
    })
    void refreshGm()
    void api.settings().then(setSettingsState)
    void api.updateState().then(setUpdate)
    void api.activity().then(setActivity)
    void api.boostProgress().then((l) => setBoosts((b) => (b.length ? b : l)))
    void api.sharing().then((s) => {
      setSharingNotice(s.notice)
      if (s.notice) void api.sharingNotice('shown')
    })
    const offs = [
      on<TweakView[]>('tweaks', (t) => {
        setTweakList(t)
        setTweaksLoading(false)
      }),
      on<LiveStats>('stats', pushStats),
      on<GameModeStatus>('gamemode', () => void refreshGm()),
      on<UpdateState>('update', setUpdate),
      on<BoostProgress>('boostProgress', (p) => {
        setBoosts((b) => (b.some((x) => x.key === p.key) ? b.map((x) => (x.key === p.key ? p : x)) : [...b, p]))
        // The result stays up for a moment, unless the same Boost-Up was started again.
        if (p.ended) setTimeout(() => setBoosts((b) => b.filter((x) => x.key !== p.key || x.since !== p.since)), 5000)
      }),
      on<ActivityEntry>('activity', (e) => setActivity((a) => [e, ...a].slice(0, 300))),
      on<{ page?: PageId; maximized?: boolean }>('navigate', (n) => {
        if (n.page) setPage(n.page)
        if (n.maximized !== undefined) setMaximized(n.maximized)
      })
    ]
    return () => offs.forEach((o) => o())
  }, [refreshGm, pushStats])

  const checkAdvice = useCallback(
    async (requested: string[]): Promise<string[] | null> => {
      let ids = requested
      const pending = (t: TweakView): boolean => ids.includes(t.id) && t.state !== 'applied' && t.state !== 'unsupported'
      // Dangerous changes always stop here first, whatever screen or preset asked for them.
      const dangerous = tweaks.filter((t) => pending(t) && t.risk === 'dangerous')
      if (dangerous.length) {
        const only = ids.length === dangerous.length
        const answer = await ask({
          title: dangerous.length === 1 ? 'This change is dangerous' : `${dangerous.length} of these changes are dangerous`,
          body: (
            <>
              {dangerous.map((t) => (
                <div key={t.id} className="advice-item danger">
                  <div className="advice-title">{t.title}</div>
                  <p>{t.warning}</p>
                  {t.advice.level === 'avoid' && t.advice.reason && <p className="muted">{t.advice.reason}</p>}
                  {t.reboot && <p className="muted">It takes effect, and stops having effect, only after a restart.</p>}
                </div>
              ))}
              <p className="muted">
                {only
                  ? 'Tachyon saves the current setting first, so you can turn this off again here.'
                  : `You are turning on ${ids.length} changes. Leave ${dangerous.length === 1 ? 'this one' : 'these'} out and turn on the other ${ids.length - dangerous.length}, or turn on everything.`}
              </p>
            </>
          ),
          confirm: dangerous.length === 1 ? 'Turn it on anyway' : 'Turn them on anyway',
          danger: true,
          alt: only ? undefined : dangerous.length === 1 ? 'Leave it out' : 'Leave them out'
        })
        if (answer === 'cancel') return null
        if (answer === 'alt') {
          const skip = new Set(dangerous.map((t) => t.id))
          ids = ids.filter((id) => !skip.has(id))
          if (!ids.length) return ids
        }
      }
      // The danger pop-up already carried the advice for those, so they are not asked about twice.
      const bad = tweaks.filter((t) => pending(t) && t.advice.level === 'avoid' && t.risk !== 'dangerous')
      if (!bad.length) return ids
      const one = ids.length === 1
      const answer = await ask({
        title: one ? 'Not recommended for this PC' : `${bad.length} of these ${bad.length === 1 ? 'is' : 'are'} not recommended for this PC`,
        body: (
          <>
            {bad.map((t) => (
              <div key={t.id} className="advice-item">
                <div className="advice-title">{t.title}</div>
                <p>{t.advice.reason}</p>
                {t.warning && <p className="muted">{t.warning}</p>}
              </div>
            ))}
            <p className="muted">{one ? 'You can still turn it on, and turn it off again later.' : `You are turning on ${ids.length} changes. Skip ${bad.length === 1 ? 'this one' : 'these'} and turn on the other ${ids.length - bad.length}, or turn on everything.`}</p>
          </>
        ),
        confirm: 'Proceed anyway',
        danger: true,
        alt: one ? undefined : bad.length === 1 ? 'Skip it' : 'Skip them'
      })
      if (answer === 'cancel') return null
      if (answer === 'confirm') return ids
      const skip = new Set(bad.map((t) => t.id))
      return ids.filter((id) => !skip.has(id))
    },
    [tweaks, ask]
  )

  const setTweaks = useCallback(
    async (requested: string[], turnOn: boolean) => {
      let ids = requested
      if (turnOn) {
        const checked = await checkAdvice(requested)
        if (!checked || !checked.length) return []
        ids = checked
      }
      setBusy((b) => new Set([...b, ...ids]))
      try {
        const res = await (turnOn ? api.apply(ids) : api.revert(ids))
        const failed = res.filter((r) => !r.ok)
        const native = res.filter((r) => r.native)
        const okIds = new Set(res.filter((r) => r.ok).map((r) => r.id))
        if (tweaks.some((t) => okIds.has(t.id) && t.reboot)) setRebootNeeded(true)
        if (failed.length === 1) {
          const t = tweaks.find((x) => x.id === failed[0].id)
          toast(`${t?.title ?? failed[0].id}: ${failed[0].error ?? 'failed'}`, 'error')
        } else if (failed.length > 1) toast(`${failed.length} changes failed. Open them to see why.`, 'error')
        else if (native.length && ids.length === 1) toast('Windows has this on by itself, so there is nothing to turn off', 'info')
        else if (ids.length > 1) toast(`${turnOn ? 'Applied' : 'Reverted'} ${res.length - native.length} changes${native.length ? `. ${native.length} ${native.length === 1 ? 'is' : 'are'} on in Windows by default` : ''}`)
        return res
      } catch (e) {
        toast((e as Error).message, 'error')
        return []
      } finally {
        setBusy((b) => {
          const n = new Set(b)
          ids.forEach((i) => n.delete(i))
          return n
        })
      }
    },
    [tweaks, toast, checkAdvice]
  )

  const patchGameMode = useCallback(
    async (p: Partial<GameModeSettings>) => {
      setGm((g) => (g ? { ...g, settings: { ...g.settings, ...p } } : g))
      const s = await api.setGameMode(p)
      setGm((g) => (g ? { ...g, settings: s } : g))
    },
    []
  )

  const patchSettings = useCallback(
    async (p: Partial<AppSettings>) => {
      setSettingsState((s) => (s ? { ...s, ...p } : s))
      try {
        setSettingsState(await api.setSettings(p))
      } catch (e) {
        toast((e as Error).message, 'error')
        setSettingsState(await api.settings())
      }
    },
    [toast]
  )

  const answerSharing = useCallback(
    async (on: boolean) => {
      setSharingNotice(false)
      if (on) await api.sharingNotice('answered')
      else await patchSettings({ shareResults: false })
    },
    [patchSettings]
  )

  const go = useCallback((p: PageId, f?: string) => {
    setPage(p)
    setFocus(f)
  }, [])

  const noteReboot = useCallback(() => setRebootNeeded(true), [])

  const value = useMemo<Ctx>(
    () => ({
      page,
      go,
      focus,
      sys,
      stats,
      history,
      tweaks,
      tweaksLoading,
      refreshTweaks,
      busy,
      setTweaks,
      rebootNeeded,
      noteReboot,
      gm,
      patchGameMode,
      settings,
      patchSettings,
      update,
      setUpdate,
      activity,
      boosts,
      sharingNotice,
      answerSharing,
      toasts,
      toast,
      confirm,
      ask,
      checkAdvice,
      pendingConfirm,
      maximized
    }),
    [page, go, focus, sys, stats, history, tweaks, tweaksLoading, refreshTweaks, busy, setTweaks, rebootNeeded, noteReboot, gm, patchGameMode, settings, patchSettings, update, activity, boosts, sharingNotice, answerSharing, toasts, toast, confirm, ask, checkAdvice, pendingConfirm, maximized]
  )
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
}

/* ---------------- formatting ---------------- */

export function fmtBytes(n: number | undefined): string {
  if (n === undefined) return '–'
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`
  return `${Math.max(0, Math.round(n / 1024))} KB`
}

export function ago(t: number | undefined): string {
  if (!t) return 'Never'
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 45) return 'Just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`
  const d = Math.round(s / 86_400)
  return d === 1 ? 'Yesterday' : `${d} days ago`
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}
