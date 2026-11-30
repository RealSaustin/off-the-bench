#!/usr/bin/env python3
"""Retrain NFL props without leaked atg/acar, plus extra diagnostics."""
from __future__ import annotations
import json, sys
from pathlib import Path
import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from train_all import (
    NFL_FULL, ROOT, OUT, et_daynum, load_nfl_props, train_one_prop,
    serialize_prop, mae, bias, load_hoops_dumps, hoops_game_frame,
)

# drop leaked this-game actuals
NFL_LITE2 = ["sim", "home", "spread", "total", "gp", "tgt", "rsh"]
NFL_FULL2 = NFL_LITE2 + ["l3", "l5", "szn", "form", "n_szn", "week"]

def main():
    df = load_nfl_props()
    # confirm leakage signal: correlation of atg with actual for REC
    rec = df[df["stat"].str.startswith("REC")]
    if "atg" in rec.columns:
        print("corr atg vs actual REC", rec["atg"].corr(rec["actual"]))
        print("corr tgt (profile) vs actual REC", rec["tgt"].corr(rec["actual"]))
        print("corr acar vs actual RUSH", df[df["stat"]=="RUSH-RB"]["acar"].corr(df[df["stat"]=="RUSH-RB"]["actual"]))

    results = []
    for stat, sub in df.groupby("stat"):
        sub = sub.sort_values("t")
        tr_all = sub[sub["season"] < 2026]
        te = sub[sub["season"] == 2026]
        if len(tr_all) < 80 or len(te) < 30:
            print(f"skip {stat}")
            continue
        cut = int(len(tr_all) * 0.85)
        spl = (tr_all.iloc[:cut], tr_all.iloc[cut:], te)
        print(f"\n{stat} train {cut} val {len(tr_all)-cut} test {len(te)}")
        cands = []
        for name, cols in (("lite", NFL_LITE2), ("full", NFL_FULL2)):
            rec = train_one_prop(sub, "nfl", stat, cols, spl)
            if not rec:
                continue
            rec["feat_set"] = name
            print(f"  {name}: MAE v2 {rec['mae_v2']:.3f} blend {rec['mae_blend']:.3f} w={rec['blend_w']:.2f} over {rec['over_v2']:.3f}->{rec['over_blend']:.3f} ship={rec['ship']} {rec['why']}")
            cands.append(rec)
        shipped = [c for c in cands if c["ship"]]
        pick = min(shipped or cands, key=lambda c: c["mae_blend"])
        if not shipped:
            pick["ship"] = False
        results.append(pick)

    # NBA monthly total bias from dumps (no boxes needed)
    recs = load_hoops_dumps("nba")
    rows = []
    for r in recs:
        sim = r.get("sim") or {}
        act = r.get("actual") or {}
        if act.get("hs") is None:
            continue
        date = r.get("date") or ""
        rows.append({
            "date": date, "season": r.get("season"),
            "simT": float(sim.get("mt") or 0),
            "actT": float(act["hs"] + act["as"]),
            "month": date[:7],
        })
    g = pd.DataFrame(rows)
    print("\n=== NBA monthly total bias (raw sim) ===")
    for month, s in g.groupby("month"):
        raw_bias = bias(s["simT"], s["actT"])
        print(f"  {month} n={len(s):4d} bias={raw_bias:+.2f} mae={mae(s['simT'], s['actT']):.2f} mae_-2.92={mae(s['simT']-2.92, s['actT']):.2f} mae_-4.4={mae(s['simT']-4.4, s['actT']):.2f}")

    payload = {"props": []}
    for rec in results:
        if rec.get("ship") and rec.get("trees"):
            payload["props"].append({
                "sport": "nfl", "stat": rec["stat"], "feat_set": rec["feat_set"],
                "features": rec["feat_names"], "blend": rec["blend_w"], "trees": rec["trees"],
                "mae_v2": rec["mae_v2"], "mae_blend": rec["mae_blend"], "n_test": rec["n_test"],
            })
            print("SHIP", rec["stat"], rec["feat_set"], rec["why"])
    (OUT / "nfl_noleak_report.json").write_text(json.dumps([serialize_prop(r) for r in results], indent=2, default=str))
    (OUT / "nfl_noleak_models.json").write_text(json.dumps(payload, default=str))
    print("shipped", len(payload["props"]))

if __name__ == "__main__":
    main()
