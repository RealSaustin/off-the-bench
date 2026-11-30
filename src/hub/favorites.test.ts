import { beforeEach, describe, expect, it } from 'vitest'
import { favGame, favLeagues, favNeedsSportTag, gameForFav, isFav, isFavLeague, pinFavGames, replaceFavLeagues, replaceFavs, toggleFav, toggleFavLeague, type FavTeam } from './favorites'
import type { HubGame } from './espn'

class Mem { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null } setItem(k: string, v: string) { this.m.set(k, v) } removeItem(k: string) { this.m.delete(k) } clear() { this.m.clear() } }

beforeEach(() => {
  const g = globalThis as unknown as { localStorage?: unknown; window?: unknown }
  const ls = new Mem()
  g.localStorage = ls
  if (g.window && typeof g.window === 'object') (g.window as { localStorage?: unknown }).localStorage = ls
  replaceFavs([])
})

const side = (id: string, abbr: string) => ({ id, abbr, name: abbr, logo: undefined })
const game = (id: string, state: HubGame['state'], start: string, home = side('13', 'LAL'), away = side('14', 'BOS'), sport: HubGame['sport'] = 'nba'): HubGame =>
  ({ id, sport, state, start, home, away } as HubGame)

describe('isFav matches id or abbreviation', () => {
  it('finds a team saved under its ESPN id when the tile only has the abbreviation, and the other way around', () => {
    toggleFav('nba', side('13', 'LAL'))
    expect(isFav('nba', side('13', 'LAL'))).toBe(true)
    expect(isFav('nba', { id: '', abbr: 'LAL' })).toBe(true)
    expect(isFav('nba', { id: '13', abbr: '' })).toBe(true)
    expect(isFav('nba', side('14', 'BOS'))).toBe(false)
    expect(isFav('nfl', side('13', 'LAL'))).toBe(false)
    replaceFavs([])
    toggleFav('nba', { id: '', abbr: 'LAL', name: 'Lakers' })
    expect(isFav('nba', side('13', 'LAL'))).toBe(true)
  })
  it('unstar clears either key', () => {
    toggleFav('nba', side('13', 'LAL'))
    toggleFav('nba', { id: '', abbr: 'LAL', name: 'Lakers' })
    expect(isFav('nba', side('13', 'LAL'))).toBe(false)
  })
})

describe('pinFavGames', () => {
  it('puts favorite games at the front of Scores, live then upcoming then final, and leaves non-favorites out', () => {
    const lakers = side('13', 'LAL')
    const other = side('99', 'NYK')
    toggleFav('nba', lakers)
    const games = [
      game('f-other', 'post', '2026-11-28T02:00Z', other, side('1', 'MIA')),
      game('u-fav', 'pre', '2026-11-28T20:00Z', lakers, side('14', 'BOS')),
      game('l-fav', 'in', '2026-11-28T17:00Z', side('2', 'CHI'), lakers),
      game('f-fav', 'post', '2026-11-28T01:00Z', lakers, side('3', 'MIL')),
      game('u-early', 'pre', '2026-11-28T18:00Z', other, side('4', 'BKN')),
      game('u-fav-later', 'pre', '2026-11-28T23:00Z', lakers, side('5', 'PHX')),
    ]
    expect(pinFavGames(games).map(g => g.id)).toEqual(['l-fav', 'u-fav', 'u-fav-later', 'f-fav'])
    expect(games.filter(favGame).map(g => g.id).sort()).toEqual(['f-fav', 'l-fav', 'u-fav', 'u-fav-later'])
  })
})

const fav = (sport: FavTeam['sport'], id: string, abbr: string): FavTeam => ({ sport, id, abbr, name: abbr })
const NOW = Date.parse('2026-11-28T16:26:00-08:00')

describe('gameForFav', () => {
  const boisCbb = fav('cbb', '68', 'BOIS')
  const boisCfb = fav('cfb', '68', 'BOIS')
  const byuCbb = fav('cbb', '252', 'BYU')
  const byuCfb = fav('cfb', '252', 'BYU')
  const jazz = fav('nba', '26', 'UTAH')
  const utes = game('cfb-utah', 'in', '2026-11-28T23:00Z', side('254', 'UTAH'), side('1', 'OSU'), 'cfb')
  const boisFbLive = game('401860926', 'in', '2026-11-28T23:00Z', side('36', 'CSU'), side('68', 'BOIS'), 'cfb')
  const boisBbFinal = game('401929172', 'post', '2026-11-28T20:30Z', side('68', 'BOIS'), side('249', 'UNT'), 'cbb')
  const byuFbFinal = game('401860900', 'post', '2026-11-28T20:30Z', side('252', 'BYU'), side('2132', 'CIN'), 'cfb')
  const tbMon = game('nfl-tb', 'pre', '2026-12-01T01:15Z', side('27', 'TB'), side('29', 'CAR'), 'nfl')

  it('lets a CBB-only Boise favorite show the live CFB game, even when the basketball game is already final', () => {
    expect(gameForFav(boisCbb, [boisBbFinal, boisFbLive], NOW)?.id).toBe('401860926')
    expect(gameForFav(boisCfb, [boisBbFinal, boisFbLive], NOW)?.id).toBe('401860926')
  })
  it('keeps a CBB-only BYU chip at no game when only the football game is final, and still shows that final on the CFB chip', () => {
    expect(gameForFav(byuCbb, [byuFbFinal], NOW)).toBeUndefined()
    expect(gameForFav(byuCfb, [byuFbFinal], NOW)?.id).toBe('401860900')
  })
  it('does not treat the Jazz and the Utes as the same UTAH', () => {
    expect(gameForFav(jazz, [utes], NOW)).toBeUndefined()
  })
  it('still shows this sport\'s next game later in the week', () => {
    expect(gameForFav(fav('nfl', '27', 'TB'), [tbMon], NOW)?.id).toBe('nfl-tb')
  })
  it('matches a numeric favorite id to a string team id', () => {
    const odd = { ...boisCbb, id: 68 as unknown as string }
    expect(gameForFav(odd, [boisFbLive], NOW)?.id).toBe('401860926')
  })
})

describe('favNeedsSportTag', () => {
  const byuCbb = fav('cbb', '252', 'BYU')
  const byuCfb = fav('cfb', '252', 'BYU')
  const boisCbb = fav('cbb', '68', 'BOIS')
  const boisLive = game('401860926', 'in', '2026-11-28T23:00Z', side('36', 'CSU'), side('68', 'BOIS'), 'cfb')
  it('labels both BYU chips when the school is starred in CFB and CBB', () => {
    const favs = [byuCbb, byuCfb]
    expect(favNeedsSportTag(byuCbb, favs)).toBe(true)
    expect(favNeedsSportTag(byuCfb, favs)).toBe(true)
  })
  it('labels a CBB Boise chip that is showing the live football game, even when football is not starred', () => {
    expect(favNeedsSportTag(boisCbb, [boisCbb], boisLive)).toBe(true)
    expect(favNeedsSportTag(boisCbb, [boisCbb])).toBe(false)
  })
})


describe('favorite leagues', () => {
  it('defaults to every league when none are stored, and a toggle off leaves the rest', () => {
    replaceFavLeagues([])
    expect(favLeagues()).toEqual(['nba', 'cbb', 'nfl', 'cfb'])
    expect(isFavLeague('nba')).toBe(true)
    toggleFavLeague('nba')
    expect(favLeagues()).toEqual(['cbb', 'nfl', 'cfb'])
    expect(isFavLeague('nba')).toBe(false)
    toggleFavLeague('nba')
    expect(favLeagues()).toEqual(['nba', 'cbb', 'nfl', 'cfb'])
  })
})
