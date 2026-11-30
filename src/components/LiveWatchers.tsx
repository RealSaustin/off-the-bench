import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { startWatchers, syncWatchersNow } from '../live/watch'

/** Starts the availability watchers for the life of the page, and retargets them when the route changes. Renders nothing. */
export default function LiveWatchers() {
  const loc = useLocation()
  useEffect(() => startWatchers(), [])
  useEffect(() => { syncWatchersNow() }, [loc.pathname, loc.search, loc.hash])
  return null
}
