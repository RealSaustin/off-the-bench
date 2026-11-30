import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseInjuryReport } from '../live/status'
import { applyLiveStatuses } from './liveStatus'
import { applyTeamLineup, type TeamBench } from './lineup'
import type { NflRosterRow, NflSlateGame } from './bundle'
import type { NflPlayer, NflPos, TeamSim } from './types'

const INJ = 'data/injuries/nfl/2026-11-07.json'
const p = (id: string, name: string, pos: NflPos, extra: Partial<NflPlayer> = {}): NflPlayer => ({
  id, name, pos, tgt: 0, rush: 0, rzTgt: 0, glRush: 0, catchMult: 1, ycMult: 1, ypcMult: 1, compMult: pos === 'QB' ? 1.05 : 1,
  intMult: 1, sackMult: 1, scramMult: 1, fgMult: 1, gp: 8, nDb: pos === 'QB' ? 400 : 0, nTgt: 0, nCar: 0, ...extra,
})
const row = (id: string, name: string, pos: string, status: string): NflRosterRow => ({ id, name, pos, status, slot: pos.toLowerCase() })
function team(abbr: string, qb: NflPlayer, backup: NflPlayer): { sim: TeamSim; rows: NflRosterRow[]; bench: TeamBench } {
  const rec = [p(abbr + '-wr1', 'WR1', 'WR'), p(abbr + '-wr2', 'WR2', 'WR'), p(abbr + '-wr3', 'WR3', 'WR'), p(abbr + '-wr4', 'WR4', 'WR'), p(abbr + '-te1', 'TE1', 'TE'), p(abbr + '-te2', 'TE2', 'TE')]
  const rbs = [p(abbr + '-rb1', 'RB1', 'RB'), p(abbr + '-rb2', 'RB2', 'RB')]
  const k = p(abbr + '-k', 'K', 'K')
  const sim = { abbr, pace: 1, passLogit: 0, games: 8, off: { comp: 1, yc: 1, int: 1, sack: 1, scram: 1, rush: 1, press: 1 }, def: { comp: 1, yc: 1, int: 1, sack: 1, scram: 1, rush: 1, press: 1 }, tend: {} as TeamSim['tend'], qb, rbs, rec, k } as TeamSim
  const rows = [row(qb.id, qb.name, 'QB', qb.status || 'Active'), row(backup.id, backup.name, 'QB', backup.status || 'Active'), ...rbs.map(x => row(x.id, x.name, 'RB', 'Active')), ...rec.map(x => row(x.id, x.name, x.pos, 'Active')), row(k.id, k.name, 'K', 'Active')]
  return { sim, rows, bench: { off: [backup], def: [] } }
}

describe.skipIf(!existsSync(INJ))('announced NFL starters from the Nov 7 2026 injury file', () => {
  const raw = JSON.parse(readFileSync(INJ, 'utf8'))
  const map = parseInjuryReport(raw.injuries).rows
  const watson = Object.values(map).find(r => r.name === 'Deshaun Watson' && r.team === 'CLE')
  const sanders = Object.values(map).find(r => r.name === 'Shedeur Sanders' && r.team === 'CLE')
  const murray = Object.values(map).find(r => r.name === 'Kyler Murray' && r.team === 'MIN')
  const wentz = Object.values(map).find(r => r.name === 'Carson Wentz' && r.team === 'MIN')

  it('parses both QBs with their long notes', () => {
    expect(watson?.status).toBe('Questionable')
    expect(sanders?.status).toBe('Active')
    expect(watson?.comment ?? '').toMatch(/Shedeur Sanders will be the team's starting quarterback/i)
    expect(sanders?.comment ?? '').toMatch(/Sanders will start at quarterback/i)
  })

  it('starts Sanders, not Questionable Watson, when the backup is announced', () => {
    expect(watson && sanders).toBeTruthy()
    const cle = team('CLE', p(watson!.id, watson!.name, 'QB', { nDb: 718, status: 'Questionable' }), p(sanders!.id, sanders!.name, 'QB', { nDb: 80, compMult: 0.92 }))
    const no = team('NO', p('no-qb', 'Saints QB', 'QB'), p('no-qb2', 'Saints QB2', 'QB'))
    const g = {
      id: 'cle-no', home: { abbr: 'NO' }, away: { abbr: 'CLE' },
      depth: { home: no.rows, away: cle.rows },
      homeSim: no.sim, awaySim: cle.sim,
      bench: { home: no.bench, away: cle.bench },
      injuries: [{ team: 'away', id: watson!.id, name: watson!.name, pos: 'QB', status: 'Questionable' }],
    } as unknown as NflSlateGame
    const live = applyLiveStatuses(g, map)
    expect(live.lineup[watson!.id]).toBe('out')
    const t = applyTeamLineup(cle.sim, live.game.depth.away, cle.bench, live.lineup)
    expect(t.qb.id).toBe(sanders!.id)
    expect(t.qb.name).toBe('Shedeur Sanders')
  })

  it('still starts Wentz when Murray is Out', () => {
    expect(murray && wentz).toBeTruthy()
    expect(murray!.status).toBe('Out')
    const min = team('MIN', p(murray!.id, murray!.name, 'QB'), p(wentz!.id, wentz!.name, 'QB', { nDb: 300, compMult: 0.96 }))
    const buf = team('BUF', p('buf-qb', 'Bills QB', 'QB'), p('buf-qb2', 'Bills QB2', 'QB'))
    const g = {
      id: 'buf-min', home: { abbr: 'MIN' }, away: { abbr: 'BUF' },
      depth: { home: min.rows, away: buf.rows },
      homeSim: min.sim, awaySim: buf.sim,
      bench: { home: min.bench, away: buf.bench },
      injuries: [{ team: 'home', id: murray!.id, name: murray!.name, pos: 'QB', status: 'Active' }],
    } as unknown as NflSlateGame
    const live = applyLiveStatuses(g, map)
    expect(live.lineup[murray!.id]).toBe('out')
    const t = applyTeamLineup(min.sim, live.game.depth.home, min.bench, live.lineup)
    expect(t.qb.id).toBe(wentz!.id)
    expect(t.qb.name).toBe('Carson Wentz')
  })
})
