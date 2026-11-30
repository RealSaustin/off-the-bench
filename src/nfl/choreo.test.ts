import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { choreo, newFrame, rosterOf, slotOf } from './choreo'
import { simulateLogged } from './replay'
import type { NflSlateBundle, NflLeagueBundle } from './bundle'

const slate = JSON.parse(fs.readFileSync('public/data/nfl/slate.json', 'utf8')) as NflSlateBundle
const league = (JSON.parse(fs.readFileSync('public/data/nfl/league.json', 'utf8')) as NflLeagueBundle).league
const g = slate.games[2]
const ctx = { id: g.id, home: g.homeSim, away: g.awaySim, league, roof: g.roof, wind: 0, temp: 60, neutral: g.neutral }
const ros = [rosterOf(ctx.home), rosterOf(ctx.away)]

describe('field choreography', () => {
  it('keeps every marker and the ball on the field and ends carried plays at the logged spot', () => {
    const F = newFrame()
    for (const seed of [31, 32, 33]) {
      const rp = simulateLogged(ctx, seed)
      for (const s of rp.steps) {
        for (const p of [0, 0.2, 0.5, 0.8, 1]) {
          choreo(s, p, ros[s.o], F)
          for (let i = 0; i < 22; i++) {
            expect(Number.isFinite(F.x[i]) && Number.isFinite(F.y[i])).toBe(true)
            expect(F.x[i]).toBeGreaterThan(-13); expect(F.x[i]).toBeLessThan(113)
            expect(F.y[i]).toBeGreaterThan(-1); expect(F.y[i]).toBeLessThan(54.5)
          }
          expect(Number.isFinite(F.bx) && Number.isFinite(F.by)).toBe(true)
          expect(F.bz).toBeGreaterThanOrEqual(0)
        }
        choreo(s, 1, ros[s.o], F)
        if ((s.kind === 'run' || s.kind === 'scram') && !s.play?.dtd && !s.play?.fum) expect(Math.abs(F.bx - s.x1)).toBeLessThan(1.0)
        if (s.kind === 'pass' && s.play?.cmp && !s.play.dtd && !s.play.fum) expect(Math.abs(F.bx - s.x1)).toBeLessThan(1.0)
        if (s.kind === 'punt' && !s.play?.dtd) expect(F.bz).toBe(0)
      }
    }
  })
  it('puts the named players in a slot', () => {
    const r = ros[0]
    expect(slotOf(r, ctx.home.qb.name, 5)).toBe(0)
    expect(slotOf(r, ctx.home.rbs[0].name, 5)).toBe(1)
    expect(slotOf(r, 'Nobody Known', 5)).toBe(5)
  })
})
