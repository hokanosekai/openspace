import { describe, expect, test } from 'bun:test'

import { lightAt } from './daycycle'
import { EDGES, laneLength } from './facade'
import { CANVAS_H, CANVAS_W } from './layout'
import { CAR_D, CAR_SLOT_MS, carRate, drawLife, PEOPLE_SLOT_MS, peopleRate, reachSlots, streetActive, StreetTick, streetAt, WALK_D } from './street'
import { Painter } from './sprites'

const T0 = 1_700_000_000_000
const DAY = 13 * 60
const NIGHT = 3 * 60
const opaque = (p: Painter): number => { let n = 0; for (let i = 3; i < p.data.length; i += 4) if ((p.data[i] as number) > 0) n++; return n }
const same = (a: Painter, b: Painter): boolean => a.data.every((v, i) => v === b.data[i])
// how many are on the street, summed over `n` instants spread over the time
const crowd = (minutes: number, rainy = false, n = 120): { people: number; cars: number } => {
  let people = 0, cars = 0
  for (let i = 0; i < n; i++) {
    const st = streetAt(T0 + i * 7_300, minutes, rainy)
    people += st.people.length
    cars += st.cars.length
  }
  return { people, cars }
}
const life = (t: number, minutes = DAY, weather: 'clear' | 'rain' | 'storm' | 'cloudy' = 'clear'): Painter => {
  const p = new Painter(CANVAS_W + 120, 420)
  drawLife(p, { shown: 0, light: lightAt(minutes), ox: 60, t, minutes, weather })
  return p
}

describe('street life', () => {
  test('the same time gives the same passers-by and cars, and another time another street', () => {
    expect(streetAt(T0, DAY, false)).toEqual(streetAt(T0, DAY, false))
    expect(streetAt(T0, DAY, false)).not.toEqual(streetAt(T0 + 20_000, DAY, false))
    expect(same(life(T0), life(T0))).toBe(true)
    expect(same(life(T0), life(T0 + 20_000))).toBe(false)
  })
  test('people walk both ways, on their own line of the pavement, and cars drive both ways, in their own lane', () => {
    const seen = { people: new Set<number>(), cars: new Set<number>() }
    for (let i = 0; i < 200; i++) {
      const st = streetAt(T0 + i * 5_000, DAY, false)
      for (const w of st.people) {
        seen.people.add(w.dir)
        expect(w.d).toBe(WALK_D[w.dir === 1 ? 0 : 1])
        expect(w.s).toBeGreaterThanOrEqual(0)
        expect(w.s).toBeLessThanOrEqual(laneLength(w.d))
      }
      for (const c of st.cars) {
        seen.cars.add(c.dir)
        expect(c.d).toBe(CAR_D[c.dir === 1 ? 0 : 1])
        expect(c.s).toBeGreaterThanOrEqual(0)
        expect(c.s).toBeLessThanOrEqual(laneLength(c.d))
      }
    }
    expect([...seen.people].sort()).toEqual([-1, 1])
    expect([...seen.cars].sort()).toEqual([-1, 1])
  })
  test('the pavement and the road are where the lanes are', () => {
    for (const d of WALK_D) { expect(d).toBeGreaterThan(EDGES[0]); expect(d).toBeLessThan(EDGES[1]) }
    for (const d of CAR_D) { expect(d).toBeGreaterThan(EDGES[2]); expect(d).toBeLessThan(EDGES[3]) }
  })
  test('people walk at about a cell a second and cars are faster', () => {
    const a = streetAt(T0, DAY, false), b = streetAt(T0 + 1000, DAY, false)
    const speed = (before: { id: number; s: number }[], after: { id: number; s: number }[]): number[] => before.flatMap((x) => { const y = after.find((z) => z.id === x.id); return y ? [Math.abs(y.s - x.s)] : [] })
    const walk = speed(a.people, b.people)
    expect(walk.length).toBeGreaterThan(3)
    for (const v of walk) { expect(v).toBeGreaterThan(0.75); expect(v).toBeLessThan(1.6) }
    const drive = speed(a.cars, b.cars)
    for (const v of drive) expect(v).toBeGreaterThan(2.9)
  })
  test('there are more people by day than at night, and cars are rarer than people', () => {
    const day = crowd(DAY), night = crowd(NIGHT)
    expect(day.people).toBeGreaterThan(night.people * 8)
    expect(day.cars).toBeGreaterThan(night.cars * 4)
    expect(day.cars).toBeLessThan(day.people / 2)
    expect(night.people).toBeLessThan(60)
    expect(peopleRate(DAY)).toBeGreaterThan(0.7)
    expect(peopleRate(NIGHT)).toBeLessThan(0.05)
    for (const m of [0, 180, 420, 720, 1080, 1320]) expect(carRate(m)).toBeLessThan(peopleRate(m))
  })
  test('the rate follows the hour smoothly: no jump from a minute to the next', () => {
    for (let m = 0; m < 1440; m++) expect(Math.abs(peopleRate(m + 1) - peopleRate(m))).toBeLessThan(0.02)
    expect(peopleRate(1440)).toBeCloseTo(peopleRate(0))
  })
  test('umbrellas only in rain or storm', () => {
    const withUmb = (rainy: boolean): number => { let n = 0; for (let i = 0; i < 80; i++) for (const w of streetAt(T0 + i * 4_100, DAY, rainy).people) if (w.umbrella !== null) n++; return n }
    expect(withUmb(false)).toBe(0)
    expect(withUmb(true)).toBeGreaterThan(40)
    expect(opaque(life(T0, DAY, 'rain'))).toBeGreaterThan(opaque(life(T0, DAY, 'clear')))
    expect(same(life(T0, DAY, 'rain'), life(T0, DAY, 'storm'))).toBe(true)
    expect(same(life(T0, DAY, 'cloudy'), life(T0, DAY, 'clear'))).toBe(true)
  })
  test('nobody pops in: those who walk now were on their way before, and a newcomer starts at an end of the street', () => {
    for (let i = 0; i < 60; i++) {
      const t = T0 + i * 3_700
      const now = streetAt(t, DAY, false)
      const before = streetAt(t - 2_000, DAY, false)
      for (const w of now.people) {
        const was = before.people.find((x) => x.id === w.id)
        if (was) continue
        const L = laneLength(w.d)
        expect(w.dir === 1 ? w.s : L - w.s).toBeLessThan(1.6 * 2.2) // born in the last two seconds: still at the end it came from
      }
    }
  })
  test('a person is in the same place whenever you ask: a page that loads finds them where they are', () => {
    const a = streetAt(T0 + 10_000, DAY, false)
    const b = streetAt(T0 + 10_000, DAY, false)
    expect(a.people.map((w) => w.s)).toEqual(b.people.map((w) => w.s))
    expect(a.people.length).toBeGreaterThan(2)
    // many are mid-street the moment the page opens
    expect(a.people.filter((w) => w.s > 3 && w.s < laneLength(w.d) - 3).length).toBeGreaterThan(2)
  })
  test('the hour of the start is the hour of the page minus the age: the same walker keeps their rate as the minutes go by', () => {
    const t = T0 + 33_000
    const at1 = streetAt(t, DAY, false).people.map((w) => w.id)
    const at2 = streetAt(t + 60_000, DAY + 1, false).people.map((w) => w.id)
    // whoever is on the street a minute later and was born before `t` was already there
    const lastSlot = Math.floor(t / PEOPLE_SLOT_MS)
    for (const id of at2.filter((i) => i <= lastSlot)) expect(at1).toContain(id)
  })
  test('the slots are the ones of the real clock', () => {
    expect(PEOPLE_SLOT_MS).toBe(3000)
    expect(CAR_SLOT_MS).toBe(6000)
  })
  test('a car has headlights at night and none by day', () => {
    const count = (p: Painter, r: number, g: number, b: number): number => { let n = 0; for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === r && p.data[i + 1] === g && p.data[i + 2] === b && p.data[i + 3] === 255) n++; return n }
    let t = T0
    while (streetAt(t, 20 * 60, false).cars.length === 0) t += 1_000
    expect(count(life(t, 20 * 60), 0xff, 0x3b, 0x30) + count(life(t, 20 * 60), 0xff, 0xf3, 0xa0)).toBeGreaterThan(0)
    t = T0
    while (streetAt(t, DAY, false).cars.length === 0) t += 1_000
    expect(count(life(t, DAY), 0xff, 0xf3, 0xa0)).toBe(0)
  })
  test('the people and the cars of a state are what drawLife draws', () => {
    const p = new Painter(CANVAS_W + 120, 420)
    const n = drawLife(p, { shown: 0, light: lightAt(DAY), ox: 60, t: T0, minutes: DAY, weather: 'clear' })
    const st = streetAt(T0, DAY, false)
    expect(n).toBe(st.people.length + st.cars.length)
    expect(opaque(p)).toBeGreaterThan(0)
  })
  test('the painter offset is restored, and the street follows the shown floor down', () => {
    const p = new Painter(CANVAS_W + 120, 600)
    p.ox = 3
    drawLife(p, { shown: 1, light: lightAt(DAY), ox: 60, t: T0, minutes: DAY, weather: 'clear' })
    expect([p.ox, p.oy]).toEqual([3, 0])
    const top = (q: Painter): number => { for (let y = 0; y < q.h; y++) for (let x = 0; x < q.w; x++) if ((q.data[(y * q.w + x) * 4 + 3] as number) > 0) return y; return -1 }
    const a = new Painter(CANVAS_W + 120, 600), b = new Painter(CANVAS_W + 120, 600)
    drawLife(a, { shown: 0, light: lightAt(DAY), ox: 60, t: T0, minutes: DAY, weather: 'clear' })
    drawLife(b, { shown: 1, light: lightAt(DAY), ox: 60, t: T0, minutes: DAY, weather: 'clear' })
    expect(top(b) - top(a)).toBe(52)
  })
})

describe('street layer', () => {
  test('the layer is on while the street is on the page and motion is wanted', () => {
    expect(streetActive(0, CANVAS_H + 44, false)).toBe(true)
    expect(streetActive(1, CANVAS_H + 44, false)).toBe(true)
    expect(streetActive(4, CANVAS_H + 44, false)).toBe(false)
    expect(streetActive(0, CANVAS_H + 44, true)).toBe(false)
  })
  test('it ticks while on, clears once when it leaves, and does nothing at all while off', () => {
    const t = new StreetTick()
    expect(t.next(false)).toBe('idle')
    expect(t.next(false)).toBe('idle')
    expect(t.next(true)).toBe('draw')
    expect(t.next(true)).toBe('draw')
    expect(t.next(false)).toBe('clear')
    expect(t.next(false)).toBe('idle')
    expect(t.next(true)).toBe('draw')
  })
})

describe('reach', () => {
  test('the slots looked at cover the whole walk of the slowest walker on the longest lane', () => {
    for (const [slot, far, slowest] of [[PEOPLE_SLOT_MS, Math.max(...WALK_D), 0.8], [CAR_SLOT_MS, Math.max(...CAR_D), 3]] as const) {
      expect(reachSlots(far, slot) * (slot / 1000)).toBeGreaterThanOrEqual(laneLength(far) / slowest)
    }
  })
})
