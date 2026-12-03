import { lp } from '../league'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../store'
import { Empty, Note, Pills, Section, Spinner } from '../ui'
import { InjuryChip } from '../components/Availability'
import { evalLine, fair, pctText, defaultLine } from '../markets'
import { marketHitLabel } from '../odds/edges'
import { lineSrcLabel, realFor, useRealLines } from '../odds/realOdds'
import { BookBoard } from '../components/analyzer/BookBoard'
import { blendWithHistory } from '../sim/calibration'
import { playerAvail, sittingIds } from '../lib/avail'
import { pmfMean } from '../sim/pmf'
import { leagueTeams, teamByAbbr } from '../data/nbaTeams'
import { fetchLivePlayer, mergeRows, type ResearchData } from './data'
import { GameBars, HitRow, Sparkline, TrendLine, C_OVER, C_UNDER } from './charts'
import { buildSchedule, hitRate, mean, opponentDefense, splitsTable, streakAt, teammateSplit, valuesOf, windowsFor, type MateSplit } from './hit'
import { RESEARCH_STATS, suggestLine, usageProxy, type ResearchStat } from './stats'
import type { GameRow, ResearchPlayer } from './types'
import { overSentence, rangeOptions, rangeRows, rangeShort, type RangeId } from './range'
import { Select } from '../components/Sheet'
import { ShareButton } from '../components/ShareButton'
import { isCbb } from '../league'
import LineEditor, { EvText } from './LineEditor'
import { evAt, userLineKey, useUserLine } from './userLine'
import { oppDefenseZ, propsPredict, restBefore, ymdET } from '../propsModel/model'
import { buildPropSplits, defenseBuckets } from './propSplits'
import { espnHeadshot } from '../components/analyzer/types'
import { teamLogo } from '../logos'
import { PropSheet, seasonWindowLabel, type WindowTab } from './PropShell'
import { CONF_LABEL } from '../propsModel/model'
import { hoopsCtxIndex } from '../propsModel/sources'
import { ctxNotes } from '../propsModel/ctxIndex'
import { useLiveGames } from '../props/useLive'
import LiveBar, { liveRead } from '../props/LiveBar'
import SlipButton from '../props/SlipButton'
import { legHist } from '../props/slip'

export interface ResearchView { stat: ResearchStat; line: number | null; opp: string | null; mate: string | null }
export type ViewPatch = Partial<{ stat: ResearchStat; line: number | null; opp: string | null; mate: string | null }>

const seasonGuess = () => { const d = new Date(); return d.getMonth() >= 8 ? d.getFullYear() + 1 : d.getFullYear() }
const fmtV = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
const seasonLabel = (y: number) => `${y - 1}-${String(y).slice(2)}`

type LiveState = { id: string; status: 'loading' | 'ok' | 'error'; rows?: GameRow[]; name?: string; pos?: string; number?: number; fromCache?: boolean; msg?: string }

/** Baked rows first (instant), then one live ESPN request that adds newer games, or builds the whole history for a player who is not baked. */
export function usePlayerLog(id: string, data: ResearchData | null) {
  const baked = data?.byId.get(id)
  const cur = data?.curSeason ?? seasonGuess()
  const [live, setLive] = useState<LiveState>({ id, status: 'loading' })
  const hasBaked = !!baked
  useEffect(() => {
    let dead = false
    setLive({ id, status: 'loading' })
    fetchLivePlayer(id, cur, hasBaked ? 'current' : 'full')
      .then(p => { if (!dead) setLive({ id, status: 'ok', rows: p.rows, name: p.name, pos: p.pos, number: p.number, fromCache: p.fromCache }) })
      .catch(e => { if (!dead) setLive({ id, status: 'error', msg: e instanceof Error ? e.message : String(e) }) })
    return () => { dead = true }
  }, [id, cur, hasBaked])
  const lv = live.id === id ? live : { id, status: 'loading' as const }
  const player = useMemo<ResearchPlayer | null>(() => {
    if (baked) return lv.status === 'ok' && lv.rows ? { ...baked, rows: mergeRows(baked.rows, lv.rows.filter(r => r.season === cur)), team: lv.rows.length ? lv.rows[lv.rows.length - 1].team || baked.team : baked.team } : baked
    if (lv.status === 'ok' && lv.rows?.length) return { id, name: lv.name ?? `Player ${id}`, team: lv.rows[lv.rows.length - 1].team, pos: lv.pos ?? '', number: lv.number, rows: lv.rows }
    return null
  }, [baked, lv, cur, id])
  return { player, live: lv, baked: !!baked, cur }
}

export default function PlayerResearch({ playerId, data, view, onView, compact = false, gameId }: { playerId: string; data: ResearchData | null; view: ResearchView; onView(p: ViewPatch): void; compact?: boolean; gameId?: string }) {
  const s = useStore()
  const { player, live, baked, cur } = usePlayerLog(playerId, data)
  const { stat } = view
  const [range, setRange] = useState<RangeId | 'last'>('l10')
  const [side, setSide] = useState<'over' | 'under'>('over')

  const team = player?.team
  const real = useRealLines(isCbb() ? 'cbb' : 'nba')
  const game = useMemo(() => {
    if (gameId) return s.allGames.find(g => g.id === gameId)
    if (!team) return undefined
    return s.games.filter(g => g.homeId === team || g.awayId === team).sort((a, b) => a.tipoff.localeCompare(b.tipoff))[0]
  }, [s.games, s.allGames, gameId, team])
  const nextOpp = game && team ? (game.homeId === team ? game.awayId : game.homeId) : undefined
  const opp = view.opp ?? nextOpp ?? undefined

  const schedule = useMemo(() => data?.schedule ?? (player ? buildSchedule([player]) : null), [data, player])
  const rows = player?.rows ?? []

  // Teammates and the with or without split
  const mates = useMemo(() => (data && player ? data.players.filter(p => p.team === player.team && p.id !== player.id && p.rows.length > 0) : []), [data, player])
  const splits = useMemo(() => {
    const m = new Map<string, MateSplit>()
    if (player && schedule) for (const t of mates) m.set(t.id, teammateSplit(player, t, schedule))
    return m
  }, [player, mates, schedule])
  const defaultMate = useMemo(() => {
    if (!player) return null
    const outIds = sittingIds(s.baseTeamById(player.team), s.overrides)
    const avgMin = (p: ResearchPlayer) => mean(p.rows.slice(-10).map(r => r.min))
    const usable = mates.filter(t => (splits.get(t.id)?.without.length ?? 0) >= 2 && (splits.get(t.id)?.with.length ?? 0) >= 2)
    const pick = (list: ResearchPlayer[]) => [...list].sort((a, b) => avgMin(b) - avgMin(a))[0]
    return (pick(usable.filter(t => outIds.has(t.id))) ?? pick(usable))?.id ?? null
  }, [player, mates, splits, s])
  const mateId = view.mate === 'none' ? null : view.mate ?? defaultMate
  const mate = mateId ? mates.find(t => t.id === mateId) : undefined
  const mateSplit = mate ? splits.get(mate.id) : undefined

  // Sim
  const sp = game ? s.sims[game.id]?.summary.players.find(p => p.id === playerId) : undefined
  const simN = game ? s.sims[game.id]?.summary.n : undefined
  const pmf = sp?.stats[stat.sim]
  const l10Vals = valuesOf(rows.slice(-10), stat)
  const rl = game ? realFor(real, game.id, playerId, stat.id) : undefined
  const baseLine = rl?.line ?? (pmf ? defaultLine(pmf) : suggestLine(l10Vals))
  const lineSrc = rl ? 'real' : pmf ? 'sim' : 'avg'
  const ul = useUserLine(userLineKey(isCbb() ? 'CBB' : 'NBA', playerId, stat.id), baseLine, view.line)
  const line = ul.line
  const setLine = (v: number) => { ul.setLine(v); onView({ line: Math.max(0, Math.round(v * 10) / 10) }) }
  const resetLine = () => { ul.reset(); onView({ line: null }) }
  const ev = pmf ? evalLine(pmf, line, stat.sim) : null

  const wins = useMemo(() => windowsFor(rows, { curSeason: cur, opp, mate: mate && mateSplit ? { name: mate.name.split(' ').slice(-1)[0], split: mateSplit } : undefined }), [rows, cur, opp, mate, mateSplit])
  const compactIds = ['l5', 'l10', 'l20', 'season', 'opp', 'home', 'away']
  const shown = compact ? wins.filter(w => compactIds.includes(w.id)) : wins
  const w5 = wins.find(w => w.id === 'l5')!, w10 = wins.find(w => w.id === 'l10')!, wSeason = wins.find(w => w.id === 'season')!
  const h5 = hitRate(valuesOf(w5.rows, stat), line), h10 = hitRate(valuesOf(w10.rows, stat), line), hSeason = hitRate(valuesOf(wSeason.rows, stat), line)
  const evOver = ev ? blendWithHistory(ev.over, h10.over, h10.n) : null
  const evUnder = ev && evOver !== null ? Math.max(0, 1 - ev.push - evOver) : null
  const evShown = ev && evOver !== null && evUnder !== null ? (evOver >= evUnder ? { ...ev, side: 'Over' as const, p: evOver, over: evOver, under: evUnder } : { ...ev, side: 'Under' as const, p: evUnder, over: evOver, under: evUnder }) : ev

  const chartRows = useMemo(() => range === 'last' ? rows.filter(r => r.season === cur - 1) : rangeRows(rows, range, { cur, opp, allCap: 82 }), [rows, range, cur, opp])
  const chartVals = valuesOf(chartRows, stat)
  const h2hRows = useMemo(() => rangeRows(rows, 'h2h', { cur, opp }), [rows, cur, opp])
  const hH2h = hitRate(valuesOf(h2hRows, stat), line)
  const split = useMemo(() => (compact ? [] : splitsTable(rows, stat, line, schedule)), [compact, rows, stat, line, schedule])
  const defense = useMemo(() => (data && !compact ? opponentDefense(data.players, stat) : null), [data, compact, stat])
  const oppDef = defense?.rows.find(r => r.team === opp)
  const cx = data ? hoopsCtxIndex(data, isCbb() ? 'CBB' : 'NBA') : null
  const outIds = team ? sittingIds(s.baseTeamById(team), s.overrides) : new Set<string>()
  const ctxOpp = opp ?? ''
  const propsCtx = cx && ctxOpp && game ? cx.ctx(playerId, stat.id, ctxOpp, outIds) : undefined
  const propsPred = propsPredict({
    ctx: propsCtx,
    league: isCbb() ? 'CBB' : 'NBA',
    market: stat.id,
    line,
    home: !!(game && team && game.homeId === team),
    opp: opp ?? '',
    prior: rows.map(r => ({ value: stat.value(r), home: r.home, opp: r.opp, date: r.date, min: r.min, season: r.season })),
    restDays: game ? restBefore(ymdET(Date.parse(game.tipoff)), (data?.players.filter(pl => pl.team === team).flatMap(pl => pl.rows.map(r => r.date)) ?? rows.map(r => r.date))) : null,
    oppZ: (opp && data) ? oppDefenseZ(data.players.flatMap(pl => pl.rows.filter(r => r.min > 0).map(r => ({ opp: r.opp, value: stat.value(r) }))), opp) : 0,
    curSeason: cur,
  })

  const liveGames = useLiveGames(isCbb() ? 'cbb' : 'nba', useMemo(() => (game ? [{ id: game.id, ms: Date.parse(game.tipoff) }] : []), [game]))
  const lv = game ? liveRead(liveGames.get(game.id), playerId, stat.id, true) : null

  if (!player) {
    return live.status === 'loading'
      ? <div className="panel flex items-center gap-3 p-6 text-soft" data-testid="research-loading"><Spinner />Loading game log</div>
      : <div className="panel p-6" data-testid="research-error"><div className="display-sm text-[18px] text-bad">No game log for this player</div><p className="mt-2 text-[13px] text-soft">No games came back for player {playerId}{live.msg ? ` (${live.msg})` : ''}. Pick a player from the list or try again in a minute.</p></div>
  }
  const tm = teamByAbbr(player.team)
  const injury = s.baseTeamById(player.team)?.injuries?.find(i => i.id === playerId)
  const avail = playerAvail(s.baseTeamById(player.team), playerId, s.overrides[playerId])
  const latest = rows[rows.length - 1]
  const upd = (d: number) => `${Math.floor((d % 10000) / 100)}/${d % 100}`

  const headshot = espnHeadshot(isCbb() ? 'mens-college-basketball' : 'nba', playerId, 200, 146)
  const logo = teamLogo(player.team, isCbb() ? 'cbb' : 'nba')
  const simSideP = ev ? (side === 'over' ? (evOver ?? ev.over) : (evUnder ?? ev.under)) : null
  const w20 = wins.find(w => w.id === 'l20')
  const h20 = w20 ? hitRate(valuesOf(w20.rows, stat), line) : { n: 0, over: 0, under: 0, push: 0, overPct: 0, underPct: 0, avg: 0 }
  const wLast = wins.find(w => w.id === 'last')
  const hLast = wLast ? hitRate(valuesOf(wLast.rows, stat), line) : { n: 0, over: 0, under: 0, push: 0, overPct: 0, underPct: 0, avg: 0 }
  const thisLab = seasonWindowLabel(cur, 'hoops')
  const lastLab = seasonWindowLabel(cur - 1, 'hoops')
  const sheetWins: WindowTab[] = [
    { id: 'h2h', label: 'H2H', hit: hH2h },
    { id: 'l5', label: 'L5', hit: h5 },
    { id: 'l10', label: 'L10', hit: h10 },
    { id: 'l20', label: 'L20', hit: h20 },
    { id: 'season', label: thisLab, hit: hSeason },
    { id: 'last', label: lastLab, hit: hLast },
  ]
  const bars = chartRows.map(r => ({ id: String(r.eventId), v: stat.value(r), opp: r.opp, home: r.home, sub: upd(r.date) }))
  const support = [
    { k: 'MIN', values: chartRows.map(r => r.min) },
    { k: 'FGA', values: chartRows.map(r => r.fga) },
    { k: '3PTM', values: chartRows.map(r => r.tpm) },
    { k: 'FTA', values: chartRows.map(r => r.fta) },
  ]
  const defB = data ? defenseBuckets(data.players.flatMap(pl => pl.rows.filter(r => r.min > 0).map(r => ({ opp: r.opp, value: stat.value(r) })))) : null
  const propSplits = buildPropSplits(
    rows.map(r => ({ value: stat.value(r), home: r.home, opp: r.opp, date: r.date, season: r.season })),
    {
      line, side, opp: nextOpp ?? undefined, home: (game && team) ? game.homeId === team : undefined,
      restDays: game ? restBefore(ymdET(Date.parse(game.tipoff)), (data?.players.filter(pl => pl.team === team).flatMap(pl => pl.rows.map(r => r.date)) ?? rows.map(r => r.date))) : null,
      curSeason: cur,
      teamDates: data?.players.filter(pl => pl.team === team).flatMap(pl => pl.rows.map(r => r.date)) ?? rows.map(r => r.date),
      defBuckets: defB,
    },
  )
  const insights = (
    <div className="space-y-3">
      {propsPred.ok ? (
        <div>
          <div className="text-[12px] font-semibold text-mute">Props model</div>
          <div className="mt-0.5 text-[15px] font-extrabold" data-testid="props-conf">{CONF_LABEL[propsPred.confidence]}</div>
          <div className="mt-1 text-[13px] leading-snug text-soft" data-testid="props-drivers">{propsPred.drivers.map(d => d.label).join(' · ') || 'History only, no extra drivers.'}</div>
        </div>
      ) : <div className="text-mute">{propsPred.ok === false ? 'Needs at least 5 logged games.' : 'No props model for this market.'}</div>}
      <div>
        <div className="text-[12px] font-semibold text-mute">Off the Bench sim</div>
        {simSideP !== null ? (
          <div className="mt-1 text-[13px] text-soft">
            {pctText(simSideP, 0)} {side} {fmtV(line)}
            {pmf ? ` · mean ${pmfMean(pmf).toFixed(1)}` : ''}
            {simN ? ` · ${simN.toLocaleString()} games` : ''}
          </div>
        ) : <div className="mt-1 text-[13px] text-mute">{!game ? 'Not on the current slate, so there is no sim.' : (s.phase === 'sim' || s.phase === 'init') ? 'Sim is running for the next game.' : 'No sim for this player in the next game.'}</div>}
      </div>
      {game && team && <p className="text-[12.5px] text-soft">Next game {game.homeId === team ? 'vs' : '@'} {nextOpp} · {new Date(game.tipoff).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}.</p>}
      {!rl && <p className="text-[12px] text-mute">No posted sportsbook line, starting line is the Off the Bench (OTB) line.</p>}
    </div>
  )
  const filter = !compact ? (
    <div className="space-y-3 p-3">
      <label className="block text-[12.5px] font-semibold text-soft">Opponent
        <Select className="field mt-1 block w-full" value={view.opp ?? ''} onChange={e => onView({ opp: e.target.value || null })} aria-label="Opponent">
          <option value="">{nextOpp ? `Next game (${nextOpp})` : 'None'}</option>
          {leagueTeams().filter(t => t.abbr !== player.team).map(t => <option key={t.abbr} value={t.abbr}>{t.abbr} {t.nick}</option>)}
        </Select>
      </label>
      {mates.length > 0 && (
        <label className="block text-[12.5px] font-semibold text-soft">Teammate split
          <Select className="field mt-1 block w-full" aria-label="Teammate" value={mateId ?? 'none'} onChange={e => onView({ mate: e.target.value })}>
            <option value="none">None</option>
            {mates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </label>
      )}
    </div>
  ) : undefined

  const splitsNode = !compact && split.length ? (
    <div className="overflow-x-auto">
      <table className="tbl tbl-stack" data-testid="splits-table">
        <thead><tr><th>Split</th><th>Games</th><th>Avg {stat.label}</th><th>Avg min</th><th>Over</th><th>Under</th></tr></thead>
        <tbody>
          {split.map(g => (
            <Fragment key={g.group}>
              <tr><td colSpan={6} className="!bg-ink-850 !py-1 !text-left"><span className="label">{g.group}</span></td></tr>
              {g.rows.map(r => (
                <tr key={r.id}>
                  <td className="font-semibold">{r.label}</td><td className="num">{r.games}</td><td className="num font-bold">{r.games ? r.avg.toFixed(1) : 'n/a'}</td><td className="num text-soft">{r.games ? r.avgMin.toFixed(0) : 'n/a'}</td>
                  <td className="num">{r.games ? `${Math.round(r.hit.overPct * 100)}%` : 'n/a'}</td>
                  <td className="num">{r.games ? `${Math.round(r.hit.underPct * 100)}%` : 'n/a'}</td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
      {mate && mateSplit && <div className="mt-2 text-[12.5px] text-soft">With {mate.name.split(' ').slice(-1)[0]}: {mateSplit.with.length} games. Without: {mateSplit.without.length}.</div>}
    </div>
  ) : <div className="text-[13px] text-mute">No splits for this sample.</div>

  const trendsNode = !compact ? (
    <div className="grid gap-3" data-testid="trend-panels">
      <div>
        <div className="text-[12px] font-semibold text-mute">{stat.label} trend</div>
        <div className="p-1"><TrendLine rows={rows.slice(-30)} value={stat.value} line={line} label={`${stat.name}, last 30 games with a 5 game average`} /></div>
      </div>
      <div>
        <div className="text-[12px] font-semibold text-mute">Minutes trend</div>
        <div className="p-1"><TrendLine rows={rows.slice(-30)} value={r => r.min} color="#34d982" unit=" min" label="Minutes per game with a 5 game average" /></div>
      </div>
      <div>
        <div className="text-[12px] font-semibold text-mute">Usage trend</div>
        <div className="p-1"><TrendLine rows={rows.slice(-30)} value={usageProxy} color="#ffc233" label="Usage proxy per 36 minutes with a 5 game average" /></div>
      </div>
    </div>
  ) : undefined

  const logNode = (
    <div className="max-h-[380px] overflow-y-auto">
      <table className="tbl">
        <thead><tr><th>Date</th><th>Opp</th><th>{stat.label}</th><th>Min</th><th /></tr></thead>
        <tbody>{[...rows].reverse().slice(0, 30).map(r => { const v = stat.value(r); return <tr key={r.eventId}><td className="num text-mute">{upd(r.date)}</td><td>{r.home ? 'vs' : '@'} {r.opp}</td><td className="num font-bold">{fmtV(v)}</td><td className="num text-soft">{Math.round(r.min)}</td><td><span className={`chip !px-1.5 ${v > line ? '!text-good' : v < line ? '!text-bad' : ''}`}>{v > line ? 'over' : v < line ? 'under' : 'push'}</span></td></tr> })}</tbody>
      </table>
    </div>
  )

  const share = !compact ? (
    <ShareButton className="mt-1" name={`otb-prop-${player.name}-${stat.label}`.toLowerCase().replace(/[^a-z0-9]+/g, '-')} label="Share prop" card={() => ({
      kind: 'prop', kicker: `${isCbb() ? 'CBB' : 'NBA'} · Prop pick${nextOpp ? ` · ${game?.homeId === team ? 'vs' : '@'} ${nextOpp}` : ''}`, title: player.name,
      photo: headshot.replace('w=200&h=146', 'w=350&h=254'),
      headline: `${(side === 'over' ? 'OVER' : 'UNDER')} ${line} ${stat.label}`,
      lines: [
        propsPred.ok ? `Props model ${pctText(side === 'over' ? propsPred.pOver : propsPred.pUnder, 0)} ${side} · ${propsPred.confidence} lean` : 'Props model needs more games',
        simSideP !== null ? `Sim ${pctText(simSideP, 0)} ${side}` : 'No sim for the next game yet',
        `Hit rate L5 ${h5.over}/${h5.n} · L10 ${h10.over}/${h10.n} · season ${hSeason.over}/${hSeason.n}`,
      ],
      foot: 'Model estimate, not betting advice',
    })} />
  ) : undefined

  return (
    <PropSheet
      variant={compact ? 'panel' : 'sheet'}
      testId={compact ? 'research-panel' : 'research-player'}
      closeTo={compact ? undefined : lp(`/research?stat=${stat.id}`)}
      matchupTo={game ? lp(`/game/${game.id}/players`) : undefined}
      name={player.name}
      pos={player.pos}
      team={player.team}
      teamColor={tm?.color ?? '#3d3d3b'}
      headshot={headshot}
      logo={logo}
      status={avail.sits ? avail.label : undefined}
      injury={injury ? <InjuryChip report={injury} /> : undefined}
      marketName={stat.name}
      markets={RESEARCH_STATS.map(k => ({ id: k.id, label: k.label }))}
      marketId={stat.id}
      onMarket={id => { const k = RESEARCH_STATS.find(s => s.id === id); if (k) onView({ stat: k, line: null }) }}
      windows={sheetWins}
      windowId={range}
      onWindow={id => setRange(id as typeof range)}
      filter={filter}
      side={side}
      onSide={setSide}
      line={line}
      odds={ul.odds}
      oddsSet={ul.oddsSet}
      step={stat.step <= 1 ? 0.5 : stat.step}
      onLine={setLine}
      onOdds={ul.setOdds}
      custom={ul.custom}
      onResetLine={resetLine}
      srcLabel={[lineSrcLabel(lineSrc, rl), marketHitLabel(rl?.books, line, stat.id, side)].filter(Boolean).join(' · ')}
      showEv={ul.custom}
      pred={propsPred}
      sim={{ p: simSideP, push: ev?.push ?? 0, mean: pmf ? pmfMean(pmf) : undefined, n: simN, note: !game ? 'Not on the current slate' : (s.phase === 'sim' || s.phase === 'init') ? 'Sim is running' : 'No sim' }}
      bars={bars}
      support={support}
      splits={propSplits}
      live={lv ? <LiveBar r={lv} line={line} side={side} label={stat.label} size="md" /> : undefined}
      bookBoard={rl ? <BookBoard real={rl} line={line} /> : undefined}
      dockExtra={<SlipButton leg={game && !avail.sits && (propsPred.ok || simSideP != null) ? () => ({
        sport: isCbb() ? 'cbb' : 'nba', gameId: game.id, tip: Date.parse(game.tipoff), pid: playerId, name: player.name, team: player.team, opp: opp ?? '', home: game.homeId === player.team,
        m: stat.id, ml: stat.label, line, side, p: propsPred.ok ? (side === 'over' ? propsPred.pOver : propsPred.pUnder) : simSideP!, src: propsPred.ok ? 'props' : 'sim',
        headshot, color: tm?.color, hist: legHist(rows.map(r => ({ key: String(r.eventId), v: stat.value(r) })), line, side),
      }) : null} />}
      mates={cx ? cx.mateRows(playerId, stat.id, line, side, outIds, id => { const a = playerAvail(s.baseTeamById(player.team), id, s.overrides[id]); return a.level === 'active' ? undefined : a.label }) : undefined}
      notes={cx && ctxOpp ? ctxNotes(cx.ctx(playerId, stat.id, ctxOpp, new Set()), ctxOpp, stat.label, cx.allowInfo(stat.id, ctxOpp).n, cx.paceInfo(ctxOpp).n, true) : undefined}
      insights={insights}
      extras={[
        ...(!compact && splitsNode ? [{ id: 'splits', label: 'Splits', node: splitsNode }] : []),
        ...(!compact && trendsNode ? [{ id: 'trends', label: 'Trends', node: trendsNode }] : []),
        { id: 'gamelog', label: 'Game log', node: logNode },
      ]}
      banner={avail.sits && game ? <div data-testid="sits-note" className="rounded-[10px] border border-bad/30 bg-bad/10 px-3 py-2 text-[12.5px] text-soft">{avail.source === 'override' ? 'You marked him out' : 'Not in the sim lineup for the next game'}, so no projection is offered. His history below stays open.</div> : undefined}
      share={share}
      footerNote={<>Data: athlete game logs, regular season only, games the player played{latest ? `, latest ${upd(latest.date)}` : ''}. {baked ? 'Baked daily into this site' : 'Read live'}{live.status === 'ok' ? (baked ? ', plus a live check' : '') + (live.fromCache ? ' (remembered in this browser for up to 30 minutes).' : '.') : live.status === 'loading' ? ', live check running.' : `, live check unavailable${live.msg ? ` (${live.msg})` : ''}, so recent games may be missing.`} {compact && <> <Link className="tap text-brand underline" to={lp(`/research/${playerId}?stat=${stat.id}&line=${line}`)}>Open full research</Link></>}</>}
    />
  )
}
