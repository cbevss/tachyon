// Runs every Checkup repair and its undo for real, on harmless targets, and checks that the PC ends as it started.
// Off by default because it changes settings for a moment. Start it with scripts/admin-tests.ps1.
// Without administrator rights only the parts that need none are run.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { collectFacts, evaluate } from '../src/main/checkup'
import { ps, psq } from '../src/main/ps'
import { runScan } from '../src/main/scan'
import { runRepair, stepScript, undoRepair, undoScript } from '../src/main/scan/fixes'
import type { RepairStep } from '../src/main/scan/judge'
import { getSystemInfo } from '../src/main/system'
import { TWEAKS } from '../src/main/tweaks/catalog'
import { TweakEngine } from '../src/main/tweaks/engine'

const on = process.env.TACHYON_FIXES === '1'
const admin = on && (await ps.run<boolean>('return (Test-Admin)'))
const out = resolve(process.env.TACHYON_OUT ?? 'test-results')
if (on) mkdirSync(out, { recursive: true })

const log: string[] = []
const say = (line: string): void => {
  log.push(line)
  console.log(line)
  writeFileSync(join(out, 'fixes.txt'), log.join('\n'))
}

/** Reads, repairs, reads, undoes, reads. What the repair saved goes to disk first, so a crash in between can be put right by hand. */
async function trip(name: string, steps: RepairStep[], read: string): Promise<string> {
  const now = async (): Promise<string> => JSON.stringify(await ps.run(read))
  const before = await now()
  const state = await runRepair(steps)
  const saved = join(out, 'undo-pending.json')
  writeFileSync(saved, JSON.stringify({ name, before, steps, state }, null, 1))
  const during = await now()
  await undoRepair({ steps, state })
  const after = await now()
  say(`${name}: ${before} -> ${during} -> ${after}`)
  expect(after, `${name} after undo`).toBe(before)
  rmSync(saved)
  return during
}

describe.runIf(on)('repairs that need no administrator', () => {
  afterAll(() => ps.dispose())
  const hive = admin ? 'HKLM\\SOFTWARE' : 'HKCU\\Software'
  const key = `${hive}\\TachyonScanTest`
  const read = `$o = @(); foreach ($n in 'keep', 'new', 'path') { $v = Read-Reg '${key}' $n; $o += "$n=$($v.exists)/$($v.kind)/$($v.value)" }; return ($o -join ' ')`
  const root = admin ? 'LocalMachine' : 'CurrentUser'
  const drop = `[Microsoft.Win32.Registry]::${root}.DeleteSubKeyTree('${hive.split('\\')[1]}\\TachyonScanTest', $false); return 1`

  it('registry values, including one that did not exist', async () => {
    try {
      await ps.run(`Write-Reg '${key}' 'keep' 'DWord' 1; Write-Reg '${key}' 'path' 'ExpandString' '%SystemRoot%\\x;%TEMP%'; return 1`)
      const during = await trip(
        'registry',
        [{ do: 'reg', wants: [{ path: key, name: 'keep', kind: 'DWord', value: 5 }, { path: key, name: 'new', kind: 'String', value: "it's $x" }, { path: key, name: 'path', kind: 'ExpandString', value: '%SystemRoot%\\y' }] }],
        read
      )
      for (const part of ['keep=True/DWord/5', "it's $x", '%SystemRoot%']) expect(during).toContain(part)
      expect(await trip('registry, value removed', [{ do: 'reg', wants: [{ path: key, name: 'keep', kind: 'DWord', value: null }] }], read)).toContain('keep=False')
      // A later step that fails has to take the earlier ones back with it.
      await expect(runRepair([{ do: 'reg', wants: [{ path: key, name: 'keep', kind: 'DWord', value: 9 }] }, { do: 'service', name: 'TachyonNoSuchService', start: 4 }])).rejects.toThrow()
      expect(await ps.run<string>(read)).toContain('keep=True/DWord/1')
      say('rollback after a failed step: ok')
    } finally {
      await ps.run(drop)
    }
  })

  it('the hosts file, on a copy', async () => {
    const fake = join(out, 'fakewin')
    const file = join(fake, 'System32', 'drivers', 'etc', 'hosts')
    mkdirSync(join(file, '..'), { recursive: true })
    const text = '# top\r\n127.0.0.1 a\r\n0.0.0.0 login.live.com # x\r\n'
    writeFileSync(file, text)
    const inCopy = (code: string): string => `$old = $env:SystemRoot; $env:SystemRoot = ${psq(fake)}; try { return (& { ${code} }) } finally { $env:SystemRoot = $old }`
    const content = (): Promise<string> => ps.run<string>(`return [IO.File]::ReadAllText(${psq(file)})`)
    const step: RepairStep = { do: 'hosts', lines: ['0.0.0.0 login.live.com # x'] }
    try {
      await ps.run(inCopy(stepScript(step)))
      expect(await content()).toBe(text.replace('0.0.0.0', '# [Tachyon] 0.0.0.0'))
      await ps.run(inCopy(undoScript(step)!))
      expect(await content()).toBe(text)
      say('hosts, on a copy: ok')
    } finally {
      rmSync(fake, { recursive: true, force: true })
    }
  })
})

describe.runIf(on && admin)('a full scan as administrator', () => {
  it('reads and times everything', async () => {
    const sys = await getSystemInfo()
    const engine = new TweakEngine(TWEAKS, { get: () => undefined, set() {}, delete() {} })
    const tweaks = await engine.statusAll()
    const r = await runScan({
      ctx: { laptop: sys.isLaptop, cpu: sys.cpu, tweaks, backups: new Set(), defs: TWEAKS, games: [], now: new Date() },
      sys,
      basics: async () => evaluate({ ...(await collectFacts()), startupEnabled: 0 }, tweaks, sys),
      game: null,
      progress: () => undefined
    })
    const lines = [`${r.checks} checks in ${r.seconds} s`, r.note ?? '', `Skipped: ${JSON.stringify(r.skipped)}`, ...r.measures.map((m) => `${m.label}: ${m.value} (${m.normal}) ${m.status}`), '']
    for (const i of r.items) lines.push(`[${i.status}] ${i.id}\n  ${i.title}\n  ${i.detail}`, ...(i.evidence ?? []).map((e) => `   - ${e}`), ...(i.fix ? [`   FIX ${JSON.stringify(i.fix)} ${JSON.stringify(i.repair ?? '')}`] : []))
    writeFileSync(join(out, 'scan.txt'), lines.join('\n'))
    say(`scan: ${lines[0]}, ${r.items.filter((i) => i.status === 'warn').length} problems, skipped ${JSON.stringify(r.skipped)}`)
    expect(r.skipped.filter((s) => s.title !== 'Drive speed')).toEqual([])
    expect(r.measures.map((m) => m.id)).toContain('dpc')
    for (const i of r.items) expect(`${i.title} ${i.detail} ${(i.evidence ?? []).join(' ')}`, i.id).not.toMatch(/undefined|NaN|\[object|null/)
  }, 240_000)
})

describe.runIf(on && admin)('repairs that need an administrator', () => {
  afterAll(() => ps.dispose())
  const PROCESSOR = '54533251-82be-4824-96c1-47b60b740d00'
  const COOLING = '94d3a615-a899-4ac5-ae2b-e4d8f634367f'
  /** The first of these services that exists, is not switched off and is not running. */
  const idle = (names: string[]): Promise<string | null> =>
    ps.run<string | null>(`foreach ($n in ${psq(names)}) { $s = Get-SvcStart $n; if ($null -ne $s -and $s -ne 4 -and "$((Get-Service $n -ErrorAction SilentlyContinue).Status)" -ne 'Running') { return $n } }; return $null`)

  it('a service', async () => {
    const name = await idle(['MapsBroker', 'RetailDemo', 'PhoneSvc', 'WpcMonSvc'])
    if (!name) return say('service: SKIPPED, no idle service to test with')
    expect(await trip(`service ${name}`, [{ do: 'service', name, start: 4 }], `return (Get-SvcStart ${psq(name)})`)).toBe('4')
  })

  it('a driver', async () => {
    const name = await ps.run<string | null>(`foreach ($n in 'cdrom', 'sfloppy', 'flpydisk') { $s = Get-SvcStart $n; if ($null -ne $s -and $s -ne 4) { return $n } }; return $null`)
    if (!name) return say('driver: SKIPPED, no harmless driver to test with')
    expect(await trip(`driver ${name}`, [{ do: 'service', name, start: 4 }], `return (Get-SvcStart ${psq(name)})`)).toBe('4')
  })

  it('a start-up option', async () => {
    // Changing these with BitLocker on can make the PC ask for its recovery key.
    if (await ps.run<boolean>('return [bool](Test-BitLockerOn)')) return say('start-up option: SKIPPED, BitLocker is on')
    const read = `return "$(Get-BcdValue 'bootlog')"`
    if (await ps.run<string>(read)) return say('start-up option: SKIPPED, bootlog is in use')
    await ps.run(`Assert-Native 'bcdedit.exe' @('/set', '{current}', 'bootlog', 'yes') | Out-Null; return 1`)
    try {
      expect(await trip('start-up option', [{ do: 'bcd', name: 'bootlog' }], read)).toBe('""')
    } finally {
      await ps.run(`if ($null -ne (Get-BcdValue 'bootlog')) { Assert-Native 'bcdedit.exe' @('/deletevalue', '{current}', 'bootlog') | Out-Null }; return 1`)
    }
    expect(await ps.run<string>(read)).toBe('')
  })

  it('a scheduled task', async () => {
    const name = "Tachyon's scan test"
    await ps.run(`$a = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument '/c exit'; Register-ScheduledTask -TaskName ${psq(name)} -Action $a -Force | Out-Null; return 1`)
    try {
      expect(await trip('task', [{ do: 'task', path: '\\', name }], `return "$((Get-ScheduledTask -TaskPath '\\' -TaskName ${psq(name)}).State)"`)).toBe('"Disabled"')
    } finally {
      await ps.run(`Unregister-ScheduledTask -TaskName ${psq(name)} -Confirm:$false; return 1`)
    }
  })

  it('a power plan value', async () => {
    const read = `return "$((Get-PowerValue (Get-TweakScheme) '${PROCESSOR}' '${COOLING}') -join '/')"`
    const value = (await ps.run<string>(read)).startsWith('0') ? 1 : 0
    expect(await trip('power', [{ do: 'power', sub: PROCESSOR, setting: COOLING, value }], read)).toMatch(new RegExp(`^"${value}/`))
  })

  it('network settings', async () => {
    expect(await trip('auto-tuning', [{ do: 'autotuning' }], `return "$((Get-NetTCPSetting -SettingName Internet).AutoTuningLevelLocal)"`)).toBe('"Normal"')
    expect(await trip('receive side scaling', [{ do: 'rss' }], `return "$((Get-NetOffloadGlobalSetting).ReceiveSideScaling)"`)).toBe('"Enabled"')
    const adapter = await ps.run<string | null>(`$a = Get-PrimaryAdapter; if ($a) { return "$($a.Name)" }; return $null`)
    if (!adapter) return say('packet size: SKIPPED, no connection')
    expect(await trip('packet size', [{ do: 'mtu', adapter, value: 1492 }], `return [int](Get-NetIPInterface -InterfaceAlias ${psq(adapter)} -AddressFamily IPv4).NlMtu`)).toBe('1492')
  })

  it('the page file', async () => {
    const read = `return "$([bool](Get-CimInstance Win32_ComputerSystem).AutomaticManagedPagefile) $((Read-Reg 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management' 'PagingFiles').value -join ',')"`
    expect(await trip('page file', [{ do: 'pagefile' }], read)).toContain('True')
  })

  // These have no undo. They run on something harmless, or only as far as the part that reads.
  it('the clock', async () => {
    const start = await ps.run<number>(`return (Get-SvcStart 'W32Time')`)
    try {
      await runRepair([{ do: 'time' }])
      say('clock: ok')
    } finally {
      await ps.run(`if ((Get-SvcStart 'W32Time') -ne ${start}) { Set-SvcStart 'W32Time' ${start} $false }; return 1`)
    }
  })

  it('restarting a device', async () => {
    const id = await ps.run<string | null>(`$d = Get-PnpDevice -PresentOnly -Class PrintQueue -ErrorAction SilentlyContinue | Where-Object { $_.FriendlyName -match 'PDF' -and $_.Status -eq 'OK' } | Select-Object -First 1; if ($d) { return "$($d.InstanceId)" }; return $null`)
    if (!id) return say('device: SKIPPED, no PDF printer to test with')
    await runRepair([{ do: 'device', id }])
    say('device: ok')
  })

  it('checking a drive, without repairing it', async () => {
    say(`drive check: ${await ps.run<string>(`return "$(Repair-Volume -DriveLetter ($env:SystemDrive[0]) -Scan -ErrorAction Stop)"`, 600_000)}`)
  }, 620_000)
})
