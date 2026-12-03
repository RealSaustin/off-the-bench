import type { GameState } from './espn'
import type { GameTabId } from './GameChrome'

/** Which game page tab opens first (home-games-first-2026-12-03). Pure so it can be tested. */
const TABS: GameTabId[] = ['feed', 'recap', 'game', 'away', 'home']

/** Pregame opens on the preview (the Game tab, labeled Preview, with the sim link on top), live on Feed, final on Recap */
export function statusTab(state: GameState | undefined): GameTabId {
  return state === 'in' ? 'feed' : state === 'post' ? 'recap' : 'game'
}

/** A tab named in the link (?tab=feed), or null */
export function linkedTab(search: string): GameTabId | null {
  const t = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get('tab') as GameTabId | null
  return t && TABS.includes(t) ? t : null
}

/** The linked tab when the game can show it (no Recap before tip), otherwise the status default */
export function openingTab(state: GameState | undefined, linked: GameTabId | null): GameTabId {
  if (linked && !(linked === 'recap' && state === 'pre')) return linked
  return statusTab(state)
}
