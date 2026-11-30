// Direction of travel on the field for both offenses, from the real LAC @ BAL (MNF, Nov 16 2026) ESPN feeds.
// BAL is home (field x 0 = BAL goal), so BAL drives toward x = 100 (drawn on the LEFT), LAC toward x = 0 (drawn on the right).
import { describe, expect, it } from 'vitest'
import live from './__fixtures__/nfl-lacbal-live.json'
import { parseSummary, type Play } from './espn'
import { mergeFast, parseCorePlays } from './liveFeed'
import { applyFieldSituation, driveView, espnGain, teamSide } from './viz'

const HOME = '33', AWAY = '24'
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o))
const S = live.summary as any
const core = parseCorePlays(live.core, 'nfl', HOME, { home: 'BAL', away: 'LAC' })
const coreById = new Map(core.map(p => [p.id, p]))
const summaryPlays = parseSummary(clone(S), 'nfl').plays
const byText = (plays: Play[], frag: string) => { const p = plays.find(x => x.text.includes(frag)); if (!p) throw new Error(`no play ${frag}`); return p }
/** The summary as it looked with drive D holding only its first k plays */
const sliced = (D: number, k: number) => { const s = clone(S); const prev = s.drives.previous; s.drives = { previous: prev.slice(0, D), current: { ...prev[D], plays: prev[D].plays.slice(0, k) } }; return s }
const fx = (x: number) => 100 - x // LiveField: away drawn on the left

const CATCH = 'J.Brissett pass deep middle to R.Bateman to LAC 2 for 24 yards'
const HENRY_LOSS = 'D.Henry right tackle to BLT 43 for -3 yards'
const LAC_PASS = 'J.Herbert pass deep right to T.Harris pushed ob at BLT 26 for 22 yards'

describe('espnGain', () => {
  it('uses statYardage, then the text', () => {
    expect(espnGain({ statYardage: -3, text: 'for 3 yards' })).toBe(-3)
    expect(espnGain({ text: 'D.Henry right tackle to BLT 43 for -3 yards (T.Tart).' })).toBe(-3)
    expect(espnGain({ text: 'X sacked at BLT 7 for a loss of 8 yards' })).toBe(-8)
    expect(espnGain({ text: 'D.Henry right guard to LAC 37 for no gain' })).toBe(0)
    expect(espnGain({ text: 'Official Timeout' })).toBeUndefined()
  })
})

describe('teamSide', () => {
  it('reads summary ids and core-API $ref teams, never guessing away', () => {
    expect(teamSide({ id: '33' }, HOME)).toBe('home')
    expect(teamSide({ $ref: 'http://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/2026/teams/33?lang=en' }, HOME)).toBe('home')
    expect(teamSide({ $ref: 'http://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/2026/teams/24?lang=en' }, HOME)).toBe('away')
    expect(teamSide({ foo: 1 }, HOME)).toBeUndefined()
  })
})

describe.each([['summary', summaryPlays], ['core plays lane', core]] as const)('LAC @ BAL plays from the %s', (_, plays) => {
  it('BAL (home) 24-yd catch: 74 -> 98, +24, toward x=100 (drawn leftward)', () => {
    const p = byText(plays, CATCH)
    expect(p.team).toBe('home')
    expect(p.field).toMatchObject({ from: 74, to: 98, yards: 24, dir: 1, attackGoal: 100 })
    expect(fx(p.field!.to)).toBeLessThan(fx(p.field!.from))
  })
  it('BAL (home) Henry run for a 3-yd loss in Q2: 46 -> 43, tag -3 (was +3 live)', () => {
    const p = byText(plays, HENRY_LOSS)
    expect(p.team).toBe('home')
    expect(p.field).toMatchObject({ from: 46, to: 43, yards: -3, gain: -3, dir: -1 })
  })
  it('the tag number is ESPN’s own yards on every snap', () => {
    expect(byText(plays, CATCH).field?.gain).toBe(24)
    expect(byText(plays, 'J.Brissett sacked at BLT 7 for -2 yards').field?.gain).toBe(-2)
    expect(byText(plays, 'D.Henry right guard to LAC 37 for no gain').field?.gain).toBe(0)
    for (const q of plays) if (q.field?.gain !== undefined && /^(Rush|Pass Reception|Sack)$/.test(q.type)) expect(Math.sign(q.field.yards)).toBe(Math.sign(q.field.gain))
  })
  it('LAC (away) 22-yd catch: 48 -> 26, +22, toward x=0 (drawn rightward)', () => {
    const p = byText(plays, LAC_PASS)
    expect(p.team).toBe('away')
    expect(p.field).toMatchObject({ from: 48, to: 26, yards: 22, dir: -1, attackGoal: 0 })
    expect(fx(p.field!.to)).toBeGreaterThan(fx(p.field!.from))
  })
  it('runs both ways keep their sign', () => {
    expect(byText(plays, 'J.Herbert scrambles right end to LAC 43 for 3 yards').field).toMatchObject({ from: 60, to: 57, yards: 3, dir: -1 })
    expect(byText(plays, 'D.Henry right end to BLT 21 for -2 yards').field).toMatchObject({ from: 23, to: 21, yards: -2, dir: -1 })
  })
  it('a sack stays negative', () => {
    expect(byText(plays, 'J.Brissett sacked at BLT 7 for -2 yards').field).toMatchObject({ from: 9, to: 7, yards: -2 })
  })
  it('penalties: yards against the offense for either side, spot from BLT/LAC text', () => {
    const bal = byText(plays, 'False Start, 5 yards, enforced at LAC 21')
    expect(bal.field).toMatchObject({ from: 79, to: 74, yards: -5, dir: -1 })
    expect(bal.penalty).toMatchObject({ side: 'home', team: 'BAL', spotX: 79, yards: 5, noPlay: true })
    const lac = byText(plays, 'J.Herbert pass short right to D.Njoku to BLT 25 for 1 yard')
    expect(lac.field).toMatchObject({ from: 26, to: 31, yards: -5, dir: 1 })
  })
  it('scores fly to the right goal: BAL TD to 100, LAC TD and FG to 0', () => {
    expect(byText(plays, 'D.Henry right tackle for 2 yards, TOUCHDOWN').field).toMatchObject({ to: 100, touchdown: true })
    expect(byText(plays, 'J.Herbert scrambles up the middle for 22 yards, TOUCHDOWN').field).toMatchObject({ to: 0, touchdown: true })
    expect(byText(plays, 'C.Dicker 38 yard field goal is GOOD').field).toMatchObject({ to: 0, fieldGoal: true })
  })
  it('kickoffs and punts go the kicking team’s way', () => {
    expect(byText(plays, 'C.Dicker kicks 65 yards from LAC 35 to end zone').field).toMatchObject({ from: 65, to: 35, dir: -1 })
    expect(byText(plays, 'R.Eckley punts 35 yards to LAC 37').field).toMatchObject({ from: 28, to: 63, dir: 1 })
  })
})

describe('the newest play from the fast lane before the summary catches up', () => {
  const at = (D: number, k: number, frag: string) => {
    const d = parseSummary(sliced(D, k), 'nfl')
    const p = byText(core, frag)
    return { d, merged: mergeFast(d, [coreById.get(p.id)!]), p }
  }
  it('BAL catch: the ball, line of scrimmage and line to gain move to the catch end (LAC 2)', () => {
    const { d, merged } = at(6, 11, CATCH)
    expect(d.drive?.ballX).toBe(74) // the summary still has the snap
    expect(merged.plays[0].field).toMatchObject({ from: 74, to: 98, yards: 24 })
    expect(merged.drive).toMatchObject({ offense: 'home', ballX: 98, firstX: 100, downText: '1st & Goal at LAC 2' })
  })
  it('BAL Henry loss after the LAC punt: ball back to BLT 43, not ahead', () => {
    const { merged } = at(7, 6, HENRY_LOSS)
    expect(merged.plays[0].field).toMatchObject({ from: 46, to: 43, yards: -3, gain: -3 })
    expect(merged.drive).toMatchObject({ offense: 'home', ballX: 43, firstX: 56, downText: '2nd & 13 at BAL 43' })
  })
  it('LAC catch the other way: ball to BAL 26, first down at BAL 16', () => {
    const { d, merged } = at(1, 2, LAC_PASS)
    expect(d.drive?.offense).toBe('away')
    expect(merged.drive).toMatchObject({ offense: 'away', ballX: 26, firstX: 16 })
  })
  it('a stale situation still at the snap does not pull the ball back', () => {
    const { d, p } = at(6, 11, CATCH)
    const f = coreById.get(p.id)!
    const v = applyFieldSituation(d.drive, { downDistance: '2nd & 15 at LAC 26', possession: 'home' }, { type: f.type, text: f.text, team: f.team, field: f.field }, 'BAL', 'LAC')
    expect(v).toMatchObject({ ballX: 98, firstX: 100 })
  })
  it('a fresh situation still wins', () => {
    const { d, p } = at(6, 11, CATCH)
    const f = coreById.get(p.id)!
    const v = applyFieldSituation(d.drive, { downDistance: '1st & Goal at LAC 2', possession: 'home' }, { type: f.type, text: f.text, team: f.team, field: f.field }, 'BAL', 'LAC')
    expect(v).toMatchObject({ ballX: 98, firstX: 100 })
  })
  it('an incomplete pass leaves the ball at the snap', () => {
    const { merged } = at(6, 10, 'J.Brissett pass incomplete short right to J.Hill')
    expect(merged.drive).toMatchObject({ offense: 'home', ballX: 74 })
  })
})

describe('after a score', () => {
  it('no line to gain is drawn at the goal line before the kickoff', () => {
    const v = driveView(sliced(6, 13), HOME, 'BAL', 'LAC')
    expect(v?.hideFirst).toBe(true)
    expect(v?.firstX).toBeUndefined()
  })
  it('summary and fast-lane fields agree for every LAC @ BAL snap', () => {
    for (const p of summaryPlays) {
      const c = coreById.get(p.id)
      if (!c || !p.field) continue
      expect([p.id, c.team, c.field?.from, c.field?.to, c.field?.yards]).toEqual([p.id, p.team, p.field.from, p.field.to, p.field.yards])
    }
  })
})
