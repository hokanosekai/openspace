import { describe, expect, test } from 'bun:test'

import { lightAt } from '../daycycle'
import { RD, RW } from '../layout'
import { Brush, type Look } from './brush'
import { CITY_END, CURB, ground, groundAt, HALF, Lights, ROADS_X, ROADS_Y } from './ground'
import { HOUSES, LAMPS, PROPS, SHOPS } from './plan'
import { lookOf } from './view'

const DAY: Look = { mul: [1, 1, 1], glow: 0, haze: [176, 222, 246], share: 0, shutters: false }
const onRoad = (v: number, roads: readonly number[], half: number): boolean => roads.some((r) => Math.abs(v - r) < half)
const boxes = [...HOUSES, ...SHOPS]

describe('plan', () => {
  test('no two buildings overlap', () => {
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!
      expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true)
    }
  })
  test('no building stands on a road or its kerb, or on our plot', () => {
    for (const b of boxes) {
      for (const r of ROADS_X) expect(b.x1 <= r - HALF - CURB || b.x0 >= r + HALF + CURB).toBe(true)
      for (const r of ROADS_Y) expect(b.y1 <= r - HALF - CURB || b.y0 >= r + HALF + CURB).toBe(true)
      expect(b.x1 <= 0 || b.x0 >= RW || b.y1 <= 0 || b.y0 >= RD).toBe(true)
    }
  })
  test('nothing tall stands on the camera side', () => {
    for (const h of HOUSES) expect(h.x0 > 18 || h.y0 > 19).toBe(false)
  })
  test('nothing of the plan stands on a road, and no car or person stays on the four streets around us', () => {
    const streets = { x: [-5.175, 20.575], y: [-5.175, 21.575] }
    for (const p of PROPS) {
      expect(onRoad(p.x, ROADS_X, HALF) && p.t !== 'car').toBe(false)
      expect(onRoad(p.y, ROADS_Y, HALF) && p.t !== 'car').toBe(false)
      if (p.t === 'car') expect(onRoad(p.axis === 'y' ? p.x : p.y, p.axis === 'y' ? streets.x : streets.y, HALF)).toBe(false)
      if (p.t === 'man') expect(p.x > 2 && p.x < 16 && p.y > 26).toBe(true) // only the one in the square
    }
  })
})

describe('ground', () => {
  test('the two streets before us and the two behind are roads, our pavement is around the building', () => {
    for (const [x, y] of [[20.575, 8], [8, 21.575], [-5.175, 8], [8, -5.175]] as const) expect(groundAt(x, y)).toMatch(/#4a4d5a|#e6dfb8/)
    for (const [x, y] of [[8, 17.5], [16.5, 8], [-1, 8], [8, -1]] as const) expect(['#bfb9aa', '#c8c2b4']).toContain(groundAt(x, y))
  })
  test('the crossings are behind us only', () => {
    const colours = (y: number) => new Set(Array.from({ length: 40 }, (_, i) => groundAt(-7 + i * 0.1, y)))
    expect(colours(-2.4).has('#d6d3c8')).toBe(true)
    expect(colours(19).has('#d6d3c8')).toBe(false)
  })
  test('a crossing is drawn whole or not at all, at every road of the grid', () => {
    const lo = HALF + CURB + 0.1, hi = HALF + CURB + 1.5
    const stripe = (c: string): boolean => c === '#d6d3c8'
    const painted: string[] = [], cut: string[] = []
    for (const rx of ROADS_X) for (const ry of ROADS_Y) for (const side of [-1, 1]) for (const along of ['x', 'y'] as const) {
      // the band across one road, `side` of the other: one point in the middle of each stripe, at places all along the band
      const hits: boolean[] = []
      for (let k = -HALF + 0.02; k < HALF; k += 0.05) {
        if ((Math.floor((k + 9) * 2.2) & 1) !== 1) continue
        for (let o = lo + 0.02; o < hi; o += 0.1) hits.push(stripe(along === 'x' ? groundAt(rx + k, ry + side * o) : groundAt(rx + side * o, ry + k)))
      }
      const name = `${rx},${ry} ${along}${side}`
      if (hits.every((h) => h)) painted.push(name)
      else if (hits.some((h) => h)) cut.push(name)
    }
    expect(cut.slice(0, 5)).toEqual([])
    // those of the four streets around us, behind, stay
    for (const name of ['-5.175,-5.175 x1', '-5.175,-5.175 y1', '-5.175,-5.175 x-1', '-5.175,-5.175 y-1']) expect(painted).toContain(name)
  })
  test('the roads go on every 24 cells, on both sides', () => {
    for (const roads of [ROADS_X, ROADS_Y]) for (let i = 1; i < roads.length; i++) expect(Math.abs(roads[i]! - roads[i - 1]! - 24)).toBeLessThan(2.8)
    expect(groundAt(44.575, 60)).toMatch(/#4a4d5a|#e6dfb8/)
  })
  test('a lamp lights the ground under it and around it, a shop window the pavement before it', () => {
    const l = new Lights([[0, 0]], [[10, 12, 0, 4]])
    expect([l.at(0.2, 0.2, 0), l.at(2, 0, 0), l.at(2.6, 0, 1), l.at(2.6, 0, 0), l.at(4, 0, 1)]).toEqual([2, 1, 1, 0, 0])
    expect([l.at(10.5, 2, 0), l.at(11.5, 2, 0), l.at(11.5, 2, 1), l.at(13, 2, 1)]).toEqual([1, 0, 1, 0])
  })
  test('a pool of light never makes a pixel darker than without the lamp, from dusk to night and at dawn', () => {
    const lum = (b: Brush, i: number): number => 0.3 * (b.buf[i] as number) + 0.59 * (b.buf[i + 1] as number) + 0.11 * (b.buf[i + 2] as number)
    const lamps = new Lights(LAMPS, [[16, 18, -4, 14], [-4, 14, 18, 20]])
    const minutes = [...Array.from({ length: 17 }, (_, i) => 16 * 60 + i * 30), 0, 3 * 60, ...Array.from({ length: 11 }, (_, i) => 4 * 60 + i * 30)]
    for (const weather of ['clear', 'storm'] as const) {
      for (const m of minutes) {
        const look = lookOf(lightAt(m), weather, m)
        const lit = new Brush(300, 420, 150, 340, look), unlit = new Brush(300, 420, 150, 340, look)
        ground(lit, lamps)
        ground(unlit, new Lights([], []))
        let darker = 0, brighter = 0
        for (let i = 0; i < lit.buf.length; i += 4) {
          const d = lum(lit, i) - lum(unlit, i)
          if (d < -0.5) darker++
          else if (d > 0.5) brighter++
        }
        expect([weather, m, darker]).toEqual([weather, m, 0])
        if (look.glow === 1) expect(brighter).toBeGreaterThan(1000)
      }
    }
  })
  test('a pool comes up with the darkness: faint while the light is still there, the lit colour itself at full night', () => {
    const paint = { day: '#c8c2b4', lit: [196, 163, 112], pool: true } as const
    const at = (m: number) => { const look = lookOf(lightAt(m), 'clear', m); const b = new Brush(2, 1, 0, 0, look); b.put(0, 0, paint); b.put(1, 0, paint.day); return [0, 4].map((i) => [...b.buf.slice(i, i + 3)]) as [number[], number[]] }
    const [dusk, around] = at(19 * 60 + 30)
    expect(dusk[0]! - around[0]!).toBeGreaterThan(0)
    expect(dusk[0]! - around[0]!).toBeLessThan(around[0]! * 0.12)
    expect(at(23 * 60)[0]).toEqual([...paint.lit])
  })
  test('the ground ends in the haze and covers every pixel nearer than that', () => {
    const b = new Brush(300, 500, 150, 420, DAY)
    ground(b, new Lights([], []))
    const alpha = (y: number) => Array.from({ length: b.w }, (_, x) => b.buf[(y * b.w + x) * 4 + 3]!)
    const end = b.oy + 6 + CITY_END * 6
    expect(alpha(end - 45).every((a) => a === 0)).toBe(true)
    for (const y of [end + 1, end + 80, 499]) expect(alpha(y).every((a) => a === 255)).toBe(true)
  })
})
