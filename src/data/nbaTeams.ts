import { isCbb } from '../league'
/** The 30 NBA teams with ESPN ids and abbreviations, keyed by the display name The Odds API uses. */
export interface NbaTeamInfo { espnId: string; abbr: string; name: string; city: string; nick: string; color: string; conf?: string }

const T: [string, string, string, string, string, string][] = [
  ['1', 'ATL', 'Atlanta', 'Hawks', '#e03a3e', 'Atlanta Hawks'],
  ['2', 'BOS', 'Boston', 'Celtics', '#007a33', 'Boston Celtics'],
  ['17', 'BKN', 'Brooklyn', 'Nets', '#444444', 'Brooklyn Nets'],
  ['30', 'CHA', 'Charlotte', 'Hornets', '#1d8fb3', 'Charlotte Hornets'],
  ['4', 'CHI', 'Chicago', 'Bulls', '#ce1141', 'Chicago Bulls'],
  ['5', 'CLE', 'Cleveland', 'Cavaliers', '#860038', 'Cleveland Cavaliers'],
  ['6', 'DAL', 'Dallas', 'Mavericks', '#0064b1', 'Dallas Mavericks'],
  ['7', 'DEN', 'Denver', 'Nuggets', '#fec524', 'Denver Nuggets'],
  ['8', 'DET', 'Detroit', 'Pistons', '#c8102e', 'Detroit Pistons'],
  ['9', 'GS', 'Golden State', 'Warriors', '#1d428a', 'Golden State Warriors'],
  ['10', 'HOU', 'Houston', 'Rockets', '#ce1141', 'Houston Rockets'],
  ['11', 'IND', 'Indiana', 'Pacers', '#fdbb30', 'Indiana Pacers'],
  ['12', 'LAC', 'LA', 'Clippers', '#c8102e', 'Los Angeles Clippers'],
  ['13', 'LAL', 'Los Angeles', 'Lakers', '#552583', 'Los Angeles Lakers'],
  ['29', 'MEM', 'Memphis', 'Grizzlies', '#5d76a9', 'Memphis Grizzlies'],
  ['14', 'MIA', 'Miami', 'Heat', '#98002e', 'Miami Heat'],
  ['15', 'MIL', 'Milwaukee', 'Bucks', '#00471b', 'Milwaukee Bucks'],
  ['16', 'MIN', 'Minnesota', 'Timberwolves', '#236192', 'Minnesota Timberwolves'],
  ['3', 'NO', 'New Orleans', 'Pelicans', '#0c2340', 'New Orleans Pelicans'],
  ['18', 'NY', 'New York', 'Knicks', '#f58426', 'New York Knicks'],
  ['25', 'OKC', 'Oklahoma City', 'Thunder', '#007ac1', 'Oklahoma City Thunder'],
  ['19', 'ORL', 'Orlando', 'Magic', '#0077c0', 'Orlando Magic'],
  ['20', 'PHI', 'Philadelphia', '76ers', '#006bb6', 'Philadelphia 76ers'],
  ['21', 'PHX', 'Phoenix', 'Suns', '#e56020', 'Phoenix Suns'],
  ['22', 'POR', 'Portland', 'Trail Blazers', '#e03a3e', 'Portland Trail Blazers'],
  ['23', 'SAC', 'Sacramento', 'Kings', '#5a2d81', 'Sacramento Kings'],
  ['24', 'SA', 'San Antonio', 'Spurs', '#8a8d8f', 'San Antonio Spurs'],
  ['28', 'TOR', 'Toronto', 'Raptors', '#ce1141', 'Toronto Raptors'],
  ['26', 'UTAH', 'Utah', 'Jazz', '#4e008e', 'Utah Jazz'],
  ['27', 'WSH', 'Washington', 'Wizards', '#e31837', 'Washington Wizards'],
]

export const NBA_TEAMS: NbaTeamInfo[] = T.map(([espnId, abbr, city, nick, color, name]) => ({ espnId, abbr, city, nick, color, name }))

/** College teams are not a fixed list: the data build reads them from ESPN and the browser registers them from the slate file. */
const CBB = { list: [] as NbaTeamInfo[], byAbbr: new Map<string, NbaTeamInfo>(), byId: new Map<string, NbaTeamInfo>() }
export function registerCbbTeams(list: NbaTeamInfo[]) {
  for (const t of list) { if (CBB.byId.has(t.espnId)) continue; CBB.list.push(t); CBB.byId.set(t.espnId, t); CBB.byAbbr.set(t.abbr.toUpperCase(), t) }
}
/** The teams of the league on screen, for pickers */
export const leagueTeams = (): NbaTeamInfo[] => (isCbb() ? [...CBB.list].sort((a, b) => a.abbr.localeCompare(b.abbr)) : NBA_TEAMS)

/** ESPN uses GS, NO, NY, SA, WSH. Other feeds use GSW, NOP, NYK, SAS, WAS. Accept any of them. */
const ABBR_ALIAS: Record<string, string> = { GSW: 'GS', NOP: 'NO', NYK: 'NY', SAS: 'SA', WAS: 'WSH', UTA: 'UTAH', PHO: 'PHX', BRK: 'BKN', CHO: 'CHA' }

export function teamByName(name: string): NbaTeamInfo | undefined {
  if (isCbb()) { const n = name.trim().toLowerCase(); return CBB.list.find(t => t.name.toLowerCase() === n) }
  const n = name.trim().toLowerCase()
  const exact = NBA_TEAMS.find(t => t.name.toLowerCase() === n)
  if (exact) return exact
  if (n === 'la clippers') return NBA_TEAMS.find(t => t.abbr === 'LAC')
  return NBA_TEAMS.find(t => n.endsWith(t.nick.toLowerCase()))
}

export function teamByAbbr(abbr: string): NbaTeamInfo | undefined {
  const a = abbr.toUpperCase()
  if (isCbb()) return CBB.byAbbr.get(a)
  const k = ABBR_ALIAS[a] ?? a
  return NBA_TEAMS.find(t => t.abbr === k)
}

export function teamById(id: string): NbaTeamInfo | undefined {
  if (isCbb()) return CBB.byId.get(id)
  return NBA_TEAMS.find(t => t.espnId === id)
}

/** Registered college teams only. Never returns an NBA team, even when the hoops league flag is NBA. */
export function cbbTeamByAbbr(abbr: string): NbaTeamInfo | undefined {
  return CBB.byAbbr.get(abbr.toUpperCase())
}
export function cbbTeamById(id: string): NbaTeamInfo | undefined {
  return CBB.byId.get(id)
}
