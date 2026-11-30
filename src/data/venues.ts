/** Arena facts the schedule features use: location, hours behind Eastern time, and altitude. Approximate, which is all a travel or altitude flag needs. */
export interface Venue { lat: number; lon: number; tz: number; alt: number }

export const VENUES: Record<string, Venue> = {
  ATL: { lat: 33.757, lon: -84.396, tz: 0, alt: 1050 }, BOS: { lat: 42.366, lon: -71.062, tz: 0, alt: 20 }, BKN: { lat: 40.683, lon: -73.975, tz: 0, alt: 30 },
  CHA: { lat: 35.225, lon: -80.839, tz: 0, alt: 750 }, CHI: { lat: 41.881, lon: -87.674, tz: -1, alt: 590 }, CLE: { lat: 41.496, lon: -81.688, tz: 0, alt: 650 },
  DAL: { lat: 32.79, lon: -96.81, tz: -1, alt: 430 }, DEN: { lat: 39.749, lon: -105.008, tz: -2, alt: 5280 }, DET: { lat: 42.341, lon: -83.055, tz: 0, alt: 600 },
  GS: { lat: 37.768, lon: -122.388, tz: -3, alt: 10 }, HOU: { lat: 29.751, lon: -95.362, tz: -1, alt: 40 }, IND: { lat: 39.764, lon: -86.156, tz: 0, alt: 715 },
  LAC: { lat: 33.944, lon: -118.341, tz: -3, alt: 100 }, LAL: { lat: 34.043, lon: -118.267, tz: -3, alt: 270 }, MEM: { lat: 35.138, lon: -90.051, tz: -1, alt: 260 },
  MIA: { lat: 25.781, lon: -80.187, tz: 0, alt: 10 }, MIL: { lat: 43.045, lon: -87.917, tz: -1, alt: 600 }, MIN: { lat: 44.979, lon: -93.276, tz: -1, alt: 830 },
  NO: { lat: 29.949, lon: -90.082, tz: -1, alt: 5 }, NY: { lat: 40.751, lon: -73.994, tz: 0, alt: 30 }, OKC: { lat: 35.463, lon: -97.515, tz: -1, alt: 1200 },
  ORL: { lat: 28.539, lon: -81.384, tz: 0, alt: 100 }, PHI: { lat: 39.901, lon: -75.172, tz: 0, alt: 20 }, PHX: { lat: 33.446, lon: -112.071, tz: -2, alt: 1090 },
  POR: { lat: 45.532, lon: -122.667, tz: -3, alt: 50 }, SAC: { lat: 38.58, lon: -121.5, tz: -3, alt: 30 }, SA: { lat: 29.427, lon: -98.437, tz: -1, alt: 650 },
  TOR: { lat: 43.643, lon: -79.379, tz: 0, alt: 250 }, UTAH: { lat: 40.768, lon: -111.901, tz: -2, alt: 4226 }, WSH: { lat: 38.898, lon: -77.021, tz: 0, alt: 25 },
}

/** Great circle distance in kilometers between two arenas. Zero when either is unknown. */
export function travelKm(a: string, b: string): number {
  const x = VENUES[a], y = VENUES[b]
  if (!x || !y || a === b) return 0
  const r = (d: number) => (d * Math.PI) / 180
  const h = Math.sin(r(y.lat - x.lat) / 2) ** 2 + Math.cos(r(x.lat)) * Math.cos(r(y.lat)) * Math.sin(r(y.lon - x.lon) / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}
