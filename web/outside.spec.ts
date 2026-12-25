import { describe, expect, test } from 'bun:test'

import { FIXED_DAY } from './daycycle'
import { forcedOf, outsideOf, readingText } from './outside'

const NONE = forcedOf('')
const BERLIN = { name: 'Berlin', lat: 52.5, lon: 13.4 }
const at = (m: number, d = 15) => new Date(2026, m - 1, d, 9)

describe('the parameters of the page', () => {
  test('weather, season and date; a wrong one is ignored', () => {
    expect(forcedOf('?weather=heavy-snow&season=autumn')).toMatchObject({ weather: { kind: 'snow', heavy: true }, season: 'autumn', date: null })
    expect(forcedOf('?weather=storm').weather).toEqual({ kind: 'storm', heavy: true })
    expect(forcedOf('?date=2026-06-21').date?.getMonth()).toBe(5)
    for (const q of ['?weather=hail&season=monsoon&date=tomorrow', '?date=2026-02-31', '?weather=__proto__&season=toString']) expect(forcedOf(q)).toEqual(NONE)
  })
})

describe('outside', () => {
  test('nothing known: the fixed hours, the seasons of the north, a clear sky', () => {
    expect(outsideOf(null, at(1), NONE)).toEqual({ day: FIXED_DAY, season: 'winter', snow: false, festive: false, sky: { kind: 'clear', heavy: false } })
  })
  test('a place gives its own sun: a longer day in June than in December', () => {
    const span = (m: number) => { const d = outsideOf({ place: BERLIN, reading: null }, at(m), NONE).day; return (d.set - d.rise + 1440) % 1440 }
    expect(span(6)).toBeGreaterThan(16 * 60)
    expect(span(12)).toBeLessThan(8 * 60)
  })
  test('the polar day and the polar night', () => {
    const day = (m: number) => outsideOf({ place: { name: 'T', lat: 69.6, lon: 19 }, reading: null }, at(m, 21), NONE).day.all
    expect([day(6), day(12), day(3)]).toEqual(['day', 'night', undefined])
  })
  test('the reading makes the sky and the snow on the ground, a forced weather wins', () => {
    const w = { place: BERLIN, reading: { kind: 'cloudy', heavy: false, temp: -2, snow: true } } as const
    expect(outsideOf(w, at(1), NONE)).toMatchObject({ snow: true, sky: { kind: 'cloudy' } })
    expect(outsideOf(w, at(1), forcedOf('?weather=rain'))).toMatchObject({ snow: false, sky: { kind: 'rain', heavy: false } })
    expect(outsideOf(null, at(6), forcedOf('?weather=snow&date=2026-12-24'))).toMatchObject({ snow: true, season: 'winter', festive: true })
  })
  test('what the page says', () => {
    expect(readingText('Rennes', { kind: 'rain', heavy: true, temp: 7, snow: false })).toBe('Rennes 7° heavy rain')
    expect(readingText('Rennes', { kind: 'storm', heavy: true, temp: 19, snow: false })).toBe('Rennes 19° storm')
  })
})
