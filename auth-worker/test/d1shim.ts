// A tiny D1 stand in over node:sqlite so the Worker can be tested end to end on the box
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'

export function memoryD1(schemaPath: string): D1Database {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON;')
  db.exec(readFileSync(schemaPath, 'utf8'))
  const stmt = (q: string, args: unknown[] = []): D1PreparedStatement => ({
    bind: (...v: unknown[]) => stmt(q, v),
    first: async <T>() => (db.prepare(q).get(...(args as any[])) as T) ?? null,
    all: async <T>() => ({ results: db.prepare(q).all(...(args as any[])) as T[] }),
    run: async () => {
      const s = db.prepare(q)
      if (/RETURNING/i.test(q)) return { results: s.all(...(args as any[])) }
      const r = s.run(...(args as any[])); return { results: [], meta: { changes: Number(r.changes) } }
    },
  })
  return {
    prepare: (q: string) => stmt(q),
    batch: async (list: D1PreparedStatement[]) => {
      db.exec('BEGIN')
      try { const out = []; for (const s of list) out.push(await (s as any).all()); db.exec('COMMIT'); return out } catch (e) { db.exec('ROLLBACK'); throw e }
    },
  }
}
