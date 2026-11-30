"""Held-out check of the slip's same game adjustment (src/props/slip.ts pairOf): does the shrunk together/expected lift from logged
shared games predict joint hits better than independence? NBA and CBB, current season games only, using only games before each one.
Leg chance proxy: the player's hit rate over his prior 20 games at the line (line = prior L10 median rounded to x.5, over side)."""
import json, math, random, sys
import numpy as np
random.seed(7)
STAT = {'pts': lambda r: r[8], 'reb': lambda r: r[9], 'ast': lambda r: r[10], 'pra': lambda r: r[8] + r[9] + r[10], '3pm': lambda r: r[11]}
def run(path, label):
    d = json.load(open(path)); cur = d['curSeason']
    players = [p for p in d['players']]
    rows = {p['id']: sorted([r for r in p['rows'] if r[7] > 0], key=lambda r: r[1]) for p in players}
    team_of = {p['id']: p['team'] for p in players}
    byteam = {}
    for p in players: byteam.setdefault(p['team'], []).append(p['id'])
    res = {'indep': [], 'adj': [], 'y': [], 'used': 0, 'pairs': 0, 'kind': []}
    for team, ids in byteam.items():
        cands = []
        for a in ids:
            for b in ids:
                if a < b:
                    for m in random.sample(['pts', 'reb', 'ast', '3pm'], 2): cands.append((a, m, b, m))
            cands.append((a, 'pts', a, 'pra')); cands.append((a, 'pts', a, 'ast'))
        for (a, ma, b, mb) in cands:
            ra, rb = rows[a], rows[b]
            ev_b = {r[0]: r for r in rb}
            for r in ra:
                if r[2] != cur or r[0] not in ev_b: continue
                pa = [x for x in ra if x[1] < r[1]]; pb = [x for x in rb if x[1] < r[1]]
                if len(pa) < 20 or len(pb) < 20: continue
                la = math.floor(np.median([STAT[ma](x) for x in pa[-10:]])) + 0.5; lb = math.floor(np.median([STAT[mb](x) for x in pb[-10:]])) + 0.5
                p1 = np.mean([STAT[ma](x) > la for x in pa[-20:]]); p2 = np.mean([STAT[mb](x) > lb for x in pb[-20:]])
                p1 = min(max(p1, .05), .95); p2 = min(max(p2, .05), .95)
                ha = {x[0]: STAT[ma](x) > la for x in pa[-82:] if STAT[ma](x) != la}; hb = {x[0]: STAT[mb](x) > lb for x in pb[-82:] if STAT[mb](x) != lb}
                sh = [e for e in ha if e in hb]; n = len(sh)
                tog = sum(1 for e in sh if ha[e] and hb[e]); r1 = sum(ha[e] for e in sh) / max(1, n); r2 = sum(hb[e] for e in sh) / max(1, n); ex = n * r1 * r2
                lift = 1.0
                if n >= 10 and ex > 0: lift = 1 + (tog / ex - 1) * (n / (n + 20)); res['used'] += 1
                ind = p1 * p2; adj = min(ind * lift, min(p1, p2))
                y = (STAT[ma](r) > la) and (STAT[mb](ev_b[r[0]]) > lb)
                res['indep'].append(ind); res['adj'].append(adj); res['y'].append(y); res['kind'].append('same player' if a == b else 'teammates')
                res['pairs'] += 1
    y = np.array(res['y'], float); out = {}
    for kind in ['all', 'same player', 'teammates']:
        mask = np.array([kind == 'all' or k == kind for k in res['kind']])
        for nm in ['indep', 'adj']:
            p = np.clip(np.array(res[nm])[mask], 1e-4, 1 - 1e-4); yy = y[mask]
            out[f'{kind}|{nm}'] = {'n': int(mask.sum()), 'logloss': float(-np.mean(yy * np.log(p) + (1 - yy) * np.log(1 - p))), 'brier': float(np.mean((p - yy) ** 2)), 'mean_p': float(p.mean()), 'rate': float(yy.mean())}
    print(label, json.dumps(out, indent=1)); return out
o = {'NBA': run('public/data/research.json', 'NBA'), 'CBB': run('public/data/cbb/research.json', 'CBB')}
json.dump(o, open('audits/props-2026-11-25/validation-slip.json', 'w'), indent=1)
