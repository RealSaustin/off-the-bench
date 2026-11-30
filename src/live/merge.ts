import { hoops } from '../league'
import type { DkLines, Game, InjuryLevel, TeamProfile } from '../types'
import type { InjuryEntry } from '../data/espnParse'
import { assembleTeam } from '../data/espnProfiles'
import { devig } from '../lib/odds'
import type { Pmf } from '../sim/pmf'
import { pmfOutcome } from '../markets/core'
import { breakEven, decidedChance, expectedValue, outcome, type Outcome } from '../lib/ev'
import { liveClient, type LiveClient } from './client'
import { teamByAbbr } from '../data/nbaTeams'
import { injuriesUrl, parseLiveInjuries, parseLiveScoreboard, parseStarters, scoreboardUrl, summaryUrl, type LiveGame } from './espn'


const LEVEL: Record<InjuryEntry['level'], InjuryLevel> = { out: 'Out', doubtful: 'Doubtful', questionable: 'Questionable', probable: 'Probable' }
const sitsOut = (l: InjuryEntry['level'] | InjuryLevel | null | undefined) => l === 'out' || l === 'doubtful' || l === 'Out' || l === 'Doubtful'

/** One fetch of live data. A part that failed is null and listed in errors, so the caller keeps what it had. */
export interface LiveFetch {
  fetchedAt: number
  games: LiveGame[] | null
  injuries: Record<string, InjuryEntry[]> | null
  /** gameId then team abbreviation to starter ids */
  starters: Record<string, Record<string, string[]>>
  errors: string[]
}

export interface LiveSnapshot {
  fetchedAt: number
  games: Record<string, LiveGame>
  injuries: Record<string, InjuryEntry[]> | null
  injuriesAt: number | null
  starters: Record<string, Record<string, string[]>>
  /** Teams whose game has started or finished keep the injury list they had before tip off. null means the daily snapshot. */
  frozen: Record<string, InjuryEntry[] | null>
  errors: string[]
}

/** US Eastern YYYYMMDD, the date ESPN files a game under. */
export function easternYmd(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
  return parts.replace(/-/g, '')
}

export function slateDates(games: Game[], bakedDate: string): string[] {
  return [...new Set([bakedDate, ...games.map(g => easternYmd(g.tipoff))])].sort()
}

/** Games worth a game summary request: started or finished ones, and ones tipping within 90 minutes (injuries and lineups get posted). */
export function wantsSummary(g: LiveGame, now: number): boolean {
  if (g.state !== 'pre') return true
  const t = Date.parse(g.start)
  return Number.isFinite(t) && t - now < 90 * 60_000 && t - now > -3 * 3600_000
}

/** `fresh`: skip cached copies of the injury report and summaries (inside 90 minutes of a tip) */
export async function fetchLive(games: Game[], bakedDate: string, client: LiveClient = liveClient, now: () => number = Date.now, o: { fresh?: boolean } = {}): Promise<LiveFetch> {
  const errors: string[] = []
  const dates = slateDates(games, bakedDate)
  const [boards, inj] = await Promise.all([
    Promise.allSettled(dates.map(d => client.getJson(scoreboardUrl(d)))),
    client.getJson(injuriesUrl(), { fresh: o.fresh }).then(j => parseLiveInjuries(j)).catch((e: Error) => { errors.push(`injuries: ${e.message}`); return null }),
  ])
  let live: LiveGame[] | null = []
  let boardFail = 0
  for (const b of boards) { if (b.status === 'fulfilled') live.push(...parseLiveScoreboard(b.value)); else { boardFail++; errors.push(`scoreboard: ${b.reason instanceof Error ? b.reason.message : String(b.reason)}`) } }
  if (boardFail === boards.length) live = null
  else live = [...new Map(live.map(g => [g.id, g])).values()]
  const starters: LiveFetch['starters'] = {}
  if (live) {
    const mine = new Set(games.map(g => g.id))
    const want = live.filter(g => mine.has(g.id) && wantsSummary(g, now())).slice(0, 8)
    await Promise.all(want.map(g => client.getJson(summaryUrl(g.id), { fresh: o.fresh }).then(j => { const s = parseStarters(j); if (Object.keys(s).length) starters[g.id] = s }).catch(() => { /* lineups are a bonus */ })))
  }
  return { fetchedAt: now(), games: live, injuries: inj, starters, errors }
}

/** The game that decides which injury list a team is simulated with: its first game that has not finished. */
export function relevantGame(games: Game[], states: Record<string, LiveGame>, abbr: string): Game | undefined {
  const mine = games.filter(g => g.homeId === abbr || g.awayId === abbr).sort((a, b) => Date.parse(a.tipoff) - Date.parse(b.tipoff))
  return mine.find(g => (states[g.id]?.state ?? 'pre') !== 'post') ?? mine[mine.length - 1]
}
const isFrozen = (games: Game[], states: Record<string, LiveGame>, abbr: string) => {
  const g = relevantGame(games, states, abbr)
  if (!g) return false
  const st = states[g.id]?.state ?? 'pre'
  return st === 'in' || st === 'post'
}

/** Folds a fetch into the previous snapshot. A part that failed keeps its last good value. */
export function nextSnapshot(prev: LiveSnapshot | null, f: LiveFetch, games: Game[]): LiveSnapshot {
  const gmap: Record<string, LiveGame> = f.games ? Object.fromEntries(f.games.map(g => [g.id, g])) : { ...(prev?.games ?? {}) }
  const injuries = f.injuries ?? prev?.injuries ?? null
  const frozen: LiveSnapshot['frozen'] = {}
  const abbrs = new Set(games.flatMap(g => [g.homeId, g.awayId]))
  for (const a of abbrs) {
    if (!isFrozen(games, gmap, a)) continue
    frozen[a] = a in (prev?.frozen ?? {}) ? prev!.frozen[a] : (prev?.injuries ? prev.injuries[a] ?? [] : null)
  }
  const starters = { ...(prev?.starters ?? {}), ...f.starters }
  return { fetchedAt: f.fetchedAt, games: gmap, injuries, injuriesAt: f.injuries ? f.fetchedAt : prev?.injuriesAt ?? null, starters, frozen, errors: f.errors }
}

/** Injury entries a team should be simulated with right now. null means keep the daily snapshot. */
export function entriesFor(snap: LiveSnapshot | null, abbr: string): InjuryEntry[] | null {
  if (!snap) return null
  if (abbr in snap.frozen) return snap.frozen[abbr]
  return snap.injuries ? snap.injuries[abbr] ?? [] : null
}

export function startersFor(snap: LiveSnapshot | null, games: Game[], abbr: string): string[] | undefined {
  if (!snap || abbr in snap.frozen) return undefined
  const g = relevantGame(games, snap.games, abbr)
  return g ? snap.starters[g.id]?.[abbr] : undefined
}

/** Rebuilds a team's rotation from live injuries. A confirmed starter counts as playing even when ESPN still lists him as doubtful. */
export function applyLive(team: TeamProfile, entries: InjuryEntry[] | null, starters?: string[]): TeamProfile {
  if (!team.rotation || !team.teamTargets || entries === null) return team
  const inj = new Map(entries.map(i => [i.athleteId, i]))
  const playing = new Set(starters ?? [])
  const outIds = new Set(team.rotation.filter(p => sitsOut(inj.get(p.id)?.level) && !playing.has(p.id)).map(p => p.id))
  const absent = (team.absent ?? []).map(u => {
    const i = inj.get(u.id)
    return i ? { ...u, status: i.level === 'out' ? 'Out' : i.level === 'doubtful' ? 'Doubtful' : 'No games this season', note: i.comment || u.note } : u
  })
  const a = assembleTeam({ rotation: team.rotation, absent, injuries: entries, outIds, targets: team.teamTargets, posOf: id => team.injuries?.find(i => i.id === id)?.pos })
  let players = a.players
  const five = (starters ?? []).slice(0, 5)
  if (five.length === 5 && five.every(id => players.some(p => p.id === id))) players = players.map(p => ({ ...p, starter: five.includes(p.id) }))
  return { ...team, players, unavailable: a.unavailable, injuries: a.injuries }
}

export function applyLiveToTeams(teams: TeamProfile[], games: Game[], snap: LiveSnapshot | null): TeamProfile[] {
  if (!snap) return teams
  return teams.map(t => applyLive(t, entriesFor(snap, t.id), startersFor(snap, games, t.id)))
}

/** A string that changes exactly when a team's simulated rotation changes. */
export function lineupSig(t: TeamProfile): string {
  return t.players.map(p => `${p.id}:${p.minutes.toFixed(2)}${p.starter ? 's' : ''}`).join(',') + '|' + (t.unavailable ?? []).map(u => u.id).sort().join(',')
}

export interface InjuryChange { id: string; name: string; from: InjuryLevel | null; to: InjuryLevel | null; teamAbbr: string; /** the change moves the player in or out of the sim */ affectsSim: boolean }

/** Level changes between the daily snapshot's injury report and the live one, for one team. */
export function injuryChanges(baked: TeamProfile, live: InjuryEntry[] | null): InjuryChange[] {
  if (!live) return []
  const before = new Map((baked.injuries ?? []).map(i => [i.id, i]))
  const after = new Map(live.map(i => [i.athleteId, i]))
  const out: InjuryChange[] = []
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(id)?.level ?? null, a = after.get(id) ? LEVEL[after.get(id)!.level] : null
    if (b === a) continue
    out.push({ id, name: after.get(id)?.name || before.get(id)?.name || id, from: b, to: a, teamAbbr: baked.abbr, affectsSim: sitsOut(b) !== sitsOut(a) })
  }
  return out
}

/** Applies ESPN's current lines and status to a baked game. Without live data the baked ESPN line is shown as the DraftKings line. */
export function mergeGame(g: Game, live?: LiveGame): Game {
  let out: Game = g
  if (!g.dk && g.lineSource === 'espn') out = { ...out, dk: { spreadHome: g.spreadHome, total: g.total, mlHome: g.mlHome || undefined, mlAway: g.mlAway || undefined } }
  if (live?.dk) out = { ...out, spreadHome: live.dk.spreadHome, total: live.dk.total, mlHome: live.dk.mlHome ?? g.mlHome, mlAway: live.dk.mlAway ?? g.mlAway, lineSource: 'espn', dk: live.dk }
  if (live) {
    if (live.state === 'in') out = { ...out, status: 'live' }
    if (live.start && Number.isFinite(Date.parse(live.start))) out = { ...out, tipoff: new Date(live.start).toISOString().replace(/\.\d+Z$/, 'Z') }
  }
  return out
}

/**
 * One market from the DraftKings line ESPN shows, against the sim.
 * `edge` is market disagreement: the sim's chance of the side (pushes left out) minus DK's no vig chance. It is not a return.
 * `ev` is the model EV per $1 at the price DK actually offers for that side (pushes refunded), null when ESPN gives no price. A model estimate.
 */
export interface DkEdge {
  label: string; line: string
  /** Sim chance of the side among decided bets (a push is refunded, so it is left out) */
  sim: number
  /** Sim chance of a push (whole number spread or total, or an NFL tie on the moneyline) */
  push: number
  dk: number | null; edge: number | null
  /** The actual offered American price for this side, when ESPN has it */
  price?: number
  /** Win rate the offered price needs, vig included */
  breakEven: number | null
  /** Model EV per $1 staked at the offered price */
  ev: number | null
  note?: string
}

export { pmfOutcome }
const flip = (o: Outcome): Outcome => ({ win: o.loss, push: o.push, loss: o.win })

export function dkEdges(s: { homeWin: number; tie?: number; margin: { G: Pmf }; total: { G: Pmf } }, dk: DkLines, abbrs: [string, string]): DkEdge[] {
  const rows: DkEdge[] = []
  const [home, away] = abbrs
  const row = (label: string, line: string, o: Outcome, price: number | undefined, other: number | undefined, note?: string): DkEdge => {
    const priced = price !== undefined && other !== undefined
    const dkP = priced ? devig(price, other)[0] : null
    return {
      label, line, sim: decidedChance(o), push: o.push, dk: dkP, edge: dkP === null ? null : decidedChance(o) - dkP, price,
      breakEven: price === undefined ? null : breakEven(price), ev: price === undefined ? null : expectedValue(o, price), note: priced ? undefined : note,
    }
  }
  if (dk.mlHome !== undefined && dk.mlAway !== undefined) {
    // homeWin counts a tie as half a win (NFL). A two sided moneyline refunds a tie, so the tie comes out as a push here.
    const tie = s.tie ?? 0
    const ml = outcome(s.homeWin - tie / 2, tie)
    rows.push(row(`${home} moneyline`, fmtMl(dk.mlHome), ml, dk.mlHome, dk.mlAway))
    rows.push(row(`${away} moneyline`, fmtMl(dk.mlAway), flip(ml), dk.mlAway, dk.mlHome))
  }
  const cover = pmfOutcome(s.margin.G, -dk.spreadHome)
  rows.push(row(`${home} spread`, fmtLine(dk.spreadHome), cover, dk.spreadHomePrice, dk.spreadAwayPrice, 'no price posted'))
  rows.push(row(`${away} spread`, fmtLine(-dk.spreadHome), flip(cover), dk.spreadAwayPrice, dk.spreadHomePrice, 'no price posted'))
  const over = pmfOutcome(s.total.G, dk.total)
  rows.push(row(`Over ${dk.total}`, `${dk.total}`, over, dk.overPrice, dk.underPrice, 'no price posted'))
  rows.push(row(`Under ${dk.total}`, `${dk.total}`, flip(over), dk.underPrice, dk.overPrice, 'no price posted'))
  return rows
}
const fmtMl = (o: number) => (o > 0 ? `+${o}` : `${o}`)
const fmtLine = (v: number) => (v === 0 ? 'PK' : v > 0 ? `+${v}` : `${v}`)

/** ESPN's YYYYMMDD for a Denver day key (ESPN files NBA games under the US date they are played on) */
const ymdOfKey = (key: string) => key.replace(/-/g, '')

/**
 * Rolls a stale slate forward. When the daily build has fewer than `minDays` open days left, the next `span` days are read from ESPN's
 * public scoreboard and every game between two teams with a baked profile is added, with ESPN's line when it has one. Rest days come
 * from the same scoreboards (a game the day before means no rest). Nothing is added for a team without a profile.
 */
export async function rollForward(baked: Game[], teamIds: Set<string>, dayKeys: string[], client: LiveClient = liveClient): Promise<{ games: Game[]; errors: string[] }> {
  const have = new Set(baked.map(g => g.id))
  const errors: string[] = []
  const boards = await Promise.allSettled(dayKeys.map(k => client.getJson(scoreboardUrl(ymdOfKey(k)))))
  const byDay = new Map<string, LiveGame[]>()
  boards.forEach((b, i) => { if (b.status === 'fulfilled') byDay.set(dayKeys[i], parseLiveScoreboard(b.value)); else errors.push(`scoreboard: ${b.reason instanceof Error ? b.reason.message : String(b.reason)}`) })
  const norm = (a: string) => teamByAbbr(a)?.abbr ?? a
  const playedOn = (abbr: string, key: string) => {
    const lg = byDay.get(key)
    return lg ? lg.some(g => norm(g.homeAbbr) === abbr || norm(g.awayAbbr) === abbr) : undefined
  }
  const restOf = (b: boolean | undefined) => (b === undefined ? undefined : b ? 0 : 1)
  const prevKey = (key: string) => { const d = new Date(`${key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10) }
  const out: Game[] = []
  for (const [key, lgs] of byDay) {
    for (const lg of lgs) {
      const home = norm(lg.homeAbbr), away = norm(lg.awayAbbr)
      if (have.has(lg.id) || lg.state === 'post' || !teamIds.has(home) || !teamIds.has(away) || !Number.isFinite(Date.parse(lg.start))) continue
      have.add(lg.id)
      const dk = lg.dk
      const p = prevKey(key)
      out.push({
        id: lg.id, league: hoops(), homeId: home, awayId: away, tipoff: new Date(lg.start).toISOString().replace(/\.\d+Z$/, 'Z'),
        spreadHome: dk?.spreadHome ?? 0, total: dk?.total ?? 0, mlHome: dk?.mlHome ?? 0, mlAway: dk?.mlAway ?? 0,
        status: lg.state === 'in' ? 'live' : 'prematch', lineSource: dk ? 'espn' : 'sim', dk,
        // Pass yesterday among the day keys so the first day's rest is known too
        restHome: restOf(playedOn(home, p)), restAway: restOf(playedOn(away, p)),
      })
    }
  }
  return { games: out.sort((a, b) => a.tipoff.localeCompare(b.tipoff)), errors }
}
