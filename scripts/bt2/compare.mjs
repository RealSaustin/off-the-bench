import fs from 'node:fs'
const ld = p => JSON.parse(fs.readFileSync(p, 'utf8'))
const recs = (dir, pre) => fs.readdirSync(dir).filter(f => new RegExp('^' + pre + '-\\d\\.json$').test(f)).flatMap(f => ld(dir + '/' + f).recs).sort((a, b) => a.date < b.date ? -1 : 1)
const mean = a => a.reduce((x, y) => x + y, 0) / a.length, r2 = x => +x.toFixed(2)
const met = Q => ({ n: Q.length, mae: r2(mean(Q.map(p => Math.abs(p.mean - p.actual)))), bias: r2(mean(Q.map(p => p.mean - p.actual))), over: r2(100 * mean(Q.map(p => p.med[2]))), simOver: r2(100 * mean(Q.map(p => p.med[1]))) })
const out = {}
for (const sp of ['nba', 'cbb']) {
  for (const [tag, dir] of [['before', '.cache/bt2'], ['after', '.cache/bt2/pb']]) {
    const R = recs(dir, sp), h = Math.floor(R.length / 2)
    ;[R.slice(0, h), R.slice(h)].forEach((G, i) => {
      const P = G.flatMap(g => g.players)
      for (const k of ['PTS', 'REB', 'AST', '3PM']) for (const st of [true, false]) (out[`${sp} ${k} ${st ? 'starter' : 'bench'}`] ??= {})[`${tag}${i}`] = met(P.filter(p => p.k === k && p.st === st))
    })
  }
}
for (const [tag, f] of [['before', '.cache/bt2/nfl.json'], ['after', '.cache/bt2/pb/nfl.json']]) {
  const P = ld(f).props
  for (const i of [0, 1]) for (const [k, pos] of [['PASS', 'QB'], ['RUSH', 'RB'], ['REC', 'WR'], ['REC', 'TE'], ['REC', 'RB']]) (out[`nfl ${k} ${pos}`] ??= {})[`${tag}${i}`] = met(P.filter(p => p.k === k && p.pos === pos && (i ? p.week > 4 : p.week <= 4)))
}
fs.writeFileSync('.cache/bt2/compare.json', JSON.stringify(out, null, 1))
const f = m => `${m.mae}/${m.bias}/${m.over}v${m.simOver}`
console.log('group | IS before -> after | OOS before -> after   (mae/bias/overRate v simPOver)')
for (const [g, v] of Object.entries(out)) console.log(g.padEnd(18), f(v.before0), '->', f(v.after0), '|', f(v.before1), '->', f(v.after1), ' n', v.before1.n)
