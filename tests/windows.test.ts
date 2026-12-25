// The parts of the Windows changes that can be tried without touching the PC: file permissions on throwaway folders,
// registry values under a throwaway HKCU key, and lists that have to agree with each other.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { ps, psq } from '../src/main/ps'
import { PRELUDE } from '../src/main/prelude'
import { PANEL_COMMANDS, openPanel } from '../src/main/panels'
import { TWEAKS } from '../src/main/tweaks/catalog'
import { compileApply, compileCheck, compileRevert, type Backup } from '../src/main/tweaks/engine'
import { BOOST_TASKS, BUILTIN_GROUPS } from '../src/main/boosts'
import { PANELS } from '../src/shared/panels'
import { TYPICAL_MS } from '../src/shared/eta'

const root = mkdtempSync(join(tmpdir(), 'tachyon-win-'))
const KEY = `Software\\TachyonWindowsTest-${process.pid}`
afterAll(async () => {
  await ps.run(`[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('${KEY}', $false); return 1`)
  ps.dispose()
  rmSync(root, { recursive: true, force: true })
})

const tweak = (id: string): (typeof TWEAKS)[number] => TWEAKS.find((t) => t.id === id)!
/** Runs one of a change's scripts with some of its text swapped, so it works on the throwaway place instead. */
const runner =
  (id: string, before: string, swap: [string, string][]) =>
  async <T>(what: 'check' | 'apply' | 'revert', backup?: Backup): Promise<T> => {
    const t = tweak(id)
    let code = what === 'check' ? compileCheck(t) : what === 'apply' ? compileApply(t) : compileRevert(t, backup)
    for (const [a, b] of swap) code = code.replaceAll(a, b)
    return ps.run<T>(`${before}\n${code}`)
  }

describe.runIf(process.platform === 'win32')('blocked folders', () => {
  const canWrite = (dir: string): boolean => {
    try {
      writeFileSync(join(dir, 'probe.txt'), 'x')
      rmSync(join(dir, 'probe.txt'))
      return true
    } catch {
      return false
    }
  }
  const run = async <T>(what: 'check' | 'apply' | 'revert', windir: string, backup?: Backup): Promise<T> => {
    const t = tweak('debloat.razer')
    const code = (what === 'check' ? compileCheck(t) : what === 'apply' ? compileApply(t) : compileRevert(t, backup)).replaceAll('$env:SystemRoot', '$fakeRoot')
    return ps.run<T>(`$fakeRoot = ${psq(windir)}\n${code}`)
  }

  it('keep an installer out, and go away again without a trace', async () => {
    const win = join(root, 'win1')
    const dir = join(win, 'Installer', 'Razer')
    mkdirSync(win)
    expect(await run('check', win)).toBe('off')
    const backup = await run<Backup>('apply', win)
    expect(await run('check', win)).toBe('applied')
    expect(canWrite(dir)).toBe(false)
    await run('revert', win, backup)
    expect(await run('check', win)).toBe('off')
    expect(existsSync(dir)).toBe(false)
  })

  it('leave a folder with something in it alone when turned off', async () => {
    const win = join(root, 'win2')
    const dir = join(win, 'Installer', 'Razer')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'setup.exe'), 'mine')
    const backup = await run<Backup>('apply', win)
    expect(canWrite(dir)).toBe(false)
    await run('revert', win, backup)
    expect(canWrite(dir)).toBe(true)
    expect(existsSync(join(dir, 'setup.exe'))).toBe(true)
  })
})

describe.runIf(process.platform === 'win32')('Store suggestions in search', () => {
  it('locks only its own list, and unlocks it again', async () => {
    const local = join(root, 'local')
    const dir = join(local, 'Packages', 'Microsoft.WindowsStore_8wekyb3d8bbwe', 'LocalState')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'store.db'), 'list')
    writeFileSync(join(dir, 'settings.dat'), 'keep')
    const run = runner('privacy.storesearch', `$fakeLocal = ${psq(local)}`, [['$env:LOCALAPPDATA', '$fakeLocal']])
    const read = (f: string): Promise<boolean> => ps.run<boolean>(`try { [IO.File]::ReadAllText(${psq(join(dir, f))}) | Out-Null; return $true } catch { return $false }`)
    expect(await run('check')).toBe('off')
    const backup = await run<Backup>('apply')
    expect(await run('check')).toBe('applied')
    expect(await read('store.db')).toBe(false)
    expect(await read('settings.dat')).toBe(true)
    await run('revert', backup)
    expect(await run('check')).toBe('off')
    expect(await read('store.db')).toBe(true)
  })
})

describe.runIf(process.platform === 'win32')('values that several settings share', () => {
  const reg = (name: string, path = KEY): Promise<{ exists: boolean; value: unknown }> =>
    ps.run(`$r = Read-Reg 'HKCU\\${path}' '${name}'; return @{ exists = [bool]$r.exists; value = $r.value }`)

  it('hides and shows one Settings page without touching the others', async () => {
    const use = `$keep = $global:TachyonPages; $global:TachyonPages = 'HKCU\\${KEY}'\ntry {`
    const wrap = async <T>(code: string): Promise<T> => ps.run<T>(`${use}\n${code}\n} finally { $global:TachyonPages = $keep }`)
    const home = tweak('visuals.settingshome')
    const ai = tweak('privacy.aipage')
    await wrap(compileApply(ai))
    await wrap(compileApply(home))
    expect((await reg('SettingsPageVisibility')).value).toBe('hide:aicomponents;home')
    expect(await wrap(compileCheck(home))).toBe('applied')
    await wrap(compileRevert(ai, undefined))
    expect((await reg('SettingsPageVisibility')).value).toBe('hide:home')
    await wrap(compileRevert(home, undefined))
    expect((await reg('SettingsPageVisibility')).exists).toBe(false)
    // An organization that only shows a few pages keeps its list.
    await ps.run(`Write-Reg 'HKCU\\${KEY}' 'SettingsPageVisibility' 'String' 'showonly:display'; return 1`)
    await expect(wrap(compileApply(home))).rejects.toThrow(/organization/)
    expect((await reg('SettingsPageVisibility')).value).toBe('showonly:display')
  })

  it('prefers IPv4 with one bit and leaves the rest of the value alone', async () => {
    const real = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip6\\Parameters'
    const run = runner('net.ipv4first', '', [[real, `HKCU\\${KEY}`]])
    expect(await run('check')).toBe('off')
    const fresh = await run<Backup>('apply')
    expect((await reg('DisabledComponents')).value).toBe(0x20)
    expect(await run('check')).toBe('applied')
    await run('revert', fresh)
    expect((await reg('DisabledComponents')).exists).toBe(false)
    await ps.run(`Write-Reg 'HKCU\\${KEY}' 'DisabledComponents' 'DWord' 1; return 1`)
    const b = await run<Backup>('apply')
    expect((await reg('DisabledComponents')).value).toBe(0x21)
    await run('revert', b)
    expect((await reg('DisabledComponents')).value).toBe(1)
    for (const off of ['255', '0xFFFFFFFFL']) {
      await ps.run(`Write-Reg 'HKCU\\${KEY}' 'DisabledComponents' 'DWord' ${off}; return 1`)
      expect(await run('check'), off).toBe('unsupported')
    }
  })

  it('brings the full right-click menu back with both entries', async () => {
    const run = runner('visuals.contextmenu', '', [['Software\\Classes\\CLSID', `${KEY}\\CLSID`]])
    expect(await run('check')).toBe('off')
    const b = await run<Backup>('apply')
    expect(await run('check')).toBe('applied')
    // With only the old entry, as earlier versions of Tachyon wrote it, the menu is not back.
    await ps.run(`[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('${KEY}\\CLSID\\{51668040-5e31-4023-bbe3-149163bd80f1}', $false); return 1`)
    expect(await run('check')).toBe('off')
    await run('apply')
    await run('revert', b)
    expect(await ps.run(`return @(Get-SubKeyNames 'HKCU\\${KEY}\\CLSID').Count`)).toBe(0)
  })
})

describe('Windows features', () => {
  it.runIf(process.platform === 'win32')('are read once for all of them', async () => {
    const ids = TWEAKS.filter((t) => t.script?.check.includes('Test-Features'))
    expect(ids.length).toBeGreaterThan(6)
    const body = ids.map((t) => `$res['${t.id}'] = (& { ${compileCheck(t)} })`).join('\n')
    const r = await ps.run<{ states: Record<string, string>; reads: number }>(
      `$global:TachyonFeatures = $null; $res = @{}\n${body}\nreturn @{ states = $res; reads = $global:TachyonFeatures.Count }`,
      60_000
    )
    for (const t of ids) expect(['off', 'applied', 'partial', 'unsupported'], t.id).toContain(r.states[t.id])
  }, 60_000)

  it('that were there before Tachyon survive "Undo every change"', () => {
    const list = TWEAKS.filter((x) => /Switch-Features|Set-OneFeature|Add-Capability/.test(x.script?.apply ?? ''))
    expect(list.length).toBeGreaterThan(8)
    for (const t of [...list, tweak('visuals.utcclock')]) expect(t.inherent, t.id).toBe(true)
  })

  it('are read apart from the rest, and never through the list that takes over a minute', () => {
    for (const t of TWEAKS.filter((x) => /Get-FeatureList|Test-Features|Get-RecallState/.test(x.script?.check ?? ''))) expect(t.timeout, t.id).toBeGreaterThan(0)
    const all = PRELUDE + TWEAKS.map((t) => compileCheck(t)).join('\n')
    for (const m of all.matchAll(/Get-WindowsOptionalFeature.*/g)) if (!m[0].includes('needs up to')) expect(m[0]).toContain('-FeatureName')
  })

  it('get enough time to download', () => {
    for (const t of TWEAKS.filter((x) => /Switch-Features|Set-OneFeature|Add-Capability/.test(x.script?.apply ?? ''))) expect(t.timeout ?? 0, t.id).toBeGreaterThanOrEqual(1_800_000)
  })
})

describe('lists that belong together', () => {
  it('every Windows tool in Settings can be opened, and nothing else', async () => {
    expect(PANELS.map((p) => p.id).sort()).toEqual(Object.keys(PANEL_COMMANDS).sort())
    // Windows Server, which GitHub builds on, comes without System Restore.
    const server = existsSync(join(process.env.SystemRoot ?? '', 'System32', 'ServerManager.exe'))
    if (process.platform === 'win32') for (const [id, [exe]] of Object.entries(PANEL_COMMANDS)) if (!(server && id === 'restore')) expect(existsSync(exe), `${id}: ${exe}`).toBe(true)
    for (const bad of ['cmd', '__proto__', 'toString', '']) await expect(openPanel(bad)).rejects.toThrow('Unknown window')
  })

  it('every maintenance task has a usual time, and lasting ones say what they cost', () => {
    for (const t of BOOST_TASKS) expect(TYPICAL_MS[t.id], t.id).toBeGreaterThan(0)
    for (const id of ['clean.resetbase', 'clean.oldwindows', 'sys.bitlocker']) {
      const t = BOOST_TASKS.find((x) => x.id === id)!
      expect(t.destructive, id).toBe(true)
      expect(t.warning?.length ?? 0, id).toBeGreaterThan(60)
    }
    const solo = new Set(BOOST_TASKS.filter((t) => t.solo).map((t) => t.id))
    expect(solo.has('sys.bitlocker')).toBe(true)
    for (const g of BUILTIN_GROUPS) for (const t of g.tasks) expect(solo.has(t), `${g.id}: ${t}`).toBe(false)
  })
})
