import { mateSplitRows, matesOut, oppEffects, type CtxPlayer, type CtxRow, type MateSplitRow } from './context'
import { ctxWeightsFor, type PropLeague, type PropsCtx } from './model'

/** How to read one sport's baked game logs into context rows */
export interface CtxSource<R> {
  league: PropLeague
  players: { id: string; name: string; team: string; pos?: string; rows: R[] }[]
  eid(r: R): string
  date(r: R): number
  team(p: { team: string }, r: R): string
  opp(r: R): string
  /** Possessions (hoops) or offensive plays (football) in this row */
  pace(r: R): number
  /** Value of a market in this row, or null when the market is unknown */
  value(market: string): ((r: R) => number) | null
  /** Positions whose totals make up what an opponent allows in this market (football); every player when omitted */
  posOk?(market: string, pos: string): boolean
}

/** Built once per research file. Every lookup is memoized, so the Props rail can ask for hundreds of players cheaply. */
export class CtxIndex<R> {
  private rowsMemo = new Map<string, CtxPlayer[]>()
  private allowMemo = new Map<string, Map<string, { dev: number; n: number }>>()
  private paceMemo: Map<string, { dev: number; n: number }> | null = null
  private k: number
  constructor(private src: CtxSource<R>) { this.k = src.league === 'NBA' || src.league === 'CBB' ? 6 : 3 }

  players(market: string): CtxPlayer[] {
    let v = this.rowsMemo.get(market)
    if (!v) {
      const fn = this.src.value(market)
      v = fn ? this.src.players.map(p => ({ id: p.id, name: p.name, team: p.team, pos: p.pos, rows: p.rows.map((r): CtxRow => ({ eid: this.src.eid(r), date: this.src.date(r), team: this.src.team(p, r), opp: this.src.opp(r), v: fn(r) })) })) : []
      this.rowsMemo.set(market, v)
    }
    return v
  }
  allowInfo(market: string, opp: string): { dev: number; n: number } {
    let m = this.allowMemo.get(market)
    if (!m) {
      const posOk = this.src.posOk
      const all = this.players(market) as (CtxPlayer & { pos?: string })[]
      m = oppEffects(posOk ? all.filter(p => posOk(market, p.pos ?? '')) : all, this.k)
      this.allowMemo.set(market, m)
    }
    return m.get(opp) ?? { dev: 0, n: 0 }
  }
  paceInfo(opp: string): { dev: number; n: number } {
    if (!this.paceMemo) this.paceMemo = oppEffects(this.src.players.map(p => ({ id: p.id, name: p.name, team: p.team, rows: p.rows.map(r => ({ eid: this.src.eid(r), date: this.src.date(r), team: this.src.team(p, r), opp: this.src.opp(r), v: this.src.pace(r) })) })), this.k)
    return this.paceMemo.get(opp) ?? { dev: 0, n: 0 }
  }
  /** Everything the model may use for this player tonight. Only the validated weights move the number (coeffs.json). */
  ctx(playerId: string, market: string, opp: string, outIds: Set<string>): PropsCtx {
    const all = this.players(market)
    const me = all.find(p => p.id === playerId)
    const c: PropsCtx = { allow: this.allowInfo(market, opp).dev, pace: this.paceInfo(opp).dev }
    if (me && outIds.size) {
      const o = matesOut(me.rows, me.team, all.filter(p => p.id !== playerId && p.team === me.team), outIds)
      c.emp = o.emp; c.xRel = o.xRel
      c.outNames = o.list.map(x => shortName(x.name))
    }
    return c
  }
  mateRows(playerId: string, market: string, line: number, side: 'over' | 'under', outIds: Set<string>, statusOf?: (id: string) => string | undefined): MateSplitRow[] {
    const all = this.players(market)
    const me = all.find(p => p.id === playerId)
    if (!me) return []
    const grp = (pos?: string) => (!pos ? '' : /^(QB|RB|WR|TE)$/.test(pos) ? 'o' : /^(DL|LB|CB|S)$/.test(pos) ? 'd' : /^K$/.test(pos) ? 'k' : '')
    const mine = grp((me as CtxPlayer & { pos?: string }).pos)
    const mates = (all as (CtxPlayer & { pos?: string })[]).filter(p => p.id !== playerId && p.team === me.team && grp(p.pos) === mine).map(p => ({ ...p, out: outIds.has(p.id), status: statusOf?.(p.id) }))
    return mateSplitRows(me.rows, me.team, mates, line, side)
  }
  get weights() { return ctxWeightsFor(this.src.league) }
}

export const shortName = (n: string) => { const parts = n.split(' '); return parts.length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(' ')}` : n }

/** Plain sentences about tonight's matchup for the Insights section: what the opponent allows and how fast it plays. Counted from real games. */
export function ctxNotes(c: PropsCtx | undefined, opp: string, statLabel: string, allowN: number, paceN: number, hoops: boolean): string[] {
  if (!c) return []
  const out: string[] = []
  const pct = (x: number) => `${Math.abs(Math.round(x * 100))}%`
  if (allowN >= 3 && Math.abs(c.allow ?? 0) >= 0.02) out.push(`Teams put up ${pct(c.allow!)} ${c.allow! > 0 ? 'more' : 'less'} ${statLabel} than usual against ${opp} (${allowN} games).`)
  if (paceN >= 3 && Math.abs(c.pace ?? 0) >= 0.02) out.push(`${opp} games run ${pct(c.pace!)} ${c.pace! > 0 ? 'more' : 'fewer'} ${hoops ? 'possessions' : 'plays'} than its opponents' norm (${paceN} games).`)
  return out
}
