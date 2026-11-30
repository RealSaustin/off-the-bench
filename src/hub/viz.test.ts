import { describe, expect, it } from 'vitest'
import nbaSum from './__fixtures__/nba-summary.json'
import nflSum from './__fixtures__/nfl-summary.json'
import nflSb from './__fixtures__/nfl-scoreboard.json'
import { parseScoreboard, parseSummary } from './espn'
import footballGames from './__fixtures__/football-plays-20261114.json'
import bayByuPunt from './__fixtures__/cfb-bay-byu-punt-401856858.json'
import nbaShotsFix from './__fixtures__/nba-shots-401909303.json'
import { applyFieldSituation, attackGoal, catchSpotX, courtXY, displayCourtXY, driveAtPlay, driveChartMarks, driveView, fieldXFromText, firstDownAt, firstDownX, flightKind, FT_SPOT, hoopsKind, isChangeOfPossession, kickYardsFromText, linesFromSituation, locatedFloorPlayers, parseDown, playFieldOf, possessionAfter, possessionOf, recentLocatedShots, shotSpot, spotX, xFromYte } from './viz'

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

describe('basketball shot spots', () => {
  it('reads ESPN coordinates with the basket at x 25, y 0 and drops the junk free throw value', () => {
    expect(shotSpot({ x: 25, y: 0 })).toEqual({ out: 0, across: 0 })
    expect(shotSpot({ x: 48, y: 0 })).toEqual({ out: 0, across: 23 })
    expect(shotSpot({ x: -214748340, y: -214748365 })).toBeNull()
    expect(shotSpot(undefined)).toBeNull()
    expect(shotSpot({ x: 'a', y: 3 })).toBeNull()
  })
  it('puts the spot about as far from the basket as the play text says', () => {
    const plays = (nbaSum as any).plays.filter((p: any) => p.shootingPlay && /(\d+)-foot/.test(p.text))
    expect(plays.length).toBeGreaterThan(40)
    let err = 0
    for (const p of plays) { const s = shotSpot(p.coordinate)!; err += Math.abs(Math.hypot(s.out, s.across) - Number(/(\d+)-foot/.exec(p.text)![1])) }
    expect(err / plays.length).toBeLessThan(1.5)
  })
  it('maps home shots to the left basket and away shots to the right one on our court', () => {
    expect(courtXY({ out: 0, across: 0 }, 'home')).toEqual({ x: 52, y: 250 })
    expect(courtXY({ out: 0, across: 0 }, 'away')).toEqual({ x: 888, y: 250 })
    const three = courtXY({ out: 23.75, across: 0 }, 'home')
    expect(three.x).toBeCloseTo(289.5)
    expect(courtXY(FT_SPOT, 'away').x).toBeCloseTo(750.5)
  })
  it('parses shooters, spots and jerseys from a saved summary', () => {
    // The trimmed fixture drops participants, so give each shot its shooter back the way ESPN sends it
    const j = clone(nbaSum) as any
    const ids = j.boxscore.players.flatMap((t: any) => t.statistics[0].athletes.map((a: any) => a.athlete.id))
    j.plays.forEach((p: any, i: number) => { if (p.shootingPlay) p.participants = [{ athlete: { id: ids[i % ids.length] } }] })
    const d = parseSummary(j, 'nba')
    const shots = d.plays.filter(p => p.shooting && hoopsKind(p) === 'shot')
    expect(shots.length).toBeGreaterThan(100)
    expect(shots.filter(p => p.spot).length / shots.length).toBeGreaterThan(0.95)
    expect(d.plays.filter(p => hoopsKind(p) === 'ft').every(p => p.spot === null)).toBe(true)
    const s = shots.find(p => p.athleteId)!
    expect(d.roster[s.athleteId!]?.short).toBeTruthy()
    expect(Object.values(d.roster).some(r => r.jersey)).toBe(true)
    expect(d.drive).toBeUndefined()
  })
  it('tells who has the ball after a play', () => {
    const base = { scoring: false, shooting: false, type: '' }
    expect(possessionAfter({ ...base, text: 'Evan Mobley makes driving layup', scoring: true, shooting: true, team: 'home' })).toBe('away')
    expect(possessionAfter({ ...base, text: 'Donovan Mitchell lost ball turnover', type: 'Lost Ball Turnover', team: 'home' })).toBe('away')
    expect(possessionAfter({ ...base, text: 'Isaiah Hartenstein offensive rebound', type: 'Offensive Rebound', team: 'away' })).toBe('away')
    expect(possessionAfter({ ...base, text: 'X makes free throw 1 of 2', scoring: true, shooting: true, team: 'home' })).toBeUndefined()
    expect(possessionAfter({ ...base, text: 'X makes free throw 2 of 2', scoring: true, shooting: true, team: 'home' })).toBe('away')
    expect(possessionAfter({ ...base, text: 'Shooting foul', team: undefined })).toBeUndefined()
  })
})

describe('football field position', () => {
  it('reads position text with home on the left (x 0 is the home goal line)', () => {
    expect(fieldXFromText('DET 36', 'DET', 'MIN')).toBe(36)
    expect(fieldXFromText('MIN 33', 'DET', 'MIN')).toBe(67)
    expect(fieldXFromText('1st & 10 at MIN 33', 'DET', 'MIN')).toBe(67)
    expect(fieldXFromText('3rd & 12 at 50', 'DET', 'MIN')).toBe(50)
    expect(fieldXFromText('GB 22', 'DET', 'MIN')).toBeNull()
    expect(fieldXFromText(undefined, 'DET', 'MIN')).toBeNull()
    expect(fieldXFromText('CANES 25', 'MIA', 'DUKE', { home: ['CANES', 'Miami'], away: ['DUKE'] })).toBe(25)
    expect(fieldXFromText('OhioSt 10', 'OSU', 'NU', { home: ['OhioSt', 'Ohio State'] })).toBe(10)
    expect(fieldXFromText("at N'west 45", 'OSU', 'NU', { away: ["N'west", 'Northwestern'] })).toBe(55)
    expect(fieldXFromText('at TA&M 35', 'TA&M', 'TENN')).toBe(35)
  })
  it('falls back to yards to the end zone, by who has the ball', () => {
    expect(xFromYte(64, 'home')).toBe(36)
    expect(xFromYte(41, 'away')).toBe(41)
    expect(spotX({ yardsToEndzone: 65 }, 'home', 'DET', 'MIN')).toBe(35)
    expect(spotX({ possessionText: 'DET 41', yardsToEndzone: 41 }, 'away', 'DET', 'MIN')).toBe(41)
    expect(spotX({}, undefined, 'DET', 'MIN')).toBeNull()
    // ESPN yardLine is already field x; it wins over a dummy yards-to-endzone (kickoff placement)
    expect(spotX({ yardsToEndzone: 0, yardLine: 35, team: { id: '194' } }, 'home', 'OSU', 'NU', { homeId: '194' })).toBe(35)
    // After a change of possession, yte belongs to end.team, not the original offense
    expect(spotX({ yardsToEndzone: 86, team: { id: '333' } }, 'home', 'VAN', 'ALA', { homeId: '238' })).toBe(86)
    expect(spotX({ yardsToEndzone: 86, team: { id: '333' } }, 'home', 'VAN', 'ALA')).toBe(14)
  })
  it('finds the line to gain and goal to go', () => {
    expect(parseDown('3rd & 7')).toEqual({ down: 3, distance: 7 })
    expect(parseDown('1st & Goal at MIN 4')).toEqual({ down: 1, distance: 'goal' })
    expect(parseDown('nothing')).toBeNull()
    expect(firstDownX(60, 10, 'home')).toBe(70)
    expect(firstDownX(30, 10, 'away')).toBe(20)
    expect(firstDownX(96, 10, 'home')).toBe(100)
  })
  it('builds the last drive from a saved summary: start, each snap and the ball spot', () => {
    const d = parseSummary(nflSum, 'nfl')
    const v = d.drive!
    expect(v.offense).toBe('home')
    expect(v.startX).toBe(17)
    expect(v.segs.length).toBe(8)
    expect(v.segs.at(-1)).toMatchObject({ from: 51, to: 50, kind: 'run' })
    expect(v.ballX).toBe(50)
    expect(v.summary).toMatch(/plays/)
  })
  it('uses the live situation for the ball and the line to gain, with an away offense attacking left', () => {
    const j = clone(nflSum) as any
    const hc = j.header.competitions[0]
    hc.status = { period: 3, displayClock: '7:01', type: { state: 'in', detail: '7:01 - 3rd Quarter', shortDetail: '7:01 - 3rd' } }
    const away = hc.competitors.find((c: any) => c.homeAway === 'away')
    j.drives = { previous: j.drives.previous.slice(0, 3), current: { ...j.drives.previous[4], team: { id: away.team.id } } }
    j.situation = { downDistanceText: '2nd & 4 at DET 21', possession: away.team.id, isRedZone: false }
    const d = parseSummary(j, 'nfl')
    expect(d.drive!.offense).toBe('away')
    expect(d.drive!.ballX).toBe(21)
    expect(d.drive!.firstX).toBe(17)
    expect(d.drive!.redZone).toBe(false)
  })
  it('handles a drive with no spots by giving no field instead of a wrong one', () => {
    expect(driveView({ drives: { current: { team: { id: '1' }, plays: [{ id: 1, text: 'Timeout', type: { text: 'Timeout' } }] } } }, '1', 'A', 'B')).toBeNull()
    expect(driveView({}, '1', 'A', 'B')).toBeNull()
  })
  it('reads the scoreboard situation of a live NFL card: down, distance, possession and red zone', () => {
    const j = clone(nflSb) as any
    const e = j.events[0], c = e.competitions[0]
    e.status = { period: 2, displayClock: '0:47', type: { state: 'in', shortDetail: '0:47 - 2nd' } }
    const home = c.competitors.find((x: any) => x.homeAway === 'home')
    c.situation = { downDistanceText: `3rd & 3 at ${home.team.abbreviation} 12`, possession: c.competitors.find((x: any) => x.homeAway === 'away').team.id, isRedZone: true }
    const [g] = parseScoreboard(j, 'nfl')
    expect(g.situation).toMatchObject({ downDistance: `3rd & 3 at ${home.team.abbreviation} 12`, possession: 'away', redZone: true })
  })
})

describe('live court and field helpers', () => {
  it('keeps only shots that have a real ESPN spot, newest first', () => {
    const plays = [
      { id: '1', shooting: true, spot: { out: 20, across: 0 }, team: 'home' as const, type: 'Jump Shot', text: 'makes 20-foot jumper' },
      { id: '2', shooting: true, spot: null, team: 'home' as const, type: 'Jump Shot', text: 'makes jumper' },
      { id: '3', shooting: true, spot: { out: 3, across: 1 }, team: 'away' as const, type: 'Layup', text: 'makes layup' },
      { id: '4', shooting: false, spot: { out: 8, across: 0 }, team: 'home' as const, type: 'Rebound', text: 'defensive rebound' },
    ]
    expect(recentLocatedShots(plays, 8).map(p => p.id)).toEqual(['1', '3'])
    expect(recentLocatedShots(plays, 1).map(p => p.id)).toEqual(['1'])
  })
  it('prefers the live situation for possession and does not invent one', () => {
    const made = { text: 'makes jumper', type: 'Jump Shot', team: 'home' as const, scoring: true, shooting: true }
    expect(possessionOf({ possession: 'home' }, made)).toBe('home')
    expect(possessionOf(undefined, made)).toBe('away')
    expect(possessionOf(undefined, undefined)).toBeUndefined()
  })
  it('does not place on-floor players from a shot coordinate or a play with no spot', () => {
    expect(locatedFloorPlayers([
      { athleteId: 'a', team: 'home', spot: { out: 20, across: 0 }, shooting: true },
      { athleteId: 'b', team: 'away' },
    ])).toEqual([])
    expect(locatedFloorPlayers([
      { athleteId: 'c', team: 'home', spot: { out: 8, across: 2 }, shooting: false },
    ])).toEqual([{ id: 'c', side: 'home', spot: { out: 8, across: 2 } }])
  })
  it('builds drive-chart marks from a real drive and nothing from a missing one', () => {
    const v = driveView({
      drives: { current: {
        team: { id: '1' },
        start: { text: 'A 25' },
        plays: [
          { text: 'run for 5', type: { text: 'Rush' }, start: { possessionText: 'A 25', yardsToEndzone: 75 }, end: { possessionText: 'A 30', yardsToEndzone: 70 }, scoringPlay: false },
          { text: 'pass for 20 yards', type: { text: 'Pass Reception' }, start: { possessionText: 'A 30', yardsToEndzone: 70 }, end: { possessionText: 'A 50', yardsToEndzone: 50 }, scoringPlay: false },
        ],
      } },
    }, '1', 'A', 'B')
    expect(v).toBeTruthy()
    const marks = driveChartMarks(v)
    expect(marks.length).toBe(2)
    expect(marks[0].kind).toBe('run')
    expect(marks[1].kind).toBe('pass')
    expect(driveChartMarks(null)).toEqual([])
  })
})


type FGame = { id: string; name: string; home: { id: string; abbr: string }; away: { id: string; abbr: string }; plays: any[] }
const fg = (name: string) => {
  const x = (footballGames as FGame[]).find(g => g.name === name)
  if (!x) throw new Error(`missing fixture ${name}`)
  return x
}
const labeled = (game: FGame, label: string, pred?: (p: any) => boolean) => {
  const p = game.plays.find(x => x.label === label && (!pred || pred(x)))
  if (!p) throw new Error(`missing play ${game.name} ${label}`)
  return p
}
const motion = (game: FGame, p: any) => playFieldOf(p, undefined, game.home.abbr, game.away.abbr, { homeId: game.home.id })

describe('football play direction from today’s ESPN games', () => {
  it('moves a home run and pass toward the away end zone (VAN, x=100)', () => {
    const g = fg('ALA@VAN')
    const run = motion(g, labeled(g, 'rush-gain'))!
    expect(run).toMatchObject({ from: 25, to: 33, dir: 1, yards: 8, kind: 'run', attackGoal: 100 })
    const pass = motion(g, labeled(g, 'pass-gain'))!
    expect(pass).toMatchObject({ from: 38, to: 46, dir: 1, yards: 8, kind: 'pass' })
    expect(pass.to).toBeGreaterThan(pass.from)
  })

  it('moves an away play toward the home end zone (x=0), including after halftime', () => {
    const g = fg('ALA@VAN')
    const tdQ2 = motion(g, labeled(g, 'td', p => p.period?.number === 2 || p.period === 2))!
    expect(tdQ2).toMatchObject({ from: 9, to: 0, dir: -1, touchdown: true, attackGoal: 0 })
    const tdQ3 = motion(g, labeled(g, 'td', p => (p.period?.number ?? p.period) === 3))!
    expect(tdQ3).toMatchObject({ from: 39, to: 0, dir: -1, touchdown: true, attackGoal: 0 })
  })

  it('sends a made field goal to the posts, not ESPN’s dummy kickoff spot', () => {
    const g = fg('ALA@VAN')
    const fg52 = motion(g, labeled(g, 'fg-good', p => p.statYardage === 52))!
    expect(fg52.from).toBe(66)
    expect(fg52.to).toBe(100)
    expect(fg52.dir).toBe(1)
    expect(fg52.fieldGoal).toBe(true)
    expect(fg52.to).not.toBe(35) // the dummy end yardLine / kickoff placement
    const nyg = fg('WSH@NYG')
    const wshFg = motion(nyg, labeled(nyg, 'fg-good'))!
    expect(wshFg).toMatchObject({ from: 28, to: 0, dir: -1, fieldGoal: true, attackGoal: 0 })
  })

  it('keeps punts traveling toward the end the punting team is kicking to', () => {
    const g = fg('ALA@VAN')
    // VAN (home) punts from ALA 46 (x=54) to ALA 14 (x=86) — toward 100, not back to x=14
    const vanPunt = motion(g, labeled(g, 'punt', p => /punt 32 yards to the UA14/.test(p.text)))!
    expect(vanPunt).toMatchObject({ from: 54, to: 86, dir: 1, kind: 'kick' })
    expect(vanPunt.to).not.toBe(14)
    // ALA (away) punts from ALA 23 (x=77) to VAN 33 (x=33) — toward 0
    const alaPunt = motion(g, labeled(g, 'punt', p => /VU33/.test(p.text)))!
    expect(alaPunt).toMatchObject({ from: 77, to: 33, dir: -1, kind: 'kick' })

    const osu = fg('NU@OSU')
    // NU punts to OhioSt 10: from OSU 41 (x=41) to x=10, not to x=90 from a leaked yte
    const fair = motion(osu, labeled(osu, 'punt', p => /OhioSt10/.test(p.text)))!
    expect(fair).toMatchObject({ from: 41, to: 10, dir: -1, kind: 'kick' })
    expect(fair.to).not.toBe(90)

    const mia = fg('DUKE@MIA')
    // DUKE punt for a touchback to MIA 20 (x=20), not to x=80
    const tb = motion(mia, labeled(mia, 'punt', p => /Touchback/.test(p.text)))!
    expect(tb).toMatchObject({ from: 56, to: 20, dir: -1, kind: 'kick' })
    expect(tb.to).not.toBe(80)
  })

  it('includes kickoffs and sends the ball toward the receiving team’s end', () => {
    const g = fg('ALA@VAN')
    const alaKo = motion(g, labeled(g, 'kickoff', p => /Quinn kickoff/.test(p.text)))!
    expect(alaKo).toMatchObject({ from: 65, to: 25, dir: -1, kind: 'kick' })
    const vanKo = motion(g, labeled(g, 'kickoff', p => /Taylor kickoff/.test(p.text)))!
    expect(vanKo).toMatchObject({ from: 35, to: 75, dir: 1, kind: 'kick' })
    const osu = fg('NU@OSU')
    const osuKo = motion(osu, labeled(osu, 'kickoff', p => /Diomede kickoff/.test(p.text)))!
    expect(osuKo).toMatchObject({ from: 35, to: 75, dir: 1, kind: 'kick' })
    const nyg = fg('WSH@NYG')
    const wshKo = motion(nyg, labeled(nyg, 'kickoff'))!
    expect(wshKo).toMatchObject({ from: 65, to: 25, dir: -1, kind: 'kick' })
  })

  it('maps interceptions and fumble recoveries from the end team’s spot, not the original offense’s yte', () => {
    const g = fg('ALA@VAN')
    const INT = motion(g, labeled(g, 'int'))!
    expect(INT).toMatchObject({ from: 74, to: 83, kind: 'turnover' })
    expect(INT.to).not.toBe(17) // 17 is ALA’s yte applied as if ALA still owned the spot
    const fum = motion(g, labeled(g, 'fumble-opp'))!
    expect(fum).toMatchObject({ from: 37, to: 58, kind: 'turnover' })

    const nyg = fg('WSH@NYG')
    const tip = motion(nyg, labeled(nyg, 'int', p => /Touchback/.test(p.text)))!
    expect(tip).toMatchObject({ from: 24, to: 2, dir: -1, kind: 'turnover' })
    const fum2 = motion(nyg, labeled(nyg, 'fumble-opp'))!
    expect(fum2).toMatchObject({ from: 81, to: 80, kind: 'turnover' })

    const smu = fg('WAKE@SMU')
    const hall = motion(smu, labeled(smu, 'int'))!
    expect(hall).toMatchObject({ from: 65, to: 62, kind: 'turnover' })
  })

  it('moves a penalty the way the yardage says, and a home first-down pass toward x=100', () => {
    const g = fg('ALA@VAN')
    const pen = motion(g, labeled(g, 'penalty'))!
    expect(pen).toMatchObject({ from: 35, to: 30, dir: -1, yards: -5, kind: 'penalty' })
    const nyg = fg('WSH@NYG')
    const delay = motion(nyg, labeled(nyg, 'penalty'))!
    expect(delay).toMatchObject({ from: 63, to: 58, yards: -5, kind: 'penalty' })
    const osu = fg('NU@OSU')
    const first = motion(osu, labeled(osu, 'pass-gain'))!
    expect(first).toMatchObject({ from: 70, to: 58, dir: -1, firstDown: true, kind: 'pass' })
    const osuTd = motion(osu, labeled(osu, 'td', p => /Passing Touchdown/.test(p.type?.text ?? p.type)))!
    expect(osuTd).toMatchObject({ from: 96, to: 100, dir: 1, touchdown: true, attackGoal: 100 })
  })

  it('scores an NFL touchdown at the end the offense is attacking', () => {
    const g = fg('WSH@NYG')
    const nygTd = motion(g, labeled(g, 'td', p => /Skattebo/.test(p.text)))!
    expect(nygTd).toMatchObject({ from: 99, to: 100, dir: 1, touchdown: true, attackGoal: 100 })
    const wshTd = motion(g, labeled(g, 'td', p => /Sinnott/.test(p.text)))!
    expect(wshTd).toMatchObject({ from: 1, to: 0, dir: -1, touchdown: true, attackGoal: 0 })
    const rush = motion(g, labeled(g, 'rush-gain'))!
    expect(rush).toMatchObject({ from: 28, to: 37, dir: 1, yards: 9, kind: 'run' })
    const pass = motion(g, labeled(g, 'pass-gain'))!
    expect(pass).toMatchObject({ from: 37, to: 46, dir: 1, yards: 9, kind: 'pass' })
  })
})

describe('basketball hoop mapping from a completed NBA game', () => {
  const fix = nbaShotsFix as { home: { id: string; abbr: string }; away: { id: string; abbr: string }; shots: any[] }

  it('maps every located shot to the same hoop for that team in Q1 and Q3 (teams switch baskets, the diagram does not)', () => {
    const byPeriod: Record<number, { home: number; away: number }> = {}
    for (const s of fix.shots) {
      const spot = shotSpot(s.coordinate)!
      const side = s.teamId === fix.home.id ? 'home' as const : 'away' as const
      const d = displayCourtXY(spot, side, true)
      if (side === 'home') {
        expect(d.hoop.x).toBe(888) // right hoop after the away-left swap
        expect(d.x).toBeGreaterThan(COURT_MID)
      } else {
        expect(d.hoop.x).toBe(52) // left hoop
        expect(d.x).toBeLessThan(COURT_MID)
      }
      const feet = Math.hypot(d.x - d.hoop.x, d.y - d.hoop.y) / 10
      const m = /(\d+)-foot/.exec(s.text ?? '')
      if (m) expect(Math.abs(feet - Number(m[1]))).toBeLessThan(2.5)
      byPeriod[s.period] ??= { home: 0, away: 0 }
      byPeriod[s.period][side]++
    }
    expect(byPeriod[1].home).toBeGreaterThan(0)
    expect(byPeriod[1].away).toBeGreaterThan(0)
    expect(byPeriod[3].home).toBeGreaterThan(0)
    expect(byPeriod[3].away).toBeGreaterThan(0)
  })

  it('does not flip a home shot to the left hoop after halftime', () => {
    const q1 = fix.shots.find(s => s.period === 1 && s.teamId === fix.home.id)!
    const q3 = fix.shots.find(s => s.period === 3 && s.teamId === fix.home.id)!
    expect(displayCourtXY(shotSpot(q1.coordinate)!, 'home', true).hoop).toEqual({ x: 888, y: 250 })
    expect(displayCourtXY(shotSpot(q3.coordinate)!, 'home', true).hoop).toEqual({ x: 888, y: 250 })
  })
})

const COURT_MID = 470

describe('football flight kind (run on the ground, pass in the air)', () => {
  it('keeps rushes, scrambles, sacks, kneels and catch-less returns on the turf', () => {
    expect(flightKind('Rush', 'Shotgun #4 D.Hill rush middle for 7 yards gain to the UA17')).toBe('run')
    expect(flightKind('Rushing Touchdown', '#20 N.Sheppard rush middle for 4 yards gain to the DUK00 TOUCHDOWN')).toBe('run')
    expect(flightKind('Rush', '(Shotgun) J.Allen scrambles left end to BUF 35 for 11 yards.')).toBe('run')
    expect(flightKind('Scramble', 'J.Hurts scrambles right end for 8 yards.')).toBe('run')
    expect(flightKind('Sack', 'Shotgun #2 J.Curtis sacked for loss of 5 yards to the UA34')).toBe('run')
    expect(flightKind('Fumble Recovery (Opponent)', 'No Huddle-Shotgun #12 K.Russell sacked for loss of 0 yards to the VU37, fumble recovered by VU')).toBe('run')
    expect(flightKind('Rush', 'Kneel down by #10 A.Mack at VU41 for loss of 2 yards')).toBe('run')
    expect(flightKind('Kneel', 'Kneel down by A.Mack at VU41 for loss of 2 yards')).toBe('run')
    expect(flightKind('Fumble Recovery (Opponent)', 'C.Skattebo right guard, FUMBLES, RECOVERED by WAS-J.Reaves at WAS 16.')).toBe('run')
  })

  it('sends completions, incompletions and interceptions up as a pass', () => {
    expect(flightKind('Pass Reception', "J.Curtis pass complete short middle to #16 C.Spence caught at VU42, for 12 yards to the VU42")).toBe('pass')
    expect(flightKind('Passing Touchdown', 'K.Russell pass complete deep right to #3 L.Brooks for 39 yards TOUCHDOWN')).toBe('pass')
    expect(flightKind('Pass Incompletion', 'J.Curtis pass incomplete short right to #5 T.Brown thrown to UA40')).toBe('pass')
    expect(flightKind('Pass Interception Return', 'K.Russell pass intercepted by #1 D.Carter at UA20 #1 D.Carter return 9 yards')).toBe('pass')
  })

  it('keeps punts, kickoffs and field goals as high kicks', () => {
    expect(flightKind('Punt', '#32 A.Asparuhov punt 49 yards to the VU32 #4 M.Hight return 7 yards to the VU39')).toBe('kick')
    expect(flightKind('Punt Return', '#92 N.Dugandzic punt 36 yards to the OhioSt38 #0 B.Inniss return 17 yards to the N\'west45')).toBe('kick')
    expect(flightKind('Kickoff', '#90 L.Quinn kickoff 65 yards to the VU00, Touchback')).toBe('kick')
    expect(flightKind('Field Goal Good', '#88 B.Taylor field goal attempt from 52 yards GOOD')).toBe('kick')
    expect(flightKind('Field Goal Missed', '#88 B.Taylor field goal attempt from 50 yards NO GOOD')).toBe('kick')
  })

  it('reads a catch or interception spot from ESPN text, including smashed tokens', () => {
    expect(catchSpotX("caught at SMU49, for 13 yards to the SMU40", 'SMU', 'WAKE')).toBe(49)
    expect(catchSpotX('pass complete short right to #32 I.West caught at NU 00, for 4 yards to the NU 00 TOUCHDOWN', 'OSU', 'NU')).toBe(100)
    expect(catchSpotX('pass intercepted by #9 B.Turner at NU 09 #9 B.Turner return 19 yards to the NU 28', 'OSU', 'NU')).toBe(91)
  })
})

describe('catch spot on today’s plays', () => {
  it('attaches catchX when ESPN gives a caught-at or intercepted-at spot', () => {
    const g = fg('WAKE@SMU')
    const yac = motion(g, labeled(g, 'pass-gain', p => /caught at SMU49/.test(p.text)))!
    expect(yac.catchX).toBe(49)
    expect(yac.to).toBe(40)
    expect(Math.abs((yac.catchX ?? 0) - yac.to)).toBeGreaterThan(1)

    const osu = fg('NU@OSU')
    const pick = motion(osu, labeled(osu, 'int', p => /at NU 09/.test(p.text)))!
    expect(pick.catchX).toBe(91)
  })

  it('arcs the whole way when there is no catch point', () => {
    const g = fg('ALA@VAN')
    const inc = motion(g, labeled(g, 'pass-inc'))!
    expect(inc.catchX).toBeUndefined()
  })
})

describe('BAY@BYU punt: LOS, first down, and drive reset', () => {
  const json = bayByuPunt as any
  const detail = parseSummary(json, 'cfb')

  it('parses the live situation as 1st & 10 at BYU 14, BYU ball', () => {
    expect(detail.game?.home.abbr).toBe('BYU')
    expect(detail.game?.away.abbr).toBe('BAY')
    expect(detail.game?.situation?.downDistance).toMatch(/1st & 10 at BYU 14/i)
    expect(detail.game?.situation?.possession).toBe('home')
  })

  it('after the P.Williams punt, LOS is the BYU 14, first down is the 24, and the drive bar resets for BYU', () => {
    const v = detail.drive
    expect(v).toBeTruthy()
    expect(v!.offense).toBe('home')
    expect(v!.ballX).toBe(14)
    expect(v!.firstX).toBe(24)
    expect(v!.startX).toBe(14)
    expect(v!.segs).toEqual([])
    expect(v!.hideFirst).toBeFalsy()
  })

  it('ignores a stale scoreboard still showing Baylor\'s 4th down after the punt landed', () => {
    const v = driveView(json, '252', 'BYU', 'BAY', { downDistance: '4th & 3 at BAY 44', possession: 'away' })
    expect(v?.offense).toBe('home')
    expect(v?.ballX).toBe(14)
    expect(v?.firstX).toBe(24)
    expect(v?.segs).toEqual([])
  })

  it('overlays a stale Baylor drive with the live situation or the arriving punt play', () => {
    const stale = { offense: 'away' as const, startX: 75, segs: [{ from: 75, to: 56, kind: 'run' as const, text: 'rush' }], ballX: 56, firstX: 53, downText: '4th & 3 at BAY 44', redZone: false }
    const fresh = applyFieldSituation(stale, { downDistance: '1st & 10 at BYU 14', possession: 'home' }, undefined, 'BYU', 'BAY')
    expect(fresh?.offense).toBe('home')
    expect(fresh?.ballX).toBe(14)
    expect(fresh?.firstX).toBe(24)
    expect(fresh?.segs).toEqual([])

    const punt = { type: 'Punt', text: '(07:10) #94 P.Williams punt 42 yards to the BYU14 fair catch by #32 C.DeVries at BYU14', team: 'away' as const, field: { from: 56, to: 14, kind: 'kick' } }
    const fromPlay = applyFieldSituation(stale, { downDistance: '4th & 3 at BAY 44', possession: 'away' }, punt, 'BYU', 'BAY')
    expect(fromPlay?.offense).toBe('home')
    expect(fromPlay?.ballX).toBe(14)
    expect(fromPlay?.firstX).toBe(24)
    expect(fromPlay?.segs).toEqual([])
  })

  it('classifies punts, kickoffs, turnovers and scores as a change of possession', () => {
    expect(isChangeOfPossession('Punt', '#94 P.Williams punt 42 yards to the BYU14')).toBe(true)
    expect(isChangeOfPossession('Kickoff', 'kickoff 61 yards to the BAY04')).toBe(true)
    expect(isChangeOfPossession('Passing Touchdown', 'pass for a touchdown')).toBe(true)
    expect(isChangeOfPossession('Rush', 'rush middle for 9 yards')).toBe(false)
    expect(isChangeOfPossession('Pass Reception', 'pass complete for 4 yards')).toBe(false)
  })

  it('uses goal to go inside the opponent\'s 10 and hides the first-down line only when a kickoff has no down yet', () => {
    expect(firstDownAt(92, 'home', 8)).toBe(100)
    expect(firstDownAt(8, 'away', 8)).toBe(0)
    expect(firstDownAt(14, 'home', 10)).toBe(24)
    const afterKo = linesFromSituation({ downDistance: '1st & 10 at BAY 25', possession: 'away' }, 'BYU', 'BAY')
    expect(afterKo?.losX).toBe(75)
    expect(afterKo?.firstX).toBe(65)
    expect(afterKo?.hideFirst).toBe(false)
    const duringKo = linesFromSituation({ downDistance: 'at BAY 35', possession: 'away', lastPlay: 'Kickoff' }, 'BYU', 'BAY')
    expect(duringKo?.hideFirst).toBe(true)
    expect(duringKo?.firstX).toBeUndefined()
  })
})

  it('starts the drive at the first offensive snap, not a kickoff from the kicking team\'s goal', () => {
    const v = driveView({
      drives: {
        current: {
          team: { id: '239' },
          start: { text: 'BYU 0', yardLine: 0 },
          plays: [
            { text: 'kickoff 63 yards to the BAY02 return 18 yards to the BAY20', type: { text: 'Kickoff' }, start: { possessionText: 'BYU 0', yardLine: 0, team: { id: '252' } }, end: { possessionText: 'BAY 20', yardLine: 80, team: { id: '239' } } },
            { text: 'rush left for 2 yards gain to the BAY22', type: { text: 'Rush' }, start: { possessionText: 'BAY 20', yardLine: 80, team: { id: '239' } }, end: { possessionText: 'BAY 22', yardLine: 78, team: { id: '239' } } },
          ],
        },
      },
    }, '252', 'BYU', 'BAY')
    expect(v?.offense).toBe('away')
    expect(v?.startX).toBe(80)
    expect(v?.ballX).toBe(78)
    expect(v?.segs).toHaveLength(1)
  })

describe('kick yards from ESPN text (not net, not |end-start|)', () => {
  it('reads the punt length, ignoring a return and a snap-to-end miscalc', () => {
    const text = '(08:27) #35 N.McLarty punt 31 yards to the UCF13 #7 A.Jackson return 2 yards to the UCF15 (#21 K.McDonald; #31 Z.Thues)'
    expect(kickYardsFromText('Punt', text)).toBe(31)
    // Net (31 - 2) is 29; raw yard-line subtraction ASU 44 → UCF 15 is 29; field x 56 → 15 is 41.
    expect(kickYardsFromText('Punt', text)).not.toBe(29)
    expect(kickYardsFromText('Punt', text)).not.toBe(41)
    expect(kickYardsFromText('Punt', '#94 P.Williams punt 42 yards to the BYU14 fair catch by #32 C.DeVries at BYU14')).toBe(42)
    expect(kickYardsFromText('Punt', 'Williams punts 41 yards to the UCF15')).toBe(41)
  })

  it('reads kickoff and field-goal lengths from the text', () => {
    expect(kickYardsFromText('Kickoff', '(09:14) #99 B.Laga kickoff 63 yards to the BAY02 #15 J.McGowan return 18 yards to the BAY20')).toBe(63)
    expect(kickYardsFromText('Kickoff', 'kickoff 61 yards to the BAY04 fair catch')).toBe(61)
    expect(kickYardsFromText('Field Goal', '#91 J.Borcila 45 yard field goal is GOOD')).toBe(45)
    expect(kickYardsFromText('Field Goal Missed', '32-yard field goal attempt missed')).toBe(32)
    expect(kickYardsFromText('Rush', 'rush middle for 9 yards gain')).toBeNull()
  })
})

describe('driveAtPlay: situation at a focused play', () => {
  const d = parseSummary(bayByuPunt as any, 'cfb')
  const punt = d.plays.find(p => /P\.Williams punt 42 yards/.test(p.text))
  const mid = d.plays.find(p => /Lagway rush middle for 9 yards gain/.test(p.text))
  const late = d.plays.find(p => /Lagway rush middle for 3 yards gain to the BAY44/.test(p.text))

  it('loads the Baylor drive plays from the fixture', () => {
    expect(punt?.team).toBe('away')
    expect(punt?.down).toMatch(/4th & 3/)
    expect(punt?.field?.from).toBe(56) // BAY 44
    expect(punt?.field?.to).toBe(14)   // BYU 14 (fair catch, no return)
    expect(mid?.field?.from).toBe(75)  // BAY 25
    expect(late?.down).toMatch(/2nd & 6/)
  })

  it('at a mid-drive rush: drive starts at the first snap, segs stop at this play, LOS and first down are the snap', () => {
    const v = driveAtPlay(d.plays, mid!.id)!
    expect(v.offense).toBe('away')
    expect(v.startX).toBe(75)
    expect(v.snapX).toBe(75)
    expect(v.ballX).toBe(mid!.field!.to)
    expect(v.segs).toHaveLength(1)
    expect(v.segs[0]).toMatchObject({ from: 75, to: mid!.field!.to })
    // 1st & 10 at BAY 25, away attacks left: first down at BAY 35 = 65
    expect(v.firstX).toBe(65)
    expect(v.hideFirst).toBeFalsy()
    // Later snaps (the 3-yard rush, the punt) are not on the bar yet
    expect(v.segs.some(s => s.to === 56 || /punt/i.test(s.text))).toBe(false)
  })

  it('at a later snap includes earlier plays but not the punt, with 2nd & 6 line to gain', () => {
    const v = driveAtPlay(d.plays, late!.id)!
    expect(v.offense).toBe('away')
    expect(v.startX).toBe(75)
    expect(v.snapX).toBe(late!.field!.from)
    expect(v.snapX).toBe(59) // BAY 41
    // 2nd & 6 at BAY 41: first down still at BAY 47 (x 53)
    expect(v.firstX).toBe(53)
    expect(v.segs.length).toBeGreaterThanOrEqual(3)
    expect(v.segs.at(-1)?.text).toMatch(/BAY44/)
    expect(v.segs.some(s => /punt/i.test(s.text))).toBe(false)
  })

  it('at the punt keeps the punting team\'s drive, LOS at the snap (BAY 44) and the 4th & 3 first-down line', () => {
    const v = driveAtPlay(d.plays, punt!.id)!
    expect(v.offense).toBe('away')
    expect(v.startX).toBe(75)
    expect(v.snapX).toBe(56)
    expect(v.ballX).toBe(14)
    expect(v.firstX).toBe(53)
    expect(v.segs.at(-1)?.text).toMatch(/punt 42 yards/)
    expect(v.segs.length).toBeGreaterThanOrEqual(4)
  })

  it('uses goal to go when the snap is inside the opponent\'s 10', () => {
    const play = {
      id: 'g2g', type: 'Rush', text: 'rush left for 2 yards', team: 'home' as const,
      down: '1st & Goal', field: { from: 94, to: 96, kind: 'run' as const },
    }
    const v = driveAtPlay([play], 'g2g')!
    expect(v.snapX).toBe(94)
    expect(v.firstX).toBe(100)
    const inside = { ...play, id: 'in', down: '2nd & 8', field: { from: 93, to: 95, kind: 'run' as const } }
    expect(driveAtPlay([inside], 'in')?.firstX).toBe(100)
  })
})

describe('penaltyOf (flag from ESPN data only)', () => {
  it('reads name, yards, team, spot and no-play from the penalty object and text', async () => {
    const { penaltyOf, penaltyLabel } = await import('./viz')
    const p = { isPenalty: true, text: 'J.Mason left tackle to DET 45 for 29 yards (R.Ya-Sin).PENALTY on MIN-W.Fries, Offensive Holding, 10 yards, enforced at MIN 26 - No Play.', penalty: { yards: 10, type: { text: 'Offensive Holding' }, status: { slug: 'accepted' } } }
    const f = penaltyOf(p, 'DET', 'MIN')!
    expect(f).toMatchObject({ name: 'Offensive Holding', yards: 10, team: 'MIN', side: 'away', status: 'accepted', noPlay: true, spotX: 74 })
    expect(penaltyLabel(f)).toBe('FLAG · Offensive Holding · 10 yds · MIN')
  })
  it('declined flags have no yards; plays without a flag get none', async () => {
    const { penaltyOf, penaltyLabel } = await import('./viz')
    const f = penaltyOf({ text: 'J.Goff pass incomplete short right to S.LaPorta.Penalty on DET-P.Sewell, Offensive Holding, declined.' }, 'DET', 'MIN')!
    expect(f.status).toBe('declined'); expect(f.yards).toBeUndefined()
    expect(penaltyLabel(f)).toBe('FLAG · Offensive Holding · Declined · DET')
    expect(penaltyOf({ text: 'J.Gibbs up the middle to MIN 42 for 11 yards (J.Metellus).' }, 'DET', 'MIN')).toBeUndefined()
  })
})
