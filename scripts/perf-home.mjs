// Home speed check: time to first tappable game and tap to matchup, cold and repeat, desktop 1280, phone 390, throttled phone (4x CPU, Slow 4G).
// node scripts/perf-home.mjs <dir> [label]  (serves <dir> locally; ESPN requests are relayed from Node with the same throttle added)
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const DIR = process.argv[2] || 'dist-static', LABEL = process.argv[3] || DIR, RUNS = Number(process.env.RUNS || 3)
const PORT = 4900 + Math.floor(Math.random() * 90), URL0 = `http://127.0.0.1:${PORT}/`
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', DIR], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
// Chrome "Slow 4G" preset: 562.5 ms latency, 1.44 Mbps down
const SLOW = { latency: 562.5, down: 1.44e6 / 8, up: 675e3 / 8 }
const cache = new Map()
function relayer(slow) {
  return async route => {
    const url = route.request().url(), t0 = Date.now()
    try {
      const r = await fetch(url); const body = Buffer.from(await r.arrayBuffer())
      if (slow) { const wait = SLOW.latency + body.length / SLOW.down * 1000 - (Date.now() - t0); if (wait > 0) await new Promise(x => setTimeout(x, wait)) }
      const acao = r.headers.get('access-control-allow-origin')
      await route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json', ...(acao ? { 'access-control-allow-origin': acao } : {}) }, body })
    } catch { route.abort().catch(() => {}) }
  }
}
const GAME = 'a[href*="#/scores/"]'
async function firstTappable(p, ms = 20000) {
  return p.waitForFunction(() => {
    for (const a of document.querySelectorAll('main a[href*="#/scores/"], [data-testid=home] a[href*="#/scores/"]')) {
      const r = a.getBoundingClientRect(); if (r.width < 10 || r.height < 10 || r.top > innerHeight || r.bottom < 0) continue
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      if (el && a.contains(el)) return performance.now()
    }
    return false
  }, null, { polling: 50, timeout: ms }).then(h => h.jsonValue()).catch(() => null)
}
async function tapToMatchup(p) {
  const a = await p.$('[data-testid=home] a[href*="#/scores/"]'); if (!a) return null
  const t0 = await p.evaluate(() => performance.now())
  await a.click()
  return p.waitForFunction(() => { const h = document.querySelector('[data-testid=game-head] [data-testid=head-team]'); return h && h.getBoundingClientRect().height > 0 ? performance.now() : false }, null, { polling: 30, timeout: 20000 })
    .then(h => h.jsonValue()).then(t => Math.round(t - t0)).catch(() => null)
}
async function run(width, slow, guest) {
  const ctx = await b.newContext({ viewport: { width, height: width > 600 ? 900 : 844 }, deviceScaleFactor: width > 600 ? 1 : 3, isMobile: width < 600, hasTouch: width < 600, timezoneId: 'America/Denver', serviceWorkers: 'allow' })
  await ctx.route(/espn(cdn)?\.com|open-meteo\.com/, relayer(slow))
  if (guest) await ctx.addInitScript(() => { try { localStorage.setItem('otb:account:guest:v1', '1') } catch {} })
  const p = await ctx.newPage()
  const cdp = await ctx.newCDPSession(p)
  if (slow) { await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: SLOW.latency, downloadThroughput: SLOW.down, uploadThroughput: SLOW.up }) }
  await p.goto(URL0, { waitUntil: 'commit' })
  const cold = await firstTappable(p)
  const gate = await p.$('[data-testid=sign-gate]').then(Boolean)
  const tap = cold != null ? await tapToMatchup(p) : null
  await p.waitForTimeout(2500) // let the service worker install
  await p.close()
  const p2 = await ctx.newPage()
  if (slow) { const c2 = await ctx.newCDPSession(p2); await c2.send('Emulation.setCPUThrottlingRate', { rate: 4 }); await c2.send('Network.enable'); await c2.send('Network.emulateNetworkConditions', { offline: false, latency: SLOW.latency, downloadThroughput: SLOW.down, uploadThroughput: SLOW.up }) }
  await p2.goto(URL0, { waitUntil: 'commit', timeout: 60000 }).catch(() => {})
  const rep = await firstTappable(p2)
  const tap2 = rep != null ? await tapToMatchup(p2) : null
  await ctx.close()
  return { cold: cold && Math.round(cold), tap, rep: rep && Math.round(rep), tap2, gate }
}
const med = xs => { const v = xs.filter(x => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null }
const out = []
for (const [name, w, slow] of [['desktop 1280', 1280, false], ['phone 390', 390, false], ['phone 390 throttled', 390, true]]) {
  for (const guest of [false, true]) {
    const rs = []; for (let i = 0; i < RUNS; i++) rs.push(await run(w, slow, guest))
    const row = { label: LABEL, run: name, visitor: guest ? 'returning guest' : 'first visit', coldTTFG: med(rs.map(r => r.cold)), coldTap: med(rs.map(r => r.tap)), repeatTTFG: med(rs.map(r => r.rep)), repeatTap: med(rs.map(r => r.tap2)), gateShown: rs.some(r => r.gate) }
    console.log(JSON.stringify(row)); out.push(row)
  }
}
await b.close(); srv.kill()
