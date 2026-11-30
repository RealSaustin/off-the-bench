/**
 * The game Feed: ESPN plays turned into cards with a short headline, the player, a running line and context chips.
 * Pure functions, so tests can check every claim. Every chip is computed from the play sequence itself; nothing is guessed.
 */
import { clockSec, type GameDetail, type Play, type Sport, isFootball } from './espn'

export interface FeedPerson { id: string; short: string; headshot?: string; pos?: string; side?: 'home' | 'away' }
export interface PlayCard {
  kind: 'play'
  key: string
  play: Play
  headline: string
  /** Scoring or big play: shown by default */
  major: boolean
  player?: FeedPerson
  /** "12 pts, 2 threes" as of this play (basketball), or the game line from the box (NFL) */
  line?: string
  /** "Assist: J. Harden (4)" or "Pass from K. Murray" */
  assist?: string
  chips: string[]
}
export interface PeriodDivider { kind: 'divider'; key: string; label: string; away: number; home: number }
export type FeedEntry = PlayCard | PeriodDivider

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
const SKIP = /^(end period|end of half|end game|end of game|end of period|substitution|jumpball|jump ball)$/i

// ---------- headlines ----------

/** Basketball headline from ESPN's play text and type: "24-foot pull-up three", "Driving layup", "Alley-oop dunk", "Missed free throw 1 of 2" */
export function hoopsHeadline(p: Pick<Play, 'text' | 'type'> & { value?: number }): string {
  const t = p.text, all = `${p.type} ${t}`.toLowerCase()
  const missed = / misses /i.test(t), made = / makes /i.test(t)
  if (/free throw/.test(all)) {
    const m = /(\d) of (\d)/.exec(t)
    return `${missed ? 'Missed ' : ''}${/technical/.test(all) ? (missed ? 'technical free throw' : 'Technical free throw') : missed ? 'free throw' : 'Free throw'}${m ? ` ${m[1]} of ${m[2]}` : ''}`
  }
  if (made || missed) {
    const dist = /(\d+)-foot/.exec(t)?.[1]
    const d = dist ? `${dist}-foot ` : ''
    const three = /three point/.test(all) || p.value === 3
    let shot: string
    if (/dunk/.test(all)) shot = /alley oop/.test(all) ? 'alley-oop dunk' : /tip/.test(all) ? 'tip dunk' : /putback/.test(all) ? 'putback dunk' : /driving/.test(all) ? 'driving dunk' : /cutting/.test(all) ? 'cutting dunk' : 'dunk'
    else if (/layup|finger roll/.test(all)) {
      const mod = /alley oop/.test(all) ? 'alley-oop ' : /putback/.test(all) ? 'putback ' : /reverse/.test(all) ? 'reverse ' : /driving/.test(all) ? 'driving ' : /cutting/.test(all) ? 'cutting ' : /running/.test(all) ? 'running ' : ''
      shot = `${mod}${/finger roll/.test(all) ? 'finger roll' : 'layup'}`
    } else if (/tip shot|tip-in|tip in/.test(all)) shot = 'tip-in'
    else if (/hook/.test(all)) shot = `${d}${/turnaround/.test(all) ? 'turnaround ' : ''}hook shot`
    else if (/floating|floater/.test(all) && !three) shot = `${d}${/driving/.test(all) ? 'driving ' : ''}floater`
    else {
      const mod = /step back|step-back|stepback/.test(all) ? 'step-back ' : /pullup|pull-up|pull up/.test(all) ? 'pull-up ' : /fade away|fadeaway/.test(all) ? (/turnaround/.test(all) ? 'turnaround fadeaway ' : 'fadeaway ') : /turnaround/.test(all) ? 'turnaround ' : /running/.test(all) ? 'running ' : ''
      shot = three ? `${d}${mod}three` : `${d}${mod}jumper`
    }
    return missed ? `Missed ${shot}` : cap(shot)
  }
  if (/turnover/.test(all)) return cap(clean(p.type).toLowerCase().replace(/turnover turnover/, 'turnover'))
  if (/block/.test(all) && !p.type) return 'Block'
  const ty = clean(p.type)
  return ty ? cap(ty.toLowerCase().replace(/ shot$/, '')) : t
}

const yardsOf = (t: string): number | undefined => {
  if (/for no gain/i.test(t)) return 0
  const m = /for (-?\d+) (?:yards?|yds?)/i.exec(t)
  return m ? Number(m[1]) : undefined
}

/** NFL headline: "42-yd TD pass", "8-yd TD run", "Pick-six", "Interception", "Sack", "48-yd field goal", "24-yd catch" */
/** A play the replay official reversed: what stood is the text after "REVERSED." */
export const nflFinalText = (t: string) => (/REVERSED\.\s*/.test(t) ? t.split(/REVERSED\.\s*/).pop()! : t)

export function nflHeadline(p: Pick<Play, 'text' | 'type'> & { scoring?: boolean }): string {
  const t = nflFinalText(p.text), ty = p.type.toLowerCase(), all = `${ty} ${t.toLowerCase()}`
  const y = yardsOf(t)
  const yd = (n: number | undefined) => (n === undefined ? '' : `${Math.abs(n)}-yd `)
  const td = /touchdown/.test(all)
  // Two-point tries (ESPN type "Two Point Pass" / "Two Point Rush", or the conversion text): never a plain "Catch" or "Run"
  // CFB overtime tries come typed as other plays ("Fumble Recovery (Own)") with the text "pass attempt failed"
  if ((/two[- ]point|2[- ]?pt conversion/.test(all) || /^\W*(#\d+\s+)?[\w.' -]+ (pass|rush|run) attempt failed\b/.test(t.toLowerCase())) && !/touchdown/.test(ty)) {
    const failed = /fail|no good|not good|incomplete|intercept|unsuccessful/.test(all)
    const good = !failed && (p.scoring === true || /succeeds|is good|good\b|for two-point conversion/.test(all))
    const how = /pass/.test(all) ? ' pass' : /rush|run/.test(ty) ? ' run' : ''
    return good ? `2-pt conversion${how}` : failed ? '2-pt try failed' : '2-pt try'
  }
  if (/intercept/.test(all)) return td ? 'Pick-six' : 'Interception'
  if (/fumble/.test(ty) && td) return 'Fumble return TD'
  if (/kickoff return.*touchdown|kickoff.*touchdown/.test(all)) return 'Kickoff return TD'
  if (/punt return.*touchdown|punt.*touchdown/.test(all) && /punt/.test(ty)) return 'Punt return TD'
  if (/passing touchdown/.test(ty) || (td && / pass /.test(t))) return `${yd(y)}TD pass`
  if (/rushing touchdown/.test(ty) || (td && /rush|run|up the middle|left end|right end|tackle|guard/.test(all))) return `${yd(y)}TD run`
  if (/safety/.test(all)) return 'Safety'
  if (/blocked/.test(all)) return 'Blocked kick'
  if (/field goal/.test(all)) {
    const d = /(\d+) yard field goal/i.exec(t)?.[1]
    const good = /field goal good/.test(ty) || /is good/i.test(t)
    return `${good ? '' : 'Missed '}${d ? `${d}-yd ` : ''}field goal`.replace(/^./, c => c.toUpperCase())
  }
  if (/sack/.test(ty) || / sacked /i.test(t)) return y !== undefined && y < 0 ? `Sack, ${Math.abs(y)}-yd loss` : 'Sack'
  if (/fumble/.test(all)) return 'Fumble'
  if (/pass incompletion|incomplete/.test(all)) return 'Incomplete pass'
  if (/pass reception|pass .* to /.test(all) && !/penalty/.test(ty)) return y !== undefined && y < 0 ? `Catch for a ${Math.abs(y)}-yd loss` : `${yd(y)}catch`.replace(/^./, c => c.toUpperCase())
  if (/^rush/.test(ty)) return y === undefined ? 'Run' : y < 0 ? `Run for a ${Math.abs(y)}-yd loss` : y === 0 ? 'Run, no gain' : `${y}-yd run`
  if (/punt/.test(ty)) { const d = /punts (\d+) yards/i.exec(t)?.[1]; return d ? `${d}-yd punt` : 'Punt' }
  if (/kickoff/.test(ty)) return 'Kickoff'
  if (/penalty/.test(ty)) { const m = /PENALTY on [^,]+, ([^,]+),/i.exec(t); return m ? `Penalty: ${m[1].toLowerCase()}` : 'Penalty' }
  return p.type ? cap(clean(p.type).toLowerCase()) : t
}

export const headline = (p: Play, sport: Sport) => (isFootball(sport) ? nflHeadline(p) : hoopsHeadline(p))

// ---------- people ----------

const nameKey = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')
const NAME = String.raw`[A-Z][A-Za-z]*\.(?:\s?[A-Z][A-Za-z'’-]*\.?)+`
// NAME is case-sensitive initials ("T.Lawrence"). Never add the `i` flag: [A-Z] would
// match every word and the optional trailing period backtracks enough to freeze the page.
const NAME_RUNNER = new RegExp(`(?:^|\\.\\s*)(${NAME}) (?=up the middle|left end|right end|left tackle|right tackle|left guard|right guard)`)
const NAME_FIRST = new RegExp(`^(${NAME})`)
const NAME_INT = new RegExp(`(?:INTERCEPTED|[Ii]ntercepted) by (${NAME})`)
const NAME_SACK = new RegExp(`\\((?:sack split by )?(${NAME})`)
const NAME_TO = new RegExp(` to (${NAME})`)
/** NFL: who the play is about, from the text. Catches and TD passes: the receiver, with the passer as the assist; sacks: the defender; picks: the defender. */
export function nflPeople(text: string, type: string): { hero?: string; helper?: string; helperRole?: 'pass' | 'sacked' } {
  const t = nflFinalText(text).replace(/^\([^)]*\)\s*/, '').replace(/^[A-Z][A-Za-z]*\.[A-Za-z'’-]+ reported(?: in)? as eligible[.,]?\s*/i, '')
  const runner = NAME_RUNNER.exec(t)?.[1]
  const first = NAME_FIRST.exec(t)?.[1]
  const ty = type.toLowerCase()
  if (/intercept/i.test(t)) { const by = NAME_INT.exec(t)?.[1]; return { hero: by, helper: first, helperRole: undefined } }
  if (/sack/.test(ty) || / sacked /i.test(t)) { const by = NAME_SACK.exec(t)?.[1]; return { hero: by ?? first, helper: by ? first : undefined, helperRole: by ? 'sacked' : undefined } }
  if (/ pass /.test(t) && !/incomplete/i.test(t)) { const to = NAME_TO.exec(t)?.[1]; if (to) return { hero: to, helper: first, helperRole: 'pass' } }
  return { hero: runner ?? first }
}

// ---------- the feed ----------

const regPeriods = (s: Sport) => (s === 'cbb' ? 2 : 4)
const periodLen = (s: Sport, period: number) => (period > regPeriods(s) ? 300 : s === 'nba' ? 720 : s === 'cbb' ? 1200 : 900)
/** Game seconds elapsed at a play */
export function elapsed(sport: Sport, period: number, clock: string): number {
  let e = 0
  for (let k = 1; k < period; k++) e += periodLen(sport, k)
  return e + Math.max(0, periodLen(sport, period) - clockSec(clock))
}
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`
const ordinal = (n: number) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`)
export function periodEndLabel(sport: Sport, period: number): string {
  const reg = regPeriods(sport)
  if (period > reg) return period - reg === 1 ? 'End of OT' : `End of ${period - reg}OT`
  if (sport === 'cbb') return period === 1 ? 'Halftime' : 'End of 2nd half'
  if (period === 2) return 'Halftime'
  return `End of ${ordinal(period)}`
}
const isThree = (p: Play) => /three point/i.test(p.text) || p.value === 3
const madeFg = (p: Play) => p.scoring && !/free throw/i.test(`${p.type} ${p.text}`)
const lead = (p: { homeScore: number; awayScore: number }) => p.homeScore - p.awayScore

/**
 * Context chips for the play at index i of the oldest-first list. Only facts the sequence proves:
 * scoring runs, straight made threes, the first team three in a while, lead changes and ties, the largest lead, player point milestones, unanswered NFL points.
 */
export function contextChips(plays: Play[], i: number, sport: Sport, abbr: { home: string; away: string }): string[] {
  const p = plays[i]
  if (!p.scoring || !p.team) return []
  const me = p.team, them = me === 'home' ? 'away' : 'home'
  const ab = abbr[me]
  const out: string[] = []
  // points each scoring play added, from the score change against the previous play
  const delta = (k: number): { home: number; away: number } => {
    const prev = k > 0 ? plays[k - 1] : { homeScore: 0, awayScore: 0 }
    return { home: Math.max(0, plays[k].homeScore - prev.homeScore), away: Math.max(0, plays[k].awayScore - prev.awayScore) }
  }
  const prev = i > 0 ? plays[i - 1] : { homeScore: 0, awayScore: 0 }
  if (!isFootball(sport)) {
    // scoring run: the biggest window ending here that starts with this team scoring, at least 8 points, opponent at most a third of that
    let a = 0, b = 0, best: [number, number] | null = null
    for (let k = i; k >= 0 && i - k < 200; k--) {
      const d = delta(k)
      a += d[me]; b += d[them]
      if (b * 2 > a && a > 0) break
      if (d[me] > 0 && a >= 8 && b * 3 <= a && (!best || a - b > best[0] - best[1])) best = [a, b]
    }
    if (best) out.push(`${ab} ${best[0]}-${best[1]} run`)
    if (isThree(p) && madeFg(p)) {
      // straight made threes by the team, over its three point tries
      let n = 0
      for (let k = i; k >= 0; k--) { const q = plays[k]; if (q.team !== me || !q.shooting || !isThree(q)) continue; if (q.scoring) n++; else break }
      if (n >= 3) out.push(`${n} straight made ${ab} threes`)
      const before = plays.slice(0, i).reverse().find(q => q.team === me && isThree(q) && madeFg(q))
      const now = elapsed(sport, p.period, p.clock)
      const gap = now - (before ? elapsed(sport, before.period, before.clock) : 0)
      if (!before && now >= 300) out.push(`First ${ab} three of the game`)
      else if (before && gap >= 300) out.push(`First ${ab} three in ${mmss(gap)}`)
    }
    if (p.athleteId) {
      let total = 0
      for (let k = 0; k <= i; k++) { const q = plays[k]; if (q.scoring && q.athleteId === p.athleteId) total += q.value ?? 0 }
      const before = total - (p.value ?? 0)
      const mark = [50, 40, 30, 20].find(m => before < m && total >= m)
      if (mark) out.push(`Reaches ${mark} points`)
    }
  } else {
    // unanswered points
    let a = 0
    for (let k = i; k >= 0; k--) { const d = delta(k); if (d[them] > 0) break; a += d[me] }
    if (a >= 10 && a > delta(i)[me]) out.push(`${a} unanswered points`)
  }
  const l0 = lead(prev), l1 = lead(p)
  const sign = (x: number) => (x > 0 ? 'home' : x < 0 ? 'away' : null)
  if (l1 === 0 && l0 !== 0) out.push(`Ties it at ${p.homeScore}`)
  else if (sign(l1) === me && sign(l0) !== me) {
    const ledBefore = plays.slice(0, i).some(q => sign(lead(q)) === them)
    out.push(sign(l0) === them || ledBefore ? 'Lead change' : `${ab} take the lead`)
  }
  const margin = me === 'home' ? l1 : -l1
  if (margin >= 10) {
    const maxBefore = Math.max(0, ...plays.slice(0, i).map(q => (me === 'home' ? lead(q) : -lead(q))))
    if (margin > maxBefore) out.push(`Largest lead, ${margin}`)
  }
  return out.slice(0, 3)
}

type Detail = Pick<GameDetail, 'plays' | 'roster' | 'box' | 'game'>

/** NFL: the player's game line from the box score, for the group the play belongs to */
function nflLine(d: Detail, id: string, play: Play): string | undefined {
  const ty = play.type.toLowerCase()
  const want = /pass|reception|touchdown/.test(ty) && / pass /.test(play.text) ? ['receiving', 'passing'] : /rush/.test(ty) ? ['rushing'] : /sack/.test(ty) ? ['defensive'] : /intercept/.test(ty) ? ['interceptions', 'defensive'] : /field goal|extra/.test(ty) ? ['kicking'] : /punt/.test(ty) ? ['punting'] : ['rushing', 'receiving', 'passing', 'defensive']
  for (const key of want) for (const t of d.box) for (const g of t.groups) {
    if (g.key !== key) continue
    const a = g.athletes.find(x => x.id === id)
    if (!a || a.dnp) continue
    const v = (l: string) => a.stats[g.labels.indexOf(l)]
    if (key === 'passing') return `${v('C/ATT')} · ${v('YDS')} yds · ${v('TD')} TD`
    if (key === 'rushing') return `${v('CAR')} car · ${v('YDS')} yds${v('TD') !== '0' ? ` · ${v('TD')} TD` : ''}`
    if (key === 'receiving') return `${v('REC')} rec · ${v('YDS')} yds${v('TD') !== '0' ? ` · ${v('TD')} TD` : ''}`
    if (key === 'defensive') return `${v('TOT')} tackle${v('TOT') === '1' ? '' : 's'} · ${v('SACKS')} sack${v('SACKS') === '1' ? '' : 's'}`
    if (key === 'interceptions') return `${v('INT')} INT`
    if (key === 'kicking') return `${v('FG')} FG · ${v('XP')} XP`
    if (key === 'punting') return `${v('NO')} punts · ${v('AVG')} avg`
  }
  return undefined
}

/** Roster ids by name key: the box score short name and, since NFL play text says "K.Murray" or "A.St. Brown", first initial plus the rest of the name */
export function rosterNames(roster: Detail['roster']): Map<string, string> {
  const byName = new Map<string, string>()
  for (const [id, r] of Object.entries(roster)) {
    byName.set(nameKey(r.short), id)
    for (const n of [r.name, r.short]) { const m = n ? /^(\S)\S*\s+(.+)$/.exec(n) : null; if (m && !byName.has(nameKey(m[1] + m[2]))) byName.set(nameKey(m[1] + m[2]), id) }
  }
  return byName
}
export interface FieldPerson { id?: string; short: string; jersey?: string; headshot?: string; side?: 'home' | 'away' }
/**
 * Who had the ball on an NFL play, for the field pin, matched from the play text to the box score roster (ESPN summary plays carry no
 * athlete ids). A completed pass gives the passer then the receiver; anything else gives the one player with the ball at the end.
 */
export function nflBallPeople(p: Pick<Play, 'text' | 'type'>, roster: Detail['roster'], byName = rosterNames(roster)): { passer?: FieldPerson; carrier?: FieldPerson } {
  const who = nflPeople(p.text, p.type)
  const look = (n?: string): FieldPerson | undefined => {
    if (!n) return undefined
    const id = byName.get(nameKey(n)), r = id ? roster[id] : undefined
    return r ? { id, short: r.short, jersey: r.jersey, headshot: r.headshot, side: r.side } : { short: n.replace(/\.(?=\S)/, '. ') }
  }
  if (who.helperRole === 'pass') return { passer: look(who.helper), carrier: look(who.hero) }
  if (who.helperRole === 'sacked') return { carrier: look(who.helper) }
  return { carrier: look(who.hero) }
}

/** Newest first: play cards with period dividers between periods. `major` marks the default view (scoring and big plays). */
export function buildPlayFeed(d: Detail, sport: Sport): FeedEntry[] {
  const plays = [...d.plays].reverse().filter(p => !SKIP.test(clean(p.type)))
  const abbr = { home: d.game?.home.abbr ?? 'HOME', away: d.game?.away.abbr ?? 'AWAY' }
  const byName = rosterNames(d.roster)
  const person = (id?: string): FeedPerson | undefined => { const r = id ? d.roster[id] : undefined; return r && id ? { id, short: r.short, headshot: r.headshot, pos: r.pos, side: r.side } : undefined }
  const pts = new Map<string, number>(), threes = new Map<string, number>(), ast = new Map<string, number>()
  const out: FeedEntry[] = []
  plays.forEach((p, i) => {
    const next = plays[i + 1]
    let player: FeedPerson | undefined, line: string | undefined, assist: string | undefined
    if (isFootball(sport)) {
      const who = nflPeople(p.text, p.type)
      const hid = who.hero ? byName.get(nameKey(who.hero)) : undefined
      player = person(hid) ?? (who.hero ? { id: who.hero, short: who.hero.replace(/\.(?=\S)/, '. ') } : undefined)
      if (hid) line = nflLine(d, hid, p)
      if (who.helper && who.helperRole) { const h = person(byName.get(nameKey(who.helper))); const nm = h?.short ?? who.helper.replace(/\.(?=\S)/, '. '); assist = who.helperRole === 'pass' ? `Pass from ${nm}` : `Sacked ${nm}` }
    } else if (p.athleteId) {
      player = person(p.athleteId)
      if (p.scoring) {
        pts.set(p.athleteId, (pts.get(p.athleteId) ?? 0) + (p.value ?? 0))
        if (isThree(p) && madeFg(p)) threes.set(p.athleteId, (threes.get(p.athleteId) ?? 0) + 1)
      }
      if (player && (p.scoring || p.shooting)) { const n = pts.get(p.athleteId) ?? 0, k = threes.get(p.athleteId) ?? 0; line = `${n} pt${n === 1 ? '' : 's'}${k ? `, ${k} three${k === 1 ? '' : 's'}` : ''}` }
      if (p.assistId) { ast.set(p.assistId, (ast.get(p.assistId) ?? 0) + 1); const a = person(p.assistId); if (a) assist = `Assist: ${a.short} (${ast.get(p.assistId)})` }
    }
    const yds = isFootball(sport) && /^(rush|pass reception)/i.test(p.type) ? yardsOf(p.text) : undefined
    const major = p.scoring || p.big || (yds !== undefined && yds >= 20)
    out.push({ kind: 'play', key: p.id, play: p, headline: headline(p, sport), major, player, line, assist, chips: contextChips(plays, i, sport, abbr) })
    if (next && next.period > p.period) out.push({ kind: 'divider', key: `end-${p.period}`, label: periodEndLabel(sport, p.period), away: p.awayScore, home: p.homeScore })
  })
  const last = plays.at(-1)
  if (last && d.game?.state === 'post') out.push({ kind: 'divider', key: 'final', label: 'Final', away: d.game.away.score ?? last.awayScore, home: d.game.home.score ?? last.homeScore })
  return out.reverse()
}
