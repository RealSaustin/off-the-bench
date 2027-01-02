// Core: turns ESPN JSON into one simple game shape, and does the math. No DOM in here.
const LG = {
  nba: { n: 'NBA', path: 'basketball/nba', q: '', len: 720, reg: 4, ot: 300, sd: 12.5, hoops: 1 },
  cbb: { n: 'CBB', path: 'basketball/mens-college-basketball', q: '?groups=50&limit=400', len: 1200, reg: 2, ot: 300, sd: 11, hoops: 1 },
  nfl: { n: 'NFL', path: 'football/nfl', q: '', len: 900, reg: 4, ot: 600, sd: 13.2, hoops: 0 },
  cfb: { n: 'CFB', path: 'football/college-football', q: '?groups=80&limit=200', len: 900, reg: 4, ot: 600, sd: 15.5, hoops: 0 },
};
const clockSec = c => { const p = String(c || '0').split(':').map(Number); return (p.length > 1 ? p[0] * 60 + p[1] : p[0]) || 0; };
const regLen = lg => LG[lg].len * LG[lg].reg;
const elapsed = (lg, p, ck) => { const L = LG[lg]; return p <= L.reg ? L.len * p - Math.min(ck, L.len) : regLen(lg) + L.ot * (p - L.reg) - Math.min(ck, L.ot); };
const leftOf = (lg, p, ck) => { const L = LG[lg]; return p <= L.reg ? L.len * (L.reg - p) + ck : ck; };

// Normal curve helpers for the win model
const phi = z => { const t = 1 / (1 + .2316419 * Math.abs(z)), d = .3989423 * Math.exp(-z * z / 2); const p = d * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
const invPhi = p => { p = Math.min(.995, Math.max(.005, p)); let lo = -4, hi = 4; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; phi(m) < p ? lo = m : hi = m; } return lo; };
// margin is home minus away, edge is how many points better the home team was before the game
const winProb = (lg, margin, left, edge = 0) => { const f = Math.max(left / regLen(lg), .0009); return phi((margin + edge * f) / (LG[lg].sd * Math.sqrt(f))); };

// The dark background logo first, then the normal one
const logoOf = t => (t.logoDark || t.logos?.find(l => l.rel?.includes('dark') && !l.rel.includes('scoreboard'))?.href || (t.logo || t.logos?.[0]?.href || '').replace(/\/500\//, '/500-dark/')).replace('/scoreboard/', '/');
const side = c => { const t = c.team || {}; return { id: String(t.id || c.id), ab: t.abbreviation || '', name: t.name || t.shortDisplayName || t.location || t.abbreviation, loc: t.location || '', sh: t.shortDisplayName || '', c: '#' + (t.color || '555555'), c2: '#' + (t.alternateColor || 'dddddd'), logo: logoOf(t), logo2: (t.logo || t.logos?.[0]?.href || '').replace('/scoreboard/', '/'), score: +c.score || 0, rec: ((c.records || c.record || []).find?.(r => /overall|total/i.test(r.name + r.type))?.summary || '').replace(/^0-0$/, ''), rank: c.curatedRank?.current < 26 ? c.curatedRank.current : 0 }; };
const pair = comp => { const cs = comp.competitors || []; return [side(cs.find(c => c.homeAway === 'away') || cs[0] || {}), side(cs.find(c => c.homeAway === 'home') || cs[1] || {})]; };

// Some feeds leave the logo out. ESPN files them by abbreviation for the pros and by team id for college.
const fixLogo = (lg, ...ts) => ts.forEach(t => { if (t.logo) return; const col = lg === 'cbb' || lg === 'cfb', k = col ? t.id : t.ab.toLowerCase(); if (k) { const u = d => `https://a.espncdn.com/i/teamlogos/${col ? 'ncaa' : lg}/500${d}/${k}.png`; t.logo = u('-dark'); t.logo2 = u(''); } });

// One scoreboard event
function normEvent(e, lg) {
  const c = e.competitions[0], st = c.status || e.status, [away, home] = pair(c), sit = c.situation || {}, od = (c.odds || []).find(Boolean) || {};
  fixLogo(lg, away, home); const state = st.type.state, p = st.period || 0, ck = st.clock ?? clockSec(st.displayClock);
  const g = { id: String(e.id), lg, date: e.date, state, p, ck, neu: c.neutralSite ? 1 : 0, detail: st.type.shortDetail || '', half: /halftime/i.test(st.type.name + st.type.description), off: /postponed|canceled/i.test(st.type.name || ''), away, home, tv: c.broadcast || c.broadcasts?.[0]?.names?.[0] || '', spread: Number.isFinite(od.spread) ? od.spread : null, ou: Number.isFinite(od.overUnder) ? od.overUnder : null, last: sit.lastPlay?.text || '', dd: sit.downDistanceText || '', rz: !!sit.isRedZone, poss: sit.possession ? String(sit.possession) : '' };
  const pr = sit.lastPlay?.probability?.homeWinPercentage;
  g.left = leftOf(lg, p, ck); const mdl = winProb(lg, home.score - away.score, g.left, -(g.spread || 0)); g.pr = +(pr != null && Math.abs(pr - mdl) < .5); g.w = state === 'post' ? +(home.score > away.score) : state === 'pre' ? winProb(lg, 0, regLen(lg), -(g.spread || 0)) : pr != null && Math.abs(pr - mdl) < .5 ? pr : winProb(lg, home.score - away.score, g.left, -(g.spread || 0));
  return g;
}

// One full game: every play becomes [t, period, clock, away, home, homeWin(0 to 1000), team(0 away 1 home -1 none), text, points, yards, kind]
function normSummary(j, lg) {
  const comp = j.header.competitions[0], [away, home] = pair(comp), st = comp.status || {};
  fixLogo(lg, away, home);
  const wp = new Map((j.winprobability || []).map(w => [String(w.playId), w.homeWinPercentage]));
  const raw = j.plays || [...(j.drives?.previous || []), ...(j.drives?.current ? [j.drives.current] : [])].flatMap(d => (d.plays || []).map(p => ({ ...p, team: p.start?.team || d.team })));
  const plays = [], subs = [], seen = new Set(), pc = j.pickcenter?.[0]?.spread, edge0 = wp.size ? null : -(pc || 0);
  // At neutral sites ESPN sometimes writes the plays with the two sides swapped. The header score tells us.
  const lp = raw.at(-1), swap = !!lp && away.score !== home.score && +lp.awayScore === home.score && +lp.homeScore === away.score;
  // College feeds shorten teams any way they like (Baylor32, MU25). The two names used most are the two teams, so one each.
  const NMS = {}; if (lg === 'cfb') { const ct = {}; for (const p of raw) for (const m of (p.text || '').matchAll(/\b([A-Za-z&]{2,})\d{2}\b/g)) ct[m[1]] = (ct[m[1]] || 0) + 1;
    const two = Object.keys(ct).sort((a, b) => ct[b] - ct[a]).slice(0, 2), side = n => { const x = spotOf({ away, home }, n.toUpperCase(), 1); return x == null ? -1 : +(x > 60); }, ex = two.map(n => [away, home].findIndex(t => t.ab === n.toUpperCase())), sd = two.map(side); let as = sd;
    if (two.length === 2 && (sd[0] === sd[1] || sd.includes(-1))) as = ex[0] >= 0 ? [ex[0], 1 - ex[0]] : ex[1] >= 0 ? [1 - ex[1], ex[1]] : sd[0] >= 0 && sd[1] < 0 ? [sd[0], 1 - sd[0]] : sd[1] >= 0 && sd[0] < 0 ? [1 - sd[1], sd[1]] : sd;
    two.forEach((n, k) => { if (as[k] >= 0 && (!/^[A-Z]{2,5}$/.test(n) || as[k] !== sd[k])) NMS[n] = (as[k] ? home : away).ab.replace(/[^A-Z]/g, '').slice(0, 5); }); }
  let pt = 0, pa = 0, ph = 0, w = null;
  for (const p of raw) {
    if (seen.has(p.id)) continue; seen.add(p.id);
    const kind = (p.type?.text || '').replace(/\s+/g, ' '); let tx = (p.text || '').replace(/\s+/g, ' ').trim();
    if (lg === 'cfb') tx = tx.replace(/\b(?:UN[RS]|[A-Z]{3}): (?=[A-Z][a-z])/g, '').replace(/\b([A-Za-z&]{2,})(?=\d{2}\b)/g, n => NMS[n] || n).replace(/(PENALTY |declined |offsetting )([A-Za-z&]{2,})(?= [A-Z])/g, (_, a, n) => a + (NMS[n] || n));
    const per = p.period?.number || 1, ck = clockSec(p.clock?.displayValue);
    if (wp.has(String(p.id))) { w = wp.get(String(p.id)); if (swap) w = 1 - w; }
    if (/substitution|enters the game|subbing/i.test(kind + tx)) {
      const sd = String(p.team?.id || ''), w = sd === away.id ? 0 : sd === home.id ? 1 : -1, m = tx.match(/^(.+?) enters the game for (.+?)\.?$/), c = m || tx.match(/^(.+?) subbing (in|out)\b/); if (w < 0 || !c) continue;
      const k = [plays.length, w, per, p.clock?.displayValue || '']; if (m) subs.push([...k, m[1], m[2]]); else subs.push([...k, c[2] === 'in' ? c[1] : '', c[2] === 'out' ? c[1] : '']); continue;
    }
    let t = elapsed(lg, per, ck); if (lg === 'cfb' && per > 4) t = pt + 24; t = Math.max(pt, t);
    const a = Math.max(+(swap ? p.homeScore : p.awayScore) || 0, pa), h = Math.max(+(swap ? p.awayScore : p.homeScore) || 0, ph), tid = String(p.team?.id || '');
    const win = w ?? winProb(lg, h - a, leftOf(lg, per, ck), edge0);
    const shot = LG[lg].hoops && p.coordinate && Math.abs(p.coordinate.x) < 99 && /makes|misses|blocks/i.test(tx) && !/free throw/i.test(tx) ? [p.coordinate.x, p.coordinate.y] : 0;
    const snap = !LG[lg].hoops && p.start?.yardsToEndzone != null && p.start.down > 0 ? [p.start.yardsToEndzone, p.end?.yardsToEndzone ?? p.start.yardsToEndzone, (p.start.shortDownDistanceText || p.start.downDistanceText || '').replace(/ at .*/, ''), p.start.possessionText || '', (p.end?.shortDownDistanceText || p.end?.downDistanceText || '').replace(/ at .*/, ''), p.end?.possessionText || '', p.end?.team?.id ? String(p.end.team.id) === String(p.start.team?.id || p.team?.id) : true, lg === 'nfl' && Number.isFinite(p.yardsAfterCatch) ? p.yardsAfterCatch : null] : 0;
    plays.push([Math.round(t), per, p.clock?.displayValue || '', a, h, Math.round(win * 1000), tid === away.id ? 0 : tid === home.id ? 1 : -1, tx, LG[lg].hoops && p.scoringPlay && p.scoreValue ? p.scoreValue : a + h - pa - ph, lg === 'nfl' && /PENALTY/.test(tx) ? +(tx.match(/ for (-?\d+) yards?/)?.[1] || 0) : p.statYardage || 0, kind, shot || snap, ...(!LG[lg].hoops && /Kickoff/i.test(kind) && p.start?.yardsToEndzone != null && p.end?.yardsToEndzone != null ? [[p.start.yardsToEndzone, p.end.yardsToEndzone]] : [])]);
    pt = t; pa = a; ph = h;
  }
  if (!wp.size) w = null;
  return { id: String(j.header.id || comp.id), lg, date: comp.date, state: st.type?.state || 'post', away, home, plays, box: boxStats(j), tb: teamBox(j, away, home), ...(LG[lg].hoops ? { subs, rs: squads(j, away, home) } : {}) };
}

// ESPN's faster play list, folded into the last full summary. Returns how many plays were new.
const refId = r => String(r?.id || /\/teams\/(\d+)/.exec(r?.$ref || '')?.[1] || '');
function foldFast(j, items, lg) {
  const H = LG[lg].hoops, all = H ? (j.plays ||= []) : [...(j.drives?.previous || []), ...(j.drives?.current ? [j.drives.current] : [])].flatMap(d => d.plays || []), have = new Set(all.map(p => String(p.id))), top = Math.max(0, ...all.slice(-5).map(p => +p.sequenceNumber || 0));
  const add = items.filter(p => p.text && !have.has(String(p.id)) && +p.sequenceNumber > top).sort((a, b) => a.sequenceNumber - b.sequenceNumber).map(p => { const t = { id: refId((!H && p.start?.team) || p.team) }; return { ...p, team: t, start: p.start && { ...p.start, team: t }, end: p.end && { ...p.end, team: { id: refId(p.end.team) } } }; });
  if (add.length) { if (H) j.plays.push(...add); else { j.drives ||= { previous: [] }; (j.drives.current ||= { plays: [] }).plays.push(...add); } }
  return add.length;
}
// Which copy of a live game is further along: period, then clock, then points
const ahead = (a, b) => a.p !== b.p ? a.p > b.p : a.ck !== b.ck ? a.ck < b.ck : a.away.score + a.home.score > b.away.score + b.home.score;

// Names: football text says J.Gibbs, box scores say Jahmyr Gibbs. This lands both on the same key.
const fbKey = n => { n = n.replace(/ (Jr|Sr|II|III|IV|V)\.?$/, '').trim(); return (n[0] + '.' + n.split(/[ .]+/).filter(Boolean).pop()).toLowerCase(); };
const pkey = (lg, n) => LG[lg].hoops ? n.toLowerCase().replace(/[.'’]/g, '').replace(/ (jr|sr|ii|iii|iv)$/, '') : fbKey(n);

// Everyone dressed for each side: [name, id, started, on the floor right now]
function squads(j, away, home) { return [away, home].map(t => (j.boxscore?.players?.find(x => String(x.team?.id) === t.id)?.statistics?.[0]?.athletes || []).map(a => [a.athlete.displayName, String(a.athlete.id || ''), a.starter ? 1 : 0, a.active ? 1 : 0])); }
// The five on the floor for each side at any moment: the starters, then every sub since. If a sub went missing, ESPN's own flag covers the live view.
function floorAt(g, i, now) {
  if (!g.rs) return [[], []]; const S = g.rs.map(r => r.filter(a => a[2]).map(a => pkey(g.lg, a[0])));
  for (const [q, w, , , a, b] of g.subs || []) { if (!now && q > i) break; const L = S[w], x = a && pkey(g.lg, a), y = b && pkey(g.lg, b), k = y ? L.indexOf(y) : -1; if (x && L.includes(x)) { if (k >= 0) L.splice(k, 1); } else if (x && k >= 0) L[k] = x; else if (x) L.push(x); else if (k >= 0) L.splice(k, 1); }
  return S.map((L, w) => { const R = g.rs[w], f = k => { const a = R.find(z => pkey(g.lg, z[0]) === k); return a ? { k, n: a[0], id: a[1] } : null; }, o = L.map(f).filter(Boolean); if (o.length === 5) return o; const A = now ? R.filter(a => a[3]) : []; return A.length === 5 ? A.map(a => f(pkey(g.lg, a[0]))) : []; });
}
// Official team fouls and penalties, when ESPN has them
function teamBox(j, away, home) {
  const o = [away, home].map(t => { const s = j.boxscore?.teams?.find(x => String(x.team?.id) === t.id)?.statistics || [], v = n => s.find(x => x.name === n)?.displayValue, p = String(v('totalPenaltiesYards') || '').match(/^(\d+)-(\d+)$/), f = v('fouls'); return p ? { pen: +p[1], peny: +p[2] } : f != null && f !== '' ? { pf: +f || 0 } : null; });
  return o[0] && o[1] ? o : null;
}

// Final or live box score straight from ESPN, for checking and for live picks
function boxStats(j) {
  const out = {}, num = v => parseFloat(v) || 0;
  for (const t of j.boxscore?.players || []) for (const s of t.statistics || []) for (const a of s.athletes || []) {
    const k = s.keys || [], v = a.stats || [], g = n => num(v[k.indexOf(n)]), id = String(t.team.id) + '|' + a.athlete.displayName, o = out[id] ||= { n: a.athlete.displayName, id: a.athlete.id };
    if (!v.length) continue;
    if (k.includes('points') && k.includes('assists')) Object.assign(o, { pts: g('points'), reb: g('rebounds'), ast: g('assists'), tpm: num(v[k.findIndex(x => /^threePoint/.test(x))]), ...(() => { const two = re => String(v[k.findIndex(x => re.test(x))] || '0-0').split('-').map(Number), [a1, a2] = two(/^fieldGoals/), [b1, b2] = two(/^threePoint/), [c1, c2] = two(/^freeThrows/); return { min: g('minutes'), fg: a1, fga: a2, tpa: b2, ft: c1, fta: c2, stl: g('steals'), blk: g('blocks'), to: g('turnovers'), pf: g('fouls'), orb: g('offensiveRebounds'), pm: v[k.indexOf('plusMinus')], st: a.starter ? 1 : 0, pos: a.athlete.position?.abbreviation || '' }; })() });
    if (s.name === 'passing') Object.assign(o, { py: g('passingYards'), ptd: g('passingTouchdowns'), int: g('interceptions'), cmp: num(v[0]), att: num(String(v[0]).split('/')[1]), sck: num(v[k.indexOf('sacks-sackYardsLost')]), rtg: v[k.indexOf('QBRating')] });
    if (s.name === 'rushing') Object.assign(o, { ry: g('rushingYards'), car: g('rushingAttempts'), rlg: g('longRushing'), rtd: (o.rtd || 0) + g('rushingTouchdowns') });
    if (s.name === 'receiving') Object.assign(o, { cy: g('receivingYards'), rec: g('receptions'), tgt: g('receivingTargets'), clg: g('longReception'), rtd: (o.rtd || 0) + g('receivingTouchdowns') });
    if (s.name === 'defensive') Object.assign(o, { tk: g('totalTackles'), solo: g('soloTackles'), sk: g('sacks'), tfl: g('tacklesForLoss'), pd: g('passesDefended'), qh: g('QBHits') || g('hurries'), dtd: g('defensiveTouchdowns') }); if (s.name === 'interceptions') Object.assign(o, { di: g('interceptions'), diy: g('interceptionYards') }); if (s.name === 'fumbles') o.fl = g('fumblesLost');
    if (s.name === 'kicking') Object.assign(o, { fgs: v[0], klg: g('longFieldGoalMade'), xp: v[k.findIndex(x => /^extraPoints/.test(x))], kp: g('totalKickingPoints') }); if (s.name === 'punting') Object.assign(o, { pn: g('punts'), pav: g('grossAvgPuntYards'), p20: g('puntsInside20'), plg: g('longPunt') }); if (/Returns$/.test(s.name)) { const K = s.name[0] === 'k' ? 'kr' : 'pr'; Object.assign(o, { [K]: num(v[0]), [K + 'y']: num(v[1]), [K + 'l']: num(v[3]) }); }
  }
  return out;
}

// Player stats at any moment, rebuilt from the play text. Keyed by team side then player.
const FB = "(?:#\\d+ )?([A-Z][A-Za-z']*\\. ?(?:St\\. )?[A-Z][A-Za-z'\\-]*(?: [A-Z][A-Za-z'\\-]+)?(?: (?:Jr|Sr|II|III|IV)\\.?)?)";
const rxPass = new RegExp(FB + ' pass (?!incomplete)'), rxTo = new RegExp('pass .*? to ' + FB), rxRun = new RegExp('^(?:\\([^)]*\\) ?)*(?:Shotgun |No Huddle[- ]*)*(?:\\([^)]*\\) ?)*' + FB);
function statsAt(g, i) {
  const S = [{}, {}], hoops = LG[g.lg].hoops;
  const add = (tm, n, o) => { if (tm < 0 || !n) return; const k = pkey(g.lg, n), r = S[tm][k] ||= { n, pts: 0, reb: 0, ast: 0, tpm: 0, tpa: 0, fg: 0, fga: 0, ft: 0, fta: 0, stl: 0, blk: 0, to: 0, pf: 0, att: 0, cmp: 0, car: 0, tgt: 0, rtd: 0, int: 0, py: 0, ptd: 0, ry: 0, cy: 0, rec: 0 }; for (const x in o) r[x] += o[x]; };
  for (let q = 0; q <= i && q < g.plays.length; q++) {
    const p = g.plays[q], tm = p[6], tx = p[7], y = p[9], kd = p[10]; let m;
    if (hoops) {
      if (m = tx.match(/^(.+?) (makes|misses) (.*)/)) { const mk = m[2] === 'makes' ? 1 : 0, f = /free throw/i.test(m[3]), t3 = /three point/i.test(m[3]); add(tm, m[1], f ? { ft: mk, fta: 1 } : { fg: mk, fga: 1, tpa: t3 ? 1 : 0 }); }
      else if (m = tx.match(/^(.+?) blocks (.+?) ?'s (.*)/)) { add(tm, m[2], { fga: 1, tpa: /three point/i.test(m[3]) ? 1 : 0 }); add(1 - tm, m[1], { blk: 1 }); }
      else if (/Turnover/i.test(kd) && (m = tx.match(/^(.+?) (?:bad pass|lost ball|traveling|offensive foul|out of bounds|turnover|\w+(?: \w+)? turnover)/i))) { add(tm, m[1], { to: 1 }); if (m = tx.match(/\(([^()]+?) steals\)/)) add(1 - tm, m[1], { stl: 1 }); }
      else if (/foul/i.test(kd) && !/technical/i.test(kd) && (m = tx.match(/^(.+?) (?:personal|shooting|loose ball|offensive|flagrant|take|away|clear path|double)[\w ]* ?foul/i) || tx.match(/^Foul on (.+?)\.?$/i))) add(tm, m[1], { pf: 1 });
      if (p[8] > 0 && (m = tx.match(/^(.+?) makes (?:technical )?/))) { add(tm, m[1], { pts: p[8], tpm: p[8] === 3 ? 1 : 0 }); if (m = tx.match(/\(([^()]+?) assists\)/)) add(tm, m[1], { ast: 1 }); }
      else if (m = tx.match(/^(.+?) (?:offensive|defensive) rebound/i)) add(tm, m[1], { reb: 1 });
    } else if (!/NO PLAY|No Play|NULLIFIED/.test(tx)) {
      if (m = tx.match(/^(.+?) (\d+) Yd pass from (.+?)(?: \(|$)/i)) { add(tm, m[1], { cy: +m[2], rec: 1 }); add(tm, m[3], { py: +m[2], ptd: 1 }); }
      else if (/^(Pass Reception|Passing Touchdown)/.test(kd)) { const a = tx.match(rxPass), b = tx.match(rxTo); if (a) add(tm, a[1], { py: y, att: 1, cmp: 1, ptd: /Touchdown/.test(kd) ? 1 : 0 }); if (b) add(tm, b[1], { cy: y, rec: 1, rtd: /Touchdown/.test(kd) ? 1 : 0 }); }
      else if (/Fumble/.test(kd)) { const Y = gainOf(tx), a = tx.match(rxPass), b = tx.match(rxTo); if (Y != null && a && b) { add(tm, a[1], { py: Y, att: 1, cmp: 1 }); add(tm, b[1], { cy: Y, rec: 1 }); } else if (Y != null && !/sack/i.test(tx) && (m = tx.match(rxRun))) add(tm, m[1], { ry: Y, car: 1 }); }
      else if (/Incompletion|Interception/.test(kd) && (m = tx.match(new RegExp(FB + ' pass')))) add(tm, m[1], { att: 1, int: /Interception/.test(kd) ? 1 : 0 });
      else if (kd === 'Sack' && g.lg === 'cfb' && (m = tx.match(rxRun))) add(tm, m[1], { ry: y });
      else if (/^(Rush|Rushing Touchdown)$/.test(kd) && (m = tx.match(rxRun))) add(tm, m[1], { ry: y, car: 1, rtd: /Touchdown/.test(kd) ? 1 : 0 });
    }
  }
  return S;
}

// Flags thrown, from the play text. NFL and college word them differently. Declined and offsetting ones do not count, same as the box score.
function flagsAt(g, i) {
  const out = []; if (LG[g.lg].hoops) return out; let was = [];
  for (let q = 0; q <= i && q < g.plays.length; q++) { const tx = g.plays[q][7]; if (!/penalty/i.test(tx)) continue; const here = [], now = [];
    for (const s of tx.replace(/(declined|offsetting),? (?=[A-Z&]{2,6} [A-Z][a-z])/g, '$1 PENALTY ').split(/(?=PENALTY |Penalty on )/)) { if (!/^penalty /i.test(s) || /declined|offset|superseded/i.test(s)) continue;
      const m = s.match(/^penalty (?:on )?([A-Z&]{2,6})(?:-([^,]+))?,? ?([A-Za-z][\w \/'&-]*?)(?:,| \(| \d|\.|$)/i); if (!m) continue;
      const x = spotOf(g, m[1].toUpperCase(), 1); if (x == null) continue;
      const y = s.match(/(\d+) yards?,? (?:enforced|from)[^.,]*/), key = m[1] + m[3] + (m[2] || s.match(/\(([^)]+)\)/)?.[1] || ''), at = key + (y?.[0] || ''); if (here.includes(key) || was.includes(at)) continue; const gr = /Grounding/i.test(m[3]); if (g.lg === 'nfl' ? gr && /Sack/.test(g.plays[q][10]) : !y && !/Grounding|Out of Bounds|Touch/i.test(m[3])) continue; here.push(key); now.push(at);
      // Grounding on a sack: the NFL leaves the flag out, college counts it with no yards
      out.push({ q, w: x < 60 ? 0 : 1, t: m[3].trim(), n: (m[2] || s.match(/\((?:#\d+ )?([^)]+)\)/)?.[1] || '').trim(), y: y && !(gr && g.lg === 'cfb') ? +y[1] : 0 }); } was = now; }
  return out;
}

// Team totals at any moment, also from the play text
function teamAt(g, i) {
  const T = [0, 1].map(() => ({ fg: 0, fga: 0, tp: 0, tpa: 0, ft: 0, fta: 0, reb: 0, ast: 0, tov: 0, pass: 0, rush: 0, snaps: 0, first: 0, pen: 0, peny: 0, pf: 0 })), hoops = LG[g.lg].hoops;
  for (let q = 0; q <= i && q < g.plays.length; q++) { const p = g.plays[q], t = T[p[6]], tx = p[7], k = p[10]; if (!t) continue;
    if (hoops) { const mk = / makes /.test(tx), ms = / misses /.test(tx) || / blocks /.test(tx); if (/free throw/i.test(tx)) { if (mk || ms) { t.fta++; if (mk) t.ft++; } } else if (mk || ms) { t.fga++; if (/three point|\b(2[4-9]|[3-9]\d)-foot/i.test(tx)) t.tpa++; if (mk) { t.fg++; if (p[8] === 3) t.tp++; } } if (/assists\)/.test(tx)) t.ast++; if (/(offensive|defensive) rebound/i.test(tx)) t.reb++; if (/turnover/i.test(k)) t.tov++; else if (/foul/i.test(k) && (g.lg === 'cbb' || !/technical/i.test(k + tx))) t.pf++; }
    else if (!/NO PLAY|No Play/.test(tx)) { if (/^(Pass Reception|Passing Touchdown)/.test(k)) { t.pass += p[9]; t.snaps++; } else if (/^(Rush|Rushing Touchdown)$/.test(k)) { t.rush += p[9]; t.snaps++; } else if (/Incompletion|Sack|Interception/.test(k)) { t.snaps++; if (k === 'Sack') t[g.lg === 'cfb' ? 'rush' : 'pass'] += p[9]; } else if (/Fumble/.test(k)) { const Y = gainOf(tx); if (Y != null) { t.snaps++; if (/pass (?!incomplete|intercepted)/.test(tx)) t.pass += Y; else t[/sack/i.test(tx) && g.lg !== 'cfb' ? 'pass' : 'rush'] += Y; } } if (/Interception|Fumble Recovery \(Opponent\)/.test(k)) t.tov++; } }
  for (const f of flagsAt(g, i)) { T[f.w].pen++; T[f.w].peny += f.y; }
  return T;
}
function lineScore(g, i) { const o = []; for (let q = 0; q <= i; q++) { const p = g.plays[q]; o[p[1] - 1] = [p[3], p[4]]; } return o.map((v, k) => v ? [v[0] - (k ? o[k - 1]?.[0] || 0 : 0), v[1] - (k ? o[k - 1]?.[1] || 0 : 0)] : [0, 0]); }
// Short title for a play, plus tags worth calling out
const NM = "(?:#\\d+ )?([A-Z][A-Za-z']{0,3}\\.(?: ?(?:St\\.|Vander|Vande|Van|Von|Del|De La|De|La|Le|Di)(?= ?[A-Z]))? ?[A-Z][\\w'\u2019-]+(?: (?:Jr|Sr|II|III|IV)\\b\\.?)?)";
// Who did what in a football play
// Once a score is settled ESPN swaps in a short wording: "CJ Carr pass to C. Flanagan for 3 yds, for a TD (S. Porath KICK)"
const FN = "([A-Z][\\w.'\u2019-]*(?: (?:[A-Z][\\w.'\u2019-]*|de|la|van|der|von|da))+)";
const SHORT = [[new RegExp('^' + FN + ' \\d+ [Yy]ds? pass from ' + FN), m => ({ a: m[2], b: m[1] })], [new RegExp('^' + FN + ' pass intercepted(?: by|,) ' + FN), m => ({ a: m[1], i: m[2], r: m[2] })], [new RegExp('^' + FN + ' pass (?:incomplete |complete )?(?:to|intended for) ' + FN), m => ({ a: m[1], b: m[2] })], [new RegExp('^' + FN + ' sacked by ' + FN), m => ({ a: m[1], d: m[2] })], [new RegExp('^' + FN + ' (?:[Rr]un|[Rr]ush|[Ss]cramble|[Pp]ass|sacked|[Ff]umble|[Pp]unt|[Kk]ickoff|\\d+[ -]?(?:[Yy]ds?|[Yy]ards?)|[Ff]ield [Gg]oal|FG)\\b'), m => ({ a: m[1] })]];
function cast(tx) { for (const [re, f] of SHORT) { const m = tx.match(re); if (m) return { ...castLong(tx), ...f(m) }; } return castLong(tx); }
function castLong(tx) { const f = r => tx.match(new RegExp(r))?.[1]; return { a: f(NM + ' (?:pass|sacked|scrambles|kneels|spikes|rush|left|right|up the|punts?|kicks|kickoff|field goal|\\d+ yard|to|FUMBLES|Aborted)') || f('^(?:\\([^)]*\\) ?)*' + NM), b: f('pass .*?(?: to |intended for )' + NM), i: f('(?:INTERCEPTED|intercepted) by ' + NM), d: f('\\(' + NM + '[;,)]'), r: f('(?:fair catch by |(?:end zone|[A-Z]{2,5} ?-?\\d+)\\.? )' + NM + ' (?:to|ran|pushed|return|for|MUFFS)') || f('fair catch by ' + NM) }; }
// "TCU35" or "BLT 3" to a spot on the field. The feed and the scoreboard do not always shorten a team the same way.
function spotOf(g, ab, n) { const sc = t => t.ab === ab ? 99 : Math.max(...[t.ab, t.loc, t.name].map(w => { w = String(w || '').toUpperCase(); let j = 0, o = 0; for (const c of ab) { const q = w.indexOf(c, j); if (q >= 0) { o += q === j ? 1.5 : 1; j = q + 1; } } return o; })), a = sc(g.away), h = sc(g.home); return +n === 50 ? 60 : a === h ? null : a > h ? 10 + +n : 110 - n; }
const scorer = (g, k) => { const p = g.plays[k], a = k ? g.plays[k - 1] : [0, 0, 0, 0, 0]; return p[3] > a[3] ? 0 : p[4] > a[4] ? 1 : -1; };
const fullName = (g, n, tm) => { if (!n) return ''; const id = (tm ? g.home : g.away).id, k = fbKey(n); for (const q in g.box) if (q.startsWith(id + '|') && fbKey(g.box[q].n) === k) return g.box[q].n; return n.replace(/\.(?=\S)/, '. '); };
const sent = t => t ? t[0].toUpperCase() + t.slice(1) : '', yds = (y, w) => y > 0 ? `${y} yard ${w}` : y < 0 ? `${sent(w)}, loss of ${-y}` : `${sent(w)}, no gain`;
// On a catch it is the receiver who put it on the ground, not the quarterback
const fumbler = (tx, c) => tx.match(new RegExp('[Ff]umbled? by ' + NM))?.[1] || (/pass (?!incomplete).*FUMBLES/.test(tx) && c.b) || c.a;
// Football in plain words: what happened, who did it, and who else was in it
function fbSay(g, i) {
  const p = g.plays[i], tx = p[7], k = p[10], y = p[9], tm = Math.max(0, p[6]), op = 1 - tm, c = cast(tx), F = (n, t = tm) => fullName(g, n, t), tn = ab => { const x = spotOf(g, String(ab || '').toUpperCase(), 1); return x == null ? '' : x < 60 ? g.away : g.home; }, r = (t, who, wt, n) => ({ t, who: who || '', wt, n: n ?? (who || '') }), td = /TOUCHDOWN|for a TD/i.test(k + tx) && p[8] >= 6; let m;
  if (/^End of Half/i.test(k)) return r('Halftime', '', -1); if (/^End Period|^End of (?:\d|Reg)/i.test(k)) return r(`End of ${ord(p[1])} quarter`, '', -1); if (/^End of Game/i.test(k)) return r('Final', '', -1); if (/Two-minute/i.test(k)) return r('Two minute warning', '', -1); if (/Official Timeout/i.test(k)) return r('Official timeout', '', -1);
  if (/Timeout/i.test(k)) { const t = tn((tx.match(/ by ([A-Z]{2,5})/) || tx.match(/Timeout ([A-Za-z]+)/))?.[1]); return r(t ? `${t.name} timeout` : 'Timeout', '', t ? +(t === g.home) : -1); }
  if (/^Penalty/i.test(k)) { m = tx.match(/PENALTY (?:on )?([A-Z&]{2,5})(?:-([^,]+), |,? )([A-Z][A-Za-z ]+?)(?:,| \(| declined| \d|\.|$)/); const t = tn(m?.[1]), n = tx.match(/, (\d+) yards?, enforced|(\d+) yards? from/), w = t ? +(t === g.home) : tm, nm = m?.[2] ? F(m[2].trim(), w) : ''; return r(m ? sent(m[3].toLowerCase()) : 'Penalty', nm, w, [nm || t?.name, n && `${n[1] || n[2]} yards`].filter(Boolean).join(', ')); }
  if (m = tx.match(/^(.+?) (\d+) Yd pass from (.+?)(?: \(|$)/i)) return r(`${m[2]} yard touchdown catch`, m[1], tm, `${m[1]}, from ${m[3]}`);
  if (/Interception/i.test(k)) return r(td ? 'Pick six' : 'Interception', F(c.i, op), op, c.a ? `${F(c.i, op)}, off ${F(c.a)}` : undefined);
  const g1 = q => tx.match(new RegExp(q))?.[1], sw = td && scorer(g, i) >= 0 ? scorer(g, i) : op, rec = g1('(?:[Rr]ecovered|RECOVERED) by (?:[A-Z&]{2,6}[- ])?' + NM), blk = g1('(?:[Bb]locked|BLOCKED) by ' + NM), FL = fumbler(tx, c);
  if (/punt|field goal/i.test(k) && (blk || /block/i.test(k)) && (td || /punt/i.test(k))) { const w = /field goal/i.test(k + tx) ? 'field goal' : 'punt', a = td ? rec || c.r || blk : blk; return r(`Blocked ${w}` + (td ? ' touchdown' : ''), F(a, sw), sw, a && blk && a !== blk ? `${F(a, sw)}, blocked by ${F(blk, sw)}` : undefined); }
  if (/Fumble/i.test(k) && td) return r(sw === tm ? 'Fumble recovery touchdown' : 'Fumble return touchdown', F(rec, sw), sw, rec && FL && sw !== tm ? `${F(rec, sw)}, off ${F(FL)}` : undefined);
  if (/Fumble Recovery \(Opp|Fumble Return/i.test(k)) return r('Fumble lost', F(FL), tm, FL && rec ? `${F(FL)}, recovered by ${F(rec, op)}` : undefined); if (/^Fumble/i.test(k)) return r('Fumble, kept it', F(FL), tm);
  if (/^Sack/i.test(k)) return r(`Sack, loss of ${Math.abs(y)}`, c.d ? F(c.d, op) : F(c.a), c.d ? op : tm, c.d ? `${F(c.d, op)}, on ${F(c.a)}` : F(c.a));
  if (/Passing Touchdown/i.test(k)) return r(`${y} yard touchdown catch`, F(c.b), tm, `${F(c.b)}, from ${F(c.a)}`); if (/Reception/i.test(k)) return r(yds(y, 'catch'), F(c.b || c.a), tm, c.b ? `${F(c.b)}, from ${F(c.a)}` : F(c.a));
  if (/Incompletion/i.test(k)) return r('Incomplete', F(c.a), tm, c.b ? `${F(c.a)}, looking for ${F(c.b)}` : F(c.a)); if (/Rushing Touchdown/i.test(k)) return r(`${y} yard touchdown run`, F(c.a), tm); if (/^Rush/i.test(k)) return r(yds(y, 'run'), F(c.a), tm);
  if (/Field Goal/i.test(k)) { const n = (tx.match(/(\d+) yard field|from (\d+) y|(\d+)[ -]?(?:yds?|yards?)\b/i) || []).slice(1).find(Boolean) || ''; return r(sent((/Good/.test(k) ? '' : /block/i.test(k) ? 'Blocked ' : 'Missed ') + (n ? n + ' yard ' : '') + 'field goal'), F(c.a), tm); }
  if (/Punt/i.test(k)) { const n = tx.match(/punts? (\d+) y/)?.[1]; return r(td ? 'Punt return touchdown' : n ? `${n} yard punt` : 'Punt', td ? F(c.r, op) : F(c.a), td ? op : tm); } if (/Kickoff/i.test(k)) return r(td ? 'Kickoff return touchdown' : 'Kickoff', td ? F(c.r, op) : F(c.a), td ? op : tm); return r(k, F(c.a), tm);
}
const SHOT = [[/driving floating (?:bank )?jump shot|floating jump shot/, 'floater'], [/(?:turnaround )?fade ?away jump shot/, 'fadeaway'], [/turnaround jump shot/, 'turnaround'], [/(?:running )?pull-?up jump shot/, 'pull up'], [/running jump shot/, 'running jumper'], [/step back jump ?shot/, 'step back'], [/finger roll layup/, 'finger roll'], [/jump ?shot/, 'jumper'], [/two point shot/, 'jumper']];
function hoopSay(g, i) {
  const p = g.plays[i], tx = p[7], tm = p[6], r = (t, who, wt, n) => ({ t: sent(t.replace(/\.$/, '')), who: who || '', wt, n: n ?? (who || '') }); let m;
  if (m = tx.match(/^([^()]+?) (?:full |short |20 sec\.? |30 sec\.? )?timeout\.?$/i)) return r(`${m[1]} timeout`, '', tm); if (/^End of (?:the )?(\S+)/i.test(tx)) return r(/game/i.test(tx) ? 'Final' : tx.toLowerCase().replace('end of the', 'End of').replace(/1st ot/, 'OT').replace(/(\d\w\w) ot/, '$1 OT'), '', -1);
  if (/^\(/.test(tx) && /review/i.test(tx)) return r('Ref review' + (/overturned/i.test(tx) ? ', call overturned' : /stands|upheld|confirmed/i.test(tx) ? ', call stands' : ''), '', -1); if (/coach's challenge/i.test(tx)) return r('Challenge' + (/overturned/i.test(tx) ? ', call overturned' : /stands|upheld/i.test(tx) ? ', call stands' : ''), '', -1);
  if (m = tx.match(/^Foul on (.+?)\.?$/i)) return r('Foul', m[1], tm); if (m = tx.match(/^(.+?) (Block|Steal)\.?$/)) return r(m[2], m[1], tm); if (m = tx.match(/^(.+?) deadball team rebound/i)) return r(`${m[1]} ball`, '', tm); if (/^start game/i.test(tx)) return r('Tip off', '', -1); if (m = tx.match(/^Jump Ball (won|lost) by (.+?)\.?$/i)) return r('Jump ball', '', tm, `${sent(m[1])} by ${m[2]}`);
  if (m = tx.match(/^(.+?) vs\.? (.+?)(?: \((.+?) gains possession\))?$/)) return r('Jump ball', m[3] || '', tm);
  if (m = tx.match(/^(.+?) (makes|misses) (.+?)(?: \((.+?) assists\))?\.?$/)) { const th = /three point/.test(m[3]), sb = /step back/.test(m[3]), pu = /pull-?up/.test(m[3]); let w = m[3].toLowerCase().replace(/-foot/g, ' foot').replace(/^0 foot /, ''); if (th) w = (w.match(/^\d+ foot /)?.[0] || '') + (sb ? 'step back three' : pu ? 'pull up three' : 'three'); else for (const [a, b] of SHOT) if (a.test(w)) { w = w.replace(a, b); break; } return r((m[2] === 'misses' ? 'Missed ' : '') + w.trim(), m[1], tm, m[4] ? `${m[1]}, assist ${m[4]}` : m[1]); }
  if (m = tx.match(/^(.+?) blocks (.+?) ?'s (.+)$/)) return r('Block', m[1], 1 - tm, `${m[1]}, on ${m[2]}`); if (m = tx.match(/^(.+?) ((?:offensive|defensive) )(team )?rebound/i)) return m[3] || / team$/i.test(m[1]) || [g.away, g.home].some(t => [t.loc, t.name].includes(m[1])) ? r(`${m[1].replace(/ team$/i, '')} ball`, '', tm) : r(m[2] + 'rebound', m[1], tm);
  const st = tx.match(/\(([^()]+?) steals\)/)?.[1]; if (m = tx.match(/^([A-Z][\w.'\u2019-]*(?: (?:[A-Z][\w.'\u2019-]*|de|van|der|von|da))+) ([a-z][^(]*)/)) return st ? r('Steal', st, 1 - tm, `${st}, from ${m[1]}`) : r(m[2].trim().toLowerCase(), m[1], tm); return r(tx, '', tm);
}
// How far a play moved the win chance. ESPN sometimes books a touchdown against the team that scored it, so those are left out
function swing(g, i) { if (!i) return 0; const d = g.plays[i][5] - g.plays[i - 1][5]; return g.plays[i][8] >= 6 && !LG[g.lg].hoops && (scorer(g, i) ? d < 0 : d > 0) ? 0 : d; }
function mate(g, i, a) {
  const p = g.plays[i], tx = p[7], k = p[10]; if (!a.who || a.wt < 0) return null; const r = (n, tm, how) => n && n !== a.who ? { n, tm, how } : null; let m;
  if (LG[g.lg].hoops) return (m = / makes /.test(tx) && tx.match(/\(([^()]+?) assists\)/)) ? r(m[1], a.wt, 'Assist') : a.t === 'Steal' && (m = a.n.match(/, from (.+)$/)) ? r(m[1], 1 - a.wt, 'From') : a.t === 'Block' && (m = a.n.match(/, on (.+)$/)) ? r(m[1], 1 - a.wt, 'On') : null;
  return (m = a.n.match(/, (from|looking for|on|off|blocked by|recovered by) (.+)$/)) ? r(m[2], /^(on|off|rec)/.test(m[1]) ? 1 - a.wt : a.wt, { from: 'From', 'looking for': 'To', on: 'On', off: 'Off', 'blocked by': 'Blocked by', 'recovered by': 'Recovered by' }[m[1]]) : null;
}
// Plain facts worth a line under the play
function facts(g, i, a) {
  const p = g.plays[i], s = p[11], k = p[10], o = [...a.tags]; if (!LG[g.lg].hoops && Array.isArray(s)) { const turn = /Intercept|Fumble|Punt|Field Goal|Touchdown|Kickoff/i.test(k); if (s[6] === false && !turn && /^4th/.test(s[2])) o.push('Turnover on downs'); else if (s[6] !== false && !turn && /^1st/.test(s[4] || '') && !/Timeout|Penalty/i.test(k) && p[9] > 0) o.push('First down'); if (s[7] >= 5 && /Reception|Touchdown/.test(k)) o.push(`${s[7]} yards after the catch`); }
  return o;
}
function act(g, i) {
  const p = g.plays[i], hoops = LG[g.lg].hoops, o = hoops ? hoopSay(g, i) : fbSay(g, i), a = i ? g.plays[i - 1] : p, d0 = a[4] - a[3], d1 = p[4] - p[3], tags = [];
  if (p[8] > 0) { if (!d1) tags.push('Tied'); else if (d0 * d1 <= 0 && d0 !== d1 && i) tags.push(d0 ? 'Lead change' : 'Takes the lead'); let run = 0, q = i; while (q >= 0 && !(g.plays[q][8] > 0 && g.plays[q][6] !== p[6])) { if (g.plays[q][8] > 0) run += g.plays[q][8]; q--; } if (hoops && run >= 8) tags.push(`${(p[6] ? g.home : g.away).ab} ${run} to 0 run`); }
  return { ...o, p2: mate(g, i, o), tags, sw: swing(g, i) };
}
const gainOf = tx => { const m = tx.match(/for (-?\d+) yards?( loss)?/) || tx.match(/for (no gain)/); return m ? m[1] === 'no gain' ? 0 : m[2] ? -m[1] : +m[1] : null; };
// Each player's line after every play, so the feed can say where he stands
function lines(g) {
  if (g._ln?.n === g.plays.length && g._ln.b === g.box) return g._ln; const S = [{}, {}], two = [], hoops = LG[g.lg].hoops, at = (n, t) => S[t][pkey(g.lg, n)] ||= {}, up = (o, k, v = 1) => o[k] = (o[k] || 0) + v, pl = (n, a, b = a + 's') => `${n} ${n === 1 ? a : b}`, out = g.plays.map((p, i) => {
    const a = hoops ? hoopSay(g, i) : fbSay(g, i), pts = n => pl(n, 'pt'), yd = n => `${n} ${Math.abs(n) === 1 ? 'yd' : 'yds'}`, tx = p[7], k = p[10], b = mate(g, i, a), z = b && at(b.n, b.tm); two[i] = ''; if (!a.who || a.wt < 0) return ''; const o = at(a.who, a.wt), arm = q => `${q.c || 0} of ${q.at || 0}, ${yd(q.py || 0)}${q.ptd ? `, ${q.ptd} TD` : ''}${q.it ? `, ${q.it} INT` : ''}`;
    if (hoops) { if (p[8] > 0) { const q = tx.match(/\(([^()]+?) assists\)/)?.[1]; if (q) two[i] = up(at(q, a.wt), 'a') + ' ast'; return pts(up(o, 'p', p[8])); } if (/rebound$/.test(a.t)) return up(o, 'r') + ' reb'; if (a.t === 'Block') return pl(up(o, 'b'), 'block'); if (a.t === 'Steal') { if (z) two[i] = pl(up(z, 'to'), 'turnover'); return pl(up(o, 's'), 'steal'); } if (/foul$/i.test(a.t) && !/technical/i.test(a.t)) return pl(up(o, 'f'), 'foul'); return o.p ? pts(o.p) : ''; }
    const y = p[9], c = cast(tx), td = /Touchdown/i.test(k); if (/Fumble/.test(k)) { const Y = gainOf(tx), t2 = Math.max(0, p[6]), A = n => at(fullName(g, n, t2) || n, t2); if (Y != null && /pass complete|pass (?!incomplete|intercepted)/.test(tx) && c.b) { const q = A(c.a), w = A(c.b); up(q, 'c'); up(q, 'at'); up(q, 'py', Y); up(w, 'tg'); up(w, 'rc'); up(w, 'ry', Y); } else if (Y != null && !/sack/i.test(tx) && c.a) { const q = A(c.a); up(q, 'ca'); up(q, 'cy', Y); } return ''; } if (/^(Pass Reception|Passing Touchdown)/.test(k)) { const q = at(fullName(g, c.a, a.wt) || c.a || '', a.wt); up(q, 'c'); up(q, 'at'); up(q, 'py', y); if (td) up(q, 'ptd'); two[i] = arm(q); up(o, 'tg'); up(o, 'rc'); up(o, 'ry', y); if (td) up(o, 'rt'); return `${o.rc} rec, ${yd(o.ry)}${o.rt ? `, ${o.rt} TD` : ''}`; } if (/^Rush/.test(k)) { up(o, 'ca'); up(o, 'cy', y); if (td) up(o, 'ct'); return `${o.ca} car, ${yd(o.cy)}${o.ct ? `, ${o.ct} TD` : ''}`; } if (/Incompletion/.test(k)) { up(o, 'at'); if (z) two[i] = pl(up(z, 'tg'), 'target'); return arm(o); } if (/Interception/.test(k)) { if (z) { up(z, 'at'); up(z, 'it'); two[i] = arm(z); } return pl(up(o, 'di'), 'pick'); } if (/^Sack/.test(k) && a.t) { if (z) two[i] = `sacked ${pl(up(z, 'ts'), 'time')}`; return pl(up(o, 'sk'), 'sack'); } if (/Field Goal/.test(k)) { up(o, 'fa'); if (/Good/.test(k)) up(o, 'fm'); return `${o.fm || 0} of ${o.fa} FG`; } return ''; }); out.n = g.plays.length; out.b = g.box; out.two = two; return g._ln = out;
}
// How badly do you need to be watching this, 0 to 1
function heat(g) {
  if (g.state !== 'in') return g.state === 'pre' ? .1 : 0;
  const prog = Math.min(1, 1 - g.left / regLen(g.lg)), close = 1 - Math.abs(2 * g.w - 1);
  return Math.min(1, close * (.3 + .6 * prog) + (g.p > LG[g.lg].reg ? .25 : 0) + (g.rz ? .05 : 0));
}
const ord = n => ['', '1st', '2nd', '3rd', '4th'][n] || n + 'th';
const otName = n => n === 1 ? 'OT' : n + 'OT';
const mmss = s => s >= 60 ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : Math.ceil(s) + ' sec';
function when(g) {
  if (g.state === 'post') return 'Final' + (g.p > LG[g.lg].reg ? ' ' + otName(g.p - LG[g.lg].reg) : '');
  if (g.half) return 'Halftime';
  const ot = g.p - LG[g.lg].reg, per = ot > 0 ? otName(ot) : ord(g.p);
  return ot > 0 && g.lg === 'cfb' ? otName(ot) : g.ck <= 0 ? 'End ' + per : (g.ck < 60 ? '0:' + String(Math.ceil(g.ck)).padStart(2, '0') : mmss(g.ck)) + ' ' + per;
}
// The one line reason a game is worth a look. Plain facts, no jokes.
function why(g) {
  const m = g.home.score - g.away.score, d = Math.abs(m), up = m > 0 ? g.home : g.away, L = LG[g.lg], ot = g.p - L.reg, late = g.p === L.reg && g.left <= (L.hoops ? 360 : 600);
  if (g.state === 'post') return `${up.ab} by ${d}`;
  if (g.state === 'pre') return g.spread == null ? '' : g.spread === 0 ? 'Even' : `${g.spread < 0 ? g.home.ab : g.away.ab} by ${Math.abs(g.spread)}`;
  const lead = d ? `${up.ab} by ${d}` : 'Tied';
  if (ot > 0) return `${lead} in ${ot > 1 ? 'overtime ' + ot : 'overtime'}`;
  if (late && !g.half && g.ck > 0 && d <= (L.hoops ? 3 : 8)) return d ? `One ${L.hoops ? 'possession' : 'score'}, ${mmss(g.left)} left` : `Tied, ${mmss(g.left)} left`;
  return lead;
}
// A replay game frozen at play i, in the same shape as a live scoreboard game
function frame(g, i) {
  const p = g.plays[i], end = i >= g.plays.length - 1 && g.state === 'post', ck = clockSec(p[2]), f = { id: g.id, lg: g.lg, date: g.date, state: end ? 'post' : 'in', p: p[1], ck, left: leftOf(g.lg, p[1], ck), away: { ...g.away, score: p[3] }, home: { ...g.home, score: p[4] }, last: p[7], w: end ? +(p[4] > p[3]) : p[5] / 1000, tv: '', spread: null };
  return f;
}
// The plays that actually swung it
function moments(g, upto, n = 6) {
  const c = []; for (let i = 1; i <= upto && i < g.plays.length - 1; i++) { const s = swing(g, i); if (Math.abs(s) >= 35 && g.plays[i][7]) c.push([i, s]); }
  c.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])); const out = [];
  for (const m of c) { if (out.length >= n) break; if (out.every(o => Math.abs(g.plays[o[0]][0] - g.plays[m[0]][0]) > 20)) out.push(m); }
  return out.sort((a, b) => a[0] - b[0]);
}
// Finish the game 10,000 times from this exact spot
function playOut(lg, margin, left, edge, n = 10000) {
  const f = Math.max(left / regLen(lg), .0005), sd = LG[lg].sd * Math.sqrt(f), mu = margin + edge * f, res = new Map(); let hw = 0, sum = 0;
  for (let i = 0; i < n; i++) {
    let m = Math.round(mu + sd * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.2831853 * Math.random()));
    if (!m) m = (Math.random() < .5 ? -1 : 1) * (LG[lg].hoops ? 1 + Math.floor(Math.random() * 7) : Math.random() < .6 ? 3 : 6);
    if (m > 0) hw++; sum += m; res.set(m, (res.get(m) || 0) + 1);
  }
  return { hw, aw: n - hw, res, avg: sum / n };
}
// Real book lines from the otb-lines Worker. Same rules as the original app: old feeds do not count, and pick em prices are flat so they are never treated as odds.
const BOOK = { DK: 'DraftKings', FD: 'FanDuel', MGM: 'BetMGM', CZR: 'Caesars', FAN: 'Fanatics', SCR: 'theScore', PP: 'PrizePicks', UD: 'Underdog', P6: 'Pick6', KAL: 'Kalshi', PLY: 'Polymarket', NOV: 'Novig', PRX: 'Prophet', UDP: 'Underdog Predict' }, PICKEM = ['PP', 'UD', 'P6'];
const LINE_STAT = { pts: 'pts', reb: 'reb', ast: 'ast', tpm: '3pm', pra: 'pra', py: 'pyds', ptd: 'ptd', ry: 'ryds', cy: 'ryd', rec: 'rec' };
function parseLines(r, lg) {
  if (!r || r.v !== 1 || r.league !== lg || !Number.isFinite(r.fetchedAt) || !Array.isArray(r.props)) return null;
  const by = new Map(), ord = Object.keys(BOOK);
  for (const p of r.props) { const bs = (p[4] || []).map(b => ({ b: r.books[String(b[0])], line: b[1], o: b[2], u: b[3] })).filter(b => BOOK[b.b] && Number.isFinite(b.line)).map(b => PICKEM.includes(b.b) ? { ...b, o: null, u: null } : b).sort((x, y) => ord.indexOf(x.b) - ord.indexOf(y.b)); if (bs.length) by.set(p[1] + '.' + p[2], { gid: p[0], line: p[3], books: bs }); }
  return { at: r.fetchedAt, by };
}
const need = p => p == null ? null : p < 0 ? -p / (100 - p) : 100 / (100 + p), pay = p => p == null ? -1e9 : p < 0 ? 10000 / -p : p;
// Best over is the lowest number, best under is the highest. Price breaks the tie.
const bestOf = (bs, over) => [...bs].filter(b => PICKEM.includes(b.b) || (over ? b.o : b.u) != null).sort((x, y) => (over ? x.line - y.line : y.line - x.line) || pay(over ? y.o : y.u) - pay(over ? x.o : x.u))[0];
// ESPN athlete game log to rows: [yyyymmdd, opp, home, stats]
function normLog(j, nfl) {
  const nm = j.names || [], ev = j.events || {}, ix = re => nm.findIndex(x => re.test(x)), rows = [];
  const I = nfl ? { py: ix(/^passingYards$/), ptd: ix(/^passingTouchdowns$/), ry: ix(/^rushingYards$/), cy: ix(/^receivingYards$/), rec: ix(/^receptions$/) } : { min: ix(/^minutes$/), pts: ix(/^points$/), reb: ix(/^totalRebounds$/), ast: ix(/^assists$/), tpm: ix(/^threePointFieldGoalsMade/) };
  for (const st of j.seasonTypes || []) { if (!/regular season/i.test(st.displayName || '')) continue; for (const c of st.categories || []) for (const e of c.events || []) { const m = ev[e.eventId]; if (!m) continue; const o = {}; for (const k in I) if (I[k] >= 0) o[k] = parseFloat(e.stats[I[k]]) || 0; if (!nfl && !(o.min > 0)) continue; const d = new Date(m.gameDate); rows.push([d.getFullYear() * 1e4 + (d.getMonth() + 1) * 100 + d.getDate(), m.opponent?.abbreviation || '', m.atVs === '@' ? 0 : 1, o]); } }
  return rows.sort((a, b) => a[0] - b[0]);
}
// ---------- Polymarket: a free score stream plus live odds. Its game names look like nba-nyk-phx-2026-12-31.
const PMA = { nba: { gs: 'gsw', no: 'nop', ny: 'nyk', sa: 'sas', utah: 'uta', wsh: 'was' }, nfl: { wsh: 'was', lar: 'la' } };
// Colleges go by Polymarket's own short names, read off its game pages
const PMC = { arizona: 'arz', arizonastate: 'arzst', auburn: 'aubrn', baylor: 'bayl', butler: 'butl', california: 'cah', cincinnati: 'cin', creighton: 'creigh', florida: 'fl', georgia: 'ga', houston: 'hou', illinois: 'ill', indiana: 'ind', iowastate: 'iowast', kansas: 'kan', louisianatech: 'loutch', maryland: 'mary', memphis: 'mphs', miami: 'mia', michiganstate: 'mst', missouri: 'missr', montanastate: 'monst', nebraska: 'nebr', northdakotastate: 'ndkst', notredame: 'nd', oklahoma: 'okl', oklahomastate: 'okst', olemiss: 'miss', pittsburgh: 'pitt', southcarolina: 'sc', southdakotastate: 'sdkst', stjohns: 'stjohn', tennessee: 'tenn', texas: 'tx', texasam: 'txam', texastech: 'txtech', uconn: 'uconn', vanderbilt: 'vand', virginia: 'vir', wakeforest: 'wake', westvirginia: 'wvir', wisconsin: 'wisc' };
const pmNz = s => String(s || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/\bokla\./g, 'oklahoma').replace(/[^a-z0-9]/g, '');
const pmAbs = (lg, t) => { const a = pmNz(t.ab), n = pmNz(t.loc), b = PMA[lg]?.[a], col = lg === 'cbb' || lg === 'cfb'; return [...new Set(col ? [PMC[n], a, n.length <= 7 ? n : ''] : [b, a])].filter(x => x && x.length > 1); };
const etDay = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
// Night games are filed under the next day's date, so both the Eastern and the UTC day are tried
const pmDays = g => [...new Set([etDay(g.date), new Date(g.date).toISOString().slice(0, 10)])];
const pmSlugs = g => pmDays(g).flatMap(d => pmAbs(g.lg, g.away).flatMap(a => pmAbs(g.lg, g.home).map(h => `${g.lg}-${a}-${h}-${d}`))).slice(0, 24);
// Which of our games a stream name belongs to. Both teams have to match, so a guess never lands on the wrong game.
function pmGame(slug, gs) { const m = String(slug).toLowerCase().match(/^(nba|nfl|cbb|cfb)-([a-z0-9]+)-([a-z0-9]+)-(\d{4}-\d\d-\d\d)$/); if (!m) return null; const hit = gs.filter(g => { if (g.lg !== m[1] || !pmDays(g).includes(m[4])) return false; const a = pmAbs(g.lg, g.away), h = pmAbs(g.lg, g.home); return (a.includes(m[2]) && h.includes(m[3])) || (a.includes(m[3]) && h.includes(m[2])); }); return hit.find(g => etDay(g.date) === m[4]) || hit[0] || null; }
// The stream sends "x-y" without saying who is who, so the order is learned from ESPN's own score and never assumed. Returns 0 away first, 1 home first, null not sure yet.
function pmOrder(x, y, a, h) { const d0 = Math.abs(x - a) + Math.abs(y - h), d1 = Math.abs(x - h) + Math.abs(y - a); return Math.min(d0, d1) <= 8 && Math.abs(d0 - d1) >= 6 ? +(d1 < d0) : null; }
// A stream score only counts as news when nobody went down and the jump is small enough to be real
const pmNews = (s, a, h) => s[0] >= a && s[1] >= h && s[0] + s[1] > a + h && s[0] + s[1] - a - h <= 9;
const toAm = p => p > .5 ? -Math.round(p / (1 - p) * 100) : Math.round((1 - p) / p * 100);
// Worker markets to one table: [away, home] for spread and win, [over, under] for the total. Prices are what it costs to buy that side.
function pmTable(ms, g) {
  const nz = pmNz, is = (n, t) => { const x = nz(n); return !!x && [t.name, t.loc, t.loc + t.name, t.ab].some(y => nz(y) === x); }, who = n => { const a = is(n, g.away), h = is(n, g.home); return a === h ? -1 : +h; };
  const ok = m => m.ask - m.bid <= .12, mid = m => Math.abs((m.ask + m.bid) / 2 - .5), px = m => [m.ask, 1 - m.bid], best = k => ms.filter(m => m.k === k && ok(m) && (k === 'totals' ? /^over$/i.test(m.o[0]) : who(m.o[0]) >= 0 && who(m.o[1]) === 1 - who(m.o[0]))).sort((a, b) => mid(a) - mid(b))[0];
  const ml = best('moneyline'), sp = best('spreads'), to = best('totals'), r = {};
  if (ml) { const p = px(ml), i = who(ml.o[0]); r.ml = i ? [p[1], p[0]] : p; }
  if (sp) { const q = sp.q.match(/([+-]\d+(?:\.\d+)?)\)?\s*$/), line = q ? +q[1] : sp.line, p = px(sp), i = who(sp.o[0]); r.sp = i ? [[-line, p[1]], [line, p[0]]] : [[line, p[0]], [-line, p[1]]]; }
  if (to) { const p = px(to); r.to = [[to.line, p[0]], [to.line, p[1]]]; }
  r.t = [ml, sp, to].filter(Boolean).map(m => m.t[0]); return ml || sp || to ? r : null;
}
if (typeof module !== 'undefined') module.exports = { LG, normEvent, normSummary, statsAt, frame, heat, why, when, moments, playOut, pkey, winProb, invPhi, normLog, regLen, act, lines, cast, spotOf, scorer, pmGame, pmSlugs, pmOrder, pmNews, pmTable, toAm };
