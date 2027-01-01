import { describe, expect, it } from 'vitest'
import { oddsGate } from './cron'

describe('oddsGate', () => {
  it('spaces four boards asked for at once by more than 5 seconds', async () => {
    const waits: number[] = []
    const gate = oddsGate(6_500, 42_000, () => 1_000, async ms => { waits.push(ms) })
    await Promise.all([gate(), gate(), gate(), gate()])
    expect(waits).toEqual([6_500, 13_000, 19_500])
  })
  it('stops handing out slots before the next minute starts', async () => {
    const gate = oddsGate(6_500, 42_000, () => 1_000, async () => {})
    let ok = 0
    for (let i = 0; i < 12; i++) if (await gate()) ok++
    expect(ok).toBe(7)
  })
  it('does not make a late request wait for time that already passed', async () => {
    let t = 0
    const waits: number[] = []
    const gate = oddsGate(6_500, 42_000, () => t, async ms => { waits.push(ms) })
    await gate()
    t = 20_000
    await gate()
    expect(waits).toEqual([])
  })
})
