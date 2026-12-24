// Collects anonymous results and sends them once a day at most. Everything that leaves the PC is
// built in this file, from fixed ids and numbers: no names, paths, messages or anything typed in.
import type { SystemInfo } from '@shared/types'
import type { PcGroup, Report, SharingState } from '@shared/sharing'
import type { TimedStep } from './boost-runs'

export interface SharingStore {
  /** When the notice first appeared, and whether it was answered. Nothing is sent before that. */
  noticeAt?: number
  answered?: boolean
  queue: Pick<Report, 'boosts' | 'changes' | 'repairs'>
  last?: { at: number; report: Report }
  /** Middle times of similar PCs, sent back by the server. */
  typical?: { at: number; ms: Record<string, number> }
}
export const EMPTY_SHARING: SharingStore = { queue: { boosts: [], changes: [], repairs: [] } }

export interface SharingDeps {
  store: { get(): SharingStore; update(fn: (s: SharingStore) => void): SharingStore }
  server: { url: string; key: string }
  enabled(): boolean
  version: string
  system(): Promise<SystemInfo | null>
  /** Ids the app knows. Anything else is dropped, whatever put it there. */
  known: { boosts: Set<string>; changes: Set<string> }
  fetch(url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>
  now?(): number
}

const DAY = 86_400_000
const MOST = { boosts: 60, changes: 300, repairs: 40 }
/** Someone who leaves the notice open has seen it; after a day that counts as fine by them. */
const NOTICE_WAIT = DAY

/** Two digits are plenty for an average, and make a time useless for recognising a PC. */
export const roughly = (ms: number): number => {
  if (!(ms >= 1)) return 1
  const step = 10 ** Math.max(0, Math.floor(Math.log10(ms)) - 1)
  return Math.round(ms / step) * step
}

export function pcGroup(s: SystemInfo): PcGroup {
  const vendors = ['nvidia', 'amd', 'intel'] as const
  return {
    disk: s.systemDisk,
    cores: s.cores <= 4 ? '1-4' : s.cores <= 8 ? '5-8' : s.cores <= 16 ? '9-16' : '17+',
    ram: s.ramGb <= 8 ? '0-8' : s.ramGb <= 16 ? '9-16' : s.ramGb <= 32 ? '17-32' : '33+',
    gpu: vendors.find((v) => s.gpuVendors.includes(v)) ?? 'other',
    laptop: s.isLaptop,
    win: s.win11 ? 11 : 10
  }
}

export class Sharing {
  private now: () => number
  private sending: Promise<void> | null = null
  constructor(private d: SharingDeps) {
    this.now = d.now ?? Date.now
  }

  private get available(): boolean {
    return !!this.d.server.url && !!this.d.server.key
  }

  /** Results are only kept while sharing is on. */
  private add(fn: (q: SharingStore['queue']) => void): void {
    if (!this.available || !this.d.enabled()) return
    this.d.store.update((s) => {
      fn(s.queue)
      for (const k of ['boosts', 'changes', 'repairs'] as const) s.queue[k].splice(0, s.queue[k].length - MOST[k])
    })
  }

  boost(t: TimedStep): void {
    if (this.d.known.boosts.has(t.id)) this.add((q) => void q.boosts.push({ id: t.id, ms: roughly(t.ms), expected: roughly(t.expected), ok: t.ok }))
  }

  changes(list: { id: string; on: boolean; ok: boolean }[]): void {
    const mine = list.filter((c) => this.d.known.changes.has(c.id))
    if (mine.length) this.add((q) => void q.changes.push(...mine.map(({ id, on, ok }) => ({ id, on, ok }))))
  }

  repairs(kinds: string[], ok: boolean): void {
    this.add((q) => void q.repairs.push(...[...new Set(kinds)].map((kind) => ({ kind, ok }))))
  }

  /** Turning sharing off also throws away what was waiting and what came back. */
  forget(): void {
    this.d.store.update((s) => {
      s.queue = structuredClone(EMPTY_SHARING.queue)
      delete s.typical
    })
  }

  noticeShown(): void {
    if (!this.d.store.get().noticeAt) this.d.store.update((s) => void (s.noticeAt = this.now()))
  }

  noticeAnswered(): void {
    this.d.store.update((s) => {
      s.noticeAt ??= this.now()
      s.answered = true
    })
  }

  /** Times from similar PCs, for tasks this one has not run yet. */
  typical(): Record<string, number> | undefined {
    return this.d.enabled() ? this.d.store.get().typical?.ms : undefined
  }

  private async build(): Promise<Report | null> {
    const q = this.d.store.get().queue
    if (!q.boosts.length && !q.changes.length && !q.repairs.length) return null
    const sys = await this.d.system().catch(() => null)
    return sys && { v: 1, app: this.d.version, pc: pcGroup(sys), boosts: [...q.boosts], changes: [...q.changes], repairs: [...q.repairs] }
  }

  async state(): Promise<SharingState> {
    const s = this.d.store.get()
    const on = this.available && this.d.enabled()
    return { available: this.available, notice: on && !s.answered, next: on ? await this.build() : null, last: s.last ?? null }
  }

  /** Someone has been told, and has had the chance to say no. */
  private allowed(): boolean {
    const s = this.d.store.get()
    return this.available && this.d.enabled() && !!s.noticeAt && (!!s.answered || this.now() - s.noticeAt >= NOTICE_WAIT)
  }

  /** Called every hour. Sends when a day has passed since the last time and there is something to send. */
  tick(): Promise<void> {
    return (this.sending ??= this.work()
      .catch(() => undefined)
      .finally(() => (this.sending = null)))
  }

  private async call(fn: string, body: unknown): Promise<{ status: number; value: unknown }> {
    const r = await this.d.fetch(`${this.d.server.url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: this.d.server.key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000)
    })
    return { status: r.status, value: r.ok ? await r.json().catch(() => null) : null }
  }

  private async work(): Promise<void> {
    if (!this.allowed()) return
    const s = this.d.store.get()
    if (this.now() - (s.last?.at ?? 0) >= DAY) {
      const report = await this.build()
      if (report && this.allowed()) {
        const { status } = await this.call('submit_report', { report })
        // Accepted, or refused for good: either way it does not go out again. Anything else is retried in an hour.
        if (status < 300 || status === 400) {
          this.d.store.update((x) => {
            // Results that came in while this was on its way stay for the next one.
            for (const k of ['boosts', 'changes', 'repairs'] as const) x.queue[k].splice(0, report[k].length)
            x.last = { at: this.now(), report }
          })
        }
      }
    }
    if (this.now() - (this.d.store.get().typical?.at ?? 0) >= 7 * DAY && this.allowed()) {
      const sys = await this.d.system()
      if (!sys) return
      const { status, value } = await this.call('typical_times', { disk: pcGroup(sys).disk })
      if (status >= 300 || !value || typeof value !== 'object' || !this.allowed()) return
      const ms: Record<string, number> = {}
      for (const [id, v] of Object.entries(value)) if (this.d.known.boosts.has(id) && typeof v === 'number' && v > 0 && v <= 2 * 3_600_000) ms[id] = v
      this.d.store.update((x) => void (x.typical = { at: this.now(), ms }))
    }
  }
}
