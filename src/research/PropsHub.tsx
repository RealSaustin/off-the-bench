import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'

/** One Props page for every sport, with two sections: Research (Top props / Hot streaks / By game) and Optimizer (the prop table).
 *  Research views keep their old ?view= ids (analyzer, trends, players). Optimizer is ?view=edges, so existing links still land in the right place.
 *  The last chosen section (and the last research view) is remembered on the device. */
export type PropsView = 'analyzer' | 'trends' | 'players'
export type PropsSection = 'research' | 'optimizer'
export const PROPS_VIEWS: { id: PropsView; label: string }[] = [{ id: 'analyzer', label: 'Top props' }, { id: 'trends', label: 'Hot streaks' }, { id: 'players', label: 'By game' }]
const isView = (v: string | null): v is PropsView => !!v && PROPS_VIEWS.some(x => x.id === v)
const SEC_LS = 'otb.props.section'
const VIEW_LS = 'otb.props.researchView'
function loadSection(): PropsSection {
  try { return localStorage.getItem(SEC_LS) === 'optimizer' ? 'optimizer' : 'research' } catch { return 'research' }
}
function loadView(): PropsView {
  try { const v = localStorage.getItem(VIEW_LS); return isView(v) ? v : 'analyzer' } catch { return 'analyzer' }
}

export function usePropsNav(): { section: PropsSection; view: PropsView; setSection(s: PropsSection): void; setView(v: PropsView): void } {
  const [sp, setSp] = useSearchParams()
  const raw = sp.get('view')
  const section: PropsSection = raw === 'edges' ? 'optimizer' : isView(raw) ? 'research' : loadSection()
  const view: PropsView = isView(raw) ? raw : loadView()
  useEffect(() => {
    try {
      localStorage.setItem(SEC_LS, section)
      if (section === 'research') localStorage.setItem(VIEW_LS, view)
    } catch { /* private mode */ }
    if (raw) return
    const n = new URLSearchParams(sp)
    n.set('view', section === 'optimizer' ? 'edges' : view)
    setSp(n, { replace: true })
  }, [section, view, raw, sp, setSp])
  const write = (v: string) => { const n = new URLSearchParams(sp); n.set('view', v); n.delete('pick'); setSp(n, { replace: true }) }
  return { section, view, setSection: s => write(s === 'optimizer' ? 'edges' : (s === 'research' ? loadView() : view)), setView: write }
}
/** Research-view only. Prefer usePropsNav when the page also has the Optimizer section. */
export function usePropsView(): [PropsView, (v: PropsView) => void] {
  const n = usePropsNav()
  return [n.view, n.setView]
}

export interface StripGame { id: string; away: string; home: string; awayLogo?: string; homeLogo?: string; time: string; day?: string }

export function GameStrip({ games, value, onChange }: { games: StripGame[]; value: string; onChange(id: string): void }) {
  if (!games.length) return null
  const tile = 'gl-pill flex h-[50px] sm:h-[58px] shrink-0 flex-col items-center justify-center rounded-[14px] border px-3 text-center transition-colors'
  const on = 'border-brand/60 bg-brand/[.14] text-bone'
  const off = 'border-white/[.07] bg-white/[.035] text-soft hover:bg-white/[.06]'
  return (
    <div className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 sm:mx-0 sm:px-0" role="group" aria-label="Game" data-testid="game-strip">
      <button type="button" onClick={() => onChange('all')} aria-pressed={value === 'all'} className={`${tile} min-w-[64px] ${value === 'all' ? on : off}`}>
        <b className="text-[13px]">All</b><span className="num text-[11px] text-mute">{games.length} game{games.length === 1 ? '' : 's'}</span>
      </button>
      {games.map(g => (
        <button key={g.id} type="button" onClick={() => onChange(g.id)} aria-pressed={value === g.id} className={`${tile} min-w-[92px] ${value === g.id ? on : off}`} data-testid="strip-game" title={`${g.away} at ${g.home}, ${g.day ? `${g.day} ` : ''}${g.time}`}>
          <span className="flex items-center gap-1 text-[12.5px] font-bold text-bone">
            {g.awayLogo && <img src={g.awayLogo} alt="" className="h-[18px] w-[18px] object-contain" loading="lazy" />}{g.away}
            <span className="text-[10.5px] font-semibold text-mute">@</span>
            {g.home}{g.homeLogo && <img src={g.homeLogo} alt="" className="h-[18px] w-[18px] object-contain" loading="lazy" />}
          </span>
          <span className="num mt-0.5 text-[11px] text-mute">{g.day ? `${g.day} ` : ''}{g.time}</span>
        </button>
      ))}
    </div>
  )
}

export function PropsSearch({ value, onChange, onEnter }: { value: string; onChange(v: string): void; onEnter?: () => void }) {
  return (
    <label className="gl-pill relative flex h-[48px] items-center gap-2.5 rounded-[14px] border border-white/[.08] bg-white/[.045] px-3.5 focus-within:border-brand/60" data-testid="props-search-wrap">
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0 text-mute" aria-hidden><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      <input className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-bone outline-none placeholder:text-mute" type="search" placeholder="Search any player or team" aria-label="Search any player or team"
        value={value} onChange={e => onChange(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') onEnter?.() }} data-testid="props-search" />
    </label>
  )
}

export function ViewSwitch({ value, onChange }: { value: PropsView; onChange(v: PropsView): void }) {
  return (
    <div className="flex border-b border-white/[.07] sm:rounded-[13px] sm:border sm:border-white/[.06] sm:bg-white/[.03] sm:p-[3px]" role="tablist" aria-label="Research views" data-testid="props-views">
      {PROPS_VIEWS.map(v => (
        <button key={v.id} type="button" role="tab" aria-selected={value === v.id} onClick={() => onChange(v.id)}
          className={`relative min-h-[38px] flex-1 text-[13.5px] font-bold transition-colors sm:min-h-[36px] sm:rounded-[10px] ${value === v.id ? 'text-bone sm:bg-brand/[.16] sm:shadow-[inset_0_0_0_1px_rgba(0,144,232,.5)]' : 'text-mute hover:text-soft'}`}>{v.label}{value === v.id && <span className="absolute inset-x-6 -bottom-px h-[2px] rounded-full bg-brand sm:hidden" />}</button>
      ))}
    </div>
  )
}

/** Research or Optimizer. A full-width two-way switch, more prominent than the research view pills. */
export function SectionSwitch({ value, onChange }: { value: PropsSection; onChange(v: PropsSection): void }) {
  return (
    <div className="flex rounded-[14px] bg-white/[.05] p-[3px] sm:border sm:border-white/[.08] sm:bg-white/[.04]" role="tablist" aria-label="Props section" data-testid="props-section">
      {([{ id: 'research', label: 'Research' }, { id: 'optimizer', label: 'Optimizer' }] as const).map(s => (
        <button key={s.id} type="button" role="tab" aria-selected={value === s.id} data-testid={`props-section-${s.id}`} onClick={() => onChange(s.id)}
          className={`min-h-[38px] flex-1 rounded-[11px] text-[14px] font-bold sm:min-h-[42px] sm:text-[15px] transition-colors ${value === s.id ? 'bg-brand text-ink-950' : 'text-soft hover:text-bone'}`}>{s.label}</button>
      ))}
    </div>
  )
}

/** The shared top of the page. Research keeps the search, game strip and view pills. Optimizer is just the title, the day picker and the section switch, so the table can use the width. */
export function PropsTop({ day, q, onQ, onEnter, results, games, game, onGame, view, onView, section, onSection }: {
  day?: ReactNode; q: string; onQ(v: string): void; onEnter?: () => void; results?: ReactNode
  games: StripGame[]; game: string; onGame(id: string): void; view: PropsView; onView(v: PropsView): void
  section: PropsSection; onSection(s: PropsSection): void
}) {
  // Phones (desktop-2026-11-27): the search folds into an icon beside the title until tapped, so the cards start higher
  const [findOpen, setFindOpen] = useState(false)
  const showFind = findOpen || q.length > 0
  return (
    <div className="space-y-3.5 sm:space-y-3" data-testid="props-top">
      <div className="flex items-center justify-between gap-3">
        <h1 className="display text-[26px] leading-none sm:text-[30px]">Props</h1>
        <span className="flex min-w-0 items-center justify-end gap-2">
          {day}
          {section === 'research' && <button type="button" onClick={() => setFindOpen(o => !o)} aria-label="Search players" aria-expanded={showFind} data-testid="props-find-btn"
            className={`grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full border sm:hidden ${showFind ? 'border-brand/50 text-bone' : 'border-white/[.08] text-soft'}`}>
            <svg viewBox="0 0 24 24" className="h-[16px] w-[16px]" aria-hidden><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.2" /><path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          </button>}
        </span>
      </div>
      <SectionSwitch value={section} onChange={onSection} />
      {section === 'research' && <>
        <div className={`relative ${showFind ? '' : 'hidden sm:block'}`}>
          <PropsSearch value={q} onChange={onQ} onEnter={onEnter} />
          {results}
        </div>
        <GameStrip games={games} value={game} onChange={onGame} />
        <ViewSwitch value={view} onChange={onView} />
      </>}
    </div>
  )
}

/** A small day picker that fits beside the title */
export function DayPick({ value, onChange, options, label }: { value: string; onChange(v: string): void; options: { id: string; label: string }[]; label: string }) {
  if (options.length < 2) return null
  return (
    <select aria-label={label} className="gl-pill h-[34px] max-w-[60%] cursor-pointer truncate rounded-full border border-white/[.08] bg-white/[.045] px-3 text-[12.5px] font-semibold text-soft outline-none" value={value} onChange={e => onChange(e.target.value)} data-testid="props-day">
      {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  )
}
