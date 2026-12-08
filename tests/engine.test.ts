import { describe, expect, it } from 'vitest'
import { mergeBackup, type Backup } from '../src/main/tweaks/engine'

const wifi = { adapter: 'Wi-Fi', key: '*PowerSavingMode', value: '1' }
const eth = { adapter: 'Ethernet', key: '*EEE', value: '1' }

describe('mergeBackup', () => {
  it('adds items the stored backup has not seen and keeps the stored values', () => {
    const stored: Backup = { at: 1, script: { items: [wifi] } }
    const next: Backup = { at: 2, script: { items: [{ ...wifi, value: '0' }, eth] } }
    const m = mergeBackup(stored, next)
    expect(m.at).toBe(1)
    expect((m.script as { items: unknown[] }).items).toEqual([wifi, eth])
  })

  it('accepts a single item that PowerShell did not wrap in an array', () => {
    const stored: Backup = { at: 1, script: { items: { index: 5, v4: '', v6: '' } } }
    const next: Backup = { at: 2, script: { items: { index: 9, v4: '', v6: '' } } }
    expect((mergeBackup(stored, next).script as { items: unknown[] }).items).toEqual([
      { index: 5, v4: '', v6: '' },
      { index: 9, v4: '', v6: '' }
    ])
  })

  it('tells items apart by path and by device name', () => {
    const stored: Backup = { at: 1, script: { items: [{ path: 'A', ack: null }, { name: 'USB\\1' }] } }
    const next: Backup = { at: 2, script: { items: [{ path: 'A', ack: 1 }, { path: 'B', ack: null }, { name: 'USB\\1' }, { name: 'HID\\2' }] } }
    expect((mergeBackup(stored, next).script as { items: unknown[] }).items).toEqual([
      { path: 'A', ack: null },
      { name: 'USB\\1' },
      { path: 'B', ack: null },
      { name: 'HID\\2' }
    ])
  })

  it('keeps the stored backup for tweaks without items', () => {
    const stored: Backup = { at: 1, reg: [{ exists: false }], script: { prev: 'x' } }
    const next: Backup = { at: 2, reg: [{ exists: true }], script: { prev: 'y' } }
    expect(mergeBackup(stored, next)).toBe(stored)
    const empty: Backup = { at: 1, script: null }
    expect(mergeBackup(empty, { at: 2, script: { items: [eth] } })).toBe(empty)
  })
})
