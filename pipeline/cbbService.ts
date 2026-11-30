import { espnGet } from './espnClient'
import { parseScoreboard } from '../src/data/espnParse'
import { fitRatings, type RatedGame } from '../src/data/ratings'
import type { NbaTeamInfo } from '../src/data/nbaTeams'

/** Men's college basketball helpers for the data build and the backtest. Same polite cached ESPN client as the NBA build. */
const SITE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball'
const D = 86400e3

/** The Division I teams (ESPN group 50), about 360 */
export async function d1Teams(): Promise<NbaTeamInfo[]> {
  const r = await espnGet<any>(`${SITE}/teams?groups=50&limit=500`, 7 * D)
  const list = r.data?.sports?.[0]?.leagues?.[0]?.teams ?? []
  return list.map((x: any) => {
    const t = x.team
    return { espnId: String(t.id), abbr: String(t.abbreviation).toUpperCase(), city: String(t.location ?? t.shortDisplayName ?? ''), nick: String(t.name ?? ''), color: `#${t.color && t.color !== '000000' ? t.color : '3d3d3b'}`, name: String(t.displayName ?? '') }
  })
}

const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '')
export function* dayRange(a: string, b: string) {
  const s = Date.UTC(+a.slice(0, 4), +a.slice(4, 6) - 1, +a.slice(6, 8), 12), e = Date.UTC(+b.slice(0, 4), +b.slice(4, 6) - 1, +b.slice(6, 8), 12)
  for (let t = s; t <= e; t += D) yield ymd(new Date(t))
}

/** Final scores of every game with a D1 team between two dates. Past days are cached for a year. */
export async function results(from: string, to: string, todayYmd: string): Promise<(RatedGame & { date: string })[]> {
  const out: (RatedGame & { date: string })[] = []
  for (const day of dayRange(from, to)) {
    try {
      const r = await espnGet<any>(`${SITE}/scoreboard?dates=${day}&groups=50&limit=400`, day < todayYmd ? 365 * D : 30 * 60_000)
      for (const g of parseScoreboard(r.data)) if (g.status === 'post' && g.homeScore !== undefined) out.push({ date: day, home: g.homeId, away: g.awayId, hs: g.homeScore, as: g.awayScore ?? 0, neutral: g.neutral })
    } catch { /* a missing day just has no games */ }
  }
  return out
}

/** A team outside D1 plays a handful of D1 games a year. They are rated well below an average D1 team, not at zero. */
export const NON_D1 = -16
export function priorWithNonD1(games: RatedGame[], prior: Record<string, number>, d1: Set<string>): Record<string, number> {
  const p = { ...prior }
  for (const g of games) for (const id of [g.home, g.away]) if (!d1.has(id) && p[id] === undefined) p[id] = NON_D1
  return p
}

/**
 * Ratings chain: 2024-25 from scratch, 2025-26 with 2024-25 as its prior, then the current season with 2025-26 as its prior.
 * keep is the share of last season's rating carried over (transfers and graduation), priorGames how many games of weight it gets.
 */
export function chainRatings(seasons: RatedGame[][], d1: Set<string>, keep = 0.6, priorGames = 6): Record<string, number> {
  let prior: Record<string, number> = {}
  for (let i = 0; i < seasons.length; i++) {
    const g = seasons[i]
    const p0 = Object.fromEntries(Object.entries(prior).map(([k, v]) => [k, v * keep]))
    const p = priorWithNonD1(g, p0, d1)
    const fit = fitRatings(g, p, i === 0 ? 1 : priorGames)
    prior = fit.ratings
  }
  return prior
}
