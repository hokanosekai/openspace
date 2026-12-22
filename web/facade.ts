// The building seen from outside: the facade of the floors under the shown one, one window per desk, and the street at its foot. Pure: floors, sessions and a light in, pixels in a Painter out.
// The layer is drawn in the room's own pixels, with its left edge `ox` pixels before the left edge of the room, so a point of the building is `at(gx, gy, z)` shifted by `ox`.
import { HALL_SEATS, SEATS, type FloorInfo, type SessionView } from '../shared/wire'
import { fnv1a } from '../shared/hash'
import { mixHex, type Light } from './daycycle'
import { drawText, fitText, textWidth } from './font'
import { CANVAS_H, ORIGIN, RD, RW, WALL } from './layout'
import { SLIDE_PCT } from './floors'
import { glow } from './light'
import { at } from './proj'
import { toGrid } from './iso'
import { ASLEEP_MUL, INK, type Painter } from './sprites'

export const SLAB = 6 // the thickness of the slab of a floor, as the room draws it
export const FLOOR_H = WALL + SLAB // from the slab of a floor to the slab of the next
export const SLIDE_PAD = Math.ceil((CANVAS_H * SLIDE_PCT) / 100) + 4 // the layer reaches this far under the page: the slide of the building (SLIDE_PCT of the room) plus a margin, so it never shows a gap

export type Face = 'left' | 'right'
// The left face runs along the front edge of the slab on the left (RW cells), the right face along the one on the right (RD cells). A position on a face is counted in cells from its left end on the screen.
export const FACE_LEN: Record<Face, number> = { left: RW, right: RD }
const SLOPE: Record<Face, number> = { left: 0.5, right: -0.5 }

export type WindowState = 'lit' | 'blue' | 'dark'
export type FacadeSession = Pick<SessionView, 'floor' | 'seat' | 'status'>

export const windowCount = (floor: number): number => (floor === 0 ? HALL_SEATS : SEATS)

// The window of a seat is fixed: the first half of the seats on the left face from left to right, the others on the right face. The hall has no island 2, so it has four windows a face.
export function windowSlot(i: number, floor: number): { face: Face; slot: number; of: number } {
  const of = windowCount(floor) / 2
  return { face: i < of ? 'left' : 'right', slot: i % of, of }
}

// What each window says about the session at its seat: busy or asking is lit, idle is a blue screen saver, a stale session and an empty seat are dark.
export function windowStates(sessions: Iterable<FacadeSession>, floor: number): WindowState[] {
  const out: WindowState[] = Array.from({ length: windowCount(floor) }, () => 'dark')
  for (const s of sessions) {
    if (s.floor !== floor || s.seat === null || s.seat >= out.length) continue
    out[s.seat] = s.status === 'working' || s.status === 'waiting_perm' ? 'lit' : s.status === 'idle' ? 'blue' : 'dark'
  }
  return out
}

// The z of the top of the wall of the k-th floor under the shown one (k from 1), counted from the floor of the shown one: it starts under the slab of the floor above.
export const bandTop = (k: number): number => -SLAB - FLOOR_H * (k - 1)

// How many floors under the shown one are drawn: those that start above the bottom of the page (their highest corner, on the right edge).
export function facadeFloors(shown: number, bottom: number): number {
  let n = 0
  while (n < shown && at(RW, 0, bandTop(n + 1))[1] < bottom) n++
  return n
}

// The last path segment of a repo, as the cornice shows it.
export const repoLabel = (repo: string): string => repo.split('/').filter((s) => s !== '').pop() ?? repo

const ARR = [0, 1, 2] as const
const hv = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
export const mulHex = (c: string, m: readonly [number, number, number]): string => `#${ARR.map((i) => Math.max(0, Math.min(255, Math.round(hv(c, i) * (m[i] as number)))).toString(16).padStart(2, '0')).join('')}`

const WALL_C = { left: '#b9b3a8', right: '#9c968c' }
const SLAB_C = { left: '#9c6d43', right: '#7d5333' }
const BOARD = '#2a2f44'
const LETTERS = '#f1e7cf'
const WIN = { dark: '#202a46', glint: '#34426b', frame: '#6f6a62' }
const LIT = { day: '#e6cf86', night: '#ffd76a', figure: '#3a2612' }
const BLUE = { day: '#6f94dc', night: '#4f8cff' }
export const SIGN = 'openspace'
const FIG = ['..####..', '.######.', '.######.', '.######.', '..####..', '...##...', '.######.', '########', '########', '########']

export type FacadeIn = {
  shown: number
  floors: readonly FloorInfo[]
  sessions: Iterable<FacadeSession>
  light: Light
  ox: number // the left edge of the room in this layer
  bottom: number // the bottom of the page in this layer
}

export function drawFacade(p: Painter, o: FacadeIn): number {
  const count = facadeFloors(o.shown, o.bottom)
  const list = [...o.sessions]
  const keep = p.ox
  p.ox = o.ox
  const P = (face: Face, u: number, z: number): [number, number] => (face === 'left' ? at(u, RD, z) : at(RW, RD - u, z))
  const quad = (face: Face, u0: number, u1: number, z0: number, z1: number, c: string): void => p.fillPoly([P(face, u0, z0), P(face, u1, z0), P(face, u1, z1), P(face, u0, z1)], c)
  const bits = (rows: readonly string[], x: number, y: number, c: string): void => {
    rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '#') p.px(x + i, y + j, c) })
  }
  // The entrance of the hall, on the left face: a glass door and the sign of the building over it.
  const door = (zf: number, m: readonly [number, number, number], night: number): void => {
    const u0 = 7.1, u1 = 8.9
    quad('left', u0, u1, zf + 30, zf, mulHex('#3b3d4a', m))
    quad('left', u0 + 0.15, u1 - 0.15, zf + 28, zf, mixHex('#a9e2f5', '#f5cf7a', night))
    p.line(...P('left', 8, zf + 28), ...P('left', 8, zf), mulHex('#3b3d4a', m))
    p.line(...P('left', 7.8, zf + 14), ...P('left', 7.8, zf + 10), mulHex('#f1e7cf', m))
    p.line(...P('left', 8.2, zf + 14), ...P('left', 8.2, zf + 10), mulHex('#f1e7cf', m))
    const w = textWidth(SIGN)
    const [x, y] = P('left', 8, zf + 44)
    quad('left', 8 - (w / 2 + 2) / 12, 8 + (w / 2 + 2) / 12, zf + 44, zf + 37, mulHex(BOARD, m))
    drawText(p, SIGN, Math.round(x - w / 2), Math.round(y + 1 + (-w / 2) * SLOPE.left), '#f4c430', SLOPE.left)
  }
  for (let k = 1; k <= count; k++) {
    const n = o.shown - k
    const info = o.floors.find((f) => f.n === n)
    const asleep = info?.asleep === true
    const m: readonly [number, number, number] = asleep ? [o.light.mul[0] * ASLEEP_MUL[0], o.light.mul[1] * ASLEEP_MUL[1], o.light.mul[2] * ASLEEP_MUL[2]] : o.light.mul
    const wins = windowStates(list, n)
    const zf = -FLOOR_H * k // the floor of this level, seen from the shown floor
    for (const face of ['left', 'right'] as const) {
      const len = FACE_LEN[face]
      quad(face, 0, len, zf + WALL, zf, mulHex(WALL_C[face], m))
      quad(face, 0, len, zf, zf - SLAB, mulHex(SLAB_C[face], m))
      const wide = n === 0 ? 1.6 : 1.5
      wins.forEach((state, i) => {
        const w = windowSlot(i, n)
        if (w.face !== face) return
        const c = ((w.slot + 0.5) * len) / w.of
        const u0 = c - wide / 2, u1 = c + wide / 2
        const z0 = zf + 34, z1 = zf + 12
        const night = o.light.night
        quad(face, u0, u1, z0, z1, state === 'lit' ? mixHex(LIT.day, LIT.night, night) : state === 'blue' ? mixHex(BLUE.day, BLUE.night, night) : mulHex(WIN.dark, m))
        if (state === 'dark') p.line(...P(face, u0 + 0.2, z0 - 3), ...P(face, u0 + 0.7, z0 - 9), mulHex(WIN.glint, m))
        if (state === 'lit') {
          const [x, y] = P(face, c, z1 + 1)
          bits(FIG, Math.round(x) - 4, Math.round(y) - FIG.length, LIT.figure) // upright: a figure does not slope with the wall
        }
        p.strokePoly([P(face, u0, z0), P(face, u1, z0), P(face, u1, z1), P(face, u0, z1)], mulHex(WIN.frame, m))
      })
      if (n === 0 && face === 'left') door(zf, m, o.light.night)
      if (n !== 0 && info?.repo) {
        const name = fitText(repoLabel(info.repo), FACE_LEN.left * 12 - 24)
        if (face === 'left' && name !== '') {
          const w = textWidth(name)
          const u = FACE_LEN.left / 2
          const [x, y] = P('left', u, zf + 44)
          quad('left', u - (w / 2 + 2) / 12, u + (w / 2 + 2) / 12, zf + 44, zf + 37, mulHex(BOARD, m))
          drawText(p, name, Math.round(x - w / 2), Math.round(y + 1 + (-w / 2) * SLOPE.left), mulHex(LETTERS, m), SLOPE.left)
        }
      }
    }
  }
  if (count > 0) {
    const top = bandTop(1), foot = bandTop(count) - FLOOR_H
    for (let k = 1; k <= count; k++) for (const face of ['left', 'right'] as const) p.line(...P(face, 0, bandTop(k)), ...P(face, FACE_LEN[face], bandTop(k)), INK)
    for (const face of ['left', 'right'] as const) p.line(...P(face, 0, foot), ...P(face, FACE_LEN[face], foot), INK)
    p.line(...P('left', 0, top), ...P('left', 0, foot), INK)
    p.line(...P('left', RW, top), ...P('left', RW, foot), INK)
    p.line(...P('right', RD, top), ...P('right', RD, foot), INK)
  }
  p.ox = keep
  return count
}

// ---------- the street ----------
// A block of the city at the foot of the building, drawn as an L under its two faces: a pavement, a kerb, a road, a kerb and the pavement of the other side, where the bottoms of the opposite buildings stand.
// Everything is counted in cells from the footprint of the building: a point is at distance d of it when d is the larger of its gap to the right face and to the left face.
export const ARM = 3 // how far the two arms run past the ends of the building
const PAV = 2.4
const KERB = 0.3
const ROAD = 3.6
const FAR = 1.5
export const EDGES = [0, PAV, PAV + KERB, PAV + KERB + ROAD, PAV + 2 * KERB + ROAD, PAV + 2 * KERB + ROAD + FAR] as const
const DEPTH = EDGES[5]
const THICK = 8 // the edge of the block, in pixels

export const groundZ = (shown: number): number => -SLAB - FLOOR_H * shown
export const STREET_MIN = 72 // the street is drawn when at least this many pixels of the page are left under its highest corner
export const streetFits = (shown: number, bottom: number): boolean => at(RW, 0, groundZ(shown))[1] + STREET_MIN < bottom

// A lane is a line at distance d from the building that goes along the left face, round the corner and along the right face: the way people walk and cars drive.
export const laneLength = (d: number): number => RW + d + ARM + (RD + d + ARM)
export function lanePoint(d: number, s: number): { gx: number; gy: number; dx: number; dy: number } {
  const a = RW + d + ARM
  if (s <= a) return { gx: -ARM + s, gy: RD + d, dx: 1, dy: 0 }
  return { gx: RW + d, gy: RD + d - (s - a), dx: 0, dy: -1 }
}

const STREET = {
  pav: ['#c8c2b4', '#bfb9aa'], kerb: '#e8e3d6', road: '#4a4d5a', mark: '#e6dfb8', edgeL: '#7d7869', edgeR: '#656155',
  block: { top: '#6d7ba6', left: '#56658f', right: '#44527a' }, lamp: '#2b2e3a',
}

export type StreetIn = { shown: number; light: Light; ox: number; bottom: number }

export function drawStreet(p: Painter, o: StreetIn): boolean {
  if (!streetFits(o.shown, o.bottom)) return false
  const zg = groundZ(o.shown)
  const m = o.light.mul
  const night = o.light.night
  const keepX = p.ox, keepY = p.oy
  p.ox = o.ox
  const g = (gx: number, gy: number, z = zg): [number, number] => at(gx, gy, z)
  // the L between distance a and distance b
  const strip = (a: number, b: number, c: string | ((x: number, y: number) => string)): void => {
    p.fillPoly([g(-ARM, RD + a), g(RW + a, RD + a), g(RW + a, -ARM), g(RW + b, -ARM), g(RW + b, RD + b), g(-ARM, RD + b)], c)
  }
  const checker = (base: readonly string[]): ((x: number, y: number) => string) => (x, y) => {
    const q = toGrid(x - o.ox, y + zg, ORIGIN)
    return mulHex(base[(Math.floor(q.gx) + Math.floor(q.gy)) & 1] as string, m)
  }
  // the edge of the block under the outer kerb
  p.fillPoly([g(-ARM, RD + DEPTH), g(RW + DEPTH, RD + DEPTH), g(RW + DEPTH, RD + DEPTH, zg - THICK), g(-ARM, RD + DEPTH, zg - THICK)], mulHex(STREET.edgeL, m))
  p.fillPoly([g(RW + DEPTH, RD + DEPTH), g(RW + DEPTH, -ARM), g(RW + DEPTH, -ARM, zg - THICK), g(RW + DEPTH, RD + DEPTH, zg - THICK)], mulHex(STREET.edgeR, m))
  strip(EDGES[0], EDGES[1], checker(STREET.pav))
  strip(EDGES[1], EDGES[2], mulHex(STREET.kerb, m))
  strip(EDGES[2], EDGES[3], mulHex(STREET.road, m))
  strip(EDGES[3], EDGES[4], mulHex(STREET.kerb, m))
  strip(EDGES[4], EDGES[5], checker(STREET.pav))
  // the dashes of the middle of the road, one cell in two, none in the crossing
  const mid = (EDGES[2] + EDGES[3]) / 2
  for (let x = -ARM + 1; x < RW + EDGES[2]; x += 2) p.fillPoly([g(x, RD + mid - 0.07), g(x + 1, RD + mid - 0.07), g(x + 1, RD + mid + 0.07), g(x, RD + mid + 0.07)], mulHex(STREET.mark, m))
  for (let y = RD + EDGES[2] - 1; y > -ARM; y -= 2) p.fillPoly([g(RW + mid - 0.07, y), g(RW + mid + 0.07, y), g(RW + mid + 0.07, y - 1), g(RW + mid - 0.07, y - 1)], mulHex(STREET.mark, m))
  p.line(...g(-ARM, RD + DEPTH), ...g(RW + DEPTH, RD + DEPTH), INK)
  p.line(...g(RW + DEPTH, RD + DEPTH), ...g(RW + DEPTH, -ARM), INK)
  p.line(...g(-ARM, RD), ...g(-ARM, RD + DEPTH), INK)
  p.line(...g(RW, -ARM), ...g(RW + DEPTH, -ARM), INK)
  // the bottoms of the opposite buildings, in the colour of the city, along the far pavement
  const blocks: { gx: number; gy: number; w: number; d: number; h: number }[] = []
  const y0 = RD + EDGES[4] + 0.15, y1 = RD + EDGES[5] - 0.15, x0 = RW + EDGES[4] + 0.15, x1 = RW + EDGES[5] - 0.15
  for (let x = -ARM + 1, i = 0; x < RW + EDGES[4] - 3; i++) {
    const h = fnv1a(`block:L:${i}`)
    const w = 3 + (h % 3)
    blocks.push({ gx: x, gy: y0, w, d: y1 - y0, h: 9 + ((h >>> 8) % 6) })
    x += w + 0.3
  }
  for (let y = -ARM + 1, i = 0; y < RD + EDGES[4] - 3; i++) {
    const h = fnv1a(`block:R:${i}`)
    const w = 3 + (h % 3)
    blocks.push({ gx: x0, gy: y, w: x1 - x0, d: w, h: 9 + ((h >>> 8) % 6) })
    y += w + 0.3
  }
  blocks.push({ gx: x0, gy: y0, w: x1 - x0, d: y1 - y0, h: 12 })
  const city = { top: mulHex(mixHex(STREET.block.top, '#1a2148', night * 0.8), m), left: mulHex(mixHex(STREET.block.left, '#0e1230', night * 0.8), m), right: mulHex(mixHex(STREET.block.right, '#0a0e26', night * 0.8), m), window: mulHex(mixHex('#37426a', '#0a0e26', night * 0.8), m) }
  blocks.sort((a, b) => a.gx + a.gy - (b.gx + b.gy)).forEach((b) => {
    p.box(b.gx, b.gy, b.w, b.d, 0, b.h, city.top, city.left, city.right)
    const shop = (gx: number, gy: number, key: string): void => {
      const [x, y] = g(gx, gy, b.h - 4)
      p.px(x, y, fnv1a(`win:${key}`) % 100 < 70 * night ? '#ffd76a' : city.window)
      p.px(x + 1, y + 1, fnv1a(`win:${key}`) % 100 < 70 * night ? '#ffd76a' : city.window)
    }
    for (let i = 0; i < b.w - 0.5; i += 1) shop(b.gx + i + 0.5, b.gy + b.d, `${b.gx}:${b.gy}:${i}`)
    for (let i = 0; i < b.d - 0.5; i += 1) shop(b.gx + b.w, b.gy + i + 0.5, `${b.gx}:${b.gy}:r${i}`)
  })
  // the lamps stand on the pavement of the other side, in front of the opposite buildings
  const lamp = (gx: number, gy: number): void => {
    const [x0, y0] = g(gx, gy, zg), [x1, y1] = g(gx, gy, zg + 26)
    p.line(x0, y0, x1, y1, mulHex(STREET.lamp, m))
    p.rect(Math.round(x1) - 1, Math.round(y1) - 2, 3, 2, night > 0.3 ? '#ffe9a8' : mulHex('#8d96a8', m))
    if (night > 0.3) glow(p, x1, y1 + 3, 10, 7, '#ffd27a', 0.32 * night)
  }
  const lampD = (EDGES[4] + EDGES[5]) / 2
  for (const gx of [-2, 7, 16]) lamp(gx, RD + lampD)
  for (const gy of [-2, 7, 16]) lamp(RW + lampD, gy)
  p.ox = keepX
  p.oy = keepY
  return true
}

// What the facade shows, as a string: the floors it draws under the shown one (`count` of them, all by default) with their number, repo, asleep and the state of each window. The page draws the facade again when it changes, never per frame.
export function facadeKey(shown: number, floors: readonly FloorInfo[], sessions: Iterable<FacadeSession>, count = shown): string {
  const low = shown - count
  const list = [...sessions].filter((s) => s.floor < shown && s.floor >= low)
  const below = floors.filter((f) => f.n < shown && f.n >= low).sort((a, b) => a.n - b.n)
  return `${shown}|${below.map((f) => `${f.n}:${f.repo ?? ''}:${f.asleep ? 1 : 0}:${windowStates(list, f.n).map((w) => w[0]).join('')}`).join(',')}`
}
