// Meeting rooms: when a session is in one, which table it takes, and where each participant goes. Pure.
import type { SessionView } from '../shared/wire'
import { TABLES, tablesOn, type GridPt } from './layout'
import { MEETING_SEATS, SPOTS, STANDING, meetingSpot } from './spots'

// The tools that only wait on subagents: Agent and Task for Claude Code, collaborationwait_agent for Codex.
const WAIT_TOOLS = new Set(['Agent', 'Task', 'collaborationwait_agent'])

// A session is in a meeting when it has a live subagent and does nothing else of its own: no tool of its own is running (it ended its turn and waits),
// or its only running tool is a wait on subagents. Its own tool, with subagents running, sends it back to its desk with them beside it.
export const inMeeting = (s: Pick<SessionView, 'status' | 'tool' | 'agents'>): boolean =>
  s.status !== 'stale' && s.agents.length > 0 && (s.tool === undefined || WAIT_TOOLS.has(s.tool))

export type Slot = { table: number; seated: boolean; floor: number }

// A meeting takes a whole table: the lowest free one of its floor. None free: it stands around table 0.
export function pickTable(floor: number, used: ReadonlySet<number>): Slot {
  for (let t = 0; t < tablesOn(floor); t++) if (!used.has(t)) return { table: t, seated: true, floor }
  return { table: 0, seated: false, floor }
}

export type Dest = { spot: number | null; at: GridPt }

// Participant k of a meeting (0 is the session at the head, then its subagents in start order): a seat while there is one, else a cell around the table.
export function destOf(slot: Slot, k: number): Dest {
  if (slot.seated && k < MEETING_SEATS) {
    const i = meetingSpot(slot.table, k)
    return { spot: i, at: { ...(SPOTS[i] as (typeof SPOTS)[number]).at } }
  }
  const j = (slot.seated ? k - MEETING_SEATS : k) % STANDING.length
  const d = STANDING[j] as (typeof STANDING)[number]
  const t = TABLES[slot.table] as GridPt
  return { spot: null, at: { gx: t.gx + d.dx, gy: t.gy + d.dy } }
}
