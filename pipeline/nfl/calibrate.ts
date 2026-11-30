import { simulateGame } from '../../src/nfl/engine'
import type { NflLeague } from '../../src/nfl/types'
import { AsOf, before } from './league'
import type { Dataset } from './load'
import { neutralTeam } from './profiles'

export interface CalReport { target: Record<string, number>; sim: Record<string, number>; cal: NflLeague['cal'] }
const m = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s / a.length }

/** League targets measured over the same seasons the tables come from */
export function leagueTargets(ds: Dataset, asOf: AsOf) {
  const P = ds.plays.filter(p => before(p, asOf) && p.kind > 0)
  const G = new Set(P.map(p => p.gid)).size * 2
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
  const gm = ds.games.filter(g => g.type === 'REG' && typeof g.homeScore === 'number' && before(g, asOf))
  return {
    snaps: P.length / G, passYds: sum(P.filter(p => p.kind === 2).map(p => p.yds)) / G, rushYds: sum(P.filter(p => p.kind === 1).map(p => p.yds)) / G,
    ppg: sum(gm.map(g => g.homeScore + g.awayScore)) / gm.length / 2, homeMargin: sum(gm.map(g => g.homeScore - g.awayScore)) / gm.length,
    passAtt: P.filter(p => p.kind === 2 && !p.sack && !p.scramble).length / G, cmp: P.filter(p => p.comp).length / G, snapsLate: P.filter(p => p.qtr === 2 || p.qtr === 4).length / G, td: P.filter(p => p.td).length / G,
  }
}

export function calibrate(L: NflLeague, ds: Dataset, asOf: AsOf, n = 4000, rounds = 8): CalReport {
  const tg = leagueTargets(ds, asOf)
  let sim: Record<string, number> = {}
  for (let r = 0; r < rounds; r++) {
    const res = simulateGame({ id: 'cal', home: neutralTeam(L, 'H'), away: neutralTeam(L, 'A'), league: L, roof: 'outdoors', wind: 0, temp: 60, neutral: true }, n, 1234 + r)
    sim = {
      snaps: (m(res.g.snapH) + m(res.g.snapA)) / 2, passYds: m(res.g.pyd) / 2, rushYds: m(res.g.ryd) / 2, ppg: (m(res.home) + m(res.away)) / 2,
      homeMargin: m(res.home) - m(res.away), cmp: (m(res.stat[0][1]!) + m(res.stat[res.ids.findIndex((id, i) => i > 0 && res.teamOf[i] === 1)][1]!)) / 2, td: (m(res.g.tdH) + m(res.g.tdA)) / 2, snapsLate: (m(res.g.sq1) + m(res.g.sq3)) / 2 * 1, passAtt: (m(res.stat[0][0]!) + m(res.stat[res.ids.findIndex((id, i) => i > 0 && res.teamOf[i] === 1)][0]!)) / 2,
    }
    // sim.passYds above counts designed pass yards including sacks and scrambles, like the target
    L.cal.pace *= Math.pow(sim.snaps / tg.snaps, 1.0)
    L.cal.yc *= Math.pow(tg.passYds / sim.passYds, 0.9)
    L.cal.rush *= Math.pow(tg.rushYds / sim.rushYds, 0.9)
    L.cal.rz *= Math.pow(tg.td / sim.td, 1.0)
    L.cal.late *= Math.pow(sim.snapsLate / tg.snapsLate, 1.2)
  }
  L.cal = { pace: +L.cal.pace.toFixed(4), yc: +L.cal.yc.toFixed(4), rush: +L.cal.rush.toFixed(4), comp: 1, late: +L.cal.late.toFixed(4), rz: +L.cal.rz.toFixed(4) }
  return { target: tg, sim, cal: L.cal }
}
