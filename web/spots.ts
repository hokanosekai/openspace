// Where an actor goes for a kind of work: cells near furniture, each facing it. A spot is never a desk cell.
import { TABLES, type GridPt } from './layout'

export type SpotKind = 'read' | 'web' | 'plan' | 'coffee' | 'meeting' | 'look' | 'sofa' | 'plant' | 'chat' | 'bar' | 'pingpong' | 'football' | 'arcade'
export type Place = 'desk' | SpotKind
// The places of the idle life: where an idle avatar goes. A place is one spot or a group of them that go together (the two cells of a chat, the two ends of a table).
export type PlaceKind = 'coffee' | 'window' | 'sofa' | 'plant' | 'chat' | 'shelf' | 'bar' | 'pingpong' | 'football' | 'arcade'
export type Idle = { place: PlaceKind; group: number }
// back overrides the default (the back to the room at the back walls, the front at the coffee machine); table and seat only on meeting seats.
// idle marks a spot an idle activity may use; hall marks a spot of the hall only (the bar, the two game tables and the arcade).
export type Spot = { kind: SpotKind; at: GridPt; flip: boolean; back?: boolean; table?: number; seat?: number; idle?: Idle; hall?: true }

export const SPOTS: Spot[] = [
  // bookshelf, left wall
  { kind: 'read', at: { gx: 1.5, gy: 0.6 }, flip: true, idle: { place: 'shelf', group: 0 } },
  { kind: 'read', at: { gx: 1.5, gy: 1.5 }, flip: true, idle: { place: 'shelf', group: 1 } },
  { kind: 'read', at: { gx: 1.5, gy: 2.5 }, flip: true, idle: { place: 'shelf', group: 2 } },
  // windows, right wall
  { kind: 'web', at: { gx: 4.5, gy: 1.2 }, flip: false },
  { kind: 'web', at: { gx: 6.5, gy: 1.2 }, flip: false },
  { kind: 'web', at: { gx: 7.5, gy: 1.2 }, flip: false },
  { kind: 'web', at: { gx: 8.5, gy: 1.2 }, flip: false },
  // whiteboard, left wall
  { kind: 'plan', at: { gx: 1.5, gy: 5.5 }, flip: true },
  { kind: 'plan', at: { gx: 1.5, gy: 6.5 }, flip: true },
  { kind: 'plan', at: { gx: 1.5, gy: 7.5 }, flip: true },
  { kind: 'plan', at: { gx: 1.5, gy: 8.5 }, flip: true },
  // coffee machine, right wall
  { kind: 'coffee', at: { gx: 13.5, gy: 1.3 }, flip: false, idle: { place: 'coffee', group: 0 } },
  { kind: 'coffee', at: { gx: 14.5, gy: 1.3 }, flip: false, idle: { place: 'coffee', group: 1 } },
  { kind: 'coffee', at: { gx: 15.5, gy: 1.3 }, flip: false },
  { kind: 'coffee', at: { gx: 15.5, gy: 2.4 }, flip: false },
  { kind: 'coffee', at: { gx: 15.5, gy: 3.4 }, flip: false },
  // in front of the first and the second window, on the row against the back wall (the web spots are one row further)
  { kind: 'look', at: { gx: 2.5, gy: 0.7 }, flip: false, idle: { place: 'window', group: 0 } },
  { kind: 'look', at: { gx: 5.5, gy: 0.7 }, flip: false, idle: { place: 'window', group: 1 } },
  // the lounge sofa: three seats side by side, the avatar sits facing the room
  { kind: 'sofa', at: { gx: 10.5, gy: 9.3 }, flip: false, back: false, idle: { place: 'sofa', group: 0 } },
  { kind: 'sofa', at: { gx: 11.5, gy: 9.3 }, flip: false, back: false, idle: { place: 'sofa', group: 1 } },
  { kind: 'sofa', at: { gx: 12.5, gy: 9.3 }, flip: false, back: false, idle: { place: 'sofa', group: 2 } },
  // beside each lounge plant, facing it
  { kind: 'plant', at: { gx: 8.5, gy: 10.5 }, flip: false, back: false, idle: { place: 'plant', group: 0 } },
  { kind: 'plant', at: { gx: 14.5, gy: 10.5 }, flip: true, back: false, idle: { place: 'plant', group: 1 } },
  // two chats in front of the low table: the two cells of a pair face each other
  { kind: 'chat', at: { gx: 9.5, gy: 11.5 }, flip: false, back: false, idle: { place: 'chat', group: 0 } },
  { kind: 'chat', at: { gx: 10.5, gy: 11.5 }, flip: true, back: false, idle: { place: 'chat', group: 0 } },
  { kind: 'chat', at: { gx: 12.5, gy: 11.5 }, flip: false, back: false, idle: { place: 'chat', group: 1 } },
  { kind: 'chat', at: { gx: 13.5, gy: 11.5 }, flip: true, back: false, idle: { place: 'chat', group: 1 } },
  // the hall: two cells at the coffee bar, a player at each end of the ping-pong table, facing each other along its length, and one on each long side of the table football, at the handles (the hall has no third island: its stand, subagent and desk cells are free there)
  { kind: 'bar', at: { gx: 14.5, gy: 8.5 }, flip: false, back: false, idle: { place: 'bar', group: 0 }, hall: true },
  { kind: 'bar', at: { gx: 14.5, gy: 9.5 }, flip: false, back: false, idle: { place: 'bar', group: 1 }, hall: true },
  { kind: 'pingpong', at: { gx: 2.5, gy: 11.5 }, flip: false, back: false, idle: { place: 'pingpong', group: 0 }, hall: true },
  { kind: 'pingpong', at: { gx: 6.5, gy: 11.5 }, flip: true, back: true, idle: { place: 'pingpong', group: 0 }, hall: true },
  { kind: 'football', at: { gx: 3.5, gy: 8.5 }, flip: false, back: false, idle: { place: 'football', group: 0 }, hall: true },
  { kind: 'football', at: { gx: 5.5, gy: 8.5 }, flip: true, back: true, idle: { place: 'football', group: 0 }, hall: true },
  // one player in front of the arcade cabinet on the left wall, back to the viewer: the screen shows over the shoulder
  { kind: 'arcade', at: { gx: 1.35, gy: 3.2 }, flip: true, back: true, idle: { place: 'arcade', group: 0 }, hall: true },
]

// Six seats around each table, seat 0 at the head (west end), two on each long side, one at the east end. All face the table.
export const MEETING_SEATS = 6
const AROUND: { dx: number; dy: number; flip: boolean; back: boolean }[] = [
  { dx: -0.5, dy: 0.5, flip: false, back: false }, // head
  { dx: 0.5, dy: -0.5, flip: true, back: false }, { dx: 1.5, dy: -0.5, flip: true, back: false }, // north side
  { dx: 0.5, dy: 1.5, flip: false, back: true }, { dx: 1.5, dy: 1.5, flip: false, back: true }, // south side
  { dx: 2.5, dy: 0.5, flip: true, back: true }, // east end
]
TABLES.forEach((t, table) => AROUND.forEach((a, seat) => SPOTS.push({ kind: 'meeting', at: { gx: t.gx + a.dx, gy: t.gy + a.dy }, flip: a.flip, back: a.back, table, seat })))

// The index in SPOTS of a seat of a table.
export function meetingSpot(table: number, seat: number): number {
  const i = SPOTS.findIndex((s) => s.kind === 'meeting' && s.table === table && s.seat === seat)
  if (i < 0) throw new Error(`no meeting seat ${table}/${seat}`)
  return i
}

// The places of one kind on a floor, as groups of indexes in SPOTS (the hall has the bar and the game tables, a repo floor does not). Groups come in order of their number, a pair or a table in order of its ends.
export function placeGroups(place: PlaceKind, floor: number): number[][] {
  const out: number[][] = []
  SPOTS.forEach((s, i) => {
    if (!s.idle || s.idle.place !== place || (s.hall && floor !== 0)) return
    ;(out[s.idle.group] ??= []).push(i)
  })
  return out.filter((g) => g !== undefined)
}
