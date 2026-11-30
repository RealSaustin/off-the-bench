import { describe, expect, it } from 'vitest'
import { bypassGateHash, shouldShowGate } from './gate'

describe('welcome gate decision', () => {
  it('shows for a signed-out first visit to home', () => {
    expect(shouldShowGate({ user: false, guest: false, hash: '#/' })).toBe(true)
    expect(shouldShowGate({ user: false, guest: false, hash: '' })).toBe(true)
    expect(shouldShowGate({ user: false, guest: false, hash: '#' })).toBe(true)
  })
  it('never shows when a session is already on the device', () => {
    expect(shouldShowGate({ user: true, guest: false, hash: '#/' })).toBe(false)
    expect(shouldShowGate({ user: true, guest: false, hash: '#/scores' })).toBe(false)
  })
  it('does not return after Continue as guest, until sign-out clears that flag', () => {
    expect(shouldShowGate({ user: false, guest: true, hash: '#/' })).toBe(false)
  })
  it('does not block a password reset link', () => {
    expect(bypassGateHash('#/more?reset=abcToken')).toBe(true)
    expect(shouldShowGate({ user: false, guest: false, hash: '#/more?reset=abcToken' })).toBe(false)
    expect(shouldShowGate({ user: false, guest: false, hash: '#/more', search: '?reset=abc' })).toBe(false)
  })
  it('does not block a shared slip or any non-home route', () => {
    expect(shouldShowGate({ user: false, guest: false, hash: '#/?slip=nba-1' })).toBe(false)
    expect(shouldShowGate({ user: false, guest: false, hash: '#/nba/research?slip=1' })).toBe(false)
    expect(shouldShowGate({ user: false, guest: false, hash: '#/scores/nba/401' })).toBe(false)
    expect(shouldShowGate({ user: false, guest: false, hash: '#/nba' })).toBe(false)
    expect(shouldShowGate({ user: false, guest: false, hash: '#/more' })).toBe(false)
  })
  it('does not block the static Privacy and Terms pages', () => {
    expect(bypassGateHash('', '/privacy/')).toBe(true)
    expect(bypassGateHash('', '/terms/')).toBe(true)
    expect(shouldShowGate({ user: false, guest: false, hash: '', pathname: '/privacy/' })).toBe(false)
  })
})
