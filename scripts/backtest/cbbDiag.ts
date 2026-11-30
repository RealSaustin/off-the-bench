/* College diagnostic: simulated against real team box totals per game (shots, threes, free throws, turnovers, fouls). BT_SPORT=cbb tsx scripts/backtest/cbbDiag.ts */
import { setHoops } from '../../src/league'
setHoops('CBB')
import { loadIndex, readGame, loadPrior, SeasonState, buildGameProfiles } from './lib'
import { simulateLogged } from '../../src/sim/engine'
import { registerCbbTeams, type NbaTeamInfo } from '../../src/data/nbaTeams'
import { d1Teams } from '../../pipeline/cbbService'
const d1 = await d1Teams(); const ids = new Set(d1.map(t => t.espnId))
const games = loadIndex().map(r => readGame(r.id))
const extra = new Map<string, NbaTeamInfo>()
for (const g of games) for (const s of [g.home, g.away]) if (!ids.has(s.id)) extra.set(s.id, { espnId: s.id, abbr: s.abbr, city: s.abbr, nick: '', color: '#555', name: s.abbr })
registerCbbTeams([...d1, ...extra.values()])
const pr = await loadPrior(2026)
const st = new SeasonState(2026)
const S = { fga: 0, tpa: 0, fta: 0, tov: 0, pf: 0, pts: 0, poss: 0, n: 0 }, R = { fga: 0, tpa: 0, fta: 0, tov: 0, pf: 0, pts: 0, poss: 0, n: 0 }
let k = 0
for (const g of games) {
  const ymd = g.date.slice(0, 10).replace(/-/g, '')
  if (ymd >= '20251117' && ids.has(g.home.id) && ids.has(g.away.id) && g.odds && k++ % 8 === 0) {
    const b = buildGameProfiles(st, pr, g, { injuries: 'inferred' })
    const h = b.teams.find(t => t.abbr === g.home.abbr), a = b.teams.find(t => t.abbr === g.away.abbr)
    if (h && a) {
      for (let s = 0; s < 10; s++) {
        const lg = simulateLogged(h, a, s + 1, { neutral: g.neutral } as never)
        for (const e of lg.events) {
          if (e.k === 'shot') { S.fga++; if (e.three) S.tpa++; S.pts += e.pts }
          else if (e.k === 'ft') { S.fta++; if (e.made) S.pts++ }
          else if (e.k === 'tov') S.tov++
          else if (e.k === 'foul') S.pf++
          else if (e.k === 'poss') S.poss++
        }
        S.n += 2
      }
      for (const ab of [g.home.abbr, g.away.abbr]) for (const p of g.players[ab]) { R.fga += p.fga; R.tpa += p.tpa; R.fta += p.fta; R.tov += p.tov; R.pf += p.pf; R.pts += p.pts }
      R.n += 2
    }
  }
  st.add(g)
}
const per = (o: typeof S) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'n').map(([k, v]) => [k, +(v / o.n).toFixed(1)]))
console.log('sim  ' + JSON.stringify(per(S))); console.log('real ' + JSON.stringify(per(R)) + ' games ' + R.n / 2)
