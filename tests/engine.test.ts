import { describe, expect, it } from 'vitest'
import { compileApply, compileCheck, compileRevert, mergeBackup, type Backup } from '../src/main/tweaks/engine'
import { TWEAKS } from '../src/main/tweaks/catalog'
import type { TweakDef } from '../src/main/tweaks/types'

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

describe('turning a change off', () => {
  const reg: TweakDef = {
    id: 't.reg', category: 'latency', title: 't', description: 'd', impact: 1, risk: 'safe', reboot: false,
    reg: [{ path: 'HKLM\\SOFTWARE\\X', name: 'A', kind: 'DWord', value: 1, def: 0 }, { path: 'HKLM\\SOFTWARE\\X', name: 'B', kind: 'DWord', value: 5 }],
    services: [{ name: 'Svc', start: 4, def: 3 }]
  }

  it('falls back to the Windows default when the saved value is the tuned one', () => {
    const s = compileRevert(reg, { at: 1, reg: [{ exists: true, kind: 'DWord', value: 1 }, { exists: true, kind: 'DWord', value: 5 }], svc: [4] })
    // Each value is restored, then checked: still tuned means the backup was taken too late.
    expect(s).toContain(`if (Test-RegEq 'HKLM\\SOFTWARE\\X' 'A' 1) { Write-Reg 'HKLM\\SOFTWARE\\X' 'A' 'DWord' 0 }`)
    expect(s).toContain(`if (Test-RegEq 'HKLM\\SOFTWARE\\X' 'B' 5) { Remove-Reg 'HKLM\\SOFTWARE\\X' 'B' }`)
    expect(s).toContain('if ($p -eq 4) { $p = 3 }')
  })

  it('uses defaults when there is no backup at all', () => {
    const s = compileRevert(reg, undefined)
    expect(s).toContain(`else { Write-Reg 'HKLM\\SOFTWARE\\X' 'A' 'DWord' 0 }`)
    expect(s).toContain(`else { Remove-Reg 'HKLM\\SOFTWARE\\X' 'B' }`)
  })

  it('leaves a service alone while another one needs it, but still puts it back', () => {
    const t: TweakDef = { ...reg, reg: undefined, services: [{ name: 'Sharing', start: 4, def: 3, unless: 'User' }] }
    const guard = "-and $null -eq (Get-SvcStart 'User')"
    expect(compileCheck(t)).toContain(guard)
    expect(compileApply(t)).toContain(guard)
    // It can have been switched off before the other one was installed.
    expect(compileRevert(t, { at: 1, svc: [3] })).not.toContain(guard)
    expect(compileCheck(reg)).not.toContain('-and')
  })

  it('gives every scripted change a way back without a backup, or marks it as on by default', () => {
    for (const t of TWEAKS.filter((x) => x.script && !x.inherent)) {
      // A revert that returns straight away when there is no saved state can never turn the change off.
      expect(/^\s*if \(\$null -eq \$State\) \{ return \}\s*$/m.test(t.script!.revert), t.id).toBe(false)
    }
  })
})
