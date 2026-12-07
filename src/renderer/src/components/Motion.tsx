import { useEffect, useId, useRef, useState } from 'react'

const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const easeOut = (t: number): number => 1 - Math.pow(1 - t, 3)

/** Eases from the previous value to the new one; starts from zero on first mount. */
export function useTween(target: number, ms = 750): number {
  const [v, setV] = useState(() => (reduced() ? target : 0))
  const from = useRef(v)
  const cur = useRef(v)
  useEffect(() => {
    if (reduced()) {
      cur.current = target
      setV(target)
      return
    }
    from.current = cur.current
    const start = performance.now()
    let raf = 0
    const tick = (now: number): void => {
      const t = Math.min(1, (now - start) / ms)
      const x = from.current + (target - from.current) * easeOut(t)
      cur.current = x
      setV(x)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return v
}

/** A number that counts to its value. */
export function Num({ value, digits = 0, ms }: { value: number; digits?: number; ms?: number }): React.JSX.Element {
  const v = useTween(value, ms)
  return <>{v.toFixed(digits)}</>
}

/** A small filled line of recent values (0–100). */
export function Spark({ values, tone = 'blue' }: { values: number[]; tone?: 'blue' | 'deep' }): React.JSX.Element | null {
  const id = useId().replace(/:/g, '')
  if (!values.length) return <svg className="spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden />
  const pts = values.length === 1 ? [values[0], values[0]] : values.slice(-40)
  const step = 100 / (pts.length - 1)
  const x0 = 0
  const xy = pts.map((v, i) => [x0 + i * step, 30 - (Math.max(0, Math.min(100, v)) / 100) * 27] as const)
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ')
  const area = `${line} L100 32 L${x0.toFixed(2)} 32 Z`
  return (
    <svg className={`spark ${tone}`} viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={`sf${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="spark-stop-a" />
          <stop offset="1" className="spark-stop-b" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#sf${id})`} />
      <path d={line} className="spark-line" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

// Fixed pseudo-random layout so the field looks the same on every launch.
const STREAKS = Array.from({ length: 16 }, (_, i) => {
  const r = (k: number): number => {
    const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453
    return x - Math.floor(x)
  }
  return { y: r(1) * 100, w: 60 + r(2) * 160, dur: 7 + r(3) * 10, delay: -r(4) * 17, o: 0.25 + r(5) * 0.55 }
})

/** The backdrop: slow light in deep water, and particles streaking along the cone's axis. */
export function Ambient({ charged }: { charged: boolean }): React.JSX.Element {
  return (
    <div className={`ambient${charged ? ' charged' : ''}`} aria-hidden>
      <i className="aur a1" />
      <i className="aur a2" />
      <i className="aur a3" />
      <div className="streaks">
        {STREAKS.map((s, i) => (
          <b
            key={i}
            style={
              {
                top: `${s.y}%`,
                width: `${s.w}px`,
                animationDuration: `${s.dur}s`,
                animationDelay: `${s.delay}s`,
                opacity: s.o
              } as React.CSSProperties
            }
          />
        ))}
      </div>
      <div className="grain" />
    </div>
  )
}
