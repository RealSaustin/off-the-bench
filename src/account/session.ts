import { useSyncExternalStore } from 'react'
import { GUEST_KEY, shouldShowGate } from './gate'

/** Accounts (otb-auth Worker). The app works fully signed out; signing in only syncs starred teams, the slip and alert settings.
 *  The session is a random bearer token kept on this device (the Worker stores only its hash). No password or secret is ever kept here. */
export const AUTH_API: string = ((import.meta.env.VITE_AUTH_API as string | undefined) ?? 'https://otb-auth.offthebench.workers.dev').replace(/\/+$/, '')

export interface User { id: string; email: string; name: string; avatar: string; hasPassword: boolean; google: boolean; createdAt: number }
export interface AuthConfig { email: boolean; google: boolean; googleClientId: string; reset: boolean }
export type SyncState = 'idle' | 'syncing' | 'synced' | 'offline'
export type SheetMode = 'signin' | 'signup' | 'forgot' | 'reset' | 'account'
export type GateMode = 'signin' | 'signup' | 'forgot'
interface Snap { user: User | null; sync: SyncState; syncedAt: number; sheet: SheetMode | null; resetToken: string; gate: boolean; gateMode: GateMode }

const KEY = 'otb:account:v1'
/** Set on acceptSession so startSync, which often mounts after the sign-in event, still treats this as a first merge. */
const FRESH = 'otb:account:fresh:v1'
const ls = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k: string, v: string | null) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* private mode */ } } }
function readSaved(): { token: string; user: User } | null {
  try { const v = JSON.parse(ls.get(KEY) || 'null'); return v && typeof v.token === 'string' && v.user?.id ? v : null } catch { return null }
}
export const isGuest = () => ls.get(GUEST_KEY) === '1'
function initialGate(): boolean {
  if (typeof window === 'undefined') return false
  return shouldShowGate({ user: !!readSaved()?.user, guest: isGuest(), hash: window.location.hash || '', pathname: window.location.pathname, search: window.location.search })
}
function applyGateClass(show: boolean) {
  if (typeof document === 'undefined') return
  const de = document.documentElement
  if (show) de.classList.add('otb-gate-on')
  else de.classList.remove('otb-gate-on', 'otb-gate-ready')
}
/** Called after the welcome screen is in the DOM so the pre-React cover can drop in the same frame. */
export function markGateReady() {
  if (typeof document === 'undefined') return
  if (document.documentElement.classList.contains('otb-gate-on')) document.documentElement.classList.add('otb-gate-ready')
}
let snap: Snap = { user: typeof window === 'undefined' ? null : readSaved()?.user ?? null, sync: 'idle', syncedAt: 0, sheet: null, resetToken: '', gate: typeof window === 'undefined' ? false : initialGate(), gateMode: 'signin' }
if (typeof document !== 'undefined' && snap.gate) applyGateClass(true)
const subs = new Set<() => void>()
const set = (p: Partial<Snap>) => { snap = { ...snap, ...p }; subs.forEach(f => f()) }
export const getAccount = () => snap
export const token = () => readSaved()?.token ?? ''
export const useAccount = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, () => snap, () => snap)
export const onAccount = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const openAccount = (sheet: SheetMode = snap.user ? 'account' : 'signin', resetToken = '') => set({ sheet, resetToken })
export const closeAccount = () => set({ sheet: null, resetToken: '' })
export const setSync = (sync: SyncState) => set({ sync, ...(sync === 'synced' ? { syncedAt: Date.now() } : {}) })
if (typeof window !== 'undefined') window.addEventListener('storage', e => { if (e.key === KEY) set({ user: readSaved()?.user ?? null }) })

export class ApiError extends Error { constructor(public status: number, public code: string, msg: string) { super(msg) } }
export async function api<T = any>(path: string, init: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const t = token()
  let r: Response
  try {
    r = await fetch(AUTH_API + path, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.auth !== false && t ? { Authorization: `Bearer ${t}` } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    })
  } catch { throw new ApiError(0, 'offline', 'No connection. Try again.') }
  const j = await r.json().catch(() => ({}))
  if (!r.ok) {
    if (r.status === 401 && t && init.auth !== false) signedOutLocally()
    throw new ApiError(r.status, j.error ?? 'server', j.message ?? 'Something went wrong. Try again.')
  }
  return j as T
}

let cfg: Promise<AuthConfig> | null = null
export const authConfig = () => cfg ??= api<AuthConfig>('/auth/config', { auth: false }).catch(e => { cfg = null; throw e })

/** Store a new session. `fresh` marks a sign in on this device, so local favorites are merged into the account once. */
const listeners = new Set<(fresh: boolean) => void>()
export const onSignedIn = (f: (fresh: boolean) => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export function acceptSession(t: string, user: User) {
  ls.set(KEY, JSON.stringify({ token: t, user }))
  ls.set(GUEST_KEY, null)
  ls.set(FRESH, '1')
  set({ user, gate: false })
  applyGateClass(false)
  listeners.forEach(f => f(true))
}
/** True once after a sign-in on this device. startSync consumes it so the first pull merges local favorites even if it missed the event. */
export function takeFreshSignIn() {
  const v = ls.get(FRESH) === '1'
  if (v) ls.set(FRESH, null)
  return v
}
export function updateUser(user: User) { const s = readSaved(); if (s) { ls.set(KEY, JSON.stringify({ ...s, user })); set({ user }) } }
function signedOutLocally() {
  ls.set(KEY, null)
  ls.set(GUEST_KEY, null)
  ls.set(FRESH, null)
  set({ user: null, sync: 'idle', syncedAt: 0, gate: false, gateMode: 'signin', sheet: null })
  applyGateClass(false)
}
/** Guest path: remember on this device so the welcome screen does not return until an explicit sign-out. */
export function continueAsGuest() {
  ls.set(GUEST_KEY, '1')
  set({ gate: false })
  applyGateClass(false)
}
/** Re-open the welcome screen (from More). Does not clear the guest flag, so a later launch still skips it. */
export function openGate(mode: GateMode = 'signin') {
  set({ gate: true, gateMode: mode, sheet: null })
  applyGateClass(true)
}


type AuthRes = { token: string; user: User }
export const signUp = async (email: string, password: string, name: string) => { const r = await api<AuthRes>('/auth/signup', { body: { email, password, name }, auth: false }); acceptSession(r.token, r.user); return r.user }
export const signIn = async (email: string, password: string) => { const r = await api<AuthRes>('/auth/login', { body: { email, password }, auth: false }); acceptSession(r.token, r.user); return r.user }
export const signInGoogle = async (credential: string) => { const r = await api<AuthRes>('/auth/google', { body: { credential }, auth: false }); acceptSession(r.token, r.user); return r.user }
export const requestReset = (email: string) => api('/auth/reset/request', { body: { email }, auth: false })
export const confirmReset = async (resetToken: string, password: string) => { const r = await api<AuthRes>('/auth/reset/confirm', { body: { token: resetToken, password }, auth: false }); acceptSession(r.token, r.user); return r.user }
export const changePassword = async (current: string, password: string) => { const r = await api<{ user: User }>('/auth/password', { body: { current, password } }); updateUser(r.user) }
/** Signing out keeps everything on this device as it is; it only stops syncing */
export async function signOut() { await api('/auth/logout', { body: {} }).catch(() => null); signedOutLocally() }
export async function deleteAccount() { await api('/me', { method: 'DELETE', body: { confirm: 'DELETE' } }); signedOutLocally() }
/** Refresh the profile at startup (a revoked session signs this device out) */
export async function refreshMe() { if (!token()) return; try { const r = await api<{ user: User }>('/auth/me'); updateUser(r.user) } catch { /* offline: keep the saved profile */ } }
