import { useEffect, useState, type ReactNode } from 'react'
import { Sheet, usePhone } from '../components/Sheet'
import { dateOfYmd, nflWeekLabel, nflWeeks, sameWeek, shiftYmd, ymdOfDate, type NflWeek } from './scoreParams'

/** Phones get a bottom sheet; wider screens a small panel under the button that opened it */
function Pop({ open, onClose, title, children, testId }: { open: boolean; onClose(): void; title: string; children: ReactNode; testId: string }) {
  const phone = usePhone()
  useEffect(() => {
    if (!open || phone) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [open, phone, onClose])
  if (!open) return null
  if (phone) return <Sheet open onClose={onClose} title={title}><div className="px-2 pb-3" data-testid={testId}>{children}</div></Sheet>
  return (
    <>
      <button aria-label="Close" className="fixed inset-0 z-40 cursor-default" onClick={onClose} />
      <div role="dialog" aria-label={title} className="panel absolute right-0 top-full z-50 mt-2 w-[340px] p-3 gl-pop" data-testid={testId}>
        <div className="mb-2 px-1 text-[14px] font-bold text-bone">{title}</div>
        {children}
      </div>
    </>
  )
}

const WD = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
/** Month calendar: pick any day from `min` to `max`. Opens on the month of `value`. */
export function DatePicker({ open, onClose, value, today, min, max, onPick }: { open: boolean; onClose(): void; value: string; today: string; min: string; max: string; onPick(ymd: string): void }) {
  const [month, setMonth] = useState(value.slice(0, 6))
  useEffect(() => { if (open) setMonth(value.slice(0, 6)) }, [open, value])
  const first = dateOfYmd(`${month}01`)
  const lead = first.getDay()
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}${String(i + 1).padStart(2, '0')}`)]
  const step = (n: number) => setMonth(ymdOfDate(new Date(first.getFullYear(), first.getMonth() + n, 1, 12)).slice(0, 6))
  const canPrev = `${month}01` > min, canNext = shiftYmd(`${month}${days}`, 1) <= max
  const pick = (d: string) => { onPick(d); onClose() }
  const quick: [string, string][] = [['Yesterday', shiftYmd(today, -1)], ['Today', today], ['Tomorrow', shiftYmd(today, 1)]]
  return (
    <Pop open={open} onClose={onClose} title="Jump to a date" testId="date-picker">
      <div className="mb-3 flex gap-1.5">{quick.map(([l, d]) => <button key={l} className="pill flex-1 justify-center" aria-pressed={value === d} onClick={() => pick(d)}>{l}</button>)}</div>
      <div className="mb-2 flex items-center">
        <button className="grid h-10 w-10 place-items-center rounded-full text-soft hover:bg-white/[.06] disabled:opacity-25" aria-label="Previous month" disabled={!canPrev} onClick={() => step(-1)}>‹</button>
        <div className="flex flex-1 items-center justify-center gap-1.5 text-[15px] font-bold text-bone" aria-live="polite">{first.toLocaleDateString([], { month: 'long' })}
          {/* Any season ESPN has: jump straight to a year, same month, kept inside min and max */}
          <select aria-label="Year" data-testid="year-select" className="rounded-[8px] bg-white/[.06] px-1.5 py-1 text-[15px] font-bold text-bone" value={month.slice(0, 4)} onChange={e => { const m = `${e.target.value}${month.slice(4)}`; setMonth(m < min.slice(0, 6) ? min.slice(0, 6) : m > max.slice(0, 6) ? max.slice(0, 6) : m) }}>
            {Array.from({ length: +max.slice(0, 4) - +min.slice(0, 4) + 1 }, (_, i) => +max.slice(0, 4) - i).map(y => <option key={y} value={y}>{y}</option>)}
          </select></div>
        <button className="grid h-10 w-10 place-items-center rounded-full text-soft hover:bg-white/[.06] disabled:opacity-25" aria-label="Next month" disabled={!canNext} onClick={() => step(1)}>›</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center" role="grid">
        {WD.map((w, i) => <div key={i} className="pb-1 text-[11px] font-semibold text-mute">{w}</div>)}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />
          const off = d < min || d > max, on = d === value, now = d === today
          return (
            <button key={d} disabled={off} onClick={() => pick(d)} aria-pressed={on} aria-label={dateOfYmd(d).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}
              className={`num aspect-square min-h-[40px] rounded-full text-[14px] font-semibold transition-colors disabled:text-white/15 ${on ? 'bg-brand text-black' : now ? 'text-brand ring-1 ring-inset ring-brand/50' : 'text-soft hover:bg-white/[.06]'}`}>
              {+d.slice(6)}
            </button>
          )
        })}
      </div>
      <p className="mt-3 px-1 text-[11.5px] leading-snug text-mute">Past days show finals with full box scores and plays. Future days show the schedule.</p>
    </Pop>
  )
}

/** NFL weeks of this season or last, as a grid */
export function WeekPicker({ open, onClose, value, current, season, onPick }: { open: boolean; onClose(): void; value: NflWeek | null; current: NflWeek | null; season: number; onPick(w: NflWeek): void }) {
  const [year, setYear] = useState(value?.year ?? season)
  useEffect(() => { if (open) setYear(value?.year ?? season) }, [open, value, season])
  const pick = (w: NflWeek) => { onPick(w); onClose() }
  const later = (w: NflWeek) => !!current && w.year === current.year && (w.type > current.type || (w.type === current.type && w.week > current.week))
  return (
    <Pop open={open} onClose={onClose} title="Pick a week" testId="week-picker">
      <div className="mb-3 flex gap-1.5">{[season, season - 1].map(y => <button key={y} className="pill flex-1 justify-center" aria-pressed={year === y} onClick={() => setYear(y)}>{y === season ? 'This season' : `${y} season`}</button>)}</div>
      <div className="grid grid-cols-3 gap-1.5">
        {nflWeeks(year).map(w => {
          const on = sameWeek(w, value ?? current)
          return (
            <button key={`${w.type}-${w.week}`} onClick={() => pick(w)} aria-pressed={on}
              className={`min-h-[44px] rounded-[10px] px-2 text-[13px] font-semibold transition-colors ${on ? 'bg-brand text-black' : sameWeek(w, current) ? 'text-brand ring-1 ring-inset ring-brand/50' : later(w) ? 'bg-white/[.025] text-mute hover:bg-white/[.06]' : 'bg-white/[.045] text-soft hover:bg-white/[.08]'}`}>
              {nflWeekLabel(w)}
            </button>
          )
        })}
      </div>
    </Pop>
  )
}
