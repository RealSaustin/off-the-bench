import type { Game, PropMarket, StatKey, TeamProfile } from '../types'

export interface PropContext {
  teams: TeamProfile[]
  /** Simulated per game values of a stat. Demo data uses this to build a synthetic market. Live providers ignore it. */
  series(gameId: string, playerId: string, stat: StatKey): Float32Array | null
}

/** Where games, lines and odds come from. */
export interface OddsProvider {
  id: string
  label: string
  /** True means numbers are synthetic and the UI must say so everywhere. */
  isDemo: boolean
  getGames(): Promise<Game[]>
  getProps(games: Game[], ctx: PropContext): Promise<PropMarket[]>
}

/** Where team and player rate profiles come from. Feeds the simulator. */
export interface StatsProvider {
  id: string
  label: string
  isDemo: boolean
  getTeams(): Promise<TeamProfile[]>
}

export interface DataSourceInfo {
  odds: OddsProvider
  stats: StatsProvider
}
