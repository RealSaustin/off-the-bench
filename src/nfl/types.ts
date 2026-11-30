/**
 * NFL types shared by the data build (pipeline/nfl, scripts/nfl-*.ts) and the browser (src/nfl).
 * Multipliers are relative to the league, so 1 means average. Every tendency carries the sample behind it so the UI can show
 * what was measured and what was estimated.
 */
export type NflPos = 'QB' | 'RB' | 'WR' | 'TE' | 'K'
export type Quant = number[]

/** A split measured on charted plays, and the shrunk multiplier the sim uses. */
export interface Split {
  /** Charted plays (dropbacks for a QB, targets for a receiver, carries for a runner) behind the raw number */
  n: number
  /** Raw measured value (yards per dropback, yards per target ...) before shrinking */
  raw: number
  /** Shrunk multiplier relative to the player's own average, the number the sim applies. 1 means no effect. */
  mult: number
}
export interface Splits { man: Split; zone: Split; blitz: Split; clean: Split; press: Split; nopress: Split }

export interface NflPlayer {
  /** ESPN athlete id when known, else the nflverse gsis id */
  id: string
  gsis?: string
  name: string
  pos: NflPos
  number?: number
  /** Share of the team's pass targets (receivers) when he plays */
  tgt: number
  /** Share of the team's designed rushes */
  rush: number
  /** Share of team targets thrown inside the opponent 20 and of rushes inside the 5 */
  rzTgt: number
  glRush: number
  /** Catch rate and yards per catch relative to the league at his position, shrunk */
  catchMult: number
  ycMult: number
  /** Yards per carry relative to the league, shrunk */
  ypcMult: number
  /** QB only */
  compMult: number
  intMult: number
  sackMult: number
  scramMult: number
  /** QB designed rush share of team rushes and scramble multiplier */
  qbRush?: number
  /** Kicker field goal multiplier on the league make rate */
  fgMult?: number
  /** Coverage and pressure splits (QB: yards per dropback, receivers: yards per target) and target share by coverage for receivers */
  cov?: Splits
  tgtMan?: Split
  tgtZone?: Split
  /** Sample sizes shown in the UI: games, dropbacks, targets, carries behind the shares */
  gp: number
  nDb: number
  nTgt: number
  nCar: number
  status?: string
  injury?: string
  /** True when the profile is a generic stand in because the player has no charted history */
  generic?: boolean
}

/** Defensive position group the replay formation uses */
export type DefGroup = 'DL' | 'LB' | 'CB' | 'S'
/** Index into DefPlayer.r */
export const DR = { sack: 0, solRun: 1, astRun: 2, solPass: 3, astPass: 4, tfl: 5, int: 6, pd: 7, ff: 8 } as const
/**
 * One defender on a team's healthy roster. The sim does not play individual defenders. It allocates the engine's team level events (sacks,
 * tackles, interceptions, passes defended) to them in proportion to snap share times shrunk per snap rates measured on nflverse play by play.
 */
export interface DefPlayer {
  /** ESPN athlete id */
  id: string
  gsis?: string
  name: string
  /** ESPN position abbreviation, and the nflverse detail position when known (OLB, ILB, DE, DT, CB, S) */
  pos: string
  p2?: string
  g: DefGroup
  number?: number
  status?: string
  /** Expected share of the team's defensive snaps when healthy */
  sn: number
  /** Shrunk per snap rates, see DR: sacks, solo and assisted tackles on runs and on passes, tackles for loss, interceptions, passes defended, forced fumbles */
  r: number[]
  /** Weighted defensive snaps behind the rates (about 1 per snap seen, recent seasons weigh more). 0 when the player has no history. */
  n: number
  /** True when the player has no charted history and gets the position average */
  generic?: boolean
}
/** League facts used to turn team events into credited defenders. Measured on nflverse play by play. */
export interface DefCal {
  seasons: string
  /** P(solo only, two assists, solo plus assist, no tackle credit) by play type, split by whether the play was a touchdown */
  tk: Record<'run' | 'scram' | 'comp' | 'int', [number[], number[]]>
  /** P(a tackle for loss is credited) on a run for a loss, a completion for a loss, and a sack */
  tfl: { run: number; comp: number; sack: number }
  /** P(a pass defended is credited) on an incompletion, and P(a forced fumble is credited) on a lost fumble */
  pd: number
  ff: number
}

export interface DefTendency {
  /** Share of charted dropbacks in man coverage, zone coverage (the rest is not charted) */
  man: number
  zone: number
  /** Cover shells as share of charted dropbacks */
  shells: Record<string, number>
  /** Rushers 5 or more */
  blitz: number
  /** Share of dropbacks the charting marks as a pressure */
  press: number
  /** Share of runs against 8 or more in the box */
  heavy: number
  /** Charted dropbacks behind these numbers, and the seasons */
  n: number
  seasons: string
  /** Pressure proxy from this season's play by play: sacks plus QB hits per dropback, and its dropback count */
  proxy: number
  nProxy: number
}

export interface TeamSim {
  abbr: string
  /** Seconds of clock per play relative to the league in a normal game state */
  pace: number
  /** Logit shift on the league pass rate for this offense */
  passLogit: number
  /** Offense multipliers (QB, line and receivers together) and defense multipliers allowed */
  off: { comp: number; yc: number; int: number; sack: number; scram: number; rush: number; press: number }
  def: { comp: number; yc: number; int: number; sack: number; scram: number; rush: number; press: number }
  tend: DefTendency
  /** Games of 2025 and 2026 behind the multipliers */
  games: number
  qb: NflPlayer
  rbs: NflPlayer[]
  rec: NflPlayer[]
  k: NflPlayer
  /** Healthy defenders with their snap share and rates. Optional: without it the sim credits no individual defenders. */
  dp?: DefPlayer[]
  /** Last 5 games average margin minus the season average margin, in points. Used only when NFL_FORM.w is above 0. */
  form?: number
}

export interface NflLeague {
  asOf: string
  seasons: string
  /** Base rates measured over the league */
  man: number
  blitz: number
  press: number
  /** P(pressure | blitz) and P(pressure | no blitz) */
  pressGivenBlitz: number
  pressGivenNoBlitz: number
  sack: number
  scram: number
  comp: number
  int: number
  fumble: number
  compByPos: Record<'WR' | 'TE' | 'RB', number>
  /** Share of throws by target position */
  posMix: Record<'WR' | 'TE' | 'RB', number>
  /** Effect ratios on the same base rates, relative to the overall rate. [0] is the false side, [1] the true side. */
  covRatio: { man: Effect; zone: Effect }
  pressRatio: { press: Effect; clean: Effect }
  blitzRatio: { blitz: Effect; noBlitz: Effect }
  /** Quantile tables on a 110 point grid */
  q: {
    comp: Record<'WR' | 'TE' | 'RB', Quant>
    compYl: Quant[]
    rush: Quant
    rushYl: Quant[]
    qbRush: Quant
    scram: Quant
    sack: Quant
    punt: Quant
    kickStart: Quant
    dt: Quant[]
  }
  /** Chance a completion or a carry scores, by yard line from 1 to 20 */
  rzTd: { comp: number[]; rush: number[] }
  /** Pass rate tables */
  passT: number[]
  passOff: number[]
  /** Fourth down decision table: probabilities of punt, field goal, go, by cell */
  fourth: number[]
  /** Field goal try multiplier by yard line 0 to 60, relative to the fourth down cell. Optional: older data has none. */
  fgYl?: number[]
  /** Field goal make rate by distance bucket, and extra point */
  fg: number[]
  xp: number
  /** Penalties per snap, share on offense, mean yards, and share that give an automatic first down */
  pen: { rate: number; off: number; yOff: number; yDef: number; fd: number }
  /** Completion yards bucket edges by yards to goal */
  compYlRatio: number[]
  /** Wind and cold effects measured from play by play */
  wind: { passYds: number; comp: number; fg: number }
  /** Home field multiplier on offense efficiency, tuned in the backtest */
  hfa: number
  /** Calibration multipliers found by running neutral teams through the engine until league wide totals match the measured seasons */
  cal: { pace: number; yc: number; rush: number; comp: number; late: number; rz: number }
  /** Share of points that come as a PAT, two point attempt rate and success */
  twoPt: { rate: number; make: number }
  /** League mean yards per play numbers, used by the report */
  ref: { ppg: number; passRate: number; snaps: number }
  /** Defender credit tables. Optional: without it the sim credits no individual defenders. */
  dcal?: DefCal
}
export interface Effect { sack: number; scram: number; comp: number; yc: number; int: number }

export interface NflGameCtx {
  id: string
  home: TeamSim
  away: TeamSim
  league: NflLeague
  roof: 'dome' | 'outdoors' | 'retractable'
  wind: number
  temp: number
  /** Neutral site: no home field edge */
  neutral?: boolean
  /** Spread and total from the book, shown in the UI. Not used by the engine. */
  spreadHome?: number
  total?: number
  /** When 'cfb', calibration blends toward the market and skips NFL total shift and NFL prop bias. */
  sport?: 'nfl' | 'cfb'
}

/** Stat slots tracked per player in a sim. Order matters for the result arrays. */
export const STATS = ['att', 'cmp', 'pyds', 'ptd', 'int', 'sacks', 'ratt', 'ryds', 'rtd', 'tgt', 'rec', 'ryd', 'rectd', 'lrec', 'lrush', 'fgm', 'fga', 'xpm', 'pts', 'dsk', 'dtk', 'dsol', 'dtfl', 'dint', 'dpd'] as const
export type NflStatKey = typeof STATS[number]
export const SI: Record<NflStatKey, number> = Object.fromEntries(STATS.map((s, i) => [s, i])) as Record<NflStatKey, number>

export interface NflSimResult {
  n: number
  seed: number
  /** Player ids in index order, home first */
  ids: string[]
  teamOf: Uint8Array
  /** Final scores */
  home: Int16Array
  away: Int16Array
  /** Points by period per team: [home Q1..Q4, OT, away Q1..Q4, OT] flat as 10 arrays */
  per: Int16Array[]
  /** Overtime flag */
  ot: Uint8Array
  /** Player stat arrays: stat[player][STAT index] may be null when the position never earns the stat */
  stat: (Int16Array | null)[][]
  /** Scoring order: first scoring team (0 home, 1 away, 2 none), its type (0 TD, 1 FG, 2 safety or defensive), first and last TD scorer index (-1 none), team of first and last TD */
  firstTeam: Uint8Array
  firstType: Uint8Array
  lastTeam: Uint8Array
  firstTd: Int16Array
  lastTd: Int16Array
  firstTdTeam: Uint8Array
  /** Game level counts */
  g: Record<string, Int16Array>
}

export type NflPlayKind = 'run' | 'pass' | 'sack' | 'scram' | 'punt' | 'fg' | 'pen' | 'kneel'
/**
 * One line of the play by play the engine can write for a single simulated game. Field positions are yards to the opponent's goal line from the
 * offense's point of view (75 is its own 25, 1 is the one yard line). Times are elapsed game seconds, 0 to 3600 and on into overtime.
 * A 'start' line marks a new possession and carries the spot it starts from.
 */
export interface NflPlay {
  k: NflPlayKind | 'start'
  /** Team with the ball: 0 home, 1 away */
  o: 0 | 1
  /** 0 to 3 for the quarters, 4 for overtime */
  per: number
  e0: number
  e1: number
  down: number
  ytg: number
  yl: number
  /** Where the ball is after the play, on the same scale. Zero or less means the end zone. */
  yl2: number
  /** Yards gained (negative for a loss). For a punt, the net yards. */
  yds: number
  hs: number
  as: number
  who?: string
  tgt?: string
  cmp?: boolean
  int?: boolean
  fum?: boolean
  td?: boolean
  /** The defense scored (pick six, fumble or punt return) */
  dtd?: boolean
  fd?: boolean
  /** Failed fourth down try */
  tod?: boolean
  /** Tackled in his own end zone: two points to the defense, then the offense free kicks */
  saf?: boolean
  good?: boolean
  dist?: number
  /** Defenders credited on the play (names). Allocated from the team level result, see DefPlayer. */
  dsolo?: string
  dast?: string[]
  dsack?: string
  dtfl?: string
  dint?: string
  dpd?: string
  dff?: string
  conv?: 'xp' | 'xpx' | '2pt' | '2ptx'
  man?: boolean
  blitz?: boolean
  press?: boolean
  penOff?: boolean
  auto?: boolean
}
