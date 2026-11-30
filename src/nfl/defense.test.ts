import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { simulateGame } from './engine'
import { summarize } from './summary'
import { defRosterOf, defSlotFor } from './choreo'
import { applyStep, newBox, simulateLogged } from './replay'
import type { NflLeagueBundle, NflSlateBundle } from './bundle'
import { SI, type NflGameCtx, type NflPlay } from './types'

const slate = JSON.parse(fs.readFileSync('public/data/nfl/slate.json', 'utf8')) as NflSlateBundle
const league = (JSON.parse(fs.readFileSync('public/data/nfl/league.json', 'utf8')) as NflLeagueBundle).league
const g = slate.games.find(x => x.homeSim.dp && x.awaySim.dp) ?? slate.games[0]
const ctx: NflGameCtx = { id: g.id, home: g.homeSim, away: g.awaySim, league, roof: g.roof, wind: g.weather?.wind ?? 0, temp: g.weather?.temp ?? 60, neutral: g.neutral }
const bare: NflGameCtx = { ...ctx, home: { ...g.homeSim, dp: undefined }, away: { ...g.awaySim, dp: undefined }, league: { ...league, dcal: undefined } }

describe('defender credits', () => {
  it('the slate carries healthy defenders for both teams of the test game', () => {
    expect(g.homeSim.dp!.length).toBeGreaterThanOrEqual(11)
    expect(g.awaySim.dp!.length).toBeGreaterThanOrEqual(11)
    expect(league.dcal).toBeTruthy()
    for (const d of [...g.homeSim.dp!, ...g.awaySim.dp!]) {
      expect(d.sn).toBeGreaterThan(0); expect(d.sn).toBeLessThanOrEqual(1)
      expect(d.r.length).toBe(9)
      expect(d.r.every(x => x >= 0 && x < 0.2)).toBe(true)
      expect(d.status ?? '').not.toMatch(/^(out|injured reserve|doubtful)/i)
    }
  })
  it('does not change any game outcome or offensive stat', () => {
    const a = simulateGame(bare, 400, 21), b = simulateGame(ctx, 400, 21)
    expect(Array.from(b.home)).toEqual(Array.from(a.home))
    expect(Array.from(b.away)).toEqual(Array.from(a.away))
    for (const k of Object.keys(a.g)) expect(Array.from(b.g[k])).toEqual(Array.from(a.g[k]))
    // Every player the bare run has is in the credited run with the same offensive stats
    for (let i = 0; i < a.ids.length; i++) for (let s = 0; s < SI.dsk; s++) {
      const x = a.stat[i][s], y = b.stat[i][s]
      expect(!!x).toBe(!!y)
      if (x && y) expect(Array.from(y)).toEqual(Array.from(x))
    }
  })
  it('allocates exactly the engine team sacks, interceptions and tackles to defenders', () => {
    const n = 300
    const r = simulateGame(ctx, n, 5)
    const sum = (team: 0 | 1, st: keyof typeof SI) => { const out = new Int16Array(n); r.ids.forEach((_, i) => { if (r.teamOf[i] === team && i >= r.ids.length - (ctx.home.dp!.length + ctx.away.dp!.length)) { const a = r.stat[i][SI[st]]; if (a) for (let k = 0; k < n; k++) out[k] += a[k] } }); return out }
    for (let k = 0; k < n; k++) {
      expect(sum(0, 'dsk')[k]).toBe(r.g.sackA[k]); expect(sum(1, 'dsk')[k]).toBe(r.g.sackH[k])
      expect(sum(0, 'dint')[k]).toBe(r.g.intA[k]); expect(sum(1, 'dint')[k]).toBe(r.g.intH[k])
    }
    // Tackles plus assists per team game are in the real range (about 55 to 70 credited per game)
    let t = 0
    for (let k = 0; k < n; k++) t += sum(0, 'dtk')[k] + sum(1, 'dtk')[k]
    const per = t / n / 2
    expect(per).toBeGreaterThan(48); expect(per).toBeLessThan(82)
    for (let k = 0; k < n; k++) expect(sum(0, 'dsol')[k]).toBeLessThanOrEqual(sum(0, 'dtk')[k])
  })
  it('puts credited defenders in the play log and keeps the log identical across runs', () => {
    const a: NflPlay[] = [], b: NflPlay[] = []
    simulateGame(ctx, 1, 9, undefined, a); simulateGame(ctx, 1, 9, undefined, b)
    expect(b).toEqual(a)
    const names = new Set([...ctx.home.dp!, ...ctx.away.dp!].map(p => p.name))
    const sacks = a.filter(p => p.k === 'sack')
    for (const p of sacks) expect(names.has(p.dsack!)).toBe(true)
    for (const p of a) for (const nm of [p.dsolo, p.dsack, p.dint, p.dpd, p.dtfl, p.dff, ...(p.dast ?? [])]) if (nm) expect(names.has(nm)).toBe(true)
    expect(a.some(p => p.dsolo || p.dast)).toBe(true)
  })
  it('summarizes defenders as players with prop pmfs and team defense pmfs', () => {
    const r = simulateGame(ctx, 500, 3)
    const s = summarize(r, ctx.home, ctx.away)
    const d = s.players.filter(p => ['DL', 'LB', 'CB', 'S'].includes(p.pos))
    expect(d.length).toBe(ctx.home.dp!.length + ctx.away.dp!.length)
    expect(d.every(p => p.stats.dtk && p.stats.dsk && p.stats.dint)).toBe(true)
    expect(s.team.sacks[0].c.length).toBeGreaterThan(2)
  })
  it('falls back to no defender credits when a team has no defenders', () => {
    const half: NflGameCtx = { ...ctx, home: { ...g.homeSim, dp: undefined } }
    const r = simulateGame(half, 100, 4)
    expect(r.ids.length).toBe(simulateGame(bare, 1, 4).ids.length + ctx.away.dp!.length)
  })

  it('numbers eleven defenders by position and falls back to unnumbered without data', () => {
    for (const t of [g.homeSim, g.awaySim]) {
      const r = defRosterOf(t)
      expect(r.has).toBe(true)
      expect(r.names.every(Boolean)).toBe(true)
      expect(new Set(r.names).size).toBe(11)
      const grp = (i: number) => r.posOf.get(r.names[i])
      for (const i of [7, 8]) expect(['CB', 'S']).toContain(grp(i))
      expect(r.nums.filter(n => n !== undefined).length).toBeGreaterThanOrEqual(9)
      // a credited backup takes a slot of his own position group
      const backup = t.dp!.find(d => !r.byName.has(d.name))!
      const slot = defSlotFor(r, backup.name, new Set())
      expect([[0, 1, 2, 3], [4, 5, 6], [7, 8], [9, 10]].find(a => a.includes(slot))).toEqual(({ DL: [0, 1, 2, 3], LB: [4, 5, 6], CB: [7, 8], S: [9, 10] } as const)[backup.g])
    }
    const none = defRosterOf({ ...g.homeSim, dp: undefined })
    expect(none.has).toBe(false)
    expect(none.nums.every(n => n === undefined)).toBe(true)
  })
  it('names credited defenders in the replay text and the running box', () => {
    const rp = simulateLogged(ctx, 31)
    const names = new Set([...ctx.home.dp!, ...ctx.away.dp!].map(p => p.name))
    const credited = rp.steps.filter(s => s.dc)
    expect(credited.length).toBeGreaterThan(40)
    for (const s of credited) { expect(names.has(s.dc!.lead)).toBe(true); expect(s.text).not.toMatch(/undefined|NaN/) }
    expect(rp.steps.some(s => s.dc?.role === 'Sack' && / sacked by /.test(s.text))).toBe(true)
    expect(rp.steps.some(s => /Tackle: /.test(s.text))).toBe(true)
    const box = newBox()
    for (const s of rp.steps) applyStep(box, s)
    const tk = [0, 1].reduce((t, k) => t + [...box.def[k].values()].reduce((a, l) => a + l.tk, 0), 0)
    expect(tk).toBeGreaterThan(80)
    const sk = [0, 1].reduce((t, k) => t + [...box.def[k].values()].reduce((a, l) => a + l.sk, 0), 0)
    const sacks = rp.steps.filter(s => s.kind === 'sack').length
    expect(sk).toBe(sacks)
  })
})
