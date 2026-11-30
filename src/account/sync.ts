/**
 * Sync between this device and the account. Loaded only while signed in.
 * First sign in on a device: local and account sets are merged (union of starred teams, slip legs kept up to the slip limit, account alert
 * settings win when the account has them) and the result is saved to both. After that the account is the source of truth at startup,
 * unless this device has changes that never reached it (offline), which are sent instead. Every local change is sent shortly after.
 */
import { favList, onFavsChange, replaceFavs, type FavTeam } from '../hub/favorites'
import { slip, SLIP_MAX, type SlipLeg } from '../props/slip'
import { DEFAULTS, getPrefs, onPushChange, replacePrefs, type LocalPrefs } from '../hub/push'
import { api, getAccount, onAccount, onSignedIn, refreshMe, setSync, takeFreshSignIn, token } from './session'

type Kind = 'teams' | 'slip' | 'alerts'
const DIRTY = 'otb:account:dirty'
const ls = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k: string, v: string | null) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* private mode */ } } }
const dirty = (): Set<Kind> => { try { return new Set(JSON.parse(ls.get(DIRTY) || '[]')) } catch { return new Set() } }
const setDirty = (s: Set<Kind>) => ls.set(DIRTY, s.size ? JSON.stringify([...s]) : null)

const teamKey = (t: Pick<FavTeam, 'sport' | 'id' | 'abbr'>) => `${t.sport}:${t.id || t.abbr}`
const SPORTS = new Set(['nba', 'cbb', 'nfl', 'cfb'])
export function validTeams(v: unknown): FavTeam[] {
  if (!Array.isArray(v)) return []
  const out: FavTeam[] = []
  for (const t of v) {
    if (!t || !SPORTS.has(t.sport)) continue
    const id = String(t.id ?? t.abbr ?? '')
    if (!id) continue
    out.push({ sport: t.sport, id, abbr: String(t.abbr ?? ''), name: String(t.name ?? t.abbr ?? ''), ...(typeof t.logo === 'string' ? { logo: t.logo } : {}) })
  }
  return out
}
export function validSlip(v: unknown): SlipLeg[] {
  const cut = Date.now() - 30 * 3600e3
  return Array.isArray(v) ? v.filter(l => l && typeof l.k === 'string' && typeof l.line === 'number' && (l.side === 'over' || l.side === 'under') && typeof l.p === 'number' && Array.isArray(l.hist) && (!l.tip || l.tip > cut)) : []
}
export function validPrefs(v: any): LocalPrefs | null {
  if (!v || typeof v !== 'object' || !v.alerts) return null
  return { alerts: { ...DEFAULTS.alerts, ...v.alerts }, quiet: { ...DEFAULTS.quiet, ...v.quiet }, games: Array.isArray(v.games) ? v.games : [], sports: Array.isArray(v.sports) ? v.sports.filter((s: string) => SPORTS.has(s)) : [] }
}
export const mergeTeams = (server: FavTeam[], local: FavTeam[]) => { const m = new Map(server.map(t => [teamKey(t), t])); for (const t of local) if (!m.has(teamKey(t))) m.set(teamKey(t), t); return [...m.values()] }
/**
 * Pick the starred set to keep on this device, and whether to upload it.
 * An empty server copy never wipes a non-empty local list (new accounts and a missed first-merge used to do that).
 */
export function resolveTeams(server: FavTeam[], local: FavTeam[], opts: { fresh: boolean; dirty: boolean }): { teams: FavTeam[]; upload: boolean } {
  if (opts.fresh) {
    const teams = mergeTeams(server, local)
    return { teams, upload: JSON.stringify(teams) !== JSON.stringify(server) }
  }
  if (opts.dirty) return { teams: local, upload: true }
  if (!server.length && local.length) return { teams: local, upload: true }
  return { teams: server, upload: false }
}
/** This device's legs first (what the user is building now), then the account's, up to the slip limit */
export const mergeSlip = (server: SlipLeg[], local: SlipLeg[]) => { const seen = new Set(local.map(l => l.k)); return [...local, ...server.filter(l => !seen.has(l.k))].slice(0, SLIP_MAX) }
export const mergePrefs = (server: LocalPrefs | null, local: LocalPrefs): LocalPrefs => {
  if (!server) return local
  const g = new Map([...server.games, ...local.games].map(x => [`${x.sport}:${x.id}`, x]))
  return { ...server, games: [...g.values()].slice(-60) }
}

let applying = false
const current: Record<Kind, () => unknown> = { teams: () => favList(), slip: () => slip.get(), alerts: () => getPrefs() }
const last: Partial<Record<Kind, string>> = {}
const timers: Partial<Record<Kind, ReturnType<typeof setTimeout>>> = {}

async function send(k: Kind) {
  if (!token()) return
  const v = current[k]()
  const s = JSON.stringify(v)
  setSync('syncing')
  try {
    await api(`/me/${k}`, { method: 'PUT', body: k === 'teams' ? { teams: v } : k === 'slip' ? { slip: v } : { prefs: v } })
    last[k] = s
    const d = dirty(); d.delete(k); setDirty(d)
    setSync(dirty().size ? 'syncing' : 'synced')
  } catch { setSync('offline') }
}
function changed(k: Kind) {
  if (applying || !token()) return
  const s = JSON.stringify(current[k]())
  if (s === last[k]) return
  const d = dirty(); d.add(k); setDirty(d)
  clearTimeout(timers[k]); timers[k] = setTimeout(() => send(k), 1200)
}
function apply(teams: FavTeam[], sl: SlipLeg[], prefs: LocalPrefs | null) {
  applying = true
  try {
    if (JSON.stringify(teams) !== JSON.stringify(favList())) replaceFavs(teams)
    if (JSON.stringify(sl) !== JSON.stringify(slip.get())) slip.replace(sl)
    if (prefs && JSON.stringify(prefs) !== JSON.stringify(getPrefs())) replacePrefs(prefs)
  } finally { applying = false }
  last.teams = JSON.stringify(favList()); last.slip = JSON.stringify(slip.get()); last.alerts = JSON.stringify(getPrefs())
}

let inflight: Promise<void> | null = null
let wantFresh = false
/** Pull the account and reconcile. `fresh`: just signed in on this device. Concurrent pulls wait and inherit freshness. */
export async function pull(fresh: boolean) {
  if (!token()) return
  if (fresh) wantFresh = true
  if (inflight) return inflight
  inflight = (async () => {
    try {
      do {
        const f = wantFresh; wantFresh = false
        await pullOnce(f)
      } while (wantFresh && token())
    } finally { inflight = null }
  })()
  return inflight
}

async function pullOnce(fresh: boolean) {
  setSync('syncing')
  let d: { teams: unknown; slip: unknown; alerts: unknown }
  try { d = await api('/me/data') } catch { setSync('offline'); return }
  const sTeams = validTeams(d.teams), sSlip = validSlip(d.slip), sPrefs = validPrefs(d.alerts)
  const pend = dirty()
  if (fresh) {
    const teams = resolveTeams(sTeams, favList(), { fresh: true, dirty: pend.has('teams') })
    apply(teams.teams, mergeSlip(sSlip, slip.get()), mergePrefs(sPrefs, getPrefs()))
    const need: Kind[] = []
    if (teams.upload) need.push('teams')
    if (d.slip == null || JSON.stringify(slip.get()) !== JSON.stringify(sSlip)) need.push('slip')
    if (!sPrefs || JSON.stringify(getPrefs()) !== JSON.stringify(sPrefs)) need.push('alerts')
    setDirty(new Set(need))
    await Promise.all(need.map(send))
  } else {
    const teams = resolveTeams(sTeams, favList(), { fresh: false, dirty: pend.has('teams') })
    apply(teams.teams, pend.has('slip') || d.slip == null ? slip.get() : sSlip, pend.has('alerts') || !sPrefs ? getPrefs() : sPrefs)
    const need = new Set<Kind>(pend)
    if (teams.upload) need.add('teams')
    if (d.slip == null) need.add('slip')
    if (!sPrefs) need.add('alerts')
    setDirty(need)
    await Promise.all([...need].map(send))
  }
  if (!dirty().size) setSync('synced')
}

let started = false
export function startSync() {
  if (started) return
  started = true
  last.teams = JSON.stringify(favList()); last.slip = JSON.stringify(slip.get()); last.alerts = JSON.stringify(getPrefs())
  onFavsChange(() => changed('teams'))
  slip.subscribe(() => changed('slip'))
  onPushChange(() => changed('alerts'))
  onSignedIn(fresh => { pull(fresh) })
  onAccount(() => { if (!getAccount().user) { setDirty(new Set()); for (const k of Object.keys(last) as Kind[]) delete last[k] } })
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && token()) pull(false) })
  if (token()) { refreshMe(); pull(takeFreshSignIn()) }
}
