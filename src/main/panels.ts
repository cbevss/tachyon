// Opens Windows' own settings windows. The interface only sends an id; what it starts is decided here.
import { spawn } from 'node:child_process'
import { join } from 'node:path'

const root = process.env.SystemRoot ?? 'C:\\Windows'
const sys = (file: string): string => join(root, 'System32', file)
const cpl = (file: string): [string, string[]] => [sys('control.exe'), [file]]
const msc = (file: string): [string, string[]] => [sys('mmc.exe'), [sys(file)]]

export const PANEL_COMMANDS: Record<string, [string, string[]]> = {
  control: [sys('control.exe'), []],
  computer: msc('compmgmt.msc'),
  devices: msc('devmgmt.msc'),
  services: msc('services.msc'),
  system: cpl('sysdm.cpl'),
  power: cpl('powercfg.cpl'),
  sound: cpl('mmsys.cpl'),
  mouse: cpl('main.cpl'),
  network: cpl('ncpa.cpl'),
  firewall: cpl('firewall.cpl'),
  security: cpl('wscui.cpl'),
  programs: cpl('appwiz.cpl'),
  features: [sys('OptionalFeatures.exe'), []],
  printers: [join(root, 'explorer.exe'), ['shell:::{A8A91A66-3A7D-4424-8D24-04E180695C7A}']],
  region: cpl('intl.cpl'),
  time: cpl('timedate.cpl'),
  users: [sys('netplwiz.exe'), []],
  restore: [sys('rstrui.exe'), []]
}

export function openPanel(id: string): Promise<void> {
  const cmd = Object.prototype.hasOwnProperty.call(PANEL_COMMANDS, id) ? PANEL_COMMANDS[id] : undefined
  if (!cmd) return Promise.reject(new Error('Unknown window'))
  return new Promise((done, fail) => {
    const p = spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' })
    p.once('error', () => fail(new Error('Windows could not open it on this PC')))
    p.once('spawn', () => {
      p.unref()
      done()
    })
  })
}
