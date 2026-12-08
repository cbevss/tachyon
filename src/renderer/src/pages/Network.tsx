import { useEffect, useMemo, useState } from 'react'
import { Activity, Play, Radar, Route, Square } from 'lucide-react'
import { NETWORK_TWEAKS } from '@shared/catalog-meta'
import { grade, pingStats, readTrace, type Grade } from '@shared/netstats'
import type { DnsResult, GameConnection, MonitorSample, NetRegion, NetworkState, RegionResult, TraceResult } from '@shared/types'
import { api, on } from '../bridge'
import { useApp } from '../state'
import { Button, Empty, PageHead, Section } from '../ui'
import { Spark } from '../components/Motion'
import { TweakList, useBulkToggle } from '../components/TweakList'

const GRADE: Record<Grade, string> = { great: 'Great', good: 'Good', fair: 'Playable', poor: 'Poor' }
const ms = (n: number | undefined): string => (n === undefined ? '–' : `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`)

export function NetworkPage(): React.JSX.Element {
  const { toast, tweaks, go } = useApp()
  const bulk = useBulkToggle()

  /* regions */
  const [regions, setRegions] = useState<NetRegion[]>([])
  const [scan, setScan] = useState<RegionResult[] | null>(null)
  const [scanning, setScanning] = useState(false)

  /* live monitor */
  const [target, setTarget] = useState('')
  const [watching, setWatching] = useState<string | null>(null)
  const [samples, setSamples] = useState<(number | null)[]>([])
  const [conns, setConns] = useState<GameConnection[] | null>(null)

  /* trace */
  const [trace, setTrace] = useState<TraceResult | null>(null)
  const [tracing, setTracing] = useState(false)

  /* dns */
  const [dns, setDns] = useState<DnsResult[] | null>(null)
  const [dnsBusy, setDnsBusy] = useState<string | null>(null)
  const [netState, setNetState] = useState<NetworkState>({})

  useEffect(() => {
    void api.netRegions().then(setRegions)
    void api.networkState().then(setNetState)
    const off = on<MonitorSample>('netmon', (s) => setSamples((l) => [...l, s.ms].slice(-120)))
    return () => {
      off()
      void api.stopMonitor()
    }
  }, [])

  const region = (id: string): NetRegion | undefined => regions.find((r) => r.id === id)
  const best = scan?.find((r) => r.avg !== undefined)
  const label = (t: string): string => {
    const r = regions.find((x) => x.host === t)
    return r ? `${r.title} (${r.area})` : t
  }

  const runScan = async (): Promise<void> => {
    setScanning(true)
    try {
      setScan(await api.scanRegions())
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setScanning(false)
    }
  }

  const watch = async (t: string): Promise<void> => {
    if (!t.trim()) return
    try {
      setSamples([])
      await api.startMonitor(t.trim())
      setTarget(t.trim())
      setWatching(t.trim())
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const stop = async (): Promise<void> => {
    await api.stopMonitor()
    setWatching(null)
  }

  const findGame = async (): Promise<void> => {
    try {
      const list = await api.gameConnections()
      setConns(list)
      if (!list.length) toast('No running game with internet connections found. Start a match, then try again.', 'info')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const runTrace = async (): Promise<void> => {
    const t = (target || (best && region(best.id)?.host) || '').trim()
    if (!t) return toast('Enter a server or pick a region first', 'info')
    setTracing(true)
    setTrace(null)
    try {
      setTrace(await api.traceRoute(t))
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setTracing(false)
    }
  }

  const benchDns = async (): Promise<void> => {
    setDnsBusy('bench')
    try {
      setDns(await api.dnsBenchmark())
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setDnsBusy(null)
    }
  }
  const useDns = async (r: DnsResult): Promise<void> => {
    setDnsBusy(r.id)
    try {
      setNetState(await api.useDns(r.id))
      toast(`Using ${r.title} DNS`)
      setDns((l) => l?.map((x) => ({ ...x, current: x.id === r.id })) ?? l)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setDnsBusy(null)
    }
  }
  const undoDns = async (): Promise<void> => {
    setDnsBusy('restore')
    try {
      setNetState(await api.restoreDns())
      toast('Your previous DNS is back')
      setDns(null)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setDnsBusy(null)
    }
  }

  const live = useMemo(() => pingStats(samples), [samples])
  const last = samples.length ? samples[samples.length - 1] : undefined
  const scale = Math.max(60, ...samples.filter((s): s is number => s !== null).map((s) => s * 1.25))
  const finding = trace ? readTrace(trace.hops) : null
  const netItems = tweaks.filter((t) => NETWORK_TWEAKS.includes(t.id) && t.id !== 'net.dns')

  return (
    <div className="network">
      <PageHead
        title="Network"
        lede="Find out where your ping comes from, keep an eye on it while you play, and cut the delay this PC adds."
        actions={
          <Button variant="primary" icon={<Radar size={15} />} busy={scanning} onClick={() => void runScan()}>
            Test game regions
          </Button>
        }
      />

      <Section title="Ping to game regions" aside={best && <span className="muted">Closest: {region(best.id)?.title}</span>}>
        {!scan ? (
          <Empty title={scanning ? 'Testing 19 regions…' : 'See which regions you can play on'}>
            Tachyon times a handshake with a cloud data center in each region, the same places most online games host their servers.
          </Empty>
        ) : (
          <ul className="rows net-regions">
            {scan.map((r) => {
              const g = grade(r)
              const info = region(r.id)
              return (
                <li key={r.id} className="row">
                  <div className="row-text">
                    <div className="row-title">{info?.title}</div>
                    <div className="row-help">{info?.area}</div>
                  </div>
                  <span className="net-bar" aria-hidden>
                    <i className={g} style={{ width: r.avg === undefined ? 0 : `${Math.min(100, (r.avg / 300) * 100)}%` }} />
                  </span>
                  <span className="net-num">{r.avg === undefined ? 'No answer' : ms(r.avg)}</span>
                  <span className="net-sub">{r.jitter !== undefined ? `±${ms(r.jitter)}` : ''}</span>
                  <span className={`tag grade ${g}`}>{GRADE[g]}</span>
                  {info && (
                    <Button variant="ghost" icon={<Activity size={14} />} onClick={() => void watch(info.host)}>
                      Watch
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      <Section title="Live connection" aside={watching && <span className="live-dot">Watching {label(watching)}</span>}>
        <div className="panel">
          <div className="toolbar">
            <label className="search grow">
              <input
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void watch(target)}
                placeholder="Server name or address, for example 185.25.182.1 or eu.battle.net:1119"
                aria-label="Server to watch"
              />
            </label>
            {watching ? (
              <Button icon={<Square size={13} />} onClick={() => void stop()}>
                Stop
              </Button>
            ) : (
              <Button variant="primary" icon={<Play size={14} />} disabled={!target.trim()} onClick={() => void watch(target)}>
                Watch
              </Button>
            )}
            <Button onClick={() => void findGame()}>Find my game’s servers</Button>
          </div>
          {conns && conns.length > 0 && (
            <div className="chips">
              {conns.slice(0, 8).map((c) => (
                <button type="button" key={`${c.address}:${c.port}`} className="chip" onClick={() => void watch(`${c.address.includes(':') ? `[${c.address}]` : c.address}:${c.port}`)}>
                  {c.address}:{c.port}
                </button>
              ))}
            </div>
          )}
          <div className="net-live">
            <div className="readout">
              <span className="r-label">Ping now</span>
              <span className="r-value">{last === undefined ? '–' : last === null ? 'Lost' : ms(last)}</span>
            </div>
            <div className="readout">
              <span className="r-label">Average</span>
              <span className="r-value">{ms(live.avg)}</span>
            </div>
            <div className="readout">
              <span className="r-label">Jitter</span>
              <span className="r-value">{ms(live.jitter)}</span>
            </div>
            <div className="readout">
              <span className="r-label">Packet loss</span>
              <span className="r-value">{live.sent ? `${live.loss}%` : '–'}</span>
            </div>
            <div className="readout">
              <span className="r-label">Feels</span>
              <span className="r-value">{live.received ? GRADE[grade(live)] : '–'}</span>
            </div>
          </div>
          <div className="net-graph">
            <Spark values={samples.map((s) => (s === null ? 100 : (s / scale) * 100))} />
          </div>
          <p className="muted small">One probe a second. Spikes that line up with downloads or streams on your network point at bufferbloat; spikes on their own usually point at Wi-Fi.</p>
        </div>
      </Section>

      <Section
        title="Route check"
        aside={
          <Button icon={<Route size={15} />} busy={tracing} onClick={() => void runTrace()}>
            Check the route
          </Button>
        }
      >
        {!trace ? (
          <Empty title={tracing ? 'Following the route, hop by hop…' : 'See where the delay is added'}>
            Traces the path to the server above (or your closest region) and times every router on the way, so you can tell your Wi-Fi from your ISP from the distance.
          </Empty>
        ) : (
          <div className="panel">
            {finding && (
              <div className="net-findings">
                {finding.local !== undefined && (
                  <p className={finding.local > 4 ? 'warn' : ''}>
                    Your router answers in {ms(finding.local)}.{' '}
                    {finding.local > 4 ? 'That is slow for a home network. A cable instead of Wi-Fi, or a less crowded Wi-Fi channel, usually fixes it.' : 'Your home network is not the problem.'}
                  </p>
                )}
                {finding.jump && finding.jump.added >= 8 ? (
                  <p>
                    The biggest jump is between hop {finding.jump.from} and hop {finding.jump.to}, which adds {ms(finding.jump.added)}.
                    {trace.hops.find((h) => h.hop === finding.jump!.to)?.private
                      ? ' That is still inside your ISP’s network, so it is worth reporting to them.'
                      : ' That is usually the distance to the server or a busy link between networks.'}
                  </p>
                ) : (
                  <p>No single hop adds much delay. The route itself is clean.</p>
                )}
                {!trace.reached && <p className="muted">The server itself does not answer traces, which is normal for game servers. The last hops still show the route.</p>}
              </div>
            )}
            <ol className="hops">
              {trace.hops.map((h) => (
                <li key={h.hop} className={finding?.jump && finding.jump.added >= 8 && finding.jump.to === h.hop ? 'jump' : ''}>
                  <span className="hop-n">{h.hop}</span>
                  <span className="hop-addr">{h.address ?? 'No answer'}</span>
                  <span className="hop-tag">{h.hop === 1 ? 'Your router' : h.private ? 'Home or ISP network' : ''}</span>
                  <span className="hop-ms">{h.times.length ? ms(Math.min(...h.times)) : '*'}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </Section>

      <Section
        title="DNS"
        aside={
          <>
            {netState.dnsProvider && (
              <Button busy={dnsBusy === 'restore'} onClick={() => void undoDns()}>
                Put my DNS back
              </Button>
            )}
            <Button busy={dnsBusy === 'bench'} onClick={() => void benchDns()}>
              Find the fastest DNS
            </Button>
          </>
        }
      >
        {!dns ? (
          <Empty title="DNS decides how fast games find their servers">
            Tachyon looks up game and launcher addresses through your current DNS and four public ones, then lets you switch to the fastest. Your previous DNS is saved and can be put back.
          </Empty>
        ) : (
          <ul className="rows">
            {dns.map((r, i) => (
              <li key={r.id} className="row">
                <div className="row-text">
                  <div className="row-title">
                    {r.title} {i === 0 && r.median !== undefined && <span className="tag accent">Fastest</span>} {r.current && <span className="tag">In use</span>}
                  </div>
                  <div className="row-help">{r.servers.filter((s) => !s.includes(':')).join(', ')}</div>
                </div>
                <span className="net-num">{r.median === undefined ? 'No answer' : ms(r.median)}</span>
                <span className="net-sub">{r.failed ? `${r.failed} of ${r.total} failed` : ''}</span>
                {r.id !== 'current' && !r.current && (
                  <Button variant="ghost" busy={dnsBusy === r.id} onClick={() => void useDns(r)}>
                    Use
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Connection changes"
        aside={
          <Button variant="ghost" onClick={() => void bulk(netItems, true, 'connection')}>
            Turn all on
          </Button>
        }
      >
        <TweakList ids={NETWORK_TWEAKS.filter((id) => id !== 'net.dns')} />
        <p className="muted small">
          For the games you play most, also turn on Network priority in{' '}
          <button type="button" className="link" onClick={() => go('games')}>
            Games
          </button>
          .
        </p>
      </Section>

      <p className="footnote">
        Paid game routing services lower ping by sending your traffic through their own servers on a shorter path than your ISP chooses. That needs their server network, so no app can
        do it from your PC alone. What Tachyon can do is show you where your delay comes from, choose the fastest DNS, stop Windows and your adapter from adding delay, and give game
        traffic priority on your own network.
      </p>
    </div>
  )
}
