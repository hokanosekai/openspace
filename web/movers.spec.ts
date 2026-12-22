import { describe, expect, test } from 'bun:test'

import { sv } from './fixtures'
import { LIFT_POS } from './layout'
import { MOVER_DWELL_MS, Scene, standOf } from './scene'
import { drawFrame, drawRoom, Painter } from './sprites'
import { CANVAS_H, CANVAS_W } from './layout'
import type { SessionView } from '../shared/wire'

let now = 10_000
const run = (sc: Scene, m: Map<number, SessionView>, ms: number): void => {
  for (let t = 0; t < ms; t += 100) {
    now += 100
    sc.tick(m, now, now)
    sc.step(100)
  }
}
const until = (sc: Scene, m: Map<number, SessionView>, cond: () => boolean, limit = 30_000): void => {
  for (let t = 0; t < limit && !cond(); t += 100) run(sc, m, 100)
  expect(cond()).toBe(true)
}
const tab = (sc: Scene, k: number, t: number, used: boolean, floor = 1): string => sc.tableState(floor, k, t, used)
// a floor 1 with nobody, shown, and loaded (a load is an instant sync)
const floor1 = (opts: ConstructorParameters<typeof Scene>[0] = {}): { sc: Scene; m: Map<number, SessionView> } => {
  const m = new Map<number, SessionView>()
  const sc = new Scene(opts)
  sc.setView(1)
  sc.sync(m.values(), true)
  run(sc, m, 200)
  return { sc, m }
}
const join = (sc: Scene, m: Map<number, SessionView>, id: number, seat: number): void => {
  m.set(id, sv(id, seat, { repo: 'r', floor: 1 }))
  sc.sync(m.values())
  run(sc, m, 100) // the next tick sees the change
}
const leave = (sc: Scene, m: Map<number, SessionView>, id: number): void => {
  m.delete(id)
  sc.sync(m.values())
  run(sc, m, 100)
}

describe('movers: arrival', () => {
  test('a session on an empty island of the shown floor: two movers come out of the lift with a table each, the session waits, then it sits at its desk', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    run(sc, m, 100)
    expect(sc.movers.length).toBe(2)
    expect(sc.movers.every((v) => v.kind === 'arrive' && v.carrying)).toBe(true)
    expect(sc.movers.map((v) => v.table).sort()).toEqual([0, 1])
    expect(tab(sc, 0, 0, true)).toBe('in')
    expect(sc.held(1)).toBe(true)
    run(sc, m, 500)
    for (const v of sc.movers) expect(Math.hypot(v.pos.gx - LIFT_POS.gx, v.pos.gy - LIFT_POS.gy)).toBeGreaterThan(0.5)
    until(sc, m, () => tab(sc, 0, 0, true) === 'set' && tab(sc, 0, 1, true) === 'set')
    until(sc, m, () => !sc.held(1))
    until(sc, m, () => sc.movers.length === 0)
    until(sc, m, () => sc.actors.get(1)!.path.length === 0 && sc.actors.get(1)!.pos.gx === sc.actors.get(1)!.home.gx)
    expect(tab(sc, 0, 0, true)).toBe('set')
  })
  test('the whole thing takes 3 to 4 seconds before the table is set, and a few more for the movers to be back in the lift', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    let t = 0
    while (sc.tableState(1, 0, 0, false) !== 'set' && t < 20_000) { run(sc, m, 100); t += 100 }
    expect(t).toBeGreaterThan(2000)
    expect(t).toBeLessThan(6000)
    expect(MOVER_DWELL_MS).toBeGreaterThan(0)
  })
  test('they stand in front of the table, on the side of the viewer', () => {
    const a = standOf(0, 0), b = standOf(0, 1)
    expect(b.gy - a.gy).toBeCloseTo(3)
    expect(a.gy).toBeGreaterThan(2 + 1)
  })
})

describe('movers: departure', () => {
  const settled = () => {
    const f = floor1()
    join(f.sc, f.m, 1, 0)
    until(f.sc, f.m, () => f.sc.movers.length === 0 && !f.sc.held(1))
    return f
  }
  test('the tables stay set until the movers pick them up, are carried, and are gone when the movers are in the lift', () => {
    const { sc, m } = settled()
    leave(sc, m, 1)
    run(sc, m, 100)
    expect(sc.movers.length).toBe(2)
    expect(sc.movers.every((v) => v.kind === 'depart' && !v.carrying)).toBe(true)
    expect(tab(sc, 0, 0, false)).toBe('set')
    until(sc, m, () => tab(sc, 0, 0, false) === 'out' && tab(sc, 0, 1, false) === 'out')
    expect(sc.movers.every((v) => v.carrying)).toBe(true)
    until(sc, m, () => sc.movers.length === 0)
    run(sc, m, 200)
    expect(tab(sc, 0, 0, false)).toBe('absent')
    expect(tab(sc, 0, 1, false)).toBe('absent')
  })
  test('an arrival while they walk to the table: they turn back, the tables stay set, the session is not held for long', () => {
    const { sc, m } = settled()
    leave(sc, m, 1)
    run(sc, m, 300)
    join(sc, m, 2, 1)
    run(sc, m, 100)
    expect(sc.movers.every((v) => v.kind === 'arrive' && !v.carrying)).toBe(true)
    until(sc, m, () => sc.movers.length === 0)
    expect(tab(sc, 0, 0, true)).toBe('set')
    expect(tab(sc, 0, 1, true)).toBe('set')
    until(sc, m, () => !sc.held(2))
  })
  test('an arrival while they carry the tables: they put them down again, and the session comes out when they have', () => {
    const { sc, m } = settled()
    leave(sc, m, 1)
    until(sc, m, () => tab(sc, 0, 0, false) === 'out')
    join(sc, m, 2, 1)
    run(sc, m, 100)
    expect(sc.held(2)).toBe(true)
    until(sc, m, () => tab(sc, 0, 0, true) === 'set' && tab(sc, 0, 1, true) === 'set')
    until(sc, m, () => !sc.held(2))
    until(sc, m, () => sc.movers.length === 0)
    expect(tab(sc, 0, 0, true)).toBe('set')
  })
  test('an arrival in progress that is left by its session finishes, then the movers come back for the table', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    run(sc, m, 800)
    leave(sc, m, 1)
    until(sc, m, () => sc.movers.length > 0 && sc.movers.every((v) => v.kind === 'depart'), 60_000)
    until(sc, m, () => sc.movers.length === 0, 60_000)
    expect(tab(sc, 0, 0, false)).toBe('absent')
  })
})

describe('movers: each island on its own', () => {
  test('island 0 empties while island 1 stays used: only island 0 is carried away', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    join(sc, m, 2, 4)
    until(sc, m, () => sc.movers.length === 0 && !sc.held(1) && !sc.held(2))
    leave(sc, m, 1)
    run(sc, m, 100)
    expect(sc.movers.every((v) => v.island === 0)).toBe(true)
    expect(tab(sc, 1, 0, true)).toBe('set')
    until(sc, m, () => sc.movers.length === 0)
    expect(tab(sc, 0, 0, false)).toBe('absent')
    expect(tab(sc, 1, 0, true)).toBe('set')
  })
  test('a session on a second island brings movers for that island only', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    until(sc, m, () => sc.movers.length === 0 && !sc.held(1))
    join(sc, m, 2, 4)
    run(sc, m, 100)
    expect(sc.movers.length).toBe(2)
    expect(sc.movers.every((v) => v.island === 1)).toBe(true)
    expect(sc.held(1)).toBe(false)
    expect(sc.held(2)).toBe(true)
  })
  test('a second session on an island that is set needs no mover', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    until(sc, m, () => sc.movers.length === 0 && !sc.held(1))
    join(sc, m, 2, 1)
    run(sc, m, 100)
    expect(sc.movers.length).toBe(0)
    expect(sc.held(2)).toBe(false)
  })
})

describe('movers: when nothing is played', () => {
  test('a load and a reconnect place the tables at once: no movers, no hold', () => {
    const m = new Map([[1, sv(1, 0, { repo: 'r', floor: 1 })]])
    const sc = new Scene()
    sc.setView(1)
    sc.sync(m.values(), true)
    run(sc, m, 300)
    expect(sc.movers.length).toBe(0)
    expect(sc.held(1)).toBe(false)
    expect(tab(sc, 0, 0, true)).toBe('set')
  })
  test('a floor that is not shown plays nothing: the tables follow the data', () => {
    const { sc, m } = floor1()
    sc.setView(0)
    join(sc, m, 1, 0)
    run(sc, m, 300)
    expect(sc.movers.length).toBe(0)
    expect(sc.held(1)).toBe(false)
  })
  test('reduced motion plays nothing', () => {
    const { sc, m } = floor1({ still: true })
    join(sc, m, 1, 0)
    run(sc, m, 300)
    expect(sc.movers.length).toBe(0)
    expect(sc.held(1)).toBe(false)
  })
  test('a floor change ends the scene at once: movers gone, nobody held, the tables as the data has them', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    run(sc, m, 500)
    expect(sc.movers.length).toBe(2)
    sc.setView(0)
    expect(sc.movers.length).toBe(0)
    expect(sc.held(1)).toBe(false)
    expect(tab(sc, 0, 0, true)).toBe('set')
    expect(tab(sc, 0, 0, false)).toBe('absent')
  })
  test('an instant sync drops every mover scene: no movers, nobody held, nothing stale after a reconnect', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    run(sc, m, 500)
    expect(sc.movers.length).toBe(2)
    expect(sc.held(1)).toBe(true)
    sc.sync(m.values(), true)
    expect(sc.movers.length).toBe(0)
    expect(sc.held(1)).toBe(false)
    run(sc, m, 300)
    expect(sc.movers.length).toBe(0)
    expect(sc.held(1)).toBe(false)
    expect(tab(sc, 0, 0, true)).toBe('set')
    // a later live arrival on another island works from a clean state
    join(sc, m, 2, 4)
    run(sc, m, 100)
    expect(sc.movers.length).toBe(2)
    expect(sc.movers.every((v) => v.island === 1)).toBe(true)
  })
  test('a floor under construction has no movers: the construction keeps its island', () => {
    const { sc, m } = floor1()
    sc.build(1, now + 4000)
    join(sc, m, 1, 0)
    run(sc, m, 500)
    expect(sc.movers.length).toBe(0)
  })
})

describe('movers: drawing', () => {
  test('movers are not sessions: they have no hit box', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    run(sc, m, 800)
    expect(sc.movers.length).toBe(2)
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p)
    const hits = drawFrame(p, sc, m, now, new Map(), { floor: 1 })
    expect(hits.every((h) => m.has(h.id))).toBe(true)
    const q = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(q)
    const bare = new Scene()
    drawFrame(q, bare, new Map(), now, new Map(), { floor: 1 })
    expect(p.data.some((v, i) => v !== q.data[i])).toBe(true)
  })
})
