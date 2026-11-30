import type { Game, TeamProfile } from '../types'
import { simulateMany, type SimResult } from './engine'
import { biasHoopsSummary } from '../calibration/propBias'

type Job = { game: Game; home: TeamProfile; away: TeamProfile; n: number; seed: number; onProgress?: (done: number) => void; resolve: (r: SimResult) => void; reject: (e: unknown) => void }

/** Runs sims in a small pool of Web Workers. Falls back to the main thread if workers are unavailable. */
class SimPool {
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
        const w = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' })
        const slot = { w, busy: 0 }
        w.onmessage = ev => {
          const m = ev.data
          const job = this.pending.get(m.id)
          if (!job) return
          if (m.type === 'progress') job.onProgress?.(m.done)
          else { this.pending.delete(m.id); slot.busy = 0; job.resolve(m.res as SimResult); this.pump() }
        }
        w.onerror = err => {
          const id = slot.busy
          const job = this.pending.get(id)
          if (job) { this.pending.delete(id); job.reject(err) }
          slot.busy = 0; this.pump()
        }
        this.workers.push(slot)
      }
    } catch { this.failed = true }
  }
  run(game: Game, home: TeamProfile, away: TeamProfile, n: number, seed: number, onProgress?: (d: number) => void): Promise<SimResult> {
    return new Promise((resolve, reject) => {
      this.ensure()
      if (this.failed) { const r = simulateMany(game, home, away, n, seed, onProgress); biasHoopsSummary(r.summary, game.league, home, away, game.spreadHome, { total: game.total, lineSource: game.lineSource }); resolve(r); return }
      this.queue.push({ game, home, away, n, seed, onProgress, resolve, reject })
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
      slot.w.postMessage({ id, game: job.game, home: job.home, away: job.away, n: job.n, seed: job.seed })
    }
  }
}
export const simPool = new SimPool()
