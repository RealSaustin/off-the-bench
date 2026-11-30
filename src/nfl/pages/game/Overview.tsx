import DkTable from '../../../components/DkTable'
import { marketCheck } from '../../marketCheck'
import { fair, pctText, sgn } from '../../../markets'
import { pAtLeast, pEq, pOver, pmfMean, pmfQuantile, pmfSd } from '../../../sim/pmf'
import { Bar, EdgeBadge, Note, Section, StatBox, TeamDot } from '../../../ui'
import PmfHist from '../../../components/PmfHist'
import { tcolor } from '../../lib'
import type { NflSlateGame } from '../../bundle'
import type { NflSummary } from '../../summary'
import type { TeamSim } from '../../types'
import { useNfl } from '../../store'
import { isOutStatus } from '../../../lib/status'

export default function Overview({ game, sim: s }: { game: NflSlateGame; sim: NflSummary }) {
  const { home, away, odds } = game
  const hw = s.homeWin
  const mc = marketCheck(hw, -pmfMean(s.margin.G), odds)
  const mkt = mc ? mc.mkt : null
  const medHome = pmfQuantile(s.home.G, 0.5), medAway = pmfQuantile(s.away.G, 0.5)
  const st = useNfl()
  const b = Object.keys(st.lineup(game.id)).length ? st.baseSims[game.id] : undefined
  return (
    <div className="space-y-5">
      {b && (
        <div data-testid="lineup-compare" className="panel flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-[13px] font-semibold">
          <span className="display-sm text-[12px] text-brand-ink">Custom lineup vs the injury report</span>
          <span className="num">{home.abbr} win {pctText(hw, 1)} <span className="text-ink-600">(was {pctText(b.homeWin, 1)})</span></span>
          <span className="num">Margin {home.abbr} {sgn(pmfMean(s.margin.G))} <span className="text-ink-600">(was {sgn(pmfMean(b.margin.G))})</span></span>
          <span className="num">Total {pmfMean(s.total.G).toFixed(1)} <span className="text-ink-600">(was {pmfMean(b.total.G).toFixed(1)})</span></span>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatBox tone="orange" label={`${home.abbr} win`} value={pctText(hw, 1)} sub={`Fair ${fair(hw)}`} />
        <StatBox tone="cream" label={`${away.abbr} win`} value={pctText(1 - hw, 1)} sub={`Fair ${fair(1 - hw)}`} />
        <StatBox label="Median score" value={`${medAway} to ${medHome}`} sub={`${away.abbr} to ${home.abbr}`} />
        <StatBox label="Overtime" value={pctText(s.ot, 1)} sub={`Tie ${pctText(s.tie, 1)}`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Win probability" aside={mkt !== null ? <span>vs {odds!.provider}</span> : undefined}>
          <div className="space-y-3 px-4 py-4">
            {([[home, hw, mkt], [away, 1 - hw, mkt === null ? null : 1 - mkt]] as const).map(([t, p, e]) => (
              <div key={t.abbr} className="flex items-center gap-3">
                <TeamDot abbr={t.abbr} color={tcolor(t)} />
                <div className="min-w-0 flex-1"><div className="mb-1 flex justify-between gap-2 text-[13px] font-bold"><span className="truncate">{t.name}</span><span className="num shrink-0">{pctText(p)} <span className="text-mute">fair {fair(p)}</span></span></div><Bar p={p} color={tcolor(t)} /></div>
                {e !== null && <div className="w-[70px] shrink-0 text-right text-[11.5px] text-mute num">DK {pctText(e)}</div>}
              </div>
            ))}
            {mc && !mc.far && <div className="flex flex-wrap items-center gap-2 text-[12px] text-mute">Sim minus market for {home.abbr}: <EdgeBadge edge={mc.gap} /> <span>(vig removed: market disagreement, not a return. Model EV at the actual price is in the table below.)</span></div>}
            {mc?.far && <div data-testid="far-market" className="flex flex-wrap items-center gap-2 text-[12px] text-mute"><span className="chip !text-soft">Sim far from market · check injuries/news</span><span className="num">Raw sim {home.abbr} {pctText(hw)} vs DK {pctText(mc.mkt)}. Blend {pctText(mc.blended)} (fair {fair(mc.blended)}). In the backtest the line was usually right when the gap was this big, so this is not an edge.</span></div>}
          </div>
          <Note>{game.neutral ? 'Neutral site: no home field edge. ' : `${home.abbr} gets a small home field bump. `}Overtime follows the current regular season rule: each team gets a possession, then sudden death. Ties are possible and a tie counts as half a win in the moneyline row.</Note>
        </Section>

        {odds ? <DkTable s={s} dk={{ spreadHome: odds.spreadHome, total: odds.total, mlHome: odds.mlHome, mlAway: odds.mlAway, spreadHomePrice: odds.spreadOddsHome, spreadAwayPrice: odds.spreadOddsAway, overPrice: odds.overOdds, underPrice: odds.underOdds }} home={home.abbr} away={away.abbr} provider={odds.provider} note="A tie refunds a two way moneyline, so the sim's tie chance is counted as a push in the moneyline rows." />
          : <Section title="DraftKings vs the sim"><Note>No odds for this game yet.</Note></Section>}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Total points" aside={<span>mean {pmfMean(s.total.G).toFixed(1)} · 80% range {pmfQuantile(s.total.G, 0.1)} to {pmfQuantile(s.total.G, 0.9)}</span>}>
          <div className="px-3 py-3"><PmfHist pmf={s.total.G} line={odds?.total} side={odds ? 'Over' : 'none'} /></div>
        </Section>
        <Section title={`Margin (${home.abbr} minus ${away.abbr})`} aside={<span>mean {sgn(pmfMean(s.margin.G))} · 80% range {pmfQuantile(s.margin.G, 0.1)} to {pmfQuantile(s.margin.G, 0.9)}</span>}>
          <div className="px-3 py-3"><PmfHist pmf={s.margin.G} line={odds ? -odds.spreadHome : undefined} side={odds ? 'Over' : 'none'} color={tcolor(home)} /></div>
        </Section>
      </div>

      <Section title="By quarter" aside={<span>Mean points and who wins each period</span>}>
        <table className="tbl tbl-stack">
          <thead><tr><th>Period</th><th>{away.abbr} pts</th><th>{home.abbr} pts</th><th>Total</th><th>{home.abbr} leads</th><th>{away.abbr} leads</th><th>Tie</th></tr></thead>
          <tbody>
            {(['Q1', 'Q2', 'Q3', 'Q4', 'H1', 'H2'] as const).map(per => {
              const m = s.margin[per], hwP = pAtLeast(m, 1), tie = pEq(m, 0)
              return <tr key={per}><td className="font-bold">{per}</td><td className="num">{pmfMean(s.away[per]).toFixed(1)}</td><td className="num">{pmfMean(s.home[per]).toFixed(1)}</td><td className="num">{pmfMean(s.total[per]).toFixed(1)}</td><td className="num">{pctText(hwP)}</td><td className="num">{pctText(1 - hwP - tie)}</td><td className="num text-mute">{pctText(tie)}</td></tr>
            })}
          </tbody>
        </table>
        <Note>Overtime points count in the full game rows, not in a quarter.</Note>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        {([away, home] as const).map((t, k) => <Lineup key={t.id} game={game} side={k === 0 ? 'away' : 'home'} sim={k === 0 ? game.awaySim : game.homeSim} />)}
      </div>
      {game.notes.length > 0 && <p className="px-1 text-[12px] text-mute">{game.notes.join(' · ')}</p>}
    </div>
  )
}

function Lineup({ game, side, sim }: { game: NflSlateGame; side: 'home' | 'away'; sim: TeamSim }) {
  const team = game[side]
  const depth = game.depth[side]
  const inSim = new Set([sim.qb, ...sim.rbs, ...sim.rec, sim.k].map(p => p.id))
  const rows = depth.filter(r => ['QB', 'RB', 'WR', 'TE', 'K'].includes(r.pos) && (inSim.has(r.id) || r.status !== 'Active'))
  const inj = game.injuries.filter(i => i.team === side && (isOutStatus(i.status) || i.status === 'Questionable'))
  return (
    <Section title={team.name} aside={<span>Depth chart and availability</span>}>
      <table className="tbl">
        <thead><tr><th>Player</th><th>Pos</th><th>In the sim</th><th>Injury status</th></tr></thead>
        <tbody>
          {rows.map(r => {
            const used = inSim.has(r.id)
            const st = r.status === 'Active' ? '' : r.status
            return (
              <tr key={r.slot + r.id} className={used ? '' : 'opacity-60'}>
                <td className="!whitespace-normal font-semibold">{r.name}</td>
                <td className="text-mute">{r.pos}</td>
                <td className={used ? 'text-good' : 'text-mute'}>{used ? (r.status === 'Questionable' ? 'Yes, flagged' : 'Yes') : 'No'}</td>
                <td>{st && <span className={`chip ${st === 'Questionable' ? '!text-brand' : '!text-bad'}`}>{st}</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <Note>Players listed Out, Doubtful, on injured reserve or suspended are left out of the lineup when the data is built. Questionable players are kept in and flagged, because most of them play. {inj.filter(i => !['QB', 'RB', 'WR', 'TE', 'K'].includes(i.pos)).length ? `Also on the report: ${inj.filter(i => !['QB', 'RB', 'WR', 'TE', 'K'].includes(i.pos)).slice(0, 6).map(i => `${i.name} (${i.pos}, ${i.status})`).join(', ')}. Defenders and linemen are not modeled one by one, only through the team's pressure and coverage rates.` : ''}</Note>
    </Section>
  )
}
