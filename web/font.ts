// A bitmap font of 3 by 5 pixels for the signs of the page: A to Z, 0 to 9 and - _ . Lowercase letters are drawn as capitals, any other character is skipped.
import type { Painter } from './sprites'

export const GLYPH_H = 5
export const ELLIPSIS = '…'

const ROWS: Record<string, string> = {
  A: '.#.|#.#|###|#.#|#.#', B: '##.|#.#|##.|#.#|##.', C: '.##|#..|#..|#..|.##', D: '##.|#.#|#.#|#.#|##.', E: '###|#..|##.|#..|###',
  F: '###|#..|##.|#..|#..', G: '.##|#..|#.#|#.#|.##', H: '#.#|#.#|###|#.#|#.#', I: '###|.#.|.#.|.#.|###', J: '..#|..#|..#|#.#|.#.',
  K: '#.#|#.#|##.|#.#|#.#', L: '#..|#..|#..|#..|###', M: '#.#|###|###|#.#|#.#', N: '###|#.#|#.#|#.#|#.#', O: '.#.|#.#|#.#|#.#|.#.',
  P: '##.|#.#|##.|#..|#..', Q: '.#.|#.#|#.#|##.|.##', R: '##.|#.#|##.|#.#|#.#', S: '###|#..|###|..#|###', T: '###|.#.|.#.|.#.|.#.',
  U: '#.#|#.#|#.#|#.#|###', V: '#.#|#.#|#.#|#.#|.#.', W: '#.#|#.#|###|###|#.#', X: '#.#|#.#|.#.|#.#|#.#', Y: '#.#|#.#|.#.|.#.|.#.',
  Z: '###|..#|.#.|#..|###',
  0: '###|#.#|#.#|#.#|###', 1: '.#.|##.|.#.|.#.|###', 2: '##.|..#|.#.|#..|###', 3: '##.|..#|.##|..#|##.', 4: '#.#|#.#|###|..#|..#',
  5: '###|#..|##.|..#|##.', 6: '.##|#..|###|#.#|###', 7: '###|..#|.#.|.#.|.#.', 8: '###|#.#|###|#.#|###', 9: '###|#.#|###|..#|##.',
  '-': '...|...|###|...|...', _: '...|...|...|...|###', '.': '...|...|...|...|.#.',
  [ELLIPSIS]: '.....|.....|.....|.....|#.#.#',
}
const GLYPHS = new Map<string, string[]>(Object.entries(ROWS).map(([k, v]) => [k, v.split('|')]))

// The rows of a character, lowercase folded to capitals; null when the font does not have it.
export function glyphOf(ch: string): string[] | null {
  return GLYPHS.get(ch.toUpperCase()) ?? null
}

// Only the characters the font draws, as capitals.
export function clean(s: string): string {
  return Array.from(s).filter((c) => glyphOf(c) !== null).join('').toUpperCase()
}

const glyphW = (ch: string): number => (glyphOf(ch) as string[])[0]!.length

// Columns taken by a text: its glyphs and one blank column between two.
export function textWidth(s: string): number {
  const cs = Array.from(clean(s))
  return cs.reduce((n, c) => n + glyphW(c), 0) + Math.max(0, cs.length - 1)
}

// The name cut to fit `max` columns: a name that is too long ends with the ellipsis.
export function fitText(s: string, max: number): string {
  const t = clean(s)
  if (textWidth(t) <= max) return t
  const cs = Array.from(t)
  while (cs.length > 0 && textWidth(cs.join('') + ELLIPSIS) > max) cs.pop()
  return cs.length === 0 ? '' : cs.join('') + ELLIPSIS
}

// Draws `s` with its top left corner at (x, y) and returns its width. A slope shears the text for a wall that runs up or down (+1/2 for a wall that goes down to the right).
export function drawText(p: Painter, s: string, x: number, y: number, c: string, slope = 0): number {
  let col = 0
  for (const ch of Array.from(clean(s))) {
    const g = glyphOf(ch) as string[]
    for (let i = 0; i < g[0]!.length; i++) {
      const dy = Math.round((col + i) * slope)
      for (let j = 0; j < GLYPH_H; j++) if (g[j]![i] === '#') p.px(x + col + i, y + j + dy, c)
    }
    col += g[0]!.length + 1
  }
  return Math.max(0, col - 1)
}
