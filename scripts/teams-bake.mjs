// Bakes the bundled team lists the favorites picker falls back on (NBA 30, NFL 32, men's D1, FBS plus FCS). node scripts/teams-bake.mjs
// ESPN's /teams endpoint sends no CORS header, so browsers cannot call it; it is fine from Node here.
import { writeFileSync } from 'node:fs'
const SITE = 'https://site.api.espn.com/apis/site/v2/sports'
const PATH = { nba: 'basketball/nba', nfl: 'football/nfl', cbb: 'basketball/mens-college-basketball', cfb: 'football/college-football', nhl: 'hockey/nhl' }
const out = {}
for (const [s, p] of Object.entries(PATH)) {
  if (s === 'cfb') {
    // /teams ignores the division groups for football, so FBS (group 80) and FCS (group 81) come from the conference standings
    const ts = []; const walk = g => { for (const e of g?.standings?.entries ?? []) ts.push(e.team); for (const c of g?.children ?? []) walk(c) }
    for (const g of [80, 81]) walk(await (await fetch(`https://site.web.api.espn.com/apis/v2/sports/${p}/standings?group=${g}`)).json())
    out[s] = [...new Map(ts.filter(t => t?.id).map(t => [String(t.id), t])).values()].map(t => ({ id: String(t.id), abbr: t.abbreviation ?? '', name: t.displayName ?? '', short: t.shortDisplayName ?? '', logo: t.logos?.[0]?.href })).sort((a, b) => a.name.localeCompare(b.name))
    console.log(s, out[s].length); continue
  }
  const j = await (await fetch(`${SITE}/${p}/teams?limit=500${s === 'cbb' ? '&groups=50' : s === 'cfb' ? '&groups=80' : ''}`)).json()
  out[s] = (j?.sports?.[0]?.leagues?.[0]?.teams ?? []).map(x => x.team).filter(t => t?.id).map(t => ({ id: String(t.id), abbr: t.abbreviation ?? '', name: t.displayName ?? '', short: t.shortDisplayName ?? '', logo: t.logos?.[0]?.href }))
    .sort((a, b) => a.name.localeCompare(b.name))
  console.log(s, out[s].length)
}
if (out.nhl.length < 32 || out.nba.length < 30 || out.nfl.length < 32 || out.cbb.length < 300 || out.cfb.length < 230 || out.cfb.length > 290) throw new Error('team list looks short, not writing')
writeFileSync('src/hub/teams.json', JSON.stringify({ at: new Date().toISOString(), ...out }))
