import { beforeEach, describe, expect, it } from 'vitest'
import { defaultSportOrder, moveSport, resetSportOrder, resetSportOrderCache, setSportOrder, sportOrder } from './sportOrder'
import { replaceFavLeagues } from './favorites'

class Mem { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null } setItem(k: string, v: string) { this.m.set(k, v) } removeItem(k: string) { this.m.delete(k) } clear() { this.m.clear() } }

beforeEach(() => {
  const g = globalThis as unknown as { localStorage?: unknown; window?: unknown }
  const ls = new Mem()
  g.localStorage = ls
  if (g.window && typeof g.window === 'object') (g.window as { localStorage?: unknown }).localStorage = ls
  resetSportOrderCache()
  replaceFavLeagues([])
  resetSportOrder()
  resetSportOrderCache()
})

describe('sport order', () => {
  it('defaults to favorite leagues first, then the rest', () => {
    expect(defaultSportOrder()).toEqual(['nba', 'cbb', 'nfl', 'cfb'])
    replaceFavLeagues(['nfl', 'cfb'])
    resetSportOrderCache()
    expect(sportOrder()).toEqual(['nfl', 'cfb', 'nba', 'cbb'])
  })
  it('moves a sport up or down and reset restores the default', () => {
    setSportOrder(['nfl', 'nba', 'cbb', 'cfb'])
    expect(moveSport('nba', -1)).toEqual(['nba', 'nfl', 'cbb', 'cfb'])
    expect(sportOrder()).toEqual(['nba', 'nfl', 'cbb', 'cfb'])
    resetSportOrder()
    resetSportOrderCache()
    expect(sportOrder()).toEqual(['nba', 'cbb', 'nfl', 'cfb'])
  })
})

  it('returns the same array reference when nothing changed, so Scores does not loop', () => {
    const a = sportOrder()
    const b = sportOrder()
    expect(a).toBe(b)
  })
