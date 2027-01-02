import { DEFAULT_PREFS, type Prefs, type ScoreMode } from './alerts'
import { SPORTS, type Sport } from './espn'

const isSport = (x: unknown): x is Sport => SPORTS.includes(x as Sport)
const str = (x: unknown, max = 40) => typeof x === 'string' ? x.slice(0, max) : ''
const hhmm = (x: unknown, d: string) => typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x) ? x : d
const id = (x: unknown) => typeof x === 'string' && /^\d{1,12}$/.test(x) ? x : ''

const STATS = new Set(['pts', 'reb', 'ast', 'tpm', 'pra', 'pr', 'pa', 'ra', 'stl', 'blk', 'tov', 'py', 'ptd', 'ry', 'cy', 'rec', 'scrim'])
function perksPrefs(r: any, a: any, now: number) {
  const picks = (Array.isArray(r.picks) ? r.picks : []).filter((p: any) => isSport(p?.sport) && id(p?.gid) && id(p?.pid) && STATS.has(p?.st) && Number.isFinite(p?.line) && /^\w{1,40}$/.test(p?.k ?? '') && Number.isFinite(p?.start) && p.start > now - 12 * 3600e3 && p.start < now + 14 * 86400e3).slice(0, 60)
    .map((p: any) => ({ k: p.k as string, pid: id(p.pid), n: str(p.n).replace(/[<>\u0000-\u001f]/g, ''), sport: p.sport as Sport, st: p.st as string, line: p.line as number, over: !!p.over, gid: id(p.gid), start: Math.round(p.start) }))
  const t = { start: a.start !== false, score: a.score === 'off' || a.score === 'all' ? a.score : 'close', big: a.big !== false, final: a.final !== false, breaks: a.breaks === true, news: a.news !== false, picks: a.picks !== false, trivia: a.trivia !== false }
  return { app: 'perks' as const, alerts: t as Prefs['alerts'], picks, ...(/^20\d{6}$/.test(r.tq ?? '') ? { tq: r.tq as string, run: Math.max(0, Math.min(9999, Math.round(Number(r.run) || 0))) } : {}) }
}
/** Never trust the client: keep only known fields, bounded sizes. */
export function cleanPrefs(raw: any, trusted = false): Prefs {
  const r = raw && typeof raw === 'object' ? raw : {}
  const a = r.alerts ?? {}
  const score: ScoreMode = a.score === 'all' || a.score === 'off' ? a.score : 'close'
  let tz = str(r.tz, 64) || DEFAULT_PREFS.tz
  // Intl is costly on a cold Worker; stored prefs were already checked when they were saved
  if (!trusted) try { new Intl.DateTimeFormat('en-US', { timeZone: tz }) } catch { tz = DEFAULT_PREFS.tz }
  const teams = (Array.isArray(r.teams) ? r.teams : []).filter((t: any) => isSport(t?.sport) && id(t?.id)).slice(0, 40)
    .map((t: any) => ({ sport: t.sport as Sport, id: id(t.id), abbr: str(t.abbr, 8) }))
  const now = Date.now()
  const games = (Array.isArray(r.games) ? r.games : []).filter((g: any) => isSport(g?.sport) && id(g?.id) && Number.isFinite(g?.start) && g.start > now - 12 * 3600e3 && g.start < now + 60 * 86400e3).slice(0, 60)
    .map((g: any) => ({ sport: g.sport as Sport, id: id(g.id), start: Math.round(g.start), away: str(g.away, 8), home: str(g.home, 8) }))
  return {
    v: 1,
    // breaks and news: added Nov 22; clients that never sent them get them on (the published default)
    alerts: { start: a.start !== false, score, big: a.big !== false, final: a.final !== false, breaks: a.breaks !== false, news: a.news !== false },
    quiet: { on: r.quiet?.on === true, from: hhmm(r.quiet?.from, DEFAULT_PREFS.quiet.from), to: hhmm(r.quiet?.to, DEFAULT_PREFS.quiet.to) },
    tz, teams, games,
    sports: [...new Set((Array.isArray(r.sports) ? r.sports : []).filter(isSport))] as Sport[],
    ...(r.app === 'perks' ? perksPrefs(r, a, now) : {}),
  }
}
