import fs from 'node:fs'
import path from 'node:path'
import type { NflLeague } from '../../src/nfl/types'

export interface CfbRates {
  asOf: string
  seasons: string
  comp: number
  int: number
  sack: number
  ppg: number
  snaps: number
  passRate: number
  /** Home field advantage in points, from the ratings fit */
  hca: number
}

export function loadNflLeagueTemplate(): NflLeague {
  const p = path.resolve('public/data/nfl/league.json')
  const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as { league: NflLeague }
  return raw.league
}

/** Copy NFL play-calling, clock, FG and yard-distribution tables, then overlay CFB-measured base rates and scoring calibration. */
export function cfbLeagueFromNfl(nfl: NflLeague, rates: CfbRates): NflLeague {
  const L = JSON.parse(JSON.stringify(nfl)) as NflLeague
  delete L.dcal
  L.asOf = rates.asOf
  L.seasons = rates.seasons
  const cscale = (nfl.comp > 0 && rates.comp > 0) ? rates.comp / nfl.comp : 1
  for (const k of ['WR', 'TE', 'RB'] as const) L.compByPos[k] = +(nfl.compByPos[k] * cscale).toFixed(4)
  L.comp = rates.comp
  L.int = rates.int
  if (rates.sack > 0) L.sack = rates.sack
  const nflSnap = nfl.ref?.snaps || 61.3
  const nflPpg = nfl.ref?.ppg || 22.6
  const snapScale = rates.snaps > 0 ? rates.snaps / nflSnap : 1
  const ppgPerSnapNfl = nflPpg / nflSnap
  const ppgPerSnap = rates.snaps > 0 ? rates.ppg / rates.snaps : ppgPerSnapNfl
  const scoreScale = ppgPerSnapNfl > 0 ? ppgPerSnap / ppgPerSnapNfl : 1
  L.cal = {
    pace: +(nfl.cal.pace * snapScale).toFixed(4),
    yc: +(nfl.cal.yc * scoreScale).toFixed(4),
    rush: +(nfl.cal.rush * scoreScale).toFixed(4),
    comp: nfl.cal.comp,
    late: nfl.cal.late,
    rz: nfl.cal.rz,
  }
  // Engine comment: home field moves margin about 35 points per unit of the hf multiplier gap (2 * hfa).
  L.hfa = +((rates.hca || 2.8) / 70).toFixed(4)
  L.ref = { ppg: rates.ppg, passRate: rates.passRate, snaps: rates.snaps }
  L.twoPt = { rate: Math.max(nfl.twoPt.rate, 0.10), make: nfl.twoPt.make }
  return L
}
