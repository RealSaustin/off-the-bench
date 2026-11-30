import { useEffect, useState } from 'react'
import { loadNflReport } from '../store'
import { PageHead, Note, Section, Spinner, StatBox, useWidth } from '../../ui'
import FormBlendSection, { type FormBlendData } from '../../components/FormBlendSection'

interface Bin { lo: number; hi: number; n: number; pred: number; act: number }
interface Blk { games: number; margin: { maeSim: number; maeMarket: number; maeBlend: number; biasSim: number; biasMarket: number; weightMarket: number; weightSim: number; corrSimMarket: number }; total: { maeSim: number; maeMarket: number; maeBlend: number; biasSim: number; biasMarket: number; meanActual: number; meanSim: number; corrSimMarket: number }; moneyline: { n: number; brierSim: number; brierMarket: number; brierBlend: number; loglossSim: number; loglossMarket: number; loglossBlend: number; accuracySim: number; accuracyMarket: number } }
interface Ats { threshold: number; n: number; wins: number; rate: number; lo: number; hi: number }
interface Prop { id: string; pos: string; label: string; n: number; meanSim: number; meanActual: number; maeSim: number; maeNaive: number | null; maeSimOnNaive: number | null; brierSim: number; brierNaive: number | null; brierSimOnNaive: number | null; lines: number }
export interface NflReport {
  builtAt: number; n: number; quick?: boolean; method: string; all: Blk; s2024: Blk; s2025: Blk
  ats: { spread: Ats[]; total: Ats[] }; calibration: Bin[]; marketCalibration: Bin[]
  ablation: { games: number; marginMaeWith: number; marginMaeWithout: number; totalMaeWith: number; totalMaeWithout: number; loglossWith: number; loglossWithout: number; meanAbsMarginShift: number; meanAbsTotalShift: number }
  hfaTune: { used: number; best: number | null; rows: { hfa: number; n: number; bias: number; mae: number }[]; note: string }
  props: Prop[]; propCalibration: Bin[]; propBrier: number
  anytimeTd: { n: number; calibration: Bin[]; brierSim: number; brierBase: number; loglossSim: number; loglossBase: number; byPos: { pos: string; n: number; pred: number; act: number; brierSim: number; brierBase: number }[] }
  firstTd: { n: number; meanProbOnActual: number; meanProbAll: number; lift: number }
  coverage: { season: string; plays: number; man: number; blitz: number; press: number }[]
  notes: string[]
  formBlend?: FormBlendData
  defense?: DefenseReport
}
interface DefenseReport {
  builtAt: number; seasons: string
  slate: { teams: number; missingTeams: number; defenders: number; noHistory: number; starters: number; startersNoHistory: number }
  holdout: { stat: string; label: string; n: number; corr: number; corrBase: number; mae: number; maeBase: number; bias: number }[]
  dist: { group: string; realGames: number; simStarters: number; real: { tkl: number; tkl5: number; sack1: number; int1: number }; sim: { tkl: number; tkl5: number; sack1: number; int1: number } }[]
  notes: string[]
}

const f2 = (v: number) => v.toFixed(2), f3 = (v: number) => v.toFixed(3), P = (v: number, d = 0) => `${(v * 100).toFixed(d)}%`

export default function Report() {
  const [r, setR] = useState<NflReport | null | undefined>(undefined)
  useEffect(() => { loadNflReport<NflReport>().then(setR) }, [])
  if (r === undefined) return <div className="flex items-center gap-3 py-10 text-soft"><Spinner />Loading the report</div>
  if (r === null) return <div className="panel p-6 text-soft">The model report has not been built yet. Run <code>npx tsx scripts/nfl-backtest.ts</code>, then <code>npm run data -- nfl</code>.</div>
  const a = r.all
  const mBeat = a.margin.maeSim < a.margin.maeMarket, tBeat = a.total.maeSim < a.total.maeMarket
  return (
    <div className="space-y-5">
      <PageHead kicker="Model report · NFL" title={<>How good is it, <span className="text-brand">honestly?</span></>}><p>{r.method.replace('and N sims per game', 'and thousands of sims per game')} Built {new Date(r.builtAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} with {r.n.toLocaleString()} sims per game{r.quick ? ' (a quick run)' : ''}. {a.games} regular season games, weeks 5 to 18 of 2024 and 2025.</p></PageHead>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatBox tone="orange" label="Spread error" value={f2(a.margin.maeSim)} sub={`Closing line ${f2(a.margin.maeMarket)} points, mean absolute error`} />
        <StatBox tone="cream" label="Total error" value={f2(a.total.maeSim)} sub={`Closing line ${f2(a.total.maeMarket)} points`} />
        <StatBox label="Win probability log loss" value={f3(a.moneyline.loglossSim)} sub={`Closing moneyline ${f3(a.moneyline.loglossMarket)} · lower is better`} />
        <StatBox label="Picked the winner" value={P(a.moneyline.accuracySim, 1)} sub={`Closing line ${P(a.moneyline.accuracyMarket, 1)}`} />
      </div>

      <Section title="The plain read">
        <div className="space-y-2 px-4 py-4 text-[13.5px] leading-relaxed text-soft" data-testid="plain-read">
          <p>On margin the sim is {mBeat ? 'slightly better than' : 'behind'} the closing line ({f2(a.margin.maeSim)} against {f2(a.margin.maeMarket)} points off). On totals it is {tBeat ? 'better than' : 'behind'} the line ({f2(a.total.maeSim)} against {f2(a.total.maeMarket)}). The closing line is the sharpest benchmark there is, so a sim built only from play by play and charting is not expected to beat it.</p>
          <p>When margin is regressed on both numbers, the market gets weight {f2(a.margin.weightMarket)} and the sim {f2(a.margin.weightSim)}, {a.margin.weightSim < 0.15 ? 'so the sim adds nothing the line does not already say' : 'so most of what is useful in the sim is already in the line'}. The sim and the line agree closely (correlation {f2(a.margin.corrSimMarket)} on margin). What this tool is for is the many markets that are not one line: every player prop at every line, first touchdown scorer and same game parlays with correlation. The next sections check those for calibration; the sim does not claim to beat the closing spread.</p>
          <p>Totals: the sim averages {a.total.meanSim.toFixed(1)} points per game against {a.total.meanActual.toFixed(1)} actual in these two seasons ({(a.total.biasSim).toFixed(1)} bias, the market's own bias was {(a.total.biasMarket).toFixed(1)}). Scoring ran above both numbers in these seasons, so the miss is shared with the market.</p>
        </div>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Against the closing line" aside={<span>Lower is better</span>}>
          <table className="tbl tbl-stack" data-testid="vs-market">
            <thead><tr><th>Measure</th><th>2024</th><th>2025</th><th>Both</th></tr></thead>
            <tbody>
              {([
                ['Games', b => String(b.games)],
                ['Margin error, sim', b => f2(b.margin.maeSim)], ['Margin error, closing line', b => f2(b.margin.maeMarket)], ['Margin error, 50/50 blend', b => f2(b.margin.maeBlend)],
                ['Total error, sim', b => f2(b.total.maeSim)], ['Total error, closing line', b => f2(b.total.maeMarket)], ['Total error, 50/50 blend', b => f2(b.total.maeBlend)],
                ['Win prob Brier, sim', b => f3(b.moneyline.brierSim)], ['Win prob Brier, market', b => f3(b.moneyline.brierMarket)], ['Win prob log loss, sim', b => f3(b.moneyline.loglossSim)], ['Win prob log loss, market', b => f3(b.moneyline.loglossMarket)],
              ] as [string, (b: Blk) => string][]).map(([l, fn]) => <tr key={l}><td className="font-semibold">{l}</td><td className="num">{fn(r.s2024)}</td><td className="num">{fn(r.s2025)}</td><td className="num font-bold">{fn(r.all)}</td></tr>)}
            </tbody>
          </table>
          <Note>Errors are mean absolute points between the prediction and the final score difference or total. Market win probability is the closing moneyline with the vig removed. Ties are left out of the win probability rows.</Note>
        </Section>
        <Section title="Does the sim find winners against the spread?" aside={<span>Break even at -110 is 52.4%</span>}>
          <table className="tbl tbl-stack" data-testid="ats">
            <thead><tr><th>Market</th><th>Gap</th><th>Picks</th><th>Right</th><th>95% range</th></tr></thead>
            <tbody>
              {(['spread', 'total'] as const).flatMap(k => r.ats[k].map(x => <tr key={k + x.threshold}><td className="font-semibold">{k === 'spread' ? 'Spread' : 'Total'}</td><td className="num">{x.threshold === 0 ? 'any' : `${x.threshold}+ pts`}</td><td className="num text-mute">{x.n}</td><td className="num font-bold">{P(x.rate, 1)}</td><td className="num text-mute">{P(x.lo)} to {P(x.hi)}</td></tr>))}
            </tbody>
          </table>
          <Note>Picks are the side of the closing line the sim prefers, counted when the sim and the line differ by at least that many points. Pushes are left out. If the range includes 50% there is no evidence of an edge. This is a test of the sim, not betting advice.</Note>
        </Section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Win probability calibration" aside={<span>Sim, by bucket</span>}><div className="px-3 py-3"><Reliability bins={r.calibration} label="Sim win probability" /></div><Note>Dots on the diagonal mean the stated chance matches how often it happened. Dot size is the number of games. Home team win probability.</Note></Section>
        <Section title="Closing line calibration" aside={<span>Same games, for comparison</span>}><div className="px-3 py-3"><Reliability bins={r.marketCalibration} label="Closing moneyline" /></div><Note>With about {a.games} games, buckets are noisy. Expect dots to wander several points off the diagonal even for a perfect model.</Note></Section>
      </div>

      <Section title="Do coverage and blitz inputs help?" aside={<span>Same games, with the inputs on and off</span>}>
        <table className="tbl" data-testid="ablation">
          <thead><tr><th>Measure</th><th>With inputs</th><th>Without</th></tr></thead>
          <tbody>
            <tr><td className="font-semibold">Margin error</td><td className="num font-bold">{f2(r.ablation.marginMaeWith)}</td><td className="num">{f2(r.ablation.marginMaeWithout)}</td></tr>
            <tr><td className="font-semibold">Total error</td><td className="num font-bold">{f2(r.ablation.totalMaeWith)}</td><td className="num">{f2(r.ablation.totalMaeWithout)}</td></tr>
            <tr><td className="font-semibold">Win probability log loss</td><td className="num font-bold">{f3(r.ablation.loglossWith)}</td><td className="num">{f3(r.ablation.loglossWithout)}</td></tr>
            <tr><td className="font-semibold">Average change in the margin</td><td className="num" colSpan={2}>{f2(r.ablation.meanAbsMarginShift)} points · total {f2(r.ablation.meanAbsTotalShift)} points</td></tr>
          </tbody>
        </table>
        <Note>"With inputs" is the full model. "Without" gives every defense the league's man, blitz and pressure rates and removes every player's split against them, then replays the same games with the same random numbers. The inputs are shrunk heavily, so they move a game only about {f2(r.ablation.meanAbsMarginShift)} points on average. {r.ablation.marginMaeWith < r.ablation.marginMaeWithout ? 'They helped slightly on these games, ' : 'They did not help on these games, '}but over {r.ablation.games} games the difference is small enough that it could be luck. The effects are real in the league data; what is not proven is that the per team numbers add accuracy beyond team strength.</Note>
      </Section>

      <Section title="Player props" aside={<span>{r.props.reduce((s, p) => s + p.n, 0).toLocaleString()} player games · lines at the sim's 25th, 50th and 75th percentile</span>}>
        <table className="tbl tbl-stack" data-testid="props-table">
          <thead><tr><th>Market</th><th>Player games</th><th>Sim mean</th><th>Actual mean</th><th>Error, sim</th><th>Error, recent form</th><th>Brier, sim</th><th>Brier, hit rate</th></tr></thead>
          <tbody>
            {r.props.map(p => {
              const win = p.maeNaive !== null && p.maeSimOnNaive !== null && p.maeSimOnNaive < p.maeNaive
              return (
                <tr key={p.label}><td className="!whitespace-normal font-semibold">{p.label}</td><td className="num text-mute">{p.n}</td><td className="num">{p.meanSim.toFixed(1)}</td><td className="num">{p.meanActual.toFixed(1)}</td><td className={`num font-bold ${win ? 'text-good' : ''}`}>{f2(p.maeSimOnNaive ?? p.maeSim)}</td><td className="num text-mute">{p.maeNaive === null ? '' : f2(p.maeNaive)}</td><td className="num">{f3(p.brierSimOnNaive ?? p.brierSim)}</td><td className="num text-mute">{p.brierNaive === null ? '' : f3(p.brierNaive)}</td></tr>
              )
            })}
          </tbody>
        </table>
        <Note>Error is the mean absolute difference between the sim mean and what the player did. "Recent form" is his average over his last 8 games. Brier compares the sim's chance of going over a line with the player's own over rate in those games (smoothed); lower is better, and 0.250 is a coin flip. Both comparisons use only player games where recent form existed. Players are scored when they were on the field for at least one snap, so scratches and late injuries are not in the numbers.</Note>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="All prop lines, calibration" aside={<span>Brier {f3(r.propBrier)}</span>}><div className="px-3 py-3"><Reliability bins={r.propCalibration} label="Chance of going over" /></div><Note>Every prop line above pooled together. A flat or tilted line would mean the sim leans too high or too low.</Note></Section>
        <Section title="Anytime touchdown" aside={<span>{r.anytimeTd.n.toLocaleString()} player games</span>}>
          <div className="px-3 py-3"><Reliability bins={r.anytimeTd.calibration} label="Anytime TD chance" /></div>
          <table className="tbl tbl-stack">
            <thead><tr><th>Position</th><th>Games</th><th>Sim chance</th><th>Actual</th><th>Brier, sim</th><th>Brier, history</th></tr></thead>
            <tbody>{r.anytimeTd.byPos.map(p => <tr key={p.pos}><td className="font-semibold">{p.pos}</td><td className="num text-mute">{p.n}</td><td className="num">{P(p.pred, 1)}</td><td className="num font-bold">{P(p.act, 1)}</td><td className="num">{f3(p.brierSim)}</td><td className="num text-mute">{f3(p.brierBase)}</td></tr>)}</tbody>
          </table>
          <Note>Rushing and receiving touchdowns. "History" is the player's own touchdown rate in his last games. First touchdown scorer: the player who actually scored first (when he was in the lineup) was given {P(r.firstTd.meanProbOnActual, 1)} on average, against {P(r.firstTd.meanProbAll, 1)} for the average lineup player, a lift of {r.firstTd.lift.toFixed(1)}x over {r.firstTd.n} games.</Note>
        </Section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Home field" aside={<span>Tuned on 2024, 2025 untouched</span>}>
          <table className="tbl tbl-stack">
            <thead><tr><th>Home bump</th><th>Games</th><th>Margin bias</th><th>Error</th></tr></thead>
            <tbody>{r.hfaTune.rows.filter(x => x.n).map(x => <tr key={x.hfa} className={x.hfa === r.hfaTune.used ? 'bg-ink-800' : ''}><td className="num font-bold">{x.hfa}</td><td className="num text-mute">{x.n}</td><td className="num">{x.bias.toFixed(2)}</td><td className="num">{x.mae.toFixed(2)}</td></tr>)}</tbody>
          </table>
          <Note>The home bump is a small multiplier on the home offense's efficiency. Bias is simulated margin minus actual margin; the row in use is highlighted. {r.hfaTune.note}</Note>
        </Section>
        <Section title="How stable is coverage charting?" aside={<span>League wide, by season</span>}>
          <table className="tbl tbl-stack">
            <thead><tr><th>Season</th><th>Charted dropbacks</th><th>Man share</th><th>Blitz</th><th>Pressure</th></tr></thead>
            <tbody>{r.coverage.map(c => <tr key={c.season}><td className="font-bold">{c.season}</td><td className="num text-mute">{c.plays ? c.plays.toLocaleString() : 'not published yet'}</td><td className="num">{c.plays ? P(c.man) : ''}</td><td className="num">{c.plays ? P(c.blitz) : ''}</td><td className="num">{c.plays ? P(c.press) : ''}</td></tr>)}</tbody>
          </table>
          <Note>The man share swings from {P(r.coverage[0].man)} to {P(r.coverage[1].man)} to {P(r.coverage[2].man)}. Some of that is the charting method. Blitz and pressure rates are steady. Team tendencies are therefore measured against each season's own average and shrunk toward the league.</Note>
        </Section>
      </div>

      {r.formBlend && <FormBlendSection d={r.formBlend} />}
      {r.defense && <DefenseSection d={r.defense} />}

      <Section title="Limits of this test">
        <ul className="list-disc space-y-1.5 py-3 pl-9 pr-4 text-[13px] leading-relaxed text-soft">
          {r.notes.map(n => <li key={n}>{n}</li>)}
          <li>Two seasons of games is a small sample for any betting claim. A 1 point difference in average error is well inside the noise.</li>
        </ul>
      </Section>
    </div>
  )
}

function DefenseSection({ d }: { d: DefenseReport }) {
  const cov = d.slate
  const GL: Record<string, string> = { DL: 'Line', LB: 'Linebackers', CB: 'Corners', S: 'Safeties' }
  return (
    <Section title="Defender props" aside={<span>Sacks, tackles, interceptions, passes defended and tackles for loss</span>} >
      <div className="space-y-4 px-4 py-3 text-[13px] leading-relaxed text-soft">
        <p>The sim plays the team, not each defender. Every sack, completion, run, interception and incompletion it already makes is handed to a defender, weighted by his expected share of the snaps and his own per snap rate from nflverse play by play ({d.seasons}), shrunk toward his position's average when he has few snaps. Team totals, scores and every number above are untouched by this step.</p>
        <div>
          <div className="label mb-1">Coverage on this week's slate</div>
          <p data-testid="def-coverage">{cov.teams} of {cov.teams + cov.missingTeams} teams have a defender list ({cov.defenders} healthy players from rosters and depth charts). {cov.defenders - cov.noHistory} have charted history and {cov.noHistory} are depth players with no charted snaps, who get their position's average rate and are marked generic. {cov.starters - cov.startersNoHistory} of {cov.starters} likely starters have history. A team with no usable roster is left out and its defense stays uncredited.</p>
        </div>
        <div>
          <div className="label mb-1">Holdout: rates from 2023 and 2024 only, 2025 season totals</div>
          <div className="overflow-x-auto"><table className="tbl tbl-stack" data-testid="def-holdout">
            <thead><tr><th>Stat</th><th>Players</th><th>Correlation</th><th>Position avg</th><th>Avg miss</th><th>Position avg</th><th>Bias</th></tr></thead>
            <tbody>{d.holdout.map(h => <tr key={h.stat}><td className="font-bold">{h.label}</td><td className="num text-mute">{h.n}</td><td className="num font-bold">{f2(h.corr)}</td><td className="num text-mute">{f2(h.corrBase)}</td><td className="num font-bold">{f2(h.mae)}</td><td className="num text-mute">{f2(h.maeBase)}</td><td className="num">{h.bias.toFixed(2)}x</td></tr>)}</tbody>
          </table></div>
          <Note>Each row predicts a player's 2025 total from his 2023 and 2024 rates and his actual 2025 snaps, against knowing only his position average. Tackles and sacks beat the baseline clearly. Interceptions, passes defended and tackles for loss barely do: they are rare and mostly luck, so expect those prop probabilities to sit close to the position average and treat them with care. Bias is predicted over actual.</Note>
        </div>
        <div>
          <div className="label mb-1">Game by game, starters (60%+ snap share): sim against 2025</div>
          <div className="overflow-x-auto"><table className="tbl tbl-stack" data-testid="def-dist">
            <thead><tr><th>Group</th><th>Tkl+Ast</th><th>2025</th><th>5+ tkl</th><th>2025</th><th>Sack</th><th>2025</th><th>INT</th><th>2025</th></tr></thead>
            <tbody>{d.dist.map(x => <tr key={x.group}><td className="font-bold">{GL[x.group] ?? x.group}</td><td className="num">{x.sim.tkl.toFixed(1)}</td><td className="num text-mute">{x.real.tkl.toFixed(1)}</td><td className="num">{P(x.sim.tkl5)}</td><td className="num text-mute">{P(x.real.tkl5)}</td><td className="num">{P(x.sim.sack1, 1)}</td><td className="num text-mute">{P(x.real.sack1, 1)}</td><td className="num">{P(x.sim.int1, 1)}</td><td className="num text-mute">{P(x.real.int1, 1)}</td></tr>)}</tbody>
          </table></div>
          <Note>Sim columns are the average chance for this week's likely starters; the grey 2025 columns are how often starters at that position did it in a game ({d.dist.map(x => `${GL[x.group] ?? x.group} ${x.realGames.toLocaleString()}`).join(', ')} player games). A half sack counts as a sack in the 2025 column.</Note>
        </div>
        <ul className="list-disc space-y-1 pl-5">{d.notes.map(n => <li key={n}>{n}</li>)}</ul>
      </div>
    </Section>
  )
}

function Reliability({ bins, label }: { bins: Bin[]; label: string }) {
  const [box, w] = useWidth<HTMLDivElement>()
  const W = Math.max(280, Math.min(w || 480, 520)), H = Math.min(W, 300), pad = 34
  const x = (v: number) => pad + v * (W - pad - 10), y = (v: number) => H - pad - v * (H - pad - 10)
  const maxN = Math.max(...bins.map(b => b.n), 1)
  return (
    <div ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto block w-full max-w-[520px]" role="img" aria-label={`${label} calibration`} data-testid="reliability">
        {[0, 0.25, 0.5, 0.75, 1].map(t => <g key={t}><line x1={x(t)} x2={x(t)} y1={y(0)} y2={y(1)} stroke="#2a2824" /><line x1={x(0)} x2={x(1)} y1={y(t)} y2={y(t)} stroke="#2a2824" /><text x={x(t)} y={H - 16} textAnchor="middle" fontSize={10} fill="#98948b">{Math.round(t * 100)}%</text><text x={pad - 5} y={y(t) + 3} textAnchor="end" fontSize={10} fill="#98948b">{Math.round(t * 100)}%</text></g>)}
        <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} stroke="#f4f4ee" strokeDasharray="5 4" strokeWidth={1.5} />
        <polyline points={bins.map(b => `${x(b.pred)},${y(b.act)}`).join(' ')} fill="none" stroke="#0090e8" strokeWidth={2} />
        {bins.map((b, i) => <circle key={i} cx={x(b.pred)} cy={y(b.act)} r={4 + 7 * Math.sqrt(b.n / maxN)} fill="#0090e8" stroke="none"><title>{`Predicted ${(b.pred * 100).toFixed(1)}%, actual ${(b.act * 100).toFixed(1)}% over ${b.n}`}</title></circle>)}
        <text x={W / 2} y={H - 3} textAnchor="middle" fontSize={10.5} fill="#98948b">{label}</text>
        <text x={9} y={H / 2} fontSize={10.5} fill="#98948b" transform={`rotate(-90 9 ${H / 2})`} textAnchor="middle">How often it happened</text>
      </svg>
    </div>
  )
}
