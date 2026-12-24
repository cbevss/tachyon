import { useEffect, useMemo, useState } from 'react'
import { Activity, AppWindow, ChevronDown, CircleAlert, CircleCheck, Cpu, HardDrive, Info, MemoryStick, Monitor, Network, RefreshCw, ScanSearch, Undo2, Usb, Wrench } from 'lucide-react'
import type { CheckItem, ScanArea, ScanMeasure, ScanProgress, ScanReport, ScanState } from '@shared/types'
import { api, on } from '../bridge'
import { useApp, type PageId } from '../state'
import { Button, PageHead, Section } from '../ui'
import { ControllerTester, PollingTester } from '../components/Testers'

const ICON = { warn: CircleAlert, info: Info, ok: CircleCheck }

const AREAS: { id: ScanArea; title: string; icon: typeof Cpu }[] = [
  { id: 'stability', title: 'Stability', icon: Activity },
  { id: 'processor', title: 'Processor', icon: Cpu },
  { id: 'memory', title: 'Memory', icon: MemoryStick },
  { id: 'graphics', title: 'Graphics', icon: Monitor },
  { id: 'devices', title: 'Devices', icon: Usb },
  { id: 'storage', title: 'Drives', icon: HardDrive },
  { id: 'network', title: 'Network', icon: Network },
  { id: 'windows', title: 'Windows', icon: AppWindow }
]

const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

function when(at: number): string {
  const d = new Date(at)
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? `today at ${time}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'long' })} at ${time}`
}

export function Checkup(): React.JSX.Element {
  const { toast, go, confirm, setTweaks, tweaks, noteReboot } = useApp()
  const [state, setState] = useState<ScanState | null>(null)
  const [progress, setProgress] = useState<ScanProgress | null>(null)
  const [scanning, setScanning] = useState(false)
  const [fixing, setFixing] = useState<string | null>(null)
  const [area, setArea] = useState<ScanArea | null>(null)

  const load = (): Promise<void> =>
    api.scanState().then((s) => {
      setState(s)
      setProgress(s.progress)
      setScanning(!!s.progress)
    })

  useEffect(() => {
    void load()
    return on<ScanProgress | null>('scan', (p) => {
      setProgress(p)
      setScanning(!!p)
      // The end of a scan that was started before this page was opened.
      if (!p) void load()
    })
  }, [])

  const scan = async (): Promise<void> => {
    setScanning(true)
    setArea(null)
    try {
      setState(await api.scan())
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setScanning(false)
      setProgress(null)
    }
  }

  /** Does what the finding's button says. Returns whether it is dealt with. */
  const carryOut = async (it: CheckItem): Promise<boolean> => {
    const f = it.fix
    if (!f) return false
    if (f.kind === 'page') {
      go(f.page as PageId, f.focus)
      return false
    }
    if (f.kind === 'link') {
      await api.openExternal(f.url)
      return false
    }
    if (f.kind === 'settings') {
      await api.openSettings(f.uri)
      return false
    }
    if (f.kind === 'restart') {
      if (await confirm({ title: 'Restart now?', body: 'Save your work first. Windows restarts in 5 seconds.', confirm: 'Restart', danger: true })) {
        await api.restartPc()
        toast('Restarting in 5 seconds')
      }
      return false
    }
    if ((f.kind === 'repair' || f.kind === 'boost') && f.confirm && !(await confirm({ ...f.confirm, danger: true }))) return false
    if (f.kind === 'repair') {
      setState(await api.fixFinding(it.id))
      if (f.restart) noteReboot()
      toast(f.restart ? 'Fixed. It counts from the next restart.' : 'Fixed')
      return true
    }
    if (f.kind === 'boost') {
      toast('Working on it. This can take a few minutes.', 'info')
      const r = (await api.runBoostTask(f.id)).results[0]
      if (!r?.ok) throw new Error(r?.message ?? 'That did not work')
      setState(await api.markFixed([it.id], false))
      toast(r.message ?? 'Done')
      return true
    }
    let restart = false
    if (f.kind === 'priority') {
      await api.clearForcedPriority(f.exes)
      restart = true
    } else if (f.kind === 'refresh') {
      await api.setRefreshRate(f.device, f.hz)
      toast(`Switched to ${f.hz} Hz`)
    } else {
      const list = tweaks.filter((t) => f.ids.includes(t.id))
      const risky = f.kind === 'tweaks' ? list.filter((t) => t.risk !== 'dangerous' && (t.warning || t.risk === 'advanced')) : []
      if (risky.length && !(await confirm({ title: 'Turn these on?', body: risky.map((r) => <p key={r.id}>{r.warning ?? `${r.title} is an advanced change.`}</p>), confirm: 'Turn them on' }))) return false
      const res = await setTweaks(f.ids, f.kind === 'tweaks')
      if (!res.length || !res.every((r) => r.ok)) return false
      restart = list.some((t) => t.reboot)
      if (f.ids.length === 1) toast(restart ? 'Fixed. It counts from the next restart.' : 'Fixed')
    }
    if (restart) noteReboot()
    setState(await api.markFixed([it.id], restart))
    return true
  }

  const fix = async (it: CheckItem): Promise<void> => {
    setFixing(it.id)
    try {
      await carryOut(it)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setFixing(null)
    }
  }

  const report = state?.report ?? null
  /** What "Fix the safe ones" covers: can be undone, needs no warning, suits this PC. */
  const safe = useMemo(
    () =>
      (report?.items ?? []).filter((i) => {
        const f = i.fix
        if (i.fixed || i.status === 'ok' || !f) return false
        if (f.kind === 'repair') return report!.live && f.undoable && !f.confirm
        if (f.kind !== 'tweaks') return false
        const list = tweaks.filter((t) => f.ids.includes(t.id))
        return list.length === f.ids.length && list.every((t) => t.risk === 'safe' && !t.warning && t.advice.level !== 'avoid')
      }),
    [report, tweaks]
  )

  const fixAll = async (): Promise<void> => {
    const ok = await confirm({
      title: `Fix ${plural(safe.length, 'thing')}?`,
      body: (
        <>
          <ul className="fixlist">
            {safe.map((i) => (
              <li key={i.id}>
                <strong>{i.fix!.label}</strong>
                <span>{i.title}</span>
              </li>
            ))}
          </ul>
          <p className="muted">Tachyon saves what was there first, so each one can be undone.</p>
        </>
      ),
      confirm: 'Fix them'
    })
    if (!ok) return
    setFixing('all')
    let done = 0
    let restart = false
    const failed: string[] = []
    for (const i of safe) {
      try {
        const f = i.fix!
        if (f.kind === 'repair') {
          setState(await api.fixFinding(i.id))
          restart ||= !!f.restart
        } else if (f.kind === 'tweaks') {
          const res = await setTweaks(f.ids, true)
          if (!res.length || res.some((r) => !r.ok)) throw new Error()
          const boot = tweaks.some((t) => f.ids.includes(t.id) && t.reboot)
          restart ||= boot
          setState(await api.markFixed([i.id], boot))
        }
        done++
      } catch {
        failed.push(i.title)
      }
    }
    if (restart) noteReboot()
    setFixing(null)
    if (failed.length) toast(`Fixed ${done}. Did not work: ${failed.join('; ')}`, 'error')
    else toast(`Fixed ${plural(done, 'thing')}${restart ? '. Restart to finish.' : ''}`)
  }

  const undo = async (id: string): Promise<void> => {
    setFixing(id)
    try {
      setState(await api.undoRepair(id))
      toast('Put back the way it was')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setFixing(null)
    }
  }

  const open = (report?.items ?? []).filter((i) => !i.fixed)
  const warn = open.filter((i) => i.status === 'warn').length
  const info = open.filter((i) => i.status === 'info').length

  return (
    <div className="checkup">
      <PageHead
        title="Checkup"
        lede={
          report && !scanning
            ? `${warn ? `${plural(warn, 'problem')} found${info ? `, and ${info} more worth knowing` : ''}` : `No problems found${info ? `, ${info} worth knowing` : ''}`}. Looked at ${report.checks.toLocaleString('en-US')} things in ${report.seconds} seconds, ${when(report.at)}.`
            : 'Checks every device, driver, setting and log on this PC for what slows games down or makes them crash.'
        }
        actions={
          report &&
          !scanning && (
            <>
              <Button icon={<RefreshCw size={15} />} variant={safe.length ? 'quiet' : 'primary'} onClick={() => void scan()}>
                Scan again
              </Button>
              {safe.length > 0 && (
                <Button variant="primary" icon={<Wrench size={15} />} busy={fixing === 'all'} disabled={!!fixing} onClick={() => void fixAll()}>
                  Fix the {safe.length === 1 ? 'safe one' : `${safe.length} safe ones`}
                </Button>
              )}
            </>
          )
        }
      />

      {scanning ? (
        <Scanning p={progress} />
      ) : report ? (
        <Report report={report} area={area} setArea={setArea} fixing={fixing} fix={(i) => void fix(i)} />
      ) : (
        state && (
          <div className="scan-start">
            <ScanSearch size={34} aria-hidden />
            <div>
              <h2>Find what the usual tools miss</h2>
              <p>
                Tachyon reads 30 days of crash and hardware logs, times every driver, tests each processor core and your memory, and compares your settings with what this version of Windows really does with them.
                It explains each problem in plain words, and fixes the ones it can.
              </p>
              <p className="muted">It takes about half a minute and changes nothing. Close your games first, so the timed tests are fair.</p>
            </div>
            <Button variant="primary" onClick={() => void scan()}>
              Scan this PC
            </Button>
          </div>
        )
      )}

      {!scanning && !!state?.repairs.length && (
        <Section title="Fixes you can undo">
          <ul className="rows">
            {state.repairs.map((r) => (
              <li key={r.id} className="row">
                <div className="row-text">
                  <div className="row-title">{r.title}</div>
                  <div className="row-help">
                    Fixed {when(r.at)}
                    {r.restart ? '. Undoing it also needs a restart.' : '.'}
                  </div>
                </div>
                <Button icon={<Undo2 size={15} />} busy={fixing === r.id} disabled={!!fixing} onClick={() => void undo(r.id)}>
                  Undo
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {!scanning && (
        <>
          <Section title="Mouse polling rate">
            <PollingTester />
          </Section>

          <Section title="Controller check">
            <ControllerTester />
          </Section>
        </>
      )}
    </div>
  )
}

function Scanning({ p }: { p: ScanProgress | null }): React.JSX.Element {
  const part = p ? p.done / Math.max(1, p.total) : 0
  return (
    <div className={`scanning${p?.measuring ? ' measuring' : ''}`} role="status">
      <div className="scan-now">{p?.now ?? 'Starting'}</div>
      <div className="scan-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)} aria-label="Scan progress">
        <i style={{ transform: `scaleX(${Math.max(0.02, part)})` }} />
      </div>
      <p className="muted">{p?.measuring ? 'This part is timed. Leave the PC alone for a few seconds so nothing else gets in the way.' : 'Only reading. Nothing on your PC is being changed.'}</p>
    </div>
  )
}

function Report({
  report,
  area,
  setArea,
  fixing,
  fix
}: {
  report: ScanReport
  area: ScanArea | null
  setArea(a: ScanArea | null): void
  fixing: string | null
  fix(i: CheckItem): void
}): React.JSX.Element {
  const [showOk, setShowOk] = useState(false)
  const shown = report.items.filter((i) => !area || (i.area ?? 'windows') === area)
  const bad = shown.filter((i) => i.status !== 'ok')
  const urgent = bad.filter((i) => i.urgent)
  const warn = bad.filter((i) => !i.urgent && i.status === 'warn')
  const info = bad.filter((i) => !i.urgent && i.status === 'info')
  const ok = shown.filter((i) => i.status === 'ok')
  const list = (items: CheckItem[]): React.JSX.Element => (
    <ul className="rows checks">
      {items.map((i) => (
        <Row key={i.id} it={i} live={report.live} busy={fixing === i.id} locked={!!fixing} fix={() => fix(i)} />
      ))}
    </ul>
  )
  return (
    <>
      {!report.live && report.items.some((i) => i.fix?.kind === 'repair' && !i.fixed) && <p className="scan-stale">This report is from before Tachyon was last closed. Scan again to use the repairs in it.</p>}

      <div className="areas" role="group" aria-label="Show one area">
        {AREAS.map(({ id, title, icon: Icon }) => {
          const mine = report.items.filter((i) => (i.area ?? 'windows') === id && !i.fixed)
          const w = mine.filter((i) => i.status === 'warn').length
          const n = mine.filter((i) => i.status === 'info').length
          return (
            <button key={id} type="button" aria-pressed={area === id} className={`area ${w ? 'warn' : n ? 'info' : 'ok'}`} onClick={() => setArea(area === id ? null : id)}>
              <Icon size={18} aria-hidden />
              <span className="area-name">{title}</span>
              <span className="area-count">{w ? plural(w, 'problem') : n ? `${n} to know` : 'Fine'}</span>
            </button>
          )
        })}
      </div>

      {urgent.length > 0 && <Section title="Do these first">{list(urgent)}</Section>}
      {warn.length > 0 && <Section title="Problems">{list(warn)}</Section>}
      {info.length > 0 && <Section title="Worth knowing">{list(info)}</Section>}
      {!bad.length && <p className="scan-clear">Nothing to fix here.</p>}

      {!area && report.measures.length > 0 && (
        <Section title="Measured on this PC">
          {report.note && <p className="muted scan-note">{report.note}</p>}
          <div className="readouts measures">
            {report.measures.map((m: ScanMeasure) => (
              <div key={m.id} className={`readout m-${m.status}`}>
                <span className="r-label">{m.label}</span>
                <span className="r-value">{m.value}</span>
                <span className="muted small">Normal: {m.normal}</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {ok.length > 0 && (
        <section className="section">
          <button type="button" className="fold" aria-expanded={showOk} onClick={() => setShowOk(!showOk)}>
            <ChevronDown size={16} aria-hidden /> {plural(ok.length, 'thing')} in good shape
          </button>
          {showOk && list(ok)}
        </section>
      )}

      {!area && report.skipped.length > 0 && (
        <Section title="Could not check">
          <ul className="skipped">
            {report.skipped.map((s) => (
              <li key={s.title}>
                <strong>{s.title}</strong> {s.why}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  )
}

function Row({ it, live, busy, locked, fix }: { it: CheckItem; live: boolean; busy: boolean; locked: boolean; fix(): void }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const Icon = it.fixed ? CircleCheck : ICON[it.status]
  const more = !!(it.steps?.length || it.evidence?.length)
  const acts = it.fix && !['link', 'page', 'settings'].includes(it.fix.kind)
  return (
    <li className={`row check-${it.fixed ? 'ok' : it.status}${it.urgent && !it.fixed ? ' urgent' : ''}`}>
      <Icon size={20} className="check-icon" aria-label={it.fixed || it.status === 'ok' ? 'Fine' : it.status === 'warn' ? 'Problem' : 'Worth knowing'} />
      <div className="row-text">
        <div className="row-title">
          {it.title}
          {it.rare && it.status !== 'ok' && <span className="tag accent">Hard to spot</span>}
        </div>
        <div className="row-help">{it.detail}</div>
        {more && (
          <button type="button" className="fold small" aria-expanded={open} onClick={() => setOpen(!open)}>
            <ChevronDown size={14} aria-hidden /> {it.steps?.length ? 'What to do' : 'What Tachyon saw'}
          </button>
        )}
        {open && (
          <div className="check-more">
            {it.steps && (
              <ol>
                {it.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            )}
            {it.evidence && (
              <ul className="evidence">
                {it.evidence.map((e, n) => (
                  <li key={n}>{e}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {it.fixed ? (
        <span className="check-fixed">{it.fixed === 'restart' ? 'Fixed after a restart' : 'Fixed'}</span>
      ) : (
        it.fix && (
          <Button
            variant={it.status === 'warn' && acts ? 'primary' : 'quiet'}
            busy={busy}
            disabled={locked || (it.fix.kind === 'repair' && !live)}
            title={it.fix.kind === 'repair' && !live ? 'Scan again to use this' : undefined}
            onClick={fix}
          >
            {it.fix.label}
          </Button>
        )
      )}
    </li>
  )
}
