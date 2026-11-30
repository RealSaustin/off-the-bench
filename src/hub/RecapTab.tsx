/**
 * Recap tab (live and final): a compact stack of fun stat cards built only from ESPN's box score,
 * team totals and play-by-play scores, plus the game-flow chart. A card is hidden when the numbers
 * are not there. Share recap is unchanged.
 */
import { useMemo, useState } from 'react'
import { liveClock, type GameDetail, type HubGame, type Sport } from './espn'
import { SPORT_LABEL } from './espn'
import { teamTint, type PregameFile } from './recap'
import { PlayerShareSheet, RecapShareSheet } from './Recap'
import { Crest } from './ui'
import { GameFlowChart } from './LivePlayParts'
import { recapCards, recapShareBadge, type FunCard } from './recapCards'

const ShareI = () => <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg>

function Face({ url, side, size = 40 }: { url?: string; side: { abbr: string; logo?: string; color?: string; altColor?: string }; size?: number }) {
  const [bad, setBad] = useState(false)
  const m = url ? /^https:\/\/a\.espncdn\.com(\/i\/[^?]+)$/.exec(url) : null
  const src = m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${Math.round(size * 2.6)}&h=${Math.round(size * 1.9)}` : url
  return (
    <span className="block shrink-0 overflow-hidden rounded-full" style={{ width: size, height: size, background: `${teamTint(side)}33` }}>
      {src && !bad ? <img src={src} alt="" loading="lazy" className="h-full w-full object-cover object-top" onError={() => setBad(true)} /> : <span className="flex h-full w-full items-center justify-center"><Crest side={side} size={Math.round(size * 0.6)} /></span>}
    </span>
  )
}

function FunCardView({ c, g, d, featured, onShare }: { c: FunCard; g: HubGame; d: GameDetail; featured?: boolean; onShare(c: FunCard): void }) {
  const side = c.side ? g[c.side] : undefined
  const who = c.id ? d.roster[c.id] : undefined
  const tint = side ? teamTint(side) : undefined
  const test = c.kind === 'potg' ? 'potg' : `recap-${c.kind}`
  const [how, setHow] = useState(false)
  return (
    <section className={`fun-card ${featured ? 'fun-card-feature lg:col-span-full' : ''}`} data-testid={test} style={featured && tint ? { backgroundImage: `linear-gradient(120deg, ${tint}55, transparent 70%)` } : undefined}>
      <div className="flex items-center gap-2">
        <span className="eyebrow">{c.eyebrow}</span>
        <button type="button" className="-my-2 ml-auto inline-flex min-h-[36px] items-center text-[11px] font-semibold text-mute underline decoration-dotted underline-offset-2" onClick={() => setHow(v => !v)} data-testid={`${test}-how`}>How we pick</button>
      </div>
      <div className="mt-2 flex items-center gap-3">
        {side && (c.id || c.kind === 'lead' || c.kind === 'run' || c.kind === 'decider' || c.kind === 'bench') && (
          c.id ? <Face url={who?.headshot} side={side} size={featured ? 56 : 40} /> : <span className="shrink-0"><Crest side={side} size={featured ? 36 : 28} /></span>
        )}
        <div className="min-w-0 leading-tight">
          <div className={`truncate font-extrabold text-bone ${featured ? 'text-[18px]' : 'text-[15px]'}`} data-testid={`${test}-title`}>{c.title}</div>
          {c.sub && <div className="truncate text-[12px] font-semibold text-soft" style={tint ? { color: tint } : undefined}>{c.sub}</div>}
        </div>
        {c.id && (
          <button type="button" onClick={() => onShare(c)} className="ml-auto inline-flex min-h-[40px] shrink-0 items-center rounded-full bg-white/[.08] px-3 text-[12.5px] font-bold text-bone hover:bg-white/[.14]" data-testid={`${test}-share`}>Share</button>
        )}
      </div>
      {c.big && c.big.length > 0 && (
        <div className={`mt-2.5 grid gap-1.5 ${c.big.length >= 4 ? 'grid-cols-4' : c.big.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {c.big.map((s, i) => (
            <div key={s.l} className="rounded-[10px] bg-black/30 px-1 py-1.5 text-center">
              <div className={`num font-extrabold leading-none ${featured ? 'text-[22px]' : 'text-[18px]'} ${i === 0 ? 'text-brand' : 'text-bone'}`}>{s.v}</div>
              <div className="mt-0.5 whitespace-nowrap text-[9px] font-bold uppercase tracking-[.01em] text-mute">{s.l}</div>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-[12.5px] leading-snug text-soft" data-testid={`${test}-line`}>{c.line}</p>
      {c.blurb && <p className="mt-1 text-[11.5px] text-mute">{c.blurb}</p>}
      {how && <p className="mt-1.5 rounded-[10px] bg-black/30 px-3 py-2 text-[11.5px] leading-snug text-mute" data-testid={`${test}-how-rule`}>{c.rule}</p>}
    </section>
  )
}

export function RecapTab({ d, g, sport, pre, onPlayer }: { d: GameDetail; g: HubGame; sport: Sport; pre: PregameFile | null | undefined; onPlayer(id: string): void }) {
  const cards = useMemo(() => recapCards(d, sport), [d, sport])
  const [shareOpen, setShareOpen] = useState(false)
  const [shareCard, setShareCard] = useState<FunCard | null>(null)
  const live = g.state === 'in'
  const status = live ? liveClock(g) : g.shortDetail || 'Final'
  return (
    <div className="space-y-3" data-testid="recap-tab">
      <div className="flex min-h-[44px] items-center gap-2 px-1" data-testid="recap-header">
        <span className={`tag ${live ? 'text-[#ff4d4d]' : ''}`} data-testid="recap-status">{live ? `Live · ${status}` : status}</span>
        <span className="min-w-0 truncate text-[12px] text-mute">{[SPORT_LABEL[sport], g.venue].filter(Boolean).join(' · ')}</span>
        <button type="button" onClick={() => setShareOpen(true)} className="ml-auto inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-brand px-3.5 text-[12.5px] font-bold text-black hover:brightness-110" data-testid="recap-tab-share"><ShareI />Share recap</button>
      </div>
      <div className="grid gap-3 sm:gap-2.5 lg:grid-cols-2 lg:items-start 2xl:grid-cols-3" data-testid="recap-fun">
        {cards.map(c => <FunCardView key={c.key} c={c} g={g} d={d} featured={c.kind === 'potg'} onShare={setShareCard} />)}
      </div>
      {d.plays.length > 0 && (
        <section className="panel px-3 py-3" data-testid="recap-flow">
          <div className="mb-1.5 flex items-baseline gap-2">
            <span className="eyebrow">Game flow</span>
            <span className="truncate text-[11px] text-mute">Score through the game</span>
          </div>
          <GameFlowChart plays={d.plays} g={g} sport={sport} />
        </section>
      )}
      <RecapShareSheet d={d} g={g} sport={sport} pre={pre} open={shareOpen} onClose={() => setShareOpen(false)} />
      <PlayerShareSheet d={d} g={g} sport={sport} id={shareCard?.id ?? null} badge={shareCard ? recapShareBadge(shareCard.kind, shareCard.eyebrow) : undefined} recapKind={shareCard?.kind} blurb={shareCard?.blurb} onClose={() => setShareCard(null)} />
    </div>
  )
}
