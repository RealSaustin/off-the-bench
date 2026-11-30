import type { PlayerProfile, TeamProfile } from '../types'
import { Rng, hashString } from '../sim/rng'

/**
 * DEMO DATA. Every team and player here is fictional. Ratings are generated from role templates,
 * not copied from any real player. Nothing in this file is live or real.
 */

type Role = 'PG' | 'SG' | 'SF' | 'PF' | 'C' | '3D' | 'SB'

const ROLE: Record<Role, Omit<PlayerProfile, 'id' | 'name' | 'pos' | 'number' | 'starter' | 'minutes'>> = {
  PG: { usage: 1.2, tov: 0.085, threeRate: 0.4, fg2: 0.52, fg3: 0.365, ft: 0.84, foulDraw: 0.13, assistedPct: 0.38, astPM: 0.17, orebPM: 0.012, drebPM: 0.07, stlPM: 0.03, blkPM: 0.008, foulPM: 0.055 },
  SG: { usage: 1.3, tov: 0.07, threeRate: 0.42, fg2: 0.52, fg3: 0.37, ft: 0.85, foulDraw: 0.14, assistedPct: 0.55, astPM: 0.08, orebPM: 0.012, drebPM: 0.06, stlPM: 0.026, blkPM: 0.008, foulPM: 0.05 },
  SF: { usage: 1.0, tov: 0.06, threeRate: 0.4, fg2: 0.54, fg3: 0.365, ft: 0.78, foulDraw: 0.11, assistedPct: 0.65, astPM: 0.06, orebPM: 0.018, drebPM: 0.09, stlPM: 0.03, blkPM: 0.012, foulPM: 0.055 },
  '3D': { usage: 0.75, tov: 0.05, threeRate: 0.6, fg2: 0.55, fg3: 0.37, ft: 0.78, foulDraw: 0.07, assistedPct: 0.85, astPM: 0.035, orebPM: 0.014, drebPM: 0.075, stlPM: 0.035, blkPM: 0.014, foulPM: 0.06 },
  PF: { usage: 0.95, tov: 0.065, threeRate: 0.25, fg2: 0.55, fg3: 0.35, ft: 0.76, foulDraw: 0.12, assistedPct: 0.65, astPM: 0.05, orebPM: 0.03, drebPM: 0.13, stlPM: 0.02, blkPM: 0.02, foulPM: 0.06 },
  C: { usage: 0.85, tov: 0.08, threeRate: 0.02, fg2: 0.63, fg3: 0.28, ft: 0.66, foulDraw: 0.17, assistedPct: 0.8, astPM: 0.045, orebPM: 0.075, drebPM: 0.19, stlPM: 0.014, blkPM: 0.045, foulPM: 0.07 },
  SB: { usage: 0.9, tov: 0.07, threeRate: 0.4, fg2: 0.5, fg3: 0.35, ft: 0.78, foulDraw: 0.1, assistedPct: 0.7, astPM: 0.06, orebPM: 0.02, drebPM: 0.08, stlPM: 0.025, blkPM: 0.012, foulPM: 0.06 },
}

const FIRST = ['Marcus', 'Devon', 'Elijah', 'Jalen', 'Tobias', 'Andre', 'Caleb', 'Nico', 'Rafael', 'Terrence', 'Isaiah', 'Dominic', 'Kendrick', 'Malik', 'Julian', 'Silas', 'Dante', 'Quentin', 'Roman', 'Xavier', 'Cedric', 'Lucas', 'Omar', 'Brandon', 'Theo', 'Cameron', 'Desmond', 'Everett', 'Felix', 'Gideon']
const LAST = ['Vantrell', 'Quillon', 'Brask', 'Dormer', 'Halvorsen-Pike', 'Okafor-Lind', 'Marlowe', 'Tennyson', 'Ashgrove', 'Kellerman', 'Rourke', 'Voss', 'Delacroix', 'Penhallow', 'Stroud', 'Whitlock', 'Bexley', 'Corrigan', 'Ibarra', 'Lennox', 'Mazur', 'Novak', 'Orsini', 'Pruitt', 'Rennick', 'Sable', 'Thackeray', 'Underhill', 'Varga', 'Wexler', 'Yoder', 'Zeller', 'Abernathy', 'Blackwood', 'Castellan', 'Drummond', 'Ellery', 'Fontaine', 'Garrity', 'Hargrove', 'Ivers', 'Jarrow', 'Kestrel', 'Lockhart', 'Merrick', 'Nightingale', 'Oakes', 'Prescott', 'Quarles', 'Ravenel', 'Sterling-Cole', 'Thorne', 'Ulrich', 'Vickers', 'Wolcott', 'Yarrow', 'Ames', 'Brisco', 'Crowe', 'Dunmore', 'Easton', 'Frost', 'Gannon', 'Holloway', 'Iverson-Reed', 'Jessup', 'Kincaid', 'Larkin', 'Mercer', 'Nolan-Pryce', 'Ostrander', 'Pike', 'Quimby', 'Rasmussen', 'Sutter', 'Tolliver', 'Upshaw', 'Vance', 'Winslow', 'Xander', 'Yates']

/** role, quality (scales usage and efficiency) */
type Spec = [Role, number]
interface TeamSpec { id: string; city: string; name: string; abbr: string; color: string; pace: number; defense: number; roster: Spec[] }

const TEAMS: TeamSpec[] = [
  { id: 'CAP', city: 'Capital City', name: 'Sentinels', abbr: 'CAP', color: '#3b82f6', pace: 99.5, defense: 0.985, roster: [['PG', 1.25], ['SG', 1.0], ['SF', 1.05], ['PF', 0.95], ['C', 1.15], ['SB', 1.0], ['3D', 0.95], ['PF', 0.9], ['PG', 0.85], ['C', 0.85]] },
  { id: 'LKF', city: 'Lakefront', name: 'Pilots', abbr: 'LKF', color: '#f59e0b', pace: 101.5, defense: 1.01, roster: [['SG', 1.3], ['PG', 1.0], ['SF', 1.1], ['PF', 1.0], ['C', 0.95], ['3D', 1.0], ['SB', 0.95], ['SF', 0.9], ['C', 0.85], ['PG', 0.8]] },
  { id: 'RWD', city: 'Redwood', name: 'Foxes', abbr: 'RWD', color: '#ef4444', pace: 98.0, defense: 0.97, roster: [['SF', 1.3], ['PG', 1.1], ['3D', 1.0], ['PF', 1.05], ['C', 1.2], ['SG', 0.95], ['SB', 0.95], ['PF', 0.85], ['3D', 0.85], ['C', 0.8]] },
  { id: 'BAY', city: 'Bayou', name: 'Herons', abbr: 'BAY', color: '#14b8a6', pace: 102.0, defense: 1.02, roster: [['PG', 1.15], ['SG', 1.15], ['SF', 0.95], ['PF', 1.0], ['C', 0.95], ['SB', 1.0], ['3D', 0.9], ['SG', 0.9], ['PF', 0.85], ['C', 0.8]] },
  { id: 'SUM', city: 'Summit', name: 'Peaks', abbr: 'SUM', color: '#a78bfa', pace: 97.5, defense: 0.99, roster: [['PF', 1.35], ['PG', 1.1], ['SG', 1.0], ['3D', 1.0], ['C', 1.05], ['SB', 0.95], ['SF', 0.95], ['PG', 0.85], ['C', 0.85], ['3D', 0.8]] },
  { id: 'MSA', city: 'Mesa', name: 'Vipers', abbr: 'MSA', color: '#f97316', pace: 100.5, defense: 1.0, roster: [['SG', 1.2], ['SF', 1.1], ['PG', 1.0], ['PF', 0.95], ['C', 1.0], ['3D', 1.0], ['SB', 0.95], ['PG', 0.9], ['PF', 0.85], ['C', 0.8]] },
  { id: 'HBR', city: 'Harbor', name: 'Kings', abbr: 'HBR', color: '#22d3ee', pace: 100.0, defense: 0.99, roster: [['PG', 1.35], ['SF', 1.05], ['SG', 1.0], ['C', 1.1], ['PF', 0.95], ['SB', 1.0], ['3D', 0.95], ['SG', 0.85], ['PF', 0.85], ['C', 0.8]] },
  { id: 'PRA', city: 'Prairie', name: 'Storm', abbr: 'PRA', color: '#84cc16', pace: 99.0, defense: 1.015, roster: [['SF', 1.2], ['SG', 1.05], ['PG', 1.0], ['PF', 1.0], ['C', 1.05], ['3D', 0.95], ['SB', 1.0], ['C', 0.85], ['PG', 0.85], ['SF', 0.8]] },
]

const POS_LABEL: Record<Role, string> = { PG: 'PG', SG: 'SG', SF: 'SF', PF: 'PF', C: 'C', '3D': 'SF', SB: 'SG' }
const MINUTES = [34, 32, 30, 29, 27, 24, 20, 15, 10, 8]

export function buildDemoTeams(): TeamProfile[] {
  const used = new Set<string>()
  return TEAMS.map(t => {
    const rng = new Rng(hashString(t.id))
    const rawMin = MINUTES.slice()
    const scale = 240 / rawMin.reduce((a, b) => a + b, 0)
    const players: PlayerProfile[] = t.roster.map(([role, q], i) => {
      let name = ''
      do { name = `${FIRST[Math.floor(rng.next() * FIRST.length)]} ${LAST[Math.floor(rng.next() * LAST.length)]}` } while (used.has(name))
      used.add(name)
      const b = ROLE[role]
      const adj = (q - 1) * 0.2
      return {
        id: `${t.id}-${i + 1}`,
        name,
        pos: POS_LABEL[role],
        number: Math.floor(rng.next() * 45),
        starter: i < 5,
        minutes: rawMin[i] * scale,
        usage: b.usage * q,
        tov: b.tov,
        threeRate: b.threeRate,
        fg2: b.fg2 + adj * 0.35,
        fg3: b.fg3 + adj * 0.25,
        ft: Math.min(0.93, b.ft + adj * 0.2),
        foulDraw: b.foulDraw,
        assistedPct: b.assistedPct,
        astPM: b.astPM * (0.85 + 0.3 * q),
        orebPM: b.orebPM,
        drebPM: b.drebPM * (0.9 + 0.2 * q),
        stlPM: b.stlPM,
        blkPM: b.blkPM,
        foulPM: b.foulPM,
      }
    })
    return { id: t.id, league: 'NBA' as const, city: t.city, name: t.name, abbr: t.abbr, color: t.color, pace: t.pace, defense: t.defense, players }
  })
}

export const DEMO_GAME_PAIRS: [string, string][] = [['LKF', 'CAP'], ['BAY', 'RWD'], ['MSA', 'SUM'], ['PRA', 'HBR']]
