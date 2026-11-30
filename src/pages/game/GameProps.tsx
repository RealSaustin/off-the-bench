import { isCbb } from '../../league'
import { useState, type ReactNode } from 'react'
import type { GameCtx } from '../gameCtx'
import { fair, fairPush, MARGIN_BUCKETS, marginBuckets, ouAt, pctText, periodWinner, PERIOD_LABEL } from '../../markets'
import { fmtSpread } from '../../lib/format'
import { pAtLeast, pEq, pmfMean, pmfQuantile, type Pmf } from '../../sim/pmf'
import type { Period } from '../../sim/summary'
import { Note, Pills, Prob, Section } from '../../ui'
import PmfHist from '../../components/PmfHist'
import { RACE_TO } from '../../sim/consts'

const mid = (p: Pmf) => Math.floor(pmfQuantile(p, 0.5)) + 0.5

/** Over and under at any line. Step the line with the buttons. */
function Ladder({ title, pmf, start, over, under, aside, hist = false, histColor, rows = 7, test }: { title: string; pmf: Pmf; start?: number; over: (l: number) => ReactNode; under: (l: number) => ReactNode; aside?: ReactNode; hist?: boolean; histColor?: string; rows?: number; test?: string }) {
  const [c, setC] = useState<number | null>(null)
  const center = c ?? start ?? mid(pmf)
  const list = Array.from({ length: rows }, (_, i) => +(center + (i - Math.floor(rows / 2))).toFixed(1))
  const whole = Number.isInteger(center)
  return (
    <Section title={title} aside={<>{aside}<span className="inline-flex items-center gap-1"><button className="btn !px-2 !py-0 !shadow-none" aria-label={`Lower ${title} lines`} onClick={() => setC(center - 1)}>−</button><span className="label">lines</span><button className="btn !px-2 !py-0 !shadow-none" aria-label={`Raise ${title} lines`} onClick={() => setC(center + 1)}>+</button></span></>}>
      <table className="tbl" data-testid={test}>
        <thead><tr><th>Side</th><th>Prob</th><th>Fair</th><th></th><th>Side</th><th>Prob</th><th>Fair</th></tr></thead>
        <tbody>
          {list.map(l => {
            const o = ouAt(pmf, l)
            const hot = Math.abs(l - center) < 0.01
            return (
              <tr key={l} className={hot ? 'bg-brand/[0.07]' : ''}>
                <td className="font-semibold">{over(l)}</td><td className="num font-extrabold">{pctText(o.over)}</td><td className="num text-soft">{fairPush(o.over, o.push)}</td>
                <td className="num text-[11px] text-mute">{o.push > 0 ? `push ${pctText(o.push, 0)}` : ''}</td>
                <td className="!text-left font-semibold">{under(l)}</td><td className="num font-extrabold">{pctText(o.under)}</td><td className="num text-soft">{fairPush(o.under, o.push)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {hist && <div className="border-t border-line px-3 py-2"><PmfHist pmf={pmf} line={center} height={130} color={histColor} /></div>}
      {whole && <Note>Whole number lines can push. A push returns the stake, so it is in neither side's chance, and the fair price is for decided bets.</Note>}
    </Section>
  )
}

export default function GameProps({ ctx }: { ctx: GameCtx }) {
  const { game, home, away, summary: s } = ctx
  const [per, setPer] = useState<Period>('H1')
  if (!game || !home || !away || !s) return null
  const hw = s.homeWin
  const pw = periodWinner(s, per)
  const hq = s.highQuarter
  const buckets = marginBuckets(s)
  const first = s.first.scorerTeam
  const tipH = s.tipHome
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Moneyline">
          <table className="tbl"><thead><tr><th>Team</th><th>Prob</th><th>Fair</th></tr></thead><tbody>
            <tr><td className="font-semibold">{home.city}</td><td className="num font-extrabold">{pctText(hw)}</td><td className="num">{fair(hw)}</td></tr>
            <tr><td className="font-semibold">{away.city}</td><td className="num font-extrabold">{pctText(1 - hw)}</td><td className="num">{fair(1 - hw)}</td></tr>
          </tbody></table>
        </Section>
        <Section title="First team to score">
          <table className="tbl"><thead><tr><th>Team</th><th>Prob</th><th>Fair</th></tr></thead><tbody>
            {[home, away].map((t, i) => { const p = (first[String(i)] ?? 0) / s.n; return <tr key={t.id}><td className="font-semibold">{t.city}</td><td className="num font-extrabold">{pctText(p)}</td><td className="num">{fair(p)}</td></tr> })}
          </tbody></table>
          <Note>Opening tip: {home.abbr} {pctText(tipH, 0)}, {away.abbr} {pctText(1 - tipH, 0)}.</Note>
        </Section>
        <Section title="Overtime and swings">
          <table className="tbl"><tbody>
            <tr><td>Game goes to overtime</td><td className="num font-extrabold">{pctText(1 - pEq(s.ot, 0))}</td><td className="num">{fair(1 - pEq(s.ot, 0))}</td></tr>
            <tr><td>Lead changes</td><td className="num font-extrabold" colSpan={2}>{pmfMean(s.leadChanges).toFixed(1)} avg</td></tr>
            <tr><td>Largest lead, either team</td><td className="num font-extrabold" colSpan={2}>{pmfMean(s.maxLeadAny).toFixed(1)} avg</td></tr>
          </tbody></table>
        </Section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Ladder test="spread-ladder" title="Point spread" pmf={s.margin.G} start={-game.spreadHome} over={l => `${home.abbr} ${fmtSpread(-l)}`} under={l => `${away.abbr} ${fmtSpread(l)}`} hist histColor={home.color} aside={<span>{game.lineSource === 'espn' ? 'Market' : 'Sim'} line {home.abbr} {fmtSpread(game.spreadHome)}</span>} />
        <Ladder test="total-ladder" title="Game total" pmf={s.total.G} start={game.total} over={l => `Over ${l}`} under={l => `Under ${l}`} hist aside={<span>{game.lineSource === 'espn' ? 'Market' : 'Sim'} line {game.total}</span>} />
        <Ladder title={`${home.city} team total`} pmf={s.home.G} over={l => `Over ${l}`} under={l => `Under ${l}`} histColor={home.color} hist />
        <Ladder title={`${away.city} team total`} pmf={s.away.G} over={l => `Over ${l}`} under={l => `Under ${l}`} histColor={away.color} hist />
      </div>

      <Section title={isCbb() ? 'Halves' : 'Halves and quarters'} aside={<Pills<Period> label="Period" value={per} onChange={setPer} options={((isCbb() ? ['H1', 'H2'] : ['H1', 'H2', 'Q1', 'Q2', 'Q3', 'Q4']) as Period[]).map(p => ({ id: p, label: p }))} />}>
        <div className="grid gap-5 p-4 lg:grid-cols-3">
          <div>
            <div className="label mb-1">{PERIOD_LABEL[per]} winner</div>
            <table className="tbl"><tbody>
              <tr><td className="font-semibold">{home.abbr}</td><td><Prob p={pw.home} strong /></td></tr>
              <tr><td className="font-semibold">{away.abbr}</td><td><Prob p={pw.away} strong /></td></tr>
              <tr><td className="text-mute">Tie</td><td><Prob p={pw.tie} /></td></tr>
            </tbody></table>
            <div className="mt-2 text-[12px] text-mute">Sim points: {home.abbr} {pmfMean(s.home[per]).toFixed(1)}, {away.abbr} {pmfMean(s.away[per]).toFixed(1)}</div>
          </div>
          <Ladder key={`m${per}`} title={`${per} spread`} pmf={s.margin[per]} start={mid(s.margin[per])} over={l => `${home.abbr} ${fmtSpread(-l)}`} under={l => `${away.abbr} ${fmtSpread(l)}`} rows={5} />
          <Ladder key={`t${per}`} title={`${per} total`} pmf={s.total[per]} over={l => `Over ${l}`} under={l => `Under ${l}`} rows={5} />
        </div>
      </Section>

      <div className="grid gap-5 lg:grid-cols-3">
        {!isCbb() && <Section title="Highest scoring quarter">
          <table className="tbl"><tbody>{hq.map((p, i) => <tr key={i}><td className="font-semibold">Q{i + 1}</td><td><Prob p={p} strong /></td></tr>)}</tbody></table>
          <Note>Ties are split between the quarters involved. A tie for the top spot happens {pctText(s.highQuarterTie, 0)} of the time.</Note>
        </Section>}
        <Section title="Race to points">
          <table className="tbl"><thead><tr><th>Race</th><th>{home.abbr}</th><th>{away.abbr}</th></tr></thead><tbody>
            {RACE_TO.map((r, k) => { const [h, a] = s.race[k]; return <tr key={r}><td className="font-semibold">First to {r}</td><td><Prob p={h / s.n} /></td><td><Prob p={a / s.n} /></td></tr> })}
          </tbody></table>
        </Section>
        <Section title="Winning margin">
          <table className="tbl"><thead><tr><th>Range</th><th>{home.abbr} wins by</th><th>{away.abbr} wins by</th></tr></thead><tbody>
            {buckets.map((b, i) => <tr key={i}><td className="font-semibold">{MARGIN_BUCKETS[i][1] >= 99 ? `${b.lo}+` : `${b.lo} to ${b.hi}`}</td><td><Prob p={b.home} /></td><td><Prob p={b.away} /></td></tr>)}
          </tbody></table>
        </Section>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Ladder title="Largest lead, either team" pmf={s.maxLeadAny} over={l => `Over ${l}`} under={l => `Under ${l}`} rows={5} />
        <Ladder title="Lead changes" pmf={s.leadChanges} over={l => `Over ${l}`} under={l => `Under ${l}`} rows={5} />
      </div>
      <p className="px-1 text-[12px] text-mute">Game line comparisons use the DraftKings line when one is posted. Median total {pmfQuantile(s.total.G, 0.5)}, {pAtLeast(s.margin.G, 1) > 0.5 ? home.abbr : away.abbr} favoured in the sim.</p>
    </div>
  )
}
