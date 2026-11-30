import { sportOf, teamByAbbrSport, teamByIdSport, type TeamSport } from './hub/teamSearch'
import { cbbTeamByAbbr, cbbTeamById } from './data/nbaTeams'
import { isCbb } from './league'

/** ESPN logo, resized by ESPN's image combiner so a 40px badge does not pull a 500px file */
const cdn = (path: string, px = 96) => `https://a.espncdn.com/combiner/i?img=/i/teamlogos/${path}.png&w=${px}&h=${px}`

export type LogoSportId = TeamSport

export interface LogoOpts {
  /** ESPN team id from the game or event (Scores already carries these). */
  id?: string | number | null
  /** Explicit logo URL already on the game/team (preferred). */
  logo?: string | null
  /** Badge pixel size for the combiner. */
  px?: number
}

/** Sport of the page: prefer the caller's sport, then the hash route, then the hoops league flag. Never guess college as a pro league. */
export function inferLogoSport(): TeamSport {
  if (typeof location !== 'undefined') {
    const h = location.hash || ''
    if (h.startsWith('#/nfl')) return 'nfl'
    if (h.startsWith('#/cfb')) return 'cfb'
    if (h.startsWith('#/cbb')) return 'cbb'
    if (h.startsWith('#/nba')) return 'nba'
  }
  return isCbb() ? 'cbb' : 'nba'
}

export function asLogoSport(label?: string | null): TeamSport | undefined {
  if (!label) return undefined
  const s = sportOf(label)
  const raw = label.trim().toLowerCase()
  if (raw === 'nba' || raw === 'nfl' || raw === 'cbb' || raw === 'cfb') return raw
  if (s === 'nba' && raw && raw !== 'nba' && !raw.includes('basketball') && !raw.includes('hoop')) {
    // sportOf defaults unknown labels to nba; only accept that when the label is clearly basketball or already nba
    if (raw !== 'nba') return undefined
  }
  return s
}

/** Put an ESPN team-logo URL through the combiner at a badge size. Other hosts are left alone. */
export function sizedLogo(url: string, px = 96): string {
  try {
    const u = new URL(url)
    if (!/(^|\.)espncdn\.com$/.test(u.hostname)) return url
    const img = u.searchParams.get('img')
    const path = img || u.pathname
    const m = path.match(/\/i\/teamlogos\/.+$/)
    if (!m) return url
    const rel = m[0].replace(/^\//, '')
    return `https://a.espncdn.com/combiner/i?img=/${rel}&w=${px}&h=${px}`
  } catch {
    return url
  }
}

function ncaaUrl(id: string, px: number): string {
  return cdn(`ncaa/500/${id}`, px)
}

/**
 * Team logo URL for a sport. Prefers an explicit logo URL or ESPN team id from the
 * game/event (the same sources Scores uses). Otherwise a sport-scoped catalog lookup
 * in teams.json. College abbreviations never resolve to NBA or NFL logos.
 * Undefined only when there is truly no logo for that team.
 */
export function teamLogo(abbr: string, sport?: TeamSport | string, opts?: LogoOpts): string | undefined {
  const px = opts?.px ?? 96
  if (opts?.logo) return sizedLogo(opts.logo, px)
  const s: TeamSport = (sport === 'nba' || sport === 'nfl' || sport === 'cbb' || sport === 'cfb')
    ? sport
    : (asLogoSport(sport) ?? inferLogoSport())
  const id = opts?.id != null && String(opts.id).trim() !== '' ? String(opts.id).trim() : undefined
  if (id) {
    const byId = teamByIdSport(id, s)
    if (byId?.logo) return sizedLogo(byId.logo, px)
    if (s === 'cbb' || s === 'cfb') return ncaaUrl(id, px)
  }
  const meta = teamByAbbrSport(abbr, s)
  if (meta?.logo) return sizedLogo(meta.logo, px)
  if (s === 'cbb' || s === 'cfb') {
    if (meta?.id) return ncaaUrl(meta.id, px)
    // CBB slate registers teams ESPN knows that are not yet in the baked catalog (USI, QUC, LIN, …)
    if (s === 'cbb') {
      const reg = (id ? cbbTeamById(id) : undefined) ?? cbbTeamByAbbr(abbr)
      if (reg?.espnId) return ncaaUrl(reg.espnId, px)
    }
    return undefined
  }
  if (!abbr) return undefined
  return cdn(`${s}/500/${abbr.toLowerCase()}`, px)
}
