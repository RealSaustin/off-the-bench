"""Shared helpers for leakage-free learned-model tables (props and games)."""
from __future__ import annotations

import json
import math
import os
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from glob import glob
from pathlib import Path

ROOT = Path("/workspace/propedge")
V2_TABLE = json.loads((ROOT / ".cache/bt2/v2/table.json").read_text())


def et_daynum(iso: str) -> int:
    if iso.endswith("Z"):
        iso = iso[:-1] + "+00:00"
    t = datetime.fromisoformat(iso)
    if t.tzinfo is None:
        t = t.replace(tzinfo=timezone.utc)
    return int((t.timestamp() - 5 * 3600) // 86400)


def et_ymd(iso: str) -> str:
    d = et_daynum(iso)
    base = datetime(1970, 1, 1) + timedelta(days=d)
    return base.strftime("%Y%m%d")


def pos_group(pos: str) -> str:
    p = (pos or "G").upper()
    if p in ("C", "FC", "CF"):
        return "C"
    if p in ("F", "PF", "SF", "GF"):
        return "F"
    return "G"


def hoops_tier(league: str, pts_mean: float) -> str:
    a, b = (14, 8) if league == "cbb" else (19, 11)
    return "hi" if pts_mean >= a else "mid" if pts_mean >= b else "lo"


def hoops_phase(gp) -> str:
    if gp is None:
        return "l"
    return "e" if gp < 5 else "m" if gp < 20 else "l"


def script_of(spread, big: float) -> str:
    if spread is None or not math.isfinite(float(spread)):
        return "even"
    s = float(spread)
    return "fav" if s <= -big else "dog" if s >= big else "even"


def unpack_dist(o: dict):
    c = o.get("c") or []
    n = float(sum(c)) or 1.0
    p = [v / n for v in c]
    return int(o["m"]), float(o.get("s") or 1), p


def dist_mean(mn: int, scale: float, p: list[float]) -> float:
    return sum(p[i] * (mn + i) for i in range(len(p))) / (scale or 1)


def dist_sd(mn: int, scale: float, p: list[float]) -> float:
    m = dist_mean(mn, scale, p)
    var = sum(p[i] * ((mn + i) / (scale or 1) - m) ** 2 for i in range(len(p)))
    return math.sqrt(max(0.0, var))


def dist_quantile(mn: int, scale: float, p: list[float], q: float) -> float:
    s = 0.0
    for i, pi in enumerate(p):
        s += pi
        if s >= q - 1e-12:
            return (mn + i) / (scale or 1)
    return (mn + len(p) - 1) / (scale or 1)


def dist_over(mn: int, scale: float, p: list[float], line: float) -> float:
    s = 0.0
    for i in range(len(p) - 1, -1, -1):
        if (mn + i) / (scale or 1) > line:
            s += p[i]
        else:
            break
    return s


def scale_dist(mn: int, scale: float, p: list[float], r: float):
    if r == 1:
        return mn, scale, p
    lo, hi = None, None
    tgts = []
    for i, pi in enumerate(p):
        t = (mn + i) * r
        tgts.append(t)
        if pi > 0:
            flo, cei = math.floor(t), math.ceil(t)
            lo = flo if lo is None else min(lo, flo)
            hi = cei if hi is None else max(hi, cei)
    if lo is None:
        return mn, scale, p
    out = [0.0] * (hi - lo + 1)
    for i, pi in enumerate(p):
        if pi <= 0:
            continue
        t = tgts[i]
        k = math.floor(t)
        f = t - k
        out[k - lo] += pi * (1 - f)
        if f > 0:
            out[k + 1 - lo] += pi * f
    return lo, scale, out


def eval_map(H: list[float], c: float) -> float:
    if c <= 0:
        return 0.0
    if c >= 1:
        return 1.0
    g = len(H) - 1
    x = c * g
    i = min(g - 1, math.floor(x))
    f = x - i
    return H[i] * (1 - f) + H[i + 1] * f


def map_cdf(mn: int, scale: float, p: list[float], H):
    if not H:
        return mn, scale, p
    out = [0.0] * len(p)
    F = 0.0
    prev = 0.0
    for i, pi in enumerate(p):
        F += pi
        G = 1.0 if i == len(p) - 1 else eval_map(H, min(1.0, F))
        out[i] = max(0.0, G - prev)
        prev = max(prev, G)
    return mn, scale, out


def apply_v2(pack: dict, table: dict, pool: str, group: str):
    mn, scale, p = unpack_dist(pack)
    r = table["ratio"].get(group, table["pool"].get(pool, 1.0))
    mn, scale, p = scale_dist(mn, scale, p, r)
    mn, scale, p = map_cdf(mn, scale, p, table["cdf"].get(pool))
    return mn, scale, p


def v2_hoops(pack: dict, sport: str, stat: str, starter: bool, gp, pos: str, pts_mean: float, spr):
    table = V2_TABLE[sport]
    lg = "CBB" if sport == "cbb" else "NBA"
    tier = hoops_tier(lg.lower(), pts_mean)
    ph = hoops_phase(gp)
    pg = pos_group(pos)
    script = script_of(spr if spr is not None and abs(spr) >= 10 else 0, 10)
    role = "st" if starter else "bn"
    pool = f"{stat}|{role}|{ph}"
    group = f"{pool}|{tier}|{pg}|{script}"
    return apply_v2(pack, table, pool, group)


def v2_nfl(pack: dict, key: str, pos: str, spr):
    table = V2_TABLE["nfl"]
    pool = f"{key}|{pos}"
    group = f"{pool}|{script_of(spr, 3.5)}"
    return apply_v2(pack, table, pool, group)


def load_boxes(directory: Path):
    """Load box scores, dropping play-by-play immediately. Returns games sorted by ET day then id."""
    games = []
    files = sorted(directory.glob("game-*.json"))
    for i, fp in enumerate(files):
        if i and i % 800 == 0:
            print(f"  boxes {i}/{len(files)} {directory.name}", flush=True)
        with fp.open() as f:
            g = json.load(f)
        g.pop("plays", None)
        home = g.get("home") or {}
        away = g.get("away") or {}
        hab, aab = home.get("abbr"), away.get("abbr")
        players = g.get("players") or {}
        if not hab or not aab or hab not in players or aab not in players:
            continue
        date = g.get("date") or ""
        if not date:
            continue
        plist = []
        for abbr, opp, is_home in ((hab, aab, True), (aab, hab, False)):
            for p in players.get(abbr) or []:
                if not p.get("id"):
                    continue
                plist.append({
                    "id": str(p["id"]),
                    "name": p.get("name") or "",
                    "pos": p.get("pos") or "G",
                    "team": abbr,
                    "opp": opp,
                    "home": is_home,
                    "starter": bool(p.get("starter")),
                    "dnp": bool(p.get("dnp")) or not (p.get("min") or 0),
                    "min": float(p.get("min") or 0),
                    "pts": float(p.get("pts") or 0),
                    "reb": float(p.get("reb") or 0),
                    "ast": float(p.get("ast") or 0),
                    "tpm": float(p.get("tpm") or 0),
                    "fga": float(p.get("fga") or 0),
                    "fta": float(p.get("fta") or 0),
                    "tov": float(p.get("tov") or 0),
                    "oreb": float(p.get("oreb") or 0),
                })
        odds = g.get("odds") or {}
        games.append({
            "id": str(g.get("id")),
            "date": date,
            "dayn": et_daynum(date),
            "ymd": et_ymd(date),
            "season": int(g.get("season") or 0),
            "home": hab,
            "away": aab,
            "hs": float(home.get("score") or 0),
            "as": float(away.get("score") or 0),
            "spread": odds.get("spreadHome") if isinstance(odds.get("spreadHome"), (int, float)) else None,
            "total": odds.get("total") if isinstance(odds.get("total"), (int, float)) else None,
            "neutral": bool(g.get("neutral")),
            "players": plist,
        })
    games.sort(key=lambda x: (x["dayn"], x["id"]))
    return games


def _mean(xs: list[float], k: int | None = None):
    s = xs[-k:] if k else xs
    return sum(s) / len(s) if s else None


def build_context(games: list[dict]):
    """Walk games by day. Features for a game use only prior days. Returns (player_feats, game_feats)."""
    # player history: id -> list of dicts
    phist: dict[str, list] = defaultdict(list)
    # team game log: team -> list of {dayn, pf, pa, pace}
    tlog: dict[str, list] = defaultdict(list)
    # defense allowed by pos: team -> pos -> {min, pts, reb, ast, tpm}
    allowed: dict[str, dict[str, dict[str, float]]] = defaultdict(lambda: defaultdict(lambda: defaultdict(float)))
    league_allowed = {g: defaultdict(float) for g in "GFC"}

    player_feats: dict[tuple[str, str], dict] = {}
    game_feats: dict[str, dict] = {}

    i = 0
    n = len(games)
    while i < n:
        day = games[i]["dayn"]
        j = i
        while j < n and games[j]["dayn"] == day:
            j += 1
        batch = games[i:j]

        for g in batch:
            # team rest / form / pace from logs
            def team_stats(team: str):
                log = tlog[team]
                rest = (day - log[-1]["dayn"] - 1) if log else None
                b2b = 1 if rest == 0 else 0 if rest is not None else None
                load = sum(1 for x in log if 0 < day - x["dayn"] <= 3)
                l5m = _mean([x["pf"] - x["pa"] for x in log], 5)
                sznm = _mean([x["pf"] - x["pa"] for x in log])
                pace = _mean([x["pace"] for x in log])
                return rest, b2b, load, l5m, sznm, pace, len(log)

            hr, hb, hl, h5, hsz, hp, hgp = team_stats(g["home"])
            ar, ab, al, a5, asz, ap, agp = team_stats(g["away"])
            game_feats[g["id"]] = {
                "rest_h": hr, "rest_a": ar, "b2b_h": hb, "b2b_a": ab,
                "load_h": hl, "load_a": al,
                "form_h": h5, "form_a": a5, "szn_h": hsz, "szn_a": asz,
                "pace_h": hp, "pace_a": ap, "gp_h": hgp, "gp_a": agp,
                "spread": g["spread"], "total": g["total"],
                "dayn": day, "season": g["season"],
            }

            for p in g["players"]:
                if p["dnp"]:
                    continue
                hist = phist[p["id"]]
                opp = p["opp"]
                pg = pos_group(p["pos"])
                # opponent allowed relative
                def rel(stat: str, k=400.0):
                    a = allowed[opp][pg]
                    L = league_allowed[pg]
                    if a["min"] <= 0 or L["min"] <= 0 or L[stat] <= 0:
                        return 1.0
                    obs = (a[stat] / a["min"]) / (L[stat] / L["min"])
                    w = a["min"] / (a["min"] + k)
                    return 1 + (obs - 1) * w

                rest = hr if p["home"] else ar
                b2b = hb if p["home"] else ab
                load = hl if p["home"] else al
                own_pace = hp if p["home"] else ap
                opp_pace = ap if p["home"] else hp
                player_feats[(g["id"], p["id"])] = {
                    "l3_pts": _mean([x["pts"] for x in hist], 3),
                    "l5_pts": _mean([x["pts"] for x in hist], 5),
                    "l10_pts": _mean([x["pts"] for x in hist], 10),
                    "szn_pts": _mean([x["pts"] for x in hist]),
                    "l3_reb": _mean([x["reb"] for x in hist], 3),
                    "l5_reb": _mean([x["reb"] for x in hist], 5),
                    "l10_reb": _mean([x["reb"] for x in hist], 10),
                    "szn_reb": _mean([x["reb"] for x in hist]),
                    "l3_ast": _mean([x["ast"] for x in hist], 3),
                    "l5_ast": _mean([x["ast"] for x in hist], 5),
                    "l10_ast": _mean([x["ast"] for x in hist], 10),
                    "szn_ast": _mean([x["ast"] for x in hist]),
                    "l3_tpm": _mean([x["tpm"] for x in hist], 3),
                    "l5_tpm": _mean([x["tpm"] for x in hist], 5),
                    "l10_tpm": _mean([x["tpm"] for x in hist], 10),
                    "szn_tpm": _mean([x["tpm"] for x in hist]),
                    "l3_min": _mean([x["min"] for x in hist], 3),
                    "l5_min": _mean([x["min"] for x in hist], 5),
                    "l10_min": _mean([x["min"] for x in hist], 10),
                    "szn_min": _mean([x["min"] for x in hist]),
                    "n_szn": len(hist),
                    "opp_rel_pts": rel("pts"),
                    "opp_rel_reb": rel("reb"),
                    "opp_rel_ast": rel("ast"),
                    "opp_rel_tpm": rel("tpm"),
                    "rest": rest,
                    "b2b": b2b,
                    "load": load,
                    "pace": own_pace,
                    "opp_pace": opp_pace,
                    "start_share": (_mean([1.0 if x["starter"] else 0.0 for x in hist], 10) if hist else None),
                }

        # add batch to state
        for g in batch:
            # team pace from this game
            by_team = {g["home"]: [], g["away"]: []}
            for p in g["players"]:
                by_team.setdefault(p["team"], []).append(p)
            paces = {}
            for team, ps in by_team.items():
                fga = sum(p["fga"] for p in ps if not p["dnp"])
                fta = sum(p["fta"] for p in ps if not p["dnp"])
                oreb = sum(p["oreb"] for p in ps if not p["dnp"])
                tov = sum(p["tov"] for p in ps if not p["dnp"])
                paces[team] = fga + 0.44 * fta - oreb + tov
            tlog[g["home"]].append({"dayn": day, "pf": g["hs"], "pa": g["as"], "pace": paces.get(g["home"], 0)})
            tlog[g["away"]].append({"dayn": day, "pf": g["as"], "pa": g["hs"], "pace": paces.get(g["away"], 0)})
            for p in g["players"]:
                if p["dnp"] or p["min"] <= 0:
                    continue
                pg = pos_group(p["pos"])
                def_team = p["opp"]
                for tgt in (allowed[def_team][pg], league_allowed[pg]):
                    tgt["min"] += p["min"]
                    tgt["pts"] += p["pts"]
                    tgt["reb"] += p["reb"]
                    tgt["ast"] += p["ast"]
                    tgt["tpm"] += p["tpm"]
                phist[p["id"]].append({
                    "pts": p["pts"], "reb": p["reb"], "ast": p["ast"], "tpm": p["tpm"],
                    "min": p["min"], "starter": p["starter"],
                })
        i = j

    return player_feats, game_feats


def dump_paths(sport: str) -> list[Path]:
    v2 = ROOT / ".cache/bt2/v2"
    if sport == "nba":
        files = sorted(v2.glob("nba26-*.json"))
        newer = sorted((ROOT / ".cache/bt2/v2new").glob("nba27-*.json"))
        files += newer if newer else sorted(v2.glob("nba27-*.json"))
        return files
    if sport == "cbb":
        return sorted(v2.glob("cbb-*.json"))
    raise ValueError(sport)


def load_hoops_dumps(sport: str):
    recs = []
    for fp in dump_paths(sport):
        data = json.loads(fp.read_text())
        recs.extend(data.get("recs") or [])
        print(f"  dump {fp.name}: {len(data.get('recs') or [])} games", flush=True)
    recs.sort(key=lambda r: (r.get("date") or "", r.get("id") or ""))
    return recs


STAT_KEYS = {
    "PTS": ("pts", "opp_rel_pts", "l3_pts", "l5_pts", "l10_pts", "szn_pts"),
    "REB": ("reb", "opp_rel_reb", "l3_reb", "l5_reb", "l10_reb", "szn_reb"),
    "AST": ("reb" and "ast", "opp_rel_ast", "l3_ast", "l5_ast", "l10_ast", "szn_ast"),
    "3PM": ("tpm", "opp_rel_tpm", "l3_tpm", "l5_tpm", "l10_tpm", "szn_tpm"),
    "MIN": ("min", "opp_rel_pts", "l3_min", "l5_min", "l10_min", "szn_min"),
}
# fix AST tuple (the 'reb and ast' hack above is just "ast")
STAT_KEYS["AST"] = ("ast", "opp_rel_ast", "l3_ast", "l5_ast", "l10_ast", "szn_ast")
