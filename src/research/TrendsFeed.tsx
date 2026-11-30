import { useMemo, useState } from 'react'
import { isCbb, lp } from '../league'
import { teamOptionLabel } from '../hub/teamSearch'
import { Link } from 'react-router-dom'
import { useStore } from '../store'
import { realFor, useRealLines } from '../odds/realOdds'
import { Empty, TeamDot } from '../ui'
import { teamLogo } from '../logos'
import { defaultLine } from '../markets'
import { teamByAbbr } from '../data/nbaTeams'
import type { ResearchData } from './data'
import { RESEARCH_STATS } from './stats'
import { MiniBars, RateChip, C_OVER, C_UNDER } from './charts'
import { MIN_SAMPLE, buildTrends, filterTrends, headline, type TrendCard, type TrendFilter, type TrendTarget, type TrendWindow } from './trends'
import { Select } from '../components/Sheet'
import { flagOf, playerAvail } from '../lib/avail'

const WINDOW_OPTS: { id: TrendFilter['window']; label: string }[] = [
  { id: 'any', label: 'Any trend' }, { id: 'l5', label: 'Last 5' }, { id: 'l10', label: 'Last 10' }, { id: 'l20', label: 'Last 20' },
  { id: 'season', label: 'This season' }, { id: 'streak', label: 'Streak' }, { id: 'opp', label: 'Vs opponent' }, { id: 'minutes', label: 'Minutes trend' },
]
const RATE_OPTS = [0.6, 0.7, 0.8, 0.9, 1]
const SORT_OPTS: { id: TrendFilter['sort']; label: string }[] = [{ id: 'rate', label: 'Hit rate' }, { id: 'sample', label: 'Sample size' }, { id: 'streak', label: 'Streak length' }, { id: 'tip', label: 'Tip off' }]
const PAGE = 18

const tipText = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })

/** Trend cards for the slate: streaks and hit rates at the posted sportsbook main line, or the Off the Bench line when no book has the prop. */
export default function TrendsFeed({ data, game }: { data: ResearchData; game: string }) {
  const s = useStore()
  const real = useRealLines(isCbb() ? 'cbb' : 'nba')
  const [f, setF] = useState<TrendFilter>({ stat: 'all', team: 'all', game: 'all', window: 'any', minRate: 0.8, sort: 'rate' })
  const [small, setSmall] = useState(false)
  const [shown, setShown] = useState(PAGE)
  const filter = { ...f, game }

  const targets = useMemo(() => {
    const out: TrendTarget[] = [], played = new Set<string>()
    // A team can sit in two games on a long slate. Each player gets his next game only, as the card is about that matchup.
    for (const g of [...s.dayGames].sort((a, b) => a.tipoff.localeCompare(b.tipoff))) {
      const simPlayers = new Map((s.sims[g.id]?.summary.players ?? []).map(p => [p.id, p]))
      for (const [abbr, opp, home] of [[g.awayId, g.homeId, false], [g.homeId, g.awayId, true]] as const) {
        const team = s.baseTeamById(abbr)
        for (const player of data.players) {
          if (player.team !== abbr || played.has(player.id)) continue
          played.add(player.id)
          // Same rule as the sim lineup: Out, Doubtful, unavailable and the user's Out switch sit, so no trend is offered for them
          const av = playerAvail(team, player.id, s.overrides[player.id])
          if (av.sits) continue
          out.push({
            player, opp, home, gameId: g.id, tipoff: g.tipoff, injury: flagOf(av),
            simLine: stat => { const pmf = simPlayers.get(player.id)?.stats[stat.sim]; return pmf ? defaultLine(pmf) : undefined },
            marketLine: stat => realFor(real, g.id, player.id, stat.id)?.line,
          })
        }
      }
    }
    return out
  }, [s.dayGames, s.sims, s.baseTeamById, s.overrides, data, real])

  const cards = useMemo(() => buildTrends(targets, { curSeason: data.curSeason, smallSamples: small, minRate: 0.6 }), [targets, data.curSeason, small])
  const list = useMemo(() => filterTrends(cards, filter), [cards, filter.stat, filter.team, filter.game, filter.window, filter.minRate, filter.sort])
  const teams = useMemo(() => [...new Set(s.dayGames.flatMap(g => [g.awayId, g.homeId]))].sort(), [s.dayGames])
  const set = (p: Partial<TrendFilter>) => { setF(x => ({ ...x, ...p })); setShown(PAGE) }
  const sel = 'field min-w-0 w-full'

  return (
    <div className="space-y-3" data-testid="trends-feed">
      <div className="panel space-y-3 p-3 sm:p-4" data-testid="trend-filters">
        <div className="scroll-row flex flex-wrap gap-1.5" role="group" aria-label="Trend stat">
          <button className="pill" aria-pressed={f.stat === 'all'} onClick={() => set({ stat: 'all' })}>All stats</button>
          {RESEARCH_STATS.map(k => <button key={k.id} className="pill" aria-pressed={f.stat === k.id} onClick={() => set({ stat: k.id })}>{k.label}</button>)}
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <label className="min-w-0"><span className="label mb-1 block">Team</span>
            <Select className={sel} value={f.team} onChange={e => set({ team: e.target.value })} aria-label="Team"><option value="all">All teams</option>{teams.map(t => <option key={t} value={t}>{teamOptionLabel(t, isCbb() ? 'cbb' : 'nba')}</option>)}</Select></label>
          <label className="min-w-0"><span className="label mb-1 block">Trend type</span>
            <Select className={sel} value={f.window} onChange={e => set({ window: e.target.value as TrendFilter['window'] })} aria-label="Trend type">{WINDOW_OPTS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></label>
          <label className="min-w-0"><span className="label mb-1 block">Hit rate</span>
            <Select className={sel} value={f.minRate} onChange={e => set({ minRate: Number(e.target.value) })} aria-label="Minimum hit rate">{RATE_OPTS.map(r => <option key={r} value={r}>{Math.round(r * 100)}% or better</option>)}</Select></label>
          <label className="min-w-0"><span className="label mb-1 block">Sort</span>
            <Select className={sel} value={f.sort} onChange={e => set({ sort: e.target.value as TrendFilter['sort'] })} aria-label="Sort trends">{SORT_OPTS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></label>
        </div>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[12.5px] text-soft sm:min-h-0">
          <input type="checkbox" checked={small} onChange={e => { setSmall(e.target.checked); setShown(PAGE) }} data-testid="small-samples" />
          Also show opponent trends from 3 or 4 games (small sample)
        </label>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1 text-[12.5px] text-mute">
        <span data-testid="trend-count"><b className="text-bone">{list.length}</b> trend{list.length === 1 ? '' : 's'}{game !== 'all' ? ' in this game' : ' on the slate'}</span>
        <span>Needs {MIN_SAMPLE}+ games. Lines are the sportsbook main line, or the Off the Bench line when no book has the prop.</span>
      </div>

      {list.length === 0 ? <Empty>No trends match these filters. Lower the hit rate, pick a different trend type, or choose all stats.</Empty> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="trend-cards">
          {list.slice(0, shown).map(c => <TrendCardView key={c.key} c={c} />)}
        </div>
      )}
      {list.length > shown && <div className="flex justify-center pt-1"><button className="btn" onClick={() => setShown(n => n + PAGE)} data-testid="trend-more">Show {Math.min(PAGE, list.length - shown)} more of {list.length - shown}</button></div>}
    </div>
  )
}

const badgeLabel: Record<TrendWindow, string> = { l5: 'L5', l10: 'L10', l20: 'L20', season: 'Season', streak: 'Streak', opp: 'Vs opp' }

export function TrendCardView({ c }: { c: TrendCard }) {
  const tm = teamByAbbr(c.team)
  const good = c.type === 'minutes' ? c.minutes!.dir === 'up' : c.side === 'over'
  const color = c.type === 'minutes' ? (c.minutes!.dir === 'up' ? C_OVER : C_UNDER) : c.side === 'over' ? C_OVER : C_UNDER
  const to = lp(c.type === 'minutes' ? `/research/${c.playerId}` : `/research/${c.playerId}?stat=${c.stat!.id}&line=${c.line}`)
  return (
    <Link to={to} className="panel lift flex flex-col gap-2.5 p-3 sm:p-3.5" data-testid="trend-card" data-kind={c.type} data-side={c.side}>
      <div className="flex items-center gap-2.5">
        <TeamDot abbr={c.team} color={tm?.color ?? '#3d3d3b'} size={30} logo={teamLogo(c.team, isCbb() ? 'cbb' : 'nba')} />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="flex items-center gap-2"><b className="truncate text-[15.5px]">{c.name}</b>{c.injury && c.injury !== 'Probable' && <span className="chip !py-0 !text-[11px]">{c.injury}</span>}</div>
          <div className="text-[12.5px] text-mute">{c.pos} · {c.home ? 'vs' : 'at'} {c.opp} · {tipText(c.tipoff)}</div>
        </div>
        <span className="chip shrink-0 !border-line !bg-ink-700 !text-bone">{c.type === 'minutes' ? 'MIN' : `${c.stat!.label} ${c.line}`}</span>
      </div>
      <div className="display-sm text-[17px] leading-tight" style={{ color }} data-testid="trend-headline">{headline(c)}</div>
      <div className="flex flex-wrap gap-1.5">
        {c.type === 'minutes'
          ? c.minutes!.values.map((v, i) => <span key={i} className="num rounded-md border border-ink-600 px-1.5 py-0.5 text-[12.5px] text-soft">{Math.round(v)}</span>)
          : c.badges.map(b => (
            <span key={b.kind} className={`num inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12.5px] ${good ? 'border-good/40 text-good' : 'border-bad/40 text-bad'}`} title={b.small ? `Only ${b.n} games, a small sample` : undefined}>
              <span className="text-[12px] font-semibold opacity-80">{badgeLabel[b.kind]}</span>{b.text}{b.small && <span className="text-[11.5px] text-warn"> small sample</span>}
            </span>
          ))}
      </div>
      <MiniBars values={c.recent} line={c.type === 'minutes' ? undefined : c.line} neutral={c.type === 'minutes'} label={c.type === 'minutes' ? `${c.name} minutes in the last ${c.recent.length} games` : `${c.name} ${c.stat!.name} in the last ${c.recent.length} games against ${c.line}`} />
      {c.type === 'hit' && (
        <div className="flex flex-wrap gap-1.5">
          <RateChip label="L5" h={c.h5} side={c.side} /><RateChip label="L10" h={c.h10} side={c.side} /><RateChip label="Season" h={c.hSeason} side={c.side} /><RateChip label={`H2H ${c.opp}`} h={c.hH2h} side={c.side} title={c.hH2h ? `${c.side === 'over' ? c.hH2h.over : c.hH2h.under} ${c.side} in ${c.hH2h.n} games vs ${c.opp}, both seasons` : `No games vs ${c.opp} in the logs`} />
        </div>
      )}
      <div className="text-[12px] text-mute">{c.type === 'minutes' ? 'Minutes in the latest games, oldest to newest.' : `${c.lineFrom === 'real' ? 'Market line' : 'OTB line'}. Green bars cleared it, red bars did not.`}</div>
    </Link>
  )
}

