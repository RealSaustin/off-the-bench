import { describe, expect, it } from 'vitest'
import nbaSum from './__fixtures__/nba-summary.json'
import { parseSummary, type BoxAthlete, type BoxTeam, type GameDetail, type Play } from './espn'
import { deriveOnCourt, lastPlayPersonnel, onCourtOf, parseSubPlay, rosterIdOf, stripJerseys, thisDrivePersonnel } from './onCourt'

const ath = (o: Partial<BoxAthlete> & { id: string; name: string }): BoxAthlete => ({
  short: o.short ?? o.name, starter: false, active: false, dnp: false, stats: [], ...o,
})
const team = (side: 'home' | 'away', abbr: string, athletes: BoxAthlete[], labels = ['MIN', 'PTS', 'REB', 'AST', 'PF']): BoxTeam => ({
  side, abbr, groups: [{ name: 'players', labels, athletes }], totals: [],
})
const play = (o: Partial<Play> & { id: string; text: string; seq: number }): Play => ({
  period: 1, clock: '10:00', homeScore: 0, awayScore: 0, scoring: false, type: 'Substitution', big: false, ...o,
})
const rosterOf = (teams: BoxTeam[]): GameDetail['roster'] => {
  const r: GameDetail['roster'] = {}
  for (const t of teams) for (const a of t.groups[0].athletes) r[a.id] = { short: a.short, name: a.name, headshot: a.headshot, pos: a.pos, side: t.side }
  return r
}
const detail = (o: Partial<GameDetail> & { box: BoxTeam[] }): GameDetail => ({
  game: o.game ?? { sport: 'nba', id: '1', start: '', state: 'in', shortDetail: 'Q4', home: { id: 'h', abbr: 'HOM', short: 'Home', name: 'Home' }, away: { id: 'a', abbr: 'AWY', short: 'Away', name: 'Away' } } as GameDetail['game'],
  plays: o.plays ?? [], winProb: [], leaders: [], roster: o.roster ?? rosterOf(o.box), box: o.box, drive: o.drive,
})

describe('parseSubPlay', () => {
  const box = [
    team('away', 'AWY', [ath({ id: '1', name: 'Trae Young', short: 'T. Young' }), ath({ id: '2', name: 'Alex Sarr', short: 'A. Sarr' })]),
  ]
  const roster = rosterOf(box)
  it('reads an NBA enter-for-exit play from ids and from names', () => {
    const fromIds = parseSubPlay(play({ id: 'p', seq: 1, text: 'Trae Young enters the game for Alex Sarr', athleteIds: ['1', '2'] }), roster)
    expect(fromIds).toEqual({ enter: '1', exit: '2', side: 'away' })
    const fromNames = parseSubPlay(play({ id: 'p', seq: 1, text: 'Trae Young enters the game for Alex Sarr', team: 'away' }), roster)
    expect(fromNames).toEqual({ enter: '1', exit: '2', side: 'away' })
  })
  it('reads CBB subbing in and subbing out as one-player events', () => {
    const out = parseSubPlay(play({ id: 'p', seq: 1, text: 'Moustapha Thiam subbing out for Michigan', athleteIds: ['9'], team: 'home' }), {})
    expect(out).toEqual({ exit: '9', side: 'home' })
    const inn = parseSubPlay(play({ id: 'p', seq: 2, text: 'Quinn Costello subbing in for Michigan', athleteIds: ['8'], team: 'home' }), {})
    expect(inn).toEqual({ enter: '8', side: 'home' })
    const byName = parseSubPlay(play({ id: 'p', seq: 2, text: 'Quinn Costello subbing in for Michigan', team: 'home' }), { '8': { short: 'Q. Costello', name: 'Quinn Costello', side: 'home' } })
    expect(byName).toEqual({ enter: '8', side: 'home' })
  })
  it('returns null for a non-substitution', () => {
    expect(parseSubPlay(play({ id: 'p', seq: 1, text: 'Trae Young makes a jump shot', type: 'Jump Shot' }))).toBeNull()
  })
})

describe('deriveOnCourt', () => {
  const aStarters = ['a1', 'a2', 'a3', 'a4', 'a5'].map((id, i) => ath({ id, name: `Away ${i}`, short: `A${i}`, starter: true, stats: ['20', '10', '4', '3', '1'] }))
  const hStarters = ['h1', 'h2', 'h3', 'h4', 'h5'].map((id, i) => ath({ id, name: `Home ${i}`, short: `H${i}`, starter: true, stats: ['20', '10', '4', '3', '1'] }))
  const aBench = ath({ id: 'a6', name: 'Away Bench', short: 'AB', stats: ['8', '6', '2', '1', '2'] })
  const box = [team('away', 'AWY', [...aStarters, aBench]), team('home', 'HOM', hStarters)]
  const roster = rosterOf(box)

  it('starts from the starters and applies NBA substitutions in order', () => {
    const plays = [
      play({ id: '1', seq: 10, text: 'Away Bench enters the game for Away 4', athleteIds: ['a6', 'a5'], team: 'away' }),
      play({ id: '2', seq: 11, text: 'Away 4 enters the game for Away Bench', athleteIds: ['a5', 'a6'], team: 'away' }),
    ]
    const d = deriveOnCourt(plays, roster, box)
    expect([...d.away].sort()).toEqual(['a1', 'a2', 'a3', 'a4', 'a5'])
    expect([...d.home].sort()).toEqual(['h1', 'h2', 'h3', 'h4', 'h5'])
    const mid = deriveOnCourt(plays.slice(0, 1), roster, box)
    expect([...mid.away].sort()).toEqual(['a1', 'a2', 'a3', 'a4', 'a6'])
  })
  it('applies CBB in and out plays, including a mid-sequence leftover', () => {
    const plays = [
      play({ id: '1', seq: 1, text: 'Away 4 subbing out for Away', athleteIds: ['a5'], team: 'away' }),
      play({ id: '2', seq: 2, text: 'Away Bench subbing in for Away', athleteIds: ['a6'], team: 'away' }),
    ]
    const d = deriveOnCourt(plays, roster, box)
    expect([...d.away].sort()).toEqual(['a1', 'a2', 'a3', 'a4', 'a6'])
    const mid = deriveOnCourt(plays.slice(0, 1), roster, box)
    expect(mid.away.size).toBe(4)
    expect(mid.away.has('a5')).toBe(false)
  })
})

describe('onCourtOf', () => {
  const five = (side: 'home' | 'away', prefix: string, active = true, starter = true): BoxAthlete[] =>
    [1, 2, 3, 4, 5].map(i => ath({
      id: `${prefix}${i}`, name: `${prefix} Player ${i}`, short: `${prefix}${i}`, starter, active,
      stats: ['24', String(10 + i), '5', '3', '2'],
    }))
  const labels = ['MIN', 'PTS', 'REB', 'AST', 'PF']

  it('prefers ESPN active when it is exactly five, even if the derived set differs', () => {
    const away = five('away', 'A', true)
    const home = five('home', 'H', true)
    // An extra "subbing out" would leave derived at 4, but active is the truth
    const box = [team('away', 'AWY', [...away, ath({ id: 'A6', name: 'A Extra', short: 'A6', starter: true, active: false, stats: ['12', '4', '1', '0', '3'] })]), team('home', 'HOM', home)]
    const plays = [play({ id: '1', seq: 1, text: 'A Player 5 subbing out for Away', athleteIds: ['A5'], team: 'away' })]
    const oc = onCourtOf(detail({ box, plays, roster: rosterOf(box) }))!
    expect(oc.label).toBe('On court')
    expect(oc.awaySource).toBe('active')
    expect(oc.away.map(p => p.id)).toEqual(['A1', 'A2', 'A3', 'A4', 'A5'])
    expect(oc.away[0].pts).toBe('11')
    expect(oc.away[0].reb).toBe('5')
    expect(oc.away[0].ast).toBe('3')
    expect(oc.away[0].pf).toBe('2')
    expect(oc.home).toHaveLength(5)
  })
  it('falls back to the substitution replay when active is not a five', () => {
    const away = five('away', 'A', false)
    const bench = ath({ id: 'A6', name: 'A Bench', short: 'AB', stats: ['8', '6', '2', '1', '1'] })
    const box = [team('away', 'AWY', [...away, bench]), team('home', 'HOM', five('home', 'H', false))]
    const plays = [play({ id: '1', seq: 1, text: 'A Bench enters the game for A Player 5', athleteIds: ['A6', 'A5'], team: 'away' })]
    const oc = onCourtOf(detail({ box, plays, roster: rosterOf(box) }))!
    expect(oc.awaySource).toBe('derived')
    expect(oc.away.map(p => p.id).sort()).toEqual(['A1', 'A2', 'A3', 'A4', 'A6'])
  })
  it('shows starters before tip, labeled Starters', () => {
    const box = [team('away', 'AWY', five('away', 'A', false)), team('home', 'HOM', five('home', 'H', false))]
    const oc = onCourtOf(detail({ box, plays: [], roster: rosterOf(box), game: { sport: 'nba', id: '1', start: '', state: 'pre', home: { id: 'h', abbr: 'HOM', short: 'Home', name: 'Home' }, away: { id: 'a', abbr: 'AWY', short: 'Away', name: 'Away' } } as GameDetail['game'] }))!
    expect(oc.label).toBe('Starters')
    expect(oc.awaySource).toBe('starters')
    expect(oc.away).toHaveLength(5)
    expect(oc.home).toHaveLength(5)
  })
  it('never invents a fifth when neither active nor derived is a full five', () => {
    const away = five('away', 'A', false).slice(0, 3)
    const box = [team('away', 'AWY', away), team('home', 'HOM', five('home', 'H', true))]
    const oc = onCourtOf(detail({ box, plays: [], roster: rosterOf(box) }))!
    expect(oc.home).toHaveLength(5)
    expect(oc.away).toHaveLength(3)
  })
})

describe('replay against a real ESPN final (OKC at CLE fixture)', () => {
  const d = parseSummary(nbaSum, 'nba')
  it('parses the active flag, and a full substitution replay matches the closing five', () => {
    expect(d.game?.state).toBe('post')
    const oc = onCourtOf(d)!
    expect(oc.label).toBe('Last on court')
    expect(oc.awaySource).toBe('active')
    expect(oc.homeSource).toBe('active')
    expect(oc.away).toHaveLength(5)
    expect(oc.home).toHaveLength(5)
    const der = deriveOnCourt(d.plays, d.roster, d.box)
    expect([...der.away].sort()).toEqual(oc.away.map(p => p.id).sort())
    expect([...der.home].sort()).toEqual(oc.home.map(p => p.id).sort())
    const subs = d.plays.filter(p => /substitution/i.test(p.type))
    expect(subs.length).toBeGreaterThan(50)
    expect(subs.every(p => !p.athleteIds)).toBe(true) // this fixture has names only
    expect(subs.every(p => parseSubPlay(p, d.roster)?.enter && parseSubPlay(p, d.roster)?.exit)).toBe(true)
  })
  it('agrees with box score minutes: closing five and starters all played, and at least one starter sat the finish', () => {
    const oc = onCourtOf(d)!
    const minOf = (side: 'home' | 'away', id: string) => {
      const t = d.box.find(b => b.side === side)!
      const i = t.groups[0].labels.map(l => l.toUpperCase()).indexOf('MIN')
      return Number(t.groups[0].athletes.find(a => a.id === id)?.stats[i] ?? 0)
    }
    for (const p of [...oc.away, ...oc.home]) expect(minOf(p.side, p.id)).toBeGreaterThan(0)
    const starters = d.box.flatMap(t => t.groups[0].athletes.filter(a => a.starter).map(a => ({ ...a, side: t.side })))
    expect(starters).toHaveLength(10)
    for (const s of starters) expect(minOf(s.side, s.id)).toBeGreaterThan(0)
    const closing = new Set([...oc.away, ...oc.home].map(p => p.id))
    const sat = starters.filter(s => !closing.has(s.id))
    expect(sat.length).toBeGreaterThan(0)
    // Live stats on the strip come from the box
    expect(oc.away.every(p => p.pts !== '–' && p.reb !== '–' && p.ast !== '–' && p.pf !== '–')).toBe(true)
    expect(oc.home.every(p => p.pts !== '–')).toBe(true)
  })
  it('exposes active on BoxAthlete from the summary parser', () => {
    const on = d.box[0].groups[0].athletes.filter(a => a.active)
    const off = d.box[0].groups[0].athletes.filter(a => !a.active && a.starter)
    expect(on).toHaveLength(5)
    expect(off.length).toBeGreaterThan(0)
  })
})

describe('football last play and this drive', () => {
  const roster: GameDetail['roster'] = {
    q: { short: 'K. Luster', name: 'Kalen Luster', headshot: 'https://a.espncdn.com/i/q.png', pos: 'QB', jersey: '6', side: 'home' },
    r: { short: 'T. Horton', name: 'Tanner Horton', headshot: 'https://a.espncdn.com/i/r.png', pos: 'WR', jersey: '4', side: 'home' },
    t1: { short: 'S. Brown', name: 'S. Brown', pos: 'LB', jersey: '1', side: 'away' },
    t2: { short: 'Z. Bergmann', name: 'Z. Bergmann', pos: 'DL', jersey: '44', side: 'away' },
    qb: { short: 'J. Love', name: 'Jordan Love', pos: 'QB', jersey: '10', side: 'home' },
    te: { short: 'T. Kraft', name: 'Tucker Kraft', pos: 'TE', jersey: '85', side: 'home' },
    rb: { short: 'J. Jacobs', name: 'Josh Jacobs', pos: 'RB', jersey: '8', side: 'home' },
  }
  const game = { sport: 'cfb', id: '1', start: '', state: 'in', home: { id: 'h', abbr: 'BALL', short: 'Ball State', name: 'Ball State' }, away: { id: 'a', abbr: 'BUFF', short: 'Buffalo', name: 'Buffalo' } } as GameDetail['game']

  it('strips CFB jersey numbers and names the passer, receiver and tacklers on the last snap', () => {
    expect(stripJerseys('#6 K.Luster pass complete short to #4 T.Horton')).toBe('K.Luster pass complete short to T.Horton')
    const plays: Play[] = [play({
      id: 'p1', seq: 20, type: 'Pass Reception', text: '(01:04) No Huddle-Shotgun #6 K.Luster pass complete short to #4 T.Horton caught at UB33, for 0 yards to the UB32 (#1 S.Brown; #44 Z.Bergmann)',
      team: 'home',
    })]
    const got = lastPlayPersonnel({ plays, roster, game })!
    expect(got.label).toBe('Last play')
    expect(got.people.map(p => [p.role, p.short, p.id])).toEqual([
      ['QB', 'K. Luster', 'q'],
      ['Rec', 'T. Horton', 'r'],
      ['Tackle', 'S. Brown', 't1'],
      ['Tackle', 'Z. Bergmann', 't2'],
    ])
  })
  it('reads an NFL style completion and a rush, and never uses an On the field label', () => {
    const pass = lastPlayPersonnel({
      plays: [play({ id: 'p', seq: 1, type: 'Pass Reception', text: '(7:01) J.Love pass short right to T.Kraft for 9 yards', team: 'home' })],
      roster, game: { ...game!, sport: 'nfl' },
    })!
    expect(pass.label).toBe('Last play')
    expect(pass.people.map(p => p.role)).toEqual(['QB', 'Rec'])
    expect(pass.people.map(p => p.id)).toEqual(['qb', 'te'])
    const rush = lastPlayPersonnel({
      plays: [play({ id: 'p', seq: 1, type: 'Rush', text: '(6:50) J.Jacobs up the middle for 5 yards', team: 'home' })],
      roster, game: { ...game!, sport: 'nfl' },
    })!
    expect(rush.people.map(p => [p.role, p.id])).toEqual([['Rush', 'rb']])
  })
  it('collects this drive skill players from recent snaps, labeled This drive', () => {
    const plays: Play[] = [
      play({ id: '3', seq: 13, type: 'Pass Reception', text: 'J.Love pass short right to T.Kraft for 9 yards', team: 'home' }),
      play({ id: '2', seq: 12, type: 'Rush', text: 'J.Jacobs up the middle for 5 yards', team: 'home' }),
      play({ id: '1', seq: 11, type: 'Rush', text: 'J.Jacobs left end for 3 yards', team: 'home' }),
    ]
    const got = thisDrivePersonnel({ plays, roster, game, drive: { offense: 'home', startX: 40, segs: [], ballX: 55, redZone: false } })!
    expect(got.label).toBe('This drive')
    expect(got.snaps).toBe(3)
    expect(got.people.some(p => p.role === 'QB' && p.id === 'qb')).toBe(true)
    expect(got.people.some(p => p.role === 'Rush' && p.id === 'rb')).toBe(true)
    expect(got.people.some(p => p.role === 'Rec' && p.id === 'te')).toBe(true)
  })
  it('names the QB and sacker on a CFB sack, and the rusher plus Jr tacklers on a rush', () => {
    const sack = lastPlayPersonnel({
      plays: [play({ id: 'p', seq: 1, type: 'Sack', text: '(00:25) Shotgun #7 J.Wright sacked for loss of 5 yards to the UB39 (#25 M.Webster)', team: 'away' })],
      roster: { ...roster, w: { short: 'J. Wright', name: 'Jason Wright', pos: 'QB', jersey: '7', side: 'away' }, sw: { short: 'M. Webster', name: 'Mikeah Webster', pos: 'DL', jersey: '25', side: 'home' } },
      game,
    })!
    expect(sack.people.map(p => [p.role, p.short, p.id])).toEqual([
      ['QB', 'J. Wright', 'w'],
      ['Sack', 'M. Webster', 'sw'],
    ])
    const rush = lastPlayPersonnel({
      plays: [play({ id: 'p', seq: 1, type: 'Rush', text: '(00:19) No Huddle-Shotgun #22 C.Miller rush middle for 6 yards gain to the TOLEDO32 (#55 Z.Morris; #90 T.Passmore, Jr.)', team: 'away' })],
      roster: { ...roster, m: { short: 'C. Miller', name: 'C. Miller', pos: 'RB', jersey: '22', side: 'away' }, zm: { short: 'Z. Morris', name: 'Zakar Morris', pos: 'LB', jersey: '55', side: 'home' }, tp: { short: 'T. Passmore Jr.', name: 'T. Passmore Jr.', pos: 'DL', jersey: '90', side: 'home' } },
      game,
    })!
    expect(rush.people.map(p => [p.role, p.short, p.id])).toEqual([
      ['Rush', 'C. Miller', 'm'],
      ['Tackle', 'Z. Morris', 'zm'],
      ['Tackle', 'T. Passmore Jr.', 'tp'],
    ])
  })
  it('names the QB and intended target on an incomplete pass', () => {
    const got = lastPlayPersonnel({
      plays: [play({ id: 'p', seq: 1, type: 'Pass Incompletion', text: '(14:07) Shotgun #6 B.Salazar Jr pass incomplete short middle to #12 O.Smith Jr. thrown to SSU43', team: 'away' })],
      roster: { ...roster, bs: { short: 'B. Salazar Jr.', name: 'B. Salazar Jr.', pos: 'QB', jersey: '6', side: 'away' }, os: { short: 'O. Smith Jr.', name: 'O. Smith Jr.', pos: 'WR', jersey: '12', side: 'away' } },
      game,
    })!
    expect(got.people.map(p => [p.role, p.id])).toEqual([['QB', 'bs'], ['Target', 'os']])
  })
  it('skips this drive when there is only one snap', () => {
    const plays: Play[] = [play({ id: '1', seq: 1, type: 'Rush', text: 'J.Jacobs up the middle for 5 yards', team: 'home' })]
    expect(thisDrivePersonnel({ plays, roster, game, drive: { offense: 'home', startX: 40, segs: [], ballX: 50, redZone: false } })).toBeNull()
  })
})

describe('rosterIdOf', () => {
  it('matches a full name or a short name, and stays silent when two players share it', () => {
    const roster: GameDetail['roster'] = {
      '1': { short: 'J. Williams', name: 'Jaylin Williams', side: 'away' },
      '2': { short: 'K. Williams', name: 'Kenrich Williams', side: 'away' },
    }
    expect(rosterIdOf('Jaylin Williams', roster)).toBe('1')
    expect(rosterIdOf('Kenrich Williams', roster)).toBe('2')
    expect(rosterIdOf('J. Williams', roster)).toBe('1')
    expect(rosterIdOf('Williams', roster)).toBeUndefined()
  })
})
