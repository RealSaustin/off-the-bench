// Polite ESPN fetcher for the backtest. One request at a time, 250 ms apart, everything cached on disk and resumable.
// Usage: node scripts/backtest/fetch.mjs [startYmd endYmd]...   (defaults cover 2025-26 and the start of 2026-27)
// Output: .cache/backtest/sb-YYYYMMDD.json (completed game ids per date) and .cache/backtest/game-<id>.json (slim box score, odds, first plays)
import fs from 'node:fs'
import path from 'node:path'

// BT_SPORT=cbb reads men's college basketball (Division I only) into .cache/backtest-cbb instead
const CBB = process.env.BT_SPORT === 'cbb'
const DIR = path.resolve(CBB ? '.cache/backtest-cbb' : '.cache/backtest')
fs.mkdirSync(DIR, { recursive: true })
const SITE = `https://site.api.espn.com/apis/site/v2/sports/basketball/${CBB ? 'mens-college-basketball' : 'nba'}`
const GAP = 250
let last = 0
async function get(url) {
  for (let a = 0; a < 4; a++) {
    const wait = Math.max(0, last + GAP - Date.now())
    if (wait) await new Promise(r => setTimeout(r, wait))
    last = Date.now()
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; OffTheBench local research tool)', accept: 'application/json' }, signal: AbortSignal.timeout(20000) })
      if (r.status === 404) return null
      if (!r.ok) throw new Error('HTTP ' + r.status)
      return await r.json()
    } catch (e) { await new Promise(r => setTimeout(r, 800 * (a + 1) ** 2)) }
  }
  return undefined
}
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, '')
function* days(a, b) {
  const s = new Date(a.slice(0, 4) + '-' + a.slice(4, 6) + '-' + a.slice(6) + 'T12:00:00Z'), e = new Date(b.slice(0, 4) + '-' + b.slice(4, 6) + '-' + b.slice(6) + 'T12:00:00Z')
  for (let d = s; d <= e; d = new Date(d.getTime() + 864e5)) yield ymd(d)
}
const n = v => { const x = Number(v); return Number.isFinite(x) ? x : 0 }
const split = s => { const [m, a] = String(s ?? '0-0').split('-'); return [n(m), n(a)] }

function slim(d, eventId) {
  const comp = d.header?.competitions?.[0]
  if (!comp || !comp.status?.type?.completed) return null
  const cs = comp.competitors
  const side = ha => cs.find(c => c.homeAway === ha)
  const box = d.boxscore?.players ?? []
  const players = {}
  for (const t of box) {
    const ab = t.team.abbreviation
    const st = t.statistics?.[0]
    if (!st) continue
    const keys = st.keys ?? st.names
    players[ab] = (st.athletes ?? []).map(a => {
      const o = {}; (a.stats ?? []).forEach((v, i) => { o[keys[i]] = v })
      const [fgm, fga] = split(o['fieldGoalsMade-fieldGoalsAttempted']), [tpm, tpa] = split(o['threePointFieldGoalsMade-threePointFieldGoalsAttempted']), [ftm, fta] = split(o['freeThrowsMade-freeThrowsAttempted'])
      return { id: String(a.athlete.id), name: a.athlete.displayName, pos: a.athlete.position?.abbreviation ?? '', starter: !!a.starter, dnp: !!a.didNotPlay || !(a.stats?.length), min: n(o.minutes), pts: n(o.points), fgm, fga, tpm, tpa, ftm, fta, reb: n(o.rebounds), ast: n(o.assists), tov: n(o.turnovers), stl: n(o.steals), blk: n(o.blocks), oreb: n(o.offensiveRebounds), dreb: n(o.defensiveRebounds), pf: n(o.fouls) }
    })
  }
  const pc = (d.pickcenter ?? [])[0]
  let odds = null
  if (pc && typeof pc.spread === 'number') {
    const homeFav = pc.homeTeamOdds?.favorite
    const sp = Math.abs(pc.spread)
    odds = { provider: pc.provider?.name, spreadHome: homeFav === undefined ? pc.spread : homeFav ? -sp : sp, total: pc.overUnder, mlHome: pc.homeTeamOdds?.moneyLine, mlAway: pc.awayTeamOdds?.moneyLine }
  }
  const plays = (d.plays ?? []).slice(0, 90).map(p => ({ t: p.type?.text, tm: p.team?.id, ids: (p.participants ?? []).map(x => x.athlete?.id), sc: p.scoringPlay, v: p.scoreValue, per: p.period?.number, s: p.shortDescription, tx: p.text }))
  const ls = c => (c.linescores ?? []).map(x => n(x.displayValue ?? x.value))
  return {
    id: eventId, date: comp.date, season: d.header?.season?.year, seasonType: d.header?.season?.type,
    neutral: !!comp.neutralSite,
    home: { abbr: side('home').team.abbreviation, id: String(side('home').team.id), score: n(side('home').score), q: ls(side('home')) },
    away: { abbr: side('away').team.abbreviation, id: String(side('away').team.id), score: n(side('away').score), q: ls(side('away')) },
    odds, players, plays,
  }
}

const args = process.argv.slice(2)
const ranges = args.length ? [] : [['20251021', '20260413'], ['20261021', '20261027']]
for (let i = 0; i + 1 < args.length; i += 2) ranges.push([args[i], args[i + 1]])
let fetched = 0, skipped = 0, games = 0
for (const [a, b] of ranges) for (const day of days(a, b)) {
  const sbFile = path.join(DIR, `sb-${day}.json`)
  let ids
  if (fs.existsSync(sbFile)) ids = JSON.parse(fs.readFileSync(sbFile, 'utf8'))
  else {
    const j = await get(`${SITE}/scoreboard?dates=${day}${CBB ? '&groups=50&limit=400' : ''}`)
    if (j === undefined) { console.log('scoreboard failed', day); continue }
    ids = (j?.events ?? []).filter(e => e.status?.type?.completed && [2, 3].includes(e.season?.type ?? 2)).map(e => e.id)
    fs.writeFileSync(sbFile, JSON.stringify(ids)); fetched++
  }
  for (const id of ids) {
    const f = path.join(DIR, `game-${id}.json`)
    if (fs.existsSync(f)) { skipped++; games++; continue }
    const j = await get(`${SITE}/summary?event=${id}`)
    if (!j) { console.log('summary failed', id); continue }
    const s = slim(j, id)
    if (s) { fs.writeFileSync(f, JSON.stringify(s)); games++ }
    fetched++
    if (fetched % 50 === 0) console.log(day, 'requests', fetched, 'games', games)
  }
}
console.log('done. requests', fetched, 'cached', skipped, 'games', games)
