import { useState } from 'react'
import { Spinner } from '../ui'
import { pctText } from '../markets'
import { isOutStatus, statusChip } from '../lib/status'
import { dropOutletCredit } from '../lib/credit'

/** One player on a game's In/Out list */
export interface LineupRow {
  id: string
  name: string
  /** Position or role (QB1, WR2, LB ...) */
  role?: string
  /** ESPN's status word when he is on the report (Out, Doubtful, Questionable, IR ...) */
  status?: string
  /** In by default (the ESPN report's lineup) */
  defIn: boolean
  /** In right now */
  isIn: boolean
  /** False when there is nothing to play him with (no profile) */
  canIn: boolean
  /** Nothing in the sim depends on him (an offensive lineman, a player outside the rotation), so there is no switch */
  locked?: boolean
  /** The user switched him, so he differs from the default */
  switched: boolean
  /** His role moved because of someone else's switch */
  moved?: boolean
  /** Usage now, and the default when it moved (minutes, target share, snap share) */
  detail?: string
  title?: string
}
export interface LineupTeam { abbr: string; name: string; color: string; report: LineupRow[]; healthy: LineupRow[] }

const tone = (s?: string) => !s ? '' : isOutStatus(s) || /^(injured|no games)/i.test(s) ? 'border-bad/40 bg-bad/15 text-bad' : /^quest/i.test(s) ? 'border-warn/40 bg-warn/12 text-warn' : 'border-brand/30 bg-brand/10 text-brand'
const short = statusChip

/** The In/Out switch: a two sided toggle with a real switch role, 44px tall on touch */
export function InOutSwitch({ isIn, onChange, disabled, name, title }: { isIn: boolean; onChange(v: boolean): void; disabled?: boolean; name: string; title?: string }) {
  return (
    <button
      type="button" role="switch" aria-checked={isIn} aria-label={`${name}: ${isIn ? 'In' : 'Out'}. Switch to ${isIn ? 'Out' : 'In'}`} disabled={disabled} title={title}
      data-testid={`io-${name.replace(/[^A-Za-z]/g, '')}`} onClick={() => onChange(!isIn)}
      className="relative inline-flex h-[30px] w-[86px] shrink-0 items-center rounded-full border border-line bg-ink-950 p-0.5 text-[11px] font-extrabold uppercase tracking-wider disabled:cursor-not-allowed disabled:opacity-40"
    >
      <span className={`absolute top-0.5 bottom-0.5 w-[39px] rounded-full transition-all ${isIn ? 'left-0.5 bg-brand' : 'left-[41px] bg-bad'}`} />
      <span className={`relative z-[1] w-1/2 text-center ${isIn ? 'text-brand-ink' : 'text-mute'}`}>In</span>
      <span className={`relative z-[1] w-1/2 text-center ${!isIn ? 'text-white' : 'text-mute'}`}>Out</span>
    </button>
  )
}

/** Shown in a game's header while any switch differs from the ESPN report */
export function CustomLineupChip({ count, onReset, pending }: { count: number; onReset(): void; pending?: boolean }) {
  if (!count) return null
  return (
    <span data-testid="custom-lineup" className="chip !gap-2 !border-line !bg-brand !py-0.5 !pr-1 !text-[11.5px] !text-brand-ink">
      Custom lineup · {count} {count === 1 ? 'change' : 'changes'}
      {pending && <Spinner className="!h-3 !w-3" />}
      <button data-testid="lineup-reset" className="rounded-md border border-line bg-ink-950 px-2 py-0.5 text-[11px] font-bold text-bone hover:bg-ink-700" onClick={onReset}>Reset</button>
    </span>
  )
}

function Row({ r, onToggle }: { r: LineupRow; onToggle(id: string, toIn: boolean): void }) {
  const hi = r.switched ? 'border-l-brand bg-brand/12' : r.moved ? 'border-l-brand/50 bg-brand/[0.05]' : 'border-l-transparent'
  return (
    <li data-testid="lineup-row" data-switched={r.switched ? '1' : undefined} className={`flex items-center gap-2 border-b border-[#2a2a28] border-l-[4px] py-2 pl-2 pr-1 last:border-b-0 ${hi}`}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] font-semibold leading-tight">
          <span className="truncate">{r.name}</span>
          {r.role && <span className="text-[11px] font-medium text-mute">{r.role}</span>}
          {r.status && <span className={`chip !px-1.5 !py-0 !text-[10px] border ${tone(r.status)}`} title={r.title}>{short(r.status)}</span>}
        </div>
        {(r.detail || r.switched) && (
          <div className="mt-0.5 text-[11.5px] leading-snug text-soft">
            {r.detail && <span className={r.moved || r.switched ? 'font-semibold text-brand' : ''}>{dropOutletCredit(r.detail)}</span>}
            {r.switched && <span className="text-mute">{r.detail ? ' · ' : ''}Default: {r.defIn ? 'In' : 'Out'} (injury report)</span>}
          </div>
        )}
      </div>
      <InOutSwitch name={r.name} isIn={r.isIn} disabled={r.locked || (!r.isIn && !r.canIn)} title={r.locked ? 'Not modeled individually, so the switch would not change anything' : !r.isIn && !r.canIn ? 'No stats profile to play him with' : undefined} onChange={v => onToggle(r.id, v)} />
    </li>
  )
}

/**
 * A game's In/Out list for both teams: the injury report first, then the healthy players who can be switched Out. Defaults follow ESPN:
 * Questionable and Probable play, Out, Doubtful and IR do not. Every switch re runs the game's sim in the browser.
 */
export function LineupPanel({ teams, onToggle, count, onReset, pending, note, impact, defaultOpen }: { teams: LineupTeam[]; onToggle(id: string, toIn: boolean): void; count: number; onReset(): void; pending?: boolean; note?: string; impact?: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(count > 0 || !!defaultOpen)
  const [all, setAll] = useState<Record<string, boolean>>({})
  const reported = teams.reduce((a, t) => a + t.report.length, 0)
  return (
    <section data-testid="lineup-panel" className="panel mt-4 overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-ink-850 px-3 py-2 sm:px-4">
        <button className="flex min-h-[40px] flex-1 items-center gap-2 text-left" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="lineup-toggle">
          <span className="display-sm text-[15px] text-bone">Injuries and lineup</span>
          <span className="text-[12px] text-mute">{reported} on the report · switch anyone In or Out</span>
          <span className={`ml-auto text-brand transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden>▾</span>
        </button>
        <CustomLineupChip count={count} onReset={onReset} pending={pending} />
      </header>
      {impact}
      {open && (
        <div className="px-3 pb-3 pt-2 sm:px-4">
          <p className="mb-2 text-[12px] leading-snug text-soft">{note ?? 'Defaults follow the injury report: Questionable plays; Out, Doubtful, IR and suspended players sit.'} Flipping a switch re runs all 10,000 sims here in your browser, and every prop, side and total updates.</p>
          <div className="grid gap-3 md:grid-cols-2">
            {teams.map(t => (
              <div key={t.abbr} className="min-w-0 rounded-xl border border-line bg-ink-900">
                <div className="flex items-center gap-2 border-b border-line px-3 py-1.5"><span className="h-3 w-3 rounded-full border border-line" style={{ background: t.color }} /><span className="display-sm text-[13px]">{t.name}</span></div>
                <ul className="px-1">
                  {t.report.length === 0 && <li className="px-2 py-2 text-[12px] text-mute">Nobody on the injury report</li>}
                  {t.report.map(r => <Row key={r.id} r={r} onToggle={onToggle} />)}
                </ul>
                {!all[t.abbr] && t.healthy.some(r => r.switched) && <ul className="border-t border-line px-1">{t.healthy.filter(r => r.switched).map(r => <Row key={r.id} r={r} onToggle={onToggle} />)}</ul>}
                {t.healthy.length > 0 && (
                  <>
                    <button className="w-full border-t border-line px-3 py-2 text-left text-[12px] font-bold text-brand hover:bg-ink-800" aria-expanded={!!all[t.abbr]} onClick={() => setAll(a => ({ ...a, [t.abbr]: !a[t.abbr] }))} data-testid={`lineup-more-${t.abbr}`}>
                      {all[t.abbr] ? 'Hide' : 'Show'} healthy players ({t.healthy.length})
                    </button>
                    {all[t.abbr] && <ul className="px-1">{t.healthy.map(r => <Row key={r.id} r={r} onToggle={onToggle} />)}</ul>}
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

/** The default lineup's number beside the custom one, only when it moved */
export function Was({ now, was, pct = false }: { now: number; was: number | null | undefined; pct?: boolean }) {
  if (was === undefined) return null
  if (was === null) return <span data-testid="prop-was" className="ml-1 text-[10.5px] font-bold text-brand">new</span>
  const d = now - was
  if (pct ? Math.abs(d) < 0.01 : Math.abs(d) < Math.max(0.05, Math.abs(was) * 0.02)) return null
  return <span data-testid="prop-was" className="ml-1 whitespace-nowrap text-[10.5px] font-bold text-brand" title="With the injury report lineup">{d > 0 ? '▲' : '▼'} was {pct ? pctText(was) : was.toFixed(1)}</span>
}

