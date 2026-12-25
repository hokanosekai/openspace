import { describe, expect, test } from 'bun:test'

import { allDay, blendAt, DAY_LIGHT, dayOf, HALF_WINDOW, lightAt, lightKey, lit, moonT, phaseNow, phaseOfMinute, sunT } from './daycycle'

const hm = (h: number, m = 0) => h * 60 + m

describe('phases', () => {
  test('night 21:00 to 6:00, dawn 6 to 8, day 8 to 18, dusk 18 to 21', () => {
    expect([0, hm(3), hm(5, 59), hm(6), hm(7, 59), hm(8), hm(13), hm(17, 59), hm(18), hm(20, 59), hm(21), hm(23, 59)].map((m) => phaseOfMinute(m))).toEqual(
      ['night', 'night', 'night', 'dawn', 'dawn', 'day', 'day', 'day', 'dusk', 'dusk', 'night', 'night'],
    )
  })
  test('away from a boundary the blend is a single phase', () => {
    for (const [m, p] of [[hm(3), 'night'], [hm(7), 'dawn'], [hm(13), 'day'], [hm(19, 30), 'dusk'], [hm(23), 'night']] as const) expect(blendAt(m)).toEqual({ a: p, b: p, k: 0 })
  })
  test('each boundary blends over 30 minutes, centred on it', () => {
    expect(HALF_WINDOW * 2).toBe(30)
    expect(blendAt(hm(5, 45))).toEqual({ a: 'night', b: 'dawn', k: 0 })
    expect(blendAt(hm(6))).toEqual({ a: 'night', b: 'dawn', k: 0.5 })
    expect(blendAt(hm(6, 14)).k).toBeCloseTo(29 / 30)
    expect(blendAt(hm(6, 15))).toEqual({ a: 'dawn', b: 'dawn', k: 0 })
    expect(blendAt(hm(8))).toEqual({ a: 'dawn', b: 'day', k: 0.5 })
    expect(blendAt(hm(18))).toEqual({ a: 'day', b: 'dusk', k: 0.5 })
    expect(blendAt(hm(21, 10))).toMatchObject({ a: 'dusk', b: 'night' })
    expect(blendAt(hm(21, 10)).k).toBeCloseTo(25 / 30)
  })
  test('the HUD shows the phase the blend is closer to; minutes wrap around midnight', () => {
    expect([hm(5, 50), hm(6, 5), hm(21, 20), hm(12)].map((m) => phaseNow(m))).toEqual(['night', 'dawn', 'night', 'day'])
    expect(blendAt(hm(3) + 1440)).toEqual(blendAt(hm(3)))
    expect(blendAt(-1)).toEqual(blendAt(1439))
  })
})

describe('light', () => {
  test('the four phases have their own sky, tint and night factor', () => {
    const l = [hm(3), hm(7), hm(13), hm(19, 30)].map((m) => lightAt(m))
    expect(l.map((x) => x.night)).toEqual([1, 0.25, 0, 0.4])
    expect(new Set(l.map((x) => x.top)).size).toBe(4)
    expect(lightAt(hm(13)).mul).toEqual([1, 1, 1])
    expect(lightAt(hm(3)).mul[2]).toBeGreaterThan(lightAt(hm(3)).mul[0])
    expect(lightAt(hm(19, 30)).mul[2]).toBeLessThan(lightAt(hm(19, 30)).mul[0])
    expect(DAY_LIGHT).toEqual(lightAt(hm(12)))
  })
  test('a blend is halfway between its two phases at the boundary', () => {
    const mid = lightAt(hm(8))
    expect(mid.night).toBeCloseTo(0.125)
    expect(mid.mul[1]).toBeCloseTo(0.965)
  })
  test('the key changes with the step of a blend, never within one', () => {
    expect(lightKey(hm(13))).toBe(lightKey(hm(14)))
    expect(lightKey(hm(13))).not.toBe(lightKey(hm(3)))
    const keys = new Set<number>()
    for (let m = hm(5, 45); m < hm(6, 15); m++) keys.add(lightKey(m))
    expect(keys.size).toBe(7)
    expect(lightKey(hm(6, 14))).not.toBe(lightKey(hm(6, 16)))
  })
  test('sun and moon arcs: the sun from 6:00 to 18:00, the moon from 18:00 to 6:00', () => {
    expect([hm(5), hm(6), hm(12), hm(18), hm(19)].map((m) => sunT(m))).toEqual([null, 0, 0.5, 1, null])
    expect([hm(12), hm(18), hm(0), hm(5, 59), hm(6, 1)].map((m) => moonT(m))).toEqual([null, 0, 0.5, 0.9986111111111111, null])
  })
  test('lit() divides by the tint and clamps, so a baked pixel survives the tint', () => {
    expect(lit('#102030', [0.5, 0.5, 0.5])).toBe('#204060')
    expect(lit('#ffffff', [0.5, 0.5, 0.5])).toBe('#ffffff')
    expect(lit('#336699', [1, 1, 1])).toBe('#336699')
  })
})

describe('the day of a place', () => {
  const PHASES = ['night', 'dawn', 'day', 'dusk'] as const
  // the phases in the order they come from noon, and the largest step of the light between two minutes
  const turn = (d: ReturnType<typeof dayOf>) => {
    const seen: string[] = []
    let jump = 0
    for (let i = 0; i < 1440; i++) {
      const m = (d.day + i) % 1440, p = phaseOfMinute(m, d)
      if (seen.at(-1) !== p) seen.push(p)
      jump = Math.max(jump, Math.abs(lightAt(m, d).night - lightAt(m + 1, d).night))
    }
    return { seen, jump }
  }
  test('dawn and dusk stand around the real sunrise and sunset', () => {
    const d = dayOf(hm(8, 15), hm(15, 56)) // Berlin at Christmas
    expect([hm(7, 40), hm(8, 15), hm(12), hm(15, 30), hm(17)].map((m) => phaseOfMinute(m, d))).toEqual(['night', 'dawn', 'day', 'dusk', 'night'])
    expect([sunT(hm(8, 15), d), sunT(hm(15, 56), d), sunT(hm(17), d), moonT(hm(12), d)]).toEqual([0, 1, null, null])
  })
  test('whatever the hours, short or across midnight, the four phases follow each other and the light never jumps', () => {
    for (let rise = 0; rise < 1440; rise += 97) for (const light of [2, 20, 60, 130, 300, 720, 1100, 1330, 1400, 1438]) {
      const { seen, jump } = turn(dayOf(rise, (rise + light) % 1440))
      expect([rise, light, seen]).toEqual([rise, light, ['day', 'dusk', 'night', 'dawn']])
      expect(jump).toBeLessThan(0.13)
    }
    expect(PHASES.length).toBe(4)
  })
  test('a day without a sunset, a night without a sunrise', () => {
    for (const m of [0, hm(6), hm(12), hm(21)]) {
      expect(phaseNow(m, allDay('day'))).toBe('day')
      expect(phaseNow(m, allDay('night'))).toBe('night')
      expect([moonT(m, allDay('day')), sunT(m, allDay('night'))]).toEqual([null, null])
    }
  })
})
