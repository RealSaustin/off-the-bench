// ESPN summary pickcenter lines for 2026 NFL regular season weeks 1-8 (cached). Output .cache/bt2/nfl-espn.json {gid: {spreadHome,total,mlHome,mlAway,provider}}
import fs from 'node:fs'
const rows = fs.readFileSync('data/nfl/raw/games.csv', 'utf8').trim().split('\n'); const H = rows[0].split(',')
const ix = k => H.indexOf(k)
const out = fs.existsSync('.cache/bt2/nfl-espn.json') ? JSON.parse(fs.readFileSync('.cache/bt2/nfl-espn.json', 'utf8')) : {}
for (const line of rows.slice(1)) {
  const c = line.split(','); if (c[ix('season')] !== '2026' || c[ix('game_type')] !== 'REG' || Number(c[ix('week')]) > 8) continue
  const gid = c[ix('game_id')], eid = c[ix('espn')]; if (out[gid] || !eid) continue
  await new Promise(r => setTimeout(r, 300))
  const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${eid}`, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; OffTheBench local research tool)' } })
  if (!r.ok) { console.log('fail', gid, r.status); continue }
  const d = await r.json(); const pc = (d.pickcenter ?? [])[0]
  const comp = d.header?.competitions?.[0]; const hm = comp?.competitors?.find(x => x.homeAway === 'home')
  let o = null
  if (pc && typeof pc.spread === 'number') { const hf = pc.homeTeamOdds?.favorite, sp = Math.abs(pc.spread); o = { provider: pc.provider?.name, spreadHome: hf === undefined ? pc.spread : hf ? -sp : sp, total: pc.overUnder, mlHome: pc.homeTeamOdds?.moneyLine ?? null, mlAway: pc.awayTeamOdds?.moneyLine ?? null } }
  out[gid] = { eid, homeAbbr: hm?.team?.abbreviation, odds: o, done: !!comp?.status?.type?.completed }
}
fs.writeFileSync('.cache/bt2/nfl-espn.json', JSON.stringify(out))
const v = Object.values(out); console.log('games', v.length, 'with odds', v.filter(x => x.odds).length, 'done', v.filter(x => x.done).length, 'providers', [...new Set(v.map(x => x.odds?.provider))].join('|'))
