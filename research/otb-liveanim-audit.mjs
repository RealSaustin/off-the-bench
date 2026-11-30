// Live animation audit (research only). Serves /workspace/propedge/dist-static, mocks ESPN from saved fixtures, advances plays step by step,
// records frame timing, long animation frames, layout shifts, scroll jumps and a screencast filmstrip after each new play.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const ROOT = '/workspace/propedge'
const OUT = `${ROOT}/screenshots`
const FR = '/workspace/liveanim/frames'; mkdirSync(FR, { recursive: true })
const raw = f => JSON.parse(readFileSync(`${ROOT}/scripts/fixtures/hub/${f}`, 'utf8'))
const NOW = Date.parse('2026-11-04T19:40:00-07:00')
const sec = c => { const m = /^(\d+):(\d+)/.exec(c ?? ''); return m ? +m[1] * 60 + +m[2] : parseFloat(c) || 0 }
const ord = n => ['', '1st', '2nd', '3rd', '4th'][n] ?? `${n}th`
const inStatus = (period, clock) => ({ clock: sec(clock), displayClock: clock, period, type: { id: '2', name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, description: 'In Progress', detail: `${clock} - ${ord(period)} Quarter`, shortDetail: `${clock} - ${ord(period)}` } })
const clone = o => JSON.parse(JSON.stringify(o))
const NFL0 = raw('nfl-sum.json'), NBA0 = raw('nba-sum.json'), NFLSB0 = raw('nfl-sb.json'), NBASB0 = raw('nba-sb.json')
const state = { nfl: 4, nba: 252 }
function nflAt(k) {
  const s = clone(NFL0); const prev = s.drives.previous; const D = 15
  const cur = { ...prev[D], plays: prev[D].plays.slice(0, k) }
  s.drives = { previous: prev.slice(0, D), current: cur }
  const last = cur.plays.at(-1), next = prev[D].plays[k] ?? last
  const keep = new Set([...s.drives.previous, cur].flatMap(d => d.plays.map(p => String(p.id))))
  s.winprobability = (s.winprobability ?? []).filter(w => keep.has(String(w.playId)))
  s.scoringPlays = (s.scoringPlays ?? []).filter(p => keep.has(String(p.id)))
  const hc = s.header.competitions[0]; hc.status = inStatus(last.period.number, (next.clock ?? last.clock).displayValue)
  for (const t of hc.competitors) { t.score = String(t.homeAway === 'home' ? last.homeScore : last.awayScore); delete t.winner }
  const wp = s.winprobability.at(-1)?.homeWinPercentage ?? 0.6
  s.situation = { downDistanceText: next.start?.downDistanceText, shortDownDistanceText: next.start?.shortDownDistanceText, possession: String(cur.team?.id ?? ''), isRedZone: (next.start?.yardsToEndzone ?? 50) <= 20, lastPlay: { text: last.text, probability: { homeWinPercentage: wp } } }
  return { s, last, wp, sit: s.situation }
}
function nbaAt(k) {
  const s = clone(NBA0); s.plays = s.plays.slice(0, k); const last = s.plays.at(-1)
  const keep = new Set(s.plays.map(p => String(p.id)))
  s.winprobability = (s.winprobability ?? []).filter(w => keep.has(String(w.playId)))
  const hc = s.header.competitions[0]; hc.status = inStatus(last.period.number, last.clock.displayValue)
  for (const t of hc.competitors) { t.score = String(t.homeAway === 'home' ? last.homeScore : last.awayScore); delete t.winner }
  const wp = s.winprobability.at(-1)?.homeWinPercentage
  s.situation = { lastPlay: { text: last.text, probability: { homeWinPercentage: wp } } }
  return { s, last, wp }
}
function board(sport) {
  const sb = clone(sport === 'nfl' ? NFLSB0 : NBASB0)
  const X = sport === 'nfl' ? nflAt(state.nfl) : nbaAt(state.nba)
  const id = (sport === 'nfl' ? NFL0 : NBA0).header.id
  sb.events.forEach((e, i) => {
    const c = e.competitions[0]
    if (e.id === id) { e.status = c.status = inStatus(X.last.period.number, X.last.clock.displayValue); for (const t of c.competitors) { t.score = String(t.homeAway === 'home' ? X.last.homeScore : X.last.awayScore); delete t.winner } c.situation = { ...(X.sit ?? {}), lastPlay: { text: X.last.text, probability: { homeWinPercentage: X.wp } } } }
  })
  return sb
}
function api(u) {
  const url = new URL(u), p = url.pathname
  const sport = p.includes('/nfl/') ? 'nfl' : p.includes('mens-college') ? 'cbb' : 'nba'
  if (p.endsWith('/scoreboard')) return sport === 'cbb' ? { events: [] } : board(sport)
  if (p.endsWith('/summary')) { const id = url.searchParams.get('event'); return id === NBA0.header.id ? nbaAt(state.nba).s : id === NFL0.header.id ? nflAt(state.nfl).s : null }
  if (p.endsWith('/news')) return { articles: [] }
  return null
}
const srv = spawn('python3', ['-m', 'http.server', '4891', '-d', `${ROOT}/dist-static`], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const base = 'http://localhost:4891/'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-gpu-rasterization', '--disable-frame-rate-limit'] })
const results = []
const RECORDER = () => {
  const R = window.__R = { frames: [], loaf: [], shifts: [], scroll: [], t0: 0, on: false }
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (R.on) R.loaf.push({ d: Math.round(e.duration), block: Math.round(e.blockingDuration ?? 0), at: Math.round(e.startTime - R.t0), scripts: (e.scripts ?? []).slice(0, 3).map(s => `${s.invoker ?? ''} ${Math.round(s.duration)}ms`) }) }).observe({ type: 'long-animation-frame', buffered: false }) } catch {}
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (R.on) R.shifts.push({ v: +e.value.toFixed(4), at: Math.round(e.startTime - R.t0), src: (e.sources ?? []).map(s => (s.node?.className?.baseVal ?? s.node?.className ?? s.node?.nodeName ?? '?').toString().slice(0, 50)) }) }).observe({ type: 'layout-shift', buffered: false }) } catch {}
  let last = 0
  const loop = t => { if (R.on) { if (last) R.frames.push(+(t - last).toFixed(1)); R.scroll.push(Math.round(scrollY)) } last = t; requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
  window.__start = () => { R.frames = []; R.loaf = []; R.shifts = []; R.scroll = []; R.t0 = performance.now(); R.on = true }
  window.__stop = () => { R.on = false; const f = R.frames; const s = [...f].sort((a, b) => a - b); return { n: f.length, p50: s[Math.floor(s.length / 2)], p95: s[Math.floor(s.length * .95)], max: s.at(-1), over17: f.filter(x => x > 17.5).length, over33: f.filter(x => x > 34).length, loaf: R.loaf, shifts: R.shifts, scrollMin: Math.min(...R.scroll), scrollMax: Math.max(...R.scroll) } }
}
async function film(p, cdp, name, ms, arrivedRef) {
  const frames = []
  const h = e => { frames.push({ t: e.metadata.timestamp, data: e.data }); cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {}) }
  cdp.on('Page.screencastFrame', h)
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 70, everyNthFrame: 1 })
  await p.waitForTimeout(ms)
  await cdp.send('Page.stopScreencast'); cdp.off('Page.screencastFrame', h)
  const t0 = arrivedRef.t ?? frames[0]?.t ?? 0
  const pick = [-.05, 0, .05, .1, .2, .35, .5, .8, 1.2, 1.8]
  const saved = []
  for (const s of pick) { const f = frames.find(x => x.t - t0 >= s) ?? frames.at(-1); if (!f) continue; const fn = `${FR}/${name}-${s < 0 ? 'm' : ''}${String(Math.abs(Math.round(s * 1000))).padStart(4, '0')}ms.jpg`; writeFileSync(fn, Buffer.from(f.data, 'base64')); saved.push(fn) }
  // gaps between consecutive screencast frames after arrival (compositor output cadence)
  const after = frames.filter(x => x.t >= t0 - .02 && x.t <= t0 + 1.5)
  const gaps = after.slice(1).map((x, i) => Math.round((x.t - after[i].t) * 1000))
  return { count: frames.length, saved, gapMax: Math.max(0, ...gaps), gaps17: gaps.filter(g => g > 20).length, firstGaps: gaps.slice(0, 12) }
}
async function trace(p, cdp, label, advance, ms = 2600) {
  await p.evaluate(() => window.__start())
  const before = await p.evaluate(() => ({ y: scrollY, ref: (() => { const el = document.querySelectorAll('[data-testid=game-feed] [data-k]')[3]; return el ? { k: el.dataset.k, top: Math.round(el.getBoundingClientRect().top) } : null })() }))
  const sel = '[data-testid=live-field],[data-testid=live-court]'
  const was = await p.evaluate(sel => document.querySelector(sel)?.getAttribute('data-play') ?? document.querySelector('[data-testid=last-play]')?.textContent, sel)
  const arrived = {}
  advance()
  const f = film(p, cdp, label, ms, arrived)
  p.waitForFunction(([sel, was]) => (document.querySelector(sel)?.getAttribute('data-play') ?? document.querySelector('[data-testid=last-play]')?.textContent) !== was, [sel, was], { timeout: ms, polling: 'raf' }).then(() => { arrived.t = Date.now() / 1000 }).catch(() => {})
  await f.then(async fr => {
    const m = await p.evaluate(() => window.__stop())
    const after = await p.evaluate(k => ({ y: scrollY, ref: (() => { const el = k ? document.querySelector(`[data-testid=game-feed] [data-k="${k}"]`) : null; return el ? Math.round(el.getBoundingClientRect().top) : null })() }), before.ref?.k)
    results.push({ label, arrived: !!arrived.t, ...m, gapMax: fr.gapMax, gaps17: fr.gaps17, firstGaps: fr.firstGaps, screencastFrames: fr.count, scrollBefore: Math.round(before.y), scrollAfter: Math.round(after.y), refTopBefore: before.ref?.top, refTopAfter: after.ref, film: fr.saved })
  })
}
for (const cpu of [1, 4]) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: 'America/Denver' })
  await ctx.route(u => { const h = new URL(u).hostname; return h === 'site.api.espn.com' || h === 'site.web.api.espn.com' || h === 'sports.core.api.espn.com' }, r => { const j = new URL(r.request().url()).hostname === 'site.api.espn.com' ? api(r.request().url()) : null; j ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(j) }) : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }) })
  await ctx.route(u => { const h = new URL(u).hostname; return h !== 'localhost' && !h.endsWith('espncdn.com') && !h.endsWith('espn.com') }, r => r.abort())
  await ctx.addInitScript(RECORDER)
  const p = await ctx.newPage()
  await p.clock.install({ time: NOW }); await p.clock.resume()
  const cdp = await ctx.newCDPSession(p)
  if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
  const tag = cpu > 1 ? '-cpu4' : ''
  // ---- NFL game page ----
  state.nfl = 4
  await p.goto(base + `#/scores/nfl/${NFL0.header.id}`)
  await p.waitForSelector('[data-testid=live-field]', { timeout: 30000 })
  await p.waitForTimeout(3500)
  if (cpu === 1) await p.screenshot({ path: `${OUT}/otb-liveanim-nfl-before-390.png` })
  await trace(p, cdp, `nfl-run${tag}`, () => { state.nfl = 5 }, 5200)
  await trace(p, cdp, `nfl-td${tag}`, () => { state.nfl = 6 }, 5200)
  if (cpu === 1) await p.screenshot({ path: `${OUT}/otb-liveanim-nfl-after-td-390.png` })
  // reader scrolled into the feed when a scoring play lands
  state.nfl = 5
  await p.goto(base + `#/scores/nba`); await p.waitForTimeout(500)
  await p.goto(base + `#/scores/nfl/${NFL0.header.id}`)
  await p.waitForSelector('[data-testid=live-field]', { timeout: 30000 }); await p.waitForTimeout(3500)
  await p.evaluate(() => scrollTo(0, 900)); await p.waitForTimeout(800)
  if (cpu === 1) await p.screenshot({ path: `${OUT}/otb-liveanim-nfl-scrolled-before-390.png` })
  await trace(p, cdp, `nfl-scrolled-newplay${tag}`, () => { state.nfl = 6 }, 5200)
  if (cpu === 1) await p.screenshot({ path: `${OUT}/otb-liveanim-nfl-scrolled-after-390.png` })
  // scroll the collapsing header
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(600)
  await p.evaluate(() => window.__start())
  for (let y = 0; y <= 400; y += 8) { await p.mouse.wheel(0, 8); await p.waitForTimeout(8) }
  await p.waitForTimeout(300)
  results.push({ label: `nfl-header-scroll${tag}`, ...(await p.evaluate(() => window.__stop())) })
  // ---- NBA game page ----
  state.nba = 252
  await p.goto(base + `#/scores/nba/${NBA0.header.id}`)
  await p.waitForSelector('[data-testid=live-court]', { timeout: 30000 })
  await p.waitForTimeout(3500)
  if (cpu === 1) await p.screenshot({ path: `${OUT}/otb-liveanim-nba-before-390.png` })
  await trace(p, cdp, `nba-three${tag}`, () => { state.nba = 253 }, 5200)
  await trace(p, cdp, `nba-miss${tag}`, () => { state.nba = 254 }, 5200)
  // ---- Scores page tile score change ----
  state.nba = 254
  await p.goto(base + `#/scores?sport=nba`)
  await p.waitForSelector('[data-testid=game-tile]', { timeout: 30000 }).catch(() => {})
  await p.waitForTimeout(2500)
  if (cpu === 1) await p.screenshot({ path: `${OUT}/otb-liveanim-scores-before-390.png` })
  await p.evaluate(() => window.__start()); const fr0 = {}; const ff = film(p, cdp, `scores-tile-score${tag}`, 10000, fr0)
  const s0 = await p.evaluate(() => [...document.querySelectorAll('[data-testid=game-tile] [data-testid=score]')].map(e => e.textContent).join(','))
  state.nba = 258
  p.waitForFunction(s0 => [...document.querySelectorAll('[data-testid=game-tile] [data-testid=score]')].map(e => e.textContent).join(',') !== s0, s0, { timeout: 10000, polling: 'raf' }).then(() => { fr0.t = Date.now() / 1000 }).catch(() => {})
  const fr1 = await ff; results.push({ label: `scores-tile-score${tag}`, arrived: !!fr0.t, ...(await p.evaluate(() => window.__stop())), gapMax: fr1.gapMax, gaps17: fr1.gaps17, firstGaps: fr1.firstGaps })
  if (cpu === 1) await p.screenshot({ path: `${OUT}/otb-liveanim-scores-after-390.png` })
  await ctx.close()
}
writeFileSync('/workspace/liveanim/results.json', JSON.stringify(results, null, 1))
for (const r of results) console.log(r.label.padEnd(26), `n=${r.n} p50=${r.p50} p95=${r.p95} max=${r.max} >17=${r.over17} >34=${r.over33} loaf=${(r.loaf ?? []).map(l => l.d + '@' + l.at).join(',')} cls=${(r.shifts ?? []).reduce((a, s) => a + s.v, 0).toFixed(3)} scroll ${r.scrollBefore ?? ''}->${r.scrollAfter ?? ''} ref ${r.refTopBefore ?? ''}->${r.refTopAfter ?? ''} arr=${r.arrived} gapMax=${r.gapMax} gaps>20=${r.gaps17} first=${(r.firstGaps||[]).join('/')}`)
await b.close(); srv.kill()
