// The Overview instrument: a particle outrunning light throws a cone of Cherenkov radiation.
// Each sliver of the cone is one optimization category; it glows as brightly as the share
// of that category's changes that are on. Wavefronts ripple out from the particle, faster
// while Game Mode is running.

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

const still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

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
  /** Game Mode active: the particle burns brighter and the waves run faster. */
  charged: boolean
}): React.JSX.Element {
  const n = segments.length
  const step = (2 * HALF) / n
  const far = pt(AXIS, LEN + 40)
  const tail = pt(AXIS, 120)
  const [e0x, e0y] = pt(AXIS - HALF, LEN)
  const [e1x, e1y] = pt(AXIS + HALF, LEN)
  const whole = `M ${APEX.x} ${APEX.y} L ${e0x.toFixed(1)} ${e0y.toFixed(1)} A ${LEN} ${LEN} 0 0 0 ${e1x.toFixed(1)} ${e1y.toFixed(1)} Z`
  const wave = charged ? 2.2 : 4.2

  return (
    <svg className={`cone${charged ? ' charged' : ''}`} viewBox="0 0 520 400" role="group" aria-label="Optimization coverage by category">
      <defs>
        <radialGradient id="cone-falloff" cx={APEX.x} cy={APEX.y} r={LEN} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.1" stopColor="#B9F4FF" />
          <stop offset="0.3" stopColor="#3EE0FF" />
          <stop offset="0.62" stopColor="#5B7CFF" />
          <stop offset="1" stopColor="#2F56E6" />
        </radialGradient>
        <radialGradient id="cone-halo">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="0.22" stopColor="#9FEFFF" stopOpacity="0.55" />
          <stop offset="0.55" stopColor="#5B7CFF" stopOpacity="0.18" />
          <stop offset="1" stopColor="#5B7CFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="cone-halo-hot">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="0.22" stopColor="#FFD89A" stopOpacity="0.6" />
          <stop offset="0.55" stopColor="#FFB547" stopOpacity="0.2" />
          <stop offset="1" stopColor="#FFB547" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="cone-tail" gradientUnits="userSpaceOnUse" x1={APEX.x} y1={APEX.y} x2={tail[0]} y2={tail[1]}>
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="0.35" stopColor="#3EE0FF" stopOpacity="0.55" />
          <stop offset="1" stopColor="#5B7CFF" stopOpacity="0" />
        </linearGradient>
        <clipPath id="cone-clip">
          <path d={whole} />
        </clipPath>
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
            style={{ animationDelay: `${380 + i * 55}ms` }}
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
            <path d={d} className="sliver-glow" style={{ opacity: frac === 0 ? 0 : 0.16 + frac * 0.84 }} />
          </g>
        )
      })}

      {!still && (
        <g clipPath="url(#cone-clip)" className="waves">
          {[0, 1, 2].map((k) => (
            <circle key={`${k}-${wave}`} cx={APEX.x} cy={APEX.y} r="10" opacity="0" className="wave">
              <animate attributeName="r" from="12" to={LEN} dur={`${wave}s`} begin={`${1.2 + (k * wave) / 3}s`} repeatCount="indefinite" />
              <animate attributeName="opacity" values="0;0.85;0" keyTimes="0;0.15;1" dur={`${wave}s`} begin={`${1.2 + (k * wave) / 3}s`} repeatCount="indefinite" />
            </circle>
          ))}
        </g>
      )}

      <g className="particle-g">
        <line className="cone-tail" x1={tail[0]} y1={tail[1]} x2={APEX.x} y2={APEX.y} stroke="url(#cone-tail)" />
        <circle cx={APEX.x} cy={APEX.y} r={charged ? 70 : 52} fill={charged ? 'url(#cone-halo-hot)' : 'url(#cone-halo)'} className="halo" />
        <circle cx={APEX.x} cy={APEX.y} r={8} className="particle" />
      </g>
    </svg>
  )
}
