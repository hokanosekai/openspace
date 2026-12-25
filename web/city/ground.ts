// The ground of the city: roads and pavements on two axes, then what fills the blocks. Each pixel is found on the grid, faded by its distance, and lit by the lamps and the shop windows.
import { draw, GZ, rgb, SNOW, SNOW_SHADE, type Brush, type Paint } from './brush'

// The middle of the roads, on the two axes. Our two streets are those at 20.575 and 21.575, the two behind are at -5.175; they go on every 24 cells.
export const ROADS_X = [-101.2, -77.2, -53.2, -29.2, -5.175, 20.575, 44.575, 68.575, 92.575] as const
export const ROADS_Y = [-101.2, -77.2, -53.2, -29.2, -5.175, 21.575, 45.575, 69.575, 93.575] as const
export const HALF = 1.825 // half a road
export const CURB = 0.35
export const WALK = 1.65

// The distance to the nearest road: the roads are in order, so the middles between two of them say which one. Asked twice for every pixel of the ground.
const middles = (roads: readonly number[]): Float64Array => Float64Array.from(roads.slice(1), (r, i) => (r + (roads[i] as number)) / 2)
const AT_X = Float64Array.from(ROADS_X), AT_Y = Float64Array.from(ROADS_Y), MID_X = middles(ROADS_X), MID_Y = middles(ROADS_Y)
const near = (v: number, roads: Float64Array, mids: Float64Array): number => {
  let i = 0
  while (i < mids.length && v > (mids[i] as number)) i++
  return v - (roads[i] as number)
}
const chess = (gx: number, gy: number): number => (Math.floor(gx) + Math.floor(gy)) & 1

function square(gx: number, gy: number): string {
  if (gy < 25.35) return '#4d8a48'
  if (Math.abs(gx - 5.6) < 0.6 || Math.abs(gy - 28) < 0.55 || (gx > 14.6 && gx < 15.4)) return '#d9c8a0'
  if (gx > 15.4) return chess(gx, gy) ? '#bfb9aa' : '#c8c2b4'
  return draw(Math.floor(gx * 3), Math.floor(gy * 3)) < 0.1 ? '#92c26a' : chess(gx, gy) ? '#76a857' : '#7eb05d'
}
function parking(gx: number, gy: number): string {
  if (gx < 24.35) return '#4d8a48'
  if (gy < 12.2 && gy > 6.6) return chess(gx, gy) ? '#bfb9aa' : '#c8c2b4'
  if (gy >= 12.2) {
    const m = (gy - 12.4) % 2
    return gx > 24.8 && gx < 28.3 && m < 0.1 ? '#d6d3c8' : '#5b5e6b'
  }
  return chess(gx, gy) ? '#76a857' : '#7eb05d'
}

// The colour of the ground at a place. `block` gives the ground of a generated block, null on the authored plan.
export function groundAt(gx: number, gy: number, block: (gx: number, gy: number) => string | null = () => null): string {
  const dx = near(gx, AT_X, MID_X), dy = near(gy, AT_Y, MID_Y), ax = Math.abs(dx), ay = Math.abs(dy)
  const ours = gx > -3 && gy > -3 // our own pavement, around the building
  const inX = ax < HALF, inY = ay < HALF, back = gx < 18.4 && gy < 19.4
  if (inX || inY) {
    if (inX && inY) return '#4a4d5a'
    const d = inX ? dx : dy, t = inX ? gy : gx, o = inX ? ay : ax
    if (o > HALF + CURB + 0.1 && o < HALF + CURB + 1.5) return Math.floor((d + 9) * 2.2) & 1 ? '#d6d3c8' : '#4a4d5a' // a crossing
    if (Math.abs(d) < 0.085 && o > HALF + 2 && (((t + 100.1) % 2) + 2) % 2 < 1.1) return '#e6dfb8'
    return '#4a4d5a'
  }
  if ((ax < HALF + CURB && ay >= HALF) || (ay < HALF + CURB && ax >= HALF)) return '#e8e3d6'
  const walk = ax < HALF + CURB + WALK || ay < HALF + CURB + WALK || (ours && back)
  if (walk) return chess(gx, gy) ? '#bfb9aa' : '#c8c2b4'
  const own = block(gx, gy)
  if (own !== null) return own
  if (gy > 24 && gx < 18) return square(gx, gy)
  if (gx > 24) return parking(gx, gy)
  if ((gx < -9 && gx > -25.4 && gy < 18 && gy > -25.4) || (gy < -9 && gy > -25.4 && gx > -9 && gx < 17)) return chess(gx, gy) ? '#a9a396' : '#b2ac9f' // a yard
  return draw(Math.floor(gx * 2), Math.floor(gy * 2)) < 0.14 ? '#83b060' : chess(gx, gy) ? '#739f56' : '#7aa75b' // gardens
}

// What the snow does not hide: the roads and their marks, the car parks, the kerbs. The pavements are trodden, the rest is white.
const CLEARED = new Set(['#4a4d5a', '#5b5e6b', '#d6d3c8', '#e6dfb8', '#e8e3d6'])
const TRODDEN = new Set(['#bfb9aa', '#c8c2b4'])
export const snowed = (col: string, gx: number, gy: number): string => (CLEARED.has(col) ? col : TRODDEN.has(col) ? (chess(gx, gy) ? '#cdd4df' : '#d5dce6') : chess(gx, gy) ? SNOW_SHADE : SNOW)

// ---------- the light on the ground ----------
export type Spill = readonly [number, number, number, number] // the pool in front of a shop window: x0, x1, y0, y1
// The lamps and pools that can reach a cell, so a pixel looks at a few of them and not at all of them.
export class Lights {
  private lamps = new Map<number, (readonly [number, number])[]>()
  private spills = new Map<number, Spill[]>()

  constructor(lamps: Iterable<readonly [number, number]>, spills: Iterable<Spill>) {
    const R = Math.sqrt(7.4)
    for (const l of lamps) this.file(this.lamps, l, l[0] - R, l[0] + R, l[1] - R, l[1] + R)
    for (const s of spills) this.file(this.spills, s, s[0], s[1], s[2], s[3])
  }

  private file<T>(map: Map<number, T[]>, v: T, x0: number, x1: number, y0: number, y1: number): void {
    for (let x = Math.floor(x0); x <= Math.floor(x1); x++) {
      for (let y = Math.floor(y0); y <= Math.floor(y1); y++) {
        const k = x * 4096 + y
        const list = map.get(k)
        if (list) list.push(v)
        else map.set(k, [v])
      }
    }
  }

  // 2 under a lamp, 1 near one or before a shop window, 0 in the dark. `odd` is the checkerboard that dithers the edges.
  at(gx: number, gy: number, odd: number): 0 | 1 | 2 {
    const k = Math.floor(gx) * 4096 + Math.floor(gy)
    let p: 0 | 1 | 2 = 0
    for (const [lx, ly] of this.lamps.get(k) ?? []) {
      const d = (gx - lx) ** 2 + (gy - ly) ** 2
      if (d < 2.2) p = 2
      else if (p < 1 && (d < 6.2 || (d < 7.4 && odd))) p = 1
    }
    if (p) return p
    for (const [a, b, c, d] of this.spills.get(k) ?? []) if (gx > a && gx < b && gy > c && gy < d && (gx - a <= b - gx || odd)) return 1
    return 0
  }
}

export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
export const CITY_END = -56 // the ground ends here (gx + gy), dithered into the haze

export function ground(b: Brush, lights: Lights, block?: (gx: number, gy: number) => string | null): void {
  const oy = b.oy - GZ
  for (let y = Math.max(0, oy + (CITY_END - 6) * 6 - 2); y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const c = (x + 0.99 - b.ox) / 12, s = (y + 0.99 - oy) / 6, gx = (s + c) / 2, gy = (s - c) / 2
      // the dither follows the world, not the buffer, so every page draws the same ground
      const wx = x - b.ox, wy = y - b.oy + 90
      const bayer = ((BAYER[(wy & 3) * 4 + (wx & 3)] as number) + 0.5) / 16
      if (s < CITY_END - bayer * 6) continue
      const l = Math.max(0, Math.min(0.88, (-s - 8) / 62))
      b.hz = Math.floor(l / 0.08 + bayer * 0.5 + 0.25) * 0.08
      const dry = groundAt(gx, gy, block)
      const col = b.look.snow ? snowed(dry, gx, gy) : dry
      const p = b.look.glow > 0 ? lights.at(gx, gy, (x - b.ox + y - b.oy) & 1) : 0
      b.put(x, y, p ? pool(col, p) : col)
    }
  }
  b.hz = 0
}

const pools = [new Map<string, Paint>(), new Map<string, Paint>()] as const
function pool(col: string, p: 1 | 2): Paint {
  const seen = pools[p - 1] as Map<string, Paint>
  let v = seen.get(col)
  if (!v) {
    const k = p === 2 ? [0.98, 0.84, 0.62] : [0.72, 0.7, 0.74]
    const [r, g, b] = rgb(col)
    v = { day: col, lit: [r * (k[0] as number), g * (k[1] as number), b * (k[2] as number)], pool: true }
    seen.set(col, v)
  }
  return v
}
