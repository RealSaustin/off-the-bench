/**
 * Game-day weather for football only.
 * Live outdoor games use Open-Meteo current conditions (refreshed about every 5 minutes).
 * Upcoming outdoor games use the Open-Meteo hourly forecast at kickoff, and fall back to ESPN if that fails.
 * Finals keep ESPN first, with Open-Meteo only when ESPN left a blank. Indoor venues and basketball never get outdoor weather.
 * Nothing here is invented, and none of it changes model projections.
 */

export type WxIcon = 'sun' | 'moon' | 'partly' | 'cloud' | 'rain' | 'snow' | 'wind' | 'fog' | 'indoor'
export type WxEffect = 'sun' | 'rain' | 'snow' | 'none'
export type WxSource = 'espn' | 'open-meteo' | 'slate'
export type WxKind = 'live' | 'kickoff'

export interface GameWeather {
  label: string
  icon: WxIcon
  effect: WxEffect
  indoor: boolean
  source: WxSource
  kind?: WxKind
  temp?: number
  wind?: number
  precip?: number
}

export const INDOORS: GameWeather = { label: 'Indoors', icon: 'indoor', effect: 'none', indoor: true, source: 'espn' }

export interface ConditionInput {
  conditionId?: unknown
  displayValue?: unknown
  text?: unknown
  wmo?: number
  isNight?: boolean
}

/** AccuWeather ids ESPN uses on conditionId when it sends a number */
const ACCU: Record<number, { icon: WxIcon; label: string; effect: WxEffect; night?: boolean }> = {
  1: { icon: 'sun', label: 'Sunny', effect: 'sun' },
  2: { icon: 'sun', label: 'Mostly sunny', effect: 'sun' },
  3: { icon: 'partly', label: 'Partly sunny', effect: 'none' },
  4: { icon: 'partly', label: 'Intermittent clouds', effect: 'none' },
  5: { icon: 'partly', label: 'Hazy sunshine', effect: 'none' },
  6: { icon: 'cloud', label: 'Mostly cloudy', effect: 'none' },
  7: { icon: 'cloud', label: 'Cloudy', effect: 'none' },
  8: { icon: 'cloud', label: 'Overcast', effect: 'none' },
  11: { icon: 'fog', label: 'Fog', effect: 'none' },
  12: { icon: 'rain', label: 'Showers', effect: 'rain' },
  13: { icon: 'rain', label: 'Mostly cloudy with showers', effect: 'rain' },
  14: { icon: 'rain', label: 'Partly sunny with showers', effect: 'rain' },
  15: { icon: 'rain', label: 'Thunderstorms', effect: 'rain' },
  16: { icon: 'rain', label: 'Mostly cloudy with thunderstorms', effect: 'rain' },
  17: { icon: 'rain', label: 'Partly sunny with thunderstorms', effect: 'rain' },
  18: { icon: 'rain', label: 'Rain', effect: 'rain' },
  19: { icon: 'snow', label: 'Flurries', effect: 'snow' },
  20: { icon: 'snow', label: 'Mostly cloudy with flurries', effect: 'snow' },
  21: { icon: 'snow', label: 'Partly sunny with flurries', effect: 'snow' },
  22: { icon: 'snow', label: 'Snow', effect: 'snow' },
  23: { icon: 'snow', label: 'Mostly cloudy with snow', effect: 'snow' },
  24: { icon: 'rain', label: 'Ice', effect: 'rain' },
  25: { icon: 'snow', label: 'Sleet', effect: 'snow' },
  26: { icon: 'rain', label: 'Freezing rain', effect: 'rain' },
  29: { icon: 'snow', label: 'Rain and snow', effect: 'snow' },
  32: { icon: 'wind', label: 'Windy', effect: 'none' },
  33: { icon: 'moon', label: 'Clear', effect: 'none', night: true },
  34: { icon: 'moon', label: 'Mostly clear', effect: 'none', night: true },
  35: { icon: 'partly', label: 'Partly cloudy', effect: 'none', night: true },
  36: { icon: 'partly', label: 'Intermittent clouds', effect: 'none', night: true },
  37: { icon: 'partly', label: 'Hazy moonlight', effect: 'none', night: true },
  38: { icon: 'cloud', label: 'Mostly cloudy', effect: 'none', night: true },
  39: { icon: 'rain', label: 'Partly cloudy with showers', effect: 'rain', night: true },
  40: { icon: 'rain', label: 'Mostly cloudy with showers', effect: 'rain', night: true },
  41: { icon: 'rain', label: 'Partly cloudy with thunderstorms', effect: 'rain', night: true },
  42: { icon: 'rain', label: 'Mostly cloudy with thunderstorms', effect: 'rain', night: true },
  43: { icon: 'snow', label: 'Mostly cloudy with flurries', effect: 'snow', night: true },
  44: { icon: 'snow', label: 'Mostly cloudy with snow', effect: 'snow', night: true },
}

/** Open-Meteo WMO weather codes */
const WMO: Record<number, { icon: WxIcon; label: string; effect: WxEffect }> = {
  0: { icon: 'sun', label: 'Clear', effect: 'sun' },
  1: { icon: 'sun', label: 'Mostly clear', effect: 'sun' },
  2: { icon: 'partly', label: 'Partly cloudy', effect: 'none' },
  3: { icon: 'cloud', label: 'Cloudy', effect: 'none' },
  45: { icon: 'fog', label: 'Fog', effect: 'none' },
  48: { icon: 'fog', label: 'Fog', effect: 'none' },
  51: { icon: 'rain', label: 'Drizzle', effect: 'rain' },
  52: { icon: 'rain', label: 'Drizzle', effect: 'rain' },
  53: { icon: 'rain', label: 'Drizzle', effect: 'rain' },
  54: { icon: 'rain', label: 'Drizzle', effect: 'rain' },
  55: { icon: 'rain', label: 'Drizzle', effect: 'rain' },
  56: { icon: 'rain', label: 'Freezing drizzle', effect: 'rain' },
  57: { icon: 'rain', label: 'Freezing drizzle', effect: 'rain' },
  61: { icon: 'rain', label: 'Rain', effect: 'rain' },
  63: { icon: 'rain', label: 'Rain', effect: 'rain' },
  65: { icon: 'rain', label: 'Rain', effect: 'rain' },
  66: { icon: 'rain', label: 'Freezing rain', effect: 'rain' },
  67: { icon: 'rain', label: 'Freezing rain', effect: 'rain' },
  71: { icon: 'snow', label: 'Snow', effect: 'snow' },
  73: { icon: 'snow', label: 'Snow', effect: 'snow' },
  75: { icon: 'snow', label: 'Snow', effect: 'snow' },
  77: { icon: 'snow', label: 'Snow', effect: 'snow' },
  80: { icon: 'rain', label: 'Showers', effect: 'rain' },
  81: { icon: 'rain', label: 'Showers', effect: 'rain' },
  82: { icon: 'rain', label: 'Showers', effect: 'rain' },
  85: { icon: 'snow', label: 'Snow showers', effect: 'snow' },
  86: { icon: 'snow', label: 'Snow showers', effect: 'snow' },
  95: { icon: 'rain', label: 'Thunderstorms', effect: 'rain' },
  96: { icon: 'rain', label: 'Thunderstorms', effect: 'rain' },
  99: { icon: 'rain', label: 'Thunderstorms', effect: 'rain' },
}

const asText = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const asNum = (v: unknown): number | undefined => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() && !Number.isNaN(Number(v))) return Number(v)
  return undefined
}
/** ESPN sometimes puts a wind number in displayValue; that is not a condition label */
const conditionText = (v: unknown): string => {
  const t = asText(v)
  if (!t || /^\d+(\.\d+)?$/.test(t)) return ''
  return t
}

/** Title case a short condition phrase, keeping existing mixed-case ESPN labels */
export function tidyLabel(raw: string): string {
  const t = raw.replace(/\s+/g, ' ').trim()
  if (!t) return ''
  // ESPN already sends readable phrases like "Light rain" or "Mostly cloudy w/ showers"
  if (/[a-z]/.test(t) && /[A-Z]/.test(t)) return t
  return t.replace(/\b([a-z])/g, ch => ch.toUpperCase()).replace(/\bW\/\b/g, 'w/')
}

export function lookFromText(text: string, isNight = false): { icon: WxIcon; label: string; effect: WxEffect } | null {
  const s = text.trim()
  if (!s) return null
  const k = s.toLowerCase()
  const label = tidyLabel(s)
  const hit = (icon: WxIcon, effect: WxEffect, nightIcon?: WxIcon) => ({ icon: isNight && nightIcon ? nightIcon : icon, label, effect })
  if (/\b(thunder|t-storms?|storms?)\b/.test(k) || /\b(rain|showers?|drizzle|pour)\b/.test(k)) return hit('rain', 'rain')
  if (/\b(snow|flurries|flurry|sleet|blizzard|wintry)\b/.test(k)) return hit('snow', 'snow')
  if (/\b(fog|mist)\b/.test(k)) return hit('fog', 'none')
  if (/\b(haze|hazy)\b/.test(k) && !/sunshine|moon/.test(k)) return hit('fog', 'none')
  if (/\b(windy|breezy|gale)\b/.test(k)) return hit('wind', 'none')
  if (/\b(overcast|dreary|cloud)\b/.test(k) && !/partly|intermittent|mostly sunny|mostly clear/.test(k)) return hit('cloud', 'none')
  if (/\b(partly|intermittent|mostly sunny|mostly clear)\b/.test(k)) return hit('partly', 'none')
  if (/\b(sunny|sunshine|clear|fair)\b/.test(k)) return hit('sun', isNight ? 'none' : 'sun', 'moon')
  if (/\bhazy (sunshine|moonlight)\b/.test(k)) return hit('partly', 'none')
  return { icon: 'cloud', label, effect: 'none' }
}

/** Map a condition code or phrase to an icon, a short label, and a field effect. Null when there is nothing to show. */
export function conditionLook(input: ConditionInput): { icon: WxIcon; label: string; effect: WxEffect } | null {
  const id = asNum(input.conditionId)
  if (id != null && ACCU[id]) {
    const a = ACCU[id]
    const night = input.isNight ?? a.night ?? false
    const icon = night && a.icon === 'sun' ? 'moon' : a.icon
    const effect = night && a.effect === 'sun' ? 'none' : a.effect
    return { icon, label: a.label, effect }
  }
  if (input.wmo != null && WMO[input.wmo]) {
    const a = WMO[input.wmo]
    const night = input.isNight === true
    const icon = night && a.icon === 'sun' ? 'moon' : a.icon
    const effect = night && a.effect === 'sun' ? 'none' : a.effect
    return { icon, label: a.label, effect }
  }
  if (input.wmo != null && input.wmo >= 51 && input.wmo <= 57) {
    return { icon: 'rain', label: input.wmo >= 56 ? 'Freezing drizzle' : 'Drizzle', effect: 'rain' }
  }
  const fromId = conditionText(input.conditionId)
  const fromDisp = conditionText(input.displayValue)
  const fromText = conditionText(input.text)
  const phrase = fromId || fromText || fromDisp
  if (phrase) return lookFromText(phrase, input.isNight === true)
  return null
}

/** ESPN scoreboard `event.weather` / `gameInfo.weather` plus the venue indoor flag */
export function weatherFromEspn(raw: unknown, indoor: boolean | undefined, sport?: string): GameWeather | null {
  if (sport === 'nba' || sport === 'cbb') return null
  if (indoor === true) return INDOORS
  if (!raw || typeof raw !== 'object') return null
  const w = raw as Record<string, unknown>
  const looked = conditionLook({ conditionId: w.conditionId, displayValue: w.displayValue, text: w.condition })
  const temp = asNum(w.temperature) ?? asNum(w.highTemperature)
  const wind = asNum(w.wind) ?? (asNum(w.gust) != null ? Math.round((asNum(w.gust) as number) * 0.67) : undefined)
  const precip = asNum(w.precipitation)
  if (!looked && temp == null) return null
  return {
    label: looked?.label || (temp != null ? `${Math.round(temp)}°` : ''),
    icon: looked?.icon ?? 'cloud',
    effect: looked?.effect ?? 'none',
    indoor: false,
    source: 'espn',
    temp: temp != null ? Math.round(temp) : undefined,
    wind: wind != null ? Math.round(wind) : undefined,
    precip: precip != null ? Math.round(precip) : undefined,
  }
}

/** Baked NFL/CFB slate weather. A dome always shows Indoors, even if the file still has a city forecast. */
export function weatherFromSlate(
  weather: { temp: number; gust: number; wind: number; condition: string; precip: number } | null | undefined,
  roof: 'dome' | 'outdoors' | 'retractable' | undefined,
): GameWeather | null {
  if (roof === 'dome') return { ...INDOORS, source: 'slate' }
  if (!weather) return null
  const looked = conditionLook({ text: weather.condition })
  return {
    label: looked?.label || conditionText(weather.condition) || `${Math.round(weather.temp)}°`,
    icon: looked?.icon ?? 'cloud',
    effect: looked?.effect ?? 'none',
    indoor: false,
    source: 'slate',
    temp: Math.round(weather.temp),
    wind: Math.round(weather.wind),
    precip: Math.round(weather.precip),
  }
}

export function chipText(w: GameWeather, opts: { windy?: boolean } = {}): string {
  if (w.indoor) return 'Indoors'
  const bits: string[] = []
  if (w.temp != null) bits.push(`${Math.round(w.temp)}°`)
  if (w.label && (w.temp == null || w.label !== `${Math.round(w.temp ?? 0)}°`)) bits.push(w.label)
  const showWind = opts.windy ?? (w.wind != null && (w.wind >= 15 || w.kind === 'live' || w.kind === 'kickoff'))
  if (showWind && w.wind != null) bits.push(`${Math.round(w.wind)} mph`)
  if (w.kind === 'kickoff' && w.precip != null) bits.push(`${Math.round(w.precip)}%`)
  if (w.kind === 'live') bits.push('Live')
  if (w.kind === 'kickoff') bits.push('Kickoff forecast')
  return bits.join(' · ')
}

/** Neutral factual tag when wind, precip, or cold stands out. Does not claim an effect on the game or the model. */
export function notableWeatherTag(w?: GameWeather | null): string | undefined {
  if (!w || w.indoor) return undefined
  if (w.effect === 'snow') return w.kind === 'live' ? 'Snow' : 'Snow likely'
  if (w.effect === 'rain') return w.kind === 'live' ? (w.label === 'Drizzle' || w.label === 'Freezing drizzle' ? 'Drizzle' : 'Rain') : 'Rain likely'
  if (w.temp != null && w.temp <= 32) return `${Math.round(w.temp)}°`
  if (w.wind != null && w.wind >= 15) return `Wind ${Math.round(w.wind)} mph`
  return undefined
}

/** Short note for props and research views: temp, wind, and rain or snow chance, plus a notable tag when it applies. */
export function weatherNoteText(w?: GameWeather | null): { line: string; tag?: string } | null {
  try {
    if (!w || w.indoor) return null
    const bits: string[] = []
    if (w.temp != null) bits.push(`${Math.round(w.temp)}°`)
    if (w.wind != null) bits.push(`Wind ${Math.round(w.wind)} mph`)
    if (w.effect === 'snow') bits.push(w.precip != null ? `Snow ${Math.round(w.precip)}%` : 'Snow')
    else if (w.effect === 'rain') bits.push(w.precip != null ? `Rain ${Math.round(w.precip)}%` : (w.label === 'Drizzle' || w.label === 'Freezing drizzle' ? 'Drizzle' : 'Rain'))
    else if (w.precip != null && w.precip > 0) bits.push(`${Math.round(w.precip)}% precip`)
    const tag = notableWeatherTag(w)
    if (!bits.length && !tag) return null
    return { line: bits.join(' · '), tag }
  } catch {
    return null
  }
}

export function weatherModeFor(game: { state?: string; start?: string; kickoff?: string }, now = Date.now()): 'live' | 'kickoff' | 'final' {
  if (game.state === 'in') return 'live'
  if (game.state === 'post') return 'final'
  if (game.state === 'pre') return 'kickoff'
  const iso = game.start || game.kickoff
  if (!iso) return 'kickoff'
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return 'kickoff'
  if (now < t) return 'kickoff'
  if (now < t + 5 * 3600e3) return 'live'
  return 'final'
}

export function fieldEffectOf(w?: GameWeather | null): WxEffect {
  if (!w || w.indoor) return 'none'
  return w.effect
}

export interface VenueRef {
  indoor?: boolean
  city?: string
  state?: string
  venue?: string
  venueId?: string
  homeAbbr?: string
  start?: string
}

/** NFL stadiums: kickoff-hour forecast fallback, and indoor when ESPN omitted the flag */
export const NFL_STADIUMS: Record<string, { lat: number; lon: number; indoor: boolean }> = {
  ARI: { lat: 33.5275, lon: -112.2626, indoor: true },
  ATL: { lat: 33.7553, lon: -84.4006, indoor: true },
  BAL: { lat: 39.2780, lon: -76.6227, indoor: false },
  BUF: { lat: 42.7738, lon: -78.7870, indoor: false },
  CAR: { lat: 35.2258, lon: -80.8528, indoor: false },
  CHI: { lat: 41.8623, lon: -87.6167, indoor: false },
  CIN: { lat: 39.0954, lon: -84.5160, indoor: false },
  CLE: { lat: 41.5061, lon: -81.6995, indoor: false },
  DAL: { lat: 32.7473, lon: -97.0945, indoor: true },
  DEN: { lat: 39.7439, lon: -105.0201, indoor: false },
  DET: { lat: 42.3400, lon: -83.0456, indoor: true },
  GB: { lat: 44.5013, lon: -88.0622, indoor: false },
  HOU: { lat: 29.6847, lon: -95.4107, indoor: true },
  IND: { lat: 39.7601, lon: -86.1639, indoor: true },
  JAX: { lat: 30.3239, lon: -81.6373, indoor: false },
  JAC: { lat: 30.3239, lon: -81.6373, indoor: false },
  KC: { lat: 39.0489, lon: -94.4839, indoor: false },
  LAC: { lat: 33.9535, lon: -118.3390, indoor: false },
  LAR: { lat: 33.9535, lon: -118.3390, indoor: false },
  LA: { lat: 33.9535, lon: -118.3390, indoor: false },
  LV: { lat: 36.0908, lon: -115.1836, indoor: true },
  MIA: { lat: 25.9581, lon: -80.2389, indoor: false },
  MIN: { lat: 44.9736, lon: -93.2575, indoor: true },
  NE: { lat: 42.0909, lon: -71.2643, indoor: false },
  NO: { lat: 29.9511, lon: -90.0812, indoor: true },
  NYG: { lat: 40.8128, lon: -74.0742, indoor: false },
  NYJ: { lat: 40.8128, lon: -74.0742, indoor: false },
  PHI: { lat: 39.9008, lon: -75.1675, indoor: false },
  PIT: { lat: 40.4468, lon: -80.0158, indoor: false },
  SEA: { lat: 47.5952, lon: -122.3316, indoor: false },
  SF: { lat: 37.4030, lon: -121.9700, indoor: false },
  TB: { lat: 27.9759, lon: -82.5033, indoor: false },
  TEN: { lat: 36.1665, lon: -86.7713, indoor: false },
  WSH: { lat: 38.9076, lon: -76.8645, indoor: false },
  WAS: { lat: 38.9076, lon: -76.8645, indoor: false },
}

export function stadiumOf(homeAbbr?: string): { lat: number; lon: number; indoor: boolean } | undefined {
  if (!homeAbbr) return undefined
  return NFL_STADIUMS[homeAbbr.toUpperCase()]
}

export function isIndoorVenue(ref: VenueRef): boolean {
  if (ref.indoor === true) return true
  if (ref.indoor === false) return false
  const st = stadiumOf(ref.homeAbbr)
  if (st) return st.indoor
  return false
}

export function openMeteoCurrentUrl(lat: number, lon: number): string {
  return `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,precipitation,rain,snowfall,weather_code,wind_speed_10m,wind_gusts_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=UTC`
}

export function openMeteoUrl(lat: number, lon: number, kickoffIso: string, now = Date.now()): string {
  const kick = new Date(kickoffIso)
  const days = (kick.getTime() - now) / 864e5
  const day = kick.toISOString().slice(0, 10)
  const qs = `latitude=${lat}&longitude=${lon}&hourly=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,precipitation,precipitation_probability,is_day&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=UTC`
  // Forecast covers roughly the past 90 days and the next 16; older games use the archive
  if (days < -80) return `https://archive-api.open-meteo.com/v1/archive?${qs}&start_date=${day}&end_date=${day}`
  const hour = kick.toISOString().slice(0, 13) + ':00'
  return `https://api.open-meteo.com/v1/forecast?${qs}&start_hour=${hour}&end_hour=${hour}`
}

type Hourly = { time?: string[]; temperature_2m?: number[]; weather_code?: number[]; wind_speed_10m?: number[]; wind_gusts_10m?: number[]; precipitation?: number[]; precipitation_probability?: number[]; is_day?: number[] }

function fromWmo(wmo: number | undefined, isNight: boolean, temp: number | undefined, extras?: { rain?: number; snowfall?: number }): GameWeather | null {
  const looked = conditionLook({ wmo, isNight })
  let effect = looked?.effect ?? 'none'
  let icon = looked?.icon ?? 'cloud'
  let label = looked?.label || (temp != null ? `${Math.round(temp)}°` : '')
  if (wmo != null && wmo >= 51 && wmo <= 57) {
    effect = 'rain'
    icon = 'rain'
    label = looked?.label || (wmo >= 56 ? 'Freezing drizzle' : 'Drizzle')
  }
  if ((extras?.snowfall ?? 0) > 0) { effect = 'snow'; icon = 'snow'; if (!looked) label = 'Snow' }
  else if ((extras?.rain ?? 0) > 0 && effect !== 'snow') { effect = 'rain'; icon = 'rain'; if (!looked) label = 'Rain' }
  if (!label && temp == null) return null
  return {
    label: label || (temp != null ? `${Math.round(temp)}°` : ''),
    icon,
    effect,
    indoor: false,
    source: 'open-meteo',
    temp: temp != null ? Math.round(temp) : undefined,
  }
}

/** Open-Meteo `current` at the venue, for a game in progress. */
export function weatherFromOpenMeteoCurrent(json: unknown): GameWeather | null {
  const c = (json as { current?: Record<string, unknown> } | undefined)?.current
  if (!c) return null
  const wmo = asNum(c.weather_code)
  const temp = asNum(c.temperature_2m)
  const wind = asNum(c.wind_speed_10m)
  const rain = asNum(c.rain) ?? 0
  const snow = asNum(c.snowfall) ?? 0
  const isNight = c.is_day === 0
  const base = fromWmo(wmo, isNight, temp, { rain, snowfall: snow })
  if (!base) return null
  return {
    ...base,
    kind: 'live',
    wind: wind != null ? Math.round(wind) : (asNum(c.wind_gusts_10m) != null ? Math.round(asNum(c.wind_gusts_10m) as number) : undefined),
  }
}

export function weatherFromOpenMeteo(json: unknown, kickoffIso: string, kind: WxKind | undefined = 'kickoff'): GameWeather | null {
  const current = weatherFromOpenMeteoCurrent(json)
  if (kind === 'live' && current) return current
  const hourly = (json as { hourly?: Hourly } | undefined)?.hourly
  if (!hourly?.time?.length) return kind === 'live' ? current : null
  const utc = (s: string) => new Date(/Z$|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}Z`).getTime()
  const want = utc(kickoffIso)
  let best = 0, bestDiff = Infinity
  for (let i = 0; i < hourly.time.length; i++) {
    const d = Math.abs(utc(hourly.time[i]) - want)
    if (d < bestDiff) { best = i; bestDiff = d }
  }
  if (bestDiff > 3 * 3600e3) return null
  const wmo = hourly.weather_code?.[best]
  const temp = hourly.temperature_2m?.[best]
  const wind = hourly.wind_speed_10m?.[best]
  const precip = hourly.precipitation_probability?.[best]
  const isNight = hourly.is_day?.[best] === 0
  const base = fromWmo(typeof wmo === 'number' ? wmo : undefined, isNight, temp)
  if (!base) return null
  return {
    ...base,
    kind,
    wind: wind != null ? Math.round(wind) : (hourly.wind_gusts_10m?.[best] != null ? Math.round(hourly.wind_gusts_10m[best]) : undefined),
    precip: precip != null ? Math.round(precip) : undefined,
  }
}

const geoCache = new Map<string, { lat: number; lon: number } | null>()

export function geocodeUrl(city: string, state?: string): string {
  const name = [city, state].filter(Boolean).join(', ')
  return `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=en&format=json`
}

export function coordsFromGeocode(json: unknown): { lat: number; lon: number } | null {
  const r = (json as { results?: { latitude: number; longitude: number }[] } | undefined)?.results?.[0]
  if (!r || !Number.isFinite(r.latitude) || !Number.isFinite(r.longitude)) return null
  return { lat: r.latitude, lon: r.longitude }
}

export async function coordsFor(ref: VenueRef, getJson: (url: string) => Promise<unknown> = defaultGet): Promise<{ lat: number; lon: number } | null> {
  const st = stadiumOf(ref.homeAbbr)
  if (st) return { lat: st.lat, lon: st.lon }
  const city = ref.city?.trim()
  if (!city) return null
  const key = `${city}|${ref.state ?? ''}`.toLowerCase()
  if (geoCache.has(key)) return geoCache.get(key) ?? null
  try {
    const coords = coordsFromGeocode(await getJson(geocodeUrl(city, ref.state)))
    geoCache.set(key, coords)
    return coords
  } catch {
    geoCache.set(key, null)
    return null
  }
}

async function defaultGet(url: string): Promise<unknown> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`weather ${r.status}`)
  return r.json()
}

const LIVE_TTL_MS = 5 * 60_000
type WxMem = { at: number; mode: 'live' | 'kickoff' | 'final'; wx: GameWeather | null }
const wxCache = new Map<string, WxMem>()

export function weatherCacheKey(sport: string, id: string): string {
  return `${sport}:${id}`
}

export interface WxGameRef {
  sport: string
  id: string
  start?: string
  kickoff?: string
  state?: string
  indoor?: boolean
  roof?: 'dome' | 'outdoors' | 'retractable'
  venue?: string
  venueCity?: string
  venueState?: string
  home: { abbr: string }
  weather?: GameWeather | null
}

function startOf(g: WxGameRef): string {
  return g.start || g.kickoff || ''
}

/** Fetch Open-Meteo for outdoor football. Live games use current conditions; upcoming games use the kickoff hour. ESPN is the fallback. */
export async function fillMissingWeather(
  games: WxGameRef[],
  getJson: (url: string) => Promise<unknown> = defaultGet,
  now = Date.now(),
): Promise<Map<string, GameWeather>> {
  const out = new Map<string, GameWeather>()
  const jobs: Promise<void>[] = []
  for (const g of games) {
    if (g.sport !== 'nfl' && g.sport !== 'cfb') continue
    const key = weatherCacheKey(g.sport, g.id)
    const indoor = g.roof === 'dome' || isIndoorVenue({ indoor: g.indoor, homeAbbr: g.home.abbr, venue: g.venue, city: g.venueCity, state: g.venueState })
    if (indoor) { out.set(key, INDOORS); continue }
    const mode = weatherModeFor(g, now)
    if (mode === 'final' && g.weather) { out.set(key, g.weather); continue }
    const hit = wxCache.get(key)
    const fresh = hit && hit.mode === mode && (mode !== 'live' || now - hit.at < LIVE_TTL_MS)
    if (fresh && hit.wx) { out.set(key, hit.wx); continue }
    if (fresh && !hit.wx && g.weather) { out.set(key, g.weather); continue }
    jobs.push((async () => {
      try {
        const kick = startOf(g)
        const coords = await coordsFor({ homeAbbr: g.home.abbr, city: g.venueCity, state: g.venueState, venue: g.venue }, getJson)
        if (!coords || (mode !== 'live' && !kick)) {
          if (g.weather) out.set(key, g.weather)
          else wxCache.set(key, { at: now, mode, wx: null })
          return
        }
        let wx: GameWeather | null = null
        if (mode === 'live') {
          wx = weatherFromOpenMeteoCurrent(await getJson(openMeteoCurrentUrl(coords.lat, coords.lon)))
        } else {
          wx = weatherFromOpenMeteo(await getJson(openMeteoUrl(coords.lat, coords.lon, kick, now)), kick, mode === 'kickoff' ? 'kickoff' : undefined)
        }
        wxCache.set(key, { at: now, mode, wx })
        if (wx) out.set(key, wx)
        else if (g.weather) out.set(key, g.weather)
      } catch {
        if (g.weather) out.set(key, g.weather)
        else wxCache.set(key, { at: now, mode, wx: null })
      }
    })())
  }
  if (jobs.length) await Promise.all(jobs)
  return out
}

/** Test hook */
export function resetWeatherCache() { wxCache.clear(); geoCache.clear() }
