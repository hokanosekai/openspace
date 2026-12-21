import { describe, expect, test } from 'bun:test'

import { HALL_SEATS, SEATS } from '../shared/wire'
import { facingOf } from './facing'
import { DESKS, HALL, LIFT_CELL, LOUNGE, RD, ROOM_ROW, RW, seatSpots, TABLES, walkable, walkableOn, type GridPt } from './layout'
import { bfs } from './path'
import { MEETING_SEATS, SPOTS, meetingSpot, placeGroups, type PlaceKind, type SpotKind } from './spots'

const cell = (p: GridPt) => `${Math.floor(p.gx)},${Math.floor(p.gy)}`
const ofKind = (k: SpotKind) => SPOTS.filter((s) => s.kind === k)

describe('spots', () => {
  test('three at the bookshelf, four at the windows, four at the whiteboard, five at the coffee machine', () => {
    expect(ofKind('read').length).toBe(3)
    expect(ofKind('web').length).toBe(4)
    expect(ofKind('plan').length).toBe(4)
    expect(ofKind('coffee').length).toBe(5)
  })
  test('the coffee machine is against the right wall, its own cells are not walkable', () => {
    for (const k of ofKind('coffee')) expect(k.flip).toBe(false)
    expect(walkable(14, 0)).toBe(false)
    expect(walkable(15, 0)).toBe(false)
    expect(walkable(9, 0)).toBe(true)
    expect(walkable(10, 0)).toBe(true)
  })
  test('every spot is inside the room, walkable and reachable from the lift', () => {
    for (const s of SPOTS) {
      expect(s.at.gx).toBeGreaterThan(0)
      expect(s.at.gx).toBeLessThan(RW)
      expect(s.at.gy).toBeGreaterThan(0)
      expect(s.at.gy).toBeLessThan(RD)
      const c = { x: Math.floor(s.at.gx), y: Math.floor(s.at.gy) }
      const walk = (x: number, y: number) => walkableOn(s.hall ? 0 : 1, x, y) // a hall spot is walked to on the hall map
      expect(walk(c.x, c.y)).toBe(true)
      expect(bfs(walk, LIFT_CELL, c)).not.toBeNull()
    }
  })
  test('a spot is never a desk cell, nor the cell of a seat stand or of a subagent spot, nor another spot', () => {
    const desksOf = (n: number) => new Set(DESKS.slice(0, n).flatMap((d) => [`${d.gx},${d.gy}`, `${d.gx + 1},${d.gy}`]))
    const stands = (n: number) => new Set(Array.from({ length: n }, (_, i) => cell(seatSpots(i).stand)))
    const agents = (n: number) => new Set(Array.from({ length: n }, (_, i) => seatSpots(i).agents.map(cell)).flat())
    const seen = new Set<string>()
    for (const s of SPOTS) {
      const c = cell(s.at)
      // a spot of the hall only has to keep clear of the seats the hall has (no third island there)
      const n = s.hall ? HALL_SEATS : SEATS
      expect(desksOf(n).has(c)).toBe(false)
      expect(stands(n).has(c)).toBe(false)
      expect(agents(n).has(c)).toBe(false)
      expect(seen.has(c)).toBe(false)
      seen.add(c)
    }
  })
  test('the bookshelf and the whiteboard are on the left wall, the windows on the right wall', () => {
    for (const s of ofKind('read')) expect(s.flip).toBe(true)
    for (const s of ofKind('plan')) expect(s.flip).toBe(true)
    for (const s of ofKind('web')) expect(s.flip).toBe(false)
  })
})

describe('subagent homes', () => {
  test('all 12 seats: every home is walkable and reachable from the lift', () => {
    for (let seat = 0; seat < SEATS; seat++) {
      for (const h of seatSpots(seat).agents) {
        const c = { x: Math.floor(h.gx), y: Math.floor(h.gy) }
        expect(walkable(c.x, c.y)).toBe(true)
        expect(bfs(walkable, LIFT_CELL, c)).not.toBeNull()
      }
    }
  })
})

describe('meeting spots', () => {
  test('six seats around each of the two tables, seat 0 at the head, the table index and seat index on the spot', () => {
    expect(ofKind('meeting').length).toBe(12)
    expect(MEETING_SEATS).toBe(6)
    for (let t = 0; t < 2; t++) {
      const seats = SPOTS.filter((s) => s.kind === 'meeting' && s.table === t).map((s) => s.seat)
      expect(seats).toEqual([0, 1, 2, 3, 4, 5])
    }
  })
  test('every seat is walkable, reachable from the lift, and never a table cell', () => {
    const tableCells = new Set(TABLES.flatMap((t) => [`${t.gx},${t.gy}`, `${t.gx + 1},${t.gy}`]))
    TABLES.forEach((_, table) => {
      for (let k = 0; k < MEETING_SEATS; k++) {
        const at = (SPOTS[meetingSpot(table, k)] as (typeof SPOTS)[number]).at
        expect(walkable(Math.floor(at.gx), Math.floor(at.gy))).toBe(true)
        expect(tableCells.has(cell(at))).toBe(false)
        expect(bfs(walkable, LIFT_CELL, { x: Math.floor(at.gx), y: Math.floor(at.gy) })).not.toBeNull()
      }
    })
  })
  test('the head sits at the west end, the others face the table', () => {
    const head = SPOTS[meetingSpot(0, 0)] as (typeof SPOTS)[number]
    const t = TABLES[0] as (typeof TABLES)[number]
    expect(head.at.gx).toBeLessThan(t.gx)
    expect(head.flip).toBe(false)
    const north = SPOTS[meetingSpot(0, 1)] as (typeof SPOTS)[number]
    expect(north.at.gy).toBeLessThan(t.gy)
    expect(north.flip).toBe(true)
    const south = SPOTS[meetingSpot(0, 3)] as (typeof SPOTS)[number]
    expect(south.at.gy).toBeGreaterThan(t.gy + 1)
    expect(south.back).toBe(true)
  })
})

describe('places of the idle life', () => {
  const sizes = (floor: number) => (['coffee', 'window', 'sofa', 'plant', 'chat', 'shelf', 'bar', 'pingpong', 'football', 'arcade'] as PlaceKind[]).map((k) => placeGroups(k, floor).map((g) => g.length))
  test('a repo floor has two coffee places, two window places, three sofa seats, two plants, two chat pairs and three shelf places', () => {
    expect(sizes(1)).toEqual([[1, 1], [1, 1], [1, 1, 1], [1, 1], [2, 2], [1, 1, 1], [], [], [], []])
  })
  test('the hall adds the two cells of the coffee bar, the two cells of each game table and the one of the arcade cabinet', () => {
    expect(sizes(0)).toEqual([[1, 1], [1, 1], [1, 1, 1], [1, 1], [2, 2], [1, 1, 1], [1, 1], [2], [2], [1]])
  })
  test('every place spot is a spot of the list, the same index in no two groups', () => {
    const seen = new Set<number>()
    for (const k of ['coffee', 'window', 'sofa', 'plant', 'chat', 'shelf', 'bar', 'pingpong', 'football', 'arcade'] as PlaceKind[]) {
      for (const g of placeGroups(k, 0)) for (const i of g) {
        expect(SPOTS[i]).toBeDefined()
        expect(seen.has(i)).toBe(false)
        seen.add(i)
      }
    }
  })
  test('the coffee and shelf places are the existing coffee and read spots', () => {
    for (const g of placeGroups('coffee', 1)) expect(SPOTS[g[0] as number]!.kind).toBe('coffee')
    for (const g of placeGroups('shelf', 1)) expect(SPOTS[g[0] as number]!.kind).toBe('read')
  })
  test('the window places are on the row against the back wall, in front of a window, and show their back', () => {
    const web = new Set(ofKind('web').map(cell))
    for (const g of placeGroups('window', 1)) {
      const s = SPOTS[g[0] as number]!
      expect(s.at.gy).toBeLessThan(1)
      expect(web.has(cell(s.at))).toBe(false)
      expect(facingOf({ pos: s.at, path: [], spot: g[0] as number }).back).toBe(true)
    }
    expect(SPOTS[placeGroups('window', 1)[0]![0] as number]!.at.gx).toBeGreaterThan(1.4)
    expect(SPOTS[placeGroups('window', 1)[0]![0] as number]!.at.gx).toBeLessThan(3.2)
    expect(SPOTS[placeGroups('window', 1)[1]![0] as number]!.at.gx).toBeGreaterThan(4.6)
    expect(SPOTS[placeGroups('window', 1)[1]![0] as number]!.at.gx).toBeLessThan(6.4)
  })
  test('the sofa seats are the cells in front of the sofa, facing the room', () => {
    const b = LOUNGE.sofa
    placeGroups('sofa', 1).forEach(([i], k) => {
      const s = SPOTS[i as number]!
      expect(Math.floor(s.at.gx)).toBe(b.gx + k)
      expect(Math.floor(s.at.gy)).toBe(b.gy + b.d)
      expect(facingOf({ pos: s.at, path: [], spot: i as number }).back).toBe(false)
    })
  })
  test('a plant place is the cell beside its plant, turned to it', () => {
    placeGroups('plant', 1).forEach(([i], k) => {
      const s = SPOTS[i as number]!
      const pl = LOUNGE.plants[k] as GridPt
      expect(Math.floor(s.at.gy)).toBe(pl.gy)
      expect(Math.abs(Math.floor(s.at.gx) - pl.gx)).toBe(1)
      expect(s.flip).toBe(Math.floor(s.at.gx) > pl.gx)
    })
  })
  test('the two cells of a chat are side by side and look at each other', () => {
    for (const [a, b] of placeGroups('chat', 1) as [number, number][]) {
      const l = SPOTS[a]!, r = SPOTS[b]!
      expect(Math.floor(l.at.gy)).toBe(Math.floor(r.at.gy))
      expect(Math.floor(r.at.gx) - Math.floor(l.at.gx)).toBe(1)
      expect([l.flip, r.flip]).toEqual([false, true])
      expect([l.back, r.back]).toEqual([false, false])
    }
  })
  test('the bar cells are beside the bar, the ping-pong players at the two ends of their table, the football players on its two long sides', () => {
    for (const [i] of placeGroups('bar', 0)) {
      const s = SPOTS[i as number]!
      expect(Math.floor(s.at.gx)).toBe(HALL.bar.gx - 1)
      expect(s.at.gy).toBeGreaterThanOrEqual(HALL.bar.gy)
      expect(s.at.gy).toBeLessThan(HALL.bar.gy + HALL.bar.d)
    }
    {
      const t = HALL.pingpong
      const [a, b] = placeGroups('pingpong', 0)[0] as [number, number]
      const w = SPOTS[a]!, e = SPOTS[b]!
      // 3 cells long, along x; one cell past each end: the players face each other along its length, never across its width
      expect([t.w, t.d]).toEqual([3, 1])
      for (const p of [w, e]) expect(Math.floor(p.at.gy)).toBe(t.gy)
      expect(Math.floor(w.at.gx)).toBe(t.gx - 1)
      expect(Math.floor(e.at.gx)).toBe(t.gx + t.w)
      expect([w.flip, w.back]).toEqual([false, false]) // the west player looks down-right, to the viewer
      expect([e.flip, e.back]).toEqual([true, true]) // the east one looks up-left: its back shows
    }
    {
      // table football is played at the handles of its rods, on the two long sides, one player per side, face to face
      const t = HALL.football
      expect(t.d).toBeGreaterThan(t.w) // long along y: its long sides are the west and east ones
      const [a, b] = placeGroups('football', 0)[0] as [number, number]
      const w = SPOTS[a]!, e = SPOTS[b]!
      expect(Math.floor(w.at.gx)).toBe(t.gx - 1)
      expect(Math.floor(e.at.gx)).toBe(t.gx + t.w)
      for (const p of [w, e]) {
        expect(Math.floor(p.at.gy)).toBeGreaterThanOrEqual(t.gy)
        expect(Math.floor(p.at.gy)).toBeLessThan(t.gy + t.d)
      }
      expect(Math.floor(w.at.gy)).toBe(Math.floor(e.at.gy))
      expect([w.flip, w.back, e.flip, e.back]).toEqual([false, false, true, true])
      // nobody plays behind the glass of a meeting room: the rooms start at ROOM_ROW, their glass hides what stands just north of it
      for (const p of [w, e]) expect(p.at.gy).toBeLessThan(ROOM_ROW - 2)
    }
  })
  test('the arcade place is the cell in front of the cabinet, on the side the screen shows, the player turned to it', () => {
    const [[i]] = placeGroups('arcade', 0) as [[number]]
    const s = SPOTS[i]!
    const b = HALL.arcade
    // the cabinet's back is to a wall, its screen into the room: the player is on the side of the screen, a cell from it
    const onX = b.gx === 0 // against the left wall: the screen is on its +x face
    expect(onX || b.gy === 0).toBe(true)
    expect(Math.floor(s.at.gx)).toBe(onX ? b.gx + b.w : b.gx)
    expect(Math.floor(s.at.gy)).toBe(onX ? b.gy : b.gy + b.d)
    // close to the cabinet, a little off the screen axis so the head does not hide the screen, and still in front of the cabinet's body
    const off = (b.gy + b.d / 2) - s.at.gy
    expect(off).toBeGreaterThan(0.1)
    expect(off).toBeLessThan(0.4)
    expect(s.at.gy).toBeGreaterThan(b.gy + 0.1)
    expect(s.at.gx - (b.gx + b.w)).toBeLessThan(0.5)
    expect([s.flip, s.back]).toEqual(onX ? [true, true] : [false, true]) // it looks at the cabinet, up-left or up-right: its back shows, the screen shows over its shoulder
    expect(s.hall).toBe(true)
  })
  test('every place of a repo floor is walkable and reachable, the hall places too', () => {
    for (const floor of [0, 1]) {
      for (const k of ['coffee', 'window', 'sofa', 'plant', 'chat', 'shelf', 'bar', 'pingpong', 'football', 'arcade'] as PlaceKind[]) {
        for (const g of placeGroups(k, floor)) for (const i of g) {
          const c = cell(SPOTS[i as number]!.at).split(',').map(Number) as [number, number]
          const walk = (x: number, y: number) => walkableOn(floor, x, y)
          expect(walk(c[0], c[1])).toBe(true)
          expect(bfs(walk, LIFT_CELL, { x: c[0], y: c[1] })).not.toBeNull()
        }
      }
    }
  })
})
