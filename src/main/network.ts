// Connection tools: region latency scan, live ping monitor, route trace, DNS benchmark and the
// connections a running game has open.
//
// Paid "game VPNs" lower ping mainly by sending your traffic through their own servers, over a
// route that is shorter than the one your ISP picks. That needs a server network and cannot be done
// from your PC alone. What can be done locally is here: measuring where the delay comes from (your
// Wi-Fi, your ISP or the long haul), picking the fastest DNS, and the adapter and TCP/IP changes
// in the Network category of Optimize.
import { connect } from 'node:net'
import { request } from 'node:https'
import { randomBytes } from 'node:crypto'
import { promises as dnsp, lookup } from 'node:dns'
import { EventEmitter } from 'node:events'
import type { BloatTestPhase, BloatTestResult, ConnectionInfo, DnsProvider, DnsResult, GameConnection, MonitorSample, NetRegion, PingSamples, RegionResult, TraceResult } from '@shared/types'
import { gradeBloat, isPrivateIp, median, pingStats } from '@shared/netstats'
import { ps, psq } from './ps'

/**
 * Stand-ins for game server regions. Most game servers drop pings, but the big games host in or
 * next to these cloud regions, so the time to them tracks the time to a match in that region.
 */
export const REGIONS: NetRegion[] = [
  { id: 'us-east', title: 'US East', area: 'Virginia', host: 'dynamodb.us-east-1.amazonaws.com' },
  { id: 'us-central', title: 'US Central', area: 'Ohio', host: 'dynamodb.us-east-2.amazonaws.com' },
  { id: 'us-west', title: 'US West', area: 'Oregon', host: 'dynamodb.us-west-2.amazonaws.com' },
  { id: 'us-southwest', title: 'US Southwest', area: 'California', host: 'dynamodb.us-west-1.amazonaws.com' },
  { id: 'ca', title: 'Canada', area: 'Montreal', host: 'dynamodb.ca-central-1.amazonaws.com' },
  { id: 'br', title: 'Brazil', area: 'São Paulo', host: 'dynamodb.sa-east-1.amazonaws.com' },
  { id: 'eu-west', title: 'EU West', area: 'Ireland', host: 'dynamodb.eu-west-1.amazonaws.com' },
  { id: 'uk', title: 'United Kingdom', area: 'London', host: 'dynamodb.eu-west-2.amazonaws.com' },
  { id: 'eu-fr', title: 'EU France', area: 'Paris', host: 'dynamodb.eu-west-3.amazonaws.com' },
  { id: 'eu-central', title: 'EU Central', area: 'Frankfurt', host: 'dynamodb.eu-central-1.amazonaws.com' },
  { id: 'eu-north', title: 'EU North', area: 'Stockholm', host: 'dynamodb.eu-north-1.amazonaws.com' },
  { id: 'me', title: 'Middle East', area: 'UAE', host: 'dynamodb.me-central-1.amazonaws.com' },
  { id: 'za', title: 'South Africa', area: 'Cape Town', host: 'dynamodb.af-south-1.amazonaws.com' },
  { id: 'in', title: 'India', area: 'Mumbai', host: 'dynamodb.ap-south-1.amazonaws.com' },
  { id: 'sg', title: 'Southeast Asia', area: 'Singapore', host: 'dynamodb.ap-southeast-1.amazonaws.com' },
  { id: 'jp', title: 'Japan', area: 'Tokyo', host: 'dynamodb.ap-northeast-1.amazonaws.com' },
  { id: 'kr', title: 'Korea', area: 'Seoul', host: 'dynamodb.ap-northeast-2.amazonaws.com' },
  { id: 'hk', title: 'Hong Kong', area: 'Hong Kong', host: 'dynamodb.ap-east-1.amazonaws.com' },
  { id: 'au', title: 'Oceania', area: 'Sydney', host: 'dynamodb.ap-southeast-2.amazonaws.com' }
]

export const DNS_PROVIDERS: DnsProvider[] = [
  { id: 'cloudflare', title: 'Cloudflare', servers: ['1.1.1.1', '1.0.0.1', '2606:4700:4700::1111', '2606:4700:4700::1001'] },
  { id: 'google', title: 'Google', servers: ['8.8.8.8', '8.8.4.4', '2001:4860:4860::8888', '2001:4860:4860::8844'] },
  { id: 'quad9', title: 'Quad9', servers: ['9.9.9.9', '149.112.112.112', '2620:fe::fe', '2620:fe::9'] },
  { id: 'opendns', title: 'OpenDNS', servers: ['208.67.222.222', '208.67.220.220', '2620:119:35::35', '2620:119:53::53'] },
  { id: 'cloudflare-malware', title: 'Cloudflare, malware filter', servers: ['1.1.1.2', '1.0.0.2', '2606:4700:4700::1112', '2606:4700:4700::1002'], blocks: 'malware and scam sites' },
  { id: 'cloudflare-family', title: 'Cloudflare, family filter', servers: ['1.1.1.3', '1.0.0.3', '2606:4700:4700::1113', '2606:4700:4700::1003'], blocks: 'malware, scam and adult sites' },
  { id: 'adguard', title: 'AdGuard, ad filter', servers: ['94.140.14.14', '94.140.15.15', '2a10:50c0::ad1:ff', '2a10:50c0::ad2:ff'], blocks: 'ads and trackers. Some games and apps need those to load' },
  { id: 'adguard-family', title: 'AdGuard, family filter', servers: ['94.140.14.15', '94.140.15.16', '2a10:50c0::bad1:ff', '2a10:50c0::bad2:ff'], blocks: 'ads, trackers and adult sites. Some games and apps need those to load' }
]

/** Domains games and their launchers look up all the time. */
const DNS_TEST_NAMES = [
  'steampowered.com',
  'riotgames.com',
  'epicgames.com',
  'battle.net',
  'ea.com',
  'xboxlive.com',
  'playstation.com',
  'discord.com',
  'twitch.tv',
  'ubisoft.com'
]

/** Splits "host", "host:port", "[v6]:port" or a bare IPv6 address. */
export function parseTarget(input: string): { host: string; port: number } {
  const s = input.trim()
  if (!s) throw new Error('Enter a server name or address')
  let host = s
  let port = 443
  const v6 = /^\[([0-9a-f:.]+)\](?::(\d+))?$/i.exec(s)
  if (v6) {
    host = v6[1]
    if (v6[2]) port = Number(v6[2])
  } else if ((s.match(/:/g) ?? []).length === 1) {
    const [h, p] = s.split(':')
    host = h
    port = Number(p)
  }
  if (!/^[a-z0-9.\-:]+$/i.test(host) || host.length > 253) throw new Error('That does not look like a server name or address')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('The port must be a number from 1 to 65535')
  return { host, port }
}

function resolve(host: string): Promise<string> {
  return new Promise((res, rej) => lookup(host, { family: 0 }, (err, address) => (err ? rej(new Error(`Could not find ${host}`)) : res(address))))
}

/**
 * Time for one TCP handshake (SYN out, SYN-ACK or RST back), which is one network round trip.
 * Works against servers that drop ICMP pings, and needs no administrator rights.
 */
export function tcpPing(address: string, port: number, timeoutMs = 2000): Promise<number | null> {
  return new Promise((done) => {
    const t0 = process.hrtime.bigint()
    const elapsed = (): number => Number(process.hrtime.bigint() - t0) / 1e6
    const sock = connect({ host: address, port })
    let settled = false
    const finish = (v: number | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      sock.destroy()
      done(v)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    sock.once('connect', () => finish(elapsed()))
    // A refused connection still means the server answered, so it is a valid round trip.
    sock.once('error', (e: NodeJS.ErrnoException) => finish(e.code === 'ECONNREFUSED' ? elapsed() : null))
  })
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export async function probe(target: string, count: number, gapMs = 150): Promise<PingSamples> {
  const { host, port } = parseTarget(target)
  const address = await resolve(host)
  const out: PingSamples = []
  for (let i = 0; i < count; i++) {
    out.push(await tcpPing(address, port))
    if (i < count - 1) await wait(gapMs)
  }
  return out
}

export async function scanRegions(count = 5): Promise<RegionResult[]> {
  const results = await Promise.all(
    REGIONS.map(async (r) => {
      try {
        // The first handshake can include the route warming up; it is dropped.
        const samples = await probe(r.host, count + 1)
        return { id: r.id, ...pingStats(samples.slice(1)) }
      } catch {
        return { id: r.id, ...pingStats(Array(count).fill(null)) }
      }
    })
  )
  return results.sort((a, b) => (a.avg ?? Infinity) - (b.avg ?? Infinity))
}

/* ---------------- Bufferbloat ---------------- */

const SPEED_HOST = 'speed.cloudflare.com'

/**
 * Saturates the connection in one direction with four streams to Cloudflare's public speed test
 * endpoint and returns how many bytes moved. Stops when `until` resolves.
 */
function saturate(direction: 'down' | 'up', until: Promise<void>): Promise<number> {
  let bytes = 0
  let stopped = false
  const reqs: ReturnType<typeof request>[] = []
  const chunk = randomBytes(64 * 1024)
  const stream = (): void => {
    if (stopped) return
    const req =
      direction === 'down'
        ? // Cloudflare refuses requests for 100 MB or more, so each stream asks for less and repeats.
          request({ host: SPEED_HOST, path: '/__down?bytes=90000000', method: 'GET' }, (res) => {
            if (res.statusCode !== 200) return void res.resume()
            res.on('data', (d: Buffer) => (bytes += d.length))
            res.on('end', () => stream())
            res.on('error', () => undefined)
          })
        : request({ host: SPEED_HOST, path: '/__up', method: 'POST', headers: { 'Content-Type': 'application/octet-stream' } }, (res) => res.resume())
    req.on('error', () => undefined)
    reqs.push(req)
    if (direction === 'down') req.end()
    else {
      let sent = 0
      const pump = (): void => {
        if (stopped || sent > 200 * 1024 * 1024) return void req.end()
        req.write(chunk, () => {
          bytes += chunk.length
          sent += chunk.length
          pump()
        })
      }
      pump()
    }
  }
  for (let i = 0; i < 4; i++) stream()
  return until.then(() => {
    stopped = true
    for (const r of reqs) r.destroy()
    return bytes
  })
}

async function pingFor(address: string, ms: number, everyMs: number, skipMs = 0): Promise<PingSamples> {
  const out: PingSamples = []
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    const s = await tcpPing(address, 443, 1500)
    if (Date.now() - t0 >= skipMs) out.push(s)
    await wait(everyMs)
  }
  return out
}

/** Ping at rest, then while downloading, then while uploading. Takes about 20 seconds. */
export async function bufferbloatTest(phaseMs = 8000): Promise<BloatTestResult> {
  const address = await resolve(SPEED_HOST)
  const idle = pingStats(await pingFor(address, 3000, 150))
  const phase = async (direction: 'down' | 'up'): Promise<BloatTestPhase> => {
    let done!: () => void
    const until = new Promise<void>((r) => (done = r))
    const bytesP = saturate(direction, until)
    // The first moments are the connection ramping up, so they are not counted.
    const samples = await pingFor(address, phaseMs, 200, 1500)
    done()
    const bytes = await bytesP
    const mbps = bytes > 0 ? Math.round(((bytes * 8) / (phaseMs / 1000) / 1e6) * 10) / 10 : undefined
    return { ...pingStats(samples), mbps }
  }
  const download = await phase('down')
  const upload = await phase('up')
  const deltas = [download.avg, upload.avg].filter((x): x is number => x !== undefined).map((x) => x - (idle.avg ?? x))
  const added = idle.avg !== undefined && deltas.length ? Math.max(0, Math.round(Math.max(...deltas) * 10) / 10) : undefined
  return { idle, download, upload, added, grade: gradeBloat(added) }
}

/* ---------------- Live monitor ---------------- */

export class PingMonitor extends EventEmitter {
  private target: string | null = null
  private timer: NodeJS.Timeout | null = null
  private gen = 0

  current(): string | null {
    return this.target
  }

  async start(target: string): Promise<void> {
    const { host, port } = parseTarget(target)
    const address = await resolve(host)
    this.stop()
    const gen = ++this.gen
    this.target = target
    const tick = async (): Promise<void> => {
      if (gen !== this.gen) return
      const ms = await tcpPing(address, port, 1500)
      if (gen !== this.gen) return
      const s: MonitorSample = { target, at: Date.now(), ms }
      this.emit('sample', s)
      this.timer = setTimeout(() => void tick(), 1000)
    }
    void tick()
  }

  stop(): void {
    this.gen++
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.target = null
  }
}

/** PowerShell behind the tools above, exported so the tests can parse every script. */
export const PS = {
  trace: (host: string, maxHops: number): string =>
    String.raw`
    $target = ${psq(host)}
    $ip = $null
    try { $ip = @([Net.Dns]::GetHostAddresses($target) | Where-Object { $_.AddressFamily -eq 'InterNetwork' })[0] } catch {}
    if ($null -eq $ip) { throw "Could not find an IPv4 address for $target" }
    $ping = New-Object Net.NetworkInformation.Ping
    $buf = New-Object byte[] 32
    $hops = @()
    $reached = $false
    $silent = 0
    for ($ttl = 1; $ttl -le ${maxHops}; $ttl++) {
      $opt = New-Object Net.NetworkInformation.PingOptions($ttl, $true)
      $addr = $null
      $times = @()
      for ($i = 0; $i -lt 3; $i++) {
        $sw = [Diagnostics.Stopwatch]::StartNew()
        $rep = $null
        try { $rep = $ping.Send($ip, 900, $buf, $opt) } catch {}
        $sw.Stop()
        if ($rep -and ($rep.Status -eq 'TtlExpired' -or $rep.Status -eq 'Success')) {
          $addr = $rep.Address.ToString()
          # RoundtripTime is 0 for TTL-expired replies, so the stopwatch is the measure here.
          $times += [math]::Round($sw.Elapsed.TotalMilliseconds, 1)
          if ($rep.Status -eq 'Success') { $reached = $true }
        }
      }
      $hops += ,@{ hop = $ttl; address = $addr; times = $times }
      if ($reached) { break }
      if ($times.Count -eq 0) { $silent++ } else { $silent = 0 }
      if ($silent -ge 5) { break }
    }
    $ping.Dispose()
    return @{ address = $ip.ToString(); reached = $reached; hops = $hops }`,
  currentDns: String.raw`
    $a = Get-PrimaryAdapter
    if (-not $a) { return ,@() }
    # One entry per address family; reading ServerAddresses straight off the pair loses IPv4.
    $out = @()
    foreach ($r in @(Get-DnsClientServerAddress -InterfaceIndex $a.InterfaceIndex -ErrorAction SilentlyContinue)) { $out += @($r.ServerAddresses) }
    return ,@($out | Where-Object { $_ } | Select-Object -Unique)`,
  connection: 'return Get-ConnectionInfo',
  /** Changes whenever Windows starts routing through a different adapter. */
  primaryId: String.raw`$a = Get-PrimaryAdapter; if ($a) { return "$($a.InterfaceGuid)" } else { return '' }`,
  setDns: (servers: string[]): string =>
    String.raw`
    $a = Get-PrimaryAdapter
    if (-not $a) { throw 'No connected network adapter found' }
    $g = $a.InterfaceGuid
    $v4 = Read-Reg "HKLM\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces\$g" 'NameServer'
    $v6 = Read-Reg "HKLM\SYSTEM\CurrentControlSet\Services\Tcpip6\Parameters\Interfaces\$g" 'NameServer'
    $saved = @(@{ index = $a.InterfaceIndex; v4 = $(if ($v4.exists) { [string]$v4.value } else { '' }); v6 = $(if ($v6.exists) { [string]$v6.value } else { '' }) })
    Set-DnsClientServerAddress -InterfaceIndex $a.InterfaceIndex -ServerAddresses ${psq(servers)} -ErrorAction Stop
    Clear-DnsClientCache -ErrorAction SilentlyContinue
    return @{ items = $saved }`,
  restoreDns: (backup: DnsBackup | undefined): string =>
    String.raw`
    $State = ${backup ? psq(backup) : '$null'}
    $items = @()
    if ($null -ne $State) { $items = @($State.items) }
    else { $a = Get-PrimaryAdapter; if ($a) { $items = @(@{ index = $a.InterfaceIndex; v4 = ''; v6 = '' }) } }
    foreach ($i in $items) {
      $list = @(([string]$i.v4 + ',' + [string]$i.v6) -split '[,\s]+' | Where-Object { $_ })
      if ($list.Count -eq 0) { Set-DnsClientServerAddress -InterfaceIndex $i.index -ResetServerAddresses -ErrorAction SilentlyContinue }
      else { Set-DnsClientServerAddress -InterfaceIndex $i.index -ServerAddresses $list -ErrorAction SilentlyContinue }
    }
    Clear-DnsClientCache -ErrorAction SilentlyContinue
    return $true`,
  connections: (pid: number): string =>
    String.raw`
    $out = @()
    foreach ($c in @(Get-NetTCPConnection -OwningProcess ${Math.trunc(pid)} -State Established -ErrorAction SilentlyContinue)) {
      $out += @{ a = [string]$c.RemoteAddress; p = [int]$c.RemotePort }
    }
    return ,$out`
}

/* ---------------- Route trace ---------------- */

export async function traceRoute(target: string, maxHops = 24): Promise<TraceResult> {
  const { host } = parseTarget(target)
  const r = await ps.run<{ address: string; reached: boolean; hops: { hop: number; address?: string; times: number[] | number | null }[] | null }>(
    PS.trace(host, maxHops),
    180_000
  )
  const hops = (r?.hops ?? []).map((h) => {
    const times = Array.isArray(h.times) ? h.times : typeof h.times === 'number' ? [h.times] : []
    return { hop: h.hop, address: h.address ?? undefined, times, private: !!h.address && isPrivateIp(h.address) }
  })
  // Trailing hops that never answered add nothing but noise.
  while (hops.length && !hops[hops.length - 1].times.length) hops.pop()
  return { target: host, address: r?.address ?? '', reached: !!r?.reached, hops }
}

/* ---------------- DNS ---------------- */

async function timeLookups(servers: string[]): Promise<{ times: number[]; failed: number }> {
  const res = new dnsp.Resolver({ timeout: 1500, tries: 1 })
  res.setServers(servers)
  const times: number[] = []
  let failed = 0
  // Twice per name: the first lookup may make the resolver fetch it, the second shows its cache.
  for (const name of [...DNS_TEST_NAMES, ...DNS_TEST_NAMES]) {
    const t0 = process.hrtime.bigint()
    try {
      await res.resolve4(name)
      times.push(Number(process.hrtime.bigint() - t0) / 1e6)
    } catch {
      failed++
    }
  }
  return { times, failed }
}

export async function benchmarkDns(currentServers: string[]): Promise<DnsResult[]> {
  const total = DNS_TEST_NAMES.length * 2
  const list: { id: string; title: string; servers: string[]; blocks?: string; current?: boolean }[] = DNS_PROVIDERS.map((p) => ({ ...p }))
  const mine = currentServers.filter((s) => !DNS_PROVIDERS.some((p) => p.servers.includes(s)))
  if (mine.length) list.unshift({ id: 'current', title: 'Your current DNS', servers: mine, current: true })
  else {
    const same = DNS_PROVIDERS.find((p) => currentServers.some((s) => p.servers.includes(s)))
    if (same) list.find((x) => x.id === same.id)!.current = true
  }
  const out = await Promise.all(
    list.map(async (p) => {
      const ipv4 = p.servers.filter((s) => !s.includes(':')).slice(0, 1)
      const { times, failed } = await timeLookups(ipv4.length ? ipv4 : p.servers.slice(0, 1))
      const m = median(times)
      return { ...p, median: m === undefined ? undefined : Math.round(m * 10) / 10, failed, total }
    })
  )
  return out.sort((a, b) => (a.median ?? Infinity) - (b.median ?? Infinity))
}

/** DNS servers the connected adapters use now, in order. */
export async function currentDnsServers(): Promise<string[]> {
  const r = await ps.run<string[] | string | null>(PS.currentDns)
  return Array.isArray(r) ? r : r ? [r] : []
}

export async function connectionInfo(): Promise<ConnectionInfo> {
  return ps.run<ConnectionInfo>(PS.connection, 30_000)
}

export async function primaryAdapterId(): Promise<string> {
  return (await ps.run<string>(PS.primaryId, 30_000)) ?? ''
}

export interface DnsBackup {
  items: { index: number; v4: string; v6: string }[]
}

/** Points connected adapters at a provider. Returns what was there before, for restoreDns. */
export async function setDns(servers: string[]): Promise<DnsBackup> {
  return ps.run<DnsBackup>(PS.setDns(servers))
}

export async function restoreDns(backup: DnsBackup | undefined): Promise<void> {
  await ps.run(PS.restoreDns(backup))
}

/* ---------------- Game connections ---------------- */

/**
 * Internet TCP connections a process has open. Many games play over UDP, which Windows does not
 * pair with a remote address, so this finds the game's login, chat and matchmaking servers more
 * often than the match server itself. They are usually in the same region.
 */
export async function connectionsOf(pid: number, exe: string): Promise<GameConnection[]> {
  const r = await ps.run<{ a: string; p: number }[] | { a: string; p: number } | null>(PS.connections(pid))
  const list = Array.isArray(r) ? r : r ? [r] : []
  const seen = new Set<string>()
  const out: GameConnection[] = []
  for (const c of list) {
    const key = `${c.a}:${c.p}`
    if (seen.has(key) || isPrivateIp(c.a) || c.a === '0.0.0.0' || c.a === '::') continue
    seen.add(key)
    out.push({ address: c.a, port: c.p, exe })
  }
  return out
}
