import { fair, pctText } from '../markets'
import { evAt } from '../research/userLine'
import { EvText } from '../research/LineEditor'
const C_OVER = '#34d982'
const C_UNDER = '#ff4d4d'
import { CONF_LABEL, type PropsPred } from './model'

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))

/**
 * The standalone Props model chance, shown next to (never blended with) the sim.
 * Over/Under is the side the parent already has selected. EV only when the caller
 * says the user entered a line (or a real book line is present).
 */
export default function PropsModelCard({
  pred, side, line, showEv, odds, compact = false, bothSides = false, testId = 'props-model',
}: {
  pred: PropsPred
  side?: 'over' | 'under'
  line: number
  showEv?: boolean
  odds?: number
  compact?: boolean
  bothSides?: boolean
  testId?: string
}) {
  if (!pred.ok) {
    return (
      <div className="panel p-3" data-testid={testId}>
        <div className="label">Props model</div>
        <div className="mt-1 text-[13px] text-mute">Needs at least 5 logged games for this player.</div>
      </div>
    )
  }
  const shownSide = side ?? pred.side
  const p = shownSide === 'over' ? pred.pOver : pred.pUnder
  const sideCol = shownSide === 'over' ? C_OVER : C_UNDER
  const confTone = pred.confidence === 'strong' || pred.confidence === 'clear' ? 'text-bone' : 'text-soft'
  const drivers = pred.drivers
    .map(d => d.label)
    .slice(0, 3)
    .join(' · ')
  return (
    <div className="panel p-3" data-testid={testId}>
      <div className="flex items-baseline justify-between gap-2">
        <div className="label">Props model</div>
        <span className={`text-[11.5px] font-semibold ${confTone}`} data-testid="props-conf">{CONF_LABEL[pred.confidence]} {shownSide === 'over' ? 'over' : 'under'}</span>
      </div>
      {bothSides ? (
        <div className="mt-1 grid grid-cols-2 gap-3">
          <div>
            <div className="text-[12px] font-semibold text-mute">Over</div>
            <div className="display-num num text-[34px]" style={{ color: pred.pOver >= pred.pUnder ? C_OVER : undefined }} data-testid="props-p-over">{pctText(pred.pOver)}</div>
            <div className="num text-[12px] text-soft">fair {fair(pred.pOver)}</div>
          </div>
          <div>
            <div className="text-[12px] font-semibold text-mute">Under</div>
            <div className="display-num num text-[34px]" style={{ color: pred.pUnder > pred.pOver ? C_UNDER : undefined }} data-testid="props-p-under">{pctText(pred.pUnder)}</div>
            <div className="num text-[12px] text-soft">fair {fair(pred.pUnder)}</div>
          </div>
        </div>
      ) : (
      <div className="mt-1 flex items-baseline gap-2">
        <span className="display-num num text-[40px]" style={{ color: sideCol }} data-testid="props-p">{pctText(p, 0)}</span>
        <span className="text-[12px] text-mute">{shownSide === 'over' ? 'Over' : 'Under'} {fmt(line)} · fair {fair(p)}</span>
      </div>
      )}
      {drivers && <div className="mt-1.5 text-[12px] leading-snug text-soft" data-testid="props-drivers">{drivers}</div>}
      {showEv && odds !== undefined && (() => {
        const e = evAt(p, 0, odds)
        return <EvText ev={e.ev} breakEven={e.breakEven} odds={odds} p={p} testId="props-ev" says="props model says" />
      })()}
      {!compact && (
        <p className="mt-2 text-[11.5px] leading-snug text-mute">
          History only, not the sim. You can use both to decide. A lean is not a guarantee, and this has not been shown to beat a sportsbook.
          At a typical -110 price you need 52.4% just to break even.
        </p>
      )}
    </div>
  )
}
