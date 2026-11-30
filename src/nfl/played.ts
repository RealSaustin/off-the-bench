import type { ResFile } from './research'

/** ESPN game logs carry no snap counts, so a game with no recorded stat at all is treated as a game he did not play */
export const playedRow = (r: { stats: Record<string, number> }) => Object.values(r.stats).some(v => v !== 0)
/** ESPN's college logs carry a " Team" line per school (negative id) that is not a player */
export const realPlayer = (p: { id: string; name: string }) => /^\d+$/.test(p.id) && p.name.trim() !== 'Team'
export const dropDnp = (f: ResFile | null): ResFile | null => f && { ...f, players: f.players.filter(realPlayer).map(p => ({ ...p, rows: p.rows.filter(playedRow) })) }
