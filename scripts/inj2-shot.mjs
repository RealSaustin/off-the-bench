// Quiet injury updates screenshots (mocked): screenshots/otb-inj2-*.png. node scripts/inj2-shot.mjs
// Only ESPN's NBA injury report is mocked: the first read is today's real report, later reads add a made up change (labelled mock in
// its comment) so the slate tile tag and the game page note can be shown. Everything else is real ESPN.
import { chromium } from 'playwright-core'
import { spawn, execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const PORT = 4891
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
execSync('curl -s https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries -o /tmp/nba-inj.json')
const A = JSON.parse(readFileSync('/tmp/nba-inj.json', 'utf8'))
const B = structuredClone(A)
const nowIso = new Date().toISOString().slice(0, 16) + 'Z'
const knicks = B.injuries.find(t => /Knicks/.test(t.displayName))
const tmpl = structuredClone(knicks.injuries[0])
tmpl.status = 'Out'; tmpl.date = nowIso
tmpl.shortComment = 'Brunson (right ankle) will not play Wednesday against Chicago. (Mock entry for this screenshot.)'
tmpl.athlete = { ...tmpl.athlete, displayName: 'Jalen Brunson', shortName: 'J. Brunson', firstName: 'Jalen', lastName: 'Brunson', links: [{ href: 'https://www.espn.com/nba/player/_/id/3934672/jalen-brunson', rel: ['playercard'] }] }
knicks.injuries.unshift(tmpl)
const bulls = B.injuries.find(t => /Bulls/.test(t.displayName))
const smith = bulls?.injuries.find(i => /Smith/.test(i.athlete.displayName))
if (smith) { smith.status = 'Out'; smith.date = nowIso; smith.shortComment = 'Smith will sit out Wednesday. (Mock entry for this screenshot.)' }
let report = A
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = `http://localhost:${PORT}/`
async function page(w, h, scale = 1) {
  const p = await browser.newPage({ userAgent: UA, timezoneId: 'America/Denver', viewport: { width: w, height: h }, deviceScaleFactor: scale })
  p.on('pageerror', e => console.log('PAGEERROR', e.message))
  await p.route(/basketball\/nba\/injuries/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(report) }))
  return p
}
try {
  report = A
  const p = await page(390, 844, 2)
  await p.goto(`${base}#/nba`)
  await p.waitForSelector('[data-testid=game-card]', { timeout: 120000 })
  await p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 180000 }).catch(() => {})
  await p.waitForTimeout(3000)
  report = B
  await p.click('[data-testid=live-refresh]')
  const card = p.locator('[data-testid=game-card]', { hasText: 'Chicago Bulls' }).filter({ hasText: 'New York Knicks' }).first()
  await card.locator('[data-testid=updated-tag]').waitFor({ timeout: 30000 })
  await p.waitForTimeout(4000)
  console.log('toasts:', await p.locator('[data-testid=toast]').count(), 'notice:', await p.locator('[data-testid=live-notice]').count())
  console.log('tags on slate:', await p.locator('[data-testid=updated-tag]').count())
  await card.evaluate(e => e.scrollIntoView({ block: 'center' }))
  await p.waitForTimeout(500)
  await p.screenshot({ path: 'screenshots/otb-inj2-slate-mobile.png' })
  await card.click()
  await p.waitForSelector('[data-testid=game-update-note]', { timeout: 15000 })
  await p.waitForFunction(() => /sims refreshed/.test(document.querySelector('[data-testid=game-update-note]')?.textContent || ''), null, { timeout: 90000 }).catch(() => console.log('no sims refreshed yet'))
  console.log('note:', await p.textContent('[data-testid=game-update-note]'))
  await p.evaluate(() => window.scrollTo(0, 0))
  await p.waitForTimeout(500)
  await p.screenshot({ path: 'screenshots/otb-inj2-game-mobile.png' })
  await p.click('[data-testid=game-update-dismiss]')
  console.log('after dismiss note:', await p.locator('[data-testid=game-update-note]').count())
  await p.goto(`${base}#/`)
  await p.waitForSelector('[data-testid=latest-updates]')
  await p.waitForTimeout(1500)
  console.log('home row:', (await p.textContent('[data-testid=latest-updates]')).replace(/\s+/g, ' '))
  await p.$eval('[data-testid=latest-updates]', e => e.scrollIntoView({ block: 'center' }))
  await p.waitForTimeout(400)
  await p.screenshot({ path: 'screenshots/otb-inj2-home-mobile.png' })
  await p.close()
} finally { await browser.close(); srv.kill() }
