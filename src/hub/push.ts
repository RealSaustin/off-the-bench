import { useSyncExternalStore } from 'react'
import type { HubGame, Sport } from './espn'
import { favList, onFavsChange } from './favorites'
import { PUSH_API, VAPID_PUBLIC } from './pushConfig'

/** Push alerts on this device: state, prefs (kept locally, synced to the worker), reminders. No accounts: a random device id. */
export type PushState = 'unconfigured' | 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on'
export type ScoreMode = 'all' | 'close' | 'off'
export interface Reminder { sport: Sport; id: string; start: number; away: string; home: string }
export interface LocalPrefs {
  alerts: { start: boolean; score: ScoreMode; big: boolean; final: boolean; breaks: boolean; news: boolean }
  quiet: { on: boolean; from: string; to: string }
  games: Reminder[]
  sports: Sport[]
}
const K = { dev: 'otb:push:device', prefs: 'otb:push:prefs:v1', on: 'otb:push:on', ep: 'otb:push:endpoint' }
export const DEFAULTS: LocalPrefs = { alerts: { start: true, score: 'close', big: true, final: true, breaks: true, news: true }, quiet: { on: false, from: '23:00', to: '08:00' }, games: [], sports: [] }

const ls = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k: string, v: string | null) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* private mode */ } } }
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

function readPrefs(): LocalPrefs {
  let p: Partial<LocalPrefs> = {}
  try { p = JSON.parse(ls.get(K.prefs) || '{}') || {} } catch { /* fresh */ }
  const cut = Date.now() - 12 * 3600e3
  return { alerts: { ...DEFAULTS.alerts, ...p.alerts }, quiet: { ...DEFAULTS.quiet, ...p.quiet }, games: (p.games ?? []).filter(g => g.start > cut), sports: p.sports ?? [] }
}
function deviceId(): string {
  let id = ls.get(K.dev)
  if (!id) { id = crypto.randomUUID(); ls.set(K.dev, id) }
  return id
}

interface Snapshot { state: PushState; prefs: LocalPrefs; busy: boolean; error: string }
let snap: Snapshot = { state: 'unconfigured', prefs: typeof window === 'undefined' ? DEFAULTS : readPrefs(), busy: false, error: '' }
const subs = new Set<() => void>()
const set = (p: Partial<Snapshot>) => { snap = { ...snap, ...p }; subs.forEach(f => f()) }

function baseState(): PushState {
  if (!PUSH_API) return 'unconfigured'
  if (isIos() && !isStandalone()) return 'needs-install' // iOS 16.4+: Web Push only for Home Screen apps
  if (!supported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  return Notification.permission === 'granted' && ls.get(K.on) === '1' ? 'on' : 'off'
}

const b64uToBytes = (s: string) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)) }
const payload = (p: LocalPrefs) => ({
  v: 1, alerts: p.alerts, quiet: p.quiet, games: p.games, sports: p.sports,
  tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  teams: favList().filter(t => /^\d+$/.test(t.id)).slice(0, 40).map(t => ({ sport: t.sport, id: t.id, abbr: t.abbr })),
})
async function api(path: string, body: object): Promise<Response> {
  return fetch(`${PUSH_API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deviceId: deviceId(), ...body }) })
}
async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.getRegistration() ?? await navigator.serviceWorker.register('./sw.js')
  return navigator.serviceWorker.ready.then(r => r ?? reg)
}
async function subscribeNow(): Promise<void> {
  const reg = await registration()
  const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(VAPID_PUBLIC) })
  const r = await api('/subscribe', { subscription: sub.toJSON(), prefs: payload(snap.prefs) })
  if (!r.ok) throw new Error(`Could not turn on alerts (${r.status})`)
  ls.set(K.on, '1'); ls.set(K.ep, sub.endpoint)
}

/** Ask for permission (only ever from a tap) and subscribe. Returns the new state. */
export async function enablePush(): Promise<PushState> {
  const st = baseState()
  if (st === 'on' || st === 'unconfigured' || st === 'unsupported' || st === 'needs-install') return st
  set({ busy: true, error: '' })
  try {
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (perm !== 'granted') { set({ state: baseState(), busy: false }); return baseState() }
    await subscribeNow()
    set({ state: 'on', busy: false }); return 'on'
  } catch (e) {
    set({ state: baseState(), busy: false, error: (e as Error).message || 'Could not turn on alerts' }); return baseState()
  }
}
export async function disablePush(): Promise<void> {
  set({ busy: true, error: '' })
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    await (await reg?.pushManager.getSubscription())?.unsubscribe()
    await api('/unsubscribe', {}).catch(() => null)
  } finally { ls.set(K.on, null); ls.set(K.ep, null); set({ state: baseState(), busy: false }) }
}
export async function sendTest(): Promise<string> {
  const r = await api('/test', {}).catch(() => null)
  return !r ? 'No connection' : r.ok ? 'Sent. It should pop up in a few seconds.' : r.status === 429 ? 'One test every 30 seconds.' : `Test failed (${r.status})`
}

let timer: ReturnType<typeof setTimeout> | undefined
/** Push prefs to the worker shortly after the last change (only while alerts are on) */
function scheduleSync() {
  clearTimeout(timer)
  if (snap.state !== 'on') return
  timer = setTimeout(async () => {
    const r = await api('/prefs', { prefs: payload(snap.prefs) }).catch(() => null)
    if (r?.status === 404) subscribeNow().catch(() => null) // the worker dropped us (expired endpoint): re-register
  }, 800)
}
export function updatePrefs(f: (p: LocalPrefs) => LocalPrefs) {
  const prefs = f(snap.prefs)
  ls.set(K.prefs, JSON.stringify(prefs)); set({ prefs }); scheduleSync()
}

/** Account sync: read, watch and replace the alert settings */
export const getPrefs = () => snap.prefs
export const onPushChange = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export function replacePrefs(p: LocalPrefs) { updatePrefs(() => p) }

export const isReminded = (g: Pick<HubGame, 'sport' | 'id'>) => snap.prefs.games.some(x => x.sport === g.sport && x.id === g.id)
export function toggleReminder(g: HubGame, on = !isReminded(g)) {
  updatePrefs(p => ({ ...p, games: on ? [...p.games.filter(x => !(x.sport === g.sport && x.id === g.id)), { sport: g.sport, id: g.id, start: Date.parse(g.start), away: g.away.abbr, home: g.home.abbr }].slice(-60) : p.games.filter(x => !(x.sport === g.sport && x.id === g.id)) }))
}

/** Re-check state at startup and when the app comes back to the front (permission may change in Settings) */
async function refresh() {
  let st = baseState()
  if (st === 'on') {
    try {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()
      if (!sub) { ls.set(K.on, null); st = 'off' }
      else if (sub.endpoint !== ls.get(K.ep)) await subscribeNow() // browser rotated the endpoint
    } catch { /* keep 'on' */ }
  }
  if (st !== snap.state) set({ state: st })
}
if (typeof window !== 'undefined') {
  snap = { ...snap, state: baseState() }
  refresh()
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh() })
  onFavsChange(scheduleSync)
}

export function usePush(): Snapshot {
  return useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, () => snap, () => snap)
}
