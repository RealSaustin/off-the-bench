import { espnGet } from './espnClient'
import { espnWebBase } from '../src/league'
import { parseGamelogRows } from '../src/research/parse'
import { packRow, type ResearchFile } from '../src/research/types'
import type { TeamProfile } from '../src/types'

const H = 3600_000
const D = 24 * H
/** How many players per team get a baked game log: the healthy rotation plus anyone ruled out, by minutes. */
const PER_TEAM = 12

/**
 * Bakes game logs (this season and last) for the rotation of every team on the slate into research.json.
 * Same polite ESPN client as the rest of the build: one request at a time, a gap between requests, everything cached on disk.
 * A player whose log cannot be read is skipped and noted. The Research page then fetches that player live if someone opens him.
 */
export async function buildResearch(teams: TeamProfile[], curSeason: number, perTeam = PER_TEAM): Promise<ResearchFile> {
  const WEB = espnWebBase()
  const notes: string[] = []
  const players: ResearchFile['players'] = []
  const seen = new Set<string>()
  for (const t of teams) {
    const pool: { id: string; name: string; pos: string; number?: number; minutes: number }[] = [...(t.rotation ?? t.players), ...(t.reserve ?? [])].map(p => ({ id: p.espnId ?? p.id, name: p.name, pos: p.pos, number: p.number, minutes: p.baseMinutes ?? p.minutes }))
    for (const u of t.unavailable ?? []) if (!pool.some(p => p.id === u.id)) pool.push({ id: u.id, name: u.name, pos: '', minutes: 0 })
    const top = pool.sort((a, b) => b.minutes - a.minutes).slice(0, perTeam)
    for (const p of top) {
      if (seen.has(p.id)) continue
      seen.add(p.id)
      try {
        const cur = await espnGet<unknown>(`${WEB}/athletes/${p.id}/gamelog?season=${curSeason}`, 3 * H)
        const prev = await espnGet<unknown>(`${WEB}/athletes/${p.id}/gamelog?season=${curSeason - 1}`, 30 * D)
        const rows = [...parseGamelogRows(prev.data, t.abbr), ...parseGamelogRows(cur.data, t.abbr)].sort((a, b) => a.date - b.date || a.eventId - b.eventId)
        if (!rows.length) continue
        players.push({ id: p.id, name: p.name, team: rows[rows.length - 1].team || t.abbr, pos: p.pos, number: p.number, rows: rows.map(packRow) })
      } catch (e) { notes.push(`No game log for ${p.name}: ${(e as Error).message.slice(0, 80)}`) }
    }
  }
  return { builtAt: Date.now(), curSeason, prevSeason: curSeason - 1, players, notes }
}
