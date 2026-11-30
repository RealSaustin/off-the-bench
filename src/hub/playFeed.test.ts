import { describe, expect, it } from 'vitest'
import nbaSum from '../../scripts/fixtures/hub/nba-sum.json'
import nflSum from '../../scripts/fixtures/hub/nfl-sum.json'
import { parseSummary, spreadText, scoreboardUrl, type Play } from './espn'
import { buildPlayFeed, contextChips, elapsed, hoopsHeadline, nflHeadline, nflPeople, periodEndLabel, type PlayCard } from './playFeed'

let seq = 0
/** A basketball play; scores are the totals after it */
const P = (o: Partial<Play> & { home: number; away: number }): Play => ({
  id: String(++seq), seq, text: o.text ?? '', period: o.period ?? 1, clock: o.clock ?? '10:00', homeScore: o.home, awayScore: o.away,
  scoring: o.scoring ?? false, value: o.value, team: o.team, type: o.type ?? '', big: false, shooting: o.shooting ?? o.scoring ?? false, athleteId: o.athleteId,
})
const AB = { home: 'CLE', away: 'OKC' }

describe('basketball headlines', () => {
  it('reads distance and shot type', () => {
    expect(hoopsHeadline({ text: 'Meleek Thomas makes 24-foot three point jumper (James Harden assists)', type: 'Jump Shot' })).toBe('24-foot three')
    expect(hoopsHeadline({ text: 'Shai Gilgeous-Alexander makes 26-foot step back three point jumper', type: 'Step Back Jump Shot' })).toBe('26-foot step-back three')
    expect(hoopsHeadline({ text: 'Jalen Williams makes 17-foot pullup jump shot', type: 'Pullup Jump Shot' })).toBe('17-foot pull-up jumper')
    expect(hoopsHeadline({ text: 'Evan Mobley makes driving layup (James Harden assists)', type: 'Driving Layup Shot' })).toBe('Driving layup')
    expect(hoopsHeadline({ text: 'Chet Holmgren makes two point shot', type: 'Cutting Dunk Shot' })).toBe('Cutting dunk')
    expect(hoopsHeadline({ text: 'Jarrett Allen makes alley oop dunk shot (Darius Garland assists)', type: 'Alley Oop Dunk Shot' })).toBe('Alley-oop dunk')
    expect(hoopsHeadline({ text: 'James Harden makes 8-foot driving floating jump shot', type: 'Driving Floating Jump Shot' })).toBe('8-foot driving floater')
  })
  it('handles misses, free throws and non shots', () => {
    expect(hoopsHeadline({ text: 'Lu Dort misses 25-foot three point jumper', type: 'Jump Shot' })).toBe('Missed 25-foot three')
    expect(hoopsHeadline({ text: 'Isaiah Hartenstein makes free throw 2 of 2', type: 'Free Throw - 2 of 2' })).toBe('Free throw 2 of 2')
    expect(hoopsHeadline({ text: 'Isaiah Hartenstein misses free throw 1 of 2', type: 'Free Throw - 1 of 2' })).toBe('Missed free throw 1 of 2')
    expect(hoopsHeadline({ text: 'Evan Mobley defensive rebound', type: 'Defensive Rebound' })).toBe('Defensive rebound')
    expect(hoopsHeadline({ text: 'Jalen Williams bad pass (Evan Mobley steals)', type: 'Bad Pass\nTurnover' })).toBe('Bad pass turnover')
  })
})

describe('NFL headlines and people', () => {
  it('names the play', () => {
    expect(nflHeadline({ text: 'J.Goff pass short right to A.St. Brown for 42 yards, TOUCHDOWN.', type: 'Passing Touchdown' })).toBe('42-yd TD pass')
    expect(nflHeadline({ text: 'J.Gibbs up the middle for 30 yards, TOUCHDOWN.', type: 'Rushing Touchdown' })).toBe('30-yd TD run')
    expect(nflHeadline({ text: '(Shotgun) J.Goff pass short left intended for J.Williams INTERCEPTED by J.Pierre at MIN 46.', type: 'Pass Interception Return' })).toBe('Interception')
    expect(nflHeadline({ text: 'J.Goff sacked at MIN 39 for -3 yards (A.Van Ginkel).', type: 'Sack' })).toBe('Sack, 3-yd loss')
    expect(nflHeadline({ text: 'J.Bates 48 yard field goal is GOOD, Center-H.Hatten.', type: 'Field Goal Good' })).toBe('48-yd field goal')
    expect(nflHeadline({ text: 'W.Reichard 57 yard field goal is No Good, Wide Right.', type: 'Field Goal Missed' })).toBe('Missed 57-yd field goal')
    expect(nflHeadline({ text: 'K.Murray pass short right to B.Yurosek to DET 41 for 24 yards (R.McCreary).', type: 'Pass Reception' })).toBe('24-yd catch')
    expect(nflHeadline({ text: '(Shotgun) A.Jones up the middle to DET 38 for 3 yards (J.Campbell).', type: 'Rush' })).toBe('3-yd run')
    expect(nflHeadline({ text: '(Shotgun) J.Goff pass deep middle to A.St. Brown for 24 yards, TOUCHDOWN.The Replay Official reviewed the pass completion ruling, and the play was REVERSED.(Shotgun) J.Goff pass incomplete deep middle to A.St. Brown.', type: 'Pass Incompletion' })).toBe('Incomplete pass')
    expect(nflHeadline({ text: 'J.Fox punts 39 yards to MIN 10, fair catch by M.Price.', type: 'Punt' })).toBe('39-yd punt')
  })
  it('finds who the play is about', () => {
    expect(nflPeople('K.Murray pass short right to B.Yurosek to DET 41 for 24 yards (R.McCreary).', 'Pass Reception')).toEqual({ hero: 'B.Yurosek', helper: 'K.Murray', helperRole: 'pass' })
    expect(nflPeople('J.Goff pass short right to A.St. Brown for 12 yards, TOUCHDOWN.', 'Passing Touchdown').hero).toBe('A.St. Brown')
    expect(nflPeople('J.Goff sacked at MIN 39 for -3 yards (A.Van Ginkel).', 'Sack')).toEqual({ hero: 'A.Van Ginkel', helper: 'J.Goff', helperRole: 'sacked' })
    expect(nflPeople('J.Goff sacked at DET 45 for -6 yards (sack split by A.Van Ginkel and T.Ingram-Dawkins).', 'Sack').hero).toBe('A.Van Ginkel')
    expect(nflPeople('(Shotgun) J.Goff pass short left intended for J.Williams INTERCEPTED by J.Pierre at MIN 46.', 'Pass Interception Return').hero).toBe('J.Pierre')
    expect(nflPeople('(Shotgun) W.Milum reported in as eligible. Direct snap to C.Rodriguez.  C.Rodriguez right guard for 2 yards, TOUCHDOWN.', 'Rushing Touchdown').hero).toBe('C.Rodriguez')
    expect(nflPeople('(Shotgun) C.Vinson reported in as eligible.  J.Hill right tackle for 65 yards, TOUCHDOWN.', 'Rushing Touchdown').hero).toBe('J.Hill')
  })
})

describe('context chips', () => {
  it('finds a scoring run', () => {
    const plays = [
      P({ home: 2, away: 0, scoring: true, value: 2, team: 'home' }),
      P({ home: 2, away: 3, scoring: true, value: 3, team: 'away', text: 'x makes 25-foot three point jumper' }),
      P({ home: 2, away: 5, scoring: true, value: 2, team: 'away' }),
      P({ home: 4, away: 5, scoring: true, value: 2, team: 'home' }),
      P({ home: 4, away: 8, scoring: true, value: 3, team: 'away', text: 'x makes 24-foot three point jumper' }),
      P({ home: 4, away: 10, scoring: true, value: 2, team: 'away' }),
      P({ home: 4, away: 13, scoring: true, value: 3, team: 'away', text: 'x makes 26-foot three point jumper' }),
    ]
    expect(contextChips(plays, 6, 'nba', AB)).toContain('OKC 13-2 run')
    expect(contextChips(plays, 0, 'nba', AB)).toEqual(['CLE take the lead'])
    expect(contextChips(plays, 1, 'nba', AB)).toContain('Lead change')
  })
  it('counts straight made threes and the gap since the last one', () => {
    const three = (home: number, clock: string, made = true) => P({ home, away: 0, team: 'home', scoring: made, value: made ? 3 : undefined, shooting: true, clock, text: `x ${made ? 'makes' : 'misses'} 25-foot three point jumper` })
    const a = [three(3, '11:00'), three(3, '10:00', false), three(6, '9:00'), three(9, '8:00'), three(12, '7:00')]
    expect(contextChips(a, 4, 'nba', AB)).toContain('3 straight made CLE threes')
    const b = [three(3, '11:30'), P({ home: 5, away: 0, team: 'home', scoring: true, value: 2, clock: '9:00' }), three(8, '4:02')]
    expect(contextChips(b, 2, 'nba', AB)).toContain('First CLE three in 7:28')
  })
  it('ties, largest lead and point milestones', () => {
    const t = [P({ home: 0, away: 2, scoring: true, value: 2, team: 'away' }), P({ home: 2, away: 2, scoring: true, value: 2, team: 'home' })]
    expect(contextChips(t, 1, 'nba', AB)).toContain('Ties it at 2')
    const m = [P({ home: 18, away: 9, scoring: true, value: 2, team: 'home', athleteId: 'a' }), P({ home: 20, away: 9, scoring: true, value: 2, team: 'home', athleteId: 'a' })]
    expect(contextChips(m, 1, 'nba', AB)).toContain('Largest lead, 11')
    const pts = Array.from({ length: 10 }, (_, k) => P({ home: (k + 1) * 2, away: 30, scoring: true, value: 2, team: 'home', athleteId: 'p' }))
    expect(contextChips(pts, 9, 'nba', AB)).toContain('Reaches 20 points')
    expect(contextChips(pts, 8, 'nba', AB)).not.toContain('Reaches 20 points')
  })
  it('never adds chips to plays that did not score', () => {
    expect(contextChips([P({ home: 0, away: 0, text: 'x misses 25-foot three point jumper', team: 'home' })], 0, 'nba', AB)).toEqual([])
  })
  it('periods and clocks', () => {
    expect(elapsed('nba', 2, '6:00')).toBe(720 + 360)
    expect(periodEndLabel('nba', 3)).toBe('End of 3rd')
    expect(periodEndLabel('nba', 2)).toBe('Halftime')
    expect(periodEndLabel('cbb', 1)).toBe('Halftime')
    expect(periodEndLabel('nba', 5)).toBe('End of OT')
  })
})

describe('the game feed from saved ESPN games', () => {
  it('NBA: headlines, running points, assists and dividers', () => {
    const d = parseSummary(nbaSum, 'nba')
    const f = buildPlayFeed(d, 'nba')
    const cards = f.filter((x): x is PlayCard => x.kind === 'play')
    expect(cards.length).toBeGreaterThan(50)
    expect(f.filter(x => x.kind === 'divider').map(x => (x as { label: string }).label)).toEqual(expect.arrayContaining(['End of 1st', 'Halftime', 'End of 3rd']))
    const major = cards.filter(c => c.major)
    expect(major.length).toBeGreaterThan(20)
    expect(major.every(c => c.play.scoring || c.play.big)).toBe(true)
    // running points never go down for a player, oldest to newest
    const seen = new Map<string, number>()
    for (const c of [...cards].reverse()) if (c.player && c.line && c.play.scoring) { const n = Number(c.line.split(' ')[0]); expect(n).toBeGreaterThanOrEqual(seen.get(c.player.id) ?? 0); seen.set(c.player.id, n) }
    // the final card's points match the box score
    const box = d.box.flatMap(t => t.groups.flatMap(g => g.athletes.map(a => ({ id: a.id, pts: Number(a.stats[g.labels.indexOf('PTS')]) }))))
    const top = box.sort((a, b) => b.pts - a.pts)[0]
    expect(seen.get(top.id)).toBe(top.pts)
    expect(cards.some(c => c.assist?.startsWith('Assist: '))).toBe(true)
  })
  it('NFL: headlines and receivers resolved to the roster', () => {
    const d = parseSummary(nflSum, 'nfl')
    const cards = buildPlayFeed(d, 'nfl').filter((x): x is PlayCard => x.kind === 'play')
    const tds = cards.filter(c => /TD (pass|run)$/.test(c.headline))
    expect(tds.length).toBeGreaterThan(0)
    expect(tds.every(c => c.major)).toBe(true)
    expect(cards.filter(c => c.player?.headshot).length).toBeGreaterThan(10)
  })
})

describe('scores helpers', () => {
  it('spread text and NFL week urls', () => {
    expect(spreadText('NOP -5.5')).toBe('NOP by 5.5')
    expect(spreadText('EVEN')).toBe("Pick'em")
    expect(spreadText(undefined)).toBeUndefined()
    expect(scoreboardUrl('nfl', undefined, 9)).toContain('seasontype=2&week=9')
  })
})
