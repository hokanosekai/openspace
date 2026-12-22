// What stands in the street: trees, lamps, benches, cars and people.
import { draw, GZ, INK, shade, type Brush, type Colour, type Paint } from './brush'

export function tree(b: Brush, gx: number, gy: number, z = GZ, kind = 0, seed = 0): void {
  const X = b.X(gx, gy), Y = b.Y(gx, gy, z), ink = '#1d3a2c', c = ['#2f7d3e', '#3f9a48', '#5cba5a'] as const
  const blobs: readonly (readonly [number, number, number])[] = kind === 1 ? [[0, -13, 6], [0, -20, 6], [0, -27, 4]] : kind === 2 ? [[0, -11, 6]] : [[-4, -15, 7], [4, -15, 7], [0, -21, 7]]
  if (z === GZ) for (let d = -5; d <= 5; d++) for (let e = -2; e <= 2; e++) if (Math.abs(d) + Math.abs(e) * 2 <= 6) b.put(X + d + 1, Y + e, '#6f6a62')
  for (let v = 0; v < 10; v++) {
    b.put(X - 1, Y - v, '#5a3d2b')
    b.put(X, Y - v, '#7d5538')
  }
  const inside = (x: number, y: number, g: number): boolean => blobs.some(([a, c2, r]) => (x - a) ** 2 + (y - c2) ** 2 <= (r + g) ** 2)
  for (let y = -34; y < 0; y++) {
    for (let x = -13; x < 13; x++) {
      if (!inside(x, y, 0.4)) continue
      const edge = !inside(x - 1, y, 0.4) || !inside(x + 1, y, 0.4) || !inside(x, y - 1, 0.4) || !inside(x, y + 1, 0.4)
      const l = blobs.some(([a, c2, r]) => (x - a + 2.4) ** 2 + (y - c2 + 2.4) ** 2 <= (r - 3) ** 2)
      const m = blobs.some(([a, c2, r]) => (x - a + 1.2) ** 2 + (y - c2 + 1.6) ** 2 <= (r - 1) ** 2)
      b.put(X + x, Y + y, edge ? ink : l ? c[2] : m || draw(x, y, seed) < 0.1 ? c[1] : c[0])
    }
  }
}

export function lamp(b: Brush, gx: number, gy: number): void {
  const X = b.X(gx, gy), Y = b.Y(gx, gy, GZ)
  for (let v = 0; v < 25; v++) b.put(X, Y - v, '#3a3a4a')
  b.put(X - 1, Y, '#3a3a4a')
  b.put(X + 1, Y, '#3a3a4a')
  for (let d = -1; d <= 1; d++) {
    b.put(X + d, Y - 26, { day: '#8a90a6', lit: '#c98f45' })
    b.put(X + d, Y - 25, { day: '#8a90a6', lit: '#fff0b8' })
  }
  for (const [dx, dy] of [[-2, -25], [2, -25], [0, -24], [-1, -24], [1, -24], [0, -27]] as const) b.halo(X + dx, Y + dy, '#d9a352')
}

export function bench(b: Brush, gx: number, gy: number): void {
  b.box(gx, gx + 1.6, gy, gy + 0.5, GZ + 3, GZ + 5, '#a56a44')
}

export const CAR_LEN = 2.9
export const CAR_WID = 1.35

// A car from its far corner, lying along `axis`, driving towards dir: the end we see is its front when it comes our way, so it shows the white lights, else the red ones.
export function car(b: Brush, gx: number, gy: number, axis: 'x' | 'y', col: Colour, dir: 1 | -1): void {
  const x1 = gx + (axis === 'x' ? CAR_LEN : CAR_WID), y1 = gy + (axis === 'x' ? CAR_WID : CAR_LEN)
  const lamp: Paint = { day: '#ffe9b0', lit: dir === 1 ? '#ffd9a0' : '#ff6a50' }
  const side = (f: number) => (u: number, v: number, w: number): Paint =>
    v < 2 && ((u > 4 && u < 10) || (u > w - 11 && u < w - 5)) && w > 25 ? INK : v < 1 ? '#2b2a36' : w <= 25 && v > 3 && v < 6 && (u < 4 || u > w - 5) ? lamp : shade(col, f)
  b.box(gx, x1, gy, y1, GZ, GZ + 9, col, { L: side(0.86), R: side(0.68), ink: INK })
  const i = 0.55, cx0 = gx + (axis === 'x' ? i + 0.2 : 0.12), cx1 = x1 - (axis === 'x' ? i : 0.12), cy0 = gy + (axis === 'x' ? 0.12 : i + 0.2), cy1 = y1 - (axis === 'x' ? 0.12 : i)
  const win = (u: number, v: number, w: number) => (u < 1 || u > w - 2 || v > 4 || (w > 15 && u === w >> 1) ? shade(col, 0.8) : '#8ec7dc')
  b.box(cx0, cx1, cy0, cy1, GZ + 9, GZ + 15, shade(col, 1.05), { L: win, R: (u, v, w) => shade(win(u, v, w), 0.85), ink: INK })
}

const MAN = ['.hhhh.', '.hhhh.', '.hhhh.', '.ssss.', '.ssss.', '.tttt.', 'tttttt', 'tttttt', '.tttt.', '.llll.', '.l..l.', '.l..l.', '.k..k.']
export function person(b: Brush, gx: number, gy: number, hair: string, shirt: string): void {
  const X = b.X(gx, gy), Y = b.Y(gx, gy, GZ)
  const p: Record<string, string> = { h: hair, s: '#e8b48c', t: shirt, l: '#2b3a5a', k: INK }
  MAN.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] !== '.') b.put(X - 3 + i, Y - 12 + j, p[row[i] as string] as string)
  })
}
