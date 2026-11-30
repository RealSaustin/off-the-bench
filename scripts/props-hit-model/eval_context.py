#!/usr/bin/env python3
"""Out of sample test of two context adjustments on top of the shipped props hit model.

  Item 1, teammates out: when a teammate who has been playing with him does not play,
    (a) usage: mu *= 1 + a_out * (share of the team's recent production of this stat that is missing)
    (b) empirical with/without: mu += b_emp * (his own mean without that teammate minus with him, shrunk)
  Item 2, opponent (team level): mu *= 1 + a_allow * allow_dev + a_pace * pace_dev
    allow_dev: how far the opponent pushes a team's total of this stat away from that team's own norm
    pace_dev:  same for possessions (hoops: FGA + 0.44 FTA + TOV) or offensive plays (football: pass + rush attempts)

Everything is computed from games strictly before the target game. In the backtest a teammate is 'out'
when the team played the game and he has no log entry for it, which is what an OUT tag means at prediction
time. Weights are fit on the previous season and scored on the current season, at the same L10-median and
fair proxy lines used for the shipped model (scripts/props-hit-model/pick_hits.py).

Usage: .venv-learn/bin/python -u scripts/props-hit-model/eval_context.py
"""
from __future__ import annotations
import json, math, sys
from collections import defaultdict
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from train import (DATA, EPS, load_hoops, load_fb, hoop_markets, fb_markets, median_half, mean, stdev, window,
                   laplace_hr, raw_hr, rest_before, Welford, logloss, brier, CLIP_P)
from eval_shrink import DEFAULT, predict_gauss, logit, sigmoid

ROOT = Path('/workspace/propedge')
COEFFS = json.loads((ROOT / 'src/propsModel/coeffs.json').read_text())
OUTDIR = ROOT / 'audits/props-2026-11-25'
CACHE = ROOT / 'scripts/props-hit-model/cache'


def params_for(sport):
    p = dict(DEFAULT)
    raw = COEFFS['sports'][sport]['params']
    p.update({k: (bool(v) if k == 'use_t' else float(v) if isinstance(v, (int, float)) else v) for k, v in raw.items()})
    p['mode'] = COEFFS['sports'][sport].get('mode', 'shrink')
    return p


def hoop_poss(r):
    return r['fga'] + 0.44 * r['fta'] + r['tov']


def fb_plays(r):
    s = r['stats']
    return float(s.get('passingAttempts', 0) or 0) + float(s.get('rushingAttempts', 0) or 0)


def build(sport, path, kind):
    b = load_hoops(path, sport) if kind == 'hoop' else load_fb(path, sport)
    players = b['players']
    markets = hoop_markets() if kind == 'hoop' else fb_markets(sport)
    mdefs = [(m[0], m[1], m[2], set(m[3]) if len(m) > 3 else None) for m in markets]
    pace_fn = hoop_poss if kind == 'hoop' else fb_plays

    # event index
    played = defaultdict(set)          # (team, eid) -> pids
    team_events = defaultdict(dict)    # team -> eid -> (date, opp)
    pteam = {}                         # pid -> current team
    first_for = defaultdict(dict)      # pid -> team -> first date
    last_for = defaultdict(dict)
    for p in players:
        pteam[p['id']] = p['team']
        for r in p['rows']:
            played[(r['team'], r['eventId'])].add(p['id'])
            team_events[r['team']][r['eventId']] = (r['date'], r['opp'])
            f = first_for[p['id']]
            if r['team'] not in f or r['date'] < f[r['team']]: f[r['team']] = r['date']
            l = last_for[p['id']]
            if r['team'] not in l or r['date'] > l[r['team']]: l[r['team']] = r['date']
    team_dates = {t: sorted(set(d for d, _ in ev.values())) for t, ev in team_events.items()}
    roster = defaultdict(set)
    for p in players:
        for t in first_for[p['id']]: roster[t].add(p['id'])
    byid = {p['id']: p for p in players}
    rowidx = {p['id']: {r['eventId']: i for i, r in enumerate(p['rows'])} for p in players}

    # team-game totals per market and pace, then running opponent effects (prior dates only)
    def totals(fn, posok):
        tot = defaultdict(float)
        for p in players:
            if posok is not None and p['pos'] not in posok: continue
            for r in p['rows']:
                try: v = float(fn(r))
                except Exception: continue
                if math.isfinite(v): tot[(r['team'], r['eventId'])] += v
        return tot

    def opp_effect(tot):
        """For each (team, eid) the opponent's prior average of (team total / that team's prior norm - 1), shrunk."""
        games = sorted(((team_events[t][e][0], t, e, team_events[t][e][1]) for (t, e) in tot.keys()))
        norm = defaultdict(Welford)     # team -> its own totals
        eff = defaultdict(Welford)      # opp -> ratio-1 samples
        out = {}
        pend = []
        last = None
        k = 6.0 if kind == 'hoop' else 3.0
        for d, t, e, o in games:
            if last is not None and d != last:
                for (t2, o2, v2, rr) in pend:
                    if rr is not None: eff[o2].add(rr)
                    norm[t2].add(v2)
                pend.clear()
            last = d
            ew = eff.get(o)
            out[(t, e)] = (ew.mean * ew.n / (ew.n + k)) if ew and ew.n >= 2 else 0.0
            nw = norm.get(t)
            rr = (tot[(t, e)] / nw.mean - 1.0) if nw and nw.n >= 3 and nw.mean > 1e-6 else None
            if rr is not None: rr = max(-0.8, min(1.5, rr))
            pend.append((t, o, tot[(t, e)], rr))
        return out

    pace_eff = opp_effect(totals(pace_fn, None))

    cols = defaultdict(list)
    for mid, step, fn, posok in mdefs:
        tot_all = totals(fn, None)
        allow_eff = opp_effect(totals(fn, posok))
        # team prior L10 totals (by date order)
        tprior = {}
        for t, ev in team_events.items():
            seq = sorted(ev.items(), key=lambda kv: kv[1][0])
            vals = []
            for e, (d, o) in seq:
                tprior[(t, e)] = mean(vals[-10:]) if vals else 0.0
                vals.append(tot_all.get((t, e), 0.0))
        # running player-level opponent z (same as eval_shrink)
        events = []
        for pi, p in enumerate(players):
            for ri, r in enumerate(p['rows']): events.append((r['date'], pi, ri))
        events.sort()
        opp_stat = defaultdict(Welford); league = Welford(); pending = []
        vcache = {}
        def pvals(pid):
            if pid not in vcache:
                out = []
                for r in byid[pid]['rows']:
                    try: v = float(fn(r))
                    except Exception: v = float('nan')
                    out.append(v)
                vcache[pid] = out
            return vcache[pid]
        last_date = None
        for date, pi, ri in events:
            if last_date is not None and date != last_date:
                for o, v in pending: opp_stat[o].add(v); league.add(v)
                pending.clear()
            last_date = date
            p = players[pi]
            if posok is not None and p['pos'] not in posok: continue
            r = p['rows'][ri]
            allv = pvals(p['id'])
            val = allv[ri]
            if not math.isfinite(val): continue
            prior_idx = [i for i in range(ri) if math.isfinite(allv[i])]
            if len(prior_idx) < 5:
                pending.append((r['opp'], val)); continue
            prs = p['rows']
            pv = [allv[i] for i in prior_idx]
            phome = [prs[i]['home'] for i in prior_idx]; popp = [prs[i]['opp'] for i in prior_idx]
            pmin = [float(prs[i].get('min') or 0) for i in prior_idx]; psea = [prs[i]['season'] for i in prior_idx]
            ow = opp_stat.get(r['opp'])
            oz = max(-3, min(3, (ow.mean - league.mean) / (league.std + 0.01))) if (ow and ow.n >= 8 and league.n >= 20 and league.std > 1e-6) else 0.0
            rd = rest_before(date, team_dates.get(r['team'], []))
            v5, v10, v20 = window(pv, 5), window(pv, 10), window(pv, 20)
            vs = [v for v, s in zip(pv, psea) if s == r['season']] or v20
            mu10 = mean(v10); s10 = max(EPS, stdev(v10, mu10))
            venue = [v for v, h in zip(pv, phome) if h == bool(r['home'])]
            h2h = [v for v, o in zip(pv, popp) if o == r['opp']]
            m5 = window(pmin, 5); ms = [m for m, s in zip(pmin, psea) if s == r['season']] or pmin
            mu_m5, mu_ms = (mean(m5) if m5 else 0.0), (mean(ms) if ms else 0.0)
            min_trend = ((mu_m5 - mu_ms) / (mu_ms + 1.0)) if (mu_ms > 0 or mu_m5 > 0) else 0.0
            # teammates out
            team, eid = r['team'], r['eventId']
            l10_idx = prior_idx[-10:]
            l10_eids = [prs[i]['eventId'] for i in l10_idx]
            x_rel = 0.0; emp = 0.0; n_out = 0
            tt = tprior.get((team, eid), 0.0)
            here = played.get((team, eid), set())
            for m in roster[team]:
                if m == p['id'] or m in here: continue
                fm = first_for[m].get(team)
                if fm is None or fm >= date: continue
                if not (pteam.get(m) == team or last_for[m].get(team, 0) > date): continue
                w = sum(1 for e in l10_eids if m in played.get((team, e), ())) / max(1, len(l10_eids))
                if w <= 0: continue
                mrows = byid[m]['rows']; mv = pvals(m)
                mprior = [mv[i] for i, rr in enumerate(mrows) if rr['date'] < date and math.isfinite(mv[i])][-10:]
                if not mprior: continue
                n_out += 1
                if tt > 1e-6: x_rel += w * mean(mprior) / tt
                withv = []; wo = []
                for i in prior_idx:
                    rr = prs[i]
                    if rr['team'] != team or rr['date'] < fm: continue
                    (withv if m in played.get((team, rr['eventId']), ()) else wo).append(allv[i])
                if wo and withv:
                    emp += w * (mean(wo) - mean(withv)) * len(wo) / (len(wo) + 4.0)
            x_rel = min(x_rel, 0.8)
            base = median_half(v10)
            for koff in (-2, -1, 0, 1, 2):
                line = base + koff * step
                if line < 0.5 or abs(val - line) < 1e-9: continue
                rec = dict(y=1.0 if val > line else 0.0, date=date, week=int(r.get('week') or 0), season=r['season'], offset=koff, line=line,
                           mu5=mean(v5), n5=len(v5), mu10=mu10, n10=len(v10), s10=s10, mu20=mean(v20), n20=len(v20), muS=mean(vs), nS=len(vs),
                           hr10_raw=raw_hr(v10, line), hr10_lap=laplace_hr(v10, line), hr5_lap=laplace_hr(v5, line),
                           venue_mu=mean(venue) if venue else mu10, venue_n=len(venue), h2h_mu=mean(h2h) if h2h else mu10, h2h_n=len(h2h),
                           opp_z=oz, rest=2.0 if rd is None else float(min(7, max(0, rd))), b2b=1.0 if rd == 0 else 0.0, min_trend=min_trend,
                           home=1.0 if r['home'] else 0.0, allow=allow_eff.get((team, eid), 0.0), pace=pace_eff.get((team, eid), 0.0),
                           x_rel=x_rel, emp=emp, n_out=n_out, gid=len(cols['gid_base']) if False else 0)
                for k2, v2 in rec.items(): cols[k2].append(v2)
                cols['market'].append(mid); cols['pid'].append(p['id']); cols['eid'].append(str(eid))
            pending.append((r['opp'], val))
        for o, v in pending: opp_stat[o].add(v); league.add(v)
        print(f'   {sport} {mid}: {len(cols["y"]):,}', flush=True)
    ing = {k: np.asarray(v, dtype=object if k in ('market', 'pid', 'eid') else np.float64) for k, v in cols.items()}
    return ing, b


def base_mu(ing, p):
    n10, mu10 = ing['n10'], ing['mu10']
    s10 = np.maximum(ing['s10'], EPS)
    muS, nS, mu20, n20 = ing['muS'], ing['nS'], ing['mu20'], ing['n20']
    prior_mu = np.where(nS >= 8, muS, np.where(n20 >= 8, mu20, mu10))
    k = p['k_prior']
    mu = (n10 * mu10 + k * prior_mu) / (n10 + k)
    mu = np.where(ing['n5'] >= 3, p['w5'] * ing['mu5'] + (1 - p['w5']) * mu, mu)
    vn, vmu = ing['venue_n'], ing['venue_mu']
    mu = mu + p['a_venue'] * (vmu - mu) * (vn / (vn + 8.0)) * (vn >= 4)
    hn, hmu = ing['h2h_n'], ing['h2h_mu']
    mu = mu + p['a_h2h'] * (hmu - mu) * (hn / (hn + 10.0)) * (hn >= 2)
    mu = mu + p['a_opp'] * ing['opp_z'] * s10
    mu = mu + p['a_min'] * ing['min_trend'] * np.maximum(mu, 0)
    mu = mu + p['a_b2b'] * ing['b2b'] * np.maximum(mu, 0)
    return mu, prior_mu, s10


def adj(ing, mu, x):
    mult = 1 + x.get('a_allow', 0) * ing['allow'] + x.get('a_pace', 0) * ing['pace'] + x.get('a_out', 0) * ing['x_rel']
    return np.maximum(0, mu * np.clip(mult, 0.5, 1.6) + x.get('b_emp', 0) * ing['emp'])


def predict(ing, p, x=None):
    x = x or {}
    if p.get('mode') == 'gauss':
        mu = adj(ing, ing['mu10'], x)
        return predict_gauss(mu, ing['s10'], ing['line'])
    mu, prior_mu, s10 = base_mu(ing, p)
    mu = adj(ing, mu, x)
    prior_s = np.maximum(EPS, 0.85 * s10 + 0.15 * np.sqrt(np.abs(prior_mu) + 0.25))
    ks = p['k_sig']; n10 = ing['n10']
    var = ((np.maximum(n10 - 1, 1)) * s10 ** 2 + ks * prior_s ** 2) / (np.maximum(n10 - 1, 1) + ks)
    sig = np.maximum(np.sqrt(np.maximum(var, EPS * EPS)), 0.35 * np.sqrt(np.abs(mu) + 0.25))
    pd_ = predict_gauss(mu, sig, ing['line'])
    z = p['w_dist'] * logit(pd_) + (1 - p['w_dist']) * logit(ing['hr10_lap'])
    return np.clip(sigmoid(z), p['cap_lo'], p['cap_hi'])


def sl(ing, m):
    return {k: v[m] for k, v in ing.items()}


def fair_idx(ing, mask):
    idx = np.flatnonzero(mask)
    g = predict_gauss(ing['mu10'][idx], ing['s10'][idx], ing['line'][idx])
    d = np.abs(g - 0.5)
    best = {}
    for j, i in enumerate(idx):
        k = (ing['pid'][i], ing['eid'][i], ing['market'][i])
        cand = (d[j], abs(int(ing['offset'][i])), j)
        if k not in best or cand < best[k]: best[k] = cand
    return idx[np.array(sorted(v[2] for v in best.values()), dtype=int)]


def picks(y, p, t=0.55):
    conf = np.maximum(p, 1 - p); hit = np.where(p >= 0.5, y == 1, y == 0)
    m = conf >= t
    return {'n': int(m.sum()), 'rate': float(hit[m].mean()) if m.any() else None, 'all': float(hit.mean())}


def score(ing, m, p, x):
    s = sl(ing, m) if m.dtype == np.bool_ else {k: v[m] for k, v in ing.items()}
    pr = predict(s, p, x)
    return {'n': int(len(pr)), 'logloss': logloss(s['y'], pr), 'brier': brier(s['y'], pr), 'p55': picks(s['y'], pr)}


GRIDS = {
    'opp': [dict(a_allow=a, a_pace=b) for a in (0, 0.25, 0.5, 0.75, 1.0, 1.5) for b in (0, 0.25, 0.5, 0.75, 1.0)],
    'mates_usage': [dict(a_out=a) for a in (0, 0.1, 0.2, 0.35, 0.5, 0.75, 1.0)],
    'mates_emp': [dict(b_emp=b) for b in (0, 0.1, 0.2, 0.35, 0.5, 0.75, 1.0)],
}


def run(sport, path, kind):
    print(f'\n==== {sport} ====', flush=True)
    cp = CACHE / f'{sport}.ctx.npz'
    if cp.exists():
        z = np.load(cp, allow_pickle=True); ing = {k: z[k] for k in z.files}
    else:
        ing, _ = build(sport, path, kind)
        np.savez_compressed(cp, **ing)
    p = params_for(sport)
    se = ing['season']; cur = int(se.max()); prev = cur - 1
    tr = se <= prev; te = se == cur; te_med = te & (ing['offset'] == 0)
    fi = fair_idx(ing, te)
    out = {'sport': sport, 'cur': cur, 'n_train': int(tr.sum()), 'n_test': int(te.sum()), 'n_fair': int(len(fi)),
           'share_with_out_mate': float((ing['n_out'][te] > 0).mean()), 'tests': {}}
    out['baseline'] = {'all': score(ing, te, p, {}), 'median': score(ing, te_med, p, {}), 'fair': score(ing, fi, p, {})}
    for name, grid in GRIDS.items():
        best = min(grid, key=lambda x: score(ing, tr, p, x)['logloss'])
        res = {'fit_on': f'season <= {prev}', 'weights': best,
               'all': score(ing, te, p, best), 'median': score(ing, te_med, p, best), 'fair': score(ing, fi, p, best)}
        if name.startswith('mates'):
            sub = te & (ing['n_out'] > 0)
            if sub.sum() > 50:
                res['games_with_out_mate'] = {'base': score(ing, sub, p, {}), 'adj': score(ing, sub, p, best)}
        b = out['baseline']
        r0 = b['fair']['p55']['rate'] or 0.5
        se55 = math.sqrt(r0 * (1 - r0) / max(1, b['fair']['p55']['n']))  # one standard error: a pick rate drop inside noise is not a loss
        res['p55_tolerance'] = se55
        nz = any(v for v in best.values())
        res['improves'] = bool(nz and res['all']['logloss'] < b['all']['logloss'] and res['all']['brier'] <= b['all']['brier']
                               and res['median']['logloss'] <= b['median']['logloss']
                               and res['median']['brier'] <= b['median']['brier']
                               and (res['fair']['p55']['rate'] or 0) >= (b['fair']['p55']['rate'] or 0) - se55)
        out['tests'][name] = res
        print(f"  {name}: w={best} ll {b['all']['logloss']:.5f}->{res['all']['logloss']:.5f} br {b['all']['brier']:.5f}->{res['all']['brier']:.5f} "
              f"med ll {b['median']['logloss']:.5f}->{res['median']['logloss']:.5f} fair55 {b['fair']['p55']['rate']:.4f}({b['fair']['p55']['n']})->{res['fair']['p55']['rate']:.4f}({res['fair']['p55']['n']}) improves={res['improves']}", flush=True)
    # the shipped combination, scored together
    comb = {}
    for name, res in out['tests'].items():
        if res['improves']: comb.update(res['weights'])
    if comb:
        b = out['baseline']
        out['combined'] = {'weights': comb, 'all': score(ing, te, p, comb), 'median': score(ing, te_med, p, comb), 'fair': score(ing, fi, p, comb)}
        c = out['combined']
        print(f"  combined {comb}: ll {b['all']['logloss']:.5f}->{c['all']['logloss']:.5f} br {b['all']['brier']:.5f}->{c['all']['brier']:.5f} fair55 {b['fair']['p55']['rate']:.4f}->{c['fair']['p55']['rate']:.4f}", flush=True)
    return out


def main():
    only = sys.argv[1:] or ['NBA', 'CBB', 'NFL', 'CFB']
    spec = {'NBA': (DATA / 'research.json', 'hoop'), 'CBB': (DATA / 'cbb/research.json', 'hoop'),
            'NFL': (DATA / 'nfl/research.json', 'fb'), 'CFB': (DATA / 'cfb/research.json', 'fb')}
    rep_p = OUTDIR / 'validation-context.json'
    rep = json.loads(rep_p.read_text()) if rep_p.exists() else {}
    for s in only:
        rep[s] = run(s, *spec[s])
        rep_p.write_text(json.dumps(rep, indent=1, default=float))
    print('wrote', rep_p)


if __name__ == '__main__':
    main()
