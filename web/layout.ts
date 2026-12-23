// The room: 16x17 cells, 12 desks in three islands of 2 by 2, a lounge corner, two walled meeting rooms in the front strip, the lift on the left wall, decor along the walls.
import { fnv1a } from '../shared/hash'
import { HALL_SEATS, islandOf, ISLAND_SIZE, ISLANDS, SEATS } from '../shared/wire'
import type { Pt } from './iso'

export const RW = 16
export const RD = 17
export const WALL = 46
export const WALL_T = 0.35 // the thickness of the walls of the room, in cells, outside its floor: the facade below is flush with their outer edge
export const ORIGIN: Pt = { x: RD * 12 + 8, y: WALL + 14 }
export const CANVAS_W = (RW + RD) * 12 + 16
export const CANVAS_H = ORIGIN.y + (RW + RD) * 6 + 14
// The lift is on the left wall: avatars arrive and leave through it, and change floor through it. The meeting tables (2 by 1 cells, 6 seats each) sit in the strip at the front, each in a walled room.
export const LIFT_CELL = { x: 0, y: 13 }
export const LIFT_POS = { gx: 0.5, gy: 13.5 }
export const LIFT_IN = { gx: -0.6, gy: 13.5 } // in the cabin, behind the wall (gx < 0): a way to the lift ends there, a way out starts there

export type GridPt = { gx: number; gy: number }
export type Desk = { gx: number; gy: number }
export const TABLES: GridPt[] = [{ gx: 4, gy: 15 }, { gx: 11, gy: 15 }]

// A meeting room is walled on its north side (row ROOM_ROW) and on its west and east sides, open to the front edge of the floor; its door is a gap in the north wall.
// A wall cell is `h` when its wall runs along x, `v` when it runs along y (a corner is both).
export const ROOM_ROW = 13
export type Cell = { x: number; y: number }
export type WallCell = Cell & { h: boolean; v: boolean }
export const ROOM_DOORS: Cell[] = [{ x: 3, y: ROOM_ROW }, { x: 10, y: ROOM_ROW }]
function wallCells(x0: number, x1: number, door: Cell): WallCell[] {
  const out: WallCell[] = []
  for (let x = x0; x <= x1; x++) {
    for (let y = ROOM_ROW; y < RD; y++) {
      const h = y === ROOM_ROW && x !== door.x
      const v = x === x0 || x === x1
      if (h || v) out.push({ x, y, h, v })
    }
  }
  return out
}
export const ROOM_WALLS: WallCell[][] = [wallCells(2, 7, ROOM_DOORS[0] as Cell), wallCells(9, 14, ROOM_DOORS[1] as Cell)]
// The floor inside each room, in grid units: the rug goes there.
export const ROOM_FLOORS = [{ x0: 3, x1: 7, y0: ROOM_ROW + 1, y1: RD }, { x0: 10, x1: 14, y0: ROOM_ROW + 1, y1: RD }]


// Top-left desk of each island: 0 and 1 on the back row, 2 in front on the left. The front right area is the lounge corner.
export const ISLAND_ORIGINS: Desk[] = [{ gx: 3, gy: 2 }, { gx: 10, gy: 2 }, { gx: 3, gy: 8 }]

export const DESKS: Desk[] = Array.from({ length: SEATS }, (_, i) => {
  const o = ISLAND_ORIGINS[islandOf(i)] as Desk
  const j = i % ISLAND_SIZE
  return { gx: o.gx + (j % 2) * 2, gy: o.gy + Math.floor(j / 2) * 3 }
})

// The actor stands behind its desk. A subagent stands beside it, on the island's outer side: left of the left desks, right of the right ones.
export function seatSpots(seat: number): { desk: Desk; stand: GridPt; agents: GridPt[] } {
  const d = DESKS[seat] as Desk
  const x = seat % 2 === 1 ? d.gx + 2.45 : d.gx - 0.55
  return {
    desk: d,
    stand: { gx: d.gx + 0.35, gy: d.gy - 0.45 },
    agents: [0.05, 0.95, 1.85].map((dy) => ({ gx: x, gy: d.gy + dy })),
  }
}

// Furniture that is not a desk: a box on the floor, in grid units.
export type Block = { gx: number; gy: number; w: number; d: number }
// The lounge corner takes the area of the old fourth island, on every floor: a sofa against its back, a low table, two plants.
export const LOUNGE = {
  sofa: { gx: 10, gy: 8, w: 3, d: 1 } as Block,
  table: { gx: 11, gy: 10, w: 1, d: 1 } as Block,
  plants: [{ gx: 9, gy: 10 }, { gx: 13, gy: 10 }] as GridPt[],
}
// The hall adds a reception counter on the left wall, a coffee bar on the right edge the football and ping-pong tables, in the place of its missing third island, and an arcade cabinet against the left wall.
// Both tables stand in the area of that island. The ping-pong table is on its front desk row, by the glass room: 3 cells long along x, a free cell at each end (in the hall the desk cells of the island are walkable, see walkableOn), its players face each other along the length.
// The table football is on its back desk row, 2 cells long along y: its players at the handles, one on each long side, facing each other. A free row lies between the two tables.
export const HALL = {
  counter: { gx: 0, gy: 9, w: 1, d: 3 } as Block,
  bar: { gx: 15, gy: 6, w: 1, d: 4 } as Block,
  football: { gx: 4, gy: 8, w: 1, d: 2 } as Block,
  pingpong: { gx: 3, gy: 11, w: 3, d: 1 } as Block,
  arcade: { gx: 0, gy: 3, w: 1, d: 1 } as Block, // one cabinet against the left wall, between the bookshelf and the whiteboard; its screen faces +x, where the player stands, centred on it
}
// The coffee machine of the bar stands on its top, at its far end: its footprint lies inside the bar's.
export const BAR_TOP = 10
export const BAR_MACHINE = { gx: HALL.bar.gx + 0.1, gy: HALL.bar.gy + HALL.bar.d - 1, w: 0.8, d: 0.7 }
const blockCells = (b: Block): string[] => {
  const out: string[] = []
  for (let x = b.gx; x < b.gx + b.w; x++) for (let y = b.gy; y < b.gy + b.d; y++) out.push(`${x},${y}`)
  return out
}

const BLOCKED = new Set<string>(['0,0', '0,1', '14,0', '15,0', '12,0', '4,0', '0,12'])
for (const d of DESKS) {
  BLOCKED.add(`${d.gx},${d.gy}`)
  BLOCKED.add(`${d.gx + 1},${d.gy}`)
}
for (const t of TABLES) {
  BLOCKED.add(`${t.gx},${t.gy}`)
  BLOCKED.add(`${t.gx + 1},${t.gy}`)
}
for (const room of ROOM_WALLS) for (const c of room) BLOCKED.add(`${c.x},${c.y}`)
// The lounge and the hall furniture are blocked on every floor, drawn or not, so the walkable map is the same everywhere.
const PIECES = new Set<string>()
for (const b of [LOUNGE.sofa, LOUNGE.table, ...Object.values(HALL)]) for (const k of blockCells(b)) PIECES.add(k)
for (const pl of LOUNGE.plants) PIECES.add(`${pl.gx},${pl.gy}`)
for (const k of PIECES) BLOCKED.add(k)
// The hall has no third island: the cells of its desks are free floor there, and the games stand on them. A repo floor keeps its island.
const HALL_FREE = new Set<string>()
DESKS.slice(HALL_SEATS).forEach((d) => { HALL_FREE.add(`${d.gx},${d.gy}`); HALL_FREE.add(`${d.gx + 1},${d.gy}`) })

export function walkable(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < RW && y < RD && !BLOCKED.has(`${x},${y}`)
}

// The walkable map of a floor: the hall (0) walks over the cells of the desks it does not have, a repo floor is the map above. Pieces stay blocked on both.
export function walkableOn(floor: number, x: number, y: number): boolean {
  if (walkable(x, y)) return true
  return floor === 0 && HALL_FREE.has(`${x},${y}`) && !PIECES.has(`${x},${y}`)
}

// The floor patch under each island, a little wider than its desks and the subagent spots.
export const ISLAND_RECTS = ISLAND_ORIGINS.map((o) => ({ x0: o.gx - 0.9, x1: o.gx + 4.9, y0: o.gy - 0.9, y1: o.gy + 4.2 }))

export const RUGS = ['#8a5cc4', '#c4685c', '#4f9d8a', '#d6a23c', '#5c86c4', '#b56a9a', '#7a9a3c', '#8a7a6a']
export const rugColor = (repo: string): string => RUGS[fnv1a(repo) % RUGS.length] as string

// Per island, the repo of the occupant who came first, null when nobody sits there.
export function rugRepos(sessions: Iterable<{ seat: number | null; arrivedAt: number; repo: string }>): (string | null)[] {
  const first: ({ at: number; repo: string } | null)[] = Array.from({ length: ISLANDS }, () => null)
  for (const s of sessions) {
    if (s.seat === null) continue
    const k = islandOf(s.seat)
    const cur = first[k]
    if (!cur || s.arrivedAt < cur.at) first[k] = { at: s.arrivedAt, repo: s.repo }
  }
  return first.map((f) => (f ? f.repo : null))
}

// The hall has desks on its first islands only; a repo floor has all three.
export const islandOnFloor = (floor: number, island: number): boolean => floor !== 0 || island < HALL_SEATS / ISLAND_SIZE
