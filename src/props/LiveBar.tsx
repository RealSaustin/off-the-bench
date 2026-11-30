import type { LiveGame } from './live'
import { liveValue } from './live'

const OVER = '#34d982', UNDER = '#ff4d4d'
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))

export interface LiveRead { v: number; dnp?: boolean; status: string; state: LiveGame['state'] }
export function liveRead(g: LiveGame | undefined, pid: string, market: string, hoops: boolean): LiveRead | null {
  const r = liveValue(g, pid, market, hoops)
  return r && g ? { ...r, status: g.status, state: g.state } : null
}

/**
 * Progress toward the line from the live box score: "18/24.5 PTS · Q3 5:12". Green once an over clears (or an under finishes under),
 * red once an under is blown (or an over finishes short).
 */
export default function LiveBar({ r, line, side, label, size = 'sm' }: { r: LiveRead; line: number; side: 'over' | 'under'; label: string; size?: 'sm' | 'md' }) {
  const fin = r.state === 'post'
  const won = side === 'over' ? r.v > line : fin && r.v < line
  const lost = side === 'over' ? fin && r.v < line : r.v > line
  const tone = r.dnp ? '#98948b' : won ? OVER : lost ? UNDER : 'rgba(244,244,238,.78)'
  const pct = Math.max(0, Math.min(1, line > 0 ? r.v / line : r.v > 0 ? 1 : 0))
  const md = size === 'md'
  return (
    <span className="block" data-testid="live-bar" data-state={r.state}>
      <span className={`flex items-baseline gap-1.5 ${md ? 'text-[13px]' : 'text-[11.5px]'}`}>
        {r.state === 'in' && <span className="relative top-[-1px] inline-block h-[6px] w-[6px] shrink-0 rounded-full bg-[#ff4d4d]" aria-hidden />}
        <span className="num font-extrabold text-bone" data-testid="live-val">{r.dnp ? 'Did not play' : <>{fmt(r.v)}<span className="text-soft">/{fmt(line)}</span> {label}</>}</span>
        <span className="num ml-auto truncate font-semibold text-mute">{r.status}</span>
      </span>
      <span className={`mt-1 block overflow-hidden rounded-full bg-white/[.08] ${md ? 'h-[6px]' : 'h-[4px]'}`}>
        <span className="block h-full rounded-full transition-[width] duration-700" style={{ width: `${pct * 100}%`, background: tone }} />
      </span>
    </span>
  )
}
