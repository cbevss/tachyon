// Judges the timed measurements: driver delays, core stability, memory and drive speed.
import type { ScanMeasure } from '@shared/types'
import { arr, Judge, list, median, plural, type Finding, type JudgeContext } from './judge'

type Out = { items: Finding[]; checks: number; measures: ScanMeasure[] }

/** What the drivers that most often cause delays are, and what helps. */
const DRIVERS: [RegExp, string, string][] = [
  [/^nvlddmkm/i, 'the NVIDIA graphics driver', 'Do a clean install of the driver, and turn off overlays and recording you do not use.'],
  [/^(amdkmdag|amduw|atikmdag)/i, 'the AMD graphics driver', 'Install the newest driver with the factory reset option, and turn off overlays and recording you do not use.'],
  [/^(igdkmd|igfx)/i, 'the Intel graphics driver', 'Install the newest graphics driver from Intel.'],
  [/^(dxgkrnl|dxgmms)/i, 'the part of Windows that schedules the graphics card', 'It usually points at the graphics driver underneath: update that first.'],
  [/^(ndis|tcpip|netio|afd|wdiwifi|nwifi|vwifi)/i, 'Windows networking', 'It usually points at the network card\'s driver: update it, or try a cable instead of Wi-Fi.'],
  [/^(rt\d*\w*|rtwlane|e[12]\w+|igc|netwtw|bcmwl|qcamain|killer|kfe)/i, 'the network card\'s driver', 'Install the newest driver from the maker of the network card or motherboard.'],
  [/^(storport|stornvme|storahci|iastor|amd_?sata|secnvme)/i, 'the drive controller', 'Update the drive\'s firmware, and turn off drive power saving in Tachyon.'],
  [/^(usbxhci|usbport|usbhub|ucx01000|usbccgp)/i, 'USB', 'Unplug USB devices one at a time and scan again to find the one behind it.'],
  [/^(hdaudbus|portcls|rtkvhd|hdaudio|usbaudio|ks|nahimic|a-volute)/i, 'sound', 'Install the motherboard maker\'s sound driver, or remove audio "enhancement" software.'],
  [/^(acpi|wdf01000|intelppm|amdppm|processr)/i, 'power management', 'Update the BIOS and chipset driver, and use a performance power plan.'],
  [/^(vgk|vgc|easyanticheat|bedaisy|faceit)/i, 'an anti-cheat', 'It runs because its game is installed. Close it when you play something else.'],
  [/^(wdfilter|asw|avg|nll|kl|eset|mfe|bd)/i, 'antivirus software', 'Leave your games folder out of its real-time scan.']
]

export interface TraceRaw {
  lines: string[]
  info: Record<string, string>
}

export function judgeTrace(t: TraceRaw, ctx: JudgeContext, busy: string | null = null): Out {
  const s = new Judge(ctx, 'stability')
  const rows = arr(t.lines).map((l) => l.split('\t'))
  const sum = rows.find((r) => r[0] === 'sum')
  const secs = Number(sum?.[1]) || 1
  const mods = rows
    .filter((r) => r[0] === 'mod')
    .map((r) => {
      const [company = '', what = ''] = (t.info?.[r[1]] ?? '').split('|')
      return { path: r[1], file: r[1].split('\\').pop() ?? r[1], company, what, dpcN: +r[2], dpcMax: +r[3], dpcSum: +r[4], isrN: +r[5], isrMax: +r[6], isrSum: +r[7], over500: +r[8], over1000: +r[9] }
    })
  s.looked(mods.length)
  if (!mods.length) return { items: [], checks: 0, measures: [] }
  const known = (f: string): [string, string] | undefined => {
    const k = DRIVERS.find(([re]) => re.test(f))
    return k && [k[1], k[2]]
  }
  const worst = [...mods].sort((a, b) => Math.max(b.dpcMax, b.isrMax) - Math.max(a.dpcMax, a.isrMax))
  const max = Math.max(worst[0].dpcMax, worst[0].isrMax)
  const line = (m: (typeof mods)[number]): string => `${m.file}${m.what ? ` (${m.what})` : ''}: worst ${Math.round(Math.max(m.dpcMax, m.isrMax))} µs, ${((m.dpcSum + m.isrSum) / secs / 10_000).toFixed(2)}% of one core, ${Math.round((m.dpcN + m.isrN) / secs).toLocaleString('en-US')} calls a second`
  const slow = worst.filter((m) => Math.max(m.dpcMax, m.isrMax) >= 500)
  const top = worst.slice(0, 8).map(line)
  if (slow.length) {
    const m = slow[0]
    const k = known(m.file)
    const bad = max >= 1000 && !busy
    s[bad ? 'warn' : 'info']('latency:driver', `${m.file} held up a processor core for ${max >= 1000 ? `${(max / 1000).toFixed(1)} ms` : `${Math.round(max)} µs`}`, `${k ? `This is ${k[0]}. ` : m.what ? `This is ${m.what}${m.company ? ` from ${m.company}` : ''}. ` : ''}While a driver does this, the core it is on can do nothing else: no game, no sound, no mouse. Frame rate counters do not show it, but you feel it as a hitch or hear it as a click.`, {
      rare: true, evidence: top, steps: k ? [k[1], 'Scan again to see whether it helped.'] : ['Update or remove the program this driver belongs to, then scan again.']
    })
  } else s.ok('latency:driver', 'No driver holds up the PC', `Every driver in Windows was timed for ${Math.round(secs)} seconds. The slowest single call took ${Math.round(max)} µs, by ${worst[0].file}.`, { evidence: top })

  const cpus = rows.filter((r) => r[0] === 'cpu').map((r) => ({ i: +r[1], us: +r[2] + +r[3] }))
  const total = cpus.reduce((a, c) => a + c.us, 0)
  const share = total / secs / 10_000
  const busiest = [...cpus].sort((a, b) => b.us - a.us)[0]
  if (busiest && cpus.length > 4 && busiest.us / total > 0.7 && busiest.us / secs / 10_000 > 3) {
    s.info('latency:onecore', `Core ${busiest.i} does nearly all the driver work`, `Interrupts from your devices nearly all land on one core. Drivers step in about ${Math.round(mods.reduce((a, m) => a + m.dpcN + m.isrN, 0) / secs).toLocaleString('en-US')} times a second here, and a game's main thread on that core has to wait each time.`, { rare: true, evidence: cpus.filter((c) => c.us > 0).sort((a, b) => b.us - a.us).slice(0, 6).map((c) => `Core ${c.i}: ${(c.us / secs / 10_000).toFixed(1)}% spent on drivers`) })
  }
  return {
    items: s.items, checks: s.checks,
    measures: [
      { id: 'dpc', label: 'Longest driver delay', value: max >= 1000 ? `${(max / 1000).toFixed(1)} ms` : `${Math.round(max)} µs`, normal: 'under 500 µs', status: max >= 1000 && !busy ? 'warn' : max >= 500 ? 'info' : 'ok' },
      { id: 'dpcshare', label: 'Time spent on drivers', value: `${share.toFixed(1)}% of a core`, normal: 'under 10% while idle', status: share > 25 && !busy ? 'warn' : share > 10 ? 'info' : 'ok' }
    ]
  }
}

export function judgeCores(lines: string[], ctx: JudgeContext, busy: string | null): Out {
  const p = new Judge(ctx, 'processor')
  const c = arr(lines).map((l) => l.split('\t').map(Number)).map(([cpu, speed, wrong, gaps, max]) => ({ cpu, speed, wrong, gaps, max }))
  p.looked(c.length * 2)
  if (!c.length) return { items: [], checks: 0, measures: [] }
  const wrong = c.filter((x) => x.wrong > 0)
  const max = Math.max(...c.map((x) => x.max))
  if (wrong.length) {
    p.warn('cpu:wrong', `The processor gave wrong answers on ${list(wrong.map((x) => `core ${x.cpu}`))}`, 'Each core worked through the same sums many times, and some results came out different. A processor that does this will crash games and can damage files. It is nearly always an undervolt, Curve Optimizer or overclock that goes too far.', {
      urgent: true, rare: true, evidence: wrong.map((x) => `Thread ${x.cpu}: ${x.wrong} wrong results`), steps: ['Set the BIOS to its defaults now, before you do anything important on this PC.', 'If the scan is clean after that, use a milder undervolt, or give these cores less of it.', 'If it still fails at default settings, the processor is damaged: ask for a warranty replacement.']
    })
  } else p.ok('cpu:wrong', 'Every core gives the right answers', `${plural(c.length, 'thread')} each checked their own sums under full load. This test is short, so it finds bad instability, not mild.`)
  // Cores that are slower by design (efficiency cores) come in large groups; one odd core out does not.
  const mid = median(c.map((x) => x.speed))
  const weak = c.filter((x) => x.speed < mid * 0.75)
  if (!busy && weak.length && weak.length <= 2) p.info('cpu:slowcore', `${list(weak.map((x) => `Core ${x.cpu}`))} ${weak.length === 1 ? 'is' : 'are'} much slower than the rest`, 'Something was holding it back during the test: driver work that always lands there, heat, or a setting that pins a program to it.', { rare: true, evidence: c.map((x) => `Thread ${x.cpu}: ${Math.round((x.speed / mid) * 100)}% of the usual speed`) })
  if (!busy && max > 3000) p.info('cpu:stall', `A core froze for ${(max / 1000).toFixed(1)} ms during the test`, 'Nothing else was busy, so a driver or the motherboard\'s own firmware took the core away. Motherboard tools for fans, lighting and monitoring often do this.', { rare: true, evidence: c.filter((x) => x.max > 1000).map((x) => `Thread ${x.cpu}: longest pause ${(x.max / 1000).toFixed(1)} ms`) })
  return {
    items: p.items, checks: p.checks,
    measures: [{ id: 'stall', label: 'Longest pause on any core', value: max >= 1000 ? `${(max / 1000).toFixed(1)} ms` : `${Math.round(max)} µs`, normal: 'under 1 ms', status: busy ? 'ok' : max > 3000 ? 'warn' : max > 1000 ? 'info' : 'ok' }]
  }
}

export function judgeMemory(line: string, ctx: JudgeContext, sticks: { speed: number; type: number }[], busy: string | null): Out {
  const m = new Judge(ctx, 'memory')
  m.looked(3)
  const [bad, checked, bw, ns] = line.split('\t').map(Number)
  if (bad > 0) {
    m.warn('memory:bad', 'Your memory returned wrong data', `Tachyon wrote known patterns to part of your memory and read them back, and ${bad.toLocaleString('en-US')} came back different. This causes crashes in anything, and slowly damages files.`, {
      urgent: true, rare: true, evidence: [`${bad} wrong values in ${checked.toFixed(0)} GB checked`], steps: ['Turn off EXPO or XMP in the BIOS and scan again.', 'If it is clean now, use the profile one speed step lower.', 'If it still fails, test one stick at a time to find the bad one, and return the kit.']
    })
  } else m.ok('memory:bad', 'Memory returns what was written to it', `${checked.toFixed(0)} GB of patterns written and read back without one error. A full test takes hours, so this finds clear faults, not rare ones.`)
  const speed = Math.min(...arr(sticks).map((s) => s.speed).filter(Boolean))
  const ddr5 = arr(sticks)[0]?.type === 34
  const oneChannel = Number.isFinite(speed) ? (speed * 8) / 1000 : 0
  const slow = !busy && oneChannel > 0 && arr(sticks).length > 1 && bw < oneChannel * 0.8
  if (slow) m.warn('memory:slow', 'Memory is far slower than its settings promise', `At ${speed} MT/s even one channel should move about ${oneChannel.toFixed(0)} GB a second. This PC measured ${bw.toFixed(0)}. The sticks may be on one channel, or their timings are wrong.`, { rare: true, evidence: [`${bw.toFixed(1)} GB/s measured`, `${ns.toFixed(0)} ns to reach a random spot`] })
  return {
    items: m.items, checks: m.checks,
    measures: [
      { id: 'membw', label: 'Memory speed', value: `${bw.toFixed(0)} GB/s`, normal: oneChannel ? `over ${Math.round(oneChannel * 0.9)} GB/s here` : 'over 30 GB/s', status: slow ? 'warn' : 'ok' },
      { id: 'memns', label: 'Memory delay', value: `${ns.toFixed(0)} ns`, normal: ddr5 ? 'under 110 ns' : 'under 100 ns', status: !busy && ns > (ddr5 ? 130 : 120) ? 'info' : 'ok' }
    ]
  }
}

export function judgeDrive(line: string, ctx: JudgeContext, ssd: boolean, busy: string | null): Out {
  const s = new Judge(ctx, 'storage')
  if (line.startsWith('err')) return { items: [], checks: 0, measures: [] }
  s.looked(2)
  const [reads, avg, p99, worst] = line.split('\t').map(Number)
  const bad = ssd && !busy && (p99 > 3000 || worst > 100_000)
  if (bad) s.warn('disk:slow', `The Windows drive sometimes takes ${worst >= 1000 ? `${(worst / 1000).toFixed(0)} ms` : `${worst.toFixed(0)} µs`} to answer`, 'Small reads from an SSD should take a tenth of a millisecond. When some take this long, games that load while you play hitch. A nearly full or overheating drive, old firmware, or antivirus scanning every read are the usual reasons.', { rare: true, evidence: [`${reads.toLocaleString('en-US')} small reads: ${avg.toFixed(0)} µs on average, slowest hundredth ${p99.toFixed(0)} µs, worst ${worst.toFixed(0)} µs`] })
  return { items: s.items, checks: s.checks, measures: [{ id: 'disk', label: 'Drive answers in', value: avg >= 1000 ? `${(avg / 1000).toFixed(1)} ms` : `${avg.toFixed(0)} µs`, normal: ssd ? 'under 200 µs' : 'under 15 ms', status: bad ? 'warn' : ssd && !busy && avg > 400 ? 'info' : 'ok' }] }
}
