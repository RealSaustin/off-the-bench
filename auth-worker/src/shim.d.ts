// Minimal Workers types so this folder typechecks without @cloudflare/workers-types installed
interface D1Result<T = unknown> { results?: T[]; meta?: { changes?: number } }
interface D1PreparedStatement { bind(...v: unknown[]): D1PreparedStatement; first<T = unknown>(): Promise<T | null>; run(): Promise<D1Result>; all<T = unknown>(): Promise<D1Result<T>> }
interface D1Database { prepare(q: string): D1PreparedStatement; batch(s: D1PreparedStatement[]): Promise<D1Result[]> }
interface ExecutionContext { waitUntil(p: Promise<unknown>): void }
interface SendEmail { send(m: { from: string | { email: string; name?: string }; to: string; subject: string; html?: string; text?: string }): Promise<{ messageId?: string }> }
