/** One game a player actually played, from ESPN's athlete game log. Every number is a box score count. */
export interface GameRow {
  eventId: number
  /** US Eastern calendar date as YYYYMMDD */
  date: number
  /** NBA seasons are named by the year they end: 2026-27 is 2027 */
  season: number
  /** Team the player played for in this game, and the opponent, as our team abbreviations */
  team: string
  opp: string
  home: boolean
  /** null when ESPN gave no result */
  win: boolean | null
  min: number
  pts: number
  reb: number
  ast: number
  tpm: number
  stl: number
  blk: number
  tov: number
  fga: number
  fta: number
}

export interface ResearchPlayer {
  id: string
  name: string
  /** Current team abbreviation (team of the latest game) */
  team: string
  pos: string
  number?: number
  /** Oldest game first */
  rows: GameRow[]
}

/** The compact form written to public/data/research.json. A row is the array form of GameRow, see packRow. */
export interface ResearchFile {
  builtAt: number
  curSeason: number
  prevSeason: number
  players: { id: string; name: string; team: string; pos: string; number?: number; rows: (number | string)[][] }[]
  notes: string[]
}

export const ROW_FIELDS = ['eventId', 'date', 'season', 'team', 'opp', 'home', 'win', 'min', 'pts', 'reb', 'ast', 'tpm', 'stl', 'blk', 'tov', 'fga', 'fta'] as const

export function packRow(r: GameRow): (number | string)[] {
  return [r.eventId, r.date, r.season, r.team, r.opp, r.home ? 1 : 0, r.win === null ? -1 : r.win ? 1 : 0, r.min, r.pts, r.reb, r.ast, r.tpm, r.stl, r.blk, r.tov, r.fga, r.fta]
}
export function unpackRow(a: (number | string)[]): GameRow {
  return {
    eventId: a[0] as number, date: a[1] as number, season: a[2] as number, team: a[3] as string, opp: a[4] as string, home: a[5] === 1, win: a[6] === -1 ? null : a[6] === 1,
    min: a[7] as number, pts: a[8] as number, reb: a[9] as number, ast: a[10] as number, tpm: a[11] as number, stl: a[12] as number, blk: a[13] as number, tov: a[14] as number, fga: a[15] as number, fta: a[16] as number,
  }
}
