import { useEffect, useMemo, useState } from 'react'
import { ScanSearch } from 'lucide-react'
import { CATEGORIES } from '@shared/catalog-meta'
import { pcTraits } from '@shared/advice'
import type { ScanState } from '@shared/types'
import { api, on as listen } from '../bridge'
import { Cone, type ConeSegment } from '../components/Cone'
import { ago, clock, fmtBytes, useApp } from '../state'
import { Button } from '../ui'
import { Num, Spark } from '../components/Motion'

export function Overview(): React.JSX.Element {
  const { tweaks, tweaksLoading, go, gm, setTweaks, confirm, stats, history, sys, activity, toast } = useApp()
  const [hot, setHot] = useState<string | null>(null)
  const [freeing, setFreeing] = useState(false)

  const segments = useMemo<ConeSegment[]>(
    () =>
      CATEGORIES.map((c) => {
        const list = tweaks.filter((t) => t.category === c.id && t.state !== 'unsupported')
        return { id: c.id, title: c.title, on: list.filter((t) => t.state === 'applied').length, total: list.length }
      }),
    [tweaks]
  )
  const on = segments.reduce((s, x) => s + x.on, 0)
  const total = segments.reduce((s, x) => s + x.total, 0)

  // Recommended is worked out per PC: see shared/advice.ts.
  const recLeft = tweaks.filter((t) => t.advice.level === 'recommended' && t.state !== 'applied' && t.state !== 'unsupported')

  // After an update, anything left is usually what that update added: say so, instead of looking held back.
  const recNew = recLeft.filter((t) => t.isNew).length

  const applyRecommended = async (): Promise<void> => {
    const ok = await confirm({
      title: `Apply ${recLeft.length} recommended changes?`,
      body: (
        <>
          <p>These are the changes that suit this PC{sys ? ` (${pcTraits(sys).slice(0, 3).join(', ').toLowerCase()})` : ''}.</p>
          {recNew > 0 && (
            <p>
              {recNew === recLeft.length ? (recNew === 1 ? 'It was' : 'They were') : `${recNew} of them were`} added by the latest Tachyon update, which is why {recNew === 1 && recLeft.length === 1 ? 'it was' : 'they were'} not offered before.
            </p>
          )}
          <p>Tachyon backs up every value before it changes it, and creates a restore point first if that is turned on in Settings.</p>
          <p>You can turn any change off again from Optimize.</p>
        </>
      ),
      confirm: 'Apply changes'
    })
    if (ok) await setTweaks(recLeft.map((t) => t.id), true)
  }

  const ramPct = stats ? (stats.ramUsed / stats.ramTotal) * 100 : 0
  const status = gm?.status

  return (
    <div className="overview">
      <section className="hero">
        <div className="hero-cone">
          <Cone segments={segments} hot={hot} onHot={setHot} onPick={(id) => go('optimize', id)} charged={!!status?.active} />
        </div>
        <div className="hero-text">
          <h1 className="hero-count">
            {tweaksLoading && !tweaks.length ? (
              'Reading your settings'
            ) : (
              <>
                <span className="num">
                  <Num value={on} ms={1400} />
                </span>
                of {total} changes are on
              </>
            )}
          </h1>
          <p className="lede">Each sliver is one category. The brighter it burns, the more of it is tuned.</p>
          <ul className="cat-list">
            {segments.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className={hot === s.id ? 'hot' : ''}
                  onMouseEnter={() => setHot(s.id)}
                  onMouseLeave={() => setHot(null)}
                  onFocus={() => setHot(s.id)}
                  onBlur={() => setHot(null)}
                  onClick={() => go('optimize', s.id)}
                >
                  <span className="cat-name">{s.title}</span>
                  <span className="cat-bar" aria-hidden>
                    <i style={{ width: `${s.total ? (s.on / s.total) * 100 : 0}%` }} />
                  </span>
                  <span className="cat-count">
                    {s.on}/{s.total}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="hero-actions">
            {tweaksLoading && !tweaks.length ? null : recLeft.length > 0 ? (
              <Button variant="primary" onClick={() => void applyRecommended()} disabled={tweaksLoading}>
                {recNew > 0 && recNew === recLeft.length ? `Apply ${recNew} new recommended ${recNew === 1 ? 'change' : 'changes'}` : `Apply ${recLeft.length} recommended ${recLeft.length === 1 ? 'change' : 'changes'}`}
              </Button>
            ) : (
              <span className="done-note">Every recommended change is on.</span>
            )}
            <Button onClick={() => go('optimize')}>Pick changes</Button>
          </div>
        </div>
      </section>

      <LastScan onOpen={() => go('checkup')} />

      <section className="readouts" aria-label="Live system readings">
        <div className="readout">
          <span className="r-label">Processor load</span>
          <span className="r-value">{stats ? <><Num value={stats.cpu} />%</> : '–'}</span>
          <Spark values={history.cpu} />
        </div>
        <div className="readout">
          <span className="r-label">Memory in use</span>
          <span className="r-value">
            {stats ? fmtBytes(stats.ramUsed) : '–'}
            <small> of {stats ? fmtBytes(stats.ramTotal) : '–'}</small>
          </span>
          <Spark values={history.ram} tone="deep" />
          <span className="meter" aria-hidden>
            <i style={{ width: `${ramPct}%` }} />
          </span>
        </div>
        <div className="readout">
          <span className="r-label">Standby cache</span>
          <span className="r-value">{fmtBytes(stats?.standby)}</span>
          <Button
            className="r-action"
            busy={freeing}
            onClick={async () => {
              setFreeing(true)
              try {
                const r = await api.runBoostTask('ram.standby')
                const res = r.results[0]
                toast(res.ok ? `Freed ${fmtBytes(res.freedBytes ?? 0)} of standby memory` : (res.message ?? 'Could not free memory'), res.ok ? 'ok' : 'error')
              } finally {
                setFreeing(false)
              }
            }}
          >
            Free it
          </Button>
        </div>
        {stats?.gpus?.[0] && (
          <div className="readout">
            <span className="r-label">Graphics card</span>
            <span className="r-value">
              {Math.round(stats.gpus[0].tempC)} °C
              {stats.gpus[0].fanRpm > 0 && <small> fan {stats.gpus[0].fanRpm.toLocaleString()} rpm</small>}
            </span>
            <span className="r-note">{stats.gpus[0].name}</span>
          </div>
        )}
        <div className="readout">
          <span className="r-label">Timer resolution</span>
          <span className="r-value">{stats?.timerResolutionMs ? `${stats.timerResolutionMs.toFixed(stats.timerResolutionMs < 1 ? 2 : 1)} ms` : '–'}</span>
        </div>
        <div className={`readout gm${status?.active ? ' live' : ''}`}>
          <span className="r-label">Game Mode</span>
          <span className="r-value small">
            {status?.active ? (
              <>
                {status.game?.name ?? 'Manual'}
                {status.game && <small> for {clock(Date.now() - status.game.since)}</small>}
              </>
            ) : gm?.settings.enabled ? (
              'Waiting for a game'
            ) : (
              'Off'
            )}
          </span>
        </div>
      </section>

      <div className="split">
        <section className="section panel">
          <div className="section-head">
            <h2>This PC</h2>
          </div>
          <dl className="specs">
            <dt>Processor</dt>
            <dd>{sys ? `${sys.cpu}, ${sys.cores} cores, ${sys.threads} threads` : '–'}</dd>
            <dt>Graphics</dt>
            <dd>{sys?.gpus.join(', ') || '–'}</dd>
            <dt>Memory</dt>
            <dd>{sys ? `${sys.ramGb} GB` : '–'}</dd>
            <dt>Windows</dt>
            <dd>{sys ? `${sys.os}, build ${sys.build}` : '–'}</dd>
            <dt>Tuned for</dt>
            <dd>{sys ? pcTraits(sys).join(', ') : '–'}</dd>
            <dt>Up for</dt>
            <dd>{stats ? clock(stats.uptime * 1000) : '–'}</dd>
          </dl>
        </section>
        <section className="section panel">
          <div className="section-head">
            <h2>Recent activity</h2>
          </div>
          {activity.length ? (
            <ul className="activity">
              {activity.slice(0, 7).map((a, i) => (
                <li key={`${a.at}-${i}`} className={a.ok ? '' : 'bad'}>
                  <span className="a-text">{a.text}</span>
                  <span className="a-time">{ago(a.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing yet. Changes, Boost-Ups and Game Mode sessions show up here.</p>
          )}
        </section>
      </div>
    </div>
  )
}

/** What the last scan found, or an invitation to run the first one. */
function LastScan({ onOpen }: { onOpen: () => void }): React.JSX.Element | null {
  const [state, setState] = useState<ScanState | null>(null)
  useEffect(() => {
    const load = (): void => void api.scanState().then(setState)
    load()
    return listen('scan', load)
  }, [])
  if (!state) return null

  const open = state.report?.items.filter((i) => i.status === 'warn' && !i.fixed) ?? []
  const n = open.length
  const urgent = open.find((i) => i.urgent)
  const [title, text, action] = state.progress
    ? ['Scanning this PC', 'You can keep using Tachyon while it runs.', 'Watch']
    : !state.report
      ? ['This PC has not been scanned yet', 'A scan finds hidden problems in your hardware, drivers and settings, and fixes the ones it can.', 'Go to Checkup']
      : n
        ? [`${n} ${n === 1 ? 'problem' : 'problems'} found`, `${(urgent ?? open[0]).title}${n > 1 ? `, and ${n - 1} more` : ''}. Scanned ${ago(state.report.at).toLowerCase()}.`, n === 1 ? 'See it' : 'See them']
        : ['No problems found', `Scanned ${ago(state.report.at).toLowerCase()}.`, 'See the report']
  return (
    <section className={`last-scan${n && !state.progress ? ' warn' : ''}`} aria-label="Last checkup">
      <ScanSearch size={22} aria-hidden />
      <div>
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
      <Button onClick={onOpen}>{action}</Button>
    </section>
  )
}
