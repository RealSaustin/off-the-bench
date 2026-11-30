import { isCbb } from '../league'
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { DkLines } from '../types'
import { parseInjuries, type InjuryEntry } from '../data/espnParse'
import { teamById } from '../data/nbaTeams'
import { espnSite } from './client'

// College: group 50 is Division I. Without it ESPN returns only a featured handful of games.
export const scoreboardUrl = (ymd: string) => `${espnSite()}/scoreboard?dates=${ymd}${isCbb() ? '&groups=50&limit=400' : ''}`
export const injuriesUrl = () => `${espnSite()}/injuries`
export const summaryUrl = (eventId: string) => `${espnSite()}/summary?event=${encodeURIComponent(eventId)}`

export type LiveState = 'pre' | 'in' | 'post'
export interface LiveGame {
  id: string
  state: LiveState
  /** ESPN's own status text, for example "Wed, October 28th at 7:00 PM EDT" or "Final" */
  detail: string
  shortDetail: string
  period: number
  clock: string
  homeAbbr: string
  awayAbbr: string
  homeScore: number | null
  awayScore: number | null
  start: string
  dk?: DkLines
  /** ESPN's live home win chance 0..1 (scoreboard situation); finals resolve to 1 or 0 */
  homeWinPct?: number
}

const intOf = (v: unknown): number | undefined => { const n = Number.parseInt(String(v ?? '').replace('+', ''), 10); return Number.isFinite(n) ? n : undefined }
const numOf = (v: unknown): number | undefined => { const n = Number.parseFloat(String(v ?? '').replace(/^[ou]/i, '')); return Number.isFinite(n) ? n : undefined }
/** ESPN labels the latest price "close" and the first one "open". Take the latest one that exists. */
const latest = (x: any): any => x?.close ?? x?.current ?? x?.open

export function parseDk(odds: any): DkLines | undefined {
  if (!odds) return undefined
  const spreadHome = numOf(latest(odds.pointSpread?.home)?.line) ?? (() => {
    if (typeof odds.spread !== 'number') return undefined
    const homeFav = odds.homeTeamOdds?.favorite
    return homeFav === true ? -Math.abs(odds.spread) : homeFav === false ? Math.abs(odds.spread) : odds.spread
  })()
  const total = numOf(latest(odds.total?.over)?.line) ?? (typeof odds.overUnder === 'number' ? odds.overUnder : undefined)
  if (spreadHome === undefined || total === undefined) return undefined
  return {
    spreadHome, total,
    mlHome: intOf(latest(odds.moneyline?.home)?.odds), mlAway: intOf(latest(odds.moneyline?.away)?.odds),
    spreadHomePrice: intOf(latest(odds.pointSpread?.home)?.odds), spreadAwayPrice: intOf(latest(odds.pointSpread?.away)?.odds),
    overPrice: intOf(latest(odds.total?.over)?.odds), underPrice: intOf(latest(odds.total?.under)?.odds),
  }
}

export function parseLiveScoreboard(json: any): LiveGame[] {
  const out: LiveGame[] = []
  for (const e of json?.events ?? []) {
    const comp = e.competitions?.[0]
    const home = comp?.competitors?.find((c: any) => c.homeAway === 'home')
    const away = comp?.competitors?.find((c: any) => c.homeAway === 'away')
    if (!home || !away || !e.id) continue
    const st = e.status ?? comp?.status ?? {}
    const state: LiveState = st.type?.state === 'in' ? 'in' : st.type?.state === 'post' ? 'post' : 'pre'
    const score = (c: any) => (state === 'pre' ? null : intOf(c.score) ?? null)
    out.push({
      id: String(e.id), state, detail: String(st.type?.detail ?? ''), shortDetail: String(st.type?.shortDetail ?? ''),
      period: Number(st.period ?? 0), clock: String(st.displayClock ?? ''),
      homeAbbr: home.team?.abbreviation ?? '', awayAbbr: away.team?.abbreviation ?? '',
      homeScore: score(home), awayScore: score(away), start: String(e.date ?? ''), dk: parseDk(comp?.odds?.[0]),
      homeWinPct: state === 'post' ? (home.winner ? 1 : away.winner ? 0 : undefined) : state === 'in' ? (v => (Number.isFinite(v) ? (v > 1 ? v / 100 : v) : undefined))(Number(comp?.situation?.lastPlay?.probability?.homeWinPercentage ?? NaN)) : undefined,
    })
  }
  return out
}

/** Injury entries keyed by our team id (the abbreviation). Teams ESPN does not list have no injuries. */
export function parseLiveInjuries(json: any): Record<string, InjuryEntry[]> {
  const byEspn = parseInjuries(json)
  const out: Record<string, InjuryEntry[]> = {}
  for (const [id, entries] of Object.entries(byEspn)) { const t = teamById(id); if (t) out[t.abbr] = entries }
  return out
}

/** Starters per team (our abbreviation) from a game summary. Empty until ESPN posts a lineup or the game starts. */
export function parseStarters(json: any): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const t of json?.boxscore?.players ?? []) {
    const abbr = teamById(String(t.team?.id ?? ''))?.abbr ?? t.team?.abbreviation
    if (!abbr) continue
    const ids: string[] = []
    for (const grp of t.statistics ?? []) for (const a of grp.athletes ?? []) if (a.starter && a.athlete?.id) ids.push(String(a.athlete.id))
    const uniq = [...new Set(ids)]
    if (uniq.length) out[abbr] = uniq
  }
  return out
}
