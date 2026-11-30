import { describe, expect, it } from 'vitest'
import fx from './__fixtures__/incomplete-plays-20261121.json'
import { INC_DEPTH, INC_LANE, incompleteAim, incompleteTarget, playFieldOf, statedThrowX, throwTokenSide } from './viz'

// every text below is verbatim ESPN play-by-play (site API summary), see __fixtures__/incomplete-plays-20261121.json
describe('incompleteTarget: real ESPN NFL wording', () => {
  it('reads depth, lane and the receiver last name', () => {
    expect(incompleteTarget('Pass Incompletion', 'D.Jones pass incomplete deep left to Q.Watkins.')).toEqual({ depth: 'deep', lane: 'left', receiver: 'Watkins' })
    expect(incompleteTarget('Pass Incompletion', '(Shotgun) D.Jones pass incomplete short middle to J.Taylor.')).toEqual({ depth: 'short', lane: 'middle', receiver: 'Taylor' })
    expect(incompleteTarget('Pass Incompletion', '(Shotgun) D.Lock pass incomplete short left to J.Smith-Njigba [T.Hemingway].')).toEqual({ depth: 'short', lane: 'left', receiver: 'Smith-Njigba' })
    expect(incompleteTarget('Pass Incompletion', '(Shotgun) T.DeVito pass incomplete short left to E.Chism (B.Branch).')?.receiver).toBe('Chism')
  })
  it('keeps the direction when no receiver is named', () => {
    expect(incompleteTarget('Pass Incompletion', 'J.Brissett pass incomplete short right.')).toEqual({ depth: 'short', lane: 'right' })
  })
  it('no arrow for spikes, flags, grounding, interceptions or no direction', () => {
    expect(incompleteTarget('Pass Incompletion', '(No Huddle) J.Brissett spiked the ball to stop the clock.')).toBeNull()
    expect(incompleteTarget('Penalty', '(Shotgun) T.DeVito pass incomplete deep right to D.Douglas.PENALTY on DET-E.Rakestraw, Defensive Pass Interference, 30 yards, enforced at NE 16 - No Play.')).toBeNull()
    expect(incompleteTarget('Pass Incompletion', 'J.Allen pass incomplete short right [A.Van Ginkel].PENALTY on BUF-J.Allen, Intentional Grounding, 13 yards, enforced at MIN 23.')).toBeNull()
    expect(incompleteTarget('Pass Incompletion', '(Shotgun) C.Stroud pass short middle intended for T.Dell INTERCEPTED by C.Bynum at HST 38. C.Bynum to HST 35 for 3 yards (X.Hutchinson).')).toBeNull()
    expect(incompleteTarget('Pass Incompletion', '(Shotgun) C.Ward pass incomplete short right to E.Ayomanor.Tennessee challenged the incomplete pass ruling, and the play was Upheld. The ruling on the field stands. (Timeout #1.)')?.receiver).toBe('Ayomanor')
    expect(incompleteTarget('Pass Incompletion', 'C.Wentz pass incomplete short right to J.Jefferson.Buffalo challenged the forward pass ruling, and the play was REVERSED.C.Wentz FUMBLES (Aborted) at MIN 43, RECOVERED by BUF-G.Rousseau at MIN 44.')).toBeNull()
    expect(incompleteTarget('Two-point Conversion', 'TWO-POINT CONVERSION ATTEMPT. K.McCord pass to G.Dulcich is incomplete. ATTEMPT FAILS.')).toBeNull()
  })
})

describe('incompleteTarget: real ESPN CFB wording', () => {
  it('skips jersey numbers and suffixes, keeps two-word surnames', () => {
    expect(incompleteTarget('Pass Incompletion', '(01:25) Shotgun #10 C.Veltkamp pass incomplete deep middle to #86 O.Pollock thrown to USF30')).toEqual({ depth: 'deep', lane: 'middle', receiver: 'Pollock' })
    expect(incompleteTarget('Pass Incompletion', '(07:54) Shotgun #14 T.Dieffenbach pass incomplete short middle to #2 B.Rowe Jr. thrown to MIC34')?.receiver).toBe('Rowe')
    expect(incompleteTarget('Pass Incompletion', '(06:49) Shotgun #2 N.Hayes pass incomplete short right to #17 I.St. Romain thrown to NDSU37')?.receiver).toBe('St. Romain')
    expect(incompleteTarget('Pass Incompletion', '(13:50) Shotgun #9 H.Brown pass incomplete short left to #2 R.Vander Zee thrown to IOWA47 broken up by #26 I.Kante')?.receiver).toBe('Vander Zee')
    expect(incompleteTarget('Pass Incompletion', '(02:49) Shotgun #17 L.Kromenhoek pass incomplete short right to #0 C.Seldon thrown to USF28 broken up by #24 A.Ware')).toEqual({ depth: 'short', lane: 'right', receiver: 'Seldon' })
  })
  it('direction without a receiver (QB hurried)', () => {
    expect(incompleteTarget('Pass Incompletion', '(02:21) No Huddle-Shotgun #10 C.Veltkamp pass incomplete short left thrown to USF10 QB hurried by #45 M.Oxley')).toEqual({ depth: 'short', lane: 'left' })
  })
  it('no arrow for spikes, grounding or flags', () => {
    expect(incompleteTarget('Pass Incompletion', '(00:04) No Huddle #14 A.Daniels pass incomplete, Spike')).toBeNull()
    expect(incompleteTarget('Sack', '(13:45) #1 D.Williams Jr. pass incomplete short left thrown to IND45 QB hurried by #9 S.Daley PENALTY WASH Intentional Grounding (#1 D.Williams Jr.)')).toBeNull()
    expect(incompleteTarget('Penalty', '(02:04) Shotgun #1 D.Williams Jr. pass incomplete deep right to #8 C.Lawson thrown to IND00 PENALTY IND Roughing The Passer (#9 S.Daley) 15 yards from IND49 to IND34, 1ST DOWN. NO PLAY')).toBeNull()
  })
  it('a throwaway needs a direction and a receiver', () => {
    expect(incompleteTarget('Pass Incompletion', 'X.Passer pass incomplete short right thrown away')).toBeNull()
    expect(incompleteTarget('Pass Incompletion', 'X.Passer pass incomplete short right intended for J.Smith thrown away')?.receiver).toBe('Smith')
    expect(incompleteTarget('Pass Incompletion', 'X.Passer pass incomplete intended for J.Smith')).toBeNull()
  })
})

describe('incompleteTarget over all real fixture plays', () => {
  it('parses most, never returns a junk name', () => {
    const plays = fx.plays
    const got = plays.map(p => incompleteTarget(p.type, p.text))
    const withDir = got.filter(Boolean).length
    expect(plays.length).toBeGreaterThan(1000)
    expect(withDir / plays.length).toBeGreaterThan(0.85)
    for (const t of got) if (t?.receiver) expect(t.receiver).toMatch(/^(?:St\. )?[A-Z][A-Za-z'-]+(?: [A-Z][A-Za-z'-]+)?$/)
    // nothing with a flag, a spike or a pick gets an arrow
    plays.forEach((p, i) => { if (/penalty|spike|intercept/i.test(`${p.type} ${p.text}`)) expect(got[i]).toBeNull() })
  })
})

describe('incompleteAim', () => {
  const mid = 26.65
  it('goes from the line toward the goal the offense attacks', () => {
    expect(incompleteAim(40, 100, { depth: 'short', lane: 'middle' }, mid)).toEqual({ x: 40 + INC_DEPTH.short, y: mid })
    expect(incompleteAim(40, 0, { depth: 'deep', lane: 'middle' }, mid)).toEqual({ x: 40 - INC_DEPTH.deep, y: mid })
  })
  it('clamps to the back of the end zone', () => {
    expect(incompleteAim(95, 100, { depth: 'deep', lane: 'left' }, mid).x).toBe(110)
    expect(incompleteAim(4, 0, { depth: 'deep', lane: 'left' }, mid).x).toBe(-10)
  })
  it("left and right are the passer's, flipping with the direction (screen draws away on the left, y 0 = far sideline)", () => {
    // offense going to x=100 moves right-to-left on screen: its left is the near (bottom) side
    expect(incompleteAim(50, 100, { depth: 'short', lane: 'left' }, mid).y).toBe(mid + INC_LANE)
    expect(incompleteAim(50, 100, { depth: 'short', lane: 'right' }, mid).y).toBe(mid - INC_LANE)
    expect(incompleteAim(50, 0, { depth: 'short', lane: 'left' }, mid).y).toBe(mid - INC_LANE)
    expect(incompleteAim(50, 0, { depth: 'short', lane: 'right' }, mid).y).toBe(mid + INC_LANE)
  })
})

// ILL (home) vs IOWA (away), event 401858527; other games from the same fixture; texts verbatim from ESPN unless marked
const ILL = { home: ['Illinois', 'Illinois Fighting Illini'], away: ['Iowa', 'Iowa Hawkeyes'] }
describe('statedThrowX: CFB "thrown to" yard line', () => {
  it('maps both sides of midfield to field x (home goal = 0)', () => {
    // Trimble and Dixon, Illinois driving toward the Iowa goal (x = 100)
    expect(statedThrowX('(02:10) No Huddle-Shotgun #4 K.Houser pass incomplete short right to #11 B.Trimble thrown to IOWA24 QB hurried by #44 K.Merrieweather', 'ILL', 'IOWA', ILL)).toBe(76)
    expect(statedThrowX('(02:04) No Huddle-Shotgun #4 K.Houser pass incomplete deep left to #17 C.Dixon thrown to IOWA16 broken up by #8 D.Lee', 'ILL', 'IOWA', ILL)).toBe(84)
    expect(statedThrowX('(10:12) Shotgun #4 K.Houser pass incomplete short right to #17 C.Dixon thrown to ILL36', 'ILL', 'IOWA', ILL)).toBe(36)
    expect(statedThrowX('(11:00) Shotgun #9 H.Brown pass incomplete deep left to #14 T.Diaz thrown to ILL00', 'ILL', 'IOWA', ILL)).toBe(0)
    // synthetic (marked): no real "thrown to 50" in the fixture
    expect(statedThrowX('X.Passer pass incomplete short middle to #1 Y.Catcher thrown to 50', 'ILL', 'IOWA', ILL)).toBe(50)
  })
  it('text codes that differ from the abbreviation', () => {
    expect(statedThrowX('(07:54) Shotgun #14 T.Dieffenbach pass incomplete short middle to #2 B.Rowe Jr. thrown to MIC34', 'MICH', 'UCLA', { home: ['Michigan', 'Michigan Wolverines'], away: ['UCLA', 'UCLA Bruins'] })).toBe(34)
    const tt = { home: ['Oklahoma St', 'Oklahoma State Cowboys'], away: ['Texas Tech', 'Texas Tech Red Raiders'] }
    expect(throwTokenSide('OSU', 'OKST', 'TTU', tt)).toBe('home')
    expect(throwTokenSide('UA', 'VAN', 'ALA', { home: ['Vanderbilt', 'Vanderbilt Commodores'], away: ['Alabama', 'Alabama Crimson Tide'] })).toBe('away')
    expect(throwTokenSide('VU', 'VAN', 'ALA', { home: ['Vanderbilt', 'Vanderbilt Commodores'], away: ['Alabama', 'Alabama Crimson Tide'] })).toBe('home')
    expect(throwTokenSide('CANES', 'MIA', 'DUKE', { home: ['Miami', 'Miami Hurricanes'], away: ['Duke', 'Duke Blue Devils'] })).toBe('home')
    // "USC" is South Carolina against Arkansas, but USC itself against Indiana
    expect(throwTokenSide('USC', 'ARK', 'SC', { home: ['Arkansas', 'Arkansas Razorbacks'], away: ['South Carolina', 'South Carolina Gamecocks'] })).toBe('away')
    expect(throwTokenSide('USC', 'IU', 'USC', { home: ['Indiana', 'Indiana Hoosiers'], away: ['USC', 'USC Trojans'] })).toBe('away')
  })
  it('unmatched or ambiguous codes give null (standard depth)', () => {
    // UConn's text code "UC" fits neither UConn's abbreviation nor its name
    expect(statedThrowX('(13:52) Shotgun #10 A.Mack pass incomplete deep right to #7 R.Scott thrown to UC 45', 'CONN', 'JMU', { home: ['UConn', 'UConn Huskies'], away: ['James Madison', 'James Madison Dukes'] })).toBeNull()
    // synthetic pairing (marked): two teams that both fit OSU
    expect(throwTokenSide('OSU', 'ORST', 'OKST', { home: ['Oregon St', 'Oregon State Beavers'], away: ['Oklahoma St', 'Oklahoma State Cowboys'] })).toBeUndefined()
    expect(statedThrowX('D.Jones pass incomplete deep left to Q.Watkins.', 'HOU', 'IND')).toBeNull()
  })
})

describe('incompleteAim with a stated spot', () => {
  const mid = 26.65
  const t = { depth: 'short' as const, lane: 'right' as const }
  it('uses the stated yard line for depth and keeps the lane', () => {
    expect(incompleteAim(59, 100, t, mid, 76)).toEqual({ x: 76, y: mid - INC_LANE, stated: true })
    expect(incompleteAim(59, 100, { depth: 'deep', lane: 'left' }, mid, 84)).toEqual({ x: 84, y: mid + INC_LANE, stated: true })
    expect(incompleteAim(27, 0, t, mid, 10)).toEqual({ x: 10, y: mid + INC_LANE, stated: true })
  })
  it('falls back when the spot is behind or at the line, missing, or off the field', () => {
    expect(incompleteAim(62, 0, t, mid, 66)).toEqual({ x: 62 - INC_DEPTH.short, y: mid + INC_LANE })
    expect(incompleteAim(48, 100, t, mid, 48).stated).toBeUndefined()
    expect(incompleteAim(48, 100, t, mid, null).x).toBe(48 + INC_DEPTH.short)
    expect(incompleteAim(48, 100, t, mid, 104).x).toBe(48 + INC_DEPTH.short)
  })
})

describe('stated spots over the real fixture', () => {
  it('most CFB arrows use the stated spot; NFL never does', () => {
    const T = fx.teams as Record<string, Record<'home' | 'away', { id: string; abbr: string; short: string; name: string }>>
    const n = { cfb: { arrows: 0, stated: 0 }, nfl: { arrows: 0, stated: 0 } }
    for (const p of fx.plays as any[]) {
      const t = incompleteTarget(p.type, p.text)
      const tm = T[p.event]
      const al = { home: [tm.home.short, tm.home.name].filter(Boolean), away: [tm.away.short, tm.away.name].filter(Boolean) }
      const path = playFieldOf({ type: { text: p.type }, text: p.text, start: p.start }, undefined, tm.home.abbr, tm.away.abbr, { homeId: tm.home.id, aliases: al })
      if (!t || !path) continue
      const aim = incompleteAim(path.from, path.attackGoal, t, 26.65, statedThrowX(p.text, tm.home.abbr, tm.away.abbr, al))
      const k = p.sport as 'cfb' | 'nfl'
      n[k].arrows++
      if (aim.stated) n[k].stated++
    }
    expect(n.nfl.stated).toBe(0)
    expect(n.cfb.arrows).toBeGreaterThan(1000)
    expect(n.cfb.stated / n.cfb.arrows).toBeGreaterThan(0.85)
  })
})
