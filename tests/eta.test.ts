import { describe, expect, it } from 'vitest'
import type { BoostProgress, BoostTaskResult } from '@shared/types'
import { estimate, KEEP_RUNS, learn, sayLeft, sayTook, standing, stepLeft, TYPICAL_MS, type Knowledge } from '@shared/eta'
import { BoostRunner, type TimedStep } from '../src/main/boost-runs'
import { BOOST_TASKS } from '../src/main/boosts'

/** The same numbers every time, so a failure can be repeated. */
function dice(seed: number): () => number {
  let s = seed
  return () => ((s = (s * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648)
}
const off = (guess: number, real: number): number => Math.abs(Math.log(guess / real))

describe('how long a task will take', () => {
  it('has a starting time for every task', () => {
    expect(BOOST_TASKS.filter((t) => !TYPICAL_MS[t.id]).map((t) => t.id)).toEqual([])
  })

  it('gets closer to a PC with every run, on fast and slow ones', () => {
    for (const speed of [0.2, 0.6, 1.5, 6]) {
      const roll = dice(speed * 1000)
      const real = TYPICAL_MS['clean.temp'] * speed
      const k: Knowledge = { runs: {} }
      const miss: number[] = [off(estimate('clean.temp', k).ms, real)]
      for (let i = 0; i < 12; i++) {
        learn(k.runs, 'clean.temp', real * (0.85 + roll() * 0.3))
        miss.push(off(estimate('clean.temp', k).ms, real))
      }
      expect(miss[1], `speed ${speed}, after one run`).toBeLessThan(miss[0] * 0.6)
      expect(miss[12], `speed ${speed}, after twelve`).toBeLessThan(0.12)
    }
  })

  it('is not thrown off by one odd run, but follows a lasting change', () => {
    const k: Knowledge = { runs: {} }
    for (let i = 0; i < 8; i++) learn(k.runs, 'clean.temp', 3000)
    learn(k.runs, 'clean.temp', 90_000)
    expect(estimate('clean.temp', k).ms).toBeLessThan(3500)
    for (let i = 0; i < 5; i++) learn(k.runs, 'clean.temp', 1000)
    expect(estimate('clean.temp', k).ms).toBeLessThan(1500)
    expect(k.runs['clean.temp'].length).toBeLessThanOrEqual(KEEP_RUNS)
  })

  it('uses tasks this PC has run to judge ones it has not, within the same kind', () => {
    const k: Knowledge = { runs: { 'clean.temp': [16_000], 'clean.logs': [6_000], 'clean.dumps': [6_000] } }
    expect(estimate('clean.shader', k).ms).toBeGreaterThan(TYPICAL_MS['clean.shader'] * 2)
    // A slow drive says nothing about the network.
    expect(estimate('net.flush', k).ms).toBe(TYPICAL_MS['net.flush'])
    // A slow connection does.
    expect(estimate('net.ipreset', { runs: { 'net.flush': [5_000] } }).ms).toBeGreaterThan(TYPICAL_MS['net.ipreset'] * 1.5)
  })

  it('starts from similar PCs when it can, and never believes an absurd number', () => {
    expect(estimate('sys.trim', { runs: {}, others: { 'sys.trim': 45_000 } }).ms).toBe(45_000)
    expect(estimate('sys.trim', { runs: {}, others: { 'sys.trim': 1e12 } }).ms).toBe(TYPICAL_MS['sys.trim'] * 10)
    expect(estimate('sys.trim', { runs: {}, others: { 'sys.trim': NaN } }).ms).toBe(TYPICAL_MS['sys.trim'])
  })
})

describe('the countdown', () => {
  const step = { expected: 10_000, spread: 0.1, past: [9_000, 10_000, 30_000] }
  it('counts down, and never reaches zero while the task still runs', () => {
    expect(stepLeft(step, 0)).toBe(10_000)
    expect(stepLeft(step, 6_000)).toBe(4_000)
    for (const t of [9_999, 10_001, 29_000, 31_000, 200_000]) expect(stepLeft(step, t)).toBeGreaterThan(0)
  })
  it('expects what the longer runs did once it is past the usual time', () => {
    expect(stepLeft(step, 12_000)).toBe(18_000)
  })
  it('adds up finished, running and coming steps', () => {
    const p: BoostProgress = {
      key: 'x', title: 'x', since: 0, at: 1, stepSince: 4_000, background: false,
      steps: [
        { id: 'a', title: 'a', expected: 3_000, spread: 0.1, past: [], took: 4_000 },
        { id: 'b', title: 'b', expected: 10_000, spread: 0.1, past: [] },
        { id: 'c', title: 'c', expected: 6_000, spread: 0.1, past: [] }
      ]
    }
    expect(standing(p, 4_000)).toEqual({ share: 0.2, left: 16_000, late: false })
    expect(standing(p, 14_000).share).toBeGreaterThan(standing(p, 9_000).share)
    expect(standing(p, 40_000).late).toBe(true)
    expect(standing(p, 1e9).share).toBeLessThan(1)
    expect(standing({ ...p, ended: { at: 5, failed: 0 } }, 6)).toEqual({ share: 1, left: 0, late: false })
  })
  it('speaks in round numbers', () => {
    expect([2_000, 4_100, 12_000, 43_000, 57_000, 80_000, 95_000, 14.6 * 60_000, 60 * 60_000, 95 * 60_000].map(sayLeft)).toEqual([
      'Almost done', 'About 5 seconds left', 'About 10 seconds left', 'About 45 seconds left', 'About a minute left', 'About a minute left',
      'About 2 minutes left', 'About 15 minutes left', 'About an hour left', 'About 1.5 hours left'
    ])
    expect([20, 4_320, 48_000, 72_000, 120_000, 3_720_000].map(sayTook)).toEqual(['0.1 s', '4.3 s', '48 s', '1 min 12 s', '2 min', '1 h 2 min'])
  })
})

describe('running a Boost-Up', () => {
  /** A PC whose tasks take a set time, without waiting for it. */
  function pc(times: Record<string, number>) {
    let clock = 1_000
    const runs: Record<string, number[]> = {}
    const seen: BoostProgress[] = []
    const steps: TimedStep[] = []
    const started: string[] = []
    const r = new BoostRunner({ knowledge: () => ({ runs }), save: () => undefined, emit: (p) => void seen.push(structuredClone(p)), finished: (s) => void steps.push(s), now: () => clock })
    const task = (id: string, end: 'ok' | 'fails' | 'throws' | 'sleeps' = 'ok') => ({
      id,
      title: id,
      run: async (): Promise<BoostTaskResult> => {
        started.push(id)
        await Promise.resolve()
        clock += times[id]
        if (end === 'sleeps') r.slept()
        if (end === 'throws') throw new Error('broke')
        return { id, ok: end !== 'fails' }
      }
    })
    return { r, task, runs, seen, steps, started }
  }

  it('reports every step, then the end, and remembers the times', async () => {
    const x = pc({ 'clean.temp': 8_000, 'net.flush': 300 })
    const res = await x.r.run('quick', 'Quick boost', [x.task('clean.temp'), x.task('net.flush')], false)
    expect(res.map((r) => r.ok)).toEqual([true, true])
    expect(x.seen.map((p) => [p.at, !!p.ended])).toEqual([[0, false], [1, false], [1, true]])
    expect(x.seen[1].steps[0].took).toBe(8_000)
    expect(x.runs).toEqual({ 'clean.temp': [8_000], 'net.flush': [300] })
    expect(x.r.list()).toEqual([])
    expect(x.steps[0]).toEqual({ id: 'clean.temp', ms: 8_000, expected: TYPICAL_MS['clean.temp'], ok: true })
  })

  it('is right about the second run', async () => {
    const x = pc({ 'clean.temp': 11_000, 'clean.logs': 7_000, 'net.flush': 2_000 })
    const go = () => x.r.run('g', 'g', ['clean.temp', 'clean.logs', 'net.flush'].map((t) => x.task(t)), false)
    const guess = () => x.seen[x.seen.length - 4].steps.reduce((s, y) => s + y.expected, 0)
    await go()
    const first = off(guess(), 20_000)
    await go()
    expect(off(guess(), 20_000)).toBeLessThan(first / 2)
    for (let i = 0; i < 6; i++) await go()
    expect(off(guess(), 20_000)).toBeLessThan(0.08)
  })

  it('corrects the steps still to come as soon as the PC turns out slower', async () => {
    const x = pc({ 'clean.temp': 40_000, 'clean.shader': 3_000 })
    await x.r.run('g', 'g', [x.task('clean.temp'), x.task('clean.shader')], false)
    expect(x.seen[1].steps[1].expected).toBeGreaterThan(x.seen[0].steps[1].expected * 2)
  })

  it('learns nothing from a step that failed or slept, and still finishes', async () => {
    const x = pc({ a: 100, b: 100, c: 100, d: 100 })
    const res = await x.r.run('g', 'g', [x.task('a', 'fails'), x.task('b', 'throws'), x.task('c', 'sleeps'), x.task('d')], false)
    expect(res.map((r) => r.ok)).toEqual([false, false, true, true])
    expect(x.runs).toEqual({ d: [100] })
    expect(x.seen.at(-1)!.ended!.failed).toBe(2)
    expect(x.steps.map((s) => s.id)).toEqual(['a', 'b', 'd'])
  })

  it('joins a run that is already going instead of starting it twice', async () => {
    const x = pc({ a: 100 })
    const first = x.r.run('g', 'g', [x.task('a')], true)
    expect(x.r.list()).toHaveLength(1)
    const second = x.r.run('g', 'g', [x.task('a')], false)
    expect(x.r.list()[0].background).toBe(false)
    expect(await first).toEqual(await second)
    expect(x.started).toEqual(['a'])
    await x.r.run('g', 'g', [x.task('a')], false)
    expect(x.started).toEqual(['a', 'a'])
  })
})
