/* eslint-disable @typescript-eslint/no-explicit-any */
import { teamByAbbr } from '../data/nbaTeams'
import type { GameRow } from './types'

const etFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })
/** ESPN's gameDate is the tip time in UTC. Rest days and "last night" are calendar days in US Eastern. */
export function etDate(iso: string): number {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return 0
  return Number(etFmt.format(new Date(t)).replace(/-/g, ''))
}

const norm = (a: unknown): string => { const s = String(a ?? ''); return s ? (teamByAbbr(s)?.abbr ?? s.toUpperCase()) : '' }
const num = (v: unknown): number => { const n = Number.parseFloat(String(v ?? '')); return Number.isFinite(n) ? n : 0 }
const made = (v: unknown, which: 0 | 1): number => { const p = String(v ?? '').split('-'); return num(p[which]) }

/**
 * Regular season games a player played, oldest first, from ESPN's athlete gamelog JSON.
 * Games with no minutes (did not play) are dropped. Preseason and playoffs are ignored.
 */
export function parseGamelogRows(json: any, fallbackTeam = ''): GameRow[] {
  const names: string[] = json?.names ?? []
  const ix = (n: string) => names.indexOf(n)
  const iMin = ix('minutes'), iPts = ix('points'), iReb = ix('totalRebounds'), iAst = ix('assists'), iStl = ix('steals'), iBlk = ix('blocks'), iTov = ix('turnovers')
  const iFg = ix('fieldGoalsMade-fieldGoalsAttempted'), iFt = ix('freeThrowsMade-freeThrowsAttempted'), iTp = ix('threePointFieldGoalsMade-threePointFieldGoalsAttempted')
  if (iMin < 0 || iPts < 0) return []
  const events = json?.events ?? {}
  const rows: GameRow[] = []
  const seen = new Set<number>()
  for (const st of json?.seasonTypes ?? []) {
    // NBA says Regular Season, college says 2025-26 Season (and 2025-26 Postseason for the tournaments)
    if (!/regular season|^\d{4}-\d{2} season$/i.test(st.displayName ?? '')) continue
    const m = /^(\d{4})-\d{2}/.exec(st.displayName ?? '')
    const season = m ? Number(m[1]) + 1 : 0
    for (const cat of st.categories ?? []) {
      for (const e of cat.events ?? []) {
        const meta = events[e.eventId]
        const s: unknown[] = e.stats ?? []
        const min = Number.parseFloat(String(s[iMin]))
        if (!meta || !Number.isFinite(min) || min <= 0) continue
        const id = Number(e.eventId)
        if (seen.has(id)) continue
        seen.add(id)
        const date = etDate(String(meta.gameDate ?? ''))
        if (!date) continue
        rows.push({
          eventId: id, date, season, team: norm(meta.team?.abbreviation) || fallbackTeam, opp: norm(meta.opponent?.abbreviation),
          home: meta.atVs !== '@', win: meta.gameResult === 'W' ? true : meta.gameResult === 'L' ? false : null,
          min, pts: num(s[iPts]), reb: num(s[iReb]), ast: num(s[iAst]), tpm: iTp >= 0 ? made(s[iTp], 0) : 0, stl: num(s[iStl]), blk: num(s[iBlk]), tov: num(s[iTov]),
          fga: iFg >= 0 ? made(s[iFg], 1) : 0, fta: iFt >= 0 ? made(s[iFt], 1) : 0,
        })
      }
    }
  }
  rows.sort((a, b) => a.date - b.date || a.eventId - b.eventId)
  return rows
}
