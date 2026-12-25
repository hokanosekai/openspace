// All pixel art, drawn by code into an RGBA buffer: room, furniture, avatars, bubbles, planes. Original sprites.
import { fnv1a } from '../shared/hash'
import { agentRow, type AgentKind } from '../shared/agents'
import { editing, inShell } from '../shared/tools'
import type { AgentView, SessionView, Status } from '../shared/wire'
import { drawMark } from './agents'
import { arcadeFrame, arcadeGame, arcadeTick, blinking, dots, gaitOf, idleAct, keyLit, lean, pageFrame, phaseOf, phaseOfKey, poseOf, ballAt, drops, mouth, rod, runGait, swing, talkOf, thumb, scroll, sipping, steam, stretching, typingHand, waveHand, type Pose, type PoseIn } from './anim'
import { avatarRows, miniRows } from './art'
import { handAngles } from './clock'
import { DAY_LIGHT, lit, mixHex, type Light } from './daycycle'
import { at, type P } from './proj'
import { islandOf, ISLAND_SIZE } from '../shared/wire'
import { deskItem, deskItems, pile, pileOf, screen, screenMode, type DeskItem, type ScreenMode } from './desk'
import { drawEffect, type Effects } from './effects'
import { glow, tint } from './light'
import { BAR_MACHINE, BAR_TOP, CANVAS_H, CANVAS_W, DESKS, HALL, ISLAND_ORIGINS, ISLAND_RECTS, islandOnFloor, LOUNGE, ORIGIN, RD, RW, ROOM_DOORS, ROOM_FLOORS, ROOM_ROW, ROOM_WALLS, rugColor, rugRepos, seatSpots, TABLES, WALL, WALL_T, type Block, type GridPt } from './layout'
import { meetingSpot, MEETING_SEATS, SPOTS } from './spots'
import { facingOf } from './facing'
import { lookOf, type Look } from './look'
import { FLIGHT_MS, type Actor, type Scene, type TableState } from './scene'
import type { Fades } from './fade'
import { constructionItems, moverItems, stepAt } from './construction'
import { applyMask, avatarShadow, buildMask, DECOR_FOOTPRINTS, DESK_FOOTPRINTS, HALL_FOOTPRINTS, LOUNGE_FOOTPRINTS, TABLE_FOOTPRINTS, type Mask } from './shadows'

export const INK = '#1c1a24'
const C = {
  floorA: '#e2bf8f', floorB: '#d6b07d', floorLine: '#bf9563', slabL: '#9c6d43', slabR: '#7d5333',
  wallL: '#4fa39a', wallR: '#67b8ae', wallLd: '#3d8880', wallRd: '#529f96', trim: '#f1e7cf', trimd: '#cfc2a4',
  base: '#2f6660', glass: '#a9e2f5', glassHi: '#e3f7ff', frame: '#f1e7cf', door: '#7a4a2a',
  deskTop: '#f3ede0', deskL: '#cdbf9f', deskR: '#ad9f80', leg: '#5a5148', mon: '#2c2f3b', monL: '#3b3f4e', monR: '#232631',
}

export { at }
const HEX = new Map<string, [number, number, number]>()
const hex = (h: string): [number, number, number] => {
  let v = HEX.get(h)
  if (!v) { v = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; HEX.set(h, v) }
  return v
}
// The same colour as one opaque pixel of the buffer, bytes in the order of every machine a browser runs on (little-endian).
const greyed = (r: number, g: number, b: number): number => Math.round(Math.round(0.3 * r + 0.59 * g + 0.11 * b) * 0.75 + 60)
const word = (r: number, g: number, b: number): number => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0
const WORD = new Map<string, number>()
const GREY_WORD = new Map<string, number>()
const wordOf = (h: string, grey: boolean): number => {
  const known = grey ? GREY_WORD : WORD
  let v = known.get(h)
  if (v === undefined) {
    const [r, g, b] = hex(h)
    const l = greyed(r, g, b)
    known.set(h, (v = grey ? word(l, l, l) : word(r, g, b)))
  }
  return v
}
const shade = (c: string, k: number) => {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, '0')
  const [r, g, b] = hex(c)
  return `#${f(r)}${f(g)}${f(b)}`
}

export class Painter {
  data: Uint8ClampedArray
  readonly words: Uint32Array // the same buffer, one number per pixel
  alpha = 1
  grey = false
  ox = 0 // everything is drawn this far to the right and down: whole pixels, 0 by default
  oy = 0
  clip: ((x: number, y: number) => boolean) | null = null // when set, px only paints where it says yes

  constructor(readonly w: number, readonly h: number) {
    this.data = new Uint8ClampedArray(w * h * 4)
    this.words = new Uint32Array(this.data.buffer)
  }

  px(x: number, y: number, c: string): void {
    x = Math.round(x) + this.ox
    y = Math.round(y) + this.oy
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    if (this.clip !== null && !this.clip(x, y)) return
    if (this.alpha === 1) {
      this.words[y * this.w + x] = wordOf(c, this.grey)
      return
    }
    this.blend(y * this.w + x, y * this.w + x, c)
  }

  // Lays a see-through colour over the pixels `from` to `to` of the buffer.
  private blend(from: number, to: number, c: string): void {
    let [r, g, b] = hex(c)
    if (this.grey) r = g = b = greyed(r, g, b)
    const a = this.alpha
    const d = this.data
    for (let i = from * 4; i <= to * 4; i += 4) {
      d[i] = d[i] * (1 - a) + r * a
      d[i + 1] = d[i + 1] * (1 - a) + g * a
      d[i + 2] = d[i + 2] * (1 - a) + b * a
      d[i + 3] = Math.max(d[i + 3], Math.round(255 * a))
    }
  }

  // Darkens what is already painted (the shadows): nothing where nothing is painted.
  dim(x: number, y: number, k: number): void {
    x = Math.round(x)
    y = Math.round(y)
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const i = (y * this.w + x) * 4
    const d = this.data
    if (d[i + 3] === 0) return
    d[i] = (d[i] as number) * k
    d[i + 1] = (d[i + 1] as number) * k
    d[i + 2] = (d[i + 2] as number) * k
  }

  rect(x0: number, y0: number, w: number, h: number, c: string): void {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.px(x, y, c)
  }

  line(x0: number, y0: number, x1: number, y1: number, c: string): void {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1)
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    for (;;) {
      this.px(x0, y0, c)
      if (x0 === x1 && y0 === y1) break
      const e2 = 2 * err
      if (e2 >= dy) { err += dy; x0 += sx }
      if (e2 <= dx) { err += dx; y0 += sy }
    }
  }

  // Paints the pixels whose middle is inside the shape. Row by row: the middles between the 1st and the 2nd edge crossed are inside, then between the 3rd and the 4th.
  fillPoly(poly: P[], c: string | ((x: number, y: number) => string)): void {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1])
    const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs))
    const y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys))
    const colour = typeof c === 'string' && this.alpha === 1 ? wordOf(c, this.grey) : 0
    const cuts: number[] = []
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5
      cuts.length = 0
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j]
        if ((yi > py) !== (yj > py)) cuts.push(((xj - xi) * (py - yi)) / (yj - yi) + xi)
      }
      cuts.sort((a, b) => a - b)
      for (let k = 0; k + 1 < cuts.length; k += 2) {
        const from = Math.max(x0, Math.ceil(cuts[k] - 0.5)), to = Math.min(x1, Math.ceil(cuts[k + 1] - 0.5) - 1)
        if (typeof c !== 'string' || this.clip !== null) {
          for (let x = from; x <= to; x++) this.px(x, y, typeof c === 'string' ? c : c(x, y))
          continue
        }
        const row = y + this.oy, a = Math.max(0, from + this.ox), b = Math.min(this.w - 1, to + this.ox)
        if (row < 0 || row >= this.h || a > b) continue
        if (this.alpha === 1) this.words.fill(colour, row * this.w + a, row * this.w + b + 1)
        else this.blend(row * this.w + a, row * this.w + b, c)
      }
    }
  }

  strokePoly(poly: P[], c: string): void {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length]
      this.line(a[0], a[1], b[0], b[1], c)
    }
  }

  box(gx: number, gy: number, w: number, d: number, z: number, h: number, top: string, left: string, right: string, edge = INK): void {
    const A = at(gx, gy, z + h), B = at(gx + w, gy, z + h), Cc = at(gx + w, gy + d, z + h), D = at(gx, gy + d, z + h)
    const Cb = at(gx + w, gy + d, z), Db = at(gx, gy + d, z), Bb = at(gx + w, gy, z)
    this.fillPoly([Db, Cb, Cc, D], left)
    this.fillPoly([Cb, Bb, B, Cc], right)
    this.fillPoly([A, B, Cc, D], top)
    this.strokePoly([A, B, Bb, Cb, Db, D], edge)
    this.line(Cc[0], Cc[1], Cb[0], Cb[1], edge)
    this.line(D[0], D[1], Cc[0], Cc[1], edge)
    this.line(Cc[0], Cc[1], B[0], B[1], edge)
  }
}

function inside(px: number, py: number, poly: P[]): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

// ---------- room (static) ----------
const WINDOWS = [[1.4, 3.2], [4.6, 6.4], [7.6, 9.0]] as const
const WIN_Z0 = 16
const WIN_Z1 = 38
const LEFT_Z0 = 14 // the window of the left wall
const LEFT_Z1 = 36
// The height on the right wall of the screen pixel (x, y): the wall is the plane gy = 0.
const winZ = (x: number, y: number): number => ORIGIN.y + ((x - ORIGIN.x) / 12) * 6 - y
function inWindow(x: number, y: number): boolean {
  const gx = (x - ORIGIN.x) / 12
  const z = winZ(x, y)
  if (z < WIN_Z0 || z > WIN_Z1) return false
  for (const [a, b] of WINDOWS) if (gx >= a && gx <= b) return true
  return false
}

// What shows in the windows: the sun or the moon on their arc across the wall (hidden between two windows), stars by night, clouds by day.
function windowSky(p: Painter, light: Light): void {
  const dot = (x: number, y: number, c: string) => { if (inWindow(x, y)) p.px(x, y, c) }
  const body = (t: number, c: string, bite: boolean) => {
    const [bx, by] = at(1.4 + t * 7.6, 0, 24 + 9 * Math.sin(Math.PI * t))
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
      if (x * x + y * y > 9 + 1) continue
      if (bite && (x - 2) ** 2 + (y + 1) ** 2 <= 6) continue
      dot(Math.round(bx) + x, Math.round(by) + y, c)
    }
  }
  const { sun, moon } = light
  if (sun !== null) body(sun, lit('#fff2a0', light.mul), false)
  if (moon !== null) body(moon, lit('#f4f1d0', light.mul), true)
  if (light.night > 0.45) {
    const n = Math.ceil(light.night * 4)
    for (const [a, b] of WINDOWS) {
      for (let i = 0; i < n; i++) {
        const h = fnv1a(`star:${a}:${i}`)
        const [x, y] = at(a + (b - a) * ((h % 100) / 100), 0, WIN_Z0 + 3 + ((h >>> 8) % (WIN_Z1 - WIN_Z0 - 6)))
        dot(Math.round(x), Math.round(y), lit('#ffffff', light.mul))
      }
    }
  }
  if (light.night < 0.6) {
    const c = lit(mixHex('#ffffff', light.bottom, light.night), light.mul)
    for (const u of [2.2, 5.6, 8.4]) {
      const [x, y] = at(u, 0, 32)
      for (const [dx, dy, len] of [[-3, 0, 7], [-2, -1, 4], [-4, 1, 9]] as const) for (let i = 0; i < len; i++) dot(Math.round(x) + dx + i, Math.round(y) + dy, c)
    }
  }
}

export function drawRoom(p: Painter, light: Light = DAY_LIGHT): void {
  const fA = at(0, 0), fB = at(RW, 0), fC = at(RW, RD), fD = at(0, RD)
  p.fillPoly([fD, fC, [fC[0], fC[1] + 6], [fD[0], fD[1] + 6]], C.slabL)
  p.fillPoly([fC, fB, [fB[0], fB[1] + 6], [fC[0], fC[1] + 6]], C.slabR)
  p.fillPoly([fA, fB, fC, fD], (x, y) => {
    const u = (x - ORIGIN.x) / 12, v = (y - ORIGIN.y) / 6
    return (Math.floor((u + v) / 2) + Math.floor((v - u) / 2)) % 2 === 0 ? C.floorA : C.floorB
  })
  for (let g = 1; g < RW; g++) p.line(...at(g, 0), ...at(g, RD), C.floorLine)
  for (let g = 1; g < RD; g++) p.line(...at(0, g), ...at(RW, g), C.floorLine)

  p.fillPoly([at(0, 0), at(0, RD), at(0, RD, WALL), at(0, 0, WALL)], C.wallL)
  p.fillPoly([at(0, 0), at(RW, 0), at(RW, 0, WALL), at(0, 0, WALL)], C.wallR)
  for (let g = 0.5; g < RD; g += 1) p.line(...at(0, g, 4), ...at(0, g, WALL - 4), C.wallLd)
  for (let g = 0.5; g < RW; g += 1) p.line(...at(g, 0, 4), ...at(g, 0, WALL - 4), C.wallRd)
  p.fillPoly([at(0, 0), at(0, RD), at(0, RD, 3), at(0, 0, 3)], C.base)
  p.fillPoly([at(0, 0), at(RW, 0), at(RW, 0, 3), at(0, 0, 3)], C.base)

  const grad = Array.from({ length: WIN_Z1 - WIN_Z0 + 1 }, (_, i) => lit(mixHex(light.top, light.bottom, i / (WIN_Z1 - WIN_Z0)), light.mul))
  for (const [a, b] of WINDOWS) {
    p.fillPoly([at(a, 0, WIN_Z0), at(b, 0, WIN_Z0), at(b, 0, WIN_Z1), at(a, 0, WIN_Z1)], (x, y) => grad[Math.max(0, Math.min(grad.length - 1, Math.round(WIN_Z1 - winZ(x, y))))] as string)
  }
  windowSky(p, light)
  for (const [a, b] of WINDOWS) {
    const w: P[] = [at(a, 0, WIN_Z0), at(b, 0, WIN_Z0), at(b, 0, WIN_Z1), at(a, 0, WIN_Z1)]
    p.line(...at(a + 0.3, 0, 36), ...at(a + 0.9, 0, 24), C.glassHi)
    p.line(...at((a + b) / 2, 0, WIN_Z0), ...at((a + b) / 2, 0, WIN_Z1), C.frame)
    p.line(...at(a, 0, 27), ...at(b, 0, 27), C.frame)
    p.strokePoly(w, C.frame)
    p.line(...at(a, 0, 15), ...at(b, 0, 15), C.trimd)
  }
  const nb: P[] = [at(10.8, 0, 18), at(12.4, 0, 18), at(12.4, 0, 34), at(10.8, 0, 34)]
  p.fillPoly(nb, '#c99a5e')
  p.strokePoly(nb, INK)
  p.fillPoly([at(11.1, 0, 26), at(11.6, 0, 26), at(11.6, 0, 31), at(11.1, 0, 31)], '#fff6a8')
  p.fillPoly([at(11.8, 0, 22), at(12.2, 0, 22), at(12.2, 0, 30), at(11.8, 0, 30)], '#ffb3c7')
  const wb: P[] = [at(0, 5.4, 15), at(0, 8.6, 15), at(0, 8.6, 37), at(0, 5.4, 37)]
  p.fillPoly(wb, '#f7f7f2')
  p.strokePoly(wb, INK)
  p.line(...at(0, 5.5, 14), ...at(0, 8.5, 14), C.trimd)
  for (const [a, b, z, col] of [[5.8, 7.4, 31, '#3d7be0'], [5.8, 6.8, 27, '#e64c3c'], [6.2, 8.0, 23, '#3cb371'], [5.8, 7.0, 19, '#3d7be0']] as const) p.line(...at(0, a, z), ...at(0, b, z), col)

  // a window on the left wall, where the door was: the sky behind it follows the light like the windows of the right wall
  const lw = (z: number): string => lit(mixHex(light.top, light.bottom, (z - LEFT_Z0) / (LEFT_Z1 - LEFT_Z0)), light.mul)
  for (let z = LEFT_Z0; z < LEFT_Z1; z++) p.fillPoly([at(0, 9.9, z), at(0, 11.1, z), at(0, 11.1, z + 1), at(0, 9.9, z + 1)], lw(z))
  p.line(...at(0, 10.1, LEFT_Z1 - 2), ...at(0, 10.4, LEFT_Z1 - 7), C.glassHi)
  p.line(...at(0, 10.5, LEFT_Z0), ...at(0, 10.5, LEFT_Z1), C.frame)
  p.line(...at(0, 9.9, 27), ...at(0, 11.1, 27), C.frame)
  p.strokePoly([at(0, 9.9, LEFT_Z0), at(0, 11.1, LEFT_Z0), at(0, 11.1, LEFT_Z1), at(0, 9.9, LEFT_Z1)], C.frame)
  p.line(...at(0, 9.9, LEFT_Z0 - 1), ...at(0, 11.1, LEFT_Z0 - 1), C.trimd)

  // the lift, left wall below the window, and the board of the meeting rooms
  const lift: P[] = [at(0, 12.7), at(0, 14.3), at(0, 14.3, 34), at(0, 12.7, 34)]
  p.fillPoly(lift, '#aab2c4')
  p.strokePoly(lift, INK)
  p.fillPoly([at(0, 12.85, 3), at(0, 13.4, 3), at(0, 13.4, 30), at(0, 12.85, 30)], PANEL)
  p.fillPoly([at(0, 13.6, 3), at(0, 14.15, 3), at(0, 14.15, 30), at(0, 13.6, 30)], PANEL)
  p.line(...at(0, 13.5, 1), ...at(0, 13.5, 33), INK)
  p.fillPoly([at(0, 13.2, 36), at(0, 13.8, 36), at(0, 13.8, 39), at(0, 13.2, 39)], '#ff9a1f')
  const mb: P[] = [at(0, 14.9, 15), at(0, 16.6, 15), at(0, 16.6, 37), at(0, 14.9, 37)]
  p.fillPoly(mb, '#f7f7f2')
  p.strokePoly(mb, INK)
  p.line(...at(0, 14.9, 14), ...at(0, 16.6, 14), C.trimd)
  for (const [a, b, z, col] of [[15.2, 16.0, 31, '#3d7be0'], [15.2, 16.3, 26, '#e64c3c'], [15.4, 16.2, 21, '#3cb371']] as const) p.line(...at(0, a, z), ...at(0, b, z), col)

  const c = at(0, 4.5, 33)
  for (let a = 0; a < 6.28; a += 0.2) p.px(c[0] + Math.cos(a) * 4, c[1] + Math.sin(a) * 4, INK)
  p.fillPoly([[c[0] - 3, c[1] - 2], [c[0] + 3, c[1] - 2], [c[0] + 3, c[1] + 3], [c[0] - 3, c[1] + 3]], '#fffdf3')
  const hands = handAngles(light.minutes)
  p.line(c[0], c[1], c[0] + Math.sin(hands.minute) * 3, c[1] - Math.cos(hands.minute) * 3, INK)
  p.line(c[0], c[1], c[0] + Math.sin(hands.hour) * 2, c[1] - Math.cos(hands.hour) * 2, '#c0392b')

  p.fillPoly([at(0, 0, WALL), at(0, RD, WALL), at(-WALL_T, RD, WALL), at(-WALL_T, -WALL_T, WALL), at(0, -WALL_T, WALL)], C.trim)
  p.fillPoly([at(0, 0, WALL), at(RW, 0, WALL), at(RW, -WALL_T, WALL), at(0, -WALL_T, WALL)], C.trim)
  p.fillPoly([at(-WALL_T, RD, WALL), at(0, RD, WALL), at(0, RD, -6), at(-WALL_T, RD, -6)], C.trimd)
  p.fillPoly([at(RW, -WALL_T, WALL), at(RW, 0, WALL), at(RW, 0, -6), at(RW, -WALL_T, -6)], C.trimd)
  p.strokePoly([at(-WALL_T, -WALL_T, WALL), at(RW, -WALL_T, WALL), at(RW, -WALL_T, -6), at(RW, 0, -6), at(RW, RD, -6), at(0, RD, -6), at(-WALL_T, RD, -6), at(-WALL_T, RD, WALL)], INK)
  p.line(...at(RW, 0, WALL), ...at(RW, 0, -6), INK)
  p.line(...at(0, RD, WALL), ...at(0, RD, -6), INK)
  p.line(...at(0, 0, WALL), ...at(0, 0, 0), C.wallLd)
  p.line(...fD, ...fC, INK)
  p.line(...fC, ...fB, INK)
  p.line(...at(0, 0, WALL), ...at(0, RD, WALL), C.trimd)
  p.line(...at(0, 0, WALL), ...at(RW, 0, WALL), C.trimd)
}

// ---------- the lift, while its doors are not shut (shut, they are part of the room) ----------
const PANEL = '#7d869a'
const DOORWAY = { a: 12.85, mid: 13.5, b: 14.15, top: 30 } // the opening in the left wall, along gy
const CABIN = 1.1 // cells deep
const gapOf = (open: number): P[] => {
  const w = (DOORWAY.b - DOORWAY.mid) * open
  return [at(0, DOORWAY.mid - w), at(0, DOORWAY.mid + w), at(0, DOORWAY.mid + w, DOORWAY.top), at(0, DOORWAY.mid - w, DOORWAY.top)]
}

// Through the doorway the eye meets the floor, the side wall on the left or the back wall, whichever comes first behind that pixel. A handrail runs along both walls.
function cabin(p: Painter, open: number): void {
  p.fillPoly(gapOf(open), (x, y) => {
    const gy = (ORIGIN.x - x - 0.5) / 12
    const z = ORIGIN.y + gy * 6 - y - 0.5
    const side = gy - DOORWAY.a, ground = z / 12
    const depth = Math.min(side, ground, CABIN)
    if (depth === ground) return '#8f7560'
    const h = z - depth * 12
    if (h >= 9 && h < 11) return '#a58a5c'
    return depth === side ? '#d9cba6' : '#f3e8c8'
  })
  // the panels, slid into the frame on each side
  const w = (DOORWAY.b - DOORWAY.mid) * open
  for (const [a, b, edge] of [[DOORWAY.a, DOORWAY.mid - w, DOORWAY.mid - w], [DOORWAY.mid + w, DOORWAY.b, DOORWAY.mid + w]] as const) {
    if (b - a > 0.05) p.fillPoly([at(0, a, 3), at(0, b, 3), at(0, b, DOORWAY.top), at(0, a, DOORWAY.top)], PANEL)
    p.line(...at(0, edge, 0), ...at(0, edge, DOORWAY.top), INK)
  }
  p.line(...at(0, DOORWAY.a, DOORWAY.top), ...at(0, DOORWAY.b, DOORWAY.top), INK)
}

// ---------- rugs (they depend on who sits where, so they are drawn each frame under the furniture) ----------
const RUG_MEMORY = new Map<string, string>() // floor:island -> the last repo whose rug was drawn there, so a rug that fades out keeps its colour
function drawRugs(p: Painter, floor: number, repos: (string | null)[], levels: readonly number[]): void {
  repos.forEach((repo, k) => {
    const key = `${floor}:${k}`
    if (repo !== null) RUG_MEMORY.set(key, repo)
    const shown = repo ?? RUG_MEMORY.get(key)
    const level = levels[k] as number
    if (shown === undefined || level <= 0) return
    const r = ISLAND_RECTS[k] as (typeof ISLAND_RECTS)[number]
    const base = rugColor(shown)
    const poly: P[] = [at(r.x0, r.y0), at(r.x1, r.y0), at(r.x1, r.y1), at(r.x0, r.y1)]
    p.alpha = level
    p.fillPoly(poly, base)
    p.strokePoly(poly, shade(base, 0.7))
    p.strokePoly([at(r.x0 + 0.35, r.y0 + 0.35), at(r.x1 - 0.35, r.y0 + 0.35), at(r.x1 - 0.35, r.y1 - 0.35), at(r.x0 + 0.35, r.y1 - 0.35)], shade(base, 1.25))
    p.alpha = 1
  })
}

// ---------- meeting rooms (they depend on the floor, so they are drawn each frame) ----------
const TABLE_RUG = '#5c6b8a'
const GLASS_H = 24 // glass walls as high as the door frame; the inside stays visible through the tint
function meetingRug(p: Painter, room: number, level: number): void {
  const f = ROOM_FLOORS[room] as (typeof ROOM_FLOORS)[number]
  const poly: P[] = [at(f.x0, f.y0), at(f.x1, f.y0), at(f.x1, f.y1), at(f.x0, f.y1)]
  p.alpha = level
  p.fillPoly(poly, TABLE_RUG)
  p.strokePoly(poly, shade(TABLE_RUG, 0.7))
  p.alpha = 1
}

// One pane of the glass wall between two floor points: a pale tint, a top rail, a base line and a post at each end.
function pane(p: Painter, x0: number, y0: number, x1: number, y1: number, level: number): void {
  p.alpha = level * 0.4
  p.fillPoly([at(x0, y0, 0), at(x1, y1, 0), at(x1, y1, GLASS_H), at(x0, y0, GLASS_H)], C.glass)
  p.alpha = level
  p.line(...at(x0, y0, GLASS_H), ...at(x1, y1, GLASS_H), C.frame)
  p.line(...at(x0, y0, 0), ...at(x1, y1, 0), C.trimd)
  p.line(...at(x0, y0, 0), ...at(x0, y0, GLASS_H), C.frame)
  p.line(...at(x1, y1, 0), ...at(x1, y1, GLASS_H), C.frame)
  p.alpha = 1
}

// The door of a room: two posts and a lintel across the gap of the north wall, and a small plate. Shut, a glass leaf with a handle fills the gap; open, the frame alone.
function roomDoor(p: Painter, x: number, y: number, level: number, closed: boolean): void {
  const gy = y + 0.5
  if (closed) {
    pane(p, x + 0.04, gy, x + 0.96, gy, level) // the leaf, a glass pane like the walls
    p.alpha = level
    const [hx, hy] = at(x + 0.8, gy, 10)
    p.px(hx, hy, C.door)
    p.px(hx, hy + 1, C.door)
  }
  p.alpha = level
  for (const gx of [x + 0.04, x + 0.96]) p.line(...at(gx, gy, 0), ...at(gx, gy, 24), C.door)
  p.line(...at(x + 0.04, gy, 24), ...at(x + 0.96, gy, 24), C.door)
  p.line(...at(x + 0.04, gy, 25), ...at(x + 0.96, gy, 25), C.trim)
  const [sx, sy] = at(x + 0.5, gy, 21)
  p.px(sx, sy, '#ff9a1f')
  p.px(sx + 1, sy, '#ff9a1f')
  p.alpha = 1
}

// The wall items of a room, one per cell so each sorts against the avatars next to it.
function roomWalls(p: Painter, room: number, level: number, items: Item[], closed: boolean): void {
  const walls = ROOM_WALLS[room] as (typeof ROOM_WALLS)[number]
  const x0 = Math.min(...walls.map((c) => c.x)), x1 = Math.max(...walls.map((c) => c.x))
  for (const c of walls) {
    const depth = c.x + c.y + 1
    // the walls meet at the corner point (x + 0.5, ROOM_ROW + 0.5): on a corner cell the north pane keeps its inner half and the side pane starts at the corner
    if (c.h) {
      const hx0 = c.x === x0 ? c.x + 0.5 : c.x, hx1 = c.x === x1 ? c.x + 0.5 : c.x + 1
      items.push({ depth, draw: () => pane(p, hx0, c.y + 0.5, hx1, c.y + 0.5, level) })
    }
    if (c.v) {
      const vy0 = c.y === ROOM_ROW ? c.y + 0.5 : c.y
      items.push({ depth, draw: () => pane(p, c.x + 0.5, vy0, c.x + 0.5, c.y + 1, level) })
    }
  }
  const d = ROOM_DOORS[room] as (typeof ROOM_DOORS)[number]
  items.push({ depth: d.x + d.y + 1, draw: () => roomDoor(p, d.x, d.y, level, closed) })
}

function meetingTable(p: Painter, t: GridPt): void {
  for (const [lx, ly] of [[0.1, 0.1], [1.75, 0.1], [0.1, 0.75], [1.75, 0.75]]) p.box(t.gx + lx, t.gy + ly, 0.15, 0.15, 0, 8, C.leg, C.leg, C.leg)
  p.box(t.gx, t.gy, 2, 1, 8, 3, '#d9c7a0', '#b39e74', '#97835d')
}

// the seat positions of each table, resolved once
const CHAIRS: GridPt[][] = TABLES.map((_, i) => Array.from({ length: MEETING_SEATS }, (_, k) => (SPOTS[meetingSpot(i, k)] as (typeof SPOTS)[number]).at))

// The chair of a desk whose owner is somewhere else: pushed back from the desk, a quarter turn off.
export const awayChair = (seat: number): GridPt => {
  const st = seatSpots(seat).stand
  return { gx: st.gx + (seat % 2 === 1 ? 0.65 : -0.65), gy: st.gy - 0.5 }
}
// It sits on the outer side, where the shelf and the windows are read from and the aisle runs: whoever stands there is in front of it, never hidden behind its back (it is low, and its own seat is empty).
export const awayChairDepth = (seat: number): number => {
  const c = awayChair(seat)
  return c.gx + c.gy - 1
}
function emptyChair(p: Painter, gx: number, gy: number, right: boolean): void {
  p.box(gx - 0.2, gy - 0.2, 0.4, 0.4, 0, 7, '#3d7be0', '#2f62b6', '#274f94')
  // the back, on the side the chair was turned to
  if (right) p.box(gx - 0.2, gy + 0.15, 0.4, 0.1, 7, 7, '#3d7be0', '#2f62b6', '#274f94')
  else p.box(gx + 0.15, gy - 0.2, 0.1, 0.4, 7, 7, '#3d7be0', '#2f62b6', '#274f94')
}

function chair(p: Painter, gx: number, gy: number): void {
  p.box(gx - 0.2, gy - 0.2, 0.4, 0.4, 0, 7, '#3d7be0', '#2f62b6', '#274f94')
}

// ---------- lounge corner and hall furniture ----------
function sofa(p: Painter, b: Block): void {
  p.box(b.gx, b.gy, b.w, b.d, 0, 7, '#c4675f', '#9a443d', '#7f3631') // seat
  p.box(b.gx, b.gy, b.w, 0.3, 7, 8, '#b5564e', '#9a443d', '#7f3631') // back
  for (const x of [b.gx, b.gx + b.w - 0.3]) p.box(x, b.gy + 0.3, 0.3, b.d - 0.3, 7, 3, '#b5564e', '#9a443d', '#7f3631') // arms
}

function lowTable(p: Painter, b: Block): void {
  p.box(b.gx + 0.1, b.gy + 0.1, b.w - 0.2, b.d - 0.2, 0, 5, '#d9c7a0', '#b39e74', '#97835d')
  const [x, y] = at(b.gx + 0.5, b.gy + 0.5, 5)
  p.px(x, y, '#ffffff')
  p.px(x + 1, y, '#ffffff')
}

function counter(p: Painter, b: Block): void {
  p.box(b.gx + 0.05, b.gy, b.w - 0.3, b.d, 0, 11, '#e9e3d3', '#bfb59d', '#a39a82')
  p.box(b.gx + 0.15, b.gy + 0.3, 0.3, 0.5, 11, 4, '#2c2f3b', '#3b3f4e', '#232631') // the screen
  const [x, y] = at(b.gx + 0.3, b.gy + 2.3, 11)
  p.px(x, y, '#ff9a1f')
  p.px(x + 1, y, '#ff9a1f')
}

function bar(p: Painter, b: Block): void {
  p.box(b.gx + 0.1, b.gy, b.w - 0.2, b.d, 0, 10, '#8a5a36', '#a86f43', '#7a4b2b')
  p.box(b.gx + 0.2, b.gy + 0.3, 0.4, 0.4, 10, 3, '#ffffff', '#f2f2f2', '#d8d8d8') // cups
  p.box(b.gx + 0.2, b.gy + 1.6, 0.4, 0.4, 10, 3, '#ffffff', '#f2f2f2', '#d8d8d8')
  coffee(p, BAR_MACHINE.gx, BAR_MACHINE.gy, null, BAR_TOP, BAR_MACHINE.w)
}

// The arcade cabinet, against the left wall: a purple body, its screen on the +x face that shows (where the player stands), a control deck under it.
// The screen is a grid of 8 by 12 pixels: one of three small games while somebody plays (a falling-blocks stacker, a shooter, a paddle and bricks), an attract loop when nobody does. A frame every 150 ms.
const SCREEN_W = 8
const SCREEN_H = 12
const SCREEN_TOP = 25
const SCREEN_BG = '#0b0e1a'
const GAME_COLOURS = ['#3cf0ff', '#ff4fd8', '#ffe14a', '#6bff6b', '#ff8c2b', '#8a8cff']
const tri = (f: number, period: number, max: number): number => { const t = f % period, h = period / 2; return Math.round((t < h ? t : period - t) * max / h) }
type Cell = (c: number, r: number, colour: string) => void

function stacker(f: number, cell: Cell): void {
  const col = (c: number): string => GAME_COLOURS[c % GAME_COLOURS.length] as string
  for (let c = 0; c < SCREEN_W; c++) if (c !== 5) cell(c, 11, col(c))
  for (const c of [0, 1, 2, 3, 6, 7]) cell(c, 10, col(c + 2))
  for (const c of [1, 2]) cell(c, 9, col(c + 4))
  const k = Math.floor(f / 8)
  const x = (k * 3 + 1) % 7, y = f % 8 // a 2 by 2 block falls and lands on the stack
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) cell(x + dx, y + dy, col(k))
}
function shooter(f: number, cell: Cell): void {
  const off = tri(f, 8, 2)
  for (const [r, colour] of [[1, '#ff4fd8'], [3, '#6bff6b']] as const) for (const c of [0, 2, 4, 6]) cell(c + off, r, colour)
  const shot = Math.floor(f / 8) * 8
  const ship = 1 + tri(shot, 24, 5)
  const cur = tri(f, 24, 5)
  for (const c of [0, 1, 2]) cell(cur + c, 11, '#3cf0ff')
  cell(cur + 1, 10, '#ffffff')
  cell(ship, 9 - (f % 8), '#ffe14a') // the bullet climbs from where the ship was when it fired
}
function bricks(f: number, cell: Cell): void {
  const rows = ['#ff4f4f', '#ff8c2b', '#ffe14a']
  for (let r = 0; r < 3; r++) for (let c = 0; c < SCREEN_W; c++) if ((c * 3 + r * 5 + Math.floor(f / 16)) % 7 !== 0) cell(c, r, rows[r] as string)
  const bx = tri(f, 14, SCREEN_W - 1), by = 4 + tri(f, 12, 5)
  cell(bx, by, '#ffffff')
  const pad = Math.max(0, Math.min(SCREEN_W - 3, bx - 1))
  for (let c = 0; c < 3; c++) cell(pad + c, 11, '#3cf0ff')
}
function attract(f: number, cell: Cell): void {
  const frame = GAME_COLOURS[Math.floor(f / 6) % GAME_COLOURS.length] as string
  for (let c = 0; c < SCREEN_W; c++) { cell(c, 0, frame); cell(c, SCREEN_H - 1, frame) }
  if (Math.floor(f / 4) % 2 === 0) for (let c = 1; c < SCREEN_W - 1; c++) { cell(c, 5, '#ffe14a'); cell(c, 6, '#ffe14a') } // a bar that blinks: insert coin
}
const GAMES = [stacker, shooter, bricks] as const

function arcade(p: Painter, b: Block, now: number, game: 0 | 1 | 2 | null): void {
  p.box(b.gx, b.gy + 0.1, 0.6, 0.8, 0, 28, '#8a3fd0', '#6a2fa6', '#552685')
  p.box(b.gx + 0.6, b.gy + 0.1, 0.3, 0.8, 11, 2, '#2a2a33', '#1d1d24', '#16161c') // the control deck, in front of the screen
  const x = b.gx + 0.6
  const v0 = b.gy + 0.15, v1 = b.gy + 0.85
  const zb = SCREEN_TOP - SCREEN_H
  p.fillPoly([at(x, v0, zb), at(x, v1, zb), at(x, v1, SCREEN_TOP + 1), at(x, v0, SCREEN_TOP + 1)], SCREEN_BG)
  p.strokePoly([at(x, v0 - 0.03, zb - 1), at(x, v1 + 0.03, zb - 1), at(x, v1 + 0.03, SCREEN_TOP + 2), at(x, v0 - 0.03, SCREEN_TOP + 2)], INK)
  const cell: Cell = (c, r, colour) => {
    if (c < 0 || c >= SCREEN_W || r < 0 || r >= SCREEN_H) return
    p.px(...at(x, v0 + ((c + 0.5) * (v1 - v0)) / SCREEN_W, SCREEN_TOP - r), colour)
  }
  const f = arcadeTick(now)
  ;(game === null ? attract : GAMES[game])(f, cell)
  for (const [v, c] of [[0.3, '#e64c3c'], [0.55, '#ffe14a'], [0.7, '#3cf0ff']] as const) p.px(...at(b.gx + 0.75, b.gy + v, 13), c)
  p.line(...at(b.gx + 0.75, b.gy + 0.28, 13), ...at(b.gx + 0.75, b.gy + 0.28, 15), '#c9d6e8') // the stick
  p.line(...at(x, b.gy + 0.18, 27), ...at(x, b.gy + 0.82, 27), '#ffe14a') // the marquee
}

// A foosball table, long along y: a wooden box a bit higher than the ping-pong table, a green field inside its frame, a goal slot at each end,
// four metal rods across the width that end in a handle just past both long sides, and little figures on them in two team colours.
function foosball(p: Painter, b: Block): void {
  for (const [lx, ly] of [[0.1, 0.1], [b.w - 0.25, 0.1], [0.1, b.d - 0.25], [b.w - 0.25, b.d - 0.25]]) p.box(b.gx + lx, b.gy + ly, 0.15, 0.15, 0, 8, C.leg, C.leg, C.leg)
  p.box(b.gx, b.gy, b.w, b.d, 8, 6, '#7b4b26', '#613a1d', '#4d2e16')
  const z = 14
  p.fillPoly([at(b.gx + 0.12, b.gy + 0.12, z), at(b.gx + b.w - 0.12, b.gy + 0.12, z), at(b.gx + b.w - 0.12, b.gy + b.d - 0.12, z), at(b.gx + 0.12, b.gy + b.d - 0.12, z)], '#2f8a3e')
  for (const y of [b.gy + 0.12, b.gy + b.d - 0.12]) p.line(...at(b.gx + 0.3, y, z), ...at(b.gx + b.w - 0.3, y, z), '#1d1d24') // the goals
  p.line(...at(b.gx + 0.12, b.gy + b.d / 2, z), ...at(b.gx + b.w - 0.12, b.gy + b.d / 2, z), '#cfe8cf') // the middle line
  const rods = [0.2, 0.4, 0.6, 0.8]
  rods.forEach((r, k) => {
    const y = b.gy + b.d * r
    p.line(...at(b.gx - 0.1, y, z + 2), ...at(b.gx + b.w + 0.1, y, z + 2), '#c9d6e8')
    for (const x of [b.gx - 0.1, b.gx + b.w + 0.1]) p.px(...at(x, y, z + 2), '#1d1d24') // the handles, just past the table edge
    const team = k % 2 === 0 ? '#e0382c' : '#2e6fe0'
    for (const u of [0.3, 0.7]) {
      const [fx, fy] = at(b.gx + b.w * u, y, z + 2)
      p.px(fx, fy, team); p.px(fx, fy - 1, team); p.px(fx, fy + 1, INK)
    }
  })
}

function gameTable(p: Painter, b: Block, top: string, left: string, right: string): void {
  for (const [lx, ly] of [[0.1, 0.1], [b.w - 0.25, 0.1], [0.1, b.d - 0.25], [b.w - 0.25, b.d - 0.25]]) p.box(b.gx + lx, b.gy + ly, 0.15, 0.15, 0, 8, C.leg, C.leg, C.leg)
  p.box(b.gx, b.gy, b.w, b.d, 8, 3, top, left, right)
  // the net, or the middle line, across the long side
  if (b.w >= b.d) p.line(...at(b.gx + b.w / 2, b.gy, 12), ...at(b.gx + b.w / 2, b.gy + b.d, 12), '#ffffff')
  else p.line(...at(b.gx, b.gy + b.d / 2, 12), ...at(b.gx + b.w, b.gy + b.d / 2, 12), '#ffffff')
}

// ---------- furniture ----------
const SEAT_ITEMS = DESKS.map((_, i) => deskItems(i))
type DeskState = { seat: number; mode: ScreenMode; clock: number; night: boolean; typing: { t: number; skin: string } | null; accent: string | null; pile: number }

function desk(p: Painter, gx: number, gy: number, o: DeskState): void {
  stamp(p, `desk:${o.seat}:${o.night}:${o.accent}`, (q) => deskBody(q, gx, gy, o))
  screen(p, gx, gy, o.mode, o.clock)
  const paper = o.pile === 0 // a pile stands where the sheet of paper lies
  stamp(p, `things:${o.seat}:${o.night}:${paper}`, (q) => { for (const it of SEAT_ITEMS[o.seat] as DeskItem[]) if (it !== 'lamp' && (paper || it !== 'paper')) deskItem(q, gx, gy, it, o.seat, o.night) })
  if (o.typing) typist(p, gx, gy, o.typing)
  if (o.pile > 0) stamp(p, `pile:${o.seat}:${o.pile}`, (q) => pile(q, gx, gy, o.pile))
}

function deskBody(p: Painter, gx: number, gy: number, o: DeskState): void {
  const items = SEAT_ITEMS[o.seat] as DeskItem[]
  for (const [lx, ly] of [[0.05, 0.75], [1.8, 0.75], [1.8, 0.05]]) p.box(gx + lx, gy + ly, 0.15, 0.15, 0, 9, C.leg, C.leg, C.leg)
  p.box(gx, gy, 2, 0.95, 9, 3, C.deskTop, C.deskL, C.deskR)
  p.box(gx + 0.2, gy + 0.15, 0.6, 0.22, 12, 1, '#e8e6ef', '#a9a7b4', '#8d8b98')
  if (items.includes('lamp')) deskItem(p, gx, gy, 'lamp', o.seat, o.night)
  // the shell takes the colour of the tool that works here; the frame too, at this size everything else is outline
  const top = o.accent ? mixHex(o.accent, '#ffffff', 0.25) : C.monL
  const shell = o.accent ?? C.mon
  const dark = o.accent ? mixHex(o.accent, '#000000', 0.3) : C.monR
  p.box(gx + 1.5, gy + 0.12, 0.45, 0.25, 12, 1, top, shell, dark)
  p.box(gx + 1.65, gy + 0.2, 0.15, 0.1, 13, 3, shell, shell, dark)
  p.box(gx + 1.45, gy + 0.15, 0.55, 0.12, 16, 8, top, C.mon, dark, o.accent ?? INK)
}

function typist(p: Painter, gx: number, gy: number, { t, skin }: NonNullable<DeskState['typing']>): void {
  // the typist's forearms come from behind the monitor side of the desk: the hands hover over the back of the keyboard, one up while the other is down
  const f = typingHand(t)
  for (const [u, up] of [[0.33, f === 0], [0.68, f === 1]] as const) {
    const [hx, hy] = at(gx + u, gy + 0.1, 14)
    const y = hy - (up ? 1 : 0)
    p.px(hx, y, skin); p.px(hx + 1, y, skin); p.px(hx, y + 1, skin); p.px(hx + 1, y + 1, skin)
    p.px(hx - 1, y, INK); p.px(hx + 2, y, INK); p.px(hx - 1, y + 1, INK); p.px(hx + 2, y + 1, INK)
    p.px(hx, y - 1, INK); p.px(hx + 1, y - 1, INK)
  }
  const k = keyLit(t)
  for (const lit of [k, (k + 3) % 6]) {
    const [x, y] = at(gx + 0.25 + lit * 0.09, gy + 0.22, 13)
    p.px(x, y, GOLD)
  }
}

function plant(p: Painter, gx: number, gy: number, big: boolean): void {
  const h = big ? 8 : 6
  p.box(gx, gy, 0.6, 0.6, 0, h, '#7a3f22', '#c8653a', '#a84f2a')
  const [cx, cy] = at(gx + 0.3, gy + 0.3, h)
  const blobs: [number, number, number, string][] = big
    ? [[0, -6, 6, '#2f8a3e'], [-5, -12, 5, '#3fa34d'], [5, -13, 5, '#3fa34d'], [0, -18, 5, '#57bd5f'], [-3, -9, 3, '#57bd5f']]
    : [[0, -4, 4, '#2f8a3e'], [-3, -8, 3, '#3fa34d'], [3, -9, 3, '#57bd5f']]
  for (const [bx, by, r] of blobs) for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) p.px(cx + bx + x, cy + by + y, INK)
  for (const [bx, by, r, c] of blobs) for (let y = -r + 1; y < r; y++) for (let x = -r + 1; x < r; x++) if (x * x + y * y < (r - 1) * (r - 1)) p.px(cx + bx + x, cy + by + y, c)
}

// ---------- December in the hall ----------
const BULBS = ['#ff5a4a', '#ffd84a', '#4fc3ff', '#ff8ad0', '#7dff8a']
// A fir in the pot of the big plant, with its balls and a star.
function decoratedTree(p: Painter, gx: number, gy: number): void {
  p.box(gx, gy, 0.6, 0.6, 0, 6, '#7a3f22', '#c8653a', '#a84f2a')
  const [cx, cy] = at(gx + 0.3, gy + 0.3, 6)
  const x0 = Math.round(cx), y0 = Math.round(cy)
  const wide = (y: number): number => (y < 10 ? 9 - y * 0.5 : y < 19 ? 7.5 - (y - 10) * 0.5 : 5.5 - (y - 19) * 0.6) // three skirts, from the bottom up
  for (let y = 0; y < 28; y++) {
    const w = Math.round(wide(y)), hem = y === 0 || y === 10 || y === 19
    for (let x = -w; x <= w; x++) p.px(x0 + x, y0 - y, Math.abs(x) === w || hem ? INK : x < -w / 3 ? '#57bd5f' : x < w / 3 ? '#3fa34d' : '#2f8a3e')
  }
  ;[[-5, 3], [3, 2], [0, 6], [-3, 9], [5, 7], [-4, 13], [2, 12], [0, 16], [3, 17], [-2, 21], [1, 24]].forEach(([x, y], i) => p.px(x0 + (x as number), y0 - (y as number), BULBS[i % BULBS.length] as string))
  for (const [x, y] of [[0, 28], [0, 29], [0, 30], [-1, 29], [1, 29]] as const) p.px(x0 + x, y0 - y, '#ffe14a')
}
// Bulbs on a wire along the top of the two walls, hung every two cells.
function wallLights(p: Painter): void {
  const sag = (u: number): number => WALL - 2 - Math.round(4 * Math.sin((Math.PI * (u % 2)) / 2))
  const hang = (n: number, wall: (u: number, z: number) => P): void => {
    for (let k = 0; k < n * 12; k++) p.px(...wall(k / 12, sag(k / 12)), '#2f4a3a')
    for (let k = 0; k * 0.5 + 0.25 < n; k++) {
      const u = k * 0.5 + 0.25, [x, y] = wall(u, sag(u) - 1)
      p.px(x, y, BULBS[k % BULBS.length] as string)
      p.px(x, y + 1, BULBS[k % BULBS.length] as string)
    }
  }
  hang(RD, (u, z) => at(0, u, z))
  hang(RW, (u, z) => at(u, 0, z))
}

// `lift` is the height of what it stands on (the wall one stands on the floor), `w` its width.
function coffee(p: Painter, gx: number, gy: number, steamFrame: number | null = null, lift = 0, w = 1.2): void {
  const k = (w - 0.6) / 4
  p.box(gx, gy, w, 0.7, lift, 12 - lift, '#e9e3d3', '#bfb59d', '#a39a82')
  p.box(gx + k, gy + 0.1, 0.6, 0.5, 12, 14, '#3a3d4a', '#c0392b', '#9c2c21')
  const [x, y] = at(gx + k + 0.3, gy + 0.6, 18)
  p.px(x, y, '#f9d56e')
  p.px(x + 1, y, '#f9d56e')
  p.box(gx + w - 0.35, gy + 0.25, 0.2, 0.2, 12, 3, '#ffffff', '#f2f2f2', '#d8d8d8')
  if (steamFrame === null) return
  const [sx, sy] = at(gx + w - 0.25, gy + 0.35, 17 + steamFrame * 2)
  p.alpha = 0.8
  p.px(sx, sy, '#ffffff')
  p.px(sx + 1, sy - 2, '#ffffff')
  p.px(sx - 1, sy - 4, '#ffffff')
  p.alpha = 1
}

function shelf(p: Painter, gx: number, gy: number): void {
  p.box(gx, gy, 0.55, 1.8, 0, 30, '#8a5a36', '#a86f43', '#7a4b2b')
  const cols = ['#e64c3c', '#3d7be0', '#f4c430', '#3cb371', '#e07bd1', '#ff8c2b', '#2ec4b6']
  for (const z of [6, 15, 24]) {
    for (let i = 0; i < 7; i++) {
      const g = gy + 0.15 + i * 0.22
      const a = at(gx + 0.55, g, z), b = at(gx + 0.55, g, z + 6 - (i % 3))
      p.line(a[0], a[1], b[0], b[1], cols[(i + z) % 7])
      p.line(a[0] - 1, a[1] + 1, b[0] - 1, b[1] + 1, cols[(i + z) % 7])
    }
    p.line(...at(gx + 0.55, gy, z - 1), ...at(gx + 0.55, gy + 1.8, z - 1), INK)
  }
}

// ---------- stamps ----------
// A piece of furniture that always looks the same is drawn once, alone, and its pixels are kept: after that it is copied, in its turn in the depth order.
// Only for opaque pieces: one that lets the floor show through depends on what is under it. `key` names everything the look and the place depend on.
type Stamp = { at: number[]; runs: Uint32Array[] } // runs of pixels: where each starts in the buffer
export const stamps = { kept: new Map<string, Stamp>(), perFrame: 1, left: 0 } // one a frame, from the second frame on: the first picture of a page does not wait for them
let blank: Painter | null = null
function stamp(p: Painter, key: string, draw: (p: Painter) => void): void {
  // a piece that falls into place, fades or is cut by the lift doors is drawn for that moment only
  if (p.alpha !== 1 || p.grey || p.clip !== null || p.ox !== 0 || p.oy !== 0 || p.w !== CANVAS_W || p.h !== CANVAS_H) return draw(p)
  let s = stamps.kept.get(key)
  if (!s) {
    if (stamps.left <= 0) return draw(p)
    stamps.left--
    blank ??= new Painter(CANVAS_W, CANVAS_H)
    draw(blank)
    stamps.kept.set(key, (s = cut(blank)))
    blank.data.fill(0)
  }
  for (let i = 0; i < s.at.length; i++) p.words.set(s.runs[i] as Uint32Array, s.at[i])
}
function cut(p: Painter): Stamp {
  const s: Stamp = { at: [], runs: [] }
  for (let i = 0; i < p.words.length; i++) {
    if (p.words[i] === 0) continue
    const from = i
    while (i < p.words.length && p.words[i] !== 0) i++
    s.at.push(from)
    s.runs.push(p.words.slice(from, i))
  }
  return s
}

type Item = { depth: number; draw: () => void }
const DECOR: ((p: Painter, steamFrame: number | null) => Item)[] = [
  (p) => ({ depth: 1.2, draw: () => stamp(p, 'shelf', (q) => shelf(q, 0.05, 0.1)) }),
  (p, steamFrame) => ({ depth: 14.9, draw: () => (steamFrame === null ? stamp(p, 'coffee', (q) => coffee(q, 14.1, 0.15)) : coffee(p, 14.1, 0.15, steamFrame)) }),
  (p) => ({ depth: 13.5, draw: () => stamp(p, 'plant:0', (q) => plant(q, 12.2, 0.3, false)) }),
  (p) => ({ depth: 5.5, draw: () => stamp(p, 'plant:1', (q) => plant(q, 4.2, 0.25, false)) }),
  (p) => ({ depth: 13.5, draw: () => stamp(p, 'plant:2', (q) => plant(q, 0.25, 12.2, true)) }),
]

const BIG_PLANT = DECOR[4]

// The lounge corner on every floor; the hall adds its counter, its coffee bar, the football and ping-pong tables and the arcade cabinet.
function loungeItems(p: Painter, floor: number, items: Item[], now: number, game: 0 | 1 | 2 | null): void {
  const mid = (b: Block): number => b.gx + b.w / 2 + b.gy + b.d / 2
  items.push({ depth: mid(LOUNGE.sofa), draw: () => stamp(p, 'sofa', (q) => sofa(q, LOUNGE.sofa)) })
  items.push({ depth: mid(LOUNGE.table), draw: () => stamp(p, 'low-table', (q) => lowTable(q, LOUNGE.table)) })
  LOUNGE.plants.forEach((pl, i) => items.push({ depth: pl.gx + pl.gy + 1, draw: () => stamp(p, `lounge-plant:${i}`, (q) => plant(q, pl.gx + 0.2, pl.gy + 0.2, false)) }))
  if (floor !== 0) return
  items.push({ depth: mid(HALL.counter), draw: () => stamp(p, 'counter', (q) => counter(q, HALL.counter)) })
  items.push({ depth: mid(HALL.bar), draw: () => stamp(p, 'bar', (q) => bar(q, HALL.bar)) })
  items.push({ depth: mid(HALL.football), draw: () => stamp(p, 'football', (q) => foosball(q, HALL.football)) })
  items.push({ depth: mid(HALL.pingpong), draw: () => stamp(p, 'pingpong', (q) => gameTable(q, HALL.pingpong, '#2c5fa8', '#234c86', '#1b3b69')) })
  items.push({ depth: mid(HALL.arcade), draw: () => arcade(p, HALL.arcade, now, game) })
}

// ---------- characters ----------
export type Box = { x: number; y: number; w: number; h: number }

const PALS = new WeakMap<Look, Record<string, string>>()
function palOf(look: Look): Record<string, string> {
  let pal = PALS.get(look)
  if (!pal) {
    pal = {
      O: INK, E: INK, H: look.hair, h: shade(look.hair, 0.75), S: look.skin, s: shade(look.skin, 0.85), m: shade(look.skin, 0.7),
      T: look.shirt, t: shade(look.shirt, 0.78), P: look.pants ?? '#34406a', B: '#2a2a33',
      A: look.accent, a: shade(look.accent, 0.75), K: '#3a3d4a', W: '#ffffff', U: '#f1e7cf', D: shade(look.hair, 0.6), L: '#bfe9ff',
    }
    PALS.set(look, pal)
  }
  return pal
}

const MINIS = new WeakMap<Look, Look>()
// A subagent wears the look of its agent id with darker pants: one object per look, so its palette is cached too.
const miniLook = (look: Look): Look => {
  let m = MINIS.get(look)
  if (!m) { m = { ...look, pants: '#4a4f63' }; MINIS.set(look, m) }
  return m
}

export function sprite(p: Painter, rows: string[], fx: number, fy: number, look: Look, raise = false, flip = false, hand: 0 | 1 = 0, stretch = false, halo = '', haloAlpha = 1): Box {
  const pal = palOf(look)
  const w = (rows[0] as string).length, h = rows.length
  // A raised hand or a stretch takes the arm off the side: the overlay draws it up in the air instead.
  const lift = (r: string, i: number, both: boolean) => {
    if (i === 18) return `${both ? `${r[0]}.${r.slice(2, 12)}` : r.slice(0, 12)}${r.slice(12).replace('O', '.')}` // the bottom of the arm's outline goes with it
    return i >= 15 && i <= 17 ? `${both ? '..O' : r.slice(0, 3)}${r.slice(3, 11)}O..` : r
  }
  const x0 = Math.round(fx - w / 2), y0 = Math.round(fy - h + 1)
  const arms = (raise || stretch) && h === 26
  if (halo) { // the selection outline: one pixel around every filled cell, under the sprite
    const a = p.alpha
    p.alpha = haloAlpha
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if ((rows[y] as string)[x] === '.') continue
      const dx = x0 + (flip ? w - 1 - x : x), dy = y0 + y
      p.px(dx - 1, dy, halo); p.px(dx + 1, dy, halo); p.px(dx, dy - 1, halo); p.px(dx, dy + 1, halo)
    }
    p.alpha = a
  }
  for (let y = 0; y < h; y++) {
    const r = arms ? lift(rows[y] as string, y, stretch) : (rows[y] as string)
    for (let x = 0; x < w; x++) {
      const ch = r[x] as string
      if (ch !== '.') p.px(x0 + (flip ? w - 1 - x : x), y0 + y, pal[ch] as string)
    }
  }
  if (raise) {
    for (let y = 7; y <= 15; y++) { p.px(x0 + 12, y0 + y, INK); p.px(x0 + 13, y0 + y, look.skin); p.px(x0 + 14, y0 + y, INK) }
    const sx = hand === 1 ? -1 : 0 // the hand tilts toward the body on the second frame, staying inside the box
    for (const [dx, dy] of [[12, 4], [13, 4], [14, 4], [11, 5], [15, 5], [11, 6], [15, 6]]) p.px(x0 + dx + sx, y0 + dy, INK)
    for (const [dx, dy] of [[12, 5], [13, 5], [14, 5], [12, 6], [13, 6], [14, 6]]) p.px(x0 + dx + sx, y0 + dy, look.skin)
  }
  return { x: x0, y: y0, w: raise ? w + 2 : w, h }
}

const GLYPH: Record<string, string[]> = {
  bash: ['#####', '#.###', '##.##', '#.#..', '#####'],
  edit: ['...##', '..###', '.###.', '###..', '#....'],
  read: ['####.', '#..##', '#...#', '#...#', '#####'],
  web: ['.###.', '#.#.#', '#####', '#.#.#', '.###.'],
  grep: ['.##..', '#..#.', '#..#.', '.##..', '....#'],
  dots: ['.....', '.....', '#.#.#', '.....', '.....'],
  think1: ['.....', '.....', '..#..', '.....', '.....'],
  think2: ['.....', '.....', '.#.#.', '.....', '.....'],
  think3: ['.....', '.....', '#.#.#', '.....', '.....'],
  bang: ['..#..', '..#..', '..#..', '.....', '..#..'],
  bulb: ['.###.', '#...#', '#...#', '.###.', '..#..'],
  heart: ['.#.#.', '#####', '#####', '.###.', '..#..'],
}

export function glyphOf(tool: string): string {
  if (inShell(tool)) return 'bash'
  if (editing(tool)) return 'edit'
  if (tool === 'Read' || tool === 'read') return 'read'
  if (/^web(fetch|search)$/i.test(tool)) return 'web'
  if (/^(grep|glob)$/i.test(tool)) return 'grep'
  return 'dots'
}

function bubble(p: Painter, cx: number, by: number, glyph: string, fill = '#ffffff', ink = INK, gl = INK): void {
  const w = 11, h = 9, x0 = cx - 5, y0 = by - h - 3
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ((x === 0 || x === w - 1) && (y === 0 || y === h - 1)) continue
    p.px(x0 + x, y0 + y, x === 0 || y === 0 || x === w - 1 || y === h - 1 ? ink : fill)
  }
  p.px(x0 + 3, y0 + h - 1, fill); p.px(x0 + 4, y0 + h - 1, fill); p.px(x0 + 3, y0 + h, fill)
  p.px(x0 + 2, y0 + h, ink); p.px(x0 + 4, y0 + h, ink); p.px(x0 + 3, y0 + h + 1, ink)
  GLYPH[glyph].forEach((r, y) => [...r].forEach((ch, x) => { if (ch === '#') p.px(x0 + 3 + x, y0 + 2 + y, gl) }))
}

function zz(p: Painter, x: number, y: number): void {
  const Z = ['###', '..#', '.#.', '#..', '###']
  for (const [dx, dy, a] of [[0, 0, 1], [5, -7, 0.7], [9, -13, 0.45]] as const) {
    p.alpha = a
    Z.forEach((r, yy) => [...r].forEach((ch, xx) => { if (ch === '#') p.px(x + dx + xx, y + dy + yy, '#5b7bd5') }))
  }
  p.alpha = 1
}

// Lying on the sofa: the avatar seen from the side on two seats, head on the left (mirrored with flip). Drawn straight from the palette of its look, centred on cx and standing on cy.
const LYING = [
  '..OOOO...................',
  '.OHHHHO.OOOOOOOOOOOOO....',
  'OHHSSSSOTTTTTTTTTTTTOOOO.',
  'OHSESSSOTTTTTTTTTTTTPPPPO',
  'OHSSmSSOTTTTTTTTTTTTPPPPO',
  '.OSSSSOOtttttttttttOPPPBO',
  '..OOOO.OOOOOOOOOOOOOOOOO.',
]
export function lieDown(p: Painter, look: Look, cx: number, cy: number, flip: boolean, halo = ''): Box {
  const pal = palOf(look)
  const w = (LYING[0] as string).length, h = LYING.length
  const x0 = Math.round(cx - w / 2), y0 = Math.round(cy - h + 1)
  if (halo) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ((LYING[y] as string)[x] === '.') continue
    const dx = x0 + (flip ? w - 1 - x : x), dy = y0 + y
    p.px(dx - 1, dy, halo); p.px(dx + 1, dy, halo); p.px(dx, dy - 1, halo); p.px(dx, dy + 1, halo)
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = (LYING[y] as string)[x] as string
    if (ch !== '.') p.px(x0 + (flip ? w - 1 - x : x), y0 + y, pal[ch] as string)
  }
  return { x: x0, y: y0, w, h }
}

const GOLD = '#ffd84a'
const EYES: [number, number][] = [[4, 6], [9, 6], [4, 7], [9, 7]]

// An arm held up, centred on column cx of the avatar (13 is the right arm, 0 the left): same drawing as the raised hand of a permission wait.
function armUp(q: (dx: number, dy: number, c: string) => void, cx: number, skin: string): void {
  for (let y = 7; y <= 15; y++) { q(cx - 1, y, INK); q(cx, y, skin); q(cx + 1, y, INK) }
  for (const [dx, dy] of [[-1, 4], [0, 4], [1, 4], [-2, 5], [2, 5], [-2, 6], [2, 6]]) q(cx + dx, dy, INK)
  for (const [dx, dy] of [[-1, 5], [0, 5], [1, 5], [-1, 6], [0, 6], [1, 6]]) q(cx + dx, dy, skin)
}

// The poses that show from behind: what the hands do at the side, the arms on the desk, the streaks of a run.
const BACK_POSES: ReadonlySet<Pose> = new Set<Pose>(['nap', 'water', 'ready', 'pingpong', 'football', 'arcade', 'run'])
// A napping avatar sinks this many pixels: the head goes down to the arms on the desk.
export const NAP_DROP = 3
const GREY = '#8d96a8'
const RACKET = '#d9443a'

// Frame-dependent pixels drawn over the base avatar. x0,y0 is the sprite's top-left, flip mirrors it like the sprite.
export function overlay(p: Painter, pose: Pose, t: number, x0: number, y0: number, look: Look, flip: boolean, back = false): void {
  if (back && !BACK_POSES.has(pose)) return // seen from behind there is no face and no hand in front of the body: writing on the board is the raised arm of the sprite itself
  const q = (dx: number, dy: number, c: string) => p.px(x0 + (flip ? 13 - dx : dx), y0 + dy, c)
  const skin = look.skin
  const eyes = (shift: number) => {
    for (const [x, y] of EYES) q(x, y, skin)
    for (const x of [4, 9]) { q(x + shift, 6, INK); q(x + shift, 7, INK) }
  }
  switch (pose) {
    case 'stretch':
      if (stretching(t)) { armUp(q, 13, skin); armUp(q, 0, skin); break }
    // falls through: between two stretches the avatar blinks and looks around like an idle one
    case 'idle': {
      if (blinking(t)) { for (const [x, y] of EYES) q(x, y, skin); q(4, 7, INK); q(9, 7, INK) }
      const act = idleAct(t)
      if (act === 'left') eyes(-1)
      else if (act === 'right') eyes(1)
      break
    }
    case 'type': {
      const f = typingHand(t)
      for (const [bx, up] of [[3, f === 0], [9, f === 1]] as const) {
        const y = up ? 15 : 16
        for (let dx = 0; dx < 2; dx++) { q(bx + dx, y, skin); q(bx + dx, y + 1, skin); q(bx + dx, y + 2, INK) }
      }
      break
    }
    case 'think':
      // a fist under the chin, a shade darker than the face so it reads against it
      for (const x of [9, 10]) { q(x, 9, INK); q(x, 12, INK) }
      for (const y of [10, 11]) { q(8, y, INK); q(11, y, INK) }
      for (const [x, y] of [[9, 10], [10, 10], [9, 11], [10, 11]]) q(x, y, shade(skin, 0.86))
      q(9, 10, shade(skin, 1.08))
      break
    case 'run': {
      // two streaks behind the avatar
      p.alpha = 0.6
      for (const [x, y] of [[-2, 14], [-3, 14], [-1, 18], [-2, 18], [-3, 18], [-2, 22]] as const) q(x, y, '#ffffff')
      p.alpha = 1
      break
    }
    case 'window':
      break // the raised hand on the glass is the sprite's own, like the permission wait
    case 'magazine': {
      // held open in front of the chest: the cover in the accent colour, a title strip, and a page that turns now and then
      for (let y = 12; y <= 17; y++) for (let x = 3; x <= 10; x++) q(x, y, y === 12 || y === 17 || x === 3 || x === 10 ? INK : look.accent)
      for (let x = 4; x <= 9; x++) q(x, 13, '#ffffff')
      if (pageFrame(t) % 2 === 1) for (let y = 14; y <= 16; y++) q(9, y, '#ffffff')
      break
    }
    case 'phone': {
      for (let y = 12; y <= 16; y++) for (let x = 6; x <= 8; x++) q(x, y, y === 12 || y === 16 || x === 6 || x === 8 ? INK : '#8fd8ff')
      q(thumb(t) === 0 ? 6 : 8, 17, skin)
      break
    }
    case 'water': {
      // a can held out at the side, its spout to the front, and a few drops
      for (let y = 15; y <= 18; y++) for (let x = 11; x <= 14; x++) q(x, y, y === 15 || y === 18 || x === 11 || x === 14 ? INK : GREY)
      for (const [x, y] of [[15, 15], [16, 14], [17, 13]] as const) q(x, y, INK)
      const d = drops(t)
      p.alpha = 0.9
      for (const [x, y] of [[17, 14 + d], [18, 16 + ((d + 2) % 4)], [16, 15 + ((d + 1) % 4)]] as const) q(x, y, '#8fd8ff')
      p.alpha = 1
      break
    }
    case 'talk': {
      // the mouth opens and closes, a hand goes up and down while the word is taken
      if (mouth(t)) { q(7, 10, INK); q(8, 10, INK) }
      const up = mouth(t) ? 0 : 1
      for (const [x, y] of [[11, 14 - up], [12, 14 - up], [11, 15 - up], [12, 15 - up]] as const) q(x, y, skin)
      for (const [x, y] of [[10, 14 - up], [10, 15 - up], [13, 14 - up], [13, 15 - up], [11, 13 - up], [12, 13 - up], [11, 16 - up], [12, 16 - up]] as const) q(x, y, INK)
      break
    }
    case 'ready':
    case 'pingpong': {
      // a racket: held up at rest, swung to the other side of the table as the ball comes
      const low = pose === 'pingpong' && swing(t) === 1
      const y = low ? 17 : 13
      for (const [x, yy] of [[11, y + 2], [11, y + 3]] as const) q(x, yy, '#8a5a36')
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 4; dx++) q(10 + dx, y - 1 + dy, dx === 0 || dx === 3 || dy === 0 || dy === 2 ? INK : RACKET)
      break
    }
    case 'arcade': {
      // both hands out in front on the controls: the left one pushes the stick about, the right one hits the buttons
      const f = arcadeFrame(t)
      const l = [15, 14, 15, 16][f] as number
      const r = [15, 16, 15, 14][f] as number
      for (const [bx, y] of [[1, l], [11, r]] as const) {
        for (let dx = 0; dx < 2; dx++) { q(bx + dx, y, skin); q(bx + dx, y + 1, skin); q(bx + dx, y + 2, INK) }
        q(bx - 1, y, INK); q(bx + 2, y, INK)
      }
      break
    }
    case 'football': {
      // both hands on the handles of the rods, at the sides of the body: they slide, one up while the other is down
      const r = rod(t)
      for (const x of [0, 12]) {
        const y = 17 - (x === 0 ? r : 1 - r)
        for (let dx = 0; dx < 2; dx++) { q(x + dx, y, skin); q(x + dx, y + 1, skin); q(x + dx, y - 1, INK); q(x + dx, y + 2, INK) }
      }
      break
    }
    case 'nap': {
      // the head on the arms on the desk: a folded pair of arms in the colour of the top, over the shoulders
      for (let x = 1; x <= 12; x++) for (let y = 13 + NAP_DROP; y <= 15 + NAP_DROP; y++) q(x, y, y === 13 + NAP_DROP || y === 15 + NAP_DROP ? INK : look.shirt)
      for (const x of [0, 13]) q(x, 14 + NAP_DROP, INK)
      break
    }
    case 'book':
    case 'read': {
      for (let y = 13; y <= 17; y++) for (let x = 4; x <= 9; x++) q(x, y, y === 13 || y === 17 || x === 4 || x === 9 ? INK : '#e8dcc0')
      for (let y = 14; y <= 16; y++) q(6, y, '#8a5a36')
      const page = pageFrame(t)
      for (let y = 14; y <= 15; y++) q(7 + (page % 2), y, '#ffffff')
      if (page >= 2) q(5, 16, '#ffffff')
      break
    }
    case 'sip': {
      // The cup is held out at chest height, and for a moment raised to the mouth.
      const up = sipping(t)
      const dx = up ? -2 : 1, dy = up ? 0 : 5
      for (const [x, y] of [[10, 8], [11, 8], [10, 9], [11, 9]]) q(x + dx, y + dy, '#ffffff')
      for (const [x, y] of [[9, 8], [9, 9], [12, 8], [12, 9], [10, 7], [11, 7], [10, 10], [11, 10]]) q(x + dx, y + dy, INK)
      q(10 + dx, 11 + dy, skin)
      q(11 + dx, 11 + dy, skin)
      const s = steam(t)
      p.alpha = 0.8
      q(10 + dx, 6 + dy - (s % 3), '#ffffff')
      q(11 + dx, 4 + dy - ((s + 1) % 3), '#ffffff')
      p.alpha = 1
      break
    }
    default:
      break // walk, still, wave (the raised hand is the sprite's own) and web (a one pixel lean) draw nothing here
  }
}

function accessory(p: Painter, kind: string, x: number, y: number): void {
  const A: Record<string, [string[], Record<string, string>]> = {
    explore: [['.##..', '#..#.', '#..#.', '.##..', '...##'], { '#': INK }],
    builder: [['#.#..', '###..', '.#...', '.#...', '.#...'], { '#': '#8d96a8' }],
    researcher: [['####.', '#ww#.', '#ww#.', '####.'], { '#': '#c0392b', w: '#fff6e0' }],
  }
  const a = A[kind]
  if (!a) return
  a[0].forEach((r, yy) => [...r].forEach((ch, xx) => { if (ch !== '.') p.px(x + xx, y + yy, a[1][ch]) }))
}

function kindOf(type: string): string {
  const t = type.toLowerCase()
  if (t.includes('explore')) return 'explore'
  if (t.includes('build')) return 'builder'
  if (t.includes('research')) return 'researcher'
  return ''
}

// A subagent wears a badge on its chest in the colour of its session's rug: a 4 by 3 patch, outlined so it shows on a top of any colour.
function chestBadge(p: Painter, x0: number, y0: number, c: string): void {
  for (let x = 3; x <= 6; x++) p.px(x0 + x, y0 + 8, INK)
  for (let y = 9; y <= 10; y++) { p.px(x0 + 3, y0 + y, INK); p.px(x0 + 6, y0 + y, INK); p.px(x0 + 4, y0 + y, c); p.px(x0 + 5, y0 + y, c) }
}
const rugColorOf = (repo: string | null | undefined): string | null => (repo ? rugColor(repo) : null)

function plane(p: Painter, x: number, y: number, left: boolean): void {
  const rows = ['O.......', 'OWO.....', 'OWWOO...', 'OWWWWOO.', 'OWWwwwwO', 'OWwwOO..', 'OwO.....', 'O.......']
  rows.forEach((r, yy) => [...r].forEach((ch, xx) => { if (ch !== '.') p.px(x + (left ? 7 - xx : xx), y + yy, ch === 'O' ? INK : ch === 'W' ? '#ffffff' : '#c9d6e8') }))
}

// ---------- one frame ----------
// The sofa sorts by its middle: whoever sits on it is drawn after it, whatever its own cell says.
const SOFA_DEPTH = LOUNGE.sofa.gx + LOUNGE.sofa.w / 2 + LOUNGE.sofa.gy + LOUNGE.sofa.d / 2 + 0.5
// A sitter is drawn on the seat, one step behind its cell (the cell is where it stands up from), without its legs.
const SEATED = { dgy: -0.65, z: 7, rows: 20 }
const deskDepth = (d: { gx: number; gy: number }): number => d.gx + 1 + d.gy + 0.5

export type Hit = { key: string; id: number; box: Box; label: { x: number; y: number }; name: string; kind: 'session' | 'agent'; status: Status; task?: string; agent?: AgentKind }

const masks = new Map<string, Mask>() // the furniture's shadows, baked on first use, one per set of furniture shown
// fades: absent, everything is at its state at once. asleep: the floor is dark, screens and lamps are off.
// away: the ids of the sessions whose avatar is not on their floor: their desk shows an empty chair, pushed back and turned, and the screen in standby.
export type FrameOpts = { light?: Light; effects?: Effects; selected?: number | null; floor?: number; fades?: Fades; asleep?: boolean; away?: ReadonlySet<number>; build?: number; festive?: boolean }
export const ASLEEP_MUL: readonly [number, number, number] = [0.55, 0.58, 0.74] // what is left of each channel on a sleeping floor

export const HALO = '#fff3a0'

// By night the monitor of a typist lights the face and the desk, and a lit lamp the desk top. Drawn after the tint, so it stays bright.
function nightLights(p: Painter, typists: Map<number, Actor>, night: number): void {
  for (const [seat, a] of typists) {
    const d = DESKS[seat] as (typeof DESKS)[number]
    const [fx, fy] = at(a.pos.gx, a.pos.gy)
    glow(p, fx, fy - 17, 5, 5, '#8fd8ff', 0.16 * night)
    glow(p, ...at(d.gx + 0.8, d.gy + 0.45, 12), 11, 4, '#8fd8ff', 0.14 * night)
  }
  SEAT_ITEMS.forEach((its, seat) => {
    if (!its.includes('lamp')) return
    const d = DESKS[seat] as (typeof DESKS)[number]
    glow(p, ...at(d.gx + 1.04, d.gy + 0.45, 12), 12, 5, '#ffd27a', 0.22 * night)
  })
}

// What the avatar does, for the pose: the scene knows who it does it with and what the plan gave it.
function poseIn(scene: Scene, a: Actor, status: Status, tool: string | undefined, walking: boolean): PoseIn {
  const together = a.place === 'chat' || a.place === 'pingpong' || a.place === 'football' ? scene.partnerOf(a) !== null : a.place === 'sofa' && scene.sitters(a.floor).includes(a.id) && scene.sitters(a.floor).length >= 2
  return { status, tool, place: a.place, walking, run: a.run, nap: a.nap, variant: a.act?.variant, partner: together, stretching: a.act?.act === 'stretch' }
}

const mid = (spots: readonly number[]): [number, number] => {
  const pts = spots.map((i) => (SPOTS[i] as (typeof SPOTS)[number]).at)
  return [pts.reduce((n, q) => n + q.gx, 0) / pts.length, pts.reduce((n, q) => n + q.gy + SEATED.dgy, 0) / pts.length]
}

export function drawFrame(p: Painter, scene: Scene, sessions: Map<number, SessionView>, now: number, names: ReadonlyMap<number, string> = new Map(), opts: FrameOpts = {}): Hit[] {
  const items: Item[] = []
  const overlays: (() => void)[] = []
  const hits: Hit[] = []
  const floor = opts.floor ?? 0
  const asleep = opts.asleep === true
  const here = [...sessions.values()].filter((s) => s.floor === floor)
  const repos = rugRepos(here)
  // The second meeting room fades in and out through `fades`.
  const level = (key: string, on: boolean): number => (opts.fades ? opts.fades.level(`${floor}:${key}`, on, now) : on ? 1 : 0)
  const sat = new Set<number>()
  for (const s of here) if (s.seat !== null) sat.add(islandOf(s.seat))
  // The desks are drawn from the state of their table, which a scene keeps (movers carry the tables in and out) or the data gives at once. The rug goes with the first table set and the last carried away.
  const tableOf = (i: number): TableState => {
    const k = islandOf(i)
    return scene.tableState(floor, k, Math.floor((i % ISLAND_SIZE) / 2), sat.has(k) && islandOnFloor(floor, k))
  }
  const states = DESKS.map((_, i) => tableOf(i))
  const setNow = states.map((v) => v === 'set')
  // a table that is being carried away still has its rug under it: the rug goes when the last one is gone, and comes with the first one set (not with the first one carried in)
  const islands = ISLAND_ORIGINS.map((_, k) => (states.some((v, i) => (v === 'set' || v === 'out') && islandOf(i) === k) ? 1 : 0))
  if (opts.build !== undefined && stepAt(opts.build).drops[0] === null) islands.fill(0) // the rug comes with the first island
  const open = scene.doors.open
  if (open > 0) cabin(p, open)
  // Whoever is in the cabin is behind the wall: only what the doorway shows is painted, and the tags and the bubbles wait until it is out.
  const gap = gapOf(open)
  const through = (draw: () => void): void => {
    if (open === 0) return
    const n = hits.length, o = overlays.length
    p.clip = (x, y) => inside(x + 0.5, y + 0.5, gap)
    draw()
    p.clip = null
    hits.length = n
    overlays.length = o
  }
  const placed = (w: { pos: GridPt }, draw: () => void): (() => void) => (w.pos.gx < 0 ? () => through(draw) : draw)
  const december = floor === 0 && opts.festive === true
  if (december) stamp(p, 'wall-lights', wallLights)
  drawRugs(p, floor, repos, islands)
  // The hall shows both rooms; a repo floor the first, and the second only while a meeting is in it. The second room fades in and out like an island.
  const inUse = scene.roomsInUse(floor)
  const shut = scene.closedDoors(floor)
  const rooms = TABLES.map((_, r) => level(`room:${r}`, floor === 0 || r === 0 || inUse.has(r)))
  rooms.forEach((lv, r) => { if (lv > 0) meetingRug(p, r, lv) })
  const feet = [...DECOR_FOOTPRINTS, ...LOUNGE_FOOTPRINTS, ...(floor === 0 ? HALL_FOOTPRINTS : []), ...DESK_FOOTPRINTS.filter((_, i) => setNow[i]), ...TABLE_FOOTPRINTS.filter((_, r) => (rooms[r] as number) > 0)]
  const maskKey = `${floor === 0 ? 'h' : 'f'}:${setNow.map((v) => (v ? 1 : 0)).join('')}:${rooms.map((v) => (v > 0 ? 1 : 0)).join('')}`
  let mask = masks.get(maskKey)
  if (!mask) masks.set(maskKey, (mask = buildMask(CANVAS_W, CANVAS_H, feet)))
  // A floor being built: its furniture lands piece by piece (the age is the time since the birth), and its shadows wait for the last piece.
  const step = opts.build === undefined ? null : stepAt(opts.build)
  const landed = (g: number, draw: () => void): (() => void) => (step === null ? draw : () => {
    const dz = step.drops[g]
    if (dz === null || dz === undefined) return
    p.oy -= dz
    draw()
    p.oy += dz
  })
  if (step === null || step.drops.every((d) => d === 0)) applyMask(p, mask)
  if (opts.build !== undefined) items.push(...constructionItems(p, opts.build, through))
  for (const m of scene.movers) if (m.floor === floor) items.push(...moverItems(p, m, now, through))
  const typists = new Map<number, Actor>() // seat -> whoever types at that desk
  let sipper = false
  for (const a of scene.actors.values()) {
    const s = sessions.get(a.id)
    if (!s || s.seat === null || a.path.length > 0 || a.leaving || a.floor !== floor || scene.held(a.id)) continue
    if (a.place === 'coffee') sipper = true
    if (a.place === 'desk' && poseOf(poseIn(scene, a, s.status, s.tool, false)) === 'type') typists.set(s.seat, a)
  }
  const bySeat = new Map<number, SessionView>()
  for (const s of here) if (s.seat !== null) bySeat.set(s.seat, s)
  const night = asleep ? 0 : opts.light?.night ?? 0
  const away = opts.away ?? new Set<number>()
  DESKS.forEach((d, i) => {
    if (!setNow[i]) return
    items.push({ depth: deskDepth(d), draw: landed(0, () => {
      const typist = typists.get(i)
      const s = bySeat.get(i)
      desk(p, d.gx, d.gy, {
        seat: i, mode: s !== undefined && (away.has(s.id) || scene.held(s.id)) && !asleep ? 'saver' : screenMode(s, asleep), clock: now + (s ? phaseOf(s.id) : 0), night: night > 0.35,
        typing: typist === undefined ? null : { t: now + phaseOf(typist.id), skin: lookOf(typist.key, typist.family).skin },
        accent: s === undefined ? null : agentRow(s.agent).accent,
        pile: s === undefined ? 0 : pileOf(s),
      })
      p.alpha = 1
    }) })
    const gone = bySeat.get(i)
    if (gone !== undefined && (away.has(gone.id) || scene.held(gone.id))) {
      const c = awayChair(i)
      items.push({ depth: awayChairDepth(i), draw: () => emptyChair(p, c.gx, c.gy, i % 2 === 1) })
    }
  })
  for (const make of DECOR) {
    const it = make === BIG_PLANT && december ? { depth: 13.5, draw: () => stamp(p, 'decorated-tree', (q) => decoratedTree(q, 0.25, 12.2)) } : make(p, sipper ? steam(now) : null)
    items.push({ depth: it.depth, draw: landed(make === DECOR[0] ? 2 : 1, it.draw) })
  }
  // somebody is playing once the player stands at the cabinet: the game is drawn from its session and the slot
  let playing: 0 | 1 | 2 | null = null
  for (const a of scene.actors.values()) if (a.floor === 0 && a.place === 'arcade' && a.path.length === 0 && a.riding === null && !a.leaving) playing = arcadeGame(a.id, scene.slot)
  const lounge = items.length
  loungeItems(p, floor, items, now, playing)
  for (let k = lounge; k < items.length; k++) items[k] = { depth: (items[k] as Item).depth, draw: landed(1, (items[k] as Item).draw) }
  rooms.forEach((lv, r) => {
    if (lv <= 0) return
    roomWalls(p, r, lv, items, shut.has(r))
    const t = TABLES[r] as GridPt
    items.push({ depth: t.gx + 1 + t.gy + 0.5, draw: () => { p.alpha = lv; stamp(p, `meeting:${r}`, (q) => meetingTable(q, t)); p.alpha = 1 } })
    for (let k = 0; k < MEETING_SEATS; k++) {
      const at0 = (CHAIRS[r] as GridPt[])[k] as GridPt
      items.push({ depth: at0.gx + at0.gy - 0.05, draw: () => { p.alpha = lv; stamp(p, `chair:${r}:${k}`, (q) => chair(q, at0.gx, at0.gy)); p.alpha = 1 } })
    }
  })
  for (const a of scene.actors.values()) {
    if (a.floor !== floor || scene.held(a.id)) continue
    const s = sessions.get(a.id)
    const look = lookOf(a.key, a.family)
    const status: Status = s?.status ?? 'idle'
    const walking = a.path.length > 0
    const { flip, back } = facingOf(a)
    const pose0 = poseOf(poseIn(scene, a, status, s?.tool, walking))
    const seated = a.place === 'sofa' && !walking && (pose0 === 'magazine' || pose0 === 'phone' || pose0 === 'book' || pose0 === 'talk' || pose0 === 'idle')
    if (!seated && pose0 !== 'lie' && a.pos.gx >= 0) avatarShadow(p, ...at(a.pos.gx, a.pos.gy), 6, 2)
    items.push({ depth: seated || pose0 === 'lie' ? SOFA_DEPTH : a.pos.gx + a.pos.gy, draw: placed(a, () => {
      const t = now + phaseOf(a.id)
      const pose = pose0
      if (status === 'stale' || pose === 'nap' || pose === 'lie') { p.alpha = status === 'stale' ? 0.55 : 1; p.grey = status === 'stale' }
      if (pose === 'lie') {
        // two seats side by side: the middle of the pair, on the seat
        const [mx, my] = at(...(mid(a.napSpots) as [number, number]), SEATED.z + 1)
        const box = lieDown(p, look, mx, my, flip, opts.selected === a.id ? HALO : '')
        p.alpha = 1
        p.grey = false
        hits.push({ key: `session:${a.id}`, id: a.id, box, label: { x: box.x + box.w - 2, y: box.y - 1 }, name: names.get(a.id) ?? s?.displayName ?? '', kind: 'session', status, agent: s?.agent ?? 'claude-code' })
        if (a.nap !== null) overlays.push(() => zz(p, box.x + box.w - 6, box.y - 4 - (Math.floor(now / 300) % 3)))
        return
      }
      const [fx, fy0] = seated ? at(a.pos.gx, a.pos.gy + SEATED.dgy, SEATED.z) : at(a.pos.gx, a.pos.gy)
      const fy = fy0 + (pose === 'nap' ? NAP_DROP : 0)
      const lx = pose === 'web' ? lean(t) * (flip ? -1 : 1) : pose === 'run' ? (flip ? -2 : 2) : 0
      const gait = pose === 'run' ? runGait(t) : walking ? gaitOf(t) : 'stand'
      const full = avatarRows(look, back ? 'back' : 'front', gait)
      const rows = seated ? full.slice(0, SEATED.rows) : full
      const writing = pose === 'type' && back
      const box = sprite(p, rows, fx + lx, fy, look, pose === 'wave' || pose === 'window' || writing, flip, writing ? typingHand(t) : waveHand(t), pose === 'stretch' && stretching(t), opts.selected === a.id ? HALO : '', 1)
      overlay(p, pose, t, box.x, box.y, look, flip, back)
      p.alpha = 1
      p.grey = false
      hits.push({ key: `session:${a.id}`, id: a.id, box, label: { x: fx + 5, y: box.y - 1 }, name: names.get(a.id) ?? s?.displayName ?? '', kind: 'session', status, agent: s?.agent ?? 'claude-code' })
      // An overlay, so the desk cannot cover it; on the left of the head, the tool bubble and the effects are on the right and above.
      if (s) overlays.push(() => { if (status === 'stale') { p.alpha = 0.55; p.grey = true } drawMark(p, s.agent, box.x - 7, box.y + 2); p.alpha = 1; p.grey = false })
      const eff = opts.effects?.of(a.id, now)
      if (eff && s) {
        if (eff.kind !== 'smoke') overlays.push(() => drawEffect(p, eff.kind, eff.age, box.x + 7, box.y))
        else if (s.seat !== null) { const d = DESKS[s.seat] as (typeof DESKS)[number]; const [mx, my] = at(d.gx + 1.7, d.gy + 0.2, 26); overlays.push(() => drawEffect(p, 'smoke', eff.age, mx, my)) }
      }
      if (walking && a.run) { overlays.push(() => bubble(p, fx + 10, box.y + 2, 'dots')); return }
      if (pose === 'talk') {
        const ids = a.place === 'sofa' ? scene.sitters(a.floor) : [a.id, scene.partnerOf(a)?.id ?? a.id]
        const w = talkOf(ids, now)
        if (w !== null && w.id === a.id) {
          const g = w.glyph === 'dots' ? `think${dots(now)}` : w.glyph
          overlays.push(() => bubble(p, fx + 10, box.y + 1, g, '#ffffff', INK, w.glyph === 'heart' ? '#e64c3c' : w.glyph === 'bulb' ? '#c79a00' : INK))
        }
        return
      }
      if (pose === 'nap') overlays.push(() => zz(p, fx + 8, box.y - 2 - (Math.floor(now / 300) % 3)))
      if (walking || !s) return
      if (status === 'working') { const g = s.tool ? glyphOf(s.tool) : `think${dots(t)}`; overlays.push(() => bubble(p, fx + 10, box.y + 2, g)) }
      if (status === 'waiting_perm' && Math.floor(now / 400) % 3 !== 2) overlays.push(() => bubble(p, fx + 13, box.y - 1, 'bang', '#ff9a1f', INK, '#ffffff'))
      if (status === 'idle' && a.place === 'desk') { const lift = Math.floor(now / 300) % 3; overlays.push(() => zz(p, fx + 8, box.y - 2 - lift)) }
    }) })
  }
  // The ball of a game goes back and forth between the two players, in an arc over the table.
  for (const a of scene.actors.values()) {
    if (a.floor !== floor || (a.place !== 'pingpong' && a.place !== 'football')) continue
    const q = scene.partnerOf(a)
    if (!q || q.id < a.id) continue
    const period = a.place === 'pingpong' ? 900 : 1200
    const f = ballAt(now, period)
    const [bx, by] = at(a.pos.gx + (q.pos.gx - a.pos.gx) * f, a.pos.gy + (q.pos.gy - a.pos.gy) * f, 13 + Math.sin(Math.PI * f) * 4)
    overlays.push(() => { p.px(bx, by, '#ffffff'); p.px(bx + 1, by, '#ffffff'); p.px(bx, by + 1, '#c9d6e8'); p.px(bx + 1, by + 1, '#c9d6e8') })
  }
  for (const h of scene.helpers.values()) {
    if (h.floor !== floor || scene.held(h.id)) continue
    const s = sessions.get(h.id)
    const ag: AgentView | undefined = s?.agents.find((x) => x.id === h.agentId) ?? (h.leaving ? { id: h.agentId, type: h.type, desc: '', startedAt: 0 } : undefined)
    if (!ag || (!s && !h.leaving)) continue
    const look = miniLook(lookOf(h.agentId, h.family))
    const { flip, back } = facingOf(h)
    const walking = h.path.length > 0
    if (h.pos.gx >= 0) avatarShadow(p, ...at(h.pos.gx, h.pos.gy), 4, 1.5)
    const badge = s && s.seat !== null ? rugColorOf(repos[islandOf(s.seat)]) ?? look.shirt : look.shirt
    // The left-side spots sort before their own desk: at home, a subagent is drawn just after the desk so its top cannot cover it.
    const desk = s && s.seat !== null && h.place === 'desk' ? (DESKS[s.seat] as (typeof DESKS)[number]) : null
    const depth = desk ? Math.max(h.pos.gx + h.pos.gy, deskDepth(desk) + 0.01) : h.pos.gx + h.pos.gy
    items.push({ depth, draw: placed(h, () => {
      const [x, y] = at(h.pos.gx, h.pos.gy)
      const box = sprite(p, miniRows(back ? 'back' : 'front', walking ? gaitOf(now + phaseOfKey(h.agentId)) : 'stand'), x, y, look, false, flip, 0, false, opts.selected === h.id ? HALO : '', 0.55)
      chestBadge(p, box.x, box.y, badge)
      const kind = kindOf(ag.type)
      accessory(p, kind, box.x + box.w - 1, box.y + 8)
      if (kind) box.w += 4
      if (ag.tool) { const g = glyphOf(ag.tool); overlays.push(() => bubble(p, x + 8, box.y + 1, g)) }
      hits.push({ key: `agent:${h.id}:${h.agentId}`, id: h.id, box, label: { x: x + 5, y: box.y - 1 }, name: ag.type, kind: 'agent', status: s?.status ?? 'idle', task: ag.task || ag.desc })
    }) })
  }
  items.sort((a, b) => a.depth - b.depth).forEach((i) => i.draw())
  if (opts.light) {
    tint(p, opts.light.mul)
    if (night > 0.35) nightLights(p, typists, night)
    if (night > 0.35 && open > 0) glow(p, ...at(0.5, DOORWAY.mid, 2), 15, 8, '#ffe2a0', 0.22 * night * open) // the light of the cabin falls into the room
  }
  if (asleep) tint(p, ASLEEP_MUL)
  overlays.forEach((f) => f())
  for (const f of scene.flights) {
    if (now - f.t0 > FLIGHT_MS || f.fromFloor !== floor || f.toFloor !== floor) continue
    const t = Math.min(1, Math.max(0, (now - f.t0) / FLIGHT_MS))
    const a = at(f.from.gx, f.from.gy, 34), b = at(f.to.gx, f.to.gy, 34)
    const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * 12
    for (let k = 1; k <= 4; k++) {
      const tt = Math.max(0, t - k * 0.05)
      p.px(a[0] + (b[0] - a[0]) * tt, a[1] + (b[1] - a[1]) * tt - Math.sin(Math.PI * tt) * 12, '#ffffff')
    }
    plane(p, x - 4, y - 4, b[0] < a[0])
  }
  stamps.left = stamps.perFrame // for the next frame
  return hits
}
