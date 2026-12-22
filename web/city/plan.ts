// The plan of the city around our building, in cells. Our building stands on 0..16 by 0..17; the viewer is towards +gx and +gy.
import type { House, Shop } from './house'

export const HOUSES: readonly House[] = [
  // the block on the left, across the lane
  { x0: -19, x1: -9, y0: 7.4, y1: 17.4, f: 4, style: 'brick', roof: 'tank', seed: 11, shop: 'R', tank: [-11.2, 9.8] },
  { x0: -18, x1: -9, y0: -1.2, y1: 7, f: 2, style: 'cream', roof: 'garden', seed: 23, shop: 'R' },
  { x0: -25, x1: -19.6, y0: -1.2, y1: 11, f: 4, style: 'slate', roof: 'technical', seed: 37 },
  // the corner behind us
  { x0: -17, x1: -9, y0: -17.5, y1: -9, f: 2, style: 'sage', roof: 'technical', seed: 41, shop: 'RL' },
  { x0: -25.2, x1: -17.6, y0: -17, y1: -9, f: 3, style: 'pink', roof: 'tank', seed: 53 },
  { x0: -18, x1: -9, y0: -25.2, y1: -18, f: 4, style: 'concrete', roof: 'aerials', seed: 61 },
  // the block on the right
  { x0: 6.2, x1: 16.4, y0: -19, y1: -9, f: 7, style: 'slate', roof: 'aerials', seed: 71, shop: 'L' },
  { x0: -1.2, x1: 5.8, y0: -17, y1: -9, f: 3, style: 'pink', roof: 'garden', seed: 83, shop: 'L' },
  { x0: -1.2, x1: 7, y0: -25.2, y1: -19.6, f: 9, style: 'cream', roof: 'tank', seed: 97 },
  // the second row
  { x0: -43, x1: -33, y0: -1.2, y1: 8.8, f: 2, style: 'concrete', roof: 'aerials', seed: 101 },
  { x0: -42, x1: -33, y0: -24, y1: -16, f: 2, style: 'brick', roof: 'technical', seed: 113 },
  { x0: -25, x1: -16, y0: -42, y1: -33, f: 2, style: 'cream', roof: 'tank', seed: 127 },
  { x0: -1.2, x1: 7.3, y0: -42, y1: -33, f: 3, style: 'brick', roof: 'technical', seed: 131 },
]
export const SHOPS: readonly Shop[] = [{ x0: 25.8, x1: 30.4, y0: 7.2, y1: 11.6, wall: '#dfe0dc', band: '#3f6f73', roofc: '#5f9a98', seed: 8 }]

export const LAMPS: readonly (readonly [number, number])[] = [
  [-7.9, 3.2], [-7.9, 11.4], [-7.9, -2.2], [3, -7.9], [11.6, -7.9], [-2.2, -7.9], [-25.6, -7.9], [-14, -7.9], [-7.9, -14], [-7.9, -22], [2, -26.6], [-26.6, 3], [-26.6, -14],
  [1.5, 24.5], [12.5, 24.5], [23.5, 0.5], [23.5, 11.5],
]

// `front` is what stands on the camera side of the street: it is drawn over our building and over the life of the street.
export type Prop =
  | { t: 'tree'; x: number; y: number; k: number; front?: boolean }
  | { t: 'bench'; x: number; y: number; front?: boolean }
  | { t: 'lamp'; x: number; y: number; front?: boolean }
  | { t: 'car'; x: number; y: number; axis: 'x' | 'y'; c: string; front?: boolean }
  | { t: 'man'; x: number; y: number; h: string; c: string; front?: boolean }

const tree = (x: number, y: number, k: number, front = false): Prop => ({ t: 'tree', x, y, k, front })
const parked = (x: number, y: number, axis: 'x' | 'y', c: string, front = false): Prop => ({ t: 'car', x, y, axis, c, front })
const man = (x: number, y: number, h: string, c: string, front = false): Prop => ({ t: 'man', x, y, h, c, front })

// No car is parked and nobody stands on the four streets around us: the life of the street is there.
export const PROPS: readonly Prop[] = [
  ...LAMPS.map(([x, y]): Prop => ({ t: 'lamp', x, y, front: y > 24 || x > 23 })),
  // the streets on the left and at the back
  ...[0.6, 5.6, 8.8, 14.2, 17].map((y, i) => tree(-8.1, y, i % 2)),
  ...[0.4, 5.8, 9, 14.4].map((x, i) => tree(x, -8.1, (i + 1) % 2)),
  ...[-11, -17, -23].map((x) => tree(x, -8.1, 0)),
  ...[-11, -17.6, -23].map((y) => tree(-8.1, y, 1)),
  tree(-22, 14, 0), tree(-23, 16, 1), tree(-36, 11, 0), tree(-40, 13, 0), tree(-35, 15, 1),
  tree(-2.3, -31.8, 0), tree(10, -36, 0), tree(13, -34, 1), tree(12, -40, 0),
  parked(-30.8, 2, 'y', '#3f78c9'), parked(-29, -13, 'y', '#d8493f'), parked(-13, -30.6, 'x', '#f0b030'), parked(3, -29, 'x', '#e9e4d8'),
  // the camera side: a square on the left, a car park on the right, nothing higher than a tree
  tree(4.4, 26.2, 0, true), tree(3.2, 25.8, 1, true), tree(7, 26, 2, true), tree(13.4, 26.4, 0, true), tree(10.4, 25.9, 1, true), tree(11.4, 29.6, 0, true), tree(8, 30, 0, true),
  { t: 'bench', x: 8, y: 26.9, front: true },
  man(9.6, 28.1, '#c8452f', '#2fb8a8', true), // somebody in the square: those who walk the streets are alive, in street.ts
  tree(25.2, 5.6, 0, true), tree(24.9, 3.2, 1, true), tree(26.6, 4.4, 0, true),
  parked(25.1, 12.75, 'x', '#3f78c9', true), parked(25.1, 14.75, 'x', '#d8493f', true),
]
