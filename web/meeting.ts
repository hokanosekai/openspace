// Meeting rooms: when a session is in a meeting, which room it takes, and where each participant goes. Pure.
import type { SessionView } from '../shared/wire'
import type { GridPt } from './layout'
import { SPOTS, meetingSpot } from './spots'

// The tools that only wait on subagents: Agent and Task for Claude Code, collaborationwait_agent for Codex, subagent for OpenCode.
const WAIT_TOOLS = new Set(['Agent', 'Task', 'collaborationwait_agent', 'subagent'])

// A session is in a meeting when it has a live subagent and does nothing else of its own: no tool of its own is running (it ended its turn and waits),
// or its only running tool is a wait on subagents. Its own tool, with subagents running, sends it back to its desk with them beside it.
export const inMeeting = (s: Pick<SessionView, 'status' | 'tool' | 'agents'>): boolean =>
  s.status !== 'stale' && s.agents.length > 0 && (s.tool === undefined || WAIT_TOOLS.has(s.tool))

export const ROOMS = 2 // the two meeting rooms of the front strip: the hall has both, a repo floor sets the second up when the first is taken
export const roomKey = (floor: number, table: number): string => `${floor}:${table}`

// The room a meeting holds: `floor` is the floor of the room, `home` the floor of the session (they differ for a trip to the hall). It keeps it until it ends.
export type Slot = { table: number; floor: number; home: number }

// The lowest free room of the session's own floor, else (on a repo floor) the lowest free room of the hall, else none.
export function pickRoom(floor: number, taken: ReadonlySet<string>): { floor: number; table: number } | null {
  const free = (f: number): number | null => {
    for (let t = 0; t < ROOMS; t++) if (!taken.has(roomKey(f, t))) return t
    return null
  }
  const own = free(floor)
  if (own !== null) return { floor, table: own }
  if (floor === 0) return null
  const hall = free(0)
  return hall === null ? null : { floor: 0, table: hall }
}

export type Waiting = { id: number; floor: number; arrivedAt: number }

// The waiting sessions are served in the order they arrived in the office (arrivedAt, the id breaks a tie): the first room that frees goes to the one that arrived first, and the order survives a reload.
// A session that finds no room is left out: it waits at its desk with its subagents beside it.
export function assignRooms(waiting: readonly Waiting[], taken: ReadonlySet<string>): Map<number, Slot> {
  const used = new Set(taken)
  const out = new Map<number, Slot>()
  for (const w of [...waiting].sort((a, b) => a.arrivedAt - b.arrivedAt || a.id - b.id)) {
    const room = pickRoom(w.floor, used)
    if (room === null) continue
    used.add(roomKey(room.floor, room.table))
    out.set(w.id, { table: room.table, floor: room.floor, home: w.floor })
  }
  return out
}

export type Dest = { spot: number; at: GridPt }

// Participant k of a meeting (0 is the session at the head, then its subagents in start order) takes seat k. A meeting has at most four participants, the room six seats.
export function destOf(slot: Pick<Slot, 'table'>, k: number): Dest {
  const i = meetingSpot(slot.table, k)
  return { spot: i, at: { ...(SPOTS[i] as (typeof SPOTS)[number]).at } }
}
