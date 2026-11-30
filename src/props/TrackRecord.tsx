import { useEffect, useMemo, useState } from 'react'
import { Sheet } from '../components/Sheet'
import { asset } from '../ui'
import { hubClient } from '../hub/data'
import { cloneTrack, gradeTrackFromSummaries, pendingGradeGames } from './gradeLive'
import { trackDay, trackDays, type DayRecord, type TrackFile } from './track'

const OVER = '#34d982', UNDER = '#ff4d4d'
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
const lbl = 'text-[10.5px] font-bold uppercase tracking-[.08em] text-bone'

function dayName(day: string, now = Date.now()) {
  const today = trackDay(new Date(now).toISOString())
  const y = trackDay(new Date(now - 864e5).toISOString())
  if (day === today) return 'Today'
  if (day === y) return 'Yesterday'
  return new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

/** The logged file for a sport. `force` drops the in-memory copy so a later bake can land. Fetch skips the HTTP cache so a stale CDN or service-worker copy cannot keep yesterday on Pending. */
const cache = new Map<string, Promise<TrackFile | null>>()
export function loadTrack(sport: string, force = false) {
  if (force) cache.delete(sport)
  let p = cache.get(sport)
  if (!p) {
    p = fetch(asset(`data/proptrack/${sport}.json`), { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null)
    cache.set(sport, p)
  }
  return p
}

async function loadAndGrade(sport: string, force = false): Promise<TrackFile | null> {
  const raw = await loadTrack(sport, force)
  if (!raw || raw.v !== 1) return raw
  if (!pendingGradeGames(raw).length) return raw
  const next = cloneTrack(raw)
  await gradeTrackFromSummaries(next, url => hubClient.getJson(url, { fresh: true }))
  return next
}

function Result({ r, v }: { r?: number; v?: number }) {
  if (r === undefined) return <span className="text-[11.5px] font-semibold text-mute">Pending</span>
  if (r === -1) return <span className="text-[11.5px] font-semibold text-mute">Did not play</span>
  const tone = r === 1 ? OVER : r === 0 ? UNDER : '#c4c0b6'
  return (
    <span className="flex items-center gap-1.5">
      <span className="num text-[13px] font-extrabold text-bone">{v !== undefined ? fmt(v) : ''}</span>
      <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-black" style={{ background: `${tone}26`, color: tone }} aria-label={r === 1 ? 'Hit' : r === 0 ? 'Miss' : 'Push'}>{r === 1 ? '✓' : r === 0 ? '✕' : 'P'}</span>
    </span>
  )
}

const score = (d: DayRecord) => (d.graded ? `${d.hits}/${d.graded}` : 'Grading')

/** "Yesterday's top props 7/10": the last finished day's logged Top props and how each one did in the box score */
export default function TrackRecord({ sport }: { sport: string }) {
  const [file, setFile] = useState<TrackFile | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState(false)
  const [idx, setIdx] = useState(0)
  useEffect(() => {
    let on = true
    const run = (force = false) => loadAndGrade(sport.toLowerCase(), force).then(f => { if (on) { setFile(f); setLoaded(true) } }, () => { if (on) setLoaded(true) })
    run()
    // Recheck every five minutes so a late box or a newer bake can fill in leftover pending rows
    const t = setInterval(() => run(true), 5 * 60_000)
    return () => { on = false; clearInterval(t) }
  }, [sport])
  const days = useMemo(() => trackDays(file).slice(0, 7), [file])
  // Same box as the pill while the file loads, so the list under it does not jump down when it lands
  if (!loaded) return <div aria-hidden="true" data-testid="track-pill-slot" className="gl-pill invisible flex w-full items-center gap-2 rounded-[12px] border px-3 py-2"><span className={lbl}>Top props</span><span className="num text-[13px] font-extrabold">0</span></div>
  if (!days.length) return null
  const d0 = days[0], d = days[Math.min(idx, days.length - 1)]
  return (
    <>
      <button type="button" onClick={() => { setIdx(0); setOpen(true) }} data-testid="track-pill"
        className="gl-pill flex w-full items-center gap-2 rounded-[12px] border border-white/[.06] bg-white/[.025] px-3 py-2 text-left hover:bg-white/[.05]">
        <span className={lbl}>{dayName(d0.day)}'s top props</span>
        <span className="num text-[13px] font-extrabold text-bone" data-testid="track-score">{score(d0)}</span>
        {d0.pending > 0 && d0.graded > 0 && <span className="text-[11px] text-mute">{d0.pending} pending</span>}
        <svg viewBox="0 0 24 24" className="ml-auto h-4 w-4 text-mute" aria-hidden><path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" /></svg>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Top props record">
        <div className="space-y-3 px-2 pb-3" data-testid="track-sheet">
          {days.length > 1 && (
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto" role="group" aria-label="Day">
              {days.map((x, i) => (
                <button key={x.day} type="button" aria-pressed={i === idx} onClick={() => setIdx(i)}
                  className={`gl-pill shrink-0 rounded-full border px-3 py-[6px] text-[12px] font-bold ${i === idx ? 'border-white/30 bg-white/[.10] text-bone' : 'border-white/[.07] bg-white/[.03] text-soft'}`}>
                  {dayName(x.day)} <span className="num text-mute">{score(x)}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex items-baseline justify-between px-1">
            <span className={lbl}>{dayName(d.day)}</span>
            <span className="num text-[13px] font-extrabold text-bone">{d.graded ? `${d.hits} of ${d.graded} hit` : 'Grading'}</span>
          </div>
          <ul className="divide-y divide-white/[.06] overflow-hidden rounded-[14px] border border-white/[.07] bg-white/[.025]" data-testid="track-list">
            {d.picks.map(p => (
              <li key={p.k} className="flex items-center gap-3 px-3 py-2.5" data-testid="track-row">
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-[14px]">{p.name}</b>
                  <span className="num block truncate text-[12px] text-soft">
                    <span className="font-bold" style={{ color: p.side === 'over' ? OVER : UNDER }}>{p.side === 'over' ? 'Over' : 'Under'}</span> {fmt(p.line)} {p.ml}
                    <span className="text-mute"> · {p.team} {p.home ? 'vs' : '@'} {p.opp} · sim {Math.round(p.simP * 100)}%</span>
                  </span>
                </span>
                <Result r={p.r} v={p.v} />
              </li>
            ))}
          </ul>
          <p className="px-1 text-[11.5px] leading-snug text-mute">Logged before tip with the same sims and lines the list showed, then graded from the final box score. Pushes and players who sat do not count.</p>
        </div>
      </Sheet>
    </>
  )
}
