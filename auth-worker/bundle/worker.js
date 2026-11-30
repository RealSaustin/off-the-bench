// src/crypto.ts
var enc = new TextEncoder();
var b64u = (b) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
var unb64u = (s) => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - s.length % 4) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
var randomToken = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
async function sha256(s) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
  return [...d].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
var MAX_ITER = 1e5;
async function derive(password, salt, iter2) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter2 }, key, 256));
}
async function hashPassword(password, iter2 = MAX_ITER) {
  const it = Math.min(Math.max(1e4, iter2 | 0), MAX_ITER);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$sha256$${it}$${b64u(salt)}$${b64u(await derive(password, salt, it))}`;
}
async function verifyPassword(password, stored) {
  const p = stored.split("$");
  if (p.length !== 5 || p[0] !== "pbkdf2" || p[1] !== "sha256") return false;
  const it = Number(p[2]);
  if (!Number.isInteger(it) || it < 1 || it > MAX_ITER) return false;
  return sameBytes(await derive(password, unb64u(p[3]), it), unb64u(p[4]));
}
var DUMMY_HASH = "pbkdf2$sha256$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

// src/google.ts
var JWKS = "https://www.googleapis.com/oauth2/v3/certs";
var ISS = /* @__PURE__ */ new Set(["accounts.google.com", "https://accounts.google.com"]);
var cached = null;
var fetchKeys = async () => {
  const r = await fetch(JWKS, { cf: { cacheTtl: 3600 } });
  if (!r.ok) throw new Error(`jwks ${r.status}`);
  const m = /max-age=(\d+)/.exec(r.headers.get("Cache-Control") ?? "");
  return { keys: (await r.json()).keys, ttl: m ? Number(m[1]) * 1e3 : 36e5 };
};
async function keyFor(kid, get) {
  if (!cached || Date.now() - cached.at > cached.ttl || !cached.keys.some((k) => k.kid === kid)) {
    const k = await get();
    cached = { at: Date.now(), ttl: k.ttl, keys: k.keys };
  }
  return cached.keys.find((k) => k.kid === kid);
}
async function verifyGoogleIdToken(token, clientId, get = fetchKeys, now = Date.now()) {
  if (!clientId) throw new Error("google not configured");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("malformed");
  const dec = (s) => JSON.parse(new TextDecoder().decode(unb64u(s)));
  let head, claims;
  try {
    head = dec(parts[0]);
    claims = dec(parts[1]);
  } catch {
    throw new Error("malformed");
  }
  if (head.alg !== "RS256" || !head.kid) throw new Error("bad alg");
  const jwk = await keyFor(head.kid, get);
  if (!jwk) throw new Error("unknown key");
  const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, unb64u(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw new Error("bad signature");
  if (!ISS.has(claims.iss)) throw new Error("bad issuer");
  if (claims.aud !== clientId) throw new Error("bad audience");
  if (typeof claims.exp !== "number" || claims.exp * 1e3 < now - 6e4) throw new Error("expired");
  if (!claims.sub || !claims.email) throw new Error("no email");
  if (claims.email_verified !== true && claims.email_verified !== "true") throw new Error("email not verified");
  return { ...claims, email_verified: true };
}

// src/mail.ts
var mailReady = (env) => !!env.MAIL_FROM && (!!env.EMAIL || !!env.RESEND_API_KEY);
async function sendMail(env, to, subject, text, html) {
  if (!mailReady(env)) return false;
  const from = env.MAIL_FROM;
  if (env.EMAIL) {
    await env.EMAIL.send({ from: { email: from, name: "Off the Bench" }, to, subject, text, html });
    return true;
  }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `Off the Bench <${from}>`, to: [to], subject, text, html })
  });
  return r.ok;
}
function resetMail(link) {
  const text = `Someone asked to reset the password for your Off the Bench account.

Set a new password here (the link works for 30 minutes, once):
${link}

If this was not you, ignore this email. Your password stays the same.`;
  const html = `<div style="font-family:system-ui,sans-serif;background:#0b0b0b;color:#eee;padding:28px;border-radius:14px;max-width:480px">
<div style="font-size:20px;font-weight:800;color:#FF6700;margin-bottom:12px">Off the Bench</div>
<p>Someone asked to reset the password for your account.</p>
<p><a href="${link}" style="display:inline-block;background:#FF6700;color:#111;font-weight:700;padding:12px 18px;border-radius:999px;text-decoration:none">Set a new password</a></p>
<p style="color:#999;font-size:13px">The link works for 30 minutes, once. If this was not you, ignore this email.</p></div>`;
  return { subject: "Reset your Off the Bench password", text, html };
}

// src/index.ts
var SESSION_MS = 90 * 864e5;
var RESET_MS = 30 * 6e4;
var LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
var EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
var SPORT_RE = /^[a-z]{2,4}$/;
function cors(req, env) {
  const o = req.headers.get("Origin") ?? "";
  const ok = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).includes(o) || LOCAL.test(o);
  return ok ? { "Access-Control-Allow-Origin": o, Vary: "Origin", "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Max-Age": "86400" } : { Vary: "Origin" };
}
var HttpError = class extends Error {
  constructor(status, code, msg) {
    super(msg);
    this.status = status;
    this.code = code;
  }
  status;
  code;
};
var fail = (status, code, msg) => {
  throw new HttpError(status, code, msg);
};
var pubUser = (u) => ({ id: u.id, email: u.email, name: u.name ?? "", avatar: u.avatar ?? "", hasPassword: !!u.pw_hash, google: !!u.google_sub, createdAt: u.created_at });
var normEmail = (e) => typeof e === "string" ? e.trim().toLowerCase() : "";
function checkPassword(p, email) {
  if (typeof p !== "string" || p.length < 8) fail(400, "weak_password", "Use at least 8 characters.");
  const s = p;
  if (s.length > 128) fail(400, "weak_password", "Use 128 characters or fewer.");
  if (s.toLowerCase() === email) fail(400, "weak_password", "Your password cannot be your email.");
  return s;
}
var iter = (env) => Number(env.PBKDF2_ITER) || 1e5;
async function body(req, max = 65536) {
  const t = await req.text();
  if (t.length > max) fail(413, "too_large", "Too much data.");
  try {
    return t ? JSON.parse(t) : {};
  } catch {
    return fail(400, "bad_json", "Bad request.");
  }
}
async function allow(env, action, ident, max, win) {
  const now = Math.floor(Date.now() / 1e3);
  const k = `${action}:${await sha256(`otb-rl:${ident}`)}`;
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (k, n, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT(k) DO UPDATE SET n = CASE WHEN reset_at <= ?3 THEN 1 ELSE n + 1 END, reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at END
     RETURNING n`
  ).bind(k, now + win, now).first();
  return (row?.n ?? 1) <= max;
}
var ip = (req) => req.headers.get("CF-Connecting-IP") ?? "local";
async function limit(env, action, ident, max, win) {
  if (!await allow(env, action, ident, max, win)) fail(429, "rate_limited", "Too many tries. Wait a few minutes and try again.");
}
async function newSession(env, req, userId) {
  const token = randomToken(32), now = Date.now();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen, ua) VALUES (?, ?, ?, ?, ?, ?)").bind(await sha256(token), userId, now, now + SESSION_MS, now, (req.headers.get("User-Agent") ?? "").slice(0, 160)).run();
  await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at < ?").bind(userId, now).run();
  return token;
}
async function authed(env, req) {
  const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(req.headers.get("Authorization") ?? "");
  if (!m) return fail(401, "signed_out", "Sign in again.");
  const th = await sha256(m[1]), now = Date.now();
  const row = await env.DB.prepare("SELECT u.*, s.last_seen AS seen, s.expires_at AS exp FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?").bind(th).first();
  if (!row || row.exp < now) return fail(401, "signed_out", "Sign in again.");
  if (now - row.seen > 36e5) await env.DB.prepare("UPDATE sessions SET last_seen = ?, expires_at = ? WHERE token_hash = ?").bind(now, now + SESSION_MS, th).run();
  return { ...row, th };
}
var userBy = (env, col, v) => env.DB.prepare(`SELECT * FROM users WHERE ${col} = ?`).bind(v).first();
function cleanTeams(v) {
  if (!Array.isArray(v)) fail(400, "bad_teams", "Bad team list.");
  const out = /* @__PURE__ */ new Map();
  for (const t of v.slice(0, 300)) {
    if (!t || typeof t !== "object") continue;
    const sport = String(t.sport ?? ""), id = String(t.id ?? "").slice(0, 40), abbr = String(t.abbr ?? "").slice(0, 12), name = String(t.name ?? "").slice(0, 80);
    const logo = typeof t.logo === "string" && /^https:\/\/[^\s"'<>]{1,300}$/.test(t.logo) ? t.logo : null;
    if (!SPORT_RE.test(sport) || !id) continue;
    out.set(`${sport}:${id}`, { sport, id, abbr, name: name || abbr, logo });
  }
  return [...out.values()].slice(0, 200);
}
async function handle(req, env, url) {
  const p = url.pathname, M = req.method;
  const j = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  if (p === "/health") return j({ ok: true });
  if (p === "/auth/config" && M === "GET") return j({ ok: true, email: true, google: !!env.GOOGLE_CLIENT_ID, googleClientId: env.GOOGLE_CLIENT_ID || "", reset: mailReady(env) });
  if (p === "/auth/signup" && M === "POST") {
    const b = await body(req, 4096);
    const email = normEmail(b.email);
    if (!EMAIL_RE.test(email) || email.length > 254) fail(400, "bad_email", "Enter a valid email.");
    const pw = checkPassword(b.password, email);
    await limit(env, "signup-ip", ip(req), 10, 3600);
    const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : "";
    const ex = await userBy(env, "email", email);
    if (ex) fail(409, "exists", ex.pw_hash ? "That email already has an account. Sign in instead." : "That email signed up with Google. Use Continue with Google.");
    const now = Date.now(), id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO users (id, email, email_verified, name, pw_hash, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?, ?)").bind(id, email, name || null, await hashPassword(pw, iter(env)), now, now).run();
    const u2 = await userBy(env, "id", id);
    return j({ ok: true, token: await newSession(env, req, id), user: pubUser(u2) }, 201);
  }
  if (p === "/auth/login" && M === "POST") {
    const b = await body(req, 4096);
    const email = normEmail(b.email), pw = typeof b.password === "string" ? b.password.slice(0, 128) : "";
    if (!email || !pw) fail(400, "missing", "Enter your email and password.");
    await limit(env, "login-ip", ip(req), 20, 900);
    await limit(env, "login-email", email, 8, 900);
    const u2 = await userBy(env, "email", email);
    const ok = await verifyPassword(pw, u2?.pw_hash ?? DUMMY_HASH);
    if (!u2 || !ok) fail(401, "bad_login", u2 && !u2.pw_hash ? "That email signed up with Google. Use Continue with Google." : "Email or password is wrong.");
    return j({ ok: true, token: await newSession(env, req, u2.id), user: pubUser(u2) });
  }
  if (p === "/auth/google" && M === "POST") {
    if (!env.GOOGLE_CLIENT_ID) fail(503, "google_off", "Google sign in is not set up yet.");
    await limit(env, "google-ip", ip(req), 30, 900);
    const b = await body(req, 8192);
    let c;
    try {
      c = await verifyGoogleIdToken(String(b.credential ?? ""), env.GOOGLE_CLIENT_ID, env._googleKeys);
    } catch {
      return fail(401, "bad_google", "Google sign in failed. Try again.");
    }
    const email = normEmail(c.email), now = Date.now();
    let u2 = await userBy(env, "google_sub", c.sub);
    if (!u2) {
      const ex = await userBy(env, "email", email);
      if (ex) {
        await env.DB.prepare("UPDATE users SET google_sub = ?, email_verified = 1, avatar = COALESCE(avatar, ?), name = COALESCE(name, ?), updated_at = ? WHERE id = ?").bind(c.sub, c.picture ?? null, c.name ?? null, now, ex.id).run();
        u2 = await userBy(env, "id", ex.id);
      } else {
        const id = crypto.randomUUID();
        await env.DB.prepare("INSERT INTO users (id, email, email_verified, name, avatar, google_sub, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?)").bind(id, email, c.name ?? null, c.picture ?? null, c.sub, now, now).run();
        u2 = await userBy(env, "id", id);
      }
    }
    return j({ ok: true, token: await newSession(env, req, u2.id), user: pubUser(u2) });
  }
  if (p === "/auth/reset/request" && M === "POST") {
    const b = await body(req, 2048);
    const email = normEmail(b.email);
    if (!EMAIL_RE.test(email)) fail(400, "bad_email", "Enter a valid email.");
    await limit(env, "reset-ip", ip(req), 6, 3600);
    if (!mailReady(env)) return j({ ok: false, error: "reset_off", message: "Password reset by email is not set up yet." }, 503);
    if (await allow(env, "reset-email", email, 3, 3600)) {
      const u2 = await userBy(env, "email", email);
      if (u2) {
        const t = randomToken(32);
        await env.DB.prepare("INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(await sha256(t), u2.id, Date.now() + RESET_MS).run();
        const m = resetMail(`${env.APP_URL}#/more?reset=${t}`);
        await sendMail(env, email, m.subject, m.text, m.html).catch(() => false);
      }
    }
    return j({ ok: true });
  }
  if (p === "/auth/reset/confirm" && M === "POST") {
    const b = await body(req, 4096);
    await limit(env, "reset-confirm-ip", ip(req), 10, 900);
    const th = await sha256(String(b.token ?? ""));
    const r = await env.DB.prepare("SELECT * FROM reset_tokens WHERE token_hash = ?").bind(th).first();
    if (!r || r.used || r.expires_at < Date.now()) fail(400, "bad_reset", "That reset link expired. Ask for a new one.");
    const u2 = await userBy(env, "id", r.user_id);
    const pw = checkPassword(b.password, u2.email);
    await env.DB.batch([
      env.DB.prepare("UPDATE reset_tokens SET used = 1 WHERE user_id = ?").bind(u2.id),
      env.DB.prepare("UPDATE users SET pw_hash = ?, email_verified = 1, updated_at = ? WHERE id = ?").bind(await hashPassword(pw, iter(env)), Date.now(), u2.id),
      env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(u2.id)
    ]);
    return j({ ok: true, token: await newSession(env, req, u2.id), user: pubUser(await userBy(env, "id", u2.id)) });
  }
  const u = await authed(env, req);
  if (p === "/auth/me" && M === "GET") return j({ ok: true, user: pubUser(u) });
  if (p === "/auth/logout" && M === "POST") {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(u.th).run();
    return j({ ok: true });
  }
  if (p === "/auth/password" && M === "POST") {
    const b = await body(req, 4096);
    await limit(env, "pw-user", u.id, 8, 900);
    if (u.pw_hash && !await verifyPassword(String(b.current ?? "").slice(0, 128), u.pw_hash)) fail(401, "bad_login", "Current password is wrong.");
    const pw = checkPassword(b.password, u.email);
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET pw_hash = ?, updated_at = ? WHERE id = ?").bind(await hashPassword(pw, iter(env)), Date.now(), u.id),
      env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").bind(u.id, u.th)
    ]);
    return j({ ok: true, user: pubUser(await userBy(env, "id", u.id)) });
  }
  if (p === "/me/data" && M === "GET") {
    const [t, s, a] = await env.DB.batch([
      env.DB.prepare("SELECT sport, team_id AS id, abbr, name, logo FROM saved_teams WHERE user_id = ? ORDER BY created_at, sport, team_id").bind(u.id),
      env.DB.prepare("SELECT json, updated_at FROM saved_slips WHERE user_id = ?").bind(u.id),
      env.DB.prepare("SELECT json, updated_at FROM alert_prefs WHERE user_id = ?").bind(u.id)
    ]);
    const one = (r) => r.results?.[0]?.json;
    const teams = (t.results ?? []).map((x) => ({ sport: x.sport, id: x.id, abbr: x.abbr, name: x.name, ...x.logo ? { logo: x.logo } : {} }));
    return j({ ok: true, teams, slip: one(s) ? JSON.parse(one(s)) : null, alerts: one(a) ? JSON.parse(one(a)) : null });
  }
  if (p === "/me/teams" && M === "PUT") {
    await limit(env, "write-user", u.id, 240, 3600);
    const teams = cleanTeams((await body(req)).teams), now = Date.now();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM saved_teams WHERE user_id = ?").bind(u.id),
      ...teams.map((t, i) => env.DB.prepare("INSERT INTO saved_teams (user_id, sport, team_id, abbr, name, logo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(u.id, t.sport, t.id, t.abbr, t.name, t.logo, now + i))
    ]);
    return j({ ok: true, count: teams.length });
  }
  if ((p === "/me/slip" || p === "/me/alerts") && M === "PUT") {
    await limit(env, "write-user", u.id, 240, 3600);
    const b = await body(req, 65536), now = Date.now();
    const slip = p === "/me/slip";
    const v = slip ? b.slip : b.prefs;
    if (slip ? !Array.isArray(v) || v.length > 20 : !v || typeof v !== "object" || Array.isArray(v)) fail(400, "bad_data", "Bad request.");
    const s = JSON.stringify(v);
    await env.DB.prepare(`INSERT INTO ${slip ? "saved_slips" : "alert_prefs"} (user_id, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`).bind(u.id, s, now).run();
    return j({ ok: true });
  }
  if (p === "/me" && M === "DELETE") {
    const b = await body(req, 1024);
    if (b.confirm !== "DELETE") fail(400, "confirm", "Type DELETE to confirm.");
    await env.DB.batch(["saved_teams", "saved_slips", "alert_prefs", "reset_tokens", "sessions"].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(u.id)).concat(env.DB.prepare("DELETE FROM users WHERE id = ?").bind(u.id)));
    return j({ ok: true });
  }
  return fail(404, "not_found", "Not found.");
}
var index_default = {
  async fetch(req, env) {
    const url = new URL(req.url);
    const h = cors(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    let res;
    try {
      res = await handle(req, env, url);
    } catch (e) {
      const he = e instanceof HttpError ? e : null;
      if (!he) console.error("otb-auth error", e?.message);
      res = new Response(JSON.stringify({ ok: false, error: he?.code ?? "server", message: he?.message ?? "Something went wrong. Try again." }), { status: he?.status ?? 500, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
    }
    for (const [k, v] of Object.entries(h)) res.headers.set(k, v);
    return res;
  }
};
export {
  index_default as default
};
