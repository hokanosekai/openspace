// Sunrise and sunset from a place and a date, by the usual sunrise equation: a minute or two off, no network, no table. Pure.
const DAY_MS = 86_400_000
const J2000 = Date.UTC(2000, 0, 1, 12)
const rad = Math.PI / 180
const HORIZON = Math.sin(-0.833 * rad) // the top of the sun touches the horizon, bent by the air

export type SunDay = { rise: number; set: number } | 'up' | 'down' // ms epoch; up or down: all day long

// The sun around the noon nearest to `at` (ms epoch). Longitude is east.
export function sunOf(at: number, lat: number, lon: number): SunDay {
  const n = Math.round((at - J2000) / DAY_MS + lon / 360)
  const j = n - lon / 360
  const m = (357.5291 + 0.98560028 * j) * rad
  const centre = 1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m)
  const l = m + (centre + 180 + 102.9372) * rad
  const noon = j + 0.0053 * Math.sin(m) - 0.0069 * Math.sin(2 * l)
  const sinD = Math.sin(l) * Math.sin(23.4397 * rad), cosD = Math.sqrt(1 - sinD * sinD)
  const cosW = (HORIZON - Math.sin(lat * rad) * sinD) / (Math.cos(lat * rad) * cosD)
  if (cosW > 1) return 'down'
  if (cosW < -1) return 'up'
  const half = Math.acos(cosW) / (2 * Math.PI)
  return { rise: J2000 + (noon - half) * DAY_MS, set: J2000 + (noon + half) * DAY_MS }
}
