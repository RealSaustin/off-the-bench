import { describe, expect, it } from 'vitest'
import { addDayKey, cardDay, dayKeyOf, isFinished, isFutureDay, NBA_GAME_MS, openDays, pickDay, todayKey } from './days'
import { gamesOfSel, nflOptions } from '../nfl/picker'
import { rollForward } from '../live/merge'
import { LiveClient } from '../live/client'
import type { NflSlateGame } from '../nfl/bundle'
import type { Game } from '../types'

// Thu Oct 29 2026, 9:30 AM in Denver (15:30 UTC)
const NOW = Date.parse('2026-10-29T15:30:00Z')
const g = (id: string, tip: string) => ({ id, tip })

describe('slate days (America/Denver)', () => {
  it('keys a late game by the Denver date, not UTC', () => {
    expect(dayKeyOf('2026-10-30T02:00:00Z')).toBe('2026-10-29') // 8 PM Thursday in Denver
    expect(todayKey(NOW)).toBe('2026-10-29')
    expect(addDayKey('2026-10-31', 1)).toBe('2026-11-01')
  })
  it('drops a finished day and never defaults to a past one', () => {
    const games = [g('yday', '2026-10-29T01:00:00Z'), g('a', '2026-10-29T23:00:00Z'), g('b', '2026-10-31T00:00:00Z'), g('c', '2026-11-01T01:00:00Z')]
    const days = openDays(games, x => x.tip, x => isFinished(x.tip, undefined, NOW, NBA_GAME_MS), NOW)
    expect(days.map(d => d.key)).toEqual(['2026-10-29', '2026-10-30', '2026-10-31'])
    expect(days[0].name).toBe('Today')
    expect(pickDay(days, null)).toBe('2026-10-29')
    expect(pickDay(days, '2026-10-28')).toBe('2026-10-29')
    expect(pickDay(days, '2026-10-31')).toBe('2026-10-31')
  })
  it('rolls to tomorrow once every game today is final', () => {
    const games = [g('a', '2026-10-29T23:00:00Z'), g('b', '2026-10-30T01:30:00Z'), g('c', '2026-10-31T00:00:00Z')]
    const late = Date.parse('2026-10-30T05:30:00Z') // 11:30 PM Thursday in Denver
    const state: Record<string, 'post' | undefined> = { a: 'post', b: 'post' }
    const days = openDays(games, x => x.tip, x => isFinished(x.tip, state[x.id], late, NBA_GAME_MS), late)
    expect(days.map(d => d.key)).toEqual(['2026-10-30'])
    expect(days[0].name).toBe('Tomorrow')
  })
  it('trusts ESPN over the clock', () => {
    expect(isFinished('2026-10-29T10:00:00Z', 'in', NOW, NBA_GAME_MS)).toBe(false)
    expect(isFinished('2026-10-29T23:00:00Z', 'post', NOW, NBA_GAME_MS)).toBe(true)
    expect(isFutureDay('2026-10-31T00:00:00Z', NOW)).toBe(true)
    expect(isFutureDay('2026-10-30T02:00:00Z', NOW)).toBe(false)
    expect(cardDay('2026-10-30T23:00:00Z', NOW)).toBe('Tomorrow')
    expect(cardDay('2026-11-08T18:00:00Z', NOW)).toBe('Sun, Nov 8')
  })
})

describe('NFL week and day picker', () => {
  const ng = (id: string, week: number, kickoff: string) => ({ id, week, kickoff }) as NflSlateGame
  const games = [ng('1', 8, '2026-10-30T00:15:00Z'), ng('2', 8, '2026-11-01T18:00:00Z'), ng('3', 8, '2026-11-01T21:25:00Z'), ng('4', 9, '2026-11-06T01:15:00Z'), ng('5', 9, '2026-11-08T18:00:00Z')]
  it('groups the current and next week by day', () => {
    const o = nflOptions(games, NOW)
    expect(o.map(x => x.label)).toEqual(['Week 8', 'Week 9'])
    expect(o[0].options.map(x => x.id)).toEqual(['w8', 'd:2026-10-29', 'd:2026-11-01'])
    expect(o[0].options[1].label).toBe('Today · Thu, Oct 29 · 1 game')
    expect(o[1].options[0].label).toBe('Week 9 · all 2 games')
  })
  it('maps a pick to its games', () => {
    expect(gamesOfSel(games, 'w9').map(x => x.id)).toEqual(['4', '5'])
    expect(gamesOfSel(games, 'd:2026-11-01').map(x => x.id)).toEqual(['2', '3'])
    expect(gamesOfSel(games, null)).toEqual([])
  })
})

describe('roll forward from ESPN when the build is stale', () => {
  const ev = (id: string, date: string, home: string, away: string, state = 'pre') => ({ id, date, status: { type: { state } }, competitions: [{ competitors: [{ homeAway: 'home', team: { abbreviation: home } }, { homeAway: 'away', team: { abbreviation: away } }] }] })
  const boards: Record<string, unknown> = {
    '20261029': { events: [ev('9', '2026-10-30T01:00Z', 'BOS', 'NYK', 'post')] },
    '20261030': { events: [ev('10', '2026-10-31T00:00Z', 'DEN', 'BOS'), ev('11', '2026-10-31T00:00Z', 'GSW', 'XXX')] },
  }
  const client = new LiveClient({ fetchFn: (async (url: string) => { const d = new URL(url).searchParams.get('dates')!; return new Response(JSON.stringify(boards[d] ?? { events: [] }), { status: 200, headers: { 'content-type': 'application/json' } }) }) as typeof fetch })
  it('adds upcoming games between teams with profiles, with rest from the day before', async () => {
    const r = await rollForward([] as Game[], new Set(['DEN', 'BOS', 'GS']), ['2026-10-29', '2026-10-30'], client)
    expect(r.games.map(x => x.id)).toEqual(['10'])
    expect(r.games[0]).toMatchObject({ homeId: 'DEN', awayId: 'BOS', restHome: 1, restAway: 0, lineSource: 'sim' })
  })
})
