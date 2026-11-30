import { pOver, pmfMean, type Pmf } from '../sim/pmf'
import { shownSideChance } from '../sim/calibration'
import { R_STATS, type ResFile, type RStat } from '../nfl/research'
import { disagrees, medianLine, espnHeadshot, pickRates, type AzMarket, type AzPick } from '../components/analyzer/types'
import type { RealLine } from '../odds/realOdds'
import { oppDefenseZAll, propsPredict, restBefore, ymdET, type PriorGame, type PropLeague, type PropsCtx } from '../propsModel/model'

export const FB_SHORT: Record<string, string> = {
  pyds: 'Pass yds', cmp: 'Cmp', att: 'Pass att', ptd: 'Pass TD', int: 'INT', ryds: 'Rush yds', ratt: 'Carries', lrush: 'Long rush', rec: 'Rec', ryd: 'Rec yds',
  lrec: 'Long rec', tgt: 'Targets', scrim: 'R+R yds', tds: 'TD', dtk: 'Tkl+Ast', dsol: 'Solo', dsk: 'Sacks', dtfl: 'TFL', dint: 'Def INT', dpd: 'PD', kpts: 'K pts',
}
export const fbMk = (s: RStat): AzMarket => ({ id: s.id, label: FB_SHORT[s.id] ?? s.label, name: s.label, step: s.step })
/** What the rail ranks for each position, with the recent average a player needs before the market is listed for him */
export const FB_RAIL: Record<string, [string, number][]> = {
  QB: [['pyds', 150], ['ptd', 0.8], ['ryds', 15]], RB: [['ryds', 20], ['scrim', 30], ['rec', 1.8], ['tds', 0.25]], WR: [['ryd', 25], ['rec', 2], ['tds', 0.2]], TE: [['ryd', 20], ['rec', 2], ['tds', 0.15]],
  LB: [['dtk', 3]], S: [['dtk', 3]], CB: [['dtk', 2.5]], DL: [['dtk', 2]], K: [['kpts', 5]],
}
export const FB_RAIL_IDS = ['pyds', 'ptd', 'ryds', 'scrim', 'ryd', 'rec', 'tds', 'dtk', 'kpts']
const whenMemo = new Map<string, string>()
export const fbWhen = (iso: string) => { let v = whenMemo.get(iso); if (v === undefined) { v = new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); whenMemo.set(iso, v) } return v }
export const fbStat = (id: string) => R_STATS.find(x => x.id === id)!
export const fbPrior = (rows: ResFile['players'][0]['rows'], R: RStat): PriorGame[] => rows.map(r => ({
  value: R.value(r), home: r.home, opp: r.opp, date: ymdET(Date.parse(r.date)), min: r.stats?.snaps ?? r.stats?.offensiveSnaps ?? 0, season: r.season,
}))

export function fbDefZ(res: ResFile): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>()
  for (const R of R_STATS) {
    const allowed: { opp: string; value: number }[] = []
    for (const pl of res.players) { if (!R.pos.includes(pl.pos)) continue; for (const r of pl.rows) allowed.push({ opp: r.opp, value: R.value(r) }) }
    out.set(R.id, oppDefenseZAll(allowed))
  }
  return out
}
export function fbTeamDates(res: ResFile): Map<string, number[]> {
  const m = new Map<string, number[]>()
  for (const pl of res.players) for (const r of pl.rows) { const a = m.get(pl.team) ?? []; a.push(ymdET(Date.parse(r.date))); m.set(pl.team, a) }
  return m
}

export interface FbRailGame { id: string; kickoff: string; home: { abbr: string }; away: { abbr: string } }
export interface FbRailInput {
  league: PropLeague
  headshot: string
  res: ResFile
  games: FbRailGame[]
  simOf(gameId: string, playerId: string): { stats: Record<string, Pmf | undefined>; status?: string } | undefined
  teamColor(g: FbRailGame, team: string): string
  lineOf?(playerId: string, statId: string): number | null
  /** Real market line for this game, player and market */
  realOf?(gameId: string, playerId: string, statId: string): RealLine | undefined
  defZ: Map<string, Map<string, number>>
  teamDates: Map<string, number[]>
  ctxOf?(g: FbRailGame, playerId: string, statId: string, opp: string, team: string): PropsCtx | undefined
}

/** Every football rail pick for these games, unranked. Used by the Props page and the daily track record. */
export function fbRailPicks(o: FbRailInput): AzPick[] {
  const byTeam = new Map<string, FbRailGame>()
  for (const g of o.games) { byTeam.set(g.home.abbr, g); byTeam.set(g.away.abbr, g) }
  const out: AzPick[] = []
  for (const p of o.res.players) {
    const g = byTeam.get(p.team)
    if (!g) continue
    const sp = o.simOf(g.id, p.id)
    if (!sp) continue
    const home = g.home.abbr === p.team
    for (const [id, minAvg] of FB_RAIL[p.pos] ?? []) {
      const R = fbStat(id)
      const vals = p.rows.slice(-10).map(R.value)
      if (vals.length < 3 || !R.sim) continue
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length
      const pmf = sp.stats[R.sim]
      if (avg < minAvg || !pmf) continue
      const simMean = pmfMean(pmf)
      // the sim has to give him a real role this week (logs carry no snap counts)
      if (simMean < minAvg / 2) continue
      const saved = o.lineOf?.(p.id, id) ?? null
      const real = o.realOf?.(g.id, p.id, id)
      const line = saved ?? real?.line ?? medianLine(vals)
      const po = pOver(pmf, line)
      const flag = disagrees(simMean, avg, minAvg / 2) ? `Sim and history disagree (sim ${simMean.toFixed(1)}, L10 ${avg.toFixed(1)}). Check snaps, role and injuries.` : undefined
      const sd = po >= 0.5 ? 'over' : 'under'
      const l10 = { hit: vals.filter(v => (sd === 'over' ? v > line : v < line)).length, n: vals.length }
      const opp = home ? g.away.abbr : g.home.abbr
      const tonight = ymdET(Date.parse(g.kickoff))
      const pred = propsPredict({ league: o.league, market: id, line, home, opp, prior: fbPrior(p.rows, R), restDays: restBefore(tonight, o.teamDates.get(p.team) ?? []), oppZ: o.defZ.get(id)?.get(opp) ?? 0, curSeason: o.res.season, ctx: o.ctxOf?.(g, p.id, id, opp, p.team) })
      out.push({
        key: `${g.id}.${p.id}.${id}`, playerId: p.id, name: p.name, team: p.team, teamColor: o.teamColor(g, p.team), pos: p.pos, status: sp.status,
        gameId: g.id, opp, home, when: fbWhen(g.kickoff), headshot: espnHeadshot(o.headshot as 'nfl', p.id), market: fbMk(R), line, lineSrc: saved !== null ? 'user' : real ? 'real' : 'avg', real, side: sd, simMean, avg, flag,
        simP: shownSideChance(o.league, R.sim, sd, sd === 'over' ? po : 1 - po, 0, l10.hit, l10.n), l10, recent: vals,
        propsP: pred.ok ? (sd === 'over' ? pred.pOver : pred.pUnder) : undefined,
        propsConf: pred.ok ? pred.confidence : undefined,
        ...pickRates(p.rows.map(r => ({ v: R.value(r), opp: r.opp, home: r.home, season: r.season })), line, sd, opp, home, o.res.season),
      })
    }
  }
  return out
}
