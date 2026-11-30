import { useEffect, useMemo, useState } from 'react'
import { fair, pctText } from '../../../markets'
import { americanToDecimal, probToAmerican, fmtAmerican } from '../../../lib/odds'
import { decimalToAmerican } from '../../../lib/ev'
import { parlayEv, parlayFairDecimal } from '../../../markets/settle'
import { Note, Section, Spinner } from '../../../ui'
import { legLabel, marketPlayers, parlay, PROP_MARKETS, startLine, type Leg, type ParlayResult } from '../../markets'
import { useNfl } from '../../store'
import type { NflSlateGame } from '../../bundle'
import type { NflSummary } from '../../summary'
import type { NflSimResult } from '../../types'
import { Select } from '../../../components/Sheet'

type Kind = Leg['kind']
const KINDS: { id: Kind; label: string }[] = [
  { id: 'player', label: 'Player prop' }, { id: 'firstTd', label: 'First TD scorer' }, { id: 'ml', label: 'Moneyline' }, { id: 'spread', label: 'Spread' }, { id: 'total', label: 'Game total' }, { id: 'teamTotal', label: 'Team total' }, { id: 'firstScore', label: 'Scores first' },
]

export default function Parlay({ game, sim }: { game: NflSlateGame; sim: NflSummary }) {
  const s = useNfl()
  const [raw, setRaw] = useState<NflSimResult | null>(null)
  useEffect(() => { let dead = false; s.raw(game.id).then(r => { if (!dead) setRaw(r) }); return () => { dead = true } }, [game.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [legs, setLegs] = useState<Leg[]>([])
  const [kind, setKind] = useState<Kind>('player')
  const [mid, setMid] = useState('ryd')
  const [pid, setPid] = useState('')
  const [side, setSide] = useState<'Over' | 'Under'>('Over')
  const [team, setTeam] = useState<0 | 1>(0)
  const [line, setLine] = useState<number | null>(null)
  const [price, setPrice] = useState('')
  const mk = PROP_MARKETS.find(m => m.id === mid)!
  const elig = useMemo(() => marketPlayers(sim, mk), [sim, mk])
  const tdPool = useMemo(() => sim.players.filter(p => p.pos !== 'K' && sim.firstTd[p.id]), [sim])
  const names = useMemo(() => new Map(sim.players.map(p => [p.id, p.name])), [sim])
  const abbr: [string, string] = [game.home.abbr, game.away.abbr]
  const pcur = kind === 'firstTd' ? (tdPool.find(p => p.id === pid) ?? tdPool[0]) : (elig.find(p => p.id === pid) ?? elig[0])
  const defLine = (): number => {
    if (kind === 'player' && pcur) return startLine(pcur.stats[mk.stat]!, mk.step)
    if (kind === 'spread') return team === 0 ? (game.odds?.spreadHome ?? -3.5) : -(game.odds?.spreadHome ?? -3.5)
    if (kind === 'total') return game.odds?.total ?? 44.5
    if (kind === 'teamTotal') return Math.round((team === 0 ? game.odds ? (game.odds.total - game.odds.spreadHome) / 2 : 22 : game.odds ? (game.odds.total + game.odds.spreadHome) / 2 : 22) * 2) / 2 + (0)
    return 0
  }
  const ln = line ?? defLine()
  const add = () => {
    let l: Leg | null = null
    if (kind === 'player' && pcur) l = { kind, playerId: pcur.id, stat: mk.stat, side, line: ln }
    else if (kind === 'firstTd' && pcur) l = { kind, playerId: pcur.id }
    else if (kind === 'ml') l = { kind, team }
    else if (kind === 'spread') l = { kind, team, line: ln }
    else if (kind === 'total') l = { kind, side, line: ln }
    else if (kind === 'teamTotal') l = { kind, team, side, line: ln }
    else if (kind === 'firstScore') l = { kind, team }
    if (l) setLegs(x => [...x, l!].slice(0, 8))
  }
  const res: ParlayResult | null = useMemo(() => (raw && legs.length ? parlay(raw, legs) : null), [raw, legs])
  const book = parseFloat(price)
  const dec = Number.isFinite(book) && book !== 0 ? americanToDecimal(book) : null
  const tMk = { 0: game.home, 1: game.away }
  return (
    <div className="space-y-5">
      <Section title="Build a parlay" aside={<span>Correlation comes straight from the sims, so same game legs are priced together</span>}>
        <div className="space-y-3 px-3 py-3 sm:px-4">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Leg type">
            {KINDS.map(k => <button key={k.id} className="pill" aria-pressed={kind === k.id} onClick={() => { setKind(k.id); setLine(null) }}>{k.label}</button>)}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {kind === 'player' && (
              <>
                <label className="block"><span className="label">Market</span><Select className="field mt-1 block" value={mid} onChange={e => { setMid(e.target.value); setLine(null); setPid('') }}>{PROP_MARKETS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</Select></label>
                <label className="block"><span className="label">Player</span><Select className="field mt-1 block max-w-[220px]" value={pcur?.id ?? ''} onChange={e => { setPid(e.target.value); setLine(null) }}>{elig.map(p => <option key={p.id} value={p.id}>{p.name} ({p.team === 0 ? game.home.abbr : game.away.abbr})</option>)}</Select></label>
              </>
            )}
            {kind === 'firstTd' && <label className="block"><span className="label">Player</span><Select className="field mt-1 block max-w-[240px]" value={pcur?.id ?? ''} onChange={e => setPid(e.target.value)}>{tdPool.sort((a, b) => (sim.firstTd[b.id] ?? 0) - (sim.firstTd[a.id] ?? 0)).slice(0, 40).map(p => <option key={p.id} value={p.id}>{p.name} ({p.team === 0 ? game.home.abbr : game.away.abbr})</option>)}</Select></label>}
            {['ml', 'spread', 'teamTotal', 'firstScore'].includes(kind) && (
              <label className="block"><span className="label">Team</span><Select className="field mt-1 block" value={team} onChange={e => { setTeam(Number(e.target.value) as 0 | 1); setLine(null) }}><option value={0}>{tMk[0].abbr} (home)</option><option value={1}>{tMk[1].abbr} (away)</option></Select></label>
            )}
            {['player', 'total', 'teamTotal'].includes(kind) && (
              <label className="block"><span className="label">Side</span><Select className="field mt-1 block" value={side} onChange={e => setSide(e.target.value as 'Over' | 'Under')}><option>Over</option><option>Under</option></Select></label>
            )}
            {['player', 'spread', 'total', 'teamTotal'].includes(kind) && (
              <label className="block"><span className="label">Line</span><input className="field num mt-1 block w-24" inputMode="decimal" value={line ?? ln} onChange={e => { const v = parseFloat(e.target.value); setLine(Number.isNaN(v) ? null : v) }} /></label>
            )}
            <button className="btn btn-brand" onClick={add} disabled={legs.length >= 8}>Add leg</button>
            {legs.length > 0 && <button className="btn" onClick={() => setLegs([])}>Clear</button>}
          </div>
        </div>
      </Section>

      <Section title="Your parlay" aside={raw ? <span>{raw.n.toLocaleString()} sims</span> : <span className="flex items-center gap-2"><Spinner />Loading the sim paths</span>}>
        {!legs.length ? <div className="px-4 py-8 text-center text-[13px] text-mute">Add up to 8 legs from this game. Try a quarterback over with his top receiver over, or a team moneyline with the other team's kicker under.</div> : (
          <>
            <table className="tbl" data-testid="parlay-legs">
              <thead><tr><th>Leg</th><th>Alone</th><th>Fair</th><th /></tr></thead>
              <tbody>{legs.map((l, i) => { const r = res?.legs[i]; return (
                <tr key={i}><td className="!whitespace-normal font-semibold">{legLabel(l, id => names.get(id) ?? id, abbr)}</td><td className="num">{r ? pctText(r.p) : ''}</td><td className="num text-mute">{r ? fair(r.p) : ''}</td><td><button className="pill" aria-label="Remove leg" onClick={() => setLegs(x => x.filter((_, j) => j !== i))}>Remove</button></td></tr>
              ) })}</tbody>
            </table>
            {res && (
              <div className="grid grid-cols-2 gap-3 border-t border-line p-3 sm:grid-cols-4" data-testid="parlay-result">
                <Cell label="All legs hit (sim)" value={pctText(res.joint, 2)} sub={`Fair ${res.joint > 0 ? fmtAmerican(decimalToAmerican(parlayFairDecimal(res))) : 'n/a'}${res.pushed >= 0.0005 ? ` · leg push ${pctText(res.pushed, 1)}` : ''}`} hi />
                <Cell label="If legs were independent" value={pctText(res.independent, 2)} sub={`Fair ${fmtAmerican(probToAmerican(res.independent))}`} />
                <Cell label="Correlation effect" value={`${res.lift.toFixed(2)}x`} sub={res.lift > 1.05 ? 'Legs help each other' : res.lift < 0.95 ? 'Legs work against each other' : 'Close to independent'} />
                <label className="block"><span className="label">Book price (optional)</span><input className="field num mt-1 block w-full" inputMode="numeric" placeholder="+650" value={price} onChange={e => setPrice(e.target.value)} />
                  {dec && res.joint > 0 && <span data-testid="parlay-ev" className="mt-1 block text-[11.5px] text-mute">Model EV {(() => { const ev = parlayEv(res, dec); return `${ev >= 0 ? '+' : ''}${(ev * 100).toFixed(1)}%` })()} per $1 if the sim is right{res.pushed >= 0.0005 ? ' (a pushed leg counted as a refund, so a floor)' : ''}. Not a proven edge.</span>}</label>
              </div>
            )}
          </>
        )}
        <Note>The joint probability counts how often every leg hit in the same simulated game, so it already includes how a passing yards over and a receiving yards over rise together. With 10,000 sims, a very long parlay may hit only a handful of times and the number is rough; treat anything under 0.1% as "very unlikely", not as an exact price. A leg that pushes (a whole number line landing exactly, or a tie on a moneyline) drops out and the ticket is paid on the legs left, the usual sportsbook rule; Fair treats a pushed ticket as a refund.</Note>
      </Section>
    </div>
  )
}

function Cell({ label, value, sub, hi }: { label: string; value: string; sub?: string; hi?: boolean }) {
  return <div className={`rounded-[10px] px-3 py-2 ${hi ? 'bg-brand/15 shadow-[inset_0_0_0_1px_rgba(0,144,232,.5)]' : 'bg-white/[.04]'}`}><div className="label">{label}</div><div className="display num text-[28px]">{value}</div>{sub && <div className={`text-[11.5px] ${hi ? 'text-black/65' : 'text-mute'}`}>{sub}</div>}</div>
}
