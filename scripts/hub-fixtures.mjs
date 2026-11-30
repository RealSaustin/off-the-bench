// Trims saved ESPN responses (scripts/fixtures/hub, curled from the box) into small test fixtures in src/hub/__fixtures__.
import { readFileSync, writeFileSync } from 'node:fs'
const src = f => JSON.parse(readFileSync(`scripts/fixtures/hub/${f}`, 'utf8'))
const strip = o => JSON.parse(JSON.stringify(o, (k, v) => (['links', 'teamParticipants', 'participants', '$ref', 'geoBroadcasts', 'highlights', 'headlines', 'calendar', 'venue', 'leagues', 'notes', 'uid', 'guid'].includes(k) ? undefined : v)))
const out = (f, o) => { writeFileSync(`src/hub/__fixtures__/${f}`, JSON.stringify(o)); console.log(f, JSON.stringify(o).length) }
for (const s of ['nba', 'nfl']) {
  const sb = src(`${s}-sb.json`)
  // keep logos as the single `logo` field ESPN also sends
  out(`${s}-scoreboard.json`, strip({ events: sb.events.slice(0, 4) }))
  const sum = src(`${s}-sum.json`)
  const keep = { header: sum.header, boxscore: sum.boxscore, leaders: sum.leaders, winprobability: sum.winprobability, plays: sum.plays, drives: sum.drives, scoringPlays: sum.scoringPlays }
  out(`${s}-summary.json`, strip(keep))
}
const n = src('news-nba.json'); out('nba-news.json', { articles: n.articles.slice(0, 4).map(a => ({ ...a, categories: undefined })) })
