import { Avatar } from './Avatar'
import { openAccount, openGate, useAccount } from './session'

/** Top of More: sign in prompt when signed out, profile row when signed in */
export function AccountCard() {
  const a = useAccount(), u = a.user
  if (!u) return (
    <section className="glass relative overflow-hidden rounded-2xl p-4" data-testid="account-card" data-signed="0">
      <div aria-hidden className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full bg-brand/20 blur-3xl" />
      <div className="relative">
        <div className="display-sm text-[18px]">Save your teams everywhere</div>
        <p className="mt-1 text-[13px] leading-snug text-mute">Make a free account to sync starred teams, your slip and alert settings across your phone and computer.</p>
        <div className="mt-3 flex gap-2">
          <button type="button" className="btn btn-brand flex-1 !min-h-[44px] !rounded-full !font-bold" onClick={() => openGate('signup')} data-testid="account-signup">Create account</button>
          <button type="button" className="btn flex-1 !min-h-[44px] !rounded-full" onClick={() => openGate('signin')} data-testid="account-signin">Sign in</button>
        </div>
      </div>
    </section>
  )
  return (
    <button type="button" onClick={() => openAccount('account')} className="glass flex w-full items-center gap-3 rounded-2xl p-3.5 text-left" data-testid="account-card" data-signed="1">
      <Avatar user={u} size={42} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-bold text-bone">{u.name || u.email.split('@')[0]}</div>
        <div className="truncate text-[12.5px] text-mute">{a.sync === 'offline' ? 'Offline. Will sync when back' : 'Teams, slip and alerts synced'}</div>
      </div>
      <span className="text-mute">›</span>
    </button>
  )
}

/** Desktop sidebar row */
export function AccountSideRow() {
  const { user: u } = useAccount()
  return (
    <button type="button" onClick={() => u ? openAccount('account') : openGate('signin')} className="mt-4 flex min-h-[44px] w-full items-center gap-2.5 rounded-[10px] px-3 text-left text-[13.5px] font-semibold text-soft hover:bg-white/[.04] hover:text-bone" data-testid="side-account">
      {u ? <Avatar user={u} size={26} /> : <span className="grid h-[26px] w-[26px] place-items-center rounded-full bg-white/[.07] text-mute"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg></span>}
      <span className="min-w-0 truncate">{u ? (u.name || u.email) : 'Sign in'}</span>
    </button>
  )
}
