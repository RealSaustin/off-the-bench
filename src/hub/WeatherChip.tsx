import { useEffect, useMemo, useState } from 'react'
import { isFootball, type HubGame } from './espn'
import { chipText, fillMissingWeather, type GameWeather, type WxIcon, weatherCacheKey, weatherFromSlate, weatherModeFor, weatherNoteText } from './weather'

/** Compact SVG icons for the weather chip. CurrentColor, so the chip sets the tone. */
export function WeatherGlyph({ icon, size = 14 }: { icon: WxIcon; size?: number }) {
  const s = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
  switch (icon) {
    case 'sun':
      return <svg {...s}><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" /><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.1 5.1l1.6 1.6M17.3 17.3l1.6 1.6M18.9 5.1l-1.6 1.6M6.7 17.3l-1.6 1.6" /></svg>
    case 'moon':
      return <svg {...s}><path d="M16.2 14.5A6.2 6.2 0 0 1 9.5 5.4 7 7 0 1 0 16.2 14.5z" fill="currentColor" stroke="none" /></svg>
    case 'partly':
      return <svg {...s}><circle cx="9" cy="10" r="3.2" fill="currentColor" stroke="none" /><path d="M9 3.8v1.6M3.8 10h1.6M5.2 5.2l1.1 1.1M16.2 15.2a4 4 0 0 0-7.2-1.6 3.2 3.2 0 1 0-.4 6.4h7.2a3.2 3.2 0 0 0 .4-6.4z" /></svg>
    case 'cloud':
      return <svg {...s}><path d="M7.5 18h9.2A4 4 0 0 0 17 10.2 5.2 5.2 0 0 0 7.2 12 3.4 3.4 0 0 0 7.5 18z" /></svg>
    case 'rain':
      return <svg {...s}><path d="M7.5 15.2h9.2A4 4 0 0 0 17 7.4 5.2 5.2 0 0 0 7.2 9.2 3.4 3.4 0 0 0 7.5 15.2z" /><path d="M9 18.2l-.8 2.4M12.2 18.2l-.8 2.4M15.4 18.2l-.8 2.4" /></svg>
    case 'snow':
      return <svg {...s}><path d="M7.5 14.5h9.2A4 4 0 0 0 17 6.7 5.2 5.2 0 0 0 7.2 8.5 3.4 3.4 0 0 0 7.5 14.5z" /><path d="M9.2 17.4v2.6M9.2 18.7l-1.1.7M9.2 18.7l1.1.7M14.8 17.4v2.6M14.8 18.7l-1.1.7M14.8 18.7l1.1.7" /></svg>
    case 'wind':
      return <svg {...s}><path d="M3.5 10h11.2a2.4 2.4 0 1 0-2.4-2.4M3.5 14h13.2a2.6 2.6 0 1 1-2.6 2.6" /></svg>
    case 'fog':
      return <svg {...s}><path d="M5 10h14M4 13.2h16M6 16.4h12" /></svg>
    case 'indoor':
      return <svg {...s}><path d="M4.5 11.5 12 5l7.5 6.5V19a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z" /><path d="M10 20v-6h4v6" /></svg>
  }
}

export function WeatherChip({ weather, compact = false, className = '' }: { weather?: GameWeather | null; compact?: boolean; className?: string }) {
  try {
    if (!weather) return null
    if (!weather.indoor && weather.temp == null && !weather.label) return null
    const text = compact && !weather.indoor && weather.temp != null ? `${Math.round(weather.temp)}°` : chipText(weather)
    if (!text) return null
    return (
      <span className={`wx-chip ${compact ? 'is-compact' : ''} ${className}`.trim()} data-testid="weather-chip" data-indoor={weather.indoor ? '1' : undefined} data-effect={weather.effect} title={chipText(weather)} aria-label={chipText(weather)}>
        <WeatherGlyph icon={weather.icon} size={compact ? 11 : 14} />
        <span>{text}</span>
      </span>
    )
  } catch {
    return null
  }
}

const LIVE_MS = 5 * 60_000

function applyWx(prev: Record<string, GameWeather>, m: Map<string, GameWeather>) {
  let changed = false
  const next = { ...prev }
  m.forEach((w, k) => { if (next[k] !== w) { next[k] = w; changed = true } })
  return changed ? next : prev
}

/** Open-Meteo current for live outdoor football, kickoff-hour forecast for upcoming games. ESPN is the fallback. Basketball is left alone. */
export function useFootballWeather(games: HubGame[]): HubGame[] {
  const [extra, setExtra] = useState<Record<string, GameWeather>>({})
  const need = useMemo(() => games.filter(g => {
    if (!isFootball(g.sport) || g.indoor === true || g.weather?.indoor) return false
    if (g.state === 'post') return !g.weather
    return true
  }), [games])
  const needKey = need.map(g => `${g.sport}:${g.id}:${g.state}`).join(',')
  useEffect(() => {
    if (!need.length) return
    let gone = false
    const run = () => {
      fillMissingWeather(need).then(m => {
        if (gone || !m.size) return
        setExtra(prev => applyWx(prev, m))
      }).catch(() => {})
    }
    run()
    const live = need.some(g => weatherModeFor(g) === 'live')
    const t = live ? setInterval(run, LIVE_MS) : undefined
    return () => { gone = true; if (t) clearInterval(t) }
  }, [needKey]) // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => {
    if (!Object.keys(extra).length && games.every(g => !isFootball(g.sport) || g.weather || g.indoor === true)) return games
    return games.map(g => {
      if (!isFootball(g.sport)) return g
      if (g.indoor === true || g.weather?.indoor) return g.weather?.indoor ? g : { ...g, weather: { label: 'Indoors', icon: 'indoor' as const, effect: 'none' as const, indoor: true, source: 'espn' as const } }
      const w = extra[weatherCacheKey(g.sport, g.id)]
      if (w) return { ...g, weather: w }
      return g
    })
  }, [games, extra])
}

/** Small factual weather note for props and research. Hides itself on indoor games or if anything throws. */
export function WeatherNote({ weather, className = '' }: { weather?: GameWeather | null; className?: string }) {
  try {
    const note = weatherNoteText(weather)
    if (!note) return null
    return (
      <p className={`wx-note ${className}`.trim()} data-testid="weather-note">
        <span>{note.line}</span>
        {note.tag ? <span className="wx-note-tag">{note.tag}</span> : null}
      </p>
    )
  } catch {
    return null
  }
}

export function slateWeather(game: { weather?: { temp: number; gust: number; wind: number; condition: string; precip: number } | null; roof?: 'dome' | 'outdoors' | 'retractable' }): GameWeather | null {
  return weatherFromSlate(game.weather, game.roof)
}
