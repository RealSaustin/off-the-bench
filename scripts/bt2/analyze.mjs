import fs from 'node:fs'
const ld = p => JSON.parse(fs.readFileSync(p, 'utf8'))
const hoops = pre => fs.readdirSync('.cache/bt2').filter(f => f.startsWith(pre + '-') && f.endsWith('.json')).flatMap(f => ld('.cache/bt2/' + f).recs)
const norm = r => ({ id: r.id, date: r.date, home: r.home, away: r.away, neutral: !!r.neutral, post: !!r.post, hs: r.actual.hs, as: r.actual.as, simM: r.sim.mean, simT: r.sim.mt, pHome: r.sim.pHome, mkt: r.mkt, pCover: r.sim.pCoverMkt, pOver: r.sim.pOverMkt, props: r.players })
const nfl = ld('.cache/bt2/nfl.json')
const S = {
  NBA: { games: hoops('nba').map(norm) },
  CBB: { games: hoops('cbb').map(norm) },
  NFL: { games: nfl.rows.map(r => ({ ...r, props: [] })), props: nfl.props },
}
S.NBA.props = S.NBA.games.flatMap(g => g.props); S.CBB.props = S.CBB.games.flatMap(g => g.props)
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN
const r1 = x => +x.toFixed(1), r2 = x => +x.toFixed(2), r3 = x => +x.toFixed(3), pc = x => +(100 * x).toFixed(1)
const american = o => (o < 0 ? -o / (-o + 100) : 100 / (o + 100))
const wilson = (k, n) => { if (!n) return [0, 0]; const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [pc((c - h) / d), pc((c + h) / d)] }
const out = {}
for (const [sp, D] of Object.entries(S)) {
  const G = D.games, dec = G.filter(g => g.hs !== g.as)
  const y = g => (g.hs > g.as ? 1 : 0)
  const mk = dec.filter(g => g.mkt && Number.isFinite(g.mkt.mlHome) && Number.isFinite(g.mkt.mlAway) && g.mkt.mlHome && g.mkt.mlAway)
  const pm = g => { const h = american(g.mkt.mlHome), a = american(g.mkt.mlAway); return h / (h + a) }
  const lines = G.filter(g => g.mkt && Number.isFinite(g.mkt.spreadHome))
  const tots = G.filter(g => g.mkt && Number.isFinite(g.mkt.total))
  const game = {
    n: G.length, nLines: lines.length, nMl: mk.length,
    pick: pc(mean(dec.map(g => ((g.pHome > 0.5) === (y(g) === 1) ? 1 : 0)))),
    pickMkt: pc(mean(mk.map(g => ((pm(g) > 0.5) === (y(g) === 1) ? 1 : 0)))), pickSimSame: pc(mean(mk.map(g => ((g.pHome > 0.5) === (y(g) === 1) ? 1 : 0)))),
    spreadMae: r2(mean(G.map(g => Math.abs(g.simM - (g.hs - g.as))))), spreadMaeMkt: r2(mean(lines.map(g => Math.abs(-g.mkt.spreadHome - (g.hs - g.as))))), spreadMaeSimSame: r2(mean(lines.map(g => Math.abs(g.simM - (g.hs - g.as))))),
    totalMae: r2(mean(G.map(g => Math.abs(g.simT - (g.hs + g.as))))), totalMaeMkt: r2(mean(tots.map(g => Math.abs(g.mkt.total - (g.hs + g.as))))), totalMaeSimSame: r2(mean(tots.map(g => Math.abs(g.simT - (g.hs + g.as))))),
    totalBias: r2(mean(G.map(g => g.simT - (g.hs + g.as)))), marginBias: r2(mean(G.map(g => g.simM - (g.hs - g.as)))),
    brier: r3(mean(dec.map(g => (g.pHome - y(g)) ** 2))), brierMkt: r3(mean(mk.map(g => (pm(g) - y(g)) ** 2))), brierSimSame: r3(mean(mk.map(g => (g.pHome - y(g)) ** 2))),
  }
  // calibration on the favorite's side
  const edges = [[0.5, 0.55], [0.55, 0.6], [0.6, 0.65], [0.65, 0.7], [0.7, 1.01]]
  const cal = (pf) => edges.map(([lo, hi]) => { const b = dec.filter(g => { const p = pf(g); const f = Math.max(p, 1 - p); return p != null && f >= lo && f < hi }); return { bin: hi > 1 ? '70%+' : `${Math.round(lo * 100)}-${Math.round(hi * 100)}%`, n: b.length, pred: pc(mean(b.map(g => Math.max(pf(g), 1 - pf(g))))), act: pc(mean(b.map(g => ((pf(g) >= 0.5) === (y(g) === 1) ? 1 : 0)))) } })
  game.cal = cal(g => g.pHome)
  game.calMkt = edges.map(([lo, hi]) => { const b = mk.filter(g => { const f = Math.max(pm(g), 1 - pm(g)); return f >= lo && f < hi }); return { bin: hi > 1 ? '70%+' : `${Math.round(lo * 100)}-${Math.round(hi * 100)}%`, n: b.length, pred: pc(mean(b.map(g => Math.max(pm(g), 1 - pm(g))))), act: pc(mean(b.map(g => ((pm(g) >= 0.5) === (y(g) === 1) ? 1 : 0)))) } })
  // props
  const stats = [...new Set(D.props.map(p => p.k))]
  const props = stats.map(k => { const P = D.props.filter(p => p.k === k); const o = P.filter(p => p.med); return { k, n: P.length, mae: r2(mean(P.map(p => Math.abs(p.mean - p.actual)))), bias: r2(mean(P.map(p => p.mean - p.actual))), overAtMed: pc(mean(o.map(p => p.med[2]))), simOverAtMed: pc(mean(o.map(p => p.med[1]))), starters: P[0]?.st !== undefined ? { mae: r2(mean(P.filter(p => p.st).map(p => Math.abs(p.mean - p.actual)))), bias: r2(mean(P.filter(p => p.st).map(p => p.mean - p.actual))), benchMae: r2(mean(P.filter(p => !p.st).map(p => Math.abs(p.mean - p.actual)))), benchBias: r2(mean(P.filter(p => !p.st).map(p => p.mean - p.actual))) } : null } })
  // edge vs DK spread and total: bet the sim side when cover probability differs from 50% by the bucket
  const bets = []
  for (const g of lines) {
    const m = g.hs - g.as + g.mkt.spreadHome
    if (g.pCover != null) { const side = g.pCover > 0.5 ? 'home' : 'away'; const e = Math.abs(g.pCover - 0.5); const res = m === 0 ? null : (m > 0) === (side === 'home'); const homeFav = g.mkt.spreadHome < 0; bets.push({ mkt: 'spread', e, res, side, fav: (side === 'home') === homeFav ? 'fav' : 'dog', pk: g.mkt.spreadHome === 0 }) }
  }
  for (const g of tots) { const t = g.hs + g.as - g.mkt.total; if (g.pOver != null) bets.push({ mkt: 'total', e: Math.abs(g.pOver - 0.5), res: t === 0 ? null : (t > 0) === (g.pOver > 0.5), side: g.pOver > 0.5 ? 'over' : 'under' }) }
  const sum = B => { const d = B.filter(b => b.res !== null), w = d.filter(b => b.res).length; return { n: d.length, pushes: B.length - d.length, w, rate: d.length ? pc(w / d.length) : null, ci: wilson(w, d.length), roi: d.length ? pc((w * 100 / 110 - (d.length - w)) / d.length) : null } }
  const bk = [[0, 0.03, '<3%'], [0.03, 0.05, '3-5%'], [0.05, 0.08, '5-8%'], [0.08, 1, '8%+']]
  const edge = {}
  for (const mm of ['spread', 'total']) { edge[mm] = bk.map(([lo, hi, l]) => ({ bucket: l, ...sum(bets.filter(b => b.mkt === mm && b.e >= lo && b.e < hi)) })); edge[mm].push({ bucket: '3%+ all', ...sum(bets.filter(b => b.mkt === mm && b.e >= 0.03)) }); edge[mm].push({ bucket: 'every game', ...sum(bets.filter(b => b.mkt === mm)) }) }
  // splits
  const ats = bets.filter(b => b.mkt === 'spread' && b.e >= 0.03)
  const splits = {
    atsHome: sum(ats.filter(b => b.side === 'home')), atsAway: sum(ats.filter(b => b.side === 'away')), atsFav: sum(ats.filter(b => b.fav === 'fav' && !b.pk)), atsDog: sum(ats.filter(b => b.fav === 'dog' && !b.pk)),
    over: sum(bets.filter(b => b.mkt === 'total' && b.e >= 0.03 && b.side === 'over')), under: sum(bets.filter(b => b.mkt === 'total' && b.e >= 0.03 && b.side === 'under')),
    pickHomeFav: (() => { const a = dec.filter(g => g.pHome > 0.5); return { n: a.length, rate: pc(mean(a.map(y))) } })(), pickAwayFav: (() => { const a = dec.filter(g => g.pHome < 0.5); return { n: a.length, rate: pc(mean(a.map(g => 1 - y(g)))) } })(),
    // sim vs market spread on margin: where sim says home better than the market, how did home do against the number
    simHomeLean: r2(mean(lines.map(g => g.simM + g.mkt.spreadHome))),
    homeCoverActual: pc(mean(lines.filter(g => g.hs - g.as + g.mkt.spreadHome !== 0).map(g => (g.hs - g.as + g.mkt.spreadHome > 0 ? 1 : 0)))),
  }
  if (sp === 'CBB') { const po = dec.filter(g => g.post), rs = dec.filter(g => !g.post); splits.post = { n: po.length, pick: pc(mean(po.map(g => ((g.pHome > 0.5) === (y(g) === 1) ? 1 : 0)))), brier: r3(mean(po.map(g => (g.pHome - y(g)) ** 2))), mae: r2(mean(po.map(g => Math.abs(g.simM - (g.hs - g.as))))) }; splits.reg = { n: rs.length, pick: pc(mean(rs.map(g => ((g.pHome > 0.5) === (y(g) === 1) ? 1 : 0)))), brier: r3(mean(rs.map(g => (g.pHome - y(g)) ** 2))), mae: r2(mean(rs.map(g => Math.abs(g.simM - (g.hs - g.as))))) }; splits.atsPost = sum(ats.filter((b, i) => false)) }
  if (sp === 'NFL') { const early = G.filter(g => g.week <= 4), late = G.filter(g => g.week > 4); const f = a => ({ n: a.length, pick: pc(mean(a.filter(g => g.hs !== g.as).map(g => ((g.pHome > 0.5) === (y(g) === 1) ? 1 : 0)))), mae: r2(mean(a.map(g => Math.abs(g.simM - (g.hs - g.as))))), mktMae: r2(mean(a.map(g => Math.abs(-g.mkt.spreadHome - (g.hs - g.as))))) }); splits.wk1to4 = f(early); splits.wk5to8 = f(late) }
  if (sp === 'NFL') props.forEach(p => { const P = D.props.filter(x => x.k === p.k); p.byPos = [...new Set(P.map(x => x.pos))].map(pos => { const Q = P.filter(x => x.pos === pos); return { pos, n: Q.length, mae: r2(mean(Q.map(x => Math.abs(x.mean - x.actual)))), bias: r2(mean(Q.map(x => x.mean - x.actual))), over: pc(mean(Q.map(x => x.med[2]))) } }) })
  out[sp] = { game, props, edge, splits, dates: [G.map(g => g.date ?? g.week).sort()[0], G.map(g => g.date ?? g.week).sort().at(-1)] }
}
fs.writeFileSync('.cache/bt2/report.json', JSON.stringify(out, null, 1))
for (const [sp, o] of Object.entries(out)) { console.log(sp, JSON.stringify(o.game)); console.log(' props', JSON.stringify(o.props.map(({ byPos, ...p }) => p))); console.log(' spread', JSON.stringify(o.edge.spread)); console.log(' total', JSON.stringify(o.edge.total)); console.log(' splits', JSON.stringify(o.splits)) }
