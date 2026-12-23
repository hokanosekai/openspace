import { describe, expect, test } from 'bun:test'

import { lightAt } from '../daycycle'
import { drawCity, type Area } from './layers'
import { CAR_SLOT_MS, carRate, drawLife, LANE_END, LANE_OFF, PEOPLE_SLOT_MS, peopleRate, reachSlots, streetActive, streetAt, STREETS, StreetTick, type Cover } from './life'
import { JUNCTIONS, signalAt } from './signals'
import { lookOf } from './view'
import { Brush } from './brush'
import { signalArm } from './props'
import { sortIso } from './layers'

const T0 = 1_700_000_000_000
const DAY = 13 * 60
const NIGHT = 3 * 60
const CITY: Area = { w: 500, h: 883, ox: 256, oy: 640 }
const PAGE: Area = { w: 500, h: 334, ox: 256, oy: 91 }
const look = (m: number) => lookOf(lightAt(m), 'clear', m)
const real = (): Cover => ({ area: CITY, ...drawCity(CITY, look(DAY)) })
const none = (): Cover => ({ area: CITY, cover: new Uint16Array(CITY.w * CITY.h), corners: new Float32Array(2) })
const opaque = (buf: Uint8ClampedArray): number => { let n = 0; for (let i = 3; i < buf.length; i += 4) if (buf[i] === 255) n++; return n }
const life = (t: number, city: Cover, o: { minutes?: number; weather?: 'clear' | 'rain'; area?: Area } = {}) => drawLife({ area: o.area ?? PAGE, city, look: look(o.minutes ?? DAY), t, minutes: o.minutes ?? DAY, weather: o.weather ?? 'clear' })
const crowd = (minutes: number): { people: number; cars: number } => {
  let people = 0, cars = 0
  for (let i = 0; i < 60; i++) {
    const st = streetAt(T0 + i * 7_300, minutes, false)
    people += st.people.length
    cars += st.cars.length
  }
  return { people, cars }
}

describe('street life', () => {
  test('the same time gives the same street, another time another one', () => {
    expect(streetAt(T0, DAY, false)).toEqual(streetAt(T0, DAY, false))
    expect(streetAt(T0, DAY, false)).not.toEqual(streetAt(T0 + 20_000, DAY, false))
  })
  test('moments asked in any order, back in time included, give what each gives on its own', () => {
    const asks = Array.from({ length: 300 }, (_, i) => ({ t: T0 + ((i * 7919) % 300) * 410, minutes: i % 3 === 0 ? NIGHT : DAY + (i % 2), rainy: i % 5 === 0 }))
    const other = (): void => { streetAt(T0 + 9e7, 600, true) } // throws away what was kept
    const alone = asks.map((a) => { other(); return streetAt(a.t, a.minutes, a.rainy) })
    other()
    expect(asks.map((a) => streetAt(a.t, a.minutes, a.rainy))).toEqual(alone)
    const inOrder = asks.map((a, i) => ({ ...a, i })).filter((a) => a.minutes === DAY && !a.rainy).sort((p, q) => q.t - p.t) // backwards, inside one slot too
    other()
    for (const a of inOrder) expect(streetAt(a.t, a.minutes, a.rainy)).toEqual(alone[a.i] as ReturnType<typeof streetAt>)
  })
  test('what is returned can be changed without changing the next look', () => {
    const want = structuredClone(streetAt(T0, DAY, false))
    for (const w of streetAt(T0, DAY, false).people) w.gx = 999
    expect(streetAt(T0, DAY, false)).toEqual(want)
  })
  test('the four streets are used, both ways: people on their lines, cars on their side of the road', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 60; i++) {
      const st = streetAt(T0 + i * 5_000, DAY, false)
      for (const w of st.people) {
        const s = STREETS[w.street]!
        seen.add(`p${w.street}${w.dir}`)
        expect(s.axis === 'x' ? w.gy : w.gx).toBe(s.walk[w.dir === 1 ? 0 : 1])
        expect(Math.abs(s.axis === 'x' ? w.gx : w.gy)).toBeLessThanOrEqual(LANE_END)
      }
      for (const c of st.cars) {
        const s = STREETS[c.street]!
        seen.add(`c${c.street}${c.dir}`)
        expect((s.axis === 'x' ? c.gy : c.gx) - s.at).toBeCloseTo((s.axis === 'x' ? c.dir : -c.dir) * LANE_OFF)
      }
    }
    expect(seen.size).toBe(16)
  })
  test('people walk at about a cell a second, cars are faster, each along its street', () => {
    const a = streetAt(T0, DAY, false), b = streetAt(T0 + 1000, DAY, false)
    for (const [before, after, slow, fast] of [[a.people, b.people, 0.75, 1.6], [a.cars, b.cars, 3.3, 4.6]] as const) {
      let checked = 0
      for (const x of before) {
        const y = after.find((z) => z.id === x.id)
        if (!y) continue
        const axis = STREETS[x.street]!.axis
        const moved = (axis === 'x' ? y.gx - x.gx : y.gy - x.gy) * x.dir
        expect(moved).toBeGreaterThanOrEqual(0)
        expect(moved).toBeLessThan(fast)
        if (moved > slow) checked++ // the others wait at a light, or are stopping
      }
      expect(checked).toBeGreaterThan(3)
    }
  })
  test('a walker who waits stands still', () => {
    let seen = 0
    for (let i = 0; i < 60; i++) for (const w of streetAt(T0 + i * 1_000, DAY, false).people) if (w.waiting) { seen++; expect(w.stride).toBe(1) }
    expect(seen).toBeGreaterThan(0)
  })
  test('there are more people by day than at night, and cars are rarer than people', () => {
    const day = crowd(DAY), night = crowd(NIGHT)
    expect(day.people).toBeGreaterThan(night.people * 8)
    expect(day.cars).toBeGreaterThan(night.cars * 4)
    expect(day.cars).toBeLessThan(day.people / 2)
    for (const m of [0, 180, 420, 720, 1080, 1320]) expect(carRate(m)).toBeLessThan(peopleRate(m))
    for (let m = 0; m < 1440; m++) expect(Math.abs(peopleRate(m + 1) - peopleRate(m))).toBeLessThan(0.02)
  })
  test('umbrellas only in the rain', () => {
    expect(streetAt(T0, DAY, false).people.every((w) => w.umbrella === null)).toBe(true)
    expect(streetAt(T0, DAY, true).people.every((w) => w.umbrella !== null)).toBe(true)
    expect(opaque(life(T0, none(), { weather: 'rain' }).buf)).toBeGreaterThan(opaque(life(T0, none()).buf))
  })
  test('nobody pops in: a newcomer starts at an end of its lane', () => {
    for (let i = 0; i < 30; i++) {
      const now = streetAt(T0 + i * 3_700, DAY, false), before = streetAt(T0 + i * 3_700 - 2_000, DAY, false)
      for (const w of now.people) {
        if (before.people.some((x) => x.id === w.id)) continue
        const s = STREETS[w.street]!.axis === 'x' ? w.gx : w.gy
        expect(LANE_END + s * w.dir).toBeLessThan(1.6 * 2.2)
      }
    }
  })
  test('the slots looked at cover the whole lane for the slowest', () => {
    expect(reachSlots(0.8, PEOPLE_SLOT_MS) * (PEOPLE_SLOT_MS / 1000)).toBeGreaterThanOrEqual((2 * LANE_END) / 0.8)
    expect(reachSlots(3, CAR_SLOT_MS) * (CAR_SLOT_MS / 1000)).toBeGreaterThanOrEqual((2 * LANE_END) / 3)
  })
  test('a reused buffer gets the same bytes as a fresh one, whatever it held', () => {
    const into = new Uint8ClampedArray(PAGE.w * PAGE.h * 4).fill(77)
    const city = real()
    for (const [t, m] of [[T0, DAY], [T0 + 20_000, NIGHT], [T0 + 40_000, DAY]] as const) {
      const reused = drawLife({ area: PAGE, city, look: look(m), t, minutes: m, weather: 'rain', into })
      expect(reused.buf).toBe(into)
      expect(Buffer.compare(reused.buf, life(t, city, { minutes: m, weather: 'rain' }).buf)).toBe(0)
    }
  })
  test('the street is the same on a larger page', () => {
    const large: Area = { w: 700, h: 434, ox: 356, oy: 91 }
    const a = life(T0, none()).buf, b = life(T0, none(), { area: large }).buf
    let differ = 0
    for (let y = 0; y < PAGE.h; y++) for (let x = 0; x < PAGE.w; x++) for (let k = 0; k < 4; k++) if (a[(y * PAGE.w + x) * 4 + k] !== b[(y * large.w + x + 100) * 4 + k]) differ++
    expect(differ).toBe(0)
    expect(life(T0, none()).count).toBeGreaterThan(0)
  })
  test('what stands in front hides a walker or a car, what stands behind does not', () => {
    const cover = new Uint16Array(CITY.w * CITY.h).fill(1)
    const all = opaque(life(T0, none()).buf)
    expect(all).toBeGreaterThan(0)
    expect(opaque(life(T0, { area: CITY, cover, corners: Float32Array.of(0, 0, 999, 999) }).buf)).toBe(0)
    expect(opaque(life(T0, { area: CITY, cover, corners: Float32Array.of(0, 0, -999, -999) }).buf)).toBe(all)
  })
  test('the headlights light the road once it is dark: at dusk a faint pool would read as a stain', () => {
    // the lights have their own halos
    const atPost = (i: number): boolean => JUNCTIONS.some((j) => j.arms.some(({ head: [x, y] }) => Math.abs((i % PAGE.w) - PAGE.ox - (x - y) * 12) <= 14 && Math.abs(Math.floor(i / PAGE.w) - PAGE.oy - (x + y) * 6 + 22) <= 22))
    const glowing = (m: number): number => {
      let n = 0
      for (let i = 0; i < 120; i++) {
        const { buf } = life(T0 + i * 4_000, none(), { minutes: m })
        for (let k = 3; k < buf.length; k += 4) if ((buf[k] as number) > 0 && (buf[k] as number) < 255 && !atPost(k >> 2)) n++
      }
      return n
    }
    expect(look(19 * 60 + 30).glow).toBeGreaterThan(0.3)
    expect(look(19 * 60 + 30).glow).toBeLessThan(0.75)
    expect(glowing(19 * 60 + 30)).toBe(0)
    expect(glowing(23 * 60)).toBeGreaterThan(100)
  })
  test('the lights are on the street at any hour, with a halo at night, and change in the life layer', () => {
    const greens = (m: number, t: number): number => {
      const { buf } = life(t, none(), { minutes: m, area: { w: 800, h: 500, ox: 400, oy: 120 } })
      let n = 0
      for (let i = 0; i < buf.length; i += 4) if (buf[i]! < 120 && buf[i + 1]! > 220 && buf[i + 2]! < 180 && buf[i + 3] === 255) n++
      return n
    }
    const seen = new Set(Array.from({ length: 30 }, (_, i) => greens(NIGHT, T0 + i * 1000)))
    expect(Math.max(...seen)).toBeGreaterThanOrEqual(9)
    expect(seen.size).toBeGreaterThan(1)
  })
  test('a car passes under the heads: none of their pixels is ever covered', () => {
    const area: Area = { w: 800, h: 500, ox: 400, oy: 120 }
    let under = 0
    for (let i = 0; i < 400; i++) {
      const t = T0 + i * 700, st = streetAt(t, DAY, false), { buf } = life(t, none(), { area })
      const b = new Brush(area.w, area.h, area.ox, area.oy, look(DAY))
      JUNCTIONS.forEach((j, n) => j.arms.forEach((a) => {
        signalArm(b, a.post, a.head, signalAt(n, a.axis, t))
        under += st.cars.filter((c) => Math.hypot(c.gx - a.head[0], c.gy - a.head[1]) < 0.5).length
      }))
      let covered = 0
      for (let k = 0; k < b.buf.length; k += 4) if (b.buf[k + 3] === 255 && (buf[k] !== b.buf[k] || buf[k + 1] !== b.buf[k + 1] || buf[k + 2] !== b.buf[k + 2])) covered++
      expect([t, covered]).toEqual([t, 0])
    }
    expect(under).toBeGreaterThan(5)
  })
  test('a post stands before the cars behind it and behind those before it, however long they are', () => {
    const car = { x0: 2, x1: 4.9, y0: 0, y1: 1.35, id: 'car' }
    const near = { x0: 3, x1: 3, y0: 2, y1: 2, id: 'near' }, far = { x0: 4, x1: 4, y0: -1, y1: -1, id: 'far' }
    expect(sortIso([near, car, far]).map((i) => i.id)).toEqual(['far', 'car', 'near'])
  })
  test('in the city a neighbour hides part of what passes behind it', () => {
    const city = real()
    let hidden = 0, shown = 0
    for (let i = 0; i < 20; i++) {
      const a = opaque(life(T0 + i * 4_000, none()).buf), b = opaque(life(T0 + i * 4_000, city).buf)
      expect(b).toBeLessThanOrEqual(a)
      hidden += a - b
      shown += b
    }
    expect(hidden).toBeGreaterThan(0)
    expect(shown).toBeGreaterThan(hidden)
  })
})

describe('street layer', () => {
  test('the layer is on while the ground is on the page and motion is wanted', () => {
    expect(streetActive(0, 242, false)).toBe(true)
    expect(streetActive(7 * 52, 242, false)).toBe(true)
    expect(streetActive(12 * 52, 242, false)).toBe(false)
    expect(streetActive(0, 242, true)).toBe(false)
  })
  test('it ticks while on, clears once when it leaves, and does nothing at all while off', () => {
    const t = new StreetTick()
    expect([false, false, true, true, false, false, true].map((a) => t.next(a))).toEqual(['idle', 'idle', 'draw', 'draw', 'clear', 'idle', 'draw'])
  })
})
