/** One finished game, slimmed from an ESPN summary: the box score, the closing DraftKings line when ESPN has one, and the first 90 plays. Shared by the backtest and the daily bake. */
export interface SlimPlayer { id: string; name: string; pos: string; starter: boolean; dnp: boolean; min: number; pts: number; fgm: number; fga: number; tpm: number; tpa: number; ftm: number; fta: number; reb: number; ast: number; tov: number; stl: number; blk: number; oreb: number; dreb: number; pf: number }
export interface SlimGame {
  id: string; date: string; season: number; seasonType: number
  /** College: a neutral site game (no home court) */
  neutral?: boolean
  home: { abbr: string; id: string; score: number; q: number[] }
  away: { abbr: string; id: string; score: number; q: number[] }
  odds: { provider?: string; spreadHome: number; total: number; mlHome?: number; mlAway?: number } | null
  players: Record<string, SlimPlayer[]>
  plays: { t: string; tm: string; ids: string[]; sc: boolean; v: number; per: number; s: string; tx: string }[]
}
