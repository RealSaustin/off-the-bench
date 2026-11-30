import { describe, expect, it } from 'vitest'
import { parseScoreboard, type HubGame } from './espn'
import nflSb from './__fixtures__/nfl-scoreboard.json'
import { isLiveRedZone, possessionSide, situationRedZone, yardsToGoal } from './redZone'

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
const HOME = '33', AWAY = '24'
const ref = (id: string) => ({ $ref: `http://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/2026/teams/${id}?lang=en&region=us` })
const ctx = { possession: 'home' as const, homeAbbr: 'BAL', awayAbbr: 'LAC' }

function liveNfl(sit: Record<string, unknown>, possession: unknown = HOME): any {
  const j = clone(nflSb) as any
  const e = j.events[0], c = e.competitions[0]
  const home = c.competitors.find((x: any) => x.homeAway === 'home')
  const away = c.competitors.find((x: any) => x.homeAway === 'away')
  home.team.id = HOME
  away.team.id = AWAY
  home.team.abbreviation = 'BAL'
  away.team.abbreviation = 'LAC'
  e.status = { clock: 421, displayClock: '7:01', period: 3, type: { state: 'in', detail: '7:01 - 3rd Quarter', shortDetail: '7:01 - 3rd' } }
  c.situation = { possession, ...sit }
  return j
}

describe('possessionSide', () => {
  it('reads a string id, { id }, and a core-API $ref for either team', () => {
    expect(possessionSide(HOME, HOME, AWAY)).toBe('home')
    expect(possessionSide(AWAY, HOME, AWAY)).toBe('away')
    expect(possessionSide({ id: AWAY }, HOME, AWAY)).toBe('away')
    expect(possessionSide(ref(HOME), HOME, AWAY)).toBe('home')
    expect(possessionSide(ref(AWAY), HOME, AWAY)).toBe('away')
  })
  it('keeps an already-normalized side and stays quiet on junk', () => {
    expect(possessionSide('away', HOME, AWAY)).toBe('away')
    expect(possessionSide({ foo: 1 }, HOME, AWAY)).toBeUndefined()
    expect(possessionSide('', HOME, AWAY)).toBeUndefined()
    expect(possessionSide(undefined, HOME, AWAY)).toBeUndefined()
  })
})

describe('situationRedZone', () => {
  it('trusts ESPN isRedZone when it is true', () => {
    expect(situationRedZone({ isRedZone: true })).toBe(true)
    expect(situationRedZone({ redZone: true })).toBe(true)
  })
  it('uses yardsToEndzone when present', () => {
    expect(situationRedZone({ yardsToEndzone: 8 })).toBe(true)
    expect(situationRedZone({ yardsToEndzone: 20 })).toBe(true)
    expect(situationRedZone({ yardsToEndzone: 21 })).toBe(false)
  })
  it('reads down and distance at the opponent 20 or inside, including the $ref possession side', () => {
    expect(situationRedZone({ downDistanceText: '3rd & 3 at LAC 12' }, ctx)).toBe(true)
    expect(situationRedZone({ downDistanceText: '1st & Goal at LAC 20' }, ctx)).toBe(true)
    expect(situationRedZone({ downDistanceText: '2nd & 4 at LAC 21' }, ctx)).toBe(false)
    expect(situationRedZone({ downDistanceText: '3rd & 3 at BAL 12' }, ctx)).toBe(false)
    expect(situationRedZone(
      { downDistanceText: '1st & 10 at BAL 8' },
      { possession: 'away', homeAbbr: 'BAL', awayAbbr: 'LAC' },
    )).toBe(true)
  })
  it('does not guess from a bare yardLine number', () => {
    expect(situationRedZone({ yardLine: 12, isRedZone: false }, ctx)).toBe(false)
  })
})

describe('isLiveRedZone', () => {
  const base: HubGame = {
    sport: 'nfl', id: '1', state: 'in', detail: '', shortDetail: '', period: 3, clock: '7:01', start: '',
    home: { id: HOME, abbr: 'BAL', name: 'Ravens', short: 'Ravens', score: 17 },
    away: { id: AWAY, abbr: 'LAC', name: 'Chargers', short: 'Chargers', score: 14 },
    situation: { downDistance: '3rd & 3 at LAC 12', possession: 'home', redZone: true },
  }
  it('shows only for a live NFL or CFB game with a situation', () => {
    expect(isLiveRedZone(base)).toBe(true)
    expect(isLiveRedZone({ ...base, sport: 'cfb' })).toBe(true)
    expect(isLiveRedZone({ ...base, sport: 'nba' })).toBe(false)
    expect(isLiveRedZone({ ...base, state: 'pre' })).toBe(false)
    expect(isLiveRedZone({ ...base, state: 'post' })).toBe(false)
    expect(isLiveRedZone({ ...base, situation: undefined })).toBe(false)
  })
  it('can recover the side from a $ref possession on the game object', () => {
    expect(isLiveRedZone({
      ...base,
      situation: { downDistanceText: '3rd & 3 at LAC 12', possession: ref(HOME) },
    })).toBe(true)
  })
})

describe('parseScoreboard red zone', () => {
  it('reads isRedZone and a string possession id', () => {
    const [g] = parseScoreboard(liveNfl({ downDistanceText: '3rd & 7 at LAC 18', isRedZone: true }, HOME), 'nfl')
    expect(g.situation).toMatchObject({ possession: 'home', redZone: true, downDistance: '3rd & 7 at LAC 18' })
    expect(isLiveRedZone(g)).toBe(true)
  })
  it('resolves a core-API $ref possession to the away side', () => {
    const [g] = parseScoreboard(liveNfl({ downDistanceText: '1st & Goal at BAL 6', isRedZone: true }, ref(AWAY)), 'nfl')
    expect(g.situation?.possession).toBe('away')
    expect(g.situation?.redZone).toBe(true)
    expect(isLiveRedZone(g)).toBe(true)
  })
  it('marks red zone from down and distance at the opponent 20 when isRedZone is omitted', () => {
    const [g] = parseScoreboard(liveNfl({ downDistanceText: '2nd & 5 at LAC 20', shortDownDistanceText: '2nd & 5' }, ref(HOME)), 'nfl')
    expect(g.situation?.possession).toBe('home')
    expect(g.situation?.redZone).toBe(true)
    expect(isLiveRedZone(g)).toBe(true)
  })
  it('does not mark own territory, a missing situation, or a game that is not live', () => {
    const [own] = parseScoreboard(liveNfl({ downDistanceText: '1st & 10 at BAL 18', isRedZone: false }, HOME), 'nfl')
    expect(own.situation?.redZone).toBeUndefined()
    expect(isLiveRedZone(own)).toBe(false)
    const j = liveNfl({ downDistanceText: '3rd & 3 at LAC 8', isRedZone: true }, HOME)
    j.events[0].status.type.state = 'post'
    const [done] = parseScoreboard(j, 'nfl')
    expect(done.situation).toBeUndefined()
    expect(isLiveRedZone(done)).toBe(false)
  })
  it('does not invent a red zone from yardLine alone', () => {
    const [g] = parseScoreboard(liveNfl({ yardLine: 8, isRedZone: false }, HOME), 'nfl')
    expect(g.situation?.redZone).toBeUndefined()
    expect(yardsToGoal(g.situation, { possession: 'home', homeAbbr: 'BAL', awayAbbr: 'LAC' })).toBeNull()
  })
})
