// Screenshots of the defender work: a replay snap with a credited defender, Defense player props, team defense props, Research and the report section.
// Usage: node scripts/nfl-defense-shot.mjs  -> screenshots/otb-nfl-def-*.png at 1440, 390 and 360 wide, prints horizontal overflow for each
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const srv = spawn('python3', ['-m', 'http.server', '4883', '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = 'http://localhost:4883/'
const log = []
const sizes = [['desktop', 1440, 900, false], ['mobile', 390, 844, true], ['mobile360', 360, 780, true]]
for (const [tag, w, h, mobile] of sizes) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, timezoneId: 'America/Denver' })
  await ctx.route(u => !new URL(u).hostname.includes('localhost'), r => { log.push('BLOCKED ' + r.request().url()); r.abort() })
  const p = await ctx.newPage()
  p.on('console', m => { if (m.type() === 'error') log.push(`console error: ${m.text().slice(0, 200)}`) })
  p.on('pageerror', e => log.push(`pageerror: ${String(e).slice(0, 300)}`))
  await p.goto(base + '#/nfl'); await p.waitForSelector('[data-testid=game-card]', { timeout: 30000 })
  const gid = (await p.locator('a[href*="/nfl/game/"]').nth(Number(process.env.NTH ?? 10)).getAttribute('href')).split('/game/')[1]
  await p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 90000 })
  const over = async name => console.log(`${tag} ${name.padEnd(12)} overflow ${await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)}px`)
  const hide = () => p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header{position:static!important}' })
  const shot = async (name, sel) => { await hide(); await p.screenshot({ path: `screenshots/otb-nfl-def-${name}-${tag}.png`, fullPage: true }); await over(name); if (sel) { const st = p.locator(sel).first(); if (await st.count()) await st.screenshot({ path: `screenshots/otb-nfl-def-${name}-${tag}-stage.png` }) } }
  // replay on a credited snap: slow it down and catch the sack, interception or pass defended with the name tag showing
  await p.goto(base + `#/nfl/game/${gid}/replay`); await p.reload()
  await p.waitForSelector('[data-testid=field-stage]', { timeout: 60000 })
  await p.getByRole('button', { name: '1x' }).click()
  await p.getByRole('button', { name: '4x' }).click()
  for (const roles of [['Sack', 'INT', 'PD', 'TFL'], ['Tackle']]) {
    try {
      await p.waitForFunction(rs => { const e = document.querySelector('[data-testid=now-defender]'); return e && rs.some(r => e.textContent.includes(r)) }, roles, { timeout: roles.length > 1 ? 120000 : 40000, polling: 30 })
      await p.waitForTimeout(250)
      await shot(`replay-${roles[0] === 'Tackle' ? 'tackle' : 'credit'}`, '[data-testid=field-stage]')
      break
    } catch { log.push(`no ${roles[0]} snap ${tag}`) }
  }
  await p.goto(base + `#/nfl/game/${gid}/players`); await p.reload()
  await p.waitForSelector('[data-testid=prop-table]', { timeout: 60000, state: 'attached' })
  await p.getByRole('button', { name: 'Defense' }).click()
  await p.waitForTimeout(500)
  await shot('props')
  await p.goto(base + `#/nfl/game/${gid}/game`); await p.reload()
  await p.waitForSelector('[data-testid=team-defense]', { timeout: 60000 })
  await p.waitForTimeout(400)
  await p.locator('[data-testid=team-defense]').scrollIntoViewIfNeeded()
  await hide(); await p.locator('[data-testid=team-defense]').screenshot({ path: `screenshots/otb-nfl-def-team-${tag}.png` }); await over('team')
  await p.goto(base + `#/nfl/research`); await p.reload()
  await p.waitForSelector('[data-testid=research-search]', { timeout: 60000 })
  await p.locator('button:has-text("LB")').first().click().catch(() => {})
  await p.waitForTimeout(500)
  await shot('research')
  await p.goto(base + `#/nfl/model`); await p.reload()
  await p.waitForSelector('[data-testid=def-coverage]', { timeout: 60000 })
  await p.locator('[data-testid=def-coverage]').scrollIntoViewIfNeeded()
  await hide(); await p.screenshot({ path: `screenshots/otb-nfl-def-report-${tag}.png`, fullPage: false }); await over('report')
  await ctx.close()
}
console.log(log.join('\n'))
await b.close(); srv.kill()
