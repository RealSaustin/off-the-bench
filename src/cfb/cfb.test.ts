import { describe, expect, it } from 'vitest'
import { parseBox, splitEff, guessPos } from '../../pipeline/cfb/box'
import { cfbConfId, cfbPollRank, type CfbEspnGame } from '../../pipeline/cfb/espn'
import { CFB_MKT_BLEND, biasNflSummary, pmfMeanOf } from '../calibration/propBias'
import { pmfFrom, type Pmf } from '../sim/pmf'
import type { NflSummary } from '../nfl/summary'

describe('CFB box parser', () => {
  it('parses completion splits', () => {
    expect(splitEff('22/35')).toEqual([22, 35])
    expect(splitEff('8-12')).toEqual([8, 12])
    expect(splitEff('')).toEqual([0, 0])
  })
  it('guesses positions from usage when ESPN leaves them blank', () => {
    expect(guessPos('', { passAtt: 25, rushAtt: 4, rec: 0 })).toBe('QB')
    expect(guessPos('', { passAtt: 0, rushAtt: 18, rec: 2 })).toBe('RB')
    expect(guessPos('WR', { passAtt: 0, rushAtt: 0, rec: 6 })).toBe('WR')
    expect(guessPos('PK', { passAtt: 0, rushAtt: 0, rec: 0 })).toBe('K')
  })
  it('reads team passing, rushing and opponent sacks from an ESPN-shaped box', () => {
    const g: CfbEspnGame = {
      id: '1', kickoff: '2026-09-05T19:00Z', status: 'STATUS_FINAL', week: 1, season: 2026, seasontype: 2,
      home: { id: '10', abbr: 'HOM', name: 'Home', short: 'Home', logo: '', color: '#000', fbs: true },
      away: { id: '20', abbr: 'AWY', name: 'Away', short: 'Away', logo: '', color: '#111', fbs: true },
      venue: 'Stadium', indoor: false, neutral: false, weather: null, odds: null, hs: 31, as: 17,
    }
    const summary = {
      pickcenter: [{ overUnder: 52.5, spread: 7.5, homeTeamOdds: { favorite: true, moneyLine: -280 }, awayTeamOdds: { moneyLine: 230 } }],
      boxscore: {
        teams: [
          { team: { id: '10' }, statistics: [
            { name: 'firstDowns', displayValue: '22' },
            { name: 'completionAttempts', displayValue: '18/28' },
            { name: 'netPassingYards', displayValue: '245' },
            { name: 'rushingYards', displayValue: '160' },
            { name: 'rushingAttempts', displayValue: '35' },
            { name: 'turnovers', displayValue: '1' },
            { name: 'interceptions', displayValue: '1' },
          ] },
          { team: { id: '20' }, statistics: [
            { name: 'completionAttempts', displayValue: '14/30' },
            { name: 'netPassingYards', displayValue: '180' },
            { name: 'rushingYards', displayValue: '90' },
            { name: 'rushingAttempts', displayValue: '28' },
          ] },
        ],
        players: [
          { team: { id: '10' }, statistics: [
            { name: 'passing', keys: ['completions/passingAttempts', 'passingYards', 'passingTouchdowns', 'interceptions'], athletes: [
              { athlete: { id: 'q1', displayName: 'Home QB' }, stats: ['18/28', '245', '2', '1'] },
            ] },
            { name: 'rushing', keys: ['rushingAttempts', 'rushingYards', 'rushingTouchdowns', 'longRushing'], athletes: [
              { athlete: { id: 'r1', displayName: 'Home RB' }, stats: ['22', '110', '1', '32'] },
            ] },
            { name: 'receiving', keys: ['receptions', 'receivingYards', 'receivingTouchdowns', 'longReception'], athletes: [
              { athlete: { id: 'w1', displayName: 'Home WR' }, stats: ['6', '88', '1', '27'] },
            ] },
            { name: 'defensive', keys: ['sacks'], athletes: [{ athlete: { id: 'd1' }, stats: ['3'] }] },
          ] },
          { team: { id: '20' }, statistics: [
            { name: 'passing', keys: ['completions/passingAttempts', 'passingYards', 'passingTouchdowns', 'interceptions'], athletes: [
              { athlete: { id: 'q2', displayName: 'Away QB' }, stats: ['14/30', '180', '1', '0'] },
            ] },
            { name: 'defensive', keys: ['sacks'], athletes: [{ athlete: { id: 'd2' }, stats: ['2'] }] },
          ] },
        ],
      },
    }
    const parsed = parseBox(g, summary)
    expect(g.odds?.total).toBe(52.5)
    expect(g.odds?.spreadHome).toBe(-7.5)
    const home = parsed.teams.find(t => t.teamId === '10')!
    const away = parsed.teams.find(t => t.teamId === '20')!
    expect(home.passAtt).toBe(28)
    expect(home.passYds).toBe(245)
    expect(home.rushYds).toBe(160)
    expect(home.sacks).toBe(2) // sacks taken = opponent defensive sacks
    expect(away.sacks).toBe(3)
    const qb = parsed.players.find(p => p.playerId === 'q1')!
    expect(qb.pos).toBe('QB')
    expect(qb.passYds).toBe(245)
    const wr = parsed.players.find(p => p.playerId === 'w1')!
    expect(wr.pos).toBe('WR')
    expect(wr.recYds).toBe(88)
  })
})

function around(mu: number, n = 400): Pmf {
  const xs = Array.from({ length: n }, (_, i) => mu + ((i % 11) - 5))
  return pmfFrom(xs)
}

describe('CFB market blend', () => {
  it('moves a timid favorite toward the book and leaves NFL totals alone when sport is not cfb', () => {
    const prev = { ...CFB_MKT_BLEND }
    CFB_MKT_BLEND.margin = 0.5
    CFB_MKT_BLEND.total = 0.4
    try {
      const home = around(28), away = around(24), total = around(52), margin = around(4)
      const raw = {
        n: home.n, homeWin: 0.6, tie: 0, ot: 0,
        home: { G: home } as NflSummary['home'],
        away: { G: away } as NflSummary['away'],
        total: { G: total } as NflSummary['total'],
        margin: { G: margin } as NflSummary['margin'],
        firstTeam: [0, 0, 0] as [number, number, number], firstType: [0, 0, 0] as [number, number, number], firstTypeBy: [], firstTd: {}, lastTd: {}, firstTdTeam: [0, 0, 0] as [number, number, number],
        tdTotal: total, highQuarter: [], players: [], g: {}, team: { sacks: [total, total] as [Pmf, Pmf], ints: [total, total] as [Pmf, Pmf], takeaways: [total, total] as [Pmf, Pmf] },
      }
      const s = biasNflSummary(structuredClone(raw), -14.5, { sport: 'cfb', total: 58 })
      expect(pmfMeanOf(s.margin.G)).toBeCloseTo(pmfMeanOf(raw.margin.G) + 0.5 * (14.5 - pmfMeanOf(raw.margin.G)), 1)
      expect(pmfMeanOf(s.total.G)).toBeCloseTo(pmfMeanOf(raw.total.G) + 0.4 * (58 - pmfMeanOf(raw.total.G)), 1)
      expect(s.homeWin).toBeGreaterThan(raw.homeWin)
      const nfl = biasNflSummary(structuredClone(raw), -14.5)
      expect(pmfMeanOf(nfl.margin.G)).toBeCloseTo(pmfMeanOf(raw.margin.G), 6)
    } finally {
      CFB_MKT_BLEND.margin = prev.margin
      CFB_MKT_BLEND.total = prev.total
    }
  })
})

describe('CFB scoreboard rank and conference', () => {
  it('keeps poll ranks 1-25 and drops ESPN\'s unranked 99', () => {
    expect(cfbPollRank({ curatedRank: { current: 7 } })).toBe(7)
    expect(cfbPollRank({ curatedRank: { current: 25 } })).toBe(25)
    expect(cfbPollRank({ curatedRank: { current: 99 } })).toBeUndefined()
    expect(cfbPollRank({ rank: 3 })).toBe(3)
    expect(cfbPollRank({})).toBeUndefined()
  })
  it('reads ESPN conferenceId from the competitor team', () => {
    expect(cfbConfId({ team: { conferenceId: 8 } })).toBe('8')
    expect(cfbConfId({ team: { conferenceId: '5' } })).toBe('5')
    expect(cfbConfId({ team: {} })).toBeUndefined()
  })
})
