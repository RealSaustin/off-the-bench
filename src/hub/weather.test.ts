import { describe, expect, it } from 'vitest'
import {
  chipText, conditionLook, fieldEffectOf, isIndoorVenue, notableWeatherTag, openMeteoCurrentUrl, openMeteoUrl, stadiumOf,
  weatherFromEspn, weatherFromOpenMeteo, weatherFromOpenMeteoCurrent, weatherFromSlate, weatherModeFor, weatherNoteText,
} from './weather'

describe('conditionLook', () => {
  it('maps AccuWeather ids used by ESPN', () => {
    expect(conditionLook({ conditionId: 1 })).toEqual({ icon: 'sun', label: 'Sunny', effect: 'sun' })
    expect(conditionLook({ conditionId: '7' })).toEqual({ icon: 'cloud', label: 'Cloudy', effect: 'none' })
    expect(conditionLook({ conditionId: 18 })).toEqual({ icon: 'rain', label: 'Rain', effect: 'rain' })
    expect(conditionLook({ conditionId: 22 })).toEqual({ icon: 'snow', label: 'Snow', effect: 'snow' })
    expect(conditionLook({ conditionId: 11 })).toEqual({ icon: 'fog', label: 'Fog', effect: 'none' })
    expect(conditionLook({ conditionId: 32 })).toEqual({ icon: 'wind', label: 'Windy', effect: 'none' })
    expect(conditionLook({ conditionId: 3 })).toEqual({ icon: 'partly', label: 'Partly sunny', effect: 'none' })
  })
  it('uses a moon and no sun glow for clear night ids', () => {
    expect(conditionLook({ conditionId: 33 })).toEqual({ icon: 'moon', label: 'Clear', effect: 'none' })
    expect(conditionLook({ wmo: 0, isNight: true })).toEqual({ icon: 'moon', label: 'Clear', effect: 'none' })
  })
  it('maps Open-Meteo WMO codes', () => {
    expect(conditionLook({ wmo: 0 })).toEqual({ icon: 'sun', label: 'Clear', effect: 'sun' })
    expect(conditionLook({ wmo: 2 })).toEqual({ icon: 'partly', label: 'Partly cloudy', effect: 'none' })
    expect(conditionLook({ wmo: 61 })).toEqual({ icon: 'rain', label: 'Rain', effect: 'rain' })
    expect(conditionLook({ wmo: 75 })).toEqual({ icon: 'snow', label: 'Snow', effect: 'snow' })
    expect(conditionLook({ wmo: 95 })).toEqual({ icon: 'rain', label: 'Thunderstorms', effect: 'rain' })
    expect(conditionLook({ wmo: 51 })).toEqual({ icon: 'rain', label: 'Drizzle', effect: 'rain' })
    expect(conditionLook({ wmo: 52 })).toEqual({ icon: 'rain', label: 'Drizzle', effect: 'rain' })
    expect(conditionLook({ wmo: 57 })).toEqual({ icon: 'rain', label: 'Freezing drizzle', effect: 'rain' })
  })
  it('reads ESPN text condition ids such as Light rain, and ignores a numeric displayValue', () => {
    expect(conditionLook({ conditionId: 'Light rain', displayValue: '12' })).toEqual({ icon: 'rain', label: 'Light rain', effect: 'rain' })
    expect(conditionLook({ displayValue: '12' })).toBeNull()
    expect(conditionLook({ displayValue: 'Cloudy' })).toEqual({ icon: 'cloud', label: 'Cloudy', effect: 'none' })
    expect(conditionLook({ text: 'Mostly cloudy w/ showers' })?.icon).toBe('rain')
    expect(conditionLook({ text: 'Mostly sunny' })).toEqual({ icon: 'partly', label: 'Mostly sunny', effect: 'none' })
    expect(conditionLook({ text: 'Sunny' })).toEqual({ icon: 'sun', label: 'Sunny', effect: 'sun' })
  })
})

describe('weatherFromEspn', () => {
  it('builds outdoor weather from a live ESPN payload', () => {
    const w = weatherFromEspn({ displayValue: '12', temperature: 50, conditionId: 'Light rain', precipitation: 87, gust: 22 }, false, 'nfl')
    expect(w).toMatchObject({ label: 'Light rain', icon: 'rain', effect: 'rain', indoor: false, source: 'espn', temp: 50 })
    expect(w?.wind).toBe(15)
  })
  it('uses an AccuWeather id and temperature for an upcoming game', () => {
    const w = weatherFromEspn({ displayValue: 'Cloudy', temperature: 67, conditionId: '7' }, false, 'nfl')
    expect(w).toMatchObject({ label: 'Cloudy', icon: 'cloud', temp: 67, effect: 'none' })
  })
  it('returns Indoors for a dome and never fabricates basketball weather', () => {
    expect(weatherFromEspn({ temperature: 47, conditionId: 'Rain' }, true, 'nfl')).toMatchObject({ label: 'Indoors', indoor: true, effect: 'none' })
    expect(weatherFromEspn({ temperature: 70, conditionId: 'Sunny' }, false, 'nba')).toBeNull()
    expect(weatherFromEspn(null, false, 'nfl')).toBeNull()
  })
})

describe('weatherFromSlate and chip text', () => {
  it('hides city weather under a dome and keeps outdoor rain', () => {
    const rain = { temp: 49, gust: 38, wind: 25, condition: 'Rain', precip: 71 }
    expect(weatherFromSlate(rain, 'dome')).toMatchObject({ label: 'Indoors', indoor: true, effect: 'none' })
    const out = weatherFromSlate(rain, 'outdoors')
    expect(out).toMatchObject({ label: 'Rain', icon: 'rain', effect: 'rain', temp: 49, wind: 25 })
    expect(chipText(out!)).toBe('49° · Rain · 25 mph')
    expect(fieldEffectOf(out)).toBe('rain')
    expect(fieldEffectOf(weatherFromSlate(rain, 'dome'))).toBe('none')
  })
})

describe('Open-Meteo and stadiums', () => {
  it('picks the kickoff hour from an hourly forecast', () => {
    const json = {
      hourly: {
        time: ['2026-11-29T17:00', '2026-11-29T18:00', '2026-11-29T19:00'],
        temperature_2m: [51, 50, 49],
        weather_code: [3, 61, 61],
        wind_speed_10m: [12, 18, 20],
        precipitation: [0, 0.4, 0.2],
        is_day: [1, 1, 0],
      },
    }
    const w = weatherFromOpenMeteo(json, '2026-11-29T18:00Z')
    expect(w).toMatchObject({ label: 'Rain', icon: 'rain', effect: 'rain', temp: 50, wind: 18, source: 'open-meteo' })
  })
  it('knows indoor NFL stadiums and builds a keyless forecast url', () => {
    expect(stadiumOf('DET')?.indoor).toBe(true)
    expect(stadiumOf('CLE')?.indoor).toBe(false)
    expect(isIndoorVenue({ homeAbbr: 'MIN' })).toBe(true)
    expect(isIndoorVenue({ indoor: false, homeAbbr: 'MIN' })).toBe(false)
    const url = openMeteoUrl(41.5061, -81.6995, '2026-11-29T18:00Z', Date.parse('2026-11-29T20:00Z'))
    expect(url).toContain('api.open-meteo.com')
    expect(url).not.toContain('key=')
    expect(url).toContain('start_hour=2026-11-29T18:00')
  })
})

describe('drizzle, live current, and kickoff choice', () => {
  it('treats drizzle WMO 51 to 57 as a rain field effect', () => {
    for (const code of [51, 52, 53, 54, 55, 56, 57]) {
      expect(conditionLook({ wmo: code })?.effect).toBe('rain')
      expect(fieldEffectOf({ label: 'Drizzle', icon: 'rain', effect: conditionLook({ wmo: code })!.effect, indoor: false, source: 'open-meteo', kind: 'live' })).toBe('rain')
    }
  })
  it('builds live current weather from Open-Meteo, including drizzle at Huntington Bank Field', () => {
    const w = weatherFromOpenMeteoCurrent({
      current: { temperature_2m: 47.2, precipitation: 0.1, rain: 0.1, snowfall: 0, weather_code: 51, wind_speed_10m: 8, wind_gusts_10m: 14, is_day: 0 },
    })
    expect(w).toMatchObject({ label: 'Drizzle', icon: 'rain', effect: 'rain', temp: 47, wind: 8, kind: 'live', source: 'open-meteo', indoor: false })
    expect(chipText(w!)).toBe('47° · Drizzle · 8 mph · Live')
    expect(openMeteoCurrentUrl(41.5061, -81.6995)).toContain('current=temperature_2m,precipitation,rain,snowfall,weather_code,wind_speed_10m,wind_gusts_10m')
    expect(openMeteoCurrentUrl(41.5061, -81.6995)).not.toContain('key=')
  })
  it('uses live current for in-progress games and the kickoff hour for upcoming games', () => {
    expect(weatherModeFor({ state: 'in', start: '2026-11-29T18:00Z' })).toBe('live')
    expect(weatherModeFor({ state: 'pre', start: '2026-11-29T18:00Z' })).toBe('kickoff')
    expect(weatherModeFor({ state: 'post', start: '2026-11-29T18:00Z' })).toBe('final')
    const now = Date.parse('2026-11-29T17:00Z')
    expect(weatherModeFor({ start: '2026-11-29T18:00Z' }, now)).toBe('kickoff')
    expect(weatherModeFor({ start: '2026-11-29T16:00Z' }, now)).toBe('live')
    expect(weatherModeFor({ start: '2026-11-29T10:00Z' }, now)).toBe('final')
    const json = {
      hourly: {
        time: ['2026-11-29T17:00', '2026-11-29T18:00'],
        temperature_2m: [49, 47],
        weather_code: [3, 51],
        wind_speed_10m: [10, 12],
        precipitation_probability: [20, 60],
        is_day: [1, 1],
      },
    }
    const kick = weatherFromOpenMeteo(json, '2026-11-29T18:00Z')
    expect(kick).toMatchObject({ label: 'Drizzle', effect: 'rain', temp: 47, wind: 12, precip: 60, kind: 'kickoff' })
    expect(chipText(kick!)).toBe('47° · Drizzle · 12 mph · 60% · Kickoff forecast')
  })
  it('builds a factual props note and a notable tag, without inventing impact', () => {
    expect(notableWeatherTag({ label: 'Drizzle', icon: 'rain', effect: 'rain', indoor: false, source: 'open-meteo', kind: 'kickoff', temp: 47, wind: 8 })).toBe('Rain likely')
    expect(notableWeatherTag({ label: 'Cloudy', icon: 'cloud', effect: 'none', indoor: false, source: 'open-meteo', kind: 'live', temp: 49, wind: 18 })).toBe('Wind 18 mph')
    expect(notableWeatherTag({ label: 'Cloudy', icon: 'cloud', effect: 'none', indoor: false, source: 'open-meteo', kind: 'kickoff', temp: 28, wind: 8 })).toBe('28°')
    expect(weatherNoteText({ label: 'Drizzle', icon: 'rain', effect: 'rain', indoor: false, source: 'open-meteo', kind: 'live', temp: 47, wind: 8 })).toEqual({ line: '47° · Wind 8 mph · Drizzle', tag: 'Drizzle' })
    expect(weatherNoteText({ label: 'Indoors', icon: 'indoor', effect: 'none', indoor: true, source: 'espn' })).toBeNull()
  })
})
