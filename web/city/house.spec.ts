import { describe, expect, test } from 'bun:test'

import { glyphOf } from '../font'
import { Brush, type Look } from './brush'
import { house, NAMES, shop, type House, type RoofName } from './house'

const DAY: Look = { mul: [1, 1, 1], glow: 0, haze: [176, 222, 246], share: 0.36, shutters: false, season: 'summer', snow: false, fog: false }
const NIGHT: Look = { ...DAY, mul: [0.56, 0.62, 0.86], glow: 1, shutters: true, season: 'summer', snow: false, fog: false }
const H: House = { x0: 0, x1: 10, y0: 0, y1: 10, f: 4, style: 'brick', roof: 'tank', seed: 11, shop: 'R' }
const paint = (look: Look, f: (b: Brush) => void): Uint8ClampedArray => {
  const b = new Brush(280, 400, 140, 260, look)
  f(b)
  return b.buf
}
const changed = (a: Uint8ClampedArray, b: Uint8ClampedArray): Set<number> => {
  const out = new Set<number>()
  for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) out.add(i)
  return out
}

describe('house', () => {
  test('the same house is the same picture', () => {
    expect(paint(NIGHT, (b) => house(b, H))).toEqual(paint(NIGHT, (b) => house(b, H)))
  })
  test('by day no window of a neighbour is lit, whatever the share', () => {
    const plain: House = { ...H, style: 'cream', shop: undefined } // a style without a window bar
    expect(paint({ ...DAY, share: 1 }, (b) => house(b, plain))).toEqual(paint({ ...DAY, share: 0 }, (b) => house(b, plain)))
  })
  test('at night a larger share lights more windows, and never puts one out', () => {
    const dark = paint({ ...NIGHT, share: 0 }, (b) => house(b, H))
    const few = changed(dark, paint({ ...NIGHT, share: 0.06 }, (b) => house(b, H))), many = changed(dark, paint({ ...NIGHT, share: 0.44 }, (b) => house(b, H)))
    expect(few.size).toBeGreaterThan(0)
    expect(many.size).toBeGreaterThan(few.size * 2)
    for (const i of few) expect(many.has(i)).toBe(true)
  })
  test('some shops have their shutters down when asked', () => {
    let differ = 0
    for (const seed of [1, 2, 3, 4, 5, 6]) differ += changed(paint({ ...NIGHT, shutters: false, season: 'summer', snow: false, fog: false }, (b) => house(b, { ...H, seed })), paint(NIGHT, (b) => house(b, { ...H, seed }))).size
    expect(differ).toBeGreaterThan(0)
  })
  test('the four roofs differ', () => {
    const roofs: RoofName[] = ['technical', 'tank', 'aerials', 'garden']
    expect(new Set(roofs.map((roof) => Bun.hash(paint(DAY, (b) => house(b, { ...H, roof }))))).size).toBe(4)
  })
  test('the signs are generic trades, all written with the font of the page', () => {
    for (const name of [...NAMES, 'BAR']) for (const c of name) expect(glyphOf(c)).not.toBeNull()
  })
  test('a shop of one storey is much lower than a house', () => {
    const top = (buf: Uint8ClampedArray) => { for (let i = 3; i < buf.length; i += 4) if (buf[i]) return Math.floor(i / 4 / 280); return 400 }
    const s = paint(DAY, (b) => shop(b, { x0: 0, x1: 4.6, y0: 0, y1: 4.4, wall: '#dfe0dc', band: '#3f6f73', roofc: '#5f9a98', seed: 8 }))
    expect(top(s)).toBeGreaterThan(top(paint(DAY, (b) => house(b, { ...H, x1: 4.6, y1: 4.4, f: 2, roof: 'garden' }))) + 40)
  })
})
