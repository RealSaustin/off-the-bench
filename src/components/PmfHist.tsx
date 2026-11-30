import { pmfBars, type Pmf } from '../sim/pmf'
import { useWidth } from '../ui'
import { Sheen } from './glass'

/** Histogram of one simulated quantity from its compact table. Bars on the favoured side of the line are bright. */
export default function PmfHist({ pmf, line, height = 170, side = 'Over', maxBars = 30, color = 'var(--color-brand)', unit = '' }: { pmf: Pmf; line?: number; height?: number; side?: 'Over' | 'Under' | 'none'; maxBars?: number; color?: string; unit?: string }) {
  const [box, cw] = useWidth<HTMLDivElement>()
  const bars = pmfBars(pmf, maxBars)
  const W = cw ? Math.max(260, Math.min(cw, 640)) : 640, padL = 6, padR = 6, padT = 22, padB = 22
  const plotW = W - padL - padR, plotH = height - padT - padB
  const lo = bars[0].x, hi = bars[bars.length - 1].x + bars[bars.length - 1].step
  const span = hi - lo
  const maxP = Math.max(...bars.map(b => b.p))
  const xOf = (v: number) => padL + ((v - lo) / span) * plotW
  const tick = Math.max(1, Math.round(span / 7 / 5) * 5) || 1
  const ticks: number[] = []
  for (let v = Math.ceil(lo / tick) * tick; v <= hi; v += tick) ticks.push(v)
  return (
    <div ref={box}>
    <svg viewBox={`0 0 ${W} ${height}`} className="gl-chart w-full" role="img" aria-label="Distribution of simulated results">
      {bars.map((b, i) => {
        const h = (b.p / maxP) * plotH
        const mid = b.x + b.step / 2
        const bright = line === undefined || side === 'none' ? true : side === 'Over' ? mid > line : mid < line
        const bx = xOf(b.x) + 1, by = padT + plotH - h, bwid = Math.max(1, (b.step / span) * plotW - 2), bh = Math.max(1, h)
        return <g key={i}><rect x={bx} y={by} width={bwid} height={bh} rx={2} fill={bright ? color : '#4a4741'} stroke="none" className={bright ? 'gl-b' : 'gl-b gl-dim'} /><Sheen x={bx} y={by} width={bwid} height={bh} rx={2} /></g>
      })}
      {line !== undefined && line >= lo && line <= hi && (
        <g>
          <line x1={xOf(line)} x2={xOf(line)} y1={padT - 6} y2={padT + plotH} stroke="#f4f4ee" strokeWidth={2} strokeDasharray="5 4" className="gl-mark gl-mark-w" />
          <text x={xOf(line)} y={12} textAnchor="middle" fontSize={12} fontWeight={800} fill="#f4f4ee">{line}{unit}</text>
        </g>
      )}
      {ticks.map(v => <text key={v} x={xOf(v)} y={height - 6} textAnchor="middle" fontSize={11} fill="#98948b">{v}</text>)}
    </svg>
    </div>
  )
}
