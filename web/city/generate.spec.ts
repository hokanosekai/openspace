import { describe, expect, test } from 'bun:test'

import { FLOOR } from './brush'
import { CURB, HALF, ROADS_X, ROADS_Y } from './ground'
import { authored, blockGround, blocksIn, cameraSide, CITY_TOP, generate, inside } from './generate'

const ALL = ROADS_X.slice(1).flatMap((_, i) => ROADS_Y.slice(1).map((_2, j) => [i, j] as const)).filter(([i, j]) => !authored(i, j))

describe('generated blocks', () => {
  test('the same block is always the same', () => {
    for (const [i, j] of ALL) expect(generate(i, j)).toEqual(generate(i, j))
  })
  test('the camera side holds only squares, car parks, courts and shops of one storey', () => {
    let low = 0
    for (const [i, j] of ALL) {
      const b = generate(i, j)
      if (!cameraSide(i, j)) { expect(b.kind).toBe('tall'); continue }
      low++
      expect(b.houses).toEqual([])
      expect(['square', 'carpark', 'court', 'shops']).toContain(b.kind)
      for (const s of b.shops) expect(s.x1 - s.x0).toBeLessThan(5)
    }
    expect(low).toBeGreaterThan(20)
    expect(new Set(ALL.filter(([i, j]) => cameraSide(i, j)).map(([i, j]) => generate(i, j).kind)).size).toBe(4)
  })
  test('two blocks of the camera side that touch are never alike', () => {
    for (const [i, j] of ALL) {
      if (!cameraSide(i, j)) continue
      for (const [a, b] of [[i + 1, j], [i, j + 1], [i + 1, j + 1], [i + 1, j - 1]] as const) {
        if (ALL.some(([p, q]) => p === a && q === b) && cameraSide(a, b)) expect(generate(a, b).kind).not.toBe(generate(i, j).kind)
      }
    }
  })
  test('nothing generated stands higher than the canvas of the city takes', () => {
    for (const [i, j] of ALL) for (const h of generate(i, j).houses) expect((h.x0 + h.y0) * 6 - h.f * FLOOR - 64).toBeGreaterThanOrEqual(CITY_TOP)
  })
  test('generated buildings keep inside their block: none on a road, none into another', () => {
    for (const [i, j] of ALL) {
      const { houses, shops } = generate(i, j), all = [...houses, ...shops], k = inside(i, j)
      for (const a of all) {
        expect(a.x0 >= k.x0 - 0.01 && a.x1 <= k.x1 + 0.01 && a.y0 >= k.y0 - 0.01 && a.y1 <= k.y1 + 0.01).toBe(true)
        for (const r of ROADS_X) expect(a.x1 <= r - HALF - CURB || a.x0 >= r + HALF + CURB).toBe(true)
        for (const b of all) if (a !== b) expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true)
      }
    }
  })
  test('the blocks of the plan are left to it', () => {
    expect(ALL.length).toBe((ROADS_X.length - 1) * (ROADS_Y.length - 1) - 10)
    expect(blockGround(8, 8)).toBeNull()
    expect(blockGround(8, 33)).toBeNull()
    expect(blockGround(56, 33)).not.toBeNull()
  })
  test('a larger buffer shows every block a smaller one shows, and more', () => {
    const small = blocksIn(500, 900, 256, 640), large = blocksIn(1280, 1076, 646, 640)
    for (const b of small) expect(large).toContainEqual(b)
    expect(large.length).toBeGreaterThan(small.length)
  })
})
