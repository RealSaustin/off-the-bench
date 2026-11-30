import { useEffect, useMemo, useState } from 'react'
import { Sheet } from '../components/Sheet'
import { SizeFrame, SizePicker, sizeNote } from '../hub/ShareSizes'
import { renderSlipSized, type ShareSize, type SlipStory } from '../lib/shareFrame'
import { shareImage } from '../lib/storyCard'
import { JOINT_MIN, slip, slipMath, useSlip, type SlipLeg } from './slip'
import { useLiveGames, isHoops, sportKey } from './useLive'
import LiveBar, { liveRead, type LiveRead } from './LiveBar'
import type { LiveGame } from './live'

const OVER = '#34d982', UNDER = '#ff4d4d'
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
const pct = (p: number) => `${p < 0.01 ? '<1' : Math.round(p * 100)}%`
const lbl = 'text-[10.5px] font-bold uppercase tracking-[.08em] text-bone'

function useSlipLive(legs: SlipLeg[]) {
  const of = (s: string) => legs.filter(l => l.sport === s).map(l => ({ id: l.gameId, ms: l.tip ?? 0 }))
  const nba = useLiveGames('nba', useMemo(() => of('nba'), [legs]))
  const cbb = useLiveGames('cbb', useMemo(() => of('cbb'), [legs]))
  const nfl = useLiveGames('nfl', useMemo(() => of('nfl'), [legs]))
  const cfb = useLiveGames('cfb', useMemo(() => of('cfb'), [legs]))
  const by: Record<string, Map<string, LiveGame>> = { nba, cbb, nfl, cfb }
  return (l: SlipLeg): LiveRead | null => { const sp = sportKey(l.sport); return sp ? liveRead(by[sp].get(l.gameId), l.pid, l.m, isHoops(sp)) : null }
}

const last = (n: string) => n.split(' ').slice(-1)[0]
function noteOf(m: ReturnType<typeof slipMath>): string {
  if (!m.sameGame) return 'Legs from different games, multiplied as independent.'
  const out: string[] = []
  for (const g of m.groups) for (const p of g.pairs) {
    const who = p.a.pid === p.b.pid ? `${last(p.a.name)} ${p.a.ml} and ${p.b.ml}` : `${last(p.a.name)} and ${last(p.b.name)}`
    const rec = `hit together ${p.together} of ${p.n} shared games (${fmt(Math.round(p.expect * 10) / 10)} if unrelated)`
    out.push(p.used ? `${who} ${rec}, so the pair is adjusted`
      : p.n >= JOINT_MIN ? `${who} ${rec}, counted as independent since that record has not predicted well for different players`
      : `${who} have ${p.n ? `only ${p.n}` : 'no'} shared ${p.n === 1 ? 'game' : 'games'}, so they count as independent`)
  }
  return `${[...new Set(out)].join('. ')}.`
}

function story(legs: SlipLeg[], m: ReturnType<typeof slipMath>, live: (l: SlipLeg) => LiveRead | null): SlipStory {
  const leagues = [...new Set(legs.map(l => l.sport.toUpperCase()))].join(' · ')
  return {
    league: leagues, combined: pct(m.chance),
    note: m.sameGame ? (m.adjusted ? 'Same game legs adjusted from how often they hit together.' : 'Same game legs counted as independent.') : 'Legs multiplied as independent.',
    date: new Date().toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }),
    legs: legs.map(l => {
      const r = live(l)
      const res = r?.state === 'post' && !r.dnp ? ((l.side === 'over' ? r.v > l.line : r.v < l.line) ? 'hit' : r.v === l.line ? undefined : 'miss') : undefined
      return {
        name: l.name, abbr: l.team, headshot: l.headshot, tint: l.color ?? '#888888', over: l.side === 'over',
        pick: `${l.side === 'over' ? 'Over' : 'Under'} ${fmt(l.line)} ${l.ml}`, meta: `${l.team} ${l.home ? 'vs' : '@'} ${l.opp}`, chance: pct(l.p),
        ...(r && r.state === 'in' && !r.dnp ? { live: `${fmt(r.v)} now · ${r.status}` } : {}), ...(res ? { result: res } : {}),
      }
    }),
  }
}

function ShareSlip({ legs, m, live, open, onClose }: { legs: SlipLeg[]; m: ReturnType<typeof slipMath>; live: (l: SlipLeg) => LiveRead | null; open: boolean; onClose(): void }) {
  const [size, setSize] = useState<ShareSize>('story')
  const [img, setImg] = useState<{ url: string; blob: Blob } | null>(null)
  const [err, setErr] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const sig = JSON.stringify(story(legs, m, live))
  useEffect(() => {
    if (!open) return
    let dead = false
    setErr(false)
    renderSlipSized(JSON.parse(sig), size).then(b => { if (dead) return; const url = URL.createObjectURL(b); setImg(old => { if (old) setTimeout(() => URL.revokeObjectURL(old.url), 1000); return { url, blob: b } }) }).catch(() => { if (!dead) setErr(true) })
    return () => { dead = true }
  }, [open, size, sig])
  return (
    <Sheet open={open} onClose={onClose} title="Share slip">
      <div className="space-y-3 px-2 pb-3" data-testid="slip-share-sheet">
        <SizePicker value={size} onChange={setSize} />
        <SizeFrame size={size}>
          {img ? <img src={img.url} alt="Slip share image" className="h-full w-full object-cover" data-testid="slip-share-img" /> : <div className="flex h-full items-center justify-center text-[12.5px] text-mute">{err ? 'Could not make the image' : 'Making the image…'}</div>}
        </SizeFrame>
        <button type="button" className="btn btn-brand w-full" disabled={!img || busy} data-testid="slip-share-go"
          onClick={async () => { if (!img) return; setBusy(true); try { const r = await shareImage(img.blob, `otb-slip-${size}`, 'My props slip'); setNote(r === 'downloaded' ? 'Saved' : r === 'shared' ? 'Shared' : '') } catch { setNote('Could not make the image') } finally { setBusy(false); setTimeout(() => setNote(''), 2500) } }}>
          {busy ? 'Sharing' : note || 'Share image'}
        </button>
        <p className="text-center text-[11px] text-mute">{sizeNote(size)} · Legs and chances as shown on the slip.</p>
      </div>
    </Sheet>
  )
}

/** Floating slip count and the slip sheet: legs, live progress, combined chance and how same game legs were handled */
export default function SlipDock() {
  const legs = useSlip()
  const [open, setOpen] = useState(false)
  const [share, setShare] = useState(false)
  const live = useSlipLive(legs)
  const m = useMemo(() => slipMath(legs), [legs])
  useEffect(() => { if (!legs.length) setOpen(false) }, [legs.length])
  if (!legs.length) return null
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} data-testid="slip-pill"
        className="gl-pill fixed right-[18px] z-[45] flex items-center gap-2 rounded-full border border-white/[.12] bg-[#141414]/90 px-4 py-2.5 shadow-[0_10px_28px_-10px_rgba(0,0,0,.9)] backdrop-blur-md bottom-[calc(84px+env(safe-area-inset-bottom))] lg:bottom-6 lg:right-6">
        <span className={lbl}>Slip</span>
        <span className="num text-[13px] font-extrabold text-bone">{legs.length}</span>
        <span className="h-3 w-px bg-white/20" aria-hidden />
        <span className="num text-[13px] font-extrabold text-bone" data-testid="slip-pill-chance">{pct(m.chance)}</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Slip">
        <div className="space-y-3 px-2 pb-3" data-testid="slip-sheet">
          <div className="rounded-[16px] border border-white/[.08] bg-white/[.04] px-4 py-3">
            <div className="flex items-baseline justify-between">
              <span className={lbl}>Combined chance</span>
              <span className="text-[11.5px] text-mute">{legs.length} {legs.length === 1 ? 'leg' : 'legs'}</span>
            </div>
            <div className="num mt-1 text-[34px] font-extrabold leading-none text-bone" data-testid="slip-chance">{pct(m.chance)}</div>
            {m.sameGame && <div className="mt-2 flex items-center gap-1.5"><span className="rounded-full border border-[#ffc46b]/40 bg-[#ffc46b]/10 px-2 py-[2px] text-[10.5px] font-bold uppercase tracking-[.06em] text-[#ffc46b]" data-testid="slip-same-game">Same game</span>{m.adjusted && <span className="num text-[11.5px] text-mute">independent would be {pct(m.indep)}</span>}</div>}
            <p className="mt-2 text-[12px] leading-snug text-soft" data-testid="slip-note">{noteOf(m)}</p>
          </div>
          <ul className="space-y-2" data-testid="slip-legs">
            {legs.map(l => {
              const r = live(l)
              return (
                <li key={l.k} className="rounded-[14px] border border-white/[.07] bg-white/[.025] px-3 py-2.5" data-testid="slip-leg">
                  <div className="flex items-center gap-3">
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-[14px]">{l.name}</b>
                      <span className="num block truncate text-[12px] text-soft">
                        <span className="font-bold" style={{ color: l.side === 'over' ? OVER : UNDER }}>{l.side === 'over' ? 'Over' : 'Under'}</span> {fmt(l.line)} {l.ml}
                        <span className="text-mute"> · {l.team} {l.home ? 'vs' : '@'} {l.opp}</span>
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="num block text-[15px] font-extrabold text-bone">{pct(l.p)}</span>
                      <span className="block text-[10.5px] text-mute">{l.src === 'props' ? 'props model' : 'sim'}</span>
                    </span>
                    <button type="button" onClick={() => slip.remove(l.k)} aria-label={`Remove ${l.name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-mute hover:bg-white/[.06] hover:text-bone" data-testid="slip-remove">
                      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
                    </button>
                  </div>
                  {r && <div className="mt-2"><LiveBar r={r} line={l.line} side={l.side} label={l.ml} /></div>}
                </li>
              )
            })}
          </ul>
          <div className="flex gap-2">
            <button type="button" className="btn flex-1" onClick={() => slip.clear()} data-testid="slip-clear">Clear</button>
            <button type="button" className="btn btn-brand flex-[2]" onClick={() => setShare(true)} data-testid="slip-share">Share slip</button>
          </div>
          <p className="px-1 text-[11.5px] leading-snug text-mute">Each leg keeps the chance its sheet showed when you added it. Legs from different games are multiplied. Two markets of the same player in one game are adjusted by how often they hit together in his logged games (at least 10). Other same game legs are flagged and counted as independent.</p>
        </div>
      </Sheet>
      <ShareSlip legs={legs} m={m} live={live} open={share} onClose={() => setShare(false)} />
    </>
  )
}
