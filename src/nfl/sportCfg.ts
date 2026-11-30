/**
 * Shared football-sim configuration. NFL and CFB share the engine, store and most pages.
 * Call setFb() before mounting NflStoreProvider (main.tsx does this from the route).
 */
export type FbSport = 'nfl' | 'cfb'

export interface FbCfg {
  sport: FbSport
  label: string
  long: string
  dataDir: string
  scoreboard: string
  weekQuery: (week: string) => string
  sims: number
  watchInjuries: boolean
  selKey: string
  defaultDay: boolean
  propLeague: 'NFL' | 'CFB'
  headshot: 'nfl' | 'college-football'
  footer: string
}

export const NFL_CFG: FbCfg = {
  sport: 'nfl',
  label: 'NFL',
  long: 'NFL',
  dataDir: 'nfl',
  scoreboard: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard',
  weekQuery: week => `seasontype=2&week=${week}`,
  sims: 10_000,
  watchInjuries: true,
  selKey: 'nflsel',
  defaultDay: true,
  propLeague: 'NFL',
  headshot: 'nfl',
  footer: 'Off the Bench NFL is a simulation and research tool. Probabilities and fair odds are model estimates, not betting advice. Play by play and charting come from nflverse (CC BY 4.0). Schedule, injuries, depth charts, weather and the DraftKings lines come from public sports data. Not affiliated with the NFL or any sportsbook. Must be 21+ where betting is legal.',
}

export const CFB_CFG: FbCfg = {
  sport: 'cfb',
  label: 'CFB',
  long: 'college football',
  dataDir: 'cfb',
  scoreboard: 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard',
  weekQuery: week => `groups=80&seasontype=2&week=${week}&limit=300`,
  sims: 5_000,
  watchInjuries: false,
  selKey: 'cfbsel',
  defaultDay: true,
  propLeague: 'CFB',
  headshot: 'college-football',
  footer: 'Off the Bench CFB is a simulation and research tool for FBS college football. Probabilities and fair odds are model estimates, not betting advice. Team and player rates come from box scores, opponent-adjusted; the play-by-play engine is shared with the NFL sim and uses college scoring and pace. DraftKings lines are shown when posted. Coverage, blitz and pressure charting is not available for college, so those tables stay at league average. Not affiliated with the NCAA or any sportsbook. Must be 21+ where betting is legal.',
}

let cur: FbCfg = NFL_CFG
export function setFb(c: FbCfg) { cur = c }
export function fb(): FbCfg { return cur }
