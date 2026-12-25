// What is outside: the sun, the season and the weather of the place, and the parameters of the page that force them (page only, the daemon never sees them). Pure.
import { festive, SEASONS, seasonOf, type Season } from '../shared/season'
import { WEATHER_KINDS, type Falling, type WeatherKind } from '../shared/sky'
import { sunOf } from '../shared/sun'
import type { Reading, Weather } from '../shared/wire'
import { minutesOf } from './clock'
import { allDay, dayOf, FIXED_DAY, type Day } from './daycycle'

export type Forced = { weather: Falling | null; season: Season | null; date: Date | null }

// ?weather=snow, ?weather=heavy-rain, ?season=autumn, ?date=2026-06-21. A wrong value is as good as none.
export function forcedOf(search: string): Forced {
  const q = new URLSearchParams(search)
  const [, heavy, kind] = /^(heavy-)?([a-z]+)$/.exec(q.get('weather') ?? '') ?? []
  const season = q.get('season'), d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(q.get('date') ?? '')
  const date = d ? new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), 12) : null
  return {
    weather: WEATHER_KINDS.includes(kind as WeatherKind) ? { kind: kind as WeatherKind, heavy: heavy !== undefined || kind === 'storm' } : null,
    season: SEASONS.includes(season as Season) ? (season as Season) : null,
    date: date && date.getMonth() === Number(d?.[2]) - 1 ? date : null,
  }
}

export type Outside = { day: Day; season: Season; snow: boolean; festive: boolean; sky: Falling }
const CLEAR: Falling = { kind: 'clear', heavy: false }

export function outsideOf(w: Weather | null, today: Date, f: Forced): Outside {
  const date = f.date ?? today
  const place = w?.place ?? null
  let day = FIXED_DAY
  if (place) {
    const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12)
    const sun = sunOf(noon.getTime(), place.lat, place.lon)
    day = sun === 'up' ? allDay('day') : sun === 'down' ? allDay('night') : dayOf(minutesOf(new Date(sun.rise)), minutesOf(new Date(sun.set)))
  }
  return {
    day, season: f.season ?? seasonOf(date, place?.lat ?? null), festive: festive(date),
    sky: f.weather ?? w?.reading ?? CLEAR,
    snow: f.weather ? f.weather.kind === 'snow' : w?.reading?.snow === true,
  }
}

// "Rennes 7° heavy rain"
export const readingText = (name: string, r: Reading): string => `${name} ${r.temp}° ${r.heavy && r.kind !== 'storm' ? 'heavy ' : ''}${r.kind}`
