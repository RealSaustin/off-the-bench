import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Sheen } from '../glass'
import { useWidth } from '../../ui'
import { Avatar } from './Avatar'
import { fair, pctText } from '../../markets'
import { pOver, pmfMean, pmfQuantile } from '../../sim/pmf'
import { shownSideChance } from '../../sim/calibration'
import { SORTS, sortPicks, type AzGame, type AzMarket, type AzPick, type AzProfile, type AzProfileMarket, type AzRow, type AzTeamCard, type HitN, type LineSrc, type SortKey } from './types'
import { Sheet } from '../Sheet'
import { Select as SheetSelect } from '../Sheet'
import LineEditor from '../../research/LineEditor'
import { evAt, userLineKey, useUserLine } from '../../research/userLine'
import { propsPredict, ymdET, type PriorGame } from '../../propsModel/model'
import { PropSheet, seasonWindowLabel } from '../../research/PropShell'
import { buildPropSplits } from '../../research/propSplits'
import { teamLogo } from '../../logos'
import { hitRate } from '../../research/hit'
import { CONF_LABEL } from '../../propsModel/model'
import { useMedia, usePhone } from '../Sheet'
import TrackRecord from '../../props/TrackRecord'
import { useLiveGames, isHoops, sportKey } from '../../props/useLive'
import LiveBar, { liveRead, type LiveRead } from '../../props/LiveBar'
import SlipButton from '../../props/SlipButton'
import { legHist } from '../../props/slip'
import type { LiveGame } from '../../props/live'
import { matchesPlayerOrTeam, sportOf, teamMatches, teamsFor } from '../../hub/teamSearch'
import { marketHitLabel } from '../../odds/edges'
import { agoLabel, lineSrcLabel, type RealLine } from '../../odds/realOdds'
import { BookBoard } from './BookBoard'

export const C_OVER = '#34d982'
export const C_UNDER = '#ff4d4d'
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
const SRC_TIP: Record<LineSrc, string> = {
  book: 'A posted prop line from the daily lines snapshot',
  avg: 'No posted sportsbook line, so this is the Off the Bench line (his last 10 games, rounded to a half point).',
  sim: 'No posted sportsbook line, so this is the Off the Bench sim median, rounded to a half point.',
  user: 'A line you typed from your sportsbook app.',
  real: 'The consensus main line across the sportsbooks posting this prop right now.',
}

/** Projection against the real market line, the books' prices for the shown side, and how fresh the feed is */
export function RealStrip({ real, side: _side, proj, max: _max, links: _links = false, line }: { real: RealLine; side: 'over' | 'under'; proj?: number; max?: number; links?: boolean; line?: number }) {
  const at = line ?? real.line
  const edge = proj === undefined ? null : proj - at
  const lean = edge === null || Math.abs(edge) < 0.05 ? null : edge > 0 ? 'over' : 'under'
  return (
    <span className="mt-2 block" data-testid="az-real">
      <span className="num flex items-baseline gap-2 text-[11.5px] font-semibold text-soft">
        {edge !== null && <span data-testid="az-edge">Proj <b className="text-bone">{fmt(Math.round(proj! * 10) / 10)}</b> vs line <b className="text-bone">{fmt(at)}</b>{lean && <> · <span style={{ color: lean === 'over' ? C_OVER : C_UNDER }}>{lean === 'over' ? 'Over' : 'Under'} {edge! > 0 ? '+' : ''}{(Math.round(edge! * 10) / 10).toFixed(1)}</span></>}</span>}
        <span className="ml-auto shrink-0 text-[10.5px] text-mute" data-testid="az-real-ago">{agoLabel(real.fetchedAt)}</span>
      </span>
      <BookBoard real={real} line={at} />
    </span>
  )
}

/** Up to ten little bars: green when the game cleared the line on the shown side, red when it missed */
export function HitBars({ values, line, side = 'over', h = 22 }: { values: number[]; line: number; side?: 'over' | 'under'; h?: number }) {
  const v = values.slice(-10)
  const max = Math.max(line * 1.6, ...v, 1)
  return (
    <span className="flex items-end gap-[3px]" style={{ height: h }} aria-hidden>
      {v.map((x, i) => {
        const hit = side === 'over' ? x > line : x < line
        return <span key={i} className="gl-fill w-[5px] rounded-[2px]" style={{ height: `${Math.max(12, (x / max) * 100)}%`, background: x === line ? '#98948b' : hit ? C_OVER : C_UNDER }} />
      })}
    </span>
  )
}

/** Outlier style traffic light for one hit rate cell */
export function rateBg(h: HitN): string {
  if (!h.n) return 'rgba(255,255,255,.04)'
  const p = h.hit / h.n
  if (p >= 0.8) return 'rgba(52,217,130,.34)'
  if (p >= 0.66) return 'rgba(52,217,130,.22)'
  if (p > 0.5) return 'rgba(52,217,130,.12)'
  if (p === 0.5) return 'rgba(255,255,255,.07)'
  if (p >= 0.3) return 'rgba(255,77,77,.13)'
  if (p >= 0.15) return 'rgba(255,77,77,.22)'
  return 'rgba(255,77,77,.32)'
}
export function RateStrip({ rates, testId = 'az-rates' }: { rates: NonNullable<AzPick['rates']>; testId?: string }) {
  const cells: [string, HitN][] = [['L5', rates.l5], ['L10', rates.l10], ['H2H', rates.h2h], ['L20', rates.l20], ['Szn', rates.season]]
  return (
    <span className="mt-2 grid grid-cols-5 gap-1" data-testid={testId}>
      {cells.map(([k, h]) => (
        <span key={k} className="rounded-[8px] px-0.5 py-[5px] text-center" style={{ background: rateBg(h) }} title={h.n ? `${h.hit} of ${h.n}` : 'No games'}>
          <span className="num block text-[12.5px] font-extrabold leading-none text-bone">{h.n ? `${Math.round((h.hit / h.n) * 100)}%` : '—'}</span>
          <span className="num mt-[3px] block text-[9.5px] font-semibold leading-none text-soft">{k}{h.n ? ` ${h.hit}/${h.n}` : ''}</span>
        </span>
      ))}
    </span>
  )
}

function PickCard({ p, active, onPick, live, sport }: { p: AzPick; active: boolean; onPick(): void; live?: LiveRead | null; sport: string }) {
  // Phones (desktop-2026-11-27): player, pick, sim %, one streak line and the hit-rate row. Other badges, the projection,
  // book chips and the line source sit behind a "More" toggle so nothing is lost.
  const phone = usePhone()
  const [more, setMore] = useState(false)
  const lean = phone && !more
  const badges = p.badges ?? []
  const extra = (badges.length > 1 ? badges.length - 1 : 0) + (p.real && !live ? 1 : 0)
  const toggle = (e: { stopPropagation(): void; preventDefault(): void }) => { e.stopPropagation(); e.preventDefault(); setMore(m => !m) }
  return (
    <button onClick={onPick} aria-pressed={active} data-testid="az-pick" data-lean={lean ? '1' : '0'}
      className={`gl-pill block w-full rounded-[16px] border text-left transition-colors ${phone ? 'px-3.5 py-3' : 'px-3 py-2.5'} ${active ? 'border-brand/40 bg-white/[.07]' : 'border-white/[.06] bg-white/[.03] hover:bg-white/[.05]'}`}>
      <span className="flex items-center gap-3">
        <Avatar src={p.headshot} name={p.name} color={p.teamColor} size={40} team={p.team} logo={p.logo ?? teamLogo(p.team, sportOf(sport))} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <b className="truncate text-[15px]">{p.name}</b>
            <span className="num shrink-0 text-[16px] font-extrabold text-bone" title="Sim chance of this side at this line">{Math.round(p.simP * 100)}%</span>
          </span>
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate text-[13px] font-bold"><span style={{ color: p.side === 'over' ? C_OVER : C_UNDER }}>{p.side === 'over' ? 'Over' : 'Under'}</span> <span className="num text-soft">{fmt(p.line)} {p.market.label}</span></span>
            <span className="num shrink-0 text-[10.5px] font-semibold text-mute">sim{!lean && p.propsP !== undefined && <> · props {Math.round(p.propsP * 100)}%</>}</span>
          </span>
        </span>
      </span>
      {lean ? (badges.length > 0 && <span className="mt-2 block truncate text-[11.5px] font-semibold text-soft" data-testid="az-badges">{badges[0].charAt(0) + badges[0].slice(1).toLowerCase()}</span>)
        : badges.length > 0 && (
        <span className="mt-2 flex flex-wrap gap-1.5" data-testid="az-badges">
          {badges.map(b => <span key={b} className="tag">{b}</span>)}
        </span>
      )}
      {!lean && p.real && !live && <RealStrip real={p.real} side={p.side} proj={p.simMean} max={4} line={p.line} />}
      {live ? <span className="mt-2 block"><LiveBar r={live} line={p.line} side={p.side} label={p.market.label} /></span> : p.rates && <RateStrip rates={p.rates} />}
      <span className={`flex items-center gap-2 text-[11px] text-mute ${phone ? 'mt-2' : 'mt-1.5'}`}>
        <span className="truncate">{p.team} {p.home ? 'vs' : '@'} {p.opp} · {p.when}</span>
        {lean ? (<span role="button" tabIndex={0} onClick={toggle} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') toggle(e) }} className="ml-auto shrink-0 font-semibold text-soft" data-testid="az-more">{extra > 0 ? `More · ${extra}` : 'More'} ▾</span>)
          : <span className="ml-auto shrink-0 font-semibold" data-testid="az-linesrc" title={SRC_TIP[p.lineSrc]}>{lineSrcLabel(p.lineSrc, p.real)}{phone && <span role="button" tabIndex={0} onClick={toggle} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') toggle(e) }} className="ml-2 text-soft" data-testid="az-less">Less ▴</span>}</span>}
      </span>
      {p.flag && <span className="mt-1.5 block rounded-md border border-line bg-[#3a2a12] px-2 py-1 text-[11px] font-semibold leading-snug text-[#ffc46b]" data-testid="az-flag">{p.flag}</span>}
    </button>
  )
}

const pctTone = (k: number, n: number) => (n ? (k / n >= 0.6 ? C_OVER : k / n <= 0.4 ? C_UNDER : '#c4c0b6') : '#98948b')
/** A searched team that is not on the ranked slate. Recent form at each player's L10 median, which is labeled and is not a book line. */
function TeamCard({ c }: { c: AzTeamCard }) {
  return (
    <section className="mx-0.5 my-2 overflow-hidden rounded-[14px] border border-white/[.07] bg-white/[.025]" data-testid="az-team-card">
      <div className="flex items-center gap-2.5 border-b border-white/[.06] px-3 py-2.5">
        {c.logo && <img src={c.logo} alt="" className="h-7 w-7 shrink-0 object-contain" />}
        <b className="min-w-0 flex-1 truncate text-[14.5px]">{c.name}</b>
        <span className={`chip shrink-0 !text-[11px] ${c.bye ? '!border-brand/40 !text-brand' : ''}`} data-testid="az-team-status">{c.bye ? 'Bye week' : 'Not on this slate'}</span>
      </div>
      <p className="px-3 pt-2 text-[11.5px] leading-snug text-mute">{c.status}. {c.players.length ? 'No current line, so each player shows his recent form against his L10 median.' : ''}</p>
      {!c.players.length && <p className="px-3 pb-3 pt-1 text-[12.5px] text-soft">No game logs for this team in this build.{c.teamHref && <> <Link className="text-brand underline" to={c.teamHref}>Team page</Link></>}</p>}
      <div className="p-1">
        {c.players.map(r => (
          <Link key={r.playerId} to={r.href} className="block rounded-[12px] px-2.5 py-2 hover:bg-white/[.04]" data-testid="az-team-player">
            <span className="flex items-center gap-3">
              <Avatar src={r.headshot} name={r.name} color={r.teamColor} size={36} team={c.abbr} logo={c.logo} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-1.5"><b className="truncate text-[14px]">{r.name}</b><span className="shrink-0 text-[11.5px] text-mute">{r.pos}</span></span>
                <span className="num block truncate text-[12px] text-soft"><b className="text-bone">{fmt(r.line)}</b> {r.market.label} <span className="text-mute">L10 median</span></span>
              </span>
              <span className="shrink-0"><HitBars values={r.recent} line={r.line} /></span>
            </span>
            <span className="num mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-mute">
              <span style={{ color: pctTone(r.l10.over, r.l10.n) }} className="font-bold">Over {r.l10.over}/{r.l10.n}</span>
              <span>L5 {fmt(Math.round(r.l5avg * 10) / 10)}</span><span>L10 {fmt(Math.round(r.l10avg * 10) / 10)}</span>
              {r.seasonAvg !== null && <span>Season {fmt(Math.round(r.seasonAvg * 10) / 10)}</span>}
              {r.last && <span className="ml-auto">Last {r.last}</span>}
            </span>
          </Link>
        ))}
      </div>
    </section>
  )
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange(v: string): void; options: { id: string; label: string }[] }) {
  return (
    <label className="min-w-0 flex-1">
      <span className="sr-only">{label}</span>
      <SheetSelect aria-label={label} className="field day-select w-full cursor-pointer font-semibold" value={value} onChange={e => onChange(e.target.value)}>
        {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
      </SheetSelect>
    </label>
  )
}

export interface AnalyzerProps {
  sport: string
  picks: AzPick[]
  games: AzGame[]
  markets: AzMarket[]
  profileFor(playerId: string, gameId: string): AzProfile | null
  loading?: boolean
  sportSelect?: { value: string; options: { id: string; label: string }[]; onChange(v: string): void }
  /** A searched team with nothing on the ranked slate (bye, off day): its players' recent form, labeled, no posted line */
  teamLookup?(abbr: string): AzTeamCard | null
  /** Search text and game filter come from the page header */
  q?: string
  game?: string
  /** Replaces the ranked list (the Edges board); it opens a player sheet by pick key */
  board?(open: (key: string) => void): ReactNode
  /** A pick for a key the ranked list does not hold (board rows) */
  pickFor?(key: string): AzPick | null
}

/** Ranked list (and the player sheet beside it on desktop). On a phone the list and the sheet are two screens. */
/** The value to show while `busy`: it follows `v` once `v` has been still for `ms`, or `max` after a change first went unshown. Live when not busy. */
function useSettled<T>(v: T, busy: boolean, ms = 420, max = 1200): T {
  const [shown, setShown] = useState(v)
  const since = useRef(0)
  useEffect(() => {
    if (!busy) { since.current = 0; setShown(v); return }
    if (!since.current) since.current = Date.now()
    const t = window.setTimeout(() => { since.current = 0; setShown(v) }, Math.max(0, Math.min(ms, max - (Date.now() - since.current))))
    return () => window.clearTimeout(t)
  }, [v, busy, ms, max])
  return busy ? shown : v
}

export default function PropAnalyzer({ sport, picks: livePicks, games, markets, profileFor, loading, teamLookup, q = '', game = 'all', board, pickFor }: AnalyzerProps) {
  const picks = useSettled(livePicks, !!loading)
  const phone = usePhone()
  const wide = useMedia('(min-width: 1024px)')
  const [sp, setSp] = useSearchParams()
  const [mkt, setMkt] = useState('all')
  const [sort, setSort] = useState<SortKey>('sim')
  const [side, setSide] = useState<'both' | 'over' | 'under'>('both')
  const [sortOpen, setSortOpen] = useState(false)
  const [limit, setLimit] = useState(40)
  const selKey = sp.get('pick')
  const liveGames = useLiveGames(sport, games)
  const sk = sportKey(sport)
  const liveOf = (p: AzPick) => (sk ? liveRead(liveGames.get(p.gameId), p.playerId, p.market.id, isHoops(sk)) : null)
  const top = useRef<HTMLDivElement>(null)
  const list = useMemo(() => {
    const n = q.trim().toLowerCase()
    const f = picks.filter(p => (game === 'all' || p.gameId === game) && (mkt === 'all' || p.market.id === mkt) && (side === 'both' || p.side === side) && (!n || matchesPlayerOrTeam(n, { name: p.name, team: p.team, opp: p.opp }, sportOf(sport))))
    return sortPicks(f, sort)
  }, [picks, game, mkt, q, side, sort, sport])
  // Teams the search names that have no ranked prop at all: every team in the sport is searchable, not just tonight's
  const offSlate = useMemo(() => {
    const n = q.trim()
    if (!teamLookup || n.length < 2) return []
    const sp = sportOf(sport)
    const ranked = new Set(picks.map(p => p.team))
    return teamsFor(sp).filter(t => !ranked.has(t.abbr) && teamMatches(n, t, sp)).slice(0, 3).map(t => teamLookup(t.abbr)).filter((c): c is AzTeamCard => !!c)
  }, [picks, q, sport, teamLookup])
  const sel = picks.find(p => p.key === selKey) ?? (selKey && pickFor ? pickFor(selKey) : null) ?? null
  const shown = sel ?? (board ? null : list[0] ?? null)
  const pick = (p: AzPick | null) => {
    const next = new URLSearchParams(sp)
    if (p) next.set('pick', p.key); else next.delete('pick')
    setSp(next, { replace: !p })
    if (p && !phone && !(board && wide)) top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  useEffect(() => { setLimit(40) }, [game, mkt, q, sort, side])
  const sortLabel = `${SORTS.find(x => x.id === sort)?.label ?? 'Sim %'}${side === 'both' ? '' : ` · ${side === 'over' ? 'Overs' : 'Unders'}`}`
  const chip = (on: boolean) => `gl-pill shrink-0 rounded-full border px-3 py-[7px] text-[12.5px] font-bold transition-colors ${on ? 'border-brand/60 bg-brand/[.14] text-bone' : 'border-white/[.07] bg-white/[.035] text-soft hover:bg-white/[.06]'}`

  const controls = (
    <div className="space-y-2" data-testid="az-controls">
      <div className="flex items-center gap-2">
        <div className="no-scrollbar flex min-w-0 flex-1 gap-1.5 overflow-x-auto" role="group" aria-label="Market" data-testid="az-markets">
          <button type="button" className={chip(mkt === 'all')} aria-pressed={mkt === 'all'} onClick={() => setMkt('all')}>All</button>
          {markets.map(m => <button key={m.id} type="button" className={chip(mkt === m.id)} aria-pressed={mkt === m.id} onClick={() => setMkt(m.id)} data-testid="az-market-chip">{m.label}</button>)}
        </div>
        <button type="button" onClick={() => setSortOpen(true)} className={`${chip(sort !== 'sim' || side !== 'both')} flex items-center gap-1`} data-testid="az-sort" aria-label={`Sort and filter, now ${sortLabel}`}>
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden><path d="M4 7h16M7 12h10M10 17h4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>{sortLabel}
        </button>
      </div>
      <TrackRecord sport={sport} />
    </div>
  )
  const sortSheet = (
    <Sheet open={sortOpen} onClose={() => setSortOpen(false)} title="Sort and filter">
      <div className="space-y-4 px-2 pb-3" data-testid="az-sort-sheet">
        <div>
          <div className="mb-1.5 text-[12px] font-semibold text-mute">Sort by</div>
          <div className="grid grid-cols-3 gap-1.5">
            {SORTS.map(o => <button key={o.id} type="button" aria-pressed={sort === o.id} onClick={() => setSort(o.id)} className={`min-h-[44px] rounded-[12px] text-[14px] font-bold ${sort === o.id ? 'bg-brand text-ink-950' : 'bg-white/[.06] text-bone'}`} data-testid="az-sort-opt">{o.label}</button>)}
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-[12px] font-semibold text-mute">Side</div>
          <div className="grid grid-cols-3 gap-1.5">
            {([['both', 'Both'], ['over', 'Overs'], ['under', 'Unders']] as const).map(([id, l]) => <button key={id} type="button" aria-pressed={side === id} onClick={() => setSide(id)} className={`min-h-[44px] rounded-[12px] text-[14px] font-bold ${side === id ? 'bg-brand text-ink-950' : 'bg-white/[.06] text-bone'}`}>{l}</button>)}
          </div>
        </div>
        <p className="px-1 text-[12px] leading-snug text-mute">Sim % ranks by the sim's chance on the better side, overs and unders in turn, and only lists players the sim gives a real role. L5, L10, L20, H2H and Season sort by how often his logged games cleared the line on that side. Each card says where its line comes from.</p>
        <button type="button" className="btn btn-brand w-full" onClick={() => setSortOpen(false)}>Show {list.length} props</button>
      </div>
    </Sheet>
  )

  const openKey = (key: string) => {
    const next = new URLSearchParams(sp); next.set('pick', key); setSp(next)
    if (!phone && !(board && wide)) top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  const rail = board ? (
    <aside className={`flex min-w-0 flex-col ${phone ? '' : 'panel overflow-hidden p-2'} ${sel ? 'hidden lg:flex' : 'flex'}`} data-testid="az-rail">{board(openKey)}</aside>
  ) : (
    <aside className={`flex min-w-0 flex-col ${phone ? '' : 'panel overflow-hidden'} ${sel ? 'hidden lg:flex' : 'flex'}`} data-testid="az-rail">
      <div className={phone ? 'pb-2' : 'border-b border-white/[.06] p-3'}>{controls}</div>
      <div className={`min-h-0 flex-1 space-y-2 ${phone ? '' : 'overflow-y-auto p-2 lg:max-h-[1180px]'}`}>
        {!loading && !list.length && !offSlate.length && <div className="p-4 text-[13px] text-mute">No props match that.</div>}
        {loading && !list.length && (
          <div className="min-h-[100svh] space-y-2" aria-busy="true" data-testid="az-skeleton">
            <div className="px-0.5 text-[12px] leading-[18px] text-mute">Running the sims…</div>
            {Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-[118px] rounded-[16px]" />)}
          </div>
        )}
        {list.slice(0, limit).map((p, i, a) => (
          <Fragment key={p.key}>
            {p.flag && !a[i - 1]?.flag && <div className="px-1 pt-2 text-[11.5px] leading-snug text-mute"><span className="label !text-[#ffc46b]">Check first</span> The sim and his recent games are far apart, so these are not ranked.</div>}
            <PickCard p={p} active={!phone && shown?.key === p.key} onPick={() => pick(p)} live={liveOf(p)} sport={sport} />
          </Fragment>
        ))}
        {offSlate.map(c => <TeamCard key={c.abbr} c={c} />)}
        {list.length > limit && <button className="btn w-full" onClick={() => setLimit(l => l + 40)}>Show more</button>}
      </div>
    </aside>
  )
  const prof = shown ? profileFor(shown.playerId, shown.gameId) : null
  // Optimizer on a laptop or desktop: the table takes the full width and a player opens in a drawer on the right (desktop-2026-11-27)
  const drawer = !!board && wide
  useEffect(() => {
    if (!drawer || !sel) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') pick(null) }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })
  const profNode = prof && shown ? <Profile key={`${prof.playerId}|${shown.market.id}`} prof={prof} pick={shown} sport={prof.league ?? sport} live={liveGames.get(shown.gameId)} tip={games.find(g => g.id === shown.gameId)?.ms} onClose={() => pick(null)} variant={phone && sel ? 'sheet' : 'panel'} /> : null
  if (drawer) return (
    <div ref={top} className="scroll-mt-20" data-testid="prop-analyzer">
      <aside className="flex min-w-0 flex-col" data-testid="az-rail">{board!(openKey)}</aside>
      {sortSheet}
      {sel && profNode && <>
        <button type="button" aria-label="Close player" className="opt-scrim" onClick={() => pick(null)} />
        <div className="opt-drawer p-3" role="dialog" aria-modal="true" aria-label="Player research" data-testid="opt-drawer">{profNode}</div>
      </>}
    </div>
  )
  return (
    <div ref={top} className="grid scroll-mt-20 items-start gap-4 lg:grid-cols-[384px_minmax(0,1fr)] xl:grid-cols-[420px_minmax(0,1fr)]" data-testid="prop-analyzer">
      {rail}
      {sortSheet}
      <div className={`min-w-0 ${sel ? '' : 'hidden lg:block'}`}>
        {sel && !phone && <button className="mb-2 inline-flex min-h-[44px] items-center pr-4 text-[14px] font-semibold text-soft hover:text-bone lg:hidden" onClick={() => pick(null)}>← All props</button>}
        {profNode ?? <div className="panel p-6 text-[13px] text-mute">{offSlate.length ? 'Tap a player on the left to open his research.' : board ? 'Pick an edge on the left.' : 'Pick a prop on the left.'}</div>}
      </div>
    </div>
  )
}

type Split = 'all' | 'home' | 'away' | 'opp'

function Profile({ prof, pick, sport, onClose, variant = 'panel', live, tip }: { prof: AzProfile; pick: AzPick; sport: string; onClose?: () => void; variant?: 'sheet' | 'panel'; live?: LiveGame; tip?: number }) {
  const [win, setWin] = useState('l10')
  const [mid, setMid] = useState(pick.market.id)
  const pm: AzProfileMarket | undefined = prof.markets.find(m => m.market.id === mid) ?? prof.markets[0]
  const [side, setSide] = useState<'over' | 'under'>(pick.side)
  const [season, setSeason] = useState<string>('all')
  const [n, setN] = useState(10)
  const [split, setSplit] = useState<Split>('all')
  const startLine = pm ? (pm.market.id === pick.market.id ? pick.line : pm.line) : 0
  const ul = useUserLine(userLineKey(sport, prof.playerId, pm?.market.id ?? ''), startLine)
  if (!pm) return null
  const line = ul.line
  const custom = ul.custom
  const lineSrc: LineSrc = pm.market.id === pick.market.id ? pick.lineSrc : pm.lineSrc
  const real = pm.real ?? (pm.market.id === pick.market.id ? pick.real : undefined)
  const posted = lineSrc === 'book' || lineSrc === 'real' || !!real
  const step = pm.market.step <= 1 ? 0.5 : pm.market.step
  // Every window at the current line, for the side shown, whatever the filters say
  const curSeason = pm.rows.length ? Math.max(...pm.rows.map(r => r.season)) : 0
  const sideHit = (rs: AzRow[]) => ({ hit: rs.filter(r => (side === 'over' ? r.v > line : r.v < line)).length, n: rs.length })
  const hoops = (prof.league === 'NFL' || prof.league === 'CFB' || sport === 'nfl' || sport === 'cfb') ? 'football' as const : 'hoops' as const
  const thisLab = seasonWindowLabel(curSeason, hoops)
  const lastLab = seasonWindowLabel(curSeason - 1, hoops)
  const H = (rs: AzRow[]) => hitRate(rs.map(r => r.v), line)
  const sheetWins = pm.market.simOnly ? [] : [
    { id: 'h2h', label: 'H2H', hit: H(pm.rows.filter(r => r.opp === prof.opp)) },
    { id: 'l5', label: 'L5', hit: H(pm.rows.slice(-5)) },
    { id: 'l10', label: 'L10', hit: H(pm.rows.slice(-10)) },
    { id: 'l20', label: 'L20', hit: H(pm.rows.slice(-20)) },
    { id: 'season', label: thisLab, hit: H(pm.rows.filter(r => r.season === curSeason)) },
    { id: 'last', label: lastLab, hit: H(pm.rows.filter(r => r.season === curSeason - 1)) },
  ]

  const pool = pm.rows.filter(r => (season === 'all' || String(r.season) === season) && (split === 'all' || (split === 'home' ? r.home : split === 'away' ? !r.home : r.opp === prof.opp)))
  const byWin = (id: string, src: AzRow[]) => {
    if (id === 'l5') return src.slice(-5)
    if (id === 'l10') return src.slice(-10)
    if (id === 'l20') return src.slice(-20)
    if (id === 'season') return src.filter(r => r.season === curSeason)
    if (id === 'last') return src.filter(r => r.season === curSeason - 1)
    if (id === 'h2h') return src.filter(r => r.opp === prof.opp)
    return src.slice(-10)
  }
  const rows = byWin(win, pool)
  const vals = rows.map(r => r.v)
  const hits = vals.filter(v => (side === 'over' ? v > line : v < line)).length
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0
  const l10h = sideHit(pm.rows.slice(-10))
  const simP = pm.pmf ? shownSideChance(prof.league ?? 'NBA', pm.calStat, side, side === 'over' ? pOver(pm.pmf, line) : 1 - pOver(pm.pmf, line) - pushAt(pm, line), pushAt(pm, line), l10h.hit, l10h.n) : pm.simYes !== undefined ? (side === 'over' ? pm.simYes : 1 - pm.simYes) : null
  const showEv = custom
  const maxN = Math.max(1, pool.length)
  const propsPred = !pm.market.simOnly && prof.league ? propsPredict({
    league: prof.league,
    market: pm.market.id,
    line,
    home: prof.home,
    opp: prof.opp,
    prior: pm.rows.map((r): PriorGame => ({ value: r.v, home: r.home, opp: r.opp, date: r.date ?? ymdET(r.ms), min: r.min ?? 0, season: r.season })),
    restDays: prof.restDays,
    oppZ: prof.oppZ?.[pm.market.id] ?? 0,
    curSeason: prof.curSeason ?? curSeason,
    ctx: prof.ctxFor?.(pm.market.id),
  }) : null

  const filters = (
    <div className="space-y-3 p-3" data-testid="az-filters">
      <Group label="Season" value={season} onChange={setSeason} options={[...prof.seasons.map(s => ({ id: String(s.id), label: s.label })), { id: 'all', label: 'All' }]} />
      <Group label="Splits" value={split} onChange={v => setSplit(v as Split)} options={[{ id: 'all', label: 'All' }, { id: 'home', label: 'Home' }, { id: 'away', label: 'Away' }, { id: 'opp', label: `vs ${prof.opp}` }]} />
    </div>
  )

  const fmtD = (r: AzRow) => {
    if (r.date) return `${Math.floor((r.date % 10000) / 100)}/${r.date % 100}`
    if (r.ms) return new Date(r.ms).toLocaleDateString([], { month: 'numeric', day: 'numeric' })
    return r.label
  }
  const bars = rows.map(r => ({ id: r.key, v: r.v, opp: r.opp, home: r.home, sub: fmtD(r) }))
  const support = [
    // Minutes are a basketball stat; a missing value is left out (shown as unavailable), never counted as 0
    ...(hoops === 'hoops' && rows.some(r => r.min != null) ? [{ k: 'MIN', values: rows.flatMap(r => (r.min == null ? [] : [r.min])) }] : []),
    { k: pm.market.label, values: vals },
  ]
  const sl = (prof.league ?? sport).toLowerCase()
  const matchupTo = pick.gameId
    ? ((sl === 'nfl' || sl === 'cfb') ? `/${sl}/game/${pick.gameId}/players` : `${sl === 'cbb' ? '/cbb' : '/nba'}/game/${pick.gameId}/players`)
    : undefined
  const insights = (
    <div className="space-y-3">
      {pick.flag && <div className="rounded-[10px] border border-warn/30 bg-warn/10 px-3 py-2 text-[12.5px] text-[#ffc46b]">{pick.flag}</div>}
      {propsPred?.ok ? (
        <div>
          <div className="text-[12px] font-semibold text-mute">Props model</div>
          <div className="mt-0.5 text-[15px] font-extrabold" data-testid="props-conf">{CONF_LABEL[propsPred.confidence]}</div>
          <div className="mt-1 text-[13px] leading-snug text-soft" data-testid="props-drivers">{propsPred.drivers.map(d => d.label).join(' · ') || 'History only.'}</div>
        </div>
      ) : <div className="text-mute">{propsPred && !propsPred.ok ? 'Needs at least 5 logged games.' : (pm.market.simOnly ? 'No history for this market.' : 'No props model for this market.')}</div>}
      {real && (
        <div>
          <div className="text-[12px] font-semibold text-mute">Market</div>
          <RealStrip real={real} side={side} proj={pm.pmf ? pmfMean(pm.pmf) : undefined} links line={line} />
        </div>
      )}
      <div>
        <div className="text-[12px] font-semibold text-mute">Off the Bench sim</div>
        {simP !== null ? (
          <div className="mt-1 text-[13px] text-soft">
            {pctText(simP, 0)} {side} {fmt(line)}
            {pm.pmf ? ` · mean ${pmfMean(pm.pmf).toFixed(1)}` : ''}
            {pm.pmf ? ` · median ${fmt(pmfQuantile(pm.pmf, 0.5))}` : ''}
          </div>
        ) : <div className="mt-1 text-[13px] text-mute">The sim has no number for this market in this game.</div>}
      </div>
      <p className="text-[12px] text-mute">Next game {prof.home ? 'vs' : '@'} {prof.opp} · {prof.when}.{!posted && ' No posted sportsbook line, starting line is the Off the Bench (OTB) line.'}</p>
    </div>
  )

  const sk = sportKey(prof.league ?? sport)
  const lv = sk ? liveRead(live, prof.playerId, pm.market.id, isHoops(sk)) : null
  const legP = propsPred?.ok ? (side === 'over' ? propsPred.pOver : propsPred.pUnder) : simP
  const slipLeg = sk && pick.gameId && legP != null ? () => ({
    sport: sk, gameId: pick.gameId, tip, pid: prof.playerId, name: prof.name, team: prof.team, opp: prof.opp, home: prof.home,
    m: pm.market.id, ml: pm.market.label, line, side, p: legP, src: (propsPred?.ok ? 'props' : 'sim') as 'props' | 'sim',
    headshot: prof.headshot, color: prof.teamColor, hist: legHist(pm.rows, line, side),
  }) : null
  const logo = pick.logo ?? teamLogo(prof.team, sportOf(prof.league ?? sport))

  return (
    <PropSheet
      variant={variant}
      testId="az-profile"
      onClose={onClose}
      matchupTo={matchupTo}
      name={prof.name}
      pos={prof.pos}
      team={prof.team}
      teamColor={prof.teamColor}
      headshot={prof.headshot}
      logo={logo}
      status={prof.status || 'Active'}
      marketName={pm.market.name}
      markets={prof.markets.map(m => ({ id: m.market.id, label: m.market.label }))}
      marketId={pm.market.id}
      onMarket={setMid}
      windows={sheetWins}
      windowId={win}
      onWindow={setWin}
      filter={filters}
      side={side}
      onSide={setSide}
      line={line}
      odds={ul.odds}
      oddsSet={ul.oddsSet}
      step={step}
      onLine={ul.setLine}
      onOdds={ul.setOdds}
      custom={custom}
      onResetLine={ul.reset}
      srcLabel={[lineSrcLabel(lineSrc, real), marketHitLabel(real?.books, line, pm.market.id, side)].filter(Boolean).join(' · ')}
      showEv={showEv}
      pred={propsPred}
      sim={{ p: simP, push: pushAt(pm, line), mean: pm.pmf ? pmfMean(pm.pmf) : undefined, median: pm.pmf ? fmt(pmfQuantile(pm.pmf, 0.5)) : undefined, note: 'The sim has no number for this market.' }}
      bars={bars}
      emptyChart={pm.market.simOnly ? <div className="px-4 py-10 text-center text-[13px] text-soft">Game logs do not record {pm.market.name.toLowerCase()}, so there is no game by game history. The sim number is above.</div> : undefined}
      support={support}
      splits={buildPropSplits(
        pm.rows.map(r => ({ value: r.v, home: r.home, opp: r.opp, date: r.date ?? ymdET(r.ms), season: r.season })),
        { line, side, opp: prof.opp, home: prof.home, restDays: prof.restDays, curSeason: prof.curSeason ?? curSeason, teamDates: prof.teamDates, defBuckets: prof.defBuckets?.[pm.market.id] ?? null, football: hoops === 'football' },
      )}
      insights={insights}
      live={lv ? <LiveBar r={lv} line={line} side={side} label={pm.market.label} size="md" /> : undefined}
      dockExtra={<SlipButton leg={slipLeg} />}
      mates={pm.market.simOnly ? undefined : prof.mateRowsFor?.(pm.market.id, line, side)}
      notes={pm.market.simOnly ? undefined : prof.notesFor?.(pm.market.id)}
      banner={pick.flag && variant === 'panel' ? <div className="rounded-[10px] border border-warn/30 bg-warn/10 px-3 py-2 text-[12.5px] font-semibold text-[#ffc46b]">{pick.flag}</div> : undefined}
      footerNote={!posted ? 'No posted sportsbook line, starting line is the Off the Bench (OTB) line.' : undefined}
    />
  )
}


const pushAt = (pm: AzProfileMarket, line: number) => {
  if (!pm.pmf || !Number.isInteger(line)) return 0
  return pOver(pm.pmf, line - 0.5) - pOver(pm.pmf, line)
}

function Tile({ k, v, tone }: { k: string; v: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="min-w-[64px] rounded-[10px] bg-white/[.04] px-2 py-1.5 text-center">
      <div className="text-[11px] font-semibold text-mute">{k}</div>
      <div className={`display-num num text-[22px] ${tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-bad' : 'text-bone'}`}>{v}</div>
    </div>
  )
}
function Mini({ k, v }: { k: string; v: string }) {
  return <div className="rounded-[8px] bg-white/[.04] px-1 py-1"><div className="text-[11px] font-semibold text-mute">{k}</div><div className="num text-[13px] font-extrabold">{v}</div></div>
}
function Group({ label, value, onChange, options }: { label: string; value: string; onChange(v: string): void; options: { id: string; label: string }[] }) {
  return (
    <div>
      <div className="mb-1.5 text-[12px] font-semibold text-mute">{label}</div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {options.map(o => <button key={o.id} aria-pressed={value === o.id} onClick={() => onChange(o.id)} className={`min-h-[36px] rounded-[10px] px-3 text-[13px] font-semibold ${value === o.id ? 'bg-brand/15 text-bone shadow-[inset_0_0_0_1px_rgba(0,144,232,.6)]' : 'bg-white/[.04] text-soft'}`}>{o.label}</button>)}
      </div>
    </div>
  )
}

export function BarChart({ rows, line, side }: { rows: AzRow[]; line: number; side: 'over' | 'under' }) {
  const [box, w] = useWidth<HTMLDivElement>()
  const W = Math.max(280, w || 640), H = 250, top = 22, bot = 34
  if (!rows.length) return <div ref={box} className="mt-4 py-10 text-center text-[13px] text-mute">No games match these filters.</div>
  const max = Math.max(line * 1.25, ...rows.map(r => r.v), 1)
  const y = (v: number) => top + (1 - v / max) * (H - top - bot)
  const slot = W / rows.length
  const bw = Math.min(46, slot * 0.68)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(t => Math.round(max * t * 10) / 10)
  const labelEvery = slot < 22 ? Math.ceil(22 / slot) : 1
  return (
    <div ref={box} className="mt-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="gl-chart block w-full" role="img" aria-label={`Game by game values against ${line}`} data-testid="az-chart">
        <defs>
          <linearGradient id="azOver" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#7af0b0" /><stop offset="1" stopColor="#1fa865" /></linearGradient>
          <linearGradient id="azUnder" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ff8080" /><stop offset="1" stopColor="#c42d2d" /></linearGradient>
        </defs>
        {ticks.map(t => <g key={t}><line x1={0} x2={W} y1={y(t)} y2={y(t)} stroke="#2c2c2c" strokeWidth={1} /><text x={2} y={y(t) - 3} fontSize={9.5} fill="#6e6a62">{fmt(t)}</text></g>)}
        {rows.map((r, i) => {
          const x = i * slot + (slot - bw) / 2
          const hit = side === 'over' ? r.v > line : r.v < line
          const push = r.v === line
          const yy = y(Math.max(r.v, max * 0.012))
          return (
            <g key={r.key}>
              <rect x={x} y={yy} width={bw} height={H - bot - yy} rx={Math.min(6, bw / 3)} fill={push ? '#5a5750' : hit ? 'url(#azOver)' : 'url(#azUnder)'} opacity={0.95} className="gl-b"><title>{`${r.label} ${r.home ? 'vs' : '@'} ${r.opp}: ${r.v}`}</title></rect>
              <Sheen x={x} y={yy} width={bw} height={H - bot - yy} rx={Math.min(6, bw / 3)} />
              {(slot >= 18 || i % labelEvery === 0) && <text x={x + bw / 2} y={yy - 5} textAnchor="middle" fontSize={slot < 24 ? 9 : 11} fontWeight={800} fill="#f4f4ee">{fmt(r.v)}</text>}
              {i % labelEvery === 0 && <>
                <text x={x + bw / 2} y={H - bot + 13} textAnchor="middle" fontSize={9} fill="#98948b">{r.label}</text>
                <text x={x + bw / 2} y={H - bot + 25} textAnchor="middle" fontSize={10} fontWeight={700} fill="#c4c0b6">{r.home ? '' : '@'}{r.opp}</text>
              </>}
            </g>
          )
        })}
        <line x1={0} x2={W} y1={y(line)} y2={y(line)} stroke="#0090e8" strokeWidth={2} strokeDasharray="6 5" className="gl-mark" />
        <rect x={W - 46} y={y(line) - 18} width={44} height={16} rx={8} fill="#0090e8" className="gl-tag" />
        <text x={W - 24} y={y(line) - 6} textAnchor="middle" fontSize={11} fontWeight={800} fill="#1d1d1d">{fmt(line)}</text>
      </svg>
    </div>
  )
}
