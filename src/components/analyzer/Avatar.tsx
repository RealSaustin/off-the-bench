import { useState } from 'react'
import { TeamDot } from '../../ui'

export function Avatar({ src, name, color, size = 44, team, logo }: { src?: string; name: string; color: string; size?: number; team?: string; logo?: string }) {
  const [bad, setBad] = useState(false)
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()
  const photo = src && !bad
  return (
    <span className="relative shrink-0" style={{ width: size, height: size }} data-testid="player-headshot">
    <span className="relative grid h-full w-full place-items-center overflow-hidden rounded-full border border-line" style={{ background: `radial-gradient(circle at 50% 35%, ${color}, #141414 92%)` }}>
      {photo
        ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} className="absolute bottom-0 left-1/2 h-[92%] w-auto max-w-none -translate-x-1/2 object-cover" />
        : team || logo
          ? <TeamDot abbr={team ?? ''} color={color} size={Math.round(size * 0.72)} logo={logo} />
          : <span className="display text-bone" style={{ fontSize: size * 0.36, textShadow: '1px 1px 0 rgba(0,0,0,.6)' }}>{ini}</span>}
    </span>
    {team && photo && logo && <span className="absolute -bottom-1 -right-1.5"><TeamDot abbr={team} color={color} size={Math.round(size * 0.46)} logo={logo} /></span>}
    </span>
  )
}
