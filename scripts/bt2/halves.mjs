import fs from 'node:fs'
const ld = p => JSON.parse(fs.readFileSync(p, 'utf8'))
const recs = pre => fs.readdirSync('.cache/bt2').filter(f => new RegExp('^' + pre + '-\\d\\.json$').test(f)).flatMap(f => ld('.cache/bt2/' + f).recs).sort((a, b) => a.date < b.date ? -1 : 1)
const mean = a => a.reduce((x, y) => x + y, 0) / a.length, r = x => +x.toFixed(3)
const lg = p => Math.log(p / (1 - p)), sg = x => 1 / (1 + Math.exp(-x))
for (const sp of ['nba', 'cbb']) {
  const R = recs(sp), h = Math.floor(R.length / 2), H = [R.slice(0, h), R.slice(h)]
  console.log(sp, 'split date', R[h].date)
  H.forEach((G, i) => {
    const P = G.flatMap(g => g.players)
    const grp = (k, st) => { const Q = P.filter(p => p.k === k && p.st === st); return [Q.length, r(mean(Q.map(p => p.mean - p.actual))), r(mean(Q.map(p => p.actual)) / mean(Q.map(p => p.mean))), r(mean(Q.map(p => p.med[2]))), r(mean(Q.map(p => p.med[1])))] }
    const dec = G.filter(g => g.actual.hs !== g.actual.as)
    const brier = a => r(mean(dec.map(g => (sg(a * lg(Math.min(.999, Math.max(.001, g.sim.pHome)))) - (g.actual.hs > g.actual.as ? 1 : 0)) ** 2)))
    console.log(' half', i, 'n', G.length, 'totBias', r(mean(G.map(g => g.sim.mt - g.actual.hs - g.actual.as))), 'mktTotBias', r(mean(G.map(g => g.mkt.total - g.actual.hs - g.actual.as))), 'brier a=1', brier(1), 'a=.8', brier(0.8), 'a=.7', brier(0.7), 'a=.6', brier(.6))
    for (const k of ['PTS', 'REB', 'AST', '3PM']) console.log('  ', k, 'starter', JSON.stringify(grp(k, true)), 'bench', JSON.stringify(grp(k, false)))
  })
}
const N = ld('.cache/bt2/nfl.json'), wk = new Map(N.rows.map(x => [x.id, x.week]))
console.log('nfl props have no week; game ids', N.props.length)
