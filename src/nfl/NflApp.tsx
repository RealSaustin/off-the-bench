import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useNfl } from './store'
import { Spinner } from '../ui'
import SimSportTabs from '../components/SimSportTabs'
import { AppHeader, BottomTabs, Footer, MAIN, rememberSport } from '../hub/Chrome'
import Research from './pages/Research'
import { fb } from './sportCfg'
const SlipDock = lazy(() => import('../props/SlipDock'))

const Slate = lazy(() => import('./pages/Slate'))
const GamePage = lazy(() => import('./pages/Game'))
const Report = lazy(() => import('./pages/Report'))
const About = lazy(() => import('./pages/About'))
const CfbAbout = lazy(() => import('../cfb/About'))
const CfbReport = lazy(() => import('../cfb/Report'))
const pageFallback = <div className="grid place-items-center py-24"><div className="flex items-center gap-3 text-soft"><Spinner />Loading</div></div>


export default function NflApp() {
  const s = useNfl()
  const built = s.meta?.builtAt ?? s.slate?.builtAt
  const loc = useLocation()
  const cfg = fb()
  const base = `/${cfg.sport}`
  useEffect(() => { rememberSport(cfg.sport) }, [cfg.sport])
  return (
    <div className="with-side flex min-h-screen flex-col">
      <AppHeader right={<>
        
        {built && <span className="hidden sm:inline">Data built {new Date(built).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}</span>}
        {built && s.phase !== 'sim' && <span className="text-right leading-tight sm:hidden">Data built<br />{new Date(built).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>}
      </>} />
      <main key={loc.pathname.split('/').slice(0, 3).join('/')} className={MAIN}>
        <SimSportTabs />
        <Suspense fallback={pageFallback}>
        {s.phase === 'error' ? (
          <div className="panel p-6"><div className="display text-[28px] text-bad">Could not load the {cfg.label} slate</div><p className="mt-2 text-soft">{s.error}</p><button className="btn btn-brand mt-4" onClick={s.reload}>Try again</button></div>
        ) : s.phase === 'init' ? (
          <div className="grid place-items-center py-24"><div className="flex items-center gap-3 text-soft"><Spinner />Loading the {cfg.label} slate</div></div>
        ) : (
          <Routes>
            <Route path={base} element={<Slate />} />
            <Route path={`${base}/game/:id`} element={<GamePage />} />
            <Route path={`${base}/game/:id/:tab`} element={<GamePage />} />
            <Route path={`${base}/research`} element={<Research />} />
            <Route path={`${base}/props`} element={<Navigate to={`${base}/research`} replace />} />
            <Route path={`${base}/research/:playerId`} element={<Research />} />
            <Route path={`${base}/model`} element={cfg.sport === 'cfb' ? <CfbReport /> : <Report />} />
            <Route path={`${base}/about`} element={cfg.sport === 'cfb' ? <CfbAbout /> : <About />} />
            <Route path="*" element={<Navigate to={base} replace />} />
          </Routes>
        )}
        </Suspense>
      </main>
      <Footer>
        {cfg.footer}
        {built && <span className="mt-1.5 block lg:hidden" data-testid="built-stamp">Data built {new Date(built).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}</span>}
      </Footer>
      <Suspense fallback={null}><SlipDock /></Suspense>
      <BottomTabs />
    </div>
  )
}
