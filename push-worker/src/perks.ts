/**
 * Alerts that only the Perks app uses: your picks, and a nudge before a trivia run ends.
 * A device says it is Perks with prefs.app; the old site's devices never reach this file.
 */
import { inQuiet, type Prefs } from './alerts'
import { isFootball, summaryUrl, type Sport } from './espn'
import { sendPush, type PushSubscriptionJSON, type Vapid } from './webpush'

export interface PickPref { k: string; pid: string; n: string; sport: Sport; st: string; line: number; over: boolean; gid: string; start: number }
interface Dev { id: string; sub: PushSubscriptionJSON; prefs: Prefs }
export interface PerksReport { boxes: string[]; notes: { title: string; body: string; status: number }[] }

export const STAT_NAME: Record<string, string> = { pts: 'points', reb: 'rebounds', ast: 'assists', tpm: 'threes', pra: 'points + rebounds + assists', pr: 'points + rebounds', pa: 'points + assists', ra: 'rebounds + assists', stl: 'steals', blk: 'blocks', tov: 'turnovers', py: 'passing yards', ptd: 'passing TDs', ry: 'rushing yards', cy: 'receiving yards', rec: 'catches', scrim: 'rush + rec yards' }
/** Yards can go back down on a loss, so they only settle at the final */
const YARDS = new Set(['py', 'ry', 'cy', 'scrim'])
const LIMIT = { boxes: 2, windowMs: 6 * 3600e3, keep: 200 }

type Line = Record<string, number>
const KEYS: Record<string, string> = { points: 'pts', rebounds: 'reb', assists: 'ast', steals: 'stl', blocks: 'blk', turnovers: 'tov', 'threePointFieldGoalsMade-threePointFieldGoalsAttempted': 'tpm', passingYards: 'py', passingTouchdowns: 'ptd', rushingYards: 'ry', receivingYards: 'cy', receptions: 'rec' }
/** ESPN summary -> game state and each player's numbers. Only the groups that carry prop stats are read. */
export function parseBox(json: any, sport: Sport): { state: string; where: string; by: Map<string, Line> } {
  const st = json?.header?.competitions?.[0]?.status, by = new Map<string, Line>()
  for (const t of json?.boxscore?.players ?? []) for (const g of t?.statistics ?? []) {
    if (isFootball(sport) && !/^(passing|rushing|receiving)$/.test(g?.name ?? '')) continue
    const at = (g?.keys ?? []).map((k: string) => KEYS[k])
    for (const a of g?.athletes ?? []) {
      const id = String(a?.athlete?.id ?? ''); if (!id || a.didNotPlay || !a.stats?.length) continue
      const o = by.get(id) ?? {}
      at.forEach((k: string | undefined, i: number) => { if (k) o[k] = Number.parseInt(String(a.stats[i]), 10) || 0 })
      by.set(id, o)
    }
  }
  return { state: String(st?.type?.state ?? ''), where: String(st?.type?.shortDetail ?? ''), by }
}
export function statOf(o: Line, k: string): number {
  const n = (x: string) => o[x] || 0
  return k === 'pra' ? n('pts') + n('reb') + n('ast') : k === 'pr' ? n('pts') + n('reb') : k === 'pa' ? n('pts') + n('ast') : k === 'ra' ? n('reb') + n('ast') : k === 'scrim' ? n('ry') + n('cy') : n(k)
}

export interface Call { k: string; mark: string[]; res?: 'W' | 'L' | 'P' | 'past'; title: string; body: string; short: string }
/** What changed for one pick since the last look. Same rules the app grades by. */
export function callPick(p: PickPref, box: { state: string; by: Map<string, Line> }, sent: Set<string>): Call | null {
  if (sent.has(`${p.k}:f`)) return null
  const me = box.by.get(p.pid), end = box.state === 'post', name = STAT_NAME[p.st] ?? p.st, short = `${p.n} ${p.over ? 'over' : 'under'} ${p.line}`, head = `${short} ${name}`
  if (!me) return end ? { k: p.k, mark: [`${p.k}:f`], title: '', body: '', short } : null
  const v = statOf(me, p.st), hit = v > p.line
  if (end) {
    const res = v === p.line ? 'P' : hit === p.over ? 'W' : 'L'
    return { k: p.k, mark: [`${p.k}:f`], res, title: `${res === 'P' ? 'Push' : res === 'W' ? 'Won' : 'Lost'}: ${head}`, body: `Finished with ${v}.`, short }
  }
  if (!hit || sent.has(`${p.k}:h`)) return null
  if (YARDS.has(p.st)) return { k: p.k, mark: [`${p.k}:h`], res: 'past', title: `${p.over ? 'Past the line' : 'Over your line'}: ${head}`, body: `${v} so far. It settles when the game ends.`, short }
  return { k: p.k, mark: [`${p.k}:f`], res: p.over ? 'W' : 'L', title: `${p.over ? 'Won' : 'Lost'}: ${head}`, body: `${v} already.`, short }
}
/** Several picks moving at once become one note */
export function pickNote(calls: Call[]): { title: string; body: string } | null {
  const C = calls.filter(c => c.res); if (!C.length) return null
  if (C.length === 1) return { title: C[0].title, body: C[0].body }
  const n = (r: Call['res'], w: string) => { const x = C.filter(c => c.res === r).length; return x ? `${x} ${w}` : '' }
  return { title: `Your picks: ${[n('W', 'won'), n('L', 'lost'), n('P', 'pushed'), n('past', 'past the line')].filter(Boolean).join(', ')}`, body: C.map(c => c.short).join(', ').slice(0, 300) }
}

/** The old site's notes use emoji, dots and dashes. Perks reads like a person wrote it. */
export const plain = (s: string) => s.replace(/[\p{Extended_Pictographic}\u{FE0F}]/gu, '').trim().replace(/\s*[·•]\s*/g, ', ').replace(/(\d+)-yd/g, '$1 yard').replace(/Tied (\d+)-\d+/, 'Tied at $1').replace('Tip-off', 'Tipoff').replace(/^FINAL\s+/, 'Final: ').replace(/^(\S+) @ (\S+)/, '$1 at $2').replace(/\s*[\u2013\u2014]\s*/g, ', ').replace(/\s+/g, ' ').trim()

const dayIn = (tz: string, now: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date(now)).map(x => [x.type, x.value])); return { day: `${p.year}${p.month}${p.day}`, hour: +p.hour % 24 } }
const dayNo = (d: string) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) / 864e5)
/** 6:30 in the evening, only for someone who has played in the last three days and has not played today */
export function triviaNote(p: Prefs, now: number): { title: string; body: string } | null {
  if (!p.app || p.alerts.trivia === false || !p.tq) return null
  const { day, hour } = dayIn(p.tz, now); if (hour !== 18) return null
  const gap = dayNo(day) - dayNo(p.tq); if (gap < 1 || gap > 3) return null
  return gap === 1 && (p.run ?? 0) > 1 ? { title: `Your ${p.run} day trivia run ends tonight`, body: 'Five questions keeps it going.' } : { title: "Today's trivia is waiting", body: 'Five quick questions.' }
}

const jp = <T>(s: string | null | undefined, d: T): T => { try { return s ? JSON.parse(s) as T : d } catch { return d } }
export async function perksTick(db: D1Database, devs: Dev[], now: number, fetcher: typeof fetch, vapid: Vapid, rep: { removed: string[]; errors: string[]; perks?: PerksReport }, writes: D1PreparedStatement[]) {
  const mine = devs.filter(d => d.prefs.app); if (!mine.length) return
  const out: PerksReport = { boxes: [], notes: [] }; rep.perks = out
  const gone = (id: string) => { rep.removed.push(id.slice(0, 8)); writes.push(db.prepare('DELETE FROM devices WHERE id = ?').bind(id), db.prepare('DELETE FROM alert_log WHERE device_id = ?').bind(id)) }
  const send = async (d: Dev, n: { title: string; body: string }, tag: string, url: string, ttl: number) => {
    try {
      const r = await sendPush(d.sub, { ...n, tag, url, ts: now }, vapid, { ttl, topic: tag, fetcher })
      out.notes.push({ ...n, status: r.status }); if (r.gone) gone(d.id); else if (!r.ok) rep.errors.push(`perks push ${r.status}: ${r.detail ?? ''}`); return r.ok
    } catch (e) { rep.errors.push(`perks push: ${(e as Error).message}`); return false }
  }
  if (new Date(now).getUTCMinutes() === 30) for (const d of mine) { const n = triviaNote(d.prefs, now); if (n && !inQuiet(d.prefs, now)) await send(d, n, 'perks-trivia', './#trivia', 4 * 3600) }

  const live = mine.filter(d => d.prefs.alerts.picks !== false).map(d => ({ d, P: (d.prefs.picks ?? []).filter(p => now >= p.start && now <= p.start + LIMIT.windowMs) })).filter(x => x.P.length)
  if (!live.length) return
  const ids = live.map(x => x.d.id), log = new Map<string, string[]>()
  for (const r of (await db.prepare(`SELECT device_id, kinds FROM alert_log WHERE game_key = 'picks' AND device_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<any>()).results ?? []) log.set(r.device_id, jp(r.kinds, []))
  const games = new Map<string, { sport: Sport; gid: string; at: number }>()
  for (const { d, P } of live) for (const p of P) if (!(log.get(d.id) ?? []).includes(`${p.k}:f`)) games.set(`box:${p.sport}:${p.gid}`, { sport: p.sport, gid: p.gid, at: 0 })
  if (!games.size) return
  const keys = [...games.keys()]
  for (const r of (await db.prepare(`SELECT game_key, updated_at FROM games WHERE game_key IN (${keys.map(() => '?').join(',')})`).bind(...keys).all<any>()).results ?? []) games.get(r.game_key)!.at = r.updated_at
  // A box score is a big file, so look at two games a minute, longest waiting first
  const moved = new Map<string, { d: Dev; calls: Call[] }>()
  await Promise.all([...games].sort((a, b) => a[1].at - b[1].at).slice(0, LIMIT.boxes).map(async ([key, g]) => {
    writes.push(db.prepare("INSERT INTO games (game_key, snap, memo, done, updated_at) VALUES (?1, '{}', '{}', 0, ?2) ON CONFLICT(game_key) DO UPDATE SET updated_at = ?2").bind(key, now))
    try {
      const r = await fetcher(summaryUrl(g.sport, g.gid), { headers: { Accept: 'application/json' }, cf: { cacheTtl: 20 } } as RequestInit); if (!r.ok) throw new Error(String(r.status))
      const box = parseBox(await r.json(), g.sport); out.boxes.push(key); if (box.state !== 'in' && box.state !== 'post') return
      for (const { d, P } of live) { const sent = new Set(log.get(d.id) ?? []), c = P.filter(p => p.gid === g.gid && p.sport === g.sport).map(p => callPick(p, box, sent)).filter((x): x is Call => !!x); if (c.length) { const m = moved.get(d.id) ?? { d, calls: [] }; m.calls.push(...c); moved.set(d.id, m) } }
    } catch (e) { rep.errors.push(`box ${key}: ${(e as Error).message}`) }
  }))
  for (const { d, calls } of moved.values()) {
    const n = pickNote(calls)
    // Quiet hours: it counts as told, so nothing stale goes off in the morning
    if (n && !inQuiet(d.prefs, now) && !await send(d, n, `perks-picks-${calls[0].k}`.slice(0, 32), './#picks', 6 * 3600)) continue
    if (rep.removed.includes(d.id.slice(0, 8))) continue
    writes.push(db.prepare("INSERT INTO alert_log (device_id, game_key, last_at, count, kinds, last_update) VALUES (?1, 'picks', ?2, 1, ?3, 0) ON CONFLICT(device_id, game_key) DO UPDATE SET last_at = ?2, count = count + 1, kinds = ?3").bind(d.id, now, JSON.stringify([...(log.get(d.id) ?? []), ...calls.flatMap(c => c.mark)].slice(-LIMIT.keep))))
  }
}
