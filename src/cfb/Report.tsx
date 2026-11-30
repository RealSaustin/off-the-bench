import { useEffect, useState } from 'react'
import { PageHead, Note } from '../ui'
import { loadNflReport } from '../nfl/store'

interface Split {
  label: string
  games: number
  winAcc?: number
  dkWinAcc?: number
  brier?: number
  marginMAE?: number
  totalMAE?: number
  totalBias?: number
  ats?: number
  nWithLine?: number
  propOver?: Record<string, { over: number; n: number }>
}

interface CfbReportFile {
  builtAt: number
  method: string
  n: number
  blend?: { margin: number; total: number }
  totalShift?: number
  splits: Split[]
  notes?: string[]
}

function pct(x?: number) { return x == null ? '—' : `${(x * 100).toFixed(1)}%` }
function num(x?: number, d = 2) { return x == null ? '—' : x.toFixed(d) }

export default function CfbReport() {
  const [r, setR] = useState<CfbReportFile | null | undefined>(undefined)
  useEffect(() => { loadNflReport<CfbReportFile>().then(v => setR(v)) }, [])
  if (r === undefined) return <div className="panel p-6 text-soft">Loading the model report…</div>
  if (r === null) return <div className="panel p-6 text-soft">The CFB model report has not been built yet. Run <code>npx tsx scripts/cfb-validate.ts</code>, then <code>npx tsx scripts/bake.ts cfb</code>.</div>
  return (
    <div>
      <PageHead kicker="Model report · CFB" title={<>How good is it, <span className="text-brand">honestly?</span></>}>
        <p>{r.method} Built {new Date(r.builtAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} with {r.n.toLocaleString()} sims per game.</p>
      </PageHead>
      {r.blend && <p className="mt-3 text-[13px] text-soft">Displayed sims blend {r.blend.margin} of the way toward the DK spread and {r.blend.total} toward the total when a line exists{r.totalShift ? `, then shift totals by ${r.totalShift > 0 ? '+' : ''}${r.totalShift}` : ''}.</p>}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {r.splits.map(s => (
          <div key={s.label} className="panel p-4">
            <h3 className="display-sm text-[16px]">{s.label}</h3>
            <p className="mt-1 text-[12px] text-mute">{s.games} games{s.nWithLine != null ? ` · ${s.nWithLine} with a DK line` : ''}</p>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[13px]">
              <div><dt className="text-mute">Winner (sim)</dt><dd className="font-semibold text-bone">{pct(s.winAcc)}</dd></div>
              <div><dt className="text-mute">Winner (DK)</dt><dd className="font-semibold text-bone">{pct(s.dkWinAcc)}</dd></div>
              <div><dt className="text-mute">Brier</dt><dd className="font-semibold text-bone">{num(s.brier, 3)}</dd></div>
              <div><dt className="text-mute">ATS</dt><dd className="font-semibold text-bone">{pct(s.ats)}</dd></div>
              <div><dt className="text-mute">Margin MAE</dt><dd className="font-semibold text-bone">{num(s.marginMAE)}</dd></div>
              <div><dt className="text-mute">Total MAE</dt><dd className="font-semibold text-bone">{num(s.totalMAE)}</dd></div>
              <div><dt className="text-mute">Total bias</dt><dd className="font-semibold text-bone">{s.totalBias == null ? '—' : `${s.totalBias > 0 ? '+' : ''}${s.totalBias.toFixed(2)}`}</dd></div>
            </dl>
            {s.propOver && (
              <div className="mt-3 text-[12.5px] text-soft">
                Prop over-median: {Object.entries(s.propOver).map(([k, v]) => `${k} ${(v.n ? (100 * v.over / v.n) : 0).toFixed(1)}% (n=${v.n})`).join(' · ')}
              </div>
            )}
          </div>
        ))}
      </div>
      {(r.notes ?? []).map(n => <Note key={n}>{n}</Note>)}
    </div>
  )
}
