import { useLayoutEffect, useRef } from 'react'
import type { CfbFilter } from './espn'
import { dateOfYmd, shiftYmd } from './scoreParams'

/** FBS conferences for the CFB filter (ESPN group ids) */
export const FCS_CONFS: [string, string][] = [['20', 'Big Sky'], ['48', 'CAA'], ['22', 'Ivy League'], ['24', 'MEAC'], ['21', 'Missouri Valley'], ['25', 'Northeast'], ['179', 'Ohio Valley'], ['27', 'Patriot'], ['28', 'Pioneer'], ['29', 'SoCon'], ['30', 'Southland'], ['31', 'SWAC'], ['177', 'United Athletic'], ['32', 'FCS Independents']]
export const CFB_CONFS: [string, string][] = [['8', 'SEC'], ['5', 'Big Ten'], ['1', 'ACC'], ['4', 'Big 12'], ['151', 'American'], ['17', 'Mountain West'], ['37', 'Sun Belt'], ['15', 'MAC'], ['12', 'CUSA'], ['9', 'Pac-12'], ['18', 'Independents']]

/** Today, Yesterday or Tomorrow for a chip, else undefined */
export const dayWord = (d: string, today: string) => (d === today ? 'Today' : d === shiftYmd(today, -1) ? 'Yesterday' : d === shiftYmd(today, 1) ? 'Tomorrow' : undefined)
/** Keeps the chosen chip in the middle of a sideways strip */
export function useCenter(dep: unknown) {
  const box = useRef<HTMLDivElement>(null)
  const first = useRef(true)
  useLayoutEffect(() => {
    const c = box.current, el = c?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!c || !el) return
    // Jump on first show, glide after that; offsets are taken against the strip itself
    const left = el.getBoundingClientRect().left - c.getBoundingClientRect().left + c.scrollLeft
    c.scrollTo({ left: Math.max(0, left - c.clientWidth / 2 + el.offsetWidth / 2), behavior: first.current ? 'instant' as ScrollBehavior : 'smooth' })
    first.current = false
  }, [dep])
  return box
}

export const chip = (on: boolean) => `flex shrink-0 flex-col items-center rounded-[10px] px-2 py-1.5 leading-tight transition-colors gl-pill ${on ? 'gl-on bg-brand/[.12] text-brand' : 'text-soft hover:bg-white/[.04]'}`

/** YYYY-MM-DD to YYYYMMDD (Scores chips and URL days use the compact form) */
export const compactDay = (dash: string) => dash.replace(/-/g, '')
/** YYYYMMDD to YYYY-MM-DD */
export const dashDay = (compact: string) => `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`

/** Today if it has games. If today is empty but earlier days this week have games (a Saturday NFL
 *  after Thursday night), show the whole week so those finals stay on screen. Otherwise the next
 *  game day, else all week. `preferAll` always falls back to the whole week (FCS midweek). */
export function autoGameDay(gameDays: string[], today: string, preferAll = false): string {
  if (gameDays.includes(today)) return today
  if (preferAll) return 'all'
  if (gameDays.some(d => d < today)) return 'all'
  return gameDays.find(d => d > today) ?? 'all'
}

/** The FCS pill, or one FCS conference in the Scores / sims dropdown */
export function isFcsFilter(filter: CfbFilter): boolean {
  return filter === 'fcs' || FCS_CONFS.some(c => c[0] === filter)
}

export type CfbSide = { rank?: number; conf?: string; fbs?: boolean }
const ranked = (r?: number) => !!r && r >= 1 && r <= 25

/** Client-side match for the Scores CFB pills: Top 25, All FBS, FCS, or one ESPN conference id */
export function matchCfbFilter(home: CfbSide, away: CfbSide, filter: CfbFilter): boolean {
  if (filter === 'top25') return ranked(home.rank) || ranked(away.rank)
  if (filter === 'fbs') return true
  if (filter === 'fcs') return home.fbs === false || away.fbs === false
  return home.conf === filter || away.conf === filter
}

export function cfbFilterLabel(filter: CfbFilter): string {
  if (filter === 'top25') return 'Top 25'
  if (filter === 'fbs') return 'FBS'
  if (filter === 'fcs') return 'FCS'
  return [...CFB_CONFS, ...FCS_CONFS].find(c => c[0] === filter)?.[1] ?? 'conference'
}

/**
 * Empty copy for CFB sims when the baked slate has no matching games.
 * FCS vs FCS is left off the bake on purpose (thin data); FBS vs FCS games still appear.
 */
export function cfbSimEmptyText(o: { filter: CfbFilter; day?: string; otherWeeks?: number[] }): string {
  if (isFcsFilter(o.filter)) {
    const weeks = [...new Set(o.otherWeeks ?? [])].sort((a, b) => a - b)
    if (weeks.length === 1) return `FCS vs FCS games aren't simmed. Week ${weeks[0]} has FBS vs FCS games.`
    if (weeks.length === 2) return `FCS vs FCS games aren't simmed. Weeks ${weeks[0]} and ${weeks[1]} have FBS vs FCS games.`
    if (weeks.length > 2) return `FCS vs FCS games aren't simmed. Weeks ${weeks.slice(0, -1).join(', ')} and ${weeks[weeks.length - 1]} have FBS vs FCS games.`
    return `FCS vs FCS games aren't simmed. An FBS team playing FCS shows up here when one is on this week's slate.`
  }
  return `No ${cfbFilterLabel(o.filter)} games left to play ${o.day && o.day !== 'all' ? 'on that day' : 'this week'}.`
}

export function WeekStrip({ items, onPick, dep }: {
  items: { key: string; on: boolean; sub: string; label: string }[]
  onPick: (key: string) => void
  dep?: unknown
}) {
  const strip = useCenter(dep ?? items.find(i => i.on)?.key ?? '')
  return (
    <div ref={strip} role="group" aria-label="Week" className="score-hstrip no-scrollbar relative flex min-w-0 flex-1 gap-1 overflow-x-auto py-2" data-testid="week-strip">
      {items.map(w => (
        <button key={w.key} type="button" aria-pressed={w.on} onClick={() => onPick(w.key)} className={`${chip(w.on)} min-w-[86px] !px-3`}>
          <span className="text-[10.5px] font-medium opacity-80">{w.sub}</span>
          <span className="whitespace-nowrap text-[14px] font-bold">{w.label}</span>
        </button>
      ))}
    </div>
  )
}

export function GameDayStrip({ gameDays, day, today, onPick, dep, showAll = true }: {
  gameDays: string[]
  day: string
  today: string
  onPick: (d: string) => void
  dep?: unknown
  /** Football Scores includes an All week chip; basketball sims omit it so a full slate does not start at once */
  showAll?: boolean
}) {
  const dayStrip = useCenter(dep ?? `${day}${gameDays.join(',')}`)
  if (!gameDays.length) return null
  return (
    <div ref={dayStrip} role="group" aria-label="Game day" className="score-hstrip no-scrollbar relative -mt-2 flex gap-1 overflow-x-auto py-1" data-testid="game-days">
      {[...(showAll ? ['all'] : []), ...gameDays].map(d => {
        const on = d === day, dt = d === 'all' ? null : dateOfYmd(d)
        return (
          <button key={d} type="button" aria-pressed={on} onClick={() => onPick(d)} className={`${chip(on)} min-w-[58px]`}>
            <span className="whitespace-nowrap text-[10.5px] font-medium opacity-80">{dt ? dt.toLocaleDateString([], { month: 'short', day: 'numeric' }) : `${gameDays.length} days`}</span>
            <span className="whitespace-nowrap text-[14px] font-bold">{dt ? dayWord(d, today) ?? dt.toLocaleDateString([], { weekday: 'short' }) : 'All week'}</span>
          </button>
        )
      })}
    </div>
  )
}

export function CfbFilterBar({ value, onChange }: { value: CfbFilter; onChange: (v: CfbFilter) => void }) {
  return (
    <div className="flex items-center gap-1.5" data-testid="cfb-filter">
      {([['top25', 'Top 25'], ['fbs', 'All FBS'], ['fcs', 'FCS']] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ${value === v ? 'bg-brand/[.14] text-brand' : 'bg-white/[.04] text-soft'}`}>{l}</button>)}
      <select aria-label="Conference" className="field !h-[34px] min-w-0 flex-1 !py-0 text-[13px]" value={[...CFB_CONFS, ...FCS_CONFS].some(c => c[0] === value) ? value : ''} onChange={e => onChange(e.target.value || 'top25')}>
        <option value="">Conference</option><optgroup label="FBS">{CFB_CONFS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</optgroup><optgroup label="FCS">{FCS_CONFS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</optgroup>
      </select>
    </div>
  )
}


/** ESPN men's basketball conference group ids (Division I standings children, 2026-27) */
export const CBB_CONFS: [string, string][] = [
  ['23', 'SEC'], ['7', 'Big Ten'], ['8', 'Big 12'], ['2', 'ACC'], ['4', 'Big East'], ['21', 'Pac-12'], ['29', 'WCC'], ['62', 'American'], ['3', 'A-10'],
  ['44', 'Mountain West'], ['27', 'Sun Belt'], ['11', 'CUSA'], ['14', 'MAC'], ['1', 'Am. East'], ['46', 'Atlantic Sun'], ['5', 'Big Sky'], ['6', 'Big South'],
  ['9', 'Big West'], ['10', 'CAA'], ['45', 'Horizon'], ['12', 'Ivy'], ['13', 'Metro'], ['16', 'MEAC'], ['18', 'MVC'], ['19', 'NEC'], ['20', 'OVC'],
  ['22', 'Patriot'], ['24', 'SoCon'], ['25', 'Southland'], ['26', 'SWAC'], ['49', 'Summit'], ['30', 'UAC'],
]
export type CbbFilter = 'top25' | 'd1' | string

export function matchCbbFilter(home: CfbSide, away: CfbSide, filter: CbbFilter): boolean {
  if (filter === 'top25') return ranked(home.rank) || ranked(away.rank)
  if (filter === 'd1') return true
  return home.conf === filter || away.conf === filter
}

export function cbbFilterLabel(filter: CbbFilter): string {
  if (filter === 'top25') return 'Top 25'
  if (filter === 'd1') return 'D1'
  return CBB_CONFS.find(c => c[0] === filter)?.[1] ?? 'conference'
}

export function CbbFilterBar({ value, onChange }: { value: CbbFilter; onChange: (v: CbbFilter) => void }) {
  return (
    <div className="flex items-center gap-1.5" data-testid="cbb-filter">
      {([['top25', 'Top 25'], ['d1', 'All D1']] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ${value === v ? 'bg-brand/[.14] text-brand' : 'bg-white/[.04] text-soft'}`}>{l}</button>)}
      <select aria-label="Conference" className="field !h-[34px] min-w-0 flex-1 !py-0 text-[13px]" value={CBB_CONFS.some(c => c[0] === value) ? value : ''} onChange={e => onChange(e.target.value || 'top25')}>
        <option value="">Conference</option>{CBB_CONFS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
      </select>
    </div>
  )
}
