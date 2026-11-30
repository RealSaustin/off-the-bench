import { loadDataset, loadGames } from '../../pipeline/nfl/load'
import { loadPlayers } from '../../pipeline/nfl/players'
const ds = await loadDataset([2023, 2024, 2025, 2026])
const pl = await loadPlayers()
const max = ds.plays.reduce((m, p) => Math.max(m, p.season * 100 + p.week), 0)
console.log('plays through', max)
const games = (await loadGames()).filter(g => g.season === 2026 && g.type === 'REG' && Number.isFinite(g.homeScore))
for (const t of ['BAL', 'IND', 'ATL', 'JAX', 'DAL', 'CIN']) {
  const gs = games.filter(g => g.home === t || g.away === t)
  console.log(t, gs.map(g => { const h = g.home === t; const m = h ? g.homeScore - g.awayScore : g.awayScore - g.homeScore; return `w${g.week}${h ? 'v' : '@'}${h ? g.away : g.home} ${m > 0 ? '+' : ''}${m} ${pl.get(h ? g.homeQb : g.awayQb)?.name ?? (h ? g.homeQb : g.awayQb)}` }).join(', '))
}
// QBs by name
for (const nm of ['Joe Fagnano', 'Tyler Huntley', 'Kedon Slovis', 'Lamar Jackson', 'Daniel Jones', 'Malik Willis', 'Tanner McKee']) {
  const ids = [...pl.entries()].filter(([, v]) => v.name === nm).map(([k]) => k)
  for (const id of ids) {
    const by: Record<number, { db: number; epa: number; y: number }> = {}
    for (const p of ds.plays) if (p.kind === 2 && p.passer === id) { const b = (by[p.season] ??= { db: 0, epa: 0, y: 0 }); b.db++; b.epa += p.epa || 0; b.y += p.sack ? p.yds : p.comp ? p.yds : 0 }
    console.log(nm, id, pl.get(id)?.espn, Object.entries(by).map(([s, b]) => `${s}: db${b.db} epa/db ${(b.epa / b.db).toFixed(3)} ny/a ${(b.y / b.db).toFixed(2)}`).join(' | '))
  }
}
