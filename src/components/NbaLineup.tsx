import type { Availability, TeamProfile } from '../types'
import type { GameCtx } from '../pages/gameCtx'
import { isNonInjuryOut, isOutStatus, statusChip } from '../lib/status'
import { useSearchParams } from 'react-router-dom'
import { LineupPanel, type LineupRow, type LineupTeam } from './LineupPanel'
import { lineupImpact, type LineupImpact } from './lineupImpact'

/** Baseline and updated win chances side by side, with the change in percentage points */
function Impact({ imp, pending }: { imp: LineupImpact; pending: boolean }) {
  return (
    <div className="border-b border-line px-3 py-2.5 sm:px-4" data-testid="lineup-impact">
      <div className="mb-1.5 text-[11.5px] font-semibold text-mute">{pending ? 'Re running with your lineup. Baseline shown until it lands.' : 'Win chance, baseline vs your lineup'}</div>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {imp.rows.map(r => (
          <div key={r.abbr} className="flex items-center gap-2 text-[13px]" data-testid="impact-row">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-line" style={{ background: r.color }} />
            <b className="w-[44px] shrink-0 text-bone">{r.abbr}</b>
            <span className="num text-soft" data-testid="impact-base">{r.base}</span>
            <span className="text-mute" aria-hidden>→</span>
            <span className="num font-bold text-bone" data-testid="impact-now">{pending ? '…' : r.now}</span>
            {!pending && <span className={`num ml-auto rounded-full px-2 py-[1px] text-[11.5px] font-bold ${r.dir > 0 ? 'bg-[#34d982]/15 text-[#34d982]' : r.dir < 0 ? 'bg-[#ff6b6b]/15 text-[#ff6b6b]' : 'bg-white/[.06] text-mute'}`} data-testid="impact-delta">{r.delta}</span>}
          </div>
        ))}
      </div>
    </div>
  )
}

const OUT_LEVEL = { test: (s: string) => isOutStatus(s) || /^(injured|no games)/i.test(s) }

/** Whether a user override changes this player from the ESPN default */
export function isSwitch(a: Availability | undefined, defIn: boolean) {
  return !!a && (a.mode === 'cap' || (a.mode === 'out' ? defIn : !defIn))
}

function teamRows(base: TeamProfile, cur: TeamProfile, ov: Record<string, Availability>): LineupTeam {
  const profiled = new Set([...base.players, ...(base.rotation ?? []), ...(base.reserve ?? [])].map(p => p.id))
  const baseP = new Map(base.players.map(p => [p.id, p])), curP = new Map(cur.players.map(p => [p.id, p]))
  const anySwitch = Object.keys(ov).some(id => profiled.has(id) || (base.unavailable ?? []).some(u => u.id === id))
  const row = (id: string, name: string, pos: string | undefined, status: string | undefined, title?: string): LineupRow => {
    const a = ov[id]
    const bp = baseP.get(id), cp = curP.get(id)
    const defIn = !!bp
    const isIn = a ? a.mode !== 'out' : defIn
    const switched = isSwitch(a, defIn)
    const bm = bp?.minutes ?? 0, cm = cp?.minutes ?? (isIn ? bm : 0)
    const moved = !switched && anySwitch && Math.abs(cm - bm) >= 0.5
    const detail = !isIn ? (bm ? `0 min (default ${bm.toFixed(1)})` : undefined)
      : cp || bp ? `${cm.toFixed(1)} min${moved || switched ? ` (default ${bm.toFixed(1)})` : ''}${a?.mode === 'cap' ? ` · capped at ${a.cap}` : ''}` : undefined
    const locked = !profiled.has(id) && !a
    return { id, name, role: pos, status, defIn, isIn, canIn: profiled.has(id), switched, moved, detail: locked ? 'Outside the projected rotation, no profile to switch' : detail, title, locked }
  }
  const seen = new Set<string>()
  const report: LineupRow[] = []
  for (const i of base.injuries ?? []) { seen.add(i.id); report.push(row(i.id, i.name, i.pos, isNonInjuryOut(i.espnStatus) ? statusChip(i.espnStatus) : i.level, i.comment)) }
  for (const u of base.unavailable ?? []) if (!seen.has(u.id)) { seen.add(u.id); report.push(row(u.id, u.name, undefined, u.status, u.note)) }
  // Out players first, then the questionable ones, so the switch most people want is at the top
  report.sort((x, y) => Number(OUT_LEVEL.test(y.status ?? '')) - Number(OUT_LEVEL.test(x.status ?? '')))
  const healthy = base.players.filter(p => !seen.has(p.id)).sort((x, y) => y.minutes - x.minutes).map(p => row(p.id, p.name, p.pos, undefined))
  return { abbr: base.abbr, name: `${base.city} ${base.name}`, color: base.color, report, healthy }
}

/** The NBA game page's In/Out list. Overrides are per player, so a switch follows the player to every game of his on the slate. */
export default function NbaLineup({ ctx }: { ctx: GameCtx }) {
  const { s, game, home, away } = ctx
  const [sp] = useSearchParams()
  if (!game || !home || !away) return null
  const bh = s.baseTeamById(game.homeId) ?? home, ba = s.baseTeamById(game.awayId) ?? away
  const teams = [teamRows(ba, away, s.overrides), teamRows(bh, home, s.overrides)]
  const count = teams.reduce((n, t) => n + [...t.report, ...t.healthy].filter(r => r.switched).length, 0)
  const toggle = (id: string, toIn: boolean) => {
    const row = teams.flatMap(t => [...t.report, ...t.healthy]).find(r => r.id === id)
    if (!row) return
    s.setOverride(id, toIn === row.defIn ? null : { mode: toIn ? 'in' : 'out' })
  }
  const pending = s.pendingGames.includes(game.id)
  const base = count > 0 ? s.baselineSim(game.id)?.summary?.homeWin : undefined
  const imp = base !== undefined && ctx.summary ? lineupImpact(base, ctx.summary.homeWin, { abbr: home.abbr, color: home.color }, { abbr: away.abbr, color: away.color }) : null
  return (
    <LineupPanel defaultOpen={sp.get('lineup') === '1'} impact={imp ? <Impact imp={imp} pending={pending} /> : undefined} teams={teams} onToggle={toggle} count={count} onReset={() => s.clearTeams([game.homeId, game.awayId])} pending={s.pendingGames.includes(game.id)}
      note="Defaults follow the injury report: Questionable and Probable play, Out, Doubtful and suspended players sit. Minutes move through the same rotation logic the build uses, and usage follows minutes. A switch follows the player to all his games." />
  )
}
