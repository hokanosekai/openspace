import { describe, expect, test } from 'bun:test'

import { clean, drawText, fitText, glyphOf, textWidth } from './font'
import { Painter } from './sprites'

const on = (p: Painter, x: number, y: number): boolean => (p.data[(y * p.w + x) * 4 + 3] as number) > 0
const count = (p: Painter): number => {
  let n = 0
  for (let i = 3; i < p.data.length; i += 4) if ((p.data[i] as number) > 0) n++
  return n
}
const draw = (s: string, slope = 0): Painter => {
  const p = new Painter(80, 20)
  drawText(p, s, 2, 2, '#ffffff', slope)
  return p
}

describe('font', () => {
  test('A to Z, 0 to 9 and - _ . have a glyph five rows high, three columns wide', () => {
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.') {
      const g = glyphOf(ch)
      expect(g).not.toBeNull()
      expect(g!.length).toBe(5)
      expect(g!.every((r) => r.length === 3)).toBe(true)
    }
  })
  test('a glyph is drawn where its rows say', () => {
    const p = draw('I')
    expect(count(p)).toBe(9)
    for (const x of [2, 3, 4]) expect([on(p, x, 2), on(p, x, 6)]).toEqual([true, true])
    expect([on(p, 2, 4), on(p, 3, 4), on(p, 4, 4)]).toEqual([false, true, false])
    expect(count(draw('A'))).toBe(10)
  })
  test('lowercase letters are drawn as capitals', () => {
    expect(draw('openspace-1').data).toEqual(draw('OPENSPACE-1').data)
  })
  test('any other character is skipped', () => {
    expect(clean('my repo/v2!')).toBe('MYREPOV2')
    expect(glyphOf('/')).toBeNull()
    expect(draw('a b/c!').data).toEqual(draw('abc').data)
  })
  test('a text is four columns per letter, less the last gap', () => {
    expect(textWidth('')).toBe(0)
    expect(textWidth('A')).toBe(3)
    expect(textWidth('AB')).toBe(7)
    expect(textWidth('a b')).toBe(7)
    const p = new Painter(80, 20)
    expect(drawText(p, 'openspace', 0, 0, '#ffffff')).toBe(35)
  })
  test('a name that fits is kept, a longer one is cut and ends with an ellipsis', () => {
    expect(fitText('api', 20)).toBe('API')
    const cut = fitText('a-very-long-repository-name', 30)
    expect(cut.endsWith('…')).toBe(true)
    expect(textWidth(cut)).toBeLessThanOrEqual(30)
    expect(textWidth(cut)).toBeGreaterThan(20)
    expect(cut.length).toBeLessThan('a-very-long-repository-name'.length)
    expect(fitText('abc', 0)).toBe('')
  })
  test('the ellipsis is drawn as three dots on the last row', () => {
    const p = new Painter(20, 10)
    expect(drawText(p, '…', 0, 0, '#ffffff')).toBe(5)
    expect(count(p)).toBe(3)
    expect([on(p, 0, 4), on(p, 2, 4), on(p, 4, 4)]).toEqual([true, true, true])
  })
  test('the S keeps three full bars, so that it still reads once sheared along a wall, and stays in one piece', () => {
    expect(glyphOf('S')).toEqual(['###', '#..', '###', '..#', '###'])
    for (const slope of [0.5, -0.5]) {
      const p = draw('S', slope)
      const left = new Set<number>()
      for (let i = 0; i < p.w * p.h; i++) if ((p.data[i * 4 + 3] as number) > 0) left.add(i)
      const todo = [left.values().next().value as number]
      left.delete(todo[0]!)
      while (todo.length > 0) {
        const at = todo.pop()!
        for (const d of [-p.w - 1, -p.w, -p.w + 1, -1, 1, p.w - 1, p.w, p.w + 1]) if (left.delete(at + d)) todo.push(at + d)
      }
      expect(left.size).toBe(0)
    }
    expect(textWidth('S')).toBe(3)
  })
  test('a slope shears the text: the right end sits lower for +1/2, higher for -1/2', () => {
    const rows = (p: Painter, x: number): number[] => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((y) => on(p, x, y))
    const flat = rows(draw('AAA'), 12)
    expect(Math.min(...rows(draw('AAA', 0.5), 12))).toBeGreaterThan(Math.min(...flat))
    expect(Math.min(...rows(draw('AAA', -0.5), 12))).toBeLessThan(Math.min(...flat))
  })
})
