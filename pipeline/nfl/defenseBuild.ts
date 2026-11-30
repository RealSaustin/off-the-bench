import { getDefChart, getDefRoster } from './espn'
import { profile, type DefTable, type Priors } from './defense'
import type { PInfo } from './players'
import type { NflInjury } from '../../src/nfl/bundle'
import type { DefPlayer } from '../../src/nfl/types'

import { OUT_STATUS } from '../../src/lib/status'
import { fillShares } from '../../src/nfl/lineup'

export interface TeamDefense { dp: DefPlayer[]; roster: number; out: string[]; note?: string; /** Defenders ruled out, profiled at their usual snap share, for the In/Out switches */ outDp: DefPlayer[] }

/**
 * Builds one team's defender list. Healthy only: ESPN's roster (active group) minus anyone the roster or the game's injury report lists as
 * out, doubtful or on a reserve list. Returns an empty list (and a note) when ESPN has no usable roster, and the sim then credits no individual defenders.
 */
export async function buildTeamDefense(teamId: string, abbr: string, injuries: NflInjury[], T: DefTable, info: Map<string, PInfo>, pri: Priors, espnToGsis: Map<string, string>): Promise<TeamDefense> {
  let roster: Awaited<ReturnType<typeof getDefRoster>> = []
  let chart = new Map<string, { rank: number; nickel: boolean }>()
  try { roster = await getDefRoster(teamId) } catch { return { dp: [], outDp: [], roster: 0, out: [], note: `${abbr}: ESPN roster unavailable, defenders are not credited` } }
  try { chart = await getDefChart(teamId) } catch { /* depth is optional */ }
  const gameInj = new Map(injuries.map(i => [i.id, i.status]))
  const out: string[] = []
  const dp: DefPlayer[] = []
  const outDp: DefPlayer[] = []
  // Suspended, PUP and NFI players usually still hold their depth chart spot, so the chart does not move anyone up.
  // They are built as if healthy and then taken out the way the In/Out switch does it: their snaps go to their own position group.
  // IR and other reserve lists are left alone: ESPN already drops those players from the depth chart.
  const HOLDS_SPOT = /suspen|\bsusp\b|\bpup\b|physically unable|non[- ]?football/i
  const sat = new Set<string>()
  for (const r of roster) {
    const status = gameInj.get(r.id) ?? r.status
    const c = chart.get(r.id)
    const depthSn = c ? (c.rank === 0 ? (c.nickel ? 0.62 : 0.9) : c.rank === 1 ? 0.3 : 0.1) : 0.08
    const gsis = espnToGsis.get(r.id)
    if (OUT_STATUS.test(status) || /practice squad/i.test(status)) {
      if (OUT_STATUS.test(status)) {
        out.push(`${r.name} (${status})`)
        const p = profile({ id: r.id, name: r.name, pos: r.pos, number: r.number, status, gsis }, T, info, pri, abbr, depthSn)
        if (p.sn >= 0.2) outDp.push(p)
        if (HOLDS_SPOT.test(status)) { sat.add(r.id); dp.push(p) }
      }
      continue
    }
    const p = profile({ id: r.id, name: r.name, pos: r.pos, number: r.number, status: status === 'Active' || status === 'Day-To-Day' ? undefined : status, gsis }, T, info, pri, abbr, depthSn)
    dp.push(p)
  }
  dp.sort((a, b) => b.sn - a.sn)
  const kept = dp.filter(p => p.sn >= 0.05).slice(0, 24)
  // Snap shares of one defense add up to 11. The depth chart defaults add up to about 13 to 14, so shrink the part-timers until the total is 11 and the starters keep their weight
  const core = kept.filter(p => p.sn >= 0.7), rest = kept.filter(p => p.sn < 0.7)
  const coreSum = core.reduce((t, p) => t + p.sn, 0), restSum = rest.reduce((t, p) => t + p.sn, 0)
  if (coreSum + restSum > 11 && restSum > 0) {
    const f = Math.max(0.35, (11 - coreSum) / restSum)
    for (const p of rest) p.sn = +Math.max(0.03, p.sn * f).toFixed(3)
  }
  if (sat.size) {
    const before = kept.slice()
    for (let i = kept.length - 1; i >= 0; i--) if (sat.has(kept[i].id)) kept.splice(i, 1)
    for (const g of ['DL', 'LB', 'CB', 'S'] as const) {
      const idx = kept.map((d, i) => (d.g === g ? i : -1)).filter(i => i >= 0)
      if (!idx.length) continue
      const total = before.filter(d => d.g === g).reduce((t, d) => t + d.sn, 0)
      const filled = fillShares(idx.map(i => kept[i].sn), total, idx.map(() => false))
      idx.forEach((i, j) => { kept[i] = { ...kept[i], sn: +filled[j].toFixed(3) } })
    }
    kept.sort((a, b) => b.sn - a.sn)
    // The out profile keeps the snap share he would have had healthy, after the shrink to 11
    for (const o of outDp) { const b = before.find(d => d.id === o.id); if (b) o.sn = b.sn }
  }
  if (kept.length < 11) return { dp: [], outDp: [], roster: roster.length, out, note: `${abbr}: only ${kept.length} healthy defenders on the ESPN roster, defenders are not credited` }
  return { dp: kept, outDp: outDp.sort((a, b) => b.sn - a.sn).slice(0, 10), roster: roster.length, out }
}
