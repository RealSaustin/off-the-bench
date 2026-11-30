import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { asset } from '../ui'
import type { Side, Sport } from './espn'
import { Crest } from './ui'
type XSide = Pick<Side, 'id' | 'abbr' | 'logo'> & { color?: string }
import { ago, gamePosts, mixAuthors, teamPosts, textParts, type XMediaItem, type XPost, type XStore } from './xposts'

/** public/data/xposts.json, fetched once per page load (written by the refresh routine; empty or missing = no section) */
let storeP: Promise<XStore | null> | undefined
export function loadXStore(): Promise<XStore | null> {
  storeP ??= fetch(asset('data/xposts.json'), { cache: 'no-cache' }).then(r => (r.ok ? (r.json() as Promise<XStore>) : null)).catch(() => null)
  return storeP
}
function useXStore(): XStore | null {
  const [s, setS] = useState<XStore | null>(null)
  useEffect(() => { let on = true; loadXStore().then(v => { if (on) setS(v) }); return () => { on = false } }, [])
  return s
}

const XLogo = ({ size = 14 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>

/** Loads X's widgets.js once, only when someone asks to play a clip inline */
let widgetsP: Promise<any> | undefined
function loadWidgets(): Promise<any> {
  widgetsP ??= new Promise((res, rej) => {
    const w = window as any
    if (w.twttr?.widgets) return res(w.twttr)
    const s = document.createElement('script'); s.src = 'https://platform.twitter.com/widgets.js'; s.async = true; s.charset = 'utf-8'
    s.onload = () => res(w.twttr); s.onerror = () => { widgetsP = undefined; rej(new Error('widgets')) }
    document.head.appendChild(s)
  })
  return widgetsP
}
function Embed({ p }: { p: XPost }) {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'load' | 'ok' | 'fail'>('load')
  useEffect(() => {
    let on = true
    loadWidgets().then(t => t?.widgets?.createTweet(p.id, ref.current, { theme: 'dark', dnt: true, conversation: 'none', align: 'center' })).then(el => { if (on) setState(el ? 'ok' : 'fail') }).catch(() => on && setState('fail'))
    return () => { on = false }
  }, [p.id])
  return <div className="w-full">
    <div ref={ref} className="xembed min-h-0" />
    {state === 'load' && <div className="h-[220px] animate-pulse rounded-xl bg-white/[.05]" />}
    {state === 'fail' && <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-[12.5px] font-semibold text-brand">Could not load the clip here. Watch it on X ›</a>}
  </div>
}

/** pbs.twimg.com serves the same photo at X's standard sizes */
const sized = (src: string, name = 'medium') => (src.startsWith('https://pbs.twimg.com/media/') && !src.includes('?') ? `${src}?name=${name}` : src)
const PlayIcon = ({ size = 22 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M8 5.5v13l11-6.5z" /></svg>
const Chevron = ({ dir }: { dir: 'l' | 'r' }) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={dir === 'l' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} /></svg>
const CloseIcon = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
const mmss = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
const ext = { target: '_blank', rel: 'noopener noreferrer' } as const
const clipOf = (p: XPost) => p.m?.find(m => m.kind !== 'photo')
const photosOf = (p: XPost) => (p.m ?? []).filter(m => m.kind === 'photo')

/** Round avatar: the author's X profile picture, then the team logo, then the X mark */
function Avatar({ p, sides, size = 28 }: { p: XPost; sides: XSide[]; size?: number }) {
  const side = p.team ? sides.find(s => p.team!.endsWith(`:${s.id}`)) : undefined
  const [bad, setBad] = useState(false)
  if (p.au?.img && !bad) return <img src={p.au.img} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="block shrink-0 rounded-full bg-white/[.08] object-cover ring-1 ring-white/[.12]" style={{ width: size, height: size }} onError={() => setBad(true)} data-testid="xavatar" />
  return side ? <span className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/[.08]" style={{ width: size, height: size }}><Crest side={side} size={Math.round(size * .78)} /></span> : <span className="flex shrink-0 items-center justify-center rounded-full bg-white/[.08] text-bone" style={{ width: size, height: size }}><XLogo size={Math.round(size * .45)} /></span>
}
const Check = ({ size = 14 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Verified on X" role="img" className="shrink-0 text-[#1d9bf0]"><path fill="currentColor" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91C2.63 9.33 1.75 10.57 1.75 12s.88 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z" /><path fill="#fff" d="M10.6 16.2l-3.7-3.7 1.4-1.4 2.3 2.3 5.1-5.1 1.4 1.4z" /></svg>

function Text({ p, className = '' }: { p: XPost; className?: string }) {
  return <span className={`whitespace-pre-line break-words ${className}`}>{textParts(p).map((s, i) => s.href ? <a key={i} href={s.href} {...ext} className="text-brand hover:underline" onClick={e => e.stopPropagation()}>{s.t}</a> : <span key={i}>{s.t}</span>)}</span>
}

/** Full-screen layer: locks page scroll, closes on Escape, arrows step, a horizontal swipe steps */
/** Subtle marker for posts from fan accounts (fan search), so they are never mistaken for the team, league or insiders */
const FanTag = ({ dark }: { dark?: boolean }) => <span className={`tag ${dark ? '!bg-black/45' : ''}`} data-testid="xfan">Fan</span>

function Overlay({ onClose, onStep, label, children, testid }: { onClose(): void; onStep?(d: 1 | -1): void; label: string; children: ReactNode; testid: string }) {
  const touch = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); else if (e.key === 'ArrowRight') onStep?.(1); else if (e.key === 'ArrowLeft') onStep?.(-1) }
    window.addEventListener('keydown', key)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', key) }
  }, [onClose, onStep])
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={label} data-testid={testid} className="xoverlay fixed inset-0 z-[120] flex flex-col bg-black/95 backdrop-blur-sm"
      onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
      onTouchEnd={e => { const t = touch.current; touch.current = null; if (!t || !onStep) return; const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) onStep(dx < 0 ? 1 : -1) }}>
      {children}
    </div>, document.body)
}
const RoundBtn = ({ onClick, label, children, className = '', testid }: { onClick(): void; label: string; children: ReactNode; className?: string; testid?: string }) =>
  <button type="button" onClick={onClick} aria-label={label} data-testid={testid} className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[.12] text-white backdrop-blur hover:bg-white/[.2] ${className}`}>{children}</button>

/** Native player for the highlights: X's own mp4, inline on phones, controls; a clip that fails (e.g. a 403) switches to X's embed */
function Player({ clips, start, sides, onClose }: { clips: XPost[]; start: number; sides: XSide[]; onClose(): void }) {
  const [i, setI] = useState(start)
  const [failed, setFailed] = useState<Record<string, true>>({})
  const ref = useRef<HTMLVideoElement>(null)
  const p = clips[i], m = clipOf(p)!
  const step = useCallback((d: 1 | -1) => setI(x => Math.min(clips.length - 1, Math.max(0, x + d))), [clips.length])
  useEffect(() => { const v = ref.current; if (v && !failed[p.id]) v.play().catch(() => { /* controls stay for a tap */ }) }, [p.id, failed])
  return (
    <Overlay onClose={onClose} onStep={step} label={`Clip from @${p.handle}`} testid="xplayer">
      <div className="flex items-center gap-2.5 px-3 pb-2 pt-[max(12px,var(--appbar-top))]">
        <Avatar p={p} sides={sides} size={30} />
        <div className="min-w-0 flex-1"><a href={`https://x.com/${p.handle}`} {...ext} className="flex min-w-0 items-center gap-1 text-[14px] font-bold text-white hover:underline"><span className="truncate">{p.au?.name ?? `@${p.handle}`}</span>{p.au?.v && <Check />}{isFan(p) && <FanTag dark />}</a><div className="num truncate text-[11.5px] text-white/55">{p.au?.name ? `@${p.handle} · ` : ''}{ago(p.at)} · {i + 1} of {clips.length}</div></div>
        <a href={p.url} {...ext} aria-label="Open on X" className="flex h-10 w-10 items-center justify-center rounded-full text-white/70 hover:text-white"><XLogo size={16} /></a>
        <RoundBtn onClick={onClose} label="Close" testid="xplayer-close"><CloseIcon /></RoundBtn>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
        {failed[p.id]
          ? <div className="max-h-full w-full max-w-[520px] overflow-y-auto"><Embed key={p.id} p={p} /></div>
          : <video key={p.id} ref={ref} src={m.src} poster={m.poster} preload="none" playsInline controls loop={m.kind === 'gif'} className="max-h-full max-w-full rounded-xl bg-black object-contain" style={{ aspectRatio: m.w && m.h ? `${m.w} / ${m.h}` : undefined }} onError={() => setFailed(f => ({ ...f, [p.id]: true }))} data-testid="xplayer-video" />}
        {i > 0 && <RoundBtn onClick={() => step(-1)} label="Previous clip" className="absolute left-3 top-1/2 hidden -translate-y-1/2 sm:flex"><Chevron dir="l" /></RoundBtn>}
        {i < clips.length - 1 && <RoundBtn onClick={() => step(1)} label="Next clip" className="absolute right-3 top-1/2 hidden -translate-y-1/2 sm:flex" testid="xplayer-next"><Chevron dir="r" /></RoundBtn>}
      </div>
      <div className="mx-auto w-full max-w-[640px] px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-3 text-[14px] leading-[1.45] text-white/90"><Text p={p} className="line-clamp-3" /></div>
    </Overlay>
  )
}

function Lightbox({ items, start, p, onClose }: { items: XMediaItem[]; start: number; p: XPost; onClose(): void }) {
  const [i, setI] = useState(start)
  const step = useCallback((d: 1 | -1) => setI(x => Math.min(items.length - 1, Math.max(0, x + d))), [items.length])
  return (
    <Overlay onClose={onClose} onStep={step} label={`Photo from @${p.handle}`} testid="xlightbox">
      <div className="flex items-center gap-2 px-3 pb-2 pt-[max(12px,var(--appbar-top))]">
        <span className="num flex-1 text-[12.5px] text-white/60">{items.length > 1 ? `${i + 1} of ${items.length}` : ''}</span>
        <a href={p.url} {...ext} aria-label="Open on X" className="flex h-10 w-10 items-center justify-center rounded-full text-white/70 hover:text-white"><XLogo size={16} /></a>
        <RoundBtn onClick={onClose} label="Close" testid="xlightbox-close"><CloseIcon /></RoundBtn>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-[max(14px,env(safe-area-inset-bottom))]">
        <img key={items[i].src} src={sized(items[i].src, 'large')} alt={`Photo from @${p.handle}`} referrerPolicy="no-referrer" className="max-h-full max-w-full rounded-lg object-contain" />
        {i > 0 && <RoundBtn onClick={() => step(-1)} label="Previous photo" className="absolute left-3 top-1/2 -translate-y-1/2"><Chevron dir="l" /></RoundBtn>}
        {i < items.length - 1 && <RoundBtn onClick={() => step(1)} label="Next photo" className="absolute right-3 top-1/2 -translate-y-1/2"><Chevron dir="r" /></RoundBtn>}
      </div>
    </Overlay>
  )
}

/** Swipe row of clip thumbnails (scroll-snap); a thumbnail whose poster fails still opens the player */
function Highlights({ clips, sides, onOpen }: { clips: XPost[]; sides: XSide[]; onOpen(i: number): void }) {
  const row = useRef<HTMLDivElement>(null)
  const by = (d: number) => row.current?.scrollBy({ left: d * row.current.clientWidth * .8, behavior: 'smooth' })
  return (
    <div className="relative" data-testid="xhighlights">
      <div className="mb-2 flex items-center px-1"><span className="text-[12px] font-bold uppercase tracking-[.08em] text-soft">Highlights</span><span className="num ml-1.5 text-[12px] text-mute">{clips.length}</span>
        {clips.length > 3 && <span className="ml-auto hidden gap-1.5 sm:flex"><button type="button" onClick={() => by(-1)} aria-label="Scroll highlights left" className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[.07] text-soft hover:text-bone"><Chevron dir="l" /></button><button type="button" onClick={() => by(1)} aria-label="Scroll highlights right" className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[.07] text-soft hover:text-bone"><Chevron dir="r" /></button></span>}
      </div>
      <div ref={row} className="xrow -mx-1 flex snap-x snap-mandatory gap-2.5 overflow-x-auto scroll-px-1 px-1 pb-1">
        {clips.map((p, i) => { const m = clipOf(p)!; return (
          <button key={p.id} type="button" onClick={() => onOpen(i)} className="group w-[148px] shrink-0 snap-start text-left" aria-label={`Play clip from @${p.handle}`} data-testid="xhighlight">
            <span className="relative block aspect-[9/14] overflow-hidden rounded-xl bg-white/[.05] ring-1 ring-white/[.08]">
              {m.poster && <img src={m.poster} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]" />}
              <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/0 to-black/0" />
              <span className="absolute left-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-brand pl-0.5 text-black shadow-[0_6px_16px_-6px_rgba(0,144,232,.8)]"><PlayIcon size={14} /></span>
              {(m.ms || m.kind === 'gif') && <span className="num absolute right-2 top-2 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-semibold text-white">{m.kind === 'gif' ? 'GIF' : mmss(m.ms!)}</span>}
              <span className="absolute inset-x-2 bottom-2 flex items-center gap-1.5"><Avatar p={p} sides={sides} size={18} /><span className="truncate text-[12px] font-bold text-white">@{p.handle}</span>{isFan(p) && <FanTag dark />}</span>
            </span>
            <span className="mt-1.5 block truncate px-0.5 text-[12.5px] leading-snug text-soft">{textParts(p).map(s => s.t).join('').trim() || ' '}</span>
          </button>) })}
      </div>
    </div>
  )
}

/** Photos as a small thumbnail (one) or a 2-up grid with +N; tap opens the lightbox. A photo that fails to load turns into a link. */
function Thumbs({ items, p, onOpen }: { items: XMediaItem[]; p: XPost; onOpen(i: number): void }) {
  const [bad, setBad] = useState(false)
  if (bad) return <a href={p.url} {...ext} className="mt-2 inline-block text-[12.5px] font-semibold text-brand">Photo on X ›</a>
  const show = items.slice(0, 2), more = items.length - show.length
  return (
    <div className={`mt-2 grid gap-1 ${show.length > 1 ? 'max-w-[360px] grid-cols-2' : 'max-w-full justify-start'}`} data-testid="xthumbs">
      {show.map((m, i) => (
        <button key={m.src} type="button" onClick={() => onOpen(i)} aria-label={`Open photo${items.length > 1 ? ` ${i + 1} of ${items.length}` : ''}`} className="relative block overflow-hidden rounded-xl bg-white/[.05] ring-1 ring-white/[.08]" style={show.length > 1 ? { height: 140 } : { maxHeight: 180, aspectRatio: m.w && m.h ? `${m.w} / ${m.h}` : '4 / 3', height: 180, maxWidth: '100%' }}>
          <img src={sized(m.src, 'small')} alt={`Photo from @${p.handle}`} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover" onError={() => setBad(true)} />
          {i === 1 && more > 0 && <span className="num absolute inset-0 flex items-center justify-center bg-black/55 text-[18px] font-bold text-white">+{more}</span>}
        </button>
      ))}
    </div>
  )
}

/** One compact post: avatar, handle and time on one line, text clamped to 3 lines with More, small photo thumbnails */
function Row({ p, sides, onPhoto }: { p: XPost; sides: XSide[]; onPhoto(p: XPost, i: number): void }) {
  const [open, setOpen] = useState(false), [long, setLong] = useState(false), [embed, setEmbed] = useState(false)
  const t = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => { const el = t.current; if (el && !open) setLong(el.scrollHeight > el.clientHeight + 2) }, [p.id, open])
  const photos = photosOf(p)
  return (
    <li className="flex gap-3 px-3.5 py-3" data-testid="xpost">
      <Avatar p={p} sides={sides} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[13px] leading-[28px]">
          <a href={`https://x.com/${p.handle}`} {...ext} className="flex min-w-0 items-center gap-1 hover:underline"><span className="truncate font-bold text-bone">{p.au?.name ?? `@${p.handle}`}</span>{p.au?.v && <Check size={13} />}{p.au?.name && <span className="hidden truncate text-mute min-[380px]:inline">@{p.handle}</span>}</a>
          {isFan(p) && <FanTag />}
          <span className="text-mute">·</span>
          <a href={p.url} {...ext} className="num shrink-0 text-mute hover:text-soft" title={new Date(p.at).toLocaleString()}>{ago(p.at)}</a>
          <a href={p.url} {...ext} aria-label="Open on X" className="ml-auto shrink-0 text-mute hover:text-bone"><XLogo size={12} /></a>
        </div>
        <p ref={t} className={`text-[14px] leading-[1.45] text-bone/90 ${open ? '' : 'line-clamp-3'}`}><Text p={p} /></p>
        {(long || open) && <button type="button" onClick={() => setOpen(o => !o)} className="mt-0.5 text-[12.5px] font-semibold text-brand" data-testid="xpost-more">{open ? 'Less' : 'More'}</button>}
        {photos.length > 0 && <Thumbs items={photos} p={p} onOpen={i => onPhoto(p, i)} />}
        {/* a clip X gave no playable file for: X's embed on tap */}
        {!photos.length && !clipOf(p) && p.media === 'video' && (embed ? <div className="mt-2"><Embed p={p} /></div> : <button type="button" onClick={() => setEmbed(true)} className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-brand/15 px-3 py-1.5 text-[12.5px] font-bold text-brand hover:bg-brand/25" data-testid="xpost-play"><PlayIcon size={11} />Play clip</button>)}
        {!photos.length && !clipOf(p) && p.media === 'photo' && <a href={p.url} {...ext} className="mt-2 inline-block text-[12.5px] font-semibold text-brand">Photo on X ›</a>}
      </div>
    </li>
  )
}

type Filter = 'all' | 'clips' | 'team' | 'league' | 'fans'
const isFan = (p: XPost) => p.kind === 'fan'
function Section({ posts, sides, title, note, testid }: { posts: XPost[]; sides: XSide[]; title: string; note: string; testid: string }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [all, setAll] = useState(false)
  const [player, setPlayer] = useState<number | null>(null)
  const [photo, setPhoto] = useState<{ p: XPost; i: number } | null>(null)
  const mixed = useMemo(() => mixAuthors(posts), [posts])
  const counts = useMemo(() => ({ all: mixed.length, clips: mixed.filter(p => clipOf(p) || p.media === 'video').length, team: mixed.filter(p => p.team).length, league: mixed.filter(p => !p.team && !isFan(p)).length, fans: mixed.filter(isFan).length }), [mixed])
  if (!posts.length) return null
  const pass = (p: XPost) => filter === 'all' || (filter === 'clips' ? !!clipOf(p) || p.media === 'video' : filter === 'team' ? !!p.team : filter === 'fans' ? isFan(p) : !p.team && !isFan(p))
  const shownAll = mixed.filter(pass)
  const clips = shownAll.filter(p => clipOf(p))
  const list = shownAll.filter(p => !clipOf(p)) // clip posts live in the row (caption there, full text in the player)
  const rows = all ? list : list.slice(0, 6)
  const chips = ([['all', 'All'], ['clips', 'Clips'], ['team', 'Team'], ['league', 'League'], ['fans', 'Fans']] as [Filter, string][]).filter(([k]) => k === 'all' || (counts[k] > 0 && counts[k] < counts.all)) // a chip that would match everything adds nothing
  const showChips = chips.length > 1
  return (
    <section data-testid={testid} aria-label={title} className="space-y-3">
      <div className="flex items-center gap-2 px-1">
        <span className="text-bone"><XLogo size={15} /></span>
        <h2 className="display-sm text-[15px] text-bone">{title}</h2>
        <span className="ml-auto truncate text-[11.5px] text-mute">{note}</span>
      </div>
      {showChips && <div className="flex gap-1.5 overflow-x-auto px-1" role="tablist" aria-label="Filter posts" data-testid="xchips">
        {chips.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => { setFilter(k); setAll(false) }} className={`shrink-0 rounded-full px-3 py-1 text-[12.5px] font-semibold transition-colors ${filter === k ? 'bg-brand text-black' : 'bg-white/[.06] text-soft hover:text-bone'}`} data-testid={`xchip-${k}`}>{l}<span className={`num ml-1 ${filter === k ? 'text-black/70' : 'text-mute'}`}>{counts[k]}</span></button>)}
      </div>}
      {clips.length > 0 && <Highlights clips={clips} sides={sides} onOpen={setPlayer} />}
      {rows.length > 0 && <div className="glass overflow-hidden !p-0">
        <ul className="divide-y divide-white/[.06]" data-testid="xlist">{rows.map(p => <Row key={p.id} p={p} sides={sides} onPhoto={(p, i) => setPhoto({ p, i })} />)}</ul>
        {list.length > rows.length && <button type="button" onClick={() => setAll(true)} className="w-full border-t border-white/[.06] py-2.5 text-[13px] font-semibold text-soft hover:text-bone">Show {list.length - rows.length} more</button>}
      </div>}
      {player !== null && <Player clips={clips} start={player} sides={sides} onClose={() => setPlayer(null)} />}
      {photo && <Lightbox items={photosOf(photo.p)} start={photo.i} p={photo.p} onClose={() => setPhoto(null)} />}
    </section>
  )
}

/** Real posts from X about this game; renders nothing when there are none */
export function GameXPosts({ posts, sides }: { posts: XPost[]; sides: XSide[] }) {
  return <Section posts={posts} sides={sides} title="On X" note="Team, league, insider and fan accounts" testid="xposts-game" />
}
/** The game's real X posts (empty when there are none), so the page can show its Social tab only when there is something in it */
export function useGameXPosts(sport: Sport, id: string): XPost[] { return gamePosts(useXStore(), sport, id) }
export function useTeamXPosts(sport: Sport, id: string): XPost[] { return teamPosts(useXStore(), sport, id) }
export function TeamXPosts({ posts, side }: { posts: XPost[]; side: XSide }) {
  return <Section posts={posts} sides={[side]} title="Latest on X" note="Official team account" testid="xposts-team" />
}
