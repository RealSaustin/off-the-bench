import { describe, expect, it } from 'vitest'
import nfl from './__fixtures__/espnstyle-nfl.json'
import cfb from './__fixtures__/espnstyle-cfb.json'
import cbb from './__fixtures__/espnstyle-cbb.json'
import nba from './__fixtures__/espnstyle-nba.json'
import { parseSummary, realDown, type Play } from './espn'
import { buildPlayFeed, nflHeadline } from './playFeed'
import { chartShots, driveGroups, driveLine, filterShots, gameFlow, hoopsReplaySteps, inMode, involvedPlayers, isSnap, NO_SHOT_FILTER, periodsOf, replayDrives, replaySteps, shooters, wpMove } from './espnStyle'

const dN = parseSummary(nfl, 'nfl'), dC = parseSummary(cfb, 'cfb'), dB = parseSummary(cbb, 'cbb'), dA = parseSummary(nba, 'nba')

describe('realDown', () => {
  it('keeps real downs, drops the down 0 "& Goal"', () => {
    expect(realDown('1st & 10')).toBe('1st & 10')
    expect(realDown('2nd & Goal at DET 4')).toBe('2nd & Goal at DET 4')
    expect(realDown(' & Goal')).toBeUndefined()
    expect(realDown('& Goal')).toBeUndefined()
    expect(realDown(undefined)).toBeUndefined()
  })
  it('no parsed play carries a stray "& Goal"', () => {
    for (const d of [dN, dC]) for (const p of d.plays) { if (p.down) expect(p.down).toMatch(/^(1st|2nd|3rd|4th)/); if (p.spotText) expect(p.spotText).toMatch(/^(1st|2nd|3rd|4th)/) }
    const tw = dC.plays.find(p => /two point pass/i.test(p.type))!
    expect(tw).toBeTruthy()
    expect(tw.down).toBeUndefined()
    // timeouts keep a real down when ESPN sends one ("1st & 10"); the down 0 "& Goal" ones carry none
    for (const p of [...dN.plays, ...dC.plays].filter(p => /timeout/i.test(p.type))) if (p.down) expect(p.down).toMatch(/^(1st|2nd|3rd|4th) &/)
  })
})

describe('two point headline', () => {
  it('never "Catch"', () => {
    const tw = dC.plays.find(p => /two point pass/i.test(p.type))!
    expect(nflHeadline(tw)).toMatch(/^2-pt/)
    expect(nflHeadline({ type: 'Two Point Pass', text: 'Bryce Underwood Pass to Jalen Hoffman for Two-Point Conversion', scoring: true })).toBe('2-pt conversion pass')
    expect(nflHeadline({ type: 'Two Point Rush', text: 'TWO-POINT CONVERSION ATTEMPT. J.Gibbs rushes up the middle. ATTEMPT FAILS.' })).toBe('2-pt try failed')
    expect(nflHeadline({ type: 'Fumble Recovery (Own)', text: '#10 M.Iamaleava pass attempt failed' })).toBe('2-pt try failed')
    expect(nflHeadline({ type: 'Pass Reception', text: 'K.Murray pass short right to B.Yurosek to DET 41 for 24 yards (R.McCreary).' })).toBe('24-yd catch')
  })
})

describe('drives', () => {
  it('parses every ESPN drive once, oldest first, current marked', () => {
    const ds = dN.drives!
    expect(ds.length).toBeGreaterThan(5)
    expect(new Set(ds.map(d => d.id)).size).toBe(ds.length)
    expect(ds.filter(d => d.current).length).toBeLessThanOrEqual(1)
    for (const d of ds.filter(x => !x.current)) expect(d.result).toBeTruthy()
    expect(driveLine(ds[0])).toMatch(/plays?, /)
    for (const p of dN.plays) if (isSnap(p)) expect(p.driveId).toBeTruthy()
  })
  it('groups plays by drive, newest first, score after from ESPN', () => {
    const g = driveGroups(dN.plays, dN.drives)
    expect(g.length).toBeGreaterThan(5)
    expect(g.flatMap(x => x.plays).length).toBe(dN.plays.length)
    const last = g.at(-1)!
    expect(last.plays.at(-1)!.seq).toBe(Math.min(...dN.plays.map(p => p.seq)))
    for (const x of g) expect(x.away).toBe(x.plays[0]?.awayScore ?? x.away)
  })
  it('fast lane plays not yet tied to a drive sit on top as pending, never guessed in', () => {
    const top = dN.plays[0]
    const fresh: Play = { ...top, id: 'fast1', seq: top.seq + 1, driveId: undefined }
    const g = driveGroups([fresh, ...dN.plays], dN.drives)
    expect(g[0].pending).toBe(true)
    expect(g[0].plays.map(p => p.id)).toEqual(['fast1'])
  })
})

describe('replay', () => {
  it('steps through one drive oldest first on real spots only', () => {
    const ds = replayDrives(dN.plays, dN.drives)
    expect(ds.length).toBeGreaterThan(3)
    const steps = replaySteps(dN.plays, ds[1])
    expect(steps.length).toBeGreaterThan(0)
    for (let i = 1; i < steps.length; i++) expect(steps[i].seq).toBeGreaterThan(steps[i - 1].seq)
    for (const s of steps) expect(s.driveId).toBe(ds[1].id)
    expect(steps.filter(s => s.field).length).toBeGreaterThan(0)
  })
  it('basketball replay uses only shots with an ESPN coordinate, no free throws', () => {
    const st = hoopsReplaySteps(dA.plays)
    expect(st.length).toBeGreaterThan(50)
    for (const p of st) { expect(p.spot).toBeTruthy(); expect(/free throw/i.test(p.type + p.text)).toBe(false) }
  })
})

describe('shot chart', () => {
  it('cbb free throws carry no spot (ESPN sends 25,0 for them)', () => {
    const ft = dB.plays.filter(p => /free throw/i.test(p.type + ' ' + p.text))
    expect(ft.length).toBeGreaterThan(10)
    for (const p of ft) expect(p.spot).toBeNull()
  })
  it('filters by period, result and player', () => {
    const all = chartShots(dA.plays)
    const ps = periodsOf(all)
    expect(ps[0]).toBe(1)
    const q1 = filterShots(all, { ...NO_SHOT_FILTER, period: 1 })
    expect(q1.every(p => p.period === 1)).toBe(true)
    const made = filterShots(all, { ...NO_SHOT_FILTER, result: 'made' })
    const miss = filterShots(all, { ...NO_SHOT_FILTER, result: 'missed' })
    expect(made.length + miss.length).toBe(all.length)
    const top = shooters(all, dA.roster, 'both')[0]
    expect(filterShots(all, { ...NO_SHOT_FILTER, player: top.id }).length).toBe(top.n)
  })
})

describe('game flow and win chance', () => {
  it('ends at the final score and counts lead changes', () => {
    const f = gameFlow(dB.plays, 'cbb')!
    const last = dB.plays[0]
    expect(f.pts.at(-1)).toMatchObject({ home: last.homeScore, away: last.awayScore })
    expect(f.leadChanges).toBeGreaterThanOrEqual(0)
    for (let i = 1; i < f.pts.length; i++) expect(f.pts[i].t).toBeGreaterThanOrEqual(f.pts[i - 1].t)
  })
  it('lead change math', () => {
    const mk = (h: number, a: number, i: number) => ({ id: String(i), seq: i, period: 1, clock: `${20 - i}:00`, homeScore: h, awayScore: a } as Play)
    const f = gameFlow([mk(2, 0, 1), mk(2, 2, 2), mk(2, 5, 3), mk(4, 5, 4), mk(6, 5, 5)].reverse(), 'cbb')!
    expect(f.ties).toBe(1)
    expect(f.leadChanges).toBe(2)
    expect(f.maxLead).toEqual({ home: 2, away: 3 })
  })
  it('win chance move uses ESPN values only', () => {
    const i = dN.plays.findIndex((p, k) => typeof p.homeWinPct === 'number' && k < dN.plays.length - 1)
    const m = wpMove(dN.plays, i)!
    expect(m.pct).toBeGreaterThanOrEqual(50)
    expect(wpMove([{ ...dN.plays[0], homeWinPct: undefined }], 0)).toBeNull()
  })
})

describe('feed modes and players', () => {
  it('scoring mode is ESPN scoring plays only', () => {
    const f = buildPlayFeed(dN, 'nfl').filter((e): e is Extract<typeof e, { kind: 'play' }> => e.kind === 'play')
    const sc = f.filter(e => inMode(e, 'scoring'))
    expect(sc.every(e => e.play.scoring)).toBe(true)
    expect(f.filter(e => inMode(e, 'all')).length).toBe(f.length)
  })
  it('involved players come from the roster, capped at 3', () => {
    const p = dA.plays.find(x => x.scoring && x.assistId)!
    const ip = involvedPlayers(dA, p, 'nba')
    expect(ip.length).toBeGreaterThan(0)
    expect(ip.length).toBeLessThanOrEqual(3)
    expect(ip[0].id).toBe(p.athleteId)
    expect(ip[0].line).toMatch(/PTS/)
    const rec = dN.plays.find(x => /pass .* to .* for \d+ yards/i.test(x.text) && !/incomplete/i.test(x.text))!
    const fp = involvedPlayers(dN, rec, 'nfl')
    expect(fp.length).toBeGreaterThanOrEqual(1)
  })
})
