import { describe, expect, it } from 'vitest'
import { cleanSlugs, polyOdds, slimEvents } from './poly'

const A = 'nba-nyk-phx-2026-12-31'
const ev = (markets: unknown[], x = {}) => [{ slug: A, closed: false, markets, ...x }]
const ml = { question: 'Knicks vs. Suns', sportsMarketType: 'moneyline', outcomes: '["Knicks","Suns"]', clobTokenIds: '["1","2"]', bestBid: 0.44, bestAsk: 0.46 }

describe('cleanSlugs', () => {
  it('keeps only real game slugs, unique and sorted', () => {
    expect(cleanSlugs(`${A},nba-lal-nop-2026-12-31,${A},who-wins-2028,../x,nba-a-b-2026-1-1`)).toEqual(['nba-lal-nop-2026-12-31', A])
    expect(cleanSlugs(null)).toEqual([])
  })
})
describe('slimEvents', () => {
  it('reads full game markets and drops everything else', () => {
    const r = slimEvents(ev([ml, { ...ml, sportsMarketType: 'spreads', line: -3.5 }, { ...ml, sportsMarketType: 'first_half_totals', line: 110.5 }, { ...ml, sportsMarketType: 'totals' }, { ...ml, bestBid: 0 }, { ...ml, closed: true }, { ...ml, outcomes: 'nope' }]))
    expect(r[A].map(m => [m.k, m.line])).toEqual([['moneyline', null], ['spreads', -3.5]])
    expect(r[A][0]).toMatchObject({ o: ['Knicks', 'Suns'], t: ['1', '2'], bid: 0.44, ask: 0.46 })
  })
  it('skips closed events and bad bodies', () => {
    expect(slimEvents(ev([ml], { closed: true }))).toEqual({})
    expect(slimEvents({ error: 1 })).toEqual({})
  })
})
describe('polyOdds', () => {
  it('asks for the named games and throws when the source is down', async () => {
    let u = ''
    const ok = (async (x: string) => { u = x; return new Response(JSON.stringify(ev([ml]))) }) as unknown as typeof fetch
    expect((await polyOdds([A], ok, 5)).at).toBe(5)
    expect(u).toContain('slug=' + A)
    await expect(polyOdds([A], (async () => new Response('', { status: 500 })) as unknown as typeof fetch)).rejects.toThrow('gamma 500')
  })
})
