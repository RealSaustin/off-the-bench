/* Turns shard outputs into honest metrics. Used by go.ts for tuning runs and by report.ts for the in-app Model report. */
import { LINE_Q, type GameRec, type StatKey } from './lib'

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN)
const ml2p = (ml: number) => (ml < 0 ? -ml / (-ml + 100) : 100 / (ml + 100))
export function devig(mlHome: number, mlAway: number): number { const a = ml2p(mlHome), b = ml2p(mlAway); return a / (a + b) }

export interface Bucket { lo: number; hi: number; n: number; pred: number; actual: number }
export function reliability(pairs: [number, number][], bins = 10): Bucket[] {
  const out: Bucket[] = []
  for (let b = 0; b < bins; b++) {
    const lo = b / bins, hi = (b + 1) / bins
    const xs = pairs.filter(([p]) => p >= lo && (p < hi || (b === bins - 1 && p <= 1)))
    out.push({ lo, hi, n: xs.length, pred: mean(xs.map(x => x[0])), actual: mean(xs.map(x => x[1])) })
  }
  return out
}
const brier = (pairs: [number, number][]) => mean(pairs.map(([p, y]) => (p - y) ** 2))
const logloss = (pairs: [number, number][]) => mean(pairs.map(([p, y]) => -Math.log(Math.min(1 - 1e-4, Math.max(1e-4, y ? p : 1 - p)))))
const sdOf = (a: number[]) => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))) }

export interface Report {
  games: number; withOdds: number; dateFrom: string; dateTo: string; sims: number
  win: { brierSub: number; brier: number; brierMarket: number; brierCoin: number; loss: number; lossMarket: number; acc: number; accMarket: number; rel: Bucket[]; relMarket: Bucket[]; n: number }
  margin: { maeSim: number; maeMarket: number; biasSim: number; biasMarket: number; slope: number; simSd: number; actualResidualSd: number; n: number }
  total: { maeSim: number; maeMarket: number; biasSim: number; biasMarket: number; simSd: number; actualResidualSd: number; slope: number }
  teamPts: { bias: number; mae: number }
  periods: { q1TotalBias: number; h1TotalBias: number; h1MarginMae: number; otSim: number; otActual: number }
  ats: { spreadN: number; sideHit: number; sideN: number; highConfHit: number; highConfN: number; overHit: number; overN: number; spreadRel: Bucket[] }
  first: { n: number; scorerLoss: number; scorerLossUniform: number; top1: number; top3: number; top5: number; top10: number; scorerNotInSim: number
    methodActual: number[]; methodSim: number[]; teamHomeActual: number; teamHomeSim: number; tipTeamFirstActual: number; tipTeamFirstSim: number; tipN: number; firstThreeLoss: number | null; firstFgLoss: number | null; teamBrier: number }
  players: Record<string, { n: number; bias: number; mae: number; maeNaive: number; pitHist: number[]; cover80: number; lineRel: Bucket[]; lineBrier: number; lineLoss: number; lines: { q: number; pred: number; actual: number }[] }>
  unplannedDnpPerGame: number
}

export function aggregate(recs: GameRec[], sims: number): Report {
  const dates = recs.map(r => r.date).sort()
  const withO = recs.filter(r => r.mkt && r.mkt.mlHome != null && r.mkt.mlAway != null)
  const winPairs: [number, number][] = recs.map(r => [r.sim.pHome, r.actual.hs > r.actual.as ? 1 : 0])
  const winM: [number, number][] = withO.map(r => [devig(r.mkt!.mlHome!, r.mkt!.mlAway!), r.actual.hs > r.actual.as ? 1 : 0])
  const winSimSub: [number, number][] = withO.map(r => [r.sim.pHome, r.actual.hs > r.actual.as ? 1 : 0])
  const m = (r: GameRec) => r.actual.hs - r.actual.as
  const withSp = recs.filter(r => r.mkt && Number.isFinite(r.mkt.spreadHome) && Number.isFinite(r.mkt.total))
  const slope = (xs: number[], ys: number[]) => { const mx = mean(xs), my = mean(ys); let nu = 0, de = 0; xs.forEach((x, i) => { nu += (x - mx) * (ys[i] - my); de += (x - mx) ** 2 }); return nu / de }
  const resM = recs.map(r => m(r) - r.sim.mean)
  const resT = recs.map(r => r.actual.hs + r.actual.as - r.sim.mt)
  // ATS and totals: the sim picks a side when its cover probability differs from 0.5
  const atsRows = withSp.filter(r => r.sim.pCoverMkt !== null && r.actual.hs - r.actual.as + r.mkt!.spreadHome !== 0)
  const sideHits = atsRows.map(r => { const cover = r.actual.hs - r.actual.as + r.mkt!.spreadHome > 0; const pick = r.sim.pCoverMkt! >= 0.5; return cover === pick ? 1 : 0 })
  const hc = atsRows.filter(r => Math.abs(r.sim.pCoverMkt! - 0.5) >= 0.05)
  const hcHits = hc.map(r => { const cover = r.actual.hs - r.actual.as + r.mkt!.spreadHome > 0; return cover === (r.sim.pCoverMkt! >= 0.5) ? 1 : 0 })
  const ovRows = withSp.filter(r => r.sim.pOverMkt !== null && r.actual.hs + r.actual.as !== r.mkt!.total)
  const ovHits = ovRows.map(r => ((r.actual.hs + r.actual.as > r.mkt!.total) === (r.sim.pOverMkt! >= 0.5) ? 1 : 0))
  const spreadRel = reliability(atsRows.map(r => [r.sim.pCoverMkt!, r.actual.hs - r.actual.as + r.mkt!.spreadHome > 0 ? 1 : 0] as [number, number]), 10)

  // First scorer
  const fr = recs.filter(r => r.first)
  const inSim = fr.filter(r => r.first!.inSim)
  const tipRows = fr.filter(r => r.first!.simPTipTeamFirst !== null && r.first!.actualTipTeamFirst !== null)
  const fthree = fr.filter(r => r.first!.pThree !== null)
  const ffg = fr.filter(r => r.first!.pFg !== null)
  const methodActual = [0, 1, 2].map(k => mean(fr.map(r => (r.first!.method === k ? 1 : 0))))
  const methodSim = [0, 1, 2].map(k => mean(fr.map(r => r.first!.simMethod[k])))

  const players: Report['players'] = {}
  for (const k of ['PTS', 'REB', 'AST', '3PM', 'PRA', 'MIN'] as StatKey[]) {
    const rows = recs.flatMap(r => r.players.filter(p => p.k === k))
    if (!rows.length) continue
    const pit = new Array(10).fill(0)
    rows.forEach(p => { pit[Math.min(9, Math.floor(p.pit * 10))]++ })
    const lineRows = rows.flatMap(p => p.lines)
    const pairs: [number, number][] = lineRows.map(l => [l[1], l[2]])
    const lines = LINE_Q.map((q, i) => ({ q, pred: mean(rows.map(p => p.lines[i]?.[1] ?? NaN).filter(Number.isFinite)), actual: mean(rows.map(p => p.lines[i]?.[2] ?? NaN).filter(Number.isFinite)) }))
    // Naive comparison: predict every player at the average of this stat across the sample
    const gmean = mean(rows.map(p => p.actual))
    players[k] = {
      n: rows.length, bias: mean(rows.map(p => p.mean - p.actual)), mae: mean(rows.map(p => Math.abs(p.mean - p.actual))), maeNaive: mean(rows.map(p => Math.abs(gmean - p.actual))),
      pitHist: pit.map(x => x / rows.length), cover80: mean(rows.map(p => (p.pit >= 0.1 && p.pit <= 0.9 ? 1 : 0))),
      lineRel: reliability(pairs, 10), lineBrier: pairs.length ? brier(pairs) : NaN, lineLoss: pairs.length ? logloss(pairs) : NaN, lines,
    }
  }
  return {
    games: recs.length, withOdds: withO.length, dateFrom: dates[0]?.slice(0, 10) ?? '', dateTo: dates[dates.length - 1]?.slice(0, 10) ?? '', sims,
    win: { brierSub: brier(winSimSub), brier: brier(winPairs), brierMarket: brier(winM), brierCoin: 0.25, loss: logloss(winSimSub), lossMarket: logloss(winM), acc: mean(winSimSub.map(([p, y]) => ((p >= 0.5) === (y === 1) ? 1 : 0))), accMarket: mean(winM.map(([p, y]) => ((p >= 0.5) === (y === 1) ? 1 : 0))), rel: reliability(winPairs, 10), relMarket: reliability(winM, 10), n: recs.length },
    margin: {
      maeSim: mean(withSp.map(r => Math.abs(m(r) - r.sim.mean))), maeMarket: mean(withSp.map(r => Math.abs(m(r) + r.mkt!.spreadHome))),
      biasSim: mean(withSp.map(r => r.sim.mean - m(r))), biasMarket: mean(withSp.map(r => -r.mkt!.spreadHome - m(r))),
      slope: slope(recs.map(r => r.sim.mean), recs.map(m)), simSd: mean(recs.map(r => r.sim.sdM)), actualResidualSd: sdOf(resM), n: withSp.length,
    },
    total: {
      maeSim: mean(withSp.map(r => Math.abs(r.actual.hs + r.actual.as - r.sim.mt))), maeMarket: mean(withSp.map(r => Math.abs(r.actual.hs + r.actual.as - r.mkt!.total))),
      biasSim: mean(withSp.map(r => r.sim.mt - r.actual.hs - r.actual.as)), biasMarket: mean(withSp.map(r => r.mkt!.total - r.actual.hs - r.actual.as)),
      simSd: mean(recs.map(r => r.sim.sdT)), actualResidualSd: sdOf(resT), slope: slope(recs.map(r => r.sim.mt), recs.map(r => r.actual.hs + r.actual.as)),
    },
    teamPts: { bias: mean(recs.flatMap(r => [r.sim.homeMean - r.actual.hs, r.sim.awayMean - r.actual.as])), mae: mean(recs.flatMap(r => [Math.abs(r.sim.homeMean - r.actual.hs), Math.abs(r.sim.awayMean - r.actual.as)])) },
    periods: { q1TotalBias: mean(recs.map(r => r.sim.q1T - r.actual.q1)), h1TotalBias: mean(recs.map(r => r.sim.h1T - r.actual.h1h - r.actual.h1a)), h1MarginMae: mean(recs.map(r => Math.abs(r.sim.h1M - (r.actual.h1h - r.actual.h1a)))), otSim: mean(recs.map(r => r.sim.ot)), otActual: mean(recs.map(r => (r.actual.ot > 0 ? 1 : 0))) },
    ats: { spreadN: atsRows.length, sideHit: mean(sideHits), sideN: sideHits.length, highConfHit: mean(hcHits), highConfN: hcHits.length, overHit: mean(ovHits), overN: ovHits.length, spreadRel },
    first: {
      n: fr.length, scorerLoss: mean(inSim.map(r => -Math.log(r.first!.pScorer))), scorerLossUniform: Math.log(20), top1: mean(fr.map(r => (r.first!.rankScorer === 0 ? 1 : 0))),
      top3: mean(fr.map(r => (r.first!.rankScorer >= 0 && r.first!.rankScorer < 3 ? 1 : 0))), top5: mean(fr.map(r => (r.first!.rankScorer >= 0 && r.first!.rankScorer < 5 ? 1 : 0))), top10: mean(fr.map(r => (r.first!.rankScorer >= 0 && r.first!.rankScorer < 10 ? 1 : 0))),
      scorerNotInSim: mean(fr.map(r => (r.first!.inSim ? 0 : 1))), methodActual, methodSim,
      teamHomeActual: mean(fr.map(r => (r.first!.team === 0 ? 1 : 0))), teamHomeSim: mean(fr.map(r => r.first!.simTeamHome)),
      tipTeamFirstActual: mean(tipRows.map(r => (r.first!.actualTipTeamFirst ? 1 : 0))), tipTeamFirstSim: mean(tipRows.map(r => r.first!.simPTipTeamFirst!)), tipN: tipRows.length,
      firstThreeLoss: fthree.length ? mean(fthree.map(r => -Math.log(Math.max(r.first!.pThree!, 0.5 / sims)))) : null,
      firstFgLoss: ffg.length ? mean(ffg.map(r => -Math.log(Math.max(r.first!.pFg!, 0.5 / sims)))) : null,
      teamBrier: mean(fr.filter(r => r.first!.team >= 0).map(r => ((r.first!.team === 0 ? 1 : 0) - r.first!.simTeamHome) ** 2)),
    },
    players, unplannedDnpPerGame: mean(recs.map(r => r.unplannedDnp)),
  }
}

export function brief(r: Report): string {
  const f = (x: number, d = 3) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a')
  const pl = (k: string) => { const p = r.players[k]; return p ? `${k} mae ${f(p.mae, 2)} (naive ${f(p.maeNaive, 2)}) bias ${f(p.bias, 2)} cov80 ${f(p.cover80, 2)} lineBrier ${f(p.lineBrier, 4)}` : '' }
  return [
    `games ${r.games} (odds ${r.withOdds}) ${r.dateFrom}..${r.dateTo} sims ${r.sims}`,
    `WIN brier sim ${f(r.win.brier, 4)} simSub ${f(r.win.brierSub, 4)} mkt ${f(r.win.brierMarket, 4)} | loss sim(sub) ${f(r.win.loss, 4)} mkt ${f(r.win.lossMarket, 4)} | acc ${f(r.win.acc, 3)} vs ${f(r.win.accMarket, 3)}`,
    `MARGIN mae sim ${f(r.margin.maeSim, 2)} mkt ${f(r.margin.maeMarket, 2)} bias ${f(r.margin.biasSim, 2)} (mkt ${f(r.margin.biasMarket, 2)}) slope ${f(r.margin.slope, 2)} simSd ${f(r.margin.simSd, 2)} actResSd ${f(r.margin.actualResidualSd, 2)}`,
    `TOTAL mae sim ${f(r.total.maeSim, 2)} mkt ${f(r.total.maeMarket, 2)} bias ${f(r.total.biasSim, 2)} (mkt ${f(r.total.biasMarket, 2)}) slope ${f(r.total.slope, 2)} simSd ${f(r.total.simSd, 2)} actResSd ${f(r.total.actualResidualSd, 2)}`,
    `TEAMPTS bias ${f(r.teamPts.bias, 2)} | Q1 tot bias ${f(r.periods.q1TotalBias, 2)} H1 tot bias ${f(r.periods.h1TotalBias, 2)} H1 margin mae ${f(r.periods.h1MarginMae, 2)} | OT sim ${f(r.periods.otSim, 3)} act ${f(r.periods.otActual, 3)}`,
    `ATS side ${f(r.ats.sideHit, 3)} n${r.ats.sideN} | conf>=55 ${f(r.ats.highConfHit, 3)} n${r.ats.highConfN} | totals ${f(r.ats.overHit, 3)} n${r.ats.overN}`,
    `FIRST n${r.first.n} scorerLoss ${f(r.first.scorerLoss, 3)} (uniform20 ${f(r.first.scorerLossUniform, 3)}) top1 ${f(r.first.top1, 3)} top3 ${f(r.first.top3, 3)} top5 ${f(r.first.top5, 3)} | method act ${r.first.methodActual.map(x => f(x, 3))} sim ${r.first.methodSim.map(x => f(x, 3))} | tipTeam1st act ${f(r.first.tipTeamFirstActual, 3)} sim ${f(r.first.tipTeamFirstSim, 3)} | teamBrier ${f(r.first.teamBrier, 4)}`,
    ...['PTS', 'REB', 'AST', '3PM', 'PRA', 'MIN'].map(pl),
  ].join('\n')
}
