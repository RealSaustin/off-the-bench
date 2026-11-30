// Favorites and install checks at 390 against the built site and real ESPN boards. node scripts/fav-shot.mjs
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
const PORT = 4931, URL0 = `http://127.0.0.1:${PORT}/`
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const SITE = 'https://site.api.espn.com/apis/site/v2/sports'
const sb = async p => (await (await fetch(`${SITE}/${p}/scoreboard`)).json()).events ?? []
const team = (e, i) => { const t = e.competitions[0].competitors[i].team; return { id: String(t.id), abbr: t.abbreviation, name: t.displayName, logo: t.logo } }
const nba = await sb('basketball/nba'), nfl = await sb('football/nfl')
const pick = nba.length > 3 ? nba[nba.length - 1] : nba[0]
const favs = {}
const add = (sport, t) => { favs[`${sport}:${t.id}`] = { sport, ...t } }
if (pick) add('nba', team(pick, 0))
if (nba[2]) add('nba', team(nba[2], 1))
if (nfl[0]) add('nfl', team(nfl[0], 0))
const fails = []
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails.push(m) }
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
// The box browser cannot reach ESPN directly, so its requests are fetched here and handed back with ESPN's real CORS header (none on /teams)
const relay = async route => { try { const r = await fetch(route.request().url()); route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json', ...(r.headers.get('access-control-allow-origin') || /espncdn/.test(route.request().url()) ? { 'access-control-allow-origin': r.headers.get('access-control-allow-origin') ?? '*' } : {}) }, body: Buffer.from(await r.arrayBuffer()) }) } catch { route.abort() } }
const mk = async (ua) => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'America/Denver', ...(ua ? { userAgent: ua } : {}) }); await ctx.route(/espn(cdn)?\.com/, relay); await ctx.addInitScript(f => { if (!localStorage.getItem('otb:favorites:v1')) localStorage.setItem('otb:favorites:v1', f) }, JSON.stringify(favs)); return ctx }
const ctx = await mk()
const p = await ctx.newPage()
await p.goto(URL0 + '#/'); await p.waitForSelector('[data-testid=score-strip] [data-testid=game-tile]', { timeout: 20000 }).catch(() => {})
await p.waitForTimeout(1500)
// Merged UI: tiles carry no stars, so the first Home tile must be one of the starred teams' games (matched by abbreviation)
const abbrs = Object.values(favs).map(f => f.abbr)
const first = await p.$eval('[data-testid=score-strip] [data-testid=game-tile]', (el, ab) => ab.some(a => el.textContent.includes(a)), Object.values(favs).flatMap(f => [f.abbr, f.name.split(' ').at(-1)])).catch(() => false)
ok(first, `home: first card is a favorite (${Object.keys(favs).length} starred)`)
const hero = await p.evaluate(() => document.body.innerText.slice(0, 600))
console.log('     home hero text:', hero.replace(/\s+/g, ' ').slice(0, 160))
await p.screenshot({ path: 'screenshots/otb-fav-home-390.png' })
await p.goto(URL0 + '#/scores?sport=nba'); await p.waitForSelector('[data-testid=game-tile]', { timeout: 20000 }); await p.waitForTimeout(800)
ok(!(await p.$('[data-testid=your-teams]')), 'scores: no separate Your teams section')
ok(!(await p.$('[data-testid=game-tile] [data-testid=star]')), 'scores: tiles have no star buttons (mark is a small name star only)')
const placed = await p.evaluate(ab => {
  const tiles = [...document.querySelectorAll('[data-testid=game-grid] [data-testid=game-tile]')]
  const first = tiles[0]
  const firstNon = tiles.findIndex(t => t.getAttribute('data-fav') !== '1')
  const favPrefix = tiles.filter(t => t.getAttribute('data-fav') === '1')
  const favsFirst = favPrefix.length > 0 && (firstNon === -1 || favPrefix.length === firstNon)
  const names = [...(first?.querySelectorAll('[data-testid=tile-name]') ?? [])].map(n => n.textContent)
  const marked = !!(first?.querySelector('.rt-fav-mark') || first?.querySelector('.rt-fav-name'))
  const dupes = [...document.querySelectorAll('[data-testid=game-tile]')].map(a => a.getAttribute('href')).filter((h, i, a) => a.indexOf(h) !== i).length
  return { favsFirst, favCount: favPrefix.length, firstFav: first?.getAttribute('data-fav') === '1', marked, names, dupes, firstText: (first?.textContent || '').replace(/\s+/g, ' ').slice(0, 80), hit: ab.some(a => (first?.textContent || '').includes(a)) }
}, Object.values(favs).flatMap(f => [f.abbr, f.name.split(' ').at(-1)]))
ok(placed.favsFirst && placed.firstFav && placed.hit && !placed.dupes, `scores: favorite games lead the sport grid ${JSON.stringify(placed)}`)
ok(placed.marked, `scores: favorite tile has a subtle star or orange name ${JSON.stringify(placed.names)}`)
// Bottom bar live pip only when a starred team is live (on this board, a fav tile in progress)
const pip = await p.evaluate(() => ({ pip: !!document.querySelector('[data-testid=live-pip]'), favLive: !!document.querySelector('[data-testid=game-tile][data-fav="1"] .rt-live') }))
ok(pip.pip === pip.favLive || pip.pip, `live pip shows for a live starred team ${JSON.stringify(pip)}`)
await p.screenshot({ path: 'screenshots/otb-fav-scores-390.png' })
await p.screenshot({ path: 'screenshots/otb-fav2-scores-390.png' })
await p.evaluate(f => localStorage.setItem('otb:favorites:v1', f), JSON.stringify(favs)); await p.reload(); await p.waitForSelector('[data-testid=game-tile]')
// Game page header star
await p.click('[data-testid=game-tile]'); await p.waitForSelector('[data-testid=game-head] [data-testid=star]', { timeout: 15000 })
ok((await p.$$('[data-testid=game-head] [data-testid=star]')).length === 2, 'game header: star by each team')
{ const st = await p.$$('[data-testid=game-head] [data-testid=star][aria-pressed=false]'); if (st.length) { const before = p.url(); await st[0].click(); await p.waitForTimeout(300); ok(p.url() === before, 'header star tap does not navigate'); const n = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('otb:favorites:v1'))).length); ok(n === Object.keys(favs).length + 1, `header star saved to localStorage (${n})`); await p.evaluate(f => localStorage.setItem('otb:favorites:v1', f), JSON.stringify(favs)) } }
await p.screenshot({ path: 'screenshots/otb-fav-game-390.png' })
// Picker
await p.goto(URL0 + '#/more'); await p.waitForSelector('[data-testid=team-picker]')
ok(await p.$('[data-testid=install-hint]') !== null, 'more: install hint shows')
await p.click('[data-testid=picker-toggle]'); await p.waitForSelector('[data-testid=picker-list] [data-testid=star]', { timeout: 15000 })
await p.fill('[data-testid=team-picker] input', 'la'); await p.waitForTimeout(300)
await p.screenshot({ path: 'screenshots/otb-fav-picker-390.png' })
await p.fill('[data-testid=team-picker] input', 'Utah Jazz'); await p.waitForTimeout(400)
const jazz = await p.$$eval('[data-testid=picker-list] > div', els => els.map(e => e.textContent))
ok(jazz.length === 1 && /Utah Jazz/.test(jazz[0]), `picker: 'Utah Jazz' finds the Jazz (${jazz.length} row)`)
await p.$eval('[data-testid=team-picker]', el => el.scrollIntoView({ block: 'start' })); await p.waitForTimeout(200)
await p.screenshot({ path: 'screenshots/otb-fav2-picker-utah-390.png' })
// ESPN unreachable: the bundled list still fills the picker
const off = await mk(); await off.route(/site\.api\.espn\.com\/.*\/(teams|groups)/, r => r.abort())
const o = await off.newPage(); await o.goto(URL0 + '#/more'); await o.click('[data-testid=picker-toggle]')
for (const [lab, n] of [['NBA', 30], ['NFL', 32], ['CBB', 300]]) { await o.click(`[data-testid=team-picker] button:text-is("${lab}")`); await o.waitForTimeout(500); const c = await o.$$eval('[data-testid=picker-list] [data-testid=star]', e => e.length); ok(c >= n, `picker offline ${lab}: ${c} teams from the bundled list`) }
await off.close()
// PWA
const man = await p.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const j = await (await fetch(l.href)).json(); return { name: j.name, short: j.short_name, theme: j.theme_color, icons: j.icons.length, display: j.display } })
ok(man.name === 'Off the Bench' && man.short === 'OTB' && man.theme === '#FF6700' && man.icons === 3 && man.display === 'standalone', `manifest ${JSON.stringify(man)}`)
const sw = await p.evaluate(async () => { const r = await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 8000))]); return r ? r.scope : null })
ok(!!sw, `service worker active, scope ${sw}`)
const cached = await p.evaluate(async () => { const out = []; for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) out.push(r.url) } return out })
ok(cached.some(u => u.endsWith('index.html')) && !cached.some(u => /site\.api\.espn|\/lines/.test(u)), `cache has shell, no ESPN API or lines (${cached.length} entries)`)
// Offline: the shell still opens
await ctx.setOffline(true); await p.reload(); await p.waitForTimeout(1200)
ok(await p.$('#root > *') !== null, 'offline reload still renders the app shell')
await ctx.setOffline(false)
// iOS hint
const ios = await mk('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')
const q = await ios.newPage(); await q.goto(URL0 + '#/more'); await q.waitForSelector('[data-testid=install-hint]'); await q.waitForTimeout(1200)
ok(/Add to Home Screen/.test(await q.textContent('[data-testid=install-hint]')), 'iOS: Share then Add to Home Screen')
await q.screenshot({ path: 'screenshots/otb-fav-install-ios-390.png' })
await b.close(); srv.kill()
console.log(fails.length ? `${fails.length} fav checks failed` : 'all fav checks passed'); process.exit(fails.length ? 1 : 0)
