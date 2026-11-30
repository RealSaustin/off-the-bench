import type { ReactNode } from 'react'
import { TeamDot } from '../../ui'

/**
 * Shared pieces of the one game live replay, used by the court (NBA, CBB) and the field (NFL).
 * Nothing here ever shows what has not happened yet: the timeline only draws events already played, and you can only scrub back
 * to them, never ahead.
 */

export interface TlEvent { id: string | number; at: number; color: string; big?: boolean; label: string }

export function Timeline({ events, pos, reach, onSeek, startLabel, testId = 'replay-timeline' }: { events: TlEvent[]; pos: number; reach: number; onSeek(at: number): void; startLabel: string; testId?: string }) {
  const c = (v: number) => Math.max(0, Math.min(1, v))
  const p = c(pos), r = c(reach)
  return (
    <div className="flex items-center gap-2.5" data-testid={testId}>
      <span className="num shrink-0 text-[11.5px] font-bold text-mute">{startLabel}</span>
      <div className="relative h-8 min-w-0 flex-1">
        <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-ink-700" />
        <div className="absolute left-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-ink-500" style={{ width: `${r * 100}%` }} />
        <div className="absolute left-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-brand" style={{ width: `${p * 100}%` }} />
        {events.filter(e => e.at <= r + 1e-6).map(e => (
          <button key={e.id} title={e.label} aria-label={`Go to ${e.label}`} onClick={() => onSeek(e.at)}
            className="absolute top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-line"
            style={{ left: `${c(e.at) * 100}%`, width: e.big ? 13 : 9, height: e.big ? 13 : 9, background: e.color, boxShadow: e.big ? '0 0 0 2px #0090e8' : undefined }} />
        ))}
        <span className="pointer-events-none absolute top-1/2 z-20 h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-line bg-bone shadow-[0_0_10px_rgba(255,255,255,.45)]" style={{ left: `${p * 100}%` }} />
        <input type="range" min={0} max={1000} value={Math.round(p * 1000)} aria-label="Scrub back through the plays so far"
          onChange={e => onSeek(Math.min(r, Number(e.target.value) / 1000))}
          className="absolute inset-0 z-0 h-full w-full cursor-pointer opacity-0" />
      </div>
    </div>
  )
}

export type CalloutTone = 'brand' | 'bone' | 'bad' | 'dark'
const TONE: Record<CalloutTone, string> = {
  brand: 'border-brand text-brand shadow-[0_0_24px_rgba(0,144,232,.55),inset_0_0_18px_rgba(0,144,232,.25)]',
  bone: 'border-bone text-bone shadow-[0_0_20px_rgba(244,244,238,.35)]',
  bad: 'border-bad text-bad shadow-[0_0_22px_rgba(255,77,77,.5)]',
  dark: 'border-ink-500 text-soft',
}
/** The big play callout over the stage: TOUCHDOWN, AND ONE, INTERCEPTED */
export function Callout({ title, sub, tone }: { title: string; sub?: string; tone: CalloutTone }) {
  return (
    <div className={`banner-pop rounded-xl border bg-ink-950/90 px-3 py-1 text-center backdrop-blur-sm sm:px-6 sm:py-2 ${TONE[tone]}`}>
      <div className="display text-[16px] leading-tight tracking-wide sm:text-[30px]">{title}</div>
      {sub && <div className="text-[10.5px] font-semibold text-bone/85 sm:text-[12.5px]">{sub}</div>}
    </div>
  )
}

/** Down and distance (or quarter and possession) pill beside the latest play */
export function PlayStrip({ pill, text, tags }: { pill: string; text: ReactNode; tags?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-line bg-ink-850 px-2.5 py-2" data-testid="play-strip">
      {pill && <span className="tag num">{pill}</span>}
      <span className="min-w-0 flex-1 text-[13px] font-semibold leading-snug">{text}</span>
      {tags}
    </div>
  )
}

export type DeckTab = 'pbp' | 'box' | 'props'
export function DeckTabs({ value, onChange }: { value: DeckTab; onChange(v: DeckTab): void }) {
  const T: { id: DeckTab; label: string }[] = [{ id: 'pbp', label: 'Play-by-play' }, { id: 'box', label: 'Box score' }, { id: 'props', label: 'Props' }]
  return (
    <div role="tablist" aria-label="Replay panels" className="flex gap-1 border-b border-ink-700 px-2 pt-1.5">
      {T.map(t => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)} data-testid={`deck-${t.id}`}
          className={`display-sm min-h-[40px] flex-1 border-b px-2 text-[13px] ${value === t.id ? 'border-brand text-bone' : 'border-transparent text-mute hover:text-soft'}`}>{t.label}</button>
      ))}
    </div>
  )
}

export type Badge = 'TD' | 'FG' | 'INT' | 'FUM' | 'FLAG' | '3PT' | 'AND1' | 'BLK' | 'STL' | 'RUN' | 'SAF'
const BADGE: Record<Badge, string> = {
  TD: 'border-good text-good', FG: 'border-bone text-bone', SAF: 'border-good text-good', INT: 'border-bad text-bad', FUM: 'border-bad text-bad', FLAG: 'border-warn text-warn',
  '3PT': 'border-brand text-brand', AND1: 'border-brand text-brand', BLK: 'border-bone text-bone', STL: 'border-bone text-bone', RUN: 'border-brand text-brand',
}
export function FeedItem({ clock, text, sub, color, badge, first }: { clock: string; text: ReactNode; sub?: string; color: string; badge?: Badge; first?: boolean }) {
  return (
    <div className={`flex items-start gap-2 rounded-lg px-2 py-1.5 text-[12.5px] ${first ? 'bg-ink-700/70' : ''}`}>
      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold leading-snug">{text}</span>
        <span className="num block text-[11px] text-mute">{clock}{sub ? ` · ${sub}` : ''}</span>
      </span>
      {badge && <span className={`shrink-0 rounded-md border bg-ink-950 px-1.5 text-[10.5px] font-extrabold ${BADGE[badge]}`}>{badge}</span>}
    </div>
  )
}

export interface PropRow { id: string; name: string; team: string; color: string; label: string; line: number; cur: number; simP: number }
/** Sim hit chance for a few headline props, with this game's running total against the line. HIT once it clears. */
export function PropsPanel({ rows, final }: { rows: PropRow[]; final: boolean }) {
  if (!rows.length) return <div className="p-4 text-[12.5px] text-mute">Props show once this game's 10,000 run sim has finished.</div>
  return (
    <div className="divide-y divide-ink-700/60" data-testid="replay-props">
      <div className="px-3 pb-1 pt-2.5 text-[12px] font-semibold text-mute">Prop hit rates · sim over the full game</div>
      {rows.map(r => {
        const hit = r.cur > r.line
        const missed = final && !hit
        return (
          <div key={r.id} className="px-3 py-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5"><b className="truncate text-[14px]">{r.name}</b><span className="shrink-0 text-[10.5px] font-bold text-mute">{r.team}</span>{hit && <span className="shrink-0 rounded-md border border-good bg-ink-950 px-1.5 text-[10px] font-extrabold text-good" data-testid="prop-hit">HIT</span>}{missed && <span className="shrink-0 rounded-md border border-ink-500 px-1.5 text-[10px] font-extrabold text-mute">MISS</span>}</div>
                <div className="num text-[12px] text-soft">O {r.line} {r.label} · now <b className="text-bone">{r.cur}</b></div>
              </div>
              <div className="shrink-0 text-right"><div className="text-[11px] font-semibold text-mute">Sim hit</div><div className="display num text-[24px] text-brand">{Math.round(r.simP * 100)}%</div></div>
            </div>
            <div className="mt-1.5 h-[5px] overflow-hidden rounded-full bg-ink-950"><div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.min(100, (r.cur / Math.max(0.5, r.line)) * 100)}%`, background: hit ? '#34d982' : r.color }} /></div>
          </div>
        )
      })}
      <div className="px-3 py-2 text-[11px] leading-snug text-mute">Sim hit is the share of the full 10,000 run sim that cleared each line. This one game is a single draw, so it can land anywhere.</div>
    </div>
  )
}

/** The scoreboard header: team, score, clock, and a small status line */
export function ScoreHeader({ home, away, clock, period, status }: { home: { abbr: string; color: string; score: number; ball?: boolean }; away: { abbr: string; color: string; score: number; ball?: boolean }; clock: ReactNode; period: string; status?: ReactNode }) {
  const Side = ({ t, right }: { t: typeof home; right?: boolean }) => (
    <div className={`flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 sm:px-4 ${right ? 'flex-row-reverse text-right' : ''}`}>
      <TeamDot abbr={t.abbr} color={t.color} size={38} />
      <span className="display num text-[38px] leading-none sm:text-[44px]">{t.score}</span>
      <span className={`h-2 w-2 shrink-0 rounded-full ${t.ball ? 'bg-brand' : 'bg-transparent'}`} aria-label={t.ball ? 'Has the ball' : undefined} />
    </div>
  )
  return (
    <div className="panel flex items-stretch overflow-hidden !bg-ink-950" data-testid="scorestrip">
      <Side t={away} />
      <div className="flex min-w-[92px] flex-col items-center justify-center border-x border-ink-700 px-2 py-1.5 sm:min-w-[120px]">
        <span className="rounded-md bg-ink-800 px-1.5 text-[10.5px] font-extrabold text-brand num">{period}</span>
        <span className="display num text-[24px] leading-none sm:text-[28px]">{clock}</span>
        {status && <span className="mt-0.5 max-w-[140px] truncate text-[10.5px] font-semibold text-mute">{status}</span>}
      </div>
      <Side t={home} right />
    </div>
  )
}
