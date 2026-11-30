import { Link, useLocation } from 'react-router-dom'
import { sportOfPath } from '../hub/Chrome'

const SIM = [['nba', 'NBA', 'NBA'], ['cbb', 'CBB', "Men's college basketball"], ['nfl', 'NFL', 'NFL'], ['cfb', 'CFB', 'College football']] as const
/** In-page sport tabs for the sim sections (slate, Props and research, model report).
 *  The sport comes from the route itself (/nba, /cbb, /nfl, /cfb), and a tab keeps the section and its view: Props on NBA opens Props on CBB. */
export default function SimSportTabs() {
  const { pathname, search } = useLocation()
  const here = sportOfPath(pathname)
  if (!here) return null
  const rest = pathname.slice(here.length + 1)
  // Section landing pages only; a game or player page belongs to one sport
  if (!['', '/', '/research', '/model', '/about'].includes(rest)) return null
  const view = rest === '/research' ? new URLSearchParams(search).get('view') : null
  return (
    <div role="group" aria-label="Sport" data-testid="sim-sport-tabs" className="mb-4 flex gap-1.5">
      {SIM.map(([s, l, aria]) => (
        <Link key={s} to={`/${s}${rest === '/' ? '' : rest}${view ? `?view=${view}` : ''}`} aria-label={aria} aria-current={s === here ? 'page' : undefined} data-sport={s}
          className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors gl-pill ${s === here ? 'gl-on bg-brand/[.14] text-brand' : 'bg-white/[.04] text-soft hover:bg-white/[.07]'}`}>{l}</Link>
      ))}
    </div>
  )
}
