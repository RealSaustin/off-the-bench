// Live animation audit (research only). Serves /workspace/propedge/dist-static, mocks ESPN from saved fixtures, advances plays step by step,
// records frame timing, long animation frames, layout shifts, scroll jumps and a screencast filmstrip after each new play.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const ROOT = '/workspace/propedge'
const OUT = `${ROOT}/screenshots`
const [LABEL, DIST, PORT, WIDTH, CPU] = [process.argv[2], process.argv[3], +process.argv[4], +process.argv[5], +(process.argv[6] ?? 1)]
const FR = '/workspace/liveanim/fv'; mkdirSync(FR, { recursive: true })
const raw = f => JSON.parse(readFileSync(`${ROOT}/scripts/fixtures/hub/${f}`, 'utf8'))
const NOW = Date.parse('2026-11-04T19:40:00-07:00')
const sec = c => { const m = /^(\d+):(\d+)/.exec(c ?? ''); return m ? +m[1] * 60 + +m[2] : parseFloat(c) || 0 }
const ord = n => ['', '1st', '2nd', '3rd', '4th'][n] ?? `${n}th`
const inStatus = (period, clock) => ({ clock: sec(clock), displayClock: clock, period, type: { id: '2', name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, description: 'In Progress', detail: `${clock} - ${ord(period)} Quarter`, shortDetail: `${clock} - ${ord(period)}` } })
const clone = o => JSON.parse(JSON.stringify(o))
const NFL0 = raw('nfl-sum.json'), NBA0 = raw('nba-sum.json'), NFLSB0 = raw('nfl-sb.json'), NBASB0 = raw('nba-sb.json')
const state = { nfl: 4, nba: 252, D: 15 }
function nflAt(k) {
  const s = clone(NFL0); const prev = s.drives.previous; const D = state.D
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
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', DIST], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const base = `http://localhost:${PORT}/`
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
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 1, maxWidth: WIDTH * 2, maxHeight: (WIDTH < 600 ? 844 : 900) * 2 })
  await p.waitForTimeout(ms)
  await cdp.send('Page.stopScreencast'); cdp.off('Page.screencastFrame', h)
  const t0 = arrivedRef.t ?? frames[0]?.t ?? 0
  const pick = [0, .08, .16, .3, .5, .75, 1.05, 1.4, 1.9, 2.6]
  const saved = []
  for (const s of pick) { const f = frames.find(x => x.t - t0 >= s) ?? frames.at(-1); if (!f) continue; const fn = `${FR}/${LABEL}-${WIDTH}-${name}-${String(Math.round(s * 1000)).padStart(4, '0')}ms.jpg`; writeFileSync(fn, Buffer.from(f.data, 'base64')); saved.push(fn) }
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
// overlap sampler: every frame, tag/word/marker boxes vs pin head and ball boxes (px^2 of intersection)
const SAMPLER = () => {
  const S = window.__OV = { on: false, rows: [] }
  const R = e => { const r = e.getBoundingClientRect(); return r.width && r.height && +getComputedStyle(e).opacity > 0.05 ? r : null }
  const inter = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
  const loop = () => {
    if (S.on) {
      const heads = [...document.querySelectorAll('.fs-pin-head')].map(R).filter(Boolean)
      const balls = [...document.querySelectorAll('[data-testid=ball],[data-testid=last-shot]')].map(R).filter(Boolean)
      const tags = [...document.querySelectorAll('[data-testid=play-yards],[data-testid=shot-label],.play-callout,[data-testid=flag-pill],[data-testid=flag-drop]')].map(R).filter(Boolean)
      const words = [...document.querySelectorAll('.celebrate-word')].map(R).filter(Boolean)
      let tagHead = 0, tagBall = 0, wordHead = 0, ballHead = 0
      for (const t of tags) { for (const h of heads) tagHead = Math.max(tagHead, inter(t, h)); for (const b of balls) tagBall = Math.max(tagBall, inter(t, b)) }
      for (const w of words) for (const h of heads) wordHead = Math.max(wordHead, inter(w, h))
      const t = performance.now() - S.t0
      const lf = document.querySelector('[data-testid=live-field],[data-testid=live-court]'); const pimg = document.querySelector('.fs-pin-head img')
      S.rows.push({ loading: document.querySelectorAll('[data-photo=loading]').length, white: [...document.querySelectorAll('.fs-pin-head')].filter(h => getComputedStyle(h).backgroundColor === 'rgb(255, 255, 255)').length, anim: lf?.getAttribute('data-anim'), play: lf?.getAttribute('data-play'), pin: pimg ? pimg.src.split('/').pop().slice(0, 14) : null, t: Math.round(t), tagHead: Math.round(tagHead), tagBall: Math.round(tagBall), wordHead: Math.round(wordHead), tags: tags.length, balls: balls.length, ballW: balls[0] ? +balls[0].width.toFixed(1) : null, headW: heads[0] ? +heads[0].width.toFixed(1) : null, bx: balls[0] ? Math.round(balls[0].left) : null, by: balls[0] ? Math.round(balls[0].top) : null })
    }
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
  window.__ovStart = () => { S.rows = []; S.t0 = performance.now(); S.on = true }
  window.__ovStop = () => { S.on = false; return S.rows }
}
const ctx = await b.newContext({ viewport: { width: WIDTH, height: WIDTH < 600 ? 844 : 900 }, deviceScaleFactor: 2, hasTouch: WIDTH < 600, isMobile: WIDTH < 600, timezoneId: 'America/Denver' })
await ctx.route(u => { const h = new URL(u).hostname; return h === 'site.api.espn.com' || h === 'site.web.api.espn.com' || h === 'sports.core.api.espn.com' }, r => { const j = new URL(r.request().url()).hostname === 'site.api.espn.com' ? api(r.request().url()) : null; j ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(j) }) : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }) })
await ctx.route(u => { const h = new URL(u).hostname; return h !== 'localhost' && !h.endsWith('espncdn.com') && !h.endsWith('espn.com') }, r => r.abort())
await ctx.addInitScript(RECORDER); await ctx.addInitScript(SAMPLER)
const p = await ctx.newPage()
await p.clock.install({ time: NOW }); await p.clock.resume()
const cdp = await ctx.newCDPSession(p)
if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })
const tag = CPU > 1 ? '-cpu4' : ''
const meta = {}
async function step(label, sel, advance) {
  if (process.env.ONLY && !process.env.ONLY.split(',').includes(label)) { await advance(); await p.waitForTimeout(1500); return }
  await p.evaluate(() => window.__ovStart())
  await trace(p, cdp, label + tag, advance, 5200)
  const rows = await p.evaluate(() => window.__ovStop())
  const stage = await p.evaluate(sel => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null }, sel)
  const r = results.at(-1)
  r.overlap = { tagHeadMax: Math.max(0, ...rows.map(x => x.tagHead)), tagHeadFrames: rows.filter(x => x.tagHead > 0).length, tagBallMax: Math.max(0, ...rows.map(x => x.tagBall)), wordHeadMax: Math.max(0, ...rows.map(x => x.wordHead)), wordHeadFrames: rows.filter(x => x.wordHead > 0).length, frames: rows.length, loadingFrames: rows.filter(x => x.loading > 0).length, whiteHeadFrames: rows.filter(x => x.white > 0).length, ballW: rows.find(x => x.ballW)?.ballW, headW: rows.find(x => x.headW)?.headW }
  r.stage = stage
  const seq = []; for (const x of rows) { const k = `${x.play}|${x.anim}|${x.pin}`; if (seq.at(-1)?.k !== k) seq.push({ k, t: x.t }) }
  r.seq = seq
  r.ballPath = rows.filter((x, i) => i % 6 === 0 && x.bx != null).map(x => [x.t, x.bx, x.by])
  await p.screenshot({ path: `${FR}/${LABEL}-${WIDTH}-${label}${tag}-end.png` })
  if (!tag) await p.locator(sel).first().screenshot({ path: `${FR}/${LABEL}-${WIDTH}-${label}-stage.png` }).catch(() => {})
}
const go = async (path, sel) => { await p.goto(base + (process.env.VIZ ? `?viz=${process.env.VIZ}` : '') + path); await p.waitForSelector(sel, { timeout: 30000 }); await p.waitForTimeout(3000); await p.evaluate(() => scrollTo(0, 0)) }
const FSEL = '[data-testid=live-field]', CSEL = '[data-testid=live-court]'
// NFL run (Gibbs 11 yds) then TD (Gibbs 30 yds), drive 15
state.D = 15; state.nfl = 1
await go(`#/scores/nfl/${NFL0.header.id}`, FSEL)
await step('nfl-run', FSEL, () => { state.nfl = 2 })
state.nfl = 5; await go(`#/scores/nba`, '[data-testid]'); await go(`#/scores/nfl/${NFL0.header.id}`, FSEL)
await step('nfl-td', FSEL, () => { state.nfl = 6 })
// NFL pass (Goff to Gibbs 13 yds), drive 13
state.D = 13; state.nfl = 3; await go(`#/scores/nba`, '[data-testid]'); await go(`#/scores/nfl/${NFL0.header.id}`, FSEL)
await step('nfl-pass', FSEL, () => { state.nfl = 4 })
// penalty plays: MIN offensive holding (No Play) on drive 16, and a declined DET holding on drive 17
state.D = 16; state.nfl = 1; await go(`#/scores/nba`, '[data-testid]'); await go(`#/scores/nfl/${NFL0.header.id}`, FSEL)
await step('nfl-flag', FSEL, () => { state.nfl = 2 })
state.D = 17; state.nfl = 3; await go(`#/scores/nba`, '[data-testid]'); await go(`#/scores/nfl/${NFL0.header.id}`, FSEL)
await step('nfl-flag-declined', FSEL, () => { state.nfl = 4 })
// NBA made three (Mobley, assisted)
state.nba = 252; await go(`#/scores/nba/${NBA0.header.id}`, CSEL)
await step('nba-make', CSEL, () => { state.nba = 253 })
await step('nba-miss', CSEL, () => { state.nba = 254 })
await ctx.close()
writeFileSync(`/workspace/liveanim/fv-${LABEL}-${WIDTH}${tag}.json`, JSON.stringify(results, null, 1))
for (const r of results) console.log(r.label.padEnd(18), `p50=${r.p50} p95=${r.p95} max=${r.max} >17=${r.over17} >34=${r.over33} loaf=${(r.loaf ?? []).length} gapMax=${r.gapMax} arr=${r.arrived} ov=${JSON.stringify(r.overlap)}`)
await b.close(); srv.kill()
