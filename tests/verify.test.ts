// Verifies every optimization Tachyon can run.
//
// Always: every generated PowerShell script (status check, apply, revert with and without a
// backup) parses cleanly, and every tweak has a unique id, a known category and a description.
//
// With TACHYON_ROUNDTRIP=1 in an elevated shell: each tweak is applied, checked, reverted and
// checked again on this PC, and the original state must come back. This changes real system
// settings for a few seconds each, so it never runs by default.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import { CATEGORIES, PRESETS } from '../src/shared/catalog-meta'
import { ps, psq } from '../src/main/ps'
import { PRELUDE } from '../src/main/prelude'
import { TWEAKS } from '../src/main/tweaks/catalog'
import { compileApply, compileCheck, compileRevert, TweakEngine, type Backup } from '../src/main/tweaks/engine'
import { decodeShare, encodeShare } from '../src/main/sharecode'
import { BOOST_SCRIPTS } from '../src/main/boosts'
import { PS as NET_SCRIPTS } from '../src/main/network'
import { BLOAT_APPS, OWN_INSTALLED, REMOVE_EDGE, REMOVE_ONEDRIVE, REMOVE_SCRIPT, RESTORE_ONEDRIVE, RESTORE_SCRIPT } from '../src/main/debloat'
import { QOS_OFF, QOS_ON } from '../src/main/games'
import { FACTS_SCRIPT, setRefreshScript } from '../src/main/checkup'
import * as PROBES from '../src/main/scan/probes'
import { stepScript, undoScript } from '../src/main/scan/fixes'
import type { RepairStep } from '../src/main/scan/judge'

afterAll(() => ps.dispose())

const FAKE_BACKUP: Backup = { at: 0, reg: [{ exists: true, kind: 'DWord', value: 1 }], svc: [3], script: { any: 'thing' } }

describe('catalog', () => {
  it('has unique ids, known categories and real descriptions', () => {
    const ids = new Set<string>()
    for (const t of TWEAKS) {
      expect(ids.has(t.id), t.id).toBe(false)
      ids.add(t.id)
      expect(CATEGORIES.some((c) => c.id === t.category), t.id).toBe(true)
      expect(t.description.length, t.id).toBeGreaterThan(40)
      expect(t.reg?.length || t.services?.length || t.script || t.native, `${t.id} does nothing`).toBeTruthy()
    }
  })

  it('presets only reference real tweaks', () => {
    const ids = new Set(TWEAKS.map((t) => t.id))
    for (const p of PRESETS) for (const id of p.tweaks) expect(ids.has(id), `${p.id}: ${id}`).toBe(true)
  })

  it('share codes round-trip', () => {
    const ids = new Set(TWEAKS.map((t) => t.id))
    const payload = { v: 1 as const, name: 'Test', tweaks: PRESETS[1].tweaks }
    const code = encodeShare(payload)
    expect(code.startsWith('TCHY1.')).toBe(true)
    expect(decodeShare(code, ids)).toEqual(payload)
    expect(() => decodeShare('TCHY1.garbage!!', ids)).toThrow()
  })
})

describe('generated PowerShell', () => {
  it('parses without errors', async () => {
    const scripts: { name: string; code: string }[] = [{ name: 'prelude', code: PRELUDE }]
    for (const b of BOOST_SCRIPTS) scripts.push({ name: `boost ${b.id}`, code: b.code })
    const match = psq(BLOAT_APPS[0].match)
    scripts.push(
      { name: 'network trace', code: NET_SCRIPTS.trace('example.com', 24) },
      { name: 'network current DNS', code: NET_SCRIPTS.currentDns },
      { name: 'network set DNS', code: NET_SCRIPTS.setDns(['1.1.1.1', '2606:4700:4700::1111']) },
      { name: 'network restore DNS', code: NET_SCRIPTS.restoreDns({ items: [{ index: 3, v4: '1.1.1.1', v6: '' }] }) },
      { name: 'network restore DNS (no backup)', code: NET_SCRIPTS.restoreDns(undefined) },
      { name: 'network connections', code: NET_SCRIPTS.connections(1234) },
      { name: 'network connection info', code: NET_SCRIPTS.connection },
      { name: 'network primary adapter', code: NET_SCRIPTS.primaryId },
      { name: 'debloat remove', code: `$Match = ${match}; $Everyone = $true\n${REMOVE_SCRIPT}` },
      { name: 'debloat restore', code: `$Match = ${match}\n${RESTORE_SCRIPT}` },
      { name: 'debloat own programs', code: OWN_INSTALLED },
      { name: 'debloat remove Edge', code: REMOVE_EDGE },
      { name: 'debloat remove OneDrive', code: REMOVE_ONEDRIVE },
      { name: 'debloat restore OneDrive', code: RESTORE_ONEDRIVE },
      { name: 'game network priority on', code: `$Exe = 'C:\\Games\\game.exe'\n${QOS_ON}` },
      { name: 'game network priority off', code: `$Exe = 'C:\\Games\\game.exe'\n${QOS_OFF}` },
      { name: 'checkup facts', code: FACTS_SCRIPT },
      { name: 'checkup refresh rate', code: setRefreshScript('\\\\.\\DISPLAY1', 144) }
    )
    for (const n of ['HARDWARE', 'POOL', 'EVENTS', 'SYSTEM', 'POWER', 'PROCESSES', 'NETWORK', 'CORES', 'MEMORY'] as const) scripts.push({ name: `scan ${n}`, code: PROBES[n] })
    const nasty = "C:\\Games\\Tom's $x `game`"
    scripts.push(
      { name: 'scan registry', code: PROBES.registryScript([{ path: 'HKLM\\X', name: "It's" }], [{ path: 'HKLM\\X', name: 'Y', file: 'ntoskrnl.exe' }]) },
      { name: 'scan windows', code: PROBES.windowsScript(['Audiosrv']) },
      { name: 'scan storage', code: PROBES.storageScript([{ name: "Tom's game", dir: nasty }]) },
      { name: 'scan drive', code: PROBES.driveScript(nasty) },
      { name: 'scan trace', code: PROBES.traceScript(1000) }
    )
    const steps: RepairStep[] = [
      { do: 'reg', wants: [{ path: 'HKLM\\X', name: nasty, kind: 'String', value: null }] }, { do: 'service', name: "It's", start: 4 }, { do: 'bcd', name: 'numproc' }, { do: 'bcd', name: 'debug' }, { do: 'task', path: '\\', name: nasty },
      { do: 'hosts', lines: ["0.0.0.0 it's.example $x"] }, { do: 'power', sub: 'a', setting: 'b', value: 100 }, { do: 'autotuning' }, { do: 'rss' }, { do: 'mtu', adapter: "Tom's cable", value: 1492 }, { do: 'pagefile' }, { do: 'time' }, { do: 'wmi' }, { do: 'counters' },
      { do: 'device', id: 'PCI\\VEN_1&DEV_2\\3&4' }, { do: 'scandisk', letter: 'C' }, { do: 'path', key: 'HKLM\\X', remove: [nasty], add: ['%SystemRoot%'] }
    ]
    for (const s of steps) {
      scripts.push({ name: `repair ${s.do}`, code: stepScript(s) })
      const undo = undoScript(s)
      if (undo) scripts.push({ name: `undo ${s.do}`, code: undo })
    }
    for (const t of TWEAKS.filter((x) => !x.native)) {
      scripts.push({ name: `${t.id} check`, code: compileCheck(t) })
      scripts.push({ name: `${t.id} apply`, code: compileApply(t) })
      scripts.push({ name: `${t.id} revert`, code: compileRevert(t, FAKE_BACKUP) })
      scripts.push({ name: `${t.id} revert (no backup)`, code: compileRevert(t, undefined) })
    }
    const errors = await ps.run<{ name: string; error: string }[] | null>(
      `$out = @()
       foreach ($s in ${psq(scripts)}) {
         $tok = $null; $err = $null
         [void][System.Management.Automation.Language.Parser]::ParseInput($s.code, [ref]$tok, [ref]$err)
         foreach ($e in @($err)) { if ($e) { $out += @{ name = $s.name; error = "$($e.Message) at line $($e.Extent.StartLineNumber): $($e.Extent.Text)" } } }
       }
       return ,$out`,
      120_000
    )
    const list = Array.isArray(errors) ? errors : errors ? [errors] : []
    if (list.length) console.error(list)
    expect(list).toEqual([])
    console.log(`parsed ${scripts.length} scripts`)
  })
})

const roundTrip = process.env.TACHYON_ROUNDTRIP === '1'

describe.runIf(roundTrip)('apply and revert on this PC', () => {
  // Backups go to disk as well, so a crash mid-run leaves a record of what to put back.
  const file = process.env.TACHYON_BACKUP_FILE
  const store = new Map<string, Backup>(file && existsSync(file) ? Object.entries(JSON.parse(readFileSync(file, 'utf8'))) : [])
  const save = (): void => {
    if (file) writeFileSync(file, JSON.stringify(Object.fromEntries(store), null, 1))
  }
  const engine = new TweakEngine(TWEAKS, {
    get: (id) => store.get(id),
    set: (id, b) => (store.set(id, b), save()),
    delete: (id) => (store.delete(id), save())
  })
  /** What each part of a change is set to right now, for when it did not take. */
  const parts = async (t: (typeof TWEAKS)[number]): Promise<string> => {
    const code = [
      ...(t.services ?? []).map((s) => `$o += "${s.name} starts $(Get-SvcStart '${s.name}') (wants ${s.start}${s.unless ? `, unless ${s.unless}: $(Get-SvcStart '${s.unless}')` : ''})"`),
      ...(t.reg ?? []).map((r) => `$o += "${r.name} is $((Read-Reg ${psq(r.path)} ${psq(r.name)}).value)"`)
    ]
    const names = [...(t.script?.check ?? '').matchAll(/'([A-Z][\w-]+)'/g)].map((m) => m[1])
    if (/Get-FeatureList|Test-Features/.test(t.script?.check ?? '')) {
      code.push(
        `foreach ($n in ${psq(names)}) { try { $o += "DISM: $n is $((Get-WindowsOptionalFeature -Online -FeatureName $n -ErrorAction Stop).State)" } catch { $o += "DISM: $n $($_.Exception.Message)" } }`,
        `$o += "CIM: $((Get-CimInstance Win32_OptionalFeature | Where-Object { ${psq(names)} -contains $_.Name } | ForEach-Object { "$($_.Name)=$($_.InstallState)" }) -join ', ')"`
      )
    }
    return ps.run<string>(`$o = @()\n${code.join('\n')}\nreturn ($o -join '; ')`, 120_000)
  }
  const only = process.env.TACHYON_ONLY?.split(',')
  const results: string[] = []
  afterAll(() => {
    if (process.env.TACHYON_RESULTS) writeFileSync(process.env.TACHYON_RESULTS, results.join('\n'))
  })

  it('runs elevated', async () => {
    expect(await ps.run<boolean>('return (Test-Admin)')).toBe(true)
  })

  // Changes too disruptive to switch on for a test are only read: the status check has to run cleanly.
  const readOnly = process.env.TACHYON_STATUS?.split(',') ?? []
  for (const t of TWEAKS.filter((x) => readOnly.includes(x.id))) {
    it(`${t.id} (status only)`, async () => {
      const state = await engine.status(t.id)
      expect(['off', 'applied', 'partial', 'unsupported']).toContain(state)
      results.push(`${t.id}: status ${state}, not switched`)
    }, 60_000)
  }

  for (const t of TWEAKS.filter((x) => !readOnly.includes(x.id) && (!only || only.includes(x.id)))) {
    it(t.id, async () => {
      const before = await engine.status(t.id)
      if (before === 'unsupported') return console.log(`${t.id}: not available on this PC`)
      // A change that is already on is turned off and back on, so the PC ends as it started and
      // the apply records a real previous state instead of its own. Without the app's backup some
      // changes deliberately leave things as they are on revert, so only the re-apply is checked.
      // Turning a partly-on change off resets every part of it, which would not leave the PC as it was.
      if (before === 'partial') {
        results.push(`${t.id}: partly on already, left alone`)
        return
      }
      if (before === 'applied') {
        const reverted = await engine.revert(t.id)
        expect(reverted.error, `${t.id} revert`).toBeUndefined()
        // Off has to mean off. The only changes allowed to stay on are the ones Windows has on by itself.
        if (reverted.state === 'applied') expect(reverted.native, `${t.id} still on after revert`).toBe(true)
        // Windows never puts a feature back by itself: on means the revert did nothing, or was not noticed.
        if (t.timeout) expect(reverted.state, `${t.id} after revert: ${await parts(t)}`).toBe('off')
        results.push(`${t.id}: ${before} -> revert ${reverted.state}${reverted.native ? ' (on in Windows by default)' : ''}`)
        const applied = await engine.apply(t.id)
        expect(applied.error, `${t.id} apply`).toBeUndefined()
        expect(applied.state, `${t.id} state after apply`).toBe('applied')
        return
      }
      const applied = await engine.apply(t.id)
      expect(applied.error, `${t.id} apply`).toBeUndefined()
      expect(applied.state, `${t.id} state after apply: ${applied.state === 'applied' ? '' : await parts(t)}`).toBe('applied')
      const reverted = await engine.revert(t.id)
      expect(reverted.error, `${t.id} revert`).toBeUndefined()
      expect(reverted.state, `${t.id} state after revert`).toBe(before)
      results.push(`${t.id}: ${before} -> apply ${applied.state} -> revert ${reverted.state}`)
    }, (t.timeout ?? 120_000) * 2)
  }
})
