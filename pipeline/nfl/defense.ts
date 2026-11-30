import fs from 'node:fs'
import path from 'node:path'
import { num, readCsv } from './csv'
import { RAW } from './load'
import type { PInfo } from './players'
import { DR, type DefCal, type DefGroup, type DefPlayer } from '../../src/nfl/types'

/**
 * Defender profiles from nflverse play by play (CC BY 4.0). For every defender we count, per season, the plays he was on the field
 * (charted participation, published after a season ends) and the credits nflverse records: sacks, solo and assisted tackles on runs and on
 * passes, tackles for loss, interceptions, passes defended and forced fumbles. The current season has credits but no participation, so its
 * snaps are estimated from last season's snap share. Rates are shrunk to the average at the player's position so small samples stay modest.
 */
const SEASONS = [2023, 2024, 2025, 2026]
/** Recent seasons weigh more */
const W: Record<number, number> = { 2023: 0.25, 2024: 0.5, 2025: 1, 2026: 1 }
/** Equivalent snaps of league average behind each rate before the player's own record takes over */
const K = [450, 160, 160, 160, 160, 350, 1500, 600, 1200]
const NEV = 9

export interface SeasonAgg {
  team: string
  snaps: number
  /** Snaps divided by his team's plays in the games he appeared in */
  share: number
  /** Games he was on the field in */
  gp: number
  ev: number[]
}
export interface DefTable {
  seasons: string
  players: Record<string, { s: Record<string, SeasonAgg>; g26: string[] }>
  /** Plays per game for each team's defense in the current season */
  plays26: Record<string, Record<string, number>>
  cal: DefCal
  /** 2025 per player game: [tackles plus assists, sacks, interceptions, snaps], for the report's distribution check */
  pg25: Record<string, Record<string, number[]>>
}

const PBP = ['game_id', 'season', 'season_type', 'play_id', 'defteam', 'play_type', 'pass_attempt', 'rush_attempt', 'sack', 'qb_scramble', 'complete_pass', 'incomplete_pass', 'interception', 'fumble_lost', 'yards_gained', 'touchdown', 'td_team', 'posteam',
  'sack_player_id', 'half_sack_1_player_id', 'half_sack_2_player_id', 'interception_player_id', 'pass_defense_1_player_id', 'pass_defense_2_player_id', 'tackle_for_loss_1_player_id', 'tackle_for_loss_2_player_id', 'forced_fumble_player_1_player_id', 'forced_fumble_player_2_player_id',
  'solo_tackle_1_player_id', 'solo_tackle_2_player_id', 'assist_tackle_1_player_id', 'assist_tackle_2_player_id', 'assist_tackle_3_player_id', 'assist_tackle_4_player_id', 'tackle_with_assist_1_player_id', 'tackle_with_assist_2_player_id']

type Kind = 'run' | 'scram' | 'comp' | 'inc' | 'sack' | 'int'

export async function loadDefTable(): Promise<DefTable> {
  const cache = path.resolve('.cache/nfl', `def_v2_${SEASONS.join('-')}.json`)
  const pbpMtime = Math.max(...SEASONS.map(s => fs.statSync(path.join(RAW, `pbp_${s}.csv.gz`)).mtimeMs))
  if (fs.existsSync(cache) && fs.statSync(cache).mtimeMs > pbpMtime) return JSON.parse(fs.readFileSync(cache, 'utf8')) as DefTable
  const players: DefTable['players'] = {}
  const plays26: DefTable['plays26'] = {}
  const pg25: DefTable['pg25'] = {}
  const get$ = (id: string, season: number, team: string): SeasonAgg => {
    const P = (players[id] ??= { s: {}, g26: [] })
    return (P.s[season] ??= { team, snaps: 0, share: 0, gp: 0, ev: new Array(NEV).fill(0) })
  }
  // League tables, measured over the last two full seasons
  const tkCount: Record<string, number[]> = {}
  const tflN = { run: [0, 0], comp: [0, 0], sack: [0, 0] }
  const pd = [0, 0], ff = [0, 0]
  for (const season of SEASONS) {
    const scrim = new Map<string, string>()
    const teamPlays = new Map<string, number>()
    await readCsv(path.join(RAW, `pbp_${season}.csv.gz`), PBP, g => {
      if (g('season_type') !== 'REG') return
      const pt = g('play_type')
      // Kneels and spikes are not football plays for a defender: counting them made a kneel look like a run lost without a tackle for loss
      if (pt === 'no_play' || pt === 'qb_kneel' || pt === 'qb_spike') return
      const isSack = g('sack') === '1', isScram = g('qb_scramble') === '1'
      const isPass = g('pass_attempt') === '1' || isSack || isScram
      const isRush = g('rush_attempt') === '1' && !isScram
      if (!isPass && !isRush) return
      const gid = g('game_id'), team = g('defteam')
      if (!team) return
      const kind: Kind = isSack ? 'sack' : g('interception') === '1' ? 'int' : isScram ? 'scram' : isRush ? 'run' : g('complete_pass') === '1' ? 'comp' : g('incomplete_pass') === '1' ? 'inc' : ('' as Kind)
      scrim.set(gid + '|' + g('play_id'), team)
      teamPlays.set(gid + '|' + team, (teamPlays.get(gid + '|' + team) ?? 0) + 1)
      if (!kind) return
      const td = g('touchdown') === '1' && g('td_team') === g('posteam')
      const yds = num(g('yards_gained'))
      const credit = (col: string, k: number, v = 1) => {
        const id = g(col)
        if (!id) return
        const a = get$(id, season, team)
        a.ev[k] += v
        if (season === 2026) { const P = players[id]; if (!P.g26.includes(gid)) P.g26.push(gid) }
      }
      if (season === 2025) {
        const bump = (col: string, k: number, v = 1) => { const id = g(col); if (!id) return; const r = ((pg25[id] ??= {})[gid] ??= [0, 0, 0, 0]); r[k] += v }
        for (const c of ['solo_tackle_1_player_id', 'solo_tackle_2_player_id', 'tackle_with_assist_1_player_id', 'tackle_with_assist_2_player_id', 'assist_tackle_1_player_id', 'assist_tackle_2_player_id', 'assist_tackle_3_player_id', 'assist_tackle_4_player_id']) bump(c, 0)
        bump('sack_player_id', 1); bump('half_sack_1_player_id', 1, 0.5); bump('half_sack_2_player_id', 1, 0.5); bump('interception_player_id', 2)
      }
      const run = kind === 'run' || kind === 'scram'
      if (kind === 'sack') { credit('sack_player_id', DR.sack); credit('half_sack_1_player_id', DR.sack, 0.5); credit('half_sack_2_player_id', DR.sack, 0.5) }
      if (kind === 'int') credit('interception_player_id', DR.int)
      if (kind === 'inc') { credit('pass_defense_1_player_id', DR.pd); credit('pass_defense_2_player_id', DR.pd) }
      if (kind !== 'sack') {
        const so = run ? DR.solRun : DR.solPass, as = run ? DR.astRun : DR.astPass
        for (const c of ['solo_tackle_1_player_id', 'solo_tackle_2_player_id', 'tackle_with_assist_1_player_id', 'tackle_with_assist_2_player_id']) credit(c, so)
        for (const c of ['assist_tackle_1_player_id', 'assist_tackle_2_player_id', 'assist_tackle_3_player_id', 'assist_tackle_4_player_id']) credit(c, as)
        if (kind === 'run' || kind === 'scram' || kind === 'comp') { credit('tackle_for_loss_1_player_id', DR.tfl); credit('tackle_for_loss_2_player_id', DR.tfl) }
      }
      credit('forced_fumble_player_1_player_id', DR.ff); credit('forced_fumble_player_2_player_id', DR.ff)
      // League tables from the two latest full seasons
      if (season === 2024 || season === 2025) {
        const hasTfl = g('tackle_for_loss_1_player_id') !== ''
        if (kind === 'run' && yds < 0) { tflN.run[0]++; if (hasTfl) tflN.run[1]++ }
        if (kind === 'comp' && yds < 0) { tflN.comp[0]++; if (hasTfl) tflN.comp[1]++ }
        if (kind === 'sack') { tflN.sack[0]++; if (hasTfl) tflN.sack[1]++ }
        if (kind === 'inc') { pd[0]++; if (g('pass_defense_1_player_id')) pd[1]++ }
        if (g('fumble_lost') === '1') { ff[0]++; if (g('forced_fumble_player_1_player_id')) ff[1]++ }
        if (kind !== 'sack' && kind !== 'inc') {
          const ns = (g('solo_tackle_1_player_id') ? 1 : 0) + (g('solo_tackle_2_player_id') ? 1 : 0)
          const nw = (g('tackle_with_assist_1_player_id') ? 1 : 0) + (g('tackle_with_assist_2_player_id') ? 1 : 0)
          const na = ['assist_tackle_1_player_id', 'assist_tackle_2_player_id', 'assist_tackle_3_player_id', 'assist_tackle_4_player_id'].reduce((t, c) => t + (g(c) ? 1 : 0), 0)
          const cls = ns + nw >= 1 && na === 0 ? 0 : ns + nw === 0 && na >= 2 ? 1 : ns + nw >= 1 && na >= 1 ? 2 : ns + nw === 0 && na === 1 ? 2 : 3
          const key = `${kind}|${td ? 1 : 0}`
          ;(tkCount[key] ??= [0, 0, 0, 0])[cls]++
        }
      }
    })
    if (season === 2026) {
      for (const [k, v] of teamPlays) { const [gid, team] = k.split('|'); (plays26[team] ??= {})[gid] = v }
      continue
    }
    // Snaps from charted participation
    const pf = path.join(RAW, `part_${season}.csv`)
    if (!fs.existsSync(pf)) continue
    const per = new Map<string, number>()
    const appeared = new Map<string, Set<string>>()
    const teamOf = new Map<string, string>()
    await readCsv(pf, ['nflverse_game_id', 'play_id', 'defense_players'], g => {
      const gid = g('nflverse_game_id')
      const key = gid + '|' + g('play_id')
      const team = scrim.get(key)
      if (!team) return
      const list = g('defense_players')
      if (!list) return
      for (const id of list.split(';')) {
        if (!id) continue
        const a = get$(id, season, team)
        a.snaps++
        teamOf.set(id, team)
        const pg = id + '|' + gid
        per.set(pg, (per.get(pg) ?? 0) + 1)
        let s = appeared.get(id); if (!s) appeared.set(id, (s = new Set())); s.add(gid)
        if (a.team !== team) a.team = team
      }
    })
    for (const [id, gs] of appeared) {
      let denom = 0
      const a = players[id].s[season]
      for (const gid of gs) denom += teamPlays.get(gid + '|' + a.team) ?? 0
      a.share = denom ? Math.min(1, a.snaps / denom) : 0
      a.gp = gs.size
      if (season === 2025) for (const gid of gs) { const r = ((pg25[id] ??= {})[gid] ??= [0, 0, 0, 0]); r[3] = per.get(id + '|' + gid) ?? 0 }
    }
  }
  const cal = leagueCal(tkCount, tflN, pd, ff)
  const out: DefTable = { seasons: '2023 to 2026', players, plays26, cal, pg25 }
  fs.mkdirSync(path.dirname(cache), { recursive: true })
  fs.writeFileSync(cache, JSON.stringify(out))
  return out
}

function leagueCal(tk: Record<string, number[]>, tfl: Record<'run' | 'comp' | 'sack', number[]>, pd: number[], ff: number[]): DefCal {
  const norm = (a: number[] | undefined): number[] => { const t = (a ?? [0, 0, 0, 1]).reduce((x, y) => x + y, 0) || 1; return (a ?? [0, 0, 0, 1]).map(x => +(x / t).toFixed(4)) }
  const pick = (kind: string): [number[], number[]] => [norm(tk[`${kind}|0`]), norm(tk[`${kind}|1`])]
  const r = (a: number[]) => +(a[1] / Math.max(1, a[0])).toFixed(4)
  return { seasons: '2024 to 2025', tk: { run: pick('run'), scram: pick('scram'), comp: pick('comp'), int: pick('int') }, tfl: { run: r(tfl.run), comp: r(tfl.comp), sack: r(tfl.sack) }, pd: r(pd), ff: r(ff) }
}

export type Detail = 'DE' | 'DT' | 'OLB' | 'ILB' | 'CB' | 'S'
export function detailOf(pos: string): Detail | null {
  switch (pos) {
    case 'DE': case 'DL': return 'DE'
    case 'DT': case 'NT': return 'DT'
    case 'OLB': return 'OLB'
    case 'ILB': case 'MLB': case 'LB': return 'ILB'
    case 'CB': case 'DB': return 'CB'
    case 'S': case 'SS': case 'FS': case 'SAF': return 'S'
    default: return null
  }
}
export const groupOf = (d: Detail): DefGroup => (d === 'DE' || d === 'DT' ? 'DL' : d === 'OLB' || d === 'ILB' ? 'LB' : d)

export interface Priors { r0: Record<Detail, number[]>; sn: Record<Detail, number> }
/** League average per snap rates by detail position, over players with at least 150 charted snaps in the weighted window */
export function priors(T: DefTable, info: Map<string, PInfo>, w: Record<number, number> = W): Priors {
  const sum: Record<string, { s: number; ev: number[] }> = {}
  for (const [id, P] of Object.entries(T.players)) {
    const d = detailOf(info.get(id)?.pos ?? '')
    if (!d) continue
    let snaps = 0
    const ev = new Array(NEV).fill(0)
    for (const [s, a] of Object.entries(P.s)) { if (Number(s) === 2026) continue; const ww = w[Number(s)] ?? 0; snaps += ww * a.snaps; for (let k = 0; k < NEV; k++) ev[k] += ww * a.ev[k] }
    if (snaps < 150) continue
    const z = (sum[d] ??= { s: 0, ev: new Array(NEV).fill(0) })
    z.s += snaps; for (let k = 0; k < NEV; k++) z.ev[k] += ev[k]
  }
  const r0 = {} as Record<Detail, number[]>
  for (const d of ['DE', 'DT', 'OLB', 'ILB', 'CB', 'S'] as Detail[]) { const z = sum[d]; r0[d] = z ? z.ev.map(e => e / z.s) : new Array(NEV).fill(0.001) }
  return { r0, sn: { DE: 0.55, DT: 0.5, OLB: 0.6, ILB: 0.55, CB: 0.7, S: 0.75 } }
}

/** One roster defender's profile. `depthSn` is the default snap share from his depth chart slot. */
export function profile(row: { id: string; name: string; pos: string; number?: number; status?: string; gsis?: string }, T: DefTable, info: Map<string, PInfo>, pri: Priors, team: string, depthSn: number, wts: Record<number, number> = W): DefPlayer {
  const detail = detailOf(info.get(row.gsis ?? '')?.pos ?? '') ?? detailOf(row.pos) ?? 'ILB'
  const g = groupOf(detail)
  const P = row.gsis ? T.players[row.gsis] : undefined
  const r0 = pri.r0[detail]
  let S = 0
  const E = new Array(NEV).fill(0)
  let snPrev = 0, snYear = 0
  if (P) {
    for (const [ss, a] of Object.entries(P.s)) {
      const s = Number(ss)
      if (s === 2026) continue
      const w = wts[s] ?? 0
      S += w * a.snaps
      for (let k = 0; k < NEV; k++) E[k] += w * a.ev[k]
      if (w > 0 && a.snaps >= 150 && s > snYear) { snYear = s; snPrev = a.share }
    }
    const a26 = P.s['2026']
    if (a26 && wts[2026]) {
      // The current season has credits but no participation: estimate snaps as last season's share (or the depth chart default) of his team's plays since his first credited game
      const plays = T.plays26[a26.team] ?? {}
      const gids = Object.keys(plays)
      const firstIdx = Math.min(...P.g26.map(x => gids.indexOf(x)).filter(i => i >= 0), gids.length)
      let tp = 0
      for (let i = Math.max(0, firstIdx); i < gids.length; i++) tp += plays[gids[i]]
      const sn = snPrev || depthSn
      S += W[2026] * sn * tp
      for (let k = 0; k < NEV; k++) E[k] += W[2026] * a26.ev[k]
    }
  }
  const r = r0.map((p0, k) => +((E[k] + K[k] * p0) / (S + K[k])).toFixed(6))
  const hist = S >= 150
  const sn = snPrev ? 0.65 * snPrev + 0.35 * depthSn : depthSn
  void team
  return { id: row.id, gsis: row.gsis, name: row.name, pos: row.pos, p2: detail, g, number: row.number, status: row.status, sn: +Math.max(0.03, Math.min(0.98, sn)).toFixed(3), r, n: Math.round(S), generic: hist ? undefined : true }
}
