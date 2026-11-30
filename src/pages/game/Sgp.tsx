import { useMemo, useState } from 'react'
import type { GameCtx } from '../gameCtx'
import { fair, legLabel, parlay, pctText, STAT_SHORT, gridStats, defaultLine, type Leg } from '../../markets'
import { pmfMean } from '../../sim/pmf'
import type { PlayerStatId } from '../../sim/summary'
import { Empty, Note, Section } from '../../ui'
import { americanToDecimal } from '../../lib/odds'
import { decimalToAmerican } from '../../lib/ev'
import { parlayEv, parlayFairDecimal } from '../../markets/settle'
import { Select } from '../../components/Sheet'

type Kind = Leg['kind']
const KINDS: { id: Kind; label: string }[] = [
  { id: 'player', label: 'Player prop' }, { id: 'ml', label: 'Moneyline' }, { id: 'spread', label: 'Spread' }, { id: 'total', label: 'Game total' }, { id: 'teamTotal', label: 'Team total' },
]

/** Fair price for the full ticket with a pushed ticket counted as a refund (src/markets/settle.ts) */
function fairText(r: { joint: number; loss: number }): string {
  const a = decimalToAmerican(parlayFairDecimal(r))
  return Number.isFinite(a) ? (a > 0 ? `+${a}` : `${a}`) : 'n/a'
}

export default function Sgp({ ctx }: { ctx: GameCtx }) {
  const { sim, summary, who, home, away, game } = ctx
  const [legs, setLegs] = useState<Leg[]>([])
  const [kind, setKind] = useState<Kind>('player')
  const [pid, setPid] = useState('')
  const [stat, setStat] = useState<PlayerStatId>('PTS')
  const [side, setSide] = useState<'Over' | 'Under'>('Over')
  const [team, setTeam] = useState<0 | 1>(0)
  const [line, setLine] = useState('')
  const [offered, setOffered] = useState('')
  const players = useMemo(() => summary?.players.map(p => ({ id: p.id, mean: pmfMean(p.stats.PTS), name: who.get(p.id)?.name ?? p.id, abbr: who.get(p.id)?.abbr ?? '' })).filter(p => p.mean > 1).sort((a, b) => b.mean - a.mean) ?? [], [summary, who])
  const abbr: [string, string] = [home?.abbr ?? '', away?.abbr ?? '']
  const name = (id: string) => who.get(id)?.name ?? id
  const res = useMemo(() => (sim && legs.length ? parlay(sim, legs) : null), [sim, legs])
  if (!sim || !summary || !game || !home || !away) return null
  const curPid = pid || players[0]?.id || ''
  const suggest = (): number => {
    if (kind === 'player') { const p = summary.players.find(x => x.id === curPid); return p ? defaultLine(p.stats[stat]) : 0.5 }
    if (kind === 'spread') return team === 0 ? game.spreadHome : -game.spreadHome
    if (kind === 'total') return game.total
    if (kind === 'teamTotal') return Math.round(pmfMean(team === 0 ? summary.home.G : summary.away.G)) + 0.5
    return 0
  }
  const add = () => {
    const l = line === '' ? suggest() : Number(line)
    if (!Number.isFinite(l)) return
    const leg: Leg = kind === 'player' ? { kind, playerId: curPid, stat, side, line: l } : kind === 'ml' ? { kind, team } : kind === 'spread' ? { kind, team, line: l } : kind === 'total' ? { kind, side, line: l } : { kind, team, side, line: l }
    setLegs(x => [...x, leg]); setLine('')
  }
  const example = () => {
    const th = players.find(p => who.get(p.id)?.team === 0), ta = players.find(p => who.get(p.id)?.team === 1)
    const ps = (id: string | undefined, st: PlayerStatId): Leg[] => { const p = summary.players.find(x => x.id === id); return id && p ? [{ kind: 'player', playerId: id, stat: st, side: 'Over', line: defaultLine(p.stats[st]) }] : [] }
    setLegs([{ kind: 'ml', team: 0 }, ...ps(th?.id, 'PTS'), ...ps(ta?.id, 'PTS'), { kind: 'total', side: 'Over', line: game.total }])
  }
  const off = Number(offered)
  const offDec = offered !== '' && Number.isFinite(off) && Math.abs(off) >= 100 ? americanToDecimal(off) : null
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
      <Section title="Build a parlay" aside={<button className="btn !py-0.5" onClick={example}>Load an example</button>}>
        <div className="space-y-3 px-4 py-4">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Leg type">{KINDS.map(k => <button key={k.id} className="pill" aria-pressed={kind === k.id} onClick={() => { setKind(k.id); setLine('') }}>{k.label}</button>)}</div>
          <div className="flex flex-wrap items-end gap-3">
            {kind === 'player' && (
              <>
                <label className="block"><span className="label">Player</span><Select className="field mt-1 block" value={curPid} onChange={e => { setPid(e.target.value); setLine('') }}>{players.map(p => <option key={p.id} value={p.id}>{p.name} ({p.abbr})</option>)}</Select></label>
                <label className="block"><span className="label">Stat</span><Select className="field mt-1 block" value={stat} onChange={e => { setStat(e.target.value as PlayerStatId); setLine('') }}>{gridStats().map(k => <option key={k} value={k}>{STAT_SHORT[k]}</option>)}</Select></label>
              </>
            )}
            {(kind === 'ml' || kind === 'spread' || kind === 'teamTotal') && (
              <label className="block"><span className="label">Team</span><Select className="field mt-1 block" value={team} onChange={e => { setTeam(Number(e.target.value) as 0 | 1); setLine('') }}><option value={0}>{home.city}</option><option value={1}>{away.city}</option></Select></label>
            )}
            {(kind === 'player' || kind === 'total' || kind === 'teamTotal') && (
              <label className="block"><span className="label">Side</span><Select className="field mt-1 block" value={side} onChange={e => setSide(e.target.value as 'Over' | 'Under')}><option>Over</option><option>Under</option></Select></label>
            )}
            {kind !== 'ml' && <label className="block"><span className="label">Line</span><input className="field mt-1 block w-24" inputMode="decimal" placeholder={String(suggest())} value={line} onChange={e => setLine(e.target.value)} aria-label="Line" /></label>}
            <button className="btn btn-brand" onClick={add}>Add leg</button>
          </div>
          <div className="space-y-2" data-testid="sgp-legs">
            {!legs.length && <Empty>Add two or more legs. The checker counts how often every leg hits in the same simulated game.</Empty>}
            {legs.map((l, i) => (
              <div key={i} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-ink-800 px-3 py-2">
                <div className="text-[13px] font-semibold">{legLabel(l, name, abbr)}</div>
                <div className="flex items-center gap-3"><span className="num text-[13px] font-bold text-soft">{res?.legs[i]?.ok ? pctText(res.legs[i].p) : 'n/a'}</span><button className="btn !px-2 !py-0 !shadow-none" aria-label="Remove leg" onClick={() => setLegs(x => x.filter((_, j) => j !== i))}>×</button></div>
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Result" aside={<span>{sim.n.toLocaleString()} sims</span>}>
        {res && res.legs.every(l => l.ok) ? (
          <div className="space-y-4 px-4 py-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="panel p-4 shadow-[inset_0_0_0_1px_rgba(0,144,232,.45)]"><div className="label">All legs hit together</div><div className="display-num num mt-1 text-[44px] leading-none">{pctText(res.joint, res.joint < 0.01 ? 2 : 1)}</div><div className="num mt-1 text-[13px] font-bold">Fair odds {res.joint > 0 ? fairText(res) : 'n/a'}</div>{res.pushed >= 0.0005 && <div data-testid="sgp-push" className="num mt-1 text-[11.5px] text-mute">Push on a leg {pctText(res.pushed, res.pushed < 0.01 ? 2 : 1)}: that leg drops out</div>}</div>
              <div className="panel p-4"><div className="label">If the legs were unrelated</div><div className="display-num num mt-1 text-[44px] leading-none">{pctText(res.independent, res.independent < 0.01 ? 2 : 1)}</div><div className="num mt-1 text-[13px] font-bold text-soft">Fair odds {fair(res.independent)}</div></div>
            </div>
            <div className="text-[13px] text-soft">Correlation lift <b className="num text-bone">{res.lift.toFixed(2)}x</b> {res.lift > 1.05 ? 'The legs help each other in the sim, so the parlay hits more often than the legs alone suggest.' : res.lift < 0.95 ? 'The legs work against each other in the sim.' : 'The legs are close to independent.'}</div>
            <label className="block"><span className="label">Price you are offered (American odds)</span><input className="field mt-1 block w-32" placeholder="+450" value={offered} onChange={e => setOffered(e.target.value)} aria-label="Offered price" /></label>
            {offDec !== null && res.joint > 0 && (() => { const ev = parlayEv(res, offDec); return (
              <div data-testid="sgp-ev" className="rounded-lg border border-line bg-ink-800 px-3 py-2 text-[13px]">Model EV at that price: a $100 stake returns <b className="num">{ev >= 0 ? '+' : '-'}${Math.abs(ev * 100).toFixed(2)}</b> on average ({ev >= 0 ? '+' : ''}{(ev * 100).toFixed(1)}%) if the sim is right.{res.pushed >= 0.0005 ? ' A ticket with a pushed leg is counted as a refund, so this is a floor.' : ''} <span className="text-mute">A model estimate, not a proven edge.</span></div>
            ) })()}
          </div>
        ) : <Empty>{legs.length ? 'One of the legs has no sim data.' : 'Your parlay result appears here.'}</Empty>}
        <Note>Every leg is read from the same 10,000 simulated games, so correlations such as a star scoring more when his team wins are built in. A leg that pushes (a whole number line landing exactly) drops out and the ticket is paid on the legs left, the usual sportsbook rule; if every leg pushes the stake comes back. Fair odds treat a pushed ticket as a refund. Sportsbooks use their own correlation models and reprice a reduced ticket themselves, so compare the price and not the idea.</Note>
      </Section>
    </div>
  )
}
