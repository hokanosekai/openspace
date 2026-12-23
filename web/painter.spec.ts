import { describe, expect, test } from 'bun:test'

import { Painter } from './sprites'

const px = (p: Painter, x: number, y: number) => [...p.data.slice((y * p.w + x) * 4, (y * p.w + x) * 4 + 4)]

describe('Painter dim and rect', () => {
  test('dim darkens a painted pixel and leaves an empty one empty', () => {
    const p = new Painter(4, 4)
    p.px(1, 1, '#c8a064')
    p.dim(1, 1, 0.5)
    expect(px(p, 1, 1)).toEqual([100, 80, 50, 255])
    p.dim(2, 2, 0.5)
    expect(px(p, 2, 2)).toEqual([0, 0, 0, 0])
  })
  test('dim ignores points outside the buffer', () => {
    const p = new Painter(2, 2)
    p.dim(-1, 0, 0.5)
    p.dim(2, 1, 0.5)
    p.dim(0, 9, 0.5)
    expect([...p.data].every((v) => v === 0)).toBe(true)
  })
  test('rect fills exactly w by h pixels', () => {
    const p = new Painter(6, 6)
    p.rect(1, 2, 3, 2, '#ff0000')
    let n = 0
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) if (px(p, x, y)[3] === 255) n++
    expect(n).toBe(6)
    expect(px(p, 1, 2)).toEqual([255, 0, 0, 255])
    expect(px(p, 3, 3)).toEqual([255, 0, 0, 255])
    expect(px(p, 4, 2)[3]).toBe(0)
  })
})

describe('Painter offset', () => {
  test('ox and oy move everything that is drawn, whole pixels, and are 0 by default', () => {
    const p = new Painter(10, 10)
    expect([p.ox, p.oy]).toEqual([0, 0])
    p.ox = 3
    p.oy = 2
    p.px(1, 1, '#ff0000')
    p.rect(5, 5, 2, 2, '#00ff00')
    expect(px(p, 4, 3)).toEqual([255, 0, 0, 255])
    expect(px(p, 1, 1)[3]).toBe(0)
    expect(px(p, 8, 7)).toEqual([0, 255, 0, 255])
    expect(px(p, 5, 5)[3]).toBe(0)
  })
  test('what leaves the buffer after the move is dropped', () => {
    const p = new Painter(4, 4)
    p.ox = 3
    p.px(1, 0, '#ff0000')
    expect([...p.data].every((v) => v === 0)).toBe(true)
  })
})

// What fillPoly must paint, asked pixel by pixel: the middle of the pixel is inside when an odd number of edges lie to its right.
function inside(px: number, py: number, poly: [number, number][]): boolean {
  let odd = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i] as [number, number], [xj, yj] = poly[j] as [number, number]
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) odd = !odd
  }
  return odd
}

describe('Painter fillPoly', () => {
  const W = 40, H = 30
  let seed = 7
  const rnd = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff
  const shapes = Array.from({ length: 250 }, () => {
    const whole = rnd() < 0.5 // edges that fall right on the middle of a pixel come from halves
    return Array.from({ length: 3 + Math.floor(rnd() * 4) }, (): [number, number] => {
      const x = rnd() * W * 1.6 - W * 0.3, y = rnd() * H * 1.6 - H * 0.3
      return whole ? [Math.round(x * 2) / 2, Math.round(y * 2) / 2] : [x, y]
    })
  })
  const setups: [string, (p: Painter) => void, string | ((x: number, y: number) => string)][] = [
    ['one colour', () => {}, '#4fa39a'],
    ['moved', (p) => { p.ox = 5; p.oy = -4 }, '#4fa39a'],
    ['grey', (p) => { p.grey = true }, '#4fa39a'],
    ['see-through', (p) => { p.alpha = 0.4 }, '#4fa39a'],
    ['grey and see-through', (p) => { p.grey = true; p.alpha = 0.55 }, '#4fa39a'],
    ['clipped', (p) => { p.clip = (x, y) => (x + y) % 3 !== 0 }, '#4fa39a'],
    ['textured', () => {}, (x, y) => ((x + y) % 2 === 0 ? '#ff0000' : '#0000ff')],
  ]
  for (const [name, set, c] of setups) test(`paints the same pixels as asking each one: ${name}`, () => {
    let painted = 0
    for (const poly of shapes) {
      const a = new Painter(W, H), b = new Painter(W, H)
      for (const p of [a, b]) { p.rect(0, 0, W, H / 2, '#c8a064'); set(p) }
      a.fillPoly(poly, c)
      for (let y = -5; y < H + 5; y++) for (let x = -6; x < W + 1; x++) if (inside(x + 0.5, y + 0.5, poly)) { b.px(x, y, typeof c === 'string' ? c : c(x, y)); painted++ }
      if (Bun.hash(a.data) !== Bun.hash(b.data)) throw new Error(JSON.stringify(poly))
    }
    expect(painted).toBeGreaterThan(5_000)
  })
})
