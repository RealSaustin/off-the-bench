import type { BookLine, Game, PlayerProfile, PropMarket, StatKey, TeamProfile } from '../types'
import { matchName } from './names'
import { teamByName } from './nbaTeams'

/**
 * Parser for The Odds API v4 event odds. Pure functions, no network. The server (server/oddsService.ts) does the
 * fetching and holds the key. The browser only ever sees the cached JSON from /api/live/odds.
 *
 * About DFS prices. For prizepicks, underdog and pick6 the API returns the same indicative price on Over and Under
 * (for example -137 on both). -137 is exactly the break-even of a 2 pick Power Play at 3x (57.7%), so it is a
 * placeholder, not a market. These prices are never used as probabilities and never de-vigged. Only the line is used.
 */

export const MARKET_TO_STAT: Record<string, StatKey> = {
  player_points: 'PTS',
  player_rebounds: 'REB',
  player_assists: 'AST',
  player_points_rebounds_assists: 'PRA',
  player_points_rebounds: 'PR',
  player_points_assists: 'PA',
  player_rebounds_assists: 'RA',
  player_threes: '3PM',
  player_steals: 'STL',
  player_blocks: 'BLK',
  player_blocks_steals: 'STK',
  player_turnovers: 'TOV',
  player_fantasy_points: 'FP',
}

/** The Odds API bookmaker keys for DFS apps. The real Pick6 key is `pick6`. */
export const DFS_BOOKS: Record<string, string> = {
  prizepicks: 'PrizePicks', underdog: 'Underdog', pick6: 'Pick6', sleeper: 'Sleeper', dabble_us_dfs: 'Dabble',
}
const SPORTSBOOKS: Record<string, string> = { draftkings: 'DraftKings', fanduel: 'FanDuel', betmgm: 'BetMGM', williamhill_us: 'Caesars', caesars: 'Caesars' }

export interface ApiOutcome { name: string; description?: string; price?: number; point?: number; multiplier?: number | null }
export interface ApiBookmaker { key: string; title: string; last_update?: string; markets: { key: string; last_update?: string; outcomes: ApiOutcome[] }[] }
export interface ApiEvent { id: string; commence_time: string; home_team: string; away_team: string }
export interface ApiEventOdds extends ApiEvent { bookmakers: ApiBookmaker[] }

export interface RawProp {
  name: string
  stat: StatKey
  prizePicks?: { line: number; updated?: string }
  books: BookLine[]
}

export interface ParseStats { props: number; withPrizePicks: number; withoutPrizePicks: number; duplicateLines: number }

/** Median of a sorted list, taking the upper middle when there are two. */
const pickMiddle = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

export function parseEventOdds(ev: ApiEventOdds): { props: RawProp[]; stats: ParseStats } {
  const acc = new Map<string, RawProp>()
  let duplicateLines = 0
  for (const bk of ev.bookmakers ?? []) {
    const isDfs = bk.key in DFS_BOOKS
    const bookName = isDfs ? DFS_BOOKS[bk.key] : SPORTSBOOKS[bk.key]
    if (!bookName) continue
    for (const mk of bk.markets ?? []) {
      // PrizePicks demons and goblins arrive under *_alternate markets. They are a different payout, so they are skipped.
      const stat = MARKET_TO_STAT[mk.key]
      if (!stat) continue
      type PlayerAcc = { points: Set<number>; over: Map<number, ApiOutcome>; under: Map<number, ApiOutcome>; mult?: number | null }
      const byPlayer = new Map<string, PlayerAcc>()
      for (const o of mk.outcomes ?? []) {
        if (!o.description || typeof o.point !== 'number') continue
        const cur: PlayerAcc = byPlayer.get(o.description) ?? { points: new Set<number>(), over: new Map(), under: new Map() }
        cur.points.add(o.point)
        if (o.name === 'Over') cur.over.set(o.point, o); else if (o.name === 'Under') cur.under.set(o.point, o)
        if (o.multiplier !== undefined) cur.mult = o.multiplier
        byPlayer.set(o.description, cur)
      }
      for (const [name, v] of byPlayer) {
        const pts = [...v.points]
        if (pts.length > 1) duplicateLines++
        const line = pickMiddle(pts)
        const key = `${name}|${stat}`
        const p = acc.get(key) ?? { name, stat, books: [] }
        const updated = mk.last_update ?? bk.last_update
        if (bk.key === 'prizepicks') p.prizePicks = { line, updated }
        else if (isDfs) p.books.push({ book: bookName, line, kind: 'dfs', multiplier: v.mult ?? null, updated })
        else p.books.push({ book: bookName, line, kind: 'sportsbook', overOdds: v.over.get(line)?.price, underOdds: v.under.get(line)?.price, updated })
        acc.set(key, p)
      }
    }
  }
  const props = [...acc.values()]
  const withPP = props.filter(p => p.prizePicks).length
  return { props, stats: { props: props.length, withPrizePicks: withPP, withoutPrizePicks: props.length - withPP, duplicateLines } }
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Attach profiles from the simulator. Players that are ruled out are flagged and have no simulation. */
export function toPropMarkets(raw: RawProp[], game: Game, home: TeamProfile | undefined, away: TeamProfile | undefined): PropMarket[] {
  const cands: { name: string; value: { team: TeamProfile; player?: PlayerProfile; out?: string; id: string } }[] = []
  for (const t of [home, away]) {
    if (!t) continue
    for (const p of t.players) cands.push({ name: p.name, value: { team: t, player: p, id: p.id } })
    for (const u of t.unavailable ?? []) cands.push({ name: u.name, value: { team: t, out: u.status, id: u.id } })
  }
  const out: PropMarket[] = []
  for (const r of raw) {
    if (!r.prizePicks) continue
    const m = matchName(r.name, cands)
    const playerId = m?.id ?? `x-${slug(r.name)}`
    out.push({
      id: `${game.id}:${playerId}:${r.stat}`,
      league: 'NBA', gameId: game.id, playerId, playerName: r.name, teamAbbr: m?.team.abbr ?? '',
      stat: r.stat, prizePicks: r.prizePicks.line, books: r.books, updated: r.prizePicks.updated,
      matched: Boolean(m?.player), outStatus: m?.out,
    })
  }
  return out
}

export function eventToGame(e: ApiEvent): Game | null {
  const h = teamByName(e.home_team), a = teamByName(e.away_team)
  if (!h || !a) return null
  return {
    id: e.id, league: 'NBA', homeId: h.abbr, awayId: a.abbr, tipoff: e.commence_time,
    spreadHome: 0, total: 0, mlHome: 0, mlAway: 0, status: new Date(e.commence_time).getTime() < Date.now() ? 'live' : 'prematch',
  }
}
