import type { FirstKind, GameSummary } from '../sim/summary'
import { pmfMean } from '../sim/pmf'
import { blendFirst } from '../sim/calibration'

export interface Who { name: string; abbr: string; number?: number; team: 0 | 1 }
export interface RankRow { key: string; label: string; sub?: string; team?: 0 | 1; p: number }
export interface RankTable { key: string; title: string; note?: string; rows: RankRow[] }

const METHOD = ['2PT', '3PT', 'FT']
const METHOD_LONG = ['a two pointer', 'a three pointer', 'free throws']

/** Build every first event table from the aggregated counts of one game. `who` maps profile ids to names. */
export function firstTables(s: GameSummary, who: Map<string, Who>, abbr: [string, string]): RankTable[] {
  const n = s.n
  const player = (kind: FirstKind): RankRow[] => rank(Object.entries(s.first[kind]).filter(([k]) => k !== 'none').map(([k, c]) => {
    const w = who.get(k)
    return { key: k, label: w?.name ?? k, sub: w ? `${w.abbr}${w.number !== undefined ? ` #${w.number}` : ''}` : undefined, team: w?.team, p: c / n }
  }))
  /** Calibrated version: sim mixed with a minutes share, with the rest held for players outside the modeled rotation */
  const blended = (kind: FirstKind): RankRow[] => {
    const ids = s.players.map(p => p.id)
    const b = blendFirst(ids.map(id => (s.first[kind][id] ?? 0) / n), s.players.map(p => pmfMean(p.stats.MIN)))
    const rows = ids.map((id, i) => {
      const w = who.get(id)
      return { key: id, label: w?.name ?? id, sub: w ? `${w.abbr}${w.number !== undefined ? ` #${w.number}` : ''}` : undefined, team: w?.team, p: b.p[i] }
    })
    return rank(rows)
  }
  const team = (kind: FirstKind): RankRow[] => rank(Object.entries(s.first[kind]).filter(([k]) => k === '0' || k === '1').map(([k, c]) => ({ key: k, label: abbr[+k as 0 | 1], team: +k as 0 | 1, p: c / n })))
  const method = (kind: FirstKind, names: string[]): RankRow[] => rank(Object.entries(s.first[kind]).filter(([k]) => names[+k]).map(([k, c]) => ({ key: k, label: names[+k], p: c / n })))
  const pm = rank(Object.entries(s.first.scorerMethodPlayer).filter(([k]) => !k.startsWith('none')).map(([k, c]) => {
    const [id, m] = k.split('|')
    const w = who.get(id)
    return { key: k, label: `${w?.name ?? id}`, sub: `first score by ${METHOD[+m]}${w ? ` · ${w.abbr}` : ''}`, team: w?.team, p: c / n }
  }))
  const tm = rank(Object.entries(s.first.scorerMethodTeam).filter(([k]) => !k.startsWith('-1')).map(([k, c]) => {
    const [t, m] = k.split('|')
    return { key: k, label: `${abbr[+t as 0 | 1]} by ${METHOD[+m]}`, team: +t as 0 | 1, p: c / n }
  }))
  return [
    { key: 'scorer', title: 'First player to score', note: 'Any points, free throws included. Blended with a minutes share and calibrated on 2,442 real games (see Model report). The raw sim alone was no better than a uniform guess.', rows: blended('scorer') },
    { key: 'fg', title: 'First basket (first made field goal)', note: 'Free throws do not count. This is the usual sportsbook first basket market. Same blend as above (validated on first scorer, not separately on first basket).', rows: blended('fg') },
    { key: 'scorerTeam', title: 'First team to score', note: `Tip winner: ${abbr[0]} ${(s.tipHome * 100).toFixed(0)}%, ${abbr[1]} ${((1 - s.tipHome) * 100).toFixed(0)}%.`, rows: team('scorerTeam') },
    { key: 'fgTeam', title: 'First team to make a field goal', rows: team('fgTeam') },
    { key: 'scorerMethod', title: 'First score method', note: `The first points of the game come from ${METHOD_LONG.join(', ')}.`, rows: method('scorerMethod', METHOD) },
    { key: 'fgMethod', title: 'First field goal type', rows: method('fgMethod', METHOD.slice(0, 2)) },
    { key: 'pm', title: 'First scorer and method', note: 'Player and how he scores the first points.', rows: pm.slice(0, 40) },
    { key: 'tm', title: 'First team and method', rows: tm },
    { key: 'three', title: 'First three pointer made', rows: player('three') },
    { key: 'threeTeam', title: 'Team to make the first three', rows: team('threeTeam') },
    { key: 'ft', title: 'First free throw made', rows: player('ft') },
    { key: 'reb', title: 'First rebounder', rows: player('reb') },
    { key: 'ast', title: 'First assist', rows: player('ast') },
  ]
}

function rank(rows: RankRow[]): RankRow[] { return rows.filter(r => r.p > 0).sort((a, b) => b.p - a.p) }
