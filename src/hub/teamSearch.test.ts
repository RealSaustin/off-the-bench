import { describe, expect, it } from 'vitest'
import { foldQuery, lookupAndMatch, matchesPlayerOrTeam, sportOf, teamByAbbrSport, teamByIdSport, teamMatches, teamOptionLabel, teamTerms } from './teamSearch'

describe('sportOf', () => {
  it('maps the four sport labels', () => {
    expect(sportOf('NBA')).toBe('nba')
    expect(sportOf('NFL')).toBe('nfl')
    expect(sportOf('CBB')).toBe('cbb')
    expect(sportOf('CFB')).toBe('cfb')
    expect(sportOf('College Basketball')).toBe('cbb')
  })
})

describe('NFL Tampa Bay', () => {
  const tb = teamByAbbrSport('TB', 'nfl')!
  it('is in the ESPN baked list as Tampa Bay Buccaneers', () => {
    expect(tb.name).toBe('Tampa Bay Buccaneers')
    expect(tb.short).toBe('Buccaneers')
  })
  it('matches abbreviation, location, nickname, full name and Bucs, case-insensitive', () => {
    for (const q of ['TB', 'tb', 'Tampa', 'tampa bay', 'Tampa Bay', 'Buccaneers', 'bucs', 'Bucs', 'Tampa Bay Buccaneers']) {
      expect(teamMatches(q, tb, 'nfl'), q).toBe(true)
    }
  })
  it('does not match a different team', () => {
    expect(teamMatches('Dallas', tb, 'nfl')).toBe(false)
    expect(teamMatches('Patriots', tb, 'nfl')).toBe(false)
  })
})

describe('other sports from ESPN metadata', () => {
  it('NBA: Lakers by city, nick, abbr', () => {
    const t = teamByAbbrSport('LAL', 'nba')!
    expect(teamMatches('Lakers', t, 'nba')).toBe(true)
    expect(teamMatches('Los Angeles', t, 'nba')).toBe(true)
    expect(teamMatches('LAL', t, 'nba')).toBe(true)
  })
  it('NBA: Sixers / 76ers alias', () => {
    const t = teamByAbbrSport('PHI', 'nba')!
    expect(teamMatches('Sixers', t, 'nba')).toBe(true)
    expect(teamMatches('76ers', t, 'nba')).toBe(true)
    expect(teamMatches('Philadelphia', t, 'nba')).toBe(true)
  })
  it('CBB: San José is accent-insensitive', () => {
    const t = teamByAbbrSport('SJSU', 'cbb')!
    expect(t.name).toMatch(/José/)
    expect(teamMatches('San Jose', t, 'cbb')).toBe(true)
    expect(teamMatches('san josé', t, 'cbb')).toBe(true)
    expect(teamMatches('Spartans', t, 'cbb')).toBe(true)
  })
  it('CFB: Alabama and Bama', () => {
    const t = teamByAbbrSport('ALA', 'cfb')!
    expect(teamMatches('Alabama', t, 'cfb')).toBe(true)
    expect(teamMatches('Crimson Tide', t, 'cfb')).toBe(true)
    expect(teamMatches('Bama', t, 'cfb')).toBe(true)
    expect(teamMatches('Tide', t, 'cfb')).toBe(true)
  })
})

describe('matchesPlayerOrTeam', () => {
  const evan = { name: 'Mike Evans', team: 'TB', opp: 'NO' }
  it('matches the player name', () => {
    expect(matchesPlayerOrTeam('Evans', evan, 'nfl')).toBe(true)
    expect(matchesPlayerOrTeam('mike ev', evan, 'nfl')).toBe(true)
  })
  it('matches his team by Tampa / Bucs / TB', () => {
    expect(matchesPlayerOrTeam('Tampa', evan, 'nfl')).toBe(true)
    expect(matchesPlayerOrTeam('Bucs', evan, 'nfl')).toBe(true)
    expect(matchesPlayerOrTeam('TB', evan, 'nfl')).toBe(true)
  })
  it("matches the opponent's team", () => {
    expect(matchesPlayerOrTeam('Saints', evan, 'nfl')).toBe(true)
    expect(matchesPlayerOrTeam('New Orleans', evan, 'nfl')).toBe(true)
    expect(matchesPlayerOrTeam('NO', evan, 'nfl')).toBe(true)
  })
  it('does not match an unrelated query', () => {
    expect(matchesPlayerOrTeam('Mahomes', evan, 'nfl')).toBe(false)
    expect(matchesPlayerOrTeam('Kansas City', evan, 'nfl')).toBe(false)
  })
  it('empty query matches everyone', () => {
    expect(matchesPlayerOrTeam('', evan, 'nfl')).toBe(true)
    expect(matchesPlayerOrTeam('  ', evan, 'nfl')).toBe(true)
  })
})

describe('lookupAndMatch and labels', () => {
  it('looks up by abbr and still works with a fallback only', () => {
    expect(lookupAndMatch('Tampa', 'TB', 'nfl')).toBe(true)
    expect(lookupAndMatch('Cowboys', 'DAL', 'nfl')).toBe(true)
    expect(lookupAndMatch('Tampa', 'DAL', 'nfl')).toBe(false)
    expect(lookupAndMatch('Metros', 'XYZ', 'nfl', { abbr: 'XYZ', name: 'Ciudad de México Metros', short: 'Metros' })).toBe(true)
    expect(lookupAndMatch('Mexico', 'XYZ', 'nfl', { abbr: 'XYZ', name: 'Ciudad de México Metros', short: 'Metros' })).toBe(true)
  })
  it('builds a readable option label', () => {
    expect(teamOptionLabel('TB', 'nfl')).toBe('Tampa Bay Buccaneers (TB)')
    expect(teamOptionLabel('ZZZ', 'nfl')).toBe('ZZZ')
  })
})

describe('foldQuery', () => {
  it('strips accents and case', () => {
    expect(foldQuery('  San José  ')).toBe('san jose')
    expect(foldQuery('MONTRÉAL')).toBe('montreal')
  })
})

describe('teamTerms includes location and nick', () => {
  it('splits Tampa Bay out of the full name', () => {
    const terms = teamTerms(teamByAbbrSport('TB', 'nfl')!, 'nfl').map(t => foldQuery(t))
    expect(terms.some(t => t.includes('tampa bay'))).toBe(true)
    expect(terms).toContain('bucs')
  })
})

describe('teamByIdSport', () => {
  it('is scoped to a sport, so college ids never return a pro team', () => {
    const canes = teamByIdSport('2390', 'cfb')!
    expect(canes.abbr).toBe('MIA')
    expect(canes.name).toMatch(/Hurricanes/)
    expect(canes.logo).toMatch(/ncaa\/500\/2390/)
    expect(teamByIdSport('2390', 'nfl')).toBeUndefined()
    expect(teamByIdSport('14', 'nba')?.name).toMatch(/Heat/)
    expect(teamByIdSport('15', 'nfl')?.name).toMatch(/Dolphins/)
    expect(teamByAbbrSport('MIA', 'cfb')?.id).toBe('2390')
    expect(teamByAbbrSport('MIA', 'nba')?.id).toBe('14')
    expect(teamByAbbrSport('MIA', 'nfl')?.id).toBe('15')
  })
})
