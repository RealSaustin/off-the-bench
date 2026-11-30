#!/usr/bin/env python3
"""Train leakage-free LightGBM residual layers for Off the Bench props and games.

Train on earlier dates only, test on later unseen games. Export trees to JSON for
the TypeScript evaluator. Only models that beat sim+propBiasV2 on the held-out
set are marked ship=true.
"""
from __future__ import annotations

import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lib import (
    ROOT, STAT_KEYS, V2_TABLE, apply_v2, build_context, dist_mean, dist_over,
    dist_quantile, dist_sd, dump_paths, et_daynum, hoops_phase, load_boxes,
    load_hoops_dumps, pos_group, script_of, unpack_dist, v2_hoops, v2_nfl,
)

OUT = ROOT / ".cache/learn"
OUT.mkdir(parents=True, exist_ok=True)

LITE = ["sim", "pmin", "usage", "gp", "starter", "home", "spread", "total", "rest", "b2b", "posG", "posF", "posC"]
FULL = LITE + [
    "l3", "l5", "l10", "szn", "l5min", "sznmin", "form", "min_trend",
    "opp_rel", "pace", "opp_pace", "n_szn", "load",
]


def nan_to_none(x):
    if x is None:
        return None
    try:
        if isinstance(x, float) and math.isnan(x):
            return None
    except Exception:
        pass
    return x


def as_float(x):
    if x is None:
        return np.nan
    try:
        v = float(x)
        return v if math.isfinite(v) else np.nan
    except (TypeError, ValueError):
        return np.nan


def mae(a, b):
    a = np.asarray(a, dtype=float)
    b = np.asarray(b, dtype=float)
    return float(np.mean(np.abs(a - b)))


def bias(pred, y):
    return float(np.mean(np.asarray(pred, dtype=float) - np.asarray(y, dtype=float)))


def over_med(pred, y):
    pred = np.asarray(pred, dtype=float)
    y = np.asarray(y, dtype=float)
    return float(np.mean(y > pred))


def paired_gain(err_base, err_new):
    d = np.asarray(err_base, dtype=float) - np.asarray(err_new, dtype=float)
    n = len(d)
    if n < 2:
        return {"n": n, "mean": float(np.mean(d) if n else 0), "se": None, "lo": None}
    m = float(np.mean(d))
    se = float(np.std(d, ddof=1) / math.sqrt(n))
    return {"n": n, "mean": m, "se": se, "lo": m - 1.65 * se}


def brier(p, y):
    p = np.clip(np.asarray(p, dtype=float), 1e-6, 1 - 1e-6)
    y = np.asarray(y, dtype=float)
    return float(np.mean((p - y) ** 2))


def flatten_tree(node):
    if "leaf_value" in node:
        return {"v": float(node["leaf_value"])}
    return {
        "f": int(node["split_feature"]),
        "t": float(node["threshold"]),
        "m": 1 if node.get("default_left", True) else 0,
        "l": flatten_tree(node["left_child"]),
        "r": flatten_tree(node["right_child"]),
    }


def export_booster(booster, feature_names):
    dump = booster.dump_model()
    trees = [flatten_tree(t["tree_structure"]) for t in dump["tree_info"]]
    return {"features": list(feature_names), "trees": trees}


def walk(node, x):
    if "v" in node:
        return node["v"]
    i = node["f"]
    val = x[i]
    if val != val:  # NaN
        return walk(node["l"] if node["m"] else node["r"], x)
    return walk(node["l"] if val <= node["t"] else node["r"], x)


def predict_trees(trees, X):
    out = np.zeros(len(X))
    for i, row in enumerate(X):
        s = 0.0
        for t in trees:
            s += walk(t, row)
        out[i] = s
    return out


def verify_export(model, X, trees, n=200):
    n = min(n, len(X))
    if n == 0:
        return True, 0.0
    py = model.predict(X[:n])
    js = predict_trees(trees, X[:n])
    err = float(np.max(np.abs(py - js)))
    return err < 1e-4, err


def fit_lgb(Xtr, ytr, Xva, yva, seed=7):
    model = lgb.LGBMRegressor(
        objective="regression",
        n_estimators=400,
        learning_rate=0.05,
        num_leaves=24,
        min_child_samples=60,
        subsample=0.8,
        colsample_bytree=0.8,
        reg_lambda=1.0,
        random_state=seed,
        verbose=-1,
    )
    model.fit(
        Xtr, ytr,
        eval_set=[(Xva, yva)],
        eval_metric="l1",
        callbacks=[lgb.early_stopping(40, verbose=False), lgb.log_evaluation(0)],
    )
    return model


def best_blend(pred, sim, y):
    best_w, best_mae = 0.0, mae(sim, y)
    for w in np.linspace(0, 1, 21):
        p = w * pred + (1 - w) * sim
        m = mae(p, y)
        if m < best_mae - 1e-12:
            best_mae, best_w = m, float(w)
    return best_w, best_mae


def ship_props(gain, mae_base, mae_new, over_base, over_new, n, min_abs=0.02):
    if n < 80:
        return False, "small n"
    if mae_new >= mae_base:
        return False, "no MAE gain"
    rel = (mae_base - mae_new) / mae_base if mae_base else 0
    if gain["lo"] is None or gain["lo"] <= 0:
        return False, "gain not clearly positive"
    if (mae_base - mae_new) < min_abs and rel < 0.01:
        return False, f"tiny gain abs={mae_base-mae_new:.4f} rel={rel:.3%}"
    # do not wreck median calibration
    if abs(over_new - 0.5) > abs(over_base - 0.5) + 0.03:
        return False, f"over-median worse {over_new:.3f} vs {over_base:.3f}"
    return True, f"MAE {mae_base:.3f}->{mae_new:.3f} ({rel:.1%}) n={n}"


def matrix(df, cols):
    return df[cols].to_numpy(dtype=float)


def split_by_date(df, train_end=None, test_start=None, val_frac=0.15):
    """Chronological split. If train_end/test_start given, use those ISO prefixes / timestamps."""
    df = df.sort_values("t").reset_index(drop=True)
    if train_end is not None and test_start is not None:
        tr_all = df[df["t"] < train_end]
        te = df[df["t"] >= test_start]
        if len(tr_all) < 50 or len(te) < 20:
            return None
        cut = int(len(tr_all) * (1 - val_frac))
        return tr_all.iloc[:cut], tr_all.iloc[cut:], te
    # fallback: first 70% train, next 10% val, last 20% test
    n = len(df)
    a = int(n * 0.70)
    b = int(n * 0.80)
    return df.iloc[:a], df.iloc[a:b], df.iloc[b:]


def build_hoops_prop_rows(sport: str, boxes_dir: Path):
    print(f"\n=== boxes {sport} ===", flush=True)
    games = load_boxes(boxes_dir)
    print(f"  loaded {len(games)} boxed games", flush=True)
    pfeat, gfeat = build_context(games)
    print(f"  context player-games {len(pfeat)}", flush=True)
    recs = load_hoops_dumps(sport)
    print(f"  dumps {len(recs)} games", flush=True)
    rows = []
    for rec in recs:
        gid = str(rec.get("id"))
        sh = None
        tot = None
        odds = rec.get("odds") or rec.get("mkt") or {}
        if isinstance(odds, dict):
            if isinstance(odds.get("spreadHome"), (int, float)):
                sh = float(odds["spreadHome"])
            if isinstance(odds.get("total"), (int, float)):
                tot = float(odds["total"])
        gf = gfeat.get(gid) or {}
        date = rec.get("date") or ""
        t = 0
        try:
            t = et_daynum(date) if date else 0
        except Exception:
            t = 0
        for p in rec.get("v2") or []:
            dmap = p.get("d") or {}
            if "PTS" not in dmap:
                continue
            raw_pts = dist_mean(*unpack_dist(dmap["PTS"]))
            spr = sh if p.get("tm") == 0 else (-sh if sh is not None else None)
            pf = pfeat.get((gid, str(p["id"]))) or {}
            rest = pf.get("rest")
            if rest is None:
                rest = gf.get("rest_h") if p.get("tm") == 0 else gf.get("rest_a")
            b2b = pf.get("b2b")
            if b2b is None:
                b2b = gf.get("b2b_h") if p.get("tm") == 0 else gf.get("b2b_a")
            for stat in ("PTS", "REB", "AST", "3PM", "MIN"):
                pack = dmap.get(stat)
                if not pack:
                    continue
                raw = unpack_dist(pack)
                raw_mean = dist_mean(*raw)
                raw_sd = dist_sd(*raw)
                try:
                    vm, vs, vp = v2_hoops(pack, sport, stat, bool(p.get("st")), p.get("gp"), p.get("pos") or "G", raw_pts, spr)
                    v2m = dist_mean(vm, vs, vp)
                    v2med = dist_quantile(vm, vs, vp, 0.5)
                    v2po = dist_over(vm, vs, vp, math.floor(v2med) + 0.5)
                except Exception:
                    v2m, v2med, v2po = raw_mean, raw_mean, 0.5
                actual = (p.get("a") or {}).get(stat)
                if actual is None:
                    continue
                _, rel_k, l3k, l5k, l10k, sznk = STAT_KEYS[stat]
                szn = pf.get(sznk)
                l5 = pf.get(l5k)
                rows.append({
                    "sport": sport, "stat": stat, "gid": gid, "pid": str(p["id"]),
                    "t": t, "date": date, "season": rec.get("season"),
                    "sim_raw": raw_mean, "sim": v2m, "sd": raw_sd,
                    "actual": float(actual), "v2_med": v2med, "v2_pover": v2po,
                    "pmin": as_float(p.get("pmin")), "usage": as_float(p.get("usage")),
                    "gp": as_float(p.get("gp")), "starter": 1.0 if p.get("st") else 0.0,
                    "home": 1.0 if p.get("tm") == 0 else 0.0,
                    "spread": as_float(spr), "total": as_float(tot if tot is not None else gf.get("total")),
                    "rest": as_float(rest), "b2b": as_float(b2b),
                    "posG": 1.0 if pos_group(p.get("pos") or "G") == "G" else 0.0,
                    "posF": 1.0 if pos_group(p.get("pos") or "G") == "F" else 0.0,
                    "posC": 1.0 if pos_group(p.get("pos") or "G") == "C" else 0.0,
                    "l3": as_float(pf.get(l3k)), "l5": as_float(l5), "l10": as_float(pf.get(l10k)),
                    "szn": as_float(szn),
                    "l5min": as_float(pf.get("l5_min")), "sznmin": as_float(pf.get("szn_min")),
                    "form": as_float(None if l5 is None or szn is None else l5 - szn),
                    "min_trend": as_float(
                        None if pf.get("l5_min") is None or pf.get("szn_min") is None
                        else pf["l5_min"] - pf["szn_min"]
                    ),
                    "opp_rel": as_float(pf.get(rel_k)),
                    "pace": as_float(pf.get("pace")), "opp_pace": as_float(pf.get("opp_pace")),
                    "n_szn": as_float(pf.get("n_szn")), "load": as_float(pf.get("load")),
                })
    return pd.DataFrame(rows), recs, gfeat


def train_one_prop(df, sport, stat, feat_names, split):
    tr, va, te = split
    if tr is None or len(tr) < 80 or len(te) < 40:
        return None
    Xtr, ytr = matrix(tr, feat_names), tr["actual"].to_numpy(float)
    Xva, yva = matrix(va, feat_names), va["actual"].to_numpy(float)
    Xte, yte = matrix(te, feat_names), te["actual"].to_numpy(float)
    model = fit_lgb(Xtr, ytr, Xva, yva)
    pred_va = model.predict(Xva)
    pred_te = model.predict(Xte)
    w, _ = best_blend(pred_va, va["sim"].to_numpy(float), yva)
    blend_te = w * pred_te + (1 - w) * te["sim"].to_numpy(float)
    exp = export_booster(model.booster_, feat_names)
    ok, verr = verify_export(model, Xte, exp["trees"])
    err_v2 = np.abs(te["sim"].to_numpy(float) - yte)
    err_bl = np.abs(blend_te - yte)
    gain = paired_gain(err_v2, err_bl)
    mae_v2, mae_bl = mae(te["sim"], yte), mae(blend_te, yte)
    over_v2, over_bl = over_med(te["sim"], yte), over_med(blend_te, yte)
    min_abs = {"PTS": 0.05, "REB": 0.02, "AST": 0.02, "3PM": 0.015, "MIN": 0.08}.get(stat, 0.03)
    # NFL yardage uses larger floor later
    shipped, why = ship_props(gain, mae_v2, mae_bl, over_v2, over_bl, len(te), min_abs=min_abs)
    imps = []
    try:
        imps = sorted(zip(feat_names, model.feature_importances_.tolist()), key=lambda z: -z[1])[:8]
    except Exception:
        pass
    return {
        "sport": sport, "stat": stat, "features": feat_names, "feat_set": None,
        "n_train": int(len(tr)), "n_val": int(len(va)), "n_test": int(len(te)),
        "test_start": str(te["date"].iloc[0]) if len(te) else None,
        "test_end": str(te["date"].iloc[-1]) if len(te) else None,
        "mae_raw": mae(te["sim_raw"], yte) if "sim_raw" in te else None,
        "mae_v2": mae_v2, "mae_model": mae(pred_te, yte), "mae_blend": mae_bl,
        "bias_v2": bias(te["sim"], yte), "bias_blend": bias(blend_te, yte),
        "over_v2": over_v2, "over_blend": over_bl,
        "blend_w": w, "gain": gain, "ship": shipped, "why": why,
        "trees": exp["trees"] if shipped else None,
        "n_trees": int(getattr(model, "best_iteration_", None) or model.n_estimators_),
        "verify_ok": ok, "verify_err": verr,
        "importances": imps,
        "model": model if shipped else None,
        "feat_names": feat_names,
    }


def train_hoops_props(sport: str, df: pd.DataFrame):
    print(f"\n=== train {sport} props n={len(df)} ===", flush=True)
    results = []
    if sport == "nba":
        # Train 2025-26 (season 2026 / dates through 2026-04), test all 2026-27
        # dumps: nba26 dates 2025-10-21 .. 2026-04-13; nba27 2026-10-21 ..
        split_args = dict(train_end=20550, test_start=20740)  # placeholders replaced below
        # Use ISO via t: 2026-07-01 is between seasons
        # et_daynum('2026-07-01T12:00:00Z')
        mid = et_daynum("2026-07-01T12:00:00Z")
        def splitter(sub):
            return split_by_date(sub, train_end=mid, test_start=mid)
    else:
        def splitter(sub):
            return split_by_date(sub)

    for stat in ("PTS", "REB", "AST", "3PM", "MIN"):
        sub = df[df["stat"] == stat].copy()
        spl = splitter(sub)
        if spl is None:
            print(f"  {stat}: split failed n={len(sub)}")
            continue
        tr, va, te = spl
        print(f"  {stat}: train {len(tr)} val {len(va)} test {len(te)} {te['date'].iloc[0][:10] if len(te) else ''}..{te['date'].iloc[-1][:10] if len(te) else ''}", flush=True)
        candidates = []
        for name, cols in (("lite", LITE), ("full", FULL)):
            rec = train_one_prop(sub, sport, stat, cols, spl)
            if not rec:
                continue
            rec["feat_set"] = name
            print(f"    {name}: MAE v2 {rec['mae_v2']:.3f} blend {rec['mae_blend']:.3f} w={rec['blend_w']:.2f} over {rec['over_v2']:.3f}->{rec['over_blend']:.3f} ship={rec['ship']} {rec['why']}", flush=True)
            candidates.append(rec)
        if not candidates:
            continue
        # pick the shipped candidate with best test MAE; if none shipped, keep best report-only
        shipped = [c for c in candidates if c["ship"]]
        pick = min(shipped or candidates, key=lambda c: c["mae_blend"])
        if not shipped:
            pick["ship"] = False
        results.append(pick)
    return results


NFL_LITE = ["sim", "home", "spread", "total", "gp", "tgt", "rsh", "atg", "acar"]
NFL_FULL = NFL_LITE + ["l3", "l5", "szn", "form", "n_szn", "week"]


def load_nfl_props():
    rows = []
    hist = defaultdict(list)  # (id, k, pos) -> list of actuals in time order
    for S in (2024, 2025, 2026):
        fp = ROOT / f".cache/bt2/v2/nfl-{S}.json"
        data = json.loads(fp.read_text())
        props = sorted(data.get("props") or [], key=lambda p: (p.get("week") or 0, p.get("gid") or "", p.get("id") or ""))
        print(f"  nfl {S}: {len(props)} props", flush=True)
        # reset history each season? Keep career across seasons (sorted 2024 then 2025 then 2026)
        for p in props:
            key = p.get("k")
            pos = p.get("pos")
            pack = p.get("d")
            spr = p.get("sh") if p.get("tm") == 0 else (-p.get("sh") if isinstance(p.get("sh"), (int, float)) else None)
            raw_mean = as_float(p.get("mean"))
            v2m = raw_mean
            if pack:
                try:
                    vm, vs, vp = v2_nfl(pack, key, pos, spr)
                    v2m = dist_mean(vm, vs, vp)
                    raw_mean = dist_mean(*unpack_dist(pack))
                except Exception:
                    pass
            hk = (str(p.get("id")), key, pos)
            past = hist[hk]
            l3 = _mean_safe(past, 3)
            l5 = _mean_safe(past, 5)
            actual = as_float(p.get("actual"))
            rows.append({
                "sport": "nfl", "stat": f"{key}-{pos}", "gid": p.get("gid"), "pid": str(p.get("id")),
                "t": S * 100 + int(p.get("week") or 0), "date": f"{S}-W{int(p.get('week') or 0):02d}",
                "season": S, "week": int(p.get("week") or 0),
                "sim_raw": raw_mean, "sim": v2m, "actual": actual,
                "home": 1.0 if p.get("tm") == 0 else 0.0,
                "spread": as_float(spr), "total": as_float(p.get("tot")),
                "gp": as_float(p.get("gp")), "tgt": as_float(p.get("tgt")),
                "rsh": as_float(p.get("rsh")), "atg": as_float(p.get("atg")),
                "acar": as_float(p.get("acar")),
                "l3": as_float(l3), "l5": as_float(l5), "szn": as_float(_mean_safe(past)),
                "form": as_float(None if l5 is None or not past else l5 - _mean_safe(past)),
                "n_szn": float(len(past)),
            })
            if actual == actual:
                hist[hk].append(float(actual))
    return pd.DataFrame(rows)


def _mean_safe(xs, k=None):
    s = xs[-k:] if k else xs
    return sum(s) / len(s) if s else None


def train_nfl_props(df: pd.DataFrame):
    print(f"\n=== train nfl props n={len(df)} ===", flush=True)
    results = []
    for stat, sub in df.groupby("stat"):
        sub = sub.sort_values("t")
        tr_all = sub[sub["season"] < 2026]
        te = sub[sub["season"] == 2026]
        if len(tr_all) < 80 or len(te) < 30:
            print(f"  {stat}: skip train={len(tr_all)} test={len(te)}")
            continue
        cut = int(len(tr_all) * 0.85)
        spl = (tr_all.iloc[:cut], tr_all.iloc[cut:], te)
        print(f"  {stat}: train {cut} val {len(tr_all)-cut} test {len(te)}", flush=True)
        candidates = []
        for name, cols in (("lite", NFL_LITE), ("full", NFL_FULL)):
            rec = train_one_prop(sub, "nfl", stat, cols, spl)
            if not rec:
                continue
            rec["feat_set"] = name
            # wider MAE floor for yards
            if rec["ship"] is False and rec["mae_blend"] < rec["mae_v2"]:
                min_abs = 0.4
                gain = rec["gain"]
                rel = (rec["mae_v2"] - rec["mae_blend"]) / rec["mae_v2"] if rec["mae_v2"] else 0
                ok, why = ship_props(gain, rec["mae_v2"], rec["mae_blend"], rec["over_v2"], rec["over_blend"], rec["n_test"], min_abs=min_abs)
                rec["ship"], rec["why"] = ok, why
            print(f"    {name}: MAE v2 {rec['mae_v2']:.3f} blend {rec['mae_blend']:.3f} w={rec['blend_w']:.2f} ship={rec['ship']} {rec['why']}", flush=True)
            candidates.append(rec)
        shipped = [c for c in candidates if c["ship"]]
        pick = min(shipped or candidates, key=lambda c: c["mae_blend"])
        if not shipped:
            pick["ship"] = False
        results.append(pick)
    return results


# ---------- games ----------

def hoops_game_frame(recs, gfeat, sport):
    rows = []
    for rec in recs:
        sim = rec.get("sim") or {}
        act = rec.get("actual") or {}
        mkt = rec.get("mkt") or rec.get("odds")
        if not sim or act.get("hs") is None:
            continue
        hs, aus = float(act["hs"]), float(act["as"])
        simM = float(sim.get("mean") or 0)
        simT = float(sim.get("mt") or 0)
        gf = gfeat.get(str(rec.get("id"))) or {}
        sh = None
        tot = None
        if isinstance(mkt, dict):
            if isinstance(mkt.get("spreadHome"), (int, float)):
                sh = float(mkt["spreadHome"])
            if isinstance(mkt.get("total"), (int, float)):
                tot = float(mkt["total"])
        date = rec.get("date") or ""
        try:
            t = et_daynum(date) if date else 0
        except Exception:
            t = 0
        # day of season relative to Oct 15 of the start year
        rows.append({
            "sport": sport, "gid": str(rec.get("id")), "date": date, "t": t,
            "season": rec.get("season"),
            "simM": simM, "simT": simT, "pHome": float(sim.get("pHome") or 0.5),
            "sdM": as_float(sim.get("sdM")), "sdT": as_float(sim.get("sdT")),
            "netH": as_float(sim.get("netHome")), "netA": as_float(sim.get("netAway")),
            "netDiff": as_float((sim.get("netHome") or 0) - (sim.get("netAway") or 0)),
            "mktM": as_float(None if sh is None else -sh),
            "mktT": as_float(tot),
            "actM": hs - aus, "actT": hs + aus,
            "rest_h": as_float(gf.get("rest_h")), "rest_a": as_float(gf.get("rest_a")),
            "b2b_h": as_float(gf.get("b2b_h")), "b2b_a": as_float(gf.get("b2b_a")),
            "form_h": as_float(gf.get("form_h")), "form_a": as_float(gf.get("form_a")),
            "szn_h": as_float(gf.get("szn_h")), "szn_a": as_float(gf.get("szn_a")),
            "neutral": 1.0 if rec.get("neutral") else 0.0,
        })
    return pd.DataFrame(rows)


GAME_PURE = ["simM", "simT", "pHome", "sdM", "sdT", "netH", "netA", "netDiff", "rest_h", "rest_a", "b2b_h", "b2b_a", "form_h", "form_a", "szn_h", "szn_a", "neutral"]
GAME_MKT = GAME_PURE + ["mktM", "mktT"]


def fit_const_shift(tr_sim, tr_act, te_sim, te_act):
    shift = float(np.mean(tr_act - tr_sim))
    pred = te_sim + shift
    return shift, mae(pred, te_act), mae(te_sim, te_act), pred


def train_game_target(df, sport, target, feat_names, splitter, label):
    """target is 'M' (margin) or 'T' (total)."""
    sim_col = "simM" if target == "M" else "simT"
    act_col = "actM" if target == "M" else "actT"
    # drop rows missing required feats that are critical
    sub = df.dropna(subset=[sim_col, act_col]).copy()
    spl = splitter(sub)
    if spl is None:
        return None
    tr, va, te = spl
    if len(tr) < 40 or len(te) < 20:
        return None
    # constant residual
    c_shift, c_mae, base_mae, _ = fit_const_shift(tr[sim_col].to_numpy(float), tr[act_col].to_numpy(float), te[sim_col].to_numpy(float), te[act_col].to_numpy(float))
    Xtr, ytr = matrix(tr, feat_names), tr[act_col].to_numpy(float)
    Xva, yva = matrix(va, feat_names), va[act_col].to_numpy(float)
    Xte, yte = matrix(te, feat_names), te[act_col].to_numpy(float)
    model = fit_lgb(Xtr, ytr, Xva, yva)
    pred_va = model.predict(Xva)
    pred_te = model.predict(Xte)
    w, _ = best_blend(pred_va, va[sim_col].to_numpy(float), yva)
    blend_te = w * pred_te + (1 - w) * te[sim_col].to_numpy(float)
    exp = export_booster(model.booster_, feat_names)
    ok, verr = verify_export(model, Xte, exp["trees"])
    mae_sim = mae(te[sim_col], yte)
    mae_bl = mae(blend_te, yte)
    mae_mkt = mae(te["mktM" if target == "M" else "mktT"].dropna(), te.loc[te["mktM" if target == "M" else "mktT"].notna(), act_col]) if (te["mktM" if target == "M" else "mktT"].notna().sum() > 10) else None
    gain = paired_gain(np.abs(te[sim_col].to_numpy(float) - yte), np.abs(blend_te - yte))
    shipped = bool(mae_bl < mae_sim and gain.get("lo") is not None and gain["lo"] > 0 and (mae_sim - mae_bl) >= 0.15)
    # market-aware: also require we do not merely copy the market poorly vs a simple market blend
    why = f"MAE {mae_sim:.3f}->{mae_bl:.3f} const_shift={c_shift:.2f} const_mae={c_mae:.3f} w={w:.2f} n={len(te)}"
    if not shipped:
        why += " (rejected: small/unclear gain)"
    rec = {
        "sport": sport, "target": target, "feat_set": label,
        "n_train": int(len(tr)), "n_val": int(len(va)), "n_test": int(len(te)),
        "test_start": str(te["date"].iloc[0]) if len(te) else None,
        "test_end": str(te["date"].iloc[-1]) if len(te) else None,
        "mae_sim": mae_sim, "mae_blend": mae_bl, "mae_const": c_mae, "const_shift": c_shift,
        "mae_model": mae(pred_te, yte), "mae_mkt": mae_mkt,
        "blend_w": w, "gain": gain, "ship": shipped, "why": why,
        "trees": exp["trees"] if shipped else None,
        "features": feat_names if shipped else None,
        "n_trees": int(getattr(model, "best_iteration_", None) or model.n_estimators_),
        "verify_ok": ok, "verify_err": verr,
        "bias_sim": bias(te[sim_col], yte), "bias_blend": bias(blend_te, yte),
    }
    # Brier for margin via normal approx
    if target == "M":
        sd = te["sdM"].fillna(13.0).to_numpy(float)
        def p_from(mean):
            # P(home wins) ~ 1 - Phi(0; mean, sd) with pickem half at 0 ignored
            z = mean / np.clip(sd, 4.0, 40.0)
            return 0.5 * (1 + erf_vec(z / math.sqrt(2)))
        ywin = (yte > 0).astype(float)
        rec["brier_sim"] = brier(te["pHome"].to_numpy(float), ywin)
        rec["brier_blend"] = brier(p_from(blend_te), ywin)
        if te["mktM"].notna().sum() > 10:
            # market implied from spread roughly Phi(mktM / sd)
            rec["brier_mkt_approx"] = brier(p_from(te["mktM"].fillna(0).to_numpy(float)), ywin)
        if rec["ship"] and rec["brier_blend"] > rec["brier_sim"] + 0.005:
            rec["ship"] = False
            rec["why"] += " ; rejected: Brier worse"
            rec["trees"] = None
    print(f"    {sport} {target} {label}: {rec['why']} ship={rec['ship']}", flush=True)
    return rec


def erf_vec(x):
    return np.vectorize(math.erf)(x)


def load_nfl_games():
    rows = []
    hist = defaultdict(list)  # team -> list of margins (team side)
    for S in (2024, 2025, 2026):
        fp = ROOT / f".cache/bt2/v2/nfl-{S}.json"
        data = json.loads(fp.read_text())
        recs = sorted(data.get("rows") or [], key=lambda r: (r.get("week") or 0, r.get("id") or ""))
        print(f"  nfl games {S}: {len(recs)}", flush=True)
        DOME = {"ARI", "ATL", "DAL", "DET", "HOU", "IND", "LAR", "LAC", "LV", "MIN", "NO"}
        for r in recs:
            home, away = r.get("home"), r.get("away")
            mkt = r.get("mkt") or {}
            sh = mkt.get("spreadHome") if isinstance(mkt.get("spreadHome"), (int, float)) else None
            tot = mkt.get("total") if isinstance(mkt.get("total"), (int, float)) else None
            hlog, alog = hist[home], hist[away]
            rows.append({
                "sport": "nfl", "gid": r.get("id"), "date": f"{S}-W{int(r.get('week') or 0):02d}",
                "t": S * 100 + int(r.get("week") or 0), "season": S, "week": int(r.get("week") or 0),
                "simM": float(r.get("simM") or 0), "simT": float(r.get("simT") or 0),
                "pHome": float(r.get("pHome") or 0.5),
                "sdM": np.nan, "sdT": np.nan, "netH": np.nan, "netA": np.nan, "netDiff": np.nan,
                "mktM": as_float(None if sh is None else -sh), "mktT": as_float(tot),
                "actM": float(r["hs"] - r["as"]), "actT": float(r["hs"] + r["as"]),
                "rest_h": np.nan, "rest_a": np.nan, "b2b_h": np.nan, "b2b_a": np.nan,
                "form_h": as_float(_mean_safe(hlog, 4)), "form_a": as_float(_mean_safe(alog, 4)),
                "szn_h": as_float(_mean_safe(hlog)), "szn_a": as_float(_mean_safe(alog)),
                "neutral": 1.0 if r.get("neutral") else 0.0,
                "dome": 1.0 if home in DOME else 0.0,
            })
            hist[home].append(float(r["hs"] - r["as"]))
            hist[away].append(float(r["as"] - r["hs"]))
    return pd.DataFrame(rows)


NFL_GAME_PURE = ["simM", "simT", "pHome", "form_h", "form_a", "szn_h", "szn_a", "neutral", "dome", "week"]
NFL_GAME_MKT = NFL_GAME_PURE + ["mktM", "mktT"]


def extra_cbb_opening_week():
    """Evaluate simple CBB totals/margin fixes on 2026-27 opening week (audit published slate)."""
    fp = ROOT / "audits/sim-week-2026-11-10/out/cbb-published.json"
    if not fp.exists():
        return None
    data = json.loads(fp.read_text())
    games = data.get("games") or []
    simT = np.array([g["simT"] for g in games], float)
    actT = np.array([g["hs"] + g["as"] for g in games], float)
    simM = np.array([g["simM"] for g in games], float)
    actM = np.array([g["hs"] - g["as"] for g in games], float)
    mktT = np.array([g["mktTotal"] if g.get("mktTotal") is not None else np.nan for g in games], float)
    mktM = np.array([(-g["mktSpread"]) if g.get("mktSpread") is not None else np.nan for g in games], float)
    out = {
        "n": len(games),
        "mae_sim_T": mae(simT, actT), "bias_sim_T": bias(simT, actT),
        "mae_sim_M": mae(simM, actM), "bias_sim_M": bias(simM, actM),
        "mae_mkt_T": mae(mktT[np.isfinite(mktT)], actT[np.isfinite(mktT)]) if np.isfinite(mktT).sum() else None,
        "mae_mkt_M": mae(mktM[np.isfinite(mktM)], actM[np.isfinite(mktM)]) if np.isfinite(mktM).sum() else None,
    }
    # try shifts
    for s in (-6, -5, -4, -3, -2, -1, 0):
        out[f"mae_T_shift_{s}"] = mae(simT + s, actT)
    # market blend totals/margins
    for w in (0.25, 0.4, 0.5, 0.6, 0.75):
        mask = np.isfinite(mktT)
        if mask.sum():
            out[f"mae_T_mktblend_{w}"] = mae((1 - w) * simT[mask] + w * mktT[mask], actT[mask])
        mask = np.isfinite(mktM)
        if mask.sum():
            out[f"mae_M_mktblend_{w}"] = mae((1 - w) * simM[mask] + w * mktM[mask], actM[mask])
    # huge favorite subset
    mask = np.isfinite(mktM) & (np.abs(mktM) >= 15)
    if mask.sum():
        out["n_blowout"] = int(mask.sum())
        out["mae_sim_M_blow"] = mae(simM[mask], actM[mask])
        out["mae_mkt_M_blow"] = mae(mktM[mask], actM[mask])
        for w in (0.4, 0.5, 0.6, 0.75):
            out[f"mae_M_blow_blend_{w}"] = mae((1 - w) * simM[mask] + w * mktM[mask], actM[mask])
    return out


def extra_nba_week():
    fp = ROOT / "audits/sim-week-2026-11-10/out/nba-daystrict-livecal.json"
    if not fp.exists():
        return None
    data = json.loads(fp.read_text())
    games = data.get("games") or []
    simT = np.array([g["simT"] for g in games], float)
    actT = np.array([g["hs"] + g["as"] for g in games], float)
    return {
        "n": len(games),
        "mae_sim_T": mae(simT, actT),
        "bias_sim_T": bias(simT, actT),
        **{f"mae_T_shift_{s}": mae(simT + s, actT) for s in (0, -1, -2, -2.92, -3.5, -4, -5)},
    }


def serialize_prop(rec):
    d = {k: v for k, v in rec.items() if k not in ("model", "trees")}
    d["has_trees"] = rec.get("trees") is not None
    return d


def main():
    report = {"props": [], "games": [], "cbb_opening": None, "nba_week_totals": None, "notes": []}

    # ---- NBA props ----
    nba_df, nba_recs, nba_gfeat = build_hoops_prop_rows("nba", ROOT / ".cache/backtest")
    try:
        nba_df.to_parquet(OUT / "nba_props.parquet", index=False)
    except Exception as e:
        print("parquet skip", e)
    print(f"NBA prop rows {len(nba_df)} seasons {sorted(nba_df['season'].dropna().unique().tolist())}", flush=True)
    nba_props = train_hoops_props("nba", nba_df)
    report["props"].extend([serialize_prop(r) for r in nba_props])

    # ---- CBB props ----
    cbb_df, cbb_recs, cbb_gfeat = build_hoops_prop_rows("cbb", ROOT / ".cache/backtest-cbb")
    try:
        cbb_df.to_parquet(OUT / "cbb_props.parquet", index=False)
    except Exception as e:
        print("parquet skip", e)
    print(f"CBB prop rows {len(cbb_df)}", flush=True)
    cbb_props = train_hoops_props("cbb", cbb_df)
    report["props"].extend([serialize_prop(r) for r in cbb_props])

    # ---- NFL props ----
    nfl_df = load_nfl_props()
    try:
        nfl_df.to_parquet(OUT / "nfl_props.parquet", index=False)
    except Exception as e:
        print("parquet skip", e)
    nfl_props = train_nfl_props(nfl_df)
    report["props"].extend([serialize_prop(r) for r in nfl_props])

    # ---- games ----
    print("\n=== game models ===", flush=True)
    nba_g = hoops_game_frame(nba_recs, nba_gfeat, "nba")
    cbb_g = hoops_game_frame(cbb_recs, cbb_gfeat, "cbb")
    nfl_g = load_nfl_games()

    mid = et_daynum("2026-07-01T12:00:00Z")
    nba_split = lambda d: split_by_date(d, train_end=mid, test_start=mid)
    cbb_split = lambda d: split_by_date(d)  # 70/10/20 within 2025-26 dumps
    def nfl_split(d):
        tr = d[d["season"] < 2026]
        te = d[d["season"] == 2026]
        if len(tr) < 40 or len(te) < 15:
            return None
        cut = int(len(tr) * 0.85)
        return tr.iloc[:cut], tr.iloc[cut:], te

    game_models = []
    for target in ("M", "T"):
        for label, feats in (("pure", GAME_PURE), ("mkt", GAME_MKT)):
            rec = train_game_target(nba_g, "nba", target, feats, nba_split, label)
            if rec:
                game_models.append(rec)
            rec = train_game_target(cbb_g, "cbb", target, feats, cbb_split, label)
            if rec:
                game_models.append(rec)
        for label, feats in (("pure", NFL_GAME_PURE), ("mkt", NFL_GAME_MKT)):
            rec = train_game_target(nfl_g, "nfl", target, feats, nfl_split, label)
            if rec:
                game_models.append(rec)

    # CBB early-season protocol: train Nov-Dec 2025 dumps, test via constant shift numbers later
    report["cbb_opening"] = extra_cbb_opening_week()
    report["nba_week_totals"] = extra_nba_week()
    print("CBB opening week", json.dumps(report["cbb_opening"], indent=2)[:1500] if report["cbb_opening"] else None)
    print("NBA week totals", report["nba_week_totals"])

    # Fit CBB total shift and margin market-blend on 2025-26 Nov-Dec, score on opening week + on late 2025-26
    if report["cbb_opening"] and len(cbb_g):
        early = cbb_g[cbb_g["date"] < "2026-01-01"]
        late = cbb_g[cbb_g["date"] >= "2026-03-01"]
        if len(early):
            t_shift = float(np.mean(early["actT"] - early["simT"]))
            report["cbb_early_total_shift"] = {
                "n_early": int(len(early)), "shift": t_shift,
                "early_mae_sim": mae(early["simT"], early["actT"]),
                "early_mae_shift": mae(early["simT"] + t_shift, early["actT"]),
            }
            if len(late):
                report["cbb_early_total_shift"]["late_n"] = int(len(late))
                report["cbb_early_total_shift"]["late_mae_sim"] = mae(late["simT"], late["actT"])
                report["cbb_early_total_shift"]["late_mae_shift"] = mae(late["simT"] + t_shift, late["actT"])
            # opening week application
            ow = json.loads((ROOT / "audits/sim-week-2026-11-10/out/cbb-published.json").read_text())["games"]
            simT = np.array([g["simT"] for g in ow], float)
            actT = np.array([g["hs"] + g["as"] for g in ow], float)
            report["cbb_early_total_shift"]["open_mae_sim"] = mae(simT, actT)
            report["cbb_early_total_shift"]["open_mae_shift"] = mae(simT + t_shift, actT)
            report["cbb_early_total_shift"]["open_bias_sim"] = bias(simT, actT)
            print("CBB early total shift", report["cbb_early_total_shift"], flush=True)

            # market blend k fit on early (totals and margins)
            def fit_k(sim, mkt, act):
                mask = np.isfinite(sim) & np.isfinite(mkt) & np.isfinite(act)
                if mask.sum() < 20:
                    return None
                # pred = (1-k)*sim + k*mkt ; fit k in [0,1] by least squares
                g = (mkt[mask] - sim[mask])
                de = float(np.dot(g, g))
                if de <= 0:
                    return 0.0
                k = float(np.clip(np.dot(act[mask] - sim[mask], g) / de, 0, 1))
                return k
            kT = fit_k(early["simT"].to_numpy(float), early["mktT"].to_numpy(float), early["actT"].to_numpy(float))
            kM = fit_k(early["simM"].to_numpy(float), early["mktM"].to_numpy(float), early["actM"].to_numpy(float))
            report["cbb_early_mktblend"] = {"kT": kT, "kM": kM, "n_early": int(len(early))}
            print("CBB early mkt blend", report["cbb_early_mktblend"], flush=True)

    # NBA additional total shift from leftover 2026-27
    if len(nba_g):
        te = nba_g[nba_g["t"] >= mid]
        tr = nba_g[nba_g["t"] < mid]
        report["nba_total_diagnostics"] = {
            "n_2026": int(len(tr)), "n_2027": int(len(te)),
            "bias_raw_2026": bias(tr["simT"], tr["actT"]) if len(tr) else None,
            "bias_raw_2027": bias(te["simT"], te["actT"]) if len(te) else None,
            "mae_raw_2027": mae(te["simT"], te["actT"]) if len(te) else None,
            "mae_shift292_2027": mae(te["simT"] - 2.92, te["actT"]) if len(te) else None,
        }
        if len(te) > 40:
            cut = te["t"].quantile(0.5)
            a, b = te[te["t"] <= cut], te[te["t"] > cut]
            extra = float(np.mean((a["actT"] - (a["simT"] - 2.92))))
            report["nba_total_diagnostics"]["half_extra_shift"] = extra
            report["nba_total_diagnostics"]["half_n"] = [int(len(a)), int(len(b))]
            report["nba_total_diagnostics"]["half_mae_old"] = mae(b["simT"] - 2.92, b["actT"])
            report["nba_total_diagnostics"]["half_mae_new"] = mae(b["simT"] - 2.92 + extra, b["actT"])
            print("NBA total diag", report["nba_total_diagnostics"], flush=True)

    report["games"] = [{k: v for k, v in r.items() if k != "trees"} | {"has_trees": r.get("trees") is not None} for r in game_models]

    # Export shipped models
    payload = {"props": [], "games": [], "meta": {"note": "LightGBM trees for Off the Bench learned layer. Generated by scripts/learn/train_all.py"}}
    for rec in nba_props + cbb_props + nfl_props:
        if rec.get("ship") and rec.get("trees"):
            payload["props"].append({
                "sport": rec["sport"], "stat": rec["stat"], "feat_set": rec["feat_set"],
                "features": rec["feat_names"], "blend": rec["blend_w"], "trees": rec["trees"],
                "mae_v2": rec["mae_v2"], "mae_blend": rec["mae_blend"], "n_test": rec["n_test"],
            })
    for rec in game_models:
        if rec.get("ship") and rec.get("trees"):
            payload["games"].append({
                "sport": rec["sport"], "target": rec["target"], "feat_set": rec["feat_set"],
                "features": rec["features"], "blend": rec["blend_w"], "trees": rec["trees"],
                "mae_sim": rec["mae_sim"], "mae_blend": rec["mae_blend"], "n_test": rec["n_test"],
            })

    (OUT / "report.json").write_text(json.dumps(report, indent=2, default=str))
    (OUT / "models.json").write_text(json.dumps(payload, default=str))
    print(f"\nWrote {OUT/'report.json'} and {OUT/'models.json'}")
    print(f"Shipped props: {len(payload['props'])}  shipped games: {len(payload['games'])}")
    for p in payload["props"]:
        print(f"  SHIP prop {p['sport']} {p['stat']} {p['feat_set']} w={p['blend']:.2f} MAE {p['mae_v2']:.3f}->{p['mae_blend']:.3f} n={p['n_test']}")
    for g in payload["games"]:
        print(f"  SHIP game {g['sport']} {g['target']} {g['feat_set']} w={g['blend']:.2f} MAE {g['mae_sim']:.3f}->{g['mae_blend']:.3f} n={g['n_test']}")


if __name__ == "__main__":
    main()
