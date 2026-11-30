import { describe, expect, it } from 'vitest'
import type { Play } from './espn'
import { clockIsRed, contrastOnBlack, contrastRatio, fitTeamName, isDarkTeamColor, teamInk, teamTint, tileTints, TILE_BG, groupScoreSections, liveContext, liveCover, liveEdges, parseHex, parseHomeSpread, scoreColor, scoreGridRows, spreadCover, teamGlow, tileClock, tileSpread } from './scoreTile'

const play = (over: Partial<Play> & { seq: number }): Play => ({
  id: String(over.seq),
  text: '',
  period: 1,
  clock: '10:00',
  homeScore: 0,
  awayScore: 0,
  scoring: false,
  type: 'shot',
  big: false,
  ...over,
})

describe('scoreGridRows', () => {
  it('caps at 4 and shrinks when there are fewer games', () => {
    expect(scoreGridRows(0)).toBe(1)
    expect(scoreGridRows(1)).toBe(1)
    expect(scoreGridRows(3)).toBe(3)
    expect(scoreGridRows(4)).toBe(4)
    expect(scoreGridRows(5)).toBe(4)
    expect(scoreGridRows(12)).toBe(4)
  })
})

describe('scoreColor', () => {
  it('keeps a bright team color', () => {
    expect(scoreColor('#0090e8').toLowerCase()).toBe('#0090e8')
    expect(scoreColor('#ce1141').toLowerCase()).toBe('#ce1141')
  })
  it('lightens or falls back when contrast on black is too low', () => {
    const navy = scoreColor('#0c2340')
    expect(navy.toLowerCase()).not.toBe('#0c2340')
    const c = parseHex(navy)!
    expect(contrastOnBlack(c)).toBeGreaterThanOrEqual(3)
    expect(scoreColor('#000000').toLowerCase()).toBe('#f4f4ee')
    expect(scoreColor(undefined)).toBe('#f4f4ee')
  })
})

describe('teamGlow', () => {
  it('keeps a mid, saturated team color', () => {
    expect(teamGlow('#0090e8').toLowerCase()).toBe('#0090e8')
    expect(teamGlow('#ce1141').toLowerCase()).toBe('#ce1141')
  })
  it('lifts a dark chromatic color so the bloom is visible', () => {
    const navy = teamGlow('#0c2340')
    expect(navy.toLowerCase()).not.toBe('#0c2340')
    const c = parseHex(navy)!
    expect(c).toBeTruthy()
    // visibly brighter than the raw navy, still blue
    expect(c.b).toBeGreaterThan(c.r)
    expect(c.b).toBeGreaterThan(0x40)
  })
  it('uses a cool mist for near-black and a pulled-down tone for white', () => {
    expect(teamGlow('#000000').toLowerCase()).toBe('#6a7384')
    expect(teamGlow(undefined)).toBe('#33a9ff')
    const white = teamGlow('#ffffff')
    const c = parseHex(white)!
    expect(c.r).toBeLessThan(0xf0)
    expect(c.r).toBeGreaterThan(0x80)
  })
})

describe('tileSpread', () => {
  it('formats as TEAM -n', () => {
    expect(tileSpread('POR -2.5')).toBe('POR -2.5')
    expect(tileSpread('POR-2.5')).toBe('POR -2.5')
    expect(tileSpread('PHI by 9.5')).toBe('PHI -9.5')
    expect(tileSpread('Pick')).toBe("Pick'em")
    expect(tileSpread(undefined)).toBeUndefined()
  })
})

describe('liveContext', () => {
  it('builds an 8-2 run over 1:41 of game time', () => {
    // NBA Q1 is 12:00. 10:00 remaining = 2:00 elapsed; 8:19 remaining = 3:41; span 1:41
    const plays = [
      play({ seq: 1, scoring: true, team: 'away', awayScore: 2, homeScore: 0, clock: '10:00', value: 2 }),
      play({ seq: 2, scoring: true, team: 'away', awayScore: 4, homeScore: 0, clock: '9:30', value: 2 }),
      play({ seq: 3, scoring: true, team: 'home', awayScore: 4, homeScore: 2, clock: '9:10', value: 2 }),
      play({ seq: 4, scoring: true, team: 'away', awayScore: 6, homeScore: 2, clock: '8:50', value: 2 }),
      play({ seq: 5, scoring: true, team: 'away', awayScore: 8, homeScore: 2, clock: '8:19', value: 2 }),
    ]
    expect(liveContext(plays, 'nba')).toBe('8-2 in last 1:41')
  })
  it('returns undefined when there is no run', () => {
    const plays = [
      play({ seq: 1, scoring: true, team: 'away', awayScore: 2, homeScore: 0, clock: '10:00', value: 2 }),
      play({ seq: 2, scoring: true, team: 'home', awayScore: 2, homeScore: 2, clock: '9:40', value: 2 }),
    ]
    expect(liveContext(plays, 'nba')).toBeUndefined()
    expect(liveContext([], 'nba')).toBeUndefined()
    expect(liveContext(undefined, 'nba')).toBeUndefined()
  })
  it('accepts plays newest-first', () => {
    const plays = [
      play({ seq: 5, scoring: true, team: 'away', awayScore: 10, homeScore: 2, clock: '8:00', value: 2 }),
      play({ seq: 4, scoring: true, team: 'away', awayScore: 8, homeScore: 2, clock: '8:30', value: 2 }),
      play({ seq: 3, scoring: true, team: 'away', awayScore: 6, homeScore: 2, clock: '9:00', value: 2 }),
      play({ seq: 2, scoring: true, team: 'home', awayScore: 4, homeScore: 2, clock: '9:20', value: 2 }),
      play({ seq: 1, scoring: true, team: 'away', awayScore: 4, homeScore: 0, clock: '10:00', value: 4 }),
    ]
    expect(liveContext(plays, 'nba')).toBe('10-2 in last 2:00')
  })
})


const sides = (live: boolean[], i: number, rows: number) => liveEdges(live, i, rows).slice().sort()

describe('liveEdges', () => {
  it('a non-live cell has no outline', () => {
    expect(sides([false], 0, 1)).toEqual([])
    expect(sides([true, false], 1, 1)).toEqual([])
  })

  it('a single live cell is a closed 1px rectangle on all four sides', () => {
    expect(sides([true], 0, 1)).toEqual(['e', 'n', 's', 'w'])
    expect(sides([false, true], 1, 1)).toEqual(['e', 'n', 's', 'w'])
    expect(sides([true], 0, 4)).toEqual(['e', 'n', 's', 'w'])
  })

  it('a 2x2 of live cells shares inner accent lines (painted once, not doubled)', () => {
    // 2 rows: 0 2
    //         1 3
    const live = [true, true, true, true]
    expect(sides(live, 0, 2)).toEqual(['e', 'n', 's', 'w']) // top-left paints all four
    expect(sides(live, 1, 2)).toEqual(['e', 's', 'w'])       // skip north: neighbor already painted south
    expect(sides(live, 2, 2)).toEqual(['e', 'n', 's'])       // skip west: neighbor already painted east
    expect(sides(live, 3, 2)).toEqual(['e', 's'])           // skip north and west
  })

  it('a full live column has accent on the shared horizontal edges', () => {
    const live = [true, true, true, true]
    expect(sides(live, 0, 4)).toEqual(['e', 'n', 's', 'w'])
    expect(sides(live, 1, 4)).toEqual(['e', 's', 'w'])
    expect(sides(live, 2, 4)).toEqual(['e', 's', 'w'])
    expect(sides(live, 3, 4)).toEqual(['e', 's', 'w'])
  })

  it('L-shape (6 live then pre/final, 4 rows): inner live edges are accent, pre has none', () => {
    //   L L P
    //   L L P
    //   L P
    //   L P
    const live = [true, true, true, true, true, true, false, false, false, false]
    expect(sides(live, 0, 4)).toEqual(['e', 'n', 's', 'w'])
    expect(sides(live, 1, 4)).toEqual(['e', 's', 'w'])
    expect(sides(live, 2, 4)).toEqual(['e', 's', 'w'])
    expect(sides(live, 3, 4)).toEqual(['e', 's', 'w'])
    expect(sides(live, 4, 4)).toEqual(['e', 'n', 's']) // second-col top; west skipped (shared with col 0)
    expect(sides(live, 5, 4)).toEqual(['e', 's'])       // shared north and west already painted
    expect(sides(live, 6, 4)).toEqual([])
    expect(sides(live, 7, 4)).toEqual([])
    expect(sides(live, 8, 4)).toEqual([])
  })

  it('two separate live groups each get a complete outline, with shared edges inside a group', () => {
    // 3 rows: L P L
    //         L P L
    //         P P P
    const live = [true, true, false, false, false, false, true, true, false]
    expect(sides(live, 0, 3)).toEqual(['e', 'n', 's', 'w'])
    expect(sides(live, 1, 3)).toEqual(['e', 's', 'w'])
    expect(sides(live, 6, 3)).toEqual(['e', 'n', 's', 'w'])
    expect(sides(live, 7, 3)).toEqual(['e', 's', 'w'])
    expect(sides(live, 2, 3)).toEqual([])
    expect(sides(live, 3, 3)).toEqual([])
  })

  it('a lone live game in a later column is a closed rectangle', () => {
    const live = [false, false, false, true]
    expect(sides(live, 3, 3)).toEqual(['e', 'n', 's', 'w'])
    expect(sides(live, 0, 3)).toEqual([])
  })

  it('every live cell paints south and east, plus north/west only when that neighbor is not live', () => {
    const live = [true, true, false, true, false, true, true, false, false]
    const rows = 3
    for (let i = 0; i < live.length; i++) {
      const col = Math.floor(i / rows), row = i % rows
      const at = (c: number, r: number) => r >= 0 && r < rows && c >= 0 && !!live[c * rows + r]
      if (!live[i]) { expect(sides(live, i, rows)).toEqual([]); continue }
      const want: string[] = ['e', 's']
      if (!at(col, row - 1)) want.push('n')
      if (!at(col - 1, row)) want.push('w')
      expect(sides(live, i, rows)).toEqual(want.sort())
    }
  })
})

describe('tileClock', () => {
  const g = (over: Record<string, unknown>) => ({ state: 'in', sport: 'nba', shortDetail: '', clock: '5:35', period: 4, ...over }) as any
  it('puts the clock first: 5:35 4th, 10:58 2nd, Halftime', () => {
    expect(tileClock(g({}))).toBe('5:35 4th')
    expect(tileClock(g({ sport: 'cbb', period: 2, clock: '10:58' }))).toBe('10:58 2nd')
    expect(tileClock(g({ shortDetail: 'Halftime', clock: '', period: 2 }))).toBe('Halftime')
  })
})

describe('fitTeamName', () => {
  it('keeps a short nickname and falls back to the abbreviation when the nickname would be cut', () => {
    expect(fitTeamName('Thunder', 'OKC')).toBe('Thunder')
    expect(fitTeamName('Clippers', 'LAC')).toBe('Clippers')
    expect(fitTeamName('Timberwolves', 'MIN')).toBe('MIN')
    expect(fitTeamName('Trail Blazers', 'POR')).toBe('POR')
    expect(fitTeamName('', 'LAL')).toBe('LAL')
    expect(fitTeamName('Nuggets', 'DEN', 4)).toBe('DEN')
  })
})

describe('clockIsRed', () => {
  const g = (over: Record<string, unknown>) => ({ state: 'in', sport: 'nba', shortDetail: '', clock: '0:59', period: 4, ...over }) as any
  it('is red under a minute in the 4th or OT, and in the CBB 2nd half or OT', () => {
    expect(clockIsRed(g({}))).toBe(true)
    expect(clockIsRed(g({ clock: '1:00' }))).toBe(false)
    expect(clockIsRed(g({ clock: '1:01' }))).toBe(false)
    expect(clockIsRed(g({ clock: '0:00' }))).toBe(true)
    expect(clockIsRed(g({ period: 3, clock: '0:30' }))).toBe(false)
    expect(clockIsRed(g({ period: 5, clock: '0:45' }))).toBe(true)
    expect(clockIsRed(g({ sport: 'cbb', period: 2, clock: '0:42' }))).toBe(true)
    expect(clockIsRed(g({ sport: 'cbb', period: 1, clock: '0:42' }))).toBe(false)
    expect(clockIsRed(g({ sport: 'cbb', period: 3, clock: '0:15' }))).toBe(true)
    expect(clockIsRed(g({ sport: 'nfl', period: 4, clock: '0:12' }))).toBe(true)
    expect(clockIsRed(g({ sport: 'cfb', period: 4, clock: '0:08' }))).toBe(true)
    expect(clockIsRed(g({ sport: 'nfl', period: 3, clock: '0:08' }))).toBe(false)
  })
  it('is not red at halftime, before tip, or after the final', () => {
    expect(clockIsRed(g({ shortDetail: 'Halftime', clock: '', period: 2 }))).toBe(false)
    expect(clockIsRed(g({ shortDetail: 'End of 4th', clock: '0:00' }))).toBe(false)
    expect(clockIsRed(g({ state: 'pre' }))).toBe(false)
    expect(clockIsRed(g({ state: 'post' }))).toBe(false)
  })
})

describe('spread cover math', () => {
  const home = { abbr: 'DEN', short: 'Nuggets' }
  const away = { abbr: 'LAL', short: 'Lakers' }
  it('parses a DK line onto the home side', () => {
    expect(parseHomeSpread('DEN -12.5', home, away)).toEqual({ homeSpread: -12.5, favored: 'home', text: 'DEN -12.5' })
    expect(parseHomeSpread('LAL -3.5', home, away)).toEqual({ homeSpread: 3.5, favored: 'away', text: 'LAL -3.5' })
    expect(parseHomeSpread("Pick'em", home, away)).toEqual({ homeSpread: 0, favored: 'even', text: "Pick'em" })
    expect(parseHomeSpread('EVEN', home, away)?.homeSpread).toBe(0)
    expect(parseHomeSpread(undefined, home, away)).toBeUndefined()
    expect(parseHomeSpread('BOS -4', home, away)).toBeUndefined()
  })
  it('says who is covering from the score and the home spread', () => {
    expect(spreadCover(110, 100, -5.5)).toBe('home')
    expect(spreadCover(100, 100, -5.5)).toBe('away')
    expect(spreadCover(105, 100, -5)).toBe('push')
    expect(spreadCover(24, 21, 2.5)).toBe('home')
    expect(spreadCover(21, 24, 3)).toBe('push')
  })
  it('builds a live cover read-out and hides a missing line', () => {
    const base = { state: 'in' as const, home: { ...home, score: 110 }, away: { ...away, score: 100 } }
    expect(liveCover({ ...base, line: 'DEN -12.5' })).toEqual({ text: 'DEN -12.5', status: 'away', covering: 'away' })
    expect(liveCover({ ...base, line: 'DEN -5.5' })).toEqual({ text: 'DEN -5.5', status: 'home', covering: 'home' })
    expect(liveCover({ ...base, line: undefined })).toBeUndefined()
    expect(liveCover({ ...base, state: 'pre', home: { ...home, score: null }, away: { ...away, score: null }, line: 'DEN -5.5' })).toEqual({ text: 'DEN -5.5', status: 'push' })
  })
})

describe('groupScoreSections', () => {
  const g = (id: string, state: 'in' | 'pre' | 'post') => ({ id, state, sport: 'nba' }) as any
  it('keeps live first as its own section and only stars games inside their section', () => {
    const games = [g('l1', 'in'), g('p1', 'pre'), g('f1', 'post'), g('l2', 'in'), g('f2', 'post')]
    const fav = (x: any) => x.id === 'f1' || x.id === 'l2'
    const s = groupScoreSections(games, fav)
    expect(s.live.map((x: any) => x.id)).toEqual(['l2', 'l1'])
    expect(s.pre.map((x: any) => x.id)).toEqual(['p1'])
    expect(s.post.map((x: any) => x.id)).toEqual(['f1', 'f2'])
    expect(s.live[0].state).toBe('in')
    expect(s.post.includes(games.find(x => x.id === 'f1')!)).toBe(true)
  })
})

describe('team colors on the dark tiles (ESPN colors)', () => {
  const bg = parseHex(TILE_BG)!
  const hueOf = (hex: string) => { const { r, g, b } = parseHex(hex)!; return r >= g && r >= b ? 'r' : g >= b ? 'g' : 'b' }
  it('tints both halves and leaves a team with no ESPN color unset (neutral glass)', () => {
    const t = tileTints({ sport: 'nfl', away: { abbr: 'NYJ', color: '#115740', altColor: '#ffffff' }, home: { abbr: 'LAC', color: '#0080c6', altColor: '#ffc20e' } })
    expect(t['--team-glow-away']).toBeTruthy()
    expect(hueOf(t['--team-glow-away'])).toBe('g') // Jets stay green
    expect(hueOf(t['--team-glow'])).toBe('b') // Chargers blue
    const none = tileTints({ sport: 'cfb', away: { abbr: 'XXX' }, home: { abbr: 'LAC', color: '#0080c6' } })
    expect(none['--team-glow-away']).toBeUndefined()
    expect(none['--team-glow']).toBeTruthy()
  })
  it('swaps a black or navy primary for the ESPN alternate when it has a hue', () => {
    expect(teamTint('#0a2343', '#fc4c02')).not.toBe('#0a2343') // Broncos navy -> orange
    expect(hueOf(teamTint('#0a2343', '#fc4c02')!)).toBe('r')
    expect(hueOf(teamTint('#000000', '#ffb612')!)).toBe('r') // Steelers gold
    expect(teamTint('#000000', '#a5acaf')).toBe('#6a7384') // Raiders black/silver: cool mist
    expect(teamTint('#002a5c', '#b0b7bc')).toMatch(/^#/) // Cowboys: gray alternate, lift own blue
    expect(hueOf(teamTint('#002a5c', '#b0b7bc')!)).toBe('b')
    expect(teamTint(undefined, undefined)).toBeUndefined()
  })
  it('team names meet WCAG AA on the tile', () => {
    for (const [p, a] of [['#ba0c2f', '#a8adb4'], ['#000000', '#a5acaf'], ['#0a2343', '#fc4c02'], ['#000000', '#ffffff'], ['#000000', '#000000'], ['#115740', '#ffffff'], ['#4f2683', '#ffc62f'], [undefined, undefined]] as const) {
      expect(contrastRatio(parseHex(teamInk(p, a))!, bg)).toBeGreaterThanOrEqual(4.5)
    }
    expect(hueOf(teamInk('#ba0c2f', '#a8adb4'))).toBe('r') // Ohio State stays scarlet, just lighter
    expect(teamInk('#e31837', '#ffb612')).not.toBe('#a5acaf')
  })
  it('flags dark or hueless primaries', () => {
    expect(isDarkTeamColor('#000000')).toBe(true)
    expect(isDarkTeamColor('#0a2343')).toBe(true)
    expect(isDarkTeamColor('#ba0c2f')).toBe(false)
    expect(isDarkTeamColor(undefined)).toBe(false)
  })
})
