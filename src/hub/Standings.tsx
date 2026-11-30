import { Link, useSearchParams } from 'react-router-dom'
import { isCollege, SPORT_LABEL, SPORTS, type Sport } from './espn'
import { lastSport } from './Chrome'
import { isFav, useFavs } from './favorites'
import { FavBadge } from './Star'
import { loadRankings, loadStandings, teamHref, useEspn, type Poll, type RankRow, type StandGroup, type StandMode, type StandRow } from './teamData'
import { useState } from 'react'
import { Crest, PageTitle, Skeleton } from './ui'

type Col = { k: string; label: string; w: string; get(r: StandRow, i: number): string; hide?: boolean }
const cols = (s: Sport): Col[] => s === 'nfl'
  ? [{ k: 'rec', label: 'W-L', w: 'w-[46px]', get: r => r.stats.total ?? `${r.wins}-${r.losses}` }, { k: 'pct', label: 'PCT', w: 'w-[40px]', get: r => r.stats.winpercent ?? '' },
     { k: 'div', label: 'DIV', w: 'w-[36px]', get: r => r.stats.divisionrecord ?? r.stats.vsdiv ?? '' }, { k: 'str', label: 'STRK', w: 'w-[38px]', get: r => r.stats.streak ?? '' }, { k: 'diff', label: 'DIFF', w: 'w-[40px] max-[419px]:hidden', get: r => r.stats.differential ?? r.stats.pointdifferential ?? '' }]
  : s === 'cfb'
  ? [{ k: 'conf', label: 'CONF', w: 'w-[38px]', get: r => r.stats.vsconf ?? '' }, { k: 'rec', label: 'OVR', w: 'w-[40px]', get: r => r.stats.total ?? `${r.wins}-${r.losses}` }, { k: 'diff', label: 'DIFF', w: 'w-[40px] max-[379px]:hidden', get: r => r.stats.pointdifferential ?? r.stats.differential ?? '' }, { k: 'str', label: 'STRK', w: 'w-[38px]', get: r => r.stats.streak ?? '' }]
  : s === 'cbb'
  ? [{ k: 'conf', label: 'CONF', w: 'w-[42px]', get: r => r.stats.vsconf ?? '' }, { k: 'rec', label: 'OVR', w: 'w-[44px]', get: r => r.stats.total ?? `${r.wins}-${r.losses}` }, { k: 'pct', label: 'PCT', w: 'w-[42px]', get: r => r.stats.winpercent ?? '' }, { k: 'str', label: 'STRK', w: 'w-[38px]', get: r => r.stats.streak ?? '' }]
  : [{ k: 'rec', label: 'W-L', w: 'w-[42px]', get: r => r.stats.total ?? `${r.wins}-${r.losses}` }, { k: 'pct', label: 'PCT', w: 'w-[40px]', get: r => r.stats.winpercent ?? '' }, { k: 'gb', label: 'GB', w: 'w-[32px]', get: r => r.stats.gamesbehind ?? '' },
     { k: 'l10', label: 'L10', w: 'w-[38px] max-[379px]:hidden', get: r => r.stats.lasttengames ?? '' }, { k: 'str', label: 'STRK', w: 'w-[36px]', get: r => r.stats.streak ?? '' }]

/** Short name in the table; long pro and college names fall back to the abbreviation so nothing truncates at 360 */
const standName = (sport: Sport, t: { short?: string; abbr: string; name?: string }) => { const n = (isCollege(sport) ? t.short || t.abbr : t.short) || t.abbr; return n.length > 9 ? t.abbr : n }

function Table({ g, sport, seeds }: { g: StandGroup; sport: Sport; seeds: boolean }) {
  useFavs()
  const cs = cols(sport)
  return (
    <section className="panel overflow-hidden" data-testid="stand-group">
      <div className="flex items-center gap-2 border-b border-white/[.06] px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[.06em] text-mute">
        <h3 className="min-w-0 flex-1 text-[13.5px] leading-tight font-bold normal-case tracking-[-0.01em] text-bone">{g.name}</h3>
        {cs.map(c => <span key={c.k} className={`${c.w} shrink-0 text-right`}>{c.label}</span>)}
      </div>
      {g.rows.map((r, i) => (
        <Link key={r.team.id} to={teamHref(sport, r.team.id)} data-testid="stand-row" className={`flex min-h-[44px] items-center gap-2 border-b border-white/[.04] px-3 py-1.5 last:border-0 hover:bg-white/[.03] ${seeds && r.seed === 7 ? 'border-b-white/[.16]' : ''}`}>
          <span className={`num w-[18px] shrink-0 text-right text-[11.5px] font-semibold ${seeds && r.seed && r.seed <= 7 ? 'text-brand' : 'text-mute'}`}>{seeds ? r.seed ?? '' : i + 1}</span>
          <Crest side={r.team} size={22} />
          <span className={`flex min-w-0 flex-1 items-center gap-1 font-semibold leading-tight tracking-[-0.01em] text-bone ${standName(sport, r.team).length > 7 ? 'text-[12.5px]' : 'text-[14px]'}`}><span data-testid="stand-name">{standName(sport, r.team)}</span>{isFav(sport, r.team) && <FavBadge />}</span>
          {cs.map(c => <span key={c.k} className={`num ${c.w} shrink-0 text-right text-[12.5px] ${c.k === 'rec' || c.k === 'conf' ? 'font-semibold text-bone' : 'text-soft'}`}>{c.get(r, i)}</span>)}
        </Link>
      ))}
    </section>
  )
}

const Move = ({ r }: { r: RankRow }) => {
  if (!r.prev) return <span className="w-[34px] shrink-0 text-right text-[10.5px] font-bold text-brand">NEW</span>
  const d = r.prev - r.rank
  return <span className={`num w-[34px] shrink-0 text-right text-[12px] font-semibold ${d > 0 ? 'text-good' : d < 0 ? 'text-[#ff8c8c]' : 'text-mute'}`}>{d > 0 ? `▲${d}` : d < 0 ? `▼${-d}` : '–'}</span>
}
function RankLine({ r, sport, poll }: { r: RankRow; sport: Sport; poll: Poll }) {
  return (
    <Link to={teamHref(sport, r.team.id)} data-testid="rank-row" className="flex min-h-[48px] items-center gap-2.5 border-b border-white/[.04] px-3 py-1.5 last:border-0 hover:bg-white/[.03]">
      <span className="display-num w-[24px] shrink-0 text-right text-[18px] text-bone">{r.rank || ''}</span>
      <Crest side={r.team} size={24} />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="flex items-center gap-1 text-[14px] font-semibold leading-tight text-bone"><span>{r.team.short || r.team.name}</span>{isFav(sport, r.team) && <FavBadge />}</span>
        <span className="block text-[11px] text-mute">{r.record}{poll.id !== 'cfp' && r.points ? ` · ${r.points.toLocaleString()} pts` : ''}{r.fpv ? ` · ${r.fpv} first` : ''}</span>
      </span>
      <span className="num w-[26px] shrink-0 text-right text-[11.5px] text-mute" title="Previous rank">{r.prev || '–'}</span>
      <Move r={r} />
    </Link>
  )
}
function Rankings({ sport }: { sport: Sport }) {
  useFavs()
  const d = useEspn(`rank:${sport}`, () => loadRankings(sport))
  const [pick, setPick] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  if (d.error && !d.data) return <div className="panel p-5 text-center text-[13px] text-mute">Could not load rankings. <button className="text-brand underline" onClick={d.retry}>Try again</button></div>
  if (!d.data) return <Skeleton className="h-[520px]" />
  if (!d.data.length) return <div className="panel p-5 text-center text-[13px] text-mute">No polls yet this season.</div>
  const poll = d.data.find(p => p.id === pick) ?? d.data[0]
  return (
    <div className="space-y-3" data-testid="rankings">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-full bg-white/[.04] p-0.5" role="group" aria-label="Poll">{d.data.map(p => <button key={p.id} type="button" aria-pressed={p.id === poll.id} data-testid={`poll-${p.id}`} className={`rounded-full px-3 py-1 text-[12.5px] font-semibold ${p.id === poll.id ? 'bg-white/[.1] text-bone' : 'text-mute'}`} onClick={() => setPick(p.id)}>{p.name}</button>)}</div>
        <span className="min-w-0 text-[11.5px] text-mute">{poll.headline.replace(/^\d{4} NCAA \w+ Rankings - /, '')}{poll.date ? ` · ${new Date(poll.date).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : ''}</span>
      </div>
      <section className="panel overflow-hidden">
        <div className="flex items-center gap-2.5 border-b border-white/[.06] px-3 py-2 text-[10.5px] font-semibold uppercase tracking-[.06em] text-mute"><span className="flex-1">{poll.id === 'cfp' ? 'College Football Playoff' : poll.id === 'ap' ? 'AP Top 25' : poll.id === 'fcs' ? 'FCS Coaches Poll' : 'Coaches Poll'}</span><span className="w-[26px] text-right">Prev</span><span className="w-[34px]" /></div>
        {poll.ranks.map(r => <RankLine key={r.team.id} r={r} sport={sport} poll={poll} />)}
      </section>
      {poll.others.length > 0 && (
        <section className="panel overflow-hidden">
          <button type="button" aria-expanded={more} data-testid="others-toggle" className="flex w-full items-center justify-between px-3 py-2.5 text-[13px] font-semibold text-bone" onClick={() => setMore(m => !m)}>Others receiving votes <span className="text-mute">{more ? '▴' : `${poll.others.length} ▾`}</span></button>
          {more && <div className="border-t border-white/[.06] px-3 py-2.5 text-[12.5px] leading-relaxed text-soft" data-testid="others">{poll.others.map((r, i) => <span key={r.team.id}><Link to={teamHref(sport, r.team.id)} className="text-bone hover:text-brand">{r.team.short || r.team.name}</Link> {r.points}{i < poll.others.length - 1 ? ', ' : ''}</span>)}</div>}
          {more && poll.dropped.length > 0 && <div className="border-t border-white/[.04] px-3 py-2 text-[11.5px] text-mute">Dropped out: {poll.dropped.map(r => r.team.short || r.team.name).join(', ')}</div>}
        </section>
      )}
    </div>
  )
}

/** #/standings?sport=nba&view=div: NBA by conference or division, NFL by division with conference seeds, college by conference */
export default function Standings() {
  const [sp, setSp] = useSearchParams()
  const sport = ((SPORTS as string[]).includes(sp.get('sport') ?? '') ? sp.get('sport') : lastSport()) as Sport
  const mode: StandMode = sp.get('view') === 'div' ? 'div' : 'conf'
  // College opens on the polls; ?view=table shows conference standings
  const college = isCollege(sport), polls = college && sp.get('view') !== 'table'
  const [conf, setConf] = [sp.get('conf') ?? '', (c: string) => { const n = new URLSearchParams(sp); if (c) n.set('conf', c); else n.delete('conf'); setSp(n, { replace: true }) }]
  const d = useEspn(polls ? null : `stand:${sport}:${sport === 'nba' ? mode : ''}`, () => loadStandings(sport, mode))
  const set = (ch: Record<string, string | null>) => { const n = new URLSearchParams(sp); for (const [k, v] of Object.entries(ch)) if (v === null) n.delete(k); else n.set(k, v); setSp(n, { replace: true }) }
  const groups = d.data ?? []
  // College has 30-plus conferences: one at a time from a picker, the user's starred teams' conference first
  const cbbList = college ? groups.flatMap(g => (g.children ? g.children.map(c => ({ ...c, fcs: g.fcs, name: `${g.name} ${c.name}` })) : [g])) : []
  const favConf = cbbList.find(g => g.rows.some(r => isFav(sport, r.team)))?.name
  const cbbShown = college ? cbbList.find(g => g.name === conf) ?? cbbList.find(g => g.name === favConf) ?? cbbList.find(g => /Southeastern/.test(g.name)) ?? cbbList[0] : undefined
  const chip = (on: boolean) => `rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors gl-pill ${on ? 'gl-on bg-brand/[.14] text-brand' : 'bg-white/[.04] text-soft hover:bg-white/[.07]'}`
  return (
    <div className="space-y-4" data-testid="standings-page">
      <PageTitle title={polls ? 'Rankings' : 'Standings'} />
      <div className="flex flex-wrap items-center gap-2">
        {SPORTS.map(s => <button key={s} type="button" aria-pressed={s === sport} className={chip(s === sport)} onClick={() => set({ sport: s, view: null, conf: null })}>{SPORT_LABEL[s]}</button>)}
        {college && <div className="ml-auto flex gap-1 rounded-full bg-white/[.04] p-0.5" data-testid="college-view">{([['polls', 'Rankings'], ['table', 'Standings']] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={(v === 'polls') === polls} className={`rounded-full px-3 py-1 text-[12.5px] font-semibold ${(v === 'polls') === polls ? 'bg-white/[.1] text-bone' : 'text-mute'}`} onClick={() => set({ view: v === 'table' ? 'table' : null })}>{l}</button>)}</div>}
        {sport === 'nba' && <div className="ml-auto flex gap-1 rounded-full bg-white/[.04] p-0.5">{(['conf', 'div'] as const).map(m => <button key={m} type="button" aria-pressed={mode === m} className={`rounded-full px-3 py-1 text-[12.5px] font-semibold ${mode === m ? 'bg-white/[.1] text-bone' : 'text-mute'}`} onClick={() => set({ view: m === 'div' ? 'div' : null })}>{m === 'conf' ? 'Conference' : 'Division'}</button>)}</div>}
      </div>
      {college && !polls && cbbList.length > 0 && (
        <select aria-label="Conference" value={cbbShown?.name} onChange={e => setConf(e.target.value)} className="field w-full text-[14px]" data-testid="conf-select">
          {sport === 'cfb' ? ([['FBS', false], ['FCS', true]] as const).map(([l, f]) => <optgroup key={l} label={l}>{cbbList.filter(g => !!g.fcs === f).map(g => <option key={g.name} value={g.name}>{g.name}</option>)}</optgroup>)
            : cbbList.map(g => <option key={g.name} value={g.name}>{g.name}</option>)}
        </select>
      )}
      {polls ? <Rankings sport={sport} /> : d.error && !d.data ? <div className="panel p-5 text-center text-[13px] text-mute">Could not load standings. <button className="text-brand underline" onClick={d.retry}>Try again</button></div>
        : d.loading ? <div className="space-y-3">{[0, 1].map(i => <Skeleton key={i} className="h-[320px]" />)}</div>
        : college ? (cbbShown && <Table g={cbbShown} sport={sport} seeds={false} />)
        : sport === 'nfl' ? groups.map(c => (
          <div key={c.name} className="space-y-2.5">
            <h2 className="text-[17px] font-bold tracking-[-0.01em] text-bone">{c.name}</h2>
            {(c.children ?? [c]).map(dv => <Table key={dv.name} g={dv} sport="nfl" seeds />)}
          </div>))
        : groups.map(c => (c.children ? (
          <div key={c.name} className="space-y-2.5"><h2 className="text-[17px] font-bold tracking-[-0.01em] text-bone">{c.name}</h2>{c.children.map(dv => <Table key={dv.name} g={dv} sport="nba" seeds={false} />)}</div>
        ) : <Table key={c.name} g={c} sport="nba" seeds />))}
      <p className="text-[11.5px] text-mute">{polls ? 'Polls: rank, record, voting points and first place votes, previous rank and movement.' : sport === 'nfl' ? 'Numbers are conference playoff seeds; 1 to 7 make the playoffs.' : sport === 'nba' ? (mode === 'conf' ? 'Numbers are conference seeds; 1 to 6 go straight to the playoffs, 7 to 10 play in.' : 'Division order.') : 'Sorted by conference record, then overall.'} Tap a team for its schedule, roster and stats.</p>
    </div>
  )
}
