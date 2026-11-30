/**
 * College team ratings. Raw point margins in college basketball mostly measure schedule: a mid major beating up on weak teams looks
 * as good as a power conference team. This fits margin = home court + rating(home) - rating(away) over every D1 game, by ridge
 * least squares, with each team pulled toward its prior (last season's rating, shrunk) by priorGames games of weight.
 * The result is points per game better than an average D1 team on a neutral floor.
 */
export interface RatedGame { home: string; away: string; hs: number; as: number; neutral?: boolean }

export function fitRatings(games: RatedGame[], prior: Record<string, number> = {}, priorGames = 4, opts: { hca?: number; iters?: number; cap?: number } = {}): { ratings: Record<string, number>; hca: number; games: Record<string, number> } {
  const cap = opts.cap ?? 30
  const r: Record<string, number> = {}
  const gp: Record<string, number> = {}
  for (const g of games) { gp[g.home] = (gp[g.home] ?? 0) + 1; gp[g.away] = (gp[g.away] ?? 0) + 1 }
  // Teams with a prior but no games yet keep their prior
  for (const id of new Set([...Object.keys(gp), ...Object.keys(prior)])) r[id] = prior[id] ?? 0
  let hca = opts.hca ?? 3
  const fixedHca = opts.hca !== undefined
  // Blowouts past cap points say little more about strength than a cap point win
  const m = (g: RatedGame) => Math.max(-cap, Math.min(cap, g.hs - g.as))
  for (let it = 0; it < (opts.iters ?? 60); it++) {
    const num: Record<string, number> = {}, den: Record<string, number> = {}
    for (const id of Object.keys(r)) { num[id] = priorGames * (prior[id] ?? 0); den[id] = priorGames }
    let hn = 0, hd = 0
    for (const g of games) {
      const h = g.neutral ? 0 : hca
      const mm = m(g)
      num[g.home] += mm - h + r[g.away]; den[g.home] += 1
      num[g.away] += -(mm - h) + r[g.home]; den[g.away] += 1
      if (!g.neutral) { hn += mm - (r[g.home] - r[g.away]); hd++ }
    }
    for (const id of Object.keys(r)) r[id] = num[id] / den[id]
    if (!fixedHca && hd > 50) hca = hn / hd
  }
  return { ratings: r, hca, games: gp }
}
