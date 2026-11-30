import { useEffect, useRef, useState } from 'react'
import { DEFAULT_ODDS, parseLine } from './userLine'

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))

/**
 * One line editor for every research view: tap the number to type, or step it with − and +. The price box takes the American odds
 * from the user's sportsbook app (sign toggle plus a number pad), defaulting to -110. Both are saved by the caller.
 */
export default function LineEditor({ line, step, custom, srcLabel, onLine, onReset, odds, oddsSet, onOdds, label = 'Line' }: {
  line: number
  step: number
  custom: boolean
  /** What the line is when the user has not set one: "L10 median line", "Sim median line" */
  srcLabel: string
  onLine(v: number): void
  onReset(): void
  odds?: number
  oddsSet?: boolean
  onOdds?(v: number | undefined): void
  label?: string
}) {
  const [editing, setEditing] = useState(false)
  const inp = useRef<HTMLInputElement>(null)
  useEffect(() => { if (editing) { inp.current?.focus(); inp.current?.select() } }, [editing])
  const commit = (text: string) => {
    const v = parseLine(text)
    if (v !== undefined && v !== line) onLine(v)
    setEditing(false)
  }
  const stepBtn = 'btn h-11 w-11 shrink-0 !px-0 text-[22px] leading-none'
  return (
    <div className="rounded-[12px] bg-white/[.04] p-2.5" data-testid="line-editor">
      <div className="mb-1.5 flex items-center gap-2 text-[11.5px]">
        <span className="label !text-[11px]">{label}</span>
        <span data-testid="line-src" className={`chip !px-1.5 !py-0 !text-[10.5px] ${custom ? '!border-brand !text-brand' : ''}`}>{custom ? 'Your line' : srcLabel}</span>
        {custom && <button type="button" className="tap ml-auto text-[12px] font-semibold text-soft underline hover:text-bone" onClick={onReset} data-testid="line-reset">Reset</button>}
      </div>
      <div className="flex items-center gap-1.5">
        <button type="button" className={stepBtn} aria-label="Lower the line" onClick={() => onLine(Math.max(0, +(line - step).toFixed(1)))}>−</button>
        {editing ? (
          <input ref={inp} data-testid="line-input" aria-label={label} inputMode="decimal" enterKeyHint="done" defaultValue={fmt(line)}
            className="field num h-11 min-w-0 flex-1 text-center text-[22px] font-extrabold"
            onBlur={e => commit(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') commit((e.target as HTMLInputElement).value); if (e.key === 'Escape') setEditing(false) }} />
        ) : (
          <button type="button" data-testid="line-edit" aria-label={`${label} ${fmt(line)}, tap to type a line`} onClick={() => setEditing(true)}
            className="num h-11 min-w-0 flex-1 rounded-[10px] border border-dashed border-brand/60 bg-ink-950 text-center text-[22px] font-extrabold text-bone">{fmt(line)}</button>
        )}
        <button type="button" className={stepBtn} aria-label="Raise the line" onClick={() => onLine(+(line + step).toFixed(1))}>+</button>
        {onOdds && <OddsBox odds={odds ?? DEFAULT_ODDS} set={!!oddsSet} onOdds={onOdds} />}
      </div>
    </div>
  )
}

function OddsBox({ odds, set, onOdds }: { odds: number; set: boolean; onOdds(v: number | undefined): void }) {
  const neg = odds < 0
  const [text, setText] = useState(String(Math.abs(odds)))
  useEffect(() => { setText(String(Math.abs(odds))) }, [odds])
  const commit = (sign: boolean, t: string) => {
    const n = Number.parseInt(t, 10)
    if (!Number.isFinite(n) || n < 100) { setText(String(Math.abs(odds))); return }
    const v = sign ? -n : n
    if (v !== odds || !set) onOdds(v === DEFAULT_ODDS && !set ? undefined : v)
  }
  return (
    <span className="flex h-11 shrink-0 items-center overflow-hidden rounded-[10px] border border-line bg-ink-950" title="Your price from the sportsbook, American odds">
      <button type="button" data-testid="odds-sign" aria-label={neg ? 'Minus odds, tap for plus' : 'Plus odds, tap for minus'} onClick={() => commit(!neg, text)}
        className="h-full w-7 text-[16px] font-extrabold text-soft hover:text-bone">{neg ? '−' : '+'}</button>
      <input data-testid="odds-input" aria-label="Your odds" inputMode="numeric" enterKeyHint="done" value={text} maxLength={5}
        className={`num h-full w-[46px] bg-transparent pr-1.5 text-[15px] font-bold outline-none ${set ? 'text-bone' : 'text-mute'}`}
        onChange={e => setText(e.target.value.replace(/[^0-9]/g, ''))} onBlur={e => commit(neg, e.target.value)} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
    </span>
  )
}

/** EV line for the user's price: "EV +4.2% at -110 · needs 52.4%" */
export function EvText({ ev, breakEven, odds, p, side, testId = 'user-ev', says = 'sim says' }: { ev: number; breakEven: number; odds: number; p: number; side?: string; testId?: string; says?: string }) {
  const tone = ev > 0.02 ? 'text-good' : ev < -0.02 ? 'text-bad' : 'text-soft'
  return (
    <div className="mt-1.5 text-[12px] leading-snug text-mute" data-testid={testId}>
      {side ? <>{side} at your </> : 'At your '}<b className="num text-bone">{odds > 0 ? `+${odds}` : odds}</b>: model EV <b className={`num ${tone}`}>{ev >= 0 ? '+' : ''}{(ev * 100).toFixed(1)}%</b> · needs <b className="num text-bone">{(breakEven * 100).toFixed(1)}%</b>, {says} <b className="num text-bone">{(p * 100).toFixed(1)}%</b>
    </div>
  )
}
