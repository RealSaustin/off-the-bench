// Paired NBA vs NFL screenshots for the one product look: screenshots/<prefix>-{page}-{nba,nfl}-{desktop,mobile}.png
// Usage: BASE=http://localhost:4890/ PREFIX=otb-unify node scripts/unify-shot.mjs [page ...]
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
let srv
let base = process.env.BASE
if (!base) { srv = spawn('python3', ['-m', 'http.server', '4882', '-d', 'dist-static'], { stdio: 'ignore' }); base = 'http://localhost:4882/'; await new Promise(r => setTimeout(r, 800)) }
const prefix = process.env.PREFIX ?? 'otb-unify'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const log = []
const only = process.argv.slice(2)
const pages = ['slate', 'overview', 'props', 'research', 'replay'].filter(n => !only.length || only.includes(n))
const route = { nba: { slate: '#/', overview: '#/game/GID/overview', props: '#/game/GID/players', research: '#/research', replay: '#/game/GID/replay' }, nfl: { slate: '#/nfl', overview: '#/nfl/game/GID/overview', props: '#/nfl/game/GID/players', research: '#/nfl/research', replay: '#/nfl/game/GID/replay' } }
for (const mobile of [false, true]) {
  for (const sport of ['nba', 'nfl']) {
    const ctx = await b.newContext(mobile ? { viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: 'America/Denver' } : { viewport: { width: 1440, height: 900 }, timezoneId: 'America/Denver' })
    await ctx.route(u => { const h = new URL(u).hostname; return !h.includes('localhost') && !h.endsWith('espn.com') }, r => { log.push('BLOCKED ' + r.request().url()); r.abort() })
    const p = await ctx.newPage()
    p.on('pageerror', e => log.push(`pageerror ${sport}: ${String(e).slice(0, 200)}`))
    await p.goto(base + route[sport].slate); await p.waitForSelector('[data-testid=game-card]', { timeout: 60000 })
    const sel = sport === 'nba' ? 'a[href*="#/game/"]' : 'a[href*="/nfl/game/"]'
    const gid = (await p.locator(sel).first().getAttribute('href')).split('/game/')[1].split('/')[0]
    for (const name of pages) {
      await p.goto(base + route[sport][name].replace('GID', gid))
      await p.waitForTimeout(1500)
      await p.waitForFunction(() => !document.body.innerText.includes('Simulating this game'), null, { timeout: 120000 }).catch(() => log.push(`SIM NOT DONE ${sport} ${name}`))
      await p.waitForTimeout(name === 'replay' ? 3500 : name === 'research' ? 2500 : 1000)
      if (mobile) await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header{position:static!important}' })
      const file = `screenshots/${prefix}-${name}-${sport}-${mobile ? 'mobile' : 'desktop'}.png`
      await p.screenshot({ path: file, fullPage: name !== 'replay' || mobile })
      const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      console.log(`${mobile ? 'mobile ' : 'desktop'} ${sport} ${name.padEnd(9)} overflow ${over}px  ${file}`)
    }
    await ctx.close()
  }
}
console.log(log.slice(0, 30).join('\n'))
await b.close(); srv?.kill()
