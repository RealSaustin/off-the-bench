// In/Out lineup switches: NFL (BAL at BUF, Zay Flowers Out) and NBA (CHI at BOS, Jayson Tatum Out), before and after, at 1440, 390 and 360.
// Usage: node scripts/inout-shot.mjs -> screenshots/otb-inout-*.png, prints the prop moves and overflow.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const srv = spawn('python3', ['-m', 'http.server', '4887', '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = 'http://localhost:4887/'
const log = []
const NFL = { id: '401873026', team: 'BAL', star: 'ZayFlowers', watch: ['Rashod Bateman', "Ja'Kobi Lane", 'Mark Andrews'] }
const NBA = { id: '401909278', team: 'BOS', star: 'JaysonTatum', watch: ['Paul George', 'Derrick White', 'Payton Pritchard'] }
const sizes = [['desktop', 1440, 900, false], ['mobile', 390, 844, true], ['mobile360', 360, 780, true]]
const out = {}
for (const [tag, w, h, mobile] of sizes.filter(x => !process.env.ONLY || x[0] === process.env.ONLY)) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, timezoneId: 'America/Denver' })
  await ctx.route(u => { const x = new URL(u); return !x.hostname.includes('localhost') && !x.hostname.endsWith('espn.com') }, r => { log.push('BLOCKED ' + r.request().url()); r.abort() })
  const p = await ctx.newPage()
  p.on('pageerror', e => log.push(`pageerror ${tag}: ${String(e).slice(0, 300)}`))
  const over = async name => { const o = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); console.log(`${tag} ${name.padEnd(22)} overflow ${o}px`) }
  const hide = () => p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header{position:static!important}' })
  const shot = async name => { await hide(); await p.waitForTimeout(300); await p.screenshot({ path: `screenshots/otb-inout-${name}-${tag}.png`, fullPage: true }); await over(name) }
  const settle = async () => {
    await p.waitForFunction(() => !document.body.innerText.includes('Simulating this game') && !document.body.innerText.includes('Re running with your lineup'), null, { timeout: 180000 })
    await p.waitForTimeout(700)
  }
  // Text of each watched player's prop line (desktop table rows or mobile cards)
  const props = names => p.evaluate(ns => {
    const els = [...document.querySelectorAll('[data-testid=prop-table] tbody tr, [data-testid=prop-cards] [data-testid=prop-card], table.tbl tbody tr, .md\\:hidden > div')].filter(e => e.offsetParent !== null)
    return Object.fromEntries(ns.map(n => [n, (els.find(e => e.innerText.includes(n))?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 140)]))
  }, names)
  const lineup = async (team) => {
    await p.locator('[data-testid=lineup-toggle]').click()
    await p.locator(`[data-testid=lineup-more-${team}]`).click()
  }

  // NFL: Receiving, receptions
  await p.goto(base + `#/nfl/game/${NFL.id}/players`); await p.waitForSelector('[data-testid=lineup-panel]', { timeout: 60000 }); await settle()
  await p.getByRole('button', { name: 'Receiving', exact: true }).first().click(); await p.waitForTimeout(300)
  await lineup(NFL.team)
  const nb = await props(NFL.watch)
  await shot('nfl-before')
  await p.locator(`[data-testid=io-${NFL.star}]`).click()
  await p.waitForSelector('[data-testid=custom-lineup]'); await settle(); await p.locator('[data-testid=prop-was]:visible').first().waitFor({ timeout: 60000 })
  const na = await props(NFL.watch)
  const row = await p.evaluate(() => [...document.querySelectorAll('[data-testid=lineup-row]')].filter(r => /Bateman|Flowers|Lane/.test(r.innerText)).map(r => r.innerText.replace(/\s+/g, ' ')))
  await shot('nfl-after')
  if (tag === 'desktop') {
    console.log('NFL before', nb); console.log('NFL after', na); console.log('NFL rows', row)
    console.log('NFL url', p.url())
    const nq = new URL(p.url()).search
    await p.goto(base + nq + `#/nfl/game/${NFL.id}/overview`); await settle(); await p.waitForSelector('[data-testid=lineup-compare]', { timeout: 60000 })
    console.log('NFL compare', await p.locator('[data-testid=lineup-compare]').innerText())
    await p.goto(base + nq + `#/nfl/game/${NFL.id}/game`); await settle()
    console.log('NFL game props tab has was marks:', await p.locator('[data-testid=prop-was]:visible').count())
    await p.goto(base + nq + `#/nfl/game/${NFL.id}/replay`); await p.waitForTimeout(5000)
    if (await p.locator('[data-testid=watch-start]').count()) { await p.locator('[data-testid=watch-start]').click(); await p.waitForTimeout(6000) }
    await p.screenshot({ path: '/tmp/replay-check.png' })
    const txt = await p.evaluate(() => { const c = document.body.cloneNode(true); c.querySelector('[data-testid=lineup-panel]')?.remove(); return c.innerText })
    console.log('NFL replay mentions Flowers:', /Flowers/.test(txt), 'Bateman:', /Bateman/.test(txt))
  }

  // NBA: player props, points
  await p.goto(base + `#/game/${NBA.id}/players`); await p.waitForSelector('[data-testid=lineup-panel]', { timeout: 60000 }); await settle()
  await lineup(NBA.team)
  const bb = await props(NBA.watch)
  await shot('nba-before')
  await p.locator(`[data-testid=io-${NBA.star}]`).click()
  await p.waitForSelector('[data-testid=custom-lineup]'); await settle(); await p.locator('[data-testid=prop-was]:visible').first().waitFor({ timeout: 90000 })
  const ba = await props(NBA.watch)
  await shot('nba-after')
  if (tag === 'desktop') { out.nba = { before: bb, after: ba }; out.nfl = { before: nb, after: na, rows: row }; console.log('NBA url', p.url()) }
  // Reset puts the default back
  await p.locator('[data-testid=lineup-reset]').click(); await settle()
  if (tag === 'desktop') console.log('NBA after reset chip', await p.locator('[data-testid=custom-lineup]').count(), (await props(NBA.watch))[NBA.watch[0]])
  await ctx.close()
}
console.log(log.filter(l => !l.startsWith('BLOCKED')).slice(0, 10).join('\n'))
console.log('blocked non ESPN requests:', log.filter(l => l.startsWith('BLOCKED')).length)
await import('node:fs').then(fs => fs.writeFileSync('/tmp/inout-props.json', JSON.stringify(out, null, 1)))
await b.close(); srv.kill()
