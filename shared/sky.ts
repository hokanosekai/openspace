// What the sky does, from the numbers of a weather service. Pure.
export const WEATHER_KINDS = ['clear', 'cloudy', 'overcast', 'fog', 'rain', 'snow', 'storm'] as const
export type WeatherKind = (typeof WEATHER_KINDS)[number]
export type Falling = { kind: WeatherKind; heavy: boolean }

const HEAVY = new Set([63, 65, 67, 73, 75, 81, 82, 86])

// A WMO weather code, and the cloud cover in % for a code that is not known.
export function skyOf(code: number, cloud: number): Falling {
  const heavy = HEAVY.has(code)
  if (code === 0 || code === 1) return { kind: 'clear', heavy }
  if (code === 2) return { kind: 'cloudy', heavy }
  if (code === 3) return { kind: 'overcast', heavy }
  if (code === 45 || code === 48) return { kind: 'fog', heavy }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { kind: 'snow', heavy }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { kind: 'rain', heavy }
  if (code >= 95 && code <= 99) return { kind: 'storm', heavy: true }
  return { kind: cloud >= 85 ? 'overcast' : cloud >= 40 ? 'cloudy' : 'clear', heavy: false }
}

export const SNOW_FROM = 0.01 // metres on the ground from which the city is white
