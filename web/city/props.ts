// What stands in the street: trees, lamps, benches, cars and people.
import type { Season } from '../../shared/season'
import { draw, GZ, INK, shade, SNOW, SNOW_SHADE, type Brush, type Colour, type Paint } from './brush'

// The leaves of a tree, dark to light, then its outline.
type Leaves = readonly [string, string, string, string]
const GREEN: Leaves = ['#2f7d3e', '#3f9a48', '#5cba5a', '#1d3a2c']
const FRESH: Leaves = ['#4a9440', '#68b34b', '#92d268', '#28492a']
const BLOSSOM: Leaves = ['#cf7a9f', '#ea9fbd', '#fbcbdb', '#6e3a52']
const TURNED: readonly Leaves[] = [['#b5531f', '#d9772c', '#f0a146', '#4d2718'], ['#8f3024', '#b9452f', '#da6c4a', '#3f1c18'], ['#b5871f', '#d8ab33', '#f1d160', '#4d3a18']]
const BARK = '#7d5538', BARK_DARK = '#5a3d2b'

const FIR = 1
// null: no leaves. A fir keeps its green all year.
function leavesOf(season: Season, kind: number, lot: number): Leaves | null {
  if (kind === FIR || season === 'summer') return GREEN
  if (season === 'spring') return lot < 1 / 3 ? BLOSSOM : FRESH
  return season === 'autumn' ? (TURNED[Math.floor(lot * TURNED.length)] as Leaves) : null
}

// Bare branches: from the trunk, [x, y, x, y] with y up from the foot.
const BRANCHES = {
  tall: [[0, 9, 0, 22], [0, 11, -7, 18], [0, 12, 7, 19], [-4, 15, -4, 21], [4, 16, 4, 23], [0, 17, -4, 25], [0, 18, 3, 26], [-7, 18, -9, 19], [7, 19, 9, 20]],
  low: [[0, 8, 0, 14], [0, 8, -4, 12], [0, 8, 4, 13], [-2, 10, -2, 14], [2, 10, 2, 15]],
} as const
function bare(b: Brush, X: number, Y: number, low: boolean): void {
  for (const [x0, y0, x1, y1] of low ? BRANCHES.low : BRANCHES.tall) {
    const n = Math.max(Math.abs(x1 - x0), y1 - y0)
    for (let i = 0; i <= n; i++) {
      const x = X + Math.round(x0 + ((x1 - x0) * i) / n), y = Y - Math.round(y0 + ((y1 - y0) * i) / n)
      if (b.look.snow && x1 !== x0) b.put(x, y - 1, SNOW)
      b.put(x, y, i * 2 < n ? BARK : BARK_DARK)
    }
  }
}

export function tree(b: Brush, gx: number, gy: number, z = GZ, kind = 0, seed = 0): void {
  const X = b.X(gx, gy), Y = b.Y(gx, gy, z), { season, snow } = b.look
  const blobs: readonly (readonly [number, number, number])[] = kind === FIR ? [[0, -13, 6], [0, -20, 6], [0, -27, 4]] : kind === 2 ? [[0, -11, 6]] : [[-4, -15, 7], [4, -15, 7], [0, -21, 7]]
  if (z === GZ) for (let d = -5; d <= 5; d++) for (let e = -2; e <= 2; e++) if (Math.abs(d) + Math.abs(e) * 2 <= 6) b.put(X + d + 1, Y + e, snow ? SNOW_SHADE : '#6f6a62')
  for (let v = 0; v < 10; v++) {
    b.put(X - 1, Y - v, BARK_DARK)
    b.put(X, Y - v, BARK)
  }
  const c = leavesOf(season, kind, draw(Math.round(gx * 10), Math.round(gy * 10), 77))
  if (c === null) return bare(b, X, Y, kind === 2)
  const inside = (x: number, y: number, g: number): boolean => blobs.some(([a, c2, r]) => (x - a) ** 2 + (y - c2) ** 2 <= (r + g) ** 2)
  for (let y = -34; y < 0; y++) {
    for (let x = -13; x < 13; x++) {
      if (!inside(x, y, 0.4)) continue
      const edge = !inside(x - 1, y, 0.4) || !inside(x + 1, y, 0.4) || !inside(x, y - 1, 0.4) || !inside(x, y + 1, 0.4)
      const l = blobs.some(([a, c2, r]) => (x - a + 2.4) ** 2 + (y - c2 + 2.4) ** 2 <= (r - 3) ** 2)
      const m = blobs.some(([a, c2, r]) => (x - a + 1.2) ** 2 + (y - c2 + 1.6) ** 2 <= (r - 1) ** 2)
      const white = snow && blobs.some(([a, c2, r]) => (x - a) ** 2 + (y - c2) ** 2 <= r ** 2 && y - c2 < -r * 0.35)
      b.put(X + x, Y + y, edge ? c[3] : white ? SNOW : l ? c[2] : m || draw(x, y, seed) < 0.1 ? c[1] : c[0])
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

// A traffic light: a steel mast on the pavement, an arm across to the lane, and a head hung at its end, high enough for a car to pass under.
export type Lamp = 'red' | 'amber' | 'green'
const LAMPS_OF: readonly Lamp[] = ['red', 'amber', 'green']
const LIT: Record<Lamp, { day: string; lit: string }> = { red: { day: '#ff2d20', lit: '#ff4a3c' }, amber: { day: '#ffb300', lit: '#ffc21f' }, green: { day: '#19e56b', lit: '#3dff8a' } }
const SPARK: Record<Lamp, Paint> = { red: { day: '#ffd0c9', lit: '#ffd8d2' }, amber: { day: '#fff0b0', lit: '#fff5c4' }, green: { day: '#ccffe2', lit: '#dcffec' } }
const DARK: Record<Lamp, string> = { red: '#6a2b33', amber: '#6b5124', green: '#1f5a40' }
// light enough to show on the road, edged with ink to show on the pavement
const STEEL = '#c3c9da', STEEL_SHADE = '#868da6', HEAD = '#2b2a36'
const ARM_Z = 35

export function signalMast(b: Brush, gx: number, gy: number): void {
  const X = b.X(gx, gy), Y = b.Y(gx, gy, GZ)
  for (let v = 0; v <= ARM_Z; v++) {
    b.put(X - 1, Y - v, STEEL)
    b.put(X, Y - v, STEEL_SHADE)
    b.put(X + 1, Y - v, INK)
  }
  for (let d = -2; d <= 2; d++) {
    b.put(X + d, Y, INK)
    if (Math.abs(d) < 2) b.put(X + d, Y - 1, STEEL_SHADE)
  }
}

// The arm from the post to the head, both on the grid and on one of its axes, then the head: 6 by 16, with round lamps.
export function signalArm(b: Brush, post: readonly [number, number], head: readonly [number, number], lit: Lamp): void {
  const x0 = b.X(post[0], post[1]), y0 = b.Y(post[0], post[1], GZ) - ARM_Z, x1 = b.X(head[0], head[1]), y1 = b.Y(head[0], head[1], GZ) - ARM_Z
  const n = Math.abs(x1 - x0)
  for (let u = 0; u <= n; u++) {
    const x = x0 + Math.sign(x1 - x0) * u, y = y0 + Math.sign(y1 - y0) * (u >> 1)
    b.put(x, y - 1, STEEL)
    b.put(x, y, STEEL_SHADE)
    b.put(x, y + 1, INK)
  }
  const x = x1 - 3, top = y1 + 3
  for (let v = 1; v < 3; v++) {
    b.put(x1 - 1, y1 + v, STEEL_SHADE)
    b.put(x1, y1 + v, INK)
  }
  for (let v = 0; v <= 15; v++) {
    for (let u = 0; u <= 5; u++) {
      const side = u === 0 || u === 5, cap = v === 0 || v === 15
      if (side && cap) continue
      b.put(x + u, top + v, side || cap ? (v === 0 ? STEEL_SHADE : INK) : HEAD)
    }
  }
  LAMPS_OF.forEach((name, k) => {
    for (let v = 0; v < 4; v++) {
      for (let u = 0; u < 4; u++) {
        if ((u === 0 || u === 3) && (v === 0 || v === 3)) continue
        b.put(x + 1 + u, top + 1 + k * 5 + v, name !== lit ? DARK[name] : u === 1 && v === 1 ? SPARK[name] : LIT[name])
      }
    }
  })
  const cy = top + 3 + LAMPS_OF.indexOf(lit) * 5
  for (let dy = -7; dy <= 7; dy++) {
    for (let dx = -7; dx <= 7; dx++) {
      const d = Math.hypot(dx, dy) / 7.3
      if (d <= 1) b.halo(x1 + dx, cy + dy, LIT[lit].lit, 0.34 * (1 - d * 0.7))
    }
  }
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
  b.box(gx, x1, gy, y1, GZ, GZ + 9, col, { top: col, L: side(0.86), R: side(0.68), ink: INK })
  const i = 0.55, cx0 = gx + (axis === 'x' ? i + 0.2 : 0.12), cx1 = x1 - (axis === 'x' ? i : 0.12), cy0 = gy + (axis === 'x' ? 0.12 : i + 0.2), cy1 = y1 - (axis === 'x' ? 0.12 : i)
  const win = (u: number, v: number, w: number) => (u < 1 || u > w - 2 || v > 4 || (w > 15 && u === w >> 1) ? shade(col, 0.8) : '#8ec7dc')
  b.box(cx0, cx1, cy0, cy1, GZ + 9, GZ + 15, shade(col, 1.05), { top: shade(col, 1.05), L: win, R: (u, v, w) => shade(win(u, v, w), 0.85), ink: INK })
}

const MAN = ['.hhhh.', '.hhhh.', '.hhhh.', '.ssss.', '.ssss.', '.tttt.', 'tttttt', 'tttttt', '.tttt.', '.llll.', '.l..l.', '.l..l.', '.k..k.']
export function person(b: Brush, gx: number, gy: number, hair: string, shirt: string): void {
  const X = b.X(gx, gy), Y = b.Y(gx, gy, GZ)
  const p: Record<string, string> = { h: hair, s: '#e8b48c', t: shirt, l: '#2b3a5a', k: INK }
  MAN.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] !== '.') b.put(X - 3 + i, Y - 12 + j, p[row[i] as string] as string)
  })
}
