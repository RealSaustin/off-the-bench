/** Compact, spreadsheet-style box score: every ESPN column, scroll right, sticky names, bold leaders, team totals. Tap a row to share. */
import { useMemo, useState } from 'react'
import type { GameDetail, Sport } from './espn'
import { boxSections } from './boxTable'
import { Crest } from './ui'

const TIP = 'otb-box-tip-v1'
const tipSeen = () => { try { return localStorage.getItem(TIP) === '1' } catch { return false } }

export function BoxTable({ d, side, sport, onSide, onShare, empty }: { d: GameDetail; side: 'away' | 'home'; sport: Sport; onSide(s: 'away' | 'home'): void; onShare?: (id: string, group?: string) => void; empty: React.ReactNode }) {
  const g = d.game!
  const t = d.box.find(b => b.side === side)
  const { sections, dnp } = useMemo(() => (t ? boxSections(t, sport) : { sections: [], dnp: [] }), [t, sport])
  const [tip, setTip] = useState(() => !tipSeen())
  const close = () => { setTip(false); try { localStorage.setItem(TIP, '1') } catch { /* private mode */ } }
  return (
    <div className="space-y-3" data-testid="box-table">
      <div className="flex items-center gap-2">
        <div className="inline-flex rounded-full bg-white/[.06] p-0.5" role="radiogroup" aria-label="Team">
          {(['away', 'home'] as const).map(s => {
            const tm = s === 'home' ? g.home : g.away
            return (
              <button key={s} type="button" role="radio" aria-checked={side === s} onClick={() => onSide(s)} data-testid={`box-team-${s}`}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-bold ${side === s ? 'bg-white/[.14] text-bone' : 'text-mute hover:text-soft'}`}>
                <Crest side={tm} size={16} />{tm.abbr}
              </button>
            )
          })}
        </div>
      </div>
      {onShare && tip && sections.length > 0 && (
        <div className="flex items-start gap-2 rounded-[12px] border border-brand/30 bg-brand/[.08] px-3 py-2 text-[12.5px] text-bone" data-testid="box-tip">
          <span className="flex-1">Tap any player to share their line to TikTok, Reels or Stories.</span>
          <button type="button" onClick={close} aria-label="Dismiss tip" className="shrink-0 px-1 text-[15px] leading-none text-mute hover:text-bone" data-testid="box-tip-close">×</button>
        </div>
      )}
      {!sections.length ? empty : sections.map(sec => (
        <section key={sec.key} className="panel overflow-hidden p-0" data-testid="box-section">
          <div className="px-3 pb-1.5 pt-2.5 text-[10.5px] font-bold uppercase tracking-[.08em] text-[#6f7378]">{sec.title}</div>
          <div className="obx-scroll">
            <table className="obx">
              <thead>
                <tr>
                  <th className="obx-name" scope="col">Player</th>
                  {sec.labels.map((l, c) => <th key={c} scope="col" title={sec.descriptions?.[c]}>{l}</th>)}
                </tr>
              </thead>
              <tbody>
                {sec.rows.map((r, i) => (
                  <tr key={r.a.id || i} className={onShare ? 'obx-tap' : ''} onClick={onShare && r.a.id ? () => onShare(r.a.id, sec.groupKey) : undefined} data-testid="box-row"
                    tabIndex={onShare ? 0 : undefined} onKeyDown={onShare && r.a.id ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onShare(r.a.id, sec.groupKey) } } : undefined}
                    aria-label={onShare ? `Share ${r.a.short}'s line` : undefined}>
                    <th className="obx-name" scope="row">
                      <span className="obx-nm">{r.a.short || r.a.name}</span>
                      {r.a.pos && <span className="obx-pos">{r.a.pos}</span>}
                    </th>
                    {sec.labels.map((_, c) => <td key={c} className={sec.leaders.get(c)?.includes(i) ? 'obx-lead' : ''}>{r.stats[c] || '–'}</td>)}
                  </tr>
                ))}
                {sec.totals && (
                  <tr className="obx-total" data-testid="box-total">
                    <th className="obx-name" scope="row"><span className="obx-nm">Team</span></th>
                    {sec.labels.map((_, c) => <td key={c}>{sec.totals![c] || ''}</td>)}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {dnp.length > 0 && (
        <div className="panel px-3 py-2.5 text-[12px] text-mute" data-testid="box-dnp">
          <span className="font-bold uppercase tracking-[.06em] text-[#6f7378]">Did not play</span>{' '}
          {dnp.map((a, i) => <span key={a.id}>{i ? ' · ' : ''}<span className="text-soft">{a.short}</span>{a.reason ? ` (${a.reason.replace(/^DNP-?/i, '').toLowerCase()})` : ''}</span>)}
        </div>
      )}
    </div>
  )
}
