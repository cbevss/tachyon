// The database script behind "Share anonymous results", run on a real Postgres in memory, with reports built and sent
// by the code the app itself uses.
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_SHARING, Sharing, type SharingStore } from '../src/main/sharing'
import { BOOST_TASKS } from '../src/main/boosts'
import { TWEAKS } from '../src/main/tweaks/catalog'
import type { Report } from '../src/shared/sharing'
import type { SystemInfo } from '../src/shared/types'

const sql = readFileSync('server/schema.sql', 'utf8')
let db: PGlite
beforeAll(async () => {
  db = new PGlite()
  // What a Supabase project comes with: these roles, and access to every new function for them.
  await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create table public.someone_else (secret text); insert into public.someone_else values ('theirs');`)
  await db.exec(sql)
  await db.exec(sql)
}, 60_000)
afterAll(() => db.close())
beforeEach(() => db.exec('truncate tachyon.boost_times, tachyon.change_counts, tachyon.repair_counts, tachyon.typical, tachyon.intake'))

/** Calls a function the way the web API does for the web function: as "service_role", and with its rules for turning errors into HTTP codes. */
async function rpc(fn: string, args: Record<string, unknown>): Promise<{ status: number; value: unknown }> {
  const names = Object.keys(args)
  try {
    const r = await db.transaction(async (tx) => {
      await tx.exec('set local role service_role')
      return tx.query<{ v: unknown }>(`select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as v`, names.map((n) => (n === 'report' ? JSON.stringify(args[n]) : args[n])))
    })
    return { status: 200, value: r.rows[0].v }
  } catch (e) {
    const code = (e as { code?: string }).code ?? ''
    return { status: /^PT\d{3}$/.test(code) ? Number(code.slice(2)) : code === 'P0001' ? 400 : code === '42501' ? 401 : 500, value: (e as Error).message }
  }
}
const send = (report: unknown): Promise<{ status: number; value: unknown }> => rpc('tachyon_submit_report', { report })

// The web function itself, with the database behind it.
let door!: (req: Request) => Promise<Response>
const asked: { url: string; key: string | null }[] = []
beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (n: string) => (n === 'SUPABASE_URL' ? 'https://db.test' : 'server-key') }, serve: (h: typeof door) => (door = h) })
  vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string>; body: string }) => {
    asked.push({ url, key: init.headers.apikey })
    const r = await rpc(url.split('/').pop()!, JSON.parse(init.body))
    return new Response(JSON.stringify(r.value ?? null), { status: r.status })
  })
  await import('../server/functions/tachyon/index')
})
afterAll(() => vi.unstubAllGlobals())
const knock = (path: string, body: string, method = 'POST'): Promise<Response> => door(new Request(`https://x.test/tachyon/${path}`, { method, ...(method === 'POST' ? { body } : {}) }))
const count = async (table: string): Promise<number> => (await db.query<{ n: number }>(`select count(*)::int as n from tachyon.${table}`)).rows[0].n

const pc: SystemInfo = {
  cpu: 'AMD Ryzen 7 7700 8-Core Processor', cores: 8, threads: 16, gpus: ['AMD Radeon RX 9060 XT'], ramGb: 32, os: 'Windows 11 Pro', build: '26100.1',
  machine: 'SECRET-PC-NAME', isAdmin: true, isLaptop: false, gpuVendors: ['amd'], vramGb: 16, systemDisk: 'SSD', win11: true, insider: false, managed: false,
  hasBattery: false, oneDriveFolders: false, printers: 0, xboxApp: false, bluetooth: true, virtualMachine: false
}
const good = (): Report => ({
  v: 1, app: '2.4.0', pc: { disk: 'SSD', cores: '5-8', ram: '17-32', gpu: 'amd', laptop: false, win: 11 },
  boosts: [{ id: 'clean.temp', ms: 4100, expected: 4000, ok: true }], changes: [{ id: 'power.plan', on: true, ok: true }], repairs: [{ kind: 'reg', ok: true }]
})

describe('the app and the server', () => {
  it('agree on every id the app can send', async () => {
    let store: SharingStore = { ...structuredClone(EMPTY_SHARING), noticeAt: 1, answered: true }
    let now = Date.UTC(2026, 11, 24)
    const statuses: number[] = []
    const s = new Sharing({
      store: { get: () => store, update: (fn) => ((store = structuredClone(store)), fn(store), store) },
      server: { url: 'https://x.test/tachyon' }, enabled: () => true, version: '2.4.0', system: async () => pc, now: () => now,
      known: { boosts: new Set(BOOST_TASKS.map((t) => t.id)), changes: new Set(TWEAKS.map((t) => t.id)) },
      fetch: async (url, init) => {
        const r = await door(new Request(url, init))
        statuses.push(r.status)
        return r
      }
    })
    const ids = TWEAKS.map((t) => t.id)
    for (let i = 0; i < ids.length; i += 250) {
      for (const t of i ? [] : BOOST_TASKS) s.boost({ id: t.id, ms: 1234, expected: 2345, ok: true })
      s.changes(ids.slice(i, i + 250).map((id) => ({ id, on: true, ok: true })))
      s.repairs(['reg', 'service', 'bcd', 'autotuning', 'scandisk'], true)
      await s.tick()
      now += 86_400_000 + 1
    }
    expect(statuses.length).toBeGreaterThan(1)
    expect(new Set(statuses)).toEqual(new Set([200]))
    expect(await count('boost_times')).toBe(BOOST_TASKS.length)
    expect(await count('change_counts')).toBe(TWEAKS.length)
    const all = JSON.stringify((await db.query('select * from tachyon.boost_times')).rows) + JSON.stringify((await db.query('select * from tachyon.change_counts')).rows)
    expect(all).not.toContain('SECRET')
    expect(all).not.toContain('Ryzen')
  })

  it('hand usual times back once enough PCs reported, and not before', async () => {
    for (let i = 0; i < 19; i++) await send({ ...good(), boosts: [{ id: 'clean.temp', ms: 1000 + i * 100, expected: 4000, ok: true }] })
    await db.exec('select tachyon.refresh()')
    expect((await rpc('tachyon_typical_times', { disk: 'SSD' })).value).toEqual({})
    // One PC that ran it sixty times still counts once, and a failed run says nothing about the time.
    await send({ ...good(), boosts: Array.from({ length: 60 }, () => ({ id: 'clean.temp', ms: 7_000_000, expected: 4000, ok: true })) })
    await send({ ...good(), boosts: [{ id: 'clean.temp', ms: 1, expected: 4000, ok: false }] })
    await db.exec('select tachyon.refresh()')
    expect((await rpc('tachyon_typical_times', { disk: 'SSD' })).value).toEqual({ 'clean.temp': 1900 })
    expect((await rpc('tachyon_typical_times', { disk: 'HDD' })).value).toEqual({})
  })
})

describe('the web function', () => {
  it('passes on the two calls and nothing else', async () => {
    expect((await knock('submit_report', JSON.stringify({ report: good(), extra: 1 }))).status).toBe(200)
    expect(await (await knock('typical_times', '{"disk":"SSD"}')).json()).toEqual({})
    asked.length = 0
    for (const [path, body, method, status] of [
      ['login_email', '{}', 'POST', 404], ['', '{}', 'POST', 404], ['constructor', '{}', 'POST', 404], ['submit_report', '', 'GET', 405], ['submit_report', 'not json', 'POST', 400], ['submit_report', 'null', 'POST', 400],
      ['submit_report', '{}', 'POST', 400], ['typical_times', '{"disk":{"a":1}}', 'POST', 400], ['submit_report', JSON.stringify({ report: 'x'.repeat(60_000) }), 'POST', 400]
    ] as const) expect((await knock(path, body, method)).status, `${method} ${path} ${body.slice(0, 20)}`).toBe(status)
    expect(asked).toEqual([])
    expect((await knock('submit_report', JSON.stringify({ report: { ...good(), name: 'Tom' } }))).status).toBe(400)
  })
  it('never shows its key or what went wrong inside', async () => {
    const r = await knock('submit_report', JSON.stringify({ report: { v: 1 } }))
    expect([await r.text(), JSON.stringify([...r.headers])].join()).not.toMatch(/server-key|not a report/)
  })
})

describe('what the server refuses', () => {
  const bad: [string, (r: Report) => unknown][] = [
    ['nothing', () => null], ['a list', () => []], ['text', () => 'hello'],
    ['an extra field', (r) => ({ ...r, name: 'Tom' })], ['a missing field', ({ repairs: _r, ...r }) => r],
    ['another version of the shape', (r) => ({ ...r, v: 2 })], ['a strange app version', (r) => ({ ...r, app: '2.4.0-<b>' })],
    ['an extra fact about the PC', (r) => ({ ...r, pc: { ...r.pc, cpu: 'x' } })], ['an unknown disk', (r) => ({ ...r, pc: { ...r.pc, disk: 'NVMe' } })],
    ['no disk', (r) => ({ ...r, pc: { ...r.pc, disk: null } })], ['Windows as text', (r) => ({ ...r, pc: { ...r.pc, win: '11' } })],
    ['text for an id', (r) => ({ ...r, changes: [{ id: 'C:\\Users\\tom', on: true, ok: true }] })],
    ['a message', (r) => ({ ...r, changes: [{ id: 'power.plan', on: true, ok: false, message: 'x' }] })],
    ['a change without an answer', (r) => ({ ...r, changes: [{ id: 'power.plan', on: null, ok: true }] })],
    ['time below zero', (r) => ({ ...r, boosts: [{ id: 'clean.temp', ms: -5, expected: 1, ok: true }] })],
    ['a time that is not one', (r) => ({ ...r, boosts: [{ id: 'clean.temp', ms: '5', expected: 1, ok: true }] })],
    ['an endless time', (r) => ({ ...r, boosts: [{ id: 'clean.temp', ms: 1e300, expected: 1, ok: true }] })],
    ['a repair with a path', (r) => ({ ...r, repairs: [{ kind: 'reg HKLM', ok: true }] })],
    ['too many results', (r) => ({ ...r, repairs: Array.from({ length: 41 }, () => ({ kind: 'reg', ok: true })) })],
    ['no results at all', (r) => ({ ...r, boosts: [], changes: [], repairs: [] })],
    ['something huge', (r) => ({ ...r, app: 'x'.repeat(50_000) })]
  ]
  for (const [what, make] of bad) {
    it(what, async () => {
      const r = await send(make(good()))
      expect(r.status, String(r.value)).toBe(400)
      for (const t of ['boost_times', 'change_counts', 'repair_counts', 'intake']) expect(await count(t), t).toBe(0)
    })
  }

  it('a flood, with a code that says to come back later', async () => {
    await db.exec(`insert into tachyon.intake values (date_trunc('hour', now()), 999)`)
    expect((await send(good())).status).toBe(200)
    expect((await send(good())).status).toBe(429)
    expect(await count('boost_times')).toBe(1)
  })
})

describe('what the app is not allowed to do', () => {
  const as = (role: string, q: string): Promise<unknown> => db.transaction(async (tx) => (await tx.exec(`set local role ${role}`), tx.query(q)))
  it('read, change or clear anything stored', async () => {
    await send(good())
    for (const role of ['anon', 'authenticated'])
      for (const q of ['select * from tachyon.boost_times', 'select * from tachyon.failing_changes', 'delete from tachyon.change_counts', 'select tachyon.refresh()', `insert into tachyon.typical values ('SSD', 'a.b', 1, 1)`])
        await expect(as(role, q), `${role}: ${q}`).rejects.toThrow(/permission denied/)
    for (const role of ['anon', 'authenticated'])
      for (const q of [`select public.tachyon_submit_report('{}')`, `select public.tachyon_typical_times('SSD')`]) await expect(as(role, q), `${role}: ${q}`).rejects.toThrow(/permission denied/)
  })
  it('touch what else is in the database', async () => {
    expect(sql).not.toMatch(/create extension|cron|alter role|alter database/i)
    const made = (await db.query<{ n: string }>(`select proname as n from pg_proc where pronamespace = 'public'::regnamespace union select relname from pg_class where relnamespace = 'public'::regnamespace order by 1`)).rows.map((r) => r.n)
    expect(made).toEqual(['someone_else', 'tachyon_submit_report', 'tachyon_typical_times'])
    expect((await db.query('select * from public.someone_else')).rows).toEqual([{ secret: 'theirs' }])
  })
})

describe('reading the results', () => {
  it('works the usual times out by itself, with the first report of an hour', async () => {
    for (let i = 0; i < 20; i++) await send(good())
    expect((await rpc('tachyon_typical_times', { disk: 'SSD' })).value).toEqual({})
    await db.exec(`update tachyon.intake set hour = hour - interval '1 hour'`)
    await send(good())
    expect((await rpc('tachyon_typical_times', { disk: 'SSD' })).value).toEqual({ 'clean.temp': 4100 })
  })

  it('shows what fails, how good the estimates are, and forgets after half a year', async () => {
    await send({ ...good(), changes: [{ id: 'power.plan', on: true, ok: true }, { id: 'power.plan', on: true, ok: false }], boosts: [{ id: 'clean.temp', ms: 8000, expected: 4000, ok: true }] })
    await send({ ...good(), changes: [{ id: 'power.plan', on: true, ok: true }, { id: 'power.plan', on: true, ok: true }], boosts: [] })
    const f = (await db.query<{ failed: string; total: string; percent: string }>('select * from tachyon.failing_changes')).rows
    expect(f).toHaveLength(1)
    expect([Number(f[0].failed), Number(f[0].total), Number(f[0].percent)]).toEqual([1, 4, 25])
    expect(Number((await db.query<{ middle: string }>('select * from tachyon.estimate_accuracy')).rows[0].middle)).toBe(2)
    await db.exec(`update tachyon.boost_times set day = current_date - 181; update tachyon.change_counts set day = current_date - 181; select tachyon.refresh()`)
    expect(await count('boost_times')).toBe(0)
    expect(await count('change_counts')).toBe(0)
  })
})
