# openspace v4: floors, meeting rooms, weather, floating panel

Builds on v1 to v3 (`2026-12-20-openspace-mod-design.md`,
`2026-12-20-openspace-v2-design.md`, `2026-12-20-openspace-v3-visual-design.md`),
`hokanosekai/openspace` on `main`. Invariants hold: local only,
read only, observe-only hooks, no message text, original procedural art in the
existing palette and outline style.

Mockups of the navigation and the weather states were reviewed in the visual
companion (`.superpowers/brainstorm/`, not committed).

## 1. Floors

### Rule

- Repo key of a session: `repo`, else `cwdName`.
- A repo with 2 or more live sessions (status other than `stale`) gets its own floor.
- Every other session sits on floor 0, the shared floor.
- A `stale` session does not count towards a floor but is still shown: on its repo's
  floor if that floor exists, else on floor 0.
- Subagents are always on their session's floor.
- No delay: the floors follow the live session count at every change. A floor appears
  when its repo's second session arrives and disappears when it drops under 2.

### Daemon (`daemon/reduce.ts`)

- Pure `floorsOf(sessions)` returns the ordered floor list
  `[{ n: 0, repo: null }, { n: 1, repo: 'my-app' }, ...]`. Repo floors are ordered
  by the arrival time of their second live session and numbered 1..N with no gap:
  when a floor disappears, the floors above move down by one.
- `SessionView` gains `floor: number`, recomputed on every arrival, departure and
  move to or from `stale`.
- Seats are per floor: each floor has its own 16 seats in 4 islands.
  `seatFor(state, repo)` becomes `seatFor(state, floor, repo)` with the same logic
  restricted to that floor. A session that changes floor drops its seat and takes
  one on arrival. A full floor leaves the session standing, as a full room does
  today.
- The state sent to the page gains `floors: { n: number; repo: string | null; count: number }[]`.

### Page

- One floor is shown at a time, floor 0 by default. The last floor viewed is kept in
  `localStorage` (`openspace.floor`); if it no longer exists the page falls back to 0.
- **Mini building**, small, vertically centred on the right edge: one isometric slab
  per floor, stacked. The current floor is yellow. A slab turns orange with a raised
  hand when a session on that floor waits on a permission or just had a failed tool
  call. Hover shows the repo and the session count; click goes to that floor. This
  is the only visible floor control (no chevrons, no tabs).
- PageUp / PageDown move one floor, with no on-screen hint.
- **Viewer floor change**: the view slides up or down, about 300 ms.
- **Session floor change**: on the old floor the avatar walks to a lift drawn on a
  wall and disappears; on the new floor it comes out of the lift and walks to its
  seat. Reuses the existing walker paths with a `lift` point. A floor not on screen
  plays nothing.

### Tests

`floorsOf` (rule, ordering, compaction, stale sessions), per-floor seats, the
`floors` state, page floor choice and fallback, slab alert state.

## 2. Meeting rooms

### Detection (page only, no new data)

- A session is in a meeting while its main-thread tool (`tool`) is `Agent` (or
  `Task`, the older name) and it has at least one live subagent.
- It leaves as soon as either condition fails. Background subagents therefore never
  start a meeting: the session is not waiting on them.
- A permission asked during a meeting keeps the session at the table, with the raised
  hand and the orange slab as usual.

### Furniture

- New spot kind `meeting` next to `read`, `web`, `plan`, `coffee`: cells around a
  table, each facing it, plus a head-of-table cell.
- Repo floors: one 6-seat table on a rug in the free corner, a whiteboard on the wall.
- Floor 0: two 6-seat tables, since several solo sessions can wait on subagents at
  once.
- A meeting takes a whole table. With no free table, or more than 6 participants, the
  overflow stands around the table.

### Animation

- The session gets up, walks to the table and sits at the head. Its subagents leave
  their spots near the desk and sit around it, as mini avatars with their type tags.
- A subagent that starts during the meeting walks straight to the table. A subagent
  that ends vanishes from its chair, as it vanishes today.
- When the meeting ends, everyone walks back.
- Priority of destinations: meeting, then tool spots (`read`, `web`, `plan`), then
  coffee. A session in a meeting never goes for coffee.

### Tests

`inMeeting(session)`, table assignment (one per meeting, standing overflow), the
priority against tool spots and coffee, a permission during a meeting.

## 3. Weather from the usage quota

### Mod

- On each heartbeat the mod reads the quotas through the same mod API better-line
  uses (`usage().rateLimits`) and adds to `hb`:
  `limits?: { kind: 'five_hour' | 'seven_day'; pct: number; resetsAt?: number }[]`.
- A failed or empty read leaves the field out; it never breaks the heartbeat.
- Wire parsing clamps `pct` to 0..100 and accepts `resetsAt` only as a non-negative
  safe integer (ms epoch); other kinds are dropped.

### Daemon

- Each session keeps its last `limits` and when they arrived.
- The state gains `weather: { kind: 'five_hour' | 'seven_day'; pct: number; resetsAt?: number } | null`:
  the most used window across live (non-stale) sessions. Readings older than 10 min
  are ignored; a window whose `resetsAt` has passed counts as 0. No reading at all
  gives `null`.
- Taking the max across sessions covers sessions on different accounts
  (account-switch): the page shows the most constrained one.

### Page

- Pure `weatherOf(pct)`: `clear` under 50, `cloudy` 50 to under 75, `rain` 75 to
  under 90, `storm` 90 and over. `null` weather draws the sky as today, no chip.
- **Clouds** are drawn into the sky buffer (already redrawn only on light change or
  resize), more and darker as the weather worsens; the sun fades from `cloudy` on.
  Weather combines with the day cycle (darker clouds at night, rain still visible).
- **Rain**: an animated overlay of a few dozen diagonal drops for `rain` and `storm`.
- **Lightning** (`storm` only): one faint flash of about 120 ms at a random interval
  of 20 to 40 s, never more than one at a time.
- `prefers-reduced-motion`: no lightning, slow rain.
- **Chip** next to the brand, top left: `☀ 5h 23 % · ↻ 3h40` (icon by weather, `5h`
  or `7j` for the deciding window, percentage, time to reset). Grey up to `cloudy`,
  orange for `rain`, red for `storm`.
- **Debug**: `?usage=<0..100>` forces the percentage (page only), like `?time=`.

### Tests

Mod read and absent field on error; wire clamping; daemon max, stale readings, passed
reset, `null`; `weatherOf` thresholds; chip text; lightning pacing.

## 4. Floating detail panel

- The current `#panel` becomes a window moved by dragging its title bar
  (`.panel-head`). Pointer events (`pointerdown`, `setPointerCapture`,
  `pointermove`), so mouse and touch both work. Cursor `grab`, `grabbing` while
  dragging. Pressing the close button never starts a drag.
- Clamped so the title bar always stays on screen; re-clamped on window resize.
- Position kept in `localStorage` (`openspace.panel`). Double-click on the title bar
  resets it.
- Default position top left, under the brand and the weather chip, so it never covers
  the mini building when it opens (today it opens top right).
- The panel stacks above the mini building when dragged over it.
- Unchanged: click an avatar to open, close button or Escape to close, same content.

### Tests

Pure `clampPanel(pos, size, viewport)`, position read and write (missing or corrupt
value falls back to the default), reset on double-click.

## 5. Out of scope

Notifications, team grouping and message planes, CI lamps, git celebrations, token
counters, day replay (all discussed, not chosen). Clicking an avatar to focus its
terminal stays out: the page is read only.
