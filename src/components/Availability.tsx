import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { Spinner } from '../ui'
import type { InjuryReport } from '../types'
import { Select } from './Sheet'
import { dropOutletCredit } from '../lib/credit'


const LEVEL_CLASS: Record<InjuryReport['level'], string> = {
  Out: 'border border-bad/40 bg-bad/15 text-bad',
  Doubtful: 'border border-[#ff9f43]/40 bg-[#ff9f43]/12 text-[#ff9f43]',
  Questionable: 'border border-warn/40 bg-warn/12 text-warn',
  Probable: 'border border-brand/30 bg-brand/10 text-brand',
}

export function injuryTitle(r: InjuryReport): string {
  const bits = [dropOutletCredit(r.comment) || `Listed as ${r.espnStatus}.`]
  if (r.part) bits.push(`Injury: ${r.part}.`)
  if (r.returnDate) bits.push(`Expected return ${r.returnDate}.`)
  return bits.join(' ')
}

/** ESPN injury status next to a player name. The ESPN comment is the hover text. */
export function InjuryChip({ report }: { report: InjuryReport }) {
  return <span data-testid="injury-chip" data-level={report.level} className={`chip !px-1.5 !py-0 !text-[10px] ${LEVEL_CLASS[report.level]}`} title={injuryTitle(report)}>{report.level}</span>
}

export function OverrideBadge({ title }: { title?: string }) {
  return <span data-testid="override-badge" className="chip !px-1.5 !py-0 !text-[10px] border border-brand/40 bg-brand/15 text-brand" title={title ?? 'This player\'s projection changed because of an availability override.'}>Override applied</span>
}

/**
 * Per player availability: Default, Out, or a minutes cap. Saved in this browser and applied everywhere.
 * Changing it rebuilds the team's rotation and re runs that game's sim in the background.
 */
export function AvailabilityControl({ playerId, teamAbbr, compact }: { playerId: string; teamAbbr: string; compact?: boolean }) {
  const s = useStore()
  const base = s.baseTeamById(teamAbbr)?.players.find(p => p.id === playerId)
  const cur = s.overrides[playerId]
  const [cap, setCap] = useState(cur?.mode === 'cap' ? cur.cap : Math.round((base?.minutes ?? 30) * 0.75))
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => { if (cur?.mode === 'cap') setCap(cur.cap) }, [cur])
  useEffect(() => () => clearTimeout(timer.current), [])
  if (!base) return <span className="text-[11px] text-mute">Not in the sim rotation</span>
  const mode = cur?.mode ?? 'default'
  const commit = (v: number) => {
    const c = Math.min(40, Math.max(1, Math.round(v) || 1))
    setCap(c)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => s.setOverride(playerId, { mode: 'cap', cap: c }), 350)
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5" onClick={e => e.stopPropagation()}>
      <Select
        data-testid={`avail-${playerId}`} aria-label={`Availability for ${base.name}`} className="field !px-2 !py-1 !text-[12px]" value={mode}
        onChange={e => {
          const v = e.target.value
          clearTimeout(timer.current)
          if (v === 'default') s.setOverride(playerId, null)
          else if (v === 'out') s.setOverride(playerId, { mode: 'out' })
          else if (v === 'in') s.setOverride(playerId, { mode: 'in' })
          else s.setOverride(playerId, { mode: 'cap', cap })
        }}
      >
        <option value="default">Default</option>
        <option value="out">Out</option>
        {mode === 'in' && <option value="in">In (switched)</option>}
        <option value="cap">Minutes cap</option>
      </Select>
      {mode === 'cap' && (
        <>
          <input type="range" aria-label="Minutes cap" min={5} max={40} step={1} value={cap} onChange={e => commit(Number(e.target.value))} className={compact ? 'w-20' : 'w-28'} />
          <input data-testid={`cap-${playerId}`} type="number" aria-label="Minutes cap number" min={1} max={40} value={cap} onChange={e => commit(Number(e.target.value))} className="field num !w-14 !px-1.5 !py-1 !text-[12px]" />
          <span className="text-[10.5px] text-mute">min</span>
        </>
      )}
    </div>
  )
}

/** Shown on every page whenever an override exists or a re run is in progress. */
export function OverrideBanner() {
  const s = useStore()
  const list = s.activeOverrides
  if (!list.length && !s.pendingGames.length) return null
  const busy = s.pendingGames.length > 0
  const label = (a: typeof list[number]['availability']) => (a.mode === 'out' ? 'Out' : a.mode === 'in' ? 'In' : `Cap ${a.cap} min`)
  return (
    <div data-testid="override-banner" className="flex flex-wrap items-center justify-center gap-2 border-t border-brand/25 bg-brand/10 px-5 py-1.5 text-[11.5px] font-medium text-brand">
      <span className="font-bold">Your lineup changes:</span>
      {list.map(o => (
        <span key={o.playerId} className="chip !text-[11px] border border-brand/40 bg-ink-900 text-bone">
          {o.name} ({o.teamAbbr}) {label(o.availability)}
          <button aria-label={`Remove override for ${o.name}`} className="ml-0.5 text-mute hover:text-bone" onClick={() => s.setOverride(o.playerId, null)}>x</button>
        </span>
      ))}
      {busy && <span data-testid="override-spinner" className="inline-flex items-center gap-1.5 text-soft"><Spinner />Re running {s.pendingGames.length === 1 ? '1 game' : `${s.pendingGames.length} games`}</span>}
      {list.length > 0 && <button data-testid="clear-overrides" className="btn !px-2.5 !py-0.5 !text-[11px]" onClick={s.clearOverrides}>Clear all</button>}
    </div>
  )
}
