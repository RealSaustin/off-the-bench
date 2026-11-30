/**
 * Props audit: do the hit rates and averages the app shows match real box scores?
 * For a sample of players in each sport, take the last 10 games the app counts (the same rows the sheet uses), read each game's final
 * box score from ESPN's summary, and compare every market value, the L10 average and the L10 hit rate at the fair line.
 * Hoops also checks for games he played in the box score that are missing from the logs (from his team's recent games).
 * Reads public/data and ESPN summaries only (no odds, no keys). Writes audits/props-2026-11-25/box-audit.json.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { parseSummary, summaryUrl, type Sport } from '../../src/hub/espn'
import { unpackRow, type GameRow } from '../../src/research/types'
import { RESEARCH_STATS } from '../../src/research/stats'
import { R_STATS, primaryStat, type GlRow, type ResFile } from '../../src/nfl/research'
import { dropDnp } from '../../src/nfl/played'
import { liveGameOf, liveValue, type LiveGame } from '../../src/props/live'

const PER = Number(process.env.PER ?? 6)
const read = (p: string) => JSON.parse(readFileSync(`public/data/${p}`, 'utf8'))
const cache = new Map<string, LiveGame | null>()
async function box(sport: Sport, id: string): Promise<LiveGame | null> {
  const k = `${sport}|${id}`
  if (cache.has(k)) return cache.get(k)!
  let g: LiveGame | null = null
  for (let a = 0; a < 3 && !g; a++) {
    try { const r = await fetch(summaryUrl(sport, id)); if (r.ok) g = liveGameOf(parseSummary(await r.json(), sport), sport === 'nba' || sport === 'cbb') } catch { await new Promise(r => setTimeout(r, 800)) }
  }
  cache.set(k, g)
  return g
}
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const fairLine = (v: number[]) => { const m = Math.round(median(v) * 2) / 2; return Number.isInteger(m) ? m + 0.5 : m }
// a deterministic spread of players: sorted by id, every k-th one
const spread = <T,>(a: T[], n: number) => { const k = Math.max(1, Math.floor(a.length / n)); return a.filter((_, i) => i % k === 0).slice(0, n) }

interface Out { sport: string; player: string; team: string; market: string; games: number; mismatches: { game: string; market: string; app: number; box: number }[]; appAvg: number; boxAvg: number; line: number; appHit: string; boxHit: string; missing: string[]; boxless: number }
const results: Out[] = []
const untracked = new Set<string>()

async function hoops(sport: 'nba' | 'cbb') {
  const f = read(sport === 'cbb' ? 'cbb/research.json' : 'research.json')
  const players = f.players.map((p: any) => ({ ...p, rows: (p.rows as any[]).map(unpackRow).filter((r: GameRow) => r.min > 0) }))
  const pool = players.filter((p: any) => p.rows.filter((r: GameRow) => r.season === f.curSeason).length >= 6).sort((a: any, b: any) => a.id.localeCompare(b.id))
  const markets = ['pts', 'reb', 'ast', '3pm', 'pra', 'stl', 'blk', 'to']
  for (const [i, p] of spread(pool, PER).entries()) {
    const rows: GameRow[] = p.rows.slice(-10)
    const market = markets[i % 4]
    const st = RESEARCH_STATS.find(s => s.id === market)!
    const mm: Out['mismatches'] = []
    const appV: number[] = [], boxV: number[] = []
    let boxless = 0
    for (const r of rows) {
      const g = await box(sport, String(r.eventId))
      if (!g) { boxless++; continue }
      for (const m of markets) {
        const s = RESEARCH_STATS.find(x => x.id === m)!
        const bv = liveValue(g, p.id, m, true)
        if (!bv || bv.dnp || bv.v !== s.value(r)) mm.push({ game: String(r.eventId), market: m, app: s.value(r), box: bv?.dnp ? NaN : bv?.v ?? NaN })
      }
      appV.push(st.value(r)); const b = liveValue(g, p.id, market, true); boxV.push(b && !b.dnp ? b.v : NaN)
    }
    // completeness: his team's last 10 games (from teammates' rows) where the box has him playing but the logs do not
    const teamEvents = [...new Set(players.filter((q: any) => q.team === p.team).flatMap((q: any) => q.rows.filter((r: GameRow) => r.team === p.team).map((r: GameRow) => r.eventId)))].sort((a: any, b: any) => b - a).slice(0, 10) as number[]
    const have = new Set(p.rows.map((r: GameRow) => r.eventId))
    const missing: string[] = []
    for (const e of teamEvents) { if (have.has(e)) continue; const g = await box(sport, String(e)); const h = g?.players[p.id]?.hoops; if (h && h.min > 0) missing.push(String(e)) }
    push(sport, p, market, rows.length, mm, appV, boxV, missing, boxless)
  }
}

async function football(sport: 'nfl' | 'cfb') {
  const raw: ResFile = read(`${sport}/research.json`)
  const res = dropDnp(raw)!
  const pool = res.players.filter(p => p.rows.length >= 6 && ['QB', 'RB', 'WR', 'TE', 'LB', 'K'].includes(p.pos)).sort((a, b) => a.id.localeCompare(b.id))
  for (const p of spread(pool, PER)) {
    const rows: GlRow[] = p.rows.slice(-10)
    const market = primaryStat(p.pos)
    const markets = R_STATS.filter(s => s.pos.includes(p.pos)).map(s => s.id)
    const st = R_STATS.find(s => s.id === market)!
    const mm: Out['mismatches'] = []
    const appV: number[] = [], boxV: number[] = []
    let boxless = 0
    for (const r of rows) {
      const g = await box(sport, r.id)
      if (!g) { boxless++; continue }
      for (const m of markets) {
        const s = R_STATS.find(x => x.id === m)!
        const bv = liveValue(g, p.id, m, false)
        if (!bv) { untracked.add(`${sport} ${m}`); continue } // the box score does not carry this stat (see FB_LIVE)
        if (bv.v !== s.value(r)) mm.push({ game: r.id, market: m, app: s.value(r), box: bv?.v ?? NaN })
      }
      appV.push(st.value(r)); boxV.push(liveValue(g, p.id, market, false)?.v ?? NaN)
    }
    push(sport, p, market, rows.length, mm, appV, boxV, [], boxless)
  }
}

function push(sport: string, p: any, market: string, games: number, mm: Out['mismatches'], appV: number[], boxV: number[], missing: string[], boxless: number) {
  const line = fairLine(appV)
  const hit = (v: number[]) => `${v.filter(x => x > line).length}/${v.filter(x => Number.isFinite(x)).length}`
  const fin = (v: number[]) => v.filter(Number.isFinite)
  const avg = (v: number[]) => Math.round((fin(v).reduce((a, b) => a + b, 0) / Math.max(1, fin(v).length)) * 100) / 100
  results.push({ sport, player: p.name, team: p.team, market, games, mismatches: mm, appAvg: avg(appV), boxAvg: avg(boxV), line, appHit: hit(appV), boxHit: hit(boxV), missing, boxless })
  console.log(`${sport} ${p.name} (${p.team}) ${market}: L${games} avg app ${avg(appV)} box ${avg(boxV)} · over ${line} app ${hit(appV)} box ${hit(boxV)} · ${mm.length} cell mismatches${missing.length ? ` · ${missing.length} missing games` : ''}${boxless ? ` · ${boxless} no box` : ''}`)
}

await hoops('nba'); await hoops('cbb'); await football('nfl'); await football('cfb')
const cells = results.reduce((a, r) => a + r.mismatches.length, 0)
const summary = { players: results.length, games: results.reduce((a, r) => a + r.games, 0), cellMismatches: cells, avgMismatch: results.filter(r => r.appAvg !== r.boxAvg).length, hitMismatch: results.filter(r => r.appHit !== r.boxHit).length, missingGames: results.reduce((a, r) => a + r.missing.length, 0) }
console.log(JSON.stringify(summary)); console.log('not in the box score, not compared:', [...untracked].join(', '))
writeFileSync('audits/props-2026-11-25/box-audit.json', JSON.stringify({ summary, untracked: [...untracked], results }, null, 1))
