import { getGamelog, type GlRow } from './espn'
import type { NflSlateGame } from '../../src/nfl/bundle'
import type { NflProfiles } from './profiles'

export interface NflResearchPlayer { id: string; name: string; pos: string; team: string; opp: string; gameId: string; rows: GlRow[] }
export interface NflResearchBundle { builtAt: number; season: number; week: number; source: string; players: NflResearchPlayer[] }

const KEEP = ['completions', 'passingAttempts', 'passingYards', 'passingTouchdowns', 'interceptions', 'sacks', 'rushingAttempts', 'rushingYards', 'rushingTouchdowns', 'longRushing', 'receptions', 'receivingTargets', 'receivingYards', 'receivingTouchdowns', 'longReception', 'fieldGoalsMade', 'fieldGoalsAttempted', 'extraPointsMade', 'totalKickingPoints', 'totalTackles', 'soloTackles', 'stuffs', 'passesDefended']

/** Game logs from ESPN for every player in a sim lineup this week, this season and last. */
export async function buildNflResearch(games: NflSlateGame[], _P: NflProfiles, season: number, week: number): Promise<NflResearchBundle> {
  const players: NflResearchPlayer[] = []
  const seen = new Set<string>()
  for (const g of games) {
    for (const side of ['home', 'away'] as const) {
      const sim = side === 'home' ? g.homeSim : g.awaySim
      const opp = side === 'home' ? g.away.abbr : g.home.abbr
      // The twelve defenders with the biggest snap share (healthy, so already filtered)
      const defs = (sim.dp ?? []).slice(0, 12).map(d => ({ id: d.id, name: d.name, pos: d.g, generic: !!d.generic, gp: d.n > 0 ? 1 : 0 }))
      const list = [sim.qb, ...sim.rbs, ...sim.rec, sim.k, ...defs] as typeof sim.rec
      for (const p of list) {
        if (p.generic && p.gp === 0 && !/^\d+$/.test(p.id)) continue
        if (seen.has(p.id)) continue
        seen.add(p.id)
        const rows: GlRow[] = []
        for (const s of [season - 1, season]) rows.push(...(await getGamelog(p.id, s)))
        const slim = rows.map(r => ({ ...r, stats: Object.fromEntries(Object.entries(r.stats).filter(([k]) => KEEP.includes(k))) }))
        players.push({ id: p.id, name: p.name, pos: p.pos, team: side === 'home' ? g.home.abbr : g.away.abbr, opp, gameId: g.id, rows: slim })
      }
    }
  }
  return { builtAt: Date.now(), season, week, source: 'ESPN game logs', players }
}

/** Game logs for the twelve biggest snap share defenders of each team in the slate, for patching an existing research.json without rebuilding the offense */
export async function buildDefenseResearch(games: NflSlateGame[], season: number): Promise<NflResearchPlayer[]> {
  const out: NflResearchPlayer[] = []
  const seen = new Set<string>()
  for (const g of games) for (const side of ['home', 'away'] as const) {
    const sim = side === 'home' ? g.homeSim : g.awaySim
    const team = side === 'home' ? g.home.abbr : g.away.abbr, opp = side === 'home' ? g.away.abbr : g.home.abbr
    for (const d of (sim.dp ?? []).slice(0, 12)) {
      if (seen.has(d.id)) continue
      seen.add(d.id)
      const rows: GlRow[] = []
      for (const s of [season - 1, season]) rows.push(...(await getGamelog(d.id, s)))
      const slim = rows.map(r => ({ ...r, stats: Object.fromEntries(Object.entries(r.stats).filter(([k]) => KEEP.includes(k))) }))
      out.push({ id: d.id, name: d.name, pos: d.g, team, opp, gameId: g.id, rows: slim })
    }
  }
  return out
}

const DEF_POS: Record<string, string> = { DE: 'DL', DT: 'DL', NT: 'DL', DL: 'DL', EDGE: 'DL', LB: 'LB', OLB: 'LB', ILB: 'LB', MLB: 'LB', CB: 'CB', S: 'S', SS: 'S', FS: 'S', DB: 'CB' }

/**
 * Game logs for teams with no game on the baked slate (bye weeks), so Props and Research can still look them up.
 * Same shape as the slate players: QB, two RBs, four WRs, two TEs, the kicker and up to twelve defenders, picked from ESPN's depth chart.
 * They carry no opponent and no game id. The app labels them as a bye and never invents a line for them.
 */
export async function buildByeResearch(teams: { id?: string; abbr: string }[], playing: Set<string>, season: number, already: Set<string> = new Set()): Promise<NflResearchPlayer[]> {
  const { getDepth, getDefChart, getDefRoster } = await import('./espn')
  const out: NflResearchPlayer[] = []
  for (const t of teams) {
    if (!t.id || playing.has(t.abbr)) continue
    let off: { id: string; name: string; pos: string }[] = []
    let defs: { id: string; name: string; pos: string }[] = []
    try {
      const d = await getDepth(t.id)
      off = [...d.qb.slice(0, 1), ...d.rb.slice(0, 2), ...d.wr.slice(0, 4), ...d.te.slice(0, 2), ...d.k.slice(0, 1)]
    } catch { /* no depth chart: skip the offense */ }
    try {
      const [chart, roster] = await Promise.all([getDefChart(t.id), getDefRoster(t.id)])
      defs = roster.filter(r => chart.has(r.id) && DEF_POS[r.pos.toUpperCase()])
        .sort((a, b) => chart.get(a.id)!.rank - chart.get(b.id)!.rank)
        .slice(0, 12).map(r => ({ id: r.id, name: r.name, pos: DEF_POS[r.pos.toUpperCase()] }))
    } catch { /* no defense chart */ }
    for (const p of [...off, ...defs]) {
      if (already.has(p.id)) continue
      already.add(p.id)
      const rows: GlRow[] = []
      for (const s of [season - 1, season]) rows.push(...(await getGamelog(p.id, s)))
      if (!rows.length) continue
      const slim = rows.map(r => ({ ...r, stats: Object.fromEntries(Object.entries(r.stats).filter(([k]) => KEEP.includes(k))) }))
      out.push({ id: p.id, name: p.name, pos: p.pos, team: t.abbr, opp: '', gameId: '', rows: slim })
    }
  }
  return out
}
