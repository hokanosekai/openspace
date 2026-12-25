// Where the office is: the choice made with `openspaced weather`, else the city of the machine's time zone. Nothing here calls the network.
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Place } from '../shared/wire'

export type Choice = { mode: 'off' } | { mode: 'auto' } | { mode: 'place'; place: Place }
export const ZONE_TABLES = ['/usr/share/zoneinfo/zone.tab', '/usr/share/zoneinfo/zone1970.tab']
const NAME_MAX = 60

// ±DDMM±DDDMM or ±DDMMSS±DDDMMSS (ISO 6709).
function coords(s: string): { lat: number; lon: number } | null {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?([+-])(\d{3})(\d{2})(\d{2})?$/.exec(s)
  if (!m) return null
  const deg = (sign: string, d: string, min: string, sec = '0') => (sign === '-' ? -1 : 1) * (Number(d) + Number(min) / 60 + Number(sec) / 3600)
  return { lat: deg(m[1] as string, m[2] as string, m[3] as string, m[4]), lon: deg(m[5] as string, m[6] as string, m[7] as string, m[8]) }
}

export const round1 = (v: number): number => Math.round(v * 10) / 10 + 0 // about 10 km, and never -0

// null: the zone has no city in the table (an alias, UTC).
export function placeOfZone(zone: string, table: string): Place | null {
  for (const line of table.split('\n')) {
    const [, where, name] = line.split('\t')
    if (line.startsWith('#') || name?.trim() !== zone || where === undefined) continue
    const c = coords(where)
    return c && { name: (zone.split('/').at(-1) as string).replaceAll('_', ' '), lat: round1(c.lat), lon: round1(c.lon) }
  }
  return null
}

export function machinePlace(zone = Intl.DateTimeFormat().resolvedOptions().timeZone, tables: readonly string[] = ZONE_TABLES): Place | null {
  for (const t of tables) {
    try {
      const p = placeOfZone(zone, readFileSync(t, 'utf8'))
      if (p) return p
    } catch { /* not on this machine */ }
  }
  return null
}

// A name from outside goes to a terminal and to the page: no control characters, not too long.
export const cleanName = (s: string): string => Array.from(s.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')).slice(0, NAME_MAX).join('').trim()

export function placeFrom(v: unknown): Place | null {
  if (typeof v !== 'object' || v === null) return null
  const { name, lat, lon } = v as Record<string, unknown>
  if (typeof name !== 'string' || typeof lat !== 'number' || typeof lon !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return null
  return { name: cleanName(name), lat: round1(lat), lon: round1(lon) }
}

// "48.1, -1.7"
export function placeOfCoords(s: string): Place | null {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(s)
  if (!m) return null
  const p = placeFrom({ name: '', lat: Number(m[1]), lon: Number(m[2]) })
  return p && { ...p, name: `${p.lat}, ${p.lon}` }
}

const FILE = 'weather.json'

// Off when there is no file, or when it cannot be read: the network is only for who asked.
export function readChoice(dir: string): Choice {
  try {
    const o = JSON.parse(readFileSync(join(dir, FILE), 'utf8'))
    if (o?.mode === 'auto') return { mode: 'auto' }
    const place = o?.mode === 'place' ? placeFrom(o.place) : null
    if (place) return { mode: 'place', place }
  } catch { /* no choice yet */ }
  return { mode: 'off' }
}

export function saveChoice(dir: string, c: Choice): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = join(dir, FILE), tmp = `${file}.tmp`
  rmSync(tmp, { force: true })
  writeFileSync(tmp, `${JSON.stringify(c)}\n`, { mode: 0o600, flag: 'wx' })
  chmodSync(tmp, 0o600)
  renameSync(tmp, file)
}
