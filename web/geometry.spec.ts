import { describe, expect, test } from 'bun:test'

import { fitScale, toGrid, toScreen } from './iso'
import { CANVAS_H, CANVAS_W, DESKS, ISLAND_RECTS, ROOM_DOORS, ROOM_FLOORS, ROOM_ROW, ROOM_WALLS, RUGS, rugColor, rugRepos, seatSpots, walkable, walkableOn, RD, RW, LIFT_CELL, LIFT_POS, TABLES, LOUNGE, HALL, islandOnFloor, BAR_MACHINE } from './layout'
import { bfs } from './path'
import { MEETING_SEATS, SPOTS, meetingSpot } from './spots'
import { HALL_SEATS, ISLAND_SIZE, SEATS, islandOf } from '../shared/wire'

describe('iso', () => {
  test('toGrid inverts toScreen at z = 0', () => {
    const o = { x: 100, y: 50 }
    const p = toScreen(3.5, 2.25, 0, o)
    const g = toGrid(p.x, p.y, o)
    expect(g.gx).toBeCloseTo(3.5)
    expect(g.gy).toBeCloseTo(2.25)
  })
  test('fitScale picks the largest integer zoom that fits, between 2 and 4', () => {
    expect(fitScale(1440, 900, 328, 230)).toBe(3)
    expect(fitScale(4000, 4000, 328, 230)).toBe(4)
    expect(fitScale(300, 200, 328, 230)).toBe(2)
  })
})

describe('layout', () => {
  const cell = (p: { gx: number; gy: number }) => `${Math.floor(p.gx)},${Math.floor(p.gy)}`
  test('twelve desks, none on the same cells', () => {
    expect(DESKS.length).toBe(12)
    const cells = DESKS.flatMap((d) => [`${d.gx},${d.gy}`, `${d.gx + 1},${d.gy}`])
    expect(new Set(cells).size).toBe(24)
  })
  test('the four desks of an island form a 2 by 2 block, islands are apart', () => {
    for (let k = 0; k < 3; k++) {
      const ds = DESKS.slice(k * ISLAND_SIZE, (k + 1) * ISLAND_SIZE)
      expect(new Set(ds.map((d) => d.gx)).size).toBe(2)
      expect(new Set(ds.map((d) => d.gy)).size).toBe(2)
      expect(Math.max(...ds.map((d) => d.gx)) - Math.min(...ds.map((d) => d.gx))).toBe(2)
      expect(Math.max(...ds.map((d) => d.gy)) - Math.min(...ds.map((d) => d.gy))).toBe(3)
    }
    expect(islandOf(5)).toBe(1)
    expect(DESKS[4]).toEqual({ gx: 10, gy: 2 })
    expect(DESKS[11]).toEqual({ gx: 5, gy: 11 })
  })
  test('every stand spot is on its own free cell and reachable from the lift', () => {
    const cells = new Set<string>()
    for (let i = 0; i < SEATS; i++) {
      const s = seatSpots(i).stand
      expect(walkable(Math.floor(s.gx), Math.floor(s.gy))).toBe(true)
      expect(bfs(walkable, LIFT_CELL, { x: Math.floor(s.gx), y: Math.floor(s.gy) })).not.toBeNull()
      cells.add(cell(s))
    }
    expect(cells.size).toBe(SEATS)
  })
  test('agent spots stay inside the room, on free cells, and apart from each other', () => {
    const all = Array.from({ length: SEATS }, (_, i) => seatSpots(i).agents).flat()
    expect(all.length).toBe(SEATS * 3)
    for (const a of all) {
      expect(a.gx).toBeGreaterThan(0)
      expect(a.gx).toBeLessThan(RW)
      expect(a.gy).toBeGreaterThan(0)
      expect(a.gy).toBeLessThan(RD)
      expect(walkable(Math.floor(a.gx), Math.floor(a.gy))).toBe(true)
    }
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      expect(Math.hypot(all[i]!.gx - all[j]!.gx, all[i]!.gy - all[j]!.gy)).toBeGreaterThan(0.85)
    }
  })
  test('subagent spots sit on the outer side of the island, away from the aisle', () => {
    expect(seatSpots(0).agents[0]!.gx).toBeCloseTo(2.45)
    expect(seatSpots(1).agents[0]!.gx).toBeCloseTo(7.45)
    expect(seatSpots(4).agents[0]!.gx).toBeCloseTo(9.45)
    expect(seatSpots(5).agents[0]!.gx).toBeCloseTo(14.45)
  })
  test('the canvas holds the room', () => {
    expect(CANVAS_W).toBe(412)
    expect(CANVAS_H).toBe(272)
  })
})

describe('bfs', () => {
  test('goes around a wall', () => {
    const wall = new Set(['1,0', '1,1'])
    const walk = (x: number, y: number) => x >= 0 && y >= 0 && x < 3 && y < 3 && !wall.has(`${x},${y}`)
    expect(bfs(walk, { x: 0, y: 0 }, { x: 2, y: 0 })).toEqual([{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 1 }, { x: 2, y: 0 }])
  })
  test('no way, or a blocked target, gives null', () => {
    const walk = (x: number, y: number) => x === 0 && y === 0
    expect(bfs(walk, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeNull()
  })
})

describe('rugs', () => {
  test('rugRepos gives the repo of the oldest occupant of each island, null when empty', () => {
    const r = rugRepos([
      { seat: 1, arrivedAt: 50, repo: 'b' },
      { seat: 0, arrivedAt: 10, repo: 'a' },
      { seat: 5, arrivedAt: 5, repo: 'c' },
      { seat: null, arrivedAt: 0, repo: 'z' },
    ])
    expect(r).toEqual(['a', 'c', null])
  })
  test('the colour is stable per repo and comes from the palette', () => {
    expect(rugColor('infra')).toBe(rugColor('infra'))
    expect(RUGS).toContain(rugColor('infra'))
    expect(new Set(['a', 'b', 'c', 'd', 'e'].map(rugColor)).size).toBeGreaterThan(2)
  })
  test('the three rugs are apart, inside the room, and cover their own desks', () => {
    expect(ISLAND_RECTS.length).toBe(3)
    ISLAND_RECTS.forEach((r, k) => {
      expect(r.x0).toBeGreaterThan(0)
      expect(r.x1).toBeLessThan(RW)
      expect(r.y0).toBeGreaterThan(0)
      expect(r.y1).toBeLessThan(RD)
      for (const d of DESKS.slice(k * 4, k * 4 + 4)) {
        expect(d.gx).toBeGreaterThanOrEqual(r.x0)
        expect(d.gx + 2).toBeLessThanOrEqual(r.x1)
        expect(d.gy).toBeGreaterThanOrEqual(r.y0)
        expect(d.gy + 1).toBeLessThanOrEqual(r.y1)
      }
    })
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
      const a = ISLAND_RECTS[i]!, b = ISLAND_RECTS[j]!
      expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true)
    }
  })
})

describe('lift and meeting tables', () => {
  test('the room is 17 rows deep', () => expect(RD).toBe(17))
  test('the lift is on the left wall, inside the room, walkable and reachable from the lift', () => {
    expect(LIFT_POS.gx).toBeLessThan(1)
    expect(LIFT_POS.gy).toBeLessThan(RD)
    expect(walkable(Math.floor(LIFT_POS.gx), Math.floor(LIFT_POS.gy))).toBe(true)
    expect(bfs(walkable, LIFT_CELL, { x: Math.floor(LIFT_POS.gx), y: Math.floor(LIFT_POS.gy) })).not.toBeNull()
  })
  test('two tables of 2 by 1 cells, blocked, inside the room', () => {
    expect(TABLES.length).toBe(2)
    for (const t of TABLES) {
      expect(walkable(t.gx, t.gy)).toBe(false)
      expect(walkable(t.gx + 1, t.gy)).toBe(false)
      expect(t.gx + 2).toBeLessThan(RW)
      expect(t.gy + 1).toBeLessThan(RD)
    }

  })
})

describe('meeting rooms', () => {
  const cell = (p: { gx: number; gy: number }) => `${Math.floor(p.gx)},${Math.floor(p.gy)}`
  test('two rooms, each walled on the north and the sides, with a door that is a walkable gap in the north wall', () => {
    expect(ROOM_WALLS.length).toBe(2)
    expect(ROOM_DOORS.length).toBe(2)
    ROOM_DOORS.forEach((d, r) => {
      expect(d.y).toBe(ROOM_ROW)
      expect(walkable(d.x, d.y)).toBe(true)
      expect(ROOM_WALLS[r]!.some((c) => c.x === d.x && c.y === d.y)).toBe(false)
      expect(walkable(d.x, d.y - 1)).toBe(true) // the aisle in front of the door
      expect(walkable(d.x, d.y + 1)).toBe(true) // and the room behind it
      expect(bfs(walkable, LIFT_CELL, d)).not.toBeNull()
    })
    for (const room of ROOM_WALLS) for (const c of room) {
      expect(walkable(c.x, c.y)).toBe(false)
      expect(c.h || c.v).toBe(true)
      expect(c.x).toBeGreaterThanOrEqual(1)
      expect(c.x).toBeLessThan(RW)
      expect(c.y).toBeGreaterThanOrEqual(ROOM_ROW)
      expect(c.y).toBeLessThan(RD)
    }
  })
  test('the six seats of a table and the table itself are inside its room', () => {
    TABLES.forEach((t, table) => {
      const f = ROOM_FLOORS[table]!
      const inside = (p: { gx: number; gy: number }) => p.gx >= f.x0 && p.gx < f.x1 && p.gy >= f.y0 && p.gy < f.y1
      for (let k = 0; k < MEETING_SEATS; k++) expect(inside((SPOTS[meetingSpot(table, k)] as (typeof SPOTS)[number]).at)).toBe(true)
      expect(inside(t)).toBe(true)
      expect(inside({ gx: t.gx + 2, gy: t.gy + 1 })).toBe(true)
    })
  })
  test('a wall never stands on a desk stand, a subagent home or a spot', () => {
    const walls = new Set(ROOM_WALLS.flat().map((c) => `${c.x},${c.y}`))
    for (let i = 0; i < SEATS; i++) {
      expect(walls.has(cell(seatSpots(i).stand))).toBe(false)
      for (const a of seatSpots(i).agents) expect(walls.has(cell(a))).toBe(false)
    }
    for (const s of SPOTS) expect(walls.has(cell(s.at))).toBe(false)
  })
})

describe('lounge and hall furniture', () => {
  const cells = (b: { gx: number; gy: number; w: number; d: number }) => {
    const out: { x: number; y: number }[] = []
    for (let x = b.gx; x < b.gx + b.w; x++) for (let y = b.gy; y < b.gy + b.d; y++) out.push({ x, y })
    return out
  }
  const all = [LOUNGE.sofa, LOUNGE.table, ...Object.values(HALL), ...LOUNGE.plants.map((p) => ({ gx: p.gx, gy: p.gy, w: 1, d: 1 }))]
  test('every piece is blocked, inside the floor, on whole cells, and no two pieces share a cell', () => {
    const seen = new Set<string>()
    for (const b of all) for (const c of cells(b)) {
      expect(walkable(c.x, c.y)).toBe(false)
      expect(c.x).toBeGreaterThanOrEqual(0)
      expect(c.x).toBeLessThan(RW)
      expect(c.y).toBeGreaterThanOrEqual(0)
      expect(c.y).toBeLessThan(RD)
      expect(seen.has(`${c.x},${c.y}`)).toBe(false)
      seen.add(`${c.x},${c.y}`)
    }
  })
  test('the lounge sits in the area of the old fourth island, clear of the three islands', () => {
    for (const b of [LOUNGE.sofa, LOUNGE.table]) {
      for (const r of ISLAND_RECTS) expect(b.gx + b.w <= r.x0 || r.x1 <= b.gx || b.gy + b.d <= r.y0 || r.y1 <= b.gy).toBe(true)
    }
  })
  test('nothing stands on a desk, a stand spot, a subagent home or a spot', () => {
    const blocked = new Set(all.flatMap(cells).map((c) => `${c.x},${c.y}`))
    const free = (p: { gx: number; gy: number }) => expect(blocked.has(`${Math.floor(p.gx)},${Math.floor(p.gy)}`)).toBe(false)
    for (let i = 0; i < SEATS; i++) {
      free(seatSpots(i).stand)
      for (const a of seatSpots(i).agents) free(a)
    }
    for (const s of SPOTS) free(s.at)
  })
  test('every piece keeps a free cell from every other piece, from the room walls, the desks, the wall decor and the spots', () => {
    const games = [HALL.pingpong, HALL.football]
    const spotCells = new Set(SPOTS.map((s) => `${Math.floor(s.at.gx)},${Math.floor(s.at.gy)}`))
    const pieces = all.map((b) => ({ b, cs: cells(b) }))
    const deskCells = (n: number) => DESKS.slice(0, n).flatMap((d) => [{ x: d.gx, y: d.gy }, { x: d.gx + 1, y: d.gy }])
    const fixed = [
      ...ROOM_WALLS.flat().map((c) => ({ x: c.x, y: c.y })),
      ...[{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 14, y: 0 }, { x: 15, y: 0 }, { x: 12, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 12 }],
      // the places of the lounge and the hall stand beside the piece they serve (spots.spec checks that), so they are left out here
      ...SPOTS.filter((s) => !['sofa', 'plant', 'chat', 'bar', 'pingpong', 'football', 'arcade'].includes(s.kind)).map((s) => ({ x: Math.floor(s.at.gx), y: Math.floor(s.at.gy) })),
    ]
    const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 1
    pieces.forEach((p, i) => {
      if (p.b === HALL.counter) return // the reception counter hugs the left wall between the whiteboard spots and the corner plant, as before
      // the games are hall-only, and the hall has no fourth island: they stand where its desks would be
      // the arcade cabinet stands against a wall between two working spots: it only keeps clear of the other pieces, the walls and the desks
      const others = [...(p.b === HALL.arcade ? fixed.filter((f) => !spotCells.has(`${f.x},${f.y}`)) : fixed), ...deskCells(games.includes(p.b) ? HALL_SEATS : SEATS)]
      for (const c of p.cs) {
        pieces.forEach((q, j) => { if (j !== i) for (const o of q.cs) expect(near(c, o)).toBe(false) })
        for (const o of others) expect(near(c, o)).toBe(false)
      }
    })
  })
  test('the two game tables are apart: free cells between them', () => {
    const cs = (b: { gx: number; gy: number; w: number; d: number }) => cells(b)
    let gap = Infinity
    for (const a of cs(HALL.football)) for (const b of cs(HALL.pingpong)) gap = Math.min(gap, Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)))
    expect(gap).toBeGreaterThanOrEqual(2) // one free row between them
    for (let x = HALL.football.gx - 1; x <= HALL.football.gx + HALL.football.w; x++) expect(walkableOn(0, x, 10)).toBe(true)
  })
  test('the hall walks over the island it has no desks for: its desk cells are free there, still blocked on a repo floor, the pieces and the other desks stay blocked', () => {
    const freed = new Set(DESKS.slice(HALL_SEATS).flatMap((d) => [`${d.gx},${d.gy}`, `${d.gx + 1},${d.gy}`]))
    const piece = new Set(all.flatMap(cells).map((c) => `${c.x},${c.y}`))
    for (let x = -1; x <= RW; x++) for (let y = -1; y <= RD; y++) {
      const k = `${x},${y}`
      expect(walkableOn(1, x, y)).toBe(walkable(x, y)) // a repo floor is the map as it was
      expect(walkableOn(2, x, y)).toBe(walkable(x, y))
      expect(walkableOn(0, x, y)).toBe(freed.has(k) ? !piece.has(k) : walkable(x, y))
    }
    for (const k of freed) { const [x, y] = k.split(',').map(Number) as [number, number]; expect(walkable(x, y)).toBe(false) }
    expect(walkableOn(0, 6, 11)).toBe(true)
    expect(walkableOn(1, 6, 11)).toBe(false)
    for (const d of DESKS.slice(0, HALL_SEATS)) expect(walkableOn(0, d.gx, d.gy)).toBe(false) // the desks the hall has stay desks
  })
  test('the arcade cabinet is one cell of the hall against the left wall, clear of the bookshelf, the clock, the whiteboard, the window and the lift, with a free cell in front for its player', () => {
    const b = HALL.arcade
    expect([b.w, b.d]).toEqual([1, 1])
    expect(b.gx).toBe(0) // its back to the wall, its screen on the +x face that shows
    expect(b.gy).toBeGreaterThanOrEqual(2 + 1) // the bookshelf (rows 0 to 2) keeps a free row
    expect(b.gy + b.d).toBeLessThanOrEqual(4) // the clock (row 4.5) stays in the open
    expect(walkable(b.gx + 1, b.gy)).toBe(true)
    for (const g of [HALL.pingpong, HALL.football]) expect(Math.max(Math.abs(b.gx - (g.gx + g.w - 1)), Math.abs(b.gy - (g.gy + g.d - 1))) > 2).toBe(true)
  })
  test('the hall has no third island: the games take its place, and the hall draws no island 2', () => {
    expect(islandOnFloor(0, 0)).toBe(true)
    expect(islandOnFloor(0, 1)).toBe(true)
    expect(islandOnFloor(0, 2)).toBe(false)
    expect(islandOnFloor(1, 2)).toBe(true)
    const r = ISLAND_RECTS[2]!
    for (const g of [HALL.pingpong, HALL.football]) expect(g.gx >= r.x0 && g.gx + g.w <= r.x1 && g.gy >= r.y0 && g.gy + g.d <= r.y1).toBe(true)
    // the ping-pong table is 3 cells long along x, on the front desk row of that island, by the glass room, with a free walkable cell at each end in the hall
    const a = HALL.pingpong
    expect([a.w, a.d]).toEqual([3, 1])
    expect(a.gy).toBe(11)
    expect(walkableOn(0, a.gx - 1, a.gy)).toBe(true)
    expect(walkableOn(0, a.gx + a.w, a.gy)).toBe(true)
    // the table football stands where the ping-pong table was: the first desk row of that island, long along y
    const f = HALL.football
    expect([f.w, f.d]).toEqual([1, 2])
    expect(f.gy).toBe(8)
  })
  test('the coffee machine stands on top of the bar, inside its footprint, not cut into it', () => {
    const b = HALL.bar
    expect(BAR_MACHINE.gx).toBeGreaterThanOrEqual(b.gx)
    expect(BAR_MACHINE.gy).toBeGreaterThanOrEqual(b.gy)
    expect(BAR_MACHINE.gx + BAR_MACHINE.w).toBeLessThanOrEqual(b.gx + b.w)
    expect(BAR_MACHINE.gy + BAR_MACHINE.d).toBeLessThanOrEqual(b.gy + b.d)
    expect(BAR_MACHINE.gx + BAR_MACHINE.w).toBeLessThanOrEqual(RW)
  })
  test('the lift reaches every free cell around the furniture: no cell that was reachable is cut off', () => {
    for (const b of all) for (const c of cells(b)) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = { x: c.x + dx, y: c.y + dy }
        if (walkable(n.x, n.y)) expect(bfs(walkable, LIFT_CELL, n)).not.toBeNull()
      }
    }
  })
})
