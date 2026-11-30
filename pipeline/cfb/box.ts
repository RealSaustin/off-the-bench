/**
 * Parse ESPN college football box scores into team and player game rows.
 * Used both to train as-of profiles and to grade player props after the fact.
 */
import { applyPickcenter, type CfbEspnGame } from './espn'

export interface CfbTeamBox {
  gameId: string
  season: number
  week: number
  teamId: string
  oppId: string
  home: boolean
  points: number
  oppPoints: number
  passAtt: number
  passCmp: number
  passYds: number
  passTd: number
  ints: number
  sacks: number
  rushAtt: number
  rushYds: number
  rushTd: number
  plays: number
  yards: number
  turnovers: number
}

export interface CfbPlayerBox {
  gameId: string
  season: number
  week: number
  teamId: string
  playerId: string
  name: string
  pos: string
  passCmp: number
  passAtt: number
  passYds: number
  passTd: number
  ints: number
  rushAtt: number
  rushYds: number
  rushTd: number
  rushLong: number
  rec: number
  recYds: number
  recTd: number
  recLong: number
  tgt: number
}

export interface CfbParsedGame {
  game: CfbEspnGame
  teams: CfbTeamBox[]
  players: CfbPlayerBox[]
}

const num = (v: unknown): number => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string') {
    const n = parseFloat(v.replace(/[^0-9.+-]/g, ''))
    return Number.isFinite(n) ? n : 0
  }
  return 0
}

/** Parse "22/35" or "22-35" into [made, att] */
export function splitEff(v: unknown): [number, number] {
  const s = String(v ?? '')
  const m = /^(\d+(?:\.\d+)?)\s*[/\-]\s*(\d+(?:\.\d+)?)/.exec(s)
  if (!m) return [0, 0]
  return [Number(m[1]), Number(m[2])]
}

function statMap(stats: any[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const s of stats ?? []) {
    const name = String(s.name ?? s.abbreviation ?? '')
    if (name) out[name] = String(s.displayValue ?? s.value ?? '')
  }
  return out
}

function teamFromStats(g: CfbEspnGame, side: 'home' | 'away', sm: Record<string, string>): CfbTeamBox {
  const me = side === 'home' ? g.home : g.away
  const opp = side === 'home' ? g.away : g.home
  const [cmp, att] = splitEff(sm.completionAttempts ?? sm.completionsPassingAttempts)
  const [sacks] = splitEff(sm.sacksYardsLost ?? sm.sacks)
  const rushAtt = num(sm.rushingAttempts)
  const rushYds = num(sm.rushingYards)
  const passYds = num(sm.netPassingYards ?? sm.passingYards)
  const plays = num(sm.totalOffensivePlays) || (att + sacks + rushAtt)
  const yards = num(sm.totalYards) || (passYds + rushYds)
  return {
    gameId: g.id,
    season: g.season,
    week: g.week,
    teamId: me.id,
    oppId: opp.id,
    home: side === 'home',
    points: side === 'home' ? (g.hs ?? 0) : (g.as ?? 0),
    oppPoints: side === 'home' ? (g.as ?? 0) : (g.hs ?? 0),
    passAtt: att,
    passCmp: cmp,
    passYds,
    passTd: 0,
    ints: num(sm.interceptions),
    sacks,
    rushAtt,
    rushYds,
    rushTd: 0,
    plays: plays || 1,
    yards,
    turnovers: num(sm.turnovers),
  }
}

const KEY_ALIASES: Record<string, string[]> = {
  passCmpAtt: ['completions/passingAttempts', 'completionAttempts', 'C/ATT'],
  passYds: ['passingYards', 'YDS'],
  passTd: ['passingTouchdowns', 'TD'],
  ints: ['interceptions', 'INT'],
  rushAtt: ['rushingAttempts', 'CAR'],
  rushYds: ['rushingYards'],
  rushTd: ['rushingTouchdowns'],
  rushLong: ['longRushing', 'LONG'],
  rec: ['receptions', 'REC'],
  recYds: ['receivingYards'],
  recTd: ['receivingTouchdowns'],
  recLong: ['longReception'],
  tgt: ['receivingTargets', 'TGTS', 'targets'],
}

function pickStat(keys: string[] | undefined, names: string[], stats: unknown[], aliases: string[]): number {
  if (!keys || !stats) return 0
  for (const alias of aliases) {
    const i = keys.findIndex(k => k === alias || names[keys.indexOf(k)] === alias)
    const j = keys.findIndex(k => k.toLowerCase() === alias.toLowerCase())
    const idx = i >= 0 ? i : j
    if (idx >= 0) {
      const v = stats[idx]
      if (alias.includes('/') || alias === 'C/ATT' || alias === 'completionAttempts' || alias === 'completions/passingAttempts') return 0
      return num(v)
    }
  }
  return 0
}

function pickSplit(keys: string[] | undefined, stats: unknown[]): [number, number] {
  if (!keys || !stats) return [0, 0]
  for (let i = 0; i < keys.length; i++) {
    if (/completion|C\/ATT|passingAttempts/i.test(keys[i])) return splitEff(stats[i])
  }
  return [0, 0]
}

export function guessPos(raw: string, p: { passAtt: number; rushAtt: number; rec: number }): 'QB' | 'RB' | 'WR' | 'TE' | 'K' | '' {
  const u = raw.toUpperCase()
  if (u === 'QB') return 'QB'
  if (u === 'RB' || u === 'FB' || u === 'HB' || u === 'TB') return 'RB'
  if (u === 'TE') return 'TE'
  if (u === 'WR' || u === 'SB') return 'WR'
  if (u === 'PK' || u === 'K' || u === 'KB') return 'K'
  if (p.passAtt >= 8) return 'QB'
  if (p.rushAtt >= 5 && p.rushAtt > p.rec * 1.5) return 'RB'
  if (p.rec >= 2 || p.rec > 0) return 'WR'
  return ''
}

function parsePlayerGroup(g: CfbEspnGame, teamId: string, group: any): CfbPlayerBox[] {
  const keys: string[] = group.keys ?? group.names ?? []
  const names: string[] = group.names ?? group.labels ?? keys
  const out: CfbPlayerBox[] = []
  const kind = String(group.name ?? group.abbreviation ?? '').toLowerCase()
  for (const a of group.athletes ?? []) {
    const id = String(a.athlete?.id ?? a.id ?? '')
    if (!id) continue
    const stats = a.stats ?? []
    const [cmp, att] = pickSplit(keys, stats)
    const rec: CfbPlayerBox = {
      gameId: g.id, season: g.season, week: g.week, teamId, playerId: id,
      name: a.athlete?.displayName ?? a.displayName ?? '',
      pos: String(a.athlete?.position?.abbreviation ?? a.position?.abbreviation ?? ''),
      passCmp: 0, passAtt: 0, passYds: 0, passTd: 0, ints: 0,
      rushAtt: 0, rushYds: 0, rushTd: 0, rushLong: 0,
      rec: 0, recYds: 0, recTd: 0, recLong: 0, tgt: 0,
    }
    if (kind.includes('pass')) {
      rec.passCmp = cmp
      rec.passAtt = att
      rec.passYds = pickStat(keys, names, stats, KEY_ALIASES.passYds)
      rec.passTd = pickStat(keys, names, stats, KEY_ALIASES.passTd)
      rec.ints = pickStat(keys, names, stats, KEY_ALIASES.ints)
    } else if (kind.includes('rush')) {
      rec.rushAtt = pickStat(keys, names, stats, KEY_ALIASES.rushAtt)
      rec.rushYds = pickStat(keys, names, stats, KEY_ALIASES.rushYds)
      rec.rushTd = pickStat(keys, names, stats, KEY_ALIASES.rushTd)
      rec.rushLong = pickStat(keys, names, stats, KEY_ALIASES.rushLong)
    } else if (kind.includes('receiv')) {
      rec.rec = pickStat(keys, names, stats, KEY_ALIASES.rec)
      rec.recYds = pickStat(keys, names, stats, KEY_ALIASES.recYds)
      rec.recTd = pickStat(keys, names, stats, KEY_ALIASES.recTd)
      rec.recLong = pickStat(keys, names, stats, KEY_ALIASES.recLong)
      rec.tgt = pickStat(keys, names, stats, KEY_ALIASES.tgt)
    } else if (kind === 'kicking' || (kind.includes('kick') && !kind.includes('return'))) {
      rec.pos = rec.pos || 'K'
    } else if (kind === 'defensive') {
      // Stash sacks made in rushAtt temporarily? No: handled in parseBox via a side channel.
      continue
    } else {
      continue
    }
    out.push(rec)
  }
  return out
}

function mergePlayers(rows: CfbPlayerBox[]): CfbPlayerBox[] {
  const by = new Map<string, CfbPlayerBox>()
  for (const r of rows) {
    const k = r.playerId
    const cur = by.get(k)
    if (!cur) { by.set(k, { ...r }); continue }
    cur.passCmp += r.passCmp; cur.passAtt += r.passAtt; cur.passYds += r.passYds; cur.passTd += r.passTd; cur.ints += r.ints
    cur.rushAtt += r.rushAtt; cur.rushYds += r.rushYds; cur.rushTd += r.rushTd; cur.rushLong = Math.max(cur.rushLong, r.rushLong)
    cur.rec += r.rec; cur.recYds += r.recYds; cur.recTd += r.recTd; cur.recLong = Math.max(cur.recLong, r.recLong); cur.tgt += r.tgt
    if (!cur.pos && r.pos) cur.pos = r.pos
    if (!cur.name && r.name) cur.name = r.name
  }
  for (const p of by.values()) {
    const guessed = guessPos(p.pos, p)
    p.pos = guessed || p.pos
  }
  return [...by.values()]
}

export function parseBox(g: CfbEspnGame, summary: any): CfbParsedGame {
  applyPickcenter(g, summary)
  const teams: CfbTeamBox[] = []
  const boxTeams: any[] = summary?.boxscore?.teams ?? []
  for (const t of boxTeams) {
    const id = String(t.team?.id ?? '')
    const side: 'home' | 'away' = id === g.home.id ? 'home' : 'away'
    teams.push(teamFromStats(g, side, statMap(t.statistics ?? [])))
  }
  if (teams.length === 0 && g.hs !== undefined && g.as !== undefined) {
    teams.push(teamFromStats(g, 'home', {}), teamFromStats(g, 'away', {}))
  }
  const players: CfbPlayerBox[] = []
  for (const side of summary?.boxscore?.players ?? []) {
    const teamId = String(side.team?.id ?? '')
    for (const group of side.statistics ?? []) players.push(...parsePlayerGroup(g, teamId, group))
  }
  // Opponent sacks made become sacks taken by this offense (ESPN team lines omit sacks)
  const defSacks: Record<string, number> = {}
  for (const side of summary?.boxscore?.players ?? []) {
    const teamId = String(side.team?.id ?? '')
    for (const group of side.statistics ?? []) {
      if (String(group.name ?? '').toLowerCase() !== 'defensive') continue
      const keys: string[] = group.keys ?? group.names ?? []
      const si = keys.findIndex(k => k === 'sacks')
      if (si < 0) continue
      let s = 0
      for (const a of group.athletes ?? []) s += num((a.stats ?? [])[si])
      defSacks[teamId] = s
    }
  }
  const merged = mergePlayers(players)
  for (const t of teams) {
    const taken = defSacks[t.oppId]
    if (taken) t.sacks = taken
  }
  // Fill team passing TDs from players when the team line did not carry them
  for (const t of teams) {
    const mine = merged.filter(p => p.teamId === t.teamId)
    if (!t.passTd) t.passTd = mine.reduce((a, p) => a + p.passTd, 0)
    if (!t.rushTd) t.rushTd = mine.reduce((a, p) => a + p.rushTd, 0)
    if (!t.passAtt) {
      t.passAtt = mine.reduce((a, p) => a + p.passAtt, 0)
      t.passCmp = mine.reduce((a, p) => a + p.passCmp, 0)
      t.passYds = mine.reduce((a, p) => a + p.passYds, 0)
      t.ints = mine.reduce((a, p) => a + p.ints, 0)
    }
    if (!t.rushAtt) {
      t.rushAtt = mine.reduce((a, p) => a + p.rushAtt, 0)
      t.rushYds = mine.reduce((a, p) => a + p.rushYds, 0)
    }
    if (t.plays <= 1) t.plays = (t.passAtt + t.sacks + t.rushAtt) || 1
    if (!t.yards) t.yards = t.passYds + t.rushYds
  }
  return { game: g, teams, players: merged }
}

export const isFinal = (g: CfbEspnGame) => /STATUS_FINAL|STATUS_POSTPONED|final/i.test(g.status) || (g.hs !== undefined && g.as !== undefined && /post/i.test(g.status))
export const playedFinal = (g: CfbEspnGame) => g.hs !== undefined && g.as !== undefined && !/STATUS_POSTPONED|STATUS_CANCELED|STATUS_CANCELLED/i.test(g.status)
