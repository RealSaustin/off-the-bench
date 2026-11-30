import { useEffect, useState } from 'react'

/** Official full names. Unknown codes fall back to the code itself. */
export const BOOK_NAME: Record<string, string> = {
  DK: 'DraftKings', FD: 'FanDuel', MGM: 'BetMGM', CZR: 'Caesars', FAN: 'Fanatics',
  SCR: 'theScore', PP: 'PrizePicks', UD: 'Underdog', P6: 'Pick6',
  KAL: 'Kalshi', PLY: 'Polymarket', NOV: 'Novig', PRX: 'Prophet Exchange',
  UDP: 'Underdog Prediction Market',
}
/** Local copies of official marks, under public/books. Missing codes use the abbreviation. */
export const BOOK_LOGO: Record<string, string> = {
  DK: '/books/dk.png', FD: '/books/fd.png', MGM: '/books/mgm.png', CZR: '/books/czr.png',
  FAN: '/books/fan.png', SCR: '/books/scr.png', PP: '/books/pp.png', UD: '/books/ud.png',
  P6: '/books/p6.png', KAL: '/books/kal.png', PLY: '/books/ply.png', NOV: '/books/nov.png', PRX: '/books/prx.png',
}

/** Official book or app mark, with the abbreviation if the image is missing or fails to load. */
export function BookMark({ book, size = 18, name = 'none', className = '' }: {
  book: string
  size?: number
  /** none: logo only (name is the alt text and the title). short / full: logo plus the code or the full name, alt left empty. */
  name?: 'none' | 'short' | 'full'
  className?: string
}) {
  const src = BOOK_LOGO[book]
  const full = BOOK_NAME[book] ?? book
  const [ok, setOk] = useState(!!src)
  useEffect(() => setOk(!!src), [src, book])
  const label = name === 'full' ? full : name === 'short' ? book : null
  const fallback = (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-[5px] bg-white/[.1] font-extrabold leading-none text-bone"
      style={{ width: size, height: size, fontSize: Math.max(8, Math.round(size * 0.38)) }}
      aria-hidden={!!label}
    >{book}</span>
  )
  const mark = ok && src ? (
    <img
      src={src}
      alt={label ? '' : full}
      width={size}
      height={size}
      className="shrink-0 rounded-[5px] object-contain"
      onError={() => setOk(false)}
    />
  ) : fallback
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} title={full} data-book={book}>
      {mark}
      {label && <span className="min-w-0 truncate">{label}</span>}
    </span>
  )
}
