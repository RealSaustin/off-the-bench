/**
 * Adds the defenders to the NFL slate. Run `npx tsx scripts/nfl-defense.ts`.
 * Reads public/data/nfl/slate.json and league.json, builds each team's healthy defenders from ESPN's roster and depth chart endpoints plus nflverse
 * play by play (data/nfl/raw), and writes `dp` on each team's sim and `dcal` on the league. Build time only: the site makes no new requests.
 * The full NFL build (scripts/nfl-bake.ts) calls the same function.
 */
import fs from 'node:fs'
import path from 'node:path'
import { loadPlayers } from '../pipeline/nfl/players'
import { loadDefTable, priors } from '../pipeline/nfl/defense'
import { buildTeamDefense } from '../pipeline/nfl/defenseBuild'
import type { NflLeagueBundle, NflSlateBundle, NflSlateGame } from '../src/nfl/bundle'

const OUT = path.resolve('public/data/nfl')
const log = (s: string) => console.log(`[nfl-defense] ${s}`)

export async function attachDefense(games: NflSlateGame[]): Promise<{ cal: Awaited<ReturnType<typeof loadDefTable>>['cal']; warnings: string[]; covered: number; total: number; generic: number; players: number }> {
  const players = await loadPlayers()
  const espnToGsis = new Map<string, string>()
  for (const p of players.values()) if (p.espn) espnToGsis.set(p.espn, p.gsis)
  const T = await loadDefTable()
  const pri = priors(T, players)
  const warnings: string[] = []
  let covered = 0, total = 0, generic = 0, count = 0
  for (const g of games) {
    for (const side of ['home', 'away'] as const) {
      const team = g[side]
      const inj = g.injuries.filter(i => i.team === side)
      const res = await buildTeamDefense(team.id, team.abbr, inj, T, players, pri, espnToGsis)
      const sim = side === 'home' ? g.homeSim : g.awaySim
      total++
      if (g.bench) g.bench[side].def = res.dp.length ? res.outDp : []
      if (res.dp.length) { sim.dp = res.dp; covered++; count += res.dp.length; generic += res.dp.filter(p => p.generic).length } else delete sim.dp
      if (res.note) warnings.push(res.note)
      if (res.out.length) log(`${team.abbr} out: ${res.out.join(', ')}`)
    }
  }
  return { cal: T.cal, warnings, covered, total, generic, players: count }
}

async function main() {
  const slate = JSON.parse(fs.readFileSync(path.join(OUT, 'slate.json'), 'utf8')) as NflSlateBundle
  const league = JSON.parse(fs.readFileSync(path.join(OUT, 'league.json'), 'utf8')) as NflLeagueBundle
  const r = await attachDefense(slate.games)
  league.league.dcal = r.cal
  slate.warnings = [...slate.warnings.filter(w => !/defenders are not credited/.test(w)), ...r.warnings]
  fs.writeFileSync(path.join(OUT, 'slate.json'), JSON.stringify(slate))
  fs.writeFileSync(path.join(OUT, 'league.json'), JSON.stringify(league))
  log(`teams with defenders ${r.covered}/${r.total}, ${r.players} defenders, ${r.generic} without history`)
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e); process.exit(1) })
