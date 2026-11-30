import { describe, expect, it } from 'vitest'
import { periodMarks } from './moments'

describe('periodMarks', () => {
  it('marks period starts', () => {
    expect(periodMarks([{ period: 1 }, { period: 1 }, { period: 2 }, { period: 1 }, { period: 2 }, { period: 3 }, { period: 5 }], 'nba')).toEqual([{ i: 2, label: 'Q2' }, { i: 5, label: 'Q3' }, { i: 6, label: 'OT' }])
    expect(periodMarks([{ period: 1 }, { period: 2 }], 'cbb')).toEqual([{ i: 1, label: '2H' }])
  })
})
