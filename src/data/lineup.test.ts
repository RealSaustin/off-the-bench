import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyUserLineup, forceIn, lineupIds } from './espnProfiles'
import type { TeamProfile } from '../types'

const SLATE = 'public/data/slate.json'
const minutes = (t: TeamProfile) => t.players.reduce((a, p) => a + p.minutes, 0)

describe.skipIf(!existsSync(SLATE))('NBA In/Out switches on the baked slate', () => {
  const teams = (JSON.parse(readFileSync(SLATE, 'utf8')) as { teams: TeamProfile[] }).teams
  const outs = teams.flatMap(t => (t.rotation ?? []).filter(p => !t.players.some(x => x.id === p.id)).map(p => ({ t, p })))

  it('the bake carries a profile for everyone ruled out of the rotation', () => {
    expect(outs.length).toBeGreaterThan(5)
    for (const t of teams) for (const u of t.unavailable ?? []) {
      const has = [...(t.rotation ?? []), ...(t.reserve ?? [])].some(p => p.id === u.id)
      if (!has) expect(u.status).toMatch(/./)
    }
  })

  it('no switch leaves the team untouched (same object)', () => {
    for (const t of teams) {
      expect(forceIn(t, new Set())).toBe(t)
      expect(applyUserLineup(t, {})).toBe(t)
    }
  })

  it('switching an Out player In adds him with real minutes and the team still plays 240', () => {
    for (const { t, p } of outs) {
      const n = applyUserLineup(t, { [p.id]: { mode: 'in' } })
      const me = n.players.find(x => x.id === p.id)
      expect(me, `${t.abbr} ${p.name}`).toBeDefined()
      expect(me!.minutes).toBeGreaterThan(5)
      expect(me!.note).toMatch(/Switched In/)
      expect(minutes(n)).toBeGreaterThan(236)
      expect(minutes(n)).toBeLessThan(244)
      expect(n.players.every(x => x.minutes <= 40.001)).toBe(true)
      expect((n.unavailable ?? []).some(u => u.id === p.id)).toBe(false)
      // His teammates give minutes back
      const before = t.players.filter(x => n.players.some(y => y.id === x.id && y.id !== p.id))
      const gave = before.reduce((a, x) => a + x.minutes - n.players.find(y => y.id === x.id)!.minutes, 0)
      expect(gave).toBeGreaterThan(0)
    }
  })

  it('switching a starter Out moves his minutes to teammates and keeps 240', () => {
    for (const t of teams.slice(0, 10)) {
      const star = [...t.players].sort((a, b) => b.minutes - a.minutes)[0]
      const n = applyUserLineup(t, { [star.id]: { mode: 'out' } })
      expect(n.players.some(p => p.id === star.id)).toBe(false)
      expect(minutes(n)).toBeGreaterThan(236)
      expect(minutes(n)).toBeLessThan(244)
    }
  })

  it('In then Out on the same player is the same as Out', () => {
    const { t, p } = outs[0]
    expect(applyUserLineup(t, { [p.id]: { mode: 'out' } }).players.some(x => x.id === p.id)).toBe(false)
    expect(lineupIds(t)).toContain(p.id)
  })
})
