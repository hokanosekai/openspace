# openspace 0.11.1: the lift opens its doors

Goal: the doors of the lift open when somebody takes it or comes out of it.

Today they are painted on the wall. An avatar that arrives appears in front of closed doors, and one that leaves disappears there.

## 1. What you see

- **Leaving:** the doors open while the avatar walks up. It steps inside, they close behind it.
- **Arriving:** the doors open first, then the avatar steps out. They close once it is a cell away.
- **Several people** (a session and its subagents, two movers): the doors stay open until the last one is through.
- **Inside:** a lit cabin, with a back wall, a floor and a handrail. An avatar in it is cut by the door frame: it is behind the wall, not in front of it.

It counts for everybody who uses the lift: sessions, subagents, movers with their tables, and the two builders of a new floor when they go home.

## 2. Rules

| | |
|---|---|
| Opening, closing | 300 ms each, 3 steps: the page draws every 100 ms |
| Doors open for somebody who goes in | the lift is where they go, and they are less than 0.4 s away at their speed |
| Doors open for somebody who comes out | from the moment they arrive, until they are a cell away |
| Wait before stepping out | the time the doors still need: 300 ms when shut, 0 when already open |
| Before closing | 400 ms with nobody, so that the doors do not flap |

- Walking near the lift does not open it. Only going in or coming out does.
- On the shown floor only. A change of floor, a page load and a reconnect show the doors shut, or open at once if somebody is in the doorway. Nothing is replayed.
- Reduced motion: open or shut, no step between the two.
- A session that waits in the lift for its floor or its table (0.8) waits behind shut doors, as it does now.
- A paper plane sent to an unknown name still ends at the lift, doors shut.

## 3. How

- **The step inside.** A new point `LIFT_IN`, one step behind the wall of the lift. Going in ends there and coming out starts there, in place of `LIFT_POS`. The path search does not change: the point is added to the end or the start of the path.
- **The state.** `Scene` keeps how open the doors are, 0 to 1, moved in `step`. It is worked out from who is there: no event to send, none to miss.
- **The wait.** A walker that comes out has a short delay before its first step, as the second mover has today. It counts as walking, so nothing else in the scene has to know.
- **The drawing.** The shut doors stay in the baked room. When they are not shut, each frame paints the cabin and the two panels over them, before the furniture and the avatars. The panels slide apart into the frame.
- **The cut.** Every pixel goes through `Painter.px`. It gets an optional clip, set to the opening while somebody inside the lift is drawn, their shadow and their table included. Name tags and bubbles wait until the avatar is out.

The daemon, the wire and the mods do not change: no `/reload-plugins`.

## 4. Files

| File | Change |
|---|---|
| `web/doors.ts` (new) | how open the doors are, from who is near and the time. Pure |
| `web/layout.ts` | `LIFT_IN` |
| `web/scene.ts` | the step inside, the delay, the state of the doors |
| `web/sprites.ts` | the clip, the cabin, the panels |
| `web/construction.ts` | the builders and the movers go through the same doors |
| `docs/room.md`, `CHANGELOG.md`, three manifests | 0.11.1 |

## 5. Tests

- Doors: open in 300 ms, stay open for a second person, close 400 ms after the last one, open again when somebody comes while they close.
- Arriving: nobody is drawn before the doors are open, and the avatar still reaches its desk.
- Leaving: the avatar is gone only once it is inside. A session that comes back while it is in the doorway turns round.
- A walk from any place to any other, on both kinds of floor, never opens the doors.
- A floor change and a snapshot play nothing.
- Drawing: no pixel of somebody inside the lift outside the opening, and a room with shut doors is the same picture as today.
- The movers still set the farthest table in time, and nobody who waits in the lift waits longer than the present limits.

By eye: an arrival, a `/exit`, a change of floor with subagents, a new island with its movers, by day and by night.

## 6. Not in this version

- A floor number over the doors, a sound, a lift that takes time between two floors.
