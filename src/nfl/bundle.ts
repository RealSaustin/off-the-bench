import type { NflLeague, TeamSim } from './types'
import type { TeamBench } from './lineup'

/** What the NFL data build writes into public/data/nfl/. The browser reads these from its own origin. */
export interface NflTeamInfo {
  id: string; abbr: string; name: string; short: string; logo: string; color: string; record?: string
  /** CFB: ESPN poll rank, 1-25 when the team is ranked */
  rank?: number
  /** CFB: ESPN conference group id (8 is SEC, 5 is Big Ten) */
  conf?: string
  /** CFB: true when the team is FBS */
  fbs?: boolean
}
export interface NflOdds {
  provider: string
  /** Home spread: negative when the home team is favored */
  spreadHome: number
  total: number
  mlHome?: number
  mlAway?: number
  spreadOddsHome?: number
  spreadOddsAway?: number
  overOdds?: number
  underOdds?: number
}
export interface NflInjury { team: 'home' | 'away'; id: string; name: string; pos: string; status: string; detail?: string; comment?: string }
export interface NflRosterRow { id: string; name: string; pos: string; status: string; slot: string; comment?: string }
export interface NflSlateGame {
  id: string
  kickoff: string
  status: string
  week: number
  home: NflTeamInfo
  away: NflTeamInfo
  venue: string
  roof: 'dome' | 'outdoors' | 'retractable'
  neutral: boolean
  weather: { temp: number; gust: number; wind: number; condition: string; precip: number } | null
  odds: NflOdds | null
  injuries: NflInjury[]
  /** Everyone on the depth chart who could play, with the status the build saw. The sim lineups use the healthy ones. */
  depth: { home: NflRosterRow[]; away: NflRosterRow[] }
  homeSim: TeamSim
  awaySim: TeamSim
  /** Profiles of players outside the default lineup (depth chart backups and anyone ruled out) for the In/Out switches */
  bench?: { home: TeamBench; away: TeamBench }
  notes: string[]
}
export interface NflSlateBundle {
  builtAt: number
  season: number
  week: number
  /** Every week on the slate: the current one and, when ESPN has it, the next */
  weeks?: number[]
  games: NflSlateGame[]
  warnings: string[]
  notes: string[]
  espn: { requests: number; cacheHits: number; failures: number }
  dataThrough: string
}
export interface NflLeagueBundle { league: NflLeague }
export interface NflMeta { builtAt: number; season: number; week: number; games: number; hasReport: boolean; hasResearch: boolean }
