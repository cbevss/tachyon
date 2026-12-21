import { describe, expect, it } from 'vitest'
import { advise, modernCpu, pcTraits } from '../src/shared/advice'
import { RECOMMENDED } from '../src/shared/catalog-meta'
import type { SystemInfo } from '../src/shared/types'
import { TWEAKS } from '../src/main/tweaks/catalog'

const desktop: SystemInfo = {
  cpu: 'AMD Ryzen 7 7700 8-Core Processor', cores: 8, threads: 16, gpus: ['AMD Radeon RX 9060 XT'], ramGb: 32, os: 'Windows 11 Pro', build: '26100.1',
  machine: 'PC', isAdmin: true, isLaptop: false, gpuVendors: ['amd'], vramGb: 16, systemDisk: 'SSD', win11: true, insider: false, managed: false,
  hasBattery: false, oneDriveFolders: false, printers: 0, xboxApp: false, bluetooth: true, virtualMachine: false
}
const laptop: SystemInfo = { ...desktop, cpu: 'Intel(R) Core(TM) i5-1135G7 @ 2.40GHz', isLaptop: true, hasBattery: true, ramGb: 8, vramGb: 1, gpuVendors: ['intel'] }
const level = (id: string, s: SystemInfo): string => advise(id, s).level

describe('advice', () => {
  it('only names changes that exist', () => {
    const ids = new Set(TWEAKS.map((t) => t.id))
    for (const id of RECOMMENDED) expect(ids.has(id), id).toBe(true)
    // Every rule key is exercised through advise(); a typo would silently never fire.
    for (const id of ['power.plan', 'power.parking', 'power.aspm', 'power.usb', 'power.throttling', 'power.hibernate', 'latency.dyntick', 'latency.hvci', 'graphics.hags', 'graphics.msi', 'memory.compression', 'memory.pagingexec', 'services.sysmain', 'services.spooler', 'services.xbox', 'debloat.onedrive', 'debloat.oem', 'updates.defer', 'privacy.location', 'graphics.ulps', 'graphics.nvidia', 'privacy.bgapps', 'visuals.effects', 'visuals.transparency'])
      expect(ids.has(id), id).toBe(true)
  })

  it('always gives a reason when it says avoid', () => {
    for (const s of [desktop, laptop, { ...desktop, managed: true }, { ...desktop, virtualMachine: true }, { ...laptop, systemDisk: 'HDD' as const, printers: 2, xboxApp: true, oneDriveFolders: true, insider: true }])
      for (const t of TWEAKS) {
        const a = advise(t.id, s)
        if (a.level === 'avoid') expect(a.reason?.length ?? 0, t.id).toBeGreaterThan(30)
      }
  })

  it('keeps battery-hungry changes off laptops and recommends them on desktops', () => {
    for (const id of ['power.plan', 'power.parking', 'power.aspm', 'power.usb', 'power.hibernate', 'latency.dyntick']) expect(level(id, laptop), id).toBe('avoid')
    expect(level('power.plan', desktop)).toBe('recommended')
    expect(level('power.parking', desktop)).toBe('recommended')
    expect(level('power.hibernate', desktop)).toBe('neutral')
  })

  it('follows memory, graphics and storage', () => {
    expect(level('memory.compression', { ...desktop, ramGb: 16 })).toBe('avoid')
    expect(level('memory.compression', desktop)).toBe('neutral')
    expect(level('memory.pagingexec', desktop)).toBe('recommended')
    expect(level('memory.pagingexec', laptop)).toBe('avoid')
    expect(level('graphics.hags', { ...desktop, vramGb: 4 })).toBe('avoid')
    expect(level('graphics.hags', desktop)).toBe('recommended')
    expect(level('graphics.hags', { ...desktop, vramGb: 0 })).toBe('recommended')
    expect(level('services.sysmain', { ...desktop, systemDisk: 'HDD' })).toBe('avoid')
    expect(level('visuals.effects', laptop)).toBe('recommended')
    expect(level('visuals.effects', desktop)).toBe('neutral')
  })

  it('follows what is installed and how Windows is set up', () => {
    expect(level('services.spooler', { ...desktop, printers: 1 })).toBe('avoid')
    expect(level('services.xbox', { ...desktop, xboxApp: true })).toBe('avoid')
    expect(level('debloat.onedrive', { ...desktop, oneDriveFolders: true })).toBe('avoid')
    expect(level('updates.defer', { ...desktop, insider: true })).toBe('avoid')
    expect(level('privacy.telemetry', { ...desktop, managed: true })).toBe('avoid')
    expect(level('latency.priosep', { ...desktop, managed: true })).toBe('recommended')
    expect(level('latency.hvci', desktop)).toBe('avoid')
    expect(advise('latency.hvci', desktop).reason).toContain('Ryzen 7 7700')
  })

  it('rates the changes added in 1.5', () => {
    expect(level('latency.vbs', desktop)).toBe('avoid')
    expect(level('latency.spectre', desktop)).toBe('avoid')
    expect(level('services.bluetooth', desktop)).toBe('avoid')
    expect(level('services.bluetooth', { ...desktop, bluetooth: false })).not.toBe('avoid')
    expect(level('net.teredo', { ...desktop, xboxApp: true })).toBe('avoid')
    expect(level('net.teredo', desktop)).not.toBe('avoid')
    expect(level('power.boost', desktop)).toBe('recommended')
    expect(level('power.boost', laptop)).toBe('avoid')
    expect(level('power.epp', laptop)).toBe('avoid')
    expect(level('power.disk', laptop)).toBe('avoid')
    expect(level('memory.ntfsmem', desktop)).toBe('recommended')
    expect(level('privacy.ads', desktop)).toBe('recommended')
  })

  it('falls back to the general list when specs are unknown', () => {
    expect(level('power.plan', null as unknown as SystemInfo)).toBe('recommended')
    expect(level('latency.hvci', null as unknown as SystemInfo)).toBe('neutral')
  })

  it('recognizes processors that run Memory Integrity in hardware', () => {
    expect(modernCpu('AMD Ryzen 7 7700 8-Core Processor')).toBe(true)
    expect(modernCpu('AMD Ryzen 5 1600 Six-Core Processor')).toBe(false)
    expect(modernCpu('Intel(R) Core(TM) i7-6700K CPU @ 4.00GHz')).toBe(false)
    expect(modernCpu('Intel(R) Core(TM) i5-12400F')).toBe(true)
    expect(modernCpu('Intel(R) Core(TM) Ultra 7 265K')).toBe(true)
  })

  it('describes the PC', () => {
    expect(pcTraits(desktop)).toEqual(['Desktop', '32 GB memory', '16 GB video memory', 'Windows on an SSD', 'Windows 11'])
  })
})
