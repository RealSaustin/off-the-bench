import { useState } from 'react'

const KEY = 'otb:intro:v1'
const read = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }

/** The raccoon intro is off by default so the app opens straight to the games. Turning it on plays it once per launch (never with Reduce Motion). */
export function IntroToggle() {
  const [on, setOn] = useState(read)
  const flip = () => { const v = !on; try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY) } catch { /* private mode */ } setOn(v) }
  return (
    <div className="panel flex items-center gap-3 !rounded-[16px] px-3.5 py-3" data-testid="intro-toggle">
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-bold text-bone">Raccoon intro on launch</div>
        <div className="text-[12px] text-mute">Plays the short animation when the app opens. Skipped with Reduce Motion.</div>
      </div>
      <button type="button" role="switch" aria-checked={on} onClick={flip} data-testid="intro-switch"
        className={`relative h-[28px] w-[48px] shrink-0 rounded-full transition-colors ${on ? 'bg-brand' : 'bg-white/[.14]'}`}>
        <span className={`absolute top-[3px] h-[22px] w-[22px] rounded-full bg-white transition-[left] ${on ? 'left-[23px]' : 'left-[3px]'}`} />
      </button>
    </div>
  )
}
