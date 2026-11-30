import { applyPickcenter, discoverFbsIds, getSummaryRaw, getWeekGames, type CfbEspnGame } from './espn'
import { parseBox, playedFinal, type CfbParsedGame } from './box'

const DAY = 86400_000

export async function fbsIdSet(seasons: number[] = [2025, 2026]): Promise<Set<string>> {
  return discoverFbsIds(seasons)
}

/** Load every completed FBS-scoreboard game in a season (regular season, and bowls when seasontype 3 is asked).
 *  `throughWeek` is exclusive: week 11 means weeks 1-10 only. Omit it to take the whole season. */
export async function loadSeason(season: number, fbsIds: Set<string>, opts: { throughWeek?: number; seasontypes?: number[]; log?: (s: string) => void } = {}): Promise<CfbParsedGame[]> {
  const log = opts.log ?? (() => {})
  const types = opts.seasontypes ?? (season < 2026 ? [2, 3] : [2])
  const out: CfbParsedGame[] = []
  for (const st of types) {
    const maxW = st === 2 ? 16 : 6
    for (let w = 1; w <= maxW; w++) {
      if (st === 2 && opts.throughWeek !== undefined && w >= opts.throughWeek) break
      let board: { games: CfbEspnGame[] }
      try {
        board = await getWeekGames({ week: w, season, seasontype: st, fbsIds })
      } catch (e) {
        log(`week ${season} T${st} W${w} scoreboard failed: ${(e as Error).message}`)
        continue
      }
      const finals = board.games.filter(playedFinal)
      if (!board.games.length) {
        if (st === 3 && w > 1) break
        continue
      }
      let ok = 0
      for (const g of finals) {
        try {
          const raw = await getSummaryRaw(g.id, 30 * DAY)
          applyPickcenter(g, raw)
          out.push(parseBox(g, raw))
          ok++
        } catch (e) {
          log(`summary ${g.id} (${g.away.abbr}@${g.home.abbr}) failed: ${(e as Error).message}`)
        }
      }
      log(`${season} T${st} W${w}: ${finals.length} finals, ${ok} boxes`)
    }
  }
  return out
}

export function asOfRows(all: CfbParsedGame[], season: number, week: number): CfbParsedGame[] {
  return all.filter(r => r.game.season < season || (r.game.season === season && r.game.week < week))
}
