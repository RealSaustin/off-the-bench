/** Real-style team box score: roomy rows, big numbers with tiny labels, On court / Bench / Out. */
import { Link } from 'react-router-dom'
import type { BoxAthlete, BoxGroup, BoxTeam, GameDetail, Play, Side, Sport } from './espn'
import { isFootball } from './espn'
import { onCourtOf } from './onCourt'
import { Crest } from './ui'
import { playerHref } from './teamData'
import { StarButton } from './Star'

const HOOPS_COLS = ['MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', '+/-', 'FG%', 'FG', '3PT', 'FT', 'TO', 'PF', 'OREB', 'DREB']
export const NFL_KEY: Record<string, string> = { passing: 'YDS', rushing: 'YDS', receiving: 'YDS', defensive: 'TOT', interceptions: 'INT', kicking: 'PTS', punting: 'AVG', fumbles: 'FUM', kickReturns: 'YDS', puntReturns: 'YDS' }
export const NFL_NAME: Record<string, string> = { passing: 'Passing', rushing: 'Rushing', receiving: 'Receiving', defensive: 'Defense', interceptions: 'Interceptions', fumbles: 'Fumbles', kicking: 'Kicking', punting: 'Punting', kickReturns: 'Kick returns', puntReturns: 'Punt returns' }

const ix = (labels: string[], c: string) => labels.map(l => l.toUpperCase()).indexOf(c)
const pctOf = (made?: string) => { const m = /^(\d+)[-/](\d+)$/.exec(made ?? ''); if (!m || +m[2] <= 0) return undefined; const r = Math.round((1000 * +m[1]) / +m[2]) / 10; return Number.isInteger(r) ? String(r) : r.toFixed(1) }
const slash = (v?: string) => (v ? v.replace('-', '/') : '')

/** Points (and a few other counting stats) from the play feed, used only when they are ahead of a stale box. Never invented. */
export function hoopsPlayCounts(plays: Play[]) {
  const out = new Map<string, { pts: number; ast: number; reb: number }>()
  const bump = (id: string) => { let s = out.get(id); if (!s) { s = { pts: 0, ast: 0, reb: 0 }; out.set(id, s) } return s }
  for (const p of [...plays].sort((a, b) => a.seq - b.seq)) {
    const t = `${p.type} ${p.text}`.toLowerCase()
    if (p.scoring && p.athleteId) bump(p.athleteId).pts += p.value ?? 0
    if (p.assistId) bump(p.assistId).ast += 1
    if (p.athleteId && /rebound/.test(t)) bump(p.athleteId).reb += 1
  }
  return out
}

function Face({ src, name, size = 54 }: { src?: string; name: string; jersey?: string; size?: number }) {
  const m = src ? /^https:\/\/a\.espncdn\.com(\/i\/[^?]+)$/.exec(src) : null
  const url = m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${Math.round(size * 2.4)}&h=${Math.round(size * 1.8)}` : src
  const ini = name.replace(/\./g, ' ').split(/\s+/).filter(Boolean).map(w => w[0]).filter(c => /[A-Za-z]/.test(c)).slice(0, 2).join('').toUpperCase()
  return (
    <span className="gb-face" style={{ width: size, height: size }}>
      {url ? <img src={url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover object-top" /> : <span className="flex h-full w-full items-center justify-center text-[13px] font-bold text-soft">{ini}</span>}
      {null}
    </span>
  )
}

function StatCell({ v, l, tone }: { v: string; l: string; tone?: 'bad' | 'good' | 'mute' }) {
  const color = tone === 'bad' ? 'var(--gb-bad)' : tone === 'good' ? 'var(--gb-good)' : tone === 'mute' ? 'var(--ink-3)' : '#f4f4ee'
  return (
    <div className="gb-cell" data-col={l}>
      <div className="gb-num" style={{ color }}>{v}</div>
      <div className="gb-lab">{l}</div>
    </div>
  )
}

function pmTone(v: string): 'bad' | 'good' | undefined {
  if (v.startsWith('-') && v !== '-0' && v !== '-') return 'bad'
  if (/^\+\d/.test(v) && v !== '+0') return 'good'
  return undefined
}

function hoopsCells(a: BoxAthlete, labels: string[], play?: { pts: number; ast: number; reb: number }) {
  const L = labels.map(l => l.toUpperCase())
  const at = (c: string) => { const i = L.indexOf(c); return i >= 0 ? a.stats[i] : undefined }
  const pts = at('PTS'), ast = at('AST'), reb = at('REB')
  // If the live play feed is ahead of the box on points, prefer that number (same source, just fresher).
  const ptsN = pts ? Number(pts) : NaN
  const showPts = play && Number.isFinite(play.pts) && (!Number.isFinite(ptsN) || play.pts > ptsN) ? String(play.pts) : pts
  const cells: { v: string; l: string; tone?: 'bad' | 'good' | 'mute' }[] = []
  for (const c of HOOPS_COLS) {
    if (c === 'FG%') {
      const p = pctOf(at('FG')) ?? at('FG%')
      if (p == null) continue
      cells.push({ v: p, l: 'FG%' })
      continue
    }
    if (c === 'PTS' && showPts != null) { cells.push({ v: showPts, l: 'PTS' }); continue }
    if (c === '+/-') {
      const v = at('+/-')
      if (v == null) continue
      cells.push({ v, l: '+/-', tone: pmTone(v) })
      continue
    }
    const raw = at(c)
    if (raw == null && !['FG', '3PT', 'FT'].includes(c)) continue
    if (['FG', '3PT', 'FT'].includes(c)) {
      if (!raw) continue
      cells.push({ v: slash(raw), l: c })
      continue
    }
    if (raw == null) continue
    cells.push({ v: raw, l: c })
  }
  return cells
}

function PlayerRow({ a, cells, sport, side, onCourt, injury, dnp, onShare }: {
  a: BoxAthlete; cells: { v: string; l: string; tone?: 'bad' | 'good' | 'mute' }[]; sport: Sport; side: Side
  onCourt?: boolean; injury?: string; dnp?: boolean; onShare?: () => void
}) {
  return (
    <div className="gb-row" data-testid="team-player" data-oncourt={onCourt ? '1' : undefined}>
      <Face src={a.headshot} name={a.short || a.name} />
      <div className="gb-main">
        <div className="gb-id">
          {a.id ? <Link to={playerHref(sport, a.id)} data-testid="box-player" className="gb-name">{a.short || a.name}</Link> : <span className="gb-name">{a.short || a.name}</span>}
          {a.pos && <span className="gb-meta"> · {a.pos}</span>}
          {onCourt && <span className="gb-dot" data-testid="on-court-dot" title="On court" aria-label="On court" />}
          {onShare && !dnp && !!cells.length && (
            <button type="button" className="gb-share" onClick={onShare} data-testid="box-share" aria-label={`Share ${a.short || a.name}'s game`}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></svg>
              <span>Share</span>
            </button>
          )}
        </div>
        {injury && <div className="gb-inj">{injury}</div>}
        {dnp && !injury && <div className="gb-dnp">Has not played</div>}
        {!!cells.length && !dnp && (
          <div className="gb-scroll no-scrollbar">
            {cells.map(c => <StatCell key={c.l} {...c} />)}
          </div>
        )}
      </div>
    </div>
  )
}

function Section({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  if (!children || (Array.isArray(children) && !children.length)) return null
  return (
    <section className="gb-sec" data-testid={testId}>
      <h3 className="gb-sec-h">{title}</h3>
      {children}
    </section>
  )
}

const TOT_HOOPS: { keys: string[]; label: string; pct?: string }[] = [
  { keys: ['FG'], label: 'FG', pct: 'FG%' },
  { keys: ['3PT', '3P'], label: '3PT', pct: '3P%' },
  { keys: ['FT'], label: 'FT', pct: 'FT%' },
  { keys: ['TO', 'ToTO'], label: 'TO' },
  { keys: ['REB'], label: 'REB' },
  { keys: ['AST'], label: 'AST' },
  { keys: ['BLK'], label: 'BLK' },
  { keys: ['STL'], label: 'STL' },
  { keys: ['PF'], label: 'PF' },
  { keys: ['PIP'], label: 'PIP' },
  { keys: ['FBPs', 'FBP'], label: 'FBP' },
  { keys: ['OR'], label: 'OREB' },
  { keys: ['DR'], label: 'DREB' },
]

function totGet(t: BoxTeam, keys: string[]) {
  for (const k of keys) {
    const x = t.totals.find(s => s.abbr === k || s.label === k || s.label.toUpperCase() === k.toUpperCase())
    if (x?.value) return x.value
  }
}

function TeamTotals({ t, side, sport }: { t: BoxTeam; side: Side; sport: Sport }) {
  if (isFootball(sport)) {
    const rows = ([['Total Yards', 'Yards'], ['Passing', 'Pass'], ['Rushing', 'Rush'], ['1st Downs', '1st downs'], ['3rd down efficiency', '3rd down'], ['Turnovers', 'Turnovers'], ['Possession', 'Possession']] as const)
      .map(([k, l]) => ({ l, v: totGet(t, [k]) })).filter(x => x.v)
    if (!rows.length) return null
    return (
      <div className="gb-totals" data-testid="team-totals">
        <div className="gb-totals-team"><Crest side={side} size={28} /><span className="gb-totals-name">{side.short || side.abbr}</span></div>
        <div className="gb-totals-scroll no-scrollbar">{rows.map(r => <div key={r.l} className="gb-tot"><div className="gb-tot-v">{r.v}</div><div className="gb-tot-l">{r.l}</div></div>)}</div>
      </div>
    )
  }
  const cells = TOT_HOOPS.map(c => {
    const v = totGet(t, c.keys)
    if (!v) return null
    const pct = c.pct ? totGet(t, [c.pct]) : undefined
    return { ...c, v: slash(v), pct }
  }).filter(Boolean) as { label: string; v: string; pct?: string }[]
  if (!cells.length) return null
  return (
    <div className="gb-totals" data-testid="team-totals">
      <div className="gb-totals-team"><Crest side={side} size={28} /><span className="gb-totals-name">{side.short || side.abbr}</span></div>
      <div className="gb-totals-scroll no-scrollbar">
        {cells.map(c => (
          <div key={c.label} className="gb-tot">
            <div className="gb-tot-v">{c.v}</div>
            <div className="gb-tot-l">{c.label}</div>
            {c.pct != null && <div className="gb-tot-pct">{c.pct}{/[0-9]$/.test(c.pct) ? '%' : ''}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

export function GameBox({ d, side, sport, empty, onShare }: { d: GameDetail; side: 'away' | 'home'; sport: Sport; empty: React.ReactNode; onShare?: (id: string, group?: string) => void }) {
  const g = d.game!
  const s = side === 'home' ? g.home : g.away
  const t = d.box.find(b => b.side === side)
  if (!t || !t.groups.length) return <>{empty}</>

  if (isFootball(sport)) {
    const order = Object.keys(NFL_KEY)
    const groups = [...t.groups].sort((a, b) => order.indexOf(a.key ?? '') - order.indexOf(b.key ?? ''))
    return (
      <div className="gb" data-testid="team-tab">
        <TeamTotals t={t} side={s} sport={sport} />
        {groups.map(gr => {
          const name = NFL_NAME[gr.key ?? ''] ?? gr.name
          const cols = gr.labels.map(l => l.toUpperCase())
          const played = gr.athletes.filter(a => !a.dnp)
          if (!played.length) return null
          return (
            <Section key={gr.key ?? gr.name} title={name}>
              {played.map(a => (
                <PlayerRow key={a.id} a={a} sport={sport} side={s} cells={cols.map(c => ({ v: a.stats[ix(gr.labels, c)] ?? '–', l: c }))} onShare={onShare && a.id ? () => onShare(a.id, gr.key) : undefined} />
              ))}
            </Section>
          )
        })}
      </div>
    )
  }

  const gr = t.groups[0] as BoxGroup
  const labels = gr.labels
  const all = t.groups.flatMap(x => x.athletes)
  const seen = new Set(all.map(a => a.id))
  const plays = hoopsPlayCounts(d.plays)
  const live = g.state === 'in'
  const liveOn = live ? onCourtOf(d) : null
  const courtIds = new Set((liveOn?.[side] ?? []).map(p => p.id))
  const injById = new Map((d.injuries ?? []).filter(i => i.side === side).map(i => [i.id, i] as const))

  const played = all.filter(a => !a.dnp)
  const dnp = all.filter(a => a.dnp)
  // Injuries on this team that are not already in the box
  const extraOut: BoxAthlete[] = (d.injuries ?? []).filter(i => i.side === side && !seen.has(i.id)).map(i => ({
    id: i.id, name: i.name, short: i.short, starter: false, active: false, dnp: true, stats: [], headshot: i.headshot, pos: i.pos,
  }))

  const onCourt = live && liveOn ? played.filter(a => courtIds.has(a.id)) : []
  const bench = live && liveOn ? played.filter(a => !courtIds.has(a.id)) : played.filter(a => !a.starter)
  const starters = (!live || !liveOn) ? played.filter(a => a.starter) : []
  const out = [...dnp, ...extraOut]

  const row = (a: BoxAthlete, opts: { onCourt?: boolean; dnp?: boolean } = {}) => {
    const inj = injById.get(a.id)
    const injury = opts.dnp ? (inj ? (inj.text.startsWith('Out') ? inj.text : `Out · ${inj.text}`) : undefined) : undefined
    return (
      <PlayerRow
        key={a.id}
        a={a}
        sport={sport}
        side={s}
        cells={opts.dnp ? [] : hoopsCells(a, labels, plays.get(a.id))}
        onCourt={opts.onCourt}
        injury={injury}
        dnp={opts.dnp}
        onShare={onShare && a.id ? () => onShare(a.id) : undefined}
      />
    )
  }

  return (
    <div className="gb" data-testid="team-tab">
      <TeamTotals t={t} side={s} sport={sport} />
      {live && liveOn ? (
        <>
          <Section title="On court" testId="on-court-section">{onCourt.map(a => row(a, { onCourt: true }))}</Section>
          <Section title="Bench">{bench.map(a => row(a))}</Section>
        </>
      ) : (
        <>
          <Section title="Starters">{starters.map(a => row(a))}</Section>
          <Section title="Bench">{bench.map(a => row(a))}</Section>
        </>
      )}
      <Section title="Out" testId="out-section">{out.map(a => row(a, { dnp: true }))}</Section>
    </div>
  )
}

export function TeamTabEmpty({ s, sport, children }: { s: Side; sport: Sport; children: React.ReactNode }) {
  return (
    <div className="panel p-8 text-center text-[14px] text-mute">
      <div className="mb-3 flex items-center justify-center gap-2"><Crest side={s} size={26} /><span className="font-bold text-bone">{s.name || s.short}</span><StarButton sport={sport} side={s} /></div>
      {children}
    </div>
  )
}
