// Merge redesign screenshots at 390 against dist-static and live ESPN. node scripts/merge-shot.mjs [names...]
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const PORT = 4955, U = `http://127.0.0.1:${PORT}/`
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 700))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const relay = async route => { try { const r = await fetch(route.request().url()); const acao = r.headers.get('access-control-allow-origin'); route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json', ...(acao ? { 'access-control-allow-origin': acao } : {}) }, body: Buffer.from(await r.arrayBuffer()) }) } catch { route.abort() } }
const W = Number(process.env.W || 390)
const ctx = await b.newContext({ viewport: { width: W, height: 844 }, deviceScaleFactor: 2, timezoneId: 'America/Denver' })
await ctx.route(/espn(cdn)?\.com/, relay)
const p = await ctx.newPage()
const errs = []; p.on('pageerror', e => errs.push(String(e)))
const want = new Set(process.argv.slice(2))
const on = n => !want.size || want.has(n)
const wait = (s, t = 20000) => p.waitForSelector(s, { timeout: t }).then(() => true).catch(() => false)
const ov = () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const shot = async (n, full = false) => { await p.waitForTimeout(n.includes('game') ? 3500 : 1000); if (full) await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important}' }); await p.screenshot({ path: `screenshots/${n}${W === 390 ? '' : '-' + W}.png`, fullPage: full }); console.log('shot', n, 'overflow', await ov()) }
const trunc = () => p.$$eval('[data-testid=tile-name]', es => es.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent))
if (on('home')) { await p.goto(U + '#/'); await wait('[data-testid=game-tile],[data-testid=score-card],[data-testid=hub-tile]'); await shot('otb-merge-home-390') }
if (on('nba')) { await p.goto(U + '#/scores?sport=nba'); await wait('[data-testid=game-tile]'); console.log('trunc', await trunc()); await shot('otb-merge-scores-nba-390') }
if (on('cfb')) { await p.goto(U + '#/scores?sport=cfb'); await wait('[data-testid=game-tile]'); console.log('trunc', await trunc()); await shot('otb-merge-scores-cfb-390') }
let gid = process.env.GID
if (on('game') || on('team') || on('gametab') || on('sheet')) {
  if (!gid) { await p.goto(U + '#/scores?sport=nba'); await wait('[data-testid=game-tile]'); await p.waitForTimeout(2500); const hrefs = (await p.$$eval('[data-testid=game-tile]', es => es.map(e => [e.closest('a')?.getAttribute('href') ?? e.getAttribute('href') ?? '', e.querySelector('.rt-live') ? 'in' : '']))).filter(h => h[0].includes('/nba/')); const pick = hrefs.find(h => h[1] === 'in') ?? hrefs[0]; gid = pick[0].split('/').pop(); console.log('game', pick) }
  await p.goto(U + `#/scores/nba/${gid}`); await wait('[data-testid=game-head]'); await wait('[data-testid=game-feed]', 15000)
  if (on('game')) await shot('otb-merge-game-nba-390')
  if (on('sheet')) { const c = await p.$('[data-testid=feed-card-scoring]'); if (c) { await c.click(); await wait('[data-testid=play-sheet]'); await shot('otb-merge-game-nba-sheet-390'); await p.keyboard.press('Escape') } }
  if (on('team')) { await p.click('[role=tab]:nth-child(4)'); await wait('[data-testid=team-tab]'); await shot('otb-merge-game-nba-team-390') }
  if (on('gametab')) { await p.click('[role=tab]:has-text("Game")'); await wait('[data-testid=game-stats]'); await shot('otb-merge-game-nba-gametab-390', true) }
}
if (on('nfl')) {
  await p.goto(U + `#/scores/nfl/${process.env.NFL || '401772936'}`); await wait('[data-testid=game-head]'); await wait('[data-testid=goalposts]', 15000); await shot('otb-merge-game-nfl-390')
  const el = await p.$('[data-testid=goalposts]')
  if (el) { const bx = await el.boundingBox(); const c2 = await b.newContext({ viewport: { width: W, height: 844 }, deviceScaleFactor: 4, timezoneId: 'America/Denver' }); await c2.route(/espn(cdn)?\.com/, relay); const q = await c2.newPage(); await q.goto(p.url()); await q.waitForSelector('[data-testid=goalposts]', { timeout: 15000 }); await q.waitForTimeout(3500); const e2 = await q.$('[data-testid=goalposts]'); const b2 = await e2.boundingBox(); await q.screenshot({ path: 'screenshots/otb-merge-goalpost-zoom.png', clip: { x: b2.x, y: Math.max(0, b2.y), width: Math.min(b2.width / 2.2, W), height: b2.height } }); console.log('shot zoom') }
}
if (on('props')) { await p.goto(U + '#/nba/research?view=analyzer'); await p.waitForTimeout(4000); await shot('otb-merge-props-390') }
if (on('sims')) { await p.goto(U + '#/nba'); await p.waitForTimeout(4000); await shot('otb-merge-sims-390') }
if (on('standings')) { await p.goto(U + '#/standings?sport=nba'); await wait('[data-testid=stand-row]'); await shot('otb-merge-standings-390') }
if (on('more')) { await p.goto(U + '#/more'); await wait('[data-testid=more-page]'); await shot('otb-merge-more-390') }
console.log('errors', errs.slice(0, 5))
await b.close(); srv.kill(); process.exit(0)
