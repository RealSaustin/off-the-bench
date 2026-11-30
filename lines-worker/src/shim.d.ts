// Minimal Workers types so this folder typechecks without @cloudflare/workers-types installed
interface D1Result<T = unknown> { results?: T[] }
interface D1PreparedStatement { bind(...v: unknown[]): D1PreparedStatement; first<T = unknown>(): Promise<T | null>; all<T = unknown>(): Promise<D1Result<T>>; run(): Promise<D1Result> }
interface D1Database { prepare(q: string): D1PreparedStatement }
interface ExecutionContext { waitUntil(p: Promise<unknown>): void }
interface CacheStorage { default: Cache }
