import { afterEach, describe, expect, test } from 'vitest'
import { inferLogoSport, sizedLogo, teamLogo } from './logos'
import { registerCbbTeams } from './data/nbaTeams'

const orig = globalThis.location

afterEach(() => {
  Object.defineProperty(globalThis, 'location', { configurable: true, value: orig })
})

function hash(h: string) {
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { ...orig, hash: h, href: 'http://127.0.0.1/' + h } })
}

describe('teamLogo is sport-scoped', () => {
  test('CFB MIA is the Hurricanes, never the Heat or the Dolphins', () => {
    const url = teamLogo('MIA', 'cfb')!
    expect(url).toMatch(/ncaa\/500\/2390/)
    expect(url).not.toMatch(/\/nba\//)
    expect(url).not.toMatch(/\/nfl\//)
    expect(teamLogo('MIA', 'nba')).toMatch(/nba\/500\/mia/i)
    expect(teamLogo('MIA', 'nfl')).toMatch(/nfl\/500\/mia/i)
    expect(teamLogo('MIA', 'cbb')).toMatch(/ncaa\/500\/2390/)
  })

  test('college abbreviations that collide with nothing still get an NCAA logo', () => {
    for (const [abbr, id] of [['KU', '2305'], ['OSU', '194'], ['VAN', '238'], ['BC', '103'], ['FRES', '278'], ['COLO', '38']] as const) {
      const url = teamLogo(abbr, 'cfb')!
      expect(url, abbr).toMatch(new RegExp(`ncaa/500/${id}`))
      expect(url, abbr).not.toMatch(/\/nba\/|\/nfl\//)
    }
  })

  test('explicit game logo and ESPN team id win over the abbreviation', () => {
    const fromLogo = teamLogo('MIA', 'cfb', { logo: 'https://a.espncdn.com/i/teamlogos/ncaa/500/2390.png' })!
    expect(fromLogo).toMatch(/ncaa\/500\/2390/)
    const fromId = teamLogo('MIA', 'cfb', { id: '2390' })!
    expect(fromId).toMatch(/ncaa\/500\/2390/)
    // A wrong abbr must not drag a college id onto a pro path
    const byId = teamLogo('ZZZ', 'cfb', { id: '103' })!
    expect(byId).toMatch(/ncaa\/500\/103/)
  })

  test('college with no catalog match does not fall through to a pro logo', () => {
    expect(teamLogo('ZZQ', 'cfb')).toBeUndefined()
    expect(teamLogo('ZZQ', 'cbb')).toBeUndefined()
    expect(teamLogo('', 'nba')).toBeUndefined()
  })

  test('inferLogoSport uses the hash route so #/cfb never defaults to NBA', () => {
    hash('#/cfb/research?view=edges')
    expect(inferLogoSport()).toBe('cfb')
    const url = teamLogo('MIA')!
    expect(url).toMatch(/ncaa\/500\/2390/)
    expect(url).not.toMatch(/\/nba\/|\/nfl\//)
    hash('#/nfl/research')
    expect(teamLogo('MIA')!).toMatch(/nfl\/500\/mia/i)
    hash('#/nba')
    expect(teamLogo('MIA')!).toMatch(/nba\/500\/mia/i)
    hash('#/cbb/research')
    expect(teamLogo('KU')!).toMatch(/ncaa\/500\/2305/)
  })
})

test('sizedLogo runs ESPN team logos through the combiner and leaves other hosts alone', () => {
  const out = sizedLogo('https://a.espncdn.com/i/teamlogos/ncaa/500/2390.png', 48)
  expect(out).toContain('combiner')
  expect(out).toContain('ncaa/500/2390.png')
  expect(out).toContain('w=48')
  expect(sizedLogo('https://example.com/x.png')).toBe('https://example.com/x.png')
})

test('CBB logos can come from slate-registered teamInfo when the baked catalog omits a school', () => {
  registerCbbTeams([{ espnId: '88', abbr: 'USI', name: 'Southern Indiana Screaming Eagles', city: 'Southern Indiana', nick: 'Screaming Eagles', color: '#3d3d3b' }])
  const url = teamLogo('USI', 'cbb')!
  expect(url).toMatch(/ncaa\/500\/88/)
  expect(url).not.toMatch(/\/nba\/|\/nfl\//)
})
