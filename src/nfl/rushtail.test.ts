import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { qSample, quantiles, QN } from './buckets'
import { simulateGame } from './engine'
import { applyStep, newBox, simulateLogged } from './replay'
import type { NflLeagueBundle, NflSlateBundle } from './bundle'
import { SI } from './types'

const slate = JSON.parse(fs.readFileSync('public/data/nfl/slate.json', 'utf8')) as NflSlateBundle
const league = (JSON.parse(fs.readFileSync('public/data/nfl/league.json', 'utf8')) as NflLeagueBundle).league

describe('quantile tables keep the bottom tail thin', () => {
  it('draws the worst plays only as often as they happened', () => {
    // 0.1% of the sample is a -30 yard loss, the rest is 0 to 9 yards
    const vals = Array.from({ length: 10000 }, (_, i) => (i < 10 ? -30 : i % 10))
    const q = quantiles(vals)
    expect(q.length).toBe(QN)
    let bad = 0, sum = 0
    const N = 200000
    for (let i = 0; i < N; i++) { const y = qSample(q, (i + 0.5) / N); if (y <= -5) bad++; sum += y }
    // The old grid drew 1% of all plays on a line from -30 to the 1st percentile, so about 0.8% landed at -5 or worse
    expect(bad / N).toBeLessThan(0.0015)
    expect(sum / N).toBeCloseTo(vals.reduce((a, b) => a + b, 0) / vals.length, 1)
  })
  it('the baked league run table puts long losses at about the real rate', () => {
    expect(league.q.rush.length).toBe(QN)
    const N = 100000
    let le10 = 0
    for (let i = 0; i < N; i++) if (qSample(league.q.rush, (i + 0.5) / N) <= -10) le10++
    // nflverse 2025, designed runs outside the 20: 0.07% go for -10 or worse
    expect(le10 / N).toBeLessThan(0.002)
  })
})

describe('live sim box score', () => {
  const g = slate.games.find(x => x.home.abbr === 'GB' || x.away.abbr === 'GB') ?? slate.games[0]
  const ctx = { id: g.id, home: g.homeSim, away: g.awaySim, league, roof: g.roof, wind: g.weather?.wind ?? 0, temp: g.weather?.temp ?? 60, neutral: g.neutral }
  it('credits the same carries, rushing and passing yards as the engine, and kneels to no one', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const rp = simulateLogged(ctx, seed)
      const r = simulateGame(ctx, 1, seed)
      const box = newBox()
      for (const s of rp.steps) applyStep(box, s)
      const sims = [ctx.home, ctx.away]
      for (const t of [0, 1] as const) {
        for (const p of [sims[t].qb, ...sims[t].rbs, ...sims[t].rec]) {
          const i = r.ids.indexOf(p.id)
          const att = r.stat[i][SI.ratt]?.[0] ?? 0, yds = r.stat[i][SI.ryds]?.[0] ?? 0
          const l = box.rush[t].get(p.name)
          expect([p.name, l?.att ?? 0, l?.yds ?? 0]).toEqual([p.name, att, yds])
        }
        const qi = r.ids.indexOf(sims[t].qb.id)
        expect(box.pass[t].get(sims[t].qb.name)?.yds ?? 0).toBe(r.stat[qi][SI.pyds]![0])
      }
      expect(rp.plays.filter(p => p.k === 'kneel').every(p => p.who === sims[p.o].qb.name)).toBe(true)
    }
  })
})

describe('field edges', () => {
  it('never snaps behind a goal line, scores no touchdown on a loss, and scores a safety in the end zone', () => {
    let saf = 0
    for (const g of slate.games.slice(0, 6)) {
      const ctx = { id: g.id, home: g.homeSim, away: g.awaySim, league, roof: g.roof, wind: g.weather?.wind ?? 0, temp: g.weather?.temp ?? 60, neutral: g.neutral }
      for (let seed = 1; seed <= 40; seed++) {
        const rp = simulateLogged(ctx, seed)
        for (const p of rp.plays) {
          if (p.k === 'start') continue
          expect(p.yl).toBeGreaterThanOrEqual(1); expect(p.yl).toBeLessThanOrEqual(99)
          if (p.td && !p.dtd) expect(p.yds).toBeGreaterThan(0)
          if (p.saf) { saf++; expect(p.yl - p.yds).toBeGreaterThanOrEqual(100) }
        }
        for (const s of rp.steps) { expect(s.x0).toBeGreaterThanOrEqual(0); expect(s.x0).toBeLessThanOrEqual(100) }
        const sf = rp.steps.find(s => s.play?.saf)
        if (sf) { expect(sf.text).toMatch(/SAFETY/); expect(sf.hs + sf.as - (rp.steps[sf.i - 1]?.hs ?? 0) - (rp.steps[sf.i - 1]?.as ?? 0)).toBe(2) }
      }
    }
    expect(saf).toBeGreaterThan(0)
  })
})
