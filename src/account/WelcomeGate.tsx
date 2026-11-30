import { useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { asset, Mascot } from '../ui'
import { Forgot, SignForm } from './AuthForms'
import { authConfig, continueAsGuest, markGateReady, useAccount, type AuthConfig, type GateMode } from './session'

/** Full-screen welcome / sign-in. Portaled to document.body so html.otb-gate-on can hide #root without hiding this. */
export default function WelcomeGate() {
  const a = useAccount()
  const [mode, setMode] = useState<GateMode>(a.gateMode)
  const [cfg, setCfg] = useState<AuthConfig | null>(null)
  const [cfgErr, setCfgErr] = useState(false)
  useLayoutEffect(() => { markGateReady() }, [])
  // Config is optional: the email form is shown right away, Google appears when this resolves. Offline: no wait.
  useEffect(() => { let live = true; authConfig().then(c => live && setCfg(c), () => live && setCfgErr(true)); return () => { live = false } }, [])
  useEffect(() => { setMode(a.gateMode) }, [a.gateMode])
  const title = mode === 'signup' ? 'Create your account' : mode === 'forgot' ? 'Reset your password' : 'Welcome back'
  return createPortal(
    <div data-otb-gate="1" data-testid="sign-gate" className="fixed inset-0 z-[90] overflow-y-auto overscroll-contain bg-[#0e0e0e]"
      style={{ paddingTop: 'var(--appbar-top, env(safe-area-inset-top, 0px))', paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))' }}>
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(900px_420px_at_85%_-8%,rgba(0,144,232,0.14),transparent_62%)]" />
      <div className="relative flex min-h-full flex-col">
        <div className="mx-auto my-auto w-full max-w-[440px] px-6 py-4 sm:py-8 lg:rounded-[24px] lg:border lg:border-white/[.08] lg:bg-[#151515]/90 lg:px-8 lg:py-8 lg:shadow-[0_24px_64px_-24px_rgba(0,0,0,.8)] lg:backdrop-blur-md">
          <div className="flex flex-col items-center text-center">
            <div className="flex items-center justify-center gap-3 sm:gap-4" data-testid="gate-lockup">
              <Mascot size={56} eager className="drop-shadow-[0_8px_24px_rgba(0,144,232,.4)]" />
              <h1 className="m-0 shrink-0">
                <span className="sr-only">Off the Bench</span>
                <img src={asset('brand/wordmark-480.webp')} srcSet={`${asset('brand/wordmark-480.webp')} 480w, ${asset('brand/wordmark-960.webp')} 960w`} sizes="102px" alt="" width={102} height={56} className="block h-[56px] w-auto select-none" draggable={false} data-testid="gate-wordmark" />
              </h1>
            </div>
            <p className="mt-3 text-[15px] text-soft">{mode === 'signin' ? 'Live scores, sims and props.' : title}</p>
          </div>
          <div className="mt-6">
            {mode === 'forgot'
              ? <Forgot cfg={cfg} onBack={() => setMode('signin')} />
              : <SignForm compact signup={mode === 'signup'} cfg={cfg} cfgErr={cfgErr} onSwitch={() => setMode(mode === 'signup' ? 'signin' : 'signup')} onForgot={() => setMode('forgot')} />}
          </div>
          {mode !== 'forgot' && (
            <div className="mt-8 pb-2 text-center">
              <button type="button" onClick={continueAsGuest} className="text-[13px] font-medium text-mute underline-offset-2 hover:text-soft hover:underline" data-testid="continue-guest">Continue as guest</button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
