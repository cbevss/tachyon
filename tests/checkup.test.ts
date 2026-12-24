// Checkup judging, bufferbloat grading and hotkey parsing. Pure logic: no PowerShell, no Windows.
import { describe, expect, it } from 'vitest'
import type { CheckupFacts } from '../src/shared/types'
import { evaluate, parseLinkSpeed, setRefreshScript } from '../src/main/checkup'
import { countSpikes, gradeBloat } from '../src/shared/netstats'
import { toAccelerator } from '../src/shared/hotkeys'
import { driftAdvice, stickMagnitude } from '../src/shared/gamepad'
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
  connection: { type: 'ethernet', name: 'Ethernet', description: 'Intel(R) Ethernet Controller I225-V', linkSpeed: '2.5 Gbps' },
  controllers: [],
  startupEnabled: 5,
  uptimeDays: 1
}
const WIFI: CheckupFacts['connection'] = { type: 'wifi', name: 'Wi-Fi', description: 'Intel(R) Wi-Fi 6E AX211', linkSpeed: '1.2 Gbps', ssid: 'Home', signal: 92, channel: 44 }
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

  it('reports Resizable BAR for cards that can use it', () => {
    const find = (gpu: Partial<CheckupFacts['gpus'][0]>, sys = desktop) =>
      evaluate({ ...healthy, gpus: [{ ...healthy.gpus[0], ...gpu }] }, allOn, sys, NOW).find((i) => i.id.startsWith('rebar:'))
    expect(find({ barMb: 256 })?.status).toBe('warn')
    expect(find({ barMb: 16384 })).toMatchObject({ status: 'ok', detail: expect.stringContaining('16 GB') })
    expect(find({ name: 'AMD Radeon RX 9060 XT', barMb: 256 })?.detail).toContain('Smart Access Memory')
    expect(find({ name: 'Intel(R) Arc(TM) B580 Graphics', barMb: 256 })?.status).toBe('warn')
    // Unreadable, a card too old for it, integrated graphics, and laptops (no BIOS switch) say nothing.
    expect(find({ barMb: 0 })).toBeUndefined()
    expect(find({})).toBeUndefined()
    expect(find({ name: 'NVIDIA GeForce GTX 1660', barMb: 256 })).toBeUndefined()
    expect(find({ name: 'AMD Radeon(TM) Graphics', barMb: 256 })).toBeUndefined()
    expect(find({ name: 'Intel(R) Arc(TM) Graphics', barMb: 256 })).toBeUndefined()
    expect(find({ barMb: 256 }, { isLaptop: true })).toBeUndefined()
  })

  it('offers to turn on key changes that are off', () => {
    const states = { ...allOn, 'graphics.hags': 'off' as const, 'power.plan': 'off' as const }
    const k = evaluate(healthy, states, desktop, NOW).find((i) => i.id === 'tweaks:key')!
    expect(k.status).toBe('warn')
    expect(k.fix).toEqual({ kind: 'tweaks', label: 'Turn them on', ids: ['power.plan', 'graphics.hags'] })
  })

  it('does not call Game Mode off or recording on when Windows has them right by itself', () => {
    const states = { ...allOn, 'latency.gamemode': 'off' as const, 'graphics.gamedvr': 'off' as const }
    const key = (over: Partial<CheckupFacts>): unknown => evaluate({ ...healthy, ...over }, states, desktop, NOW).find((i) => i.id === 'tweaks:key')
    expect(key({ gameModeOff: false, recording: false })).toMatchObject({ status: 'ok' })
    expect(key({ gameModeOff: true, recording: false })).toMatchObject({ status: 'warn', fix: { ids: ['latency.gamemode'] } })
    expect(key({ gameModeOff: false, recording: true })).toMatchObject({ status: 'warn', fix: { ids: ['graphics.gamedvr'] } })
  })

  it('does not credit a memory profile on a laptop', () => {
    const f = { ...healthy, memory: [{ configured: 4800, rated: 4800, type: 34, capacityGb: 8 }, { configured: 4800, rated: 4800, type: 34, capacityGb: 8 }] }
    expect(evaluate(f, allOn, { isLaptop: true }, NOW).find((i) => i.id === 'memory:xmp')!.detail).not.toMatch(/profile is on|above the default/)
  })

  it('covers storage, restarts, Wi-Fi and Memory Integrity', () => {
    const f: CheckupFacts = { ...healthy, systemDiskType: 'HDD', systemFreeGb: 12, rebootPending: true, connection: WIFI, hvci: true, startupEnabled: 20 }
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
    const allOff = Object.fromEntries(TWEAKS.map((t) => [t.id, 'off' as const]))
    const pads = [{ name: 'Xbox Wireless Controller', bluetooth: true }]
    for (const f of [{ ...healthy, hvci: true, controllers: pads }, { ...healthy, connection: WIFI }]) {
      const fixes = evaluate(f, allOff, desktop, NOW).flatMap((i) => (i.fix?.kind === 'tweaks' ? i.fix.ids : []))
      expect(fixes.length).toBeGreaterThan(0)
      for (const id of fixes) expect(ids.has(id), id).toBe(true)
    }
    expect(ids.has('latency.hvci')).toBe(true)
  })

  it('judges the Wi-Fi link: weak signal, 2.4 GHz and untuned driver', () => {
    const f = { ...healthy, connection: { ...WIFI, signal: 41, channel: 6 } }
    const items = evaluate(f, { ...allOn, 'net.wifi': 'off', 'net.wifipower': 'unsupported' }, desktop, NOW)
    const by = (id: string) => items.find((i) => i.id === id)
    expect(by('net:signal')?.status).toBe('warn')
    expect(by('net:band')?.status).toBe('info')
    expect(by('net:wifitweaks')?.fix).toEqual({ kind: 'tweaks', label: 'Tune Wi-Fi for games', ids: ['net.wifi'] })
    // A good 5 GHz link with everything tuned only gets the cable suggestion.
    expect(evaluate({ ...healthy, connection: WIFI }, allOn, desktop, NOW).filter((i) => i.id.startsWith('net:')).map((i) => i.id)).toEqual(['net:wifi'])
  })

  it('spots a cable link stuck below gigabit', () => {
    const slow = { ...healthy, connection: { ...healthy.connection, linkSpeed: '100 Mbps' } }
    expect(evaluate(slow, allOn, desktop, NOW).find((i) => i.id === 'net:link')?.status).toBe('info')
    expect(evaluate(healthy, allOn, desktop, NOW).find((i) => i.id === 'net:link')?.status).toBe('ok')
    expect([parseLinkSpeed('1 Gbps'), parseLinkSpeed('2.5 Gbps'), parseLinkSpeed('100 Mbps'), parseLinkSpeed('')]).toEqual([1000, 2500, 100, 0])
  })

  it('advises on controllers: Bluetooth and power saving', () => {
    const pads = [
      { name: 'Xbox Wireless Controller', bluetooth: true },
      { name: 'HID-compliant game controller', bluetooth: true }
    ]
    const items = evaluate({ ...healthy, controllers: pads }, { ...allOn, 'input.usbpower': 'off', 'input.swiftpair': 'off' }, desktop, NOW)
    expect(items.find((i) => i.id === 'pad:bluetooth')?.title).toBe('Xbox Wireless Controller is connected over Bluetooth')
    expect(items.find((i) => i.id === 'pad:tweaks')?.fix).toEqual({ kind: 'tweaks', label: 'Fix controller settings', ids: ['input.usbpower', 'input.swiftpair'] })
    // Swift Pair only matters for Bluetooth pads.
    const wired = evaluate({ ...healthy, controllers: [{ name: 'Controller (Xbox One For Windows)', bluetooth: false }] }, { ...allOn, 'input.swiftpair': 'off' }, desktop, NOW)
    expect(wired.find((i) => i.id === 'pad:tweaks')?.status).toBe('ok')
    expect(wired.find((i) => i.id === 'pad:bluetooth')).toBeUndefined()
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

describe('controller drift', () => {
  it('measures distance from centre, capped at full tilt', () => {
    expect(stickMagnitude(0, 0)).toBe(0)
    expect(stickMagnitude(0.03, -0.04)).toBeCloseTo(0.05)
    expect(stickMagnitude(1, 1)).toBe(1)
    expect(stickMagnitude()).toBe(0)
  })
  it('suggests a dead zone that clears the resting offset', () => {
    expect(driftAdvice(0.01)).toMatchObject({ level: 'ok', offset: 1, deadzone: 4 })
    expect(driftAdvice(0.08)).toMatchObject({ level: 'mild', offset: 8, deadzone: 11 })
    expect(driftAdvice(0.25)).toMatchObject({ level: 'drift', offset: 25, deadzone: 30 })
    expect(driftAdvice(0.9).text).toMatch(/Heavy stick drift/)
    for (const o of [0, 0.05, 0.12, 0.4]) expect(driftAdvice(o).deadzone).toBeGreaterThan(driftAdvice(o).offset)
  })
})
