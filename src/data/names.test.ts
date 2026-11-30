import { describe, expect, it } from 'vitest'
import { matchName, normName } from './names'

const roster = (names: string[]) => names.map((n, i) => ({ name: n, value: i }))

describe('name matching', () => {
  it('strips accents, punctuation and suffixes', () => {
    expect(normName('Nikola Jokić')).toBe('nikola jokic')
    expect(normName('Luka Dončić')).toBe('luka doncic')
    expect(normName("De'Aaron Fox")).toBe('deaaron fox')
    expect(normName('Jaime Jaquez Jr.')).toBe('jaime jaquez')
    expect(normName('P.J. Washington')).toBe('pj washington')
    expect(normName('Shai Gilgeous-Alexander')).toBe('shai gilgeous alexander')
    expect(normName('Gary Trent Jr')).toBe('gary trent')
  })
  it('matches across spelling differences', () => {
    const r = roster(['Nicolas Claxton', 'Cameron Johnson', 'Moritz Wagner', 'Carlton Carrington', 'Egor Dëmin', 'Alexandre Sarr', 'Jaren Jackson Jr.', 'Herbert Jones'])
    expect(matchName('Nic Claxton', r)).toBe(0)
    expect(matchName('Cam Johnson', r)).toBe(1)
    expect(matchName('Moe Wagner', r)).toBe(2)
    expect(matchName('Bub Carrington', r)).toBe(3)
    expect(matchName('Egor Demin', r)).toBe(4)
    expect(matchName('Alex Sarr', r)).toBe(5)
    expect(matchName('Jaren Jackson', r)).toBe(6)
    expect(matchName('Herb Jones', r)).toBe(7)
  })
  it('does not confuse relatives on the same roster', () => {
    const r = roster(['Jaren Jackson Jr.', 'Trayce Jackson-Davis', 'GG Jackson II'])
    expect(matchName('Jaren Jackson Jr.', r)).toBe(0)
    expect(matchName('Trayce Jackson-Davis', r)).toBe(1)
    expect(matchName('Gregory Jackson', r)).toBe(2)
    expect(matchName('Brandon Jackson', r)).toBeNull()
  })
  it('returns null for strangers', () => {
    expect(matchName('Michael Jordan', roster(['Jordan Poole', 'Mike Conley']))).toBeNull()
  })
})
