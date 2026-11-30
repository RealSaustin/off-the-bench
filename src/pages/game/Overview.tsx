import { isCbb } from '../../league'
import type { GameCtx } from '../gameCtx'
import { fmtSpread } from '../../lib/format'
import { devig } from '../../lib/odds'
import { decidedChance } from '../../lib/ev'
import { pmfOutcome } from '../../live/merge'
import { fair, pctText, sgn } from '../../markets'
import { pAtLeast, pOver, pEq, pmfMean, pmfQuantile, pmfSd } from '../../sim/pmf'
import { Bar, EdgeBadge, Note, Section, StatBox, TeamDot } from '../../ui'
import PmfHist from '../../components/PmfHist'
import DkTable from '../../components/DkTable'
import { AvailabilityControl, InjuryChip, OverrideBadge } from '../../components/Availability'
import type { TeamProfile } from '../../types'
import { ShareButton } from '../../components/ShareButton'

export default function Overview({ ctx }: { ctx: GameCtx }) {
  const { game, home, away, summary: s, s: store } = ctx
  if (!game || !home || !away || !s) return null
  const hw = s.homeWin
  const espn = game.lineSource === 'espn' ? devig(game.mlHome, game.mlAway)[0] : null
  const medHome = pmfQuantile(s.home.G, 0.5), medAway = pmfQuantile(s.away.G, 0.5)
  // Pushes on a whole number line return the stake, so the chances here are among decided bets (pmfOutcome, src/lib/ev.ts)
  const coverP = decidedChance(pmfOutcome(s.margin.G, -game.spreadHome))
  const overP = decidedChance(pmfOutcome(s.total.G, game.total))
  const edgeML = espn === null ? null : hw - espn
  return (
    <div className="space-y-5">
      <div className="-mb-2 flex justify-end"><ShareButton name={`otb-sim-${away.abbr}-${home.abbr}`.toLowerCase()} label="Share sim" card={() => {
        const side = (t: TeamProfile, med: number, p: number) => ({ abbr: t.abbr, name: `${pctText(p, 0)} to win`, color: t.color, logo: `https://a.espncdn.com/i/teamlogos/${isCbb() ? 'ncaa' : 'nba'}/500/${isCbb() ? t.id : t.abbr.toLowerCase()}.png`, score: med, win: p >= 0.5 })
        return { kind: 'sim', kicker: `${isCbb() ? 'CBB' : 'NBA'} · Sim projection`, teams: [side(away, medAway, 1 - hw), side(home, medHome, hw)], lines: [`Median score ${away.abbr} ${medAway}, ${home.abbr} ${medHome}`, `Spread ${fmtSpread(game.spreadHome)} ${home.abbr} · cover ${pctText(coverP, 0)} · total ${game.total} over ${pctText(overP, 0)}`], foot: "Simulated with the OTB engine" }
      }} /></div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatBox tone="orange" label={`${home.abbr} win`} value={pctText(hw, 1)} sub={`Fair ${fair(hw)}`} />
        <StatBox tone="cream" label={`${away.abbr} win`} value={pctText(1 - hw, 1)} sub={`Fair ${fair(1 - hw)}`} />
        <StatBox label="Median score" value={`${medAway} to ${medHome}`} sub={`${away.abbr} to ${home.abbr}`} />
        <StatBox label="Overtime" value={pctText(1 - pEq(s.ot, 0), 1)} sub={`Lead changes ${pmfMean(s.leadChanges).toFixed(1)} avg`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Win probability" aside={espn !== null ? <span>vs market</span> : undefined}>
          <div className="space-y-3 px-4 py-4">
            {[[home, hw, espn], [away, 1 - hw, espn === null ? null : 1 - espn]].map(([t, p, e]) => (
              <div key={(t as TeamProfile).abbr} className="flex items-center gap-3">
                <TeamDot abbr={(t as TeamProfile).abbr} color={(t as TeamProfile).color} />
                <div className="flex-1"><div className="mb-1 flex justify-between text-[13px] font-bold"><span>{(t as TeamProfile).city}</span><span className="num">{pctText(p as number)} <span className="text-mute">fair {fair(p as number)}</span></span></div><Bar p={p as number} color={(t as TeamProfile).color} /></div>
                {e !== null && <div className="w-[88px] text-right text-[11.5px] text-mute num">Mkt {pctText(e as number)}</div>}
              </div>
            ))}
            {edgeML !== null && <div className="flex items-center gap-2 text-[12px] text-mute">Sim minus market for {home.abbr}: <EdgeBadge edge={edgeML} /> <span>(vig removed: market disagreement, not a return{game.dk ? '. Model EV at the actual price is in the DraftKings table' : ''})</span></div>}
          </div>
          <Note>Tip off: {home.abbr} wins the opening tip {pctText(s.tipHome, 0)} of the time. {game.restHome === 0 ? `${home.abbr} is on a back to back. ` : ''}{game.restAway === 0 ? `${away.abbr} is on a back to back.` : ''}</Note>
        </Section>

        {game.dk ? <DkTable s={s} dk={game.dk} home={home.abbr} away={away.abbr} /> : <Section title={`Against the ${game.lineSource === 'espn' ? 'market' : 'sim'} line`}>
          <table className="tbl">
            <thead><tr><th>Market</th><th>Line</th><th>Sim</th><th>Prob</th><th>Fair</th></tr></thead>
            <tbody>
              <tr><td>{home.abbr} spread</td><td className="num">{fmtSpread(game.spreadHome)}</td><td className="num">{sgn(-pmfMean(s.margin.G))}</td><td className="num font-bold">{pctText(coverP)}</td><td className="num">{fair(coverP)}</td></tr>
              <tr><td>{away.abbr} spread</td><td className="num">{fmtSpread(-game.spreadHome)}</td><td className="num">{sgn(pmfMean(s.margin.G))}</td><td className="num font-bold">{pctText(1 - coverP)}</td><td className="num">{fair(1 - coverP)}</td></tr>
              <tr><td>Over</td><td className="num">{game.total}</td><td className="num">{pmfMean(s.total.G).toFixed(1)}</td><td className="num font-bold">{pctText(overP)}</td><td className="num">{fair(overP)}</td></tr>
              <tr><td>Under</td><td className="num">{game.total}</td><td className="num">sd {pmfSd(s.total.G).toFixed(1)}</td><td className="num font-bold">{pctText(1 - overP)}</td><td className="num">{fair(1 - overP)}</td></tr>
            </tbody>
          </table>
          <Note>No prices are posted for this game, so no return is shown. Fair is the no vig price for the sim chance. On a whole number line a push returns the stake and is left out of the chance.</Note>
        </Section>}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Total points" aside={<span>mean {pmfMean(s.total.G).toFixed(1)} · 80% range {pmfQuantile(s.total.G, 0.1)} to {pmfQuantile(s.total.G, 0.9)}</span>}>
          <div className="px-3 py-3"><PmfHist pmf={s.total.G} line={game.total} side="Over" /></div>
        </Section>
        <Section title={`Margin (${home.abbr} minus ${away.abbr})`} aside={<span>mean {sgn(pmfMean(s.margin.G))} · 80% range {pmfQuantile(s.margin.G, 0.1)} to {pmfQuantile(s.margin.G, 0.9)}</span>}>
          <div className="px-3 py-3"><PmfHist pmf={s.margin.G} line={-game.spreadHome} side="Over" color={home.color} /></div>
        </Section>
      </div>

      <Section title={isCbb() ? 'By half' : 'By quarter'} aside={<span>Median points and who wins each period</span>}>
        <table className="tbl tbl-stack">
          <thead><tr><th>Period</th><th>{away.abbr} pts</th><th>{home.abbr} pts</th><th>Total</th><th>{home.abbr} wins</th><th>{away.abbr} wins</th><th>Tie</th></tr></thead>
          <tbody>
            {((isCbb() ? ['H1', 'H2'] : ['Q1', 'Q2', 'Q3', 'Q4', 'H1', 'H2']) as ('Q1' | 'Q2' | 'Q3' | 'Q4' | 'H1' | 'H2')[]).map(per => {
              const m = s.margin[per], hwP = pAtLeast(m, 1), tie = pEq(m, 0)
              return <tr key={per}><td className="font-bold">{per}</td><td className="num">{pmfMean(s.away[per]).toFixed(1)}</td><td className="num">{pmfMean(s.home[per]).toFixed(1)}</td><td className="num">{pmfMean(s.total[per]).toFixed(1)}</td><td className="num">{pctText(hwP)}</td><td className="num">{pctText(1 - hwP - tie)}</td><td className="num text-mute">{pctText(tie)}</td></tr>
            })}
          </tbody>
        </table>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        {[away, home].map(t => <Roster key={t.id} team={t} ctx={ctx} />)}
      </div>
      <p className="px-1 text-[12px] text-mute">Rotation minutes come from season and recent game logs. Marking a player out or capping minutes re runs this game with the minutes redistributed. Overrides stay in this browser only. {store.overrides && Object.keys(store.overrides).length ? '' : ''}</p>
    </div>
  )
}

function Roster({ team, ctx }: { team: TeamProfile; ctx: GameCtx }) {
  const { s } = ctx
  const base = s.baseTeamById(team.id) ?? team
  const cur = team
  const rows = [
    ...base.players.map(p => ({ id: p.id, name: p.name, pos: p.pos, min: p.minutes, out: false })),
    ...(base.unavailable ?? []).filter(u => !base.players.some(p => p.id === u.id)).map(u => ({ id: u.id, name: u.name, pos: '', min: 0, out: true })),
  ]
  return (
    <Section title={`${team.city} ${team.name}`} aside={<span>Rotation and availability</span>}>
      <table className="tbl">
        <thead><tr><th>Player</th><th>Min</th><th>Now</th><th>Availability</th></tr></thead>
        <tbody>
          {rows.map(r => {
            const st = s.playerStatus(r.id, team.abbr)
            const now = cur.players.find(p => p.id === r.id)?.minutes
            return (
              <tr key={r.id} className={r.out ? 'opacity-70' : ''}>
                <td className="!whitespace-normal font-semibold">{r.name} <span className="text-[11px] text-mute">{r.pos}</span> {st.injury && <InjuryChip report={st.injury} />} {st.changed && !st.outByOverride && <OverrideBadge title={`Minutes changed because of an override`} />}</td>
                <td className="num text-mute">{r.min ? r.min.toFixed(1) : ''}</td>
                <td className={`num ${st.changed ? 'font-bold text-brand' : ''}`}>{now !== undefined ? now.toFixed(1) : 'out'}</td>
                <td className="!text-left"><AvailabilityControl playerId={r.id} teamAbbr={team.abbr} compact /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Section>
  )
}
