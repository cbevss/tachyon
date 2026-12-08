import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  ActivityEntry,
  AppSettings,
  ApplyResult,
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
}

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
  setTweaks(ids: string[], on: boolean): Promise<ApplyResult[]>
  rebootNeeded: boolean
  gm: { settings: GameModeSettings; status: GameModeStatus } | null
  patchGameMode(p: Partial<GameModeSettings>): Promise<void>
  settings: AppSettings | null
  patchSettings(p: Partial<AppSettings>): Promise<void>
  update: UpdateState | null
  setUpdate(u: UpdateState): void
  activity: ActivityEntry[]
  toasts: Toast[]
  toast(text: string, kind?: Toast['kind']): void
  confirm(o: ConfirmOpts): Promise<boolean>
  pendingConfirm: (ConfirmOpts & { resolve(v: boolean): void }) | null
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
  const [toasts, setToasts] = useState<Toast[]>([])
  const [pendingConfirm, setPendingConfirm] = useState<Ctx['pendingConfirm']>(null)
  const [maximized, setMaximized] = useState(false)
  const toastId = useRef(0)

  const toast = useCallback((text: string, kind: Toast['kind'] = 'ok') => {
    const id = ++toastId.current
    setToasts((t) => [...t.slice(-3), { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3800)
  }, [])

  const confirm = useCallback(
    (o: ConfirmOpts) =>
      new Promise<boolean>((resolve) =>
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
    const offs = [
      on<TweakView[]>('tweaks', setTweakList),
      on<LiveStats>('stats', pushStats),
      on<GameModeStatus>('gamemode', () => void refreshGm()),
      on<UpdateState>('update', setUpdate),
      on<ActivityEntry>('activity', (e) => setActivity((a) => [e, ...a].slice(0, 300))),
      on<{ page?: PageId; maximized?: boolean }>('navigate', (n) => {
        if (n.page) setPage(n.page)
        if (n.maximized !== undefined) setMaximized(n.maximized)
      })
    ]
    return () => offs.forEach((o) => o())
  }, [refreshGm, pushStats])

  const setTweaks = useCallback(
    async (ids: string[], turnOn: boolean) => {
      setBusy((b) => new Set([...b, ...ids]))
      try {
        const res = await (turnOn ? api.apply(ids) : api.revert(ids))
        const failed = res.filter((r) => !r.ok)
        const okIds = new Set(res.filter((r) => r.ok).map((r) => r.id))
        if (tweaks.some((t) => okIds.has(t.id) && t.reboot)) setRebootNeeded(true)
        if (failed.length === 1) {
          const t = tweaks.find((x) => x.id === failed[0].id)
          toast(`${t?.title ?? failed[0].id}: ${failed[0].error ?? 'failed'}`, 'error')
        } else if (failed.length > 1) toast(`${failed.length} changes failed. Open them to see why.`, 'error')
        else if (ids.length > 1) toast(`${turnOn ? 'Applied' : 'Reverted'} ${res.length} changes`)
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
    [tweaks, toast]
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

  const go = useCallback((p: PageId, f?: string) => {
    setPage(p)
    setFocus(f)
  }, [])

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
      gm,
      patchGameMode,
      settings,
      patchSettings,
      update,
      setUpdate,
      activity,
      toasts,
      toast,
      confirm,
      pendingConfirm,
      maximized
    }),
    [page, go, focus, sys, stats, history, tweaks, tweaksLoading, refreshTweaks, busy, setTweaks, rebootNeeded, gm, patchGameMode, settings, patchSettings, update, activity, toasts, toast, confirm, pendingConfirm, maximized]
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
