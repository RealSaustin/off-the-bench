import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Sheet, Select } from '../components/Sheet'
import { Avatar } from '../components/analyzer/Avatar'
import { teamLogo } from '../logos'
import type { AzMarket, AzPick } from '../components/analyzer/types'
import { agoLabel, linkFor, loadReal, priceText, type RealFeed, type RealLeague } from './realOdds'
import { BookMark, BOOK_NAME } from './BookMark'
export { BOOK_NAME }
import {
  bookSortLean, bookSortValue, buildBoard, decimal, defaultBoardPref, DEFAULT_ENTRY, entryBreakEven, entryEV, entryLabel, KIND_LABEL, legalCounts, legWarnings, PICKEM, REF_BE, REF_BOOKS, refGraded, toneOf, type BoardPref, type PayoutTag,
  type App, type Entry, type EntryKind, type Leg, type Side, type TargetRow, type Tone,
} from './edges'
import { fmtAmerican, fmtHit, fmtMoney, hitTone, legBreakEven, slipKindOf, slipTotals, type SlipInput } from './shareSlip'
import { shareSlipCard } from '../lib/shareSlipCard'

/** Good and bad are the app-wide green and red; yellow is the borderline tone */
const GOOD = '#34D27B', WARN = '#FFC46B', BAD = '#FF5A52'
const TONE: Record<NonNullable<Tone>, string> = { green: GOOD, yellow: WARN, red: BAD }
const TAG_LABEL: Record<PayoutTag, string> = { demon: 'Demon', goblin: 'Goblin', higher: 'Higher', lower: 'Lower' }
/** Target and column order. */
export const BOOK_ORDER = ['PP', 'UD', 'P6', 'DK', 'FD', 'MGM', 'CZR', 'FAN', 'SCR', 'KAL', 'PLY', 'NOV', 'PRX', 'UDP']
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
const pctTxt = (p: number) => `${p >= 0 ? '+' : ''}${(p * 100).toFixed(1)}%`
const pct1 = (p: number) => `${(p * 100).toFixed(1)}%`
const isApp = (b: string): b is App => b === 'PP' || b === 'UD'
/** American odds of a chance, no vig */
const fairAm = (p: number) => (p <= 0 || p >= 1 ? null : p >= 0.5 ? Math.round(-100 * p / (1 - p)) : Math.round(100 * (1 - p) / p))
const ageTxt = (m: number) => (m < 1 ? 'now' : m < 60 ? `${Math.round(m)}m` : `${Math.floor(m / 60)}h`)

type SortKey = 'mkt' | 'otb' | 'diff' | 'start' | 'hit' | 'line' | 'player' | 'stat' | 'age'
type Dir = 'desc' | 'asc'
const SORTS: { id: SortKey; label: string }[] = [{ id: 'mkt', label: 'Edge' }, { id: 'hit', label: '% to hit' }, { id: 'otb', label: 'OTB edge' }, { id: 'diff', label: 'Line diff' }, { id: 'start', label: 'Start time' }, { id: 'age', label: 'Line age' }, { id: 'player', label: 'Player' }, { id: 'stat', label: 'Stat' }]
const ASC_FIRST = new Set<SortKey>(['player', 'stat', 'start', 'age'])
type Win = 'today' | 'h24' | 'all'
interface Settings {
  /** Targets: the apps and books the user plays at */
  mine: string[]
  /** Compare against: the sportsbooks behind the market line and hit % */
  refs: string[]
  target: string; entries: Record<App, Entry>
  minPoints: number; side: 'either' | Side; team: string
  /** +EV plays: off, or the smallest edge to show (0 = any positive) */
  ev: number | null
  showDiscrep: boolean; diffOnly: boolean; minDiff: number; minOtb: number | null
  win: Win; sort: SortKey; dir: Dir
  /** When set, rows are sorted by this book's line vs the market for the recommended side; existing column sorts are off */
  bookSort: string | null
  targetPrefs: Record<string, BoardPref>
  /** Hide lines that last changed more than this many minutes ago; 0 = show every age */
  maxAge: number
  agg: 'median' | 'mean'; appsInLine: boolean
  /** Sportsbook targets: the shortest and longest price to show, American odds */
  minOdds: number | null; maxOdds: number | null
  /** Pick'em: show Demon / Goblin / higher / lower payout tiers. Off = only the standard even-payout line. */
  showAdjusted: boolean
}
const DEFAULTS: Settings = {
  mine: [...BOOK_ORDER], refs: [...REF_BOOKS], target: 'PP', entries: { ...DEFAULT_ENTRY }, minPoints: 2, side: 'either', team: 'all', ev: null,
  showDiscrep: true, diffOnly: false, minDiff: 0, minOtb: null, win: 'all', sort: 'mkt', dir: 'desc', bookSort: null, targetPrefs: {}, maxAge: 360, agg: 'median', appsInLine: false, minOdds: null, maxOdds: null, showAdjusted: false,
}
const LS = 'otb.edges.v3'
function load(): Settings {
  for (const k of [LS, 'otb.edges.v2']) {
    try {
      const s = JSON.parse(localStorage.getItem(k) ?? 'null')
      if (s && Array.isArray(s.mine) && typeof s.target === 'string') {
        const m = { ...DEFAULTS, ...s, entries: { ...DEFAULTS.entries, ...s.entries } } as Settings
        delete (m as unknown as Record<string, unknown>).stale; delete (m as unknown as Record<string, unknown>).evOnly; delete (m as unknown as Record<string, unknown>).minEdge
        if (!Array.isArray(m.refs) || !m.refs.length) m.refs = [...REF_BOOKS]
        // Users who still have the old all-books default get the new exchanges; a custom subset is left alone.
        const PREV_MINE = ['PP', 'UD', 'P6', 'DK', 'FD', 'MGM', 'CZR', 'FAN', 'SCR']
        if (PREV_MINE.every(b => m.mine.includes(b))) m.mine = [...m.mine, ...BOOK_ORDER.filter(b => !m.mine.includes(b))]
        if (!SORTS.some(x => x.id === m.sort)) m.sort = 'mkt'
        if (m.bookSort && !BOOK_ORDER.includes(m.bookSort)) m.bookSort = null
        if (!m.targetPrefs || typeof m.targetPrefs !== 'object' || Array.isArray(m.targetPrefs)) m.targetPrefs = {}
        if (!m.targetPrefs[m.target]) {
          const d = defaultBoardPref(m.target)
          m.targetPrefs = { ...m.targetPrefs, [m.target]: d }
          m.sort = d.sort
          m.dir = d.dir
          m.bookSort = d.bookSort
          m.minOdds = d.minOdds
          m.maxOdds = d.maxOdds
        }
        return m
      }
    } catch { /* first run */ }
  }
  return DEFAULTS
}

export interface EdgeMeta { name: string; team: string; teamColor: string; pos: string; opp: string; home: boolean; when: string; headshot?: string; logo?: string; teamId?: string }
export interface EdgeBoardProps {
  sport: string
  feed: RealFeed | null
  /** The slate's games with start times; started games are left out (the feed is pregame only) */
  games: { id: string; label: string; ms: number }[]
  game: string
  q: string
  meta(playerId: string, gameId: string): EdgeMeta | null
  market(stat: string): AzMarket | null
  simSide?(gameId: string, playerId: string, stat: string, L: number, side: Side): number | undefined
  simMean?(gameId: string, playerId: string, stat: string): number | undefined
  onOpen(key: string): void
  /** True when this sport has lines, but they are older than 5 minutes and hidden */
  updating?: boolean
}

const LG: Record<string, RealLeague> = { NBA: 'nba', NFL: 'nfl', CBB: 'cbb', CFB: 'cfb' }
/** Tap to pull the newest lines now instead of waiting for the next minute's reload */
function RefreshLines({ sport }: { sport: string }) {
  const lg = LG[sport.toUpperCase()]
  const [busy, setBusy] = useState(false)
  if (!lg) return null
  const go = async () => {
    if (busy) return
    setBusy(true)
    const t0 = Date.now()
    try { await loadReal(lg, true) } finally { setTimeout(() => setBusy(false), Math.max(0, 600 - (Date.now() - t0))) }
  }
  return (
    <button type="button" onClick={go} disabled={busy} aria-label="Refresh lines" data-testid="edge-refresh" className="inline-flex min-h-[30px] items-center gap-1 rounded-[9px] border border-white/10 bg-white/5 px-2 text-[11px] font-bold text-bone active:bg-white/10 disabled:opacity-70">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={busy ? 'animate-spin' : ''} aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 4v5h-5" /></svg>
      {busy ? 'Refreshing' : 'Refresh'}
    </button>
  )
}

/** Pick key for a board row: opens the usual player prop sheet at the target's line and side */
export const edgeKey = (r: { gameId: string; playerId: string; stat: string }, side: Side, line: number) => `edge:${r.gameId}|${r.playerId}|${r.stat}|${side}|${line}`
/** The AzPick the player sheet needs for a board row, from the feed (plus the sim when there is one) */
export function edgePick(key: string, feed: RealFeed | null, meta: EdgeBoardProps['meta'], market: EdgeBoardProps['market'], simMean?: EdgeBoardProps['simMean'], simSide?: EdgeBoardProps['simSide']): AzPick | null {
  if (!key.startsWith('edge:') || !feed) return null
  const [gameId, playerId, stat, side, lineS] = key.slice(5).split('|')
  const real = feed.byKey.get(`${gameId}.${playerId}.${stat}`)
  const m = meta(playerId, gameId), mk = market(stat)
  if (!real || !m || !mk) return null
  const line = Number.isFinite(Number(lineS)) ? Number(lineS) : real.line
  const sd: Side = side === 'under' ? 'under' : 'over'
  return {
    key, playerId, gameId, ...m, market: mk, line, lineSrc: 'real', real, side: sd,
    simMean: simMean?.(gameId, playerId, stat) ?? real.line, avg: real.line, simP: simSide?.(gameId, playerId, stat, line, sd) ?? 0.5, l10: { hit: 0, n: 0 }, recent: [],
  }
}

// ---- Table geometry (px). Header and rows share it so they scroll together.
const W = { player: 144, stat: 68, line: 56, hit: 68, edge: 62, otb: 58, fair: 54, diff: 48, age: 44, book: 58 }
const FIXED = W.stat + W.line + W.hit + W.edge + W.otb + W.fair + W.diff + W.age
/** Player and book column widths: the base widths on a phone, stretched to fill a wide screen so every book shows without sideways scroll */
interface ColW { player: number; book: number }
const CELL = 'flex shrink-0 flex-col items-center justify-center text-center'

function Chip({ on, onClick, children, testId, title }: { on: boolean; onClick(): void; children: ReactNode; testId?: string; title?: string }) {
  return <button type="button" aria-pressed={on} onClick={onClick} data-testid={testId} title={title}
    className={`gl-pill inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-[7px] text-[12.5px] font-bold transition-colors ${on ? 'border-brand/60 bg-brand/[.14] text-bone' : 'border-white/[.07] bg-white/[.035] text-soft hover:bg-white/[.06]'}`}>{children}</button>
}
function Opt<T extends string | number | null>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange(v: T): void }) {
  return (
    <div>
      <div className="mb-1.5 text-[12px] font-semibold text-mute">{label}</div>
      <div className="flex flex-wrap gap-1.5">{options.map(([v, l]) => <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={`min-h-[40px] min-w-[52px] rounded-[12px] px-3 text-[13px] font-bold ${value === v ? 'bg-brand text-ink-950' : 'bg-white/[.06] text-bone'}`}>{l}</button>)}</div>
    </div>
  )
}
const SEL = 'min-h-[36px] max-w-[190px] shrink-0 rounded-[10px] border border-white/[.08] bg-white/[.045] px-3 text-[12.5px] font-bold text-bone'

interface Shown { r: TargetRow; m: EdgeMeta; mk: AzMarket; ms: number; tone: Tone }

/** The book whose number is best for the side: the lowest line for an over, the highest for an under, then the best price */
function bestBook(r: TargetRow, cols: string[]): string | null {
  const cand = r.books.filter(b => cols.includes(b.book))
  if (cand.length < 2) return null
  const px = (b: typeof cand[number]) => { const p = r.side === 'over' ? b.over : b.under; return p === null ? 0 : decimal(p) }
  const sc = (b: typeof cand[number]) => (r.side === 'over' ? -b.line : b.line)
  const top = Math.max(...cand.map(sc))
  const tied = cand.filter(b => sc(b) === top)
  if (tied.length === cand.length && new Set(cand.map(px)).size === 1) return null
  return tied.sort((a, b) => px(b) - px(a))[0].book
}

function Row({ x, cols, open, bw, ww, appsInLine, bookSort, onToggle, onDetail, add }: { x: Shown; cols: string[]; open: boolean; bw: number; ww: ColW; appsInLine: boolean; bookSort?: string | null; onToggle(): void; onDetail(): void; add?: { on: boolean; disabled: boolean; toggle(): void } }) {
  const { r, m, mk, tone } = x
  const byBook = new Map(r.books.map(b => [b.book, b]))
  const lean = bookSort ? bookSortLean(r, bookSort) : null
  const sideP = (b: { over: number | null; under: number | null }, side: 'over' | 'under' = r.side) => (side === 'over' ? b.over : b.under)
  const link = linkFor(r.target, r.side)
  const best = bestBook(r, cols)
  const tp = sideP(r.target)
  const fair = r.hit === null ? null : fairAm(r.hit)
  const total = ww.player + FIXED + cols.length * ww.book
  const sideCol = r.side === 'over' ? GOOD : BAD
  return (
    <div className="border-b border-white/[.05]" data-testid="edge-row">
      <div className="flex" style={{ width: total }}>
        <div className="sticky left-0 z-[2] flex shrink-0 items-center gap-1.5 bg-[#171717] py-2 pl-2 pr-1.5 shadow-[1px_0_0_rgba(255,255,255,.06)]" style={{ width: ww.player }}>
          {add && <button type="button" onClick={add.toggle} disabled={add.disabled && !add.on} aria-pressed={add.on} aria-label={add.on ? 'Remove from entry' : 'Add to entry'} data-testid="edge-add"
            className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border text-[14px] font-bold leading-none ${add.on ? 'border-brand bg-brand text-ink-950' : 'border-white/[.14] bg-white/[.05] text-bone disabled:opacity-30'}`}>{add.on ? '✓' : '+'}</button>}
          <button type="button" onClick={onToggle} aria-expanded={open} data-testid="edge-open" className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
            <Avatar src={m.headshot} name={m.name} color={m.teamColor} size={26} team={m.team} logo={m.logo ?? teamLogo(m.team, undefined, { id: m.teamId })} />
            <span className="min-w-0 flex-1 leading-tight">
              <b className="block truncate text-[12px]">{m.name}</b>
              <span className="block truncate text-[9.5px] text-mute">{m.team} {m.home ? 'vs' : '@'} {m.opp}</span>
              <span className="block truncate text-[9.5px] text-mute">{m.when}</span>
            </span>
          </button>
        </div>
        <button type="button" onClick={onToggle} tabIndex={-1} aria-hidden className="flex shrink-0 items-stretch text-left" style={{ width: total - ww.player }}>
          <span className={CELL} style={{ width: W.stat }}>
            <span className="max-w-full truncate px-0.5 text-[11.5px] font-semibold text-bone">{mk.label}</span>
            <span className="text-[11px] font-extrabold" style={{ color: sideCol }}>{r.side === 'over' ? 'Over' : 'Under'}</span>
          </span>
          <span className={`${CELL} border-x border-brand/25 bg-brand/[.07]`} style={{ width: W.line }} data-testid="edge-line">
            <b className="num text-[14px] text-bone">{fmt(r.target.line)}</b>
            {tp !== null && !PICKEM.has(r.target.book) && <span className="num text-[10px] font-semibold text-soft">{priceText(tp)}</span>}
            {r.tag && <span className="text-[8px] font-extrabold uppercase tracking-wide text-mute" data-testid="edge-tag">{TAG_LABEL[r.tag]}</span>}
          </span>
          <span className={CELL} style={{ width: W.hit }}>
            {r.hit === null ? <span className="num text-[12px] text-mute">—</span>
              : <span className="num text-[13px] font-extrabold" style={{ color: tone ? TONE[tone] : '#c4c0b6' }} data-testid="edge-hit" data-tone={tone ?? ''} data-src={r.hitSrc ?? ''} title={r.hitSrc === 'est' ? 'Estimated from nearby book lines' : r.hitSrc === 'single' ? 'From 1 book' : undefined}>{r.hitSrc === 'est' ? '~' : ''}{(r.hit * 100).toFixed(2)}%</span>}
          </span>
          <span className={CELL} style={{ width: W.edge }}>
            {refGraded(r) || (r.modified && !r.priceBe) ? <span className="text-[12px] text-mute" title="No verified payout table for this pick, so no edge number" data-testid="edge-pct-ref">·</span>
              : <span className="num text-[12.5px] font-extrabold" style={{ color: r.mktEdge === null ? '#98948b' : r.mktEdge > 0 ? GOOD : BAD }} data-testid="edge-pct">{r.mktEdge === null ? '—' : pctTxt(r.mktEdge)}</span>}
          </span>
          <span className={CELL} style={{ width: W.otb }}>
            <span className="num text-[12px] font-bold" style={{ color: r.otbEdge === null ? '#98948b' : r.otbEdge > 0 ? GOOD : BAD }}>{r.otbEdge === null ? '—' : pctTxt(r.otbEdge)}</span>
          </span>
          <span className={CELL} style={{ width: W.fair }}><span className="num text-[11.5px] font-semibold text-soft">{fair === null ? '—' : priceText(fair)}</span></span>
          <span className={CELL} style={{ width: W.diff }}>
            <span className="num text-[11.5px] font-bold" style={{ color: r.diff ? (r.diff > 0 ? GOOD : BAD) : '#98948b' }}>{r.diff === null ? '—' : r.diff === 0 ? '0' : `${r.diff > 0 ? '+' : ''}${fmt(r.diff)}`}</span>
          </span>
          <span className={CELL} style={{ width: W.age }}><span className="num text-[10.5px] font-semibold text-mute" data-testid="edge-updated">{ageTxt(r.updated)}</span></span>
          {cols.map(c => {
            const b = byBook.get(c), tgt = c === r.target.book
            const leanHere = lean && bookSort === c
            const showSide = leanHere ? lean.side : r.side
            const p = b ? sideP(b, showSide) : null
            const isBest = best === c
            const hi = !!(leanHere && b) || isBest
            return (
              <span key={c} className={`${CELL} gap-[3px] ${tgt ? 'bg-brand/[.07]' : ''} ${leanHere && b ? 'bg-[#34D27B]/[.1]' : ''} ${b && b.age > 180 ? 'opacity-55' : ''}`} style={{ width: ww.book }} data-testid="edge-cell" data-lean={leanHere ? lean.side : undefined}>
                {b ? <>
                  <b className="num text-[12.5px]" style={{ color: hi ? GOOD : '#f4f4ee' }}>{fmt(b.line)}</b>
                  {leanHere && <span className="text-[8px] font-extrabold leading-none" style={{ color: GOOD }}>{lean.side === 'over' ? 'O' : 'U'}</span>}
                  {p !== null && <span className="num rounded-full border px-1.5 text-[10px] font-semibold leading-[15px]" style={{ borderColor: hi ? GOOD : 'rgba(255,255,255,.12)', color: hi ? GOOD : '#c4c0b6', background: hi ? 'rgba(52,210,123,.12)' : 'rgba(255,255,255,.04)' }}>{priceText(p)}</span>}
                </> : <span className="text-[11px] text-ink-600">·</span>}
              </span>
            )
          })}
        </button>
      </div>
      {open && (
        <div className="sticky left-0 border-t border-white/[.06] bg-[#141414] px-3 py-2.5" style={{ width: bw || 340 }} data-testid="edge-detail">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-mute">
            <span className="inline-flex min-w-0 items-center gap-1.5"><b className="truncate text-bone">{m.name}</b> {r.side === 'over' ? 'Over' : 'Under'} {fmt(r.target.line)} {mk.label} <BookMark book={r.target.book} size={14} name="full" className="text-brand" /></span>
          </div>
          <table className="num w-full text-[11.5px]">
            <thead><tr className="text-left text-[10px] text-mute"><th className="pb-1 font-semibold">Book</th><th className="font-semibold">Line</th><th className="font-semibold">Over</th><th className="font-semibold">Under</th><th className="font-semibold">Age</th><th className="font-semibold">Used for</th></tr></thead>
            <tbody>
              {[...r.books].sort((a, b) => { const av = bookSortValue(r, a.book), bv = bookSortValue(r, b.book); if (av === null && bv === null) return BOOK_ORDER.indexOf(a.book) - BOOK_ORDER.indexOf(b.book); if (av === null) return 1; if (bv === null) return -1; return bv - av }).map(b => (
                <tr key={b.bookId} className={b.book === r.target.book ? 'text-brand' : 'text-soft'}>
                  <td className="py-[3px] font-bold"><BookMark book={b.book} size={16} name="full" /></td><td className="text-bone">{fmt(b.line)}</td>
                  <td>{b.over === null ? '—' : priceText(b.over)}</td><td>{b.under === null ? '—' : priceText(b.under)}</td>
                  <td>{ageTxt(b.age)}</td>
                  <td>{b.exact ? 'hit %' : b.inMarket || (appsInLine && PICKEM.has(b.book) && b.book !== r.target.book) ? 'line' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1.5 text-[10.5px] leading-snug text-mute">Market line {r.marketLine === null ? 'none' : fmt(r.marketLine)} from {r.mktBooks} book{r.mktBooks === 1 ? '' : 's'}. {r.hitSrc === 'est' ? `% to hit is estimated (~) by shifting the no-vig chance from nearby book numbers onto ${fmt(r.target.line)}` : `% to hit is the no-vig chance at exactly ${fmt(r.target.line)}`}{r.points ? `, from ${r.points} book${r.points === 1 ? '' : 's'}` : ''}.{r.hitSrc === 'single' && ' One book only, so treat it as a weaker signal.'}{r.be !== null && ` Break-even ${pct1(r.be)}.`}{r.otbProj !== null && ` OTB projection ${fmt(Math.round(r.otbProj * 10) / 10)}${r.otbP !== null ? `, ${pct1(r.otbP)} ${r.side}` : ''}.`}{r.modified && ` ${BOOK_NAME[r.target.book]} prices this side at ${priceText(r.side === 'over' ? r.target.over : r.target.under)}, a payout multiplier the standard table does not cover, so no edge is shown.`}{refGraded(r) && ` Colour is graded against the ${pct1(REF_BE)} reference break-even (PrizePicks 6-pick Flex)${r.be === null ? `, since ${BOOK_NAME[r.target.book] ?? r.target.book} has no verified payout table on file` : ''}.`}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className="btn flex-1" onClick={onDetail} data-testid="edge-player">Player detail</button>
            {link && <a href={link} target="_blank" rel="noopener noreferrer" className="btn btn-brand flex-1 text-center">Open {BOOK_NAME[r.target.book] ?? r.target.book}</a>}
          </div>
        </div>
      )}
    </div>
  )
}

function HeadCell({ id, w, label, sub, sort, dir, onSort, className = '', bookSort }: { id?: SortKey; w: number; label: ReactNode; sub?: string; sort: SortKey; dir: Dir; onSort(k: SortKey): void; className?: string; bookSort?: string | null }) {
  const on = !!id && id === sort && !bookSort
  const inner = <>{label}{on && <span className="ml-0.5 text-brand">{dir === 'desc' ? '▼' : '▲'}</span>}{sub && <span className="block text-[8.5px] font-medium normal-case text-mute">{sub}</span>}</>
  const cls = `${CELL} h-full px-0.5 text-[10px] font-bold uppercase leading-tight tracking-[0.03em] ${on ? 'text-bone' : 'text-soft'} ${className}`
  return id ? <button type="button" onClick={() => onSort(id)} className={cls} style={{ width: w }} data-testid={`edge-sort-${id}`}>{inner}</button> : <span className={cls} style={{ width: w }}>{inner}</span>
}

/** Props edges, laid out like a prop optimizer: target app tabs, a filter bar, one dense sortable row per prop with every book's number side by side */
export default function EdgeBoard(p: EdgeBoardProps) {
  const [st, setSt] = useState<Settings>(load)
  useEffect(() => { try { localStorage.setItem(LS, JSON.stringify(st)) } catch { /* private mode */ } }, [st])
  const set = (patch: Partial<Settings>) => setSt(s => {
    const n = { ...s, ...patch }
    if (patch.targetPrefs === undefined) {
      n.targetPrefs = { ...n.targetPrefs, [n.target]: { sort: n.sort, dir: n.dir, bookSort: n.bookSort, minOdds: n.minOdds, maxOdds: n.maxOdds } }
    }
    return n
  })
  const selectTarget = (b: string) => {
    setSt(s => {
      const saved: Record<string, BoardPref> = { ...s.targetPrefs, [s.target]: { sort: s.sort, dir: s.dir, bookSort: s.bookSort, minOdds: s.minOdds, maxOdds: s.maxOdds } }
      const next = saved[b] ?? defaultBoardPref(b)
      return { ...s, target: b, targetPrefs: { ...saved, [b]: next }, sort: next.sort, dir: next.dir, bookSort: next.bookSort, minOdds: next.minOdds, maxOdds: next.maxOdds }
    })
  }
  const [stat, setStat] = useState('all')
  const [sheet, setSheet] = useState<null | 'more' | 'books' | 'entry' | 'slip'>(null)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [limit, setLimit] = useState(40)
  const [legs, setLegs] = useState<Record<string, Leg[]>>({})
  const [copied, setCopied] = useState(false)
  const [shareBusy, setShareBusy] = useState(false)
  const [shareNote, setShareNote] = useState('')
  const [find, setFind] = useState('')
  const [avoidSame, setAvoidSame] = useState(true)
  const [built, setBuilt] = useState<string | null>(null)
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 30_000); return () => clearInterval(t) }, [])
  // Header and body scroll together; the expanded row is as wide as the visible area
  const headRef = useRef<HTMLDivElement>(null), bodyRef = useRef<HTMLDivElement>(null)
  const [bw, setBw] = useState(0)
  useEffect(() => {
    const el = bodyRef.current; if (!el) return
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => setBw(el.clientWidth)) : null
    ro?.observe(el); setBw(el.clientWidth)
    return () => ro?.disconnect()
  })
  const sync = (from: 'head' | 'body') => { const a = from === 'head' ? headRef.current : bodyRef.current, b = from === 'head' ? bodyRef.current : headRef.current; if (a && b && Math.abs(a.scrollLeft - b.scrollLeft) > 1) b.scrollLeft = a.scrollLeft }

  const targets = BOOK_ORDER.filter(b => st.mine.includes(b))
  const target = targets.includes(st.target) ? st.target : targets[0] ?? 'PP'
  const app = isApp(target) ? target : null
  const entry = app ? st.entries[app] : null
  const be = app ? entryBreakEven(entry!) : null
  const minPts = Math.max(1, st.minPoints)
  const minute = Math.floor(Date.now() / 60_000)
  const gameMs = useMemo(() => new Map(p.games.map(g => [g.id, g.ms])), [p.games])
  const gameSet = useMemo(() => new Set(p.games.filter(g => g.ms > minute * 60_000).map(g => g.id)), [p.games, minute])
  const rows = useMemo(() => p.feed ? buildBoard(p.feed, { target, now: Date.now(), showStale: st.maxAge === 0, staleMin: st.maxAge || undefined, minPoints: minPts, be, games: gameSet, refs: st.refs, agg: st.agg, appsInLine: st.appsInLine, simSide: p.simSide, simMean: p.simMean }) : [],
    [p.feed, target, st.maxAge, minPts, be, gameSet, st.refs, st.agg, st.appsInLine, p.simSide, p.simMean])
  const cols = useMemo(() => {
    const seen = new Set<string>()
    for (const r of rows) for (const b of r.books) seen.add(b.book)
    return BOOK_ORDER.filter(b => seen.has(b) && (st.mine.includes(b) || st.refs.includes(b)))
  }, [rows, st.mine, st.refs])
  const stats = useMemo(() => [...new Set(rows.map(r => r.stat))], [rows])
  const teams = useMemo(() => [...new Set(rows.map(r => p.meta(r.playerId, r.gameId)?.team).filter((t): t is string => !!t))].sort(), [rows, p.meta])
  const n = (find.trim() || p.q).trim().toLowerCase()
  const sportsbook = !PICKEM.has(target)
  const shown = useMemo(() => {
    const now = Date.now(), end = new Date(); end.setHours(23, 59, 59, 999)
    const out: Shown[] = []
    for (const r of rows) {
      if (p.game !== 'all' && r.gameId !== p.game) continue
      if (stat !== 'all' && r.stat !== stat) continue
      if (st.side !== 'either' && r.side !== st.side) continue
      if (r.hit !== null ? r.points < st.minPoints : r.mktBooks < st.minPoints) continue
      if (!st.showDiscrep && r.hit === null) continue
      if (st.ev !== null && !(r.mktEdge !== null && (st.ev === 0 ? r.mktEdge > 0 : r.mktEdge >= st.ev))) continue
      if (st.diffOnly && !(r.diff !== null && Math.abs(r.diff) > 0 && Math.abs(r.diff) >= st.minDiff)) continue
      if (st.minOtb !== null && !(r.otbEdge !== null && r.otbEdge >= st.minOtb)) continue
      if (!sportsbook && r.modified && !st.showAdjusted) continue
      if (sportsbook) {
        const px = r.side === 'over' ? r.target.over : r.target.under
        if (px !== null && ((st.minOdds !== null && decimal(px) < decimal(st.minOdds)) || (st.maxOdds !== null && decimal(px) > decimal(st.maxOdds)))) continue
      }
      const ms = gameMs.get(r.gameId) ?? 0
      if (st.win === 'today' && ms > end.getTime()) continue
      if (st.win === 'h24' && ms > now + 86400_000) continue
      const m = p.meta(r.playerId, r.gameId), mk = p.market(r.stat)
      if (!m || !mk) continue
      if (st.team !== 'all' && m.team !== st.team) continue
      if (n && !m.name.toLowerCase().includes(n) && !m.team.toLowerCase().includes(n) && !m.opp.toLowerCase().includes(n)) continue
      out.push({ r, m, mk, ms, tone: toneOf(r, minPts) })
    }
    const v = (x: Shown): number | string => {
      const r = x.r
      switch (st.sort) {
        case 'otb': return r.otbEdge ?? -9
        case 'diff': return r.diff ?? -99
        case 'hit': return r.hit ?? -9
        case 'line': return r.target.line
        case 'start': return x.ms
        case 'age': return r.updated
        case 'player': return x.m.name.toLowerCase()
        case 'stat': return x.mk.label.toLowerCase()
        // No verified payout (Pick6, payout modified): rank by % to hit over the reference break-even, on the same scale as an edge
        default: return r.mktEdge ?? (refGraded(r) ? r.hit! - REF_BE : r.diff ? -1 + Math.min(0.5, r.diff / 100) : -2)
      }
    }
    const k = st.dir === 'desc' ? -1 : 1
    if (st.bookSort) {
      const book = st.bookSort
      return out.sort((a, b) => {
        const av = bookSortValue(a.r, book), bv = bookSortValue(b.r, book)
        if (av === null && bv === null) return 0
        if (av === null) return 1
        if (bv === null) return -1
        return (av - bv) * k
      })
    }
    return out.sort((a, b) => { const x = v(a), y = v(b); return (typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number)) * k })
  }, [rows, p.game, stat, st, n, gameMs, p.meta, p.market, minPts, sportsbook])
  useEffect(() => setLimit(40), [p.game, stat, st, n, target])
  /** Honest one-line note when some colours use the reference break-even: the whole app (Pick6) or only its payout modified sides */
  const refNote = useMemo(() => {
    const ref = shown.filter(x => refGraded(x.r))
    if (!ref.length) return ''
    return ref.some(x => x.r.be === null) ? (BOOK_NAME[target] ?? target) : 'Payout modified picks'
  }, [shown, target])
  const onSort = (k: SortKey) => st.bookSort
    ? set({ bookSort: null, sort: k, dir: ASC_FIRST.has(k) ? 'asc' : 'desc' })
    : set(st.sort === k ? { dir: st.dir === 'desc' ? 'asc' : 'desc' } : { sort: k, dir: ASC_FIRST.has(k) ? 'asc' : 'desc' })
  const onBookSort = (book: string) => set(st.bookSort === book ? { dir: st.dir === 'desc' ? 'asc' : 'desc' } : { bookSort: book, dir: 'desc' })

  const canSlip = PICKEM.has(target) || REF_BOOKS.includes(target)
  const slipLegs = canSlip ? (legs[target] ?? []) : []
  const maxLegs = app ? Math.max(...legalCounts(app, 'power'), ...legalCounts(app, 'flex')) : 10
  const wantLegs = app && entry ? entry.n : 4
  const legOf = (x: Shown): Leg => ({
    key: x.r.key, gameId: x.r.gameId, playerId: x.r.playerId, team: x.m.team, pos: x.m.pos, stat: x.r.stat, side: x.r.side,
    line: x.r.target.line, hit: x.r.hit, hitSrc: x.r.hitSrc, points: x.r.points, name: x.m.name, book: x.r.target.book,
    price: x.r.side === 'over' ? x.r.target.over : x.r.target.under,
    market: p.market(x.r.stat)?.label ?? p.market(x.r.stat)?.name ?? x.r.stat,
    modified: x.r.modified, tag: x.r.tag, logo: x.m.logo,
  })
  const toggleLeg = (x: Shown) => {
    if (!canSlip) return
    setBuilt(null)
    setLegs(L => {
      const cur = L[target] ?? []
      if (cur.some(l => l.key === x.r.key)) return { ...L, [target]: cur.filter(l => l.key !== x.r.key) }
      if (cur.length >= maxLegs || cur.some(l => l.playerId === x.r.playerId)) return L
      return { ...L, [target]: [...cur, legOf(x)] }
    })
  }
  /** Fill the slip with the best legs on the board right now: highest edge first, one per player, optionally one per game, no QB with his own pass catcher. Pick'em only takes a positive edge. */
  const autoBuild = () => {
    if (!canSlip) return
    const picked: Shown[] = []
    const cand = shown.filter(x => {
      const px = x.r.side === 'over' ? x.r.target.over : x.r.target.under
      if (px == null) return false
      if (app) return x.r.hit !== null && x.r.mktEdge !== null && x.r.mktEdge > 0 && x.r.points >= minPts
      return true
    }).sort((a, b) => (b.r.mktEdge ?? -999) - (a.r.mktEdge ?? -999))
    for (const x of cand) {
      if (picked.length >= wantLegs) break
      if (picked.some(y => y.r.playerId === x.r.playerId)) continue
      if (avoidSame && picked.some(y => y.r.gameId === x.r.gameId)) continue
      if (legWarnings([...picked, x].map(legOf), minPts).some(w => w.includes('own pass catcher'))) continue
      picked.push(x)
    }
    setLegs(L => ({ ...L, [target]: picked.map(legOf) }))
    setBuilt(!picked.length ? (app ? 'No legs with a positive edge on the board right now.' : 'No priced legs on the board right now.') : picked.length < wantLegs ? `Only ${picked.length} of ${wantLegs} legs ${app ? 'have a positive edge' : 'fit'}${avoidSame ? ' with one leg per game' : ''}.` : `Best ${picked.length} legs by edge.`)
  }
  const slipInput = (): SlipInput => ({
    book: target,
    kind: slipKindOf(target),
    entry: app && entry ? { ...entry, n: slipLegs.length } : undefined,
    legs: slipLegs.map(l => ({
      name: l.name, market: l.market ?? p.market(l.stat)?.label ?? l.stat, side: l.side, line: l.line,
      book: l.book ?? target, price: l.price ?? null, hit: l.hit, hitSrc: l.hitSrc, modified: l.modified, tag: l.tag, logo: l.logo,
    })),
    sport: p.sport.toUpperCase(),
  })
  const slipSum = slipLegs.length ? slipTotals(slipInput()) : null
  const onShareSlip = async () => {
    if (!slipLegs.length || shareBusy) return
    setShareBusy(true)
    try {
      const r = await shareSlipCard(slipInput(), `otb-slip-${p.sport}-${target}`.toLowerCase())
      setShareNote(r === 'downloaded' ? 'Saved' : r === 'copied' ? 'Copied' : '')
    } catch { setShareNote('Could not make the card') }
    finally { setShareBusy(false); setTimeout(() => setShareNote(''), 2500) }
  }

  if (!p.feed && p.updating) return <div className="px-1 py-3 text-[12px] font-semibold text-mute" data-testid="edges-updating"><span className="flex items-center justify-between gap-2">Lines updating<RefreshLines sport={p.sport} /></span></div>
  if (!p.feed) return <div className="panel p-5 text-[13px] text-soft" data-testid="edges-empty">No prop prices for {p.sport} right now. Check back closer to game time.</div>
  const filtersOn = stat !== 'all' || st.side !== 'either' || st.team !== 'all' || st.ev !== null || st.minPoints !== 2 || !st.showDiscrep
  const reset = () => { const d = defaultBoardPref(st.target); setStat('all'); set({ side: 'either', team: 'all', ev: null, minPoints: 2, showDiscrep: true, diffOnly: false, minOtb: null, minOdds: d.minOdds, maxOdds: d.maxOdds, win: 'all' }) }
  const baseTotal = W.player + FIXED + cols.length * W.book
  const extra = Math.max(0, bw - baseTotal - 2)
  const ww: ColW = { player: W.player + Math.min(96, Math.round(extra * 0.3)), book: W.book }
  if (cols.length) ww.book = W.book + Math.max(0, Math.min(40, Math.floor((extra - (ww.player - W.player)) / cols.length)))
  const total = ww.player + FIXED + cols.length * ww.book
  const evSum = app && entry ? (() => { const ev = entryEV({ ...entry, n: slipLegs.length }, slipLegs.map(l => l.hit ?? be!)); return ev === null ? null : ev })() : null

  return (
    <div className="space-y-2 pb-16" data-testid="edges">
      <div className="space-y-2" data-testid="edge-controls">
        <div className="flex items-center gap-1">
          <div className="no-scrollbar flex min-w-0 flex-1 gap-4 overflow-x-auto border-b border-white/[.08]" role="tablist" aria-label="Target" data-testid="edge-targets">
            {targets.map(b => (
              <button key={b} type="button" role="tab" aria-selected={b === target} data-testid="edge-target" title={BOOK_NAME[b] ?? b} onClick={() => { selectTarget(b); setOpenKey(null) }}
                className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap px-0.5 pb-2 pt-1 text-[13px] font-bold ${b === target ? 'text-bone' : 'text-mute'}`}>
                <BookMark book={b} size={16} name="full" />{b === target && <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-brand" />}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setSheet('books')} className="gl-pill mb-1 shrink-0 rounded-full border border-white/[.07] bg-white/[.035] px-3 py-[6px] text-[12px] font-bold text-soft" data-testid="edge-books-btn">Books</button>
        </div>
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto lg:flex-wrap lg:overflow-visible" data-testid="edge-filterbar">
          <label className="gl-pill flex min-h-[36px] w-[150px] shrink-0 items-center gap-1.5 rounded-[10px] border border-white/[.08] bg-white/[.045] px-2.5">
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-mute" aria-hidden><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            <input className="min-w-0 flex-1 bg-transparent text-[13px] text-bone outline-none placeholder:text-mute" type="search" placeholder="Player or team" aria-label="Search player or team" value={find} onChange={e => setFind(e.target.value)} data-testid="edge-search" />
          </label>
          <Select aria-label="Team" sheetTitle="Team" data-testid="edge-team" className={SEL} value={st.team} onChange={e => set({ team: e.target.value })}>
            <option value="all">Team</option>{teams.map(t => <option key={t} value={t}>{t}</option>)}
          </Select>
          <Select aria-label="Stat type" sheetTitle="Stat type" data-testid="edge-stat" className={SEL} value={stat} onChange={e => setStat(e.target.value)}>
            <option value="all">Stat type</option>{stats.map(s => <option key={s} value={s}>{p.market(s)?.label ?? s}</option>)}
          </Select>
          <Select aria-label="Over or under" sheetTitle="Over or under" data-testid="edge-side" className={SEL} value={st.side} onChange={e => set({ side: e.target.value as Settings['side'] })}>
            <option value="either">Over/Under</option><option value="over">Over</option><option value="under">Under</option>
          </Select>
          <Select aria-label="+EV plays" sheetTitle="+EV plays" data-testid="edge-ev" className={SEL} value={String(st.ev)} onChange={e => set({ ev: e.target.value === 'null' ? null : Number(e.target.value) })}>
            <option value="null">+EV plays</option><option value="0">+EV: any edge</option><option value="0.01">+EV: 1% or more</option><option value="0.02">+EV: 2% or more</option><option value="0.05">+EV: 5% or more</option>
          </Select>
          <Select aria-label="Minimum data points" sheetTitle="Minimum data points" data-testid="edge-minpts" className={SEL} value={String(st.minPoints)} onChange={e => set({ minPoints: Number(e.target.value) })}>
            {[0, 1, 2, 3, 4, 5].map(v => <option key={v} value={v}>Min data points: {v}</option>)}
          </Select>
          {app && entry && <button type="button" onClick={() => setSheet('entry')} className="gl-pill flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-[10px] border border-brand/40 bg-brand/[.08] px-3 text-[12.5px] font-bold text-bone" data-testid="edge-entry-btn">{entryLabel(entry)} <span className="num text-mute">BE {pct1(be!)}</span></button>}
          <label className="flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-1 text-[12px] font-semibold text-soft">
            <input type="checkbox" data-testid="edge-discrep" checked={st.showDiscrep} onChange={e => set({ showDiscrep: e.target.checked })} className="h-4 w-4 accent-[#0090e8]" />Show line discrepancies
          </label>
          <button type="button" onClick={reset} disabled={!filtersOn} data-testid="edge-reset" className="min-h-[36px] shrink-0 rounded-[10px] bg-brand px-3 text-[12.5px] font-bold text-ink-950 disabled:opacity-35">Reset</button>
          <button type="button" onClick={() => setSheet('more')} data-testid="edge-filters-btn" className={`${SEL} text-soft`}>More</button>
        </div>
        <div className="flex items-center justify-between px-0.5 text-[11px] font-semibold text-mute">
          <span className="flex items-center gap-1.5" data-testid="edge-count"><BookMark book={target} size={14} /><span className="num">{shown.length} props at {BOOK_NAME[target] ?? target} · {shown.filter(x => x.tone === 'green').length} green</span></span>
          <span className="flex shrink-0 items-center gap-2"><span className="num" data-testid="edge-ago">{agoLabel(p.feed.fetchedAt)}</span><RefreshLines sport={p.sport} /></span>
        </div>
        {refNote && <div className="-mt-1 px-0.5 text-[10.5px] font-semibold text-mute" data-testid="edge-ref-note">{refNote} graded vs {pct1(REF_BE)} reference (PrizePicks 6-pick Flex). No edge shown.</div>}
      </div>

      {!shown.length ? <div className="p-4 text-[13px] text-mute" data-testid="edges-none">No props match that.</div> : (
        <div className="panel overflow-hidden !p-0">
          <div ref={headRef} onScroll={() => sync('head')} className="no-scrollbar sticky top-0 z-[5] overflow-x-auto border-b border-white/[.1] bg-[#1b1b1b]" data-testid="edge-head">
            <div className="flex h-[40px]" style={{ width: total }}>
              <div className="sticky left-0 z-[3] shrink-0 bg-[#1b1b1b] shadow-[1px_0_0_rgba(255,255,255,.06)]" style={{ width: ww.player }}>
                <HeadCell id="player" w={ww.player} label="Player" sort={st.sort} dir={st.dir} bookSort={st.bookSort} onSort={onSort} className="!items-start pl-2.5" />
              </div>
              <HeadCell id="stat" w={W.stat} label="Stat" sub="O/U" sort={st.sort} dir={st.dir} bookSort={st.bookSort} onSort={onSort} />
              <HeadCell id="line" w={W.line} label={<BookMark book={target} size={18} />} sub="Line" sort={st.sort} dir={st.dir} bookSort={st.bookSort} onSort={onSort} className="bg-brand/[.1]" />
              <HeadCell id="hit" w={W.hit} label="% to hit" sort={st.sort} dir={st.dir} bookSort={st.bookSort} onSort={onSort} />
              <HeadCell id="mkt" w={W.edge} label="Edge" sort={st.sort} dir={st.dir} bookSort={st.bookSort} onSort={onSort} />
              <HeadCell id="otb" w={W.otb} label="OTB" sub="edge" sort={st.sort} dir={st.dir} bookSort={st.bookSort} onSort={onSort} />
              <HeadCell w={W.fair} label="Fair" sub="odds" sort={st.sort} dir={st.dir} bookSort={st.bookSort} onSort={onSort} />
              <HeadCell id="diff" w={W.diff} label="Diff" sort={st.sort} dir={st.dir} bookSort={st.bookSort} onSort={onSort} />
              <HeadCell id="age" w={W.age} label="Age" sort={st.sort} dir={st.dir} bookSort={st.bookSort} onSort={onSort} />
              {cols.map(c => {
                const on = st.bookSort === c
                return (
                  <button key={c} type="button" onClick={() => onBookSort(c)} aria-pressed={on} aria-sort={on ? (st.dir === 'desc' ? 'descending' : 'ascending') : 'none'}
                    title={on ? `${BOOK_NAME[c] ?? c}: ${st.dir === 'desc' ? 'best' : 'worst'} for the bettor first. Tap to reverse.` : `Sort by ${BOOK_NAME[c] ?? c}, best for the bettor first`}
                    className={`relative ${CELL} h-full gap-0.5 px-0.5 ${c === target ? 'bg-brand/[.1]' : ''} ${on ? 'text-bone' : 'text-soft'}`} style={{ width: ww.book }} data-testid={`edge-sort-book-${c}`}>
                    <BookMark book={c} size={20} />
                    {on && <span className="text-[8px] font-extrabold text-brand leading-none" data-testid="edge-book-dir">{st.dir === 'desc' ? '▼' : '▲'}</span>}
                    {on && <span className="absolute inset-x-1 bottom-0 h-[2px] rounded-full bg-brand" />}
                    {!st.refs.includes(c) && !PICKEM.has(c) && !on && <span className="text-[8px] text-mute">not in mkt</span>}
                  </button>
                )
              })}
            </div>
          </div>
          <div ref={bodyRef} onScroll={() => sync('body')} className="overflow-x-auto" data-testid="edge-grid">
            <div style={{ width: total }}>
              {shown.slice(0, limit).map(x => (
                <Row key={x.r.key} x={x} cols={cols} open={openKey === x.r.key} bw={bw} ww={ww} appsInLine={st.appsInLine} bookSort={st.bookSort} onToggle={() => setOpenKey(k => (k === x.r.key ? null : x.r.key))} onDetail={() => p.onOpen(edgeKey(x.r, x.r.side, x.r.target.line))}
                  add={canSlip ? { on: slipLegs.some(l => l.key === x.r.key), disabled: slipLegs.length >= maxLegs || slipLegs.some(l => l.playerId === x.r.playerId), toggle: () => toggleLeg(x) } : undefined} />
              ))}
            </div>
          </div>
        </div>
      )}
      {shown.length > limit && <button className="btn w-full" onClick={() => setLimit(l => l + 40)}>Show more</button>}

      {canSlip && (
        <button type="button" onClick={() => setSheet('slip')} className="gl-pill sticky bottom-[96px] lg:bottom-4 lg:mx-auto lg:max-w-[560px] z-10 flex w-full items-center justify-between rounded-[14px] border border-brand/50 bg-[#0e1a24]/95 px-4 py-3 text-[13.5px] font-bold text-bone shadow-lg" data-testid="edge-entry-bar">
          <span className="inline-flex min-w-0 items-center gap-2"><BookMark book={target} size={20} /><span>{BOOK_NAME[target] ?? target} {app ? 'entry' : 'slip'} · {slipLegs.length} pick{slipLegs.length === 1 ? '' : 's'}</span></span>
          <span className="num text-brand">{
            slipLegs.length === 0 ? 'Build a slip'
            : app && evSum === null ? 'Add more'
            : app && evSum !== null && entry ? `${KIND_LABEL[app][entry.kind]} ${pctTxt(evSum)}`
            : slipSum?.payout != null ? `${slipSum.payoutNote} · $10 pays ${fmtMoney(slipSum.payout)}`
            : 'Open slip'
          }</span>
        </button>
      )}

      <Sheet open={sheet === 'books'} onClose={() => setSheet(null)} title="Books">
        <div className="space-y-4 px-2 pb-3" data-testid="edge-mybooks">
          <div>
            <div className="mb-1.5 text-[12px] font-semibold text-mute">Target: the apps and books I play at. Each gets a tab.</div>
            <div className="flex flex-wrap gap-1.5">{BOOK_ORDER.map(b => <Chip key={b} on={st.mine.includes(b)} onClick={() => set({ mine: st.mine.includes(b) ? (st.mine.length > 1 ? st.mine.filter(x => x !== b) : st.mine) : [...st.mine, b] })} testId="edge-mine"><BookMark book={b} size={16} name="full" /></Chip>)}</div>
          </div>
          <div>
            <div className="mb-1.5 text-[12px] font-semibold text-mute">Compare against: the sportsbooks that set the market line and the % to hit. A target is never compared to itself.</div>
            <div className="flex flex-wrap gap-1.5">{REF_BOOKS.map(b => <Chip key={b} on={st.refs.includes(b)} onClick={() => set({ refs: st.refs.includes(b) ? (st.refs.length > 1 ? st.refs.filter(x => x !== b) : st.refs) : [...st.refs, b] })} testId="edge-ref"><BookMark book={b} size={16} name="full" /></Chip>)}</div>
          </div>
          <Opt label="Other pick'em apps as data points for the market line" value={st.appsInLine ? 'on' : 'off'} options={[['off', 'Off'], ['on', 'On']]} onChange={v => set({ appsInLine: v === 'on' })} />
          <Opt label="Fair chance from several books" value={st.agg} options={[['median', 'Median'], ['mean', 'Average']]} onChange={v => set({ agg: v })} />
          <button type="button" className="btn btn-brand w-full" onClick={() => setSheet(null)}>Done</button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'entry'} onClose={() => setSheet(null)} title={app ? <span className="inline-flex items-center gap-2"><BookMark book={app} size={20} />{BOOK_NAME[app]} entry type</span> : 'Entry type'}>
        {app && entry && (
          <div className="space-y-4 px-2 pb-3" data-testid="edge-entry-sheet">
            <Opt label="Type" value={entry.kind} options={(['power', 'flex'] as EntryKind[]).map(k => [k, KIND_LABEL[app][k]])} onChange={k => { const ns = legalCounts(app, k); set({ entries: { ...st.entries, [app]: { app, kind: k, n: ns.includes(entry.n) ? entry.n : ns[ns.length - 1] } } }) }} />
            <Opt label="Picks" value={entry.n} options={legalCounts(app, entry.kind).map(c => [c, `${c} · ${pct1(entryBreakEven({ app, kind: entry.kind, n: c })!)}`])} onChange={c => set({ entries: { ...st.entries, [app]: { ...entry, n: c } } })} />
            <p className="px-1 text-[12px] leading-snug text-mute">Break-even per pick from {BOOK_NAME[app]}'s standard payouts. Demons, Goblins, multipliers and same-game discounts change it, check the app.</p>
            <button type="button" className="btn btn-brand w-full" onClick={() => setSheet(null)}>Done</button>
          </div>
        )}
      </Sheet>

      <Sheet open={sheet === 'more'} onClose={() => setSheet(null)} title="More filters">
        <div className="space-y-4 px-2 pb-3" data-testid="edge-filters">
          <Opt label="Sort by (tap a column header too)" value={st.bookSort ? `book:${st.bookSort}` : st.sort} options={[...SORTS.map(s => [s.id, s.label] as [string, string]), ...cols.map(c => [`book:${c}`, BOOK_NAME[c] ?? c] as [string, string])]} onChange={v => v.startsWith('book:') ? set({ bookSort: v.slice(5), dir: 'desc' }) : set({ sort: v as SortKey, bookSort: null, dir: ASC_FIRST.has(v as SortKey) ? 'asc' : 'desc' })} />
          <Opt label="Order" value={st.dir} options={[['desc', 'High to low'], ['asc', 'Low to high']]} onChange={v => set({ dir: v })} />
          <Opt label="Line age: hide lines older than" value={st.maxAge} options={[[30, '30 min'], [60, '1 hour'], [180, '3 hours'], [360, '6 hours'], [0, 'Any age']]} onChange={v => set({ maxAge: v })} />
          {app && <Opt label="Show adjusted payouts" value={st.showAdjusted ? 'on' : 'off'} options={[['off', 'Off'], ['on', 'On']]} onChange={v => set({ showAdjusted: v === 'on' })} />}
          {app && <p className="px-1 text-[11.5px] leading-snug text-mute">Off keeps each app's standard even-payout line. On adds Demons, Goblins, and higher or lower payout picks, graded against the feed price when it is known.</p>}
          <Opt label="Min OTB edge" value={st.minOtb} options={[[null, 'Off'], [0, '0%'], [0.02, '2%'], [0.05, '5%']]} onChange={v => set({ minOtb: v })} />
          <Opt label="Line diffs only, min diff" value={st.diffOnly ? st.minDiff : -1} options={[[-1, 'Off'], [0, 'Any'], [1, '1'], [2, '2'], [5, '5']]} onChange={v => set(v < 0 ? { diffOnly: false } : { diffOnly: true, minDiff: v })} />
          <Opt label="Starts" value={st.win} options={[['today', 'Today'], ['h24', 'Next 24h'], ['all', 'All posted']]} onChange={v => set({ win: v })} />
          {sportsbook && <>
            <Opt label={REF_BOOKS.includes(target) ? 'Shortest price to show (sportsbooks start at -200)' : 'Shortest price to show'} value={st.minOdds} options={[[null, 'Off'], [-300, '-300'], [-200, '-200'], [-175, '-175'], [-150, '-150'], [-130, '-130']]} onChange={v => set({ minOdds: v })} />
            <Opt label="Longest price to show" value={st.maxOdds} options={[[null, 'Off'], [120, '+120'], [150, '+150'], [200, '+200'], [300, '+300']]} onChange={v => set({ maxOdds: v })} />
          </>}
          <button type="button" className="btn btn-brand w-full" onClick={() => setSheet(null)}>Show {shown.length} props</button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'slip'} onClose={() => setSheet(null)} title={<span className="inline-flex items-center gap-2"><BookMark book={target} size={20} />{BOOK_NAME[target] ?? target} {app ? 'entry' : 'slip'}</span>}>
        {canSlip && (
          <div className="space-y-3 px-2 pb-3" data-testid="edge-slip">
            <div className="flex gap-2">
              <button type="button" className="btn btn-brand flex-1" onClick={autoBuild} data-testid="edge-build">Build best {wantLegs} picks</button>
              <Chip on={avoidSame} onClick={() => setAvoidSame(v => !v)} testId="edge-avoid">One per game</Chip>
            </div>
            {built && <div className="px-1 text-[12px] text-soft" data-testid="edge-built">{built}</div>}
            {slipLegs.map(l => {
              const input = slipInput()
              const tone = hitTone(l.hit, legBreakEven({ name: l.name, market: l.market ?? l.stat, side: l.side, line: l.line, book: l.book ?? target, price: l.price ?? null, hit: l.hit, modified: l.modified, tag: l.tag }, input))
              return (
                <div key={l.key} className="flex items-center gap-2 rounded-[12px] bg-white/[.04] px-3 py-2 text-[13px]">
                  <span className="min-w-0 flex-1 truncate"><b>{l.name}</b> <span style={{ color: l.side === 'over' ? GOOD : BAD }}>{l.side === 'over' ? 'Over' : 'Under'}</span> <span className="num">{fmt(l.line)}</span> {l.market ?? p.market(l.stat)?.label ?? l.stat}{l.price != null ? <span className="num text-soft"> {fmtAmerican(l.price)}</span> : <span className="text-mute"> No price</span>}</span>
                  <span className="num shrink-0 text-[13px] font-extrabold" style={{ color: tone === 'green' ? GOOD : tone === 'red' ? BAD : '#98948b' }}>{l.hit === null ? '—' : fmtHit(l.hit, l.hitSrc)}</span>
                  <button type="button" aria-label="Remove" className="shrink-0 px-1 text-mute" onClick={() => setLegs(L => ({ ...L, [target]: (L[target] ?? []).filter(x => x.key !== l.key) }))}>✕</button>
                </div>
              )
            })}
            {slipLegs.length === 0 && <p className="px-1 text-[12.5px] text-mute">Tap + on a row, or build the best slip from what the board shows now.</p>}
            {slipLegs.length > 0 && <>
              {app && (
                <div className="grid grid-cols-2 gap-1.5" data-testid="edge-slip-ev">
                  {(['power', 'flex'] as EntryKind[]).map(k => {
                    const e = { app, kind: k, n: slipLegs.length }
                    const beK = entryBreakEven(e)
                    const ev = beK === null ? null : entryEV(e, slipLegs.map(l => l.hit ?? beK))
                    return (
                      <div key={k} className="rounded-[12px] bg-white/[.04] px-3 py-2">
                        <div className="text-[11.5px] font-semibold text-mute">{slipLegs.length}-pick {KIND_LABEL[app][k]}</div>
                        <div className="num text-[18px] font-extrabold" style={{ color: ev === null ? '#98948b' : ev > 0 ? GOOD : BAD }}>{ev === null ? 'n/a' : pctTxt(ev)}</div>
                        <div className="num text-[10.5px] text-mute">{beK === null ? `Not offered at ${slipLegs.length}` : `return per $1 · BE ${pct1(beK)}`}</div>
                      </div>
                    )
                  })}
                </div>
              )}
              <div className="grid grid-cols-2 gap-1.5" data-testid="edge-slip-payout">
                <div className="rounded-[12px] bg-white/[.04] px-3 py-2">
                  <div className="text-[11.5px] font-semibold text-mute">Combined to hit</div>
                  <div className="num text-[18px] font-extrabold" style={{ color: slipSum?.combinedHit == null ? '#98948b' : (hitTone(slipSum.combinedHit, slipSum.slipBe) === 'green' ? GOOD : BAD) }}>{slipSum?.combinedHit == null ? '—' : fmtHit(slipSum.combinedHit, slipSum.hitSrc)}</div>
                </div>
                <div className="rounded-[12px] bg-white/[.04] px-3 py-2">
                  <div className="text-[11.5px] font-semibold text-mute">$10 pays</div>
                  <div className="num text-[18px] font-extrabold" style={{ color: slipSum?.payout == null ? '#98948b' : '#f4f4ee' }}>{slipSum?.payout == null ? 'Unavailable' : fmtMoney(slipSum.payout)}</div>
                  <div className="num text-[10.5px] text-mute">{slipSum?.payoutNote}</div>
                </div>
              </div>
              {legWarnings(slipLegs, st.minPoints).map(w => <div key={w} className="rounded-[10px] border border-warn/30 bg-warn/10 px-3 py-2 text-[12px] text-[#ffc46b]" data-testid="edge-warning">{w}</div>)}
              <div className="flex gap-2">
                <button type="button" className="btn flex-1" onClick={() => { setBuilt(null); setLegs(L => ({ ...L, [target]: [] })) }}>Clear</button>
                <button type="button" className="btn flex-1" data-testid="edge-copy" onClick={() => {
                  const txt = slipLegs.map(l => `${l.name} ${l.side === 'over' ? 'Over' : 'Under'} ${fmt(l.line)} ${l.market ?? p.market(l.stat)?.name ?? l.stat}${l.price != null ? ` ${fmtAmerican(l.price)}` : ''}`).join('\n')
                  navigator.clipboard?.writeText(txt).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }, () => {})
                }}>{copied ? 'Copied' : 'Copy picks'}</button>
              </div>
              <button type="button" className="btn btn-brand w-full" data-testid="edge-share-slip" disabled={shareBusy} onClick={onShareSlip}>
                {shareBusy ? 'Making card' : shareNote || 'Share slip'}
              </button>
            </>}
          </div>
        )}
      </Sheet>
    </div>
  )
}
