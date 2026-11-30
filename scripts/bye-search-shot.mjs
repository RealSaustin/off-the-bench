import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const PORT = 4943, URL0 = `http://127.0.0.1:${PORT}/`
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const relay = async route => { try { const r = await fetch(route.request().url()); const acao = r.headers.get('access-control-allow-origin'); route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json', ...(acao ? { 'access-control-allow-origin': acao } : {}) }, body: Buffer.from(await r.arrayBuffer()) }) } catch { route.abort() } }
const errs = []
for (const w of [390, 1440]) {
const ctx = await b.newContext({ viewport: { width: w, height: w === 390 ? 844 : 900 }, deviceScaleFactor: w === 390 ? 2 : 1, timezoneId: 'America/Denver' })
await ctx.route(/espn(cdn)?\.com/, relay)
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)))
await p.goto(URL0 + '#/nfl/research?view=analyzer'); await p.waitForSelector('[data-testid=az-pick]', { timeout: 90000 }).catch(() => console.log('no picks'))
await p.fill('[data-testid=az-search]', 'Tampa'); await p.waitForTimeout(1500)
console.log(w, 'cards', await p.$$eval('[data-testid=az-team-card]', e => e.length), 'players', await p.$$eval('[data-testid=az-team-player]', e => e.length))
await p.screenshot({ path: `screenshots/otb-bye-search-after-${w}.png` })
for (const q of ['Bears', 'Eagles', 'Broncos', 'Lions']) { await p.fill('[data-testid=az-search]', q); await p.waitForTimeout(800); console.log(q, await p.$$eval('[data-testid=az-team-status]', e => e.map(x => x.textContent)), await p.$$eval('[data-testid=az-pick]', e => e.length), 'picks') }
await p.fill('[data-testid=az-search]', 'Tampa'); await p.waitForTimeout(800)
await p.click('[data-testid=az-team-player]'); await p.waitForSelector('[data-testid=research-player]', { timeout: 20000 }).catch(() => console.log('no sheet'))
await p.waitForTimeout(1500)
console.log('bye note', await p.$eval('[data-testid=bye-note]', e => e.textContent).catch(() => 'none (maybe in insights tab)'))
await p.screenshot({ path: `screenshots/otb-bye-sheet-after-${w}.png` })
await ctx.close()
}
// NBA team off the day
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'America/Denver' }); await ctx.route(/espn(cdn)?\.com/, relay)
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)))
await p.goto(URL0 + '#/nba/research?view=analyzer'); await p.waitForSelector('[data-testid=az-pick]', { timeout: 60000 })
for (const q of ['Jazz', 'Lakers', 'Celtics']) { await p.fill('[data-testid=az-search]', q); await p.waitForTimeout(800); console.log('nba', q, await p.$$eval('[data-testid=az-team-card] p', e => e.map(x => x.textContent).slice(0,1)), await p.$$eval('[data-testid=az-team-player]', e => e.length), 'rows', await p.$$eval('[data-testid=az-pick]', e => e.length), 'picks') }
await p.fill('[data-testid=az-search]', 'Jazz'); await p.waitForTimeout(800)
await p.screenshot({ path: 'screenshots/otb-bye-search-after-nba-390.png' })
console.log('errors', errs)
await b.close(); srv.kill()
