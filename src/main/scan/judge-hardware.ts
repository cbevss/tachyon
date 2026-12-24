// Judges what the hardware probe read: devices, USB, screens, memory sticks, firmware and the clock.
import { arr, Judge, list, plural, repair, type Finding, type JudgeContext } from './judge'

export interface HardwareRaw {
  devices: string[]
  usb: string[]
  screens: string[]
  bios: { date: string; version: string }
  board: string
  tpm: { maker: string; version: string; on: boolean } | null
  secureBoot: boolean | null
  memory: { slot: string; bank: string; maker: string; part: string; speed: number; gb: number; type: number }[]
  memorySlots: number
  cpu: { name: string; cores: number; threads: number; seen: number; microcode: string }
  visibleGb: number
  laptop: boolean
  clockHz: number
  clockNs: number
}

export interface Device {
  id: string
  name: string
  cls: string
  service: string
  problem: number
  parent: string
  driverDate: string
  driverVersion: string
  provider: string
  curSpeed: number
  curWidth: number
  maxSpeed: number
  maxWidth: number
  /** 1 line-based, 2 message-signaled, 4 the extended kind; added together. */
  interrupts: number
  irqs: number[]
  bus: string
}

export function parseDevices(lines: string[]): Device[] {
  return arr(lines).map((l) => {
    const f = l.split('\t')
    const n = (i: number): number => Number(f[i]) || 0
    return {
      id: f[0], name: f[1], cls: f[2], service: f[3], problem: n(4), parent: f[5] ?? '', driverDate: f[6] ?? '', driverVersion: f[7] ?? '', provider: f[8] ?? '',
      curSpeed: n(9), curWidth: n(10), maxSpeed: n(11), maxWidth: n(12), interrupts: n(13), irqs: (f[14] ?? '').split(',').filter(Boolean).map(Number), bus: f[15] ?? ''
    }
  })
}

const PROBLEMS: Record<number, string> = {
  1: 'its driver is not set up correctly', 3: 'its driver may be damaged', 10: 'it cannot start', 12: 'it cannot get the resources it needs', 14: 'it needs a restart', 18: 'its driver needs to be installed again',
  19: 'its settings in the registry are damaged', 28: 'it has no driver', 31: 'Windows cannot load its driver', 32: 'its driver is switched off', 37: 'its driver failed to start', 38: 'an older copy of its driver is still loaded',
  39: 'its driver is missing or damaged', 40: 'its settings in the registry are damaged', 41: 'the driver loaded but the device was not found', 43: 'it reported a fault and Windows stopped it', 48: 'its driver is blocked because it is known to cause trouble', 52: 'its driver is not signed'
}

export const isIntegrated = (name: string): boolean => /Radeon\(TM\)( RX)?( Vega)?( \d+M?)? Graphics|Radeon Graphics|Vega \d+ Graphics|UHD Graphics|HD Graphics|Iris/i.test(name) && !/\bRX \d{4}/i.test(name)

/** The speed a memory kit is sold at, read from its part number. 0 when the maker does not put it there. */
export function ratedSpeed(part: string): number {
  const p = part.toUpperCase().replace(/\s+/g, '')
  const four = /^F[45]-(\d{4})/.exec(p) ?? /^CM[A-Z]{1,2}\d+G[XM]\d+[MB]\d[A-Z](\d{4})[CZ]/.exec(p) ?? /UD[45]-(\d{4})/.exec(p) ?? /^AX[45]U(\d{4})/.exec(p)
  if (four) return Number(four[1])
  const two = /^KF[45](\d{2})C/.exec(p) ?? /^BL\d*K?\d+G(\d{2})C/.exec(p) ?? /^CP\d*K?\d+G(\d{2})C/.exec(p)
  if (two) return Number(two[1]) * 100
  const pv = /^PV[A-Z]*\d+G(\d{3})C/.exec(p)
  return pv ? Number(pv[1]) * 10 : 0
}

/** Intel stores the revision in the upper half of eight bytes, lowest byte first. */
export function intelMicrocode(hex: string): number {
  const h = hex.length >= 16 ? hex.slice(8, 16) : hex
  const b = h.match(/../g)
  return b && b.length === 4 ? parseInt([...b].reverse().join(''), 16) : 0
}

const usbId = (id: string): string => (/VID_([0-9A-F]{4})&PID_([0-9A-F]{4})/i.exec(id)?.slice(1, 3).join(':') ?? '').toUpperCase()

export function judgeHardware(h: HardwareRaw, ctx: JudgeContext): { items: Finding[]; checks: number } {
  const devices = parseDevices(h.devices)
  const byId = new Map(devices.map((d) => [d.id.toUpperCase(), d]))
  const up = (d: Device | undefined): Device | undefined => (d ? byId.get(d.parent.toUpperCase()) : undefined)
  const gpus = devices.filter((d) => d.cls === 'Display' && d.id.startsWith('PCI\\'))
  const real = gpus.filter((g) => !isIntegrated(g.name))

  /* Devices */
  const dv = new Judge(ctx, 'devices')
  dv.looked(devices.length)
  const broken = devices.filter((d) => d.problem && ![22, 24, 45, 47].includes(d.problem))
  for (const d of broken) {
    const soft = /^(SWD|ROOT|SW)\\/i.test(d.id)
    const why = PROBLEMS[d.problem] ?? `Windows reports problem ${d.problem}`
    const gpu = d.cls === 'Display'
    const base = {
      evidence: [`Device Manager code ${d.problem}`, d.id, d.driverVersion ? `Driver ${d.driverVersion} from ${d.provider}, dated ${d.driverDate}` : 'No driver installed'],
      ...(d.problem === 28
        ? { fix: { kind: 'settings' as const, label: 'Look for a driver', uri: 'ms-settings:windowsupdate-optionalupdates' } }
        : repair('Restart the device', [{ do: 'device', id: d.id }], gpu ? { confirm: { title: 'Restart the graphics card?', body: 'The screen goes black for a few seconds and open games close. Save your work first.', confirm: 'Restart it' } } : {}))
    }
    if (soft) dv.info(`device:${d.id}`, `${d.name} is not running`, `This is a software device that a program or Windows added, and ${why}. Nothing depends on it unless a feature of that program is missing.`, base)
    else dv.warn(`device:${d.id}`, `${d.name} is not working`, `Windows sees the device, but ${why}.${gpu ? ' For a graphics card this can mean a bad driver, a loose power cable or a failing card.' : ''}`, { ...base, urgent: gpu })
  }
  if (!broken.length) dv.ok('devices', `All ${devices.length} devices are working`, 'No device reports a missing driver, a fault or a conflict.')

  /* USB */
  const usb = arr(h.usb).map((l) => {
    const f = l.split('\t')
    return { hub: f[0], id: `${f[2]}:${f[3]}`.toUpperCase(), speed: Number(f[4]), isHub: f[5] === '1', fast: f[6] === '1', runsFast: f[7] === '1', interval: Number(f[8]) }
  })
  dv.looked(usb.length)
  const nameOf = (id: string): string => {
    const all = devices.filter((d) => usbId(d.id) === id && d.id.startsWith('USB\\'))
    return all.find((d) => d.bus && !/composite|generic|usb device|receiver$/i.test(d.bus))?.bus ?? all.find((d) => !/composite|generic|input device/i.test(d.name))?.name ?? all.find((d) => d.bus)?.bus ?? `USB device ${id}`
  }
  const slow = usb.filter((u) => u.fast && !u.runsFast && !u.isHub)
  for (const u of slow) {
    dv.warn(`usb:slow:${u.id}`, `${nameOf(u.id)} is running at a tenth of its speed`, 'It is a USB 3 device connected at USB 2 speed. That limits drives to about 40 MB/s and makes capture cards and webcams drop frames.', {
      rare: true, evidence: [`USB ${u.id}: supports SuperSpeed, connected at ${u.speed === 2 ? '480' : '12'} Mbit/s`],
      steps: ['Plug it into a blue, red or teal port, straight into the back of the PC.', 'If it already is, push the plug fully in, or try another cable: the extra USB 3 contacts often fail first.']
    })
  }

  const usbDeviceOf = (d: Device): Device | undefined => {
    let p: Device | undefined = d
    for (let i = 0; p && i < 6; i++, p = up(p)) if (/^USB\\VID_/i.test(p.id) && !/&MI_/i.test(p.id)) return p
    return undefined
  }
  const controllerOf = (d: Device | undefined): Device | undefined => {
    let p = d
    for (let i = 0; p && i < 10; i++, p = up(p)) if (p.id.startsWith('PCI\\')) return p
    return undefined
  }
  // Gaming keyboards also carry a mouse interface and mice a keyboard one, so the lowest-numbered interface decides.
  // Headsets and webcams with buttons look like keyboards too; anything that also carries sound is left out.
  const inputs = new Map<string, 'mouse' | 'keyboard'>()
  const lowest = new Map<string, number>()
  for (const d of devices.filter((x) => (x.cls === 'Mouse' || x.cls === 'Keyboard') && x.id.startsWith('HID\\'))) {
    const u = usbDeviceOf(d)
    if (!u || devices.some((x) => x.cls === 'MEDIA' && x.parent.toUpperCase() === u.id.toUpperCase())) continue
    const mi = parseInt(/&MI_([0-9A-F]{2})/i.exec(d.id)?.[1] ?? '0', 16)
    if (mi >= (lowest.get(u.id) ?? 999)) continue
    lowest.set(u.id, mi)
    inputs.set(u.id, d.cls === 'Mouse' ? 'mouse' : 'keyboard')
  }
  const usbTop = devices.filter((d) => /^USB\\VID_/i.test(d.id) && !/&MI_/i.test(d.id) && d.service !== 'USBHUB3' && d.service !== 'usbhub')
  for (const [id, kind] of inputs) {
    const d = byId.get(id.toUpperCase())
    const pipe = usb.filter((u) => u.id === usbId(id)).sort((a, b) => a.interval - b.interval)[0]
    if (!d || !pipe?.interval) continue
    dv.looked()
    const hz = Math.round(1_000_000 / pipe.interval)
    const label = nameOf(usbId(id))
    if (hz < 500) {
      const say = `${label} can only report ${hz} times a second`
      const text = `Its ${kind === 'mouse' ? 'movement' : 'key presses'} can reach the PC up to ${Math.round(pipe.interval / 1000)} ms late, and no setting changes that: it is built into the device. A gaming ${kind} reports at least 1,000 times a second.`
      if (kind === 'mouse') dv.warn(`usb:poll:${id}`, say, text, { evidence: [`USB ${pipe.id}: shortest interval ${pipe.interval} µs`] })
      else dv.info(`usb:poll:${id}`, say, text, { evidence: [`USB ${pipe.id}: shortest interval ${pipe.interval} µs`] })
    }
    // On AMD boards some USB ports are wired to the processor and the rest go through the chipset, sharing its link with drives and network.
    if (kind !== 'mouse' || hz < 2000) continue
    const c = controllerOf(d)
    if (!c) continue
    const others = usbTop.filter((x) => x !== d && controllerOf(x)?.id === c.id)
    const chipset = /VEN_1022&DEV_43|VEN_1B21/i.test(c.id)
    const direct = devices.some((x) => x.service === 'USBXHCI' && /VEN_1022&DEV_(?!43)/i.test(x.id))
    if (chipset && direct && others.length >= 4) {
      dv.info(`usb:shared:${id}`, `Your ${hz >= 8000 ? '8,000 Hz ' : ''}mouse shares its USB controller with ${others.length} other devices`, 'It is plugged into a port that runs through the chipset, along with everything below. Your processor also has USB ports of its own that skip the chipset. A mouse that reports this often is steadier on one of those.', {
        rare: true, evidence: [`Controller: ${c.name}`, ...others.map((x) => nameOf(usbId(x.id)))],
        steps: ['Move the mouse or its receiver to another port on the back of the PC, away from the group it is in now.', 'Run the scan again: this finding goes away when the mouse is on a processor port.']
      })
    }
  }

  /* Interrupts */
  const wants = devices.filter((d) => d.id.startsWith('PCI\\') && (d.cls === 'Display' || d.cls === 'Net' || d.service === 'USBXHCI' || d.service === 'stornvme') && d.interrupts & 6)
  dv.looked(wants.length)
  for (const d of wants) {
    const line = d.irqs.filter((i) => i >= 0)
    if (!line.length || d.irqs.some((i) => i < 0)) continue
    const share = devices.filter((x) => x !== d && x.irqs.some((i) => i >= 0 && line.includes(i)))
    dv.warn(`irq:${d.id}`, `${d.name} uses an old, slower way of interrupting the processor`, `It supports message-signaled interrupts but is running on a shared line instead${share.length ? `, together with ${list(share.map((s) => s.name))}` : ''}. Every interrupt then makes Windows ask each device on the line whether it was the one, which adds delay to the whole PC.`, {
      rare: true, evidence: [`Interrupt line ${line.join(', ')}`, ...share.map((s) => `Shared with ${s.name}`)],
      fix: { kind: 'tweaks', label: 'Switch it over', ids: [d.cls === 'Display' ? 'graphics.msi' : 'devices.msi'] }
    })
  }

  /* Graphics */
  const g = new Judge(ctx, 'graphics')
  for (const d of devices.filter((x) => x.cls === 'Display' && /BasicDisplay|BasicRender/i.test(x.service) && x.id.startsWith('PCI\\'))) {
    g.warn(`gpu:basic:${d.id}`, 'The graphics card is running without its driver', 'Windows is using its built-in basic driver, so nothing is accelerated and games barely run or do not start.', { urgent: true, evidence: [d.id] })
  }
  for (const d of real) {
    g.looked(2)
    // AMD cards put a switch of their own between the slot and the chip, so what Windows reports is the link inside the card.
    if (/^PCI\\VEN_1002/i.test(d.parent) || !d.maxWidth) continue
    if (!h.laptop && d.curWidth > 0 && d.curWidth <= d.maxWidth / 2) {
      g.warn(`gpu:link:${d.id}`, `${d.name} is connected with ${d.curWidth} lanes out of ${d.maxWidth}`, 'The card talks to the processor over a fraction of the connection it was made for. That costs frames in every game that streams a lot of data, and most of all when video memory is full.', {
        rare: true, evidence: [`PCI Express x${d.curWidth} now, x${d.maxWidth} supported by the card`],
        steps: ['Check that the card is in the top slot, the one closest to the processor.', 'Take it out, look for dust on the gold contacts, and push it in until the latch clicks.', 'If you use a riser cable, try without it.', 'Look in the motherboard manual: an M.2 drive in certain slots takes lanes from the graphics card.']
      })
    } else if (h.laptop && d.curWidth > 0 && d.curWidth < d.maxWidth) g.ok(`gpu:link:${d.id}`, `${d.name} is connected with ${d.curWidth} lanes`, `The chip could use ${d.maxWidth}, but laptops are often built with fewer. That is normal and costs little.`)
    else g.ok(`gpu:link:${d.id}`, `${d.name} has its full connection`, `PCI Express x${d.curWidth} out of x${d.maxWidth}.`)
  }

  /* Screens */
  const screens = arr(h.screens).map((l) => {
    const f = l.split('\t')
    return { gdi: f[0], name: f[1] || 'Your screen', gpu: f[2], w: +f[4], h: +f[5], nw: +f[6], nh: +f[7], hz: +f[8], link: +f[9], colour: +f[10], bits: +f[11], hdr: f[12] === '1' }
  })
  g.looked(screens.length * 4)
  for (const s of screens) {
    if (!h.laptop && isIntegrated(s.gpu) && real.length) {
      g.warn(`screen:igpu:${s.gdi}`, `${s.name} is plugged into the motherboard, not the graphics card`, `The picture comes from the small graphics chip in the processor. Games either run on that chip, or run on ${real[0].name} and get copied across, which costs frames and adds delay.`, {
        urgent: true, evidence: [`${s.name} is driven by ${s.gpu}`], steps: ['Turn the PC around and find the graphics card: its video ports sit in a row lower down, sideways to the motherboard\'s ports.', 'Move the screen\'s cable to one of those.']
      })
    }
    if (s.nw && s.nh && s.w * s.h < s.nw * s.nh * 0.98) {
      g.info(`screen:native:${s.gdi}`, `${s.name} runs at ${s.w} × ${s.h}, below its own ${s.nw} × ${s.nh}`, 'Every pixel is stretched over more than one real one, so text and edges look soft. Fine if you chose it for more frames; games can also run at a lower resolution while Windows stays sharp.', {
        evidence: [`${s.w} × ${s.h} at ${s.hz} Hz, native ${s.nw} × ${s.nh}`], fix: { kind: 'settings', label: 'Open display settings', uri: 'ms-settings:display' }
      })
    }
    if (s.colour === 2 || s.colour === 3) {
      g.warn(`screen:chroma:${s.gdi}`, `${s.name} is getting reduced colour detail`, `The cable cannot carry the full picture at this resolution and refresh rate, so the graphics card sends ${s.colour === 2 ? 'half' : 'a quarter'} of the colour detail. Coloured text gets fringes and thin lines blur. Few people ever find out why.`, {
        rare: true, evidence: [`Signal: YCbCr 4:${s.colour === 2 ? '2:2' : '2:0'}, ${s.bits} bits per colour, ${s.hz} Hz`], steps: ['Use DisplayPort, or an HDMI cable marked Ultra High Speed.', 'If the cable is fine, lower the refresh rate or colour depth one step in your graphics driver and pick RGB or 4:4:4.']
      })
    }
    if (s.bits > 0 && s.bits < 8) {
      g.warn(`screen:bits:${s.gdi}`, `${s.name} gets only ${s.bits} bits per colour`, 'Skies and dark scenes show bands instead of smooth shades. The connection has run out of room, or the driver was set this way.', { rare: true, evidence: [`Signal: ${s.bits} bits per colour at ${s.hz} Hz`] })
    }
  }
  if (screens.length && !g.items.some((i) => i.id.startsWith('screen:') && i.status === 'warn')) g.ok('screen:signal', 'Your screen gets a full-quality signal', screens.map((s) => `${s.name}: ${s.bits || 8} bits per colour with full colour detail, from ${s.gpu}`).join('. ') + '.')

  /* Memory sticks */
  const m = new Judge(ctx, 'memory')
  const sticks = arr(h.memory).filter((x) => x.gb > 0)
  m.looked(5)
  if (sticks.length) {
    const speed = Math.min(...sticks.map((s) => s.speed).filter(Boolean))
    const rated = Math.min(...sticks.map((s) => ratedSpeed(s.part)))
    if (rated > 0 && Number.isFinite(speed) && speed < rated - 100) {
      m.warn('memory:rated', `Your memory was sold as ${rated} MT/s but runs at ${speed}`, `The part number says ${rated}. Until its profile is switched on in the BIOS it runs at a safe default. In games that lean on the processor this is often the biggest free gain on a PC.`, {
        evidence: sticks.map((s) => `${s.slot}: ${s.maker} ${s.part}, ${s.gb} GB at ${s.speed} MT/s`), steps: ['Restart and press Delete or F2 to open the BIOS.', `Turn on ${sticks[0].type === 34 ? 'EXPO (AMD) or XMP (Intel)' : 'XMP, called DOCP on some boards'} and save.`, 'Run this scan again: it also checks that memory is stable at the new speed.']
      })
    }
    const kinds = new Set(sticks.map((s) => s.part))
    const sizes = new Set(sticks.map((s) => s.gb))
    if (sticks.length > 1 && (kinds.size > 1 || sizes.size > 1)) {
      m.info('memory:mixed', 'Your memory sticks are not a matching set', `${sizes.size > 1 ? 'With different sizes, part of the memory runs at half speed. ' : ''}Mixed kits run at the slowest stick's settings, and are a common cause of rare crashes that nothing else explains.`, { evidence: sticks.map((s) => `${s.slot} (${s.bank}): ${s.maker} ${s.part}, ${s.gb} GB`) })
    }
    const channels = new Set(sticks.map((s) => /CHANNEL\s*([A-H])/i.exec(`${s.bank} ${s.slot}`)?.[1]?.toUpperCase() ?? /DIMM_?([A-H])\d/i.exec(s.slot)?.[1]?.toUpperCase() ?? '?'))
    if (sticks.length > 1 && channels.size === 1 && !channels.has('?')) {
      m.warn('memory:channel', 'Both memory sticks are on the same channel', 'The processor has two roads to memory and yours uses one, which halves bandwidth. It is one of the most common building mistakes and costs a lot of frames.', {
        evidence: sticks.map((s) => `${s.slot} is on ${s.bank}`), steps: ['Shut down and unplug the PC.', 'Move one stick so there is an empty slot between the two. On most boards that means the second and fourth slot from the processor.']
      })
    }
    if (sticks.length === 4 && sticks[0].type === 34) m.info('memory:four', 'Four DDR5 sticks limit how fast memory can run', 'Processors drive two DDR5 sticks much faster than four. Two larger sticks usually beat four smaller ones in games.', { rare: true, evidence: sticks.map((s) => `${s.slot}: ${s.gb} GB at ${s.speed} MT/s`) })
    const total = sticks.reduce((a, s) => a + s.gb, 0)
    const lost = total - h.visibleGb
    if (h.visibleGb && lost > 2.5) {
      m.info('memory:reserved', `Windows can only use ${h.visibleGb} GB of your ${total} GB`, `${lost.toFixed(1)} GB is set aside before Windows starts, nearly always for the graphics chip inside the processor.${real.length ? ' You have a graphics card, so that memory does nothing.' : ''}`, {
        rare: true, evidence: [`${total} GB installed, ${h.visibleGb} GB usable`], steps: real.length ? ['Open the BIOS and find UMA Frame Buffer Size or iGPU Memory.', 'Set it to Auto or the smallest size.'] : undefined
      })
    }
    if (!m.items.some((i) => i.status === 'warn')) m.ok('memory:sticks', 'Memory sticks are matched and in the right slots', `${sticks.length} × ${sticks[0].gb} GB at ${speed} MT/s${channels.has('?') ? '' : `, on ${plural(channels.size, 'channel')}`}.`)
  }

  /* Processor and firmware */
  const c = new Judge(ctx, 'processor')
  c.looked(6)
  if (h.cpu.threads && h.cpu.seen < h.cpu.threads) {
    c.warn('cpu:missing', `Windows uses ${h.cpu.seen} of your processor's ${h.cpu.threads} threads`, 'The rest is switched off by a start-up option. This is usually left over from the "number of processors" box in System Configuration, which people tick thinking it speeds up startup.', { urgent: true, evidence: [`${h.cpu.name}: ${h.cpu.threads} threads, ${h.cpu.seen} in use`], ...repair('Use every core', [{ do: 'bcd', name: 'numproc' }], { restart: true }) })
  }
  if (h.clockHz && h.clockHz !== 10_000_000 && (h.clockHz === 14_318_180 || h.clockHz === 3_579_545)) {
    c.warn('cpu:clock', 'Windows reads the time from a slow chip on the motherboard', `Games ask for the time thousands of times per frame. Normally the processor answers by itself; here every question goes out to the motherboard and takes ${Math.round(h.clockNs)} ns. A guide or tool forced this.`, {
      rare: true, evidence: [`Clock frequency ${h.clockHz.toLocaleString('en-US')} Hz (10,000,000 is normal)`, `${Math.round(h.clockNs)} ns per reading`], ...repair('Put the fast clock back', [{ do: 'bcd', name: 'useplatformclock' }], { restart: true })
    })
  } else if (h.clockNs) c.ok('cpu:clock', 'Windows uses the fast processor clock', `Reading the time takes ${Math.round(h.clockNs)} ns.`)

  const micro = intelMicrocode(h.cpu.microcode)
  if (/i9-1[34]9\d\d|i7-1[34]7\d\d|i5-1[34]600K/i.test(h.cpu.name) && !/H[XK]?\b|U\b|P\b/.test(h.cpu.name.replace(/.*i[579]-\d+/, '')) && micro > 0 && micro < 0x12b) {
    c.warn('cpu:microcode', 'This processor is missing the fix for damage from too much voltage', '13th and 14th generation Core processors can ask for more voltage than they can take, which slowly damages them until games crash. Intel fixed it with new processor firmware that comes with a BIOS update. Damage already done does not heal, so do this soon.', {
      urgent: true, evidence: [`${h.cpu.name}`, `Firmware 0x${micro.toString(16).toUpperCase()}; the fix is in 0x12B and later`], steps: [`Get the newest BIOS for your ${h.board} from its maker's support page.`, 'Update, then load the Intel Default Settings profile in the BIOS.', 'If games already crash with "out of video memory" errors, ask Intel for a replacement: the warranty was extended for this.']
    })
  }
  const biosAge = h.bios.date ? (ctx.now.getTime() - new Date(h.bios.date).getTime()) / 86_400_000 : 0
  if (/Ryzen \d 7\d{3}X3D/i.test(h.cpu.name) && h.bios.date && h.bios.date < '2023-05-15') {
    c.warn('cpu:x3dvolt', 'This BIOS can overheat your processor', 'Early BIOS versions for Ryzen 7000 X3D processors allowed too much voltage, and some processors and boards burned out. Updates from May 2023 limit it.', { urgent: true, evidence: [`BIOS ${h.bios.version} from ${h.bios.date}`], steps: [`Install the newest BIOS for your ${h.board} before you game on it again.`] })
  } else if (biosAge > 900 && !h.laptop) {
    c.info('cpu:bios', `The BIOS is from ${h.bios.date.slice(0, 4)}`, 'Newer versions fix crashes, memory speed limits and security holes. It is worth updating if you have any of those, or before you put in a new processor.', { evidence: [`${h.board}, BIOS ${h.bios.version}, dated ${h.bios.date}`] })
  } else if (h.bios.date) c.ok('cpu:bios', 'The BIOS is recent', `Version ${h.bios.version}, dated ${h.bios.date}.`)

  if (/Ryzen \d (79[05]0|99[05]0)X3D/i.test(h.cpu.name)) {
    const steer = devices.some((d) => /3d ?v-?cache/i.test(d.name) || /amd3dvcache/i.test(d.service))
    if (!steer) c.warn('cpu:vcache', 'Windows does not know which half of your processor is made for games', 'Only one half of this processor has the large cache. AMD\'s chipset driver tells Windows to keep games there, and it is not installed, so games land on either half at random.', { rare: true, evidence: ['The AMD 3D V-Cache driver is missing'], steps: ['Install the AMD chipset driver from AMD\'s site and restart.', 'Keep the Xbox Game Bar app installed and up to date: it is what tells the driver a game is running.'] })
    const unpark = ['power.parking', 'power.plan'].filter((t) => ctx.tweaks[t] === 'applied')
    if (steer && unpark.length) c.warn('cpu:vcache-parking', 'Keeping all cores awake works against this processor', 'Your processor puts the half without the large cache to sleep while you play, so games stay on the fast half. A Tachyon change keeps every core awake, which switches that off.', { rare: true, evidence: unpark.map((t) => ctx.defs.find((d) => d.id === t)?.title ?? t), fix: { kind: 'untweak', label: 'Let cores sleep again', ids: unpark } })
  }

  /* Security that games ask for */
  const w = new Judge(ctx, 'windows')
  w.looked(2)
  if (h.secureBoot === false) {
    w.info('secureboot', 'Secure Boot is off', 'Valorant, Battlefield 6, recent Call of Duty games and FACEIT refuse to start without it. It costs no performance.', { evidence: ['Secure Boot: off'], steps: ['Open the BIOS and make sure CSM or legacy boot is off.', 'Turn on Secure Boot, and choose the standard or factory keys if it asks.'] })
  } else if (h.secureBoot) w.ok('secureboot', 'Secure Boot is on', 'Games with strict anti-cheat can start.')

  /* Known-bad network chips */
  const n = new Judge(ctx, 'network')
  n.looked()
  const i225 = devices.find((d) => /VEN_8086&DEV_15F3.*REV_0[12]/i.test(d.id))
  if (i225) n.warn('net:i225', 'Your network chip is an early version with a hardware fault', 'Early I225-V chips lose packets at 2.5 Gbit/s, which shows up as lag spikes and short disconnects. No driver fixes it.', { rare: true, evidence: [i225.name, i225.id], steps: ['In Device Manager, open the adapter, then Advanced, then Speed & Duplex, and choose 1.0 Gbps Full Duplex.', 'If spikes stay, a cheap network card replaces it.'] })
  for (const d of devices.filter((x) => x.cls === 'Net' && x.id.startsWith('PCI\\') && x.provider === 'Microsoft' && /realtek|intel|killer|marvell|aquantia/i.test(x.name))) {
    n.info(`net:generic:${d.id}`, `${d.name} runs on Windows' basic driver`, 'The maker\'s own driver usually handles heavy traffic with less work for the processor, and has the settings Tachyon tunes for lower delay.', { evidence: [`Driver ${d.driverVersion} from Microsoft, dated ${d.driverDate}`] })
  }

  const all = [dv, g, m, c, w, n]
  return { items: all.flatMap((j) => j.items), checks: all.reduce((a, j) => a + j.checks, 0) }
}
