import { espnWebBase, rules } from '../league'
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react'
import { LiveClient } from '../live/client'
import { parseGamelogRows } from './parse'
import { buildSchedule, type Schedule } from './hit'
import { unpackRow, type GameRow, type ResearchFile, type ResearchPlayer } from './types'
import { getResearch, setResearch } from '../hub/lastStore'

/**
 * Where Research data comes from, in order:
 *  1. public/data/research.json, baked once a day from ESPN athlete game logs for the rotation of every team on the slate. It loads only when
 *     a Research view opens, so the slate itself never waits for it.
 *  2. One live ESPN gamelog request for the player on screen, which adds games played since the build. It is cached for 15 minutes in memory
 *     and in this browser, and shares the same polite client rules as the live refresh (3 at a time at most, 8 second timeout).
 *  3. For a player who is not in the baked file, the same live request builds the whole history (this season, plus last season when this
 *     season is short). If ESPN cannot be reached the page says so and keeps whatever it already had.
 */
export const WEB = 'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba'
export const gamelogUrl = (id: string, season?: number) => `${espnWebBase()}/athletes/${encodeURIComponent(id)}/gamelog${season ? `?season=${season}` : ''}`
export const athleteUrl = (id: string) => `${espnWebBase()}/athletes/${encodeURIComponent(id)}`
export const searchUrl = (q: string) => `https://site.web.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(q)}&limit=8&type=player&sport=basketball&league=${rules().espn}`

export const researchClient = new LiveClient({ ttlMs: 15 * 60_000, concurrency: 2, failTtlMs: 30_000 })

export interface ResearchData {
  builtAt: number
  curSeason: number
  prevSeason: number
  players: ResearchPlayer[]
  byId: Map<string, ResearchPlayer>
  schedule: Schedule
}

export function indexResearch(file: ResearchFile): ResearchData {
  const players: ResearchPlayer[] = file.players.map(p => ({ id: p.id, name: p.name, team: p.team, pos: p.pos, number: p.number, rows: p.rows.map(unpackRow) }))
  return { builtAt: file.builtAt, curSeason: file.curSeason, prevSeason: file.prevSeason, players, byId: new Map(players.map(p => [p.id, p])), schedule: buildSchedule(players) }
}

const bakedBy: Record<string, Promise<ResearchData | null>> = {}
export function peekResearch(): { data: ResearchData; at: number } | undefined {
  const env = getResearch<ResearchFile>(rules().league)
  if (!env) return
  try { return { data: indexResearch(env.data), at: env.at } } catch { return }
}

export function loadResearch(): Promise<ResearchData | null> {
  const lk = rules().league
  if (!bakedBy[lk]) {
    bakedBy[lk] = (async () => {
      try {
        const r = await fetch(`./data/${rules().dataDir}research.json`, { cache: 'no-cache' })
        if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) return null
        const file = (await r.json()) as ResearchFile
        setResearch(lk, file)
        return indexResearch(file)
      } catch { return null }
    })()
  }
  return bakedBy[lk]
}

export type Loaded<T> = { status: 'loading' } | { status: 'ready'; data: T; stale?: boolean } | { status: 'missing' }
export function useResearch(): Loaded<ResearchData> {
  const [st, setSt] = useState<Loaded<ResearchData>>(() => {
    const hit = peekResearch()
    return hit ? { status: 'ready', data: hit.data, stale: true } : { status: 'loading' }
  })
  useEffect(() => {
    let dead = false
    loadResearch().then(d => {
      if (dead) return
      if (d) setSt({ status: 'ready', data: d, stale: false })
      else setSt(prev => prev.status === 'ready' ? { ...prev, stale: true } : { status: 'missing' })
    })
    return () => { dead = true }
  }, [])
  return st
}

// ---- Live: one player's log, remembered in this browser for 30 minutes
const LS_PREFIX = 'otb.research.log.v1.'
const LS_TTL = 30 * 60_000
interface Remembered { at: number; name?: string; pos?: string; number?: number; rows: GameRow[] }
function recall(id: string): Remembered | null {
  try {
    const raw = window.localStorage.getItem(LS_PREFIX + id)
    if (!raw) return null
    const v = JSON.parse(raw) as Remembered
    return Date.now() - v.at < LS_TTL ? v : null
  } catch { return null }
}
function remember(id: string, v: Remembered) { try { window.localStorage.setItem(LS_PREFIX + id, JSON.stringify(v)) } catch { /* private mode or full: the in memory cache still works */ } }

export interface LivePlayer { name?: string; pos?: string; number?: number; rows: GameRow[]; fromCache: boolean }

export async function fetchAthleteMeta(id: string): Promise<{ name?: string; pos?: string; number?: number; team?: string }> {
  try {
    const j = await researchClient.getJson<any>(athleteUrl(id))
    const a = j?.athlete ?? j
    const jersey = Number.parseInt(String(a?.jersey ?? ''), 10)
    return { name: a?.displayName ?? a?.fullName, pos: a?.position?.abbreviation, number: Number.isFinite(jersey) ? jersey : undefined, team: a?.team?.abbreviation }
  } catch { return {} }
}

/**
 * The player's regular season games from ESPN. For a player already in the baked file only the current season is requested (one request).
 * For anyone else the current season is read, last season is added when this season has under 20 games, and the name is looked up.
 */
export async function fetchLivePlayer(id: string, curSeason: number, mode: 'current' | 'full'): Promise<LivePlayer> {
  const key = `${id}.${mode}`
  const hit = recall(key)
  if (hit) return { ...hit, fromCache: true }
  const cur = parseGamelogRows(await researchClient.getJson<any>(gamelogUrl(id, curSeason)))
  let rows = cur
  if (mode === 'full' && cur.length < 20) {
    try { rows = [...parseGamelogRows(await researchClient.getJson<any>(gamelogUrl(id, curSeason - 1))), ...cur] } catch { /* this season only */ }
  }
  const meta = mode === 'full' ? await fetchAthleteMeta(id) : {}
  const out = { at: Date.now(), name: meta.name, pos: meta.pos, number: meta.number, rows }
  remember(key, out)
  return { ...out, fromCache: false }
}

/** Merge fresh rows from ESPN into baked rows. Fresh rows win for the seasons they cover. */
export function mergeRows(baked: GameRow[], fresh: GameRow[]): GameRow[] {
  const seasons = new Set(fresh.map(r => r.season))
  const kept = baked.filter(r => !seasons.has(r.season))
  return [...kept, ...fresh].sort((a, b) => a.date - b.date || a.eventId - b.eventId)
}

export interface SearchHit { id: string; name: string; team?: string; pos?: string; number?: number }
export async function searchPlayers(q: string): Promise<SearchHit[]> {
  const j = await researchClient.getJson<any>(searchUrl(q))
  const out: SearchHit[] = []
  for (const it of j?.items ?? []) {
    if (it?.type && it.type !== 'player') continue
    const team = it.teamRelationships?.[0]?.core?.abbreviation
    const jersey = Number.parseInt(String(it.jersey ?? ''), 10)
    if (it?.id && it?.displayName) out.push({ id: String(it.id), name: it.displayName, team, pos: it.position?.abbreviation, number: Number.isFinite(jersey) ? jersey : undefined })
  }
  return out
}
