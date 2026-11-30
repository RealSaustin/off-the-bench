import { Note, Section } from '../ui'

interface Ci { n: number; mean: number; lo: number; hi: number }
interface Pick { threshold: number; n: number; wins: number; rate: number; lo: number; hi: number }
interface Trio { sim: number; market: number; blend: number }
interface Weights { m: number; t: number; p: number }
export interface FormBlendData {
  sport: 'nba' | 'nfl'; builtAt: number; games: number
  seasons: { season: number; name: string; n: number }[]
  method: string[]
  grid: { w: number; bySeason: { season: number; n: number; marginMae: number; totalMae: number; brier: number; logloss: number }[]; all: { n: number; marginMae: number; totalMae: number; brier: number; logloss: number } }[]
  chosenForm: { season: number; name: string; w: number }[]
  formFold: { season: number; name: string; n: number; chosenW: number; margin: number; total: number; brier: number; logloss: number }[]
  formPooled: { margin: Ci; total: Ci; brier: Ci; logloss: Ci }
  formShips: boolean; finalFormW: number; bestGridW: number
  folds: { season: number; name: string; trainGames: number; weights: Weights; metrics: { n: number; marginMae: Trio; totalMae: Trio; logloss: Trio } }[]
  pooled: { n: number; marginMae: Trio; totalMae: Trio; brier: Trio; logloss: Trio; diffVsMarket: { marginMae: Ci; totalMae: Ci; logloss: Ci; brier: Ci }; diffSimVsMarket: { marginMae: Ci; totalMae: Ci; logloss: Ci } }
  ships: { margin: boolean; total: boolean; win: boolean }
  finalWeights: Weights; finalRaw?: { m: number; t: number }
  picks: { side: Pick[]; total: Pick[] }
  picksBySeason: { season: number; name: string; side: Pick[]; total: Pick[] }[]
  breakeven: number; verdict: string[]
}

const f = (x: number, d = 3) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a')
const sg = (x: number, d = 3) => (x > 0 ? '+' : '') + f(x, d)
const pc = (x: number) => (x * 100).toFixed(1) + '%'
const rng = (c: Ci, d = 3) => `${sg(c.mean, d)} (${sg(c.lo, d)} to ${sg(c.hi, d)})`

/** Recent form and market blend: shown on both Model report pages. All numbers are held out. */
export default function FormBlendSection({ d }: { d: FormBlendData }) {
  const nfl = d.sport === 'nfl'
  const formWindow = nfl ? 'last 5 games' : 'last 10 games'
  const P = d.pooled, D = P.diffVsMarket
  const anyBlend = d.ships.margin || d.ships.total || d.ships.win
  const pickRows = (rows: Pick[], kind: string) => rows.map(p => (
    <tr key={kind + p.threshold}>
      <td className="font-semibold">{kind}</td><td className="num">{p.threshold === 0 ? 'every game' : `${p.threshold}+ points off the line`}</td><td className="num">{p.n.toLocaleString()}</td>
      <td className="num font-extrabold">{pc(p.rate)}</td><td className="num text-soft">{pc(p.lo)} to {pc(p.hi)}</td>
      <td>{p.lo > d.breakeven ? 'Above break even' : p.hi < d.breakeven ? 'Below break even' : 'Cannot tell from break even'}</td>
    </tr>))
  return (
    <Section title="Recent form and a market blend" aside={<span>{d.games.toLocaleString()} games with a closing line, every number held out</span>}>
      <div className="space-y-5 p-4">
        <div className="max-w-3xl space-y-2 text-[13.5px] text-soft">
          {d.verdict.map((v, i) => <p key={i}>{v}</p>)}
        </div>
        <Note>Both ideas were built and tested. {d.formShips ? 'Recent form is on.' : 'Recent form is off.'} {anyBlend ? 'The blend is on where it helped.' : 'The blend is off.'} The site shows the plain sim. {d.verdict.some(v => /no evidence of a betting edge/.test(v)) ? 'Nothing here is evidence of a betting edge.' : ''}</Note>

        <div>
          <div className="label mb-1">1. Recent form: {formWindow} margin against the season average, added to the sim</div>
          <div className="overflow-x-auto">
            <table className="tbl tbl-stack">
              <thead><tr><th>Form weight</th>{d.seasons.map(s => <th key={s.season}>{s.name} margin miss</th>)}<th>All, margin miss</th><th>All, total miss</th><th>All, win log loss</th></tr></thead>
              <tbody>
                {d.grid.map(g => (
                  <tr key={g.w}>
                    <td className="font-bold">{g.w === 0 ? '0 (off)' : g.w}</td>
                    {d.seasons.map(s => { const b = g.bySeason.find(x => x.season === s.season); return <td key={s.season} className="num">{b ? f(b.marginMae, 2) : 'n/a'} <span className="text-mute">n {b?.n}</span></td> })}
                    <td className="num">{f(g.all.marginMae, 3)}</td><td className="num">{f(g.all.totalMae, 3)}</td><td className="num">{f(g.all.logloss, 4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="tbl tbl-stack">
              <thead><tr><th>Held out season</th><th>Games</th><th>Weight chosen on the other seasons</th><th>Margin miss change</th><th>Total miss change</th><th>Win log loss change</th></tr></thead>
              <tbody>
                {d.formFold.map(x => <tr key={x.season}><td className="font-bold">{x.name}</td><td className="num">{x.n.toLocaleString()}</td><td className="num">{x.chosenW}</td><td className="num">{x.chosenW ? sg(x.margin) : '0'}</td><td className="num">{x.chosenW ? sg(x.total) : '0'}</td><td className="num">{x.chosenW ? sg(x.logloss, 4) : '0'}</td></tr>)}
                <tr><td className="font-bold">All held out</td><td className="num">{d.formPooled.margin.n.toLocaleString()}</td><td className="num text-mute">n/a</td><td className="num font-extrabold">{rng(d.formPooled.margin)}</td><td className="num">{rng(d.formPooled.total)}</td><td className="num">{rng(d.formPooled.logloss, 4)}</td></tr>
              </tbody>
            </table>
          </div>
          <Note>Negative is better, and the brackets are a 95% range. It ships only if that range sits wholly below zero for margin and for win log loss, and every season with 100 or more games agrees.{nfl ? ' Form is not adjusted for the strength of the opponents faced, and it is zero for the first five weeks of a season.' : ' Form is not adjusted for opponent strength or for who was injured during those games.'}</Note>
        </div>

        <div>
          <div className="label mb-1">2. Blend with the closing line: line plus a weight times (sim minus line)</div>
          <div className="overflow-x-auto">
            <table className="tbl tbl-stack">
              <thead><tr><th>Held out season</th><th>Games</th><th>Weights fit on the other seasons (margin, total, win)</th><th>Margin miss: sim, line, blend</th><th>Total miss: sim, line, blend</th><th>Win log loss: sim, line, blend</th></tr></thead>
              <tbody>
                {d.folds.map(x => <tr key={x.season}><td className="font-bold">{x.name}</td><td className="num">{x.metrics.n.toLocaleString()}</td><td className="num">{x.weights.m}, {x.weights.t}, {x.weights.p}</td><td className="num">{f(x.metrics.marginMae.sim, 2)}, {f(x.metrics.marginMae.market, 2)}, <b>{f(x.metrics.marginMae.blend, 2)}</b></td><td className="num">{f(x.metrics.totalMae.sim, 2)}, {f(x.metrics.totalMae.market, 2)}, <b>{f(x.metrics.totalMae.blend, 2)}</b></td><td className="num">{f(x.metrics.logloss.sim, 4)}, {f(x.metrics.logloss.market, 4)}, <b>{f(x.metrics.logloss.blend, 4)}</b></td></tr>)}
                <tr><td className="font-bold">All held out</td><td className="num">{P.n.toLocaleString()}</td><td className="num text-mute">n/a</td><td className="num">{f(P.marginMae.sim, 3)}, {f(P.marginMae.market, 3)}, <b>{f(P.marginMae.blend, 3)}</b></td><td className="num">{f(P.totalMae.sim, 3)}, {f(P.totalMae.market, 3)}, <b>{f(P.totalMae.blend, 3)}</b></td><td className="num">{f(P.logloss.sim, 4)}, {f(P.logloss.market, 4)}, <b>{f(P.logloss.blend, 4)}</b></td></tr>
              </tbody>
            </table>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="tbl tbl-stack">
              <thead><tr><th>Comparison, all held out games</th><th>Margin miss</th><th>Total miss</th><th>Win log loss</th></tr></thead>
              <tbody>
                <tr><td className="font-semibold">Sim minus the line (positive means the sim is worse)</td><td className="num">{rng(P.diffSimVsMarket.marginMae, 2)}</td><td className="num">{rng(P.diffSimVsMarket.totalMae, 2)}</td><td className="num">{rng(P.diffSimVsMarket.logloss, 4)}</td></tr>
                <tr><td className="font-semibold">Blend minus the line (negative means the blend is better)</td><td className="num">{rng(D.marginMae, 3)}</td><td className="num">{rng(D.totalMae, 3)}</td><td className="num">{rng(D.logloss, 4)}</td></tr>
              </tbody>
            </table>
          </div>
          <Note>A weight of 0 means the line alone and 1 means the sim alone. {d.finalRaw && d.finalRaw.m <= 0 ? `Fit on all games, the margin weight before it is held to 0 to 1 is ${d.finalRaw.m} and the total weight is ${d.finalRaw.t}. A value at or below zero means that, on average, where the sim disagreed with the line the game did not move toward the sim.` : `Fit on all games the weights are ${d.finalWeights.m} (margin), ${d.finalWeights.t} (total) and ${d.finalWeights.p} (win).`} The blend does not change which side the sim favors against the spread, only how far from the line its number sits.</Note>
        </div>

        <div>
          <div className="label mb-1">3. Picks against the closing line, sim without form (the version on the site)</div>
          <div className="overflow-x-auto">
            <table className="tbl tbl-stack">
              <thead><tr><th>Pick</th><th>Taken when</th><th>Games</th><th>Hit rate</th><th>95% range</th><th>Against {pc(d.breakeven)}</th></tr></thead>
              <tbody>{pickRows(d.picks.side, 'Spread side')}{pickRows(d.picks.total, 'Over/under')}</tbody>
            </table>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {d.picksBySeason.map(s => (
              <div key={s.season} className="rounded-lg bg-ink-850 px-3 py-2 text-[12.5px] text-soft">
                <div className="label">{s.name}</div>
                <div className="num">Side, every game: {pc(s.side[0].rate)} <span className="text-mute">n {s.side[0].n}</span></div>
                <div className="num">Total, every game: {pc(s.total[0].rate)} <span className="text-mute">n {s.total[0].n}</span></div>
              </div>
            ))}
          </div>
          <Note>Break even at the usual -110 price is {pc(d.breakeven)}. A pick rate only means something if its whole 95% range is above that, and with several thresholds looked at, even one that clears would need a fresh season before anyone believed it.</Note>
        </div>

        <details className="text-[13px] text-soft">
          <summary className="cursor-pointer font-semibold">How this was tested</summary>
          <ul className="mt-2 space-y-2">{d.method.map((m, i) => <li key={i}>{m}</li>)}</ul>
        </details>
      </div>
    </Section>
  )
}
