/**
 * The NBA Model report shows several backtests side by side, each with its own game count. This lists them in one place, from the report file
 * itself, so a count is never shown without saying which study it belongs to and whether its games were used to tune what it scores.
 * Every number comes from public/data/model-report.json (built by scripts/backtest/report.ts from the shard files; nothing typed by hand).
 */
export type Sample = 'in sample' | 'out of sample' | 'mixed'
export interface Study { id: string; name: string; tag: string; games: number; range: string; sims?: number; sample: Sample; scope: string; where: string }

interface RepLike {
  split: string
  after: { tag: string; attempted: number; skipped: number; meta: { n: number }; all: { games: number; dateFrom: string; dateTo: string; withOdds: number }; tune: { games: number }; hold: { games: number } }
  round2?: { tag: string; sims: number; seasons: { season: number; games: number; withOdds: number }[]; bonus: { season: number; games: number } }
  formBlend?: { games: number; seasons: { season: number; name: string; n: number }[] }
}

const seasonName = (s: number) => `${s - 1}-${String(s).slice(2)}`
const ymdDash = (s: string) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : s)

export function reportStudies(d: RepLike): Study[] {
  const A = d.after.all, split = ymdDash(d.split)
  const out: Study[] = [{
    id: 'r1', name: 'Round 1: engine tuning backtest', tag: d.after.tag, games: A.games, range: `${A.dateFrom} to ${A.dateTo}`, sims: d.after.meta.n, sample: 'in sample',
    scope: `${A.games.toLocaleString()} games scored of ${d.after.attempted.toLocaleString()} tried (${d.after.skipped.toLocaleString()} skipped for too little history), ${A.withOdds.toLocaleString()} with a closing line. The engine settings were chosen on these games and both halves (${d.after.tune.games.toLocaleString()} before ${split}, ${d.after.hold.games.toLocaleString()} from ${split}) were looked at while choosing, so neither half is a clean out of sample test.`,
    where: 'The headline boxes, Who wins, Against the closing lines, What the tuning changed, Player props, First events and Every tuning run',
  }]
  const r2 = d.round2
  if (r2) {
    const full = r2.seasons.reduce((a, s) => a + s.games, 0)
    const first = r2.seasons[0]?.season
    const overlap = A.dateTo >= `${r2.bonus.season - 1}-09-01`
    out.push({
      id: 'r2', name: 'Round 2: calibration study', tag: r2.tag, games: full + r2.bonus.games,
      range: `${r2.seasons.map(s => seasonName(s.season)).join(' and ')} in full, plus the first ${r2.bonus.games} games of ${seasonName(r2.bonus.season)}`, sims: r2.sims, sample: 'mixed',
      scope: `${full.toLocaleString()} games over two full seasons plus ${r2.bonus.games} early ${seasonName(r2.bonus.season)} games. The calibration maps and the first scorer blend were fit on one full season and scored on the other (season folds), so those gains are out of sample. The engine settings from round 1 were tuned on ${first ? seasonName(first + 1) : 'the later season'}, so for the engine itself only ${first ? seasonName(first) : 'the earlier season'} is unseen. The ${seasonName(r2.bonus.season)} games were not used to fit the maps${overlap ? `, but they are also inside the round 1 date range, so they are not a clean holdout for the engine` : ''}.`,
      where: 'Accuracy round 2',
    })
  }
  const fb = d.formBlend
  if (fb) out.push({
    id: 'fb', name: 'Recent form and market blend', tag: 'formblend', games: fb.games, range: fb.seasons.map(s => `${s.name} (${s.n.toLocaleString()})`).join(', '), sample: 'out of sample',
    scope: `${fb.games.toLocaleString()} games with a full closing line (spread, total and moneyline); games missing any of the three are left out, which is why this count is a little below round 2. Weights are fit on the other seasons and scored on the held out one.`,
    where: 'Recent form and market blend',
  })
  return out
}
