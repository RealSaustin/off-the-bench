export type League = 'NBA' | 'NFL' | 'CBB'

/** Stat keys. NBA first; NFL keys are declared so the table and filters are ready for it. */
export type NbaStat = 'PTS' | 'REB' | 'AST' | 'PRA' | 'PR' | 'PA' | 'RA' | '3PM' | 'STL' | 'BLK' | 'STK' | 'TOV' | 'FP'
export type NflStat = 'PASS_YDS' | 'PASS_TD' | 'RUSH_YDS' | 'REC_YDS' | 'REC' | 'FP'
export type StatKey = NbaStat | NflStat

export interface PlayerProfile {
  id: string
  name: string
  pos: string
  number: number
  starter: boolean
  /** Target mean minutes in a regulation game */
  minutes: number
  /** Relative weight for being the ball handler on a possession */
  usage: number
  /** Non steal turnover chance per usage event */
  tov: number
  /** Share of this player's shot attempts that are threes */
  threeRate: number
  fg2: number
  fg3: number
  ft: number
  /** Chance a 2PT attempt draws a shooting foul */
  foulDraw: number
  /** Chance a made FG is assisted */
  assistedPct: number
  /** Per minute rates (on court minutes). Used as weights, and for steals and blocks as absolute rates. */
  astPM: number
  orebPM: number
  drebPM: number
  stlPM: number
  blkPM: number
  foulPM: number
  /** Live data only: ESPN athlete id, games behind the profile, and notes shown in the UI */
  espnId?: string
  gpCur?: number
  gpPrev?: number
  /** Minutes before any injury redistribution */
  baseMinutes?: number
  injuryStatus?: string
  note?: string
  /** Set when the user's availability override changed this player's minutes: capped minutes */
  overrideCap?: number
}

export interface UnavailablePlayer {
  id: string; name: string; status: string; note?: string
  /** 'override' when the user marked this player out, otherwise ESPN or the rotation logic */
  source?: 'override'
}

export type InjuryLevel = 'Out' | 'Doubtful' | 'Questionable' | 'Probable'

/** One line of ESPN's injury report, baked into the snapshot. */
export interface InjuryReport {
  id: string
  name: string
  pos?: string
  level: InjuryLevel
  /** ESPN's own status word: Out or Day-To-Day */
  espnStatus: string
  /** ESPN's short comment, shown on hover */
  comment: string
  part?: string
  returnDate?: string
  reported?: string
}

/** What the user can force for a player. Absent means Default. */
/** 'in' forces a player the injury report rules out (or who has not played this season) into the rotation. */
export type Availability = { mode: 'out' } | { mode: 'in' } | { mode: 'cap'; cap: number }

export interface TeamProfile {
  id: string
  league: League
  city: string
  name: string
  abbr: string
  color: string
  /** Possessions per 48 minutes */
  pace: number
  /** Multiplier on opponent FG%. Under 1 is a better defense. */
  defense: number
  players: PlayerProfile[]
  /** Live data only: players ruled out by injury, kept out of the sim and shown in the UI */
  unavailable?: UnavailablePlayer[]
  /** Live data only: ESPN's full injury report for this team */
  injuries?: InjuryReport[]
  /** Live data only: team level targets the rebound and assist scaling aims at, kept so profiles can be rebuilt in the browser */
  teamTargets?: { orebRate: number; astRatio: number }
  /** The healthy pre injury rotation with healthy minutes. The live refresh rebuilds `players` from it when injuries change. */
  rotation?: PlayerProfile[]
  /** Players with no games this season whose team has played, always listed as unavailable */
  absent?: UnavailablePlayer[]
  /** Profiles (healthy minutes, rates shrunk toward the league) for absent players, so the user can switch one In */
  reserve?: PlayerProfile[]
  /** Points per game margin over the league, blended from this season and last and shrunk toward zero. Feeds the engine's team strength nudge. */
  net?: number
  /** Last 10 games average margin minus the season average margin, in points. Only set when a form source is available. */
  form?: number
  /** CBB: ESPN poll rank, 1-25 when the team is ranked */
  rank?: number
  /** CBB: ESPN conference group id (23 is SEC, 7 is Big Ten) */
  conf?: string
}

export interface Game {
  id: string
  league: League
  homeId: string
  awayId: string
  /** ISO time */
  tipoff: string
  /** Home spread, negative means home is favored (e.g. -4.5) */
  spreadHome: number
  total: number
  mlHome: number
  mlAway: number
  status: 'prematch' | 'live'
  /** College: played at a neutral site, so neither team gets home court */
  neutral?: boolean
  /** Where spread, total and moneylines came from */
  lineSource?: 'espn' | 'sim' | 'demo'
  /** DraftKings via ESPN, set when ESPN provided a line. Updated by the live refresh. */
  dk?: DkLines
  /** Days of rest before this game (0 = played yesterday). Undefined when unknown. */
  restHome?: number
  restAway?: number
}

export interface BookLine {
  book: string
  /** Sportsbooks have two sided odds. DFS apps usually have a line only. */
  line: number
  /**
   * Sportsbooks only. DFS apps (PrizePicks, Underdog, Pick6) come back from The Odds API with one flat indicative price
   * on both sides, which is not a tradable two sided market, so it is never stored here and never de-vigged.
   */
  overOdds?: number
  underOdds?: number
  kind: 'sportsbook' | 'dfs'
  /** DFS only: payout multiplier reported by the API, 1 is the default */
  multiplier?: number | null
  /** When the source last updated this line, ISO */
  updated?: string
}

export interface PropMarket {
  id: string
  league: League
  gameId: string
  playerId: string
  playerName: string
  teamAbbr: string
  stat: StatKey
  /** The PrizePicks line */
  prizePicks: number
  /** All other sources */
  books: BookLine[]
  /** PrizePicks last update, ISO */
  updated?: string
  /** Live data only: false when no ESPN player could be matched to the name on the line */
  matched?: boolean
  /** Live data only: set when the matched player is ruled out */
  outStatus?: string
}

export const BOOK_ORDER = ['DraftKings', 'FanDuel', 'BetMGM', 'Caesars', 'Underdog', 'Pick6'] as const

export const STAT_LABEL: Record<string, string> = {
  PTS: 'Points', REB: 'Rebounds', AST: 'Assists', PRA: 'Pts+Rebs+Asts', PR: 'Pts+Rebs', PA: 'Pts+Asts', RA: 'Rebs+Asts',
  '3PM': '3-PT Made', STL: 'Steals', BLK: 'Blocks', STK: 'Blks+Stls', TOV: 'Turnovers', FP: 'Fantasy Score',
  PASS_YDS: 'Pass Yards', PASS_TD: 'Pass TDs', RUSH_YDS: 'Rush Yards', REC_YDS: 'Rec Yards', REC: 'Receptions',
}

export const LEAGUE_STATS: Record<League, StatKey[]> = {
  NBA: ['PTS', 'REB', 'AST', 'PRA', 'PR', 'PA', 'RA', '3PM', 'STL', 'BLK', 'STK', 'FP'],
  CBB: ['PTS', 'REB', 'AST', 'PRA', 'PR', 'PA', 'RA', '3PM', 'STL', 'BLK', 'STK', 'FP'],
  NFL: ['PASS_YDS', 'PASS_TD', 'RUSH_YDS', 'REC_YDS', 'REC', 'FP'],
}

/** DraftKings game lines as ESPN shows them. Spread is from the home side, negative means the home team is favored. */
export interface DkLines {
  spreadHome: number
  total: number
  mlHome?: number
  mlAway?: number
  /** American prices on each side when ESPN gives them */
  spreadHomePrice?: number
  spreadAwayPrice?: number
  overPrice?: number
  underPrice?: number
}
