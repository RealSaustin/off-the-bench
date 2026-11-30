/** Size picker and preview frame shared by every share sheet (story / post / square / wide) */
import type { ReactNode } from 'react'
import { PLAYER_LAYOUTS, SHARE_SIZES, sizeOf, type HeadMode, type PlayerCardLayout, type ShareSize, type StatMode } from '../lib/shareFrame'

export function SizePicker({ value, onChange, testid = 'share-sizes' }: { value: ShareSize; onChange(s: ShareSize): void; testid?: string }) {
  return (
    <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Size" data-testid={testid}>
      {SHARE_SIZES.map(s => {
        const on = value === s.id
        // a tiny outline of the shape
        const bw = s.w >= s.h ? 18 : Math.round(18 * s.w / s.h), bh = s.h >= s.w ? 18 : Math.round(18 * s.h / s.w)
        return (
          <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(s.id)} data-testid={`size-${s.id}`}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-[12px] border px-1 py-1.5 ${on ? 'border-brand bg-brand/[.12]' : 'border-white/[.08] bg-white/[.03] hover:bg-white/[.06]'}`}>
            <span className="flex h-[18px] items-center"><span className={`block rounded-[3px] border-[1.5px] ${on ? 'border-brand' : 'border-white/50'}`} style={{ width: bw, height: bh }} /></span>
            <span className={`text-[11.5px] font-extrabold leading-none ${on ? 'text-bone' : 'text-soft'}`}>{s.label} <span className="font-semibold text-mute">{s.ratio}</span></span>
          </button>
        )
      })}
    </div>
  )
}

export function StatsToggle({ value, onChange, allFits }: { value: StatMode; onChange(m: StatMode): void; allFits?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1" data-testid="stats-mode">
      <div className="inline-flex items-center gap-5" role="radiogroup" aria-label="Stats">
        {([['key', 'Basic'], ['all', 'Detailed']] as const).map(([k, l]) => {
          const on = value === k
          return (
            <button key={k} type="button" role="radio" aria-checked={on} onClick={() => onChange(k)} data-testid={`stats-${k}`}
              className={`min-h-[40px] border-b-2 px-1 text-[12px] font-extrabold uppercase tracking-[0.14em] ${on ? 'border-brand text-brand' : 'border-transparent text-white'}`}>
              {l}
            </button>
          )
        })}
      </div>
      {value === 'all' && allFits === false && <span className="text-[11px] text-mute" data-testid="stats-nofit">Too many for this size; Basic shown</span>}
    </div>
  )
}

export function HeadToggle({ value, onChange }: { value: HeadMode; onChange(m: HeadMode): void }) {
  return (
    <div className="inline-flex items-center gap-1.5" data-testid="head-mode">
      <span className="text-[11.5px] font-semibold text-mute">Headshot</span>
      <div className="inline-flex rounded-full bg-white/[.06] p-0.5" role="radiogroup" aria-label="Headshot size">
        {([['small', 'Small'], ['big', 'Big']] as const).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)} data-testid={`head-${k}`}
            className={`min-h-[40px] rounded-full px-4 text-[12.5px] font-bold ${value === k ? 'bg-white/[.16] text-bone' : 'text-soft'}`}>{l}</button>
        ))}
      </div>
    </div>
  )
}


export function LayoutToggle({ value, onChange }: { value: PlayerCardLayout; onChange(m: PlayerCardLayout): void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Layout" data-testid="share-layout">
      {PLAYER_LAYOUTS.map(s => {
        const on = value === s.id
        return (
          <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(s.id)} data-testid={`layout-${s.id}`}
            className={`min-h-[48px] rounded-[12px] border px-2 py-2 text-left ${on ? 'border-brand bg-brand/[.12]' : 'border-white/[.08] bg-white/[.03] hover:bg-white/[.06]'}`}>
            <div className={`text-[12.5px] font-extrabold ${on ? 'text-bone' : 'text-bone'}`}>{s.label}</div>
            <div className="mt-0.5 text-[10.5px] leading-tight text-mute">{s.note}</div>
          </button>
        )
      })}
    </div>
  )
}

const MAXW: Record<ShareSize, number> = { story: 232, post: 280, square: 300, wide: 360 }
/** Preview box with the size's aspect ratio */
export function SizeFrame({ size, children, className = '' }: { size: ShareSize; children: ReactNode; className?: string }) {
  const s = sizeOf(size)
  return <div className={`relative mx-auto w-full overflow-hidden rounded-[14px] bg-white/[.04] ${className}`} style={{ aspectRatio: `${s.w} / ${s.h}`, maxWidth: MAXW[size] }} data-testid="share-frame" data-size={size}>{children}</div>
}
export const sizeNote = (size: ShareSize) => { const s = sizeOf(size); return `${s.label} ${s.ratio} · ${s.w}×${s.h}` }
