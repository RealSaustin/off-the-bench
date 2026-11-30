import { useEffect, useState, type ReactNode } from 'react'
import { loadReport } from '../data/load'
import type { Report, Bucket } from '../../scripts/backtest/aggregate'
import { PageHead, Empty, Note, Section, Spinner, StatBox } from '../ui'
import Round2, { type Round2Data } from './Round2'
import FormBlendSection, { type FormBlendData } from '../components/FormBlendSection'
import { reportStudies } from './reportStudies'

interface Row { n: number; brier: number; market: number; totalBias: number; marginMae: number; firstFt: number; minCover80: number | null; ptsCover80: number | null }
interface Bundle { tag: string; meta: { n: number; sets: string[] }; attempted: number; skipped: number; all: Report; tune: Report; hold: Report }
interface Data {
  round2?: Round2Data
  formBlend?: FormBlendData
  generatedAt: string; split: string; tuning: Record<string, number>; after: Bundle; before: Bundle; method: string[]; limits: string[]
  sweep: { tag: string; sets: string[]; sims: number; tune: Row; hold: Row }[]
}

const f = (x: number | null | undefined, d = 3) => (x === null || x === undefined || !Number.isFinite(x) ? 'n/a' : x.toFixed(d))
const pc = (x: number, d = 0) => (Number.isFinite(x) ? `${(x * 100).toFixed(d)}%` : 'n/a')

export default function ModelReport() {
  const [d, setD] = useState<Data | null | undefined>(undefined)
  useEffect(() => { loadReport<Data>().then(setD).catch(() => setD(null)) }, [])
  if (d === undefined) return <div className="flex items-center gap-3 text-soft"><Spinner />Loading the report</div>
  if (!d) return <div><PageHead title="Model report" /><div className="mt-4"><Section title="Backtest"><Empty>No backtest report has been built yet. Run npm run backtest then npm run report.</Empty></Section></div></div>
  if ((d as unknown as { league?: string }).league === 'CBB') return <CbbReport r={d as unknown as CbbData} />
  const A = d.after.all, B = d.before.all
  return (
    <div className="space-y-6">
      <PageHead kicker="Backtest" title="Model report"><p>The simulator replayed on past NBA games using only what was known before each tip. Every number below comes straight from the backtest files, with its sample size, so you can see where the model is strong and how it compares with the closing line.</p></PageHead>

      <Section title="Which test is which" aside={<span>Each count on this page belongs to one of these</span>}>
        <div className="overflow-x-auto">
          <table className="tbl tbl-stack" data-testid="report-studies">
            <thead><tr><th>Study</th><th>Games</th><th>Seasons or dates</th><th>Tuning vs testing</th><th style={{ textAlign: 'left' }}>What it covers</th></tr></thead>
            <tbody>
              {reportStudies(d).map(st => (
                <tr key={st.id}><td className="font-semibold">{st.name} <span className="text-[11px] text-mute">({st.tag}{st.sims ? `, ${st.sims.toLocaleString()} sims a game` : ''})</span></td><td className="num font-extrabold">{st.games.toLocaleString()}</td><td className="text-[12px]">{st.range}</td><td><span className={`chip !text-[11px] ${st.sample === 'out of sample' ? '!text-good' : st.sample === 'in sample' ? '!text-warn' : ''}`}>{st.sample}</span></td><td className="!whitespace-normal text-[12px] text-soft">{st.scope} <span className="text-mute">Shown in: {st.where}.</span></td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>The studies use different game sets on purpose, so their counts differ. Every number is rebuilt from the saved backtest result files by scripts/backtest/report.ts, and rerunning it on those files gives the same report (checked Nov 5, 2026). That check did not re-run the simulations themselves.</Note>
      </Section>

      <div className="label -mb-3">Round 1 engine tuning backtest ({d.after.tag}), in sample</div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatBox tone="orange" label="Games tested, round 1" value={A.games.toLocaleString()} sub={`${A.dateFrom} to ${A.dateTo}`} />
        <StatBox label="Games with market lines" value={A.withOdds.toLocaleString()} sub="Market comparisons use these" />
        <StatBox label="Sims per game" value={d.after.meta.n.toLocaleString()} sub="The app runs 10,000" />
        <StatBox tone="cream" label="Games skipped" value={d.after.skipped.toLocaleString()} sub={`of ${d.after.attempted.toLocaleString()} tried (not enough history)`} />
      </div>

      {d.round2 && <Round2 r={d.round2} />}
      {d.formBlend && <FormBlendSection d={d.formBlend} />}

      <Section title="Who wins" aside={<span>Round 1, {A.games.toLocaleString()} games, in sample · Brier score, lower is better</span>}>
        <div className="grid gap-5 p-4 lg:grid-cols-[1fr_1fr]">
          <table className="tbl tbl-stack">
            <thead><tr><th>Measure</th><th>Sim</th><th>Market</th><th>Coin flip</th></tr></thead>
            <tbody>
              <tr><td className="font-semibold">Win probability Brier</td><td className="num font-extrabold">{f(A.win.brierSub, 4)}</td><td className="num">{f(A.win.brierMarket, 4)}</td><td className="num text-mute">0.2500</td></tr>
              <tr><td className="font-semibold">Win probability log loss</td><td className="num font-extrabold">{f(A.win.loss, 4)}</td><td className="num">{f(A.win.lossMarket, 4)}</td><td className="num text-mute">0.6931</td></tr>
              <tr><td className="font-semibold">Picks the winner</td><td className="num font-extrabold">{pc(A.win.acc, 1)}</td><td className="num">{pc(A.win.accMarket, 1)}</td><td className="num text-mute">50%</td></tr>
              <tr><td className="font-semibold">Margin error (points)</td><td className="num font-extrabold">{f(A.margin.maeSim, 2)}</td><td className="num">{f(A.margin.maeMarket, 2)}</td><td /></tr>
              <tr><td className="font-semibold">Total error (points)</td><td className="num font-extrabold">{f(A.total.maeSim, 2)}</td><td className="num">{f(A.total.maeMarket, 2)}</td><td /></tr>
              <tr><td className="font-semibold">Total bias (sim minus actual)</td><td className="num font-extrabold">{f(A.total.biasSim, 2)}</td><td className="num">{f(A.total.biasMarket, 2)}</td><td /></tr>
            </tbody>
          </table>
          <div>
            <div className="label mb-1">Win probability: sim says versus what happened ({A.win.n.toLocaleString()} games)</div>
            <Reliability buckets={A.win.rel} />
          </div>
        </div>
        <Note>On the {A.withOdds.toLocaleString()} games with closing lines the market is the sharper forecaster of winners and totals. The sim's strength is a consistent price across props and exotic markets that books do not post at every line.</Note>
      </Section>

      <Section title="Against the closing lines" aside={<span>Round 1, in sample · picking a side when the sim disagrees with the market</span>}>
        <div className="overflow-x-auto">
          <table className="tbl tbl-stack">
            <thead><tr><th>Pick</th><th>All round 1 games</th><th>Before {d.split} (tuned on)</th><th>From {d.split} (also looked at while tuning)</th><th>Break even</th></tr></thead>
            <tbody>
              <AtsRow label="Spread: the sim's side covers" k="sideHit" n="sideN" d={d} />
              <AtsRow label="Spread: only when the sim is 5 points of probability or more away from 50%" k="highConfHit" n="highConfN" d={d} />
              <AtsRow label="Total: the sim's side (over or under) wins" k="overHit" n="overN" d={d} />
            </tbody>
          </table>
        </div>
        <Note>Every one of these sits below the 52.4% needed to break even at standard prices, so no edge on sides or totals has been shown. The app therefore presents props and exotic markets as fair odds and model estimates, not as picks or proven edges.</Note>
      </Section>

      <Section title="What the tuning changed" aside={<span>Before and after, same games, {d.after.meta.n.toLocaleString()} sims each</span>}>
        <div className="overflow-x-auto">
          <table className="tbl tbl-stack">
            <thead><tr><th>Measure</th><th>Before</th><th>After</th><th>Before, up to {d.split}</th><th>After, up to {d.split}</th><th>Before, from {d.split}</th><th>After, from {d.split}</th></tr></thead>
            <tbody>
              {rowsFor(d).map(r => (
                <tr key={r.label}><td className="font-semibold">{r.label}</td>{r.cells.map((c, i) => <td key={i} className={`num ${i % 2 === 1 ? 'font-extrabold' : 'text-soft'}`}>{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>Settings changed: net rating weight 0 to {d.tuning.netW}, second half shooting 0 to {d.tuning.h2Fg}, early foul scale 1 to {d.tuning.earlyFoul}, game to game minutes spread 0 to {d.tuning.minSd}. Games before and after {d.split}: {d.after.tune.games} and {d.after.hold.games}. The numbers move a little on win probability and a lot on the things that were wrong by construction (total bias, free throw openers, minutes spread). I looked at both halves while choosing, so the later half is not a clean out of sample test.</Note>
      </Section>

      <Section title="Player props" aside={<span>Round 1, in sample · where the sim lands against box scores</span>}>
        <div className="overflow-x-auto">
          <table className="tbl tbl-stack">
            <thead><tr><th>Stat</th><th>Player games</th><th>Avg miss, sim</th><th>Avg miss, one guess for everyone</th><th>Bias</th><th>Actual inside the sim 80% range</th><th>Went over the sim's 20th, 50th, 80th percentile line (actual / ideal)</th></tr></thead>
            <tbody>
              {Object.entries(A.players).map(([k, p]) => (
                <tr key={k}><td className="font-bold">{k}</td><td className="num">{p.n.toLocaleString()}</td><td className="num font-extrabold">{f(p.mae, 2)}</td><td className="num text-soft">{f(p.maeNaive, 2)}</td><td className="num">{f(p.bias, 2)}</td><td className="num">{pc(p.cover80)} <span className="text-mute">(ideal 80%)</span></td><td className="num text-[12px]">{p.lines.length && Number.isFinite(p.lines[0].actual) ? p.lines.map(l => `${pc(l.actual)} / ${pc(1 - l.q)}`).join(' · ') : 'not tracked'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>The last column is how often a player went over a line the sim set at its 20th, 50th and 80th percentile. A perfect sim gives 80%, 50% and 20%. Closing player prop lines for past games are not available for free, so player markets have no benchmark yet. A daily line log now collects them for future testing.</Note>
      </Section>

      <Section title="First events" aside={<span>Round 1 · {A.first.n.toLocaleString()} games with play by play</span>}>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Check</th><th>Sim</th><th>Actual</th></tr></thead>
            <tbody>
              <tr><td className="font-semibold">First score is a two</td><td className="num">{pc(A.first.methodSim[0], 1)}</td><td className="num">{pc(A.first.methodActual[0], 1)}</td></tr>
              <tr><td className="font-semibold">First score is a three</td><td className="num">{pc(A.first.methodSim[1], 1)}</td><td className="num">{pc(A.first.methodActual[1], 1)}</td></tr>
              <tr><td className="font-semibold">First score is a free throw</td><td className="num">{pc(A.first.methodSim[2], 1)}</td><td className="num">{pc(A.first.methodActual[2], 1)} <span className="text-mute">(before tuning the sim said {pc(B.first.methodSim[2], 1)})</span></td></tr>
              <tr><td className="font-semibold">Team that wins the tip scores first</td><td className="num">{pc(A.first.tipTeamFirstSim, 1)}</td><td className="num">{pc(A.first.tipTeamFirstActual, 1)} <span className="text-mute">({A.first.tipN} games)</span></td></tr>
              <tr><td className="font-semibold">First scorer: sim top pick was right</td><td className="num">{pc(A.first.top1, 1)}</td><td className="num text-mute">random pick of 20: 5%</td></tr>
              <tr><td className="font-semibold">First scorer in the sim top 5</td><td className="num">{pc(A.first.top5, 1)}</td><td className="num text-mute">random: 25%</td></tr>
              <tr><td className="font-semibold">First scorer log loss, games where the player was in the sim</td><td className="num">{f(A.first.scorerLoss, 2)}</td><td className="num text-mute">random pick of 20: {f(A.first.scorerLossUniform, 2)}</td></tr>
              <tr><td className="font-semibold">First scorer was not in the sim at all</td><td className="num">{pc(A.first.scorerNotInSim, 1)}</td><td /></tr>
            </tbody>
          </table>
        </div>
        <Note>Before this tuning the sim showed the tip winner scoring first {pc(B.first.tipTeamFirstSim, 1)} of the time compared with {pc(A.first.tipTeamFirstActual, 1)} in real games. The earlier report of 50% came from a measurement mistake in the backtest, not from the model. First scorer is the hardest market to model, so treat first basket prices as a guide and not a precise number.</Note>
      </Section>

      <Section title="Every tuning run" aside={<span>Win probability Brier on games with market lines</span>}>
        <div className="overflow-x-auto">
          <table className="tbl tbl-stack">
            <thead><tr><th>Run</th><th style={{ textAlign: 'left' }}>Settings changed</th><th>Brier up to {d.split}</th><th>Brier from {d.split}</th><th>Total bias</th><th>First FT</th><th>MIN 80%</th></tr></thead>
            <tbody>
              {d.sweep.map(s => (
                <tr key={s.tag}><td className="font-bold">{s.tag}</td><td className="!text-left text-[11.5px] text-soft">{s.sets.join(', ') || 'defaults'}</td><td className="num">{f(s.tune.brier, 4)}</td><td className="num">{f(s.hold.brier, 4)}</td><td className="num">{f(s.tune.totalBias, 1)} / {f(s.hold.totalBias, 1)}</td><td className="num">{pc(s.tune.firstFt, 1)}</td><td className="num">{pc(s.tune.minCover80 ?? NaN)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>{d.sweep.length} runs at 500 sims a game. Differences of a few thousandths in Brier are inside the noise at these sample sizes.</Note>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="How the backtest works"><ul className="space-y-2 px-4 py-4 text-[13px] text-soft">{d.method.map((m, i) => <li key={i}>{m}</li>)}</ul></Section>
        <Section title="Scope and limits"><ul className="space-y-2 px-4 py-4 text-[13px] text-soft">{d.limits.map((m, i) => <li key={i}>{m}</li>)}</ul></Section>
      </div>
      <p className="text-[11.5px] text-mute">Report built {new Date(d.generatedAt).toLocaleString()}.</p>
    </div>
  )
}

function AtsRow({ label, k, n, d }: { label: string; k: 'sideHit' | 'highConfHit' | 'overHit'; n: 'sideN' | 'highConfN' | 'overN'; d: Data }) {
  const c = (r: Report) => <>{pc(r.ats[k], 1)} <span className="text-mute">(n {r.ats[n].toLocaleString()})</span></>
  return <tr><td className="font-semibold">{label}</td><td className="num font-extrabold">{c(d.after.all)}</td><td className="num">{c(d.after.tune)}</td><td className="num">{c(d.after.hold)}</td><td className="num text-mute">52.4%</td></tr>
}

function rowsFor(d: Data): { label: string; cells: ReactNode[] }[] {
  const mk = (label: string, g: (r: Report) => string) => ({ label, cells: [d.before.all, d.after.all, d.before.tune, d.after.tune, d.before.hold, d.after.hold].map(r => g(r)) })
  return [
    mk('Win probability Brier', r => f(r.win.brierSub, 4)),
    mk('Margin error (points)', r => f(r.margin.maeSim, 2)),
    mk('Margin slope (1.00 is ideal)', r => f(r.margin.slope, 2)),
    mk('Total bias (points)', r => f(r.total.biasSim, 2)),
    mk('Total error (points)', r => f(r.total.maeSim, 2)),
    mk('First score is a free throw', r => pc(r.first.methodSim[2], 1)),
    mk('Minutes actual inside sim 80% range', r => pc(r.players.MIN?.cover80 ?? NaN)),
    mk('Points actual inside sim 80% range', r => pc(r.players.PTS?.cover80 ?? NaN)),
    mk('Points + rebounds + assists inside 80% range', r => pc(r.players.PRA?.cover80 ?? NaN)),
  ]
}

function Reliability({ buckets }: { buckets: Bucket[] }) {
  const W = 300, H = 230, pad = 28
  const x = (v: number) => pad + v * (W - pad - 8), y = (v: number) => H - pad - v * (H - pad - 8)
  const pts = buckets.filter(b => b.n > 0)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Win probability reliability chart">
      <rect x={pad} y={8} width={W - pad - 8} height={H - pad - 8} fill="#141414" stroke="#000" strokeWidth={2} />
      {[0.25, 0.5, 0.75].map(v => <g key={v}><line x1={x(v)} x2={x(v)} y1={8} y2={H - pad} stroke="#2b2b2b" /><line y1={y(v)} y2={y(v)} x1={pad} x2={W - 8} stroke="#2b2b2b" /><text x={x(v)} y={H - 12} fontSize="9" fill="#98948b" textAnchor="middle">{v * 100}</text><text x={pad - 5} y={y(v) + 3} fontSize="9" fill="#98948b" textAnchor="end">{v * 100}</text></g>)}
      <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} stroke="#98948b" strokeDasharray="4 4" />
      <polyline fill="none" stroke="#0090e8" strokeWidth={3} points={pts.map(b => `${x(b.pred).toFixed(1)},${y(b.actual).toFixed(1)}`).join(' ')} />
      {pts.map((b, i) => <circle key={i} cx={x(b.pred)} cy={y(b.actual)} r={Math.min(8, 3 + Math.sqrt(b.n) / 4)} fill="#f4f4ee" stroke="#000" strokeWidth={2}><title>{`Sim said ${pc(b.pred)}, home won ${pc(b.actual)} (${b.n} games)`}</title></circle>)}
      <text x={W / 2} y={H - 1} fontSize="9" fill="#98948b" textAnchor="middle">Sim home win chance (%)</text>
      <text transform={`translate(8 ${H / 2}) rotate(-90)`} fontSize="9" fill="#98948b" textAnchor="middle">Home won (%)</text>
    </svg>
  )
}

interface CbbStat { n: number; sim: number; real: number; mae: number }
interface CbbData {
  league: 'CBB'; games: number; from: string; to: string
  teamPoints: { realMean: number; simMean: number; realSd: number; simSd: number }
  margin: { realSd: number; simSd: number; maeSim: number; maeMkt: number; residSdSim: number; residSdMkt: number }
  total: { realMean: number; simMean: number; mktMean: number; maeSim: number; maeMkt: number }
  moneyline: { games: number; brierSim: number; brierMkt: number }
  sides: { atsGames: number; atsHit: number; ouGames: number; ouHit: number }
  starters: Record<'PTS' | 'REB' | 'AST' | 'MIN', CbbStat>
}
/** College report: a smaller backtest (one stretch of the 2025-26 season), shown plainly next to the ESPN closing lines */
function CbbReport({ r }: { r: CbbData }) {
  const n2 = (x: number) => x.toFixed(2)
  return (
    <div className="space-y-6">
      <PageHead kicker="Backtest" title="Model report"><p>Men's college basketball: the simulator replayed on {r.games} Division I games from {r.from} to {r.to} (2025-26) that had closing lines, using only what was known before each tip. A few settings (home court, rating weight, scoring level, fouls) were tuned on these same games, so treat this as in sample. The closing lines are better than the sim on every measure here. No edge over the lines is proven.</p></PageHead>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatBox tone="orange" label="Games tested" value={r.games.toLocaleString()} sub={`${r.from} to ${r.to}`} />
        <StatBox label="Win Brier, sim" value={r.moneyline.brierSim.toFixed(4)} sub={`Market line ${r.moneyline.brierMkt.toFixed(4)}, coin 0.2500`} />
        <StatBox label="Margin error, sim" value={n2(r.margin.maeSim)} sub={`Market spread ${n2(r.margin.maeMkt)} points`} />
        <StatBox tone="cream" label="Total error, sim" value={n2(r.total.maeSim)} sub={`Market total ${n2(r.total.maeMkt)} points`} />
      </div>
      <Section title="Scores">
        <table className="tbl"><thead><tr><th>Measure</th><th>Sim</th><th>Real</th></tr></thead><tbody>
          <tr><td className="font-semibold">Team points, mean</td><td className="num">{n2(r.teamPoints.simMean)}</td><td className="num">{n2(r.teamPoints.realMean)}</td></tr>
          <tr><td className="font-semibold">Team points, spread (SD)</td><td className="num">{n2(r.teamPoints.simSd)}</td><td className="num">{n2(r.teamPoints.realSd)}</td></tr>
          <tr><td className="font-semibold">Game total, mean</td><td className="num">{n2(r.total.simMean)}</td><td className="num">{n2(r.total.realMean)}</td></tr>
          <tr><td className="font-semibold">Margin miss, SD (market spread {n2(r.margin.residSdMkt)})</td><td className="num">{n2(r.margin.residSdSim)}</td><td className="num">{n2(r.margin.simSd)} sim spread per game</td></tr>
          <tr><td className="font-semibold">Picks against the spread / total (in sample)</td><td className="num">{(r.sides.atsHit * 100).toFixed(1)}% / {(r.sides.ouHit * 100).toFixed(1)}%</td><td className="num">52.4% breaks even</td></tr>
        </tbody></table>
      </Section>
      <Section title="Starters">
        <table className="tbl tbl-stack"><thead><tr><th>Stat</th><th>Sim mean</th><th>Real mean</th><th>Avg miss</th><th>Player games</th></tr></thead><tbody>
          {(['PTS', 'REB', 'AST', 'MIN'] as const).map(k => <tr key={k}><td className="font-semibold">{k}</td><td className="num">{n2(r.starters[k].sim)}</td><td className="num">{n2(r.starters[k].real)}</td><td className="num">{n2(r.starters[k].mae)}</td><td className="num">{r.starters[k].n.toLocaleString()}</td></tr>)}
        </tbody></table>
      </Section>
    </div>
  )
}
