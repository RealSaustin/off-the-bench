import { describe, expect, it } from 'vitest'
import { scoreboardUrl } from './espn'
import { dateParam, daysBetween, hoopsSeasonStart, nflSeasonYear, nflWeekLabel, nflWeekQuery, nflWeeks, parseDateParam, parseWeekParam, shiftYmd, weekParam } from './scoreParams'

const TODAY = '20261104'
describe('date params', () => {
  it('writes ?date= for any day but today', () => {
    expect(dateParam('20261103', TODAY)).toBe('2026-11-03')
    expect(dateParam(TODAY, TODAY)).toBeNull()
  })
  it('reads ?date= with or without dashes and falls back to today on junk', () => {
    expect(parseDateParam('2026-11-03', TODAY)).toBe('20261103')
    expect(parseDateParam('20250214', TODAY)).toBe('20250214')
    expect(parseDateParam(null, TODAY)).toBe(TODAY)
    expect(parseDateParam('2026-02-30', TODAY)).toBe(TODAY)
    expect(parseDateParam('yesterday', TODAY)).toBe(TODAY)
  })
  it('round trips through the URL', () => {
    for (const d of ['20261001', '20260101', '20261231']) expect(parseDateParam(dateParam(d, TODAY), TODAY)).toBe(d)
  })
  it('shifts days across months, years and DST', () => {
    expect(shiftYmd('20261101', -1)).toBe('20261031')
    expect(shiftYmd('20261231', 1)).toBe('20270101')
    expect(shiftYmd('20260308', 1)).toBe('20260309')
    expect(shiftYmd(TODAY, -30)).toBe('20261005')
    expect(daysBetween('20261005', TODAY)).toBe(30)
    expect(daysBetween('20261031', '20261102')).toBe(2)
  })
  it('finds the season start for the calendar', () => {
    expect(hoopsSeasonStart(TODAY)).toBe('20261001')
    expect(hoopsSeasonStart('20270312')).toBe('20261001')
    expect(nflSeasonYear('20270115')).toBe(2026)
    expect(nflSeasonYear(TODAY)).toBe(2026)
  })
  it('builds the ESPN day query for basketball', () => {
    expect(scoreboardUrl('nba', '20261103')).toBe('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=20261103')
    expect(scoreboardUrl('cbb', '20261103')).toContain('?dates=20261103&groups=50&limit=400')
  })
})

describe('NFL week params', () => {
  it('writes short ?week= values for this season and the season for others', () => {
    expect(weekParam({ year: 2026, type: 2, week: 9 }, 2026)).toBe('9')
    expect(weekParam({ year: 2026, type: 3, week: 1 }, 2026)).toBe('post1')
    expect(weekParam({ year: 2025, type: 2, week: 17 }, 2026)).toBe('2025-17')
    expect(weekParam({ year: 2025, type: 3, week: 5 }, 2026)).toBe('2025-post5')
  })
  it('reads them back and rejects weeks that do not exist', () => {
    expect(parseWeekParam('9', 2026)).toEqual({ year: 2026, type: 2, week: 9 })
    expect(parseWeekParam('2025-post5', 2026)).toEqual({ year: 2025, type: 3, week: 5 })
    expect(parseWeekParam('POST2', 2026)).toEqual({ year: 2026, type: 3, week: 2 })
    for (const bad of ['19', '0', 'post6', 'abc', '', null, '1999-3']) expect(parseWeekParam(bad, 2026)).toBeNull()
    for (const w of nflWeeks(2025)) expect(parseWeekParam(weekParam(w, 2026), 2026)).toEqual(w)
  })
  it('lists 18 weeks then the playoff rounds, without the Pro Bowl', () => {
    const ws = nflWeeks(2026)
    expect(ws).toHaveLength(22)
    expect(ws.slice(18).map(nflWeekLabel)).toEqual(['Wild Card', 'Divisional', 'Conf. Champ', 'Super Bowl'])
  })
  it('builds the ESPN week query with the season year and type', () => {
    expect(nflWeekQuery({ year: 2025, type: 3, week: 2 })).toBe('dates=2025&seasontype=3&week=2')
    expect(scoreboardUrl('nfl', undefined, { year: 2026, type: 2, week: 8 })).toBe('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=2026&seasontype=2&week=8')
    expect(scoreboardUrl('nfl', '20261101')).toContain('?dates=20261101')
  })
})
