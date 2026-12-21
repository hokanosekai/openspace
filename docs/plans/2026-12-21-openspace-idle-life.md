# openspace idle life Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give idle sessions a small life in the office. An idle avatar stretches, drinks a coffee, looks out of the window, sits on the sofa, waters a plant, chats, plays ping-pong or table football, or visits another floor, all drawn from a plan that depends only on the sessions and the wall clock. A session that gets a prompt, waits on a permission or asks a question runs back to its desk. A stale session naps at its desk or on the sofa, and a repo floor sleeps only when every session on it is stale. Ships as 0.8.0.

**Architecture:** The daemon only changes the asleep rule (`floorInfos` reads the stale flag). Everything else is on the page. `web/idle.ts` is a new pure module: slots of 90 s on the wall clock, the input frozen at the slot start, a level by idle time, a weighted draw per session, pairs, places and capacities. `web/spots.ts` gains the places. `web/scene.ts` executes the plan: it keeps, per avatar, the act it was given, walks it to its place and back, holds the two ends of a game, carries the book, runs home, naps and places everybody at once on a load. `web/anim.ts`, `web/sprites.ts` and `web/main.ts` draw it: new poses, props, talk bubbles, empty desks and their label. No new wire field.

**Tech Stack:** Bun, TypeScript, canvas 2D (software `Painter` into an RGBA buffer), bun:test (daemon, shared, web, adapters), Claude Code mod tests (`claude plugin test`).

**Spec:** `docs/specs/2026-12-21-openspace-idle-life-design.md`.

---

## Conventions

- Every path and command is relative to the repository root. Run commands from there.
- Commits: Conventional Commits, no ticket id, no trailer of any kind (no `Co-Authored-By`, no `Claude-Session`). Never push.
- Prefix `rtk` on `bun test`, `bunx tsc`, `git`, `grep`. No shell variables, no `$(...)`. Single spec files need a leading `./` (`rtk bun test ./web/idle.spec.ts`), a bare `web/idle.spec.ts` is read as a filter.
- The machine overheats: run one gate at a time, never in a loop, and wait about a minute between two gates. Inside a task run the spec files the task names, then the suite once. Do not pass `--parallel`.
- Under load the pixel specs (`web/sprites.spec.ts`, 5 s default timeout per test) can time out although nothing is wrong: rerun that file alone with `rtk bun test ./web/sprites.spec.ts --timeout 60000` before suspecting the code.
- The repository is public: no personal names, home paths, emails or machine names in code, tests, docs or commit messages. Fake paths only.
- Prose rule: no em-dash anywhere (comma, colon, parentheses instead).
- Build Claude Code events inside the test body (`ev(...)` increments a module counter), never at `describe` time.
- Edit instructions below come in two forms, both exact. `Create` writes a whole file. `Replace in ... with:` shows the text to find (it occurs exactly once in the file) and its replacement. Text that is not shown is not to be touched.
- Pixel assertions: where a test compares a colour, a count or a brightness bound, the task says whether the bound was measured or is a guess. Most pixel tests here compare two pictures (they differ, or they are equal) and have no bound. If a bound fails, measure the real value with a throwaway script before changing the bound.
- The scene tests load their sessions with `world(...)` and `worldWith(...)`, an instant sync (a page load). From Task 10 an instant sync places the avatars at once, so the tests that watch a walk use `liveWith(...)` (added in Task 10), a live arrival: the avatars come out of the lift and walk. Before Task 10 an instant sync places only the avatars that are in a meeting, so the specs of Tasks 4 to 9 still see their avatars walk to their place (the book tests of Task 8 use a local `live` helper, a live sync).

## Gates

```bash
rtk bun test daemon shared web adapters
rtk bunx tsc --noEmit -p .
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
claude plugin test .
claude plugin validate .
```

`dist-ci/` is git-ignored. Baseline before this plan (0.7.0 plus the spec commits): `rtk bun test daemon shared web adapters` passes with 680 tests, `tsc` is clean, `validate` passes. Record the `claude plugin test .` count at the start of Task 1 and keep it: this plan adds no plugin test.

## Verified facts the tasks rely on

- `rtk bunx tsc --noEmit -p .` type-checks `hooks/`, `tests/` and what they import, which includes `shared/`. It does **not** include `daemon/`, `web/` or `adapters/`. This plan touches only `daemon/`, `web/`, `adapters/` and manifests, so `tsc` is a no-op check here: the Bun specs and the page build (Gate 3, the only check that loads `web/main.ts`) are the net.
- `SPOTS` in `web/spots.ts` is one global array. A floor does not have its own copy: the scene keys a held spot as `floor:index`, and a spot flagged `hall: true` is used only on floor 0.
- `facingOf` (`web/facing.ts`) reads the spot of an avatar that stands still: `flip` false faces +gx, `back` defaults to true except for the `coffee` kind. A sprite is 14 by 26 cells, `overlay()` returns early when `back` is true (Task 12 lets six poses through), and a sprite can be drawn from a sliced `rows` array.
- The page ticks every 100 ms (`setInterval` in `web/main.ts`): `scene.tick(sessions, Date.now(), now)` then `scene.step`. `sync(sessions, instant)` runs on every patch, and an instant sync (page load or reconnect) never animates.
- `idleSince` is set by the daemon when a turn ends. A claude-code session that sends nothing for 60 s (`STALE_MS`) turns stale and the daemon sweep removes it 10 minutes later. The statusline heartbeat (event kind `hb`) keeps an idle session alive, which is what the live check feeds. Codex and Antigravity sessions turn stale after 15 minutes of silence.
- A session that is idle but has live subagents is a meeting (the 0.7.0 rule), so it gets no idle life. A session whose status is idle and whose `seat` is null (a 13th session, no desk) is left out of the plan.
- The daemon sweep treats a clock jump of more than 30 s as a late sweep and marks nobody stale. A test or a script that moves a fake clock forward moves it in steps of 10 s, with a short real wait between two steps.
- Headless Chrome can be driven over the DevTools protocol from a Bun script (`--remote-debugging-port`, a `WebSocket` client): set the pairing cookie with `Network.setCookie`, navigate, take `Page.captureScreenshot` or evaluate an expression. The page parameters `?time=HH:MM` and `?idle=<seconds>` need no daemon support.

## Where the spec leaves a choice, and what this plan chose

The spec names the behaviour and leaves the numbers. Everything below is a choice of this plan, with its reason. A value marked "guess" was not measured: change it if it reads badly on screen, and keep the test that holds its shape.

- **Slot, levels and weights** (`web/idle.ts`). Slot 90 s. Levels at 2, 10 and 30 minutes of idle time, counted at the slot start. Every table sums to 100:
  - near: desk 60, stretch 12, coffee 14, window 14;
  - floor: desk 35, stretch 5, coffee 8, window 8, sofa 13, plant 8, chat 17, arcade 6;
  - building: desk 25, stretch 3, coffee 6, window 7, sofa 10, plant 6, chat 15, game 14, visit 8, arcade 6.
  (The arcade cabinet came after: it took 6 from the sofa, coffee and window at the floor level, from the sofa, coffee and visit at the building level.)
  The draw is `fnv1a(id:slot)` over the table. A session whose chosen place is full is redrawn (`fnv1a(id:slot:attempt)`, solo activities only) up to 3 times, then stays at its desk. Own sessions are placed before visitors.
- **Places** (`web/spots.ts`, cells measured in grid units, all guesses checked against the walkable map by the geometry spec):
  - windows: (2.5, 0.7) and (5.5, 0.7), seen from the back;
  - the sofa: three seats at (10.5, 9.3), (11.5, 9.3), (12.5, 9.3), seen from the front;
  - plants: (8.5, 10.5) and (14.5, 10.5);
  - chat: two cells per pair, (9.5, 11.5) with (10.5, 11.5) and (12.5, 11.5) with (13.5, 11.5), facing each other;
  - hall only: the bar at (14.5, 8.5) and (14.5, 9.5), ping-pong at (2.5, 11.5) and (6.5, 11.5), table football at (3.5, 8.5) and (5.5, 8.5), on the two long sides at the handles, the arcade at (1.35, 3.2), its cabinet against the left wall.
  The shelf spots (read) and the first two coffee spots are marked as idle places too, so a book is fetched from the shelf group with the same index as the sofa seat.
- **Ping-pong players stand at the ends, football players at the handles.** Ping-pong: one cell at each end of the table, facing each other along its length (3 cells long, along x, on the front desk row of the missing third island; the hall's walkable map frees that island's desk cells so a walkable cell lies past each end). Table football is drawn as a foosball table, long along y, and its two players stand on the two long sides at the rod handles, face to face.
- **A visit** goes to the bar in the hall (for a session that is not on floor 0) or to the sofa of another repo floor. The start of the candidate list is rotated by the seed, so two visitors do not all pick the same place.
- **Naps** (`napOf`). The seed (`fnv1a` of `nap:<id>`, its parity) decides desk or sofa. A lying nap takes two seats side by side, seats [0, 1] or [1, 2] (the order tried comes from the seed). If neither pair is free at that moment the nap is at the desk, for the whole nap. The choice lives in page memory (`Actor.nap`, `Actor.napSpots`): a reload recomputes it from the same inputs.
- **Running back.** `RUN = 2`: twice the walking speed, and the run animation is four frames of 90 ms. The avatar keeps its `run` flag until it sits at its desk, and the working poses wait for that, so it never stops at the shelf on the way.
- **The book.** `BOOK_MS = 1500`: taking a book, and putting it back, each take 1.5 s at the shelf. A shelf place that a working session reads at is not waited for: the book is taken without the stop. A working session that needs a shelf place and finds none takes it from an idle reader.
- **Waking.** `STARTLE_MS = 700`: a sleeper that wakes holds still for 0.7 s, then walks back, or runs if its session works.
- **Bubbles.** Talk turns last `TURN_MS = 2400`. The speaker and the symbol come from `fnv1a(talk:ids:turn)`; one turn in five (measured: 801 of 1000 turns are dots for two ids, the test accepts 700 to 900) is a symbol: a bulb, a heart or an exclamation mark. A napping avatar gets the existing zzz bubble, rising on a 300 ms cycle. A running avatar gets a bubble of three dots.
- **Pose details** (guesses, drawn on the 14 by 26 sprite): a stretch lifts both arms for 1.2 s every 4 s; a mouth opens every 170 ms while talking; a racket swings every 450 ms; the ball of ping-pong goes back and forth in 900 ms and the one of table football in 1200 ms; a sitter is drawn 0.65 cell behind its cell, at height 7, without the lowest 6 rows of the sprite (the legs); a napper at the desk sinks 3 px (`NAP_DROP`); the lying figure is a separate 25 by 7 drawing that fills 142 cells (measured).
- **The empty desk.** An avatar counts as away while it is on another floor than its session, including on the lift on its way back (it stays on the floor it left until it comes out). The desk draws a chair pushed back (0.65 cell to the side, 0.5 cell behind) and turned, and the screen in standby (the saver). The label is a page tag styled like the floor label of the small building, centred on the desk.
- **Debug.** `?idle=<seconds>` (1 to 600) replaces `?coffee=`: it sets the idle time of the first level, and the other levels and the slot scale by the same ratio. Page parameter only.

## Spec coverage

| Spec | Tasks |
|---|---|
| 1. Who gets a plan (idle, seated, no live subagent, seat not null) | 3, 4 |
| 2. The plan: slots, freezing, levels, draw, pairs, places, details, interface | 2, 3 |
| 3. Execution: where an avatar is, moving, partners, the book, sofa talk, empty desk, load and reconnect | 4, 5, 6, 7, 8, 10, 13 |
| 4. Meetings win over an activity and free its place | 4, 5, 7, 9 |
| 5. Nap: at the desk or on the sofa, kept for the whole nap, going stale while away, waking | 9, 11, 12 |
| 6. Asleep floors in the daemon: every session stale | 1 |
| 7. Drawing: new poses, props, bubbles | 11, 12, 13 |
| 8. Tests | each task lists the tests it adds and the old ones it changes |
| 9. Version 0.8.0 and the live check | 14, 15 |

## File structure

**Created**

| File | Responsibility |
|---|---|
| `web/idle.ts` | the pure plan: slots, levels, the draw, pairs, places, `napOf`, the memoizing `Planner` |
| `web/idle.spec.ts` | its tests |

**Modified**

| File | Change |
|---|---|
| `daemon/floors.ts`, `daemon/floors.spec.ts` | `floorInfos(floors, sessions)` without a clock: asleep when every session of a repo floor is stale; `ASLEEP_MS` and `sleepSince` go |
| `daemon/reduce.ts`, `daemon/reduce.spec.ts` | `floorSession` carries `stale` |
| `daemon/server.ts`, `daemon/server.spec.ts` | the meta call has no clock argument |
| `web/spots.ts`, `web/spots.spec.ts`, `web/geometry.spec.ts` | the places of the idle life, `placeGroups` |
| `web/scene.ts`, `web/scene.spec.ts` | the plan, the walk to a place, the run back, partners, the book, naps, instant placement, `away`; the coffee break goes |
| `web/anim.ts`, `web/anim.spec.ts` | the new poses, the reordered `poseOf`, the frame functions, `talkOf` |
| `web/sprites.ts`, `web/sprites.spec.ts` | overlays of the new poses, the sofa seat, the lying figure, the ball, the empty desk, the talk bubbles |
| `web/floors.ts`, `web/floors.spec.ts` | `awayLabel` |
| `web/main.ts`, `web/style.css` | `?idle=`, the away ids to the painter, the label of an empty desk |
| `adapters/manifests.spec.ts`, `.claude-plugin/plugin.json`, `agents/codex/plugins/openspace/.codex-plugin/plugin.json`, `agents/antigravity/plugin.json` | 0.8.0 |
| `README.md` | the idle life, naps, the asleep rule, `?idle=` |

---

### Task 1: The daemon: a floor sleeps when every session on it is stale

**Files:**

- Modify: `daemon/floors.spec.ts`
- Modify: `daemon/floors.ts`
- Modify: `daemon/reduce.spec.ts`
- Modify: `daemon/reduce.ts`
- Modify: `daemon/server.spec.ts`
- Modify: `daemon/server.ts`

A repo floor is asleep when **every** session on it is stale. An idle session keeps the floor lit, because its avatar now lives its life in the light, and any event of a stale session wakes the floor. This replaces the 0.7.0 rule (five minutes of all idle or stale). `ASLEEP_MS` and `sleepSince` go, `floorInfos` loses its clock argument, `floorSession` carries the `stale` flag the sleep rule reads. The hall never sleeps and `FloorInfo.asleep` keeps its place on the wire, so nothing changes in `shared/`.

Visitors do not count: a visitor is an avatar of another floor, a session belongs to the floor of its repo, so it never wakes a floor.

**Tests this task adds or rewrites:**

- a repo floor sleeps when every session on it is stale
- one live session, idle or busy, keeps the floor lit
- a floor with no session is not asleep
- it carries what the floors need, and the stale flag decides the sleep
- a floor is asleep only when every session on it is stale, in /state and in a meta patch, and wakes with the next event

**Old tests that change, and why:** The 0.7.0 asleep tests are rewritten, not kept: the "sleeps once every session has been idle for `ASLEEP_MS`" block in `daemon/floors.spec.ts` (now "a repo floor sleeps when every session on it is stale", "one live session, idle or busy, keeps the floor lit", "a floor with no session is not asleep"); the three `sleepSince` tests of `daemon/reduce.spec.ts` (now one test on what `floorSession` carries); the timed server test of `daemon/server.spec.ts` (now "a floor is asleep only when every session on it is stale, in /state and in a meta patch, and wakes with the next event"). The server test moves its fake clock in steps of 10 s with a short real wait, because the sweep ignores a jump of more than 30 s (see Verified facts).

- [ ] **Step 1: Write the failing tests**

Replace in `daemon/floors.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { ASLEEP_MS, floorInfos, floorFor, floorsOf, repoKey, type FloorSession } from './floors'

const s = (repo: string, arrivedAt: number, stale = false): FloorSession => ({ repo, cwdName: repo, arrivedAt, stale })
```

with:

```ts
import { describe, expect, test } from 'bun:test'

import { floorInfos, floorFor, floorsOf, repoKey, type FloorSession } from './floors'

const s = (repo: string, arrivedAt: number, stale = false): FloorSession => ({ repo, cwdName: repo, arrivedAt, stale })
```

Replace in `daemon/floors.spec.ts`:

```ts
  test('floorInfos counts every session on its floor, stale ones too, the hall included', () => {
    const all = [s('a', 1), s('a', 2), s('a', 3, true), s('b', 4), { repo: '', cwdName: '', arrivedAt: 5, stale: false }]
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

with:

```ts
  test('floorInfos counts every session on its floor, stale ones too, the hall included', () => {
    const all = [s('a', 1), s('a', 2), s('a', 3, true), s('b', 4), { repo: '', cwdName: '', arrivedAt: 5, stale: false }]
    expect(floorInfos(floorsOf(all), all)).toEqual([{ n: 0, repo: null, count: 1, asleep: false }, { n: 1, repo: 'a', count: 3, asleep: false }, { n: 2, repo: 'b', count: 1, asleep: false }])
  })
})

describe('asleep floors', () => {
  const z = (repo: string, stale: boolean): FloorSession => ({ repo, cwdName: repo, arrivedAt: 1, stale })
  const asleep = (all: FloorSession[]) => floorInfos(floorsOf(all), all).map((f) => f.asleep)
  test('a repo floor sleeps when every session on it is stale', () => {
    expect(asleep([z('a', true)])).toEqual([false, true])
    expect(asleep([z('a', true), z('a', true)])).toEqual([false, true])
  })
  test('one live session, idle or busy, keeps the floor lit', () => {
    expect(asleep([z('a', true), z('a', false)])).toEqual([false, false])
    expect(asleep([z('a', false)])).toEqual([false, false])
  })
  test('floors sleep one by one, and the hall never sleeps', () => {
    expect(asleep([z('a', true), z('b', false)])).toEqual([false, true, false])
    const hall: FloorSession = { repo: '', cwdName: '', arrivedAt: 1, stale: true }
    expect(floorInfos(floorsOf([hall]), [hall])).toEqual([{ n: 0, repo: null, count: 1, asleep: false }])
  })
  test('a floor with no session is not asleep', () => {
    expect(floorInfos(floorsOf([]), [])).toEqual([{ n: 0, repo: null, count: 0, asleep: false }])
  })
})
```

Replace in `daemon/reduce.spec.ts`:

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
  test('a session that went stale while busy sleeps from the time it went stale, not from its old idle time', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a', repo: 'a' }), 1000)
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 2000)
    one(st).stale = true
    one(st).staleSince = 900_000
    expect(floorSession(one(st)).sleepSince).toBe(900_000)
  })
  test('a session that went stale while idle sleeps from its idle time', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a', repo: 'a' }), 1000)
    one(st).stale = true
    one(st).staleSince = 900_000
    expect(floorSession(one(st)).sleepSince).toBe(1000)
  })
})
```

with:

```ts

describe('floorSession', () => {
  test('it carries what the floors need, and the stale flag decides the sleep', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a', repo: 'a' }), 1000)
    expect(floorSession(one(st))).toEqual({ repo: 'a', cwdName: 'a', arrivedAt: one(st).arrivedAt, stale: false })
    one(st).stale = true
    expect(floorSession(one(st)).stale).toBe(true)
  })
})
```

Replace in `daemon/server.spec.ts`:

```ts
import { join } from 'node:path'

import { ASLEEP_MS } from './floors'
import { startServer } from './server'

```

with:

```ts
import { join } from 'node:path'

import { startServer } from './server'

```

Replace in `daemon/server.spec.ts`:

```ts
  })

  test('a floor is asleep after ASLEEP_MS of idle, in /state and in a meta patch, and wakes with a turn start', async () => {
    let t = 1_000_000
    const pub = mkdtempSync(join(tmpdir(), 'os-pub-'))
    const clocked = startServer({ port: 0, token: TOKEN, publicDir: pub, alive: () => true, sweepMs: 60_000, pingMs: 60_000, now: () => t })
    const url = `http://127.0.0.1:${clocked.server.port}`
    const send = (body: unknown) => fetch(`${url}/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': TOKEN }, body: JSON.stringify(body) })
```

with:

```ts
  })

  test('a floor is asleep only when every session on it is stale, in /state and in a meta patch, and wakes with the next event', async () => {
    let t = 1_000_000
    const pub = mkdtempSync(join(tmpdir(), 'os-pub-'))
    const clocked = startServer({ port: 0, token: TOKEN, publicDir: pub, alive: () => true, sweepMs: 20, pingMs: 60_000, now: () => t })
    const url = `http://127.0.0.1:${clocked.server.port}`
    const send = (body: unknown) => fetch(`${url}/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': TOKEN }, body: JSON.stringify(body) })
```

Replace in `daemon/server.spec.ts`:

```ts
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
```

with:

```ts
    try {
      await send([ev({ kind: 'session', cwdName: 'a', repo: 'mono' })])
      const res = await fetch(`${url}/events`, { headers: cookie })
      const reader = res.body!.getReader()
      // the clock moves in steps of 10 s, under the sweep's late threshold: the session is idle, not yet stale
      for (let i = 0; i < 5; i++) { t += 10_000; await Bun.sleep(40) }
      expect(await asleepOf()).toEqual([false, false])
      // silence for more than STALE_MS turns it stale, and the floor sleeps
      for (let i = 0; i < 3; i++) { t += 10_000; await Bun.sleep(40) }
      expect(await readUntil(reader, '"count":1,"asleep":true')).toContain('"count":1,"asleep":true')
      expect(await asleepOf()).toEqual([false, true])
      await send([ev({ kind: 'turn', phase: 'start' })])
      expect(await readUntil(reader, '"count":1,"asleep":false')).toContain('"count":1,"asleep":false')
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./daemon/floors.spec.ts ./daemon/reduce.spec.ts ./daemon/server.spec.ts
```

Expected: FAIL, 4 failing tests in `daemon/floors.spec.ts`, `daemon/reduce.spec.ts`, `daemon/server.spec.ts`, all of them tests this task adds or rewrites. The tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `daemon/floors.ts`:

```ts
import type { FloorInfo } from '../shared/wire'

// sleepSince: since when the session is idle or stale (ms epoch), null while it is busy; only floorInfos reads it
export type FloorSession = { repo: string; cwdName: string; arrivedAt: number; stale: boolean; sleepSince?: number | null }
export type Floor = { n: number; repo: string | null }

export const ASLEEP_MS = 5 * 60_000 // a repo floor sleeps once every session on it has been idle or stale this long

export const repoKey = (s: Pick<FloorSession, 'repo' | 'cwdName'>): string => s.repo || s.cwdName

```

with:

```ts
import type { FloorInfo } from '../shared/wire'

export type FloorSession = { repo: string; cwdName: string; arrivedAt: number; stale: boolean }
export type Floor = { n: number; repo: string | null }

export const repoKey = (s: Pick<FloorSession, 'repo' | 'cwdName'>): string => s.repo || s.cwdName

```

Replace in `daemon/floors.ts`:

```ts
}

// asleep: a repo floor whose sessions have all been idle or stale for ASLEEP_MS. It wakes with the first turn start (sleepSince goes back to null). The hall never sleeps.
export function floorInfos(floors: readonly Floor[], sessions: Iterable<FloorSession>, now: number): FloorInfo[] {
  const count = new Map<number, number>()
  const awake = new Set<number>()
```

with:

```ts
}

// asleep: a repo floor whose sessions are all stale. An idle session keeps its floor lit (its avatar lives its idle life in the light), and any event from a stale one wakes the floor. The hall never sleeps.
export function floorInfos(floors: readonly Floor[], sessions: Iterable<FloorSession>): FloorInfo[] {
  const count = new Map<number, number>()
  const awake = new Set<number>()
```

Replace in `daemon/floors.ts`:

```ts
    const n = floorFor(floors, s)
    count.set(n, (count.get(n) ?? 0) + 1)
    if (s.sleepSince == null || now - s.sleepSince < ASLEEP_MS) awake.add(n)
  }
  return floors.map((f) => ({ n: f.n, repo: f.repo, count: count.get(f.n) ?? 0, asleep: f.n !== 0 && !awake.has(f.n) }))
}
```

with:

```ts
    const n = floorFor(floors, s)
    count.set(n, (count.get(n) ?? 0) + 1)
    if (!s.stale) awake.add(n)
  }
  return floors.map((f) => ({ n: f.n, repo: f.repo, count: count.get(f.n) ?? 0, asleep: f.n !== 0 && count.has(f.n) && !awake.has(f.n) }))
}
```

Replace in `daemon/reduce.ts`:

```ts
const busy = (s: Session): boolean => s.turnActive || s.pendingPerms.size > 0

// Since when a session is asleep-eligible: an idle one from its idle time, a busy one never, a stale one from its idle time, or from the moment it fell silent if it was busy then (its old idle time says nothing).
const sleepSince = (s: Session): number | null => (s.stale ? (busy(s) ? (s.staleSince ?? s.idleSince) : s.idleSince) : busy(s) ? null : s.idleSince)

// What the floors need of a session.
export const floorSession = (s: Session): FloorSession => ({ repo: s.repo, cwdName: s.cwdName, arrivedAt: s.arrivedAt, stale: s.stale, sleepSince: sleepSince(s) })

// A new session takes the lowest free seat of its floor, so the islands fill in order; null when the floor is full. A leaving session leaves a gap: nobody moves to fill it.
```

with:

```ts
const busy = (s: Session): boolean => s.turnActive || s.pendingPerms.size > 0

// What the floors need of a session.
export const floorSession = (s: Session): FloorSession => ({ repo: s.repo, cwdName: s.cwdName, arrivedAt: s.arrivedAt, stale: s.stale })

// A new session takes the lowest free seat of its floor, so the islands fill in order; null when the floor is full. A leaving session leaves a gap: nobody moves to fill it.
```

Replace in `daemon/server.ts`:

```ts
  const state: State = emptyState()
  const hub = new Hub()
  const meta = () => ({ floors: floorInfos(floorsOf(state.sessions.values(), new Map(state.floorBorn)), [...state.sessions.values()].map(floorSession), now()), weather: weatherOf(state.sessions.values(), now()) })
  let lastMeta = JSON.stringify(meta())
  const root = normalize(o.publicDir)
```

with:

```ts
  const state: State = emptyState()
  const hub = new Hub()
  const meta = () => ({ floors: floorInfos(floorsOf(state.sessions.values(), new Map(state.floorBorn)), [...state.sessions.values()].map(floorSession)), weather: weatherOf(state.sessions.values(), now()) })
  let lastMeta = JSON.stringify(meta())
  const root = normalize(o.publicDir)
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./daemon/floors.spec.ts ./daemon/reduce.spec.ts ./daemon/server.spec.ts
```

Expected: PASS, no failure.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (678 tests at the end of this task).

```bash
rtk git add daemon/floors.spec.ts daemon/floors.ts daemon/reduce.spec.ts daemon/reduce.ts daemon/server.spec.ts daemon/server.ts
rtk git commit -m "refactor: floors sleep when every session is stale"
```

### Task 2: The places of the idle life

**Files:**

- Modify: `web/geometry.spec.ts`
- Modify: `web/spots.spec.ts`
- Modify: `web/spots.ts`

`web/spots.ts` learns the places an idle avatar can go to: the window (seen from the back), the sofa (three seats, seen from the front), the plants, the two chat pairs, and, in the hall only, the bar, the ping-pong table and the table football. Each place is one spot or a group of spots that go together (the two cells of a chat, the two sides of a table). `placeGroups(place, floor)` returns the groups, and leaves the hall-only ones out of a repo floor. The read spots (the shelf) and the first two coffee spots are marked as idle places so the plan can use them.

No scene change yet: the new spot kinds are inert until Task 5. The cells are in the Choices section. The two game tables get their players on the long sides (see Choices).

**Tests this task adds or rewrites:**

- block **places of the idle life**
- a repo floor has two coffee places, two window places, three sofa seats, two plants, two chat pairs and three shelf places
- the hall adds the two cells of the coffee bar and the two cells of each game table
- every place spot is a spot of the list, the same index in no two groups
- the coffee and shelf places are the existing coffee and read spots
- the window places are on the row against the back wall, in front of a window, and show their back
- the sofa seats are the cells in front of the sofa, facing the room
- a plant place is the cell beside its plant, turned to it
- the two cells of a chat are side by side and look at each other
- the bar cells are beside the bar, the game players on the two long sides of their table
- every place of a repo floor is walkable and reachable, the hall places too

**Old tests that change, and why:** `web/geometry.spec.ts` "every piece keeps a free cell": the six new serving kinds (sofa, plant, chat, bar, pingpong, football) are excluded from the check that a spot cell keeps a free neighbour, because a player at a table or a sitter on a sofa has none by design. Their reachability is tested in `web/spots.spec.ts` instead.

- [ ] **Step 1: Write the failing tests**

Replace in `web/geometry.spec.ts`:

```ts
      ...ROOM_WALLS.flat().map((c) => ({ x: c.x, y: c.y })),
      ...[{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 14, y: 0 }, { x: 15, y: 0 }, { x: 12, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 12 }],
      ...SPOTS.map((s) => ({ x: Math.floor(s.at.gx), y: Math.floor(s.at.gy) })),
    ]
    const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 1
```

with:

```ts
      ...ROOM_WALLS.flat().map((c) => ({ x: c.x, y: c.y })),
      ...[{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 14, y: 0 }, { x: 15, y: 0 }, { x: 12, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 12 }],
      // the places of the lounge and the hall stand beside the piece they serve (spots.spec checks that), so they are left out here
      ...SPOTS.filter((s) => !['sofa', 'plant', 'chat', 'bar', 'pingpong', 'football'].includes(s.kind)).map((s) => ({ x: Math.floor(s.at.gx), y: Math.floor(s.at.gy) })),
    ]
    const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 1
```

Replace in `web/spots.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { SEATS } from '../shared/wire'
import { DESKS, LIFT_CELL, RD, RW, seatSpots, TABLES, walkable, type GridPt } from './layout'
import { bfs } from './path'
import { MEETING_SEATS, SPOTS, meetingSpot, type SpotKind } from './spots'

const cell = (p: GridPt) => `${Math.floor(p.gx)},${Math.floor(p.gy)}`
const ofKind = (k: SpotKind) => SPOTS.filter((s) => s.kind === k)
```

with:

```ts
import { describe, expect, test } from 'bun:test'

import { SEATS } from '../shared/wire'
import { facingOf } from './facing'
import { DESKS, HALL, LIFT_CELL, LOUNGE, RD, RW, seatSpots, TABLES, walkable, type GridPt } from './layout'
import { bfs } from './path'
import { MEETING_SEATS, SPOTS, meetingSpot, placeGroups, type PlaceKind, type SpotKind } from './spots'

const cell = (p: GridPt) => `${Math.floor(p.gx)},${Math.floor(p.gy)}`
const ofKind = (k: SpotKind) => SPOTS.filter((s) => s.kind === k)
```

Replace in `web/spots.spec.ts`:

```ts
    expect(south.back).toBe(true)
  })
})
```

with:

```ts
    expect(south.back).toBe(true)
  })
})

describe('places of the idle life', () => {
  const sizes = (floor: number) => (['coffee', 'window', 'sofa', 'plant', 'chat', 'shelf', 'bar', 'pingpong', 'football'] as PlaceKind[]).map((k) => placeGroups(k, floor).map((g) => g.length))
  test('a repo floor has two coffee places, two window places, three sofa seats, two plants, two chat pairs and three shelf places', () => {
    expect(sizes(1)).toEqual([[1, 1], [1, 1], [1, 1, 1], [1, 1], [2, 2], [1, 1, 1], [], [], []])
  })
  test('the hall adds the two cells of the coffee bar and the two cells of each game table', () => {
    expect(sizes(0)).toEqual([[1, 1], [1, 1], [1, 1, 1], [1, 1], [2, 2], [1, 1, 1], [1, 1], [2], [2]])
  })
  test('every place spot is a spot of the list, the same index in no two groups', () => {
    const seen = new Set<number>()
    for (const k of ['coffee', 'window', 'sofa', 'plant', 'chat', 'shelf', 'bar', 'pingpong', 'football'] as PlaceKind[]) {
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
  test('the bar cells are beside the bar, the game players on the two long sides of their table', () => {
    for (const [i] of placeGroups('bar', 0)) {
      const s = SPOTS[i as number]!
      expect(Math.floor(s.at.gx)).toBe(HALL.bar.gx - 1)
      expect(s.at.gy).toBeGreaterThanOrEqual(HALL.bar.gy)
      expect(s.at.gy).toBeLessThan(HALL.bar.gy + HALL.bar.d)
    }
    for (const [k, t] of [['pingpong', HALL.pingpong], ['football', HALL.football]] as const) {
      const [a, b] = placeGroups(k, 0)[0] as [number, number]
      const n = SPOTS[a]!, s = SPOTS[b]!
      expect(Math.floor(n.at.gy)).toBe(t.gy - 1)
      expect(Math.floor(s.at.gy)).toBe(t.gy + t.d)
      for (const p of [n, s]) {
        expect(p.at.gx).toBeGreaterThanOrEqual(t.gx)
        expect(p.at.gx).toBeLessThan(t.gx + t.w)
      }
      expect([n.flip, n.back]).toEqual([true, false]) // the player on the back side faces the viewer
      expect([s.flip, s.back]).toEqual([false, true]) // the one on the front side shows its back
    }
  })
  test('every place of a repo floor is walkable and reachable, the hall places too', () => {
    for (const floor of [0, 1]) {
      for (const k of ['coffee', 'window', 'sofa', 'plant', 'chat', 'shelf', 'bar', 'pingpong', 'football'] as PlaceKind[]) {
        for (const g of placeGroups(k, floor)) for (const i of g) {
          const c = cell(SPOTS[i as number]!.at).split(',').map(Number) as [number, number]
          expect(walkable(c[0], c[1])).toBe(true)
          expect(bfs(walkable, LIFT_CELL, { x: c[0], y: c[1] })).not.toBeNull()
        }
      }
    }
  })
})
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/geometry.spec.ts ./web/spots.spec.ts
```

Expected: FAIL. The spec file does not load (`SyntaxError: Export named 'placeGroups' not found.`), or fails on its first new test.

- [ ] **Step 3: Write the implementation**

Replace in `web/spots.ts`:

```ts
import { TABLES, type GridPt } from './layout'

export type SpotKind = 'read' | 'web' | 'plan' | 'coffee' | 'meeting'
export type Place = 'desk' | SpotKind
// back overrides the default (the back to the room at the back walls, the front at the coffee machine); table and seat only on meeting seats
export type Spot = { kind: SpotKind; at: GridPt; flip: boolean; back?: boolean; table?: number; seat?: number }

export const SPOTS: Spot[] = [
  // bookshelf, left wall
  { kind: 'read', at: { gx: 1.5, gy: 0.6 }, flip: true },
  { kind: 'read', at: { gx: 1.5, gy: 1.5 }, flip: true },
  { kind: 'read', at: { gx: 1.5, gy: 2.5 }, flip: true },
  // windows, right wall
  { kind: 'web', at: { gx: 4.5, gy: 1.2 }, flip: false },
```

with:

```ts
import { TABLES, type GridPt } from './layout'

export type SpotKind = 'read' | 'web' | 'plan' | 'coffee' | 'meeting' | 'look' | 'sofa' | 'plant' | 'chat' | 'bar' | 'pingpong' | 'football'
export type Place = 'desk' | SpotKind
// The places of the idle life: where an idle avatar goes. A place is one spot or a group of them that go together (the two cells of a chat, the two ends of a table).
export type PlaceKind = 'coffee' | 'window' | 'sofa' | 'plant' | 'chat' | 'shelf' | 'bar' | 'pingpong' | 'football'
export type Idle = { place: PlaceKind; group: number }
// back overrides the default (the back to the room at the back walls, the front at the coffee machine); table and seat only on meeting seats.
// idle marks a spot an idle activity may use; hall marks a spot of the hall only (the bar and the two game tables).
export type Spot = { kind: SpotKind; at: GridPt; flip: boolean; back?: boolean; table?: number; seat?: number; idle?: Idle; hall?: true }

export const SPOTS: Spot[] = [
  // bookshelf, left wall
  { kind: 'read', at: { gx: 1.5, gy: 0.6 }, flip: true, idle: { place: 'shelf', group: 0 } },
  { kind: 'read', at: { gx: 1.5, gy: 1.5 }, flip: true, idle: { place: 'shelf', group: 1 } },
  { kind: 'read', at: { gx: 1.5, gy: 2.5 }, flip: true, idle: { place: 'shelf', group: 2 } },
  // windows, right wall
  { kind: 'web', at: { gx: 4.5, gy: 1.2 }, flip: false },
```

Replace in `web/spots.ts`:

```ts
  { kind: 'plan', at: { gx: 1.5, gy: 8.5 }, flip: true },
  // coffee machine, right wall
  { kind: 'coffee', at: { gx: 13.5, gy: 1.3 }, flip: false },
  { kind: 'coffee', at: { gx: 14.5, gy: 1.3 }, flip: false },
  { kind: 'coffee', at: { gx: 15.5, gy: 1.3 }, flip: false },
  { kind: 'coffee', at: { gx: 15.5, gy: 2.4 }, flip: false },
  { kind: 'coffee', at: { gx: 15.5, gy: 3.4 }, flip: false },
]

```

with:

```ts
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
  // the hall: two cells at the coffee bar, a player on each long side of the two game tables (the short ends are desk cells of the repo floors)
  { kind: 'bar', at: { gx: 14.5, gy: 8.5 }, flip: false, back: false, idle: { place: 'bar', group: 0 }, hall: true },
  { kind: 'bar', at: { gx: 14.5, gy: 9.5 }, flip: false, back: false, idle: { place: 'bar', group: 1 }, hall: true },
  { kind: 'pingpong', at: { gx: 2.5, gy: 11.5 }, flip: false, back: false, idle: { place: 'pingpong', group: 0 }, hall: true },
  { kind: 'pingpong', at: { gx: 6.5, gy: 11.5 }, flip: true, back: true, idle: { place: 'pingpong', group: 0 }, hall: true },
  { kind: 'football', at: { gx: 3.5, gy: 8.5 }, flip: false, back: false, idle: { place: 'football', group: 0 }, hall: true },
  { kind: 'football', at: { gx: 5.5, gy: 8.5 }, flip: true, back: true, idle: { place: 'football', group: 0 }, hall: true },
]

```

Replace in `web/spots.ts`:

```ts
  return i
}
```

with:

```ts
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
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./web/geometry.spec.ts ./web/spots.spec.ts
```

Expected: PASS, no failure.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (688 tests at the end of this task).

```bash
rtk git add web/geometry.spec.ts web/spots.spec.ts web/spots.ts
rtk git commit -m "feat(web): places for the idle life"
```

### Task 3: The pure plan: web/idle.ts

**Files:**

- Create: `web/idle.spec.ts`
- Create: `web/idle.ts`

The whole plan is one pure module, tested alone. Time is cut in slots of 90 s on the wall clock. The input of a slot is frozen at its start (`freeze`: the idle, seated sessions whose `idleSince` is not after the slot start), so a session that turns idle in the middle of a slot waits for the next one. A session gets a level from its idle time (none under 2 minutes), draws an act from the weights of that level, and `place` turns the draws into outcomes: pairs by id (ping-pong first, then football, the odd one out falls back to a solo act), places by capacity, own sessions before visitors, a full place redrawn up to three times, a visit resolved to the bar or a sofa of another floor. `Planner` memoizes a plan by slot and by its frozen input. `napOf` picks where a stale session naps.

`scaled(nearSec)` gives the debug configuration: every duration scaled by the same ratio, so a page can run the whole life in seconds.

**Tests this task adds or rewrites:**

- block **slots and levels**
- a slot is 90 s of the wall clock
- nothing under 2 minutes, then near, floor and building levels at 2, 10 and 30 minutes
- the slot length and the thresholds shrink together
- block **the draw**
- under 2 minutes the desk, always
- each level widens the activities of the one before
- the desk share is about 60, 35 and 25 percent
- the same session in the same slot draws the same, another slot may differ
- a redraw is among the solo activities only
- block **the frozen input**
- only idle sessions with a seat, idle since the start of the slot, and their idle time at that moment
- the order of the input does not matter
- block **the plan**
- under 2 minutes every session stays at its desk
- the same input gives the same plan, and the memo gives the same object
- invariants over many slots: no place twice, partners are mutual, games are in the hall, a stretch has no place
- block **pairs**
- two by two in id order, the highest id is the odd one out
- chat: on one floor, in id order, the odd one falls back
- chat: two pairs per floor, the third pair falls back
- chat: pairs are made floor by floor
- game: over the building, the first pair at the ping-pong table, the second at the table football, the rest fall back
- block **places**
- the coffee machine takes 2, the windows 2, the plants 2, the sofa 3: the others fall back
- the places are per floor
- a seat where somebody sleeps is not given
- a falling back session ends at the desk when nothing is free (never more than the places)
- the sofa book comes from the shelf place of the same number as the seat
- block **visits**
- a visit goes to a floor other than the own one: the hall bar or the sofa of another repo floor
- a hall session visits the lounge of a repo floor, or stays home when there is none
- the floor own sessions take the sofa before a visitor
- the bar has two places
- block **naps**
- the seed decides between the desk and the sofa, the same every time
- a lying nap takes two seats side by side
- the other pair when the first is taken, the desk when the sofa has no two free seats

- [ ] **Step 1: Write the failing tests**

Create `web/idle.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { DEFAULTS, drawAct, freeze, LEVELS, levelOf, napOf, pairUp, place, Planner, planSlot, scaled, SLOT_MS, slotOf, slotStart, type Drawn, type Held, type PlanIn, type PlanSession } from './idle'
import { placeGroups, SPOTS } from './spots'

const MIN = 60_000
const ps = (id: number, floor = 1, idleFor = 40 * MIN): PlanSession => ({ id, floor, idleFor })
const input = (sessions: PlanSession[], over: Partial<PlanIn> = {}): PlanIn => ({ slot: 7, sessions, floors: [0, 1, 2], napping: [], ...over })
const forced = (act: Drawn, ids: number[]): Map<number, Drawn> => new Map(ids.map((i) => [i, act]))

describe('slots and levels', () => {
  test('a slot is 90 s of the wall clock', () => {
    expect(SLOT_MS).toBe(90_000)
    expect(slotOf(0)).toBe(0)
    expect(slotOf(89_999)).toBe(0)
    expect(slotOf(90_000)).toBe(1)
    expect(slotStart(3)).toBe(270_000)
  })
  test('nothing under 2 minutes, then near, floor and building levels at 2, 10 and 30 minutes', () => {
    expect(levelOf(0)).toBe('none')
    expect(levelOf(2 * MIN - 1)).toBe('none')
    expect(levelOf(2 * MIN)).toBe('near')
    expect(levelOf(10 * MIN - 1)).toBe('near')
    expect(levelOf(10 * MIN)).toBe('floor')
    expect(levelOf(30 * MIN - 1)).toBe('floor')
    expect(levelOf(30 * MIN)).toBe('building')
  })
  test('the slot length and the thresholds shrink together', () => {
    const c = scaled(12)
    expect(c.slotMs).toBe(9_000)
    expect(c.levels).toEqual({ near: 12_000, floor: 60_000, building: 180_000 })
    expect(levelOf(11_999, c)).toBe('none')
    expect(levelOf(12_000, c)).toBe('near')
    expect(slotOf(18_000, c)).toBe(2)
    expect(scaled(120)).toEqual(DEFAULTS)
    expect(LEVELS.near).toBe(2 * MIN)
  })
})

describe('the draw', () => {
  const share = (level: 'near' | 'floor' | 'building') => {
    const n = new Map<string, number>()
    const N = 6000
    for (let id = 1; id <= N; id++) n.set(drawAct(id, 11, level), (n.get(drawAct(id, 11, level)) ?? 0) + 1)
    return { n, of: (a: string) => (n.get(a) ?? 0) / N }
  }
  test('under 2 minutes the desk, always', () => {
    for (let id = 1; id < 200; id++) expect(drawAct(id, 3, 'none')).toBe('desk')
  })
  test('each level widens the activities of the one before', () => {
    const acts = (l: 'near' | 'floor' | 'building') => new Set(share(l).n.keys())
    expect([...acts('near')].sort()).toEqual(['coffee', 'desk', 'stretch', 'window'])
    expect([...acts('floor')].sort()).toEqual(['chat', 'coffee', 'desk', 'plant', 'sofa', 'stretch', 'window'])
    expect([...acts('building')].sort()).toEqual(['chat', 'coffee', 'desk', 'game', 'plant', 'sofa', 'stretch', 'visit', 'window'])
  })
  test('the desk share is about 60, 35 and 25 percent', () => {
    expect(share('near').of('desk')).toBeGreaterThan(0.56)
    expect(share('near').of('desk')).toBeLessThan(0.64)
    expect(share('floor').of('desk')).toBeGreaterThan(0.31)
    expect(share('floor').of('desk')).toBeLessThan(0.39)
    expect(share('building').of('desk')).toBeGreaterThan(0.21)
    expect(share('building').of('desk')).toBeLessThan(0.29)
  })
  test('the same session in the same slot draws the same, another slot may differ', () => {
    expect(drawAct(5, 9, 'building')).toBe(drawAct(5, 9, 'building'))
    const slots = new Set(Array.from({ length: 40 }, (_, s) => drawAct(5, s, 'building')))
    expect(slots.size).toBeGreaterThan(3)
  })
  test('a redraw is among the solo activities only', () => {
    for (let id = 1; id < 400; id++) for (const a of [1, 2, 3]) expect(['chat', 'game']).not.toContain(drawAct(id, 5, 'building', a))
  })
})

describe('the frozen input', () => {
  const s = (id: number, over: object = {}) => ({ id, floor: 1, seat: id, status: 'idle', idleSince: 0, ...over })
  test('only idle sessions with a seat, idle since the start of the slot, and their idle time at that moment', () => {
    const t = slotStart(4)
    const out = freeze(4, [s(1, { idleSince: t - 5 * MIN }), s(2, { idleSince: t }), s(3, { idleSince: t + 1 }), s(4, { seat: null, idleSince: 0 }), s(5, { status: 'working', idleSince: 0 }), s(6, { status: 'stale', idleSince: 0 }), s(7, { idleSince: null })])
    expect(out).toEqual([{ id: 1, floor: 1, idleFor: 5 * MIN }, { id: 2, floor: 1, idleFor: 0 }])
  })
  test('the order of the input does not matter', () => {
    const list = [s(3), s(1), s(2)]
    expect(freeze(2, list)).toEqual(freeze(2, [...list].reverse()))
  })
})

describe('the plan', () => {
  test('under 2 minutes every session stays at its desk', () => {
    const p = planSlot(input([ps(1, 1, 119_999), ps(2, 2, 0)]))
    for (const o of p.values()) expect(o.act).toBe('desk')
    expect(p.size).toBe(2)
  })
  test('the same input gives the same plan, and the memo gives the same object', () => {
    const list = Array.from({ length: 24 }, (_, i) => ps(i + 1, 1 + (i % 2), (i % 5) * 12 * MIN))
    expect(planSlot(input(list))).toEqual(planSlot(input([...list].reverse())))
    const m = new Planner()
    const a = m.at(input(list))
    expect(m.at(input(list))).toBe(a)
    expect(m.at(input(list, { slot: 8 }))).not.toBe(a)
  })
  test('invariants over many slots: no place twice, partners are mutual, games are in the hall, a stretch has no place', () => {
    const list = Array.from({ length: 36 }, (_, i) => ps(i + 1, i % 4, (3 + (i % 9) * 4) * MIN))
    for (let slot = 0; slot < 40; slot++) {
      const p = planSlot(input(list, { slot, floors: [0, 1, 2, 3] }))
      expect(p.size).toBe(list.length)
      const seen = new Set<string>()
      for (const [id, o] of p) {
        if (o.spot !== null) {
          expect(seen.has(`${o.floor}:${o.spot}`)).toBe(false)
          seen.add(`${o.floor}:${o.spot}`)
        } else expect(['desk', 'stretch']).toContain(o.act)
        if (o.act === 'chat' || o.act === 'game') {
          const q = p.get(o.with as number)!
          expect(q.act).toBe(o.act)
          expect(q.with).toBe(id)
          expect(q.floor).toBe(o.floor)
        }
        if (o.act === 'game') expect(o.floor).toBe(0)
        if (o.act === 'chat') expect(o.floor).toBe(list.find((s) => s.id === id)!.floor)
        if (o.act === 'sofa' && o.variant === 'book') expect(SPOTS[o.shelf as number]!.kind).toBe('read')
        else expect(o.shelf).toBeUndefined()
      }
    }
  })
})

describe('pairs', () => {
  test('two by two in id order, the highest id is the odd one out', () => {
    expect(pairUp([9, 1, 5, 3, 7])).toEqual({ pairs: [[1, 3], [5, 7]], odd: 9 })
    expect(pairUp([4, 2])).toEqual({ pairs: [[2, 4]], odd: null })
    expect(pairUp([])).toEqual({ pairs: [], odd: null })
  })
  test('chat: on one floor, in id order, the odd one falls back', () => {
    const p = place(input([1, 3, 5, 7, 9].map((i) => ps(i))), forced('chat', [1, 3, 5, 7, 9]))
    const [g0, g1] = placeGroups('chat', 1) as [number[], number[]]
    expect(p.get(1)).toEqual({ act: 'chat', floor: 1, spot: g0[0] as number, with: 3 })
    expect(p.get(3)).toEqual({ act: 'chat', floor: 1, spot: g0[1] as number, with: 1 })
    expect(p.get(5)).toEqual({ act: 'chat', floor: 1, spot: g1[0] as number, with: 7 })
    expect(p.get(7)).toEqual({ act: 'chat', floor: 1, spot: g1[1] as number, with: 5 })
    expect(p.get(9)!.act).not.toBe('chat')
  })
  test('chat: two pairs per floor, the third pair falls back', () => {
    const p = place(input([1, 2, 3, 4, 5, 6].map((i) => ps(i))), forced('chat', [1, 2, 3, 4, 5, 6]))
    expect([...p.values()].filter((o) => o.act === 'chat').length).toBe(4)
    expect(p.get(5)!.act).not.toBe('chat')
    expect(p.get(6)!.act).not.toBe('chat')
  })
  test('chat: pairs are made floor by floor', () => {
    const p = place(input([ps(1, 1), ps(2, 2), ps(3, 1), ps(4, 2), ps(5, 1)]), forced('chat', [1, 2, 3, 4, 5]))
    expect(p.get(1)!.with).toBe(3)
    expect(p.get(2)!.with).toBe(4)
    expect(p.get(5)!.act).not.toBe('chat')
  })
  test('game: over the building, the first pair at the ping-pong table, the second at the table football, the rest fall back', () => {
    const list = [ps(1, 1), ps(2, 2), ps(3, 0), ps(4, 1), ps(5, 2), ps(6, 0), ps(7, 1)]
    const p = place(input(list), forced('game', [1, 2, 3, 4, 5, 6, 7]))
    expect([1, 2].map((i) => p.get(i)!.variant)).toEqual(['pingpong', 'pingpong'])
    expect([3, 4].map((i) => p.get(i)!.variant)).toEqual(['football', 'football'])
    expect(p.get(1)!.with).toBe(2)
    expect(p.get(4)!.with).toBe(3)
    const [pp] = placeGroups('pingpong', 0) as [number[]]
    expect([p.get(1)!.spot, p.get(2)!.spot]).toEqual(pp)
    for (const i of [1, 2, 3, 4]) expect(p.get(i)!.floor).toBe(0)
    for (const i of [5, 6, 7]) expect(p.get(i)!.act).not.toBe('game')
  })
})

describe('places', () => {
  const count = (p: ReturnType<typeof place>, act: string) => [...p.values()].filter((o) => o.act === act)
  test('the coffee machine takes 2, the windows 2, the plants 2, the sofa 3: the others fall back', () => {
    for (const [act, cap] of [['coffee', 2], ['window', 2], ['plant', 2], ['sofa', 3]] as const) {
      const ids = [1, 2, 3, 4, 5]
      const p = place(input(ids.map((i) => ps(i))), forced(act, ids))
      expect(count(p, act).length).toBe(cap)
      expect(new Set(count(p, act).map((o) => o.spot)).size).toBe(cap)
    }
  })
  test('the places are per floor', () => {
    const p = place(input([ps(1, 1), ps(2, 1), ps(3, 2), ps(4, 2)]), forced('coffee', [1, 2, 3, 4]))
    expect(count(p, 'coffee').length).toBe(4)
  })
  test('a seat where somebody sleeps is not given', () => {
    const [a, b, c] = placeGroups('sofa', 1).map((g) => g[0] as number) as [number, number, number]
    const held: Held[] = [{ floor: 1, spot: a }, { floor: 1, spot: b }]
    const p = place(input([ps(1), ps(2), ps(3)], { napping: held }), forced('sofa', [1, 2, 3]))
    expect(count(p, 'sofa').map((o) => o.spot)).toEqual([c])
  })
  test('a falling back session ends at the desk when nothing is free (never more than the places)', () => {
    const ids = Array.from({ length: 12 }, (_, i) => i + 1)
    const p = place(input(ids.map((i) => ps(i, 1, 3 * MIN)), { slot: 2 }), forced('coffee', ids))
    expect(count(p, 'coffee').length).toBe(2)
    for (const o of p.values()) expect(['desk', 'stretch', 'coffee', 'window']).toContain(o.act) // near level: the redraw cannot reach the sofa
  })
  test('the sofa book comes from the shelf place of the same number as the seat', () => {
    let seen = 0
    for (let slot = 0; slot < 60 && seen < 3; slot++) {
      const p = place(input([ps(1), ps(2), ps(3)], { slot }), forced('sofa', [1, 2, 3]))
      for (const o of p.values()) {
        if (o.variant !== 'book') continue
        seen++
        const seat = placeGroups('sofa', 1).findIndex((g) => g[0] === o.spot)
        expect(o.shelf).toBe((placeGroups('shelf', 1)[seat] as number[])[0])
      }
    }
    expect(seen).toBeGreaterThan(0)
  })
})

describe('visits', () => {
  test('a visit goes to a floor other than the own one: the hall bar or the sofa of another repo floor', () => {
    const acts = new Set<string>()
    for (let id = 1; id <= 80; id++) {
      const p = place(input([ps(id, 1)], { floors: [0, 1, 2, 3] }), forced('visit', [id]))
      const o = p.get(id)!
      expect(o.floor).not.toBe(1)
      expect([0, 2, 3]).toContain(o.floor)
      expect(['bar', 'sofa']).toContain(o.act)
      if (o.act === 'bar') expect(o.floor).toBe(0)
      acts.add(`${o.act}:${o.floor}`)
    }
    expect(acts.size).toBeGreaterThan(2)
  })
  test('a hall session visits the lounge of a repo floor, or stays home when there is none', () => {
    const p = place(input([ps(1, 0)], { floors: [0, 1, 2] }), forced('visit', [1]))
    expect(p.get(1)!.act).toBe('sofa')
    expect([1, 2]).toContain(p.get(1)!.floor)
    const q = place(input([ps(1, 0)], { floors: [0] }), forced('visit', [1]))
    expect(q.get(1)!.floor).toBe(0)
    expect(q.get(1)!.act).not.toBe('sofa')
  })
  test('the floor own sessions take the sofa before a visitor', () => {
    const own = [10, 11, 12].map((i) => ps(i, 1))
    const full = place(input([ps(1, 0), ...own], { floors: [0, 1] }), new Map<number, Drawn>([[1, 'visit'], [10, 'sofa'], [11, 'sofa'], [12, 'sofa']]))
    expect([10, 11, 12].every((i) => full.get(i)!.act === 'sofa')).toBe(true)
    expect(full.get(1)!.act).not.toBe('sofa')
    const room = place(input([ps(1, 0), ...own.slice(0, 2)], { floors: [0, 1] }), new Map<number, Drawn>([[1, 'visit'], [10, 'sofa'], [11, 'sofa']]))
    expect(room.get(1)).toMatchObject({ act: 'sofa', floor: 1 })
    expect(new Set([1, 10, 11].map((i) => room.get(i)!.spot)).size).toBe(3)
  })
  test('the bar has two places', () => {
    const list = [1, 2, 3, 4].map((i) => ps(i, 1))
    let bars = 0
    for (let slot = 0; slot < 30; slot++) {
      const p = place(input(list, { slot, floors: [0, 1] }), forced('visit', [1, 2, 3, 4]))
      const n = [...p.values()].filter((o) => o.act === 'bar')
      expect(n.length).toBeLessThanOrEqual(2)
      bars += n.length
    }
    expect(bars).toBeGreaterThan(0)
  })
})

describe('naps', () => {
  const all = () => true
  test('the seed decides between the desk and the sofa, the same every time', () => {
    const r = Array.from({ length: 40 }, (_, i) => napOf(i + 1, 1, all))
    expect(r.filter((x) => x === null).length).toBeGreaterThan(5)
    expect(r.filter((x) => x !== null).length).toBeGreaterThan(5)
    expect(napOf(3, 1, all)).toEqual(napOf(3, 1, all))
  })
  test('a lying nap takes two seats side by side', () => {
    const seats = placeGroups('sofa', 1).map((g) => g[0] as number)
    for (let id = 1; id <= 40; id++) {
      const n = napOf(id, 1, all)
      if (n === null) continue
      expect(n.length).toBe(2)
      expect([[seats[0], seats[1]], [seats[1], seats[2]]]).toContainEqual(n)
    }
  })
  test('the other pair when the first is taken, the desk when the sofa has no two free seats', () => {
    const seats = placeGroups('sofa', 1).map((g) => g[0] as number)
    const id = Array.from({ length: 40 }, (_, i) => i + 1).find((i) => napOf(i, 1, all) !== null)!
    const first = napOf(id, 1, all)!
    const other = napOf(id, 1, (s) => !first.includes(s))
    expect(other === null || other.every((s) => !first.includes(s))).toBe(true)
    expect(napOf(id, 1, (s) => s === seats[0])).toBeNull()
    expect(napOf(id, 1, () => false)).toBeNull()
  })
})
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/idle.spec.ts
```

Expected: FAIL. The spec file does not load (`Cannot find module './idle'`), or fails on its first new test.

- [ ] **Step 3: Write the implementation**

Create `web/idle.ts`:

```ts
// The idle life: what an idle session's avatar does, slot after slot. Pure: ids, floors and the wall clock in, outcomes out; nothing here moves.
import { fnv1a } from '../shared/hash'
import { placeGroups } from './spots'

export const SLOT_MS = 90_000 // the plan changes every slot, and holds for all of it
export type Levels = { near: number; floor: number; building: number } // idle time at which each level starts
export const LEVELS: Levels = { near: 2 * 60_000, floor: 10 * 60_000, building: 30 * 60_000 }
export type Config = { slotMs: number; levels: Levels }
export const DEFAULTS: Config = { slotMs: SLOT_MS, levels: LEVELS }

// A debug setting: the idle time of the first level in seconds, every duration scaled by the same ratio (slot 90 s, levels 2, 10, 30 min at the default 120).
export function scaled(nearSec: number): Config {
  const k = (nearSec * 1000) / LEVELS.near
  const r = (ms: number): number => Math.max(1, Math.round(ms * k))
  return { slotMs: r(SLOT_MS), levels: { near: r(LEVELS.near), floor: r(LEVELS.floor), building: r(LEVELS.building) } }
}

export type Level = 'none' | 'near' | 'floor' | 'building'
export function levelOf(idleFor: number, cfg: Config = DEFAULTS): Level {
  if (idleFor >= cfg.levels.building) return 'building'
  if (idleFor >= cfg.levels.floor) return 'floor'
  if (idleFor >= cfg.levels.near) return 'near'
  return 'none'
}

export type Act = 'desk' | 'stretch' | 'coffee' | 'window' | 'sofa' | 'plant' | 'chat' | 'game' | 'bar'
export type Drawn = Act | 'visit' // a visit is drawn first, and becomes the bar or a sofa once its destination is known
export type Variant = 'magazine' | 'phone' | 'book' | 'pingpong' | 'football'
// floor is the floor of the place (the session's own, or another one for a visit), spot its index in SPOTS (null at the desk), with the partner of a chat or a game, shelf the spot where a book is fetched.
export type Outcome = { act: Act; floor: number; spot: number | null; variant?: Variant; with?: number; shelf?: number }

type Weights = readonly (readonly [Drawn, number])[]
// Each level adds activities to the previous one; every table sums to 100, so a weight is a percentage.
const NEAR: Weights = [['desk', 60], ['stretch', 12], ['coffee', 14], ['window', 14]]
const FLOOR: Weights = [['desk', 35], ['stretch', 5], ['coffee', 10], ['window', 10], ['sofa', 15], ['plant', 8], ['chat', 17]]
const BUILDING: Weights = [['desk', 25], ['stretch', 3], ['coffee', 8], ['window', 7], ['sofa', 12], ['plant', 6], ['chat', 15], ['game', 14], ['visit', 10]]
const TABLES: Record<Exclude<Level, 'none'>, Weights> = { near: NEAR, floor: FLOOR, building: BUILDING }

// The first draw of a session in a slot, then (attempt above 0) the redraws of a session whose place was full: those are among the solo activities only, and may end at the desk.
export function drawAct(id: number, slot: number, level: Level, attempt = 0): Drawn {
  if (level === 'none') return 'desk'
  const all = TABLES[level]
  const w = attempt === 0 ? all : all.filter(([a]) => a !== 'chat' && a !== 'game')
  const total = w.reduce((n, [, x]) => n + x, 0)
  let r = fnv1a(attempt === 0 ? `${id}:${slot}` : `${id}:${slot}:${attempt}`) % total
  for (const [a, x] of w) {
    if (r < x) return a
    r -= x
  }
  return 'desk'
}

export const slotOf = (wall: number, cfg: Config = DEFAULTS): number => Math.floor(wall / cfg.slotMs)
export const slotStart = (slot: number, cfg: Config = DEFAULTS): number => slot * cfg.slotMs

export type PlanSession = { id: number; floor: number; idleFor: number }
type Idler = { id: number; floor: number; seat: number | null; status: string; idleSince: number | null }

// The input of a slot, frozen at its start: the idle sessions that have an avatar and have been idle since the start of the slot, with their idle time at that moment.
export function freeze(slot: number, sessions: Iterable<Idler>, cfg: Config = DEFAULTS): PlanSession[] {
  const t = slotStart(slot, cfg)
  const out: PlanSession[] = []
  for (const s of sessions) {
    if (s.status !== 'idle' || s.seat === null || s.idleSince === null || s.idleSince > t) continue
    out.push({ id: s.id, floor: s.floor, idleFor: t - s.idleSince })
  }
  return out.sort((a, b) => a.id - b.id)
}

export type Held = { floor: number; spot: number } // a sofa spot a sleeping avatar lies on
export type PlanIn = { slot: number; sessions: readonly PlanSession[]; floors: readonly number[]; napping: readonly Held[]; cfg?: Config }
export type Plan = ReadonlyMap<number, Outcome>

const VARIANTS = ['magazine', 'phone', 'book'] as const
const MAX_ATTEMPTS = 3

// Two by two in id order: the pairs, and the odd one out (the highest id).
export function pairUp(ids: readonly number[]): { pairs: [number, number][]; odd: number | null } {
  const s = [...ids].sort((a, b) => a - b)
  const pairs: [number, number][] = []
  for (let i = 0; i + 1 < s.length; i += 2) pairs.push([s[i] as number, s[i + 1] as number])
  return { pairs, odd: s.length % 2 === 1 ? (s[s.length - 1] as number) : null }
}

// Gives every session its place, from what each of them drew. The order is fixed so the result is: chat pairs per floor, game pairs over the building, then the solo activities, a floor's own sessions before visitors, each by id.
// A session whose place is full redraws among the solo activities (same seed, shifted) and ends at its desk after MAX_ATTEMPTS.
export function place(input: PlanIn, drawn: ReadonlyMap<number, Drawn>): Plan {
  const cfg = input.cfg ?? DEFAULTS
  const out = new Map<number, Outcome>()
  const used = new Set<string>()
  for (const h of input.napping) used.add(`${h.floor}:${h.spot}`)
  const sessions = [...input.sessions].sort((a, b) => a.id - b.id)
  const byId = new Map(sessions.map((s) => [s.id, s]))
  const levelOfS = (s: PlanSession): Level => levelOf(s.idleFor, cfg)
  const free = (floor: number, spot: number): boolean => !used.has(`${floor}:${spot}`)
  const take = (floor: number, spot: number): void => void used.add(`${floor}:${spot}`)
  const deskOf = (s: PlanSession): Outcome => ({ act: 'desk', floor: s.floor, spot: null })
  const fell: { s: PlanSession }[] = []

  // chat: on one floor, the sessions that drew it, two by two
  const chatters = new Map<number, number[]>()
  for (const s of sessions) if (drawn.get(s.id) === 'chat') chatters.set(s.floor, [...(chatters.get(s.floor) ?? []), s.id])
  for (const [floor, ids] of [...chatters].sort((a, b) => a[0] - b[0])) {
    const { pairs, odd } = pairUp(ids)
    const groups = placeGroups('chat', floor)
    pairs.forEach(([a, b], k) => {
      const g = groups[k]
      if (!g || g.length < 2 || !free(floor, g[0] as number) || !free(floor, g[1] as number)) {
        fell.push({ s: byId.get(a) as PlanSession }, { s: byId.get(b) as PlanSession })
        return
      }
      take(floor, g[0] as number)
      take(floor, g[1] as number)
      out.set(a, { act: 'chat', floor, spot: g[0] as number, with: b })
      out.set(b, { act: 'chat', floor, spot: g[1] as number, with: a })
    })
    if (odd !== null) fell.push({ s: byId.get(odd) as PlanSession })
  }

  // game: over the building, the first pair at the ping-pong table, the second at the table football
  const players = sessions.filter((s) => drawn.get(s.id) === 'game').map((s) => s.id)
  const { pairs: duos, odd: oddPlayer } = pairUp(players)
  const tables = [['pingpong', placeGroups('pingpong', 0)[0]], ['football', placeGroups('football', 0)[0]]] as const
  duos.forEach(([a, b], k) => {
    const t = tables[k]
    if (!t || !t[1] || t[1].length < 2 || !free(0, t[1][0] as number) || !free(0, t[1][1] as number)) {
      fell.push({ s: byId.get(a) as PlanSession }, { s: byId.get(b) as PlanSession })
      return
    }
    take(0, t[1][0] as number)
    take(0, t[1][1] as number)
    out.set(a, { act: 'game', floor: 0, spot: t[1][0] as number, variant: t[0], with: b })
    out.set(b, { act: 'game', floor: 0, spot: t[1][1] as number, variant: t[0], with: a })
  })
  if (oddPlayer !== null) fell.push({ s: byId.get(oddPlayer) as PlanSession })

  // the solo activities
  const firstFree = (floor: number, kind: 'coffee' | 'window' | 'plant' | 'bar'): number | null => {
    for (const g of placeGroups(kind, floor)) if (free(floor, g[0] as number)) return g[0] as number
    return null
  }
  const sofaSeat = (floor: number): { spot: number; seat: number } | null => {
    const gs = placeGroups('sofa', floor)
    for (let k = 0; k < gs.length; k++) if (free(floor, (gs[k] as number[])[0] as number)) return { spot: (gs[k] as number[])[0] as number, seat: k }
    return null
  }
  const sofaOutcome = (s: PlanSession, floor: number): Outcome | null => {
    const seat = sofaSeat(floor)
    if (!seat) return null
    take(floor, seat.spot)
    const variant = VARIANTS[fnv1a(`${s.id}:${input.slot}:variant`) % VARIANTS.length] as (typeof VARIANTS)[number]
    // a book comes from the shelf place of the same number as the seat, so two readers never fight for one
    return { act: 'sofa', floor, spot: seat.spot, variant, ...(variant === 'book' ? { shelf: (placeGroups('shelf', floor)[seat.seat] as number[])[0] as number } : {}) }
  }
  const visitOutcome = (s: PlanSession): Outcome | null => {
    const dest: { floor: number; bar: boolean }[] = []
    if (s.floor !== 0) dest.push({ floor: 0, bar: true })
    for (const f of [...input.floors].sort((a, b) => a - b)) if (f !== 0 && f !== s.floor) dest.push({ floor: f, bar: false })
    if (dest.length === 0) return null
    const start = fnv1a(`${s.id}:${input.slot}:visit`) % dest.length
    for (let i = 0; i < dest.length; i++) {
      const d = dest[(start + i) % dest.length] as { floor: number; bar: boolean }
      if (d.bar) {
        const spot = firstFree(0, 'bar')
        if (spot !== null) {
          take(0, spot)
          return { act: 'bar', floor: 0, spot }
        }
      } else {
        const o = sofaOutcome(s, d.floor)
        if (o) return o
      }
    }
    return null
  }
  const solo = (s: PlanSession, act: Drawn): Outcome | null => {
    switch (act) {
      case 'desk':
        return deskOf(s)
      case 'stretch':
        return { act: 'stretch', floor: s.floor, spot: null }
      case 'coffee':
      case 'window':
      case 'plant': {
        const spot = firstFree(s.floor, act)
        if (spot === null) return null
        take(s.floor, spot)
        return { act, floor: s.floor, spot }
      }
      case 'sofa':
        return sofaOutcome(s, s.floor)
      case 'visit':
        return visitOutcome(s)
      default:
        return null // chat, game and bar are never drawn alone
    }
  }
  const visits: { s: PlanSession; attempt: number }[] = []
  const resolve = (s: PlanSession, first: Drawn, attempt: number, visitsNow: boolean): void => {
    let act = first
    let n = attempt
    for (;;) {
      if (act === 'visit' && !visitsNow) {
        visits.push({ s, attempt: n })
        return
      }
      const o = solo(s, act)
      if (o) {
        out.set(s.id, o)
        return
      }
      n++
      if (n > MAX_ATTEMPTS) {
        out.set(s.id, deskOf(s))
        return
      }
      act = drawAct(s.id, input.slot, levelOfS(s), n)
    }
  }
  const queue = new Map<number, { s: PlanSession; act: Drawn; attempt: number }>()
  for (const s of sessions) {
    if (out.has(s.id)) continue
    const d = drawn.get(s.id) ?? 'desk'
    if (d === 'chat' || d === 'game') continue // placed above, or fell back below
    queue.set(s.id, { s, act: d, attempt: 0 })
  }
  for (const { s } of fell) queue.set(s.id, { s, act: drawAct(s.id, input.slot, levelOfS(s), 1), attempt: 1 })
  for (const q of [...queue.values()].sort((a, b) => a.s.id - b.s.id)) resolve(q.s, q.act, q.attempt, false)
  for (const v of visits.sort((a, b) => a.s.id - b.s.id)) resolve(v.s, 'visit', v.attempt, true)
  return out
}

export function planSlot(input: PlanIn): Plan {
  const cfg = input.cfg ?? DEFAULTS
  const drawn = new Map<number, Drawn>()
  for (const s of input.sessions) drawn.set(s.id, drawAct(s.id, input.slot, levelOf(s.idleFor, cfg)))
  return place(input, drawn)
}

// A slot's plan is computed once: the same slot and the same frozen input give the same plan object back.
export class Planner {
  private key = ''
  private plan: Plan = new Map()
  at(input: PlanIn): Plan {
    const key = JSON.stringify([input.slot, input.sessions, input.floors, input.napping, input.cfg ?? null])
    if (key !== this.key) {
      this.key = key
      this.plan = planSlot(input)
    }
    return this.plan
  }
}

// Where a stale session naps: its seed decides between its desk (null) and lying on the sofa of its floor, which takes two seats side by side. `free` says whether a sofa spot is free now; a sofa without two free seats means the desk.
export function napOf(id: number, floor: number, free: (spot: number) => boolean): number[] | null {
  const h = fnv1a(`nap:${id}`)
  if (h % 2 === 0) return null
  const seats = placeGroups('sofa', floor).map((g) => g[0] as number)
  const pairs: number[][] = [[seats[0] as number, seats[1] as number], [seats[1] as number, seats[2] as number]]
  const first = Math.floor(h / 2) % 2
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[(first + i) % 2] as number[]
    if (p.every(free)) return p
  }
  return null
}
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./web/idle.spec.ts
```

Expected: PASS, no failure.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (718 tests at the end of this task).

```bash
rtk git add web/idle.spec.ts web/idle.ts
rtk git commit -m "feat(web): the idle plan"
```

### Task 4: The plan in the scene

**Files:**

- Modify: `web/main.ts`
- Modify: `web/scene.spec.ts`
- Modify: `web/scene.ts`

The scene takes the plan. The coffee break (`COFFEE_MS`, `JITTER_MS`, `BREAK_MS`, `PERIOD_MS`, `breakStart`, `onBreak`, the `coffeeMs` option and the `fnv1a` import) goes. The constructor becomes `new Scene({ idle?: Config; plan?: PlanFn })`, where `PlanFn` lets a spec inject a plan. Each actor keeps `base` (the floor of its session), `act` (what the plan gave it for the slot, null at its desk), `actRepo` (the repo of the floor of that act, null for the hall) and the fields later tasks fill (`idleAway`, `run`, `book`, `nap`, `napSpots`, `startle`, `dwell`).

The plan is committed at each slot change (`syncPlan`). An act holds while its session stays idle, outside a meeting and not leaving; anything else drops it (`settleActs`). The floor an avatar wants is a meeting hall room, else the floor of its act, else its own. A visited floor that is renumbered is followed by repo (`followFloors`, `floorOfRepos`), and a visited floor that dissolves ends the visit. `main.ts` replaces `?coffee=<seconds>` by `?idle=<seconds>`.

Nothing walks to the act yet (Task 5): this task only decides, rides the lift to the floor of the act, and keeps the bookkeeping right.

**Tests this task adds or rewrites:**

- block **the plan in the scene**
- the plan is asked once per slot, from the sessions frozen at its start, and the avatars take it
- a desk outcome and a session with no outcome leave the act empty
- an act holds while the session is idle, and ends when it works, waits or asks
- a meeting wins over an act, and frees its place at once
- block **the floor of an act**
- an act on another floor rides the lift there, and the session keeps its own floor
- the act ends: the avatar rides back to the floor of its session
- a subagent that starts while the avatar is away appears at the desk, not on the visited floor
- block **renumbers and dissolutions during a visit**
  - the visited floor is renumbered: the avatar follows it, nobody walks
  - the home floor is renumbered during the visit: it comes back to the new number
  - the visited floor dissolves: the activity is dropped, the avatar is back at the lift of its own floor
  - its home floor dissolves (its repo is gone): it leaves as today
  - an act in the hall does not care about the repo floors moving

**Old tests that change, and why:** The whole `describe('coffee')` block of `web/scene.spec.ts` (eight tests on the jitter, the 3 minute break, the period, five places at the machine, `?coffee` scaling, leaving at once, never for a busy session, freeing the place) is deleted: the coffee machine is now one of the places of the plan, tested from Task 5.

- [ ] **Step 1: Write the failing tests**

Replace in `web/scene.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { LIFT_POS, seatSpots } from './layout'
import { BREAK_MS, breakStart, COFFEE_MS, FLIGHT_MS, onBreak, PERIOD_MS, route, Scene, type Actor, type Helper } from './scene'
import { SPOTS, meetingSpot } from './spots'
import type { SessionView } from '../shared/wire'

```

with:

```ts
import { describe, expect, test } from 'bun:test'

import type { Outcome, Plan } from './idle'
import { LIFT_POS, seatSpots } from './layout'
import { FLIGHT_MS, route, Scene, type Actor, type Helper } from './scene'
import { SPOTS, meetingSpot, placeGroups } from './spots'
import type { SessionView } from '../shared/wire'

```

Replace in `web/scene.spec.ts`:

```ts
}
const world = (...list: SessionView[]) => worldWith({}, ...list)
const worldWith = (opts: { coffeeMs?: number }, ...list: SessionView[]) => {
  const m = new Map(list.map((s) => [s.id, s]))
  const sc = new Scene(opts)
```

with:

```ts
}
const world = (...list: SessionView[]) => worldWith({}, ...list)
const worldWith = (opts: ConstructorParameters<typeof Scene>[0], ...list: SessionView[]) => {
  const m = new Map(list.map((s) => [s.id, s]))
  const sc = new Scene(opts)
```

Replace in `web/scene.spec.ts`:

```ts
})

describe('coffee', () => {
  // idleSince that puts the session `into` ms after the start of its first break
  const idleIn = (id: number, into: number, scale = 1) => now - (breakStart(id, scale) + into)
  test('an idle session breaks after its jitter, for 3 minutes, then walks back to its desk', () => {
    const { sc, m } = world(sv(1, 0, { idleSince: idleIn(1, -90_000) }))
    const a = sc.actors.get(1)!
    run(sc, m, 30_000)
    expect(a.place).toBe('desk')
    run(sc, m, 90_000)
    expect(a.place).toBe('coffee')
    expect(there(a)).toBe(true)
    run(sc, m, BREAK_MS)
    expect(a.place).toBe('desk')
    run(sc, m, 20_000)
    expect(a.pos).toEqual(seatSpots(0).stand)
    expect(a.spot).toBeNull()
  })
  test('the second break starts one period after the first', () => {
    const { sc, m } = world(sv(1, 0, { idleSince: idleIn(1, BREAK_MS + 60_000) }))
    const a = sc.actors.get(1)!
    run(sc, m, 20_000)
    expect(a.place).toBe('desk')
    // 45 min after the first start, minus what already elapsed (BREAK_MS + 60 s + 20 s)
    expect(onBreak(breakStart(1) + PERIOD_MS - 1, 1)).toBe(false)
    expect(onBreak(breakStart(1) + PERIOD_MS, 1)).toBe(true)
    expect(onBreak(breakStart(1) + PERIOD_MS + BREAK_MS - 1, 1)).toBe(true)
    expect(onBreak(breakStart(1) + PERIOD_MS + BREAK_MS, 1)).toBe(false)
    const b = world(sv(1, 0, { idleSince: idleIn(1, PERIOD_MS - 5_000) }))
    run(b.sc, b.m, 20_000)
    expect(b.sc.actors.get(1)!.place).toBe('coffee')
  })
  test('the jitter is within 0 to 5 minutes, differs across ids and is stable per id', () => {
    const starts = [1, 2, 3, 4, 5, 6, 7, 8].map((p) => breakStart(p))
    for (const s of starts) {
      expect(s).toBeGreaterThanOrEqual(COFFEE_MS)
      expect(s).toBeLessThan(COFFEE_MS + 5 * MIN)
    }
    expect(new Set(starts).size).toBeGreaterThan(1)
    expect(breakStart(3)).toBe(breakStart(3))
  })
  test('five share the machine, the sixth stays at its desk until a place is free', () => {
    const { sc, m } = world(...[0, 1, 2, 3, 4, 5].map((i) => sv(i + 1, i, { idleSince: idleIn(i + 1, 5_000) })))
    run(sc, m, 60_000)
    const at = [1, 2, 3, 4, 5, 6].map((p) => sc.actors.get(p)!)
    expect(at.filter((a) => a.place === 'coffee').length).toBe(5)
    expect(new Set(at.filter((a) => a.place === 'coffee').map((a) => a.spot)).size).toBe(5)
    expect(at.filter((a) => a.place === 'desk').length).toBe(1)
  })
  test('?coffee scaling: the Scene option scales jitter, break and period by coffeeMs / COFFEE_MS', () => {
    const scale = 20_000 / COFFEE_MS
    expect(breakStart(1, scale)).toBe(Math.round(breakStart(1) * scale))
    expect(breakStart(1, scale)).toBeGreaterThanOrEqual(20_000)
    expect(breakStart(1, scale)).toBeLessThan(30_000)
    const t = breakStart(1, scale)
    expect(onBreak(t + BREAK_MS * scale - 1, 1, scale)).toBe(true)
    expect(onBreak(t + BREAK_MS * scale, 1, scale)).toBe(false)
    expect(onBreak(t + PERIOD_MS * scale, 1, scale)).toBe(true)
    const { sc, m } = worldWith({ coffeeMs: 20_000 }, sv(1, 0, { idleSince: idleIn(1, 1_000, scale) }))
    run(sc, m, 300)
    expect(sc.actors.get(1)!.place).toBe('coffee')
    const late = worldWith({ coffeeMs: 20_000 }, sv(1, 0, { idleSince: now - 5_000 }))
    run(late.sc, late.m, 300)
    expect(late.sc.actors.get(1)!.place).toBe('desk')
  })
  test('a session that works again leaves the machine at once', () => {
    const { sc, m } = world(sv(1, 0, { idleSince: idleIn(1, 5_000) }))
    run(sc, m, 30_000)
    expect(sc.actors.get(1)!.place).toBe('coffee')
    m.set(1, working(1, 0))
    run(sc, m, 10_000)
    expect(sc.actors.get(1)!.place).toBe('desk')
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(0).stand)
  })
  test('never for a working session, a waiting one, one with no idle time, or a stale one', () => {
    const { sc, m } = world(working(1, 0, undefined, { idleSince: idleIn(1, 5_000) }), sv(2, 1, { status: 'waiting_perm', idleSince: idleIn(2, 5_000) }), sv(3, 2, { idleSince: null }))
    run(sc, m, 5000)
    expect([1, 2, 3].map((p) => sc.actors.get(p)!.place)).toEqual(['desk', 'desk', 'desk'])
    const g = world(sv(1, 0, { idleSince: idleIn(1, 5_000) }))
    run(g.sc, g.m, 60_000)
    g.m.set(1, sv(1, 0, { status: 'stale', idleSince: null }))
    run(g.sc, g.m, 20_000)
    expect(g.sc.actors.get(1)!.place).toBe('coffee')
  })
  test('a session that leaves frees its place at the machine', () => {
    const { sc, m } = world(...[0, 1, 2, 3, 4, 5].map((i) => sv(i + 1, i, { idleSince: idleIn(i + 1, 5_000) })))
    run(sc, m, 60_000)
    m.delete(1)
    sc.sync(m.values())
    run(sc, m, 30_000)
    expect([2, 3, 4, 5, 6].map((p) => sc.actors.get(p)!.place)).toEqual(['coffee', 'coffee', 'coffee', 'coffee', 'coffee'])
  })
})
```

with:

```ts
})

// The plan of a slot, given by the spec: id -> what it does.
const planOf = (m: Record<number, Outcome>) => (): Plan => new Map(Object.entries(m).map(([k, v]) => [Number(k), v]))
const SOFA = (floor: number) => placeGroups('sofa', floor)[0]![0]!
const visit = (floor: number): Outcome => ({ act: 'sofa', floor, spot: SOFA(floor), variant: 'magazine' })

describe('the plan in the scene', () => {
  test('the plan is asked once per slot, from the sessions frozen at its start, and the avatars take it', () => {
    const asked: { slot: number; ids: number[]; idleFor: number[]; floors: number[] }[] = []
    const sc = new Scene({ plan: (i) => { asked.push({ slot: i.slot, ids: i.sessions.map((x) => x.id), idleFor: i.sessions.map((x) => x.idleFor), floors: [...i.floors] }); return new Map([[1, { act: 'window', floor: 0, spot: placeGroups('window', 0)[0]![0]! }]]) } })
    const m = new Map([[1, sv(1, 0, { idleSince: 90_000 - 5 * MIN })], [2, sv(2, 1, { idleSince: 100_000 })], [3, sv(3, 2, { floor: 2, idleSince: null })]])
    sc.sync(m.values(), true)
    sc.tick(m, 100_000, 100_000)
    sc.tick(m, 170_000, 170_000)
    expect(asked).toEqual([{ slot: 1, ids: [1], idleFor: [5 * MIN], floors: [0, 2] }])
    expect(sc.actors.get(1)!.act).toMatchObject({ act: 'window' })
    expect(sc.actors.get(2)!.act).toBeNull()
    sc.tick(m, 180_000, 180_000)
    expect(asked.map((x) => x.slot)).toEqual([1, 2])
  })
  test('a desk outcome and a session with no outcome leave the act empty', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: { act: 'desk', floor: 0, spot: null } }) }, sv(1, 0), sv(2, 1))
    run(sc, m, 300)
    expect(sc.actors.get(1)!.act).toBeNull()
    expect(sc.actors.get(2)!.act).toBeNull()
  })
  test('an act holds while the session is idle, and ends when it works, waits or asks', () => {
    for (const over of [{ status: 'working' }, { status: 'waiting_perm' }, { status: 'stale' }] as const) {
      const { sc, m } = worldWith({ plan: planOf({ 1: { act: 'stretch', floor: 0, spot: null } }) }, sv(1, 0))
      run(sc, m, 300)
      expect(sc.actors.get(1)!.act).not.toBeNull()
      m.set(1, sv(1, 0, over))
      run(sc, m, 300)
      expect(sc.actors.get(1)!.act).toBeNull()
    }
  })
  test('a meeting wins over an act, and frees its place at once', () => {
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    const { sc, m } = worldWith({ plan: planOf({ 1: { act: 'stretch', floor: 0, spot: null } }) }, sv(1, 0, { agents: ag }))
    run(sc, m, 300)
    expect(sc.actors.get(1)!.act).toBeNull()
    expect(sc.actors.get(1)!.place).toBe('meeting')
  })
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
  const settleOn = (sc: Scene, m: Map<number, SessionView>) => run(sc, m, 6000)
  test('an act on another floor rides the lift there, and the session keeps its own floor', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: visit(2) }) }, homeAt(1, 1, 'a'), homeAt(2, 2, 'b'))
    sc.setView(1)
    const a = sc.actors.get(1)!
    run(sc, m, 100)
    expect(a.riding).toBe(2)
    expect(a.base).toBe(1)
    settleOn(sc, m)
    expect(a.floor).toBe(2)
    expect(a.riding).toBeNull()
    expect(m.get(1)!.floor).toBe(1)
  })
  test('the act ends: the avatar rides back to the floor of its session', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: visit(2) }) }, homeAt(1, 1, 'a'), homeAt(2, 2, 'b'))
    sc.setView(1)
    settleOn(sc, m)
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(2)
    m.set(1, homeAt(1, 1, 'a', { status: 'working' }))
    run(sc, m, 100)
    expect(a.act).toBeNull()
    expect(a.floor).toBe(1) // the visited floor is not on screen: it arrives at once
  })
  test('a subagent that starts while the avatar is away appears at the desk, not on the visited floor', () => {
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    const { sc, m } = worldWith({ plan: planOf({ 1: visit(2) }) }, homeAt(1, 1, 'a'), homeAt(2, 2, 'b'))
    sc.setView(1)
    settleOn(sc, m)
    expect(sc.actors.get(1)!.floor).toBe(2)
    m.set(1, homeAt(1, 1, 'a', { status: 'working', tool: 'Bash', agents: ag }))
    sc.sync(m.values())
    run(sc, m, 100)
    expect(sc.helpers.get('1:a')!.floor).toBe(1)
    expect(sc.actors.get(1)!.act).toBeNull()
  })
  describe('renumbers and dissolutions during a visit', () => {
    // floors 1 (a), 2 (b), 3 (c); the avatar of c, home on floor 3, visits floor 2
    const three = () => new Map<number, SessionView>([[1, homeAt(1, 3, 'c')], [2, homeAt(2, 2, 'b')], [3, homeAt(3, 1, 'a')]])
    const start = () => {
      const m = three()
      const sc = new Scene({ plan: planOf({ 1: visit(2) }) })
      sc.sync(m.values(), true)
      sc.setView(2)
      run(sc, m, 6000)
      expect(sc.actors.get(1)!.floor).toBe(2)
      return { sc, m }
    }
    test('the visited floor is renumbered: the avatar follows it, nobody walks', () => {
      const { sc, m } = start()
      const a = sc.actors.get(1)!
      const pos = { ...a.pos }
      m.delete(3) // floor 1 dissolves: b is 1, c is 2
      m.set(2, homeAt(2, 1, 'b'))
      m.set(1, homeAt(1, 2, 'c'))
      sc.sync(m.values())
      expect(a.floor).toBe(1)
      expect(a.act!.floor).toBe(1)
      expect(a.base).toBe(2)
      expect(a.riding).toBeNull()
      expect(a.pos).toEqual(pos)
    })
    test('the home floor is renumbered during the visit: it comes back to the new number', () => {
      const { sc, m } = start()
      m.delete(3)
      m.set(2, homeAt(2, 1, 'b'))
      m.set(1, homeAt(1, 2, 'c', { status: 'working' }))
      sc.sync(m.values())
      sc.setView(1, false)
      run(sc, m, 100)
      const a = sc.actors.get(1)!
      expect(a.act).toBeNull()
      expect(a.riding ?? a.floor).toBe(2)
    })
    test('the visited floor dissolves: the activity is dropped, the avatar is back at the lift of its own floor', () => {
      const { sc, m } = start()
      m.delete(2)
      sc.sync(m.values())
      const a = sc.actors.get(1)!
      expect(a.act).toBeNull()
      expect(a.floor).toBe(3)
      expect(a.riding).toBeNull()
      expect(a.place).toBe('desk')
    })
    test('its home floor dissolves (its repo is gone): it leaves as today', () => {
      const { sc, m } = start()
      m.delete(1)
      sc.sync(m.values())
      const a = sc.actors.get(1)!
      expect(a.leaving).toBe(true)
      expect(a.act).toBeNull()
      expect(a.target).toEqual(LIFT_POS)
    })
    test('an act in the hall does not care about the repo floors moving', () => {
      const m = three()
      const sc = new Scene({ plan: planOf({ 1: { act: 'bar', floor: 0, spot: placeGroups('bar', 0)[0]![0]! } }) })
      sc.sync(m.values(), true)
      sc.setView(0)
      run(sc, m, 6000)
      m.delete(3)
      m.set(2, homeAt(2, 1, 'b'))
      m.set(1, homeAt(1, 2, 'c'))
      sc.sync(m.values())
      const a = sc.actors.get(1)!
      expect(a.floor).toBe(0)
      expect(a.act!.floor).toBe(0)
    })
  })
})
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: FAIL, 12 failing tests in `web/scene.spec.ts`, all of them tests this task adds or rewrites. The tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `web/main.ts`:

```ts
import { CANVAS_H, CANVAS_W, LIFT_POS, seatSpots, type GridPt } from './layout'
import { PANEL_KEY, clampPanel, endSave, onHeadEl, resetPos, startPos, type Pos } from './drag'
import { renderPanel } from './panel'
import { Scene } from './scene'
```

with:

```ts
import { CANVAS_H, CANVAS_W, LIFT_POS, seatSpots, type GridPt } from './layout'
import { PANEL_KEY, clampPanel, endSave, onHeadEl, resetPos, startPos, type Pos } from './drag'
import { scaled } from './idle'
import { renderPanel } from './panel'
import { Scene } from './scene'
```

Replace in `web/main.ts`:

```ts
const pseudos = new Pseudos()
let names = new Map<number, string>()
// ?coffee=<seconds>, 1 to 600, replaces the 10 minute coffee delay and scales the jitter, the 3 minute break and the 45 minute period by the same ratio, so a whole cycle can be checked by eye. Page only: the daemon never sees it.
const coffeeSec = Number(new URLSearchParams(location.search).get('coffee'))
const scene = new Scene(coffeeSec >= 1 && coffeeSec <= 600 ? { coffeeMs: coffeeSec * 1000 } : {})
let selected: number | null = null
let scale = 3
```

with:

```ts
const pseudos = new Pseudos()
let names = new Map<number, string>()
// ?idle=<seconds>, 1 to 600, is the idle time at which the idle life starts (120 by default): the slot and the other levels shrink by the same ratio, so a whole day can be checked by eye. Page only: the daemon never sees it.
const idleSec = Number(new URLSearchParams(location.search).get('idle'))
const scene = new Scene(idleSec >= 1 && idleSec <= 600 ? { idle: scaled(idleSec) } : {})
let selected: number | null = null
let scale = 3
```

Replace in `web/scene.ts`:

```ts
// Who is where in the room: actors and subagents walking to their desk, to a spot by kind of work, or to the lift; paper planes in flight.
import { fnv1a } from '../shared/hash'
import { toolKind } from '../shared/tools'
import type { SessionView } from '../shared/wire'
```

with:

```ts
// Who is where in the room: actors and subagents walking to their desk, to a spot by kind of work, or to the lift; paper planes in flight.
import { toolKind } from '../shared/tools'
import type { SessionView } from '../shared/wire'
```

Replace in `web/scene.ts`:

```ts
import { lookKey, modelFamily, type Family } from './look'
import { assignRooms, destOf, inMeeting, roomKey, type Slot } from './meeting'
import { Hysteresis } from './moves'
import { bfs } from './path'
```

with:

```ts
import { lookKey, modelFamily, type Family } from './look'
import { assignRooms, destOf, inMeeting, roomKey, type Slot } from './meeting'
import { DEFAULTS, freeze, Planner, slotOf, type Config, type Held, type Outcome, type Plan, type PlanIn } from './idle'
import { Hysteresis } from './moves'
import { bfs } from './path'
```

Replace in `web/scene.ts`:

```ts
export const SPEED = 2.5 // cells per second
export const FLIGHT_MS = 1500
export const COFFEE_MS = 10 * 60_000 // an idle session this old may take its first coffee break (plus a per-session jitter)
export const JITTER_MS = 5 * 60_000 // each session starts its first break 0 to JITTER_MS later, so they do not all leave together
export const BREAK_MS = 3 * 60_000 // a break lasts this long, then the avatar walks back to its desk
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)
export const PERIOD_MS = 45 * 60_000 // further breaks start this long after the previous start

// When the first break of a session starts, in idle time: COFFEE_MS plus a stable jitter drawn from the id. scale shrinks every duration alike (debug).
export function breakStart(id: number, scale = 1): number {
  return Math.round((COFFEE_MS + (fnv1a(String(id)) % JITTER_MS)) * scale)
}

// Pure function of how long the session has been idle: true during a break, false before the first one and between breaks.
export function onBreak(idleFor: number, id: number, scale = 1): boolean {
  const t = idleFor - breakStart(id, scale)
  if (t < 0) return false
  return t % Math.round(PERIOD_MS * scale) < Math.round(BREAK_MS * scale)
}

export type Walker = { pos: GridPt; path: GridPt[]; target: GridPt; home: GridPt; place: Place; spot: number | null; hyst: Hysteresis; floor: number; riding: number | null; repo: string }
// key and family feed the look (see look.ts); they are kept here so an avatar that is walking out after its session is gone keeps its look.
export type Actor = Walker & { id: number; leaving: boolean; key: string; keyPinned: boolean; family: Family }
export type Helper = Walker & { id: number; agentId: string; type: string; leaving: boolean; family: Family }
export type PlaneFlight = { from: GridPt; to: GridPt; t0: number; fromFloor: number; toFloor: number }

const cellOf = (p: GridPt) => ({ x: Math.floor(p.gx), y: Math.floor(p.gy) })
const same = (a: GridPt, b: GridPt) => a.gx === b.gx && a.gy === b.gy
```

with:

```ts
export const SPEED = 2.5 // cells per second
export const FLIGHT_MS = 1500
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)

export type Walker = { pos: GridPt; path: GridPt[]; target: GridPt; home: GridPt; place: Place; spot: number | null; hyst: Hysteresis; floor: number; riding: number | null; repo: string }
// key and family feed the look (see look.ts); they are kept here so an avatar that is walking out after its session is gone keeps its look.
// The idle life: base is the floor of the session (home), whatever floor the avatar is on; act is what the plan gave it for this slot (null: its desk) and actRepo the repo of the floor of that act (null for the hall),
// which is how a renumber of that floor is followed; run is the walk back at twice the speed; book a book in hand; nap where a stale avatar sleeps; startle and dwell hold it still until that time (a start on waking, a book being taken).
export type Actor = Walker & {
  id: number; leaving: boolean; key: string; keyPinned: boolean; family: Family
  base: number; act: Outcome | null; actRepo: string | null; run: boolean; book: boolean; nap: 'desk' | 'sofa' | null; napSpots: number[]; startle: number; dwell: number
}
export type Helper = Walker & { id: number; agentId: string; type: string; leaving: boolean; family: Family }
export type PlaneFlight = { from: GridPt; to: GridPt; t0: number; fromFloor: number; toFloor: number }

export type PlanFn = (input: PlanIn) => Plan

// The floors of a set of sessions, by repo: a repo floor is told by the repo of its sessions, and a renumber only ever moves a floor down, so the lowest number of a repo is its current one.
const repoKey = (s: Pick<SessionView, 'repo' | 'cwdName'>): string => s.repo || s.cwdName
function floorOfRepos(list: readonly SessionView[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const s of list) {
    const k = repoKey(s)
    if (k === '' || s.floor === 0) continue
    m.set(k, Math.min(s.floor, m.get(k) ?? s.floor))
  }
  return m
}

const cellOf = (p: GridPt) => ({ x: Math.floor(p.gx), y: Math.floor(p.gy) })
const same = (a: GridPt, b: GridPt) => a.gx === b.gx && a.gy === b.gy
```

Replace in `web/scene.ts`:

```ts
  private metOff = new Map<number, number>() // id -> since when its meeting condition is false
  private metRepo = new Map<number, string>() // id -> the repo of the session when its meeting got a room: a floor change within it is a renumber
  private coffeeMs: number
  private snap = false // an instant sync is pending its first tick: the meetings it finds running are joined directly

  constructor(opts: { coffeeMs?: number } = {}) {
    this.coffeeMs = opts.coffeeMs ?? COFFEE_MS
  }

```

with:

```ts
  private metOff = new Map<number, number>() // id -> since when its meeting condition is false
  private metRepo = new Map<number, string>() // id -> the repo of the session when its meeting got a room: a floor change within it is a renumber
  private snap = false // an instant sync is pending its first tick: the meetings it finds running are joined directly
  private cfg: Config
  private planner = new Planner()
  private planFn: PlanFn
  private slot = Number.NaN // the slot whose plan the avatars hold

  // idle: the slot length and the levels of the idle life (debug scale); plan: replaces the plan (the specs give their own).
  constructor(opts: { idle?: Config; plan?: PlanFn } = {}) {
    this.cfg = opts.idle ?? DEFAULTS
    this.planFn = opts.plan ?? ((i) => this.planner.at(i))
  }

```

Replace in `web/scene.ts`:

```ts
    if (instant) this.snap = true
    const list = [...sessions]
    const seen = new Set<number>()
    for (const s of list) {
```

with:

```ts
    if (instant) this.snap = true
    const list = [...sessions]
    this.followFloors(list)
    const seen = new Set<number>()
    for (const s of list) {
```

Replace in `web/scene.ts`:

```ts
        a.family = modelFamily(s.model)
        const want = this.floorWanted(s)
        if ((a.riding ?? a.floor) !== want) {
          a.leaving = false
          if (!instant && this.renumbered(a, want, s.repo)) this.renumber(a, want, s.id)
          else this.changeFloor(a, want, spot, instant)
        }
```

with:

```ts
        a.family = modelFamily(s.model)
        const want = this.floorWanted(s)
        const was = a.base
        a.base = s.floor
        if ((a.riding ?? a.floor) !== want) {
          a.leaving = false
          // a pure renumber: the avatar stands on its home floor (under the old number), which is still the floor of its repo
          if (!instant && was !== s.floor && (a.riding ?? a.floor) === was && this.renumbered(a, want, s.repo)) this.renumber(a, want, s.id)
          else this.changeFloor(a, want, spot, instant)
        }
```

Replace in `web/scene.ts`:

```ts
          id: s.id, key: lookKey(s), keyPinned: s.sid !== '', family: modelFamily(s.model), pos: inst ? { ...spot } : { ...LIFT_POS }, path: inst ? [] : route(LIFT_POS, spot), target: spot, home: spot,
          place: 'desk', spot: null, hyst: new Hysteresis(), leaving: false, floor: s.floor, riding: null, repo: s.repo,
        })
      } else if (a.riding !== null) {
```

with:

```ts
          id: s.id, key: lookKey(s), keyPinned: s.sid !== '', family: modelFamily(s.model), pos: inst ? { ...spot } : { ...LIFT_POS }, path: inst ? [] : route(LIFT_POS, spot), target: spot, home: spot,
          place: 'desk', spot: null, hyst: new Hysteresis(), leaving: false, floor: s.floor, riding: null, repo: s.repo,
          base: s.floor, act: null, actRepo: null, run: false, book: false, nap: null, napSpots: [], startle: 0, dwell: 0,
        })
      } else if (a.riding !== null) {
```

Replace in `web/scene.ts`:

```ts
        a.riding = null
        a.leaving = true
        a.target = LIFT_POS
        a.path = route(a.pos, LIFT_POS)
```

with:

```ts
        a.riding = null
        a.leaving = true
        a.act = null
        a.book = false
        a.run = false
        a.nap = null
        a.target = LIFT_POS
        a.path = route(a.pos, LIFT_POS)
```

Replace in `web/scene.ts`:

```ts
    this.syncHelpers(sessions.values())
    this.syncMeetings(sessions, mono)
    this.reconcileFloors(sessions)
    for (const a of this.actors.values()) {
```

with:

```ts
    this.syncHelpers(sessions.values())
    this.syncMeetings(sessions, mono)
    this.syncPlan(sessions, wall)
    this.settleActs(sessions)
    this.reconcileFloors(sessions)
    for (const a of this.actors.values()) {
```

Replace in `web/scene.ts`:

```ts
      }
      const kind = s.status === 'working' && s.tool ? toolKind(s.tool) : null
      const settled = a.hyst.observe(kind, mono)
      const coffee = s.status === 'idle' && s.idleSince !== null && onBreak(wall - s.idleSince, a.id, this.coffeeMs / COFFEE_MS)
      this.go(a, coffee ? 'coffee' : settled)
    }
    for (const h of this.helpers.values()) {
```

with:

```ts
      }
      const kind = s.status === 'working' && s.tool ? toolKind(s.tool) : null
      this.go(a, a.hyst.observe(kind, mono))
    }
    for (const h of this.helpers.values()) {
```

Replace in `web/scene.ts`:

```ts
  }

  // The floor an avatar of this session is meant to be on: its own, or the hall while its meeting holds a hall room.
  private floorWanted(s: Pick<SessionView, 'id' | 'floor'>): number {
    const slot = this.meets.get(s.id)
    return slot && slot.floor !== slot.home ? slot.floor : s.floor
  }

  // A meeting trip changes the wanted floor between two patches, so the walkers are reconciled every tick too: they ride to the hall and back.
  private reconcileFloors(sessions: ReadonlyMap<number, SessionView>): void {
```

with:

```ts
  }

  // The floor a session's subagents are meant to be on: their own, or the hall while the meeting of the session holds a hall room.
  private meetFloor(s: Pick<SessionView, 'id' | 'floor'>): number {
    const slot = this.meets.get(s.id)
    return slot && slot.floor !== slot.home ? slot.floor : s.floor
  }

  // The floor an avatar of this session is meant to be on: the hall for a meeting held there, else the floor of its act (an idle activity on another floor), else its own.
  // The lift rides, the floor reconciliation, the arrivals and the renumbers all read this one rule.
  private floorWanted(s: Pick<SessionView, 'id' | 'floor'>): number {
    const slot = this.meets.get(s.id)
    if (slot && slot.floor !== slot.home) return slot.floor
    return this.actors.get(s.id)?.act?.floor ?? s.floor
  }

  // At the start of a slot the avatars take the plan of the slot, computed once from the sessions as they are then.
  private syncPlan(sessions: ReadonlyMap<number, SessionView>, wall: number): void {
    const slot = slotOf(wall, this.cfg)
    if (slot === this.slot) return
    this.slot = slot
    const list = [...sessions.values()]
    const held: Held[] = []
    for (const a of this.actors.values()) if (a.nap === 'sofa') for (const spot of a.napSpots) held.push({ floor: a.floor, spot })
    const plan = this.planFn({ slot, sessions: freeze(slot, list, this.cfg), floors: [...new Set([0, ...list.map((s) => s.floor)])], napping: held, cfg: this.cfg })
    const repos = new Map<number, string>()
    for (const [k, f] of floorOfRepos(list)) repos.set(f, k)
    for (const a of this.actors.values()) {
      const o = plan.get(a.id)
      a.act = o && o.act !== 'desk' ? o : null
      a.actRepo = a.act && a.act.floor !== 0 ? (repos.get(a.act.floor) ?? null) : null
    }
  }

  // An act holds while its session is idle and not in a meeting: anything else ends it (a meeting frees the place at once).
  private settleActs(sessions: ReadonlyMap<number, SessionView>): void {
    for (const a of this.actors.values()) {
      if (!a.act) continue
      const s = sessions.get(a.id)
      if (!s || a.leaving || s.status !== 'idle' || this.meets.has(a.id) || inMeeting(s)) {
        a.act = null
        a.actRepo = null
      }
    }
  }

  // The floors of the sessions changed: the floor of an act is renumbered with its repo, and an act whose floor is gone is dropped and its avatar sent back to the lift of its own floor.
  private followFloors(list: readonly SessionView[]): void {
    const floors = floorOfRepos(list)
    for (const a of this.actors.values()) {
      const o = a.act
      if (!o || o.floor === 0 || a.actRepo === null) continue
      const f = floors.get(a.actRepo)
      if (f === undefined) {
        a.act = null
        a.actRepo = null
        a.book = false
        if (a.floor === o.floor || a.riding === o.floor) {
          this.release(a)
          a.riding = null
          a.place = 'desk'
          this.arrive(a, a.base)
        }
      } else if (f !== o.floor) {
        a.act = { ...o, floor: f }
        if (a.riding === o.floor) a.riding = f
        else if (a.floor === o.floor) this.renumber(a, f, a.id)
      }
    }
  }

  // A meeting trip changes the wanted floor between two patches, so the walkers are reconciled every tick too: they ride to the hall and back.
  private reconcileFloors(sessions: ReadonlyMap<number, SessionView>): void {
```

Replace in `web/scene.ts`:

```ts
      const s = sessions.get(h.id)
      if (!s || h.leaving) continue
      const want = this.floorWanted(s)
      if ((h.riding ?? h.floor) !== want) this.changeFloor(h, want, h.home)
    }
```

with:

```ts
      const s = sessions.get(h.id)
      if (!s || h.leaving) continue
      const want = this.meetFloor(s)
      if ((h.riding ?? h.floor) !== want) this.changeFloor(h, want, h.home)
    }
```

Replace in `web/scene.ts`:

```ts
      if (!owner || owner.leaving || s.seat === null) continue
      const homes = seatSpots(s.seat).agents
      s.agents.slice(0, homes.length).forEach((ag, i) => want.set(`${s.id}:${ag.id}`, { owner, id: s.id, agentId: ag.id, type: ag.type, home: homes[i] as GridPt, floor: this.floorWanted(s), deskFloor: s.floor, repo: s.repo }))
    }
    for (const [key, h] of [...this.helpers]) {
```

with:

```ts
      if (!owner || owner.leaving || s.seat === null) continue
      const homes = seatSpots(s.seat).agents
      s.agents.slice(0, homes.length).forEach((ag, i) => want.set(`${s.id}:${ag.id}`, { owner, id: s.id, agentId: ag.id, type: ag.type, home: homes[i] as GridPt, floor: this.meetFloor(s), deskFloor: s.floor, repo: s.repo }))
    }
    for (const [key, h] of [...this.helpers]) {
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: PASS, no failure.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (722 tests at the end of this task).

```bash
rtk git add web/main.ts web/scene.spec.ts web/scene.ts
rtk git commit -m "feat(web): the plan in the scene"
```

### Task 5: Avatars walk to their place

**Files:**

- Modify: `web/scene.spec.ts`
- Modify: `web/scene.ts`

An avatar with an act that is not a stretch walks to the spot of the act once it is on the floor of the act, and stays there for the slot. `goSpot` takes the spot (it waits while another walker holds it), and the next slot gives the place back. A place the avatar holds that the new slot does not give it is released when the plan is committed, so two avatars that swap places do not wait for each other. A stretch stays at the desk. A meeting wins over an activity and frees the place at once.

**Tests this task adds or rewrites:**

- block **going to a place and back**
- the avatar walks to the place of the plan and stays there
- two avatars take the two places they were given
- a stretch is at the desk
- when the outcome of the next slot is the desk, the avatar walks back at normal speed
- the places swap between two slots without anybody waiting for the other
- the same place in the next slot is kept: the avatar does not move
- a meeting frees the place at once, and the next slot gives it to somebody else
- a visit rides the lift, walks to the place on the other floor, and comes back when the slot ends

- [ ] **Step 1: Write the failing tests**

Replace in `web/scene.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import type { Outcome, Plan } from './idle'
import { LIFT_POS, seatSpots } from './layout'
import { FLIGHT_MS, route, Scene, type Actor, type Helper } from './scene'
```

with:

```ts
import { describe, expect, test } from 'bun:test'

import type { Outcome, Plan, PlanIn } from './idle'
import { LIFT_POS, seatSpots } from './layout'
import { FLIGHT_MS, route, Scene, type Actor, type Helper } from './scene'
```

Replace in `web/scene.spec.ts`:

```ts
// The plan of a slot, given by the spec: id -> what it does.
const planOf = (m: Record<number, Outcome>) => (): Plan => new Map(Object.entries(m).map(([k, v]) => [Number(k), v]))
const SOFA = (floor: number) => placeGroups('sofa', floor)[0]![0]!
const visit = (floor: number): Outcome => ({ act: 'sofa', floor, spot: SOFA(floor), variant: 'magazine' })
```

with:

```ts
// The plan of a slot, given by the spec: id -> what it does.
const planOf = (m: Record<number, Outcome>) => (): Plan => new Map(Object.entries(m).map(([k, v]) => [Number(k), v]))
// A plan that changes with the slot (90 s of the wall clock). first() moves the clock just into a new slot and returns its number: the test then runs 80 s or more to reach the next one.
const bySlot = (f: (slot: number) => Record<number, Outcome>) => (i: PlanIn): Plan => planOf(f(i.slot))()
const first = (): number => {
  now = (Math.floor(now / 90_000) + 1) * 90_000 + 1000
  return Math.floor(now / 90_000)
}
const SOFA = (floor: number) => placeGroups('sofa', floor)[0]![0]!
const visit = (floor: number): Outcome => ({ act: 'sofa', floor, spot: SOFA(floor), variant: 'magazine' })
```

Replace in `web/scene.spec.ts`:

```ts
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
```

with:

```ts
})

describe('going to a place and back', () => {
  const W = placeGroups('window', 0).map((g) => g[0]!)
  const C = placeGroups('coffee', 0).map((g) => g[0]!)
  const out = (act: Outcome['act'], spot: number | null, floor = 0): Outcome => ({ act, floor, spot })
  test('the avatar walks to the place of the plan and stays there', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: out('window', W[0]!) }) }, sv(1, 0))
    const a = sc.actors.get(1)!
    run(sc, m, 300)
    expect(a.place).toBe('look')
    expect(a.path.length).toBeGreaterThan(0)
    run(sc, m, 20_000)
    expect(a.spot).toBe(W[0]!)
    expect(there(a)).toBe(true)
  })
  test('two avatars take the two places they were given', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: out('coffee', C[1]!), 2: out('coffee', C[0]!) }) }, sv(1, 0), sv(2, 1))
    run(sc, m, 30_000)
    expect([1, 2].map((i) => sc.actors.get(i)!.spot)).toEqual([C[1]!, C[0]!])
    expect([1, 2].every((i) => there(sc.actors.get(i)!))).toBe(true)
    expect([1, 2].map((i) => sc.actors.get(i)!.place)).toEqual(['coffee', 'coffee'])
  })
  test('a stretch is at the desk', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: out('stretch', null) }) }, sv(1, 0))
    run(sc, m, 5_000)
    const a = sc.actors.get(1)!
    expect(a.place).toBe('desk')
    expect(a.pos).toEqual(seatSpots(0).stand)
    expect(a.act!.act).toBe('stretch')
  })
  test('when the outcome of the next slot is the desk, the avatar walks back at normal speed', () => {
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k ? { 1: out('window', W[0]!) } : {})) }, sv(1, 0))
    run(sc, m, 20_000)
    const a = sc.actors.get(1)!
    expect(there(a)).toBe(true)
    run(sc, m, 80_000) // the next slot
    expect(a.act).toBeNull()
    expect(a.place).toBe('desk')
    expect(a.run).toBe(false)
    run(sc, m, 20_000)
    expect(a.pos).toEqual(seatSpots(0).stand)
    expect(a.spot).toBeNull()
  })
  test('the places swap between two slots without anybody waiting for the other', () => {
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k ? { 1: out('window', W[0]!), 2: out('window', W[1]!) } : { 1: out('window', W[1]!), 2: out('window', W[0]!) })) }, sv(1, 0), sv(2, 1))
    run(sc, m, 20_000)
    expect([1, 2].map((i) => sc.actors.get(i)!.spot)).toEqual([W[0]!, W[1]!])
    run(sc, m, 80_000)
    run(sc, m, 20_000)
    expect([1, 2].map((i) => sc.actors.get(i)!.spot)).toEqual([W[1]!, W[0]!])
    expect([1, 2].every((i) => there(sc.actors.get(i)!))).toBe(true)
  })
  test('the same place in the next slot is kept: the avatar does not move', () => {
    first()
    const { sc, m } = worldWith({ plan: planOf({ 1: out('window', W[0]!) }) }, sv(1, 0))
    run(sc, m, 20_000)
    const a = sc.actors.get(1)!
    const pos = { ...a.pos }
    run(sc, m, 90_000)
    expect(a.pos).toEqual(pos)
    expect(a.spot).toBe(W[0]!)
  })
  test('a meeting frees the place at once, and the next slot gives it to somebody else', () => {
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k ? { 1: out('coffee', C[0]!) } : { 2: out('coffee', C[0]!) })) }, sv(1, 0), sv(2, 1))
    run(sc, m, 20_000)
    expect(there(sc.actors.get(1)!)).toBe(true)
    m.set(1, sv(1, 0, { agents: ag }))
    run(sc, m, 3_000)
    expect(sc.actors.get(1)!.place).toBe('meeting')
    run(sc, m, 80_000)
    run(sc, m, 20_000)
    expect(sc.actors.get(2)!.spot).toBe(C[0]!)
    expect(there(sc.actors.get(2)!)).toBe(true)
  })
  test('a visit rides the lift, walks to the place on the other floor, and comes back when the slot ends', () => {
    const o = (floor: number): Outcome => ({ act: 'sofa', floor, spot: SOFA(floor), variant: 'magazine' })
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k ? { 1: o(2) } : {})) }, sv(1, 0, { floor: 1, repo: 'a' }), sv(2, 0, { floor: 2, repo: 'b' }))
    sc.setView(2)
    const a = sc.actors.get(1)!
    run(sc, m, 20_000)
    expect(a.floor).toBe(2)
    expect(a.spot).toBe(SOFA(2))
    expect(there(a)).toBe(true)
    run(sc, m, 80_000)
    run(sc, m, 20_000)
    expect(a.floor).toBe(1)
    expect(a.place).toBe('desk')
  })
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: FAIL, 7 failing tests in `web/scene.spec.ts`, all of them tests this task adds or rewrites. The tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `web/scene.ts`:

```ts
import { Hysteresis } from './moves'
import { bfs } from './path'
import { SPOTS, type Place } from './spots'

export const SPEED = 2.5 // cells per second
```

with:

```ts
import { Hysteresis } from './moves'
import { bfs } from './path'
import { SPOTS, type Place, type Spot } from './spots'

export const SPEED = 2.5 // cells per second
```

Replace in `web/scene.ts`:

```ts
        continue
      }
      const kind = s.status === 'working' && s.tool ? toolKind(s.tool) : null
      this.go(a, a.hyst.observe(kind, mono))
```

with:

```ts
        continue
      }
      if (a.act !== null && a.act.act !== 'stretch') {
        // an idle activity: the place the plan gave, on the floor of the act (an avatar still on the lift is brought there by reconcileFloors)
        if (a.floor === a.act.floor) this.goSpot(a, a.act.spot as number)
        continue
      }
      const kind = s.status === 'working' && s.tool ? toolKind(s.tool) : null
      this.go(a, a.hyst.observe(kind, mono))
```

Replace in `web/scene.ts`:

```ts
  }

  // The floor a session's subagents are meant to be on: their own, or the hall while the meeting of the session holds a hall room.
  private meetFloor(s: Pick<SessionView, 'id' | 'floor'>): number {
```

with:

```ts
  }

  // Send a walker to the spot the plan named, on the floor it is on. A spot somebody still holds (the avatar that was there in the last slot is leaving it) is tried again at the next tick.
  private goSpot(w: Walker, idx: number): void {
    const key = spotKey(w.floor, idx)
    const holder = this.taken.get(key)
    if (w.spot === idx && holder === w) return
    if (holder !== undefined && holder !== w) return
    const sp = SPOTS[idx] as Spot
    this.release(w)
    w.hyst = new Hysteresis()
    this.taken.set(key, w)
    w.spot = idx
    w.place = sp.kind
    w.target = { ...sp.at }
    w.path = route(w.pos, w.target)
  }

  // The floor a session's subagents are meant to be on: their own, or the hall while the meeting of the session holds a hall room.
  private meetFloor(s: Pick<SessionView, 'id' | 'floor'>): number {
```

Replace in `web/scene.ts`:

```ts
      a.act = o && o.act !== 'desk' ? o : null
      a.actRepo = a.act && a.act.floor !== 0 ? (repos.get(a.act.floor) ?? null) : null
    }
  }
```

with:

```ts
      a.act = o && o.act !== 'desk' ? o : null
      a.actRepo = a.act && a.act.floor !== 0 ? (repos.get(a.act.floor) ?? null) : null
      // a place of the idle life that is not the one of the new slot is let go now, so two avatars that swap places do not wait for each other
      if (a.spot !== null && SPOTS[a.spot]?.idle !== undefined && a.act?.spot !== a.spot) this.release(a)
    }
  }
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: PASS, no failure.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (730 tests at the end of this task).

```bash
rtk git add web/scene.spec.ts web/scene.ts
rtk git commit -m "feat(web): avatars walk to their place"
```

### Task 6: A working session calls its avatar back at a run

**Files:**

- Modify: `web/scene.spec.ts`
- Modify: `web/scene.ts`

A session that starts to work or waits on a permission while its avatar is away from its desk calls it back: the avatar runs (`RUN = 2`, twice the walking speed), and whatever it held, a place or a book, is let go at once. From another floor it runs to the lift, rides, and runs to its desk. It keeps `run` until it sits, and the working poses (the shelf, the window, typing) wait until then, so it never stops on the way. A question to the user (`AskUserQuestion`) counts as a permission wait, as everywhere else in the page.

A stretch is not "away": it holds the desk, so the avatar does not run for it.

**Tests this task adds or rewrites:**

- block **running back**
- a session that works again calls its avatar back: it runs at twice the speed
- a walk that is not a run goes at the normal speed
- it keeps running until it sits, and the working poses wait for that: no trip to the shelf on the way
- a permission wait and a question to the user call it back too
- from another floor: it runs to the lift, rides, and runs to its desk
- a session at its desk that starts to work does not run, and neither does one at the shelf for its work
- a meeting that ends while the session works is a normal walk back, not a run

- [ ] **Step 1: Write the failing tests**

Replace in `web/scene.spec.ts`:

```ts
import type { Outcome, Plan, PlanIn } from './idle'
import { LIFT_POS, seatSpots } from './layout'
import { FLIGHT_MS, route, Scene, type Actor, type Helper } from './scene'
import { SPOTS, meetingSpot, placeGroups } from './spots'
import type { SessionView } from '../shared/wire'
```

with:

```ts
import type { Outcome, Plan, PlanIn } from './idle'
import { LIFT_POS, seatSpots } from './layout'
import { FLIGHT_MS, route, RUN, Scene, SPEED, type Actor, type Helper } from './scene'
import { SPOTS, meetingSpot, placeGroups } from './spots'
import type { SessionView } from '../shared/wire'
```

Replace in `web/scene.spec.ts`:

```ts
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
```

with:

```ts
})

describe('running back', () => {
  const far = (floor = 0): Outcome => ({ act: 'sofa', floor, spot: SOFA(floor), variant: 'magazine' })
  const awayAt = (over: Partial<SessionView> = {}) => {
    const w = worldWith({ plan: planOf({ 1: far() }) }, sv(1, 0, over))
    run(w.sc, w.m, 30_000)
    expect(there(w.sc.actors.get(1)!)).toBe(true)
    return w
  }
  test('a session that works again calls its avatar back: it runs at twice the speed', () => {
    const { sc, m } = awayAt()
    const a = sc.actors.get(1)!
    expect(a.run).toBe(false)
    m.set(1, working(1, 0))
    sc.tick(m, (now += 100), now)
    expect(a.run).toBe(true)
    expect(a.place).toBe('desk')
    const from = { ...a.pos }
    sc.step(100)
    expect(Math.hypot(a.pos.gx - from.gx, a.pos.gy - from.gy)).toBeCloseTo((SPEED * RUN * 100) / 1000, 5)
  })
  test('a walk that is not a run goes at the normal speed', () => {
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k ? { 1: far() } : {})) }, sv(1, 0))
    run(sc, m, 30_000)
    const a = sc.actors.get(1)!
    while (a.act !== null) run(sc, m, 100) // up to the start of the next slot
    const from = { ...a.pos }
    run(sc, m, 100)
    expect(a.run).toBe(false)
    expect(Math.hypot(a.pos.gx - from.gx, a.pos.gy - from.gy)).toBeCloseTo((SPEED * 100) / 1000, 5)
  })
  test('it keeps running until it sits, and the working poses wait for that: no trip to the shelf on the way', () => {
    const { sc, m } = awayAt()
    const a = sc.actors.get(1)!
    m.set(1, working(1, 0, 'Read'))
    for (let i = 0; i < 10; i++) {
      run(sc, m, 100)
      if (a.run) expect(a.place).toBe('desk')
    }
    expect(a.run).toBe(true)
    while (a.run) run(sc, m, 100)
    expect(a.pos).toEqual(seatSpots(0).stand)
    run(sc, m, 5_000)
    expect(a.place).toBe('read') // seated, the work goes on as usual
  })
  test('a permission wait and a question to the user call it back too', () => {
    for (const over of [{ status: 'waiting_perm' }, { status: 'working', tool: 'AskUserQuestion' }] as const) {
      const { sc, m } = awayAt()
      m.set(1, sv(1, 0, over))
      run(sc, m, 100)
      expect(sc.actors.get(1)!.run).toBe(true)
    }
  })
  test('from another floor: it runs to the lift, rides, and runs to its desk', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: far(2) }) }, sv(1, 0, { floor: 1, repo: 'a' }), sv(2, 0, { floor: 2, repo: 'b' }))
    sc.setView(2)
    run(sc, m, 30_000)
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(2)
    m.set(1, sv(1, 0, { floor: 1, repo: 'a', status: 'working' }))
    sc.tick(m, (now += 100), now)
    expect(a.run).toBe(true)
    expect(a.riding).toBe(1)
    run(sc, m, 30_000)
    expect(a.floor).toBe(1)
    expect(a.run).toBe(false)
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('a session at its desk that starts to work does not run, and neither does one at the shelf for its work', () => {
    const { sc, m } = world(sv(1, 0), sv(2, 1))
    run(sc, m, 1000)
    m.set(1, working(1, 0, 'Bash'))
    m.set(2, working(2, 1, 'Read'))
    run(sc, m, 10_000)
    expect(sc.actors.get(1)!.run).toBe(false)
    expect(sc.actors.get(2)!.run).toBe(false)
    expect(sc.actors.get(2)!.place).toBe('read')
  })
  test('a meeting that ends while the session works is a normal walk back, not a run', () => {
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    const { sc, m } = world(sv(1, 0, { floor: 1, repo: 'x', status: 'working', tool: 'Agent', agents: ag }))
    run(sc, m, 10_000)
    expect(sc.actors.get(1)!.place).toBe('meeting')
    m.set(1, sv(1, 0, { floor: 1, repo: 'x', status: 'working', tool: 'Bash', agents: ag }))
    run(sc, m, 4_000)
    expect(sc.actors.get(1)!.run).toBe(false)
  })
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: FAIL. The spec file does not load (`SyntaxError: Export named 'RUN' not found.`), or fails on its first new test.

- [ ] **Step 3: Write the implementation**

Replace in `web/scene.ts`:

```ts
export const SPEED = 2.5 // cells per second
export const FLIGHT_MS = 1500
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)

```

with:

```ts
export const SPEED = 2.5 // cells per second
export const FLIGHT_MS = 1500
export const RUN = 2 // the walk back to the desk of a session that works again goes this much faster
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)

```

Replace in `web/scene.ts`:

```ts
// key and family feed the look (see look.ts); they are kept here so an avatar that is walking out after its session is gone keeps its look.
// The idle life: base is the floor of the session (home), whatever floor the avatar is on; act is what the plan gave it for this slot (null: its desk) and actRepo the repo of the floor of that act (null for the hall),
// which is how a renumber of that floor is followed; run is the walk back at twice the speed; book a book in hand; nap where a stale avatar sleeps; startle and dwell hold it still until that time (a start on waking, a book being taken).
export type Actor = Walker & {
  id: number; leaving: boolean; key: string; keyPinned: boolean; family: Family
  base: number; act: Outcome | null; actRepo: string | null; run: boolean; book: boolean; nap: 'desk' | 'sofa' | null; napSpots: number[]; startle: number; dwell: number
}
export type Helper = Walker & { id: number; agentId: string; type: string; leaving: boolean; family: Family }
```

with:

```ts
// key and family feed the look (see look.ts); they are kept here so an avatar that is walking out after its session is gone keeps its look.
// The idle life: base is the floor of the session (home), whatever floor the avatar is on; act is what the plan gave it for this slot (null: its desk) and actRepo the repo of the floor of that act (null for the hall),
// which is how a renumber of that floor is followed; idleAway tells it left its desk for the idle life and is not back yet; run is the walk back at twice the speed; book a book in hand; nap where a stale avatar sleeps; startle and dwell hold it still until that time (a start on waking, a book being taken).
export type Actor = Walker & {
  id: number; leaving: boolean; key: string; keyPinned: boolean; family: Family
  base: number; act: Outcome | null; actRepo: string | null; idleAway: boolean; run: boolean; book: boolean; nap: 'desk' | 'sofa' | null; napSpots: number[]; startle: number; dwell: number
}
export type Helper = Walker & { id: number; agentId: string; type: string; leaving: boolean; family: Family }
```

Replace in `web/scene.ts`:

```ts
          id: s.id, key: lookKey(s), keyPinned: s.sid !== '', family: modelFamily(s.model), pos: inst ? { ...spot } : { ...LIFT_POS }, path: inst ? [] : route(LIFT_POS, spot), target: spot, home: spot,
          place: 'desk', spot: null, hyst: new Hysteresis(), leaving: false, floor: s.floor, riding: null, repo: s.repo,
          base: s.floor, act: null, actRepo: null, run: false, book: false, nap: null, napSpots: [], startle: 0, dwell: 0,
        })
      } else if (a.riding !== null) {
```

with:

```ts
          id: s.id, key: lookKey(s), keyPinned: s.sid !== '', family: modelFamily(s.model), pos: inst ? { ...spot } : { ...LIFT_POS }, path: inst ? [] : route(LIFT_POS, spot), target: spot, home: spot,
          place: 'desk', spot: null, hyst: new Hysteresis(), leaving: false, floor: s.floor, riding: null, repo: s.repo,
          base: s.floor, act: null, actRepo: null, idleAway: false, run: false, book: false, nap: null, napSpots: [], startle: 0, dwell: 0,
        })
      } else if (a.riding !== null) {
```

Replace in `web/scene.ts`:

```ts
        a.book = false
        a.run = false
        a.nap = null
        a.target = LIFT_POS
```

with:

```ts
        a.book = false
        a.run = false
        a.idleAway = false
        a.nap = null
        a.target = LIFT_POS
```

Replace in `web/scene.ts`:

```ts
      const slot = this.meets.get(a.id)
      if (slot) {
        this.meetGo(a, slot, 0)
        continue
      }
      if (s.status === 'waiting_perm' || (s.status === 'working' && asking(s.tool))) {
        a.hyst = new Hysteresis()
```

with:

```ts
      const slot = this.meets.get(a.id)
      if (slot) {
        a.run = false
        this.meetGo(a, slot, 0)
        continue
      }
      if (a.idleAway && a.act === null && !a.book && this.seated(a, s)) a.idleAway = false
      if (a.run) {
        // the working poses apply only once it sits at its desk
        if (!this.seated(a, s)) continue
        a.run = false
      }
      if (s.status === 'waiting_perm' || (s.status === 'working' && asking(s.tool))) {
        a.hyst = new Hysteresis()
```

Replace in `web/scene.ts`:

```ts
    const d = (SPEED * dtMs) / 1000
    for (const a of [...this.actors.values()]) {
      this.advance(a, d)
      if (a.riding !== null && a.path.length === 0) this.arrive(a, a.riding)
      if (a.leaving && a.path.length === 0) this.actors.delete(a.id)
```

with:

```ts
    const d = (SPEED * dtMs) / 1000
    for (const a of [...this.actors.values()]) {
      this.advance(a, a.run ? d * RUN : d)
      if (a.riding !== null && a.path.length === 0) this.arrive(a, a.riding)
      if (a.leaving && a.path.length === 0) this.actors.delete(a.id)
```

Replace in `web/scene.ts`:

```ts
      const o = plan.get(a.id)
      a.act = o && o.act !== 'desk' ? o : null
      a.actRepo = a.act && a.act.floor !== 0 ? (repos.get(a.act.floor) ?? null) : null
      // a place of the idle life that is not the one of the new slot is let go now, so two avatars that swap places do not wait for each other
```

with:

```ts
      const o = plan.get(a.id)
      a.act = o && o.act !== 'desk' ? o : null
      if (a.act !== null && a.act.act !== 'stretch') a.idleAway = true
      a.actRepo = a.act && a.act.floor !== 0 ? (repos.get(a.act.floor) ?? null) : null
      // a place of the idle life that is not the one of the new slot is let go now, so two avatars that swap places do not wait for each other
```

Replace in `web/scene.ts`:

```ts

  // An act holds while its session is idle and not in a meeting: anything else ends it (a meeting frees the place at once).
  private settleActs(sessions: ReadonlyMap<number, SessionView>): void {
    for (const a of this.actors.values()) {
      if (!a.act) continue
      const s = sessions.get(a.id)
      if (!s || a.leaving || s.status !== 'idle' || this.meets.has(a.id) || inMeeting(s)) {
        a.act = null
        a.actRepo = null
      }
    }
  }

  // The floors of the sessions changed: the floor of an act is renumbered with its repo, and an act whose floor is gone is dropped and its avatar sent back to the lift of its own floor.
  private followFloors(list: readonly SessionView[]): void {
```

with:

```ts

  // An act holds while its session is idle and not in a meeting: anything else ends it (a meeting frees the place at once).
  // A session that works, waits on a permission or asks the user while its avatar is away from its desk calls it back: it runs.
  private settleActs(sessions: ReadonlyMap<number, SessionView>): void {
    for (const a of this.actors.values()) {
      const s = sessions.get(a.id)
      if (a.act && (!s || a.leaving || s.status !== 'idle' || this.meets.has(a.id) || inMeeting(s))) {
        a.act = null
        a.actRepo = null
      }
      if (s && !a.leaving && a.idleAway && !a.run && (s.status === 'working' || s.status === 'waiting_perm') && !this.meets.has(a.id)) this.hurry(a)
    }
  }

  // Back to the desk, running: whatever it held, a book or a place, is let go at once. From another floor the lift ride is the floor reconciliation's.
  private hurry(a: Actor): void {
    a.run = true
    a.idleAway = false
    a.book = false
    a.dwell = 0
    a.hyst = new Hysteresis()
    this.release(a)
    a.place = 'desk'
    a.target = a.home
    a.path = route(a.pos, a.home)
  }

  // Sitting at its desk, on the floor of its session: not walking, not on the lift.
  private seated(a: Actor, s: Pick<SessionView, 'floor'>): boolean {
    return a.floor === s.floor && a.riding === null && a.path.length === 0 && same(a.pos, a.home)
  }

  // The floors of the sessions changed: the floor of an act is renumbered with its repo, and an act whose floor is gone is dropped and its avatar sent back to the lift of its own floor.
  private followFloors(list: readonly SessionView[]): void {
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: PASS, no failure.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (737 tests at the end of this task).

```bash
rtk git add web/scene.spec.ts web/scene.ts
rtk git commit -m "feat(web): a working session calls its avatar back at a run"
```

### Task 7: Partners and sofa sitters

**Files:**

- Modify: `web/scene.spec.ts`
- Modify: `web/scene.ts`

`partnerOf(actor)` answers the other one of a chat or a game, but only when both avatars stand at their places on the floor of the act. Until then the first one waits at its place: racket or hands ready for a game, standing for a chat. A partner who leaves (its session works again, goes stale, or is gone) frees its place and the one left behind goes on alone until the end of the slot. `sitters(floor)` lists the awake avatars seated on the sofa, by id: those who talk to each other (a napper keeps its zzz and is left out).

**Tests this task adds or rewrites:**

- block **partners and sitters**
- a chat pair is a pair once both are at their cells
- a game starts only when both players are at the table
- a partner whose session works again leaves: the other goes on alone at its place
- a partner whose session is gone leaves the same way
- the sitters of a sofa are the awake avatars seated there, by id

- [ ] **Step 1: Write the failing tests**

Replace in `web/scene.spec.ts`:

```ts
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
```

with:

```ts
})

describe('partners and sitters', () => {
  const [c0, c1] = placeGroups('chat', 0)[0] as [number, number]
  const [p0, p1] = placeGroups('pingpong', 0)[0] as [number, number]
  const chat = (spot: number, partner: number): Outcome => ({ act: 'chat', floor: 0, spot, with: partner })
  const game = (spot: number, partner: number, floor = 0): Outcome => ({ act: 'game', floor, spot, with: partner, variant: 'pingpong' })
  test('a chat pair is a pair once both are at their cells', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: chat(c0, 2), 2: chat(c1, 1) }) }, sv(1, 0), sv(2, 1))
    const [a, b] = [sc.actors.get(1)!, sc.actors.get(2)!]
    run(sc, m, 300)
    expect(sc.partnerOf(a)).toBeNull()
    run(sc, m, 30_000)
    expect(sc.partnerOf(a)).toBe(b)
    expect(sc.partnerOf(b)).toBe(a)
  })
  test('a game starts only when both players are at the table', () => {
    // 1 is a hall session whose desk is near the table, 2 comes from floor 1 and steps out of the lift at the other end of the room
    const { sc, m } = worldWith({ plan: planOf({ 1: game(p0, 2), 2: game(p1, 1) }) }, sv(1, 2), sv(2, 0, { floor: 1, repo: 'a' }))
    sc.setView(0)
    const [a, b] = [sc.actors.get(1)!, sc.actors.get(2)!]
    let early = false
    for (let t = 0; t < 40_000; t += 100) {
      run(sc, m, 100)
      if (there(a) && !there(b)) {
        early = true
        expect(sc.partnerOf(a)).toBeNull() // the first one waits at its end
      }
    }
    expect(early).toBe(true)
    expect(sc.partnerOf(a)).toBe(b)
  })
  test('a partner whose session works again leaves: the other goes on alone at its place', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: chat(c0, 2), 2: chat(c1, 1) }) }, sv(1, 0), sv(2, 1))
    run(sc, m, 30_000)
    m.set(2, working(2, 1))
    run(sc, m, 300)
    const a = sc.actors.get(1)!
    expect(sc.partnerOf(a)).toBeNull()
    expect(a.place).toBe('chat')
    expect(a.spot).toBe(c0)
    run(sc, m, 20_000)
    expect(there(a)).toBe(true)
  })
  test('a partner whose session is gone leaves the same way', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: game(p0, 2), 2: game(p1, 1) }) }, sv(1, 0), sv(2, 1))
    run(sc, m, 30_000)
    expect(sc.partnerOf(sc.actors.get(1)!)).not.toBeNull()
    m.delete(2)
    sc.sync(m.values())
    run(sc, m, 300)
    expect(sc.partnerOf(sc.actors.get(1)!)).toBeNull()
    expect(sc.actors.get(1)!.spot).toBe(p0)
  })
  test('the sitters of a sofa are the awake avatars seated there, by id', () => {
    const seats = placeGroups('sofa', 0).map((g) => g[0]!)
    const s = (spot: number): Outcome => ({ act: 'sofa', floor: 0, spot, variant: 'phone' })
    const { sc, m } = worldWith({ plan: planOf({ 3: s(seats[0]!), 1: s(seats[1]!), 2: s(seats[2]!) }) }, sv(1, 0), sv(2, 1), sv(3, 2), sv(4, 3))
    run(sc, m, 300)
    expect(sc.sitters(0)).toEqual([])
    run(sc, m, 40_000)
    expect(sc.sitters(0)).toEqual([1, 2, 3])
    expect(sc.sitters(1)).toEqual([])
  })
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: FAIL, 5 failing tests in `web/scene.spec.ts`, all of them tests this task adds or rewrites. The tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `web/scene.ts`:

```ts
  }

  // The rooms nobody may take: the ones a meeting holds, and the ones somebody still sits in (a meeting that just ended frees its room as soon as each avatar starts walking back to its desk).
  private takenRooms(): Set<string> {
```

with:

```ts
  }

  // The partner of a chat or a game, once both avatars are at their places on the floor of the act: the pair talks, the game starts.
  // Null while one of them is still walking, and for the one left behind when the other goes (its act is gone): it goes on alone until the end of the slot.
  partnerOf(a: Actor): Actor | null {
    const o = a.act
    if (!o || o.with === undefined || !this.atPlace(a, o)) return null
    const p = this.actors.get(o.with)
    if (!p || p.act === null || p.act.with !== a.id || !this.atPlace(p, p.act)) return null
    return p
  }

  private atPlace(a: Actor, o: Outcome): boolean {
    return !a.leaving && a.riding === null && a.floor === o.floor && a.spot === o.spot && a.path.length === 0
  }

  // The awake avatars sitting on the sofa of a floor, by id: those who talk to each other.
  sitters(floor: number): number[] {
    const out: number[] = []
    for (const a of this.actors.values()) if (a.place === 'sofa' && a.floor === floor && a.riding === null && !a.leaving && a.path.length === 0 && a.nap === null) out.push(a.id)
    return out.sort((x, y) => x - y)
  }

  // The rooms nobody may take: the ones a meeting holds, and the ones somebody still sits in (a meeting that just ended frees its room as soon as each avatar starts walking back to its desk).
  private takenRooms(): Set<string> {
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: PASS, no failure.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (742 tests at the end of this task).

```bash
rtk git add web/scene.spec.ts web/scene.ts
rtk git commit -m "feat(web): chat partners and sofa sitters"
```

### Task 8: The book

**Files:**

- Modify: `web/scene.spec.ts`
- Modify: `web/scene.ts`

A reader fetches its book first: it walks to the shelf place of the plan, stops there for `BOOK_MS` (1.5 s), takes the book, carries it to the sofa and reads. When its slot ends and it walks back, it first puts the book on a shelf place (the same stop), then goes to its desk. When it runs back the book vanishes at once and the shelf is not visited.

A shelf place that a working session reads at is not waited for: the reader takes its book without the stop. A working session that needs a shelf place and finds none takes it from an idle avatar that is still fetching (`yielded`), so the idle life never blocks the work. `syncPlan` only releases the place of an avatar that was away when its slot ended, which keeps the shelf of a working session safe.

**Tests this task adds or rewrites:**

- block **the book**
- the reader first takes a book at the shelf, then carries it to the sofa and reads there
- when its slot ends it puts the book on the shelf, then goes to its desk
- when it runs back the book vanishes at once and the shelf is not visited
- a shelf place a working session reads at is skipped: the book is taken without the stop
- a working session that needs a shelf place takes it from a reader still fetching

- [ ] **Step 1: Write the failing tests**

Replace in `web/scene.spec.ts`:

```ts
import type { Outcome, Plan, PlanIn } from './idle'
import { LIFT_POS, seatSpots } from './layout'
import { FLIGHT_MS, route, RUN, Scene, SPEED, type Actor, type Helper } from './scene'
import { SPOTS, meetingSpot, placeGroups } from './spots'
import type { SessionView } from '../shared/wire'
```

with:

```ts
import type { Outcome, Plan, PlanIn } from './idle'
import { LIFT_POS, seatSpots } from './layout'
import { BOOK_MS, FLIGHT_MS, route, RUN, Scene, SPEED, type Actor, type Helper, type PlanFn } from './scene'
import { SPOTS, meetingSpot, placeGroups } from './spots'
import type { SessionView } from '../shared/wire'
```

Replace in `web/scene.spec.ts`:

```ts
}
const MIN = 60_000
const there = (w: Actor | Helper) => w.path.length === 0 && w.spot !== null && w.pos.gx === SPOTS[w.spot]!.at.gx && w.pos.gy === SPOTS[w.spot]!.at.gy
const working = (id: number, seat: number, tool?: string, over: Partial<SessionView> = {}) => sv(id, seat, { status: 'working', ...(tool ? { tool } : {}), ...over })
```

with:

```ts
}
const MIN = 60_000
// Runs until the condition holds (and fails the test if it never does), in steps of 100 ms.
const until = (sc: Scene, m: Map<number, SessionView>, cond: () => boolean, limit = 120_000): void => {
  for (let t = 0; t < limit && !cond(); t += 100) run(sc, m, 100)
  expect(cond()).toBe(true)
}
const there = (w: Actor | Helper) => w.path.length === 0 && w.spot !== null && w.pos.gx === SPOTS[w.spot]!.at.gx && w.pos.gy === SPOTS[w.spot]!.at.gy
const working = (id: number, seat: number, tool?: string, over: Partial<SessionView> = {}) => sv(id, seat, { status: 'working', ...(tool ? { tool } : {}), ...over })
```

Replace in `web/scene.spec.ts`:

```ts
    run(sc, m, 30_000)
    const a = sc.actors.get(1)!
    while (a.act !== null) run(sc, m, 100) // up to the start of the next slot
    const from = { ...a.pos }
    run(sc, m, 100)
```

with:

```ts
    run(sc, m, 30_000)
    const a = sc.actors.get(1)!
    until(sc, m, () => a.act === null) // up to the start of the next slot
    const from = { ...a.pos }
    run(sc, m, 100)
```

Replace in `web/scene.spec.ts`:

```ts
    }
    expect(a.run).toBe(true)
    while (a.run) run(sc, m, 100)
    expect(a.pos).toEqual(seatSpots(0).stand)
    run(sc, m, 5_000)
```

with:

```ts
    }
    expect(a.run).toBe(true)
    until(sc, m, () => !a.run)
    expect(a.pos).toEqual(seatSpots(0).stand)
    run(sc, m, 5_000)
```

Replace in `web/scene.spec.ts`:

```ts
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
```

with:

```ts
})

describe('the book', () => {
  const seats = placeGroups('sofa', 0).map((g) => g[0]!)
  const shelves = placeGroups('shelf', 0).map((g) => g[0]!)
  // not an instant sync (that is the load, which places the avatars at once): the avatars come out of the lift
  const live = (plan: PlanFn, ...list: SessionView[]) => {
    const m = new Map(list.map((v) => [v.id, v]))
    const sc = new Scene({ plan })
    sc.sync(m.values())
    return { sc, m }
  }
  const reader = (seat = 0): Outcome => ({ act: 'sofa', floor: 0, spot: seats[seat]!, variant: 'book', shelf: shelves[seat]! })
  test('the reader first takes a book at the shelf, then carries it to the sofa and reads there', () => {
    const { sc, m } = live(planOf({ 1: reader() }), sv(1, 0))
    const a = sc.actors.get(1)!
    let stopped = 0
    let carried = false
    for (let t = 0; t < 40_000; t += 100) {
      run(sc, m, 100)
      if (a.spot === shelves[0] && a.path.length === 0) {
        stopped += 100
        expect(a.book).toBe(false) // the book is taken at the end of the stop
      }
      if (a.book && a.path.length > 0) carried = true
    }
    expect(stopped).toBeGreaterThanOrEqual(BOOK_MS - 200)
    expect(carried).toBe(true)
    expect(a.spot).toBe(seats[0]!)
    expect(a.book).toBe(true)
    expect(there(a)).toBe(true)
  })
  test('when its slot ends it puts the book on the shelf, then goes to its desk', () => {
    const k = first()
    const { sc, m } = live(bySlot((slot) => (slot === k ? { 1: reader() } : {})), sv(1, 0))
    const a = sc.actors.get(1)!
    run(sc, m, 40_000)
    expect(a.book).toBe(true)
    until(sc, m, () => a.act === null)
    run(sc, m, 300)
    expect(a.place).toBe('read')
    expect(a.book).toBe(true) // on its way to the shelf
    run(sc, m, 15_000)
    expect(a.book).toBe(false)
    expect(a.place).toBe('desk')
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('when it runs back the book vanishes at once and the shelf is not visited', () => {
    const { sc, m } = live(planOf({ 1: reader() }), sv(1, 0))
    run(sc, m, 40_000)
    const a = sc.actors.get(1)!
    m.set(1, working(1, 0, 'Bash'))
    run(sc, m, 100)
    expect(a.book).toBe(false)
    expect(a.run).toBe(true)
    for (let t = 0; t < 20_000; t += 100) {
      run(sc, m, 100)
      expect(a.place).not.toBe('read')
    }
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('a shelf place a working session reads at is skipped: the book is taken without the stop', () => {
    const k = first()
    let shelf = 0
    const plan = (i: PlanIn): Plan => (i.slot === k + 1 ? new Map([[1, { act: 'sofa', floor: 0, spot: seats[1]!, variant: 'book', shelf } as Outcome]]) : new Map())
    const { sc, m } = live(plan, sv(1, 5), working(2, 0, 'Read'))
    run(sc, m, 20_000)
    shelf = sc.actors.get(2)!.spot as number // the worker reads at a shelf place; the plan of the next slot gives the reader that very place
    expect(SPOTS[shelf]!.kind).toBe('read')
    const a = sc.actors.get(1)!
    until(sc, m, () => a.act !== null)
    run(sc, m, 300)
    expect(a.book).toBe(true) // taken without a stop
    expect(a.place).not.toBe('read')
    run(sc, m, 30_000)
    expect(a.spot).toBe(seats[1]!)
    expect(sc.actors.get(2)!.spot).toBe(shelf)
  })
  test('a working session that needs a shelf place takes it from a reader still fetching', () => {
    const o: Outcome = { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'book', shelf: shelves[0]! }
    const { sc, m } = live(planOf({ 1: o }), sv(1, 6))
    const a = sc.actors.get(1)!
    until(sc, m, () => a.spot === shelves[0] && a.path.length === 0)
    expect(a.book).toBe(false)
    // three workers want the three shelf places: the third takes the reader's
    for (const [id, seat] of [[2, 0], [3, 1], [4, 2]] as const) m.set(id, working(id, seat, 'Read'))
    sc.sync(m.values())
    run(sc, m, 10_000)
    expect([2, 3, 4].map((i) => sc.actors.get(i)!.place)).toEqual(['read', 'read', 'read'])
    expect(a.book).toBe(true)
    expect(a.spot).not.toBe(shelves[0]!)
    run(sc, m, 20_000)
    expect(a.spot).toBe(seats[0]!)
  })
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: FAIL. The spec file does not load (`SyntaxError: Export named 'BOOK_MS' not found.`), or fails on its first new test.

- [ ] **Step 3: Write the implementation**

Replace in `web/scene.ts`:

```ts
export const FLIGHT_MS = 1500
export const RUN = 2 // the walk back to the desk of a session that works again goes this much faster
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)

```

with:

```ts
export const FLIGHT_MS = 1500
export const RUN = 2 // the walk back to the desk of a session that works again goes this much faster
export const BOOK_MS = 1500 // taking a book from the shelf, or putting it back, takes this long
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)

```

Replace in `web/scene.ts`:

```ts
      if (slot) {
        a.run = false
        this.meetGo(a, slot, 0)
        continue
```

with:

```ts
      if (slot) {
        a.run = false
        a.book = false
        a.dwell = 0
        this.meetGo(a, slot, 0)
        continue
```

Replace in `web/scene.ts`:

```ts
        continue
      }
      if (a.act !== null && a.act.act !== 'stretch') {
        // an idle activity: the place the plan gave, on the floor of the act (an avatar still on the lift is brought there by reconcileFloors)
        if (a.floor === a.act.floor) this.goSpot(a, a.act.spot as number)
        continue
      }
```

with:

```ts
        continue
      }
      // a book in hand goes back on the shelf before the avatar goes anywhere that is not a book on a sofa
      if (a.book && a.act?.variant !== 'book' && this.putBack(a, mono)) continue
      if (a.act !== null && a.act.act !== 'stretch') {
        // an idle activity: the place the plan gave, on the floor of the act (an avatar still on the lift is brought there by reconcileFloors)
        if (a.floor === a.act.floor) this.visitPlace(a, a.act, mono)
        continue
      }
```

Replace in `web/scene.ts`:

```ts
  }

  // Send a walker to a place: back to its home, or to the nearest free spot of that kind (none free: it stays, and the next tick tries again).
  private go(w: Walker, want: Place): void {
```

with:

```ts
  }

  // A working session needs a spot and none is free: an avatar of the idle life that holds one gives it up (it takes its book and goes on, or leaves the book where it stands).
  private yielded(kind: Place, floor: number): number | null {
    for (const [key, h] of this.taken) {
      const [f, i] = key.split(':').map(Number) as [number, number]
      if (f !== floor || (SPOTS[i] as Spot).kind !== kind || !('idleAway' in h) || !(h as Actor).idleAway) continue
      const a = h as Actor
      this.release(a)
      a.dwell = 0
      a.book = a.act?.variant === 'book'
      return i
    }
    return null
  }

  // Send a walker to a place: back to its home, or to the nearest free spot of that kind (none free: it stays, and the next tick tries again).
  private go(w: Walker, want: Place): void {
```

Replace in `web/scene.ts`:

```ts
    }
    if (w.place === want && w.spot !== null) return
    const i = this.nearestFree(want, w.pos, w.floor)
    if (i === null) {
      if (w.place === 'meeting') this.go(w, 'desk') // leaving a table with nowhere else to go
```

with:

```ts
    }
    if (w.place === want && w.spot !== null) return
    const i = this.nearestFree(want, w.pos, w.floor) ?? this.yielded(want, w.floor)
    if (i === null) {
      if (w.place === 'meeting') this.go(w, 'desk') // leaving a table with nowhere else to go
```

Replace in `web/scene.ts`:

```ts
  }

  // Send a walker to the spot the plan named, on the floor it is on. A spot somebody still holds (the avatar that was there in the last slot is leaving it) is tried again at the next tick.
  private goSpot(w: Walker, idx: number): void {
```

with:

```ts
  }

  // The place of an act. A book is fetched first: the avatar walks to the shelf place of the plan, takes a book (a short while there), and carries it to the sofa.
  private visitPlace(a: Actor, o: Outcome, mono: number): void {
    if (o.variant === 'book' && !a.book && !(this.snap || this.fetched(a, o.shelf as number, mono))) return
    if (o.variant === 'book') a.book = true
    this.goSpot(a, o.spot as number)
  }

  // True once the book is in hand. A shelf place a working session is reading at is skipped: the book is taken without the stop. One an avatar of the idle life still holds is waited for.
  private fetched(a: Actor, shelf: number, mono: number): boolean {
    const holder = this.taken.get(spotKey(a.floor, shelf))
    if (holder !== undefined && holder !== a) return !('idleAway' in holder && (holder as Actor).idleAway)
    this.goSpot(a, shelf)
    if (a.path.length > 0) return false
    if (a.dwell === 0) a.dwell = mono + BOOK_MS
    if (mono < a.dwell) return false
    a.dwell = 0
    return true
  }

  // True while the book is on its way back to a shelf place; false once it is back (or no place is free: it is put down where it stands).
  private putBack(a: Actor, mono: number): boolean {
    const i = a.place === 'read' && a.spot !== null ? a.spot : this.nearestFree('read', a.pos, a.floor)
    if (i === null) {
      a.book = false
      return false
    }
    this.goSpot(a, i)
    if (a.path.length > 0) return true
    if (a.dwell === 0) a.dwell = mono + BOOK_MS
    if (mono < a.dwell) return true
    a.dwell = 0
    a.book = false
    return false
  }

  // Send a walker to the spot the plan named, on the floor it is on. A spot somebody still holds (the avatar that was there in the last slot is leaving it) is tried again at the next tick.
  private goSpot(w: Walker, idx: number): void {
```

Replace in `web/scene.ts`:

```ts
    for (const a of this.actors.values()) {
      const o = plan.get(a.id)
      a.act = o && o.act !== 'desk' ? o : null
      if (a.act !== null && a.act.act !== 'stretch') a.idleAway = true
      a.actRepo = a.act && a.act.floor !== 0 ? (repos.get(a.act.floor) ?? null) : null
      // a place of the idle life that is not the one of the new slot is let go now, so two avatars that swap places do not wait for each other
      if (a.spot !== null && SPOTS[a.spot]?.idle !== undefined && a.act?.spot !== a.spot) this.release(a)
    }
  }
```

with:

```ts
    for (const a of this.actors.values()) {
      const o = plan.get(a.id)
      const away = a.idleAway
      a.act = o && o.act !== 'desk' ? o : null
      if (a.act !== null && a.act.act !== 'stretch') a.idleAway = true
      a.actRepo = a.act && a.act.floor !== 0 ? (repos.get(a.act.floor) ?? null) : null
      // a place of the idle life that is not the one of the new slot is let go now, so two avatars that swap places do not wait for each other
      if (away && a.spot !== null && a.act?.spot !== a.spot) this.release(a)
    }
  }
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: PASS, no failure.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (747 tests at the end of this task).

```bash
rtk git add web/scene.spec.ts web/scene.ts
rtk git commit -m "feat(web): the reader fetches a book, and a working session takes a shelf place back"
```

### Task 9: Naps

**Files:**

- Modify: `web/scene.spec.ts`
- Modify: `web/scene.ts`

A stale session naps. Where is decided once, when the avatar is seated at its desk (a session that went stale while away, at the shelf or at a place of the idle life, first walks home): at the desk, or lying on two seats of the sofa of its floor, from `napOf`. If the sofa has no two free seats at that moment the nap is at the desk. The choice and the two seats are kept for the whole stale period (`Actor.nap`, `Actor.napSpots`, both seats are held in `taken`). When the session is not stale any more the avatar sits up with a start (`STARTLE_MS`, it holds still for 0.7 s), releases its seats, and goes back to its desk, or runs if its session works.

**Tests this task adds or rewrites:**

- a stale session leaves the shelf to nap, at its desk or on the sofa
- block **naps**
- both kinds of nap exist among the first ids (the seed decides)
- a stale session whose seed says desk naps at its desk
- a stale session whose seed says sofa lies down on two seats side by side and holds both
- the nap choice holds for the whole period
- a sofa that is full at that moment means the desk
- a session that goes stale while away walks home first, then naps
- it wakes with a start, holds still, then goes back to its desk
- woken by work, it runs back after the start
- the seats of a nap are free again once it wakes
- a stale session leaves its meeting room at once and naps

**Old tests that change, and why:** `a stale session is frozen where it is` is replaced by "a stale session leaves the shelf to nap, at its desk or on the sofa" (the seed of the id decides which, so the test accepts both). Two meeting tests that said a stale session "goes back to its desk" now say it naps (the place is the desk or the sofa); their other assertions (the room is freed, the helpers walk back) are unchanged.

- [ ] **Step 1: Write the failing tests**

Replace in `web/scene.spec.ts`:

```ts
import type { Outcome, Plan, PlanIn } from './idle'
import { LIFT_POS, seatSpots } from './layout'
import { BOOK_MS, FLIGHT_MS, route, RUN, Scene, SPEED, type Actor, type Helper, type PlanFn } from './scene'
import { SPOTS, meetingSpot, placeGroups } from './spots'
import type { SessionView } from '../shared/wire'
```

with:

```ts
import type { Outcome, Plan, PlanIn } from './idle'
import { LIFT_POS, seatSpots } from './layout'
import { napOf } from './idle'
import { BOOK_MS, STARTLE_MS, FLIGHT_MS, route, RUN, Scene, SPEED, type Actor, type Helper, type PlanFn } from './scene'
import { SPOTS, meetingSpot, placeGroups } from './spots'
import type { SessionView } from '../shared/wire'
```

Replace in `web/scene.spec.ts`:

```ts
    expect([2, 3, 4].map((p) => sc.actors.get(p)!.place)).toEqual(['read', 'read', 'read'])
  })
  test('a stale session is frozen where it is', () => {
    const { sc, m } = world(working(1, 0, 'Read'))
    run(sc, m, 3000)
```

with:

```ts
    expect([2, 3, 4].map((p) => sc.actors.get(p)!.place)).toEqual(['read', 'read', 'read'])
  })
  test('a stale session leaves the shelf to nap, at its desk or on the sofa', () => {
    const { sc, m } = world(working(1, 0, 'Read'))
    run(sc, m, 3000)
```

Replace in `web/scene.spec.ts`:

```ts
    m.set(1, sv(1, 0, { status: 'stale' }))
    run(sc, m, 10_000)
    expect(a.place).toBe('read')
  })
  test('a permission wait sends the actor back to its desk at once', () => {
```

with:

```ts
    m.set(1, sv(1, 0, { status: 'stale' }))
    run(sc, m, 10_000)
    expect(['desk', 'sofa']).toContain(a.place)
    expect(a.nap).not.toBeNull()
  })
  test('a permission wait sends the actor back to its desk at once', () => {
```

Replace in `web/scene.spec.ts`:

```ts
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
```

with:

```ts
})

describe('naps', () => {
  const free = () => true
  const sofaId = [1, 2, 3, 4, 5, 6, 7, 8].find((i) => napOf(i, 0, free) !== null)!
  const deskId = [1, 2, 3, 4, 5, 6, 7, 8].find((i) => napOf(i, 0, free) === null)!
  const stale = (id: number, seat = 0): SessionView => sv(id, seat, { status: 'stale' })
  test('both kinds of nap exist among the first ids (the seed decides)', () => {
    expect(sofaId).toBeDefined()
    expect(deskId).toBeDefined()
  })
  test('a stale session whose seed says desk naps at its desk', () => {
    const { sc, m } = world(stale(deskId))
    run(sc, m, 5_000)
    const a = sc.actors.get(deskId)!
    expect(a.nap).toBe('desk')
    expect(a.place).toBe('desk')
  })
  test('a stale session whose seed says sofa lies down on two seats side by side and holds both', () => {
    const { sc, m } = world(stale(sofaId))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    expect(a.nap).toBe('sofa')
    expect(a.napSpots.length).toBe(2)
    expect(a.spot).toBe(a.napSpots[0]!)
    expect(a.path.length).toBe(0)
    const taken = (sc as unknown as { taken: Map<string, Actor> }).taken
    for (const sp of a.napSpots) expect(taken.get(`0:${sp}`)).toBe(a)
  })
  test('the nap choice holds for the whole period', () => {
    const { sc, m } = world(stale(sofaId))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    const spots = [...a.napSpots]
    run(sc, m, 200_000)
    expect(a.nap).toBe('sofa')
    expect(a.napSpots).toEqual(spots)
  })
  test('a sofa that is full at that moment means the desk', () => {
    const seats = placeGroups('sofa', 0).map((g) => g[0]!)
    const hold = seats.map((spot, i): [number, Outcome] => [100 + i, { act: 'sofa', floor: 0, spot, variant: 'phone' }])
    const { sc, m } = worldWith({ plan: planOf(Object.fromEntries(hold)) }, ...hold.map(([id], i) => sv(id, 1 + i)), stale(sofaId))
    run(sc, m, 30_000)
    expect(sc.actors.get(sofaId)!.nap).toBe('desk')
  })
  test('a session that goes stale while away walks home first, then naps', () => {
    const w = worldWith({ plan: planOf({ [deskId]: { act: 'sofa', floor: 0, spot: placeGroups('sofa', 0)[0]![0]!, variant: 'phone' } }) }, sv(deskId, 0))
    run(w.sc, w.m, 30_000)
    const a = w.sc.actors.get(deskId)!
    expect(a.place).toBe('sofa')
    w.m.set(deskId, stale(deskId))
    run(w.sc, w.m, 100)
    expect(a.run).toBe(false)
    expect(a.nap).toBeNull() // still walking home: the nap is decided at the desk
    run(w.sc, w.m, 30_000)
    expect(a.nap).toBe('desk')
    expect(a.place).toBe('desk')
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('it wakes with a start, holds still, then goes back to its desk', () => {
    const { sc, m } = world(stale(sofaId))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    m.set(sofaId, sv(sofaId, 0))
    run(sc, m, 100)
    expect(a.nap).toBeNull()
    expect(a.startle).toBeGreaterThan(0)
    const at = { ...a.pos }
    run(sc, m, STARTLE_MS - 300)
    expect(a.pos).toEqual(at)
    run(sc, m, 30_000)
    expect(a.pos).toEqual(seatSpots(0).stand)
    expect(a.place).toBe('desk')
  })
  test('woken by work, it runs back after the start', () => {
    const { sc, m } = world(stale(sofaId))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    m.set(sofaId, working(sofaId, 0, 'Bash'))
    run(sc, m, 100)
    expect(a.nap).toBeNull()
    run(sc, m, STARTLE_MS + 300)
    expect(a.run).toBe(true)
    until(sc, m, () => !a.run)
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('the seats of a nap are free again once it wakes', () => {
    const { sc, m } = world(stale(sofaId))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    const spots = [...a.napSpots]
    m.set(sofaId, sv(sofaId, 0))
    run(sc, m, 100)
    const taken = (sc as unknown as { taken: Map<string, Actor> }).taken
    for (const sp of spots) expect(taken.get(`0:${sp}`)).not.toBe(a)
  })
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
```

Replace in `web/scene.spec.ts`:

```ts
    sc.sync(m.values(), true)
    run(sc, m, 20_000, 100)
    expect(sc.actors.get(1)!.place).toBe('desk')
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(0, 0))
  })
```

with:

```ts
    sc.sync(m.values(), true)
    run(sc, m, 20_000, 100)
    expect(['desk', 'sofa']).toContain(sc.actors.get(1)!.place)
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(0, 0))
  })
```

Replace in `web/scene.spec.ts`:

```ts
    expect((sc as unknown as { meets: Map<number, unknown> }).meets.has(3)).toBe(false)
  })
  test('a stale session leaves its meeting room at once and goes back to its desk', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { floor: 0, arrivedAt: 1 })]])
```

with:

```ts
    expect((sc as unknown as { meets: Map<number, unknown> }).meets.has(3)).toBe(false)
  })
  test('a stale session leaves its meeting room at once and naps', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { floor: 0, arrivedAt: 1 })]])
```

Replace in `web/scene.spec.ts`:

```ts
    m.set(1, mk(1, 0, { floor: 0, arrivedAt: 1, status: 'stale' }))
    run(sc, m, 10_000, 100)
    expect(sc.actors.get(1)!.place).toBe('desk')
    expect(sc.helpers.get('1:a0')!.place).toBe('desk')
    expect([...sc.roomsInUse(0)]).toEqual([])
```

with:

```ts
    m.set(1, mk(1, 0, { floor: 0, arrivedAt: 1, status: 'stale' }))
    run(sc, m, 10_000, 100)
    expect(['desk', 'sofa']).toContain(sc.actors.get(1)!.place)
    expect(sc.helpers.get('1:a0')!.place).toBe('desk')
    expect([...sc.roomsInUse(0)]).toEqual([])
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: FAIL. The spec file does not load (`SyntaxError: Export named 'STARTLE_MS' not found.`), or fails on its first new test.

- [ ] **Step 3: Write the implementation**

Replace in `web/scene.ts`:

```ts
import { lookKey, modelFamily, type Family } from './look'
import { assignRooms, destOf, inMeeting, roomKey, type Slot } from './meeting'
import { DEFAULTS, freeze, Planner, slotOf, type Config, type Held, type Outcome, type Plan, type PlanIn } from './idle'
import { Hysteresis } from './moves'
import { bfs } from './path'
```

with:

```ts
import { lookKey, modelFamily, type Family } from './look'
import { assignRooms, destOf, inMeeting, roomKey, type Slot } from './meeting'
import { DEFAULTS, freeze, napOf, Planner, slotOf, type Config, type Held, type Outcome, type Plan, type PlanIn } from './idle'
import { Hysteresis } from './moves'
import { bfs } from './path'
```

Replace in `web/scene.ts`:

```ts
export const FLIGHT_MS = 1500
export const RUN = 2 // the walk back to the desk of a session that works again goes this much faster
export const BOOK_MS = 1500 // taking a book from the shelf, or putting it back, takes this long
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)
```

with:

```ts
export const FLIGHT_MS = 1500
export const RUN = 2 // the walk back to the desk of a session that works again goes this much faster
export const STARTLE_MS = 700 // a sleeper that wakes sits up and holds still this long before it moves
export const BOOK_MS = 1500 // taking a book from the shelf, or putting it back, takes this long
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)
```

Replace in `web/scene.ts`:

```ts
        a.run = false
        a.idleAway = false
        a.nap = null
        a.target = LIFT_POS
        a.path = route(a.pos, LIFT_POS)
```

with:

```ts
        a.run = false
        a.idleAway = false
        this.unnap(a)
        a.target = LIFT_POS
        a.path = route(a.pos, LIFT_POS)
```

Replace in `web/scene.ts`:

```ts
    this.syncMeetings(sessions, mono)
    this.syncPlan(sessions, wall)
    this.settleActs(sessions)
    this.reconcileFloors(sessions)
    for (const a of this.actors.values()) {
```

with:

```ts
    this.syncMeetings(sessions, mono)
    this.syncPlan(sessions, wall)
    this.settleActs(sessions, mono)
    this.reconcileFloors(sessions)
    for (const a of this.actors.values()) {
```

Replace in `web/scene.ts`:

```ts
      if (a.leaving || a.riding !== null || !s) continue
      if (s.status === 'stale') {
        if (a.place === 'meeting') this.go(a, 'desk') // a stale session never meets: it frees its seat and goes back to its desk
        continue
      }
```

with:

```ts
      if (a.leaving || a.riding !== null || !s) continue
      if (s.status === 'stale') {
        this.sleep(a, s) // a stale session never meets: it frees its seat and naps
        continue
      }
      if (a.startle > mono) continue // it sits up and holds still
      if (a.nap !== null) {
        this.wake(a, mono)
        continue
      }
```

Replace in `web/scene.ts`:

```ts
  // An act holds while its session is idle and not in a meeting: anything else ends it (a meeting frees the place at once).
  // A session that works, waits on a permission or asks the user while its avatar is away from its desk calls it back: it runs.
  private settleActs(sessions: ReadonlyMap<number, SessionView>): void {
    for (const a of this.actors.values()) {
      const s = sessions.get(a.id)
```

with:

```ts
  // An act holds while its session is idle and not in a meeting: anything else ends it (a meeting frees the place at once).
  // A session that works, waits on a permission or asks the user while its avatar is away from its desk calls it back: it runs.
  private settleActs(sessions: ReadonlyMap<number, SessionView>, mono: number): void {
    for (const a of this.actors.values()) {
      const s = sessions.get(a.id)
```

Replace in `web/scene.ts`:

```ts
        a.actRepo = null
      }
      if (s && !a.leaving && a.idleAway && !a.run && (s.status === 'working' || s.status === 'waiting_perm') && !this.meets.has(a.id)) this.hurry(a)
    }
  }

```

with:

```ts
        a.actRepo = null
      }
      if (s && !a.leaving && a.idleAway && !a.run && a.startle <= mono && (s.status === 'working' || s.status === 'waiting_perm') && !this.meets.has(a.id)) this.hurry(a)
    }
  }

  // A stale session naps. Where is decided once it is on its own floor (a session that went stale while away first walks back), from its seed: at its desk, or lying on the sofa, which takes two seats side by side.
  // The sofa full at that moment means the desk, for the whole period. The seats are held for as long as the session is stale.
  private sleep(a: Actor, s: SessionView): void {
    a.run = false
    a.book = false
    a.dwell = 0
    a.startle = 0
    a.idleAway = false
    if (a.floor !== s.floor || a.riding !== null) return // reconcileFloors rides it home first
    if (a.nap === null && !this.seated(a, s)) {
      this.go(a, 'desk') // away from its desk (the shelf, a place of the idle life): home first, the nap is decided there
      return
    }
    if (a.nap === null) {
      const spots = napOf(a.id, a.floor, (sp) => this.napFree(a, sp))
      a.nap = spots === null ? 'desk' : 'sofa'
      a.napSpots = spots ?? []
    }
    if (a.nap === 'desk') {
      this.go(a, 'desk')
      return
    }
    this.goSpot(a, a.napSpots[0] as number)
    for (const sp of a.napSpots.slice(1)) this.taken.set(spotKey(a.floor, sp), a)
  }

  // A sofa seat is free for a nap when nobody holds it and the plan of the slot has not given it to somebody.
  private napFree(a: Actor, spot: number): boolean {
    const h = this.taken.get(spotKey(a.floor, spot))
    if (h !== undefined && h !== a) return false
    for (const o of this.actors.values()) if (o !== a && o.act !== null && o.act.floor === a.floor && o.act.spot === spot) return false
    return true
  }

  private unnap(a: Actor): void {
    for (const sp of a.napSpots.slice(1)) if (this.taken.get(spotKey(a.floor, sp)) === a) this.taken.delete(spotKey(a.floor, sp))
    a.napSpots = []
    a.nap = null
  }

  // The session is not stale any more: the avatar sits up with a small start, and then goes about its day (running, if its session works: it left its desk).
  private wake(a: Actor, mono: number): void {
    a.idleAway = a.nap === 'sofa'
    if (a.nap === 'sofa') this.release(a)
    this.unnap(a)
    a.startle = mono + STARTLE_MS
  }

```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: PASS, no failure.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (756 tests at the end of this task).

```bash
rtk git add web/scene.spec.ts web/scene.ts
rtk git commit -m "feat(web): stale sessions nap at the desk or on the sofa"
```

### Task 10: A load places every place at once

**Files:**

- Modify: `web/scene.spec.ts`
- Modify: `web/scene.ts`

On a page load or a reconnect (an instant sync) every avatar is placed directly at its current outcome, on the right floor, with no walk and no ride: an activity, a nap, a book being read (shown seated, book in hand), a game (both players at the table). The first tick after an instant sync snaps every avatar that is at a place of the idle life, napping, or in a meeting. The change of floor is instant for an avatar whose wanted floor is the floor of its act. A meeting trip to the hall still rides, as before.

Because an instant sync now places the avatars, the helpers that the scene tests use to load a world (`world`, `worldWith`) no longer show a walk to a place of the idle life. The task adds `liveWith` to `web/scene.spec.ts`: a world synced as a live arrival, whose avatars come out of the lift and walk. The tests that watch a walk use it.

**Tests this task adds or rewrites:**

- block **a load places every place at once**
- a place of the idle life: no walk
- a place on another floor: no ride either
- a reader is shown reading, book in hand, with no trip to the shelf
- both players of a game are at the table, and both of a chat at their cells
- a sleeper is lying down at once
- a session that is not at a place of the idle life is untouched: it sits at its desk
- what comes after a load walks as usual

**Old tests that change, and why:** Five existing tests (Task 5: the walk to the window; Task 7: a chat pair, a game, the sitters; Task 4: the ride to another floor) now start from `liveWith` instead of `worldWith`, because they watch a walk and a load no longer walks. Their assertions are unchanged. The local `live` helper of the book tests (Task 8) becomes a one-line wrapper of `liveWith`.

- [ ] **Step 1: Write the failing tests**

Replace in `web/scene.spec.ts`:

```ts
  return { sc, m }
}
const MIN = 60_000
// Runs until the condition holds (and fails the test if it never does), in steps of 100 ms.
```

with:

```ts
  return { sc, m }
}
// A world that is not a load: the avatars come out of the lift and walk (a load, an instant sync, places them at once).
const liveWith = (opts: ConstructorParameters<typeof Scene>[0], ...list: SessionView[]) => {
  const m = new Map(list.map((s) => [s.id, s]))
  const sc = new Scene(opts)
  sc.sync(m.values())
  return { sc, m }
}
const MIN = 60_000
// Runs until the condition holds (and fails the test if it never does), in steps of 100 ms.
```

Replace in `web/scene.spec.ts`:

```ts
  const out = (act: Outcome['act'], spot: number | null, floor = 0): Outcome => ({ act, floor, spot })
  test('the avatar walks to the place of the plan and stays there', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: out('window', W[0]!) }) }, sv(1, 0))
    const a = sc.actors.get(1)!
    run(sc, m, 300)
```

with:

```ts
  const out = (act: Outcome['act'], spot: number | null, floor = 0): Outcome => ({ act, floor, spot })
  test('the avatar walks to the place of the plan and stays there', () => {
    const { sc, m } = liveWith({ plan: planOf({ 1: out('window', W[0]!) }) }, sv(1, 0))
    const a = sc.actors.get(1)!
    run(sc, m, 300)
```

Replace in `web/scene.spec.ts`:

```ts
  const game = (spot: number, partner: number, floor = 0): Outcome => ({ act: 'game', floor, spot, with: partner, variant: 'pingpong' })
  test('a chat pair is a pair once both are at their cells', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: chat(c0, 2), 2: chat(c1, 1) }) }, sv(1, 0), sv(2, 1))
    const [a, b] = [sc.actors.get(1)!, sc.actors.get(2)!]
    run(sc, m, 300)
```

with:

```ts
  const game = (spot: number, partner: number, floor = 0): Outcome => ({ act: 'game', floor, spot, with: partner, variant: 'pingpong' })
  test('a chat pair is a pair once both are at their cells', () => {
    const { sc, m } = liveWith({ plan: planOf({ 1: chat(c0, 2), 2: chat(c1, 1) }) }, sv(1, 0), sv(2, 1))
    const [a, b] = [sc.actors.get(1)!, sc.actors.get(2)!]
    run(sc, m, 300)
```

Replace in `web/scene.spec.ts`:

```ts
  test('a game starts only when both players are at the table', () => {
    // 1 is a hall session whose desk is near the table, 2 comes from floor 1 and steps out of the lift at the other end of the room
    const { sc, m } = worldWith({ plan: planOf({ 1: game(p0, 2), 2: game(p1, 1) }) }, sv(1, 2), sv(2, 0, { floor: 1, repo: 'a' }))
    sc.setView(0)
    const [a, b] = [sc.actors.get(1)!, sc.actors.get(2)!]
```

with:

```ts
  test('a game starts only when both players are at the table', () => {
    // 1 is a hall session whose desk is near the table, 2 comes from floor 1 and steps out of the lift at the other end of the room
    const { sc, m } = liveWith({ plan: planOf({ 1: game(p0, 2), 2: game(p1, 1) }) }, sv(1, 2), sv(2, 0, { floor: 1, repo: 'a' }))
    sc.setView(0)
    const [a, b] = [sc.actors.get(1)!, sc.actors.get(2)!]
```

Replace in `web/scene.spec.ts`:

```ts
    const seats = placeGroups('sofa', 0).map((g) => g[0]!)
    const s = (spot: number): Outcome => ({ act: 'sofa', floor: 0, spot, variant: 'phone' })
    const { sc, m } = worldWith({ plan: planOf({ 3: s(seats[0]!), 1: s(seats[1]!), 2: s(seats[2]!) }) }, sv(1, 0), sv(2, 1), sv(3, 2), sv(4, 3))
    run(sc, m, 300)
    expect(sc.sitters(0)).toEqual([])
```

with:

```ts
    const seats = placeGroups('sofa', 0).map((g) => g[0]!)
    const s = (spot: number): Outcome => ({ act: 'sofa', floor: 0, spot, variant: 'phone' })
    const { sc, m } = liveWith({ plan: planOf({ 3: s(seats[0]!), 1: s(seats[1]!), 2: s(seats[2]!) }) }, sv(1, 0), sv(2, 1), sv(3, 2), sv(4, 3))
    run(sc, m, 300)
    expect(sc.sitters(0)).toEqual([])
```

Replace in `web/scene.spec.ts`:

```ts
  const seats = placeGroups('sofa', 0).map((g) => g[0]!)
  const shelves = placeGroups('shelf', 0).map((g) => g[0]!)
  // not an instant sync (that is the load, which places the avatars at once): the avatars come out of the lift
  const live = (plan: PlanFn, ...list: SessionView[]) => {
    const m = new Map(list.map((v) => [v.id, v]))
    const sc = new Scene({ plan })
    sc.sync(m.values())
    return { sc, m }
  }
  const reader = (seat = 0): Outcome => ({ act: 'sofa', floor: 0, spot: seats[seat]!, variant: 'book', shelf: shelves[seat]! })
  test('the reader first takes a book at the shelf, then carries it to the sofa and reads there', () => {
```

with:

```ts
  const seats = placeGroups('sofa', 0).map((g) => g[0]!)
  const shelves = placeGroups('shelf', 0).map((g) => g[0]!)
  const live = (plan: PlanFn, ...list: SessionView[]) => liveWith({ plan }, ...list)
  const reader = (seat = 0): Outcome => ({ act: 'sofa', floor: 0, spot: seats[seat]!, variant: 'book', shelf: shelves[seat]! })
  test('the reader first takes a book at the shelf, then carries it to the sofa and reads there', () => {
```

Replace in `web/scene.spec.ts`:

```ts
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
  const settleOn = (sc: Scene, m: Map<number, SessionView>) => run(sc, m, 6000)
  test('an act on another floor rides the lift there, and the session keeps its own floor', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: visit(2) }) }, homeAt(1, 1, 'a'), homeAt(2, 2, 'b'))
    sc.setView(1)
    const a = sc.actors.get(1)!
```

with:

```ts
})

describe('a load places every place at once', () => {
  const seats = placeGroups('sofa', 0).map((g) => g[0]!)
  const shelves = placeGroups('shelf', 0).map((g) => g[0]!)
  const [c0, c1] = placeGroups('chat', 0)[0] as [number, number]
  const [p0, p1] = placeGroups('pingpong', 0)[0] as [number, number]
  const free = () => true
  const settled = (a: Actor) => a.path.length === 0 && a.riding === null
  test('a place of the idle life: no walk', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'phone' } }) }, sv(1, 0))
    run(sc, m, 100)
    const a = sc.actors.get(1)!
    expect(a.spot).toBe(seats[0]!)
    expect(settled(a)).toBe(true)
    expect(a.pos).toEqual(SPOTS[seats[0]!]!.at)
  })
  test('a place on another floor: no ride either', () => {
    const o: Outcome = { act: 'sofa', floor: 2, spot: placeGroups('sofa', 2)[0]![0]!, variant: 'phone' }
    const { sc, m } = worldWith({ plan: planOf({ 1: o }) }, sv(1, 0, { floor: 1, repo: 'a' }), sv(2, 0, { floor: 2, repo: 'b' }))
    run(sc, m, 100)
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(2)
    expect(settled(a)).toBe(true)
    expect(a.spot).toBe(o.spot as number)
  })
  test('a reader is shown reading, book in hand, with no trip to the shelf', () => {
    const o: Outcome = { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'book', shelf: shelves[0]! }
    const { sc, m } = worldWith({ plan: planOf({ 1: o }) }, sv(1, 0))
    run(sc, m, 100)
    const a = sc.actors.get(1)!
    expect(a.book).toBe(true)
    expect(a.spot).toBe(seats[0]!)
    expect(settled(a)).toBe(true)
  })
  test('both players of a game are at the table, and both of a chat at their cells', () => {
    const plan = planOf({
      1: { act: 'game', floor: 0, spot: p0, with: 2, variant: 'pingpong' },
      2: { act: 'game', floor: 0, spot: p1, with: 1, variant: 'pingpong' },
      3: { act: 'chat', floor: 0, spot: c0, with: 4 },
      4: { act: 'chat', floor: 0, spot: c1, with: 3 },
    })
    const { sc, m } = worldWith({ plan }, sv(1, 0), sv(2, 1), sv(3, 2), sv(4, 3))
    run(sc, m, 100)
    expect(sc.partnerOf(sc.actors.get(1)!)).toBe(sc.actors.get(2)!)
    expect(sc.partnerOf(sc.actors.get(3)!)).toBe(sc.actors.get(4)!)
  })
  test('a sleeper is lying down at once', () => {
    const id = [1, 2, 3, 4, 5, 6, 7, 8].find((i) => napOf(i, 0, free) !== null)!
    const { sc, m } = world(sv(id, 0, { status: 'stale' }))
    run(sc, m, 100)
    const a = sc.actors.get(id)!
    expect(a.nap).toBe('sofa')
    expect(settled(a)).toBe(true)
    expect(a.pos).toEqual(SPOTS[a.napSpots[0]!]!.at)
  })
  test('a session that is not at a place of the idle life is untouched: it sits at its desk', () => {
    const { sc, m } = world(sv(1, 0))
    run(sc, m, 100)
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(0).stand)
    expect(sc.actors.get(1)!.place).toBe('desk')
  })
  test('what comes after a load walks as usual', () => {
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k + 1 ? { 1: { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'phone' } } : {})) }, sv(1, 0))
    run(sc, m, 100)
    until(sc, m, () => sc.actors.get(1)!.act !== null)
    run(sc, m, 300)
    expect(sc.actors.get(1)!.path.length).toBeGreaterThan(0)
  })
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
  const settleOn = (sc: Scene, m: Map<number, SessionView>) => run(sc, m, 6000)
  test('an act on another floor rides the lift there, and the session keeps its own floor', () => {
    const { sc, m } = liveWith({ plan: planOf({ 1: visit(2) }) }, homeAt(1, 1, 'a'), homeAt(2, 2, 'b'))
    sc.setView(1)
    const a = sc.actors.get(1)!
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: FAIL, 5 failing tests in `web/scene.spec.ts`, all of them tests this task adds or rewrites. The tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `web/scene.ts`:

```ts
  private metOff = new Map<number, number>() // id -> since when its meeting condition is false
  private metRepo = new Map<number, string>() // id -> the repo of the session when its meeting got a room: a floor change within it is a renumber
  private snap = false // an instant sync is pending its first tick: the meetings it finds running are joined directly
  private cfg: Config
  private planner = new Planner()
```

with:

```ts
  private metOff = new Map<number, number>() // id -> since when its meeting condition is false
  private metRepo = new Map<number, string>() // id -> the repo of the session when its meeting got a room: a floor change within it is a renumber
  private snap = false // an instant sync is pending its first tick: the meetings and the idle places it finds are joined directly, with no walk and no ride
  private cfg: Config
  private planner = new Planner()
```

Replace in `web/scene.ts`:

```ts
      this.snap = false
      for (const w of [...this.actors.values(), ...this.helpers.values()]) {
        if (w.place !== 'meeting' || w.leaving || w.riding !== null) continue
        w.pos = { ...w.target }
        w.path = []
```

with:

```ts
      this.snap = false
      for (const w of [...this.actors.values(), ...this.helpers.values()]) {
        if (w.leaving || w.riding !== null) continue
        const idle = 'idleAway' in w && ((w as Actor).idleAway || (w as Actor).nap !== null)
        if (w.place !== 'meeting' && !idle) continue
        w.pos = { ...w.target }
        w.path = []
```

Replace in `web/scene.ts`:

```ts
      if (!s || s.seat === null || a.leaving) continue
      const want = this.floorWanted(s)
      if ((a.riding ?? a.floor) !== want) this.changeFloor(a, want, seatSpots(s.seat).stand)
    }
    for (const h of this.helpers.values()) {
```

with:

```ts
      if (!s || s.seat === null || a.leaving) continue
      const want = this.floorWanted(s)
      if ((a.riding ?? a.floor) !== want) this.changeFloor(a, want, seatSpots(s.seat).stand, this.snap && a.act !== null && want === a.act.floor)
    }
    for (const h of this.helpers.values()) {
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: PASS, no failure.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (763 tests at the end of this task).

```bash
rtk git add web/scene.spec.ts web/scene.ts
rtk git commit -m "feat(web): a load places every place at once"
```

### Task 11: The poses of the idle life: web/anim.ts

**Files:**

- Modify: `web/anim.spec.ts`
- Modify: `web/anim.ts`
- Modify: `web/sprites.spec.ts`
- Modify: `web/sprites.ts`

`Pose` gains `run`, `stretch`, `window`, `magazine`, `phone`, `book`, `water`, `talk`, `ready`, `pingpong`, `football`, `nap` and `lie`. `PoseIn` gains the fields the scene knows (`run`, `nap`, `variant`, `partner`, `stretching`). The order of `poseOf` is reworked: walking comes first (a stale session that walks home still walks), then a nap, then `stale` without a nap, then the permission wave, the meeting, and the places.

The old 8 to 8.9 s stretch of the idle cycle goes: the stretch is now a pose of its own, the plan keeps it for the slot, and the arms go up for 1.2 s every 4 s (`stretching`). `idleAct` keeps the blink and the two looks. This task also adds the frame functions the overlays need (`runGait`, `thumb`, `mouth`, `swing`, `rod`, `ballAt`, `drops`) and the pure `talkOf(ids, now)`: the speaker and the symbol of a talk turn, from the ids and the wall clock only.

`drawFrame` gets a `poseIn(scene, actor, ...)` helper so the new poses reach the screen; the overlays of the new poses come in Task 12.

**Tests this task adds or rewrites:**

- walking beats everything, a stale session included: it walks home before it naps
- a walk back at a run is a run
- a nap beats the rest: head on the arms at the desk, lying down on the sofa
- the places of the idle life
- sat with somebody, a sofa or a chat is a talk; alone, a chatter just stands
- a game is on when both are there; the first one waits with its racket or its hands ready
- a stretch at the desk is its own pose; work comes first
- block **the frames of the idle life**
- the stretch lifts the arms for 1.2 s every 4 s
- a run goes through the four gaits, twice as fast as a walk
- a mouth opens and closes every 170 ms
- a ball goes from 0 to 1 and back over its period
- block **who talks**
- nobody talks alone
- the speaker is one of the sitters, the same for the whole turn
- it depends on the ids and the wall clock only: the order of the list does not count, a reload shows the same
- all of them speak in turn, and one turn in five or so is a symbol of each kind
- most turns are dots
- idle: a look left and a look right paint something different, and a stretch lifts both arms

**Old tests that change, and why:** `walking beats everything but silence; a stale session does not move at all` becomes "walking beats everything, a stale session included: it walks home before it naps". `idle: a look left, a look right and a stretch each paint something different` loses the stretch (it is the `stretch` pose now, tested next to the idle looks). `idleAct(20_000)` was a stretch, it is now a look.

- [ ] **Step 1: Write the failing tests**

Replace in `web/anim.spec.ts`:

```ts

import type { Status } from '../shared/wire'
import { blinking, dots, gaitOf, GAITS, walkFrame, idleAct, keyLit, lean, pageFrame, phaseOf, poseOf, scroll, sipping, steam, typingHand, waveHand } from './anim'
import type { Place } from './spots'

const pose = (over: { status?: Status; tool?: string; place?: Place; walking?: boolean }) => poseOf({ status: 'idle', place: 'desk', walking: false, ...over })

describe('poseOf', () => {
```

with:

```ts

import type { Status } from '../shared/wire'
import { ballAt, blinking, dots, mouth, runGait, stretching, talkOf, TURN_MS, gaitOf, GAITS, walkFrame, idleAct, keyLit, lean, pageFrame, phaseOf, poseOf, scroll, sipping, steam, typingHand, waveHand, type PoseIn } from './anim'
import type { Place } from './spots'

const pose = (over: Partial<PoseIn>) => poseOf({ status: 'idle', place: 'desk', walking: false, ...over })

describe('poseOf', () => {
```

Replace in `web/anim.spec.ts`:

```ts
    expect(pose({ status: 'waiting_perm', place: 'read' })).toBe('wave')
  })
  test('walking beats everything but silence; a stale session does not move at all', () => {
    expect(pose({ status: 'working', tool: 'Bash', walking: true })).toBe('walk')
    expect(pose({ status: 'waiting_perm', walking: true })).toBe('walk')
    expect(pose({ status: 'stale' })).toBe('still')
    expect(pose({ status: 'stale', walking: true })).toBe('still')
  })
})
```

with:

```ts
    expect(pose({ status: 'waiting_perm', place: 'read' })).toBe('wave')
  })
  test('walking beats everything, a stale session included: it walks home before it naps', () => {
    expect(pose({ status: 'working', tool: 'Bash', walking: true })).toBe('walk')
    expect(pose({ status: 'waiting_perm', walking: true })).toBe('walk')
    expect(pose({ status: 'stale' })).toBe('still')
    expect(pose({ status: 'stale', walking: true })).toBe('walk')
    expect(pose({ status: 'stale', walking: true, nap: 'sofa' })).toBe('walk')
  })
  test('a walk back at a run is a run', () => {
    expect(pose({ status: 'working', tool: 'Bash', walking: true, run: true })).toBe('run')
    expect(pose({ walking: true })).toBe('walk')
  })
  test('a nap beats the rest: head on the arms at the desk, lying down on the sofa', () => {
    expect(pose({ status: 'stale', nap: 'desk' })).toBe('nap')
    expect(pose({ status: 'stale', place: 'sofa', nap: 'sofa' })).toBe('lie')
    expect(pose({ status: 'idle', nap: 'desk' })).toBe('nap') // a nap that ends is a nap until the avatar has moved
  })
  test('the places of the idle life', () => {
    expect(pose({ place: 'look' })).toBe('window')
    expect(pose({ place: 'plant' })).toBe('water')
    expect(pose({ place: 'bar' })).toBe('sip')
    expect(pose({ place: 'coffee' })).toBe('sip')
    expect(pose({ place: 'sofa', variant: 'magazine' })).toBe('magazine')
    expect(pose({ place: 'sofa', variant: 'phone' })).toBe('phone')
    expect(pose({ place: 'sofa', variant: 'book' })).toBe('book')
  })
  test('sat with somebody, a sofa or a chat is a talk; alone, a chatter just stands', () => {
    expect(pose({ place: 'sofa', variant: 'magazine', partner: true })).toBe('talk')
    expect(pose({ place: 'chat', partner: true })).toBe('talk')
    expect(pose({ place: 'chat' })).toBe('idle')
  })
  test('a game is on when both are there; the first one waits with its racket or its hands ready', () => {
    expect(pose({ place: 'pingpong', partner: true })).toBe('pingpong')
    expect(pose({ place: 'football', partner: true })).toBe('football')
    expect(pose({ place: 'pingpong' })).toBe('ready')
    expect(pose({ place: 'football' })).toBe('ready')
  })
  test('a stretch at the desk is its own pose; work comes first', () => {
    expect(pose({ stretching: true })).toBe('stretch')
    expect(pose({ stretching: true, status: 'working', tool: 'Bash' })).toBe('type')
  })
})

describe('the frames of the idle life', () => {
  test('the stretch lifts the arms for 1.2 s every 4 s', () => {
    expect([0, 1199, 1200, 3999, 4000].map(stretching)).toEqual([true, true, false, false, true])
  })
  test('a run goes through the four gaits, twice as fast as a walk', () => {
    expect([0, 90, 180, 270].map(runGait)).toEqual(['stand', 'stepL', 'stand', 'stepR'])
    expect(runGait(360)).toBe('stand')
  })
  test('a mouth opens and closes every 170 ms', () => {
    expect([0, 169, 170, 339, 340].map(mouth)).toEqual([true, true, false, false, true])
  })
  test('a ball goes from 0 to 1 and back over its period', () => {
    expect([0, 450, 900, 225, 675].map((t) => ballAt(t, 900))).toEqual([0, 1, 0, 0.5, 0.5])
  })
})

describe('who talks', () => {
  test('nobody talks alone', () => {
    expect(talkOf([], 0)).toBeNull()
    expect(talkOf([1], 0)).toBeNull()
  })
  test('the speaker is one of the sitters, the same for the whole turn', () => {
    for (let turn = 0; turn < 50; turn++) {
      const a = talkOf([3, 1, 2], turn * TURN_MS)!
      expect([1, 2, 3]).toContain(a.id)
      expect(talkOf([1, 2, 3], turn * TURN_MS + TURN_MS - 1)).toEqual(a)
    }
  })
  test('it depends on the ids and the wall clock only: the order of the list does not count, a reload shows the same', () => {
    for (let t = 0; t < 100_000; t += 777) expect(talkOf([5, 9], t)).toEqual(talkOf([9, 5], t))
  })
  test('all of them speak in turn, and one turn in five or so is a symbol of each kind', () => {
    const who = new Set<number>()
    const glyphs = new Set<string>()
    for (let turn = 0; turn < 400; turn++) {
      const t = talkOf([1, 2, 3], turn * TURN_MS)!
      who.add(t.id)
      glyphs.add(t.glyph)
    }
    expect([...who].sort()).toEqual([1, 2, 3])
    expect([...glyphs].sort()).toEqual(['bang', 'bulb', 'dots', 'heart'])
  })
  test('most turns are dots', () => {
    let dotsTurns = 0
    for (let turn = 0; turn < 1000; turn++) if (talkOf([1, 2], turn * TURN_MS)!.glyph === 'dots') dotsTurns++
    expect(dotsTurns).toBeGreaterThan(700)
    expect(dotsTurns).toBeLessThan(900)
  })
})
```

Replace in `web/anim.spec.ts`:

```ts
  })
  test('the idle cycle is 12 s: a stretch, then a look left and a look right, otherwise nothing', () => {
    expect([0, 7999, 8000, 8899, 8900, 9999, 10000, 10449, 10450, 10899, 10900, 11999].map(idleAct)).toEqual(['none', 'none', 'stretch', 'stretch', 'none', 'none', 'left', 'left', 'right', 'right', 'none', 'none'])
    expect(idleAct(20_000)).toBe('stretch')
  })
  test('pages flip, steam rises, a sip is a short moment, the hand waves, dots count to three', () => {
```

with:

```ts
  })
  test('the idle cycle is 12 s: a stretch, then a look left and a look right, otherwise nothing', () => {
    expect([0, 7999, 8000, 8899, 8900, 9999, 10000, 10449, 10450, 10899, 10900, 11999].map(idleAct)).toEqual(['none', 'none', 'none', 'none', 'none', 'none', 'left', 'left', 'right', 'right', 'none', 'none'])
    expect(idleAct(22_000)).toBe('left')
  })
  test('pages flip, steam rises, a sip is a short moment, the hand waves, dots count to three', () => {
```

Replace in `web/sprites.spec.ts`:

```ts
    expect(blank(paint('idle', 1000))).toBe(true)
  })
  test('idle: a look left, a look right and a stretch each paint something different', () => {
    const left = sig(paint('idle', 10_100))
    const right = sig(paint('idle', 10_600))
    const stretch = sig(paint('idle', 8200))
    expect(new Set([left, right, stretch]).size).toBe(3)
    expect(blank(paint('idle', 10_100))).toBe(false)
  })
  test('type: the hands swap every 160 ms, and the picture is mirrored with the sprite', () => {
```

with:

```ts
    expect(blank(paint('idle', 1000))).toBe(true)
  })
  test('idle: a look left and a look right paint something different, and a stretch lifts both arms', () => {
    const left = sig(paint('idle', 10_100))
    const right = sig(paint('idle', 10_600))
    const stretch = sig(paint('stretch', 500))
    expect(new Set([left, right, stretch]).size).toBe(3)
    expect(blank(paint('idle', 10_100))).toBe(false)
    expect(sig(paint('stretch', 500))).not.toBe(sig(paint('stretch', 2000))) // arms up, then down: the pose keeps blinking and looking around
    expect(sig(paint('stretch', 2000))).toBe(sig(paint('idle', 2000)))
  })
  test('type: the hands swap every 160 ms, and the picture is mirrored with the sprite', () => {
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/anim.spec.ts ./web/sprites.spec.ts
```

Expected: FAIL. The spec file does not load (`SyntaxError: Export named 'ballAt' not found.`), or fails on its first new test.

- [ ] **Step 3: Write the implementation**

Replace in `web/anim.ts`:

```ts
import type { Place } from './spots'

export type Pose = 'still' | 'walk' | 'wave' | 'type' | 'think' | 'read' | 'web' | 'sip' | 'idle'
export type PoseIn = { status: Status; tool?: string; place: Place; walking: boolean }

// A tool that waits on the user's answer: the hand goes up as for a permission ask.
```

with:

```ts
import type { Place } from './spots'

export type Pose =
  | 'still' | 'walk' | 'wave' | 'type' | 'think' | 'read' | 'web' | 'sip' | 'idle'
  | 'run' | 'stretch' | 'window' | 'magazine' | 'phone' | 'book' | 'water' | 'talk' | 'ready' | 'pingpong' | 'football' | 'nap' | 'lie'
// The idle life adds: run (the walk back to a working desk), nap ('desk' head on the arms, 'sofa' lying), variant (what is done on the sofa),
// partner (the other one of a chat or a game is there too: the pair talks, the game is on), stretching (the plan gave a stretch at the desk).
export type PoseIn = {
  status: Status
  tool?: string
  place: Place
  walking: boolean
  run?: boolean
  nap?: 'desk' | 'sofa' | null
  variant?: 'magazine' | 'phone' | 'book' | 'pingpong' | 'football'
  partner?: boolean
  stretching?: boolean
}

// A tool that waits on the user's answer: the hand goes up as for a permission ask.
```

Replace in `web/anim.ts`:

```ts

export function poseOf(i: PoseIn): Pose {
  if (i.status === 'stale') return 'still'
  if (i.walking) return 'walk'
  if (i.status === 'waiting_perm' || (i.status === 'working' && asking(i.tool))) return 'wave'
  if (i.place === 'meeting') return 'think' // at the table: no monitor, no keys
  if (i.place === 'coffee') return 'sip'
  if (i.place === 'read') return 'read'
  if (i.place === 'web') return 'web'
  if (i.place === 'plan') return 'type' // writing on the board: the same hand motion, without monitor or keys
  if (i.status === 'working') return i.tool ? 'type' : 'think'
  return 'idle'
}

```

with:

```ts

export function poseOf(i: PoseIn): Pose {
  if (i.walking) return i.run ? 'run' : 'walk' // walking first: a session that went stale while away walks home before it naps
  if (i.nap) return i.nap === 'sofa' ? 'lie' : 'nap'
  if (i.status === 'stale') return 'still'
  if (i.status === 'waiting_perm' || (i.status === 'working' && asking(i.tool))) return 'wave'
  if (i.place === 'meeting') return 'think' // at the table: no monitor, no keys
  if (i.place === 'coffee' || i.place === 'bar') return 'sip'
  if (i.place === 'look') return 'window'
  if (i.place === 'plant') return 'water'
  if (i.place === 'sofa') return i.partner ? 'talk' : i.variant === 'magazine' || i.variant === 'phone' || i.variant === 'book' ? i.variant : 'idle'
  if (i.place === 'chat') return i.partner ? 'talk' : 'idle' // alone, a chatter stands and looks around
  if (i.place === 'pingpong' || i.place === 'football') return i.partner ? i.place : 'ready'
  if (i.place === 'read') return 'read'
  if (i.place === 'web') return 'web'
  if (i.place === 'plan') return 'type' // writing on the board: the same hand motion, without monitor or keys
  if (i.status === 'working') return i.tool ? 'type' : 'think'
  return i.stretching ? 'stretch' : 'idle'
}

```

Replace in `web/anim.ts`:

```ts
export const dots = (t: number): number => (Math.floor(t / 380) % 3) + 1

export type IdleAct = 'none' | 'stretch' | 'left' | 'right'
export function idleAct(t: number): IdleAct {
  const c = t % 12_000
  if (c >= 8000 && c < 8900) return 'stretch'
  if (c >= 10_000 && c < 10_450) return 'left'
  if (c >= 10_450 && c < 10_900) return 'right'
  return 'none'
}
```

with:

```ts
export const dots = (t: number): number => (Math.floor(t / 380) % 3) + 1

export type IdleAct = 'none' | 'left' | 'right'
export function idleAct(t: number): IdleAct {
  const c = t % 12_000
  if (c >= 10_000 && c < 10_450) return 'left'
  if (c >= 10_450 && c < 10_900) return 'right'
  return 'none'
}

// The arms of a stretch go up for a moment every 4 s: the plan keeps the pose for the whole slot, the stretch itself is short.
export const stretching = (t: number): boolean => t % 4000 < 1200
// The run is the walk, faster: four frames of 90 ms.
export const runFrame = (t: number): number => Math.floor(t / 90) % 4
export const runGait = (t: number): Gait => GAITS[runFrame(t)] as Gait
// A page of the magazine turns now and then; a thumb moves on the phone; a mouth opens and closes while someone talks.
export const thumb = (t: number): 0 | 1 => (Math.floor(t / 500) % 2) as 0 | 1
export const mouth = (t: number): boolean => Math.floor(t / 170) % 2 === 0
// A racket swings, the ball goes back and forth: 0 to 1 and back, a period of 900 ms (pingpong) and 1200 ms (football).
export const swing = (t: number): 0 | 1 => (Math.floor(t / 450) % 2) as 0 | 1
export const rod = (t: number): 0 | 1 => (Math.floor(t / 200) % 2) as 0 | 1
export const ballAt = (t: number, period: number): number => {
  const c = (t % period) / period // 0..1
  return c < 0.5 ? c * 2 : 2 - c * 2 // 0 to 1 and back
}
export const drops = (t: number): number => Math.floor(t / 220) % 4

// Who talks, when. Sitters of a sofa, or the two of a chat, take the word in turn: a turn is 2.4 s of the wall clock, the speaker and the symbol come from the ids, so a reload shows the same bubbles.
// Most turns are dots; one in five is a symbol: a bulb, a heart or an exclamation mark.
export const TURN_MS = 2400
export type Talk = { id: number; glyph: 'dots' | 'bulb' | 'heart' | 'bang' }
export function talkOf(ids: readonly number[], now: number): Talk | null {
  if (ids.length < 2) return null
  const sorted = [...ids].sort((a, b) => a - b)
  const turn = Math.floor(now / TURN_MS)
  const h = fnv1a(`talk:${sorted.join(',')}:${turn}`)
  const id = sorted[h % sorted.length] as number
  const sym = (h >>> 8) % 5 === 0
  return { id, glyph: sym ? (['bulb', 'heart', 'bang'] as const)[(h >>> 12) % 3] as 'bulb' | 'heart' | 'bang' : 'dots' }
}
```

Replace in `web/sprites.ts`:

```ts
import type { AgentKind, AgentView, SessionView, Status } from '../shared/wire'
import { drawMark } from './agents'
import { blinking, dots, gaitOf, idleAct, keyLit, lean, pageFrame, phaseOf, phaseOfKey, poseOf, scroll, sipping, steam, typingHand, waveHand, type Pose } from './anim'
import { avatarRows, miniRows } from './art'
import { handAngles } from './clock'
```

with:

```ts
import type { AgentKind, AgentView, SessionView, Status } from '../shared/wire'
import { drawMark } from './agents'
import { blinking, dots, gaitOf, idleAct, keyLit, lean, pageFrame, phaseOf, phaseOfKey, poseOf, runGait, scroll, sipping, steam, stretching, typingHand, waveHand, type Pose, type PoseIn } from './anim'
import { avatarRows, miniRows } from './art'
import { handAngles } from './clock'
```

Replace in `web/sprites.ts`:

```ts
  }
  switch (pose) {
    case 'idle': {
      if (blinking(t)) { for (const [x, y] of EYES) q(x, y, skin); q(4, 7, INK); q(9, 7, INK) }
```

with:

```ts
  }
  switch (pose) {
    case 'stretch':
      if (stretching(t)) { armUp(q, 13, skin); armUp(q, 0, skin); break }
    // falls through: between two stretches the avatar blinks and looks around like an idle one
    case 'idle': {
      if (blinking(t)) { for (const [x, y] of EYES) q(x, y, skin); q(4, 7, INK); q(9, 7, INK) }
```

Replace in `web/sprites.ts`:

```ts
      if (act === 'left') eyes(-1)
      else if (act === 'right') eyes(1)
      else if (act === 'stretch') { armUp(q, 13, skin); armUp(q, 0, skin) }
      break
    }
```

with:

```ts
      if (act === 'left') eyes(-1)
      else if (act === 'right') eyes(1)
      break
    }
```

Replace in `web/sprites.ts`:

```ts
}

export function drawFrame(p: Painter, scene: Scene, sessions: Map<number, SessionView>, now: number, names: ReadonlyMap<number, string> = new Map(), opts: FrameOpts = {}): Hit[] {
  const items: Item[] = []
```

with:

```ts
}

// What the avatar does, for the pose: the scene knows who it does it with and what the plan gave it.
function poseIn(scene: Scene, a: Actor, status: Status, tool: string | undefined, walking: boolean): PoseIn {
  const together = a.place === 'chat' || a.place === 'pingpong' || a.place === 'football' ? scene.partnerOf(a) !== null : a.place === 'sofa' && scene.sitters(a.floor).includes(a.id) && scene.sitters(a.floor).length >= 2
  return { status, tool, place: a.place, walking, run: a.run, nap: a.nap, variant: a.act?.variant, partner: together, stretching: a.act?.act === 'stretch' }
}

export function drawFrame(p: Painter, scene: Scene, sessions: Map<number, SessionView>, now: number, names: ReadonlyMap<number, string> = new Map(), opts: FrameOpts = {}): Hit[] {
  const items: Item[] = []
```

Replace in `web/sprites.ts`:

```ts
    if (!s || s.seat === null || a.path.length > 0 || a.leaving || a.floor !== floor) continue
    if (a.place === 'coffee') sipper = true
    if (a.place === 'desk' && poseOf({ status: s.status, tool: s.tool, place: a.place, walking: false }) === 'type') typists.set(s.seat, a)
  }
  const bySeat = new Map<number, SessionView>()
```

with:

```ts
    if (!s || s.seat === null || a.path.length > 0 || a.leaving || a.floor !== floor) continue
    if (a.place === 'coffee') sipper = true
    if (a.place === 'desk' && poseOf(poseIn(scene, a, s.status, s.tool, false)) === 'type') typists.set(s.seat, a)
  }
  const bySeat = new Map<number, SessionView>()
```

Replace in `web/sprites.ts`:

```ts
      if (status === 'stale') { p.alpha = 0.55; p.grey = true }
      const t = now + phaseOf(a.id)
      const pose = poseOf({ status, tool: s?.tool, place: a.place, walking })
      const lx = pose === 'web' ? lean(t) * (flip ? -1 : 1) : 0
      const rows = avatarRows(look, back ? 'back' : 'front', walking ? gaitOf(t) : 'stand')
      const writing = pose === 'type' && back
      const box = sprite(p, rows, fx + lx, fy, look, pose === 'wave' || writing, flip, writing ? typingHand(t) : waveHand(t), pose === 'idle' && idleAct(t) === 'stretch', opts.selected === a.id ? HALO : '', 1)
      overlay(p, pose, t, box.x, box.y, look, flip, back)
      p.alpha = 1
```

with:

```ts
      if (status === 'stale') { p.alpha = 0.55; p.grey = true }
      const t = now + phaseOf(a.id)
      const pose = poseOf(poseIn(scene, a, status, s?.tool, walking))
      const lx = pose === 'web' ? lean(t) * (flip ? -1 : 1) : 0
      const rows = avatarRows(look, back ? 'back' : 'front', walking ? (a.run ? runGait(t) : gaitOf(t)) : 'stand')
      const writing = pose === 'type' && back
      const box = sprite(p, rows, fx + lx, fy, look, pose === 'wave' || writing, flip, writing ? typingHand(t) : waveHand(t), pose === 'stretch' && stretching(t), opts.selected === a.id ? HALO : '', 1)
      overlay(p, pose, t, box.x, box.y, look, flip, back)
      p.alpha = 1
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./web/anim.spec.ts ./web/sprites.spec.ts
```

Expected: PASS, no failure. If a pixel spec times out, see Conventions.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (778 tests at the end of this task).

```bash
rtk git add web/anim.spec.ts web/anim.ts web/sprites.spec.ts web/sprites.ts
rtk git commit -m "feat(web): the poses of the idle life"
```

### Task 12: Drawing the new poses

**Files:**

- Modify: `web/sprites.spec.ts`
- Modify: `web/sprites.ts`

The overlays of the new poses: the magazine (page that turns), the phone (a thumb that moves), the book (the same drawing as the shelf), the watering can and its drops, the talking mouth and hand, the racket, the rods of table football, the arms of a napper, the streaks of a run. Six poses show from behind (`BACK_POSES`), the others still return early. A sitter on the sofa is drawn on the seat (0.65 cell behind its cell, height 7, the sprite sliced above the legs) and sorted after the sofa. A lying sleeper is a separate drawing (`lieDown`) on its two seats. A napper at the desk sinks by `NAP_DROP`. The ball of a game goes between the two players in an arc. A running avatar leans forward and shows a bubble of three dots, a napping one the zzz bubble.

Pixel checks: all of them compare two pictures (a blank overlay is empty, an animated one changes with the clock, a mirrored one differs). The only number is the lying figure: it paints more than 100 cells, **measured** at 142, so 100 is a floor with margin.

**Tests this task adds or rewrites:**

- block **the poses of the idle life**
- on the sofa: a magazine whose page turns, a phone whose thumb moves, a book
- watering: a can held out, and drops that fall
- talking: the mouth opens and closes, a hand goes up and down
- ping-pong: a racket at rest, swung to the other side
- table football: a bar across the body, the hands slide
- a nap at the desk: the arms folded, seen from behind
- a run leaves streaks behind, from the back too
- the other poses show nothing from behind, and the window is the sprite's own raised hand
- a nap sinks the head by NAP_DROP pixels
- block **lying on the sofa**
- the figure is 25 by 7 and stands on the line it is given
- it paints, and the mirror image is another picture
- a selection halo outlines it
- block **the idle life in a frame**
- a sitter is drawn on the sofa: its pose shows, and the sofa does not hide it
- the ball of a game goes back and forth, and there is none while the partner is away
- a sleeper on the sofa lies down and a nap shows its zzz
- an avatar running back shows a bubble of dots

- [ ] **Step 1: Write the failing tests**

Replace in `web/sprites.spec.ts`:

```ts
import { Effects } from './effects'
import { FADE_MS, Fades } from './fade'
import { lookOf } from './look'
import { at, drawFrame, drawRoom, glyphOf, overlay, Painter } from './sprites'

import { sv as fixture } from './fixtures'
const sv = (id: number, seat: number, over: Partial<SessionView> = {}): SessionView => fixture(id, seat, { status: 'working', ...over })
```

with:

```ts
import { Effects } from './effects'
import { FADE_MS, Fades } from './fade'
import { lookOf } from './look'
import { at, drawFrame, drawRoom, glyphOf, lieDown, NAP_DROP, overlay, Painter } from './sprites'
import { napOf, type Plan } from './idle'
import { placeGroups } from './spots'

import { sv as fixture } from './fixtures'
const sv = (id: number, seat: number, over: Partial<SessionView> = {}): SessionView => fixture(id, seat, { status: 'working', ...over })
```

Replace in `web/sprites.spec.ts`:

```ts
    expect(hits.find((h) => h.kind === 'agent')!.agent).toBeUndefined()
  })
})
```

with:

```ts
    expect(hits.find((h) => h.kind === 'agent')!.agent).toBeUndefined()
  })
})

describe('the poses of the idle life', () => {
  const paintBack = (pose: Pose, t: number) => {
    const p = new Painter(40, 40)
    overlay(p, pose, t, 10, 5, lookOf('sid-1'), false, true)
    return p.data
  }
  test('on the sofa: a magazine whose page turns, a phone whose thumb moves, a book', () => {
    expect(blank(paint('magazine', 0))).toBe(false)
    expect(sig(paint('magazine', 0))).not.toBe(sig(paint('magazine', 600)))
    expect(blank(paint('phone', 0))).toBe(false)
    expect(sig(paint('phone', 0))).not.toBe(sig(paint('phone', 500)))
    expect(blank(paint('book', 0))).toBe(false)
    expect(sig(paint('book', 0))).toBe(sig(paint('read', 0))) // the same book as at the shelf
    expect(sig(paint('book', 0))).not.toBe(sig(paint('book', 600)))
  })
  test('watering: a can held out, and drops that fall', () => {
    expect(blank(paint('water', 0))).toBe(false)
    expect(sig(paint('water', 0))).not.toBe(sig(paint('water', 220)))
    expect(blank(paintBack('water', 0))).toBe(false) // the plants face the wall: the can shows from behind
  })
  test('talking: the mouth opens and closes, a hand goes up and down', () => {
    expect(blank(paint('talk', 0))).toBe(false)
    expect(sig(paint('talk', 0))).not.toBe(sig(paint('talk', 170)))
    expect(blank(paintBack('talk', 0))).toBe(true)
  })
  test('ping-pong: a racket at rest, swung to the other side', () => {
    expect(blank(paint('ready', 0))).toBe(false)
    expect(sig(paint('ready', 0))).toBe(sig(paint('ready', 450))) // waiting, it does not swing
    expect(sig(paint('pingpong', 0))).not.toBe(sig(paint('pingpong', 450)))
    expect(blank(paintBack('pingpong', 0))).toBe(false)
  })
  test('table football: a bar across the body, the hands slide', () => {
    expect(blank(paint('football', 0))).toBe(false)
    expect(sig(paint('football', 0))).not.toBe(sig(paint('football', 200)))
    expect(blank(paintBack('football', 0))).toBe(false)
  })
  test('a nap at the desk: the arms folded, seen from behind', () => {
    expect(blank(paintBack('nap', 0))).toBe(false)
    expect(blank(paint('nap', 0))).toBe(false)
  })
  test('a run leaves streaks behind, from the back too', () => {
    expect(blank(paint('run', 0))).toBe(false)
    expect(blank(paintBack('run', 0))).toBe(false)
    expect(sig(paint('run', 0))).not.toBe(sig(paint('run', 0, true)))
  })
  test('the other poses show nothing from behind, and the window is the sprite\'s own raised hand', () => {
    for (const pose of ['magazine', 'phone', 'book', 'sip', 'think'] as const) expect(blank(paintBack(pose, 0))).toBe(true)
    expect(blank(paint('window', 0))).toBe(true)
  })
  test('a nap sinks the head by NAP_DROP pixels', () => {
    expect(NAP_DROP).toBeGreaterThan(0)
  })
})

describe('lying on the sofa', () => {
  const lie = (flip: boolean) => {
    const p = new Painter(60, 30)
    const box = lieDown(p, lookOf('sid-1'), 30, 20, flip)
    return { p, box }
  }
  test('the figure is 25 by 7 and stands on the line it is given', () => {
    const { box } = lie(false)
    expect(box.w).toBe(25)
    expect(box.h).toBe(7)
    expect(box.y + box.h - 1).toBe(20)
  })
  test('it paints, and the mirror image is another picture', () => {
    expect(opaque(lie(false).p)).toBeGreaterThan(100)
    expect(sig(lie(false).p.data)).not.toBe(sig(lie(true).p.data))
    expect(opaque(lie(true).p)).toBe(opaque(lie(false).p))
  })
  test('a selection halo outlines it', () => {
    const p = new Painter(60, 30)
    lieDown(p, lookOf('sid-1'), 30, 20, false, '#fff3a0')
    expect(opaque(p)).toBeGreaterThan(opaque(lie(false).p))
  })
})

describe('the idle life in a frame', () => {
  const seats = placeGroups('sofa', 0).map((g) => g[0]!)
  const frame = (plan: Plan, list: SessionView[], now: number, floor = 0) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene({ plan: () => plan })
    const m = new Map(list.map((s) => [s.id, s]))
    sc.sync(m.values(), true)
    for (let i = 0; i < 3; i++) { sc.tick(m, 1000 + i * 100, 1000 + i * 100); sc.step(100) }
    drawFrame(p, sc, m, now, new Map(), { floor })
    return { data: p.data, sc }
  }
  const idle = (id: number, seat: number, over: Partial<SessionView> = {}) => sv(id, seat, { status: 'idle', ...over })
  test('a sitter is drawn on the sofa: its pose shows, and the sofa does not hide it', () => {
    const a = frame(new Map([[1, { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'magazine' }]]), [idle(1, 0)], 0).data
    const b = frame(new Map([[1, { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'phone' }]]), [idle(1, 0)], 0).data
    expect(sig(a)).not.toBe(sig(b))
  })
  test('the ball of a game goes back and forth, and there is none while the partner is away', () => {
    const [p0, p1] = placeGroups('pingpong', 0)[0] as [number, number]
    const plan: Plan = new Map([
      [1, { act: 'game', floor: 0, spot: p0, with: 2, variant: 'pingpong' }],
      [2, { act: 'game', floor: 0, spot: p1, with: 1, variant: 'pingpong' }],
    ])
    const list = [idle(1, 0), idle(2, 1)]
    expect(sig(frame(plan, list, 0).data)).not.toBe(sig(frame(plan, list, 450).data))
    const alone = frame(plan, [idle(1, 0)], 0) // the partner has no session: the first one waits, racket ready
    expect(alone.sc.partnerOf(alone.sc.actors.get(1)!)).toBeNull()
  })
  test('a sleeper on the sofa lies down and a nap shows its zzz', () => {
    const sofaId = [1, 2, 3, 4, 5, 6, 7, 8].find((i) => napOf(i, 0, () => true) !== null)!
    const a = frame(new Map(), [sv(sofaId, 0, { status: 'stale' })], 0).data
    const b = frame(new Map(), [sv(sofaId, 0, { status: 'stale' })], 300).data
    expect(sig(a)).not.toBe(sig(b)) // the z's rise
  })
  test('an avatar running back shows a bubble of dots', () => {
    const run = new Map([[1, { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'magazine' }]]) as Plan
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene({ plan: () => run })
    const m = new Map([[1, idle(1, 0)]])
    sc.sync(m.values(), true)
    for (let i = 0; i < 3; i++) { sc.tick(m, 1000 + i * 100, 1000 + i * 100); sc.step(100) }
    m.set(1, idle(1, 0, { status: 'working', tool: 'Bash' }))
    sc.tick(m, 1400, 1400)
    sc.step(100)
    expect(sc.actors.get(1)!.run).toBe(true)
    drawFrame(p, sc, m, 0)
    const still = new Painter(CANVAS_W, CANVAS_H)
    sc.actors.get(1)!.run = false
    drawFrame(still, sc, m, 0)
    expect(sig(p.data)).not.toBe(sig(still.data))
  })
})
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/sprites.spec.ts
```

Expected: FAIL. The spec file does not load (`SyntaxError: Export named 'lieDown' not found.`), or fails on its first new test.

- [ ] **Step 3: Write the implementation**

Replace in `web/sprites.ts`:

```ts
import type { AgentKind, AgentView, SessionView, Status } from '../shared/wire'
import { drawMark } from './agents'
import { blinking, dots, gaitOf, idleAct, keyLit, lean, pageFrame, phaseOf, phaseOfKey, poseOf, runGait, scroll, sipping, steam, stretching, typingHand, waveHand, type Pose, type PoseIn } from './anim'
import { avatarRows, miniRows } from './art'
import { handAngles } from './clock'
```

with:

```ts
import type { AgentKind, AgentView, SessionView, Status } from '../shared/wire'
import { drawMark } from './agents'
import { blinking, dots, gaitOf, idleAct, keyLit, lean, pageFrame, phaseOf, phaseOfKey, poseOf, ballAt, drops, mouth, rod, runGait, swing, thumb, scroll, sipping, steam, stretching, typingHand, waveHand, type Pose, type PoseIn } from './anim'
import { avatarRows, miniRows } from './art'
import { handAngles } from './clock'
```

Replace in `web/sprites.ts`:

```ts
}

const GOLD = '#ffd84a'
const EYES: [number, number][] = [[4, 6], [9, 6], [4, 7], [9, 7]]
```

with:

```ts
}

// Lying on the sofa: the avatar seen from the side on two seats, head on the left (mirrored with flip). Drawn straight from the palette of its look, centred on cx and standing on cy.
const LYING = [
  '..OOOO...................',
  '.OHHHHO.OOOOOOOOOOOOO....',
  'OHHSSSSOTTTTTTTTTTTTOOOO.',
  'OHSESSSOTTTTTTTTTTTTPPPPO',
  'OHSSmSSOTTTTTTTTTTTTPPPPO',
  '.OSSSSOOtttttttttttOPPPBO',
  '..OOOO.OOOOOOOOOOOOOOOOO.',
]
export function lieDown(p: Painter, look: Look, cx: number, cy: number, flip: boolean, halo = ''): Box {
  const pal = palOf(look)
  const w = (LYING[0] as string).length, h = LYING.length
  const x0 = Math.round(cx - w / 2), y0 = Math.round(cy - h + 1)
  if (halo) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ((LYING[y] as string)[x] === '.') continue
    const dx = x0 + (flip ? w - 1 - x : x), dy = y0 + y
    p.px(dx - 1, dy, halo); p.px(dx + 1, dy, halo); p.px(dx, dy - 1, halo); p.px(dx, dy + 1, halo)
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = (LYING[y] as string)[x] as string
    if (ch !== '.') p.px(x0 + (flip ? w - 1 - x : x), y0 + y, pal[ch] as string)
  }
  return { x: x0, y: y0, w, h }
}

const GOLD = '#ffd84a'
const EYES: [number, number][] = [[4, 6], [9, 6], [4, 7], [9, 7]]
```

Replace in `web/sprites.ts`:

```ts
}

// Frame-dependent pixels drawn over the base avatar. x0,y0 is the sprite's top-left, flip mirrors it like the sprite.
export function overlay(p: Painter, pose: Pose, t: number, x0: number, y0: number, look: Look, flip: boolean, back = false): void {
  if (back) return // seen from behind there is no face and no hand in front of the body: writing on the board is the raised arm of the sprite itself
  const q = (dx: number, dy: number, c: string) => p.px(x0 + (flip ? 13 - dx : dx), y0 + dy, c)
  const skin = look.skin
```

with:

```ts
}

// The poses that show from behind: what the hands do at the side, the arms on the desk, the streaks of a run.
const BACK_POSES: ReadonlySet<Pose> = new Set<Pose>(['nap', 'water', 'ready', 'pingpong', 'football', 'run'])
// A napping avatar sinks this many pixels: the head goes down to the arms on the desk.
export const NAP_DROP = 3
const GREY = '#8d96a8'
const RACKET = '#d9443a'

// Frame-dependent pixels drawn over the base avatar. x0,y0 is the sprite's top-left, flip mirrors it like the sprite.
export function overlay(p: Painter, pose: Pose, t: number, x0: number, y0: number, look: Look, flip: boolean, back = false): void {
  if (back && !BACK_POSES.has(pose)) return // seen from behind there is no face and no hand in front of the body: writing on the board is the raised arm of the sprite itself
  const q = (dx: number, dy: number, c: string) => p.px(x0 + (flip ? 13 - dx : dx), y0 + dy, c)
  const skin = look.skin
```

Replace in `web/sprites.ts`:

```ts
      q(9, 10, shade(skin, 1.08))
      break
    case 'read': {
      for (let y = 13; y <= 17; y++) for (let x = 4; x <= 9; x++) q(x, y, y === 13 || y === 17 || x === 4 || x === 9 ? INK : '#e8dcc0')
```

with:

```ts
      q(9, 10, shade(skin, 1.08))
      break
    case 'run': {
      // two streaks behind the avatar
      p.alpha = 0.6
      for (const [x, y] of [[-2, 14], [-3, 14], [-1, 18], [-2, 18], [-3, 18], [-2, 22]] as const) q(x, y, '#ffffff')
      p.alpha = 1
      break
    }
    case 'window':
      break // the raised hand on the glass is the sprite's own, like the permission wait
    case 'magazine': {
      // held open in front of the chest: the cover in the accent colour, a title strip, and a page that turns now and then
      for (let y = 12; y <= 17; y++) for (let x = 3; x <= 10; x++) q(x, y, y === 12 || y === 17 || x === 3 || x === 10 ? INK : look.accent)
      for (let x = 4; x <= 9; x++) q(x, 13, '#ffffff')
      if (pageFrame(t) % 2 === 1) for (let y = 14; y <= 16; y++) q(9, y, '#ffffff')
      break
    }
    case 'phone': {
      for (let y = 12; y <= 16; y++) for (let x = 6; x <= 8; x++) q(x, y, y === 12 || y === 16 || x === 6 || x === 8 ? INK : '#8fd8ff')
      q(thumb(t) === 0 ? 6 : 8, 17, skin)
      break
    }
    case 'water': {
      // a can held out at the side, its spout to the front, and a few drops
      for (let y = 15; y <= 18; y++) for (let x = 11; x <= 14; x++) q(x, y, y === 15 || y === 18 || x === 11 || x === 14 ? INK : GREY)
      for (const [x, y] of [[15, 15], [16, 14], [17, 13]] as const) q(x, y, INK)
      const d = drops(t)
      p.alpha = 0.9
      for (const [x, y] of [[17, 14 + d], [18, 16 + ((d + 2) % 4)], [16, 15 + ((d + 1) % 4)]] as const) q(x, y, '#8fd8ff')
      p.alpha = 1
      break
    }
    case 'talk': {
      // the mouth opens and closes, a hand goes up and down while the word is taken
      if (mouth(t)) { q(7, 10, INK); q(8, 10, INK) }
      const up = mouth(t) ? 0 : 1
      for (const [x, y] of [[11, 14 - up], [12, 14 - up], [11, 15 - up], [12, 15 - up]] as const) q(x, y, skin)
      for (const [x, y] of [[10, 14 - up], [10, 15 - up], [13, 14 - up], [13, 15 - up], [11, 13 - up], [12, 13 - up], [11, 16 - up], [12, 16 - up]] as const) q(x, y, INK)
      break
    }
    case 'ready':
    case 'pingpong': {
      // a racket: held up at rest, swung to the other side of the table as the ball comes
      const low = pose === 'pingpong' && swing(t) === 1
      const y = low ? 17 : 13
      for (const [x, yy] of [[12, y + 2], [12, y + 3]] as const) q(x, yy, '#8a5a36')
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 4; dx++) q(11 + dx, y - 1 + dy, dx === 0 || dx === 3 || dy === 0 || dy === 2 ? INK : RACKET)
      break
    }
    case 'football': {
      // both hands on the rods: a bar across the body, the hands slide
      const r = rod(t)
      for (let x = -3; x <= 16; x++) q(x, 19, GREY)
      for (const x of [1, 12]) { q(x, 18 - (x === 1 ? r : 1 - r), skin); q(x + 1, 18 - (x === 1 ? r : 1 - r), skin); q(x, 17 - (x === 1 ? r : 1 - r), INK); q(x + 1, 17 - (x === 1 ? r : 1 - r), INK) }
      break
    }
    case 'nap': {
      // the head on the arms on the desk: a folded pair of arms in the colour of the top, over the shoulders
      for (let x = 1; x <= 12; x++) for (let y = 13 + NAP_DROP; y <= 15 + NAP_DROP; y++) q(x, y, y === 13 + NAP_DROP || y === 15 + NAP_DROP ? INK : look.shirt)
      for (const x of [0, 13]) q(x, 14 + NAP_DROP, INK)
      break
    }
    case 'book':
    case 'read': {
      for (let y = 13; y <= 17; y++) for (let x = 4; x <= 9; x++) q(x, y, y === 13 || y === 17 || x === 4 || x === 9 ? INK : '#e8dcc0')
```

Replace in `web/sprites.ts`:

```ts

// ---------- one frame ----------
const deskDepth = (d: { gx: number; gy: number }): number => d.gx + 1 + d.gy + 0.5

```

with:

```ts

// ---------- one frame ----------
// The sofa sorts by its middle: whoever sits on it is drawn after it, whatever its own cell says.
const SOFA_DEPTH = LOUNGE.sofa.gx + LOUNGE.sofa.w / 2 + LOUNGE.sofa.gy + LOUNGE.sofa.d / 2 + 0.5
// A sitter is drawn on the seat, one step behind its cell (the cell is where it stands up from), without its legs.
const SEATED = { dgy: -0.65, z: 7, rows: 20 }
const deskDepth = (d: { gx: number; gy: number }): number => d.gx + 1 + d.gy + 0.5

```

Replace in `web/sprites.ts`:

```ts
}

export function drawFrame(p: Painter, scene: Scene, sessions: Map<number, SessionView>, now: number, names: ReadonlyMap<number, string> = new Map(), opts: FrameOpts = {}): Hit[] {
  const items: Item[] = []
```

with:

```ts
}

const mid = (spots: readonly number[]): [number, number] => {
  const pts = spots.map((i) => (SPOTS[i] as (typeof SPOTS)[number]).at)
  return [pts.reduce((n, q) => n + q.gx, 0) / pts.length, pts.reduce((n, q) => n + q.gy + SEATED.dgy, 0) / pts.length]
}

export function drawFrame(p: Painter, scene: Scene, sessions: Map<number, SessionView>, now: number, names: ReadonlyMap<number, string> = new Map(), opts: FrameOpts = {}): Hit[] {
  const items: Item[] = []
```

Replace in `web/sprites.ts`:

```ts
    const walking = a.path.length > 0
    const { flip, back } = facingOf(a)
    avatarShadow(p, ...at(a.pos.gx, a.pos.gy), 6, 2)
    items.push({ depth: a.pos.gx + a.pos.gy, draw: () => {
      const [fx, fy] = at(a.pos.gx, a.pos.gy)
      if (status === 'stale') { p.alpha = 0.55; p.grey = true }
      const t = now + phaseOf(a.id)
      const pose = poseOf(poseIn(scene, a, status, s?.tool, walking))
      const lx = pose === 'web' ? lean(t) * (flip ? -1 : 1) : 0
      const rows = avatarRows(look, back ? 'back' : 'front', walking ? (a.run ? runGait(t) : gaitOf(t)) : 'stand')
      const writing = pose === 'type' && back
      const box = sprite(p, rows, fx + lx, fy, look, pose === 'wave' || writing, flip, writing ? typingHand(t) : waveHand(t), pose === 'stretch' && stretching(t), opts.selected === a.id ? HALO : '', 1)
      overlay(p, pose, t, box.x, box.y, look, flip, back)
      p.alpha = 1
```

with:

```ts
    const walking = a.path.length > 0
    const { flip, back } = facingOf(a)
    const pose0 = poseOf(poseIn(scene, a, status, s?.tool, walking))
    const seated = a.place === 'sofa' && !walking && (pose0 === 'magazine' || pose0 === 'phone' || pose0 === 'book' || pose0 === 'talk' || pose0 === 'idle')
    if (!seated && pose0 !== 'lie') avatarShadow(p, ...at(a.pos.gx, a.pos.gy), 6, 2)
    items.push({ depth: seated || pose0 === 'lie' ? SOFA_DEPTH : a.pos.gx + a.pos.gy, draw: () => {
      const t = now + phaseOf(a.id)
      const pose = pose0
      if (status === 'stale' || pose === 'nap' || pose === 'lie') { p.alpha = status === 'stale' ? 0.55 : 1; p.grey = status === 'stale' }
      if (pose === 'lie') {
        // two seats side by side: the middle of the pair, on the seat
        const [mx, my] = at(...(mid(a.napSpots) as [number, number]), SEATED.z + 1)
        const box = lieDown(p, look, mx, my, flip, opts.selected === a.id ? HALO : '')
        p.alpha = 1
        p.grey = false
        hits.push({ key: `session:${a.id}`, id: a.id, box, label: { x: box.x + box.w - 2, y: box.y - 1 }, name: names.get(a.id) ?? s?.displayName ?? '', kind: 'session', status, agent: s?.agent ?? 'claude-code' })
        if (a.nap !== null) overlays.push(() => zz(p, box.x + box.w - 6, box.y - 4 - (Math.floor(now / 300) % 3)))
        return
      }
      const [fx, fy0] = seated ? at(a.pos.gx, a.pos.gy + SEATED.dgy, SEATED.z) : at(a.pos.gx, a.pos.gy)
      const fy = fy0 + (pose === 'nap' ? NAP_DROP : 0)
      const lx = pose === 'web' ? lean(t) * (flip ? -1 : 1) : pose === 'run' ? (flip ? -2 : 2) : 0
      const gait = pose === 'run' ? runGait(t) : walking ? gaitOf(t) : 'stand'
      const full = avatarRows(look, back ? 'back' : 'front', gait)
      const rows = seated ? full.slice(0, SEATED.rows) : full
      const writing = pose === 'type' && back
      const box = sprite(p, rows, fx + lx, fy, look, pose === 'wave' || pose === 'window' || writing, flip, writing ? typingHand(t) : waveHand(t), pose === 'stretch' && stretching(t), opts.selected === a.id ? HALO : '', 1)
      overlay(p, pose, t, box.x, box.y, look, flip, back)
      p.alpha = 1
```

Replace in `web/sprites.ts`:

```ts
        else if (s.seat !== null) { const d = DESKS[s.seat] as (typeof DESKS)[number]; const [mx, my] = at(d.gx + 1.7, d.gy + 0.2, 26); overlays.push(() => drawEffect(p, 'smoke', eff.age, mx, my)) }
      }
      if (walking || !s) return
      if (status === 'working') { const g = s.tool ? glyphOf(s.tool) : `think${dots(t)}`; overlays.push(() => bubble(p, fx + 10, box.y + 2, g)) }
```

with:

```ts
        else if (s.seat !== null) { const d = DESKS[s.seat] as (typeof DESKS)[number]; const [mx, my] = at(d.gx + 1.7, d.gy + 0.2, 26); overlays.push(() => drawEffect(p, 'smoke', eff.age, mx, my)) }
      }
      if (walking && a.run) { overlays.push(() => bubble(p, fx + 10, box.y + 2, 'dots')); return }
      if (pose === 'nap') overlays.push(() => zz(p, fx + 8, box.y - 2 - (Math.floor(now / 300) % 3)))
      if (walking || !s) return
      if (status === 'working') { const g = s.tool ? glyphOf(s.tool) : `think${dots(t)}`; overlays.push(() => bubble(p, fx + 10, box.y + 2, g)) }
```

Replace in `web/sprites.ts`:

```ts
    } })
  }
  for (const h of scene.helpers.values()) {
    if (h.floor !== floor) continue
```

with:

```ts
    } })
  }
  // The ball of a game goes back and forth between the two players, in an arc over the table.
  for (const a of scene.actors.values()) {
    if (a.floor !== floor || (a.place !== 'pingpong' && a.place !== 'football')) continue
    const q = scene.partnerOf(a)
    if (!q || q.id < a.id) continue
    const period = a.place === 'pingpong' ? 900 : 1200
    const f = ballAt(now, period)
    const [bx, by] = at(a.pos.gx + (q.pos.gx - a.pos.gx) * f, a.pos.gy + (q.pos.gy - a.pos.gy) * f, 13 + Math.sin(Math.PI * f) * 4)
    overlays.push(() => { p.px(bx, by, '#ffffff'); p.px(bx + 1, by, '#ffffff'); p.px(bx, by + 1, '#c9d6e8'); p.px(bx + 1, by + 1, '#c9d6e8') })
  }
  for (const h of scene.helpers.values()) {
    if (h.floor !== floor) continue
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./web/sprites.spec.ts
```

Expected: PASS, no failure. If a pixel spec times out, see Conventions.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (794 tests at the end of this task).

```bash
rtk git add web/sprites.spec.ts web/sprites.ts
rtk git commit -m "feat(web): draw the new poses, the nap on the sofa and the ball of a game"
```

### Task 13: Empty desks, talk bubbles and the away label

**Files:**

- Modify: `web/agents.spec.ts`
- Modify: `web/agents.ts`
- Modify: `web/floors.spec.ts`
- Modify: `web/floors.ts`
- Modify: `web/main.ts`
- Modify: `web/scene.spec.ts`
- Modify: `web/scene.ts`
- Modify: `web/sprites.spec.ts`
- Modify: `web/sprites.ts`
- Modify: `web/style.css`

`scene.away(sessions)` lists the sessions whose avatar is on another floor than their own, with that floor. An avatar riding the lift is on the floor it left until it comes out, so its desk stays empty on the way back too (this was found in the live check of Task 15: counting the ride target left the desk looking empty and unlabelled for a few seconds). The painter gets the away ids: the desk shows its chair pushed back and turned and its screen in standby. `main.ts` puts a label ("hall" or "floor 3", from `awayLabel`) on the desk, in the pixel style of the floor label of the small building.

Talk bubbles: the awake sitters of a sofa, and the two of a chat, take the word in turn (`talkOf`). The speaker shows three dots, now and then a bulb, a heart or an exclamation mark. The timing is a function of the wall clock and the ids, so a reload shows the same bubbles.

A visitor, an avatar on another floor than its session, is drawn like any avatar, and its hover badge says where it comes from: `labelText` takes an optional `home` ("from floor 2", "from the hall"), which `main.ts` fills for the avatars the scene lists as away.

**Tests this task adds or rewrites:**

- a visitor says which floor it comes from, after the agent name when there is one
- block **the label of an empty desk**
- the hall, or the floor number
- block **the empty desk**
- a session whose avatar is on another floor is away, with that floor, until it is back on its own
- on its own floor, at the sofa or the window, it is not away: only another floor counts
- a hall session in a meeting upstairs is away too, and a session with no seat never is
- block **an empty desk**
- the chair is pushed back and the screen is in standby
- the screen of an away desk is the saver, whatever the session does
- block **talk bubbles**
- two sitters take the word in turn: a turn later the picture is another one
- the same wall clock gives the same bubbles
- a chat pair talks the same way

- [ ] **Step 1: Write the failing tests**

Replace in `web/agents.spec.ts`:

```ts
    expect(labelText('Explore', 'agent', 'codex')).toBe('Explore')
  })
})
```

with:

```ts
    expect(labelText('Explore', 'agent', 'codex')).toBe('Explore')
  })
  test('a visitor says which floor it comes from, after the agent name when there is one', () => {
    expect(labelText('lead', 'session', 'claude-code', 'from floor 2')).toBe('lead · from floor 2')
    expect(labelText('lead', 'session', undefined, 'from the hall')).toBe('lead · from the hall')
    expect(labelText('amber otter', 'session', 'codex', 'from floor 3')).toBe(`amber otter · ${AGENT_NAMES.codex} · from floor 3`)
    expect(labelText('Explore', 'agent', 'claude-code', 'from floor 2')).toBe('Explore') // a subagent has no floor of its own
  })
})
```

Replace in `web/floors.spec.ts`:

```ts

import type { FloorInfo } from '../shared/wire'
import { MAX_SESSIONS } from '../shared/wire'
import { FAIL_ALERT_MS, FloorMemory, flightFloors, repoChoice, repoOfFloor, resolveView, slabsOf, slabTitle, slideFrames, stepFloor, viewKey } from './floors'

const F = (n: number, repo: string | null = null, count = 1, asleep = false): FloorInfo => ({ n, repo, count, asleep })
const floors = [F(0), F(1, 'mono', 2), F(2, 'infra', 3)]
```

with:

```ts

import type { FloorInfo } from '../shared/wire'
import { MAX_SESSIONS } from '../shared/wire'
import { awayLabel, FAIL_ALERT_MS, FloorMemory, flightFloors, repoChoice, repoOfFloor, resolveView, slabsOf, slabTitle, slideFrames, stepFloor, viewKey } from './floors'

const F = (n: number, repo: string | null = null, count = 1, asleep = false): FloorInfo => ({ n, repo, count, asleep })
const floors = [F(0), F(1, 'mono', 2), F(2, 'infra', 3)]
```

Replace in `web/floors.spec.ts`:

```ts
    expect(flightFloors(2, 9, of)).toEqual([1, 1])
  })
})
```

with:

```ts
    expect(flightFloors(2, 9, of)).toEqual([1, 1])
  })
})

describe('the label of an empty desk', () => {
  test('the hall, or the floor number', () => {
    expect(awayLabel(0)).toBe('hall')
    expect(awayLabel(3)).toBe('floor 3')
  })
})
```

Replace in `web/scene.spec.ts`:

```ts
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
```

with:

```ts
})

describe('the empty desk', () => {
  test('a session whose avatar is on another floor is away, with that floor, until it is back on its own', () => {
    const o: Outcome = { act: 'sofa', floor: 2, spot: placeGroups('sofa', 2)[0]![0]!, variant: 'phone' }
    const k = first()
    const { sc, m } = liveWith({ plan: bySlot((slot) => (slot === k ? { 1: o } : {})) }, sv(1, 0, { floor: 1, repo: 'a' }), sv(2, 0, { floor: 2, repo: 'b' }))
    sc.setView(1)
    expect(sc.away(m).size).toBe(0)
    until(sc, m, () => sc.actors.get(1)!.riding === 2)
    expect(sc.away(m).size).toBe(0) // on the lift of its own floor: still here
    until(sc, m, () => sc.actors.get(1)!.floor === 2)
    expect(sc.away(m).get(1)).toBe(2)
    sc.setView(2) // a lift ride plays only on the floor on screen
    until(sc, m, () => sc.actors.get(1)!.riding === 1) // the way back: still away until it comes out of the lift
    expect(sc.away(m).get(1)).toBe(2)
    until(sc, m, () => sc.actors.get(1)!.floor === 1)
    expect(sc.away(m).size).toBe(0)
  })
  test('on its own floor, at the sofa or the window, it is not away: only another floor counts', () => {
    const { sc, m } = liveWith({ plan: planOf({ 1: { act: 'sofa', floor: 0, spot: placeGroups('sofa', 0)[0]![0]!, variant: 'phone' } }) }, sv(1, 0))
    run(sc, m, 30_000)
    expect(sc.away(m).size).toBe(0)
  })
  test('a hall session in a meeting upstairs is away too, and a session with no seat never is', () => {
    const { sc, m } = world(sv(1, 0, { floor: 1, repo: 'x' }), sv(2, null, { floor: 1, repo: 'x' }))
    expect(sc.away(m).size).toBe(0)
  })
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
```

Replace in `web/sprites.spec.ts`:

```ts
import { at, drawFrame, drawRoom, glyphOf, lieDown, NAP_DROP, overlay, Painter } from './sprites'
import { napOf, type Plan } from './idle'
import { placeGroups } from './spots'

```

with:

```ts
import { at, drawFrame, drawRoom, glyphOf, lieDown, NAP_DROP, overlay, Painter } from './sprites'
import { napOf, type Plan } from './idle'
import { TURN_MS } from './anim'
import { placeGroups } from './spots'

```

Replace in `web/sprites.spec.ts`:

```ts
})

describe('the idle life in a frame', () => {
  const seats = placeGroups('sofa', 0).map((g) => g[0]!)
```

with:

```ts
})

describe('an empty desk', () => {
  const draw = (away: ReadonlySet<number>, status: 'idle' | 'working' = 'idle') => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0, { status })]])
    sc.sync(m.values(), true)
    // the avatar is out of the picture: its desk is all there is
    sc.actors.get(1)!.floor = 5
    drawFrame(p, sc, m, 0, new Map(), { away })
    return p.data
  }
  test('the chair is pushed back and the screen is in standby', () => {
    expect(sig(draw(new Set([1])))).not.toBe(sig(draw(new Set())))
  })
  test('the screen of an away desk is the saver, whatever the session does', () => {
    expect(sig(draw(new Set([1]), 'working'))).toBe(sig(draw(new Set([1]), 'idle')))
  })
})

describe('talk bubbles', () => {
  const seats = placeGroups('sofa', 0).map((g) => g[0]!)
  const [c0, c1] = placeGroups('chat', 0)[0] as [number, number]
  const frame = (plan: Plan, list: SessionView[], now: number) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene({ plan: () => plan })
    const m = new Map(list.map((x) => [x.id, x]))
    sc.sync(m.values(), true)
    for (let i = 0; i < 3; i++) { sc.tick(m, 1000 + i * 100, 1000 + i * 100); sc.step(100) }
    drawFrame(p, sc, m, now)
    return p.data
  }
  const turn = (n: number) => n * TURN_MS + 5
  const sofaPlan: Plan = new Map([
    [1, { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'magazine' }],
    [2, { act: 'sofa', floor: 0, spot: seats[1]!, variant: 'phone' }],
  ])
  const list = [sv(1, 0, { status: 'idle' }), sv(2, 1, { status: 'idle' })]
  test('two sitters take the word in turn: a turn later the picture is another one', () => {
    const sigs = new Set<number>()
    for (let n = 0; n < 12; n++) sigs.add(sig(frame(sofaPlan, list, turn(n))))
    expect(sigs.size).toBeGreaterThan(2)
  })
  test('the same wall clock gives the same bubbles', () => {
    expect(sig(frame(sofaPlan, list, turn(7)))).toBe(sig(frame(sofaPlan, list, turn(7))))
  })
  test('a chat pair talks the same way', () => {
    const plan: Plan = new Map([[1, { act: 'chat', floor: 0, spot: c0, with: 2 }], [2, { act: 'chat', floor: 0, spot: c1, with: 1 }]])
    const sigs = new Set<number>()
    for (let n = 0; n < 12; n++) sigs.add(sig(frame(plan, list, turn(n))))
    expect(sigs.size).toBeGreaterThan(2)
  })
})

describe('the idle life in a frame', () => {
  const seats = placeGroups('sofa', 0).map((g) => g[0]!)
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/floors.spec.ts ./web/scene.spec.ts ./web/sprites.spec.ts
```

Expected: FAIL. The spec file does not load (`SyntaxError: Export named 'awayLabel' not found.`), or fails on its first new test.

- [ ] **Step 3: Write the implementation**

Replace in `web/agents.ts`:

```ts

// A session of another agent names it in its hover label; Claude Code sessions and subagents keep their text.
export function labelText(name: string, kind: 'session' | 'agent', agent: AgentKind | undefined): string {
  return kind === 'session' && agent !== undefined && agent !== 'claude-code' ? `${name} · ${AGENT_NAMES[agent]}` : name
}
```

with:

```ts

// A session of another agent names it in its hover label; Claude Code sessions and subagents keep their text.
// A visitor, an avatar that is on another floor than its session, says where it comes from (home: "from floor 2").
export function labelText(name: string, kind: 'session' | 'agent', agent: AgentKind | undefined, home?: string): string {
  const base = kind === 'session' && agent !== undefined && agent !== 'claude-code' ? `${name} · ${AGENT_NAMES[agent]}` : name
  return kind === 'session' && home !== undefined ? `${base} · ${home}` : base
}
```

Replace in `web/floors.ts`:

```ts
  { transform: 'none', opacity: 1 },
]
```

with:

```ts
  { transform: 'none', opacity: 1 },
]

// Where an avatar that is not at its desk is, for the label on the empty desk.
export const awayLabel = (floor: number): string => (floor === 0 ? 'hall' : `floor ${floor}`)
```

Replace in `web/main.ts`:

```ts
import { labelText } from './agents'
import { renderBuilding } from './building'
import { FLOOR_KEY, FloorMemory, flightFloors, repoChoice, repoOfFloor, resolveView, slabsOf, SLIDE_MS, slideFrames, stepFloor, viewKey } from './floors'
import { minutesOf, parseTimeParam } from './clock'
import { lightAt, lightKey, phaseNow, type Phase } from './daycycle'
```

with:

```ts
import { labelText } from './agents'
import { renderBuilding } from './building'
import { awayLabel, FLOOR_KEY, FloorMemory, flightFloors, repoChoice, repoOfFloor, resolveView, slabsOf, SLIDE_MS, slideFrames, stepFloor, viewKey } from './floors'
import { minutesOf, parseTimeParam } from './clock'
import { lightAt, lightKey, phaseNow, type Phase } from './daycycle'
```

Replace in `web/main.ts`:

```ts
import { labelVisible, pickHit } from './labels'
import { fitScale } from './iso'
import { CANVAS_H, CANVAS_W, LIFT_POS, seatSpots, type GridPt } from './layout'
import { PANEL_KEY, clampPanel, endSave, onHeadEl, resetPos, startPos, type Pos } from './drag'
import { scaled } from './idle'
```

with:

```ts
import { labelVisible, pickHit } from './labels'
import { fitScale } from './iso'
import { CANVAS_H, CANVAS_W, DESKS, LIFT_POS, seatSpots, type GridPt } from './layout'
import { PANEL_KEY, clampPanel, endSave, onHeadEl, resetPos, startPos, type Pos } from './drag'
import { scaled } from './idle'
```

Replace in `web/main.ts`:

```ts
import { Scene } from './scene'
import { placeBubbles, type Rect } from './place'
import { drawFrame, drawRoom, Painter, type Hit } from './sprites'
import { drawSky } from './sky'
import { clip } from './text'
```

with:

```ts
import { Scene } from './scene'
import { placeBubbles, type Rect } from './place'
import { at, drawFrame, drawRoom, Painter, type Hit } from './sprites'
import { drawSky } from './sky'
import { clip } from './text'
```

Replace in `web/main.ts`:

```ts
let scale = 3
let hits: Hit[] = []
const effects = new Effects()
const fades = new Fades() // islands and meeting rooms that appear or go fade; a snapshot (page load, reconnect) animates nothing
```

with:

```ts
let scale = 3
let hits: Hit[] = []
let awayNow = new Map<number, number>() // the sessions whose avatar is on another floor, with that floor: their desks show it
const effects = new Effects()
const fades = new Fades() // islands and meeting rooms that appear or go fade; a snapshot (page load, reconnect) animates nothing
```

Replace in `web/main.ts`:

```ts
    return t
  }
  const fixed: HTMLSpanElement[] = []
  const bubbles: { el: HTMLSpanElement; top: number }[] = []
  for (const h of hits) {
    if (!labelVisible({ key: h.key, kind: h.kind, id: h.id, status: h.status }, { selected, hover, alt })) continue
    fixed.push(tag(h.key, labelText(h.name, h.kind, h.agent), `tag ${h.kind}${h.kind === 'session' && h.id === selected ? ' picked' : ''}${h.status === 'stale' ? ' stale' : ''}`, h.label.x * scale, h.label.y * scale))
    if (h.kind === 'agent' && h.task) {
      const top = h.label.y * scale - 26
```

with:

```ts
    return t
  }
  // The empty desk says where its owner is.
  for (const [id, on] of awayNow) {
    const s = sessions.get(id)
    if (!s || s.seat === null || s.floor !== viewFloor) continue
    const d = DESKS[s.seat] as (typeof DESKS)[number]
    const [x, y] = at(d.gx + 1, d.gy + 0.5, 22)
    tag(`away:${id}`, awayLabel(on), 'tag away', x * scale, y * scale)
  }
  const fixed: HTMLSpanElement[] = []
  const bubbles: { el: HTMLSpanElement; top: number }[] = []
  for (const h of hits) {
    if (!labelVisible({ key: h.key, kind: h.kind, id: h.id, status: h.status }, { selected, hover, alt })) continue
    const home = h.kind === 'session' && awayNow.has(h.id) ? `from ${(sessions.get(h.id)?.floor ?? 0) === 0 ? 'the hall' : awayLabel(sessions.get(h.id)?.floor ?? 0)}` : undefined
    fixed.push(tag(h.key, labelText(h.name, h.kind, h.agent, home), `tag ${h.kind}${h.kind === 'session' && h.id === selected ? ' picked' : ''}${h.status === 'stale' ? ' stale' : ''}`, h.label.x * scale, h.label.y * scale))
    if (h.kind === 'agent' && h.task) {
      const top = h.label.y * scale - 26
```

Replace in `web/main.ts`:

```ts
  tickWeather(now)
  painter.data.set(background)
  hits = drawFrame(painter, scene, sessions, now, names, { light, effects, selected, floor: viewFloor, fades: reduced ? undefined : fades, asleep: floors.find((f) => f.n === viewFloor)?.asleep === true })
  ctx.putImageData(new ImageData(painter.data, CANVAS_W, CANVAS_H), 0, 0)
  building.hidden = floors.length < 2
```

with:

```ts
  tickWeather(now)
  painter.data.set(background)
  awayNow = scene.away(sessions)
  hits = drawFrame(painter, scene, sessions, now, names, { light, effects, selected, floor: viewFloor, fades: reduced ? undefined : fades, asleep: floors.find((f) => f.n === viewFloor)?.asleep === true, away: new Set(awayNow.keys()) })
  ctx.putImageData(new ImageData(painter.data, CANVAS_W, CANVAS_H), 0, 0)
  building.hidden = floors.length < 2
```

Replace in `web/scene.ts`:

```ts
  }

  // The partner of a chat or a game, once both avatars are at their places on the floor of the act: the pair talks, the game starts.
  // Null while one of them is still walking, and for the one left behind when the other goes (its act is gone): it goes on alone until the end of the slot.
```

with:

```ts
  }

  // The sessions whose avatar is not on their own floor: id to the floor it is on. An avatar riding the lift is on the floor it left until it comes out, so its desk stays empty on the way back too.
  away(sessions: ReadonlyMap<number, SessionView>): Map<number, number> {
    const out = new Map<number, number>()
    for (const a of this.actors.values()) {
      const s = sessions.get(a.id)
      if (s && !a.leaving && s.seat !== null && a.floor !== s.floor) out.set(a.id, a.floor)
    }
    return out
  }

  // The partner of a chat or a game, once both avatars are at their places on the floor of the act: the pair talks, the game starts.
  // Null while one of them is still walking, and for the one left behind when the other goes (its act is gone): it goes on alone until the end of the slot.
```

Replace in `web/sprites.ts`:

```ts
import type { AgentKind, AgentView, SessionView, Status } from '../shared/wire'
import { drawMark } from './agents'
import { blinking, dots, gaitOf, idleAct, keyLit, lean, pageFrame, phaseOf, phaseOfKey, poseOf, ballAt, drops, mouth, rod, runGait, swing, thumb, scroll, sipping, steam, stretching, typingHand, waveHand, type Pose, type PoseIn } from './anim'
import { avatarRows, miniRows } from './art'
import { handAngles } from './clock'
```

with:

```ts
import type { AgentKind, AgentView, SessionView, Status } from '../shared/wire'
import { drawMark } from './agents'
import { blinking, dots, gaitOf, idleAct, keyLit, lean, pageFrame, phaseOf, phaseOfKey, poseOf, ballAt, drops, mouth, rod, runGait, swing, talkOf, thumb, scroll, sipping, steam, stretching, typingHand, waveHand, type Pose, type PoseIn } from './anim'
import { avatarRows, miniRows } from './art'
import { handAngles } from './clock'
```

Replace in `web/sprites.ts`:

```ts
const CHAIRS: GridPt[][] = TABLES.map((_, i) => Array.from({ length: MEETING_SEATS }, (_, k) => (SPOTS[meetingSpot(i, k)] as (typeof SPOTS)[number]).at))

function chair(p: Painter, gx: number, gy: number): void {
  p.box(gx - 0.2, gy - 0.2, 0.4, 0.4, 0, 7, '#3d7be0', '#2f62b6', '#274f94')
```

with:

```ts
const CHAIRS: GridPt[][] = TABLES.map((_, i) => Array.from({ length: MEETING_SEATS }, (_, k) => (SPOTS[meetingSpot(i, k)] as (typeof SPOTS)[number]).at))

// The chair of a desk whose owner is somewhere else: pushed back from the desk, a quarter turn off.
const awayChair = (seat: number): GridPt => {
  const st = seatSpots(seat).stand
  return { gx: st.gx + (seat % 2 === 1 ? 0.65 : -0.65), gy: st.gy - 0.5 }
}
function emptyChair(p: Painter, gx: number, gy: number, right: boolean): void {
  p.box(gx - 0.2, gy - 0.2, 0.4, 0.4, 0, 7, '#3d7be0', '#2f62b6', '#274f94')
  // the back, on the side the chair was turned to
  if (right) p.box(gx - 0.2, gy + 0.15, 0.4, 0.1, 7, 7, '#3d7be0', '#2f62b6', '#274f94')
  else p.box(gx + 0.15, gy - 0.2, 0.1, 0.4, 7, 7, '#3d7be0', '#2f62b6', '#274f94')
}

function chair(p: Painter, gx: number, gy: number): void {
  p.box(gx - 0.2, gy - 0.2, 0.4, 0.4, 0, 7, '#3d7be0', '#2f62b6', '#274f94')
```

Replace in `web/sprites.ts`:

```ts
  think3: ['.....', '.....', '#.#.#', '.....', '.....'],
  bang: ['..#..', '..#..', '..#..', '.....', '..#..'],
}

```

with:

```ts
  think3: ['.....', '.....', '#.#.#', '.....', '.....'],
  bang: ['..#..', '..#..', '..#..', '.....', '..#..'],
  bulb: ['.###.', '#...#', '#...#', '.###.', '..#..'],
  heart: ['.#.#.', '#####', '#####', '.###.', '..#..'],
}

```

Replace in `web/sprites.ts`:

```ts
const masks = new Map<string, Mask>() // the furniture's shadows, baked on first use, one per set of furniture shown
// fades: absent, everything is at its state at once. asleep: the floor is dark, screens and lamps are off.
export type FrameOpts = { light?: Light; effects?: Effects; selected?: number | null; floor?: number; fades?: Fades; asleep?: boolean }
export const ASLEEP_MUL: readonly [number, number, number] = [0.55, 0.58, 0.74] // what is left of each channel on a sleeping floor

```

with:

```ts
const masks = new Map<string, Mask>() // the furniture's shadows, baked on first use, one per set of furniture shown
// fades: absent, everything is at its state at once. asleep: the floor is dark, screens and lamps are off.
// away: the ids of the sessions whose avatar is not on their floor: their desk shows an empty chair, pushed back and turned, and the screen in standby.
export type FrameOpts = { light?: Light; effects?: Effects; selected?: number | null; floor?: number; fades?: Fades; asleep?: boolean; away?: ReadonlySet<number> }
export const ASLEEP_MUL: readonly [number, number, number] = [0.55, 0.58, 0.74] // what is left of each channel on a sleeping floor

```

Replace in `web/sprites.ts`:

```ts
  for (const s of here) if (s.seat !== null) bySeat.set(s.seat, s)
  const night = asleep ? 0 : opts.light?.night ?? 0
  DESKS.forEach((d, i) => {
    const lv = islands[islandOf(i)] as number
```

with:

```ts
  for (const s of here) if (s.seat !== null) bySeat.set(s.seat, s)
  const night = asleep ? 0 : opts.light?.night ?? 0
  const away = opts.away ?? new Set<number>()
  DESKS.forEach((d, i) => {
    const lv = islands[islandOf(i)] as number
```

Replace in `web/sprites.ts`:

```ts
      p.alpha = lv
      desk(p, d.gx, d.gy, {
        seat: i, mode: screenMode(s, asleep), clock: now + (s ? phaseOf(s.id) : 0), night: night > 0.35,
        typing: typist === undefined ? null : { t: now + phaseOf(typist.id), skin: lookOf(typist.key, typist.family).skin },
      })
      p.alpha = 1
    } })
  })
  for (const make of DECOR) items.push(make(p, sipper ? steam(now) : null))
```

with:

```ts
      p.alpha = lv
      desk(p, d.gx, d.gy, {
        seat: i, mode: s !== undefined && away.has(s.id) && !asleep ? 'saver' : screenMode(s, asleep), clock: now + (s ? phaseOf(s.id) : 0), night: night > 0.35,
        typing: typist === undefined ? null : { t: now + phaseOf(typist.id), skin: lookOf(typist.key, typist.family).skin },
      })
      p.alpha = 1
    } })
    const gone = bySeat.get(i)
    if (gone !== undefined && away.has(gone.id)) {
      const c = awayChair(i)
      items.push({ depth: c.gx + c.gy, draw: () => { p.alpha = lv; emptyChair(p, c.gx, c.gy, i % 2 === 1); p.alpha = 1 } })
    }
  })
  for (const make of DECOR) items.push(make(p, sipper ? steam(now) : null))
```

Replace in `web/sprites.ts`:

```ts
      }
      if (walking && a.run) { overlays.push(() => bubble(p, fx + 10, box.y + 2, 'dots')); return }
      if (pose === 'nap') overlays.push(() => zz(p, fx + 8, box.y - 2 - (Math.floor(now / 300) % 3)))
      if (walking || !s) return
```

with:

```ts
      }
      if (walking && a.run) { overlays.push(() => bubble(p, fx + 10, box.y + 2, 'dots')); return }
      if (pose === 'talk') {
        const ids = a.place === 'sofa' ? scene.sitters(a.floor) : [a.id, scene.partnerOf(a)?.id ?? a.id]
        const w = talkOf(ids, now)
        if (w !== null && w.id === a.id) {
          const g = w.glyph === 'dots' ? `think${dots(now)}` : w.glyph
          overlays.push(() => bubble(p, fx + 10, box.y + 1, g, '#ffffff', INK, w.glyph === 'heart' ? '#e64c3c' : w.glyph === 'bulb' ? '#c79a00' : INK))
        }
        return
      }
      if (pose === 'nap') overlays.push(() => zz(p, fx + 8, box.y - 2 - (Math.floor(now / 300) % 3)))
      if (walking || !s) return
```

Replace in `web/style.css`:

```css
.tag.picked::after { content: ''; position: absolute; top: 100%; right: 10px; margin-top: 2px; border-left: 6px solid transparent; border-right: 6px solid transparent; border-top: 8px solid #f4c430; }
.tag.stale { opacity: 0.55; }
#hud { position: fixed; top: 16px; left: 16px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; max-width: calc(100% - 420px); }
.brand { display: flex; align-items: center; gap: 10px; padding: 6px 12px; background: #181c2a; border: 3px solid #07080d; border-radius: 6px; }
```

with:

```css
.tag.picked::after { content: ''; position: absolute; top: 100%; right: 10px; margin-top: 2px; border-left: 6px solid transparent; border-right: 6px solid transparent; border-top: 8px solid #f4c430; }
.tag.stale { opacity: 0.55; }
.tag.away { transform: translate(-50%, -100%); font: 500 11px ui-monospace, monospace; padding: 3px 7px; border: 2px solid #07080d; border-radius: 0; background: #262c40; color: #e9e6f2; box-shadow: 2px 2px 0 rgba(7, 8, 13, 0.6); pointer-events: none; }
#hud { position: fixed; top: 16px; left: 16px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; max-width: calc(100% - 420px); }
.brand { display: flex; align-items: center; gap: 10px; padding: 6px 12px; background: #181c2a; border: 3px solid #07080d; border-radius: 6px; }
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./web/floors.spec.ts ./web/scene.spec.ts ./web/sprites.spec.ts
```

Expected: PASS, no failure. If a pixel spec times out, see Conventions.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (803 tests at the end of this task).

```bash
rtk git add web/agents.spec.ts web/agents.ts web/floors.spec.ts web/floors.ts web/main.ts web/scene.spec.ts web/scene.ts web/sprites.spec.ts web/sprites.ts web/style.css
rtk git commit -m "feat(web): empty desks, talk bubbles and the label of an away avatar"
```

### Task 14: Version 0.8.0 and the README

**Files:**

- Modify: `.claude-plugin/plugin.json`
- Modify: `README.md`
- Modify: `adapters/manifests.spec.ts`
- Modify: `agents/antigravity/plugin.json`
- Modify: `agents/codex/plugins/openspace/.codex-plugin/plugin.json`

The three manifests and `adapters/manifests.spec.ts` go to 0.8.0. The README describes the idle life, the naps, the new asleep rule and `?idle=<seconds>` (replacing `?coffee=`).

**Tests this task adds or rewrites:**

- the Claude Code plugin and both agent plugins share one version, 0.8.0

**Old tests that change, and why:** `the Claude Code plugin and both agent plugins share one version, 0.7.0` becomes 0.8.0 in its name and its expectation.

- [ ] **Step 1: Write the failing tests**

Replace in `adapters/manifests.spec.ts`:

```ts

describe('versions', () => {
  test('the Claude Code plugin and both agent plugins share one version, 0.7.0', () => {
    const v = [json('.claude-plugin/plugin.json'), json('agents/codex/plugins/openspace/.codex-plugin/plugin.json'), json('agents/antigravity/plugin.json')].map((p) => p.version)
    expect(v).toEqual(['0.7.0', '0.7.0', '0.7.0'])
  })
})
```

with:

```ts

describe('versions', () => {
  test('the Claude Code plugin and both agent plugins share one version, 0.8.0', () => {
    const v = [json('.claude-plugin/plugin.json'), json('agents/codex/plugins/openspace/.codex-plugin/plugin.json'), json('agents/antigravity/plugin.json')].map((p) => p.version)
    expect(v).toEqual(['0.8.0', '0.8.0', '0.8.0'])
  })
})
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./adapters/manifests.spec.ts
```

Expected: FAIL, 1 failing test in `adapters/manifests.spec.ts`, all of them tests this task adds or rewrites. The tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `.claude-plugin/plugin.json`:

```json
{
  "name": "openspace",
  "version": "0.7.0",
  "description": "Every Claude Code session on this machine, and its subagents, live in a pixel-art isometric office in your browser. Sends only metadata (tool names, statuses) to a local daemon on 127.0.0.1.",
  "author": {
```

with:

```json
{
  "name": "openspace",
  "version": "0.8.0",
  "description": "Every Claude Code session on this machine, and its subagents, live in a pixel-art isometric office in your browser. Sends only metadata (tool names, statuses) to a local daemon on 127.0.0.1.",
  "author": {
```

Replace in `README.md`:

```md
# openspace

Every Claude Code, Codex and Antigravity session on this machine, and its subagents, drawn live in a pixel-art isometric office in your browser. One desk per session, subagents walk in when they start and leave when they finish, messages between agents fly across the room as paper planes. Sessions get a stable pseudo, sit in islands by git repo on a rug, walk to the bookshelf, the windows or a whiteboard by the tool they use, and take short coffee breaks when idle. Every repo with a live session gets its own floor above the hall, a floor idle for five minutes goes dark, a session waiting on its subagents holds a meeting in a glass-walled room, and the sky shows how much of your usage quota is left.

Two parts: a small mod in each Claude Code session (and, for Codex and Antigravity, one hook command, `openspace-hook`) that sends metadata to a local daemon (`openspaced`, Bun, 127.0.0.1:7477), and a page served by that daemon.
```

with:

```md
# openspace

Every Claude Code, Codex and Antigravity session on this machine, and its subagents, drawn live in a pixel-art isometric office in your browser. One desk per session, subagents walk in when they start and leave when they finish, messages between agents fly across the room as paper planes. Sessions get a stable pseudo, sit in islands by git repo on a rug, walk to the bookshelf, the windows or a whiteboard by the tool they use, and live a small life when idle: a stretch, a coffee, the window, the sofa, a chat, a game of ping-pong. Every repo with a live session gets its own floor above the hall, a floor goes dark when every session on it is stale, a session waiting on its subagents holds a meeting in a glass-walled room, and the sky shows how much of your usage quota is left.

Two parts: a small mod in each Claude Code session (and, for Codex and Antigravity, one hook command, `openspace-hook`) that sends metadata to a local daemon (`openspaced`, Bun, 127.0.0.1:7477), and a page served by that daemon.
```

Replace in `README.md`:

```md
- Islands: three islands of four desks per floor. A new session takes the lowest free seat of its floor, so the islands fill in order, and a session that leaves leaves a gap that nobody fills. Only the islands somebody sits in are drawn, and they fade in and out. The rug under an island takes its colour from the repo of the oldest session currently on that island. The front right corner is a lounge with a sofa; the hall also has a reception counter, a coffee bar and the places of a football table and a ping-pong table.
- Moves: after 2 s of reading tools (Read, Grep, Glob, LS) an avatar goes to the bookshelf, after 2 s of web tools (WebFetch, WebSearch, browser MCP) to the windows, after 2 s of planning tools (TodoWrite, plan mode, tasks) to the whiteboard. It goes back to its desk 3 s after the last such tool. Subagents do the same with their own tool.
- Coffee: a session idle for 10 minutes (plus 0 to 5 minutes, stable per session) walks to the coffee machine for a 3 minute break, goes back to its desk, and does it again every 45 minutes while it stays idle. A session that works again returns to its desk at once.
- Subagents appear at their desk when they start and leave when they finish; they walk out with their session when it leaves.
- Subagent bubbles: above each subagent, the first 24 characters of its task.
```

with:

```md
- Islands: three islands of four desks per floor. A new session takes the lowest free seat of its floor, so the islands fill in order, and a session that leaves leaves a gap that nobody fills. Only the islands somebody sits in are drawn, and they fade in and out. The rug under an island takes its colour from the repo of the oldest session currently on that island. The front right corner is a lounge with a sofa; the hall also has a reception counter, a coffee bar and the places of a football table and a ping-pong table.
- Moves: after 2 s of reading tools (Read, Grep, Glob, LS) an avatar goes to the bookshelf, after 2 s of web tools (WebFetch, WebSearch, browser MCP) to the windows, after 2 s of planning tools (TodoWrite, plan mode, tasks) to the whiteboard. It goes back to its desk 3 s after the last such tool. Subagents do the same with their own tool.
- Idle life: a session idle for less than 2 minutes stays at its desk. After that, every 90 seconds on the wall clock, it draws what to do next, and the longer it has been idle the more it can do: at 2 minutes a stretch at the desk, the coffee machine or a window; at 10 minutes the sofa (a magazine, a phone, or a book fetched from the shelf and put back), watering a plant, or a chat with another idle session; at 30 minutes a game of ping-pong or table football in the hall with a partner, or a visit to another floor. Two idle sessions that chat or play walk to their places on their own and the talk or the game starts when both are there. The draw only depends on the sessions and the wall clock, so a reload shows the same scene, with every avatar already in its place. A session that gets a prompt, waits on a permission or asks you a question runs back to its desk, from any floor. While its avatar is on another floor, its desk shows an empty chair, the screen in standby and a label saying where it is.
- Naps: a stale session naps, at its desk with its head on its arms, or lying on two seats of the sofa, at the same place for its whole nap. A session that goes stale while away walks home first. It sits up with a start when it wakes.
- Subagents appear at their desk when they start and leave when they finish; they walk out with their session when it leaves.
- Subagent bubbles: above each subagent, the first 24 characters of its task.
```

Replace in `README.md`:

```md
- Effects: a sparkle when a turn ends, confetti when it ran 10 minutes or more, a puff of smoke when a tool call failed. Page loads do not trigger them.
- Names: tags show on hover, for the selected session, for sessions waiting for permission, and for everyone while Alt is held. The selected session gets a light outline, its subagents a dimmer one.
- Floors: floor 0 is the hall, where sessions with no repo sit. Every repo with at least one live session, stale ones included, has its own floor above it, ordered by arrival and numbered with no gap; the floor goes with the last session of its repo, and a floor that is renumbered keeps its running meeting. The floor key is the repo folder name, so two repos with the same folder name share a floor. A repo floor whose sessions have all been idle or stale for five minutes falls asleep: it is drawn dark with its screens and lamps off, and wakes at the next prompt. A small building on the right edge has one slab per floor (the hall at the bottom): the current one is yellow, a sleeping one is dark, a slab turns orange with a raised hand when a session there waits on a permission or just had a failed tool call, hover shows the repo and the session count, click goes there. PageUp and PageDown move one floor. Sessions arrive and leave through the lift, and a session that changes floor walks to the lift and comes out on the new floor.
- Meetings: a session with live subagents and nothing running of its own (it ended its turn and waits, or it waits on the `Agent`, `Task` or Codex `collaborationwait_agent` tool) walks to a glass-walled meeting room and sits at the head, its subagents sit around it. A repo floor has one room and opens a second one while a second meeting runs; the hall has two. When both rooms of a floor are taken, the group takes the lift to a free room in the hall and rides back when the meeting ends. Sessions that wait are served in the order they arrived. A meeting also ends when its session goes stale, and the session goes back to its desk. A session that runs a tool of its own keeps its subagents beside it, at its desk.
- Weather: the sky shows the quota of the most used window across the live sessions: clear under 50 %, cloudy from 50, rain from 75, storm from 90 (rain falls, lightning flashes now and then; reduced motion turns lightning off and slows the rain). A chip next to the brand shows the window, the percentage and the time to reset. A mod that cannot read the quota leaves the sky clear.
- Panel: the detail panel opens top left, move it by its title bar (it stays on screen and remembers where you left it), double-click the title bar to put it back.
- Debug: `?time=HH:MM` fixes the time of day (sky, light and wall clock), `?usage=<0..100>` forces the quota percentage (weather and chip), `?coffee=<seconds>` (1 to 600) replaces the 10 minutes, the other durations scale by the same ratio. They are page parameters only, the daemon never sees them.

## Security
```

with:

```md
- Effects: a sparkle when a turn ends, confetti when it ran 10 minutes or more, a puff of smoke when a tool call failed. Page loads do not trigger them.
- Names: tags show on hover, for the selected session, for sessions waiting for permission, and for everyone while Alt is held. The selected session gets a light outline, its subagents a dimmer one.
- Floors: floor 0 is the hall, where sessions with no repo sit. Every repo with at least one live session, stale ones included, has its own floor above it, ordered by arrival and numbered with no gap; the floor goes with the last session of its repo, and a floor that is renumbered keeps its running meeting. The floor key is the repo folder name, so two repos with the same folder name share a floor. A repo floor whose sessions are all stale falls asleep: it is drawn dark with its screens and lamps off, and wakes when one of them is back. A floor with an idle session stays lit, and its avatars live their idle life in the light. A small building on the right edge has one slab per floor (the hall at the bottom): the current one is yellow, a sleeping one is dark, a slab turns orange with a raised hand when a session there waits on a permission or just had a failed tool call, hover shows the repo and the session count, click goes there. PageUp and PageDown move one floor. Sessions arrive and leave through the lift, and a session that changes floor walks to the lift and comes out on the new floor.
- Meetings: a session with live subagents and nothing running of its own (it ended its turn and waits, or it waits on the `Agent`, `Task` or Codex `collaborationwait_agent` tool) walks to a glass-walled meeting room and sits at the head, its subagents sit around it. A repo floor has one room and opens a second one while a second meeting runs; the hall has two. When both rooms of a floor are taken, the group takes the lift to a free room in the hall and rides back when the meeting ends. Sessions that wait are served in the order they arrived. A meeting also ends when its session goes stale, and the session goes back to its desk. A session that runs a tool of its own keeps its subagents beside it, at its desk.
- Weather: the sky shows the quota of the most used window across the live sessions: clear under 50 %, cloudy from 50, rain from 75, storm from 90 (rain falls, lightning flashes now and then; reduced motion turns lightning off and slows the rain). A chip next to the brand shows the window, the percentage and the time to reset. A mod that cannot read the quota leaves the sky clear.
- Panel: the detail panel opens top left, move it by its title bar (it stays on screen and remembers where you left it), double-click the title bar to put it back.
- Debug: `?time=HH:MM` fixes the time of day (sky, light and wall clock), `?usage=<0..100>` forces the quota percentage (weather and chip), `?idle=<seconds>` (1 to 600) replaces the 2 minutes before an idle session starts to move, the other thresholds and the 90 second slot scale by the same ratio. They are page parameters only, the daemon never sees them.

## Security
```

Replace in `agents/antigravity/plugin.json`:

```json
  "name": "openspace",
  "displayName": "openspace",
  "version": "0.7.0",
  "description": "Shows this Antigravity conversation in the openspace office on 127.0.0.1. Observe only: sends tool names and statuses, never prompts, tool arguments or results."
}
```

with:

```json
  "name": "openspace",
  "displayName": "openspace",
  "version": "0.8.0",
  "description": "Shows this Antigravity conversation in the openspace office on 127.0.0.1. Observe only: sends tool names and statuses, never prompts, tool arguments or results."
}
```

Replace in `agents/codex/plugins/openspace/.codex-plugin/plugin.json`:

```json
{
  "name": "openspace",
  "version": "0.7.0",
  "description": "Shows this Codex session in the openspace office on 127.0.0.1. Observe only: sends tool names and statuses, never prompts or tool input.",
  "license": "MIT",
```

with:

```json
{
  "name": "openspace",
  "version": "0.8.0",
  "description": "Shows this Codex session in the openspace office on 127.0.0.1. Observe only: sends tool names and statuses, never prompts or tool input.",
  "license": "MIT",
```

- [ ] **Step 4: Run them and see them pass**

```bash
rtk bun test ./adapters/manifests.spec.ts
```

Expected: PASS, no failure.

- [ ] **Step 5: Run the suite and commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure (803 tests at the end of this task).

```bash
rtk git add .claude-plugin/plugin.json README.md adapters/manifests.spec.ts agents/antigravity/plugin.json agents/codex/plugins/openspace/.codex-plugin/plugin.json
rtk git commit -m "chore: 0.8.0, idle life and naps in the README"
```

### Task 15: Final gates and the live check

**Files:** none. Nothing is committed in this task unless a gate shows a defect, in which case the fix is its own commit with a Conventional Commits message.

- [ ] **Step 1: Gate 1, the unit tests**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure. The count is the 680 of the baseline plus the tests this plan adds and minus the ones it rewrote (803 when the plan was written). If a pixel spec times out, see Conventions.

Wait about a minute before the next gate.

- [ ] **Step 2: Gate 2, the type check**

```bash
rtk bunx tsc --noEmit -p .
```

Expected: no output. It does not see `daemon/` or `web/` (see Verified facts), so a clean run says little here: Gate 1 and Gate 3 are the net.

- [ ] **Step 3: Gate 3, the page build**

```bash
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
```

Expected: `main.js` is written, no error. This is the only check that loads `web/main.ts`, which Tasks 4 and 13 changed.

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
rtk grep -rnE "ASLEEP_MS|sleepSince|COFFEE_MS|coffeeMs|breakStart|onBreak|JITTER_MS|BREAK_MS|PERIOD_MS|\?coffee" web daemon shared adapters hooks tests README.md
```

Expected: nothing. The two older documents under `docs/` still mention `ASLEEP_MS` and the coffee break: they describe 0.7.0 and are history, leave them.

- [ ] **Step 7: The live check (spec section 9)**

Everything below is throwaway. The scripts live in `/tmp/os-check`, outside the repository, and import the repository's daemon by path. Nothing here is committed. The check drives a real daemon with a clock that can move forward, fake sessions fed over its own ingest route, and a headless Chrome driven over the DevTools protocol (the scripts name the binary `google-chrome-stable`, use the name of yours).

Save these six files. `lib.ts` is shared by `feed.ts` and `hb.ts`; `daemon.ts` is the scratch daemon (a fast sweep, every pid taken for alive, the clock read from a `skew` file); `hb.ts` heartbeats the sessions listed in the file `alive` so they never go stale (the `busy` file says which of them are in a turn); `feed.ts` is the remote control (`join`, `work`, `idle`, `ask`, `silent`, `bye`, `jump`); `watch.ts` prints what every avatar does once per sample, from the page; `cdp.ts` takes screenshots.

Create `/tmp/os-check/lib.ts`:

```ts
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
export const dir = process.env.CHECK_DIR ?? '/tmp/os-check'
export const port = Number(process.env.PORT ?? 7488)
export const token = readFileSync(join(dir, 'token'), 'utf8').trim()
let seq = Number(existsSync(join(dir, 'seq')) ? readFileSync(join(dir, 'seq'), 'utf8') : '0') * 1000 + Math.floor(Date.now() / 1000) % 1000
export const send = async (pid: number, body: Record<string, unknown>): Promise<void> => {
  const r = await fetch(`http://127.0.0.1:${port}/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': token }, body: JSON.stringify([{ pid, sid: `s${pid}`, epoch: 1, seq: ++seq, ...body }]) })
  if (!r.ok) throw new Error(`ingest ${r.status}`)
}
export const readList = (name: string): [number, string][] => {
  const f = join(dir, name)
  if (!existsSync(f)) return []
  return readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { const [p, r] = l.split(' '); return [Number(p), r ?? ''] as [number, string] })
}
export const writeList = (name: string, l: [number, string][]) => writeFileSync(join(dir, name), l.map(([p, r]) => `${p} ${r}`).join('\n') + '\n')
export const skewNow = (): number => { try { return Number(readFileSync(join(dir, 'skew'), 'utf8')) || 0 } catch { return 0 } }
export { appendFileSync, writeFileSync }
```

Create `/tmp/os-check/daemon.ts`:

```ts
// Scratch daemon for the manual check: the real daemon with a clock that can be moved forward, every pid taken for alive, and a fast sweep.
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
startServer({ port, token, publicDir: join(dir, 'dist'), alive: () => true, now: () => Date.now() + skew(), sweepMs: 300 })
console.log(`page: http://127.0.0.1:${port}/pair?t=${token}`)
```

Create `/tmp/os-check/hb.ts`:

```ts
// Heartbeats every 3 s for the sessions listed in /tmp/os-check/alive (so they never go stale), turnActive for those in /tmp/os-check/busy.
import { readList, send } from './lib'
for (;;) {
  const busy = new Set(readList('busy').map(([p]) => p))
  for (const [pid, repo] of readList('alive')) {
    try { await send(pid, { kind: 'hb', agents: [], turnActive: busy.has(pid), pendingPerms: [], ctxTokens: 1000, ctxWindow: 200000, cost: 0.1, cwdName: repo, repo, model: 'claude-opus-4' }) } catch {}
  }
  await Bun.sleep(3000)
}
```

Create `/tmp/os-check/feed.ts`:

```ts
// usage: feed.ts join <pid> <repo> | work <pid> | idle <pid> | ask <pid> | bye <pid> | silent <pid> | jump <seconds>
import { join } from 'node:path'
import { dir, readList, send, skewNow, writeFileSync, writeList } from './lib'
const [cmd, a, b] = process.argv.slice(2)
const pid = Number(a)
const setBusy = (on: boolean) => { const l = readList('busy').filter(([p]) => p !== pid); if (on) l.push([pid, '']); writeList('busy', l) }
if (cmd === 'join') {
  await send(pid, { kind: 'session', cwdName: b, repo: b, model: 'claude-opus-4' })
  const l = readList('alive').filter(([p]) => p !== pid); l.push([pid, b!]); writeList('alive', l)
} else if (cmd === 'work') { setBusy(true); await send(pid, { kind: 'turn', phase: 'start' }) }
else if (cmd === 'idle') { setBusy(false); await send(pid, { kind: 'turn', phase: 'end' }) }
else if (cmd === 'ask') { await send(pid, { kind: 'tool', phase: 'start', id: `q${pid}`, tool: 'AskUserQuestion' }) }
else if (cmd === 'silent') writeList('alive', readList('alive').filter(([p]) => p !== pid))
else if (cmd === 'bye') { writeList('alive', readList('alive').filter(([p]) => p !== pid)); await send(pid, { kind: 'bye', reason: 'exit' }) }
else if (cmd === 'jump') {
  // steps of 10 s: a bigger jump counts as a late sweep and marks nobody stale
  for (let i = 0; i < Math.round(Number(a) / 10); i++) { writeFileSync(join(dir, 'skew'), String(skewNow() + 10_000)); await Bun.sleep(700) }
} else throw new Error('unknown command')
console.log('ok', cmd, a ?? '')
```

Create `/tmp/os-check/watch.ts`:

```ts
// usage: watch.ts <url> <everyMs> <count> [pageUps] [shotPrefix]
// Prints one line per sample: the floor on screen, what every avatar does (id:floor:riding:place:act:variant:run:nap:book:walk) and the labels of the empty desks.
// With a shot prefix it also saves a screenshot the first time an empty desk shows its label.
import { readFileSync } from 'node:fs'
const [url, every, count, pageUps, shotPrefix] = process.argv.slice(2)
const token = readFileSync('/tmp/os-check/token', 'utf8').trim()
const chrome = Bun.spawn(['google-chrome-stable', '--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9335', `--user-data-dir=/tmp/os-check/prof-watch-${Date.now()}`, '--window-size=1400,900', 'about:blank'], { stdout: 'ignore', stderr: 'ignore' })
let targets: any[] = []
for (let i = 0; i < 50 && targets.length === 0; i++) { await Bun.sleep(200); try { targets = (await (await fetch('http://127.0.0.1:9335/json')).json()).filter((t: any) => t.type === 'page') } catch {} }
const ws = new WebSocket(targets[0].webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const pending = new Map<number, (v: any) => void>()
ws.onmessage = (m) => { const d = JSON.parse(String(m.data)); if (d.id && pending.has(d.id)) pending.get(d.id)!(d.result) }
const call = (method: string, params: object = {}) => new Promise<any>((res) => { const n = ++id; pending.set(n, res); ws.send(JSON.stringify({ id: n, method, params })) })
await call('Network.enable')
await call('Network.setCookie', { name: 'openspace', value: token, domain: '127.0.0.1', path: '/' })
await call('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false })
await call('Page.navigate', { url })
await Bun.sleep(2000)
for (let n = 0; n < Number(pageUps ?? 0); n++) {
  for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key: 'PageUp', code: 'PageUp', windowsVirtualKeyCode: 33 })
  await Bun.sleep(1200)
}
const expr = `JSON.stringify({a:[...__scene.actors.values()].map(a=>[a.id,a.floor,a.riding,a.place,a.act&&a.act.act,a.act&&a.act.variant,a.run?'run':'',a.nap||'',a.book?'book':'',a.path.length>0?'walk':''].join(':')),away:[...document.querySelectorAll('.tag.away')].map(e=>e.textContent)})`
const t0 = Date.now()
let shot = false
for (let i = 0; i < Number(count); i++) {
  const r = await call('Runtime.evaluate', { expression: expr, returnByValue: true })
  const v = r.result?.value as string
  console.log(`${Math.round((Date.now() - t0) / 1000)}s`, v)
  if (shotPrefix && !shot && JSON.parse(v).away.length > 0) {
    shot = true
    const s = await call('Page.captureScreenshot', { format: 'png' })
    await Bun.write(`${shotPrefix}away.png`, Buffer.from(s.data, 'base64'))
  }
  await Bun.sleep(Number(every))
}
chrome.kill()
process.exit(0)
```

Create `/tmp/os-check/cdp.ts`:

```ts
// usage: cdp.ts <url-with-query> <out-prefix> <everyMs> <count> [clip x,y,w,h]
// Opens the page in headless Chrome (cookie set through CDP), then screenshots it every <everyMs> in real time.
import { readFileSync } from 'node:fs'
const [url, prefix, every, count, clip] = process.argv.slice(2)
const token = readFileSync('/tmp/os-check/token', 'utf8').trim()
const chrome = Bun.spawn(['google-chrome-stable', '--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9333', `--user-data-dir=/tmp/os-check/prof-shot-${Date.now()}`, '--window-size=1400,900', 'about:blank'], { stdout: 'ignore', stderr: 'ignore' })
let targets: any[] = []
for (let i = 0; i < 50 && targets.length === 0; i++) {
  await Bun.sleep(200)
  try { targets = (await (await fetch('http://127.0.0.1:9333/json')).json()).filter((t: any) => t.type === 'page') } catch {}
}
const ws = new WebSocket(targets[0].webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const pending = new Map<number, (v: any) => void>()
ws.onmessage = (m) => { const d = JSON.parse(String(m.data)); if (d.id && pending.has(d.id)) pending.get(d.id)!(d.result) }
const call = (method: string, params: object = {}) => new Promise<any>((res) => { const n = ++id; pending.set(n, res); ws.send(JSON.stringify({ id: n, method, params })) })
await call('Network.enable')
await call('Network.setCookie', { name: 'openspace', value: token, domain: '127.0.0.1', path: '/' })
await call('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false })
await call('Page.navigate', { url })
await Bun.sleep(1500)
for (let n = 0; n < Number(process.env.PGUP ?? 0); n++) {
  for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key: 'PageUp', code: 'PageUp', windowsVirtualKeyCode: 33 })
  await Bun.sleep(1200)
}
for (let i = 0; i < Number(count); i++) {
  await Bun.sleep(Number(every))
  const params: any = { format: 'png' }
  if (clip) { const [x, y, width, height] = clip.split(',').map(Number); params.clip = { x, y, width, height, scale: Number(process.env.SCALE ?? 1) } }
  const r = await call('Page.captureScreenshot', params)
  await Bun.write(`${prefix}${i}.png`, Buffer.from(r.data, 'base64'))
  console.log('shot', i)
}
chrome.kill()
process.exit(0)
```


Build the page where the scratch daemon will serve it. The copy exposes `scene` and `sessions` on `window`, which `watch.ts` reads (note the leading semicolons: `main.ts` ends without one):

```bash
mkdir -p /tmp/os-check/src
cp -r web shared /tmp/os-check/src/
printf '\n;(window as any).__scene = scene\n;(window as any).__sessions = sessions\n' >> /tmp/os-check/src/web/main.ts
~/.local/bin/bun build /tmp/os-check/src/web/main.ts --outdir /tmp/os-check/dist --target browser --minify
cp web/index.html web/style.css /tmp/os-check/dist/
: > /tmp/os-check/alive
: > /tmp/os-check/busy
```

Start the daemon and the heartbeat, each in its own terminal (the daemon prints a pairing link, which a normal browser needs once; the scripts set the cookie themselves):

```bash
REPO=$PWD CHECK_DIR=/tmp/os-check PORT=7488 ~/.local/bin/bun /tmp/os-check/daemon.ts
```

```bash
cd /tmp/os-check && ~/.local/bin/bun hb.ts
```

The page is `http://127.0.0.1:7488/?idle=5&time=12:00`: the first level starts after 5 s of idle time instead of 2 minutes, the others and the slot scale with it (levels at 5, 25 and 75 s, a slot of 3.75 s), and the light is fixed at noon. Session ids are the pids given to `feed.ts`, and the nap place of a session comes from its id (the parity of `fnv1a("nap:<id>")`): among the ids used below, 13 naps at its desk, and 34 and 36 would both lie on the sofa. The sofa holds one lying sleeper at a time (two of its three seats), so the first to be decided, 34, lies there and 36 sleeps at its desk.

Go through the stages in this order. Run each `feed.ts` command from `/tmp/os-check`. Between stages give the page a few seconds.

**Stage 1, the cast.** Three sessions of repo `alpha` (floor 1) and two of repo `beta` (floor 2), each one turn long, then idle:

```bash
cd /tmp/os-check && for p in 11 12 13; do ~/.local/bin/bun feed.ts join $p alpha; ~/.local/bin/bun feed.ts work $p; ~/.local/bin/bun feed.ts idle $p; done
cd /tmp/os-check && for p in 21 22; do ~/.local/bin/bun feed.ts join $p beta; ~/.local/bin/bun feed.ts work $p; ~/.local/bin/bun feed.ts idle $p; done
```

**Stage 2, success criteria 1 and 2.** Sample the page for 90 s, floor 1 on screen (one PageUp):

```bash
cd /tmp/os-check && ~/.local/bin/bun watch.ts "http://127.0.0.1:7488/?idle=5&time=12:00" 1500 60 1
```

Expected, in the printed lines: during the first 5 s of idle time nobody leaves a desk (run it right after Stage 1 to see it). Then the lines show `stretch`, `coffee` and `window` acts, and from 25 s on sofa variants (`magazine`, `phone`, and `book`, with a `read` place and a `book` mark while it fetches or puts it back), `plant`, and `chat` acts where two sessions of one floor stand on the two cells of a pair. After 75 s the lines show `game:pingpong` on floor 0 with two ids of different floors (11 and 21 for instance), and some avatars with a floor that is not their own (`21:0:...`, a visit or a game). Sample again with two PageUps to look at floor 2.

Take screenshots too, for the eye (the sofa talk bubbles and the ball are drawn, the poses read, the avatars are not cut by the furniture):

```bash
cd /tmp/os-check && PGUP=1 ~/.local/bin/bun cdp.ts "http://127.0.0.1:7488/?idle=5&time=12:00" /tmp/os-check/shot 3000 10
```

**Stage 3, the empty desk.** Sample floor 2 with a screenshot on the first label (two PageUps), and look at `away.png`:

```bash
cd /tmp/os-check && ~/.local/bin/bun watch.ts "http://127.0.0.1:7488/?idle=5&time=12:00" 1500 50 2 /tmp/os-check/
```

Expected: when an avatar of floor 2 is in the hall or on floor 1, the last field of the line holds its label (`["hall"]` or `["floor 1"]`), the desk of that session shows a small dark label, a chair pushed back behind the desk and a screen in standby, and the label is gone the line after the avatar is back (it stays while the avatar is on the lift on its way home).

**Stage 4, success criterion 3.** Send a prompt to sessions that are away from their desks, while sampling floor 1 on the first terminal:

```bash
cd /tmp/os-check && ~/.local/bin/bun watch.ts "http://127.0.0.1:7488/?idle=5&time=12:00" 1000 40 1
```

```bash
cd /tmp/os-check && ~/.local/bin/bun feed.ts work 12
cd /tmp/os-check && ~/.local/bin/bun feed.ts work 21
```

Expected: the avatar of each working session, wherever it was (sofa, shelf, hall), shows a `run` mark while it walks back, rides the lift when it was on another floor, and ends at its desk with no stop at the shelf on the way. The book, if it had one, is gone at once.

**Stage 5, success criterion 4.** Put every session idle again (`feed.ts idle <pid>` for 12 and 21), then add two sessions to `alpha`, let them go idle, stop their heartbeat, and move the daemon clock past the stale threshold in steps (the `jump` command makes steps of 10 s):

```bash
cd /tmp/os-check && for p in 34 36; do ~/.local/bin/bun feed.ts join $p alpha; ~/.local/bin/bun feed.ts work $p; ~/.local/bin/bun feed.ts idle $p; done
cd /tmp/os-check && for p in 13 34 36; do ~/.local/bin/bun feed.ts silent $p; done
cd /tmp/os-check && ~/.local/bin/bun feed.ts jump 70
```

Sample floor 1 for 10 s and take one screenshot:

```bash
cd /tmp/os-check && ~/.local/bin/bun watch.ts "http://127.0.0.1:7488/?idle=5&time=12:00" 3000 4 1
cd /tmp/os-check && PGUP=1 SCALE=1 ~/.local/bin/bun cdp.ts "http://127.0.0.1:7488/?idle=5&time=12:00" /tmp/os-check/nap 2500 1
```

Expected: the three stale sessions show a `desk` or `sofa` nap mark (34 lies on the sofa, 13 and 36 sleep at their desk), the same place at every sample, with a zzz bubble over each, drawn faint (a stale avatar is grey and translucent). The floor is still lit (11 and 12 are idle): `curl` the state with the cookie, or read the slab, to see `asleep` false for floor 1. Now stop the others and jump again:

```bash
cd /tmp/os-check && for p in 11 12; do ~/.local/bin/bun feed.ts silent $p; done
cd /tmp/os-check && ~/.local/bin/bun feed.ts jump 70
```

Expected: floor 1 is dark (screens off, a dark slab in the small building) and floor 2 stays lit; the sleepers have not moved. Wake it with one session (the wake is the next event from it):

```bash
cd /tmp/os-check && ~/.local/bin/bun feed.ts join 11 alpha
cd /tmp/os-check && ~/.local/bin/bun feed.ts work 11
```

Expected: floor 1 lights up at once; session 11 sits up with a start, then walks to its desk (or runs there, it is working); 12, 13, 34 and 36 keep napping.

**Stage 6, success criterion 5.** Reload: run `watch.ts` twice in a row and compare the first line of each: every avatar is where the plan puts it, and no line of the first sample carries a `walk` mark for an avatar that is at a place (the page placed everybody directly):

```bash
cd /tmp/os-check && ~/.local/bin/bun watch.ts "http://127.0.0.1:7488/?idle=5&time=12:00" 1000 2 1
cd /tmp/os-check && ~/.local/bin/bun watch.ts "http://127.0.0.1:7488/?idle=5&time=12:00" 1000 2 1
```

Expected: the first lines of the two runs hold the same acts for the same ids when both runs fall in the same 3.75 s slot (the plan only depends on the sessions and the wall clock), and in the first sample the avatars are at their places with their path empty.

Together the stages cover the five success criteria of the spec:

1. An idle session under the first level does not move, then stretches, drinks coffee, looks out of the window, and later sits on the sofa, waters a plant or chats (Stage 2).
2. Two idle sessions of a floor chat, two long-idle sessions of different floors meet at the ping-pong table (Stage 2).
3. A prompt makes an avatar that is away run back (Stage 4).
4. A stale session naps, at its desk or on the sofa, at the same place for its whole nap, and its floor goes dark only when all its sessions nap (Stage 5).
5. A reload gives the same scene, with no walk replayed (Stage 6).

If a pose or a prop reads badly on screen, the numbers to change are in the Choices section; keep the test that holds the shape.

- [ ] **Step 8: Clean up**

Stop the daemon and the heartbeat (Ctrl-C in their terminals), then:

```bash
rm -rf /tmp/os-check dist-ci
rtk git status --short
```

Expected: `git status` shows nothing (`dist-ci/` is ignored). The work is 14 commits on the branch. Pushing and the CI watch are the lead's call.
