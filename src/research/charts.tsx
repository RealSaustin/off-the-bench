import { useEffect, type ReactNode } from 'react'
import { useWidth } from '../ui'
import { Sheen } from '../components/glass'
import type { GameRow } from './types'
import type { ResearchStat } from './stats'
import type { Hit } from './hit'
import { rolling } from './hit'

export const C_OVER = '#34d982'
export const C_UNDER = '#ff4d4d'
const C_PUSH = '#98948b'
const fmtDate = (d: number) => `${Math.floor((d % 10000) / 100)}/${d % 100}`
const fmtV = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))

/** Per game bars with the line drawn across. Green is over, red is under, grey is a push. Rows are oldest first. */
export function GameBars({ rows, stat, line, label }: { rows: GameRow[]; stat: ResearchStat; line: number; label: string }) {
  const [box, cw] = useWidth<HTMLDivElement>()
  const n = rows.length
  const many = n > 24
  const L = 34, R = 50, T = 22, B = 44
  // On a phone the chart draws at real size. Up to 24 games get at least 28px each and scroll sideways to the newest game.
  const minW = many ? 300 : L + R + n * 28
  const narrow = cw > 0 && cw < 760
  const W = narrow ? Math.max(cw, minW) : 760
  const scrolls = narrow && W > cw
  const H = narrow ? 240 : 250
  useEffect(() => { if (scrolls && box.current) box.current.scrollLeft = box.current.scrollWidth }, [scrolls, n, W, box])
  const vals = rows.map(stat.value)
  if (!vals.length) return <div className="px-4 py-10 text-center text-[13px] text-mute">No games in this range.</div>
  const rawTop = Math.max(...vals, line) * 1.12 || 1
  const stepN = [1, 2, 4, 5, 10, 20, 25, 50].find(st => rawTop / st <= 4) ?? 50
  const top = Math.max(stepN, Math.ceil(rawTop / stepN) * stepN)
  const pw = W - L - R, ph = H - T - B
  const slot = pw / vals.length, bw = Math.min(44, slot * 0.68)
  const y = (v: number) => T + ph - (v / top) * ph
  const ticks = Array.from({ length: Math.round(top / stepN) + 1 }, (_, i) => i * stepN)
  const fs = narrow ? 1.12 : 1
  return (
    <div>
      <div ref={box} className={narrow ? 'no-scrollbar overflow-x-auto overscroll-x-contain' : ''}>
        <svg viewBox={`0 0 ${W} ${H}`} {...(narrow ? { width: W, height: H } : {})} className={narrow ? 'block max-w-none' : 'block h-auto w-full'} role="img" aria-label={label} data-testid="game-bars" data-gl="1">
          {ticks.map(t => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#2c2c2c" strokeWidth={1} /><text x={L - 6} y={y(t) + 3.5} textAnchor="end" fontSize={10 * fs} fill="#98948b">{fmtV(t)}</text></g>)}
          {vals.map((v, i) => {
            const r = rows[i]
            const x = L + slot * i + (slot - bw) / 2
            const col = v > line ? C_OVER : v < line ? C_UNDER : C_PUSH
            const h = Math.max(2, (v / top) * ph)
            return (
              <g key={r.eventId}>
                <title>{`${fmtDate(r.date)} ${r.home ? 'vs' : '@'} ${r.opp}: ${fmtV(v)} ${stat.label} in ${Math.round(r.min)} min${r.win === null ? '' : r.win ? ', W' : ', L'}`}</title>
                <rect x={x} y={T + ph - h} width={bw} height={h} rx={3} fill={col} stroke="none" className="gl-b" />
                <Sheen x={x} y={T + ph - h} width={bw} height={h} rx={3} />
                {!many && <text x={x + bw / 2} y={T + ph - h - 5} textAnchor="middle" fontSize={11 * fs} fontWeight={700} fill="#f4f4ee">{fmtV(v)}</text>}
                {!many && <text x={x + bw / 2} y={H - B + 14 * fs} textAnchor="middle" fontSize={(vals.length > 12 && !narrow ? 9 : 10.5) * fs} fontWeight={700} fill="#c4c0b6">{r.home ? '' : '@'}{r.opp}</text>}
                {!many && (vals.length <= 14 || narrow) && <text x={x + bw / 2} y={H - B + 28 * fs} textAnchor="middle" fontSize={9.5 * fs} fill="#98948b">{fmtDate(r.date)}</text>}
                {many && i % (narrow ? 8 : 5) === 0 && <text x={x + bw / 2} y={H - B + 14} textAnchor="middle" fontSize={9 * fs} fill="#98948b">{fmtDate(r.date)}</text>}
              </g>
            )
          })}
          <line x1={L} x2={W - R + 6} y1={y(line)} y2={y(line)} stroke="#0090e8" strokeWidth={6} className="gl-mark-glow" />
          <line x1={L} x2={W - R + 6} y1={y(line)} y2={y(line)} stroke="#0090e8" strokeWidth={2.5} strokeDasharray="7 5" className="gl-mark" />
          <rect x={W - R + 6} y={y(line) - 10} width={42} height={20} rx={10} fill="#0090e8" stroke="none" className="gl-tag" />
          <text x={W - R + 27} y={y(line) + 4} textAnchor="middle" fontSize={12} fontWeight={800} fill="#1d1d1d">{fmtV(line)}</text>
        </svg>
      </div>
      {scrolls && <div className="px-3 pt-1 text-[12px] text-mute" data-testid="chart-scroll-hint">← Swipe for older games</div>}
    </div>
  )
}

/** One value per game as dots with a trailing average line over the top. */
export function TrendLine({ rows, value, k = 5, color = '#0090e8', unit = '', label, line }: { rows: GameRow[]; value(r: GameRow): number; k?: number; color?: string; unit?: string; label: string; line?: number }) {
  const [box, cw] = useWidth<HTMLDivElement>()
  const W = cw ? Math.max(260, Math.min(cw, 360)) : 360, H = 150, L = 32, R = 10, T = 12, B = 8
  const vals = rows.map(value)
  if (vals.length < 2) return <div className="px-4 py-8 text-center text-[12.5px] text-mute">Not enough games yet.</div>
  const avg = rolling(vals, k)
  const lo = Math.min(...vals, ...(line === undefined ? [] : [line])), hi = Math.max(...vals, ...(line === undefined ? [] : [line]))
  const pad = (hi - lo) * 0.12 || 1
  const min = Math.max(0, lo - pad), max = hi + pad
  const pw = W - L - R, ph = H - T - B
  const x = (i: number) => L + (vals.length === 1 ? pw / 2 : (i / (vals.length - 1)) * pw)
  const y = (v: number) => T + ph - ((v - min) / (max - min)) * ph
  const path = (xs: number[]) => xs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')
  const last = vals[vals.length - 1]
  return (
    <div ref={box}>
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={label} data-testid="trend-line">
      {[min, (min + max) / 2, max].map((t, i) => <g key={i}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#2c2c2c" /><text x={L - 5} y={y(t) + 3.5} textAnchor="end" fontSize={10.5} fill="#98948b">{Math.round(t * 10) / 10}</text></g>)}
      {line !== undefined && <line x1={L} x2={W - R} y1={y(line)} y2={y(line)} stroke="#0090e8" strokeWidth={1.5} strokeDasharray="5 4" opacity={0.8} />}
      <path d={path(vals)} fill="none" stroke="#5a5750" strokeWidth={1.5} />
      {vals.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={vals.length > 40 ? 1.6 : 2.8} fill="#c4c0b6" stroke="#1d1d1d" strokeWidth={1}><title>{`${fmtDate(rows[i].date)} ${rows[i].home ? 'vs' : '@'} ${rows[i].opp}: ${Math.round(v * 10) / 10}${unit}`}</title></circle>)}
      <path d={path(avg)} fill="none" stroke={color} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(vals.length - 1)} cy={y(avg[avg.length - 1])} r={4.5} fill={color} stroke="none" />
    </svg>
    <div className="mt-1.5 text-[12px] text-mute">Blue is the {k} game average, <b className="num text-bone">{Math.round(avg[avg.length - 1] * 10) / 10}{unit}</b> now. Latest game <b className="num text-bone">{Math.round(last * 10) / 10}{unit}</b>.</div>
    </div>
  )
}

/** Tiny trend of the last games with dots colored against the line. */
export function Sparkline({ values, line, width = 120, height = 34 }: { values: number[]; line: number; width?: number; height?: number }) {
  if (values.length < 2) return null
  const lo = Math.min(...values, line), hi = Math.max(...values, line)
  const x = (i: number) => 4 + (i / (values.length - 1)) * (width - 8)
  const y = (v: number) => 4 + (1 - (v - lo) / (hi - lo || 1)) * (height - 8)
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Trend of the last games" data-testid="sparkline">
      <line x1={0} x2={width} y1={y(line)} y2={y(line)} stroke="#0090e8" strokeDasharray="3 3" strokeWidth={1} opacity={0.8} />
      <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="#98948b" strokeWidth={1.5} />
      {values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={3} fill={v > line ? C_OVER : v < line ? C_UNDER : C_PUSH} stroke="#1d1d1d" strokeWidth={1} />)}
    </svg>
  )
}

/** A hit rate row: label, a bar split into over (green) and under (red), and the counts. */
export function HitRow({ label, note, hit, side = 'over', testId }: { label: ReactNode; note?: string; hit: Hit; side?: 'over' | 'under'; testId?: string }) {
  const empty = hit.n === 0
  const pct = side === 'over' ? hit.overPct : hit.underPct
  const count = side === 'over' ? hit.over : hit.under
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 px-3 py-2.5 sm:grid-cols-[minmax(86px,128px)_1fr_112px] sm:px-4 sm:py-2" data-testid={testId}>
      <div className="min-w-0 leading-tight order-1"><div className="truncate text-[14px] font-bold sm:text-[13px]">{label}</div>{note && <div className="text-[12px] text-mute sm:text-[10.5px]">{note}</div>}</div>
      <div className="gl-track col-span-2 flex h-4 overflow-hidden rounded-full border border-line bg-ink-950 order-3 sm:order-2 sm:col-span-1" role="img" aria-label={empty ? 'No games' : `${hit.over} over, ${hit.under} under${hit.push ? `, ${hit.push} push` : ''}`}>
        {!empty && <>
          <span className="gl-fill" style={{ width: `${hit.overPct * 100}%`, background: C_OVER }} />
          {hit.push > 0 && <span className="gl-fill" style={{ width: `${(hit.push / hit.n) * 100}%`, background: C_PUSH }} />}
          <span className="gl-fill" style={{ width: `${hit.underPct * 100}%`, background: C_UNDER }} />
        </>}
      </div>
      <div className="num order-2 text-right leading-tight sm:order-3 sm:w-[112px]">
        {empty ? <span className="text-[12px] text-mute">no games</span> : <>
          <span className="text-[17px] font-extrabold sm:text-[15px]" style={{ color: pct >= 0.6 ? C_OVER : pct <= 0.4 ? C_UNDER : undefined }}>{Math.round(pct * 100)}%</span>
          <span className="ml-1.5 text-[12px] text-soft sm:text-[11.5px]">{count}/{hit.n}</span>
          <div className="text-[12px] text-mute sm:text-[10.5px]">{side === 'over' ? `${hit.under} under` : `${hit.over} over`}{hit.push ? `, ${hit.push} push` : ''}</div>
        </>}
      </div>
    </div>
  )
}

/** Color for a hit rate chip. Strong over is green, strong under (a low over rate) is red, the middle stays quiet. */
export function rateTone(p: number | null): string {
  if (p === null) return 'border-ink-600 text-mute'
  if (p >= 0.8) return 'border-good/70 bg-good/15 text-good'
  if (p >= 0.6) return 'border-good/40 text-good'
  if (p <= 0.2) return 'border-bad/70 bg-bad/15 text-bad'
  if (p <= 0.4) return 'border-bad/40 text-bad'
  return 'border-ink-600 text-soft'
}

/** A hit rate chip: window label, the fraction and the percent. Over rate by default. */
export function RateChip({ label, h, side = 'over', title, className = '' }: { label?: string; h: Hit | null; side?: 'over' | 'under'; title?: string; className?: string }) {
  const p = h && h.n ? (side === 'over' ? h.overPct : h.underPct) : null
  const hits = h ? (side === 'over' ? h.over : h.under) : 0
  return (
    <span className={`num inline-flex items-center gap-1.5 rounded-md border bg-ink-900 px-2 py-0.5 text-[12.5px] leading-tight ${rateTone(p)} ${className}`} title={title ?? (h ? `${hits} ${side} in ${h.n} games` : undefined)} data-testid="rate-chip">
      {label && <span className="text-[12px] font-semibold opacity-80">{label}</span>}
      {h && p !== null ? <><b>{hits}/{h.n}</b><span className="text-[11.5px] opacity-80">{Math.round(p * 100)}%</span></> : <span className="text-[11.5px]">none</span>}
    </span>
  )
}

/** The last games as small bars with the line across. Green is over, red is under. Oldest on the left. */
export function MiniBars({ values, line, width = 200, height = 56, neutral = false, label }: { values: { v: number; date: number; opp: string; home: boolean }[]; line?: number; width?: number; height?: number; neutral?: boolean; label: string }) {
  if (!values.length) return null
  const top = Math.max(...values.map(x => x.v), line ?? 0) * 1.1 || 1
  const slot = width / values.length, bw = Math.max(3, slot * 0.7)
  const y = (v: number) => height - 2 - (v / top) * (height - 6)
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full" role="img" aria-label={label} data-gl="1" data-testid="mini-bars" preserveAspectRatio="xMidYMid meet">
      {values.map((x, i) => {
        const col = neutral ? '#5a5750' : line === undefined ? '#5a5750' : x.v > line ? C_OVER : x.v < line ? C_UNDER : C_PUSH
        const yy = y(x.v)
        return <rect key={i} x={i * slot + (slot - bw) / 2} y={yy} width={bw} height={Math.max(2, height - 2 - yy)} rx={2} fill={col} stroke="none" className="gl-b"><title>{`${fmtDate(x.date)} ${x.home ? 'vs' : '@'} ${x.opp}: ${fmtV(x.v)}`}</title></rect>
      })}
      {line !== undefined && <line x1={0} x2={width} y1={y(line)} y2={y(line)} stroke="#0090e8" strokeWidth={1.8} strokeDasharray="5 4" className="gl-mark" />}
    </svg>
  )
}
