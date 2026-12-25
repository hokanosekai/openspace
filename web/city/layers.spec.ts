import { describe, expect, test } from 'bun:test'

import { Brush, type Look } from './brush'
import { drawCity, drawFront, drawHorizon, HORIZON_BASE, sortIso, standing, type Area } from './layers'
import { HOUSES } from './plan'

const DAY: Look = { mul: [1, 1, 1], glow: 0, haze: [176, 222, 246], share: 0.36, shutters: false, season: 'summer', snow: false, fog: false }
const NIGHT: Look = { mul: [0.56, 0.62, 0.86], glow: 1, haze: [38, 50, 98], share: 0.36, shutters: true, season: 'summer', snow: false, fog: false }
const DUSK: Look = { mul: [1, 0.82, 0.7], glow: 0.71, haze: [255, 138, 92], share: 0.36, shutters: false, season: 'summer', snow: false, fog: false }
const SMALL: Area = { w: 500, h: 883, ox: 256, oy: 640 }
const px = (buf: Uint8ClampedArray, a: Area, x: number, y: number) => [...buf.slice((y * a.w + x) * 4, (y * a.w + x) * 4 + 4)]

describe('layers', () => {
  test('the order of the painter puts what is behind first', () => {
    const near = { x0: 4, x1: 6, y0: 4, y1: 6 }, far = { x0: 0, x1: 2, y0: 0, y1: 2 }, left = { x0: 0, x1: 2, y0: 4, y1: 6 }
    expect(sortIso([near, left, far])).toEqual([far, left, near])
  })
  test('the same input draws the same picture, and day, dusk and night differ', () => {
    const hashes = [DAY, DUSK, NIGHT].map((look) => [Bun.hash(drawCity(SMALL, look).buf), Bun.hash(drawCity(SMALL, look).buf)])
    for (const [a, b] of hashes) expect(a).toBe(b)
    expect(new Set(hashes.map(([a]) => a)).size).toBe(3)
  })
  test('a small page shows the middle of a large one: the city does not depend on the page', () => {
    const large: Area = { w: 900, h: 1000, ox: 456, oy: 640 }
    const a = drawCity(SMALL, NIGHT).buf, b = drawCity(large, NIGHT).buf
    let differ = 0
    for (let y = 0; y < SMALL.h; y++) for (let x = 0; x < SMALL.w; x++) if (px(a, SMALL, x, y).join() !== px(b, large, x + 200, y).join()) differ++
    expect(differ).toBe(0)
  })
  test('no sky shows under the end of the city on the largest page, from the hall and from floor 12', () => {
    const v = { w: 1280, h: 720, ox: 646, oy: 284 }
    const city: Area = { w: v.w, h: v.h - v.oy + 640, ox: v.ox, oy: 640 }, far: Area = { w: v.w, h: v.h - v.oy + 260, ox: v.ox, oy: 260 }
    const c = drawCity(city, DAY).buf, h = drawHorizon(far, DAY)
    for (const floor of [0, 12]) {
      let holes = 0
      for (let y = Math.max(0, v.oy + HORIZON_BASE + 26 * floor); y < v.h; y++) {
        for (let x = 0; x < v.w; x++) {
          const cy = y - v.oy - 52 * floor + city.oy, hy = y - v.oy - 26 * floor + far.oy
          const ground = cy >= 0 && c[(cy * city.w + x) * 4 + 3] === 255, horizon = hy >= 0 && h[(hy * far.w + x) * 4 + 3] === 255
          if (!ground && !horizon) holes++
        }
      }
      expect(holes).toBe(0)
    }
  })
  test('the pavement is where the facade of the hall stands', () => {
    const c = drawCity(SMALL, DAY).buf, b = new Brush(1, 1, SMALL.ox, SMALL.oy, DAY)
    const pavement = [[191, 185, 170], [200, 194, 180]].map(String)
    for (const gx of [1, 5, 9, 13]) expect(pavement).toContain(String(px(c, SMALL, b.X(gx, 17.6), b.Y(gx, 17.6, -6)).slice(0, 3)))
  })
  test('the horizon takes the colour of the haze', () => {
    const a: Area = { w: 500, h: 300, ox: 256, oy: 260 }
    const day = drawHorizon(a, DAY), dusk = drawHorizon(a, DUSK)
    expect(px(day, a, 10, 299)).toEqual([165, 216, 241, 255]) // by day, over the haze of city.js, its own colours
    expect(px(dusk, a, 10, 299)[0]).toBeGreaterThan(px(dusk, a, 10, 299)[2]!)
    expect(px(day, a, 10, 0)[3]).toBe(0)
  })
  test('the cover says what stands on each pixel', () => {
    const { cover, corners } = drawCity(SMALL, DAY)
    const b = new Brush(1, 1, SMALL.ox, SMALL.oy, DAY), h = HOUSES[1]!
    const k = cover[b.Y(h.x1, (h.y0 + h.y1) / 2, 10) * SMALL.w + b.X(h.x1, (h.y0 + h.y1) / 2)]!
    expect(k).toBeGreaterThan(0)
    expect([corners[k * 2], corners[k * 2 + 1]]).toEqual([Math.fround(h.x1), Math.fround(h.y1)])
    expect(cover[b.Y(8, 17.6, -6) * SMALL.w + b.X(8, 17.6)]).toBe(0)
  })
  test('the camera side is drawn apart, and stays under the walls of our hall', () => {
    const buf = drawFront(SMALL, DAY)
    const b = new Brush(1, 1, SMALL.ox, SMALL.oy, DAY)
    let drawn = 0
    for (let y = 0; y < SMALL.h; y++) for (let x = b.X(0, 17); x < b.X(16, 0); x++) if (px(buf, SMALL, x, y)[3]) { drawn++; expect(y).toBeGreaterThan(SMALL.oy) }
    expect(drawn).toBeGreaterThan(0)
    expect(standing(SMALL).props.some((p) => p.front)).toBe(true)
  })
})
