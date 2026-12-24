// How long will this take? Tachyon times every Boost-Up task on this PC and gets better at the answer
// with each run. Everything here is plain arithmetic, so the window and the main process share it.
import type { BoostProgress, BoostStep } from './types'

/** What a task's speed depends on. Tasks of one kind say something about each other. */
type Pace = 'disk' | 'net' | 'system'

/** Rough times on an ordinary PC with an SSD, in ms. Only used until this PC has shown its own. */
export const TYPICAL_MS: Record<string, number> = {
  'ram.standby': 400,
  'ram.workingsets': 1_200,
  'clean.temp': 4_000,
  'clean.shader': 3_000,
  'clean.wu': 9_000,
  'clean.do': 6_000,
  'clean.dumps': 1_500,
  'clean.recycle': 2_500,
  'clean.thumbs': 1_000,
  'clean.prefetch': 1_000,
  'clean.logs': 1_500,
  'clean.browser': 6_000,
  'clean.eventlogs': 30_000,
  'clean.winsxs': 240_000,
  'clean.resetbase': 300_000,
  'clean.oldwindows': 90_000,
  'net.flush': 900,
  'net.winsock': 1_500,
  'net.ipreset': 12_000,
  'sys.explorer': 2_500,
  'sys.trim': 20_000,
  'sys.diskcheck': 60_000,
  'sys.winget': 8_000,
  'sys.bitlocker': 6_000,
  'sys.repair': 900_000,
  'sys.wureset': 20_000,
  'sys.defrag': 5_000,
  'sys.ghostdevices': 40_000,
  'sys.olddrivers': 60_000,
  'sys.malwarescan': 240_000,
  'sys.restorepoint': 15_000
}
const UNKNOWN_MS = 5_000
/** How many runs of each task are kept. Old ones fall out, so a new drive or a tidier PC shows quickly. */
export const KEEP_RUNS = 12
/** Each run counts this much less than the one after it. */
const FADE = 0.8

export interface Knowledge {
  /** This PC's own times per task, oldest first. */
  runs: Record<string, number[]>
  /** Middle times of similar PCs, from shared timings. */
  others?: Record<string, number>
  /** Windows sits on a hard drive. */
  slowDisk?: boolean
}

export interface Estimate {
  ms: number
  /** How far a run usually lands from the estimate, as a share of it. */
  spread: number
  /** Runs on this PC behind the estimate. */
  runs: number
}

const paceOf = (id: string): Pace => (id.startsWith('net.') ? 'net' : id.startsWith('clean.') || id === 'sys.trim' ? 'disk' : 'system')
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** The middle value when newer runs count for more. One odd run (a busy PC, a huge cleanup) hardly moves it. */
function recentMiddle(values: number[]): number {
  const w = values.map((v, i) => ({ v, w: FADE ** (values.length - 1 - i) })).sort((a, b) => a.v - b.v)
  const half = w.reduce((s, x) => s + x.w, 0) / 2
  let sum = 0
  for (let i = 0; i < w.length; i++) {
    sum += w[i].w
    if (Math.abs(sum - half) < 1e-9 && i + 1 < w.length) return (w[i].v + w[i + 1].v) / 2
    if (sum > half) return w[i].v
  }
  return w[w.length - 1].v
}

/** What to expect before this PC's own habits are taken into account. Shared times can shift it, never make it absurd. */
function starting(id: string, k: Knowledge): number {
  const base = TYPICAL_MS[id] ?? UNKNOWN_MS
  const shared = k.others?.[id]
  if (shared && Number.isFinite(shared)) return clamp(shared, base / 10, base * 10)
  if (!k.slowDisk) return base
  // Without a hard drive there is nothing to defragment; with one it is a long job.
  return id === 'sys.defrag' ? 1_800_000 : paceOf(id) === 'disk' ? base * 2.5 : base
}

/** How much slower (or faster) this PC is than the starting times, judged by the other tasks it has run. */
function pace(id: string, k: Knowledge): number {
  const kind = paceOf(id)
  const logs = Object.entries(k.runs)
    .filter(([t, r]) => t !== id && r.length && paceOf(t) === kind)
    .map(([t, r]) => Math.log(recentMiddle(r) / starting(t, k)))
  // The extra one in the divisor keeps a single task from deciding for all of them.
  return Math.exp(clamp(logs.reduce((s, x) => s + x, 0) / (logs.length + 1), Math.log(0.25), Math.log(5)))
}

export function estimate(id: string, k: Knowledge): Estimate {
  const guess = starting(id, k) * pace(id, k)
  const own = (k.runs[id] ?? []).filter((v) => Number.isFinite(v) && v > 0)
  if (!own.length) return { ms: guess, spread: 0.3, runs: 0 }
  const logs = own.map(Math.log)
  const mid = recentMiddle(logs)
  // The first run already counts for more than the guess; after a few, the guess no longer matters.
  const trust = own.length / (own.length + 0.4)
  const off = recentMiddle(logs.map((l) => Math.abs(l - mid)))
  return { ms: Math.exp(trust * mid + (1 - trust) * Math.log(guess)), spread: own.length < 3 ? 0.2 : clamp(off, 0.05, 0.35), runs: own.length }
}

/** Adds a finished run. */
export function learn(runs: Record<string, number[]>, id: string, ms: number): void {
  runs[id] = [...(runs[id] ?? []), Math.max(1, Math.round(ms))].slice(-KEEP_RUNS)
}

/** Time left for a task that has been running for `gone` ms. */
export function stepLeft(s: Pick<BoostStep, 'expected' | 'spread' | 'past'>, gone: number): number {
  const left = Math.max(s.expected - gone, gone * s.spread)
  if (gone <= s.expected) return left
  // Past the estimate: look at how the runs that also took this long went on.
  const longer = s.past.filter((v) => v > gone).sort((a, b) => a - b)
  return longer.length ? Math.max(left, longer[(longer.length - 1) >> 1] - gone) : left
}

/** Where a run stands at `now`: the share done, and the time left in ms. */
export function standing(p: BoostProgress, now: number): { share: number; left: number; late: boolean } {
  if (p.ended) return { share: 1, left: 0, late: false }
  let gone = 0
  let left = 0
  let late = false
  p.steps.forEach((s, i) => {
    if (s.took !== undefined) gone += s.took
    else if (i === p.at) {
      const t = Math.max(0, now - p.stepSince)
      gone += t
      left += stepLeft(s, t)
      late = t > 3_000 && t > s.expected * 1.6
    } else left += s.expected
  })
  return { share: gone + left > 0 ? Math.min(0.99, gone / (gone + left)) : 0, left, late }
}

/** "About 40 seconds left": rounded, because a guess to the second would only jitter. */
export function sayLeft(ms: number): string {
  const s = ms / 1000
  if (s < 4) return 'Almost done'
  if (s < 55) return `About ${Math.max(5, Math.round(s / 5) * 5)} seconds left`
  if (s < 90) return 'About a minute left'
  if (s < 55 * 60) return `About ${Math.round(s / 60)} minutes left`
  const h = Math.round(s / 1800) / 2
  return h <= 1 ? 'About an hour left' : `About ${h} hours left`
}

/** How long something took, exactly. */
export function sayTook(ms: number): string {
  if (ms < 10_000) return `${(Math.max(100, ms) / 1000).toFixed(1)} s`
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} min${s % 60 ? ` ${s % 60} s` : ''}`
  return `${Math.floor(m / 60)} h ${m % 60} min`
}
