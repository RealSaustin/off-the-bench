import { Children, isValidElement, useEffect, useId, useState, type ChangeEvent, type ReactNode, type SelectHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'

/** True while the viewport matches the query; false where matchMedia is missing (tests, SSR). */
export function useMedia(q: string) {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(q).matches
  const [m, setM] = useState(get)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(q)
    const on = () => setM(mq.matches)
    on(); mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [q])
  return m
}
export const PHONE = '(max-width: 600px)'
export const usePhone = () => useMedia(PHONE)

/** Bottom sheet for phones: slides up, closes on backdrop, Escape or the handle. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose(): void; title?: ReactNode; children: ReactNode }) {
  const id = useId()
  // Stay mounted for the slide-down after `open` turns false
  const [shown, setShown] = useState(open)
  const [closing, setClosing] = useState(false)
  useEffect(() => {
    if (open) { setShown(true); setClosing(false); return }
    if (!shown) return
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) { setShown(false); return }
    setClosing(true)
    const t = setTimeout(() => { setShown(false); setClosing(false) }, 180)
    return () => clearTimeout(t)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', k)
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = prev }
  }, [open, onClose])
  if (!open && !shown) return null
  return createPortal(
    <div className={`sheet-root fixed inset-0 z-[90] flex items-end${!open && closing ? ' is-closing' : ''}`} role="presentation" aria-hidden={!open || undefined}>
      <button aria-label="Close" className="sheet-scrim gl-scrim absolute inset-0 bg-black/60" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby={title ? id : undefined} className="sheet gl-modal relative flex max-h-[82vh] w-full flex-col rounded-t-[20px] border-t border-white/[.08] bg-[#1a1a1a] pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_-12px_40px_rgba(0,0,0,.5)]">
        <div className="flex justify-center pt-2.5 pb-1"><span className="h-1 w-10 rounded-full bg-white/20" /></div>
        {title && <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-1"><div id={id} className="text-[16px] font-bold text-bone">{title}</div><button className="min-h-[44px] px-2 text-[14px] font-semibold text-mute" onClick={onClose}>Done</button></div>}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

type Opt = { value: string; label: string; disabled?: boolean; group?: string }
const text = (n: ReactNode): string => {
  if (n === null || n === undefined || typeof n === 'boolean') return ''
  if (typeof n === 'string' || typeof n === 'number') return String(n)
  if (Array.isArray(n)) return n.map(text).join('')
  if (isValidElement(n)) return text((n.props as { children?: ReactNode }).children)
  return ''
}
function collect(children: ReactNode, group?: string, out: Opt[] = []): Opt[] {
  Children.forEach(children, c => {
    if (!isValidElement(c)) return
    const p = c.props as { value?: string | number; children?: ReactNode; label?: string; disabled?: boolean }
    if (c.type === 'option') out.push({ value: String(p.value ?? text(p.children)), label: text(p.children), disabled: p.disabled, group })
    else if (c.type === 'optgroup') collect(p.children, p.label, out)
    else collect(p.children, group, out)
  })
  return out
}

/** A drop-in <select>: native on desktop, a bottom sheet of big tap targets on phones. */
export function Select(props: SelectHTMLAttributes<HTMLSelectElement> & { sheetTitle?: string; 'data-testid'?: string }) {
  const phone = usePhone()
  const [open, setOpen] = useState(false)
  const { sheetTitle, children, className = '', value, onChange, ...rest } = props
  if (!phone) return <select className={className} value={value} onChange={onChange} {...rest}>{children}</select>
  const opts = collect(children)
  const cur = opts.find(o => o.value === String(value ?? ''))
  const pick = (v: string) => {
    setOpen(false)
    onChange?.({ target: { value: v }, currentTarget: { value: v } } as unknown as ChangeEvent<HTMLSelectElement>)
  }
  const title = sheetTitle ?? rest['aria-label'] ?? 'Choose'
  let lastGroup: string | undefined
  return (
    <>
      <button type="button" data-testid={rest['data-testid']} aria-label={rest['aria-label']} aria-haspopup="dialog" aria-expanded={open}
        className={`${className} sheet-trigger flex min-h-[44px] items-center justify-between gap-2 text-left`} disabled={rest.disabled} onClick={() => setOpen(true)}>
        <span className="min-w-0 truncate">{cur?.label ?? 'Choose'}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="shrink-0 text-mute"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title}>
        <ul className="pb-2">
          {opts.map((o, i) => {
            const head = o.group && o.group !== lastGroup ? o.group : null
            lastGroup = o.group
            const on = o.value === String(value ?? '')
            return (
              <li key={i}>
                {head && <div className="px-3 pt-3 pb-1 text-[12px] font-semibold text-mute">{head}</div>}
                <button type="button" disabled={o.disabled} onClick={() => pick(o.value)} aria-pressed={on}
                  className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-[10px] px-3 text-left text-[15px] ${on ? 'bg-white/[.06] font-semibold text-bone' : 'text-soft'} disabled:opacity-40`}>
                  <span className="min-w-0">{o.label}</span>
                  {on && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0090e8" strokeWidth="2.6"><path d="M5 12.5 10 17 19 7" /></svg>}
                </button>
              </li>
            )
          })}
        </ul>
      </Sheet>
    </>
  )
}
