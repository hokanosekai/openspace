# openspace: the dynamic building

First of three projects that rethink how the office fills up. Today every floor shows 16 desks in four islands whatever the number of sessions, and a repo gets a floor only at its second session: most desks are empty and the office looks static.

| Project | Content |
|---|---|
| 1. Dynamic building (this spec) | floor rules, desks on demand, lounge corner, hall, asleep floors, walled meeting rooms, lift only |
| 2. Idle life | idle activities (coffee, sofa, chat, window, plants, ping-pong and table football, stretching, visit by lift, nap when stale), wandering |
| 3. The building from outside | facade of the floors below the shown one (windows lit or dark), backdrop that scrolls with height, construction of a new floor, desk delivery |

Decisions taken for all three: a floor is a repo whatever the machine or the agent (the machine will show as a marker with multi-machine); floors stack in birth order; the page keeps one floor in view with the small building for navigation; the daemon owns the structure (floors, seats, asleep state), the page owns the cosmetic life of avatars.

## 1. Floors (`daemon/floors.ts`)

- Floor 0 is the hall. It always exists and holds the sessions without a repo, nothing else.
- A repo gets its floor as soon as it has one live session, stale ones included (a stale session stays at its desk). The floor goes when the last session of the repo is removed.
- Order: by the arrival of the repo's first session, numbered 1..N with no gap. The `born` map stays; its threshold drops from two sessions to one.
- Asleep: a repo floor is asleep when every session on it has been idle or stale for at least `ASLEEP_MS = 5 min` (from `idleSince`). It wakes on the first turn start. The hall never sleeps.
- `FloorInfo` gains `asleep: boolean`.

A session changes floor only when its repo changes: the old move of every session when a repo reached two sessions is gone.

## 2. Seats (`daemon/reduce.ts` `seatFor`, `shared/wire.ts`)

- A session keeps its desk for its whole life, idle and stale included (as today).
- `SEATS` becomes 12 per floor: three islands of four. The area of the old fourth island (front right) becomes the floor's lounge corner.
- A new session takes the lowest free seat of its floor, so islands fill in order 0, 1, 2. An island exists while one of its seats is taken.
- A leaving session frees its seat; nobody moves to fill the gap.
- More than 12 sessions on a floor: the extra ones stand in the corridor (seat `null`), as today.
- The rule "sit in an island already used by the same repo" goes: a floor holds one repo.

## 3. Meetings

### When a session is in a meeting (`web/meeting.ts`)

Claude Code now runs subagents in the background: the `Agent` tool returns at once, so the current rule (main thread running `Agent` or `Task` with a live subagent) almost never holds, and meetings were never seen live.

New rule: a session is in a meeting when it has at least one live subagent and does nothing else of its own, that is:

- no tool of its own is running (it ended its turn and waits for its subagents), or
- its only running tool is a wait on subagents: `Agent` or `Task` for Claude Code, `collaborationwait_agent` for Codex.

If it starts its own tools while subagents run, it goes back to its desk with them beside it. Stale sessions never meet. The same rule covers the three agents: a Claude Code session waiting on background subagents, a Codex session in `collaborationwait_agent`, an Antigravity root whose child conversation still runs after the root's `Stop`.

At most three subagents are shown (a meeting of four at most), as in v4.

### Rooms

- A meeting room is an enclosed room in the front strip, where the meeting tables are today: low glass walls (the inside stays visible in the isometric view), a door, one table of six seats.
- Each repo floor always has one room. A second room is set up in the strip's other slot when the first is taken, and removed once empty.
- The hall has two fixed rooms.
- Participants walk: the session leaves its desk, its subagents appear beside it, the group walks to the room, goes through its door and sits. When the meeting ends they walk out, the session goes back to its desk and the subagents vanish.
- Both rooms of a floor taken: the group takes the lift to a free hall room, holds the meeting there, then comes back.
- Everything taken: the session waits at its desk with its subagents standing beside it. Waiting sessions are served in the order they arrived in the office (arrivedAt, the id breaks ties): the first room that frees, on their floor or in the hall, goes to the one that arrived first.
- A meeting keeps its room until it ends; a running meeting is never moved.
- A meeting ends once its condition has been false for `MEETING_GRACE_MS` (2 s, unchanged).

Room assignment is page logic, like today's table assignment: it is derived from the sessions on the floor and stays the same across reloads because it is ordered by arrival.

## 4. Page

- A repo floor draws only its occupied islands (one to three), the lounge corner in the old fourth island's area (sofa, low table, plants), the meeting room(s) and the lift. The coffee machine, the bookshelf, the whiteboard and the web windows keep their places along the walls; the door's place on the left wall becomes a window.
- The hall draws a reception counter on the left wall, a large coffee corner, a sofa area, the places of the ping-pong and football tables (static decor until project 2), its two meeting rooms, its occupied islands and the lift.
- The door goes. The lift is the only way in and out: a new session steps out of the lift on its floor, a leaving session walks into it and vanishes, a floor change or a trip to a hall room rides it.
- An asleep floor is drawn darker: a dim overlay, screens off, lamps off. In the small building it shows dark.
- An island or a second meeting room that appears or goes fades in or out briefly (the construction scenes come in project 3). On page load and on reconnect nothing animates: the floor is drawn as it is.
- The small building shows the hall at the bottom and one floor per repo with its session count and asleep state; it grows and shrinks with the repos.
- Moves by tool (bookshelf, web station, plan board), coffee and weather are unchanged.

## 5. Wire

- `FloorInfo`: `{ n, repo, count, asleep }`.
- `SEATS = 12`, `ISLANDS = 3`.
- No change to `SessionView` or to the agents' events.

## 6. Tests

- Floors: a repo floor is born at one session and goes with the last one; stale sessions keep it; order by birth with no gap; asleep after `ASLEEP_MS` of all-idle, awake on a turn start; the hall always present and never asleep.
- Seats: islands fill in order; no compaction when a session leaves; corridor past 12; a session keeps its seat while idle and stale.
- Meetings: the new rule for Claude Code (background subagents, idle session), Codex (`collaborationwait_agent`) and Antigravity (live child after `Stop`); own tool running means no meeting; second room on demand; fall back to a hall room; the waiting queue in arrival order; a running meeting keeps its room.
- Page: only occupied islands drawn; no animation on load; asleep floor drawn dark; no door, arrivals and departures through the lift.
- Existing tests that assume 16 seats, four islands, a floor at two sessions or the door are rewritten to the new rules.

## 7. Version and success

0.7.0. Success, checked live:

1. A session on a new repo creates its floor and sits at the first island, with no empty desk around it.
2. A floor whose sessions have all been idle for 5 minutes goes dark, and lights up at the next prompt.
3. A session that starts subagents and waits walks to a walled meeting room with them, then back to its desk.
4. Two meetings at once on a floor open the second room; a third goes down to the hall.
5. Arrivals and departures go through the lift; there is no door.
