import { describe, expect, test } from 'bun:test'

import { Doors, DOORS_KEEP_MS, DOORS_MS } from './doors'

const run = (d: Doors, ms: number, busy: boolean) => { for (let t = 0; t < ms; t += 100) d.step(100, busy) }

describe('Doors', () => {
  test('open in 300 ms, in three steps', () => {
    const d = new Doors()
    const seen = [d.open]
    for (let i = 0; i < 4; i++) { d.step(100, true); seen.push(d.open) }
    expect(seen.map((v) => Math.round(v * 3))).toEqual([0, 1, 2, 3, 3])
    expect(d.open).toBe(1)
  })
  test('stay open 400 ms after the last one, then close in 300 ms', () => {
    const d = new Doors()
    run(d, DOORS_MS, true)
    run(d, DOORS_KEEP_MS, false)
    expect(d.open).toBe(1)
    d.step(100, false)
    expect(d.open).toBeLessThan(1)
    run(d, 200, false)
    expect(d.open).toBe(0)
  })
  test('a second person keeps them open', () => {
    const d = new Doors()
    run(d, DOORS_MS, true)
    run(d, 300, false)
    run(d, 100, true)
    run(d, DOORS_KEEP_MS, false)
    expect(d.open).toBe(1)
  })
  test('somebody who comes while they close opens them again from where they are', () => {
    const d = new Doors()
    run(d, DOORS_MS, true)
    run(d, DOORS_KEEP_MS + 100, false)
    d.step(100, true)
    expect(d.open).toBe(1)
  })
  test('one long step (a hidden tab) does the same', () => {
    const d = new Doors()
    d.step(5000, true)
    expect(d.open).toBe(1)
    d.step(5000, false)
    expect(d.open).toBe(0)
  })
  test('reduced motion: open or shut, nothing between', () => {
    const d = new Doors(true)
    d.step(100, true)
    expect(d.open).toBe(1)
    run(d, DOORS_KEEP_MS, false)
    expect(d.open).toBe(1)
    d.step(100, false)
    expect(d.open).toBe(0)
  })
  test('reset has no movement', () => {
    const d = new Doors()
    d.reset(true)
    expect(d.open).toBe(1)
    d.reset(false)
    expect(d.open).toBe(0)
  })
})
