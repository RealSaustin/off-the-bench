/**
 * Off the Bench push alerts. Cloudflare Worker (free plan) + D1.
 *   POST /subscribe   { deviceId, subscription, prefs }
 *   POST /prefs       { deviceId, prefs }
 *   POST /unsubscribe { deviceId }
 *   POST /test        { deviceId }
 *   GET  /health
 * Cron (every minute): poll ESPN only for followed games, diff, send Web Push.
 *   Team news: one followed team per minute whose last check is 10+ minutes old (ESPN news feed + injuries).
 */
import { compose, diffSnap, inQuiet, playEvents, rateLimit, wanted, type Ev, type Log, type Memo, type Note, type Prefs } from './alerts'
import { eventUrl, gameKey, isFootball, lastPlayOf, parseEvent, parseSchedule, parseSummaryPlays, scheduleUrl, summaryUrl, type SchedGame, type Snap, type Sport } from './espn'
import { cleanPrefs } from './prefs'
import { injuriesUrl, injuryChanges, isBreaking, newsItem, newsUrl, parseInjuries, parseNews, planNews, seedInjuries, NEWS_RATE, type InjMemo, type NewsItem, type NewsLog } from './news'
import { perksTick, plain, type PerksReport } from './perks'
import { sendPush, type PushSubscriptionJSON, type Vapid } from './webpush'

export interface Env {
  DB: D1Database
  VAPID_PUBLIC: string
  VAPID_PRIVATE: string
  VAPID_SUBJECT: string
  ALLOWED_ORIGINS: string
  /** dev only: accept any https/http endpoint (local mock push service) */
  DEV_ANY_ENDPOINT?: string
}

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function cors(req: Request, env: Env): Record<string, string> | null {
  const o = req.headers.get('Origin')
  if (!o) return null
  const ok = env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean).includes(o)
  return ok ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : null
}
const json = (body: unknown, status: number, h: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...h } })

function validSub(s: any, env: Env): PushSubscriptionJSON | null {
  try {
    const u = new URL(String(s?.endpoint))
    const devOk = env.DEV_ANY_ENDPOINT === '1' && (u.protocol === 'http:' || u.protocol === 'https:')
    if (!devOk && (u.protocol !== 'https:' || !PUSH_HOSTS.some(r => r.test(u.hostname)))) return null
    const p = String(s?.keys?.p256dh ?? ''), a = String(s?.keys?.auth ?? '')
    if (!/^[A-Za-z0-9_-]{80,100}$/.test(p) || !/^[A-Za-z0-9_-]{16,32}$/.test(a)) return null
    return { endpoint: u.href, keys: { p256dh: p, auth: a } }
  } catch { return null }
}
const vapidOf = (env: Env): Vapid => ({ publicKey: env.VAPID_PUBLIC, privateKey: env.VAPID_PRIVATE, subject: env.VAPID_SUBJECT })

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url)
  const h = cors(req, env)
  if (req.method === 'OPTIONS') return h ? new Response(null, { status: 204, headers: h }) : new Response(null, { status: 403 })
  if (url.pathname === '/health') return json({ ok: true, vapidPublicKey: env.VAPID_PUBLIC }, 200, h ?? {})
  if (!h) return json({ error: 'origin not allowed' }, 403)
  if (req.method !== 'POST') return json({ error: 'method' }, 405, h)
  const text = await req.text()
  if (text.length > 24_000) return json({ error: 'too large' }, 413, h)
  let body: any; try { body = JSON.parse(text) } catch { return json({ error: 'bad json' }, 400, h) }
  const id = String(body?.deviceId ?? '')
  if (!UUID.test(id)) return json({ error: 'bad device id' }, 400, h)
  const now = Date.now()
  switch (url.pathname) {
    case '/subscribe': {
      const sub = validSub(body.subscription, env)
      if (!sub) return json({ error: 'bad subscription' }, 400, h)
      const prefs = cleanPrefs(body.prefs)
      // one row per endpoint: a re-subscribe from the same browser replaces its old device id
      await env.DB.batch([
        env.DB.prepare('DELETE FROM devices WHERE endpoint = ? AND id <> ?').bind(sub.endpoint, id),
        env.DB.prepare(`INSERT INTO devices (id, endpoint, p256dh, auth, prefs, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
          ON CONFLICT(id) DO UPDATE SET endpoint = ?2, p256dh = ?3, auth = ?4, prefs = ?5, updated_at = ?6`).bind(id, sub.endpoint, sub.keys.p256dh, sub.keys.auth, JSON.stringify(prefs), now),
      ])
      return json({ ok: true, teams: prefs.teams.length, games: prefs.games.length }, 200, h)
    }
    case '/prefs': {
      const prefs = cleanPrefs(body.prefs)
      const r = await env.DB.prepare('UPDATE devices SET prefs = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(prefs), now, id).run()
      return r.meta.changes ? json({ ok: true }, 200, h) : json({ error: 'not subscribed' }, 404, h)
    }
    case '/unsubscribe': {
      await env.DB.batch([env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(id), env.DB.prepare('DELETE FROM alert_log WHERE device_id = ?').bind(id), env.DB.prepare('DELETE FROM news_log WHERE device_id = ?').bind(id)])
      return json({ ok: true }, 200, h)
    }
    case '/test': {
      const d = await env.DB.prepare('SELECT endpoint, p256dh, auth, prefs, test_at FROM devices WHERE id = ?').bind(id).first<any>()
      if (!d) return json({ error: 'not subscribed' }, 404, h)
      if (now - d.test_at < 30_000) return json({ error: 'slow down' }, 429, h)
      await env.DB.prepare('UPDATE devices SET test_at = ? WHERE id = ?').bind(now, id).run()
      const r = await sendPush({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, parse<any>(d.prefs, {}).app === 'perks' ? { title: 'Alerts are on', body: 'This is what one looks like.', tag: 'perks-test', url: './#alerts' } : { title: 'Alerts are on ✅', body: 'Off the Bench will ping you for your teams and reminders.', tag: 'otb-test', url: './#/more' }, vapidOf(env), { ttl: 600 })
      if (r.gone) await env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(id).run()
      if (!r.ok) console.log(JSON.stringify({ test: r.status, host: new URL(d.endpoint).host, detail: r.detail }))
      return json({ ok: r.ok, status: r.status }, r.ok ? 200 : 502, h)
    }
  }
  return json({ error: 'not found' }, 404, h)
}

// ---------------- cron ----------------
export const LIMITS = { polls: 15, playFetches: 4, schedules: 1, pushes: 12, schedTtlMs: 12 * 3600e3, soonMs: 10.5 * 60e3, windowMs: 6 * 3600e3 }
interface Device { id: string; sub: PushSubscriptionJSON; prefs: Prefs }
interface GameRef { sport: Sport; id: string; key: string; start: number; away: string; home: string; teamKeys: Set<string>; reminders: Set<string> }
export interface TickReport { devices: number; games: number; polled: string[]; events: Record<string, Ev[]>; sent: { device: string; game: string; title: string; body: string; status: number }[]; removed: string[]; schedules: string[]; errors: string[]; news?: { team: string; seeded: boolean; fresh: number; items: string[]; sent: number }; perks?: PerksReport }

const parse = <T>(s: string | null | undefined, d: T): T => { try { return s ? JSON.parse(s) as T : d } catch { return d } }
async function getJson(url: string, fetcher: typeof fetch): Promise<any> {
  const r = await fetcher(url, { headers: { Accept: 'application/json' }, cf: { cacheTtl: 20 } } as RequestInit)
  if (!r.ok) throw new Error(`${r.status} ${url.replace(/^https:\/\/[^/]+/, '')}`)
  return r.json()
}

export async function tick(env: Env, now = Date.now(), fetcher: typeof fetch = fetch): Promise<TickReport> {
  const rep: TickReport = { devices: 0, games: 0, polled: [], events: {}, sent: [], removed: [], schedules: [], errors: [] }
  const devs: Device[] = ((await env.DB.prepare('SELECT id, endpoint, p256dh, auth, prefs FROM devices').all<any>()).results ?? [])
    .map(r => ({ id: r.id, sub: { endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, prefs: cleanPrefs(parse(r.prefs, {}), true) }))
  rep.devices = devs.length
  if (!devs.length) return rep
  const byId = new Map(devs.map(d => [d.id, d]))
  const teamFans = new Map<string, Set<string>>()
  const games = new Map<string, GameRef>()
  const ref = (sport: Sport, id: string, start: number, away: string, home: string) => {
    const key = gameKey(sport, id)
    let g = games.get(key)
    if (!g) { g = { sport, id, key, start, away, home, teamKeys: new Set(), reminders: new Set() }; games.set(key, g) }
    return g
  }
  for (const d of devs) {
    for (const t of d.prefs.teams) { const k = `${t.sport}:${t.id}`; if (!teamFans.has(k)) teamFans.set(k, new Set()); teamFans.get(k)!.add(d.id) }
    for (const g of d.prefs.games) ref(g.sport, g.id, g.start, g.away, g.home).reminders.add(d.id)
  }
  // Team schedules: stored copy; refresh the stalest one per tick
  const sched = new Map<string, { games: SchedGame[]; at: number }>()
  for (const r of (await env.DB.prepare('SELECT team_key, games, fetched_at FROM team_sched').all<any>()).results ?? []) sched.set(r.team_key, { games: parse(r.games, []), at: r.fetched_at })
  const writes: D1PreparedStatement[] = []
  const stale = [...teamFans.keys()].filter(k => !sched.has(k) || now - sched.get(k)!.at > LIMITS.schedTtlMs).sort((a, b) => (sched.get(a)?.at ?? 0) - (sched.get(b)?.at ?? 0)).slice(0, LIMITS.schedules)
  for (const k of stale) {
    const [sport, id] = k.split(':') as [Sport, string]
    try {
      const list = parseSchedule(await getJson(scheduleUrl(sport, id), fetcher)).filter(g => g.start > now - LIMITS.windowMs && g.start < now + 14 * 86400e3)
      sched.set(k, { games: list, at: now }); rep.schedules.push(k)
      writes.push(env.DB.prepare('INSERT INTO team_sched (team_key, games, fetched_at) VALUES (?, ?, ?) ON CONFLICT(team_key) DO UPDATE SET games = excluded.games, fetched_at = excluded.fetched_at').bind(k, JSON.stringify(list), now))
    } catch (e) { rep.errors.push(`schedule ${k}: ${(e as Error).message}`) }
  }
  await newsTick(env, devs, now, fetcher, rep, writes)
  await perksTick(env.DB, devs, now, fetcher, vapidOf(env), rep, writes).catch(e => { rep.errors.push(`perks: ${(e as Error).message}`) })
  for (const [k] of teamFans) for (const g of sched.get(k)?.games ?? []) ref(k.split(':')[0] as Sport, g.id, g.start, g.away, g.home).teamKeys.add(k)
  // Only games in their window: from 11 minutes before the start to 6 hours after
  const active = [...games.values()].filter(g => now >= g.start - 11 * 60e3 && now <= g.start + LIMITS.windowMs)
  rep.games = active.length
  if (!active.length) { if (writes.length) await env.DB.batch(writes); return rep }
  const stored = new Map<string, { snap: Snap; memo: Memo; done: number }>()
  const keys = active.map(g => g.key)
  for (const r of (await env.DB.prepare(`SELECT game_key, snap, memo, done FROM games WHERE game_key IN (${keys.map(() => '?').join(',')})`).bind(...keys).all<any>()).results ?? [])
    stored.set(r.game_key, { snap: parse(r.snap, null as any), memo: parse(r.memo, {}), done: r.done })
  const logs = new Map<string, Log>()
  for (const r of (await env.DB.prepare(`SELECT device_id, game_key, last_at, count, kinds, last_update FROM alert_log WHERE game_key IN (${keys.map(() => '?').join(',')})`).bind(...keys).all<any>()).results ?? [])
    logs.set(`${r.device_id}|${r.game_key}`, { lastAt: r.last_at, count: r.count, kinds: parse(r.kinds, []), lastUpdate: r.last_update })

  const fansOf = (g: GameRef) => { const s = new Set<string>(); for (const k of g.teamKeys) for (const d of teamFans.get(k) ?? []) s.add(d); for (const d of g.reminders) if (byId.get(d)?.prefs.app) s.add(d); return s }
  const wantsPlays = (g: GameRef) => [...fansOf(g)].some(id => { const a = byId.get(id)!.prefs.alerts; return a.big || a.score === 'all' })
  const gameEvents = new Map<string, { g: GameRef; snap: Snap; evs: Ev[] }>()
  let polls = 0, playFetches = 0
  for (const g of active.sort((a, b) => a.start - b.start)) {
    const st = stored.get(g.key)
    if (st?.done) continue
    const evs: Ev[] = []
    if (now < g.start && now >= g.start - LIMITS.soonMs) evs.push({ kind: 'soon' })
    let snap = st?.snap
    if (now >= g.start - 60e3 && polls < LIMITS.polls) {
      polls++
      try {
        const raw = await getJson(eventUrl(g.sport, g.id), fetcher)
        const next = parseEvent(raw, g.sport)
        if (next) {
          rep.polled.push(g.key)
          const memo: Memo = { ...(st?.memo ?? {}) }
          const scored = !!st?.snap && (st.snap.home.score !== next.home.score || st.snap.away.score !== next.away.score)
          evs.push(...diffSnap(st?.snap, next, memo))
          // Football big plays. The scoreboard names the latest play; the full list (site.api summary, ~370KB) is only
          // fetched when the ball changed hands or someone scored, so turnovers and TDs between polls are not missed.
          if (isFootball(g.sport) && next.state === 'in' && next.last && wantsPlays(g)) {
            if (memo.lastPlay == null) { memo.lastPlay = next.last.id; memo.lastTeam = next.last.team } // baseline: no history
            else if (next.last.id !== memo.lastPlay) {
              let fresh = [lastPlayOf(raw)!].filter(p => p && !p.turnover)
              if ((scored || next.last.team !== memo.lastTeam) && playFetches < LIMITS.playFetches) {
                playFetches++
                try {
                  const all = parseSummaryPlays(await getJson(summaryUrl(g.sport, g.id), fetcher))
                  const i = all.findIndex(p => p.id === memo.lastPlay)
                  if (i >= 0) fresh = all.slice(i + 1)
                } catch (e) { rep.errors.push(`plays ${g.key}: ${(e as Error).message}`) }
              }
              evs.push(...playEvents(fresh, next))
              memo.lastPlay = next.last.id; memo.lastTeam = next.last.team
            }
          }
          const changed = !st || JSON.stringify(st.snap) !== JSON.stringify(next) || JSON.stringify(st.memo) !== JSON.stringify(memo)
          if (changed) writes.push(env.DB.prepare('INSERT INTO games (game_key, snap, memo, done, updated_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(game_key) DO UPDATE SET snap = ?2, memo = ?3, done = ?4, updated_at = ?5')
            .bind(g.key, JSON.stringify(next), JSON.stringify(memo), next.state === 'post' && memo.finalSent ? 1 : 0, now))
          snap = next
        }
      } catch (e) { rep.errors.push(`event ${g.key}: ${(e as Error).message}`) }
    }
    if (evs.length) { rep.events[g.key] = evs; gameEvents.set(g.key, { g, snap: snap ?? placeholder(g), evs }) }
  }
  // Per device: filter, quiet hours, rate-limit, coalesce into one note per device and game
  const plan: { d: Device; g: GameRef; note: Note; log?: Log }[] = []
  for (const { g, snap, evs } of gameEvents.values()) {
    const fans = fansOf(g)
    for (const id of new Set([...fans, ...g.reminders])) {
      const d = byId.get(id); if (!d) continue
      const follow = { team: fans.has(id), reminder: g.reminders.has(id) }
      const log = logs.get(`${id}|${g.key}`)
      let mine = evs.filter(e => wanted(e, d.prefs, follow, g.sport))
      if (mine.length && inQuiet(d.prefs, now)) mine = []
      // A score alert sent just before a period break: the break note replaces it silently instead of pinging twice
      const last = log && now - log.lastAt < 120_000 ? log.kinds.find(k => k.startsWith('t:'))?.slice(2) : undefined
      const recent = last && /^(TD|FG|INT|FUMBLE|BLOCKED|2 PTS|\d+-yd)/.test(last) ? last.replace(/\s*(🏈|🏀)\s*$/u, '') : undefined
      const note = compose(rateLimit(mine, log, now), snap, { tz: d.prefs.tz, now, game: g, recent })
      if (note && recent && note.kinds.includes('break')) note.silent = true
      if (note) plan.push({ d, g, note, log })
    }
  }
  // Most important first (finals, TDs, turnovers); the per-tick cap keeps CPU inside the free plan
  plan.sort((a, b) => b.note.rank - a.note.rank)
  for (const x of plan.slice(LIMITS.pushes)) rep.errors.push(`push cap reached, skipped ${x.d.id.slice(0, 8)} ${x.g.key} ${x.note.title}`)
  const vapid = vapidOf(env)
  const send = async ({ d, g, note, log }: typeof plan[number]) => {
    const id = d.id
    try {
      const r = await sendPush(d.sub, { title: d.prefs.app ? plain(note.title) : note.title, body: d.prefs.app ? plain(note.body) : note.body, tag: note.tag, url: note.url, ts: now, ...(note.silent ? { silent: true } : {}) }, vapid,
        { ttl: note.kinds.includes('final') ? 6 * 3600 : note.kinds.includes('soon') ? 900 : 1800, topic: `g${g.id}`, fetcher })
      rep.sent.push({ device: id.slice(0, 8), game: g.key, title: note.title, body: note.body, status: r.status })
      if (r.gone) { rep.removed.push(id.slice(0, 8)); writes.push(env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(id), env.DB.prepare('DELETE FROM alert_log WHERE device_id = ?').bind(id)); return }
      if (!r.ok) { rep.errors.push(`push ${r.status} ${new URL(d.sub.endpoint).host}: ${r.detail ?? ''}`); return }
      const kinds = [...new Set([...(log?.kinds ?? []).filter(k => !k.startsWith('t:')), ...note.kinds.filter(k => k === 'soon' || k === 'final' || k === 'close')]), `t:${note.title.slice(0, 60)}`]
      const next: Log = { lastAt: now, count: (log?.count ?? 0) + 1, kinds, lastUpdate: note.kinds.includes('update') ? now : log?.lastUpdate ?? 0 }
      writes.push(env.DB.prepare('INSERT INTO alert_log (device_id, game_key, last_at, count, kinds, last_update) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(device_id, game_key) DO UPDATE SET last_at = ?3, count = ?4, kinds = ?5, last_update = ?6')
        .bind(id, g.key, next.lastAt, next.count, JSON.stringify(next.kinds), next.lastUpdate ?? 0))
    } catch (e) { rep.errors.push(`push ${id.slice(0, 8)}: ${(e as Error).message}`) }
  }
  const todo = plan.slice(0, LIMITS.pushes)
  for (let i = 0; i < todo.length; i += 6) await Promise.all(todo.slice(i, i + 6).map(send)) // 6 at a time (Workers' open-connection limit)
  // Housekeeping once an hour: old finished games and their logs
  if (new Date(now).getUTCMinutes() === 7) {
    const cut = now - 2 * 86400e3
    writes.push(env.DB.prepare("DELETE FROM alert_log WHERE game_key = 'picks' AND last_at < ?").bind(cut), env.DB.prepare('DELETE FROM alert_log WHERE game_key IN (SELECT game_key FROM games WHERE updated_at < ?)').bind(cut), env.DB.prepare('DELETE FROM games WHERE updated_at < ?').bind(cut),
      env.DB.prepare('DELETE FROM news_log WHERE device_id NOT IN (SELECT id FROM devices)'), env.DB.prepare('DELETE FROM team_news WHERE fetched_at < ?').bind(now - 7 * 86400e3))
  }
  if (writes.length) await env.DB.batch(writes)
  return rep
}
// ---------------- team news ----------------
export const NEWS_LIMITS = { teamsPerTick: 1, ttlMs: 10 * 60e3 - 20e3, pushes: 12, seenMax: 150, sentMax: 100 }
/** One followed team per tick (the one checked longest ago, if 10+ minutes): new ESPN news and injury changes, then its fans' notes. */
async function newsTick(env: Env, devs: Device[], now: number, fetcher: typeof fetch, rep: TickReport, writes: D1PreparedStatement[]) {
  const fans = new Map<string, { abbr: string; devs: Device[] }>()
  for (const d of devs) if (d.prefs.alerts.news !== false) for (const t of d.prefs.teams) {
    const k = `${t.sport}:${t.id}`
    if (!fans.has(k)) fans.set(k, { abbr: t.abbr || t.id, devs: [] })
    fans.get(k)!.devs.push(d)
  }
  if (!fans.size) return
  const rows = new Map<string, any>()
  for (const r of (await env.DB.prepare('SELECT team_key, seen, inj, pending, fetched_at FROM team_news').all<any>()).results ?? []) rows.set(r.team_key, r)
  const due = [...fans.keys()].filter(k => now - (rows.get(k)?.fetched_at ?? 0) >= NEWS_LIMITS.ttlMs).sort((a, b) => (rows.get(a)?.fetched_at ?? 0) - (rows.get(b)?.fetched_at ?? 0)).slice(0, NEWS_LIMITS.teamsPerTick)
  for (const k of due) {
    const [sport, tid] = k.split(':') as [Sport, string]
    const { abbr, devs: followers } = fans.get(k)!
    const row = rows.get(k)
    let seen: string[] | null = parse(row?.seen, null), inj: InjMemo | null = parse(row?.inj, null)
    const pending: NewsItem[] = parse<NewsItem[]>(row?.pending, []).filter(p => now - p.at < NEWS_RATE.keepMs)
    const [news, injs] = await Promise.all([getJson(newsUrl(sport, tid), fetcher).catch(e => { rep.errors.push(`news ${k}: ${(e as Error).message}`); return null }),
      getJson(injuriesUrl(sport, tid), fetcher).catch(e => { rep.errors.push(`injuries ${k}: ${(e as Error).message}`); return null })])
    const seeded = seen == null || inj == null
    const items: NewsItem[] = []
    let freshCount = 0
    if (news) {
      const arts = parseNews(news)
      if (seen == null) seen = arts.map(a => a.id) // first look: remember what is there, alert on nothing
      else {
        const fresh = arts.filter(a => !seen!.includes(a.id)); freshCount = fresh.length
        for (const a of fresh) if (isBreaking(a, tid, now)) items.push(newsItem(a, abbr))
        seen = [...fresh.map(a => a.id), ...seen].slice(0, NEWS_LIMITS.seenMax)
      }
    }
    if (injs) {
      const list = parseInjuries(injs)
      if (inj == null) inj = seedInjuries(list)
      else { const r = injuryChanges(list, inj, now, abbr); items.push(...r.items); inj = r.memo }
    }
    const all = [...pending, ...items.filter(i => !pending.some(p => p.id === i.id))]
    writes.push(env.DB.prepare('INSERT INTO team_news (team_key, seen, inj, pending, fetched_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(team_key) DO UPDATE SET seen = ?2, inj = ?3, pending = ?4, fetched_at = ?5')
      .bind(k, seen == null ? null : JSON.stringify(seen), inj == null ? null : JSON.stringify(inj), JSON.stringify(all), now))
    rep.news = { team: k, seeded, fresh: freshCount, items: items.map(i => i.title), sent: 0 }
    if (!all.length && !followers.length) continue
    // Deliver: per device, one merged note at most, under the daily cap, outside quiet hours
    const ids = followers.map(d => d.id)
    const logs = new Map<string, NewsLog>()
    for (const r of (await env.DB.prepare(`SELECT device_id, sent, times FROM news_log WHERE team_key = ? AND device_id IN (${ids.map(() => '?').join(',')})`).bind(k, ...ids).all<any>()).results ?? [])
      logs.set(r.device_id, { sent: parse(r.sent, []), times: parse(r.times, []) })
    const save = (id: string, l: NewsLog) => writes.push(env.DB.prepare('INSERT INTO news_log (device_id, team_key, sent, times) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(device_id, team_key) DO UPDATE SET sent = ?3, times = ?4')
      .bind(id, k, JSON.stringify(l.sent.slice(-NEWS_LIMITS.sentMax)), JSON.stringify(l.times.filter(t => now - t < 86400e3))))
    const vapid = vapidOf(env)
    let pushes = 0
    for (const d of followers) {
      const log = logs.get(d.id)
      // a device new to this team starts from now: nothing already pending is sent to it
      if (!log) { save(d.id, { sent: all.map(p => p.id), times: [] }); continue }
      if (!all.length) continue
      const { note, mark } = planNews(all, log, now, inQuiet(d.prefs, now))
      if (note && pushes < NEWS_LIMITS.pushes) {
        pushes++
        try {
          const r = await sendPush(d.sub, { title: d.prefs.app ? plain(note.title) : note.title, body: d.prefs.app ? plain(note.body) : note.body, tag: `otb-news-${k}`, url: `./#/team/${sport}/${tid}`, ...(note.link ? { link: note.link } : {}), ts: now }, vapid, { ttl: 6 * 3600, topic: `n${sport}${tid}`, urgency: 'normal', fetcher })
          rep.sent.push({ device: d.id.slice(0, 8), game: `news:${k}`, title: note.title, body: note.body, status: r.status })
          if (r.gone) { rep.removed.push(d.id.slice(0, 8)); writes.push(env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(d.id), env.DB.prepare('DELETE FROM alert_log WHERE device_id = ?').bind(d.id), env.DB.prepare('DELETE FROM news_log WHERE device_id = ?').bind(d.id)); continue }
          if (!r.ok) { rep.errors.push(`news push ${r.status} ${new URL(d.sub.endpoint).host}: ${r.detail ?? ''}`); continue }
          rep.news.sent++
          save(d.id, { sent: [...log.sent, ...mark], times: [...log.times, now] })
        } catch (e) { rep.errors.push(`news push ${d.id.slice(0, 8)}: ${(e as Error).message}`) }
      } else if (mark.length) save(d.id, { sent: [...log.sent, ...mark], times: log.times })
    }
  }
}
const placeholder = (g: GameRef): Snap => ({ key: g.key, sport: g.sport, id: g.id, state: 'pre', period: 0, clock: '', detail: '', start: g.start, home: { id: '', abbr: g.home, score: 0 }, away: { id: '', abbr: g.away, score: 0 } })

export default {
  fetch: (req: Request, env: Env) => handle(req, env).catch(e => json({ error: 'server', detail: String((e as Error).message).slice(0, 120) }, 500)),
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(tick(env).then(r => { if (r.sent.length || r.errors.length || r.perks?.notes.length) console.log(JSON.stringify({ sent: r.sent.length, polled: r.polled.length, removed: r.removed.length, errors: r.errors, ...(r.news?.items.length || r.news?.sent ? { news: r.news } : {}), ...(r.perks?.notes.length ? { perks: r.perks.notes.map(n => n.status) } : {}) })) }))
  },
} satisfies ExportedHandler<Env>
