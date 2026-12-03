import { describe, expect, it } from 'vitest'
import { lineupImpact, ppDelta } from './lineupImpact'

describe('lineup change win chance summary', () => {
  it('shows baseline, updated and the point change for both teams', () => {
    const r = lineupImpact(0.582, 0.51, { abbr: 'MIA', color: '#98002e' }, { abbr: 'WSH', color: '#002b5c' }).rows
    expect(r[1]).toMatchObject({ abbr: 'MIA', base: '58.2%', now: '51.0%', delta: '\u22127.2 pts', dir: -1 })
    expect(r[0]).toMatchObject({ abbr: 'WSH', base: '41.8%', now: '49.0%', delta: '+7.2 pts', dir: 1 })
  })
  it('says No change when the sims land on the same number', () => {
    expect(ppDelta(0.5, 0.5004)).toEqual({ text: 'No change', dir: 0 })
  })
})
