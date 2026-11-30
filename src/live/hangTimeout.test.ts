import { describe, expect, it, vi } from 'vitest'
import { LiveClient } from './client'

const U = (n: number) => `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?n=${n}`
const ok = (j: unknown) => ({ ok: true, status: 200, json: async () => j }) as unknown as Response

describe('LiveClient under iOS-style hung requests', () => {
  it('rejects a fetch that ignores abort and frees its slot', async () => {
    vi.useFakeTimers()
    const fetchFn = vi.fn((u: string) => u.includes('n=1') ? new Promise<Response>(() => {}) : Promise.resolve(ok({ u })))
    const c = new LiveClient({ fetchFn: fetchFn as unknown as typeof fetch, concurrency: 1, timeoutMs: 1000 })
    const hung = c.getJson(U(1)); const next = c.getJson(U(2))
    const h = expect(hung).rejects.toThrow('did not answer in time')
    await vi.advanceTimersByTimeAsync(1001)
    await h
    await expect(next).resolves.toEqual({ u: U(2) })
    vi.useRealTimers()
  })
  it('rejects when the body read never finishes', async () => {
    vi.useFakeTimers()
    const fetchFn = vi.fn(async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) }) as unknown as Response)
    const c = new LiveClient({ fetchFn: fetchFn as unknown as typeof fetch, timeoutMs: 500 })
    const p = expect(c.getJson(U(3))).rejects.toThrow('did not answer in time')
    await vi.advanceTimersByTimeAsync(501)
    await p
    vi.useRealTimers()
  })
  it('still returns a slow answer that lands inside the timeout', async () => {
    vi.useFakeTimers()
    const fetchFn = vi.fn(() => new Promise<Response>(r => setTimeout(() => r(ok({ late: true })), 400)))
    const c = new LiveClient({ fetchFn: fetchFn as unknown as typeof fetch, timeoutMs: 1000 })
    const p = c.getJson(U(4))
    await vi.advanceTimersByTimeAsync(401)
    await expect(p).resolves.toEqual({ late: true })
    vi.useRealTimers()
  })
})
