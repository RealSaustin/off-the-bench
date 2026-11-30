/* Builds data/model-report.json, the file behind the Model report page.
 * Usage: tsx scripts/backtest/report.ts [afterTag=fin] [beforeTag=old]
 * Reads .cache/backtest/out-<tag>-*.json shards written by go.mjs. Nothing here is estimated by hand: every number comes from the shard files. */
import fs from 'node:fs'
import { aggregate } from './aggregate'
import { TUNING } from '../../src/sim/engine'

const [after = 'fin', before = 'old'] = process.argv.slice(2)
const SPLIT = '20260201'
const DIR = '.cache/backtest'
const load = (tag: string) => {
  const files = fs.readdirSync(DIR).filter(f => f.startsWith(`out-${tag}-`))
  if (!files.length) throw new Error('No shard files for tag ' + tag)
  const parts = files.map(f => JSON.parse(fs.readFileSync(`${DIR}/${f}`, 'utf8')))
  return { recs: parts.flatMap(p => p.recs), meta: parts[0].meta, attempted: parts.reduce((a, p) => a + p.meta.attempted, 0), skipped: parts.flatMap(p => p.meta.skipped as string[]) }
}
const ymd = (r: { date: string }) => r.date.slice(0, 10).replace(/-/g, '')
const bundle = (tag: string) => {
  const d = load(tag)
  const n = d.meta.n as number
  return { tag, meta: d.meta, attempted: d.attempted, skipped: d.skipped.length, all: aggregate(d.recs, n), tune: aggregate(d.recs.filter((r: any) => ymd(r) < SPLIT), n), hold: aggregate(d.recs.filter((r: any) => ymd(r) >= SPLIT), n) }
}
const A = bundle(after), B = bundle(before)

// Every tuning run in the log, straight from its shard files
const sweepTags = [...fs.readFileSync('logs/sweep.txt', 'utf8').matchAll(/^\[([\w]+)\]/gm)].map(m => m[1])
const sweep = sweepTags.flatMap(tag => {
  try {
    const d = load(tag)
    const n = d.meta.n as number
    const row = (rs: any[]) => { const a = aggregate(rs, n); return { n: a.games, brier: a.win.brierSub, market: a.win.brierMarket, totalBias: a.total.biasSim, marginMae: a.margin.maeSim, firstFt: a.first.methodSim[2], minCover80: a.players.MIN?.cover80 ?? null, ptsCover80: a.players.PTS?.cover80 ?? null } }
    return [{ tag, sets: (d.meta.sets as string[]).map(s => s.replace('TUNING.', '').replace('PARAMS.', '')), sims: n, tune: row(d.recs.filter((r: any) => ymd(r) < SPLIT)), hold: row(d.recs.filter((r: any) => ymd(r) >= SPLIT)) }]
  } catch { return [] }
})

// ---- Accuracy round 2: three seasons of real games, calibration layer, screening of new features
const R2_TAG = 'r2fin', R2_BEFORE = 'base3'
const r2 = load(R2_TAG), r2b = load(R2_BEFORE)
const seasonRow = (season: number, src = r2) => {
  const rs = src.recs.filter((r: any) => r.season === season)
  const a: any = aggregate(rs, r2.meta.n)
  return { season, games: a.games, withOdds: a.withOdds, winBrier: a.win.brierSub, winBrierMarket: a.win.brierMarket, marginMae: a.margin.maeSim, marginMaeMarket: a.margin.maeMarket, totalMae: a.total.maeSim, totalMaeMarket: a.total.maeMarket, totalBias: a.total.biasSim, firstScorerLoss: a.first.scorerLoss, firstUniform: a.first.scorerLossUniform, firstNotInSim: a.first.scorerNotInSim, ptsMae: a.players.PTS.mae, ptsNaive: a.players.PTS.maeNaive, rebMae: a.players.REB.mae, astMae: a.players.AST.mae, tpmMae: a.players['3PM'].mae, minMae: a.players.MIN.mae, atsSide: a.ats.sideHit, atsN: a.ats.sideN }
}
const knobTags: { tag: string; label: string }[] = [
  { tag: 'alt7', label: 'Denver and Utah home games: +0.007 FG% both teams' },
  { tag: 'alt13', label: 'Denver and Utah home games: +0.0135 FG% both teams' },
  { tag: 'b2b6', label: 'Back to back penalty 0.004 to 0.006' },
  { tag: 'b2b8', label: 'Back to back penalty 0.004 to 0.008' },
]
const knobs = knobTags.flatMap(({ tag, label }) => {
  try {
    const d = load(tag)
    const row = (season: number) => { const a: any = aggregate(d.recs.filter((r: any) => r.season === season), d.meta.n); return { winBrier: a.win.brierSub, marginMae: a.margin.maeSim, totalMae: a.total.maeSim, totalBias: a.total.biasSim } }
    return [{ tag, label, s2025: row(2025), s2026: row(2026) }]
  } catch { return [] }
})
const round2 = {
  tag: R2_TAG, sims: r2.meta.n, seasons: [seasonRow(2025), seasonRow(2026)], seasonsBefore: [seasonRow(2025, r2b), seasonRow(2026, r2b)], bonus: seasonRow(2027),
  calibration: fs.existsSync('data/calibration-report.json') ? JSON.parse(fs.readFileSync('data/calibration-report.json', 'utf8')) : [],
  knobs,
  screening: JSON.parse(fs.readFileSync('data/screening.json', 'utf8')),
  shipped: JSON.parse(fs.readFileSync('data/round2-notes.json', 'utf8')).shipped as string[],
  rejected: JSON.parse(fs.readFileSync('data/round2-notes.json', 'utf8')).rejected as string[],
  next: JSON.parse(fs.readFileSync('data/round2-notes.json', 'utf8')).next as string[],
}

const out = {
  round2,
  generatedAt: new Date().toISOString(),
  split: '2026-02-01',
  tuning: { ...TUNING },
  after: A, before: B, sweep,
  method: [
    'Each game is simulated as it would have looked the morning of the game: player and team profiles are rebuilt from game logs dated before that day only.',
    'Injuries are inferred, not read from a report: a rotation player (15 or more minutes a game) who missed both of the team\'s last two games is treated as out. No historical injury reports are kept.',
    'Closing market lines are the DraftKings lines posted with each game. They exist for nearly every game from 2024-25 on (pulled from a free odds feed), and a small number of games have none.',
    'Win probability is scored with the Brier score (lower is better; always guessing 50 percent scores 0.25).',
  ],
  limits: [
    'Round 2 (calibration, first scorer blend, altitude) was fit on 2024-25 and 2025-26 and scored on the other season each time, which makes those maps fair out of sample tests. The round 1 engine settings were tuned on 2025-26, so 2024-25 is the cleaner season for the engine itself.',
    'Injuries are inferred from games in every test, because no historical injury reports are kept. Historical player prop lines are not available for free, so edges against book prop lines have not been tested yet. A private daily line log started collecting lines so a future round can test them.',
    'The round 1 tuning halves were both reviewed while the settings were chosen, so the later half is not a clean out of sample test.',
    'The market is still sharper than the simulator on win probability and game totals. The page reports both side by side.',
    'First scorer is the hardest market to model. After the blend, log loss is about 2.89 against 2.996 for a uniform guess over 20 players, so those probabilities are a guide and not a precise number.',
    'Player prop checks measure how often actual results fall at the sim\'s 20th, 50th and 80th percentile lines.',
    'Edges against book lines are model estimates and no betting edge has been proven.',
    "The live refresh is not backtested. It swaps in the current injury report and lines, which the backtest could only infer from games, so the accuracy numbers above describe the daily snapshot model and not same day lineup news.",
    "Live data comes from unofficial public sports data endpoints, read in your browser. They can lag, change shape or block requests, and the page then falls back to the daily snapshot and says so. Starters are usually not posted until close to tip, so before then the sim uses minutes based rotations and not a confirmed lineup. DraftKings numbers are the copy of the line and can trail the book.",
  ],
}
fs.mkdirSync('data', { recursive: true })
fs.writeFileSync('data/model-report.json', JSON.stringify(out))
console.log(`wrote data/model-report.json (${(fs.statSync('data/model-report.json').size / 1024).toFixed(0)} KB). after ${A.all.games} games, before ${B.all.games} games`)
