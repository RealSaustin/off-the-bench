import { Suspense } from 'react'
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { AppHeader, BottomTabs, Footer, MAIN } from './Chrome'
import Home from './Home'
import Scores from './Scores'
import Feed from './Feed'
import { lazyRoute, RouteErrorBoundary } from './lazyRoute'
import { useHubPrefetch } from './prefetch'

const GameDetail = lazyRoute(() => import('./GameDetail'))
const PREFETCH = { game: GameDetail.preload, hoops: () => import('../nbaBoot'), football: () => import('../nflBoot') }
const More = lazyRoute(() => import('./More'))
const Standings = lazyRoute(() => import('./Standings'))
const Team = lazyRoute(() => import('./Team'))
const Player = lazyRoute(() => import('./Player'))

function RouteFallback() {
  // Full height so the footer stays below the fold while a page chunk loads (it used to jump up and back: a 0.25 to 0.30 layout shift)
  return <div className="min-h-[100svh] px-3 py-8 sm:px-6" aria-busy="true"><div className="skeleton h-[165px] rounded-xl" /></div>
}

/** Links from before the Live tab became Scores: #/live and #/live/nba/123 keep working */
function OldLive() {
  const { sport, id } = useParams()
  const { search } = useLocation()
  return <Navigate to={`/scores${sport && id ? `/${sport}/${id}` : ''}${search}`} replace />
}

/** Home, Scores, Feed and More: the all sports pages. They load no sim data, only ESPN live data and the small baked hub.json. */
export default function HubApp() {
  const loc = useLocation()
  useHubPrefetch(PREFETCH)
  return (
    <div className="with-side flex min-h-screen flex-col">
      <AppHeader />
      <main key={loc.pathname} className={`${MAIN} route-in`}>
        <RouteErrorBoundary resetKey={loc.pathname}>
        <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/scores" element={<Scores />} />
          <Route path="/scores/:sport/:id" element={<GameDetail />} />
          <Route path="/live" element={<OldLive />} />
          <Route path="/live/:sport/:id" element={<OldLive />} />
          <Route path="/feed" element={<Feed />} />
          <Route path="/more" element={<More />} />
          <Route path="/standings" element={<Standings />} />
          <Route path="/team/:sport/:id" element={<Team />} />
          <Route path="/player/:sport/:id" element={<Player />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        </RouteErrorBoundary>
      </main>
      <Footer />
      <BottomTabs />
    </div>
  )
}
