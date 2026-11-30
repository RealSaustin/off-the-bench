import { Fragment, useMemo, useState } from 'react'
import type { GameCtx } from '../gameCtx'
import { BREAK_EVENS, bookFor, evalLine, defaultLine, fair, fairPush, firstTables, gridStats, MILESTONES, ouAt, pctText, special, splits, STAT_NAME, STAT_SHORT, type RankTable } from '../../markets'
import { pAtLeast, pmfMean } from '../../sim/pmf'
import { PLAYER_STATS, type PlayerStatId } from '../../sim/summary'
import { Bar, Empty, EdgeBadge, Note, Pills, Prob, Section } from '../../ui'
import PmfHist from '../../components/PmfHist'
import { InjuryChip } from '../../components/Availability'
import { Was } from '../../components/LineupPanel'
import { lineupIds } from '../../data/espnProfiles'
import { fmtAmerican } from '../../lib/odds'
import { useResearch } from '../../research/data'
import { hitRate, valuesOf } from '../../research/hit'
import { researchStatFromSim, type ResearchStat } from '../../research/stats'
import PlayerResearch from '../../research/PlayerResearch'
import { RateChip } from '../../research/charts'
import { Select, Sheet, usePhone } from '../../components/Sheet'

type Sub = 'grid' | 'first' | 'miles' | 'h2h'

export default function PlayerProps({ ctx }: { ctx: GameCtx }) {
  const [sub, setSub] = useState<Sub>('grid')
  return (
    <div className="space-y-4">
      <Pills<Sub> label="Player prop views" value={sub} onChange={setSub} options={[{ id: 'grid', label: 'Prop grid' }, { id: 'first', label: 'First basket and first events' }, { id: 'miles', label: 'Milestones and doubles' }, { id: 'h2h', label: 'Player vs player' }]} />
      {sub === 'grid' && <Grid ctx={ctx} />}
      {sub === 'first' && <First ctx={ctx} />}
      {sub === 'miles' && <Miles ctx={ctx} />}
      {sub === 'h2h' && <H2H ctx={ctx} />}
    </div>
  )
}

type SortKey = 'mean' | 'over' | 'edge' | 'name'

function Grid({ ctx }: { ctx: GameCtx }) {
  const { s, game, home, away, summary, who } = ctx
  const customLineup = !!game && [game.homeId, game.awayId].some(id => { const t = s.baseTeamById(id); return !!t && lineupIds(t).some(x => s.overrides[x]) })
  const baseSum = customLineup && game ? s.baselineSim(game.id)?.summary : undefined
  const [stat, setStat] = useState<PlayerStatId>('PTS')
  const [teamF, setTeamF] = useState<'all' | '0' | '1'>('all')
  const [q, setQ] = useState('')
  const [onlyBook, setOnlyBook] = useState(false)
  const [sort, setSort] = useState<SortKey>(s.book.has ? 'edge' : 'mean')
  const [custom, setCustom] = useState<Record<string, number>>({})
  const [open, setOpen] = useState<string | null>(null)
  const phone = usePhone()
  const research = useResearch()
  const rStat = researchStatFromSim(stat)
  const lastHit = (id: string, line: number, n: number) => {
    if (research.status !== 'ready' || !rStat) return null
    const pl = research.data.byId.get(id)
    return pl && pl.rows.length >= Math.min(3, n) ? hitRate(valuesOf(pl.rows.slice(-n), rStat), line) : null
  }
  /** Every logged game against tonight's opponent, both seasons in the research data */
  const h2hHit = (id: string, line: number, opp: string) => {
    if (research.status !== 'ready' || !rStat) return null
    const v = valuesOf(research.data.byId.get(id)?.rows.filter(r => r.opp === opp) ?? [], rStat)
    return v.length ? hitRate(v, line) : null
  }
  const showHist = research.status === 'ready' && !!rStat
  const extra = showHist ? 3 : 0
  const hasBookHere = game ? [...s.book.byKey.keys()].some(k => k.startsWith(`${game.id}|`)) : false
  const showBook = s.book.has && hasBookHere
  const rows = useMemo(() => {
    if (!summary || !game) return []
    const out = summary.players.filter(p => teamF === 'all' || String(p.team) === teamF).map(p => {
      const pmf = p.stats[stat]
      // With a custom lineup: the ESPN report lineup's pmf, and the line starts where that one put it so the over moves
      const bp = baseSum ? baseSum.players.find(x => x.id === p.id)?.stats[stat] ?? null : undefined
      const w = who.get(p.id)
      const book = bookFor(s.book, game.id, p.id, stat)
      const base = book?.line ?? defaultLine(bp ?? pmf)
      const line = custom[`${p.id}|${stat}`] ?? base
      const ev = evalLine(pmf, line, stat)
      const was = bp === undefined ? undefined : bp === null ? null : { mean: pmfMean(bp), over: evalLine(bp, line, stat).over, min: pmfMean(baseSum!.players.find(x => x.id === p.id)!.stats.MIN) }
      const edge = book && line === book.line ? ev.p - s.breakEven : null
      return { id: p.id, name: w?.name ?? p.id, team: p.team, abbr: w?.abbr ?? '', number: w?.number, pmf, min: pmfMean(p.stats.MIN), mean: pmfMean(pmf), line, base, ev, book, edge, was }
    }).filter(r => r.mean >= 0.05 && r.name.toLowerCase().includes(q.toLowerCase()) && (!onlyBook || r.book))
    out.sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'over' ? b.ev.over - a.ev.over : sort === 'edge' ? (b.edge ?? -9) - (a.edge ?? -9) || b.mean - a.mean : b.mean - a.mean)
    return out
  }, [summary, baseSum, game, teamF, stat, q, onlyBook, sort, custom, s.book, s.breakEven, who])
  if (!game || !home || !away) return null
  const step = (id: string, cur: number, d: number) => setCustom(c => ({ ...c, [`${id}|${stat}`]: Math.max(0, +(cur + d).toFixed(1)) }))
  const th = (k: SortKey, label: string) => <th className="sortable" onClick={() => setSort(k)}>{label}{sort === k ? ' ▾' : ''}</th>
  return (
    <Section title="Prop grid" aside={<span>{rows.length} players · {STAT_NAME[stat]}</span>}>
      <div className="space-y-3 border-b border-line px-3 py-3 sm:px-4">
        <div className="scroll-row flex flex-wrap gap-1.5" role="group" aria-label="Stat">
          {gridStats().map(k => <button key={k} className="pill" aria-pressed={stat === k} onClick={() => setStat(k)}>{STAT_SHORT[k]}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
          <input className="field w-full sm:w-48" placeholder="Search player" aria-label="Search player" value={q} onChange={e => setQ(e.target.value)} />
          <Pills<'all' | '0' | '1'> label="Team" value={teamF} onChange={setTeamF} options={[{ id: 'all', label: 'Both teams' }, { id: '0', label: home.abbr }, { id: '1', label: away.abbr }]} />
          <label className="flex items-center gap-2 text-[12.5px] font-semibold text-soft md:hidden">Sort
            <Select className="field" aria-label="Sort players" value={sort} onChange={e => setSort(e.target.value as SortKey)}>
              <option value="mean">Sim mean</option><option value="over">Over chance</option>{showBook && <option value="edge">Sim vs break even</option>}<option value="name">Name</option>
            </Select>
          </label>
          {showBook && (
            <>
              <label className="flex min-h-[44px] items-center gap-3 text-[12.5px] font-semibold text-soft sm:min-h-0 sm:gap-2"><input type="checkbox" checked={onlyBook} onChange={e => setOnlyBook(e.target.checked)} />Only markets with book lines</label>
              <label className="flex items-center gap-2 text-[12.5px] font-semibold text-soft">Break even
                <Select className="field !py-1" value={s.breakEven} onChange={e => s.setBreakEven(Number(e.target.value))}>{BREAK_EVENS.map(b => <option key={b.key} value={b.value}>{b.label}</option>)}</Select>
              </label>
            </>
          )}
        </div>
      </div>
      <div className="md:hidden" data-testid="prop-cards">
        {rows.map(r => {
          const inj = s.baseTeamById(r.abbr)?.injuries?.find(i => i.id === r.id)
          const isOpen = open === r.id
          const hits = showHist ? [5, 10].map(n => ({ n, h: lastHit(r.id, r.line, n) })) : []
          return (
            <div key={r.id} className="border-b border-white/[.06] last:border-b-0" data-testid="prop-card">
              <button className="flex min-h-[60px] w-full items-center gap-3 px-3 py-2.5 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.id)}>
                <span className="h-3 w-3 shrink-0 rounded-full border border-line" style={{ background: r.team === 0 ? home.color : away.color }} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2"><span className="truncate text-[16.5px] font-bold leading-tight">{r.name}</span>{inj && <InjuryChip report={inj} />}</span>
                  <span className="mt-0.5 block text-[12.5px] text-mute">{r.abbr}{r.number !== undefined ? ` #${r.number}` : ''} · {r.min.toFixed(0)} min · sim mean <b className="num text-bone">{r.mean.toFixed(1)}</b><Was now={r.mean} was={r.was ? r.was.mean : r.was} /></span>
                </span>
                <span className="display-sm w-6 shrink-0 text-center text-[16px] text-mute" aria-hidden>{isOpen ? '▴' : '▾'}</span>
              </button>
              <div className="grid grid-cols-2 gap-2 px-3 pb-2">
                {[{ side: 'Over', p: r.ev.over }, { side: 'Under', p: r.ev.under }].map(x => (
                  <div key={x.side} className={`rounded-[10px] px-3 py-2 ${r.ev.side === x.side ? 'bg-brand/10 shadow-[inset_0_0_0_1px_rgba(0,144,232,.55)]' : 'bg-white/[.04]'}`}>
                    <div className="label !text-[12px]">{x.side}</div>
                    <div className="flex items-baseline justify-between"><span className="display-num num text-[26px] leading-none">{pctText(x.p)}</span><span className="num text-[12.5px] text-mute">{fairPush(x.p, r.ev.push)}</span></div>
                    {x.side === 'Over' && r.was && <Was pct now={x.p} was={r.was.over} />}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-[52px_1fr_52px] items-center gap-2 px-3 pb-2">
                <button className="btn !px-0 text-[22px]" aria-label="Lower line" onClick={() => step(r.id, r.line, -0.5)}>−</button>
                <div className="text-center leading-tight"><span className="label !text-[12px]">{STAT_SHORT[stat]} line </span><span className={`display-num num text-[26px] ${r.line !== r.base ? 'text-brand' : ''}`}>{r.line}</span></div>
                <button className="btn !px-0 text-[22px]" aria-label="Raise line" onClick={() => step(r.id, r.line, 0.5)}>+</button>
              </div>
              {(hits.length > 0 || r.book) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 pb-3 text-[12.5px]">
                  {hits.map(x => <HitChip key={x.n} n={x.n} h={x.h} />)}{showHist && (() => { const o = r.team === 0 ? away.abbr : home.abbr, h = h2hHit(r.id, r.line, o); return <RateChip label={`H2H ${o}`} h={h} title={h ? `Over ${h.over}, under ${h.under} in ${h.n} games vs ${o}` : `No games vs ${o} in the logs`} /> })()}
                  {showBook && r.book && <span className="num text-soft">{r.book.source} {r.book.line}</span>}
                  {showBook && r.edge !== null && <span className="inline-flex items-center gap-1.5"><span className="text-[12px] font-bold text-mute">{r.ev.side}</span><EdgeBadge edge={r.edge} /></span>}
                </div>
              )}
              {isOpen && (phone ? <Sheet open onClose={() => setOpen(null)} title={`${r.name} · ${STAT_NAME[stat]}`}><div className="pb-2" data-testid="prop-sheet"><Detail pmf={r.pmf} line={r.line} stat={stat} name={r.name} summary={summary!} id={r.id} gameId={game!.id} /></div></Sheet> : <div className="border-t border-white/[.06]"><Detail pmf={r.pmf} line={r.line} stat={stat} name={r.name} summary={summary!} id={r.id} gameId={game!.id} /></div>)}
            </div>
          )
        })}
        {!rows.length && <Empty>No players match.</Empty>}
      </div>
      <div className="hidden overflow-x-auto md:block">
        <table className="tbl" data-testid="prop-grid">
          <thead><tr>{th('name', 'Player')}<th>Min</th>{th('mean', 'Sim mean')}<th title={showBook ? 'The book line where there is one, otherwise the sim median' : 'The sim median, not a sportsbook line'}>Line</th>{th('over', 'Over')}<th>Under</th>{showHist && <><th title="How many of the player's last 5 games cleared this line. Real box scores, not the sim.">L5 hit</th><th title="How many of the player's last 10 games cleared this line. Real box scores, not the sim.">L10 hit</th><th title="Every logged game against tonight's opponent, this season and last. Real box scores, not the sim.">H2H hit</th></>}{showBook && <><th>Book</th>{th('edge', 'vs break even')}</>}<th /></tr></thead>
          <tbody>
            {rows.map(r => {
              const inj = s.baseTeamById(r.abbr)?.injuries?.find(i => i.id === r.id)
              return (
                <Fragment key={r.id}>
                  <tr className="cursor-pointer" onClick={() => setOpen(open === r.id ? null : r.id)}>
                    <td className="font-semibold"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full border border-line" style={{ background: r.team === 0 ? home.color : away.color }} />{r.name} <span className="text-[11px] text-mute">{r.abbr}{r.number !== undefined ? ` #${r.number}` : ''}</span> {inj && <InjuryChip report={inj} />}</td>
                    <td className="num text-mute">{r.min.toFixed(0)}{r.was && <Was now={r.min} was={r.was.min} />}</td>
                    <td className="num font-bold">{r.mean.toFixed(1)}<Was now={r.mean} was={r.was ? r.was.mean : r.was} /></td>
                    <td onClick={e => e.stopPropagation()}>
                      <span className="inline-flex items-center gap-1">
                        <button className="btn !px-1.5 !py-0 !shadow-none" aria-label="Lower line" onClick={() => step(r.id, r.line, -0.5)}>−</button>
                        <span className={`num w-10 text-center font-extrabold ${r.line !== r.base ? 'text-brand' : ''}`}>{r.line}</span>
                        <button className="btn !px-1.5 !py-0 !shadow-none" aria-label="Raise line" onClick={() => step(r.id, r.line, 0.5)}>+</button>
                      </span>
                    </td>
                    <td><Prob p={r.ev.over} strong={r.ev.side === 'Over'} />{r.was && <Was pct now={r.ev.over} was={r.was.over} />}</td>
                    <td><Prob p={r.ev.under} strong={r.ev.side === 'Under'} /></td>
                    {showHist && [5, 10].map(n => <HitCell key={n} h={lastHit(r.id, r.line, n)} />)}{showHist && <HitCell h={h2hHit(r.id, r.line, r.team === 0 ? away.abbr : home.abbr)} />}
                    {showBook && <>
                      <td className="num text-soft">{r.book ? <span title={r.book.others.map(o => `${o.book} ${o.line}${o.overOdds ? ` (${fmtAmerican(o.overOdds)}/${fmtAmerican(o.underOdds)})` : ''}`).join(', ')}>{r.book.source} {r.book.line}{r.book.others.length ? ` +${r.book.others.length}` : ''}</span> : <span className="text-mute">none</span>}</td>
                      <td>{r.edge === null ? '' : <span className="inline-flex items-center gap-1.5"><span className="text-[11px] font-bold text-mute">{r.ev.side}</span><EdgeBadge edge={r.edge} /></span>}</td>
                    </>}
                    <td className="text-mute">{open === r.id ? '▴' : '▾'}</td>
                  </tr>
                  {open === r.id && (
                    <tr><td colSpan={(showBook ? 9 : 7) + extra} className="!bg-ink-950 !p-0 !text-left"><div className="w-0 min-w-full whitespace-normal"><Detail pmf={r.pmf} line={r.line} stat={stat} name={r.name} summary={summary!} id={r.id} gameId={game!.id} /></div></td></tr>
                  )}
                </Fragment>
              )
            })}
            {!rows.length && <tr><td colSpan={9 + extra}><Empty>No players match.</Empty></td></tr>}
          </tbody>
        </table>
      </div>
      <Note>Fair odds are the no vig American price for the sim probability. {showBook ? 'DFS apps price both sides at a flat rate, so the number is the sim chance of the better side minus the break even you picked. A model estimate, not a proven edge.' : ''} On a whole number line a push returns the stake, so it is in neither side's chance and the fair price is for decided bets. {showBook ? 'Lines start at the book line where there is one, otherwise the sim median.' : 'Lines start at the sim median, not a sportsbook line.'} Use the − and + buttons to try any line.</Note>
    </Section>
  )
}

function HitChip({ n, h }: { n: number; h: ReturnType<typeof hitRate> | null }) {
  return <RateChip label={`L${n}`} h={h} title={h ? `Over ${h.over}, under ${h.under}${h.push ? `, push ${h.push}` : ''} in the last ${h.n} games` : undefined} />
}

function HitCell({ h }: { h: ReturnType<typeof hitRate> | null }) {
  return <td className="num"><RateChip h={h} title={h ? `Over ${h.over}, under ${h.under}${h.push ? `, push ${h.push}` : ''} in the last ${h.n} games` : undefined} /></td>
}

function Detail({ pmf, line, stat, name, summary, id, gameId }: { gameId: string; pmf: import('../../sim/pmf').Pmf; line: number; stat: PlayerStatId; name: string; summary: NonNullable<GameCtx['summary']>; id: string }) {
  const sp = splits(pmf)
  const ms = MILESTONES[stat]
  const ps = summary.players.find(p => p.id === id)!
  const sx = special(ps.stats)
  const ev = evalLine(pmf, line, stat)
  return (
    <div>
    <div className="grid gap-4 p-4 lg:grid-cols-[1.4fr_1fr]">
      <div>
        <div className="label mb-1">{name} · {STAT_NAME[stat]} · {pmf.n.toLocaleString()} sims</div>
        <PmfHist pmf={pmf} line={line} side={ev.side} />
        <div className="mt-1 flex flex-wrap gap-4 text-[12px] text-mute"><span>Median <b className="text-bone">{sp.median}</b></span><span>80% range <b className="text-bone">{sp.p10} to {sp.p90}</b></span><span>Mean <b className="text-bone">{sp.mean.toFixed(2)}</b></span></div>
      </div>
      <div>
        {ms && (
          <>
            <div className="label mb-1">Milestones (X or more)</div>
            <div className="flex flex-wrap gap-2">{ms.map(m => { const p = pAtLeast(pmf, m); return <div key={m} className="rounded-lg border border-line bg-ink-800 px-2.5 py-1 text-center"><div className="display-num text-[17px]">{m}+</div><div className="num text-[12px] font-bold">{pctText(p, 0)}</div><div className="num text-[10px] text-mute">{fair(p)}</div></div> })}</div>
          </>
        )}
        <div className="label mb-1 mt-3">Doubles and fouls</div>
        <div className="flex flex-wrap gap-3 text-[12.5px]"><span>Double double <b className="num">{pctText(sx.dd)}</b> <span className="text-mute">{fair(sx.dd)}</span></span><span>Triple double <b className="num">{pctText(sx.td, 1)}</b></span><span>Fouls out <b className="num">{pctText(sx.foulOut, 1)}</b></span></div>
      </div>
    </div>
    <ResearchInline key={stat} id={id} gameId={gameId} stat={stat} line={line} />
    </div>
  )
}

/** The Research panel under the sim number: same player, same stat, same line, with the history beside the sim. */
function ResearchInline({ id, gameId, stat, line }: { id: string; gameId: string; stat: PlayerStatId; line: number }) {
  const r = useResearch()
  const base = researchStatFromSim(stat)
  const [own, setOwn] = useState<{ stat?: ResearchStat; line?: number | null; mate?: string | null; opp?: string | null }>({})
  if (!base) return null
  if (r.status === 'loading') return <div className="border-t border-line px-4 py-3 text-[12.5px] text-mute">Loading research</div>
  const view = { stat: own.stat ?? base, line: own.line === undefined ? line : own.line, opp: own.opp ?? null, mate: own.mate ?? null }
  return (
    <div className="border-t border-line p-4" data-testid="game-research">
      <div className="mb-3 flex flex-wrap items-baseline gap-3"><div className="display-sm text-[16px]">Research</div><span className="text-[12px] text-mute">History beside the sim. Changing the line here does not change the prop grid.</span></div>
      <PlayerResearch compact playerId={id} gameId={gameId} data={r.status === 'ready' ? r.data : null} view={view} onView={p => setOwn(o => ({ ...o, ...p }))} />
    </div>
  )
}


function First({ ctx }: { ctx: GameCtx }) {
  const { game, home, away, summary, who } = ctx
  const tables = useMemo<RankTable[]>(() => (summary && home && away ? firstTables(summary, who, [home.abbr, away.abbr]) : []), [summary, who, home, away])
  const [key, setKey] = useState('fg')
  const [q, setQ] = useState('')
  if (!game || !home || !away || !summary) return null
  const t = tables.find(x => x.key === key) ?? tables[0]
  const rows = t.rows.filter(r => !q || r.label.toLowerCase().includes(q.toLowerCase()))
  const max = Math.max(...t.rows.map(r => r.p), 0.0001)
  return (
    <div className="grid gap-4 lg:grid-cols-[250px_1fr]">
      <div className="panel p-2" role="tablist" aria-label="First event markets">
        {tables.map(x => <button key={x.key} role="tab" aria-selected={key === x.key} onClick={() => setKey(x.key)} className={`block w-full rounded-lg px-3 py-1.5 text-left text-[13px] font-bold ${key === x.key ? 'bg-brand text-ink-900' : 'text-soft hover:bg-ink-700'}`}>{x.title}</button>)}
      </div>
      <Section title={t.title} aside={<span>{summary.n.toLocaleString()} sims · tip winner {home.abbr} {pctText(summary.tipHome, 0)}</span>}>
        {['scorer', 'fg', 'pm', 'three', 'ft', 'reb', 'ast'].includes(t.key) && <div className="border-b border-line px-4 py-2"><input className="field w-56" placeholder="Search player" aria-label="Search player" value={q} onChange={e => setQ(e.target.value)} /></div>}
        {t.note && <Note>{t.note}</Note>}
        <div className="max-h-[560px] overflow-auto">
          <table className="tbl" data-testid="first-table">
            <thead><tr><th>#</th><th style={{ textAlign: 'left' }}>Outcome</th><th style={{ width: '30%' }} /><th>Prob</th><th>Fair odds</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.key}>
                  <td className="num text-mute">{i + 1}</td>
                  <td className="!text-left font-semibold"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full border border-line" style={{ background: r.team === undefined ? '#98948b' : r.team === 0 ? home.color : away.color }} />{r.label} {r.sub && <span className="text-[11px] text-mute">{r.sub}</span>}</td>
                  <td><Bar p={r.p / max} color={r.team === 1 ? away.color : r.team === 0 ? home.color : 'var(--color-brand)'} height={5} /></td>
                  <td className="num font-extrabold">{pctText(r.p)}</td>
                  <td className="num text-soft">{fair(r.p)}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={5}><Empty>Nothing to show.</Empty></td></tr>}
            </tbody>
          </table>
        </div>
        <Note>Sportsbooks usually define first basket as the first made field goal, so use that row for those markets. First player to score counts free throws. Tip off winner and the first possession are modeled, and the sim gives the tip winner the first possession.</Note>
      </Section>
    </div>
  )
}

const MILE_STATS: PlayerStatId[] = ['PTS', 'REB', 'AST', '3PM']
function Miles({ ctx }: { ctx: GameCtx }) {
  const { summary, who, home, away } = ctx
  const [stat, setStat] = useState<PlayerStatId>('PTS')
  if (!summary || !home || !away) return null
  const ms = MILESTONES[stat]!
  const rows = summary.players.map(p => ({ p, w: who.get(p.id), mean: pmfMean(p.stats[stat]) })).filter(r => r.mean >= 0.3).sort((a, b) => b.mean - a.mean)
  return (
    <Section title="Milestones (X or more)" aside={<Pills<PlayerStatId> label="Stat" value={stat} onChange={setStat} options={MILE_STATS.map(k => ({ id: k, label: STAT_SHORT[k] }))} />}>
      <div className="overflow-x-auto">
        <table className="tbl tbl-stack" data-key-label="Mean">
          <thead><tr><th>Player</th><th>Mean</th>{ms.map(m => <th key={m}>{m}+</th>)}<th>Double double</th><th>Triple double</th></tr></thead>
          <tbody>
            {rows.map(({ p, w, mean }) => {
              const sx = special(p.stats)
              return (
                <tr key={p.id}>
                  <td className="font-semibold">{w?.name} <span className="text-[11px] text-mute">{w?.abbr}</span></td><td className="num">{mean.toFixed(1)}</td>
                  {ms.map(m => { const v = pAtLeast(p.stats[stat], m); return <td key={m} className="num"><span className={v > 0.5 ? 'font-extrabold text-bone' : 'text-soft'}>{pctText(v, 0)}</span><div className="text-[10px] text-mute">{fair(v)}</div></td> })}
                  <td className="num">{pctText(sx.dd, 1)}<div className="text-[10px] text-mute">{fair(sx.dd)}</div></td>
                  <td className="num">{pctText(sx.td, 1)}<div className="text-[10px] text-mute">{sx.td > 0.0005 ? fair(sx.td) : ''}</div></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

const H2H_STATS: PlayerStatId[] = ['PTS', 'REB', 'AST', 'PRA', '3PM']
function H2H({ ctx }: { ctx: GameCtx }) {
  const { sim, summary, who, home, away } = ctx
  const players = summary?.players.map(p => ({ id: p.id, mean: pmfMean(p.stats.PTS), w: who.get(p.id) })).filter(p => p.mean > 1).sort((a, b) => b.mean - a.mean) ?? []
  const topH = players.find(p => p.w?.team === 0)?.id, topA = players.find(p => p.w?.team === 1)?.id
  const [a, setA] = useState(topH ?? '')
  const [b, setB] = useState(topA ?? '')
  const [stat, setStat] = useState<PlayerStatId>('PTS')
  const res = useMemo(() => {
    const sa = sim?.players[a], sb = sim?.players[b]
    if (!sim || !sa || !sb) return null
    const n = sim.n
    let wa = 0, wb = 0, tie = 0
    const diff = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const x = statAt(sa, stat, i), y = statAt(sb, stat, i)
      diff[i] = x - y
      if (x > y) wa++; else if (y > x) wb++; else tie++
    }
    return { pa: wa / n, pb: wb / n, tie: tie / n }
  }, [sim, a, b, stat])
  if (!summary || !home || !away) return null
  const name = (id: string) => who.get(id)?.name ?? id
  const top = (kind: 'pts' | 'reb' | 'ast', title: string) => {
    const rows = Object.entries(summary.top[kind]).map(([id, c]) => ({ id, p: c / summary.n })).sort((x, y) => y.p - x.p).slice(0, 8)
    return (
      <Section title={title}>
        <table className="tbl"><tbody>{rows.map(r => <tr key={r.id}><td className="font-semibold">{name(r.id)} <span className="text-[11px] text-mute">{who.get(r.id)?.abbr}</span></td><td className="num font-extrabold">{pctText(r.p)}</td><td className="num text-soft">{fair(r.p)}</td></tr>)}</tbody></table>
      </Section>
    )
  }
  const sel = (v: string, set: (s: string) => void, label: string) => (
    <Select className="field" aria-label={label} value={v} onChange={e => set(e.target.value)}>{players.map(p => <option key={p.id} value={p.id}>{p.w?.name} ({p.w?.abbr})</option>)}</Select>
  )
  return (
    <div className="space-y-4">
      <Section title="Head to head" aside={<Pills<PlayerStatId> label="Stat" value={stat} onChange={setStat} options={H2H_STATS.map(k => ({ id: k, label: STAT_SHORT[k] }))} />}>
        <div className="flex flex-wrap items-center gap-3 px-4 py-4">{sel(a, setA, 'Player A')}<span className="display-sm text-brand">vs</span>{sel(b, setB, 'Player B')}</div>
        {res && a !== b ? (
          <table className="tbl"><thead><tr><th>Outcome</th><th>Prob</th><th>Fair</th></tr></thead><tbody>
            <tr><td className="font-semibold">{name(a)} more {STAT_SHORT[stat]}</td><td className="num font-extrabold">{pctText(res.pa)}</td><td className="num">{fair(res.pa / (1 - res.tie))}</td></tr>
            <tr><td className="font-semibold">{name(b)} more {STAT_SHORT[stat]}</td><td className="num font-extrabold">{pctText(res.pb)}</td><td className="num">{fair(res.pb / (1 - res.tie))}</td></tr>
            <tr><td className="text-mute">Tie</td><td className="num text-mute">{pctText(res.tie)}</td><td /></tr>
          </tbody></table>
        ) : <Empty>Pick two different players.</Empty>}
        <Note>Fair odds on each side are shown with ties voided, the way most books settle a head to head.</Note>
      </Section>
      <div className="grid gap-4 lg:grid-cols-3">{top('pts', 'Top scorer in the game')}{top('reb', 'Top rebounder')}{top('ast', 'Most assists')}</div>
    </div>
  )
}

import { playerStatAt, type PlayerSimSeries } from '../../sim/summary'
function statAt(s: PlayerSimSeries, stat: PlayerStatId, i: number) { return playerStatAt(s, stat, i) }
void PLAYER_STATS; void ouAt
