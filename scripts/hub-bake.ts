/**
 * Bakes public/data/hub.json, the small file the Home hub reads: per sport the slate size, the next games, the game ids we simulate
 * (so a live score can link to its sim), and a few of the strongest research trends (history at the suggested line, plus recent/season/h2h values so Home can re-grade at a live market line). It reads only the files the daily data build already wrote, so it makes no network request. Runs before vite build.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { setHoops } from '../src/league'
import { buildTrends, filterTrends, headline, type TrendTarget } from '../src/research/trends'
import { unpackRow, type ResearchFile } from '../src/research/types'
import { R_STATS, primaryStat, type ResFile } from '../src/nfl/research'
import { playedRow } from '../src/nfl/played'
import { suggestLine } from '../src/research/stats'
import { flagOf, playerAvail } from '../src/lib/avail'
import { isOutStatus } from '../src/lib/status'

const read = <T,>(p: string): T | null => (existsSync(`public/data/${p}`) ? (JSON.parse(readFileSync(`public/data/${p}`, 'utf8')) as T) : null)
interface HubTrend { headline: string; name: string; team: string; opp: string; playerId: string; stat: string; line: number; side: 'over' | 'under'; hits: number; n: number; gameId: string; tip: string; /** Questionable or Doubtful at bake time; the home page re-checks the live report */ injury?: string; recent?: number[]; season?: number[]; h2h?: number[]; statLabel?: string }
interface HubNext { id: string; home: string; away: string; homeName: string; awayName: string; tip: string; spreadHome?: number; total?: number; espnHome?: string; espnAway?: string }
interface HubSport { games: number; builtAt: number; label: string; next: HubNext[]; ids: string[]; trends: HubTrend[]; players?: string[] }

function hoops(lg: 'NBA' | 'CBB'): HubSport | null {
  setHoops(lg)
  const dir = lg === 'CBB' ? 'cbb/' : ''
  const slate = read<any>(`${dir}slate.json`)
  if (!slate) return null
  const teams = new Map<string, any>((slate.teams ?? []).map((t: any) => [t.id ?? t.abbr, t]))
  const info = new Map<string, any>((slate.teamInfo ?? []).map((t: any) => [t.abbr, t]))
  const games = [...slate.games].sort((a: any, b: any) => a.tipoff.localeCompare(b.tipoff))
  const nameOf = (id: string) => { const t = teams.get(id) ?? info.get(id); return t ? `${t.city ?? ''} ${t.name ?? t.nick ?? ''}`.trim() || id : id }
  const next: HubNext[] = games.slice(0, lg === 'CBB' ? 60 : 30).map((g: any) => ({
    id: g.id, home: g.homeId, away: g.awayId, homeName: info.get(g.homeId)?.name ?? nameOf(g.homeId), awayName: info.get(g.awayId)?.name ?? nameOf(g.awayId), tip: g.tipoff,
    spreadHome: g.lineSource === 'espn' ? g.spreadHome : undefined, total: g.lineSource === 'espn' && g.total ? g.total : undefined,
    espnHome: info.get(g.homeId)?.espnId, espnAway: info.get(g.awayId)?.espnId,
  }))
  const trends: HubTrend[] = []
  const res = read<ResearchFile>(`${dir}research.json`)
  if (res) {
    const players = res.players.map(p => ({ id: p.id, name: p.name, team: p.team, pos: p.pos, number: p.number, rows: p.rows.map(unpackRow) }))
    const targets: TrendTarget[] = []
    const played = new Set<string>()
    for (const g of games) for (const [abbr, opp, home] of [[g.awayId, g.homeId, false], [g.homeId, g.awayId, true]] as const) {
      // The sim's lineup rule (src/lib/avail.ts): Out, Doubtful and the unavailable list sit and get no trend; Questionable keeps its flag
      const team = teams.get(abbr)
      for (const p of players) {
        if (p.team !== abbr || played.has(p.id)) continue
        played.add(p.id)
        const av = playerAvail(team, p.id)
        if (!av.sits) targets.push({ player: p, opp, home, gameId: g.id, tipoff: g.tipoff, injury: flagOf(av) })
      }
    }
    const cards = filterTrends(buildTrends(targets, { curSeason: res.curSeason, minRate: 0.8 }), { stat: 'all', team: 'all', game: 'all', window: 'any', minRate: 0.8, sort: 'rate' })
    for (const c of cards.filter(c => c.type === 'hit').slice(0, 40)) {
      const rows = c.recent // already last 10 values with opp; also pull more from the player
      const pl = players.find(x => x.id === c.playerId)
      const st = c.stat!
      const all = pl ? pl.rows.map(r => ({ v: st.value(r), opp: r.opp, season: r.season })) : c.recent.map(r => ({ v: r.v, opp: r.opp, season: undefined as number | undefined }))
      trends.push({
        headline: headline(c), name: c.name, team: c.team, opp: c.opp, playerId: c.playerId, stat: st.id, line: c.line, side: c.side, hits: c.top.hits, n: c.top.n, gameId: c.gameId, tip: c.tipoff,
        recent: all.slice(-20).map(r => r.v), season: all.filter(r => r.season === res.curSeason).map(r => r.v), h2h: all.filter(r => r.opp === c.opp).map(r => r.v), statLabel: st.label,
        ...(c.injury ? { injury: c.injury } : {}),
      })
    }
  }
  return { games: games.length, builtAt: slate.builtAt, label: lg, next, ids: games.map((g: any) => g.id), trends, players: res ? res.players.map(p => String(p.id)) : [] }
}

function football(dir: 'nfl' | 'cfb', label: string): HubSport | null {
  const slate = read<any>(`${dir}/slate.json`)
  if (!slate) return null
  const games = [...slate.games].sort((a: any, b: any) => a.kickoff.localeCompare(b.kickoff))
  const next: HubNext[] = games.map((g: any) => ({ id: g.id, home: g.home.abbr, away: g.away.abbr, homeName: g.home.name, awayName: g.away.name, tip: g.kickoff, spreadHome: g.odds?.spreadHome, total: g.odds?.total }))
  const trends: HubTrend[] = []
  const res = read<ResFile>(`${dir}/research.json`)
  if (res) {
    const tip = new Map(games.map((g: any) => [g.id, g.kickoff]))
    // ESPN's report as the build saw it: anyone who sits (Out, Doubtful, IR, suspended) gets no trend, Questionable keeps the flag
    const status = new Map<string, string>()
    for (const g of games) for (const i of (g.injuries ?? []) as any[]) status.set(String(i.id), String(i.status ?? ''))
    const cand: (HubTrend & { score: number })[] = []
    for (const p of res.players) {
      const st = R_STATS.find(s => s.id === primaryStat(p.pos))
      if (!st || !tip.has(p.gameId)) continue
      const stw = status.get(String(p.id))
      if (stw && isOutStatus(stw)) continue
      const rows = p.rows.filter(r => r.season === res.season && playedRow(r)).slice(-10)
      if (rows.length < 6) continue
      const vals = rows.map(r => st.value(r))
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length
      if (avg < (st.step >= 5 ? 25 : 2)) continue
      const line = suggestLine(vals)
      const over = vals.filter(v => v > line).length
      const side = over >= vals.length - over ? 'over' : 'under'
      const hits = side === 'over' ? over : vals.length - over
      if (hits / vals.length < 0.8) continue
      const played = p.rows.filter(r => r.season === res.season && playedRow(r))
      const allVals = played.map(r => st.value(r))
      const h2h = p.rows.filter(r => r.opp === p.opp).map(r => st.value(r))
      cand.push({ headline: `${side === 'over' ? 'Over' : 'Under'} ${line} ${st.label.toLowerCase()} in ${hits} of last ${vals.length}`, name: p.name, team: p.team, opp: p.opp, playerId: p.id, stat: st.id, line, side, hits, n: vals.length, gameId: p.gameId, tip: tip.get(p.gameId)!, recent: allVals.slice(-20), season: allVals, h2h, statLabel: st.label.toLowerCase(), ...(stw && /^questionable/i.test(stw) ? { injury: 'Questionable' } : {}), score: hits / vals.length * 100 + vals.length })
    }
    cand.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    for (const { score: _s, ...t } of cand.slice(0, 40)) trends.push(t)
  }
  return { games: games.length, builtAt: slate.builtAt, label, next, ids: games.map((g: any) => g.id), trends, players: res ? res.players.map(p => String(p.id)) : [] }
}

const hub = { builtAt: Date.now(), sports: { nba: hoops('NBA'), cbb: hoops('CBB'), nfl: football('nfl', 'NFL'), cfb: football('cfb', 'CFB') } }
writeFileSync('public/data/hub.json', JSON.stringify(hub))
for (const [k, v] of Object.entries(hub.sports)) console.log(`hub ${k}: ${v?.games ?? 0} games, ${v?.trends.length ?? 0} trends${v?.trends[0] ? `, top: ${v.trends[0].name} ${v.trends[0].headline}` : ''}`)
