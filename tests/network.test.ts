// Network and debloat logic that runs anywhere: no PowerShell, no Windows.
import { createServer, type AddressInfo } from 'node:net'
import { describe, expect, it } from 'vitest'
import { grade, isPrivateIp, median, pingStats, readTrace } from '../src/shared/netstats'
import { DNS_PROVIDERS, parseTarget, REGIONS, tcpPing } from '../src/main/network'
import { BLOAT_APPS, protectedHits } from '../src/main/debloat'
import { DEBLOAT_TWEAKS, NETWORK_TWEAKS } from '../src/shared/catalog-meta'
import { TWEAKS } from '../src/main/tweaks/catalog'

describe('ping statistics', () => {
  it('summarizes samples with loss and jitter', () => {
    const s = pingStats([10, 12, null, 11, 15])
    expect(s).toEqual({ sent: 5, received: 4, loss: 20, min: 10, max: 15, avg: 12, jitter: 2.3 })
  })
  it('handles no answers and a single answer', () => {
    expect(pingStats([null, null])).toEqual({ sent: 2, received: 0, loss: 100 })
    expect(pingStats([])).toEqual({ sent: 0, received: 0, loss: 0 })
    expect(pingStats([20]).jitter).toBe(0)
  })
  it('takes the median', () => {
    expect(median([5, 1, 3])).toBe(3)
    expect(median([4, 1, 3, 2])).toBe(2.5)
    expect(median([])).toBeUndefined()
  })
  it('grades on the worst of ping, jitter and loss', () => {
    expect(grade(pingStats([12, 13, 12, 14]))).toBe('great')
    expect(grade({ sent: 10, received: 10, loss: 0, avg: 20, jitter: 30 })).toBe('poor')
    expect(grade({ sent: 100, received: 97, loss: 3, avg: 20, jitter: 1 })).toBe('fair')
    expect(grade(pingStats([null]))).toBe('poor')
  })
})

describe('addresses and targets', () => {
  it('recognizes private, carrier and public addresses', () => {
    for (const ip of ['10.0.0.1', '192.168.1.1', '172.20.3.4', '100.64.0.1', '127.0.0.1', '169.254.1.1', 'fe80::1', 'fd00::5']) expect(isPrivateIp(ip), ip).toBe(true)
    for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '52.94.28.10', '2606:4700::1111', 'not-an-ip']) expect(isPrivateIp(ip), ip).toBe(false)
  })
  it('parses hosts, ports and IPv6', () => {
    expect(parseTarget('example.com')).toEqual({ host: 'example.com', port: 443 })
    expect(parseTarget(' eu.battle.net:1119 ')).toEqual({ host: 'eu.battle.net', port: 1119 })
    expect(parseTarget('[2606:4700::1111]:53')).toEqual({ host: '2606:4700::1111', port: 53 })
    expect(parseTarget('2606:4700::1111')).toEqual({ host: '2606:4700::1111', port: 443 })
    expect(() => parseTarget('')).toThrow()
    expect(() => parseTarget('host:99999')).toThrow()
    expect(() => parseTarget('bad host; rm -rf')).toThrow()
  })
  it('finds the hop where delay is added', () => {
    const f = readTrace([
      { hop: 1, address: '192.168.1.1', times: [2, 3], private: true },
      { hop: 2, times: [], private: false },
      { hop: 3, address: '62.30.16.1', times: [9, 10], private: false },
      { hop: 4, address: '195.66.224.32', times: [41, 43], private: false },
      { hop: 5, address: '52.95.61.17', times: [42], private: false }
    ])
    expect(f).toEqual({ local: 2.5, total: 42, jump: { from: 3, to: 4, added: 32 } })
  })
})

describe('TCP probe', () => {
  it('times a handshake with a listening server and with a closed port', async () => {
    const server = createServer((s) => s.destroy())
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const port = (server.address() as AddressInfo).port
    const open = await tcpPing('127.0.0.1', port)
    server.close()
    await new Promise((r) => setTimeout(r, 50))
    const closed = await tcpPing('127.0.0.1', port)
    expect(open).not.toBeNull()
    expect(open!).toBeLessThan(100)
    // A refused connection is still a round trip.
    expect(closed).not.toBeNull()
  })
})

describe('lists', () => {
  it('regions and DNS providers are unique and well formed', () => {
    expect(new Set(REGIONS.map((r) => r.id)).size).toBe(REGIONS.length)
    for (const r of REGIONS) expect(() => parseTarget(r.host), r.id).not.toThrow()
    for (const p of DNS_PROVIDERS) expect(p.servers.some((s) => !s.includes(':')), p.id).toBe(true)
  })
  it('never offers to remove anything games or Windows depend on', () => {
    expect(new Set(BLOAT_APPS.map((a) => a.id)).size).toBe(BLOAT_APPS.length)
    for (const a of BLOAT_APPS) {
      expect(protectedHits(a.match), a.id).toEqual([])
      expect(a.match.length > 0 || a.own, a.id).toBeTruthy()
      for (const m of a.match) expect(m, a.id).not.toBe('*')
      if (!a.recommended) expect(a.caution || a.description, a.id).toBeTruthy()
    }
    // Removing these takes something away that games or everyday use rely on, so each one says what.
    for (const id of ['edge', 'onedrive', 'xboxsignin', 'xboxapp', 'widgets']) {
      const a = BLOAT_APPS.find((x) => x.id === id)!
      expect(a.recommended, id).toBe(false)
      expect(a.caution?.length ?? 0, id).toBeGreaterThan(60)
    }
    // The desktop itself is made of packages with almost the same name as Widgets.
    expect(protectedHits(['MicrosoftWindows.Client.CBS', 'MicrosoftWindows.Client.*'])).toHaveLength(2)
    expect(protectedHits(['Microsoft.WindowsStore', 'Microsoft.VCLibs.140.00', 'Microsoft.Xbox*', 'Microsoft.BingNews'])).toEqual([
      'Microsoft.WindowsStore',
      'Microsoft.VCLibs.140.00',
      'Microsoft.Xbox*'
    ])
  })
  it('page lists only name real changes', () => {
    const ids = new Set(TWEAKS.map((t) => t.id))
    for (const id of [...DEBLOAT_TWEAKS, ...NETWORK_TWEAKS]) expect(ids.has(id), id).toBe(true)
  })
})
