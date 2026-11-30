import type { WxEffect } from './weather'

/** Staggered positions across the sky and field, in percent. Fixed set so the pattern is stable and cheap on a phone. */
const RAIN_X = [8, 16, 24, 32, 40, 48, 56, 64, 72, 80, 88, 12, 28, 44, 60, 76, 92, 20, 36, 68, 84]
const SNOW_X = [10, 22, 34, 46, 58, 70, 82, 16, 40, 64, 88, 28, 52, 76, 6, 94]

/**
 * Falling rain or snow in the air above and over the field, plus a small sun and soft clouds for a sunny game.
 * Turf wetness and snow cover are FieldTurfWeather, stuck to the field itself.
 * Honors prefers-reduced-motion (no falling).
 */
export function FieldWeather({ effect }: { effect?: WxEffect | null }) {
  if (!effect || effect === 'none') return null
  return (
    <div className={`wx-field wx-${effect}`} data-testid="field-weather" data-effect={effect} aria-hidden>
      {effect === 'rain' && RAIN_X.map((x, i) => (
        <span key={i} className="wx-drop" style={{ left: `${x}%`, top: `${-8 + ((i * 19) % 55)}%`, animationDelay: `${((i * 0.19) % 1.2).toFixed(2)}s`, animationDuration: `${(0.95 + (i % 5) * 0.14).toFixed(2)}s` }} />
      ))}
      {effect === 'snow' && SNOW_X.map((x, i) => (
        <span key={i} className="wx-flake" style={{ left: `${x}%`, top: `${-8 + ((i * 23) % 50)}%`, width: 3 + (i % 3), height: 3 + (i % 3), animationDelay: `${((i * 0.28) % 2).toFixed(2)}s`, animationDuration: `${(2.6 + (i % 4) * 0.4).toFixed(2)}s` }} />
      ))}
      {effect === 'sun' && (
        <>
          <svg className="wx-sun-icon" viewBox="0 0 24 24" width="28" height="28">
            <circle cx="12" cy="12" r="4.4" fill="#ffd56a" />
            <path d="M12 2.4v2.2M12 19.4v2.2M2.4 12h2.2M19.4 12h2.2M5.2 5.2l1.5 1.5M17.3 17.3l1.5 1.5M18.8 5.2l-1.5 1.5M6.7 17.3l-1.5 1.5" fill="none" stroke="#ffd56a" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <span className="wx-cloud a" />
          <span className="wx-cloud b" />
          <span className="wx-cloud c" />
        </>
      )}
    </div>
  )
}

/** Light droplets or a stuck snow dusting on the turf. Static (a very gentle fade on rain only). Never moves the yard grid. */
export function FieldTurfWeather({ effect }: { effect?: WxEffect | null }) {
  if (effect !== 'rain' && effect !== 'snow') return null
  return <div className={`wx-turf wx-turf-${effect}`} data-testid="field-turf-weather" data-effect={effect} aria-hidden />
}
