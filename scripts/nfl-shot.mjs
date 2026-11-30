// Headless screenshots of the NFL pages on the built site: screenshots/otb-nfl-*.png (desktop 1440 and mobile 390).
// Usage: node scripts/nfl-shot.mjs [name ...]   (no names = all)
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const srv = spawn('python3', ['-m', 'http.server', '4881', '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const base = 'http://localhost:4881/'
const log = []
async function open(mobile) {
  const ctx = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: 'America/Denver' } : { viewport: { width: 1440, height: 900 }, timezoneId: 'America/Denver' })
  await ctx.route(u => !new URL(u).hostname.includes('localhost'), r => { log.push('BLOCKED ' + r.request().url()); r.abort() })
  const p = await ctx.newPage()
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') log.push(`console ${m.type()}: ${m.text().slice(0, 200)}`) })
  p.on('pageerror', e => log.push(`pageerror: ${String(e).slice(0, 200)}`))
  return p
}
const only = process.argv.slice(2)
const want = n => !only.length || only.includes(n)
const gameId = process.env.GAME ?? 'auto'
const pages = [
  ['slate', '#/nfl', '[data-testid=game-card]'],
  ['game-overview', '#/nfl/game/GID/overview', 'text=Win probability'],
  ['game-matchup', '#/nfl/game/GID/matchup', 'text=How coverage and blitz enter the sim'],
  ['game-props', '#/nfl/game/GID/players', '[data-testid=prop-table], [data-testid=td-table], .divide-y-\\[3px\\]'],
  ['game-first-td', '#/nfl/game/GID/first', '[data-testid=first-td-table]'],
  ['game-markets', '#/nfl/game/GID/game', 'text=Margin of victory'],
  ['game-parlay', '#/nfl/game/GID/sgp', 'text=Build a parlay'],
  ['research', '#/nfl/research', 'text=Research'],
  ['model', '#/nfl/model', 'text=Model'],
  ['about', '#/nfl/about', 'text=How the NFL side'],
]
for (const mobile of [false, true]) {
  const p = await open(mobile)
  await p.goto(base + '#/nfl'); await p.waitForSelector('[data-testid=game-card]', { timeout: 30000 })
  const gid = gameId === 'auto' ? (await p.locator('a[href*="/nfl/game/"]').nth(Number(process.env.NTH ?? 10)).getAttribute('href')).split('/game/')[1] : gameId
  await p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 60000 })
  for (const [name, route, sel] of pages) {
    if (!want(name)) continue
    await p.goto(base + route.replace('GID', gid)); await p.reload()
    try { await p.waitForSelector(sel, { timeout: 40000 }) } catch (e) { log.push(`TIMEOUT ${name} ${mobile ? 'mobile' : 'desktop'}`) }
    await p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]') && !document.body.innerText.includes('Simulating this game'), null, { timeout: 90000 }).catch(() => log.push(`SIM NOT DONE ${name}`))
    await p.waitForTimeout(name === 'research' ? 2500 : 900)
    if (mobile) await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header{position:static!important}' })
    await p.screenshot({ path: `screenshots/otb-nfl-${name}${mobile ? '-mobile' : ''}.png`, fullPage: true })
    const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    console.log(`${mobile ? 'mobile ' : 'desktop'} ${name.padEnd(14)} overflow ${over}px`)
  }
  await p.context().close()
}
console.log(log.join('\n'))
await b.close(); srv.kill()
