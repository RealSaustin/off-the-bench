/** Index of each first event in GameState.first and GameSeries.first. A value of -1 means it did not happen. */
export const F = { TIP: 0, TEAM: 1, SCORER: 2, SCORER_TEAM: 3, SCORER_METHOD: 4, FG: 5, FG_TEAM: 6, FG_METHOD: 7, THREE: 8, THREE_TEAM: 9, REB: 10, REB_TEAM: 11, AST: 12, AST_TEAM: 13, FT: 14, FT_TEAM: 15 } as const
export const FIRST_LEN = 16
/** Score thresholds for the race to X markets */
export const RACE_TO = [10, 20, 30] as const

