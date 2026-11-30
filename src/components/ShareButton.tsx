import { useState } from 'react'
import { shareCard, type ShareCard } from '../lib/shareCard'

/** One-tap share of a branded card. `card` is built on tap so it reads the latest values. */
export function ShareButton({ card, name, label = 'Share', className = '' }: { card: () => ShareCard; name: string; label?: string; className?: string }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  return (
    <button type="button" data-testid="share-btn" disabled={busy} className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/[.08] px-3 text-[12.5px] font-semibold text-bone hover:bg-white/[.14] disabled:opacity-60 ${className}`}
      onClick={async () => { setBusy(true); try { const r = await shareCard(card(), name); setNote(r === 'downloaded' ? 'Saved' : r === 'copied' ? 'Copied' : '') } catch { setNote('Could not make the card') } finally { setBusy(false); setTimeout(() => setNote(''), 2500) } }}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></svg>
      {busy ? 'Making card' : note || label}
    </button>
  )
}
