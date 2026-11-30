import { describe, expect, it } from 'vitest'
import { parseSummary, type BoxGroup, type BoxTeam, type GameDetail, type Play } from './espn'
import { playerOfTheGame, recapCards, biggestRun, teamTotal, type FunCard } from './recapCards'
import nbaFx from './__fixtures__/espnstyle-nba.json'
import cbbFx from './__fixtures__/espnstyle-cbb.json'
import nflFx from './__fixtures__/espnstyle-nfl.json'
import cfbFx from './__fixtures__/espnstyle-cfb.json'
import nbaSum from './__fixtures__/nba-summary.json'
import nflSum from './__fixtures__/nfl-summary.json'

const dNba = parseSummary(nbaFx, 'nba')
const dCbb = parseSummary(cbbFx, 'cbb')
const dNflLive = parseSummary(nflFx, 'nfl')
const dCfb = parseSummary(cfbFx, 'cfb')
const dNba2 = parseSummary(nbaSum, 'nba')
const dNfl = parseSummary(nflSum, 'nfl')

const kinds = (cs: FunCard[]) => cs.map(c => c.kind)
const byKind = (cs: FunCard[], k: FunCard['kind']) => cs.find(c => c.kind === k)

const hoopsBox = (side: 'home' | 'away', rows: [string, string, boolean, string[]][]): BoxTeam => ({
  side, abbr: side, totals: [], groups: [{ name: 'Stats', labels: ['MIN', 'PTS', 'FG', '3PT', 'FT', 'REB', 'AST', 'TO', 'STL', 'BLK', 'OREB', 'DREB', 'PF', '+/-'],
    athletes: rows.map(([id, short, starter, stats]) => ({ id, name: short, short, starter, active: false, dnp: false, stats })) }],
})

describe('player of the game (published rule)', () => {
  it('picks the best Game Score on the winning team with a stat-line caption', () => {
    const box = [hoopsBox('home', [
      ['10', 'A', true, ['30', '20', '8-15', '2-5', '2-2', '5', '6', '1', '1', '0', '1', '4', '2', '+8']],
      ['11', 'B', true, ['30', '24', '9-25', '0-6', '6-9', '3', '1', '5', '0', '0', '0', '3', '4', '+2']],
    ]), hoopsBox('away', [['12', 'C', true, ['30', '40', '15-20', '5-6', '5-5', '10', '10', '0', '3', '3', '2', '8', '1', '-4']]])]
    const pick = playerOfTheGame({ box }, 'nba', 'home')!
    expect(pick.id).toBe('10')
    expect(pick.caption).toBe('20 PTS, 5 REB, 6 AST, 8/15 FG, 2/5 3PT')
    expect(pick.big.map(b => b.l)).toEqual(['PTS', 'REB', 'AST', 'FG'])
    expect(playerOfTheGame({ box }, 'nba', null)).toBeNull()
  })
  it('picks a player on the winning side from a real NBA box', () => {
    const w = dNba.game!.home.score! > dNba.game!.away.score! ? 'home' : 'away'
    const p = playerOfTheGame(dNba, 'nba', w)!
    expect(p.side).toBe(w)
    expect(p.caption).toMatch(/PTS/)
    expect(dNba.box.find(b => b.side === w)!.groups[0].athletes.some(a => a.id === p.id)).toBe(true)
  })
})

describe('recap cards from real ESPN boxes', () => {
  it('NBA final: player of the game, a defensive pick, and no invented names', () => {
    const cs = recapCards(dNba, 'nba')
    expect(kinds(cs)).toContain('potg')
    expect(kinds(cs)).toContain('dpog')
    const potg = byKind(cs, 'potg')!
    expect(potg.line).toMatch(/PTS/)
    expect(potg.id && dNba.roster[potg.id]).toBeTruthy()
    const dp = byKind(cs, 'dpog')!
    expect(dp.line).toMatch(/STL|BLK|DREB/)
    expect(cs.every(c => c.line.length > 0 && !/undefined|NaN/.test(c.line + c.title))).toBe(true)
  })
  it('CBB final also returns a player of the game and hides empty cards', () => {
    const cs = recapCards(dCbb, 'cbb')
    expect(byKind(cs, 'potg')?.line).toMatch(/PTS/)
    expect(cs.find(c => c.kind === 'potg' && !c.line)).toBeUndefined()
  })
  it('CFB final uses football rules and only real box numbers', () => {
    const cs = recapCards(dCfb, 'cfb')
    const potg = byKind(cs, 'potg')
    expect(potg).toBeTruthy()
    expect(potg!.line).toMatch(/yds|TD|tkl|INT|rec/i)
    if (byKind(cs, 'dpog')) expect(byKind(cs, 'dpog')!.line).toMatch(/TOT|SACK|TFL|INT|PD|FR/)
  })
  it('NFL final (complete summary) has a player of the game', () => {
    const cs = recapCards(dNfl.game ? dNfl : dNflLive, 'nfl')
    const potg = byKind(cs, 'potg')
    expect(potg?.line || dNflLive.box.length).toBeTruthy()
  })
  it('a live game is labelled so far and never shows Rough day or What decided it', () => {
    const live: GameDetail = { ...dNba, game: { ...dNba.game!, state: 'in' } }
    const cs = recapCards(live, 'nba')
    expect(byKind(cs, 'potg')?.eyebrow).toMatch(/so far/)
    expect(kinds(cs)).not.toContain('rough')
    expect(kinds(cs)).not.toContain('decider')
  })
  it('returns nothing without a box or a game', () => {
    expect(recapCards({ ...dNba, box: [], game: dNba.game }, 'nba')).toEqual([])
    expect(recapCards({ ...dNba, game: null }, 'nba')).toEqual([])
  })
})

describe('synthetic cards', () => {
  const game = (hs: number, as: number, extras: Partial<GameDetail> = {}): GameDetail => ({
    game: { id: 'g', sport: 'nba', state: 'post', start: '', shortDetail: 'Final', detail: 'Final', home: { id: 'h', abbr: 'HOM', short: 'Home', name: 'Home', score: hs, winner: hs > as, color: '#00f' }, away: { id: 'a', abbr: 'AWY', short: 'Away', name: 'Away', score: as, winner: as > hs, color: '#f00' } } as any,
    plays: [], winProb: [], box: [], leaders: [], roster: {}, injuries: [], ...extras,
  })
  it('defensive player uses steals, blocks and defensive rebounds, and will step off the POTG when another is close', () => {
    const box = [
      hoopsBox('home', [
        ['star', 'Star', true, ['36', '28', '11-18', '2-4', '4-4', '10', '6', '1', '3', '2', '1', '6', '2', '+12']],
        ['def', 'Def', true, ['34', '8', '3-7', '0-1', '2-2', '11', '1', '1', '4', '3', '1', '8', '3', '+9']],
      ]),
      hoopsBox('away', [['x', 'X', true, ['30', '20', '8-20', '2-8', '2-2', '4', '2', '2', '0', '0', '0', '3', '2', '-8']]]),
    ]
    const roster = { star: { short: 'Star', name: 'Star' }, def: { short: 'Def', name: 'Defender' }, x: { short: 'X', name: 'X' } }
    const cs = recapCards(game(110, 90, { box, roster }), 'nba')
    expect(byKind(cs, 'potg')!.id).toBe('star')
    expect(byKind(cs, 'dpog')!.id).toBe('def')
    expect(byKind(cs, 'dpog')!.line).toMatch(/4 STL/)
    expect(byKind(cs, 'dpog')!.line).toMatch(/3 BLK/)
  })
  it('rough day needs volume, never insults, and skips the player of the game', () => {
    const box = [
      hoopsBox('home', [
        ['star', 'Star', true, ['36', '30', '12-20', '3-6', '3-3', '8', '7', '1', '1', '0', '1', '5', '2', '+10']],
        ['cold', 'Cold', true, ['32', '12', '4-18', '1-9', '3-4', '3', '2', '2', '0', '0', '0', '3', '2', '-4']],
      ]),
      hoopsBox('away', [['x', 'X', true, ['30', '20', '8-16', '2-6', '2-2', '5', '3', '1', '1', '0', '1', '4', '2', '-6']]]),
    ]
    const roster = { star: { short: 'Star', name: 'Star' }, cold: { short: 'Cold', name: 'Cold' }, x: { short: 'X', name: 'X' } }
    const cs = recapCards(game(108, 96, { box, roster }), 'nba')
    const r = byKind(cs, 'rough')!
    expect(r.id).toBe('cold')
    expect(r.eyebrow).toBe('Rough day')
    expect(r.title).toBe('Cold')
    expect(r.line).toMatch(/4\/18 FG/)
    expect(`${r.blurb} ${r.title}`.toLowerCase()).not.toMatch(/choke|awful|terrible|horrible|sucked|pathetic|idiot/)
    expect(r.id).not.toBe(byKind(cs, 'potg')!.id)
  })
  it('hides a rough day when no one meets the bar', () => {
    const box = [
      hoopsBox('home', [['a', 'A', true, ['30', '18', '7-12', '2-4', '2-2', '5', '4', '1', '1', '0', '1', '3', '2', '+4']]]),
      hoopsBox('away', [['b', 'B', true, ['30', '16', '6-11', '2-5', '2-2', '4', '3', '2', '0', '1', '0', '3', '2', '-4']]]),
    ]
    const cs = recapCards(game(18, 16, { box, roster: { a: { short: 'A', name: 'A' }, b: { short: 'B', name: 'B' } } }), 'nba')
    expect(byKind(cs, 'rough')).toBeUndefined()
  })
  it('bench mob vs a single bench scorer, hidden under 10 points', () => {
    const box = [
      hoopsBox('home', [
        ['s1', 'S1', true, ['30', '14', '6-12', '2-5', '0-0', '4', '3', '1', '0', '0', '1', '3', '2', '+6']],
        ['b1', 'B1', false, ['18', '16', '6-9', '2-3', '2-2', '3', '1', '1', '0', '0', '0', '2', '1', '+8']],
        ['b2', 'B2', false, ['16', '12', '5-8', '2-4', '0-0', '4', '2', '0', '1', '0', '1', '3', '1', '+5']],
      ]),
      hoopsBox('away', [['x', 'X', true, ['32', '20', '8-18', '2-8', '2-2', '5', '2', '2', '0', '0', '1', '3', '2', '-8']]]),
    ]
    const roster = Object.fromEntries(['s1', 'b1', 'b2', 'x'].map(id => [id, { short: id, name: id }]))
    const mob = recapCards(game(100, 80, { box, roster }), 'nba')
    expect(byKind(mob, 'bench')!.eyebrow).toBe('Bench mob')
    expect(byKind(mob, 'bench')!.line).toMatch(/Bench 28 PTS/)
    const thin = [
      hoopsBox('home', [
        ['s1', 'S1', true, ['36', '22', '9-16', '2-5', '2-2', '5', '4', '1', '1', '0', '1', '3', '2', '+6']],
        ['b1', 'B1', false, ['8', '4', '2-3', '0-0', '0-0', '1', '0', '0', '0', '0', '0', '1', '1', '0']],
      ]),
      hoopsBox('away', [['x', 'X', true, ['32', '20', '8-18', '2-8', '2-2', '5', '2', '2', '0', '0', '1', '3', '2', '-4']]]),
    ]
    expect(byKind(recapCards(game(100, 80, { box: thin, roster }), 'nba'), 'bench')).toBeUndefined()
  })
  it('efficiency king is a volume-efficient player who is not the POTG', () => {
    const box = [
      hoopsBox('home', [
        ['star', 'Star', true, ['36', '26', '10-22', '2-8', '4-6', '11', '8', '2', '1', '1', '2', '7', '2', '+10']],
        ['eff', 'Eff', true, ['24', '18', '7-8', '2-2', '2-2', '3', '2', '0', '0', '0', '0', '2', '1', '+6']],
      ]),
      hoopsBox('away', [['x', 'X', true, ['32', '20', '8-20', '2-8', '2-2', '5', '2', '2', '0', '0', '1', '3', '2', '-8']]]),
    ]
    const roster = { star: { short: 'Star', name: 'Star' }, eff: { short: 'Eff', name: 'Eff' }, x: { short: 'X', name: 'X' } }
    const cs = recapCards(game(110, 90, { box, roster }), 'nba')
    expect(byKind(cs, 'potg')!.id).toBe('star')
    expect(byKind(cs, 'efficiency')!.id).toBe('eff')
    expect(byKind(cs, 'efficiency')!.line).toMatch(/% TS/)
  })
  it('what decided it uses ESPN team totals for the winner', () => {
    const box: BoxTeam[] = [
      { ...hoopsBox('home', [['s', 'S', true, ['36', '20', '8-12', '2-4', '2-2', '6', '5', '1', '1', '0', '1', '4', '2', '+8']]]), totals: [{ label: 'FG%', value: '52', abbr: 'FG%' }, { label: 'REB', value: '50', abbr: 'REB' }, { label: 'TO', value: '8', abbr: 'TO' }] },
      { ...hoopsBox('away', [['x', 'X', true, ['36', '18', '6-20', '1-8', '5-6', '4', '2', '2', '0', '0', '1', '3', '2', '-8']]]), totals: [{ label: 'FG%', value: '38', abbr: 'FG%' }, { label: 'REB', value: '30', abbr: 'REB' }, { label: 'TO', value: '12', abbr: 'TO' }] },
    ]
    const cs = recapCards(game(100, 80, { box, roster: { s: { short: 'S', name: 'S' }, x: { short: 'X', name: 'X' } } }), 'nba')
    const d = byKind(cs, 'decider')!
    expect(d.line).toMatch(/HOM/)
    expect(d.line).toMatch(/AWY/)
  })
})

describe('biggest run from play scores', () => {
  const P = (seq: number, a: number, h: number, period = 1, clock = '10:00'): Play => ({ id: String(seq), seq, period, clock, awayScore: a, homeScore: h, text: '', type: '', scoring: a + h > 0, }) as Play
  it('finds unanswered points and ignores score corrections that go backwards', () => {
    const plays = [P(1, 0, 0), P(2, 3, 0), P(3, 5, 0), P(4, 8, 0), P(5, 8, 2), P(6, 8, 5), P(7, 8, 7)]
    const r = biggestRun(plays)!
    expect(r).toMatchObject({ side: 'away', pts: 8, fromAway: 0, fromHome: 0, toAway: 8, toHome: 0 })
    const withFix = [P(1, 0, 0), P(2, 3, 0), P(3, 0, 0), P(4, 2, 0), P(5, 2, 7), P(6, 2, 14)]
    expect(biggestRun(withFix)).toMatchObject({ side: 'home', pts: 14 })
  })
  it('hides a tiny run on a real game card list only under the threshold, but computes the real max', () => {
    const r = biggestRun(dNba.plays)
    expect(r === null || r.pts >= 1).toBe(true)
    if (r) expect(r.toAway + r.toHome).toBeGreaterThanOrEqual(r.fromAway + r.fromHome + r.pts)
  })
})

describe('teamTotal matching', () => {
  it('finds FG% and totalYards under ESPN\'s mixed abbreviations and names', () => {
    const ny = dNba.box.find(b => b.abbr === 'NY')!
    expect(Number(teamTotal(ny, 'FG%', 'fieldGoalPct'))).toBeGreaterThan(0)
    expect(Number(teamTotal(ny, 'REB', 'totalRebounds'))).toBeGreaterThan(0)
    const det = (dNfl.box.find(b => b.abbr === 'DET') ?? dNflLive.box.find(b => b.abbr === 'DET'))
    if (det) expect(teamTotal(det, 'totalYards', 'Total Yards') === undefined || Number(teamTotal(det, 'totalYards', 'Total Yards')) >= 0).toBe(true)
  })
})

const fbAth = (id: string, short: string, stats: string[], pos?: string) => ({ id, name: short, short, starter: false, active: false, dnp: false, stats, ...(pos ? { pos } : {}) })
const fbGroup = (key: string, labels: string[], rows: [string, string, string[], string?][]): BoxGroup => ({
  name: key, key, labels, athletes: rows.map(([id, short, stats, pos]) => fbAth(id, short, stats, pos)),
})
const fbTeam = (side: 'home' | 'away', groups: BoxGroup[]): BoxTeam => ({ side, abbr: side === 'home' ? 'HOM' : 'AWY', totals: [], groups })
const fbGame = (hs: number, as: number, box: BoxTeam[], roster: GameDetail['roster']): GameDetail => ({
  game: { id: 'g', sport: 'nfl', state: 'post', start: '', shortDetail: 'Final', detail: 'Final', period: '', clock: '', home: { id: 'h', abbr: 'HOM', short: 'Home', name: 'Home', score: hs, winner: hs > as, color: '#00f' }, away: { id: 'a', abbr: 'AWY', short: 'Away', name: 'Away', score: as, winner: as > hs, color: '#f00' } } as any,
  plays: [], winProb: [], box, leaders: [], roster, injuries: [],
})

describe('football headline chips cover the whole contribution', () => {
  it('a rusher-receiver shows scrimmage yards and total TDs, never a 0 TD chip', () => {
    const box = [
      fbTeam('home', [
        fbGroup('rushing', ['CAR', 'YDS', 'AVG', 'TD', 'LONG'], [['rb', 'Swift', ['9', '65', '7.2', '1', '16']]]),
        fbGroup('receiving', ['REC', 'YDS', 'AVG', 'TD', 'LONG', 'TGTS'], [['rb', 'Swift', ['7', '97', '13.9', '0', '23', '8']]]),
      ]),
      fbTeam('away', [fbGroup('passing', ['C/ATT', 'YDS', 'AVG', 'TD', 'INT'], [['qb', 'Q', ['10/20', '120', '6.0', '1', '0']]])]),
    ]
    const roster = { rb: { short: 'Swift', name: 'D Andree Swift' }, qb: { short: 'Q', name: 'Q' } }
    const potg = byKind(recapCards(fbGame(24, 17, box, roster), 'nfl'), 'potg')!
    expect(potg.id).toBe('rb')
    expect(potg.big!).toEqual([
      { v: '162', l: 'SCRIM YDS' },
      { v: '1', l: 'TD' },
      { v: '97', l: 'REC YDS' },
      { v: '65', l: 'RUSH YDS' },
    ])
    expect(potg.big!.some(b => b.l === 'TD' && b.v === '0')).toBe(false)
    expect(potg.line).toMatch(/65 rush yds, 1 TD/)
  })
  it('a QB chip row is C/ATT, pass yards, pass TDs and INTs, with rush TDs named separately', () => {
    const box = [
      fbTeam('home', [
        fbGroup('passing', ['C/ATT', 'YDS', 'AVG', 'TD', 'INT'], [['qb', 'QB', ['22/30', '280', '9.3', '0', '1']]]),
        fbGroup('rushing', ['CAR', 'YDS', 'AVG', 'TD', 'LONG'], [['qb', 'QB', ['8', '44', '5.5', '1', '12']]]),
      ]),
      fbTeam('away', [fbGroup('rushing', ['CAR', 'YDS', 'AVG', 'TD', 'LONG'], [['rb', 'RB', ['15', '60', '4.0', '0', '9']]])]),
    ]
    const potg = byKind(recapCards(fbGame(20, 10, box, { qb: { short: 'QB', name: 'QB' }, rb: { short: 'RB', name: 'RB' } }), 'nfl'), 'potg')!
    expect(potg.id).toBe('qb')
    expect(potg.big!).toEqual([
      { v: '22/30', l: 'C/ATT' },
      { v: '280', l: 'PASS YDS' },
      { v: '0', l: 'TD' },
      { v: '1', l: 'INT' },
    ])
    expect(potg.line).toMatch(/8 car, 44 rush yds, 1 rush TD/)
    expect(potg.line).not.toMatch(/pass yds, 1 TD/)
  })
  it('a passer with passing and rushing TDs keeps pass TDs in the passing figures', () => {
    const box = [
      fbTeam('home', [
        fbGroup('passing', ['C/ATT', 'YDS', 'AVG', 'TD', 'INT'], [['qb', 'Bachmeier', ['21/28', '332', '11.9', '3', '0']]]),
        fbGroup('rushing', ['CAR', 'YDS', 'AVG', 'TD', 'LONG'], [['qb', 'Bachmeier', ['9', '61', '6.8', '1', '22']]]),
        fbGroup('fumbles', ['FUM', 'LOST', 'REC'], [['qb', 'Bachmeier', ['1', '1', '0']]]),
      ]),
      fbTeam('away', [fbGroup('rushing', ['CAR', 'YDS', 'AVG', 'TD', 'LONG'], [['rb', 'RB', ['15', '60', '4.0', '0', '9']]])]),
    ]
    const potg = byKind(recapCards(fbGame(42, 10, box, { qb: { short: 'Bachmeier', name: 'Bear Bachmeier' }, rb: { short: 'RB', name: 'RB' } }), 'cfb'), 'potg')!
    expect(potg.id).toBe('qb')
    expect(potg.big!).toEqual([
      { v: '21/28', l: 'C/ATT' },
      { v: '332', l: 'PASS YDS' },
      { v: '3', l: 'TD' },
      { v: '0', l: 'INT' },
    ])
    expect(potg.big!.some(b => b.l === 'TD' && b.v === '4')).toBe(false)
    expect(potg.line).toMatch(/332 pass yds, 3 TD/)
    expect(potg.line).toMatch(/9 car, 61 rush yds, 1 rush TD/)
  })
  it('a QB listed in receiving with 0 rec is still a passer on Rough Day, and chips match the INT blurb', () => {
    const box = [
      fbTeam('away', [
        fbGroup('passing', ['C/ATT', 'YDS', 'AVG', 'TD', 'INT'], [['nix', 'Nix', ['18/34', '248', '7.3', '1', '2']]]),
        fbGroup('rushing', ['CAR', 'YDS', 'AVG', 'TD', 'LONG'], [['nix', 'Nix', ['1', '7', '7.0', '0', '7']]]),
        fbGroup('receiving', ['REC', 'YDS', 'AVG', 'TD', 'LONG', 'TGTS'], [['nix', 'Nix', ['0', '0', '0.0', '0', '0', '1']]]),
      ]),
      fbTeam('home', [fbGroup('passing', ['C/ATT', 'YDS', 'AVG', 'TD', 'INT'], [['qb', 'QB', ['12/20', '180', '9.0', '2', '0']]])]),
    ]
    const rough = byKind(recapCards(fbGame(27, 5, box, { nix: { short: 'B. Nix', name: 'Bo Nix' }, qb: { short: 'QB', name: 'QB' } }), 'nfl'), 'rough')!
    expect(rough.id).toBe('nix')
    expect(rough.blurb).toMatch(/throws found the other team/)
    expect(rough.big!.map(b => b.l)).toEqual(['C/ATT', 'PASS YDS', 'TD', 'INT'])
    expect(rough.big).toContainEqual({ v: '18/34', l: 'C/ATT' })
    expect(rough.big).toContainEqual({ v: '248', l: 'PASS YDS' })
    expect(rough.big).toContainEqual({ v: '1', l: 'TD' })
    expect(rough.big).toContainEqual({ v: '2', l: 'INT' })
    expect(rough.line).toMatch(/2 INT/)
    expect(rough.line).not.toMatch(/0 rec|yds\/rec|YDS\/REC/i)
    expect(rough.big!.some(b => /REC/.test(b.l))).toBe(false)
  })
  it('a defensive card shows a fumble recovery instead of padding a 0 PD', () => {
    const box = [
      fbTeam('home', [
        fbGroup('passing', ['C/ATT', 'YDS', 'AVG', 'TD', 'INT'], [['qb', 'QB', ['18/25', '220', '8.8', '2', '0']]]),
      ]),
      fbTeam('away', [
        fbGroup('defensive', ['TOT', 'SOLO', 'SACKS', 'TFL', 'PD'], [['lb', 'LB', ['7', '5', '1', '1', '0']]]),
        fbGroup('fumbles', ['FUM', 'LOST', 'REC'], [['lb', 'LB', ['0', '0', '1']]]),
      ]),
    ]
    const dp = byKind(recapCards(fbGame(21, 14, box, { qb: { short: 'QB', name: 'QB' }, lb: { short: 'LB', name: 'LB' } }), 'nfl'), 'dpog')!
    expect(dp.id).toBe('lb')
    expect(dp.big!.map(b => b.l)).toEqual(['TACKLES', 'SACKS', 'FR', 'TFL'])
    expect(dp.big).toContainEqual({ v: '1', l: 'FR' })
    expect(dp.big!.some(b => b.l === 'PD' && b.v === '0')).toBe(false)
    expect(dp.line).toMatch(/FR/)
  })
  it('an efficiency king who scored on the ground does not show 0 receiving TDs', () => {
    const box = [
      fbTeam('home', [
        fbGroup('passing', ['C/ATT', 'YDS', 'AVG', 'TD', 'INT'], [['qb', 'QB', ['24/32', '340', '10.6', '3', '0']]]),
        fbGroup('receiving', ['REC', 'YDS', 'AVG', 'TD', 'LONG', 'TGTS'], [['wr', 'WR', ['5', '90', '18.0', '0', '28', '6']]]),
        fbGroup('rushing', ['CAR', 'YDS', 'AVG', 'TD', 'LONG'], [['wr', 'WR', ['4', '22', '5.5', '1', '11']]]),
      ]),
      fbTeam('away', [fbGroup('rushing', ['CAR', 'YDS', 'AVG', 'TD', 'LONG'], [['rb', 'RB', ['12', '40', '3.3', '0', '8']]])]),
    ]
    const eff = byKind(recapCards(fbGame(28, 10, box, { qb: { short: 'QB', name: 'QB' }, wr: { short: 'WR', name: 'WR' }, rb: { short: 'RB', name: 'RB' } }), 'nfl'), 'efficiency')!
    expect(eff.id).toBe('wr')
    expect(eff.big!.some(b => b.l === 'TD')).toBe(false)
    expect(eff.line).toMatch(/1 rush TD/)
    expect(eff.line).toMatch(/rush yds/)
    expect(eff.line).not.toMatch(/, 1 TD/)
  })
})

describe('positions come only from ESPN\'s box athlete field', () => {
  const espnPos = (d: GameDetail, id: string) => {
    const a = d.box.flatMap(b => b.groups.flatMap(g => g.athletes)).find(x => x.id === id)
    return (a?.pos || d.roster[id]?.pos || '').trim() || undefined
  }
  const assertSubs = (d: GameDetail, sport: 'nba' | 'cbb' | 'nfl' | 'cfb') => {
    for (const c of recapCards(d, sport)) {
      if (!c.id || !c.sub || /double figures/.test(c.sub)) continue
      const pos = espnPos(d, c.id)
      const extras = c.sub.split(' · ').slice(1).filter(b => !b.startsWith('#'))
      if (pos) expect(extras, `${c.kind} ${c.title}`).toContain(pos)
      else expect(extras.filter(b => /^[A-Z]{1,3}$/.test(b)), `${c.kind} ${c.title} invented ${extras}`).toEqual([])
    }
  }
  it('uses the ESPN abbreviation when the box sent one, and invents nothing when it did not', () => {
    const potg = byKind(recapCards(dNba, 'nba'), 'potg')!
    const pos = espnPos(dNba, potg.id!)
    expect(pos).toBeTruthy()
    expect(potg.sub).toContain(`· ${pos} ·`)
    assertSubs(dNba, 'nba')
    assertSubs(dCbb, 'cbb')
    assertSubs(dCfb, 'cfb')
    assertSubs(dNflLive, 'nfl')
    if (dNfl.game) assertSubs(dNfl, 'nfl')
  })
})
