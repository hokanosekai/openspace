import { describe, expect, test } from 'bun:test'

import { FLOOR_H } from '../facade'
import { ORIGIN } from '../layout'
import { at } from '../proj'
import { Brush, draw, FLOOR, hazeAt, rgb, shade, type Look } from './brush'
import { generate } from './generate'
import { ROADS_X, ROADS_Y } from './ground'
import { HOUSES, SHOPS } from './plan'

const LOOK: Look = { mul: [1, 1, 1], glow: 0, haze: [200, 100, 0], share: 0.36, shutters: false, season: 'summer', snow: false, fog: false }
const brush = (o: Partial<Look> = {}) => new Brush(40, 40, 20, 20, { ...LOOK, ...o })
const px = (b: Brush, x: number, y: number) => [...b.buf.slice((y * b.w + x) * 4, (y * b.w + x) * 4 + 4)]

describe('brush', () => {
  test('colours are read and shaded, and a draw is the same every time, in [0, 1)', () => {
    expect(rgb('#ff8000')).toEqual([255, 128, 0])
    expect(shade('#ff8000', 0.5)).toEqual([127, 64, 0])
    expect(draw(3, 4, 5)).toBe(draw(3, 4, 5))
    expect(draw(3, 4, 5)).not.toBe(draw(3, 4, 6))
    for (let i = 0; i < 200; i++) { const v = draw(i, -i); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1) }
  })
  test('the floor of the city is the floor of our facade', () => {
    expect(FLOOR).toBe(FLOOR_H)
  })
  test('a place on the grid lands where the room would put it, from the origin of the buffer', () => {
    const b = brush()
    const [x, y] = at(3, 5, 7)
    expect([b.X(3, 5), b.Y(3, 5, 7)]).toEqual([b.ox + x - ORIGIN.x, b.oy + y - ORIGIN.y])
  })
  test('every pixel is multiplied by the light', () => {
    const b = brush({ mul: [0.5, 0.25, 1] })
    b.put(1, 1, '#c8c8c8')
    expect(px(b, 1, 1)).toEqual([100, 50, 200, 255])
  })
  test('what glows goes from its day colour to its lit colour with the night, and keeps out of the light', () => {
    const paint = { day: '#646464', lit: '#c80000' }
    for (const [glow, want] of [[0, [50, 50, 50]], [1, [200, 0, 0]], [0.5, [125, 25, 25]]] as const) {
      const b = brush({ mul: [0.5, 0.5, 0.5], glow })
      b.put(1, 1, paint)
      expect(px(b, 1, 1).slice(0, 3)).toEqual([...want])
    }
  })
  test('haze pulls a pixel towards the colour of the sky, a glowing one less', () => {
    const b = brush({ glow: 1 })
    b.hz = 0.5
    b.put(1, 1, '#000000')
    b.put(2, 1, { day: '#000000', lit: '#000000' })
    expect(px(b, 1, 1).slice(0, 3)).toEqual([100, 50, 0])
    expect(px(b, 2, 1)[0]).toBeLessThan(px(b, 1, 1)[0]!)
    expect([0, -8, -12.96, -70, 40].map(hazeAt).map((v) => +v.toFixed(2))).toEqual([0, 0, 0.08, 0.88, 0])
  })
  test('a halo shows at night only, blends over what is there, and covers nothing', () => {
    const day = brush()
    day.halo(1, 1, '#ffffff')
    expect(px(day, 1, 1)).toEqual([0, 0, 0, 0])
    const b = brush({ glow: 0.5 })
    b.cover = new Uint16Array(b.w * b.h)
    b.item = 3
    b.put(1, 1, '#000000')
    b.item = 4
    b.halo(1, 1, '#c8c8c8')
    expect(px(b, 1, 1)).toEqual([100, 100, 100, 255])
    expect(b.cover[1 * b.w + 1]).toBe(3)
  })
  test('a halo never darkens what is under it', () => {
    const b = brush({ glow: 0.7 })
    b.put(1, 1, '#f0f0f0')
    b.halo(1, 1, '#d9a352')
    expect(px(b, 1, 1)).toEqual([240, 240, 240, 255])
    b.put(2, 1, '#202020')
    b.halo(2, 1, '#d9a352')
    expect(px(b, 2, 1)[0]).toBeGreaterThan(32)
  })
  test('a hidden pixel is not drawn, and nothing is drawn outside the buffer', () => {
    const b = brush()
    b.hidden = (_, x) => x > 5
    b.put(5, 1, '#ffffff')
    b.put(6, 1, '#ffffff')
    b.put(-1, 0, '#ffffff')
    b.put(40, 0, '#ffffff')
    expect(px(b, 5, 1)[3]).toBe(255)
    expect(px(b, 6, 1)[3]).toBe(0)
    expect(b.buf.filter((_, i) => i % 4 === 3).filter((a) => a > 0).length).toBe(1)
  })
  test('the two front faces of a box meet, whatever its coordinates: no column is left open at the front corner', () => {
    const houses = [...HOUSES, ...SHOPS, ...ROADS_X.slice(1).flatMap((_, i) => ROADS_Y.slice(1).map((_, j) => generate(i, j))).flatMap((k) => [...k.houses, ...k.shops])]
    const fractions = [0, 0.04, 0.2, 0.33, 0.46, 0.5, 0.71, 0.96]
    const boxes = [...houses, ...fractions.flatMap((a) => fractions.map((c) => ({ x0: -5 + a, x1: 5.2 + c, y0: -4 + c, y1: 3.4 + a })))]
    expect(houses.length).toBeGreaterThan(80)
    const open: string[] = []
    for (const h of boxes) {
      const probe = new Brush(1, 1, 0, 0, brush().look)
      const b = new Brush(probe.X(h.x1, h.y0) - probe.X(h.x0, h.y1) + 8, 400, 4 - probe.X(h.x0, h.y1), 200 - probe.Y(h.x1, h.y1, 0), brush().look)
      b.faceL(h.x0, h.x1, h.y1, 0, 20, '#ff0000')
      b.faceR(h.x1, h.y0, h.y1, 0, 20, '#00ff00')
      for (let x = b.X(h.x0, h.y1); x < b.X(h.x1, h.y0); x++) {
        let n = 0
        for (let y = 0; y < b.h; y++) if ((b.buf[(y * b.w + x) * 4 + 3] as number) > 0) n++
        if (n !== 20) open.push(`${h.x0},${h.x1},${h.y0},${h.y1} column ${x}: ${n}`)
      }
    }
    expect(open.slice(0, 5)).toEqual([])
  })
  test('a box has a top and its two front faces, each in its own shade', () => {
    const b = brush()
    b.box(0, 1, 0, 1, 0, 10, '#c8c8c8', { ink: '#000000' })
    const seen = new Set<number>()
    for (let i = 0; i < b.buf.length; i += 4) if (b.buf[i + 3]) seen.add(b.buf[i]!)
    expect([...seen].sort((p, q) => p - q)).toEqual([0, 140, 172, 200])
  })
})
