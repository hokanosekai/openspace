// The weather, from Open-Meteo: only when the user turned it on, only while a page is open, a call every 15 minutes at most.
import { skyOf, SNOW_FROM } from '../shared/sky'
import type { Place, Reading, Weather } from '../shared/wire'
import { cleanName, placeFrom, round1, type Choice } from './place'

export const EVERY_MS = 15 * 60_000
export const KEEP_MS = 2 * 60 * 60_000 // how long a reading stands when the calls fail
export const TIMEOUT_MS = 5000
export const MAX_ANSWER = 64 * 1024
export type Fetch = (url: string, init: RequestInit) => Promise<Response>

// Only the rounded place leaves the machine.
export const forecastUrl = (p: Place): string => `https://api.open-meteo.com/v1/forecast?latitude=${round1(p.lat)}&longitude=${round1(p.lon)}&current=weather_code,cloud_cover,snow_depth,temperature_2m`
export const searchUrl = (city: string): string => `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=5&format=json`

async function ask(url: string, get: Fetch): Promise<unknown> {
  const r = await get(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!r.ok || !r.body) throw new Error(`answered ${r.status}`)
  const reader = r.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_ANSWER) {
      await reader.cancel().catch(() => {})
      throw new Error('answered too much')
    }
    chunks.push(value)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

const between = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && v >= lo && v <= hi ? v : null)

// null when a field that matters is missing or makes no sense. The snow and the clouds can be missing: some models do not have them.
export function readingFrom(v: unknown): Reading | null {
  const c = (v as { current?: Record<string, unknown> } | null)?.current
  const code = between(c?.weather_code, 0, 99), temp = between(c?.temperature_2m, -100, 70)
  if (c === undefined || code === null || temp === null) return null
  return { ...skyOf(code, between(c.cloud_cover, 0, 100) ?? 0), temp: Math.round(temp) + 0, snow: (between(c.snow_depth, 0, 100) ?? 0) >= SNOW_FROM }
}

export type Found = { place: Place; region: string; country: string }
export async function searchCity(city: string, get: Fetch = fetch): Promise<Found[]> {
  const o = (await ask(searchUrl(city), get)) as { results?: unknown } | null
  const text = (v: unknown): string => (typeof v === 'string' ? cleanName(v) : '')
  return (Array.isArray(o?.results) ? o.results : []).slice(0, 5).flatMap((r: any): Found[] => {
    const place = placeFrom({ name: r?.name, lat: r?.latitude, lon: r?.longitude })
    return place && place.name !== '' ? [{ place, region: text(r.admin1), country: text(r.country) }] : []
  })
}

export class Meteo {
  private last: { reading: Reading; at: number } | null = null
  private tried = Number.NEGATIVE_INFINITY
  private key = ''
  private busy = false
  private choice: Choice = { mode: 'off' }

  constructor(private readonly o: { zone: Place | null; choice: () => Choice; now: () => number; get?: Fetch }) {
    this.follow()
  }

  // The choice can change while the daemon runs: what was read for another place goes.
  private follow(): void {
    this.choice = this.o.choice()
    const key = JSON.stringify(this.choice)
    if (key === this.key) return
    this.key = key
    this.last = null
    this.tried = Number.NEGATIVE_INFINITY
  }

  private get place(): Place | null {
    return this.choice.mode === 'place' ? this.choice.place : this.o.zone
  }

  // Asks for a new reading when it is time. `open`: a page is there to show it. True when a call was made.
  async tick(open: boolean): Promise<boolean> {
    this.follow()
    const place = this.place, now = this.o.now()
    if (now < this.tried) this.tried = Number.NEGATIVE_INFINITY // the clock was set back
    if (!open || this.busy || this.choice.mode === 'off' || place === null || now - this.tried < EVERY_MS) return false
    this.busy = true
    this.tried = now
    const key = this.key
    try {
      const reading = readingFrom(await ask(forecastUrl(place), this.o.get ?? fetch))
      if (reading && key === this.key) this.last = { reading, at: this.o.now() }
    } catch { /* the last reading stands for a while, the next try is in 15 minutes */ } finally {
      this.busy = false
    }
    return true
  }

  private fresh(): { reading: Reading; at: number } | null {
    return this.last !== null && this.o.now() - this.last.at < KEEP_MS ? this.last : null
  }

  view(): Weather {
    return { place: this.place, reading: this.fresh()?.reading ?? null }
  }

  // For `openspaced weather`.
  status(): { mode: Choice['mode']; weather: Weather; at: number | null } {
    return { mode: this.choice.mode, weather: this.view(), at: this.fresh()?.at ?? null }
  }
}
