import { describe, expect, it } from 'vitest'
import goal from './__fixtures__/cfb-sdsu-bois-goal-401860925.json'
import td from './__fixtures__/cfb-utah-tcu-td-401856872.json'
import okst from './__fixtures__/cfb-okst-asu-live-401856870.json'
import { parseSummary, situationFromPlays, splitDownDistance, type Play } from './espn'
import { mergeFast } from './liveFeed'

describe('splitDownDistance (ESPN text only)', () => {
  it('goal to go, own and opponent spots, midfield', () => {
    expect(splitDownDistance('4th & Goal at SDSU 9')).toEqual({ down: '4th & Goal', spot: 'SDSU 9' })
    expect(splitDownDistance('1st & 10 at UTAH 9')).toEqual({ down: '1st & 10', spot: 'UTAH 9' })
    expect(splitDownDistance('2nd & 10 at ASU 25')).toEqual({ down: '2nd & 10', spot: 'ASU 25' })
    expect(splitDownDistance('3rd & 4 at 50')).toEqual({ down: '3rd & 4', spot: '50' })
    expect(splitDownDistance('4th & inches at TA&M 35')).toEqual({ down: '4th & inches', spot: 'TA&M 35' })
  })
  it('falls back to the short text, else nothing', () => {
    expect(splitDownDistance(undefined, '1st & Goal')).toEqual({ down: '1st & Goal', spot: '' })
    expect(splitDownDistance('', '')).toBeNull()
    expect(splitDownDistance(undefined, undefined)).toBeNull()
    expect(splitDownDistance('Kickoff', undefined)).toBeNull()
    expect(splitDownDistance('-1 & 0', undefined)).toBeNull()
  })
})

const P = (type: string, text: string, field?: { endDown?: string; endSide?: 'home' | 'away' }, extra: Partial<Play> = {}) =>
  ({ type, text, period: 2, scoring: false, field: field ? { from: 0, to: 0, kind: 'run', yards: 0, dir: 0, attackGoal: 100, touchdown: false, fieldGoal: false, firstDown: false, ...field } : undefined, ...extra }) as Play

describe('situationFromPlays', () => {
  it('uses the newest play end, passing over timeouts and 1st/3rd quarter breaks', () => {
    const run = P('Rush', 'X rush for 3 yards', { endDown: '2nd & Goal at SDSU 6', endSide: 'home' })
    expect(situationFromPlays([run])).toEqual({ downDistance: '2nd & Goal at SDSU 6', shortDownDistance: '2nd & Goal', possession: 'home' })
    expect(situationFromPlays([P('Timeout', 'Timeout Boise State, clock 05:20'), run])?.downDistance).toBe('2nd & Goal at SDSU 6')
    expect(situationFromPlays([P('End Period', 'End of 1st Quarter', undefined, { period: 1 }), run])?.downDistance).toBe('2nd & Goal at SDSU 6')
  })
  it('nothing after a score, a PAT, halftime, or a play with no end down', () => {
    const run = P('Rush', 'X rush', { endDown: '1st & 10 at UTAH 9', endSide: 'away' })
    expect(situationFromPlays([P('Passing Touchdown', 'TD', {}, { scoring: true }), run])).toBeNull()
    expect(situationFromPlays([P('Extra Point Good', 'PAT good'), run])).toBeNull()
    expect(situationFromPlays([P('End Period', 'End of 2nd Quarter', undefined, { period: 2 }), run])).toBeNull()
    expect(situationFromPlays([P('Rush', 'X rush', {}), run])).toBeNull()
    expect(situationFromPlays([])).toBeNull()
  })
  it('a kickoff with an end down counts (the next snap)', () => {
    expect(situationFromPlays([P('Kickoff', 'Y kickoff 65 yards for a touchback', { endDown: '1st & 10 at USU 25', endSide: 'away' })])?.downDistance).toBe('1st & 10 at USU 25')
  })
})

describe('game page header from real live ESPN summaries (no situation in the summary)', () => {
  it('SDSU @ BOIS: 4th & Goal at SDSU 9, Boise ball, red zone', () => {
    const d = parseSummary(goal, 'cfb')
    expect(d.game?.state).toBe('in')
    expect(d.game?.situation).toMatchObject({ downDistance: '4th & Goal at SDSU 9', shortDownDistance: '4th & Goal', possession: 'home', redZone: true })
    expect(d.drive?.ballX).toBe(91)
  })
  it('OKST @ ASU: 2nd & 10 at ASU 25', () => {
    const d = parseSummary(okst, 'cfb')
    expect(d.game?.situation?.downDistance).toBe('2nd & 10 at ASU 25')
  })
  it('UTAH @ TCU right after a touchdown: no down and distance (no stale spot)', () => {
    const d = parseSummary(td, 'cfb')
    expect(d.game?.situation?.downDistance).toBeUndefined()
  })
  it('a newer fast-lane touchdown clears the summary down; a newer snap replaces it', () => {
    const d = parseSummary(goal, 'cfb')
    const top = d.plays[0]
    const tdPlay = { ...top, id: 'x1', seq: top.seq + 1, type: 'Passing Touchdown', text: 'pass for 9 yards TOUCHDOWN', scoring: true }
    expect(mergeFast(d, [tdPlay]).game?.situation?.downDistance).toBeUndefined()
    const snap = { ...top, id: 'x2', seq: top.seq + 1, type: 'Rush', text: 'rush for 2 yards', field: { ...top.field!, endDown: '1st & 10 at SDSU 30', endSide: 'away' as const } }
    expect(mergeFast(d, [snap]).game?.situation).toMatchObject({ downDistance: '1st & 10 at SDSU 30', possession: 'away' })
  })
})
