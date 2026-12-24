// The PowerShell hosts themselves, and the registry helpers every undo relies on. Runs without administrator rights:
// the registry part uses a throwaway key under HKCU.
import { afterAll, describe, expect, it } from 'vitest'
import { Pool, ps, psq } from '../src/main/ps'
import { PRELUDE } from '../src/main/prelude'
import { compileApply, compileRevert, type Backup } from '../src/main/tweaks/engine'
import type { TweakDef } from '../src/main/tweaks/types'
import { runRepair, undoRepair } from '../src/main/scan/fixes'
import type { RepairStep } from '../src/main/scan/judge'

describe.runIf(process.platform === 'win32')('PowerShell hosts', () => {
  it('runs a script straight after the host before it was stopped', async () => {
    const pool = new Pool(1)
    try {
      expect(await pool.run('return 1')).toBe(1)
      pool.dispose()
      // The old process reports its end only now, while the new one is already at work.
      expect(await pool.run('Start-Sleep -Milliseconds 300; return 2')).toBe(2)
    } finally {
      pool.dispose()
    }
  })

  it('does not let a script that timed out take the next one with it', async () => {
    const pool = new Pool(1)
    try {
      expect(await pool.run('return 1')).toBe(1)
      const slow = pool.run('Start-Sleep -Seconds 30; return 0', 300)
      const next = pool.run('Start-Sleep -Milliseconds 300; return 2')
      await expect(slow).rejects.toThrow('Timed out')
      expect(await next).toBe(2)
    } finally {
      pool.dispose()
    }
  })
})

describe.runIf(process.platform === 'win32')('scheduled tasks', () => {
  it('finds the same tasks as Windows does, without going through all of them for each one', async () => {
    // Get-ScheduledTask reads every task on the PC to find one, which made reading all changes take half a minute.
    expect(PRELUDE).not.toMatch(/= Get-ScheduledTask/)
    const r = await ps.run<{ want: string[]; got: string[] }>(`
      $all = @(Get-ScheduledTask | Select-Object -First 12); $list = @($all | ForEach-Object { ,@("$($_.TaskPath)", "$($_.TaskName)") })
      $list += ,@('\\', 'TachyonNoSuchTask'); $list += ,@('\\TachyonNoSuchFolder\\', 'x')
      $line = { "$($_.TaskPath)|$($_.TaskName)|$("$($_.State)" -eq 'Disabled')" }
      return @{ want = @($all | ForEach-Object $line); got = @(Get-TaskList $list | ForEach-Object $line) }`)
    expect(r.want.length).toBe(12)
    expect(r.got).toEqual(r.want)
  })
})

describe.runIf(process.platform === 'win32')('undo of registry changes', () => {
  const top = `TachyonUndoTest-${process.pid}`
  const deep = `HKCU\\Software\\${top}\\a\\b`
  const tweak: TweakDef = {
    id: 't.keys', category: 'latency', title: 't', description: 'd', impact: 1, risk: 'safe', reboot: false,
    reg: [{ path: deep, name: 'One', kind: 'DWord', value: 3 }, { path: deep, name: 'Two', kind: 'DWord', value: 3 }]
  }
  const has = (path: string): Promise<boolean> => ps.run<boolean>(`return (Test-Path -LiteralPath ${psq(path.replace(/^HKCU/, 'HKCU:'))})`)
  const clean = (): Promise<unknown> => ps.run(`[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('Software\\${top}', $false); return 1`)
  afterAll(async () => {
    await clean()
    ps.dispose()
  })

  it('takes away the keys it had to create', async () => {
    const backup = await ps.run<Backup>(compileApply(tweak))
    expect(await has(deep)).toBe(true)
    await ps.run(compileRevert(tweak, backup))
    expect(await has(`HKCU\\Software\\${top}`)).toBe(false)
  })

  it('leaves a key that was already there, even an empty one', async () => {
    await ps.run(`[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\\${top}\\a').Close(); return 1`)
    const backup = await ps.run<Backup>(compileApply(tweak))
    await ps.run(compileRevert(tweak, backup))
    expect(await has(deep)).toBe(false)
    expect(await has(`HKCU\\Software\\${top}\\a`)).toBe(true)
    await clean()
  })

  it('leaves a key it created once something else is stored in it', async () => {
    const backup = await ps.run<Backup>(compileApply(tweak))
    await ps.run(`Write-Reg ${psq(deep)} 'Other' 'DWord' 1; return 1`)
    await ps.run(compileRevert(tweak, backup))
    expect(await ps.run(`return (Read-Reg ${psq(deep)} 'Other').value`)).toBe(1)
    expect(await ps.run(`return (Read-Reg ${psq(deep)} 'One').exists`)).toBe(false)
    await clean()
  })

  it('repairs Path without losing what was added in the meantime', async () => {
    const key = `HKCU\\Software\\${top}`
    const read = (): Promise<string> => ps.run<string>(`$r = Read-Reg ${psq(key)} 'Path'; return "$($r.kind) $($r.value)"`)
    const write = (v: string): Promise<unknown> => ps.run(`Write-Reg ${psq(key)} 'Path' 'ExpandString' ${psq(v)}; return 1`)
    const before = '%SystemRoot%\\system32;C:\\TachyonGone\\a;C:\\Windows;C:\\TachyonGone\\b;'
    const steps: RepairStep[] = [{ do: 'path', key, remove: ['C:\\TachyonGone\\a', 'C:\\TachyonGone\\b'], add: [] }]
    await write(before)
    const state = await runRepair(steps)
    expect(await read()).toBe('ExpandString %SystemRoot%\\system32;C:\\Windows;')
    await undoRepair({ steps, state })
    expect(await read()).toBe(`ExpandString ${before}`)
    // Installed after the scan, before the repair: stays. Installed after the repair: stays when it is undone.
    await write(`${before}C:\\New1`)
    const later = await runRepair(steps)
    expect(await read()).toBe('ExpandString %SystemRoot%\\system32;C:\\Windows;C:\\New1')
    await write('%SystemRoot%\\system32;C:\\Windows;C:\\New1;C:\\New2')
    await undoRepair({ steps, state: later })
    expect(await read()).toBe('ExpandString %SystemRoot%\\system32;C:\\Windows;C:\\New1;C:\\New2;C:\\TachyonGone\\a;C:\\TachyonGone\\b')
    const back: RepairStep[] = [{ do: 'path', key, remove: [], add: ['%SystemRoot%\\system32'] }]
    await write('C:\\Windows')
    const added = await runRepair(back)
    expect(await read()).toBe('ExpandString %SystemRoot%\\system32;C:\\Windows')
    await undoRepair({ steps: back, state: added })
    expect(await read()).toBe('ExpandString C:\\Windows')
    await clean()
  })

  it('does the same for lists of values, which the scan repairs use', async () => {
    const wants = [{ path: deep, name: 'One', kind: 'DWord', value: 1 }, { path: deep, name: 'Two', kind: 'String', value: 'x' }]
    const state = await ps.run(`return (Set-RegWants ${psq(wants)})`)
    expect(await has(deep)).toBe(true)
    await ps.run(`Restore-RegWants ${psq(state)}; return 1`)
    expect(await has(`HKCU\\Software\\${top}`)).toBe(false)
  })
})
