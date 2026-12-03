import { describe, expect, it } from 'vitest'
import { buildPropSplits, defenseBuckets, groupPropSplits, type SplitGame } from './propSplits'

function g(partial: Partial<SplitGame> & { value: number; date: number }): SplitGame {
  return { home: true, opp: 'BOS', season: 2027, ...partial }
}

/** 10 dates: Nov 1 (Sun) then daily through Nov 10. */
const D = (day: number) => 20261100 + day

describe('defenseBuckets', () => {
  it('returns null when too few teams or too few observations', () => {
    expect(defenseBuckets([])).toBeNull()
    const few = Array.from({ length: 15 }, (_, i) =>
      Array.from({ length: 10 }, () => ({ opp: `T${i}`, value: 10 + i })),
    ).flat()
    expect(defenseBuckets(few)).toBeNull()
    const thin = Array.from({ length: 25 }, (_, i) =>
      Array.from({ length: 3 }, () => ({ opp: `T${i}`, value: 10 })),
    ).flat()
    expect(defenseBuckets(thin)).toBeNull()
  })

  it('ranks lowest allowed as top-10 (best defense) and highest as bottom-10', () => {
    const allowed: { opp: string; value: number }[] = []
    for (let i = 0; i < 30; i++) {
      const opp = `T${String(i).padStart(2, '0')}`
      for (let k = 0; k < 8; k++) allowed.push({ opp, value: i }) // T00 allows 0, T29 allows 29
    }
    const b = defenseBuckets(allowed)
    expect(b).not.toBeNull()
    expect(b!.top10).toEqual(Array.from({ length: 10 }, (_, i) => `T${String(i).padStart(2, '0')}`))
    expect(b!.bottom10).toEqual(Array.from({ length: 10 }, (_, i) => `T${String(20 + i).padStart(2, '0')}`))
    expect(new Set([...b!.top10, ...b!.bottom10]).size).toBe(20)
  })

  it('does not invent a team that was never observed', () => {
    const allowed: { opp: string; value: number }[] = []
    for (let i = 0; i < 22; i++) {
      for (let k = 0; k < 8; k++) allowed.push({ opp: `T${i}`, value: 10 })
    }
    const b = defenseBuckets(allowed)!
    expect(b.top10.includes('ZZZ')).toBe(false)
    expect(b.bottom10.includes('ZZZ')).toBe(false)
  })
})

describe('buildPropSplits', () => {
  const games: SplitGame[] = [
    g({ value: 4, date: D(1), opp: 'HOU', home: true, season: 2027 }),
    g({ value: 1, date: D(2), opp: 'BOS', home: false, season: 2027 }), // B2B after D(1)
    g({ value: 3, date: D(4), opp: 'HOU', home: false, season: 2027 }), // 1 day rest (D2 -> D4)
    g({ value: 2, date: D(8), opp: 'NYK', home: true, season: 2027 }), // 3 days rest
    g({ value: 5, date: D(9), opp: 'HOU', home: true, season: 2026 }), // last season, B2B if same team? different season but dates consecutive to nothing in 2026
    // D(9) 2026 is before D(1) 2027 chronologically? 20261109 vs 20261101 — D(9) 2026 is 20261109, D(1) is 20261101.
    // Let's use clear dates: last season games in 2025.
  ]

  it('hides splits with zero games and never fabricates vs-opponent', () => {
    const splits = buildPropSplits(
      [g({ value: 3, date: D(5), opp: 'BOS', home: true, season: 2027 })],
      { line: 2.5, side: 'over', opp: 'LAL', home: true, restDays: 2, curSeason: 2027 },
    )
    expect(splits.find(s => s.id === 'opp')).toBeUndefined()
    expect(splits.find(s => s.id === 'away')).toBeUndefined()
    expect(splits.find(s => s.id === 'b2b')).toBeUndefined()
    expect(splits.find(s => s.id === 'home')?.n).toBe(1)
    expect(splits.find(s => s.id === 'l5')?.n).toBe(1)
    expect(splits.find(s => s.id === 'dtop')).toBeUndefined()
    expect(splits.find(s => s.id === 'dbot')).toBeUndefined()
  })

  it('counts vs-opponent hits and average, and marks it as applying', () => {
    const rows: SplitGame[] = [
      g({ value: 4, date: D(1), opp: 'HOU', home: true, season: 2027 }),
      g({ value: 1, date: D(3), opp: 'HOU', home: false, season: 2027 }),
      g({ value: 3, date: D(5), opp: 'HOU', home: true, season: 2026 }),
      g({ value: 2, date: D(7), opp: 'BOS', home: true, season: 2027 }),
    ]
    const splits = buildPropSplits(rows, { line: 2.5, side: 'over', opp: 'HOU', home: true, restDays: 1, curSeason: 2027 })
    const vs = splits.find(s => s.id === 'opp')!
    expect(vs.label).toBe('vs HOU')
    expect(vs.hits).toBe(2) // 4 and 3 over 2.5; 1 is under
    expect(vs.n).toBe(3)
    expect(vs.avg).toBeCloseTo((4 + 1 + 3) / 3)
    expect(vs.applies).toBe(true)
  })

  it('splits home and away and highlights the upcoming venue', () => {
    const rows: SplitGame[] = [
      g({ value: 4, date: D(1), opp: 'HOU', home: true, season: 2027 }),
      g({ value: 1, date: D(3), opp: 'BOS', home: false, season: 2027 }),
      g({ value: 6, date: D(5), opp: 'NYK', home: false, season: 2027 }),
    ]
    const splits = buildPropSplits(rows, { line: 2.5, side: 'over', opp: 'BOS', home: false, restDays: 2, curSeason: 2027 })
    expect(splits.find(s => s.id === 'home')?.n).toBe(1)
    expect(splits.find(s => s.id === 'home')?.applies).toBe(false)
    expect(splits.find(s => s.id === 'away')?.n).toBe(2)
    expect(splits.find(s => s.id === 'away')?.hits).toBe(1)
    expect(splits.find(s => s.id === 'away')?.applies).toBe(true)
  })

  it('buckets rest: back-to-back (0 days off), 1 day, 2+', () => {
    // Player games: Nov 1, Nov 2 (B2B), Nov 4 (1 day off), Nov 8 (3 days off)
    const rows: SplitGame[] = [
      g({ value: 5, date: D(1), opp: 'A', season: 2027 }),
      g({ value: 1, date: D(2), opp: 'B', season: 2027 }),
      g({ value: 4, date: D(4), opp: 'C', season: 2027 }),
      g({ value: 3, date: D(8), opp: 'D', season: 2027 }),
    ]
    const splits = buildPropSplits(rows, { line: 2.5, side: 'over', home: true, restDays: 0, curSeason: 2027 })
    const b2b = splits.find(s => s.id === 'b2b')!
    const r1 = splits.find(s => s.id === 'r1')!
    const r2 = splits.find(s => s.id === 'r2')!
    // First game has no previous → left out of rest splits (restBefore returns null)
    expect(b2b.n).toBe(1)
    expect(b2b.values).toEqual([1])
    expect(b2b.applies).toBe(true)
    expect(r1.n).toBe(1)
    expect(r1.values).toEqual([4])
    expect(r1.applies).toBe(false)
    expect(r2.n).toBe(1)
    expect(r2.values).toEqual([3])
  })

  it('uses team dates so a DNP between games still counts as rest correctly', () => {
    // Player played Nov 1 and Nov 3; team also played Nov 2, so Nov 3 is a B2B for the team.
    const rows: SplitGame[] = [
      g({ value: 4, date: D(1), opp: 'A', season: 2027 }),
      g({ value: 2, date: D(3), opp: 'C', season: 2027 }),
    ]
    const withoutTeam = buildPropSplits(rows, { line: 1.5, side: 'over', curSeason: 2027, restDays: 0 })
    // Without team dates, Nov 1 → Nov 3 is 1 day rest
    expect(withoutTeam.find(s => s.id === 'r1')?.n).toBe(1)
    expect(withoutTeam.find(s => s.id === 'b2b')).toBeUndefined()

    const withTeam = buildPropSplits(rows, { line: 1.5, side: 'over', curSeason: 2027, restDays: 0, teamDates: [D(1), D(2), D(3)] })
    expect(withTeam.find(s => s.id === 'b2b')?.n).toBe(1)
    expect(withTeam.find(s => s.id === 'r1')).toBeUndefined()
  })

  it('shows last 5, last 10 and season from real values, without highlighting windows', () => {
    const rows: SplitGame[] = Array.from({ length: 12 }, (_, i) =>
      g({ value: i + 1, date: D(i + 1), opp: 'X', season: i < 2 ? 2026 : 2027 }),
    )
    const splits = buildPropSplits(rows, { line: 6.5, side: 'over', curSeason: 2027 })
    expect(splits.find(s => s.id === 'l5')?.n).toBe(5)
    expect(splits.find(s => s.id === 'l5')?.values).toEqual([12, 11, 10, 9, 8])
    expect(splits.find(s => s.id === 'l5')?.hits).toBe(5)
    expect(splits.find(s => s.id === 'l5')?.applies).toBe(false)
    expect(splits.find(s => s.id === 'l10')?.n).toBe(10)
    expect(splits.find(s => s.id === 'season')?.n).toBe(10) // 12 - 2 previous season
    expect(splits.find(s => s.id === 'season')?.applies).toBe(false)
  })

  it('under side counts games below the line; a push is in n but not a hit', () => {
    const rows: SplitGame[] = [
      g({ value: 3, date: D(1), season: 2027 }),
      g({ value: 2, date: D(3), season: 2027 }),
      g({ value: 4, date: D(5), season: 2027 }),
    ]
    const splits = buildPropSplits(rows, { line: 3, side: 'under', curSeason: 2027 })
    const season = splits.find(s => s.id === 'season')!
    expect(season.hits).toBe(1)
    expect(season.n).toBe(3)
  })

  it('defense splits use buckets and highlight the upcoming opponent’s bucket; skipped when absent', () => {
    const rows: SplitGame[] = [
      g({ value: 1, date: D(1), opp: 'HARD', season: 2027 }),
      g({ value: 5, date: D(3), opp: 'SOFT', season: 2027 }),
      g({ value: 2, date: D(5), opp: 'MID', season: 2027 }),
    ]
    const none = buildPropSplits(rows, { line: 2.5, side: 'over', opp: 'SOFT', curSeason: 2027 })
    expect(none.find(s => s.group === 'Defense')).toBeUndefined()

    const buckets = {
      top10: ['HARD', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10'],
      bottom10: ['SOFT', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10'],
    }
    const splits = buildPropSplits(rows, { line: 2.5, side: 'over', opp: 'SOFT', home: true, curSeason: 2027, defBuckets: buckets })
    const top = splits.find(s => s.id === 'dtop')!
    const bot = splits.find(s => s.id === 'dbot')!
    expect(top.n).toBe(1)
    expect(top.values).toEqual([1])
    expect(top.applies).toBe(false)
    expect(bot.n).toBe(1)
    expect(bot.values).toEqual([5])
    expect(bot.hits).toBe(1)
    expect(bot.applies).toBe(true)
    // MID is in neither bucket — not fabricated into a third row
    expect(splits.filter(s => s.group === 'Defense').length).toBe(2)
  })

  it('groups in Matchup, Venue, Rest, Defense, Recent order', () => {
    const rows: SplitGame[] = [
      g({ value: 4, date: D(1), opp: 'HOU', home: true, season: 2027 }),
      g({ value: 1, date: D(2), opp: 'BOS', home: false, season: 2027 }),
    ]
    const splits = buildPropSplits(rows, {
      line: 2.5, side: 'over', opp: 'HOU', home: true, restDays: 1, curSeason: 2027,
      defBuckets: { top10: ['BOS', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'], bottom10: ['HOU', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R'] },
    })
    expect(groupPropSplits(splits).map(g => g.group)).toEqual(['Matchup', 'Venue', 'Rest', 'Defense', 'Recent'])
  })
})

describe('football splits', () => {
  const games = [20261101, 20261102, 20261109].map((date, i) => ({ value: 50 + i * 10, home: i % 2 === 0, opp: 'DEN', date, season: 2026 }))
  it('has no rest group (no Back-to-back) on football pages', () => {
    const s = buildPropSplits(games, { line: 55.5, side: 'over', curSeason: 2026, restDays: 6, football: true })
    expect(s.some(x => x.group === 'Rest')).toBe(false)
    expect(s.some(x => x.label === 'Back-to-back')).toBe(false)
  })
  it('keeps the rest group for basketball', () => {
    const s = buildPropSplits(games, { line: 55.5, side: 'over', curSeason: 2026, restDays: 0 })
    expect(s.some(x => x.label === 'Back-to-back')).toBe(true)
  })
})
