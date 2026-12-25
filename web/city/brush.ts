// The drawing primitives of the city: boxes in the projection of the room, drawn into an RGBA buffer under one look (light and haze).
// The world is the room's own: x = (gx - gy) * 12 and y = (gx + gy) * 6 - z from the room's origin, which sits at (ox, oy) of the buffer.
import type { Season } from '../../shared/season'
import { lightAt } from '../daycycle'

export type RGB = readonly [number, number, number]
export type Colour = string | RGB
// A pixel that glows goes from its day colour to its lit colour with the night. `always` keeps it out of the haze a little by day too (the letters of a sign).
export type Glow = { day: Colour; lit: Colour; always?: boolean }
// A surface a lamp shines on: at night it looks `lit`. Before that the lamp only adds, over the light of the hour, what it adds over the light of the night, so a pool is never darker than the ground around it.
export type Pool = { day: Colour; lit: Colour; pool: true }
export type Paint = Colour | Glow | Pool
export type Tex = Paint | ((u: number, v: number, w: number) => Paint | null)

export type Look = {
  mul: RGB // the light of the day cycle: every pixel is multiplied by it, except what glows
  glow: number // 0 by day, 1 at night: how far a glowing pixel is on its way to its lit colour
  haze: RGB // the colour the far away fades into
  share: number // the share of the neighbour windows that are lit
  shutters: boolean // some shops have their shutters down
  season: Season
  snow: boolean // some lies on what looks up at the sky, roads excepted
  fog: boolean // everything stands deeper in the haze, near things a little
}
export const SNOW = '#f0f4fa'
export const SNOW_SHADE = '#dfe6f0'
const inFog = (h: number): number => Math.min(0.94, 0.3 + h * 2)

export const FLOOR = 52 // the height of a floor, slab included
export const GZ = -6 // the height of the street: under the slab of the hall
export const INK = '#1c1a24'
export const SOFT = '#393543'
const NIGHT = lightAt(0).mul
const lum = (r: number, g: number, b: number): number => 0.3 * r + 0.59 * g + 0.11 * b

const parsed = new Map<string, RGB>()
export function rgb(c: Colour): RGB {
  if (typeof c !== 'string') return c
  let v = parsed.get(c)
  if (!v) {
    v = [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]
    parsed.set(c, v)
  }
  return v
}
export const shade = (c: Colour, k: number): RGB => {
  const v = rgb(c)
  return [(v[0] * k) | 0, (v[1] * k) | 0, (v[2] * k) | 0]
}
// A draw in [0, 1) from whole numbers: the same in every runtime, so the city is the same for everybody.
export const draw = (...a: number[]): number => {
  let h = 2166136261
  for (const v of a) {
    h ^= (v * 7919) | 0
    h = Math.imul(h, 16777619)
    h ^= h >>> 13
  }
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}

// The haze of a place, by steps of 8 %, from how far it is towards the back (s = gx + gy).
export const hazeAt = (s: number): number => Math.max(0, Math.min(0.88, Math.round((-s - 8) / 62 / 0.08) * 0.08))

export class Brush {
  readonly buf: Uint8ClampedArray
  hz = 0 // the haze of what is being drawn
  item = 0 // what is being drawn, written into `cover`
  cover: Uint16Array | null = null // for each pixel, which thing covers it (0: the ground or nothing)
  hidden: ((i: number, x: number, y: number) => boolean) | null = null // a pixel that something in front covers is not drawn

  constructor(readonly w: number, readonly h: number, readonly ox: number, readonly oy: number, readonly look: Look, into?: Uint8ClampedArray) {
    this.buf = into?.fill(0) ?? new Uint8ClampedArray(w * h * 4) // `into` must be w * h * 4 long
  }

  X(gx: number, gy: number): number {
    return this.ox + Math.round((gx - gy) * 12)
  }

  Y(gx: number, gy: number, z: number): number {
    return this.oy + Math.round((gx + gy) * 6 - z)
  }

  put(x: number, y: number, c: Paint): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const at = y * this.w + x
    if (this.hidden?.(at, x, y)) return
    const { mul, glow, haze, fog } = this.look
    let r: number, g: number, b: number
    let h = fog ? inFog(this.hz) : this.hz
    if (typeof c === 'object' && 'pool' in c) {
      const d = rgb(c.day), l = rgb(c.lit)
      // a lamp shows as far as the light has gone, from day (not at all) to night (in full)
      const gain = glow * Math.max(0, Math.min(1, (1 - lum(...mul)) / (1 - lum(...NIGHT))))
      // written so that at full night this is `lit` to the last bit
      r = l[0] * gain + d[0] * (mul[0] - NIGHT[0] * gain)
      g = l[1] * gain + d[1] * (mul[1] - NIGHT[1] * gain)
      b = l[2] * gain + d[2] * (mul[2] - NIGHT[2] * gain)
      // a lit place stays a little out of the haze, unless the haze is brighter than it: then less haze would darken it
      if (h && lum(...haze) < lum(r, g, b)) h *= 1 - 0.45 * glow
    } else if (typeof c === 'object' && 'lit' in c) {
      const d = rgb(c.day), l = rgb(c.lit)
      r = d[0] * mul[0]
      g = d[1] * mul[1]
      b = d[2] * mul[2]
      r += (l[0] - r) * glow
      g += (l[1] - g) * glow
      b += (l[2] - b) * glow
      h *= 1 - 0.45 * (c.always ? 1 : glow)
    } else {
      const v = rgb(c)
      r = v[0] * mul[0]
      g = v[1] * mul[1]
      b = v[2] * mul[2]
    }
    if (h) {
      r += (haze[0] - r) * h
      g += (haze[1] - g) * h
      b += (haze[2] - b) * h
    }
    const i = at * 4, B = this.buf
    B[i] = r
    B[i + 1] = g
    B[i + 2] = b
    B[i + 3] = 255
    if (this.cover) this.cover[at] = this.item
  }

  // Light around a lamp: blended over what is there, stronger with the night. It covers nothing.
  halo(x: number, y: number, c: Colour, a = 1): void {
    const k = a * this.look.glow
    if (k <= 0 || x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const at = y * this.w + x
    if (this.hidden?.(at, x, y)) return
    const v = rgb(c), h = (this.look.fog ? inFog(this.hz) : this.hz) * 0.55, haze = this.look.haze
    const i = at * 4, B = this.buf
    const under = B[i + 3] as number
    const at3 = (n: number): number => (v[n] as number) + ((haze[n] as number) - (v[n] as number)) * h
    const [r, g, bl] = [at3(0), at3(1), at3(2)]
    if (under === 0) {
      B[i] = r
      B[i + 1] = g
      B[i + 2] = bl
    } else {
      const ur = B[i] as number, ug = B[i + 1] as number, ub = B[i + 2] as number
      const nr = ur + (r - ur) * k, ng = ug + (g - ug) * k, nb = ub + (bl - ub) * k
      if (lum(nr, ng, nb) >= lum(ur, ug, ub)) { // light never darkens: a lamp before a brighter wall leaves it as it is
        B[i] = nr
        B[i + 1] = ng
        B[i + 2] = nb
      }
    }
    B[i + 3] = Math.max(under, Math.round(255 * k))
  }

  // Both faces take their width from the columns of their two ends, not from their length: rounded on its own, a length can come out a column short of the corner the other face starts at.
  // The front left face of a box (the plane at gy): the texture is sheared down to the right.
  faceL(gx0: number, gx1: number, gy: number, z0: number, z1: number, tex: Tex): void {
    const X0 = this.X(gx0, gy), W = this.X(gx1, gy) - X0, Y0 = this.Y(gx0, gy, z0)
    if (X0 >= this.w || X0 + W <= 0) return
    for (let u = 0; u < W; u++) for (let v = 0; v < z1 - z0; v++) this.tx(X0 + u, Y0 + (u >> 1) - 1 - v, tex, u, v, W)
  }

  // The front right face (the plane at gx), sheared up to the right.
  faceR(gx: number, gy0: number, gy1: number, z0: number, z1: number, tex: Tex): void {
    const X0 = this.X(gx, gy1), W = this.X(gx, gy0) - X0, Y0 = this.Y(gx, gy1, z0)
    if (X0 >= this.w || X0 + W <= 0) return
    for (let u = 0; u < W; u++) for (let v = 0; v < z1 - z0; v++) this.tx(X0 + u, Y0 - (u >> 1) - 1 - v, tex, u, v, W)
  }

  private tx(x: number, y: number, tex: Tex, u: number, v: number, w: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const c = typeof tex === 'function' ? tex(u, v, w) : tex
    if (c) this.put(x, y, c)
  }

  // A horizontal plane; a texture function is given the place on the grid.
  top(gx0: number, gx1: number, gy0: number, gy1: number, z: number, tex: Tex): void {
    const xa = this.X(gx0, gy1), xb = this.X(gx1, gy0), ya = this.Y(gx0, gy0, z), yb = this.Y(gx1, gy1, z)
    const oy = this.oy - z, e = 0.04
    for (let y = Math.max(0, ya - 1); y <= Math.min(this.h - 1, yb); y++) {
      for (let x = Math.max(0, xa); x <= Math.min(this.w - 1, xb); x++) {
        const c = (x + 0.5 - this.ox) / 12, s = (y + 0.5 - oy) / 6, gx = (s + c) / 2, gy = (s - c) / 2
        if (gx < gx0 - e || gx > gx1 + e || gy < gy0 - e || gy > gy1 + e) continue
        this.tx(x, y, tex, gx, gy, 0)
      }
    }
  }

  // The inked edges of a box.
  edges(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, ink: Colour = SOFT): void {
    const L = this.X(x0, y1), M = this.X(x1, y1), R = this.X(x1, y0)
    const yl = this.Y(x0, y1, 0), ym = this.Y(x1, y1, 0), yr = this.Y(x1, y0, 0), yt = this.Y(x0, y0, 0), T = this.X(x0, y0)
    for (let v = z0; v < z1; v++) {
      this.put(L, yl - 1 - v, ink)
      this.put(M, ym - 1 - v, ink)
      this.put(R - 1, yr - v, ink)
    }
    for (let u = 0; u < M - L; u++) {
      this.put(L + u, yl + (u >> 1) - z1, ink)
      this.put(L + u, yl + (u >> 1) - z0 - 1, ink)
    }
    for (let u = 0; u < R - M; u++) {
      this.put(M + u, ym - (u >> 1) - z1, ink)
      this.put(M + u, ym - (u >> 1) - z0 - 1, ink)
    }
    for (let u = 0; u < T - L; u++) this.put(L + u, yl - (u >> 1) - z1, ink)
    for (let u = 0; u < R - T; u++) this.put(T + u, yt + (u >> 1) - z1, ink)
  }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: Colour, o: { top?: Tex; L?: Tex; R?: Tex; ink?: Colour } = {}): void {
    this.top(x0, x1, y0, y1, z1, o.top ?? (this.look.snow ? SNOW : col))
    this.faceL(x0, x1, y1, z0, z1, o.L ?? shade(col, 0.86))
    this.faceR(x1, y0, y1, z0, z1, o.R ?? shade(col, 0.7))
    this.edges(x0, x1, y0, y1, z0, z1, o.ink)
  }
}
