import { describe, expect, test } from 'bun:test'

import { FADE_GAP_MS, FADE_MS, Fades } from './fade'

describe('Fades', () => {
  test('a key seen for the first time is at its state at once, on or off', () => {
    const f = new Fades()
    expect(f.level('a', true, 1000)).toBe(1)
    expect(f.level('b', false, 1000)).toBe(0)
  })
  test('an island that appears fades in over FADE_MS', () => {
    const f = new Fades()
    f.level('a', false, 1000)
    expect(f.level('a', true, 1100)).toBeCloseTo(100 / FADE_MS)
    expect(f.level('a', true, 1200)).toBeCloseTo(200 / FADE_MS)
    expect(f.level('a', true, 1000 + FADE_MS)).toBe(1)
    expect(f.level('a', true, 1000 + FADE_MS + 100)).toBe(1)
  })
  test('one that goes fades out, and can turn back half way', () => {
    const f = new Fades()
    f.level('a', true, 1000)
    expect(f.level('a', false, 1100)).toBeCloseTo(1 - 100 / FADE_MS)
    expect(f.level('a', true, 1200)).toBeCloseTo(1 - 100 / FADE_MS + 100 / FADE_MS)
    f.level('a', false, 1300)
    expect(f.level('a', false, 1300 + FADE_MS)).toBe(0)
  })
  test('a key nobody asked about for a while (a floor off screen) jumps to its state', () => {
    const f = new Fades()
    f.level('a', false, 1000)
    expect(f.level('a', true, 1000 + FADE_GAP_MS + 1)).toBe(1)
  })
  test('a clock that goes back does not fade, it jumps', () => {
    const f = new Fades()
    f.level('a', true, 5000)
    expect(f.level('a', false, 4000)).toBe(0)
  })
  test('reset puts every key back at its state at once', () => {
    const f = new Fades()
    f.level('a', false, 1000)
    f.reset()
    expect(f.level('a', true, 1100)).toBe(1)
  })
})
