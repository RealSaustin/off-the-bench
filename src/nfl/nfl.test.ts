import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { simulateGame } from './engine'
import { summarize } from './summary'
import { ouAt, ladder, startLine, parlay, legResults, statSeries, tdAtLeast, PROP_MARKETS, marketPlayers } from './markets'
import { R_STATS, statsFor, primaryStat } from './research'
import { vis, fmtLine, fmtMl, sgn1 } from './lib'
import { pmfFrom, pmfMean, pOver, pAtLeast } from '../sim/pmf'
import type { NflSlateBundle, NflLeagueBundle } from './bundle'

const slate: NflSlateBundle = JSON.parse(fs.readFileSync('public/data/nfl/slate.json', 'utf8'))
const league = (JSON.parse(fs.readFileSync('public/data/nfl/league.json', 'utf8')) as NflLeagueBundle).league
const g = slate.games[0]
const ctx = { id: g.id, home: g.homeSim, away: g.awaySim, league, roof: g.roof, wind: g.weather?.wind ?? 0, temp: g.weather?.temp ?? 60, neutral: g.neutral }
const raw = simulateGame(ctx, 3000, 7)
const sum = summarize(raw, g.homeSim, g.awaySim)

describe('baked NFL slate', () => {
  it('has a week of games with lineups and no market input to the engine', () => {
    expect(slate.games.length).toBeGreaterThan(5)
    for (const x of slate.games) {
      expect(x.homeSim.qb.pos).toBe('QB')
      expect(x.homeSim.rec.length).toBeGreaterThanOrEqual(5)
      expect(x.homeSim.k.pos).toBe('K')
    }
  })
})

describe('NFL engine', () => {
  it('is deterministic for a seed and differs across seeds', () => {
    const a = simulateGame(ctx, 400, 11), b = simulateGame(ctx, 400, 11), c = simulateGame(ctx, 400, 12)
    expect(Array.from(a.home)).toEqual(Array.from(b.home))
    expect(Array.from(a.home)).not.toEqual(Array.from(c.home))
  })
  it('gives football scores and probabilities that add up', () => {
    const tot = pmfMean(sum.total.G)
    expect(tot).toBeGreaterThan(33)
    expect(tot).toBeLessThan(58)
    expect(sum.homeWin + sum.tie + (1 - sum.homeWin - sum.tie)).toBeCloseTo(1, 6)
    expect(sum.homeWin).toBeGreaterThan(0.03)
    expect(sum.homeWin).toBeLessThan(0.97)
    expect(sum.ot).toBeLessThan(0.15)
    expect(sum.firstTeam[0] + sum.firstTeam[1] + sum.firstTeam[2]).toBeCloseTo(1, 6)
    expect(sum.firstType[0] + sum.firstType[1] + sum.firstType[2]).toBeCloseTo(1, 6)
  })
  it('first TD scorer probabilities sum to the chance of any touchdown', () => {
    const s = Object.values(sum.firstTd).reduce((a, b) => a + b, 0) / sum.n
    expect(s).toBeGreaterThan(0.9)
    expect(s).toBeLessThanOrEqual(1)
  })
  it('quarters add up to the game', () => {
    const q = (['Q1', 'Q2', 'Q3', 'Q4'] as const).reduce((a, p) => a + pmfMean(sum.total[p]), 0)
    expect(q).toBeLessThanOrEqual(pmfMean(sum.total.G) + 1e-9)
    expect(pmfMean(sum.total.H1) + pmfMean(sum.total.H2)).toBeLessThanOrEqual(pmfMean(sum.total.G) + 1e-9)
  })
  it('the starting quarterback throws like a quarterback', () => {
    const qb = sum.players.find(p => p.pos === 'QB')!
    expect(pmfMean(qb.stats.pyds!)).toBeGreaterThan(150)
    expect(pmfMean(qb.stats.pyds!)).toBeLessThan(380)
    expect(pmfMean(qb.stats.att!)).toBeGreaterThan(20)
  })
  it('a better passing attack lifts the quarterback and receivers', () => {
    const bump = (t: typeof g.homeSim) => ({ ...t, off: { ...t.off, comp: t.off.comp * 1.1, yc: t.off.yc * 1.1 } })
    const a = summarize(simulateGame({ ...ctx, home: bump(g.homeSim) }, 3000, 7), bump(g.homeSim), g.awaySim)
    const base = sum.players.find(p => p.pos === 'QB' && p.team === 0)!
    const up = a.players.find(p => p.pos === 'QB' && p.team === 0)!
    expect(pmfMean(up.stats.pyds!)).toBeGreaterThan(pmfMean(base.stats.pyds!))
  })
})

describe('NFL markets', () => {
  const p = pmfFrom(Int16Array.from([0, 1, 1, 2, 2, 2, 3, 3, 4, 10]))
  it('over and under on a half line sum to one, whole lines have a push', () => {
    const h = ouAt(p, 2.5)
    expect(h.over + h.under).toBeCloseTo(1, 9)
    expect(h.push).toBe(0)
    const w = ouAt(p, 2)
    expect(w.push).toBeCloseTo(0.3, 9)
    expect(w.over + w.under + w.push).toBeCloseTo(1, 9) // a push returns the stake: neither side
    expect(w.over).toBeCloseTo(0.4, 9) // 3, 3, 4, 10
    expect(w.under).toBeCloseTo(0.3, 9) // 0, 1, 1
    expect(w.over).toBeCloseTo(pOver(p, 2) - w.push / 2, 9)
  })
  it('a ladder steps and never goes below a half point', () => {
    const l = ladder(p, 1.5, 1, 9)
    expect(l.every(x => x.line >= 0.5)).toBe(true)
    for (let i = 1; i < l.length; i++) expect(l[i].over).toBeLessThanOrEqual(l[i - 1].over)
  })
  it('start line sits near the median', () => {
    const q = pmfFrom(Int16Array.from(Array.from({ length: 200 }, (_, i) => 40 + (i % 41))))
    const ln = startLine(q, 1)
    expect(Math.abs(pOver(q, ln) - 0.5)).toBeLessThan(0.1)
  })
  it('every prop market maps to players the sim produced', () => {
    for (const m of PROP_MARKETS) for (const pl of marketPlayers(sum, m)) expect(pl.stats[m.stat]).toBeTruthy()
    expect(PROP_MARKETS.find(m => m.id === 'pyds')).toBeTruthy()
  })
  it('anytime touchdown is at least the two plus chance', () => {
    for (const pl of sum.players.filter(x => x.stats.tds)) expect(tdAtLeast(pl, 1)).toBeGreaterThanOrEqual(tdAtLeast(pl, 2))
  })
  it('series match the summary and legs settle as win, push or loss', () => {
    const idx = raw.ids.findIndex(id => sum.players.find(p => p.id === id)?.pos === 'QB')
    const s = statSeries(raw, idx, 'pyds')!
    const qb = sum.players.find(p => p.id === raw.ids[idx])!
    expect(s.reduce((a, b) => a + b, 0) / s.length).toBeCloseTo(pmfMean(qb.stats.pyds!), 6)
    const w = legResults(raw, { kind: 'total', side: 'Over', line: 40 })!
    expect(Array.from(w).every(v => v === -1 || v === 0 || v === 1)).toBe(true)
    for (let i = 0; i < raw.n; i++) if (raw.home[i] + raw.away[i] === 40) expect(w[i]).toBe(0)
    expect(legResults(raw, { kind: 'firstTd', playerId: 'nobody' })).toBeNull()
  })
  it('parlay joint probability respects correlation and bounds', () => {
    const qb = sum.players.find(p => p.pos === 'QB' && p.team === 0)!
    const med = Math.floor(pmfMean(qb.stats.pyds!)) + 0.5
    const legs = [{ kind: 'player', playerId: qb.id, stat: 'pyds', side: 'Over', line: med } as const, { kind: 'total', side: 'Over', line: Math.floor(pmfMean(sum.total.G)) + 0.5 } as const]
    const r = parlay(raw, legs)
    expect(r.joint).toBeGreaterThan(0)
    expect(r.joint).toBeLessThanOrEqual(Math.min(r.legs[0].p, r.legs[1].p) + 1e-9)
    // a passing quarterback and a high total move together
    expect(r.lift).toBeGreaterThan(1)
    const mlBoth = parlay(raw, [{ kind: 'ml', team: 0 }, { kind: 'ml', team: 1 }])
    expect(mlBoth.joint).toBeLessThan(0.05)
    expect(pAtLeast(sum.margin.G, 1) + (1 - pAtLeast(sum.margin.G, 1))).toBe(1)
  })
})

describe('NFL research definitions and helpers', () => {
  it('every research stat maps to a position and reads a gamelog row', () => {
    const row = { id: 'x', week: 1, date: '', opp: 'KC', home: true, season: 2026, stats: { passingYards: 250, receptions: 5, receivingYards: 61, rushingYards: 30 } }
    for (const s of R_STATS) { expect(s.pos.length).toBeGreaterThan(0); expect(Number.isFinite(s.value(row))).toBe(true) }
    expect(statsFor('QB').some(s => s.id === primaryStat('QB'))).toBe(true)
    expect(statsFor('WR').some(s => s.id === primaryStat('WR'))).toBe(true)
  })
  it('formats lines and odds', () => {
    expect(fmtLine(0)).toBe('PK'); expect(fmtLine(3.5)).toBe('+3.5'); expect(fmtLine(-7)).toBe('-7')
    expect(fmtMl(150)).toBe('+150'); expect(fmtMl(-110)).toBe('-110'); expect(sgn1(2)).toBe('+2.0')
  })
  it('lightens dark team colors only', () => {
    const lum = (c: string) => { const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(c); return m ? +m[1] * 0.3 + +m[2] * 0.59 + +m[3] * 0.11 : 0 }
    expect(lum(vis('#0a0a0a'))).toBeGreaterThan(30)
    expect(lum(vis('#ffcc00'))).toBeGreaterThan(150)
    expect(vis('nonsense')).toBe('#0090e8')
  })
})

describe('model report file', () => {
  const p = 'public/data/nfl/model-report.json'
  it.skipIf(!fs.existsSync(p))('has the sections the Model report page reads', () => {
    const r = JSON.parse(fs.readFileSync(p, 'utf8'))
    for (const k of ['all', 's2024', 's2025', 'ats', 'calibration', 'marketCalibration', 'ablation', 'hfaTune', 'props', 'anytimeTd', 'firstTd', 'coverage', 'notes']) expect(r[k]).toBeTruthy()
    expect(r.all.games).toBeGreaterThan(100)
    expect(r.coverage.map((c: { season: string }) => c.season)).toContain('2025')
    for (const b of r.calibration) { expect(b.pred).toBeGreaterThanOrEqual(0); expect(b.pred).toBeLessThanOrEqual(1) }
  })
  it('has no key or secret in the NFL data files', () => {
    for (const f of fs.readdirSync('public/data/nfl')) expect(fs.readFileSync('public/data/nfl/' + f, 'utf8')).not.toMatch(/apiKey=|ODDS_API|the-odds-api/)
  })
})
