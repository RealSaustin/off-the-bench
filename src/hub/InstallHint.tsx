import { useEffect, useState } from 'react'

/** Chrome's install prompt fires early, often before More is open, so it is caught once at startup */
type BIP = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferred: BIP | null = null
const subs = new Set<() => void>()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as BIP; subs.forEach(f => f()) })
  window.addEventListener('appinstalled', () => { deferred = null; subs.forEach(f => f()) })
}
const KEY = 'otb:install-hint-hidden'
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true
const ios = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const ShareIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Share" className="mx-0.5 inline -translate-y-px"><path d="M12 3v12M8 7l4-4 4 4M5 11v8a2 2 0 002 2h10a2 2 0 002-2v-8" /></svg>

/** A quiet card in More: Install on Android and desktop Chrome, Share then Add to Home Screen on iPhone */
export function InstallHint() {
  const [, bump] = useState(0)
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(KEY) === '1' } catch { return false } })
  useEffect(() => { const f = () => bump(n => n + 1); subs.add(f); return () => { subs.delete(f) } }, [])
  if (hidden || standalone()) return null
  const hide = () => { setHidden(true); try { localStorage.setItem(KEY, '1') } catch { /* ignore */ } }
  const isIos = ios()
  return (
    <section className="flex items-start gap-3 rounded-2xl border border-white/[.06] bg-white/[.025] p-3.5" data-testid="install-hint">
      <img src="./brand/apple-touch-icon-180.png" alt="" width={36} height={36} className="shrink-0 rounded-[9px]" />
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold text-bone">Add Off the Bench to your Home Screen</div>
        <div className="mt-0.5 text-[12.5px] leading-snug text-mute">
          {isIos ? <>In Safari, tap <ShareIcon /> Share, then <span className="font-semibold text-soft">Add to Home Screen</span>.</>
            : deferred ? <>Opens full screen like an app, with the app shell saved for quick starts.</>
            : <>Open your browser menu and choose <span className="font-semibold text-soft">Install app</span> or <span className="font-semibold text-soft">Add to Home Screen</span>.</>}
        </div>
        {!isIos && deferred && <button type="button" data-testid="install-btn" onClick={async () => { const d = deferred; if (!d) return; await d.prompt(); await d.userChoice.catch(() => null); deferred = null; bump(n => n + 1) }} className="mt-2 rounded-full bg-brand px-3.5 py-1.5 text-[12.5px] font-bold text-black">Install</button>}
      </div>
      <button type="button" onClick={hide} aria-label="Hide" className="-m-1 p-1 text-mute hover:text-soft">✕</button>
    </section>
  )
}
