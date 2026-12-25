// The buildings of the neighbours: walls with their windows, shops at street level, roofs and what stands on them.
import { clean, glyphOf } from '../font'
import { draw, FLOOR, GZ, INK, shade, SNOW, SNOW_SHADE, SOFT, type Brush, type Colour, type Paint, type Tex } from './brush'
import { tree } from './props'

export type StyleName = 'brick' | 'slate' | 'cream' | 'sage' | 'pink' | 'concrete'
export type RoofName = 'technical' | 'tank' | 'aerials' | 'garden'
export type House = { x0: number; x1: number; y0: number; y1: number; f: number; style: StyleName; roof: RoofName; seed: number; shop?: 'L' | 'R' | 'RL'; tank?: readonly [number, number] }
export type Shop = { x0: number; x1: number; y0: number; y1: number; wall: string; band: string; roofc: string; seed: number }

type Style = { wall: string; band: string; frame: string; roof: string; tex: 'brick' | 'panel' | 'plain' | 'balcony' }
export const STYLES: Record<StyleName, Style> = {
  brick: { wall: '#b5806a', band: '#d9c9ae', frame: '#6b4a44', roof: '#8d8983', tex: 'brick' },
  slate: { wall: '#8791a6', band: '#626b83', frame: '#4c546b', roof: '#8b8e95', tex: 'panel' },
  cream: { wall: '#d6c8a6', band: '#a98a63', frame: '#7c6a54', roof: '#a19b90', tex: 'plain' },
  sage: { wall: '#9aab93', band: '#6e8069', frame: '#55654f', roof: '#8f9189', tex: 'plain' },
  pink: { wall: '#c79d92', band: '#e0d0ba', frame: '#80594f', roof: '#94908a', tex: 'balcony' },
  concrete: { wall: '#a9abad', band: '#808388', frame: '#5f6269', roof: '#8b8b8b', tex: 'panel' },
}
const GLASS = '#26324f'
const GLINT = '#3d4f7a'
const LIT = ['#ffd66b', '#ffd66b', '#f7bd5a', '#ffe7a3', '#a9cdf5']
const AWNINGS = ['#d8493f', '#2f9e8f', '#e0a02c', '#4f6fd0', '#b2559a']
export const NAMES = ['CAFE', 'PAIN', 'LIVRES', 'VELOS', 'FLEURS', 'DISQUES', 'PRESSE', 'THE', 'KEBAB', 'OPTIQUE']

const glow = (day: Colour, lit: Colour): Paint => ({ day, lit })

// Whether the letter of a sign has a pixel at column x, row y (0 at the top).
const lettered = (name: string, x: number, y: number): boolean => {
  const i = Math.floor(x / 4)
  const g = x >= 0 && x % 4 < 3 && i < name.length ? glyphOf(name[i] as string) : null
  return g !== null && g !== undefined && g[y]?.[x % 4] === '#'
}

// The ground floor of a shop: sign, awning, window and door. `u` runs along the wall of width `w`, `q` up from the pavement.
function shopfront(b: Brush, u: number, q: number, w: number, seed: number, k: number, wall: string, band: string, frame: string): Paint | null {
  const m = Math.max(1, Math.round(w / 42))
  const j = Math.min(m - 1, Math.floor((u * m) / w)), a = Math.floor((j * w) / m), wide = Math.floor(((j + 1) * w) / m) - a, d = u - a
  const col = AWNINGS[Math.floor(draw(seed, j) * 5)] as string
  if (d < 2 || d >= wide - 2) return shade(wall, k * 0.95)
  if (q >= 36) {
    if (q === 36 || q === 45) return shade(col, 0.6)
    let name = NAMES[(seed * 3 + j) % NAMES.length] as string
    if (name.length * 4 + 4 > wide - 4) name = 'BAR'
    name = clean(name)
    const on = q >= 39 && q <= 43 && lettered(name, d - ((wide - name.length * 4 + 1) >> 1), 43 - q)
    return on ? { day: '#fff6e0', lit: '#fff0c0', always: true } : glow(shade(col, k), shade(col, 0.62))
  }
  if (q >= 28) {
    const stripe = Math.floor(d / 4) % 2
    if (q === 28 && d % 4 === 3) return null
    return shade(stripe ? '#f3ede0' : col, k * (q < 31 ? 0.85 : 1))
  }
  if (q < 4) return shade(band, k * 0.75)
  const door = d > wide - 15 && d < wide - 4
  if (d % 20 === 3 || (door && (d === wide - 14 || d === wide - 5))) return shade(frame, k)
  if (b.look.shutters && draw(seed, j, 31) < 0.22) return shade(q % 3 === 0 ? '#7f8694' : '#9aa1ae', k)
  const o = Math.floor((d - 4) / 5), obj = !door && (d - 4) % 5 !== 4 && q < 7 + Math.floor(draw(seed, j, o) * 8)
  const day = obj ? shade(AWNINGS[Math.floor(draw(seed, o, 2) * 5)] as string, 0.8) : q > 23 ? '#c4e2ec' : '#7fb0c8'
  return glow(day, obj ? (q % 3 ? '#8f6236' : '#a87742') : q === 17 && !door ? '#b98a4c' : q > 23 ? '#ffe9ab' : q > 12 ? '#f3cd7e' : '#e2b566')
}

// The wall of a neighbour as a texture: the same rhythm as ours, a floor of 46 and a slab of 6, windows of 19 by 23 about every 32 px.
export function wallTex(b: Brush, h: House, side: 'L' | 'R'): Tex {
  const st = STYLES[h.style], k = side === 'R' ? 0.845 : 1, seed = h.seed + (side === 'R' ? 50 : 0)
  const wall = shade(st.wall, k), band = shade(st.band, k), frame = shade(st.frame, k), dark = shade(st.wall, k * 0.9), light = shade(st.wall, Math.min(1.15, k * 1.08))
  const top = h.f * FLOOR + 6, shop = h.shop?.includes(side) === true
  return (u, v, w) => {
    const zz = v - 6
    if (zz < 0) return shade(st.band, k * 0.8)
    if (v >= top) return v >= top + 5 ? shade(st.band, k * 1.12) : v === top ? dark : band
    const i = Math.floor(zz / FLOOR), q = zz - i * FLOOR
    if (q >= 46) return q === 46 ? shade(st.band, k * 0.82) : band
    const n = Math.max(1, Math.round(w / 32)), j = Math.min(n - 1, Math.floor((u * n) / w))
    const a = Math.floor((j * w) / n), du = u - a - ((Math.floor(w / n) - 19) >> 1), r = 34 - q // r: 0 at the top of the window
    if (i === 0 && shop) return shopfront(b, u, q, w, seed, k, st.wall, st.band, st.frame)
    if (i === 0 && j === seed % n && du >= 2 && du < 17 && q < 31) {
      if (du === 2 || du === 16 || q === 30 || du === 9) return frame
      return glow(q > 24 ? '#a9cfe0' : '#3a4663', q > 24 ? '#ffe7a3' : '#f3cb74')
    }
    if (du >= 0 && du < 19 && r >= 0 && r < 23) {
      if (du === 0 || du === 18 || r === 0 || r === 22) return frame
      const lot = draw(seed, i, j)
      const day = (): Colour => {
        if (lot > 0.9 && r < 12) return shade(r % 3 === 2 ? '#b9b3a2' : '#d8d2c0', k) // a blind
        if (du === 9 && st.tex !== 'plain') return frame
        const g = 2 + Math.floor((r - 2) * 1.4)
        return r > 2 && r < 10 && (du === g || du === g + 1) ? GLINT : GLASS
      }
      if (lot >= b.look.share) return day()
      if (du === 9 && st.tex !== 'plain') return frame
      const c = LIT[Math.floor(draw(seed, i, j, 3) * LIT.length)] as string, t = draw(seed, i, j, 4)
      if (t < 0.3 && r < 9) return glow(day(), shade(c, 0.82))
      if (t > 0.82 && r > 10 && ((du > 5 && du < 13 && r > 15) || (du > 6 && du < 12 && r < 15))) return glow(day(), '#4a3418') // somebody
      return glow(day(), c)
    }
    if (du >= -1 && du < 20 && r === 23) return light
    if (st.tex === 'balcony' && i > 0 && du >= -3 && du < 22 && q >= 3 && q < 11) return q === 10 || q === 3 ? SOFT : (du + 3) % 3 === 0 ? SOFT : wall
    if (i > 0 && draw(seed, i, j, 9) < 0.12 && du > 4 && du < 15 && q > 3 && q < 10) return q === 9 || q === 4 ? shade('#c9ced3', k) : q % 2 ? shade('#8c949c', k) : shade('#c9ced3', k)
    if (st.tex === 'brick' && q % 6 === 0 && (u + (q % 12 ? 0 : 6)) % 12 < 4) return dark
    if (st.tex === 'panel' && u === a && j) return dark
    if (u < 2) return light
    return wall
  }
}

// ---------- roofs ----------
// The roof: a parapet and a floor under it, in one plane.
function roofPlane(b: Brush, h: House): void {
  const st = STYLES[h.style], z = h.f * FLOOR, H = 7, rim = 0.42, { x0, x1, y0, y1 } = h
  const cop = shade(st.band, 1.12), inL = shade(st.band, 0.74), inR = shade(st.band, 0.6), fl2 = shade(st.roof, 0.94), sh = shade(st.roof, 0.8)
  b.top(x0, x1, y0, y1, z + H, (gx, gy) => {
    if (gx < x0 + rim || gx > x1 - rim || gy < y0 + rim || gy > y1 - rim) return b.look.snow ? SNOW : cop
    const d = H / 12, X = gx - d, Y = gy - d // the ray goes H px down
    if (X < x0 + rim || Y < y0 + rim) return X - x0 < Y - y0 ? inR : inL
    if (b.look.snow) return X < x0 + rim + 0.55 ? shade(SNOW_SHADE, 0.88) : SNOW_SHADE
    if (X < x0 + rim + 0.55) return sh
    if (h.roof === 'garden') return Math.floor(X * 3) % 2 ? '#b98d5c' : '#ad8152'
    return (Math.floor(X / 2) + Math.floor(Y / 2)) & 1 ? st.roof : fl2
  })
}
function airUnit(b: Brush, x: number, y: number, z: number, k = 1): void {
  b.box(x, x + 1.7 * k, y, y + 1.3 * k, z, z + Math.round(10 * k), '#d3d7da', {
    top: (a, c) => {
      const r = Math.hypot(a - x - 0.85 * k, c - y - 0.65 * k)
      return r < 0.5 * k ? (r < 0.14 ? '#c9ced3' : '#59616b') : '#d3d7da'
    },
    L: (u, v) => shade(v % 2 && u > 2 && u < 17 && v < 8 ? '#8c949c' : '#c3c8cc', 0.95),
  })
}
function hut(b: Brush, x: number, y: number, z: number, col = '#c9c2b4'): void {
  b.box(x, x + 3, y, y + 2.4, z, z + 26, col, {
    L: (u, v) => (u > 12 && u < 24 && v < 21 ? (u === 13 || u === 23 || v === 20 ? shade(col, 0.5) : u === 21 && v === 9 ? '#f4c430' : '#7d5a48') : shade(col, 0.86)),
  })
  if (!b.look.snow) b.top(x + 0.3, x + 2.7, y + 0.3, y + 2.1, z + 26, shade(col, 0.92))
}
function waterTank(b: Brush, x: number, y: number, z: number): void {
  const cx = b.X(x, y), cy = b.Y(x, y, z), R = 14, tone = ['#6f4630', '#a56a44', '#b87a50', '#a0643f', '#855236', '#6a4029']
  for (const [dx, dy] of [[-10, 0], [0, 5], [10, 0], [0, -5]] as const) {
    for (let v = 0; v < 18; v++) {
      b.put(cx + dx, cy + dy - v, SOFT)
      b.put(cx + dx + 1, cy + dy - v, '#5a5560')
    }
  }
  for (let i = -10; i <= 10; i++) b.put(cx + i, cy - 9 + Math.round((10 - Math.abs(i)) / 2), SOFT)
  const e = (d: number): number => Math.round(7 * Math.sqrt(Math.max(0, 1 - (d / (R + 0.5)) ** 2)))
  for (let d = -R; d <= R; d++) {
    const lo = cy - 15 + e(d), hi = cy - 41 + e(d)
    for (let yy = hi; yy <= lo; yy++) {
      const v = lo - yy, t = tone[Math.min(5, Math.floor(((d + R) / (2 * R + 1)) * 6))] as string
      b.put(cx + d, yy, Math.abs(d) === R || v === 0 ? INK : v === 6 || v === 18 ? '#4d4a55' : d % 5 === 0 ? shade(t, 0.86) : t)
    }
  }
  for (let d = -R - 1; d <= R + 1; d++) {
    const lo = cy - 41 + Math.round(7 * Math.sqrt(Math.max(0, 1 - (d / (R + 1.5)) ** 2))), hi = cy - 41 - 13 + Math.round((Math.abs(d) * 13) / (R + 1))
    for (let yy = hi; yy <= lo; yy++) b.put(cx + d, yy, yy === hi || yy === lo ? INK : d < -4 ? '#7b8290' : d < 5 ? '#666d7c' : '#535967')
  }
}
function aerial(b: Brush, x: number, y: number, z: number, h: number): void {
  const X = b.X(x, y), Y = b.Y(x, y, z)
  b.box(x - 0.4, x + 0.4, y - 0.4, y + 0.4, z, z + 4, '#8c949c')
  for (let v = 3; v < h; v++) b.put(X, Y - v, v % 6 < 3 ? '#d9dbe0' : '#c9473c')
  for (const [v, w] of [[h - 6, 3], [h - 11, 5], [h - 16, 4]] as const) for (let d = -w; d <= w; d++) b.put(X + d, Y - v, SOFT)
  const red: Paint = { day: '#ff4d3d', lit: '#ff4d3d', always: true }
  b.put(X, Y - h, red)
  b.put(X, Y - h - 1, red)
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -2]] as const) b.halo(X + dx, Y - h + dy, '#8a2f3c')
}
function dish(b: Brush, x: number, y: number, z: number): void {
  const X = b.X(x, y), Y = b.Y(x, y, z)
  for (let v = 0; v < 8; v++) b.put(X, Y - v, SOFT)
  const rows = ['..ooo..', '.owwwo.', 'owwwwwo', 'owwsswo', 'owssswo', '.osswo.', '..ooo..']
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] !== '.') b.put(X - 4 + i, Y - 14 + j, row[i] === 'o' ? SOFT : row[i] === 'w' ? '#e6e9ec' : '#aab2ba')
  })
}
function solar(b: Brush, x: number, y: number, z: number): void {
  for (let i = 0; i < 3; i++) {
    b.box(x + i * 1.5, x + i * 1.5 + 1.15, y, y + 3, z + 2, z + 5, '#2f4f8f', {
      top: (a, c) => (Math.floor((c - y) * 2.2) !== Math.floor((c - y - 0.1) * 2.2) ? '#8fb0dd' : Math.floor((a - x - i * 1.5) * 1.8) ? '#2f4f8f' : '#3b60a6'),
    })
  }
}
function skylight(b: Brush, x: number, y: number, z: number): void {
  b.box(x, x + 2.2, y, y + 1.7, z, z + 5, '#c9ced3', { top: (a, c) => ((a - x) % 0.75 < 0.1 || (c - y) % 0.85 < 0.1 ? '#e6e9ec' : { day: '#86bcd6', lit: '#ffdf8e' }) })
}
function chimney(b: Brush, x: number, y: number, z: number): void {
  b.box(x, x + 0.8, y, y + 0.8, z, z + 15, '#a5644e')
  b.box(x - 0.1, x + 0.9, y - 0.1, y + 0.9, z + 15, z + 17, '#d9c9ae')
}
function planter(b: Brush, x0: number, x1: number, y0: number, y1: number, z: number): void {
  b.box(x0, x1, y0, y1, z, z + 6, '#4f9a4c', { L: '#a55a38', R: '#84452b', top: (a, c) => (b.look.snow ? SNOW : draw(Math.floor(a * 5), Math.floor(c * 5)) < 0.3 ? '#6dbd5e' : '#4f9a4c') })
}

const ROOFS: Record<RoofName, (b: Brush, h: House, z: number) => void> = {
  technical(b, h, z) {
    hut(b, h.x0 + 1, h.y0 + 1, z)
    b.box(h.x0 + 4.4, h.x1 - 1.4, h.y0 + 1.6, h.y0 + 2.15, z, z + 6, '#b9bec3')
    airUnit(b, h.x1 - 3, h.y0 + 2.6, z)
    airUnit(b, h.x1 - 5.4, h.y0 + 3.2, z)
    airUnit(b, h.x1 - 3, h.y0 + 4.6, z)
    if (h.y1 - h.y0 > 7) {
      skylight(b, h.x0 + 1.6, h.y1 - 3, z)
      dish(b, h.x1 - 1.6, h.y1 - 1.6, z)
    }
  },
  tank(b, h, z) {
    aerial(b, h.x0 + 1.2, h.y0 + (h.y1 - h.y0) * 0.55, z, 30)
    const [x, y] = h.tank ?? [h.x0 + (h.x1 - h.x0) * 0.46, h.y0 + (h.y1 - h.y0) * 0.4]
    waterTank(b, x, y, z)
    chimney(b, h.x1 - 1.8, h.y0 + (h.tank ? 5.2 : 3.4), z)
    airUnit(b, h.x0 + 1.2, h.y1 - 2.6, z)
    airUnit(b, h.x0 + 3.4, h.y1 - 2.6, z)
  },
  aerials(b, h, z) {
    hut(b, h.x0 + 1.2, h.y0 + 1, z, '#b9bec6')
    aerial(b, h.x0 + 5.6, h.y0 + 1.6, z, 52)
    aerial(b, h.x0 + 7.4, h.y0 + 2.6, z, 36)
    dish(b, h.x0 + 2, h.y1 - 2.6, z)
    dish(b, h.x0 + 4, h.y1 - 1.8, z)
    solar(b, h.x1 - 5.4, h.y1 - 4.4, z)
  },
  garden(b, h, z) {
    planter(b, h.x0 + 0.8, h.x1 - 0.8, h.y0 + 0.8, h.y0 + 1.9, z)
    tree(b, h.x0 + 2, h.y0 + 1.5, z + 5, 2, 1)
    tree(b, h.x0 + 4.6, h.y0 + 1.5, z + 5, 1, 2)
    tree(b, h.x1 - 2, h.y0 + 1.5, z + 5, 2, 3)
    planter(b, h.x0 + 0.8, h.x0 + 1.9, h.y0 + 3, h.y1 - 1, z)
    tree(b, h.x0 + 1.4, h.y1 - 2, z + 5, 2, 5)
    hut(b, h.x1 - 4, h.y0 + 2.6, z, '#d9cdb6')
    b.box(h.x0 + 3.4, h.x0 + 4.8, h.y1 - 2.4, h.y1 - 1.4, z + 5, z + 7, '#e6dcc2')
  },
}

export function house(b: Brush, h: House): void {
  const top = h.f * FLOOR + 7
  roofPlane(b, h)
  b.faceL(h.x0, h.x1, h.y1, GZ, top, wallTex(b, h, 'L'))
  b.faceR(h.x1, h.y0, h.y1, GZ, top, wallTex(b, h, 'R'))
  b.edges(h.x0, h.x1, h.y0, h.y1, GZ, top)
  ROOFS[h.roof](b, h, h.f * FLOOR)
  // the front parapets pass again in front of what stands on the roof
  const cop = STYLES[h.style].band
  b.faceL(h.x0, h.x1, h.y1, top - 2, top, shade(cop, 1.12))
  b.faceR(h.x1, h.y0, h.y1, top - 2, top, shade(cop, 0.95))
}

// A shop of one storey.
export function shop(b: Brush, s: Shop): void {
  const q0 = GZ
  const front = (k: number): Tex => (u, v, w) =>
    v >= 38 ? shade(s.band, k * (v >= 41 ? 1.1 : 0.95)) : v < 2 ? shade(s.band, k * 0.7) : (shopfront(b, u, v < 28 ? v + 1 : Math.min(45, v + 7 - (v < 30 ? 7 : 0) + (v < 30 ? 0 : 1)), w, s.seed, k, s.wall, s.band, '#5b4a44') ?? shade('#7fb0c8', k))
  b.top(s.x0, s.x1, s.y0, s.y1, q0 + 43, (gx, gy) => {
    if (gx < s.x0 + 0.35 || gx > s.x1 - 0.35 || gy < s.y0 + 0.35 || gy > s.y1 - 0.35) return b.look.snow ? SNOW : shade(s.band, 1.1)
    const X = gx - 0.4, Y = gy - 0.4
    if (X < s.x0 + 0.35 || Y < s.y0 + 0.35) return shade(s.band, 0.7)
    if (b.look.snow) return SNOW_SHADE
    return Math.floor(X * 1.5) & 1 ? s.roofc : shade(s.roofc, 0.92)
  })
  b.faceL(s.x0, s.x1, s.y1, q0, q0 + 43, front(1))
  b.faceR(s.x1, s.y0, s.y1, q0, q0 + 43, front(0.85))
  b.edges(s.x0, s.x1, s.y0, s.y1, q0, q0 + 43, INK)
  airUnit(b, s.x0 + 0.8, s.y0 + 0.9, q0 + 39, 0.75)
  airUnit(b, s.x0 + 2.6, s.y0 + 0.9, q0 + 39, 0.75)
  chimney(b, s.x0 + 0.9, s.y1 - 1.6, q0 + 39)
}
