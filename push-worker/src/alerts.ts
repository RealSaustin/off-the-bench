/**
 * Alert logic, pure and testable: diff two snapshots of one game (plus any new football plays)
 * into events, then decide per device what to send (follow type, toggles, quiet hours,
 * per-game rate limit) and coalesce a tick's events into one short notification.
 */
import { isFootball, type CorePlay, type Snap, type Sport } from './espn'
import type { PickPref } from './perks'

export type ScoreMode = 'all' | 'close' | 'off'
export interface Prefs {
  v: 1
  alerts: { start: boolean; score: ScoreMode; big: boolean; final: boolean; breaks: boolean; news: boolean; /** Perks only */ picks?: boolean; trivia?: boolean }
  quiet: { on: boolean; from: string; to: string }
  tz: string
  teams: { sport: Sport; id: string; abbr: string }[]
  games: { sport: Sport; id: string; start: number; away: string; home: string }[]
  sports: Sport[]
  /** Set by the Perks app. Saved games get the same alerts as followed teams, plus picks and trivia. */
  app?: 'perks'; picks?: PickPref[]; /** last day trivia was played, and the run it was part of */ tq?: string; run?: number
}
export const DEFAULT_PREFS: Prefs = { v: 1, alerts: { start: true, score: 'close', big: true, final: true, breaks: true, news: true }, quiet: { on: false, from: '23:00', to: '08:00' }, tz: 'America/Los_Angeles', teams: [], games: [], sports: [] }

export type EvKind = 'soon' | 'score' | 'lead' | 'close' | 'td' | 'turnover' | 'long' | 'clutch' | 'final' | 'update' | 'break'
export interface Ev { kind: EvKind; side?: 'home' | 'away'; label?: string; detail?: string }
/** Per-game memory kept with the stored snapshot */
export interface Memo { leader?: 'home' | 'away'; closeSent?: boolean; finalSent?: boolean; lastPlay?: string; lastTeam?: string; /** periods whose break alert went out */ breaks?: number[] }

/** A period break outranks the score that came with it, so the note reads 'Halftime · …' with the TD folded into the body */
const PRIORITY: Record<EvKind, number> = { final: 100, break: 95, td: 90, turnover: 85, clutch: 80, lead: 70, long: 60, score: 50, update: 45, close: 40, soon: 30 }
/** Sent even inside the per-game gap (still coalesced and capped) */
const CRITICAL = new Set<EvKind>(['final', 'soon', 'td', 'turnover', 'clutch', 'break'])

export const clockSecs = (c: string): number => { const m = /^(\d+):(\d{2})/.exec(c.trim()); if (m) return +m[1] * 60 + +m[2]; const s = Number.parseFloat(c); return Number.isFinite(s) ? s : 0 }
/** Final regulation period: Q4 (NFL, CFB, NBA) or 2nd half (CBB); OT is later still */
const lastPeriod = (s: Sport) => s === 'cbb' ? 2 : 4
const leaderOf = (s: Pick<Snap, 'home' | 'away'>): 'home' | 'away' | undefined => s.home.score > s.away.score ? 'home' : s.away.score > s.home.score ? 'away' : undefined

/** Close and late: football Q4/OT inside 5:00 within 8; basketball final period/OT inside 3:00 within 5. */
export function isCloseLate(s: Snap): boolean {
  if (s.state !== 'in' || s.period < lastPeriod(s.sport)) return false
  const fb = isFootball(s.sport)
  return clockSecs(s.clock) <= (fb ? 300 : 180) && Math.abs(s.home.score - s.away.score) <= (fb ? 8 : 5)
}

/** Period break from ESPN's status (not the clock): the period that just ended and its label, or null.
 *  Football: Q1, half, Q3, end of regulation (Q4 into OT). NBA: Q1, half, Q3. CBB: halftime only. */
export function breakOf(s: Pick<Snap, 'sport' | 'state' | 'period' | 'detail' | 'status'>): { period: number; label: string } | null {
  if (s.state !== 'in') return null
  const half = s.status === 'STATUS_HALFTIME' || /halftime/i.test(s.detail)
  const end = s.status === 'STATUS_END_PERIOD' || /^end of /i.test(s.detail)
  if (!half && !end) return null
  if (s.sport === 'cbb') return s.period === 1 ? { period: 1, label: 'Halftime' } : null
  const p = s.period
  if (p === 2 || half) return { period: 2, label: 'Halftime' }
  if (p === 1) return { period: 1, label: 'End of Q1' }
  if (p === 3) return { period: 3, label: 'End of Q3' }
  if (p === 4 && isFootball(s.sport)) return { period: 4, label: 'End of regulation' }
  return null
}

const footballLabel = (pts: number) => pts >= 6 ? 'TD' : pts === 3 ? 'FG' : pts === 2 ? '2 PTS' : pts === 1 ? 'XP' : ''

/** Snapshot diff -> events. `memo` is updated in place. */
export function diffSnap(prev: Snap | undefined, next: Snap, memo: Memo): Ev[] {
  const ev: Ev[] = []
  const fb = isFootball(next.sport)
  const brk = breakOf(next)
  if (!prev) { memo.leader = leaderOf(next) ?? memo.leader; if (next.state === 'post') memo.finalSent = true; if (brk) memo.breaks = [brk.period]; return ev } // first look: baseline only, no history alerts
  if (next.state === 'in' || next.state === 'post') {
    for (const side of ['away', 'home'] as const) {
      const d = next[side].score - prev[side].score
      if (d > 0) ev.push(fb ? { kind: 'score', side, label: footballLabel(d) } : { kind: 'update', side })
    }
    const lead = leaderOf(next)
    if (lead && memo.leader && lead !== memo.leader) {
      const late = next.period >= lastPeriod(next.sport)
      if (fb || late) ev.push({ kind: 'lead', side: lead })
      if (!fb && late && clockSecs(next.clock) <= 60) ev.push({ kind: 'clutch', side: lead })
    }
    if (lead) memo.leader = lead
    if (!memo.closeSent && isCloseLate(next)) { memo.closeSent = true; ev.push({ kind: 'close' }) }
    if (brk && !(memo.breaks ?? []).includes(brk.period)) { memo.breaks = [...(memo.breaks ?? []), brk.period]; ev.push({ kind: 'break', label: brk.label }) }
  }
  if (next.state === 'post' && !memo.finalSent) { memo.finalSent = true; ev.push({ kind: 'final' }) }
  return ev
}

const LONG_TYPES = /rush|pass reception|passing touchdown|rushing touchdown|return touchdown/i
/** New football plays -> TD, turnover (INT, fumble, blocked kick) and 40+ yard plays. */
export function playEvents(plays: CorePlay[], snap: Pick<Snap, 'home' | 'away'>): Ev[] {
  const out: Ev[] = []
  const sideOf = (team?: string) => team === snap.home.id ? 'home' : team === snap.away.id ? 'away' : undefined
  for (const p of plays) {
    const side = sideOf(p.team)
    const isTd = /touchdown/i.test(p.type) || (p.scoring && p.value >= 6)
    const turnover = p.turnover || /interception|fumble recovery \(opponent\)|fumble return|blocked (punt|field goal)/i.test(p.type)
    if (turnover) out.push({ kind: 'turnover', side, label: /intercept/i.test(p.type) ? 'INT' : /fumble/i.test(p.type) ? 'FUMBLE' : /blocked/i.test(p.type) ? 'BLOCKED KICK' : 'TURNOVER', detail: isTd ? 'returned for a TD' : undefined })
    if (isTd) {
      const kind = /pass/i.test(p.type) ? 'pass' : /rush/i.test(p.type) ? 'run' : /return/i.test(p.type) ? 'return' : ''
      out.push({ kind: 'td', side, label: 'TD', detail: p.yards > 0 && kind ? `${p.yards}-yd ${kind}` : undefined })
    } else if (p.yards >= 40 && LONG_TYPES.test(p.type) && !turnover) {
      out.push({ kind: 'long', side, label: 'BIG PLAY', detail: `${p.yards}-yd ${/rush/i.test(p.type) ? 'run' : 'catch'}` })
    }
  }
  return out
}

/** Device-side filter: which events this device wants for this game. */
export function wanted(ev: Ev, p: Prefs, follow: { team: boolean; reminder: boolean }, sport: Sport): boolean {
  const a = p.alerts
  if (ev.kind === 'soon') return follow.reminder || (follow.team && a.start)
  if (ev.kind === 'final') return a.final
  if (ev.kind === 'break') return follow.team && a.breaks !== false
  if (!follow.team) return false // reminder-only games: start and final
  switch (ev.kind) {
    case 'td': return a.big || a.score === 'all'
    case 'turnover': case 'long': return a.big
    case 'clutch': return a.big || a.score !== 'off'
    case 'score': return a.score === 'all' && ev.label !== 'XP'
    case 'update': return a.score === 'all' && !isFootball(sport)
    case 'lead': case 'close': return a.score !== 'off'
  }
  return false
}

/** Quiet hours in the device's own time zone ('22:00' to '07:30' wraps midnight). */
export function inQuiet(p: Prefs, now: number): boolean {
  if (!p.quiet?.on) return false
  let hm: string
  try { hm = new Intl.DateTimeFormat('en-GB', { timeZone: p.tz || 'UTC', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(now)) } catch { return false }
  const mins = (s: string) => { const [h, m] = s.split(':').map(Number); return ((h || 0) % 24) * 60 + (m || 0) }
  const t = mins(hm), a = mins(p.quiet.from), b = mins(p.quiet.to)
  return a === b ? false : a < b ? t >= a && t < b : t >= a || t < b
}

export interface Log { lastAt: number; count: number; kinds: string[]; lastUpdate?: number }
export const RATE = { gapMs: 60_000, updateGapMs: 5 * 60_000, maxPerGame: 20 }
/** Per device and game: drop non-critical events inside the gap, cap the total, never repeat soon/final/close. */
export function rateLimit(evs: Ev[], log: Log | undefined, now: number): Ev[] {
  const l = log ?? { lastAt: 0, count: 0, kinds: [] }
  let out = evs.filter(e => !((e.kind === 'soon' || e.kind === 'final' || e.kind === 'close') && l.kinds.includes(e.kind)))
  if (l.count >= RATE.maxPerGame) out = out.filter(e => e.kind === 'final')
  if (now - l.lastAt < RATE.gapMs) out = out.filter(e => CRITICAL.has(e.kind) || (e.kind === 'score' && e.label === 'TD'))
  if (l.lastUpdate && now - l.lastUpdate < RATE.updateGapMs) out = out.filter(e => e.kind !== 'update')
  return out
}

const EMOJI = (s: Sport) => isFootball(s) ? '🏈' : '🏀'
export function periodLabel(s: Snap): string {
  const p = s.period, lp = lastPeriod(s.sport)
  if (p > lp) return p - lp > 1 ? `${p - lp}OT` : 'OT'
  return s.sport === 'cbb' ? (p === 1 ? '1H' : '2H') : `Q${p}`
}
export const scoreLine = (s: Snap) => `${s.away.abbr} ${s.away.score}, ${s.home.abbr} ${s.home.score}`
export const situation = (s: Snap) => s.state === 'in' ? (/half/i.test(s.detail) ? 'Half' : /end/i.test(s.detail) ? s.detail : `${periodLabel(s)} ${s.clock}`) : s.state === 'post' ? (s.period > lastPeriod(s.sport) ? `Final/${periodLabel(s)}` : 'Final') : ''

export interface Note { title: string; body: string; tag: string; url: string; kinds: EvKind[]; rank: number; /** replace the game's last alert without sound or vibration */ silent?: boolean }
/** One notification for a device-game tick: the top event's headline, the score line underneath. */
export function compose(evs: Ev[], s: Snap, opts: { tz?: string; now?: number; game?: { away: string; home: string; start: number }; recent?: string } = {}): Note | null {
  if (!evs.length) return null
  const top = [...evs].sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind])[0]
  const ab = (side?: 'home' | 'away') => side ? s[side].abbr : ''
  const e = EMOJI(s.sport), fb = isFootball(s.sport)
  const line = `${scoreLine(s)}${situation(s) ? ` · ${situation(s)}` : ''}`
  let title: string, body = line
  switch (top.kind) {
    case 'soon': {
      const g = opts.game ?? { away: s.away.abbr, home: s.home.abbr, start: s.start }
      const t = new Intl.DateTimeFormat('en-US', { timeZone: opts.tz || 'UTC', hour: 'numeric', minute: '2-digit' }).format(new Date(g.start))
      const mins = opts.now ? Math.max(1, Math.round((g.start - opts.now) / 60e3)) : 0
      title = `⏰ ${g.away} @ ${g.home} ${mins ? `in ${mins} min` : 'soon'}`; body = `${fb ? 'Kickoff' : 'Tip-off'} ${t}`; break
    }
    case 'final': { const w = s.home.score === s.away.score ? undefined : s.home.score > s.away.score ? 'home' : 'away'
      title = `FINAL ${e} ${w ? `${s[w].abbr} ${s[w].score}, ${s[w === 'home' ? 'away' : 'home'].abbr} ${s[w === 'home' ? 'away' : 'home'].score}` : scoreLine(s)}`
      body = w ? `${s[w].abbr} beat ${s[w === 'home' ? 'away' : 'home'].abbr} · ${situation(s)}` : situation(s); break }
    case 'td': title = `TD ${ab(top.side)} ${e}`; if (top.detail) body = `${top.detail} · ${line}`; break
    case 'turnover': title = `${top.label} ${ab(top.side)} ${e}`.trim(); if (top.detail) body = `${top.detail} · ${line}`; break
    case 'long': title = `${top.detail ?? 'BIG PLAY'} ${ab(top.side)} ${e}`; break
    case 'clutch': title = `🔥 ${ab(top.side)} goes ahead late`; break
    case 'lead': title = `🔁 ${ab(top.side)} takes the lead`; break
    case 'score': title = `${top.label || 'Score'} ${ab(top.side)} ${e}`; break
    case 'update': title = `${e} ${scoreLine(s)}`; body = situation(s); break
    case 'close': title = `🔥 Close one late ${e}`; break
    case 'break': {
      const w = leaderOf(s), o = w === 'home' ? 'away' : 'home'
      title = `${top.label} · ${w ? `${s[w].abbr} ${s[w].score}, ${s[o].abbr} ${s[o].score}` : scoreLine(s)}`
      const lead = w ? `${s[w].abbr} leads by ${s[w].score - s[o].score}` : `Tied ${s.away.score}-${s.home.score}`
      // a score in the same poll, or one sent moments before the break (opts.recent), goes in the body instead of a second ping
      const sc = evs.find(x => x.kind === 'td') ?? evs.find(x => x.kind === 'score' && x.label && x.label !== 'XP') ?? evs.find(x => x.kind === 'turnover')
      const before = top.label === 'Halftime' ? 'before the half' : 'before the break'
      const scored = sc ? `${sc.kind === 'turnover' ? sc.label : sc.label || 'Score'} ${ab(sc.side)}${sc.detail ? ` (${sc.detail})` : ''} ${before}` : opts.recent ? `${opts.recent} ${before}` : ''
      body = scored ? `${scored} · ${lead}` : lead
      break
    }
    default: title = scoreLine(s)
  }
  const more = new Set(evs.filter(x => x !== top && (x.kind === 'td' || x.kind === 'turnover' || x.kind === 'lead')).map(x => x.kind === 'turnover' ? x.label : x.kind === 'td' ? `TD ${ab(x.side)}` : `${ab(x.side)} leads`))
  if (more.size && top.kind !== 'final' && top.kind !== 'soon' && top.kind !== 'break') body = `${[...more].join(', ')} · ${body}`
  return { title, body, tag: `otb-${s.key}`, url: `./#/scores/${s.sport}/${s.id}`, kinds: evs.map(x => x.kind), rank: PRIORITY[top.kind] }
}
