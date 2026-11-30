import { useState } from 'react'
import type { User } from './session'

/** Google photo when there is one, else the first letter on brand orange */
export function Avatar({ user, size = 32 }: { user: User; size?: number }) {
  const [bad, setBad] = useState(false)
  const letter = (user.name || user.email || '?').trim().charAt(0).toUpperCase()
  if (user.avatar && !bad && /^https:\/\//.test(user.avatar)) return <img src={user.avatar} alt="" width={size} height={size} referrerPolicy="no-referrer" onError={() => setBad(true)} className="shrink-0 rounded-full object-cover ring-2 ring-brand/40" style={{ width: size, height: size }} />
  return <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#4db3ff] to-[#0077c2] font-extrabold text-[#111]" style={{ width: size, height: size, fontSize: size * .42 }}>{letter}</span>
}
