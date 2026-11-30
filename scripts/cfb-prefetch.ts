import { getFbsTeams } from '../pipeline/cfb/espn'
import { loadSeason } from '../pipeline/cfb/load'
async function main() {
  const teams = await getFbsTeams()
  const ids = new Set(teams.map(t => t.id))
  console.log(`[prefetch] ${teams.length} FBS teams`)
  const y25 = await loadSeason(2025, ids, { seasontypes: [2, 3], log: s => console.log('[prefetch]', s) })
  console.log(`[prefetch] 2025 boxes ${y25.length}`)
  const y26 = await loadSeason(2026, ids, { throughWeek: 11, seasontypes: [2], log: s => console.log('[prefetch]', s) })
  console.log(`[prefetch] 2026 boxes ${y26.length}`)
  console.log('[prefetch] done')
}
main().catch(e => { console.error(e); process.exit(1) })
