/**
 * Building and reading the Scores page's URL params and ESPN scoreboard queries.
 * Basketball days are local dates: ?date=2026-11-03 in the URL, ?dates=20261103 at ESPN.
 * NFL weeks: ?week=9 (this season's regular season), ?week=post1 (playoffs), ?week=2025-9 / 2025-post2 (another season).
 */

/** ESPN season types: 1 preseason, 2 regular season, 3 postseason */
export interface NflWeek { year: number; type: 1 | 2 | 3; week: number }

const pad = (n: number) => String(n).padStart(2, '0')
export const ymdOfDate = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`
/** 20261103 to a local Date at noon (noon keeps day math clear of DST edges) */
export const dateOfYmd = (ymd: string) => new Date(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8), 12)
export const shiftYmd = (ymd: string, days: number) => { const d = dateOfYmd(ymd); d.setDate(d.getDate() + days); return ymdOfDate(d) }
/** Whole days from a to b */
export const daysBetween = (a: string, b: string) => Math.round((dateOfYmd(b).getTime() - dateOfYmd(a).getTime()) / 864e5)

/** ?date= value for a day, or null for today (today keeps a clean URL) */
export function dateParam(ymd: string, today: string): string | null {
  return ymd === today ? null : `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`
}
/** Reads ?date= (2026-11-03 or 20261103). Anything that is not a real calendar date gives today. */
export function parseDateParam(v: string | null | undefined, today: string): string {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec((v ?? '').trim())
  if (!m) return today
  const ymd = `${m[1]}${m[2]}${m[3]}`
  return ymdOfDate(dateOfYmd(ymd)) === ymd && +m[1] >= 1990 && +m[1] <= 2100 ? ymd : today
}

/** Basketball season a day belongs to, by its starting year: July on starts the next season */
export const hoopsSeasonYear = (ymd: string) => (+ymd.slice(4, 6) >= 7 ? +ymd.slice(0, 4) : +ymd.slice(0, 4) - 1)
/** First day the date picker offers: October 1 of the season's first year */
export const hoopsSeasonStart = (ymd: string) => `${hoopsSeasonYear(ymd)}1001`
/** NFL season a day belongs to: March to December is that year's season, January and February the season before */
export const nflSeasonYear = (ymd: string) => (+ymd.slice(4, 6) >= 3 ? +ymd.slice(0, 4) : +ymd.slice(0, 4) - 1)

export const NFL_REG_WEEKS = 18
/** Earliest data ESPN's scoreboard returns, probed Nov 2026: NBA from the 1993-94 season, men's college basketball from 2001-02, NFL from 1999, FBS from 2001 */
export const HISTORY = { nba: '19931105', cbb: '20011101', nflYear: 1999, cfbYear: 2001 } as const
/** One week from ESPN's scoreboard calendar, with ESPN's own label and dates */
export interface CalWeek { w: NflWeek; label: string; start: string; end: string }
/** Regular season and postseason weeks from a scoreboard response's league calendar (preseason, off season, spring and the Pro Bowl skipped) */
export function weeksFromCalendar(cal: any, year: number): CalWeek[] {
  const out: CalWeek[] = []
  for (const sec of Array.isArray(cal) ? cal : []) {
    const type = Number(sec?.value)
    if ((type !== 2 && type !== 3) || /spring/i.test(sec?.label ?? '')) continue
    for (const e of sec?.entries ?? []) {
      const week = Number(e?.value)
      if (!week || /pro bowl/i.test(e?.label ?? '')) continue
      out.push({ w: { year, type: type as 2 | 3, week }, label: String(e?.label ?? `Week ${week}`), start: String(e?.startDate ?? ''), end: String(e?.endDate ?? '') })
    }
  }
  return out
}
const POST_LABEL: Record<number, string> = { 1: 'Wild Card', 2: 'Divisional', 3: 'Conf. Champ', 5: 'Super Bowl' }
/** Every week of a season worth showing: the regular season, then the playoff rounds (ESPN's week 4 is the Pro Bowl, skipped) */
export function nflWeeks(year: number): NflWeek[] {
  return [...Array.from({ length: year >= 2021 ? NFL_REG_WEEKS : 17 }, (_, i) => ({ year, type: 2 as const, week: i + 1 })), ...[1, 2, 3, 5].map(week => ({ year, type: 3 as const, week }))]
}
export const nflWeekLabel = (w: NflWeek) => (w.type === 3 ? POST_LABEL[w.week] ?? `Playoffs ${w.week}` : w.type === 1 ? `Pre ${w.week}` : `Week ${w.week}`)
export const sameWeek = (a?: NflWeek | null, b?: NflWeek | null) => !!a && !!b && a.year === b.year && a.type === b.type && a.week === b.week
/** Order key: later weeks sort higher */
export const weekOrder = (w: NflWeek) => w.year * 1000 + w.type * 100 + w.week

/** College football: weeks 1 to 15, then the bowls and playoff (ESPN postseason week 1) */
export const cfbWeeks = (year: number): NflWeek[] => [...Array.from({ length: 15 }, (_, i) => ({ year, type: 2 as const, week: i + 1 })), { year, type: 3 as const, week: 1 }]
export const cfbWeekLabel = (w: NflWeek) => (w.type === 3 ? 'Bowls & CFP' : `Week ${w.week}`)

/** ?week= value. The current season's regular season is just the number. */
export function weekParam(w: NflWeek, season: number): string {
  const body = w.type === 3 ? `post${w.week}` : w.type === 1 ? `pre${w.week}` : String(w.week)
  return w.year === season ? body : `${w.year}-${body}`
}
/** Reads ?week=. Null when missing or not a week we would show. */
export function parseWeekParam(v: string | null | undefined, season: number): NflWeek | null {
  const m = /^(?:(\d{4})-)?(pre|post)?(\d{1,2})$/.exec((v ?? '').trim().toLowerCase())
  if (!m) return null
  const year = m[1] ? +m[1] : season
  const type = m[2] === 'post' ? 3 : m[2] === 'pre' ? 1 : 2
  const week = +m[3]
  if (year < 1990 || year > season + 1 || week < 1) return null
  if (type === 2 && week > 18) return null
  if (type === 3 && week > 5) return null
  if (type === 1 && week > 4) return null
  return { year, type, week }
}

/** The ESPN scoreboard query for one NFL week */
export const nflWeekQuery = (w: NflWeek) => `dates=${w.year}&seasontype=${w.type}&week=${w.week}`
