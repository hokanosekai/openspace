import { describe, expect, test } from 'bun:test'

import { Brush, type Look } from './brush'
import { bench, car, CAR_LEN, CAR_WID, lamp, person, signalArm, signalMast, tree } from './props'

const DAY: Look = { mul: [1, 1, 1], glow: 0, haze: [176, 222, 246], share: 0, shutters: false, season: 'summer', snow: false, fog: false }
const NIGHT: Look = { ...DAY, mul: [0.56, 0.62, 0.86], glow: 1 }
const on = (look: Look, f: (b: Brush) => void): Brush => {
  const b = new Brush(120, 120, 60, 60, look)
  f(b)
  return b
}
const box = (b: Brush) => {
  let x0 = b.w, x1 = 0, y0 = b.h, y1 = 0, n = 0
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (b.buf[(y * b.w + x) * 4 + 3]) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  return { n, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}
const count = (b: Brush, hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  let n = 0
  for (let i = 0; i < b.buf.length; i += 4) if (b.buf[i + 3] === 255 && c.every((v, k) => b.buf[i + k] === v)) n++
  return n
}

describe('props', () => {
  test('a tree is about two floors of a person high, in three kinds', () => {
    const kinds = [0, 1, 2].map((k) => box(on(DAY, (b) => tree(b, 0, 0, undefined, k))))
    for (const k of kinds) expect(k.h).toBeGreaterThan(14)
    expect(new Set(kinds.map((k) => k.n)).size).toBe(3)
  })
  test('a lamp is a post with a head that lights up, with a halo at night', () => {
    const day = on(DAY, (b) => lamp(b, 0, 0)), night = on(NIGHT, (b) => lamp(b, 0, 0))
    expect(box(day).h).toBeGreaterThan(24)
    expect(box(night).n).toBeGreaterThan(box(day).n) // the halo
    expect(count(day, '#fff0b8')).toBe(0)
    expect(count(night, '#fff0b8')).toBe(3)
  })
  test('a car is nearly three cells long, along either axis', () => {
    expect(CAR_LEN).toBe(2.9)
    const x = box(on(DAY, (b) => car(b, 0, 0, 'x', '#3f78c9', 1))), y = box(on(DAY, (b) => car(b, 0, 0, 'y', '#3f78c9', 1)))
    expect(x.w).toBeGreaterThan((CAR_LEN + CAR_WID) * 12 - 3)
    expect(x.w).toBeLessThan((CAR_LEN + CAR_WID) * 12 + 3)
    expect(Math.abs(y.w - x.w)).toBeLessThanOrEqual(1)
  })
  test('the end of a car we see shows white lights when it comes our way and red ones when it goes', () => {
    for (const axis of ['x', 'y'] as const) {
      const coming = on(NIGHT, (b) => car(b, 0, 0, axis, '#3cb371', 1)), going = on(NIGHT, (b) => car(b, 0, 0, axis, '#3cb371', -1))
      expect(count(coming, '#ffd9a0')).toBeGreaterThan(0)
      expect(count(coming, '#ff6a50')).toBe(0)
      expect(count(going, '#ff6a50')).toBeGreaterThan(0)
      expect(count(going, '#ffd9a0')).toBe(0)
    }
  })
  test('a traffic light hangs from an arm: cars pass under the head, and one lamp of three is lit', () => {
    const b = on(DAY, (x) => { signalMast(x, -1, 1); signalArm(x, [-1, 1], [-1, -0.5], 'green') })
    expect(box(b).h).toBeGreaterThanOrEqual(34)
    expect(box(b).h).toBeLessThanOrEqual(48) // 36 of height, and the slope of the arm
    expect(count(b, '#19e56b')).toBe(11) // a round lamp of 4 by 4, one pixel of it a spark
    expect(count(b, '#ff2d20')).toBe(0)
    expect(count(b, '#ffb300')).toBe(0)
    // nothing of the head is as low as a car
    const head = on(DAY, (x) => signalArm(x, [0, 0], [0, 0], 'red'))
    let low = 0
    for (let y = head.Y(0, 0, -6) - 16; y < head.h; y++) for (let x = 0; x < head.w; x++) if (head.buf[(y * head.w + x) * 4 + 3]) low++
    expect(low).toBe(0)
    expect(box(on(NIGHT, (x) => signalArm(x, [0, 0], [0, 0], 'red'))).n).toBeGreaterThan(box(head).n) // the halo
  })
  test('a person and a bench stand on the street', () => {
    expect(box(on(DAY, (b) => person(b, 0, 0, '#c8452f', '#2fb8a8')))).toEqual({ n: expect.any(Number), w: 6, h: 13 })
    expect(box(on(DAY, (b) => bench(b, 0, 0))).n).toBeGreaterThan(40)
  })
})
