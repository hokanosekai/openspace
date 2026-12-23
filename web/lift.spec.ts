// The doors of the lift in the scene and in the drawing (doors.spec.ts has the doors alone).
import { describe, expect, test } from 'bun:test'

import type { SessionView } from '../shared/wire'
import { DOORS_KEEP_MS, DOORS_MS } from './doors'
import { sv } from './fixtures'
import { CANVAS_H, CANVAS_W, DESKS, LIFT_IN, LIFT_POS, seatSpots } from './layout'
import { at } from './proj'
import { route, Scene } from './scene'
import { SPOTS } from './spots'
import { drawFrame, drawRoom, Painter } from './sprites'

let now = 50_000
const world = (...list: SessionView[]) => {
  const m = new Map(list.map((s) => [s.id, s]))
  const sc = new Scene({ plan: () => new Map() })
  sc.setView(1)
  sc.sync(m.values(), true)
  const run = (ms: number, each: () => void = () => {}): void => {
    for (let t = 0; t < ms; t += 100) {
      now += 100
      sc.tick(m, now, now)
      sc.step(100)
      each()
    }
  }
  const put = (s: SessionView): void => { m.set(s.id, s); sc.sync(m.values()) }
  const drop = (id: number): void => { m.delete(id); sc.sync(m.values()) }
  return { sc, m, run, put, drop }
}
// Desk 0 is taken, so nobody carries a table for the others of its island.
const on1 = (id: number, seat: number, over: Partial<SessionView> = {}) => sv(id, seat, { floor: 1, repo: 'r', status: 'working', ...over })
const agent = { id: 'a', type: 'x', desc: '', startedAt: 0 }

describe('arriving', () => {
  test('waits in the cabin while the doors open, then walks to its desk', () => {
    const { sc, run, put } = world(on1(1, 0))
    put(on1(2, 1))
    const a = sc.actors.get(2)!
    run(DOORS_MS - 100, () => expect(a.pos).toEqual(LIFT_IN))
    expect(sc.doors.open).toBeLessThan(1)
    run(100)
    expect(sc.doors.open).toBe(1)
    run(500)
    expect(a.pos.gx).toBeGreaterThan(0)
    run(12_000)
    expect(a.pos).toEqual(seatSpots(1).stand)
    expect(sc.doors.open).toBe(0)
  })
  test('a second one right behind finds them open and does not wait', () => {
    const { sc, run, put } = world(on1(1, 0))
    put(on1(2, 1))
    run(600)
    put(on1(3, 2))
    run(100)
    expect(sc.doors.open).toBe(1)
    expect(sc.actors.get(3)!.pos.gx).toBeGreaterThan(LIFT_IN.gx)
  })
  test('on a floor that is not shown the doors do not move', () => {
    const { sc, run, put } = world(on1(1, 0))
    put(sv(9, 0, { floor: 2, repo: 'z' }))
    run(1000, () => expect(sc.doors.open).toBe(0))
    expect(sc.actors.get(9)!.pos.gx).toBeGreaterThan(0)
  })
})

describe('leaving', () => {
  test('the doors open before it gets there, it goes in, they close behind it', () => {
    const { sc, run, drop } = world(on1(1, 0), on1(2, 1))
    drop(2)
    let crossed = false
    for (let i = 0; i < 200 && sc.actors.has(2); i++) {
      run(100)
      const a = sc.actors.get(2)
      if (!a || a.pos.gx >= 0) continue
      crossed = true
      expect(sc.doors.open).toBe(1)
    }
    expect(crossed).toBe(true)
    expect(sc.actors.has(2)).toBe(false)
    run(DOORS_KEEP_MS + DOORS_MS + 200)
    expect(sc.doors.open).toBe(0)
  })
  test('a session that comes back while it is in the doorway turns round', () => {
    const { sc, run, put, drop } = world(on1(1, 0), on1(2, 1))
    drop(2)
    for (let i = 0; i < 200 && sc.actors.get(2)!.pos.gx >= 0; i++) run(100)
    put(on1(2, 1))
    run(12_000)
    expect(sc.actors.get(2)!.pos).toEqual(seatSpots(1).stand)
  })
  test('subagents that leave with their session keep them open until the last is in', () => {
    const { sc, run, drop } = world(on1(1, 0), on1(2, 1, { agents: [agent], tool: 'Bash' }))
    run(500)
    expect(sc.helpers.size).toBe(1)
    drop(2)
    run(20_000, () => { for (const h of sc.helpers.values()) if (h.pos.gx < 0) expect(sc.doors.open).toBe(1) })
    expect(sc.helpers.size).toBe(0)
  })
})

test('a way between two places never comes near enough to open the doors', () => {
  const places = [...SPOTS.map((s) => s.at), ...DESKS.flatMap((_, i) => [seatSpots(i).stand, ...seatSpots(i).agents])]
  let closest = Infinity
  for (const floor of [0, 1]) for (const a of places) for (const b of places) {
    let from = a
    for (const to of route(a, b, floor)) {
      const n = Math.ceil(Math.hypot(to.gx - from.gx, to.gy - from.gy) / 0.25)
      for (let i = 0; i <= n; i++) closest = Math.min(closest, Math.hypot(from.gx + ((to.gx - from.gx) * i) / (n || 1) - LIFT_POS.gx, from.gy + ((to.gy - from.gy) * i) / (n || 1) - LIFT_POS.gy))
      from = to
    }
  }
  expect(closest).toBeGreaterThan(1)
})

test('a snapshot and a change of floor play nothing', () => {
  const { sc, m, run, put } = world(on1(1, 0))
  put(on1(2, 1))
  run(300)
  expect(sc.doors.open).toBe(1)
  sc.setView(2)
  expect(sc.doors.open).toBe(0)
  sc.setView(1)
  expect(sc.doors.open).toBe(0)
  m.set(3, on1(3, 2))
  sc.sync(m.values(), true)
  run(500, () => expect(sc.doors.open).toBe(0))
})

describe('drawing', () => {
  const room = new Painter(CANVAS_W, CANVAS_H)
  drawRoom(room)
  const shot = (sc: Scene, m: Map<number, SessionView>) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    p.data.set(room.data)
    return { p, hits: drawFrame(p, sc, m, 1000, new Map(), { floor: 1 }) }
  }
  // a pixel in the doorway, at this height, this far from its middle (in cells)
  const pixel = (p: Painter, z: number, dy = 0): string => {
    const [x, y] = at(0, 13.5 + dy, z)
    return [...p.data.slice((Math.round(y) * CANVAS_W + Math.round(x)) * 4, (Math.round(y) * CANVAS_W + Math.round(x)) * 4 + 3)].join()
  }
  const differs = (a: Painter, b: Painter): [number, number][] => {
    const out: [number, number][] = []
    for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) out.push([(i / 4) % CANVAS_W, Math.floor(i / 4 / CANVAS_W)])
    return out
  }
  test('shut doors are the painted ones, open ones show the cabin', () => {
    const { sc, m } = world(on1(1, 0))
    const shut = shot(sc, m).p
    expect(pixel(shut, 20, -0.3)).toBe(pixel(room, 20, -0.3))
    sc.doors.reset(true)
    expect(pixel(shot(sc, m).p, 20, -0.3)).not.toBe(pixel(room, 20, -0.3))
  })
  test('somebody in the cabin is cut by the doorway, has no tag to click, and is not seen behind shut doors', () => {
    const { sc, m, put } = world(on1(1, 0))
    put(on1(2, 1))
    const without = (open: boolean): Painter => {
      sc.doors.reset(open)
      const a = sc.actors.get(2)!
      sc.actors.delete(2)
      const { p } = shot(sc, m)
      sc.actors.set(2, a)
      return p
    }
    for (const open of [false, true]) {
      const bare = without(open)
      const { p, hits } = shot(sc, m)
      expect(hits.some((h) => h.id === 2)).toBe(false)
      const d = differs(p, bare)
      expect(d.length > 0).toBe(open)
      const [x0] = at(0, 14.15), [x1] = at(0, 12.85)
      for (const [x, y] of d) {
        expect(x).toBeGreaterThanOrEqual(Math.floor(x0))
        expect(x).toBeLessThanOrEqual(Math.ceil(x1))
        expect(y).toBeLessThanOrEqual(Math.ceil(at(0, 14.15)[1]))
      }
      expect(p.clip).toBeNull()
    }
  })
})
