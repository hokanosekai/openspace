import { describe, expect, test } from 'bun:test'

import { HALF } from './ground'
import { streetAt, STREETS, type StreetState } from './life'
import { CAR_LEN, CAR_WID } from './props'
import { AMBER, JUNCTIONS, signalAt, type Axis } from './signals'

const STEP = 250 // ms between two looks at the street
const T0 = 1_700_000_000_000
// the hour of the page goes on with the clock, as in the browser
const at = (t: number, hour: number, warm?: number): StreetState => streetAt(t, hour * 60 + (Math.floor(t / 60_000) - Math.floor(T0 / 60_000)), false, warm)
const other = (a: Axis): Axis => (a === 'x' ? 'y' : 'x')

// Every look at the street over a stretch of time, checked against the one before. What breaks a rule is listed, with what was met.
function watch(hour: number, minutes: number) {
  const bad: string[] = []
  const met = { queued: 0, waiting: 0, crossed: 0, walked: 0, longestCar: 0, longestWalk: 0 }
  const flag = (rule: string, t: number, what: string): void => { if (bad.length < 8) bad.push(`${rule} at +${(t - T0) / 1000}s: ${what}`) }
  let before = new Map<string, number>()
  const since = new Map<string, number>()
  for (let t = T0; t <= T0 + minutes * 60_000; t += STEP) {
    const st = at(t, hour), now = new Map<string, number>()
    const colour = JUNCTIONS.map((_, j) => ({ x: signalAt(j, 'x', t), y: signalAt(j, 'y', t) }))
    const boxes: { id: string; x0: number; x1: number; y0: number; y1: number }[] = []
    for (const m of [...st.cars, ...st.people]) {
      const car = 'color' in m, axis = STREETS[m.street]!.axis, s = (axis === 'x' ? m.gx : m.gy) * m.dir
      now.set(m.id, s)
      if (!since.has(m.id)) since.set(m.id, t)
      const age = (t - since.get(m.id)!) / 1000
      if (car) met.longestCar = Math.max(met.longestCar, age)
      else met.longestWalk = Math.max(met.longestWalk, age)
      const was = before.get(m.id)
      if (was !== undefined) {
        const moved = s - was
        if (moved < -1e-6) flag('goes back', t, m.id)
        if (moved > (car ? 4.6 : 1.6) * (STEP / 1000) + 1e-6) flag('jumps', t, `${m.id} ${moved}`)
      }
      const lx = car ? (axis === 'x' ? CAR_LEN : CAR_WID) : 0, ly = car ? (axis === 'x' ? CAR_WID : CAR_LEN) : 0
      boxes.push({ id: m.id, x0: m.gx - lx / 2, x1: m.gx + lx / 2, y0: m.gy - ly / 2, y1: m.gy + ly / 2 })
      JUNCTIONS.forEach((j, n) => {
        const onThis = axis === 'x' ? j.y === STREETS[m.street]!.at : j.x === STREETS[m.street]!.at
        if (!onThis) return
        const c = (axis === 'x' ? j.x : j.y) * m.dir
        if (!car) {
          if (Math.abs(s - c) < HALF) {
            met.walked++
            if (colour[n]![other(axis)] !== 'red') flag('walks before the cars', t, m.id)
          }
          return
        }
        // on a crossing of its road or in the intersection: the other way has to be red, and the walkers of that way are on those crossings
        if (s + CAR_LEN / 2 > c - (HALF + 1.85) && s - CAR_LEN / 2 < c + (HALF + 1.85) && colour[n]![other(axis)] !== 'red') flag('in the way of the other', t, m.id)
        // and it only went over the stop line at green, or just as the amber came
        const line = c - (HALF + 1.85)
        if (was !== undefined && was + CAR_LEN / 2 < line && s + CAR_LEN / 2 >= line) {
          met.crossed++
          const late = signalAt(n, axis, t) === 'red' || (signalAt(n, axis, t) === 'amber' && signalAt(n, axis, t - (AMBER - 0.4) * 1000) !== 'green')
          if (late) flag('runs the light', t, m.id)
        }
        if (was !== undefined && s - was < 1e-9 && s < c && colour[n]![axis] === 'red') met.queued++
      })
    }
    for (const w of st.people) if (w.waiting) met.waiting++
    const cars = st.cars.length
    for (let i = 0; i < boxes.length; i++) for (let k = 0; k < i; k++) {
      if (i >= cars) continue // two walkers may pass each other
      const a = boxes[i]!, b = boxes[k]!
      if (a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.y0 < b.y1 - 1e-6 && b.y0 < a.y1 - 1e-6) flag('two cars in one place', t, `${a.id} ${b.id}`)
    }
    for (const w of boxes.slice(cars)) for (const c of boxes.slice(0, cars)) if (w.x0 > c.x0 && w.x0 < c.x1 && w.y0 > c.y0 && w.y0 < c.y1) flag('a car over a walker', t, `${c.id} ${w.id}`)
    before = now
  }
  return { bad, met }
}

describe('traffic', () => {
  test('at the morning rush the cars obey the lights and each other, and the walkers cross on their turn', () => {
    const { bad, met } = watch(8, 30)
    expect(bad).toEqual([])
    for (const n of [met.queued, met.waiting, met.crossed, met.walked]) expect(n).toBeGreaterThan(100)
    // nobody is held for ever: a lane takes its length plus two waits at most
    expect(met.longestCar).toBeLessThan(180 / 3.4 + 70)
    expect(met.longestWalk).toBeLessThan(180 / 0.8 + 70)
  }, 60_000)
  test('the same by day, over another stretch', () => {
    expect(watch(17, 12).bad).toEqual([])
  }, 60_000)
  test('a street is the same however far back one starts to follow it: a page just loaded shows what one open for hours does', () => {
    let differ = 0
    for (const hour of [8, 17]) {
      for (let i = 0; i < 150; i++) {
        const t = T0 + i * 23_317
        if (JSON.stringify(at(t, hour)) !== JSON.stringify(at(t, hour, 300))) differ++
      }
    }
    expect(differ).toBe(0)
  }, 60_000)
  test('the state at a time is the same after thousands of ticks', () => {
    const cold = JSON.stringify(at(T0 + 400_000, 8))
    for (let i = 0; i < 2000; i++) at(T0 + i * 100, 8)
    expect(JSON.stringify(at(T0 + 400_000, 8))).toBe(cold)
  }, 60_000)
  test('cars queue one behind the other at a red light, and waiting walkers are not all on one spot', () => {
    let longest = 0, spread = 0, seen = 0, crowded = 0
    for (let i = 0; i < 1200; i++) {
      const st = at(T0 + i * 1000, 8)
      const lanes = new Map<string, number[]>()
      for (const c of st.cars) {
        const axis = STREETS[c.street]!.axis, key = `${c.street} ${c.dir}`
        lanes.set(key, [...(lanes.get(key) ?? []), (axis === 'x' ? c.gx : c.gy) * c.dir])
      }
      for (const list of lanes.values()) {
        list.sort((a, b) => a - b)
        let run = 1
        for (let k = 1; k < list.length; k++) {
          run = list[k]! - list[k - 1]! < CAR_LEN + 1.2 ? run + 1 : 1
          longest = Math.max(longest, run)
        }
      }
      const spots = new Set(st.people.filter((w) => w.waiting).map((w) => `${w.gx.toFixed(2)} ${w.gy.toFixed(2)}`))
      spread = Math.max(spread, spots.size)
      const still = st.people.filter((w) => w.waiting)
      for (const w of still) {
        seen++
        if (still.some((o) => o !== w && Math.hypot(o.gx - w.gx, o.gy - w.gy) < 0.45)) crowded++
      }
    }
    expect(longest).toBeGreaterThanOrEqual(3)
    expect(spread).toBeGreaterThanOrEqual(4)
    expect(crowded / seen).toBeLessThan(0.15) // two who wait seldom stand in each other
  }, 60_000)
})
