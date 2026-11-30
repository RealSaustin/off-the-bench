import { isCbb } from './league'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Availability, Game, InjuryReport, TeamProfile } from './types'
import { applyUserLineup, lineupIds } from './data/espnProfiles'
import { fillLines, loadLines, loadMeta, loadSlate } from './data/load'
import { applyLiveToTeams, easternYmd, entriesFor, fetchLive, injuryChanges, lineupSig, mergeGame, nextSnapshot, rollForward, type InjuryChange, type LiveFetch, type LiveSnapshot } from './live/merge'
import { addDayKey, dayKeyOf, isFinished, NBA_GAME_MS, openDays, pickDay, todayKey, type DayOption } from './lib/days'
import type { LiveGame } from './live/espn'
import type { BuildMeta, SlateBundle } from './data/bundle'
import { simPool } from './sim/client'
/** Finished sims kept for the whole browser session (module scope), so moving between pages or sports never re-runs them */
const SIM_MEMO = new Map<string, SimResult>()
import type { SimResult } from './sim/engine'
import { buildBook, NO_BOOK, BREAK_EVENS, type BookView } from './markets'
import { inWindow, reportDelay, type WatchGame } from './live/status'
import { markSims } from './live/updates'
import { watchers } from './live/watch'
import { matchCbbFilter } from './hub/scoreChrome'

export const SIM_COUNT = (() => {
  const n = Number(new URLSearchParams(window.location.search).get('n'))
  return n > 0 ? Math.min(n, 50000) : 10000
})()

const OVERRIDE_KEY_NBA = 'offthebench.overrides.v1'
const overrideKey = () => (isCbb() ? 'offthebench.cbb.overrides.v1' : OVERRIDE_KEY_NBA)
/** ?io=123o.456i.789c24 carries the lineup in the link: o Out, i In, c plus minutes for a cap. It wins over this browser's saved one. */
export function encodeOverrides(o: Record<string, Availability>): string {
  return Object.entries(o).map(([id, a]) => `${id}${a.mode === 'out' ? 'o' : a.mode === 'in' ? 'i' : `c${a.cap}`}`).sort().join('.')
}
export function decodeOverrides(v: string): Record<string, Availability> {
  const out: Record<string, Availability> = {}
  for (const part of v.split('.')) {
    const m = /^(\d+)(o|i|c(\d+))$/.exec(part)
    if (!m) continue
    out[m[1]] = m[2] === 'o' ? { mode: 'out' } : m[2] === 'i' ? { mode: 'in' } : { mode: 'cap', cap: Math.min(40, Math.max(1, Number(m[3]))) }
  }
  return out
}
function syncUrl(o: Record<string, Availability>) {
  try {
    const u = new URL(window.location.href)
    const v = encodeOverrides(o)
    if (v) u.searchParams.set('io', v); else u.searchParams.delete('io')
    window.history.replaceState(window.history.state, '', u.toString())
  } catch { /* no URL to update */ }
}
function loadOverrides(): Record<string, Availability> {
  const fromUrl = new URLSearchParams(window.location.search).get('io')
  if (fromUrl) return decodeOverrides(fromUrl)
  try {
    const raw = JSON.parse(window.localStorage.getItem(overrideKey()) || '{}') as Record<string, Availability>
    const out: Record<string, Availability> = {}
    for (const [id, a] of Object.entries(raw)) {
      if (a && a.mode === 'out') out[id] = { mode: 'out' }
      else if (a && a.mode === 'in') out[id] = { mode: 'in' }
      else if (a && a.mode === 'cap' && Number.isFinite(a.cap)) out[id] = { mode: 'cap', cap: Math.min(40, Math.max(1, Math.round(a.cap))) }
    }
    return out
  } catch { return {} }
}
function saveOverrides(o: Record<string, Availability>) {
  syncUrl(o)
  try { window.localStorage.setItem(overrideKey(), JSON.stringify(o)) } catch { /* private mode: overrides just last for this tab */ }
}
export interface ActiveOverride { playerId: string; name: string; teamAbbr: string; gameId?: string; availability: Availability; defaultMinutes: number }
export interface PlayerStatus {
  injury?: InjuryReport
  override?: Availability
  /** The user marked this player out */
  outByOverride: boolean
  /** The user switched in a player the report rules out */
  inByOverride: boolean
  /** This player's minutes or role differ from the default because of an override on someone on his team */
  changed: boolean
  /** Minutes now minus default minutes, when changed */
  deltaMinutes?: number
}
type Phase = 'init' | 'sim' | 'ready' | 'error'

/** ?live=off turns the live refresh off entirely: the page then behaves like the daily snapshot. */
const LIVE_DISABLED = new URLSearchParams(window.location.search).get('live') === 'off'

export interface LiveNotice { id: number; at: number; gameIds: string[]; lines: string[] }
export interface LiveStatus {
  /** The live refresh exists in this page. False with ?live=off. */
  enabled: boolean
  /** How often it is checking right now, in words ("every 60 s"), or why it is paused */
  cadence: string
  /** When the next automatic check runs, or null while the tab is hidden */
  nextAt: number | null
  refreshing: boolean
  refresh(): Promise<void>
  /** When the last successful check finished, ms since epoch */
  updatedAt: number | null
  ok: boolean
  /** A visible line when ESPN could not be reached or only partly answered */
  message?: string
  info: Record<string, LiveGame>
  /** Differences between the daily snapshot and the live injury report */
  changes: InjuryChange[]
  /** Games whose sim changed because someone moved in or out */
  changedGames: string[]
  notice: LiveNotice | null
  dismissNotice(): void
}

interface Store {
  phase: Phase
  progress: number
  error?: string
  /** What the daily data build wrote: when, how many games, whether lines and a model report exist */
  bundle: SlateBundle | null
  meta: BuildMeta | null
  /** Optional book lines. book.has is false when no snapshot was baked, and every book column is hidden. */
  book: BookView
  /** Break even win rate used for edge on flat priced DFS lines */
  breakEven: number
  setBreakEven(v: number): void
  reload(): void
  teams: TeamProfile[]
  /** Games still to finish, every day on the slate. A finished game or day drops off. */
  games: Game[]
  /** Every game the build or the roll forward knows, finished ones included, for direct game links */
  allGames: Game[]
  /** Days from today with a game left to play, for the day picker */
  days: DayOption[]
  /** The chosen day (YYYY-MM-DD, America/Denver), null when nothing is left on the slate */
  day: string | null
  setDay(key: string): void
  /** Every game on the chosen day, finished ones included */
  dayGames: Game[]
  /** CBB slate filter: Top 25, all D1, or an ESPN conference id. Unused for NBA. */
  cbbFilter: string
  setCbbFilter(v: string): void
  /** Share of the chosen day's games that are simulated */
  dayProgress: number
  /** Asks for one game's sim (a game page on another day) */
  want(gameId: string): void
  /** Games ESPN's live scoreboard added past the end of a stale build */
  rolledForward: number
  sims: Record<string, SimResult>
  teamById(id: string): TeamProfile | undefined
  /** Team profiles with no overrides, as loaded. The roster controls list these so an out player stays listed. */
  baseTeams: TeamProfile[]
  baseTeamById(id: string): TeamProfile | undefined
  overrides: Record<string, Availability>
  activeOverrides: ActiveOverride[]
  setOverride(playerId: string, a: Availability | null): void
  clearOverrides(): void
  /** Clears the user's switches for the players of the given teams (one game's Reset) */
  clearTeams(teamIds: string[]): void
  /** Game ids whose sim is being re run right now because of an override */
  pendingGames: string[]
  playerStatus(playerId: string, teamAbbr: string): PlayerStatus
  /** The summary tables from the original run with no overrides, or null */
  baselineSim(gameId: string): SimResult | null
  live: LiveStatus
}

/** The games the live refresh reads: today's, the chosen day's, and any starting within 36 hours. A week ahead stays at one request per day shown. */
function liveScope(games: Game[], day: string | null, now = Date.now()): Game[] {
  const t = todayKey(now)
  return games.filter(g => { const k = dayKeyOf(g.tipoff); return k === t || k === day || Math.abs(Date.parse(g.tipoff) - now) < 36 * 3600_000 })
}

const Ctx = createContext<Store | null>(null)
/** Sim progress (every 1,000 sims per game) in its own context: a tick re-renders only the progress readouts, never every page that reads the store */
interface SimProgress { progress: number; dayProgress: number }
const ProgCtx = createContext<SimProgress>({ progress: 1, dayProgress: 1 })
export const useSimProgress = () => useContext(ProgCtx)
/** Finished sims are committed together when they land within this window (a worker pool finishes games in waves) */
const SIM_COMMIT_MS = 90
export const useStore = () => {
  const s = useContext(Ctx)
  if (!s) throw new Error('store missing')
  return s
}

/** A game's sim key: its rotation including live injuries, then the user's overrides. A sim is current when it was run with this key. */
function simKeyOf(g: Game, baseTeams: TeamProfile[], overrides: Record<string, Availability>) {
  const home = baseTeams.find(t => t.id === g.homeId), away = baseTeams.find(t => t.id === g.awayId)
  if (!home || !away) return null
  const baseSig = `${lineupSig(home)}~${lineupSig(away)}`
  const ovKey = [...lineupIds(home), ...lineupIds(away)].filter(id => overrides[id]).map(id => `${id}:${JSON.stringify(overrides[id])}`).sort().join('|')
  return { home, away, baseSig, ovKey, key: `${baseSig}#${ovKey}` }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [nonce, setNonce] = useState(0)
  const [bundle, setBundle] = useState<SlateBundle | null>(null)
  const [meta, setMeta] = useState<BuildMeta | null>(null)
  const [book, setBook] = useState<BookView>(NO_BOOK)
  const [breakEven, setBreakEven] = useState<number>(BREAK_EVENS[1].value)
  const [phase, setPhase] = useState<Phase>('init')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | undefined>()
  const [teams, setTeams] = useState<TeamProfile[]>([])
  const [bakedTeams, setBakedTeams] = useState<TeamProfile[]>([])
  const [bakedGames, setBakedGames] = useState<Game[]>([])
  const [snap, setSnap] = useState<LiveSnapshot | null>(null)
  const [overrides, setOverrides] = useState<Record<string, Availability>>(loadOverrides)
  const [pendingGames, setPendingGames] = useState<string[]>([])
  const baseSims = useRef<Record<string, { sig: string; res: SimResult }>>({})
  const baseInflight = useRef<Record<string, string>>({})
  const simKeys = useRef<Record<string, string>>({})
  const inflight = useRef<Record<string, { key: string; token: number }>>({})
  const seeds = useRef<Record<string, number>>({})
  const progressDone = useRef<Record<string, number>>({})
  const tokenSeq = useRef(0)
  const epoch = useRef(0)
  const [sims, setSims] = useState<Record<string, SimResult>>({})
  const simsRef = useRef<Record<string, SimResult>>({})
  // Day picker. The default day is today in Denver, or the next day with a game left, never a finished day.
  const [chosenDay, setChosenDay] = useState<string | null>(() => new URLSearchParams(window.location.search).get('day'))
  const [cbbFilter, setCbbFilter] = useState<string>(() => {
    if (!isCbb()) return 'd1'
    try {
      const h = window.location.hash
      const q = h.includes('?') ? h.slice(h.indexOf('?') + 1) : ''
      return new URLSearchParams(q).get('cbb') || 'top25'
    } catch { return 'top25' }
  })
  const [wanted, setWanted] = useState<string[]>([])
  const [now, setNow] = useState(() => Date.now())
  const [rolled, setRolled] = useState(0)
  const dayRef = useRef<string | null>(null)
  const simTargets = useRef<string[]>([])
  const [progTick, setProgTick] = useState(0)
  const commitQ = useRef<{ epoch: number; done: string[]; pairs: [string, string, TeamProfile, TeamProfile][] }>({ epoch: 0, done: [], pairs: [] })
  const commitT = useRef(0)

  // Live refresh state
  const [nextAt, setNextAt] = useState<number | null>(null)
  const [cadenceMs, setCadenceMs] = useState<number | null>(null)
  const failRef = useRef(0)
  const [refreshing, setRefreshing] = useState(false)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const [liveOk, setLiveOk] = useState(true)
  const [liveMsg, setLiveMsg] = useState<string | undefined>()
  const [notice, setNotice] = useState<LiveNotice | null>(null)
  const snapRef = useRef<LiveSnapshot | null>(null)
  const bundleRef = useRef<SlateBundle | null>(null)
  const refreshingRef = useRef<Promise<void> | null>(null)
  const lastAttempt = useRef(0)
  const noticeSeq = useRef(0)

  const baseTeams = useMemo(() => applyLiveToTeams(bakedTeams, bakedGames, snap), [bakedTeams, bakedGames, snap])
  const allGames = useMemo(() => fillLines(bakedGames.map(g => mergeGame(g, snap?.games[g.id])), sims), [bakedGames, snap, sims])
  const doneOf = useCallback((g: Game) => isFinished(g.tipoff, snap?.games[g.id]?.state, now, NBA_GAME_MS), [snap, now])
  const teamSide = useMemo(() => new Map(bakedTeams.map(t => [t.id, { rank: t.rank, conf: t.conf }])), [bakedTeams])
  const cbbOk = useCallback((g: Game) => {
    if (!isCbb() || cbbFilter === 'd1') return true
    return matchCbbFilter(teamSide.get(g.homeId) ?? {}, teamSide.get(g.awayId) ?? {}, cbbFilter)
  }, [cbbFilter, teamSide])
  const days = useMemo(() => openDays(isCbb() ? allGames.filter(cbbOk) : allGames, g => g.tipoff, doneOf, now), [allGames, doneOf, now, cbbOk])
  const day = pickDay(days, chosenDay)
  dayRef.current = day
  const games = useMemo(() => allGames.filter(g => dayKeyOf(g.tipoff) >= todayKey(now) && !doneOf(g)), [allGames, doneOf, now])
  const dayGames = useMemo(() => (day ? allGames.filter(g => dayKeyOf(g.tipoff) === day && cbbOk(g)) : []), [allGames, day, cbbOk])

  /** Games where a player moved in or out of the sim since the daily snapshot, as a signature per game. */
  const changeSigs = useCallback((sn: LiveSnapshot | null, b: SlateBundle) => {
    const out: Record<string, { sig: string; lines: string[] }> = {}
    if (!sn) return out
    const byTeam: Record<string, InjuryChange[]> = {}
    for (const t of b.teams) byTeam[t.id] = injuryChanges(t, entriesFor(sn, t.id)).filter(c => c.affectsSim)
    for (const g of b.games) {
      const ch = [...(byTeam[g.awayId] ?? []), ...(byTeam[g.homeId] ?? [])]
      if (ch.length) out[g.id] = { sig: ch.map(c => `${c.id}:${c.from}>${c.to}`).sort().join(','), lines: ch.map(c => `${c.teamAbbr} ${c.name}: ${c.from ?? 'healthy'} to ${c.to ?? 'healthy'}`) }
    }
    return out
  }, [])

  const applyFetch = useCallback((f: LiveFetch, b: SlateBundle): boolean => {
    lastAttempt.current = Date.now()
    if (f.games === null && f.injuries === null) {
      setLiveOk(false)
      setLiveMsg(`Live data could not be reached (${f.errors[0] ?? 'no answer'}). Showing ${snapRef.current ? 'the last live data' : 'the daily snapshot'}.`)
      return false
    }
    const prev = snapRef.current
    const next = nextSnapshot(prev, f, b.games)
    const before = changeSigs(prev, b), after = changeSigs(next, b)
    // A game counts when its sig moved either way, including back to the daily report's lineup
    const fresh = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(id => after[id]?.sig !== before[id]?.sig)
    snapRef.current = next
    setSnap(next); setUpdatedAt(f.fetchedAt)
    setLiveOk(f.errors.length === 0)
    setLiveMsg(f.errors.length ? `Part of the live data is missing (${f.errors[0]}). The rest is current.` : undefined)
    if (fresh.length) setNotice({ id: ++noticeSeq.current, at: f.fetchedAt, gameIds: fresh, lines: [...new Set(fresh.flatMap(id => after[id]?.lines ?? ['back to the daily report lineup']))] })
    return true
  }, [changeSigs])

  /** The slate as the cadence sees it: tip times plus ESPN's live state */
  const watchGames = useCallback((): WatchGame[] => (bundleRef.current?.games ?? []).map(g => ({ id: g.id, start: g.tipoff, state: snapRef.current?.games[g.id]?.state ?? 'pre', home: g.homeId, away: g.awayId, label: `${g.awayId} @ ${g.homeId}` })), [])
  const windowNow = useCallback(() => watchGames().some(g => inWindow(g, Date.now())), [watchGames])

  /** One live check. Inside 90 minutes of a tip the injury report and summaries skip cached copies. */
  const doRefresh = useCallback((o: { fresh?: boolean } = {}): Promise<void> => {
    const b = bundleRef.current
    if (LIVE_DISABLED || !b) return Promise.resolve()
    if (refreshingRef.current) return refreshingRef.current
    setRefreshing(true)
    const p = fetchLive(liveScope(b.games, dayRef.current), easternYmd(new Date().toISOString()), undefined, undefined, { fresh: o.fresh ?? windowNow() })
      .then(f => { if (bundleRef.current === b) failRef.current = applyFetch(f, b) && !f.errors.length ? 0 : failRef.current + 1 })
      .catch(e => { failRef.current++; setLiveOk(false); setLiveMsg(`Live refresh failed (${e instanceof Error ? e.message : String(e)}). Showing ${snapRef.current ? 'the last live data' : 'the daily snapshot'}.`) })
      .finally(() => { refreshingRef.current = null; setRefreshing(false); lastAttempt.current = Date.now() })
    refreshingRef.current = p
    return p
  }, [applyFetch, windowNow])
  /** The button: this store's check plus the NBA availability watcher, both skipping cached copies */
  const refresh = useCallback((): Promise<void> => Promise.all([doRefresh({ fresh: true }), isCbb() ? null : watchers.nba.check(true)]).then(() => undefined), [doRefresh])

  useEffect(() => {
    let dead = false
    ;(async () => {
      epoch.current++
      setPhase('init'); setProgress(0); simsRef.current = {}; baseSims.current = {}; baseInflight.current = {}; simKeys.current = {}; inflight.current = {}; seeds.current = {}; progressDone.current = {}
      snapRef.current = null; bundleRef.current = null; refreshingRef.current = null
      setPendingGames([]); setSims({}); setError(undefined); setSnap(null); setNotice(null); setLiveMsg(undefined); setLiveOk(true); setUpdatedAt(null)
      try {
        const [loaded, lines, m] = await Promise.all([loadSlate(), loadLines(), loadMeta()])
        if (dead) return
        let slate = loaded
        // A build older than a few days: read the next week from ESPN's live scoreboard and add games between teams that have a profile
        const nowMs = Date.now(), t = todayKey(nowMs)
        const open = openDays(slate.games, g => g.tipoff, g => isFinished(g.tipoff, undefined, nowMs, NBA_GAME_MS), nowMs)
        let added = 0, extra: Game[] = []
        if (!LIVE_DISABLED && open.length < 3) {
          const keys = Array.from({ length: 8 }, (_, i) => addDayKey(t, i - 1))
          const rf = await Promise.race([rollForward(slate.games, new Set(slate.teams.map(x => x.id)), keys).catch(() => null), new Promise<null>(r => setTimeout(() => r(null), 4000))])
          if (dead) return
          if (rf?.games.length) { extra = rf.games; added = rf.games.length }
        }
        // Days before today are over: they leave the slate before anything is simulated or refreshed
        slate = { ...slate, games: [...slate.games, ...extra].filter(g => dayKeyOf(g.tipoff) >= t).sort((a, b) => a.tipoff.localeCompare(b.tipoff)) }
        setRolled(added)
        bundleRef.current = slate
        const tms = slate.teams, gms = slate.games
        // One live check before the first sims, so a lineup change is in tonight's numbers from the start. If ESPN is slow the page
        // starts from the daily snapshot after 3 seconds and folds the live data in when it arrives.
        let startTeams = tms
        if (!LIVE_DISABLED) {
          const first = fetchLive(liveScope(gms, pickDay(open, chosenDay)), easternYmd(new Date().toISOString())).catch(e => ({ fetchedAt: Date.now(), games: null, injuries: null, starters: {}, errors: [e instanceof Error ? e.message : String(e)] }) as LiveFetch)
          const raced = await Promise.race([first, new Promise<'slow'>(r => setTimeout(() => r('slow'), 3000))])
          if (dead) return
          if (raced === 'slow') {
            setRefreshing(true)
            void first.then(f => { if (!dead) { applyFetch(f, slate); setRefreshing(false) } })
          } else if (applyFetch(raced, slate)) startTeams = applyLiveToTeams(tms, gms, snapRef.current)
        }
        setBundle(slate); setMeta(m); setBook(buildBook(lines)); setBakedTeams(tms); setBakedGames(gms); setTeams(startTeams)
        // Seeds follow the build's own game order, so a game keeps its seed whatever day is picked or dropped
        ;[...loaded.games, ...extra].filter(g => tms.some(x => x.id === g.homeId) && tms.some(x => x.id === g.awayId)).forEach((g, i) => { seeds.current[g.id] = 1000 + i * 7919 })
        setPhase('sim')
      } catch (e) {
        if (!dead) { setError(e instanceof Error ? e.message : String(e)); setPhase('error') }
      }
    })()
    return () => { dead = true }
  }, [nonce, applyFetch])

  // Simulation. Every game has a key made of its rotation (including live injuries) and the user's overrides. When the key changes,
  // only that game is re run in the worker pool, and the new sim is swapped in together with the matching team profiles so no
  // view ever reads a sim against a different rotation. The same seed is reused so the change is the lineup, not sampling noise.
  useEffect(() => {
    if ((phase !== 'sim' && phase !== 'ready') || !baseTeams.length) return
    const myEpoch = epoch.current
    // Only the chosen day and any game page that asked are simulated, so a week ahead costs nothing until it is looked at
    const want = new Set([...wanted, ...bakedGames.filter(g => day && dayKeyOf(g.tipoff) === day && cbbOk(g)).map(g => g.id)])
    const simmable = bakedGames.filter(g => seeds.current[g.id] !== undefined && want.has(g.id))
    simTargets.current = simmable.map(g => g.id)
    if (phase === 'ready' && simmable.some(g => !simsRef.current[g.id])) setPhase('sim')
    for (const g of simmable) {
      const k = simKeyOf(g, baseTeams, overrides)
      if (!k) continue
      const { home, away, baseSig, ovKey, key } = k
      const cur = inflight.current[g.id]
      if (cur ? cur.key === key : simKeys.current[g.id] === key) continue
      const token = ++tokenSeq.current
      const hadSim = !!simsRef.current[g.id]
      const bs = baseSims.current[g.id]
      const finish = (res: SimResult, ah: TeamProfile, aa: TeamProfile) => {
        delete inflight.current[g.id]
        simKeys.current[g.id] = key
        simsRef.current = { ...simsRef.current, [g.id]: res }
        progressDone.current[g.id] = SIM_COUNT
        // Committed with any other game that finishes inside SIM_COMMIT_MS: one render of every reader instead of one per game
        if (commitQ.current.epoch !== myEpoch) commitQ.current = { epoch: myEpoch, done: [], pairs: [] }
        commitQ.current.done.push(g.id); commitQ.current.pairs.push([g.homeId, g.awayId, ah, aa])
        if (!commitT.current) commitT.current = window.setTimeout(() => {
          commitT.current = 0
          const q = commitQ.current
          commitQ.current = { epoch: q.epoch, done: [], pairs: [] }
          if (q.epoch !== epoch.current || !q.done.length) return
          setTeams(c => {
            let next = c
            for (const [hid, aid, h, a] of q.pairs) { const have = new Set(next.map(t => t.id)); next = next.map(t => (t.id === hid ? h : t.id === aid ? a : t)); if (!have.has(h.id)) next.push(h); if (!have.has(a.id)) next.push(a) }
            return next
          })
          setSims(simsRef.current)
          setPendingGames(c => c.filter(x => !q.done.includes(x)))
          setProgTick(n => n + 1)
          if (Object.keys(inflight.current).length === 0 && simTargets.current.every(x => simsRef.current[x])) setPhase(p => (p === 'sim' ? 'ready' : p))
        }, SIM_COMMIT_MS)
      }
      if (ovKey === '' && bs?.sig === baseSig) {
        // Back to the default rotation and the original run is still held, so no new sim is needed.
        finish(bs.res, home, away)
        continue
      }
      const ah = ovKey ? applyUserLineup(home, overrides) : home, aa = ovKey ? applyUserLineup(away, overrides) : away
      const memoKey = `${g.id}|${seeds.current[g.id]}|${key}`
      const memo = SIM_MEMO.get(memoKey)
      if (memo) { if (ovKey === '') baseSims.current[g.id] = { sig: baseSig, res: memo }; finish(memo, ah, aa); continue }
      inflight.current[g.id] = { key, token }
      if (hadSim) setPendingGames(c => (c.includes(g.id) ? c : [...c, g.id]))
      simPool.run(g, ah, aa, SIM_COUNT, seeds.current[g.id], !hadSim ? d => {
        progressDone.current[g.id] = d
        if (epoch.current === myEpoch) setProgTick(n => n + 1)
      } : undefined).then(res => {
        if (epoch.current !== myEpoch || inflight.current[g.id]?.token !== token) return
        if (ovKey === '') baseSims.current[g.id] = { sig: baseSig, res }
        SIM_MEMO.set(memoKey, res); if (SIM_MEMO.size > 60) SIM_MEMO.delete(SIM_MEMO.keys().next().value!)
        finish(res, ah, aa)
      }).catch(e => {
        if (epoch.current !== myEpoch || inflight.current[g.id]?.token !== token) return
        delete inflight.current[g.id]
        setPendingGames(c => c.filter(x => x !== g.id))
        setError(e instanceof Error ? e.message : String(e))
      })
      // With an override on, the "without overrides" comparison for this lineup is run beside it.
      if (ovKey !== '' && baseSims.current[g.id]?.sig !== baseSig && baseInflight.current[g.id] !== baseSig) {
        baseInflight.current[g.id] = baseSig
        simPool.run(g, home, away, SIM_COUNT, seeds.current[g.id]).then(res => {
          if (epoch.current !== myEpoch || baseInflight.current[g.id] !== baseSig) return
          delete baseInflight.current[g.id]
          baseSims.current[g.id] = { sig: baseSig, res }
          setSims({ ...simsRef.current })
        }).catch(() => { delete baseInflight.current[g.id] })
      }
    }
  }, [overrides, phase, baseTeams, bakedGames, day, wanted, cbbOk])

  // Progress of the games being simulated now (the chosen day plus any game page that asked)
  useEffect(() => {
    const ids = simTargets.current
    if (!ids.length) { setProgress(1); return }
    setProgress(Math.min(1, ids.reduce((a, id) => a + (simsRef.current[id] ? SIM_COUNT : progressDone.current[id] ?? 0), 0) / (ids.length * SIM_COUNT)))
  }, [sims, day, wanted, phase])

  // The clock that drops finished games and days, once a minute
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(id) }, [])

  // Always on while the page is open and visible: 30 s inside 90 minutes of a tip, 60 s on a game day, 5 minutes otherwise, doubling
  // after failures. Paused while the tab is hidden, with a check on return when one is due. The NBA availability watcher's changes
  // trigger a check at once (its fresh answers are in the shared client cache, so that costs no extra request), and the sims re run
  // for any game whose rotation moved.
  const liveActive = !LIVE_DISABLED && (phase === 'sim' || phase === 'ready')
  useEffect(() => {
    if (!liveActive) return
    let timer: number | undefined, soon: number | undefined, dead = false
    const delay = () => reportDelay({ sport: 'nba', games: watchGames(), now: Date.now(), failures: failRef.current, hidden: document.visibilityState === 'hidden' })
    const loop = () => {
      if (dead) return
      window.clearTimeout(timer)
      const d = delay()
      setCadenceMs(d === null ? null : reportDelay({ sport: 'nba', games: watchGames(), now: Date.now(), failures: 0, hidden: false }))
      setNextAt(d === null ? null : Date.now() + d)
      if (d !== null) timer = window.setTimeout(() => { void doRefresh().finally(loop) }, d)
    }
    loop()
    const onVis = () => {
      if (document.visibilityState !== 'visible') { window.clearTimeout(timer); setNextAt(null); return }
      const d = delay() ?? 0
      if (Date.now() - lastAttempt.current >= d) void doRefresh().finally(loop); else loop()
    }
    document.addEventListener('visibilitychange', onVis)
    const off = isCbb() ? () => {} : watchers.nba.on(e => {
      if (!e.changes.length && e.source !== 'Lineup') return
      window.clearTimeout(soon)
      soon = window.setTimeout(() => { void doRefresh({ fresh: false }) }, 250)
    })
    return () => { dead = true; window.clearTimeout(timer); window.clearTimeout(soon); document.removeEventListener('visibilitychange', onVis); off() }
  }, [liveActive, doRefresh, watchGames])

  const setDay = useCallback((key: string) => {
    setChosenDay(key)
    dayRef.current = key
    // Fresh ESPN lines and status for the day just picked (cached for a minute, so flipping days is cheap)
    if (!LIVE_DISABLED) window.setTimeout(() => { void doRefresh() }, 0)
  }, [doRefresh])
  const want = useCallback((id: string) => setWanted(w => (w.includes(id) ? w : [...w.slice(-5), id])), [])
  const dayProgress = useMemo(() => {
    if (!dayGames.length) return 1
    return dayGames.reduce((a, g) => a + (sims[g.id] ? SIM_COUNT : progressDone.current[g.id] ?? 0), 0) / (dayGames.length * SIM_COUNT)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayGames, sims])
  // The live readout: recomputed on every progress tick, read through useSimProgress() only
  const simProgress = useMemo<SimProgress>(() => {
    const ids = simTargets.current
    const of = (gs: string[]) => (gs.length ? Math.min(1, gs.reduce((a, id) => a + (simsRef.current[id] ? SIM_COUNT : progressDone.current[id] ?? 0), 0) / (gs.length * SIM_COUNT)) : 1)
    return { progress: of(ids), dayProgress: of(dayGames.map(g => g.id)) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progTick, dayGames, sims, day, wanted, phase])
  const teamById = useCallback((id: string) => teams.find(t => t.id === id), [teams])
  const baseTeamById = useCallback((id: string) => baseTeams.find(t => t.id === id), [baseTeams])

  const setOverride = useCallback((playerId: string, a: Availability | null) => {
    setOverrides(cur => {
      const next = { ...cur }
      if (a === null) delete next[playerId]
      else next[playerId] = a.mode === 'cap' ? { mode: 'cap', cap: Math.min(40, Math.max(1, Math.round(a.cap))) } : { mode: a.mode }
      saveOverrides(next)
      return next
    })
  }, [])
  const clearOverrides = useCallback(() => { saveOverrides({}); setOverrides({}) }, [])
  const clearTeams = useCallback((teamIds: string[]) => {
    setOverrides(cur => {
      const ids = new Set(baseTeams.filter(t => teamIds.includes(t.id)).flatMap(lineupIds))
      const next = Object.fromEntries(Object.entries(cur).filter(([id]) => !ids.has(id)))
      saveOverrides(next)
      return next
    })
  }, [baseTeams])

  const activeOverrides = useMemo<ActiveOverride[]>(() => {
    const out: ActiveOverride[] = []
    for (const [pid, a] of Object.entries(overrides)) {
      for (const t of baseTeams) {
        const p = [...t.players, ...(t.rotation ?? []), ...(t.reserve ?? []), ...(t.unavailable ?? []).map(u => ({ id: u.id, name: u.name, minutes: 0 }))].find(x => x.id === pid)
        if (!p) continue
        const g = games.find(x => x.homeId === t.id || x.awayId === t.id)
        out.push({ playerId: pid, name: p.name, teamAbbr: t.abbr, gameId: g?.id, availability: a, defaultMinutes: p.minutes })
      }
    }
    return out
  }, [overrides, baseTeams, games])

  const playerStatus = useCallback((playerId: string, teamAbbr: string): PlayerStatus => {
    const bt = baseTeams.find(t => t.abbr === teamAbbr), ct = teams.find(t => t.abbr === teamAbbr)
    const injury = bt?.injuries?.find(i => i.id === playerId)
    const override = overrides[playerId]
    const basePl = bt?.players.find(p => p.id === playerId), curPl = ct?.players.find(p => p.id === playerId)
    const outByOverride = !!ct?.unavailable?.some(u => u.id === playerId && u.source === 'override')
    const inByOverride = override?.mode === 'in' && !basePl && !!curPl
    let changed = outByOverride || inByOverride, deltaMinutes: number | undefined
    if (basePl && curPl && Math.abs(curPl.minutes - basePl.minutes) > 0.05) { changed = true; deltaMinutes = curPl.minutes - basePl.minutes }
    if (outByOverride && basePl) deltaMinutes = -basePl.minutes
    if (inByOverride && curPl) deltaMinutes = curPl.minutes
    return { injury, override, outByOverride, inByOverride, changed, deltaMinutes }
  }, [baseTeams, teams, overrides])

  const baselineSim = useCallback((gameId: string) => {
    const g = bakedGames.find(x => x.id === gameId)
    const home = g && baseTeams.find(t => t.id === g.homeId), away = g && baseTeams.find(t => t.id === g.awayId)
    const bs = baseSims.current[gameId]
    return home && away && bs && bs.sig === `${lineupSig(home)}~${lineupSig(away)}` ? bs.res : null
  }, [bakedGames, baseTeams, sims])

  // Games that already have a sim but whose lineup or overrides have moved on, so a view never says "done" for a frame too early.
  const pending = useMemo(() => {
    const stale = bakedGames.filter(g => { const k = simKeyOf(g, baseTeams, overrides); return !!k && !!sims[g.id] && simKeys.current[g.id] !== k.key }).map(g => g.id)
    return [...new Set([...pendingGames, ...stale])]
  }, [bakedGames, baseTeams, overrides, sims, pendingGames])

  const changes = useMemo(() => (snap ? bakedTeams.flatMap(t => injuryChanges(t, entriesFor(snap, t.id))) : []), [bakedTeams, snap])
  const changedGames = useMemo(() => bakedGames.filter(g => changes.some(c => c.affectsSim && (c.teamAbbr === g.homeId || c.teamAbbr === g.awayId))).map(g => g.id), [bakedGames, changes])

  // Once a notice's games have re run, the matching "Latest updates" entries say the sims are refreshed
  useEffect(() => {
    if (!notice || notice.gameIds.some(id => pending.includes(id))) return
    markSims(isCbb() ? 'cbb' : 'nba', notice.gameIds)
  }, [notice, pending])

  const cadence = LIVE_DISABLED ? 'off' : nextAt === null ? 'paused while this tab is hidden' : cadenceMs === null ? 'starting' : cadenceMs < 60_000 ? `every ${Math.round(cadenceMs / 1000)} s` : cadenceMs === 60_000 ? 'every 60 s' : `every ${Math.round(cadenceMs / 60_000)} min`
  const live = useMemo<LiveStatus>(() => ({
    enabled: !LIVE_DISABLED, cadence, nextAt, refreshing, refresh, updatedAt, ok: liveOk, message: liveMsg, info: snap?.games ?? {}, changes, changedGames, notice, dismissNotice: () => setNotice(null),
  }), [cadence, nextAt, refreshing, refresh, updatedAt, liveOk, liveMsg, snap, changes, changedGames, notice])

  const value = useMemo<Store>(() => ({
    phase, progress, error, bundle, meta, book, breakEven, setBreakEven, reload: () => setNonce(n => n + 1), teams, games, sims,
    allGames, days, day, setDay, dayGames, dayProgress, want, rolledForward: rolled, cbbFilter, setCbbFilter,
    teamById,
    baseTeams, baseTeamById, overrides, activeOverrides, setOverride, clearOverrides, clearTeams, pendingGames: pending, playerStatus, baselineSim, live,
  }), [baseTeams, overrides, activeOverrides, setOverride, clearOverrides, clearTeams, pending, playerStatus, baselineSim, phase, progress, error, bundle, meta, book, breakEven, teams, games, sims, live, allGames, days, day, setDay, dayGames, dayProgress, want, rolled, cbbFilter, teamById, baseTeamById])

  return <Ctx.Provider value={value}><ProgCtx.Provider value={simProgress}>{children}</ProgCtx.Provider></Ctx.Provider>
}
