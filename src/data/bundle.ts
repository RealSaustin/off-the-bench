import type { NbaTeamInfo } from './nbaTeams'
import type { Game, PropMarket, TeamProfile } from '../types'

/** What the daily data build writes into public/data/. The browser reads these from its own origin. The live refresh (src/live/) adds current ESPN data on top. */
export interface SlateBundle {
  builtAt: number
  /** First date on the slate, YYYYMMDD, US Eastern */
  date: string
  games: Game[]
  teams: TeamProfile[]
  warnings: string[]
  notes: string[]
  statsFetchedAt: number
  statsStale: boolean
  season: string
  espn: { requests: number; cacheHits: number; failures: number }
  /** College only: names, abbreviations and colors of the teams on the slate (there is no fixed list in the app) */
  teamInfo?: NbaTeamInfo[]
}

export interface ParseCounts { props: number; withPrizePicks: number; withoutPrizePicks: number; duplicateLines: number }

/** Optional. Only exists when a book lines snapshot was on disk at build time. */
export interface LinesBundle {
  fetchedAt: number
  props: PropMarket[]
  parse: ParseCounts
  markets: string[]
  outPlayers: { team: string; name: string; status: string }[]
}

export interface BuildMeta { builtAt: number; hasLines: boolean; hasReport: boolean; games: number; date: string }
