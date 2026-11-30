import { clockSec, isFootball, type Play, type Sport } from './espn'
import type { SideKey } from './viz'

/** Who scored on this play: prefer ESPN's team, else the scoreboard delta vs the previous play. */
export function scoringSideOf(p: Play, plays: Play[]): SideKey | undefined {
  if (p.team) return p.team
  const i = plays.findIndex(x => x.id === p.id)
  const prev = i >= 0 ? plays[i + 1] : undefined
  if (!prev) return undefined
  if (p.homeScore > prev.homeScore) return 'home'
  if (p.awayScore > prev.awayScore) return 'away'
  return undefined
}

export function isTouchdown(p: Play): boolean {
  return !!p.scoring && /touchdown/i.test(`${p.type} ${p.text}`)
}
export function isFieldGoal(p: Play): boolean {
  return !!p.scoring && /field goal/i.test(`${p.type} ${p.text}`) && !/missed|blocked|no good/i.test(p.text)
}
export function isSafety(p: Play): boolean {
  return !!p.scoring && /safety/i.test(`${p.type} ${p.text}`)
}
/** Defensive / special-teams TD (pick-six, scoop-and-score, return TD). */
export function isDefensiveTd(p: Play): boolean {
  if (!isTouchdown(p)) return false
  const t = `${p.type} ${p.text}`
  return /intercept|pick.?six|fumble|punt return|kick(?:off)? return|blocked.*(punt|field)|scoop/i.test(t)
}

/**
 * With the live page's swapped field (away endzone on the left), the endzone the scoring team
 * attacks: home → left (away EZ), away → right (home EZ). Safety is the opposite (own EZ).
 * Returns SVG x for a ~15-wide flash rect.
 */
export function endzoneFlashX(scoring: SideKey, kind: 'attack' | 'own' = 'attack'): number {
  const left = -5, right = 90
  if (kind === 'own') return scoring === 'home' ? right : left
  return scoring === 'home' ? left : right
}

export type CelebrateKind = 'td' | 'pick6' | 'gw' | 'buzzer' | 'fg'

const regPeriods = (sport: Sport) => (sport === 'cbb' ? 2 : 4)

/** Clutch window for a walk-off / game-winner call. */
function isClutch(p: Play, sport: Sport): boolean {
  const reg = regPeriods(sport)
  if (p.period < reg) return false
  const sec = clockSec(p.clock)
  if (isFootball(sport)) return p.period > reg || sec <= 60
  // Basketball: last ~10 seconds of Q4 / OT
  return p.period > reg || sec <= 10
}

/**
 * The play id of a game-winner when the data is clear: the last go-ahead score by the eventual
 * winner that sits in the clutch window and held to the final. Returns null when tied, ambiguous,
 * or the decisive score was earlier.
 */
export function gameWinnerPlayId(plays: Play[], sport: Sport, finalHome: number, finalAway: number): string | null {
  if (finalHome === finalAway || plays.length < 2) return null
  const winner: SideKey = finalHome > finalAway ? 'home' : 'away'
  // Chronological (oldest first); app stores newest first
  const chrono = [...plays].reverse()
  let prevH = 0, prevA = 0
  let lastGoAhead: Play | null = null
  for (const p of chrono) {
    if (!p.scoring) continue
    const scored: SideKey | undefined =
      p.homeScore > prevH && p.homeScore - prevH >= (p.awayScore - prevA) ? 'home'
        : p.awayScore > prevA ? 'away'
          : p.team
    if (!scored) { prevH = p.homeScore; prevA = p.awayScore; continue }
    const beforeLead: SideKey | null =
      prevH > prevA ? 'home' : prevA > prevH ? 'away' : null
    const afterLead: SideKey | null =
      p.homeScore > p.awayScore ? 'home' : p.awayScore > p.homeScore ? 'away' : null
    const goAhead = afterLead === scored && beforeLead !== scored
    if (goAhead && scored === winner) lastGoAhead = p
    prevH = p.homeScore
    prevA = p.awayScore
  }
  if (!lastGoAhead || !isClutch(lastGoAhead, sport)) return null
  // Football: walk-off is TD or FG (not XP / safety)
  if (isFootball(sport) && !(isTouchdown(lastGoAhead) || isFieldGoal(lastGoAhead))) return null
  // Basketball: a made basket or FT that took the lead
  if (!isFootball(sport) && !lastGoAhead.scoring) return null
  return lastGoAhead.id
}

/** Buzzer-beater: a make with ≤2.0 on the clock at the end of any period. */
export function isBuzzerBeater(p: Play, sport: Sport): boolean {
  if (isFootball(sport) || !p.scoring || !p.shooting) return false
  if (/free throw/i.test(`${p.type} ${p.text}`)) return false
  return clockSec(p.clock) <= 2
}

/** Which celebration (if any) to show for the focused play. Game winner wins over TD/buzzer. */
export function celebrateKindOf(p: Play | undefined, sport: Sport, gwId: string | null): CelebrateKind | null {
  if (!p) return null
  if (gwId && p.id === gwId) return 'gw'
  if (isFootball(sport)) {
    if (isDefensiveTd(p)) return 'pick6'
    if (isTouchdown(p)) return 'td'
    if (isFieldGoal(p) && isClutch(p, sport)) return 'fg'
    return null
  }
  if (isBuzzerBeater(p, sport)) return 'buzzer'
  return null
}
