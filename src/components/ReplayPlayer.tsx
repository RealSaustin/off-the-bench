import { isCbb } from '../league'
import { calibrateOver } from '../sim/calibration'
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { Game } from '../types'
import { simulateLogged, type GameEvent, type LoggedGame } from '../sim/engine'
import { annotate, applyEvent, clockText, fantasy, newReplayState, playerMeta, type Annotated, type Banner } from '../sim/replay'
import Court, { COURT_VB, HOOP_L, HOOP_R } from './Court'
import { Billboard, FieldStage, PinFace, pct, pinPhoto, useTilt } from '../nfl/components/FieldStage'
import { fmtSpread } from '../lib/format'
import { Rng } from '../sim/rng'
import type { TeamProfile } from '../types'
import { useStore } from '../store'
import { rules } from '../league'
import { defaultLine } from '../markets'
import { pOver, pmfMean } from '../sim/pmf'
import { Callout, DeckTabs, FeedItem, PlayStrip, PropsPanel, ScoreHeader, Timeline, type Badge, type CalloutTone, type DeckTab, type PropRow, type TlEvent } from './replay/ReplayDeck'

const SLOTS: [number, number][] = [[260, 0], [215, -150], [215, 150], [70, -205], [110, 75]]
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }

interface PossInfo { actor: number; kind: 'shot' | 'tov' | 'other'; made: boolean; three: boolean; stl?: number; loc: [number, number]; left: boolean }

const BANNER_TONE: Record<Banner['kind'], CalloutTone> = { three: 'brand', andone: 'brand', block: 'bone', hot: 'brand', foul: 'bad', run: 'brand', lead: 'bone', milestone: 'bone', period: 'dark', steal: 'bone' }
const BADGE_OF: Partial<Record<Banner['kind'], Badge>> = { three: '3PT', andone: 'AND1', block: 'BLK', steal: 'STL', run: 'RUN' }
const FEED_MAX = 60
type Feed = { text: string; clock: string; team: number; badge?: Badge }

export default function ReplayPlayer({ game, home, away }: { game: Game; home: TeamProfile; away: TeamProfile }) {
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9))
  const [started, setStarted] = useState(false)
  if (!started) return <WatchStart home={home} away={away} onWatch={() => setStarted(true)} />
  return <Inner key={seed} seed={seed} game={game} home={home} away={away} onNew={() => setSeed(Math.floor(Math.random() * 1e9))} />
}

function Inner({ seed, game, home, away, onNew }: { seed: number; game: Game; home: TeamProfile; away: TeamProfile; onNew(): void }) {
  const logged: LoggedGame = useMemo(() => simulateLogged(home, away, seed), [home, away, seed])
  const meta = useMemo(() => playerMeta(logged.ctx), [logged])
  const ann: Annotated[] = useMemo(() => annotate(logged.events, logged.ctx, meta), [logged, meta])
  const possInfo = useMemo(() => {
    const m = new Map<number, PossInfo>()
    const ev = logged.events
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i]
      if (e.k !== 'poss') continue
      let info: PossInfo | null = null
      const r = new Rng(seed + i * 31)
      for (let j = i + 1; j < ev.length && ev[j].k !== 'poss'; j++) {
        const x = ev[j]
        if ((x.k === 'shot' || x.k === 'tov' || x.k === 'ft') && x.team === e.team) {
          if (x.k === 'shot') info = { actor: x.a, kind: 'shot', made: x.made, three: x.three, loc: [0, 0], left: false }
          else if (x.k === 'tov') info = { actor: x.a, kind: 'tov', made: false, three: false, stl: x.stl, loc: [0, 0], left: false }
          else info = { actor: x.a, kind: 'shot', made: x.made, three: false, loc: [0, 0], left: false }
          break
        }
      }
      if (!info) info = { actor: logged.ctx.teamIdx[e.team][0], kind: 'other', made: false, three: false, loc: [0, 0], left: false }
      // shot spot relative to basket, in px, positive x toward half court
      const ang = (r.next() - 0.5) * (info.three ? 2.4 : 2.0)
      const rad = info.three ? 245 : 20 + r.next() * 150
      info.loc = [rad * Math.cos(ang), rad * Math.sin(ang)]
      m.set(i, info)
    }
    return m
  }, [logged, seed])

  const [, force] = useReducer(x => x + 1, 0)
  const S = useRef({
    gt: 0, idx: 0, playing: true, speed: 20, rs: newReplayState(meta.length), poss: null as null | { i: number; team: 0 | 1; t0: number; dur: number; per: number },
    hs: 0, as: 0, per: 1, maxGt: 0, feed: [] as Feed[], banners: [] as { b: Banner; born: number }[],
    done: false, topView: false, pinIdx: -1, pos: [] as { x: number; y: number }[], ball: { x: 470, y: 250 }, flash: null as null | { x: number; y: number; born: number; color: string }, lastPrune: 0,
  })
  const [speed, setSpeedState] = useState(20)
  const [playing, setPlayingState] = useState(true)
  const dotEls = useRef<(SVGGElement | null)[]>([])
  const ballEl = useRef<SVGGElement | null>(null)
  const flashEl = useRef<SVGCircleElement | null>(null)
  const pinEl = useRef<HTMLDivElement | null>(null)
  const tilt = useTilt()
  const shadowEl = useRef<SVGEllipseElement | null>(null)
  const [topView, setTopView] = useState(false)
  const colors = [home.color, away.color]

  useEffect(() => {
    const st = S.current
    if (!st.pos.length) st.pos = meta.map(() => ({ x: 470, y: -40 }))
    let raf = 0, last = performance.now()
    const frame = (now: number) => {
      const dt = Math.min(64, now - last); last = now
      let changed = false
      if (st.playing && !st.done) { st.gt += (dt / 1000) * st.speed; st.maxGt = Math.max(st.maxGt, st.gt) }
      while (st.idx < ann.length && ann[st.idx].ev.t <= st.gt) {
        const a = ann[st.idx]
        const ev: GameEvent = a.ev
        applyEvent(st.rs, ev)
        if (ev.k === 'poss') st.poss = { i: st.idx, team: ev.team, t0: ev.t, dur: ev.dur, per: ev.per }
        st.hs = ev.hs; st.as = ev.as; st.per = ev.per
        if (a.text && ev.k !== 'end') { st.feed.unshift(feedOf(a)); if (st.feed.length > FEED_MAX) st.feed.pop() }
        for (const b of a.banners) st.banners.push({ b, born: now })
        if (ev.k === 'shot' && ev.made) { const left = isLeft(ev.team, ev.per); const h = left ? HOOP_L : HOOP_R; st.flash = { x: h.x, y: h.y, born: now, color: colors[ev.team] } }
        if (ev.k === 'end') st.done = true
        st.idx++; changed = true
      }
      if (st.banners.length > 3) st.banners.splice(0, st.banners.length - 3)
      if (now - st.lastPrune > 150) {
        st.lastPrune = now
        const before = st.banners.length
        st.banners = st.banners.filter(x => now - x.born < 2600)
        if (st.banners.length !== before) changed = true
      }
      renderDots(now, dt)
      if (changed) force()
      raf = requestAnimationFrame(frame)
    }

    const isLeft = (team: 0 | 1, per: number) => {
      const homeRight = per <= 2 || (per >= 5 && per % 2 === 1)
      const attRight = team === 0 ? homeRight : !homeRight
      return !attRight
    }

    const renderDots = (now: number, dt: number) => {
      const poss = st.poss
      const info = poss ? possInfo.get(poss.i) : undefined
      const lineups = st.rs.lineup
      const k = 1 - Math.exp(-dt / clamp(1500 / st.speed, 45, 130))
      const p = poss ? clamp((st.gt - poss.t0) / poss.dur, 0, 1) : 0
      const on = new Set<number>([...lineups[0], ...lineups[1]])
      const target = new Map<number, [number, number]>()
      let ballT: [number, number] = [470, 250]
      let shotFlight = 0
      if (poss) {
        const left = isLeft(poss.team, poss.per)
        const hoop = left ? HOOP_L : HOOP_R
        const dir = left ? 1 : -1 // direction from basket toward half court in x
        const offLine = lineups[poss.team].slice()
        const actor = info?.actor ?? offLine[0]
        offLine.sort((a, b) => (a === actor ? -1 : b === actor ? 1 : a - b))
        const defLine = lineups[1 - poss.team].slice().sort((a, b) => a - b)
        offLine.forEach((pi, s) => {
          const [ox, oy] = SLOTS[s]
          let x = hoop.x + dir * ox, y = 250 + oy
          const cut = smooth(0.35, 0.85, p) * 22
          x -= dir * cut * (s === 0 ? 0 : 1)
          x += Math.sin(now / 520 + pi) * 7; y += Math.cos(now / 610 + pi * 1.7) * 7
          if (s === 0 && info?.kind === 'shot') {
            const w = smooth(0.5, 0.8, p)
            const sx = hoop.x + dir * info.loc[0], sy = 250 + info.loc[1]
            x = x + (sx - x) * w; y = y + (sy - y) * w
          }
          target.set(pi, [x, y])
        })
        defLine.forEach((pi, s) => {
          const o = target.get(offLine[s])!
          const x = o[0] + (hoop.x - o[0]) * 0.2 + Math.sin(now / 480 + pi * 2.3) * 8
          const y = o[1] + (250 - o[1]) * 0.2 + Math.cos(now / 530 + pi) * 8
          target.set(pi, [x, y])
        })
        const ap = target.get(actor) ?? [470, 250]
        ballT = [ap[0] + Math.sin(now / 160) * 9, ap[1] + Math.cos(now / 140) * 6 + 8]
        if (info?.kind === 'shot' && p > 0.78) {
          shotFlight = (p - 0.78) / 0.22
          ballT = [ap[0] + (hoop.x - ap[0]) * shotFlight, ap[1] + (hoop.y - ap[1]) * shotFlight]
        } else if (info?.kind === 'tov' && p > 0.75 && info.stl !== undefined) {
          const sp = target.get(info.stl) ?? ap
          ballT = [ap[0] + (sp[0] - ap[0]) * smooth(0.75, 1, p), ap[1] + (sp[1] - ap[1]) * smooth(0.75, 1, p)]
        }
      }
      meta.forEach(m => {
        const el = dotEls.current[m.idx]
        if (!el) return
        const cur = st.pos[m.idx]
        const t = target.get(m.idx)
        if (!on.has(m.idx) || !t) {
          el.setAttribute('opacity', on.has(m.idx) ? '1' : '0')
          if (on.has(m.idx) && !t) { el.setAttribute('transform', `translate(${cur.x},${cur.y})`) }
          if (!on.has(m.idx)) { cur.x = 470; cur.y = m.team === 0 ? 530 : -30 }
          return
        }
        if (cur.y < -10 || cur.y > 510) { cur.x = 470 + (m.team === 0 ? -80 : 80); cur.y = m.team === 0 ? 520 : -20 }
        cur.x += (t[0] - cur.x) * k; cur.y += (t[1] - cur.y) * k
        el.setAttribute('opacity', '1')
        el.setAttribute('transform', `translate(${cur.x.toFixed(1)},${cur.y.toFixed(1)})`)
      })
      st.ball.x += (ballT[0] - st.ball.x) * (shotFlight > 0 ? 0.6 : k * 1.6)
      st.ball.y += (ballT[1] - st.ball.y) * (shotFlight > 0 ? 0.6 : k * 1.6)
      if (ballEl.current) {
        const arc = shotFlight > 0 ? Math.sin(Math.PI * shotFlight) * 70 : 0
        ballEl.current.setAttribute('transform', `translate(${st.ball.x.toFixed(1)},${(st.ball.y - arc).toFixed(1)}) scale(${(1 + (arc / 70) * 0.55).toFixed(2)})`)
      }
      if (shadowEl.current) {
        const arc = shotFlight > 0 ? Math.sin(Math.PI * shotFlight) * 70 : 0
        shadowEl.current.setAttribute('cx', st.ball.x.toFixed(1)); shadowEl.current.setAttribute('cy', (st.ball.y + 6).toFixed(1))
        shadowEl.current.setAttribute('opacity', String(0.35 - (arc / 70) * 0.2))
      }
      // the pin stands over the player with the ball this possession
      const pe = pinEl.current
      if (pe) {
        const pi = poss ? (info?.actor ?? lineups[poss.team][0]) : -1
        if (pi !== st.pinIdx) { st.pinIdx = pi; force() }
        const cur = pi >= 0 ? st.pos[pi] : undefined
        if (cur && on.has(pi) && cur.y > -10 && cur.y < 510) {
          const [lx, ty] = pct(cur.x, cur.y, COURT_VB)
          pe.style.left = `${lx.toFixed(2)}%`; pe.style.top = `${ty.toFixed(2)}%`; pe.style.opacity = '1'
        } else pe.style.opacity = '0'
      }
      if (flashEl.current) {
        const f = st.flash
        if (f && now - f.born < 650) {
          const q = (now - f.born) / 650
          flashEl.current.setAttribute('cx', String(f.x)); flashEl.current.setAttribute('cy', String(f.y))
          flashEl.current.setAttribute('r', String(12 + q * 70)); flashEl.current.setAttribute('stroke', f.color); flashEl.current.setAttribute('opacity', String(1 - q))
        } else flashEl.current.setAttribute('opacity', '0')
      }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [ann, meta, possInfo]) // eslint-disable-line react-hooks/exhaustive-deps

  const st = S.current
  const pinM = st.pinIdx >= 0 ? meta[st.pinIdx] : undefined
  const setSpeed = (v: number) => { st.speed = v; setSpeedState(v) }
  const setPlaying = (v: boolean) => { st.playing = v; setPlayingState(v) }
  const skip = () => {
    const last = ann[ann.length - 1].ev.t
    st.gt = last + 1; st.maxGt = st.gt; st.banners = []
  }
  const { sims } = useStore()
  const [deck, setDeck] = useState<DeckTab>('pbp')
  const axis = Math.max(rules().gameSec, st.maxGt)
  /** Jump back to a moment already watched. The engine log is replayed from the tip up to that point. */
  const seekT = (t: number) => {
    t = Math.max(0, Math.min(st.maxGt, t))
    st.rs = newReplayState(meta.length); st.feed = []; st.banners = []; st.poss = null; st.hs = 0; st.as = 0; st.per = 1; st.idx = 0; st.done = false
    while (st.idx < ann.length && ann[st.idx].ev.t <= t) {
      const a = ann[st.idx], ev = a.ev
      applyEvent(st.rs, ev)
      if (ev.k === 'poss') st.poss = { i: st.idx, team: ev.team, t0: ev.t, dur: ev.dur, per: ev.per }
      st.hs = ev.hs; st.as = ev.as; st.per = ev.per
      if (a.text && ev.k !== 'end') st.feed.unshift(feedOf(a))
      st.idx++
    }
    st.feed = st.feed.slice(0, FEED_MAX)
    st.gt = t
    force()
  }
  const tlEvents: TlEvent[] = []
  for (let i = 0; i < Math.min(st.idx, ann.length); i++) for (const b of ann[i].banners) {
    if (b.kind === 'three' || b.kind === 'run' || b.kind === 'lead' || b.kind === 'andone' || b.kind === 'block') tlEvents.push({ id: b.id, at: ann[i].ev.t / axis, color: b.team >= 0 ? colors[b.team] : '#98948b', big: b.kind === 'run' || b.kind === 'lead', label: `${b.title} · ${b.sub} · ${ann[i].clock}` })
  }
  const sum = sims[game.id]?.summary
  const propRows: PropRow[] = []
  if (sum) for (const t of [0, 1] as const) {
    meta.filter(m => m.team === t).map(m => ({ m, sp: sum.players.find(x => x.id === m.id) })).filter(x => x.sp).sort((a, b) => pmfMean(b.sp!.stats.PTS) - pmfMean(a.sp!.stats.PTS)).slice(0, 3).forEach(({ m, sp }) => {
      const line = defaultLine(sp!.stats.PTS)
      propRows.push({ id: m.id, name: m.short, team: t === 0 ? home.abbr : away.abbr, color: colors[t], label: 'Pts', line, cur: st.rs.box[m.idx].pts, simP: calibrateOver('PTS', pOver(sp!.stats.PTS, line)) })
    })
  }
  const clockLabel = st.poss ? clockText(Math.min(st.gt, st.poss.t0 + st.poss.dur + 0.01), st.poss.per) : (isCbb() ? '1H 20:00' : 'Q1 12:00')
  const final = st.done
  const fs = logged.state.scores
  const spreadRes = fs[0] - fs[1] + game.spreadHome
  const total = fs[0] + fs[1]
  const homeWon = fs[0] > fs[1]

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button className="btn btn-brand" disabled={final} onClick={() => setPlaying(!playing)}>{final ? 'Final' : playing ? 'Pause' : 'Play'}</button>
        <div className="flex rounded-lg border border-line bg-ink-800 p-0.5 text-xs font-bold">
          {[10, 20, 40, 80].map(v => <button key={v} onClick={() => setSpeed(v)} className={`min-h-[40px] rounded-md px-3.5 py-1.5 sm:min-h-0 sm:px-2.5 ${speed === v ? 'bg-brand text-ink-950' : 'text-mute'}`}>{v}x</button>)}
        </div>
        <button className="btn" onClick={skip} disabled={final}>Skip to the end</button>
        <button className="btn" aria-pressed={topView} onClick={() => { st.topView = !st.topView; setTopView(st.topView) }}>{topView ? 'Switch to 3D view' : 'Switch to top down'}</button>
        <button className="btn" onClick={onNew}>Simulate a new game</button>
        <span className="num w-full text-xs text-mute sm:ml-auto sm:w-auto">One run from the sim engine · seed {seed} · {home.abbr} {fmtSpread(game.spreadHome)} · total {game.total}</span>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_330px]">
        <div className="min-w-0">
          <div className="mb-3">
            <ScoreHeader home={{ abbr: home.abbr, color: home.color, score: st.hs, ball: !final && st.poss?.team === 0 }} away={{ abbr: away.abbr, color: away.color, score: st.as, ball: !final && st.poss?.team === 1 }}
              period={final ? 'FINAL' : clockLabel.split(' ')[0]} clock={final ? '0:00' : clockLabel.split(' ')[1]} status={`${away.abbr} @ ${home.abbr}`} />
          </div>
          <div className="relative flex min-h-[260px] flex-col justify-end overflow-hidden rounded-2xl gh-glow sim-stage px-1.5 pb-2.5 pt-12 sm:min-h-[360px] sm:px-4 sm:pb-4" style={{ boxShadow: 'none' }} data-testid="replay-stage" data-view={topView ? 'top' : '3d'}>
            <FieldStage tilt={tilt && !topView} aspect={`${COURT_VB.w} / ${COURT_VB.h}`} kind="wood" vb={COURT_VB} ends={[HOOP_L.x, HOOP_R.x]} endY={250} testId="court-stage"
              stand={<Billboard elRef={pinEl} style={{ opacity: 0 }} testId="pin-anchor">{pinM && <PinFace key={pinM.idx} name={pinM.short} photo={pinPhoto(undefined, pinM.id, rules().espn as 'nba')} jersey={pinM.number} color={colors[pinM.team]} />}</Billboard>}>
              <Court homeAbbr={home.abbr} awayAbbr={away.abbr} homeColor={colors[0]} awayColor={colors[1]} stretch={tilt && !topView ? 2.2 : 1}>
                <defs><radialGradient id="dotShadow"><stop offset="0.55" stopColor="#000" stopOpacity="0.45" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient></defs>
                <ellipse ref={shadowEl} rx={10} ry={5} fill="#000" opacity={0.3} />
                <circle ref={flashEl} fill="none" strokeWidth={6} opacity={0} />
                {meta.map(m => (
                  <g key={m.idx} ref={el => { dotEls.current[m.idx] = el }} opacity={0} transform="translate(470,-40)">
                    <circle r={26} cx={3} cy={6} fill="url(#dotShadow)" />
                    <circle r={17} fill={colors[m.team]} stroke="#f4f4ee" strokeWidth={2.5} />
                    <circle r={17} fill="none" stroke="#1d1d1d" strokeWidth={1} opacity={0.5} />
                    <text textAnchor="middle" y={4.8} fontSize={14} fontWeight={800} fill="#fff" stroke="#1d1d1d" strokeWidth={3} paintOrder="stroke" fontFamily="'Barlow Condensed', sans-serif">{m.number}</text>
                  </g>
                ))}
                <g ref={ballEl} transform="translate(470,250)">
                  <circle r={8.5} fill="#0090e8" stroke="#1d1d1d" strokeWidth={2} />
                  <path d="M -8.5 0 H 8.5 M 0 -8.5 V 8.5" stroke="#1d1d1d" strokeWidth={1.2} />
                </g>
              </Court>
            </FieldStage>
            <div className="vignette pointer-events-none absolute inset-0" />
            {/* banners */}
            <div className="pointer-events-none absolute left-1/2 top-2 flex w-[92%] -translate-x-1/2 flex-col items-center gap-2 sm:top-3 sm:w-auto" aria-live="polite">
              {st.banners.slice(-2).map(({ b }, i, arr) => <div key={b.id} className={i < arr.length - 1 ? 'hidden sm:block' : ''}><Callout title={b.title} sub={b.sub} tone={BANNER_TONE[b.kind]} /></div>)}
            </div>
            {final && (
              <div className="fade-in absolute inset-0 grid place-items-center bg-ink-950/80 backdrop-blur-sm">
                <div className="panel w-[min(560px,92%)] p-3 text-center sm:p-6">
                  <div className="label">Final{logged.state.periods > 4 ? ` / ${logged.state.periods === 5 ? 'OT' : `${logged.state.periods - 4}OT`}` : ''}</div>
                  <div className="mt-2 flex items-center justify-center gap-4 sm:mt-3 sm:gap-8">
                    <Big abbr={home.abbr} color={home.color} score={fs[0]} win={homeWon} />
                    <div className="text-ink-500">to</div>
                    <Big abbr={away.abbr} color={away.color} score={fs[1]} win={!homeWon} />
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-1.5 text-left sm:mt-5 sm:gap-2">
                    <Res label="Spread" line={`${home.abbr} ${fmtSpread(game.spreadHome)}`} result={spreadRes === 0 ? 'PUSH' : spreadRes > 0 ? `${home.abbr} COVERS` : `${away.abbr} COVERS`} good={spreadRes !== 0} />
                    <Res label="Total" line={`${game.total}`} result={total === game.total ? 'PUSH' : total > game.total ? `OVER ${total}` : `UNDER ${total}`} good={total !== game.total} />
                    <Res label="Moneyline" line={`${home.abbr} ${game.mlHome > 0 ? '+' : ''}${game.mlHome}`} result={`${homeWon ? home.abbr : away.abbr} WINS`} good />
                  </div>
                  <div className="mt-3 flex justify-center gap-2 sm:mt-5">
                    <button className="btn btn-brand" onClick={onNew}>Simulate another</button>
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="mt-3 space-y-2" data-testid="now-card">
            <PlayStrip pill={final ? 'Final' : `${clockLabel.split(' ')[0]} · ${st.poss ? (st.poss.team === 0 ? home.abbr : away.abbr) : home.abbr} ball`} text={st.feed[0]?.text ?? 'Tip off'} />
            <Timeline events={tlEvents} pos={final ? 1 : st.gt / axis} reach={final ? 1 : st.maxGt / axis} onSeek={at => seekT(at * axis)} startLabel={clockLabel.split(' ')[0]} />
          </div>
        </div>
        <div className="panel flex min-w-0 flex-col overflow-hidden xl:max-h-[760px]" data-testid="replay-deck">
          <DeckTabs value={deck} onChange={setDeck} />
          <div className="max-h-[520px] min-h-[240px] flex-1 overflow-y-auto overscroll-contain xl:max-h-none">
            {deck === 'pbp' && (
              <div className="space-y-px px-1.5 py-2">
                {st.feed.length === 0 && <div className="p-3 text-xs text-mute">Tip off.</div>}
                {st.feed.map((f, i) => <FeedItem key={`${f.clock}-${st.feed.length - i}`} first={i === 0} clock={f.clock} text={f.text} color={colors[f.team]} badge={f.badge} />)}
              </div>
            )}
            {deck === 'box' && <div className="space-y-3 p-2.5">{[0, 1].map(t => <MiniBox key={t} abbr={t === 0 ? home.abbr : away.abbr} color={colors[t]} meta={meta.filter(m => m.team === t)} rs={st.rs} />)}</div>}
            {deck === 'props' && <PropsPanel rows={propRows} final={final} />}
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {[0, 1].map(t => (
          <BoxTable key={t} team={t === 0 ? home : away} color={colors[t]} meta={meta.filter(m => m.team === t)} rs={st.rs} />
        ))}
      </div>
    </div>
  )
}

function ScoreSide({ abbr, color, score, right }: { abbr: string; color: string; score: number; right?: boolean }) {
  return (
    <div className={`flex items-center gap-3 px-4 py-2 ${right ? 'flex-row-reverse' : ''}`}>
      <div className="h-8 w-1.5 rounded-full" style={{ background: color }} />
      <div className={right ? 'text-right' : ''}>
        <div className="display-num text-[14px] text-soft">{abbr}</div>
        <div className="display text-[38px] leading-none num">{score}</div>
      </div>
    </div>
  )
}
function Big({ abbr, color, score, win }: { abbr: string; color: string; score: number; win: boolean }) {
  return (
    <div className="text-center">
      <div className="mx-auto mb-1 h-2 w-12 rounded-full border border-line" style={{ background: color }} />
      <div className="text-xs font-bold tracking-widest text-mute">{abbr}</div>
      <div className={`display text-[72px] leading-none num ${win ? 'text-bone' : 'text-ink-500'}`}>{score}</div>
    </div>
  )
}
function Res({ label, line, result, good }: { label: string; line: string; result: string; good: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-ink-800 p-3">
      <div className="label">{label}</div>
      <div className="mt-0.5 text-xs text-mute num">{line}</div>
      <div className={`mt-1 text-[13px] font-extrabold ${good ? 'text-brand' : 'text-soft'}`}>{result}</div>
    </div>
  )
}
function BoxTable({ team, color, meta, rs }: { team: TeamProfile; color: string; meta: ReturnType<typeof playerMeta>; rs: ReturnType<typeof newReplayState> }) {
  const onCourt = new Set(rs.lineup[meta[0]?.team ?? 0])
  const total = meta.reduce((a, m) => a + rs.box[m.idx].pts, 0)
  return (
    <div className="panel overflow-hidden">
      <div className="flex items-center justify-between border-b border-ink-700 px-4 py-2.5">
        <div className="flex items-center gap-2"><span className="h-3 w-1.5 rounded-full" style={{ background: color }} /><span className="text-sm font-extrabold">{team.city} {team.name}</span></div>
        <span className="text-sm font-extrabold num">{total}</span>
      </div>
      <table className="w-full text-[12px] num">
        <thead className="text-[11px] font-semibold text-mute">
          <tr className="border-b border-ink-700"><th className="px-3 py-1.5 text-left">Player</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>FG</th><th className="pr-3">FP</th></tr>
        </thead>
        <tbody>
          {meta.map(m => {
            const b = rs.box[m.idx]
            const live = onCourt.has(m.idx)
            return (
              <tr key={m.idx} className={`border-b border-ink-700/50 text-center ${live ? 'bg-brand/[0.06]' : ''}`}>
                <td className="px-3 py-1.5 text-left font-semibold"><span className={`mr-2 inline-block h-1.5 w-1.5 rounded-full ${live ? 'bg-brand' : 'bg-ink-600'}`} />{m.short}<span className="ml-1.5 text-[10px] text-mute">{m.pos}</span></td>
                <td className="text-mute">{Math.floor(b.secs / 60)}</td>
                <td className="font-bold">{b.pts}</td><td>{b.reb}</td><td>{b.ast}</td><td>{b.stl}</td><td>{b.blk}</td>
                <td className="text-soft">{b.fgm}/{b.fga}</td>
                <td className="pr-3 font-semibold text-brand">{fantasy(b).toFixed(1)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function feedOf(a: Annotated): Feed {
  const ev = a.ev
  let badge: Badge | undefined
  for (const b of a.banners) { const x = BADGE_OF[b.kind]; if (x) { badge = x; break } }
  if (!badge && ev.k === 'shot' && ev.made && ev.three) badge = '3PT'
  return { text: a.text, clock: a.clock, team: 'team' in ev ? ev.team : 0, badge }
}

function WatchStart({ home, away, onWatch }: { home: TeamProfile; away: TeamProfile; onWatch(): void }) {
  return (
    <div className="relative grid aspect-[5/4] place-items-center overflow-hidden rounded-2xl border border-line bg-ink-950 p-3 sm:aspect-[940/540]" style={{ boxShadow: 'none' }} data-testid="watch-start">
      <div className="stage-bg absolute inset-0" />
      <div className="panel relative w-[min(460px,100%)] p-4 text-center sm:p-6">
        <div className="label">Live sim · {away.abbr} at {home.abbr}</div>
        <div className="mt-1 text-[20px] font-bold leading-tight sm:text-[24px]">Watch one game, <span className="text-brand">live</span></div>
        <p className="mx-auto mt-2 max-w-sm text-[12.5px] leading-snug text-soft">Press Play and a brand new game is simulated possession by possession. Nobody knows the score yet: it shows only as points go up, and the final comes at the buzzer.</p>
        <button className="btn btn-brand mt-3 min-h-[44px] px-6" data-testid="watch-btn" onClick={onWatch}>Play</button>
      </div>
    </div>
  )
}

function MiniBox({ abbr, color, meta, rs }: { abbr: string; color: string; meta: ReturnType<typeof playerMeta>; rs: ReturnType<typeof newReplayState> }) {
  const total = meta.reduce((a, m) => a + rs.box[m.idx].pts, 0)
  const rows = [...meta].sort((a, b) => rs.box[b.idx].pts - rs.box[a.idx].pts || rs.box[b.idx].secs - rs.box[a.idx].secs).filter(m => rs.box[m.idx].secs > 0).slice(0, 8)
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-ink-850">
      <div className="flex items-center justify-between border-b border-ink-700 px-3 py-1.5"><span className="flex items-center gap-2 text-[13px] font-extrabold"><span className="h-3 w-1.5 rounded-full" style={{ background: color }} />{abbr}</span><span className="num text-[13px] font-extrabold">{total}</span></div>
      <table className="w-full text-[12px] num">
        <thead className="text-[11px] font-semibold text-mute"><tr><th className="px-3 py-1 text-left">Player</th><th>PTS</th><th>REB</th><th>AST</th><th className="pr-3">FG</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={5} className="px-3 py-2 text-left text-mute">Fills in as they play.</td></tr>}
          {rows.map(m => { const b = rs.box[m.idx]; return <tr key={m.idx} className="border-t border-ink-700/50 text-center"><td className="px-3 py-1 text-left font-semibold">{m.short}</td><td className="font-bold">{b.pts}</td><td>{b.reb}</td><td>{b.ast}</td><td className="pr-3 text-soft">{b.fgm}/{b.fga}</td></tr> })}
        </tbody>
      </table>
    </div>
  )
}
