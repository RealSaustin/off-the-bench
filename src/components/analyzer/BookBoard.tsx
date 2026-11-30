import { useState } from 'react'
import { BookMark } from '../../odds/BookMark'
import { modalMainLine, priceText, type RealBook, type RealLine } from '../../odds/realOdds'
import { usePhone } from '../Sheet'

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))

function Row({ b, alt, headline }: { b: RealBook; alt?: boolean; headline: number }) {
  const off = b.line !== headline
  return (
    <div
      className={`flex items-center gap-2 px-2.5 py-[7px] text-[12px] ${alt ? 'bg-white/[.02] pl-8' : ''}`}
      data-testid={alt ? 'book-alt' : 'book-row'}
      data-book={b.book}
      data-alt={alt ? '1' : '0'}
    >
      {alt
        ? <span className="w-[14px] shrink-0" />
        : <BookMark book={b.book} size={14} />}
      <span className="min-w-0 flex-1 truncate font-semibold text-soft">
        {alt ? <span className="mr-1 rounded-[4px] border border-white/15 px-1 py-px text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-mute">Alt</span> : null}
        {alt ? '' : b.book}
      </span>
      <span className={`num shrink-0 font-extrabold ${off ? 'text-soft' : 'text-bone'}`}>{fmt(b.line)}</span>
      <span className="num w-[46px] shrink-0 text-right text-[11.5px] text-soft">{b.over !== null ? `o ${priceText(b.over)}` : ''}</span>
      <span className="num w-[46px] shrink-0 text-right text-[11.5px] text-soft">{b.under !== null ? `u ${priceText(b.under)}` : ''}</span>
    </div>
  )
}

/** Every book's main number and prices, plus that book's alt lines (labeled, not in the headline). Compact and collapsed on a phone. */
export function BookBoard({ real, className = '' }: { real: RealLine; className?: string }) {
  const phone = usePhone()
  const [open, setOpen] = useState(false)
  const headline = modalMainLine(real.books) ?? real.line
  const alts = real.books.reduce((n, b) => n + (b.alts?.length ?? 0), 0)
  const shown = phone ? open : true
  const n = real.books.length
  const label = n === 1 ? '1 book' : `${n} books`
  return (
    <div className={`mt-2 overflow-hidden rounded-[12px] border border-white/[.08] bg-white/[.03] ${className}`} data-testid="book-board" data-line={headline}>
      <button
        type="button"
        className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
        aria-expanded={shown}
        onClick={() => setOpen(o => !o)}
        data-testid="book-board-toggle"
      >
        <span className="text-[10.5px] font-bold uppercase tracking-[.08em] text-mute">Books</span>
        <span className="num min-w-0 flex-1 truncate text-[11.5px] font-semibold text-soft">
          most at {fmt(headline)} · {label}{alts ? ` · ${alts} alt` : ''}
        </span>
        <svg viewBox="0 0 24 24" className={`h-3.5 w-3.5 shrink-0 text-mute transition-transform ${shown ? 'rotate-90' : ''}`} aria-hidden>
          <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </svg>
      </button>
      {shown && (
        <div className="divide-y divide-white/[.06] border-t border-white/[.06]" data-testid="book-board-rows">
          {real.books.map(b => (
            <div key={b.bookId}>
              <Row b={b} headline={headline} />
              {(b.alts ?? []).map((a, i) => <Row key={`${b.bookId}-alt-${a.line}-${i}`} b={a} alt headline={headline} />)}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
