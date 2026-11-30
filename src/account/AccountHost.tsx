import { lazy, Suspense, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { openAccount, token, useAccount } from './session'
import WelcomeGate from './WelcomeGate'

const AccountSheet = lazy(() => import('./AccountSheet'))

/** Mounted once at the root: the welcome gate (eager, so the first paint cannot flash the app),
 *  sync when signed in, and the account sheet for a reset link (#/more?reset=…). */
export default function AccountHost() {
  const a = useAccount()
  const loc = useLocation(), nav = useNavigate()
  useEffect(() => { if (token()) import('./sync').then(m => m.startSync()) }, [a.user?.id])
  useEffect(() => {
    const q = new URLSearchParams(loc.search), t = q.get('reset')
    if (!t) return
    q.delete('reset')
    nav({ pathname: loc.pathname, search: q.toString() ? `?${q}` : '' }, { replace: true })
    openAccount('reset', t)
  }, [loc.search]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {a.gate && !a.user && <WelcomeGate />}
      {a.sheet ? <Suspense fallback={null}><AccountSheet /></Suspense> : null}
    </>
  )
}
