import { Note, Section } from '../ui'

export interface Round2Data {
  tag: string; sims: number
  seasons: SeasonRow[]; seasonsBefore: SeasonRow[]; bonus: SeasonRow
  calibration: CalRow[]
  knobs: { tag: string; label: string; s2025: KnobRow; s2026: KnobRow }[]
  screening: { feature: string; outcome: string; c2025: number; t2025: number; c2026: number; t2026: number; verdict: string }[]
  shipped: string[]; rejected: string[]; next: string[]
}
interface KnobRow { winBrier: number; marginMae: number; totalMae: number; totalBias: number }
interface SeasonRow { season: number; games: number; withOdds: number; winBrier: number; winBrierMarket: number; marginMae: number; marginMaeMarket: number; totalMae: number; totalMaeMarket: number; totalBias: number; firstScorerLoss: number; firstUniform: number; firstNotInSim: number; ptsMae: number; ptsNaive: number; rebMae: number; astMae: number; tpmMae: number; minMae: number; atsSide: number; atsN: number }
interface CalRow { kind: 'prob' | 'mae' | 'first'; name: string; test: number; n: number; a?: number; b?: number; logBefore?: number; logAfter?: number; brierBefore?: number; brierAfter?: number; maeBefore?: number; maeAfter?: number; testLoss?: number; trainLoss?: number }

const f = (x: number | null | undefined, d = 3) => (x === null || x === undefined || !Number.isFinite(x) ? 'n/a' : x.toFixed(d))
const label = (s: number) => `${s - 1}-${String(s).slice(2)}`
const NAMES: Record<string, string> = { win: 'Game win probability', margin: 'Margin of victory (points)', total: 'Game total (points)', prop_PTS: 'Points over/under', prop_REB: 'Rebounds over/under', prop_AST: 'Assists over/under', prop_3PM: 'Threes made over/under', prop_PRA: 'Pts + Reb + Ast over/under', first: 'First scorer' }

export default function Round2({ r }: { r: Round2Data }) {
  const S = r.seasons
  const cal = r.calibration.filter(c => c.kind !== 'first')
  const first = r.calibration.filter(c => c.kind === 'first')
  const rawFirst: Record<number, number> = Object.fromEntries(r.seasonsBefore.map(s => [s.season, s.firstScorerLoss]))
  return (
    <Section title="Accuracy round 2" aside={<span>{S.reduce((a, s) => a + s.games, 0).toLocaleString()} real games, two full seasons, {r.sims} sims each</span>}>
      <div className="space-y-5 p-4">
        <p className="max-w-3xl text-[13.5px] text-soft">This round added the 2024-25 season (never used for tuning) next to 2025-26, and found closing lines for nearly every game from a free odds feed. Calibration maps were fit on one season and scored on the other, so every gain below is out of sample. A change only shipped if it helped the held out season in both directions.</p>

        <div className="overflow-x-auto">
          <table className="tbl tbl-stack">
            <thead><tr><th>Season</th><th>Games</th><th>Win Brier, sim</th><th>Win Brier, market</th><th>Margin miss, sim / market</th><th>Total miss, sim / market</th><th>First scorer loss (raw sim, unblended)</th><th>Points miss (naive)</th></tr></thead>
            <tbody>
              {S.flatMap((s, i) => [r.seasonsBefore[i], s].map((s, j) => <tr key={s.season + '-' + j}><td className="font-bold">{label(s.season)} <span className="text-mute">{j === 0 ? 'start of round' : 'shipped'}</span></td><td className="num">{s.games.toLocaleString()} ({s.withOdds.toLocaleString()} with a line)</td><td className="num font-extrabold">{f(s.winBrier)}</td><td className="num text-soft">{f(s.winBrierMarket)}</td><td className="num">{f(s.marginMae, 2)} / {f(s.marginMaeMarket, 2)}</td><td className="num">{f(s.totalMae, 2)} / {f(s.totalMaeMarket, 2)}</td><td className="num">{f(s.firstScorerLoss)}</td><td className="num">{f(s.ptsMae, 2)} ({f(s.ptsNaive, 2)})</td></tr>))}
            </tbody>
          </table>
        </div>
        <Note>The market still beats the sim on win probability, margin and totals in both seasons, including the season the sim never saw. Against the closing line the sim's spread side hit {(S[0].atsSide * 100).toFixed(1)}% and {(S[1].atsSide * 100).toFixed(1)}% (n {S[0].atsN.toLocaleString()} and {S[1].atsN.toLocaleString()}). Break even is 52.4%. No edge on sides or totals has been shown.</Note>

        <div>
          <div className="label mb-1">Calibration layer: scored on the season it was not fit on</div>
          <div className="overflow-x-auto">
            <table className="tbl tbl-stack">
              <thead><tr><th>Market</th><th>Tested on</th><th>Samples</th><th>Log loss before to after</th><th>Brier or miss before to after</th><th>Applied in the app</th></tr></thead>
              <tbody>
                {cal.map((c, i) => c.kind === 'prob'
                  ? <tr key={i}><td className="font-semibold">{NAMES[c.name] ?? c.name}</td><td className="num">{label(c.test)}</td><td className="num">{c.n.toLocaleString()}</td><td className="num">{f(c.logBefore, 4)} to <b>{f(c.logAfter, 4)}</b></td><td className="num">{f(c.brierBefore, 4)} to {f(c.brierAfter, 4)}</td><td>{c.name === 'win' ? 'No: no gain out of sample' : 'Yes'}</td></tr>
                  : <tr key={i}><td className="font-semibold">{NAMES[c.name] ?? c.name}</td><td className="num">{label(c.test)}</td><td className="num">{c.n.toLocaleString()}</td><td className="num text-mute">n/a</td><td className="num">{f(c.maeBefore, 3)} to {f(c.maeAfter, 3)}</td><td>No: gain under 0.03 points</td></tr>)}
                {first.map((c, i) => <tr key={'f' + i}><td className="font-semibold">{NAMES.first}</td><td className="num">{label(c.test)}</td><td className="num">{c.n.toLocaleString()}</td><td className="num">{f(rawFirst[c.test], 4)} to <b>{f(c.testLoss, 4)}</b></td><td className="num text-mute">uniform over 20 players: 2.9957</td><td>Yes, scorer and first basket tables</td></tr>)}
              </tbody>
            </table>
          </div>
          <Note>Log loss is lower is better. The first scorer row compares the old raw sim table (with its small probability floor) to the blend of the sim, a minutes squared share of the roster, and 8% held back for players outside the modeled rotation. The raw sim was no better than guessing one of 20 players. The blend is better than that guess in both seasons. These are the shipped numbers.</Note>
        </div>

        <div>
          <div className="label mb-1">Feature screening: does the sim's miss line up with this?</div>
          <div className="overflow-x-auto">
            <table className="tbl tbl-stack">
              <thead><tr><th>Feature</th><th>Outcome</th><th>2024-25 (t)</th><th>2025-26 (t)</th><th>Verdict</th></tr></thead>
              <tbody>
                {r.screening.map(s => <tr key={s.feature}><td className="font-semibold">{s.feature}</td><td className="text-soft">{s.outcome}</td><td className="num">{f(s.c2025, 2)} ({f(s.t2025, 1)})</td><td className="num">{f(s.c2026, 2)} ({f(s.t2026, 1)})</td><td className="text-[12.5px]">{s.verdict}</td></tr>)}
              </tbody>
            </table>
          </div>
          <Note>Each row regresses the sim's miss on one pre game feature, one season at a time. A feature needs the same sign in both seasons and a t value that is not tiny before it gets any further. Most failed that test, and the sim's other known inputs are left alone.</Note>
        </div>

        {r.knobs.length > 0 && (
          <div>
            <div className="label mb-1">Engine knobs tried this round (full backtest each, {r.sims} sims)</div>
            <div className="overflow-x-auto">
              <table className="tbl tbl-stack">
                <thead><tr><th>Change</th><th>Season</th><th>Win Brier</th><th>Margin miss</th><th>Total miss</th><th>Total bias</th></tr></thead>
                <tbody>
                  {r.knobs.flatMap(k => ([[2025, k.s2025], [2026, k.s2026]] as const).map(([s, v]) => <tr key={k.tag + s}><td className="font-semibold">{s === 2025 ? k.label : ''}</td><td className="num">{label(s)}</td><td className="num">{f(v.winBrier, 4)}</td><td className="num">{f(v.marginMae, 3)}</td><td className="num">{f(v.totalMae, 3)}</td><td className="num">{f(v.totalBias, 2)}</td></tr>))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-3">
          <div><div className="label mb-1">Shipped</div><ul className="list-disc space-y-1 pl-5 text-[13px] text-soft">{r.shipped.map(t => <li key={t}>{t}</li>)}</ul></div>
          <div><div className="label mb-1">Tried and rejected</div><ul className="list-disc space-y-1 pl-5 text-[13px] text-soft">{r.rejected.map(t => <li key={t}>{t}</li>)}</ul></div>
          <div><div className="label mb-1">Next round</div><ul className="list-disc space-y-1 pl-5 text-[13px] text-soft">{r.next.map(t => <li key={t}>{t}</li>)}</ul></div>
        </div>
      </div>
    </Section>
  )
}
