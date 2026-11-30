import { describe, expect, it } from 'vitest'
import { nflBallPeople, nflPeople } from './playFeed'
import { lastSnap } from './LiveViz'
import type { Play } from './espn'

const roster = {
  '1': { short: 'J. Goff', name: 'Jared Goff', jersey: '16', headshot: 'https://a.espncdn.com/i/headshots/nfl/players/full/1.png', side: 'home' as const },
  '2': { short: 'A. St. Brown', name: 'Amon-Ra St. Brown', jersey: '14', side: 'home' as const },
  '3': { short: 'J. Gibbs', name: 'Jahmyr Gibbs', jersey: '26', side: 'home' as const },
  '4': { short: 'B. Murphy', name: 'Byron Murphy', jersey: '33', side: 'away' as const },
}

describe('nflBallPeople (the field pin)', () => {
  it('a completed pass gives the passer, then the receiver', () => {
    const r = nflBallPeople({ type: 'Pass Reception', text: '(Shotgun) J.Goff pass short left to A.St. Brown to MIN 33 for 13 yards (B.Murphy).' }, roster)
    expect(r.passer?.short).toBe('J. Goff')
    expect(r.passer?.headshot).toContain('/1.png')
    expect(r.carrier?.short).toBe('A. St. Brown')
    expect(r.carrier?.jersey).toBe('14')
  })
  it('a run gives the runner only', () => {
    const r = nflBallPeople({ type: 'Rush', text: 'J.Gibbs left tackle to MIN 12 for 12 yards (B.Murphy).' }, roster)
    expect(r.passer).toBeUndefined()
    expect(r.carrier?.short).toBe('J. Gibbs')
  })
  it('an unknown name still gets a pin label', () => {
    expect(nflBallPeople({ type: 'Rush', text: 'Z.Nobody up the middle for 2 yards.' }, roster).carrier?.short).toBe('Z. Nobody')
  })
  it('the last play skips timeouts', () => {
    const p = (id: string, type: string, text: string) => ({ id, type, text } as Play)
    expect(lastSnap([p('3', 'Timeout', 'Timeout #2 by DET'), p('2', 'Rush', 'J.Gibbs up the middle')])?.id).toBe('2')
  })
})

describe('nflPeople does not lock the main thread', () => {
  it('parses a completed pass in well under a frame (the i-flag NAME regex used to take seconds)', () => {
    const text = '(Shotgun) T.Lawrence pass short right to T.Koziol to JAX 27 for 4 yards (T.Simpson).'
    const t0 = Date.now()
    const who = nflPeople(text, 'Pass Reception')
    const ms = Date.now() - t0
    expect(ms).toBeLessThan(50)
    expect(who).toEqual({ hero: 'T.Koziol', helper: 'T.Lawrence', helperRole: 'pass' })
  })
  it('stays fast on a long reviewed pass, and still finds the runner after a period', () => {
    const text = '(Shotgun) T.Lawrence pass short right to T.Koziol to JAX 27 for 4 yards (T.Simpson). ' + 'The play is under review. '.repeat(40) + 'D.Henry right end to BLT 41 for 8 yards.'
    const t0 = Date.now()
    const who = nflPeople(text, 'Pass Reception')
    expect(Date.now() - t0).toBeLessThan(50)
    expect(who.hero).toBe('T.Koziol')
    expect(nflPeople('J.Moody kicks 65 yards from BLT 35 to JAX 0. D.Henry right end to BLT 41 for 8 yards.', 'Kickoff').hero).toBe('D.Henry')
  })
})
