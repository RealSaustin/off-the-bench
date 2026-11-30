// Standings, team, player and share card checks at 390 (and 360 overflow) against the built site and real ESPN. node scripts/pages-shot.mjs
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { readFileSync, copyFileSync } from 'node:fs'
const PORT = 4933, URL0 = `http://127.0.0.1:${PORT}/`
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', process.env.OUTDIR || 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const hub = JSON.parse(readFileSync((process.env.OUTDIR || 'dist-static') + '/data/hub.json', 'utf8'))
const fails = []
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails.push(m) }
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
// The box browser cannot reach ESPN, so requests are fetched here and handed back with only ESPN's real CORS header
const relay = async route => { try { const r = await fetch(route.request().url()); const acao = r.headers.get('access-control-allow-origin'); route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json', ...(acao ? { 'access-control-allow-origin': acao } : {}) }, body: Buffer.from(await r.arrayBuffer()) }) } catch { route.abort() } }
const mk = async w => { const ctx = await b.newContext({ viewport: { width: w, height: 844 }, deviceScaleFactor: 2, timezoneId: 'America/Denver', acceptDownloads: true }); await ctx.route(/espn(cdn)?\.com/, relay); return ctx }
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const errs = []
const ctx = await mk(390), p = await ctx.newPage()
p.on('pageerror', e => errs.push(String(e)))
const wait = (s, t = 20000) => p.waitForSelector(s, { timeout: t }).then(() => true).catch(() => false)

// Standings
for (const [sp, min] of [['nba', 30], ['nfl', 32], ['cbb', 8]]) {
  await p.goto(URL0 + `#/standings?sport=${sp}${sp === 'cbb' ? '&view=table' : ''}`); const got = await wait('[data-testid=stand-row]')
  await p.waitForTimeout(400)
  const n = await p.$$eval('[data-testid=stand-row]', e => e.length).catch(() => 0), g = await p.$$eval('[data-testid=stand-group]', e => e.length).catch(() => 0)
  ok(got && n >= min, `standings ${sp}: ${n} rows in ${g} groups`)
  if (sp === 'nfl') await p.screenshot({ path: 'screenshots/otb-stand-390.png' })
}
await p.goto(URL0 + '#/standings?sport=nba&view=div'); await wait('[data-testid=stand-group]')
ok(await p.$$eval('[data-testid=stand-group]', e => e.length) === 6, 'standings nba division view: 6 divisions')

// Team page from standings
await p.goto(URL0 + '#/standings?sport=nba'); await wait('[data-testid=stand-row]')
await p.click('[data-testid=stand-row]'); ok(await wait('[data-testid=team-head]'), `standings row opens team page ${p.url().split('#')[1]}`)
ok(await wait('[data-testid=sched-row]'), `team schedule: ${await p.$$eval('[data-testid=sched-row]', e => e.length).catch(() => 0)} games`)
ok((await p.$$('[data-testid=team-head] [data-testid=star]')).length === 1, 'team header has a star')
await p.screenshot({ path: 'screenshots/otb-team-390.png' })
await p.click('[role=tab]:has-text("Stats")'); ok(await wait('[data-testid=team-leaders]'), 'team stats: leaders load')
ok(await wait('[data-testid=team-stats]'), 'team stats: stat categories load')
await p.click('[role=tab]:has-text("Roster")'); ok(await wait('[data-testid=roster-row]'), `team roster: ${await p.$$eval('[data-testid=roster-row]', e => e.length).catch(() => 0)} players`)

// Player page from roster
await p.click('[data-testid=roster-row]'); ok(await wait('[data-testid=player-head]'), `roster row opens player page ${p.url().split('#')[1]}`)
ok(await wait('[data-testid=log-row]'), `player game log: ${await p.$$eval('[data-testid=log-row]', e => e.length).catch(() => 0)} rows`)
ok(await p.$('[data-testid=player-trend]') !== null, 'player trend chart')
ok(await p.$('[data-testid=player-season]') !== null, 'player season averages')

// Slate player with sims
const sid = hub.sports.nba.players?.[0]
await p.goto(URL0 + `#/player/nba/${sid}`); await wait('[data-testid=player-head]'); await wait('[data-testid=player-next]', 10000)
ok(await p.$('[data-testid=player-sim-link]') !== null, `slate player ${sid}: sim projections link`)
await p.waitForTimeout(500); await p.screenshot({ path: 'screenshots/otb-player-390.png' })
await p.goto(URL0 + '#/player/nfl/3139477'); ok(await wait('[data-testid=log-row]'), 'nfl player page game log')
await p.goto(URL0 + '#/player/cbb/' + (hub.sports.cbb.players?.[0] ?? '')); ok(await wait('[data-testid=player-head]'), 'cbb player page')

// 360 overflow
const c360 = await mk(360), q = await c360.newPage()
for (const r of ['#/standings?sport=nba', '#/standings?sport=nfl', '#/standings?sport=cbb&view=table', `#/team/nfl/${'12'}`, `#/player/nba/${sid}`, '#/player/nfl/3139477']) {
  await q.goto(URL0 + r); await q.waitForSelector('[data-testid=stand-row],[data-testid=sched-row],[data-testid=log-row]', { timeout: 20000 }).catch(() => {}); await q.waitForTimeout(500)
  const o = await overflow(q); ok(o <= 0, `360 no sideways overflow ${r} (${o}px)`)
}
await c360.close()

// Links: game header team, tile logo, box score name
await p.goto(URL0 + '#/team/nba/' + (p.url().match(/team\/nba\/(\d+)/)?.[1] ?? '2'))
await p.goto(URL0 + '#/standings?sport=nba'); await wait('[data-testid=stand-row]'); await p.click('[data-testid=stand-row]'); await wait('[data-testid=sched-row]')
const past = await p.$$('[data-testid=sched-row]:has(.text-good), [data-testid=sched-row]:has(.text-\\[\\#ff8c8c\\])')
let shared = false
if (past.length) {
  await past[0].click(); ok(await wait('[data-testid=game-head]'), 'past game row opens game page')
  ok((await p.$$('[data-testid=head-team]')).length === 2, 'game header links both teams')
  const teamTab = await p.$('[data-testid=game-head] [role=tablist] [role=tab]:nth-child(3)'); if (teamTab) { await teamTab.click(); ok(await wait('[data-testid=box-player]', 10000), 'box score names link to player pages') }
  if (await wait('[data-testid=share-btn]', 5000)) {
    await p.evaluate(() => scrollTo(0, 0))
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.click('[data-testid=share-btn]')])
    await dl.saveAs('screenshots/otb-share-final.png'); shared = true
    ok(/final\.png$/.test(dl.suggestedFilename()), `final share card downloads ${dl.suggestedFilename()}`)
    await p.screenshot({ path: 'screenshots/otb-share-390.png' })
  }
}
ok(shared, 'share card for a final score')
await p.goto(URL0 + '#/scores?sport=nba'); await wait('[data-testid=tile-team]')
const before = p.url(); await p.click('[data-testid=tile-team]'); await p.waitForTimeout(600)
ok(p.url() !== before && /#\/team\/nba\//.test(p.url()), 'tile logo opens the team page')
// Prop and sim cards
await p.goto(URL0 + `#/nba/research/${sid}`); if (await wait('[data-testid=share-btn]')) { await p.waitForTimeout(1500); const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.click('[data-testid=share-btn]')]); await dl.saveAs('screenshots/otb-share-prop.png'); ok(true, `prop card ${dl.suggestedFilename()}`) } else ok(false, 'prop share button')
ok(await p.$('[data-testid=research-player-page]') !== null, 'research page links the player page')
await p.goto(URL0 + `#/nba/game/${hub.sports.nba.ids[0]}`); if (await wait('[data-testid=share-btn]', 60000)) { const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.click('[data-testid=share-btn]')]); await dl.saveAs('screenshots/otb-share-sim.png'); ok(true, `sim card ${dl.suggestedFilename()}`) } else ok(false, 'sim share button')
// College rankings (default view on CBB and CFB standings)
for (const sp of ['cbb', 'cfb']) {
  await p.goto(URL0 + `#/standings?sport=${sp}`); ok(await wait('[data-testid=rank-row]'), `${sp} standings opens on rankings`)
  const polls = await p.$$eval('[data-testid=rankings] [role=group] button', e => e.map(x => x.textContent))
  ok(polls.includes('AP') && polls.includes('Coaches') && (sp === 'cbb' || polls[0] === 'CFP' || !polls.includes('CFP')), `${sp} polls: ${polls.join(', ')}`)
  ok(await p.$$eval('[data-testid=rank-row]', e => e.length) === 25, `${sp}: 25 ranked teams`)
  if (sp === 'cfb') await p.screenshot({ path: 'screenshots/otb-rank-390.png' })
  await p.click('[data-testid=poll-ap]'); await p.waitForTimeout(200)
  const t = await p.$('[data-testid=others-toggle]'); if (t) { await t.click(); ok(await p.$('[data-testid=others]') !== null, `${sp} AP others receiving votes expands`) }
  if (sp === 'cbb') await p.screenshot({ path: 'screenshots/otb-rank-cbb-390.png' })
  await p.click('[data-testid=college-view] button:has-text("Standings")'); ok(await wait('[data-testid=stand-row]'), `${sp} conference standings table`)
}
// CFB hub
await p.goto(URL0 + '#/scores?sport=cfb&day=all'); ok(await wait('[data-testid=game-tile]'), 'cfb scores: Top 25 tiles')
const n25 = await p.$$eval('[data-testid=game-tile]', e => e.length)
const ranked = await p.$$eval('[data-testid=game-tile]', e => e.filter(x => /^\d{1,2}$/.test(x.querySelector('.rt-rank')?.textContent ?? '')).length)
ok(ranked > 0, `cfb tiles show ranks (${ranked} of ${n25})`)
ok(await p.$('[data-testid=week-strip]') !== null, 'cfb week strip')
{ const wkc = async () => p.$eval('[data-testid=week-strip]', c => { const on = [...c.querySelectorAll('button')].filter(x => x.getAttribute('aria-pressed') === 'true'), lit = [...c.querySelectorAll('button')].filter(x => x.className.includes('text-brand')); const el = on[0], cr = c.getBoundingClientRect(), er = el?.getBoundingClientRect(); return { n: on.length, lit: lit.length === 1 && lit[0] === el, label: el?.innerText.replace(/\n/g, ' '), off: er ? Math.abs(er.left + er.width / 2 - (cr.left + cr.width / 2)) : 999, vis: !!er && er.left >= cr.left - 1 && er.right <= cr.right + 1 } })
  const w0 = await wkc(); ok(w0.n === 1 && w0.lit && /This week/.test(w0.label) && w0.vis && (w0.off < 8 || (await p.$eval('[data-testid=week-strip]', c => c.scrollLeft === 0 || c.scrollLeft + c.clientWidth >= c.scrollWidth - 1))), `cfb week strip centers and lights the current week on load (${w0.label}, off ${Math.round(w0.off)}px)`)
  await p.screenshot({ path: 'screenshots/otb-cfb-weekfix-390.png' })
  await p.hover('[data-testid=week-strip] button:first-child').catch(() => {}); const wh = await wkc(); ok(wh.lit && wh.label === w0.label, 'week highlight stays on the selected week while another chip is hovered')
  await p.click('[data-testid=week-strip] button:nth-child(3)'); await p.waitForTimeout(900); const w1 = await wkc(); ok(w1.n === 1 && w1.lit && /Week 3/.test(w1.label) && w1.vis, `cfb week strip follows a picked week (${w1.label})`)
  await p.goto(URL0 + '#/scores?sport=nfl'); await wait('[data-testid=week-strip] [aria-pressed=true]'); await p.waitForTimeout(1200); const wn = await wkc(); ok(wn.n === 1 && wn.lit && wn.vis && wn.off < 8, `nfl week strip centers the current week (${wn.label})`)
  await p.goto(URL0 + '#/scores?sport=cfb&day=all'); await wait('[data-testid=game-tile]') }
await p.screenshot({ path: 'screenshots/otb-cfb-scores-390.png' })
await p.click('[data-testid=cfb-filter] button:has-text("All FBS")'); await p.waitForTimeout(2500)
const nAll = await p.$$eval('[data-testid=game-tile]', e => e.length); ok(nAll > n25, `cfb All FBS shows more games (${nAll} vs ${n25})`)
await p.selectOption('[data-testid=cfb-filter] select', '8'); await p.waitForTimeout(2500)
ok(await p.$$eval('[data-testid=game-tile]', e => e.length) > 0, 'cfb SEC filter has games')
await p.goto(URL0 + '#/scores?sport=cfb&day=all'); await wait('[data-testid=game-tile]'); await p.click('[data-testid=game-tile]')
ok(await wait('[data-testid=game-head]'), 'cfb game page opens'); await p.waitForTimeout(1200)
ok(await p.$('[data-testid=head-rank]') !== null, 'cfb game header shows rank')
ok(await p.$('[data-testid=sim-link]') === null, 'cfb game has no sim link')
await p.screenshot({ path: 'screenshots/otb-cfb-game-390.png' })
ok((await p.$$('[data-testid=head-team]')).length === 2, 'cfb game header team links')
await p.click('[data-testid=head-team]'); ok(await wait('[data-testid=sched-row]'), 'cfb team page schedule')
await p.click('[role=tab]:has-text("Roster")'); ok(await wait('[data-testid=roster-row]'), 'cfb roster')
await p.click('[data-testid=roster-row]'); ok(await wait('[data-testid=player-head]'), 'cfb player page')
ok(await p.$('[data-testid=sport-switch]') === null, 'no global sport switch in the header')
const sims = await p.$$eval('a', as => as.filter(a => /Sims/.test(a.textContent ?? '')).map(a => a.getAttribute('href')))
ok(sims.every(h => !/cfb/.test(h ?? '')), `Sims tab never points at CFB (${sims[0]})`)
// Days for every sport: football game-day row under the week strip, Yesterday/Today/Tomorrow on basketball; deep history back to ESPN's first seasons
{ const pressed = sel => p.$eval(sel + ' [aria-pressed=true]', e => e.innerText.replace(/\n/g, ' ')).catch(() => '')
  const tiles = () => p.$$eval('[data-testid=game-tile]', e => e.length)
  await p.goto(URL0 + '#/scores?sport=nfl'); ok(await wait('[data-testid=game-days] button'), 'nfl: game-day row')
  const nd = await p.$$eval('[data-testid=game-days] button', b => b.map(x => x.innerText.replace(/\n/g, ' '))); const nOn = await pressed('[data-testid=game-days]')
  ok(nd.length >= 3 && !/All week/.test(nOn), `nfl days ${nd.join(' | ')}; default ${nOn}`)
  await wait('[data-testid=game-tile]'); const n1 = await tiles(); await p.waitForTimeout(500); await p.screenshot({ path: 'screenshots/otb-days-nfl-390.png' })
  await p.click('[data-testid=game-days] button:first-child'); await p.waitForTimeout(400); const n2 = await tiles(); ok(n2 > n1, `nfl All week shows more games (${n1} then ${n2})`)
  await p.goto(URL0 + '#/scores?sport=cfb'); ok(await wait('[data-testid=game-days] button'), 'cfb: game-day row'); ok(!/All week/.test(await pressed('[data-testid=game-days]')), `cfb default day ${await pressed('[data-testid=game-days]')}`)
  for (const [sp, wq, tag] of [['cfb', '3', 'cfb Week 3'], ['nfl', '2', 'nfl Week 2'], ['nfl', '2010-5', 'nfl 2010 Week 5']]) {
    await p.goto(URL0 + `#/scores?sport=${sp}&week=${wq}`); await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(1200); ok(await wait('[data-testid=game-days] button'), `${tag}: game-day chips`); await wait('[data-testid=game-tile]')
    const ds = await p.$$eval('[data-testid=game-days] button', b => b.map(x => x.innerText.replace(/\n/g, ' '))); const all0 = await tiles()
    await p.click('[data-testid=game-days] button:nth-child(2)'); await p.waitForTimeout(400); const one = await tiles(); const lbl = await pressed('[data-testid=game-days]')
    const fin = await p.$$eval('[data-testid=game-tile]', e => e.every(x => /Final/i.test(x.innerText)))
    ok(ds.length >= 3 && one > 0 && one < all0 && fin, `${tag}: ${ds.length - 1} days (${ds.slice(1).map(d => d.split(' ').pop()).join(' ')}), ${lbl} shows ${one} of ${all0} finals`)
    if (sp === 'cfb') await p.screenshot({ path: 'screenshots/otb-days-cfbpast-390.png' }) }
  await p.goto(URL0 + '#/scores?sport=cbb'); await wait('[data-testid=day-strip] [aria-pressed=true]'); await wait('[data-testid=game-tile]'); await p.waitForTimeout(600)
  const cs = await p.$eval('[data-testid=day-strip]', c => { const el = c.querySelector('[aria-pressed=true]'), cr = c.getBoundingClientRect(), er = el.getBoundingClientRect(); return { t: c.innerText, on: el.innerText.replace(/\n/g, ' '), off: Math.abs(er.left + er.width / 2 - cr.left - cr.width / 2) } })
  ok(/Yesterday/.test(cs.t) && /Tomorrow/.test(cs.t) && /Today/.test(cs.on) && cs.off < 8, `cbb day strip: Yesterday, Today (centered ${Math.round(cs.off)}px), Tomorrow`)
  await p.screenshot({ path: 'screenshots/otb-days-cbb-390.png' })
  await p.click('[data-testid=open-picker]'); await wait('[data-testid=year-select]'); const cy = await p.$$eval('[data-testid=year-select] option', o => o.map(x => x.value)); ok(cy.at(-1) === '2001', `cbb date picker years back to ${cy.at(-1)}`)
  await p.selectOption('[data-testid=year-select]', '2001'); await p.waitForTimeout(200); await p.keyboard.press('Escape')
  await p.goto(URL0 + '#/scores?sport=nba&date=1994-12-13'); ok(await wait('[data-testid=game-tile]'), 'nba 1994 day loads finals'); 
  await p.goto(URL0 + '#/scores?sport=nfl'); await wait('[data-testid=season-select]'); const ny = await p.$$eval('[data-testid=season-select] option', o => o.map(x => x.value)); ok(ny.at(-1) === '1999', `nfl seasons back to ${ny.at(-1)}`)
  await p.selectOption('[data-testid=season-select]', '1999'); await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(1500); ok(await wait('[data-testid=game-tile]'), 'nfl 1999 week 1 finals'); ok(/1999/.test(p.url()), 'nfl old season in the URL')
  await p.click('[data-testid=game-tile]'); ok(await wait('[data-testid=game-head]') && /\/scores\/nfl\/19\d+$/.test(p.url()), `nfl 1999 final game page opens (${p.url().split('#')[1]})`); await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(1500)
  // Some 1999 games carry 0-0 in ESPN's own data, so the screenshot uses Vikings at Falcons, Sept 12 1999 (14-17 in ESPN)
  await p.goto(URL0 + '#/scores/nfl/190912001'); await wait('[data-testid=game-head]'); await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(1200)
  ok(await p.$eval('main', e => /Final/i.test(e.innerText) && !/(could not|error|undefined|NaN)/i.test(e.innerText)), 'old game page shows a final with no error text')
  ok(await p.$eval('main', e => /no play by play/i.test(e.innerText)), 'old game says ESPN has no play by play')
  ok(await p.$('[data-testid=sim-link]') === null, 'old final has no sim link')
  await p.click('[role=tab]:has-text("Game")').catch(() => {}); await p.waitForTimeout(800)
  await p.screenshot({ path: 'screenshots/otb-history-old-390.png' })
  await p.goto(URL0 + '#/scores?sport=cfb&cfb=fbs'); await wait('[data-testid=season-select]'); await p.selectOption('[data-testid=season-select]', '2001'); await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(1500); ok(await wait('[data-testid=game-tile]'), 'cfb 2001 week 1 finals')
  await p.click('[data-testid=game-tile]'); ok(await wait('[data-testid=game-head]') && /\/scores\/cfb\/2/.test(p.url()), `cfb 2001 game page opens (${p.url().split('#')[1]})`); await p.waitForTimeout(800) }
// Tile names fit: full school or team names, no ellipsis, at 390 and 360 (CFB Week 3 Friday finals, then other boards)
{ const cut = pg => pg.$$eval('[data-testid=tile-name] > span:last-of-type', e => e.filter(x => x.scrollWidth > x.clientWidth + 1 || x.scrollHeight > x.clientHeight + 1).map(x => x.textContent))
  const fri = async pg => { await pg.goto(URL0 + '#/scores?sport=cfb&week=3'); await pg.waitForLoadState('networkidle').catch(() => {}); await pg.waitForTimeout(1200); await pg.waitForSelector('[data-testid=game-days] button', { timeout: 20000 }); await pg.click('[data-testid=game-days] button:nth-child(2)'); await pg.waitForTimeout(500) }
  await fri(p); const c390 = await cut(p); const nm = await p.$$eval('[data-testid=tile-name] > span:last-of-type', e => e.map(x => x.textContent).join(', '))
  ok(c390.length === 0, `cfb Week 3 Fri names fit at 390 (${nm})${c390.length ? ' cut: ' + c390.join(', ') : ''}`)
  await p.screenshot({ path: 'screenshots/otb-namesfix-390.png' })
  const c3 = await mk(360), q3 = await c3.newPage(); await fri(q3); const c360 = await cut(q3); ok(c360.length === 0, `cfb Week 3 Fri names fit at 360${c360.length ? ' cut: ' + c360.join(', ') : ''}`)
  for (const u of ['#/scores?sport=cfb&cfb=fbs&day=all', '#/scores?sport=nfl&day=all', '#/scores?sport=nba', '#/scores?sport=cbb']) { await q3.goto(URL0 + u); await q3.waitForSelector('[data-testid=game-tile]', { timeout: 20000 }).catch(() => {}); await q3.waitForTimeout(600); const c = await cut(q3); const n = await q3.$$eval('[data-testid=tile-name]', e => e.length); ok(c.length <= Math.max(1, Math.floor(n * 0.03)), `360 ${u}: ${c.length} of ${n} names cut${c.length ? ' (' + c.slice(0, 5).join(', ') + ')' : ''}`) }
  await p.goto(URL0 + '#/standings?sport=nfl'); await p.waitForSelector('[data-testid=stand-row]'); const sc = await p.$$eval('[data-testid=stand-row] span.truncate > span.truncate', e => e.filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.textContent + ':' + x.clientWidth + '/' + x.scrollWidth)); ok(sc.length === 0, `390 nfl standings names fit${sc.length ? ' cut: ' + sc.join(', ') : ''}`)
  await c3.close() }
// FCS: scoreboard filter, FCS Coaches poll, FCS conference standings, game, team and player pages, baked favorites
{ await p.goto(URL0 + '#/scores?sport=cfb&cfb=fcs&day=all'); ok(await wait('[data-testid=game-tile]'), 'fcs scores: tiles')
  const nf = await p.$$eval('[data-testid=game-tile]', e => e.length); ok(nf > 10, `fcs scores: ${nf} games`)
  ok(await p.$eval('[data-testid=cfb-filter] button[aria-pressed=true]', e => e.textContent) === 'FCS', 'fcs filter chip on')
  await p.waitForTimeout(600); await p.screenshot({ path: 'screenshots/otb-fcs-scores-390.png' })
  await p.click('[data-testid=game-tile]'); ok(await wait('[data-testid=game-head]'), 'fcs game page opens'); await p.waitForTimeout(800)
  ok(await p.$('[data-testid=sim-link]') === null, 'fcs game has no sim link')
  await p.click('[data-testid=head-team]'); ok(await wait('[data-testid=sched-row]'), 'fcs team page schedule')
  await p.click('[role=tab]:has-text("Roster")'); ok(await wait('[data-testid=roster-row]'), 'fcs roster')
  await p.click('[data-testid=roster-row]'); ok(await wait('[data-testid=player-head]'), 'fcs player page')
  await p.goto(URL0 + '#/standings?sport=cfb'); await wait('[data-testid=rank-row]')
  const fp = await p.$('[data-testid=poll-fcs]'); ok(fp !== null, 'fcs coaches poll tab (ESPN lists it)')
  if (fp) { await fp.click(); await p.waitForTimeout(300); ok(await p.$$eval('[data-testid=rank-row]', e => e.length) === 25, 'fcs poll: 25 ranked teams'); await p.screenshot({ path: 'screenshots/otb-fcs-rank-390.png' }) }
  await p.goto(URL0 + '#/standings?sport=cfb&view=table'); await wait('[data-testid=stand-row]')
  const og = await p.$$eval('[data-testid=conf-select] optgroup', g => g.map(x => `${x.label}:${x.children.length}`)); ok(og.length === 2 && og.every(x => +x.split(':')[1] > 5), `cfb standings FBS and FCS conference groups (${og.join(' ')})`)
  await p.selectOption('[data-testid=conf-select]', { label: 'Big Sky Conference' }); await p.waitForTimeout(300); ok(await p.$$eval('[data-testid=stand-row]', e => e.length) > 8, 'fcs Big Sky standings rows')
  const tj = JSON.parse(readFileSync('src/hub/teams.json', 'utf8')); ok(tj.cfb.some(t => t.name === 'Montana Grizzlies') && tj.cfb.some(t => t.name === 'Alabama Crimson Tide'), `favorites list bakes FBS and FCS (${tj.cfb.length} teams)`) }
// No global sport switch: Sims and Props own their sport tabs (NBA, CBB, NFL only); Home still renders
{ await p.goto(URL0 + '#/'); await p.waitForTimeout(1500); ok(await p.$('[data-testid=sport-switch]') === null && (await p.$('header img, header svg')) !== null, 'home: logo, no header sport switch')
  ok((await p.$eval('main', e => e.innerText.length)) > 200, 'home still renders')
  await p.goto(URL0 + '#/nba'); ok(await wait('[data-testid=sim-sport-tabs]', 40000), 'sims: in-page sport tabs')
  ok((await p.$$eval('[data-testid=sim-sport-tabs] a', a => a.map(x => x.textContent).join(','))) === 'NBA,CBB,NFL', 'sims tabs: NBA, CBB, NFL only')
  await p.waitForTimeout(1200); await p.screenshot({ path: 'screenshots/otb-noswitch-sims-390.png' })
  await p.click('[data-testid=sim-sport-tabs] a[data-sport=nfl]'); await p.waitForTimeout(800); ok(/#\/nfl$/.test(p.url()) && (await p.$eval('[data-testid=sim-sport-tabs] a[aria-current=page]', e => e.textContent)) === 'NFL', 'sims tab NFL opens the NFL slate')
  await p.goto(URL0 + '#/nba/research?view=analyzer'); await wait('[data-testid=sim-sport-tabs]', 40000)
  await p.click('[data-testid=sim-sport-tabs] a[data-sport=cbb]'); await p.waitForTimeout(800); ok(/#\/cbb\/research\?view=analyzer$/.test(p.url()), `props tab CBB keeps Props (${p.url().split('#')[1]})`)
  ok(await p.$('[data-testid=sim-sport-tabs] a[data-sport=cfb]') === null, 'props tabs: no CFB') }
const c2 = await mk(360), r = await c2.newPage()
for (const u of ['#/standings?sport=cfb', '#/scores?sport=cfb', '#/standings?sport=cbb&view=table']) { await r.goto(URL0 + u); await r.waitForSelector('[data-testid=rank-row],[data-testid=game-tile],[data-testid=stand-row]', { timeout: 20000 }).catch(() => {}); await r.waitForTimeout(400); const o = await overflow(r); ok(o <= 0, `360 no sideways overflow ${u} (${o}px)`) }
await c2.close()
ok(!errs.length, `no page errors ${errs.slice(0, 2).join(' | ')}`)
await b.close(); srv.kill()
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed')
process.exit(fails.length ? 1 : 0)
