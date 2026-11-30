import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { simulateGame, SACK_DEEP } from './engine'
import type { NflLeagueBundle, NflSlateBundle } from './bundle'

// Checks from the Oct 2026 accuracy audit against nflverse 2024-25 play by play.
const slate = JSON.parse(fs.readFileSync('public/data/nfl/slate.json', 'utf8')) as NflSlateBundle
const league = (JSON.parse(fs.readFileSync('public/data/nfl/league.json', 'utf8')) as NflLeagueBundle).league

function logs(games: number) {
  const out: any[][] = []
  for (const g of slate.games.slice(0, 6)) {
    const ctx = { id: g.id, home: g.homeSim, away: g.awaySim, league, roof: g.roof, wind: g.weather?.wind ?? 0, temp: g.weather?.temp ?? 60, neutral: g.neutral }
    for (let s = 0; s < games; s++) { const log: any[] = []; simulateGame(ctx, 1, 500 + s, undefined, log); out.push(log) }
  }
  return out
}
const L = logs(120)

describe('backed up offenses', () => {
  it('sack less deep in their own end, so sack safeties are near the real rate', () => {
    expect(SACK_DEEP[1]).toBeLessThan(SACK_DEEP[0])
    let saf = 0, sackSaf = 0
    for (const g of L) for (const p of g) if (p.saf) { saf++; if (p.k === 'sack') sackSaf++ }
    // Real 2024-25: 0.049 safeties per game, about 0.018 of them on sacks. Before the fix the sim had 0.107 and 0.079.
    expect(saf / L.length).toBeLessThan(0.09)
    expect(sackSaf / L.length).toBeLessThan(0.06)
  })
})

describe('field goal distance', () => {
  it('has no flat shelf from 53 to 62 and allows the rare 63+ try', () => {
    expect(league.fgYl?.length).toBeGreaterThan(50)
    const d: Record<number, number> = {}
    let n = 0
    for (const g of L) for (const p of g) if (p.k === 'fg') { const x = p.dist ?? 0; d[x] = (d[x] ?? 0) + 1; n++ }
    const band = (a: number, b: number) => { let s = 0; for (let x = a; x <= b; x++) s += d[x] ?? 0; return s / n }
    // Real: 45 to 49 yard tries are far more common than 58 to 62 yard tries (about 9 to 1)
    expect(band(45, 49)).toBeGreaterThan(4 * band(58, 62))
    expect(band(18, 70)).toBeCloseTo(1, 5)
  })
})

describe('defense tables', () => {
  it('leave kneels out, so nearly every run for a loss credits a tackle for loss', () => {
    expect(league.dcal!.tfl.run).toBeGreaterThan(0.9)
  })
})
