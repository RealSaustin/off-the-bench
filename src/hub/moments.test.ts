import { describe, expect, it } from 'vitest'
import type { BoxTeam, GameDetail, Play } from './espn'
import { namedPlayers, footballPlayers, vizOf } from './moments'
import { boxSections, leadersOf } from './boxTable'

const play = (o: Partial<Play> & Pick<Play, 'id' | 'seq'>): Play => ({ text: '', period: 1, clock: '10:00', homeScore: 0, awayScore: 0, scoring: false, type: '', big: false, ...o })
const roster: GameDetail['roster'] = {
  '1': { short: 'J. Daniels', name: 'Jayden Daniels', side: 'home' },
  '2': { short: 'T. McLaurin', name: 'Terry McLaurin', side: 'home' },
  '3': { short: 'A. Thompson', name: 'Ausar Thompson', side: 'away' },
}

describe('named players', () => {
  it('finds box-score players named in football text in order', () => {
    expect(namedPlayers('T.McLaurin 12 yd pass from J. Daniels', roster)).toEqual(['2', '1'])
    expect(namedPlayers('No names here', roster)).toEqual([])
  })
})

describe('play view', () => {
  it('football uses ESPN start/end and down; hides without a path', () => {
    const p = play({ id: 'x', seq: 1, type: 'Pass Reception', down: '2nd & 7 at WSH 25', field: { from: 25, to: 37, kind: 'pass', yards: 12, dir: 1, attackGoal: 100, touchdown: false, fieldGoal: false, firstDown: true, gain: 12 } })
    expect(vizOf(p, 'nfl')).toMatchObject({ kind: 'field', from: 25, to: 37, offense: 'home', firstDownX: 32, gain: 12, pass: true })
    expect(vizOf({ ...p, field: undefined }, 'nfl')).toBeNull()
  })
  it('basketball needs ESPN shot coordinates; free throws hidden', () => {
    const s = play({ id: 's', seq: 1, shooting: true, scoring: true, value: 3, team: 'away', spot: { out: 20, across: -12 }, type: 'Jump Shot', text: 'x makes three point jumper' })
    expect(vizOf(s, 'nba')).toMatchObject({ kind: 'court', made: true, value: 3, side: 'away' })
    expect(vizOf({ ...s, spot: null }, 'nba')).toBeNull()
    expect(vizOf({ ...s, type: 'Free Throw - 1 of 2' }, 'nba')).toBeNull()
  })
})

const hoopsBox = (side: 'home' | 'away', rows: [string, string, boolean, string[]][]): BoxTeam => ({
  side, abbr: side, totals: [], groups: [{ name: 'Stats', labels: ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'AST', 'TO', 'STL', 'BLK', 'OREB', 'DREB', 'PF', '+/-'], totals: ['', '20', '8-16'],
    athletes: rows.map(([id, short, starter, stats]) => ({ id, name: short, short, starter, active: false, dnp: false, stats })) }],
})

describe('compact box', () => {
  it('keeps every ESPN column, starters/bench, team totals and leaders', () => {
    const t = hoopsBox('home', [
      ['1', 'A', true, ['30', '20', '8-15', '2-5', '2-2', '5', '6', '1', '1', '0', '1', '4', '2', '+8']],
      ['2', 'B', false, ['20', '9', '3-8', '1-2', '2-2', '7', '1', '3', '0', '2', '2', '5', '1', '-3']],
    ])
    const { sections } = boxSections(t, 'nba')
    expect(sections.map(s => s.title)).toEqual(['Starters', 'Bench'])
    expect(sections[0].labels).toHaveLength(14)
    expect(sections[1].totals?.[1]).toBe('20')
    expect(sections[0].leaders.get(1)).toEqual([0])
    expect(sections[1].leaders.get(5)).toEqual([0])
    expect(sections[0].leaders.has(7)).toBe(false) // TO is not bolded
  })
  it('leaders read made-attempt values by makes', () => {
    expect(leadersOf(['FG'], [{ a: {} as never, stats: ['3-4'] }, { a: {} as never, stats: ['5-12'] }]).get(0)).toEqual([1])
  })
})

describe('football moment subject', () => {
  const r: GameDetail['roster'] = {
    qb: { short: 'J. Burrow' }, wr: { short: 'T. Higgins' }, rb: { short: 'S. Perine' }, lb: { short: 'F. Luvu' }, cb: { short: 'X. Guy' },
    k: { short: 'E. McPherson' }, ret: { short: 'R. White' }, ctr: { short: 'W. Wagner' }, h: { short: 'R. Rehkow' },
  }
  it('picks receiver, carrier, defender, returner, kicker', () => {
    expect(footballPlayers('Passing Touchdown', '(Shotgun) J.Burrow pass deep left to T.Higgins for 31 yards, TOUCHDOWN. E.McPherson extra point is GOOD, Center-W.Wagner, Holder-R.Rehkow.', r)[0]).toBe('wr')
    expect(footballPlayers('Rush', '(Shotgun) S.Perine right guard to WAS 31 for 3 yards (F.Luvu).', r)[0]).toBe('rb')
    expect(footballPlayers('Sack', 'J.Burrow sacked at CIN 30 for -5 yards (F.Luvu).', r)[0]).toBe('lb')
    expect(footballPlayers('Pass Interception Return', 'J.Burrow pass short left intended for T.Higgins INTERCEPTED by X.Guy at WAS 40.', r)[0]).toBe('cb')
    expect(footballPlayers('Kickoff', 'E.McPherson kicks 62 yards from CIN 35 to WAS 3. R.White to WAS 26 for 23 yards (S.Perine).', r)[0]).toBe('ret')
    expect(footballPlayers('Field Goal Good', 'E.McPherson 40 yard field goal is GOOD, Center-W.Wagner, Holder-R.Rehkow.', r)[0]).toBe('k')
    expect(footballPlayers('Fumble Recovery (Opponent)', 'S.Perine FUMBLES, RECOVERED by WAS-F.Luvu at CIN 40.', r)[0]).toBe('lb')
    const higgins = footballPlayers('Passing Touchdown', '(Shotgun) J.Burrow pass deep left to T.Higgins for 31 yards, TOUCHDOWN. E.McPherson extra point is GOOD, Center-W.Wagner, Holder-R.Rehkow.', r)
    expect(higgins[0]).toBe('wr')
    expect(higgins).not.toContain('k')
    expect(higgins).not.toContain('h')
    expect(higgins).not.toContain('ctr')
  })
  it('does not let the extra-point kicker or holder lead a TD, including St. Brown and Hurst III', () => {
    const lions: GameDetail['roster'] = {
      wr: { short: 'Amon-Ra St. Brown', name: 'Amon-Ra St. Brown' },
      qb: { short: 'Jared Goff', name: 'Jared Goff' },
      k: { short: 'Jake Bates', name: 'Jake Bates' },
      h: { short: 'Jack Fox', name: 'Jack Fox' },
    }
    const st = footballPlayers('Passing Touchdown', '(Shotgun) J.Goff pass short middle to A.St. Brown for 14 yards, TOUCHDOWN. J.Bates extra point is GOOD, Center-H.Hatten, Holder-J.Fox.', lions)
    expect(st[0]).toBe('wr')
    expect(st).toContain('qb')
    expect(st).not.toContain('k')
    expect(st).not.toContain('h')
    const bucs: GameDetail['roster'] = {
      wr: { short: 'Ted Hurst III', name: 'Ted Hurst III' },
      qb: { short: 'Baker Mayfield', name: 'Baker Mayfield' },
      k: { short: 'Chase McLaughlin', name: 'Chase McLaughlin' },
      h: { short: 'Riley Dixon', name: 'Riley Dixon' },
    }
    const hurst = footballPlayers('Passing Touchdown', '(Shotgun) B.Mayfield pass short left to T.Hurst for 4 yards, TOUCHDOWN. C.McLaughlin extra point is GOOD, Center-E.Deckers, Holder-R.Dixon.', bucs)
    expect(hurst[0]).toBe('wr')
    expect(hurst).toContain('qb')
    expect(hurst).not.toContain('k')
    expect(hurst).not.toContain('h')
  })
})
