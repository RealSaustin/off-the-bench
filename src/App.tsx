import { isCbb } from './league'
import { lp, hoops } from './league'
import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useStore } from './store'
import { Mascot, Spinner } from './ui'
import SimSportTabs from './components/SimSportTabs'
import { AppHeader, BottomTabs, Footer, MAIN, rememberSport } from './hub/Chrome'
import { OverrideBanner } from './components/Availability'
import { ResearchLanding, ResearchPlayerPage } from './pages/Research'
const SlipDock = lazy(() => import('./props/SlipDock'))

const Slate = lazy(() => import('./pages/Slate'))
const GamePage = lazy(() => import('./pages/Game'))
const ModelReport = lazy(() => import('./pages/ModelReport'))
const About = lazy(() => import('./pages/About'))
const pageFallback = <div className="grid min-h-[100svh] place-items-start justify-center py-24"><div className="flex items-center gap-3 text-soft"><Spinner />Loading</div></div>


export default function App() {
  const s = useStore()
  const built = s.meta?.builtAt ?? s.bundle?.builtAt
  const loc = useLocation()
  useEffect(() => { rememberSport(hoops() === 'CBB' ? 'cbb' : 'nba') }, [])
  return (
    <div className="with-side flex min-h-screen flex-col">
      <AppHeader right={<>
        
        {built && <span title="When the daily data build last ran" className="hidden sm:inline">Data built {new Date(built).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}</span>}
        {built && s.phase !== 'sim' && <span title="When the daily data build last ran" className="text-right leading-tight sm:hidden">Data built<br />{new Date(built).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>}
      </>}><OverrideBanner /></AppHeader>
      <main key={loc.pathname.split('/').slice(0, 3).join('/')} className={MAIN}>
        <SimSportTabs />
        {s.phase === 'error' ? (
          <div className="panel p-6"><div className="display text-[28px] text-bad">Could not load the slate</div><p className="mt-2 text-soft">{s.error}</p><button className="btn btn-brand mt-4" onClick={s.reload}>Try again</button></div>
        ) : s.phase === 'init' ? (
          <div className="grid min-h-[100svh] place-items-start justify-center py-24"><div className="flex flex-col items-center gap-4 text-soft"><Mascot size={72} eager className="animate-pulse" /><span className="flex items-center gap-3"><Spinner />Loading today's slate</span></div></div>
        ) : (
          <Suspense fallback={pageFallback}>
          <Routes>
            <Route path="/" element={<Slate />} />
            <Route path="/game/:id" element={<GamePage />} />
            <Route path="/game/:id/:tab" element={<GamePage />} />
            <Route path="/research" element={<ResearchLanding />} />
            <Route path="/props" element={<Navigate to={lp('/research')} replace />} />
            <Route path="/research/:playerId" element={<ResearchPlayerPage />} />
            <Route path="/model" element={<ModelReport />} />
            <Route path="/about" element={<About />} />
            <Route path="*" element={<Navigate to={lp('/')} replace />} />
          </Routes>
          </Suspense>
        )}
      </main>
      <Footer>
        {isCbb() ? <>Off the Bench is an NBA and men's college basketball simulation and research tool. The college side plays 40 minute games with college rules (two halves, 30 second clock, five fouls, bonus and double bonus).</> : 'Off the Bench is an NBA simulation and research tool.'} Probabilities and fair odds are model estimates, not betting advice. Stats, injuries, lineups and the DraftKings lines shown are read live in your browser. Not affiliated with the NBA or any sportsbook. Must be 21+ where betting is legal.
        {built && <span className="mt-1.5 block lg:hidden" data-testid="built-stamp">Data built {new Date(built).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}</span>}
      </Footer>
      <Suspense fallback={null}><SlipDock /></Suspense>
      <BottomTabs />
    </div>
  )
}
