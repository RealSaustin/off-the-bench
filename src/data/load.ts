import { isCbb, rules } from '../league'
import { registerCbbTeams } from './nbaTeams'
import type { Game } from '../types'
import type { BuildMeta, LinesBundle, SlateBundle } from './bundle'

/**
 * Browser side loader. The built site reads only these files from its own origin, written by the daily data build (npm run data).
 * Nothing here calls an outside host. The only outside calls are the optional live ESPN refresh in src/live/, and there is no key anywhere in the page.
 */
async function getJson<T>(name: string, optional: boolean): Promise<T | null> {
  try {
    const r = await fetch(`./data/${rules().dataDir}${name}`, { cache: 'no-cache' })
    const ct = r.headers.get('content-type') || ''
    if (!r.ok || !ct.includes('json')) { if (optional) return null; throw new Error(`${name} is missing. Run npm run data to build it.`) }
    return (await r.json()) as T
  } catch (e) {
    if (optional) return null
    throw e instanceof Error ? e : new Error(String(e))
  }
}

export async function loadSlate(): Promise<SlateBundle> {
  const b = (await getJson<SlateBundle>('slate.json', false)) as SlateBundle
  // College teams come with the slate (there are about 360 of them, so the app has no fixed list)
  if (isCbb() && b.teamInfo) registerCbbTeams(b.teamInfo)
  return b
}
export const loadLines = () => getJson<LinesBundle>('lines.json', true)
export const loadMeta = () => getJson<BuildMeta>('meta.json', true)
export const loadReport = <T,>() => getJson<T>('model-report.json', true)

function mlFromSpread(spreadHome: number): number {
  const p = Math.min(0.92, Math.max(0.08, 0.5 - spreadHome * 0.03))
  return Math.round(p >= 0.5 ? -(p / (1 - p)) * 100 : ((1 - p) / p) * 100)
}

/** Games with no ESPN line get one from the simulation itself, rounded to half points, and are marked so the UI says so. */
export function fillLines(games: Game[], sims: Record<string, { home: Int16Array; away: Int16Array; n: number }>): Game[] {
  return games.map(g => {
    const out = { ...g }
    if (g.lineSource === 'sim') {
      const r = sims[g.id]
      if (r) {
        let m = 0, t = 0
        for (let i = 0; i < r.n; i++) { m += r.home[i] - r.away[i]; t += r.home[i] + r.away[i] }
        out.spreadHome = Math.round((-m / r.n) * 2) / 2; out.total = Math.round((t / r.n) * 2) / 2
      }
    }
    if (!out.mlHome || !out.mlAway) { out.mlHome = mlFromSpread(out.spreadHome); out.mlAway = mlFromSpread(-out.spreadHome) }
    return out
  })
}
