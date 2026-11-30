import path from 'node:path'
import { RAW } from './load'
import { readCsv } from './csv'

export interface PInfo { gsis: string; name: string; pos: string; espn: string; team: string; jersey: number; last: number }
export async function loadPlayers(): Promise<Map<string, PInfo>> {
  const m = new Map<string, PInfo>()
  await readCsv(path.join(RAW, 'players.csv'), [], get => {
    const pos = get('position')
    const gsis = get('gsis_id')
    if (!gsis) return
    m.set(gsis, { gsis, name: get('display_name'), pos: pos === 'FB' ? 'RB' : pos, espn: get('espn_id'), team: get('latest_team'), jersey: Number(get('jersey_number')) || 0, last: Number(get('last_season')) || 0 })
  })
  return m
}
