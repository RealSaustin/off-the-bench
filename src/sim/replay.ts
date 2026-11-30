import { isCbb } from '../league'
import type { GameEvent, SimContext } from './engine'
import { FP_WEIGHTS } from './series'

export interface BoxLine {
  pts: number; reb: number; ast: number; stl: number; blk: number; tov: number
  fgm: number; fga: number; tpm: number; tpa: number; ftm: number; fta: number; fouls: number; secs: number
}
export const emptyLine = (): BoxLine => ({ pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, fouls: 0, secs: 0 })
export const fantasy = (b: BoxLine) => b.pts * FP_WEIGHTS.pts + b.reb * FP_WEIGHTS.reb + b.ast * FP_WEIGHTS.ast + b.stl * FP_WEIGHTS.stl + b.blk * FP_WEIGHTS.blk + b.tov * FP_WEIGHTS.tov

export interface ReplayState {
  box: BoxLine[]
  lineup: [number[], number[]]
}
export function newReplayState(n: number): ReplayState {
  return { box: Array.from({ length: n }, emptyLine), lineup: [[], []] }
}

/** Apply one logged event to the live box score. Mirrors what the engine counted. */
export function applyEvent(st: ReplayState, ev: GameEvent): void {
  const b = st.box
  switch (ev.k) {
    case 'poss':
      for (const t of [0, 1] as const) for (const i of st.lineup[t]) b[i].secs += ev.dur
      break
    case 'lineup': st.lineup[ev.team] = ev.ids.slice(); break
    case 'shot':
      b[ev.a].fga++; if (ev.three) b[ev.a].tpa++
      if (ev.made) { b[ev.a].fgm++; b[ev.a].pts += ev.pts; if (ev.three) b[ev.a].tpm++; if (ev.ast !== undefined) b[ev.ast].ast++ }
      if (ev.blk !== undefined) b[ev.blk].blk++
      break
    case 'ft': b[ev.a].fta++; if (ev.made) { b[ev.a].ftm++; b[ev.a].pts++ } break
    case 'reb': b[ev.a].reb++; break
    case 'tov': b[ev.a].tov++; if (ev.stl !== undefined) b[ev.stl].stl++; break
    case 'foul': b[ev.a].fouls++; break
  }
}

export interface PlayerMeta { idx: number; id: string; name: string; short: string; pos: string; number: number; team: 0 | 1; starter: boolean }
export function playerMeta(ctx: SimContext): PlayerMeta[] {
  return ctx.profiles.map((p, i) => {
    const parts = p.name.split(' ')
    return { idx: i, id: p.id, name: p.name, short: `${parts[0][0]}. ${parts.slice(1).join(' ')}`, pos: p.pos, number: p.number, team: ctx.teamOf[i] as 0 | 1, starter: p.starter }
  })
}

export interface Banner { id: string; kind: 'three' | 'andone' | 'block' | 'hot' | 'foul' | 'run' | 'lead' | 'milestone' | 'period' | 'steal'; title: string; sub: string; team: 0 | 1 | -1 }
export interface Annotated { ev: GameEvent; text: string; clock: string; banners: Banner[] }

// College games are simulated in four 10 minute segments (so the summary keeps one shape) but shown as two 20 minute halves
export const periodLen = (p: number) => (p <= 4 ? (isCbb() ? 1200 : 720) : 300)
export const periodStart = (p: number) => (p <= 4 ? (isCbb() ? (p <= 2 ? 0 : 1200) : (p - 1) * 720) : (isCbb() ? 2400 : 2880) + (p - 5) * 300)
export const periodLabel = (p: number) => (p <= 4 ? (isCbb() ? (p <= 2 ? '1H' : '2H') : `Q${p}`) : p === 5 ? 'OT' : `${p - 4}OT`)
export function clockText(t: number, p: number): string {
  const rem = Math.max(0, periodStart(p) + periodLen(p) - t)
  const m = Math.floor(rem / 60), s = Math.floor(rem % 60)
  return `${periodLabel(p)} ${m}:${s.toString().padStart(2, '0')}`
}

/**
 * Turn the raw event log into a play by play feed plus banner triggers:
 * threes, and ones, blocks, HOT HAND (3 straight FGs), FOUL TROUBLE, scoring RUNS, late LEAD CHANGES, milestones and period breaks.
 */
export function annotate(events: GameEvent[], ctx: SimContext, meta: PlayerMeta[]): Annotated[] {
  const out: Annotated[] = []
  const box: BoxLine[] = Array.from({ length: meta.length }, emptyLine)
  const streak = new Array(meta.length).fill(0)
  const hotUntil = new Array(meta.length).fill(-1)
  const milestoneDone = new Set<string>()
  const run = [0, 0]
  const runShown = [0, 0]
  let lastLeader = 0
  let lastPer = 1
  const abbr = [ctx.home.abbr, ctx.away.abbr]
  let uid = 0
  const mk = (kind: Banner['kind'], title: string, sub: string, team: 0 | 1 | -1): Banner => ({ id: `b${uid++}`, kind, title, sub, team })

  const checkMilestones = (a: number, banners: Banner[]) => {
    const l = box[a], m = meta[a]
    for (const th of [20, 30, 40]) if (l.pts >= th && !milestoneDone.has(`${a}p${th}`)) { milestoneDone.add(`${a}p${th}`); banners.push(mk('milestone', `${th} POINTS`, m.name, m.team)) }
    const cats = (l.pts >= 10 ? 1 : 0) + (l.reb >= 10 ? 1 : 0) + (l.ast >= 10 ? 1 : 0)
    if (cats >= 3 && !milestoneDone.has(`${a}td`)) { milestoneDone.add(`${a}td`); banners.push(mk('milestone', 'TRIPLE-DOUBLE', m.name, m.team)) }
    else if (cats >= 2 && !milestoneDone.has(`${a}dd`)) { milestoneDone.add(`${a}dd`); banners.push(mk('milestone', 'DOUBLE-DOUBLE', m.name, m.team)) }
  }
  const scoreRun = (team: 0 | 1, pts: number, banners: Banner[]) => {
    run[team] += pts; run[1 - team] = 0; runShown[1 - team] = 0
    if (run[team] >= 8 && run[team] >= runShown[team] + 2 && (runShown[team] === 0 || run[team] >= runShown[team] + 2)) {
      runShown[team] = run[team]
      banners.push(mk('run', `${run[team]}-0 RUN`, `${abbr[team]} on a roll`, team))
    }
  }

  for (const ev of events) {
    const banners: Banner[] = []
    let text = ''
    // College: the segment break inside a half is not a real break
    if (ev.k !== 'end' && ev.per !== lastPer && isCbb() && ev.per <= 4 && periodLabel(ev.per) === periodLabel(lastPer)) lastPer = ev.per
    if (ev.k !== 'end' && ev.per !== lastPer) {
      banners.push(mk('period', ev.per <= 4 ? `END OF ${periodLabel(lastPer)}` : 'OVERTIME', `${abbr[0]} ${ev.hs}  ${abbr[1]} ${ev.as}`, -1))
      lastPer = ev.per
    }
    switch (ev.k) {
      case 'shot': {
        const m = meta[ev.a]
        const kind = ev.three ? '3PT' : '2PT'
        if (ev.made) {
          text = `${m.short} makes ${kind}${ev.ast !== undefined ? ` (${meta[ev.ast].short} assists)` : ''}${ev.andOne ? ' and is fouled' : ''}`
          box[ev.a].pts += ev.pts; box[ev.a].fgm++; box[ev.a].fga++
          if (ev.ast !== undefined) box[ev.ast].ast++
          streak[ev.a]++
          if (ev.three) banners.push(mk('three', 'THREE', `${m.short}${ev.ast !== undefined ? `, assist ${meta[ev.ast].short}` : ''}`, ev.team))
          if (ev.andOne) banners.push(mk('andone', 'AND ONE', m.short, ev.team))
          if (streak[ev.a] >= 3 && ev.t > hotUntil[ev.a]) { hotUntil[ev.a] = ev.t + 420; banners.push(mk('hot', 'HOT HAND', `${m.short} has hit ${streak[ev.a]} straight`, ev.team)) }
          scoreRun(ev.team, ev.pts, banners)
          checkMilestones(ev.a, banners)
          const lead = Math.sign(ev.hs - ev.as)
          if (ev.per >= 4 && lead !== 0 && lead !== lastLeader && lastLeader !== 0) banners.push(mk('lead', 'LEAD CHANGE', `${abbr[lead > 0 ? 0 : 1]} ${Math.max(ev.hs, ev.as)}, ${abbr[lead > 0 ? 1 : 0]} ${Math.min(ev.hs, ev.as)}`, lead > 0 ? 0 : 1))
          if (lead !== 0) lastLeader = lead
        } else {
          box[ev.a].fga++; streak[ev.a] = 0
          if (ev.blk !== undefined) {
            text = `${meta[ev.blk].short} blocks ${m.short}`
            box[ev.blk].blk++
            banners.push(mk('block', 'BLOCKED', `${meta[ev.blk].short} rejects ${m.short}`, meta[ev.blk].team))
          } else text = `${m.short} misses ${kind}`
        }
        break
      }
      case 'ft': {
        const m = meta[ev.a]
        text = `${m.short} ${ev.made ? 'makes' : 'misses'} free throw ${ev.n} of ${ev.of}`
        if (ev.made) { box[ev.a].pts++; scoreRun(ev.team, 1, banners); checkMilestones(ev.a, banners) }
        break
      }
      case 'reb': text = `${meta[ev.a].short} ${ev.off ? 'offensive' : 'defensive'} rebound`; box[ev.a].reb++; checkMilestones(ev.a, banners); break
      case 'tov':
        text = `${meta[ev.a].short} turnover${ev.stl !== undefined ? `, stolen by ${meta[ev.stl].short}` : ''}`
        streak[ev.a] = 0
        break
      case 'foul': {
        const m = meta[ev.a]
        text = `${m.short} ${ev.shooting ? 'shooting ' : ''}foul (${ev.n})`
        box[ev.a].fouls++
        const fo = isCbb() ? 5 : 6
        const trouble = isCbb() ? (ev.n === 2 && ev.t < 1200) || ev.n === 4 : (ev.n === 3 && ev.t < 1440) || (ev.n === 4 && ev.per <= 3) || ev.n === 5
        if (ev.n >= fo) banners.push(mk('foul', 'FOULED OUT', m.short, m.team))
        else if (trouble) banners.push(mk('foul', 'FOUL TROUBLE', `${m.short} has ${ev.n} fouls`, m.team))
        break
      }
      case 'lineup': text = ''; break
      case 'poss': text = ''; break
      case 'end': text = 'Final'; break
    }
    out.push({ ev, text, clock: clockText(ev.t, ev.per), banners })
  }
  return out
}
