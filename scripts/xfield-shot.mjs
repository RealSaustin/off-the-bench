// Screenshots of the Gametime style stage: live NFL game page (mid drive, red zone, touchdown, pre kickoff), the NFL sim replay, the
// live NBA court and the NBA sim court, at 390, 360 and desktop. ESPN is mocked from scripts/fixtures/hub. Writes
// screenshots/otb-xmatch-*.png. node scripts/xfield-shot.mjs
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
const raw = f => JSON.parse(readFileSync(`scripts/fixtures/hub/${f}`, 'utf8'))
const NOW = Date.parse('2026-11-04T19:40:00-07:00')
const at = (h, m = 0) => new Date(Date.parse(`2026-11-04T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00-07:00`)).toISOString().replace(':00.000Z', 'Z')
const sec = c => { const m = /^(\d+):(\d+)/.exec(c ?? ''); return m ? +m[1] * 60 + +m[2] : parseFloat(c) || 0 }
const ord = n => ['', '1st', '2nd', '3rd', '4th'][n] ?? `${n}th`
const inStatus = (period, clock, sport) => {
  const lab = sport === 'cbb' ? `${ord(period)} Half` : `${ord(period)} Quarter`
  return { clock: sec(clock), displayClock: clock, period, type: { id: '2', name: 'STATUS_IN_PROGRESS', state: 'in', completed: false, description: 'In Progress', detail: `${clock} - ${lab}`, shortDetail: `${clock} - ${sport === 'cbb' ? ord(period) + ' Half' : ord(period)}` } }
}
const preStatus = () => ({ clock: 0, displayClock: '0:00', period: 0, type: { id: '1', name: 'STATUS_SCHEDULED', state: 'pre', completed: false, description: 'Scheduled', detail: 'Scheduled', shortDetail: 'Scheduled' } })
function setLive(e, period, clock, sport, scores) {
  const c = e.competitions[0]
  e.status = c.status = inStatus(period, clock, sport)
  for (const t of c.competitors) { t.score = String(scores ? scores[t.homeAway] : Math.round((+t.score || 0) * 0.62)); delete t.winner }
}
function setPre(e, h, m) { const c = e.competitions[0]; e.status = c.status = preStatus(); e.date = c.date = c.startDate = at(h, m); for (const t of c.competitors) { delete t.score; delete t.winner } }

// ---- NBA: OKC @ CLE live in the 3rd, rewound from the saved final ----
const nbaSum = raw('nba-sum.json')
let cutIdx = nbaSum.plays.findIndex(p => p.period.number === 3 && sec(p.clock.displayValue) < 312)
while (cutIdx > 0 && !(nbaSum.plays[cutIdx - 1].scoringPlay && nbaSum.plays[cutIdx - 1].shootingPlay && !/free throw/i.test(nbaSum.plays[cutIdx - 1].type.text))) cutIdx--
nbaSum.plays = nbaSum.plays.slice(0, cutIdx)
const NBA_CLOCK = nbaSum.plays.at(-1).clock.displayValue
const lastNba = nbaSum.plays.at(-1)
const keep = new Set(nbaSum.plays.map(p => String(p.id)))
nbaSum.winprobability = (nbaSum.winprobability ?? []).filter(w => keep.has(String(w.playId)))
const nbaHc = nbaSum.header.competitions[0]
nbaHc.status = inStatus(3, NBA_CLOCK, 'nba')
for (const t of nbaHc.competitors) { t.score = String(t.homeAway === 'home' ? lastNba.homeScore : lastNba.awayScore); delete t.winner }
const nbaWp = nbaSum.winprobability.at(-1)?.homeWinPercentage
nbaSum.situation = { lastPlay: { text: lastNba.text, probability: { homeWinPercentage: nbaWp } } }
const nbaSb = raw('nba-sb.json')
nbaSb.events.forEach((e, i) => {
  const c = e.competitions[0]
  if (e.id === nbaSum.header.id) { setLive(e, 3, NBA_CLOCK, 'nba', { home: lastNba.homeScore, away: lastNba.awayScore }); e.date = c.date = at(18, 30); c.situation = { lastPlay: { text: lastNba.text, scoreValue: lastNba.scoreValue, team: lastNba.team, probability: { homeWinPercentage: nbaWp } } } }
  else if (i === 1) { setLive(e, 2, '3:40', 'nba'); e.date = c.date = at(19); for (const t of c.competitors) t.score = String(t.homeAway === 'home' ? 51 : 49); c.situation = { lastPlay: { text: 'Jalen Johnson makes 26-foot three point jumper (Trae Young assists)', scoreValue: 3, team: { id: c.competitors.find(x => x.homeAway === 'away').team.id }, probability: { homeWinPercentage: 0.56 } } } }
  else if (i === 2) { setLive(e, 4, '1:58', 'nba'); e.date = c.date = at(17, 30); for (const t of c.competitors) t.score = String(t.homeAway === 'home' ? 104 : 106); c.situation = { lastPlay: { text: 'Pascal Siakam makes driving layup', scoreValue: 2, team: { id: c.competitors.find(x => x.homeAway === 'home').team.id }, probability: { homeWinPercentage: 0.41 } } } }
  else if (i < 7) { e.date = c.date = at(17) }
  else setPre(e, 20 + (i % 2), i % 3 ? 0 : 30)
})

// Mock DraftKings line text on the scheduled NBA games (ESPN's odds field, screenshots only)
nbaSb.events.forEach((e, i) => { const c = e.competitions[0]; if (e.status?.type?.state === 'pre') { const h = c.competitors.find(x => x.homeAway === 'home').team.abbreviation; c.odds = [{ details: `${h} -${(i % 9) + 1.5}`, overUnder: 221.5 + i }] } })

// ---- NFL: MIN @ DET, cut at a chosen play of the saved game ----
let nflSum, nflSb
const CUTS = { mid: [13, null], rz: [3, 8], td: [18, 6] }
function setNfl(mode) {
  nflSum = raw('nfl-sum.json'); nflSb = raw('nfl-sb.json')
  const hc = nflSum.header.competitions[0]
  const sbOthers = () => nflSb.events.forEach((e, i) => {
    const c = e.competitions[0]
    if (e.id === nflSum.header.id) return
    if (i === 0) { setLive(e, 2, '0:47', 'nfl'); e.date = c.date = at(18, 15); for (const t of c.competitors) t.score = String(t.homeAway === 'home' ? 14 : 10); c.situation = { downDistanceText: '1st & 10 at GB 22', shortDownDistanceText: '1st & 10', possession: c.competitors.find(x => x.homeAway === 'away').id, isRedZone: false, lastPlay: { probability: { homeWinPercentage: 0.63 } } } }
    else if (i > 10) setPre(e, 18, 15)
  })
  if (mode === 'pre') {
    hc.status = preStatus(); hc.date = at(18, 20); for (const t of hc.competitors) { delete t.score; delete t.winner }
    nflSum.drives = { previous: [] }; nflSum.winprobability = []; nflSum.scoringPlays = []; delete nflSum.situation
    for (const t of nflSum.boxscore?.players ?? []) t.statistics = []
    nflSb.events.forEach(e => { if (e.id === nflSum.header.id) setPre(e, 18, 20) })
    sbOthers(); return
  }
  const prev = nflSum.drives.previous
  const [dIdx, k] = CUTS[mode]
  const n = k === null ? Math.max(2, Math.ceil(prev[dIdx].plays.length / 2)) : k + 1
  const cur = { ...prev[dIdx], plays: prev[dIdx].plays.slice(0, n) }
  nflSum.drives = { previous: prev.slice(0, dIdx), current: cur }
  const lastNfl = cur.plays.at(-1)
  const nextNfl = prev[dIdx].plays[cur.plays.length] ?? prev[dIdx + 1]?.plays[0] ?? lastNfl
  const keepIds = new Set([...nflSum.drives.previous, cur].flatMap(d => d.plays.map(p => String(p.id))))
  nflSum.winprobability = (nflSum.winprobability ?? []).filter(w => keepIds.has(String(w.playId)))
  nflSum.scoringPlays = (nflSum.scoringPlays ?? []).filter(p => keepIds.has(String(p.id)))
  const period = lastNfl.period.number, clock = (nextNfl.clock ?? lastNfl.clock).displayValue
  hc.status = inStatus(period, clock, 'nfl')
  for (const t of hc.competitors) { t.score = String(t.homeAway === 'home' ? lastNfl.homeScore : lastNfl.awayScore); delete t.winner }
  const posId = String(nextNfl.start?.team?.id ?? cur.team?.id ?? '')
  const dd = mode === 'td' ? undefined : nextNfl.start?.downDistanceText ?? '2nd & 6 at MIN 38'
  const wp = nflSum.winprobability.at(-1)?.homeWinPercentage ?? 0.6
  const sit = { downDistanceText: dd, shortDownDistanceText: nextNfl.start?.shortDownDistanceText, possession: posId, isRedZone: (nextNfl.start?.yardsToEndzone ?? 50) <= 20, homeTimeouts: 3, awayTimeouts: 2, lastPlay: { text: lastNfl.text, probability: { homeWinPercentage: wp } } }
  nflSum.situation = sit
  nflSb.events.forEach(e => { if (e.id === nflSum.header.id) { const c = e.competitions[0]; setLive(e, period, clock, 'nfl', { home: lastNfl.homeScore, away: lastNfl.awayScore }); e.date = c.date = at(18, 15); c.situation = sit } })
  sbOthers()
}
setNfl('mid')

// ---- College hoops: a few live ----
const cbbSb = raw('cbb-sb.json')
cbbSb.events.forEach((e, i) => {
  const c = e.competitions[0]
  if (i < 3) { setLive(e, 2, ['11:24', '6:05', '15:50'][i], 'cbb', [{ home: 61, away: 38 }, { home: 49, away: 52 }, { home: 40, away: 27 }][i]); e.date = c.date = at(18, 30); const t = c.competitors[i % 2]; c.situation = { lastPlay: { text: `${t.team.shortDisplayName} ${i === 1 ? 'makes jumper' : 'misses three point jumper'}`, scoreValue: i === 1 ? 2 : 0, team: { id: t.team.id } } } }
  else if (i < 9) { e.date = c.date = at(17); for (const t of c.competitors) t.score = String(t.homeAway === 'home' ? 70 + i * 3 : 64 + i * 2); e.status = c.status = { clock: 0, displayClock: '0:00', period: 2, type: { id: '3', name: 'STATUS_FINAL', state: 'post', completed: true, description: 'Final', detail: 'Final', shortDetail: 'Final' } } }
  else setPre(e, 20 + (i % 2), i % 3 ? 0 : 30)
})

const news = s => { const j = raw(`news-${s}.json`); j.articles.forEach((a, i) => { a.published = new Date(NOW - (i * 47 + (s === 'nfl' ? 11 : s === 'nba' ? 3 : 29)) * 60_000).toISOString() }); return j }
const NEWS = { nba: news('nba'), nfl: news('nfl'), 'mens-college-basketball': news('mens-college-basketball') }

// ---- Past days: Mon Nov 2 is ESPN's saved slate of NBA finals; its OKC @ CLE summary is the saved final (under its own id here, since today's mock is live) ----
const PAST_ID = '401909900'
const pastNbaSb = raw('nba-sb.json')
pastNbaSb.events.forEach(e => { if (e.id === nbaSum.header.id) { e.id = PAST_ID; e.competitions[0].id = PAST_ID } })
const pastSum = raw('nba-sum.json'); pastSum.header.id = PAST_ID; pastSum.header.competitions[0].id = PAST_ID
const finalOf = (e, i, sport) => { const c = e.competitions[0]; e.status = c.status = { clock: 0, displayClock: '0:00', period: sport === 'cbb' ? 2 : 4, type: { id: '3', name: 'STATUS_FINAL', state: 'post', completed: true, description: 'Final', detail: 'Final', shortDetail: 'Final' } }; c.competitors.forEach((t, k) => { t.score = String(sport === 'cbb' ? 61 + ((i * 7 + k * 11) % 30) : 98 + ((i * 5 + k * 9) % 25)) }); const [x, y] = c.competitors; x.winner = +x.score > +y.score; y.winner = !x.winner }
const pastCbb = raw('cbb-sb.json'); pastCbb.events.forEach((e, i) => { finalOf(e, i, 'cbb'); e.date = e.competitions[0].date = new Date(Date.parse(e.date) - 864e5).toISOString() })
// NFL week 7: last week's slate rebuilt from the saved week 8 finals, a week earlier
const nflWeekSb = w => { const j = raw('nfl-sb.json'); const back = (8 - w) * 7 * 864e5; j.week = { number: w }; j.events.forEach(e => { e.week = { number: w }; e.date = e.competitions[0].date = new Date(Date.parse(e.date) - back).toISOString() }); return j }
const futureNba = ymd => { const j = raw('nba-sb.json'); j.events.forEach((e, i) => { const c = e.competitions[0]; e.status = c.status = preStatus(); e.date = c.date = new Date(Date.parse(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T${17 + (i % 4)}:00:00-07:00`)).toISOString(); for (const t of c.competitors) { delete t.score; delete t.winner } }); return j }
const hits = []
function api(u) {
  const url = new URL(u)
  const p = url.pathname
  const sport = p.includes('/nfl/') ? 'nfl' : p.includes('mens-college') ? 'cbb' : 'nba'
  if (p.endsWith('/scoreboard')) {
    const d = url.searchParams.get('dates'), wk = url.searchParams.get('week')
    hits.push(`${sport}:${d ?? ''}:${wk ?? ''}`)
    if (sport === 'nfl') return wk ? (+wk === 8 && d === '2026' ? nflSb : nflWeekSb(+wk)) : !d || d === '20261104' ? nflSb : nflWeekSb(7)
    if (!d || d === '20261104') return sport === 'cbb' ? cbbSb : nbaSb
    if (d < '20261104') return sport === 'cbb' ? pastCbb : pastNbaSb
    return sport === 'cbb' ? { events: [] } : futureNba(d)
  }
  if (p.endsWith('/news')) return NEWS[sport === 'cbb' ? 'mens-college-basketball' : sport]
  if (p.endsWith('/summary')) { const id = url.searchParams.get('event'); return id === PAST_ID ? pastSum : id === nbaSum.header.id ? nbaSum : id === nflSum.header.id ? nflSum : null }
  return null
}




const PORT = 4893
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '-d', process.env.DIST ?? 'dist-static'], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const base = `http://localhost:${PORT}/`
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const SIZES = [['390', 390, 844, true], ['360', 360, 780, true], ['desktop', 1440, 900, false]].filter(x => !process.env.ONLY || x[0] === process.env.ONLY)
const MODES = ['mid', 'rz', 'td', 'pre']
const log = []
let bad = 0
const check = (ok, msg) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`) }
for (const [size, w, h, mobile] of SIZES) {
  for (const reduced of [false, true]) {
    if (reduced && size === 'desktop') continue
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, timezoneId: 'America/Denver', reducedMotion: reduced ? 'reduce' : 'no-preference' })
    await ctx.route(u => new URL(u).hostname === 'site.api.espn.com', r => { const body = api(r.request().url()); return body ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) }) : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }) })
    await ctx.route(u => new URL(u).hostname === 'sports.core.api.espn.com', r => r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }))
    // headshots and logos load from ESPN's CDN when reachable; everything else off box is blocked
    await ctx.route(u => { const hn = new URL(u).hostname; return hn !== 'localhost' && !hn.endsWith('espn.com') && !hn.endsWith('espncdn.com') }, r => r.abort())
    const p = await ctx.newPage()
    p.on('pageerror', e => log.push(`pageerror ${size}: ${String(e).slice(0, 300)}`))
    await p.clock.setFixedTime(NOW)
    const sfx = reduced ? `${size}-flat` : size
    const modes = reduced ? ['mid'] : MODES
    for (const mode of modes) {
      setNfl(mode)
      await p.goto('about:blank'); await p.goto(base + `#/scores/nfl/${nflSum.header.id}`)
      await p.waitForSelector('[data-testid=game-head]', { timeout: 60000 })
      await p.waitForTimeout(1200)
      // The field now lives on the Feed tab (the default) since the merge redesign
      const sel = mode === 'pre' ? '[data-testid=pre-field]' : '[data-testid=live-field]'
      await p.waitForSelector(sel, { timeout: 30000 }).catch(() => log.push(`MISSING ${sel} ${mode} ${size}`))
      await p.waitForTimeout(2600)
      const info = await p.evaluate(s => {
        const f = document.querySelector(s)
        return {
          over: document.documentElement.scrollWidth - window.innerWidth,
          tilt: f?.querySelector('.fs')?.getAttribute('data-tilt'),
          pin: f?.querySelector('[data-testid=field-pin]')?.getAttribute('data-name') ?? null,
          label: f?.querySelector('[data-testid=last-play-label]')?.textContent ?? null,
          flash: f?.querySelector('[data-testid=last-play]')?.getAttribute('data-flash') ?? null,
          ez: f?.querySelector('[data-testid=td-flash]')?.getAttribute('data-ez') ?? f?.getAttribute('data-ez') ?? null,
          scored: f?.getAttribute('data-scored') ?? null,
          rz: f?.getAttribute('data-red-zone') === '1',
          los: !!f?.querySelector('[data-testid=los-line]'),
          posts: f?.querySelectorAll('.fs-post').length ?? 0,
          mark: !!f?.querySelector('[data-testid=field-mark]'),
          tos: document.querySelectorAll('[data-testid=game-head] [data-testid=timeouts]').length,
          xbrand: /\bX\b|Gametime/.test(f?.textContent ?? ''),
          ltg: !!f?.querySelector('[data-testid=first-down-line]'),
          head: document.querySelector('[data-testid=head-situation]')?.textContent ?? null,
          ball: !!document.querySelector('[data-testid=game-head] [data-testid=possession-ball]'),
          chips: document.querySelectorAll('[data-testid=switch-chip]').length,
          venue: document.querySelector('[data-testid=pre-venue]')?.textContent ?? null,
        }
      }, sel)
      if (process.env.DEBUG_PT) console.log(await p.evaluate(() => [[290, 300], [300, 200], [270, 400]].map(([x, y]) => { let e = document.elementFromPoint(x, y); const out = []; for (let k = 0; e && k < 4; k++, e = e.parentElement) out.push(`${e.tagName}.${String(e.className?.baseVal ?? e.className).slice(0, 60)}`); return out.join(' < ') })))
      const want = { mid: i => i.pin && i.label && i.ltg && i.los && i.head && i.ball && i.tos === 2, rz: i => i.pin && i.rz && i.head, td: i => i.flash === '1' && /TD/.test(i.label ?? '') && i.pin && i.ez === 'right' && i.scored === 'away', pre: i => /Ford Field/.test(i.venue ?? '') }[mode]
      check(info.over <= 0 && !!want(info) && info.tilt === (reduced ? '0' : '1') && info.posts === (reduced ? 0 : 2) && info.mark && !info.xbrand && info.chips > 1, `${sfx.padEnd(11)} ${mode.padEnd(4)} ${JSON.stringify(info)}`)
      await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important}' + (process.env.EXTRA_CSS ?? '') })
      await p.screenshot({ path: `screenshots/otb-xmatch-live-${mode}-${sfx}.png` })
      const f = p.locator(sel)
      if (await f.count()) await f.screenshot({ path: `screenshots/otb-xmatch-live-${mode}-${sfx}-field.png` })
    }
    // the sim replay field
    await p.goto('about:blank'); await p.goto(base + '#/nfl')
    await p.waitForSelector('[data-testid=game-card]', { timeout: 60000 })
    const gid = (await p.locator('a[href*="/nfl/game/"]').nth(Number(process.env.NTH ?? 3)).getAttribute('href')).split('/game/')[1]
    await p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 90000 }).catch(() => {})
    await p.goto(base + `#/nfl/game/${gid}/replay`)
    await p.waitForSelector('[data-testid=watch-start]', { timeout: 60000 })
    await p.waitForTimeout(800)
    if (!reduced) await p.screenshot({ path: `screenshots/otb-xmatch-sim-start-${sfx}.png` })
    await p.click('[data-testid=watch-btn]')
    await p.waitForSelector('[data-testid=field-stage]', { timeout: 60000 })
    await p.waitForFunction(() => { const e = document.querySelector('[data-testid=pin-anchor]'); return e && getComputedStyle(e).opacity === '1' && e.querySelector('[data-testid=field-pin]') }, null, { timeout: 30000, polling: 50 }).catch(() => log.push(`no sim pin ${sfx}`))
    await p.waitForTimeout(300)
    await p.getByRole('button', { name: 'Pause', exact: true }).click().catch(() => {})
    await p.waitForTimeout(200)
    const sim = await p.evaluate(() => ({
      over: document.documentElement.scrollWidth - window.innerWidth,
      tilt: document.querySelector('[data-testid=replay-tilt]')?.getAttribute('data-tilt'),
      pin: document.querySelector('[data-testid=field-pin]')?.getAttribute('data-name') ?? null,
      final: !!document.querySelector('[data-testid=final-overlay]'),
    }))
    check(sim.over <= 0 && !!sim.pin && !sim.final && sim.tilt === (reduced ? '0' : '1'), `${sfx.padEnd(11)} sim  ${JSON.stringify(sim)}`)
    await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header{position:static!important}' })
    await p.screenshot({ path: `screenshots/otb-xmatch-sim-${sfx}.png` })
    await p.locator('[data-testid=field-stage]').screenshot({ path: `screenshots/otb-xmatch-sim-${sfx}-field.png` })
    // zoom off on phones shows the whole tilted field with its goalposts
    if (mobile && !reduced) {
      await p.getByRole('button', { name: 'Show full field' }).click().catch(() => {})
      await p.getByRole('button', { name: 'Play', exact: true }).click().catch(() => {})
      await p.waitForTimeout(1500)
      await p.getByRole('button', { name: 'Pause', exact: true }).click().catch(() => {})
      await p.locator('[data-testid=field-stage]').screenshot({ path: `screenshots/otb-xmatch-sim-full-${sfx}-field.png` })
    }
    // the live NBA court
    await p.goto('about:blank'); await p.goto(base + `#/scores/nba/${nbaSum.header.id}`)
    await p.waitForSelector('[data-testid=game-head]', { timeout: 60000 })
    await p.waitForTimeout(1000)
    // the court is on the Feed tab (the default)
    await p.waitForSelector('[data-testid=live-court]', { timeout: 30000 }).catch(() => log.push(`MISSING live-court ${size}`))
    await p.waitForTimeout(2200)
    const ct = await p.evaluate(() => {
      const f = document.querySelector('[data-testid=live-court]')
      return {
        over: document.documentElement.scrollWidth - window.innerWidth,
        tilt: f?.querySelector('.fs')?.getAttribute('data-tilt'),
        wood: !!f?.querySelector('.fs-wood'),
        pin: f?.querySelector('[data-testid=field-pin]')?.getAttribute('data-name') ?? null,
        shot: f?.querySelector('[data-testid=last-shot] [data-mark]')?.getAttribute('data-mark') ?? null,
        label: f?.querySelector('[data-testid=last-play-label]')?.textContent ?? null,
        posts: f?.querySelectorAll('.fs-post').length ?? 0,
        mark: !!f?.querySelector('[data-testid=court-mark]'),
      }
    })
    check(ct.over <= 0 && ct.wood && !!ct.pin && !!ct.shot && !!ct.label && ct.mark && ct.tilt === (reduced ? '0' : '1') && ct.posts === (reduced ? 0 : 2), `${sfx.padEnd(11)} court ${JSON.stringify(ct)}`)
    await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important}' })
    await p.screenshot({ path: `screenshots/otb-xmatch-live-nba-${sfx}.png` })
    await p.locator('[data-testid=live-court]').screenshot({ path: `screenshots/otb-xmatch-live-nba-${sfx}-court.png` }).catch(() => {})
    if (!reduced) {
      await p.click('[data-testid=shot-chart-toggle]').catch(() => {}); await p.waitForTimeout(600)
      const marks = await p.locator('[data-testid=live-court] [data-mark]').count()
      check(marks > 10, `${sfx.padEnd(11)} chart ${marks} marks`)
      await p.locator('[data-testid=live-court]').screenshot({ path: `screenshots/otb-xmatch-live-nba-chart-${sfx}-court.png` }).catch(() => {})
    }
    // the NBA sim court
    await p.goto('about:blank'); await p.goto(base + '#/nba')
    await p.waitForSelector('[data-testid=game-card]', { timeout: 60000 })
    const ngid = (await p.locator('a[href*="/nba/game/"]').first().getAttribute('href')).split('/game/')[1].split('/')[0]
    await p.waitForFunction(() => !document.querySelector('[data-testid=sim-progress]'), null, { timeout: 120000 }).catch(() => {})
    await p.goto(base + `#/nba/game/${ngid}/replay`)
    await p.waitForSelector('[data-testid=watch-btn]', { timeout: 60000 })
    await p.click('[data-testid=watch-btn]')
    await p.waitForSelector('[data-testid=replay-stage]', { timeout: 60000 })
    await p.waitForFunction(() => { const e = document.querySelector('[data-testid=replay-stage] [data-testid=pin-anchor]'); return e && getComputedStyle(e).opacity === '1' && e.querySelector('[data-testid=field-pin]') }, null, { timeout: 30000, polling: 50 }).catch(() => log.push(`no court sim pin ${sfx}`))
    await p.waitForTimeout(1500)
    await p.getByRole('button', { name: 'Pause', exact: true }).click().catch(() => {})
    await p.waitForTimeout(200)
    const cs = await p.evaluate(() => ({
      over: document.documentElement.scrollWidth - window.innerWidth,
      tilt: document.querySelector('[data-testid=court-stage]')?.getAttribute('data-tilt'),
      pin: document.querySelector('[data-testid=replay-stage] [data-testid=field-pin]')?.getAttribute('data-name') ?? null,
      final: /Simulate another/.test(document.querySelector('[data-testid=replay-stage]')?.textContent ?? ''),
    }))
    check(cs.over <= 0 && !!cs.pin && !cs.final && cs.tilt === (reduced ? '0' : '1'), `${sfx.padEnd(11)} simcourt ${JSON.stringify(cs)}`)
    await p.addStyleTag({ content: '[data-testid=bottom-nav]{display:none!important} header{position:static!important}' })
    await p.screenshot({ path: `screenshots/otb-xmatch-sim-nba-${sfx}.png` })
    await p.locator('[data-testid=replay-stage]').screenshot({ path: `screenshots/otb-xmatch-sim-nba-${sfx}-court.png` })
    await ctx.close()
  }
}
if (log.length) console.log(log.join('\n'))
console.log(bad ? `${bad} FAILED` : 'all xfield checks passed')
await b.close(); srv.kill(); process.exit(bad ? 1 : 0)
