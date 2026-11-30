import fs from 'node:fs'
import path from 'node:path'
import { num, readCsv } from './csv'

/**
 * Loads nflverse play by play (CC BY 4.0, github.com/nflverse/nflverse-data) and, for 2023 and later, the participation file that carries
 * charted coverage, pass rushers and pressure. Raw files live in data/nfl/raw (fetched by scripts/nfl-fetch.mjs, never copied into a build).
 */
export const RAW = path.resolve('data/nfl/raw')

export interface Play {
  /** nflverse game id such as 2025_01_DAL_PHI */
  gid: string
  season: number
  week: number
  /** Regular season only is used for the model */
  off: string
  def: string
  qtr: number
  down: number
  ytg: number
  /** Yards to the opponent goal line */
  yl: number
  /** Seconds left in the game */
  secs: number
  /** Offense score minus defense score before the play */
  diff: number
  /** 1 for a designed rush, 2 for a dropback pass attempt, sack or scramble (dropback), 0 other */
  kind: 0 | 1 | 2
  sack: boolean
  scramble: boolean
  comp: boolean
  inc: boolean
  int: boolean
  fumLost: boolean
  yds: number
  air: number
  yac: number
  td: boolean
  passer: string
  rusher: string
  receiver: string
  epa: number
  qbHit: boolean
  nohuddle: boolean
  /** Charted by participation data. -1 means not charted on this play. */
  man: number
  cov: string
  rushers: number
  press: number
  box: number
  /** Whole play seconds the clock ran, from game seconds change to the next play, filled by the loader when it is clean */
  dt: number
  /** Penalty play (no_play) fields */
  noPlay: boolean
  pt: string
  penOff: boolean
  penYds: number
  penFd: boolean
}

export interface GameRow {
  gid: string; season: number; week: number; type: string; away: string; home: string; awayScore: number; homeScore: number
  spread: number; total: number; awayMl: number; homeMl: number; roof: string; temp: number; wind: number
  awayQb: string; homeQb: string; awayRest: number; homeRest: number; ot: boolean; date: string
}

export interface Dataset { plays: Play[]; games: GameRow[]; kicks: Kick[]; puntNet: number[]; kickStart: number[]; fourth: Fourth[]; drives: DriveRow[]; two: number[] }
export interface Kick { gid: string; season: number; week: number; team: string; kicker: string; dist: number; made: boolean; xp: boolean; wind: number; temp: number; roof: string }
export interface Fourth { yl: number; ytg: number; diff: number; secs: number; qtr: number; act: 0 | 1 | 2 | 3 }
export interface DriveRow { gid: string; season: number; off: string; start: number; end: string; plays: number }

const PBP_COLS = ['game_id', 'season', 'week', 'season_type', 'posteam', 'defteam', 'qtr', 'down', 'ydstogo', 'yardline_100', 'game_seconds_remaining', 'score_differential', 'play_type', 'pass_attempt', 'rush_attempt', 'sack', 'qb_scramble', 'complete_pass', 'incomplete_pass', 'interception', 'fumble_lost', 'yards_gained', 'air_yards', 'yards_after_catch', 'touchdown', 'td_team', 'passer_player_id', 'rusher_player_id', 'receiver_player_id', 'epa', 'qb_hit', 'no_huddle', 'play_id', 'field_goal_result', 'kick_distance', 'kicker_player_id', 'extra_point_result', 'punt_attempt', 'kickoff_attempt', 'penalty', 'wind', 'temp', 'roof', 'drive', 'fixed_drive_result', 'two_point_attempt', 'return_yards', 'touchback', 'fumble_forced', 'penalty_team', 'penalty_yards', 'first_down_penalty', 'two_point_conv_result']
const PART_COLS = ['nflverse_game_id', 'play_id', 'number_of_pass_rushers', 'was_pressure', 'defense_man_zone_type', 'defense_coverage_type', 'defenders_in_box']

export async function loadDataset(seasons: number[], opts: { participation?: boolean } = { participation: true }): Promise<Dataset> {
  const cache = path.resolve('.cache/nfl', `ds_${seasons.join('-')}_${opts.participation === false ? 'np' : 'p'}.json`)
  if (fs.existsSync(cache)) return JSON.parse(fs.readFileSync(cache, 'utf8')) as Dataset
  const plays: Play[] = [], kicks: Kick[] = [], puntNet: number[] = [], kickStart: number[] = [], fourth: Fourth[] = [], drives: DriveRow[] = [], two: number[] = []
  for (const season of seasons) {
    const part = new Map<string, [number, number, number, string, number]>()
    const pf = path.join(RAW, `part_${season}.csv`)
    if (opts.participation !== false && fs.existsSync(pf)) {
      await readCsv(pf, PART_COLS, get => {
        const mz = get('defense_man_zone_type')
        const pr = get('was_pressure')
        part.set(get('nflverse_game_id') + '|' + get('play_id'), [mz === 'MAN_COVERAGE' ? 1 : mz === 'ZONE_COVERAGE' ? 0 : -1, num(get('number_of_pass_rushers')), pr === 'TRUE' ? 1 : pr === 'FALSE' ? 0 : -1, get('defense_coverage_type'), num(get('defenders_in_box'))])
      })
    }
    const seenDrive = new Set<string>()
    let lastKick = ''
    await readCsv(path.join(RAW, `pbp_${season}.csv.gz`), PBP_COLS, get => {
      if (get('season_type') !== 'REG') return
      const pt = get('play_type')
      const gid = get('game_id'), week = num(get('week'))
      const off = get('posteam'), def = get('defteam')
      const secs = num(get('game_seconds_remaining')), diff = num(get('score_differential')), yl = num(get('yardline_100')), down = num(get('down')), ytg = num(get('ydstogo'))
      if (get('two_point_attempt') === '1') { const r = get('two_point_conv_result'); if (r) two.push(r === 'success' ? 1 : 0); return }
      if (get('kickoff_attempt') === '1') { lastKick = gid + '|' + get('drive'); return }
      if (pt === 'field_goal' || get('extra_point_result') !== '') {
        const xp = get('extra_point_result') !== ''
        const res = xp ? get('extra_point_result') : get('field_goal_result')
        if (res === '' ) return
        kicks.push({ gid, season, week, team: off, kicker: get('kicker_player_id'), dist: xp ? 33 : num(get('kick_distance')), made: res === 'made' || res === 'good', xp, wind: num(get('wind')), temp: num(get('temp')), roof: get('roof') })
      }
      if (pt === 'punt' && get('punt_attempt') === '1') {
        const k = num(get('kick_distance')), r = num(get('return_yards'))
        if (k === k) puntNet.push(k - (r === r ? r : 0) - (get('touchback') === '1' ? 20 : 0))
      }
      if (down === 4 && off && (pt === 'pass' || pt === 'run' || pt === 'punt' || pt === 'field_goal')) fourth.push({ yl, ytg, diff, secs, qtr: num(get('qtr')), act: pt === 'punt' ? 1 : pt === 'field_goal' ? 2 : 3 })
      const drv = gid + '|' + get('drive')
      if (off && yl === yl && !seenDrive.has(drv) && (pt === 'pass' || pt === 'run')) {
        seenDrive.add(drv)
        drives.push({ gid, season, off, start: yl, end: get('fixed_drive_result'), plays: 0 })
        if (lastKick === drv) kickStart.push(yl)
      }
      if (!off) return
      const isPass = get('pass_attempt') === '1' || get('sack') === '1' || get('qb_scramble') === '1'
      const isRush = get('rush_attempt') === '1' && get('qb_scramble') !== '1'
      const noPlay = pt === 'no_play'
      const special = pt === 'qb_kneel' || pt === 'qb_spike'
      if (!isPass && !isRush && !noPlay && !special) return
      const p = part.get(gid + '|' + get('play_id'))
      const yds = num(get('yards_gained'))
      plays.push({
        gid, season, week, off, def, qtr: num(get('qtr')), down, ytg, yl, secs, diff,
        kind: noPlay || special ? 0 : isPass ? 2 : 1, sack: get('sack') === '1', scramble: get('qb_scramble') === '1', comp: get('complete_pass') === '1', inc: get('incomplete_pass') === '1',
        int: get('interception') === '1', fumLost: get('fumble_lost') === '1', yds: yds === yds ? yds : 0, air: num(get('air_yards')), yac: num(get('yards_after_catch')),
        td: get('touchdown') === '1' && get('td_team') === off, passer: get('passer_player_id'), rusher: get('rusher_player_id'), receiver: get('receiver_player_id'),
        epa: num(get('epa')), qbHit: get('qb_hit') === '1', nohuddle: get('no_huddle') === '1',
        man: p ? p[0] : -1, cov: p ? p[3] : '', rushers: p ? p[1] : NaN, press: p ? p[2] : -1, box: p ? p[4] : NaN, dt: 0, noPlay, pt, penOff: get('penalty_team') === off, penYds: num(get('penalty_yards')) || 0, penFd: get('first_down_penalty') === '1',
      })
    })
  }
  // Clock burn: seconds between this snap and the next one in the same drive and half
  for (let i = 0; i + 1 < plays.length; i++) {
    const a = plays[i], b = plays[i + 1]
    if (a.gid === b.gid && a.off === b.off && (a.qtr <= 2) === (b.qtr <= 2) && a.qtr === b.qtr || (a.gid === b.gid && a.off === b.off && a.qtr + 1 === b.qtr && a.qtr % 2 === 1)) {
      const d = a.secs - b.secs
      if (d >= 0 && d <= 60) a.dt = d
    }
  }
  const games = await loadGames()
  const ds: Dataset = { plays, games: games.filter(g => seasons.includes(g.season)), kicks, puntNet, kickStart, fourth, drives, two }
  fs.mkdirSync(path.dirname(cache), { recursive: true })
  fs.writeFileSync(cache, JSON.stringify(ds))
  return ds
}

export async function loadGames(): Promise<GameRow[]> {
  const out: GameRow[] = []
  await readCsv(path.join(RAW, 'sched_games.csv'), [], get => {
    out.push({
      gid: get('game_id'), season: num(get('season')), week: num(get('week')), type: get('game_type'), away: get('away_team'), home: get('home_team'),
      awayScore: num(get('away_score')), homeScore: num(get('home_score')), spread: num(get('spread_line')), total: num(get('total_line')),
      awayMl: num(get('away_moneyline')), homeMl: num(get('home_moneyline')), roof: get('roof'), temp: num(get('temp')), wind: num(get('wind')),
      awayQb: get('away_qb_id'), homeQb: get('home_qb_id'), awayRest: num(get('away_rest')), homeRest: num(get('home_rest')), ot: get('overtime') === '1', date: get('gameday'),
    })
  })
  return out
}
