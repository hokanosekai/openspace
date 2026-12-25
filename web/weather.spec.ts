import { describe, expect, test } from 'bun:test'

import type { WeatherKind } from '../shared/sky'
import { FLASH_MS, LIGHTNING_MIN, LIGHTNING_SPAN, Lightning, dropAt, fallCount, flakeAt } from './weather'

describe('rain', () => {
  test('nothing falls from a dry sky; more falls when it is heavy', () => {
    const n = (kind: WeatherKind, heavy = false) => fallCount({ kind, heavy })
    expect((['clear', 'cloudy', 'overcast', 'fog'] as const).map((k) => n(k))).toEqual([0, 0, 0, 0])
    expect(n('rain')).toBeLessThan(n('rain', true))
    expect(n('rain', true)).toBeLessThan(n('storm', true))
    expect(n('snow')).toBeLessThan(n('snow', true))
  })
  test('a flake stays in the box and comes down slower than a drop', () => {
    for (let i = 0; i < 110; i++) for (const t of [0, 5000, 1_234_567]) {
      const f = flakeAt(i, t, 320, 180)
      expect(f.x >= 0 && f.x < 320 && f.y >= 0 && f.y < 180).toBe(true)
    }
    const fell = (f: typeof dropAt) => f(3, 1000, 320, 1_000_000).y - f(3, 0, 320, 1_000_000).y
    expect(fell(flakeAt)).toBeGreaterThan(0)
    expect(fell(flakeAt)).toBeLessThan(fell(dropAt))
  })
  test('a drop is deterministic, stays in the box, falls over time and falls slower when asked', () => {
    const a = dropAt(3, 1000, 320, 180), b = dropAt(3, 1000, 320, 180)
    expect(a).toEqual(b)
    for (let i = 0; i < 70; i++) for (const t of [0, 5000, 123456]) {
      const d = dropAt(i, t, 320, 180)
      expect(d.x).toBeGreaterThanOrEqual(0)
      expect(d.x).toBeLessThan(320)
      expect(d.y).toBeGreaterThanOrEqual(0)
      expect(d.y).toBeLessThan(180)
    }
    expect(dropAt(3, 1100, 320, 180).y).not.toBe(a.y)
    const fast = (dropAt(3, 200, 320, 1_000_000).y - dropAt(3, 0, 320, 1_000_000).y)
    const slow = (dropAt(3, 200, 320, 1_000_000, true).y - dropAt(3, 0, 320, 1_000_000, true).y)
    expect(slow).toBeLessThan(fast)
  })
})

describe('Lightning', () => {
  test('no flash outside a storm or with reduced motion', () => {
    const l = new Lightning()
    for (let t = 0; t < 200_000; t += 100) expect(l.tick(t, false, false, () => 0)).toBe(false)
    for (let t = 0; t < 200_000; t += 100) expect(l.tick(t, true, true, () => 0)).toBe(false)
  })
  test('one flash of about 120 ms every 20 to 40 s, never overlapping', () => {
    const l = new Lightning()
    const flashes: number[] = []
    let was = false
    for (let t = 0; t < 200_000; t += 20) {
      const on = l.tick(t, true, false, () => 0.5)
      if (on && !was) flashes.push(t)
      if (on && flashes.length > 0) expect(t - flashes.at(-1)!).toBeLessThan(FLASH_MS + 20)
      was = on
    }
    expect(flashes.length).toBeGreaterThanOrEqual(4)
    for (let i = 1; i < flashes.length; i++) {
      const gap = flashes[i]! - flashes[i - 1]!
      expect(gap).toBeGreaterThanOrEqual(LIGHTNING_MIN)
      expect(gap).toBeLessThanOrEqual(LIGHTNING_MIN + LIGHTNING_SPAN + 40)
    }
  })
  test('leaving the storm forgets the schedule', () => {
    const l = new Lightning()
    l.tick(0, true, false, () => 0)
    l.tick(100, false, false, () => 0)
    expect(l.tick(100_000, true, false, () => 0)).toBe(false)
  })
})

describe('Lightning sampled by the 100 ms loop', () => {
  test('every flash is on for at least one sample, whatever the sampling step', () => {
    for (const step of [100, 130, 500]) {
      const l = new Lightning()
      let on = 0, was = false
      for (let t = 0; t < 300_000; t += step) {
        const f = l.tick(t, true, false, () => 0.5)
        if (f && !was) on++
        was = f
      }
      // the schedule fires every 30 s: 10 flashes in 300 s, each seen
      expect(on).toBeGreaterThanOrEqual(9)
    }
  })
})
