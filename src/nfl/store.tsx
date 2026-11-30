import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { NflLeagueBundle, NflMeta, NflSlateBundle, NflSlateGame } from './bundle'
import { nflPool, type NflRun } from './client'
import type { NflSummary } from './summary'
import type { NflGameCtx, NflLeague, NflSimResult } from './types'
import { hashString } from '../sim/rng'
import { liveClient } from '../live/client'
import { dayKeyOf, isFinished, NFL_GAME_MS, todayKey, type GameState } from '../lib/days'
import type { SelectGroup } from '../ui'
import { applyTeamLineup, decodeLineups, encodeLineups, type GameLineup, type InOut } from './lineup'
import { applyLiveStatuses, type LiveNfl } from './liveStatus'
import { fb } from './sportCfg'
import { watchers } from '../live/watch'
import { markSims } from '../live/updates'
import type { StatusMap } from '../live/status'

const LIVE_OFF = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('live') === 'off'

export { weekSel, daySel, nflOptions, gamesOfSel } from './picker'
import { weekSel, daySel, nflOptions, gamesOfSel } from './picker'

async function getJson<T>(name: string, optional: boolean): Promise<T | null> {
  try {
    const r = await fetch(`./data/${fb().dataDir}/${name}`, { cache: 'no-cache' })
    const ct = r.headers.get('content-type') || ''
    if (!r.ok || !ct.includes('json')) { if (optional) return null; throw new Error(`${name} is missing. Run npm run data -- ${fb().sport} to build it.`) }
    return (await r.json()) as T
  } catch (e) { if (optional) return null; throw e instanceof Error ? e : new Error(String(e)) }
}
export const loadNflResearch = <T,>() => getJson<T>('research.json', true)
export const loadNflReport = <T,>() => getJson<T>('model-report.json', true)

export interface NflStoreValue {
  phase: 'init' | 'sim' | 'ready' | 'error'
  error?: string
  slate: NflSlateBundle | null
  league: NflLeague | null
  meta: NflMeta | null
  sims: Record<string, { summary: NflSummary }>
  progress: number
  /** Games still to be played (a finished game, or a past day, drops off), every week on the slate */
  open: NflSlateGame[]
  /** Week and day picker */
  options: SelectGroup[]
  sel: string | null
  setSel(id: string): void
  /** The games the picker shows */
  selGames: NflSlateGame[]
  /** A team's next game still to be played */
  nextGame(abbr: string): NflSlateGame | undefined
  /** Asks for one game's sim (a game or research page outside the picked week or day) */
  want(id: string): void
  /** ESPN's live state per game when the scoreboard answered */
  states: Record<string, GameState>
  game(id: string | undefined): NflSlateGame | undefined
  ctxOf(g: NflSlateGame): NflGameCtx
  /** Full per sim arrays for the parlay checker. Re runs the same seed, so the numbers match the summary. */
  raw(id: string): Promise<NflSimResult | null>
  reload(): void
  /** The game as built, with the ESPN report's lineup (no user switches) */
  baseGame(id: string | undefined): NflSlateGame | undefined
  /** The user's In/Out switches for one game */
  lineup(id: string): GameLineup
  /** Sets one switch: 'in', 'out', or null for the ESPN default */
  setSwitch(gameId: string, playerId: string, v: InOut | null): void
  resetLineup(gameId: string): void
  /** The default lineup's summary, kept while a custom lineup is on so props can show what moved */
  baseSims: Record<string, NflSummary>
  /** Games re running because the lineup changed */
  pending: string[]
}
const EMPTY: GameLineup = {}
/** Same game states, so an unchanged scoreboard answer keeps the old object and nothing downstream re renders */
export const sameStates = (a: Record<string, GameState>, b: Record<string, GameState>) => { const ka = Object.keys(a); return ka.length === Object.keys(b).length && ka.every(k => a[k] === b[k]) }
const Ctx = createContext<NflStoreValue | null>(null)
export const useNfl = () => { const v = useContext(Ctx); if (!v) throw new Error('NflStoreProvider missing'); return v }

export function NflStoreProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<NflStoreValue['phase']>('init')
  const [error, setError] = useState<string>()
  const [bakedSlate, setSlate] = useState<NflSlateBundle | null>(null)
  const [lineups, setLineups] = useState<Record<string, GameLineup>>(() => (typeof window === 'undefined' ? {} : decodeLineups(new URLSearchParams(window.location.search).get('nio'))))
  const [baseSims, setBaseSims] = useState<Record<string, NflSummary>>({})
  const [pending, setPending] = useState<string[]>([])
  const lineupsRef = useRef(lineups)
  lineupsRef.current = lineups
  const simKey = useRef<Record<string, string>>({})
  const [states, setStates] = useState<Record<string, GameState>>({})
  // ESPN's newest availability from the always on watcher (injury report, and team rosters near kickoff). A game keeps the statuses it
  // had at kickoff once it starts.
  const [liveMap, setLiveMap] = useState<StatusMap | null>(() => (LIVE_OFF || !fb().watchInjuries ? null : watchers.nfl.current()))
  useEffect(() => (LIVE_OFF || !fb().watchInjuries ? undefined : watchers.nfl.on(e => setLiveMap(e.map))), [])
  const frozen = useRef<Record<string, LiveNfl>>({})
  const live = useMemo<Record<string, LiveNfl>>(() => {
    const out: Record<string, LiveNfl> = {}
    for (const g of bakedSlate?.games ?? []) {
      const started = states[g.id] === 'in' || states[g.id] === 'post'
      out[g.id] = started && frozen.current[g.id] ? frozen.current[g.id] : applyLiveStatuses(g, liveMap)
      if (started) frozen.current[g.id] = out[g.id]
    }
    return out
  }, [bakedSlate, liveMap, states])
  const liveSigRef = useRef<Record<string, string>>({})
  liveSigRef.current = Object.fromEntries(Object.entries(live).map(([id, l]) => [id, l.sig]))
  const withLineup = (g: NflSlateGame, l: GameLineup) => (Object.keys(l).length ? { ...g, homeSim: applyTeamLineup(g.homeSim, g.depth.home, g.bench?.home, l), awaySim: applyTeamLineup(g.awaySim, g.depth.away, g.bench?.away, l) } : g)
  // The default lineup: the build's, moved by ESPN's newer statuses. The In/Out panel's "ESPN default" and the comparison sims use it.
  const baseSlate = useMemo<NflSlateBundle | null>(() => bakedSlate && ({ ...bakedSlate, games: bakedSlate.games.map(g => { const l = live[g.id]; return l ? withLineup(l.game, l.lineup) : g }) }), [bakedSlate, live])
  // Games with the user's switches applied on top. Everything downstream (sims, props, research, the replay roster) reads these.
  const slate = useMemo<NflSlateBundle | null>(() => {
    if (!bakedSlate || !baseSlate) return null
    if (!Object.keys(lineups).length) return baseSlate
    return { ...baseSlate, games: bakedSlate.games.map((g, i) => {
      const l = lineups[g.id]
      if (!l || !Object.keys(l).length) return baseSlate.games[i]
      const lv = live[g.id]
      return withLineup(lv?.game ?? g, { ...(lv?.lineup ?? {}), ...l })
    }) }
  }, [bakedSlate, baseSlate, lineups, live])
  useEffect(() => {
    try {
      const u = new URL(window.location.href)
      const v = encodeLineups(lineups)
      if (v) u.searchParams.set('nio', v); else u.searchParams.delete('nio')
      if (u.toString() !== window.location.href) window.history.replaceState(window.history.state, '', u.toString())
    } catch { /* no URL to update */ }
  }, [lineups])
  const setSwitch = useCallback((gameId: string, playerId: string, v: InOut | null) => setLineups(cur => {
    const l = { ...(cur[gameId] ?? {}) }
    if (v === null) delete l[playerId]; else l[playerId] = v
    const next = { ...cur }
    if (Object.keys(l).length) next[gameId] = l; else delete next[gameId]
    return next
  }), [])
  const resetLineup = useCallback((gameId: string) => setLineups(cur => { const next = { ...cur }; delete next[gameId]; return next }), [])
  const [league, setLeague] = useState<NflLeague | null>(null)
  const [meta, setMeta] = useState<NflMeta | null>(null)
  const [sims, setSims] = useState<NflStoreValue['sims']>({})
  const [progress, setProgress] = useState(0)
  const [nonce, setNonce] = useState(0)
  const rawCache = useRef(new Map<string, NflSimResult>())
  const [chosen, setChosen] = useState<string | null>(() => new URLSearchParams(window.location.search).get(fb().selKey))
  const [wanted, setWanted] = useState<string[]>([])
  const [now, setNow] = useState(() => Date.now())
  const inflight = useRef(new Set<string>())
  const baseSimsRef = useRef<Record<string, NflSummary>>({})
  const baseKeyRef = useRef<Record<string, string>>({})
  const landedLive = useRef<Record<string, string>>({})
  const doneRef = useRef<Record<string, { summary: NflSummary }>>({})
  const epoch = useRef(0)

  const ctxOf = useCallback((g: NflSlateGame): NflGameCtx => ({
    id: g.id, home: g.homeSim, away: g.awaySim, league: league!, roof: g.roof, wind: g.weather?.wind ?? 0, temp: g.weather?.temp ?? 60, neutral: g.neutral,
    spreadHome: g.odds?.spreadHome, total: g.odds?.total,
    ...(fb().sport === 'cfb' ? { sport: 'cfb' as const } : {}),
  }), [league])

  // Load the baked week (or two). Nothing is simulated here: the sim effect below runs the games the picker shows.
  useEffect(() => {
    let dead = false
    epoch.current++
    ;(async () => {
      try {
        setPhase('init'); setSims({}); setBaseSims({}); baseSimsRef.current = {}; baseKeyRef.current = {}; landedLive.current = {}; frozen.current = {}; setProgress(0); doneRef.current = {}; inflight.current = new Set(); simKey.current = {}
        const [sl, lg, mt] = await Promise.all([getJson<NflSlateBundle>('slate.json', false), getJson<NflLeagueBundle>('league.json', false), getJson<NflMeta>('meta.json', true)])
        if (dead || !sl || !lg) return
        setSlate({ ...sl, games: [...sl.games].sort((a, b) => a.kickoff.localeCompare(b.kickoff)) }); setLeague(lg.league); setMeta(mt); setPhase('sim')
      } catch (e) { if (!dead) { setError(e instanceof Error ? e.message : String(e)); setPhase('error') } }
    })()
    return () => { dead = true }
  }, [nonce])

  // ESPN's NFL scoreboard (public, allows CORS): a game it calls final drops off at once. One request now and every 5 minutes.
  // Keyed on the baked weeks, not the live slate: the live slate is rebuilt from these states, so depending on it re ran this effect on
  // every answer (a request and render loop that also starved route changes, so tapping Scores from the NFL never left the page).
  const weekKey = bakedSlate ? (bakedSlate.weeks?.length ? bakedSlate.weeks : [bakedSlate.week]).join(',') : ''
  useEffect(() => {
    if (LIVE_OFF || !weekKey) return
    let dead = false
    const weeks = weekKey.split(',')
    const board = fb().scoreboard
    const read = () => Promise.allSettled(weeks.map(w => liveClient.getJson<{ events?: { id: string; status?: { type?: { state?: string } } }[] }>(`${board}?${fb().weekQuery(w)}`))).then(rs => {
      if (dead) return
      const out: Record<string, GameState> = {}
      for (const r of rs) if (r.status === 'fulfilled') for (const e of r.value.events ?? []) { const st = e.status?.type?.state; out[String(e.id)] = st === 'post' ? 'post' : st === 'in' ? 'in' : 'pre' }
      if (Object.keys(out).length) setStates(cur => (sameStates(cur, out) ? cur : out))
    })
    void read()
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') void read() }, 5 * 60_000)
    return () => { dead = true; window.clearInterval(id) }
  }, [weekKey])
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(id) }, [])

  const open = useMemo(() => (slate?.games ?? []).filter(g => dayKeyOf(g.kickoff) >= todayKey(now) && !isFinished(g.kickoff, states[g.id], now, NFL_GAME_MS)), [slate, states, now])
  const options = useMemo(() => nflOptions(open, now), [open, now])
  const ids = useMemo(() => options.flatMap(o => o.options.map(x => x.id)), [options])
  // Default: all of the week that has the next game still to play
  const fallbackSel = open[0] ? (fb().defaultDay ? daySel(dayKeyOf(open[0].kickoff)) : weekSel(open[0].week)) : null
  const sel = chosen && ids.includes(chosen) ? chosen : fallbackSel
  const selGames = useMemo(() => gamesOfSel(open, sel), [open, sel])
  const nextGame = useCallback((abbr: string) => open.find(g => g.home.abbr === abbr || g.away.abbr === abbr), [open])
  const want = useCallback((id: string) => setWanted(w => (w.includes(id) ? w : [...w.slice(-5), id])), [])

  // Sims: the picked week or day plus any page that asked, same seed as before (the game id). A game re runs when its lineup changes,
  // with the same seed, so the difference is the lineup and not sampling noise. The default lineup's summary is kept for comparison.
  useEffect(() => {
    if (!slate || !league || phase === 'init' || phase === 'error') return
    const myEpoch = epoch.current
    const targets = [...new Set([...selGames.map(g => g.id), ...wanted])].map(id => slate.games.find(g => g.id === id)).filter((g): g is NflSlateGame => !!g)
    // A sim's key: ESPN's live lineup plus the user's switches. The default (base) key has no user switches.
    const baseKeyOf = (id: string) => `${liveSigRef.current[id] ?? ''}|`
    const keyOf = (id: string) => baseKeyOf(id) + encodeLineups({ [id]: lineupsRef.current[id] ?? {} })
    const finish = () => {
      const left = targets.filter(g => !doneRef.current[g.id]).length
      setProgress(targets.length ? 1 - left / targets.length : 1)
      setPhase(left === 0 ? 'ready' : 'sim')
    }
    const land = (id: string, key: string, summary: NflSummary) => {
      if (key === baseKeyOf(id)) { baseSimsRef.current = { ...baseSimsRef.current, [id]: summary }; baseKeyRef.current[id] = key; setBaseSims(baseSimsRef.current) }
      if (key !== keyOf(id)) return
      simKey.current[id] = key
      // Re run because ESPN's availability moved: the matching Latest updates say the sims are refreshed
      const lv = key.split('|')[0]
      if (fb().sport === 'nfl' && id in landedLive.current && landedLive.current[id] !== lv) markSims('nfl', [id])
      landedLive.current[id] = lv
      doneRef.current = { ...doneRef.current, [id]: { summary } }
      setSims(doneRef.current)
      setPending(c => c.filter(x => x !== id))
      finish()
    }
    const run = (g: NflSlateGame, key: string) => {
      const tag = g.id + '#' + key
      if (inflight.current.has(tag)) return
      inflight.current.add(tag)
      const ctx: NflGameCtx = fb().sport === 'cfb' ? ctxOf(g) : { id: g.id, home: g.homeSim, away: g.awaySim, league, roof: g.roof, wind: g.weather?.wind ?? 0, temp: g.weather?.temp ?? 60, neutral: g.neutral }
      nflPool.run(ctx, fb().sims, hashString(g.id), false).then(r => {
        if (epoch.current !== myEpoch) return
        inflight.current.delete(tag)
        land(g.id, key, r.summary)
      }).catch(e => { if (epoch.current === myEpoch) { inflight.current.delete(tag); setError(e instanceof Error ? e.message : String(e)); setPhase('error') } })
    }
    finish()
    for (const g of targets) {
      const key = keyOf(g.id)
      if (simKey.current[g.id] === key) continue
      const bk = baseKeyOf(g.id)
      if (key === bk && baseSimsRef.current[g.id] && baseKeyRef.current[g.id] === bk) { land(g.id, bk, baseSimsRef.current[g.id]); continue }
      if (doneRef.current[g.id]) setPending(c => (c.includes(g.id) ? c : [...c, g.id]))
      run(g, key)
      // The default lineup's numbers for the comparison, when a link opens straight on a custom lineup
      const base = baseSlate?.games.find(x => x.id === g.id)
      if (key !== bk && base && !(baseSimsRef.current[g.id] && baseKeyRef.current[g.id] === bk)) run(base, bk)
    }
  }, [slate, baseSlate, league, selGames, wanted, lineups, phase === 'init' || phase === 'error'])

  const value = useMemo<NflStoreValue>(() => ({
    phase, error, slate, league, meta, sims, progress, open, options, sel, setSel: setChosen, selGames, nextGame, want, states,
    game: id => slate?.games.find(g => g.id === id),
    ctxOf,
    raw: async id => {
      const ck = id + '#' + (live[id]?.sig ?? '') + '|' + encodeLineups({ [id]: lineups[id] ?? {} })
      const hit = rawCache.current.get(ck)
      if (hit) return hit
      const g = slate?.games.find(x => x.id === id)
      if (!g || !league) return null
      const run: NflRun = await nflPool.run(ctxOf(g), fb().sims, hashString(g.id), true)
      if (run.raw) { rawCache.current.set(ck, run.raw); if (rawCache.current.size > 2) rawCache.current.delete(rawCache.current.keys().next().value!) }
      return run.raw
    },
    reload: () => setNonce(n => n + 1),
    baseGame: id => baseSlate?.games.find(g => g.id === id),
    lineup: id => lineups[id] ?? EMPTY,
    setSwitch, resetLineup, baseSims, pending,
  }), [live, phase, error, slate, baseSlate, league, meta, sims, progress, ctxOf, open, options, sel, selGames, nextGame, want, states, lineups, setSwitch, resetLineup, baseSims, pending])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
