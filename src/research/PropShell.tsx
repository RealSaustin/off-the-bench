import { type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Sheen } from '../components/glass'
import { Link } from 'react-router-dom'
import { fair, pctText } from '../markets'
import { evAt, fmtAmericanText } from './userLine'
import { EvText } from './LineEditor'
import LineEditor from './LineEditor'
import { Avatar } from '../components/analyzer/Avatar'
import { Sheet } from '../components/Sheet'
import { useWidth } from '../ui'
import { CONF_LABEL, type PropsPred } from '../propsModel/model'
import type { Hit } from './hit'
import { groupPropSplits, type PropSplit } from './propSplits'
import type { MateSplitRow } from '../propsModel/context'

export const C_OVER = '#34d982'
export const C_UNDER = '#ff5d78'
const C_PUSH = '#98948b'
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))

/** Nearby half-point (or step) lines around the current one, for the ALT LINES sheet. */
export function nearbyLines(line: number, step = 0.5, eachSide = 4): number[] {
  const s = step > 0 ? step : 0.5
  const out: number[] = []
  for (let i = -eachSide; i <= eachSide; i++) {
    const v = Math.round((line + i * s) * 10) / 10
    if (v >= 0) out.push(v)
  }
  return out.length ? out : [Math.max(0, line)]
}

/** Basketball seasons are named by the year they end: 2027 is 2026-27. Football is a single year. */
export function seasonWindowLabel(season: number, kind: 'hoops' | 'football' = 'hoops'): string {
  if (kind === 'football') return String(season)
  return `${season - 1}-${String(season).slice(2)}`
}

/** Green at 50% or higher, pink below, matching the Statistics row. */
export function chanceColor(p: number): string {
  return p >= 0.5 ? C_OVER : C_UNDER
}

export function avgOrMedian(vals: number[], mode: 'avg' | 'med'): number | null {
  if (!vals.length) return null
  if (mode === 'avg') return vals.reduce((a, b) => a + b, 0) / vals.length
  const s = [...vals].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

export interface HeroBar {
  id: string
  v: number
  opp: string
  home: boolean
  sub: string
}

/** Hero game-by-game bars: value on top, vs/@ opponent and date under, orange line, y axis on the left. */
export function HeroBars({ bars, line, label, side = 'over', testId = 'game-bars' }: { bars: HeroBar[]; line: number; label: string; side?: 'over' | 'under'; testId?: string }) {
  const [box, cw] = useWidth<HTMLDivElement>()
  const n = bars.length
  if (!n) return <div className="px-4 py-10 text-center text-[13px] text-mute" data-testid="range-empty">No games in this range.</div>
  const L = 28, R = 46, T = 24, B = 42
  const minSlot = n <= 6 ? 48 : n <= 10 ? 31 : 26
  const minW = L + R + n * minSlot
  const W = Math.max(cw || 390, minW)
  const scrolls = cw > 0 && W > cw + 2
  const H = 268
  useEffect(() => { if (scrolls && box.current) box.current.scrollLeft = box.current.scrollWidth }, [scrolls, n, W, box])
  const vals = bars.map(b => b.v)
  const rawTop = Math.max(...vals, line, 1) * 1.16
  const stepN = [1, 2, 4, 5, 10, 20, 25, 50, 100].find(st => rawTop / st <= 5) ?? 100
  const top = Math.max(stepN, Math.ceil(rawTop / stepN) * stepN)
  const pw = W - L - R, ph = H - T - B
  const slot = pw / n, bw = Math.min(42, Math.max(10, slot * 0.62))
  const y = (v: number) => T + ph - (v / top) * ph
  const ticks = Array.from({ length: Math.round(top / stepN) + 1 }, (_, i) => i * stepN)
  return (
    <div>
      <div ref={box} className={scrolls ? 'no-scrollbar overflow-x-auto overscroll-x-contain' : ''} data-testid={testId}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="gl-chart block max-w-none" role="img" aria-label={label}>
          {ticks.map(t => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#2a2a2a" strokeWidth={1} />
              <text x={L - 5} y={y(t) + 3.5} textAnchor="end" fontSize={10} fill="#6e6a62">{fmt(t)}</text>
            </g>
          ))}
          {bars.map((b, i) => {
            const x = L + slot * i + (slot - bw) / 2
            // Green is a hit on the side shown: above the line for an over, below it for an under
            const col = b.v === line ? C_PUSH : (side === 'over' ? b.v > line : b.v < line) ? C_OVER : C_UNDER
            const h = Math.max(2, (b.v / top) * ph)
            const opp = b.home ? `vs ${b.opp}` : `@${b.opp}`
            const oppShown = slot < 32 ? (b.home ? b.opp : `@${b.opp}`) : opp
            return (
              <g key={b.id}>
                <title>{`${b.sub} ${opp}: ${fmt(b.v)}`}</title>
                <rect x={x} y={T + ph - h} width={bw} height={h} rx={3.5} fill={col} stroke="none" className="gl-b" />
                <Sheen x={x} y={T + ph - h} width={bw} height={h} rx={3.5} />
                {slot >= 22 && <text x={x + bw / 2} y={T + ph - h - 5} textAnchor="middle" fontSize={11} fontWeight={700} fill="#f4f4ee">{fmt(b.v)}</text>}
                <text x={x + bw / 2} y={H - B + 14} textAnchor="middle" fontSize={slot < 32 ? 8 : 10} fontWeight={700} fill="#c4c0b6">{oppShown}</text>
                <text x={x + bw / 2} y={H - B + 27} textAnchor="middle" fontSize={9} fill="#6e6a62">{b.sub}</text>
              </g>
            )
          })}
          <line x1={L} x2={W - R + 4} y1={y(line)} y2={y(line)} stroke="#0090e8" strokeWidth={6} className="gl-mark-glow" />
          <line x1={L} x2={W - R + 4} y1={y(line)} y2={y(line)} stroke="#0090e8" strokeWidth={2.25} className="gl-mark" />
          <rect x={W - R + 4} y={y(line) - 9} width={40} height={18} rx={9} fill="#0090e8" stroke="none" className="gl-tag" />
          <text x={W - R + 24} y={y(line) + 3.5} textAnchor="middle" fontSize={11} fontWeight={800} fill="#1d1d1d">{fmt(line)}</text>
        </svg>
      </div>
      {scrolls && <div className="px-3 pt-0.5 text-[11.5px] text-mute">← Swipe for older games</div>}
    </div>
  )
}

/** The short tag the dock shows in place of a price when nobody typed one */
export function dockLabel(src: string | undefined, custom?: boolean): string {
  if (custom) return 'your line'
  const t = (src ?? '').toLowerCase()
  if (t.includes('book')) return 'book line'
  if (t.includes('market')) return 'market line'
  if (t.includes('sim')) return 'sim line'
  if (t.includes('median')) return 'median line'
  return 'avg line'
}

export interface SimChance {
  p: number | null
  push?: number
  mean?: number
  median?: string
  n?: number
  note?: string
}

/** Slim two-chip row: Props model % and sim %, never blended. The only piece that is not in the reference. */
export function ChanceChips({
  pred, sim, side, line, showEv, odds, testId = 'chance-pair',
}: {
  pred: PropsPred | null
  sim: SimChance
  side: 'over' | 'under'
  line: number
  showEv?: boolean
  odds?: number
  testId?: string
}) {
  const propsP = pred?.ok ? (side === 'over' ? pred.pOver : pred.pUnder) : null
  const chip = (id: string, k: string, p: number | null, empty: string) => (
    <div data-testid={id} className="flex min-w-0 flex-1 items-baseline justify-between gap-2 rounded-full bg-white/[.05] px-3 py-1.5">
      <span className="truncate text-[10.5px] font-semibold uppercase tracking-[0.04em] text-mute">{k}</span>
      {p !== null
        ? <span className="display-num num text-[20px] leading-none" style={{ color: chanceColor(p) }} data-testid={id === 'props-model' ? 'props-p' : 'sim-p'}>{pctText(p, 0)}</span>
        : <span className="text-[11.5px] text-mute">{empty}</span>}
    </div>
  )
  return (
    <div data-testid={testId} className="px-3">
      <div className="flex gap-1.5">
        {chip('props-model', 'Props model', propsP, pred && !pred.ok ? 'Needs 5 games' : 'n/a')}
        {chip('sim-chance', 'Sim', sim.p, sim.note ?? 'No sim')}
      </div>
      {showEv && odds !== undefined && propsP !== null && (() => {
        const e = evAt(propsP, 0, odds)
        return <div className="mt-1"><EvText ev={e.ev} breakEven={e.breakEven} odds={odds} p={propsP} testId="props-ev" says="props model says" /></div>
      })()}
    </div>
  )
}

export interface WindowTab { id: string; label: string; hit: Hit }

function HitPctRow({ items, side, selected, onSelect }: { items: WindowTab[]; side: 'over' | 'under'; selected?: string; onSelect?(id: string): void }) {
  if (!items.length) return null
  const n = items.length
  const cols = n >= 6 ? 'grid-cols-6' : n === 5 ? 'grid-cols-5' : n === 4 ? 'grid-cols-4' : 'grid-cols-3'
  return (
    <div className={`grid ${cols} gap-0`} data-testid="hit-strip">
      {items.map(it => {
        const c = side === 'over' ? it.hit.over : it.hit.under
        const pct = it.hit.n ? c / it.hit.n : 0
        const color = it.hit.n ? (pct >= 0.5 ? C_OVER : C_UNDER) : undefined
        const on = selected === it.id
        return (
          <button key={it.id} type="button" onClick={() => onSelect?.(it.id)}
            className={`px-0.5 py-1.5 text-center ${on ? 'bg-white/[.05]' : ''}`}
            aria-pressed={on} data-testid={`stat-${it.id}`}>
            <div className={`truncate text-[10.5px] font-semibold ${on ? 'text-brand' : 'text-mute'}`}>{it.label}</div>
            <div className="num mt-0.5 text-[17px] font-extrabold leading-none" style={{ color }}>{it.hit.n ? `${Math.round(pct * 100)}%` : '—'}</div>
          </button>
        )
      })}
    </div>
  )
}

function IconX() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
      <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}
function IconFunnel() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M4 5h16l-6.2 8.2V18l-3.6 2v-6.8L4 5z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  )
}
function IconChevron() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
      <path d="M4.5 2.5L8 6 4.5 9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export interface MarketTab { id: string; label: string }
export interface SupportStat { k: string; values: number[]; fmt?(v: number): string }
export type { PropSplit }
export interface SheetSection { id: string; label: string; node: ReactNode }

export function PropSheet({
  variant = 'sheet',
  testId = 'research-player',
  closeTo,
  onClose,
  matchupTo,
  matchupLabel = 'Matchup',
  name, pos, team, teamColor, headshot, logo, status, injury,
  marketName,
  markets, marketId, onMarket,
  windows, windowId, onWindow,
  filter,
  side, onSide,
  line, odds, oddsSet, step = 0.5, onLine, onOdds, custom, onResetLine, srcLabel,
  showEv,
  pred, sim,
  bars, emptyChart,
  support,
  splits,
  insights,
  extras = [],
  banner,
  footerNote,
  share,
  mates,
  notes,
  live,
  dockExtra,
  bookBoard,
}: {
  variant?: 'sheet' | 'panel'
  testId?: string
  closeTo?: string
  onClose?: () => void
  matchupTo?: string
  matchupLabel?: string
  name: string
  pos?: string
  team: string
  teamColor: string
  headshot?: string
  logo?: string
  status?: string
  injury?: ReactNode
  marketName: string
  markets: MarketTab[]
  marketId: string
  onMarket(id: string): void
  windows: WindowTab[]
  windowId: string
  onWindow(id: string): void
  filter?: ReactNode
  side: 'over' | 'under'
  onSide(s: 'over' | 'under'): void
  line: number
  odds?: number
  /** True only when the user typed a price. Lines built from his average, median or the sim have no price, so none is shown. */
  oddsSet?: boolean
  step?: number
  onLine(v: number): void
  onOdds?(v: number): void
  custom?: boolean
  onResetLine?: () => void
  srcLabel?: string
  showEv?: boolean
  pred: PropsPred | null
  sim: SimChance
  bars: HeroBar[]
  emptyChart?: ReactNode
  support: SupportStat[]
  splits?: PropSplit[]
  insights?: ReactNode
  extras?: SheetSection[]
  banner?: ReactNode
  footerNote?: ReactNode
  share?: ReactNode
  /** With and without teammate rows at the shown line */
  mates?: MateSplitRow[]
  /** Matchup sentences shown at the top of Insights */
  notes?: string[]
  /** Live progress toward the line, while his game is on */
  live?: ReactNode
  /** Extra button in the bottom dock (add to slip) */
  dockExtra?: ReactNode
  bookBoard?: ReactNode
}) {
  const [filterOpen, setFilterOpen] = useState(false)
  const [altOpen, setAltOpen] = useState(false)
  const [mode, setMode] = useState<'avg' | 'med'>('avg')
  const [tab, setTab] = useState('statistics')
  const scroller = useRef<HTMLDivElement>(null)
  const sheet = variant === 'sheet'

  useEffect(() => {
    if (!sheet) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [sheet])

  const jump = (id: string) => {
    setTab(id)
    const el = scroller.current?.querySelector<HTMLElement>(`#sec-${id}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const alts = nearbyLines(line, step)
  const sideCol = side === 'over' ? C_OVER : C_UNDER
  const statusOn = status && !/active|^$/i.test(status)
  const tabs: { id: string; label: string }[] = [
    { id: 'statistics', label: 'Statistics' },
    { id: 'supporting', label: 'Supporting stats' },
    { id: 'insights', label: 'Insights' },
    ...(bookBoard ? [{ id: 'books', label: 'Books' }] : []),
    ...extras.map(e => ({ id: e.id, label: e.label })),
  ]

  const closeBtn = (
    <button type="button" aria-label="Close" onClick={onClose}
      className="grid h-9 w-9 place-items-center rounded-full bg-white/[.08] text-bone" data-testid="sheet-close">
      <IconX />
    </button>
  )

  const node = (
    <div className={sheet
      ? 'gl-sheet ps-sheet fixed inset-0 z-[80] flex flex-col bg-[#0c0c0c] text-bone'
      : 'gl-sheet gl-sheet-card relative flex flex-col overflow-hidden rounded-[16px] border border-white/[.06] bg-[#0c0c0c] text-bone'}
      data-testid={testId} data-variant={variant}>
      <header className="shrink-0 px-3 pt-[max(8px,var(--appbar-top))]">
        <div className="flex items-center justify-between gap-2 py-1.5">
          {closeTo ? <Link to={closeTo} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full bg-white/[.08] text-bone" data-testid="sheet-close"><IconX /></Link> : onClose ? closeBtn : <span className="h-9 w-9" />}
          {matchupTo
            ? <Link to={matchupTo} className="inline-flex min-h-[34px] items-center gap-0.5 rounded-full bg-white/[.08] px-3 text-[13px] font-semibold text-bone" data-testid="sheet-matchup">{matchupLabel} <IconChevron /></Link>
            : <span />}
        </div>
        <div className="flex items-center gap-2.5 pb-2.5 pt-0.5">
          <Avatar src={headshot} name={name} color={teamColor} size={48} team={team} logo={logo} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h1 className="display truncate text-[26px] leading-none sm:text-[32px]" data-testid="research-name">{name}</h1>
              {pos && <span className="text-[12.5px] font-semibold text-mute">{pos}</span>}
              {injury}
              {statusOn && !injury && <span className="chip !px-1.5 !py-0 !text-[10px] border border-warn/40 bg-warn/15 text-warn">{status}</span>}
            </div>
            <div className="mt-0.5 truncate text-[13px] text-mute">{marketName}</div>
          </div>
        </div>
      </header>

      {banner && <div className="shrink-0 px-3 pb-2">{banner}</div>}
      {live && <div className="shrink-0 px-3 pb-2" data-testid="sheet-live">{live}</div>}

      <div ref={scroller} className={`min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[148px] ${sheet ? 'ps-body' : ''}`}>
        <div className="flex items-center gap-1.5 px-3 pb-2">
          <div className="no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto" role="group" aria-label="Window" data-testid="window-pills">
            {windows.map(w => {
              const on = w.id === windowId
              return (
                <button key={w.id} type="button" aria-pressed={on} onClick={() => onWindow(w.id)}
                  className={`gl-pill shrink-0 rounded-full px-2.5 py-1.5 text-[12.5px] font-bold ${on ? 'gl-solid bg-brand text-ink-950' : 'bg-white/[.07] text-soft'}`}>
                  {w.label}
                </button>
              )
            })}
          </div>
          {filter && (
            <button type="button" aria-label="Filters" onClick={() => setFilterOpen(true)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/[.07] text-soft" data-testid="sheet-filter">
              <IconFunnel />
            </button>
          )}
        </div>

        <div className="no-scrollbar flex gap-4 overflow-x-auto border-b border-white/[.08] px-3" role="tablist" aria-label="Market" data-testid="market-tabs">
          {markets.map(m => {
            const on = m.id === marketId
            return (
              <button key={m.id} type="button" role="tab" aria-selected={on} onClick={() => onMarket(m.id)} data-testid="az-market"
                className={`relative shrink-0 py-2.5 text-[13.5px] font-bold ${on ? 'text-bone' : 'text-mute'}`}>
                {m.label}
                {on && <span className="absolute inset-x-0 -bottom-px h-[2px] bg-brand" />}
              </button>
            )
          })}
        </div>

        <section id="sec-statistics" className="scroll-mt-2 px-3 pt-3.5" data-testid="sec-statistics">
          <div className="text-[15px] font-extrabold tracking-[-0.01em]">Statistics</div>
          <div className="mt-1.5">
            <HitPctRow items={windows} side={side} selected={windowId} onSelect={onWindow} />
          </div>
        </section>

        <div className="pt-3">
          <ChanceChips pred={pred} sim={sim} side={side} line={line} showEv={showEv} odds={odds} />
        </div>

        <div className="gl-chart-card px-1 pt-3" data-testid="hero-chart">
          {emptyChart ?? <HeroBars bars={bars} line={line} side={side} label={`${name} ${marketName}, ${side} ${fmt(line)}`} />}
        </div>

        <section id="sec-supporting" className="scroll-mt-2 px-3 pt-5" data-testid="sec-supporting">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[15px] font-extrabold tracking-[-0.01em]">Supporting stats</div>
            <div className="flex rounded-full bg-white/[.07] p-[2px] text-[11.5px] font-bold" role="group" aria-label="Average or median">
              {(['avg', 'med'] as const).map(m => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
                  className={`rounded-full px-2.5 py-1 ${mode === m ? 'bg-brand text-ink-950' : 'text-mute'}`}>{m === 'avg' ? 'Average' : 'Median'}</button>
              ))}
            </div>
          </div>
          {support.length ? (
            <div className={`mt-2.5 grid gap-1 ${support.length >= 4 ? 'grid-cols-4' : support.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`} data-testid="support-stats">
              {support.map(s => {
                const v = avgOrMedian(s.values, mode)
                const show = v === null ? 'n/a' : (s.fmt ? s.fmt(v) : (Number.isInteger(+v.toFixed(1)) ? String(Math.round(v)) : v.toFixed(1)))
                return (
                  <div key={s.k} className="rounded-[10px] bg-white/[.04] px-1.5 py-2 text-center">
                    <div className="truncate text-[10.5px] font-semibold uppercase tracking-[0.04em] text-mute">{s.k}</div>
                    <div className={`num mt-0.5 font-extrabold ${v === null ? 'text-[13px] leading-[27px] text-mute' : 'text-[18px] text-bone'}`} title={v === null ? 'Unavailable for these games' : undefined} data-testid={v === null ? 'support-na' : undefined}>{show}</div>
                  </div>
                )
              })}
            </div>
          ) : (!splits?.length ? <div className="py-4 text-center text-[13px] text-mute">No supporting stats in this window.</div> : null)}
          {splits && splits.length > 0 && (
            <div className="mt-4 space-y-3.5" data-testid="prop-splits">
              {groupPropSplits(splits).map(g => (
                <div key={g.group}>
                  <div className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-mute">{g.group}</div>
                  <div className="overflow-hidden rounded-[12px] bg-white/[.04]">
                    {g.rows.map((s, i) => {
                      const v = avgOrMedian(s.values, mode)
                      const show = v === null ? '—' : (Number.isInteger(+v.toFixed(1)) ? String(Math.round(v)) : v.toFixed(1))
                      return (
                        <div key={s.id} data-testid={`prop-split-${s.id}`} data-applies={s.applies ? '1' : '0'}
                          className={`flex items-center justify-between gap-3 px-3.5 py-3 ${i ? 'border-t border-white/[.06]' : ''} ${s.applies ? 'bg-brand/[.14]' : ''}`}>
                          <div className="min-w-0">
                            <div className="text-[14px] font-semibold text-bone">{s.label}</div>
                            {s.applies && <div className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-bone/80">Tonight</div>}
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="num text-[18px] font-extrabold leading-none text-bone">{s.hits}/{s.n}</div>
                            <div className="mt-1 text-[11px] text-mute">{mode === 'med' ? 'med' : 'avg'} {show}</div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
          {mates && mates.length > 0 && <MateSplits rows={mates} side={side} mode={mode} />}
        </section>

        {bookBoard && (
          <section id="sec-books" className="scroll-mt-2 px-3 pt-5 pb-2" data-testid="sec-books">
            <div className="text-[15px] font-extrabold tracking-[-0.01em]">Books</div>
            <div className="mt-1.5 text-[12px] leading-snug text-mute">The number at the top of this page is the most common main line. Alt lines stay labeled and out of that number, the hit rate, and the edge.</div>
            {bookBoard}
          </section>
        )}

        <section id="sec-insights" className="scroll-mt-2 px-3 pt-5 pb-2" data-testid="sec-insights">
          <div className="text-[15px] font-extrabold tracking-[-0.01em]">Insights</div>
          <div className="mt-2 text-[13px] leading-snug text-soft">
            {notes && notes.length > 0 && <ul className="mb-3 space-y-1" data-testid="ctx-notes">{notes.map(n => <li key={n}>{n}</li>)}</ul>}
            {insights ?? <p className="text-mute">No extra insight for this prop.</p>}
          </div>
        </section>

        {extras.map(e => (
          <section key={e.id} id={`sec-${e.id}`} className="scroll-mt-2 px-3 pt-5 pb-2" data-testid={`extra-${e.id}`}>
            <div className="text-[15px] font-extrabold tracking-[-0.01em]">{e.label}</div>
            <div className="mt-2">{e.node}</div>
          </section>
        ))}

        {share && <div className="px-3 py-3">{share}</div>}
        {footerNote && <div className="px-3 pb-4 pt-2 text-[11.5px] leading-relaxed text-mute" data-testid="research-source">{footerNote}</div>}
      </div>

      <div className="gl-dock absolute inset-x-0 bottom-0 border-t border-white/[.08] bg-[#0c0c0c]/95 backdrop-blur-md pb-[max(8px,env(safe-area-inset-bottom))]" data-testid="sheet-dock">
        <div className="flex items-center gap-2 px-3 pt-2">
          <button type="button" onClick={() => onSide(side === 'over' ? 'under' : 'over')}
            className="gl-cta flex min-h-[48px] min-w-0 flex-1 items-center justify-center gap-3 rounded-full px-4 text-[17px] font-extrabold text-ink-950"
            style={{ background: sideCol }} data-testid="side-pill" aria-label={`Toggle side, currently ${side} ${fmt(line)}`}>
            <span className="capitalize">{side}</span>
            <span className="num">{fmt(line)}</span>
            {oddsSet && odds !== undefined
              ? <span className="num text-[14px] font-bold opacity-80" data-testid="dock-odds">{fmtAmericanText(odds)}</span>
              : <span className="text-[11px] font-extrabold uppercase tracking-[0.04em] opacity-70" data-testid="dock-src">{dockLabel(srcLabel, custom)}</span>}
          </button>
          <button type="button" onClick={() => setAltOpen(true)}
            className="shrink-0 rounded-full border border-white/20 px-3 py-3 text-[11px] font-extrabold tracking-[0.06em] text-bone" data-testid="alt-lines">
            ALT LINES
          </button>
          {dockExtra}
        </div>
        <div className="no-scrollbar mt-1 flex gap-4 overflow-x-auto px-3 pt-1" role="tablist" aria-label="Sections">
          {tabs.map(t => {
            const on = tab === t.id
            return (
              <button key={t.id} type="button" role="tab" aria-selected={on} onClick={() => jump(t.id)}
                className={`relative shrink-0 py-2 text-[12.5px] font-semibold ${on ? 'text-bone' : 'text-mute'}`}>
                {t.label}
                {on && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-brand" />}
              </button>
            )
          })}
        </div>
      </div>

      {filter && (
        <Sheet open={filterOpen} onClose={() => setFilterOpen(false)} title="Filters">{filter}</Sheet>
      )}
      <Sheet open={altOpen} onClose={() => setAltOpen(false)} title="Alt lines">
        <div className="px-2 pb-3" data-testid="alt-lines-sheet">
          {srcLabel && <div className="px-2 pb-2 text-[12px] text-mute">{custom ? 'Your line' : srcLabel}. Pick a nearby line, and every number on this page re-runs at it.</div>}
          <div className="grid grid-cols-3 gap-1.5">
            {alts.map(v => {
              const on = v === line
              const h = bars.length ? bars.filter(b => (side === 'over' ? b.v > v : b.v < v)).length : 0
              return (
                <button key={v} type="button" onClick={() => { onLine(v); setAltOpen(false) }}
                  className={`rounded-[12px] px-2 py-2.5 text-center ${on ? 'bg-brand text-ink-950' : 'bg-white/[.06] text-bone'}`}>
                  <div className="num text-[16px] font-extrabold">{fmt(v)}</div>
                  {bars.length > 0 && <div className={`text-[10.5px] ${on ? 'opacity-80' : 'text-mute'}`}>{h}/{bars.length} {side}</div>}
                </button>
              )
            })}
          </div>
          <div className="mt-3 px-1">
            <LineEditor line={line} step={step} custom={!!custom} srcLabel={srcLabel ?? 'Line'} onLine={onLine} onReset={onResetLine ?? (() => {})} odds={odds} oddsSet={!!oddsSet} onOdds={onOdds ?? (() => {})} label={`${side === 'over' ? 'Over' : 'Under'} line`} />
          </div>
        </div>
      </Sheet>
    </div>
  )
  if (sheet && typeof document !== 'undefined') return createPortal(node, document.body)
  return node
}

/* ── kept for existing tests and any leftover imports ── */

export function PlayerHead({
  name, team, teamColor, pos, number, status, injury, headshot, logo, nextGame, share, testId = 'player-head', size = 76,
}: {
  name: string
  team: string
  teamColor: string
  pos?: string
  number?: number | string
  status?: string
  injury?: ReactNode
  headshot?: string
  logo?: string
  nextGame?: ReactNode
  share?: ReactNode
  testId?: string
  size?: number
}) {
  const meta = [team, pos, number !== undefined && number !== '' ? `#${number}` : ''].filter(Boolean).join(' · ')
  const statusOn = status && !/active|^$/i.test(status)
  return (
    <div className="panel flex flex-wrap items-center gap-x-4 gap-y-3 p-3.5" data-testid={testId}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar src={headshot} name={name} color={teamColor} size={size} team={team} logo={logo} />
        <div className="min-w-0">
          <h1 className="display truncate text-[30px] leading-none sm:text-[40px]" data-testid="research-name">{name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-mute">
            <span>{meta}</span>
            {injury}
            {statusOn && !injury && <span className="chip !px-1.5 !py-0 !text-[10px] border border-warn/40 bg-warn/15 text-warn">{status}</span>}
          </div>
          {share}
        </div>
      </div>
      {nextGame && <div className="w-full text-[13px] text-soft sm:ml-auto sm:w-auto sm:text-right">{nextGame}</div>}
    </div>
  )
}

export function ChancePair(props: Parameters<typeof ChanceChips>[0]) {
  return <ChanceChips {...props} />
}

export function HitStrip({ items, side = 'over', testId = 'hit-strip' }: {
  items: { k: string; hit: Hit }[]
  side?: 'over' | 'under'
  testId?: string
}) {
  return <HitPctRow items={items.map(x => ({ id: x.k, label: x.k, hit: x.hit }))} side={side} />
}

export function SideToggle({ value, onChange }: { value: 'over' | 'under'; onChange(v: 'over' | 'under'): void }) {
  return (
    <div className="flex rounded-[10px] bg-white/[.05] p-[3px] text-[13px] font-bold" role="group" aria-label="Side" data-testid="side-toggle">
      {(['over', 'under'] as const).map(s => (
        <button key={s} type="button" aria-pressed={value === s} onClick={() => onChange(s)}
          className={`min-h-[36px] min-w-[72px] rounded-md px-3 capitalize ${value === s ? (s === 'over' ? 'bg-good text-ink-950' : 'bg-bad text-ink-950') : 'text-mute'}`}>{s}</button>
      ))}
    </div>
  )
}

export const EXTRA_KEY = 'offthebench.propdetail.open.v1'

export function parseOpenIds(raw: string | null | undefined): string[] {
  try {
    const v = JSON.parse(raw ?? '[]')
    return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []
  } catch { return [] }
}

/** Linemate style with or without rows: his games at this line with each teammate in and out. Teammates ruled out tonight come first. */
export function MateSplits({ rows, side, mode }: { rows: MateSplitRow[]; side: 'over' | 'under'; mode: 'avg' | 'med' }) {
  const f = (v: number) => (Number.isInteger(+v.toFixed(1)) ? String(Math.round(v)) : v.toFixed(1))
  const tone = (h: { hit: number; n: number }) => (h.n ? (h.hit / h.n >= 0.5 ? C_OVER : C_UNDER) : undefined)
  void mode
  return (
    <div className="mt-4" data-testid="mate-splits">
      <div className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-mute">With or without</div>
      <div className="overflow-hidden rounded-[12px] bg-white/[.04]">
        {rows.map((m, i) => (
          <div key={m.id} data-testid="mate-split" data-out={m.out ? '1' : '0'} className={`px-3.5 py-2.5 ${i ? 'border-t border-white/[.06]' : ''} ${m.out ? 'bg-white/[.04]' : ''}`}>
            <div className="flex items-center gap-2">
              <span className="min-w-0 truncate text-[13.5px] font-semibold text-bone">{m.name}</span>
              {m.out && <span className="shrink-0 rounded-full border border-bad/40 bg-bad/15 px-1.5 text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-bad">{m.status && !/^out$/i.test(m.status) ? m.status : 'Out'}</span>}
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {([['Without', m.without], ['With', m.with]] as const).map(([k, h]) => (
                <div key={k} className={`rounded-[9px] px-2.5 py-1.5 ${m.out && k === 'Without' ? 'bg-white/[.07] shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)]' : 'bg-white/[.03]'}`}>
                  <div className="text-[9.5px] font-bold uppercase tracking-[0.06em] text-mute">{k}{m.out && k === 'Without' ? ' · tonight' : ''}</div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-1">
                    <span className="num text-[16px] font-extrabold leading-none" style={{ color: tone(h) }}>{h.n ? `${h.hit}/${h.n}` : 'n/a'}</span>
                    <span className="num text-[11px] text-mute">{h.n ? `avg ${f(h.avg)}` : 'no games'}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1.5 text-[11px] leading-snug text-mute">{side === 'over' ? 'Overs' : 'Unders'} at this line in his games with and without each teammate. A teammate counts as out when the team played and he has no log for that game.</div>
    </div>
  )
}

export function toggleOpenId(open: string[], id: string): string[] {
  return open.includes(id) ? open.filter(x => x !== id) : [...open, id]
}

let openTick = 0
const openSubs = new Set<() => void>()
const notifyOpen = () => { openTick++; openSubs.forEach(f => f()) }
const readOpen = () => {
  try { return localStorage.getItem(EXTRA_KEY) } catch { return null }
}

export function useOpenSections(): { open: string[]; toggle(id: string): void; isOpen(id: string): boolean } {
  const raw = useSyncExternalStore(cb => { openSubs.add(cb); return () => { openSubs.delete(cb) } }, readOpen, () => null)
  const open = parseOpenIds(raw)
  const toggle = useCallback((id: string) => {
    const next = toggleOpenId(parseOpenIds(readOpen()), id)
    try { localStorage.setItem(EXTRA_KEY, JSON.stringify(next)) } catch { /* private mode */ }
    notifyOpen()
  }, [])
  return { open, toggle, isOpen: id => open.includes(id) }
}

export function ExtraFold({ id, title, children, testId }: { id: string; title: ReactNode; children: ReactNode; testId?: string }) {
  const { isOpen, toggle } = useOpenSections()
  const on = isOpen(id)
  return (
    <section className="panel overflow-hidden" data-testid={testId ?? `extra-${id}`}>
      <button type="button" aria-expanded={on} onClick={() => toggle(id)}
        className="flex min-h-[48px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left">
        <span className="text-[15px] font-extrabold tracking-[-0.01em] text-bone">{title}</span>
        <span className="shrink-0 text-[12.5px] font-semibold text-mute">{on ? 'Hide' : 'Show'}</span>
      </button>
      {on && <div className="border-t border-white/[.06]">{children}</div>}
    </section>
  )
}
