// src/slim.ts
var LEAGUES = ["nba", "nfl", "cbb", "cfb"];
var UA_LEAGUE = { nba: "NBA", nfl: "NFL", cbb: "CBB", cfb: "CFB" };
var HOOPS = { 73: "pts", 77: "reb", 70: "ast", 69: "3pm", 76: "pra", 75: "pr", 74: "pa", 78: "ra" };
var FOOT = { 14: "pyds", 65: "ptd", 12: "ryds", 68: "scrim", 16: "ryd", 15: "rec", 216: "tds", 57: "dtk", 60: "kpts" };
var STAT_MAP = { nba: HOOPS, cbb: HOOPS, nfl: FOOT, cfb: FOOT };
var betTypeQuery = (lg) => Object.keys(STAT_MAP[lg]).map((id) => `betTypeId=${id}`).join("&");
var BOOKS = {
  1: { short: "DK", name: "DraftKings", kind: "sb" },
  2: { short: "FD", name: "FanDuel", kind: "sb" },
  4: { short: "MGM", name: "BetMGM", kind: "sb" },
  20: { short: "CZR", name: "Caesars", kind: "sb" },
  86: { short: "FAN", name: "Fanatics", kind: "sb" },
  36: { short: "SCR", name: "theScore", kind: "sb" },
  72: { short: "PP", name: "PrizePicks", kind: "dfs" },
  73: { short: "UD", name: "Underdog", kind: "dfs" },
  84: { short: "P6", name: "Pick6", kind: "dfs" },
  66: { short: "PRX", name: "Prophet Exchange", kind: "ex" },
  89: { short: "NOV", name: "Novig", kind: "ex" },
  105: { short: "KAL", name: "Kalshi", kind: "ex" },
  111: { short: "PLY", name: "Polymarket", kind: "ex" },
  121: { short: "UDP", name: "Underdog Prediction Market", kind: "ex" }
};
var MAX_LINE_AGE_MS = 36 * 36e5;
var DEEPLINK_BASE = "https://www.gambly.com/deeplink/odds/";
function normName(s) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.'’`]/g, "").replace(/&/g, " ").replace(/-/g, " ").replace(/\b(jr|sr|ii|iii|iv|v)\b/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}
var TEAM_SUBS = [
  [/\((fl|florida)\)/g, " "],
  [/\bst\b/g, "state"],
  [/\bbrigham young\b/g, "byu"],
  [/\bconnecticut\b/g, "uconn"],
  [/\bmassachusetts\b/g, "umass"],
  [/\bnorth carolina state\b/g, "nc state"],
  [/\blouisiana lafayette\b/g, "louisiana"],
  [/\blouisiana monroe\b/g, "ul monroe"],
  [/\bflorida international\b/g, "fiu"],
  [/\bsam houston state\b/g, "sam houston"],
  [/\bsouthern mississippi\b/g, "southern miss"],
  [/\bmiami ohio\b/g, "miami oh"],
  [/\bfightin\b/g, "fighting"],
  [/\bhawaii\b/g, "hawai i"]
];
function normTeam(s) {
  let t = " " + normName(s.replace(/\(([^)]*)\)/g, " ($1) ")) + " ";
  t = t.replace(/[()]/g, " ");
  for (const [re, to] of TEAM_SUBS) t = t.replace(re, to);
  return t.replace(/\s+/g, " ").trim();
}
var tokenKey = (s) => normTeam(s).split(" ").filter(Boolean).sort().join(" ");
function eventSideNames(eventName) {
  const parts = eventName.split(" @ ");
  if (parts.length !== 2) return null;
  const clean = (x) => x.replace(/\s+-\s+\S+$/, "").replace(/\s+[A-Z0-9&]{2,5}$/, "").trim();
  return [clean(parts[0]), clean(parts[1])];
}
function sideScore(ua2, es) {
  const eKeys = new Set(es.names.map(tokenKey));
  const uKeys = ua2.filter(Boolean).map(tokenKey);
  if (uKeys.some((k) => k && eKeys.has(k))) return 2;
  const full = normTeam(es.names[0] ?? "").split(" ");
  const mascot = full[full.length - 1];
  const place = new Set(normTeam(es.names[1] ?? "").split(" ").filter((w) => w.length > 2));
  for (const u of ua2) {
    const toks = new Set(normTeam(u).split(" "));
    if (mascot && toks.has(mascot) && [...place].some((w) => toks.has(w))) return 1;
  }
  return 0;
}
function matchEvent(ev, games, teams) {
  const fromTitle = eventSideNames(ev.eventName);
  const awayN = [ev.awayTeamId !== void 0 ? teams.get(ev.awayTeamId) ?? "" : "", fromTitle?.[0] ?? ""];
  const homeN = [ev.homeTeamId !== void 0 ? teams.get(ev.homeTeamId) ?? "" : "", fromTitle?.[1] ?? ""];
  const t = Date.parse(ev.eventStart);
  let best = null, bestScore = 0, tie = false;
  for (const g of games) {
    if (Math.abs(Date.parse(g.start) - t) > 45 * 6e4) continue;
    const a = sideScore(awayN, g.away), h = sideScore(homeN, g.home);
    const sa = sideScore(awayN, g.home), sh = sideScore(homeN, g.away);
    const s = Math.max(a && h ? a + h : 0, sa && sh ? sa + sh : 0);
    if (s < 3) continue;
    if (s > bestScore) {
      best = g;
      bestScore = s;
      tie = false;
    } else if (s === bestScore) tie = true;
  }
  return tie ? null : best;
}
function linkRef(l, points) {
  if (!l.deepLink) return null;
  if (l.marketLineId !== void 0 && l.deepLink === `${DEEPLINK_BASE}${l.marketSourceId}/${l.marketLineId}/${points.toFixed(3)}`) return l.marketLineId;
  return l.deepLink;
}
function uniqueMode(values) {
  if (!values.length) return null;
  const counts = /* @__PURE__ */ new Map();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  const top = Math.max(...counts.values());
  const tied = [...counts.entries()].filter(([, c]) => c === top).map(([v]) => v);
  return tied.length === 1 ? tied[0] : null;
}
function breakLineTie(tied, values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = (sorted[sorted.length - 1 >> 1] + sorted[sorted.length >> 1]) / 2;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return [...tied].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || Math.abs(a - mean) - Math.abs(b - mean) || b - a)[0];
}
function pickModalLine(sportbookLines, allLines) {
  if (sportbookLines.length) {
    const u2 = uniqueMode(sportbookLines);
    if (u2 != null) return u2;
  }
  const use = allLines.length ? allLines : sportbookLines;
  if (!use.length) return null;
  const u = uniqueMode(use);
  if (u != null) return u;
  const counts = /* @__PURE__ */ new Map();
  for (const v of use) counts.set(v, (counts.get(v) ?? 0) + 1);
  const top = Math.max(...counts.values());
  return breakLineTie([...counts.entries()].filter(([, c]) => c === top).map(([v]) => v), use);
}
function consensus(books) {
  const sb = books.filter((b) => BOOKS[b[0]]?.kind === "sb" && Number.isFinite(b[1])).map((b) => b[1]);
  const all = books.filter((b) => Number.isFinite(b[1])).map((b) => b[1]);
  return pickModalLine(sb, all) ?? all[0] ?? sb[0];
}
var isAmericanPrice = (p) => typeof p === "number" && Number.isFinite(p) && p !== 0 && Math.abs(p) < 5e3 && !(p > 0 && p < 1);
function americanPrice(price, sourcePrice, sourceFormat) {
  if (isAmericanPrice(price)) return price;
  if (sourceFormat === 4 && typeof sourcePrice === "number" && Number.isFinite(sourcePrice) && sourcePrice > 0 && sourcePrice < 1) {
    const a = sourcePrice >= 0.5 ? -Math.round(sourcePrice / (1 - sourcePrice) * 100) : Math.round((1 - sourcePrice) / sourcePrice * 100);
    return isAmericanPrice(a) ? a : null;
  }
  return null;
}
var offEven = (p) => p === null || !Number.isFinite(p) || p === 0 ? 0 : Math.abs((p < 0 ? -p / (-p + 100) : 100 / (p + 100)) - 0.5);
function pickMain(bookId, cands, drop) {
  const byPts = /* @__PURE__ */ new Map();
  for (const c of cands) {
    const a = byPts.get(c.pts) ?? [];
    a.push(c);
    byPts.set(c.pts, a);
  }
  let best = [];
  let bestKey = [-1, Infinity];
  for (const cs of byPts.values()) {
    const sides = new Set(cs.map((c) => c.side)).size;
    const even = Math.min(...cs.map((c) => offEven(c.price)));
    if (sides > bestKey[0] || sides === bestKey[0] && even < bestKey[1]) {
      best = cs;
      bestKey = [sides, even];
    }
  }
  if (byPts.size > 1) drop("altSide", byPts.size - 1);
  const o = best.find((c) => c.side === 0), u = best.find((c) => c.side === 1);
  return [bookId, best[0].pts, o?.price ?? null, u?.price ?? null, Math.min(...best.map((c) => c.ageMin)), o?.ref ?? null, u?.ref ?? null];
}
var PICKEM_STANDARD_PRICE = { 72: -118, 73: -122, 84: -125 };
var PICKEM_BAND = 0.03;
var impliedAm = (p) => p < 0 ? -p / (-p + 100) : 100 / (p + 100);
function isStandardPrice(bookId, price) {
  if (price == null || !Number.isFinite(price) || Math.abs(price) >= 5e3) return false;
  const std = PICKEM_STANDARD_PRICE[bookId] ?? -118;
  return Math.abs(impliedAm(price) - impliedAm(std)) <= PICKEM_BAND;
}
var numberIsStandard = (bookId, cs) => cs.some((c) => isStandardPrice(bookId, c.price));
var toBook = (bookId, cs, tiers) => {
  const o = cs.find((c) => c.side === 0), u = cs.find((c) => c.side === 1);
  const base = [bookId, cs[0].pts, o?.price ?? null, u?.price ?? null, Math.min(...cs.map((c) => c.ageMin)), o?.ref ?? null, u?.ref ?? null];
  if (tiers && tiers.length) base[7] = tiers;
  return base;
};
function packBook(bookId, cands, drop) {
  if (BOOKS[bookId]?.kind !== "dfs") return pickMain(bookId, cands, drop);
  const byPts = /* @__PURE__ */ new Map();
  for (const c of cands) {
    if (c.price != null && Math.abs(c.price) >= 5e3) continue;
    const a = byPts.get(c.pts) ?? [];
    a.push(c);
    byPts.set(c.pts, a);
  }
  if (!byPts.size) return pickMain(bookId, cands, drop);
  const std = PICKEM_STANDARD_PRICE[bookId] ?? -118;
  const nums = [...byPts.values()].map((cs) => ({
    cs,
    std: numberIsStandard(bookId, cs),
    dist: Math.min(...cs.map((c) => c.price == null || !Number.isFinite(c.price) ? 9 : Math.abs(impliedAm(c.price) - impliedAm(std))))
  }));
  nums.sort((a, b) => Number(b.std) - Number(a.std) || a.dist - b.dist);
  const tiers = nums.slice(1).map((n) => {
    const o = n.cs.find((c) => c.side === 0), u = n.cs.find((c) => c.side === 1);
    return [n.cs[0].pts, o?.price ?? null, u?.price ?? null, Math.min(...n.cs.map((c) => c.ageMin)), o?.ref ?? null, u?.ref ?? null];
  });
  return toBook(bookId, nums[0].cs, tiers);
}
var ALT_DOG = 115;
var ALT_FAV = -155;
var DFS_DOG = 150;
var DFS_FAV = -200;
var juiced = (b) => {
  const [dog, fav] = BOOKS[b[0]]?.kind === "dfs" ? [DFS_DOG, DFS_FAV] : [ALT_DOG, ALT_FAV];
  return [b[2], b[3]].some((p) => p !== null && (p >= dog || p <= fav));
};
var farAndLeaning = (b, cons) => (BOOKS[b[0]]?.kind === "sb" || BOOKS[b[0]]?.kind === "ex") && Math.abs(b[1] - cons) >= 1.5 && [b[2], b[3]].some((p) => p !== null && (p >= 105 || p <= -140));
function mainOnly(books, drop) {
  for (let pass = 0; pass < 4; pass++) {
    const keep = books.filter((b) => {
      const others = books.filter((x) => x !== b);
      if (others.length < 2) return true;
      const c = consensus(others);
      if (BOOKS[b[0]]?.kind === "dfs") return true;
      return c === b[1] || !(juiced(b) || farAndLeaning(b, c));
    });
    if (keep.length === books.length) break;
    drop("altLine", books.length - keep.length);
    books = keep;
  }
  return books;
}
function slimBoard(o) {
  const stats = { events: 0, eventsMatched: 0, unmatchedEvents: [], players: 0, playersMatched: 0, unmatchedPlayers: 0, rows: 0, lines: 0, dropped: {} };
  const drop = (k, n = 1) => {
    stats.dropped[k] = (stats.dropped[k] ?? 0) + n;
  };
  const statOf = STAT_MAP[o.league];
  const evCache = /* @__PURE__ */ new Map();
  const byTeam = /* @__PURE__ */ new Map();
  for (const p of o.roster) {
    let m = byTeam.get(p.team);
    if (!m) byTeam.set(p.team, m = /* @__PURE__ */ new Map());
    const k = normName(p.name);
    const a = m.get(k) ?? [];
    if (!a.includes(p.id)) a.push(p.id);
    m.set(k, a);
  }
  const playerCache = /* @__PURE__ */ new Map();
  const seenPlayers = /* @__PURE__ */ new Set();
  const rows = /* @__PURE__ */ new Map();
  for (const lg of Object.values(o.board.data?.odds ?? {})) {
    for (const per of Object.values(lg.periodTypes ?? {})) {
      if (per.periodTypeId !== 1) continue;
      for (const grp of Object.values(per.pregame ?? {})) {
        const stat = statOf[grp.betTypeId];
        if (!stat) {
          drop("market");
          continue;
        }
        if (grp.betSubType) continue;
        if (!evCache.has(grp.eventId)) {
          stats.events++;
          const teamsBySide = {};
          for (const t of Object.values(grp.eventTeams ?? {})) teamsBySide[t.sideIndex] = t.teamId;
          const g2 = matchEvent({ eventId: grp.eventId, eventName: grp.eventName, eventStart: grp.eventStart, awayTeamId: teamsBySide[0], homeTeamId: teamsBySide[1] }, o.games, o.teams);
          evCache.set(grp.eventId, g2);
          if (g2) stats.eventsMatched++;
          else stats.unmatchedEvents.push(`${grp.eventName} ${grp.eventStart}`);
        }
        const g = evCache.get(grp.eventId);
        if (!g) {
          drop("event");
          continue;
        }
        for (const side of Object.values(grp.sides ?? {})) {
          if (side.personId === void 0) {
            drop("noPerson");
            continue;
          }
          const ck = `${g.id}|${side.personId}`;
          if (!playerCache.has(ck)) {
            if (!seenPlayers.has(side.personId)) {
              seenPlayers.add(side.personId);
              stats.players++;
            }
            const per2 = o.people.get(side.personId);
            let id = null;
            if (per2 && (per2.firstName || per2.lastName)) {
              const k = normName(`${per2.firstName ?? ""} ${per2.lastName ?? ""}`);
              const hits = [...byTeam.get(g.home.abbr)?.get(k) ?? [], ...byTeam.get(g.away.abbr)?.get(k) ?? []];
              id = hits.length === 1 ? hits[0] : null;
            }
            playerCache.set(ck, id);
          }
          const pid = playerCache.get(ck);
          if (!pid) {
            drop("player");
            continue;
          }
          if (side.sideIndex !== 0 && side.sideIndex !== 1) {
            drop("side");
            continue;
          }
          const rk = `${g.id}|${pid}|${stat}`;
          let row = rows.get(rk);
          if (!row) rows.set(rk, row = { g: g.id, p: pid, s: stat, cands: /* @__PURE__ */ new Map() });
          for (const l of Object.values(side.marketSourceLines ?? {})) {
            if (!BOOKS[l.marketSourceId]) {
              drop("book");
              continue;
            }
            if (l.disabled || l.statusId !== 1 && l.statusId !== 2) {
              drop("unavailable");
              continue;
            }
            const pts = l.points ?? (stat === "tds" ? 0.5 : null);
            if (pts === null || pts === void 0 || !Number.isFinite(pts)) {
              drop("noPoints");
              continue;
            }
            const mod = l.modifiedOn ? Date.parse(l.modifiedOn) : NaN;
            const age = Number.isFinite(mod) ? Math.max(0, o.now - mod) : Infinity;
            if (age > MAX_LINE_AGE_MS) {
              drop("stale");
              continue;
            }
            const price = americanPrice(l.price, l.sourcePrice, l.sourceFormat);
            const ageMin = Math.round(age / 6e4);
            const c = row.cands.get(l.marketSourceId) ?? [];
            c.push({ side: side.sideIndex, pts, price, ageMin, ref: linkRef(l, pts) });
            if (BOOKS[l.marketSourceId]?.kind === "dfs") {
              const liveAlts = (l.alternateLines ?? []).filter((a) => a.statusId === 1 && !a.disabled && typeof a.points === "number" && Number.isFinite(a.points) && a.points !== pts && typeof a.price === "number" && Number.isFinite(a.price) && Math.abs(a.price) < 400);
              const altPts = new Set(liveAlts.map((a) => a.points));
              if (altPts.size && altPts.size <= 6) {
                for (const a of liveAlts) {
                  const apts = a.points;
                  const amod = a.modifiedOn ? Date.parse(a.modifiedOn) : NaN;
                  const aage = Number.isFinite(amod) ? Math.max(0, o.now - amod) : age;
                  if (aage > MAX_LINE_AGE_MS) {
                    drop("stale");
                    continue;
                  }
                  c.push({ side: side.sideIndex, pts: apts, price: a.price, ageMin: Math.round(aage / 6e4), ref: linkRef(a, apts) });
                }
              } else if (altPts.size > 6) drop("dfsLadder", altPts.size);
            }
            row.cands.set(l.marketSourceId, c);
          }
        }
      }
    }
  }
  const matchedPlayers = /* @__PURE__ */ new Set();
  const props = [];
  for (const r of rows.values()) {
    const books2 = mainOnly([...r.cands.entries()].map(([id, c]) => packBook(id, c, drop)), drop).sort((a, b) => Number(a[0]) - Number(b[0]));
    if (!books2.length) continue;
    matchedPlayers.add(r.p);
    stats.lines += books2.length;
    props.push([r.g, r.p, r.s, consensus(books2), books2]);
  }
  stats.rows = props.length;
  stats.playersMatched = new Set([...playerCache.entries()].filter(([, v]) => v).map(([k]) => k.split("|")[1])).size;
  stats.unmatchedPlayers = Math.max(0, stats.players - stats.playersMatched);
  stats.unmatchedEvents = stats.unmatchedEvents.slice(0, 40);
  const games = {};
  for (const [ev, g] of evCache) if (g) games[g.id] = ev;
  const books = {};
  for (const [id, b] of Object.entries(BOOKS)) books[id] = b.short;
  return { v: 1, league: o.league, fetchedAt: o.now, sourceUpdated: o.board.data?.lastUpdated ?? null, books, games, props, stats };
}
function mergeClosing(prev, next, now = next.fetchedAt) {
  if (!prev || prev.v !== 1 || prev.league !== next.league || !Array.isArray(prev.props)) return next;
  const have = new Set(next.props.map((p) => `${p[0]}|${p[1]}|${p[2]}`));
  const maxAgeMin = MAX_LINE_AGE_MS / 6e4;
  const elapsedMin = Math.max(0, Math.round((now - prev.fetchedAt) / 6e4));
  const carried = [];
  const games = { ...next.games };
  for (const p of prev.props) {
    if (have.has(`${p[0]}|${p[1]}|${p[2]}`)) continue;
    const books = [];
    for (const b of p[4] ?? []) {
      const age = (b[4] ?? 0) + elapsedMin;
      if (age > maxAgeMin) continue;
      const copy = [b[0], b[1], b[2], b[3], age, b[5], b[6]];
      if (b[7]?.length) copy[7] = b[7].map((t) => [t[0], t[1], t[2], (t[3] ?? 0) + elapsedMin, t[4], t[5]]).filter((t) => t[3] <= maxAgeMin);
      books.push(copy);
    }
    if (!books.length) continue;
    carried.push([p[0], p[1], p[2], p[3], books]);
    if (games[p[0]] === void 0) games[p[0]] = prev.games[p[0]] ?? 0;
    have.add(`${p[0]}|${p[1]}|${p[2]}`);
  }
  if (!carried.length) return next;
  const props = [...next.props, ...carried];
  const lines = next.stats.lines + carried.reduce((n, p) => n + p[4].length, 0);
  return { ...next, games, props, stats: { ...next.stats, rows: props.length, lines, carried: carried.length } };
}
function validFeed(x, league) {
  const f = x;
  return !!f && f.v === 1 && f.league === league && typeof f.fetchedAt === "number" && Array.isArray(f.props) && f.props.every((p) => Array.isArray(p) && p.length === 5 && Array.isArray(p[4]));
}

// src/health.ts
var STALE_AFTER_MS = 5 * 6e4;
function feedHealth(rows, now = Date.now()) {
  const by = new Map(rows.map((r) => [r.league, r]));
  const sports = {};
  let ok = true;
  for (const lg of LEAGUES) {
    const r = by.get(lg);
    const fetchedAt = r && Number.isFinite(r.fetched_at) ? r.fetched_at : null;
    const ageMin = fetchedAt != null ? Math.round((now - fetchedAt) / 6e4 * 10) / 10 : null;
    const stale = fetchedAt == null || now - fetchedAt > STALE_AFTER_MS;
    if (stale) ok = false;
    sports[lg] = { fetchedAt, ageMin, stale, rows: r?.rows ?? 0 };
  }
  return { ok, sports, checkedAt: now };
}

// src/poly.ts
var GAMMA = "https://gamma-api.polymarket.com/events";
var SLUG = /^(nba|nfl|cbb|cfb)-[a-z0-9]{2,12}-[a-z0-9]{2,12}-\d{4}-\d{2}-\d{2}$/;
var MAX_SLUGS = 24;
var KINDS = ["moneyline", "spreads", "totals"];
function cleanSlugs(raw) {
  return [...new Set((raw ?? "").toLowerCase().split(","))].filter((s) => SLUG.test(s)).sort().slice(0, MAX_SLUGS);
}
var strs = (v) => {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v !== "string") return [];
  try {
    const j = JSON.parse(v);
    return Array.isArray(j) ? j.map(String) : [];
  } catch {
    return [];
  }
};
var prob = (v) => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && n > 0 && n < 1 ? n : null;
};
function slimEvents(j) {
  const out = {};
  for (const e of Array.isArray(j) ? j : []) {
    if (!e?.slug || e.closed) continue;
    const ms = [];
    for (const m of e.markets ?? []) {
      const k = m.sportsMarketType ?? "", o = strs(m.outcomes), t = strs(m.clobTokenIds), bid = prob(m.bestBid), ask = prob(m.bestAsk);
      if (!KINDS.includes(k) || m.closed || m.acceptingOrders === false || o.length !== 2 || t.length !== 2 || bid == null || ask == null || ask < bid) continue;
      const line = typeof m.line === "number" && Number.isFinite(m.line) ? m.line : null;
      if (k !== "moneyline" && line == null) continue;
      ms.push({ k, q: m.question ?? "", line, o, t, bid, ask });
    }
    if (ms.length) out[e.slug] = ms;
  }
  return out;
}
async function polyOdds(slugs, fetcher = fetch, now = Date.now()) {
  const r = await fetcher(`${GAMMA}?closed=false&limit=${slugs.length}&${slugs.map((s) => "slug=" + s).join("&")}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(6e3) });
  if (!r.ok) throw new Error("gamma " + r.status);
  return { v: 1, at: now, games: slimEvents(await r.json()) };
}

// src/espn.ts
var PATH = {
  nba: "basketball/nba/scoreboard?",
  cbb: "basketball/mens-college-basketball/scoreboard?groups=50&limit=400&",
  nfl: "football/nfl/scoreboard?",
  cfb: "football/college-football/scoreboard?groups=80&limit=400&"
};
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
function etDate(now, d) {
  const s = new Date(now + d * 864e5).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  return s.replace(/-/g, "");
}
function parseScoreboard(j) {
  const out = [];
  for (const e of j.events ?? []) {
    const cs = e.competitions?.[0]?.competitors ?? [];
    const side = (ha) => {
      const c = cs.find((x) => x.homeAway === ha);
      if (!c) return null;
      const t = c.team;
      const names = [t.displayName ?? "", t.location ?? "", t.shortDisplayName ?? "", `${t.location ?? ""} ${t.name ?? ""}`].filter((x) => x.trim());
      return { abbr: t.abbreviation, names };
    };
    const home = side("home"), away = side("away");
    if (home && away) out.push({ id: e.id, start: e.date, home, away });
  }
  return out;
}
var ESPN_TIMEOUT_MS = 15e3;
async function espnGames(league, now, fetcher = fetch, timeoutMs = ESPN_TIMEOUT_MS) {
  const days = league === "nfl" || league === "cfb" ? [-1, 0, 1, 2, 3, 4, 5] : [-1, 0, 1, 2];
  const seen = /* @__PURE__ */ new Map();
  for (const d of days) {
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), timeoutMs);
      try {
        const r = await Promise.race([
          fetcher(`https://site.api.espn.com/apis/site/v2/sports/${PATH[league]}dates=${etDate(now, d)}`, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: ac.signal }),
          new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error("espn timeout"), { name: "TimeoutError" })), timeoutMs))
        ]);
        if (!r.ok) continue;
        for (const g of parseScoreboard(await r.json())) seen.set(g.id, g);
      } finally {
        clearTimeout(t);
      }
    } catch {
      continue;
    }
  }
  return [...seen.values()];
}

// src/cron.ts
var BASE = "https://data.unabated.com";
var SITE = "https://lilac-cipher-r42e.here.now";
var RES = {
  nba: "/data/research.json",
  nfl: "/data/nfl/research.json",
  cbb: "/data/cbb/research.json",
  cfb: "/data/cfb/research.json"
};
var META_MS = 30 * 6e4;
var AUX_MS = 10 * 6e4;
var ODDS_MS = 9e4;
var AUX_FETCH_MS = 2e4;
var ODDS_GAP_MS = 6500;
var ODDS_WINDOW_MS = 42e3;
function oddsGate(gap = ODDS_GAP_MS, window = ODDS_WINDOW_MS, now = Date.now, sleep = (ms) => new Promise((res) => setTimeout(res, ms))) {
  const t0 = now();
  let next = t0;
  return async () => {
    const at = Math.max(next, now());
    if (at - t0 > window) return false;
    next = at + gap;
    const wait = at - now();
    if (wait > 0) await sleep(wait);
    return true;
  };
}
async function ensurePollTables(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS poll_cache (
      key TEXT PRIMARY KEY,
      json TEXT NOT NULL,
      fetched_at INTEGER NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cron_runs (
      league TEXT PRIMARY KEY,
      fetched_at INTEGER,
      rows INTEGER,
      ok INTEGER,
      error TEXT,
      ran_at INTEGER
    )`)
  ]);
}
async function writeFeed(env, lg, text, fetchedAt, rows, ctx) {
  await env.DB.prepare(
    "INSERT INTO lines_feed (league, json, fetched_at, rows) VALUES (?, ?, ?, ?) ON CONFLICT(league) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at, rows = excluded.rows"
  ).bind(lg, text, fetchedAt, rows).run();
  const del = caches.default.delete(new Request(`https://otb-lines.cache/${lg}`));
  if (ctx) ctx.waitUntil(del);
  else await del;
}
async function loadCronRuns(db) {
  try {
    const { results } = await db.prepare("SELECT league, fetched_at, rows, ok, error, ran_at FROM cron_runs").all();
    return results ?? [];
  } catch {
    return [];
  }
}
async function cacheGet(db, key, maxAge) {
  const row = await db.prepare("SELECT json, fetched_at FROM poll_cache WHERE key = ?").bind(key).first();
  if (!row || Date.now() - row.fetched_at > maxAge) return null;
  try {
    return JSON.parse(row.json);
  } catch {
    return null;
  }
}
async function cachePut(db, key, value, at = Date.now()) {
  const json2 = JSON.stringify(value);
  await db.prepare(
    "INSERT INTO poll_cache (key, json, fetched_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at"
  ).bind(key, json2, at).run();
}
async function ua(env, path, timeoutMs) {
  const key = env.UNABATED_API_KEY ?? "";
  if (!key) return { status: 0, body: null, err: "no key" };
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(BASE + path, { headers: { "X-Api-Key": key, Accept: "application/json" }, signal: ac.signal });
    const text = await r.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
    }
    return { status: r.status, body, err: r.ok ? void 0 : `HTTP ${r.status}` };
  } catch (e) {
    const name = e.name || "Error";
    return { status: 0, body: null, err: name === "AbortError" || name === "TimeoutError" ? "TimeoutError" : name };
  } finally {
    clearTimeout(t);
  }
}
var list = (b) => Array.isArray(b?.data) ? b.data : Object.values(b?.data ?? {});
async function loadMeta(env, lg) {
  const hit = await cacheGet(env.DB, `meta:${lg}`, META_MS);
  if (hit?.teams?.length && hit?.people?.length) return { teams: new Map(hit.teams), people: new Map(hit.people) };
  const L = UA_LEAGUE[lg];
  const t = await ua(env, `/market/${L}/props/teams`, AUX_FETCH_MS);
  const p = await ua(env, `/market/${L}/props/people`, AUX_FETCH_MS);
  const teams = /* @__PURE__ */ new Map();
  const people = /* @__PURE__ */ new Map();
  if (t.body?.success) for (const x of list(t.body)) teams.set(x.id, x.name);
  if (p.body?.success) for (const x of list(p.body)) people.set(x.id, { id: x.id, firstName: x.firstName, lastName: x.lastName });
  if (t.body?.success && p.body?.success) await cachePut(env.DB, `meta:${lg}`, { teams: [...teams], people: [...people] });
  else if (hit) return { teams: new Map(hit.teams), people: new Map(hit.people) };
  return { teams, people };
}
async function loadGames(env, lg) {
  const hit = await cacheGet(env.DB, `espn:${lg}`, AUX_MS);
  if (hit?.length) return hit;
  try {
    const games = await espnGames(lg, Date.now());
    if (games.length) await cachePut(env.DB, `espn:${lg}`, games);
    return games.length ? games : hit ?? [];
  } catch {
    return hit ?? [];
  }
}
async function loadRoster(env, lg) {
  const hit = await cacheGet(env.DB, `roster:${lg}`, AUX_MS);
  if (hit?.length) return hit;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), AUX_FETCH_MS);
  try {
    const r = await fetch(SITE + RES[lg], { headers: { Accept: "application/json" }, signal: ac.signal });
    if (!r.ok) return hit ?? [];
    const data = await r.json();
    const players = (data.players ?? []).map((p) => ({ id: String(p.id), name: p.name, team: p.team }));
    if (players.length) await cachePut(env.DB, `roster:${lg}`, players);
    return players.length ? players : hit ?? [];
  } catch {
    return hit ?? [];
  } finally {
    clearTimeout(t);
  }
}
async function loadPrev(env, lg) {
  const row = await env.DB.prepare("SELECT json FROM lines_feed WHERE league = ?").bind(lg).first();
  if (!row) return null;
  try {
    return JSON.parse(row.json);
  } catch {
    return null;
  }
}
var transient = (r) => {
  const msg = r.err ?? (r.body?.messages ?? []).join("; ");
  return /unexpected error/i.test(msg) || r.status >= 500 || r.status === 429 || r.err === "TypeError" || r.err === "TimeoutError";
};
async function record(env, lg, ok, fetchedAt, rows, error) {
  await env.DB.prepare(
    "INSERT INTO cron_runs (league, fetched_at, rows, ok, error, ran_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(league) DO UPDATE SET fetched_at = excluded.fetched_at, rows = excluded.rows, ok = excluded.ok, error = excluded.error, ran_at = excluded.ran_at"
  ).bind(lg, fetchedAt, rows, ok ? 1 : 0, error, Date.now()).run();
}
async function pollSport(env, lg, ctx, gate = oddsGate()) {
  const meta = await loadMeta(env, lg);
  const games = await loadGames(env, lg);
  const roster = await loadRoster(env, lg);
  if (!meta.people.size || !roster.length) {
    const msg = `missing aux people=${meta.people.size} roster=${roster.length} games=${games.length}`;
    console.log("cron skip", lg, msg);
    await record(env, lg, false, null, 0, msg);
    return;
  }
  let r = { status: 0, body: null };
  for (let tries = 0; tries < 3; tries++) {
    if (!await gate()) {
      const msg2 = r.err ?? "no odds slot left this minute";
      console.log("cron fail", lg, msg2, `tries ${tries}`);
      await record(env, lg, false, null, 0, msg2);
      return;
    }
    r = await ua(env, `/market/${UA_LEAGUE[lg]}/props/odds?${betTypeQuery(lg)}`, ODDS_MS);
    if (r.body?.success) break;
    const msg = r.err ?? (r.body?.messages ?? []).join("; ").slice(0, 120);
    if (!transient(r) || tries === 2) {
      console.log("cron fail", lg, msg, `status ${r.status}`, `tries ${tries + 1}`);
      await record(env, lg, false, null, 0, msg);
      return;
    }
    console.log("cron retry", lg, tries + 1, msg, `status ${r.status}`);
  }
  const now = Date.now();
  const prev = await loadPrev(env, lg);
  const slim = slimBoard({ league: lg, board: r.body, teams: meta.teams, people: meta.people, games, roster, now });
  const feed = { ...mergeClosing(prev, slim, now), source: "cron" };
  if (!feed.props.length) {
    console.log("cron skip", lg, "0 rows");
    await record(env, lg, false, now, 0, "0 rows");
    return;
  }
  const text = JSON.stringify(feed);
  await writeFeed(env, lg, text, feed.fetchedAt, feed.props.length, ctx);
  await record(env, lg, true, feed.fetchedAt, feed.props.length, null);
  const st = feed.stats;
  console.log("cron ok", lg, `events ${st.eventsMatched}/${st.events}`, `players ${st.playersMatched}/${st.players}`, `rows ${st.rows}`, `lines ${st.lines}`, `${text.length}B`, "source=cron");
}
async function runCronTick(env, ctx) {
  await ensurePollTables(env.DB);
  if (!env.UNABATED_API_KEY) {
    console.log("cron skip no UNABATED_API_KEY");
    return;
  }
  const gate = oddsGate();
  await Promise.allSettled([...LEAGUES].map(async (lg) => {
    try {
      await pollSport(env, lg, ctx, gate);
    } catch (e) {
      const msg = e instanceof Error ? `${e.name} ${e.message}`.slice(0, 200) : String(e);
      console.log("cron error", lg, msg);
      try {
        await record(env, lg, false, null, 0, msg);
      } catch {
      }
    }
  }));
}

// src/index.ts
var LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
function cors(req, env) {
  const o = req.headers.get("Origin") ?? "";
  const ok = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).includes(o) || LOCAL.test(o);
  return ok ? { "Access-Control-Allow-Origin": o, Vary: "Origin", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Max-Age": "86400" } : { Vary: "Origin" };
}
var json = (body, status, h = {}) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...h } });
function sameToken(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
var index_default = {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const h = cors(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    if (url.pathname === "/health") {
      const { results } = await env.DB.prepare("SELECT league, fetched_at, rows FROM lines_feed").all();
      const body = feedHealth(results ?? []);
      const runs = await loadCronRuns(env.DB);
      const cron = {};
      const now = body.checkedAt;
      for (const r of runs) {
        const fetchedAt = r.fetched_at != null && Number.isFinite(r.fetched_at) ? r.fetched_at : null;
        cron[r.league] = {
          fetchedAt,
          rows: r.rows ?? 0,
          ok: !!r.ok,
          error: r.error ?? null,
          ranAt: r.ran_at,
          ageMin: fetchedAt != null ? Math.round((now - fetchedAt) / 6e4 * 10) / 10 : null
        };
      }
      return json({ ...body, cron }, 200, h);
    }
    const get = url.pathname.match(/^\/lines\/(nba|nfl|cbb|cfb)\.json$/);
    if (get && req.method === "GET") {
      const cache = caches.default;
      const key = new Request(`https://otb-lines.cache/${get[1]}`);
      let res = await cache.match(key);
      if (!res) {
        const row = await env.DB.prepare("SELECT json FROM lines_feed WHERE league = ?").bind(get[1]).first();
        if (!row) return json({ v: 1, league: get[1], fetchedAt: null, props: [], missing: true }, 404, { ...h, "Cache-Control": "public, max-age=60" });
        res = json(row.json, 200, { "Cache-Control": "public, max-age=60" });
        ctx.waitUntil(cache.put(key, res.clone()));
      }
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
      return out;
    }
    if (url.pathname === "/poly" && req.method === "GET") {
      const slugs = cleanSlugs(url.searchParams.get("slugs"));
      if (!slugs.length) return json({ v: 1, at: null, games: {} }, 400, h);
      const cache = caches.default;
      const key = new Request(`https://otb-lines.cache/poly/${slugs.join(",")}`);
      let res = await cache.match(key);
      if (!res) {
        try {
          res = json(await polyOdds(slugs), 200, { "Cache-Control": "public, max-age=3" });
        } catch {
          return json({ v: 1, at: null, games: {} }, 502, { ...h, "Cache-Control": "no-store" });
        }
        ctx.waitUntil(cache.put(key, res.clone()));
      }
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
      return out;
    }
    const ing = url.pathname.match(/^\/ingest\/(nba|nfl|cbb|cfb)$/);
    if (ing && req.method === "POST") {
      const auth = req.headers.get("Authorization") ?? "";
      if (!sameToken(auth.replace(/^Bearer /, ""), env.INGEST_TOKEN ?? "")) return json({ ok: false }, 401);
      const len = Number(req.headers.get("Content-Length") ?? "0");
      if (len > 15e5) return json({ ok: false, error: "too large" }, 413);
      const text = await req.text();
      if (text.length > 15e5) return json({ ok: false, error: "too large" }, 413);
      let feed;
      try {
        feed = JSON.parse(text);
      } catch {
        return json({ ok: false, error: "bad json" }, 400);
      }
      const lg = ing[1];
      if (!LEAGUES.includes(lg) || !validFeed(feed, lg)) return json({ ok: false, error: "bad feed" }, 400);
      await writeFeed(env, lg, text, feed.fetchedAt, feed.props.length, ctx);
      return json({ ok: true, rows: feed.props.length }, 200);
    }
    return json({ ok: false }, 404, h);
  },
  async scheduled(_ev, env, ctx) {
    await runCronTick(env, ctx);
  }
};
export {
  index_default as default
};
