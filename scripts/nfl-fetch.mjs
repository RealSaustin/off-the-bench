/**
 * Download the free nflverse files the NFL model is built from into data/nfl/raw (git-ignored, never copied into the site build).
 * Run: npm run data:nfl-fetch [-- --current]   (--current refreshes only the live season files)
 * License: nflverse data is CC BY 4.0. Credit nflverse. https://github.com/nflverse/nflverse-data
 * Participation (coverage, man/zone, pass rushers) is published per season under the `pbp_participation` release tag. A season's file appears after that season ends, so the current season has none.
 */
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const RAW = path.resolve('data/nfl/raw')
const REL = 'https://github.com/nflverse/nflverse-data/releases/download'
const CURRENT = new Date().getFullYear()
const SEASONS = [2023, 2024, 2025, 2026]
const onlyCurrent = process.argv.includes('--current')

const files = [
  ...SEASONS.map(s => ({ url: `${REL}/pbp/play_by_play_${s}.csv.gz`, out: `pbp_${s}.csv.gz`, season: s })),
  ...SEASONS.map(s => ({ url: `${REL}/pbp_participation/pbp_participation_${s}.csv`, out: `part_${s}.csv`, season: s, optional: true })),
  { url: 'https://github.com/nflverse/nfldata/raw/master/data/games.csv', out: 'sched_games.csv', season: CURRENT },
  { url: 'https://github.com/nflverse/nfldata/raw/master/data/games.csv', out: 'games.csv', season: CURRENT },
  { url: `${REL}/players/players.csv`, out: 'players.csv', season: CURRENT },
]

fs.mkdirSync(RAW, { recursive: true })
for (const f of files) {
  if (onlyCurrent && f.season < CURRENT) continue
  const dest = path.join(RAW, f.out)
  if (!onlyCurrent && fs.existsSync(dest) && f.season < CURRENT) { console.log('have', f.out); continue }
  const res = await fetch(f.url, { redirect: 'follow', headers: { 'user-agent': 'off-the-bench data build (nflverse, CC BY 4.0)' } })
  if (!res.ok) {
    if (f.optional && res.status === 404) { console.log('not published yet', f.out); continue }
    throw new Error(`${f.url}: ${res.status}`)
  }
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest + '.part'))
  fs.renameSync(dest + '.part', dest)
  console.log('wrote', f.out, Math.round(fs.statSync(dest).size / 1e6) + ' MB')
}
