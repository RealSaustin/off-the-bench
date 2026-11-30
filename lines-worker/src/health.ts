import { LEAGUES, type League } from './slim'

/** A sport feed older than this is stale. Poll intervals are 4 minutes; 5 minutes means a missed cycle or a hang. */
export const STALE_AFTER_MS = 5 * 60_000

export interface SportHealth {
  fetchedAt: number | null
  ageMin: number | null
  stale: boolean
  rows: number
}
export interface LinesHealth {
  ok: boolean
  sports: Record<League, SportHealth>
  checkedAt: number
}

export interface FeedRow { league: string; fetched_at: number; rows: number }

export function feedHealth(rows: FeedRow[], now = Date.now()): LinesHealth {
  const by = new Map(rows.map(r => [r.league, r]))
  const sports = {} as Record<League, SportHealth>
  let ok = true
  for (const lg of LEAGUES) {
    const r = by.get(lg)
    const fetchedAt = r && Number.isFinite(r.fetched_at) ? r.fetched_at : null
    const ageMin = fetchedAt != null ? Math.round(((now - fetchedAt) / 60_000) * 10) / 10 : null
    const stale = fetchedAt == null || now - fetchedAt > STALE_AFTER_MS
    if (stale) ok = false
    sports[lg] = { fetchedAt, ageMin, stale, rows: r?.rows ?? 0 }
  }
  return { ok, sports, checkedAt: now }
}
