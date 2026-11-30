import { createContext, Fragment, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { fair, pctText } from './markets'
import { teamLogo } from './logos'
import { Select } from './components/Sheet'

export const asset = (p: string) => `${import.meta.env.BASE_URL}${p}`
export const LOGO = asset('brand/wordmark-480.webp')

/** Header mark: the full OFF THE BENCH plate (wordmark-full), labelled for screen readers */
export function Logo({ height = 44 }: { height?: number }) {
  return (
    <span className="brand-glow flex items-center" data-testid="brand-logo" role="img" aria-label="Off the Bench">
      <img src={asset('brand/wordmark-240.webp')} srcSet={`${asset('brand/wordmark-240.webp')} 240w, ${asset('brand/wordmark-480.webp')} 480w`} sizes={`${Math.round(height * 1.82)}px`} alt="" width={Math.round(height * 1.82)} height={height} style={{ height, width: 'auto' }} className="block shrink-0 select-none" draggable={false} data-testid="wordmark" />
    </span>
  )
}
/** The OTB badge (blue and black), for compact spots */
export function OtbBadge({ size = 28, className = '' }: { size?: number; className?: string }) {
  return <img src={asset('brand/badge-blue-black-96.webp')} srcSet={`${asset('brand/badge-blue-black-96.webp')} 96w, ${asset('brand/badge-blue-black-192.webp')} 192w`} sizes={`${Math.round(size * 1.88)}px`} alt="" width={Math.round(size * 1.88)} height={size} style={{ height: size, width: 'auto' }} className={`block shrink-0 select-none ${className}`} draggable={false} data-testid="otb-badge" />
}
/** The new raccoon mascot (head, blue outline), for roomy spots: sign-in, About, empty states and loading */
export function Mascot({ size = 96, className = '', eager = false }: { size?: number; className?: string; eager?: boolean }) {
  const w = Math.round(size * 1.095)
  return <img src={asset('brand/raccoon-320.webp')} srcSet={`${asset('brand/raccoon-160.webp')} 160w, ${asset('brand/raccoon-320.webp')} 320w, ${asset('brand/raccoon-640.webp')} 640w`} sizes={`${w}px`} alt="" width={w} height={size} style={{ height: size, width: 'auto' }} loading={eager ? 'eager' : 'lazy'} decoding="async" className={`block select-none ${className}`} draggable={false} data-testid="mascot" />
}

export function Spinner({ className = '' }: { className?: string }) {
  return <span role="status" aria-label="Working" className={`inline-block h-3.5 w-3.5 animate-spin rounded-full border border-brand/30 border-t-brand ${className}`} />
}

/** Width of an element in CSS pixels, so a chart can draw at real size on a phone instead of shrinking its type. 0 until measured. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  // useLayoutEffect: measure before paint so a stage is not first drawn at height 0.
  // Ignore 0-width readings after we already have a width — Safari's ResizeObserver
  // (and some mid-scroll / off-screen cases) briefly reports 0, which used to collapse the court.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => {
      const next = Math.round(el.clientWidth)
      if (next > 0) setW(n => (n === next ? n : next))
    }
    read()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

export function Section({ title, aside, children, className = '', embedded = false }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; embedded?: boolean }) {
  const head = ((!embedded && title) || aside) && (
      <header className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-white/[.06] px-4 py-3 ${embedded ? '!border-0 !pb-0' : ''}`}>
        {!embedded && <h3 className="text-[15px] font-bold text-bone">{title}</h3>}
        {aside && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-[12px] text-mute">{aside}</div>}
      </header>
  )
  if (embedded) {
    return (
      <div className={className}>
        {head}
        <div className="overflow-x-auto overscroll-x-contain">{children}</div>
      </div>
    )
  }
  return (
    <section className={`panel overflow-hidden ${className}`}>
      {head}
      <div className="overflow-x-auto overscroll-x-contain">{children}</div>
    </section>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string; badge?: string }[]; value: T; onChange(v: T): void; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  // Keep the selected tab in view when the row scrolls sideways on a phone
  useEffect(() => {
    const box = ref.current
    const el = box?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (box && el && box.scrollWidth > box.clientWidth) box.scrollTo({ left: el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2, behavior: 'smooth' })
  }, [value])
  return (
    <div ref={ref} role="tablist" aria-label={label} className="seg no-scrollbar -mx-3 flex overflow-x-auto px-3 sm:mx-0 sm:px-0">
      {tabs.map(t => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className="tab shrink-0" onClick={() => onChange(t.id)}>
          {t.label}{t.badge && <span className="ml-1.5 text-[11px] opacity-70 not-italic">{t.badge}</span>}
        </button>
      ))}
    </div>
  )
}

/** A row of toggle pills. On phones the row scrolls sideways; `wrap` makes it wrap onto a second line instead, so every choice stays visible. */
export function Pills<T extends string>({ options, value, onChange, label, wrap = false }: { options: { id: T; label: string }[]; value: T; onChange(v: T): void; label: string; wrap?: boolean }) {
  return (
    <div role="group" aria-label={label} className={`${wrap ? '' : 'scroll-row '}flex flex-wrap gap-1.5`}>
      {options.map(o => <button key={o.id} aria-pressed={value === o.id} className="pill" onClick={() => onChange(o.id)}>{o.label}</button>)}
    </div>
  )
}

/** The sport of the app that is mounted (set once by the root around the NBA, CBB and NFL apps). Logos read it instead of the address bar,
 *  so a page that re renders while the address is already moving to another page still shows its own league's logos. */
export const LogoSport = createContext<'nba' | 'cbb' | 'nfl' | 'cfb' | undefined>(undefined)

/** Team logo, bare (ESPN's transparent PNG). Falls back to the abbreviation as plain text when the image fails. */
export function TeamDot({ abbr, color, size = 34, logo }: { abbr: string; color: string; size?: number; logo?: string | null }) {
  const sport = useContext(LogoSport)
  const src = logo === null ? undefined : logo ?? teamLogo(abbr, sport)
  const [bad, setBad] = useState<string | undefined>()
  if (src && bad !== src) return (
    <img src={src} alt={abbr} title={abbr} width={size} height={size} loading="lazy" decoding="async" className="block shrink-0 object-contain" style={{ width: size, height: size }} onError={() => setBad(src)} data-testid="team-logo" />
  )
  return (
    <span className="num inline-flex shrink-0 items-center justify-center rounded-md font-bold tracking-wide text-bone" style={{ minWidth: size, height: Math.max(18, size * 0.62), padding: '0 4px', fontSize: Math.max(10, size * (abbr.length > 3 ? 0.3 : 0.36)), background: `${color}33`, boxShadow: `inset 2px 0 0 ${color}` }} title={abbr}>
      {abbr.slice(0, 4)}
    </span>
  )
}

/** Probability with fair odds underneath. */
export function Prob({ p, strong }: { p: number; strong?: boolean }) {
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span className={`num ${strong ? 'text-[15px] font-extrabold text-bone' : 'font-bold text-bone'}`}>{pctText(p)}</span>
      <span className="num text-[10.5px] text-mute">{fair(p)}</span>
    </span>
  )
}

export function Bar({ p, color = 'var(--color-brand)', height = 8 }: { p: number; color?: string; height?: number }) {
  return (
    <span className="gl-track block w-full overflow-hidden rounded-full border border-line bg-ink-950" style={{ height: height + 4 }}>
      <span className="gl-fill block h-full rounded-full" style={{ width: `${Math.max(1, Math.min(100, p * 100))}%`, background: color }} />
    </span>
  )
}

export function EdgeBadge({ edge, title }: { edge: number; title?: string }) {
  const pp = edge * 100
  const cls = pp >= 4 ? 'badge-hit' : pp >= 0 ? 'badge-mid' : 'badge-low'
  return <span className={`chip num ${cls}`} title={title ?? 'Model estimate: sim probability minus a reference probability. Disagreement, not a return or a proven edge.'}>{pp >= 0 ? '+' : ''}{pp.toFixed(1)} pp</span>
}

/** Model EV per $1 at an actual offered price, as a percent. Muted on purpose: it assumes the model is right, which the backtests do not show. */
export function EvText({ ev, title }: { ev: number; title?: string }) {
  const v = ev * 100
  return <span data-testid="model-ev" className={`num text-[11.5px] font-semibold ${v >= 0 ? 'text-soft' : 'text-mute'}`} title={title ?? 'Model EV: average return per $1 at the offered price if the sim chance were right, pushes refunded. A model estimate, not a proven edge.'}>{v >= 0 ? '+' : ''}{v.toFixed(1)}%</span>
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="px-4 py-2.5 text-[12px] leading-relaxed text-mute">{children}</p>
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-4 py-10 text-center text-[13px] text-mute">{children}</div>
}

export function StatBox({ label, value, sub, tone = 'dark' }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'dark' | 'cream' | 'orange' }) {
  return (
    <div className="panel min-w-0 px-4 py-3">
      <div className="label truncate">{label}</div>
      <div className={`display-num num mt-1 text-[30px] leading-none sm:text-[34px] ${tone === 'orange' ? 'text-brand' : 'text-bone'}`}>{value}</div>
      {sub && <div className="mt-1 text-[12px] leading-snug text-mute">{sub}</div>}
    </div>
  )
}

export interface SelectGroup { label?: string; options: { id: string; label: string }[] }
/** The games date picker: a native select (thumb friendly on phones), orange edge, grouped by week when groups have labels */
export function DaySelect({ label, value, onChange, groups, hint, testId = 'day-select' }: { label: string; value: string; onChange(v: string): void; groups: SelectGroup[]; hint?: string; testId?: string }) {
  const opts = (g: SelectGroup) => g.options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)
  return (
    <label className="flex w-full min-w-0 flex-col gap-1 sm:w-auto">
      <span className="label">{label}</span>
      <Select data-testid={testId} aria-label={label} className="field day-select w-full min-w-0 cursor-pointer font-semibold sm:w-[290px]" value={value} onChange={e => onChange(e.target.value)}>
        {groups.map((g, i) => (g.label ? <optgroup key={g.label} label={g.label}>{opts(g)}</optgroup> : <Fragment key={i}>{opts(g)}</Fragment>))}
      </Select>
      {hint && <span className="text-[11.5px] text-mute">{hint}</span>}
    </label>
  )
}

/** Honest flag for a game on a later day */
export function FutureNote({ className = '' }: { className?: string }) {
  return <span className={`chip !border-brand/60 !text-brand ${className}`} title="Simulated with today's injury report and projected rotation. Lines, injuries and lineups can change before the game.">Future game · lines and injuries may change</span>
}

/** One page header pattern everywhere: optional kicker, one condensed title, a short muted intro, and an optional right slot. */
export function PageHead({ kicker, title, aside, children, testId }: { kicker?: string; title: ReactNode; aside?: ReactNode; children?: ReactNode; testId?: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3" data-testid={testId}>
      <div className="min-w-0 max-w-2xl">
        {kicker && <div className="eyebrow !text-brand">{kicker}</div>}
        <h1 className="display mt-1 text-[34px] leading-[.95] sm:text-[46px]">{title}</h1>
        {children && <div className="mt-2 text-[14px] leading-relaxed text-mute [&_b]:text-soft">{children}</div>}
      </div>
      {aside && <div className="w-full min-w-0 sm:w-auto">{aside}</div>}
    </div>
  )
}

/** The matchup header on a game page: away at home, logos, city small and the nickname as the title */
export function MatchupHead({ away, home }: { away: { abbr: string; color: string; city: string; name: string; logo?: string }; home: { abbr: string; color: string; city: string; name: string; logo?: string } }) {
  const side = (t: typeof away, right: boolean) => (
    <div className={`flex min-w-0 flex-col items-center gap-1.5 text-center sm:flex-row sm:gap-4 ${right ? 'sm:flex-row-reverse sm:text-right' : 'sm:text-left'}`}>
      <span className="sm:hidden"><TeamDot abbr={t.abbr} color={t.color} size={44} logo={t.logo} /></span>
      <span className="hidden sm:block"><TeamDot abbr={t.abbr} color={t.color} size={56} logo={t.logo} /></span>
      <div className="min-w-0 max-w-full">
        <div className="truncate text-[12.5px] font-medium text-mute sm:text-[14px]">{t.city}</div>
        <div className="display truncate text-[24px] leading-[1.05] sm:text-[40px]">{t.name}</div>
      </div>
    </div>
  )
  return (
    <div className="grid max-w-[880px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-6" data-testid="matchup-head">
      {side(away, false)}
      <span className="text-[13px] font-semibold text-mute sm:text-[15px]">at</span>
      {side(home, true)}
    </div>
  )
}
