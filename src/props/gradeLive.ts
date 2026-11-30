/**
 * Grade pending track picks from a final ESPN box score. Used by the client (so the record
 * sheet updates after games finish, even if the baked file is stale) and by the daily bake
 * when the research logs do not yet have that game.
 */
import { parseSummary, summaryUrl, type Sport } from '../hub/espn'
import { gradeOf, type TrackFile, type TrackGame } from './track'
import { liveGameOf, liveValue, type LiveGame } from './live'

export const GRADE_AFTER_H: Record<string, number> = { nba: 4, cbb: 4, nfl: 5, cfb: 5 }
const SPORTS: Sport[] = ['nba', 'cbb', 'nfl', 'cfb']
export const sportOf = (s: string): Sport | null => { const k = s.toLowerCase() as Sport; return SPORTS.includes(k) ? k : null }
export const isHoops = (s: Sport) => s === 'nba' || s === 'cbb'

/** Finished games (past the usual final window) that still have ungraded picks */
export function pendingGradeGames(f: TrackFile, now = Date.now()): TrackGame[] {
  const h = GRADE_AFTER_H[f.sport] ?? 4
  return Object.values(f.games).filter(g => Date.parse(g.tip) <= now - h * 3600e3 && g.picks.some(p => p.r === undefined))
}

export function cloneTrack(f: TrackFile): TrackFile {
  return JSON.parse(JSON.stringify(f)) as TrackFile
}

/**
 * Apply one final box to the file. In-progress games are left pending. A player missing
 * from a final hoops box (or flagged DNP) is graded as did not play. Football markets the
 * box does not carry (college targets, tackles for loss) stay pending rather than guessed.
 */
export function applyLiveGrade(f: TrackFile, live: LiveGame, hoops: boolean, now = Date.now()): number {
  const g = f.games[live.id]
  if (!g || live.state !== 'post') return 0
  let n = 0
  for (const p of g.picks) {
    if (p.r !== undefined) continue
    const lv = liveValue(live, p.pid, p.m, hoops)
    if (lv === undefined) continue
    p.r = gradeOf(p, lv.dnp ? undefined : lv.v)
    if (!lv.dnp) p.v = lv.v
    n++
  }
  if (n) g.gradedAt = now
  return n
}

const pool = async <T,>(items: T[], n: number, fn: (x: T) => Promise<void>) => {
  let i = 0
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const x = items[i++]; await fn(x) }
  })
  await Promise.all(workers)
}

/** Fetch final boxes for pending games and grade them. getJson should already use a browser UA on the ESPN summary URL. */
export async function gradeTrackFromSummaries(
  f: TrackFile,
  getJson: (url: string) => Promise<unknown>,
  now = Date.now(),
): Promise<number> {
  const sport = sportOf(f.sport)
  if (!sport) return 0
  const hoops = isHoops(sport)
  let n = 0
  await pool(pendingGradeGames(f, now), 4, async g => {
    try {
      const j = await getJson(summaryUrl(sport, g.id))
      const live = liveGameOf(parseSummary(j, sport), hoops)
      if (live) n += applyLiveGrade(f, live, hoops, now)
    } catch { /* leave pending; a later pass can retry */ }
  })
  if (n) f.updatedAt = now
  return n
}
