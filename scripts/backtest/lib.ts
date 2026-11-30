import { espnWebBase, isCbb } from '../../src/league'
/* Backtest core. Replays the 2025-26 regular season (and the start of 2026-27) from ESPN box scores that were cached by fetch.mjs.
   For each game the profile inputs are rebuilt using only information from before that game's date, the same buildTeamProfiles
   the app uses, then the game is simulated and compared with what happened and with the DraftKings closing line. */
import fs from 'node:fs'
import path from 'node:path'
import { espnGet } from '../../pipeline/espnClient'
import { buildTeamProfiles, type BuildInput } from '../../src/data/espnProfiles'
import { parseByAthlete, parseByTeam, type AthleteRow, type Counts, type GameLogRow, type InjuryEntry, type RosterEntry, type TeamRow } from '../../src/data/espnParse'
import { teamById } from '../../src/data/nbaTeams'
import { simulateMany } from '../../src/sim/engine'
import { pOver, pmfQuantile, pmfMean, pEq, type Pmf } from '../../src/sim/pmf'
import type { Game } from '../../src/types'

// BT_SPORT=cbb (with setHoops('CBB') in the caller) reads the college cache and college ESPN endpoints
const DIR = path.resolve(process.env.BT_SPORT === 'cbb' ? '.cache/backtest-cbb' : '.cache/backtest')
const webUrl = () => espnWebBase()
const D = 86400e3

export type { SlimPlayer, SlimGame } from '../../src/data/slim'
import type { SlimGame, SlimPlayer } from '../../src/data/slim'

export interface GameIndexRow { id: string; date: string; season: number }
/** Index of the cached regular season games in date order. Rebuilt when a game file is newer than the index. */
export function loadIndex(): GameIndexRow[] {
  const idxFile = path.join(DIR, 'index.json')
  const files = fs.readdirSync(DIR).filter(f => f.startsWith('game-'))
  let stale = !fs.existsSync(idxFile)
  if (!stale) {
    const t = fs.statSync(idxFile).mtimeMs
    stale = files.some(f => fs.statSync(path.join(DIR, f)).mtimeMs > t)
  }
  if (!stale) return JSON.parse(fs.readFileSync(idxFile, 'utf8'))
  const rows: GameIndexRow[] = []
  for (const f of files) {
    const g = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')) as SlimGame
    if (g.seasonType && g.seasonType !== 2) continue
    if (!g.players[g.home.abbr] || !g.players[g.away.abbr]) continue
    rows.push({ id: g.id, date: g.date, season: g.season })
  }
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1))
  fs.writeFileSync(idxFile + '.tmp', JSON.stringify(rows)); fs.renameSync(idxFile + '.tmp', idxFile)
  return rows
}
export const readGame = (id: string): SlimGame => JSON.parse(fs.readFileSync(path.join(DIR, `game-${id}.json`), 'utf8')) as SlimGame
/** Kept for small scripts: every game in memory. The backtest shards stream with loadIndex and readGame instead. */
export function loadGames(): SlimGame[] { return loadIndex().map(r => readGame(r.id)) }

async function athletes(season: number): Promise<AthleteRow[]> {
  const rows: AthleteRow[] = []
  for (let page = 1; page <= (isCbb() ? 40 : 6); page++) {
    const url = `${webUrl()}/statistics/byathlete?region=us&lang=en&contentorigin=espn&isqualified=false&limit=300&sort=offensive.avgPoints%3Adesc&season=${season}&seasontype=2&page=${page}`
    const r = await espnGet<any>(url, 3650 * D)
    rows.push(...parseByAthlete(r.data))
    if (page >= (r.data?.pagination?.pages ?? 1)) break
  }
  return rows
}
export async function loadPrior(season: number): Promise<{ prev: AthleteRow[]; teamPrev: TeamRow[] }> {
  const prev = await athletes(season - 1)
  const tu = (page: number) => `${webUrl()}/statistics/byteam?region=us&lang=en&contentorigin=espn&sort=offensive.avgPoints%3Adesc&season=${season - 1}&seasontype=2&limit=${isCbb() ? 400 : 50}${page > 1 ? `&page=${page}` : ''}`
  const t = await espnGet<any>(tu(1), 3650 * D)
  const teamPrev = parseByTeam(t.data)
  if (isCbb()) for (let page = 2; page <= Math.min(3, t.data?.pagination?.pages ?? 1); page++) teamPrev.push(...parseByTeam((await espnGet<any>(tu(page), 3650 * D)).data))
  return { prev, teamPrev }
}

const zero = (): Counts => ({ pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, ast: 0, tov: 0, reb: 0, stl: 0, blk: 0, pf: 0 })
const TEAM_KEYS = ['pointsDifferential', 'fieldGoalsAttempted', 'freeThrowsAttempted', 'offensiveRebounds', 'turnovers', 'fieldGoalsMade', 'threePointFieldGoalsMade', 'rebounds', 'assists'] as const
const zt = () => Object.fromEntries(TEAM_KEYS.map(k => [k, 0])) as Record<string, number>

interface PState { id: string; name: string; pos: string; team: string; gp: number; min: number; c: Counts }
interface TState { id: string; abbr: string; gp: number; own: Record<string, number>; opp: Record<string, number>; lastDate: string | null; games: { date: string; ids: Set<string> }[] }

/** Running totals for one season, updated game by game in date order. Reads only reflect games before the date asked for. */
export class SeasonState {
  players = new Map<string, PState>()
  teams = new Map<string, TState>()
  recent = new Map<string, GameLogRow[]>()
  rosterSeen = new Map<string, Map<string, RosterEntry>>()
  /** Final margin of every game so far, per team, in date order */
  margins = new Map<string, number[]>()
  /** Every played game's PTS, REB, AST, 3PM per player, oldest first (for L10 median test lines) */
  logs = new Map<string, number[][]>()
  constructor(public season: number) {}

  team(id: string, abbr: string): TState {
    let t = this.teams.get(id)
    if (!t) { t = { id, abbr, gp: 0, own: zt(), opp: zt(), lastDate: null, games: [] }; this.teams.set(id, t) }
    return t
  }

  add(g: SlimGame): void {
    const sums: Record<string, Record<string, number>> = {}
    for (const side of [g.home, g.away]) {
      const t = this.team(side.id, side.abbr)
      const s = zt()
      const ids = new Set<string>()
      for (const p of g.players[side.abbr]) {
        if (p.dnp || p.min <= 0) continue
        ids.add(p.id)
        let ps = this.players.get(p.id)
        if (!ps) { ps = { id: p.id, name: p.name, pos: p.pos, team: side.id, gp: 0, min: 0, c: zero() }; this.players.set(p.id, ps) }
        ps.team = side.id; ps.gp++; ps.min += p.min
        ps.c.pts += p.pts; ps.c.fgm += p.fgm; ps.c.fga += p.fga; ps.c.tpm += p.tpm; ps.c.tpa += p.tpa; ps.c.ftm += p.ftm; ps.c.fta += p.fta
        ps.c.ast += p.ast; ps.c.tov += p.tov; ps.c.reb += p.reb; ps.c.stl += p.stl; ps.c.blk += p.blk; ps.c.pf += p.pf
        s.fieldGoalsAttempted += p.fga; s.freeThrowsAttempted += p.fta; s.offensiveRebounds += p.oreb; s.turnovers += p.tov
        s.fieldGoalsMade += p.fgm; s.threePointFieldGoalsMade += p.tpm; s.rebounds += p.reb; s.assists += p.ast
        ;(this.logs.get(p.id) ?? this.logs.set(p.id, []).get(p.id)!).push([p.pts, p.reb, p.ast, p.tpm])
        const log = this.recent.get(p.id) ?? []
        log.unshift({ eventId: g.id, date: g.date, min: p.min, pts: p.pts, reb: p.reb, ast: p.ast })
        this.recent.set(p.id, log)
        const rs = this.rosterSeen.get(side.id) ?? new Map<string, RosterEntry>()
        rs.set(p.id, { id: p.id, name: p.name, pos: p.pos, jersey: 0, status: 'active' })
        this.rosterSeen.set(side.id, rs)
      }
      sums[side.id] = s
      t.games.push({ date: g.date, ids })
    }
    for (const [a, b] of [[g.home, g.away], [g.away, g.home]] as const) {
      const t = this.team(a.id, a.abbr)
      t.gp++; t.lastDate = g.date
      ;(this.margins.get(a.id) ?? this.margins.set(a.id, []).get(a.id)!).push(a.score - b.score)
      for (const k of TEAM_KEYS) { t.own[k] += sums[a.id][k]; t.opp[k] += sums[b.id][k] }
      t.own.pointsDifferential += a.score - b.score
    }
  }

  athleteRows(): AthleteRow[] {
    return [...this.players.values()].map(p => ({ id: p.id, name: p.name, teamId: p.team, pos: p.pos, gp: p.gp, min: p.min, c: p.c }))
  }
  teamRows(): TeamRow[] {
    return [...this.teams.values()].map(t => ({ id: t.id, abbr: t.abbr, gp: t.gp, own: t.own, opp: t.opp }))
  }
}

/** Last 10 games average margin minus season average margin (zero until a team has played more than 10 games) */
export function formOf(state: SeasonState, teamId: string, last = 10): number {
  const m = state.margins.get(teamId) ?? []
  if (m.length <= last) return 0
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
  return avg(m.slice(-last)) - avg(m)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b.slice(0, 10) + 'T12:00:00Z') - Date.parse(a.slice(0, 10) + 'T12:00:00Z')) / D)
}

export type InjuryMode = 'none' | 'inferred' | 'oracle'

/** Players who played earlier this season, averaged 15 or more minutes, and missed both of the team's last two games. Stands in for the injury report, which ESPN does not keep. */
function inferInjuries(state: SeasonState, teamId: string, g: SlimGame, mode: InjuryMode): InjuryEntry[] {
  if (mode === 'none') return []
  const t = state.teams.get(teamId)
  const abbr = teamId === g.home.id ? g.home.abbr : g.away.abbr
  const out: InjuryEntry[] = []
  const mk = (p: { id: string; name: string }): InjuryEntry => ({ athleteId: p.id, name: p.name, status: 'Out', comment: '', level: 'out' })
  if (mode === 'oracle') {
    for (const p of g.players[abbr]) if ((p.dnp || p.min <= 0)) { const ps = state.players.get(p.id); if (ps && ps.min / Math.max(1, ps.gp) >= 12) out.push(mk(p)) }
    return out
  }
  if (!t || t.games.length < 3) return []
  const last2 = t.games.slice(-2)
  for (const p of state.players.values()) {
    if (p.team !== teamId || p.gp < 3 || p.min / p.gp < 15) continue
    if (last2.every(x => !x.ids.has(p.id))) out.push(mk(p))
  }
  return out
}

export interface BuildOpts { injuries: InjuryMode; /** College: schedule adjusted ratings by ESPN team id, known before the game */ ratings?: Record<string, number> }

export function buildGameProfiles(state: SeasonState, prior: { prev: AthleteRow[]; teamPrev: TeamRow[] }, g: SlimGame, opts: BuildOpts) {
  const ids = [g.home.id, g.away.id]
  const rosters: Record<string, RosterEntry[]> = {}
  const injuries: Record<string, InjuryEntry[]> = {}
  const recent: Record<string, GameLogRow[]> = {}
  for (const id of ids) {
    const seen = state.rosterSeen.get(id)
    // Players who changed teams are listed with their latest team only
    rosters[id] = seen ? [...seen.values()].filter(r => state.players.get(r.id)?.team === id) : []
    injuries[id] = inferInjuries(state, id, g, opts.injuries)
    for (const r of rosters[id]) recent[r.id] = state.recent.get(r.id) ?? []
  }
  // Players on last season's roster who have not played yet this season are added so early season games are not missing the whole team
  const teamPrevPlayers = new Map<string, AthleteRow[]>()
  for (const r of prior.prev) { if (!teamPrevPlayers.has(r.teamId)) teamPrevPlayers.set(r.teamId, []); teamPrevPlayers.get(r.teamId)!.push(r) }
  for (const id of ids) {
    const have = new Set(rosters[id].map(r => r.id))
    if ((state.teams.get(id)?.gp ?? 0) < 3) {
      for (const r of teamPrevPlayers.get(id) ?? []) if (!have.has(r.id) && !state.players.has(r.id)) rosters[id].push({ id: r.id, name: r.name, pos: r.pos, jersey: 0, status: 'active' })
    }
  }
  const input: BuildInput = { prev: prior.prev, cur: state.athleteRows(), teamPrev: prior.teamPrev, teamCur: state.teamRows(), rosters, injuries, recent, ratings: opts.ratings }
  return buildTeamProfiles(input, ids)
}

// ------------------------------------------------------------------------------------------------------------------
// One game's record

export type StatKey = 'PTS' | 'REB' | 'AST' | '3PM' | 'PRA' | 'MIN'
const STATS: StatKey[] = ['PTS', 'REB', 'AST', '3PM', 'PRA', 'MIN']
const actualOf = (p: SlimPlayer, k: StatKey) => (k === 'PTS' ? p.pts : k === 'REB' ? p.reb : k === 'AST' ? p.ast : k === '3PM' ? p.tpm : k === 'PRA' ? p.pts + p.reb + p.ast : p.min)

/** Quantiles of the sim distribution used as test lines for the over/under reliability checks */
export const LINE_Q = [0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9]
const LINE_STATS: StatKey[] = ['PTS', 'REB', 'AST', '3PM', 'PRA']
export interface PlayerRec { id: string; k: StatKey; mean: number; actual: number; pit: number; lines: [number, number, number][]; tm: 0 | 1; st: boolean
  /** Sim SD of the stat */
  sd?: number
  /** The analyzer's line: median of his last 10 played games floored to .5, with the sim chance of going over and the result. l10 is the L10 average. */
  anc?: [number, number, number]; l10?: number }
export interface FirstSim { id: string; p: number; m: number; st: boolean; tm: 0 | 1 }
export interface GameRec {
  id: string; date: string; season: number; home: string; away: string; nHome: number; nAway: number
  actual: { hs: number; as: number; ot: number; q1: number; h1h: number; h1a: number }
  sim: { netHome: number; netAway: number; pHome: number; mean: number; mt: number; sdM: number; sdT: number; q1T: number; h1M: number; h1T: number; ot: number; homeMean: number; awayMean: number; pCoverMkt: number | null; pOverMkt: number | null; sdH?: number; sdA?: number }
  mkt: { spreadHome: number; total: number; mlHome: number | null; mlAway: number | null } | null
  first: { fsim: FirstSim[]; fact: { id: string; inBox: boolean; min: number; starter: boolean } | null; team: number; method: number; simMethod: number[]; simTeamHome: number; tipHomeTeam: number | null; pScorer: number; pTeam: number; pMethod: number; rankScorer: number; inSim: boolean; pThree: number | null; pFg: number | null; simPTipTeamFirst: number | null; actualTipTeamFirst: boolean | null } | null
  players: PlayerRec[]
  unplannedDnp: number
  /** Blowout check: share of sims that finish 20+ apart, and the sim's mean starter minutes in those sims against the close ones */
  blow: { p20: number; p10: number; startBlow: number | null; startClose: number | null; benchBlow: number | null; benchClose: number | null }
}

export function pitOf(p: Pmf, actual: number): number {
  const s = p.scale
  const t = Math.round(actual * s)
  // Midrank PIT: P(X < actual) + half of P(X = actual)
  let below = 0
  for (let i = 0; i < p.c.length && p.min + i < t; i++) below += p.c[i]
  const eq = p.min + 0 <= t && t - p.min < p.c.length ? p.c[t - p.min] : 0
  return (below + 0.5 * eq) / p.n
}

/** Optional post-sim hook (backtest only), e.g. the prop bias layer */
export const HOOK: { post?: (s: any, home: any, away: any, g: SlimGame) => void } = {}
export function evalGame(g: SlimGame, state: SeasonState, prior: { prev: AthleteRow[]; teamPrev: TeamRow[] }, n: number, opts: BuildOpts): GameRec | null {
  const built = buildGameProfiles(state, prior, g, opts)
  const home = built.teams.find(t => t.abbr === g.home.abbr), away = built.teams.find(t => t.abbr === g.away.abbr)
  if (!home || !away || home.players.length < 6 || away.players.length < 6) return null
  home.form = formOf(state, g.home.id); away.form = formOf(state, g.away.id)
  const restOf = (id: string) => { const t = state.teams.get(id); return t?.lastDate ? Math.max(0, daysBetween(t.lastDate, g.date) - 1) : undefined }
  const mkt = g.odds && Number.isFinite(g.odds.spreadHome) ? { spreadHome: g.odds.spreadHome, total: g.odds.total, mlHome: g.odds.mlHome ?? null, mlAway: g.odds.mlAway ?? null } : null
  const game: Game = { id: g.id, league: 'NBA', homeId: home.id, awayId: away.id, tipoff: g.date, spreadHome: mkt?.spreadHome ?? 0, total: mkt?.total ?? 224, mlHome: mkt?.mlHome ?? -110, mlAway: mkt?.mlAway ?? -110, status: 'prematch', restHome: restOf(g.home.id), restAway: restOf(g.away.id), neutral: g.neutral }
  const seed = Number(g.id) % 2147483647
  const r = simulateMany(game, home, away, n, seed)
  HOOK.post?.(r.summary, home, away, g)
  const s = r.summary
  const mean = (a: ArrayLike<number>) => { let t = 0; for (let i = 0; i < a.length; i++) t += a[i]; return t / a.length }
  const sd = (p: Pmf) => { const m = pmfMean(p); let t = 0; for (let i = 0; i < p.c.length; i++) t += p.c[i] * ((p.min + i) / p.scale - m) ** 2; return Math.sqrt(t / p.n) }
  const hs = g.home.score, as = g.away.score
  const q = (side: SlimGame['home'], k: number) => side.q[k] ?? 0
  const homeMean = mean(r.home), awayMean = mean(r.away)
  let pCover: number | null = null, pOverM: number | null = null
  if (mkt) {
    let c = 0, o = 0
    for (let i = 0; i < n; i++) { const m = r.home[i] - r.away[i] + mkt.spreadHome; c += m > 0 ? 1 : m === 0 ? 0.5 : 0; const t = r.home[i] + r.away[i] - mkt.total; o += t > 0 ? 1 : t === 0 ? 0.5 : 0 }
    pCover = c / n; pOverM = o / n
  }
  // First scorer facts from the real play by play
  let first: GameRec['first'] = null
  const plays = g.plays
  const sc = plays.find(p => p.sc)
  if (sc && sc.ids[0]) {
    const teamIdx = sc.tm === g.home.id ? 0 : sc.tm === g.away.id ? 1 : -1
    const method = sc.v === 3 ? 1 : sc.v === 1 ? 2 : 0
    const shooter = sc.ids[0]
    const cnt = s.first.scorer[shooter] ?? 0
    const ranked = Object.entries(s.first.scorer).filter(([k]) => k !== 'none').sort((a, b) => b[1] - a[1])
    const rank = ranked.findIndex(([k]) => k === shooter)
    const jb = plays[0]?.t === 'Jumpball' ? plays[0] : null
    const tipTeam = jb ? (jb.tm === g.home.id ? 0 : jb.tm === g.away.id ? 1 : null) : null
    const three = plays.find(p => p.sc && p.v === 3), fg = plays.find(p => p.sc && p.v !== 1)
    const prob = (m: Record<string, number>, k: string | undefined) => (k ? (m[k] ?? 0) / n : null)
    // Probability, from the sim, that the team that wins the tip also scores first
    let tipFirst: number | null = null
    if (tipTeam !== null) tipFirst = s.tipWinnerFirst
    const homeIdsSet = new Set(g.players[g.home.abbr].map(p => p.id))
    const fsim: FirstSim[] = []
    for (const pr of [...home.players, ...away.players]) fsim.push({ id: pr.id, p: (s.first.scorer[pr.id] ?? 0) / n, m: pr.minutes, st: pr.starter, tm: homeIdsSet.has(pr.id) ? 0 : 1 })
    const shooterBox = [...g.players[g.home.abbr], ...g.players[g.away.abbr]].find(p => p.id === shooter)
    first = {
      fsim, fact: { id: shooter, inBox: !!shooterBox, min: shooterBox?.min ?? 0, starter: !!shooterBox?.starter },
      team: teamIdx, method, simMethod: [0, 1, 2].map(m => (s.first.scorerMethod[String(m)] ?? 0) / n), simTeamHome: (s.first.scorerTeam['0'] ?? 0) / n, tipHomeTeam: tipTeam, pScorer: Math.max(cnt, 0.5) / n, pTeam: (s.first.scorerTeam[String(teamIdx)] ?? 0.5) / n, pMethod: (s.first.scorerMethod[String(method)] ?? 0.5) / n,
      rankScorer: rank, inSim: cnt > 0 || r.order.includes(shooter), pThree: prob(s.first.three, three?.ids[0]), pFg: prob(s.first.fg, fg?.ids[0]),
      simPTipTeamFirst: tipFirst, actualTipTeamFirst: tipTeam !== null && teamIdx >= 0 ? tipTeam === teamIdx : null,
    }
  }
  // Players
  const rec: PlayerRec[] = []
  const actualBy = new Map<string, SlimPlayer>()
  for (const ab of [g.home.abbr, g.away.abbr]) for (const p of g.players[ab]) actualBy.set(p.id, p)
  let unplanned = 0
  const simStart = new Set([...home.players, ...away.players].filter(p => p.starter).map(p => p.id))
  const homeSet = new Set(home.players.map(p => p.id))
  for (const ps of s.players) {
    const a = actualBy.get(ps.id)
    const simMin = pmfMean(ps.stats.MIN)
    if (simMin < 12) continue
    if (!a || a.dnp || a.min <= 0) { unplanned++; continue }
    for (const k of STATS) {
      const p = ps.stats[k === 'MIN' ? 'MIN' : k]
      const act = actualOf(a, k)
      const lines: [number, number, number][] = []
      if (LINE_STATS.includes(k)) for (const qq of LINE_Q) {
        const line = Math.floor(pmfQuantile(p, qq)) + 0.5
        lines.push([line, pOver(p, line), act > line ? 1 : 0])
      }
      let anc: [number, number, number] | undefined, l10: number | undefined
      const lg = state.logs.get(ps.id)
      const ki = ['PTS', 'REB', 'AST', '3PM', 'PRA'].indexOf(k)
      if (ki >= 0 && lg && lg.length >= 5) {
        const vals = lg.slice(-10).map(r => (ki === 4 ? r[0] + r[1] + r[2] : r[ki])).sort((x, y) => x - y), m = vals.length
        const med = m % 2 ? vals[(m - 1) / 2] : (vals[m / 2 - 1] + vals[m / 2]) / 2
        const line = Math.max(0.5, Math.floor(med) + 0.5)
        anc = [line, pOver(p, line), act > line ? 1 : 0]; l10 = vals.reduce((x, y) => x + y, 0) / m
      }
      rec.push({ id: ps.id, k, mean: pmfMean(p), actual: act, pit: pitOf(p, act), lines, tm: homeSet.has(ps.id) ? 0 : 1, st: simStart.has(ps.id), sd: +sd(p).toFixed(3), anc, l10 })
    }
  }
  // Blowout diagnostics: starter and bench minutes in the sims that end 20+ apart against the sims that end within 10
  const bw = { n20: 0, n10: 0, sB: 0, sC: 0, bB: 0, bC: 0, ns: 0, nb: 0 }
  const allP = [...home.players, ...away.players]
  for (let i = 0; i < n; i++) {
    const mg = Math.abs(r.home[i] - r.away[i])
    if (mg < 20 && mg >= 10) continue
    let st = 0, be = 0
    for (const pr of allP) { const mn = r.players[pr.id].min[i]; if (pr.starter) st += mn; else be += mn }
    if (mg >= 20) { bw.n20++; bw.sB += st; bw.bB += be } else { bw.n10++; bw.sC += st; bw.bC += be }
  }
  const nS = allP.filter(p => p.starter).length || 1, nB = allP.filter(p => !p.starter).length || 1
  let p10 = 0; for (let i = 0; i < n; i++) if (Math.abs(r.home[i] - r.away[i]) >= 10) p10++
  return {
    id: g.id, date: g.date, season: g.season, home: g.home.abbr, away: g.away.abbr, nHome: home.players.length, nAway: away.players.length,
    actual: { hs, as, ot: Math.max(0, (g.home.q.length - (isCbb() ? 2 : 4))), q1: q(g.home, 0) + q(g.away, 0), h1h: q(g.home, 0) + q(g.home, 1), h1a: q(g.away, 0) + q(g.away, 1) },
    sim: { netHome: home.net ?? 0, netAway: away.net ?? 0, pHome: s.homeWin, mean: homeMean - awayMean, mt: homeMean + awayMean, sdM: sd(s.margin.G), sdT: sd(s.total.G), q1T: pmfMean(s.total.Q1), h1M: pmfMean(s.margin.H1), h1T: pmfMean(s.total.H1), ot: 1 - pEq(s.ot, 0), homeMean, awayMean, pCoverMkt: pCover, pOverMkt: pOverM, sdH: sd(s.home.G), sdA: sd(s.away.G) },
    mkt, first, players: rec, unplannedDnp: unplanned,
    blow: { p20: bw.n20 / n, p10: p10 / n, startBlow: bw.n20 ? bw.sB / bw.n20 / nS : null, startClose: bw.n10 ? bw.sC / bw.n10 / nS : null, benchBlow: bw.n20 ? bw.bB / bw.n20 / nB : null, benchClose: bw.n10 ? bw.bC / bw.n10 / nB : null },
  }
}
