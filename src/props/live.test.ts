import { describe, expect, it } from 'vitest'
import { liveGameOf, liveStatus, liveValue } from './live'
import type { GameDetail, HubGame } from '../hub/espn'

const hg = (o: Partial<HubGame>): HubGame => ({ sport: 'nba', id: '1', state: 'in', detail: '', shortDetail: '', period: 3, clock: '5:12', start: '', home: { id: 'h', abbr: 'H', name: 'H', short: 'H', score: 0 }, away: { id: 'a', abbr: 'A', name: 'A', short: 'A', score: 0 }, ...o })
const ath = (id: string, stats: string[], dnp = false) => ({ id, name: id, short: id, starter: true, active: false, dnp, stats })
describe('live box values', () => {
  it('reads basketball markets from the box labels', () => {
    const d = { game: hg({}), box: [{ side: 'home', abbr: 'H', groups: [{ name: '', labels: ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'AST', 'TO', 'STL', 'BLK'], athletes: [ath('p', ['30', '18', '7-15', '2-5', '2-2', '6', '4', '1', '2', '0']), ath('q', [], true)] }], totals: [] }] } as unknown as GameDetail
    const g = liveGameOf(d, true)!
    expect(liveValue(g, 'p', 'pts', true)).toEqual({ v: 18 })
    expect(liveValue(g, 'p', 'pra', true)).toEqual({ v: 28 })
    expect(liveValue(g, 'p', '3pm', true)).toEqual({ v: 2 })
    expect(liveValue(g, 'q', 'pts', true)).toEqual({ v: 0 })
    expect(liveValue({ ...g, state: 'post' }, 'q', 'pts', true)).toEqual({ v: 0, dnp: true })
    expect(g.status).toBe('Q3 5:12')
  })
  it('reads football groups and leaves out stats the box does not carry', () => {
    const d = { game: hg({ sport: 'cfb' }), box: [{ side: 'home', abbr: 'H', groups: [
      { name: 'Receiving', key: 'receiving', labels: ['REC', 'YDS', 'AVG', 'TD', 'LONG'], athletes: [ath('w', ['5', '72', '14.4', '1', '30'])] },
      { name: 'Rushing', key: 'rushing', labels: ['CAR', 'YDS', 'AVG', 'TD', 'LONG'], athletes: [ath('w', ['2', '11', '5.5', '0', '8'])] },
    ] }] } as unknown as GameDetail
    const g = liveGameOf(d, false)!
    expect(liveValue(g, 'w', 'ryd', false)).toEqual({ v: 72 })
    expect(liveValue(g, 'w', 'scrim', false)).toEqual({ v: 83 })
    expect(liveValue(g, 'w', 'tds', false)).toEqual({ v: 1 })
    expect(liveValue(g, 'w', 'tgt', false)).toBeUndefined()
    expect(liveValue(g, 'nobody', 'rec', false)).toEqual({ v: 0 })
  })
  it('status has no dash', () => {
    expect(liveStatus(hg({ status: 'STATUS_HALFTIME' }), false)).toBe('Half')
    expect(liveStatus(hg({ sport: 'cbb', period: 2, clock: '8:40' }), true)).toBe('H2 8:40')
    expect(liveStatus(hg({ period: 5, clock: '1:02' }), false)).toBe('OT 1:02')
    expect(liveStatus(hg({ state: 'post' }), false)).toBe('Final')
  })
})
