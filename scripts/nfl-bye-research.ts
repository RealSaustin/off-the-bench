/**
 * Adds ESPN game logs for teams with no game on the baked NFL slate (bye weeks) to public/data/nfl/research.json without rebuilding the rest.
 * `npx tsx scripts/nfl-bye-research.ts`. ESPN only. The full bake (scripts/nfl-bake.ts) does the same thing on its own.
 */
import fs from 'node:fs'
import path from 'node:path'
import { buildByeResearch } from '../pipeline/nfl/research'
import type { NflSlateBundle } from '../src/nfl/bundle'

const OUT = path.resolve('public/data/nfl')
async function main() {
  const slate = JSON.parse(fs.readFileSync(path.join(OUT, 'slate.json'), 'utf8')) as NflSlateBundle
  const teams = (JSON.parse(fs.readFileSync(path.resolve('src/hub/teams.json'), 'utf8')) as { nfl: { id?: string; abbr: string }[] }).nfl
  const file = path.join(OUT, 'research.json')
  const res = JSON.parse(fs.readFileSync(file, 'utf8')) as { players: { id: string; team: string; gameId: string }[] }
  const playing = new Set(slate.games.flatMap(g => [g.home.abbr, g.away.abbr]))
  const kept = res.players.filter(p => playing.has(p.team) || p.gameId)
  const bye = await buildByeResearch(teams, playing, slate.season, new Set(kept.map(p => p.id)))
  res.players = [...kept, ...bye]
  fs.writeFileSync(file, JSON.stringify(res))
  console.log(`[nfl-bye-research] ${bye.length} players from ${new Set(bye.map(p => p.team)).size} teams off the slate: ${[...new Set(bye.map(p => p.team))].join(', ')}`)
}
main().catch(e => { console.error(e); process.exit(1) })
