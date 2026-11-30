import { describe, expect, it } from 'vitest'
import { liveBreak, liveClock, periodLabel, statusText, type HubGame } from './espn'
import { clockIsRed, tileClock } from './scoreTile'

const live = (sport: HubGame['sport'], period: number, clock: string, shortDetail: string): HubGame => ({ sport, id: '1', state: 'in', detail: shortDetail, shortDetail, period, clock, start: '2026-11-21T20:00Z', home: { id: 'h', abbr: 'H', score: 0 } as HubGame['home'], away: { id: 'a', abbr: 'A', score: 0 } as HubGame['away'] })

describe('live clock and period labels', () => {
  it('football: quarters, halftime, end of quarter, overtime', () => {
    expect(tileClock(live('cfb', 4, '9:55', '9:55 - 4th'))).toBe('9:55 4th')
    expect(liveClock(live('cfb', 4, '9:55', '9:55 - 4th'))).toBe('Q4 9:55')
    expect(tileClock(live('nfl', 2, '0:00', 'Halftime'))).toBe('Halftime')
    expect(tileClock(live('cfb', 3, '0:00', 'End of 3rd Quarter'))).toBe('End 3rd')
    expect(liveClock(live('cfb', 3, '0:00', 'End of 3rd Quarter'))).toBe('End 3rd')
    expect(tileClock(live('nfl', 5, '7:12', '7:12 - OT'))).toBe('7:12 OT')
    expect(tileClock(live('cfb', 5, '0:00', 'OT'))).toBe('OT')
    expect(liveClock(live('cfb', 6, '0:00', '2OT'))).toBe('2OT')
  })
  it('college basketball: halves, not quarters; end of the 2nd half is not halftime', () => {
    expect(tileClock(live('cbb', 1, '10:29', '10:29 - 1st Half'))).toBe('10:29 1st')
    expect(liveClock(live('cbb', 2, '5:47', '5:47 - 2nd Half'))).toBe('2nd half 5:47')
    expect(tileClock(live('cbb', 1, '0:00', 'Halftime'))).toBe('Halftime')
    expect(tileClock(live('cbb', 1, '0:00', 'End of 1st Half'))).toBe('Halftime')
    expect(tileClock(live('cbb', 2, '0:00', 'End of 2nd Half'))).toBe('End 2nd')
    expect(tileClock(live('cbb', 3, '3:10', '3:10 - OT'))).toBe('3:10 OT')
    expect(periodLabel('cbb', 4)).toBe('2OT')
  })
  it('NBA: quarters and overtimes', () => {
    expect(tileClock(live('nba', 3, '4:12', '4:12 - 3rd'))).toBe('4:12 3rd')
    expect(liveClock(live('nba', 3, '4:12', '4:12 - 3rd'))).toBe('Q3 4:12')
    expect(tileClock(live('nba', 4, '0:00', 'End of 4th Quarter'))).toBe('End 4th')
    expect(tileClock(live('nba', 6, '2:01', '2:01 - 2OT'))).toBe('2:01 2OT')
    expect(tileClock(live('nba', 2, '0:00', 'Halftime'))).toBe('Halftime')
  })
  it('breaks are never red and running clocks never read as breaks', () => {
    expect(liveBreak(live('nba', 3, '4:12', '4:12 - 3rd'))).toBeNull()
    expect(clockIsRed(live('cbb', 2, '0:00', 'End of 2nd Half'))).toBe(false)
    expect(clockIsRed(live('cbb', 2, '0:42', '0:42 - 2nd Half'))).toBe(true)
  })
  it('status text for a new period matches ESPN formats', () => {
    expect(statusText('cfb', 4, '15:00')).toBe('15:00 - 4th')
    expect(statusText('cbb', 2, '20:00')).toBe('20:00 - 2nd Half')
    expect(statusText('nfl', 5, '10:00')).toBe('10:00 - OT')
  })
})
