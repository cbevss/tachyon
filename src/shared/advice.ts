// Works out how well each change fits this PC from its hardware and Windows setup.
//
// Every change gets one of three levels:
//   recommended  helps this PC and has no real downside here
//   neutral      situational; the user's call
//   avoid        not recommended on this PC, with the reason shown before it is turned on
import type { Advice, SystemInfo } from './types'
import { RECOMMENDED } from './catalog-meta'

type Rule = (s: SystemInfo) => string | false | null | undefined

const gb = (n: number): string => `${n} GB`

const onBattery: Rule = (s) => s.isLaptop && 'This is a laptop.'

/** Reasons not to turn a change on. The first rule that returns text wins. */
const AVOID: Record<string, Rule[]> = {
  'power.plan': [
    (s) => s.isLaptop && 'This is a laptop. The plan holds the processor at full speed all the time, which drains the battery and keeps it hot even on the desktop. Game Mode already switches to it while you play.',
    (s) => s.virtualMachine && 'This is a virtual machine. The host PC controls processor power, so the plan changes nothing here.'
  ],
  'power.parking': [(s) => onBattery(s) && 'This is a laptop. Keeping every core awake costs battery life and heat for a gain you only feel in games, where Game Mode already does it.'],
  'power.aspm': [(s) => onBattery(s) && 'This is a laptop. PCIe power saving is a large part of its idle battery life.'],
  'power.usb': [(s) => onBattery(s) && 'This is a laptop. USB devices that never sleep shorten battery life and can stop it reaching its deepest sleep state.'],
  'power.throttling': [(s) => onBattery(s) && 'This is a laptop. Power throttling is how Windows stretches the battery when apps sit in the background.'],
  'power.hibernate': [(s) => onBattery(s) && 'This is a laptop. Hibernation is what saves your open work when the battery runs out.'],
  'latency.dyntick': [
    (s) => onBattery(s) && 'This is a laptop. With dynamic tick off the processor wakes a thousand times a second even when idle, which costs battery.',
    (s) => s.virtualMachine && 'This is a virtual machine, where timer changes are handled by the host and can make timing worse.'
  ],
  'latency.spectre': [
    (s) =>
      `These mitigations stop programs and websites from reading memory that belongs to other apps. ${modernCpu(s.cpu) ? `Your ${shortCpu(s.cpu)} has the fixes built into the chip, so turning them off gains almost nothing.` : 'Turning them off trades real protection for a few percent.'}`
  ],
  'latency.vbs': [
    (s) =>
      `Virtualization-based security protects your sign-in details and blocks kernel-level malware. ${modernCpu(s.cpu) ? `Your ${shortCpu(s.cpu)} runs it with hardware support, so the cost in games is small.` : 'It costs some performance on this processor, but turning it off removes real protection.'} Some anti-cheat systems also require it.`
  ],
  'power.boost': [(s) => onBattery(s) && 'This is a laptop. Aggressive boost makes a thin cooling system run hot and loud, and drains the battery faster.'],
  'power.epp': [(s) => onBattery(s) && 'This is a laptop. Telling the processor to ignore power saving costs battery life and heat.'],
  'power.disk': [(s) => onBattery(s) && 'This is a laptop. Drives that never power down shorten battery life.'],
  'services.bluetooth': [(s) => s.bluetooth && 'This PC has Bluetooth. Controllers, headsets, mice and keyboards connected over it stop working while this is on.'],
  'net.teredo': [(s) => s.xboxApp && 'The Xbox app is installed. Xbox party chat and multiplayer use Teredo to connect players.'],
  'memory.svchost': [(s) => s.ramGb < 8 && `This PC has ${gb(s.ramGb)} of memory. Windows already groups services on PCs this size, so there is nothing to gain.`],
  'power.idle': [(s) => onBattery(s) && 'This is a laptop. With idle states off it runs at full power all the time: the battery empties in under an hour and the cooling may not keep up.'],
  'power.minstate': [(s) => onBattery(s) && 'This is a laptop. A processor that never slows down costs battery life and heat.'],
  'memory.pagefile': [
    (s) =>
      s.ramGb < 32
        ? `This PC has ${gb(s.ramGb)} of memory. Modern games alone can use most of that, and without a page file the game closes the moment memory runs out.`
        : `Even with ${gb(s.ramGb)} of memory, Windows and some games expect a page file to exist, and there is nothing to gain while memory is not full.`
  ],
  'memory.prefetch': [(s) => s.systemDisk === 'HDD' && 'Windows is installed on a hard drive. Prefetch is what keeps start-up and app launches bearable on a slow disk.'],
  'net.ipv6': [(s) => s.xboxApp && 'The Xbox app is installed. Xbox networking prefers IPv6 and reports connection problems without it.'],
  'services.rare': [(s) => s.isLaptop && 'This is a laptop. The sensor services handle automatic brightness and screen rotation.'],
  'latency.hvci': [
    (s) =>
      `Memory Integrity blocks malicious drivers from taking over Windows. ${
        modernCpu(s.cpu) ? `Your ${shortCpu(s.cpu)} handles it in hardware, so turning it off gains very little speed.` : 'Turning it off trades real protection for a small speed gain.'
      } Some anti-cheat systems also require it.`
  ],
  'graphics.hags': [
    (s) => s.vramGb > 0 && s.vramGb <= 4 && `Your graphics card has ${gb(s.vramGb)} of video memory. GPU scheduling uses a little more of it, which causes stutter on cards this size.`
  ],
  'graphics.msi': [(s) => s.virtualMachine && 'This is a virtual machine. Its graphics adapter is emulated, so interrupt changes can stop it working.'],
  'memory.compression': [
    (s) => s.ramGb <= 16 && `This PC has ${gb(s.ramGb)} of memory. Compression is what keeps games and browsers out of the much slower page file when memory runs short.`
  ],
  'memory.pagingexec': [(s) => s.ramGb < 16 && `This PC has ${gb(s.ramGb)} of memory. Pinning Windows itself in memory leaves less for your game.`],
  'services.sysmain': [(s) => s.systemDisk === 'HDD' && 'Windows is installed on a hard drive. SysMain preloads the apps you use so they do not wait on the slow disk.'],
  'services.spooler': [(s) => s.printers > 0 && `${s.printers === 1 ? 'A printer is' : `${s.printers} printers are`} installed on this PC. Printing stops working while this is on.`],
  'services.xbox': [(s) => s.xboxApp && 'The Xbox app is installed on this PC, so you likely use the services this turns off.'],
  'debloat.onedrive': [
    (s) => s.oneDriveFolders && 'Your Desktop or Documents folder is stored in OneDrive. Turning OneDrive off stops them syncing, and files that only exist in the cloud will not open.'
  ],
  'debloat.oem': [(s) => s.isLaptop && 'This is a laptop. Makers deliver the fan, battery and hotkey software through the mechanism this blocks.'],
  'updates.defer': [(s) => s.insider && 'This PC runs a Windows Insider Preview build. Preview builds expire, so delaying their updates can leave you on a build that stops booting.'],
  'privacy.findmydevice': [(s) => s.isLaptop && 'This is a laptop. Find my device is how you locate or lock it if it is lost or stolen.'],
  'power.waketimers': [(s) => s.isLaptop && 'This is a laptop. Wake timers let it install updates and finish maintenance while it is asleep and plugged in, instead of when you open it.'],
  'power.storport': [(s) => s.isLaptop && 'This is a laptop. Drive idle power saving is part of its battery life.'],
  'services.geo': [(s) => s.isLaptop && 'This is a laptop. Find my device and automatic time zones need the location service.'],
  'services.hello': [(s) => s.isLaptop && 'This is a laptop. Most have a fingerprint reader or a Windows Hello camera, which this turns off.'],
  'services.iphelper': [(s) => s.xboxApp && 'The Xbox app is installed. Xbox party chat and multiplayer connect players through the tunnels this service runs.'],
  'services.upnp': [(s) => s.xboxApp && 'The Xbox app is installed. Xbox party chat and multiplayer use UPnP to open ports on your router.'],
  'memory.autoencrypt': [(s) => s.isLaptop && 'This is a laptop. Drive encryption is what keeps your files private if it is lost or stolen.'],
  'graphics.amdpower': [(s) => s.isLaptop && 'This is a laptop. A graphics chip that never powers parts of itself down shortens battery life.'],
  'graphics.amdaspm': [(s) => s.isLaptop && 'This is a laptop. Link power saving is part of what makes the battery last.'],
  'graphics.amdevents': [(s) => s.isLaptop && 'This is a laptop. This service also handles switching between the two graphics chips and reacting to the charger being plugged in.'],
  'graphics.nvpstate': [(s) => s.isLaptop && 'This is a laptop. A graphics card held at full power drains the battery fast and runs hot.'],
  'devices.usbidle': [(s) => s.isLaptop && 'This is a laptop. USB devices that never doze shorten battery life.'],
  'devices.audioidle': [(s) => s.isLaptop && 'This is a laptop. Sound hardware that never powers down shortens battery life.'],
  'power.wakedevices': [(s) => s.isLaptop && 'This is a laptop. With this on, opening the lid or pressing the power button is the only way to wake it.'],
  'services.hyperv': [(s) => s.virtualMachine && 'This Windows runs inside a virtual machine, which needs these services to talk to its host.'],
  'features.hyperv': [
    (s) => s.virtualMachine && 'This Windows already runs inside a virtual machine. Most hosts do not allow another layer of them inside it.',
    () => 'With it on, Windows itself runs on top of the virtual machine layer. Games lose a few percent and some anti-cheat systems and emulators refuse to start. Only turn it on if you need virtual machines.'
  ],
  'features.wsl': [() => 'It switches on the virtual machine layer in Windows, which costs games a few percent. Only turn it on if you need Linux on this PC.'],
  'features.sandbox': [() => 'It switches on the virtual machine layer in Windows, which costs games a few percent. Only turn it on if you try out unknown programs.'],
  'updates.off': [() => 'Without updates this PC gets no security fixes, and downloads in the Store and the Xbox app stop. "Ask before installing updates" keeps Windows from interrupting a game without that cost.'],
  'visuals.utcclock': [() => 'Only right for a PC that also starts Linux. With just Windows on it, the clock can be hours off after every restart.'],
  'services.offline': [(s) => s.isLaptop && 'This is a laptop. The mobile hotspot stops working while this is on.'],
  'security.autologon': [(s) => s.isLaptop && 'This is a laptop. Anyone who picks it up would be signed in to everything you use.'],
  'privacy.location': [(s) => s.isLaptop && 'This is a laptop. Find my device and automatic time zones need location.']
}

const MANAGED_PREFIXES = ['privacy.', 'updates.', 'debloat.', 'security.']
const managed: Rule = (s) => s.managed && 'This PC is joined to a work or school domain. Your organization sets these policies and may undo the change or flag it.'

/** Changes that are worth turning on because of what this PC is. */
const PROMOTE: Record<string, Rule> = {
  'services.hyperv': (s) => !s.virtualMachine && 'This is a real PC, not a virtual machine, so these services have nothing to do.',
  'power.parking': (s) => !s.isLaptop && !s.virtualMachine && 'Desktop PC: there is no battery to save, so cores can stay awake.',
  'power.aspm': (s) => !s.isLaptop && !s.virtualMachine && 'Desktop PC: there is no battery to save.',
  'memory.pagingexec': (s) => s.ramGb >= 16 && `${gb(s.ramGb)} of memory is plenty to keep Windows itself in RAM.`,
  'graphics.ulps': (s) => s.gpuVendors.includes('amd') && 'AMD graphics found.',
  'graphics.nvidia': (s) => s.gpuVendors.includes('nvidia') && 'NVIDIA graphics found.',
  'power.boost': (s) => !s.isLaptop && !s.virtualMachine && 'Desktop PC: there is no battery to save.',
  'power.epp': (s) => !s.isLaptop && !s.virtualMachine && 'Desktop PC: there is no battery to save.',
  'power.nosleep': (s) => !s.isLaptop && !s.virtualMachine && 'Desktop PC: there is no battery to save.',
  'power.usblink': (s) => !s.isLaptop && !s.virtualMachine && 'Desktop PC: there is no battery to save.',
  'memory.ntfsmem': (s) => s.ramGb >= 16 && `${gb(s.ramGb)} of memory leaves room for a larger file system cache.`,
  'privacy.bgapps': (s) => s.ramGb <= 8 && `With ${gb(s.ramGb)} of memory, every background app takes room from your game.`,
  'visuals.effects': (s) => integratedOnly(s) && 'Integrated graphics: fewer desktop effects leave more of it for games.',
  'visuals.transparency': (s) => integratedOnly(s) && 'Integrated graphics: fewer desktop effects leave more of it for games.'
}

function integratedOnly(s: SystemInfo): boolean {
  return s.gpuVendors.length > 0 && s.vramGb > 0 && s.vramGb <= 2
}

/** Intel 8th gen and Ryzen 3000 onward run Memory Integrity checks in hardware (MBEC/GMET). */
export function modernCpu(cpu: string): boolean {
  const ryzen = /Ryzen\s+\w*\s*\d\s+(?:PRO\s+)?(\d{4,5})/i.exec(cpu)
  if (ryzen) return Number(ryzen[1]) >= 3000
  if (/Core\s*\(TM\)\s*Ultra|Core\s+Ultra/i.test(cpu)) return true
  const intel = /i[3579]-(\d{4,5})/i.exec(cpu)
  if (intel) return Number(intel[1].length === 4 ? intel[1][0] : intel[1].slice(0, 2)) >= 8
  return false
}

function shortCpu(cpu: string): string {
  return cpu.replace(/\((R|TM)\)/gi, '').replace(/\s+\d+-Core Processor.*$/i, '').replace(/\s+CPU.*$/i, '').replace(/\s+/g, ' ').trim()
}

export function advise(id: string, sys: SystemInfo | null | undefined): Advice {
  if (!sys) return { level: RECOMMENDED.includes(id) ? 'recommended' : 'neutral' }
  for (const rule of AVOID[id] ?? []) {
    const reason = rule(sys)
    if (reason) return { level: 'avoid', reason }
  }
  if (MANAGED_PREFIXES.some((p) => id.startsWith(p))) {
    const reason = managed(sys)
    if (reason) return { level: 'avoid', reason }
  }
  const promoted = PROMOTE[id]?.(sys)
  if (promoted) return { level: 'recommended', reason: promoted }
  return { level: RECOMMENDED.includes(id) ? 'recommended' : 'neutral' }
}

/** The facts the advice is based on, as short labels for the interface. */
export function pcTraits(s: SystemInfo): string[] {
  const out = [s.virtualMachine ? 'Virtual machine' : s.isLaptop ? 'Laptop' : 'Desktop']
  out.push(`${gb(s.ramGb)} memory`)
  if (s.vramGb > 0) out.push(`${gb(s.vramGb)} video memory`)
  if (s.systemDisk !== 'Unknown') out.push(`Windows on ${s.systemDisk === 'SSD' ? 'an SSD' : 'a hard drive'}`)
  out.push(s.win11 ? (s.insider ? 'Windows 11 Insider Preview' : 'Windows 11') : 'Windows 10')
  if (s.managed) out.push('Work or school PC')
  return out
}
