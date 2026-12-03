import { describe, expect, it } from 'vitest'
import { bypassGateHash, shouldShowGate } from './gate'

describe('welcome gate decision', () => {
  it('never covers Home for a signed-out first visit (guests go straight to the games)', () => {
    expect(shouldShowGate({ user: false, guest: false, hash: '#/' })).toBe(false)
    expect(shouldShowGate({ user: false, guest: false, hash: '' })).toBe(false)
    expect(shouldShowGate({ user: false, guest: false, hash: '#' })).toBe(false)
  })
  it('never shows on launch for a signed-in or guest device either', () => {
    expect(shouldShowGate({ user: true, guest: false, hash: '#/' })).toBe(false)
    expect(shouldShowGate({ user: false, guest: true, hash: '#/' })).toBe(false)
  })
  it('still recognises deep links (reset, shared slip, other routes, Privacy and Terms)', () => {
    expect(bypassGateHash('#/?reset=abc')).toBe(true)
    expect(bypassGateHash('#/?slip=1')).toBe(true)
    expect(bypassGateHash('#/scores')).toBe(true)
    expect(bypassGateHash('', '/privacy/')).toBe(true)
    expect(bypassGateHash('#/')).toBe(false)
  })
})
