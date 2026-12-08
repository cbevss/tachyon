// Checkup judging, bufferbloat grading and hotkey parsing. Pure logic: no PowerShell, no Windows.
import { describe, expect, it } from 'vitest'
import type { CheckupFacts } from '../src/shared/types'
import { evaluate, setRefreshScript } from '../src/main/checkup'
import { countSpikes, gradeBloat } from '../src/shared/netstats'
import { toAccelerator } from '../src/shared/hotkeys'
import { TWEAKS } from '../src/main/tweaks/catalog'

const NOW = new Date('2026-12-08T12:00:00Z')

const healthy: CheckupFacts = {
  displays: [{ device: '\\\\.\\DISPLAY1', name: 'Generic PnP Monitor', width: 2560, height: 1440, hz: 165, maxHz: 165 }],
  memory: [
    { configured: 6000, rated: 4800, type: 34, capacityGb: 16 },
    { configured: 6000, rated: 4800, type: 34, capacityGb: 16 }
  ],
  gpus: [{ name: 'NVIDIA GeForce RTX 4070', driverVersion: '32.0.15.6614', driverDate: '2026-11-20' }],
  hvci: false,
  systemDiskType: 'SSD',
  systemFreeGb: 400,
  systemSizeGb: 1000,
  rebootPending: false,
  wifi: false,
  ethernet: true,
  startupEnabled: 5,
  uptimeDays: 1
}
const allOn = Object.fromEntries(TWEAKS.map((t) => [t.id, 'applied' as const]))
const desktop = { isLaptop: false }

describe('checkup', () => {
  it('finds nothing wrong on a well set up PC', () => {
    const items = evaluate(healthy, allOn, desktop, NOW)
    expect(items.filter((i) => i.status !== 'ok')).toEqual([])
  })

  it('flags a monitor below its top refresh rate and offers the fix', () => {
    const f = { ...healthy, displays: [{ ...healthy.displays[0], hz: 60, maxHz: 144 }] }
    const d = evaluate(f, allOn, desktop, NOW).find((i) => i.id.startsWith('display:'))!
    expect(d.status).toBe('warn')
    expect(d.fix).toEqual({ kind: 'refresh', label: 'Switch to 144 Hz', device: '\\\\.\\DISPLAY1', hz: 144 })
  })

  it('flags default-speed memory and a single stick on desktops only', () => {
    const f = { ...healthy, memory: [{ configured: 2133, rated: 2133, type: 26, capacityGb: 8 }] }
    const ids = (sys: { isLaptop: boolean }): string[] => evaluate(f, allOn, sys, NOW).filter((i) => i.status === 'warn').map((i) => i.id)
    expect(ids(desktop)).toEqual(expect.arrayContaining(['memory:xmp', 'memory:channels']))
    expect(ids({ isLaptop: true })).not.toContain('memory:xmp')
    expect(ids({ isLaptop: true })).not.toContain('memory:channels')
  })

  it('flags an old GPU driver with the vendor download page', () => {
    const f = { ...healthy, gpus: [{ name: 'AMD Radeon RX 6700 XT', driverVersion: '31.0.1', driverDate: '2025-10-01' }] }
    const g = evaluate(f, allOn, desktop, NOW).find((i) => i.id.startsWith('gpu:'))!
    expect(g.status).toBe('warn')
    expect(g.fix).toMatchObject({ kind: 'link', url: 'https://www.amd.com/en/support/download/drivers.html' })
  })

  it('offers to turn on key changes that are off', () => {
    const states = { ...allOn, 'graphics.hags': 'off' as const, 'power.plan': 'off' as const }
    const k = evaluate(healthy, states, desktop, NOW).find((i) => i.id === 'tweaks:key')!
    expect(k.status).toBe('warn')
    expect(k.fix).toEqual({ kind: 'tweaks', label: 'Turn them on', ids: ['power.plan', 'graphics.hags'] })
  })

  it('covers storage, restarts, Wi-Fi and Memory Integrity', () => {
    const f: CheckupFacts = { ...healthy, systemDiskType: 'HDD', systemFreeGb: 12, rebootPending: true, wifi: true, ethernet: false, hvci: true, startupEnabled: 20 }
    const items = evaluate(f, allOn, desktop, NOW)
    const by = (id: string): string | undefined => items.find((i) => i.id === id)?.status
    expect(by('disk:type')).toBe('warn')
    expect(by('disk:space')).toBe('warn')
    expect(by('reboot')).toBe('warn')
    expect(by('net:wifi')).toBe('info')
    expect(by('hvci')).toBe('info')
    expect(by('startup')).toBe('info')
    // Problems come first.
    expect(items.findIndex((i) => i.status === 'ok')).toBeGreaterThan(items.findLastIndex((i) => i.status === 'warn'))
  })

  it('every change a fix turns on exists', () => {
    const ids = new Set(TWEAKS.map((t) => t.id))
    const f = { ...healthy, hvci: true }
    for (const i of evaluate(f, {}, desktop, NOW)) if (i.fix?.kind === 'tweaks') for (const id of i.fix.ids) expect(ids.has(id), id).toBe(true)
    expect(ids.has('latency.hvci')).toBe(true)
  })

  it('quotes the display name it is given', () => {
    expect(setRefreshScript("\\\\.\\DISPLAY1'; rm", 144)).toContain("SetRefresh('\\\\.\\DISPLAY1''; rm', 144)")
  })
})

describe('bufferbloat and spikes', () => {
  it('grades extra delay under load', () => {
    expect([undefined, 2, 10, 45, 150, 300, 900].map(gradeBloat)).toEqual(['?', 'A+', 'A', 'B', 'C', 'D', 'F'])
  })
  it('counts probes far above the median', () => {
    expect(countSpikes([20, 21, 19, 90, 20, null, 120])).toBe(2)
    expect(countSpikes([null])).toBe(0)
  })
})

describe('hotkeys', () => {
  const k = (code: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}): string | null =>
    toAccelerator({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods })
  it('builds accelerators', () => {
    expect(k('KeyG', { ctrlKey: true, shiftKey: true })).toBe('Ctrl+Shift+G')
    expect(k('Digit5', { altKey: true })).toBe('Alt+5')
    expect(k('F9')).toBe('F9')
    expect(k('Numpad7', { ctrlKey: true })).toBe('Ctrl+num7')
  })
  it('refuses keys that would fire while typing', () => {
    expect(k('KeyG')).toBeNull()
    expect(k('ShiftLeft', { shiftKey: true })).toBeNull()
  })
})
