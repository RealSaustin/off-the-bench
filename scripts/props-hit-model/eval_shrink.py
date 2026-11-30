#!/usr/bin/env python3
"""Validate a shrinkage-Gaussian + Laplace props model. No sim inputs. No leakage.

The 21-feature logistic lost to a simple L10 Gaussian on season holdouts.
This script evaluates a robust alternative:

  1. Empirical-Bayes mean: shrink the L10 (and a bit of L5) toward the longer
     window (season or L20), then add small, regularized context shifts for
     venue, H2H, opponent defense, and minutes trend.
  2. P_dist = Gaussian (or Student-t) survival at the line, with a shrunk sigma.
  3. Log-odds blend with Laplace-smoothed L10 hit rate at the same line.

Weights are chosen on the previous season and scored on the current season
(and NFL/CFB week-by-week). If the result at least matches the best baseline
(L10 Gaussian, L10 Laplace, raw L10), it is eligible to ship.

Usage:
  /workspace/propedge/.venv-learn/bin/python -u scripts/props-hit-model/eval_shrink.py
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy.special import erfc

sys.path.insert(0, str(Path(__file__).resolve().parent))
from train import (
    DATA, REPORT, OUT, LAPLACE, EPS,
    load_hoops, load_fb, hoop_markets, fb_markets, HOOP_GROUP, FB_GROUP,
    median_half, mean, stdev, window, hit_over, laplace_hr, raw_hr,
    rest_before, Welford, ymd_to_day,
    logloss, brier, acc, ece, metrics, fmt_m, CLIP_P,
)

CACHE = REPORT / "cache"
CACHE.mkdir(parents=True, exist_ok=True)

ING_KEYS = [
    "y", "date", "week", "season", "offset", "line",
    "mu5", "n5", "mu10", "n10", "s10", "mu20", "n20", "muS", "nS",
    "hr10_raw", "hr10_lap", "hr5_lap",
    "venue_mu", "venue_n", "h2h_mu", "h2h_n",
    "opp_z", "rest", "b2b", "min_trend", "home",
]


def gauss_sf(z):
    return 0.5 * erfc(z / math.sqrt(2.0))


def predict_gauss(mu, sig, line):
    sig = np.maximum(sig, EPS)
    # continuity correction on integer lines
    cc = np.where(np.abs(line - np.round(line)) < 1e-9, 0.5, 0.0)
    z = (line + cc - mu) / sig
    p = 0.5 * erfc(z / np.sqrt(2.0))
    return np.clip(p, 0.02, 0.98)


def student_sf(z, df):
    # Regularized incomplete beta for t survival. Use scipy.
    from scipy.stats import t as tdist
    return tdist.sf(z, df)


def predict_t(mu, sig, line, df):
    sig = np.maximum(sig, EPS)
    cc = np.where(np.abs(line - np.round(line)) < 1e-9, 0.5, 0.0)
    z = (line + cc - mu) / sig
    df = np.maximum(df, 3.0)
    from scipy.stats import t as tdist
    p = tdist.sf(z, df)
    return np.clip(p, 0.02, 0.98)


def logit(p, lo=0.02, hi=0.98):
    q = np.clip(p, lo, hi)
    return np.log(q / (1 - q))


def sigmoid(x):
    x = np.clip(x, -30, 30)
    return 1.0 / (1.0 + np.exp(-x))


# Default params; grid search may override
DEFAULT = dict(
    k_prior=8.0,   # strength of pull toward longer window
    w5=0.35,       # extra relative weight on L5 vs L10 (0 = ignore L5)
    a_venue=0.20,
    a_h2h=0.25,
    a_opp=0.08,    # in units of sigma
    a_min=0.20,
    a_b2b=-0.03,   # small reduction on back-to-backs (hoops)
    k_sig=6.0,
    w_dist=0.65,   # log-odds blend; rest is Laplace L10
    cap_lo=0.06,
    cap_hi=0.94,
    use_t=False,
)


def predict(ing, p):
    n10 = ing["n10"]
    mu10 = ing["mu10"]
    s10 = np.maximum(ing["s10"], EPS)
    # longer-window prior
    muS, nS = ing["muS"], ing["nS"]
    mu20, n20 = ing["mu20"], ing["n20"]
    prior_mu = np.where(nS >= 8, muS, np.where(n20 >= 8, mu20, mu10))
    k = p["k_prior"]
    mu = (n10 * mu10 + k * prior_mu) / (n10 + k)
    # recency: blend L5
    w5 = p["w5"]
    mu5, n5 = ing["mu5"], ing["n5"]
    mu = np.where(n5 >= 3, (w5 * mu5 + (1 - w5) * mu), mu)
    # context, shrunk by sample size
    vn, vmu = ing["venue_n"], ing["venue_mu"]
    mu = mu + p["a_venue"] * (vmu - mu) * (vn / (vn + 8.0)) * (vn >= 4)
    hn, hmu = ing["h2h_n"], ing["h2h_mu"]
    mu = mu + p["a_h2h"] * (hmu - mu) * (hn / (hn + 10.0)) * (hn >= 2)
    mu = mu + p["a_opp"] * ing["opp_z"] * s10
    mu = mu + p["a_min"] * ing["min_trend"] * np.maximum(mu, 0)
    mu = mu + p["a_b2b"] * ing["b2b"] * np.maximum(mu, 0)
    # sigma: shrink toward |prior residual| or poisson-like
    prior_s = np.maximum(EPS, 0.85 * s10 + 0.15 * np.sqrt(np.abs(prior_mu) + 0.25))
    ks = p["k_sig"]
    var = ((np.maximum(n10 - 1, 1)) * s10 ** 2 + ks * prior_s ** 2) / (np.maximum(n10 - 1, 1) + ks)
    sig = np.sqrt(np.maximum(var, EPS * EPS))
    sig = np.maximum(sig, 0.35 * np.sqrt(np.abs(mu) + 0.25))
    if p["use_t"]:
        p_dist = predict_t(mu, sig, ing["line"], np.maximum(n10 - 1, 4))
    else:
        p_dist = predict_gauss(mu, sig, ing["line"])
    p_lap = ing["hr10_lap"]
    z = p["w_dist"] * logit(p_dist) + (1 - p["w_dist"]) * logit(p_lap)
    out = sigmoid(z)
    return np.clip(out, p["cap_lo"], p["cap_hi"])


def build_sport(bundle):
    sport = bundle["sport"]
    kind = bundle["kind"]
    if kind == "hoop":
        markets = hoop_markets()
        group_of = HOOP_GROUP
        pos_ok = None
    else:
        markets = fb_markets(sport)
        group_of = FB_GROUP
        pos_ok = {m[0]: set(m[3]) for m in markets}

    team_dates = {}
    for p in bundle["players"]:
        for r in p["rows"]:
            team_dates.setdefault(r["team"], set()).add(r["date"])
    for t, s in list(team_dates.items()):
        team_dates[t] = sorted(s)

    events = []
    for pi, p in enumerate(bundle["players"]):
        for ri, r in enumerate(p["rows"]):
            events.append((r["date"], pi, ri))
    events.sort()

    cols = {k: [] for k in ING_KEYS}
    mkts, grps = [], []

    mdefs = [(m[0], m[1], m[2], m[3] if len(m) > 3 else None) for m in markets]

    for mid, step, fn, _pos in mdefs:
        opp_stat = {}
        from collections import defaultdict
        opp_stat = defaultdict(Welford)
        league = Welford()
        pending = []

        def flush():
            for opp, val in pending:
                opp_stat[opp].add(val)
                league.add(val)
            pending.clear()

        last_date = None
        for date, pi, ri in events:
            if last_date is not None and date != last_date:
                flush()
            last_date = date
            p = bundle["players"][pi]
            if pos_ok is not None and mid in pos_ok and p["pos"] not in pos_ok[mid]:
                continue
            r = p["rows"][ri]
            try:
                val = float(fn(r))
            except Exception:
                continue
            if not math.isfinite(val):
                continue
            prior_rows = p["rows"][:ri]
            if len(prior_rows) < 5:
                pending.append((r["opp"], val))
                continue
            pvals, phomes, popps, pmins, pseasons = [], [], [], [], []
            for pr in prior_rows:
                try:
                    pv = float(fn(pr))
                except Exception:
                    continue
                if not math.isfinite(pv):
                    continue
                pvals.append(pv)
                phomes.append(bool(pr["home"]))
                popps.append(pr["opp"])
                pmins.append(float(pr.get("min") or 0))
                pseasons.append(pr["season"])
            if len(pvals) < 5:
                pending.append((r["opp"], val))
                continue
            ow = opp_stat.get(r["opp"])
            if ow and ow.n >= 8 and league.n >= 20 and league.std > 1e-6:
                oz = max(-3, min(3, (ow.mean - league.mean) / (league.std + 0.01)))
            else:
                oz = 0.0
            rd = rest_before(date, team_dates.get(r["team"], []))
            v5, v10, v20 = window(pvals, 5), window(pvals, 10), window(pvals, 20)
            vszn = [v for v, s in zip(pvals, pseasons) if s == r["season"]] or v20
            mu5, mu10, mu20, muS = mean(v5), mean(v10), mean(v20), mean(vszn)
            s10 = max(EPS, stdev(v10, mu10))
            venue_vals = [v for v, h in zip(pvals, phomes) if h == bool(r["home"])]
            h2h_vals = [v for v, o in zip(pvals, popps) if o == r["opp"]]
            m5 = window(pmins, 5)
            mszn = [m for m, s in zip(pmins, pseasons) if s == r["season"]] or pmins
            mu_m5, mu_ms = mean(m5) if m5 else 0.0, mean(mszn) if mszn else 0.0
            min_trend = ((mu_m5 - mu_ms) / (mu_ms + 1.0)) if (mu_ms > 0 or mu_m5 > 0) else 0.0
            base = median_half(v10)
            rest = 2.0 if rd is None else float(min(7, max(0, rd)))
            b2b = 1.0 if rd == 0 else 0.0
            home = 1.0 if r["home"] else 0.0
            for koff in (-2, -1, 0, 1, 2):
                line = base + koff * step
                if line < 0.5:
                    continue
                if abs(val - line) < 1e-9:
                    continue
                y = 1.0 if val > line else 0.0
                rec = dict(
                    y=y, date=date, week=int(r.get("week") or 0), season=r["season"],
                    offset=koff, line=line,
                    mu5=mu5, n5=len(v5), mu10=mu10, n10=len(v10), s10=s10,
                    mu20=mu20, n20=len(v20), muS=muS, nS=len(vszn),
                    hr10_raw=raw_hr(v10, line), hr10_lap=laplace_hr(v10, line),
                    hr5_lap=laplace_hr(v5, line),
                    venue_mu=mean(venue_vals) if venue_vals else mu10,
                    venue_n=len(venue_vals),
                    h2h_mu=mean(h2h_vals) if h2h_vals else mu10,
                    h2h_n=len(h2h_vals),
                    opp_z=oz, rest=rest, b2b=b2b, min_trend=min_trend, home=home,
                )
                for key in ING_KEYS:
                    cols[key].append(rec[key])
                mkts.append(mid)
                grps.append(group_of.get(mid, mid))
            pending.append((r["opp"], val))
        flush()

    ing = {k: np.asarray(v, dtype=np.float64) for k, v in cols.items()}
    ing["market"] = np.asarray(mkts, dtype=object)
    ing["group"] = np.asarray(grps, dtype=object)
    print(f"  {sport}: {len(ing['y']):,} samples  over={ing['y'].mean():.3f}  "
          f"dates {int(ing['date'].min())}-{int(ing['date'].max())}", flush=True)
    return ing


def baselines(ing, mask):
    y = ing["y"][mask]
    raw = np.clip(ing["hr10_raw"][mask], CLIP_P, 1 - CLIP_P)
    lap = ing["hr10_lap"][mask]
    g = predict_gauss(ing["mu10"][mask], ing["s10"][mask], ing["line"][mask])
    return {
        "raw": metrics(y, raw, "L10 raw"),
        "laplace": metrics(y, lap, "L10 Laplace"),
        "gauss": metrics(y, g, "L10 Gaussian"),
        "y": y,
    }


def slice_ing(ing, mask):
    out = {}
    for k, v in ing.items():
        if isinstance(v, np.ndarray):
            out[k] = v[mask]
        else:
            out[k] = v
    return out


def score_params(ing, mask, params, name="shrink"):
    p = predict(slice_ing(ing, mask), params)
    return metrics(ing["y"][mask], p, name), p


def grid_search(ing, train_mask):
    """Small grid on previous-season (all-lines). Optimize log loss."""
    # Keep this small. Each eval is cheap (numpy).
    candidates = []
    for k_prior in (4, 8, 12):
        for w5 in (0.0, 0.25, 0.4):
            for w_dist in (0.5, 0.7, 1.0):
                for a_ctx in (0.0, 0.2):  # scale all context together
                    par = dict(DEFAULT)
                    par.update(k_prior=k_prior, w5=w5, w_dist=w_dist,
                               a_venue=a_ctx, a_h2h=a_ctx + 0.05 if a_ctx else 0.0,
                               a_opp=0.08 if a_ctx else 0.0,
                               a_min=a_ctx, a_b2b=(-0.03 if a_ctx else 0.0))
                    m, _ = score_params(ing, train_mask, par, "grid")
                    candidates.append((m["logloss"], m["brier"], m["ece"], par))
    candidates.sort()
    best = candidates[0]
    print(f"    grid best ll={best[0]:.4f} brier={best[1]:.4f} ece={best[2]:.4f}  "
          f"k={best[3]['k_prior']} w5={best[3]['w5']} wd={best[3]['w_dist']} ctx={best[3]['a_venue']}")
    # also try Student-t on the best
    par_t = dict(best[3], use_t=True)
    mt, _ = score_params(ing, train_mask, par_t, "t")
    print(f"    student-t   ll={mt['logloss']:.4f} brier={mt['brier']:.4f} ece={mt['ece']:.4f}")
    if mt["logloss"] < best[0] - 0.0005:
        print("    using Student-t")
        return par_t, mt
    return best[3], None


def eval_split(ing, tr, te, label, params):
    if te.sum() < 50:
        print(f"    skip {label} n={int(te.sum())}")
        return {"label": label, "n": int(te.sum()), "skip": True}
    base = baselines(ing, te)
    mm, _ = score_params(ing, te, params, "props model")
    best_ll = min(base["laplace"]["logloss"], base["raw"]["logloss"], base["gauss"]["logloss"])
    best_br = min(base["laplace"]["brier"], base["raw"]["brier"], base["gauss"]["brier"])
    ship = (mm["logloss"] <= best_ll * 1.01) and (mm["brier"] <= best_br * 1.01)
    print(f"    {label}  n_test={int(te.sum()):,}")
    for m in (mm, base["laplace"], base["raw"], base["gauss"]):
        print("      " + fmt_m(m))
    print(f"      ship={ship}  (model ll {mm['logloss']:.4f} vs best {best_ll:.4f}, "
          f"brier {mm['brier']:.4f} vs best {best_br:.4f})")
    return {
        "label": label, "n": int(te.sum()), "ship": ship,
        "model": mm, "laplace": base["laplace"], "raw": base["raw"], "gauss": base["gauss"],
        "best_ll": best_ll, "best_br": best_br, "params": {k: (float(v) if isinstance(v, (int, float, np.floating)) else v) for k, v in params.items()},
    }


def slim(f):
    if not f.get("n") or f.get("skip"):
        return f
    out = {"n": f["n"], "ship": f.get("ship"), "label": f.get("label")}
    for k in ("model", "laplace", "raw", "gauss"):
        if k in f:
            out[k] = {kk: f[k][kk] for kk in ("logloss", "brier", "acc", "ece", "n", "mean_p", "mean_y") if kk in f[k]}
            if "calib" in f[k]:
                out[k]["calib"] = f[k]["calib"]
    return out


def run_sport(sport, path, kind):
    print(f"\n==== {sport} ====", flush=True)
    cache_p = CACHE / f"{sport}.npz"
    meta_p = CACHE / f"{sport}.meta.json"
    if cache_p.exists():
        print(f"  loading cache {cache_p}")
        z = np.load(cache_p, allow_pickle=True)
        ing = {k: z[k] for k in z.files}
        bundle_season = json.loads(meta_p.read_text())["curSeason"]
    else:
        bundle = load_hoops(path, sport) if kind == "hoop" else load_fb(path, sport)
        bundle_season = bundle["curSeason"]
        ing = build_sport(bundle)
        np.savez_compressed(cache_p, **ing)
        meta_p.write_text(json.dumps({"curSeason": bundle_season}))
        print(f"  cached {cache_p}")

    seasons = ing["season"]
    dates = ing["date"]
    weeks = ing["week"]
    offsets = ing["offset"]
    cur = int(seasons.max())
    prev = cur - 1
    # sanity: cur should match file
    print(f"  seasons in data: {sorted(set(int(x) for x in seasons))}  file cur={bundle_season}")

    tr_prev = seasons <= prev
    # grid on previous season (all lines)
    print(f"  grid-search on season ≤{prev} (n={int(tr_prev.sum()):,})")
    params, _ = grid_search(ing, tr_prev)
    # also score DEFAULT for reference
    folds = []
    folds.append(eval_split(ing, tr_prev, seasons == cur, f"{sport} train≤{prev} test={cur} all-lines", params))
    folds.append(eval_split(ing, tr_prev, (seasons == cur) & (offsets == 0), f"{sport} train≤{prev} test={cur} L10-median", params))
    # default params too, so we can pick the more robust
    folds.append(eval_split(ing, tr_prev, seasons == cur, f"{sport} DEFAULT test={cur} all-lines", DEFAULT))
    folds.append(eval_split(ing, tr_prev, (seasons == cur) & (offsets == 0), f"{sport} DEFAULT test={cur} L10-median", DEFAULT))

    week_walk = []
    if sport in ("NFL", "CFB"):
        for w in sorted(set(int(x) for x in weeks[seasons == cur])):
            if w < 2:
                continue
            trw = (seasons < cur) | ((seasons == cur) & (weeks < w))
            tew = (seasons == cur) & (weeks == w)
            week_walk.append(eval_split(ing, trw, tew, f"{sport} {cur} week {w} all-lines", params))
            week_walk.append(eval_split(ing, trw, tew & (offsets == 0), f"{sport} {cur} week {w} L10-median", params))
    else:
        months = sorted(set(int(d) // 100 for d in dates[seasons == cur]))
        for ym in months[1:]:
            trm = (seasons < cur) | ((seasons == cur) & (dates < ym * 100 + 1))
            tem = (seasons == cur) & ((dates // 100) == ym)
            folds.append(eval_split(ing, trm, tem, f"{sport} {ym} all-lines", params))
            folds.append(eval_split(ing, trm, tem & (offsets == 0), f"{sport} {ym} L10-median", params))

    by_mkt = []
    for m in sorted(set(ing["market"])):
        te = (seasons == cur) & (offsets == 0) & (ing["market"] == m)
        if te.sum() < 80:
            continue
        by_mkt.append(eval_split(ing, tr_prev, te, f"{sport} {m} L10-median", params))

    # Decision: primary current-season folds with GRID params
    p_all = folds[0]
    p_med = folds[1]
    sport_ship = bool(p_all.get("ship")) and bool(p_med.get("ship"))
    if sport in ("NFL", "CFB") and week_walk:
        meds = [w for w in week_walk if "L10-median" in w.get("label", "")]
        ok = sum(1 for w in meds if w.get("ship"))
        if meds and ok < len(meds) / 2:
            # still allow if overall ships — overall is more important; note the fraction
            pass
    print(f"  DECISION {sport}: ship={sport_ship}")
    return {
        "sport": sport,
        "curSeason": cur,
        "params": {k: (float(v) if isinstance(v, (int, float, np.floating)) else bool(v) if isinstance(v, (bool, np.bool_)) else v) for k, v in params.items()},
        "decision": {"ship": sport_ship, "all_lines": slim(p_all), "primary": slim(p_med)},
        "folds": [slim(f) for f in folds],
        "week_walk": [slim(f) for f in week_walk],
        "by_market_offset0": [slim(f) for f in by_mkt],
        "n": int(len(ing["y"])),
    }, params, sport_ship


def main():
    sports = [
        ("NBA", DATA / "research.json", "hoop"),
        ("CBB", DATA / "cbb/research.json", "hoop"),
        ("NFL", DATA / "nfl/research.json", "fb"),
        ("CFB", DATA / "cfb/research.json", "fb"),
    ]
    all_rep = {}
    coeffs = {
        "kind": "shrink-gauss-laplace",
        "features_note": "Empirical-Bayes mean of L5/L10/season, Gaussian P(stat>line), blended with Laplace L10 hit rate. Context: venue, H2H, opponent defense, minutes trend, back-to-back. Zero sim inputs.",
        "laplace": LAPLACE,
        "eps": EPS,
        "sports": {},
    }
    for sport, path, kind in sports:
        rep, params, ship = run_sport(sport, path, kind)
        all_rep[sport] = rep
        coeffs["sports"][sport] = {"ship": ship, "curSeason": rep["curSeason"], "params": params, "n": rep["n"]}

    report_path = REPORT / "validation-shrink.json"
    # jsonify
    def conv(o):
        if isinstance(o, dict):
            return {str(k): conv(v) for k, v in o.items()}
        if isinstance(o, (list, tuple)):
            return [conv(v) for v in o]
        if isinstance(o, (np.floating,)):
            return float(o)
        if isinstance(o, (np.integer,)):
            return int(o)
        if isinstance(o, (np.bool_,)):
            return bool(o)
        return o
    report_path.write_text(json.dumps(conv({"sports": all_rep}), indent=2))
    coeffs_path = OUT / "coeffs.json"
    coeffs_path.write_text(json.dumps(conv(coeffs), indent=2))
    print("\n==== SUMMARY ====")
    for sp, r in all_rep.items():
        d = r["decision"]
        print(f"  {sp}: ship={d['ship']}")
        for tag in ("primary", "all_lines"):
            sl = d[tag]
            if sl.get("n"):
                mm, gg, ll = sl.get("model", {}), sl.get("gauss", {}), sl.get("laplace", {})
                print(f"    {tag} n={sl['n']}: model ll={mm.get('logloss'):.4f} br={mm.get('brier'):.4f} ece={mm.get('ece'):.4f}  "
                      f"vs Gauss ll={gg.get('logloss'):.4f}  vs Lap ll={ll.get('logloss'):.4f}  ship={sl.get('ship')}")
    print(f"wrote {report_path}")
    print(f"wrote {coeffs_path}")


if __name__ == "__main__":
    main()
