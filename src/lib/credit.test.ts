import { describe, expect, it } from 'vitest'
import { dropOutletCredit } from './credit'
describe('dropOutletCredit', () => {
  it('drops reporter credits for display', () => {
    expect(dropOutletCredit('Wilson (hand) is expected to miss four to six weeks, Shams Charania of ESPN reports.')).toBe('Wilson (hand) is expected to miss four to six weeks.')
    expect(dropOutletCredit('He will be re-evaluated in one week, Marc J. Spears of ESPN.com reports.')).toBe('He will be re-evaluated in one week.')
    expect(dropOutletCredit('Sidelined for 6-to-8 weeks, per Shams Charania of ESPN.')).toBe('Sidelined for 6-to-8 weeks.')
    expect(dropOutletCredit('Out for the season, according to ESPN.')).toBe('Out for the season.')
    expect(dropOutletCredit('Day to day.')).toBe('Day to day.')
    expect(dropOutletCredit(undefined)).toBe(undefined)
  })
})
