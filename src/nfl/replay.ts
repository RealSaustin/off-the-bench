import { simulateGame } from './engine'
import type { NflGameCtx, NflPlay, NflPlayKind, TeamSim } from './types'

/**
 * Turns the engine's snap by snap log of one simulated game into the steps the field replay plays: a description, the clock, the down and
 * distance, where the ball moves, and the scoreboard. Field x runs from 0 (the home goal line) to 100 (the away goal line). The home team always
 * attacks toward 100, so the end zone labels stay put for the whole game.
 */
export type StepKind = NflPlayKind | 'kick'
export interface Banner { kind: 'td' | 'fg' | 'turnover' | 'big' | 'period' | 'final'; title: string; sub: string }
export interface Step {
  i: number
  kind: StepKind
  /** Team with the ball (for a kickoff, the receiving team) */
  o: 0 | 1
  dir: 1 | -1
  /** Ball x before and after, 0 to 100 (a touchdown ends on the goal line) */
  x0: number
  x1: number
  /** First down marker x, or null when the goal line is the mark */
  fdx: number | null
  play: NflPlay | null
  text: string
  tags: string[]
  /** "Q2 8:41" at the end of the step */
  clock: string
  e0: number
  e1: number
  dd: string
  /** Seconds of playback at 1x */
  dur: number
  hs: number
  as: number
  scoring: boolean
  banner?: Banner
  drive: number
  /** Index of the player in a tag, for the field animation: who carries or catches */
  who?: string
  tgt?: string
  /** Defenders the engine credited on this snap (see the allocation note in the README): everyone named, the lead credit and what it was */
  dc?: { names: string[]; lead: string; role: 'Sack' | 'INT' | 'PD' | 'Tackle' | 'TFL' }
}
export interface Drive { i: number; team: 0 | 1; start: number; first: number; last: number; plays: number; yards: number; secs: number; result: string; scored: number; startSpot: string }
export interface Replay { steps: Step[]; drives: Drive[]; hs: number; as: number; ot: boolean; seed: number; plays: NflPlay[] }

const clampN = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
export const shortName = (n: string) => {
  const t = n.trim().split(/\s+/)
  if (t.length < 2) return n
  const suf = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(t[t.length - 1]) && t.length > 2
  return `${t[0][0]}. ${suf ? t.slice(-2).join(' ') : t[t.length - 1]}`
}
const ord = (d: number) => (d === 1 ? '1st' : d === 2 ? '2nd' : d === 3 ? '3rd' : '4th')
export const clockOf = (e: number, per: number) => {
  const left = Math.max(0, per >= 4 ? 600 - (e - 3600) : (per + 1) * 900 - e)
  return `${per >= 4 ? 'OT' : `Q${per + 1}`} ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`
}

/** Game clock text at an elapsed game second (regulation quarters, then a ten minute overtime) */
export const clockAt = (e: number) => clockOf(e, e > 3600 ? 4 : Math.min(3, Math.floor(Math.max(0, e - 0.001) / 900)))

const DUR: Record<StepKind, number> = { run: 1.8, pass: 2.2, sack: 1.8, scram: 1.9, punt: 2.6, fg: 2.6, pen: 1.2, kneel: 1.1, kick: 2.4 }

export function buildReplay(ctx: NflGameCtx, plays: NflPlay[], seed = 0): Replay {
  const ab = [ctx.home.abbr, ctx.away.abbr]
  const xs = (o: 0 | 1, yl: number) => (o === 0 ? 100 - yl : yl)
  const spot = (o: 0 | 1, yl: number) => { const y = Math.round(clampN(yl, 1, 99)); return y === 50 ? '50' : y > 50 ? `${ab[o]} ${100 - y}` : `${ab[1 - o]} ${y}` }
  const steps: Step[] = []
  const drives: Drive[] = []
  const qbName = [ctx.home.qb.name, ctx.away.qb.name]
  let hs = 0, as = 0
  let sawH2 = false, sawOt = false
  let prevPer = 0
  let cur: Drive | null = null
  let prevScoring = false

  const finish = (result: string, scored = 0) => { if (cur) { cur.result = result; cur.scored = scored; cur = null } }

  for (let n = 0; n < plays.length; n++) {
    const p = plays[n]
    if (p.k === 'start') {
      // A new possession. Close the last drive and add a kickoff step when the last one ended in a score, or at a half.
      const prev = steps[steps.length - 1]
      const first = !prev
      const half2 = !sawH2 && p.e0 >= 1800 && p.per >= 2
      const ot = !sawOt && p.per === 4
      if (half2) sawH2 = true
      if (ot) sawOt = true
      if (cur && !cur.result) finish(half2 ? 'End of half' : ot ? 'End of regulation' : 'Drive over')
      const kicked = first || half2 || ot || prevScoring
      const o = p.o
      const x1 = xs(o, p.yl)
      if (kicked) {
        const kx = 1 - o === 0 ? 35 : 65
        const label = first ? 'Opening kickoff' : half2 ? 'Second half kickoff' : ot ? 'Overtime kickoff' : 'Kickoff'
        steps.push({
          i: steps.length, kind: 'kick', o, dir: o === 0 ? 1 : -1, x0: kx, x1, fdx: null, play: p,
          text: `${label}: ${ab[1 - o]} kicks, ${ab[o]} starts at ${spot(o, p.yl)}`, tags: [], clock: first ? 'Q1 15:00' : clockOf(p.e0, p.per), e0: p.e0, e1: p.e0, dd: '', dur: DUR.kick, hs: p.hs, as: p.as, scoring: false, drive: drives.length,
          banner: half2 ? { kind: 'period', title: 'SECOND HALF', sub: `${ab[0]} ${p.hs}, ${ab[1]} ${p.as}` } : ot ? { kind: 'period', title: 'OVERTIME', sub: `Tied ${p.hs} to ${p.as}` } : undefined,
        })
      }
      cur = { i: drives.length, team: o, start: steps.length, first: steps.length, last: steps.length, plays: 0, yards: 0, secs: 0, result: '', scored: 0, startSpot: spot(o, p.yl) }
      drives.push(cur)
      prevScoring = false
      continue
    }

    const o = p.o
    const dir: 1 | -1 = o === 0 ? 1 : -1
    const dName = ab[1 - o]
    const oName = ab[o]
    const x0 = xs(o, p.yl)
    const goalX = o === 0 ? 100 : 0
    let x1 = p.td ? goalX : xs(o, clampN(p.yl2, 0, 99.5))
    if (p.dtd) x1 = o === 0 ? 0 : 100
    if (p.saf) x1 = o === 0 ? 0 : 100
    const dwn = p.down
    const toGo = p.ytg >= p.yl ? 'Goal' : String(p.ytg)
    const dd = `${ord(dwn)} & ${toGo} at ${spot(o, p.yl)}`
    const fdSpot = p.yl - p.ytg
    const fdx = fdSpot > 0 ? xs(o, fdSpot) : null
    const tags: string[] = []
    if (p.k === 'pass' || p.k === 'sack' || p.k === 'scram') {
      tags.push(p.man ? 'Man' : 'Zone')
      if (p.blitz) tags.push('Blitz')
      if (p.press) tags.push('Pressure')
    }
    const nm = shortName
    const ys = (n: number) => `${n} yard${n === 1 ? '' : 's'}`
    const ydsText = (y: number) => (y === 0 ? 'no gain' : y > 0 ? `${y} yard${y === 1 ? '' : 's'}` : `a loss of ${-y}`)
    let text = ''
    let banner: Banner | undefined
    const convText = p.conv === 'xp' ? 'Extra point is good.' : p.conv === 'xpx' ? 'Extra point is no good.' : p.conv === '2pt' ? 'Two point try is good.' : p.conv === '2ptx' ? 'Two point try fails.' : ''
    // Where the ball is for the other team when this play ends the possession (covers returns the engine folds into the next start)
    const nx = plays[n + 1]
    const takeover = nx && nx.k === 'start' && nx.o !== o ? `${ab[nx.o]} ball at ${spot(nx.o, nx.yl)}.` : ''
    const who = p.who ? nm(p.who) : ''
    const tgt = p.tgt ? nm(p.tgt) : ''
    let scoring = false
    let scoreFor = 0
    switch (p.k) {
      case 'run': {
        const keeper = p.who === qbName[o]
        if (p.td) text = `TOUCHDOWN ${oName}. ${who} ${p.yds} yard run. ${convText}`
        else if (p.dtd) text = `${who} ${keeper ? 'keeps for' : 'rushes for'} ${ydsText(p.yds)}, FUMBLE, recovered by ${dName} and returned for a touchdown. ${convText}`
        else if (p.fum) text = `${who} ${keeper ? 'keeps for' : 'rushes for'} ${ydsText(p.yds)}, FUMBLE, recovered by ${dName}. ${takeover}`
        else text = `${who} ${keeper ? 'keeps it for' : 'rushes for'} ${ydsText(p.yds)}.${p.fd ? ' First down.' : ''}${p.tod ? ` Turnover on downs. ${takeover}` : ''}`
        break
      }
      case 'scram':
        text = p.td ? `TOUCHDOWN ${oName}. ${who} scrambles ${ys(p.yds)}. ${convText}` : p.dtd ? `${who} scrambles, FUMBLE, ${dName} returns it for a touchdown. ${convText}` : p.fum ? `${who} scrambles for ${ydsText(p.yds)}, FUMBLE, recovered by ${dName}. ${takeover}` : `${who} scrambles for ${ydsText(p.yds)}.${p.fd ? ' First down.' : ''}${p.tod ? ` Turnover on downs. ${takeover}` : ''}`
        break
      case 'sack':
        text = p.dtd ? `${who} sacked, FUMBLE, ${dName} returns it for a touchdown. ${convText}` : p.fum ? `${who} sacked for ${ydsText(p.yds)}, FUMBLE, recovered by ${dName}. ${takeover}` : `${who} sacked for ${ydsText(p.yds)}.${p.tod ? ` Turnover on downs. ${takeover}` : ''}`
        break
      case 'pass':
        if (p.int) text = p.dtd ? `${who} pass intended for ${tgt} is INTERCEPTED and returned for a touchdown by ${dName}. ${convText}` : `${who} pass intended for ${tgt} is INTERCEPTED by ${dName} at ${spot(o, p.yl2)}. ${takeover}`
        else if (p.td) text = `TOUCHDOWN ${oName}. ${who} to ${tgt}, ${ys(p.yds)}. ${convText}`
        else if (p.dtd) text = `${who} to ${tgt} for ${ydsText(p.yds)}, FUMBLE, ${dName} returns it for a touchdown. ${convText}`
        else if (p.fum) text = `${who} to ${tgt} for ${ydsText(p.yds)}, FUMBLE, recovered by ${dName}. ${takeover}`
        else if (p.cmp) text = `${who} complete to ${tgt} for ${ydsText(p.yds)}.${p.fd ? ' First down.' : ''}${p.tod ? ` Turnover on downs. ${takeover}` : ''}`
        else text = `${who} pass incomplete, intended for ${tgt}.${p.tod ? ` Turnover on downs. ${takeover}` : ''}`
        break
      case 'punt':
        text = p.dtd ? `Punt of ${ys(p.yds)} returned for a touchdown by ${dName}. ${convText}` : p.yl2 <= 0 ? `Punt of ${ys(p.yds)} into the end zone. Touchback. ${takeover}` : `Punt of ${ys(p.yds)}. ${takeover}`
        break
      case 'fg':
        text = `${nm(p.who ?? 'Kicker')} ${p.dist} yard field goal is ${p.good ? 'GOOD' : `NO GOOD. ${takeover}`}`
        break
      case 'pen':
        text = `PENALTY on ${p.penOff ? oName : dName} (${p.penOff ? 'offense' : 'defense'}), ${ys(Math.abs(p.yds))}${p.auto ? ', automatic first down' : ''}.`
        break
      case 'kneel':
        text = `${who} kneels.`
        break
    }
    if (p.saf) text = `${text.trim().replace(/\.$/, '')} in the end zone. SAFETY, 2 points ${dName}.`
    // Defenders credited by the engine on this snap (only when both defenses are numbered rosters in the lineup)
    let dc: Step['dc']
    {
      const dn = (n?: string) => (n ? nm(n) : '')
      const dot = (t: string) => (t.endsWith('.') ? t : `${t}.`)
      const names: string[] = []
      for (const x of [p.dsack, p.dsolo, p.dtfl, p.dint, p.dpd, p.dff, ...(p.dast ?? [])]) if (x && !names.includes(x)) names.push(x)
      if (names.length && p.k !== 'pen') {
        const scored = p.td || p.dtd
        let extra = ''
        if (p.k === 'sack' && p.dsack) text = text.replace(' sacked', ` sacked by ${dn(p.dsack)}`)
        else if (p.k === 'pass' && p.int && p.dint) text = text.replace(` by ${dName}`, ` by ${dn(p.dint)} (${dName})`)
        else if (p.k === 'pass' && !p.cmp && !p.int && p.dpd) extra = dot(`Pass defended by ${dn(p.dpd)}`)
        else if (!scored && (p.dsolo || p.dast) && (p.k === 'run' || p.k === 'scram' || p.k === 'pass')) {
          const label = p.dtfl ? 'Tackle for loss' : 'Tackle'
          const a = (p.dast ?? []).map(dn)
          extra = dot(p.dsolo ? `${label}: ${dn(p.dsolo)}${a.length ? `, assist ${a.join(' and ')}` : ''}` : `${label}: ${a.join(' and ')}`)
        }
        if (p.fum && p.dff) extra = `${extra} ${dot(`Forced by ${dn(p.dff)}`)}`.trim()
        if (extra) text = `${text} ${extra}`
        const role = p.dsack ? 'Sack' : p.dint ? 'INT' : p.dpd && !p.cmp ? 'PD' : p.dtfl ? 'TFL' : 'Tackle'
        const lead = p.dsack ?? p.dint ?? (p.dpd && !p.cmp ? p.dpd : undefined) ?? p.dtfl ?? p.dsolo ?? p.dast?.[0]
        if (lead && !(scored && role === 'Tackle')) dc = { names, lead, role }
      }
    }
    text = text.replace(/\s+/g, ' ').trim()
    // Scoring and banners
    const dScore = (p.hs - hs) + (p.as - as)
    if (dScore > 0) {
      scoring = true
      const team = p.hs > hs ? 0 : 1
      scoreFor = dScore
      if (p.k === 'fg') banner = { kind: 'fg', title: 'FIELD GOAL', sub: `${nm(p.who ?? 'Kicker')} from ${p.dist}` }
      else if (p.saf) banner = { kind: 'td', title: `SAFETY ${ab[team]}`, sub: `${who} down in the end zone` }
      else banner = { kind: 'td', title: `TOUCHDOWN ${ab[team]}`, sub: p.dtd ? (p.int ? 'Pick six' : p.k === 'punt' ? 'Punt return' : 'Fumble return') : p.k === 'pass' ? `${nm(p.who ?? '')} to ${tgt}, ${ys(p.yds)}` : `${who}, ${ys(p.yds)}` }
    } else if (p.k === 'fg') banner = { kind: 'turnover', title: 'NO GOOD', sub: `${p.dist} yard try misses` }
    else if (p.int) banner = { kind: 'turnover', title: 'INTERCEPTED', sub: `${dName} takes it away` }
    else if (p.fum) banner = { kind: 'turnover', title: 'FUMBLE', sub: `${dName} recovers` }
    else if (p.tod) banner = { kind: 'turnover', title: 'TURNOVER ON DOWNS', sub: `${dName} takes over` }
    else if (p.k === 'sack' && p.press) banner = undefined
    else if ((p.k === 'pass' && p.cmp && p.yds >= 30) || (p.k === 'run' && p.yds >= 20) || (p.k === 'scram' && p.yds >= 20)) banner = { kind: 'big', title: 'BIG PLAY', sub: `${ys(p.yds)}` }
    const bh = hs, ba = as
    hs = p.hs; as = p.as
    // Drive bookkeeping
    if (cur) {
      cur.last = steps.length
      if (p.k !== 'pen' && p.k !== 'punt' && p.k !== 'fg' && p.k !== 'kneel') { cur.plays++; if (!p.int) cur.yards += p.yds }
      else if (p.k !== 'pen') cur.plays++
      cur.secs += Math.max(0, p.e1 - p.e0)
      if (p.dtd) finish(p.int ? 'Pick six' : p.k === 'punt' ? 'Punt, returned for a TD' : 'Fumble, returned for a TD', 0)
      else if (p.td) finish('Touchdown', scoreFor)
      else if (p.saf) finish('Safety', 0)
      else if (p.k === 'fg') finish(p.good ? 'Field goal' : 'Missed field goal', scoreFor)
      else if (p.int) finish('Interception')
      else if (p.fum) finish('Fumble')
      else if (p.k === 'punt') finish('Punt')
      else if (p.tod) finish('Turnover on downs')
      else if (p.k === 'kneel') finish('Kneel down')
    }
    prevScoring = scoring && !p.dtd ? true : p.dtd ? true : false
    // Period banner when this play is the first of a new quarter
    const per = p.per
    if (per !== prevPer && (per === 1 || per === 3) && !banner) banner = { kind: 'period', title: `QUARTER ${per + 1}`, sub: `${ab[0]} ${bh}, ${ab[1]} ${ba}` }
    prevPer = per
    let dur = DUR[p.k as StepKind] ?? 1.8
    if (p.k === 'pass' && !p.cmp && !p.int) dur = 1.8
    if (scoring) dur += 1.2
    if (p.int || p.fum) dur += 0.6
    steps.push({
      i: steps.length, kind: p.k as StepKind, o, dir, x0, x1, fdx, play: p, text, tags, clock: clockOf(p.e0, per), e0: p.e0, e1: p.e1, dd, dur,
      hs: p.hs, as: p.as, scoring, banner, drive: drives.length - 1, who: p.who, tgt: p.tgt, dc,
    })
  }
  // Close the last drive and add the final banner
  if (cur) finish('End of game')
  const otPlayed = plays.some(p => p.per === 4)
  return { steps, drives, hs, as, ot: otPlayed, seed, plays }
}

/** Runs one game with the play by play on. Same engine and same lineups as the 10,000 game run, so it is one draw from that distribution. */
export function simulateLogged(ctx: NflGameCtx, seed: number): Replay {
  const plays: NflPlay[] = []
  const res = simulateGame(ctx, 1, seed, undefined, plays)
  const r = buildReplay(ctx, plays, seed)
  r.hs = res.home[0]; r.as = res.away[0]
  return r
}

/** Which run to show first: the one whose score is closest to the middle of the runs */
export function typicalRun(runs: Replay[]): number {
  if (!runs.length) return 0
  const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
  const mt = med(runs.map(r => r.hs + r.as)), mm = med(runs.map(r => r.hs - r.as))
  let best = 0, bd = Infinity
  runs.forEach((r, i) => { const d = Math.abs(r.hs + r.as - mt) / 10 + Math.abs(r.hs - r.as - mm) / 10; if (d < bd) { bd = d; best = i } })
  return best
}

/** Running totals while a replay plays, revealed one step at a time */
export interface TeamBox { plays: number; yards: number; pass: number; rush: number; firstDowns: number; thirdA: number; thirdC: number; turnovers: number; sacks: number; pens: number; penYds: number; secs: number; fgm: number; fga: number; td: number }
export interface Line { name: string; att: number; cmp: number; yds: number; td: number; int: number }
export interface DefLine { name: string; tk: number; solo: number; sk: number; tfl: number; int: number; pd: number }
export interface Box { t: [TeamBox, TeamBox]; pass: Map<string, Line>[]; rush: Map<string, Line>[]; rec: Map<string, Line>[]; def: Map<string, DefLine>[] }
const zt = (): TeamBox => ({ plays: 0, yards: 0, pass: 0, rush: 0, firstDowns: 0, thirdA: 0, thirdC: 0, turnovers: 0, sacks: 0, pens: 0, penYds: 0, secs: 0, fgm: 0, fga: 0, td: 0 })
export const newBox = (): Box => ({ t: [zt(), zt()], pass: [new Map(), new Map()], rush: [new Map(), new Map()], rec: [new Map(), new Map()], def: [new Map(), new Map()] })
const line = (m: Map<string, Line>, name: string) => { let l = m.get(name); if (!l) { l = { name, att: 0, cmp: 0, yds: 0, td: 0, int: 0 }; m.set(name, l) } return l }
export function applyStep(b: Box, s: Step): void {
  const p = s.play
  if (!p || p.k === 'start' || s.kind === 'kick') return
  const o = s.o, d = (1 - o) as 0 | 1
  const T = b.t[o]
  T.secs += Math.max(0, p.e1 - p.e0)
  if (p.k === 'pen') { T.pens += p.penOff ? 1 : 0; T.penYds += p.penOff ? Math.abs(p.yds) : 0; if (!p.penOff) { b.t[d].pens++; b.t[d].penYds += Math.abs(p.yds) } if (p.auto) T.firstDowns++; return }
  if (p.k === 'punt') { T.plays++; return }
  if (p.k === 'fg') { T.fga++; if (p.good) T.fgm++; return }
  if (p.k === 'kneel') { T.plays++; T.rush += p.yds; T.yards += p.yds; return }
  T.plays++
  {
    const m = b.def[d]
    const dl = (n: string) => { let l = m.get(n); if (!l) { l = { name: n, tk: 0, solo: 0, sk: 0, tfl: 0, int: 0, pd: 0 }; m.set(n, l) } return l }
    if (p.dsolo) { const l = dl(p.dsolo); l.tk++; l.solo++ }
    for (const a of p.dast ?? []) dl(a).tk++
    if (p.dsack) dl(p.dsack).sk++
    if (p.dtfl) dl(p.dtfl).tfl++
    if (p.dint) dl(p.dint).int++
    if (p.dpd) dl(p.dpd).pd++
  }
  const y = p.int ? 0 : p.yds
  T.yards += y
  if (p.down === 3) { T.thirdA++; if (p.fd || p.td) T.thirdC++ }
  if (p.fd || p.td) T.firstDowns++
  if (p.int || (p.fum && !p.dtd) || p.dtd) T.turnovers++
  if (p.td) T.td++
  if (p.dtd) b.t[d].td++
  if (p.k === 'run' || p.k === 'scram') { T.rush += y; const l = line(b.rush[o], p.who ?? ''); l.att++; l.yds += y; if (p.td) l.td++ }
  // Sack yards come off the team's net passing, not the passer's line: the engine's passing yards (and the props) leave sacks out
  else if (p.k === 'sack') { T.sacks++; T.pass += y }
  else if (p.k === 'pass') {
    const q = line(b.pass[o], p.who ?? ''); q.att++
    if (p.int) q.int++
    if (p.cmp) { q.cmp++; q.yds += y; T.pass += y; if (p.td) q.td++; const r = line(b.rec[o], p.tgt ?? ''); r.cmp++; r.yds += y; if (p.td) r.td++ }
    if (p.tgt) line(b.rec[o], p.tgt).att++
  }
}

export const teamLabel = (t: TeamSim) => t.abbr
