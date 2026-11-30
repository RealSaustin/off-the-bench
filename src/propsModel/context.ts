/**
 * Context for the props hit model, from the same baked game logs the app already loads. Mirrors
 * scripts/props-hit-model/eval_context.py, which fit and validated the weights on held-out games.
 *
 *  allowDev: team level. For each game, a team's total of the stat divided by that team's own norm so far, minus 1.
 *            The opponent's average of that across its games (shrunk) says how much it pushes teams above or below their norm.
 *  paceDev:  the same for possessions (hoops: FGA + 0.44 FTA + TOV) or offensive plays (football: pass plus rush attempts).
 *  emp:      teammates ruled out: his own average without that teammate minus with him (shrunk), weighted by how many of his
 *            last 10 games that teammate played in. An injury he has already been playing through adds nothing.
 *  xRel:     teammates ruled out: the share of the team's recent production of this stat they take with them.
 * Which of these move the number is set per sport in coeffs.json (context). The rest are shown as information only.
 */
export interface CtxRow { eid: string; date: number; team: string; opp: string; v: number }
export interface CtxPlayer { id: string; name: string; team: string; rows: CtxRow[] }

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)

/** Opponent effect for every opponent at once, from team-game totals. k is the shrink (6 hoops, 3 football). */
export function oppEffects(players: CtxPlayer[], k: number): Map<string, { dev: number; n: number }> {
  const tot = new Map<string, { team: string; opp: string; date: number; v: number }>()
  for (const p of players) for (const r of p.rows) {
    if (!Number.isFinite(r.v)) continue
    const key = `${r.team}|${r.eid}`
    const t = tot.get(key)
    if (t) t.v += r.v; else tot.set(key, { team: r.team, opp: r.opp, date: r.date, v: r.v })
  }
  const games = [...tot.values()].sort((a, b) => a.date - b.date)
  const norm = new Map<string, { n: number; s: number }>()
  const eff = new Map<string, { n: number; s: number }>()
  let i = 0
  while (i < games.length) {
    // one date at a time: a game only sees norms from earlier dates
    let j = i
    while (j < games.length && games[j].date === games[i].date) j++
    const day = games.slice(i, j)
    const adds: [string, string, number, number | null][] = day.map(g => {
      const nw = norm.get(g.team)
      let rr: number | null = nw && nw.n >= 3 && nw.s / nw.n > 1e-6 ? g.v / (nw.s / nw.n) - 1 : null
      if (rr !== null) rr = Math.max(-0.8, Math.min(1.5, rr))
      return [g.team, g.opp, g.v, rr]
    })
    for (const [team, opp, v, rr] of adds) {
      if (rr !== null) { const e = eff.get(opp) ?? { n: 0, s: 0 }; e.n++; e.s += rr; eff.set(opp, e) }
      const nw = norm.get(team) ?? { n: 0, s: 0 }; nw.n++; nw.s += v; norm.set(team, nw)
    }
    i = j
  }
  const out = new Map<string, { dev: number; n: number }>()
  for (const [o, e] of eff) out.set(o, { dev: e.n >= 2 ? (e.s / e.n) * (e.n / (e.n + k)) : 0, n: e.n })
  return out
}

export interface MateOut { id: string; name: string; w: number; delta: number; withN: number; withoutN: number; share: number }

/**
 * Teammates ruled out tonight and what their absence has meant for this player. `rows` are his games for this market (oldest first),
 * `team` his current team, `mates` everyone else in the logs, `outIds` the teammates who sit by the injury rule.
 */
export function matesOut(rows: CtxRow[], team: string, mates: CtxPlayer[], outIds: Set<string>): { emp: number; xRel: number; list: MateOut[] } {
  const list: MateOut[] = []
  if (!outIds.size || rows.length < 5) return { emp: 0, xRel: 0, list }
  const l10 = rows.slice(-10)
  // team totals over its last 10 games, from everyone in the logs
  const teamTot = new Map<string, { date: number; v: number }>()
  for (const m of mates) for (const r of m.rows) if (r.team === team) { const t = teamTot.get(r.eid) ?? { date: r.date, v: 0 }; t.v += r.v; teamTot.set(r.eid, t) }
  for (const r of rows) if (r.team === team) { const t = teamTot.get(r.eid) ?? { date: r.date, v: 0 }; t.v += r.v; teamTot.set(r.eid, t) }
  const tt = mean([...teamTot.values()].sort((a, b) => a.date - b.date).slice(-10).map(t => t.v))
  let emp = 0, xRel = 0
  for (const m of mates) {
    if (!outIds.has(m.id) || m.team !== team) continue
    const mine = m.rows.filter(r => r.team === team)
    if (!mine.length) continue
    const played = new Set(mine.map(r => r.eid))
    const since = Math.min(...mine.map(r => r.date))
    const w = l10.filter(r => played.has(r.eid)).length / l10.length
    if (w <= 0) continue
    const withV: number[] = [], wo: number[] = []
    for (const r of rows) {
      if (r.team !== team || r.date < since) continue
      ;(played.has(r.eid) ? withV : wo).push(r.v)
    }
    const delta = wo.length && withV.length ? (mean(wo) - mean(withV)) * (wo.length / (wo.length + 4)) : 0
    const share = tt > 1e-6 ? mean(m.rows.slice(-10).map(r => r.v)) / tt : 0
    emp += w * delta
    xRel += w * share
    list.push({ id: m.id, name: m.name, w, delta, withN: withV.length, withoutN: wo.length, share })
  }
  return { emp, xRel: Math.min(xRel, 0.8), list }
}

export interface MateSplitRow { id: string; name: string; out: boolean; status?: string; with: { hit: number; n: number; avg: number }; without: { hit: number; n: number; avg: number } }

/**
 * Linemate style with and without rows for the sheet, at the shown line and side. A game counts as without a teammate when his team
 * played it, the teammate was already on the team, and the teammate has no log for it. Real games only, nothing estimated.
 */
export function mateSplitRows(rows: CtxRow[], team: string, mates: (CtxPlayer & { status?: string; out?: boolean })[], line: number, side: 'over' | 'under', max = 4): MateSplitRow[] {
  const hitOf = (vs: number[]) => ({ hit: vs.filter(v => (side === 'over' ? v > line : v < line)).length, n: vs.length, avg: mean(vs) })
  const cand = mates.filter(m => m.team === team).map(m => {
    const mine = m.rows.filter(r => r.team === team)
    const played = new Set(mine.map(r => r.eid))
    const since = mine.length ? Math.min(...mine.map(r => r.date)) : Infinity
    const withV: number[] = [], wo: number[] = []
    for (const r of rows) {
      if (r.team !== team || r.date < since) continue
      ;(played.has(r.eid) ? withV : wo).push(r.v)
    }
    const recent = mine.slice(-10).length
    return { m, withV, wo, recent }
  }).filter(c => c.withV.length >= 2 && (c.wo.length >= 1 || c.m.out))
  // teammates ruled out first, then the ones whose absence moved him the most with a real sample
  cand.sort((a, b) => Number(!!b.m.out) - Number(!!a.m.out) || (b.wo.length >= 2 ? 1 : 0) - (a.wo.length >= 2 ? 1 : 0) || Math.abs(mean(b.wo) - mean(b.withV)) - Math.abs(mean(a.wo) - mean(a.withV)) || b.recent - a.recent)
  return cand.slice(0, max).map(c => ({ id: c.m.id, name: c.m.name, out: !!c.m.out, status: c.m.status, with: hitOf(c.withV), without: hitOf(c.wo) }))
}
