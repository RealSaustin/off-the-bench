import { slip, slipKey, useSlip, type SlipLeg } from './slip'

/** Dock button on the prop sheet: adds the prop at the shown line and side, or takes it off */
export default function SlipButton({ leg }: { leg: (() => Omit<SlipLeg, 'k' | 'addedAt'>) | null }) {
  const legs = useSlip()
  if (!leg) return null
  const l = leg()
  const k = slipKey(l)
  const on = legs.find(x => x.k === k)
  const same = on && on.line === l.line
  return (
    <button type="button" data-testid="slip-add" aria-pressed={!!same}
      onClick={() => { if (same) slip.remove(k); else slip.add({ ...l, k, addedAt: Date.now() }) }}
      className={`shrink-0 rounded-full border px-3 py-3 text-[11px] font-extrabold tracking-[0.06em] ${same ? 'border-white/40 bg-white/[.12] text-bone' : 'border-white/20 text-bone'}`}>
      {same ? 'ON SLIP' : on ? 'UPDATE SLIP' : '+ SLIP'}
    </button>
  )
}
