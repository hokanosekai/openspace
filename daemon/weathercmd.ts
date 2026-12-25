// `openspaced weather [<city> | <latitude, longitude> | auto | off]`: chooses the place and turns the weather on or off.
import type { Weather } from '../shared/wire'
import { searchCity, type Fetch, type Found } from './meteo'
import { placeOfCoords, saveChoice, type Choice } from './place'

const where = (f: Found): string => [f.place.name, f.region, f.country].filter((s) => s !== '').join(', ')
const coords = (f: Found): string => `${f.place.lat}, ${f.place.lon}`

// The lines to print, and whether it worked.
export async function weatherCommand(words: readonly string[], dir: string, get?: Fetch): Promise<{ ok: boolean; lines: string[] }> {
  const arg = words.join(' ').trim()
  const keep = (c: Choice): void => saveChoice(dir, c)
  if (arg === 'off') {
    keep({ mode: 'off' })
    return { ok: true, lines: ['Weather off. Nothing is asked to Open-Meteo any more.'] }
  }
  if (arg === 'auto') {
    keep({ mode: 'auto' })
    return { ok: true, lines: ['Weather on, for the city of your time zone.'] }
  }
  const point = placeOfCoords(arg)
  if (point) {
    keep({ mode: 'place', place: point })
    return { ok: true, lines: [`Weather on, for ${point.name}.`] }
  }
  let found: Found[]
  try {
    found = await searchCity(arg, get)
  } catch (err) {
    return { ok: false, lines: [`Open-Meteo could not be asked: ${err instanceof Error ? err.message : String(err)}. Nothing was changed.`] }
  }
  const [first, ...others] = found
  if (first === undefined) return { ok: false, lines: [`No city found for "${arg}". Nothing was changed.`] }
  keep({ mode: 'place', place: first.place })
  return {
    ok: true,
    lines: [`Weather on, for ${where(first)} (${coords(first)}).`, ...(others.length > 0 ? ['Not this one? Give its coordinates:', ...others.map((f) => `  openspaced weather ${coords(f)}   ${where(f)}`)] : [])],
  }
}

export function statusLines(s: { mode: Choice['mode']; weather: Weather; at: number | null }, now: number): string[] {
  const { place, reading } = s.weather
  const at = place ? `${place.name} (${place.lat}, ${place.lon})` : 'no place known for your time zone'
  if (s.mode === 'off') return [`Weather off. The sun and the seasons follow ${at}.`, 'Turn it on: openspaced weather <city>']
  if (place === null) return ['Weather on, but your time zone gives no place. Choose one: openspaced weather <city>']
  if (reading === null || s.at === null) return [`Weather on, for ${at}. No reading yet: it is asked while a page is open.`]
  return [`${at}: ${reading.temp}°C, ${reading.heavy && reading.kind !== 'storm' ? 'heavy ' : ''}${reading.kind}${reading.snow ? ', snow on the ground' : ''}, read ${Math.max(0, Math.round((now - s.at) / 60_000))} min ago.`, 'Weather data by Open-Meteo.com']
}
