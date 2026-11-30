// Fills closing lines for cached games that have none, from ESPN's core odds endpoint (free). Usage: node scripts/backtest/fetchOdds.mjs
// College: BT_SPORT=cbb node scripts/backtest/fetchOdds.mjs [fromYmd]. Only D1 against D1 games on or after fromYmd.
import fs from 'node:fs'
const cbb = process.env.BT_SPORT === 'cbb'
const dir = cbb ? '.cache/backtest-cbb' : '.cache/backtest'
const leaguePath = cbb ? 'mens-college-basketball' : 'nba'
let index
if (cbb) {
  const from = process.argv[2] ?? '20251115'
  const t = await (await fetch('https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams?groups=50&limit=500')).json()
  const d1 = new Set(t.sports[0].leagues[0].teams.map(x => String(x.team.id)))
  index = []
  for (const f of fs.readdirSync(dir).filter(f => f.startsWith('game-'))) {
    const g = JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8'))
    if (g.date.slice(0, 10).replace(/-/g, '') >= from && d1.has(g.home.id) && d1.has(g.away.id)) index.push({ id: g.id })
  }
} else index = JSON.parse(fs.readFileSync(`${dir}/index.json`, 'utf8'))
const sleep = ms => new Promise(r => setTimeout(r, ms))
let todo = 0, got = 0, req = 0
for (const row of index) {
  const f = `${dir}/game-${row.id}.json`
  const g = JSON.parse(fs.readFileSync(f, 'utf8'))
  if (g.odds || g.oddsTried) continue
  todo++
  let j = null
  for (let a = 0; a < 3 && !j; a++) {
    try {
      const r = await fetch(`https://sports.core.api.espn.com/v2/sports/basketball/leagues/${leaguePath}/events/${row.id}/competitions/${row.id}/odds`)
      req++
      if (r.ok) j = await r.json(); else await sleep(1000)
    } catch { await sleep(1000) }
    await sleep(220)
  }
  const items = (j?.items ?? []).filter(it => typeof it.spread === 'number' && typeof it.overUnder === 'number' && !/live/i.test(it.provider?.name ?? ''))
  const it = items.sort((a, b) => (a.provider?.priority ?? 9) - (b.provider?.priority ?? 9))[0]
  if (it) {
    const homeFav = it.homeTeamOdds?.favorite
    const sp = Math.abs(it.spread)
    g.odds = { provider: it.provider?.name, spreadHome: homeFav === undefined ? it.spread : homeFav ? -sp : sp, total: it.overUnder, mlHome: it.homeTeamOdds?.moneyLine, mlAway: it.awayTeamOdds?.moneyLine }
    got++
  } else g.oddsTried = true
  fs.writeFileSync(f, JSON.stringify(g))
  if (req % 100 === 0) console.log('requests', req, 'todo', todo, 'got', got)
}
console.log('done. requests', req, 'todo', todo, 'got', got)
