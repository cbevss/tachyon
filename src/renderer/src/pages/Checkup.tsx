import { useEffect, useRef, useState } from 'react'
import { CircleAlert, CircleCheck, Info, MousePointer2, RefreshCw } from 'lucide-react'
import type { CheckItem } from '@shared/types'
import { median } from '@shared/netstats'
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
        if (await confirm({ title: 'Restart now?', body: 'Save your work first. Windows restarts in 5 seconds.', confirm: 'Restart', danger: true })) await api.restartPc()
      } else if (f.kind === 'refresh') {
        await api.setRefreshRate(f.device, f.hz)
        toast(`Switched to ${f.hz} Hz`)
        await run()
      } else if (f.kind === 'tweaks') {
        const list = tweaks.filter((t) => f.ids.includes(t.id))
        const risky = list.filter((t) => t.warning || t.risk === 'advanced')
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
