# openspace v4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the room more places to be: repos with two or more live sessions get their own floor (mini building, PageUp/PageDown, a lift between floors), a session that waits on its subagents holds a meeting at a table with them, the sky shows the usage quota as weather (clouds, rain, lightning, a chip), and the detail panel becomes a window that can be dragged and remembers where it was.

**Architecture:** Same three parts as v1 to v3 (spec `docs/specs/2026-12-20-openspace-v4-design.md`, code of `main` in `hokanosekai/openspace`). Wire: `SessionView.floor`, hb `limits`, a `meta` patch (floors and weather). Daemon: pure `floorsOf` (new `daemon/floors.ts`), per-floor seats, pure `weatherOf` (new `daemon/weather.ts`). Mod: reads `usage().rateLimits` like better-line and adds `limits` to the heartbeat. Page: new small pure modules (`floors`, `building`, `meeting`, `weather`, `drag`) written test first, then wired into `scene.ts`, `sprites.ts`, `sky.ts` and `main.ts`. The room grows from 13 to 17 rows to make space for the meeting tables and the lift (see "Decisions": the spec's "free corner" does not exist). No new endpoint, no new dependency.

**Tech Stack:** TypeScript, Claude Code mod API (`claude-code` types, `claude-code/testing`), Bun (daemon, `bun test`, `bun build`), Canvas 2D, a software `Painter` (RGBA buffer, 10 fps), Pointer Events, `localStorage`.

**Gates** (all from the repo root unless noted, branch `main` of `~/ghq/github.com/hokanosekai/openspace`). **Run one gate at a time, never in a loop, never two at once: the machine overheats.**
- Bun tests: `cd ~/ghq/github.com/hokanosekai/openspace && bun test daemon shared web` (a focused run is `bun test web/floors.spec.ts`)
- Types (hooks, tests, shared/wire; it does not cover `web/` and `daemon/`): `bunx tsc --noEmit -p .` (no output means clean)
- Page compiles: `bun build web/main.ts --target browser --outdir /tmp/os-build` (`install.sh` builds the same entry with `--minify` into `dist/`)
- Mod tests, from the repo root: `claude plugin test .`
- Validation, from the repo root: `claude plugin validate .`

Each task ends with the Bun tests green, plus the type and build gates when it touches `shared/`, `hooks/` or `web/main.ts`. The two `claude plugin` gates run in Task 3 and Task 11 (they only change when the mod side or the manifest changes).

---

## Where things live and rules for every task

- Code: `~/ghq/github.com/hokanosekai/openspace`, folder ``, branch `main`. **Every push there is public: commit locally, never push.** Commands below use `git -C ~/ghq/github.com/hokanosekai/openspace ...`.
- Plan and spec: private repo `~/ghq/github.com/hokanosekai/claude-code-mods`, `docs/plans/2026-12-20-openspace-v4.md` and `docs/specs/2026-12-20-openspace-v4-design.md`. Do not touch the private repo from an implementer batch.
- Commits: Conventional Commits, scope `openspace`, no ticket id, no trailer or attribution line of any kind (no `Co-Authored-By`, no `Claude-Session`).
- The android-adb mod's Bash guard refuses compound commands that contain the string "adb": use simple single commands with absolute paths.
- Style: 2 spaces, no semicolons, single quotes, terse comments (match the files you edit). Page text only through `textContent` or attributes, nothing new through `innerHTML`.
- Edits below are given as "find this text, replace with this". The find text is the current code of `main`; if it does not match, stop and look at why, do not hand-edit around it.

## Invariants that every task keeps

1. **Observe only.** Every hook still ends with `return next(e)` (or returns what `next` returned) and wraps its own work in `try/catch` or `guard`. The only new thing the mod reads is `usage().rateLimits`, inside `usageOf`, which already catches.
2. **No message text.** The only v4 additions on the wire are the quota windows (`kind`, `pct`, `resetsAt`) on the heartbeat. Nothing else leaves a session.
3. **Local only, read only.** The daemon listens on 127.0.0.1, the page writes nothing back to it. `?usage=` and the stored floor and panel position are page-only.
4. **The overlay grid.** The front-view overlay keeps the 14 by 26 sprite grid with eyes at `(4,6) (9,6) (4,7) (9,7)`.
5. **Performance.** 100 ms frame. The sky stays a buffer redrawn only on a light, weather or resize change. Rain draws a few dozen pixels per frame on its own canvas. The room bake (`drawRoom`) still happens only on light change.

## Decisions on points the spec leaves open or gets wrong

- **There is no free corner.** The room is 16 by 13 cells and the four island rugs, the aisles, the walls with their spots and the front strip leave no 3 by 3 area for a 6-seat table (checked against `layout.ts`: islands span x 2.1 to 7.9 and 9.1 to 14.9, y 1.1 to 6.2 and 7.1 to 12.2). v4 **grows the room by 4 rows**: `RD` 13 to 17, canvas 364 by 248 becomes 412 by 272. The new strip (gy 13 to 17) holds the lift and a meeting whiteboard on the left wall, and the meeting tables. Floors are all the same room, so every floor gets the strip.
- **Tables.** `TABLES = [{ gx: 4, gy: 14 }, { gx: 11, gy: 14 }]`, each 2 by 1 cells with 6 seats (head at the west end, 2 on each long side, 1 at the east end). Floor 0 shows both, a repo floor shows the first one only (the second one is neither drawn nor shadowed; its blocked cells stay blocked, harmless).
- **Sitting.** Avatars stand at a table seat on a chair, facing the table (no seated sprite: new pixel art is out of scope).
- **Standing overflow.** A participant with no seat (more than 6, or no free table) stands on one of 6 cells around the table.
- **Floor list on the page.** The snapshot `/state` carries `floors` and `weather`. Live changes arrive as one new patch `{ kind: 'meta', floors, weather }`, sent by the daemon only when its JSON changes (so also when a reading ages out or a window resets).
- **Floor of a session.** `repo || cwdName`, and a session still without a repo (not yet placed) is on floor 0.
- **A single floor hides the mini building** (one slab is nothing to navigate).
- **Slab alert.** Orange when a session of that floor is `waiting_perm`, or when its `lastToolFailedAt` is under 10 s old on the page clock (daemon and page run on the same machine).
- **PageUp goes to the next higher floor number, PageDown to the lower one.** Stored floor key `openspace.floor` holds the number as text.
- **Weather icon glyphs** are BMP symbols written as escapes (`☀` sun, `☁` cloud, `☂` umbrella, `⚡` bolt), not emoji.
- **`?usage=<n>`** forces a five hour window at n percent without reset time. A missing or non numeric value is ignored.
- **Version.** `0.3.0` to `0.4.0` in `.claude-plugin/plugin.json`.

## File structure

```

  shared/wire.ts            SessionView.floor, Limit, Weather, FloorInfo, hb limits?, Patch meta, limitsOf parse
  shared/wire.spec.ts       limits parsing
  daemon/floors.ts          NEW  repoKey, floorsOf, floorOf, floorInfos (pure)
  daemon/floors.spec.ts     NEW
  daemon/weather.ts         NEW  READING_MS, weatherOf (pure)
  daemon/weather.spec.ts    NEW
  daemon/reduce.ts          Session.floor/limits/limitsAt, seatFor(state, floor, repo), relayout, view.floor, hb limits
  daemon/reduce.spec.ts     floors, per-floor seats, limits kept
  daemon/sweep.ts           relayout after stale transitions
  daemon/server.ts          /state floors+weather, meta patch
  daemon/server.spec.ts     state and meta tests
  hooks/limits.ts           NEW  limitsOf(usage) -> Limit[]
  hooks/tracker.ts          limits field, on the heartbeat
  hooks/register.ts         usageOf returns limits, heartbeat stores them
  tests/limits.test.ts      NEW
  tests/register-limits.test.ts NEW (own module instance)
  tests/tracker.test.ts     heartbeat limits
  web/fixtures.ts           floor: 0
  web/layout.ts             RD 17, LIFT_POS, TABLES, tablesOn, blocked table cells
  web/spots.ts              'meeting' kind, 12 table seats, STANDING cells, meetingSpot
  web/spots.spec.ts, web/geometry.spec.ts   new room size, new spots
  web/facing.ts             Spot.back overrides the default
  web/shadows.ts            TABLE_FOOTPRINTS, buildMask(w, h, tables)
  web/sprites.ts            lift, meeting board, rugs, tables, chairs, floor filter, masks per table count, FrameOpts.floor
  web/floors.ts             NEW  floorChoice, stepFloor, slabsOf, slabTitle, slideFrames
  web/floors.spec.ts        NEW
  web/building.ts           NEW  renderBuilding (DOM)
  web/meeting.ts            NEW  inMeeting, pickTable, destOf
  web/meeting.spec.ts       NEW
  web/scene.ts              Walker.floor/riding, taken per floor, view/setView/settle, lift walk, meetings
  web/scene.spec.ts         floors, lift, meetings
  web/anim.ts               poseOf: meeting is 'think'
  web/weather.ts            NEW  weatherOf, chipOf, untilText, usageParam, dropCount, dropAt, Lightning, drawRain
  web/weather.spec.ts       NEW
  web/sky.ts                clouds, overcast, sun fade by weather kind
  web/drag.ts               NEW  clampPanel, parsePos, startPos, posText
  web/drag.spec.ts          NEW
  web/main.ts               floors, building, keys, slide, weather, rain, chip, panel drag
  web/index.html, web/style.css   #building, #rain, weather chip, panel window
  README.md, .claude-plugin/plugin.json   docs, version 0.4.0
```

## Tasks

1. Wire types and parsing
2. Daemon floors and per-floor seats
3. Mod: quota limits on the heartbeat
4. Daemon weather and the `meta` patch
5. The room grows: lift, meeting tables, meeting spots
6. Page: floors, mini building, PageUp/PageDown, slide
7. Lift walk on a floor change
8. Meetings
9. Weather on the page
10. Floating panel
11. README and version
12. Final live check

---

### Task 1: Wire types and parsing (`shared/wire.ts`)

**Files:**
- Modify: `shared/wire.ts`, `web/fixtures.ts`
- Modify (tests): `shared/wire.spec.ts`

- [ ] **Step 1: Write the failing tests**

Append to `shared/wire.spec.ts`:

```ts
describe('v4 bodies', () => {
  const hb = { ...base, kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: 'm' }
  test('quota limits keep the two plan windows, clamp pct to 0..100, accept resetsAt only as a safe integer', () => {
    const out = parseEvent({
      ...hb,
      limits: [
        { kind: 'five_hour', pct: 142, resetsAt: 1797769652192 },
        { kind: 'seven_day', pct: -3, resetsAt: -5 },
        { kind: 'monthly', pct: 10 },
        { kind: 'five_hour', pct: 5 },
        { kind: 'seven_day', pct: Number.NaN },
        null,
        'x',
      ],
    }) as { limits: unknown }
    expect(out.limits).toEqual([{ kind: 'five_hour', pct: 100, resetsAt: 1797769652192 }, { kind: 'seven_day', pct: 0 }])
  })
  test('no valid limit, no field', () => {
    expect('limits' in (parseEvent({ ...hb, limits: [{ kind: 'x', pct: 1 }] }) as object)).toBe(false)
    expect('limits' in (parseEvent(hb) as object)).toBe(false)
    expect('limits' in (parseEvent({ ...hb, limits: 'nope' }) as object)).toBe(false)
  })
  test('a fractional resetsAt is dropped, the window stays', () => {
    expect(parseEvent({ ...hb, limits: [{ kind: 'five_hour', pct: 10, resetsAt: 1.5 }] })).toMatchObject({ limits: [{ kind: 'five_hour', pct: 10 }] })
    expect((parseEvent({ ...hb, limits: [{ kind: 'five_hour', pct: 10, resetsAt: 1.5 }] }) as { limits: object[] }).limits[0]).not.toHaveProperty('resetsAt')
  })
})
```

- [ ] **Step 2: Run, expect FAIL**

Run: `cd ~/ghq/github.com/hokanosekai/openspace && bun test shared/wire.spec.ts`
Expected: FAIL in `v4 bodies` (`limits` is dropped: `out.limits` is `undefined`).

- [ ] **Step 3: Implement**

In `shared/wire.ts`, replace the `hb` line of `Body`:

```ts
  | { kind: 'hb'; agents: AgentSnap[]; turnActive: boolean; pendingPerms: string[]; ctxTokens: number; ctxWindow: number; cost: number; cwdName: string; repo?: string; model: string; label?: string }
```
with:
```ts
  | { kind: 'hb'; agents: AgentSnap[]; turnActive: boolean; pendingPerms: string[]; ctxTokens: number; ctxWindow: number; cost: number; cwdName: string; repo?: string; model: string; label?: string; limits?: Limit[] }
```

Replace:
```ts
export type WireEvent = Base & Body
```
with:
```ts
export type WireEvent = Base & Body

export type LimitKind = 'five_hour' | 'seven_day'
export type Limit = { kind: LimitKind; pct: number; resetsAt?: number } // pct 0..100, resetsAt in ms epoch
export type Weather = Limit // the most used window across the live sessions
export type FloorInfo = { n: number; repo: string | null; count: number } // floor 0 is shared (repo null)
```

Replace in `SessionView`:
```ts
  pid: number; sid: string; displayName: string; cwdName: string; repo: string; model: string; status: Status; seat: number | null
```
with:
```ts
  pid: number; sid: string; displayName: string; cwdName: string; repo: string; model: string; status: Status; seat: number | null
  floor: number // 0 is the shared floor, 1..N the repo floors; seat is per floor
```

Replace the `Patch` line:
```ts
export type Patch = { kind: 'session'; session: SessionView } | { kind: 'removed'; pid: number } | { kind: 'flight'; flight: Flight }
```
with:
```ts
export type Patch =
  | { kind: 'session'; session: SessionView }
  | { kind: 'removed'; pid: number }
  | { kind: 'flight'; flight: Flight }
  | { kind: 'meta'; floors: FloorInfo[]; weather: Weather | null }
```

After the `agentsOf` function add:
```ts
const LIMIT_KINDS: readonly string[] = ['five_hour', 'seven_day']

// The two plan windows, one each, pct clamped to 0..100, resetsAt only as a non-negative safe integer; anything else is dropped.
export function limitsOf(v: unknown): Limit[] {
  if (!Array.isArray(v)) return []
  const out: Limit[] = []
  for (const x of v.slice(0, 8)) {
    if (!x || typeof x !== 'object') continue
    const r = x as Record<string, unknown>
    const pct = num(r.pct)
    if (typeof r.kind !== 'string' || !LIMIT_KINDS.includes(r.kind) || pct === undefined || out.some((l) => l.kind === r.kind)) continue
    out.push({ kind: r.kind as LimitKind, pct: Math.min(100, Math.max(0, pct)), ...opt('resetsAt', uint(r.resetsAt)) } as Limit)
  }
  return out
}
```

In `bodyOf`, case `'hb'`, replace:
```ts
      const pendingPerms = Array.isArray(o.pendingPerms) ? o.pendingPerms.slice(0, 50).flatMap((p) => { const s = str(p); return s ? [s] : [] }) : []
      return {
        kind: 'hb', agents: agentsOf(o.agents), turnActive: o.turnActive === true, pendingPerms,
        ctxTokens: nonNeg(o.ctxTokens) ?? 0, ctxWindow: nonNeg(o.ctxWindow) ?? 0, cost: nonNeg(o.cost) ?? 0,
        cwdName: str(o.cwdName) ?? '', ...opt('repo', str(o.repo, REPO_MAX)), model: str(o.model) ?? '', ...opt('label', str(o.label)),
      }
```
with:
```ts
      const pendingPerms = Array.isArray(o.pendingPerms) ? o.pendingPerms.slice(0, 50).flatMap((p) => { const s = str(p); return s ? [s] : [] }) : []
      const limits = limitsOf(o.limits)
      return {
        kind: 'hb', agents: agentsOf(o.agents), turnActive: o.turnActive === true, pendingPerms,
        ctxTokens: nonNeg(o.ctxTokens) ?? 0, ctxWindow: nonNeg(o.ctxWindow) ?? 0, cost: nonNeg(o.cost) ?? 0,
        cwdName: str(o.cwdName) ?? '', ...opt('repo', str(o.repo, REPO_MAX)), model: str(o.model) ?? '', ...opt('label', str(o.label)),
        ...(limits.length > 0 ? { limits } : {}),
      }
```

In `web/fixtures.ts` add `floor: 0,` after `status: 'idle', seat,`:
```ts
  pid, sid: `sid-${pid}`, displayName: `s${pid}`, cwdName: '', repo: '', model: '', status: 'idle', seat, floor: 0, agents: [],
```

(`daemon/reduce.ts` builds a `SessionView` and stops compiling under `tsc` once `floor` exists; that is fixed in Task 2. `daemon/` is not in the `tsc` gate, `bun test` does not typecheck, so this task stays green.)

- [ ] **Step 4: Run, expect PASS**

Run: `bun test shared/wire.spec.ts` (from the repo root). Expected: PASS.
Then one gate: `bunx tsc --noEmit -p .` Expected: no output.

- [ ] **Step 5: Commit**

```
git -C ~/ghq/github.com/hokanosekai/openspace add shared web/fixtures.ts
git -C ~/ghq/github.com/hokanosekai/openspace commit -m "feat(openspace): wire types for floors, quota limits and the meta patch"
```

---

### Task 2: Daemon floors and per-floor seats (`daemon/floors.ts`, `daemon/reduce.ts`, `daemon/sweep.ts`)

**Files:**
- Create: `daemon/floors.ts`, `daemon/floors.spec.ts`
- Modify: `daemon/reduce.ts`, `daemon/sweep.ts`
- Modify (tests): `daemon/reduce.spec.ts`

- [ ] **Step 1: Write the failing tests**

`daemon/floors.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { floorInfos, floorOf, floorsOf, repoKey, type FloorSession } from './floors'

const s = (repo: string, arrivedAt: number, stale = false): FloorSession => ({ repo, cwdName: repo, arrivedAt, stale })

describe('floorsOf', () => {
  test('floor 0 alone while no repo has two live sessions', () => {
    expect(floorsOf([s('a', 1), s('b', 2)])).toEqual([{ n: 0, repo: null }])
    expect(floorsOf([])).toEqual([{ n: 0, repo: null }])
  })
  test('a repo with two live sessions gets a floor', () => {
    expect(floorsOf([s('a', 1), s('a', 2), s('b', 3)])).toEqual([{ n: 0, repo: null }, { n: 1, repo: 'a' }])
  })
  test('floors are ordered by the arrival of the second live session and numbered with no gap', () => {
    const fl = floorsOf([s('a', 1), s('b', 2), s('b', 5), s('a', 9)])
    expect(fl.map((f) => f.repo)).toEqual([null, 'b', 'a'])
    expect(fl.map((f) => f.n)).toEqual([0, 1, 2])
  })
  test('when a floor goes the ones above move down', () => {
    const all = [s('a', 1), s('b', 2), s('b', 5), s('a', 9)]
    expect(floorsOf(all.filter((x) => !(x.repo === 'b' && x.arrivedAt === 5))).map((f) => f.repo)).toEqual([null, 'a'])
  })
  test('a stale session does not make a floor but sits on its repo floor when there is one', () => {
    expect(floorsOf([s('a', 1), s('a', 2, true)])).toEqual([{ n: 0, repo: null }])
    const fl = floorsOf([s('a', 1), s('a', 2), s('a', 3, true)])
    expect(floorOf(fl, s('a', 3, true))).toBe(1)
    expect(floorOf(floorsOf([s('a', 1), s('a', 2, true)]), s('a', 2, true))).toBe(0)
  })
  test('the repo key is the repo, else the folder name; a session with neither is on floor 0', () => {
    expect(repoKey({ repo: 'mono', cwdName: 'app' })).toBe('mono')
    expect(repoKey({ repo: '', cwdName: 'app' })).toBe('app')
    const fl = floorsOf([{ repo: '', cwdName: 'x', arrivedAt: 1, stale: false }, { repo: '', cwdName: 'x', arrivedAt: 2, stale: false }])
    expect(fl.map((f) => f.repo)).toEqual([null, 'x'])
    expect(floorOf(fl, { repo: '', cwdName: '' })).toBe(0)
  })
  test('floorInfos counts every session on its floor, stale ones too', () => {
    const all = [s('a', 1), s('a', 2), s('a', 3, true), s('b', 4)]
    expect(floorInfos(floorsOf(all), all)).toEqual([{ n: 0, repo: null, count: 1 }, { n: 1, repo: 'a', count: 3 }])
  })
})
```

Append to `daemon/reduce.spec.ts` (and add `relayout` to the existing import from `./reduce`):

```ts
describe('floors', () => {
  const join = (st: State, pid: number, repo: string, now: number) => reduce(st, ev({ kind: 'session', cwdName: repo, repo }, { pid }), now)
  test('a repo gets a floor with its second live session, both move to it and are seated there', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    expect(view(one(st, 1)).floor).toBe(0)
    join(st, 2, 'mono', 2000)
    expect([one(st, 1), one(st, 2)].map((x) => view(x).floor)).toEqual([1, 1])
    expect([one(st, 1).seat, one(st, 2).seat]).toEqual([0, 1])
  })
  test('seats are per floor: a lone session on floor 0 takes seat 0 again', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    join(st, 2, 'mono', 2000)
    join(st, 3, 'solo', 3000)
    expect(view(one(st, 3)).floor).toBe(0)
    expect(one(st, 3).seat).toBe(0)
  })
  test('a floor goes when its repo drops under 2: the survivor is back on floor 0 with a seat there', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    join(st, 2, 'mono', 2000)
    reduce(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 2 }), 3000)
    expect(view(one(st, 1)).floor).toBe(0)
    expect(one(st, 1).seat).toBe(0)
  })
  test('a stale session does not count: the floor goes, the pair is back on floor 0', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    join(st, 2, 'mono', 2000)
    one(st, 2).stale = true
    relayout(st, noEffects())
    expect([one(st, 1), one(st, 2)].map((x) => view(x).floor)).toEqual([0, 0])
  })
  test('a full floor leaves the session standing, as a full room does', () => {
    const st = emptyState()
    for (let p = 1; p <= 17; p++) join(st, p, 'mono', 1000 + p)
    expect(st.sessions.size).toBe(17)
    expect([...st.sessions.values()].every((x) => x.floor === 1)).toBe(true)
    expect([...st.sessions.values()].filter((x) => x.seat === null).length).toBe(1)
  })
  test('a floor change shows in the patch of every moved session', () => {
    const st = emptyState()
    join(st, 1, 'mono', 1000)
    const fx = noEffects()
    reduce(st, ev({ kind: 'session', cwdName: 'mono', repo: 'mono' }, { pid: 2 }), 2000, fx)
    const out = patches(st, fx).flatMap((p) => (p.kind === 'session' ? [p.session.pid + ':' + p.session.floor] : []))
    expect(out.sort()).toEqual(['1:1', '2:1'])
  })
})
```

- [ ] **Step 2: Run, expect FAIL**

Run: `bun test daemon/floors.spec.ts daemon/reduce.spec.ts` (one command, from the repo root).
Expected: FAIL (`./floors` does not exist, `relayout` is not exported, `floor` missing on the view).

- [ ] **Step 3: Implement**

`daemon/floors.ts`:
```ts
// Floors: a repo with two or more live sessions gets its own floor above the shared floor 0. Pure: sessions in, floors out.
import type { FloorInfo } from '../shared/wire'

export type FloorSession = { repo: string; cwdName: string; arrivedAt: number; stale: boolean }
export type Floor = { n: number; repo: string | null }

export const repoKey = (s: Pick<FloorSession, 'repo' | 'cwdName'>): string => s.repo || s.cwdName

// Repo floors are ordered by the arrival of the second live session of their repo and numbered 1..N with no gap.
export function floorsOf(sessions: Iterable<FloorSession>): Floor[] {
  const arrivals = new Map<string, number[]>()
  for (const s of sessions) {
    const k = repoKey(s)
    if (s.stale || k === '') continue
    const list = arrivals.get(k)
    if (list) list.push(s.arrivedAt)
    else arrivals.set(k, [s.arrivedAt])
  }
  const repos = [...arrivals]
    .filter(([, at]) => at.length >= 2)
    .map(([repo, at]) => ({ repo, second: at.sort((a, b) => a - b)[1] as number }))
    .sort((a, b) => a.second - b.second || (a.repo < b.repo ? -1 : 1))
  return [{ n: 0, repo: null }, ...repos.map((r, i) => ({ n: i + 1, repo: r.repo }))]
}

// A stale session sits on its repo floor when there is one, else on floor 0.
export function floorOf(floors: readonly Floor[], s: Pick<FloorSession, 'repo' | 'cwdName'>): number {
  const k = repoKey(s)
  return k === '' ? 0 : (floors.find((f) => f.repo === k)?.n ?? 0)
}

export function floorInfos(floors: readonly Floor[], sessions: Iterable<FloorSession>): FloorInfo[] {
  const count = new Map<number, number>()
  for (const s of sessions) {
    const n = floorOf(floors, s)
    count.set(n, (count.get(n) ?? 0) + 1)
  }
  return floors.map((f) => ({ n: f.n, repo: f.repo, count: count.get(f.n) ?? 0 }))
}
```

`daemon/reduce.ts`:

1. Add after the wire import line:
```ts
import { floorOf, floorsOf } from './floors'
```
2. In `Session`, replace `model: string; seat: number | null; placed: boolean; arrivedAt: number; idleSince: number; failedAt: number | null` with `model: string; seat: number | null; floor: number; placed: boolean; arrivedAt: number; idleSince: number; failedAt: number | null`.
3. In `view`, replace `model: s.model, status, seat: s.seat,` with `model: s.model, status, seat: s.seat, floor: s.floor,`.
4. Replace the whole `seatFor` function and its comment with:
```ts
// A new session sits in an island already used by its repo on its floor, else in an empty island, else on any free seat of the floor; null when the floor is full.
export function seatFor(state: State, floor: number, repo: string): number | null {
  const seated = [...state.sessions.values()].filter((s) => s.seat !== null && s.floor === floor)
```
(keep the rest of the function body unchanged).
5. In `create`, replace `model: '', seat: null, placed: false,` with `model: '', seat: null, floor: 0, placed: false,`.
6. Replace `reseat` with:
```ts
function reseat(state: State, fx: Effects): void {
  const waiting = [...state.sessions.values()].filter((s) => s.placed && s.seat === null).sort((a, b) => a.arrivedAt - b.arrivedAt)
  for (const s of waiting) {
    const seat = seatFor(state, s.floor, s.repo)
    if (seat === null) continue
    s.seat = seat
    fx.changed.add(s.pid)
  }
}

// The floors follow the live session count at every change. A session that changes floor drops its seat and takes one on the new floor.
export function relayout(state: State, fx: Effects): void {
  const floors = floorsOf(state.sessions.values())
  for (const s of state.sessions.values()) {
    const n = floorOf(floors, s)
    if (n === s.floor) continue
    s.floor = n
    s.seat = null
    fx.changed.add(s.pid)
  }
  reseat(state, fx)
}
```
(`reseat` used to `return` on the first full room; with per floors a full floor must not stop the others, hence `continue`.)
7. In `remove`, replace `  reseat(state, fx)\n}` with `  relayout(state, fx)\n}`.
8. At the end of `reduce`, replace:
```ts
  if (!s.placed && s.repo !== '') {
    s.seat = seatFor(state, s.repo)
    s.placed = true
  }
```
with:
```ts
  if (!s.placed && s.repo !== '') s.placed = true
  relayout(state, fx)
```

`daemon/sweep.ts`: change the import to `import { noEffects, PAIR_MS, relayout, remove, resolveTo, type Effects, type State } from './reduce'`, and call `relayout(state, fx)` twice:
- in the late-sweep branch, replace `    state.outbound = state.outbound.filter((o) => now - o.at <= PAIR_MS)\n    return fx` with `    state.outbound = state.outbound.filter((o) => now - o.at <= PAIR_MS)\n    relayout(state, fx)\n    return fx`
- after the `for (const s of [...state.sessions.values()]) { ... }` loop, before `const keep: typeof state.outbound = []`, add `  relayout(state, fx)`.

- [ ] **Step 4: Run, expect PASS, then fix the old tests the new rule changed**

Run: `bun test daemon` (from the repo root).
New tests PASS. Two live sessions of one repo now share floor 1, so a few old seat tests may fail only because of their data. Read each failing test of `reduce.spec.ts` ("seats by repo island", "leaving, seats and messages"): the seat logic they check is unchanged per floor, so the fix is in the test data, never in the code: where a test needs floor-0 seating, give each session its own repo; where it checks same-repo islands, expect the seats on floor 1 (the first session of the pair is re-seated by arrival order, so the seats are the same numbers). Do not weaken an assertion: change the data, keep the claim.
Re-run `bun test daemon` until green.

- [ ] **Step 5: Commit**

```
git -C ~/ghq/github.com/hokanosekai/openspace add daemon
git -C ~/ghq/github.com/hokanosekai/openspace commit -m "feat(openspace): floors in the daemon, seats per floor"
```

---

### Task 3: The mod sends the quota limits (`hooks/limits.ts`, `hooks/tracker.ts`, `hooks/register.ts`)

**Files:**
- Create: `hooks/limits.ts`, `tests/limits.test.ts`, `tests/register-limits.test.ts`
- Modify: `hooks/tracker.ts`, `hooks/register.ts`
- Modify (tests): `tests/tracker.test.ts`

The read mirrors `mods/better-line/hooks/sources.ts` (`readUsage`): `$.session.usage()` gives `rateLimits`, each with `kind`, `percentUsed` (0..100) and `resetsAt` (an ISO string, `better-line` parses it with `Date.parse`).

- [ ] **Step 1: Write the failing tests**

`tests/limits.test.ts`:
```ts
import { describe, expect, test } from 'claude-code/testing'

import { limitsOf } from '../hooks/limits'

describe('limitsOf', () => {
  test('keeps the two plan windows, the reset time as a ms epoch, drops the other kinds', () => {
    const at = '2026-12-20T20:00:00.000Z'
    expect(limitsOf({ rateLimits: [{ kind: 'five_hour', percentUsed: 23, resetsAt: at }, { kind: 'seven_day', percentUsed: 61.5 }, { kind: 'opus_week', percentUsed: 9 }] })).toEqual([
      { kind: 'five_hour', pct: 23, resetsAt: Date.parse(at) },
      { kind: 'seven_day', pct: 61.5 },
    ])
  })
  test('a missing or odd read gives none, a row without a finite percent is dropped', () => {
    expect(limitsOf(undefined)).toEqual([])
    expect(limitsOf({})).toEqual([])
    expect(limitsOf({ rateLimits: 'x' })).toEqual([])
    expect(limitsOf({ rateLimits: [{ kind: 'five_hour', percentUsed: Number.NaN }, null, { kind: 'seven_day' }] })).toEqual([])
  })
  test('a bad reset time is left out, the window stays', () => {
    expect(limitsOf({ rateLimits: [{ kind: 'five_hour', percentUsed: 5, resetsAt: 'soon' }] })).toEqual([{ kind: 'five_hour', pct: 5 }])
  })
})
```

Append to `tests/tracker.test.ts` inside `describe('Tracker', ...)` (before its closing `})`):
```ts
  test('the heartbeat carries the limits when there are some, and no field when there are none', () => {
    const t = new Tracker()
    expect('limits' in (t.heartbeat() as object)).toBe(false)
    t.limits = [{ kind: 'five_hour', pct: 23, resetsAt: 1797769652192 }]
    expect((t.heartbeat() as any).limits).toEqual([{ kind: 'five_hour', pct: 23, resetsAt: 1797769652192 }])
    t.limits = []
    expect('limits' in (t.heartbeat() as object)).toBe(false)
  })
```

`tests/register-limits.test.ts` (own file: `register.ts` keeps its context at module level):
```ts
import type { Register } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { register } from '../hooks/register'

const wait = (ms: number) => new Promise<void>((r) => (globalThis as any).setTimeout(r, ms))

function hooks(): Map<string, Function> {
  const m = new Map<string, Function>()
  const on = ((event: string, ...args: unknown[]) => {
    const cb = args.at(-1)
    if (typeof cb === 'function' && !m.has(event)) m.set(event, cb)
    return { catch: () => {} }
  }) as unknown as Parameters<Register>[0]
  register(on, {} as Parameters<Register>[1])
  return m
}

test('the heartbeat carries the plan limits, and leaves the field out when the read fails', async () => {
  const posts: any[] = []
  const timers: (() => void)[] = []
  const at = '2026-12-20T20:00:00.000Z'
  let usage: () => Promise<any> = async () => ({ cost: { usd: 1 }, rateLimits: [{ kind: 'five_hour', percentUsed: 23, resetsAt: at }] })
  const $: any = {
    process: { hookEnv: async () => ({ CLAUDE_PID: '4303', CLAUDE_CODE_SESSION_ID: 's23' }) },
    env: { get: async () => undefined },
    fs: { read: async () => 't', exists: async () => false },
    clock: { now: async () => 1, every: (_ms: number, cb: () => void) => void timers.push(cb) },
    command: { register: async () => {} },
    session: { id: async () => 's23', cwd: async () => '/w', usage: () => usage() },
    agent: { list: async () => [] },
    http: { fetch: async (_u: string, init: any) => (posts.push(JSON.parse(init.body)), { status: 204 }) },
    store: { get: async () => 0, set: async () => {} },
  }
  const m = hooks()
  await m.get('session.start')!($, { cwd: '/w' }, async () => ({}))
  await wait(10)
  // timers: 0 is the flush, 1 the heartbeat
  timers[1]?.()
  await wait(20)
  timers[0]?.()
  await wait(20)
  const hbs = () => posts.flat().filter((b: any) => b.kind === 'hb')
  expect(hbs().at(-1).limits).toEqual([{ kind: 'five_hour', pct: 23, resetsAt: Date.parse(at) }])
  usage = async () => {
    throw new Error('no usage')
  }
  timers[1]?.()
  await wait(20)
  timers[0]?.()
  await wait(20)
  expect('limits' in hbs().at(-1)).toBe(false)
})
```

- [ ] **Step 2: Run, expect FAIL**

Run: `cd ~/ghq/github.com/hokanosekai/openspace && claude plugin test .`
Expected: FAIL (`hooks/limits` does not exist; `t.limits` does not exist; no `limits` on the heartbeat).

- [ ] **Step 3: Implement**

`hooks/limits.ts`:
```ts
// The plan quota windows, read the way better-line reads them: usage().rateLimits with kind, percentUsed and resetsAt.
import type { Limit } from '../shared/wire'

const KINDS = ['five_hour', 'seven_day']

// Only the two plan windows, a row without a finite percent is dropped, the reset time (an ISO string) becomes a ms epoch when it parses.
export function limitsOf(usage: unknown): Limit[] {
  const rows = (usage as { rateLimits?: unknown } | null | undefined)?.rateLimits
  if (!Array.isArray(rows)) return []
  const out: Limit[] = []
  for (const w of rows) {
    if (!w || typeof w !== 'object') continue
    const r = w as { kind?: unknown; percentUsed?: unknown; resetsAt?: unknown }
    if (typeof r.kind !== 'string' || !KINDS.includes(r.kind) || typeof r.percentUsed !== 'number' || !Number.isFinite(r.percentUsed)) continue
    const at = typeof r.resetsAt === 'string' ? Date.parse(r.resetsAt) : typeof r.resetsAt === 'number' ? r.resetsAt : Number.NaN
    out.push({ kind: r.kind as Limit['kind'], pct: r.percentUsed, ...(Number.isSafeInteger(at) && at >= 0 ? { resetsAt: at } : {}) })
  }
  return out
}
```

`hooks/tracker.ts`: change the import `import type { AgentSnap, Body } from '../shared/wire'` to `import type { AgentSnap, Body, Limit } from '../shared/wire'`; after the `cost = 0` / `ctxTokens = 0` field declarations add `limits: Limit[] = []`; in `heartbeat()` replace
```ts
      ...(this.label ? { label: this.label } : {}),
    }
```
with
```ts
      ...(this.label ? { label: this.label } : {}),
      ...(this.limits.length > 0 ? { limits: this.limits.map((l) => ({ ...l })) } : {}),
    }
```

`hooks/register.ts`:
1. Add `import { limitsOf } from './limits'` after the `command` import, and extend the wire import to `import type { Body, Limit } from '../shared/wire'`.
2. Replace `usageOf` with:
```ts
async function usageOf($: any): Promise<{ cost: number; ctxTokens?: number; ctxWindow?: number; limits: Limit[] }> {
  try {
    const u = await $.session.usage()
    return { cost: Number(u?.cost?.usd ?? 0) || 0, ctxTokens: u?.context?.tokens, ctxWindow: u?.context?.window, limits: limitsOf(u) }
  } catch {
    return { cost: 0, limits: [] }
  }
}
```
3. In `heartbeat`, after `if (u.ctxWindow) ctx.tracker.ctxWindow = u.ctxWindow` add `ctx.tracker.limits = u.limits`.

- [ ] **Step 4: Run, expect PASS**

Run: `claude plugin test .` (repo root). Expected: PASS.
Then one gate: `bunx tsc --noEmit -p .` Expected: no output.
Then one gate: `claude plugin validate .` (repo root). Expected: valid.

- [ ] **Step 5: Commit**

```
git -C ~/ghq/github.com/hokanosekai/openspace add hooks tests
git -C ~/ghq/github.com/hokanosekai/openspace commit -m "feat(openspace): send the plan quota windows on the heartbeat"
```

---

### Task 4: Daemon weather and the `meta` patch (`daemon/weather.ts`, `daemon/reduce.ts`, `daemon/server.ts`)

**Files:**
- Create: `daemon/weather.ts`, `daemon/weather.spec.ts`
- Modify: `daemon/reduce.ts`, `daemon/server.ts`
- Modify (tests): `daemon/reduce.spec.ts`, `daemon/server.spec.ts`

- [ ] **Step 1: Write the failing tests**

`daemon/weather.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import type { Limit } from '../shared/wire'
import { READING_MS, weatherOf } from './weather'

const s = (limits: Limit[], limitsAt = 1000, stale = false) => ({ limits, limitsAt, stale })

describe('weatherOf', () => {
  test('null with no reading at all', () => {
    expect(weatherOf([], 2000)).toBeNull()
    expect(weatherOf([s([])], 2000)).toBeNull()
  })
  test('the most used window across the sessions wins, with its reset time', () => {
    const w = weatherOf([s([{ kind: 'five_hour', pct: 23 }]), s([{ kind: 'seven_day', pct: 81, resetsAt: 9e12 }])], 2000)
    expect(w).toEqual({ kind: 'seven_day', pct: 81, resetsAt: 9e12 })
  })
  test('a reading older than 10 minutes is ignored, at exactly 10 minutes it still counts', () => {
    const one = [s([{ kind: 'five_hour', pct: 50 }], 1000)]
    expect(weatherOf(one, 1000 + READING_MS)).toEqual({ kind: 'five_hour', pct: 50 })
    expect(weatherOf(one, 1000 + READING_MS + 1)).toBeNull()
  })
  test('a stale session is ignored', () => {
    expect(weatherOf([s([{ kind: 'five_hour', pct: 99 }], 1000, true)], 2000)).toBeNull()
  })
  test('a window whose reset has passed counts as 0 and drops its reset time', () => {
    expect(weatherOf([s([{ kind: 'five_hour', pct: 90, resetsAt: 1500 }])], 2000)).toEqual({ kind: 'five_hour', pct: 0 })
    expect(weatherOf([s([{ kind: 'five_hour', pct: 90, resetsAt: 1500 }]), s([{ kind: 'seven_day', pct: 10 }])], 2000)).toEqual({ kind: 'seven_day', pct: 10 })
  })
  test('a tie goes to the 5 hour window', () => {
    expect(weatherOf([s([{ kind: 'seven_day', pct: 40 }, { kind: 'five_hour', pct: 40 }])], 2000)?.kind).toBe('five_hour')
  })
})
```

Append to `daemon/reduce.spec.ts`:
```ts
describe('limits on the heartbeat', () => {
  const hb = (over: object = {}) => ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: 'm', ...over } as Body)
  test('a heartbeat with limits stores them and when they came; one without leaves them alone', () => {
    const st = emptyState()
    reduce(st, hb({ limits: [{ kind: 'five_hour', pct: 40 }] }), 5000)
    expect(one(st).limits).toEqual([{ kind: 'five_hour', pct: 40 }])
    expect(one(st).limitsAt).toBe(5000)
    reduce(st, hb(), 6000)
    expect(one(st).limits).toEqual([{ kind: 'five_hour', pct: 40 }])
    expect(one(st).limitsAt).toBe(5000)
  })
})
```

Append to `daemon/server.spec.ts` inside the `describe('ingest', ...)` block (or as a new `describe` at the end of the file):
```ts
describe('floors and weather', () => {
  const hb = (over: object) => ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: 'm', ...over })
  test('/state carries the floors and the weather', async () => {
    await post([ev({ kind: 'session', cwdName: 'a', repo: 'mono' }), ev({ pid: 43, kind: 'session', cwdName: 'b', repo: 'mono' }), hb({ limits: [{ kind: 'five_hour', pct: 62 }] })])
    const j: any = await (await fetch(`${base}/state`, { headers: cookie })).json()
    expect(j.floors).toEqual([{ n: 0, repo: null, count: 0 }, { n: 1, repo: 'mono', count: 2 }])
    expect(j.weather).toEqual({ kind: 'five_hour', pct: 62 })
    expect(j.sessions.every((x: any) => x.floor === 1)).toBe(true)
  })
  test('a meta patch follows when the floors change', async () => {
    const res = await fetch(`${base}/events`, { headers: cookie })
    const reader = res.body!.getReader()
    await post([ev({ kind: 'session', cwdName: 'a', repo: 'mono' })])
    await post([ev({ pid: 43, kind: 'session', cwdName: 'b', repo: 'mono' })])
    const got = await readUntil(reader, '"repo":"mono"')
    expect(got).toContain('"kind":"meta"')
    expect(got).toContain('"floors"')
    await reader.cancel()
  })
  test('no meta patch when nothing about floors or weather changed', async () => {
    await post([ev({ kind: 'session', cwdName: 'a', repo: 'mono' })])
    const res = await fetch(`${base}/events`, { headers: cookie })
    const reader = res.body!.getReader()
    await post([ev({ kind: 'turn', phase: 'start' })])
    const got = await readUntil(reader, '"kind":"meta"', 400)
    expect(got).not.toContain('"kind":"meta"')
    await reader.cancel()
  })
})
```

- [ ] **Step 2: Run, expect FAIL**

Run: `bun test daemon/weather.spec.ts daemon/reduce.spec.ts daemon/server.spec.ts`
Expected: FAIL (`./weather` missing, `limits` not stored, no `floors` in `/state`, no `meta` patch).

- [ ] **Step 3: Implement**

`daemon/weather.ts`:
```ts
// The weather of the page: the most used quota window across the live sessions. Pure, the clock is an argument.
import type { Limit, Weather } from '../shared/wire'

export const READING_MS = 10 * 60_000 // a reading this old (or older) is ignored

export type Reading = { limits: readonly Limit[]; limitsAt: number; stale: boolean }

export function weatherOf(sessions: Iterable<Reading>, now: number): Weather | null {
  let best: Weather | null = null
  for (const s of sessions) {
    if (s.stale || now - s.limitsAt > READING_MS) continue
    for (const l of s.limits) {
      const over = l.resetsAt !== undefined && l.resetsAt <= now
      const pct = over ? 0 : l.pct
      const better = best === null || pct > best.pct || (pct === best.pct && l.kind === 'five_hour' && best.kind !== 'five_hour')
      if (better) best = { kind: l.kind, pct, ...(over || l.resetsAt === undefined ? {} : { resetsAt: l.resetsAt }) }
    }
  }
  return best
}
```

`daemon/reduce.ts`:
1. Extend the wire import with `type Limit`.
2. In `Session`, add after `recent: RecentEvent[]`: `limits: Limit[]; limitsAt: number`.
3. In `create`, add `limits: [], limitsAt: 0,` after `pendingPerms: new Set(), turnActive: false, stale: false, staleSince: null, lastSeen: now, recent: [],` (same object literal).
4. In `case 'hb'`, after `s.cost = e.cost` add:
```ts
      if (e.limits) {
        s.limits = e.limits
        s.limitsAt = now
      }
```

`daemon/server.ts`:
1. Add imports `import { floorInfos, floorsOf } from './floors'` and `import { weatherOf } from './weather'`.
2. After `const hub = new Hub()` add:
```ts
  const meta = () => ({ floors: floorInfos(floorsOf(state.sessions.values()), state.sessions.values()), weather: weatherOf(state.sessions.values(), now()) })
  let lastMeta = JSON.stringify(meta())
```
3. Replace the `publish` function with:
```ts
  const publish = (ps: Patch[]) => {
    for (const p of ps) hub.send('patch', p)
    // floors and weather change with sessions, with the clock (an old reading, a passed reset): sent only when they differ
    const m = meta()
    const text = JSON.stringify(m)
    if (text === lastMeta) return
    lastMeta = text
    hub.send('patch', { kind: 'meta', ...m } satisfies Patch)
  }
```
4. Replace the `/state` route with:
```ts
      if (url.pathname === '/state') return Response.json({ sessions: [...state.sessions.values()].map(view), ...meta() }, { headers: headers() })
```

- [ ] **Step 4: Run, expect PASS**

Run: `bun test daemon` (from the repo root). Expected: PASS.

- [ ] **Step 5: Commit**

```
git -C ~/ghq/github.com/hokanosekai/openspace add daemon
git -C ~/ghq/github.com/hokanosekai/openspace commit -m "feat(openspace): weather from the quota limits, floors and weather on the state and a meta patch"
```

---

### Task 5: The room grows: lift, meeting tables, meeting spots

The room gets 4 more rows for the meeting tables and a lift. No behaviour change for avatars yet: the new spots are unused until Task 8, the lift until Task 7.

**Files:**
- Modify: `web/layout.ts`, `web/spots.ts`, `web/facing.ts`, `web/shadows.ts`, `web/sprites.ts`
- Modify (tests): `web/geometry.spec.ts`, `web/spots.spec.ts`, `web/shadows.spec.ts`, `web/sprites.spec.ts`, `web/facing.spec.ts`

- [ ] **Step 1: Write the failing tests**

`web/geometry.spec.ts`: replace
```ts
    expect(CANVAS_W).toBe(364)
    expect(CANVAS_H).toBe(248)
```
with
```ts
    expect(CANVAS_W).toBe(412)
    expect(CANVAS_H).toBe(272)
```
and extend its import from `./layout` with `LIFT_POS, TABLES, tablesOn`. Append:
```ts
describe('lift and meeting tables', () => {
  test('the room is 17 rows deep', () => expect(RD).toBe(17))
  test('the lift is on the left wall, inside the room, walkable and reachable from the door', () => {
    expect(LIFT_POS.gx).toBeLessThan(1)
    expect(LIFT_POS.gy).toBeLessThan(RD)
    expect(walkable(Math.floor(LIFT_POS.gx), Math.floor(LIFT_POS.gy))).toBe(true)
    expect(bfs(walkable, DOOR_CELL, { x: Math.floor(LIFT_POS.gx), y: Math.floor(LIFT_POS.gy) })).not.toBeNull()
  })
  test('two tables of 2 by 1 cells, blocked, inside the room; floor 0 shows two, a repo floor one', () => {
    expect(TABLES.length).toBe(2)
    for (const t of TABLES) {
      expect(walkable(t.gx, t.gy)).toBe(false)
      expect(walkable(t.gx + 1, t.gy)).toBe(false)
      expect(t.gx + 2).toBeLessThan(RW)
      expect(t.gy + 1).toBeLessThan(RD)
    }
    expect([tablesOn(0), tablesOn(1), tablesOn(5)]).toEqual([2, 1, 1])
  })
})
```

`web/spots.spec.ts`: extend the imports (`import { MEETING_SEATS, SPOTS, STANDING, meetingSpot, type SpotKind } from './spots'`, and `TABLES` from `./layout`). Append:
```ts
describe('meeting spots', () => {
  test('six seats around each of the two tables, seat 0 at the head, the table index and seat index on the spot', () => {
    expect(ofKind('meeting').length).toBe(12)
    expect(MEETING_SEATS).toBe(6)
    for (let t = 0; t < 2; t++) {
      const seats = SPOTS.filter((s) => s.kind === 'meeting' && s.table === t).map((s) => s.seat)
      expect(seats).toEqual([0, 1, 2, 3, 4, 5])
    }
  })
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
  })
  test('the head sits at the west end, the others face the table', () => {
    const head = SPOTS[meetingSpot(0, 0)] as (typeof SPOTS)[number]
    const t = TABLES[0] as (typeof TABLES)[number]
    expect(head.at.gx).toBeLessThan(t.gx)
    expect(head.flip).toBe(false)
    const north = SPOTS[meetingSpot(0, 1)] as (typeof SPOTS)[number]
    expect(north.at.gy).toBeLessThan(t.gy)
    expect(north.flip).toBe(true)
    const south = SPOTS[meetingSpot(0, 3)] as (typeof SPOTS)[number]
    expect(south.at.gy).toBeGreaterThan(t.gy + 1)
    expect(south.back).toBe(true)
  })
})
```
(the existing `SpotKind` import line becomes `import { MEETING_SEATS, SPOTS, STANDING, meetingSpot, type SpotKind } from './spots'`; the existing "three at the bookshelf..." test keeps passing because it counts per kind.)

`web/facing.spec.ts`: append (use the file's existing imports; add `meetingSpot` from `./spots`):
```ts
describe('meeting facing', () => {
  test('a seat can override the default back view: the south and east seats show their back, the head and north seats their front', () => {
    expect(facingOf({ pos: { gx: 0, gy: 0 }, path: [], spot: meetingSpot(0, 3) })).toEqual({ flip: false, back: true })
    expect(facingOf({ pos: { gx: 0, gy: 0 }, path: [], spot: meetingSpot(0, 0) })).toEqual({ flip: false, back: false })
    expect(facingOf({ pos: { gx: 0, gy: 0 }, path: [], spot: meetingSpot(0, 5) })).toEqual({ flip: true, back: true })
  })
})
```

`web/shadows.spec.ts`: extend the import with `TABLE_FOOTPRINTS`; append:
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
(use the imports the file already has for `buildMask`, `CANVAS_W`, `CANVAS_H`, `DESKS`; add what is missing.)

`web/sprites.spec.ts`: extend the layout import with `TABLES`; append:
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

- [ ] **Step 2: Run, expect FAIL**

Run: `bun test web/geometry.spec.ts web/spots.spec.ts web/facing.spec.ts web/shadows.spec.ts web/sprites.spec.ts`
Expected: FAIL (`RD` is 13, `LIFT_POS`, `TABLES`, `MEETING_SEATS`, `TABLE_FOOTPRINTS` do not exist, `drawFrame` has no `floor`).

- [ ] **Step 3: Implement**

`web/layout.ts`:
1. `export const RD = 13` becomes `export const RD = 17` (the file comment line `// The room: 16x13 cells,` becomes `16x17 cells`).
2. After the `DOOR_POS` line add:
```ts
// The lift is on the left wall below the door: avatars change floor through it. The meeting tables (2 by 1 cells, 6 seats each) sit in the strip at the front.
export const LIFT_POS = { gx: 0.5, gy: 13.5 }
```
3. After the `GridPt`/`Desk` type lines add:
```ts
export const TABLES: GridPt[] = [{ gx: 4, gy: 14 }, { gx: 11, gy: 14 }]
export const tablesOn = (floor: number): number => (floor === 0 ? 2 : 1) // floor 0 shows both tables, a repo floor the first
```
4. After the `for (const d of DESKS) { ... }` block add:
```ts
for (const t of TABLES) {
  BLOCKED.add(`${t.gx},${t.gy}`)
  BLOCKED.add(`${t.gx + 1},${t.gy}`)
}
```

`web/spots.ts`:
1. Replace the first lines up to `export type Spot` with:
```ts
// Where an actor goes for a kind of work: cells near furniture, each facing it. A spot is never a desk cell.
import { TABLES, type GridPt } from './layout'

export type SpotKind = 'read' | 'web' | 'plan' | 'coffee' | 'meeting'
export type Place = 'desk' | SpotKind
// back overrides the default (the back to the room at the back walls, the front at the coffee machine); table and seat only on meeting seats
export type Spot = { kind: SpotKind; at: GridPt; flip: boolean; back?: boolean; table?: number; seat?: number }
```
2. At the end of the file add:
```ts
// Six seats around each table, seat 0 at the head (west end), two on each long side, one at the east end. All face the table.
export const MEETING_SEATS = 6
const AROUND: { dx: number; dy: number; flip: boolean; back: boolean }[] = [
  { dx: -0.5, dy: 0.5, flip: false, back: false }, // head
  { dx: 0.5, dy: -0.5, flip: true, back: false }, { dx: 1.5, dy: -0.5, flip: true, back: false }, // north side
  { dx: 0.5, dy: 1.5, flip: false, back: true }, { dx: 1.5, dy: 1.5, flip: false, back: true }, // south side
  { dx: 2.5, dy: 0.5, flip: true, back: true }, // east end
]
TABLES.forEach((t, table) => AROUND.forEach((a, seat) => SPOTS.push({ kind: 'meeting', at: { gx: t.gx + a.dx, gy: t.gy + a.dy }, flip: a.flip, back: a.back, table, seat })))

// Cells around a table for the participants that have no seat, as offsets from the table origin.
export const STANDING: { dx: number; dy: number }[] = [
  { dx: -1.5, dy: 0.5 }, { dx: -0.5, dy: -1.5 }, { dx: -0.5, dy: 2.5 }, { dx: 2.5, dy: -1.5 }, { dx: 2.5, dy: 2.5 }, { dx: 3.5, dy: 0.5 },
]

// The index in SPOTS of a seat of a table.
export const meetingSpot = (table: number, seat: number): number => SPOTS.findIndex((s) => s.kind === 'meeting' && s.table === table && s.seat === seat)
```

`web/facing.ts`: replace `return { flip: s.flip, back: s.kind !== 'coffee' }` with `return { flip: s.flip, back: s.back ?? s.kind !== 'coffee' }`.

`web/shadows.ts`:
1. Extend the layout import with `TABLES`.
2. After the `FOOTPRINTS` array add:
```ts
// The meeting tables: a repo floor shows the first one only, so they are added by count.
export const TABLE_FOOTPRINTS: Foot[] = TABLES.map((t) => ({ gx: t.gx, gy: t.gy, w: 2, d: 1 }))
```
3. Replace `export function buildMask(w = CANVAS_W, h = CANVAS_H): Mask {` with `export function buildMask(w = CANVAS_W, h = CANVAS_H, tables = 0): Mask {` and `for (const f of FOOTPRINTS) {` with `for (const f of [...FOOTPRINTS, ...TABLE_FOOTPRINTS.slice(0, tables)]) {`.

`web/sprites.ts`:
1. Extend the layout import with `tablesOn, TABLES, type GridPt`; import `{ meetingSpot, MEETING_SEATS, SPOTS }` from `./spots` (if `SPOTS` is not already imported there).
2. In `drawRoom`, right after the door block (after the line `p.line(...at(0, 9.9, 33), ...at(0, 11.1, 33), C.trim)`) add:
```ts
  // the lift, left wall below the door, and the board of the meeting rooms
  const lift: P[] = [at(0, 12.7), at(0, 14.3), at(0, 14.3, 34), at(0, 12.7, 34)]
  p.fillPoly(lift, '#aab2c4')
  p.strokePoly(lift, INK)
  p.fillPoly([at(0, 12.85, 3), at(0, 13.4, 3), at(0, 13.4, 30), at(0, 12.85, 30)], '#7d869a')
  p.fillPoly([at(0, 13.6, 3), at(0, 14.15, 3), at(0, 14.15, 30), at(0, 13.6, 30)], '#7d869a')
  p.line(...at(0, 13.5, 1), ...at(0, 13.5, 33), INK)
  p.fillPoly([at(0, 13.2, 36), at(0, 13.8, 36), at(0, 13.8, 39), at(0, 13.2, 39)], '#ff9a1f')
  const mb: P[] = [at(0, 14.9, 15), at(0, 16.6, 15), at(0, 16.6, 37), at(0, 14.9, 37)]
  p.fillPoly(mb, '#f7f7f2')
  p.strokePoly(mb, INK)
  p.line(...at(0, 14.9, 14), ...at(0, 16.6, 14), C.trimd)
  for (const [a, b, z, col] of [[15.2, 16.0, 31, '#3d7be0'], [15.2, 16.3, 26, '#e64c3c'], [15.4, 16.2, 21, '#3cb371']] as const) p.line(...at(0, a, z), ...at(0, b, z), col)
```
3. After `drawRugs` add:
```ts
// ---------- meeting rooms (they depend on the floor, so they are drawn each frame) ----------
const TABLE_RUG = '#5c6b8a'
function meetingRugs(p: Painter, floor: number): void {
  for (let i = 0; i < tablesOn(floor); i++) {
    const t = TABLES[i] as GridPt
    const poly: P[] = [at(t.gx - 1.2, t.gy - 1.2), at(t.gx + 3.2, t.gy - 1.2), at(t.gx + 3.2, t.gy + 2.2), at(t.gx - 1.2, t.gy + 2.2)]
    p.fillPoly(poly, TABLE_RUG)
    p.strokePoly(poly, shade(TABLE_RUG, 0.7))
  }
}

function meetingTable(p: Painter, t: GridPt): void {
  for (const [lx, ly] of [[0.1, 0.1], [1.75, 0.1], [0.1, 0.75], [1.75, 0.75]]) p.box(t.gx + lx, t.gy + ly, 0.15, 0.15, 0, 8, C.leg, C.leg, C.leg)
  p.box(t.gx, t.gy, 2, 1, 8, 3, '#d9c7a0', '#b39e74', '#97835d')
}

function chair(p: Painter, gx: number, gy: number): void {
  p.box(gx - 0.2, gy - 0.2, 0.4, 0.4, 0, 7, '#3d7be0', '#2f62b6', '#274f94')
}
```
4. Replace `let mask: Mask | null = null // the furniture's shadows, baked on first use` with `const masks = new Map<number, Mask>() // the furniture's shadows, baked on first use, one per number of tables shown`, and `export type FrameOpts = { light?: Light; effects?: Effects; selected?: number | null }` with `export type FrameOpts = { light?: Light; effects?: Effects; selected?: number | null; floor?: number }`.
5. In `drawFrame`, replace
```ts
  drawRugs(p, repos)
  applyMask(p, (mask ??= buildMask()))
```
with
```ts
  const floor = opts.floor ?? 0
  drawRugs(p, repos)
  meetingRugs(p, floor)
  const tables = tablesOn(floor)
  let mask = masks.get(tables)
  if (!mask) masks.set(tables, (mask = buildMask(CANVAS_W, CANVAS_H, tables)))
  applyMask(p, mask)
```
(`CANVAS_W`, `CANVAS_H` come from the layout import; add them if missing.) Then, after the `for (const make of DECOR) items.push(make(p, sipper ? steam(now) : null))` line add:
```ts
  for (let i = 0; i < tables; i++) {
    const t = TABLES[i] as GridPt
    items.push({ depth: t.gx + 1 + t.gy + 0.5, draw: () => meetingTable(p, t) })
    for (let k = 0; k < MEETING_SEATS; k++) {
      const at0 = (SPOTS[meetingSpot(i, k)] as (typeof SPOTS)[number]).at
      items.push({ depth: at0.gx + at0.gy - 0.05, draw: () => chair(p, at0.gx, at0.gy) })
    }
  }
```
(`const floor` already exists from this step; `const tables` is used above. The existing line `const repos = rugRepos(sessions.values())` stays until Task 6.)

- [ ] **Step 4: Run, expect PASS**

Run: `bun test daemon shared web` (from the repo root). Expected: PASS. If a test outside this list breaks only because the canvas is bigger or `RD` changed (look for `364`, `248`, `13`), update the number; do not weaken the claim.
Then one gate: `bun build web/main.ts --target browser --outdir /tmp/os-build`. Expected: builds.
Then view it once: render `drawRoom` plus `drawFrame` for floor 0 and floor 1 to a PNG with a throwaway script in the scratchpad (a `Painter` to PNG; `bun` has no PNG encoder built in, so write the raw RGBA through `zlib` into a minimal PNG, or open the page in Task 12 instead and check the strip then). If the lift, the board, the table and its six chairs overlap anything, fix the coordinates in this task.

- [ ] **Step 5: Commit**

```
git -C ~/ghq/github.com/hokanosekai/openspace add web
git -C ~/ghq/github.com/hokanosekai/openspace commit -m "feat(openspace): the room grows with a lift and two meeting tables"
```

---

### Task 6: Page floors: choice, mini building, PageUp/PageDown, slide

**Files:**
- Create: `web/floors.ts`, `web/floors.spec.ts`, `web/building.ts`
- Modify: `web/scene.ts`, `web/sprites.ts`, `web/main.ts`, `web/index.html`, `web/style.css`
- Modify (tests): `web/scene.spec.ts`, `web/sprites.spec.ts`

A session that changes floor is placed at once at its new seat in this task; the lift walk comes in Task 7.

- [ ] **Step 1: Write the failing tests**

`web/floors.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import type { FloorInfo } from '../shared/wire'
import { FAIL_ALERT_MS, floorChoice, slabsOf, slabTitle, slideFrames, stepFloor } from './floors'

const F = (n: number, repo: string | null = null, count = 1): FloorInfo => ({ n, repo, count })
const floors = [F(0), F(1, 'mono', 2), F(2, 'infra', 3)]

describe('floorChoice', () => {
  test('the stored floor when it exists, else the shared floor', () => {
    expect(floorChoice('2', floors)).toBe(2)
    expect(floorChoice('3', floors)).toBe(0)
    expect(floorChoice(null, floors)).toBe(0)
    expect(floorChoice('x', floors)).toBe(0)
    expect(floorChoice('1.5', floors)).toBe(0)
  })
})

describe('stepFloor', () => {
  test('PageUp goes one floor up, PageDown one down, never past the ends', () => {
    expect(stepFloor(0, floors, 1)).toBe(1)
    expect(stepFloor(1, floors, 1)).toBe(2)
    expect(stepFloor(2, floors, 1)).toBe(2)
    expect(stepFloor(1, floors, -1)).toBe(0)
    expect(stepFloor(0, floors, -1)).toBe(0)
  })
  test('a floor that is not there steps to the shared floor', () => expect(stepFloor(7, floors, 1)).toBe(0))
})

describe('slabsOf', () => {
  const sv = (floor: number, over: object = {}) => ({ floor, status: 'working' as const, lastToolFailedAt: null as number | null, ...over })
  test('top floor first, the current one flagged, counts and repos carried over', () => {
    const slabs = slabsOf(floors, [], 1, 0)
    expect(slabs.map((s) => s.n)).toEqual([2, 1, 0])
    expect(slabs.map((s) => s.current)).toEqual([false, true, false])
    expect(slabs[1]).toMatchObject({ repo: 'mono', count: 2 })
  })
  test('a slab is in alert while a session there waits on a permission', () => {
    const slabs = slabsOf(floors, [sv(2, { status: 'waiting_perm' }), sv(1)], 0, 1000)
    expect(slabs.map((s) => s.alert)).toEqual([true, false, false])
  })
  test('a failed tool call alerts for 10 seconds, then no more', () => {
    expect(slabsOf(floors, [sv(1, { lastToolFailedAt: 1000 })], 0, 1000 + FAIL_ALERT_MS - 1).find((s) => s.n === 1)!.alert).toBe(true)
    expect(slabsOf(floors, [sv(1, { lastToolFailedAt: 1000 })], 0, 1000 + FAIL_ALERT_MS).find((s) => s.n === 1)!.alert).toBe(false)
  })
})

describe('labels and slide', () => {
  test('the title is the repo and the session count', () => {
    expect(slabTitle({ repo: 'mono', count: 2 })).toBe('mono · 2 sessions')
    expect(slabTitle({ repo: null, count: 1 })).toBe('shared floor · 1 session')
  })
  test('the new floor slides in from below when going up and from above when going down', () => {
    expect(slideFrames(1)[0]!.transform).toBe('translateY(14%)')
    expect(slideFrames(-1)[0]!.transform).toBe('translateY(-14%)')
    expect(slideFrames(1).at(-1)).toEqual({ transform: 'none', opacity: 1 })
  })
})
```

Append to `web/scene.spec.ts` (add `import { sv } from './fixtures'` only if absent; the file already has it):
```ts
describe('floors', () => {
  test('two sessions on different floors take the same spot index: the spots are per floor', () => {
    const sc = new Scene()
    const sessions = new Map([
      [1, sv(1, 0, { status: 'working', tool: 'Read', floor: 0 })],
      [2, sv(2, 0, { status: 'working', tool: 'Read', floor: 1 })],
    ])
    sc.sync(sessions.values(), true)
    for (let t = 0; t <= 3000; t += 100) sc.tick(sessions, t, t)
    const a = sc.actors.get(1)!, b = sc.actors.get(2)!
    expect(a.spot).not.toBeNull()
    expect(b.spot).toBe(a.spot)
  })
  test('a session that changes floor is placed at its new seat', () => {
    const sc = new Scene()
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(1)
    expect(a.pos).toEqual(seatSpots(5).stand)
    expect(a.path.length).toBe(0)
  })
  test('its subagent follows it', () => {
    const sc = new Scene()
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    sc.sync([sv(1, 0, { floor: 0, agents: ag })], true)
    sc.tick(new Map([[1, sv(1, 0, { floor: 0, agents: ag })]]), 0, 0)
    sc.sync([sv(1, 5, { floor: 1, agents: ag })])
    expect(sc.helpers.get('1:a')!.floor).toBe(1)
  })
  test('settle puts every walker of a floor at its target', () => {
    const sc = new Scene()
    sc.sync([sv(1, 0)])
    expect(sc.actors.get(1)!.path.length).toBeGreaterThan(0)
    sc.setView(0)
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(0).stand)
    expect(sc.actors.get(1)!.path.length).toBe(0)
  })
})
```

Append to `web/sprites.spec.ts`:
```ts
describe('floor filter', () => {
  test('a frame shows only the avatars of the floor it is asked for', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const sessions = new Map([[1, sv(1, 0, { floor: 0 })], [2, sv(2, 0, { floor: 1 })]])
    sc.sync(sessions.values(), true)
    expect(drawFrame(p, sc, sessions, 0, new Map(), { floor: 1 }).map((h) => h.pid)).toEqual([2])
    expect(drawFrame(p, sc, sessions, 0, new Map(), { floor: 0 }).map((h) => h.pid)).toEqual([1])
  })
})
```

- [ ] **Step 2: Run, expect FAIL**

Run: `bun test web/floors.spec.ts web/scene.spec.ts web/sprites.spec.ts`
Expected: FAIL (`./floors` missing, no `floor` on walkers, no `setView`, `drawFrame` shows everyone).

- [ ] **Step 3: Implement**

`web/floors.ts`:
```ts
// Which floor the page shows, and the slabs of the mini building. Pure: floors and views in, states out.
import type { FloorInfo, SessionView } from '../shared/wire'

export const FLOOR_KEY = 'openspace.floor'
export const FAIL_ALERT_MS = 10_000 // a failed tool call keeps its slab orange this long
export const SLIDE_MS = 300

// The stored floor when it still exists, else the shared floor.
export function floorChoice(stored: string | null, floors: readonly FloorInfo[]): number {
  const n = stored === null ? Number.NaN : Number(stored)
  return Number.isInteger(n) && floors.some((f) => f.n === n) ? n : 0
}

// PageUp is one floor up, PageDown one down, never past the ends.
export function stepFloor(cur: number, floors: readonly FloorInfo[], dir: 1 | -1): number {
  const ns = floors.map((f) => f.n).sort((a, b) => a - b)
  const i = ns.indexOf(cur)
  if (i < 0) return 0
  return ns[Math.min(ns.length - 1, Math.max(0, i + dir))] as number
}

export type Slab = { n: number; repo: string | null; count: number; current: boolean; alert: boolean }

// One slab per floor, the top floor first. A slab is in alert while a session of that floor waits on a permission or just had a failed tool call.
export function slabsOf(floors: readonly FloorInfo[], sessions: Iterable<Pick<SessionView, 'floor' | 'status' | 'lastToolFailedAt'>>, current: number, now: number): Slab[] {
  const alert = new Set<number>()
  for (const s of sessions) if (s.status === 'waiting_perm' || (s.lastToolFailedAt !== null && now - s.lastToolFailedAt < FAIL_ALERT_MS)) alert.add(s.floor)
  return [...floors].sort((a, b) => b.n - a.n).map((f) => ({ n: f.n, repo: f.repo, count: f.count, current: f.n === current, alert: alert.has(f.n) }))
}

export const slabTitle = (s: Pick<Slab, 'repo' | 'count'>): string => `${s.repo ?? 'shared floor'} · ${s.count} session${s.count === 1 ? '' : 's'}`

// dir +1 when the viewer goes up (the new floor comes in from below), -1 when it goes down.
export const slideFrames = (dir: 1 | -1): { transform: string; opacity: number }[] => [
  { transform: `translateY(${dir * 14}%)`, opacity: 0.2 },
  { transform: 'none', opacity: 1 },
]
```

`web/building.ts`:
```ts
// The mini building on the right edge: one isometric slab per floor, a raised hand on a slab in alert. Text only through attributes.
import { slabTitle, type Slab } from './floors'

const NS = 'http://www.w3.org/2000/svg'
let last = ''

function node(tag: string, attrs: Record<string, string>): SVGElement {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  return e as SVGElement
}

// Rebuilt only when the slabs change, so a hover tooltip is not torn down every frame.
export function renderBuilding(root: HTMLElement, slabs: readonly Slab[], pick: (n: number) => void): void {
  const key = JSON.stringify(slabs)
  if (key === last) return
  last = key
  root.replaceChildren()
  for (const s of slabs) {
    const b = document.createElement('button')
    b.className = `slab${s.current ? ' current' : ''}${s.alert ? ' alert' : ''}`
    b.title = slabTitle(s)
    b.setAttribute('aria-label', `${slabTitle(s)}${s.current ? ', shown' : ''}${s.alert ? ', needs attention' : ''}`)
    b.addEventListener('click', () => pick(s.n))
    const svg = node('svg', { viewBox: '0 0 44 26', width: '66', height: '39' })
    svg.append(
      node('polygon', { class: 'l', points: '2,14 22,22 22,26 2,18' }),
      node('polygon', { class: 'r', points: '22,22 42,14 42,18 22,26' }),
      node('polygon', { class: 'top', points: '22,6 42,14 22,22 2,14' }),
    )
    if (s.alert) {
      svg.append(
        node('rect', { class: 'hand', x: '28', y: '2', width: '5', height: '3' }),
        node('rect', { class: 'hand', x: '28', y: '0', width: '1', height: '2' }),
        node('rect', { class: 'hand', x: '30', y: '-1', width: '1', height: '3' }),
        node('rect', { class: 'hand', x: '32', y: '0', width: '1', height: '2' }),
      )
    }
    b.append(svg)
    root.append(b)
  }
}
```

`web/scene.ts`:
1. `export type Walker = { pos: GridPt; path: GridPt[]; target: GridPt; home: GridPt; place: Place; spot: number | null; hyst: Hysteresis }` becomes `export type Walker = { pos: GridPt; path: GridPt[]; target: GridPt; home: GridPt; place: Place; spot: number | null; hyst: Hysteresis; floor: number }`.
2. After `const same = ...` add `const spotKey = (floor: number, i: number): string => `${floor}:${i}``.
3. In the class: `private taken = new Set<number>() // indexes into SPOTS` becomes `view = 0 // the floor the page shows\n  private taken = new Set<string>() // floor:index into SPOTS`.
4. In `sync`, in the `if (a) { ... }` block, after `a.family = modelFamily(s.model)` add:
```ts
        if (a.floor !== s.floor) {
          a.leaving = false
          this.changeFloor(a, s.floor, spot)
        }
```
and in the `this.actors.set(s.pid, {` literal add `floor: s.floor,` after `place: 'desk', spot: null, hyst: new Hysteresis(), leaving: false,` (same object).
5. Add methods (next to `release`):
```ts
  // The page shows another floor: its walkers stop where they were going, so nothing is caught mid-way between two furniture.
  setView(floor: number): void {
    this.view = floor
    this.settle(floor)
  }

  settle(floor: number): void {
    for (const w of [...this.actors.values(), ...this.helpers.values()]) {
      if (w.floor !== floor) continue
      w.pos = { ...w.target }
      w.path = []
    }
  }

  // The floor of a session changed: it is at its new seat at once.
  private changeFloor(w: Walker, to: number, home: GridPt): void {
    this.release(w)
    w.floor = to
    w.hyst = new Hysteresis()
    w.home = home
    w.place = 'desk'
    w.target = home
    w.pos = { ...home }
    w.path = []
  }
```
6. `release`: `if (w.spot !== null) this.taken.delete(w.spot)` becomes `if (w.spot !== null) this.taken.delete(spotKey(w.floor, w.spot))`.
7. `nearestFree(kind: Place, from: GridPt)` becomes `nearestFree(kind: Place, from: GridPt, floor: number)` and `if (s.kind !== kind || this.taken.has(i)) return` becomes `if (s.kind !== kind || this.taken.has(spotKey(floor, i))) return`.
8. In `go`: `const i = this.nearestFree(want, w.pos)` becomes `const i = this.nearestFree(want, w.pos, w.floor)` and `this.taken.add(i)` becomes `this.taken.add(spotKey(w.floor, i))`.
9. In `syncHelpers`: the `want` map type gets `floor: number` (`Map<string, { owner: Actor; pid: number; agentId: string; type: string; home: GridPt; floor: number }>`) and the `want.set(...)` call gets `floor: s.floor`; after `if (h) h.family = w.owner.family` add:
```ts
      if (h && h.floor !== w.floor) {
        h.leaving = false
        this.changeFloor(h, w.floor, w.home)
      }
```
and the `this.helpers.set(key, { ... })` literal gets `floor: w.floor,`.

`web/sprites.ts`, in `drawFrame`:
1. Replace `const repos = rugRepos(sessions.values())` with:
```ts
  const floor = opts.floor ?? 0
  const here = [...sessions.values()].filter((s) => s.floor === floor)
  const repos = rugRepos(here)
```
and remove the now duplicate `const floor = opts.floor ?? 0` line added in Task 5 (keep one).
2. In the typists loop, `if (!s || s.seat === null || a.path.length > 0 || a.leaving) continue` becomes `if (!s || s.seat === null || a.path.length > 0 || a.leaving || a.floor !== floor) continue`.
3. `for (const s of sessions.values()) if (s.seat !== null) bySeat.set(s.seat, s)` becomes `for (const s of here) if (s.seat !== null) bySeat.set(s.seat, s)`.
4. The first line of the actors loop body `for (const a of scene.actors.values()) {` gets, as its first statement, `if (a.floor !== floor) continue`; same first statement `if (h.floor !== floor) continue` in `for (const h of scene.helpers.values()) {`.

`web/index.html`: after the `</div>` that closes `#stage` add `<nav id="building" aria-label="Floors" hidden></nav>`.

`web/style.css` append:
```css
#building { position: fixed; right: 16px; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; z-index: 10; }
#building[hidden] { display: none; }
.slab { all: unset; display: block; width: 66px; height: 39px; margin-top: -12px; cursor: pointer; }
.slab:first-child { margin-top: 0; }
.slab:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.slab svg { display: block; overflow: visible; shape-rendering: crispEdges; }
.slab polygon { stroke: #07080d; stroke-width: 1.5; stroke-linejoin: round; }
.slab .top { fill: #3a4466; }
.slab .l { fill: #2b3350; }
.slab .r { fill: #222a44; }
.slab.current .top { fill: #f4c430; }
.slab.current .l { fill: #c9a024; }
.slab.current .r { fill: #a8831c; }
.slab.alert .top { fill: #ff9a1f; }
.slab.alert .l { fill: #c97612; }
.slab.alert .r { fill: #a35f0e; }
.slab .hand { fill: #ffd9a0; stroke: #07080d; stroke-width: 0.5; }
.slab:hover .top { filter: brightness(1.2); }
```

`web/main.ts`:
1. Imports: change `import type { Patch, SessionView } from '../shared/wire'` to `import type { FloorInfo, Patch, SessionView } from '../shared/wire'`; add
```ts
import { renderBuilding } from './building'
import { FLOOR_KEY, floorChoice, slabsOf, SLIDE_MS, slideFrames, stepFloor } from './floors'
```
2. After `const effects = new Effects()` add:
```ts
let floors: FloorInfo[] = [{ n: 0, repo: null, count: 0 }]
let viewFloor = 0
let firstLoad = true
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const store = {
  get: (k: string): string | null => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string): void => { try { localStorage.setItem(k, v) } catch { /* storage may be off */ } },
  del: (k: string): void => { try { localStorage.removeItem(k) } catch { /* storage may be off */ } },
}
```
3. After `const panel = $<HTMLElement>('panel')` add `const building = $<HTMLElement>('building')`.
4. After the `rename` function add:
```ts
function showFloor(n: number, slide = true): void {
  if (n === viewFloor || !floors.some((f) => f.n === n)) return
  const dir = n > viewFloor ? 1 : -1
  viewFloor = n
  store.set(FLOOR_KEY, String(n))
  scene.setView(n)
  if (slide && !reduced) wrap.animate(slideFrames(dir), { duration: SLIDE_MS, easing: 'ease-out' })
}

// floors changed: the page falls back to the shared floor when the one it shows is gone
function setMeta(f: FloorInfo[]): void {
  floors = f
  if (!floors.some((x) => x.n === viewFloor)) showFloor(0)
}
```
5. In `hud`, replace `const corridor = all.filter((s) => s.seat === null).map((s) => nameOf(s.pid))` with `const corridor = all.filter((s) => s.seat === null && s.floor === viewFloor).map((s) => nameOf(s.pid))`.
6. In `apply`, replace the final `} else scene.addFlight(...)` branch: 
```ts
  } else if (p.kind === 'meta') setMeta(p.floors)
  else scene.addFlight(posOf(p.flight.from), p.flight.to === null ? DOOR_POS : posOf(p.flight.to), performance.now())
```
(the `removed` branch above keeps its closing brace; the structure is `if session {...} else if removed {...} else if meta ... else flight`.)
7. In `load`, replace `const j = (await r.json()) as { sessions: SessionView[] }` with `const j = (await r.json()) as { sessions: SessionView[]; floors?: FloorInfo[] }`, and after `sessions.clear()` / the `for (const s of j.sessions) sessions.set(s.pid, s)` line add:
```ts
    if (Array.isArray(j.floors) && j.floors.length > 0) floors = j.floors
    const want = firstLoad ? floorChoice(store.get(FLOOR_KEY), floors) : viewFloor
    firstLoad = false
    viewFloor = floors.some((f) => f.n === want) ? want : 0
    scene.setView(viewFloor)
```
8. In the keydown handler add, after the `Alt` line:
```ts
  if (ev.key === 'PageUp' || ev.key === 'PageDown') {
    ev.preventDefault()
    showFloor(stepFloor(viewFloor, floors, ev.key === 'PageUp' ? 1 : -1))
  }
```
9. In the 100 ms loop: change the `drawFrame` options to `{ light, effects, selected, floor: viewFloor }`, and before `renderLabels()` add:
```ts
  building.hidden = floors.length < 2
  renderBuilding(building, slabsOf(floors, sessions.values(), viewFloor, Date.now()), (n) => showFloor(n))
```

- [ ] **Step 4: Run, expect PASS**

Run: `bun test daemon shared web` (from the repo root). Expected: PASS.
Then one gate: `bun build web/main.ts --target browser --outdir /tmp/os-build`. Expected: builds.

- [ ] **Step 5: Commit**

```
git -C ~/ghq/github.com/hokanosekai/openspace add web
git -C ~/ghq/github.com/hokanosekai/openspace commit -m "feat(openspace): floors on the page with a mini building, PageUp and PageDown"
```

---

### Task 7: Lift walk on a floor change (`web/scene.ts`)

On the floor on screen the avatar walks to the lift and is gone from it; on the new floor, if it is on screen, it comes out of the lift and walks to its seat. A floor not on screen plays nothing.

**Files:**
- Modify: `web/scene.ts`
- Modify (tests): `web/scene.spec.ts`

- [ ] **Step 1: Write the failing tests**

Add `LIFT_POS` to the existing `./layout` import of `web/scene.spec.ts` (`import { DOOR_POS, LIFT_POS, seatSpots } from './layout'`) and append:
```ts
describe('the lift', () => {
  const run = (sc: Scene, n = 300) => { for (let i = 0; i < n; i++) sc.step(100) }
  test('on screen, a session that changes floor walks to the lift and is gone from its floor on arrival', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(0)
    expect(a.riding).toBe(1)
    expect(a.target).toEqual(LIFT_POS)
    expect(a.path.length).toBeGreaterThan(0)
    run(sc)
    expect(a.floor).toBe(1)
    expect(a.riding).toBeNull()
    expect(a.pos).toEqual(seatSpots(5).stand) // the new floor is off screen: it is simply there
    expect(a.path.length).toBe(0)
  })
  test('when the new floor is on screen it comes out of the lift and walks to its seat', () => {
    const sc = new Scene()
    sc.setView(1)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(1)
    expect(a.pos).toEqual(LIFT_POS)
    expect(a.path.length).toBeGreaterThan(0)
    run(sc)
    expect(a.pos).toEqual(seatSpots(5).stand)
  })
  test('a floor not on screen plays nothing: both floors off screen, the avatar is at its seat at once', () => {
    const sc = new Scene()
    sc.setView(2)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(1)
    expect(a.pos).toEqual(seatSpots(5).stand)
    expect(a.path.length).toBe(0)
  })
  test('a session that arrives on a floor not on screen is at its seat at once, no walk from the door', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([sv(1, 0, { floor: 1 })])
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(0).stand)
    expect(sc.actors.get(1)!.path.length).toBe(0)
  })
  test('the subagents ride with their session', () => {
    const sc = new Scene()
    sc.setView(0)
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    sc.sync([sv(1, 0, { floor: 0, agents: ag })], true)
    sc.tick(new Map([[1, sv(1, 0, { floor: 0, agents: ag })]]), 0, 0)
    sc.sync([sv(1, 5, { floor: 1, agents: ag })])
    const h = sc.helpers.get('1:a')!
    expect(h.riding).toBe(1)
    expect(h.target).toEqual(LIFT_POS)
    run(sc)
    expect(h.floor).toBe(1)
  })
  test('while it rides the avatar takes no tool spot', () => {
    const sc = new Scene()
    sc.setView(0)
    const s0 = sv(1, 0, { floor: 0 })
    sc.sync([s0], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    sc.tick(new Map([[1, sv(1, 5, { floor: 1, status: 'working', tool: 'Read' })]]), 5000, 5000)
    expect(sc.actors.get(1)!.place).toBe('desk')
  })
  test('the viewer changing floor while it rides lets it arrive where it is going', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    sc.setView(1)
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(1)
    expect(a.riding).toBeNull()
    expect(a.pos).toEqual(seatSpots(5).stand)
  })
  test('a session that leaves while it rides walks to the door', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    sc.sync([])
    const a = sc.actors.get(1)!
    expect(a.leaving).toBe(true)
    expect(a.riding).toBeNull()
  })
})
```
Also update the three Task 6 tests that now behave differently: "a session that changes floor is placed at its new seat" runs with `view` 0 and the new floor 1 off screen, so it still holds; "its subagent follows it" must `run(sc)` before checking `.floor`: change its last line to `for (let i = 0; i < 300; i++) sc.step(100); expect(sc.helpers.get('1:a')!.floor).toBe(1)`.

- [ ] **Step 2: Run, expect FAIL**

Run: `bun test web/scene.spec.ts`
Expected: FAIL (`riding` does not exist, the floor change is instant).

- [ ] **Step 3: Implement**

`web/scene.ts`:
1. Import: `import { DOOR_POS, LIFT_POS, seatSpots, walkable, type GridPt } from './layout'`.
2. `Walker` gets `riding: number | null` (floor it is riding to, null otherwise): `...; hyst: Hysteresis; floor: number; riding: number | null }`.
3. Every place that builds a walker gets `riding: null` next to `floor`: the `this.actors.set(s.pid, {` literal and the `this.helpers.set(key, {` literal.
4. In `sync`, replace the actor creation position so a floor that is not on screen plays nothing: compute `const inst = instant || s.floor !== this.view` before the `if (!a) {` and use it in the literal: `pos: inst ? { ...spot } : { ...DOOR_POS }, path: inst ? [] : route(DOOR_POS, spot),` (replacing `instant ? ... : ...` in both).
5. In `sync`, in the block that marks leaving (`if (!seen.has(a.pid) && !a.leaving) {`), add `a.riding = null` after `this.release(a)`.
6. Replace `changeFloor` and add `arrive`:
```ts
  // The floor of a session changed. On screen the avatar walks to the lift and is gone from its floor on arrival; the new floor, if it is on screen, shows it coming out of the lift.
  // A floor not on screen plays nothing.
  private changeFloor(w: Walker, to: number, home: GridPt): void {
    this.release(w)
    w.hyst = new Hysteresis()
    w.home = home
    w.place = 'desk'
    if (to === w.floor) {
      // it came back before the lift took it
      w.riding = null
      w.target = home
      w.path = route(w.pos, home)
      return
    }
    if (w.floor === this.view) {
      if (w.riding === null) {
        w.target = LIFT_POS
        w.path = route(w.pos, LIFT_POS)
      }
      w.riding = to
      return
    }
    this.arrive(w, to)
  }

  private arrive(w: Walker, to: number): void {
    w.floor = to
    w.riding = null
    w.target = w.home
    if (to === this.view) {
      w.pos = { ...LIFT_POS }
      w.path = route(LIFT_POS, w.home)
    } else {
      w.pos = { ...w.home }
      w.path = []
    }
  }
```
7. Replace `settle` with:
```ts
  settle(floor: number): void {
    for (const w of [...this.actors.values(), ...this.helpers.values()]) {
      if (w.riding === floor) this.arrive(w, floor) // arrives where it was going
      if (w.floor !== floor) continue
      w.pos = { ...w.target }
      w.path = []
    }
  }
```
(`arrive` into the view floor puts the walker at the lift with a path; `settle` then puts it at its target, which is its home: no lift walk if the viewer jumps there.)
8. In `tick`, add `|| a.riding !== null` to the actor skip: `if (a.leaving || a.riding !== null || !s || s.status === 'stale') continue`, and `|| h.riding !== null` to the helper skip: `if (h.leaving || h.riding !== null || !s || !ag || s.status === 'stale') continue`.
9. In `step`, after `this.advance(a, d)` add `if (a.riding !== null && a.path.length === 0) this.arrive(a, a.riding)`, and after `this.advance(h, d)` the same with `h`.

- [ ] **Step 4: Run, expect PASS**

Run: `bun test daemon shared web`. Expected: PASS.
Then one gate: `bun build web/main.ts --target browser --outdir /tmp/os-build`. Expected: builds.

- [ ] **Step 5: Commit**

```
git -C ~/ghq/github.com/hokanosekai/openspace add web
git -C ~/ghq/github.com/hokanosekai/openspace commit -m "feat(openspace): avatars change floor through the lift"
```

---

### Task 8: Meetings (`web/meeting.ts`, `web/scene.ts`, `web/anim.ts`)

**Files:**
- Create: `web/meeting.ts`, `web/meeting.spec.ts`
- Modify: `web/scene.ts`, `web/anim.ts`
- Modify (tests): `web/scene.spec.ts`, `web/anim.spec.ts`

- [ ] **Step 1: Write the failing tests**

`web/meeting.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { TABLES } from './layout'
import { destOf, inMeeting, pickTable } from './meeting'
import { MEETING_SEATS, SPOTS, STANDING, meetingSpot } from './spots'

const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
const s = (over: object = {}) => ({ status: 'working' as const, tool: 'Agent', agents: ag, ...over })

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

describe('pickTable', () => {
  test('the lowest free table of the floor', () => {
    expect(pickTable(0, new Set())).toEqual({ table: 0, seated: true, floor: 0 })
    expect(pickTable(0, new Set([0]))).toEqual({ table: 1, seated: true, floor: 0 })
  })
  test('a repo floor has one table', () => {
    expect(pickTable(1, new Set())).toEqual({ table: 0, seated: true, floor: 1 })
    expect(pickTable(1, new Set([0]))).toEqual({ table: 0, seated: false, floor: 1 })
  })
  test('no free table: the meeting stands around table 0', () => expect(pickTable(0, new Set([0, 1]))).toEqual({ table: 0, seated: false, floor: 0 }))
})

describe('destOf', () => {
  test('the owner takes the head, the others the seats in order', () => {
    const slot = { table: 0, seated: true, floor: 0 }
    expect(destOf(slot, 0)).toEqual({ spot: meetingSpot(0, 0), at: (SPOTS[meetingSpot(0, 0)] as (typeof SPOTS)[number]).at })
    expect(destOf(slot, 3).spot).toBe(meetingSpot(0, 3))
    expect(destOf({ table: 1, seated: true, floor: 0 }, 5).spot).toBe(meetingSpot(1, 5))
  })
  test('more than six: the overflow stands around the table, on cells of its own', () => {
    const slot = { table: 0, seated: true, floor: 0 }
    const t = TABLES[0] as (typeof TABLES)[number]
    const d = destOf(slot, MEETING_SEATS)
    expect(d.spot).toBeNull()
    expect(d.at).toEqual({ gx: t.gx + (STANDING[0] as (typeof STANDING)[number]).dx, gy: t.gy + (STANDING[0] as (typeof STANDING)[number]).dy })
    expect(destOf(slot, MEETING_SEATS + 1).at).not.toEqual(d.at)
  })
  test('without a seated table everybody stands, the owner included', () => {
    const slot = { table: 0, seated: false, floor: 0 }
    expect(destOf(slot, 0).spot).toBeNull()
    expect(destOf(slot, 1).at).not.toEqual(destOf(slot, 0).at)
  })
})
```

Append to `web/anim.spec.ts`:
```ts
describe('poseOf at a meeting', () => {
  test('a working session at the table thinks, a session that asked for a permission still raises its hand, walking walks', () => {
    expect(poseOf({ status: 'working', tool: 'Agent', place: 'meeting', walking: false })).toBe('think')
    expect(poseOf({ status: 'waiting_perm', tool: 'Agent', place: 'meeting', walking: false })).toBe('wave')
    expect(poseOf({ status: 'working', tool: 'Agent', place: 'meeting', walking: true })).toBe('walk')
  })
})
```
(use the file's existing `poseOf` import.)

Append to `web/scene.spec.ts` (add imports `meetingSpot` from `./spots` and `TABLES` from `./layout`):
```ts
describe('meetings', () => {
  const agents = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, type: 'Explore', desc: '', startedAt: i }))
  const mk = (pid: number, seat: number, over: object = {}) => sv(pid, seat, { status: 'working', tool: 'Agent', agents: agents(2), ...over })
  const settleAll = (sc: Scene, m: Map<number, SessionView>, from = 0) => { for (let i = 0; i < 200; i++) { sc.tick(m, from + i * 100, from + i * 100); sc.step(100) } }
  test('a session waiting on its subagents sits at the head of a table, its subagents around it', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0)]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    const a = sc.actors.get(1)!
    expect(a.place).toBe('meeting')
    expect(a.spot).toBe(meetingSpot(0, 0))
    expect(sc.helpers.get('1:a0')!.spot).toBe(meetingSpot(0, 1))
    expect(sc.helpers.get('1:a1')!.spot).toBe(meetingSpot(0, 2))
  })
  test('when the meeting ends everyone walks back to their desk', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0)]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    m.set(1, mk(1, 0, { tool: undefined, status: 'idle' }))
    settleAll(sc, m, 100_000)
    expect(sc.actors.get(1)!.place).toBe('desk')
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(0).stand)
    expect(sc.helpers.get('1:a0')!.place).toBe('desk')
  })
  test('a subagent that starts during the meeting walks straight to the table', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { agents: agents(1) })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    m.set(1, mk(1, 0, { agents: agents(2) }))
    sc.sync(m.values())
    settleAll(sc, m, 100_000)
    expect(sc.helpers.get('1:a1')!.spot).toBe(meetingSpot(0, 2))
  })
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
  test('more than six participants: the overflow stands, never on a seat of the table', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { agents: agents(7) })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    const spots = [...sc.helpers.values()].map((h) => h.spot)
    expect(spots.filter((x) => x === null).length).toBe(2)
    expect(new Set(spots.filter((x) => x !== null)).size).toBe(5)
  })
  test('a meeting wins over a tool spot', () => {
    const sc = new Scene()
    const read = new Map([[1, sv(1, 0, { status: 'working', tool: 'Read' })]])
    sc.sync(read.values(), true)
    settleAll(sc, read)
    expect(sc.actors.get(1)!.place).toBe('read')
    const m = new Map([[1, mk(1, 0)]])
    settleAll(sc, m, 100_000)
    expect(sc.actors.get(1)!.place).toBe('meeting')
  })
  test('a permission asked during the meeting keeps the session at the table', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0)]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    m.set(1, mk(1, 0, { status: 'waiting_perm' }))
    settleAll(sc, m, 100_000)
    expect(sc.actors.get(1)!.place).toBe('meeting')
  })
  test('the table is free again once its meeting is over', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { arrivedAt: 1 })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    m.set(1, mk(1, 0, { tool: undefined, status: 'idle', arrivedAt: 1 }))
    settleAll(sc, m, 100_000)
    m.set(1, mk(1, 0, { arrivedAt: 1 }))
    settleAll(sc, m, 200_000)
    expect(sc.actors.get(1)!.spot).toBe(meetingSpot(0, 0))
  })
})
```
(`TABLES` is imported only if a test uses it; drop the import if unused.)

- [ ] **Step 2: Run, expect FAIL**

Run: `bun test web/meeting.spec.ts web/anim.spec.ts web/scene.spec.ts`
Expected: FAIL (`./meeting` missing; `'meeting'` pose and scene behaviour missing).

- [ ] **Step 3: Implement**

`web/meeting.ts`:
```ts
// Meeting rooms: when a session is in one, which table it takes, and where each participant goes. Pure.
import type { SessionView } from '../shared/wire'
import { TABLES, tablesOn, type GridPt } from './layout'
import { MEETING_SEATS, SPOTS, STANDING, meetingSpot } from './spots'

const MEETING_TOOLS = new Set(['Agent', 'Task'])

// The main thread waits on Agent (or the older Task) and at least one subagent is live. A background subagent never starts one: the session is not running Agent then.
export const inMeeting = (s: Pick<SessionView, 'status' | 'tool' | 'agents'>): boolean =>
  s.status !== 'stale' && s.tool !== undefined && MEETING_TOOLS.has(s.tool) && s.agents.length > 0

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
```

`web/anim.ts`, in `poseOf`, after `if (i.status === 'waiting_perm') return 'wave'` add:
```ts
  if (i.place === 'meeting') return 'think' // at the table: no monitor, no keys
```

`web/scene.ts`:
1. Add imports: `import { destOf, inMeeting, pickTable, type Slot } from './meeting'`.
2. In the class, add the field `private meets = new Map<number, Slot>() // pid -> the table its meeting holds`.
3. Add methods (next to `go`):
```ts
  // A meeting starts with the session and its live subagents and ends as soon as either condition fails; it takes the lowest free table of its floor.
  private syncMeetings(sessions: ReadonlyMap<number, SessionView>): void {
    for (const [pid, slot] of [...this.meets]) {
      const s = sessions.get(pid)
      if (!s || !inMeeting(s) || s.floor !== slot.floor) this.meets.delete(pid)
    }
    const starting = [...sessions.values()]
      .filter((s) => {
        const a = this.actors.get(s.pid)
        return inMeeting(s) && !this.meets.has(s.pid) && a !== undefined && !a.leaving && a.riding === null
      })
      .sort((a, b) => a.arrivedAt - b.arrivedAt)
    for (const s of starting) {
      const used = new Set<number>()
      for (const slot of this.meets.values()) if (slot.seated && slot.floor === s.floor) used.add(slot.table)
      this.meets.set(s.pid, pickTable(s.floor, used))
    }
  }

  // Participant k (0 is the session) of a meeting goes to its seat, or stands around the table.
  private meetGo(w: Walker, slot: Slot, k: number): void {
    const d = destOf(slot, k)
    if (w.place === 'meeting' && w.spot === d.spot && same(w.target, d.at)) return
    this.release(w)
    w.hyst = new Hysteresis()
    w.place = 'meeting'
    w.spot = d.spot
    w.target = d.at
    w.path = route(w.pos, d.at)
  }
```
4. In `tick`, after `this.syncHelpers(sessions.values())` add `this.syncMeetings(sessions)`. In the actors loop, right after the line `if (a.leaving || a.riding !== null || !s || s.status === 'stale') continue` add:
```ts
      const slot = this.meets.get(a.pid)
      if (slot) {
        this.meetGo(a, slot, 0)
        continue
      }
```
(it comes before the `waiting_perm` branch, so a permission asked during a meeting keeps the session at the table with its raised hand). In the helpers loop, right after `if (h.leaving || h.riding !== null || !s || !ag || s.status === 'stale') continue` add:
```ts
      const slot = this.meets.get(h.pid)
      if (slot) {
        this.meetGo(h, slot, 1 + (s.agents.findIndex((x) => x.id === h.agentId)))
        continue
      }
```
(priority is meeting, then tool spots, then coffee: a session in a meeting runs a tool, so its status is not `idle` and the coffee check below never fires for it.)

- [ ] **Step 4: Run, expect PASS**

Run: `bun test daemon shared web`. Expected: PASS.
Then one gate: `bun build web/main.ts --target browser --outdir /tmp/os-build`. Expected: builds.

- [ ] **Step 5: Commit**

```
git -C ~/ghq/github.com/hokanosekai/openspace add web
git -C ~/ghq/github.com/hokanosekai/openspace commit -m "feat(openspace): meeting rooms for sessions waiting on their subagents"
```

---

### Task 9: Weather on the page (`web/weather.ts`, `web/sky.ts`, `web/main.ts`)

**Files:**
- Create: `web/weather.ts`, `web/weather.spec.ts`
- Modify: `web/sky.ts`, `web/sky.spec.ts`, `web/main.ts`, `web/index.html`, `web/style.css`

- [ ] **Step 1: Write the failing tests**

`web/weather.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { FLASH_MS, LIGHTNING_MIN, LIGHTNING_SPAN, Lightning, chipOf, dropAt, dropCount, untilText, usageParam, weatherOf } from './weather'

describe('weatherOf', () => {
  test('clear under 50, cloudy to 75, rain to 90, storm from 90', () => {
    expect([0, 49.9, 50, 74.9, 75, 89.9, 90, 100].map(weatherOf)).toEqual(['clear', 'clear', 'cloudy', 'cloudy', 'rain', 'rain', 'storm', 'storm'])
  })
})

describe('chipOf', () => {
  const now = 1_000_000_000_000
  test('icon, window, percent and time to reset', () => {
    expect(chipOf({ kind: 'five_hour', pct: 23, resetsAt: now + (3 * 60 + 40) * 60_000 }, now).text).toBe('☀ 5h 23 % · ↻ 3h40')
    expect(chipOf({ kind: 'seven_day', pct: 61.4 }, now).text).toBe('☁ 7j 61 %')
  })
  test('grey up to cloudy, orange for rain, red for storm', () => {
    expect(chipOf({ kind: 'five_hour', pct: 10 }, now).tone).toBe('grey')
    expect(chipOf({ kind: 'five_hour', pct: 60 }, now).tone).toBe('grey')
    expect(chipOf({ kind: 'five_hour', pct: 80 }, now).tone).toBe('orange')
    expect(chipOf({ kind: 'five_hour', pct: 95 }, now).tone).toBe('red')
  })
  test('a reset time already past shows no countdown', () => {
    expect(chipOf({ kind: 'five_hour', pct: 5, resetsAt: now - 1 }, now).text).toBe('☀ 5h 5 %')
  })
})

describe('untilText', () => {
  test('minutes under an hour, hours and minutes under a day, days and hours beyond', () => {
    expect(untilText(40 * 60_000)).toBe('40m')
    expect(untilText((3 * 60 + 40) * 60_000)).toBe('3h40')
    expect(untilText((2 * 24 + 3) * 3_600_000)).toBe('2j03')
    expect(untilText(0)).toBe('0m')
  })
})

describe('usageParam', () => {
  test('0 to 100, clamped, missing or odd is ignored', () => {
    expect(usageParam('?usage=95')).toBe(95)
    expect(usageParam('?usage=250')).toBe(100)
    expect(usageParam('?usage=-4')).toBe(0)
    expect(usageParam('?usage=abc')).toBeNull()
    expect(usageParam('?usage=')).toBeNull()
    expect(usageParam('')).toBeNull()
  })
})

describe('rain', () => {
  test('a few dozen drops for rain, more for a storm, none otherwise', () => {
    expect(dropCount('clear')).toBe(0)
    expect(dropCount('cloudy')).toBe(0)
    expect(dropCount('rain')).toBe(40)
    expect(dropCount('storm')).toBe(70)
  })
  test('a drop is deterministic, stays in the box, falls over time and falls slower when asked', () => {
    const a = dropAt(3, 1000, 320, 180), b = dropAt(3, 1000, 320, 180)
    expect(a).toEqual(b)
    for (let i = 0; i < 70; i++) for (const t of [0, 5000, 123456]) {
      const d = dropAt(i, t, 320, 180)
      expect(d.x).toBeGreaterThanOrEqual(0)
      expect(d.x).toBeLessThan(320)
      expect(d.y).toBeGreaterThanOrEqual(0)
      expect(d.y).toBeLessThan(180)
    }
    expect(dropAt(3, 1100, 320, 180).y).not.toBe(a.y)
    const fast = (dropAt(3, 200, 320, 1_000_000).y - dropAt(3, 0, 320, 1_000_000).y)
    const slow = (dropAt(3, 200, 320, 1_000_000, true).y - dropAt(3, 0, 320, 1_000_000, true).y)
    expect(slow).toBeLessThan(fast)
  })
})

describe('Lightning', () => {
  test('no flash outside a storm or with reduced motion', () => {
    const l = new Lightning()
    for (let t = 0; t < 200_000; t += 100) expect(l.tick(t, false, false, () => 0)).toBe(false)
    for (let t = 0; t < 200_000; t += 100) expect(l.tick(t, true, true, () => 0)).toBe(false)
  })
  test('one flash of about 120 ms every 20 to 40 s, never overlapping', () => {
    const l = new Lightning()
    const flashes: number[] = []
    let was = false
    for (let t = 0; t < 200_000; t += 20) {
      const on = l.tick(t, true, false, () => 0.5)
      if (on && !was) flashes.push(t)
      if (on && flashes.length > 0) expect(t - flashes.at(-1)!).toBeLessThan(FLASH_MS + 20)
      was = on
    }
    expect(flashes.length).toBeGreaterThanOrEqual(4)
    for (let i = 1; i < flashes.length; i++) {
      const gap = flashes[i]! - flashes[i - 1]!
      expect(gap).toBeGreaterThanOrEqual(LIGHTNING_MIN)
      expect(gap).toBeLessThanOrEqual(LIGHTNING_MIN + LIGHTNING_SPAN + 40)
    }
  })
  test('leaving the storm forgets the schedule', () => {
    const l = new Lightning()
    l.tick(0, true, false, () => 0)
    l.tick(100, false, false, () => 0)
    expect(l.tick(100_000, true, false, () => 0)).toBe(false)
  })
})
```

Append to `web/sky.spec.ts` (the file already imports `lightAt`, `drawSky`, `Painter`, defines `count`):
```ts
describe('sky weather', () => {
  const noon = (kind?: 'clear' | 'cloudy' | 'rain' | 'storm') => {
    const p = new Painter(320, 180)
    drawSky(p, lightAt(12 * 60), kind)
    return p
  }
  const sum = (p: Painter) => { let n = 0; for (let i = 0; i < p.data.length; i += 4) n += p.data[i]! + p.data[i + 1]! + p.data[i + 2]!; return n }
  const SUN: [number, number, number] = [0xff, 0xf2, 0xa0]
  test('the default is the clear sky of before', () => expect(noon().data).toEqual(noon('clear').data))
  test('the worse the weather the darker the sky', () => {
    expect(sum(noon('cloudy'))).toBeLessThan(sum(noon('clear')))
    expect(sum(noon('rain'))).toBeLessThan(sum(noon('cloudy')))
    expect(sum(noon('storm'))).toBeLessThan(sum(noon('rain')))
  })
  test('the sun is there when clear and gone in a storm', () => {
    expect(count(noon('clear'), SUN)).toBeGreaterThan(0)
    expect(count(noon('storm'), SUN)).toBe(0)
  })
  test('clouds show at night when it is not clear, and the same light gives the same sky', () => {
    const night = (k: 'clear' | 'storm') => { const p = new Painter(320, 180); drawSky(p, lightAt(2 * 60), k); return p }
    expect(night('storm').data).not.toEqual(night('clear').data)
    expect(noon('rain').data).toEqual(noon('rain').data)
  })
})
```

- [ ] **Step 2: Run, expect FAIL**

Run: `bun test web/weather.spec.ts web/sky.spec.ts`
Expected: FAIL (`./weather` missing, `drawSky` takes no weather).

- [ ] **Step 3: Implement**

`web/weather.ts`:
```ts
// The weather of the page, from the quota: thresholds, the chip text, the rain and the lightning. Pure except drawRain.
import { fnv1a } from '../shared/hash'
import type { Weather } from '../shared/wire'

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm'

export const weatherOf = (pct: number): WeatherKind => (pct >= 90 ? 'storm' : pct >= 75 ? 'rain' : pct >= 50 ? 'cloudy' : 'clear')

const ICON: Record<WeatherKind, string> = { clear: '☀', cloudy: '☁', rain: '☂', storm: '⚡' }

// 40m, 3h40, 2j03
export function untilText(ms: number): string {
  const min = Math.max(0, Math.ceil(ms / 60_000))
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}h${String(min % 60).padStart(2, '0')}`
  return `${Math.floor(h / 24)}j${String(h % 24).padStart(2, '0')}`
}

export type Chip = { text: string; tone: 'grey' | 'orange' | 'red' }

// "☀ 5h 23 % · ↻ 3h40": icon by weather, the deciding window, the percentage, the time to reset (left out when unknown or past).
export function chipOf(w: Weather, now: number): Chip {
  const kind = weatherOf(w.pct)
  const reset = w.resetsAt !== undefined && w.resetsAt > now ? ` · ↻ ${untilText(w.resetsAt - now)}` : ''
  return { text: `${ICON[kind]} ${w.kind === 'five_hour' ? '5h' : '7j'} ${Math.round(w.pct)} %${reset}`, tone: kind === 'storm' ? 'red' : kind === 'rain' ? 'orange' : 'grey' }
}

// ?usage=<0..100> forces the percentage (page only, like ?time=); null when absent or not a number.
export function usageParam(search: string): number | null {
  const v = new URLSearchParams(search).get('usage')
  if (v === null || v.trim() === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null
}

export const dropCount = (k: WeatherKind): number => (k === 'rain' ? 40 : k === 'storm' ? 70 : 0)

// The i-th drop at time t (ms), in room pixels of a w by h box: it falls on a slant and comes back at the top.
export function dropAt(i: number, t: number, w: number, h: number, slow = false): { x: number; y: number } {
  const hh = fnv1a(`rain:${i}`)
  const speed = (slow ? 25 : 70) + (hh % 40) // px per second
  const total = ((hh >>> 8) % h) + (t / 1000) * speed
  return { x: (((hh >>> 16) % w) + 0.35 * total) % w, y: total % h }
}

export const LIGHTNING_MIN = 20_000
export const LIGHTNING_SPAN = 20_000
export const FLASH_MS = 120

// One faint flash at a random interval of 20 to 40 s while it storms; never two at once, none with reduced motion.
export class Lightning {
  private next = 0
  private start = Number.NEGATIVE_INFINITY

  tick(now: number, storm: boolean, reduced: boolean, rand: () => number = Math.random): boolean {
    if (!storm || reduced) {
      this.next = 0
      return false
    }
    if (this.next === 0) this.next = now + LIGHTNING_MIN + rand() * LIGHTNING_SPAN
    if (now >= this.next) {
      this.start = now
      this.next = now + LIGHTNING_MIN + rand() * LIGHTNING_SPAN
    }
    return now - this.start < FLASH_MS
  }
}

// The overlay: a few dozen slanted drops (2 px each) and, during a flash, a white veil. w and h are the sky buffer in room pixels.
export function drawRain(ctx: CanvasRenderingContext2D, w: number, h: number, kind: WeatherKind, t: number, slow: boolean, flash: boolean, night: number): void {
  ctx.clearRect(0, 0, w, h)
  const n = dropCount(kind)
  if (n > 0) {
    ctx.fillStyle = night > 0.5 ? 'rgba(190, 210, 255, 0.75)' : 'rgba(70, 100, 170, 0.7)'
    for (let i = 0; i < n; i++) {
      const d = dropAt(i, t, w, h, slow)
      ctx.fillRect(Math.round(d.x), Math.round(d.y), 1, 2)
      ctx.fillRect(Math.round(d.x) - 1, Math.round(d.y) - 2, 1, 2)
    }
  }
  if (flash) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)'
    ctx.fillRect(0, 0, w, h)
  }
}
```

`web/sky.ts`:
1. Add `import type { WeatherKind } from './weather'`.
2. After the `disc` function add:
```ts
// By weather: how many clouds, how dark they are (and how grey the sky goes), how much of the sun is left.
const WX: Record<WeatherKind, { clouds: number; dark: number; sun: number }> = {
  clear: { clouds: 5, dark: 0, sun: 1 },
  cloudy: { clouds: 9, dark: 0.3, sun: 0.55 },
  rain: { clouds: 13, dark: 0.6, sun: 0.2 },
  storm: { clouds: 17, dark: 0.85, sun: 0 },
}
const OVERCAST = '#5d6475'
const CLOUD_DARK = '#4a5163'
```
3. Change the signature to `export function drawSky(p: Painter, light: Light, kind: WeatherKind = 'clear'): void {`, and right after `p.alpha = 1` (the first line after `const keep`) add `const wx = WX[kind]`.
4. Gradient: replace `for (let y = 0; y < p.h; y++) p.rect(0, y, p.w, 1, mixHex(light.top, light.bottom, Math.min(1, (y / p.h) * 1.15)))` with:
```ts
  const top = mixHex(light.top, OVERCAST, wx.dark * 0.5), bottom = mixHex(light.bottom, OVERCAST, wx.dark * 0.5)
  for (let y = 0; y < p.h; y++) p.rect(0, y, p.w, 1, mixHex(top, bottom, Math.min(1, (y / p.h) * 1.15)))
```
(`mixHex(x, y, 0)` returns `x` unchanged, so the clear sky is byte for byte the old one.)
5. Sun: replace
```ts
  if (sun !== null) {
    const { x, y } = arc(sun)
    p.alpha = 0.25
    disc(p, x, y, 10, '#fff2a0')
    p.alpha = 1
    disc(p, x, y, 6, '#fff2a0')
  }
```
with
```ts
  if (sun !== null && wx.sun > 0) {
    const { x, y } = arc(sun)
    p.alpha = 0.25 * wx.sun
    disc(p, x, y, 10, '#fff2a0')
    p.alpha = wx.sun
    disc(p, x, y, 6, '#fff2a0')
    p.alpha = 1
  }
```
6. Clouds: replace
```ts
  if (light.night < 0.6) {
    const c = mixHex('#ffffff', light.bottom, 0.45 * light.night * 2)
    for (let i = 0; i < 5; i++) {
```
with
```ts
  if (light.night < 0.6 || kind !== 'clear') {
    const c = mixHex(mixHex('#ffffff', light.bottom, Math.min(1, 0.45 * light.night * 2)), CLOUD_DARK, wx.dark)
    for (let i = 0; i < wx.clouds; i++) {
```
(`Math.min(1, ...)` is a no-op below night 0.6, where the old code ran, and keeps the mix in range when a stormy night shows clouds.)

`web/index.html`: inside `.brand`'s sibling row, right after the closing `</div>` of `.brand` add:
```html
  <span class="chip weather" id="c-weather" hidden><span id="weather-text"></span></span>
```
and between `</div>` of `#stage` (and the `#building` nav added in Task 6) and `<header id="hud">` add `<canvas id="rain" aria-hidden="true"></canvas>`.

`web/style.css` append:
```css
#rain { position: fixed; top: 0; left: 0; display: block; pointer-events: none; image-rendering: pixelated; image-rendering: crisp-edges; z-index: 5; }
.chip.weather.orange { background: #ff9a1f; color: #1c1a24; font-weight: 700; }
.chip.weather.red { background: #e64c3c; color: #fff; font-weight: 700; }
```

`web/main.ts`:
1. Imports: `import type { FloorInfo, Patch, SessionView, Weather } from '../shared/wire'` and
```ts
import { chipOf, drawRain, Lightning, usageParam, weatherOf, type WeatherKind } from './weather'
```
2. After the `skyPainter` declaration add:
```ts
const rainCanvas = $<HTMLCanvasElement>('rain')
const rainCtx = rainCanvas.getContext('2d')!
const chipEl = $<HTMLElement>('c-weather')
const chipText = $<HTMLElement>('weather-text')
const lightning = new Lightning()
// ?usage=<0..100> forces the percentage of the five hour window (page only, like ?time=): the daemon never sees it.
const forcedUsage = usageParam(location.search)
let weather: Weather | null = null
let skyKind: WeatherKind = 'clear'
let rainOn = false
const currentWeather = (): Weather | null => (forcedUsage !== null ? { kind: 'five_hour', pct: forcedUsage } : weather)
const kindNow = (): WeatherKind => {
  const w = currentWeather()
  return w ? weatherOf(w.pct) : 'clear'
}
```
(the `$` helper is defined just before; place this block after the `const $ = ...` line and the canvases it needs, i.e. after `const skyCtx = skyCanvas.getContext('2d')!`.)
3. In `paintSky`: after `skyCanvas.style.height = ...` inside the resize `if`, add the rain canvas sizing:
```ts
    rainCanvas.width = w
    rainCanvas.height = h
    rainCanvas.style.width = `${w * scale}px`
    rainCanvas.style.height = `${h * scale}px`
```
and replace `drawSky(skyPainter, light)` with `drawSky(skyPainter, light, skyKind)`.
4. `setMeta` becomes (replace Task 6's):
```ts
// floors or weather changed: the page falls back to the shared floor when the one it shows is gone
function setMeta(f: FloorInfo[], w: Weather | null): void {
  floors = f
  weather = w
  if (!floors.some((x) => x.n === viewFloor)) showFloor(0)
}
```
and in `apply`: `} else if (p.kind === 'meta') setMeta(p.floors, p.weather)`; in `load`: after the `floors` assignment line add `weather = j.weather ?? null`, and change the cast to `{ sessions: SessionView[]; floors?: FloorInfo[]; weather?: Weather | null }`.
5. Add `tickWeather` before the 100 ms loop:
```ts
// The sky follows the weather kind (redrawn when it changes), the chip shows the deciding window, the rain and the lightning run every frame.
function tickWeather(now: number): void {
  const k = kindNow()
  if (k !== skyKind) {
    skyKind = k
    paintSky()
  }
  const w = currentWeather()
  chipEl.hidden = w === null
  if (w) {
    const c = chipOf(w, Date.now())
    if (chipText.textContent !== c.text) chipText.textContent = c.text
    chipEl.className = `chip weather${c.tone === 'grey' ? '' : ` ${c.tone}`}`
  }
  const flash = lightning.tick(now, k === 'storm', reduced)
  if (k === 'rain' || k === 'storm' || rainOn) {
    drawRain(rainCtx, rainCanvas.width, rainCanvas.height, k, now, reduced, flash, light.night)
    rainOn = k === 'rain' || k === 'storm'
  }
}
```
and call `tickWeather(now)` in the loop right after `tickPhase()`.

- [ ] **Step 4: Run, expect PASS**

Run: `bun test daemon shared web`. Expected: PASS.
Then one gate: `bun build web/main.ts --target browser --outdir /tmp/os-build`. Expected: builds.

- [ ] **Step 5: Commit**

```
git -C ~/ghq/github.com/hokanosekai/openspace add web
git -C ~/ghq/github.com/hokanosekai/openspace commit -m "feat(openspace): weather from the usage quota with clouds, rain, lightning and a chip"
```

---

### Task 10: Floating panel (`web/drag.ts`, `web/main.ts`, `web/style.css`)

**Files:**
- Create: `web/drag.ts`, `web/drag.spec.ts`
- Modify: `web/main.ts`, `web/style.css`

- [ ] **Step 1: Write the failing tests**

`web/drag.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { KEEP, clampPanel, parsePos, posText, startPos } from './drag'

const size = { w: 340, head: 44 }
const view = { w: 1280, h: 800 }

describe('clampPanel', () => {
  test('a position inside the screen is kept', () => expect(clampPanel({ x: 100, y: 120 }, size, view)).toEqual({ x: 100, y: 120 }))
  test('the title bar never leaves the top or the bottom', () => {
    expect(clampPanel({ x: 100, y: -50 }, size, view).y).toBe(0)
    expect(clampPanel({ x: 100, y: 5000 }, size, view).y).toBe(view.h - size.head)
  })
  test('at least KEEP pixels of the title bar stay on screen sideways', () => {
    expect(clampPanel({ x: -9999, y: 10 }, size, view).x).toBe(KEEP - size.w)
    expect(clampPanel({ x: 9999, y: 10 }, size, view).x).toBe(view.w - KEEP)
  })
  test('a smaller window pulls the panel back', () => {
    expect(clampPanel({ x: 1000, y: 700 }, size, { w: 600, h: 400 })).toEqual({ x: 600 - KEEP, y: 400 - size.head })
  })
  test('the result is whole pixels', () => expect(clampPanel({ x: 10.6, y: 20.4 }, size, view)).toEqual({ x: 11, y: 20 }))
})

describe('stored position', () => {
  test('a saved position reads back', () => expect(parsePos(posText({ x: 12, y: 34 }))).toEqual({ x: 12, y: 34 }))
  test('missing or corrupt values give null', () => {
    for (const raw of [null, '', 'nope', '{"x":"a","y":1}', '{"x":1}', 'null', '[1,2]', '{"x":null,"y":2}']) expect(parsePos(raw)).toBeNull()
  })
  test('startPos falls back to the default, and clamps what it reads', () => {
    const dflt = { x: 16, y: 80 }
    expect(startPos(null, dflt, size, view)).toEqual(dflt)
    expect(startPos('garbage', dflt, size, view)).toEqual(dflt)
    expect(startPos(posText({ x: 400, y: 300 }), dflt, size, view)).toEqual({ x: 400, y: 300 })
    expect(startPos(posText({ x: 99999, y: 99999 }), dflt, size, view)).toEqual({ x: view.w - KEEP, y: view.h - size.head })
  })
})
```

- [ ] **Step 2: Run, expect FAIL**

Run: `bun test web/drag.spec.ts`
Expected: FAIL (`./drag` missing).

- [ ] **Step 3: Implement**

`web/drag.ts`:
```ts
// Where the floating detail panel is: keeping its title bar on screen and its position in storage. Pure.
export type Pos = { x: number; y: number }
export type Size = { w: number; head: number } // panel width, title bar height
export type View = { w: number; h: number }

export const PANEL_KEY = 'openspace.panel'
export const KEEP = 64 // px of the title bar that stay on screen sideways, so the close button stays within reach

// The title bar always stays on screen: fully at the top and bottom, KEEP pixels at the sides.
export function clampPanel(pos: Pos, size: Size, view: View): Pos {
  const x = Math.min(view.w - KEEP, Math.max(KEEP - size.w, pos.x))
  const y = Math.min(view.h - size.head, Math.max(0, pos.y))
  return { x: Math.round(x), y: Math.round(y) }
}

export function parsePos(raw: string | null): Pos | null {
  if (raw === null) return null
  try {
    const o = JSON.parse(raw) as { x?: unknown; y?: unknown } | null
    return o && typeof o.x === 'number' && Number.isFinite(o.x) && typeof o.y === 'number' && Number.isFinite(o.y) ? { x: o.x, y: o.y } : null
  } catch {
    return null
  }
}

export const posText = (p: Pos): string => JSON.stringify({ x: p.x, y: p.y })

// The stored position when it reads, else the default, clamped to what the screen is now.
export const startPos = (raw: string | null, dflt: Pos, size: Size, view: View): Pos => clampPanel(parsePos(raw) ?? dflt, size, view)
```

`web/style.css`: replace the `#panel` rule's `top: 16px; right: 16px;` with `top: 16px; left: 16px; z-index: 20;` (the page sets left and top inline when the panel opens) and append:
```css
.panel-head { cursor: grab; touch-action: none; user-select: none; }
#panel.dragging .panel-head { cursor: grabbing; }
```

`web/main.ts`:
1. Import: `import { PANEL_KEY, clampPanel, posText, startPos, type Pos } from './drag'`.
2. Replace the `select` function with:
```ts
function select(pid: number | null): void {
  const same = pid !== null && pid === selected
  const top = panel.scrollTop
  const wasHidden = panel.hidden
  selected = pid
  renderPanel(panel, pid === null ? null : sessions.get(pid) ?? null, pid === null ? '' : nameOf(pid), () => select(null))
  if (wasHidden && !panel.hidden) placePanel()
  if (same) panel.scrollTop = top
}
```
3. After `select` add the panel window code:
```ts
// The panel is a window: it opens top left under the brand and the weather chip, is moved by its title bar, and remembers where it was.
const brandEl = document.querySelector('.brand') as HTMLElement
const panelSize = () => ({ w: panel.offsetWidth, head: (panel.querySelector('.panel-head') as HTMLElement | null)?.offsetHeight ?? 44 })
const panelView = () => ({ w: innerWidth, h: innerHeight })
function defaultPanelPos(): Pos {
  const b = brandEl.getBoundingClientRect()
  const c = chipEl.hidden ? b : chipEl.getBoundingClientRect()
  return { x: 16, y: Math.round(Math.max(b.bottom, c.bottom) + 8) }
}
function movePanel(p: Pos): void {
  panel.style.left = `${p.x}px`
  panel.style.top = `${p.y}px`
}
function placePanel(): void {
  if (panel.hidden) return
  movePanel(startPos(store.get(PANEL_KEY), defaultPanelPos(), panelSize(), panelView()))
}
const onHead = (ev: Event): boolean => {
  const t = ev.target as Element
  return t.closest('.panel-head') !== null && t.closest('.close') === null // pressing the close button never starts a drag
}
let drag: { id: number; dx: number; dy: number } | null = null
panel.addEventListener('pointerdown', (ev) => {
  if (!onHead(ev)) return
  drag = { id: ev.pointerId, dx: ev.clientX - panel.offsetLeft, dy: ev.clientY - panel.offsetTop }
  panel.setPointerCapture(ev.pointerId)
  panel.classList.add('dragging')
})
panel.addEventListener('pointermove', (ev) => {
  if (!drag || ev.pointerId !== drag.id) return
  movePanel(clampPanel({ x: ev.clientX - drag.dx, y: ev.clientY - drag.dy }, panelSize(), panelView()))
})
const endDrag = (ev: PointerEvent): void => {
  if (!drag || ev.pointerId !== drag.id) return
  drag = null
  panel.classList.remove('dragging')
  store.set(PANEL_KEY, posText({ x: panel.offsetLeft, y: panel.offsetTop }))
}
panel.addEventListener('pointerup', endDrag)
panel.addEventListener('pointercancel', endDrag)
panel.addEventListener('dblclick', (ev) => {
  if (!onHead(ev)) return
  store.del(PANEL_KEY)
  placePanel()
})
// a smaller window pulls the panel back on screen, without forgetting where the user put it
addEventListener('resize', () => {
  if (!panel.hidden) movePanel(clampPanel({ x: panel.offsetLeft, y: panel.offsetTop }, panelSize(), panelView()))
})
```
(`chipEl` and `store` come from Tasks 9 and 6; the order of declarations in `main.ts` must keep them above this block: put the block after the weather declarations.)

- [ ] **Step 4: Run, expect PASS**

Run: `bun test daemon shared web`. Expected: PASS.
Then one gate: `bun build web/main.ts --target browser --outdir /tmp/os-build`. Expected: builds.

- [ ] **Step 5: Commit**

```
git -C ~/ghq/github.com/hokanosekai/openspace add web
git -C ~/ghq/github.com/hokanosekai/openspace commit -m "feat(openspace): a detail panel you can drag, clamped and remembered"
```

---

### Task 11: README and version

**Files:**
- Modify: `README.md`, `.claude-plugin/plugin.json`

- [ ] **Step 1: Docs**

`README.md`:
1. Opening paragraph: after "take short coffee breaks when idle." add "Repos with several live sessions get their own floor, a session waiting on its subagents holds a meeting at a table, and the sky shows how much of your usage quota is left."
2. In "What leaves the session", after the line about the repo name add:
```
- the plan quota windows (the 5 hour and 7 day ones): percent used and reset time, nothing else
```
3. In "In the room", before `- Debug:` add:
```
- Floors: a repo with 2 or more live sessions gets its own floor, every other session sits on the shared floor 0. The floors follow the live session count at every change. A small building on the right edge has one slab per floor: the current one is yellow, a slab turns orange with a raised hand when a session there waits on a permission or just had a failed tool call, hover shows the repo and the session count, click goes there. PageUp and PageDown move one floor. A session that changes floor walks to the lift and comes out on the new floor.
- Meetings: a session that waits on a subagent (the `Agent` tool, with a live subagent) walks to a meeting table and sits at the head, its subagents sit around it. The shared floor has two tables, a repo floor one. Past 6 participants, or with no free table, the others stand around. Background subagents never start a meeting.
- Weather: the sky shows the quota of the most used window across the live sessions: clear under 50 %, cloudy from 50, rain from 75, storm from 90 (rain falls, lightning flashes now and then; reduced motion turns lightning off and slows the rain). A chip next to the brand shows the window, the percentage and the time to reset. A mod that cannot read the quota leaves the sky clear.
- Panel: the detail panel opens top left, move it by its title bar (it stays on screen and remembers where you left it), double-click the title bar to put it back.
```
4. Replace the `- Debug:` line with:
```
- Debug: `?time=HH:MM` fixes the time of day (sky, light and wall clock), `?usage=<0..100>` forces the quota percentage (weather and chip), `?coffee=<seconds>` (1 to 600) replaces the 10 minutes, the other durations scale by the same ratio. They are page parameters only, the daemon never sees them.
```

`.claude-plugin/plugin.json`: `"version": "0.3.0"` becomes `"version": "0.4.0"`. Then check no other copy of the version exists: `git -C ~/ghq/github.com/hokanosekai/openspace grep -n "0\.3\.0" -- . .claude-plugin` (the only hits should be gone; a marketplace file at the repo root, if it lists a version for openspace, gets `0.4.0` too).

- [ ] **Step 2: Gates, one at a time**

Run: `cd ~/ghq/github.com/hokanosekai/openspace && bun test daemon shared web`. Expected: PASS.
Run: `bunx tsc --noEmit -p .` Expected: no output.
Run: `bun build web/main.ts --target browser --outdir /tmp/os-build`. Expected: builds.
From the repo root, run: `claude plugin test .` then, separately, `claude plugin validate .`. Expected: both pass.

- [ ] **Step 3: Commit**

```
git -C ~/ghq/github.com/hokanosekai/openspace add README.md .claude-plugin
git -C ~/ghq/github.com/hokanosekai/openspace commit -m "docs(openspace): floors, meetings, weather and the floating panel, version 0.4.0"
```

---

### Task 12: Final live check

No code unless a check fails (then fix it in the file it points at, run the focused test, commit as `fix(openspace): ...`). **Never approve a permission prompt for the user** while sessions are running for this check: if one shows, leave it for the user.

- [ ] **Step 1: Reinstall the daemon** (from the repo root, one simple command):

`bash install.sh`

Expected: prints the pairing link, `systemctl --user` restarts `openspaced`. Open the link once if the browser is not paired.

- [ ] **Step 2: Check the state**

Run: `curl -s -b "openspace=$(tr -d '\n' < ~/.claude/openspace/token)" http://127.0.0.1:7477/state | jq '.floors, .weather'`
Expected: `floors` is an array starting with `{ "n": 0, "repo": null, "count": N }`; `weather` is `null` until a session heartbeat carries `limits`, then an object like `{ "kind": "five_hour", "pct": 23, "resetsAt": ... }`. Wait one heartbeat (15 s) with the mod updated in a live session and check again. If `weather` stays `null` with a live updated session, read `$.session.usage()` of that session (the mod swallows read errors on purpose) before blaming the daemon.

- [ ] **Step 3: Two sessions in the same repo**

Start two Claude Code sessions in the same repo (reload the plugins first so the mod is v0.4.0). Check:
- `curl ... /state | jq '.floors'` shows a floor 1 with that repo and `count: 2`, and both sessions have `floor: 1` in `.sessions[].floor`.
- On the page: the mini building appears on the right edge (two slabs), the current floor yellow; PageUp and PageDown move between the floors with a short slide; the choice survives a reload; closing one session removes floor 1 and the page falls back to floor 0.
- With the page on floor 0 while the second session arrives or leaves: the avatar walks to the lift on the left wall and is gone. With the page on floor 1 the avatar comes out of the lift.
- Ask one session to run a subagent in the foreground (the `Agent` tool): the session walks to a table with its subagents sitting around it, then walks back when they finish. A permission asked during it keeps the raised hand and turns the slab orange.

- [ ] **Step 4: Weather**

Open the page with `?usage=95`: the chip shows the storm state in red with no reset time, the sky is dark with clouds, rain falls, lightning flashes about every 20 to 40 s. Then `?usage=80` (orange chip, rain only), `?usage=55` (grey chip, clouds, no rain), `?usage=10` (clear). With the browser set to reduced motion, no lightning and slow rain. Combine with `?time=23:00` to see rain at night.

- [ ] **Step 5: Panel**

Click an avatar: the panel opens top left under the brand and the chip (not over the building). Drag it by the title bar (mouse and, if available, touch), drag it past each screen edge (the title bar stays on screen), reload and open it again (same place), double-click the title bar (back to the default), press the close button (it closes, no drag starts), Escape closes. Drag it over the building: it stays above.

- [ ] **Step 6: Report**

List what was checked and what was not (for example, touch drag if no touch screen). If anything needed a fix, it is already committed. Do not push.

---

## Self-review

### Spec requirement to task map

| Spec | Task |
|------|------|
| 1 Rule: repo key, 2+ live sessions, floor 0 otherwise, stale shown on repo floor or 0, subagents on their session's floor, no delay | 2 (`floorsOf`, `floorOf`, `relayout` at every event and sweep), 6 and 7 (helpers follow the session floor) |
| 1 Daemon: pure `floorsOf`, numbering with no gap, `SessionView.floor`, per-floor seats, `seatFor(state, floor, repo)`, floor change drops the seat, full floor leaves standing, state `floors` | 1 (types), 2, 4 (`floors` on `/state` and the `meta` patch) |
| 1 Page: one floor at a time, floor 0 default, `localStorage` `openspace.floor` with fallback | 6 (`floorChoice`, `showFloor`, `setMeta`) |
| 1 Mini building: slabs, current yellow, orange with raised hand on permission or failed tool, hover repo and count, click, only visible control | 6 (`slabsOf`, `building.ts`, CSS) |
| 1 PageUp/PageDown, no on-screen hint | 6 (`stepFloor`, keydown) |
| 1 Viewer floor change slides about 300 ms | 6 (`slideFrames`, `SLIDE_MS`, `wrap.animate`) |
| 1 Session floor change: lift on a wall, walk out and in, floor off screen plays nothing | 5 (lift drawn, `LIFT_POS`), 7 |
| 1 Tests | 2, 6, 7 |
| 2 Detection (`Agent`/`Task` and a live subagent, ends when either fails, background never starts one, permission keeps it) | 8 (`inMeeting`, `syncMeetings`, perm branch order) |
| 2 Furniture: `meeting` spot kind, 6-seat table with a head cell, repo floor one table and a whiteboard, floor 0 two tables, a meeting takes a whole table, overflow stands | 5 (spots, tables, whiteboard, rug, shadows), 8 (`pickTable`, `destOf`) |
| 2 Animation: session sits at the head, subagents sit around with their tags, a starting subagent walks straight, an ending one vanishes, all walk back, priority meeting > tool spots > coffee | 8 |
| 2 Tests | 5, 8 |
| 3 Mod: `usage().rateLimits` into `hb.limits`, failed read leaves the field out, wire clamps `pct`, `resetsAt` as non-negative safe integer, other kinds dropped | 1 (wire), 3 (mod) |
| 3 Daemon: last `limits` and arrival time per session, `weather` = max across live sessions, 10 min staleness, passed reset counts 0, none gives null | 4 |
| 3 Page: `weatherOf` thresholds, null weather no chip, clouds in the sky buffer, sun fades, combines with day cycle, rain overlay, lightning 120 ms every 20 to 40 s one at a time, reduced motion, chip text and colours, `?usage=` | 9 |
| 3 Tests (mod read, absent field, wire clamping, daemon max/stale/reset/null, thresholds, chip, lightning pacing) | 1, 3, 4, 9 |
| 4 Panel: drag by `.panel-head`, pointer events with capture (mouse and touch), `grab`/`grabbing`, close never drags | 10 |
| 4 Clamp, re-clamp on resize, `localStorage` `openspace.panel`, double-click reset, default top left under brand and chip, above the building | 10 (`clampPanel`, `startPos`, `placePanel`, z-index), 6 (building z-index 10) |
| 4 Unchanged: click avatar to open, close/Escape | untouched (10 does not alter them) |
| 4 Tests (`clampPanel`, read/write with corrupt fallback, reset) | 10 |
| 5 Out of scope | nothing added |

### Placeholder and consistency scan

- No `TBD`, no "similar to task N", every code step has full code or an exact before/after.
- Names used across tasks: `FloorInfo`, `Limit`, `Weather` (Task 1) are used by 2, 4, 6, 9; `relayout` (Task 2) by sweep and tests of Task 4; `Session.limits/limitsAt` (Task 4) by `weatherOf`'s `Reading`; `LIFT_POS`, `TABLES`, `tablesOn` (Task 5) by 7, 8; `MEETING_SEATS`, `STANDING`, `meetingSpot` (Task 5) by 8; `Scene.view/setView/settle` (Task 6) used by 7 and 8; `Walker.floor` (Task 6) and `Walker.riding` (Task 7); `Slot` carries `floor` (Task 8) consistently in `pickTable`, `syncMeetings`, `destOf` tests; `chipEl` and `store` (Tasks 9 and 6) are declared before the panel block of Task 10; `showFloor` and `viewFloor` names are the same in Tasks 6 and 9.
- Task 6 and Task 9 both edit `setMeta`/`apply`/`load` of `main.ts`: Task 9 replaces Task 6's `setMeta(f)` with `setMeta(f, w)` and the `apply` call, as written there.
- `drawFrame`'s `const floor` is introduced in Task 5 and reused in Task 6 (Task 6 says to remove the duplicate).
