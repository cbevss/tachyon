// Checks that need the internet rather than Windows: do the DNS servers answer, does IPv6 work, is the clock right.
import { createSocket } from 'node:dgram'
import { connect } from 'node:net'
import { Resolver } from 'node:dns/promises'
import { tcpPing } from '../network'
import type { NetworkRaw, OnlineRaw } from './judge-windows'

async function asksDns(server: string): Promise<OnlineRaw['dns'][number]> {
  for (let i = 0; i < 2; i++) {
    const r = new Resolver({ timeout: 1500, tries: 1 })
    try {
      r.setServers([server])
      const t = performance.now()
      await r.resolve4('www.microsoft.com')
      return { server, ok: true, ms: Math.round(performance.now() - t) }
    } catch (e) {
      // An answer that says "no" is still an answer: the server is alive.
      if (['ENOTFOUND', 'ENODATA', 'EREFUSED', 'ESERVFAIL'].includes((e as NodeJS.ErrnoException).code ?? '')) return { server, ok: true, ms: 0 }
    }
  }
  return { server, ok: false, ms: 0 }
}

const NTP_EPOCH = 2_208_988_800

/** How many milliseconds this PC's clock is behind an internet time server (negative when it is ahead). */
export function clockOffset(server: string, timeoutMs = 2000): Promise<number | null> {
  return new Promise((resolve) => {
    const s = createSocket('udp4')
    const done = (v: number | null): void => {
      clearTimeout(timer)
      try {
        s.close()
      } catch {
        /* already closed */
      }
      resolve(v)
    }
    const timer = setTimeout(() => done(null), timeoutMs)
    s.on('error', () => done(null))
    const sent = Date.now()
    s.on('message', (m) => {
      const got = Date.now()
      if (m.length < 48) return done(null)
      const at = (o: number): number => (m.readUInt32BE(o) - NTP_EPOCH) * 1000 + (m.readUInt32BE(o + 4) / 2 ** 32) * 1000
      if (!m.readUInt32BE(40)) return done(null)
      done(Math.round((at(32) - sent + (at(40) - got)) / 2))
    })
    const q = Buffer.alloc(48)
    q[0] = 0x23
    s.send(q, 123, server, (e) => e && done(null))
  })
}

async function clock(): Promise<number | null> {
  for (const server of ['time.windows.com', 'time.cloudflare.com', 'time.google.com']) {
    const v = await clockOffset(server)
    if (v !== null) return v
  }
  return null
}

/** The first address in a proxy setting, which can be "host:port" or "http=host:port;https=host:port". */
export function proxyAddress(server: string): { host: string; port: number } | null {
  const first = server.split(';')[0].replace(/^\w+=/, '').replace(/^\w+:\/\//, '')
  const m = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(first.trim())
  return m ? { host: m[1], port: Number(m[2]) } : null
}

/** Whether something accepts connections there. Unlike a ping, a refusal counts as no. */
function listens(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = connect({ host, port, timeout: 2000 })
    const done = (v: boolean): void => {
      s.destroy()
      resolve(v)
    }
    s.once('connect', () => done(true))
    s.once('timeout', () => done(false))
    s.once('error', () => done(false))
  })
}

export async function checkOnline(n: NetworkRaw): Promise<OnlineRaw> {
  const servers = Array.isArray(n.dns) ? n.dns.filter((d) => /^[\d.]+$|:/.test(d)).slice(0, 6) : []
  const proxy = n.proxy?.on ? proxyAddress(n.proxy.server) : null
  const v6 = async (): Promise<boolean | null> => (n.ipv6 ? (await Promise.all(['2606:4700:4700::1111', '2001:4860:4860::8888'].map((a) => tcpPing(a, 443, 2500)))).some((x) => x !== null) : null)
  const [dns, ipv6, clockOffMs, proxyAlive] = await Promise.all([Promise.all(servers.map(asksDns)), v6(), clock(), proxy ? listens(proxy.host, proxy.port) : null])
  return { dns, ipv6, clockOffMs, proxyAlive }
}
