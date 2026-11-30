import { useEffect, useState } from 'react'
import { useNfl, loadNflReport } from '../../store'
import { Bar, Note, Section, TeamDot } from '../../../ui'
import { tcolor } from '../../lib'
import type { NflSlateGame } from '../../bundle'
import type { NflLeague, NflPlayer, Split, TeamSim } from '../../types'

const P = (v: number, d = 0) => `${(v * 100).toFixed(d)}%`
const X = (v: number) => `${v >= 1 ? '+' : '−'}${Math.abs((v - 1) * 100).toFixed(1)}%`
const tone = (v: number) => (v > 1.02 ? 'text-good' : v < 0.98 ? 'text-bad' : 'text-soft')

export function Tag({ kind }: { kind: 'measured' | 'inferred' | 'blend' }) {
  const t = { measured: ['Measured', 'Charted by nflverse / FTN participation data, then shrunk toward the league'], inferred: ['Inferred', 'Estimated from other numbers, not charted'], blend: ['Blend', 'Charted history plus a play by play proxy'] }[kind]
  return <span title={t[1]} className={`chip !px-1.5 !py-0 text-[10.5px] ${kind === 'measured' ? '!text-good' : kind === 'inferred' ? '!text-brand' : '!text-soft'}`}>{t[0]}</span>
}

interface Report { coverage?: { season: string; plays: number; man: number; blitz: number; press: number }[] }

export default function Matchup({ game }: { game: NflSlateGame }) {
  const s = useNfl()
  const L = s.league!
  const [rep, setRep] = useState<Report | null>(null)
  useEffect(() => { loadNflReport<Report>().then(setRep) }, [])
  const sides = [{ off: game.awaySim, def: game.homeSim, offT: game.away, defT: game.home }, { off: game.homeSim, def: game.awaySim, offT: game.home, defT: game.away }]
  return (
    <div className="space-y-5">
      <div className="panel p-4 text-[13px] leading-relaxed text-soft">
        <div className="display-sm text-[16px] text-bone">How coverage and blitz enter the sim</div>
        <p className="mt-1">On every dropback the sim draws the defense's call: man or zone, blitz or not, and whether the quarterback is pressured. Each draw uses the defense's own charted rates. Then completion, yardage, sack and interception odds are multiplied by what the league data show for that call, and again by how this quarterback and his receivers have done against man, zone, blitz and pressure. Every player split is shrunk hard toward his own average, so a handful of plays cannot move him much.</p>
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1"><Tag kind="measured" /> charted on the play <Tag kind="inferred" /> estimated <Tag kind="blend" /> charted plus a proxy. Charting covers 2023 to 2025. The 2026 participation file is not published yet, so 2026 coverage and pressure rates are not charted; the defensive pressure number blends the charted history with this season's sacks plus quarterback hits.</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {sides.map(x => <DefenseCard key={x.defT.id} def={x.def} team={x.defT} L={L} />)}
      </div>

      {sides.map(x => <QbCard key={x.offT.id} off={x.off} def={x.def} offT={x.offT} defT={x.defT} L={L} />)}

      <LeagueEffects L={L} rep={rep} />
    </div>
  )
}

function DefenseCard({ def, team, L }: { def: TeamSim; team: NflSlateGame['home']; L: NflLeague }) {
  const t = def.tend
  const shells = Object.entries(t.shells).filter(([k]) => k !== 'COMBO').sort((a, b) => b[1] - a[1]).slice(0, 5)
  const rows: { label: string; v: number; lg: number; kind: 'measured' | 'blend' }[] = [
    { label: 'Man coverage', v: t.man, lg: L.man, kind: 'measured' },
    { label: 'Zone coverage', v: t.zone, lg: 1 - L.man, kind: 'measured' },
    { label: 'Blitz (5+ rushers)', v: t.blitz, lg: L.blitz, kind: 'measured' },
    { label: 'Pressure rate', v: t.press, lg: L.press, kind: 'blend' },
  ]
  return (
    <Section title={<span className="flex items-center gap-2"><TeamDot abbr={team.abbr} color={tcolor(team)} size={28} />{team.short} defense</span>} aside={<span>{t.n.toLocaleString()} charted dropbacks · {t.seasons}</span>}>
      <div className="space-y-3 px-4 py-4">
        {rows.map(r => (
          <div key={r.label}>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 text-[13px] font-bold"><span className="flex items-center gap-2">{r.label} <Tag kind={r.kind} /></span><span className="num">{P(r.v, 1)} <span className="font-normal text-mute">league {P(r.lg, 1)}</span></span></div>
            <div className="relative"><Bar p={Math.min(1, r.v)} color={tcolor(team)} height={7} /><span className="absolute top-0 h-full border-l border-dashed border-bone" style={{ left: `${Math.min(99, r.lg * 100)}%` }} aria-hidden /></div>
          </div>
        ))}
        <div className="pt-1 text-[12px] text-mute">Shells <Tag kind="measured" /> {shells.map(([k, v]) => `${k.replace('COVER_', 'Cover ').replace('2_MAN', '2 man')} ${P(v)}`).join(' · ')}</div>
        <div className="text-[12px] text-mute">Sacks plus QB hits per dropback this season: {P(t.proxy, 1)} on {t.nProxy} dropbacks. Run defense: loaded boxes (8+) on {P(t.heavy, 0)} of runs.</div>
      </div>
      <Note>Man and zone shares add to 100% because only charted plays count. The dashed line is the league rate. Defense multipliers vs the league: completion {X(def.def.comp)}, yards per catch {X(def.def.yc)}, sacks {X(def.def.sack)}, rushing {X(def.def.rush)}.</Note>
    </Section>
  )
}

function splitRow(label: string, sp: Split | undefined, unit: string) {
  if (!sp) return null
  return (
    <tr key={label}>
      <td className="font-semibold">{label}</td>
      <td className="num text-mute">{sp.n}</td>
      <td className="num">{sp.raw ? sp.raw.toFixed(2) : ''}</td>
      <td className={`num font-bold ${tone(sp.mult)}`}>{X(sp.mult)}</td>
      <td className="!whitespace-normal text-[11.5px] text-mute">{unit}</td>
    </tr>
  )
}

function QbCard({ off, def, offT, defT, L }: { off: TeamSim; def: TeamSim; offT: NflSlateGame['home']; defT: NflSlateGame['home']; L: NflLeague }) {
  const q = off.qb
  const cov = q.cov
  // Expected exposure: the defense's own man/zone/blitz/pressure rates times this quarterback's shrunk splits
  const man = def.tend.man, zone = def.tend.zone
  const covNet = cov ? man * cov.man.mult + zone * cov.zone.mult : 1
  const pr = def.def.press * L.press
  const prNet = cov ? Math.min(1, pr) * cov.press.mult + (1 - Math.min(1, pr)) * cov.nopress.mult : 1
  const recs = [...off.rec].sort((a, b) => b.tgt - a.tgt).slice(0, 6)
  return (
    <Section title={<span className="flex items-center gap-2"><TeamDot abbr={offT.abbr} color={tcolor(offT)} size={28} />{q.name} and the {offT.short} passing game vs {defT.short}</span>} aside={<span>{q.nDb.toLocaleString()} charted dropbacks{q.generic ? ' · generic profile' : ''}</span>}>
      {q.generic || !cov ? <Note>No charted history for this quarterback, so the sim uses league average splits for him.</Note> : (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-0 lg:grid-cols-2">
            <div className="overflow-x-auto">
              <table className="tbl tbl-stack">
                <thead><tr><th>Quarterback split</th><th>Dropbacks</th><th>Yds / db</th><th>Sim effect</th><th /></tr></thead>
                <tbody>
                  {splitRow('vs man', cov.man, 'yards per dropback vs his own average')}
                  {splitRow('vs zone', cov.zone, '')}
                  {splitRow('vs blitz', cov.blitz, '')}
                  {splitRow('no blitz', cov.clean, 'clean = no blitz')}
                  {splitRow('pressured', cov.press, '')}
                  {splitRow('not pressured', cov.nopress, '')}
                </tbody>
              </table>
            </div>
            <div className="space-y-2 border-t border-line px-4 py-3 text-[13px] lg:border-l lg:border-t-0">
              <div className="label">What this game's defense does to him</div>
              <div>{defT.short} play man on <b>{P(man)}</b> and zone on <b>{P(zone)}</b> of charted dropbacks; blitz <b>{P(def.tend.blitz)}</b>; get pressure on about <b>{P(Math.min(1, pr))}</b>. <Tag kind="blend" /></div>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                <span>Coverage mix: <b className={`num ${tone(covNet)}`}>{X(covNet)}</b> yds/db</span>
                <span>Pressure mix: <b className={`num ${tone(prNet)}`}>{X(prNet)}</b></span>
                <span>Net team passing: <b className="num">comp {X(off.off.comp * def.def.comp)}, yds {X(off.off.yc * def.def.yc)}</b></span>
              </div>
              <div className="text-[12px] text-mute">Effects are shrunk. A split of 594 dropbacks is trusted about 70% (K = 260 dropbacks); a split of 80 is trusted about 25%. The coverage mix is an approximation of what the sim does play by play, not an extra adjustment on top.</div>
            </div>
          </div>
          <div className="border-t border-line">
            <table className="tbl tbl-stack">
              <thead><tr><th>Receiver</th><th>Targets</th><th>Share</th><th>Share vs man</th><th>Share vs zone</th><th>Yds/tgt vs man</th><th>Yds/tgt vs zone</th></tr></thead>
              <tbody>
                {recs.map(r => <RecRow key={r.id} r={r} />)}
              </tbody>
            </table>
          </div>
          <Note>Target share and yards per target against man and zone are measured on charted plays, shrunk toward the player's own average and the league split for his position. Percentages are the effect the sim applies. A receiver with few charted plays against one coverage shows close to 0%.</Note>
        </>
      )}
    </Section>
  )
}

function RecRow({ r }: { r: NflPlayer }) {
  const c = r.cov
  return (
    <tr>
      <td className="font-semibold">{r.name} <span className="text-[11px] text-mute">{r.pos}</span>{r.generic && <span className="ml-1 text-[10.5px] text-mute">generic</span>}</td>
      <td className="num text-mute">{r.nTgt}</td>
      <td className="num">{P(r.tgt, 1)}</td>
      <td className={`num ${tone(r.tgtMan?.mult ?? 1)}`}>{r.tgtMan ? X(r.tgtMan.mult) : ''}</td>
      <td className={`num ${tone(r.tgtZone?.mult ?? 1)}`}>{r.tgtZone ? X(r.tgtZone.mult) : ''}</td>
      <td className={`num ${tone(c?.man.mult ?? 1)}`}>{c ? `${X(c.man.mult)} (${c.man.n})` : ''}</td>
      <td className={`num ${tone(c?.zone.mult ?? 1)}`}>{c ? `${X(c.zone.mult)} (${c.zone.n})` : ''}</td>
    </tr>
  )
}

function LeagueEffects({ L, rep }: { L: NflLeague; rep: Report | null }) {
  const rows: [string, { comp: number; yc: number; sack: number; int: number }][] = [
    ['Man coverage', L.covRatio.man], ['Zone coverage', L.covRatio.zone], ['Blitz', L.blitzRatio.blitz], ['No blitz', L.blitzRatio.noBlitz], ['Pressured', L.pressRatio.press], ['Clean pocket', L.pressRatio.clean],
  ]
  const Cell = ({ v, goodHigh }: { v: number; goodHigh?: boolean }) => <td className={`num ${Math.abs(v - 1) < 0.03 ? 'text-soft' : (v > 1) === !!goodHigh ? 'text-good' : 'text-bad'}`}>{X(v)}</td>
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Section title="What the league data say" aside={<span>Offense, relative to all dropbacks · {L.seasons}</span>}>
        <table className="tbl tbl-stack">
          <thead><tr><th>Defensive call</th><th>Completion</th><th>Yds / catch</th><th>Sack</th><th>Interception</th></tr></thead>
          <tbody>{rows.map(([k, e]) => <tr key={k}><td className="font-semibold">{k}</td><Cell v={e.comp} goodHigh /><Cell v={e.yc} goodHigh /><Cell v={e.sack} /><Cell v={e.int} /></tr>)}</tbody>
        </table>
        <Note>These are the league wide ratios the sim multiplies in, measured on charted plays. They are descriptive: teams choose blitzes and man coverage in situations that differ, so they are not pure causal effects. A clean pocket shows a near zero sack ratio because a sack almost always counts as a pressure. The sim does not apply the sack ratio twice.</Note>
      </Section>
      <Section title="How stable is coverage?" aside={<span>League wide, by season</span>}>
        {rep?.coverage ? (
          <table className="tbl tbl-stack">
            <thead><tr><th>Season</th><th>Charted dropbacks</th><th>Man share</th><th>Blitz</th><th>Pressure</th></tr></thead>
            <tbody>{rep.coverage.map(c => <tr key={c.season}><td className="font-bold">{c.season}</td><td className="num text-mute">{c.plays.toLocaleString()}</td><td className="num">{P(c.man, 0)}</td><td className="num">{P(c.blitz, 0)}</td><td className="num">{P(c.press, 0)}</td></tr>)}</tbody>
          </table>
        ) : <Note>Run the backtest to fill this table.</Note>}
        <Note>The charted man share swings a lot from one season to the next because the charting method changed, not only because defenses did. That is why team tendencies are shrunk toward the league and made relative to each season's own average before the sim uses them. 2026 participation data is not published yet, so this season's coverage is carried over from 2023 to 2025.</Note>
      </Section>
    </div>
  )
}
