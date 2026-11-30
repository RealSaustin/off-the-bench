import { useState } from 'react'
import { fair, fairPush, pctText, pmfOutcome } from '../../../markets'
import { pAtLeast, pEq, pOver, pmfMean, type Pmf } from '../../../sim/pmf'
import { Note, Pills, Section } from '../../../ui'
import { fmtLine } from '../../lib'
import type { NflSlateGame } from '../../bundle'
import type { NflSummary, Period } from '../../summary'

const PER: { id: Period; label: string }[] = [{ id: 'G', label: 'Full game' }, { id: 'H1', label: '1st half' }, { id: 'H2', label: '2nd half' }, { id: 'Q1', label: 'Q1' }, { id: 'Q2', label: 'Q2' }, { id: 'Q3', label: 'Q3' }, { id: 'Q4', label: 'Q4' }]

function lineOptions(p: Pmf, center?: number) {
  const m = Math.round(pmfMean(p) - 0.0001)
  const c = center !== undefined ? Math.round(center * 2) / 2 : m + 0.5
  return c
}
/** One side: its win chance (a push excluded) and the fair price among decided bets, as a book that refunds a push would price it */
const Row = ({ label, p, push }: { label: string; p: number; push?: number }) => <tr><td className="font-semibold">{label}</td><td className="num font-bold">{pctText(p)}</td><td className="num text-mute">{fairPush(p, push ?? 0)}</td><td className="num text-mute">{push ? pctText(push) : ''}</td></tr>

export default function GameProps({ game, sim: s }: { game: NflSlateGame; sim: NflSummary }) {
  const { home, away, odds } = game
  const [per, setPer] = useState<Period>('G')
  const [tl, setTl] = useState<number | null>(null)
  const [sp, setSp] = useState<number | null>(null)
  const tot = s.total[per]
  const totLine = tl ?? (per === 'G' && odds ? odds.total : lineOptions(tot))
  const spLine = sp ?? (per === 'G' && odds ? odds.spreadHome : Math.round(-pmfMean(s.margin[per]) * 2) / 2)
  const step = 0.5
  const mg = s.margin[per]
  // Win, push and loss: a tie with a whole number line is a push (stake back), never half a win
  const cover = pmfOutcome(mg, -spLine)
  const totO = pmfOutcome(tot, totLine)
  const win = (p: Pmf) => ({ h: pAtLeast(p, 1), t: pEq(p, 0) })
  const w = win(mg)
  const ladder = (arr: Pmf, c: number) => [-3, -2, -1, 0, 1, 2, 3].map(k => c + k * step).filter(x => x >= 0)
  // Margin buckets for the full game
  const m = s.margin.G
  const buckets = [
    ['Home by 1 to 6', (k: number) => k >= 1 && k <= 6], ['Home by 7 to 13', (k: number) => k >= 7 && k <= 13], ['Home by 14+', (k: number) => k >= 14],
    ['Away by 1 to 6', (k: number) => k <= -1 && k >= -6], ['Away by 7 to 13', (k: number) => k <= -7 && k >= -13], ['Away by 14+', (k: number) => k <= -14],
  ] as const
  const mass = (f: (k: number) => boolean) => { let t = 0; for (let k = -60; k <= 60; k++) if (f(k)) t += pEq(m, k); return t }
  return (
    <div className="space-y-5">
      <Pills label="Period" value={per} onChange={v => { setPer(v); setTl(null); setSp(null) }} options={PER} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title={`Spread · ${PER.find(p => p.id === per)!.label}`} aside={<LineStep label="Home spread" v={spLine} step={step} onChange={setSp} fmt={fmtLine} />}>
          <table className="tbl">
            <thead><tr><th>Side</th><th>Prob</th><th>Fair</th><th>Push</th></tr></thead>
            <tbody>
              <Row label={`${home.abbr} ${fmtLine(spLine)}`} p={cover.win} push={cover.push} />
              <Row label={`${away.abbr} ${fmtLine(-spLine)}`} p={cover.loss} push={cover.push} />
            </tbody>
          </table>
          <Note>A push returns the stake, so it is in neither side's chance. {per === 'G' && odds ? `Starts at the ${odds.provider} line.` : 'Starts at the sim median.'} Pick a different line with the stepper.</Note>
        </Section>
        <Section title={`Total points · ${PER.find(p => p.id === per)!.label}`} aside={<LineStep label="Total" v={totLine} step={step} onChange={setTl} />}>
          <table className="tbl">
            <thead><tr><th>Side</th><th>Prob</th><th>Fair</th><th>Push</th></tr></thead>
            <tbody>
              <Row label={`Over ${totLine}`} p={totO.win} push={totO.push} />
              <Row label={`Under ${totLine}`} p={totO.loss} push={totO.push} />
            </tbody>
          </table>
          <Note>Mean {pmfMean(tot).toFixed(1)} points.</Note>
        </Section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {([home, away] as const).map((t, k) => {
          const p = (k === 0 ? s.home : s.away)[per]
          const base = lineOptions(p)
          return (
            <Section key={t.id} title={`${t.short} team total · ${PER.find(x => x.id === per)!.label}`} aside={<span>mean {pmfMean(p).toFixed(1)}</span>}>
              <table className="tbl">
                <thead><tr><th>Line</th><th>Over</th><th>Fair</th><th>Under</th><th>Fair</th></tr></thead>
                <tbody>{ladder(p, base).map(l => { const r = pmfOutcome(p, l); return <tr key={l}><td className="num font-bold">{l}</td><td className="num text-good">{pctText(r.win)}</td><td className="num text-mute">{fairPush(r.win, r.push)}</td><td className="num text-bad">{pctText(r.loss)}</td><td className="num text-mute">{fairPush(r.loss, r.push)}</td></tr> })}</tbody>
              </table>
            </Section>
          )
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title={`Who leads · ${PER.find(p => p.id === per)!.label}`}>
          <table className="tbl">
            <thead><tr><th>Result</th><th>Prob</th><th>Fair</th><th /></tr></thead>
            <tbody><Row label={`${home.abbr} ahead`} p={w.h} /><Row label={`${away.abbr} ahead`} p={1 - w.h - w.t} /><Row label="Tied" p={w.t} /></tbody>
          </table>
          <Note>Quarter and half markets settle on points in that period only. For the full game a tie means the game ended level, which only happens after overtime.</Note>
        </Section>
        <Section title="Margin of victory" aside={<span>Full game</span>}>
          <table className="tbl">
            <thead><tr><th>Margin</th><th>Prob</th><th>Fair</th><th /></tr></thead>
            <tbody>{buckets.map(([l, f]) => <Row key={l} label={l.replace('Home', home.abbr).replace('Away', away.abbr)} p={mass(f)} />)}<Row label="Tie" p={s.tie} /></tbody>
          </table>
          <Note>Overtime: {pctText(s.ot, 1)}. Mean touchdowns in the game: {pmfMean(s.tdTotal).toFixed(1)}.</Note>
        </Section>
      </div>

      <TeamDefense game={game} s={s} />
    </div>
  )
}

const TD_STATS = [
  { id: 'sacks', label: 'Sacks', note: 'Sacks the defense makes, which is the other offense\'s sacks taken.' },
  { id: 'ints', label: 'Interceptions', note: 'Passes the defense intercepts.' },
  { id: 'takeaways', label: 'Takeaways', note: 'Interceptions plus fumbles the defense recovers.' },
] as const

function TeamDefense({ game, s }: { game: NflSlateGame; s: NflSummary }) {
  const [st, setSt] = useState<(typeof TD_STATS)[number]['id']>('sacks')
  const [lines, setLines] = useState<Record<string, number>>({})
  const cur = TD_STATS.find(x => x.id === st)!
  return (
    <div className="space-y-3" data-testid="team-defense">
      <Pills label="Team defense market" value={st} onChange={v => setSt(v as typeof st)} options={TD_STATS.map(x => ({ id: x.id, label: x.label }))} />
      <div className="grid gap-5 lg:grid-cols-2">
        {([game.home, game.away] as const).map((t, k) => {
          const p = s.team[st][k]
          const key = `${st}${k}`
          const base = lines[key] ?? (Math.round(pmfMean(p) - 0.0001) + 0.5)
          const rows = [-2, -1, 0, 1, 2].map(j => base + j).filter(x => x >= 0.5)
          return (
            <Section key={t.id} title={`${t.short} defense · ${cur.label.toLowerCase()}`} aside={<LineStep label={`${t.abbr} ${cur.label} line`} v={base} step={1} onChange={v => setLines(l => ({ ...l, [key]: Math.max(0.5, v) }))} />}>
              <table className="tbl">
                <thead><tr><th>Line</th><th>Over</th><th>Fair</th><th>Under</th><th>Fair</th></tr></thead>
                <tbody>{rows.map(l => { const r = pmfOutcome(p, l); return <tr key={l}><td className="num font-bold">{l}</td><td className="num text-good">{pctText(r.win)}</td><td className="num text-mute">{fairPush(r.win, r.push)}</td><td className="num text-bad">{pctText(r.loss)}</td><td className="num text-mute">{fairPush(r.loss, r.push)}</td></tr> })}</tbody>
              </table>
              <Note>{cur.note} Mean {pmfMean(p).toFixed(2)}. Full game only.</Note>
            </Section>
          )
        })}
      </div>
    </div>
  )
}

function LineStep({ label, v, step, onChange, fmt }: { label: string; v: number; step: number; onChange(v: number): void; fmt?: (v: number) => string }) {
  return (
    <span className="inline-flex items-center overflow-hidden rounded-lg border border-line bg-ink-950 text-bone" aria-label={label}>
      <button aria-label={`Lower ${label}`} className="min-h-[36px] w-9 text-[20px] font-bold text-soft hover:text-bone" onClick={() => onChange(v - step)}>−</button>
      <span className="num min-w-[52px] text-center text-[15px] font-bold">{fmt ? fmt(v) : v}</span>
      <button aria-label={`Raise ${label}`} className="min-h-[36px] w-9 text-[20px] font-bold text-soft hover:text-bone" onClick={() => onChange(v + step)}>+</button>
    </span>
  )
}
