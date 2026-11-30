// Phase 1 visual checks against the built site (dist-static) with real ESPN relayed: EV table, slate card, parlay pushes, trends, report, CBB about.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const PORT = 4941, U = `http://127.0.0.1:${PORT}/`
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const relay = async route => { try { const r = await fetch(route.request().url()); const acao = r.headers.get('access-control-allow-origin'); route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json', ...(acao ? { 'access-control-allow-origin': acao } : {}) }, body: Buffer.from(await r.arrayBuffer()) }) } catch { route.abort() } }
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'America/Denver' })
await ctx.route(/espn(cdn)?\.com/, relay)
await ctx.route(u => { const h = new URL(u).hostname; return h !== '127.0.0.1' && !/espn(cdn)?\.com$/.test(h) }, r => r.abort())
const p = await ctx.newPage()
const errs = []; p.on('pageerror', e => errs.push(String(e)))
const out = []
const ok = (c, m) => { out.push(`${c ? 'ok  ' : 'FAIL'} ${m}`) }
const wait = (s, t = 60000) => p.waitForSelector(s, { timeout: t }).then(() => true).catch(() => false)
const GAME = process.argv[2] || '401909936'

await p.goto(U + `#/nba/game/${GAME}`)
const dk = await wait('[data-testid=dk-table]')
ok(dk, 'game page DK table')
if (dk) {
  await p.waitForTimeout(1500)
  const el = await p.$('[data-testid=dk-table]'); await el.scrollIntoViewIfNeeded()
  const sec = await el.evaluateHandle(e => e.closest('section') ?? e.parentElement)
  await sec.asElement().screenshot({ path: 'screenshots/phase1-dk-ev-390.png' })
  out.push('dk rows: ' + JSON.stringify(await p.$$eval('[data-testid=dk-table] tbody tr', rs => rs.map(r => [...r.cells].map(c => c.textContent.trim()).join(' | ')))))
}
await p.goto(U + `#/nba/game/${GAME}/sgp`)
if (await wait('text=Load an example')) {
  await p.click('text=Load an example'); await p.waitForTimeout(800)
  await p.fill('[aria-label="Offered price"]', '+600'); await p.waitForTimeout(400)
  ok(!!(await p.$('[data-testid=sgp-ev]')), 'parlay EV at the offered price')
  await p.screenshot({ path: 'screenshots/phase1-sgp-390.png', fullPage: true })
  out.push('sgp ev: ' + (await p.$eval('[data-testid=sgp-ev]', e => e.textContent).catch(() => 'none')))
} else ok(false, 'sgp page')
await p.goto(U + '#/nba')
if (await wait('[data-testid=dk-line]')) { await p.waitForTimeout(2500); const c = await p.$$('[data-testid=dk-line]'); out.push('slate dk lines: ' + JSON.stringify(await Promise.all(c.slice(0, 3).map(x => x.textContent())))); await c[c.length - 1].scrollIntoViewIfNeeded(); await p.screenshot({ path: 'screenshots/phase1-slate-390.png' }) } else ok(false, 'slate dk line')
await p.goto(U + '#/nba/research?view=trends')
if (await wait('[data-testid=trend-card]')) {
  await p.waitForTimeout(1500)
  const names = await p.$$eval('[data-testid=trend-card]', cs => cs.map(c => c.textContent.slice(0, 80)))
  out.push('trend cards: ' + names.length + ', Gui Santos: ' + JSON.stringify(names.filter(n => /Santos/.test(n))))
} else ok(false, 'trend cards')
await p.goto(U + '#/nba/research?view=players')
if (await wait('[data-testid=slate-player]')) { await p.waitForTimeout(1200); out.push('players tonight flagged: ' + JSON.stringify(await p.$$eval('[data-testid=slate-player-status]', e => e.map(x => x.closest('a').querySelector('b').textContent + ' ' + x.textContent)))) }
await p.goto(U + '#/')
if (await wait('[data-testid=tile-props]')) { await p.waitForTimeout(3000); const t = await p.$('[data-testid=tile-props]'); out.push('home props tile: ' + (await t.textContent()).slice(0, 200)); out.push('home research tile: ' + (await p.$eval('[data-testid=tile-research]', e => e.textContent)).slice(0, 260)); await t.screenshot({ path: 'screenshots/phase1-home-props-390.png' }) }
await p.goto(U + '#/nba/model')
if (await wait('[data-testid=report-studies]')) { const el = await p.$('[data-testid=report-studies]'); const s = await el.evaluateHandle(e => e.closest('section')); await s.asElement().screenshot({ path: 'screenshots/phase1-report-studies-390.png' }); ok(true, 'report studies table') } else ok(false, 'report studies')
await p.goto(U + '#/cbb/about')
if (await wait('h1, [data-testid=page-head], p')) { await p.waitForTimeout(1500); out.push('cbb about head: ' + (await p.$$eval('p', ps => ps.map(x => x.textContent).find(t => /Off the Bench/.test(t)) ?? '')).slice(0, 200)); await p.screenshot({ path: 'screenshots/phase1-cbb-about-390.png' }) }
ok(errs.length === 0, 'no page errors ' + errs.slice(0, 3).join(' | '))
console.log(out.join('\n'))
await b.close(); srv.kill()
