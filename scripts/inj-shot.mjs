// Injury watcher screenshots (mocked): screenshots/otb-inj-*.png. node scripts/inj-shot.mjs
// Only ESPN's NBA injury report is mocked: the first read is today's real report, later reads add a made up change (labelled mock in
// its comment) so the toast, the Home "Latest updates" list and the sims refresh can be shown. Everything else is real ESPN.
import { chromium } from 'playwright-core'
import { spawn, execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const PORT = 4889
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
  await p.route(/basketball\/nba\/injuries/, r => (console.log('MOCK', report === A ? 'A' : 'B', r.request().url().slice(-30)), r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(report) })))
  return p
}
try {
  for (const [name, w, h, scale] of [['home-desktop', 1440, 1000, 1], ['home-mobile', 390, 844, 2]]) {
    report = A
    const p = await page(w, h, scale)
    await p.goto(base)
    await p.waitForFunction(() => /checked/.test(document.querySelector('[data-testid=watch-nba]')?.textContent || ''), null, { timeout: 30000 })
    await p.waitForTimeout(2500)
    report = B
    await p.click('[data-testid=updates-refresh]')
    await p.waitForTimeout(3000)
    console.log('after click:', await p.textContent('[data-testid=latest-updates]'))
    await p.waitForSelector('[data-testid=toast]', { timeout: 15000 })
    await p.waitForTimeout(600)
    await p.$eval('[data-testid=latest-updates]', e => e.scrollIntoView({ block: 'center' }))
    await p.waitForTimeout(400)
    console.log(name, 'toast:', await p.textContent('[data-testid=toast]'))
    console.log(name, 'rows:', await p.$$eval('[data-testid=update-row]', es => es.map(e => e.innerText.replace(/\s+/g, ' ').slice(0, 140))))
    await p.screenshot({ path: `screenshots/otb-inj-${name}.png` })
    if (name === 'home-desktop') {
      await p.goto(`${base}#/feed?kind=injury`); await p.waitForSelector('[data-testid=feed-injury]', { timeout: 15000 }); await p.waitForTimeout(500)
      await p.screenshot({ path: 'screenshots/otb-inj-feed-desktop.png' })
    }
    await p.close()
  }
  // NBA sims: the change re runs CHI @ NY and the toast says so
  {
    report = A
    const p = await page(1440, 1000)
    await p.goto(`${base}#/nba`)
    await p.waitForSelector('[data-testid=game-card]', { timeout: 120000 })
    await p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 180000 }).catch(() => {})
    await p.waitForTimeout(1500)
    console.log('cadence:', await p.textContent('[data-testid=live-cadence]'))
    report = B
    await p.click('[data-testid=live-refresh]')
    await p.waitForFunction(() => /sims refreshed/.test([...document.querySelectorAll('[data-testid=toast]')].map(e => e.textContent).join(' ')), null, { timeout: 90000 })
    await p.waitForTimeout(500)
    console.log('sims toast:', await p.$$eval('[data-testid=toast]', es => es.map(e => e.innerText.replace(/\s+/g, ' '))))
    console.log('notice:', await p.textContent('[data-testid=live-notice]').catch(() => null))
    await p.screenshot({ path: 'screenshots/otb-inj-sims-desktop.png' })
    await p.close()
  }
} finally { await browser.close(); srv.kill() }
