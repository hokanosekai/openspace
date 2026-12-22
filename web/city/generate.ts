// What lies beyond the authored plan, for large pages: the streets go on every 24 cells, and each block between them is filled from its own position, so every page and every day see the same city.
import { draw } from './brush'
import { CITY_END, CURB, HALF, ROADS_X, ROADS_Y, WALK } from './ground'
import type { House, RoofName, Shop, StyleName } from './house'
import type { Prop } from './plan'

export const CITY_TOP = -640 // nothing of the city stands higher than this above the room's origin

export type Kind = 'tall' | 'square' | 'carpark' | 'court' | 'shops'
export type Block = { kind: Kind; houses: House[]; shops: Shop[]; props: Prop[] }

// The blocks that the authored plan fills, by the two roads they start at: ours, and those of HOUSES and of the square and the car park.
// a table and not a set of names: the ground asks for every pixel
const AUTHORED = new Uint8Array(ROADS_X.length * ROADS_Y.length)
for (const [x, y] of [[-5.175, -5.175], [-29.2, -5.175], [-29.2, -29.2], [-5.175, -29.2], [-53.2, -5.175], [-53.2, -29.2], [-29.2, -53.2], [-5.175, -53.2], [-5.175, 21.575], [20.575, -5.175]] as const) AUTHORED[ROADS_X.indexOf(x) * ROADS_Y.length + ROADS_Y.indexOf(y)] = 1
export const authored = (i: number, j: number): boolean => AUTHORED[i * ROADS_Y.length + j] === 1

// The camera side: what is in front of the far pavement of the street before us, or towards the viewer of us. It stays low.
export const cameraSide = (i: number, j: number): boolean => {
  const x0 = ROADS_X[i] as number, y0 = ROADS_Y[j] as number
  return y0 >= 21.575 || (x0 + (ROADS_X[i + 1] as number) + y0 + (ROADS_Y[j + 1] as number)) / 2 > 20
}

// A block of the camera side is one of four, in turn along the roads, so no two that touch are alike.
const LOW = ['square', 'carpark', 'court', 'shops'] as const
const lowKind = (i: number, j: number): Kind => LOW[(i + 2 * j) % LOW.length] as Kind

const STYLE: readonly StyleName[] = ['brick', 'slate', 'cream', 'sage', 'pink', 'concrete']
const ROOF: readonly RoofName[] = ['technical', 'tank', 'aerials', 'garden']
const SHOPFRONTS = [['#dfe0dc', '#3f6f73', '#5f9a98'], ['#d6c8a6', '#8a5a44', '#b5806a'], ['#c9ced9', '#4c546b', '#8791a6']] as const
const CARS = ['#d8493f', '#3f78c9', '#e9e4d8', '#f0b030', '#3f9a7a']
const LOT = 7.6 // the side of a building: four to a block, with a lane of one cell between them
const ROOF_RISE = 64 // how far above its walls the things on a roof reach
const at = <T>(list: readonly T[], k: number): T => list[Math.floor(k * list.length)] as T

// The inside of a block, within its pavements.
export const inside = (i: number, j: number): { x0: number; x1: number; y0: number; y1: number } => {
  const edge = HALF + CURB + WALK
  return { x0: (ROADS_X[i] as number) + edge, x1: (ROADS_X[i + 1] as number) - edge, y0: (ROADS_Y[j] as number) + edge, y1: (ROADS_Y[j + 1] as number) - edge }
}

export function generate(i: number, j: number): Block {
  const r = (...k: number[]): number => draw(i, j, ...k)
  const { x0, x1, y0, y1 } = inside(i, j)
  const low = cameraSide(i, j)
  const kind: Kind = low ? lowKind(i, j) : 'tall'
  const out: Block = { kind, houses: [], shops: [], props: [] }
  const seen = (x: number, y: number): boolean => x + y > CITY_END // nothing stands beyond the end of the ground
  const tree = (x: number, y: number, k: number): void => { if (seen(x, y)) out.props.push({ t: 'tree', x, y, k, front: low }) }
  const lamp = (x: number, y: number): void => { if (seen(x, y)) out.props.push({ t: 'lamp', x, y, front: low }) }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  if (kind === 'tall') {
    for (let q = 0; q < 4; q++) {
      const lx = q % 2 ? x1 - LOT : x0, ly = q > 1 ? y1 - LOT : y0
      const room = Math.floor((-CITY_TOP - ROOF_RISE + (lx + ly) * 6) / 52) // as high as the canvas of the city takes
      const f = Math.min(room, 2 + Math.floor(r(q, 2) * 5))
      if (!seen(lx + LOT / 2, ly + LOT / 2)) continue
      if (r(q, 1) < 0.15 || f < 2) {
        tree(lx + 2, ly + 3, 0)
        tree(lx + 5, ly + 5, 1)
        continue
      }
      const s = r(q, 5)
      out.houses.push({ x0: lx, x1: lx + LOT, y0: ly, y1: ly + LOT, f, style: at(STYLE, r(q, 3)), roof: at(ROOF, r(q, 4)), seed: 200 + Math.floor(r(q, 6) * 9000), ...(s < 0.25 ? { shop: 'L' as const } : s < 0.45 ? { shop: 'R' as const } : {}) })
    }
  } else if (kind === 'square') {
    for (let q = 0; q < 7; q++) tree(x0 + 1 + r(q, 1) * (x1 - x0 - 2), q % 2 ? y0 + 1 + r(q, 2) * 4 : y1 - 1 - r(q, 2) * 4, Math.floor(r(q, 3) * 3))
    if (seen(cx, cy)) out.props.push({ t: 'bench', x: cx - 2.5, y: cy - 1.4, front: true })
  } else if (kind === 'carpark') {
    for (let q = 0; q < 6; q++) {
      const x = q % 2 ? x1 - 4.4 : x0 + 1.4, y = y0 + 1.6 + Math.floor(q / 2) * 4.6
      if (r(q, 1) < 0.65 && seen(x, y)) out.props.push({ t: 'car', x, y, axis: 'x', c: at(CARS, r(q, 2)), front: true })
    }
  } else if (kind === 'court') {
    for (const [dx, dy] of [[0.5, 0.5], [0.5, 8], [14.5, 0.5], [14.5, 14.5], [8, 14.8]] as const) tree(x0 + dx, y0 + dy, 1)
  } else {
    for (let q = 0; q < 3; q++) {
      const [wall, band, roofc] = at(SHOPFRONTS, r(q, 1))
      const x = x0 + (q % 2) * 9.5 + 1, y = y0 + (q > 1 ? 9.5 : 1)
      if (seen(x, y)) out.shops.push({ x0: x, x1: x + 4.6, y0: y, y1: y + 4.4, wall, band, roofc, seed: 300 + Math.floor(r(q, 2) * 9000) })
    }
    tree(x1 - 2, y1 - 2, 0)
  }
  lamp((ROADS_X[i + 1] as number) - 2.72, cy)
  lamp(cx, (ROADS_Y[j + 1] as number) - 2.72)
  return out
}

const indexOf = (v: number, roads: readonly number[]): number => {
  let i = 0
  while (i < roads.length - 2 && v >= (roads[i + 1] as number)) i++
  return i
}

// The ground inside a generated block, null where the plan has its own.
export function blockGround(gx: number, gy: number): string | null {
  const i = indexOf(gx, ROADS_X), j = indexOf(gy, ROADS_Y)
  if (authored(i, j)) return null
  const { x0, x1, y0, y1 } = inside(i, j)
  const chess = (Math.floor(gx) + Math.floor(gy)) & 1
  const u = gx - x0, v = gy - y0, w = x1 - x0, d = y1 - y0
  if (!cameraSide(i, j)) return chess ? '#a9a396' : '#b2ac9f' // a yard
  const kind = lowKind(i, j)
  if (kind === 'square') return Math.abs(u - w / 2) < 0.6 || Math.abs(v - d / 2) < 0.6 ? '#d9c8a0' : chess ? '#76a857' : '#7eb05d'
  if (kind === 'carpark') return (v - 1.2) % 2.3 < 0.12 && (u < 5 || u > w - 5) ? '#d6d3c8' : '#5b5e6b'
  if (kind === 'shops') return chess ? '#bfb9aa' : '#c8c2b4'
  if (u < 1.5 || u > w - 1.5 || v < 1.5 || v > d - 1.5) return chess ? '#76a857' : '#7eb05d'
  const line = u < 1.7 || u > w - 1.7 || v < 1.7 || v > d - 1.7 || Math.abs(v - d / 2) < 0.1 || Math.abs(Math.hypot(u - w / 2, v - d / 2) - 2) < 0.1
  return line ? '#e8e3d6' : '#c4714f' // a court
}

// The blocks that can show in a buffer of w by h pixels with the room's origin at (ox, oy), authored ones left out.
export function blocksIn(w: number, h: number, ox: number, oy: number): Block[] {
  const out: Block[] = []
  for (let i = 0; i < ROADS_X.length - 1; i++) {
    for (let j = 0; j < ROADS_Y.length - 1; j++) {
      if (authored(i, j)) continue
      const { x0, x1, y0, y1 } = inside(i, j)
      const left = (x0 - y1) * 12, right = (x1 - y0) * 12, up = (x0 + y0) * 6 + CITY_TOP, down = (x1 + y1) * 6 + 40
      if (x1 + y1 <= CITY_END || right < -ox || left > w - ox || down < -oy || up > h - oy) continue
      out.push(generate(i, j))
    }
  }
  return out
}
