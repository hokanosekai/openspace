import { describe, expect, test } from 'bun:test'

import { sv } from './fixtures'
import { ISLAND_ORIGINS, islandOnFloor, LIFT_POS, walkableOn } from './layout'
import { MOVER_DWELL_MS, route, Scene, standOf } from './scene'
import { ISLAND_SIZE } from '../shared/wire'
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
const floor1 = (opts: ConstructorParameters<typeof Scene>[0] = {}, floor = 1): { sc: Scene; m: Map<number, SessionView> } => {
  const m = new Map<number, SessionView>()
  const sc = new Scene(opts)
  sc.setView(floor)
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
    run(sc, m, 700) // the doors open first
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
    expect(t).toBeGreaterThan(1500)
    expect(t).toBeLessThan(4500)
    expect(MOVER_DWELL_MS).toBeGreaterThan(0)
  })
  for (const floor of [0, 1]) {
    ISLAND_ORIGINS.forEach((_, k) => {
      if (!islandOnFloor(floor, k)) return
      test(`floor ${floor} island ${k}: both tables are set within 4.8 s and the session is held until then`, () => {
        const { sc, m } = floor1({}, floor)
        m.set(1, sv(1, k * ISLAND_SIZE, { repo: 'r', floor }))
        sc.sync(m.values())
        let t = 0
        while (!(sc.tableState(floor, k, 0, false) === 'set' && sc.tableState(floor, k, 1, false) === 'set') && t < 20_000) {
          run(sc, m, 100)
          t += 100
          if (!(sc.tableState(floor, k, 0, false) === 'set' && sc.tableState(floor, k, 1, false) === 'set')) expect(sc.held(1)).toBe(true)
        }
        expect(t).toBeLessThanOrEqual(4800)
        until(sc, m, () => !sc.held(1))
      })
    })
  }
  test('they stand in front of the table, on the side of the viewer', () => {
    const a = standOf(0, 0), b = standOf(0, 1)
    expect(b.gy - a.gy).toBeCloseTo(3)
    expect(a.gy).toBeGreaterThan(2 + 1)
  })
})

describe('movers: where they stand', () => {
  for (const floor of [0, 1]) {
    ISLAND_ORIGINS.forEach((_, k) => {
      if (!islandOnFloor(floor, k)) return
      for (const t of [0, 1]) {
        test(`floor ${floor} island ${k} table ${t}: the stand is a floor cell and the way from the lift is a real path`, () => {
          const s = standOf(k, t, floor)
          expect(walkableOn(floor, Math.floor(s.gx), Math.floor(s.gy))).toBe(true)
          const r = route(LIFT_POS, s, floor)
          expect(r.length).toBeGreaterThan(1)
          for (const q of r.slice(0, -1)) expect(walkableOn(floor, Math.floor(q.gx), Math.floor(q.gy))).toBe(true)
        })
      }
    })
  }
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

describe('movers: the rug', () => {
  const frame = (sc: Scene): Uint8ClampedArray => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p)
    drawFrame(p, sc, new Map(), now, new Map(), { floor: 1 })
    return p.data
  }
  const differs = (a: Uint8ClampedArray, b: Uint8ClampedArray): boolean => a.some((v, i) => v !== b[i])
  test('the rug stays while the last tables are carried away, and is not there while they are carried in', () => {
    const sc = new Scene()
    sc.setView(1)
    // the rug remembers the colour of the last repo that sat there: the departure draws it with nobody on the island
    const seed = new Painter(CANVAS_W, CANVAS_H)
    drawFrame(seed, sc, new Map([[1, sv(1, 0, { repo: 'rug-repo', floor: 1 })]]), now, new Map(), { floor: 1 })
    const bare = frame(sc)
    for (const t of [0, 1]) sc.keepTable(1, 0, t, 'out')
    expect(differs(frame(sc), bare)).toBe(true)
    const withRug = frame(sc)
    for (const t of [0, 1]) sc.keepTable(1, 0, t, 'absent')
    expect(differs(frame(sc), withRug)).toBe(true)
    expect(differs(frame(sc), bare)).toBe(false)
    for (const t of [0, 1]) sc.keepTable(1, 0, t, 'in')
    expect(differs(frame(sc), bare)).toBe(false)
  })
})

describe('movers: bookkeeping and the end of a build', () => {
  test('a session that leaves while it waits for its table is forgotten by the scene', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    run(sc, m, 500)
    expect(sc.held(1)).toBe(true)
    expect((sc as unknown as { moverHeld: Set<number> }).moverHeld.has(1)).toBe(true)
    leave(sc, m, 1)
    run(sc, m, 100)
    expect((sc as unknown as { moverHeld: Set<number> }).moverHeld.size).toBe(0)
    expect(sc.held(1)).toBe(false)
  })
  test('the end of a build with nobody on the floor: the first island does not pop, the movers carry it away', () => {
    const { sc, m } = floor1()
    sc.build(1, now + 4000)
    run(sc, m, 3900)
    expect(tab(sc, 0, 0, false)).toBe('set')
    let seen: string[] = []
    for (let t = 0; t < 30_000 && sc.tableState(1, 0, 0, false) !== 'absent'; t += 100) {
      run(sc, m, 100)
      seen = [...seen, tab(sc, 0, 0, false)]
    }
    expect(seen[0]).toBe('set')
    expect(seen).toContain('out')
    expect(sc.tableState(1, 0, 0, false)).toBe('absent')
  })
  test('the end of a build with a session on the first island: nothing is carried', () => {
    const { sc, m } = floor1()
    sc.build(1, now + 4000)
    join(sc, m, 1, 0)
    run(sc, m, 4600)
    expect(sc.movers.length).toBe(0)
    expect(tab(sc, 0, 0, true)).toBe('set')
    expect(sc.held(1)).toBe(false)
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

describe('movers: two tables of an island', () => {
  test('the two movers never walk on the same spot: the second one leaves the lift a moment after the first', () => {
    const { sc, m } = floor1()
    m.set(1, sv(1, ISLAND_SIZE, { repo: 'r', floor: 1 }))
    sc.sync(m.values())
    run(sc, m, 100)
    let apart = 0
    for (let t = 0; t < 4000 && sc.movers.length === 2; t += 100) {
      const [a, b] = sc.movers as [typeof sc.movers[0], typeof sc.movers[0]]
      if (Math.hypot(a.pos.gx - b.pos.gx, a.pos.gy - b.pos.gy) > 0.5) apart++
      run(sc, m, 100)
    }
    expect(apart).toBeGreaterThan(20)
  })
})
