import type { EspnGame, League } from './slim'

const PATH: Record<League, string> = {
  nba: 'basketball/nba/scoreboard?',
  cbb: 'basketball/mens-college-basketball/scoreboard?groups=50&limit=400&',
  nfl: 'football/nfl/scoreboard?',
  cfb: 'football/college-football/scoreboard?groups=80&limit=400&',
}
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'

/** YYYYMMDD in US Eastern for now + d days */
export function etDate(now: number, d: number): string {
  const s = new Date(now + d * 86400_000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
  return s.replace(/-/g, '')
}

interface EspnComp { homeAway: string; team: { abbreviation: string; displayName?: string; shortDisplayName?: string; location?: string; name?: string } }
interface EspnEvent { id: string; date: string; competitions?: { competitors?: EspnComp[] }[] }

export function parseScoreboard(j: { events?: EspnEvent[] }): EspnGame[] {
  const out: EspnGame[] = []
  for (const e of j.events ?? []) {
    const cs = e.competitions?.[0]?.competitors ?? []
    const side = (ha: string) => {
      const c = cs.find(x => x.homeAway === ha)
      if (!c) return null
      const t = c.team
      const names = [t.displayName ?? '', t.location ?? '', t.shortDisplayName ?? '', `${t.location ?? ''} ${t.name ?? ''}`].filter(x => x.trim())
      return { abbr: t.abbreviation, names }
    }
    const home = side('home'), away = side('away')
    if (home && away) out.push({ id: e.id, start: e.date, home, away })
  }
  return out
}

export const ESPN_TIMEOUT_MS = 15_000

/** ESPN games from yesterday to five days out (football weeks span several days). Each date fetch has a timeout so a hung ESPN call cannot freeze the poller. */
export async function espnGames(league: League, now: number, fetcher: typeof fetch = fetch, timeoutMs = ESPN_TIMEOUT_MS): Promise<EspnGame[]> {
  const days = league === 'nfl' || league === 'cfb' ? [-1, 0, 1, 2, 3, 4, 5] : [-1, 0, 1, 2]
  const seen = new Map<string, EspnGame>()
  for (const d of days) {
    try {
      const ac = new AbortController()
      const t = setTimeout(() => ac.abort(), timeoutMs)
      try {
        const r = await Promise.race([
          fetcher(`https://site.api.espn.com/apis/site/v2/sports/${PATH[league]}dates=${etDate(now, d)}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ac.signal }),
          new Promise<never>((_, rej) => setTimeout(() => rej(Object.assign(new Error('espn timeout'), { name: 'TimeoutError' })), timeoutMs)),
        ])
        if (!r.ok) continue
        for (const g of parseScoreboard(await r.json() as { events?: EspnEvent[] })) seen.set(g.id, g)
      } finally { clearTimeout(t) }
    } catch {
      continue
    }
  }
  return [...seen.values()]
}
