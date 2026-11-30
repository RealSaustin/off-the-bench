import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { authConfig, changePassword, closeAccount, deleteAccount, openAccount, signOut, useAccount, type AuthConfig, type SheetMode } from './session'
import { startSync } from './sync'
import { Avatar } from './Avatar'
import { favList } from '../hub/favorites'
import { Err, Field, Forgot, Primary, Reset, SignForm } from './AuthForms'

/** Sign in, create account, password reset and the account panel: one sheet (bottom on phones, centered on desktop) */
export default function AccountSheet() {
  const a = useAccount()
  const mode = a.sheet
  const [cfg, setCfg] = useState<AuthConfig | null>(null)
  const [cfgErr, setCfgErr] = useState(false)
  useEffect(() => { startSync() }, [])
  useEffect(() => { if (mode && !cfg) authConfig().then(setCfg, () => setCfgErr(true)) }, [mode, cfg])
  useEffect(() => {
    if (!mode) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') closeAccount() }
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', k)
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = prev }
  }, [mode])
  // Signed in from a sign in form: show the account panel
  useEffect(() => { if (a.user && (mode === 'signin' || mode === 'signup' || mode === 'reset')) openAccount('account') }, [a.user]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!mode) return null
  const title: Record<SheetMode, string> = { signin: 'Sign in', signup: 'Create your account', forgot: 'Reset your password', reset: 'Set a new password', account: 'Your account' }
  return createPortal(
    <div className="sheet-root fixed inset-0 z-[95] flex items-end justify-center sm:items-center" role="presentation">
      <button aria-label="Close" className="sheet-scrim gl-scrim absolute inset-0 bg-black/65" onClick={closeAccount} />
      <div role="dialog" aria-modal="true" aria-label={title[mode]} data-testid="account-sheet" data-mode={mode}
        className="sheet gl-modal relative flex max-h-[92svh] w-full flex-col overflow-y-auto overscroll-contain rounded-t-[22px] border border-white/[.08] bg-[#151515] px-5 pt-3 pb-[max(20px,env(safe-area-inset-bottom))] shadow-[0_-12px_40px_rgba(0,0,0,.55)] sm:max-w-[420px] sm:rounded-[22px] sm:pt-5">
        <div className="mb-2 flex justify-center sm:hidden"><span className="h-1 w-10 rounded-full bg-white/20" /></div>
        <div className="mb-4 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-bold uppercase tracking-[.12em] text-brand">Off the Bench</div>
            <h2 className="text-[22px] font-extrabold leading-tight tracking-[-.01em] text-bone">{title[mode]}</h2>
          </div>
          <button type="button" onClick={closeAccount} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[.07] text-soft hover:bg-white/[.12]">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        {mode === 'account' && a.user ? <AccountPanel /> :
          mode === 'forgot' ? <Forgot cfg={cfg} /> :
          mode === 'reset' ? <Reset tok={a.resetToken} /> :
          <SignForm signup={mode === 'signup'} cfg={cfg} cfgErr={cfgErr} />}
      </div>
    </div>,
    document.body,
  )
}

function AccountPanel() {
  const a = useAccount(), u = a.user!
  const [view, setView] = useState<'main' | 'password' | 'delete'>('main')
  const [cur, setCur] = useState(''), [pw, setPw] = useState(''), [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [note, setNote] = useState('')
  const teams = favList().length
  const status = a.sync === 'syncing' ? 'Syncing…' : a.sync === 'offline' ? 'Offline. Changes will sync when you are back.' : a.syncedAt ? `Synced ${new Date(a.syncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Synced'
  const run = async (f: () => Promise<void>) => { setErr(''); setBusy(true); try { await f() } catch (x) { setErr((x as Error).message) } finally { setBusy(false) } }
  return (
    <div data-testid="account-panel">
      <div className="glass mb-3 flex items-center gap-3 rounded-[16px] p-3.5">
        <Avatar user={u} size={48} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[16px] font-bold text-bone">{u.name || u.email.split('@')[0]}</div>
          <div className="truncate text-[12.5px] text-mute">{u.email}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-soft" data-testid="sync-status"><span className={`h-1.5 w-1.5 rounded-full ${a.sync === 'offline' ? 'bg-[#ffb020]' : 'bg-[#2fd27a]'}`} />{status}</div>
        </div>
      </div>
      <div className="mb-4 grid grid-cols-3 gap-2 text-center">
        {[[String(teams), teams === 1 ? 'Team' : 'Teams'], ['On', 'Slip sync'], ['On', 'Alert sync']].map(([v, l]) => <div key={l} className="rounded-[12px] bg-white/[.04] py-2.5"><div className="text-[17px] font-extrabold text-bone">{v}</div><div className="text-[11.5px] text-mute">{l}</div></div>)}
      </div>
      {note && <p className="mb-3 rounded-[10px] bg-[#2fd27a]/10 px-3 py-2 text-[13px] text-[#7ee2a8]">{note}</p>}
      {view === 'main' && <div className="space-y-2">
        <button type="button" className="btn w-full !min-h-[46px] !justify-start !rounded-[12px]" onClick={() => { setView('password'); setNote('') }}>{u.hasPassword ? 'Change password' : 'Add a password'}</button>
        <button type="button" className="btn w-full !min-h-[46px] !justify-start !rounded-[12px]" onClick={() => run(signOut)} data-testid="sign-out">Sign out</button>
        <p className="px-1 text-[12px] text-mute">Signing out keeps your teams and slip on this device. They stop syncing.</p>
        <button type="button" className="w-full pt-2 text-center text-[13px] font-semibold text-[#ff8a8a]" onClick={() => setView('delete')}>Delete account</button>
      </div>}
      {view === 'password' && <form className="space-y-3" onSubmit={e => { e.preventDefault(); run(async () => { await changePassword(cur, pw); setView('main'); setCur(''); setPw(''); setNote('Password saved. Other devices were signed out.') }) }}>
        {u.hasPassword && <Field label="Current password" type="password" autoComplete="current-password" required value={cur} onChange={e => setCur(e.target.value)} />}
        <Field label="New password" type="password" autoComplete="new-password" required minLength={8} value={pw} onChange={e => setPw(e.target.value)} />
        <Err msg={err} />
        <Primary busy={busy}>Save password</Primary>
        <button type="button" className="w-full text-center text-[13.5px] text-mute" onClick={() => setView('main')}>Cancel</button>
      </form>}
      {view === 'delete' && <form className="space-y-3" onSubmit={e => { e.preventDefault(); run(async () => { await deleteAccount(); closeAccount() }) }}>
        <p className="text-[13.5px] text-soft">This deletes your account and everything saved to it. Teams and slips on this device stay. Type DELETE to confirm.</p>
        <Field label="Type DELETE" value={confirm} onChange={e => setConfirm(e.target.value)} autoCapitalize="characters" />
        <Err msg={err} />
        <button type="submit" disabled={busy || confirm !== 'DELETE'} className="btn w-full !min-h-[48px] !rounded-full !border-[#ff4d4d]/40 !bg-[#ff4d4d]/15 !font-bold !text-[#ff8a8a]">Delete my account</button>
        <button type="button" className="w-full text-center text-[13.5px] text-mute" onClick={() => setView('main')}>Cancel</button>
      </form>}
      {view === 'main' && err && <div className="mt-2"><Err msg={err} /></div>}
    </div>
  )
}
