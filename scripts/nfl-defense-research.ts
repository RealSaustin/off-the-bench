/**
 * Adds ESPN game logs for the top defenders of each team to public/data/nfl/research.json without rebuilding the rest of it.
 * Run `npx tsx scripts/nfl-defense-research.ts` after scripts/nfl-defense.ts. ESPN only.
 */
import fs from 'node:fs'
import path from 'node:path'
import { buildDefenseResearch } from '../pipeline/nfl/research'
import type { NflSlateBundle } from '../src/nfl/bundle'

const OUT = path.resolve('public/data/nfl')
async function main() {
  const slate = JSON.parse(fs.readFileSync(path.join(OUT, 'slate.json'), 'utf8')) as NflSlateBundle
  const file = path.join(OUT, 'research.json')
  const res = JSON.parse(fs.readFileSync(file, 'utf8'))
  const defs = await buildDefenseResearch(slate.games, slate.season)
  const isDef = (p: { pos: string }) => ['DL', 'LB', 'CB', 'S'].includes(p.pos)
  res.players = [...res.players.filter((p: { pos: string }) => !isDef(p)), ...defs]
  fs.writeFileSync(file, JSON.stringify(res))
  console.log(`[nfl-defense-research] ${defs.length} defenders, ${defs.filter(d => d.rows.length).length} with logs`)
}
main().catch(e => { console.error(e); process.exit(1) })
