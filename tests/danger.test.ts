import { describe, expect, it } from 'vitest'
import { advise } from '../src/shared/advice'
import { NEW_IN_THIS_VERSION, PRESETS, RECOMMENDED } from '../src/shared/catalog-meta'
import type { SystemInfo } from '../src/shared/types'
import { PLAN_SETTINGS, TWEAKS } from '../src/main/tweaks/catalog'

const desktop: SystemInfo = {
  cpu: 'AMD Ryzen 7 7700 8-Core Processor', cores: 8, threads: 16, gpus: ['AMD Radeon RX 9060 XT'], ramGb: 32, os: 'Windows 11 Pro', build: '26100.1',
  machine: 'PC', isAdmin: true, isLaptop: false, gpuVendors: ['amd'], vramGb: 16, systemDisk: 'SSD', win11: true, insider: false, managed: false,
  hasBattery: false, oneDriveFolders: false, printers: 0, xboxApp: false, bluetooth: true, virtualMachine: false
}
const laptop: SystemInfo = { ...desktop, isLaptop: true, hasBattery: true, ramGb: 8, systemDisk: 'HDD' }
const dangerous = TWEAKS.filter((t) => t.risk === 'dangerous')

describe('dangerous changes', () => {
  it('each explain the danger in full', () => {
    expect(dangerous.length).toBeGreaterThan(8)
    for (const t of dangerous) expect((t.warning ?? '').length, t.id).toBeGreaterThan(150)
  })

  it('are never part of a preset or the recommended list', () => {
    const ids = new Set(dangerous.map((t) => t.id))
    for (const p of PRESETS) for (const id of p.tweaks) expect(ids.has(id), `${p.id}: ${id}`).toBe(false)
    for (const id of RECOMMENDED) expect(ids.has(id), id).toBe(false)
  })

  it('are never recommended for any PC', () => {
    for (const t of dangerous) for (const s of [desktop, laptop, null]) expect(advise(t.id, s).level, t.id).not.toBe('recommended')
  })

  it('cover the security protections', () => {
    for (const t of TWEAKS.filter((x) => x.category === 'security' && x.id !== 'security.uacdim')) expect(t.risk, t.id).toBe('dangerous')
    for (const id of ['latency.hvci', 'latency.vbs', 'latency.spectre', 'latency.mitigations', 'memory.pagefile', 'updates.auto', 'updates.off', 'features.ssh', 'power.idle']) {
      expect(TWEAKS.find((t) => t.id === id)?.risk, id).toBe('dangerous')
    }
  })
})

describe('turning changes on and off independently', () => {
  it('no two changes write the same registry value', () => {
    const seen = new Map<string, string>()
    const clashes: string[] = []
    for (const t of TWEAKS) {
      for (const r of t.reg ?? []) {
        const key = `${r.path}\\${r.name}`.toLowerCase()
        const other = seen.get(key)
        if (other && other !== t.id) clashes.push(`${other} and ${t.id}: ${r.path}\\${r.name}`)
        seen.set(key, t.id)
      }
    }
    expect(clashes).toEqual([])
  })

  it('no two changes control the same service', () => {
    const seen = new Map<string, string>()
    const clashes: string[] = []
    for (const t of TWEAKS) {
      for (const s of t.services ?? []) {
        const other = seen.get(s.name.toLowerCase())
        if (other && other !== t.id) clashes.push(`${other} and ${t.id}: ${s.name}`)
        seen.set(s.name.toLowerCase(), t.id)
      }
    }
    expect(clashes).toEqual([])
  })

  it('every service change knows the Windows default to go back to', () => {
    for (const t of TWEAKS) for (const s of t.services ?? []) expect([2, 3, 4].includes(s.def as number), `${t.id}: ${s.name}`).toBe(true)
  })

  it('every scripted change can be checked, applied and reverted', () => {
    for (const t of TWEAKS.filter((x) => x.script)) {
      for (const k of ['check', 'apply', 'revert'] as const) expect((t.script![k] ?? '').trim().length, `${t.id} ${k}`).toBeGreaterThan(10)
    }
  })
})

describe('new in this version', () => {
  it('only lists changes that exist', () => {
    const ids = new Set(TWEAKS.map((t) => t.id))
    for (const id of NEW_IN_THIS_VERSION) expect(ids.has(id), id).toBe(true)
  })
})

describe('Tachyon power plan', () => {
  it('sets each power setting once, by GUID, and leaves idle states alone', () => {
    const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    const seen = new Set<string>()
    for (const [sub, setting, value] of PLAN_SETTINGS) {
      expect(sub, setting).toMatch(guid)
      expect(setting).toMatch(guid)
      expect(Number.isInteger(value) && value >= 0, setting).toBe(true)
      expect(seen.has(setting), `${setting} set twice`).toBe(false)
      seen.add(setting)
    }
    expect(PLAN_SETTINGS.length).toBeGreaterThan(50)
    // Processor idle disable is the separate dangerous change; the plan must never include it.
    expect(seen.has('5d76a2ca-e8c0-402f-a133-2158492d58ad')).toBe(false)
  })
})
