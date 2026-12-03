import { useState } from 'react'
import { BookMark } from '../../odds/BookMark'
import { modalMainLine, priceText, type RealLine } from '../../odds/realOdds'
import { splitOffers, type Offer } from '../../odds/offerMatch'
import { usePhone } from '../Sheet'

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))

function Row({ o, off }: { o: Offer; off: boolean }) {
  const b = o.b
  return (
    <div className={`flex items-center gap-2 px-2.5 py-[7px] text-[12px] ${off ? 'opacity-80' : ''}`}
      data-testid={o.alt ? 'book-alt' : 'book-row'} data-book={o.book} data-alt={o.alt ? '1' : '0'} data-match={off ? '0' : '1'}>
      <BookMark book={o.book} size={14} />
      <span className="min-w-0 flex-1 truncate font-semibold text-soft">
        {o.book}
        {o.alt ? <span className="ml-1.5 rounded-[4px] border border-white/15 px-1 py-px text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-mute">Alt line</span> : null}
      </span>
      <span className={`num shrink-0 font-extrabold ${off ? 'text-soft' : 'text-bone'}`}>{fmt(b.line)}</span>
      <span className="num w-[46px] shrink-0 text-right text-[11.5px] text-soft">{b.over !== null ? `o ${priceText(b.over)}` : ''}</span>
      <span className="num w-[46px] shrink-0 text-right text-[11.5px] text-soft">{b.under !== null ? `u ${priceText(b.under)}` : ''}</span>
    </div>
  )
}

/**
 * Offers for exactly the line shown (same player, stat and line), then every other number listed apart and labeled
 * (another main line or an alt line), never mixed into the comparison. When no book posts the shown line it says so.
 */
export function BookBoard({ real, line, className = '' }: { real: RealLine; line?: number; className?: string }) {
  const phone = usePhone()
  const [open, setOpen] = useState(false)
  const shownLine = line ?? modalMainLine(real.books) ?? real.line
  const sp = splitOffers(real.books, shownLine)
  const shown = phone ? open : true
  const n = sp.same.length
  const summary = n ? `${n === 1 ? '1 offer' : `${n} offers`} at ${fmt(shownLine)}` : `No offer at ${fmt(shownLine)}`
  return (
    <div className={`mt-2 overflow-hidden rounded-[12px] border border-white/[.08] bg-white/[.03] ${className}`} data-testid="book-board" data-line={shownLine}>
      <button type="button" className="flex w-full items-center gap-2 px-2.5 py-2 text-left" aria-expanded={shown} onClick={() => setOpen(o => !o)} data-testid="book-board-toggle">
        <span className="text-[10.5px] font-bold uppercase tracking-[.08em] text-mute">Books</span>
        <span className="num min-w-0 flex-1 truncate text-[11.5px] font-semibold text-soft" data-testid="book-board-summary">
          {summary}{sp.other.length ? ` · ${sp.other.length} at other lines` : ''}
        </span>
        <svg viewBox="0 0 24 24" className={`h-3.5 w-3.5 shrink-0 text-mute transition-transform ${shown ? 'rotate-90' : ''}`} aria-hidden>
          <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </svg>
      </button>
      {shown && (
        <div className="border-t border-white/[.06]" data-testid="book-board-rows">
          {n ? <div className="divide-y divide-white/[.06]">{sp.same.map((o, i) => <Row key={`s-${o.book}-${o.alt}-${i}`} o={o} off={false} />)}</div>
            : <div className="px-2.5 py-2 text-[12px] text-mute" data-testid="book-no-match">No book is offering {fmt(shownLine)} right now, so there is nothing to compare at this line.</div>}
          {sp.other.length > 0 && (
            <>
              <div className="border-t border-white/[.06] px-2.5 pb-1 pt-2 text-[10.5px] font-bold uppercase tracking-[.08em] text-mute">Other lines, not compared</div>
              <div className="divide-y divide-white/[.06]" data-testid="book-other">{sp.other.map((o, i) => <Row key={`o-${o.book}-${o.b.line}-${o.alt}-${i}`} o={o} off />)}</div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
