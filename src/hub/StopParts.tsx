/** Live stoppage pill ("Timeout · MIA", "TV timeout", "Halftime") and timeout pips, both from ESPN data only (see stoppage.ts). */
import type { Side } from './espn'
import type { Stoppage } from './stoppage'
import { teamInk } from './scoreTile'

/** `text`: a shorter label to show (the full one stays the accessible name) */
export function StopPill({ s, className = '', sizer = false, text }: { s: Stoppage; className?: string; sizer?: boolean; text?: string }) {
  return (
    <span className={`stop-pill is-${s.kind} ${className}`} role="status" aria-label={s.label} title={text && text !== s.label ? s.label : undefined} {...(sizer ? {} : { 'data-testid': 'stop-pill', 'data-kind': s.kind })}>
      <span className="stop-dot" aria-hidden />
      {text ?? s.label}
    </span>
  )
}

/** `left` of `cap` timeouts as dots: remaining in the team's color (orange when it has none that reads on dark), used ones dimmed */
export function TimeoutPips({ side, left, cap, align = 'start', size = 6, sizer = false }: { side: Side; left: number; cap: number; align?: 'start' | 'end'; size?: number; sizer?: boolean }) {
  const t = teamInk(side.color, side.altColor)
  const ink = t && t !== '#f4f4ee' ? t : '#0090e8'
  const dots = Array.from({ length: cap }, (_, i) => i < left)
  // the home side reads from the outside in, so its remaining dots sit on the right
  const order = align === 'end' ? [...dots].reverse() : dots
  return (
    <span className={`to-pips${align === 'end' ? ' is-end' : ''}`} role="img" aria-label={`${side.abbr} ${left} of ${cap} timeouts left`} {...(sizer ? {} : { 'data-testid': 'timeout-pips', 'data-left': left, 'data-cap': cap })}
      style={{ ['--to-ink' as string]: ink, ['--to-size' as string]: `${size}px` }}>
      {order.map((on, i) => <i key={i} className={on ? 'is-on' : 'is-used'} />)}
    </span>
  )
}
