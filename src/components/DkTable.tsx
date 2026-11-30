import { dkEdges } from '../live/merge'
import { fmtAmerican } from '../lib/odds'
import { pctText } from '../markets'
import { EdgeBadge, EvText, Note, Section } from '../ui'
import type { DkLines } from '../types'
import type { Pmf } from '../sim/pmf'

/**
 * The book line against the sim, one table for every sport: market, line, the book's actual price and the win rate it needs, the sim chance, the no
 * vig book chance, how far apart the two are (market disagreement), and the model EV at the actual price. No price is ever made up: a side ESPN
 * gives no price for shows none.
 */
export default function DkTable({ s, dk, home, away, provider = 'DraftKings', note }: { s: { homeWin: number; tie?: number; margin: { G: Pmf }; total: { G: Pmf } }; dk: DkLines; home: string; away: string; provider?: string; note?: string }) {
  const rows = dkEdges(s, dk, [home, away])
  const short = provider === 'DraftKings' ? 'DK' : provider
  return (
    <Section title={`${provider} vs the sim`} aside={<span data-testid="dk-aside">Lines as posted</span>}>
      <div className="overflow-x-auto">
        <table className="tbl" data-testid="dk-table">
          <thead><tr><th>Market</th><th>Line</th><th>{short} price</th><th title="Win rate the offered price needs, vig included">Needs</th><th>Sim</th><th>{short} no vig</th><th title="Sim chance minus the no vig market chance. Disagreement, not a return.">Sim vs mkt</th><th title="Average return per $1 at the offered price if the sim were right, pushes refunded">Model EV</th></tr></thead>
          <tbody>
            {rows.map(r => {
              const isMl = r.label.endsWith('moneyline')
              return (
                <tr key={r.label}>
                  <td>{r.label}</td>
                  <td className="num">{isMl ? '' : r.line}</td>
                  <td className="num">{r.price === undefined ? (isMl ? r.line : <span className="text-mute">no price</span>) : fmtAmerican(r.price)}</td>
                  <td className="num text-soft">{r.breakEven === null ? '' : pctText(r.breakEven)}</td>
                  <td className="num font-bold" title={r.push > 0 ? `Push ${pctText(r.push)} (stake back), left out of this chance` : undefined}>{pctText(r.sim)}{r.push >= 0.005 && <span className="ml-1 text-[10.5px] font-normal text-mute">push {pctText(r.push, 0)}</span>}</td>
                  <td className="num">{r.dk === null ? <span className="text-mute" title={r.note}>no price</span> : pctText(r.dk)}</td>
                  <td>{r.edge === null ? '' : <EdgeBadge edge={r.edge} title={`Sim chance minus the ${provider} chance with the vig removed. Market disagreement, not a return and not a proven edge.`} />}</td>
                  <td>{r.ev === null ? '' : <EvText ev={r.ev} />}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Note>Sim vs mkt is the sim chance minus {provider}' chance with the vig removed: how far apart the two are, not a return. Model EV is what $1 would return on average at the price actually offered if the sim were right, with a push (whole number line, or an NFL tie on the moneyline) returning the stake. Needs is the win rate that price requires, vig included. Our backtests find the closing line closer than the sim, so none of this is a proven edge. Where no price is posted for a side, nothing is shown rather than a guess. These are the posted numbers for {provider} and can lag the book by a minute or more.{note ? ` ${note}` : ''}</Note>
    </Section>
  )
}
