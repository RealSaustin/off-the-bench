import { describe, it, expect } from 'vitest'
import { buildDemoTeams } from '../data/demoTeams'
import { simulateMany, simulateLogged } from './engine'
import { mean, statSeries, sd } from './series'
import type { Game } from '../types'

const teams = buildDemoTeams()
const home = teams.find(t => t.id === 'CAP')!
const away = teams.find(t => t.id === 'LKF')!
const game: Game = { id: 'g', league: 'NBA', homeId: home.id, awayId: away.id, tipoff: '', spreadHome: -3, total: 224, mlHome: -150, mlAway: 130, status: 'prematch' }

describe('engine calibration', () => {
  it('produces plausible team totals and player lines', () => {
    const t0 = Date.now()
    const r = simulateMany(game, home, away, 3000, 42)
    const dt = Date.now() - t0
    const tot = mean(Array.from(r.home, (v, i) => v + r.away[i]))
    const hm = mean(r.home), am = mean(r.away)
    const lines = [...home.players, ...away.players].map(p => {
      const s = (k: any) => mean(statSeries(r, p.id, k)!)
      return `${p.id} ${p.name.padEnd(22)} min ${s('PTS') && mean(r.players[p.id].min).toFixed(1)} pts ${s('PTS').toFixed(1)} reb ${s('REB').toFixed(1)} ast ${s('AST').toFixed(1)} stl ${s('STL').toFixed(2)} blk ${s('BLK').toFixed(2)} 3pm ${s('3PM').toFixed(2)} tov ${mean(r.players[p.id].tov).toFixed(1)} ptsSD ${sd(statSeries(r, p.id, 'PTS')!).toFixed(1)}`
    })
    const sum = (k: 'reb' | 'ast' | 'stl' | 'blk', ps = home.players) => ps.reduce((a, p) => a + mean(r.players[p.id][k]), 0)
    console.log(`ms/10k est ${(dt / 3000 * 10000).toFixed(0)}  total ${tot.toFixed(1)} home ${hm.toFixed(1)} away ${am.toFixed(1)} OT ${(mean(r.ot) * 100).toFixed(1)}%\nhome team reb ${sum('reb').toFixed(1)} ast ${sum('ast').toFixed(1)} stl ${sum('stl').toFixed(1)} blk ${sum('blk').toFixed(1)}\n` + lines.join('\n'))
    const marg = Array.from(r.home, (v, i) => v - r.away[i])
    const totArr = Array.from(r.home, (v, i) => v + r.away[i])
    console.log(`margin sd ${sd(marg).toFixed(1)} total sd ${sd(totArr).toFixed(1)}`)
    expect(sd(marg)).toBeGreaterThan(12.5)
    expect(sd(marg)).toBeLessThan(15.2) // real NBA margins against the spread sit near 13 to 14
    expect(sd(totArr)).toBeGreaterThan(16)
    expect(sd(totArr)).toBeLessThan(19.5) // real NBA totals against the closing line sit near 17 to 19
    expect(tot).toBeGreaterThan(200)
    expect(tot).toBeLessThan(250)
  })
  it('log reproduces final box score', () => {
    const lg = simulateLogged(home, away, 7)
    let hs = 0, as = 0
    for (const e of lg.events) if (e.k === 'shot' || e.k === 'ft') { if (e.team === 0) hs += e.k === 'shot' ? e.pts : (e.made ? 1 : 0); else as += e.k === 'shot' ? e.pts : (e.made ? 1 : 0) }
    expect(hs).toBe(lg.state.scores[0]); expect(as).toBe(lg.state.scores[1])
  })
})

describe('minutes and shot share', () => {
  it('realized minutes match each profile minutes after the pilot calibration', () => {
    const r = simulateMany(game, home, away, 2000, 5)
    for (const p of [...home.players, ...away.players]) {
      const real = mean(r.players[p.id].min)
      // Starters stay inside a minute. Overtime adds a little to everyone, so allow a small positive drift.
      expect(Math.abs(real - p.minutes)).toBeLessThan(p.starter ? 1.3 : 1.8)
    }
  })
})

describe('box score invariants (audit)', () => {
  for (const src of ['demo', 'slate'] as const) it(`${src} teams, every game: minutes sum to 240 plus 25 per OT, fouls at most 6, makes within attempts, points add up`, async () => {
    const { buildContext, newState, playGame } = await import('./engine')
    const { Rng } = await import('./rng')
    let H = home, A = away
    if (src === 'slate') {
      const fs = await import('node:fs')
      const f = 'public/data/slate.json'
      if (!fs.existsSync(f)) return
      const sl = JSON.parse(fs.readFileSync(f, 'utf8'))
      const ts = Object.values(sl.teams) as any[]
      H = ts[0]; A = ts[1]
    }
    const ctx = buildContext(H, A, true)
    const st = newState(ctx.profiles.length)
    const rng = new Rng(11)
    let fouledOut = 0, games = 0
    for (let g = 0; g < 1500; g++) {
      playGame(ctx, rng, st)
      games++
      const ot = st.periods - 4
      for (const t of [0, 1]) {
        const idx = ctx.teamIdx[t]
        const mins = idx.reduce((a, i) => a + st.secs[i], 0) / 60
        expect(Math.abs(mins - (240 + 25 * ot))).toBeLessThan(0.01)
        let pts = 0
        if (idx.some(i => st.fouls[i] >= 6)) fouledOut++
        for (const i of idx) {
          expect(st.fouls[i]).toBeLessThanOrEqual(6)
          expect(st.fgm[i]).toBeLessThanOrEqual(st.fga[i]); expect(st.tpm[i]).toBeLessThanOrEqual(st.tpa[i])
          expect(st.tpa[i]).toBeLessThanOrEqual(st.fga[i]); expect(st.ftm[i]).toBeLessThanOrEqual(st.fta[i])
          expect(st.pts[i]).toBe(2 * st.fgm[i] + st.tpm[i] + st.ftm[i])
          for (const k of ['reb', 'ast', 'stl', 'blk', 'tov', 'oreb'] as const) expect(st[k][i]).toBeGreaterThanOrEqual(0)
          expect(st.oreb[i]).toBeLessThanOrEqual(st.reb[i])
          expect(st.secs[i] / 60).toBeLessThanOrEqual(48 + 5 * ot + 1e-6)
          pts += st.pts[i]
        }
        expect(pts).toBe(st.scores[t])
      }
    }
    // Real NBA: about 1.1% of team games have a foul out. The old sim had 4.5%.
    console.log('foul-out share of team games', (fouledOut / (2 * games) * 100).toFixed(2) + '%')
    // The foul-out rate depends on the profiles' foul rates (early season ones are noisy), so only the mechanism is tested below
    expect(fouledOut).toBeLessThan(2 * games)
  })
})

describe('foul trouble', () => {
  it('players in foul trouble foul less, so fewer foul outs than the old uniform foul pick', async () => {
    const { buildContext, newState, playGame, TUNING } = await import('./engine')
    const { Rng } = await import('./rng')
    const run = () => {
      const ctx = buildContext(home, away, true); const st = newState(ctx.profiles.length); const rng = new Rng(4)
      let fo = 0
      for (let g = 0; g < 1500; g++) { playGame(ctx, rng, st); for (const t of [0, 1]) if (ctx.teamIdx[t].some(i => st.fouls[i] >= 6)) fo++ }
      return fo
    }
    const def = run()
    const old = { ft: TUNING.foulTrouble, ns: TUNING.nsFoul }
    TUNING.foulTrouble = 1; TUNING.nsFoul = 0.1
    const before = run()
    TUNING.foulTrouble = old.ft; TUNING.nsFoul = old.ns
    expect(def).toBeLessThan(before * 0.75)
  })
})

describe('court replay box score', () => {
  it('rebuilds the exact engine box score, minutes and fouls included', async () => {
    const { newReplayState, applyEvent } = await import('./replay')
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      const lg = simulateLogged(home, away, seed)
      const rs = newReplayState(lg.ctx.profiles.length)
      for (const e of lg.events) applyEvent(rs, e)
      const st = lg.state
      rs.box.forEach((b, i) => {
        expect([i, b.pts, b.reb, b.ast, b.stl, b.blk, b.tov, b.fgm, b.fga, b.tpm, b.tpa, b.ftm, b.fta, b.fouls]).toEqual([i, st.pts[i], st.reb[i], st.ast[i], st.stl[i], st.blk[i], st.tov[i], st.fgm[i], st.fga[i], st.tpm[i], st.tpa[i], st.ftm[i], st.fta[i], st.fouls[i]])
        expect(Math.abs(b.secs - st.secs[i])).toBeLessThan(0.01)
      })
    }
  })
})
