import { describe, expect, test } from 'bun:test'

import { festive, seasonOf } from './season'
import { skyOf, WEATHER_KINDS } from './sky'
import { sunOf } from './sun'

describe('sun', () => {
  // Sunrise and sunset from Open-Meteo, in seconds.
  const REAL: [string, number, number, string, number, number][] = [
    ['Berlin', 52.5, 13.4, '2025-06-21', 1750473806, 1750534384], ['Berlin', 52.5, 13.4, '2025-12-21', 1766301284, 1766328867],
    ['Sydney', -33.9, 151.2, '2025-06-21', 1750453215, 1750488834], ['Sydney', -33.9, 151.2, '2025-12-21', 1766256049, 1766307947],
    ['Quito', -0.2, -78.5, '2025-06-21', 1750504345, 1750547951], ['Quito', -0.2, -78.5, '2025-12-21', 1766315288, 1766358976],
  ]
  test('sunrise and sunset within 5 minutes of the service, in both hemispheres and at the equator', () => {
    for (const [city, lat, lon, day, rise, set] of REAL) {
      const s = sunOf((rise + set) * 500, lat, lon)
      if (typeof s === 'string') throw new Error(`${city} ${day}: ${s}`)
      expect(Math.abs(s.rise / 1000 - rise)).toBeLessThan(300)
      expect(Math.abs(s.set / 1000 - set)).toBeLessThan(300)
    }
  })
  test('in Tromso the sun does not set in June and does not rise in December', () => {
    expect(sunOf(Date.UTC(2025, 5, 21, 11), 69.6, 19)).toBe('up')
    expect(sunOf(Date.UTC(2025, 11, 21, 11), 69.6, 19)).toBe('down')
  })
  test('the sun is up at the noon asked for, wherever the place is', () => {
    for (let lon = -180; lon <= 180; lon += 15) {
      const noon = Date.UTC(2026, 2, 20, 12) - (lon / 15) * 3_600_000, s = sunOf(noon, 40, lon)
      expect(typeof s === 'object' && s.rise < noon && noon < s.set).toBe(true)
    }
  })
})

describe('season', () => {
  const at = (m: number, lat: number | null) => seasonOf(new Date(2026, m - 1, 15), lat)
  test('by months in the north, six months later in the south, summer all year between the tropics', () => {
    expect([1, 2, 3, 5, 6, 8, 9, 11, 12].map((m) => at(m, 48))).toEqual(['winter', 'winter', 'spring', 'spring', 'summer', 'summer', 'autumn', 'autumn', 'winter'])
    expect([1, 3, 6, 9, 12].map((m) => at(m, -34))).toEqual(['summer', 'autumn', 'winter', 'spring', 'summer'])
    expect([1, 6].map((m) => at(m, 4))).toEqual(['summer', 'summer'])
    expect(at(1, null)).toBe('winter')
  })
  test('the tree stands from 1 December to 6 January', () => {
    expect([[11, 30], [12, 1], [12, 31], [1, 1], [1, 6], [1, 7]].map(([m, d]) => festive(new Date(2026, m! - 1, d)))).toEqual([false, true, true, true, true, false])
  })
})

describe('sky', () => {
  test('every WMO code of the service gives the sky of its name', () => {
    const kinds = (codes: number[]) => [...new Set(codes.map((c) => skyOf(c, 0).kind))]
    expect(kinds([0, 1])).toEqual(['clear'])
    expect(kinds([2])).toEqual(['cloudy'])
    expect(kinds([3])).toEqual(['overcast'])
    expect(kinds([45, 48])).toEqual(['fog'])
    expect(kinds([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82])).toEqual(['rain'])
    expect(kinds([71, 73, 75, 77, 85, 86])).toEqual(['snow'])
    expect(kinds([95, 96, 97, 99])).toEqual(['storm'])
  })
  test('light and heavy', () => {
    expect([51, 57, 61, 66, 80, 71, 77, 85].some((c) => skyOf(c, 0).heavy)).toBe(false)
    expect([63, 65, 67, 81, 82, 73, 75, 86, 95].every((c) => skyOf(c, 0).heavy)).toBe(true)
  })
  test('any other code is told by the clouds', () => {
    expect([[10, 5], [10, 60], [10, 95]].map(([c, k]) => skyOf(c!, k!).kind)).toEqual(['clear', 'cloudy', 'overcast'])
    for (let c = 0; c < 100; c++) expect(WEATHER_KINDS).toContain(skyOf(c, 50).kind)
  })
})
