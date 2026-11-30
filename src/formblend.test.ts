import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { SeasonState, formOf, type SlimGame } from '../scripts/backtest/lib'
import { TUNING } from './sim/engine'
import { NFL_FORM } from './nfl/engine'

const game = (i: number, hs: number, as: number): SlimGame => ({ id: 'g' + i, date: `2025-01-${String(i + 1).padStart(2, '0')}`, season: 2025, home: { id: '1', abbr: 'AAA', score: hs }, away: { id: '2', abbr: 'BBB', score: as }, players: { AAA: [], BBB: [] } } as unknown as SlimGame)

describe('recent form', () => {
  it('is zero until a team has more than ten games', () => {
    const s = new SeasonState(2025)
    for (let i = 0; i < 10; i++) s.add(game(i, 100, 90))
    expect(formOf(s, '1')).toBe(0)
  })
  it('is the last ten margin minus the season margin, and opposite for the other side', () => {
    const s = new SeasonState(2025)
    for (let i = 0; i < 10; i++) s.add(game(i, 100, 100)) // ten even games
    for (let i = 10; i < 20; i++) s.add(game(i, 110, 100)) // ten +10 games
    expect(formOf(s, '1')).toBeCloseTo(10 - 5, 9)
    expect(formOf(s, '2')).toBeCloseTo(-5, 9)
    expect(formOf(s, '1', 5)).toBeCloseTo(10 - 5, 9)
  })
})

describe('form and blend report', () => {
  for (const [sport, file] of [['nba', 'data/model-report.json'], ['nfl', 'public/data/nfl/model-report.json']] as const) {
    it.skipIf(!fs.existsSync(file))(`${sport} report carries held out form and blend results`, () => {
      const r = JSON.parse(fs.readFileSync(file, 'utf8'))
      const fb = r.formBlend
      expect(fb).toBeTruthy()
      expect(fb.sport).toBe(sport)
      expect(fb.grid[0].w).toBe(0)
      expect(fb.folds.length).toBe(fb.seasons.length)
      expect(fb.verdict.length).toBeGreaterThan(2)
      expect(fb.breakeven).toBeCloseTo(0.5238, 4)
      for (const k of ['m', 't', 'p']) { expect(fb.finalWeights[k]).toBeGreaterThanOrEqual(0); expect(fb.finalWeights[k]).toBeLessThanOrEqual(1) }
      // a feature that is reported as not shipped must not have a pooled range wholly below zero
      if (!fb.ships.margin) expect(fb.pooled.diffVsMarket.marginMae.hi).toBeGreaterThanOrEqual(0)
    })
  }
  it('has the form term on only if the held out test said so', () => {
    const nba = fs.existsSync('data/model-report.json') ? JSON.parse(fs.readFileSync('data/model-report.json', 'utf8')).formBlend : null
    const nfl = fs.existsSync('public/data/nfl/model-report.json') ? JSON.parse(fs.readFileSync('public/data/nfl/model-report.json', 'utf8')).formBlend : null
    if (nba) expect(TUNING.formW).toBe(nba.finalFormW)
    if (nfl) expect(NFL_FORM.w).toBe(nfl.finalFormW)
  })
})
