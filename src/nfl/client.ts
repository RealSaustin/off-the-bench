import { simulateGame } from './engine'
import { summarize, type NflSummary } from './summary'
import { biasNflSummary } from '../calibration/propBias'
import type { NflGameCtx, NflSimResult } from './types'

export interface NflRun { summary: NflSummary; raw: NflSimResult | null }
type Job = { ctx: NflGameCtx; n: number; seed: number; keepRaw: boolean; onProgress?: (done: number) => void; resolve: (r: NflRun) => void; reject: (e: unknown) => void }

/** Runs NFL sims in a small pool of Web Workers. Falls back to the main thread if workers are unavailable. */
class NflSimPool {
  private workers: { w: Worker; busy: number }[] = []
  private queue: Job[] = []
  private pending = new Map<number, Job>()
  private nextId = 1
  private size = Math.max(1, Math.min(4, (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 2) || 2))
  private failed = false

  private ensure() {
    if (this.workers.length || this.failed) return
    try {
      for (let i = 0; i < this.size; i++) {
        const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
        const slot = { w, busy: 0 }
        w.onmessage = ev => {
          const m = ev.data
          const job = this.pending.get(m.id)
          if (!job) return
          if (m.type === 'progress') job.onProgress?.(m.done)
          else { this.pending.delete(m.id); slot.busy = 0; job.resolve({ summary: m.summary, raw: m.raw }); this.pump() }
        }
        w.onerror = err => {
          const job = this.pending.get(slot.busy)
          if (job) { this.pending.delete(slot.busy); job.reject(err) }
          slot.busy = 0; this.pump()
        }
        this.workers.push(slot)
      }
    } catch { this.failed = true }
  }
  run(ctx: NflGameCtx, n: number, seed: number, keepRaw: boolean, onProgress?: (d: number) => void): Promise<NflRun> {
    return new Promise((resolve, reject) => {
      this.ensure()
      if (this.failed) {
        try { const raw = simulateGame(ctx, n, seed, onProgress); resolve({ summary: biasNflSummary(summarize(raw, ctx.home, ctx.away), ctx.spreadHome, { sport: ctx.sport, total: ctx.total }), raw: keepRaw ? raw : null }) } catch (e) { reject(e) }
        return
      }
      this.queue.push({ ctx, n, seed, keepRaw, onProgress, resolve, reject })
      this.pump()
    })
  }
  private pump() {
    for (const slot of this.workers) {
      if (slot.busy || !this.queue.length) continue
      const job = this.queue.shift()!
      const id = this.nextId++
      slot.busy = id
      this.pending.set(id, job)
      slot.w.postMessage({ id, ctx: job.ctx, n: job.n, seed: job.seed, keepRaw: job.keepRaw })
    }
  }
}
export const nflPool = new NflSimPool()
export const NFL_SIMS = 10000
