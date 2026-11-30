/**
 * Basketball league switch. NBA and men's college basketball (CBB) share every page, the store, the profile build and the engine.
 * The browser sets the league from the route (/cbb is college) before the store mounts, and the data build sets it before baking.
 * The engine itself reads the league from each team profile, so a Web Worker needs no global.
 */
export type Hoops = 'NBA' | 'CBB'

export interface HoopsRules {
  league: Hoops
  /** ESPN path segment */
  espn: string
  /** Regulation seconds, the length of one regulation period, and how many there are */
  gameSec: number
  periodSec: number
  periods: number
  otSec: number
  /** Player minutes a team plays in regulation (five on the floor) */
  teamMin: number
  shotClock: number
  /** Personal fouls that foul a player out */
  foulOut: number
  /** Hard ceiling on one player's regulation minutes */
  maxMin: number
  /** Data folder under ./data, '' for the NBA */
  dataDir: string
  /** Route prefix: /nba or /cbb (Home, the all sports hub, is /) */
  route: string
  label: string
}

export const RULES: Record<Hoops, HoopsRules> = {
  NBA: { league: 'NBA', espn: 'nba', gameSec: 2880, periodSec: 720, periods: 4, otSec: 300, teamMin: 240, shotClock: 24, foulOut: 6, maxMin: 40, dataDir: '', route: '/nba', label: 'NBA' },
  CBB: { league: 'CBB', espn: 'mens-college-basketball', gameSec: 2400, periodSec: 1200, periods: 2, otSec: 300, teamMin: 200, shotClock: 30, foulOut: 5, maxMin: 38, dataDir: 'cbb/', route: '/cbb', label: 'CBB' },
}

let current: Hoops = 'NBA'
export const setHoops = (l: Hoops) => { current = l }
export const hoops = (): Hoops => current
export const rules = (l: Hoops = current): HoopsRules => RULES[l]
export const isCbb = () => current === 'CBB'
/** Prefixes an app path with the league's route: lp('/research') is /cbb/research in college */
export const lp = (path: string) => (RULES[current].route + (path === '/' && RULES[current].route ? '' : path)) || '/'
export const espnSiteBase = () => `https://site.api.espn.com/apis/site/v2/sports/basketball/${RULES[current].espn}`
export const espnWebBase = () => `https://site.web.api.espn.com/apis/common/v3/sports/basketball/${RULES[current].espn}`
