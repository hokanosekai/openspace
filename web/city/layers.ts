// The three layers of the city: the far prisms of the horizon, the neighbours behind and beside our building, and what stands on the camera side. Each is drawn once, for the hall, into a buffer as large as asked.
import { Brush, draw, hazeAt, rgb, type Look, type RGB } from './brush'
import { blockGround, blocksIn, type Block } from './generate'
import { BAYER, ground, Lights, type Spill } from './ground'
import { house, shop, type House, type Shop } from './house'
import { HOUSES, LAMPS, PROPS, SHOPS, type Prop } from './plan'
import { bench, car, CAR_LEN, CAR_WID, lamp, person, tree } from './props'

// Where the world sits in a buffer: its size, and the pixel of the room's origin on the hall.
export type Area = { w: number; h: number; ox: number; oy: number }
// What stands on the ground: its footprint, and how to draw it.
export type Item = { x0: number; x1: number; y0: number; y1: number; paint: (b: Brush) => void }

// Painter's order: A is behind B when A ends before B begins on an axis.
export function sortIso<T extends { x0: number; x1: number; y0: number; y1: number }>(items: readonly T[]): T[] {
  const e = 1e-6
  const behind = (p: T, q: T): boolean => p.x1 <= q.x0 + e || p.y1 <= q.y0 + e
  const out: T[] = [], done = new Array<boolean>(items.length).fill(false)
  const deps = items.map((q, i) => items.map((_, j) => j).filter((j) => j !== i && behind(items[j] as T, q) && !behind(q, items[j] as T)))
  const visit = (i: number): void => {
    if (done[i]) return
    done[i] = true
    ;(deps[i] as number[]).forEach(visit)
    out.push(items[i] as T)
  }
  items.forEach((_, i) => visit(i))
  return out
}

const houseItem = (h: House): Item => ({ x0: h.x0, x1: h.x1, y0: h.y0, y1: h.y1, paint: (b) => { b.hz = hazeAt((h.x0 + h.x1 + h.y0 + h.y1) / 2); house(b, h) } })
const shopItem = (s: Shop): Item => ({ x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1, paint: (b) => { b.hz = 0; shop(b, s) } })
function propItem(p: Prop): Item {
  const w = p.t === 'car' ? (p.axis === 'x' ? CAR_LEN : CAR_WID) : 0.2
  const d = p.t === 'car' ? (p.axis === 'x' ? CAR_WID : CAR_LEN) : 0.2
  return {
    x0: p.x, x1: p.x + w, y0: p.y, y1: p.y + d, paint: (b) => {
      b.hz = p.front ? 0 : hazeAt(p.x + p.y)
      if (p.t === 'tree') tree(b, p.x, p.y, undefined, p.k, (p.x * 7) | 0)
      else if (p.t === 'lamp') lamp(b, p.x, p.y)
      else if (p.t === 'bench') bench(b, p.x, p.y)
      else if (p.t === 'man') person(b, p.x, p.y, p.h, p.c)
      else car(b, p.x, p.y, p.axis, p.c, p.axis === 'x' ? 1 : -1) // parked: along x they face us, along y they face away
    },
  }
}

const spillsOf = (houses: readonly House[], shops: readonly Shop[]): Spill[] => [
  ...houses.flatMap((h): Spill[] => [
    ...(h.shop?.includes('R') ? [[h.x1, h.x1 + 1.5, h.y0 + 0.3, h.y1 - 0.3] as const] : []),
    ...(h.shop?.includes('L') ? [[h.x0 + 0.3, h.x1 - 0.3, h.y1, h.y1 + 1.5] as const] : []),
  ]),
  ...shops.flatMap((s): Spill[] => [[s.x1, s.x1 + 1.4, s.y0 + 0.3, s.y1 - 0.3], [s.x0 + 0.3, s.x1 - 0.3, s.y1, s.y1 + 1.4]]),
]

// Everything that stands in a buffer: the authored plan, then the generated blocks around it.
export function standing(a: Area): { houses: House[]; shops: Shop[]; props: Prop[] } {
  const blocks: readonly Block[] = blocksIn(a.w, a.h, a.ox, a.oy)
  return { houses: [...HOUSES, ...blocks.flatMap((k) => k.houses)], shops: [...SHOPS, ...blocks.flatMap((k) => k.shops)], props: [...PROPS, ...blocks.flatMap((k) => k.props)] }
}
const lightsOf = (s: ReturnType<typeof standing>): Lights => new Lights([...LAMPS, ...s.props.flatMap((p) => (p.t === 'lamp' ? [[p.x, p.y] as const] : []))], spillsOf(s.houses, s.shops))

export type Drawn = { buf: Uint8ClampedArray; cover: Uint16Array; corners: Float32Array }

// The ground and everything behind or beside our building. For each pixel, `cover` says what stands there (an index from 1 into `corners`, the near corner x1, y1 of its footprint).
export function drawCity(a: Area, look: Look): Drawn {
  const b = new Brush(a.w, a.h, a.ox, a.oy, look)
  b.cover = new Uint16Array(a.w * a.h)
  const all = standing(a)
  // the shops of the generated blocks are on the camera side, with the front
  const items = sortIso([...all.houses.map(houseItem), ...all.props.filter((p) => !p.front).map(propItem)])
  ground(b, lightsOf(all), blockGround)
  const corners = new Float32Array((items.length + 1) * 2)
  items.forEach((it, i) => {
    b.item = i + 1
    corners[(i + 1) * 2] = it.x1
    corners[(i + 1) * 2 + 1] = it.y1
    it.paint(b)
  })
  return { buf: b.buf, cover: b.cover, corners }
}

export function drawFront(a: Area, look: Look): Uint8ClampedArray {
  const b = new Brush(a.w, a.h, a.ox, a.oy, look)
  const all = standing(a)
  for (const it of sortIso([...all.shops.map(shopItem), ...all.props.filter((p) => p.front).map(propItem)])) it.paint(b)
  return b.buf
}

// ---------- the horizon ----------
export const HORIZON_BASE = -154 // the foot of the far prisms, from the room's origin
export const HORIZON_TOP = -260 // nothing of the horizon stands higher
const HORIZON_FOOT = 56 // the prisms thin out into the band over this far under their foot
// The colours of the prisms as they were settled by day and by night, over the haze of those hours: they follow the haze of the page, so they stay lost in it at dusk or under a storm.
const DAY_HAZE = [176, 222, 246] as const
const NIGHT_HAZE = [38, 50, 98] as const
const PRISMS = [
  { amp: 1, off: 0, faces: [['#95d0ef', '#1a2351'], ['#8dcaeb', '#172049'], ['#a0d6f3', '#1e285a']] },
  { amp: 0.7, off: 13, faces: [['#a5d8f1', '#212c60'], ['#9cd2ee', '#1d2757'], ['#b0def5', '#26326a']] },
] as const

const inHaze = (look: Look, [day, night]: readonly [string, string]): RGB => {
  const d = rgb(day), n = rgb(night)
  const v = (i: 0 | 1 | 2): number => {
    const k = d[i] / DAY_HAZE[i]
    return Math.round(look.haze[i] * (k + (n[i] / NIGHT_HAZE[i] - k) * look.glow))
  }
  return [v(0), v(1), v(2)]
}

// Faint prisms where the city ends, over a band filled down to the bottom of the buffer.
export function drawHorizon(a: Area, look: Look): Uint8ClampedArray {
  const b = new Brush(a.w, a.h, a.ox, a.oy, { ...look, mul: [1, 1, 1] })
  const base = a.oy + HORIZON_BASE
  const at = (x: number): number => a.ox + x - 256 // the prisms are counted from 256 px left of the origin
  // no sky between the prisms and the ground, however high the floor
  const floor = inHaze(look, PRISMS[1].faces[0])
  for (let y = Math.max(0, base); y < a.h; y++) for (let x = 0; x < a.w; x++) b.put(x, y, floor)
  for (const { amp, off, faces } of PRISMS) {
    const [left, right, top] = faces.map((f) => inHaze(look, f)) as [RGB, RGB, RGB]
    for (let i = Math.floor((256 - a.ox) / 20) - 2; at(i * 20 + off) < a.w + 20; i++) {
      const w = 7 + Math.floor(draw(i, off, 5) * 6), h = Math.floor((26 + draw(i, off, 6) * 62) * amp), x = at(i * 20 + off + Math.floor(draw(i, off, 7) * 8))
      if (draw(i, off, 8) < 0.18) continue
      for (let d = -w; d < w; d++) {
        const e = (w - Math.abs(d)) >> 1, yt = base - h
        for (let y = Math.max(0, yt - e); y < Math.min(a.h, base + HORIZON_FOOT); y++) {
          const thin = ((BAYER[((y - a.oy) & 3) * 4 + ((x + d - a.ox) & 3)] as number) + 0.5) / 16
          if ((y - base) / HORIZON_FOOT < thin) b.put(x + d, y, y < yt + e ? top : d < 0 ? left : right)
        }
      }
      for (let k = 0; k < 5; k++) if (draw(i, k, 11) < 0.4) b.halo(x - w + 2 + Math.floor(draw(i, k, 12) * (2 * w - 4)), base - h + 10 + k * 7, '#7d7a80')
    }
  }
  return b.buf
}
