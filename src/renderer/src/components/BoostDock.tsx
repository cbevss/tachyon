import { useEffect, useRef, useState } from 'react'
import { Check, TriangleAlert, Zap } from 'lucide-react'
import type { BoostProgress } from '@shared/types'
import { sayLeft, sayTook, standing } from '@shared/eta'
import { useApp } from '../state'

/** Running Boost-Ups along the bottom of the window, on every page: what is happening and how long it still takes. */
export function BoostDock(): React.JSX.Element | null {
  const { boosts } = useApp()
  if (!boosts.length) return null
  return (
    <footer className="dock">
      {boosts.map((p) => (
        <Run key={`${p.key}-${p.since}`} p={p} />
      ))}
    </footer>
  )
}

/** What the estimate rests on. The longest step decides, because it makes up most of the time. */
function basis(p: BoostProgress): string {
  const longest = p.steps.reduce((a, b) => (b.expected > a.expected ? b : a), p.steps[0])
  const n = longest?.past.length ?? 0
  return n === 0 ? 'First run on this PC, so this is a rough guess' : n === 1 ? 'Based on the last run on this PC' : `Based on the last ${n} runs on this PC`
}

function Run({ p }: { p: BoostProgress }): React.JSX.Element {
  const [now, setNow] = useState(Date.now)
  const reached = useRef(0)
  useEffect(() => {
    if (p.ended) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [p.ended])

  const { share, left, late } = standing(p, now)
  // A step that takes longer than expected slows the bar down. It never goes back.
  reached.current = Math.max(reached.current, share)
  const failed = p.ended?.failed ?? 0
  const many = p.steps.length > 1
  const time = p.ended ? `${failed === p.steps.length ? 'Took' : 'Done in'} ${sayTook(p.ended.at - p.since)}` : sayLeft(left)

  return (
    <div className={`dock-run${p.ended ? (failed ? ' failed' : ' done') : ''}`}>
      <span className="dock-icon" aria-hidden>
        {p.ended ? failed ? <TriangleAlert size={17} /> : <Check size={17} /> : <Zap size={17} />}
      </span>
      <div className="dock-what">
        <div className="dock-title">{p.title}</div>
        {many && !p.ended && (
          <div className="dock-sub">
            Step {p.at + 1} of {p.steps.length}: {p.steps[p.at].title}
          </div>
        )}
        {p.ended && failed > 0 && <div className="dock-sub">{many ? `${failed} of ${p.steps.length} steps failed` : 'It did not work'}</div>}
      </div>
      <div className="dock-time">
        <div className="dock-left">{time}</div>
        {!p.ended && <div className="dock-sub">{late ? 'Taking longer than expected' : basis(p)}</div>}
      </div>
      <div className="dock-bar" role="progressbar" aria-label={p.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(reached.current * 100)} aria-valuetext={time}>
        <i style={{ transform: `scaleX(${reached.current})` }} />
      </div>
    </div>
  )
}
