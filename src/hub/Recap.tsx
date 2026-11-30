/** Final recap card, ESPN win probability chart, our pregame sim vs the real final, and the player share sheet. */
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { isFootball, liveClock, periodLabel, SPORT_LABEL, type GameDetail, type HubGame, type Side, type Sport } from './espn'
import { Crest } from './ui'
import { detailedSheet, pairTints, pregameFor, playerPerf, simVsActual, teamTint, topPerformers, winnerOf, wpSeries, type PlayerPerf, type PregameEntry, type PregameFile, type WpPoint } from './recap'
import { footballHeadline, footballHintFromRecap, footballLine, type FootballHint } from './recapCards'
import { shareImage, type PlayerStory, type RecapStory, type StoryTeam } from '../lib/storyCard'
import { renderPlayerCard, renderRecapSized, type HeadMode, type PlayerCardLayout, type ShareSize, type StatMode } from '../lib/shareFrame'
import { periodMarks } from './moments'
import { HeadToggle, SizeFrame, SizePicker, sizeNote, StatsToggle } from './ShareSizes'
import { Sheet } from '../components/Sheet'

const pct = (p: number) => `${Math.round(p * 100)}%`
const dateOf = (g: HubGame) => new Date(g.start).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const sideOf = (g: HubGame, s: 'home' | 'away') => (s === 'home' ? g.home : g.away)
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function ShareIcon({ size = 15 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></svg>
}

// ---------- win probability ----------

/** ESPN's home win chance play by play: home colour above the 50% line, away colour below. Drag or hover to read a moment. */
export function WinProbChart({ series, g, sport }: { series: WpPoint[]; g: HubGame; sport: Sport }) {
  const [at, setAt] = useState<number | null>(null)
  const box = useRef<SVGSVGElement>(null)
  const W = 1000, H = 220
  const pts = useMemo(() => {
    const step = Math.max(1, Math.floor(series.length / 400))
    return series.filter((_, i) => i % step === 0 || i === series.length - 1)
  }, [series])
  if (pts.length < 4) return null
  const { home: hc, away: ac } = pairTints(g)
  const X = (i: number) => (i / (pts.length - 1)) * W, Y = (p: number) => (1 - p) * H
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.p).toFixed(1)}`).join(' ')
  const area = `M0,${H / 2} ${pts.map((p, i) => `L${X(i).toFixed(1)},${Y(p.p).toFixed(1)}`).join(' ')} L${W},${H / 2} Z`
  // Period starts, from the plays ESPN tied a value to
  const marks: { x: number; label: string }[] = []
  let top = pts[0]?.period ?? 0
  pts.forEach((p, i) => { if (p.period && p.period > top) { top = p.period; marks.push({ x: X(i), label: periodLabel(sport, p.period) }) } })
  const cur = at !== null ? pts[at] : pts[pts.length - 1]
  const fav = cur.p >= 0.5 ? g.home : g.away
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = box.current?.getBoundingClientRect()
    if (!r || !r.width) return
    setAt(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1)))))
  }
  const live = g.state === 'in'
  const id = `wp-${g.id}`
  return (
    <section className="panel p-4" data-testid="wp-chart" aria-label="Win probability">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[15px] font-extrabold text-bone">Win probability</h3>
        <span className="tag" data-testid="wp-source">In-game</span>
        <span className="ml-auto flex items-center gap-1.5 text-[13px] font-bold text-bone" data-testid="wp-now">
          <Crest side={fav} size={16} />{fav.abbr} <span className="num">{pct(cur.p >= 0.5 ? cur.p : 1 - cur.p)}</span>
        </span>
      </div>
      <div className="mb-1.5 h-[16px] text-[11.5px] text-mute num" data-testid="wp-readout">
        {at !== null && cur.period ? <>{periodLabel(sport, cur.period)} {cur.clock} · {g.away.abbr} {cur.away}-{cur.home} {g.home.abbr}</> : live ? 'Live, updates every play' : g.state === 'post' ? 'Through the final whistle' : ''}
      </div>
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-[150px] w-full touch-none sm:h-[180px]" role="img" aria-label={`${g.home.abbr} win chance through the game`}
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
        <defs>
          <clipPath id={`${id}-t`}><rect x="0" y="0" width={W} height={H / 2} /></clipPath>
          <clipPath id={`${id}-b`}><rect x="0" y={H / 2} width={W} height={H / 2} /></clipPath>
        </defs>
        {marks.map(m => <line key={m.x} x1={m.x} x2={m.x} y1="0" y2={H} stroke="rgba(255,255,255,.07)" vectorEffect="non-scaling-stroke" />)}
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="rgba(255,255,255,.16)" strokeDasharray="6 6" vectorEffect="non-scaling-stroke" />
        <g clipPath={`url(#${id}-t)`}><path d={area} fill={hc} fillOpacity=".2" /><path d={line} fill="none" stroke={hc} strokeWidth="2.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></g>
        <g clipPath={`url(#${id}-b)`}><path d={area} fill={ac} fillOpacity=".2" /><path d={line} fill="none" stroke={ac} strokeWidth="2.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></g>
        {at !== null && <line x1={X(at)} x2={X(at)} y1="0" y2={H} stroke="rgba(255,255,255,.5)" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="relative mt-1 h-[14px] text-[10px] font-bold text-[#6f7378]">
        {marks.map(m => <span key={m.x} className="absolute -translate-x-1/2" style={{ left: `${(m.x / W) * 100}%` }}>{m.label}</span>)}
      </div>
      <div className="mt-1 flex justify-between text-[11px] font-bold"><span style={{ color: hc }}>▲ {g.home.abbr}</span><span style={{ color: ac }}>▼ {g.away.abbr}</span></div>
    </section>
  )
}

/** No ESPN chart for this game: our saved pregame sim's win chance, clearly labelled as the model's (one real number, no line) */
export function ModelWinNote({ e, g }: { e: PregameEntry; g: HubGame }) {
  const fav = e.homeWin >= 0.5 ? g.home : g.away
  const p = e.homeWin >= 0.5 ? e.homeWin : 1 - e.homeWin
  return (
    <section className="panel p-4" data-testid="wp-model">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[15px] font-extrabold text-bone">Win probability</h3>
        <span className="tag">OTB model</span>
      </div>
      <div className="flex items-center gap-2 text-[14px] text-soft"><Crest side={fav} size={20} /><span><b className="text-bone">{fav.abbr} {pct(p)}</b> to win in our pregame sim</span></div>
      <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-white/[.06]" aria-hidden>
        <span style={{ width: pct(1 - e.homeWin), background: teamTint(g.away) }} /><span style={{ width: pct(e.homeWin), background: teamTint(g.home) }} />
      </div>
      <p className="mt-2 text-[11.5px] leading-snug text-mute">There is no play by play win probability for this game, so this is our model's pregame number ({e.sims.toLocaleString()} sims, saved {new Date(e.bakedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}).</p>
    </section>
  )
}

// ---------- sim vs actual ----------

export function SimVsActualPanel({ e, g }: { e: PregameEntry; g: HubGame }) {
  const r = simVsActual(e, g)
  if (!r) return null
  const row = (s: 'away' | 'home') => {
    const t = sideOf(g, s)
    return (
      <div key={s} className="grid grid-cols-[minmax(0,1fr)_60px_60px_58px] items-center gap-2 py-2">
        <div className="flex min-w-0 items-center gap-2"><Crest side={t} size={22} /><span className="truncate text-[14px] font-bold text-bone">{t.abbr}</span></div>
        <div className="num text-center text-[18px] font-bold text-soft">{r.sim[s]}</div>
        <div className="num text-center text-[18px] font-extrabold text-bone">{r.real[s]}</div>
        <div className="num text-right text-[13px] font-semibold text-mute">{r.miss[s] === 0 ? 'exact' : `±${r.miss[s]}`}</div>
      </div>
    )
  }
  const pickSide = sideOf(g, r.pick)
  return (
    <section className="panel p-4" data-testid="sim-vs-actual">
      <div className="mb-1 flex items-center gap-2">
        <h3 className="text-[15px] font-extrabold text-bone">Our sim vs the final</h3>
        {r.correct !== null && <span className="tag ml-auto" data-testid="sim-verdict">{r.correct ? 'Called the winner' : 'Missed the winner'}</span>}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_60px_60px_58px] gap-2 border-b border-white/[.06] pb-1 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#6f7378]"><span>Team</span><span className="text-center">Sim</span><span className="text-center">Final</span><span className="text-right">Off by</span></div>
      {row('away')}{row('home')}
      <div className="mt-2 grid grid-cols-2 gap-2 text-[12.5px]">
        <div className="rounded-[10px] bg-white/[.04] px-3 py-2"><div className="text-mute">Margin miss</div><div className="num text-[17px] font-extrabold text-bone" data-testid="margin-miss">{r.marginMiss} pts</div><div className="num text-[11px] text-mute">sim {g.home.abbr} {r.simMargin >= 0 ? '+' : ''}{r.simMargin} · real {r.realMargin >= 0 ? '+' : ''}{r.realMargin}</div></div>
        <div className="rounded-[10px] bg-white/[.04] px-3 py-2"><div className="text-mute">Total miss</div><div className="num text-[17px] font-extrabold text-bone">{r.totalMiss} pts</div><div className="num text-[11px] text-mute">sim {r.simTotal} · real {r.realTotal}</div></div>
      </div>
      <p className="mt-2.5 text-[11.5px] leading-snug text-mute">Median score from our pregame sim of {e.sims.toLocaleString()} games, saved {new Date(e.bakedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, before tip. It had {pickSide.abbr} at {pct(r.pickPct)} to win.</p>
    </section>
  )
}

// ---------- share images ----------

const storyTeam = (s: Side, win?: boolean): StoryTeam => ({ abbr: s.abbr, name: s.short || s.name, logo: s.logo, tint: teamTint(s), score: s.score, win, record: s.record })

export function recapStory(d: GameDetail, g: HubGame, sport: Sport, e: PregameEntry | null): RecapStory {
  const w = winnerOf(g)
  const perf = topPerformers(d, sport, 2)
  const r = e ? simVsActual(e, g) : null
  const tints = pairTints(g)
  return {
    league: SPORT_LABEL[sport], status: g.shortDetail || 'Final', date: dateOf(g),
    away: { ...storyTeam(g.away, w ? w === 'away' : undefined), tint: tints.away }, home: { ...storyTeam(g.home, w ? w === 'home' : undefined), tint: tints.home },
    wp: (() => { const s = wpSeries(d); return s.length >= 4 ? s.map(x => x.p) : undefined })(),
    marks: (() => { const s = wpSeries(d); return s.length >= 4 && s.every(x => x.period !== undefined) ? periodMarks(s.map(x => ({ period: x.period! })), sport) : undefined })(),
    venue: g.venue,
    performers: perf.map(p => { const t = sideOf(g, p.side); return { name: p.short, abbr: t.abbr, line: p.line, headshot: p.headshot, logo: t.logo, tint: tints[p.side] } }),
    sim: r ? { away: r.sim.away, home: r.sim.home, note: `${r.correct ? 'Called it' : 'Missed it'} · margin off ${r.marginMiss}` } : undefined,
  }
}

export function playerStory(p: PlayerPerf, g: HubGame, sport: Sport, opts?: { badge?: string; hint?: FootballHint; box?: GameDetail['box'] }): PlayerStory {
  const t = sideOf(g, p.side), o = sideOf(g, p.side === 'home' ? 'away' : 'home')
  const w = winnerOf(g)
  const sp = p.name.indexOf(' ')
  let big = p.big
  let secondary = undefined as PlayerStory['secondary']
  if (isFootball(sport) && opts?.box) {
    const h = footballHeadline(footballLine(opts.box, p.id), opts.hint)
    if (h.big.length) big = h.big
    if (h.secondary.length) secondary = h.secondary
  }
  const as = g.away.score, hs = g.home.score
  const result = `${g.away.abbr}${as != null ? ` ${as}` : ''} at ${g.home.abbr}${hs != null ? ` ${hs}` : ''}`
  const sheet = opts?.box ? detailedSheet({ box: opts.box }, sport, p.id) : (p.all ?? [])
  return {
    league: SPORT_LABEL[sport], status: g.state === 'post' ? (g.shortDetail || 'Final') : 'Live', date: g.state === 'post' ? dateOf(g) : liveClock(g),
    first: sp > 0 ? p.name.slice(0, sp) : '', last: sp > 0 ? p.name.slice(sp + 1) : p.name,
    meta: [t.short || t.name, p.pos, p.jersey && `#${p.jersey}`].filter(Boolean).join(' · '),
    headshot: p.headshot, team: storyTeam(t, g.state === 'post' && w ? w === p.side : undefined), opp: storyTeam(o, g.state === 'post' && w ? w !== p.side : undefined), home: p.side === 'home',
    big, extra: p.extra, ...(p.all ? { all: p.all } : {}), ...(secondary ? { secondary } : {}),
    ...(sheet.length ? { sheet } : {}),
    result, ...(opts?.badge ? { badge: opts.badge } : {}),
  }
}

function useShare() {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const run = async (make: () => Promise<Blob>, name: string, title: string) => {
    setBusy(true)
    try { const r = await shareImage(await make(), name, title); setNote(r === 'downloaded' ? 'Saved' : r === 'shared' ? 'Shared' : '') } catch { setNote('Could not make the image') } finally { setBusy(false); setTimeout(() => setNote(''), 2500) }
  }
  return { busy, note, run }
}

// ---------- recap card ----------

export function RecapCard({ d, g, sport, pre, onPlayer }: { d: GameDetail; g: HubGame; sport: Sport; pre: PregameFile | null | undefined; onPlayer(id: string): void }) {
  const e = pregameFor(pre, g)
  const w = winnerOf(g)
  const perf = useMemo(() => topPerformers(d, sport, 2), [d.box, sport])
  const [shareOpen, setShareOpen] = useState(false)
  const r = e ? simVsActual(e, g) : null
  const team = (s: 'away' | 'home') => {
    const t = sideOf(g, s), win = w === s
    return (
      <div className={`flex min-w-0 items-center gap-3 ${s === 'home' ? 'flex-row-reverse' : ''}`}>
        <div className="flex w-[52px] shrink-0 flex-col items-center gap-1">
          <Crest side={t} size={36} />
          <span className={`max-w-full truncate text-[12.5px] font-bold ${win || !w ? 'text-bone' : 'text-[#8b9096]'}`}>{t.abbr}</span>
        </div>
        <div className={`num text-[40px] font-extrabold leading-none tracking-[-0.03em] ${win ? 'text-brand' : w ? 'text-[#8b9096]' : 'text-bone'}`}>{t.score ?? '–'}</div>
      </div>
    )
  }
  return (
    <section className="recap panel overflow-hidden p-0" data-testid="recap-card">
      <div className="flex items-center gap-2 border-b border-white/[.06] px-4 py-2.5">
        <span className="tag">{g.shortDetail || 'Final'}</span>
        <span className="truncate text-[12.5px] text-mute">{SPORT_LABEL[sport]} recap · {dateOf(g)}</span>
        <button type="button" data-testid="recap-share" onClick={() => setShareOpen(true)}
          className="ml-auto inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-brand px-3 text-[12.5px] font-bold text-black hover:brightness-110">
          <ShareIcon />Share recap
        </button>
        <RecapShareSheet d={d} g={g} sport={sport} pre={pre} open={shareOpen} onClose={() => setShareOpen(false)} />
      </div>
      <div className="flex items-center justify-between gap-3 px-4 py-4 sm:justify-center sm:gap-12">
        {team('away')}<span className="text-[12px] font-bold text-[#55595e]">FINAL</span>{team('home')}
      </div>
      {r && (
        <div className="mx-4 mb-3 flex items-center gap-2 rounded-[10px] bg-white/[.04] px-3 py-2 text-[12.5px]" data-testid="recap-sim">
          <span className="font-bold text-[#4db3ff]">Our pregame sim</span>
          <span className="num text-soft">{g.away.abbr} {r.sim.away} · {g.home.abbr} {r.sim.home}</span>
          <span className="ml-auto whitespace-nowrap text-mute">margin off {r.marginMiss}</span>
        </div>
      )}
      {perf.length > 0 && (
        <div className="border-t border-white/[.06] px-2 py-2" data-testid="recap-top">
          <div className="px-2 pb-1 pt-1 text-[10.5px] font-bold uppercase tracking-[.08em] text-[#6f7378]">Top performers</div>
          <div className="grid gap-0.5 sm:grid-cols-2">
            {perf.map(p => {
              const t = sideOf(g, p.side)
              return (
                <button key={p.id} type="button" onClick={() => onPlayer(p.id)} className="flex min-w-0 items-center gap-2.5 rounded-[10px] px-2 py-2 text-left hover:bg-white/[.05]" data-testid="recap-player" aria-label={`Share ${p.short}'s game`}>
                  <PerfFace p={p} side={t} />
                  <div className="min-w-0 flex-1 leading-tight"><div className="truncate text-[14px] font-semibold text-bone">{p.short}</div><div className="truncate text-[12px] text-soft">{p.line}</div></div>
                  <span className="shrink-0 text-mute"><ShareIcon size={14} /></span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}

function PerfFace({ p, side, size = 40 }: { p: Pick<PlayerPerf, 'headshot' | 'short'>; side: Side; size?: number }) {
  const [bad, setBad] = useState(false)
  const m = p.headshot ? /^https:\/\/a\.espncdn\.com(\/i\/[^?]+)$/.exec(p.headshot) : null
  const url = m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${Math.round(size * 2.6)}&h=${Math.round(size * 1.9)}` : p.headshot
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <span className="block h-full w-full overflow-hidden rounded-full" style={{ background: `${teamTint(side)}33` }}>
        {url && !bad ? <img src={url} alt="" loading="lazy" className="h-full w-full object-cover object-top" onError={() => setBad(true)} /> : <span className="flex h-full w-full items-center justify-center"><Crest side={side} size={Math.round(size * 0.6)} /></span>}
      </span>
    </span>
  )
}

// ---------- player share sheet ----------

/** Tap a player: their card in four sizes (Basic or Detailed), or a transparent PNG of the same card. */
type ShareKind = 'card' | 'sticker'
const KINDS: { id: ShareKind; label: string; note: string }[] = [
  { id: 'card', label: 'Stat card', note: 'Their numbers, any size' },
  { id: 'sticker', label: 'Transparent', note: 'PNG with no background' },
]
export function PlayerShareSheet({ d, g, sport, id, group, badge, recapKind, blurb, onClose }: { d: GameDetail; g: HubGame; sport: Sport; id: string | null; group?: string; badge?: string; recapKind?: string; blurb?: string; onClose(): void }) {
  const p = useMemo(() => (id ? playerPerf(d, sport, id, group) : null), [d.box, sport, id, group])
  const [kind, setKind] = useState<ShareKind>('card')
  const [size, setSize] = useState<ShareSize>('story')
  const [mode, setMode] = useState<StatMode>('key')
  const [head, setHead] = useState<HeadMode>('small')
  const [layout, setLayout] = useState<PlayerCardLayout>('classic')
  const [fits, setFits] = useState<boolean | undefined>(undefined)
  const [img, setImg] = useState<{ url: string; blob: Blob } | null>(null)
  const [err, setErr] = useState(false)
  const sh = useShare()
  useEffect(() => { setKind('card'); setMode('key') }, [id])
  const allKey = p?.all?.map(gr => gr.stats.map(x => x.v).join(',')).join('|')
  useEffect(() => {
    if (!p) { setImg(null); return }
    let dead = false, url = ''
    setErr(false)
    const hint = footballHintFromRecap(recapKind, blurb, p.line)
    const st = playerStory(p, g, sport, { box: d.box, badge, hint })
    // football box rows often have no headshot; the game roster does
    if (!st.headshot && d.roster[p.id]?.headshot) st.headshot = d.roster[p.id].headshot
    const make = renderPlayerCard(st, size, mode, head, layout, kind === 'sticker').then(r => { if (!dead) setFits(r.allFits); return r.blob })
    make.then(b => { if (dead) return; url = URL.createObjectURL(b); setImg(old => { if (old) setTimeout(() => URL.revokeObjectURL(old.url), 1000); return { url, blob: b } }) }).catch(() => { if (!dead) setErr(true) })
    return () => { dead = true }
    // re-render when the player's line moves (live) or the score changes
  }, [p?.line, allKey, p?.id, g.home.score, g.away.score, g.state, kind, size, mode, head, layout, badge, recapKind, blurb])
  const name = p ? `otb-${sport}-${slug(p.short)}-${slug(g.away.abbr)}-${slug(g.home.abbr)}${kind === 'card' ? '' : `-${kind}`}-${size}` : 'otb-player'
  return (
    <Sheet open={!!id} onClose={onClose} title={p ? `Share ${p.short}'s game` : 'Share'}>
      <div className="space-y-3 px-2 pb-3" data-testid="player-share">
        {!p ? <p className="text-[13px] text-mute">No box score line for this player yet.</p> : (
          <>
            <div className="flex items-center gap-3"><PerfFace p={p} side={sideOf(g, p.side)} size={44} /><div className="min-w-0 leading-tight"><div className="truncate text-[15px] font-bold text-bone">{p.name}</div><div className="truncate text-[12.5px] text-soft">{p.line}</div></div></div>
            <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Share type" data-testid="share-types">
              {KINDS.map(k => (
                <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} onClick={() => setKind(k.id)} data-testid={`share-type-${k.id}`}
                  className={`min-h-[48px] rounded-[12px] border px-2 py-2 text-left ${kind === k.id ? 'border-brand bg-brand/[.12]' : 'border-white/[.08] bg-white/[.03] hover:bg-white/[.06]'}`}>
                  <div className="text-[12.5px] font-extrabold text-bone">{k.label}</div>
                  <div className="mt-0.5 text-[10.5px] leading-tight text-mute">{k.note}</div>
                </button>
              ))}
            </div>
            <SizePicker value={size} onChange={setSize} />
            <div className="flex flex-wrap items-center justify-center gap-2">
              <StatsToggle value={mode} onChange={setMode} allFits={fits} />
              {kind === 'card' && <HeadToggle value={head} onChange={setHead} />}
            </div>
            <SizeFrame size={size} className={kind === 'sticker' ? 'otb-checker' : ''}>
              {img ? <img src={img.url} alt={`${p.short} share ${kind}`} className={`h-full w-full ${kind === 'sticker' ? 'object-contain' : 'object-cover'}`} data-testid="player-share-img" /> : <div className="flex h-full items-center justify-center text-[12.5px] text-mute">{err ? 'Could not make the image' : 'Making the image…'}</div>}
            </SizeFrame>
            <button type="button" className="btn btn-brand w-full" disabled={!img || sh.busy} data-testid="player-share-go"
              onClick={() => img && sh.run(async () => img.blob, name, `${p.short} · ${g.away.abbr} @ ${g.home.abbr}`)}>
              <span className="inline-flex items-center gap-2"><ShareIcon />{sh.busy ? 'Sharing' : sh.note || 'Share image'}</span>
            </button>
            <p className="text-center text-[11px] text-mute">{kind === 'sticker' ? 'Transparent PNG · ' : ''}{sizeNote(size)} · Stats from the box score.</p>
          </>
        )}
      </div>
    </Sheet>
  )
}

// ---------- recap share sheet ----------

export function RecapShareSheet({ d, g, sport, pre, open, onClose }: { d: GameDetail; g: HubGame; sport: Sport; pre: PregameFile | null | undefined; open: boolean; onClose(): void }) {
  const [size, setSize] = useState<ShareSize>('story')
  const [img, setImg] = useState<{ url: string; blob: Blob } | null>(null)
  const [err, setErr] = useState(false)
  const sh = useShare()
  const e = pregameFor(pre, g)
  useEffect(() => {
    if (!open) return
    let dead = false
    setErr(false)
    renderRecapSized(recapStory(d, g, sport, e), size).then(b => { if (dead) return; const url = URL.createObjectURL(b); setImg(old => { if (old) setTimeout(() => URL.revokeObjectURL(old.url), 1000); return { url, blob: b } }) }).catch(() => { if (!dead) setErr(true) })
    return () => { dead = true }
  }, [open, size, g.home.score, g.away.score, g.state, d.plays.length])
  return (
    <Sheet open={open} onClose={onClose} title="Share recap">
      <div className="space-y-3 px-2 pb-3" data-testid="recap-share-sheet">
        <SizePicker value={size} onChange={setSize} />
        <SizeFrame size={size}>
          {img ? <img src={img.url} alt="Recap share image" className="h-full w-full object-cover" data-testid="recap-share-img" /> : <div className="flex h-full items-center justify-center text-[12.5px] text-mute">{err ? 'Could not make the image' : 'Making the image…'}</div>}
        </SizeFrame>
        <button type="button" className="btn btn-brand w-full" disabled={!img || sh.busy} data-testid="recap-share-go"
          onClick={() => img && sh.run(async () => img.blob, `otb-${sport}-${slug(g.away.abbr)}-${slug(g.home.abbr)}-recap-${size}`, `${g.away.abbr} ${g.away.score} @ ${g.home.abbr} ${g.home.score}`)}>
          <span className="inline-flex items-center gap-2"><ShareIcon />{sh.busy ? 'Sharing' : sh.note || 'Share image'}</span>
        </button>
        <p className="text-center text-[11px] text-mute">{sizeNote(size)} · Score, win chance and box score.</p>
      </div>
    </Sheet>
  )
}
