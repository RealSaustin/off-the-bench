// Nav regression check: bottom tabs and sidebar between Sims, Props and Scores must swap the page and keep logos on the right sport.
// ESPN mocked as in scores-shot.mjs. Usage: node scripts/nav-shot.mjs  (serves dist-static on :4887). SHOTS=before|after saves phone screenshots.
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

// ---- NFL: MIN @ DET live in the 3rd, rewound by drives ----
const nflSum = raw('nfl-sum.json')
const prev = nflSum.drives.previous
const dIdx = Math.min(13, prev.length - 2)
const cur = { ...prev[dIdx], plays: prev[dIdx].plays.slice(0, Math.max(2, Math.ceil(prev[dIdx].plays.length / 2))) }
nflSum.drives = { previous: prev.slice(0, dIdx), current: cur }
const lastNfl = cur.plays.at(-1)
const nextNfl = prev[dIdx].plays[cur.plays.length] ?? lastNfl
const nflKeep = new Set([...nflSum.drives.previous, cur].flatMap(d => d.plays.map(p => String(p.id))))
nflSum.winprobability = (nflSum.winprobability ?? []).filter(w => nflKeep.has(String(w.playId)))
const nflHc = nflSum.header.competitions[0]
const nflPeriod = lastNfl.period.number, nflClock = (nextNfl.clock ?? lastNfl.clock).displayValue
nflHc.status = inStatus(nflPeriod, nflClock, 'nfl')
for (const t of nflHc.competitors) { t.score = String(t.homeAway === 'home' ? lastNfl.homeScore : lastNfl.awayScore); delete t.winner }
const posId = String(cur.team?.id ?? nextNfl.start?.team?.id ?? '')
const dd = nextNfl.start?.downDistanceText ?? '2nd & 6 at MIN 38'
const nflWp = nflSum.winprobability.at(-1)?.homeWinPercentage ?? 0.6
const nflSit = { downDistanceText: dd, shortDownDistanceText: nextNfl.start?.shortDownDistanceText, possession: posId, isRedZone: (nextNfl.start?.yardsToEndzone ?? 50) <= 20, lastPlay: { text: lastNfl.text, probability: { homeWinPercentage: nflWp } } }
nflSum.situation = nflSit
const nflSb = raw('nfl-sb.json')
nflSb.events.forEach((e, i) => {
  const c = e.competitions[0]
  if (e.id === nflSum.header.id) { setLive(e, nflPeriod, nflClock, 'nfl', { home: lastNfl.homeScore, away: lastNfl.awayScore }); e.date = c.date = at(18, 15); c.situation = nflSit }
  else if (i === 0) { setLive(e, 2, '0:47', 'nfl'); e.date = c.date = at(18, 15); for (const t of c.competitors) t.score = String(t.homeAway === 'home' ? 14 : 10); c.situation = { downDistanceText: '1st & 10 at GB 22', shortDownDistanceText: '1st & 10', possession: c.competitors.find(x => x.homeAway === 'away').id, isRedZone: false, lastPlay: { probability: { homeWinPercentage: 0.63 } } } }
  else if (i > 10) setPre(e, 18, 15)
})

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



const DIST = process.env.DIST ?? 'dist-static', SHOTS = process.env.SHOTS
const srv = spawn('python3', ['-m', 'http.server', '4887', '-d', DIST], { stdio: 'ignore' })
await new Promise(r => setTimeout(r, 800))
const base = 'http://localhost:4887/'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const log = []
// What is on screen: the route, which page rendered, and which league each ESPN team logo comes from
const look = p => p.evaluate(() => {
  const main = document.querySelector('main')
  const lg = [...(main?.querySelectorAll('img') ?? [])].map(i => /teamlogos\/(nba|nfl|ncaa)\//.exec(decodeURIComponent(i.src))?.[1]).filter(Boolean)
  const count = lg.reduce((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {})
  const page = document.querySelector('[data-testid=scores-when], [data-testid=game-tile]') ? 'scores' : document.querySelector('[data-testid=game-card]') ? 'sims' : /research/.test(location.hash) ? 'props?' : 'other'
  return { hash: location.hash, page, logos: count }
})
const tap = async (p, label, desk) => {
  const sel = desk ? `aside nav a:has-text("${label}")` : `[data-testid=bottom-nav] a:has-text("${label}")`
  await p.locator(sel).first().click()
}
// Each flow: start route, then taps, with what must be on screen after each tap
const FLOWS = [
  ['nfl', '#/nfl', ['Scores']],
  ['nba', '#/nba', ['Scores']],
  ['cbb', '#/cbb', ['Scores']],
  ['nfl-props', '#/nfl/research?view=analyzer', ['Scores']],
  ['nba-props', '#/nba/research?view=analyzer', ['Scores']],
  ['nfl-roundtrip', '#/scores?sport=nfl', ['Sims', 'Scores', 'Sims', 'Scores']],
  ['cbb-roundtrip', '#/scores?sport=cbb', ['Sims', 'Scores']],
]
const want = (label, sport) => label === 'Scores' ? 'scores' : label === 'Sims' ? 'sims' : 'props?'
const lgOf = s => s === 'cbb' ? 'ncaa' : s
const SIZES = [['390', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }], ['360', { viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }], ['desktop', { viewport: { width: 1440, height: 1000 } }]]
let fails = 0
for (const [size, opts] of SIZES) {
  const ctx = await b.newContext({ userAgent: UA, timezoneId: 'America/Denver', ...opts })
  await ctx.route(u => new URL(u).hostname === 'site.api.espn.com', r => { const j = api(r.request().url()); j ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(j) }) : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }) })
  await ctx.route(u => new URL(u).hostname === 'sports.core.api.espn.com', r => r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }))
  await ctx.route(u => { const h = new URL(u).hostname; return h !== 'localhost' && !h.endsWith('espn.com') && !h.endsWith('espncdn.com') && !h.endsWith('akamaized.net') }, r => r.abort())
  const p = await ctx.newPage()
  await p.clock.setFixedTime(NOW)
  p.on('pageerror', e => log.push(`pageerror: ${String(e).slice(0, 200)}`))
  for (const [name, start, taps] of FLOWS) {
    if (size === '360' && !['nfl', 'nfl-roundtrip'].includes(name)) continue
    await p.goto('about:blank'); await p.goto(base + start)
    await p.waitForSelector('[data-testid=game-card], [data-testid=game-tile], [data-testid=az-pick], main h1', { timeout: 60000 }).catch(() => {})
    await p.waitForTimeout(Number(process.env.WAIT ?? 300))
    for (const [i, label] of taps.entries()) {
      await tap(p, label, size === 'desktop')
      await p.waitForTimeout(2500)
      const st = await look(p)
      // The all sports Scores board shows every league; a sport page or a sport filtered board shows only its own
      const sport = /[?&]sport=(nba|nfl|cbb)|^#\/(nba|nfl|cbb)(\/|$)/.exec(st.hash)?.slice(1).find(Boolean) ?? (st.hash.startsWith('#/scores') ? 'all' : name.split('-')[0])
      const wrongLogos = sport === 'all' ? [] : Object.keys(st.logos).filter(k => k !== lgOf(sport))
      const ok = st.page === want(label) && !wrongLogos.length && Object.keys(st.logos).length > 0
      if (!ok) fails++
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${size.padEnd(7)} ${name.padEnd(14)} tap ${label.padEnd(6)} -> ${JSON.stringify(st)}`)
      if (SHOTS && size !== 'desktop' && size === '390' && i === 0 && ['nfl', 'nba', 'nfl-roundtrip'].includes(name)) await p.screenshot({ path: `screenshots/otb-navfix-${SHOTS}-${name}-phone.png` })
      if (SHOTS && size === '360' && name === 'nfl' && i === 0) await p.screenshot({ path: `screenshots/otb-navfix-${SHOTS}-${name}-360.png` })
    }
  }
  await ctx.close()
}
console.log(fails ? `${fails} FAILED` : 'all nav checks passed')
console.log([...new Set(log)].slice(0, 20).join('\n'))
await b.close(); srv.kill()
process.exit(fails ? 1 : 0)
