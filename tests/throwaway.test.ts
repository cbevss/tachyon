// Removes programs and runs the cleanups that cannot be undone. Only ever on a GitHub machine that is thrown away
// afterwards: both switches below have to be set, and the second one is set by GitHub itself.
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { ps } from '../src/main/ps'
import { BOOST_MAP } from '../src/main/boosts'
import { runRepair } from '../src/main/scan/fixes'
import { storageScript } from '../src/main/scan/probes'
import { openPanel } from '../src/main/panels'
import { TWEAKS } from '../src/main/tweaks/catalog'
import { TweakEngine, type Backup } from '../src/main/tweaks/engine'
import { PANELS } from '../src/shared/panels'
import { BLOAT_APPS, installedBloat, removeBloat, restoreBloat } from '../src/main/debloat'

const allowed = process.env.TACHYON_THROWAWAY === '1' && process.env.GITHUB_ACTIONS === 'true'
const part = process.env.TACHYON_PART
const note = (line: string): void => (process.env.TACHYON_RESULTS ? appendFileSync(process.env.TACHYON_RESULTS, `${line}\n`) : console.log(line))
const SHELL_FOLDERS = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders'

describe.runIf(allowed && part === 'apps')('removing apps', () => {
  afterAll(() => ps.dispose())

  it('opens every Windows tool that is there', async () => {
    const out: string[] = []
    for (const p of PANELS) out.push(await openPanel(p.id).then(() => `${p.id} ok`, (e) => `${p.id} ${(e as Error).message}`))
    note(`windows: ${out.join(', ')}`)
    // Server editions leave a few of them out; nothing may hang or crash.
    expect(out.filter((x) => x.endsWith(' ok')).length).toBeGreaterThan(12)
  })

  it('knows what is installed', async () => note(`installed: ${[...(await installedBloat())].join(', ')}`))

  it('OneDrive: refuses while folders are in it, then goes without touching the files', async () => {
    const has = (await installedBloat()).has('onedrive')
    const dir = join(homedir(), 'OneDrive')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'mine.txt'), 'keep me')
    await ps.run(`$global:was = Read-Reg '${SHELL_FOLDERS}' 'Desktop'; Write-Reg '${SHELL_FOLDERS}' 'Desktop' 'ExpandString' '%USERPROFILE%\\OneDrive\\Desktop'; return 1`)
    const refused = await removeBloat('onedrive', false)
    await ps.run(`Write-Reg '${SHELL_FOLDERS}' 'Desktop' 'ExpandString' '%USERPROFILE%\\Desktop'; return 1`)
    expect(refused.ok).toBe(false)
    expect(refused.error).toContain('stored in OneDrive')
    if (!has) {
      const back = await restoreBloat('onedrive')
      note(`onedrive was not installed; installing it: ${back.via ?? back.error}`)
      if (back.via !== 'local') return
    }
    const r = await removeBloat('onedrive', false)
    note(`onedrive removed: ${r.ok} ${r.error ?? ''}`)
    expect(r.error).toBeUndefined()
    expect((await installedBloat()).has('onedrive')).toBe(false)
    expect(readFileSync(join(dir, 'mine.txt'), 'utf8')).toBe('keep me')
  }, 700_000)

  it('Edge: goes, and leaves WebView2 and the profile', async () => {
    if (!(await installedBloat()).has('edge')) return note('edge was not installed')
    const webview = `return [bool](Get-ChildItem "$([Environment]::GetFolderPath('ProgramFilesX86'))\\Microsoft\\EdgeWebView\\Application\\*\\msedgewebview2.exe" -ErrorAction SilentlyContinue)`
    const before = await ps.run<boolean>(webview)
    const profile = join(process.env.LOCALAPPDATA!, 'Microsoft', 'Edge', 'User Data')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'mine.txt'), 'keep me')
    const r = await removeBloat('edge', false)
    note(`edge removed: ${r.ok} ${r.error ?? ''}; WebView2 before ${before}, after ${await ps.run<boolean>(webview)}`)
    expect(r.error).toBeUndefined()
    expect((await installedBloat()).has('edge')).toBe(false)
    expect(await ps.run<boolean>(webview)).toBe(before)
    expect(readFileSync(join(profile, 'mine.txt'), 'utf8')).toBe('keep me')
    expect(await ps.run<boolean>(`return (Test-Path "$env:SystemRoot\\SystemApps\\Microsoft.MicrosoftEdge_8wekyb3d8bbwe\\MicrosoftEdge.exe")`)).toBe(false)
  }, 700_000)

  for (const a of BLOAT_APPS.filter((x) => !x.own)) {
    it(`${a.id}: goes and comes back`, async () => {
      if (!(await installedBloat()).has(a.id)) return
      const r = await removeBloat(a.id, false)
      const gone = !(await installedBloat()).has(a.id)
      const back = await restoreBloat(a.id)
      note(`${a.id}: removed ${r.ok} ${r.error ?? ''}; gone ${gone}; back ${back.via ?? back.error}, installed ${(await installedBloat()).has(a.id)}`)
      expect(r.error).toBeUndefined()
      expect(gone).toBe(true)
      if (back.via === 'local') expect((await installedBloat()).has(a.id)).toBe(true)
    }, 700_000)
  }
})

describe.runIf(allowed && part === 'gamebar')('links to a Game Bar that is gone', () => {
  afterAll(() => ps.dispose())
  const id = 'visuals.gamebarlink'
  const links = ['ms-gamebar', 'ms-gamebarservices', 'ms-gamingoverlay']
  /** Opens a link the way a game does and says which programs came up because of it. */
  const open = (link: string): Promise<string> =>
    ps.run<string>(String.raw`
      Get-Process OpenWith, systray -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 1
      $before = @(Get-Process | ForEach-Object { $_.Id }); $e = ''
      try { Start-Process '${link}:' } catch { $e = "error: $($_.Exception.Message)" }
      Start-Sleep 6
      return (@(Get-Process | Where-Object { $before -notcontains $_.Id } | ForEach-Object { $_.ProcessName } | Sort-Object -Unique) + $e) -join ' '`)
  const entries = (): Promise<string> => ps.run<string>(`return (@(${links.map((l) => `'${l}'`).join(', ')} | ForEach-Object { $p = "HKCU:\\Software\\Classes\\$_"; if (Test-Path $p) { "$_ [$(@((Get-Item $p).Property) -join ',')] $(@(Get-ChildItem $p -Recurse | ForEach-Object { $_.Name }) -join ',')" } }) -join '; ')`)

  it('stop asking for an app, and go back exactly', async () => {
    const saved = new Map<string, Backup>()
    const engine = new TweakEngine(TWEAKS, { get: (k) => saved.get(k), set: (k, b) => void saved.set(k, b), delete: (k) => void saved.delete(k) })
    note(`before removing Game Bar: ${await engine.status(id)}`)
    note(`removed: ${JSON.stringify(await removeBloat('gamebar', false))}`)
    expect(await engine.status(id)).toBe('off')
    for (const l of links) note(`without the change, ${l}: ${await open(l)}`)
    // What Windows leaves behind after asking has to survive too.
    await ps.run(`Write-Reg 'HKCU\\Software\\Classes\\ms-gamebar' 'URL Protocol' 'String' ''; return 1`)
    const before = await entries()
    expect(await engine.status(id)).toBe('off')
    expect(await engine.apply(id)).toMatchObject({ ok: true, state: 'applied' })
    for (const l of links) {
      const r = await open(l)
      note(`with the change, ${l}: ${r}`)
      expect(r).not.toMatch(/OpenWith|error|WinStore/i)
    }
    note(`left running: ${await ps.run<number>('return @(Get-Process systray -ErrorAction SilentlyContinue).Count')}`)
    expect(await engine.revert(id)).toMatchObject({ ok: true, state: 'off' })
    expect(await entries()).toBe(before)
    note(`entries before and after: ${before}`)
    // Turned off without a backup, as after a new installation of Tachyon.
    await engine.apply(id)
    saved.clear()
    expect(await engine.revert(id)).toMatchObject({ ok: true, state: 'off' })
  }, 300_000)
})

describe.runIf(allowed && part === 'drive')('a damaged drive', () => {
  afterAll(() => ps.dispose())

  // A small drive in a file, with the record of one file on it destroyed.
  it('is found, repaired, and healthy afterwards', async () => {
    const file = join(homedir(), 'broken.vhd')
    const diskpart = (lines: string[]): string => `$f = Join-Path $env:TEMP 'dp.txt'; [IO.File]::WriteAllLines($f, [string[]]@(${lines.map((l) => `'${l}'`).join(', ')})); $r = Invoke-Native 'diskpart.exe' @('/s', $f); if ($r.code -ne 0) { throw "diskpart: $($r.out)" }; Start-Sleep 3; return 1`
    const volume = async (): Promise<{ damaged: boolean; system: boolean; letter: string }> => {
      const r = await ps.run<{ volumes: { letter: string; damaged: boolean; system: boolean }[] }>(storageScript([]))
      return [r.volumes].flat().find((v) => v.letter === 'X')!
    }
    const scan = (): Promise<string> => ps.run<string>(`return (Invoke-DriveRepair 'X' 'Scan')`, 300_000)
    await ps.run(diskpart([`create vdisk file="${file}" maximum=200 type=fixed`, 'attach vdisk', 'create partition primary', 'format fs=ntfs quick label=Broken', 'assign letter=X']), 300_000)
    const breakIt = async (): Promise<void> => {
      await ps.run(`[IO.File]::WriteAllText('X:\\tachyonbroken.txt', ('y' * 5000)); Write-VolumeCache -DriveLetter X; return 1`)
      await ps.run(diskpart([`select vdisk file="${file}"`, 'detach vdisk']), 120_000)
      const bytes = readFileSync(file)
      const name = Buffer.from('tachyonbroken.txt', 'utf16le')
      let hit = 0
      for (let at = bytes.indexOf(name); at >= 0; at = bytes.indexOf(name, at + 1)) {
        const start = at - (at % 1024)
        if (bytes.toString('latin1', start, start + 4) === 'FILE') {
          bytes.fill(0xff, start + 0x14, start + 0x80)
          hit++
        }
      }
      expect(hit).toBeGreaterThan(0)
      writeFileSync(file, bytes)
      await ps.run(diskpart([`select vdisk file="${file}"`, 'attach vdisk']), 120_000)
      expect(await scan()).toBe('damaged')
      expect((await volume()).damaged).toBe(true)
    }
    const fix = (): Promise<string> => runRepair([{ do: 'scandisk', letter: 'X' }]).then((r) => JSON.stringify(r), (e) => (e as Error).message)
    const healthy = async (): Promise<void> => {
      expect(await scan()).toBe('ok')
      expect((await volume()).damaged).toBe(false)
      expect(await ps.run<number>(`return @(Get-ChildItem X:\\file*.txt | Where-Object Length -eq 5000).Count`)).toBe(40)
    }
    try {
      await ps.run(`1..40 | ForEach-Object { [IO.File]::WriteAllText("X:\\file$_.txt", ('x' * 5000)) }; return 1`)
      expect(await volume()).toMatchObject({ damaged: false, system: false })
      await breakIt()
      const boost = await BOOST_MAP.get('sys.diskcheck')!.run()
      note(`the check says: ${boost.message}`)
      expect(boost.ok).toBe(false)
      expect(boost.message).toContain('X:')
      for (let round = 1; round <= 3; round++) {
        if (round > 1) await breakIt()
        const r = await fix()
        note(`repair ${round}: ${r}`)
        expect(r).toContain('result')
        await healthy()
      }
      // With a file on it open, it either works anyway or says what to do, and works once the file is closed.
      await breakIt()
      const held = openSync('X:\\file1.txt', 'r')
      const busy = await fix()
      note(`with a file open: ${busy}`)
      expect(busy).toMatch(/result|Close everything that uses it/)
      closeSync(held)
      if (!busy.includes('result')) {
        const r = await fix()
        note(`after closing it: ${r}`)
        expect(r).toContain('result')
      }
      await healthy()
      await expect(runRepair([{ do: 'scandisk', letter: process.env.SystemDrive![0] }])).rejects.toThrow('Restart your PC')
    } finally {
      await ps.run(diskpart([`select vdisk file="${file}"`, 'detach vdisk']), 120_000).catch(() => undefined)
    }
  }, 2_400_000)
})

describe.runIf(allowed && part?.startsWith('task:'))('maintenance', () => {
  afterAll(() => ps.dispose())
  for (const id of (part ?? '').replace(/^task:/, '').split(',')) {
    it(id, async () => {
      if (id === 'clean.oldwindows') {
        // Something for it to find, and something it must leave alone.
        await ps.run(String.raw`New-Item -ItemType Directory -Force "$env:SystemDrive\Windows.old\Windows" | Out-Null; [IO.File]::WriteAllBytes("$env:SystemDrive\Windows.old\Windows\old.bin", (New-Object byte[] 50MB)); return 1`)
      }
      const keep = join(homedir(), 'Downloads')
      mkdirSync(keep, { recursive: true })
      writeFileSync(join(keep, 'mine.txt'), 'keep me')
      const t = Date.now()
      const r = await BOOST_MAP.get(id)!.run()
      note(`${id}: ${JSON.stringify(r)} in ${Math.round((Date.now() - t) / 1000)} s; Windows.old ${await ps.run<boolean>('return (Test-Path "$env:SystemDrive\\Windows.old")')}`)
      expect(r.ok, r.message).toBe(true)
      expect(readFileSync(join(keep, 'mine.txt'), 'utf8')).toBe('keep me')
      if (id === 'clean.oldwindows') {
        expect(await ps.run<boolean>('return (Test-Path "$env:SystemDrive\\Windows.old")')).toBe(false)
        const left = await ps.run<number>(String.raw`$n = 0; foreach ($k in @(Get-SubKeyNames 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\VolumeCaches')) { if ((Read-Reg "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\VolumeCaches\$k" 'StateFlags7390').exists) { $n++ } }; return $n`)
        expect(left).toBe(0)
      }
    }, 2_700_000)
  }
})
