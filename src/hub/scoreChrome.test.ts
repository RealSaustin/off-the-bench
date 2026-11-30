import { describe, expect, it } from 'vitest'
import { autoGameDay, cbbFilterLabel, cfbFilterLabel, cfbSimEmptyText, compactDay, dashDay, isFcsFilter, matchCbbFilter, matchCfbFilter } from './scoreChrome'

const team = (p: { rank?: number; conf?: string; fbs?: boolean }) => p

describe('CFB filter matching', () => {
  const sec = team({ rank: 8, conf: '8', fbs: true })
  const b1g = team({ rank: 2, conf: '5', fbs: true })
  const mac = team({ conf: '15', fbs: true })
  const fcs = team({ conf: '31', fbs: false })

  it('keeps Top 25 games when either side is ranked 1-25', () => {
    expect(matchCfbFilter(sec, mac, 'top25')).toBe(true)
    expect(matchCfbFilter(mac, fcs, 'top25')).toBe(false)
    expect(matchCfbFilter(b1g, sec, 'top25')).toBe(true)
  })
  it('treats All FBS as the whole FBS board, including FBS vs FCS', () => {
    expect(matchCfbFilter(mac, fcs, 'fbs')).toBe(true)
    expect(matchCfbFilter(sec, b1g, 'fbs')).toBe(true)
  })
  it('keeps FCS games when at least one side is FCS', () => {
    expect(matchCfbFilter(mac, fcs, 'fcs')).toBe(true)
    expect(matchCfbFilter(sec, b1g, 'fcs')).toBe(false)
  })
  it('keeps a conference when either side belongs to it', () => {
    expect(matchCfbFilter(sec, mac, '8')).toBe(true)
    expect(matchCfbFilter(mac, fcs, '8')).toBe(false)
    expect(matchCfbFilter(mac, fcs, '31')).toBe(true)
  })
  it('labels pills and conferences the way Scores does', () => {
    expect(cfbFilterLabel('top25')).toBe('Top 25')
    expect(cfbFilterLabel('fbs')).toBe('FBS')
    expect(cfbFilterLabel('8')).toBe('SEC')
    expect(cfbFilterLabel('5')).toBe('Big Ten')
    expect(cfbFilterLabel('fcs')).toBe('FCS')
    expect(cfbFilterLabel('20')).toBe('Big Sky')
  })
  it('treats the FCS pill and FCS conferences as FCS filters', () => {
    expect(isFcsFilter('fcs')).toBe(true)
    expect(isFcsFilter('20')).toBe(true)
    expect(isFcsFilter('31')).toBe(true)
    expect(isFcsFilter('fbs')).toBe(false)
    expect(isFcsFilter('top25')).toBe(false)
    expect(isFcsFilter('8')).toBe(false)
  })
  it('explains why the sims FCS pill is empty, and points at another week when FBS vs FCS is on the slate', () => {
    expect(cfbSimEmptyText({ filter: 'fcs' })).toBe("FCS vs FCS games aren't simmed. An FBS team playing FCS shows up here when one is on this week's slate.")
    expect(cfbSimEmptyText({ filter: 'fcs', otherWeeks: [12] })).toBe("FCS vs FCS games aren't simmed. Week 12 has FBS vs FCS games.")
    expect(cfbSimEmptyText({ filter: '20', otherWeeks: [12, 13] })).toBe("FCS vs FCS games aren't simmed. Weeks 12 and 13 have FBS vs FCS games.")
    expect(cfbSimEmptyText({ filter: 'top25', day: 'all' })).toBe('No Top 25 games left to play this week.')
    expect(cfbSimEmptyText({ filter: '8', day: '20261114' })).toBe('No SEC games left to play on that day.')
  })
})

describe('game-day default', () => {
  it('picks today when that day has games, else the next day, else all week', () => {
    expect(autoGameDay(['20261110', '20261111', '20261114'], '20261110')).toBe('20261110')
    expect(autoGameDay(['20261114', '20261115'], '20261112')).toBe('20261114')
    expect(autoGameDay(['20261110', '20261111'], '20261116')).toBe('all')
    expect(autoGameDay([], '20261110')).toBe('all')
  })
  it('defaults to all week when today is empty but earlier days already have games', () => {
    // Saturday NFL: Thursday final + Sunday slate, today has no game
    expect(autoGameDay(['20261112', '20261115', '20261116'], '20261114')).toBe('all')
    expect(autoGameDay(['20261110', '20261111', '20261114'], '20261112')).toBe('all')
    // No earlier games: still jump to the next day
    expect(autoGameDay(['20261115', '20261116'], '20261114')).toBe('20261115')
  })
  it('can prefer the whole week so a midweek FCS view does not hide Saturday', () => {
    expect(autoGameDay(['20261113', '20261114'], '20261111', true)).toBe('all')
    expect(autoGameDay(['20261113', '20261114'], '20261113', true)).toBe('20261113')
    expect(autoGameDay(['20261113', '20261114'], '20261111', false)).toBe('20261113')
    expect(autoGameDay([], '20261111', true)).toBe('all')
  })
  it('converts between dashed and compact day keys', () => {
    expect(compactDay('2026-11-14')).toBe('20261114')
    expect(dashDay('20261114')).toBe('2026-11-14')
  })
})

describe('CBB filter matching', () => {
  const sec = { rank: 4, conf: '23' }
  const acc = { rank: 12, conf: '2' }
  const mid = { conf: '14' }
  it('keeps Top 25 games when either side is ranked', () => {
    expect(matchCbbFilter(sec, mid, 'top25')).toBe(true)
    expect(matchCbbFilter(mid, mid, 'top25')).toBe(false)
    expect(matchCbbFilter(acc, sec, 'top25')).toBe(true)
  })
  it('treats All D1 as the whole baked board', () => {
    expect(matchCbbFilter(mid, mid, 'd1')).toBe(true)
    expect(matchCbbFilter(sec, acc, 'd1')).toBe(true)
  })
  it('keeps a conference when either side belongs to it', () => {
    expect(matchCbbFilter(sec, mid, '23')).toBe(true)
    expect(matchCbbFilter(mid, mid, '23')).toBe(false)
    expect(matchCbbFilter(mid, { conf: '23' }, '23')).toBe(true)
  })
  it('labels pills and conferences', () => {
    expect(cbbFilterLabel('top25')).toBe('Top 25')
    expect(cbbFilterLabel('d1')).toBe('D1')
    expect(cbbFilterLabel('23')).toBe('SEC')
    expect(cbbFilterLabel('7')).toBe('Big Ten')
  })
})
