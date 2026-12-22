import { describe, expect, test } from 'bun:test'

import { BUILD_MS } from './births'
import { building, clipWalls, constructionItems, DROP_GAP_MS, DROP_H, DROP_MS, DROP_START_MS, GROUPS, LEAVE_MS, PRE_MS, RISE_END_MS, stepAt, wallHeight, workerItems } from './construction'
import { sv } from './fixtures'
import { CANVAS_H, CANVAS_W, WALL } from './layout'
import { Scene } from './scene'
import { drawFrame, drawRoom, Painter } from './sprites'

const opaque = (p: Painter): number => { let n = 0; for (let i = 3; i < p.data.length; i += 4) if ((p.data[i] as number) > 0) n++; return n }
const same = (a: Painter, b: Painter): boolean => a.data.every((v, i) => v === b.data[i])

describe('steps of a construction', () => {
  test('the slab is bare at first, the walls rise, are full when the furniture starts to land', () => {
    expect(stepAt(0).rise).toBe(0)
    expect(stepAt(PRE_MS).rise).toBe(0)
    expect(stepAt((PRE_MS + RISE_END_MS) / 2).rise).toBeGreaterThan(0.3)
    expect(stepAt((PRE_MS + RISE_END_MS) / 2).rise).toBeLessThan(0.7)
    expect(stepAt(RISE_END_MS).rise).toBe(1)
    expect(stepAt(DROP_START_MS).rise).toBe(1)
    let prev = 0
    for (let a = 0; a <= RISE_END_MS; a += 50) { const r = stepAt(a).rise; expect(r).toBeGreaterThanOrEqual(prev); prev = r }
  })
  test('the pieces land one after the other: not there, falling from DROP_H, in place', () => {
    expect(stepAt(DROP_START_MS - 1).drops).toEqual([null, null, null])
    expect(stepAt(DROP_START_MS).drops[0]).toBe(DROP_H)
    expect(stepAt(DROP_START_MS).drops[1]).toBeNull()
    const mid = stepAt(DROP_START_MS + DROP_MS / 2).drops[0] as number
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(DROP_H)
    expect(stepAt(DROP_START_MS + DROP_MS).drops[0]).toBe(0)
    expect(stepAt(DROP_START_MS + DROP_GAP_MS).drops[1]).toBe(DROP_H)
    expect(stepAt(DROP_START_MS + (GROUPS - 1) * DROP_GAP_MS + DROP_MS).drops).toEqual([0, 0, 0])
  })
  test('everything is down before the scaffold goes, and the workers are gone at the end', () => {
    expect(DROP_START_MS + (GROUPS - 1) * DROP_GAP_MS + DROP_MS).toBeLessThanOrEqual(LEAVE_MS)
    expect(stepAt(LEAVE_MS - 1).leave).toBe(0)
    expect(stepAt(BUILD_MS).leave).toBe(1)
  })
  test('the construction lasts BUILD_MS', () => {
    expect(building(0)).toBe(true)
    expect(building(BUILD_MS - 1)).toBe(true)
    expect(building(BUILD_MS)).toBe(false)
    expect(building(-1)).toBe(false)
  })
})

describe('walls rising', () => {
  const room = (): Painter => { const p = new Painter(CANVAS_W, CANVAS_H); drawRoom(p); return p }
  test('full walls are left alone, a low wall keeps only a foundation and the floor', () => {
    const full = room()
    clipWalls(full, 1)
    expect(same(full, room())).toBe(true)
    const low = room(), half = room()
    clipWalls(low, 0)
    clipWalls(half, 0.5)
    expect(opaque(low)).toBeLessThan(opaque(half))
    expect(opaque(half)).toBeLessThan(opaque(full))
    expect(wallHeight(0)).toBe(3)
    expect(wallHeight(1)).toBe(WALL)
  })
  test('the floor is never cut: the pixels under the foot of the walls are the room\'s', () => {
    const low = room(), full = room()
    clipWalls(low, 0)
    const y = CANVAS_H - 40
    for (let x = 150; x < 260; x++) expect(low.data[(y * CANVAS_W + x) * 4 + 3]).toBe(full.data[(y * CANVAS_W + x) * 4 + 3])
  })
})

describe('the floor being built', () => {
  const sc = (): { s: Scene; m: Map<number, ReturnType<typeof sv>> } => {
    const m = new Map([[1, sv(1, 0, { repo: 'new', floor: 1 })]])
    const s = new Scene()
    s.sync(m.values(), true)
    for (const t of [0, 1]) s.keepTable(1, 0, t, 'set')
    return { s, m }
  }
  const frame = (build?: number): Painter => {
    const { s, m } = sc()
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p)
    drawFrame(p, s, m, 0, new Map(), { floor: 1, ...(build === undefined ? {} : { build }) })
    return p
  }
  test('a floor in construction does not look like the floor, and the end of it does', () => {
    expect(same(frame(0), frame())).toBe(false)
    expect(same(frame(1500), frame())).toBe(false)
    expect(same(frame(3400), frame())).toBe(false)
    expect(same(frame(BUILD_MS - 1), frame())).toBe(false) // the last workers are still at the lift
  })
  test('the scaffold and the workers are drawn while the floor is built, and gone at the end', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    expect(constructionItems(p, 100).length).toBeGreaterThanOrEqual(3)
    expect(constructionItems(p, BUILD_MS).length).toBe(0)
    expect(workerItems(p, 100, 0).length).toBe(3) // two workers and a plank
  })
  test('the workers move: another time, another picture', () => {
    expect(same(frame(300), frame(900))).toBe(false)
  })
  test('furniture falls: halfway down it is not where it lands', () => {
    expect(same(frame(DROP_START_MS + 100), frame(DROP_START_MS + DROP_MS))).toBe(false)
  })
})

describe('a floor being built in the scene', () => {
  const setup = () => {
    const m = new Map([[1, sv(1, 0, { repo: 'new', floor: 1 }), ], [2, sv(2, 4, { repo: 'new', floor: 1 })]])
    const s = new Scene()
    s.sync(m.values(), true)
    s.setView(1)
    return { s, m }
  }
  test('the sessions of the shown floor wait in the lift until the end, then come out', () => {
    const { s, m } = setup()
    s.build(1, 4000)
    s.tick(m, 0, 100)
    expect(s.held(1)).toBe(true)
    expect(s.held(2)).toBe(true)
    s.tick(m, 0, 3900)
    expect(s.held(1)).toBe(true)
    s.tick(m, 0, 4000)
    expect(s.held(1)).toBe(false)
    expect(s.held(2)).toBe(false)
    expect(s.actors.get(1)!.path.length).toBeGreaterThan(0)
  })
  test('the first island is kept set while it is built, then follows the data', () => {
    const { s, m } = setup()
    s.build(1, 4000)
    s.tick(m, 0, 100)
    expect(s.tableState(1, 0, 0, false)).toBe('set')
    expect(s.tableState(1, 0, 1, false)).toBe('set')
    s.tick(m, 0, 4000)
    expect(s.tableState(1, 0, 0, false)).toBe('absent')
  })
  test('a floor that is not shown holds nobody, and showing another floor ends the holds', () => {
    const { s, m } = setup()
    s.setView(0)
    s.build(1, 4000)
    s.tick(m, 0, 100)
    expect(s.held(1)).toBe(false)
    s.setView(1)
    s.tick(m, 0, 200)
    expect(s.held(1)).toBe(true)
    s.setView(0)
    expect(s.held(1)).toBe(false)
  })
  test('a hold from a construction never outlasts the guard, whatever the end asked', () => {
    const { s, m } = setup()
    s.build(1, 1_000_000)
    s.tick(m, 0, 100)
    s.tick(m, 0, 5200)
    expect(s.held(1)).toBe(false)
  })
})
