// Props and Home audit screenshots at 390 and 1440. OUTDIR=<dist> TAG=<audit|after> node scripts/props-audit-shot.mjs
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const PORT = 4941, URL0 = `http://127.0.0.1:${PORT}/`
const OUT = process.env.OUTDIR || 'dist-static', TAG = process.env.TAG || 'audit'
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', OUT], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const relay = async route => { try { const r = await fetch(route.request().url()); const acao = r.headers.get('access-control-allow-origin'); route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json', ...(acao ? { 'access-control-allow-origin': acao } : {}) }, body: Buffer.from(await r.arrayBuffer()) }) } catch { route.abort() } }
const shots = (process.env.SHOTS || 'home,props-nba,props-nfl,props-nfl-tampa,props-nba-pick').split(',')
for (const w of [390, 1440]) {
  const ctx = await b.newContext({ viewport: { width: w, height: w === 390 ? 844 : 900 }, deviceScaleFactor: w === 390 ? 2 : 1, timezoneId: 'America/Denver' })
  await ctx.route(/espn(cdn)?\.com/, relay)
  const p = await ctx.newPage()
  const go = async (h, sel, t = 25000) => { await p.goto(URL0 + h); await p.waitForSelector(sel, { timeout: t }).catch(() => console.log('timeout', h, sel)); await p.waitForTimeout(2500) }
  for (const s of shots) {
    if (s === 'home') { await go('#/', 'main'); await p.screenshot({ path: `screenshots/otb-home-${TAG}-${w}.png`, fullPage: true }) }
    if (s === 'props-nba') { await go('#/nba/research?view=analyzer', '[data-testid=az-pick]'); await p.screenshot({ path: `screenshots/otb-props-${TAG}-nba-${w}.png` }) }
    if (s === 'props-nba-pick') { await go('#/nba/research?view=analyzer', '[data-testid=az-pick]'); await p.click('[data-testid=az-pick]'); await p.waitForTimeout(1500); await p.screenshot({ path: `screenshots/otb-props-${TAG}-nba-sheet-${w}.png` }) }
    if (s === 'props-nfl') { await go('#/nfl/research?view=analyzer', '[data-testid=az-pick]', 60000); await p.screenshot({ path: `screenshots/otb-props-${TAG}-nfl-${w}.png` }) }
    if (s === 'props-nfl-tampa') { await go('#/nfl/research?view=analyzer', '[data-testid=az-search]', 60000); await p.fill('[data-testid=az-search]', 'Tampa'); await p.waitForTimeout(2500); await p.screenshot({ path: `screenshots/${process.env.TAMPA || `otb-props-${TAG}-nfl-tampa`}-${w}.png` }) }
  }
  await ctx.close()
}
await b.close(); srv.kill()
console.log('done')
