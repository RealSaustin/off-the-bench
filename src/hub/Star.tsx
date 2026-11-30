import type { Side, Sport } from './espn'
import { isFav, toggleFav, useFavs } from './favorites'

export const StarIcon = ({ on, size = 14 }: { on: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" /></svg>
)

/** Small star badge for a favorite team's game (no button) */
export const FavBadge = () => <span className="inline-flex text-brand" title="Favorite team" data-testid="fav-badge"><StarIcon on size={11} /></span>

/** Tap to star or unstar a team. Safe inside a Link: it stops the navigation. */
export function StarButton({ sport, side, size = 16, className = '' }: { sport: Sport; side: Pick<Side, 'id' | 'abbr' | 'name' | 'logo'>; size?: number; className?: string }) {
  useFavs()
  const on = isFav(sport, side)
  return (
    <button type="button" aria-pressed={on} aria-label={`${on ? 'Unstar' : 'Star'} ${side.name || side.abbr}`} data-testid="star"
      onClick={e => { e.preventDefault(); e.stopPropagation(); toggleFav(sport, side) }}
      className={`inline-grid shrink-0 place-items-center rounded-full p-1 transition-colors ${on ? 'text-brand' : 'text-mute/70 hover:text-soft'} ${className}`}>
      <StarIcon on={on} size={size} />
    </button>
  )
}
