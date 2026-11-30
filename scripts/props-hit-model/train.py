#!/usr/bin/env python3
"""Walk-forward props hit model: P(stat > line) from player history only. No sim inputs.

Trains a regularized logistic regression per sport and market group. Features are
computed from games strictly before the target game (no leakage). Synthetic lines
are the pre-game L10 median plus offsets, so the model learns P(stat > line) at
realistic levels a user would type from a sportsbook.

Baselines: (a) raw L10 hit rate at the same line (clipped for log loss),
Laplace-smoothed L10, and a Gaussian from the L10 mean/sd.
(b) Shrunk sim % is not scored here: historical sim PMFs are not stored, and
re-simulating thousands of past games is out of scope. This model uses zero
sim features, so a fair OOS comparison is history-only.

Usage:
  /workspace/propedge/.venv-learn/bin/python scripts/props-hit-model/train.py
"""
from __future__ import annotations

import json
import math
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone, timedelta
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

ROOT = Path("/workspace/propedge")
OUT = ROOT / "src/propsModel"
REPORT = ROOT / "scripts/props-hit-model"
DATA = ROOT / "public/data"

# Feature names, in order. Keep in sync with src/propsModel/features.ts
FEATS = [
    "z10", "z5", "z20", "zszn",
    "hr5", "hr10", "hr20", "hrszn",
    "logit_hr10",
    "trend",
    "home",
    "venue_z",
    "h2h_z", "h2h_n",
    "b2b", "rest",
    "opp_z",
    "min_trend",
    "n10",
    "cv",
    "gp",
]

EPS = 0.5  # floor on std in z-scores, same units as the stat
CLIP_P = 1e-3  # for baseline log loss when raw rate is 0 or 1
LAPLACE = 1.0  # (hits + 1) / (n + 2)


def sigmoid(x):
    x = np.clip(x, -30, 30)
    return 1.0 / (1.0 + np.exp(-x))


def logit(p, lo=0.02, hi=0.98):
    q = min(hi, max(lo, p))
    return math.log(q / (1 - q))


def mean(xs):
    return sum(xs) / len(xs) if xs else 0.0


def stdev(xs, mu=None):
    if len(xs) < 2:
        return 0.0
    m = mean(xs) if mu is None else mu
    return math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1))


def median_half(vals):
    if not vals:
        return 0.5
    v = sorted(vals)
    n = len(v)
    mid = v[(n - 1) // 2] if n % 2 else 0.5 * (v[n // 2 - 1] + v[n // 2])
    return max(0.5, math.floor(mid) + 0.5)


def hit_over(vals, line):
    """(over, under, n_non_push) at line."""
    o = u = 0
    for v in vals:
        if v > line:
            o += 1
        elif v < line:
            u += 1
    return o, u, o + u


def laplace_hr(vals, line):
    o, u, n = hit_over(vals, line)
    return (o + LAPLACE) / (n + 2 * LAPLACE)


def ymd_to_day(ymd: int) -> int:
    y, m, d = ymd // 10000, (ymd % 10000) // 100, ymd % 100
    return int(datetime(y, m, d, tzinfo=timezone.utc).timestamp() // 86400)


def iso_to_ymd(iso: str) -> int:
    s = iso.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        t = datetime.fromisoformat(s)
    except ValueError:
        # YYYY-MM-DD
        t = datetime.strptime(s[:10], "%Y-%m-%d")
    if t.tzinfo is None:
        t = t.replace(tzinfo=timezone.utc)
    # US Eastern calendar date, same rule as the research pages
    eastern = t.astimezone(timezone(timedelta(hours=-5)))
    return eastern.year * 10000 + eastern.month * 100 + eastern.day


# ---- market definitions ------------------------------------------------------

def hoop_markets():
    # (id, step, value_fn)  value_fn(row_dict) -> float
    def v(key):
        return lambda r, k=key: float(r[k])

    def comb(*keys):
        return lambda r, ks=keys: float(sum(r[k] for k in ks))

    # PrizePicks-style fantasy, matching src/research/stats.ts FP_WEIGHTS
    # We'll look up weights at runtime; default classic: pts=1,reb=1.2,ast=1.5,stl=3,blk=3,tov=-1
    def fp(r):
        return r["pts"] + 1.2 * r["reb"] + 1.5 * r["ast"] + 3 * r["stl"] + 3 * r["blk"] - r["tov"]

    return [
        ("pts", 0.5, v("pts")),
        ("reb", 0.5, v("reb")),
        ("ast", 0.5, v("ast")),
        ("3pm", 0.5, v("tpm")),
        ("pra", 0.5, comb("pts", "reb", "ast")),
        ("pr", 0.5, comb("pts", "reb")),
        ("pa", 0.5, comb("pts", "ast")),
        ("ra", 0.5, comb("reb", "ast")),
        ("stl", 0.5, v("stl")),
        ("blk", 0.5, v("blk")),
        ("to", 0.5, v("tov")),
        ("fp", 0.5, fp),
    ]


def fb_markets(sport: str):
    def g(k):
        return lambda r, kk=k: float(r["stats"].get(kk, 0) or 0)

    def add(*ks):
        return lambda r, kks=ks: float(sum(r["stats"].get(k, 0) or 0 for k in kks))

    mk = [
        ("pyds", 5, g("passingYards"), ["QB"]),
        ("cmp", 1, g("completions"), ["QB"]),
        ("att", 1, g("passingAttempts"), ["QB"]),
        ("ptd", 1, g("passingTouchdowns"), ["QB"]),
        ("int", 1, g("interceptions"), ["QB"]),
        ("ryds", 5, g("rushingYards"), ["QB", "RB", "WR", "TE"]),
        ("ratt", 1, g("rushingAttempts"), ["RB", "QB"]),
        ("lrush", 2, g("longRushing"), ["RB", "QB"]),
        ("rec", 1, g("receptions"), ["WR", "TE", "RB"]),
        ("ryd", 5, g("receivingYards"), ["WR", "TE", "RB"]),
        ("lrec", 2, g("longReception"), ["WR", "TE", "RB"]),
        ("tgt", 1, g("receivingTargets"), ["WR", "TE", "RB"]),
        ("scrim", 5, add("rushingYards", "receivingYards"), ["RB"]),
        ("tds", 1, add("rushingTouchdowns", "receivingTouchdowns"), ["QB", "RB", "WR", "TE"]),
    ]
    if sport == "NFL":
        mk += [
            ("dtk", 1, g("totalTackles"), ["DL", "LB", "CB", "S"]),
            ("dsol", 1, g("soloTackles"), ["DL", "LB", "CB", "S"]),
            ("dsk", 1, g("sacks"), ["DL", "LB", "CB", "S"]),
            ("dtfl", 1, g("stuffs"), ["DL", "LB", "CB", "S"]),
            ("dint", 1, g("interceptions"), ["DL", "LB", "CB", "S"]),
            ("dpd", 1, g("passesDefended"), ["DL", "LB", "CB", "S"]),
            ("kpts", 1, g("totalKickingPoints"), ["K"]),
        ]
    return mk


# Market groups: pool small related markets if a single market is thin
HOOP_GROUP = {
    "pts": "pts", "reb": "reb", "ast": "ast", "3pm": "3pm",
    "pra": "combo", "pr": "combo", "pa": "combo", "ra": "combo",
    "stl": "stocks", "blk": "stocks", "to": "to", "fp": "fp",
}
FB_GROUP = {
    "pyds": "pass", "cmp": "pass", "att": "pass",
    "ptd": "td", "tds": "td", "int": "rare",
    "ryds": "rush", "ratt": "rush", "lrush": "rush",
    "rec": "rec", "ryd": "rec", "lrec": "rec", "tgt": "rec", "scrim": "rec",
    "dtk": "tack", "dsol": "tack",
    "dsk": "rare", "dtfl": "rare", "dint": "rare", "dpd": "rare",
    "kpts": "kick",
}


# ---- loaders -----------------------------------------------------------------

def unpack_hoop(a):
    return {
        "eventId": a[0], "date": int(a[1]), "season": int(a[2]),
        "team": a[3], "opp": a[4], "home": a[5] == 1,
        "win": None if a[6] == -1 else bool(a[6]),
        "min": float(a[7]), "pts": float(a[8]), "reb": float(a[9]),
        "ast": float(a[10]), "tpm": float(a[11]), "stl": float(a[12]),
        "blk": float(a[13]), "tov": float(a[14]), "fga": float(a[15]),
        "fta": float(a[16]),
    }


def load_hoops(path: Path, sport: str):
    d = json.loads(path.read_text())
    players = []
    for p in d["players"]:
        rows = [unpack_hoop(r) for r in p["rows"]]
        rows.sort(key=lambda r: (r["date"], r["eventId"]))
        players.append({
            "id": p["id"], "name": p["name"], "team": p["team"], "pos": p.get("pos") or "",
            "rows": rows, "kind": "hoop",
        })
    return {"sport": sport, "curSeason": d["curSeason"], "players": players, "kind": "hoop"}


def load_fb(path: Path, sport: str):
    d = json.loads(path.read_text())
    players = []
    for p in d["players"]:
        rows = []
        for r in p["rows"]:
            ymd = iso_to_ymd(str(r["date"]))
            rows.append({
                "eventId": r["id"], "date": ymd, "season": int(r["season"]),
                "week": int(r.get("week") or 0),
                "team": p["team"], "opp": r["opp"], "home": bool(r["home"]),
                "stats": r.get("stats") or {},
                "min": float((r.get("stats") or {}).get("snaps") or (r.get("stats") or {}).get("offensiveSnaps") or 0),
                "iso": r["date"],
            })
        rows.sort(key=lambda r: (r["date"], str(r["eventId"])))
        players.append({
            "id": p["id"], "name": p["name"], "team": p["team"], "pos": p.get("pos") or "",
            "rows": rows, "kind": "fb",
        })
    return {"sport": sport, "curSeason": d["season"], "players": players, "kind": "fb", "week": d.get("week")}


# ---- running opponent defense ------------------------------------------------

class Welford:
    __slots__ = ("n", "mean", "m2")

    def __init__(self):
        self.n = 0
        self.mean = 0.0
        self.m2 = 0.0

    def add(self, x: float):
        self.n += 1
        d = x - self.mean
        self.mean += d / self.n
        self.m2 += d * (x - self.mean)

    @property
    def std(self):
        return math.sqrt(self.m2 / (self.n - 1)) if self.n > 1 else 0.0


# ---- feature extraction ------------------------------------------------------

@dataclass
class Prior:
    values: list  # oldest first
    homes: list
    opps: list
    dates: list
    mins: list
    seasons: list


def window(vals, k):
    return vals[-k:] if k < len(vals) else vals


def z_of(line, vals):
    if not vals:
        return 0.0
    mu = mean(vals)
    sig = max(EPS, stdev(vals, mu), 0.35 * math.sqrt(abs(mu) + 0.25))
    return (line - mu) / sig


def extract_features(prior: Prior, line: float, home: bool, opp: str, date: int,
                     opp_z: float, rest_days: float | None, cur_season: int) -> list[float]:
    vals = prior.values
    n = len(vals)
    v5, v10, v20 = window(vals, 5), window(vals, 10), window(vals, 20)
    vszn = [v for v, s in zip(vals, prior.seasons) if s == cur_season] or v20
    hr5 = laplace_hr(v5, line)
    hr10 = laplace_hr(v10, line)
    hr20 = laplace_hr(v20, line)
    hrszn = laplace_hr(vszn, line)
    z10 = z_of(line, v10)
    z5 = z_of(line, v5)
    z20 = z_of(line, v20)
    zszn = z_of(line, vszn)
    mu5, mu10 = mean(v5), mean(v10)
    sig10 = max(EPS, stdev(v10, mu10))
    trend = (mu5 - mu10) / sig10
    # venue split for this game's venue
    venue_vals = [v for v, h in zip(vals, prior.homes) if h == home]
    venue_z = z_of(mean(venue_vals), v10) * -1 if len(venue_vals) >= 3 else 0.0
    # actually venue_z should be (mu_venue - mu10)/sig10 : positive means he does more at this venue
    venue_z = ((mean(venue_vals) - mu10) / sig10) if len(venue_vals) >= 3 else 0.0
    h2h_vals = [v for v, o in zip(vals, prior.opps) if o == opp]
    h2h_z = ((mean(h2h_vals) - mu10) / sig10) if len(h2h_vals) >= 2 else 0.0
    h2h_n = min(len(h2h_vals), 8) / 8.0
    rest = 2.0 if rest_days is None else float(min(7, max(0, rest_days)))
    b2b = 1.0 if rest_days == 0 else 0.0
    # minutes / snaps trend
    m5 = window(prior.mins, 5)
    mszn = [m for m, s in zip(prior.mins, prior.seasons) if s == cur_season] or prior.mins
    mu_m5, mu_ms = mean(m5) if m5 else 0.0, mean(mszn) if mszn else 0.0
    min_trend = ((mu_m5 - mu_ms) / (mu_ms + 1.0)) if mu_ms > 0 or mu_m5 > 0 else 0.0
    n10 = min(len(v10), 10) / 10.0
    cv = sig10 / (abs(mu10) + 1.0)
    gp = math.log1p(n) / 4.0
    return [
        z10, z5, z20, zszn,
        hr5, hr10, hr20, hrszn,
        logit(hr10),
        trend,
        1.0 if home else 0.0,
        venue_z,
        h2h_z, h2h_n,
        b2b, rest,
        opp_z,
        min_trend,
        n10,
        cv,
        gp,
    ]


def rest_before(date: int, team_dates: list[int]) -> float | None:
    prev = None
    for d in team_dates:
        if d < date and (prev is None or d > prev):
            prev = d
    if prev is None:
        return None
    gap = ymd_to_day(date) - ymd_to_day(prev) - 1
    return None if gap > 14 else float(gap)


# ---- build samples -----------------------------------------------------------

@dataclass
class Samples:
    X: np.ndarray
    y: np.ndarray
    dates: np.ndarray
    weeks: np.ndarray
    seasons: np.ndarray
    markets: np.ndarray  # object
    groups: np.ndarray
    offsets: np.ndarray
    hr10_raw: np.ndarray
    hr10_lap: np.ndarray
    gauss: np.ndarray
    # for fixtures
    meta: list = field(default_factory=list)


def gauss_p(vals, line):
    if len(vals) < 2:
        return 0.5
    mu = mean(vals)
    sig = max(EPS, stdev(vals, mu), 0.35 * math.sqrt(abs(mu) + 0.25))
    # P(stat > line) with continuity correction for integer counts
    z = (line + 0.5 - mu) / sig if float(line).is_integer() else (line - mu) / sig
    # standard normal survival
    # 1 - Phi(z)
    p = 0.5 * math.erfc(z / math.sqrt(2.0))
    return min(0.98, max(0.02, p))


def raw_hr(vals, line):
    o, u, n = hit_over(vals, line)
    if n == 0:
        return 0.5
    return o / n


def build_samples(bundle) -> Samples:
    sport = bundle["sport"]
    kind = bundle["kind"]
    cur_season = bundle["curSeason"]
    if kind == "hoop":
        markets = hoop_markets()
        group_of = HOOP_GROUP
        pos_ok = None
    else:
        markets = fb_markets(sport)
        group_of = FB_GROUP
        # each market has pos list at [3]
        pos_ok = {m[0]: set(m[3]) for m in markets}

    # team schedules for rest
    team_dates = defaultdict(list)
    for p in bundle["players"]:
        for r in p["rows"]:
            team_dates[r["team"]].append(r["date"])
    for t in team_dates:
        team_dates[t] = sorted(set(team_dates[t]))

    # index games by date for walking opp defense: list of (date, opp, market, value)
    # We'll walk player-by-player for priors, and maintain opp Welford updated by date.

    # Flatten all (player, row_index) in date order
    events = []
    for pi, p in enumerate(bundle["players"]):
        for ri, r in enumerate(p["rows"]):
            events.append((r["date"], pi, ri))
    events.sort()

    # For each market, walk in date order, maintain opp defense and emit samples
    Xs, ys, dates, weeks, seasons, mkts, grps, offs = [], [], [], [], [], [], [], []
    hr_raw, hr_lap, gaus = [], [], []

    # Precompute values per player per market
    player_vals = {}  # (pi, mid) -> list of values aligned with rows
    for mid, step, fn, *rest in [(m[0], m[1], m[2]) for m in markets] if kind == "hoop" else [(m[0], m[1], m[2]) for m in markets]:
        pass
    mdefs = markets

    for mid, step, fn, *restm in ([(m[0], m[1], m[2], m[3] if len(m) > 3 else None) for m in mdefs]):
        # running opp defense (what opp allows of this market)
        opp_stat: dict[str, Welford] = defaultdict(Welford)
        league = Welford()
        pending = []  # (opp, value) to add after the day's games

        def flush_pending():
            for opp, val in pending:
                opp_stat[opp].add(val)
                league.add(val)
            pending.clear()

        last_date = None
        for date, pi, ri in events:
            if last_date is not None and date != last_date:
                flush_pending()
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
            # prior rows only
            prior_rows = p["rows"][:ri]
            if len(prior_rows) < 5:
                pending.append((r["opp"], val))
                continue
            pvals, phomes, popps, pdates, pmins, pseasons = [], [], [], [], [], []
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
                pdates.append(pr["date"])
                pmins.append(float(pr.get("min") or 0))
                pseasons.append(pr["season"])
            if len(pvals) < 5:
                pending.append((r["opp"], val))
                continue
            prior = Prior(pvals, phomes, popps, pdates, pmins, pseasons)
            # opp z
            ow = opp_stat.get(r["opp"])
            if ow and ow.n >= 8 and league.n >= 20 and league.std > 1e-6:
                oz = (ow.mean - league.mean) / (league.std + 0.01)
                oz = max(-3, min(3, oz))
            else:
                oz = 0.0
            rd = rest_before(date, team_dates.get(r["team"], []))
            season_for = r["season"]
            v10 = window(pvals, 10)
            base = median_half(v10)
            # offsets: -2..+2 steps, plus 0. Always include base.
            # For 0.5-step markets that's ±1.0; for yards ±10.
            for k in (-2, -1, 0, 1, 2):
                line = base + k * step
                if line < 0.5:
                    continue
                if abs(val - line) < 1e-9:
                    continue  # push
                y = 1.0 if val > line else 0.0
                feats = extract_features(prior, line, bool(r["home"]), r["opp"], date, oz, rd, season_for)
                Xs.append(feats)
                ys.append(y)
                dates.append(date)
                weeks.append(int(r.get("week") or 0))
                seasons.append(season_for)
                mkts.append(mid)
                grps.append(group_of.get(mid, mid))
                offs.append(k)
                hr_raw.append(raw_hr(v10, line))
                hr_lap.append(laplace_hr(v10, line))
                gaus.append(gauss_p(v10, line))
            pending.append((r["opp"], val))
        flush_pending()

    X = np.asarray(Xs, dtype=np.float64)
    y = np.asarray(ys, dtype=np.float64)
    print(f"  {sport}: {len(y):,} samples, {X.shape[1]} feats, "
          f"over rate {y.mean():.3f}, dates {int(min(dates)) if dates else 0}-{int(max(dates)) if dates else 0}",
          flush=True)
    return Samples(
        X=X, y=y,
        dates=np.asarray(dates, dtype=np.int64),
        weeks=np.asarray(weeks, dtype=np.int16),
        seasons=np.asarray(seasons, dtype=np.int16),
        markets=np.asarray(mkts, dtype=object),
        groups=np.asarray(grps, dtype=object),
        offsets=np.asarray(offs, dtype=np.int8),
        hr10_raw=np.asarray(hr_raw, dtype=np.float64),
        hr10_lap=np.asarray(hr_lap, dtype=np.float64),
        gauss=np.asarray(gaus, dtype=np.float64),
    )


# ---- metrics -----------------------------------------------------------------

def logloss(y, p):
    p = np.clip(p, 1e-15, 1 - 1e-15)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def brier(y, p):
    return float(np.mean((p - y) ** 2))


def acc(y, p):
    return float(np.mean((p >= 0.5) == (y >= 0.5)))


def ece(y, p, bins=10):
    edges = np.linspace(0, 1, bins + 1)
    tot = 0.0
    n = len(y)
    table = []
    for i in range(bins):
        if i == bins - 1:
            m = (p >= edges[i]) & (p <= edges[i + 1])
        else:
            m = (p >= edges[i]) & (p < edges[i + 1])
        c = int(m.sum())
        if c == 0:
            table.append({"lo": float(edges[i]), "hi": float(edges[i + 1]), "n": 0, "pred": None, "actual": None})
            continue
        pred = float(p[m].mean())
        actual = float(y[m].mean())
        tot += c * abs(pred - actual)
        table.append({"lo": float(edges[i]), "hi": float(edges[i + 1]), "n": c, "pred": pred, "actual": actual})
    return (tot / n if n else 0.0), table


def metrics(y, p, name=""):
    ll, br, a = logloss(y, p), brier(y, p), acc(y, p)
    e, table = ece(y, p)
    return {"name": name, "n": int(len(y)), "logloss": ll, "brier": br, "acc": a, "ece": e, "calib": table,
            "mean_p": float(np.mean(p)), "mean_y": float(np.mean(y))}


def fmt_m(m):
    return (f"{m['name']:<18} n={m['n']:>8}  ll={m['logloss']:.4f}  "
            f"brier={m['brier']:.4f}  acc={m['acc']:.3f}  ece={m['ece']:.4f}  "
            f"p̄={m['mean_p']:.3f}  ȳ={m['mean_y']:.3f}")


# ---- train / walk-forward ----------------------------------------------------

def fit_logit(X, y, C=0.6):
    if len(y) < 200 or y.min() == y.max():
        return None, None
    sc = StandardScaler()
    Xs = sc.fit_transform(X)
    clf = LogisticRegression(
        penalty="l2", C=C, solver="lbfgs", max_iter=400, random_state=0,
    )
    clf.fit(Xs, y)
    return sc, clf


def predict_logit(sc, clf, X):
    return clf.predict_proba(sc.transform(X))[:, 1]


def temperature_fit(y, p, grid=None):
    """Fit a scalar T: p' = sigmoid(logit(p)/T) on a calibration slice. T>1 shrinks."""
    grid = grid or np.linspace(0.5, 2.5, 21)
    p = np.clip(p, 1e-6, 1 - 1e-6)
    z = np.log(p / (1 - p))
    best_t, best = 1.0, 1e9
    for t in grid:
        pp = sigmoid(z / t)
        ll = logloss(y, pp)
        if ll < best:
            best, best_t = ll, float(t)
    return best_t


def apply_T(p, T):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    z = np.log(p / (1 - p))
    return sigmoid(z / T)


def walk_forward(s: Samples, sport: str):
    """Expanding-window by date. NFL/CFB also report current-season week folds."""
    results = {"sport": sport, "folds": [], "by_market_offset0": [], "overall": {}}
    # Primary split: previous season vs current, plus expanding monthly/weekly on current.
    dates = s.dates
    seasons = s.seasons
    cur = int(seasons.max())
    prev = cur - 1

    # Fold A: train prev season (and anything earlier), test current season, ALL offsets
    tr = seasons <= prev
    te = seasons == cur
    fold_a = eval_fold(s, tr, te, f"{sport} train≤{prev} test={cur} all-lines")
    # Fold A0: same, only L10-median lines (offset 0) — the hard case
    fold_a0 = eval_fold(s, tr, te & (s.offsets == 0), f"{sport} train≤{prev} test={cur} L10-median")
    results["folds"].append(fold_a)
    results["folds"].append(fold_a0)

    # Expanding walk on current season
    if sport in ("NFL", "CFB"):
        weeks = sorted(set(int(w) for w in s.weeks[(seasons == cur)]))
        week_rows = []
        for w in weeks:
            if w < 2:
                continue
            trw = (seasons < cur) | ((seasons == cur) & (s.weeks < w))
            tew = (seasons == cur) & (s.weeks == w)
            fr = eval_fold(s, trw, tew, f"{sport}  {cur} week {w} all-lines")
            fr0 = eval_fold(s, trw, tew & (s.offsets == 0), f"{sport}  {cur} week {w} L10-median")
            results["folds"].append(fr)
            results["folds"].append(fr0)
            week_rows.append((w, fr, fr0))
        results["week_walk"] = [
            {"week": w, "all": slim(fr), "median": slim(fr0)} for w, fr, fr0 in week_rows
        ]
    else:
        # monthly expanding on current season
        cur_dates = sorted(set(int(d) for d in dates[seasons == cur]))
        # group by YYYYMM
        months = sorted(set(d // 100 for d in cur_dates))
        for ym in months:
            if ym == months[0]:
                continue
            trm = (seasons < cur) | ((seasons == cur) & (dates < ym * 100 + 1))
            tem = (seasons == cur) & ((dates // 100) == ym)
            fr = eval_fold(s, trm, tem, f"{sport} {ym} all-lines")
            fr0 = eval_fold(s, trm, tem & (s.offsets == 0), f"{sport} {ym} L10-median")
            results["folds"].append(fr)
            results["folds"].append(fr0)

    # Per-market on the primary current-season, offset 0
    for m in sorted(set(s.markets)):
        mask_te = te & (s.offsets == 0) & (s.markets == m)
        if mask_te.sum() < 80:
            continue
        fr = eval_fold(s, tr, mask_te, f"{sport} {m} L10-median")
        results["by_market_offset0"].append(fr)

    return results


def slim(fold):
    out = {"n": fold.get("n", 0)}
    for k in ("model", "laplace", "raw", "gauss"):
        if k in fold:
            out[k] = {kk: fold[k][kk] for kk in ("logloss", "brier", "acc", "ece", "n")}
    out["T"] = fold.get("T")
    out["ship"] = fold.get("ship")
    return out


def eval_fold(s: Samples, tr, te, label):
    ntr, nte = int(tr.sum()), int(te.sum())
    empty = {"label": label, "n": 0, "n_train": ntr, "skip": "empty test"}
    if nte < 50 or ntr < 200:
        empty["skip"] = f"n_train={ntr} n_test={nte}"
        print(f"    skip {label}: {empty['skip']}")
        return empty
    # Fit one logistic per group present in train, fallback to a sport-wide model
    groups = sorted(set(s.groups[tr]) | set(s.groups[te]))
    p = np.full(nte, np.nan)
    te_idx = np.flatnonzero(te)
    T_used = {}
    for g in groups:
        tr_g = tr & (s.groups == g)
        te_g = te & (s.groups == g)
        if te_g.sum() == 0:
            continue
        sc, clf = fit_logit(s.X[tr_g], s.y[tr_g])
        if clf is None:
            sc, clf = fit_logit(s.X[tr], s.y[tr])
        if clf is None:
            continue
        rawp = predict_logit(sc, clf, s.X[te_g])
        # Temperature: fit T on the last 20% of train (by date) for this group
        tr_dates = s.dates[tr_g]
        if tr_dates.size >= 400:
            cut = np.quantile(tr_dates, 0.8)
            cal = tr_g & (s.dates >= cut)
            fitm = tr_g & (s.dates < cut)
            if cal.sum() >= 100 and fitm.sum() >= 200:
                sc2, clf2 = fit_logit(s.X[fitm], s.y[fitm])
                if clf2 is not None:
                    pcal = predict_logit(sc2, clf2, s.X[cal])
                    T = temperature_fit(s.y[cal], pcal)
                    rawp = apply_T(rawp, T)
                    T_used[g] = T
        # map into p
        loc = np.flatnonzero(te_g)
        # positions within te
        pos = np.searchsorted(te_idx, loc)
        p[pos] = rawp
    # any nan -> laplace fallback
    miss = np.isnan(p)
    if miss.any():
        p[miss] = s.hr10_lap[te][miss]

    y = s.y[te]
    m_model = metrics(y, p, "props model")
    m_lap = metrics(y, s.hr10_lap[te], "L10 Laplace")
    m_raw = metrics(y, np.clip(s.hr10_raw[te], CLIP_P, 1 - CLIP_P), "L10 raw")
    m_gauss = metrics(y, s.gauss[te], "L10 Gaussian")
    # ship if model matches or beats the best history baseline on logloss AND brier
    best_ll = min(m_lap["logloss"], m_raw["logloss"], m_gauss["logloss"])
    best_br = min(m_lap["brier"], m_raw["brier"], m_gauss["brier"])
    # "at least matches": within 1% relative on both, and ECE not much worse than best ece
    best_ece = min(m_lap["ece"], m_gauss["ece"], m_raw["ece"])
    ship = (m_model["logloss"] <= best_ll * 1.01) and (m_model["brier"] <= best_br * 1.01)
    print(f"    {label}  n_train={ntr:,} n_test={nte:,}  T={T_used or '—'}")
    for m in (m_model, m_lap, m_raw, m_gauss):
        print("      " + fmt_m(m))
    print(f"      ship={ship}  (model ll {m_model['logloss']:.4f} vs best {best_ll:.4f}, "
          f"brier {m_model['brier']:.4f} vs best {best_br:.4f})")
    return {
        "label": label, "n": nte, "n_train": ntr,
        "model": m_model, "laplace": m_lap, "raw": m_raw, "gauss": m_gauss,
        "T": T_used, "ship": ship, "best_ll": best_ll, "best_br": best_br, "best_ece": best_ece,
    }


def final_fit(s: Samples, T_default=1.0):
    """Coefficients trained on all available history, for production."""
    models = {}
    for g in sorted(set(s.groups)):
        m = s.groups == g
        sc, clf = fit_logit(s.X[m], s.y[m])
        if clf is None:
            continue
        # T from last 20% of this group's dates, refit on first 80%
        dates = s.dates[m]
        T = T_default
        if dates.size >= 400:
            cut = np.quantile(dates, 0.8)
            # use the already-fit-on-all model only for inference; T from a split
            cal = m & (s.dates >= cut)
            fitm = m & (s.dates < cut)
            if cal.sum() >= 100 and fitm.sum() >= 200:
                sc2, clf2 = fit_logit(s.X[fitm], s.y[fitm])
                if clf2 is not None:
                    T = temperature_fit(s.y[cal], predict_logit(sc2, clf2, s.X[cal]))
        models[g] = {
            "mean": sc.mean_.tolist(),
            "scale": sc.scale_.tolist(),
            "intercept": float(clf.intercept_[0]),
            "coef": clf.coef_[0].tolist(),
            "T": float(T),
            "n": int(m.sum()),
            "over_rate": float(s.y[m].mean()),
        }
    return models


def pick_fixtures(bundle, s, n=4):
    """A few (league, market, compact prior, line, expected raw features) for TS tests — built separately in TS tests with a tiny hand fixture."""
    return []


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    REPORT.mkdir(parents=True, exist_ok=True)
    sports = [
        ("NBA", DATA / "research.json", "hoop"),
        ("CBB", DATA / "cbb/research.json", "hoop"),
        ("NFL", DATA / "nfl/research.json", "fb"),
        ("CFB", DATA / "cfb/research.json", "fb"),
    ]
    all_reports = {}
    all_models = {
        "features": FEATS,
        "laplace": LAPLACE,
        "eps": EPS,
        "builtAt": int(datetime.now(timezone.utc).timestamp() * 1000),
        "sports": {},
        "groups": {**{f"NBA:{v}": None for v in set(HOOP_GROUP.values())}, },  # filled below
        "marketGroup": {"NBA": HOOP_GROUP, "CBB": HOOP_GROUP, "NFL": FB_GROUP, "CFB": {k: v for k, v in FB_GROUP.items()}},
    }
    ship_decision = {}
    for sport, path, kind in sports:
        print(f"\n==== {sport} ====", flush=True)
        bundle = load_hoops(path, sport) if kind == "hoop" else load_fb(path, sport)
        s = build_samples(bundle)
        if len(s.y) < 500:
            print(f"  not enough samples ({len(s.y)})")
            all_reports[sport] = {"skip": "few samples", "n": int(len(s.y))}
            continue
        rep = walk_forward(s, sport)
        # Decision: primary current-season L10-median fold must ship, and all-lines fold must ship
        primary = [f for f in rep["folds"] if f["label"].endswith(f"test={bundle['curSeason']} L10-median") or
                   (f"test={bundle['curSeason']} L10-median" in f.get("label", ""))]
        all_lines = [f for f in rep["folds"] if f["label"].endswith(f"test={bundle['curSeason']} all-lines") or
                     (f"test={bundle['curSeason']} all-lines" in f.get("label", ""))]
        # fallback: first two folds
        pfold = primary[0] if primary else (rep["folds"][1] if len(rep["folds"]) > 1 else rep["folds"][0])
        afold = all_lines[0] if all_lines else rep["folds"][0]
        sport_ship = bool(pfold.get("ship")) and bool(afold.get("ship"))
        # For NFL, also require week-walk majority
        if sport in ("NFL", "CFB") and rep.get("week_walk"):
            med_ok = sum(1 for w in rep["week_walk"] if w["median"].get("ship")) 
            med_n = sum(1 for w in rep["week_walk"] if w["median"].get("n", 0) > 0)
            if med_n:
                # majority of weeks
                if med_ok < med_n / 2:
                    sport_ship = False
                # but if overall current-season median ships, allow ship even if some weeks miss —
                # already encoded in pfold. Use: overall must ship AND at least half of weeks.
        ship_decision[sport] = {
            "ship": sport_ship,
            "primary": slim(pfold) if pfold.get("n") else pfold,
            "all_lines": slim(afold) if afold.get("n") else afold,
        }
        print(f"  DECISION {sport}: ship={sport_ship}")
        models = final_fit(s)
        all_models["sports"][sport] = {
            "ship": sport_ship,
            "curSeason": bundle["curSeason"],
            "models": models,
            "n": int(len(s.y)),
        }
        all_reports[sport] = {k: v for k, v in rep.items() if k != "folds"}
        # keep folds but slim calib tables for file size? keep them, useful.
        all_reports[sport]["folds"] = []
        for f in rep["folds"]:
            if not f.get("n"):
                all_reports[sport]["folds"].append(f)
                continue
            ff = {k: v for k, v in f.items()}
            for mk in ("model", "laplace", "raw", "gauss"):
                if mk in ff and "calib" in ff[mk]:
                    # keep calib
                    pass
            all_reports[sport]["folds"].append(ff)
        all_reports[sport]["decision"] = ship_decision[sport]
        all_reports[sport]["by_market_offset0"] = [slim(f) | {"label": f.get("label")} for f in rep.get("by_market_offset0", [])]

    # Write coeffs only for sports that ship; still write all for inspection,
    # the TS runtime will honor sport.ship
    coeffs_path = OUT / "coeffs.json"
    coeffs_path.write_text(json.dumps(all_models, indent=2))
    report_path = REPORT / "validation.json"
    # make JSON serializable (already is)
    report_path.write_text(json.dumps({"decision": ship_decision, "sports": all_reports}, indent=2))
    print("\n==== SUMMARY ====")
    for sp, d in ship_decision.items():
        print(f"  {sp}: ship={d['ship']}")
        for tag in ("primary", "all_lines"):
            sl = d[tag]
            if sl.get("n"):
                mm, ll = sl.get("model", {}), sl.get("laplace", {})
                print(f"    {tag}: model ll={mm.get('logloss')} brier={mm.get('brier')}  "
                      f"vs Laplace ll={ll.get('logloss')} brier={ll.get('brier')}  n={sl.get('n')}")
    print(f"wrote {coeffs_path}")
    print(f"wrote {report_path}")


if __name__ == "__main__":
    main()
