import { CtxIndex } from './ctxIndex'
import { ymdET, type PropLeague } from './model'
import type { ResearchData } from '../research/data'
import type { GameRow } from '../research/types'
import { RESEARCH_STATS } from '../research/stats'
import type { GlRow, ResFile } from '../nfl/research'
import { R_STATS } from '../nfl/research'
import type { NflSlateGame } from '../nfl/bundle'

const idxMemo = new WeakMap<object, CtxIndex<unknown>>()

/** NBA and CBB: games he actually played (minutes over zero), as the Props rail counts them */
export function hoopsCtxIndex(data: ResearchData, league: PropLeague): CtxIndex<GameRow> {
  const hit = idxMemo.get(data) as CtxIndex<GameRow> | undefined
  if (hit) return hit
  const idx = new CtxIndex<GameRow>({
    league,
    players: data.players.map(p => ({ id: p.id, name: p.name, team: p.team, pos: p.pos, rows: p.rows.filter(r => r.min > 0) })),
    eid: r => String(r.eventId), date: r => r.date, team: (_p, r) => r.team, opp: r => r.opp,
    pace: r => r.fga + 0.44 * r.fta + r.tov,
    value: m => RESEARCH_STATS.find(s => s.id === m)?.value ?? null,
  })
  idxMemo.set(data, idx as CtxIndex<unknown>)
  return idx
}

const ymdMemo = new Map<string, number>()
const ymdOf = (iso: string) => { let v = ymdMemo.get(iso); if (v === undefined) { v = ymdET(Date.parse(iso)); ymdMemo.set(iso, v) } return v }

/** NFL and CFB: the logs carry no team per row, so every row is his current team (same as the validation) */
export function fbCtxIndex(res: ResFile, league: PropLeague): CtxIndex<GlRow> {
  const hit = idxMemo.get(res) as CtxIndex<GlRow> | undefined
  if (hit) return hit
  const idx = new CtxIndex<GlRow>({
    league, players: res.players,
    eid: r => r.id, date: r => ymdOf(r.date), team: p => p.team, opp: r => r.opp,
    pace: r => (r.stats.passingAttempts ?? 0) + (r.stats.rushingAttempts ?? 0),
    value: m => R_STATS.find(s => s.id === m)?.value ?? null,
    posOk: (m, pos) => R_STATS.find(s => s.id === m)?.pos.includes(pos) ?? false,
  })
  idxMemo.set(res, idx as CtxIndex<unknown>)
  return idx
}

/** Football injury words that mean he sits */
export const FB_OUT = /^(out|injured reserve|doubtful|susp|ir\b)/i

/** Teammates ESPN lists as out, doubtful, on injured reserve or suspended for this game */
export function fbOut(g: Pick<NflSlateGame, 'home' | 'injuries'>, team: string): Set<string> {
  const sideKey = g.home.abbr === team ? 'home' : 'away'
  return new Set((g.injuries ?? []).filter(i => i.team === sideKey && FB_OUT.test(i.status)).map(i => i.id))
}
export const fbStatus = (g: Pick<NflSlateGame, 'injuries'>, id: string): string | undefined => (g.injuries ?? []).find(x => x.id === id)?.status
