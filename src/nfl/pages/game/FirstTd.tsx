import { useState } from 'react'
import { fair, pctText } from '../../../markets'
import { pmfMean } from '../../../sim/pmf'
import { Note, Section, StatBox, TeamDot } from '../../../ui'
import PmfHist from '../../../components/PmfHist'
import { tdAtLeast } from '../../markets'
import { tcolor } from '../../lib'
import type { NflSlateGame } from '../../bundle'
import type { NflSummary } from '../../summary'

export default function FirstTd({ game, sim: s }: { game: NflSlateGame; sim: NflSummary }) {
  const [all, setAll] = useState(false)
  const { home, away } = game
  const n = s.n
  const teamOf = (t: number) => (t === 0 ? home : away)
  const rows = s.players.filter(p => p.pos !== 'K' && (s.firstTd[p.id] || p.stats.tds)).map(p => ({
    p, first: (s.firstTd[p.id] ?? 0) / n, last: (s.lastTd[p.id] ?? 0) / n, any: tdAtLeast(p, 1), two: tdAtLeast(p, 2),
  })).sort((a, b) => b.first - a.first)
  const shown = all ? rows : rows.slice(0, 14)
  const typeName = ['Touchdown', 'Field goal', 'Safety or defensive score']
  const hq = s.highQuarter
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatBox tone="orange" label={`${home.abbr} scores first`} value={pctText(s.firstTeam[0], 1)} sub={`Fair ${fair(s.firstTeam[0])}`} />
        <StatBox tone="cream" label={`${away.abbr} scores first`} value={pctText(s.firstTeam[1], 1)} sub={`Fair ${fair(s.firstTeam[1])}`} />
        <StatBox label="First score is a TD" value={pctText(s.firstType[0], 1)} sub={`Field goal ${pctText(s.firstType[1], 1)}`} />
        <StatBox label="No touchdown at all" value={pctText(s.firstTdTeam[2], 1)} sub={`Mean ${pmfMean(s.tdTotal).toFixed(1)} TDs`} />
      </div>

      <Section title="First touchdown scorer" aside={<span>Last and anytime shown beside it</span>}>
        <table className="tbl tbl-stack" data-key-label="First TD" data-testid="first-td-table">
          <thead><tr><th>Player</th><th>First TD</th><th>Fair</th><th>Last TD</th><th>Anytime</th><th>Fair</th><th>2+ TDs</th></tr></thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.p.id}>
                <td className="!whitespace-normal font-semibold">{r.p.name} <span className="text-[11px] text-mute">{teamOf(r.p.team).abbr} {r.p.pos}</span>{r.p.status && <span className="ml-1 text-[10.5px] text-brand">{r.p.status}</span>}</td>
                <td className="num font-bold">{pctText(r.first)}</td><td className="num text-mute">{fair(r.first)}</td>
                <td className="num">{pctText(r.last)}</td>
                <td className="num font-bold">{pctText(r.any)}</td><td className="num text-mute">{fair(r.any)}</td>
                <td className="num">{pctText(r.two)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > 14 && <div className="border-t border-line p-2 text-center"><button className="pill" onClick={() => setAll(a => !a)}>{all ? 'Show the top 14' : `Show all ${rows.length}`}</button></div>}
        <Note>First touchdown scorer is the first touchdown of the game by any player, so a defensive touchdown is not counted for a player here. Rows may not add to 100% because a game can have no touchdown, a defensive or special teams touchdown, or a scorer outside the modeled lineup. Probabilities under 1 in 3,000 are noise at 10,000 sims.</Note>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="First score of the game">
          <table className="tbl">
            <thead><tr><th>First score</th><th>Overall</th><th>{home.abbr}</th><th>{away.abbr}</th></tr></thead>
            <tbody>
              {typeName.map((t, k) => (
                <tr key={t}><td className="font-semibold">{t}</td><td className="num font-bold">{pctText(s.firstType[k])}</td><td className="num">{pctText(s.firstTypeBy[0][k])}</td><td className="num">{pctText(s.firstTypeBy[1][k])}</td></tr>
              ))}
              <tr><td className="font-semibold">First touchdown by team</td><td className="num text-mute">{pctText(1 - s.firstTdTeam[2])}</td><td className="num">{pctText(s.firstTdTeam[0])}</td><td className="num">{pctText(s.firstTdTeam[1])}</td></tr>
            </tbody>
          </table>
          <Note>Columns {home.abbr} and {away.abbr} show the chance that team scores first with that kind of score. The last row is the team that scores the first touchdown, which can differ from the team that scores first.</Note>
        </Section>
        <Section title="Highest scoring quarter" aside={<span>Ties split evenly</span>}>
          <div className="space-y-2 px-4 py-4">
            {hq.map((p, i) => (
              <div key={i} className="flex items-center gap-3"><span className="display-num w-8 text-[18px]">Q{i + 1}</span><div className="h-3 flex-1 overflow-hidden rounded-full border border-line bg-ink-950"><div className="h-full rounded-full bg-brand" style={{ width: `${p * 100 * 2}%` }} /></div><span className="num w-[84px] text-right text-[13px] font-bold">{pctText(p)} <span className="text-[10.5px] text-mute font-normal">{fair(p)}</span></span></div>
            ))}
          </div>
          <Note>The fourth quarter scores most often because of trailing teams, hurry up offense and overtime-bound drives.</Note>
        </Section>
      </div>
      <Section title="Touchdowns in the game"><div className="px-3 py-3"><PmfHist pmf={s.tdTotal} side="none" /></div></Section>
    </div>
  )
}
