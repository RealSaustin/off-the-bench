// End to end against the deployed Worker. Creates a throwaway account, exercises the API, then deletes it.
const API = process.env.AUTH_API || 'https://otb-auth.offthebench.workers.dev'
const O = 'https://lilac-cipher-r42e.here.now'
const email = `e2e-${Date.now()}@example.com`, pw = 'e2e-Password-1'
const call = async (m, p, b, t) => { const t0 = Date.now(); const r = await fetch(API + p, { method: m, headers: { Origin: O, ...(b ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: b ? JSON.stringify(b) : undefined }); const j = await r.json().catch(() => ({})); return { s: r.status, j, ms: Date.now() - t0, cors: r.headers.get('access-control-allow-origin') } }
const out = []
const log = (n, r, ok) => { out.push({ step: n, status: r.s, ms: r.ms, ok }); if (!ok) process.exitCode = 1 }
let r = await call('GET', '/health'); log('health', r, r.s === 200)
r = await call('GET', '/auth/config'); log('config', r, r.s === 200 && r.j.email === true && r.cors === O); out.at(-1).config = { google: r.j.google, reset: r.j.reset }
r = await call('POST', '/auth/signup', { email, password: pw, name: 'E2E' }); log('signup', r, r.s === 201 && !!r.j.token); const t1 = r.j.token
r = await call('POST', '/auth/login', { email, password: 'wrong-pass-1' }); log('login wrong', r, r.s === 401)
r = await call('POST', '/auth/login', { email, password: pw }); log('login', r, r.s === 200 && !!r.j.token); const t2 = r.j.token
r = await call('GET', '/auth/me', null, t2); log('me', r, r.s === 200 && r.j.user.email === email)
r = await call('PUT', '/me/teams', { teams: [{ sport: 'nba', id: '13', abbr: 'LAL', name: 'Los Angeles Lakers' }, { sport: 'cfb', id: '333', abbr: 'ALA', name: 'Alabama Crimson Tide' }] }, t2); log('put teams', r, r.s === 200 && r.j.count === 2)
r = await call('PUT', '/me/slip', { slip: [{ k: 'nba|1|2|pts|over', line: 24.5 }] }, t2); log('put slip', r, r.s === 200)
r = await call('PUT', '/me/alerts', { prefs: { alerts: { start: true } } }, t2); log('put alerts', r, r.s === 200)
r = await call('GET', '/me/data', null, t1); log('data from other session', r, r.s === 200 && r.j.teams.length === 2 && r.j.slip.length === 1 && r.j.alerts.alerts.start === true)
r = await call('POST', '/auth/google', { credential: 'x.y.z' }); log('google (off until client id)', r, r.s === 503 || r.s === 401)
r = await call('POST', '/auth/logout', {}, t2); log('logout', r, r.s === 200)
r = await call('GET', '/auth/me', null, t2); log('me after logout', r, r.s === 401)
r = await call('DELETE', '/me', { confirm: 'DELETE' }, t1); log('delete account', r, r.s === 200)
r = await call('POST', '/auth/login', { email, password: pw }); log('login after delete', r, r.s === 401)
console.log(JSON.stringify(out, null, 1))
