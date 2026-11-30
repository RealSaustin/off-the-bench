import { describe, expect, it } from 'vitest'
import { sameStates } from './store'

// Regression: the NFL scoreboard effect used to re run on every answer (new states object -> new live slate -> effect again), a loop
// that kept the NFL page busy and starved route changes, so tapping Scores from the NFL Sims page never left it.
describe('sameStates', () => {
  it('treats an unchanged scoreboard answer as the same, so state is not replaced', () => {
    expect(sameStates({ a: 'pre', b: 'in' }, { b: 'in', a: 'pre' })).toBe(true)
  })
  it('sees a game moving or a game added', () => {
    expect(sameStates({ a: 'pre' }, { a: 'in' })).toBe(false)
    expect(sameStates({ a: 'pre' }, { a: 'pre', b: 'pre' })).toBe(false)
  })
})
