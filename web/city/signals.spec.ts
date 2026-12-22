import { describe, expect, test } from 'bun:test'

import { CURB, HALF, ROADS_X, ROADS_Y, WALK } from './ground'
import { LAMPS, PROPS } from './plan'
import { AMBER, CLEAR, CYCLE, GREEN, greenStart, JUNCTIONS, signalAt, type Axis } from './signals'

const T0 = 1_700_000_000_000
const other = (a: Axis): Axis => (a === 'x' ? 'y' : 'x')

describe('signals', () => {
  test('the four intersections around the building have lights, on a cycle of 25 to 30 s', () => {
    expect(JUNCTIONS.map((j) => `${j.x},${j.y}`).sort()).toEqual(['-5.175,-5.175', '-5.175,21.575', '20.575,-5.175', '20.575,21.575'])
    for (const j of JUNCTIONS) expect(ROADS_X.includes(j.x as never) && ROADS_Y.includes(j.y as never)).toBe(true)
    expect(CYCLE).toBeGreaterThanOrEqual(25)
    expect(CYCLE).toBeLessThanOrEqual(30)
    expect(CYCLE).toBe(2 * (GREEN + AMBER + CLEAR))
  })
  test('one way at most is green or amber, and both are red for a clearance time between them', () => {
    JUNCTIONS.forEach((_, j) => {
      const runs: { s: string; n: number }[] = []
      for (let i = 0; i < 10 * CYCLE * 4; i++) {
        const t = T0 + i * 100, x = signalAt(j, 'x', t), y = signalAt(j, 'y', t)
        expect(x === 'red' || y === 'red').toBe(true)
        const s = `${x} ${y}`
        if (runs.at(-1)?.s === s) runs.at(-1)!.n++
        else runs.push({ s, n: 1 })
      }
      const full = runs.slice(1, -1)
      const next: Record<string, string> = { 'green red': 'amber red', 'amber red': 'red red', 'red green': 'red amber', 'red amber': 'red red' }
      full.forEach((r, i) => {
        if (i + 1 < full.length && r.s !== 'red red') expect(full[i + 1]!.s).toBe(next[r.s]!)
        expect(r.n).toBe((r.s === 'red red' ? CLEAR : r.s.includes('amber') ? AMBER : GREEN) * 10)
      })
    })
  })
  test('the intersections do not change all together', () => {
    const changes = JUNCTIONS.map((_, j) => Array.from({ length: CYCLE * 10 }, (__, i) => signalAt(j, 'x', T0 + i * 100)).join())
    expect(new Set(changes).size).toBe(4)
  })
  test('the green of a way starts where greenStart says', () => {
    JUNCTIONS.forEach((_, j) => {
      for (const a of ['x', 'y'] as const) {
        for (let i = 0; i < 70; i++) {
          const t = T0 / 1000 + i * 0.9, g = greenStart(j, a, t)
          expect(g).toBeLessThanOrEqual(t)
          expect(t - g).toBeLessThan(CYCLE)
          expect(signalAt(j, a, g * 1000 + 50)).toBe('green')
          expect(signalAt(j, a, g * 1000 - 50)).toBe('red')
          expect(signalAt(j, other(a), g * 1000 + 50)).toBe('red')
        }
      }
    })
  })
  test('each post stands on the pavement at a corner of its intersection, clear of the walking lines, the trees and the lamps', () => {
    const walks = { x: [-8.6, -7.7, 17.7, 18.1], y: [-8.6, -7.7, 18.7, 19.1] } // the x of the walking lines along y, the y of those along x
    for (const j of JUNCTIONS) {
      const [px, py] = j.post, ax = Math.abs(px - j.x), ay = Math.abs(py - j.y)
      expect(Math.min(ax, ay)).toBeGreaterThan(HALF + CURB)
      expect(Math.min(ax, ay)).toBeLessThan(HALF + CURB + WALK) // on the pavement of one of its roads, off the other
      for (const w of walks.x) expect(Math.abs(px - w)).toBeGreaterThan(0.3)
      for (const w of walks.y) expect(Math.abs(py - w)).toBeGreaterThan(0.3)
      for (const p of PROPS) expect(Math.hypot(p.x - px, p.y - py)).toBeGreaterThan(1)
      for (const [x, y] of LAMPS) expect(Math.hypot(x - px, y - py)).toBeGreaterThan(1)
    }
  })
})
