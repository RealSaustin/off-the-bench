import type { SlimGame } from './slim'
import { VENUES, travelKm } from './venues'
import { posGroup, type PosGroup } from './espnProfiles'

/**
 * Game history features that the ESPN season totals cannot give: schedule load, home and away splits, how opponents score against
 * each team by position, who actually starts, and recent form. One ContextState holds one season. Feed it finished games in date order
 * with add(). Every read reflects only the games added so far, so the same code serves the backtest (no peeking) and the daily bake.
 */

const HOUR = 3600e3
/** Calendar day at the arena of the home team (arena local time, standard time), as a day number. */
export function localDay(g: Pick<SlimGame, 'date' | 'home'>): number {
  const tz = VENUES[g.home.abbr]?.tz ?? 0
  return Math.floor((Date.parse(g.date) - (5 - tz) * HOUR) / 86400e3)
}

export interface TeamGameLog { day: number; venue: string; home: boolean; pf: number; pa: number; opp: string; starters: string[] }
export interface Allowed { min: number; pts: number; reb: number; ast: number; tpm: number; fga: number; fgm: number; tpa: number; fta: number; tov: number; stl: number }
const zeroAllowed = (): Allowed => ({ min: 0, pts: 0, reb: 0, ast: 0, tpm: 0, fga: 0, fgm: 0, tpa: 0, fta: 0, tov: 0, stl: 0 })
const GROUPS: PosGroup[] = ['G', 'F', 'C']

export interface PlayerLog { day: number; min: number; pts: number; reb: number; ast: number; tpm: number; fga: number; fta: number; started: boolean }

export class ContextState {
  teams = new Map<string, TeamGameLog[]>()
  /** Per team: points for and against, split by venue */
  split = new Map<string, { h: { n: number; pf: number; pa: number }; a: { n: number; pf: number; pa: number } }>()
  league = { h: { n: 0, pf: 0, pa: 0 }, games: 0 }
  /** Per defending team and position group: what the players who faced it produced */
  allowed = new Map<string, Record<PosGroup, Allowed>>()
  leagueAllowed: Record<PosGroup, Allowed> = { G: zeroAllowed(), F: zeroAllowed(), C: zeroAllowed() }
  h2h = new Map<string, number[]>()
  players = new Map<string, PlayerLog[]>()
  gp = 0

  private sp(team: string) {
    let s = this.split.get(team)
    if (!s) { s = { h: { n: 0, pf: 0, pa: 0 }, a: { n: 0, pf: 0, pa: 0 } }; this.split.set(team, s) }
    return s
  }

  add(g: SlimGame): void {
    const day = localDay(g)
    const H = g.home.abbr, A = g.away.abbr
    const hp = g.players[H] ?? [], ap = g.players[A] ?? []
    const starters = (ps: typeof hp) => ps.filter(p => p.starter && !p.dnp && p.min > 0).map(p => p.id)
    const log = (t: string, home: boolean, pf: number, pa: number, opp: string, ps: typeof hp) => {
      const arr = this.teams.get(t) ?? []
      arr.push({ day, venue: H, home, pf, pa, opp, starters: starters(ps) })
      this.teams.set(t, arr)
    }
    log(H, true, g.home.score, g.away.score, A, hp)
    log(A, false, g.away.score, g.home.score, H, ap)
    const sh = this.sp(H).h, sa = this.sp(A).a
    sh.n++; sh.pf += g.home.score; sh.pa += g.away.score
    sa.n++; sa.pf += g.away.score; sa.pa += g.home.score
    this.league.h.n++; this.league.h.pf += g.home.score; this.league.h.pa += g.away.score; this.league.games++
    const key = [H, A].sort().join('~')
    const list = this.h2h.get(key) ?? []
    list.push(H < A ? g.home.score - g.away.score : g.away.score - g.home.score)
    this.h2h.set(key, list)
    // Position allowed: the players of one team count against the other
    for (const [ps, def] of [[hp, A], [ap, H]] as const) {
      const rec = this.allowed.get(def) ?? { G: zeroAllowed(), F: zeroAllowed(), C: zeroAllowed() }
      for (const p of ps) {
        if (p.dnp || p.min <= 0) continue
        const grp = posGroup(p.pos)
        for (const tgt of [rec[grp], this.leagueAllowed[grp]]) {
          tgt.min += p.min; tgt.pts += p.pts; tgt.reb += p.reb; tgt.ast += p.ast; tgt.tpm += p.tpm; tgt.fga += p.fga; tgt.fgm += p.fgm; tgt.tpa += p.tpa; tgt.fta += p.fta; tgt.tov += p.tov; tgt.stl += p.stl
        }
      }
      this.allowed.set(def, rec)
    }
    for (const p of [...hp, ...ap]) {
      if (p.dnp || p.min <= 0) continue
      const arr = this.players.get(p.id) ?? []
      arr.push({ day, min: p.min, pts: p.pts, reb: p.reb, ast: p.ast, tpm: p.tpm, fga: p.fga, fta: p.fta, started: p.starter })
      this.players.set(p.id, arr)
    }
    this.gp++
  }

  /** Days of rest before `day` (0 = played yesterday), undefined before the first game of the season. */
  rest(team: string, day: number): number | undefined {
    const a = this.teams.get(team)
    return a && a.length ? Math.max(0, day - a[a.length - 1].day - 1) : undefined
  }
  /** Games the team played in the 3 days before `day`: 2 means this is the third game in four nights. */
  recentLoad(team: string, day: number): number {
    const a = this.teams.get(team) ?? []
    let n = 0
    for (let i = a.length - 1; i >= 0 && day - a[i].day <= 3; i--) n++
    return n
  }
  /** Where the team played last, for the trip to this arena. */
  lastVenue(team: string): string | undefined { const a = this.teams.get(team); return a?.length ? a[a.length - 1].venue : undefined }
  travel(team: string, venue: string): { km: number; tz: number } {
    const last = this.lastVenue(team)
    if (!last) return { km: 0, tz: 0 }
    return { km: travelKm(last, venue), tz: (VENUES[venue]?.tz ?? 0) - (VENUES[last]?.tz ?? 0) }
  }

  gamesPlayed(team: string): number { return this.teams.get(team)?.length ?? 0 }
  /** Average margin of the last k games for a team. */
  recentMargin(team: string, k: number): { margin: number; n: number } {
    const a = this.teams.get(team) ?? []
    const s = a.slice(-k)
    return { margin: s.length ? s.reduce((x, y) => x + y.pf - y.pa, 0) / s.length : 0, n: s.length }
  }
  seasonMargin(team: string): { margin: number; n: number } {
    const a = this.teams.get(team) ?? []
    return { margin: a.length ? a.reduce((x, y) => x + y.pf - y.pa, 0) / a.length : 0, n: a.length }
  }

  /**
   * Home and away split of a team's scoring, as a deviation from what the team does overall, minus what the league's home teams
   * do. Shrunk toward zero with `k` pseudo games. Positive off means the team scores more at this venue than its own average.
   */
  venueSplit(team: string, home: boolean, k: number): { off: number; def: number; n: number } {
    const s = this.split.get(team)
    if (!s) return { off: 0, def: 0, n: 0 }
    const v = home ? s.h : s.a, o = home ? s.a : s.h
    const nAll = s.h.n + s.a.n
    if (!v.n || !nAll || !this.league.h.n) return { off: 0, def: 0, n: v.n }
    const allPf = (s.h.pf + s.a.pf) / nAll, allPa = (s.h.pa + s.a.pa) / nAll
    // League wide: how much more home teams score than away teams (and concede), per game
    const L = this.league.h
    const lgHomePf = L.pf / L.n, lgHomePa = L.pa / L.n
    const lgAll = (lgHomePf + lgHomePa) / 2
    const lgOff = home ? lgHomePf - lgAll : lgHomePa - lgAll
    const lgDef = home ? lgHomePa - lgAll : lgHomePf - lgAll
    void o
    const offDev = v.pf / v.n - allPf - lgOff
    const defDev = v.pa / v.n - allPa - lgDef
    const w = v.n / (v.n + k)
    return { off: offDev * w, def: defDev * w, n: v.n }
  }

  /** Margin of past meetings this season, from the home team's side, shrunk with `k` pseudo games. */
  headToHead(home: string, away: string, k: number): { margin: number; n: number } {
    const l = this.h2h.get([home, away].sort().join('~')) ?? []
    if (!l.length) return { margin: 0, n: 0 }
    const sign = home < away ? 1 : -1
    return { margin: (sign * l.reduce((x, y) => x + y, 0)) / (l.length + k), n: l.length }
  }

  /** How much more (or less) than the league each stat is produced against this defense by one position group. 1 means league average. Shrunk with `k` pseudo minutes. */
  allowedRel(def: string, grp: PosGroup, stat: 'pts' | 'reb' | 'ast' | 'tpm', k: number): { rel: number; min: number } {
    const a = this.allowed.get(def)?.[grp], L = this.leagueAllowed[grp]
    if (!a || a.min <= 0 || L.min <= 0 || L[stat] <= 0) return { rel: 1, min: 0 }
    const obs = (a[stat] / a.min) / (L[stat] / L.min)
    const w = a.min / (a.min + k)
    return { rel: 1 + (obs - 1) * w, min: a.min }
  }

  /** Share of the team's last `last` games this player started. */
  startShare(team: string, id: string, last = 10): { share: number; n: number } {
    const a = (this.teams.get(team) ?? []).slice(-last)
    if (!a.length) return { share: 0, n: 0 }
    return { share: a.filter(x => x.starters.includes(id)).length / a.length, n: a.length }
  }

  /** Recent games first. */
  recent(id: string, k: number): PlayerLog[] { return (this.players.get(id) ?? []).slice(-k).reverse() }
  seasonLog(id: string): PlayerLog[] { return this.players.get(id) ?? [] }
}

export { GROUPS }
