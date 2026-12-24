// The deep scan: reads everything in parallel, then measures one thing at a time, and turns it all into findings.
import type { CheckItem, ScanArea, ScanMeasure, ScanProgress, ScanReport, SystemInfo } from '@shared/types'
import { Pool } from '../ps'
import { arr, type Finding, type JudgeContext } from './judge'
import { judgeHardware, parseDevices, type HardwareRaw } from './judge-hardware'
import { judgeCores, judgeDrive, judgeMemory, judgeTrace, type TraceRaw } from './judge-measure'
import * as W from './judge-windows'
import { checkOnline } from './online'
import * as P from './probes'
import { CORE_SERVICES, DEAD_VALUES, REG_RULES } from './rules'

export interface ScanInput {
  ctx: JudgeContext
  sys: SystemInfo
  /** The findings of the ordinary checkup, which the scan includes. */
  basics: () => Promise<CheckItem[]>
  /** Name of a game that is running, or null. Timed tests would disturb it, so they are left out. */
  game: string | null
  progress: (p: ScanProgress) => void
}

/** Same order as the page shows them. */
const RANK = { warn: 1, info: 2, ok: 3 }
const order = (i: CheckItem): number => (i.urgent ? 0 : RANK[i.status])

function areaOf(id: string): ScanArea {
  if (/^(display|rebar|gpu):/.test(id)) return 'graphics'
  if (id.startsWith('memory:')) return 'memory'
  if (id.startsWith('disk:')) return 'storage'
  if (id.startsWith('net:')) return 'network'
  if (id.startsWith('pad:')) return 'devices'
  if (id === 'forced-priority') return 'processor'
  return 'windows'
}

/** Drops findings that say the same thing twice, keeping the one that explains more. */
export function tidy(items: Finding[]): Finding[] {
  const has = (id: string): boolean => items.some((i) => i.id === id && i.status !== 'ok')
  const drop = new Set<string>()
  if (has('memory:rated')) drop.add('memory:xmp')
  if (has('memory:channel')) drop.add('memory:slow')
  if (has('cpu:missing')) drop.add('bcd:numproc').add('bcd:onecpu')
  if (has('bcd:useplatformclock')) drop.add('cpu:clock')
  if (has('pagefile:none')) drop.add('pagefile:full')
  const seen = new Set<string>()
  return items.filter((i) => !drop.has(i.id) && !seen.has(i.id) && seen.add(i.id)).sort((a, b) => order(a) - order(b))
}

/** Programs heavy enough to spoil a timed test, or null when the PC is quiet. */
export function busyWith(p: W.ProcessesRaw | undefined): string | null {
  const l = Array.isArray(p?.list) ? p.list : []
  const total = l.reduce((a, x) => a + x.core, 0)
  const heavy = l.filter((x) => !/^(tachyon|electron)$/i.test(x.name) && (x.core >= 60 || x.gpu >= 25))
  if (!heavy.length && total < (p?.cpus ?? 8) * 10) return null
  return [...new Set((heavy.length ? heavy : l).sort((a, b) => b.core + b.gpu - a.core - a.gpu).map((x) => x.name))].slice(0, 2).join(' and ') || null
}

let pool: Pool | null = null
/** Ends a scan that is still running, when Tachyon quits. */
export const stopScan = (): void => pool?.dispose()

export async function runScan(o: ScanInput): Promise<Omit<ScanReport, 'items'> & { items: Finding[] }> {
  const started = Date.now()
  const { ctx } = o
  const items: Finding[] = []
  const measures: ScanMeasure[] = []
  const skipped: ScanReport['skipped'] = []
  let checks = 0
  const mine = (pool = new Pool(4))

  const facts: [title: string, now: string, run: () => Promise<unknown>][] = [
    ['Displays, drivers and key settings', 'Checking the basics', o.basics],
    ['Devices, USB ports and firmware', 'Reading every device', () => mine.run(P.HARDWARE, 120_000)],
    ['Windows logs', 'Reading 30 days of logs', () => mine.run(P.EVENTS, 120_000)],
    ['Services, tasks and leftovers', 'Looking for leftovers', () => mine.run(P.windowsScript(CORE_SERVICES.map((s) => s.name).concat('WlanSvc')), 120_000)],
    ['Registry settings', 'Searching for bad tweaks', () => mine.run(P.registryScript(REG_RULES.map(({ path, name }) => ({ path, name })), DEAD_VALUES), 120_000)],
    ['Windows health', 'Checking Windows itself', () => mine.run(P.SYSTEM, 120_000)],
    ['Drives', 'Checking drives and games', () => mine.run(P.storageScript(ctx.games.map((g) => ({ name: g.name, dir: g.dir })).filter((g) => g.dir)), 120_000)],
    ['Network', 'Testing the connection', () => mine.run(P.NETWORK, 120_000)],
    ['Power limits', 'Looking for power limits', () => mine.run(P.POWER, 60_000)],
    ['Kernel memory', 'Weighing driver memory', () => mine.run(P.POOL, 60_000)],
    ['Running programs', 'Watching running programs', () => mine.run(P.PROCESSES, 60_000)]
  ]
  const timed = o.game ? 0 : 4
  const total = facts.length + 1 + timed
  let done = 0
  const step = (now: string, measuring = false): void => o.progress({ done, total, now, measuring })
  const out: Record<string, unknown> = {}
  const failed = (title: string, e: unknown): void => void skipped.push({ title, why: (e as Error).message || 'Windows did not answer' })
  /** A judge that trips over a reading it did not expect loses its own part of the report, not the whole scan. */
  const judge = (title: string, fn: () => { items: Finding[]; checks: number; measures?: ScanMeasure[] }): void => {
    try {
      const r = fn()
      items.push(...r.items)
      checks += r.checks
      if (r.measures) measures.push(...r.measures)
    } catch (e) {
      failed(title, e)
    }
  }

  try {
    step(facts[0][1])
    const waiting = new Set(facts.map((f) => f[1]))
    await Promise.all(
      facts.map(async ([title, now, run]) => {
        try {
          out[title] = await run()
        } catch (e) {
          failed(title, e)
        }
        waiting.delete(now)
        done++
        step([...waiting][0] ?? now)
      })
    )
    const hw = out['Devices, USB ports and firmware'] as HardwareRaw | undefined
    const network = out['Network'] as W.NetworkRaw | undefined
    const events = out['Windows logs'] as W.EventsRaw | undefined
    const windows = out['Services, tasks and leftovers'] as W.WindowsRaw | undefined
    const storage = out['Drives'] as W.StorageRaw | undefined
    const processes = out['Running programs'] as W.ProcessesRaw | undefined
    const primary = Array.isArray(network?.adapters) ? network.adapters.find((a) => a.primary) : undefined
    const wifi = /wi-?fi|wireless|802\.11|wlan/i.test(`${primary?.what} ${primary?.name}`)
    const hasWifi = !!hw && parseDevices(hw.devices).some((d) => d.cls === 'Net' && /wi-?fi|wireless|802\.11|wlan/i.test(d.name) && !/direct|virtual/i.test(d.name))

    step('Asking the internet')
    const online = network ? await checkOnline(network).catch(() => null) : null
    done++

    const basics = out['Displays, drivers and key settings'] as CheckItem[] | undefined
    if (basics) {
      // Windows often knows a screen only as "Generic PnP Monitor"; the graphics card has its real name.
      const screens = new Map(arr(hw?.screens).map((l) => l.split('\t')).map((f) => [f[0], f[1]]))
      items.push(...basics.map((i) => ({ ...i, area: areaOf(i.id), title: i.title.replace(/^Generic (PnP )?Monitor/i, (m) => screens.get(i.id.slice('display:'.length)) || m) })))
      checks += basics.length
    }
    if (hw) judge('Devices, USB ports and firmware', () => judgeHardware(hw, ctx))
    if (events) judge('Windows logs', () => W.judgeEvents(events, ctx, hw ? parseDevices(hw.devices).map((d) => d.name) : []))
    if (windows) {
      judge('Services, tasks and leftovers', () => W.judgeWindows(windows, ctx, hasWifi, hw?.cpu.threads ?? 0))
      if (!windows.bcd) skipped.push({ title: 'Start-up options', why: 'Needs administrator rights' })
    }
    const reg = out['Registry settings'] as W.RegistryRaw | undefined
    if (reg) judge('Registry settings', () => W.judgeRegistry(reg, ctx))
    const system = out['Windows health'] as W.SystemRaw | undefined
    if (system) judge('Windows health', () => W.judgeSystem(system, ctx))
    const power = out['Power limits'] as W.PowerRaw | undefined
    if (power) judge('Power limits', () => W.judgePower(power, ctx))
    if (storage) judge('Drives', () => W.judgeStorage(storage, ctx, events?.defrag ?? null))
    const kernel = out['Kernel memory'] as W.PoolRaw | undefined
    if (kernel) judge('Kernel memory', () => W.judgePool(kernel, ctx))
    if (processes) judge('Running programs', () => W.judgeProcesses(processes, ctx))
    if (network) judge('Network', () => W.judgeNetwork(network, ctx, online, wifi))
    judge('Your changes', () => W.judgeOwn(ctx, o.sys))

    /* Timed tests, one after the other so they cannot disturb each other. */
    const busy = busyWith(processes)
    let note: string | undefined
    if (o.game) skipped.push({ title: 'Timed tests of drivers, cores, memory and drive', why: `${o.game} is running, and they would make it stutter` })
    else {
      if (busy) note = `${busy} kept the PC busy during the timed tests, so those numbers are shown but slow ones are not held against your PC. For a fair result, close ${busy.includes(' and ') ? 'them' : 'it'} and scan again.`
      const measure = async (title: string, now: string, code: string | null, why: string, use: (r: never) => { items: Finding[]; checks: number; measures?: ScanMeasure[] }): Promise<void> => {
        step(now, true)
        if (!code) skipped.push({ title, why })
        else {
          try {
            const r = await mine.run(code, 90_000)
            judge(title, () => use(r as never))
          } catch (e) {
            failed(title, e)
          }
        }
        done++
      }
      const ssd = !storage || !Array.isArray(storage.disks) || !storage.disks.length || storage.disks.some((d) => d.id === storage.volumes?.find?.((v) => v.letter === 'C')?.disk && (d.media === 'SSD' || d.bus === 'NVMe'))
      await measure('Driver delays', 'Timing every driver', o.sys.isAdmin ? P.traceScript(10_000) : null, 'Needs administrator rights', (r: TraceRaw) => judgeTrace(r, ctx, busy))
      await measure('Processor cores', 'Testing each core', P.CORES, '', (r: { lines: string[] }) => judgeCores(r.lines, ctx, busy))
      await measure('Memory', 'Testing memory', P.MEMORY, '', (r: { line: string }) => judgeMemory(r.line, ctx, hw?.memory ?? [], busy))
      await measure('Drive speed', 'Timing the drive', storage?.testFile ? P.driveScript(storage.testFile) : null, 'Found no file suitable for the test', (r: { line: string }) => judgeDrive(r.line, ctx, ssd, busy))
    }
    step('Done')
    return { at: started, seconds: Math.round((Date.now() - started) / 1000), checks, items: tidy(items), measures, skipped, note, live: true }
  } finally {
    mine.dispose()
    if (pool === mine) pool = null
  }
}
