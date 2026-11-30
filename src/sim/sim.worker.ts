/// <reference lib="webworker" />
import { simulateMany } from './engine'
import { biasHoopsSummary } from '../calibration/propBias'
import type { Game, TeamProfile } from '../types'

export interface WorkerRequest { id: number; game: Game; home: TeamProfile; away: TeamProfile; n: number; seed: number }

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { id, game, home, away, n, seed } = e.data
  const res = simulateMany(game, home, away, n, seed, done => (self as unknown as Worker).postMessage({ id, type: 'progress', done }))
  biasHoopsSummary(res.summary, game.league, home, away, game.spreadHome, { total: game.total, lineSource: game.lineSource })
  const transfer: ArrayBuffer[] = [res.home.buffer as ArrayBuffer, res.away.buffer as ArrayBuffer, res.ot.buffer as ArrayBuffer]
  for (const s of Object.values(res.players)) for (const arr of Object.values(s)) transfer.push(arr.buffer as ArrayBuffer)
  for (const arr of Object.values(res.g)) transfer.push(arr.buffer as ArrayBuffer)
  ;(self as unknown as Worker).postMessage({ id, type: 'done', res }, transfer)
}
