import { Fragment, useEffect, useMemo, useState } from 'react'
import { fair, fairPush, pctText } from '../../../markets'
import { pmfMean, pmfQuantile, pmfSd } from '../../../sim/pmf'
import { Empty, Note, Pills, Prob, Section } from '../../../ui'
import PmfHist from '../../../components/PmfHist'
import { ladder, marketPlayers, ouAt, PROP_MARKETS, startLine, tdAtLeast } from '../../markets'
import { tcolor } from '../../lib'
import type { NflSlateGame } from '../../bundle'
import type { NflPlayerSummary, NflSummary } from '../../summary'
import { loadNflResearch, useNfl } from '../../store'
import { Was } from '../../../components/LineupPanel'
import type { Pmf } from '../../../sim/pmf'
import { hitRate } from '../../../research/hit'
import { RateChip } from '../../../research/charts'
import { R_STATS, type ResFile } from '../../research'
import FirstTd from './FirstTd'
import { Select, Sheet, usePhone } from '../../../components/Sheet'

/** The grid's stat chips, in the NBA grid's flat row. Touchdowns have their own view, like the NBA's milestones. */
const GRID = ['pyds', 'cmp', 'att', 'ptd', 'int', 'qbr', 'ryds', 'ratt', 'lrush', 'rec', 'ryd', 'lrec', 'scrim', 'fgm', 'kpts', 'dtk', 'dsol', 'dsk', 'dtfl', 'dint', 'dpd']
const DEF = new Set(['DL', 'LB', 'CB', 'S'])

/** ESPN game logs, loaded once per page view and shared by every grid */
let resCache: Promise<ResFile | null> | null = null
function useNflResearch(): ResFile | null | undefined {
  const [r, setR] = useState<ResFile | null | undefined>(undefined)
  useEffect(() => { let live = true; (resCache ??= loadNflResearch<ResFile>()).then(x => { if (live) setR(x) }); return () => { live = false } }, [])
  return r
}

export type PropSub = 'grid' | 'first' | 'tds'

export default function PlayerProps({ game, sim, initial = 'grid' }: { game: NflSlateGame; sim: NflSummary; initial?: PropSub }) {
  const [sub, setSub] = useState<PropSub>(initial)
  return (
    <div className="space-y-4">
      <Pills<PropSub> label="Player prop views" value={sub} onChange={setSub} options={[{ id: 'grid', label: 'Prop grid' }, { id: 'first', label: 'First TD and first events' }, { id: 'tds', label: 'Anytime TD and 2+' }]} />
      {sub === 'grid' && <Grid game={game} sim={sim} />}
      {sub === 'first' && <FirstTd game={game} sim={sim} />}
      {sub === 'tds' && <Tds game={game} sim={sim} />}
    </div>
  )
}

type SortKey = 'mean' | 'over' | 'name'

function Grid({ game, sim }: { game: NflSlateGame; sim: NflSummary }) {
  const [mid, setMid] = useState('pyds')
  const mk = PROP_MARKETS.find(m => m.id === mid)!
  const [lines, setLines] = useState<Record<string, number>>({})
  const [open, setOpen] = useState<string | null>(null)
  const phone = usePhone()
  const [team, setTeam] = useState<'all' | '0' | '1'>('all')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<SortKey>('mean')
  const res = useNflResearch()
  const rStat = R_STATS.find(r => r.id === (mk.id === 'qbr' ? 'ryds' : mk.id))
  const byId = useMemo(() => new Map((res?.players ?? []).map(p => [p.id, p])), [res])
  const showHist = !!res && !!rStat
  const hit = (id: string, line: number, n: number | null, opp?: string) => {
    if (!rStat) return null
    const rows = byId.get(id)?.rows.filter(r => opp === undefined || r.opp === opp) ?? []
    const use = n === null ? rows : rows.slice(-n)
    return use.length ? hitRate(use.map(rStat.value), line) : null
  }
  const abbr = (p: NflPlayerSummary) => (p.team === 0 ? game.home.abbr : game.away.abbr)
  const colorOf = (p: NflPlayerSummary) => tcolor(p.team === 0 ? game.home : game.away)
  const key = (p: NflPlayerSummary) => `${mk.id}:${p.id}`
  // With a custom lineup, the ESPN report lineup's numbers sit beside each prop, and the line starts where the default put it so the over moves
  const st = useNfl()
  const custom = Object.keys(st.lineup(game.id)).length > 0
  const base = custom ? st.baseSims[game.id] : undefined
  const baseOf = (p: NflPlayerSummary): Pmf | null | undefined => (base ? base.players.find(x => x.id === p.id)?.stats[mk.stat] ?? null : undefined)
  const lineOf = (p: NflPlayerSummary) => { const b = baseOf(p); return lines[key(p)] ?? startLine(b ?? p.stats[mk.stat]!, mk.step) }
  const baseLine = (p: NflPlayerSummary) => startLine(baseOf(p) ?? p.stats[mk.stat]!, mk.step)
  const setLine = (p: NflPlayerSummary, v: number) => setLines(l => ({ ...l, [key(p)]: Math.max(0.5, +v.toFixed(2)) }))
  const step = mk.step >= 5 ? mk.step : 1
  const players = useMemo(() => {
    const out = marketPlayers(sim, mk).filter(p => (team === 'all' || String(p.team) === team) && p.name.toLowerCase().includes(q.toLowerCase()))
    const mean = (p: NflPlayerSummary) => pmfMean(p.stats[mk.stat]!)
    out.sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'over' ? ouAt(b.stats[mk.stat]!, lineOf(b), mk.stat).over - ouAt(a.stats[mk.stat]!, lineOf(a), mk.stat).over : mean(b) - mean(a))
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sim, mk, team, q, sort, lines, base])
  const th = (k: SortKey, label: string) => <th className="sortable" onClick={() => setSort(k)}>{label}{sort === k ? ' ▾' : ''}</th>
  const oppOf = (p: NflPlayerSummary) => (p.team === 0 ? game.away.abbr : game.home.abbr)
  const extra = showHist ? 3 : 0
  return (
    <Section title="Prop grid" aside={custom ? <span className="text-brand">Custom lineup: ▲▼ marks the move from the injury report lineup</span> : <span>{players.length} players · {mk.label}</span>}>
      <div className="space-y-3 border-b border-line px-3 py-3 sm:px-4">
        <div className="scroll-row flex flex-wrap gap-1.5" role="group" aria-label="Stat">
          {GRID.map(k => { const m = PROP_MARKETS.find(x => x.id === k)!; return <button key={k} className="pill" aria-pressed={mid === k} title={m.label} onClick={() => setMid(k)}>{m.short}</button> })}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
          <input className="field w-full sm:w-48" placeholder="Search player" aria-label="Search player" value={q} onChange={e => setQ(e.target.value)} />
          <Pills<'all' | '0' | '1'> label="Team" value={team} onChange={setTeam} options={[{ id: 'all', label: 'Both teams' }, { id: '0', label: game.home.abbr }, { id: '1', label: game.away.abbr }]} />
          <label className="flex items-center gap-2 text-[12.5px] font-semibold text-soft md:hidden">Sort
            <Select className="field" aria-label="Sort players" value={sort} onChange={e => setSort(e.target.value as SortKey)}>
              <option value="mean">Sim mean</option><option value="over">Over chance</option><option value="name">Name</option>
            </Select>
          </label>
        </div>
      </div>
      <div className="md:hidden" data-testid="prop-cards">
        {players.map(p => {
          const pm = p.stats[mk.stat]!, line = lineOf(p), o = ouAt(pm, line, mk.stat), b = baseOf(p), bo = b ? ouAt(b, line, mk.stat) : b
          const isOpen = open === key(p)
          const side = o.over >= o.under ? 'Over' : 'Under'
          return (
            <div key={p.id} className="border-b border-white/[.06] last:border-b-0" data-testid="prop-card">
              <button className="flex min-h-[60px] w-full items-center gap-3 px-3 py-2.5 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key(p))}>
                <span className="h-3 w-3 shrink-0 rounded-full border border-line" style={{ background: colorOf(p) }} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2"><span className="truncate text-[16.5px] font-bold leading-tight">{p.name}</span>{p.status && <span className="chip !text-brand">{p.status}</span>}</span>
                  <span className="mt-0.5 block text-[12.5px] text-mute">{abbr(p)} {p.number != null && DEF.has(p.pos) ? `#${p.number} ` : ''}{p.pos} · sim mean <b className="num text-bone">{pmfMean(pm).toFixed(1)}</b><Was now={pmfMean(pm)} was={b ? pmfMean(b) : b} /></span>
                </span>
                <span className="display-sm w-6 shrink-0 text-center text-[16px] text-mute" aria-hidden>{isOpen ? '▴' : '▾'}</span>
              </button>
              <div className="grid grid-cols-2 gap-2 px-3 pb-2">
                {[{ side: 'Over', p: o.over }, { side: 'Under', p: o.under }].map(x => (
                  <div key={x.side} className={`rounded-[10px] px-3 py-2 ${side === x.side ? 'bg-brand/10 shadow-[inset_0_0_0_1px_rgba(0,144,232,.55)]' : 'bg-white/[.04]'}`}>
                    <div className="label !text-[12px]">{x.side}</div>
                    <div className="flex items-baseline justify-between"><span className="display-num num text-[26px] leading-none">{pctText(x.p)}</span><span className="num text-[12.5px] text-mute">{fairPush(x.p, o.push)}</span></div>
                    {x.side === 'Over' && bo && <Was pct now={x.p} was={bo.over} />}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-[52px_1fr_52px] items-center gap-2 px-3 pb-2">
                <button className="btn !px-0 text-[22px]" aria-label="Lower line" onClick={() => setLine(p, line - step)}>−</button>
                <div className="text-center leading-tight"><span className="label !text-[12px]">{mk.short} line </span><span className={`display-num num text-[26px] ${line !== baseLine(p) ? 'text-brand' : ''}`}>{line}</span></div>
                <button className="btn !px-0 text-[22px]" aria-label="Raise line" onClick={() => setLine(p, line + step)}>+</button>
              </div>
              {showHist && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 pb-3 text-[12.5px]">
                  {[5, 10].map(n => <RateChip key={n} label={`L${n}`} h={hit(p.id, line, n)} />)}
                  <RateChip label={`H2H ${oppOf(p)}`} h={hit(p.id, line, null, oppOf(p))} />
                </div>
              )}
              {isOpen && (phone ? <Sheet open onClose={() => setOpen(null)} title={`${p.name} · ${mk.label}`}><div className="pb-2" data-testid="prop-sheet"><Detail p={p} mk={mk} line={line} color={colorOf(p)} /></div></Sheet> : <div className="border-t border-white/[.06]"><Detail p={p} mk={mk} line={line} color={colorOf(p)} /></div>)}
            </div>
          )
        })}
        {!players.length && <Empty>No players match.</Empty>}
      </div>
      <div className="hidden overflow-x-auto md:block">
        <table className="tbl" data-testid="prop-table">
          <thead><tr>{th('name', 'Player')}<th>Pos</th>{th('mean', 'Sim mean')}<th>Line</th>{th('over', 'Over')}<th>Under</th>{showHist && <><th title="How many of the player's last 5 games cleared this line. Box scores, not the sim.">L5 hit</th><th title="How many of the player's last 10 games cleared this line. Box scores, not the sim.">L10 hit</th><th title="Every logged game against this opponent. Box scores, not the sim.">H2H hit</th></>}<th>80% range</th><th /></tr></thead>
          <tbody>
            {players.map(p => {
              const pm = p.stats[mk.stat]!, line = lineOf(p), o = ouAt(pm, line, mk.stat), b = baseOf(p), bo = b ? ouAt(b, line, mk.stat) : b
              const side = o.over >= o.under ? 'Over' : 'Under'
              const isOpen = open === key(p)
              return (
                <Fragment key={p.id}>
                  <tr className="cursor-pointer" onClick={() => setOpen(isOpen ? null : key(p))}>
                    <td className="font-semibold"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full border border-line" style={{ background: colorOf(p) }} />{p.name} <span className="text-[11px] text-mute">{abbr(p)}{p.number != null && DEF.has(p.pos) ? ` #${p.number}` : ''}</span>{p.status && <span className="ml-1 text-[10.5px] text-brand">{p.status}</span>}{p.generic && <span className="ml-1 text-[10.5px] text-mute">generic</span>}</td>
                    <td className="text-mute">{p.pos}</td>
                    <td className="num font-bold">{pmfMean(pm).toFixed(1)}<Was now={pmfMean(pm)} was={b ? pmfMean(b) : b} /></td>
                    <td onClick={e => e.stopPropagation()}>
                      <span className="inline-flex items-center gap-1">
                        <button className="btn !px-1.5 !py-0 !shadow-none" aria-label="Lower line" onClick={() => setLine(p, line - step)}>−</button>
                        <span className={`num w-10 text-center font-extrabold ${line !== baseLine(p) ? 'text-brand' : ''}`}>{line}</span>
                        <button className="btn !px-1.5 !py-0 !shadow-none" aria-label="Raise line" onClick={() => setLine(p, line + step)}>+</button>
                      </span>
                    </td>
                    <td><Prob p={o.over} strong={side === 'Over'} />{bo && <Was pct now={o.over} was={bo.over} />}</td>
                    <td><Prob p={o.under} strong={side === 'Under'} /></td>
                    {showHist && <>{[5, 10].map(n => <td key={n} className="num"><RateChip h={hit(p.id, line, n)} /></td>)}<td className="num"><RateChip h={hit(p.id, line, null, oppOf(p))} /></td></>}
                    <td className="num text-[12px] text-mute">{pmfQuantile(pm, 0.1)} to {pmfQuantile(pm, 0.9)} · sd {pmfSd(pm).toFixed(1)}</td>
                    <td className="text-mute">{isOpen ? '▴' : '▾'}</td>
                  </tr>
                  {isOpen && <tr><td colSpan={8 + extra} className="!bg-ink-950 !p-0 !text-left"><div className="w-0 min-w-full whitespace-normal"><Detail p={p} mk={mk} line={line} color={colorOf(p)} /></div></td></tr>}
                </Fragment>
              )
            })}
            {!players.length && <tr><td colSpan={8 + extra}><Empty>No players match.</Empty></td></tr>}
          </tbody>
        </table>
      </div>
      <Note>{mk.note ? `${mk.note} ` : ''}Fair odds are the no vig American price for the sim probability. On a whole number line a push returns the stake, so it is in neither side's chance and the fair price is for decided bets. Lines start near the sim median because player prop lines are not published; use the − and + buttons to try your book's line. {game.homeSim.qb.generic || game.awaySim.qb.generic ? 'A quarterback without charted history uses league average splits.' : ''}</Note>
    </Section>
  )
}

function Tds({ game, sim }: { game: NflSlateGame; sim: NflSummary }) {
  const mk = PROP_MARKETS.find(m => m.id === 'tds')!
  const [team, setTeam] = useState<'all' | '0' | '1'>('all')
  const players = marketPlayers(sim, mk).filter(p => team === 'all' || String(p.team) === team).sort((a, b) => pmfMean(b.stats.tds!) - pmfMean(a.stats.tds!))
  const abbr = (p: NflPlayerSummary) => (p.team === 0 ? game.home.abbr : game.away.abbr)
  return (
    <Section title="Anytime TD and 2+" aside={<span>{players.length} players · rushing plus receiving</span>}>
      <div className="border-b border-line px-3 py-3 sm:px-4"><Pills<'all' | '0' | '1'> label="Team" value={team} onChange={setTeam} options={[{ id: 'all', label: 'Both teams' }, { id: '0', label: game.home.abbr }, { id: '1', label: game.away.abbr }]} /></div>
      <div className="overflow-x-auto">
        <table className="tbl tbl-stack" data-key-label="Anytime TD" data-testid="td-table">
          <thead><tr><th>Player</th><th>Anytime TD</th><th>2+ TDs</th><th>3+</th><th>Exp TDs</th></tr></thead>
          <tbody>
            {players.map(p => { const a = tdAtLeast(p, 1), b = tdAtLeast(p, 2), c = tdAtLeast(p, 3); return (
              <tr key={p.id}><td className="!whitespace-normal font-semibold"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full border border-line" style={{ background: tcolor(p.team === 0 ? game.home : game.away) }} />{p.name} <span className="text-[11px] text-mute">{abbr(p)} {p.pos}</span>{p.status && <span className="ml-1 text-[10.5px] text-brand">{p.status}</span>}</td><td><Prob p={a} strong /></td><td><Prob p={b} /></td><td className="num text-mute">{pctText(c)}</td><td className="num text-mute">{pmfMean(p.stats.tds!).toFixed(2)}</td></tr>
            ) })}
            {!players.length && <tr><td colSpan={5}><Empty>No players match.</Empty></td></tr>}
          </tbody>
        </table>
      </div>
      <Note>{mk.note}</Note>
    </Section>
  )
}

function Detail({ p, mk, line, color }: { p: NflPlayerSummary; mk: (typeof PROP_MARKETS)[number]; line: number; color: string }) {
  const pm = p.stats[mk.stat]!
  const rows = ladder(pm, line, mk.step >= 5 ? mk.step : 1, 7, mk.stat)
  return (
    <div className="grid gap-4 px-3 py-3 lg:grid-cols-2">
      <PmfHist pmf={pm} line={line} color={color} height={150} />
      <table className="tbl">
        <thead><tr><th>Line</th><th>Over</th><th>Fair</th><th>Under</th><th>Fair</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.line} className={r.line === line ? 'bg-ink-800' : ''}><td className="num font-bold">{r.line}</td><td className="num text-good">{pctText(r.over)}</td><td className="num text-mute">{fairPush(r.over, r.push)}</td><td className="num text-bad">{pctText(r.under)}</td><td className="num text-mute">{fairPush(r.under, r.push)}</td></tr>)}</tbody>
      </table>
    </div>
  )
}
