import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { calibrateOver } from '../../sim/calibration'
import { hashString } from '../../sim/rng'
import { useWidth } from '../../ui'
import { useNfl } from '../store'
import { tcolor, fmtLine } from '../lib'
import { fb } from '../sportCfg'
import type { NflSlateGame } from '../bundle'
import { choreo, defRosterOf, defSlotFor, newFrame, rosterOf, slotOf, MID } from '../choreo'
import { applyStep, clockAt, newBox, simulateLogged, shortName, type Banner, type Box, type Line, type Replay, type Step } from '../replay'
import Field, { FIELD_VB } from './Field'
import { Billboard, FieldStage, PinFace, pct, pinPhoto, useTilt } from './FieldStage'
import { FieldTurfWeather, FieldWeather } from '../../hub/FieldWeather'
import { fieldEffectOf, weatherFromSlate } from '../../hub/weather'
import type { TeamSim } from '../types'
import { startLine } from '../markets'
import { pOver, pmfMean } from '../../sim/pmf'
import { Callout, DeckTabs, FeedItem, PlayStrip, PropsPanel, ScoreHeader, Timeline, type Badge, type CalloutTone, type DeckTab, type PropRow, type TlEvent } from '../../components/replay/ReplayDeck'

const SPEEDS = [1, 2, 4, 8] as const
const BANNER_TONE: Record<Banner['kind'], CalloutTone> = { td: 'brand', fg: 'bone', turnover: 'bad', big: 'brand', period: 'dark', final: 'bone' }
const FEED_MAX = 60
const badgeOf = (s: Step): Badge | undefined => {
  const b = s.banner
  if (b?.kind === 'td') return b.title.startsWith('SAFETY') ? 'SAF' : 'TD'
  if (b?.kind === 'fg') return 'FG'
  if (b?.title === 'INTERCEPTED') return 'INT'
  if (b?.title === 'FUMBLE') return 'FUM'
  if (s.kind === 'pen' || s.tags.includes('Flag')) return 'FLAG'
  return undefined
}
/** Name to ESPN id and jersey for one sim team, for the ball carrier's pin */
function peopleOf(t: TeamSim): Map<string, { id: string; number?: number }> {
  const m = new Map<string, { id: string; number?: number }>()
  for (const p of [t.qb, ...t.rbs, ...t.rec, t.k]) if (p && !m.has(p.name)) m.set(p.name, { id: p.id, number: p.number })
  return m
}
const fmtSecs = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

interface Live {
  idx: number; tp: number; playing: boolean; speed: number; done: boolean
  box: Box; feed: Step[]; banners: { b: Banner; born: number; id: number }[]
  hs: number; as: number; scoreShown: boolean; bid: number; lastPrune: number
  /** Furthest step watched. The timeline only lets you go back to it, never past. */
  maxIdx: number
  snap: boolean; camX: number; follow: boolean; narrow: boolean
  tag: Map<number, string>
  /** Credited defenders this step: marker index 11..21 to full name, and the lead's marker index (or -1) */
  dtag: Map<number, string>; dlead: number
  /** The ball carrier's pin: marker index (-1 for none) and who it shows */
  pinIdx: number; pin: { name: string; o: 0 | 1 } | null
}
const fresh = (): Live => ({ idx: 0, tp: 0, playing: true, speed: 2, done: false, box: newBox(), feed: [], banners: [], hs: 0, as: 0, scoreShown: false, bid: 0, lastPrune: 0, maxIdx: 0, snap: true, camX: 50, follow: true, narrow: false, tag: new Map(), pinIdx: -1, pin: null, dtag: new Map(), dlead: -1 })

/** A fresh seed for each watched game, so every press is a new one-off game */
const freshSeed = (gameId: string) => ((hashString(gameId) ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0) || 1

/**
 * The watchable game. Nothing is simulated or shown until Watch is pressed: then one fresh game is played snap by snap and the score
 * only moves when points go on the board. The final appears at the end, never before (no list of run scores, no final in a chip).
 */
export default function FieldReplay({ game }: { game: NflSlateGame }) {
  const [seed, setSeed] = useState<number | null>(null)
  const go = useCallback(() => setSeed(freshSeed(game.id)), [game.id])
  if (seed === null) return <WatchStart game={game} onWatch={go} />
  return <LiveField key={seed} game={game} seed={seed} onAnother={go} />
}

function WatchStart({ game, onWatch }: { game: NflSlateGame; onWatch(): void }) {
  const { home, away } = game
  const colors = [tcolor(home), tcolor(away)]
  const tilt = useTilt()
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="field-replay">
      <div className="flex flex-wrap items-center gap-2" data-testid="replay-controls">
        <span className="num w-full text-xs text-mute sm:ml-auto sm:w-auto">A fresh run from the sim engine{game.odds ? ` · ${home.abbr} ${fmtLine(game.odds.spreadHome)} · total ${game.odds.total}` : ''}</span>
      </div>
      <div className="relative w-full overflow-hidden rounded-2xl border border-line bg-ink-950 flex flex-col justify-end px-2 pb-2 pt-1 sm:px-4 sm:pb-4" style={{ minHeight: 310, boxShadow: 'none' }} data-testid="watch-start">
        <div><FieldStage tilt={tilt} aspect={`${FIELD_VB.w} / ${FIELD_VB.h}`} weather={<FieldWeather effect={fieldEffectOf(weatherFromSlate(game.weather, game.roof))} />} turfWeather={<FieldTurfWeather effect={fieldEffectOf(weatherFromSlate(game.weather, game.roof))} />}><Field homeAbbr={home.abbr} awayAbbr={away.abbr} homeColor={colors[0]} awayColor={colors[1]} homeName={home.short} awayName={away.short} flatPosts={!tilt} stretch={tilt ? 2.2 : 1} /></FieldStage></div>
        <div className="absolute inset-0 grid place-items-center bg-ink-950/70 p-3 backdrop-blur-[2px]">
          <div className="panel w-[min(460px,100%)] p-4 text-center sm:p-6">
            <div className="label">Live sim · {away.abbr} at {home.abbr}</div>
            <div className="mt-1 text-[20px] font-bold leading-tight sm:text-[24px]">Watch one game, <span className="text-brand">live</span></div>
            <p className="mx-auto mt-2 max-w-sm text-[12.5px] leading-snug text-soft">Press Play and a brand new game is simulated snap by snap. Nobody knows the score yet: it shows only as points go on the board, and the final comes at the whistle.</p>
            <button className="btn btn-brand mt-3 min-h-[44px] px-6" data-testid="watch-btn" onClick={onWatch}>Play</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function LiveField({ game, seed, onAnother }: { game: NflSlateGame; seed: number; onAnother(): void }) {
  const { ctxOf, sims } = useNfl()
  const [deck, setDeck] = useState<DeckTab>('pbp')
  const { home, away } = game
  const colors = useMemo(() => [tcolor(home), tcolor(away)], [home, away])
  const ctx = useMemo(() => ctxOf(game), [ctxOf, game])
  // One game, generated when Watch was pressed. Its result stays out of the page until playback reaches it.
  const rp = useMemo<Replay>(() => simulateLogged(ctx, seed), [ctx, seed])
  const steps = rp.steps
  const rosters = useMemo(() => [rosterOf(ctx.home), rosterOf(ctx.away)], [ctx])
  const defRosters = useMemo(() => [defRosterOf(ctx.home), defRosterOf(ctx.away)], [ctx])

  const [wrapRef, wrapW] = useWidth<HTMLDivElement>()
  const narrow = wrapW > 0 && wrapW < 640
  const [follow, setFollow] = useState(true)
  const [, force] = useReducer((n: number) => n + 1, 0)
  const S = useRef<Live>(fresh())
  const [speed, setSpeedState] = useState(2)
  const [playing, setPlayingState] = useState(true)
  const svgEl = useRef<SVGSVGElement | null>(null)
  const dotEls = useRef<(SVGGElement | null)[]>([])
  const dotCirc = useRef<(SVGCircleElement | null)[]>([])
  const dotNum = useRef<(SVGTextElement | null)[]>([])
  const ballEl = useRef<SVGGElement | null>(null)
  const shadowEl = useRef<SVGEllipseElement | null>(null)
  const losEl = useRef<SVGLineElement | null>(null)
  const fdEl = useRef<SVGLineElement | null>(null)
  const flagEl = useRef<SVGGElement | null>(null)
  const tagEl = useRef<SVGGElement | null>(null)
  const tagTxt = useRef<SVGTextElement | null>(null)
  const dTagEl = useRef<SVGGElement | null>(null)
  const dTagTxt = useRef<SVGTextElement | null>(null)
  const clockEl = useRef<HTMLSpanElement | null>(null)
  const pinEl = useRef<HTMLDivElement | null>(null)
  const tilt = useTilt()
  const people = useMemo(() => [peopleOf(ctx.home), peopleOf(ctx.away)], [ctx])

  S.current.narrow = narrow
  S.current.follow = follow

  const begin = useCallback((st: Live, step: Step, now: number) => {
    applyStep(st.box, step)
    st.feed.unshift(step)
    if (st.feed.length > FEED_MAX) st.feed.pop()
    if (step.banner) { st.banners.push({ b: step.banner, born: now, id: st.bid++ }); if (st.banners.length > (st.narrow ? 1 : 2)) st.banners.shift() }
    const prev = steps[step.i - 1]
    st.hs = prev ? prev.hs : 0; st.as = prev ? prev.as : 0
    st.scoreShown = !step.scoring
    if (step.scoring === false) { st.hs = step.hs; st.as = step.as }
    // actor labels and colours
    const ro = rosters[step.o]
    const oc = colors[step.o], dc = colors[1 - step.o]
    const isKick = step.kind === 'kick'
    const wSlot = slotOf(ro, step.who, step.kind === 'run' ? 1 : 0), tSlot = slotOf(ro, step.tgt, 5)
    st.tag = new Map(); st.pinIdx = -1
    if (!isKick) {
      if (step.who) st.tag.set(wSlot, step.who)
      if (step.tgt) st.tag.set(tSlot, step.tgt)
    }
    // defenders: starters by position slot, a credited backup takes over a slot of his group for this snap
    const dro = defRosters[1 - step.o]
    st.dtag = new Map(); st.dlead = -1
    const dNames = dro.names.slice(), dNums = dro.nums.slice()
    if (!isKick && dro.has && step.dc) {
      const taken = new Set<number>()
      for (const nm of step.dc.names) {
        const slot = defSlotFor(dro, nm, taken)
        taken.add(slot)
        dNames[slot] = nm; dNums[slot] = dro.numOf.get(nm)
        st.dtag.set(11 + slot, nm)
        if (nm === step.dc.lead) st.dlead = 11 + slot
      }
    }
    for (let i = 0; i < 22; i++) {
      const c = dotCirc.current[i]
      const credited = i >= 11 && st.dtag.has(i)
      if (c) {
        c.setAttribute('fill', i < 11 ? oc : dc); c.setAttribute('stroke', credited ? '#0090e8' : i < 11 ? '#f4f4ee' : '#1d1d1d')
        c.setAttribute('stroke-width', credited ? '0.6' : '0.28')
        c.setAttribute('r', i < 11 ? '1.2' : isKick || !dro.has ? '1.05' : '1.2')
      }
      const n = dotNum.current[i]
      if (n) {
        let txt = ''
        if (i < 6 && !isKick) {
          const nm = st.tag.get(i)
          const num = (nm ? ro.numOf.get(nm) : undefined) ?? ro.nums[i]
          txt = num === undefined ? '' : String(num)
        }
        if (i >= 11 && !isKick && dro.has) { const dn = dNums[i - 11]; txt = dn === undefined ? '' : String(dn) }
        n.textContent = txt
      }
    }
    const los = losEl.current, fd = fdEl.current
    if (los) { los.setAttribute('x1', String(step.x0)); los.setAttribute('x2', String(step.x0)); los.style.opacity = isKick ? '0' : '1' }
    if (fd) { const fx = step.fdx ?? (step.dir === 1 ? 100 : 0); fd.setAttribute('x1', String(fx)); fd.setAttribute('x2', String(fx)); fd.style.opacity = isKick || step.kind === 'pen' ? '0' : '1' }
  }, [steps, rosters, defRosters, colors])

  const reset = useCallback(() => {
    const st = S.current
    const keep = { speed: st.speed, playing: true }
    Object.assign(st, fresh(), keep, { narrow: st.narrow, follow: st.follow })
    if (steps.length) begin(st, steps[0], performance.now())
    setPlayingState(true)
    force()
  }, [steps, begin])

  useEffect(() => { reset() }, [reset])

  useEffect(() => {
    const st = S.current
    const F = newFrame()
    const px = new Array(22).fill(50), py = new Array(22).fill(MID)
    let bx = 50, by = MID, bz = 0
    let raf = 0, last = performance.now()
    const frame = (now: number) => {
      if (document.hidden) return
      const dt = Math.min(64, now - last); last = now
      let changed = false
      const step0 = steps[st.idx]
      if (step0 && st.playing && !st.done) st.tp += (dt / 1000) * st.speed
      while (!st.done && steps[st.idx] && st.tp >= steps[st.idx].dur) {
        const s = steps[st.idx]
        st.tp -= s.dur
        st.hs = s.hs; st.as = s.as; st.scoreShown = true
        st.idx++
        if (st.idx >= steps.length) { st.done = true; st.idx = steps.length - 1; st.tp = steps[st.idx].dur; changed = true; break }
        st.maxIdx = Math.max(st.maxIdx, st.idx)
        begin(st, steps[st.idx], now)
        changed = true
      }
      const step = steps[st.idx]
      if (step) {
        const p = Math.min(1, st.tp / step.dur)
        if (!st.scoreShown && p >= 0.78) { st.hs = step.hs; st.as = step.as; st.scoreShown = true; changed = true }
        choreo(step, p, rosters[step.o], F)
        const tau = 95 / Math.sqrt(st.speed)
        const k = st.snap ? 1 : 1 - Math.exp(-dt / tau)
        for (let i = 0; i < 22; i++) {
          px[i] += (F.x[i] - px[i]) * k; py[i] += (F.y[i] - py[i]) * k
          const g = dotEls.current[i]
          if (g) g.setAttribute('transform', `translate(${px[i].toFixed(2)} ${py[i].toFixed(2)})`)
        }
        if (F.carrier >= 0) { bx = px[F.carrier] + step.dir * 0.55; by = py[F.carrier] + 0.3; bz = 0 }
        else { const kb = st.snap ? 1 : 1 - Math.exp(-dt / 28); bx += (F.bx - bx) * kb; by += (F.by - by) * kb; bz += (F.bz - bz) * kb }
        const sc = 1 + bz * 0.035
        ballEl.current?.setAttribute('transform', `translate(${bx.toFixed(2)} ${(by - bz * 0.42).toFixed(2)}) scale(${sc.toFixed(3)})`)
        shadowEl.current?.setAttribute('transform', `translate(${bx.toFixed(2)} ${(by + 0.25).toFixed(2)})`)
        if (shadowEl.current) shadowEl.current.setAttribute('opacity', String(F.carrier >= 0 ? 0 : 0.35))
        const flag = flagEl.current
        if (flag) { if (F.flag >= 0) { flag.setAttribute('transform', `translate(${F.flag.toFixed(2)} ${(MID - 8).toFixed(2)})`); flag.style.opacity = '1' } else flag.style.opacity = '0' }
        // name tag follows the carrier or the passer
        const tg = tagEl.current
        const full = F.carrier >= 0 ? st.tag.get(F.carrier) : undefined
        const name = full ? shortName(full) : undefined
        if (tg && tagTxt.current) {
          // the svg tag is the flat fallback's label only when the pin is hidden; the pin carries the name
          tg.style.opacity = '0'
          if (name && tagTxt.current.textContent !== name) tagTxt.current.textContent = name
        }
        // pin: the carrier, or while the ball is in the air the last player who held it (the passer until the catch)
        if (F.carrier >= 0 && full) st.pinIdx = F.carrier
        const pinName = st.pinIdx >= 0 ? st.tag.get(st.pinIdx) : undefined
        const pin = pinName && step.kind !== 'kick' && !st.done ? { name: pinName, o: step.o } : null
        if ((pin?.name ?? '') !== (st.pin?.name ?? '') || pin?.o !== st.pin?.o) { st.pin = pin; changed = true }
        // credited defender's name follows his marker once the play is nearly over
        const dtg = dTagEl.current
        if (dtg && dTagTxt.current) {
          const lead = st.dlead >= 0 ? st.dtag.get(st.dlead) : undefined
          if (lead && p >= 0.55) { dtg.setAttribute('transform', `translate(${px[st.dlead].toFixed(2)} ${(py[st.dlead] + 2.9).toFixed(2)})`); dtg.style.opacity = '1'; const t = shortName(lead); if (dTagTxt.current.textContent !== t) dTagTxt.current.textContent = t }
          else dtg.style.opacity = '0'
        }
        // clock
        if (clockEl.current) {
          const e = step.e0 + (step.e1 - step.e0) * p
          const full = step.kind === 'kick' ? step.clock : clockAt(e)
          const t = full.split(' ')[1] ?? full
          if (clockEl.current.textContent !== t) clockEl.current.textContent = t
        }
        // camera
        const svg = svgEl.current
        if (svg) {
          const A = st.narrow && st.follow ? 1.25 : FIELD_VB.w / FIELD_VB.h
          const w = st.narrow && st.follow ? FIELD_VB.h * A : FIELD_VB.w
          const half = w / 2
          const target = st.narrow && st.follow ? Math.min(FIELD_VB.x + FIELD_VB.w - half, Math.max(FIELD_VB.x + half, bx + step.dir * 6)) : FIELD_VB.x + FIELD_VB.w / 2
          const kc = st.snap ? 1 : 1 - Math.exp(-dt / (330 / Math.sqrt(st.speed)))
          st.camX += (target - st.camX) * kc
          const vb = `${(st.camX - half).toFixed(2)} ${FIELD_VB.y} ${w.toFixed(2)} ${FIELD_VB.h}`
          if (svg.getAttribute('viewBox') !== vb) svg.setAttribute('viewBox', vb)
          const pe = pinEl.current
          if (pe) {
            if (st.pin && st.pinIdx >= 0) {
              const [lx, ty] = pct(px[st.pinIdx], py[st.pinIdx] - 0.6, { x: st.camX - half, y: FIELD_VB.y, w, h: FIELD_VB.h })
              pe.style.left = `${lx.toFixed(2)}%`; pe.style.top = `${ty.toFixed(2)}%`; pe.style.opacity = lx < -2 || lx > 102 ? '0' : '1'
            } else pe.style.opacity = '0'
          }
        }
        st.snap = false
      }
      if (now - st.lastPrune > 200) {
        st.lastPrune = now
        const n = st.banners.length
        st.banners = st.banners.filter(x => now - x.born < 2600)
        if (st.banners.length !== n) changed = true
      }
      if (changed) force()
      raf = requestAnimationFrame(frame)
    }
    st.snap = true
    const onVis = () => { if (!document.hidden) raf = requestAnimationFrame(frame) }
    document.addEventListener('visibilitychange', onVis)
    raf = requestAnimationFrame(frame)
    return () => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVis) }
  }, [steps, rosters, begin])

  // a layout change (zoom toggle or resize) should snap the camera
  useEffect(() => { S.current.snap = true }, [narrow, follow])

  const setSpeed = (v: number) => { S.current.speed = v; setSpeedState(v) }
  const setPlaying = (v: boolean) => { S.current.playing = v; setPlayingState(v) }
  const skip = () => {
    const st = S.current
    st.box = newBox(); st.feed = []; st.banners = []
    for (let i = 0; i < steps.length; i++) { applyStep(st.box, steps[i]); if (i >= steps.length - FEED_MAX) st.feed.unshift(steps[i]) }
    st.idx = steps.length - 1; st.maxIdx = st.idx; st.tp = steps[st.idx].dur; st.done = true; st.hs = rp.hs; st.as = rp.as; st.scoreShown = true
    force()
  }
  const roll = onAnother
  /** Jump back to a play already watched */
  const seek = (k: number) => {
    const st = S.current
    k = Math.max(0, Math.min(st.maxIdx, k))
    st.box = newBox(); st.feed = []; st.banners = []
    for (let i = 0; i < k; i++) { applyStep(st.box, steps[i]); st.feed.unshift(steps[i]) }
    if (st.feed.length > FEED_MAX) st.feed.length = FEED_MAX
    st.idx = k; st.tp = 0; st.done = false; st.snap = true
    begin(st, steps[k], performance.now())
    st.banners = []
    force()
  }

  const st = S.current
  const cur = steps[st.idx]
  const final = st.done
  const homeWon = rp.hs > rp.as, tied = rp.hs === rp.as
  const o = game.odds
  const spreadRes = o ? rp.hs - rp.as + o.spreadHome : 0
  const total = rp.hs + rp.as
  const zoomed = narrow && follow
  const results = o ? (
    <div className="mt-2 grid grid-cols-3 gap-1.5 text-left sm:mt-4 sm:gap-2" data-testid="final-results">
      <Res label="Spread" line={`${home.abbr} ${fmtLine(o.spreadHome)}`} result={spreadRes === 0 ? 'PUSH' : spreadRes > 0 ? `${home.abbr} COVERS` : `${away.abbr} COVERS`} good={spreadRes !== 0} />
      <Res label="Total" line={`${o.total}`} result={total === o.total ? 'PUSH' : total > o.total ? `OVER ${total}` : `UNDER ${total}`} good={total !== o.total} />
      <Res label="Winner" line="Moneyline" result={tied ? 'TIE' : `${homeWon ? home.abbr : away.abbr} WINS`} good />
    </div>
  ) : null
  const aspect = zoomed ? '5 / 4' : `${FIELD_VB.w} / ${FIELD_VB.h}`
  const doneDrives = rp.drives.filter(d => d.last < st.idx || (final && d.last <= st.idx))
  const live = rp.drives.find(d => d.first <= st.idx && d.last >= st.idx && !final)
  const scoring = steps.filter(s => s.scoring && (s.i < st.idx || (s.i === st.idx && st.scoreShown)))
  const reachStep = steps[st.maxIdx]
  const axis = Math.max(3600, reachStep?.e1 ?? 0)
  const tlEvents: TlEvent[] = rp.drives.filter(d => d.last < st.maxIdx || (final && d.last <= st.maxIdx)).map(d => {
    const e = steps[d.last]
    const to = /Interception|Fumble|downs/.test(d.result)
    return { id: d.i, at: (e?.e1 ?? 0) / axis, color: d.scored ? colors[d.team] : to ? '#ff4d4d' : '#5a5750', big: d.result === 'Touchdown', label: `${d.result} · ${[home.abbr, away.abbr][d.team]} · ${e?.clock ?? ''}` }
  })
  const posE = cur ? cur.e0 + (cur.e1 - cur.e0) * Math.min(1, st.tp / cur.dur) : 0
  const seekAt = (at: number) => {
    const target = at * axis
    let k = 0
    for (let i = 0; i <= st.maxIdx; i++) if (steps[i].e0 <= target + 0.01) k = i
    seek(k)
  }
  const sum = sims[game.id]?.summary
  const propRows: PropRow[] = []
  if (sum) for (const t of [0, 1] as const) {
    const ps = sum.players.filter(p => p.team === t)
    const best = (pos: string[], stat: 'pyds' | 'ryds' | 'ryd', n: number) => ps.filter(p => pos.includes(p.pos) && p.stats[stat]).sort((a, b) => pmfMean(b.stats[stat]!) - pmfMean(a.stats[stat]!)).slice(0, n)
    const add = (p: typeof ps[number], stat: 'pyds' | 'ryds' | 'ryd', label: string, m: Map<string, Line>) => {
      const pmf = p.stats[stat]!
      const line = startLine(pmf, 5)
      propRows.push({ id: `${p.id}.${stat}`, name: shortName(p.name), team: [home.abbr, away.abbr][t], color: colors[t], label, line, cur: m.get(p.name)?.yds ?? 0, simP: calibrateOver(stat, pOver(pmf, line), fb().propLeague) })
    }
    best(['QB'], 'pyds', 1).forEach(p => add(p, 'pyds', 'Pass yds', st.box.pass[t]))
    best(['RB'], 'ryds', 1).forEach(p => add(p, 'ryds', 'Rush yds', st.box.rush[t]))
    best(['WR', 'TE'], 'ryd', 2).forEach(p => add(p, 'ryd', 'Rec yds', st.box.rec[t]))
  }

  const pinP = st.pin
  const pinPerson = pinP ? people[pinP.o].get(pinP.name) : undefined
  const pinView = pinP ? <PinFace key={pinP.name} name={pinP.name} photo={pinPhoto(undefined, pinPerson?.id)} jersey={pinPerson?.number} color={colors[pinP.o]} label={shortName(pinP.name)} /> : null
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="field-replay">
      <div className="flex flex-wrap items-center gap-2" data-testid="replay-controls">
        <button className="btn btn-brand" disabled={final} onClick={() => setPlaying(!playing)}>{final ? 'Final' : playing ? 'Pause' : 'Play'}</button>
        <div className="flex rounded-lg border border-line bg-ink-800 p-0.5 text-xs font-bold" role="group" aria-label="Playback speed">
          {SPEEDS.map(v => <button key={v} onClick={() => setSpeed(v)} aria-pressed={speed === v} className={`min-h-[40px] rounded-md px-3.5 py-1.5 sm:min-h-0 sm:px-2.5 ${speed === v ? 'bg-brand text-ink-950' : 'text-mute'}`}>{v}x</button>)}
        </div>
        <button className="btn" onClick={skip} disabled={final}>Skip to the end</button>
        {narrow && <button className="btn" aria-pressed={follow} onClick={() => setFollow(!follow)}>{follow ? 'Show full field' : 'Zoom to the ball'}</button>}
        <button className="btn" data-testid="sim-another" onClick={roll}>Simulate a new game</button>
        <span className="num w-full text-xs text-mute sm:ml-auto sm:w-auto">One run from the sim engine · seed {rp.seed}{o ? ` · ${home.abbr} ${fmtLine(o.spreadHome)} · total ${o.total}` : ''}</span>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_330px]">
        <div className="min-w-0">
          <div className="mb-3">
            <ScoreHeader home={{ abbr: home.abbr, color: colors[0], score: st.hs, ball: cur?.o === 0 && !final }} away={{ abbr: away.abbr, color: colors[1], score: st.as, ball: cur?.o === 1 && !final }}
              period={final ? 'FINAL' : (cur?.clock.split(' ')[0] ?? 'Q1')} clock={<span ref={clockEl} />} status={`${away.abbr} @ ${home.abbr} · Week ${game.week}`} />
          </div>
          <div ref={wrapRef} className={`relative w-full overflow-hidden rounded-2xl gh-glow sim-stage ${tilt ? 'px-1.5 pb-2.5 sm:px-4 sm:pb-4' : ''}`} style={{ boxShadow: 'none' }} data-testid="field-stage" data-zoom={zoomed ? '1' : '0'}>
            <FieldStage tilt={tilt} aspect={aspect} posts={!zoomed} testId="replay-tilt"
              weather={<FieldWeather effect={fieldEffectOf(weatherFromSlate(game.weather, game.roof))} />} turfWeather={<FieldTurfWeather effect={fieldEffectOf(weatherFromSlate(game.weather, game.roof))} />}
              stand={<Billboard elRef={pinEl} style={{ opacity: 0 }} testId="pin-anchor">{pinView}</Billboard>}>
            <Field homeAbbr={home.abbr} awayAbbr={away.abbr} homeColor={colors[0]} awayColor={colors[1]} homeName={home.short} awayName={away.short} flatPosts={!tilt || zoomed} stretch={tilt ? 2.2 : 1} svgRef={svgEl}>
              <line ref={losEl} y1={0.3} y2={53} stroke="#f4f4ee" strokeWidth={0.55} opacity={0.95} style={{ transition: 'opacity .2s' }} />
              <line ref={fdEl} y1={0.3} y2={53} stroke="#f2cd2f" strokeWidth={0.55} opacity={0.95} style={{ transition: 'opacity .2s' }} />
              <ellipse ref={shadowEl} rx={0.9} ry={0.5} fill="#000" opacity={0.3} />
              {Array.from({ length: 22 }, (_, i) => (
                <g key={i} ref={el => { dotEls.current[i] = el }} transform="translate(50 26.65)">
                  <circle ref={el => { dotCirc.current[i] = el }} r={i < 11 ? 1.2 : 1.05} fill={colors[i < 11 ? 0 : 1]} stroke={i < 11 ? '#f4f4ee' : '#1d1d1d'} strokeWidth={0.28} />
                  <text ref={el => { dotNum.current[i] = el }} textAnchor="middle" y={0.52} fontSize={1.45} fontWeight={800} fill="#fff" stroke="#1d1d1d" strokeWidth={0.38} paintOrder="stroke" fontFamily="'Barlow Condensed', sans-serif" />
                </g>
              ))}
              <g ref={flagEl} opacity={0}><path d="M0 0 V 4 M0 0.2 L 2.4 1 L 0 1.9" stroke="#1d1d1d" strokeWidth={0.2} fill="#f2c230" /></g>
              <g ref={ballEl}>
                <ellipse rx={1.05} ry={0.66} fill="#8a4a1c" stroke="#f4f4ee" strokeWidth={0.18} />
                <path d="M -0.4 0 H 0.4 M -0.2 -0.22 V 0.22 M 0 -0.24 V 0.24 M 0.2 -0.22 V 0.22" stroke="#fff" strokeWidth={0.09} />
              </g>
              <g ref={dTagEl} opacity={0}>
                <text ref={dTagTxt} textAnchor="middle" fontSize={1.8} fontWeight={800} fill="#8fd0ff" stroke="#1d1d1d" strokeWidth={0.55} paintOrder="stroke" fontFamily="'Barlow Condensed', sans-serif" />
              </g>
              <g ref={tagEl} opacity={0}>
                <text ref={tagTxt} textAnchor="middle" fontSize={1.9} fontWeight={800} fill="#f4f4ee" stroke="#1d1d1d" strokeWidth={0.55} paintOrder="stroke" fontFamily="'Barlow Condensed', sans-serif" />
              </g>
            </Field>
            </FieldStage>
            <div className="vignette pointer-events-none absolute inset-0" />
            <div className="pointer-events-none absolute left-1/2 top-2 flex w-[92%] -translate-x-1/2 flex-col items-center gap-1.5" aria-live="polite">
              {st.banners.map(({ b, id }) => (
                <Callout key={id} title={b.title} sub={b.sub} tone={BANNER_TONE[b.kind]} />
              ))}
            </div>
            {final && (
              <div className="fade-in absolute inset-0 grid place-items-center overflow-auto bg-ink-950/85 p-2 backdrop-blur-sm" data-testid="final-overlay">
                <div className="panel w-[min(560px,100%)] p-2.5 text-center sm:p-5">
                  <div className="label">Final{rp.ot ? ' / OT' : ''}</div>
                  <div className="mt-1.5 flex items-center justify-center gap-4 sm:mt-3 sm:gap-8">
                    <Big abbr={home.abbr} color={colors[0]} score={rp.hs} win={homeWon} />
                    <div className="text-ink-500">to</div>
                    <Big abbr={away.abbr} color={colors[1]} score={rp.as} win={!homeWon && !tied} />
                  </div>
                  {!narrow && results}
                  <div className="mt-2 flex flex-wrap justify-center gap-2 sm:mt-4">
                    <button className="btn" onClick={reset}>Watch again</button>
                    <button className="btn btn-brand" onClick={roll}>Simulate a new game</button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {narrow && final && results && <div className="panel mt-3 px-3 pb-3 pt-1">{results}</div>}
          <div className="mt-3 space-y-2" data-testid="now-card">
            <PlayStrip pill={final ? 'Final' : cur?.kind === 'kick' ? 'Kickoff' : cur?.dd ?? ''} text={cur?.text}
              tags={cur?.tags.length ? <span className="hidden shrink-0 gap-1 sm:flex">{cur.tags.map(t => <span key={t} className="tag">{t}</span>)}</span> : undefined} />
            {cur?.dc && <div className="px-1"><DefChip step={cur} ro={defRosters[1 - cur.o]} abbr={(cur.o === 0 ? away : home).abbr} /></div>}
            <Timeline events={tlEvents} pos={posE / axis} reach={final ? 1 : ((reachStep?.e0 ?? 0) + (st.idx === st.maxIdx ? posE - (cur?.e0 ?? 0) : 0)) / axis} onSeek={seekAt} startLabel={cur?.clock.split(' ')[0] ?? 'Q1'} />
          </div>
          <p className="mt-2 text-[11.5px] leading-snug text-mute">One fresh run of the same play by play engine that makes the odds (seed {rp.seed}), played as it happens. Who ran, threw and caught, the yards and the result come from the log. Routes and blockers are drawn for show. Defenders are numbered from the team's healthy roster, and the tackle, sack, interception and pass defended credits are handed out from the engine's team totals by snap share and each player's real rates, so the defender named is one draw, not a simulated pursuit. The home team always attacks to the right. A single game is not a prediction.</p>
        </div>

        <div className="panel flex min-w-0 flex-col overflow-hidden xl:max-h-[760px]" data-testid="replay-deck">
          <DeckTabs value={deck} onChange={setDeck} />
          <div className="max-h-[520px] min-h-[240px] flex-1 overflow-y-auto overscroll-contain xl:max-h-none">
            {deck === 'pbp' && (
              <div className="space-y-px px-1.5 py-2">
                {st.feed.length === 0 && <div className="p-3 text-xs text-mute">Kickoff.</div>}
                {st.feed.map((f, i) => <FeedItem key={f.i} first={i === 0} clock={f.clock} sub={f.dd || undefined} text={f.text} color={colors[f.o]} badge={badgeOf(f)} />)}
              </div>
            )}
            {deck === 'box' && (
              <div className="space-y-3 p-2.5">
                <StatsPanel box={st.box} colors={colors} abbrs={[home.abbr, away.abbr]} />
                {[0, 1].map(t => <Leaders key={t} abbr={t === 0 ? home.abbr : away.abbr} name={t === 0 ? home.name : away.name} color={colors[t]} box={st.box} t={t} />)}
              </div>
            )}
            {deck === 'props' && <PropsPanel rows={propRows} final={final} />}
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <DrivesPanel rp={rp} done={doneDrives} live={live} cur={st.idx} colors={colors} abbrs={[home.abbr, away.abbr]} steps={steps} />
        <ScoringPanel list={scoring} colors={colors} abbrs={[home.abbr, away.abbr]} />
      </div>
    </div>
  )
}

function ScoreSide({ abbr, color, score, ball, right }: { abbr: string; color: string; score: number; ball: boolean; right?: boolean }) {
  return (
    <div className={`flex w-[104px] shrink-0 items-center gap-2 px-2.5 py-1.5 sm:w-[150px] sm:gap-3 sm:px-4 sm:py-2 ${right ? 'flex-row-reverse' : ''}`}>
      <div className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
      <div className={`min-w-0 ${right ? 'text-right' : ''}`}>
        <div className="display-num flex items-center gap-1 text-[13px] text-soft" style={{ justifyContent: right ? 'flex-end' : 'flex-start' }}>{abbr}<span className={`inline-block h-1.5 w-2.5 rounded-full ${ball ? 'bg-brand' : 'bg-transparent'}`} aria-label={ball ? 'Has the ball' : undefined} /></div>
        <div className="display text-[32px] leading-none num sm:text-[38px]">{score}</div>
      </div>
    </div>
  )
}
function Big({ abbr, color, score, win }: { abbr: string; color: string; score: number; win: boolean }) {
  return (
    <div className="text-center">
      <div className="mx-auto mb-1 h-2 w-12 rounded-full border border-line" style={{ background: color }} />
      <div className="text-xs font-bold tracking-widest text-mute">{abbr}</div>
      <div className={`display text-[44px] leading-none num sm:text-[72px] ${win ? 'text-bone' : 'text-ink-500'}`}>{score}</div>
    </div>
  )
}
function Res({ label, line, result, good }: { label: string; line: string; result: string; good: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-ink-800 p-2 sm:p-3">
      <div className="label">{label}</div>
      <div className="mt-0.5 truncate text-[11px] text-mute num sm:text-xs">{line}</div>
      <div className={`mt-1 text-[12px] font-extrabold leading-tight sm:text-[13px] ${good ? 'text-brand' : 'text-soft'}`}>{result}</div>
    </div>
  )
}

function DrivesPanel({ rp, done, live, cur, colors, abbrs, steps }: { rp: Replay; done: Replay['drives']; live?: Replay['drives'][number]; cur: number; colors: string[]; abbrs: string[]; steps: Step[] }) {
  const rows = [...(live ? [live] : []), ...[...done].reverse()]
  const shown = rows.slice(0, 14)
  void rp; void cur
  return (
    <div className="panel min-w-0 overflow-hidden">
      <div className="flex items-center justify-between border-b border-ink-700 px-4 py-2.5"><div className="label">Drives</div><span className="text-[11px] text-mute num">{done.length} {done.length === 1 ? "drive" : "drives"}{live ? " · 1 in progress" : ""}</span></div>
      {shown.length === 0 && <div className="p-4 text-xs text-mute">Drives show up as they finish.</div>}
      <div className="divide-y divide-ink-700/60">
        {shown.map(d => {
          const sx = steps[d.first]?.x0 ?? 50
          const last = live === d ? steps[Math.min(cur, d.last)] : steps[d.last]
          const ex = last ? last.x1 : sx
          const lo = Math.min(sx, ex), hi = Math.max(sx, ex)
          const q = steps[d.first]?.clock.split(' ')[0] ?? ''
          return (
            <div key={d.i} className="px-3 py-2 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colors[d.team] }} /><span className="font-bold">{abbrs[d.team]}</span><span className="text-mute num">{q}</span><span className="truncate text-mute">from {d.startSpot}</span></span>
                <span className={`shrink-0 text-right font-extrabold ${d.scored ? 'text-brand' : 'text-soft'}`}>{live === d ? 'In progress' : `${d.result}${d.scored ? ` +${d.scored}` : ''}`}</span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="relative h-2 min-w-0 flex-1 rounded-full bg-ink-700"><div className="absolute top-0 h-2 rounded-full" style={{ left: `${lo}%`, width: `${Math.max(1.5, hi - lo)}%`, background: colors[d.team] }} /></div>
                <span className="w-[112px] shrink-0 text-right text-[11px] text-mute num">{d.plays} plays · {d.yards} yds · {fmtSecs(d.secs)}</span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ScoringPanel({ list, colors, abbrs }: { list: Step[]; colors: string[]; abbrs: string[] }) {
  return (
    <div className="panel min-w-0 overflow-hidden">
      <div className="border-b border-ink-700 px-4 py-2.5"><div className="label">Scoring</div></div>
      {list.length === 0 && <div className="p-4 text-xs text-mute">No points yet.</div>}
      <div className="divide-y divide-ink-700/60">
        {list.map(s => (
          <div key={s.i} className="flex gap-2 px-3 py-2 text-[12px]">
            <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: colors[s.o] }} />
            <span className="w-[56px] shrink-0 text-mute num">{s.clock}</span>
            <span className="min-w-0 flex-1 font-medium">{s.banner?.title ?? ''} <span className="text-mute">{s.banner?.sub}</span></span>
            <span className="shrink-0 font-extrabold num">{abbrs[0]} {s.hs} · {abbrs[1]} {s.as}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function StatsPanel({ box, colors, abbrs }: { box: Box; colors: string[]; abbrs: string[] }) {
  const [h, a] = box.t
  const rows: [string, string, string][] = [
    ['Total yards', String(h.yards), String(a.yards)],
    ['Passing', String(h.pass), String(a.pass)],
    ['Rushing', String(h.rush), String(a.rush)],
    ['First downs', String(h.firstDowns), String(a.firstDowns)],
    ['Third down', `${h.thirdC}/${h.thirdA}`, `${a.thirdC}/${a.thirdA}`],
    ['Turnovers', String(h.turnovers), String(a.turnovers)],
    ['Sacks taken', String(h.sacks), String(a.sacks)],
    ['Penalties', `${h.pens}-${h.penYds}`, `${a.pens}-${a.penYds}`],
    ['Possession', fmtSecs(h.secs), fmtSecs(a.secs)],
  ]
  return (
    <div className="panel min-w-0 overflow-hidden">
      <div className="flex items-center justify-between border-b border-ink-700 px-4 py-2.5"><div className="label">Team stats</div>
        <div className="flex gap-3 text-[11px] font-bold">{[0, 1].map(t => <span key={t} className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: colors[t] }} />{abbrs[t]}</span>)}</div></div>
      <div className="divide-y divide-ink-700/50 text-[12.5px] num">
        {rows.map(([k, x, y]) => <div key={k} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-1.5"><span className="font-bold">{x}</span><span className="text-[11px] uppercase tracking-wider text-mute">{k}</span><span className="text-right font-bold">{y}</span></div>)}
      </div>
    </div>
  )
}

function Leaders({ abbr, name, color, box, t }: { abbr: string; name: string; color: string; box: Box; t: number }) {
  const top = (m: Map<string, Line>, key: 'yds' | 'att', n: number) => [...m.values()].filter(l => l.name).sort((x, y) => y[key] - x[key]).slice(0, n)
  const qb = top(box.pass[t], 'att', 1)
  const ru = top(box.rush[t], 'yds', 3)
  const re = top(box.rec[t], 'yds', 4)
  const df = [...box.def[t].values()].sort((x, y) => (y.sk * 3 + y.int * 3 + y.tk + y.pd * 0.5 + y.tfl) - (x.sk * 3 + x.int * 3 + x.tk + x.pd * 0.5 + x.tfl)).slice(0, 3)
  return (
    <div className="panel min-w-0 overflow-hidden">
      <div className="flex items-center justify-between border-b border-ink-700 px-4 py-2.5"><div className="flex items-center gap-2"><span className="h-3 w-1.5 rounded-full" style={{ background: color }} /><span className="text-sm font-extrabold">{name}</span></div><span className="text-xs text-mute">{abbr}</span></div>
      <div className="space-y-1 px-4 py-2.5 text-[12.5px] num">
        {qb.length + ru.length + re.length + df.length === 0 && <div className="text-xs text-mute">Player lines fill in as they play.</div>}
        {qb.map(l => <div key={l.name} className="flex justify-between gap-2"><span className="min-w-0 truncate font-semibold">{shortName(l.name)} <span className="text-[10px] text-mute">PASS</span></span><span className="shrink-0">{l.cmp}/{l.att} · {l.yds} yds{l.td ? ` · ${l.td} TD` : ''}{l.int ? ` · ${l.int} INT` : ''}</span></div>)}
        {ru.map(l => <div key={l.name} className="flex justify-between gap-2"><span className="min-w-0 truncate font-semibold">{shortName(l.name)} <span className="text-[10px] text-mute">RUSH</span></span><span className="shrink-0">{l.att} car · {l.yds} yds{l.td ? ` · ${l.td} TD` : ''}</span></div>)}
        {re.map(l => <div key={l.name} className="flex justify-between gap-2"><span className="min-w-0 truncate font-semibold">{shortName(l.name)} <span className="text-[10px] text-mute">REC</span></span><span className="shrink-0">{l.cmp}/{l.att} tgt · {l.yds} yds{l.td ? ` · ${l.td} TD` : ''}</span></div>)}
        {df.map(l => <div key={l.name} className="flex justify-between gap-2"><span className="min-w-0 truncate font-semibold">{shortName(l.name)} <span className="text-[10px] text-mute">DEF</span></span><span className="shrink-0">{l.tk} tkl{l.sk ? ` · ${l.sk} sk` : ''}{l.tfl ? ` · ${l.tfl} TFL` : ''}{l.int ? ` · ${l.int} INT` : ''}{l.pd ? ` · ${l.pd} PD` : ''}</span></div>)}
      </div>
    </div>
  )
}

function DefChip({ step, ro, abbr }: { step: Step; ro: ReturnType<typeof defRosterOf>; abbr: string }) {
  const dc = step.dc!
  const num = ro.numOf.get(dc.lead)
  const pos = ro.posOf.get(dc.lead)
  const others = dc.names.filter(n => n !== dc.lead)
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]" data-testid="now-defender">
      <span className="tag">{dc.role}</span>
      <span className="font-bold">{num !== undefined && <span className="num text-brand">#{num} </span>}{dc.lead}</span>
      <span className="text-mute">{abbr}{pos ? ` ${pos}` : ''}</span>
      {others.length > 0 && <span className="text-mute">with {others.map(n => `${ro.numOf.get(n) !== undefined ? `#${ro.numOf.get(n)} ` : ''}${shortName(n)}`).join(', ')}</span>}
    </div>
  )
}
