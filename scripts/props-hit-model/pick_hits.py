#!/usr/bin/env python3
"""Pick-side hit rates at realistic lines, held-out current season.

When the model picks its higher-probability side, does it hit more than 50%
(and the -110 break-even of 52.4%)? Scored two ways:

  A) L10-median line (the app's default). This line is floor(median)+0.5, which
     for integer box scores sits a bit high, so the unconditional under rate
     can already exceed 50%. We report that base rate so a raw 'always under'
     is not mistaken for model skill.

  B) The 'fair-ish' line: among the five synthetic lines around the L10 median,
     the one whose L10 Gaussian P(over) is closest to 50%. That is the closest
     we can get to a book line without actual posted numbers. Unconditional
     P(over) should sit near 50%, so a 52%+ pick hit is more meaningful.

Confidence buckets are on max(p, 1-p): all leans, 52%+, 55%+, 60%+, 65%+, 70%+.
Pushes were already dropped when samples were built.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from eval_shrink import (
    CACHE, REPORT, DEFAULT, predict, predict_gauss, baselines, slice_ing,
)
from train import CLIP_P

# Sport params from the validated shrink fit (CBB will also be scored as gauss)
from json import loads
COEFFS = loads((Path("/workspace/propedge/src/propsModel/coeffs.json")).read_text())


def params_for(sport):
    p = dict(DEFAULT)
    raw = COEFFS["sports"][sport]["params"]
    p.update({k: (bool(v) if k == "use_t" else float(v) if isinstance(v, (int, float)) else v) for k, v in raw.items()})
    p["use_t"] = bool(p.get("use_t"))
    return p


def gauss_only():
    p = dict(DEFAULT)
    p.update(k_prior=0.0, w5=0.0, a_venue=0.0, a_h2h=0.0, a_opp=0.0, a_min=0.0, a_b2b=0.0,
             k_sig=0.0, w_dist=1.0, cap_lo=0.02, cap_hi=0.98, use_t=False)
    return p


def load(sport):
    z = np.load(CACHE / f"{sport}.npz", allow_pickle=True)
    return {k: z[k] for k in z.files}


def pick_table(y, p, label):
    """y=1 over, p=P(over). Pick the higher side; tie (exactly 0.5) skipped."""
    conf = np.maximum(p, 1 - p)
    side_over = p >= 0.5
    # If p==0.5, it's a coin flip pick; count it as a lean of 50%, include in 'all'
    hit = np.where(side_over, y == 1, y == 0)
    rows = []
    thresholds = [("all leans", 0.5), ("52%+", 0.52), ("55%+", 0.55), ("60%+", 0.60), ("65%+", 0.65), ("70%+", 0.70)]
    for name, t in thresholds:
        if name == "all leans":
            m = np.ones(len(p), dtype=bool)
        else:
            m = conf >= t
        n = int(m.sum())
        if n == 0:
            rows.append({"bucket": name, "n": 0, "hits": 0, "rate": None, "mean_conf": None, "pick_over": None})
            continue
        hits = int(hit[m].sum())
        rate = hits / n
        rows.append({
            "bucket": name, "n": n, "hits": hits, "rate": rate,
            "mean_conf": float(conf[m].mean()),
            "pick_over": float(side_over[m].mean()),
            "vs50": rate - 0.5,
            "vs524": rate - 0.524,
        })
    # always-under and always-over base rates (for honesty at biased lines)
    n = len(y)
    under_rate = float((y == 0).mean())
    over_rate = float((y == 1).mean())
    return {
        "label": label, "n": n, "over_base": over_rate, "under_base": under_rate,
        "mean_p": float(p.mean()), "mean_conf": float(conf.mean()),
        "buckets": rows,
    }


def fmt_tbl(t):
    lines = [f"    {t['label']}  n={t['n']:,}  base over={t['over_base']:.3f} under={t['under_base']:.3f}  "
             f"model p̄={t['mean_p']:.3f} conf̄={t['mean_conf']:.3f}"]
    lines.append(f"      {'bucket':<10} {'n':>8} {'hits':>8}  {'rate':>7}  {'vs 50':>7}  {'vs 52.4':>8}  {'conf':>6}  {'pick OV':>7}")
    for b in t["buckets"]:
        if b["n"] == 0:
            lines.append(f"      {b['bucket']:<10} {0:8}        —")
            continue
        lines.append(
            f"      {b['bucket']:<10} {b['n']:8,} {b['hits']:8,}  {b['rate']*100:6.1f}%  {b['vs50']*100:+6.1f}pp  {b['vs524']*100:+6.1f}pp  "
            f"{b['mean_conf']*100:5.1f}%  {b['pick_over']*100:6.1f}%"
        )
    return "\n".join(lines)


def fair_mask(ing, te):
    """For each (we need a game key). Samples are (player-game-market, offset).
    Group by a stable id: we don't have player id, but date+season+market+mu10+n10+s10+line-offset
    is unique enough if we group by everything except offset and line and y.

    Simpler: within the test mask, group rows that share date, season, week, market,
    mu10, n10, s10, mu5, venue, h2h, opp_z (same player-game-market), pick the offset
    whose Gaussian P(over) at that line is closest to 0.5.
    """
    idx = np.flatnonzero(te)
    dates = ing["date"][idx]
    seasons = ing["season"][idx]
    weeks = ing["week"][idx]
    mkts = ing["market"][idx]
    mu10 = ing["mu10"][idx]
    s10 = ing["s10"][idx]
    n10 = ing["n10"][idx]
    mu5 = ing["mu5"][idx]
    h2h = ing["h2h_mu"][idx]
    opp = ing["opp_z"][idx]
    line = ing["line"][idx]
    g = predict_gauss(mu10, s10, line)
    dist = np.abs(g - 0.5)
    # composite key as string — a bit slow but n is hundreds of thousands, ok
    keys = [
        (int(dates[i]), int(seasons[i]), int(weeks[i]), str(mkts[i]),
         round(float(mu10[i]), 5), round(float(s10[i]), 5), int(n10[i]),
         round(float(mu5[i]), 5), round(float(h2h[i]), 5), round(float(opp[i]), 5))
        for i in range(len(idx))
    ]
    # pick min dist per key; stable
    best = {}
    for i, k in enumerate(keys):
        d = dist[i]
        if k not in best or d < best[k][0] or (d == best[k][0] and abs(ing["offset"][idx[i]]) < best[k][1]):
            best[k] = (d, abs(int(ing["offset"][idx[i]])), i)
    chosen = np.array([best[k][2] for k in best], dtype=int)
    return idx[chosen]


def run_sport(sport):
    ing = load(sport)
    seasons = ing["season"]
    offsets = ing["offset"]
    cur = int(seasons.max())
    te_med = (seasons == cur) & (offsets == 0)
    te_all = seasons == cur
    par = params_for(sport)
    out = {"sport": sport, "cur": cur, "params": par, "tables": {}}

    def score(mask, tag, par_):
        if mask.dtype == np.bool_ and mask.shape == ing["y"].shape:
            sl = slice_ing(ing, mask)
            p = predict(sl, par_)
            y = sl["y"]
        else:
            # mask is integer indices
            sl = {k: (v[mask] if isinstance(v, np.ndarray) else v) for k, v in ing.items()}
            p = predict(sl, par_)
            y = sl["y"]
        return pick_table(y, p, tag)

    # A: L10 median, shrink model
    out["tables"]["median_shrink"] = score(te_med, f"{sport} L10-median shrink", par)
    # A2: L10 median, pure gauss (for CBB comparison and as a baseline pick)
    out["tables"]["median_gauss"] = score(te_med, f"{sport} L10-median Gauss-only", gauss_only())
    # Laplace pick (hr10_lap >= 0.5 -> over)
    sl = slice_ing(ing, te_med)
    out["tables"]["median_laplace"] = pick_table(sl["y"], sl["hr10_lap"], f"{sport} L10-median Laplace pick")

    # B: fair-ish line among ±2 offsets
    fair_idx = fair_mask(ing, te_all)
    out["tables"]["fair_shrink"] = score(fair_idx, f"{sport} fair-line shrink", par)
    out["tables"]["fair_gauss"] = score(fair_idx, f"{sport} fair-line Gauss-only", gauss_only())
    slf = {k: (v[fair_idx] if isinstance(v, np.ndarray) else v) for k, v in ing.items()}
    out["tables"]["fair_laplace"] = pick_table(slf["y"], slf["hr10_lap"], f"{sport} fair-line Laplace pick")

    # NFL/CFB week-walk on fair and median, shrink only, 'all leans' and 55%+
    week_rows = []
    if sport in ("NFL", "CFB"):
        weeks = sorted(set(int(w) for w in ing["week"][seasons == cur]))
        for w in weeks:
            if w < 2:
                continue
            med = te_med & (ing["week"] == w)
            t = score(med, f"wk{w} median", par)
            week_rows.append({"week": w, "kind": "median", **{b["bucket"]: b for b in t["buckets"]}, "n": t["n"], "under_base": t["under_base"]})
        # fair by week: filter fair_idx
        fw = ing["week"][fair_idx]
        for w in weeks:
            if w < 2:
                continue
            sub = fair_idx[fw == w]
            if len(sub) < 50:
                continue
            t = score(sub, f"wk{w} fair", par)
            week_rows.append({"week": w, "kind": "fair", **{b["bucket"]: b for b in t["buckets"]}, "n": t["n"], "under_base": t["under_base"]})
    out["week"] = week_rows
    return out


def main():
    sports = ["NBA", "CBB", "NFL", "CFB"]
    all_ = {}
    print("PICK-SIDE HIT RATES (held-out current season). -110 break-even is 52.4%.\n")
    for sp in sports:
        print(f"==== {sp} ====")
        r = run_sport(sp)
        all_[sp] = r
        for k in ("median_shrink", "median_gauss", "median_laplace", "fair_shrink", "fair_gauss", "fair_laplace"):
            print(fmt_tbl(r["tables"][k]))
            print()
        if r["week"]:
            print("    week-walk (shrink):")
            for w in r["week"]:
                a = w.get("all leans") or {}
                c = w.get("55%+") or {}
                def fmtb(b):
                    if not b or not b.get("n"):
                        return "—"
                    return f"{b['rate']*100:.1f}% n={b['n']}"
                print(f"      {sp} {w['kind']} wk{w['week']}: all {fmtb(a)}  55%+ {fmtb(c)}  under-base={w['under_base']*100:.1f}%")
        print()
    path = REPORT / "pick-hits.json"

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
    # drop raw params numpy
    dump = {}
    for sp, r in all_.items():
        dump[sp] = {"cur": r["cur"], "tables": r["tables"], "week": r["week"]}
    path.write_text(json.dumps(conv(dump), indent=2))
    print(f"wrote {path}")


if __name__ == "__main__":
    main()
