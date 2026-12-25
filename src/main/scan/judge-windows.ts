// Judges what the Windows logs, settings, drives, running programs and network say.
import { arr, day, isYes, Judge, list, median, percentile, plural, regOwner, repair, serviceOwner, times, type Finding, type JudgeContext } from './judge'
import { CORE_SERVICES, REG_RULES } from './rules'
import { advise } from '@shared/advice'
import type { SystemInfo } from '@shared/types'

type Out = { items: Finding[]; checks: number }
const merge = (...j: Judge[]): Out => ({ items: j.flatMap((x) => x.items), checks: j.reduce((a, x) => a + x.checks, 0) })

/* ---------------- Logs ---------------- */

export interface EventsRaw {
  days: number
  read: number
  power41: { at: string; code: string; sleep: string; boot: string; button: string; long: string }[]
  whea: { id: number; count: number; last: string; device: string; source: string; apic: string }[]
  disk: { provider: string; id: number; count: number; last: string; target: string }[]
  tdr: { provider: string; id: number; count: number; last: string }[]
  net: { provider: string; id: number; count: number; last: string; text: string }[]
  services: { id: number; name: string; count: number; last: string }[]
  keys: Record<string, string>
  fastStart: number
  cpuLimit: number
  lowMemory: { count: number; last: string; text: string }[]
  updates: { title: string; count: number; code: string; last: string }[]
  reports: { kind: string; code: string; last: string }[]
  crashes: { hang: boolean; exe: string; module: string; code: string; count: number; last: string }[]
  bootMs?: number
  boot: { name: string; count: number; ms: number }[]
  defrag: string | null
}

const GPU_REPORTS: Record<string, string> = { '117': 'graphics driver stopped responding', '141': 'graphics card stopped responding', '193': 'graphics stall', '1a8': 'black screen', '1b0': 'graphics driver fault', '1b8': 'black screen' }
const OTHER_REPORTS: Record<string, string> = { '144': 'USB controller fault', '15e': 'network driver fault', '124': 'hardware error', '1a1': 'storage stall' }
/** Programs that draw over or hook into games. A crash inside one of these is not the game's fault. */
const OVERLAYS: [RegExp, string][] = [
  [/rtsshooks/i, 'RivaTuner'], [/gameoverlayrenderer/i, 'the Steam overlay'], [/discord(hook|_overlay|overlay)/i, 'the Discord overlay'], [/medal/i, 'Medal'], [/overwolf|owexplorer/i, 'Overwolf'], [/obs-|graphics-hook/i, 'OBS capture'], [/nvspcap|nvcamera/i, 'the NVIDIA overlay'], [/amdihk|atidxx.*hook/i, 'the AMD overlay'],
  [/nahimic|sonicstudio|a-volute/i, 'Nahimic audio'], [/pluginsdk|bakkesmod/i, 'a game mod']
]
const GPU_DLL = /^(nvwgf2|nvd3d|nvoglv|nvlddmk|amdxc|amdxx|atidxx|atio6|amdvlk|ig\w+(icd|umd)|d3d1[12]|dxgi)/i
const MEMORY_FAULT = /^c0000005|^c000001d|^c0000374|^c0000096|^c000041d/i

export function judgeEvents(e: EventsRaw, ctx: JudgeContext, devices: string[] = []): Out {
  const s = new Judge(ctx, 'stability')
  s.looked(e.read)
  const since = `in the last ${e.days} days`

  /* Sudden stops */
  const stops = arr(e.power41)
  const resume = stops.filter((x) => Number(x.boot) !== 0 || (Number(x.sleep) > 0 && x.code === '0'))
  const blue = stops.filter((x) => Number(x.code) !== 0)
  const dead = stops.filter((x) => !resume.includes(x) && !blue.includes(x))
  if (resume.length || e.fastStart) {
    const n = Math.max(resume.length, e.fastStart)
    s.warn('stop:faststart', `Fast Startup failed ${times(n)} ${since}`, 'Fast Startup saves part of Windows to the drive at shutdown and loads it back at the next start. On this PC the load failed, so Windows threw it away and started from nothing. When it half works instead, drivers come back in a bad state, which causes odd problems until the next real restart. Turning it off costs a few seconds at startup.', {
      rare: true, evidence: resume.map((x) => `${day(x.at)}: resume failed${Number(x.boot) ? ` with 0x${(Number(x.boot) >>> 0).toString(16).toUpperCase()}` : ''}`),
      ...(ctx.tweaks['power.faststartup'] === 'off' ? { fix: { kind: 'tweaks' as const, label: 'Turn off Fast Startup', ids: ['power.faststartup'] } } : {})
    })
  }
  if (blue.length) {
    s.warn('stop:blue', `Windows crashed ${times(blue.length)} ${since}`, 'Blue screens come from a driver or from hardware. The codes below are what to search for; the same code every time points to one driver, a different one each time points to memory or an unstable overclock.', {
      urgent: blue.length > 1, evidence: blue.map((x) => `${day(x.at)}: stop code 0x${Number(x.code).toString(16).toUpperCase()}`), fix: { kind: 'boost', label: 'Repair Windows files', id: 'sys.repair' }
    })
  }
  if (dead.length) {
    const held = dead.filter((x) => x.long === 'true' || Number(x.button) > 0).length
    s.warn('stop:dead', `The PC stopped dead ${times(dead.length)} ${since}`, `It lost power, or froze until it was switched off, and Windows had no chance to write down why.${held ? ` The power button was used ${times(held)}.` : ''} If you were not the one who cut the power, the usual causes are the power supply, an unstable overclock, or a driver that froze everything.`, {
      urgent: dead.length >= 3, evidence: dead.map((x) => `${day(x.at)} at ${new Date(x.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}: no crash code, no shutdown`),
      steps: ['Think back to those times. If you pulled the plug or held the power button on purpose, ignore this.', 'If it happened during games, load the BIOS defaults for a few days: that turns off memory profiles and overclocks. If it stops, one of those is the cause.', 'If it switches off by itself under load, test with another power supply.']
    })
  }
  if (!stops.length) s.ok('stop', 'No sudden shutdowns or crashes', `Every shutdown ${since} was a normal one.`)

  /* Hardware errors */
  const WHEA: Record<number, [string, string]> = {
    17: ['A PCI Express connection keeps correcting errors', 'Data between the processor and a card or drive arrives damaged and is sent again. Each time costs a moment, and many of them show up as stutter that no software setting fixes.'],
    18: ['The processor reported a fatal hardware error', 'This is the hardware saying it failed, not Windows. Too little voltage from an undervolt or overclock is the most common cause.'],
    19: ['The processor keeps correcting its own errors', 'It still gets the right answer, but it is running at the edge of what it can do. An undervolt, Curve Optimizer or memory overclock is the usual cause, and crashes come next.'],
    47: ['Memory keeps correcting errors', 'A memory stick returns wrong data now and then.'],
    1: ['Windows recorded a serious hardware error', 'The hardware reported a failure Windows could not correct.'],
    20: ['Windows recorded a serious hardware error', 'The hardware reported a failure Windows could not correct.']
  }
  for (const w of arr(e.whea)) {
    const [title, text] = WHEA[w.id] ?? ['Windows recorded hardware errors', 'The hardware reported a fault.']
    s.warn(`whea:${w.id}`, `${title} (${w.count} ${since})`, text, {
      rare: true, urgent: w.id === 18 || w.id === 1 || w.count > 50, evidence: [`Hardware event ${w.id}, ${plural(w.count, 'time')}, last ${day(w.last)}`, ...(w.device ? [`Device: ${w.device}`] : []), ...(w.apic ? [`Processor thread ${w.apic}`] : [])],
      steps: w.id === 17 ? ['Set the PCI Express slot to Gen 4 or Gen 3 in the BIOS instead of Auto.', 'Reseat the card or drive, and remove any riser cable.'] : ['Set the BIOS to its defaults, including memory profile, Curve Optimizer and undervolts.', 'If the errors stop, bring those back one at a time.']
    })
  }
  if (!arr(e.whea).length) s.ok('whea', 'The hardware reports no errors', `No processor, memory or PCI Express errors were logged ${since}.`)

  /* Reports of stalls Windows recovered from */
  const reports = arr(e.reports)
  const gpuReports = reports.filter((r) => GPU_REPORTS[r.code.toLowerCase()])
  const tdr = arr(e.tdr).reduce((a, t) => a + t.count, 0)
  if (gpuReports.length || tdr) {
    const n = gpuReports.length + tdr
    const last = [...gpuReports, ...arr(e.tdr)].reduce((a, x) => (x.last > a ? x.last : a), '')
    // A burst weeks ago that has not come back is history, not a problem to solve.
    const fresh = ctx.now.getTime() - new Date(last).getTime() < 14 * 86_400_000
    s[n >= 3 && fresh ? 'warn' : 'info']('gpu:hangs', `The graphics driver stalled and recovered ${times(n)}, last on ${day(last)}`, `Each of these was a freeze, a flicker or a black screen that Windows got out of by itself. They are not shown anywhere, only filed.${fresh ? ' The driver version, an overclock or undervolt on the card, or its power cable is the usual cause.' : ' It has not happened since, so there is nothing to do unless it comes back.'}`, {
      rare: true, evidence: [...gpuReports.map((r) => `${GPU_REPORTS[r.code.toLowerCase()]} (${r.kind} ${r.code}), filed ${day(r.last)}`), ...arr(e.tdr).map((t) => `${t.provider} event ${t.id}, ${plural(t.count, 'time')}, last ${day(t.last)}`)],
      steps: ['Set the graphics card back to its default speed and voltage.', 'If it carries on, install a different driver version, newer or older.']
    })
  }
  const others = reports.filter((r) => OTHER_REPORTS[r.code.toLowerCase()] && !(r.code.toLowerCase() === '15e' && arr(e.net).length))
  if (others.length) s.info('reports:other', `Windows recovered from ${plural(others.length, 'other hidden driver fault')}`, 'A driver got stuck and Windows restarted it without telling you.', { rare: true, evidence: others.map((r) => `${OTHER_REPORTS[r.code.toLowerCase()]} (${r.kind} ${r.code}), filed ${day(r.last)}`) })

  if (e.cpuLimit) {
    const p = new Judge(ctx, 'processor')
    p.info('cpu:firmware-limit', `The motherboard slowed the processor down ${times(e.cpuLimit)} ${since}`, 'Windows was told to hold the processor below its normal speed. That means heat, a power limit in the BIOS, or on a laptop a charger that is too weak.', { rare: true, evidence: [`Processor event 37, ${plural(e.cpuLimit, 'time')}`] })
    s.items.push(...p.items)
  }

  /* Programs */
  const crashes = arr(e.crashes)
  // Crashes that name their own cause (an overlay, a graphics driver, a module that was already unloaded) say nothing about the hardware.
  const faults = crashes.filter((c) => !c.hang && MEMORY_FAULT.test(c.code) && c.exe !== 'bad_module_info' && !/_unloaded$/i.test(c.module) && !GPU_DLL.test(c.module) && !OVERLAYS.some(([re]) => re.test(c.module)))
  const programs = [...new Set(faults.map((c) => c.exe.toLowerCase()))]
  if (programs.length >= 5) {
    const strong = programs.length >= 10 || arr(e.whea).length > 0 || blue.length > 0
    s[strong ? 'warn' : 'info']('crash:spread', `${programs.length} programs that have nothing in common crashed the same way`, `All of them failed reading memory they should not have ${since}. ${strong ? 'With this many' : 'Each may have a bug of its own. But when this keeps happening across programs'}, the cause is usually underneath them: memory running slightly too fast, an undervolted processor, or a driver. The memory and processor tests in this scan are short, so a clean result there does not rule it out.`, {
      rare: true, evidence: faults.map((c) => `${c.exe}${c.module && c.module !== 'unknown' && c.module.toLowerCase() !== c.exe.toLowerCase() ? ` in ${c.module}` : ''}: ${plural(c.count, 'crash', 'crashes')}, last ${day(c.last)}`),
      steps: ['If games or programs still crash, turn off the memory profile (EXPO or XMP) and any Curve Optimizer or undervolt in the BIOS for a few days.', 'If the crashes stop, turn the memory profile back on first, one step slower.', 'To be sure about memory, run a full memory test overnight: search Start for Windows Memory Diagnostic.']
    })
  }
  const isGame = (exe: string): boolean => ctx.games.some((g) => g.exe.toLowerCase().endsWith(`\\${exe.toLowerCase()}`))
  const seen = new Set<string>()
  for (const c of crashes) {
    const over = OVERLAYS.find(([re]) => re.test(c.module) && !re.test(c.exe))
    const key = `${c.exe}|${over?.[1] ?? ''}`.toLowerCase()
    if (seen.has(key)) continue
    if (over) {
      seen.add(key)
      s.info(`crash:overlay:${key}`, `${over[1][0].toUpperCase()}${over[1].slice(1)} crashed ${c.exe}`, `The crash was not in the program itself but in ${over[1]}, which runs inside it.`, { rare: true, evidence: [`${c.exe} in ${c.module}, ${plural(c.count, 'time')}, last ${day(c.last)}`], steps: [`If it happens again, turn off ${over[1]} for that program.`] })
    } else if (isGame(c.exe) ? c.count >= 2 : c.count >= 5) {
      seen.add(key)
      const gpu = GPU_DLL.test(c.module)
      s.info(`crash:${key}`, `${c.exe} ${c.hang ? 'froze' : 'crashed'} ${times(c.count)} ${since}`, gpu ? 'It failed inside the graphics driver. Update the driver, or go back one version if this started after an update.' : isGame(c.exe) ? 'If it happens often, verify the game\'s files in its launcher.' : 'A program that keeps crashing in the background takes processor time every time it restarts. Update it, or remove it if you do not use it.', { evidence: [`${c.hang ? 'Stopped responding' : c.module && c.module !== 'unknown' ? `Failed in ${c.module}` : 'Failed outside any known file'}${c.code ? `, code ${c.code}` : ''}, last ${day(c.last)}`] })
    }
  }

  /* Services that fail over and over */
  for (const f of arr(e.services).filter((x) => x.count >= 5)) {
    const key = arr([e.keys?.[f.name]])[0] ?? ''
    const maps = /^MapsBroker$/i.test(key)
    s.info(`service:fails:${f.name}`, `${f.name} fails again and again`, `Windows has tried to run this service ${times(f.count)} ${since} and it stopped with an error each time.${maps ? ' It downloads offline maps, which nothing in games uses.' : ''}`, {
      rare: true, evidence: [`Service event ${f.id}, ${plural(f.count, 'time')}, last ${day(f.last)}`], ...(maps ? repair('Stop it trying', [{ do: 'service', name: key, start: 4 }]) : {})
    })
  }

  /* Memory, start-up and updates */
  const mem = new Judge(ctx, 'memory')
  for (const l of arr(e.lowMemory)) mem.warn('memory:ran-out', `Windows ran out of memory ${times(l.count)} ${since}`, 'When both memory and the page file are full, games close without a message. The programs that used the most are named below.', { evidence: [l.text, `Last ${day(l.last)}`] })

  const st = new Judge(ctx, 'storage')
  const DISK: Record<number, [string, string, boolean]> = {
    7: ['has bad spots', 'Windows could not read some of the drive. Copy anything you care about to another drive today.', true], 11: ['had controller errors', 'The connection to the drive failed for a moment. A loose or worn cable is the usual cause; a failing drive is the other.', true],
    51: ['had errors while Windows was using it as memory', 'Reads or writes for the page file failed, which can freeze or crash anything that is running.', true], 52: ['says it is about to fail', 'The drive\'s own self-check predicts a failure. Copy your files to another drive today.', true],
    129: ['stopped answering and had to be reset', 'Everything that needed the drive froze for several seconds each time. Drive power saving, old drive firmware or a poor connection cause this.', false], 153: ['had to repeat reads or writes', 'The drive did not answer in time and Windows tried again. Each one is a short freeze.', false], 154: ['failed a read or write', 'The drive returned an error Windows could not work around.', true],
    55: ['has damage in its file system', 'Some files or folders may be unreadable. A repair usually fixes it.', true], 98: ['needs its file system checked', 'Windows found a problem it wants to repair.', false], 130: ['had its file system repaired', 'Windows found damage and fixed it. Sudden power loss is the usual cause.', false], 131: ['has damage Windows could not repair', 'A full check of the drive is needed.', true], 137: ['could not save changes to its file system', 'Windows could not finish a write.', true], 140: ['lost data it was writing', 'Windows could not finish a write. A loose drive or cable is the usual cause.', true]
  }
  for (const d of arr(e.disk)) {
    const [t, text, urgent] = DISK[d.id] ?? ['reported errors', 'Windows logged errors for this drive.', false]
    if (d.id === 98 || d.id === 130) continue
    st.warn(`disk:event:${d.provider}:${d.id}`, `A drive ${t} (${d.count} ${since})`, text, { urgent, rare: d.id === 129 || d.id === 153, evidence: [`${d.provider} event ${d.id}, ${plural(d.count, 'time')}, last ${day(d.last)}`, d.target], ...(d.id === 129 && ctx.tweaks['power.storport'] === 'off' ? { fix: { kind: 'tweaks' as const, label: 'Stop drives dozing off', ids: ['power.storport'] } } : {}) })
  }
  if (!arr(e.disk).length) st.ok('disk:events', 'No drive errors in the logs', `No failed reads, resets or file system damage ${since}.`)

  /* Network driver */
  const net = new Judge(ctx, 'network')
  const byCard = new Map<string, { n: number; last: string; lines: string[] }>()
  for (const x of arr(e.net)) {
    const card = (/^(?:Miniport )?(.+?)(?: : |, \{)/.exec(x.text)?.[1] ?? x.provider).trim()
    const c = byCard.get(card) ?? { n: 0, last: '', lines: [] }
    c.n = Math.max(c.n, x.count)
    if (x.last > c.last) c.last = x.last
    c.lines.push(`${x.text.replace(/\{[0-9a-f-]+\},?\s*/gi, '').slice(0, 150)} (${x.count}×)`)
    byCard.set(card, c)
  }
  for (const [card, c] of byCard) {
    if (c.n < 2) continue
    const present = !devices.length || devices.some((d) => d.toLowerCase().includes(card.toLowerCase()))
    net.warn(`net:driver:${card}`, present ? `${card} keeps failing` : `${card} failed ${times(c.n)} and then disappeared`, `${present ? 'The driver crashed and restarted. Each time the connection drops, and the whole PC can hitch while Windows recovers.' : 'The card is no longer there as far as Windows is concerned: not switched off, gone. That happens when the card locks up and stays locked up, because a normal restart never cuts its power.'} Last on ${day(c.last)}.`, {
      rare: true, evidence: c.lines, steps: ['Shut the PC down, switch the power supply off at the back, hold the power button for ten seconds, then start it again. This resets the card fully.', 'Install the newest driver from the card maker.', 'If it comes back, the card or its slot is failing. If you never use it, turn it off in the BIOS so it cannot freeze the PC.']
    })
  }

  const w = new Judge(ctx, 'windows')
  const failed = arr(e.updates).filter((u) => u.count >= 3)
  if (failed.length) w.warn('updates:fail', `${plural(failed.length, 'Windows update')} keep${failed.length === 1 ? 's' : ''} failing`, 'Windows downloads and tries the same update again and again, which uses the drive and the connection each time.', { evidence: failed.map((u) => `${u.title}: ${u.count} times, error ${u.code}`), fix: { kind: 'boost', label: 'Reset Windows Update', id: 'sys.wureset', confirm: { title: 'Reset Windows Update?', body: 'Tachyon sets the update download folder aside so Windows builds a new one. Your update history list becomes empty. Installed updates stay.', confirm: 'Reset it' } } })
  const heavy = arr(e.boot).filter((b) => b.ms >= 2000 && b.count >= 3)
  if (heavy.length) w.info('boot:slow', `${plural(heavy.length, 'thing')} slow${heavy.length === 1 ? 's' : ''} down every startup`, `Windows measured what holds up each start.${e.bootMs ? ` A full start takes ${Math.round(e.bootMs / 1000)} seconds.` : ''}`, { rare: true, evidence: heavy.map((b) => `${b.name}: adds about ${(b.ms / 1000).toFixed(1)} s, seen ${b.count} times`), fix: { kind: 'page', label: 'Review startup apps', page: 'startup' } })

  return merge(s, mem, st, net, w)
}

/* ---------------- Registry ---------------- */

export interface RegistryRaw {
  values: Record<string, string>
  gone: { path: string; name: string; kind: string; value: string }[]
  extra: { appinit: { path: string; dlls: string }[]; appcert: string[]; shell: string; userinit: string; winhttp: string }
}

export function judgeRegistry(r: RegistryRaw, ctx: JudgeContext): Out {
  const by = new Map<string, Judge>()
  const j = (area: Finding['area']): Judge => {
    const k = area ?? 'windows'
    if (!by.has(k)) by.set(k, new Judge(ctx, k))
    return by.get(k)!
  }
  for (const rule of REG_RULES) {
    const out = j(rule.area)
    out.looked()
    const v = r.values?.[`${rule.path}|${rule.name}`]
    if (v === undefined || !rule.bad(v) || regOwner(ctx, rule.path, rule.name)) continue
    const fix: Partial<Finding> = !rule.fix
      ? {}
      : 'tweaks' in rule.fix
        ? { fix: { kind: 'tweaks', label: 'Set it right', ids: rule.fix.tweaks } }
        : repair('Set it right', [{ do: 'reg', wants: [{ path: rule.path, name: rule.name, ...rule.fix }] }], { restart: rule.restart })
    out.add({ id: `reg:${rule.name}:${rule.path.split('\\').pop()}`, title: rule.title, status: rule.status ?? 'warn', detail: rule.detail, rare: rule.rare, evidence: [`${rule.path}`, `${rule.name} = ${v.length > 60 ? `${v.slice(0, 60)}…` : v}`], ...fix })
  }

  const w = j('windows')
  w.looked(24)
  // Windows itself ships several of these memory values as 0, which is no tweak.
  const gone = arr(r.gone).filter((g) => !regOwner(ctx, g.path, g.name) && !(g.value === '0' && /\\Memory Management$/i.test(g.path)))
  if (gone.length) {
    w.info('reg:dead', `${plural(gone.length, 'old tweak')} on this PC do${gone.length === 1 ? 'es' : ''} nothing`, 'These settings come from guides for older versions of Windows. Tachyon searched the parts of your Windows that used to read them, and the names are no longer in there. Removing them makes it clear what is really changed on this PC.', {
      rare: true, evidence: gone.map((g) => `${g.name} = ${g.value}`), ...repair('Remove them', [{ do: 'reg', wants: gone.map((g) => ({ path: g.path, name: g.name, kind: g.kind, value: null })) }])
    })
  }
  const x = r.extra
  if (x) {
    const inject = [...arr(x.appinit).map((a) => a.dlls), ...arr(x.appcert)]
    if (inject.length) w.warn('inject', 'Something loads itself into every program you start', 'This is an old way for software to run inside other programs. Security tools once used it; today it is mostly malware, and anti-cheats react badly to it.', { rare: true, urgent: true, evidence: inject, ...(arr(x.appinit).length ? repair('Stop it loading', [{ do: 'reg', wants: arr(x.appinit).map((a) => ({ path: a.path, name: 'LoadAppInit_DLLs', kind: 'DWord', value: 0 })) }], { restart: true }) : {}) })
    if (x.shell && !/^"?(c:\\windows\\)?explorer\.exe"?,?$/i.test(x.shell.trim())) w.warn('shell', 'Something other than File Explorer starts when you sign in', 'Windows normally starts explorer.exe as the desktop. Another program has put itself there. Some custom desktops do this; so does malware.', { urgent: true, evidence: [`Shell = ${x.shell}`] })
    if (x.userinit && !/^([a-z]:\\windows\\system32\\)?userinit\.exe,?\s*$/i.test(x.userinit.trim())) w.warn('userinit', 'An extra program runs every time you sign in, hidden from the startup list', 'It has added itself to a place that normally holds only one Windows program. Malware uses this because Task Manager does not show it.', { rare: true, urgent: true, evidence: [`Userinit = ${x.userinit}`] })
    if (x.winhttp) j('network').warn('net:winhttp', 'A hidden proxy handles your launchers and updates', 'Windows services and many launchers use a separate proxy setting that the Settings app does not show. One is set here. If that server is slow or gone, updates and sign-ins fail while your browser works.', { rare: true, evidence: [`Proxy: ${x.winhttp}`] })
  }
  return merge(...by.values())
}

/* ---------------- Leftovers and damage in Windows ---------------- */

export interface WindowsRaw {
  services: Record<string, number>
  dead: { name: string; start: number; file: string; title: string }[]
  tasks: { path: string; name: string; file: string }[]
  debuggers: { exe: string; debugger: string; path: string; exists: boolean }[]
  heap: { exe: string; flag: number; path: string }[]
  filters: { on: string; name: string; company: string; what: string; exists: boolean }[]
  vulkan: { key: string; file: string; on: boolean; exists: boolean }[]
  compat: { key: string; exe: string; value: string }[]
  env: Record<string, string>
  bcd: Record<string, string> | null
  hosts: string[]
  hostsLines: number
  path: { raw: string; missing: string[]; system32: boolean } | null
}

const GAME_HOSTS = /(^|\.)(steam(powered|community|content|static|games)?\.com|steamserver\.net|riotgames\.com|leagueoflegends\.com|playvalorant\.com|epicgames\.(com|dev)|unrealengine\.com|easyanticheat\.net|easy\.ac|battleye\.com|ea\.com|origin\.com|ubisoft\.com|ubi\.com|battle\.net|blizzard\.com|activision\.com|callofduty\.com|xbox(live|ab|services)?\.com|playfab\.com|playstation\.(com|net)|rockstargames\.com|roblox\.com|minecraft\.net|mojang\.com|discord(app)?\.(com|gg|net)|faceit\.com|live\.com|microsoftonline\.com|windowsupdate\.com|update\.microsoft\.com)$/i

const BCD: { name: string; bad: (v: string) => boolean; title: string; detail: string; status?: 'info'; urgent?: boolean }[] = [
  { name: 'numproc', bad: () => true, title: 'Windows is limited to part of your processor', detail: 'A start-up option caps how many threads Windows may use. It is left over from the "number of processors" box in System Configuration.', urgent: true },
  { name: 'onecpu', bad: isYes, title: 'Windows is limited to a single core', detail: 'A start-up option makes Windows ignore every core but the first.', urgent: true },
  { name: 'truncatememory', bad: () => true, title: 'Windows is told to ignore part of your memory', detail: 'A start-up option caps how much memory Windows may use. It is left over from the "maximum memory" box in System Configuration.', urgent: true },
  { name: 'removememory', bad: () => true, title: 'Windows is told to ignore part of your memory', detail: 'A start-up option takes memory away from Windows.', urgent: true },
  { name: 'useplatformclock', bad: isYes, title: 'Windows is forced to use the slow motherboard clock', detail: 'Old guides call this the HPET tweak. It makes every time check several times slower, and games do thousands per frame.' },
  { name: 'useplatformtick', bad: isYes, title: 'Windows is forced to use a slower timer', detail: 'This start-up option takes Windows off the processor\'s own timer. It can lower timer precision and frame pacing gets less even.' },
  { name: 'testsigning', bad: isYes, title: 'Windows accepts drivers nobody has checked', detail: 'Test mode is on. Any program with administrator rights can load any driver, and most anti-cheats refuse to start a game.' },
  { name: 'nointegritychecks', bad: isYes, title: 'Windows does not check driver signatures', detail: 'Any program with administrator rights can load any driver, and most anti-cheats refuse to start a game.' },
  { name: 'debug', bad: isYes, title: 'Windows starts in debug mode', detail: 'Kernel debugging is meant for people who write drivers. It changes timing, and anti-cheats such as Vanguard, BattlEye and Easy Anti-Cheat close games because of it.' },
  { name: 'uselegacyapicmode', bad: isYes, title: 'Processor interrupts run in an old, slower mode', detail: 'This start-up option turns off the faster way modern processors deliver interrupts. It is meant for hardware from before 2010.' },
  { name: 'safeboot', bad: () => true, title: 'Windows is set to keep starting in safe mode', detail: 'Until this is removed, every start loads only basic drivers: no graphics driver, often no sound and no network.', urgent: true },
  { name: 'tscsyncpolicy', bad: () => true, title: 'Clock syncing between cores was changed by hand', detail: 'Windows picks the right method for your processor by itself. A fixed one from a tweak pack helps nobody and can make time run unevenly between cores.', status: 'info' },
  { name: 'usefirmwarepcisettings', bad: isYes, title: 'Windows cannot arrange devices the way it wants', detail: 'This start-up option makes Windows keep the motherboard\'s layout for cards. It can leave devices sharing an interrupt or without room for Resizable BAR.', status: 'info' }
]

export function judgeWindows(o: WindowsRaw, ctx: JudgeContext, wifi: boolean, threads: number): Out {
  const w = new Judge(ctx, 'windows')

  for (const s of CORE_SERVICES) {
    const v = o.services?.[s.name]
    if (v === undefined || v < 0) continue
    w.looked()
    if (v === 4 && !serviceOwner(ctx, s.name)) {
      w.warn(`service:${s.name}`, `${s.title} is switched off`, `${s.breaks} Another tool or script did this, not Tachyon.`, { evidence: [`Service ${s.name}: disabled`], ...repair('Switch it back on', [{ do: 'service', name: s.name, start: s.start }], { restart: true }) })
    }
  }
  const wlan = o.services?.WlanSvc
  if (wifi && wlan === 4) w.warn('service:WlanSvc', 'The Wi-Fi service is switched off', 'This PC has Wi-Fi, but nothing can connect until the service runs.', repair('Switch it back on', [{ do: 'service', name: 'WlanSvc', start: 2 }]))

  const dead = arr(o.dead)
  w.looked(dead.length + arr(o.tasks).length + 6)
  if (dead.length) w.info('dead:services', `${plural(dead.length, 'service')} start${dead.length === 1 ? 's' : ''} with Windows but ${dead.length === 1 ? 'its file is' : 'their files are'} gone`, 'The program was removed but its entry stayed. Windows tries and fails to start it every time, which slows startup and fills the logs.', { rare: true, evidence: dead.map((d) => `${d.title && !d.title.startsWith('@') ? d.title : d.name}: ${d.file} is missing`), ...repair('Switch them off', dead.map((d) => ({ do: 'service', name: d.name, start: 4 }))) })
  // Windows keeps some tasks of its own whose program it no longer has. They are not leftovers, and one looks after Secure Boot.
  const tasks = arr(o.tasks).filter((t) => !/^\\Microsoft\\Windows\\/i.test(t.path))
  if (tasks.length) w.info('dead:tasks', `${plural(tasks.length, 'scheduled task')} point${tasks.length === 1 ? 's' : ''} to ${tasks.length === 1 ? 'a program that is' : 'programs that are'} gone`, 'They run on a schedule and fail every time.', { rare: true, evidence: tasks.map((t) => `${t.path}${t.name}: ${t.file} is missing`), ...repair('Switch them off', tasks.map((t) => ({ do: 'task', path: t.path, name: t.name }))) })

  for (const d of arr(o.debuggers)) {
    if (/^taskmgr\.exe$/i.test(d.exe) && d.exists) continue
    const wow = d.path.includes('WOW6432Node')
    if (wow && arr(o.debuggers).some((x) => x !== d && x.exe === d.exe && !x.path.includes('WOW6432Node'))) continue
    const same = arr(o.debuggers).filter((x) => x.exe === d.exe)
    w.warn(`ifeo:${d.exe}`, d.exists ? `Starting ${d.exe} starts something else instead` : `${d.exe} cannot start`, d.exists ? 'A debugging entry sends every start of this program to another one. Tools use it to block or replace programs, and malware uses it to hide.' : 'A debugging entry sends every start of this program to a file that no longer exists, so nothing happens when you open it.', { rare: true, urgent: true, evidence: [`${d.exe} → ${d.debugger}`], ...repair('Remove the entry', [{ do: 'reg', wants: same.map((x) => ({ path: x.path, name: 'Debugger', kind: 'String', value: null })) }]) })
  }
  const heap = arr(o.heap)
  if (heap.length) w.warn('heap', `Memory debugging is on for ${list(heap.map((h) => h.exe))}`, 'Every piece of memory these programs use is checked and padded, which can make them several times slower. Developers use it to find bugs; somebody left it on.', { rare: true, evidence: heap.map((h) => `${h.exe}: GlobalFlag 0x${h.flag.toString(16)}`), ...repair('Switch it off', [{ do: 'reg', wants: heap.map((h) => ({ path: h.path, name: 'GlobalFlag', kind: 'String', value: null })) }]) })

  /* Boot options */
  const p = new Judge(ctx, 'processor')
  if (o.bcd) {
    for (const b of BCD) {
      p.looked()
      const v = o.bcd[b.name]
      if (v === undefined || !b.bad(v) || ctx.defs.some((t) => ctx.tweaks[t.id] === 'applied' && t.script?.apply.includes(`'${b.name}'`) && t.id !== 'latency.hpet')) continue
      p.add({ id: `bcd:${b.name}`, title: b.title, status: b.status ?? 'warn', detail: b.detail, rare: true, urgent: b.urgent, evidence: [`Start-up option ${b.name} = ${v}`], ...repair('Remove the option', [{ do: 'bcd', name: b.name }], { restart: true }) })
    }
    if (!p.items.length) p.ok('bcd', 'No harmful start-up options', `${BCD.length} options that tweak guides change were checked.`)
  }

  /* Environment */
  for (const [key, v] of Object.entries(o.env ?? {})) {
    const at = key.lastIndexOf('|')
    const [path, name] = [key.slice(0, at), key.slice(at + 1)]
    w.looked()
    const off = (value: string | null = null, kind = 'String'): Partial<Finding> => repair('Remove it', [{ do: 'reg', wants: [{ path, name, kind, value }] }])
    const base = { rare: true, evidence: [`${name} = ${v}`] }
    if (name === 'NUMBER_OF_PROCESSORS') {
      if (threads && Number(v) > 0 && Number(v) < threads && path.startsWith('HKLM')) w.warn('env:threads', `Programs are told this PC has ${v} threads instead of ${threads}`, 'Some games and tools size themselves from this value, so they use only part of the processor.', { ...base, ...repair('Correct it', [{ do: 'reg', wants: [{ path, name, kind: 'String', value: String(threads) }] }], { restart: true }) })
    } else if (/SYMBOL_PATH/.test(name)) w.info(`env:${name}`, 'Programs look up debugging data when they start or crash', 'This variable makes some tools download large symbol files at bad moments. Developers set it; games gain nothing from it.', { ...base, ...off() })
    else if (name === '__COMPAT_LAYER') w.warn('env:compat', 'Every program runs in compatibility mode', 'A system-wide variable puts an old-Windows compatibility layer around everything you start.', { ...base, ...off() })
    else if (/^(VK_INSTANCE_LAYERS|VK_LAYER_PATH|VK_LOADER_DEBUG|VK_ICD_FILENAMES)$/.test(name) || /ENABLE_\w*LAYER/.test(name)) w.warn(`env:${name}`, 'A developer setting changes how Vulkan games run', `${name} forces extra layers or a certain driver on every Vulkan game. Validation layers alone can halve the frame rate.`, { ...base, ...off() })
    else if (/ENABLE_PROFILING$/.test(name) && v === '1') w.warn(`env:${name}`, 'Every .NET program runs under a profiler', 'A profiling tool left this on. It slows down launchers and tools made with .NET, and can stop them from starting.', { ...base, ...off() })
  }

  /* Vulkan */
  const g = new Judge(ctx, 'graphics')
  const layers = arr(o.vulkan)
  g.looked(layers.length + 1)
  const lost = layers.filter((l) => !l.exists)
  if (lost.length) g.warn('vulkan:missing', `Vulkan games look for ${plural(lost.length, 'overlay')} that no longer exist${lost.length === 1 ? 's' : ''}`, 'A program that hooks into Vulkan games was removed, but its entry stayed. It can stop Vulkan games from starting, usually with an error that blames the graphics driver.', { rare: true, evidence: lost.map((l) => l.file), ...repair('Remove the entries', [{ do: 'reg', wants: lost.map((l) => ({ path: l.key, name: l.file, kind: 'DWord', value: null })) }]) })
  const active = layers.filter((l) => l.exists && l.on && /ImplicitLayers/i.test(l.key) && !/WOW6432Node/i.test(l.key))
  const hooks = active.filter((l) => !/fossilize/i.test(l.file))
  if (hooks.length >= 3) g.info('vulkan:layers', `${hooks.length} overlays load into every Vulkan game`, 'Each one sits between the game and the graphics driver, and they can trip over each other. Turn off the overlays you do not use in their own apps.', { rare: true, evidence: hooks.map((l) => l.file) })

  /* Old compatibility settings on games */
  const compat = arr(o.compat).filter((c) => ctx.games.some((x) => x.dir && c.exe.toLowerCase().startsWith(`${x.dir.toLowerCase()}\\`)))
  if (compat.length) g.warn('compat', `${plural(compat.length, 'game')} run${compat.length === 1 ? 's' : ''} in compatibility mode for an old Windows`, 'The game is told it runs on an older version of Windows, which can switch off newer graphics features and confuse anti-cheats.', { rare: true, evidence: compat.map((c) => `${c.exe}: ${c.value}`), ...repair('Run them normally', [{ do: 'reg', wants: compat.map((c) => ({ path: c.key, name: c.exe, kind: 'String', value: null })) }]) })

  /* Drivers in the way of input */
  const dv = new Judge(ctx, 'devices')
  const filters = arr(o.filters)
  dv.looked(filters.length + 6)
  const missing = filters.filter((f) => !f.exists)
  if (missing.length) dv.warn('filter:missing', `A removed program still has a hook on your ${list(missing.map((f) => f.on))}`, 'Its driver file is gone but Windows still tries to load it for every device of that kind. When that fails, the devices stop working, often after an update.', { rare: true, evidence: missing.map((f) => `${f.name} on ${f.on}`), steps: ['Install the program again, then remove it with its own uninstaller.'] })
  const input = filters.filter((f) => f.exists && ['mouse', 'keyboard', 'input'].includes(f.on))
  if (input.length) dv.info('filter:input', `${plural(input.length, 'program')} see${input.length === 1 ? 's' : ''} your ${list(input.map((f) => (f.on === 'input' ? 'controllers' : f.on)))} before Windows does`, 'Their drivers sit between the hardware and Windows and handle every event first. Good ones cost next to nothing. If input ever feels delayed or a device stops responding, look here first.', { rare: true, evidence: input.map((f) => `${f.on === 'input' ? 'Controllers and other input devices' : f.on === 'mouse' ? 'Mouse' : 'Keyboard'}: ${f.what || f.name}${f.company ? ` (${f.company})` : ''}`) })

  /* Hosts file */
  const n = new Judge(ctx, 'network')
  n.looked(o.hostsLines + 1)
  const blocked = arr(o.hosts).filter((l) => {
    const [ip, ...names] = l.replace(/#.*$/, '').trim().split(/\s+/)
    return /^(0\.0\.0\.0|127\.|::1$|::$)/.test(ip) && names.some((x) => GAME_HOSTS.test(x))
  })
  if (blocked.length) n.warn('hosts:games', `${plural(blocked.length, 'address', 'addresses')} that games need ${blocked.length === 1 ? 'is' : 'are'} blocked on this PC`, 'The hosts file sends these names nowhere. Sign-ins, matchmaking, updates or anti-cheats that need them fail with vague network errors. Privacy scripts often go too far here.', { rare: true, evidence: blocked, ...repair('Unblock them', [{ do: 'hosts', lines: blocked }]) })
  if (o.hostsLines > 5000) n.warn('hosts:big', `The hosts file has ${o.hostsLines.toLocaleString('en-US')} entries`, 'Windows was never made for block lists this long. Its DNS service reads the whole file again after every change and network reconnect, using a full core for up to minutes.', { rare: true, evidence: [`${o.hostsLines.toLocaleString('en-US')} active lines`], steps: ['Block ads and trackers in your browser or router instead, and shorten the file.'] })

  /* PATH */
  if (o.path) {
    w.looked(o.path.raw.split(';').length)
    const key = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'
    if (!o.path.system32) w.warn('path:system32', 'Windows tools are missing from the search path', 'The Path variable no longer lists the System32 folder, so installers and scripts cannot find basic Windows commands.', { urgent: true, evidence: [o.path.raw.slice(0, 300)], ...repair('Add it back', [{ do: 'path', key, remove: [], add: ['%SystemRoot%\\system32', '%SystemRoot%', '%SystemRoot%\\System32\\Wbem'] }], { restart: true }) })
    const miss = arr(o.path.missing)
    if (miss.length) w.info('path:missing', `Windows searches ${plural(miss.length, 'folder')} that ${miss.length === 1 ? 'is' : 'are'} gone`, 'Removed programs left their folders in the Path variable. Windows looks there every time it searches for a program.', { rare: true, evidence: miss, ...repair('Clean it up', [{ do: 'path', key, remove: miss, add: [] }]) })
  }
  if (!w.items.some((i) => i.status === 'warn')) w.ok('windows:core', 'Every service games rely on can run', `${Object.values(o.services ?? {}).filter((v) => v >= 0).length} core services checked; no leftovers block a program from starting.`)
  return merge(w, p, g, dv, n)
}

/* ---------------- Windows health and security ---------------- */

export interface SystemRaw {
  build: number
  edition: string
  health: string
  wmi: string
  /** state: 0 off, 1 on, 2 paused, 3 expired */
  antivirus: { name: string; state: number }[]
  drivers: { service: string; name: string; file: string; company: string }[]
  runtimes: Record<string, string>
  counters: boolean
  firewallRules: number
  admin: boolean
}

export function judgeSystem(o: SystemRaw, ctx: JudgeContext): Out {
  const w = new Judge(ctx, 'windows')
  w.looked(Object.keys(o.runtimes ?? {}).length + 6)

  if (/^repairable$/i.test(o.health)) w.warn('health', 'Windows has damaged system files', 'Windows keeps a store of clean system files, and part of it is broken. That causes failed updates and crashes that look random. It can be repaired.', { urgent: true, evidence: [`Component store: ${o.health}`], fix: { kind: 'boost', label: 'Repair Windows files', id: 'sys.repair' } })
  else if (/^nonrepairable$/i.test(o.health)) w.warn('health', 'Windows is damaged beyond its own repair', 'The store of clean system files cannot be fixed. Windows needs to be installed over itself, which keeps your files and programs.', { urgent: true, evidence: [`Component store: ${o.health}`], steps: ['Open Settings, System, Recovery.', 'Choose "Fix problems using Windows Update" and reinstall.'] })
  else if (/^healthy$/i.test(o.health)) w.ok('health', 'Windows system files are healthy', 'The component store has no damage on record.')
  if (o.wmi === 'bad') w.warn('wmi', 'The Windows hardware database is damaged', 'Hardware monitors, launchers and Windows itself ask this database (WMI) about the PC. Damaged, it gives wrong answers, or uses the processor for nothing.', { rare: true, evidence: ['The WMI repository failed its own check'], ...repair('Repair it', [{ do: 'wmi' }], { confirm: { title: 'Repair the hardware database?', body: 'Windows rebuilds it from what it can save. A program that registered itself there may need to be installed again. This cannot be undone.', confirm: 'Repair it' } }) })
  if (!o.counters) w.warn('counters', 'Performance readings are broken', 'Task Manager, overlays and frame rate tools read these counters. Here they return nothing.', { rare: true, ...repair('Rebuild them', [{ do: 'counters' }]) })

  const av = arr(o.antivirus)
  const on = av.filter((a) => a.state === 1)
  const paused = av.filter((a) => a.state === 2 || a.state === 3)
  if (on.length > 1) w.warn('av:two', `${on.length} antivirus programs are watching at the same time`, 'Both scan every file a game opens, one after the other, and they can lock files on each other. Loading times suffer most. Keep one.', { evidence: on.map((a) => a.name) })
  else if (!on.length && av.length) {
    const p = paused[0]
    w.warn('av:none', p ? `${p.name} is ${p.state === 3 ? 'expired' : 'paused'}, and nothing else protects this PC` : 'No antivirus is running', `${p ? 'While it is installed, Windows keeps its own Defender off, so right now neither of them checks what you download or start.' : 'Nothing checks what you download or start.'} If you paused it for a game, remember to turn it back on.`, { evidence: av.map((a) => `${a.name}: ${['off', 'on', 'paused', 'expired'][a.state] ?? 'unknown'}`), fix: { kind: 'settings', label: 'Open Windows Security', uri: 'windowsdefender:' } })
  } else if (on.length === 1) w.ok('av', `${on[0].name} is protecting this PC`, 'One antivirus is active, which is how it should be.')

  const seen = new Set<string>()
  for (const d of arr(o.drivers)) {
    if (seen.has(d.name.toLowerCase())) continue
    seen.add(d.name.toLowerCase())
    w.warn(`driver:${d.name}`, `${d.name} is running, a driver with a known security hole`, `Hardware monitoring, RGB lighting and fan control tools install drivers like this one to reach the hardware. Old versions let any program take over Windows, so malware brings them along on purpose, and anti-cheats such as Vanguard and FACEIT refuse to run beside some of them.`, {
      rare: true, evidence: [d.file.replace(/^\\\?\?\\/, ''), d.company ? `From ${d.company}` : 'No maker named', `Service ${d.service}`],
      ...repair('Switch it off', [{ do: 'service', name: d.service, start: 4 }], { restart: true, confirm: { title: `Switch off ${d.name}?`, body: 'The program that installed it loses control of its hardware: lighting, fan curves or temperature readings may stop until you update or reinstall that program. If fans are controlled by it, check your temperatures afterwards. You can undo this here.', confirm: 'Switch it off' } })
    })
  }

  const rt = o.runtimes ?? {}
  const vc = Object.entries(rt).filter(([f]) => /vcruntime|msvcp/i.test(f))
  const gone = vc.filter(([, v]) => !v)
  const link = { kind: 'link' as const, label: 'Open Microsoft\'s page', url: 'https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist' }
  if (gone.length) w.warn('runtime:vc', 'A runtime most games need is missing', 'The Visual C++ runtime is not fully installed. Games close at launch with an error about a missing DLL, or with no message at all.', { evidence: gone.map(([f]) => `${f} is missing`), steps: ['Install both the x64 and the x86 version from Microsoft\'s page.'], fix: link })
  else {
    const old = vc.filter(([f, v]) => /msvcp140\.dll/i.test(f) && Number(v.split('.')[0]) === 14 && Number(v.split('.')[1]) < 40)
    if (old.length) w.warn('runtime:vcold', 'An outdated runtime can crash newer games at launch', 'Programs built with recent tools crash at once when the installed Visual C++ runtime is older than version 14.40, and the crash looks like the game\'s fault.', { rare: true, evidence: old.map(([f, v]) => `${f}: version ${v}`), steps: ['Install both the x64 and the x86 version from Microsoft\'s page.'], fix: link })
  }
  if (/N$/.test(o.edition) && rt['System32\\mfplat.dll'] === '') w.warn('runtime:media', 'This edition of Windows has no media support', 'Windows N comes without the parts games use to play videos. Some show a black screen or close when a cutscene starts.', { fix: { kind: 'settings', label: 'Add the Media Feature Pack', uri: 'ms-settings:optionalfeatures' } })
  if (!gone.length && vc.length) w.ok('runtime', 'The runtimes games need are installed', `Visual C++ ${rt['System32\\msvcp140.dll']} for 64-bit and 32-bit games.`)
  if (o.firewallRules > 3000) w.info('firewall:rules', `The firewall has ${o.firewallRules.toLocaleString('en-US')} rules`, 'Some launchers and apps add a new rule at every update and never remove the old ones. Windows checks the list for each new connection.', { rare: true, evidence: [`${o.firewallRules.toLocaleString('en-US')} rules; a normal PC has a few hundred`] })
  return merge(w)
}

/* ---------------- Power ---------------- */

export interface PowerRaw {
  scheme: string
  values: Record<string, number>
  overlay: string
  thermal: { zone: string; limit: number; reasons: number }[]
}

const PROC = '54533251-82be-4824-96c1-47b60b740d00'

export function judgePower(o: PowerRaw, ctx: JudgeContext): Out {
  const p = new Judge(ctx, 'processor')
  p.looked(7)
  const v = o.values ?? {}
  const cap = Math.min(v.max ?? 100, v.max1 ?? 100)
  const step = (setting: string, value: number): Partial<Finding> => repair('Lift the limit', [{ do: 'power', sub: PROC, setting, value }])
  if (cap < 100) {
    const key = (v.max ?? 100) < 100 ? 'bc5038f7-23e0-4960-96da-33abaf5935ec' : 'bc5038f7-23e0-4960-96da-33abaf5935ed'
    p.warn('power:max', `The power plan holds the processor at ${cap}%`, `${cap === 99 ? 'At 99% the processor never uses its boost speed at all, which is often a quarter of its performance. ' : ''}People set this to lower temperatures and forget about it.`, { urgent: true, evidence: [`Maximum processor state: ${cap}%`], ...step(key, 100) })
  }
  const mhz = v.freq || v.freq1
  if (mhz) p.warn('power:mhz', `The power plan caps the processor at ${mhz} MHz`, 'This limit is hidden from the normal power settings, so most tools never show it.', { rare: true, urgent: true, evidence: [`Maximum processor frequency: ${mhz} MHz`], ...step(v.freq ? '75b0ae3f-bce0-45a7-8c89-c9611c25e100' : '75b0ae3f-bce0-45a7-8c89-c9611c25e101', 0) })
  if (v.boost === 0) p.warn('power:boost', 'Processor boost is switched off', 'The processor stays at its base speed. The setting is hidden, so it is easy to miss after following a guide for lower temperatures.', { rare: true, evidence: ['Processor performance boost mode: disabled'], ...step('be337238-0d82-4146-a960-4f3749d470c7', 2) })
  if (v.cooling === 0 && !ctx.laptop) p.info('power:cooling', 'Windows slows the processor before it speeds up the fans', 'The cooling policy is set to passive, which is meant for quiet laptops.', { rare: true, evidence: ['System cooling policy: passive'], ...step('94d3a615-a899-4ac5-ae2b-e4d8f634367f', 1) })
  if (!p.items.length) p.ok('power:limits', 'No hidden limits on the processor', 'The power plan allows full speed and boost.')
  const hot = arr(o.thermal).filter((t) => t.limit > 0 && t.limit < 100)
  if (hot.length) p.warn('heat', 'Heat is slowing this PC down right now', `Windows has been told to hold back to ${Math.min(...hot.map((h) => h.limit))}% because something is too hot.`, { urgent: true, evidence: hot.map((h) => `${h.zone.replace(/^\\_TZ\./, '')}: held at ${h.limit}%`), steps: ['Clean the dust out of fans and filters.', 'Check that the processor cooler is seated and its fan or pump runs.'] })
  else p.ok('heat', 'Nothing is being slowed down by heat', 'No thermal limit is active.')
  return merge(p)
}

/* ---------------- Drives ---------------- */

export interface StorageRaw {
  admin: boolean
  disks: { id: string; name: string; media: string; bus: string; health: string; gb: number; wear?: number | null; temp?: number | null; badReads?: number | null; badWrites?: number | null; hours?: number | null }[]
  volumes: { letter: string; disk: string; fs: string; health: string; aligned: boolean; freeGb: number; sizeGb: number; dirty: boolean; system: boolean; damaged: boolean }[]
  games: { name: string; dir: string; letter: string; compressed: boolean; cloud: boolean }[]
  pagefile: { auto: boolean; files: { file: string; mb: number; peak: number }[]; limitGb: number; freeGb: number; ramGb: number }
  fsFilters: string[]
  encrypted: { letter: string; method: number }[]
  testFile: string
}

export function judgeStorage(o: StorageRaw, ctx: JudgeContext, lastTrim: string | null): Out {
  const s = new Judge(ctx, 'storage')
  const disks = arr(o.disks)
  const vols = arr(o.volumes)
  s.looked(disks.length * 6 + vols.length * 4 + arr(o.games).length * 3)
  const ssd = (id: string): boolean => disks.some((d) => d.id === id && (d.media === 'SSD' || d.bus === 'NVMe'))
  for (const d of disks) {
    const facts = [`${d.gb} GB ${d.bus} ${d.media === 'Unspecified' ? 'drive' : d.media}`, ...(d.hours ? [`${d.hours.toLocaleString('en-US')} hours of use`] : []), ...(d.wear !== null && d.wear !== undefined ? [`${d.wear}% of its life used`] : []), ...(d.temp ? [`${d.temp} °C`] : [])]
    if (d.health && d.health !== 'Healthy') s.warn(`disk:health:${d.id}`, `${d.name} is failing`, 'The drive reports that it is not healthy. Copy anything you care about to another drive today.', { urgent: true, evidence: [`Health: ${d.health}`, ...facts] })
    else if ((d.wear ?? 0) >= 80) s.warn(`disk:wear:${d.id}`, `${d.name} has used ${d.wear}% of its life`, 'SSDs wear out as they are written to. It still works, but plan to replace it and keep a copy of your files.', { urgent: (d.wear ?? 0) >= 95, evidence: facts })
    else if ((d.badReads ?? 0) > 0 || (d.badWrites ?? 0) > 0) s.warn(`disk:errors:${d.id}`, `${d.name} has had errors it could not correct`, 'Some reads or writes failed for good. Keep a copy of your files elsewhere and watch whether the number grows.', { rare: true, evidence: [`${d.badReads ?? 0} failed reads, ${d.badWrites ?? 0} failed writes`, ...facts] })
    else if ((d.temp ?? 0) >= 70) s.warn(`disk:hot:${d.id}`, `${d.name} is at ${d.temp} °C`, 'NVMe drives slow themselves down when they get this hot, which shows as long loading and stutter in open-world games.', { rare: true, evidence: facts, steps: ['Fit the motherboard\'s metal cover over the drive, with the film peeled off its pad.', 'Make sure some air moves past it, above all when it sits under the graphics card.'] })
    else if (d.bus !== 'USB') s.ok(`disk:health:${d.id}`, `${d.name} is healthy`, `${facts.join(', ')}.`)
  }
  for (const v of vols) {
    if (v.dirty || v.damaged) {
      const evidence = [...(v.damaged ? [`Windows found something in the file system of ${v.letter}: that it wants to repair`] : []), ...(v.dirty ? [`The file system on ${v.letter}: is marked dirty`] : [])]
      // Windows cannot repair the drive it runs from, except while it starts.
      if (v.system) s.warn(`disk:dirty:${v.letter}`, `Windows wants to check drive ${v.letter}: at the next start`, 'It found something in the file system that it cannot put right while it is running from that drive. It does that by itself during a restart, which can take a few minutes longer. This alone does not mean the drive is failing.', { evidence, fix: { kind: 'restart', label: 'Restart now' }, steps: ['Save your work and restart the PC. Choose Restart, not Shut down.', 'If the start takes longer, let it finish. Do not switch the PC off.', 'Scan again afterwards. If this comes back every time, keep a copy of your files on another drive.'] })
      else s.warn(`disk:dirty:${v.letter}`, `The file system on drive ${v.letter}: needs a repair`, 'Windows marked the drive as possibly damaged, usually after a power cut, a crash or unplugging it too early. The repair closes everything that is open on this drive.', { evidence, ...repair('Repair the drive', [{ do: 'scandisk', letter: v.letter }], { confirm: { title: `Repair drive ${v.letter}:?`, body: `Windows takes drive ${v.letter}: away from every program for a moment, so anything open on it is closed and unsaved work there is lost. Damaged files can be cut short or removed. If something on this drive matters to you, copy it elsewhere first. This cannot be undone.`, confirm: 'Repair it' } }) })
    }
    if (!v.aligned && ssd(v.disk)) s.info(`disk:align:${v.letter}`, `Drive ${v.letter}: is laid out in a way that slows its SSD`, 'The partition does not start on a boundary the SSD likes, so many reads and writes cost two instead of one. This comes from copying an old hard drive to an SSD. Only making the partition again fixes it.', { rare: true, evidence: [`Partition on disk ${v.disk} is not aligned to 4 KB`] })
  }
  const games = arr(o.games)
  const diskOf = (letter: string): StorageRaw['disks'][number] | undefined => disks.find((d) => d.id === vols.find((v) => v.letter === letter)?.disk)
  const hdd = games.filter((g) => diskOf(g.letter)?.media === 'HDD')
  if (hdd.length && disks.some((d) => d.media === 'SSD')) s.info('games:hdd', `${plural(hdd.length, 'game')} ${hdd.length === 1 ? 'is' : 'are'} on a hard drive although you have an SSD`, 'Newer games read from the drive while you play and stutter on a hard drive. Most launchers can move a game without downloading it again.', { evidence: hdd.map((g) => `${g.name}: ${g.dir}`) })
  const packed = games.filter((g) => g.compressed)
  if (packed.length) s.info('games:compressed', `${plural(packed.length, 'game')} ${packed.length === 1 ? 'is' : 'are'} stored compressed`, 'The processor has to unpack everything the game reads, while it is running the game.', { rare: true, evidence: packed.map((g) => g.dir), steps: ['Right-click the game\'s folder, choose Properties, then Advanced.', 'Clear "Compress contents to save disk space" and apply it to everything inside.'] })
  const cloud = games.filter((g) => g.cloud)
  if (cloud.length) s.warn('games:cloud', `${plural(cloud.length, 'game')} ${cloud.length === 1 ? 'is' : 'are'} inside your OneDrive folder`, 'OneDrive uploads every file the game writes and can lock or remove files while you play.', { rare: true, evidence: cloud.map((g) => g.dir) })
  for (const v of vols.filter((x) => games.some((g) => g.letter === x.letter) && x.letter !== 'C' && x.sizeGb > 60 && x.freeGb / x.sizeGb < 0.05)) s.warn(`disk:full:${v.letter}`, `Your games drive ${v.letter}: is almost full`, 'Updates need room for a second copy of the files they change, and SSDs slow down when they are nearly full.', { evidence: [`${v.freeGb} GB free of ${v.sizeGb} GB`] })

  if (lastTrim !== undefined && disks.some((d) => d.media === 'SSD')) {
    const days = lastTrim ? Math.floor((ctx.now.getTime() - new Date(lastTrim).getTime()) / 86_400_000) : -1
    if (days < 0 || days > 45) s.info('disk:trim', days < 0 ? 'Windows has no record of looking after your SSD' : `Your SSD was last looked after ${days} days ago`, 'Windows should tell the SSD about free space about once a week. When that stops, writes slow down over time.', { rare: true, fix: { kind: 'boost', label: 'Do it now', id: 'sys.trim' } })
    else s.ok('disk:trim', 'Windows looks after your SSD', `Last TRIM ${days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}.`)
  }

  const m = new Judge(ctx, 'memory')
  m.looked(3)
  const pf = o.pagefile
  if (pf && !(ctx.tweaks['memory.pagefile'] === 'applied')) {
    const mb = arr(pf.files).reduce((a, f) => a + f.mb, 0)
    if (!mb && !pf.auto) m.warn('pagefile:none', 'The page file is switched off', 'When memory fills up, Windows has nowhere to go and closes the game without a message. Several games refuse to start without it. It costs no speed while memory is free.', { evidence: [`${pf.ramGb} GB of memory, no page file`], ...repair('Let Windows manage it', [{ do: 'pagefile' }], { restart: true }) })
    else if (!pf.auto && mb && mb < 4096 && pf.ramGb < 48) m.warn('pagefile:small', `The page file is fixed at ${(mb / 1024).toFixed(1)} GB`, 'Large games reserve much more memory than they use, and Windows only allows it when memory plus page file can cover it. A small fixed page file is a well-hidden cause of "out of video memory" errors.', { rare: true, evidence: [`Memory plus page file: ${pf.limitGb} GB, ${pf.freeGb} GB left to promise`], ...repair('Let Windows manage it', [{ do: 'pagefile' }], { restart: true }) })
    else m.ok('pagefile', 'The page file is set up well', `Windows can promise programs ${pf.limitGb} GB in total.`)
    if (pf.limitGb && pf.freeGb / pf.limitGb < 0.08) m.warn('pagefile:full', 'Windows is almost out of memory to promise', 'Memory that programs reserved, used or not, is close to the limit. The next game or browser tab may close without a message.', { evidence: [`${pf.freeGb} GB left of ${pf.limitGb} GB`] })
  }

  const filters = arr(o.fsFilters)
  if (filters.length >= 3) s.info('disk:filters', `${filters.length} programs check every file before a game can open it`, 'Antivirus, backup and cloud tools put themselves between programs and the drive. Each adds a little to every one of the thousands of files a game opens.', { rare: true, evidence: filters.map((f) => f.replace('|', ' from ')) })
  const soft = arr(o.encrypted).filter((e) => [3, 4, 6, 7].includes(e.method))
  if (soft.length) s.info('disk:encrypted', `Drive ${list(soft.map((e) => `${e.letter}:`))} ${soft.length === 1 ? 'is' : 'are'} encrypted by the processor`, 'BitLocker or device encryption protects your files if the PC is stolen, and costs some speed on fast drives. Keep it on a laptop. Before you turn it off anywhere, know that anyone with the drive can then read it.', { evidence: soft.map((e) => `${e.letter}: software encryption, method ${e.method}`), fix: { kind: 'settings', label: 'Open encryption settings', uri: 'ms-settings:deviceencryption' } })
  return merge(s, m)
}

/* ---------------- Running programs and kernel memory ---------------- */

export interface ProcessesRaw {
  cpus: number
  count: number
  list: { name: string; pid: number; core: number; gpu: number; handles: number; gdi: number; user: number; gb: number }[]
}

export function judgeProcesses(o: ProcessesRaw, ctx: JudgeContext): Out {
  const p = new Judge(ctx, 'processor')
  p.looked(o.count)
  const l = arr(o.list)
  const own = /^(tachyon|electron|dwm|csrss|system|explorer)$/i
  const busy = l.filter((x) => !own.test(x.name) && (x.core >= 15 || x.gpu >= 8)).sort((a, b) => b.core + b.gpu * 2 - a.core - a.gpu * 2)
  if (busy.length) {
    const top = busy[0]
    p.info('busy', `${busy.length === 1 ? `${top.name} is` : `${busy.length} programs are`} working your PC right now`, 'Whatever they take is not there for a game. If you did not expect to see one here, that is what to look at. Close what you do not need before you play, or let Game Mode pause it.', { evidence: busy.slice(0, 8).map((x) => `${x.name}: ${x.core}% of one core${x.gpu ? `, ${x.gpu}% of the graphics card` : ''}`), fix: { kind: 'page', label: 'Set up Game Mode', page: 'gamemode' } })
  } else p.ok('busy', 'Nothing is quietly using the PC', `${o.count} programs running, none taking a noticeable share.`)
  const s = new Judge(ctx, 'stability')
  for (const x of l) {
    if (x.gdi > 7000 || x.user > 7000) s.warn(`leak:gdi:${x.name}`, `${x.name} is about to run out of window resources`, 'Windows gives each program 10,000 drawing objects. At the limit its windows go blank or it closes, and it can drag others down. Close it and start it again.', { rare: true, evidence: [`${Math.max(x.gdi, x.user).toLocaleString('en-US')} of 10,000 in use`] })
    else if (x.handles > 40_000) s.info(`leak:handles:${x.name}`, `${x.name} is slowly leaking`, 'It holds far more system resources than a program needs, and the number grows until Windows gets slow. Restarting the program clears it.', { rare: true, evidence: [`${x.handles.toLocaleString('en-US')} open handles; most programs stay under 5,000`] })
  }
  return merge(p, s)
}

export interface PoolRaw {
  total: number
  tags: string[]
  owner: string[]
}

export function judgePool(o: PoolRaw, ctx: JudgeContext): Out {
  const m = new Judge(ctx, 'memory')
  m.looked(2)
  const tags = arr(o.tags).map((t) => t.split('\t')).map(([tag, bytes, n]) => ({ tag, mb: Math.round(Number(bytes) / 1048576), n: Number(n) }))
  const top = tags[0]
  if (!top) return merge(m)
  const totalGb = o.total / 1024 ** 3
  const owner = arr(o.owner).map((x) => x.split('|'))
  const named = owner.length === 1 ? owner[0] : undefined
  const evidence = [`Kernel memory that can never be paged out: ${totalGb.toFixed(1)} GB`, ...tags.map((t) => `Tag ${t.tag}: ${t.mb} MB in ${plural(t.n, 'block')}`), ...owner.slice(0, 4).map((x) => `Tag ${top.tag} appears in ${x[0]}${x[2] ? ` (${x[2]})` : ''}`)]
  if (totalGb > 3 || top.mb > 1500) m.warn('pool', named ? `${named[2] || named[0]} is using ${top.mb} MB of memory that never comes back` : `A driver is holding ${top.mb} MB of memory that never comes back`, 'Drivers keep some memory for good. This much means one of them forgets to give it back, and it grows until a restart. Task Manager does not show it under any program.', { rare: true, evidence, fix: { kind: 'restart', label: 'Restart now' }, steps: ['Restart, then run the scan again after a day. If the number has grown, update or remove what it belongs to.'] })
  else if (top.mb > 400) m.info('pool', named ? `${named[2] || named[0]} keeps ${top.mb} MB of memory for itself` : `One driver keeps ${top.mb} MB of memory for itself`, `No program list shows this. It is ${named ? 'more than most drivers need' : 'labelled with a tag that no running driver file contains, so Tachyon cannot say which one it is'}. If the number is higher the next time you scan, it is a leak.`, { rare: true, evidence })
  else m.ok('pool', 'No driver is hoarding memory', `Drivers hold ${totalGb.toFixed(1)} GB in total, and the largest share is ${top.mb} MB.`)
  return merge(m)
}

/* ---------------- Network ---------------- */

export interface NetworkRaw {
  adapters: { name: string; what: string; id: string; primary: boolean; physical: boolean; speed: string; full: boolean; mtu: number; date: string; provider: string; rx: number; rxBad: number; rxDrop: number; tx: number; txBad: number; txDrop: number }[]
  routes: { via: string; name: string; metric: number }[]
  tcp: { tuning: string; policy: string; rss: string; sent: number; resent: number }
  proxy: { on: boolean; server: string; script: string }
  filters: string[]
  gateway: { address: string; times: number[]; lost: number } | null
  mtu: number | null
  second: string
  ipv6: boolean
  dns: string[]
}

/** Checks main makes over the network: which DNS servers answer, whether IPv6 works, how far the clock is off. */
export interface OnlineRaw {
  dns: { server: string; ok: boolean; ms: number }[]
  ipv6: boolean | null
  clockOffMs: number | null
  proxyAlive: boolean | null
}

export function judgeNetwork(o: NetworkRaw, ctx: JudgeContext, online: OnlineRaw | null, wifi: boolean): Out {
  const n = new Judge(ctx, 'network')
  const a = arr(o.adapters).find((x) => x.primary)
  n.looked(16)
  if (a) {
    const bad = a.rxBad + a.txBad
    const drop = a.rxDrop + a.txDrop
    const total = a.rx + a.tx
    if (total > 20_000 && bad / total > 0.0001) n.warn('net:errors', `${a.name} is receiving damaged data`, 'Damaged packets are thrown away and sent again, which you notice as lag spikes. A bad cable or plug is the usual cause, then the port on the router.', { rare: true, evidence: [`${bad.toLocaleString('en-US')} damaged of ${total.toLocaleString('en-US')} packets`], steps: ['Try another network cable, and another port on the router.'] })
    else if (total > 20_000 && drop / total > 0.001) n.warn('net:drops', `This PC throws away packets that arrive at ${a.name}`, 'The packets reach your network card, but Windows does not collect them in time. No ping test can show you this, because the loss happens inside the PC.', { rare: true, evidence: [`${drop.toLocaleString('en-US')} dropped of ${total.toLocaleString('en-US')} packets`], fix: { kind: 'page', label: 'Network changes', page: 'optimize', focus: 'network' } })
    else if (total > 20_000) n.ok('net:errors', 'Your network card moves data without errors', `${total.toLocaleString('en-US')} packets since startup, ${bad + drop} damaged or dropped.`)
    if (!a.full && !wifi) n.warn('net:half', `${a.name} can only send or receive, not both at once`, 'The connection agreed on half duplex, an old mode where every upload interrupts a download. A bad cable or a fixed speed setting on one side causes it.', { urgent: true, rare: true, evidence: [`${a.what}: half duplex at ${a.speed}`] })
    if (o.mtu && a.mtu && o.mtu < a.mtu && a.mtu <= 1500 && o.mtu >= 1280) {
      n.info('net:mtu', `Your connection carries ${o.mtu}-byte packets, but Windows sends ${a.mtu}`, 'Some internet lines (often fibre or DSL with a login) have slightly less room per packet. Full-size packets then have to be split or sent again. Matching the size avoids both; games that send small packets do not notice, but downloads, voice and VPNs can.', { rare: true, evidence: [`Largest packet that got through in one piece: ${o.mtu} bytes`, `${a.name} is set to ${a.mtu} bytes`], ...repair(`Set it to ${o.mtu}`, [{ do: 'mtu', adapter: a.name, value: o.mtu }]) })
    } else if (o.mtu && a.mtu && a.mtu < 1400 && o.mtu > a.mtu) {
      n.warn('net:mtu', `${a.name} is limited to small packets`, 'Its packet size was lowered, by a VPN or a guide, so every download needs more packets than it should.', { rare: true, evidence: [`Set to ${a.mtu} bytes, your line carries ${o.mtu}`], ...repair(`Set it to ${o.mtu}`, [{ do: 'mtu', adapter: a.name, value: o.mtu }]) })
    } else if (o.mtu && a.mtu) n.ok('net:mtu', 'Packets fit your connection', `${a.mtu}-byte packets reach the internet in one piece.`)
  }
  const routes = arr(o.routes).sort((x, y) => x.metric - y.metric)
  if (routes.length > 1 && routes[0].metric === routes[1].metric && routes[0].name !== routes[1].name) n.warn('net:routes', `Windows cannot decide between ${routes[0].name} and ${routes[1].name}`, 'Two connections to the internet have the same priority, so traffic can move from one to the other in the middle of a match.', { rare: true, evidence: routes.map((r) => `${r.name} through ${r.via}, priority ${r.metric}`), steps: ['Disconnect the one you do not use, usually Wi-Fi when a cable is plugged in.'] })
  const first = routes[0]
  if (first && a && first.name !== a.name) n.info('net:vpn', `Your internet traffic goes through ${first.name}`, 'That is a VPN or a virtual network, not your real connection. A VPN adds a detour to every packet unless it was made for games.', { evidence: routes.map((r) => `${r.name} through ${r.via || 'itself'}, priority ${r.metric}`) })

  const t = o.tcp
  if (t) {
    if (t.tuning && !/^normal$|^experimental$/i.test(t.tuning) && !ctx.defs.some((d) => ctx.tweaks[d.id] === 'applied' && d.script?.apply.toLowerCase().includes('autotuninglevel'))) n.warn('net:autotuning', 'Windows is holding your downloads back', `Receive window auto-tuning is set to ${t.tuning.toLowerCase()}. On a fast line with some distance to the server, that can cap a download at a small part of its speed. Old guides recommend this; it has been wrong for more than ten years.`, { rare: true, evidence: [`Auto-tuning level: ${t.tuning}`], ...repair('Set it back to normal', [{ do: 'autotuning' }]) })
    if (/disabled/i.test(t.rss)) n.info('net:rss', 'All network work is done by one processor core', 'Receive side scaling is off. With it on, Windows spreads incoming traffic over several cores, so a download does not hold up the core your game needs.', { rare: true, evidence: ['Receive side scaling: disabled'], ...repair('Turn it on', [{ do: 'rss' }]) })
    const lost = t.sent > 50_000 ? (t.resent / t.sent) * 100 : 0
    if (lost > 2) n.warn('net:resent', `${lost.toFixed(1)}% of what this PC sends has to be sent again`, 'Under 1% is normal. Much more means packets are lost between you and the internet: Wi-Fi, a bad cable, or a line that is full.', { rare: true, evidence: [`${t.resent.toLocaleString('en-US')} of ${t.sent.toLocaleString('en-US')} segments sent again since startup`], fix: { kind: 'page', label: 'Test my connection', page: 'network' } })
    else if (t.sent > 50_000) n.ok('net:resent', 'Almost nothing you send gets lost', `${lost.toFixed(2)}% had to be sent again since startup.`)
  }

  const g = o.gateway
  if (g && arr(g.times).length > 20) {
    const med = median(g.times)
    const p95 = percentile(g.times, 0.95)
    const limit = wifi ? { med: 8, jitter: 15 } : { med: 2, jitter: 3 }
    const evidence = [`Router ${g.address}: usually ${med.toFixed(1)} ms, slowest twentieth ${p95.toFixed(1)} ms, ${g.lost} of ${g.times.length + g.lost} lost`]
    if (g.lost >= 2 || med > limit.med || p95 - med > limit.jitter) n.warn('net:router', 'The delay starts inside your home', `Even your own router answers late or not at all${wifi ? '. On Wi-Fi that is interference or a weak signal, and it comes on top of every ping you see in games' : ', although you are on a cable. A busy or old router, a powerline adapter or a bad cable does this'}.`, { evidence, fix: { kind: 'page', label: 'Test my connection', page: 'network' } })
    else n.ok('net:router', 'Your home network adds almost no delay', `The router answers in ${med.toFixed(1)} ms with no loss.`)
  }
  // Providers often use private addresses inside their own network, so only the ones home routers ship with count.
  if (o.second && g && o.second !== g.address && /^192\.168\.\d+\.\d+$|^10\.(0|1)\.(0|1)\.(1|138)$/.test(o.second)) {
    n.info('net:nat', 'You seem to have two routers in a row', 'The next stop after your router has the kind of address home routers use. When both boxes do the same job, games report a strict NAT type and port forwarding does not work.', { rare: true, evidence: [`First stop ${g.address}, second stop ${o.second}`], steps: ['Set the box from your internet provider to bridge or modem mode, or your own router to access point mode.'] })
  }
  if (o.proxy?.on && o.proxy.server) {
    const local = /(127\.0\.0\.1|localhost)/i.test(o.proxy.server)
    if (online?.proxyAlive === false) n.warn('net:proxy', 'Windows sends traffic to a proxy that is not there', 'A program set itself up as a middleman and is no longer running. Launchers and browsers that follow the setting cannot connect.', { urgent: true, evidence: [`Proxy: ${o.proxy.server}, no answer`], ...repair('Remove the proxy', [{ do: 'reg', wants: [{ path: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings', name: 'ProxyEnable', kind: 'DWord', value: 0 }] }]) })
    else n.info('net:proxy', `Your traffic goes through a proxy${local ? ' on this PC' : ''}`, 'Browsers and launchers send everything through it. That is fine if you set it up; if not, find out what did.', { evidence: [`Proxy: ${o.proxy.server}`], fix: { kind: 'settings', label: 'Open proxy settings', uri: 'ms-settings:network-proxy' } })
  }
  const filters = arr(o.filters)
  if (filters.length) n.info('net:filters', `${plural(filters.length, 'program')} handle${filters.length === 1 ? 's' : ''} every packet before Windows does`, 'Capture tools, some VPNs, antivirus and "gaming network" software sit on the network card. They add a little to every packet, and old ones cause drops.', { rare: true, evidence: filters })

  if (online) {
    n.looked(online.dns.length + 3)
    const dead = online.dns.filter((d) => !d.ok)
    const v6dead = dead.filter((d) => d.server.includes(':'))
    if (dead.length && dead.length < online.dns.length) {
      const firstDead = !online.dns[0].ok
      n.warn('net:dns', firstDead ? 'The first DNS server your PC asks does not answer' : `${plural(dead.length, 'DNS server')} on your list do${dead.length === 1 ? 'es' : ''} not answer`, `${firstDead ? 'Every new name waits a second or more before Windows tries the next server, so launchers and web pages hang before they load.' : 'Windows tries these when the first server is slow, and then waits for nothing.'}${v6dead.length === dead.length ? ' They are IPv6 addresses, and IPv6 is not working on this connection.' : ''}`, { rare: true, evidence: online.dns.map((d) => `${d.server}: ${d.ok ? `${d.ms} ms` : 'no answer'}`), fix: { kind: 'page', label: 'Choose a DNS server', page: 'network' } })
    } else if (online.dns.length && !dead.length) n.ok('net:dns', 'Every DNS server on your list answers', online.dns.map((d) => `${d.server} in ${d.ms} ms`).join(', ') + '.')
    if (o.ipv6 && online.ipv6 === false) n.warn('net:ipv6', 'This PC has an IPv6 address, but IPv6 does not work', 'Programs try IPv6 first, wait, and then fall back. That adds a delay before sites, launchers and some matches connect. Restarting the router often fixes it.', { rare: true, evidence: ['An IPv6 address is set, but no IPv6 server can be reached'], ...(ctx.tweaks['net.ipv6'] === 'off' ? { fix: { kind: 'tweaks' as const, label: 'Turn off IPv6', ids: ['net.ipv6'] } } : {}) })
    if (online.clockOffMs !== null) {
      const off = Math.abs(online.clockOffMs) / 1000
      const w = new Judge(ctx, 'windows')
      if (off > 5) w[off > 60 ? 'warn' : 'info']('clock:off', `The clock is ${off > 120 ? `${Math.round(off / 60)} minutes` : `${Math.round(off)} seconds`} off`, 'Sign-ins, matchmaking and anti-cheats compare your clock with theirs. Too far apart and they refuse you with an error that does not mention time.', { rare: true, evidence: [`${online.clockOffMs > 0 ? 'Behind' : 'Ahead'} by ${off.toFixed(1)} s compared with an internet time server`], ...repair('Set the clock', [{ do: 'time' }]) })
      else w.ok('clock:off', 'The clock is right', `Within ${off < 1 ? 'a second' : `${off.toFixed(1)} seconds`} of the internet's time.`)
      n.items.push(...w.items)
    }
  }
  return merge(n)
}

/* ---------------- Tachyon's own changes ---------------- */

export function judgeOwn(ctx: JudgeContext, sys: SystemInfo): Out {
  const w = new Judge(ctx, 'windows')
  w.looked(ctx.backups.size)
  const title = (id: string): string => ctx.defs.find((d) => d.id === id)?.title ?? id
  const undone = [...ctx.backups].filter((id) => ctx.tweaks[id] === 'off' || ctx.tweaks[id] === 'partial')
  if (undone.length) w.info('own:undone', `${plural(undone.length, 'change')} you made with Tachyon ${undone.length === 1 ? 'is' : 'are'} no longer fully in place`, 'Windows updates, driver installs and other tools put settings back without saying so.', { evidence: undone.map(title), fix: { kind: 'tweaks', label: 'Turn them on again', ids: undone } })
  const risky = [...ctx.backups].filter((id) => ctx.tweaks[id] === 'applied').map((id) => ({ id, a: advise(id, sys) })).filter((x) => x.a.level === 'avoid')
  if (risky.length) w.info('own:avoid', `${plural(risky.length, 'change')} you turned on ${risky.length === 1 ? 'does' : 'do'} not suit this PC`, 'They work, but on your hardware they cost more than they give. Turn them off if you did not choose them on purpose.', { evidence: risky.map((r) => `${title(r.id)}: ${r.a.reason ?? ''}`), fix: { kind: 'untweak', label: 'Turn them off', ids: risky.map((r) => r.id) } })
  if (ctx.backups.size && !undone.length) w.ok('own:undone', 'Everything you changed with Tachyon is still in place', `${ctx.backups.size} changes checked.`)
  return merge(w)
}
