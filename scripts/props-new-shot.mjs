// New Props and Today screenshots. node scripts/props-new-shot.mjs [shots]
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const PORT = 4951, URL0 = `http://127.0.0.1:${PORT}/`
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', process.env.OUTDIR || 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const relay = async route => { try { const r = await fetch(route.request().url()); const acao = r.headers.get('access-control-allow-origin'); route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json', ...(acao ? { 'access-control-allow-origin': acao } : {}) }, body: Buffer.from(await r.arrayBuffer()) }) } catch { route.abort() } }
const want = (process.argv[2] || 'props,card,sort,home,under,nflavg,nfl,routes').split(',')
const errs = []
const mk = async w => { const ctx = await b.newContext({ viewport: { width: w, height: w === 390 ? 844 : 900 }, deviceScaleFactor: w === 390 ? 2 : 1, timezoneId: 'America/Denver' }); await ctx.route(/espn(cdn)?\.com/, relay); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); return [ctx, p] }
const wait = (p, s, t = 60000) => p.waitForSelector(s, { timeout: t }).then(() => true).catch(() => (console.log('timeout', s), false))
for (const w of [390, 1440]) {
  const [ctx, p] = await mk(w)
  if (want.includes('props')) {
    await p.goto(URL0 + '#/nba/research'); await wait(p, '[data-testid=az-pick]'); await p.waitForTimeout(2000)
    await p.screenshot({ path: `screenshots/otb-props-new-${w}.png` })
    const y = await p.$eval('[data-testid=az-pick]', e => Math.round(e.getBoundingClientRect().top)); console.log(w, 'first prop top px', y)
    if (w === 390) await p.screenshot({ path: `screenshots/otb-props-new-390-full.png`, fullPage: true })
  }
  if (want.includes('card') && w === 390) {
    const el = await p.$$('[data-testid=az-pick]'); const withB = []; for (const e of el.slice(0, 15)) if (await e.$('[data-testid=az-badges]')) withB.push(e)
    await (withB[0] ?? el[0]).screenshot({ path: 'screenshots/otb-props-new-card-390.png' })
    console.log('cards with badges in first 15:', withB.length, 'badges:', await p.$$eval('[data-testid=az-badges]', e => e.slice(0, 6).map(x => x.textContent)))
  }
  if (want.includes('sort')) { await p.click('[data-testid=az-sort]'); await wait(p, '[data-testid=az-sort-sheet]'); await p.waitForTimeout(600); await p.screenshot({ path: `screenshots/otb-props-new-sort-${w}.png` }); await p.keyboard.press('Escape') }
  if (want.includes('views')) for (const v of ['trends', 'players']) { await p.goto(URL0 + `#/nba/research?view=${v}`); await p.waitForTimeout(5000); await p.screenshot({ path: `screenshots/otb-props-new-${v}-${w}.png` }) }
  if (want.includes('nfl')) { await p.goto(URL0 + '#/nfl/research'); await wait(p, '[data-testid=az-pick]', 90000); await p.waitForTimeout(1500); await p.screenshot({ path: `screenshots/otb-props-new-nfl-${w}.png` }) }
  if (want.includes('home')) { await p.goto(URL0 + '#/'); await wait(p, '[data-testid=home]'); await p.waitForTimeout(4000); await p.screenshot({ path: `screenshots/otb-home-today-${w}.png`, fullPage: true }) }
  if (want.includes('under') && w === 390) {
    await p.goto(URL0 + '#/nba/research'); await wait(p, '[data-testid=az-pick]')
    const idx = await p.$$eval('[data-testid=az-pick]', e => e.findIndex(x => /Under/.test(x.textContent) && /Javon Small/.test(x.textContent)))
    const k = idx >= 0 ? idx : await p.$$eval('[data-testid=az-pick]', e => e.findIndex(x => /Under/.test(x.textContent)))
    console.log('under card index', idx, k, await p.$$eval('[data-testid=az-pick]', (e, k) => e[k].textContent.slice(0, 40), k))
    await (await p.$$('[data-testid=az-pick]'))[k].click(); await wait(p, '[data-testid=game-bars]'); await p.waitForTimeout(1500)
    const fills = await p.$$eval('[data-testid=game-bars] rect.gl-b', e => e.map(r => r.getAttribute('fill')))
    console.log('under bar fills', fills.join(' '))
    await p.screenshot({ path: 'screenshots/otb-fix-under-color-390.png' })
    console.log('dock', await p.$eval('[data-testid=side-pill]', e => e.textContent))
  }
  if (want.includes('nflavg') && w === 390) {
    await p.goto(URL0 + '#/nfl/research/3052587?stat=pyds'); await wait(p, '[data-testid=side-pill]'); await p.waitForTimeout(1500)
    console.log('nfl dock', await p.$eval('[data-testid=side-pill]', e => e.textContent))
    await p.screenshot({ path: 'screenshots/otb-fix-nfl-avg-line-390.png' })
  }
  if (want.includes('routes') && w === 390) {
    for (const r of ['#/nba/research?view=trends', '#/nba/research?view=players', '#/nba/props', '#/nfl/props', '#/cbb/research', '#/cfb/research']) { await p.goto(URL0 + r); await p.waitForTimeout(3500); console.log('route', r, '->', p.url().split('#')[1], await p.$eval('[data-testid=props-views] [aria-selected=true]', e => e.textContent).catch(() => 'no switch')) }
  }
  await ctx.close()
}
console.log('errors', errs.slice(0, 5))
await b.close(); srv.kill()
