import { describe, expect, it } from 'vitest'
import { hitFor, pickHighlights, shareKicker, type StatHit } from './shareHighlights'
import type { PlayerStory, StoryStat } from './storyCard'

const st = (l: string, v: string): StoryStat => ({ l, v })
const g = (label: string, stats: StoryStat[]) => ({ label, stats })
const story = (o: Partial<PlayerStory>): PlayerStory => ({
  league: 'NFL', status: 'Final', date: 'Fri, Nov 27', first: 'A', last: 'B', meta: 'Team · #1',
  team: { abbr: 'A', name: 'A', tint: '#000' }, opp: { abbr: 'B', name: 'B', tint: '#000' },
  home: false, big: [], extra: [], ...o,
})
const kinds = (hits: StatHit[]) => hits.map(h => [h.key, h.kind] as const)

describe('pickHighlights', () => {
  it('Rough Day: red on INT, sacks taken, and fumbles lost, not a rainbow of yards', () => {
    const p = story({
      first: 'Bo', last: 'Nix', badge: 'Rough Day',
      big: [st('C/ATT', '22/40'), st('YDS', '169'), st('TD', '0'), st('INT', '2')],
      secondary: [st('RTG', '44.7'), st('SACKS', '3-37'), st('LOST', '1')],
      sheet: [
        g('PASSING', [st('C/ATT', '22/40'), st('YDS', '169'), st('AVG', '4.2'), st('TD', '0'), st('INT', '2'), st('SACKS', '3-37'), st('QBR', '24.7'), st('RTG', '44.7')]),
        g('RUSHING', [st('CAR', '1'), st('YDS', '7'), st('AVG', '7.0'), st('TD', '0'), st('LONG', '7')]),
        g('FUMBLES', [st('FUM', '1'), st('LOST', '1'), st('FR', '0')]),
      ],
    })
    const hits = pickHighlights(p)
    expect(hits.length).toBeGreaterThanOrEqual(2)
    expect(hits.length).toBeLessThanOrEqual(4)
    expect(hits.every(h => h.kind === 'bad')).toBe(true)
    expect(hits.some(h => h.key.endsWith('::INT'))).toBe(true)
    expect(hits.some(h => h.key.endsWith('::LOST'))).toBe(true)
    expect(hits.some(h => h.key.endsWith('::SACKS'))).toBe(true)
    expect(hitFor(hits, 'PASSING', 'YDS')).toBeNull()
    expect(hitFor(hits, 'PASSING', 'INT')).toBe('bad')
    expect(hitFor(hits, 'FUMBLES', 'LOST')).toBe('bad')
    expect(hitFor(hits, '', 'INT')).toBe('bad')
  })

  it('skill player: yard lines and TDs, not zeros or LONG', () => {
    const p = story({
      first: "D'Andre", last: 'Swift', badge: 'Player of the Game',
      big: [st('SCRIM YDS', '162'), st('TD', '1'), st('REC YDS', '97'), st('RUSH YDS', '65')],
      sheet: [
        g('RUSHING', [st('CAR', '9'), st('YDS', '65'), st('AVG', '7.2'), st('TD', '1'), st('LONG', '30')]),
        g('RECEIVING', [st('TGT', '8'), st('REC', '7'), st('YDS', '97'), st('AVG', '13.9'), st('TD', '0'), st('LONG', '33')]),
      ],
    })
    const hits = pickHighlights(p)
    expect(hits.length).toBeGreaterThanOrEqual(2)
    expect(hits.length).toBeLessThanOrEqual(4)
    expect(hits.every(h => h.kind === 'good')).toBe(true)
    expect(hitFor(hits, '', 'SCRIM YDS')).toBe('good')
    expect(hitFor(hits, '', 'TD')).toBe('good')
    expect(hitFor(hits, 'RECEIVING', 'LONG')).toBeNull()
    expect(hitFor(hits, 'RECEIVING', 'TD')).toBeNull()
  })

  it('detailed view highlights rush and rec yards when scrim is only on the Basic row', () => {
    const p = story({
      big: [st('SCRIM YDS', '162'), st('TD', '1'), st('REC YDS', '97'), st('RUSH YDS', '65')],
      sheet: [
        g('RUSHING', [st('CAR', '9'), st('YDS', '65'), st('TD', '1')]),
        g('RECEIVING', [st('TGT', '8'), st('REC', '7'), st('YDS', '97'), st('TD', '0')]),
      ],
    })
    const hits = pickHighlights(p, 4, 'detailed')
    expect(hitFor(hits, 'RECEIVING', 'YDS')).toBe('good')
    expect(hitFor(hits, 'RUSHING', 'YDS')).toBe('good')
    expect(hitFor(hits, 'RUSHING', 'TD')).toBe('good')
    expect(hitFor(hits, '', 'SCRIM YDS')).toBeNull()
  })

  it('basketball: PTS, 3PT made >= 4, and +/- >= +10; not 0-0 FT or 1 REB', () => {
    const p = story({
      league: 'NBA', first: 'Jose', last: 'Alvarado', badge: 'Efficiency King',
      big: [st('PTS', '21'), st('REB', '1'), st('AST', '3'), st('FG', '8-10')],
      sheet: [g('', [st('MIN', '19'), st('PTS', '21'), st('FG', '8-10'), st('3PT', '5-7'), st('FT', '0-0'), st('REB', '1'), st('OREB', '0'), st('DREB', '1'), st('AST', '3'), st('STL', '2'), st('BLK', '0'), st('TO', '1'), st('PF', '2'), st('+/-', '+15')])],
    })
    const hits = pickHighlights(p)
    expect(hits.map(h => h.key.replace(/^.*::/, ''))).toEqual(expect.arrayContaining(['PTS', '3PT', '+/-']))
    expect(hits.length).toBe(3)
    expect(hitFor(hits, 'GAME', 'REB')).toBeNull()
    expect(hitFor(hits, '', 'FT')).toBeNull()
    expect(hitFor(hits, '', 'PTS')).toBe('good')
  })

  it('defender: SACKS, TFL, FR, then TKL; does not invent INT', () => {
    const p = story({
      first: 'Malcolm', last: 'Rodriguez', badge: 'Defensive Player',
      big: [st('TACKLES', '7'), st('SACKS', '1'), st('FR', '1'), st('TFL', '1')],
      sheet: [
        g('DEFENSE', [st('TKL', '7'), st('SOLO', '5'), st('SACKS', '1'), st('TFL', '1'), st('PD', '0'), st('QB HITS', '2'), st('TD', '0')]),
        g('FUMBLES', [st('FUM', '0'), st('LOST', '0'), st('FR', '1')]),
      ],
    })
    const hits = pickHighlights(p)
    expect(hits.length).toBe(4)
    expect(hitFor(hits, 'DEFENSE', 'SACKS')).toBe('good')
    expect(hitFor(hits, 'DEFENSE', 'TFL')).toBe('good')
    expect(hitFor(hits, 'FUMBLES', 'FR')).toBe('good')
    expect(hitFor(hits, 'DEFENSE', 'TKL')).toBe('good')
    expect(hitFor(hits, 'DEFENSE', 'INT')).toBeNull()
    expect(hitFor(hits, 'DEFENSE', 'PD')).toBeNull()
  })
})


  it('flags QB turnovers and sacks taken as bad even without a Rough Day badge', () => {
    const p = story({
      big: [st('C/ATT', '22/40'), st('YDS', '169'), st('TD', '0'), st('INT', '2')],
      secondary: [st('SACKS', '3-37'), st('LOST', '1')],
      sheet: [
        g('PASSING', [st('C/ATT', '22/40'), st('YDS', '169'), st('TD', '0'), st('INT', '2'), st('SACKS', '3-37')]),
        g('FUMBLES', [st('FUM', '1'), st('LOST', '1'), st('FR', '0')]),
      ],
    })
    const hits = pickHighlights(p)
    expect(hitFor(hits, 'PASSING', 'INT')).toBe('bad')
    expect(hitFor(hits, 'PASSING', 'SACKS')).toBe('bad')
    expect(hitFor(hits, 'FUMBLES', 'LOST')).toBe('bad')
    expect(hitFor(hits, 'PASSING', 'YDS')).toBeNull()
  })

  it('flags basketball turnovers, poor FG, and a bad plus-minus; leaves a quiet defender line unflagged as bad', () => {
    const cold = story({
      league: 'NBA',
      big: [st('PTS', '8'), st('REB', '2'), st('AST', '1'), st('FG', '3-12')],
      sheet: [g('', [st('PTS', '8'), st('FG', '3-12'), st('TO', '5'), st('+/-', '-14')])],
    })
    const hits = pickHighlights(cold)
    expect(hitFor(hits, '', 'TO')).toBe('bad')
    expect(hitFor(hits, '', 'FG')).toBe('bad')
    expect(hitFor(hits, '', '+/-')).toBe('bad')

    const lb = story({
      big: [st('TACKLES', '4'), st('SACKS', '0'), st('FR', '0'), st('TFL', '0')],
      sheet: [g('DEFENSE', [st('TKL', '4'), st('SOLO', '3'), st('SACKS', '0'), st('TFL', '0'), st('PD', '0')])],
    })
    const dh = pickHighlights(lb)
    expect(hitFor(dh, 'DEFENSE', 'PD')).toBeNull()
    expect(hitFor(dh, 'DEFENSE', 'SACKS')).toBeNull()
    expect(dh.every(h => h.kind !== 'bad')).toBe(true)
  })

describe('shareKicker', () => {
  it('builds a short shooting line from basketball numbers', () => {
    const p = story({
      league: 'NBA', big: [st('PTS', '21'), st('REB', '1'), st('AST', '3'), st('FG', '8-10')],
      sheet: [g('', [st('PTS', '21'), st('FG', '8-10'), st('3PT', '5-7')])],
    })
    expect(shareKicker(p)).toBe('21 PTS on 8 of 10 shooting')
  })
  it('names passing yards and INTs from the box, no adjectives', () => {
    const p = story({
      badge: 'Rough Day',
      big: [st('C/ATT', '22/40'), st('YDS', '169'), st('TD', '0'), st('INT', '2')],
      sheet: [g('PASSING', [st('C/ATT', '22/40'), st('YDS', '169'), st('TD', '0'), st('INT', '2')])],
    })
    expect(shareKicker(p)).toBe('22 of 40, 169 YDS, 2 INT')
  })
  it('keeps pass TDs in the passing line and names a rush TD separately', () => {
    const p = story({
      badge: 'Player of the Game',
      big: [st('C/ATT', '21/28'), st('YDS', '332'), st('TD', '3'), st('INT', '0')],
      secondary: [st('RUSH YDS', '61'), st('RUSH TD', '1'), st('LOST', '1')],
      sheet: [
        g('PASSING', [st('C/ATT', '21/28'), st('YDS', '332'), st('TD', '3'), st('INT', '0')]),
        g('RUSHING', [st('CAR', '9'), st('YDS', '61'), st('TD', '1')]),
        g('FUMBLES', [st('FUM', '1'), st('LOST', '1')]),
      ],
    })
    expect(shareKicker(p)).toBe('21 of 28, 332 YDS, 3 TD, 1 rush TD')
  })
  it('names rush and rec yards plus TDs for a skill player', () => {
    const p = story({
      big: [st('SCRIM YDS', '162'), st('TD', '1'), st('REC YDS', '97'), st('RUSH YDS', '65')],
      sheet: [
        g('RUSHING', [st('YDS', '65'), st('TD', '1')]),
        g('RECEIVING', [st('YDS', '97'), st('TD', '0')]),
      ],
    })
    expect(shareKicker(p)).toBe('162 scrim YDS, 1 TD')
  })
  it('names tackles and splash plays for a defender', () => {
    const p = story({
      big: [st('TACKLES', '7'), st('SACKS', '1'), st('FR', '1'), st('TFL', '1')],
      sheet: [
        g('DEFENSE', [st('TKL', '7'), st('SACKS', '1'), st('TFL', '1')]),
        g('FUMBLES', [st('FR', '1')]),
      ],
    })
    expect(shareKicker(p)).toBe('7 TKL, 1 SACK, 1 TFL, 1 FR')
  })
})
