import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useUpdates } from '../live/updates'
import { UpdateRow } from './Updates'
import { buildFeed, liveClock, periodLabel, SPORT_LABEL, SPORTS, type FeedItem, type Sport, isFootball } from './espn'
import { espnImg, useBoards, useLiveDetails, useNews } from './data'
import { Crest, LiveBadge, PageTitle, Skeleton, SportTag, StaleScores, StatusNote } from './ui'
import { Mascot } from '../ui'

const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 24 * 60 ? `${Math.round(m / 60)}h ago` : new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }) }

function Item({ it, fresh }: { it: FeedItem; fresh: boolean }) {
  const cls = `${fresh ? 'feed-in' : ''} panel lift bleed block p-4`
  if (it.kind === 'news') return (
    <a href={it.news.link} target="_blank" rel="noreferrer noopener" className={cls} data-testid="feed-news">
      <div className="flex gap-3">
        {it.news.image && <img src={espnImg(it.news.image, 320, 180)} alt="" loading="lazy" className="h-[76px] w-[112px] shrink-0 rounded-[10px] object-cover sm:h-[96px] sm:w-[170px]" />}
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] text-mute"><SportTag sport={it.sport} /><span>{ago(it.at)}</span></div>
          <div className="mt-1.5 line-clamp-2 text-[15.5px] font-semibold leading-snug tracking-[-0.01em] text-bone">{it.news.headline}</div>
          <div className="mt-0.5 line-clamp-2 hidden text-[12.5px] text-mute sm:block">{it.news.description}</div>
        </div>
      </div>
    </a>
  )
  if (it.kind === 'injury') return (
    <div className={cls} data-testid="feed-injury">
      <div className="mb-2 flex items-center gap-2 text-[11px] text-mute"><span className="font-bold tracking-wider text-soft">{it.update.kind === 'lineup' ? 'LINEUP' : 'INJURY'}</span><span>{ago(it.at)}</span></div>
      <UpdateRow u={it.update} />
    </div>
  )
  const g = it.game
  const to = `/scores/${g.sport}/${g.id}`
  if (it.kind === 'final') {
    const hw = (g.home.score ?? 0) > (g.away.score ?? 0)
    return (
      <Link to={to} className={cls} data-testid="feed-final">
        <div className="flex items-center gap-2 text-[11px] text-mute"><SportTag sport={it.sport} /><span className="font-bold tracking-wider text-soft">FINAL</span><span>{g.shortDetail !== 'Final' ? g.shortDetail : ''}</span></div>
        <div className="mt-2 flex items-center gap-3">
          <Crest side={g.away} size={30} /><span className={`display-num text-[24px] ${hw ? 'text-mute' : ''}`}>{g.away.abbr} {g.away.score}</span>
          <span className="text-mute">·</span>
          <span className={`display-num text-[24px] ${hw ? '' : 'text-mute'}`}>{g.home.score} {g.home.abbr}</span><Crest side={g.home} size={30} />
          <span className="ml-auto text-[12px] text-mute">{(hw ? g.home : g.away).short} win</span>
        </div>
      </Link>
    )
  }
  const p = it.play
  const by = p.team === 'home' ? g.home : p.team === 'away' ? g.away : null
  return (
    <Link to={to} className={cls} data-testid="feed-play">
      <div className="flex items-center gap-2 text-[11px] text-mute">
        <SportTag sport={it.sport} />{g.state === 'in' ? <LiveBadge /> : null}
        <span className="font-semibold text-soft">{g.away.abbr} @ {g.home.abbr}</span><span className="num">{periodLabel(g.sport, p.period)} {p.clock}</span>
        <span className="num ml-auto font-bold text-bone">{p.awayScore}-{p.homeScore}</span>
      </div>
      <div className="mt-2 flex items-start gap-3">
        {by && <Crest side={by} size={34} />}
        <div className="min-w-0">
          {p.scoring && <span className="tag mr-1.5 align-[2px]">{isFootball(g.sport) && /touchdown/i.test(p.type + p.text) ? 'TOUCHDOWN' : p.value === 3 ? 'THREE' : 'SCORE'}</span>}
          {!p.scoring && <span className="tag mr-1.5 align-[2px]">{p.type.toUpperCase() || 'BIG PLAY'}</span>}
          <span className="text-[15px] font-semibold leading-snug tracking-[-0.01em] text-bone">{p.text}</span>
          {g.state === 'in' && <div className="mt-1 text-[11.5px] text-mute">Now {liveClock(g)} · {g.away.abbr} {g.away.score}, {g.home.abbr} {g.home.score}</div>}
        </div>
      </div>
    </Link>
  )
}

const KINDS = ['all', 'plays', 'injury', 'news'] as const
type Kind = typeof KINDS[number]

export default function Feed() {
  const boards = useBoards()
  const games = boards.data?.games ?? []
  const details = useLiveDetails(games)
  const news = useNews()
  const [sport, setSport] = useState<Sport | 'all'>('all')
  const [params] = useSearchParams()
  const [kind, setKind] = useState<Kind>(() => (KINDS.includes(params.get('kind') as Kind) ? params.get('kind') as Kind : 'all'))
  const updates = useUpdates()
  const items = useMemo(() => [
    ...buildFeed({ games, details: details.data ?? {}, news: news.data ?? [], now: Date.now() }),
    ...updates.map((u): FeedItem => ({ kind: 'injury', key: `u:${u.key}`, at: u.at, sport: u.sport, update: u })),
  ].sort((a, b) => b.at - a.at), [games, details.data, news.data, updates])
  const shown = items.filter(i => (sport === 'all' || i.sport === sport) && (kind === 'all' || (kind === 'news' ? i.kind === 'news' : kind === 'injury' ? i.kind === 'injury' : i.kind === 'play' || i.kind === 'final'))).slice(0, 80)
  const seen = useRef<Set<string> | null>(null)
  const fresh = useMemo(() => new Set(seen.current ? shown.filter(i => !seen.current!.has(i.key)).map(i => i.key) : []), [shown.map(i => i.key).join()])
  useEffect(() => { if (items.length) seen.current = new Set(items.map(i => i.key)) }, [items])
  const live = games.filter(g => g.state === 'in').length
  return (
    <StaleScores stale={boards.stale || boards.failures > 0}>
    <div className="space-y-4" data-testid="feed-page">
      <PageTitle kicker="Every sport, one stream" title="Feed"><p className="mt-1 text-[13.5px] text-soft">Big plays from live games, finals, injury and lineup changes and the latest headlines, newest first. Updates on its own while games are live.</p></PageTitle>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Sport" className="scroll-row flex gap-1.5">{(['all', ...SPORTS] as const).map(s => <button key={s} aria-pressed={sport === s} className="pill" onClick={() => setSport(s)}>{s === 'all' ? 'All' : SPORT_LABEL[s]}</button>)}</div>
        <div role="group" aria-label="Kind" className="scroll-row flex gap-1.5">{KINDS.map(k => <button key={k} aria-pressed={kind === k} className="pill" onClick={() => setKind(k)}>{k === 'all' ? 'Everything' : k === 'plays' ? 'Plays and finals' : k === 'injury' ? 'Injuries' : 'News'}</button>)}</div>
      </div>
      <StatusNote updatedAt={boards.updatedAt} seenAt={boards.seenAt} error={boards.error ?? news.error} failures={boards.failures} onRetry={() => { boards.retry(); news.retry() }} live={live > 0} stale={boards.stale} />
      <div className="bleed-list max-w-[760px] space-y-3" data-testid="feed-list">
        {shown.map(i => <Item key={i.key} it={i} fresh={fresh.has(i.key)} />)}
        {!shown.length && (boards.loading || news.loading ? [0, 1, 2, 3].map(i => <Skeleton key={i} className="h-[100px]" />) : <div className="panel p-6 text-center text-[13px] text-mute"><Mascot size={72} className="mx-auto mb-3 opacity-90" />Nothing here yet. Big plays show up once games are live.</div>)}
      </div>
    </div>
    </StaleScores>
  )
}
