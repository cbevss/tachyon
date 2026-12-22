import { useEffect, useRef, useState } from 'react'
import { CircleAlert, CircleCheck, Gamepad2, Info, MousePointer2, RefreshCw } from 'lucide-react'
import type { CheckItem } from '@shared/types'
import { median } from '@shared/netstats'
import { driftAdvice, stickMagnitude, type DriftAdvice } from '@shared/gamepad'
import { api } from '../bridge'
import { useApp, type PageId } from '../state'
import { Button, Empty, PageHead, Section } from '../ui'

const ICON = { warn: CircleAlert, info: Info, ok: CircleCheck }

export function Checkup(): React.JSX.Element {
  const { toast, go, confirm, setTweaks, tweaks } = useApp()
  const [items, setItems] = useState<CheckItem[] | null>(null)
  const [running, setRunning] = useState(false)
  const [fixing, setFixing] = useState<string | null>(null)

  const run = async (): Promise<void> => {
    setRunning(true)
    try {
      setItems(await api.checkup())
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setRunning(false)
    }
  }

  useEffect(() => {
    void run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const fix = async (it: CheckItem): Promise<void> => {
    const f = it.fix
    if (!f) return
    if (f.kind === 'page') return go(f.page as PageId, f.focus)
    if (f.kind === 'link') return void api.openExternal(f.url)
    setFixing(it.id)
    try {
      if (f.kind === 'restart') {
        if (await confirm({ title: 'Restart now?', body: 'Save your work first. Windows restarts in 5 seconds.', confirm: 'Restart', danger: true })) {
          await api.restartPc()
          toast('Restarting in 5 seconds')
        }
      } else if (f.kind === 'priority') {
        await api.clearForcedPriority(f.exes)
        toast('Windows is back in charge of those priorities. Restart to finish.')
        await run()
      } else if (f.kind === 'refresh') {
        await api.setRefreshRate(f.device, f.hz)
        toast(`Switched to ${f.hz} Hz`)
        await run()
      } else if (f.kind === 'tweaks') {
        const list = tweaks.filter((t) => f.ids.includes(t.id))
        const risky = list.filter((t) => t.risk !== 'dangerous' && (t.warning || t.risk === 'advanced'))
        if (risky.length && !(await confirm({ title: 'Turn these on?', body: risky.map((r) => <p key={r.id}>{r.warning ?? `${r.title} is an advanced change.`}</p>), confirm: 'Turn them on' }))) return
        const res = await setTweaks(f.ids, true)
        if (res.every((r) => r.ok)) await run()
      }
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setFixing(null)
    }
  }

  const warn = items?.filter((i) => i.status === 'warn').length ?? 0
  const info = items?.filter((i) => i.status === 'info').length ?? 0

  return (
    <div className="checkup">
      <PageHead
        title="Checkup"
        lede={
          items
            ? warn
              ? `${warn} thing${warn === 1 ? '' : 's'} holding your games back${info ? `, and ${info} worth knowing` : ''}.`
              : 'Nothing is holding your games back.'
            : 'Looks for the setup mistakes that cost the most frames and the most milliseconds: wrong refresh rate, slow memory, old drivers and more.'
        }
        actions={
          <Button icon={<RefreshCw size={15} />} busy={running} onClick={() => void run()}>
            Check again
          </Button>
        }
      />

      {items === null ? (
        <Empty title="Checking your PC…">Reading displays, memory, drivers, storage and Windows settings. This takes a few seconds.</Empty>
      ) : (
        <ul className="rows checks">
          {items.map((it) => {
            const Icon = ICON[it.status]
            return (
              <li key={it.id} className={`row check-${it.status}`}>
                <Icon size={20} className="check-icon" aria-label={it.status === 'ok' ? 'Fine' : it.status === 'warn' ? 'Needs attention' : 'Worth knowing'} />
                <div className="row-text">
                  <div className="row-title">{it.title}</div>
                  <div className="row-help">{it.detail}</div>
                </div>
                {it.fix && (
                  <Button variant={it.status === 'warn' && it.fix.kind !== 'link' && it.fix.kind !== 'page' ? 'primary' : 'quiet'} busy={fixing === it.id} onClick={() => void fix(it)}>
                    {it.fix.label}
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <Section title="Mouse polling rate">
        <PollingTester />
      </Section>

      <Section title="Controller check">
        <ControllerTester />
      </Section>

      <p className="footnote">Hardware findings such as memory speed and stick count need a change in the BIOS or the case, so Tachyon explains them instead of changing anything.</p>
    </div>
  )
}

const RATES = [125, 250, 500, 1000, 2000, 4000, 8000]

/** Reads the hardware timestamp of every mouse report the browser engine receives while you move over the pad. */
function PollingTester(): React.JSX.Element {
  const pad = useRef<HTMLDivElement>(null)
  const stamps = useRef<number[]>([])
  const [hz, setHz] = useState<number | null>(null)
  const [peak, setPeak] = useState(0)

  useEffect(() => {
    const el = pad.current
    if (!el) return
    const move = (e: PointerEvent): void => {
      const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
      for (const ev of evs.length ? evs : [e]) stamps.current.push(ev.timeStamp)
      if (stamps.current.length > 2000) stamps.current.splice(0, stamps.current.length - 2000)
    }
    el.addEventListener('pointermove', move)
    const timer = setInterval(() => {
      const now = performance.now()
      const recent = stamps.current.filter((t) => now - t < 400)
      const gaps: number[] = []
      for (let i = 1; i < recent.length; i++) {
        const d = recent[i] - recent[i - 1]
        // Pauses in movement are not part of the polling rate.
        if (d > 0 && d < 20) gaps.push(d)
      }
      if (gaps.length < 25) return
      const m = median(gaps)
      if (!m) return
      const rate = Math.round(1000 / m)
      setHz(rate)
      setPeak((p) => Math.max(p, rate))
    }, 250)
    return () => {
      el.removeEventListener('pointermove', move)
      clearInterval(timer)
    }
  }, [])

  const nearest = (n: number): number => RATES.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a))
  return (
    <div className="poll">
      <div className="poll-pad" ref={pad}>
        <MousePointer2 size={22} aria-hidden />
        <span>Move your mouse in fast circles here</span>
      </div>
      <div className="poll-read">
        <div className="readout">
          <span className="r-label">Polling rate now</span>
          <span className="r-value">{hz ? `${hz} Hz` : '–'}</span>
        </div>
        <div className="readout">
          <span className="r-label">Highest seen</span>
          <span className="r-value">{peak ? `${peak} Hz` : '–'}</span>
          {peak > 0 && <span className="muted small">Set to about {nearest(peak)} Hz</span>}
        </div>
        <p className="muted small">
          1000 Hz is the sweet spot for most mice. If you see 125 Hz, raise it in your mouse software. Above 1000 Hz some games and older CPUs stutter, so lower it if you notice
          hitching.
        </p>
      </div>
    </div>
  )
}

interface PadView {
  id: string
  axes: number[]
  /** Analog triggers (standard layout buttons 6 and 7), 0-1. */
  lt: number
  rt: number
  pressed: number
}

/** Live sticks and triggers from the Gamepad API, and a drift measurement with the sticks let go. */
function ControllerTester(): React.JSX.Element {
  const [pad, setPad] = useState<PadView | null>(null)
  const [result, setResult] = useState<{ l: DriftAdvice; r: DriftAdvice } | null>(null)
  const [measuring, setMeasuring] = useState(false)
  const peak = useRef<{ l: number; r: number } | null>(null)

  useEffect(() => {
    let raf = 0
    const tick = (): void => {
      const gp = [...(navigator.getGamepads?.() ?? [])].find((g): g is Gamepad => !!g && g.connected) ?? null
      if (gp) {
        const a = gp.axes
        if (peak.current) {
          peak.current.l = Math.max(peak.current.l, stickMagnitude(a[0], a[1]))
          peak.current.r = Math.max(peak.current.r, stickMagnitude(a[2], a[3]))
        }
        setPad({ id: gp.id, axes: [...a], lt: gp.buttons[6]?.value ?? 0, rt: gp.buttons[7]?.value ?? 0, pressed: gp.buttons.filter((b) => b.pressed).length })
      } else setPad(null)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  const measure = (): void => {
    setMeasuring(true)
    setResult(null)
    peak.current = { l: 0, r: 0 }
    setTimeout(() => {
      const p = peak.current
      peak.current = null
      setMeasuring(false)
      if (p) setResult({ l: driftAdvice(p.l), r: driftAdvice(p.r) })
    }, 2000)
  }

  if (!pad) {
    return (
      <Empty title="Press any button on your controller">
        Windows only shows a controller to apps after you press a button. Xbox, PlayStation, Switch Pro and most generic pads work, wired or wireless.
      </Empty>
    )
  }
  const name = pad.id.replace(/\s*\(.*?(Vendor|STANDARD).*?\)\s*/gi, ' ').trim() || 'Controller'
  return (
    <div className="pad">
      <div className="pad-live">
        <Stick label="Left stick" x={pad.axes[0] ?? 0} y={pad.axes[1] ?? 0} />
        <Stick label="Right stick" x={pad.axes[2] ?? 0} y={pad.axes[3] ?? 0} />
        <div className="pad-triggers">
          <Trigger label="LT" v={pad.lt} />
          <Trigger label="RT" v={pad.rt} />
        </div>
      </div>
      <div className="poll-read">
        <div className="pad-name">
          <Gamepad2 size={16} aria-hidden /> {name}
        </div>
        {result ? (
          <>
            <DriftRow label="Left stick" a={result.l} />
            <DriftRow label="Right stick" a={result.r} />
          </>
        ) : (
          <p className="muted small">Let go of both sticks, then measure. Tachyon records how far each stick sits from centre on its own for two seconds.</p>
        )}
        <div>
          <Button variant="quiet" busy={measuring} onClick={measure}>
            {measuring ? 'Hands off…' : result ? 'Measure again' : 'Measure stick drift'}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Stick({ label, x, y }: { label: string; x: number; y: number }): React.JSX.Element {
  const m = stickMagnitude(x, y)
  return (
    <div className="pad-stick" aria-label={`${label}: ${Math.round(m * 100)}% from centre`}>
      <span className="pad-ring">
        <i style={{ transform: `translate(${x * 34}px, ${y * 34}px)` }} />
      </span>
      <span className="muted small">{label}</span>
    </div>
  )
}

function Trigger({ label, v }: { label: string; v: number }): React.JSX.Element {
  return (
    <div className="pad-trigger" aria-label={`${label} ${Math.round(v * 100)}%`}>
      <span>
        <i style={{ height: `${Math.round(v * 100)}%` }} />
      </span>
      <span className="muted small">{label}</span>
    </div>
  )
}

function DriftRow({ label, a }: { label: string; a: DriftAdvice }): React.JSX.Element {
  return (
    <div className="readout">
      <span className="r-label">{label} at rest</span>
      <span className="r-value">
        {a.offset}% <span className={`tag ${a.level === 'drift' ? 'warn' : a.level === 'mild' ? '' : 'accent'}`}>{a.level === 'ok' ? 'Centred' : a.level === 'mild' ? 'Slight drift' : 'Drift'}</span>
      </span>
      <span className="muted small">{a.text}</span>
    </div>
  )
}
