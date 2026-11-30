import { describe, expect, it, beforeEach } from 'vitest'
import { DEFAULT_ODDS, evAt, getUserLine, parseAmerican, parseLine, prune, saveUserLine, userLineKey } from './userLine'

class Mem { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null } setItem(k: string, v: string) { this.m.set(k, v) } removeItem(k: string) { this.m.delete(k) } clear() { this.m.clear() } }

beforeEach(() => {
  const g = globalThis as unknown as { window?: unknown; localStorage?: unknown }
  const ls = new Mem()
  const w = (g.window ?? {}) as Record<string, unknown>
  w.localStorage = ls
  w.dispatchEvent = () => true
  if (!g.window) g.window = w
  ;(g.window as Record<string, unknown>).localStorage = ls
  ;(g.window as Record<string, unknown>).dispatchEvent = () => true
  if (typeof (globalThis as { CustomEvent?: unknown }).CustomEvent === 'undefined') (globalThis as Record<string, unknown>).CustomEvent = class { constructor(public type: string, public init?: unknown) {} }
})

describe('user lines', () => {
  it('parses American odds as typed', () => {
    expect(parseAmerican('-110')).toBe(-110)
    expect(parseAmerican('+105')).toBe(105)
    expect(parseAmerican('105')).toBe(105)
    expect(parseAmerican('even')).toBe(100)
    expect(parseAmerican('50')).toBeUndefined()
    expect(parseAmerican('abc')).toBeUndefined()
    expect(parseAmerican('')).toBeUndefined()
  })
  it('parses a line to a tenth and rejects negatives', () => {
    expect(parseLine('24.5')).toBe(24.5)
    expect(parseLine('24,5')).toBe(24.5)
    expect(parseLine('7.25')).toBe(7.3)
    expect(parseLine('-1')).toBeUndefined()
    expect(parseLine('x')).toBeUndefined()
  })
  it('EV at -110 is negative at 50% and zero at the break even', () => {
    const a = evAt(0.5, 0, DEFAULT_ODDS)
    expect(a.breakEven).toBeCloseTo(110 / 210, 6)
    expect(a.ev).toBeCloseTo(0.5 * (100 / 110) - 0.5, 6)
    expect(evAt(110 / 210, 0, -110).ev).toBeCloseTo(0, 6)
    expect(evAt(0.6, 0, 100).ev).toBeCloseTo(0.2, 6)
  })
  it('a push refunds the stake', () => {
    // 45% win, 10% push, 45% loss at even money is exactly break even
    expect(evAt(0.45, 0.1, 100).ev).toBeCloseTo(0, 6)
  })
  it('saves, reads and resets per sport, player and market', () => {
    const k = userLineKey('NBA', '123', 'pts')
    expect(getUserLine(k)).toBeUndefined()
    saveUserLine(k, { line: 24.5, odds: -115 }, 1000)
    expect(getUserLine(k)).toEqual({ line: 24.5, odds: -115, at: 1000 })
    expect(getUserLine(userLineKey('CBB', '123', 'pts'))).toBeUndefined()
    saveUserLine(k, null, 2000)
    expect(getUserLine(k)).toBeUndefined()
  })
  it('prunes stale entries and caps the store', () => {
    const now = 100 * 24 * 3600_000
    const s: Record<string, { line: number; at: number }> = { old: { line: 1, at: 0 } }
    for (let i = 0; i < 500; i++) s[`k${i}`] = { line: i, at: now - i }
    const out = prune(s, now)
    expect(out.old).toBeUndefined()
    expect(Object.keys(out).length).toBe(400)
    expect(out.k0).toBeDefined()
    expect(out.k499).toBeUndefined()
  })
})
