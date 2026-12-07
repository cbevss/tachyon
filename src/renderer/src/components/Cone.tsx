// The Overview instrument: a particle outrunning light throws a cone of Cherenkov radiation.
// Each sliver of the cone is one optimization category; it glows as brightly as the share
// of that category's changes that are on.

export interface ConeSegment {
  id: string
  title: string
  on: number
  total: number
}

const APEX = { x: 452, y: 70 }
const AXIS = (206 * Math.PI) / 180
const HALF = (23 * Math.PI) / 180
const LEN = 405
const GAP = (0.7 * Math.PI) / 180

function pt(angle: number, r: number): [number, number] {
  return [APEX.x + Math.cos(angle) * r, APEX.y - Math.sin(angle) * r]
}

export function Cone({
  segments,
  hot,
  onHot,
  onPick,
  charged
}: {
  segments: ConeSegment[]
  hot: string | null
  onHot(id: string | null): void
  onPick(id: string): void
  /** Game Mode active: the particle burns brighter. */
  charged: boolean
}): React.JSX.Element {
  const n = segments.length
  const step = (2 * HALF) / n
  const far = pt(AXIS, LEN + 40)

  return (
    <svg className={`cone${charged ? ' charged' : ''}`} viewBox="0 0 520 400" role="group" aria-label="Optimization coverage by category">
      <defs>
        <radialGradient id="cone-falloff" cx={APEX.x} cy={APEX.y} r={LEN} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#E6EEFF" />
          <stop offset="0.18" stopColor="#A8C4FF" />
          <stop offset="0.6" stopColor="#4D7CFF" />
          <stop offset="1" stopColor="#2A49B8" />
        </radialGradient>
        <radialGradient id="cone-halo">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.9" />
          <stop offset="0.25" stopColor="#A8C4FF" stopOpacity="0.45" />
          <stop offset="1" stopColor="#4D7CFF" stopOpacity="0" />
        </radialGradient>
      </defs>

      <line className="cone-track" x1={far[0]} y1={far[1]} x2={APEX.x} y2={APEX.y} />

      {segments.map((s, i) => {
        const a0 = AXIS - HALF + i * step + GAP / 2
        const a1 = a0 + step - GAP
        const [x0, y0] = pt(a0, LEN)
        const [x1, y1] = pt(a1, LEN)
        const frac = s.total ? s.on / s.total : 0
        const d = `M ${APEX.x} ${APEX.y} L ${x0.toFixed(1)} ${y0.toFixed(1)} A ${LEN} ${LEN} 0 0 0 ${x1.toFixed(1)} ${y1.toFixed(1)} Z`
        return (
          <g
            key={s.id}
            className={`sliver${hot === s.id ? ' hot' : ''}${hot && hot !== s.id ? ' dim' : ''}`}
            style={{ animationDelay: `${120 + i * 45}ms` }}
            tabIndex={0}
            role="button"
            aria-label={`${s.title}: ${s.on} of ${s.total} on`}
            onMouseEnter={() => onHot(s.id)}
            onMouseLeave={() => onHot(null)}
            onFocus={() => onHot(s.id)}
            onBlur={() => onHot(null)}
            onClick={() => onPick(s.id)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPick(s.id)}
          >
            <path d={d} className="sliver-bed" />
            <path d={d} className="sliver-glow" style={{ opacity: frac === 0 ? 0 : 0.14 + frac * 0.86 }} />
          </g>
        )
      })}

      <circle cx={APEX.x} cy={APEX.y} r={charged ? 64 : 46} fill="url(#cone-halo)" className="halo" />
      <circle cx={APEX.x} cy={APEX.y} r={9} className="particle" />
    </svg>
  )
}
