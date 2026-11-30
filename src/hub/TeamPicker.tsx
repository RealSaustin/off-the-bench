import { useEffect, useMemo, useState } from 'react'
import { PATH, SITE, SPORT_LABEL, SPORTS, type Sport } from './espn'
import { favList, useFavs } from './favorites'
import { StarButton } from './Star'
import { Crest } from './ui'
import { teamMatches, type TeamSport } from './teamSearch'

interface T { id: string; abbr: string; name: string; short: string; logo?: string }
const byName = (a: T, b: T) => a.name.localeCompare(b.name)
/** Bundled lists (scripts/teams-bake.mjs), in their own chunk: the picker works offline and never waits on ESPN */
const baked = () => import('./teams.json').then(m => (m.default ?? m) as unknown as Record<Sport, T[]>)

/** ESPN's /teams endpoint sends no CORS header, so Safari (and every browser) blocks it. /groups does send one, so it refreshes the list. */
async function liveTeams(s: Sport, tries = 2): Promise<T[]> {
  // CFB /groups lists FBS and FCS without their teams, so college football uses the baked FBS and FCS list only
  if (s === 'cfb') return []
  for (let i = 0; ; i++) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 6000)
    try {
      const r = await fetch(`${SITE}/${PATH[s]}/groups`, { signal: ac.signal, cache: 'no-store' })
      if (!r.ok) throw new Error(String(r.status))
      const out: T[] = []
      const walk = (g: any) => { for (const x of g?.teams ?? []) if (x?.id) out.push({ id: String(x.id), abbr: x.abbreviation ?? '', name: x.displayName ?? x.name ?? '', short: x.shortDisplayName ?? x.name ?? '', logo: x.logos?.[0]?.href }); for (const c of g?.children ?? []) walk(c) }
      ;((await r.json())?.groups ?? []).forEach(walk)
      return out
    } catch (e) { if (i >= tries) throw e; await new Promise(r => setTimeout(r, 800 * (i + 1))) } finally { clearTimeout(t) }
  }
}
const merged: Partial<Record<Sport, T[]>> = {}
/** Baked list right away, then ESPN's current list merged on top once it answers (new teams added, names and logos refreshed) */
function teams(s: Sport, on: (t: T[]) => void): Promise<void> {
  if (merged[s]) { on(merged[s]!); return Promise.resolve() }
  return baked().then(b => {
    const base = b[s] ?? []
    on(base)
    return liveTeams(s).then(live => {
      const m = new Map(base.map(t => [t.id, t]))
      for (const t of live) m.set(t.id, { ...m.get(t.id), ...t, logo: t.logo ?? m.get(t.id)?.logo })
      merged[s] = [...m.values()].sort(byName); on(merged[s]!)
    }, () => { /* offline or ESPN down: the baked list stands */ })
  })
}

/** Your starred teams up top, then a league switch, a search box and every team with a star */
export function TeamPicker() {
  useFavs()
  const mine = favList()
  const [open, setOpen] = useState(false)
  const [sport, setSport] = useState<Sport>('nba')
  const [all, setAll] = useState<T[] | null>(null)
  const [err, setErr] = useState(false)
  const [q, setQ] = useState('')
  useEffect(() => { if (!open) return; let live = true; setAll(null); setErr(false); teams(sport, t => live && setAll(t)).catch(() => live && setErr(true)); return () => { live = false } }, [open, sport])
  const shown = useMemo(() => { const n = q.trim(); return (all ?? []).filter(t => !n || teamMatches(n, t, sport as TeamSport)) }, [all, q, sport])
  return (
    <section className="glass rounded-2xl p-3.5" data-testid="team-picker">
      <div className="flex items-center gap-2">
        <div><div className="display-sm text-[17px]">Your teams</div><div className="text-[12.5px] text-mute">Starred teams' games show first on Home and Scores</div></div>
        <button type="button" onClick={() => setOpen(o => !o)} className="ml-auto shrink-0 rounded-full bg-white/[.07] px-3 py-1.5 text-[12.5px] font-semibold text-bone hover:bg-white/[.12]" data-testid="picker-toggle">{open ? 'Done' : mine.length ? 'Edit' : 'Add teams'}</button>
      </div>
      {!!mine.length && (
        <div className="mt-3 flex flex-wrap gap-1.5" data-testid="fav-chips">
          {mine.map(t => <span key={t.sport + t.id} className="flex items-center gap-1.5 rounded-full bg-white/[.05] py-1 pl-1.5 pr-0.5 text-[12.5px] font-semibold text-bone"><Crest side={t} size={18} />{t.abbr}<span className="text-[10px] font-medium text-mute">{SPORT_LABEL[t.sport]}</span><StarButton sport={t.sport} side={t} size={12} /></span>)}
        </div>
      )}
      {open && (
        <div className="mt-3 space-y-2.5">
          <div className="flex gap-1.5">{SPORTS.map(s => <button key={s} type="button" aria-pressed={s === sport} onClick={() => setSport(s)} className={`rounded-full px-3 py-1 text-[12.5px] font-semibold ${s === sport ? 'bg-brand/[.14] text-brand' : 'bg-white/[.04] text-soft'}`}>{SPORT_LABEL[s]}</button>)}</div>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${SPORT_LABEL[sport]} teams`} className="w-full rounded-xl border border-white/[.08] bg-black/30 px-3 py-2 text-[14px] text-bone outline-none placeholder:text-mute focus:border-brand/50" />
          <div className="max-h-[320px] overflow-y-auto rounded-xl border border-white/[.06]" data-testid="picker-list">
            {err ? <div className="p-4 text-center text-[13px] text-mute">Could not load teams. Check your connection and try again.</div>
              : !all ? <div className="p-4 text-center text-[13px] text-mute">Loading teams</div>
              : shown.map(t => <div key={t.id} className="flex items-center gap-2.5 border-b border-white/[.04] px-3 py-2 last:border-0"><Crest side={t} size={24} /><span className="min-w-0 flex-1 truncate text-[14px] text-bone">{t.name}</span><span className="text-[11px] text-mute">{t.abbr}</span><StarButton sport={sport} side={t} /></div>)}
          </div>
        </div>
      )}
    </section>
  )
}
