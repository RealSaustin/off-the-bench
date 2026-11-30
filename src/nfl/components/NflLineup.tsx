import { useNfl } from '../store'
import type { NflSlateGame } from '../bundle'
import type { NflPlayer, TeamSim } from '../types'
import { tcolor } from '../lib'
import { isOutStatus } from '../lineup'
import { LineupPanel, type LineupRow, type LineupTeam } from '../../components/LineupPanel'

const pct = (x: number) => `${Math.round(x * 100)}%`

interface Use { role: string; text: string; key: number }
/** What a player does in one lineup: his slot and the share that drives his props */
function usage(sim: TeamSim, id: string): Use | null {
  if (sim.qb.id === id) return { role: 'QB1', text: 'Starting QB', key: 1 }
  const rb = sim.rbs.findIndex(p => p.id === id)
  if (rb >= 0) { const p = sim.rbs[rb]; return { role: `RB${rb + 1}`, text: `${pct(p.rush)} carries · ${pct(p.tgt)} targets`, key: p.rush + p.tgt } }
  const rec = sim.rec.filter(p => p.id === id)[0]
  if (rec) { const n = sim.rec.filter(p => p.pos === rec.pos).indexOf(rec) + 1; return { role: `${rec.pos}${n}`, text: `${pct(rec.tgt)} targets`, key: rec.tgt } }
  if (sim.k.id === id) return { role: 'K', text: 'Kicker', key: 1 }
  const d = sim.dp?.find(x => x.id === id)
  if (d) return { role: d.p2 ?? d.pos, text: `${pct(d.sn)} snaps`, key: d.sn }
  return null
}

function teamRows(side: 'home' | 'away', base: NflSlateGame, cur: NflSlateGame, ov: Record<string, 'in' | 'out'>): LineupTeam {
  const bs = side === 'home' ? base.homeSim : base.awaySim, cs = side === 'home' ? cur.homeSim : cur.awaySim
  const rows = base.depth[side], bench = base.bench?.[side]
  const info = side === 'home' ? base.home : base.away
  const any = Object.keys(ov).length > 0
  const benchDef = new Set((bench?.def ?? []).map(d => d.id))
  const row = (id: string, name: string, pos: string, status?: string, title?: string): LineupRow => {
    const r = rows.find(x => x.id === id)
    const isDefault = r ? !isOutStatus(r.status) : !!bs.dp?.some(d => d.id === id) || (!!status && !isOutStatus(status) && !benchDef.has(id))
    const defIn = isDefault
    const isIn = ov[id] ? ov[id] === 'in' : defIn
    const switched = !!ov[id] && (ov[id] === 'in') !== defIn
    const b = usage(bs, id), c = usage(cs, id)
    const moved = any && !switched && (b?.text !== c?.text || b?.role !== c?.role)
    let detail: string | undefined
    if (c) detail = `${c.text}${(moved || switched) ? (b ? ` (default ${b.role === c.role ? '' : `${b.role}, `}${b.text})` : ' (default: not in the lineup)') : ''}`
    else if (b) detail = `Not playing (default ${b.text})`
    else if (isIn && r && !isOutStatus(r.status)) detail = 'Depth chart backup, steps in if someone above him sits'
    const canIn = !!r || benchDef.has(id) || !!bs.dp?.some(d => d.id === id)
    const locked = !canIn && !b && !c
    if (locked) detail = /^(OT|T|G|C|OL|LS|P)$/.test(pos) ? 'Line and special teams are team level in the model, no switch' : 'No profile in the model, no switch'
    return { id, name, role: c?.role ?? b?.role ?? pos, status, defIn, isIn, canIn, switched, moved, detail, title, locked }
  }
  const seen = new Set<string>()
  const report: LineupRow[] = []
  for (const i of base.injuries.filter(x => x.team === side)) {
    if (seen.has(i.id)) continue
    seen.add(i.id); report.push(row(i.id, i.name, i.pos, i.status, i.detail))
  }
  report.sort((x, y) => Number(isOutStatus(y.status)) - Number(isOutStatus(x.status)))
  const off: NflPlayer[] = [bs.qb, ...bs.rbs, ...bs.rec].filter(p => !p.generic || rows.some(r => r.id === p.id))
  const healthy: LineupRow[] = []
  for (const p of off) if (!seen.has(p.id)) { seen.add(p.id); healthy.push(row(p.id, p.name, p.pos)) }
  // The next man up at QB, so the backup QB question is one tap
  const qb2 = rows.find(r => r.pos === 'QB' && !seen.has(r.id) && !isOutStatus(r.status))
  if (qb2) { seen.add(qb2.id); healthy.push(row(qb2.id, qb2.name, 'QB')) }
  for (const d of (bs.dp ?? []).slice(0, 14)) if (!seen.has(d.id)) { seen.add(d.id); healthy.push(row(d.id, d.name, d.pos)) }
  // Anyone switched who is not listed above (a deeper backup from a shared link)
  for (const id of Object.keys(ov)) if (!seen.has(id)) { const r = rows.find(x => x.id === id); if (r) { seen.add(id); healthy.push(row(id, r.name, r.pos, r.status === 'Active' ? undefined : r.status)) } }
  return { abbr: info.abbr, name: info.name, color: tcolor(info), report, healthy }
}

/** The NFL game page's In/Out list. Switches are per game and ride in the URL (?nio=). */
export default function NflLineup({ gameId }: { gameId: string }) {
  const s = useNfl()
  const base = s.baseGame(gameId), cur = s.game(gameId)
  if (!base || !cur) return null
  const ov = s.lineup(gameId)
  const teams = [teamRows('away', base, cur, ov), teamRows('home', base, cur, ov)]
  const count = teams.reduce((n, t) => n + [...t.report, ...t.healthy].filter(r => r.switched).length, 0)
  const toggle = (id: string, toIn: boolean) => {
    const r = teams.flatMap(t => [...t.report, ...t.healthy]).find(x => x.id === id)
    if (r) s.setSwitch(gameId, id, toIn === r.defIn ? null : toIn ? 'in' : 'out')
  }
  return (
    <LineupPanel teams={teams} onToggle={toggle} count={count} onReset={() => s.resetLineup(gameId)} pending={s.pending.includes(gameId)}
      note="Defaults follow the injury report: Questionable plays; Out, Doubtful, IR, suspended, PUP and NFI sit. The next man on the depth chart steps in with his own shrunk profile (a backup QB throws with his own numbers), and target, carry and snap shares go to the players left in proportion." />
  )
}
