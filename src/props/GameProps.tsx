import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { GameDetail, Sport } from '../hub/espn'
import { liveGameOf } from './live'
import LiveBar, { liveRead } from './LiveBar'
import { loadTrack } from './TrackRecord'
import { topOfDay, type TrackFile } from './track'
import { useSlip } from './slip'
import { isFootball } from '../hub/espn'
import { WeatherNote } from '../hub/WeatherChip'

const OVER = '#34d982', UNDER = '#ff4d4d'
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
const lbl = 'text-[10.5px] font-bold uppercase tracking-[.08em] text-bone'
interface Row { k: string; pid: string; name: string; team: string; m: string; ml: string; line: number; side: 'over' | 'under'; p: number; slip?: boolean }

/** This game's top props (as logged before tip) and any slip legs on it, with progress from the box score this page already polls */
export default function GameProps({ d, sport }: { d: GameDetail; sport: Sport }) {
  const [file, setFile] = useState<TrackFile | null>(null)
  const legs = useSlip()
  const id = d.game?.id ?? ''
  useEffect(() => { let on = true; loadTrack(sport).then(f => { if (on) setFile(f) }); return () => { on = false } }, [sport])
  const hoops = sport === 'nba' || sport === 'cbb'
  const lg = useMemo(() => liveGameOf(d, hoops), [d, hoops])
  const entry = file?.games[id]
  const rows: Row[] = [
    ...legs.filter(l => l.sport === sport && l.gameId === id).map(l => ({ k: `s|${l.k}`, pid: l.pid, name: l.name, team: l.team, m: l.m, ml: l.ml, line: l.line, side: l.side, p: l.p, slip: true })),
    ...(entry ? topOfDay([entry], 6) : []).map(p => ({ k: p.k, pid: p.pid, name: p.name, team: p.team, m: p.m, ml: p.ml, line: p.line, side: p.side, p: p.simP })),
  ]
  const note = isFootball(sport) ? <WeatherNote weather={d.game?.weather} className="mb-2" /> : null
  if (!rows.length) return note
  const base = sport === 'nba' ? '/nba' : sport === 'cbb' ? '/cbb' : `/${sport}`
  return (
    <section className="panel !rounded-[12px] p-4" data-testid="game-props">
      {note}
      <div className="flex items-baseline justify-between">
        <span className={lbl}>Props in this game</span>
        <Link to={`${base}/research?view=analyzer`} className="text-[12px] font-semibold text-soft hover:text-bone">All props</Link>
      </div>
      <ul className="mt-2 space-y-2.5">
        {rows.map(r => {
          const lv = lg ? liveRead(lg, r.pid, r.m, hoops) : null
          return (
            <li key={r.k} data-testid="game-prop">
              <div className="flex items-baseline gap-2 text-[13px]">
                <b className="min-w-0 truncate">{r.name}</b>
                <span className="num shrink-0 text-soft"><span className="font-bold" style={{ color: r.side === 'over' ? OVER : UNDER }}>{r.side === 'over' ? 'O' : 'U'}</span> {fmt(r.line)} {r.ml}</span>
                {r.slip && <span className="shrink-0 rounded-full border border-white/20 px-1.5 text-[9.5px] font-bold uppercase tracking-[.06em] text-bone">Slip</span>}
                <span className="num ml-auto shrink-0 text-[11.5px] text-mute">{r.slip ? '' : 'sim '}{Math.round(r.p * 100)}%</span>
              </div>
              {lv && <div className="mt-1"><LiveBar r={lv} line={r.line} side={r.side} label={r.ml} /></div>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
