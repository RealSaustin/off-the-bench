import { describe, expect, it } from 'vitest'
import { groupStats, playerPerf } from './recap'
import type { BoxTeam } from './espn'

const hoops: BoxTeam[] = [{ side: 'home', abbr: 'DET', groups: [{ name: 'starters', labels: ['MIN', 'FG', '3PT', 'FT', 'OREB', 'DREB', 'REB', 'AST', 'STL', 'BLK', 'TO', 'PF', '+/-', 'PTS'],
  athletes: [{ id: '1', name: 'Isaiah Joe', short: 'I. Joe', starter: true, active: false, dnp: false, stats: ['30', '8-15', '5-11', '0-0', '0', '4', '4', '0', '1', '0', '2', '1', '16', '21'] }] }], totals: [] }]
const fb: BoxTeam[] = [{ side: 'away', abbr: 'KC', totals: [], groups: [
  { name: 'Receiving', key: 'receiving', labels: ['REC', 'YDS', 'AVG', 'TD', 'LONG', 'TGTS'], athletes: [{ id: '9', name: 'Travis Kelce', short: 'T. Kelce', starter: true, active: false, dnp: false, stats: ['6', '74', '12.3', '2', '22', '7'] }] },
  { name: 'Fumbles', key: 'fumbles', labels: ['FUM', 'LOST', 'REC'], athletes: [{ id: '9', name: 'Travis Kelce', short: 'T. Kelce', starter: true, active: false, dnp: false, stats: ['0', '0', '0'] }] },
] }]

describe('all stats', () => {
  it('hoops: every stat in reading order, no-attempt splits left out, +/- signed', () => {
    const p = playerPerf({ box: hoops }, 'nba', '1')!
    expect(p.all![0].stats.map(s => `${s.l} ${s.v}`)).toEqual(['MIN 30', 'PTS 21', 'REB 4', 'AST 0', 'STL 1', 'BLK 0', 'TO 2', 'FG 8/15', '3PT 5/11', 'OREB 0', 'DREB 4', 'PF 1', '+/- +16'])
  })
  it('football: groups with a real number only', () => {
    const p = playerPerf({ box: fb }, 'nfl', '9')!
    expect(p.all!.map(g => g.label)).toEqual(['RECEIVING'])
    expect(p.all![0].stats.length).toBe(6)
  })
  it('groupStats skips blanks', () => {
    expect(groupStats({ labels: ['A', 'B'] }, { stats: ['--', '3'] }, false)).toEqual([{ l: 'B', v: '3' }])
  })
})
