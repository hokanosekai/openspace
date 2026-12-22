// The building seen from outside: the facade of the floors under the shown one, one window per desk. Pure: floors, sessions and a light in, pixels in a Painter out.
// The layer is drawn in the room's own pixels, with its left edge `ox` pixels before the left edge of the room, so a point of the building is `at(gx, gy, z)` shifted by `ox`.
import { HALL_SEATS, SEATS, type FloorInfo, type SessionView } from '../shared/wire'
import { mixHex, type Light } from './daycycle'
import { drawText, fitText, textWidth } from './font'
import { RD, RW, WALL, WALL_T } from './layout'
import { at } from './proj'
import { ASLEEP_MUL, INK, type Painter } from './sprites'

export const SLAB = 6 // the thickness of the slab of a floor, as the room draws it
export const FLOOR_H = WALL + SLAB // from the slab of a floor to the slab of the next

export type Face = 'left' | 'right'
// The left face runs along the front edge of the slab on the left (RW cells), the right face along the one on the right (RD cells). A position on a face is counted in cells from its left end on the screen.
export const FACE_LEN: Record<Face, number> = { left: RW, right: RD }
const SLOPE: Record<Face, number> = { left: 0.5, right: -0.5 }
// Where a face starts and ends: the thickness of the side wall is added at its outer end, so the building is flush with the walls of the room. The windows and the signs keep their place.
const ENDS: Record<Face, readonly [number, number]> = { left: [-WALL_T, RW], right: [0, RD + WALL_T] }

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
  while (n < shown && at(RW, -WALL_T, bandTop(n + 1))[1] < bottom) n++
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
  // The shadow of a figure behind a window: upright, but its body goes down to the sill, which slopes, so nothing floats. Drawn after the frame: each column stops where the glass does.
  const figure = (face: Face, u: number, z: number, glass: string): void => {
    const [x, y] = P(face, u, z)
    const left = Math.round(x) - 4, top = Math.round(y) - FIG.length
    const isGlass = (px: number, py: number): boolean => {
      const i = (py * p.w + px + p.ox) * 4
      return ARR.every((k) => p.data[i + k] === hv(glass, k))
    }
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < FIG.length + 4 && isGlass(left + i, top + j); j++) if ((FIG[Math.min(j, FIG.length - 1)] as string)[i] === '#') p.px(left + i, top + j, LIT.figure)
    }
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
      quad(face, ...ENDS[face], zf + WALL, zf, mulHex(WALL_C[face], m))
      quad(face, ...ENDS[face], zf, zf - SLAB, mulHex(SLAB_C[face], m))
      const wide = n === 0 ? 1.6 : 1.5
      wins.forEach((state, i) => {
        const w = windowSlot(i, n)
        if (w.face !== face) return
        const c = ((w.slot + 0.5) * len) / w.of
        const u0 = c - wide / 2, u1 = c + wide / 2
        const z0 = zf + 34, z1 = zf + 12
        const night = o.light.night
        const glass = state === 'lit' ? mixHex(LIT.day, LIT.night, night) : state === 'blue' ? mixHex(BLUE.day, BLUE.night, night) : mulHex(WIN.dark, m)
        quad(face, u0, u1, z0, z1, glass)
        if (state === 'dark') p.line(...P(face, u0 + 0.2, z0 - 3), ...P(face, u0 + 0.7, z0 - 9), mulHex(WIN.glint, m))
        p.strokePoly([P(face, u0, z0), P(face, u1, z0), P(face, u1, z1), P(face, u0, z1)], mulHex(WIN.frame, m))
        if (state === 'lit') figure(face, c, z1, glass)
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
    for (let k = 1; k <= count; k++) for (const face of ['left', 'right'] as const) p.line(...P(face, ENDS[face][0], bandTop(k)), ...P(face, ENDS[face][1], bandTop(k)), INK)
    for (const face of ['left', 'right'] as const) p.line(...P(face, ENDS[face][0], foot), ...P(face, ENDS[face][1], foot), INK)
    p.line(...P('left', ENDS.left[0], top), ...P('left', ENDS.left[0], foot), INK)
    p.line(...P('left', RW, top), ...P('left', RW, foot), INK)
    p.line(...P('right', ENDS.right[1], top), ...P('right', ENDS.right[1], foot), INK)
  }
  p.ox = keep
  return count
}

// What the facade shows, as a string: the floors it draws under the shown one (`count` of them, all by default) with their number, repo, asleep and the state of each window. The page draws the facade again when it changes, never per frame.
export function facadeKey(shown: number, floors: readonly FloorInfo[], sessions: Iterable<FacadeSession>, count = shown): string {
  const low = shown - count
  const list = [...sessions].filter((s) => s.floor < shown && s.floor >= low)
  const below = floors.filter((f) => f.n < shown && f.n >= low).sort((a, b) => a.n - b.n)
  return `${shown}|${below.map((f) => `${f.n}:${f.repo ?? ''}:${f.asleep ? 1 : 0}:${windowStates(list, f.n).map((w) => w[0]).join('')}`).join(',')}`
}
