// Connection quality maths shared by the main process (region scans) and the renderer (live monitor).
import type { PingSamples, PingStats, TraceHop } from './types'

const round1 = (n: number): number => Math.round(n * 10) / 10

export function pingStats(samples: PingSamples): PingStats {
  const got = samples.filter((s): s is number => s !== null)
  const sent = samples.length
  const out: PingStats = { sent, received: got.length, loss: sent ? round1(((sent - got.length) / sent) * 100) : 0 }
  if (!got.length) return out
  out.min = round1(Math.min(...got))
  out.max = round1(Math.max(...got))
  out.avg = round1(got.reduce((a, b) => a + b, 0) / got.length)
  if (got.length > 1) {
    let d = 0
    for (let i = 1; i < got.length; i++) d += Math.abs(got[i] - got[i - 1])
    out.jitter = round1(d / (got.length - 1))
  } else out.jitter = 0
  return out
}

export function median(values: number[]): number | undefined {
  if (!values.length) return undefined
  const v = [...values].sort((a, b) => a - b)
  const m = v.length >> 1
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}

export type Grade = 'great' | 'good' | 'fair' | 'poor'

/** How a connection feels in an online game, judged on the worst of ping, jitter and loss. */
export function grade(s: PingStats): Grade {
  if (s.avg === undefined) return 'poor'
  const score = Math.max(
    s.avg < 40 ? 0 : s.avg < 80 ? 1 : s.avg < 140 ? 2 : 3,
    (s.jitter ?? 0) < 4 ? 0 : (s.jitter ?? 0) < 10 ? 1 : (s.jitter ?? 0) < 25 ? 2 : 3,
    s.loss === 0 ? 0 : s.loss < 2 ? 1 : s.loss < 5 ? 2 : 3
  )
  return (['great', 'good', 'fair', 'poor'] as const)[score]
}

/** True for addresses that never leave a home or carrier network (RFC 1918, CGNAT, link-local, loopback). */
export function isPrivateIp(ip: string): boolean {
  if (ip.includes(':')) return /^(fe80:|fc|fd|::1$)/i.test(ip)
  const p = ip.split('.').map(Number)
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  return (
    p[0] === 10 ||
    p[0] === 127 ||
    (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) ||
    (p[0] === 100 && p[1] >= 64 && p[1] <= 127) ||
    (p[0] === 169 && p[1] === 254)
  )
}

export interface TraceFinding {
  /** Average time to the first hop (your router), when it answered. */
  local?: number
  /** The pair of answering hops with the largest increase in time between them. */
  jump?: { from: number; to: number; added: number }
  total?: number
}

/** Reads a route trace: how slow the home link is, and where along the route most of the delay appears. */
export function readTrace(hops: TraceHop[]): TraceFinding {
  const answered = hops.filter((h) => h.times.length).map((h) => ({ hop: h.hop, ms: Math.min(...h.times) }))
  const out: TraceFinding = {}
  const first = hops.find((h) => h.hop === 1)
  if (first?.times.length) out.local = round1(first.times.reduce((a, b) => a + b, 0) / first.times.length)
  if (answered.length) out.total = round1(answered[answered.length - 1].ms)
  for (let i = 1; i < answered.length; i++) {
    const added = answered[i].ms - answered[i - 1].ms
    if (added > 0 && (!out.jump || added > out.jump.added)) out.jump = { from: answered[i - 1].hop, to: answered[i].hop, added: round1(added) }
  }
  return out
}

export type BloatGrade = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F' | '?'

/** Grades extra delay under load the way common bufferbloat tests do. */
export function gradeBloat(added: number | undefined): BloatGrade {
  if (added === undefined || !Number.isFinite(added)) return '?'
  if (added < 5) return 'A+'
  if (added < 30) return 'A'
  if (added < 60) return 'B'
  if (added < 200) return 'C'
  if (added < 400) return 'D'
  return 'F'
}

/** Probes far enough above the typical time to be felt in a game as a lag spike. */
export function countSpikes(samples: (number | null)[], over = 50): number {
  const m = median(samples.filter((s): s is number => s !== null))
  if (m === undefined) return 0
  return samples.filter((s) => s !== null && s > m + over).length
}
