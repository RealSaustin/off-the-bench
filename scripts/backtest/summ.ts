// Usage: tsx scripts/backtest/summ.ts <tag> [splitYmd|season]   prints metrics for the tag, per season, and (if a split date is given) before/after the split
import fs from 'node:fs'
import { aggregate, brief } from './aggregate'
const tag = process.argv[2], split = process.argv[3]
const files = fs.readdirSync('.cache/backtest').filter(f => f.startsWith(`out-${tag}-`))
const all = files.flatMap(f => JSON.parse(fs.readFileSync('.cache/backtest/' + f, 'utf8')).recs)
const sims = JSON.parse(fs.readFileSync('.cache/backtest/' + files[0], 'utf8')).meta.n
const ymd = (r: any) => r.date.slice(0, 10).replace(/-/g, '')
const parts: [string, any[]][] = [['ALL', all]]
for (const s of [2025, 2026, 2027]) { const rs = all.filter(r => r.season === s); if (rs.length) parts.push([`season ${s}`, rs]) }
if (split && split.length === 8) parts.push([`2026 <${split}`, all.filter(r => r.season === 2026 && ymd(r) < split)], [`2026 >=${split}`, all.filter(r => r.season === 2026 && ymd(r) >= split)])
const only = process.argv[4]
for (const [name, rs] of parts) if (!only || name.includes(only)) console.log(`--- ${name}\n` + brief(aggregate(rs, sims)))
