import { describe, expect, it } from 'vitest'
import { linkedTab, openingTab, statusTab } from './gameTab'

describe('game page opening tab', () => {
  it('opens pregame on the preview, live on Feed and final on Recap', () => {
    expect(statusTab('pre')).toBe('game')
    expect(statusTab('in')).toBe('feed')
    expect(statusTab('post')).toBe('recap')
    expect(statusTab(undefined)).toBe('game')
  })
  it('keeps a tab named in the link', () => {
    expect(linkedTab('?tab=away')).toBe('away')
    expect(linkedTab('tab=feed')).toBe('feed')
    expect(linkedTab('?tab=bogus')).toBeNull()
    expect(openingTab('post', 'feed')).toBe('feed')
    expect(openingTab('in', 'game')).toBe('game')
  })
  it('falls back when the linked tab is not there yet', () => {
    expect(openingTab('pre', 'recap')).toBe('game')
    expect(openingTab('in', null)).toBe('feed')
  })
})
