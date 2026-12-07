import { describe, it, expect, afterAll } from 'vitest'
import { ps } from '../src/main/ps'
import { TWEAKS } from '../src/main/tweaks/catalog'
import { TweakEngine } from '../src/main/tweaks/engine'
import * as native from '../src/main/native'

afterAll(() => ps.dispose())

describe('smoke', () => {
  it('runs PowerShell', async () => {
    expect(await ps.run('return 1 + 1')).toBe(2)
    await expect(ps.run('throw "boom"')).rejects.toThrow('boom')
  })
  it('reads status of every tweak', async () => {
    const e = new TweakEngine(TWEAKS, { get: () => undefined, set() {}, delete() {} })
    const t0 = Date.now()
    const st = await e.statusAll()
    console.log('status ms', Date.now() - t0)
    console.table(Object.entries(st).map(([id, s]) => ({ id, s })))
    expect(Object.keys(st).length).toBe(TWEAKS.length)
  })
  it('native calls work', () => {
    const procs = native.listProcesses()
    expect(procs.length).toBeGreaterThan(10)
    const me = procs.find((p) => p.pid === process.pid)
    expect(me?.exe.toLowerCase()).toContain('node')
    expect(native.processPath(process.pid)?.toLowerCase()).toContain('node')
    console.log('timer', native.queryTimerResolution(), 'windows', native.windowedPids().size, 'fg', native.foregroundPid(), 'prio', native.getPriority(process.pid), 'mem', native.memoryLists())
  })
})
