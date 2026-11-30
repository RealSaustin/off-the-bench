import fs from 'node:fs'
import zlib from 'node:zlib'
import readline from 'node:readline'

/** Splits one CSV line, honoring double quotes. Fast path when the line has no quotes. */
export function splitCsv(line: string): string[] {
  if (line.indexOf('"') < 0) return line.split(',')
  const out: string[] = []
  let cur = '', q = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += ch }
    else if (ch === '"') q = true
    else if (ch === ',') { out.push(cur); cur = '' }
    else cur += ch
  }
  out.push(cur)
  return out
}

/** Streams a (gzipped or plain) CSV file, calling `row` with a name to value lookup of only the wanted columns. Quoted newlines do not occur in nflverse files we read. */
export async function readCsv(file: string, wanted: string[], row: (get: (name: string) => string) => void): Promise<number> {
  const raw = fs.createReadStream(file)
  const input = file.endsWith('.gz') ? raw.pipe(zlib.createGunzip()) : raw
  const rl = readline.createInterface({ input, crlfDelay: Infinity })
  let header: Map<string, number> | null = null, idx: number[] = [], n = 0
  let cells: string[] = []
  const get = (name: string) => { const k = header!.get(name); return k === undefined ? '' : cells[k] ?? '' }
  void idx
  for await (const line of rl) {
    if (!header) { header = new Map(splitCsv(line).map((h, i) => [h, i])); continue }
    if (!line) continue
    cells = splitCsv(line)
    row(get); n++
  }
  return n
}
export const num = (s: string): number => (s === '' || s === 'NA' ? NaN : Number(s))
