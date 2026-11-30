import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { favList } from '../hub/favorites'
import { confirmReset, openAccount, requestReset, signIn, signInGoogle, signUp, type AuthConfig } from './session'
import { LegalNote } from './LegalLinks'

export const Field = ({ label, ...p }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) => (
  <label className="block">
    <span className="mb-1 block text-[12.5px] font-semibold text-soft">{label}</span>
    <input {...p} className="field w-full !min-h-[46px] !rounded-[12px] !px-3.5 !text-[16px]" />
  </label>
)
export const Err = ({ msg }: { msg: string }) => msg ? <p role="alert" className="rounded-[10px] bg-[#ff4d4d]/10 px-3 py-2 text-[13px] font-medium text-[#ff8a8a]" data-testid="account-error">{msg}</p> : null
export const Primary = ({ busy, children }: { busy: boolean; children: ReactNode }) => (
  <button type="submit" disabled={busy} className="btn btn-brand w-full !min-h-[48px] !rounded-full !text-[15px] !font-bold" data-testid="account-submit">{busy ? 'One sec…' : children}</button>
)
const Perks = () => (
  <ul className="mb-4 grid gap-1.5 text-[13px] text-soft">
    {['Your starred teams on every device', 'Your slip and alert settings saved', 'Free. Everything still works signed out'].map(x => (
      <li key={x} className="flex items-center gap-2"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0090e8" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12.5 10 17 19 7" /></svg>{x}</li>
    ))}
  </ul>
)

/** Google Identity Services button. Loads Google's script only when a client id is set and this is on screen. */
export function GoogleButton({ clientId, onError }: { clientId: string; onError(m: string): void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    loadGsi().then(() => {
      const g = (window as any).google?.accounts?.id
      if (!live || !g || !ref.current) return
      g.initialize({ client_id: clientId, ux_mode: 'popup', auto_select: false, itp_support: true, callback: (r: { credential?: string }) => {
        if (!r.credential) { onError('Google sign in was cancelled.'); return }
        signInGoogle(r.credential).catch(e => onError((e as Error).message))
      } })
      g.renderButton(ref.current, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'center', width: Math.min(380, ref.current.clientWidth || 340) })
    }, () => live && onError('Could not reach Google. Use email for now.'))
    return () => { live = false }
  }, [clientId]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={ref} className="flex min-h-[44px] w-full justify-center" data-testid="google-button" />
}
let gsi: Promise<void> | null = null
const loadGsi = () => gsi ??= new Promise<void>((res, rej) => {
  if ((window as any).google?.accounts?.id) return res()
  const s = document.createElement('script')
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true
  s.onload = () => res(); s.onerror = () => { gsi = null; rej(new Error('gsi')) }
  document.head.appendChild(s)
})

export function SignForm({ signup, cfg, cfgErr, compact, onSwitch, onForgot }: {
  signup: boolean
  cfg: AuthConfig | null
  cfgErr: boolean
  /** Gate: skip the extra intro copy so the screen fits a phone */
  compact?: boolean
  onSwitch?: () => void
  onForgot?: () => void
}) {
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [name, setName] = useState('')
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const local = favList().length
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { if (signup) await signUp(email, pw, name); else await signIn(email, pw) } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  const switchTo = () => onSwitch ? onSwitch() : openAccount(signup ? 'signin' : 'signup')
  return (
    <div>
      {!compact && (signup ? <Perks /> : <p className="mb-4 text-[13.5px] text-soft">Sign in to sync your teams, slip and alerts.{local ? ` Your ${local} starred team${local === 1 ? '' : 's'} on this device will be added to your account.` : ''}</p>)}
      {signup && compact && <p className="mb-4 text-[13.5px] text-soft">Free. Your teams, slip and alerts sync to every device you sign in on.</p>}
      {cfg?.google && <><GoogleButton clientId={cfg.googleClientId} onError={setErr} /><div className="my-4 flex items-center gap-3 text-[12px] font-semibold text-mute"><span className="h-px flex-1 bg-white/[.08]" />or with email<span className="h-px flex-1 bg-white/[.08]" /></div></>}
      {cfgErr && <p className="mb-3 text-[12.5px] text-mute">Could not reach the account server. Check your connection.</p>}
      <form onSubmit={submit} className="space-y-3" data-testid={signup ? 'signup-form' : 'signin-form'}>
        {signup && <Field label="Name (optional)" autoComplete="name" value={name} onChange={e => setName(e.target.value)} maxLength={60} data-testid="account-name" />}
        <Field label="Email" type="email" inputMode="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} data-testid="account-email" />
        <Field label="Password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} required minLength={signup ? 8 : 1} value={pw} onChange={e => setPw(e.target.value)} data-testid="account-password" />
        {signup && <p className="-mt-1 text-[12px] text-mute">At least 8 characters.</p>}
        <Err msg={err} />
        <Primary busy={busy}>{signup ? 'Create account' : 'Sign in'}</Primary>
      </form>
      <div className="mt-4 flex items-center justify-between text-[13.5px]">
        <button type="button" className="font-semibold text-brand" onClick={switchTo} data-testid="account-switch">{signup ? 'Have an account? Sign in' : 'New here? Create an account'}</button>
        {!signup && <button type="button" className="text-mute hover:text-bone" onClick={() => onForgot ? onForgot() : openAccount('forgot')}>Forgot password?</button>}
      </div>
      <LegalNote signup={signup} />
    </div>
  )
}

export function Forgot({ cfg, onBack }: { cfg: AuthConfig | null; onBack?: () => void }) {
  const [email, setEmail] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [done, setDone] = useState(false)
  const back = () => onBack ? onBack() : openAccount('signin')
  if (cfg && !cfg.reset) return (
    <div className="space-y-3 text-[14px] text-soft" data-testid="reset-off">
      <p>Password reset by email is not switched on yet. If you signed up with Google, use Continue with Google instead.</p>
      <button type="button" className="btn w-full !min-h-[46px] !rounded-full" onClick={back}>Back to sign in</button>
    </div>
  )
  if (done) return <div className="space-y-3 text-[14px] text-soft"><p>If that email has an account, a reset link is on its way. It works for 30 minutes.</p><button type="button" className="btn w-full !min-h-[46px] !rounded-full" onClick={back}>Back to sign in</button></div>
  return (
    <form className="space-y-3" onSubmit={async e => { e.preventDefault(); setErr(''); setBusy(true); try { await requestReset(email); setDone(true) } catch (x) { setErr((x as Error).message) } finally { setBusy(false) } }}>
      <p className="text-[13.5px] text-soft">Enter your email and we will send a link to set a new password.</p>
      <Field label="Email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
      <Err msg={err} />
      <Primary busy={busy}>Send reset link</Primary>
      <button type="button" className="w-full text-center text-[13.5px] font-semibold text-brand" onClick={back}>Back to sign in</button>
    </form>
  )
}

export function Reset({ tok }: { tok: string }) {
  const [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  return (
    <form className="space-y-3" onSubmit={async e => { e.preventDefault(); setErr(''); setBusy(true); try { const { confirmReset } = await import('./session'); await confirmReset(tok, pw) } catch (x) { setErr((x as Error).message) } finally { setBusy(false) } }}>
      <Field label="New password" type="password" autoComplete="new-password" required minLength={8} value={pw} onChange={e => setPw(e.target.value)} />
      <p className="-mt-1 text-[12px] text-mute">At least 8 characters. Other devices will be signed out.</p>
      <Err msg={err} />
      <Primary busy={busy}>Save and sign in</Primary>
    </form>
  )
}
