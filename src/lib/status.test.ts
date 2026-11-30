import { describe, expect, it } from 'vitest'
import { announcedSits, espnInjuryComment, extractAnnouncedStarters, isAnnouncedStarter, isNonInjuryOut, isOutStatus, ownCommentSaysSits, statusChip } from './status'
import { injuryLevel } from '../data/espnParse'
import { applyTeamLineup, defaultIn } from '../nfl/lineup'
import type { NflRosterRow } from '../nfl/bundle'
import type { TeamSim } from '../nfl/types'

describe('availability words', () => {
  it('reads every suspension spelling, PUP, NFI and reserve lists as Out, case insensitive', () => {
    for (const s of ['Suspension', 'Suspended', 'SUSPENDED', 'suspension', 'Susp', 'susp.', 'Reserve/Suspended', 'Reserve/Suspended List', 'PUP', 'Physically Unable to Perform', 'Reserve/PUP', 'Non-Football Injury', 'Non Football Illness', 'NFI-R? Non-football', 'Out', 'out', 'Injured Reserve', 'IR', 'Doubtful', 'Reserve/COVID-19'])
      expect(isOutStatus(s), s).toBe(true)
    for (const s of ['Questionable', 'Probable', 'Day-To-Day', 'Active', '', 'Outside linebacker note', 'Irregular'])
      expect(isOutStatus(s), s).toBe(false)
  })
  it('the NBA parse reads a suspension as out, without ESPN\'s Out word', () => {
    expect(injuryLevel('Suspension', 'Suspended 5 games')).toBe('out')
    expect(injuryLevel('Suspended', '')).toBe('out')
    expect(isNonInjuryOut('Day-To-Day')).toBe(false)
    expect(injuryLevel('Day-To-Day', 'is questionable for Friday')).toBe('questionable')
    expect(injuryLevel('Out', '')).toBe('out')
  })
  it('chips are readable', () => {
    expect(statusChip('Suspension')).toBe('Suspended')
    expect(statusChip('Reserve/Suspended')).toBe('Suspended')
    expect(statusChip('Injured Reserve')).toBe('IR')
    expect(statusChip('Non-Football Injury')).toBe('NFI')
    expect(statusChip('Questionable')).toBe('Questionable')
  })
  it('a suspended NFL player is Out by default and the next man up plays', () => {
    const p = (id: string, pos: 'QB' | 'RB' | 'WR' | 'TE' | 'K', tgt = 0.1, rush = 0) => ({ id, name: id, pos, tgt, rush, rzTgt: tgt, glRush: rush, catchMult: 1, ycMult: 1, ypcMult: 1, compMult: 1, intMult: 1, sackMult: 1, scramMult: 1, fgMult: 1, gp: 10, nDb: 0, nTgt: 0, nCar: 0 })
    const rows: NflRosterRow[] = ['qb', 'rb1', 'rb2', 'wr1', 'wr2', 'wr3', 'wr4', 'wr5', 'te1', 'te2', 'k'].map(id => ({ id, name: id, pos: id.replace(/\d/g, '').toUpperCase(), status: id === 'wr1' ? 'Suspension' : 'Active', slot: '' }))
    const sim = { abbr: 'T', qb: p('qb', 'QB'), rbs: [p('rb1', 'RB', 0.1, 0.6), p('rb2', 'RB', 0.05, 0.3)], rec: ['wr2', 'wr3', 'wr4', 'wr5'].map(id => p(id, 'WR')).concat([p('te1', 'TE'), p('te2', 'TE')]), k: p('k', 'K') } as unknown as TeamSim
    expect(defaultIn('wr1', sim, rows)).toBe(false)
    const back = applyTeamLineup(sim, rows, { off: [p('wr1', 'WR', 0.3)], def: [] }, { wr1: 'in' })
    expect(back.rec[0].id).toBe('wr1')
  })
})


const WATSON_LONG = "Since Watson reported concussion symptoms Tuesday, he didn't practice Wednesday and Thursday before being limited Friday and earning a questionable tag for Week 9 action. Head coach Todd Monken relayed to Kelsey Russo of the Browns' official site Friday that Shedeur Sanders will be the team's starting quarterback Sunday, so some possibilities for Watson this weekend are active as the backup or inactive as the emergency third QB."
const SANDERS_SHORT = "Sanders will start at quarterback Sunday against the Saints, Scott Petrak of the Elyria Chronicle-Telegram reports."
const WENTZ_SHORT = "Wentz is stated to start Monday night's game against the Bills, Ian Rapoport of NFL Network reports."

describe('announced starters from ESPN notes', () => {
  it('reads Sanders as the announced starter and sits Questionable Watson', () => {
    expect(extractAnnouncedStarters(SANDERS_SHORT)).toEqual(['Sanders'])
    expect(isAnnouncedStarter(SANDERS_SHORT, 'Shedeur Sanders')).toBe(true)
    expect(isAnnouncedStarter(SANDERS_SHORT, 'Deshaun Watson')).toBe(false)
    expect(extractAnnouncedStarters(WATSON_LONG)).toContain('Shedeur Sanders')
    expect(ownCommentSaysSits(WATSON_LONG, 'Deshaun Watson')).toBe(true)
    const sits = announcedSits([
      { id: 'w', name: 'Deshaun Watson', pos: 'QB', team: 'CLE', status: 'Questionable', comment: espnInjuryComment({ shortComment: 'Watson (concussion) remains questionable.', longComment: WATSON_LONG }) },
      { id: 's', name: 'Shedeur Sanders', pos: 'QB', team: 'CLE', status: 'Active', comment: SANDERS_SHORT },
    ])
    expect(sits.has('w')).toBe(true)
    expect(sits.has('s')).toBe(false)
  })
  it('reads Wentz as stated to start, and does not sit him because Murray is already Out', () => {
    expect(isAnnouncedStarter(WENTZ_SHORT, 'Carson Wentz')).toBe(true)
    const sits = announcedSits([
      { id: 'm', name: 'Kyler Murray', pos: 'QB', team: 'MIN', status: 'Out', comment: 'Head coach Kevin O\'Connell said Saturday that Murray (hamstring) has been ruled out for Monday\'s game versus the Bills.' },
      { id: 'c', name: 'Carson Wentz', pos: 'QB', team: 'MIN', status: 'Active', comment: WENTZ_SHORT },
    ])
    expect(sits.has('c')).toBe(false)
  })
  it('ignores conditionals, practice notes and mere availability', () => {
    expect(extractAnnouncedStarters('If Watson cannot go, Sanders will start at quarterback Sunday.')).toEqual([])
    expect(isAnnouncedStarter('Watson will start practicing Wednesday.', 'Deshaun Watson')).toBe(false)
    expect(isAnnouncedStarter('Watson will be available to Green Bay\'s offense.', 'Christian Watson')).toBe(false)
    expect(ownCommentSaysSits('Watson will be available to Green Bay\'s offense.', 'Christian Watson')).toBe(false)
    expect(extractAnnouncedStarters('Sanders will start the season on IR.')).toEqual([])
  })
  it('a Questionable starter with no announcement stays in', () => {
    const sits = announcedSits([
      { id: 'q1', name: 'Lamar Jackson', pos: 'QB', team: 'BAL', status: 'Questionable', comment: 'Jackson (knee) is questionable for Sunday.' },
      { id: 'q2', name: 'Backup', pos: 'QB', team: 'BAL', status: 'Active' },
    ])
    expect(sits.size).toBe(0)
  })
})
