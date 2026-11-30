import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { applyAvailability, playerGroup, redistributeMinutes, type PosGroup } from './espnProfiles'
import type { PlayerProfile, TeamProfile } from '../types'

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

describe('redistributeMinutes with caps', () => {
  const base = [36, 33, 30, 28, 26, 22, 18, 14, 12, 8, 6, 4, 3]
  const g = base.map((_, i) => (i % 3 === 0 ? 'G' : i % 3 === 1 ? 'F' : 'C')) as PosGroup[]
  const norm = (() => { const k = 240 / sum(base); return base.map(x => x * k) })()

  it('is unchanged when no cap is given, and when a cap is above the minutes', () => {
    const none = redistributeMinutes(norm, norm.map(() => false), g)
    const loose = redistributeMinutes(norm, norm.map(() => false), g, norm.map(() => 99))
    expect(loose).toEqual(none)
    expect(redistributeMinutes(norm, norm.map(() => false), g, norm.map(() => null))).toEqual(none)
  })
  it('holds a capped player at the cap and gives the difference to teammates', () => {
    const caps = norm.map((_, i) => (i === 0 ? 20 : null))
    const m = redistributeMinutes(norm, norm.map(() => false), g, caps)
    expect(m[0]).toBeLessThanOrEqual(20.001)
    expect(sum(m)).toBeCloseTo(240, 0)
    const gained = sum(m.slice(1)) - sum(norm.slice(1))
    expect(gained).toBeGreaterThan(10) // most of the 16 freed minutes land with teammates
    expect(Math.max(...m)).toBeLessThanOrEqual(40.01)
  })
  it('an out player and a capped player at once', () => {
    const out = norm.map((_, i) => i === 0)
    const caps = norm.map((_, i) => (i === 1 ? 15 : null))
    const m = redistributeMinutes(norm, out, g, caps)
    expect(m[0]).toBe(0)
    expect(m[1]).toBeLessThanOrEqual(15.001)
    expect(sum(m)).toBeCloseTo(240, 0)
  })
  it('gives the same position group the biggest share of the freed minutes', () => {
    // index 2 is a C, as are 5, 8, 11
    const out = norm.map((_, i) => i === 2)
    const m = redistributeMinutes(norm, out, g)
    const gain = (i: number) => m[i] - norm[i]
    const bigGain = (gain(5) + gain(8)) / 2
    const guardGain = (gain(3) + gain(6)) / 2
    expect(bigGain).toBeGreaterThan(guardGain)
    expect(sum(m)).toBeCloseTo(240, 0)
  })
})

function player(id: string, name: string, pos: string, minutes: number, reb: number): PlayerProfile {
  return {
    id, name, pos, number: 1, starter: false, minutes, usage: 14, tov: 0.1, threeRate: 0.3, fg2: 0.5, fg3: 0.36, ft: 0.8, foulDraw: 0.1, assistedPct: 0.6,
    astPM: 0.1, orebPM: reb * 0.2, drebPM: reb * 0.8, stlPM: 0.02, blkPM: 0.02, foulPM: 0.07,
  }
}
function team(): TeamProfile {
  const mins = [36, 33, 30, 28, 26, 22, 18, 14, 12, 8, 6, 4, 3], k = 240 / sum(mins)
  const spec: [string, string, number][] = [['PG', 'G', 0.14], ['SG', 'G', 0.15], ['SF', 'F', 0.17], ['PF', 'F', 0.22], ['C', 'C', 0.3], ['PG', 'G', 0.14], ['SF', 'F', 0.17], ['C', 'C', 0.3], ['SG', 'G', 0.15], ['PF', 'F', 0.2], ['C', 'C', 0.3], ['PG', 'G', 0.13], ['SF', 'F', 0.17]]
  const players = mins.map((m, i) => player(`p${i}`, `Player ${i}`, spec[i][0], m * k, spec[i][2]))
  players.forEach((p, i) => { p.starter = i < 5 })
  return { id: 'AAA', league: 'NBA', city: 'A', name: 'As', abbr: 'AAA', color: '#fff', pace: 100, defense: 1, players, unavailable: [], injuries: [], teamTargets: { orebRate: 0.27, astRatio: 0.6 } }
}

describe('applyAvailability', () => {
  it('returns the same team when nobody is overridden', () => {
    const t = team()
    expect(applyAvailability(t, {})).toBe(t)
    expect(applyAvailability(t, { other: { mode: 'out' } })).toBe(t)
  })
  it('Out removes the player, lists him as unavailable, and raises teammates', () => {
    const t = team()
    const star = t.players[0]
    const a = applyAvailability(t, { [star.id]: { mode: 'out' } })
    expect(a.players.find(p => p.id === star.id)).toBeUndefined()
    expect(a.unavailable?.some(u => u.id === star.id && u.source === 'override' && u.status === 'Out')).toBe(true)
    expect(sum(a.players.map(p => p.minutes))).toBeCloseTo(240, 0)
    const risers = a.players.filter(p => p.minutes > t.players.find(q => q.id === p.id)!.minutes + 0.05)
    expect(risers.length).toBeGreaterThanOrEqual(3)
    expect(a.players.every(p => p.minutes <= 40.01)).toBe(true)
    // the original is not mutated
    expect(t.players[0].minutes).toBeGreaterThan(30)
    expect(t.unavailable).toEqual([])
  })
  it('Out hands more of the minutes to the same position group', () => {
    const t = team()
    const center = t.players[4] // C, 26 minutes
    const a = applyAvailability(t, { [center.id]: { mode: 'out' } })
    const gain = (id: string) => a.players.find(p => p.id === id)!.minutes - t.players.find(p => p.id === id)!.minutes
    expect(playerGroup(t.players[7])).toBe('C')
    expect(gain('p7')).toBeGreaterThan(gain('p8')) // backup C gains more than a backup guard
  })
  it('a cap holds the player and starters are re ranked', () => {
    const t = team()
    const a = applyAvailability(t, { p0: { mode: 'cap', cap: 12 } })
    const p0 = a.players.find(p => p.id === 'p0')!
    expect(p0.minutes).toBeLessThanOrEqual(12.01)
    expect(p0.overrideCap).toBe(12)
    expect(p0.starter).toBe(false)
    expect(sum(a.players.map(p => p.minutes))).toBeCloseTo(240, 0)
    expect(a.players.filter(p => p.starter)).toHaveLength(5)
    expect(a.unavailable).toEqual([])
  })
  it('a cap above his minutes changes nothing about his minutes', () => {
    const t = team()
    const a = applyAvailability(t, { p0: { mode: 'cap', cap: 40 } })
    expect(a.players.find(p => p.id === 'p0')!.minutes).toBeCloseTo(t.players[0].minutes, 1)
  })
  it('keeps the team rebound share on target', () => {
    const t = team()
    const a = applyAvailability(t, { p4: { mode: 'out' } })
    const tot = sum(a.players.map(p => (p.orebPM + p.drebPM) * p.minutes))
    const off = sum(a.players.map(p => p.orebPM * p.minutes))
    expect(off / tot).toBeGreaterThan(0.1)
    expect(off / tot).toBeLessThan(0.45)
  })
})

describe('Markkanen out in the baked snapshot', () => {
  const f = new URL('../../dist-static/data/stats.json', import.meta.url).pathname
  it.skipIf(!existsSync(f))('moves minutes to Jazz teammates', () => {
    const stats = JSON.parse(readFileSync(f, 'utf8')) as { teams: TeamProfile[] }
    const jazz = stats.teams.find(t => t.abbr === 'UTAH')!
    const lauri = jazz.players.find(p => p.name === 'Lauri Markkanen')!
    expect(lauri.injuryStatus).toBe('questionable')
    const a = applyAvailability(jazz, { [lauri.id]: { mode: 'out' } })
    expect(a.players.some(p => p.id === lauri.id)).toBe(false)
    expect(sum(a.players.map(p => p.minutes))).toBeCloseTo(240, 0)
    const up = a.players.filter(p => p.minutes - jazz.players.find(q => q.id === p.id)!.minutes > 1)
    expect(up.length).toBeGreaterThanOrEqual(2)
    expect(Math.max(...a.players.map(p => p.minutes))).toBeLessThanOrEqual(40.01)
  })
})
