/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * The availability watcher: always on while the app is open and the tab is visible, for the NBA and the NFL (ESPN publishes no
 * college injury report). It reads ESPN's injury report, plus game summaries (NBA: injuries and starters) or team rosters (NFL) for
 * games inside 90 minutes of tip, compares each read with the last, logs what changed with ESPN's source and time, 
 * and tells the sim stores so they re run the affected games. Cadence: see `reportDelay` in ./status.
 */
import { useSyncExternalStore } from 'react'
import { liveClient } from './client'
import { parseScoreboard, PATH, SITE, scoreboardUrl, summaryUrl } from '../hub/espn'
import {
  changeText, diffStarters, diffStatuses, inWindow, mergeStatuses, movesLineup, onToday, parseInjuryReport, parseRoster, parseSummaryInjuries,
  parseSummaryStarters, reportDelay, rosterDelay, severity, type StatusChange, type StatusMap, type StatusRead, type WatchGame, type WatchSport,
} from './status'
import { addUpdates, type UpdateItem } from './updates'

export const REPORT_URL: Record<WatchSport, string> = { nba: `${SITE}/basketball/nba/injuries`, nfl: `${SITE}/football/nfl/injuries` }
export const rosterUrl = (sport: WatchSport, teamId: string) => `${SITE}/${PATH[sport]}/teams/${teamId}/roster`
const BASE_KEY = (s: WatchSport) => `offthebench.status.${s}.v1`
/** A saved map older than this is not compared with (too much could have moved to call it a change) */
const BASE_MAX_AGE = 36 * 3600_000
const MAX_ROSTERS = 6, MAX_SUMMARIES = 6

export interface WatchEvent { sport: WatchSport; changes: StatusChange[]; map: StatusMap; at: number; source: string }
export interface WatchInfo { checkedAt: number | null; ok: boolean; failures: number; nextAt: number | null; checking: boolean; games: number; window: number }
type Get = (url: string, o?: { fresh?: boolean }) => Promise<any>

export class Watcher {
  map: StatusMap | null = null
  info: WatchInfo = { checkedAt: null, ok: true, failures: 0, nextAt: null, checking: false, games: 0, window: 0 }
  games: WatchGame[] = []
  private starters: Record<string, Record<string, string[]>> = {}
  private lastReport = 0
  private lastRoster = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private busy: Promise<void> | null = null
  private listeners = new Set<(e: WatchEvent) => void>()
  private infoSubs = new Set<() => void>()
  private sport: WatchSport
  private get: Get
  private now: () => number
  private store: Pick<Storage, 'getItem' | 'setItem'> | null
  private hidden: () => boolean
  running = false

  constructor(sport: WatchSport, o: { get?: Get; now?: () => number; storage?: Pick<Storage, 'getItem' | 'setItem'> | null; hidden?: () => boolean } = {}) {
    this.sport = sport
    this.get = o.get ?? ((u, x) => liveClient.getJson(u, x))
    this.now = o.now ?? Date.now
    this.store = o.storage !== undefined ? o.storage : typeof window !== 'undefined' ? window.localStorage : null
    this.hidden = o.hidden ?? (() => typeof document !== 'undefined' && document.visibilityState === 'hidden')
  }

  on(f: (e: WatchEvent) => void) { this.listeners.add(f); return () => { this.listeners.delete(f) } }
  onInfo = (f: () => void) => { this.infoSubs.add(f); return () => { this.infoSubs.delete(f) } }
  getInfo = () => this.info
  private setInfo(p: Partial<WatchInfo>) { this.info = { ...this.info, ...p }; for (const f of this.infoSubs) f() }

  /** The last map read this session, or a saved one under 30 minutes old (good enough to start a sim with) */
  current(): StatusMap | null {
    if (this.map && this.info.checkedAt) return this.map
    const b = this.loadBase()
    return b && this.now() - b.at < 30 * 60_000 ? b.rows : null
  }
  private loadBase(): { at: number; rows: StatusMap } | null {
    try { const j = JSON.parse(this.store?.getItem(BASE_KEY(this.sport)) || 'null'); return j && typeof j.at === 'number' && j.rows ? j : null } catch { return null }
  }
  private saveBase(at: number) { try { this.store?.setItem(BASE_KEY(this.sport), JSON.stringify({ at, rows: this.map })) } catch { /* full or private */ } }

  start() {
    if (this.running) return
    this.running = true
    this.schedule(0)
  }
  stop() { this.running = false; if (this.timer) clearTimeout(this.timer); this.timer = null; this.setInfo({ nextAt: null }) }
  /** The tab came back: check now if a check is due */
  wake() { if (this.running && !this.timer && !this.busy) this.schedule(Math.max(0, (this.info.nextAt ?? 0) - this.now())) }
  private schedule(ms: number | null) {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (!this.running || ms === null) { this.setInfo({ nextAt: ms === null ? null : this.info.nextAt }); return }
    this.setInfo({ nextAt: this.now() + ms })
    this.timer = setTimeout(() => { this.timer = null; void this.check() }, ms)
  }

  /** One check. `force` (the Refresh button) reads the report even when it is not due. */
  check(force = false): Promise<void> {
    if (this.busy) return this.busy
    this.busy = this.run(force).finally(() => { this.busy = null })
    return this.busy
  }

  private async run(force: boolean) {
    if (this.hidden() && !force) { this.schedule(null); return }
    this.setInfo({ checking: true })
    let failed = false
    const t0 = this.now()
    try {
      const sb = await this.get(scoreboardUrl(this.sport)).catch(() => null)
      if (sb) this.games = parseScoreboard(sb, this.sport).map(g => ({ id: g.id, start: g.start, state: g.state, home: g.home.abbr, away: g.away.abbr, homeId: g.home.id, awayId: g.away.id, label: `${g.away.abbr} @ ${g.home.abbr}` }))
      const due = reportDelay({ sport: this.sport, games: this.games, now: t0, failures: 0, hidden: false }) ?? 60_000
      const win = this.games.filter(g => inWindow(g, t0)).sort((a, b) => a.start.localeCompare(b.start))
      if (force || t0 - this.lastReport >= due - 1000) {
        try {
          this.handle(parseInjuryReport(await getInjuryReport(this.sport, u => this.get(u, { fresh: true }))), 'Injury report')
          this.lastReport = t0
        } catch { failed = true }
      }
      if (this.sport === 'nba') {
        // Summaries for games inside 90 minutes: both teams' injuries in full plus the starting five once posted
        await Promise.all(win.slice(0, MAX_SUMMARIES).map(g => this.get(summaryUrl('nba', g.id), { fresh: true }).then(j => {
          const r = parseSummaryInjuries(j)
          if (r.teams.length) this.handle(r, 'Game page', false)
          this.handleStarters(g, j)
        }).catch(() => { failed = true })))
      } else if (win.length && (force || t0 - this.lastRoster >= 59_000)) {
        // NFL: the report is 9 MB of JSON, so the teams near kickoff come from their rosters (27 KB each) every minute
        const teams = win.flatMap(g => [{ id: g.awayId, abbr: g.away }, { id: g.homeId, abbr: g.home }]).filter(t => t.id).slice(0, MAX_ROSTERS)
        await Promise.all(teams.map(t => this.get(rosterUrl('nfl', t.id!), { fresh: true }).then(j => this.handle(parseRoster(j, t.abbr), 'Team roster')).catch(() => { failed = true })))
        this.lastRoster = t0
      }
    } finally {
      const failures = failed ? this.info.failures + 1 : 0
      this.setInfo({ checking: false, ok: !failed, failures, checkedAt: failed && !this.info.checkedAt ? null : this.now(), games: this.games.filter(g => onToday(g, t0)).length, window: this.games.filter(g => inWindow(g, t0)).length })
      const report = reportDelay({ sport: this.sport, games: this.games, now: this.now(), failures, hidden: this.hidden() })
      const roster = this.sport === 'nfl' && this.games.some(g => inWindow(g, this.now())) ? rosterDelay(failures) : null
      this.schedule(report === null ? null : roster !== null ? Math.min(report, roster) : report)
    }
  }

  private gameOf(team: string): WatchGame | undefined {
    const now = this.now()
    return this.games.filter(g => (g.home === team || g.away === team) && g.state !== 'post').sort((a, b) => Math.abs(Date.parse(a.start) - now) - Math.abs(Date.parse(b.start) - now))[0]
  }

  /** Folds one read in. The very first read with nothing saved (or a saved map over 36 hours old) only sets the starting point. */
  handle(read: StatusRead, source: string, drops = true) {
    const at = this.now()
    let away = false
    if (!this.map) {
      const b = this.loadBase()
      if (b && at - b.at < BASE_MAX_AGE) { this.map = b.rows; away = true } else { this.map = mergeStatuses({}, read, { drops }); this.saveBase(at); this.emit({ sport: this.sport, changes: [], map: this.map, at, source }); return }
    }
    const changes = diffStatuses(this.map, read, { drops })
    this.map = mergeStatuses(this.map, read, { drops })
    this.saveBase(at)
    if (!changes.length) return
    const items: UpdateItem[] = changes.map(c => {
      const g = this.gameOf(c.team)
      return {
        key: `${this.sport}:${c.id}:${c.from}>${c.to}:${c.date ?? at}`, at, sport: this.sport, kind: 'injury', team: c.team, text: changeText(c), playerId: c.id, from: c.from, to: c.to,
        comment: c.comment, source, espnAt: c.date, gameId: g?.id, matchup: g?.label, moves: movesLineup(c), whileAway: away || undefined,
      }
    })
    this.publish(items)
    this.emit({ sport: this.sport, changes, map: this.map, at, source })
  }

  private handleStarters(g: WatchGame, json: any) {
    const { starters, names } = parseSummaryStarters(json)
    if (!Object.keys(starters).length) return
    const posted = diffStarters(this.starters[g.id], starters)
    this.starters[g.id] = starters
    const at = this.now()
    const items: UpdateItem[] = []
    for (const p of posted) {
      const key = `${this.sport}:start:${g.id}:${p.team}:${[...p.ids].sort().join('.')}`
      items.push({ key, at, sport: this.sport, kind: 'lineup', team: p.team, text: `${p.team} starters ${p.first ? 'posted' : 'changed'}: ${p.ids.slice(0, 5).map(id => names[id] ?? id).join(', ')}`, source: 'Lineup', gameId: g.id, matchup: g.label })
      for (const id of p.ids) {
        const st = this.map?.[id]
        if (st && severity(st.status) >= 2) items.push({ key: `${key}:${id}`, at, sport: this.sport, kind: 'lineup', team: p.team, text: `${st.short || st.name} confirmed starter (listed ${st.status})`, playerId: id, from: st.status, to: 'Starting', source: 'Lineup', espnAt: st.date, gameId: g.id, matchup: g.label, moves: severity(st.status) >= 3 })
      }
    }
    this.publish(items)
    if (posted.length) this.emit({ sport: this.sport, changes: [], map: this.map ?? {}, at, source: 'Lineup' })
  }

  private publish(items: UpdateItem[]) { addUpdates(items, this.now()) }
  private emit(e: WatchEvent) { for (const f of this.listeners) f(e) }
}

const LIVE_OFF = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('live') === 'off'
export const watchers: Record<WatchSport, Watcher> = { nba: new Watcher('nba'), nfl: new Watcher('nfl') }

const injuryInflight = new Map<string, Promise<unknown>>()
/** One shared in-flight injury-report fetch per sport, so the watcher and the Home report hook do not hit ESPN twice on the same open. */
export function getInjuryReport(sport: WatchSport, get: Get = (u, o) => liveClient.getJson(u, o)): Promise<unknown> {
  const url = REPORT_URL[sport]
  let p = injuryInflight.get(url)
  if (!p) {
    p = get(url).finally(() => { if (injuryInflight.get(url) === p) injuryInflight.delete(url) })
    injuryInflight.set(url, p)
  }
  return p
}
export function resetInjuryShare() { injuryInflight.clear() }

/** Which injury watchers a route needs. College pages and basketball-only screens skip the NFL report. Home / Scores / More keep both. */
export function watcherSportsFor(hash: string): WatchSport[] {
  const h = (hash || '').replace(/^#/, '')
  if (/\/(scores\/)?cbb(\/|$)/.test(h) || /\/(scores\/)?cfb(\/|$)/.test(h)) return []
  if (/\/(scores\/)?nba(\/|$)/.test(h) || /\/nba(\/|$)/.test(h)) return ['nba']
  if (/\/(scores\/)?nfl(\/|$)/.test(h) || /\/nfl(\/|$)/.test(h)) return ['nfl']
  return ['nba', 'nfl']
}

function wantedSports(): WatchSport[] {
  const h = typeof location !== 'undefined' ? (location.hash || location.pathname || '') : ''
  return watcherSportsFor(h)
}

export function syncWatchersNow() {
  const want = new Set(wantedSports())
  for (const s of ['nba', 'nfl'] as const) {
    if (want.has(s)) watchers[s].start()
    else watchers[s].stop()
  }
}

/** Starts the watchers this route needs, pausing while the tab is hidden, and switching when the hash changes. Off with ?live=off. */
export function startWatchers(): () => void {
  if (LIVE_OFF || typeof document === 'undefined') return () => {}
  syncWatchersNow()
  const onVis = () => { if (document.visibilityState === 'visible') { syncWatchersNow(); for (const s of wantedSports()) watchers[s].wake() } }
  const onRoute = () => { syncWatchersNow(); if (typeof document === 'undefined' || document.visibilityState === 'visible') for (const s of wantedSports()) watchers[s].wake() }
  document.addEventListener('visibilitychange', onVis)
  window.addEventListener('hashchange', onRoute)
  window.addEventListener('popstate', onRoute)
  return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('hashchange', onRoute); window.removeEventListener('popstate', onRoute); for (const w of Object.values(watchers)) w.stop() }
}
export const refreshWatchers = () => Promise.all(Object.values(watchers).map(w => w.check(true))).then(() => undefined)
export const watchOff = () => LIVE_OFF

export function useWatchInfo(sport: WatchSport): WatchInfo {
  const w = watchers[sport]
  return useSyncExternalStore(w.onInfo, w.getInfo, w.getInfo)
}
