# openspace dynamic building Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the building follow the sessions: a floor per repo from its first session, 12 seats filled in order, only the occupied islands drawn, a lounge corner, floors that fall asleep after 5 idle minutes, glass-walled meeting rooms (a second one on demand, the hall as the overflow), arrivals and departures through the lift only. Ships as 0.7.0.

**Architecture:** The daemon keeps owning floors, seats and the asleep state: `floorsOf` is born at one session, `seatFor` takes the lowest free seat, `floorInfos` answers `asleep` from each session's idle time and rides on the existing `meta` patch. The page keeps owning avatars and cosmetic life: the meeting rule, the room assignment (a pure function, FIFO by arrival) and the hall trips live in `web/meeting.ts` and `web/scene.ts`; the drawing (occupied islands, lounge, glass rooms, dark floors) lives in `web/sprites.ts` behind a small pure fade clock (`web/fade.ts`) that animates nothing on page load or reconnect.

**Tech Stack:** Bun, TypeScript, canvas 2D (software `Painter` into an RGBA buffer), bun:test (daemon, shared, web, adapters), Claude Code mod tests (`claude plugin test`).

**Spec:** `docs/specs/2026-12-21-openspace-dynamic-building-design.md`.

---

## Conventions

- Every path and command is relative to the repository root. Run commands from there.
- Commits: Conventional Commits, no ticket id, no trailer of any kind (no `Co-Authored-By`, no `Claude-Session`). Never push.
- Prefix `rtk` on `bun test`, `bunx tsc`, `git`, `grep`. No shell variables, no `$(...)`. Single spec files need a leading `./` (`rtk bun test ./web/fade.spec.ts`), a bare `web/fade.spec.ts` is read as a filter.
- The machine overheats: run one gate at a time, never in a loop, and wait about a minute between two gates. Inside a task run the spec files the task names, then the suite once. Do not pass `--parallel`.
- Under load the pixel specs (`web/sprites.spec.ts`, 5 s default timeout per test) can time out although nothing is wrong: rerun that file alone with `rtk bun test ./web/sprites.spec.ts --timeout 60000` before suspecting the code.
- The repository is public: no personal names, home paths, emails or machine names in code, tests, docs or commit messages. Fake paths only.
- Prose rule: no em-dash anywhere (comma, colon, parentheses instead).
- Build Claude Code events inside the test body (`ev(...)` increments a module counter), never at `describe` time.
- Edit instructions below come in three forms, all exact. `Create` writes a whole file (replacing it when it exists, which is said). `Replace in ... with:` shows the text to find and its replacement. `Replace in ... from X up to Y:` replaces everything from the line that starts with X up to, not including, the line that starts with Y, by the code shown. Text that is not shown is not to be touched.
- Pixel assertions: where a test compares a colour or a brightness bound, the task says whether the bound was measured or is a guess. If a bound fails, measure the real value with a throwaway script before changing the bound.

## Gates

```bash
rtk bun test daemon shared web adapters
rtk bunx tsc --noEmit -p .
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
claude plugin test .
claude plugin validate .
```

`dist-ci/` is git-ignored. Baseline before this plan (0.6.0): `rtk bun test daemon shared web adapters` passes with 597 tests, `tsc` is clean, `validate` passes. Record the `claude plugin test .` count at the start of Task 1 and keep it: this plan adds no plugin test.

## Verified facts the tasks rely on

- `rtk bunx tsc --noEmit -p .` type-checks `hooks/`, `tests/` and what they import, which includes `shared/`. It does **not** include `daemon/`, `web/` or `adapters/`. The change to `FloorInfo` in `shared/wire.ts` is therefore seen by `tsc` through the hooks, but everything in `daemon/` and `web/` has no compiler safety net: the Bun specs are the net, and the task order below keeps each of them green.
- The canvas does not change. The room stays 16 by 17 cells (`RD` = 17), so `CANVAS_W` and `CANVAS_H` keep their values: the two rooms fit in the front strip by moving the tables one row down (Task 6), and the lounge takes the area of the old fourth island (Task 8).
- `seatFor` is the only place that decides a seat, and `reseat` is the only caller that gives one to a waiting session, so "no compaction" needs no code: a leaving session just frees its seat.
- `floorsOf` already runs on every `relayout`, so a floor born at one session needs no change in `reduce.ts`. A stale session keeps its `floor` and its `seat` (`relayout` does not clear them).
- Antigravity: a child conversation's `Stop` ends the agent, the root's `Stop` only ends the turn. A live child after the root `Stop` therefore reaches the page as an idle session with an agent, which the new meeting rule counts as a meeting. Codex's `collaborationwait_agent` is the tool name the spec gives for a Codex wait on subagents; it was not checked against a live Codex run.
- The reducer's turn end does not clear `agents` (only `/clear` does), which is what keeps a background subagent visible after its parent's turn ended.
- `meta()` in `daemon/server.ts` is recomputed on every ingest and on every sweep (5 s). A floor therefore falls asleep up to 5 s after `ASLEEP_MS`, never before, and wakes on the ingest of the turn start.
- `Painter` already has `alpha` blending and `tint` multiplies painted pixels: the fades and the dark floor need no new drawing primitive.

## Where the spec leaves a choice, and what this plan chose

- **Overflow and the standing cells.** The spec's rooms hold a meeting of at most 4 participants (a session plus at most 3 subagent homes) in 6 seats, so the standing overflow and the "seated" notion are removed (`STANDING`, `Slot.seated`, `pickTable`, `tablesOn`).
- **Waiting the longest** is the session's `arrivedAt` (the id breaks a tie). The order survives a page reload, which a page-side "waiting since" clock would not.
- **Hall furniture** (reception counter on the left wall, coffee bar on the right edge, football and ping-pong tables) and the lounge (sofa, low table, two plants) are placed by this plan; the spec names the pieces, not the cells. Their cells are blocked on every floor, drawn or not, so `walkable` is the same everywhere.
- **Asleep for a stale session** counts from its `idleSince` (the time it last stopped being busy), whatever it was doing when it fell silent.
- **Reduced motion.** A user with `prefers-reduced-motion` gets no fades (the page already has the flag).
- **Names.** The hall is called "hall" in the slab title (it was "shared floor"), and a sleeping floor says "asleep".

## Spec coverage

| Spec | Tasks |
|---|---|
| 1. Floors: hall, one floor at one session, born and gone with the sessions, order by birth, asleep after `ASLEEP_MS` | 2, 3 |
| 2. Seats: 12 seats, 3 islands, lowest free seat, no compaction, corridor past 12 | 1 |
| 3. Meeting rule (Claude Code, Codex, Antigravity, own tool means no meeting) | 4 |
| 3. Rooms: one room plus a second on demand, hall with two, fall back to a hall room by the lift, FIFO wait, a running meeting keeps its room, grace 2 s | 5, 6 (geometry), 9 (drawing) |
| 4. Page: occupied islands only, lounge, window instead of the door, lift-only arrivals and departures, glass rooms, dark asleep floors, fades, no animation on load, the small building | 6, 7, 8, 9, 10, 11 |
| 5. Wire: `FloorInfo.asleep` on the existing `meta` patch | 3 |
| 6. Tests | each task lists the tests it adds and the old ones it changes |
| 7. Version 0.7.0 and the live check | 12, 13 |

---

## File structure

**Created**

| File | Responsibility |
|---|---|
| `web/fade.ts` | `Fades`: a level between 0 and 1 for an island or a room that appears or goes, a first sight or a gap being at its state at once |
| `web/fade.spec.ts` | its tests |

**Modified**

| File | Change |
|---|---|
| `shared/wire.ts`, `shared/wire.spec.ts` | `SEATS` 12, `ISLANDS` 3, `FloorInfo.asleep` |
| `daemon/floors.ts`, `daemon/floors.spec.ts` | the hall, a floor at one session, `ASLEEP_MS`, `sleepSince`, `floorInfos(now)` |
| `daemon/reduce.ts`, `daemon/reduce.spec.ts` | `seatFor` takes the lowest free seat, `floorSession` |
| `daemon/server.ts`, `daemon/server.spec.ts` | `meta` carries `asleep` |
| `web/meeting.ts`, `web/meeting.spec.ts` | the meeting rule, `pickRoom`, `assignRooms`, `destOf` |
| `web/spots.ts`, `web/spots.spec.ts` | `STANDING` goes |
| `web/layout.ts`, `web/geometry.spec.ts` | three islands, rooms and their walls, `LIFT_CELL`, tables one row down, lounge, hall furniture; `DOOR_*` and `tablesOn` go |
| `web/scene.ts`, `web/scene.spec.ts` | rooms, hall trips, FIFO, arrivals and departures by the lift |
| `web/shadows.ts`, `web/shadows.spec.ts` | footprints by group, `buildMask(feet)` |
| `web/sprites.ts`, `web/sprites.spec.ts` | window, occupied islands, lounge, hall furniture, glass rooms, fades, asleep tint |
| `web/desk.ts`, `web/desk.spec.ts` | `screenMode(s, asleep)` |
| `web/floors.ts`, `web/floors.spec.ts`, `web/building.ts`, `web/style.css` | slab `asleep` |
| `web/main.ts` | `LIFT_POS`, `Fades`, `asleep` |
| `adapters/manifests.spec.ts`, `.claude-plugin/plugin.json`, `agents/codex/plugins/openspace/.codex-plugin/plugin.json`, `agents/antigravity/plugin.json` | 0.7.0 |
| `README.md` | floors, islands, meetings, limits |

---


### Task 1: Seats and 12 desks

Before touching anything, run `claude plugin test .` and note the number of passing tests: Task 13 compares against it.

**Files:**
- Modify: `shared/wire.ts` (SEATS 12, ISLANDS 3)
- Modify: `shared/wire.spec.ts`
- Modify: `daemon/reduce.ts` (seatFor takes the lowest free seat)
- Modify: `daemon/reduce.spec.ts`
- Modify: `web/layout.ts` (three island origins)
- Modify: `web/geometry.spec.ts`
- Modify: `web/spots.spec.ts` (title)
- Modify: `web/desk.spec.ts` (title)

**Existing tests that change, and why:**
- `shared/wire.spec.ts` "seats and islands": the constants are 12 and 3.
- `daemon/reduce.spec.ts` "a full floor leaves the session standing" fills 13 sessions, not 17. "the 17th session waits in the corridor" becomes the 13th session of a floor; the whole "seats by repo island" block (the island rules are gone) becomes "seats" with the lowest-free-seat rule; "an unplaced session does not take a freed seat" fills 12 seats instead of 16.
- `web/geometry.spec.ts`: twelve desks, three islands, three rugs, `rugRepos` returns three entries.

- [ ] **Step 1: Write the failing tests**

Replace in `shared/wire.spec.ts`:

```ts
describe('seats and islands', () => {
  test('16 seats in 4 islands of 4', () => {
    expect(SEATS).toBe(16)
    expect(ISLANDS).toBe(4)
    expect(ISLAND_SIZE).toBe(4)
    expect([0, 3, 4, 7, 8, 15].map(islandOf)).toEqual([0, 0, 1, 1, 2, 3])
  })
})
```

with:

```ts
describe('seats and islands', () => {
  test('12 seats in 3 islands of 4', () => {
    expect(SEATS).toBe(12)
    expect(ISLANDS).toBe(3)
    expect(ISLAND_SIZE).toBe(4)
    expect([0, 3, 4, 7, 8, 11].map(islandOf)).toEqual([0, 0, 1, 1, 2, 2])
  })
})
```

Replace in `daemon/reduce.spec.ts`:

```ts
import { PID_MAX, TASK_MAX, parseEvent, type Body, type WireEvent } from '../shared/wire'
```

with:

```ts
import { PID_MAX, TASK_MAX, islandOf, parseEvent, type Body, type WireEvent } from '../shared/wire'
```

Replace in `daemon/reduce.spec.ts`:

```ts
  test('the 17th session waits in the corridor and takes the first seat freed', () => {
    const st = emptyState()
    for (let p = 1; p <= 17; p++) feed(st, ev({ kind: 'session', cwdName: `s${p}`, repo: `r${p}` }, { pid: p }))
    expect(one(st, 17).seat).toBeNull()
    const fx = feed(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 5 }))
    expect(one(st, 17).seat).toBe(1)
    expect(fx.changed.has(17)).toBe(true)
  })
```

with:

```ts
  test('the 13th session of a floor waits in the corridor and takes the first seat freed', () => {
    const st = emptyState()
    for (let p = 1; p <= 13; p++) feed(st, ev({ kind: 'session', cwdName: 'mono', repo: 'mono' }, { pid: p }))
    expect(one(st, 13).seat).toBeNull()
    const fx = feed(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 5 }))
    expect(one(st, 13).seat).toBe(4)
    expect(fx.changed.has(13)).toBe(true)
  })
```

Replace in `daemon/reduce.spec.ts` from `describe('seats by repo island', () => {` up to `  test('the repo falls back to the folder name', () => {`:

```ts
describe('seats', () => {
  // a session of floor `floor` sitting on `seat`, built apart (own maps) and put in the state by hand
  const put = (st: State, pid: number, floor: number, seat: number | null): void => {
    const other = emptyState()
    feed(other, ev({ kind: 'session', cwdName: `p${pid}`, repo: `p${pid}` }, { pid }))
    st.sessions.set(pid, { ...one(other, pid), floor, seat })
  }
  test('a new session takes the lowest free seat of its floor', () => {
    const st = emptyState()
    expect(seatFor(st, 0)).toBe(0)
    for (const [pid, seat] of [[1, 0], [2, 1], [3, 3]] as const) put(st, pid, 0, seat)
    expect(seatFor(st, 0)).toBe(2)
    expect(seatFor(st, 1)).toBe(0)
  })
  test('the islands fill in order 0, 1, 2', () => {
    const st = emptyState()
    const order: (number | null)[] = []
    for (let pid = 1; pid <= 13; pid++) {
      const seat = seatFor(st, 0)
      order.push(seat)
      put(st, pid, 0, seat)
    }
    expect(order).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, null])
    expect(order.map((x) => (x === null ? null : islandOf(x)))).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, null])
  })
  test('a leaving session frees its seat and nobody moves to fill the gap', () => {
    const st = emptyState()
    for (let p = 1; p <= 6; p++) feed(st, ev({ kind: 'session', cwdName: 'mono', repo: 'mono' }, { pid: p }))
    const before = [1, 2, 3, 4, 5, 6].map((p) => one(st, p).seat)
    feed(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 2 }))
    expect([1, 3, 4, 5, 6].map((p) => one(st, p).seat)).toEqual(before.filter((_, i) => i !== 1))
    feed(st, ev({ kind: 'session', cwdName: 'mono', repo: 'mono' }, { pid: 7 }))
    expect(one(st, 7).seat).toBe(before[1] as number)
  })
  test('a full floor gives no seat', () => {
    const st = emptyState()
    for (let pid = 1; pid <= 12; pid++) put(st, pid, 0, pid - 1)
    expect(seatFor(st, 0)).toBeNull()
  })
  test('a session keeps its seat while idle and stale', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a', repo: 'a' }), ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'turn', phase: 'end' }))
    expect(one(st).seat).toBe(0)
    one(st).stale = true
    relayout(st, noEffects())
    expect(one(st).seat).toBe(0)
  })

```

Replace in `daemon/reduce.spec.ts`:

```ts
  test('an unplaced session does not take a freed seat before it is placed', () => {
    const st = emptyState()
    for (let p = 1; p <= 16; p++) join(st, p, `r${p}`)
    feed(st, ev({ kind: 'turn', phase: 'start' }, { pid: 99 }))
    feed(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 1 }))
    expect(one(st, 99).seat).toBeNull()
    feed(st, ev({ kind: 'hb', agents: [], turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'z', model: '', repo: 'z' }, { pid: 99 }))
    expect(one(st, 99).seat).toBe(0)
  })
```

with:

```ts
  test('an unplaced session does not take a freed seat before it is placed', () => {
    const st = emptyState()
    for (let p = 1; p <= 12; p++) feed(st, ev({ kind: 'session', cwdName: 'mono', repo: 'mono' }, { pid: p }))
    feed(st, ev({ kind: 'turn', phase: 'start' }, { pid: 99 }))
    feed(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 1 }))
    expect(one(st, 99).seat).toBeNull()
    feed(st, ev({ kind: 'hb', agents: [], turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'z', model: '', repo: 'mono' }, { pid: 99 }))
    expect(one(st, 99).seat).toBe(0)
  })
```

Replace in `daemon/reduce.spec.ts`:

```ts
  test('a full floor leaves the session standing, as a full room does', () => {
    const st = emptyState()
    for (let p = 1; p <= 17; p++) join(st, p, 'mono', 1000 + p)
    expect(st.sessions.size).toBe(17)
    expect([...st.sessions.values()].every((x) => x.floor === 1)).toBe(true)
    expect([...st.sessions.values()].filter((x) => x.seat === null).length).toBe(1)
  })
```

with:

```ts
  test('a full floor leaves the session standing, as a full room does', () => {
    const st = emptyState()
    for (let p = 1; p <= 13; p++) join(st, p, 'mono', 1000 + p)
    expect(st.sessions.size).toBe(13)
    expect([...st.sessions.values()].every((x) => x.floor === 1)).toBe(true)
    expect([...st.sessions.values()].filter((x) => x.seat === null).length).toBe(1)
  })
```

Replace in `web/geometry.spec.ts`:

```ts
  test('sixteen desks, none on the same cells', () => {
    expect(DESKS.length).toBe(16)
    const cells = DESKS.flatMap((d) => [`${d.gx},${d.gy}`, `${d.gx + 1},${d.gy}`])
    expect(new Set(cells).size).toBe(32)
  })
```

with:

```ts
  test('twelve desks, none on the same cells', () => {
    expect(DESKS.length).toBe(12)
    const cells = DESKS.flatMap((d) => [`${d.gx},${d.gy}`, `${d.gx + 1},${d.gy}`])
    expect(new Set(cells).size).toBe(24)
  })
```

Replace in `web/geometry.spec.ts`:

```ts
test('the four desks of an island form a 2 by 2 block, islands are apart', () => {
    for (let k = 0; k < 4; k++) {
```

with:

```ts
test('the four desks of an island form a 2 by 2 block, islands are apart', () => {
    for (let k = 0; k < 3; k++) {
```

Replace in `web/geometry.spec.ts`:

```ts
expect(DESKS[15]).toEqual({ gx: 12, gy: 11 })
```

with:

```ts
expect(DESKS[11]).toEqual({ gx: 5, gy: 11 })
```

Replace in `web/geometry.spec.ts`:

```ts
expect(r).toEqual(['a', 'c', null, null])
```

with:

```ts
expect(r).toEqual(['a', 'c', null])
```

Replace in `web/geometry.spec.ts`:

```ts
test('the four rugs are apart, inside the room, and cover their own desks', () => {
    expect(ISLAND_RECTS.length).toBe(4)
```

with:

```ts
test('the three rugs are apart, inside the room, and cover their own desks', () => {
    expect(ISLAND_RECTS.length).toBe(3)
```

Replace in `web/geometry.spec.ts`:

```ts
for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
```

with:

```ts
for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
```

Replace in `web/spots.spec.ts`:

```ts
test('all 16 seats: every home is walkable and reachable from the door'
```

with:

```ts
test('all 12 seats: every home is walkable and reachable from the door'
```

Replace in `web/desk.spec.ts`:

```ts
test('across the 16 desks every count and every item shows up'
```

with:

```ts
test('across the 12 desks every count and every item shows up'
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./shared/wire.spec.ts ./daemon/reduce.spec.ts ./web/geometry.spec.ts
```

Expected: FAIL. At the time of writing the run reports (the first lines):

```
(fail) seats and islands > 12 seats in 3 islands of 4
(fail) leaving, seats and messages > the 13th session of a floor waits in the corridor and takes the first seat freed
(fail) seats > a new session takes the lowest free seat of its floor
(fail) seats > the islands fill in order 0, 1, 2
(fail) seats > a full floor gives no seat
(fail) floors > a full floor leaves the session standing, as a full room does
(and 3 more)
```

- [ ] **Step 3: Implement**

Replace in `shared/wire.ts`:

```ts
export const SEATS = 16
export const ISLANDS = 4
```

with:

```ts
export const SEATS = 12
export const ISLANDS = 3
```

Replace in `daemon/reduce.ts`:

```ts
import { ISLAND_SIZE, ISLANDS, MAX_SESSIONS, PID_MAX, SEATS, islandOf, type AgentKind
```

with:

```ts
import { MAX_SESSIONS, PID_MAX, SEATS, type AgentKind
```

Replace in `daemon/reduce.ts` from `// A new session sits in an island already used by its repo` up to `function nameFor(`:

```ts
// A new session takes the lowest free seat of its floor, so the islands fill in order; null when the floor is full. A leaving session leaves a gap: nobody moves to fill it.
export function seatFor(state: State, floor: number): number | null {
  const used = new Set<number>()
  for (const s of state.sessions.values()) if (s.seat !== null && s.floor === floor) used.add(s.seat)
  for (let i = 0; i < SEATS; i++) if (!used.has(i)) return i
  return null
}

```

Replace in `daemon/reduce.ts`:

```ts
const seat = seatFor(state, s.floor, s.repo)
```

with:

```ts
const seat = seatFor(state, s.floor)
```

Replace in `web/layout.ts`:

```ts
// The room: 16x17 cells, 16 desks in four islands of 2 by 2, a door on the left wall, decor along the walls.
```

with:

```ts
// The room: 16x17 cells, 12 desks in three islands of 2 by 2, a door on the left wall, decor along the walls.
```

Replace in `web/layout.ts`:

```ts
// Top-left desk of each island: 0 and 1 on the back row, 2 and 3 in front.
export const ISLAND_ORIGINS: Desk[] = [{ gx: 3, gy: 2 }, { gx: 10, gy: 2 }, { gx: 3, gy: 8 }, { gx: 10, gy: 8 }]
```

with:

```ts
// Top-left desk of each island: 0 and 1 on the back row, 2 in front on the left.
export const ISLAND_ORIGINS: Desk[] = [{ gx: 3, gy: 2 }, { gx: 10, gy: 2 }, { gx: 3, gy: 8 }]
```

- [ ] **Step 4: Run the suite and see it pass**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, nothing failing.

- [ ] **Step 5: Commit**

```bash
rtk git add shared/wire.ts shared/wire.spec.ts daemon/reduce.ts daemon/reduce.spec.ts web/layout.ts web/geometry.spec.ts web/spots.spec.ts web/desk.spec.ts
rtk git commit -m "feat: 12 seats in three islands, filled in order"
```

### Task 2: Daemon floors: the hall and one floor per repo

**Files:**
- Modify: `daemon/floors.ts` (floorsOf, floorFor)
- Modify: `daemon/floors.spec.ts`
- Modify: `daemon/reduce.spec.ts`

**Existing tests that change, and why:**
- `daemon/floors.spec.ts` "floor 0 alone while no repo has two live sessions", "a repo with two live sessions gets a floor", the birth-order and teardown tests, "a stale session does not make a floor": the threshold is one session, and a stale session counts.
- `daemon/reduce.spec.ts` "floors": the floor is born with the first session (the old "second session" tests become "first session"), a stale session keeps its floor and its seat; "floor teardown on a stale session" is folded into "floor numbers stay while their repo lives" (a stale repo keeps its place); "a placed session keeps its seat when its repo changes" becomes "moves to the floor of its new repo".

- [ ] **Step 1: Write the failing tests**

Replace in `daemon/floors.spec.ts` from `describe('floorsOf', () => {` up to `  test('floorInfos counts every session on its floor, stale ones too', () => {`:

```ts
describe('floorsOf', () => {
  test('the hall alone while there is no session, and it is always there', () => {
    expect(floorsOf([])).toEqual([{ n: 0, repo: null }])
  })
  test('a repo gets a floor with its first live session', () => {
    expect(floorsOf([s('a', 1)])).toEqual([{ n: 0, repo: null }, { n: 1, repo: 'a' }])
    expect(floorsOf([s('a', 1), s('a', 2), s('b', 3)])).toEqual([{ n: 0, repo: null }, { n: 1, repo: 'a' }, { n: 2, repo: 'b' }])
  })
  test('floors are ordered by the arrival of the first session of the repo and numbered with no gap', () => {
    const fl = floorsOf([s('a', 1), s('b', 2), s('b', 5), s('a', 9)])
    expect(fl.map((f) => f.repo)).toEqual([null, 'a', 'b'])
    expect(fl.map((f) => f.n)).toEqual([0, 1, 2])
  })
  test('when a floor goes the ones above move down', () => {
    const all = [s('a', 1), s('b', 2), s('c', 5)]
    expect(floorsOf(all.filter((x) => x.repo !== 'a')).map((f) => f.repo)).toEqual([null, 'b', 'c'])
    expect(floorsOf(all.filter((x) => x.repo !== 'b')).map((f) => f.repo)).toEqual([null, 'a', 'c'])
  })
  test('a stale session keeps its floor: it counts like a live one', () => {
    expect(floorsOf([s('a', 1, true)])).toEqual([{ n: 0, repo: null }, { n: 1, repo: 'a' }])
    const fl = floorsOf([s('a', 1), s('a', 2, true)])
    expect(floorFor(fl, s('a', 2, true))).toBe(1)
  })
  test('the floor goes with the last session of the repo, stale or not', () => {
    const born = new Map<string, number>()
    floorsOf([s('a', 1), s('a', 2, true)], born)
    expect(floorsOf([s('a', 2, true)], born).map((f) => f.repo)).toEqual([null, 'a'])
    expect(floorsOf([], born)).toEqual([{ n: 0, repo: null }])
    expect(born.size).toBe(0)
  })
  test('a floor keeps its place while its repo lives, even when its oldest session leaves', () => {
    const born = new Map<string, number>()
    floorsOf([s('a', 1), s('b', 2), s('a', 3)], born)
    expect(floorsOf([s('b', 2), s('a', 3)], born).map((f) => f.repo)).toEqual([null, 'a', 'b'])
  })
  test('the repo key is the repo, else the folder name; a session with neither is in the hall', () => {
    expect(repoKey({ repo: 'mono', cwdName: 'app' })).toBe('mono')
    expect(repoKey({ repo: '', cwdName: 'app' })).toBe('app')
    const fl = floorsOf([{ repo: '', cwdName: 'x', arrivedAt: 1, stale: false }, { repo: '', cwdName: '', arrivedAt: 2, stale: false }])
    expect(fl.map((f) => f.repo)).toEqual([null, 'x'])
    expect(floorFor(fl, { repo: '', cwdName: '' })).toBe(0)
  })

```

Replace in `daemon/floors.spec.ts`:

```ts
  test('floorInfos counts every session on its floor, stale ones too', () => {
    const all = [s('a', 1), s('a', 2), s('a', 3, true), s('b', 4)]
    expect(floorInfos(floorsOf(all), all)).toEqual([{ n: 0, repo: null, count: 1 }, { n: 1, repo: 'a', count: 3 }])
  })
```

with:

```ts
  test('floorInfos counts every session on its floor, stale ones too, the hall included', () => {
    const all = [s('a', 1), s('a', 2), s('a', 3, true), s('b', 4), { repo: '', cwdName: '', arrivedAt: 5, stale: false }]
    expect(floorInfos(floorsOf(all), all)).toEqual([{ n: 0, repo: null, count: 1 }, { n: 1, repo: 'a', count: 3 }, { n: 2, repo: 'b', count: 1 }])
  })
```

Replace in `daemon/reduce.spec.ts`:

```ts
  test('a placed session keeps its seat when its repo changes', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a', repo: 'a' }))
    feed(st, ev({ kind: 'session', cwdName: 'b', repo: 'b' }, { pid: 2 }))
    feed(st, ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '', repo: 'b' }))
    expect(one(st).seat).toBe(0)
    expect(one(st).repo).toBe('b')
  })
```

with:

```ts
  test('a session whose repo changes moves to the floor of its new repo and takes a seat there', () => {
    const st = emptyState()
    for (const r of ['a', 'b', 'c']) feed(st, ev({ kind: 'session', cwdName: r, repo: r }, { pid: r.charCodeAt(0) - 96 }))
    expect([1, 2, 3].map((p) => one(st, p).floor)).toEqual([1, 2, 3])
    feed(st, ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'c', model: '', repo: 'a' }, { pid: 3 }))
    expect(one(st, 3).repo).toBe('a')
    expect(one(st, 3).floor).toBe(1)
    expect(one(st, 3).seat).toBe(1)
    expect(one(st, 1).seat).toBe(0)
  })
```

Replace in `daemon/reduce.spec.ts` from `describe('floors', () => {` up to `describe('limits on the heartbeat', () => {`:

```ts
describe('floors', () => {
  const join = (st: State, pid: number, repo: string, now: number) => reduce(st, ev({ kind: 'session', cwdName: repo, repo }, { pid }), now)
  test('two Antigravity conversations without a workspace both stay in the hall, named from the label', () => {
    const st = emptyState()
    const scratch = (sid: string) => ev({ kind: 'session', cwdName: '', label: 'antigravity' }, { agent: 'antigravity', pid: 901, sid })
    feed(st, scratch('g1'), scratch('g2'))
    const all = [...st.sessions.values()]
    expect(all.map((s) => s.repo)).toEqual(['', ''])
    expect(all.map((s) => view(s).floor)).toEqual([0, 0])
    expect(all.map((s) => s.displayName)).toEqual(['antigravity', 'antigravity #2'])
    expect(all.map((s) => s.placed)).toEqual([true, true])
    expect(all.map((s) => s.seat)).toEqual([0, 1])
  })
  test('a repo gets its floor with its first session, seated at seat 0', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    expect(view(one(st, 1)).floor).toBe(1)
    expect(one(st, 1).seat).toBe(0)
  })
  test('a second session of the repo joins the floor and moves nobody', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    join(st, 2, 'mono', 2000)
    expect([one(st, 1), one(st, 2)].map((x) => view(x).floor)).toEqual([1, 1])
    expect([one(st, 1).seat, one(st, 2).seat]).toEqual([0, 1])
  })
  test('another repo is another floor, with its own seats', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    join(st, 2, 'mono', 2000)
    join(st, 3, 'solo', 3000)
    expect(view(one(st, 3)).floor).toBe(2)
    expect(one(st, 3).seat).toBe(0)
  })
  test('the floor goes with the last session of the repo', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    join(st, 2, 'mono', 2000)
    reduce(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 2 }), 3000)
    expect(view(one(st, 1)).floor).toBe(1)
    expect(one(st, 1).seat).toBe(0)
    expect(st.floorBorn.has('mono')).toBe(true)
    reduce(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 1 }), 4000)
    expect(st.floorBorn.has('mono')).toBe(false)
  })
  test('a stale session keeps its floor and its seat', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    join(st, 2, 'mono', 2000)
    one(st, 2).stale = true
    relayout(st, noEffects())
    expect([one(st, 1), one(st, 2)].map((x) => view(x).floor)).toEqual([1, 1])
    expect([one(st, 1).seat, one(st, 2).seat]).toEqual([0, 1])
  })
  test('a full floor leaves the session standing, as a full room does', () => {
    const st = emptyState()
    for (let p = 1; p <= 13; p++) join(st, p, 'mono', 1000 + p)
    expect(st.sessions.size).toBe(13)
    expect([...st.sessions.values()].every((x) => x.floor === 1)).toBe(true)
    expect([...st.sessions.values()].filter((x) => x.seat === null).length).toBe(1)
  })
  test('a floor change shows in the patch of every moved session', () => {
    const st = emptyState()
    join(st, 1, 'a', 1000)
    join(st, 2, 'b', 2000)
    expect([1, 2].map((p) => one(st, p).floor)).toEqual([1, 2])
    const fx = noEffects()
    reduce(st, ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '', repo: 'b' }, { pid: 1 }), 3000, fx)
    const out = patches(st, fx).flatMap((p) => (p.kind === 'session' ? [p.session.id + ':' + p.session.floor] : []))
    expect(out.sort()).toEqual(['1:1', '2:1'])
  })
})

describe('floor numbers stay while their repo lives', () => {
  const join = (st: State, pid: number, repo: string, now: number) => reduce(st, ev({ kind: 'session', cwdName: repo, repo }, { pid }), now)
  const floorOfPid = (st: State, pid: number) => one(st, pid).floor
  test('an older session leaving does not swap two floors', () => {
    const st = emptyState()
    join(st, 1, 'a', 1000)
    join(st, 2, 'a', 2000)
    join(st, 3, 'b', 3000)
    join(st, 4, 'b', 4000)
    join(st, 5, 'a', 5000)
    expect([2, 4].map((p) => floorOfPid(st, p))).toEqual([1, 2])
    reduce(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 1 }), 6000)
    expect([2, 3, 4, 5].map((p) => floorOfPid(st, p))).toEqual([1, 2, 2, 1])
  })
  test('a repo that is gone and comes back gets a fresh birth, above the others', () => {
    const st = emptyState()
    join(st, 1, 'a', 1000)
    join(st, 2, 'b', 3000)
    reduce(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 1 }), 5000)
    expect(floorOfPid(st, 2)).toBe(1)
    join(st, 5, 'a', 6000)
    expect([2, 5].map((p) => floorOfPid(st, p))).toEqual([1, 2])
  })
  test('a stale session does not move its floor: a repo of stale sessions keeps its place in birth order', () => {
    const st = emptyState()
    join(st, 1, 'a', 1000)
    join(st, 2, 'a', 2000)
    join(st, 3, 'b', 3000)
    join(st, 4, 'b', 4000)
    expect([1, 2, 3, 4].map((p) => floorOfPid(st, p))).toEqual([1, 1, 2, 2])
    one(st, 1).stale = true
    one(st, 2).stale = true
    relayout(st, noEffects())
    expect([1, 2, 3, 4].map((p) => floorOfPid(st, p))).toEqual([1, 1, 2, 2])
    join(st, 2, 'a', 5000)
    expect(one(st, 2).stale).toBe(false)
    expect([1, 2, 3, 4].map((p) => floorOfPid(st, p))).toEqual([1, 1, 2, 2])
  })
})

```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./daemon/floors.spec.ts ./daemon/reduce.spec.ts
```

Expected: FAIL. At the time of writing the run reports (the first lines):

```
(fail) floorsOf > a repo gets a floor with its first live session
(fail) floorsOf > floors are ordered by the arrival of the first session of the repo and numbered with no gap
(fail) floorsOf > when a floor goes the ones above move down
(fail) floorsOf > a stale session keeps its floor: it counts like a live one
(fail) floorsOf > the floor goes with the last session of the repo, stale or not
(fail) floorsOf > a floor keeps its place while its repo lives, even when its oldest session leaves
(and 6 more)
```

- [ ] **Step 3: Implement**

Replace in `daemon/floors.ts`:

```ts
// Floors: a repo with two or more live sessions gets its own floor above the shared floor 0. Sessions in, floors out; the only side effect is the `born` map it is given.
```

with:

```ts
// Floors: floor 0 is the hall (sessions without a repo); every repo with at least one live session, stale ones included, has its own floor above it. Sessions in, floors out; the only side effect is the `born` map it is given.
```

Replace in `daemon/floors.ts` from `// Repo floors are ordered by their birth` up to `// A stale session sits on its repo floor`:

```ts
// Repo floors are ordered by their birth (the arrival of the first session of the repo) and numbered 1..N with no gap.
// `born` is the daemon's memory of births: filled when a repo gets its first session, dropped when its last one is gone, so a floor keeps its place while its repo lives.
export function floorsOf(sessions: Iterable<FloorSession>, born: Map<string, number> = new Map()): Floor[] {
  const first = new Map<string, number>()
  for (const s of sessions) {
    const k = repoKey(s)
    if (k === '') continue
    const at = first.get(k)
    if (at === undefined || s.arrivedAt < at) first.set(k, s.arrivedAt)
  }
  for (const repo of [...born.keys()]) if (!first.has(repo)) born.delete(repo)
  for (const [repo, at] of first) if (!born.has(repo)) born.set(repo, at)
  const repos = [...born].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))
  return [{ n: 0, repo: null }, ...repos.map(([repo], i) => ({ n: i + 1, repo }))]
}

```

Replace in `daemon/floors.ts`:

```ts
// A stale session sits on its repo floor when there is one, else on floor 0.
```

with:

```ts
// A session sits on the floor of its repo; one with no repo and no folder is in the hall.
```

`floorsOf` already runs on every `relayout`, so `reduce.ts` needs no change: sessions are placed on `floorFor`, seated by `seatFor` (Task 1), and the `born` map follows the repos that still have a session.


- [ ] **Step 4: Run the suite and see it pass**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, nothing failing.

- [ ] **Step 5: Commit**

```bash
rtk git add daemon/floors.ts daemon/floors.spec.ts daemon/reduce.spec.ts
rtk git commit -m "feat(daemon): a repo floor is born with its first session, the hall is floor 0"
```

### Task 3: Asleep floors in the daemon

**Files:**
- Modify: `shared/wire.ts` (FloorInfo.asleep)
- Modify: `daemon/floors.ts` (ASLEEP_MS, sleepSince, floorInfos(now))
- Modify: `daemon/floors.spec.ts`
- Modify: `daemon/reduce.ts` (floorSession)
- Modify: `daemon/reduce.spec.ts`
- Modify: `daemon/server.ts` (meta carries asleep)
- Modify: `daemon/server.spec.ts`
- Modify: `web/main.ts` (initial floors)

**Existing tests that change, and why:**
- `daemon/floors.spec.ts` "floorInfos counts every session": takes a `now` and answers `asleep`.
- `daemon/server.spec.ts` "/state carries the floors and the weather" and the meta patch test: every floor now carries `asleep:false`.

- [ ] **Step 1: Write the failing tests**

Replace in `daemon/floors.spec.ts`:

```ts
import { floorInfos, floorFor, floorsOf, repoKey, type FloorSession } from './floors'
```

with:

```ts
import { ASLEEP_MS, floorInfos, floorFor, floorsOf, repoKey, type FloorSession } from './floors'
```

Replace in `daemon/floors.spec.ts`:

```ts
  test('floorInfos counts every session on its floor, stale ones too, the hall included', () => {
    const all = [s('a', 1), s('a', 2), s('a', 3, true), s('b', 4), { repo: '', cwdName: '', arrivedAt: 5, stale: false }]
    expect(floorInfos(floorsOf(all), all)).toEqual([{ n: 0, repo: null, count: 1 }, { n: 1, repo: 'a', count: 3 }, { n: 2, repo: 'b', count: 1 }])
  })
```

with:

```ts
  test('floorInfos counts every session on its floor, stale ones too, the hall included', () => {
    const all = [s('a', 1), s('a', 2), s('a', 3, true), s('b', 4), { repo: '', cwdName: '', arrivedAt: 5, stale: false }]
    expect(floorInfos(floorsOf(all), all, 0)).toEqual([{ n: 0, repo: null, count: 1, asleep: false }, { n: 1, repo: 'a', count: 3, asleep: false }, { n: 2, repo: 'b', count: 1, asleep: false }])
  })
```

Replace in `daemon/floors.spec.ts`:

```ts
    expect(floorInfos(floorsOf(all), all, 0)).toEqual([{ n: 0, repo: null, count: 1, asleep: false }, { n: 1, repo: 'a', count: 3, asleep: false }, { n: 2, repo: 'b', count: 1, asleep: false }])
  })
})
```

with:

```ts
    expect(floorInfos(floorsOf(all), all, 0)).toEqual([{ n: 0, repo: null, count: 1, asleep: false }, { n: 1, repo: 'a', count: 3, asleep: false }, { n: 2, repo: 'b', count: 1, asleep: false }])
  })
})

describe('asleep floors', () => {
  const z = (repo: string, sleepSince: number | null, stale = false): FloorSession => ({ repo, cwdName: repo, arrivedAt: 1, stale, sleepSince })
  const asleep = (all: FloorSession[], now: number) => floorInfos(floorsOf(all), all, now).map((f) => f.asleep)
  test('a floor sleeps once every session on it has been idle for ASLEEP_MS', () => {
    const all = [z('a', 1000), z('a', 2000)]
    expect(asleep(all, 1000 + ASLEEP_MS)).toEqual([false, false])
    expect(asleep(all, 2000 + ASLEEP_MS - 1)).toEqual([false, false])
    expect(asleep(all, 2000 + ASLEEP_MS)).toEqual([false, true])
  })
  test('one busy session keeps the floor awake, and the next turn start wakes it', () => {
    expect(asleep([z('a', 0), z('a', null)], 10 * ASLEEP_MS)).toEqual([false, false])
    expect(asleep([z('a', 0)], 10 * ASLEEP_MS)).toEqual([false, true])
    expect(asleep([z('a', null)], 10 * ASLEEP_MS)).toEqual([false, false])
  })
  test('a stale session counts as idle from its idle time', () => {
    expect(asleep([z('a', 0, true)], ASLEEP_MS)).toEqual([false, true])
    expect(asleep([z('a', 0), z('a', 0, true)], ASLEEP_MS)).toEqual([false, true])
  })
  test('floors sleep one by one, and the hall never sleeps', () => {
    expect(asleep([z('a', 0), z('b', null)], ASLEEP_MS)).toEqual([false, true, false])
    const hall: FloorSession = { repo: '', cwdName: '', arrivedAt: 1, stale: false, sleepSince: 0 }
    expect(floorInfos(floorsOf([hall]), [hall], 10 * ASLEEP_MS)).toEqual([{ n: 0, repo: null, count: 1, asleep: false }])
  })
})
```

Replace in `daemon/reduce.spec.ts`:

```ts
import { MAX_SESSIONS, emptyState, noEffects, patches, reduce, relayout, resolveTo, seatFor, statusOf, view,
```

with:

```ts
import { MAX_SESSIONS, emptyState, floorSession, noEffects, patches, reduce, relayout, resolveTo, seatFor, statusOf, view,
```

Replace in `daemon/reduce.spec.ts`:

```ts
describe('limits on the heartbeat', () => {
```

with:

```ts
describe('floorSession', () => {
  test('a busy session never sleeps, an idle or stale one sleeps from its idle time', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a', repo: 'a' }), 1000)
    expect(floorSession(one(st)).sleepSince).toBe(1000)
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 2000)
    expect(floorSession(one(st)).sleepSince).toBeNull()
    reduce(st, ev({ kind: 'turn', phase: 'end' }), 5000)
    expect(floorSession(one(st)).sleepSince).toBe(5000)
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 6000)
    one(st).stale = true
    expect(floorSession(one(st)).sleepSince).toBe(one(st).idleSince)
  })
})

describe('limits on the heartbeat', () => {
```

Replace in `daemon/server.spec.ts`:

```ts
import { startServer } from './server'
```

with:

```ts
import { ASLEEP_MS } from './floors'
import { startServer } from './server'
```

Replace in `daemon/server.spec.ts`:

```ts
expect(j.floors).toEqual([{ n: 0, repo: null, count: 0 }, { n: 1, repo: 'mono', count: 2 }])
```

with:

```ts
expect(j.floors).toEqual([{ n: 0, repo: null, count: 0, asleep: false }, { n: 1, repo: 'mono', count: 2, asleep: false }])
```

Replace in `daemon/server.spec.ts`:

```ts
'"floors":[{"n":0,"repo":null,"count":0},{"n":1,"repo":"mono","count":2}]'
```

with:

```ts
'"floors":[{"n":0,"repo":null,"count":0,"asleep":false},{"n":1,"repo":"mono","count":2,"asleep":false}]'
```

Replace in `daemon/server.spec.ts`:

```ts
    await reader.cancel()
  })
})
```

with:

```ts
    await reader.cancel()
  })

  test('a floor is asleep after ASLEEP_MS of idle, in /state and in a meta patch, and wakes with a turn start', async () => {
    let t = 1_000_000
    const pub = mkdtempSync(join(tmpdir(), 'os-pub-'))
    const clocked = startServer({ port: 0, token: TOKEN, publicDir: pub, alive: () => true, sweepMs: 60_000, pingMs: 60_000, now: () => t })
    const url = `http://127.0.0.1:${clocked.server.port}`
    const send = (body: unknown) => fetch(`${url}/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': TOKEN }, body: JSON.stringify(body) })
    const asleepOf = async () => ((await (await fetch(`${url}/state`, { headers: cookie })).json()) as any).floors.map((f: any) => f.asleep)
    try {
      await send([ev({ kind: 'session', cwdName: 'a', repo: 'mono' })])
      expect(await asleepOf()).toEqual([false, false])
      t += ASLEEP_MS + 1
      expect(await asleepOf()).toEqual([false, true])
      const res = await fetch(`${url}/events`, { headers: cookie })
      const reader = res.body!.getReader()
      await send([ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', repo: 'mono', model: 'm' })])
      expect(await readUntil(reader, '"asleep":true')).toContain('"count":1,"asleep":true')
      await send([ev({ kind: 'turn', phase: 'start' })])
      expect(await readUntil(reader, '"count":1,"asleep":false')).toContain('"count":1,"asleep":false')
      expect(await asleepOf()).toEqual([false, false])
      await reader.cancel()
    } finally {
      clocked.stop()
    }
  })
})
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./daemon/floors.spec.ts ./daemon/reduce.spec.ts ./daemon/server.spec.ts
```

Expected: FAIL. At the time of writing the run reports (the first lines):

```
SyntaxError: Export named 'ASLEEP_MS' not found in module 'daemon/floors.ts'.
SyntaxError: Export named 'floorSession' not found in module 'daemon/reduce.ts'.
```

- [ ] **Step 3: Implement**

Replace in `shared/wire.ts`:

```ts
export type FloorInfo = { n: number; repo: string | null; count: number } // floor 0 is shared (repo null)
```

with:

```ts
export type FloorInfo = { n: number; repo: string | null; count: number; asleep: boolean } // floor 0 is the hall (repo null), it never sleeps
```

Replace in `daemon/floors.ts`:

```ts
export type FloorSession = { repo: string; cwdName: string; arrivedAt: number; stale: boolean }
```

with:

```ts
// sleepSince: since when the session is idle or stale (ms epoch), null while it is busy; only floorInfos reads it
export type FloorSession = { repo: string; cwdName: string; arrivedAt: number; stale: boolean; sleepSince?: number | null }
```

Replace in `daemon/floors.ts`:

```ts
export const repoKey =
```

with:

```ts
export const ASLEEP_MS = 5 * 60_000 // a repo floor sleeps once every session on it has been idle or stale this long

export const repoKey =
```

Replace in `daemon/floors.ts`:

```ts
export function floorInfos(floors: readonly Floor[], sessions: Iterable<FloorSession>): FloorInfo[] {
  const count = new Map<number, number>()
  for (const s of sessions) {
    const n = floorFor(floors, s)
    count.set(n, (count.get(n) ?? 0) + 1)
  }
  return floors.map((f) => ({ n: f.n, repo: f.repo, count: count.get(f.n) ?? 0 }))
}
```

with:

```ts
// asleep: a repo floor whose sessions have all been idle or stale for ASLEEP_MS. It wakes with the first turn start (sleepSince goes back to null). The hall never sleeps.
export function floorInfos(floors: readonly Floor[], sessions: Iterable<FloorSession>, now: number): FloorInfo[] {
  const count = new Map<number, number>()
  const awake = new Set<number>()
  for (const s of sessions) {
    const n = floorFor(floors, s)
    count.set(n, (count.get(n) ?? 0) + 1)
    if (s.sleepSince == null || now - s.sleepSince < ASLEEP_MS) awake.add(n)
  }
  return floors.map((f) => ({ n: f.n, repo: f.repo, count: count.get(f.n) ?? 0, asleep: f.n !== 0 && !awake.has(f.n) }))
}
```

Replace in `daemon/reduce.ts`:

```ts
import { floorFor, floorsOf } from './floors'
```

with:

```ts
import { floorFor, floorsOf, type FloorSession } from './floors'
```

Replace in `daemon/reduce.ts`:

```ts
// A new session takes the lowest free seat of its floor
```

with:

```ts
// What the floors need of a session. A stale session is asleep-eligible from its idle time whatever it was doing when it fell silent.
export const floorSession = (s: Session): FloorSession => ({ repo: s.repo, cwdName: s.cwdName, arrivedAt: s.arrivedAt, stale: s.stale, sleepSince: s.stale || !busy(s) ? s.idleSince : null })

// A new session takes the lowest free seat of its floor
```

Replace in `daemon/server.ts`:

```ts
import { emptyState, noEffects, patches, reduce, view, type State } from './reduce'
```

with:

```ts
import { emptyState, floorSession, noEffects, patches, reduce, view, type State } from './reduce'
```

Replace in `daemon/server.ts`:

```ts
floorInfos(floorsOf(state.sessions.values(), new Map(state.floorBorn)), state.sessions.values())
```

with:

```ts
floorInfos(floorsOf(state.sessions.values(), new Map(state.floorBorn)), [...state.sessions.values()].map(floorSession), now())
```

Replace in `web/main.ts`:

```ts
let floors: FloorInfo[] = [{ n: 0, repo: null, count: 0 }]
```

with:

```ts
let floors: FloorInfo[] = [{ n: 0, repo: null, count: 0, asleep: false }]
```

A floor is asleep when none of its sessions is busy, or idle for less than `ASLEEP_MS`. A stale session counts as idle from its `idleSince`. The hall never sleeps. `meta()` is recomputed on every ingest and on every sweep (5 s), so a floor falls asleep up to 5 s late, never early, and wakes on the ingest of the turn start.


- [ ] **Step 4: Run the suite and see it pass**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, nothing failing.

- [ ] **Step 5: Commit**

```bash
rtk git add shared/wire.ts daemon/floors.ts daemon/floors.spec.ts daemon/reduce.ts daemon/reduce.spec.ts daemon/server.ts daemon/server.spec.ts web/main.ts
rtk git commit -m "feat(daemon): a repo floor falls asleep after five idle minutes"
```

### Task 4: The meeting rule

**Files:**
- Modify: `web/meeting.ts` (inMeeting)
- Modify: `web/meeting.spec.ts`
- Modify: `web/scene.spec.ts`

**Existing tests that change, and why:**
- `web/meeting.spec.ts` "inMeeting": a session with live subagents and no tool of its own is in a meeting (Claude Code idle with a background subagent, Antigravity child after the root stopped), so is one that waits on `Agent`, `Task` or `collaborationwait_agent`; a tool of its own sends it back to its desk.
- `web/scene.spec.ts`: the fixtures that gave an owner subagents and no tool (so, before, no meeting) now give it `Bash`, so they keep testing what they tested: the subagent walkers, "subagents of a leaving owner", the end of a meeting, and "a standing meeting takes a table when one frees". "a subagent tool counts only while the owner is working" now says what it always meant: an owner that waits for its subagents holds a meeting, and one that works on its own does not.

- [ ] **Step 1: Write the failing tests**

Replace in `web/meeting.spec.ts`:

```ts
const s = (over: object = {}) => ({ status: 'working' as const, tool: 'Agent', agents: ag, ...over })
```

with:

```ts
const s = (over: object = {}) => ({ status: 'idle' as const, tool: undefined as string | undefined, agents: ag, ...over })
```

Replace in `web/meeting.spec.ts`:

```ts
describe('inMeeting', () => {
  test('the main thread runs Agent (or Task) and at least one subagent is live', () => {
    expect(inMeeting(s())).toBe(true)
    expect(inMeeting(s({ tool: 'Task' }))).toBe(true)
  })
  test('no subagent, another tool, or a stale session: not a meeting (a background subagent never starts one)', () => {
    expect(inMeeting(s({ agents: [] }))).toBe(false)
    expect(inMeeting(s({ tool: 'Read' }))).toBe(false)
    expect(inMeeting(s({ tool: undefined }))).toBe(false)
    expect(inMeeting(s({ status: 'stale' }))).toBe(false)
  })
  test('a permission asked during the meeting keeps it', () => expect(inMeeting(s({ status: 'waiting_perm' }))).toBe(true))
})
```

with:

```ts
describe('inMeeting', () => {
  test('Claude Code: the turn ended and a background subagent still runs', () => {
    expect(inMeeting(s())).toBe(true)
  })
  test('the main thread waits on Agent or Task with a live subagent', () => {
    expect(inMeeting(s({ status: 'working', tool: 'Agent' }))).toBe(true)
    expect(inMeeting(s({ status: 'working', tool: 'Task' }))).toBe(true)
  })
  test('Codex: a session in collaborationwait_agent with a live subagent', () => {
    expect(inMeeting(s({ status: 'working', tool: 'collaborationwait_agent' }))).toBe(true)
  })
  test('Antigravity: the root stopped and its child conversation still runs, which looks like Claude Code idle with an agent', () => {
    expect(inMeeting(s({ status: 'idle', tool: undefined }))).toBe(true)
  })
  test('a tool of its own, with subagents running, is no meeting', () => {
    for (const tool of ['Read', 'Bash', 'Edit', 'SendMessage', 'mcp__x__y']) expect(inMeeting(s({ status: 'working', tool }))).toBe(false)
  })
  test('no subagent, or a stale session: not a meeting', () => {
    expect(inMeeting(s({ agents: [] }))).toBe(false)
    expect(inMeeting(s({ status: 'stale' }))).toBe(false)
    expect(inMeeting(s({ status: 'stale', tool: 'Agent' }))).toBe(false)
  })
  test('a permission asked during the meeting keeps it', () => {
    expect(inMeeting(s({ status: 'waiting_perm', tool: 'Agent' }))).toBe(true)
    expect(inMeeting(s({ status: 'waiting_perm' }))).toBe(true)
  })
})
```

Replace in `web/scene.spec.ts`:

```ts
const { sc, m } = world(working(1, 0, undefined, { agents: [agent('a1', 'WebFetch')] }))
```

with:

```ts
const { sc, m } = world(working(1, 0, 'Bash', { agents: [agent('a1', 'WebFetch')] }))
```

Replace in `web/scene.spec.ts`:

```ts
m.set(1, working(1, 0, undefined, { agents: [agent('a1')] }))
    run(sc, m, 5500)
```

with:

```ts
m.set(1, working(1, 0, 'Bash', { agents: [agent('a1')] }))
    run(sc, m, 5500)
```

Replace in `web/scene.spec.ts`:

```ts
const { sc, m } = world(working(1, 0, undefined, { agents: [agent('a1', 'Read')] }))
    run(sc, m, 3000)
```

with:

```ts
const { sc, m } = world(working(1, 0, 'Bash', { agents: [agent('a1', 'Read')] }))
    run(sc, m, 3000)
```

Replace in `web/scene.spec.ts`:

```ts
const m = new Map([[1, working(1, 0, undefined, { agents: [agent('a1')] })]])
```

with:

```ts
const m = new Map([[1, working(1, 0, 'Bash', { agents: [agent('a1')] })]])
```

Replace in `web/scene.spec.ts`:

```ts
const { sc } = world(working(1, 0, undefined, { agents: [agent('a1'), agent('a2')] }))
```

with:

```ts
const { sc } = world(working(1, 0, 'Bash', { agents: [agent('a1'), agent('a2')] }))
```

Replace in `web/scene.spec.ts`:

```ts
const { sc, m } = world(working(1, 0, undefined, { agents: [agent('a1')] }))
    sc.sync([])
```

with:

```ts
const { sc, m } = world(working(1, 0, 'Bash', { agents: [agent('a1')] }))
    sc.sync([])
```

Replace in `web/scene.spec.ts`:

```ts
  test('a subagent tool counts only while the owner is working', () => {
    const { sc, m } = world(sv(1, 0, { status: 'idle', agents: [agent('a1', 'Read')] }))
    run(sc, m, 4000)
    expect(sc.helpers.get('1:a1')!.place).toBe('desk')
    m.set(1, sv(1, 0, { status: 'waiting_perm', agents: [agent('a1', 'Read')] }))
    run(sc, m, 4000)
    expect(sc.helpers.get('1:a1')!.place).toBe('desk')
  })
```

with:

```ts
  test('a subagent tool counts only while the owner works on its own: an owner that waits for its subagents holds a meeting instead', () => {
    const { sc, m } = world(sv(1, 0, { status: 'idle', agents: [agent('a1', 'Read')] }))
    run(sc, m, 4000)
    expect(sc.helpers.get('1:a1')!.place).toBe('meeting')
    m.set(1, sv(1, 0, { status: 'waiting_perm', agents: [agent('a1', 'Read')] }))
    run(sc, m, 4000)
    expect(sc.helpers.get('1:a1')!.place).toBe('meeting')
    m.set(1, sv(1, 0, { status: 'working', tool: 'Bash', agents: [agent('a1', 'Read')] }))
    run(sc, m, 10_000)
    expect(sc.helpers.get('1:a1')!.place).toBe('read')
  })
```

Replace in `web/scene.spec.ts`:

```ts
m.set(1, mk(1, 0, { tool: undefined, status: 'idle' }))
    settleAll(sc, m, 100_000)
    expect(sc.actors.get(1)!.place).toBe('desk')
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(0).stand)
    expect(sc.helpers.get('1:a0')!.place).toBe('desk')
```

with:

```ts
m.set(1, mk(1, 0, { tool: 'Bash' }))
    settleAll(sc, m, 100_000)
    expect(sc.actors.get(1)!.place).toBe('desk')
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(0).stand)
    expect(sc.helpers.get('1:a0')!.place).toBe('desk')
    expect(sc.helpers.get('1:a0')!.pos).toEqual(seatSpots(0).agents[0]!)
```

Replace in `web/scene.spec.ts`:

```ts
m.set(1, mk(1, 0, { arrivedAt: 1, tool: undefined, status: 'idle' }))
```

with:

```ts
m.set(1, mk(1, 0, { arrivedAt: 1, tool: 'Bash' }))
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/meeting.spec.ts ./web/scene.spec.ts
```

Expected: FAIL. At the time of writing the run reports (the first lines):

```
(fail) inMeeting > Claude Code: the turn ended and a background subagent still runs
(fail) inMeeting > Codex: a session in collaborationwait_agent with a live subagent
(fail) inMeeting > Antigravity: the root stopped and its child conversation still runs, which looks like Claude Code idle with an agent
(fail) inMeeting > a permission asked during the meeting keeps it
(fail) review fixes > a subagent tool counts only while the owner works on its own: an owner that waits for its subagents holds a meeting instead
```

- [ ] **Step 3: Implement**

Replace in `web/meeting.ts` from `const MEETING_TOOLS = new Set(['Agent', 'Task'])` up to `export type Slot`:

```ts
// The tools that only wait on subagents: Agent and Task for Claude Code, collaborationwait_agent for Codex.
const WAIT_TOOLS = new Set(['Agent', 'Task', 'collaborationwait_agent'])

// A session is in a meeting when it has a live subagent and does nothing else of its own: no tool of its own is running (it ended its turn and waits),
// or its only running tool is a wait on subagents. Its own tool, with subagents running, sends it back to its desk with them beside it.
export const inMeeting = (s: Pick<SessionView, 'status' | 'tool' | 'agents'>): boolean =>
  s.status !== 'stale' && s.agents.length > 0 && (s.tool === undefined || WAIT_TOOLS.has(s.tool))

```

`inMeeting` reads `tool` and `agents` only. The Claude Code case (`idle` with a background subagent) and the Antigravity case (root `Stop` ends the turn, the child conversation stays live as an agent) both reach it as `tool === undefined`.


- [ ] **Step 4: Run the suite and see it pass**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, nothing failing.

- [ ] **Step 5: Commit**

```bash
rtk git add web/meeting.ts web/meeting.spec.ts web/scene.spec.ts
rtk git commit -m "feat(web): a session that waits for its subagents is in a meeting"
```

### Task 5: Meeting rooms in the scene: hall trips and a fair queue

**Files:**
- Modify: `web/meeting.ts` (rooms, assignRooms, destOf)
- Modify: `web/meeting.spec.ts`
- Modify: `web/spots.ts` (STANDING goes)
- Modify: `web/spots.spec.ts`
- Modify: `web/layout.ts` (tablesOn goes)
- Modify: `web/geometry.spec.ts`
- Modify: `web/scene.ts` (rooms, floorWanted, reconcileFloors, roomsInUse)
- Modify: `web/scene.spec.ts`
- Modify: `web/sprites.ts` (the rooms drawn come from the scene)

**Existing tests that change, and why:**
- `web/meeting.spec.ts`: `pickTable` and the standing overflow are gone. `pickRoom` and `assignRooms` replace them, `destOf` always answers a seat.
- `web/spots.spec.ts` "every seat and every standing cell...": the standing cells do not exist any more.
- `web/geometry.spec.ts` "two tables ...": `tablesOn` is gone, a floor draws the rooms the scene says are in use.
- `web/scene.spec.ts` "two meetings on floor 0 ... a third stands around the first" and "a repo floor has one table": a third meeting now waits at its desk, a repo floor has two rooms. "on a repo floor the next meeting stands when a stale avatar holds the only table" and "a standing meeting takes a table when one frees": the second room, and a waiting meeting that takes a room as soon as one frees.

- [ ] **Step 1: Write the failing tests**

(the file exists: replace it whole)

Create `web/meeting.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { assignRooms, destOf, inMeeting, pickRoom, roomKey } from './meeting'
import { SPOTS, meetingSpot } from './spots'

const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
const s = (over: object = {}) => ({ status: 'idle' as const, tool: undefined as string | undefined, agents: ag, ...over })

describe('inMeeting', () => {
  test('Claude Code: the turn ended and a background subagent still runs', () => {
    expect(inMeeting(s())).toBe(true)
  })
  test('the main thread waits on Agent or Task with a live subagent', () => {
    expect(inMeeting(s({ status: 'working', tool: 'Agent' }))).toBe(true)
    expect(inMeeting(s({ status: 'working', tool: 'Task' }))).toBe(true)
  })
  test('Codex: a session in collaborationwait_agent with a live subagent', () => {
    expect(inMeeting(s({ status: 'working', tool: 'collaborationwait_agent' }))).toBe(true)
  })
  test('Antigravity: the root stopped and its child conversation still runs, which looks like Claude Code idle with an agent', () => {
    expect(inMeeting(s({ status: 'idle', tool: undefined }))).toBe(true)
  })
  test('a tool of its own, with subagents running, is no meeting', () => {
    for (const tool of ['Read', 'Bash', 'Edit', 'SendMessage', 'mcp__x__y']) expect(inMeeting(s({ status: 'working', tool }))).toBe(false)
  })
  test('no subagent, or a stale session: not a meeting', () => {
    expect(inMeeting(s({ agents: [] }))).toBe(false)
    expect(inMeeting(s({ status: 'stale' }))).toBe(false)
    expect(inMeeting(s({ status: 'stale', tool: 'Agent' }))).toBe(false)
  })
  test('a permission asked during the meeting keeps it', () => {
    expect(inMeeting(s({ status: 'waiting_perm', tool: 'Agent' }))).toBe(true)
    expect(inMeeting(s({ status: 'waiting_perm' }))).toBe(true)
  })
})

describe('pickRoom', () => {
  const taken = (...keys: [number, number][]) => new Set(keys.map(([f, t]) => roomKey(f, t)))
  test('the lowest free room of the own floor', () => {
    expect(pickRoom(1, taken())).toEqual({ floor: 1, table: 0 })
    expect(pickRoom(1, taken([1, 0]))).toEqual({ floor: 1, table: 1 })
    expect(pickRoom(0, taken([0, 0]))).toEqual({ floor: 0, table: 1 })
  })
  test('both rooms of a repo floor taken: a free room of the hall, the lowest one', () => {
    expect(pickRoom(1, taken([1, 0], [1, 1]))).toEqual({ floor: 0, table: 0 })
    expect(pickRoom(1, taken([1, 0], [1, 1], [0, 0]))).toEqual({ floor: 0, table: 1 })
  })
  test('everything taken, or the hall full for a hall session: none', () => {
    expect(pickRoom(1, taken([1, 0], [1, 1], [0, 0], [0, 1]))).toBeNull()
    expect(pickRoom(0, taken([0, 0], [0, 1]))).toBeNull()
  })
  test('a room of another floor never counts', () => {
    expect(pickRoom(2, taken([1, 0], [1, 1]))).toEqual({ floor: 2, table: 0 })
  })
})

describe('assignRooms', () => {
  const w = (id: number, floor: number, arrivedAt: number) => ({ id, floor, arrivedAt })
  test('a slot holds the room, its floor and the floor of the session', () => {
    expect(assignRooms([w(1, 2, 5)], new Set()).get(1)).toEqual({ table: 0, floor: 2, home: 2 })
  })
  test('two meetings on a repo floor take its two rooms, a third goes down to the hall', () => {
    const m = assignRooms([w(1, 1, 1), w(2, 1, 2), w(3, 1, 3)], new Set())
    expect(m.get(1)).toEqual({ table: 0, floor: 1, home: 1 })
    expect(m.get(2)).toEqual({ table: 1, floor: 1, home: 1 })
    expect(m.get(3)).toEqual({ table: 0, floor: 0, home: 1 })
  })
  test('the waiting sessions are served in arrival order whatever the order of the list', () => {
    const m = assignRooms([w(3, 0, 30), w(1, 0, 10), w(2, 0, 20)], new Set())
    expect([...m.keys()].sort()).toEqual([1, 2])
    expect(m.has(3)).toBe(false)
  })
  test('a tie in arrival is broken by the id', () => {
    const m = assignRooms([w(9, 0, 5), w(4, 0, 5), w(7, 0, 5)], new Set())
    expect([...m.keys()].sort((a, b) => a - b)).toEqual([4, 7])
  })
  test('rooms already held are never given away: a running meeting keeps its room', () => {
    const m = assignRooms([w(5, 1, 1)], new Set([roomKey(1, 0)]))
    expect(m.get(5)).toEqual({ table: 1, floor: 1, home: 1 })
    expect(assignRooms([w(5, 1, 1)], new Set([roomKey(1, 0), roomKey(1, 1), roomKey(0, 0), roomKey(0, 1)])).size).toBe(0)
  })
  test('the first room to free goes to the one that waits the longest, on its floor or in the hall', () => {
    const held = new Set([roomKey(1, 0), roomKey(1, 1), roomKey(0, 1), roomKey(2, 0), roomKey(2, 1)])
    // the hall room 0 is free: the floor 1 session that came first takes it, the floor 2 one keeps waiting
    const m = assignRooms([w(8, 2, 20), w(7, 1, 10)], held)
    expect(m.get(7)).toEqual({ table: 0, floor: 0, home: 1 })
    expect(m.has(8)).toBe(false)
  })
})

describe('destOf', () => {
  test('the owner takes the head, the others the seats in order', () => {
    const slot = { table: 0 }
    expect(destOf(slot, 0)).toEqual({ spot: meetingSpot(0, 0), at: (SPOTS[meetingSpot(0, 0)] as (typeof SPOTS)[number]).at })
    expect(destOf(slot, 3).spot).toBe(meetingSpot(0, 3))
    expect(destOf({ table: 1 }, 5).spot).toBe(meetingSpot(1, 5))
  })
})
```

Replace in `web/spots.spec.ts`:

```ts
import { MEETING_SEATS, SPOTS, STANDING, meetingSpot, type SpotKind } from './spots'
```

with:

```ts
import { MEETING_SEATS, SPOTS, meetingSpot, type SpotKind } from './spots'
```

Replace in `web/spots.spec.ts`:

```ts
  test('every seat and every standing cell is walkable, reachable and never a table cell', () => {
    const tableCells = new Set(TABLES.flatMap((t) => [`${t.gx},${t.gy}`, `${t.gx + 1},${t.gy}`]))
    TABLES.forEach((t, table) => {
      for (let k = 0; k < MEETING_SEATS; k++) {
        const at = (SPOTS[meetingSpot(table, k)] as (typeof SPOTS)[number]).at
        expect(walkable(Math.floor(at.gx), Math.floor(at.gy))).toBe(true)
        expect(tableCells.has(cell(at))).toBe(false)
        expect(bfs(walkable, DOOR_CELL, { x: Math.floor(at.gx), y: Math.floor(at.gy) })).not.toBeNull()
      }
      for (const d of STANDING) {
        const c = { gx: t.gx + d.dx, gy: t.gy + d.dy }
        expect(walkable(Math.floor(c.gx), Math.floor(c.gy))).toBe(true)
        expect(bfs(walkable, DOOR_CELL, { x: Math.floor(c.gx), y: Math.floor(c.gy) })).not.toBeNull()
      }
    })
    expect(STANDING.length).toBe(6)
    const seatCells = new Set(TABLES.flatMap((_, table) => Array.from({ length: MEETING_SEATS }, (_, k) => cell((SPOTS[meetingSpot(table, k)] as (typeof SPOTS)[number]).at))))
    for (const t of TABLES) for (const d of STANDING) {
      const c = cell({ gx: t.gx + d.dx, gy: t.gy + d.dy })
      expect(tableCells.has(c)).toBe(false)
      expect(seatCells.has(c)).toBe(false)
    }
  })
```

with:

```ts
  test('every seat is walkable, reachable from the door, and never a table cell', () => {
    const tableCells = new Set(TABLES.flatMap((t) => [`${t.gx},${t.gy}`, `${t.gx + 1},${t.gy}`]))
    TABLES.forEach((_, table) => {
      for (let k = 0; k < MEETING_SEATS; k++) {
        const at = (SPOTS[meetingSpot(table, k)] as (typeof SPOTS)[number]).at
        expect(walkable(Math.floor(at.gx), Math.floor(at.gy))).toBe(true)
        expect(tableCells.has(cell(at))).toBe(false)
        expect(bfs(walkable, DOOR_CELL, { x: Math.floor(at.gx), y: Math.floor(at.gy) })).not.toBeNull()
      }
    })
  })
```

Replace in `web/geometry.spec.ts`:

```ts
RD, RW, LIFT_POS, TABLES, tablesOn } from './layout'
```

with:

```ts
RD, RW, LIFT_POS, TABLES } from './layout'
```

Replace in `web/geometry.spec.ts`:

```ts
test('two tables of 2 by 1 cells, blocked, inside the room; floor 0 shows two, a repo floor one', () => {
```

with:

```ts
test('two tables of 2 by 1 cells, blocked, inside the room', () => {
```

Replace in `web/geometry.spec.ts`:

```ts
    expect([tablesOn(0), tablesOn(1), tablesOn(5)]).toEqual([2, 1, 1])
```

with:

```ts

```

Replace in `web/scene.spec.ts`:

```ts
  test('two meetings on floor 0 take two tables, a third stands around the first', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { arrivedAt: 1 })], [2, mk(2, 4, { arrivedAt: 2 })], [3, mk(3, 8, { arrivedAt: 3 })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    expect(sc.actors.get(1)!.spot).toBe(meetingSpot(0, 0))
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(1, 0))
    expect(sc.actors.get(3)!.spot).toBeNull()
    expect(sc.actors.get(3)!.place).toBe('meeting')
  })
  test('a repo floor has one table: the second meeting stands', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = new Map([[1, mk(1, 0, { floor: 1, arrivedAt: 1 })], [2, mk(2, 4, { floor: 1, arrivedAt: 2 })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    expect(sc.actors.get(1)!.spot).toBe(meetingSpot(0, 0))
    expect(sc.actors.get(2)!.spot).toBeNull()
  })
```

with:

```ts
  test('two meetings in the hall take its two rooms, a third waits at its desk with its subagents beside it', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { arrivedAt: 1 })], [2, mk(2, 4, { arrivedAt: 2 })], [3, mk(3, 8, { arrivedAt: 3 })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    expect(sc.actors.get(1)!.spot).toBe(meetingSpot(0, 0))
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(1, 0))
    expect(sc.actors.get(3)!.spot).toBeNull()
    expect(sc.actors.get(3)!.place).toBe('desk')
    expect(sc.actors.get(3)!.pos).toEqual(seatSpots(8).stand)
    expect(sc.helpers.get('3:a0')!.place).toBe('desk')
    expect(sc.helpers.get('3:a0')!.pos).toEqual(seatSpots(8).agents[0]!)
  })
  test('a repo floor has two rooms: the first meeting takes the first, the second meeting the second', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = new Map([[1, mk(1, 0, { floor: 1, arrivedAt: 1 })], [2, mk(2, 4, { floor: 1, arrivedAt: 2 })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    expect(sc.actors.get(1)!.spot).toBe(meetingSpot(0, 0))
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(1, 0))
    expect([...sc.roomsInUse(1)]).toEqual([0, 1])
    expect([...sc.roomsInUse(0)]).toEqual([])
  })
  test('a repo floor with one meeting draws one room only', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = new Map([[1, mk(1, 0, { floor: 1, arrivedAt: 1 })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    expect([...sc.roomsInUse(1)]).toEqual([0])
  })
```

Replace in `web/scene.spec.ts`:

```ts
  test('on a repo floor the next meeting stands when a stale avatar holds the only table', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = new Map([[1, mk(1, 0, { floor: 1, arrivedAt: 1 })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    m.set(1, mk(1, 0, { floor: 1, arrivedAt: 1, status: 'stale' }))
    run(sc, m, 10_000, 100)
    m.set(2, mk(2, 4, { floor: 1, arrivedAt: 2 }))
    sc.sync(m.values(), true)
    run(sc, m, 20_000, 100)
    expect(sc.actors.get(2)!.spot).toBeNull()
    expect(sc.actors.get(2)!.place).toBe('meeting')
  })
```

with:

```ts
  test('on a repo floor the next meeting takes the second room while a stale avatar holds the first', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = new Map([[1, mk(1, 0, { floor: 1, arrivedAt: 1 })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    m.set(1, mk(1, 0, { floor: 1, arrivedAt: 1, status: 'stale' }))
    run(sc, m, 10_000, 100)
    m.set(2, mk(2, 4, { floor: 1, arrivedAt: 2 }))
    sc.sync(m.values(), true)
    run(sc, m, 20_000, 100)
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(1, 0))
    expect(sc.actors.get(2)!.place).toBe('meeting')
  })
```

Replace in `web/scene.spec.ts`:

```ts
  test('a standing meeting takes a table when one frees on its floor', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { arrivedAt: 1 })], [2, mk(2, 4, { arrivedAt: 2 })], [3, mk(3, 8, { arrivedAt: 3 })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    expect(sc.actors.get(3)!.spot).toBeNull()
    m.set(1, mk(1, 0, { arrivedAt: 1, tool: 'Bash' }))
    run(sc, m, 10_000, 100)
    expect(sc.actors.get(3)!.spot).toBe(meetingSpot(0, 0))
  })
```

with:

```ts
  test('a waiting meeting takes a room when one frees on its floor', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { arrivedAt: 1 })], [2, mk(2, 4, { arrivedAt: 2 })], [3, mk(3, 8, { arrivedAt: 3 })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    expect(sc.actors.get(3)!.spot).toBeNull()
    expect(sc.actors.get(3)!.place).toBe('desk')
    m.set(1, mk(1, 0, { arrivedAt: 1, tool: 'Bash' }))
    run(sc, m, 10_000, 100)
    expect(sc.actors.get(3)!.spot).toBe(meetingSpot(0, 0))
  })
```

Replace in `web/scene.spec.ts`:

```ts
describe('identity by id', () => {
```

with:

```ts
describe('meetings, the hall', () => {
  const agents = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, type: 'Explore', desc: '', startedAt: i }))
  const mk = (id: number, seat: number, over: object = {}) => sv(id, seat, { status: 'working', tool: 'Agent', floor: 1, repo: 'mono', agents: agents(2), ...over })
  const run = (sc: Scene, m: Map<number, SessionView>, from: number, ticks: number) => { for (let i = 0; i < ticks; i++) { sc.tick(m, from + i * 100, from + i * 100); sc.step(100) } }
  const three = () => new Map([[1, mk(1, 0, { arrivedAt: 1 })], [2, mk(2, 4, { arrivedAt: 2 })], [3, mk(3, 8, { arrivedAt: 3 })]])
  test('both rooms of the floor taken: the group rides to a free hall room, with its subagents, and sits there', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = three()
    sc.sync(m.values(), true)
    run(sc, m, 0, 200)
    const a = sc.actors.get(3)!
    expect(a.floor).toBe(0)
    expect(a.riding).toBeNull()
    expect(a.place).toBe('meeting')
    expect(a.spot).toBe(meetingSpot(0, 0))
    expect(sc.helpers.get('3:a0')!.floor).toBe(0)
    expect(sc.helpers.get('3:a0')!.spot).toBe(meetingSpot(0, 1))
    expect(sc.helpers.get('3:a1')!.spot).toBe(meetingSpot(0, 2))
    expect([...sc.roomsInUse(0)]).toEqual([0])
  })
  test('on screen the group walks to the lift first and is gone from its floor once it arrived', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = three()
    sc.sync(m.values(), true)
    sc.tick(m, 0, 0)
    const a = sc.actors.get(3)!
    expect(a.riding).toBe(0)
    expect(a.target).toEqual(LIFT_POS)
    expect(a.floor).toBe(1)
    run(sc, m, 100, 100)
    expect(a.floor).toBe(0)
  })
  test('the meeting over, the group rides back and everybody is at the desk of the session again', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = three()
    sc.sync(m.values(), true)
    run(sc, m, 0, 200)
    m.set(3, mk(3, 8, { arrivedAt: 3, tool: 'Bash' }))
    run(sc, m, 20_000, 300)
    const a = sc.actors.get(3)!
    expect(a.floor).toBe(1)
    expect(a.riding).toBeNull()
    expect(a.place).toBe('desk')
    expect(a.pos).toEqual(seatSpots(8).stand)
    const h = sc.helpers.get('3:a0')!
    expect(h.floor).toBe(1)
    expect(h.pos).toEqual(seatSpots(8).agents[0]!)
    expect([...sc.roomsInUse(0)]).toEqual([])
  })
  test('a running meeting keeps its hall room when a room of its own floor frees', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = three()
    sc.sync(m.values(), true)
    run(sc, m, 0, 200)
    m.set(1, mk(1, 0, { arrivedAt: 1, tool: 'Bash' }))
    run(sc, m, 20_000, 200)
    expect(sc.actors.get(3)!.floor).toBe(0)
    expect(sc.actors.get(3)!.spot).toBe(meetingSpot(0, 0))
  })
  test('everything taken: the session waits at its desk with its subagents, and the longest waiting takes the first room that frees, in the hall or on its floor', () => {
    const sc = new Scene()
    sc.setView(1)
    // floor 1 has two meetings, the hall has two (floor 2 sessions), floor 1 has two more waiting: 7 arrives before 6
    const m = new Map<number, SessionView>([
      [1, mk(1, 0, { arrivedAt: 1 })], [2, mk(2, 4, { arrivedAt: 2 })],
      [3, mk(3, 0, { floor: 0, repo: '', arrivedAt: 3 })], [4, mk(4, 4, { floor: 0, repo: '', arrivedAt: 4 })],
      [7, mk(7, 8, { arrivedAt: 5 })], [6, mk(6, 9, { arrivedAt: 6 })],
    ])
    sc.sync(m.values(), true)
    run(sc, m, 0, 200)
    expect(sc.actors.get(7)!.place).toBe('desk')
    expect(sc.actors.get(6)!.place).toBe('desk')
    expect(sc.helpers.get('7:a0')!.place).toBe('desk')
    m.set(4, mk(4, 4, { floor: 0, repo: '', arrivedAt: 4, tool: 'Bash' })) // a hall room frees
    run(sc, m, 20_000, 200)
    expect(sc.actors.get(7)!.place).toBe('meeting')
    expect(sc.actors.get(7)!.floor).toBe(0)
    expect(sc.actors.get(6)!.place).toBe('desk')
  })
  test('a session with its own tool running and subagents beside it holds no meeting', () => {
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0, { status: 'working', tool: 'Read', agents: agents(2) })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    expect(sc.actors.get(1)!.place).not.toBe('meeting')
    expect([...sc.roomsInUse(0)]).toEqual([])
  })
  test('a hall meeting is cut short when the session changes floor', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = three()
    sc.sync(m.values(), true)
    run(sc, m, 0, 200)
    m.set(3, mk(3, 0, { arrivedAt: 3, floor: 2, repo: 'other' }))
    sc.sync(m.values())
    run(sc, m, 20_000, 300)
    expect(sc.actors.get(3)!.floor).toBe(2)
    expect([...sc.roomsInUse(0)]).toEqual([])
  })
})

describe('identity by id', () => {
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/meeting.spec.ts ./web/scene.spec.ts ./web/spots.spec.ts ./web/geometry.spec.ts
```

Expected: FAIL. At the time of writing the run reports (the first lines):

```
(fail) meetings > two meetings in the hall take its two rooms, a third waits at its desk with its subagents beside it
(fail) meetings > a repo floor has two rooms: the first meeting takes the first, the second meeting the second
(fail) meetings > a repo floor with one meeting draws one room only
(fail) meetings, lifecycle > on a repo floor the next meeting takes the second room while a stale avatar holds the first
(fail) meetings, lifecycle > a waiting meeting takes a room when one frees on its floor
(fail) meetings, the hall > both rooms of the floor taken: the group rides to a free hall room, with its subagents, and sits there
(and 6 more)
SyntaxError: Export named 'assignRooms' not found in module 'web/meeting.ts'.
```

- [ ] **Step 3: Implement**

(the file exists: replace it whole)

Create `web/meeting.ts`:

```ts
// Meeting rooms: when a session is in a meeting, which room it takes, and where each participant goes. Pure.
import type { SessionView } from '../shared/wire'
import type { GridPt } from './layout'
import { SPOTS, meetingSpot } from './spots'

// The tools that only wait on subagents: Agent and Task for Claude Code, collaborationwait_agent for Codex.
const WAIT_TOOLS = new Set(['Agent', 'Task', 'collaborationwait_agent'])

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

// The waiting sessions are served in arrival order (the id breaks a tie), so the first room that frees goes to the one waiting the longest and the order survives a reload.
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
```

Replace in `web/spots.ts`:

```ts
// Cells around a table for the participants that have no seat, as offsets from the table origin.
export const STANDING: { dx: number; dy: number }[] = [
  { dx: -1.5, dy: 0.5 }, { dx: -0.5, dy: -1.5 }, { dx: -0.5, dy: 2.5 }, { dx: 2.5, dy: -1.5 }, { dx: 2.5, dy: 2.5 }, { dx: 3.5, dy: 0.5 },
]

// The index in SPOTS of a seat of a table.
```

with:

```ts
// The index in SPOTS of a seat of a table.
```

Replace in `web/layout.ts`:

```ts
export const tablesOn = (floor: number): number => (floor === 0 ? 2 : 1) // floor 0 shows both tables, a repo floor the first
```

with:

```ts

```

Replace in `web/scene.ts`:

```ts
import { destOf, inMeeting, pickTable, type Slot } from './meeting'
```

with:

```ts
import { assignRooms, destOf, inMeeting, roomKey, type Slot } from './meeting'
```

Replace in `web/scene.ts`:

```ts
private meets = new Map<number, Slot>() // id -> the table its meeting holds
```

with:

```ts
private meets = new Map<number, Slot>() // id -> the room its meeting holds
```

Replace in `web/scene.ts`:

```ts
        if ((a.riding ?? a.floor) !== s.floor) {
          a.leaving = false
          if (!instant && this.renumbered(a, s.floor, s.repo)) this.renumber(a, s.floor, s.id)
          else this.changeFloor(a, s.floor, spot, instant)
        }
```

with:

```ts
        const want = this.floorWanted(s)
        if ((a.riding ?? a.floor) !== want) {
          a.leaving = false
          if (!instant && this.renumbered(a, want, s.repo)) this.renumber(a, want, s.id)
          else this.changeFloor(a, want, spot, instant)
        }
```

Replace in `web/scene.ts`:

```ts
    this.syncMeetings(sessions, mono)
    for (const a of this.actors.values()) {
```

with:

```ts
    this.syncMeetings(sessions, mono)
    this.reconcileFloors(sessions)
    for (const a of this.actors.values()) {
```

Replace in `web/scene.ts`:

```ts
if (slot) this.meets.set(id, { ...slot, floor: to })
```

with:

```ts
if (slot) this.meets.set(id, { ...slot, floor: slot.floor === slot.home ? to : slot.floor, home: to })
```

Replace in `web/scene.ts` from `  // A meeting starts with the session and its live subagents` up to `  private meetGo(`:

```ts
  // The floor an avatar of this session is meant to be on: its own, or the hall while its meeting holds a hall room.
  private floorWanted(s: Pick<SessionView, 'id' | 'floor'>): number {
    const slot = this.meets.get(s.id)
    return slot && slot.floor !== slot.home ? slot.floor : s.floor
  }

  // A meeting trip changes the wanted floor between two patches, so the walkers are reconciled every tick too: they ride to the hall and back.
  private reconcileFloors(sessions: ReadonlyMap<number, SessionView>): void {
    for (const a of this.actors.values()) {
      const s = sessions.get(a.id)
      if (!s || s.seat === null || a.leaving) continue
      const want = this.floorWanted(s)
      if ((a.riding ?? a.floor) !== want) this.changeFloor(a, want, seatSpots(s.seat).stand)
    }
    for (const h of this.helpers.values()) {
      const s = sessions.get(h.id)
      if (!s || h.leaving) continue
      const want = this.floorWanted(s)
      if ((h.riding ?? h.floor) !== want) this.changeFloor(h, want, h.home)
    }
  }

  // The rooms nobody may take: the ones a meeting holds, and the ones somebody still sits in (a meeting that just ended frees its room once everybody has left).
  private takenRooms(): Set<string> {
    const used = new Set<string>()
    for (const slot of this.meets.values()) used.add(roomKey(slot.floor, slot.table))
    for (const w of [...this.actors.values(), ...this.helpers.values()]) {
      const sp = w.spot === null ? undefined : SPOTS[w.spot]
      if (w.place === 'meeting' && sp && sp.table !== undefined) used.add(roomKey(w.floor, sp.table))
    }
    return used
  }

  // The rooms of a floor that are in use (drawn on a repo floor: the first always, the second only while it is taken).
  roomsInUse(floor: number): Set<number> {
    const rooms = new Set<number>()
    for (const key of this.takenRooms()) {
      const [f, t] = key.split(':').map(Number) as [number, number]
      if (f === floor) rooms.add(t)
    }
    return rooms
  }

  // A meeting starts with the session and its live subagents and ends once either condition has failed for MEETING_GRACE_MS (or at once if the session is gone or changed floor).
  // It takes the lowest free room of its floor, else a free room of the hall; a room is free only when nobody still sits in it. A session with no room waits at its desk, served in arrival order, and keeps the room it got until its meeting ends.
  private syncMeetings(sessions: ReadonlyMap<number, SessionView>, mono: number): void {
    for (const [id, slot] of [...this.meets]) {
      const s = sessions.get(id)
      let over = !s || s.floor !== slot.home
      if (s && !over) {
        if (inMeeting(s)) this.metOff.delete(id)
        else {
          const since = this.metOff.get(id) ?? mono
          this.metOff.set(id, since)
          over = mono - since >= MEETING_GRACE_MS
        }
      }
      if (over) {
        this.meets.delete(id)
        this.metOff.delete(id)
      }
    }
    const waiting = [...sessions.values()]
      .filter((s) => {
        const a = this.actors.get(s.id)
        return inMeeting(s) && !this.meets.has(s.id) && a !== undefined && !a.leaving && a.riding === null
      })
      .map((s) => ({ id: s.id, floor: s.floor, arrivedAt: s.arrivedAt }))
    for (const [id, slot] of assignRooms(waiting, this.takenRooms())) this.meets.set(id, slot)
  }

  // Participant k (0 is the session) of a meeting goes to its seat.

```

Replace in `web/scene.ts`:

```ts
const want = new Map<string, { owner: Actor; id: number; agentId: string; type: string; home: GridPt; floor: number; repo: string }>()
```

with:

```ts
const want = new Map<string, { owner: Actor; id: number; agentId: string; type: string; home: GridPt; floor: number; deskFloor: number; repo: string }>()
```

Replace in `web/scene.ts`:

```ts
home: homes[i] as GridPt, floor: s.floor, repo: s.repo }))
```

with:

```ts
home: homes[i] as GridPt, floor: this.floorWanted(s), deskFloor: s.floor, repo: s.repo }))
```

Replace in `web/scene.ts`:

```ts
hyst: new Hysteresis(), floor: w.floor, riding: null, repo: w.repo })
```

with:

```ts
hyst: new Hysteresis(), floor: w.deskFloor, riding: null, repo: w.repo })
```

Replace in `web/sprites.ts`:

```ts
rugRepos, seatSpots, tablesOn, TABLES, WALL, type GridPt } from './layout'
```

with:

```ts
rugRepos, seatSpots, TABLES, WALL, type GridPt } from './layout'
```

Replace in `web/sprites.ts`:

```ts
function meetingRugs(p: Painter, floor: number): void {
  for (let i = 0; i < tablesOn(floor); i++) {
    const t = TABLES[i] as GridPt
    const poly: P[] = [at(t.gx - 1.2, t.gy - 1.2), at(t.gx + 3.2, t.gy - 1.2), at(t.gx + 3.2, t.gy + 2.2), at(t.gx - 1.2, t.gy + 2.2)]
    p.fillPoly(poly, TABLE_RUG)
    p.strokePoly(poly, shade(TABLE_RUG, 0.7))
  }
}
```

with:

```ts
function meetingRugs(p: Painter, rooms: readonly boolean[]): void {
  rooms.forEach((on, i) => {
    if (!on) return
    const t = TABLES[i] as GridPt
    const poly: P[] = [at(t.gx - 1.2, t.gy - 1.2), at(t.gx + 3.2, t.gy - 1.2), at(t.gx + 3.2, t.gy + 2.2), at(t.gx - 1.2, t.gy + 2.2)]
    p.fillPoly(poly, TABLE_RUG)
    p.strokePoly(poly, shade(TABLE_RUG, 0.7))
  })
}
```

Replace in `web/sprites.ts`:

```ts
  meetingRugs(p, floor)
  const tables = tablesOn(floor)
```

with:

```ts
  // The hall shows both rooms; a repo floor the first, and the second only while a meeting is in it.
  const inUse = scene.roomsInUse(floor)
  const rooms = TABLES.map((_, r) => floor === 0 || r === 0 || inUse.has(r))
  meetingRugs(p, rooms)
  const tables = rooms.filter(Boolean).length
```

Rules this task implements, all in `assignRooms` and `Scene`: a repo floor has two rooms, the hall has two; when both rooms of a repo floor are held, the group (session and its subagents) walks to the lift, rides to the hall and sits in the lowest free hall room; a meeting keeps its room until it ends (`takenRooms` counts the slots held and the rooms somebody still sits in); waiting sessions are served by `arrivedAt` then `id`, so the longest waiting gets the first room that frees and the order survives a reload; a session with no room anywhere stays at its desk with its subagents beside it. `MEETING_GRACE_MS` (2 s) is unchanged.


- [ ] **Step 4: Run the suite and see it pass**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, nothing failing.

- [ ] **Step 5: Commit**

```bash
rtk git add web/meeting.ts web/meeting.spec.ts web/spots.ts web/spots.spec.ts web/layout.ts web/geometry.spec.ts web/scene.ts web/scene.spec.ts web/sprites.ts
rtk git commit -m "feat(web): meetings take a room, a full floor sends its group to the hall"
```

### Task 6: Room geometry, lift-only arrivals, the window

**Files:**
- Modify: `web/layout.ts` (LIFT_CELL, rooms, walls, tables one row down)
- Modify: `web/geometry.spec.ts`
- Modify: `web/spots.spec.ts`
- Modify: `web/scene.ts` (arrivals and departures use the lift)
- Modify: `web/scene.spec.ts`
- Modify: `web/main.ts` (DOOR_POS goes)
- Modify: `web/sprites.ts` (window instead of the door, rug of a room)

**Existing tests that change, and why:**
- `web/geometry.spec.ts` and `web/spots.spec.ts`: reachability is measured from `LIFT_CELL` (the door is gone), and a meeting seat must be reachable through the door gap of its room.
- `web/scene.spec.ts`: a new session starts at `LIFT_POS`, a leaving one (and its subagents) walks to it; the titles that said door now say lift.

- [ ] **Step 1: Write the failing tests**

Replace in `web/geometry.spec.ts`:

```ts
import { CANVAS_H, CANVAS_W, DESKS, DOOR_CELL, ISLAND_RECTS, RUGS, rugColor, rugRepos, seatSpots, walkable, RD, RW, LIFT_POS, TABLES } from './layout'
import { bfs } from './path'
```

with:

```ts
import { CANVAS_H, CANVAS_W, DESKS, ISLAND_RECTS, ROOM_DOORS, ROOM_FLOORS, ROOM_ROW, ROOM_WALLS, RUGS, rugColor, rugRepos, seatSpots, walkable, RD, RW, LIFT_CELL, LIFT_POS, TABLES } from './layout'
import { bfs } from './path'
import { MEETING_SEATS, SPOTS, meetingSpot } from './spots'
```

Replace in `web/geometry.spec.ts`:

```ts
expect(bfs(walkable, DOOR_CELL, { x: Math.floor(s.gx), y: Math.floor(s.gy) })).not.toBeNull()
```

with:

```ts
expect(bfs(walkable, LIFT_CELL, { x: Math.floor(s.gx), y: Math.floor(s.gy) })).not.toBeNull()
```

Replace in `web/geometry.spec.ts`:

```ts
expect(bfs(walkable, DOOR_CELL, { x: Math.floor(LIFT_POS.gx), y: Math.floor(LIFT_POS.gy) })).not.toBeNull()
```

with:

```ts
expect(bfs(walkable, LIFT_CELL, { x: Math.floor(LIFT_POS.gx), y: Math.floor(LIFT_POS.gy) })).not.toBeNull()
```

Replace in `web/geometry.spec.ts`:

```ts
    }

  })
})
```

with:

```ts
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
```

Replace in `web/spots.spec.ts`:

```ts
import { DESKS, DOOR_CELL, RD, RW, seatSpots, TABLES, walkable, type GridPt } from './layout'
```

with:

```ts
import { DESKS, LIFT_CELL, RD, RW, seatSpots, TABLES, walkable, type GridPt } from './layout'
```

Replace in `web/spots.spec.ts`:

```ts
      expect(bfs(walkable, DOOR_CELL, c)).not.toBeNull()
    }
  })
  test('a spot is never
```

with:

```ts
      expect(bfs(walkable, LIFT_CELL, c)).not.toBeNull()
    }
  })
  test('a spot is never
```

Replace in `web/spots.spec.ts`:

```ts
        expect(bfs(walkable, DOOR_CELL, c)).not.toBeNull()
      }
    }
  })
```

with:

```ts
        expect(bfs(walkable, LIFT_CELL, c)).not.toBeNull()
      }
    }
  })
```

Replace in `web/spots.spec.ts`:

```ts
  test('every seat is walkable, reachable from the door, and never a table cell', () => {
    const tableCells = new Set(TABLES.flatMap((t) => [`${t.gx},${t.gy}`, `${t.gx + 1},${t.gy}`]))
    TABLES.forEach((_, table) => {
      for (let k = 0; k < MEETING_SEATS; k++) {
        const at = (SPOTS[meetingSpot(table, k)] as (typeof SPOTS)[number]).at
        expect(walkable(Math.floor(at.gx), Math.floor(at.gy))).toBe(true)
        expect(tableCells.has(cell(at))).toBe(false)
        expect(bfs(walkable, DOOR_CELL, { x: Math.floor(at.gx), y: Math.floor(at.gy) })).not.toBeNull()
      }
    })
  })
```

with:

```ts
  test('every seat is walkable, reachable from the lift through the door of its room, and never a table cell', () => {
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
```

Replace in `web/scene.spec.ts`:

```ts
import { DOOR_POS, LIFT_POS, seatSpots } from './layout'
```

with:

```ts
import { LIFT_POS, seatSpots } from './layout'
```

Replace in `web/scene.spec.ts`:

```ts
test('a new session walks in from the door to its seat', () => {
```

with:

```ts
test('a new session steps out of the lift and walks to its seat', () => {
```

Replace in `web/scene.spec.ts`:

```ts
    expect(a.pos).toEqual(DOOR_POS)
    for (let i = 0; i < 200; i++) sc.step(100)
    expect(a.path.length).toBe(0)
```

with:

```ts
    expect(a.pos).toEqual(LIFT_POS)
    for (let i = 0; i < 200; i++) sc.step(100)
    expect(a.path.length).toBe(0)
```

Replace in `web/scene.spec.ts`:

```ts
test('a session that leaves walks out and disappears at the door', () => {
    const sc = new Scene()
    sc.sync([sv(1, 0)], true)
    sc.sync([])
    expect(sc.actors.get(1)!.leaving).toBe(true)
```

with:

```ts
test('a session that leaves walks into the lift and disappears', () => {
    const sc = new Scene()
    sc.sync([sv(1, 0)], true)
    sc.sync([])
    expect(sc.actors.get(1)!.leaving).toBe(true)
    expect(sc.actors.get(1)!.target).toEqual(LIFT_POS)
```

Replace in `web/scene.spec.ts`:

```ts
const r = route(DOOR_POS, seatSpots(5).stand)
```

with:

```ts
const r = route(LIFT_POS, seatSpots(5).stand)
```

Replace in `web/scene.spec.ts`:

```ts
test('subagents of a leaving owner walk out to the door with it', () => {
```

with:

```ts
test('subagents of a leaving owner walk into the lift with it', () => {
```

Replace in `web/scene.spec.ts`:

```ts
at its seat at once, no walk from the door', () => {
```

with:

```ts
at its seat at once, no walk from the lift', () => {
```

Replace in `web/scene.spec.ts`:

```ts
test('a session that leaves while it rides walks to the door', () => {
```

with:

```ts
test('a session that leaves while it rides walks to the lift', () => {
```

Replace in `web/scene.spec.ts`:

```ts
    expect(a.target).toEqual(DOOR_POS)
    expect(a.path.length).toBeGreaterThan(0)
```

with:

```ts
    expect(a.target).toEqual(LIFT_POS)
    expect(a.path.length).toBeGreaterThan(0)
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/geometry.spec.ts ./web/spots.spec.ts ./web/scene.spec.ts
```

Expected: FAIL. At the time of writing the run reports (the first lines):

```
(fail) Scene > a new session steps out of the lift and walks to its seat
(fail) Scene > a session that leaves walks into the lift and disappears
(fail) the lift > a session that leaves while it rides walks to the lift
SyntaxError: Export named 'ROOM_DOORS' not found in module 'web/layout.ts'.
SyntaxError: Export named 'LIFT_CELL' not found in module 'web/layout.ts'.
```

- [ ] **Step 3: Implement**

Replace in `web/layout.ts`:

```ts
// The room: 16x17 cells, 12 desks in three islands of 2 by 2, a door on the left wall, decor along the walls.
```

with:

```ts
// The room: 16x17 cells, 12 desks in three islands of 2 by 2, two walled meeting rooms in the front strip, the lift on the left wall, decor along the walls.
```

Replace in `web/layout.ts`:

```ts
export const DOOR_CELL = { x: 0, y: 10 }
export const DOOR_POS = { gx: 0.5, gy: 10.5 }
// The lift is on the left wall below the door: avatars change floor through it. The meeting tables (2 by 1 cells, 6 seats each) sit in the strip at the front.
export const LIFT_POS = { gx: 0.5, gy: 13.5 }
```

with:

```ts
// The lift is on the left wall: avatars arrive and leave through it, and change floor through it. The meeting tables (2 by 1 cells, 6 seats each) sit in the strip at the front, each in a walled room.
export const LIFT_CELL = { x: 0, y: 13 }
export const LIFT_POS = { gx: 0.5, gy: 13.5 }
```

Replace in `web/layout.ts`:

```ts
export const TABLES: GridPt[] = [{ gx: 4, gy: 14 }, { gx: 11, gy: 14 }]
```

with:

```ts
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
```

Replace in `web/layout.ts`:

```ts
  BLOCKED.add(`${t.gx + 1},${t.gy}`)
}
```

with:

```ts
  BLOCKED.add(`${t.gx + 1},${t.gy}`)
}
for (const room of ROOM_WALLS) for (const c of room) BLOCKED.add(`${c.x},${c.y}`)
```

Replace in `web/scene.ts`:

```ts
import { DOOR_POS, LIFT_POS, seatSpots, walkable, type GridPt } from './layout'
```

with:

```ts
import { LIFT_POS, seatSpots, walkable, type GridPt } from './layout'
```

Replace in `web/scene.ts`:

```ts
pos: inst ? { ...spot } : { ...DOOR_POS }, path: inst ? [] : route(DOOR_POS, spot)
```

with:

```ts
pos: inst ? { ...spot } : { ...LIFT_POS }, path: inst ? [] : route(LIFT_POS, spot)
```

Replace in `web/scene.ts`:

```ts
        a.target = DOOR_POS
        a.path = route(a.pos, DOOR_POS)
```

with:

```ts
        a.target = LIFT_POS
        a.path = route(a.pos, LIFT_POS)
```

Replace in `web/scene.ts`:

```ts
        h.target = DOOR_POS
        h.path = route(h.pos, DOOR_POS)
```

with:

```ts
        h.target = LIFT_POS
        h.path = route(h.pos, LIFT_POS)
```

Replace in `web/scene.ts`:

```ts
// Who is where in the room: actors and subagents walking to their desk, to a spot by kind of work, or to the door; paper planes in flight.
```

with:

```ts
// Who is where in the room: actors and subagents walking to their desk, to a spot by kind of work, or to the lift; paper planes in flight.
```

Replace in `web/main.ts`:

```ts
import { CANVAS_H, CANVAS_W, DOOR_POS, seatSpots, type GridPt } from './layout'
```

with:

```ts
import { CANVAS_H, CANVAS_W, LIFT_POS, seatSpots, type GridPt } from './layout'
```

Replace in `web/main.ts`:

```ts
return s && s.seat !== null ? seatSpots(s.seat).stand : DOOR_POS
```

with:

```ts
return s && s.seat !== null ? seatSpots(s.seat).stand : LIFT_POS
```

Replace in `web/main.ts`:

```ts
p.flight.to === null ? DOOR_POS : posOf(p.flight.to)
```

with:

```ts
p.flight.to === null ? LIFT_POS : posOf(p.flight.to)
```

Replace in `web/sprites.ts`:

```ts
frame: '#f1e7cf', door: '#7a4a2a', doorD: '#5c361d', knob: '#f2c14e',
```

with:

```ts
frame: '#f1e7cf', door: '#7a4a2a',
```

Replace in `web/sprites.ts`:

```ts
const WIN_Z1 = 38
```

with:

```ts
const WIN_Z1 = 38
const LEFT_Z0 = 14 // the window of the left wall
const LEFT_Z1 = 36
```

Replace in `web/sprites.ts` from `  const door: P[] = [at(0, 9.9), at(0, 11.1), at(0, 11.1, 32), at(0, 9.9, 32)]` up to `  // the lift, left wall below the door, and the board of the meeting rooms`:

```ts
  // a window on the left wall, where the door was: the sky behind it follows the light like the windows of the right wall
  const lw = (z: number): string => lit(mixHex(light.top, light.bottom, (z - LEFT_Z0) / (LEFT_Z1 - LEFT_Z0)), light.mul)
  for (let z = LEFT_Z0; z < LEFT_Z1; z++) p.fillPoly([at(0, 9.9, z), at(0, 11.1, z), at(0, 11.1, z + 1), at(0, 9.9, z + 1)], lw(z))
  p.line(...at(0, 10.1, LEFT_Z1 - 2), ...at(0, 10.4, LEFT_Z1 - 7), C.glassHi)
  p.line(...at(0, 10.5, LEFT_Z0), ...at(0, 10.5, LEFT_Z1), C.frame)
  p.line(...at(0, 9.9, 27), ...at(0, 11.1, 27), C.frame)
  p.strokePoly([at(0, 9.9, LEFT_Z0), at(0, 11.1, LEFT_Z0), at(0, 11.1, LEFT_Z1), at(0, 9.9, LEFT_Z1)], C.frame)
  p.line(...at(0, 9.9, LEFT_Z0 - 1), ...at(0, 11.1, LEFT_Z0 - 1), C.trimd)

```

Replace in `web/sprites.ts`:

```ts
  // the lift, left wall below the door, and the board of the meeting rooms
```

with:

```ts
  // the lift, left wall below the window, and the board of the meeting rooms
```

Replace in `web/sprites.ts`:

```ts
rugRepos, seatSpots, TABLES, WALL, type GridPt } from './layout'
```

with:

```ts
rugRepos, ROOM_FLOORS, seatSpots, TABLES, WALL, type GridPt } from './layout'
```

Replace in `web/sprites.ts`:

```ts
    const t = TABLES[i] as GridPt
    const poly: P[] = [at(t.gx - 1.2, t.gy - 1.2), at(t.gx + 3.2, t.gy - 1.2), at(t.gx + 3.2, t.gy + 2.2), at(t.gx - 1.2, t.gy + 2.2)]
    p.fillPoly(poly, TABLE_RUG)
```

with:

```ts
    const f = ROOM_FLOORS[i] as (typeof ROOM_FLOORS)[number]
    const poly: P[] = [at(f.x0, f.y0), at(f.x1, f.y0), at(f.x1, f.y1), at(f.x0, f.y1)]
    p.fillPoly(poly, TABLE_RUG)
```

The room strip stays inside the 16 by 17 grid, so the canvas does not change: the tables move one row down (`gy` 15), the wall row is 13, the seats sit on rows 14 to 16. A wall cell is blocked on every floor, so the walkable map stays the same everywhere. The lift is at `LIFT_CELL` (0, 13) and `(0, 12)` stays blocked by the plant above it.


- [ ] **Step 4: Run the suite and see it pass**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, nothing failing.

- [ ] **Step 5: Commit**

```bash
rtk git add web/layout.ts web/geometry.spec.ts web/spots.spec.ts web/scene.ts web/scene.spec.ts web/main.ts web/sprites.ts
rtk git commit -m "feat(web): glass-walled meeting rooms, arrivals and departures by the lift"
```

### Task 7: Fades

**Files:**
- Create: `web/fade.ts` (the Fades class)
- Create: `web/fade.spec.ts`

- [ ] **Step 1: Write the failing tests**

Create `web/fade.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { FADE_GAP_MS, FADE_MS, Fades } from './fade'

describe('Fades', () => {
  test('a key seen for the first time is at its state at once, on or off', () => {
    const f = new Fades()
    expect(f.level('a', true, 1000)).toBe(1)
    expect(f.level('b', false, 1000)).toBe(0)
  })
  test('an island that appears fades in over FADE_MS', () => {
    const f = new Fades()
    f.level('a', false, 1000)
    expect(f.level('a', true, 1100)).toBeCloseTo(100 / FADE_MS)
    expect(f.level('a', true, 1200)).toBeCloseTo(200 / FADE_MS)
    expect(f.level('a', true, 1000 + FADE_MS)).toBe(1)
    expect(f.level('a', true, 1000 + FADE_MS + 100)).toBe(1)
  })
  test('one that goes fades out, and can turn back half way', () => {
    const f = new Fades()
    f.level('a', true, 1000)
    expect(f.level('a', false, 1100)).toBeCloseTo(1 - 100 / FADE_MS)
    expect(f.level('a', true, 1200)).toBeCloseTo(1 - 100 / FADE_MS + 100 / FADE_MS)
    f.level('a', false, 1300)
    expect(f.level('a', false, 1300 + FADE_MS)).toBe(0)
  })
  test('a key nobody asked about for a while (a floor off screen) jumps to its state', () => {
    const f = new Fades()
    f.level('a', false, 1000)
    expect(f.level('a', true, 1000 + FADE_GAP_MS + 1)).toBe(1)
  })
  test('a clock that goes back does not fade, it jumps', () => {
    const f = new Fades()
    f.level('a', true, 5000)
    expect(f.level('a', false, 4000)).toBe(0)
  })
  test('reset puts every key back at its state at once', () => {
    const f = new Fades()
    f.level('a', false, 1000)
    f.reset()
    expect(f.level('a', true, 1100)).toBe(1)
  })
})
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/fade.spec.ts
```

Expected: FAIL. At the time of writing the run reports (the first lines):

```
error: Cannot find module './fade' from 'web/fade.spec.ts'
```

- [ ] **Step 3: Implement**

Create `web/fade.ts`:

```ts
// The brief fade of an island or a second meeting room that appears or goes. Pure: a clock in, a level between 0 and 1 out.
export const FADE_MS = 400
export const FADE_GAP_MS = 1000 // a key nobody asked about for this long was off screen (another floor, a closed tab): it jumps to its state instead of fading

export class Fades {
  private m = new Map<string, { v: number; t: number }>()

  // The level of `key` now: 1 while `on`, 0 while not, moving there over FADE_MS. The first time a key is seen, or after a gap, it is at its state at once:
  // the page load, a reconnect and a floor switch animate nothing.
  level(key: string, on: boolean, now: number): number {
    const target = on ? 1 : 0
    const e = this.m.get(key)
    if (!e || now - e.t > FADE_GAP_MS || now < e.t) {
      this.m.set(key, { v: target, t: now })
      return target
    }
    const step = (now - e.t) / FADE_MS
    e.v = e.v < target ? Math.min(target, e.v + step) : Math.max(target, e.v - step)
    e.t = now
    return e.v
  }

  // A fresh snapshot (reconnect): everything is at its state again.
  reset(): void {
    this.m.clear()
  }
}
```

`Fades` is pure: a key, a wanted state and a clock in, a level between 0 and 1 out. A key seen for the first time, or not asked about for `FADE_GAP_MS`, is at its state at once. That one rule is what makes page load, reconnect, a floor switch and a background tab animate nothing. A clock that goes back (a test, a clock change) also snaps. `reset()` is for a fresh snapshot. Task 8 and Task 9 use it, Task 11 gives it to `drawFrame`.


- [ ] **Step 4: Run the suite and see it pass**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, nothing failing.

- [ ] **Step 5: Commit**

```bash
rtk git add web/fade.ts web/fade.spec.ts
rtk git commit -m "feat(web): a small fade clock for islands and rooms"
```

### Task 8: Occupied islands, the lounge corner, the hall furniture

**Files:**
- Modify: `web/layout.ts` (LOUNGE, HALL, blocked cells)
- Modify: `web/geometry.spec.ts`
- Modify: `web/shadows.ts` (footprints by group, buildMask takes them)
- Modify: `web/shadows.spec.ts`
- Modify: `web/sprites.ts` (rugs by level, lounge, hall, only occupied islands)
- Modify: `web/sprites.spec.ts`

**Existing tests that change, and why:**
- `web/shadows.spec.ts` "furniture mask" and "table shadows": `FOOTPRINTS` is split into `DESK_FOOTPRINTS` (index = seat), `DECOR_FOOTPRINTS`, `LOUNGE_FOOTPRINTS`, `HALL_FOOTPRINTS`, and `buildMask` takes the list to bake; a frame bakes the footprints of what it shows.
- `web/sprites.spec.ts` "living desks": a desk is drawn only when its island is, so the old tests that drew an empty floor and looked for a desk item now put a session on a seat of the island (and "a floor with nobody draws no desk" is new).

- [ ] **Step 1: Write the failing tests**

Replace in `web/shadows.spec.ts`:

```ts
import { applyMask, avatarShadow, buildMask, FOOTPRINTS, FULL, onFloor, SHADE, TABLE_FOOTPRINTS } from './shadows'
```

with:

```ts
import { applyMask, avatarShadow, buildMask, DECOR_FOOTPRINTS, DESK_FOOTPRINTS, FULL, HALL_FOOTPRINTS, LOUNGE_FOOTPRINTS, onFloor, SHADE, TABLE_FOOTPRINTS } from './shadows'
```

Replace in `web/shadows.spec.ts`:

```ts
describe('furniture mask', () => {
  const m = buildMask()
  test('one footprint per desk plus the shelf, the machine and three plants', () => expect(FOOTPRINTS.length).toBe(DESKS.length + 5))
```

with:

```ts
describe('furniture mask', () => {
  const m = buildMask(CANVAS_W, CANVAS_H, [...DECOR_FOOTPRINTS, ...DESK_FOOTPRINTS])
  test('one footprint per desk, and the shelf, the machine and three plants as decor', () => {
    expect(DESK_FOOTPRINTS.length).toBe(DESKS.length)
    expect(DECOR_FOOTPRINTS.length).toBe(5)
  })
```

Replace in `web/shadows.spec.ts`:

```ts
describe('table shadows', () => {
  test('two tables cast more shadow than one, one more than none; the footprint list of the room is unchanged', () => {
    expect(FOOTPRINTS.length).toBe(DESKS.length + 5)
    expect(TABLE_FOOTPRINTS.length).toBe(2)
    const n = (tables: number) => buildMask(CANVAS_W, CANVAS_H, tables).idx.length
    expect(n(2)).toBeGreaterThan(n(1))
    expect(n(1)).toBeGreaterThan(n(0))
  })
})
```

with:

```ts
describe('the footprints of a frame', () => {
  const n = (feet: Parameters<typeof buildMask>[2]) => buildMask(CANVAS_W, CANVAS_H, feet).idx.length
  test('a desk, a table, the lounge and the hall furniture each cast more shadow, nothing casts none', () => {
    expect(TABLE_FOOTPRINTS.length).toBe(2)
    expect(n([])).toBe(0)
    expect(n([DESK_FOOTPRINTS[0]!])).toBeGreaterThan(0)
    expect(n([...DESK_FOOTPRINTS.slice(0, 4)])).toBeGreaterThan(n([DESK_FOOTPRINTS[0]!]))
    expect(n([TABLE_FOOTPRINTS[0]!, TABLE_FOOTPRINTS[1]!])).toBeGreaterThan(n([TABLE_FOOTPRINTS[0]!]))
    expect(n([...DECOR_FOOTPRINTS, ...LOUNGE_FOOTPRINTS])).toBeGreaterThan(n(DECOR_FOOTPRINTS))
    expect(n([...DECOR_FOOTPRINTS, ...HALL_FOOTPRINTS])).toBeGreaterThan(n(DECOR_FOOTPRINTS))
  })
})
```

Replace in `web/geometry.spec.ts`:

```ts
RD, RW, LIFT_CELL, LIFT_POS, TABLES } from './layout'
```

with:

```ts
RD, RW, LIFT_CELL, LIFT_POS, TABLES, LOUNGE, HALL } from './layout'
```

Replace in `web/geometry.spec.ts`:

```ts
    for (const s of SPOTS) expect(walls.has(cell(s.at))).toBe(false)
  })
})
```

with:

```ts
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
  test('the lift reaches every free cell around the furniture: no cell that was reachable is cut off', () => {
    for (const b of all) for (const c of cells(b)) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = { x: c.x + dx, y: c.y + dy }
        if (walkable(n.x, n.y)) expect(bfs(walkable, LIFT_CELL, n)).not.toBeNull()
      }
    }
  })
})
```

Replace in `web/sprites.spec.ts`:

```ts
import type { SessionView } from '../shared/wire'
```

with:

```ts
import { SEATS, islandOf, type SessionView } from '../shared/wire'
```

Replace in `web/sprites.spec.ts`:

```ts
import { Effects } from './effects'
```

with:

```ts
import { Effects } from './effects'
import { FADE_MS, Fades } from './fade'
```

Replace in `web/sprites.spec.ts`:

```ts
  test('a desk keeps its items, with or without a session', () => {
    const seatWith = (item: string) => Array.from({ length: 16 }, (_, i) => i).find((i) => (deskItems(i) as string[]).includes(item))!
    const paper = seatWith('paper')
    const without = Array.from({ length: 16 }, (_, i) => i).find((i) => !(deskItems(i) as string[]).includes('paper'))!
    expect(has(frame([sv(1, paper, { repo: 'r' })]), '#9a9aae')).toBe(true)
    expect(has(frame([sv(1, without, { repo: 'r' })]), '#9a9aae')).toBe(true) // the other desks still have theirs
    expect(has(frame([]), '#9a9aae')).toBe(true)
  })
  test('a lamp is lit at night and not by day', () => {
    const night = { ...lightAt(3 * 60), mul: [1, 1, 1] as [number, number, number] } // no tint: the colours can be read back
    expect(has(frame([], 0, { light: night }), '#fff3a0')).toBe(true)
    expect(has(frame([], 0, { light: lightAt(13 * 60) }), '#fff3a0')).toBe(false)
    expect(has(frame([], 0, { light: lightAt(13 * 60) }), '#f4c430')).toBe(true)
  })
```

with:

```ts
  const seatWith = (item: string) => Array.from({ length: SEATS }, (_, i) => i).find((i) => (deskItems(i) as string[]).includes(item))!
  test('a desk keeps its items, with or without a session at it, as long as its island is drawn', () => {
    const paper = seatWith('paper')
    const mate = Array.from({ length: SEATS }, (_, i) => i).find((i) => i !== paper && islandOf(i) === islandOf(paper))!
    expect(has(frame([sv(1, paper, { repo: 'r' })]), '#9a9aae')).toBe(true)
    expect(has(frame([sv(1, mate, { repo: 'r' })]), '#9a9aae')).toBe(true) // the empty desk of an island somebody sits in still has its paper
  })
  test('a floor with nobody draws no desk', () => {
    expect(has(frame([]), '#9a9aae')).toBe(false)
    expect(has(frame([]), '#8da2ff')).toBe(false)
  })
  test('only the islands somebody sits in are drawn', () => {
    const paperIsland = islandOf(seatWith('paper'))
    const other = [0, 1, 2].find((k) => k !== paperIsland)!
    expect(has(frame([sv(1, other * 4, { repo: 'r' })]), '#9a9aae')).toBe(Array.from({ length: 4 }, (_, j) => other * 4 + j).some((i) => (deskItems(i) as string[]).includes('paper')))
  })
  test('a lamp is lit at night and not by day', () => {
    const night = { ...lightAt(3 * 60), mul: [1, 1, 1] as [number, number, number] } // no tint: the colours can be read back
    const lamp = [sv(1, seatWith('lamp'), { repo: 'r' })]
    expect(has(frame(lamp, 0, { light: night }), '#fff3a0')).toBe(true)
    expect(has(frame(lamp, 0, { light: lightAt(13 * 60) }), '#fff3a0')).toBe(false)
    expect(has(frame(lamp, 0, { light: lightAt(13 * 60) }), '#f4c430')).toBe(true)
  })
```

Replace in `web/sprites.spec.ts`:

```ts
describe('floor filter', () => {
```

with:

```ts
describe('lounge corner and hall furniture', () => {
  const frame = (floor: number): Painter => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p)
    drawFrame(p, new Scene(), new Map(), 0, new Map(), { floor })
    return p
  }
  const has = (p: Painter, hex: string) => {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16)
    for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === r && p.data[i + 1] === g && p.data[i + 2] === b && p.data[i + 3] === 255) return true
    return false
  }
  test('every floor has its sofa, even with nobody on it', () => {
    expect(has(frame(0), '#c4675f')).toBe(true)
    expect(has(frame(1), '#c4675f')).toBe(true)
  })
  test('the ping-pong table, the football table and the counter are the hall only', () => {
    for (const c of ['#2c5fa8', '#2f8a3e', '#e9e3d3']) expect(has(frame(0), c)).toBe(true)
    expect(has(frame(1), '#2c5fa8')).toBe(false)
  })
})

describe('fades', () => {
  const frame = (list: SessionView[], now: number, fades: Fades | undefined): Painter => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map(list.map((x) => [x.id, x]))
    sc.sync(m.values(), true)
    drawRoom(p)
    drawFrame(p, sc, m, now, new Map(), { fades })
    return p
  }
  const one = [sv(1, 0, { repo: 'r' })]
  const two = [sv(1, 0, { repo: 'r' }), sv(2, 4, { repo: 'r' })]
  test('on the first frame nothing animates: a floor drawn with fades is the floor drawn without', () => {
    expect(frame(two, 1000, new Fades()).data).toEqual(frame(two, 1000, undefined).data)
  })
  test('a second island fades in over FADE_MS, then it is drawn as it is', () => {
    const f = new Fades()
    frame(one, 1000, f)
    const mid = frame(two, 1000 + FADE_MS / 2, f)
    expect(mid.data).not.toEqual(frame(two, 1000 + FADE_MS / 2, undefined).data)
    expect(mid.data).not.toEqual(frame(one, 1000 + FADE_MS / 2, undefined).data)
    expect(frame(two, 1000 + FADE_MS * 2, f).data).toEqual(frame(two, 1000 + FADE_MS * 2, undefined).data)
  })
  test('an island that goes fades out, then it is gone', () => {
    const f = new Fades()
    frame(two, 1000, f)
    expect(frame(one, 1000 + FADE_MS / 2, f).data).not.toEqual(frame(one, 1000 + FADE_MS / 2, undefined).data)
    expect(frame(one, 1000 + FADE_MS * 2, f).data).toEqual(frame(one, 1000 + FADE_MS * 2, undefined).data)
  })
  test('a reset floor (a reconnect) draws what it has at once', () => {
    const f = new Fades()
    frame(one, 1000, f)
    f.reset()
    expect(frame(two, 1100, f).data).toEqual(frame(two, 1100, undefined).data)
  })
})

describe('floor filter', () => {
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/shadows.spec.ts ./web/geometry.spec.ts ./web/sprites.spec.ts
```

Expected: FAIL. At the time of writing the run reports (the first lines):

```
(fail) living desks > a floor with nobody draws no desk
(fail) living desks > only the islands somebody sits in are drawn
(fail) lounge corner and hall furniture > every floor has its sofa, even with nobody on it
(fail) lounge corner and hall furniture > the ping-pong table, the football table and the counter are the hall only
(fail) fades > a second island fades in over FADE_MS, then it is drawn as it is
(fail) fades > an island that goes fades out, then it is gone
SyntaxError: Export named 'DECOR_FOOTPRINTS' not found in module 'web/shadows.ts'.
SyntaxError: Export named 'LOUNGE' not found in module 'web/layout.ts'.
```

- [ ] **Step 3: Implement**

Replace in `web/layout.ts`:

```ts
// The room: 16x17 cells, 12 desks in three islands of 2 by 2, two walled meeting rooms in the front strip, the lift on the left wall, decor along the walls.
```

with:

```ts
// The room: 16x17 cells, 12 desks in three islands of 2 by 2, a lounge corner, two walled meeting rooms in the front strip, the lift on the left wall, decor along the walls.
```

Replace in `web/layout.ts`:

```ts
// Top-left desk of each island: 0 and 1 on the back row, 2 in front on the left.
```

with:

```ts
// Top-left desk of each island: 0 and 1 on the back row, 2 in front on the left. The front right area is the lounge corner.
```

Replace in `web/layout.ts`:

```ts
const BLOCKED = new Set<string>(
```

with:

```ts
// Furniture that is not a desk: a box on the floor, in grid units.
export type Block = { gx: number; gy: number; w: number; d: number }
// The lounge corner takes the area of the old fourth island, on every floor: a sofa against its back, a low table, two plants.
export const LOUNGE = {
  sofa: { gx: 10, gy: 8, w: 3, d: 1 } as Block,
  table: { gx: 11, gy: 10, w: 1, d: 1 } as Block,
  plants: [{ gx: 9, gy: 8 }, { gx: 14, gy: 8 }] as GridPt[],
}
// The hall adds a reception counter on the left wall, a coffee bar on the right edge and the places of the football and ping-pong tables (decor until they get a life).
export const HALL = {
  counter: { gx: 0, gy: 9, w: 1, d: 3 } as Block,
  bar: { gx: 15, gy: 5, w: 1, d: 4 } as Block,
  football: { gx: 13, gy: 10, w: 2, d: 1 } as Block,
  pingpong: { gx: 12, gy: 11, w: 3, d: 1 } as Block,
}
const blockCells = (b: Block): string[] => {
  const out: string[] = []
  for (let x = b.gx; x < b.gx + b.w; x++) for (let y = b.gy; y < b.gy + b.d; y++) out.push(`${x},${y}`)
  return out
}

const BLOCKED = new Set<string>(
```

Replace in `web/layout.ts`:

```ts
for (const room of ROOM_WALLS) for (const c of room) BLOCKED.add(`${c.x},${c.y}`)
```

with:

```ts
for (const room of ROOM_WALLS) for (const c of room) BLOCKED.add(`${c.x},${c.y}`)
// The lounge and the hall furniture are blocked on every floor, drawn or not, so the walkable map is the same everywhere.
for (const b of [LOUNGE.sofa, LOUNGE.table, ...Object.values(HALL)]) for (const k of blockCells(b)) BLOCKED.add(k)
for (const pl of LOUNGE.plants) BLOCKED.add(`${pl.gx},${pl.gy}`)
```

Replace in `web/shadows.ts`:

```ts
import { CANVAS_H, CANVAS_W, DESKS, ORIGIN, RD, RW, TABLES } from './layout'
```

with:

```ts
import { CANVAS_H, CANVAS_W, DESKS, HALL, LOUNGE, ORIGIN, RD, RW, TABLES } from './layout'
```

Replace in `web/shadows.ts` from `// Floor footprints, the same places as desk() and DECOR in sprites.ts.` up to `export function onFloor`:

```ts
// Floor footprints, the same places as desk(), DECOR and the lounge in sprites.ts. The whiteboard, the window and the glass walls hang on walls or cast none: no shadow.
export const DESK_FOOTPRINTS: Foot[] = DESKS.map((d) => ({ gx: d.gx, gy: d.gy, w: 2, d: 0.95 })) // index = seat
export const DECOR_FOOTPRINTS: Foot[] = [
  { gx: 0.05, gy: 0.1, w: 0.55, d: 1.8 }, // bookshelf
  { gx: 14.1, gy: 0.15, w: 1.2, d: 0.7 }, // coffee machine
  { gx: 12.2, gy: 0.3, w: 0.6, d: 0.6 }, // plants
  { gx: 4.2, gy: 0.25, w: 0.6, d: 0.6 },
  { gx: 0.25, gy: 12.2, w: 0.6, d: 0.6 },
]
export const LOUNGE_FOOTPRINTS: Foot[] = [LOUNGE.sofa, LOUNGE.table, ...LOUNGE.plants.map((p) => ({ gx: p.gx + 0.2, gy: p.gy + 0.2, w: 0.6, d: 0.6 }))]
export const HALL_FOOTPRINTS: Foot[] = Object.values(HALL)
// The meeting tables, one per room.
export const TABLE_FOOTPRINTS: Foot[] = TABLES.map((t) => ({ gx: t.gx, gy: t.gy, w: 2, d: 1 }))

```

Replace in `web/shadows.ts`:

```ts
export function buildMask(w = CANVAS_W, h = CANVAS_H, tables = 0): Mask {
```

with:

```ts
export function buildMask(w = CANVAS_W, h = CANVAS_H, feet: readonly Foot[] = DECOR_FOOTPRINTS): Mask {
```

Replace in `web/shadows.ts`:

```ts
for (const f of [...FOOTPRINTS, ...TABLE_FOOTPRINTS.slice(0, tables)]) {
```

with:

```ts
for (const f of feet) {
```

Replace in `web/sprites.ts`:

```ts
import { CANVAS_H, CANVAS_W, DESKS, ISLAND_RECTS, ORIGIN, RD, RW, rugColor, rugRepos, ROOM_FLOORS, seatSpots, TABLES, WALL, type GridPt } from './layout'
```

with:

```ts
import { CANVAS_H, CANVAS_W, DESKS, HALL, ISLAND_ORIGINS, ISLAND_RECTS, LOUNGE, ORIGIN, RD, RW, ROOM_FLOORS, rugColor, rugRepos, seatSpots, TABLES, WALL, type Block, type GridPt } from './layout'
```

Replace in `web/sprites.ts`:

```ts
import { applyMask, avatarShadow, buildMask, type Mask } from './shadows'
```

with:

```ts
import type { Fades } from './fade'
import { applyMask, avatarShadow, buildMask, DECOR_FOOTPRINTS, DESK_FOOTPRINTS, HALL_FOOTPRINTS, LOUNGE_FOOTPRINTS, TABLE_FOOTPRINTS, type Mask } from './shadows'
```

Replace in `web/sprites.ts` from `// ---------- rugs (they depend on who sits where` up to `// ---------- meeting rooms (they depend on the floor`:

```ts
// ---------- rugs (they depend on who sits where, so they are drawn each frame under the furniture) ----------
const RUG_MEMORY = new Map<string, string>() // floor:island -> the last repo whose rug was drawn there, so a rug that fades out keeps its colour
function drawRugs(p: Painter, floor: number, repos: (string | null)[], levels: readonly number[]): void {
  repos.forEach((repo, k) => {
    const key = `${floor}:${k}`
    if (repo !== null) RUG_MEMORY.set(key, repo)
    const shown = repo ?? RUG_MEMORY.get(key)
    const level = levels[k] as number
    if (shown === undefined || level <= 0) return
    const r = ISLAND_RECTS[k] as (typeof ISLAND_RECTS)[number]
    const base = rugColor(shown)
    const poly: P[] = [at(r.x0, r.y0), at(r.x1, r.y0), at(r.x1, r.y1), at(r.x0, r.y1)]
    p.alpha = level
    p.fillPoly(poly, base)
    p.strokePoly(poly, shade(base, 0.7))
    p.strokePoly([at(r.x0 + 0.35, r.y0 + 0.35), at(r.x1 - 0.35, r.y0 + 0.35), at(r.x1 - 0.35, r.y1 - 0.35), at(r.x0 + 0.35, r.y1 - 0.35)], shade(base, 1.25))
    p.alpha = 1
  })
}

```

Replace in `web/sprites.ts`:

```ts
// ---------- furniture ----------
```

with:

```ts
// ---------- lounge corner and hall furniture ----------
function sofa(p: Painter, b: Block): void {
  p.box(b.gx, b.gy, b.w, b.d, 0, 7, '#c4675f', '#9a443d', '#7f3631') // seat
  p.box(b.gx, b.gy, b.w, 0.3, 7, 8, '#b5564e', '#9a443d', '#7f3631') // back
  for (const x of [b.gx, b.gx + b.w - 0.3]) p.box(x, b.gy + 0.3, 0.3, b.d - 0.3, 7, 3, '#b5564e', '#9a443d', '#7f3631') // arms
}

function lowTable(p: Painter, b: Block): void {
  p.box(b.gx + 0.1, b.gy + 0.1, b.w - 0.2, b.d - 0.2, 0, 5, '#d9c7a0', '#b39e74', '#97835d')
  const [x, y] = at(b.gx + 0.5, b.gy + 0.5, 5)
  p.px(x, y, '#ffffff')
  p.px(x + 1, y, '#ffffff')
}

function counter(p: Painter, b: Block): void {
  p.box(b.gx + 0.05, b.gy, b.w - 0.3, b.d, 0, 11, '#e9e3d3', '#bfb59d', '#a39a82')
  p.box(b.gx + 0.15, b.gy + 0.3, 0.3, 0.5, 11, 4, '#2c2f3b', '#3b3f4e', '#232631') // the screen
  const [x, y] = at(b.gx + 0.3, b.gy + 2.3, 11)
  p.px(x, y, '#ff9a1f')
  p.px(x + 1, y, '#ff9a1f')
}

function bar(p: Painter, b: Block): void {
  p.box(b.gx + 0.1, b.gy, b.w - 0.2, b.d, 0, 10, '#8a5a36', '#a86f43', '#7a4b2b')
  p.box(b.gx + 0.2, b.gy + 0.3, 0.4, 0.4, 10, 3, '#ffffff', '#f2f2f2', '#d8d8d8') // cups
  p.box(b.gx + 0.2, b.gy + 1.6, 0.4, 0.4, 10, 3, '#ffffff', '#f2f2f2', '#d8d8d8')
  coffee(p, b.gx - 0.1, b.gy + 2.8, null)
}

function gameTable(p: Painter, b: Block, top: string, left: string, right: string): void {
  for (const [lx, ly] of [[0.1, 0.1], [b.w - 0.25, 0.1], [0.1, b.d - 0.25], [b.w - 0.25, b.d - 0.25]]) p.box(b.gx + lx, b.gy + ly, 0.15, 0.15, 0, 8, C.leg, C.leg, C.leg)
  p.box(b.gx, b.gy, b.w, b.d, 8, 3, top, left, right)
  p.line(...at(b.gx + b.w / 2, b.gy, 12), ...at(b.gx + b.w / 2, b.gy + b.d, 12), '#ffffff') // the net, or the middle line
}

// ---------- furniture ----------
```

Replace in `web/sprites.ts`:

```ts
// ---------- characters ----------
```

with:

```ts
// The lounge corner on every floor; the hall adds its counter, its coffee bar and the places of the football and ping-pong tables.
function loungeItems(p: Painter, floor: number, items: Item[]): void {
  const mid = (b: Block): number => b.gx + b.w / 2 + b.gy + b.d / 2
  items.push({ depth: mid(LOUNGE.sofa), draw: () => sofa(p, LOUNGE.sofa) })
  items.push({ depth: mid(LOUNGE.table), draw: () => lowTable(p, LOUNGE.table) })
  for (const pl of LOUNGE.plants) items.push({ depth: pl.gx + pl.gy + 1, draw: () => plant(p, pl.gx + 0.2, pl.gy + 0.2, false) })
  if (floor !== 0) return
  items.push({ depth: mid(HALL.counter), draw: () => counter(p, HALL.counter) })
  items.push({ depth: mid(HALL.bar), draw: () => bar(p, HALL.bar) })
  items.push({ depth: mid(HALL.football), draw: () => gameTable(p, HALL.football, '#2f8a3e', '#256b30', '#1d5526') })
  items.push({ depth: mid(HALL.pingpong), draw: () => gameTable(p, HALL.pingpong, '#2c5fa8', '#234c86', '#1b3b69') })
}

// ---------- characters ----------
```

Replace in `web/sprites.ts` from `const masks = new Map<number, Mask>()` up to `export const HALO`:

```ts
const masks = new Map<string, Mask>() // the furniture's shadows, baked on first use, one per set of furniture shown
// fades: absent, everything is at its state at once.
export type FrameOpts = { light?: Light; effects?: Effects; selected?: number | null; floor?: number; fades?: Fades }

```

Replace in `web/sprites.ts`:

```ts
  const repos = rugRepos(here)
  drawRugs(p, repos)
  // The hall shows both rooms; a repo floor the first, and the second only while a meeting is in it.
  const inUse = scene.roomsInUse(floor)
  const rooms = TABLES.map((_, r) => floor === 0 || r === 0 || inUse.has(r))
  meetingRugs(p, rooms)
  const tables = rooms.filter(Boolean).length
  let mask = masks.get(tables)
  if (!mask) masks.set(tables, (mask = buildMask(CANVAS_W, CANVAS_H, tables)))
  applyMask(p, mask)
```

with:

```ts
  const repos = rugRepos(here)
  // Only the islands somebody sits in are drawn; each fades in or out through `fades`.
  const level = (key: string, on: boolean): number => (opts.fades ? opts.fades.level(`${floor}:${key}`, on, now) : on ? 1 : 0)
  const sat = new Set<number>()
  for (const s of here) if (s.seat !== null) sat.add(islandOf(s.seat))
  const islands = ISLAND_ORIGINS.map((_, k) => level(`island:${k}`, sat.has(k)))
  drawRugs(p, floor, repos, islands)
  // The hall shows both rooms; a repo floor the first, and the second only while a meeting is in it.
  const inUse = scene.roomsInUse(floor)
  const rooms = TABLES.map((_, r) => floor === 0 || r === 0 || inUse.has(r))
  meetingRugs(p, rooms)
  const tables = rooms.filter(Boolean).length
  const feet = [...DECOR_FOOTPRINTS, ...LOUNGE_FOOTPRINTS, ...(floor === 0 ? HALL_FOOTPRINTS : []), ...DESK_FOOTPRINTS.filter((_, i) => (islands[islandOf(i)] as number) > 0), ...TABLE_FOOTPRINTS.filter((_, r) => rooms[r])]
  const maskKey = `${floor === 0 ? 'h' : 'f'}:${islands.map((v) => (v > 0 ? 1 : 0)).join('')}:${rooms.map((v) => (v ? 1 : 0)).join('')}`
  let mask = masks.get(maskKey)
  if (!mask) masks.set(maskKey, (mask = buildMask(CANVAS_W, CANVAS_H, feet)))
  applyMask(p, mask)
```

Replace in `web/sprites.ts`:

```ts
  DESKS.forEach((d, i) => items.push({ depth: deskDepth(d), draw: () => {
    const typist = typists.get(i)
    const s = bySeat.get(i)
    desk(p, d.gx, d.gy, {
      seat: i, mode: screenMode(s), clock: now + (s ? phaseOf(s.id) : 0), night: night > 0.35,
      typing: typist === undefined ? null : { t: now + phaseOf(typist.id), skin: lookOf(typist.key, typist.family).skin },
    })
  } }))
  for (const make of DECOR) items.push(make(p, sipper ? steam(now) : null))
```

with:

```ts
  DESKS.forEach((d, i) => {
    const lv = islands[islandOf(i)] as number
    if (lv <= 0) return
    items.push({ depth: deskDepth(d), draw: () => {
      const typist = typists.get(i)
      const s = bySeat.get(i)
      p.alpha = lv
      desk(p, d.gx, d.gy, {
        seat: i, mode: screenMode(s), clock: now + (s ? phaseOf(s.id) : 0), night: night > 0.35,
        typing: typist === undefined ? null : { t: now + phaseOf(typist.id), skin: lookOf(typist.key, typist.family).skin },
      })
      p.alpha = 1
    } })
  })
  for (const make of DECOR) items.push(make(p, sipper ? steam(now) : null))
  loungeItems(p, floor, items)
```

The lounge (sofa, low table, two plants) takes the area of the old fourth island, on every floor. The hall adds a reception counter on the left wall, a coffee bar on the right edge, and the places of the football and ping-pong tables, drawn as furniture only. These positions are a design choice of this plan, the spec only names the pieces. Their cells are blocked on every floor, drawn or not, so `walkable` stays the same everywhere and a path computed for one floor is valid on the others. `RUG_MEMORY` remembers the last repo of each island so a rug that fades out keeps its colour while its repo is already gone from the view.


- [ ] **Step 4: Run the suite and see it pass**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, nothing failing.

- [ ] **Step 5: Commit**

```bash
rtk git add web/layout.ts web/geometry.spec.ts web/shadows.ts web/shadows.spec.ts web/sprites.ts web/sprites.spec.ts
rtk git commit -m "feat(web): only occupied islands, a lounge corner, the hall furniture"
```

### Task 9: Glass-walled meeting rooms and the second-room fade

**Files:**
- Modify: `web/sprites.ts` (glass panes, door gap, rug of a room, rooms by level)
- Modify: `web/sprites.spec.ts`

**Existing tests that change, and why:**
- `web/sprites.spec.ts` "meeting rooms": the old test looked at the wood of a table for the number of tables on a floor. It now covers the two rooms of the hall, the second room of a repo floor that appears with the second meeting and goes with it, and the glass walls and the door gap.

- [ ] **Step 1: Write the failing tests**

Replace in `web/sprites.spec.ts`:

```ts
describe('meeting rooms', () => {
  const top = (floor: number, t: number): number[] => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p)
    drawFrame(p, new Scene(), new Map(), 0, new Map(), { floor })
    const tb = TABLES[t] as (typeof TABLES)[number]
    const [x, y] = at(tb.gx + 1, tb.gy + 0.5, 11)
    const i = (Math.round(y) * CANVAS_W + Math.round(x)) * 4
    return [...p.data.slice(i, i + 3)]
  }
  test('floor 0 has two tables, a repo floor one', () => {
    const wood = [0xd9, 0xc7, 0xa0]
    expect(top(0, 0)).toEqual(wood)
    expect(top(0, 1)).toEqual(wood)
    expect(top(1, 0)).toEqual(wood)
    expect(top(1, 1)).not.toEqual(wood)
  })
})
```

with:

```ts
describe('meeting rooms', () => {
  const ag = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, type: 'Explore', desc: '', startedAt: i }))
  const meeting = (id: number, seat: number, over: Partial<SessionView> = {}) => sv(id, seat, { tool: 'Agent', agents: ag(1), floor: 1, repo: 'mono', arrivedAt: id, ...over })
  // the pixel at the top of table t, wood when the room is drawn
  const frame = (floor: number, list: SessionView[], opts: Parameters<typeof drawFrame>[5] = {}) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    sc.setView(floor)
    const m = new Map(list.map((s) => [s.id, s]))
    sc.sync(m.values(), true)
    for (let i = 0; i < 200; i++) { sc.tick(m, i * 100, i * 100); sc.step(100) }
    drawRoom(p)
    drawFrame(p, sc, m, 0, new Map(), { floor, ...opts })
    return p
  }
  const rgb = (p: Painter, x: number, y: number): number[] => [...p.data.slice((Math.round(y) * CANVAS_W + Math.round(x)) * 4, (Math.round(y) * CANVAS_W + Math.round(x)) * 4 + 3)]
  const wood = [0xd9, 0xc7, 0xa0]
  const tableTop = (p: Painter, t: number): number[] => {
    const tb = TABLES[t] as (typeof TABLES)[number]
    return rgb(p, ...at(tb.gx + 1, tb.gy + 0.5, 11))
  }
  test('the hall has its two rooms, a repo floor the first one only', () => {
    expect(tableTop(frame(0, []), 0)).toEqual(wood)
    expect(tableTop(frame(0, []), 1)).toEqual(wood)
    expect(tableTop(frame(1, [sv(1, 0, { floor: 1, repo: 'mono' })]), 0)).toEqual(wood)
    expect(tableTop(frame(1, [sv(1, 0, { floor: 1, repo: 'mono' })]), 1)).not.toEqual(wood)
  })
  test('a repo floor sets its second room up while two meetings run, and removes it once it is empty', () => {
    const two = [meeting(1, 0), meeting(2, 4)]
    expect(tableTop(frame(1, two), 1)).toEqual(wood)
    const one = [meeting(1, 0), sv(2, 4, { floor: 1, repo: 'mono' })]
    expect(tableTop(frame(1, one), 1)).not.toEqual(wood)
  })
  test('the glass walls and the door of a room are drawn: a rail on the north wall, a gap at the door', () => {
    const p = frame(0, [])
    const rail = [0xf1, 0xe7, 0xcf]
    expect(rgb(p, ...at(5.5, 13.5, 15))).toEqual(rail)
    expect(rgb(p, ...at(3.5, 13.5, 15))).not.toEqual(rail)
    expect(rgb(p, ...at(2.5, 14.5, 15))).toEqual(rail) // the west wall
  })
})
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/sprites.spec.ts
```

Expected: FAIL. At the time of writing the run reports (the first lines):

```
(fail) meeting rooms > the glass walls and the door of a room are drawn: a rail on the north wall, a gap at the door
```

- [ ] **Step 3: Implement**

Replace in `web/sprites.ts`:

```ts
import { CANVAS_H, CANVAS_W, DESKS, HALL, ISLAND_ORIGINS, ISLAND_RECTS, LOUNGE, ORIGIN, RD, RW, ROOM_FLOORS, rugColor, rugRepos, seatSpots, TABLES, WALL, type Block, type GridPt } from './layout'
```

with:

```ts
import { CANVAS_H, CANVAS_W, DESKS, HALL, ISLAND_ORIGINS, ISLAND_RECTS, LOUNGE, ORIGIN, RD, RW, ROOM_DOORS, ROOM_FLOORS, ROOM_WALLS, rugColor, rugRepos, seatSpots, TABLES, WALL, type Block, type GridPt } from './layout'
```

Replace in `web/sprites.ts` from `// ---------- meeting rooms (they depend on the floor` up to `function meetingTable(`:

```ts
// ---------- meeting rooms (they depend on the floor, so they are drawn each frame) ----------
const TABLE_RUG = '#5c6b8a'
const GLASS_H = 15 // low glass walls: the inside stays visible
function meetingRug(p: Painter, room: number, level: number): void {
  const f = ROOM_FLOORS[room] as (typeof ROOM_FLOORS)[number]
  const poly: P[] = [at(f.x0, f.y0), at(f.x1, f.y0), at(f.x1, f.y1), at(f.x0, f.y1)]
  p.alpha = level
  p.fillPoly(poly, TABLE_RUG)
  p.strokePoly(poly, shade(TABLE_RUG, 0.7))
  p.alpha = 1
}

// One pane of the glass wall between two floor points: a pale tint, a top rail, a base line and a post at each end.
function pane(p: Painter, x0: number, y0: number, x1: number, y1: number, level: number): void {
  p.alpha = level * 0.4
  p.fillPoly([at(x0, y0, 0), at(x1, y1, 0), at(x1, y1, GLASS_H), at(x0, y0, GLASS_H)], C.glass)
  p.alpha = level
  p.line(...at(x0, y0, GLASS_H), ...at(x1, y1, GLASS_H), C.frame)
  p.line(...at(x0, y0, 0), ...at(x1, y1, 0), C.trimd)
  p.line(...at(x0, y0, 0), ...at(x0, y0, GLASS_H), C.frame)
  p.line(...at(x1, y1, 0), ...at(x1, y1, GLASS_H), C.frame)
  p.alpha = 1
}

// The door of a room: two posts and a lintel across the gap of the north wall, and a small plate.
function roomDoor(p: Painter, x: number, y: number, level: number): void {
  const gy = y + 0.5
  p.alpha = level
  for (const gx of [x + 0.04, x + 0.96]) p.line(...at(gx, gy, 0), ...at(gx, gy, 24), C.door)
  p.line(...at(x + 0.04, gy, 24), ...at(x + 0.96, gy, 24), C.door)
  p.line(...at(x + 0.04, gy, 25), ...at(x + 0.96, gy, 25), C.trim)
  const [sx, sy] = at(x + 0.5, gy, 21)
  p.px(sx, sy, '#ff9a1f')
  p.px(sx + 1, sy, '#ff9a1f')
  p.alpha = 1
}

// The wall items of a room, one per cell so each sorts against the avatars next to it.
function roomWalls(p: Painter, room: number, level: number, items: Item[]): void {
  for (const c of ROOM_WALLS[room] as (typeof ROOM_WALLS)[number]) {
    const depth = c.x + c.y + 1
    if (c.h) items.push({ depth, draw: () => pane(p, c.x, c.y + 0.5, c.x + 1, c.y + 0.5, level) })
    if (c.v) items.push({ depth, draw: () => pane(p, c.x + 0.5, c.y, c.x + 0.5, c.y + 1, level) })
  }
  const d = ROOM_DOORS[room] as (typeof ROOM_DOORS)[number]
  items.push({ depth: d.x + d.y + 1, draw: () => roomDoor(p, d.x, d.y, level) })
}

```

Replace in `web/sprites.ts`:

```ts
  // The hall shows both rooms; a repo floor the first, and the second only while a meeting is in it.
  const inUse = scene.roomsInUse(floor)
  const rooms = TABLES.map((_, r) => floor === 0 || r === 0 || inUse.has(r))
  meetingRugs(p, rooms)
  const tables = rooms.filter(Boolean).length
```

with:

```ts
  // The hall shows both rooms; a repo floor the first, and the second only while a meeting is in it. The second room fades in and out like an island.
  const inUse = scene.roomsInUse(floor)
  const rooms = TABLES.map((_, r) => level(`room:${r}`, floor === 0 || r === 0 || inUse.has(r)))
  rooms.forEach((lv, r) => { if (lv > 0) meetingRug(p, r, lv) })
```

Replace in `web/sprites.ts`:

```ts
...TABLE_FOOTPRINTS.filter((_, r) => rooms[r])]
```

with:

```ts
...TABLE_FOOTPRINTS.filter((_, r) => (rooms[r] as number) > 0)]
```

Replace in `web/sprites.ts`:

```ts
${rooms.map((v) => (v ? 1 : 0)).join('')}`
```

with:

```ts
${rooms.map((v) => (v > 0 ? 1 : 0)).join('')}`
```

Replace in `web/sprites.ts`:

```ts
  for (let i = 0; i < tables; i++) {
    const t = TABLES[i] as GridPt
    items.push({ depth: t.gx + 1 + t.gy + 0.5, draw: () => meetingTable(p, t) })
    for (let k = 0; k < MEETING_SEATS; k++) {
      const at0 = (CHAIRS[i] as GridPt[])[k] as GridPt
      items.push({ depth: at0.gx + at0.gy - 0.05, draw: () => chair(p, at0.gx, at0.gy) })
    }
  }
```

with:

```ts
  rooms.forEach((lv, r) => {
    if (lv <= 0) return
    roomWalls(p, r, lv, items)
    const t = TABLES[r] as GridPt
    items.push({ depth: t.gx + 1 + t.gy + 0.5, draw: () => { p.alpha = lv; meetingTable(p, t); p.alpha = 1 } })
    for (let k = 0; k < MEETING_SEATS; k++) {
      const at0 = (CHAIRS[r] as GridPt[])[k] as GridPt
      items.push({ depth: at0.gx + at0.gy - 0.05, draw: () => { p.alpha = lv; chair(p, at0.gx, at0.gy); p.alpha = 1 } })
    }
  })
```

The walls are low panes (15 px high), so the inside stays visible. Each wall cell is its own depth-sorted item, so an avatar walking in front of a pane is drawn over it and one behind it is drawn under it. The door is a gap in the north wall (a post on each side and a lintel). The rug, walls, door, table and chairs of a room all take the same fade level, so the second room fades as one piece.

The pixel assertions of "meeting rooms" read the rail colour (`#f1e7cf`) at a grid point and the wood of the table top (`#d9c7a0`). They hold because the frame is drawn with no light tint. If a colour in `C` changes, measure the new pixel with the loop in the test before editing the bound.


- [ ] **Step 4: Run the suite and see it pass**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, nothing failing.

- [ ] **Step 5: Commit**

```bash
rtk git add web/sprites.ts web/sprites.spec.ts
rtk git commit -m "feat(web): glass-walled meeting rooms"
```

### Task 10: Asleep floors on the page: the dark room and the dark slab

**Files:**
- Modify: `web/desk.ts` (screenMode(asleep))
- Modify: `web/desk.spec.ts`
- Modify: `web/sprites.ts` (asleep option, tint)
- Modify: `web/sprites.spec.ts`
- Modify: `web/floors.ts` (Slab.asleep, slabTitle, the hall in the wording)
- Modify: `shared/wire.ts` (comment)
- Modify: `web/floors.spec.ts`
- Modify: `web/building.ts` (asleep class)
- Modify: `web/style.css` (asleep slab colours)

**Existing tests that change, and why:**
- `web/floors.spec.ts` "the title is the repo and the session count": the hall is named "hall" (it was "shared floor"), a sleeping floor says so; the `F` helper builds a `FloorInfo` with `asleep`. Five other titles only change the word "shared floor" to "hall" (and "door" to "lift" in the flight test).

- [ ] **Step 1: Write the failing tests**

Replace in `web/desk.spec.ts`:

```ts
  test('the screen reads the session tool only: a subagent tool on the view changes nothing', () => {
```

with:

```ts
  test('on a sleeping floor every screen is off, whatever the session does', () => {
    expect(screenMode({ status: 'working', tool: 'Bash' }, true)).toBe('off')
    expect(screenMode({ status: 'idle' }, true)).toBe('off')
    expect(screenMode(undefined, true)).toBe('off')
  })
  test('the screen reads the session tool only: a subagent tool on the view changes nothing', () => {
```

Replace in `web/sprites.spec.ts`:

```ts
describe('floor filter', () => {
```

with:

```ts
describe('asleep floors', () => {
  const frame = (asleep: boolean, light?: ReturnType<typeof lightAt>): Painter => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0, { repo: 'r', status: 'idle' })]])
    sc.sync(m.values(), true)
    drawRoom(p)
    drawFrame(p, sc, m, 0, new Map(), { asleep, light })
    return p
  }
  const lum = (p: Painter) => { let t = 0; for (let i = 0; i < p.data.length; i += 4) t += (p.data[i] as number) + (p.data[i + 1] as number) + (p.data[i + 2] as number); return t }
  const has = (p: Painter, hex: string) => {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16)
    for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === r && p.data[i + 1] === g && p.data[i + 2] === b && p.data[i + 3] === 255) return true
    return false
  }
  test('a sleeping floor is drawn darker', () => {
    expect(lum(frame(true))).toBeLessThan(lum(frame(false)) * 0.8)
  })
  test('its lamps are off at night: the lit lamp colour is gone (the desk of seat 0 has a lamp)', () => {
    const night = { ...lightAt(3 * 60), mul: [1, 1, 1] as [number, number, number] }
    expect(deskItems(0)).toContain('lamp')
    expect(has(frame(false, night), '#fff3a0')).toBe(true)
    expect(has(frame(true, night), '#fff3a0')).toBe(false)
  })
})

describe('floor filter', () => {
```

Replace in `web/floors.spec.ts`:

```ts
const F = (n: number, repo: string | null = null, count = 1): FloorInfo => ({ n, repo, count })
```

with:

```ts
const F = (n: number, repo: string | null = null, count = 1, asleep = false): FloorInfo => ({ n, repo, count, asleep })
```

Replace in `web/floors.spec.ts`:

```ts
  test('a slab is in alert while a session there waits on a permission', () => {
```

with:

```ts
  test('a slab carries the asleep state of its floor', () => {
    const slabs = slabsOf([F(0), F(1, 'mono', 2, true), F(2, 'infra', 3)], [], 0, 0)
    expect(slabs.map((s) => s.asleep)).toEqual([false, true, false])
  })
  test('a slab is in alert while a session there waits on a permission', () => {
```

Replace in `web/floors.spec.ts`:

```ts
  test('the title is the repo and the session count', () => {
    expect(slabTitle({ repo: 'mono', count: 2 })).toBe('mono · 2 sessions')
    expect(slabTitle({ repo: null, count: 1 })).toBe('shared floor · 1 session')
  })
```

with:

```ts
  test('the title is the repo and the session count', () => {
    expect(slabTitle({ repo: 'mono', count: 2, asleep: false })).toBe('mono · 2 sessions')
    expect(slabTitle({ repo: null, count: 1, asleep: false })).toBe('hall · 1 session')
    expect(slabTitle({ repo: 'mono', count: 1, asleep: true })).toBe('mono · 1 session · asleep')
  })
```

Replace in `web/floors.spec.ts`:

```ts
test('the stored repo when it still has a floor, else the shared floor'
```

with:

```ts
test('the stored repo when it still has a floor, else the hall'
```

Replace in `web/floors.spec.ts`:

```ts
test('the repo of a floor number, null for the shared floor or an unknown number'
```

with:

```ts
test('the repo of a floor number, null for the hall or an unknown number'
```

Replace in `web/floors.spec.ts`:

```ts
test('a floor that is not there steps to the shared floor'
```

with:

```ts
test('a floor that is not there steps to the hall'
```

Replace in `web/floors.spec.ts`:

```ts
test('a repo with no floor any more falls back to the shared floor'
```

with:

```ts
test('a repo with no floor any more falls back to the hall'
```

Replace in `web/floors.spec.ts`:

```ts
test('a flight to the door uses the sender floor, an unknown sender the shared floor'
```

with:

```ts
test('a flight to the lift (a name that matches nobody) uses the sender floor, an unknown sender the hall'
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/desk.spec.ts ./web/sprites.spec.ts ./web/floors.spec.ts
```

Expected: FAIL. At the time of writing the run reports (the first lines):

```
(fail) screenMode > on a sleeping floor every screen is off, whatever the session does
(fail) asleep floors > a sleeping floor is drawn darker
(fail) asleep floors > its lamps are off at night: the lit lamp colour is gone (the desk of seat 0 has a lamp)
(fail) slabsOf > a slab carries the asleep state of its floor
(fail) labels and slide > the title is the repo and the session count
```

- [ ] **Step 3: Implement**

Replace in `web/desk.ts`:

```ts
// The monitor follows the session's own tool (the main thread): a subagent's tools never reach SessionView.tool.
export function screenMode(s: Pick<SessionView, 'status' | 'tool'> | undefined): ScreenMode {
  if (!s || s.status === 'stale') return 'off'
```

with:

```ts
// The monitor follows the session's own tool (the main thread): a subagent's tools never reach SessionView.tool. On a sleeping floor every screen is off.
export function screenMode(s: Pick<SessionView, 'status' | 'tool'> | undefined, asleep = false): ScreenMode {
  if (asleep || !s || s.status === 'stale') return 'off'
```

Replace in `web/sprites.ts`:

```ts
// fades: absent, everything is at its state at once.
export type FrameOpts = { light?: Light; effects?: Effects; selected?: number | null; floor?: number; fades?: Fades }
```

with:

```ts
// fades: absent, everything is at its state at once. asleep: the floor is dark, screens and lamps are off.
export type FrameOpts = { light?: Light; effects?: Effects; selected?: number | null; floor?: number; fades?: Fades; asleep?: boolean }
export const ASLEEP_MUL: readonly [number, number, number] = [0.55, 0.58, 0.74] // what is left of each channel on a sleeping floor
```

Replace in `web/sprites.ts`:

```ts
  const floor = opts.floor ?? 0
  const here = [...sessions.values()]
```

with:

```ts
  const floor = opts.floor ?? 0
  const asleep = opts.asleep === true
  const here = [...sessions.values()]
```

Replace in `web/sprites.ts`:

```ts
  const night = opts.light?.night ?? 0
  DESKS.forEach(
```

with:

```ts
  const night = asleep ? 0 : opts.light?.night ?? 0
  DESKS.forEach(
```

Replace in `web/sprites.ts`:

```ts
mode: screenMode(s), clock: now + (s ? phaseOf(s.id) : 0), night: night > 0.35,
```

with:

```ts
mode: screenMode(s, asleep), clock: now + (s ? phaseOf(s.id) : 0), night: night > 0.35,
```

Replace in `web/sprites.ts`:

```ts
    if (night > 0.35) nightLights(p, typists, night)
  }
```

with:

```ts
    if (night > 0.35) nightLights(p, typists, night)
  }
  if (asleep) tint(p, ASLEEP_MUL)
```

Replace in `web/floors.ts`:

```ts
// The page views a floor by its repo (null is the shared floor 0)
```

with:

```ts
// The page views a floor by its repo (null is the hall, floor 0)
```

Replace in `web/floors.ts`:

```ts
// The stored repo when it still has a floor, else the shared floor.
```

with:

```ts
// The stored repo when it still has a floor, else the hall.
```

Replace in `web/floors.ts`:

```ts
a repo with no floor any more is the shared floor (a live fallback
```

with:

```ts
a repo with no floor any more is the hall (a live fallback
```

Replace in `shared/wire.ts`:

```ts
// 0 is the shared floor, 1..N the repo floors; seat is per floor
```

with:

```ts
// 0 is the hall, 1..N the repo floors; seat is per floor
```

Replace in `web/floors.ts`:

```ts
export type Slab = { n: number; repo: string | null; count: number; current: boolean; alert: boolean }
```

with:

```ts
export type Slab = { n: number; repo: string | null; count: number; asleep: boolean; current: boolean; alert: boolean }
```

Replace in `web/floors.ts`:

```ts
// One slab per floor, the top floor first. A slab is in alert while
```

with:

```ts
// One slab per floor, the top floor first (the hall is at the bottom). A slab is dark while its floor sleeps, and in alert while
```

Replace in `web/floors.ts`:

```ts
count: f.count, current: f.n === current,
```

with:

```ts
count: f.count, asleep: f.asleep, current: f.n === current,
```

Replace in `web/floors.ts`:

```ts
export const slabTitle = (s: Pick<Slab, 'repo' | 'count'>): string => `${s.repo ?? 'shared floor'} · ${s.count} session${s.count === 1 ? '' : 's'}`
```

with:

```ts
export const slabTitle = (s: Pick<Slab, 'repo' | 'count' | 'asleep'>): string => `${s.repo ?? 'hall'} · ${s.count} session${s.count === 1 ? '' : 's'}${s.asleep ? ' · asleep' : ''}`
```

Replace in `web/building.ts`:

```ts
// The mini building on the right edge: one isometric slab per floor, a raised hand on a slab in alert. Text only through attributes.
```

with:

```ts
// The mini building on the right edge: one isometric slab per floor (the hall at the bottom), dark while its floor sleeps, a raised hand on a slab in alert. Text only through attributes.
```

Replace in `web/building.ts`:

```ts
b.className = `slab${s.current ? ' current' : ''}${s.alert ? ' alert' : ''}`
```

with:

```ts
b.className = `slab${s.asleep ? ' asleep' : ''}${s.current ? ' current' : ''}${s.alert ? ' alert' : ''}`
```

Replace in `web/style.css`:

```css
.slab .r { fill: #222a44; }
.slab.current .top { fill: #f4c430; }
.slab.current .l { fill: #c9a024; }
.slab.current .r { fill: #a8831c; }
```

with:

```css
.slab .r { fill: #222a44; }
.slab.asleep .top { fill: #1a1f33; }
.slab.asleep .l { fill: #141829; }
.slab.asleep .r { fill: #10131f; }
.slab.current .top { fill: #f4c430; }
.slab.current .l { fill: #c9a024; }
.slab.current .r { fill: #a8831c; }
.slab.asleep.current .top { fill: #8a7430; }
.slab.asleep.current .l { fill: #6b5a1c; }
.slab.asleep.current .r { fill: #54480f; }
```

A sleeping floor is drawn like any floor, then every pixel is multiplied by `ASLEEP_MUL` = (0.55, 0.58, 0.74): darker and bluer than night. Its screens are off (`screenMode(..., true)`) and its lamps are not lit (`night` is forced to 0, so no `nightLights` and no lit lamp), and the tint is applied last, after the day-night tint. The two multipliers are a guess at what reads as "dark but legible"; they are not measured against anything but the test "a sleeping floor is drawn darker" (sum of channels under 0.8 of the awake frame). If the room looks too dark or too bright in the manual check, change `ASLEEP_MUL` and keep that test.


- [ ] **Step 4: Run the suite and see it pass**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, nothing failing.

- [ ] **Step 5: Commit**

```bash
rtk git add web/desk.ts web/desk.spec.ts web/sprites.ts web/sprites.spec.ts web/floors.ts shared/wire.ts web/floors.spec.ts web/building.ts web/style.css
rtk git commit -m "feat(web): a sleeping floor is drawn dark, its slab too"
```

### Task 11: Wire the page: fades and the asleep floor

**Files:**
- Modify: `web/main.ts` (Fades, asleep, reset on a snapshot)

<!-- no-red -->

- [ ] **Step 1: Check the starting point (no unit test can load `web/main.ts`: it needs a browser)**

```bash
rtk grep -n "fades\|asleep" web/main.ts
```
Expected: one match, the initial `floors` literal that Task 3 changed.

- [ ] **Step 2: Implement**

Replace in `web/main.ts`:

```ts
import { Effects } from './effects'
```

with:

```ts
import { Effects } from './effects'
import { Fades } from './fade'
```

Replace in `web/main.ts`:

```ts
let viewRepo: string | null = null // the floor on screen, by its repo (null is the shared floor): the number below follows it
```

with:

```ts
let viewRepo: string | null = null // the floor on screen, by its repo (null is the hall): the number below follows it
```

Replace in `web/main.ts`:

```ts
const effects = new Effects()
```

with:

```ts
const effects = new Effects()
const fades = new Fades() // islands and meeting rooms that appear or go fade; a snapshot (page load, reconnect) animates nothing
```

Replace in `web/main.ts`:

```ts
// floors or weather changed: the page falls back to the shared floor when the one it shows is gone
```

with:

```ts
// floors or weather changed: the page falls back to the hall when the one it shows is gone
```

Replace in `web/main.ts`:

```ts
    lastFloor.rebuild(j.sessions)
```

with:

```ts
    lastFloor.rebuild(j.sessions)
    fades.reset()
```

Replace in `web/main.ts`:

```ts
{ light, effects, selected, floor: viewFloor })
```

with:

```ts
{ light, effects, selected, floor: viewFloor, fades: reduced ? undefined : fades, asleep: floors.find((f) => f.n === viewFloor)?.asleep === true })
```

`web/main.ts` has no spec, so this task is covered by the page build and by the manual check of Task 13. `fades.reset()` runs on every `/state` snapshot (page load and each reconnect), which is what makes those two animate nothing; a user with `prefers-reduced-motion` gets no fade at all (`reduced` is the page's existing flag).


- [ ] **Step 3: Run the suite and see it pass**

```bash
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
rtk bun test daemon shared web adapters
```

Expected: PASS, nothing failing.

- [ ] **Step 4: Commit**

```bash
rtk git add web/main.ts
rtk git commit -m "feat(web): the page fades islands and rooms, and darkens a sleeping floor"
```

### Task 12: Version 0.7.0 and the README

**Files:**
- Modify: `adapters/manifests.spec.ts`
- Modify: `.claude-plugin/plugin.json` (version)
- Modify: `agents/codex/plugins/openspace/.codex-plugin/plugin.json` (version)
- Modify: `agents/antigravity/plugin.json` (version)
- Modify: `README.md` (floors, islands, meetings, limits)

**Existing tests that change, and why:**
- `adapters/manifests.spec.ts` "the Claude Code plugin and both agent plugins share one version": the three versions are 0.7.0 together (the test keeps the three manifests in step).

- [ ] **Step 1: Write the failing tests**

Replace in `adapters/manifests.spec.ts`:

```ts
test('the Claude Code plugin and both agent plugins share one version, 0.6.0', () => {
```

with:

```ts
test('the Claude Code plugin and both agent plugins share one version, 0.7.0', () => {
```

Replace in `adapters/manifests.spec.ts`:

```ts
expect(v).toEqual(['0.6.0', '0.6.0', '0.6.0'])
```

with:

```ts
expect(v).toEqual(['0.7.0', '0.7.0', '0.7.0'])
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./adapters/manifests.spec.ts
```

Expected: FAIL. At the time of writing the run reports (the first lines):

```
(fail) versions > the Claude Code plugin and both agent plugins share one version, 0.7.0
```

- [ ] **Step 3: Implement**

Replace in `.claude-plugin/plugin.json`:

```json
"version": "0.6.0",
```

with:

```json
"version": "0.7.0",
```

Replace in `agents/codex/plugins/openspace/.codex-plugin/plugin.json`:

```json
"version": "0.6.0",
```

with:

```json
"version": "0.7.0",
```

Replace in `agents/antigravity/plugin.json`:

```json
"version": "0.6.0",
```

with:

```json
"version": "0.7.0",
```

Replace in `README.md`:

```md
Repos with several live sessions get their own floor, a session waiting on its subagents holds a meeting at a table, and the sky shows how much of your usage quota is left.
```

with:

```md
Every repo with a live session gets its own floor above the hall, a floor idle for five minutes goes dark, a session waiting on its subagents holds a meeting in a glass-walled room, and the sky shows how much of your usage quota is left.
```

Replace in `README.md`:

```md
without one it is named `antigravity` and sits on the shared floor.
```

with:

```md
without one it is named `antigravity` and sits in the hall.
```

Replace in `README.md`:

```md
A `SendMessage` to a name that matches no session flies out the door.
```

with:

```md
A `SendMessage` to a name that matches no session flies into the lift.
```

Replace in `README.md`:

```md
- Islands: four islands of four desks. A new session sits in an island already used by its repo, else in an empty one, else anywhere free. The rug under an island takes its colour from the repo of the oldest session currently on that island.
```

with:

```md
- Islands: three islands of four desks per floor. A new session takes the lowest free seat of its floor, so the islands fill in order, and a session that leaves leaves a gap that nobody fills. Only the islands somebody sits in are drawn, and they fade in and out. The rug under an island takes its colour from the repo of the oldest session currently on that island. The front right corner is a lounge with a sofa; the hall also has a reception counter, a coffee bar and the places of a football table and a ping-pong table.
```

Replace in `README.md`:

```md
- Floors: a repo with 2 or more live sessions gets its own floor, every other session sits on the shared floor 0. The floors follow the live session count at every change, and the floor key is the repo folder name, so two repos with the same folder name share a floor. A small building on the right edge has one slab per floor: the current one is yellow, a slab turns orange with a raised hand when a session there waits on a permission or just had a failed tool call, hover shows the repo and the session count, click goes there. PageUp and PageDown move one floor. A session that changes floor walks to the lift and comes out on the new floor.
```

with:

```md
- Floors: floor 0 is the hall, where sessions with no repo sit. Every repo with at least one live session, stale ones included, has its own floor above it, ordered by arrival and numbered with no gap; the floor goes with the last session of its repo. The floor key is the repo folder name, so two repos with the same folder name share a floor. A repo floor whose sessions have all been idle or stale for five minutes falls asleep: it is drawn dark with its screens and lamps off, and wakes at the next prompt. A small building on the right edge has one slab per floor (the hall at the bottom): the current one is yellow, a sleeping one is dark, a slab turns orange with a raised hand when a session there waits on a permission or just had a failed tool call, hover shows the repo and the session count, click goes there. PageUp and PageDown move one floor. Sessions arrive and leave through the lift, and a session that changes floor walks to the lift and comes out on the new floor.
```

Replace in `README.md`:

```md
- Meetings: a session that waits on a subagent (the `Agent` tool, with a live subagent) walks to a meeting table and sits at the head, its subagents sit around it. The shared floor has two tables, a repo floor one. Past 6 participants, or with no free table, the others stand around. Background subagents never start a meeting.
```

with:

```md
- Meetings: a session with live subagents and nothing running of its own (it ended its turn and waits, or it waits on the `Agent`, `Task` or Codex `collaborationwait_agent` tool) walks to a glass-walled meeting room and sits at the head, its subagents sit around it. A repo floor has one room and opens a second one while a second meeting runs; the hall has two. When both rooms of a floor are taken, the group takes the lift to a free room in the hall and rides back when the meeting ends. Sessions that wait are served in the order they arrived. A session that runs a tool of its own keeps its subagents beside it, at its desk.
```

Replace in `README.md`:

```md
- 16 desks, the rest go in a corridor list.
```

with:

```md
- 12 desks per floor, the rest go in a corridor list.
```

`.claude-plugin/marketplace.json` carries no version, so these three manifests are the whole bump.


- [ ] **Step 4: Run the suite and see it pass**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, nothing failing.

- [ ] **Step 5: Commit**

```bash
rtk git add adapters/manifests.spec.ts .claude-plugin/plugin.json agents/codex/plugins/openspace/.codex-plugin/plugin.json agents/antigravity/plugin.json README.md
rtk git commit -m "chore: 0.7.0, the dynamic building"
```

### Task 13: Final gates and the live check

**Files:** none. Nothing is committed in this task unless a gate shows a defect, in which case the fix is its own commit with a Conventional Commits message.

- [ ] **Step 1: Gate 1, the unit tests**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure. The count is the 597 of the baseline plus the tests this plan adds and minus the ones it merged (the plan was written against 651 passing). If a pixel spec times out, see Conventions.

Wait about a minute before the next gate.

- [ ] **Step 2: Gate 2, the type check**

```bash
rtk bunx tsc --noEmit -p .
```

Expected: no output. It sees `shared/wire.ts` and the hooks, not `daemon/` or `web/` (see Verified facts), so a clean run here says little about them: Gate 1 and Gate 3 are their net.

- [ ] **Step 3: Gate 3, the page build**

```bash
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
```

Expected: `main.js` is written, no error. This is the only check that loads `web/main.ts`.

- [ ] **Step 4: Gate 4, the plugin tests**

```bash
claude plugin test .
```

Expected: the same count as the baseline recorded in Task 1, all passing.

- [ ] **Step 5: Gate 5, the plugin validation**

```bash
claude plugin validate .
```

Expected: passes.

- [ ] **Step 6: Search for what must be gone**

```bash
rtk grep -rnE "DOOR_POS|DOOR_CELL|tablesOn|pickTable|STANDING|[^_A-Z]FOOTPRINTS|shared floor" web daemon shared adapters README.md
```

Expected: nothing. (`DESK_FOOTPRINTS`, `DECOR_FOOTPRINTS`, `LOUNGE_FOOTPRINTS`, `HALL_FOOTPRINTS` and `TABLE_FOOTPRINTS` do not match.)

- [ ] **Step 7: The live check (spec section 7)**

Run a throwaway daemon with a clock you can move forward, and feed it fake sessions. Nothing below is committed: the two scripts live outside the repository, in a scratch folder (`CHECK_DIR`), and import the repository's daemon by path.

Build the page where the scratch daemon will serve it:

```bash
~/.local/bin/bun build web/main.ts --outdir /tmp/os-check/dist --target browser --minify
cp web/index.html web/style.css /tmp/os-check/dist/
```

Create `/tmp/os-check/daemon.ts`:

```ts
// Scratch daemon for the manual check: the real daemon with a clock that can be moved forward and every pid taken for alive.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const repo = process.env.REPO as string
const dir = process.env.CHECK_DIR as string
const port = Number(process.env.PORT ?? 7488)
const { startServer } = await import(join(repo, 'daemon/server'))
const { ensureToken } = await import(join(repo, 'daemon/token'))
const token = ensureToken(dir)
const skew = () => {
  try { return Number(readFileSync(join(dir, 'skew'), 'utf8')) || 0 } catch { return 0 }
}
startServer({ port, token, publicDir: join(dir, 'dist'), alive: () => true, now: () => Date.now() + skew() })
console.log(`page: http://127.0.0.1:${port}/pair?t=${token}`)
```

Create `/tmp/os-check/feed.ts`:

```ts
// Feeds the scratch daemon with fake Claude Code sessions, one stage at a time. Press Enter to go on.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const port = Number(process.env.PORT ?? 7488)
const dir = process.env.CHECK_DIR as string
const token = (await Bun.file(join(dir, 'token')).text()).trim()
let seq = 0
let skew = 0
try { skew = Number(readFileSync(join(dir, 'skew'), 'utf8')) || 0 } catch {} // a second run goes on from the clock the daemon already has
const send = async (pid: number, body: Record<string, unknown>): Promise<void> => {
  const r = await fetch(`http://127.0.0.1:${port}/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': token }, body: JSON.stringify([{ pid, sid: `s${pid}`, epoch: 1, seq: seq++, ...body }]) })
  if (!r.ok) throw new Error(`ingest ${r.status}`)
}
const join_ = (pid: number, repo: string) => send(pid, { kind: 'session', cwdName: repo, repo })
const turn = (pid: number, phase: 'start' | 'end') => send(pid, { kind: 'turn', phase })
const agent = (pid: number, id: string, phase: 'start' | 'end') => send(pid, phase === 'start' ? { kind: 'agent', phase, agentId: id, type: 'Explore', desc: 'look around' } : { kind: 'agent', phase, agentId: id })
const tool = (pid: number, id: string, name: string, phase: 'start' | 'end') => send(pid, { kind: 'tool', phase, id, tool: name })
const meet = async (pid: number) => { await turn(pid, 'start'); await tool(pid, `t${pid}`, 'Agent', 'start'); await agent(pid, `a${pid}`, 'start') }
const unmeet = async (pid: number) => { await agent(pid, `a${pid}`, 'end'); await tool(pid, `t${pid}`, 'Agent', 'end'); await turn(pid, 'end') }
const jump = (ms: number) => { skew += ms; writeFileSync(join(dir, 'skew'), String(skew)) }
const wait = async (text: string): Promise<void> => {
  console.log(`\n${text}\n[Enter to go on]`)
  for await (const _ of console) return
}

await wait('1. New repo. A session of repo "alpha" arrives: expect floor 1 with the slab, the avatar steps out of the lift and sits at the first island, no other island, no door on the left wall (a window).')
await join_(1001, 'alpha')
await wait('2. A second repo "beta" arrives: expect a second slab, floor 2. Go there with the building: its first island only.')
await join_(1002, 'beta')
await wait('3. Five idle minutes. The clock jumps 6 minutes: within 5 s both floors go dark (screens off, slabs dark). The hall stays lit.')
jump(6 * 60_000)
await wait('4. Wake. A turn starts on alpha: floor 1 lights up at once, beta stays dark.')
await turn(1001, 'start')
await wait('5. One meeting. The session of alpha starts a subagent and waits (tool Agent): the avatar and the subagent walk to the first glass-walled room. View floor 1.')
await tool(1001, 't1', 'Agent', 'start')
await agent(1001, 'a1', 'start')
await wait('6. Back to the desk. The subagent ends: both walk back to the desk.')
await agent(1001, 'a1', 'end')
await tool(1001, 't1', 'Agent', 'end')
await turn(1001, 'end')
await wait('7. Two meetings at once on alpha: the second room opens, then a third meeting goes down to the hall (watch the lift, then the hall, floor 0).')
await join_(1003, 'alpha')
await join_(1004, 'alpha')
await meet(1001)
await meet(1003)
await meet(1004)
await wait('8. All meetings end: the second room closes, the hall group rides back up.')
await unmeet(1001)
await unmeet(1003)
await unmeet(1004)
await wait('9. Everybody leaves: the floors go one by one, avatars walk into the lift.')
for (const pid of [1001, 1002, 1003, 1004]) await send(pid, { kind: 'bye', reason: 'exit' })
console.log('done')
process.exit(0)
```

Run the daemon in one terminal and open the printed link:

```bash
REPO=$PWD CHECK_DIR=/tmp/os-check PORT=7488 ~/.local/bin/bun /tmp/os-check/daemon.ts
```

Run the feeder in a second one, and go through its nine stages with the page open:

```bash
CHECK_DIR=/tmp/os-check PORT=7488 ~/.local/bin/bun /tmp/os-check/feed.ts
```

Each stage prints what to look at. Together they cover the five success criteria of the spec:

1. A session on a new repo creates its floor and sits at the first island, with no empty desk around it (stages 1 and 2; the avatar comes out of the lift, the left wall has a window and no door).
2. A floor whose sessions have all been idle for 5 minutes goes dark, and lights up at the next prompt (stages 3 and 4; the small building shows the dark slabs).
3. A session that starts subagents and waits walks to a walled meeting room with them, then back to its desk (stages 5 and 6).
4. Two meetings at once on a floor open the second room; a third goes down to the hall (stage 7), and everything comes back in stage 8.
5. Arrivals and departures go through the lift; there is no door (stages 1 and 9).

Also check by eye: reload the page during stage 7: nothing animates in (islands and rooms are drawn as they are); a floor switch shows no fade either. If the dark floor reads as too dark or too bright, change `ASLEEP_MUL` in `web/sprites.ts` (Task 10) and keep the "a sleeping floor is drawn darker" test.

- [ ] **Step 8: Clean up**

```bash
rm -rf /tmp/os-check dist-ci
rtk git status --short
```

Expected: `git status` shows nothing (`dist-ci/` is ignored). The work is 12 commits on the branch. Pushing and the CI watch are the lead's call.
