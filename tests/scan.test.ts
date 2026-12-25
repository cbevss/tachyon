// The deep scan's judging: a healthy PC must come out clean, each fault must be recognised, and look-alikes must not.
// The last block runs the real probes on this PC (read-only) to catch scripts that break on real hardware.
import { afterAll, describe, expect, it } from 'vitest'
import type { TweakState } from '../src/shared/types'
import { busyWith, runScan, tidy } from '../src/main/scan'
import { stepScript, undoScript } from '../src/main/scan/fixes'
import { UNDOABLE, type Finding, type JudgeContext } from '../src/main/scan/judge'
import { intelMicrocode, judgeHardware, ratedSpeed, type HardwareRaw } from '../src/main/scan/judge-hardware'
import { judgeCores, judgeDrive, judgeMemory, judgeTrace } from '../src/main/scan/judge-measure'
import * as W from '../src/main/scan/judge-windows'
import { proxyAddress } from '../src/main/scan/online'
import { REG_RULES } from '../src/main/scan/rules'
import { TWEAKS } from '../src/main/tweaks/catalog'
import { BOOST_MAP } from '../src/main/boosts'
import { ps } from '../src/main/ps'
import { getSystemInfo } from '../src/main/system'

const tweaks = (over: Record<string, TweakState> = {}): Record<string, TweakState> => ({ ...Object.fromEntries(TWEAKS.map((t) => [t.id, 'off' as const])), ...over })
const ctx = (over: Partial<JudgeContext> = {}): JudgeContext => ({
  laptop: false, cpu: 'AMD Ryzen 7 9800X3D', tweaks: tweaks(), backups: new Set(), defs: TWEAKS, now: new Date('2026-12-24T12:00:00Z'),
  games: [{ name: 'Siege', dir: 'D:\\Games\\Siege', exe: 'D:\\Games\\Siege\\RainbowSix.exe' }], ...over
})
const bad = (r: { items: Finding[] }): string[] => r.items.filter((i) => i.status !== 'ok').map((i) => i.id)
const get = (r: { items: Finding[] }, id: string): Finding => {
  const f = r.items.find((i) => i.id === id)
  if (!f) throw new Error(`No finding ${id}; found ${bad(r).join(', ')}`)
  return f
}

const dev = (o: Partial<Record<'id' | 'name' | 'cls' | 'service' | 'problem' | 'parent' | 'provider' | 'cw' | 'mw' | 'int' | 'irq' | 'bus', string | number>>): string =>
  [o.id ?? 'PCI\\X', o.name ?? 'Thing', o.cls ?? 'System', o.service ?? '', o.problem ?? 0, o.parent ?? '', '2026-01-01', '1.0', o.provider ?? 'Maker', 4, o.cw ?? 0, 4, o.mw ?? 0, o.int ?? 0, o.irq ?? '', o.bus ?? ''].join('\t')

const NV = { id: 'PCI\\VEN_10DE&DEV_2782\\1', name: 'NVIDIA GeForce RTX 4070', cls: 'Display', service: 'nvlddmkm', parent: 'PCI\\VEN_1022&DEV_14DB\\2', cw: 16, mw: 16, int: 6, irq: '-5' }
const CPU_USB = { id: 'PCI\\VEN_1022&DEV_15B6\\5', name: 'AMD USB 3.1', cls: 'USB', service: 'USBXHCI', int: 6, irq: '-9' }
const CHIP_USB = { id: 'PCI\\VEN_1022&DEV_43F7\\6', name: 'AMD USB 3.10', cls: 'USB', service: 'USBXHCI', int: 6, irq: '-8' }
const MOUSE = (controller: string): string[] => [
  dev({ id: 'USB\\VID_046D&PID_C54F\\A', name: 'USB Composite Device', cls: 'USB', service: 'usbccgp', parent: controller, bus: 'USB Receiver' }),
  dev({ id: 'USB\\VID_046D&PID_C54F&MI_00\\B', name: 'USB Input Device', cls: 'HIDClass', parent: 'USB\\VID_046D&PID_C54F\\A' }),
  dev({ id: 'HID\\VID_046D&PID_C54F&MI_00\\C', name: 'HID-compliant mouse', cls: 'Mouse', parent: 'USB\\VID_046D&PID_C54F&MI_00\\B' })
]
const hardware = (over: Partial<HardwareRaw> = {}, extra: string[] = []): HardwareRaw => ({
  devices: [dev(NV), dev(CPU_USB), dev(CHIP_USB), ...MOUSE(CPU_USB.id), ...extra],
  usb: ['1\t1\t046D\tC54F\t2\t0\t0\t0\t125\t3'],
  screens: ['\\\\.\\DISPLAY1\tXG27\tNVIDIA GeForce RTX 4070\t1\t2560\t1440\t2560\t1440\t240\t10\t0\t10\t0\t1'],
  bios: { date: '2026-06-01', version: 'F41' }, board: 'B650', tpm: null, secureBoot: true,
  memory: ['A', 'B'].map((c) => ({ slot: `DIMM ${c === 'A' ? 1 : 3}`, bank: `P0 CHANNEL ${c}`, maker: 'G.Skill', part: 'F5-6000J3038F16G', speed: 6000, gb: 16, type: 34 })),
  memorySlots: 4, cpu: { name: 'AMD Ryzen 7 9800X3D 8-Core Processor', cores: 8, threads: 16, seen: 16, microcode: '' }, visibleGb: 31.2, laptop: false, clockHz: 10_000_000, clockNs: 20, ...over
})

const events = (over: Partial<W.EventsRaw> = {}): W.EventsRaw => ({
  days: 30, read: 4000, power41: [], whea: [], disk: [], tdr: [], net: [], services: [], keys: {}, fastStart: 0, cpuLimit: 0, lowMemory: [], updates: [], reports: [], crashes: [], boot: [], defrag: '2026-12-22T10:00:00Z', ...over
})
const crash = (exe: string, o: Partial<W.EventsRaw['crashes'][number]> = {}): W.EventsRaw['crashes'][number] => ({ hang: false, exe, module: exe, code: 'c0000005', count: 1, last: '2026-12-20T10:00:00Z', ...o })
const windows = (over: Partial<W.WindowsRaw> = {}): W.WindowsRaw => ({
  services: { Audiosrv: 2, Dhcp: 2, BEService: -1 }, dead: [], tasks: [], debuggers: [], heap: [], filters: [], vulkan: [], compat: [], env: {}, bcd: { hypervisorlaunchtype: 'Auto', nx: 'OptIn' }, hosts: [], hostsLines: 0,
  path: { raw: '%SystemRoot%\\system32;C:\\Tools', missing: [], system32: true }, ...over
})
const system = (over: Partial<W.SystemRaw> = {}): W.SystemRaw => ({
  build: 26300, edition: 'Professional', health: 'Healthy', wmi: 'ok', antivirus: [{ name: 'Windows Defender', state: 1 }], drivers: [], runtimes: { 'System32\\msvcp140.dll': '14.44.35211.0', 'SysWOW64\\msvcp140.dll': '14.44.35211.0' }, counters: true, firewallRules: 400, admin: true, ...over
})
const power: W.PowerRaw = { scheme: 'x', values: { max: 100, max1: 100, freq: 0, freq1: 0, boost: 2, cooling: 1 }, overlay: '', thermal: [{ zone: '\\_TZ.THRM', limit: 100, reasons: 0 }] }
const storage = (over: Partial<W.StorageRaw> = {}): W.StorageRaw => ({
  admin: true, disks: [{ id: '0', name: 'Fast SSD', media: 'SSD', bus: 'NVMe', health: 'Healthy', gb: 2000, wear: 3, temp: 41, badReads: 0, badWrites: 0, hours: 900 }],
  volumes: [{ letter: 'C', disk: '0', fs: 'NTFS', health: 'Healthy', aligned: true, freeGb: 800, sizeGb: 1900, dirty: false, system: true, damaged: false }], games: [], pagefile: { auto: true, files: [{ file: 'C:\\pagefile.sys', mb: 8192, peak: 900 }], limitGb: 39, freeGb: 22, ramGb: 32 }, fsFilters: [], encrypted: [], testFile: '', ...over
})
const network = (over: Partial<W.NetworkRaw> = {}): W.NetworkRaw => ({
  adapters: [{ name: 'Ethernet', what: 'Realtek 2.5GbE', id: 'PCI\\Z', primary: true, physical: true, speed: '2.5 Gbps', full: true, mtu: 1500, date: '', provider: 'Realtek', rx: 900_000, rxBad: 0, rxDrop: 2, tx: 500_000, txBad: 0, txDrop: 0 }],
  routes: [{ via: '192.168.1.1', name: 'Ethernet', metric: 25 }], tcp: { tuning: 'Normal', policy: '', rss: 'Enabled', sent: 400_000, resent: 900 }, proxy: { on: false, server: '', script: '' }, filters: [],
  gateway: { address: '192.168.1.1', times: Array.from({ length: 60 }, () => 0.4), lost: 0 }, mtu: 1500, second: '', ipv6: true, dns: ['192.168.1.1'], ...over
})
const online: W.OnlineRaw = { dns: [{ server: '192.168.1.1', ok: true, ms: 5 }], ipv6: true, clockOffMs: 40, proxyAlive: null }
const registry = (values: Record<string, string> = {}, over: Partial<W.RegistryRaw> = {}): W.RegistryRaw => ({ values, gone: [], extra: { appinit: [], appcert: [], shell: 'explorer.exe', userinit: 'C:\\Windows\\system32\\userinit.exe,', winhttp: '' }, ...over })

describe('a healthy PC', () => {
  it('has nothing to report anywhere', () => {
    const c = ctx()
    const all = [
      judgeHardware(hardware(), c), W.judgeEvents(events(), c), W.judgeRegistry(registry(), c), W.judgeWindows(windows(), c, false, 16), W.judgeSystem(system(), c), W.judgePower(power, c),
      W.judgeStorage(storage(), c, '2026-12-22T10:00:00Z'), W.judgeProcesses({ cpus: 16, count: 200, list: [] }, c), W.judgePool({ total: 9e8, tags: ['EtwB\t90000000\t900'], owner: [] }, c), W.judgeNetwork(network(), c, online, false),
      judgeCores(Array.from({ length: 16 }, (_, i) => `${i}\t1000\t0\t4\t200\t600`), c, null), judgeMemory('0\t49.4\t54.3\t88', c, hardware().memory, null), judgeDrive('9000\t92\t129\t307', c, true, null),
      judgeTrace({ lines: ['sum\t10.0\t90000\t0', 'mod\t\\SystemRoot\\System32\\drivers\\dxgkrnl.sys\t9000\t80.0\t90000\t0\t0\t0\t0\t0', 'cpu\t0\t50000\t10000', 'cpu\t1\t40000\t9000'], info: {} }, c)
    ]
    for (const r of all) expect(bad(r)).toEqual([])
    expect(all.reduce((a, r) => a + r.checks, 0)).toBeGreaterThan(100)
  })

  it('copes with parts Windows returned as nothing', () => {
    const c = ctx()
    const none = null as never
    expect(() => {
      judgeHardware(hardware({ devices: none, usb: none, screens: none, memory: none }), c)
      W.judgeEvents({ ...events(), power41: none, whea: none, crashes: none, reports: none, keys: none }, c)
      W.judgeWindows(windows({ dead: none, tasks: none, vulkan: none, env: none, bcd: null, path: null, hosts: none }), c, false, 0)
      W.judgeStorage(storage({ disks: none, volumes: none, games: none, fsFilters: none, encrypted: none }), c, null)
      W.judgeNetwork(network({ adapters: none, routes: none, gateway: null, mtu: null, dns: none, filters: none }), c, null, false)
    }).not.toThrow()
  })
})

describe('hardware', () => {
  const c = ctx()
  it('names a broken device, and leaves switched-off ones alone', () => {
    const r = judgeHardware(hardware({}, [dev({ id: 'PCI\\BAD', name: 'Sound', problem: 43 }), dev({ id: 'PCI\\OFF', name: 'Unused', problem: 22 })]), c)
    expect(bad(r)).toEqual(['device:PCI\\BAD'])
  })
  it('spots a graphics card on half its lanes, but not an AMD card behind its own switch', () => {
    const r = judgeHardware(hardware({ devices: [dev({ ...NV, cw: 4 })] }), c)
    expect(get(r, `gpu:link:${NV.id}`).title).toContain('4 lanes out of 16')
    const amd = dev({ ...NV, id: 'PCI\\VEN_1002&DEV_7590\\1', name: 'AMD Radeon RX 9060 XT', parent: 'PCI\\VEN_1002&DEV_1479\\2', cw: 4, mw: 16 })
    expect(bad(judgeHardware(hardware({ devices: [amd], screens: [] }), c))).toEqual([])
  })
  it('does not call fewer lanes a full connection on a laptop', () => {
    const r = judgeHardware(hardware({ laptop: true, devices: [dev({ ...NV, cw: 8 })] }), c)
    expect(get(r, `gpu:link:${NV.id}`)).toMatchObject({ status: 'ok', title: `${NV.name} is connected with 8 lanes` })
  })
  it('spots a device on a shared interrupt line', () => {
    const r = judgeHardware(hardware({ devices: [dev({ ...NV, irq: '16' }), dev({ id: 'PCI\\SND', name: 'Audio', irq: '16' })] }), c)
    expect(get(r, `irq:${NV.id}`)).toMatchObject({ rare: true, fix: { kind: 'tweaks', ids: ['graphics.msi'] } })
  })
  it('spots a fast mouse in a crowded chipset port, and is happy once it moves', () => {
    const crowd = [1, 2, 3, 4].map((n) => dev({ id: `USB\\VID_000${n}&PID_0001\\X`, name: `Gadget ${n}`, cls: 'USB', parent: CHIP_USB.id }))
    const at = (id: string): string[] => bad(judgeHardware(hardware({ devices: [dev(NV), dev(CPU_USB), dev(CHIP_USB), ...MOUSE(id), ...crowd] }), c))
    expect(at(CHIP_USB.id)).toEqual(['usb:shared:USB\\VID_046D&PID_C54F\\A'])
    expect(at(CPU_USB.id)).toEqual([])
  })
  it('does not call a gaming keyboard with a mouse interface a slow mouse', () => {
    const kb = [
      dev({ id: 'USB\\VID_1532&PID_0001\\K', name: 'Board', cls: 'USB', parent: CPU_USB.id }), dev({ id: 'HID\\VID_1532&PID_0001&MI_00\\1', cls: 'Keyboard', parent: 'USB\\VID_1532&PID_0001\\K' }), dev({ id: 'HID\\VID_1532&PID_0001&MI_02\\2', cls: 'Mouse', parent: 'USB\\VID_1532&PID_0001\\K' })
    ]
    expect(bad(judgeHardware(hardware({ usb: ['1\t1\t1532\t0001\t1\t0\t0\t0\t1000\t2'] }, kb), c))).toEqual([])
  })
  it('spots a screen in the motherboard port and a signal with reduced colour', () => {
    const s = (gpu: string, colour: number): string => `\\\\.\\DISPLAY1\tXG27\t${gpu}\t1\t2560\t1440\t2560\t1440\t240\t5\t${colour}\t8\t0\t1`
    expect(bad(judgeHardware(hardware({ screens: [s('AMD Radeon(TM) Graphics', 0)] }), c))).toEqual(['screen:igpu:\\\\.\\DISPLAY1'])
    expect(bad(judgeHardware(hardware({ screens: [s('NVIDIA GeForce RTX 4070', 3)] }), c))).toEqual(['screen:chroma:\\\\.\\DISPLAY1'])
  })
  it('reads the speed a memory kit was sold at', () => {
    expect(['F5-6000J3038F16G', 'CMK32GX5M2B5600C36', 'KF560C30-16', 'BL2K8G32C16U4B', 'CP2K16G56C46U5', 'M378A1K43CB2-CTD', ''].map(ratedSpeed)).toEqual([6000, 5600, 6000, 3200, 5600, 0, 0])
    const slow = hardware().memory.map((m) => ({ ...m, speed: 4800 }))
    expect(bad(judgeHardware(hardware({ memory: slow }), c))).toEqual(['memory:rated'])
  })
  it('spots both sticks on one channel and a capped processor', () => {
    const one = hardware().memory.map((m) => ({ ...m, bank: 'P0 CHANNEL A' }))
    expect(bad(judgeHardware(hardware({ memory: one }), c))).toEqual(['memory:channel'])
    expect(get(judgeHardware(hardware({ cpu: { ...hardware().cpu, seen: 8 } }), c), 'cpu:missing').repair).toEqual([{ do: 'bcd', name: 'numproc' }])
  })
  it('warns about Intel chips without the voltage fix, desktop ones only', () => {
    const cpu = (name: string, microcode: string): string[] => bad(judgeHardware(hardware({ cpu: { name, cores: 24, threads: 32, seen: 32, microcode } }), c))
    expect(intelMicrocode('0000000029010000')).toBe(0x129)
    expect(cpu('Intel(R) Core(TM) i9-14900K', '0000000029010000')).toEqual(['cpu:microcode'])
    expect(cpu('Intel(R) Core(TM) i9-14900K', '000000002F010000')).toEqual([])
    expect(cpu('Intel(R) Core(TM) i9-14900HX', '0000000029010000')).toEqual([])
  })
})

describe('logs', () => {
  const c = ctx()
  it('tells a failed Fast Startup, a crash and a dead stop apart', () => {
    const at = '2026-12-20T10:00:00Z'
    const r = W.judgeEvents(events({ power41: [{ at, code: '0', sleep: '0', boot: '3221225595', button: '0', long: 'false' }, { at, code: '313', sleep: '0', boot: '0', button: '0', long: 'false' }, { at, code: '0', sleep: '0', boot: '0', button: '0', long: 'false' }] }), c)
    expect(bad(r).sort()).toEqual(['stop:blue', 'stop:dead', 'stop:faststart'])
    expect(get(r, 'stop:faststart').evidence?.[0]).toContain('0xC000007B')
    expect(get(r, 'stop:blue').evidence?.[0]).toContain('0x139')
  })
  it('sees many programs failing alike as one deeper problem, unless each names its own cause', () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => `${n}.exe`)
    expect(get(W.judgeEvents(events({ crashes: names.map((n) => crash(n)) }), c), 'crash:spread').status).toBe('info')
    const w = [{ id: 19, count: 3, last: '2026-12-20T10:00:00Z', device: '', source: '', apic: '4' }]
    expect(get(W.judgeEvents(events({ crashes: names.map((n) => crash(n)), whea: w }), c), 'crash:spread').status).toBe('warn')
    expect(bad(W.judgeEvents(events({ crashes: names.map((n, i) => crash(n, { module: ['x.dll_unloaded', 'amdxc64.dll', 'RTSSHooks64.dll'][i % 3] })) }), c))).not.toContain('crash:spread')
  })
  it('blames the overlay that crashed a game, not the game', () => {
    expect(bad(W.judgeEvents(events({ crashes: [crash('RainbowSix.exe', { module: 'RTSSHooks64.dll' })] }), c))).toEqual(['crash:overlay:rainbowsix.exe|rivatuner'])
    expect(bad(W.judgeEvents(events({ crashes: [crash('RainbowSix.exe')] }), c))).toEqual([])
  })
  it('notices a network card that failed and is no longer there', () => {
    const net = [{ provider: 'Netwtw14', id: 5002, count: 18, last: '2026-12-23T10:00:00Z', text: 'Intel(R) Wi-Fi 6E AX210 160MHz : Has determined that the network adapter is not functioning properly.' }]
    expect(get(W.judgeEvents(events({ net }), c, ['Realtek 2.5GbE']), 'net:driver:Intel(R) Wi-Fi 6E AX210 160MHz').title).toContain('disappeared')
    expect(get(W.judgeEvents(events({ net }), c, ['Intel(R) Wi-Fi 6E AX210 160MHz']), 'net:driver:Intel(R) Wi-Fi 6E AX210 160MHz').title).toContain('keeps failing')
  })
  it('treats old graphics stalls as history', () => {
    const at = (last: string): W.EventsRaw['reports'] => ['193', '1b8', '1a8'].map((code) => ({ kind: 'LiveKernelEvent', code, last }))
    expect(get(W.judgeEvents(events({ reports: at('2026-12-07T10:00:00Z') }), c), 'gpu:hangs').status).toBe('info')
    expect(get(W.judgeEvents(events({ reports: at('2026-12-22T10:00:00Z') }), c), 'gpu:hangs').status).toBe('warn')
  })
})

describe('settings', () => {
  it('flags each bad value and says how to fix it', () => {
    const v = { [`${REG_RULES.find((r) => r.name === 'MouseDataQueueSize')!.path}|MouseDataQueueSize`]: '16', [`${REG_RULES.find((r) => r.name === 'TdrLevel')!.path}|TdrLevel`]: '0' }
    const r = W.judgeRegistry(registry(v), ctx())
    expect(bad(r)).toHaveLength(2)
    for (const i of r.items) expect(i.fix).toMatchObject({ kind: 'repair', undoable: true, restart: true })
  })
  it('never blames a value a Tachyon change set', () => {
    const own = TWEAKS.flatMap((t) => (t.reg ?? []).map((op) => ({ t, op }))).find(({ op }) => REG_RULES.some((r) => r.path.toLowerCase() === op.path.toLowerCase() && r.name === op.name && r.bad(String(op.value))))
    for (const { t, op } of own ? [own] : []) expect(bad(W.judgeRegistry(registry({ [`${op.path}|${op.name}`]: String(op.value) }), ctx({ tweaks: tweaks({ [t.id]: 'applied' }) })))).toEqual([])
    // With every change on, no rule may complain about what Tachyon itself writes.
    const on = ctx({ tweaks: Object.fromEntries(TWEAKS.map((t) => [t.id, 'applied' as const])) })
    const written = Object.fromEntries(TWEAKS.flatMap((t) => (t.reg ?? []).map((op) => [`${op.path}|${op.name}`, String(op.value)])))
    expect(bad(W.judgeRegistry(registry(written), on))).toEqual([])
  })
  it('does not call the zeros Windows ships with old tweaks', () => {
    const mm = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management'
    const gone = (value: string): W.RegistryRaw['gone'] => [{ path: mm, name: 'SystemPages', kind: 'DWord', value }]
    expect(bad(W.judgeRegistry(registry({}, { gone: gone('0') }), ctx()))).toEqual([])
    expect(bad(W.judgeRegistry(registry({}, { gone: gone('4294967295') }), ctx()))).toEqual(['reg:dead'])
  })
  it('spots hijacked sign-in entries', () => {
    const extra = { ...registry().extra, userinit: 'C:\\Windows\\system32\\userinit.exe,C:\\x\\evil.exe', shell: 'explorer.exe' }
    expect(bad(W.judgeRegistry(registry({}, { extra }), ctx()))).toEqual(['userinit'])
  })
})

describe('Windows', () => {
  it('spots a service another tool switched off, but not one of Tachyon\'s own', () => {
    expect(get(W.judgeWindows(windows({ services: { Audiosrv: 4 } }), ctx(), false, 16), 'service:Audiosrv').repair).toEqual([{ do: 'service', name: 'Audiosrv', start: 2 }])
    const own = TWEAKS.find((t) => t.services?.length)!
    const c = ctx({ tweaks: tweaks({ [own.id]: 'applied' }) })
    expect(bad(W.judgeWindows(windows({ services: { [own.services![0].name]: 4 } }), c, false, 16))).toEqual([])
  })
  it('leaves a working Task Manager replacement alone, and reports a dead redirect', () => {
    const d = (exe: string, exists: boolean): W.WindowsRaw['debuggers'][number] => ({ exe, debugger: 'C:\\x.exe', path: `HKLM\\IFEO\\${exe}`, exists })
    expect(bad(W.judgeWindows(windows({ debuggers: [d('taskmgr.exe', true)] }), ctx(), false, 16))).toEqual([])
    expect(bad(W.judgeWindows(windows({ debuggers: [d('taskmgr.exe', false)] }), ctx(), false, 16))).toEqual(['ifeo:taskmgr.exe'])
  })
  it('spots start-up leftovers in any language', () => {
    expect(bad(W.judgeWindows(windows({ bcd: { useplatformclock: 'Ja', numproc: '8', testsigning: 'No' } }), ctx(), false, 16)).sort()).toEqual(['bcd:numproc', 'bcd:useplatformclock'])
  })
  it('spots blocked game servers in the hosts file and ignores ad lists', () => {
    const hosts = ['0.0.0.0 ads.example.com', '0.0.0.0 login.live.com # telemetry', '192.168.1.5 steampowered.com']
    expect(get(W.judgeWindows(windows({ hosts, hostsLines: 3 }), ctx(), false, 16), 'hosts:games').repair).toEqual([{ do: 'hosts', lines: ['0.0.0.0 login.live.com # telemetry'] }])
  })
  it('leaves the scheduled tasks of Windows itself alone', () => {
    const own = { path: '\\Microsoft\\Windows\\PI\\', name: 'SecureBootEncodeUEFI', file: 'C:\\WINDOWS\\system32\\SecureBootEncodeUEFI.exe' }
    const left = { path: '\\', name: 'Old updater', file: 'C:\\Gone\\update.exe' }
    expect(bad(W.judgeWindows(windows({ tasks: [own] }), ctx(), false, 16))).toEqual([])
    expect(get(W.judgeWindows(windows({ tasks: [own, left] }), ctx(), false, 16), 'dead:tasks').repair).toEqual([{ do: 'task', path: '\\', name: 'Old updater' }])
  })
  it('cleans Path without touching the entries that work', () => {
    const r = W.judgeWindows(windows({ path: { raw: '%SystemRoot%\\system32;C:\\Gone;C:\\Tools', missing: ['C:\\Gone'], system32: true } }), ctx(), false, 16)
    expect(get(r, 'path:missing').repair).toMatchObject([{ do: 'path', remove: ['C:\\Gone'], add: [] }])
  })
  it('reads antivirus states', () => {
    const av = (...s: number[]): string[] => bad(W.judgeSystem(system({ antivirus: s.map((state, i) => ({ name: `AV${i}`, state })) }), ctx()))
    expect([av(1), av(1, 0), av(1, 1), av(2, 0), av(0)]).toEqual([[], [], ['av:two'], ['av:none'], ['av:none']])
  })
  it('asks before it switches off a vulnerable driver', () => {
    const f = get(W.judgeSystem(system({ drivers: [{ service: 'MSIO', name: 'MsIo64', file: 'C:\\MsIo64.sys', company: 'MICSYS' }] }), ctx()), 'driver:MsIo64')
    expect(f.fix).toMatchObject({ kind: 'repair', undoable: true, confirm: { title: 'Switch off MsIo64?' } })
  })
  it('finds hidden processor limits', () => {
    const p = (v: Record<string, number>): string[] => bad(W.judgePower({ ...power, values: { ...power.values, ...v } }, ctx()))
    expect([p({ max: 99 }), p({ freq: 3500 }), p({ boost: 0 }), p({ cooling: 0 })]).toEqual([['power:max'], ['power:mhz'], ['power:boost'], ['power:cooling']])
  })
})

describe('drives and network', () => {
  it('reports failing, worn and hot drives', () => {
    const d = (o: Partial<W.StorageRaw['disks'][number]>): string[] => bad(W.judgeStorage(storage({ disks: [{ ...storage().disks[0], ...o }] }), ctx(), '2026-12-22T10:00:00Z'))
    expect([d({ health: 'Warning' }), d({ wear: 91 }), d({ temp: 78 }), d({ badReads: 3 })]).toEqual([['disk:health:0'], ['disk:wear:0'], ['disk:hot:0'], ['disk:errors:0']])
  })
  it('repairs a damaged drive itself, but leaves the one Windows runs from to a restart', () => {
    const v = (o: Partial<W.StorageRaw['volumes'][number]>) => W.judgeStorage(storage({ volumes: [{ ...storage().volumes[0], ...o }] }), ctx(), '2026-12-22T10:00:00Z')
    for (const o of [{ damaged: true }, { dirty: true }]) {
      expect(bad(v(o))).toEqual(['disk:dirty:C'])
      const c = get(v(o), 'disk:dirty:C')
      expect([c.fix?.kind, c.repair]).toEqual(['restart', undefined])
      const e = get(v({ ...o, letter: 'E', system: false }), 'disk:dirty:E')
      expect(e.repair).toEqual([{ do: 'scandisk', letter: 'E' }])
      expect(e.fix).toMatchObject({ kind: 'repair', undoable: false, confirm: { confirm: 'Repair it' } })
    }
  })
  it('sees through the usual network look-alikes', () => {
    const n = (o: Partial<W.NetworkRaw>, on = online): string[] => bad(W.judgeNetwork(network(o), ctx(), on, false))
    expect(n({ mtu: 1492 })).toEqual(['net:mtu'])
    // An address inside the provider's own network is not a second router; a home router's address is.
    expect(n({ second: '172.16.0.1' })).toEqual([])
    expect(n({ second: '192.168.0.1' })).toEqual(['net:nat'])
    expect(n({ tcp: { ...network().tcp, tuning: 'Disabled' } })).toEqual(['net:autotuning'])
    expect(n({ proxy: { on: true, server: '127.0.0.1:8080', script: '' } }, { ...online, proxyAlive: false })).toEqual(['net:proxy'])
    expect(n({}, { ...online, dns: [{ server: 'fd00::1', ok: false, ms: 0 }, { server: '1.1.1.1', ok: true, ms: 9 }] })).toEqual(['net:dns'])
    expect(n({}, { ...online, clockOffMs: -95_000 })).toEqual(['clock:off'])
  })
  it('understands proxy settings', () => {
    expect([proxyAddress('127.0.0.1:8080'), proxyAddress('http=localhost:3128;https=x:1'), proxyAddress('nonsense')]).toEqual([{ host: '127.0.0.1', port: 8080 }, { host: 'localhost', port: 3128 }, null])
  })
})

describe('timed tests', () => {
  const c = ctx()
  it('names the driver behind a long delay', () => {
    const t = { lines: ['sum\t10.0\t90000\t0', 'mod\t\\SystemRoot\\System32\\drivers\\ndis.sys\t9000\t1800.0\t90000\t0\t0\t0\t4\t2'], info: {} }
    const r = judgeTrace(t, c)
    expect(get(r, 'latency:driver')).toMatchObject({ status: 'warn', title: 'ndis.sys held up a processor core for 1.8 ms' })
    expect(r.measures[0]).toMatchObject({ id: 'dpc', value: '1.8 ms', status: 'warn' })
    // The page promises that slow numbers are not held against a PC that something else kept busy.
    const busy = judgeTrace(t, c, 'blender')
    expect(get(busy, 'latency:driver').status).toBe('info')
    expect(busy.measures[0].status).toBe('info')
  })
  it('says how often drivers really step in', () => {
    const cpus = Array.from({ length: 8 }, (_, i) => `cpu\t${i}\t${i ? 5000 : 400000}\t0`)
    const r = judgeTrace({ lines: ['sum\t10.0\t17000\t0', 'mod\t\\SystemRoot\\System32\\drivers\\dxgkrnl.sys\t9000\t80.0\t90000\t8000\t0\t0\t0\t0', ...cpus], info: {} }, c)
    expect(get(r, 'latency:onecore').detail).toContain('about 1,700 times a second')
  })
  it('treats wrong answers as urgent even on a busy PC, and slow ones only on a quiet one', () => {
    const lines = Array.from({ length: 16 }, (_, i) => `${i}\t1000\t${i === 5 ? 2 : 0}\t4\t${i === 3 ? 9000 : 200}\t600`)
    expect(bad(judgeCores(lines, c, 'blender'))).toEqual(['cpu:wrong'])
    expect(bad(judgeCores(lines, c, null))).toEqual(['cpu:wrong', 'cpu:stall'])
    expect(get(judgeMemory('3\t40\t54\t88', c, [], 'blender'), 'memory:bad').urgent).toBe(true)
    expect(bad(judgeMemory('0\t40\t20\t88', c, hardware().memory, 'blender'))).toEqual([])
    expect(bad(judgeMemory('0\t40\t20\t88', c, hardware().memory, null))).toEqual(['memory:slow'])
  })
  it('knows when the PC is too busy to judge', () => {
    const p = (name: string, core: number, gpu: number): W.ProcessesRaw['list'][number] => ({ name, pid: 1, core, gpu, handles: 1, gdi: 0, user: 0, gb: 1 })
    expect(busyWith({ cpus: 16, count: 1, list: [p('blender', 125, 81)] })).toBe('blender')
    expect(busyWith({ cpus: 16, count: 1, list: [p('steam', 16, 0)] })).toBeNull()
  })
})

describe('the report', () => {
  it('puts urgent things first and says nothing twice', () => {
    const f = (id: string, status: Finding['status'], urgent = false): Finding => ({ id, title: id, detail: '', status, urgent })
    const r = tidy([f('a', 'ok'), f('b', 'info'), f('c', 'warn'), f('d', 'warn', true), f('c', 'warn'), f('memory:rated', 'warn'), f('memory:xmp', 'ok')])
    expect(r.map((i) => i.id)).toEqual(['d', 'c', 'memory:rated', 'b', 'a'])
  })
  it('can undo everything it says it can undo, and only links to tasks that exist', () => {
    for (const s of UNDOABLE) expect(undoScript({ do: s, name: 'x', path: 'x', lines: [], wants: [], adapter: 'x', sub: 'x', setting: 'x' } as never), s).toBeTruthy()
    expect(stepScript({ do: 'bcd', name: 'numproc' })).toContain('Test-BitLockerOn')
    for (const id of ['sys.repair', 'sys.wureset', 'sys.trim']) expect(BOOST_MAP.has(id), id).toBe(true)
    const ids = new Set(TWEAKS.map((t) => t.id))
    for (const id of ['power.faststartup', 'graphics.msi', 'devices.msi', 'net.ipv6', 'power.storport', 'memory.pagefile', 'power.parking', 'power.plan', ...REG_RULES.flatMap((r) => (r.fix && 'tweaks' in r.fix ? r.fix.tweaks : []))]) expect(ids.has(id), id).toBe(true)
  })
})

describe.runIf(process.platform === 'win32')('on this PC', () => {
  afterAll(() => ps.dispose())
  it('reads every part without an error', async () => {
    const sys = await getSystemInfo()
    const r = await runScan({ ctx: ctx({ games: [] }), sys, basics: async () => [], game: 'a test', progress: () => undefined })
    const why = r.skipped.filter((s) => !/administrator|a test is running/i.test(s.why))
    expect(why).toEqual([])
    expect(r.checks).toBeGreaterThan(200)
    for (const i of r.items) expect(`${i.title} ${i.detail} ${(i.evidence ?? []).join(' ')}`, i.id).not.toMatch(/undefined|NaN|\[object|null/)
  }, 180_000)
})
