/// <reference lib="webworker" />
import { simulateGame } from './engine'
import { summarize } from './summary'
import { biasNflSummary } from '../calibration/propBias'
import type { NflGameCtx, NflSimResult } from './types'
import type { NflSummary } from './summary'
import type { Pmf } from '../sim/pmf'

export interface NflWorkerRequest { id: number; ctx: NflGameCtx; n: number; seed: number; keepRaw: boolean }

const pmfBuffers = (s: NflSummary): ArrayBuffer[] => {
  const out: ArrayBuffer[] = []
  const add = (p: Pmf) => out.push(p.c.buffer as ArrayBuffer)
  for (const r of [s.home, s.away, s.total, s.margin]) for (const p of Object.values(r)) add(p)
  add(s.tdTotal)
  for (const pair of Object.values(s.team)) for (const p of pair) add(p)
  for (const pl of s.players) for (const p of Object.values(pl.stats)) if (p) add(p)
  return out
}
const rawBuffers = (r: NflSimResult): ArrayBuffer[] => {
  const out: ArrayBuffer[] = [r.teamOf.buffer, r.home.buffer, r.away.buffer, r.ot.buffer, r.firstTeam.buffer, r.firstType.buffer, r.lastTeam.buffer, r.firstTd.buffer, r.lastTd.buffer, r.firstTdTeam.buffer] as ArrayBuffer[]
  for (const p of r.per) out.push(p.buffer as ArrayBuffer)
  for (const row of r.stat) for (const a of row) if (a) out.push(a.buffer as ArrayBuffer)
  for (const a of Object.values(r.g)) out.push(a.buffer as ArrayBuffer)
  return out
}

self.onmessage = (e: MessageEvent<NflWorkerRequest>) => {
  const { id, ctx, n, seed, keepRaw } = e.data
  const w = self as unknown as Worker
  const raw = simulateGame(ctx, n, seed, done => w.postMessage({ id, type: 'progress', done }))
  const summary = biasNflSummary(summarize(raw, ctx.home, ctx.away), ctx.spreadHome, { sport: ctx.sport, total: ctx.total })
  const transfer = pmfBuffers(summary)
  if (keepRaw) w.postMessage({ id, type: 'done', summary, raw }, [...transfer, ...rawBuffers(raw)])
  else w.postMessage({ id, type: 'done', summary, raw: null }, transfer)
}
