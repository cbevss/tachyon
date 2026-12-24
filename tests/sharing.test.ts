import { describe, expect, it } from 'vitest'
import type { SystemInfo } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/catalog-meta'
import { EMPTY_SHARING, pcGroup, roughly, Sharing, type SharingStore } from '../src/main/sharing'

const HOUR = 3_600_000
const PC: SystemInfo = {
  cpu: 'AMD Ryzen 7 5800X 8-Core Processor', cores: 8, threads: 16, gpus: ['NVIDIA GeForce RTX 3070'], ramGb: 32, os: 'Windows 11 Pro 25H2', build: '26200.7171',
  machine: 'ALEX-GAMING-PC', isAdmin: true, isLaptop: false, gpuVendors: ['nvidia'], vramGb: 8, systemDisk: 'SSD', win11: true, insider: false, managed: false,
  hasBattery: false, oneDriveFolders: false, printers: 0, xboxApp: true, bluetooth: true, virtualMachine: false
}

function setup(o: { status?: number; typical?: unknown; server?: { url: string; key: string } } = {}) {
  let data: SharingStore = structuredClone(EMPTY_SHARING)
  const env = { on: true, clock: 1_000 * HOUR, status: o.status ?? 200, offline: false }
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = []
  const s = new Sharing({
    store: { get: () => data, update: (fn) => (fn(data), data) },
    server: o.server ?? { url: 'https://example.test', key: 'k' },
    enabled: () => env.on,
    version: '9.9.9',
    system: async () => PC,
    known: { boosts: new Set(['clean.temp', 'net.flush']), changes: new Set(['power.plan']) },
    fetch: async (url, init) => {
      if (env.offline) throw new Error('offline')
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) })
      return { ok: env.status < 300, status: env.status, json: async () => (url.endsWith('typical_times') ? (o.typical ?? {}) : null) }
    },
    now: () => env.clock
  })
  const sent = () => calls.filter((c) => c.url.endsWith('/submit_report')).map((c) => c.body.report as Record<string, never>)
  return { s, env, calls, sent, store: () => data }
}
const temp = { id: 'clean.temp', ms: 4_321, expected: 3_987, ok: true }

describe('sharing anonymous results', () => {
  it('is on by default, and says so before anything leaves the PC', async () => {
    expect(DEFAULT_SETTINGS.shareResults).toBe(true)
    const x = setup()
    x.s.boost(temp)
    expect((await x.s.state()).notice).toBe(true)
    x.env.clock += 100 * 24 * HOUR
    await x.s.tick()
    expect(x.calls).toEqual([])
    // On screen but not answered: they get a day to say no.
    x.s.noticeShown()
    x.env.clock += 23 * HOUR
    await x.s.tick()
    expect(x.calls).toEqual([])
    x.env.clock += 2 * HOUR
    await x.s.tick()
    expect(x.sent()).toHaveLength(1)
  })

  it('sends at once after an OK, then once a day', async () => {
    const x = setup()
    x.s.noticeAnswered()
    expect((await x.s.state()).notice).toBe(false)
    x.s.boost(temp)
    await x.s.tick()
    x.s.boost(temp)
    x.env.clock += 5 * HOUR
    await x.s.tick()
    expect(x.sent()).toHaveLength(1)
    x.env.clock += 20 * HOUR
    await x.s.tick()
    expect(x.sent()).toHaveLength(2)
    // Nothing new, nothing sent.
    x.env.clock += 48 * HOUR
    await x.s.tick()
    expect(x.sent()).toHaveLength(2)
  })

  it('collects and sends nothing while it is off, and forgets what was waiting', async () => {
    const x = setup()
    x.s.noticeAnswered()
    x.s.boost(temp)
    x.env.on = false
    x.s.forget()
    x.s.boost(temp)
    x.s.changes([{ id: 'power.plan', on: true, ok: true }])
    x.s.repairs(['reg'], true)
    x.env.clock += 1_000 * HOUR
    await x.s.tick()
    expect(x.calls).toEqual([])
    expect(x.store().queue).toEqual({ boosts: [], changes: [], repairs: [] })
    expect(await x.s.state()).toMatchObject({ notice: false, next: null })
    x.env.on = true
    await x.s.tick()
    expect(x.sent()).toEqual([])
  })

  it('sends exactly what is listed and nothing that points to a person', async () => {
    const x = setup()
    x.s.noticeAnswered()
    x.s.boost({ ...temp, message: 'C:\\Users\\alex' } as never)
    x.s.boost({ ...temp, id: 'C:\\Users\\alex' })
    x.s.changes([{ id: 'power.plan', on: true, ok: false, error: 'alex' } as never, { id: 'not.a.change', on: true, ok: true }])
    x.s.repairs(['hosts', 'hosts', 'reg'], true)
    const next = (await x.s.state()).next
    await x.s.tick()
    expect(x.sent()[0]).toEqual({
      v: 1,
      app: '9.9.9',
      pc: { disk: 'SSD', cores: '5-8', ram: '17-32', gpu: 'nvidia', laptop: false, win: 11 },
      boosts: [{ id: 'clean.temp', ms: 4_300, expected: 4_000, ok: true }],
      changes: [{ id: 'power.plan', on: true, ok: false }],
      repairs: [{ kind: 'hosts', ok: true }, { kind: 'reg', ok: true }]
    })
    // The settings page shows the real thing.
    expect(next).toEqual(x.sent()[0])
    expect((await x.s.state()).last!.report).toEqual(x.sent()[0])
    expect(JSON.stringify(x.calls)).not.toMatch(/alex|5800X|3070|26200|7171/i)
  })

  it('keeps results through a lost connection or a busy server, and drops what the server refuses', async () => {
    const x = setup()
    x.s.noticeAnswered()
    x.s.boost(temp)
    x.env.offline = true
    await x.s.tick()
    x.env.offline = false
    x.env.status = 503
    await x.s.tick()
    expect(x.store().queue.boosts).toHaveLength(1)
    x.env.status = 400
    await x.s.tick()
    expect(x.store().queue.boosts).toHaveLength(0)
  })

  it('never piles up', () => {
    const x = setup()
    for (let i = 0; i < 500; i++) x.s.boost({ ...temp, ms: i + 1 })
    expect(x.store().queue.boosts).toHaveLength(60)
    expect(x.store().queue.boosts.at(-1)!.ms).toBe(500)
  })

  it('takes times of similar PCs back, but only sane ones for tasks it knows', async () => {
    const x = setup({ typical: { 'clean.temp': 5_500, 'net.flush': 'fast', evil: 1, constructor: 3 } })
    x.s.noticeAnswered()
    await x.s.tick()
    expect(x.s.typical()).toEqual({ 'clean.temp': 5_500 })
    expect(x.calls.map((c) => [c.url, c.body])).toEqual([['https://example.test/rest/v1/rpc/typical_times', { disk: 'SSD' }]])
    x.env.on = false
    expect(x.s.typical()).toBeUndefined()
  })

  it('does nothing at all in a build without a server', async () => {
    const x = setup({ server: { url: '', key: '' } })
    x.s.noticeAnswered()
    x.s.boost(temp)
    await x.s.tick()
    expect(x.calls).toEqual([])
    expect(x.store().queue.boosts).toEqual([])
    expect(await x.s.state()).toEqual({ available: false, notice: false, next: null, last: null })
  })

  it('rounds times and groups PCs coarsely', () => {
    expect([0, 7, 43, 432, 4_321, 987_654].map(roughly)).toEqual([1, 7, 43, 430, 4_300, 990_000])
    expect(pcGroup({ ...PC, cores: 24, ramGb: 64, gpuVendors: ['intel', 'amd'], isLaptop: true, win11: false, systemDisk: 'HDD' })).toEqual({ disk: 'HDD', cores: '17+', ram: '33+', gpu: 'amd', laptop: true, win: 10 })
  })
})
