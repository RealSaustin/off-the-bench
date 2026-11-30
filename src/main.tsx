import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, Navigate, useLocation } from 'react-router-dom'
import { setHoops } from './league'
import './index.css'
import { CFB_CFG, NFL_CFG, setFb } from './nfl/sportCfg'
import { startStackTables } from './lib/stackTables'
import LiveWatchers from './components/LiveWatchers'
import { GlassDefs } from './components/glass'
import { LogoSport, Mascot, Spinner } from './ui'
import './hub/InstallHint'
import AccountHost from './account/AccountHost'

const HubApp = lazy(() => import('./hub/HubApp'))
const NbaBoot = lazy(() => import('./nbaBoot'))
const NflBoot = lazy(() => import('./nflBoot'))
const bootFallback = <div className="grid min-h-screen place-items-center"><div className="flex flex-col items-center gap-4 text-soft"><Mascot size={72} eager className="animate-pulse" /><span className="flex items-center gap-3"><Spinner />Loading</span></div></div>

const HUB = (p: string) => p === '/' || p === '' || p === '/scores' || p.startsWith('/scores/') || p === '/live' || p.startsWith('/live/') || p === '/feed' || p === '/more' || p === '/standings' || /^\/(team|player)\/(nba|cbb|nfl|cfb)\//.test(p)
/** Links shared before the hub existed had the NBA at the root: #/game/123, #/research/456 */
const OLD_NBA = /^\/(game|research|model|about)(\/|$)/

/** Home (all sports, live scores, feed) lives at /, the NBA at /nba, men's college basketball at /cbb, NFL at /nfl and FBS college football at /cfb.
 *  Only the sport on screen loads its data and runs its sims; the hub loads none. */
function Root() {
  const loc = useLocation()
  const path = loc.pathname
  if (OLD_NBA.test(path)) return <Navigate to={`/nba${path}${loc.search}`} replace />
  // Set sport flags before the lazy store mounts: data paths, ESPN URLs, team lookups and the sim rules all follow them.
  if (path.startsWith('/nfl')) setFb(NFL_CFG)
  else if (path.startsWith('/cfb')) setFb(CFB_CFG)
  else if (path === '/cbb' || path.startsWith('/cbb/')) setHoops('CBB')
  else if (path === '/nba' || path.startsWith('/nba/')) setHoops('NBA')
  const inner = HUB(path) ? <HubApp />
    : path.startsWith('/nfl') ? <LogoSport.Provider value="nfl"><NflBoot key="nfl" /></LogoSport.Provider>
    : path.startsWith('/cfb') ? <LogoSport.Provider value="cfb"><NflBoot key="cfb" /></LogoSport.Provider>
    : (path === '/cbb' || path.startsWith('/cbb/')) ? <LogoSport.Provider value="cbb"><NbaBoot cbb /></LogoSport.Provider>
    : <LogoSport.Provider value="nba"><NbaBoot cbb={false} /></LogoSport.Provider>
  return <Suspense fallback={bootFallback}>{inner}</Suspense>
}

startStackTables()

// Installable app: the service worker caches the app shell (built site only, relative to wherever it is hosted)
if (import.meta.env.PROD && 'serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {}) })
// A tapped game alert when the app is already open: the worker asks the page to go to that game
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { const u = e.data?.type === 'otb-open' && typeof e.data.url === 'string' ? new URL(e.data.url, location.href) : null; if (u && u.origin === location.origin) location.href = u.href })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Route changes commit right away instead of in a background transition: a busy page (sims landing, live polls) can never hold the
        old page on screen after a tab tap. Nothing here suspends, so there is no loading state to keep. */}
    <HashRouter useTransitions={false}>
      <Root />
      <LiveWatchers />
      <AccountHost />
      <GlassDefs />
    </HashRouter>
  </StrictMode>,
)
