# openspace v3 Implementation Plan (visual pass)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the room feel alive and readable: every avatar looks like itself (hair, skin, accessory, top, model colour), walks with steps and shows its back at the shelf, the windows and the board; the room follows the local time (sky, tint, shadows, night lights); desks hold a few things and their monitor shows what the session does; small effects mark a finished turn and a failed tool; name tags are quiet by default and the selected session has an outline.

**Architecture:** Same three parts as v1 and v2 (spec `docs/specs/2026-12-20-openspace-v3-visual-design.md`, code of branch `feat/openspace` at `19eea76`). One tiny wire change (a failed or refused tool call carries `ok: false`, the daemon exposes `lastToolFailedAt`); everything else is page code. The new page logic is split into small pure modules (`look`, `facing`, `art`, `daycycle`, `clock`, `shadows`, `light`, `sky`, `desk`, `effects`, `labels`, `icons`, `proj`) that are written test first and checked on contact sheets, then wired into `sprites.ts`, `scene.ts` and `main.ts` in one integration batch. No new endpoint, no new dependency.

**Tech Stack:** TypeScript, Claude Code mod API (`claude-code` types, `claude-code/testing`), Bun (daemon, `bun test`, `bun build`), Canvas 2D, a software `Painter` (RGBA buffer, 10 fps).

**Gates** (all from the public repo root `~/ghq/github.com/hokanosekai/openspace`, branch `feat/openspace`):
- Bun tests: `bun test daemon shared web`
- Types of the mod side (hooks, tests, shared/wire): `bunx tsc --noEmit -p .` (no output means clean; it does not cover `web/` and `daemon/`, `bun test` and `bun build` do; the existing web code is not strict-clean, so there is no web typecheck gate)
- Page compiles: `bun build web/main.ts --outdir <scratchpad>/v3-build --target browser`
- Mod tests: `claude plugin test .`
- Validation: `claude plugin validate .`

---

## Where things live

- Code: public repo `~/ghq/github.com/hokanosekai/openspace`, folder ``, branch `feat/openspace`, base commit `19eea76`. **Every push there is public: commit locally, never push unless the user says so.** Do not touch the private docs repo from an implementer batch.
- Plan and spec: private repo `~/ghq/github.com/hokanosekai/claude-code-mods`, `docs/plans/2026-12-20-openspace-v3.md` and `docs/specs/2026-12-20-openspace-v3-visual-design.md`.
- Commits: Conventional Commits, scope `openspace`, no ticket id, no trailer or attribution line of any kind (no `Claude-Session`, no co-author line).
- Contact sheets and renders: `<scratchpad>/v3-render/out/`. The render kit (`png.ts` and the `r-*.ts` scripts) is created by the batches that first need it. **Every art task ends with: render, open the PNG with the Read tool, look at it, fix what is wrong, render again, and only then commit.**
- How a batch uses the embedded patches: write the patch text to a file in the scratchpad with the Write tool, then from the public repo root run `git apply --whitespace=nowarn <file>`. A patch that does not apply means the previous batch was not applied as written: stop and fix the cause, do not hand-edit around it.

## Invariants that every task keeps

1. **Observe only.** Every hook ends with `return next(e)` (or returns what `next` returned) and wraps its own work in `try/catch` or `guard`. The mod never answers, delays or alters an event.
2. **No message text.** No prompt, no tool input, no tool output, no file content leaves a session. The only v3 addition on the wire is the boolean `ok: false` on a tool `end` body (a failed or refused call) and the derived `lastToolFailedAt` number on the view. The error text of a failed tool is never read into an event.
3. **Local only, read only.** The daemon listens on 127.0.0.1, the page never writes anything back. `?time=` is a page parameter only, the daemon never sees it.
4. **Page text is `textContent`.** Nothing new goes through `innerHTML`.
5. **The overlay grid.** The front-view overlay (typing hands, wave, sip, stretch) draws on the 14 by 26 sprite grid with eyes at `(4,6) (9,6) (4,7) (9,7)`. Art changes keep the front heads, the sprite size and those cells.
6. **Performance.** The frame budget is 100 ms (10 fps) on a software painter. See "Performance notes" below, they are part of the acceptance of Batch 5.

## Decisions on points the spec leaves open

- **Subagent model colour.** `AgentView` carries no model. A subagent wears the top colour of its session's model family (`Helper.family` is copied from its owner).
- **Wire flag.** `ok` is sent only as `ok: false`, on a main-thread tool `end` that failed (`ToolCallResult.isError === true`) or was refused (`deny`, or the call threw). A success keeps the old body, so existing tests and event sizes do not change.
- **`lastToolFailedAt`.** Set to the daemon clock on a main-thread failed `end`; cleared at turn end and on `/clear`. Subagent tool failures do not set it.
- **Shadows.** There is no chair sprite and the whiteboard is wall-mounted, so shadows cover desks, plants, bookshelf and coffee machine. Furniture shadows are a baked index mask applied every frame **after** the rugs (the rugs are redrawn per frame and would cover a shadow baked into the background).
- **Sky.** A separate full-viewport `#sky` canvas drawn in room pixel scale, behind the room canvas, repainted only when the light key changes (6 steps per boundary, a 30 minute window centred on each boundary).
- **`?time=HH:MM`.** Drives the sky, the tint and the wall clock together.
- **Back view.** At the bookshelf, the windows and the whiteboard the avatar shows its back; at the coffee machine and at its desk it keeps the front. Walking, it shows its back when its path goes up the screen (`dx + dy < 0`).
- **Walk cycle.** Four frames `stand, stepL, stand, stepR`, 150 ms each, no body bob. The render tick is 100 ms, so the beat jitters slightly: accepted.
- **Whiteboard writing seen from behind.** Reuses the raised arm of the sprite (`pose type` while facing back) with the typing hand alternation, instead of a dedicated back-arm overlay (that one was nearly invisible on the render).
- **Subagent badge.** A 4 by 3 chest badge in the repo colour, outlined so it reads on any top colour.
- **Name tags.** On hover, for the selected session, for `waiting_perm`, and for everyone while Alt is held. Subagent tags follow their session; a hovered subagent always shows its own tag and task bubble.
- **Effects** never trigger on page load or on a snapshot: only on a live patch whose previous view this page held. Confetti needs a turn this page saw start (it records the start) of 10 minutes or more.

## File structure (changes only)

```

  shared/wire.ts            tool end body ok?: false, SessionView.lastToolFailedAt
  daemon/reduce.ts          failedAt, view.lastToolFailedAt, cleared on turn end and /clear
  hooks/tracker.ts          callEnd(id, denied, failed)
  hooks/register.ts         failed = ran.isError === true
  web/fixtures.ts           lastToolFailedAt: null
  web/look.ts               NEW  Look, hair/accessory/top/family lists, lookOf(key, family), modelFamily, lookKey
  web/facing.ts             NEW  facingOf: flip and back from a walker
  web/art.ts                NEW  every pixel map (heads, bodies, tops, hair extras, accessories, minis), avatarRows, miniRows
  web/proj.ts               NEW  at(): grid to screen at the room origin (moved out of sprites.ts)
  web/anim.ts               Gait, GAITS, gaitOf, phaseOfKey
  web/scene.ts              Actor.key/family, Helper.family
  web/daycycle.ts           NEW  phases, blend, light, sun and moon paths, lit()
  web/clock.ts              NEW  parseTimeParam, minutesOf, handAngles
  web/light.ts              NEW  tint(), glow()
  web/shadows.ts            NEW  furniture mask, avatar shadow
  web/sky.ts                NEW  drawSky
  web/desk.ts               NEW  deskItems, screenMode, deskItem, screen
  web/effects.ts            NEW  Effects, drawEffect
  web/labels.ts             NEW  labelVisible, pickHit
  web/icons.ts              NEW  phase icon maps
  web/sprites.ts            Painter.dim/rect, windows and sky glow, shadows, tint, avatars from art, desks, effects, halo
  web/main.ts, index.html, style.css   #sky canvas, light loop, effects, hover/Alt, phase chip
  README.md, .claude-plugin/plugin.json   docs, version 0.3.0
```

## Batches

Six batches, strictly in this order (each ends green and committed, one implementer each). `sprites.ts` and `main.ts` are touched by several batches, so the order is also the merge order.

| Batch | What | Owns (create or edit) |
|-------|------|-----------------------|
| 1 | Tool failure end to end | `shared/wire.ts`, `shared/wire.spec.ts`, `daemon/reduce.ts`, `daemon/reduce.spec.ts`, `hooks/tracker.ts`, `hooks/register.ts`, `tests/tracker.test.ts`, `tests/register.test.ts`, `web/fixtures.ts` |
| 2 | Looks and avatar art | `web/look.ts`, `web/facing.ts`, `web/art.ts`, `web/proj.ts` (+ specs), `web/anim.ts`, `web/scene.ts` (+ specs), the `at` move in `web/sprites.ts`, render kit `png.ts`, `r-art.ts` |
| 3 | Light, shadows, sky | `web/daycycle.ts`, `web/clock.ts`, `web/light.ts`, `web/shadows.ts`, `web/sky.ts` (+ specs), `Painter.dim/rect` in `web/sprites.ts` and `web/painter.spec.ts`, render `r-sky.ts` |
| 4 | Desks, effects, labels, icons | `web/desk.ts`, `web/effects.ts`, `web/labels.ts`, `web/icons.ts` (+ specs), render `r-desk.ts` |
| 5 | Integration into the page | `web/sprites.ts`, `web/sprites.spec.ts`, `web/main.ts`, `web/index.html`, `web/style.css`, render scripts `r-poses.ts`, `r-light.ts`, `r-desks.ts`, `r-effects.ts`, `r-select.ts` |
| 6 | Docs, version, live check | `README.md`, `.claude-plugin/plugin.json`; no code unless a check fails |

The live check is the last task of Batch 6, run by the same implementer after the docs.

## Performance notes (acceptance of Batch 5)

The painter runs on the main thread, 10 times a second, on a 364 by 248 buffer. Rules every task above and below follows, and Batch 5 re-checks:

- **Two offscreen layers, redrawn on a phase change only.** The room (walls, windows with sky, floor, static furniture) is baked into `background` once and re-baked only when the light key changes (at most 6 times per boundary, so a handful of times per day) or on resize. The sky is its own canvas, repainted only when the light key changes. Nothing static is redrawn per frame.
- **Baked shadow mask.** The furniture shadow is computed once into an index list (`Int32Array` of pixel indexes plus a `Uint8Array` of strengths) and applied each frame with one flat loop after the rugs. No per-frame geometry, no per-frame allocation.
- **Per-frame work is only what moves:** rugs, desks with their screens, avatars (shadow ellipse, sprite, overlay), effects. Avatar shadows are small ellipses written with `Painter.dim`.
- **No allocation in hot paths.** `avatarRows`, `miniRows` and `lookOf` are memoised (a look is one object per key, so `WeakMap` caches keyed by the look object give one palette each). The sprite blit uses index loops over strings, no `split`, no spread, no `map`. `tint` is one pass over the buffer and a no-op at multiplier `1,1,1`. `Effects.of` returns a fresh small object only while an effect runs.
- **Labels** are DOM spans created once per key and moved; hidden tags are not created at all (`labelVisible` is checked before the span is made, and unused spans are removed).
- **Check:** Batch 5 step "frame time" measures `drawFrame` plus `tint` over 300 frames of a 16 session room and requires an average under 20 ms in `bun`.

---

## Batch 1: tool failure end to end

A failed or refused tool call must reach the page as a flag and a timestamp. Nothing else in this batch. Files: see the table.

### Task 1: Wire and daemon (`shared/wire.ts`, `daemon/reduce.ts`, `web/fixtures.ts`)

**Files:**
- Modify: `shared/wire.ts`, `daemon/reduce.ts`, `web/fixtures.ts`
- Modify (tests): `shared/wire.spec.ts`, `daemon/reduce.spec.ts`

- [ ] **Step 1: Write the failing tests**

Apply (Write tool, then `git apply --whitespace=nowarn` from the public repo root):

`shared/wire.spec.ts`:
```diff
--- a/shared/wire.spec.ts
+++ b/shared/wire.spec.ts
@@ -100,6 +100,14 @@
   })
 })
 
+describe('v3 bodies', () => {
+  test('a tool end carries ok false only when it failed, a start or a true flag carries nothing', () => {
+    expect(parseEvent({ ...base, kind: 'tool', phase: 'end', id: 't', tool: 'Bash', ok: false })).toEqual({ ...base, kind: 'tool', phase: 'end', id: 't', tool: 'Bash', ok: false })
+    for (const ok of [true, 'no', 0, null, undefined]) expect('ok' in (parseEvent({ ...base, kind: 'tool', phase: 'end', id: 't', tool: 'Bash', ok }) as object)).toBe(false)
+    expect('ok' in (parseEvent({ ...base, kind: 'tool', phase: 'start', id: 't', tool: 'Bash', ok: false }) as object)).toBe(false)
+  })
+})
+
 describe('seats and islands', () => {
   test('16 seats in 4 islands of 4', () => {
     expect(SEATS).toBe(16)
```

`daemon/reduce.spec.ts`:
```diff
--- a/daemon/reduce.spec.ts
+++ b/daemon/reduce.spec.ts
@@ -397,3 +397,46 @@
     expect(st.sessions.has(MAX_SESSIONS + 1)).toBe(false)
   })
 })
+
+describe('tool failures', () => {
+  const failing = (st: State, over: Partial<WireEvent> = {}, now = 5000) => {
+    reduce(st, ev({ kind: 'tool', phase: 'start', id: 'x', tool: 'Bash' }, over), now - 100)
+    reduce(st, ev({ kind: 'tool', phase: 'end', id: 'x', tool: 'Bash', ok: false }, over), now)
+  }
+  test('a failed main-thread call is stamped on the view, and a good one leaves it alone', () => {
+    const st = emptyState()
+    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'turn', phase: 'start' }))
+    expect(view(one(st)).lastToolFailedAt).toBeNull()
+    reduce(st, ev({ kind: 'tool', phase: 'start', id: 'g', tool: 'Read' }), 2000)
+    reduce(st, ev({ kind: 'tool', phase: 'end', id: 'g', tool: 'Read' }), 2100)
+    expect(view(one(st)).lastToolFailedAt).toBeNull()
+    failing(st)
+    expect(view(one(st)).lastToolFailedAt).toBe(5000)
+  })
+  test('a failure shows in the patch of the session, never any text', () => {
+    const st = emptyState()
+    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'turn', phase: 'start' }))
+    const fx = noEffects()
+    reduce(st, ev({ kind: 'tool', phase: 'start', id: 'x', tool: 'Bash' }), 4000, fx)
+    reduce(st, ev({ kind: 'tool', phase: 'end', id: 'x', tool: 'Bash', ok: false }), 5000, fx)
+    const [p] = patches(st, fx)
+    expect(p).toMatchObject({ kind: 'session', session: { lastToolFailedAt: 5000 } })
+  })
+  test('a subagent failure does not count: the smoke is for the session desk', () => {
+    const st = emptyState()
+    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'agent', phase: 'start', agentId: 'g', type: 'Explore', desc: '' }))
+    failing(st, { agentId: 'g' } as Partial<WireEvent>)
+    expect(view(one(st)).lastToolFailedAt).toBeNull()
+  })
+  test('the stamp goes with the turn, and with /clear', () => {
+    const st = emptyState()
+    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'turn', phase: 'start' }))
+    failing(st)
+    reduce(st, ev({ kind: 'turn', phase: 'end', reason: 'answer' }), 6000)
+    expect(view(one(st)).lastToolFailedAt).toBeNull()
+    reduce(st, ev({ kind: 'turn', phase: 'start' }), 7000)
+    failing(st, {}, 8000)
+    reduce(st, ev({ kind: 'bye', reason: 'clear' }), 9000)
+    expect(view(one(st)).lastToolFailedAt).toBeNull()
+  })
+})
```

- [ ] **Step 2: Run them, expect failures**

Run: `bun test shared daemon`
Expected: FAIL in `wire.spec.ts` (`v3 bodies`: the `ok` flag is dropped, `lastToolFailedAt` missing) and in `reduce.spec.ts` (`tool failures`: `lastToolFailedAt` is `undefined`).

- [ ] **Step 3: Implement**

`shared/wire.ts`:
```diff
--- a/shared/wire.ts
+++ b/shared/wire.ts
@@ -19,7 +19,7 @@
   | { kind: 'agent'; phase: 'task'; agentId: string; text: string }
   | { kind: 'perm'; phase: 'ask'; id: string; tool: string }
   | { kind: 'perm'; phase: 'settled'; id: string; denied: boolean }
-  | { kind: 'tool'; phase: 'start' | 'end'; id: string; tool: string; agentId?: string; to?: string }
+  | { kind: 'tool'; phase: 'start' | 'end'; id: string; tool: string; agentId?: string; to?: string; ok?: false } // ok is sent only when the call failed or was refused
   | { kind: 'msg'; phase: 'in'; agentId?: string }
   | { kind: 'bye'; reason: string }
   | { kind: 'hb'; agents: AgentSnap[]; turnActive: boolean; pendingPerms: string[]; ctxTokens: number; ctxWindow: number; cost: number; cwdName: string; repo?: string; model: string; label?: string }
@@ -32,6 +32,7 @@
   pid: number; sid: string; displayName: string; cwdName: string; repo: string; model: string; status: Status; seat: number | null
   agents: AgentView[]; tool?: string; ctxTokens: number; ctxWindow: number; cost: number; arrivedAt: number
   idleSince: number | null // ms epoch of the last turn end (or arrival) while the session is idle, null otherwise
+  lastToolFailedAt: number | null // ms epoch of the last failed or refused main-thread tool call of the running turn, null otherwise: a flag, never an error text
   recent: RecentEvent[]
 }
 export type Flight = { from: number; to: number | null; at: number }
@@ -88,7 +89,7 @@
       const id = str(o.id)
       const tool = str(o.tool)
       if (!id || !tool || (o.phase !== 'start' && o.phase !== 'end')) return null
-      return { kind: 'tool', phase: o.phase, id, tool, ...opt('agentId', str(o.agentId)), ...opt('to', tool === 'SendMessage' ? str(o.to) : undefined) }
+      return { kind: 'tool', phase: o.phase, id, tool, ...opt('agentId', str(o.agentId)), ...opt('to', tool === 'SendMessage' ? str(o.to) : undefined), ...opt('ok', o.phase === 'end' && o.ok === false ? false : undefined) }
     }
     case 'msg':
       return o.phase === 'in' ? { kind: 'msg', phase: 'in', ...opt('agentId', str(o.agentId)) } : null
```

`daemon/reduce.ts`:
```diff
--- a/daemon/reduce.ts
+++ b/daemon/reduce.ts
@@ -4,7 +4,7 @@
 export type Session = {
   pid: number; sid: string; epoch: number; lastSeq: number
   label: string; cwdName: string; repo: string; displayName: string; named: boolean
-  model: string; seat: number | null; placed: boolean; arrivedAt: number; idleSince: number
+  model: string; seat: number | null; placed: boolean; arrivedAt: number; idleSince: number; failedAt: number | null
   agents: Map<string, AgentView>; tools: Map<string, string>; tool?: string
   ctxTokens: number; ctxWindow: number; cost: number
   pendingPerms: Set<string>; turnActive: boolean
@@ -36,7 +36,7 @@
     pid: s.pid, sid: s.sid, displayName: s.displayName, cwdName: s.cwdName, repo: s.repo, model: s.model, status, seat: s.seat,
     agents: [...s.agents.values()].map((a) => ({ ...a })), ...(s.tool ? { tool: s.tool } : {}),
     ctxTokens: s.ctxTokens, ctxWindow: s.ctxWindow, cost: s.cost, arrivedAt: s.arrivedAt,
-    idleSince: status === 'idle' ? s.idleSince : null, recent: [...s.recent],
+    idleSince: status === 'idle' ? s.idleSince : null, lastToolFailedAt: s.failedAt, recent: [...s.recent],
   }
 }
 
@@ -71,7 +71,7 @@
 function create(state: State, pid: number, now: number): Session {
   const s: Session = {
     pid, sid: '', epoch: Number.NaN, lastSeq: -1, label: '', cwdName: '', repo: '', displayName: '', named: false,
-    model: '', seat: null, placed: false, arrivedAt: now, idleSince: now, agents: new Map(), tools: new Map(), ctxTokens: 0, ctxWindow: 0, cost: 0,
+    model: '', seat: null, placed: false, arrivedAt: now, idleSince: now, failedAt: null, agents: new Map(), tools: new Map(), ctxTokens: 0, ctxWindow: 0, cost: 0,
     pendingPerms: new Set(), turnActive: false, stale: false, staleSince: null, lastSeen: now, recent: [],
   }
   s.displayName = nameFor(state, `pid ${pid}`, pid)
@@ -167,6 +167,7 @@
         note(s, now, 'turn started')
       } else {
         s.turnActive = false
+        s.failedAt = null
         clearTools(s)
         if (e.cost !== undefined) s.cost = e.cost
         else if (e.costAdded) s.cost += e.costAdded
@@ -219,6 +220,7 @@
       } else if (!e.agentId) {
         s.tools.delete(e.id)
         syncTool(s)
+        if (e.ok === false) s.failedAt = now
       }
       break
     }
@@ -237,6 +239,7 @@
         s.agents.clear()
         s.pendingPerms.clear()
         s.turnActive = false
+        s.failedAt = null
         clearTools(s)
         note(s, now, '/clear')
       } else remove(state, s.pid, fx)
```

`web/fixtures.ts`:
```diff
--- a/web/fixtures.ts
+++ b/web/fixtures.ts
@@ -3,5 +3,5 @@
 
 export const sv = (pid: number, seat: number | null, over: Partial<SessionView> = {}): SessionView => ({
   pid, sid: `sid-${pid}`, displayName: `s${pid}`, cwdName: '', repo: '', model: '', status: 'idle', seat, agents: [],
-  ctxTokens: 0, ctxWindow: 0, cost: 0, arrivedAt: 0, idleSince: null, recent: [], ...over,
+  ctxTokens: 0, ctxWindow: 0, cost: 0, arrivedAt: 0, idleSince: null, lastToolFailedAt: null, recent: [], ...over,
 })
```

- [ ] **Step 4: Run the tests, expect pass**

Run: `bun test daemon shared web`
Expected: `0 fail`.

- [ ] **Step 5: Commit**

Commit in the public repo, on `feat/openspace`, **locally only** (every push there is public). Conventional Commit, scope `openspace`, no ticket id, no trailer or attribution line of any kind.

```bash
cd ~/ghq/github.com/hokanosekai/openspace
git add shared daemon web/fixtures.ts
git commit -m "feat(openspace): carry a tool failure flag through the wire and the daemon"
```

### Task 2: The mod sends it (`hooks/tracker.ts`, `hooks/register.ts`)

**Files:**
- Modify: `hooks/tracker.ts`, `hooks/register.ts`
- Modify (tests): `tests/tracker.test.ts`, `tests/register.test.ts`

The engine result of a tool call is `{ deny }` or `{ result, text, isError? }`: a failure is `ran.isError === true`, a refusal is `ran.deny !== undefined` or the call threw. Only the flag is sent, never `text`.

- [ ] **Step 1: Write the failing tests**

`tests/tracker.test.ts`:
```diff
--- a/tests/tracker.test.ts
+++ b/tests/tracker.test.ts
@@ -72,9 +72,19 @@
     t.callStart('c1', 'Bash', undefined, undefined)
     expect(t.callEnd('c1', true)).toEqual([
       { kind: 'perm', phase: 'settled', id: 'c1', denied: true },
-      { kind: 'tool', phase: 'end', id: 'c1', tool: 'Bash' },
+      { kind: 'tool', phase: 'end', id: 'c1', tool: 'Bash', ok: false },
     ])
   })
+  test('a call that errored or was refused ends with ok false, a call that went well carries no flag', () => {
+    const t = new Tracker()
+    t.callStart('a', 'Bash', undefined, undefined)
+    t.callStart('b', 'Bash', undefined, undefined)
+    t.callStart('c', 'Read', 'ag1', undefined)
+    expect(t.callEnd('a', false, true)).toEqual([{ kind: 'tool', phase: 'end', id: 'a', tool: 'Bash', ok: false }])
+    expect(t.callEnd('b', false, false)).toEqual([{ kind: 'tool', phase: 'end', id: 'b', tool: 'Bash' }])
+    expect(t.callEnd('c', false, true)).toEqual([{ kind: 'tool', phase: 'end', id: 'c', tool: 'Read', agentId: 'ag1', ok: false }])
+    expect(JSON.stringify(t.callEnd('zz', false, true))).toBe('[]')
+  })
   test('a subagent tool is tracked on the agent and cleared at the end', () => {
     const t = new Tracker()
     t.agentStart('a1', 'Explore', 'find walls')
```

`tests/register.test.ts`:
```diff
--- a/tests/register.test.ts
+++ b/tests/register.test.ts
@@ -77,6 +77,33 @@
   expect(all.find((b: any) => b.kind === 'perm' && b.phase === 'settled')).toMatchObject({ id: 'c9', denied: true })
 })
 
+test('a tool.call whose result reports an error ends with ok false, one that went well does not', async () => {
+  const posts: any[] = []
+  const timers: (() => void)[] = []
+  const $: any = {
+    process: { hookEnv: async () => ({ CLAUDE_PID: '4250', CLAUDE_CODE_SESSION_ID: 's9' }) },
+    env: { get: async () => undefined },
+    fs: { read: async () => 't' },
+    clock: { now: async () => 1, every: (_ms: number, cb: () => void) => void timers.push(cb) },
+    command: { register: async () => {} },
+    session: { id: async () => 's9', cwd: async () => '/w', usage: async () => ({}) },
+    http: { fetch: async (_u: string, init: any) => (posts.push(JSON.parse(init.body)), { status: 204 }) },
+    store: { get: async () => 0, set: async () => {} },
+  }
+  const m = hooks()
+  await m.get('session.start')!($, { cwd: '/w' }, async () => ({}))
+  await wait(10)
+  const bad = { ref: 'r', result: {}, text: 'secret failure text', isError: true }
+  expect(await m.get('tool.call')!($, { tool: 'Bash', tool_use_id: 'f1' }, async () => bad)).toBe(bad)
+  await m.get('tool.call')!($, { tool: 'Bash', tool_use_id: 'f2' }, async () => ({ ref: 'r', result: {}, text: 'fine' }))
+  await m.get('session.end')!($, { reason: 'exit' }, async () => ({}))
+  await wait(20)
+  const all = posts.flat()
+  expect(all.find((b: any) => b.kind === 'tool' && b.phase === 'end' && b.id === 'f1')).toMatchObject({ ok: false })
+  expect('ok' in all.find((b: any) => b.kind === 'tool' && b.phase === 'end' && b.id === 'f2')).toBe(false)
+  expect(JSON.stringify(all)).not.toContain('secret failure text')
+})
+
 test('session.receive from a peer emits msg in, others do not, and the delivery always goes on', async () => {
   const posts: any[] = []
   const $: any = {
```

(The existing `callEnd('c1', true)` expectation changes because a refused call now carries `ok: false`; that edit is in the patch.)

- [ ] **Step 2: Run them, expect failures**

Run: `claude plugin test .`
Expected: FAIL in `tracker.test.ts` (the `callEnd` body has no `ok`, the new failed-call test) and in `register.test.ts` (the `isError` test sees no `ok: false`).

- [ ] **Step 3: Implement**

`hooks/tracker.ts`:
```diff
--- a/hooks/tracker.ts
+++ b/hooks/tracker.ts
@@ -202,7 +202,8 @@
     return [{ kind: 'tool', phase: 'start', id, tool, ...(agentId ? { agentId } : {}), ...(tool === 'SendMessage' && to ? { to: redact(to, 60) } : {}) }]
   }
 
-  callEnd(id: string, denied: boolean): Body[] {
+  // failed: the tool answered with an error. A refused call (denied) is a failure too. Only the flag leaves, never the error.
+  callEnd(id: string, denied: boolean, failed = false): Body[] {
     const out: Body[] = []
     this.candidates.delete(id)
     if (this.pending.delete(id)) out.push({ kind: 'perm', phase: 'settled', id, denied })
@@ -211,7 +212,7 @@
     if (c) {
       const a = c.agentId ? this.agents.get(c.agentId) : undefined
       if (a && a.tool === c.tool) delete a.tool
-      out.push({ kind: 'tool', phase: 'end', id, tool: c.tool, ...(c.agentId ? { agentId: c.agentId } : {}) })
+      out.push({ kind: 'tool', phase: 'end', id, tool: c.tool, ...(c.agentId ? { agentId: c.agentId } : {}), ...(denied || failed ? { ok: false as const } : {}) })
     }
     return out
   }
```

`hooks/register.ts`:
```diff
--- a/hooks/register.ts
+++ b/hooks/register.ts
@@ -211,9 +211,9 @@
   emit(ctx.tracker.callStart(String(e.tool_use_id ?? ''), String(e.tool ?? ''), e.agentId ? String(e.agentId) : undefined, toOf(e)))
 }
 
-async function callEnded($: any, e: any, denied: boolean): Promise<void> {
+async function callEnded($: any, e: any, denied: boolean, failed: boolean): Promise<void> {
   if (!ctx) return
-  emit(ctx.tracker.callEnd(String(e.tool_use_id ?? ''), denied))
+  emit(ctx.tracker.callEnd(String(e.tool_use_id ?? ''), denied, failed))
 }
 
 async function lookup($: any, agentId: string): Promise<void> {
@@ -298,15 +298,17 @@
     if (e.agentId) void guard(() => lookup($, String(e.agentId)))
     await guard(() => callStarted($, e))
     let denied = false
+    let failed = false
     try {
       const ran = await next(e)
       denied = ran?.deny !== undefined
+      failed = ran?.isError === true
       return ran
     } catch (err) {
       denied = true
       throw err
     } finally {
-      await guard(() => callEnded($, e, denied))
+      await guard(() => callEnded($, e, denied, failed))
     }
   }) as any)
   on('session.receive', (async (_$: any, e: any, next: any) => {
```

- [ ] **Step 4: Gates**

```bash
bun test daemon shared web && bunx tsc --noEmit -p . && bun build web/main.ts --outdir <scratchpad>/v3-build --target browser
claude plugin test . && claude plugin validate .
```
Expected: `0 fail` everywhere, tsc prints nothing, the bundle builds, validation passes.

- [ ] **Step 5: Commit**

```bash
cd ~/ghq/github.com/hokanosekai/openspace
git add hooks tests
git commit -m "feat(openspace): report failed and refused tool calls"
```

---

## Batch 2: looks and avatar art

Pure modules, test first, then the pixel maps with a contact sheet. Nothing here changes what the page draws yet (the old `lookOf` and the old sprite stay in `sprites.ts` until Batch 5), so every gate stays green.

### Task 3: Render kit for art (`png.ts`, `r-art.ts`)

**Files:** scratch only (outside the repo), `<scratchpad>/v3-render/`.

- [ ] **Step 1: Create the kit**

Write these two files, then `mkdir -p <scratchpad>/v3-render/out`.

`<scratchpad>/v3-render/png.ts`:
```ts
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) } return ~c >>> 0 }
const chunk = (ty: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]) }
export function savePng(path: string, data: Uint8ClampedArray, sw: number, crop: [number, number, number, number], S: number, bg = [236, 236, 236]) {
  const [cx, cy, cw, ch] = crop
  const W = cw * S, H = ch * S
  const raw = Buffer.alloc((W * 4 + 1) * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = ((cy + Math.floor(y / S)) * sw + cx + Math.floor(x / S)) * 4
    const o = y * (W * 4 + 1) + 1 + x * 4
    const a = data[i + 3]! / 255
    for (let k = 0; k < 3; k++) raw[o + k] = Math.round(data[i + k]! * a + bg[k]! * (1 - a))
    raw[o + 3] = 255
  }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 6
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
}
```

`<scratchpad>/v3-render/r-art.ts`:
```ts
// B2 contact sheet: hair styles, accessories and walk frames, front and back, straight from the pixel maps (no sprites.ts needed).
// Usage: OS_WEB=<web dir>/ bun r-art.ts   ->  <OUT>/art-hair.png, art-acc-front.png, art-acc-back.png, art-walk.png
import { savePng } from './png'
const B = process.env.OS_WEB!
const OUT = process.env.OS_OUT!
const { avatarRows, miniRows } = await import(B + 'art')
const { HAIR_STYLES, TOP_STYLES, ACCESSORIES } = await import(B + 'look')
const shade = (c: string, k: number) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(c.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('')
const pal = (l: any): Record<string, string> => ({
  O: '#1c1a24', E: '#1c1a24', H: l.hair, h: shade(l.hair, 0.75), S: l.skin, s: shade(l.skin, 0.85), m: shade(l.skin, 0.7),
  T: l.shirt, t: shade(l.shirt, 0.78), P: l.pants ?? '#34406a', B: '#2a2a33', A: l.accent, a: shade(l.accent, 0.75), K: '#3a3d4a', W: '#ffffff', U: '#f1e7cf', D: shade(l.hair, 0.6), L: '#bfe9ff',
})
const HAIRC = ['#2b1d14', '#e8c547', '#7a4bd1', '#c2452d', '#3b2a20', '#1f6fb2']
const SKINC = ['#f3cfa6', '#d9a06e', '#9a6440', '#f0c094']
const look = (i: number, over: any = {}) => ({ hair: HAIRC[i % 6], skin: SKINC[i % 4], shirt: ['#8a5cc4', '#3d7be0', '#3cb371', '#8d96a8'][i % 4], style: 'short', acc: 'none', top: 'tee', accent: '#e64c3c', ...over })
type Cell = { rows: string[]; look: any }
const CW = 18, CH = 28, S = 6
function sheet(name: string, cells: Cell[][]) {
  const W = Math.max(...cells.map((r) => r.length)) * CW, H = cells.length * CH
  const data = new Uint8ClampedArray(W * H * 4)
  cells.forEach((row, ri) => row.forEach((c, ci) => {
    const pl = pal(c.look), w = c.rows[0]!.length
    c.rows.forEach((r, y) => [...r].forEach((ch, x) => {
      const col = pl[ch]; if (!col) return
      const o = ((ri * CH + 1 + y) * W + ci * CW + Math.floor((CW - w) / 2) + x) * 4
      data[o] = parseInt(col.slice(1, 3), 16); data[o + 1] = parseInt(col.slice(3, 5), 16); data[o + 2] = parseInt(col.slice(5, 7), 16); data[o + 3] = 255
    }))
  }))
  savePng(OUT + name, data, W, [0, 0, W, H], S)
}
const hairRows = (v: 'front' | 'back', off: number) => HAIR_STYLES.map((st: string, i: number) => { const l = look(i + off, { style: st, hair: HAIRC[(i + off * 3) % 6] }); return { rows: avatarRows(l, v, 'stand'), look: l } })
sheet('art-hair.png', [hairRows('front', 0), hairRows('back', 0), hairRows('front', 1), hairRows('back', 1)])
for (const v of ['front', 'back'] as const) {
  sheet(`art-acc-${v}.png`, TOP_STYLES.map((tp: string, ti: number) => ACCESSORIES.map((ac: string, ai: number) => {
    const l = look(ti + ai, { top: tp, acc: ac, style: ['short', 'long', 'curly', 'quiff', 'bun'][ai], shirt: ['#8a5cc4', '#3d7be0', '#3cb371'][ti] })
    return { rows: avatarRows(l, v, 'stand'), look: l }
  })))
}
const GAITS = ['stand', 'stepL', 'stand', 'stepR'] as const
const walk: Cell[][] = []
for (const v of ['front', 'back'] as const) for (const st of ['short', 'long']) {
  const l = look(2, { style: st, top: 'hoodie', acc: st === 'long' ? 'glasses' : 'none' })
  walk.push(GAITS.map((g) => ({ rows: avatarRows(l, v, g), look: l })))
}
for (const v of ['front', 'back'] as const) { const l = { ...look(1), pants: '#4a4f63' }; walk.push(GAITS.map((g) => ({ rows: miniRows(v, g), look: l }))) }
sheet('art-walk.png', walk)
```

`r-art.ts` draws straight from `avatarRows`/`miniRows` with its own palette, so it works as soon as `art.ts` exists. It writes `art-hair.png` (6 hair styles, front and back, two looks each), `art-acc-front.png` and `art-acc-back.png` (3 tops by 5 accessories) and `art-walk.png` (4 gait frames: hoodie, long hair with glasses, back view, then the subagent mini front and back).

### Task 4: Looks (`web/look.ts`)

**Files:**
- Create: `web/look.ts`, `web/look.spec.ts`

- [ ] **Step 1: Write the failing test**

`web/look.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { ACCESSORIES, FAMILY_COLOR, HAIR_STYLES, lookKey, lookOf, modelFamily, TOP_STYLES } from './look'

describe('modelFamily', () => {
  test('opus, sonnet and haiku by name, anything else is other', () => {
    expect(modelFamily('claude-opus-4-1')).toBe('opus')
    expect(modelFamily('Claude-Sonnet-4-5-20250929')).toBe('sonnet')
    expect(modelFamily('claude-haiku-4-5')).toBe('haiku')
    expect(modelFamily('gpt-5')).toBe('other')
    expect(modelFamily('')).toBe('other')
    expect(modelFamily(undefined)).toBe('other')
  })
})

describe('lookOf', () => {
  test('the same key gives the same look, now and after the cache is cleared', () => {
    const a = lookOf('sid-1234', 'opus')
    expect(lookOf('sid-1234', 'opus')).toBe(a)
    for (let i = 0; i < 1100; i++) lookOf(`filler-${i}`)
    expect(lookOf('sid-1234', 'opus')).toEqual(a)
  })
  test('the model family only changes the top colour', () => {
    const o = lookOf('sid-7', 'opus')
    const s = lookOf('sid-7', 'sonnet')
    expect(o.shirt).toBe(FAMILY_COLOR.opus)
    expect(s.shirt).toBe(FAMILY_COLOR.sonnet)
    expect({ ...o, shirt: '' }).toEqual({ ...s, shirt: '' })
    expect(lookOf('sid-7').shirt).toBe(FAMILY_COLOR.other)
    expect(new Set(Object.values(FAMILY_COLOR)).size).toBe(4)
  })
  test('four hundred keys cover every hair style, accessory and top style', () => {
    const looks = Array.from({ length: 400 }, (_, i) => lookOf(`session-${i}`))
    expect(new Set(looks.map((l) => l.style))).toEqual(new Set(HAIR_STYLES))
    expect(new Set(looks.map((l) => l.acc))).toEqual(new Set(ACCESSORIES))
    expect(new Set(looks.map((l) => l.top))).toEqual(new Set(TOP_STYLES))
    for (const style of HAIR_STYLES) expect(looks.filter((l) => l.style === style).length).toBeGreaterThan(30)
  })
  test('the key is the session id, else the pid', () => {
    expect(lookKey({ sid: 'abc', pid: 4 })).toBe('abc')
    expect(lookKey({ sid: '', pid: 4 })).toBe('4')
  })
})
```

- [ ] **Step 2: Run it, expect failure**

Run: `bun test web/look.spec.ts`
Expected: FAIL, `Cannot find module './look'`.

- [ ] **Step 3: Implement**

`web/look.ts` (new):
```ts
// Who an avatar is. The look comes from the same stable hash as the pseudo (the session id, the agent id for a subagent), the top colour from the model family.
import { fnv1a } from '../shared/hash'

export const HAIR_STYLES = ['short', 'long', 'bun', 'curly', 'buzz', 'quiff'] as const
export const ACCESSORIES = ['none', 'glasses', 'headphones', 'beanie', 'beard'] as const
export const TOP_STYLES = ['tee', 'hoodie', 'shirt'] as const
export const FAMILIES = ['opus', 'sonnet', 'haiku', 'other'] as const
export type HairStyle = (typeof HAIR_STYLES)[number]
export type Accessory = (typeof ACCESSORIES)[number]
export type TopStyle = (typeof TOP_STYLES)[number]
export type Family = (typeof FAMILIES)[number]

export type Look = { hair: string; skin: string; shirt: string; pants?: string; style: HairStyle; acc: Accessory; top: TopStyle; accent: string }

export const FAMILY_COLOR: Record<Family, string> = { opus: '#8a5cc4', sonnet: '#3d7be0', haiku: '#3cb371', other: '#8d96a8' }
const HAIR = ['#2b1d14', '#e8c547', '#7a4bd1', '#c2452d', '#eeeeee', '#3b2a20', '#1f6fb2', '#e07bd1']
const SKIN = ['#f3cfa6', '#d9a06e', '#9a6440', '#f0c094']
const ACCENT = ['#e64c3c', '#f4c430', '#2ec4b6', '#e07bd1', '#ff8c2b', '#3d7be0']

export function modelFamily(model: string | undefined): Family {
  const m = (model ?? '').toLowerCase()
  if (m.includes('opus')) return 'opus'
  if (m.includes('sonnet')) return 'sonnet'
  if (m.includes('haiku')) return 'haiku'
  return 'other'
}

// The key the pseudo uses: the session id, else the pid.
export const lookKey = (s: { sid: string; pid: number }): string => s.sid || String(s.pid)

const pick = <T>(list: readonly T[], key: string, salt: string): T => list[fnv1a(`${salt}:${key}`) % list.length] as T

const cache = new Map<string, Look>()
// Memoised: the page asks for every avatar on every frame.
export function lookOf(key: string, family: Family = 'other'): Look {
  const id = `${family}|${key}`
  let l = cache.get(id)
  if (!l) {
    if (cache.size >= 1024) cache.clear()
    l = {
      hair: pick(HAIR, key, 'hair'), skin: pick(SKIN, key, 'skin'), shirt: FAMILY_COLOR[family],
      style: pick(HAIR_STYLES, key, 'style'), acc: pick(ACCESSORIES, key, 'acc'), top: pick(TOP_STYLES, key, 'top'), accent: pick(ACCENT, key, 'accent'),
    }
    cache.set(id, l)
  }
  return l
}
```

- [ ] **Step 4: Run it, expect pass**

Run: `bun test web/look.spec.ts`
Expected: `0 fail` (the 400 key sweep covers every hair style, accessory and top, each style more than 30 times).

### Task 5: Facing (`web/facing.ts`)

**Files:**
- Create: `web/facing.ts`, `web/facing.spec.ts`

- [ ] **Step 1: Write the failing test**

`web/facing.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { facingOf } from './facing'
import { SPOTS } from './spots'

const at = (gx: number, gy: number) => ({ gx, gy })

describe('facingOf', () => {
  test('walking away from the viewer shows the back, towards it the front', () => {
    expect(facingOf({ pos: at(5, 5), path: [at(5, 4)], spot: null }).back).toBe(true)
    expect(facingOf({ pos: at(5, 5), path: [at(4, 5)], spot: null }).back).toBe(true)
    expect(facingOf({ pos: at(5, 5), path: [at(5, 6)], spot: null }).back).toBe(false)
    expect(facingOf({ pos: at(5, 5), path: [at(6, 5)], spot: null }).back).toBe(false)
  })
  test('left on the screen mirrors, right does not', () => {
    expect(facingOf({ pos: at(5, 5), path: [at(4, 5)], spot: null }).flip).toBe(true) // gx down: screen left
    expect(facingOf({ pos: at(5, 5), path: [at(5, 6)], spot: null }).flip).toBe(true) // gy up: screen left
    expect(facingOf({ pos: at(5, 5), path: [at(6, 5)], spot: null }).flip).toBe(false)
    expect(facingOf({ pos: at(5, 5), path: [at(5, 4)], spot: null }).flip).toBe(false)
  })
  test('a step along the screen row (gx and gy move opposite ways) keeps the front', () => {
    expect(facingOf({ pos: at(5, 5), path: [at(6, 4)], spot: null }).back).toBe(false)
    expect(facingOf({ pos: at(5, 5), path: [at(4, 6)], spot: null })).toEqual({ flip: true, back: false })
  })
  test('standing at the shelf, a window or the board faces the furniture: back view, flip from the spot', () => {
    for (const kind of ['read', 'web', 'plan'] as const) {
      const i = SPOTS.findIndex((s) => s.kind === kind)
      expect(facingOf({ pos: SPOTS[i]!.at, path: [], spot: i })).toEqual({ flip: SPOTS[i]!.flip, back: true })
    }
  })
  test('at the coffee machine and at the desk it shows its front', () => {
    const i = SPOTS.findIndex((s) => s.kind === 'coffee')
    expect(facingOf({ pos: SPOTS[i]!.at, path: [], spot: i })).toEqual({ flip: false, back: false })
    expect(facingOf({ pos: at(3, 3), path: [], spot: null })).toEqual({ flip: false, back: false })
  })
  test('on its way to a spot it faces its path, not the furniture', () => {
    const i = SPOTS.findIndex((s) => s.kind === 'read')
    expect(facingOf({ pos: at(8, 6), path: [at(8, 7)], spot: i }).back).toBe(false)
  })
})
```

- [ ] **Step 2: Run it, expect failure**

Run: `bun test web/facing.spec.ts`
Expected: FAIL, `Cannot find module './facing'`.

- [ ] **Step 3: Implement**

`web/facing.ts` (new):
```ts
// Which way an avatar looks. Pure: the sprite is drawn from the front or from behind, and mirrored for left and right.
import type { GridPt } from './layout'
import { SPOTS } from './spots'

export type Facing = { flip: boolean; back: boolean }
type Mover = { pos: GridPt; path: GridPt[]; spot: number | null }

// Screen x is gx - gy and screen y is gx + gy. Walking, it faces where it goes: left on the screen mirrors, towards the back walls (screen y decreasing) shows its back.
// Standing at a spot, it faces the furniture: the bookshelf, the windows and the whiteboard are on the back walls, the coffee machine is seen from the front.
export function facingOf(w: Mover): Facing {
  const next = w.path[0]
  if (next !== undefined) {
    const dx = next.gx - w.pos.gx
    const dy = next.gy - w.pos.gy
    return { flip: dx - dy < 0, back: dx + dy < 0 }
  }
  if (w.spot !== null) {
    const s = SPOTS[w.spot] as (typeof SPOTS)[number]
    return { flip: s.flip, back: s.kind !== 'coffee' }
  }
  return { flip: false, back: false }
}
```

- [ ] **Step 4: Run it, expect pass**

Run: `bun test web/facing.spec.ts`
Expected: `0 fail`.

### Task 6: Gait and the look key in the scene (`web/anim.ts`, `web/scene.ts`)

**Files:**
- Modify: `web/anim.ts`, `web/scene.ts`
- Modify (tests): `web/anim.spec.ts`, `web/scene.spec.ts`

`Actor` gets `key` (the look key) and `family`; `Helper` gets `family`. `sync()` refreshes both on every call, so a model change recolours the top without a reload.

- [ ] **Step 1: Write the failing tests**

`web/anim.spec.ts`:
```diff
--- a/web/anim.spec.ts
+++ b/web/anim.spec.ts
@@ -1,7 +1,7 @@
 import { describe, expect, test } from 'bun:test'
 
 import type { Status } from '../shared/wire'
-import { blinking, dots, idleAct, keyLit, lean, pageFrame, phaseOf, poseOf, scroll, sipping, steam, typingHand, waveHand } from './anim'
+import { blinking, dots, gaitOf, GAITS, walkFrame, idleAct, keyLit, lean, pageFrame, phaseOf, poseOf, scroll, sipping, steam, typingHand, waveHand } from './anim'
 import type { Place } from './spots'
 
 const pose = (over: { status?: Status; tool?: string; place?: Place; walking?: boolean }) => poseOf({ status: 'idle', place: 'desk', walking: false, ...over })
@@ -67,3 +67,11 @@
     expect(new Set(phases).size).toBeGreaterThan(15)
   })
 })
+
+describe('walk cycle', () => {
+  test('four frames of 150 ms: stand, left step, stand, right step, then again', () => {
+    expect([0, 149, 150, 300, 450, 599, 600, 750].map(walkFrame)).toEqual([0, 0, 1, 2, 3, 3, 0, 1])
+    expect([0, 150, 300, 450, 600].map(gaitOf)).toEqual(['stand', 'stepL', 'stand', 'stepR', 'stand'])
+    expect(GAITS.length).toBe(4)
+  })
+})
```

`web/scene.spec.ts`:
```diff
--- a/web/scene.spec.ts
+++ b/web/scene.spec.ts
@@ -275,3 +275,30 @@
     expect(sc.actors.get(1)!.place).toBe('read')
   })
 })
+
+describe('look keys', () => {
+  test('an actor keeps the session id and the model family, and keeps them while it walks out', () => {
+    const sc = new Scene()
+    sc.sync([sv(1, 0, { sid: 'abc', model: 'claude-opus-4-1' })], true)
+    const a = sc.actors.get(1)!
+    expect([a.key, a.family]).toEqual(['abc', 'opus'])
+    sc.sync([sv(1, 0, { sid: 'abc', model: 'claude-haiku-4-5' })])
+    expect(a.family).toBe('haiku')
+    sc.sync([])
+    expect(a.leaving).toBe(true)
+    expect([a.key, a.family]).toEqual(['abc', 'haiku'])
+  })
+  test('without a session id the key is the pid', () => {
+    const sc = new Scene()
+    sc.sync([sv(9, 0, { sid: '' })], true)
+    expect(sc.actors.get(9)!.key).toBe('9')
+  })
+  test('a subagent takes the model family of its session', () => {
+    const sc = new Scene()
+    const s = (model: string) => sv(1, 0, { model, agents: [{ id: 'g1', type: 'Explore', desc: '', startedAt: 0 }] })
+    sc.sync([s('claude-sonnet-4-5')], true)
+    expect(sc.helpers.get('1:g1')!.family).toBe('sonnet')
+    sc.sync([s('claude-opus-4-1')])
+    expect(sc.helpers.get('1:g1')!.family).toBe('opus')
+  })
+})
```

- [ ] **Step 2: Run them, expect failures**

Run: `bun test web/anim.spec.ts web/scene.spec.ts`
Expected: FAIL (`gaitOf`, `walkFrame`, `phaseOfKey` are not exported; `look keys`: `actor.key` is undefined).

- [ ] **Step 3: Implement**

`web/anim.ts`:
```diff
--- a/web/anim.ts
+++ b/web/anim.ts
@@ -18,7 +18,8 @@
   return 'idle'
 }
 
-export const phaseOf = (pid: number): number => fnv1a(`phase:${pid}`) % 12_000
+export const phaseOfKey = (key: string): number => fnv1a(`phase:${key}`) % 12_000
+export const phaseOf = (pid: number): number => phaseOfKey(String(pid))
 
 export const typingHand = (t: number): 0 | 1 => (Math.floor(t / 160) % 2) as 0 | 1
 export const keyLit = (t: number): number => Math.floor(t / 110) % 6
@@ -29,6 +30,10 @@
 export const steam = (t: number): number => Math.floor(t / 260) % 3
 export const sipping = (t: number): boolean => t % 6000 < 800
 export const waveHand = (t: number): 0 | 1 => (Math.floor(t / 220) % 2) as 0 | 1
+export type Gait = 'stand' | 'stepL' | 'stepR'
+export const GAITS: readonly Gait[] = ['stand', 'stepL', 'stand', 'stepR']
+export const walkFrame = (t: number): number => Math.floor(t / 150) % 4 // 4 frames, ~150 ms each
+export const gaitOf = (t: number): Gait => GAITS[walkFrame(t)] as Gait
 export const dots = (t: number): number => (Math.floor(t / 380) % 3) + 1
 
 export type IdleAct = 'none' | 'stretch' | 'left' | 'right'
```

`web/scene.ts`:
```diff
--- a/web/scene.ts
+++ b/web/scene.ts
@@ -2,6 +2,7 @@
 import { toolKind } from '../shared/tools'
 import type { SessionView } from '../shared/wire'
 import { DOOR_POS, seatSpots, walkable, type GridPt } from './layout'
+import { lookKey, modelFamily, type Family } from './look'
 import { Hysteresis } from './moves'
 import { bfs } from './path'
 import { SPOTS, type Place } from './spots'
@@ -11,8 +12,9 @@
 export const COFFEE_MS = 10 * 60_000 // an idle session this old goes for coffee
 
 export type Walker = { pos: GridPt; path: GridPt[]; target: GridPt; home: GridPt; place: Place; spot: number | null; hyst: Hysteresis }
-export type Actor = Walker & { pid: number; leaving: boolean }
-export type Helper = Walker & { pid: number; agentId: string; type: string; leaving: boolean }
+// key and family feed the look (see look.ts); they are kept here so an avatar that is walking out after its session is gone keeps its look.
+export type Actor = Walker & { pid: number; leaving: boolean; key: string; family: Family }
+export type Helper = Walker & { pid: number; agentId: string; type: string; leaving: boolean; family: Family }
 export type PlaneFlight = { from: GridPt; to: GridPt; t0: number }
 
 const cellOf = (p: GridPt) => ({ x: Math.floor(p.gx), y: Math.floor(p.gy) })
@@ -46,9 +48,13 @@
       seen.add(s.pid)
       const spot = seatSpots(s.seat).stand
       const a = this.actors.get(s.pid)
+      if (a) {
+        a.key = lookKey(s)
+        a.family = modelFamily(s.model)
+      }
       if (!a) {
         this.actors.set(s.pid, {
-          pid: s.pid, pos: instant ? { ...spot } : { ...DOOR_POS }, path: instant ? [] : route(DOOR_POS, spot), target: spot, home: spot,
+          pid: s.pid, key: lookKey(s), family: modelFamily(s.model), pos: instant ? { ...spot } : { ...DOOR_POS }, path: instant ? [] : route(DOOR_POS, spot), target: spot, home: spot,
           place: 'desk', spot: null, hyst: new Hysteresis(), leaving: false,
         })
       } else if (a.leaving || !same(a.home, spot)) {
@@ -194,9 +200,10 @@
     }
     for (const [key, w] of want) {
       const h = this.helpers.get(key)
+      if (h) h.family = w.owner.family
       if (!h) {
         if (w.owner.path.length > 0) continue
-        this.helpers.set(key, { pid: w.pid, agentId: w.agentId, type: w.type, leaving: false, pos: { ...w.home }, path: [], target: w.home, home: w.home, place: 'desk', spot: null, hyst: new Hysteresis() })
+        this.helpers.set(key, { pid: w.pid, agentId: w.agentId, type: w.type, family: w.owner.family, leaving: false, pos: { ...w.home }, path: [], target: w.home, home: w.home, place: 'desk', spot: null, hyst: new Hysteresis() })
       } else if (h.leaving) {
         h.leaving = false
         h.hyst = new Hysteresis()
```

- [ ] **Step 4: Run, expect pass**

Run: `bun test web`
Expected: `0 fail`.

### Task 7: One projection module (`web/proj.ts`)

`at()` moves out of `sprites.ts` so the pure modules of the next batches can use it without importing the painter. `sprites.ts` re-exports it, so no caller changes.

**Files:**
- Create: `web/proj.ts`, `web/proj.spec.ts`
- Modify: `web/sprites.ts`

- [ ] **Step 1: Write the failing test**

`web/proj.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { toScreen } from './iso'
import { ORIGIN } from './layout'
import { at } from './proj'
import * as sprites from './sprites'

describe('at', () => {
  test('is the grid to screen projection at the room origin', () => {
    for (const [gx, gy, z] of [[0, 0, 0], [3.5, 2, 9], [15, 12, 38]] as const) {
      const q = toScreen(gx, gy, z, ORIGIN)
      expect(at(gx, gy, z)).toEqual([q.x, q.y])
    }
    expect(at(2, 3)).toEqual(at(2, 3, 0))
  })
  test('sprites.ts still exports the same function', () => {
    expect(sprites.at(4, 5, 6)).toEqual(at(4, 5, 6))
  })
})
```

- [ ] **Step 2: Run it, expect failure**

Run: `bun test web/proj.spec.ts`
Expected: FAIL, `Cannot find module './proj'`.

- [ ] **Step 3: Implement**

`web/proj.ts` (new):
```ts
// Grid to screen at the room's origin: the one projection the room art uses.
import { toScreen } from './iso'
import { ORIGIN } from './layout'

export type P = [number, number]
export const at = (gx: number, gy: number, z = 0): P => {
  const q = toScreen(gx, gy, z, ORIGIN)
  return [q.x, q.y]
}
```

`web/sprites.ts`:
```diff
--- a/web/sprites.ts
+++ b/web/sprites.ts
@@ -1,12 +1,11 @@
 // All pixel art, drawn by code into an RGBA buffer: room, furniture, avatars, bubbles, planes. Original sprites.
 import type { AgentView, SessionView, Status } from '../shared/wire'
 import { blinking, dots, idleAct, keyLit, lean, pageFrame, phaseOf, poseOf, scroll, sipping, steam, typingHand, waveHand, type Pose } from './anim'
-import { toScreen } from './iso'
+import { at, type P } from './proj'
 import { DESKS, ISLAND_RECTS, ORIGIN, RD, RW, rugColor, rugRepos, seatSpots, WALL } from './layout'
 import { FLIGHT_MS, type Scene, type Walker } from './scene'
 import { SPOTS } from './spots'
 
-type P = [number, number]
 export const INK = '#1c1a24'
 const C = {
   floorA: '#e2bf8f', floorB: '#d6b07d', floorLine: '#bf9563', slabL: '#9c6d43', slabR: '#7d5333',
@@ -15,10 +14,7 @@
   deskTop: '#f3ede0', deskL: '#cdbf9f', deskR: '#ad9f80', leg: '#5a5148', mon: '#2c2f3b', monL: '#3b3f4e', monR: '#232631',
 }
 
-export const at = (gx: number, gy: number, z = 0): P => {
-  const q = toScreen(gx, gy, z, ORIGIN)
-  return [q.x, q.y]
-}
+export { at }
 const HEX = new Map<string, [number, number, number]>()
 const hex = (h: string): [number, number, number] => {
   let v = HEX.get(h)
```

- [ ] **Step 4: Run, expect pass**

Run: `bun test daemon shared web`
Expected: `0 fail`.

- [ ] **Step 5: Commit**

Commit in the public repo, on `feat/openspace`, **locally only** (every push there is public). Conventional Commit, scope `openspace`, no ticket id, no trailer or attribution line of any kind.

```bash
cd ~/ghq/github.com/hokanosekai/openspace
git add web
git commit -m "feat(openspace): look, facing and gait modules"
```

### Task 8: Avatar pixel maps (`web/art.ts`)

This is the art task of the batch. The maps are exact: do not redraw them, type them in as given, then look at the sheets.

Conventions used by every map (all rows of one map have the same width, 14 for an avatar, 10 for a mini):
- Letters: `O` outline, `E` eye, `H` hair, `h` hair shade, `S` skin, `s` skin shade, `m` mouth, `T` top, `t` top shade, `P` pants, `B` shoes, `A` accent (beanie, headphone cups), `a` accent shade, `K` dark grey (glasses frames, headphone band), `W` white (collar, buttons), `U` cream (hoodie strings), `D` beard, `L` lens.
- `.` is empty in a head or body map and "keep what is under" in a patch; `_` erases (used by the beanie to clip hair).
- Avatar: head rows 0 to 11, body rows 12 to 25, anchor at the feet. Front heads keep eyes `E` at `(4,6) (9,6) (4,7) (9,7)` and the mouth `mm` at row 9, columns 7 and 8. Back heads have no `E` and no `m`.
- Bodies exist for `stand`, `stepL`, `stepR`: in a step frame the lifted foot is one row up, the forward arm is shorter and the back arm longer. No bob.
- Compose order in `avatarRows`: head, body, top patch (from row 12), hair extra (long hair over the shoulders), accessory patch (from row 0). Results are memoised per `style|top|acc|view|gait`.
- The mini (subagent) is 10 by 16: an 8 row head and an 8 row body. Its row 11 stays `.OPPPPPPO.`: an existing depth test depends on it.

**Files:**
- Create: `web/art.ts`, `web/art.spec.ts`

- [ ] **Step 1: Write the failing test**

`web/art.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { GAITS } from './anim'
import { _maps, AH, avatarRows, AW, MH, miniRows, MW, type View } from './art'
import { ACCESSORIES, HAIR_STYLES, TOP_STYLES } from './look'

const PALETTE = new Set([...'OEHhSsmTtPBAaKWUDL._'])
const VIEWS: View[] = ['front', 'back']
const values = <T>(m: Record<string, T>): T[] => Object.values(m)
const everyLook = () => HAIR_STYLES.flatMap((style) => TOP_STYLES.flatMap((top) => ACCESSORIES.map((acc) => ({ style, top, acc }))))

describe('maps', () => {
  test('every head is 12 rows, every body 14, every row 14 characters, only palette letters', () => {
    const rows = (m: Record<string, string[]>) => Object.values(m).flat()
    for (const head of [...values(_maps.HEAD_FRONT), ...values(_maps.HEAD_BACK)]) expect(head.length).toBe(12)
    for (const body of values(_maps.BODY)) expect(body.length).toBe(14)
    for (const r of [...rows(_maps.HEAD_FRONT), ...rows(_maps.HEAD_BACK), ...rows(_maps.BODY), ...rows(_maps.TOP_FRONT), ...rows(_maps.TOP_BACK), ...rows(_maps.HAIR_EXTRA_FRONT as never), ...rows(_maps.HAIR_EXTRA_BACK as never), ...rows(_maps.ACC_FRONT), ...rows(_maps.ACC_BACK)]) {
      expect(r.length).toBe(AW)
      for (const ch of r) expect(PALETTE.has(ch)).toBe(true)
    }
  })
  test('the mini maps are 8 rows of 10 for the head and for the body', () => {
    for (const m of [_maps.MINI_HEAD_FRONT, _maps.MINI_HEAD_BACK, ...values(_maps.MINI_BODY)]) {
      expect(m.length).toBe(8)
      for (const r of m) expect(r.length).toBe(MW)
    }
  })
})
describe('avatarRows', () => {
  test('every combination of style, top, accessory, view and gait is 26 rows of 14', () => {
    for (const look of everyLook()) for (const view of VIEWS) for (const gait of GAITS) {
      const rows = avatarRows(look, view, gait)
      expect(rows.length).toBe(AH)
      for (const r of rows) expect(r.length).toBe(AW)
    }
  })
  test('the result is cached', () => {
    const l = { style: 'curly', top: 'hoodie', acc: 'beard' } as const
    expect(avatarRows(l, 'front', 'stand')).toBe(avatarRows(l, 'front', 'stand'))
  })
  test('the eyes stay where the blink and the sideways look expect them, whatever the style or accessory', () => {
    for (const look of everyLook()) {
      const rows = avatarRows(look, 'front', 'stand')
      for (const [x, y] of [[4, 6], [9, 6], [4, 7], [9, 7]] as const) if (look.acc !== 'beanie') expect(rows[y]![x]).toBe('E')
    }
  })
  test('the back view has no eyes and no mouth', () => {
    for (const look of everyLook()) expect(avatarRows(look, 'back', 'stand').join('')).not.toMatch(/[Em]/)
  })
  test('the legs and arms differ across the walk, the head and the torso do not', () => {
    const l = { style: 'short', top: 'tee', acc: 'none' } as const
    const [stand, left, right] = [avatarRows(l, 'front', 'stand'), avatarRows(l, 'front', 'stepL'), avatarRows(l, 'front', 'stepR')]
    expect(new Set([stand.join(), left.join(), right.join()]).size).toBe(3)
    for (const rows of [left, right]) expect(rows.slice(0, 15)).toEqual(stand.slice(0, 15))
    expect(GAITS).toEqual(['stand', 'stepL', 'stand', 'stepR'])
  })
  test('accessories: glasses and beard only from the front, headphones and beanie from both sides', () => {
    const at = (acc: (typeof ACCESSORIES)[number], view: View) => avatarRows({ style: 'short', top: 'tee', acc }, view, 'stand').join('')
    expect(at('glasses', 'front')).toContain('K')
    expect(at('glasses', 'back')).toBe(at('none', 'back'))
    expect(at('beard', 'front')).toContain('D')
    expect(at('beard', 'back')).toBe(at('none', 'back'))
    expect(at('headphones', 'back')).toContain('K')
    expect(at('beanie', 'front')).toContain('A')
    expect(at('beanie', 'back')).toContain('A')
    expect(at('none', 'front')).not.toMatch(/[AKD]/)
  })
  test('tops: the hoodie has strings and a pocket, the shirt a collar and buttons, the tee nothing', () => {
    const at = (top: (typeof TOP_STYLES)[number], view: View) => avatarRows({ style: 'short', top, acc: 'none' }, view, 'stand').join('')
    expect(at('hoodie', 'front')).toContain('U')
    expect(at('shirt', 'front')).toContain('W')
    expect(at('tee', 'front')).not.toMatch(/[UW]/)
    expect(at('hoodie', 'back')).not.toBe(at('tee', 'back'))
    expect(at('shirt', 'back')).not.toBe(at('tee', 'back'))
  })
  test('long hair hangs over the shoulders on both sides', () => {
    for (const view of VIEWS) expect(avatarRows({ style: 'long', top: 'tee', acc: 'none' }, view, 'stand').slice(12, 16).join('')).toContain('H')
    expect(avatarRows({ style: 'short', top: 'tee', acc: 'none' }, 'front', 'stand').slice(12).join('')).not.toContain('H')
  })
})

describe('miniRows', () => {
  test('16 rows of 10 in every view and gait, belt of pants on row 11', () => {
    for (const view of VIEWS) for (const gait of GAITS) {
      const rows = miniRows(view, gait)
      expect(rows.length).toBe(MH)
      for (const r of rows) expect(r.length).toBe(MW)
      expect(rows[11]).toBe('.OPPPPPPO.')
    }
  })
  test('the lifted foot is the walk', () => {
    expect(new Set(GAITS.map((g) => miniRows('front', g).join())).size).toBe(3)
  })
})
```

- [ ] **Step 2: Run it, expect failure**

Run: `bun test web/art.spec.ts`
Expected: FAIL, `Cannot find module './art'`.

- [ ] **Step 3: Implement**

`web/art.ts` (new):
```ts
// Avatar pixel art. A grid is 14 wide and 26 tall: the head is rows 0 to 11, the body rows 12 to 25. Every map row is exactly 14 characters.
// Letters: O outline, E eye, H hair, h hair shade, S skin, s skin shade, m mouth, T top, t top shade, P pants, B shoes,
// A accent (beanie, headphone cups), a accent shade, K dark grey, W white, U cream, D beard, L lens. '.' is empty in a head or body map and "keep what is there" in a patch; '_' erases.
import type { Gait } from './anim'
import type { Accessory, HairStyle, Look, TopStyle } from './look'

export const AW = 14
export const AH = 26
export type View = 'front' | 'back'

const HEAD_FRONT: Record<HairStyle, string[]> = {
  short: [
    '....OOOOOO....',
    '...OHHHHHHO...',
    '..OHHHHHHHHO..',
    '.OHHHHHHHHHhO.',
    '.OHHSSSSSSHhO.',
    '.OHSSSSSSSShO.',
    '.OSSESSSSESsO.',
    '.OSSESSSSESsO.',
    '.OSSSSSSSSSsO.',
    '.OsSSSSmmSSsO.',
    '..OsSSSSSSsO..',
    '...OOsSSsOO...',
  ],
  long: [
    '....OOOOOO....',
    '...OHHHHHHO...',
    '..OHHHHHHHHO..',
    '.OHHHHHHHHHhO.',
    '.OHHSSSSSSHhO.',
    '.OHSSSSSSSShO.',
    '.OHSESSSSESHO.',
    '.OHSESSSSESHO.',
    '.OHSSSSSSSSHO.',
    '.OHsSSSmmSsHO.',
    '..OHSSSSSSHO..',
    '...OOSSSSOO...',
  ],
  bun: [
    '.....OOOO.....',
    '....OHHHHO....',
    '...OOHhHHOO...',
    '..OHHHHHHHHO..',
    '.OHHHHHHHHHhO.',
    '.OHHSSSSSSHhO.',
    '.OSSESSSSESsO.',
    '.OSSESSSSESsO.',
    '.OSSSSSSSSSsO.',
    '.OsSSSSmmSSsO.',
    '..OsSSSSSSsO..',
    '...OOsSSsOO...',
  ],
  curly: [
    '...OOOOOOOO...',
    '..OHhHHHHhHO..',
    '.OHHHHhHHHHHO.',
    'OHHhHHHHHHhHHO',
    'OHHHSSSSSSHHHO',
    'OhHHSSSSSSHHhO',
    '.OHSESSSSESHO.',
    '.OHSESSSSESHO.',
    '.OHSSSSSSSSHO.',
    '..OsSSSmmSSsO.',
    '..OsSSSSSSsO..',
    '...OOsSSsOO...',
  ],
  buzz: [
    '....OOOOOO....',
    '...OhhhhhhO...',
    '..OhhhhhhhhO..',
    '.OhhhhhhhhhhO.',
    '.OhSSSSSSSShO.',
    '.OSSSSSSSSSsO.',
    '.OSSESSSSESsO.',
    '.OSSESSSSESsO.',
    '.OSSSSSSSSSsO.',
    '.OsSSSSmmSSsO.',
    '..OsSSSSSSsO..',
    '...OOsSSsOO...',
  ],
  quiff: [
    '.....OOOO.....',
    '...OOHHHHOO...',
    '..OhHHHHHHhO..',
    '.OhhHHHHHHhhO.',
    '.OhSHHHHHHShO.',
    '.OSSSHHHHSSsO.',
    '.OSSESSSSESsO.',
    '.OSSESSSSESsO.',
    '.OSSSSSSSSSsO.',
    '.OsSSSSmmSSsO.',
    '..OsSSSSSSsO..',
    '...OOsSSsOO...',
  ],
}

const HEAD_BACK: Record<HairStyle, string[]> = {
  short: [
    '....OOOOOO....',
    '...OHHHHHHO...',
    '..OHHHHHHHHO..',
    '.OHHHHHHHHHhO.',
    '.OHHHHHHHHHhO.',
    '.OHHHHHHHHHhO.',
    '.OHHHHHHHHHhO.',
    '.OSHHHHHHHHsO.',
    '.OSHHHHHHHHsO.',
    '..OHHHHHHHhO..',
    '..OhHHHHHHhO..',
    '...OOsSSsOO...',
  ],
  long: [
    '....OOOOOO....',
    '...OHHHHHHO...',
    '..OHHHHHHHHO..',
    '.OHHHHHHHHHhO.',
    '.OHHHHHHHHHhO.',
    '.OHHHHHHHHHhO.',
    '.OHHHHHHHHHhO.',
    '.OHHHHHHHHHhO.',
    '.OHHHHHHHHHhO.',
    '.OHHHHHHHHHhO.',
    '..OHHHHHHHhO..',
    '...OOHHHHOO...',
  ],
  bun: [
    '.....OOOO.....',
    '....OHHHHO....',
    '...OOHhHHOO...',
    '..OHHHHHHHHO..',
    '.OHHHHHHHHHhO.',
    '.OHHHHHHHHHhO.',
    '.OHHHHHHHHHhO.',
    '.OSHHHHHHHHsO.',
    '.OSHHHHHHHHsO.',
    '..OHHHHHHHhO..',
    '..OhHHHHHHhO..',
    '...OOsSSsOO...',
  ],
  curly: [
    '...OOOOOOOO...',
    '..OHhHHHHhHO..',
    '.OHHHHhHHHHHO.',
    'OHHhHHHHHHhHHO',
    'OHHHHHHHHHHHHO',
    'OhHHHhHHHHhHhO',
    '.OHHHHHHHHHHO.',
    '.OHHhHHHHhHHO.',
    '.OHHHHHHHHHHO.',
    '..OHHHhHHHHO..',
    '..OhHHHHHHhO..',
    '...OOsSSsOO...',
  ],
  buzz: [
    '....OOOOOO....',
    '...OhhhhhhO...',
    '..OhhhhhhhhO..',
    '.OhhhhhhhhhhO.',
    '.OhhhhhhhhhhO.',
    '.OhhhhhhhhhhO.',
    '.OSSSSSSSSSsO.',
    '.OSSSSSSSSSsO.',
    '.OSSSSSSSSSsO.',
    '..OsSSSSSSsO..',
    '..OsSSSSSSsO..',
    '...OOsSSsOO...',
  ],
  quiff: [
    '.....OOOO.....',
    '...OOHHHHOO...',
    '..OhHHHHHHhO..',
    '.OhhHHHHHHhhO.',
    '.OhhHHHHHHhhO.',
    '.OShHHHHHHhsO.',
    '.OSSHHHHHHSsO.',
    '.OSSSHHHHSSsO.',
    '.OSSSSSSSSSsO.',
    '..OsSSSSSSsO..',
    '..OsSSSSSSsO..',
    '...OOsSSsOO...',
  ],
}

// Rows 12 to 25. Walking alternates the legs and the arms: the lifted foot is one row up, the arm swinging forward is shorter, the one swinging back is longer.
const BODY: Record<Gait, string[]> = {
  stand: [
    '..OTTTSSTTTO..',
    '.OTTTTTTTTTtO.',
    '.OTTTTTTTTTtO.',
    'OSOTTTTTTTtOSO',
    'OSOTTTTTTTtOSO',
    'OsOTTTTTTTtOsO',
    '.OOPPPPPPPPOO.',
    '..OPPPPPPPPO..',
    '..OPPPPOPPPO..',
    '..OPPPO.OPPO..',
    '..OPPPO.OPPO..',
    '..OBBBO.OBBO..',
    '.OBBBBO.OBBBO.',
    '.OOOOOO.OOOOO.',
  ],
  stepL: [
    '..OTTTSSTTTO..',
    '.OTTTTTTTTTtO.',
    '.OTTTTTTTTTtO.',
    'OSOTTTTTTTtOSO',
    'OSOTTTTTTTtOSO',
    'OsOTTTTTTTtOO.',
    'OSOPPPPPPPPO..',
    '.OOPPPPPPPPO..',
    '..OPPPPOPPPO..',
    '..OPPPO.OPPO..',
    '..OBBBO.OPPO..',
    '.OBBBBO.OBBO..',
    '.OOOOOO.OBBBO.',
    '........OOOOO.',
  ],
  stepR: [
    '..OTTTSSTTTO..',
    '.OTTTTTTTTTtO.',
    '.OTTTTTTTTTtO.',
    'OSOTTTTTTTtOSO',
    'OSOTTTTTTTtOSO',
    '.OOTTTTTTTtOsO',
    '..OPPPPPPPPOSO',
    '..OPPPPPPPPOO.',
    '..OPPPPOPPPO..',
    '..OPPPO.OPPO..',
    '..OPPPO.OBBO..',
    '..OBBBO.OBBBO.',
    '.OBBBBO.OOOOO.',
    '.OOOOOO.......',
  ],
}

// Patches: rows applied from the top of the grid (or from row 12 for tops), '.' keeps, '_' erases.
const TOP_FRONT: Record<TopStyle, string[]> = {
  tee: [],
  hoodie: [
    '..OTTOSSOTTO..',
    '.....U..U.....',
    '.....U..U.....',
    '.....U..U.....',
    '....tttttt....',
    '....t....t....',
  ],
  shirt: [
    '..OTTWSSWTTO..',
    '.....WSSW.....',
    '......tW......',
    '......t.......',
    '......tW......',
    '......t.......',
  ],
}
const TOP_BACK: Record<TopStyle, string[]> = {
  tee: [],
  hoodie: [
    '..OttttttttO..',
    '...tttttttt...',
    '.....tttt.....',
  ],
  shirt: [
    '..............',
    '...tttttttt...',
  ],
}

// Hair that hangs over the shoulders (long), drawn after the top.
const HAIR_EXTRA_FRONT: Partial<Record<HairStyle, string[]>> = {
  long: ['..OHTTSSTTHO..', '.OHHTTTTTTHHO.', '.OHHTTTTTTHHO.'],
}
const HAIR_EXTRA_BACK: Partial<Record<HairStyle, string[]>> = {
  long: ['..OTTHHHHTTO..', '.OTTHHHHHHTtO.', '.OTTHHHHHHTtO.', 'OSOTHHHHHHtOSO', 'OSOTTHHHHTtOSO'],
}

const ACC_FRONT: Record<Accessory, string[]> = {
  none: [],
  glasses: ['..............', '..............', '..............', '..............', '..............', '...KKK..KKK...', '...K.KKKK.K...', '...K.K..K.K...', '...KKK..KKK...'],
  headphones: ['..............', '...KKKKKKKK...', '..K........K..', '.K..........K.', 'KK..........KK', 'KA..........AK', 'KA..........AK', 'KA..........AK', 'KK..........KK'],
  beanie: ['____OOOOOO____', '___OAAAAAAO___', '__OAAAAAAAAO__', '_OaAaAaAaAaAO_', '_OAaAaAaAaAaO_'],
  beard: ['..............', '..............', '..............', '..............', '..............', '..............', '..............', '..............', '..DD......DD..', '..DDD....DDD..', '...DDDDDDDD...', '.....DDDD.....', '.....OOOO.....'],
}
const ACC_BACK: Record<Accessory, string[]> = { ...ACC_FRONT, glasses: [], beard: [] }

const MINI_HEAD_FRONT = ['..OOOOOO..', '.OHHHHHHO.', 'OHHHHHHHhO', 'OHSSSSSShO', 'OSESSSSESO', 'OSSSSSSSsO', '.OsSmmSsO.', '..OOSSOO..']
const MINI_HEAD_BACK = ['..OOOOOO..', '.OHHHHHHO.', 'OHHHHHHHhO', 'OHHHHHHHhO', 'OHHHHHHHhO', 'OHHHHHHHhO', '.OHHHHhhO.', '..OOSSOO..']
const MINI_BODY: Record<Gait, string[]> = {
  stand: ['.OTTTTTTO.', 'OSTTTTTtSO', 'OSTTTTTtSO', '.OPPPPPPO.', '.OPPOOPPO.', '.OPO..OPO.', '.OBO..OBO.', '.OOO..OOO.'],
  stepL: ['.OTTTTTTO.', 'OSTTTTTtSO', 'OSTTTTTtSO', '.OPPPPPPO.', '.OPPOOPPO.', '.OBO..OPO.', '.OOO..OBO.', '......OOO.'],
  stepR: ['.OTTTTTTO.', 'OSTTTTTtSO', 'OSTTTTTtSO', '.OPPPPPPO.', '.OPPOOPPO.', '.OPO..OBO.', '.OBO..OOO.', '.OOO......'],
}
export const MW = 10
export const MH = 16

function apply(grid: string[][], y0: number, rows: readonly string[]): void {
  rows.forEach((r, dy) => {
    const row = grid[y0 + dy]
    if (!row) return
    for (let x = 0; x < r.length; x++) {
      const c = r[x] as string
      if (c === '_') row[x] = '.'
      else if (c !== '.') row[x] = c
    }
  })
}

const cache = new Map<string, string[]>()
const grid = (rows: readonly string[]): string[][] => rows.map((r) => [...r])

// The 26 rows of an avatar: head, body for the gait, then the top, the hanging hair and the accessory on top of each other.
export function avatarRows(look: Pick<Look, 'style' | 'top' | 'acc'>, view: View, gait: Gait): string[] {
  const id = `${look.style}|${look.top}|${look.acc}|${view}|${gait}`
  let rows = cache.get(id)
  if (!rows) {
    const front = view === 'front'
    const g = grid([...(front ? HEAD_FRONT : HEAD_BACK)[look.style], ...BODY[gait]])
    apply(g, 12, (front ? TOP_FRONT : TOP_BACK)[look.top])
    apply(g, 12, ((front ? HAIR_EXTRA_FRONT : HAIR_EXTRA_BACK)[look.style]) ?? [])
    apply(g, 0, (front ? ACC_FRONT : ACC_BACK)[look.acc])
    rows = g.map((r) => r.join(''))
    cache.set(id, rows)
  }
  return rows
}

export function miniRows(view: View, gait: Gait): string[] {
  const id = `mini|${view}|${gait}`
  let rows = cache.get(id)
  if (!rows) {
    rows = [...(view === 'front' ? MINI_HEAD_FRONT : MINI_HEAD_BACK), ...MINI_BODY[gait]]
    cache.set(id, rows)
  }
  return rows
}

export const _maps = { HEAD_FRONT, HEAD_BACK, BODY, TOP_FRONT, TOP_BACK, HAIR_EXTRA_FRONT, HAIR_EXTRA_BACK, ACC_FRONT, ACC_BACK, MINI_HEAD_FRONT, MINI_HEAD_BACK, MINI_BODY }
```

- [ ] **Step 4: Run it, expect pass**

Run: `bun test web/art.spec.ts`
Expected: `0 fail`.

- [ ] **Step 5: Render the contact sheets and look at them**

Run:
```bash
OS_WEB=~/ghq/github.com/hokanosekai/openspace/web/ OS_OUT=<scratchpad>/v3-render/out/ bun <scratchpad>/v3-render/r-art.ts
```
Open each PNG with the Read tool and check, one list per sheet:
- `art-hair.png`: six distinct hair styles (short, long, bun, curly, buzz, quiff) on rows 1 and 3 (front) and rows 2 and 4 (back); faces have two eyes and a mouth on the front rows, no face on the back rows; long hair falls over the shoulders on both views; no stray pixel outside the outline.
- `art-acc-front.png` and `art-acc-back.png`: rows are tee, hoodie, shirt; columns none, glasses, headphones, beanie, beard. Glasses and beard show on the front only; headphones and beanie show on both views; the beanie clips the hair under it (curly and bun do not leak out); the hoodie has strings and a pocket, the shirt a collar and buttons.
- `art-walk.png`: four frames per row, the lifted foot alternates left and right in frames 2 and 4, frames 1 and 3 are identical, the arms swing opposite to the feet; rows 1 to 4 are avatars (front, front, back, back), rows 5 and 6 the subagent mini, front then back.

If anything is off (a leaking pixel, a missing outline, a head that does not match the shoulders), fix the map, rerun `bun test web/art.spec.ts` and render again. Do not commit before the sheets look right.

- [ ] **Step 6: Gates and commit**

```bash
bun test daemon shared web && bunx tsc --noEmit -p . && bun build web/main.ts --outdir <scratchpad>/v3-build --target browser
claude plugin test . && claude plugin validate .
```
Expected: `0 fail` everywhere, tsc prints nothing, the bundle builds, validation passes.

```bash
cd ~/ghq/github.com/hokanosekai/openspace
git add web/art.ts web/art.spec.ts
git commit -m "feat(openspace): avatar pixel art for hair, accessories, tops, walk frames and back views"
```

---

## Batch 3: light, shadows, sky

The day cycle is `night 21 to 6`, `dawn 6 to 8`, `day 8 to 18`, `dusk 18 to 21`. Around each boundary the light blends over a window of plus and minus 15 minutes, quantised to 6 steps, so the sky and the room re-bake 6 times per boundary at most.

The tint trick: the room is tinted by a frame-wide multiply (`light.mul`). Window and sky pixels baked into the room are divided by that multiply first (`lit(c, mul)`), so they still glow after the multiply.

### Task 9: `Painter.dim` and `Painter.rect` (`web/sprites.ts`)

`dim` darkens what is already painted (shadows must not paint over empty space); `rect` fills a block (sky rows).

**Files:**
- Modify: `web/sprites.ts`
- Create: `web/painter.spec.ts`

- [ ] **Step 1: Write the failing test**

`web/painter.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { Painter } from './sprites'

const px = (p: Painter, x: number, y: number) => [...p.data.slice((y * p.w + x) * 4, (y * p.w + x) * 4 + 4)]

describe('Painter dim and rect', () => {
  test('dim darkens a painted pixel and leaves an empty one empty', () => {
    const p = new Painter(4, 4)
    p.px(1, 1, '#c8a064')
    p.dim(1, 1, 0.5)
    expect(px(p, 1, 1)).toEqual([100, 80, 50, 255])
    p.dim(2, 2, 0.5)
    expect(px(p, 2, 2)).toEqual([0, 0, 0, 0])
  })
  test('dim ignores points outside the buffer', () => {
    const p = new Painter(2, 2)
    p.dim(-1, 0, 0.5)
    p.dim(2, 1, 0.5)
    p.dim(0, 9, 0.5)
    expect([...p.data].every((v) => v === 0)).toBe(true)
  })
  test('rect fills exactly w by h pixels', () => {
    const p = new Painter(6, 6)
    p.rect(1, 2, 3, 2, '#ff0000')
    let n = 0
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) if (px(p, x, y)[3] === 255) n++
    expect(n).toBe(6)
    expect(px(p, 1, 2)).toEqual([255, 0, 0, 255])
    expect(px(p, 3, 3)).toEqual([255, 0, 0, 255])
    expect(px(p, 4, 2)[3]).toBe(0)
  })
})
```

- [ ] **Step 2: Run it, expect failure**

Run: `bun test web/painter.spec.ts`
Expected: FAIL, `p.dim is not a function`.

- [ ] **Step 3: Implement**

`web/sprites.ts`:
```diff
--- a/web/sprites.ts
+++ b/web/sprites.ts
@@ -54,6 +54,23 @@
     d[i + 3] = Math.max(d[i + 3], Math.round(255 * a))
   }
 
+  // Darkens what is already painted (the shadows): nothing where nothing is painted.
+  dim(x: number, y: number, k: number): void {
+    x = Math.round(x)
+    y = Math.round(y)
+    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
+    const i = (y * this.w + x) * 4
+    const d = this.data
+    if (d[i + 3] === 0) return
+    d[i] = (d[i] as number) * k
+    d[i + 1] = (d[i + 1] as number) * k
+    d[i + 2] = (d[i + 2] as number) * k
+  }
+
+  rect(x0: number, y0: number, w: number, h: number, c: string): void {
+    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) this.px(x, y, c)
+  }
+
   line(x0: number, y0: number, x1: number, y1: number, c: string): void {
     x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1)
     const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1
```

- [ ] **Step 4: Run, expect pass**

Run: `bun test web`
Expected: `0 fail`.

### Task 10: Day cycle and clock (`web/daycycle.ts`, `web/clock.ts`)

**Files:**
- Create: `web/daycycle.ts`, `web/daycycle.spec.ts`, `web/clock.ts`, `web/clock.spec.ts`

- [ ] **Step 1: Write the failing tests**

`web/daycycle.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { blendAt, DAY_LIGHT, HALF_WINDOW, lightAt, lightKey, lit, moonT, phaseNow, phaseOfMinute, sunT } from './daycycle'

const hm = (h: number, m = 0) => h * 60 + m

describe('phases', () => {
  test('night 21:00 to 6:00, dawn 6 to 8, day 8 to 18, dusk 18 to 21', () => {
    expect([0, hm(3), hm(5, 59), hm(6), hm(7, 59), hm(8), hm(13), hm(17, 59), hm(18), hm(20, 59), hm(21), hm(23, 59)].map(phaseOfMinute)).toEqual(
      ['night', 'night', 'night', 'dawn', 'dawn', 'day', 'day', 'day', 'dusk', 'dusk', 'night', 'night'],
    )
  })
  test('away from a boundary the blend is a single phase', () => {
    for (const [m, p] of [[hm(3), 'night'], [hm(7), 'dawn'], [hm(13), 'day'], [hm(19, 30), 'dusk'], [hm(23), 'night']] as const) expect(blendAt(m)).toEqual({ a: p, b: p, k: 0 })
  })
  test('each boundary blends over 30 minutes, centred on it', () => {
    expect(HALF_WINDOW * 2).toBe(30)
    expect(blendAt(hm(5, 45))).toEqual({ a: 'night', b: 'dawn', k: 0 })
    expect(blendAt(hm(6))).toEqual({ a: 'night', b: 'dawn', k: 0.5 })
    expect(blendAt(hm(6, 14)).k).toBeCloseTo(29 / 30)
    expect(blendAt(hm(6, 15))).toEqual({ a: 'dawn', b: 'dawn', k: 0 })
    expect(blendAt(hm(8))).toEqual({ a: 'dawn', b: 'day', k: 0.5 })
    expect(blendAt(hm(18))).toEqual({ a: 'day', b: 'dusk', k: 0.5 })
    expect(blendAt(hm(21, 10))).toMatchObject({ a: 'dusk', b: 'night' })
    expect(blendAt(hm(21, 10)).k).toBeCloseTo(25 / 30)
  })
  test('the HUD shows the phase the blend is closer to; minutes wrap around midnight', () => {
    expect([hm(5, 50), hm(6, 5), hm(21, 20), hm(12)].map(phaseNow)).toEqual(['night', 'dawn', 'night', 'day'])
    expect(blendAt(hm(3) + 1440)).toEqual(blendAt(hm(3)))
    expect(blendAt(-1)).toEqual(blendAt(1439))
  })
})

describe('light', () => {
  test('the four phases have their own sky, tint and night factor', () => {
    const l = [hm(3), hm(7), hm(13), hm(19, 30)].map(lightAt)
    expect(l.map((x) => x.night)).toEqual([1, 0.25, 0, 0.4])
    expect(new Set(l.map((x) => x.top)).size).toBe(4)
    expect(lightAt(hm(13)).mul).toEqual([1, 1, 1])
    expect(lightAt(hm(3)).mul[2]).toBeGreaterThan(lightAt(hm(3)).mul[0])
    expect(lightAt(hm(19, 30)).mul[2]).toBeLessThan(lightAt(hm(19, 30)).mul[0])
    expect(DAY_LIGHT).toEqual(lightAt(hm(12)))
  })
  test('a blend is halfway between its two phases at the boundary', () => {
    const mid = lightAt(hm(8))
    expect(mid.night).toBeCloseTo(0.125)
    expect(mid.mul[1]).toBeCloseTo(0.965)
  })
  test('the key changes with the step of a blend, never within one', () => {
    expect(lightKey(hm(13))).toBe(lightKey(hm(14)))
    expect(lightKey(hm(13))).not.toBe(lightKey(hm(3)))
    const keys = new Set<number>()
    for (let m = hm(5, 45); m < hm(6, 15); m++) keys.add(lightKey(m))
    expect(keys.size).toBe(7)
    expect(lightKey(hm(6, 14))).not.toBe(lightKey(hm(6, 16)))
  })
  test('sun and moon arcs: the sun from 6:00 to 18:00, the moon from 18:00 to 6:00', () => {
    expect([hm(5), hm(6), hm(12), hm(18), hm(19)].map(sunT)).toEqual([null, 0, 0.5, 1, null])
    expect([hm(12), hm(18), hm(0), hm(5, 59), hm(6, 1)].map(moonT)).toEqual([null, 0, 0.5, 0.9986111111111111, null])
  })
  test('lit() divides by the tint and clamps, so a baked pixel survives the tint', () => {
    expect(lit('#102030', [0.5, 0.5, 0.5])).toBe('#204060')
    expect(lit('#ffffff', [0.5, 0.5, 0.5])).toBe('#ffffff')
    expect(lit('#336699', [1, 1, 1])).toBe('#336699')
  })
})
```

`web/clock.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { handAngles, minutesOf, parseTimeParam } from './clock'

describe('clock', () => {
  test('?time=HH:MM gives minutes since midnight, anything else is ignored', () => {
    expect(parseTimeParam('19:30')).toBe(1170)
    expect(parseTimeParam('7:05')).toBe(425)
    expect(parseTimeParam('00:00')).toBe(0)
    for (const bad of [null, '', '24:00', '12:60', '1930', '12:5', 'ab:cd', '12:00:00', '-1:00']) expect(parseTimeParam(bad)).toBeNull()
  })
  test('minutes of a date are local', () => expect(minutesOf(new Date(2026, 11, 20, 7, 45))).toBe(465))
  test('hands: at 3:00 the hour hand is a quarter turn, the minute hand at twelve; at 6:30 the hour hand is half a division past the six', () => {
    expect(handAngles(180)).toEqual({ hour: Math.PI / 2, minute: 0 })
    const h = handAngles(6 * 60 + 30)
    expect(h.minute).toBeCloseTo(Math.PI)
    expect(h.hour).toBeCloseTo((6.5 / 12) * Math.PI * 2)
    expect(handAngles(15 * 60).hour).toBeCloseTo(Math.PI / 2)
  })
})
```

- [ ] **Step 2: Run them, expect failure**

Run: `bun test web/daycycle.spec.ts web/clock.spec.ts`
Expected: FAIL, `Cannot find module './daycycle'` and `'./clock'`.

- [ ] **Step 3: Implement**

`web/daycycle.ts` (new):
```ts
// The day, from the browser's local time. Pure: minutes since midnight in, a phase blend and the colours that go with it out.
export type Phase = 'night' | 'dawn' | 'day' | 'dusk'
export type Blend = { a: Phase; b: Phase; k: number } // k 0 is all a, 1 is all b

export const HALF_WINDOW = 15 // minutes either side of a boundary: the blend lasts 30 minutes
const BOUNDS: { at: number; from: Phase; to: Phase }[] = [
  { at: 6 * 60, from: 'night', to: 'dawn' },
  { at: 8 * 60, from: 'dawn', to: 'day' },
  { at: 18 * 60, from: 'day', to: 'dusk' },
  { at: 21 * 60, from: 'dusk', to: 'night' },
]

export function phaseOfMinute(m: number): Phase {
  if (m >= 21 * 60 || m < 6 * 60) return 'night'
  if (m < 8 * 60) return 'dawn'
  if (m < 18 * 60) return 'day'
  return 'dusk'
}

export function blendAt(minutes: number): Blend {
  const m = ((minutes % 1440) + 1440) % 1440
  for (const b of BOUNDS) if (m >= b.at - HALF_WINDOW && m < b.at + HALF_WINDOW) return { a: b.from, b: b.to, k: (m - (b.at - HALF_WINDOW)) / (2 * HALF_WINDOW) }
  const p = phaseOfMinute(m)
  return { a: p, b: p, k: 0 }
}

// The phase the HUD shows: the one the blend is closer to.
export const phaseNow = (minutes: number): Phase => {
  const { a, b, k } = blendAt(minutes)
  return k < 0.5 ? a : b
}

export type Light = {
  top: string // sky colour at the top and at the horizon
  bottom: string
  mul: readonly [number, number, number] // the room tint: every pixel of the frame is multiplied by it
  night: number // 0 by day, 1 at night: stars, lamps and screens glow from about 0.35
  minutes: number
}

const IDX: Record<Phase, number> = { night: 0, dawn: 1, day: 2, dusk: 3 }
const STEPS = 6 // the blend is rebuilt in 6 steps, not every frame
// Changes only when the picture has to change: a new phase or the next step of a blend.
export const lightKey = (minutes: number): number => {
  const { a, b, k } = blendAt(minutes)
  return IDX[a] * 100 + IDX[b] * 10 + Math.round(k * STEPS)
}

const PAL: Record<Phase, { top: string; bottom: string; mul: [number, number, number]; night: number }> = {
  night: { top: '#0b1030', bottom: '#26356b', mul: [0.5, 0.56, 0.82], night: 1 },
  dawn: { top: '#7a86d8', bottom: '#ffb98a', mul: [1, 0.93, 0.88], night: 0.25 },
  day: { top: '#6cc4f2', bottom: '#bfe9ff', mul: [1, 1, 1], night: 0 },
  dusk: { top: '#5a4a9c', bottom: '#ff8a5c', mul: [1, 0.82, 0.7], night: 0.4 },
}

const hexv = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
export const mixHex = (x: string, y: string, k: number): string => {
  const c = (i: number) => Math.round(hexv(x, i) + (hexv(y, i) - hexv(x, i)) * k).toString(16).padStart(2, '0')
  return `#${c(0)}${c(1)}${c(2)}`
}

// The light of a minute, the blend rounded to its step so that the same key always gives the same picture.
export function lightAt(minutes: number): Light {
  const { a, b, k: raw } = blendAt(minutes)
  const k = Math.round(raw * STEPS) / STEPS
  const A = PAL[a], B = PAL[b]
  const lerp = (x: number, y: number) => x + (y - x) * k
  return {
    top: mixHex(A.top, B.top, k), bottom: mixHex(A.bottom, B.bottom, k),
    mul: [lerp(A.mul[0], B.mul[0]), lerp(A.mul[1], B.mul[1]), lerp(A.mul[2], B.mul[2])],
    night: lerp(A.night, B.night), minutes: ((minutes % 1440) + 1440) % 1440,
  }
}

export const DAY_LIGHT: Light = lightAt(12 * 60)

// Where the sun or the moon is along its arc: 0 rises, 1 sets, null while it is below the horizon.
export const sunT = (minutes: number): number | null => {
  const m = ((minutes % 1440) + 1440) % 1440
  return m >= 6 * 60 && m <= 18 * 60 ? (m - 6 * 60) / (12 * 60) : null
}
export const moonT = (minutes: number): number | null => {
  const m = ((minutes % 1440) + 1440) % 1440
  const n = m >= 18 * 60 ? m - 18 * 60 : m + 6 * 60
  return n <= 12 * 60 ? n / (12 * 60) : null
}

// Colour divided by the room tint, so that a pixel baked into the room background comes out as the colour itself once the frame is tinted (sky in the windows glows).
export function lit(c: string, mul: readonly [number, number, number]): string {
  const f = (i: number) => Math.min(255, Math.round(hexv(c, i) / (mul[i] as number))).toString(16).padStart(2, '0')
  return `#${f(0)}${f(1)}${f(2)}`
}
```

`web/clock.ts` (new):
```ts
// The page's idea of "now": the browser's local time, or a fixed time from ?time=HH:MM (page only, the daemon never sees it).
export function parseTimeParam(v: string | null): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v ?? '')
  if (!m) return null
  const h = Number(m[1]), min = Number(m[2])
  return h < 24 && min < 60 ? h * 60 + min : null
}

export const minutesOf = (d: Date): number => d.getHours() * 60 + d.getMinutes()

// Hand angles in radians, 0 at twelve o'clock, clockwise.
export function handAngles(minutes: number): { hour: number; minute: number } {
  const m = ((minutes % 1440) + 1440) % 1440
  return { hour: ((m % 720) / 720) * Math.PI * 2, minute: ((m % 60) / 60) * Math.PI * 2 }
}
```

- [ ] **Step 4: Run them, expect pass**

Run: `bun test web/daycycle.spec.ts web/clock.spec.ts`
Expected: `0 fail`.

### Task 11: Tint, glow and furniture shadows (`web/light.ts`, `web/shadows.ts`)

Footprints (grid units): desks 2 by 0.95 at each desk, the bookshelf `(0.05, 0.1, 0.55, 1.8)`, the coffee machine `(14.1, 0.15, 1.2, 0.7)`, plants at `(12.2, 0.3)`, `(4.2, 0.25)`, `(0.25, 12.2)` (0.6 by 0.6). The mask is the floor part of each footprint pushed along the light by `rx = (w + d) * 5.5 + 2` pixels with `ry = rx / 2`; strength 255 inside, 128 on the rim. `SHADE = 0.78`.

**Files:**
- Create: `web/light.ts`, `web/light.spec.ts`, `web/shadows.ts`, `web/shadows.spec.ts`

- [ ] **Step 1: Write the failing tests**

`web/light.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { glow, tint } from './light'
import { Painter } from './sprites'

const filled = () => {
  const p = new Painter(6, 6)
  p.rect(0, 0, 3, 6, '#c8c8c8')
  return p
}
describe('light', () => {
  test('tint multiplies painted pixels and leaves empty ones', () => {
    const p = filled()
    tint(p, [0.5, 0.25, 1])
    expect([...p.data.slice(0, 4)]).toEqual([100, 50, 200, 255])
    expect([...p.data.slice(4 * 5, 4 * 5 + 4)]).toEqual([0, 0, 0, 0])
  })
  test('full daylight is a no-op', () => {
    const p = filled()
    const before = p.data.slice()
    tint(p, [1, 1, 1])
    expect(p.data).toEqual(before)
  })
  test('a glow blends a colour in, stronger in the core than on the rim, and restores the alpha', () => {
    const p = new Painter(20, 20)
    p.rect(0, 0, 20, 20, '#000000')
    p.alpha = 0.7
    glow(p, 10, 10, 6, 6, '#ffffff', 0.5)
    expect(p.alpha).toBe(0.7)
    const at = (x: number, y: number) => p.data[(y * 20 + x) * 4] as number
    expect(at(10, 10)).toBeGreaterThan(at(15, 10))
    expect(at(15, 10)).toBeGreaterThan(0)
    expect(at(0, 0)).toBe(0)
  })
})
```

`web/shadows.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { CANVAS_H, CANVAS_W, DESKS } from './layout'
import { at, Painter } from './sprites'
import { applyMask, avatarShadow, buildMask, FOOTPRINTS, FULL, onFloor, SHADE } from './shadows'

const solid = () => {
  const p = new Painter(CANVAS_W, CANVAS_H)
  for (let i = 0; i < p.data.length; i += 4) { p.data[i] = 200; p.data[i + 1] = 200; p.data[i + 2] = 200; p.data[i + 3] = 255 }
  return p
}
const px = (p: Painter, x: number, y: number) => p.data[(Math.round(y) * p.w + Math.round(x)) * 4] as number

describe('floor', () => {
  test('the floor is the room diamond', () => {
    expect(onFloor(...at(8, 6))).toBe(true)
    expect(onFloor(...at(0.5, 0.5))).toBe(true)
    expect(onFloor(...at(-1, 3))).toBe(false)
    expect(onFloor(2, 2)).toBe(false)
  })
})

describe('furniture mask', () => {
  const m = buildMask()
  test('one footprint per desk plus the shelf, the machine and three plants', () => expect(FOOTPRINTS.length).toBe(DESKS.length + 5))
  test('indexes are unique and sorted, coverage is full or rim, everything is on the floor', () => {
    expect(m.idx.length).toBe(m.val.length)
    expect(m.idx.length).toBeGreaterThan(3000)
    for (let j = 1; j < m.idx.length; j++) expect(m.idx[j]!).toBeGreaterThan(m.idx[j - 1]!)
    for (let j = 0; j < m.idx.length; j += 17) {
      expect([FULL, 128]).toContain(m.val[j]!)
      expect(onFloor(m.idx[j]! % CANVAS_W, Math.floor(m.idx[j]! / CANVAS_W))).toBe(true)
    }
  })
  test('applied, it darkens the floor under a desk and leaves the aisle alone', () => {
    const p = solid()
    applyMask(p, m)
    const d = DESKS[0]!
    const under = at(d.gx + 1.2, d.gy + 0.7)
    expect(px(p, ...under)).toBeLessThan(200)
    expect(px(p, ...under)).toBeGreaterThanOrEqual(Math.floor(200 * SHADE))
    expect(px(p, ...at(8, 6.5))).toBe(200)
  })
  test('where nothing is painted it paints nothing', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    applyMask(p, m)
    expect(p.data.every((v) => v === 0)).toBe(true)
  })
})

describe('avatar shadow', () => {
  test('an ellipse under the feet, on the floor only', () => {
    const p = solid()
    const [x, y] = at(8, 6)
    avatarShadow(p, x, y, 6, 2)
    expect(px(p, x, y)).toBe(Math.floor(200 * SHADE))
    expect(px(p, x + 4, y)).toBeLessThan(200)
    expect(px(p, x + 12, y)).toBe(200)
    expect(px(p, x, y + 6)).toBe(200)
    const q = solid()
    avatarShadow(q, 4, 4, 6, 2) // off the floor
    expect(q.data.every((v, i) => v === (i % 4 === 3 ? 255 : 200))).toBe(true)
  })
})
```

- [ ] **Step 2: Run them, expect failure**

Run: `bun test web/light.spec.ts web/shadows.spec.ts`
Expected: FAIL, `Cannot find module './light'` and `'./shadows'`.

- [ ] **Step 3: Implement**

`web/light.ts` (new):
```ts
// Frame-wide light: the room tint of the day cycle, and the small glows of the night (monitors, lamps).
import type { Painter } from './sprites'

// Multiplies every painted pixel. Skipped at full daylight.
export function tint(p: Painter, mul: readonly [number, number, number]): void {
  const [r, g, b] = mul
  if (r === 1 && g === 1 && b === 1) return
  const d = p.data
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue
    d[i] = (d[i] as number) * r
    d[i + 1] = (d[i + 1] as number) * g
    d[i + 2] = (d[i + 2] as number) * b
  }
}

// A soft ellipse of light: the colour blended in at alpha a in the core, half of it on the rim.
export function glow(p: Painter, cx: number, cy: number, rx: number, ry: number, color: string, a: number): void {
  const old = p.alpha
  for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
    for (let dx = -Math.ceil(rx); dx <= Math.ceil(rx); dx++) {
      const n = (dx / rx) ** 2 + (dy / ry) ** 2
      if (n > 1) continue
      p.alpha = n < 0.45 ? a : a / 2
      p.px(Math.round(cx) + dx, Math.round(cy) + dy, color)
    }
  }
  p.alpha = old
}
```

`web/shadows.ts` (new):
```ts
// Drop shadows: an ellipse of darkened floor under every avatar, desk, plant, bookshelf and machine. The furniture's are baked into a mask once (they never move) and
// applied each frame after the rugs, so a rug does not cover them; an avatar's follows it.
import { toGrid, toScreen } from './iso'
import { CANVAS_H, CANVAS_W, DESKS, ORIGIN, RD, RW } from './layout'
import type { Painter } from './sprites'

type Foot = { gx: number; gy: number; w: number; d: number }
// Floor footprints, the same places as desk() and DECOR in sprites.ts. The whiteboard, the door and the windows hang on walls: no shadow.
export const FOOTPRINTS: Foot[] = [
  ...DESKS.map((d) => ({ gx: d.gx, gy: d.gy, w: 2, d: 0.95 })),
  { gx: 0.05, gy: 0.1, w: 0.55, d: 1.8 }, // bookshelf
  { gx: 14.1, gy: 0.15, w: 1.2, d: 0.7 }, // coffee machine
  { gx: 12.2, gy: 0.3, w: 0.6, d: 0.6 }, // plants
  { gx: 4.2, gy: 0.25, w: 0.6, d: 0.6 },
  { gx: 0.25, gy: 12.2, w: 0.6, d: 0.6 },
]

export function onFloor(x: number, y: number): boolean {
  const g = toGrid(x, y, ORIGIN)
  return g.gx >= 0 && g.gx < RW && g.gy >= 0 && g.gy < RD
}

export type Mask = { idx: Int32Array; val: Uint8Array } // pixel indexes and coverage: 255 inside, 128 on the rim
export const FULL = 255
export const RIM = 128

export function buildMask(w = CANVAS_W, h = CANVAS_H): Mask {
  const cover = new Map<number, number>()
  for (const f of FOOTPRINTS) {
    // the light comes from the back left: the shadow slips a little towards the viewer
    const c = toScreen(f.gx + f.w / 2 + 0.2, f.gy + f.d / 2 + 0.2, 0, ORIGIN)
    const rx = (f.w + f.d) * 5.5 + 2
    const ry = rx / 2
    for (let y = Math.floor(c.y - ry); y <= Math.ceil(c.y + ry); y++) {
      for (let x = Math.floor(c.x - rx); x <= Math.ceil(c.x + rx); x++) {
        if (x < 0 || y < 0 || x >= w || y >= h || !onFloor(x, y)) continue
        const n = ((x - c.x) / rx) ** 2 + ((y - c.y) / ry) ** 2
        if (n > 1) continue
        const i = y * w + x
        cover.set(i, Math.max(cover.get(i) ?? 0, n < 0.45 ? FULL : RIM))
      }
    }
  }
  const idx = Int32Array.from([...cover.keys()].sort((a, b) => a - b))
  return { idx, val: Uint8Array.from(idx, (i) => cover.get(i) as number) }
}

export const SHADE = 0.78 // what is left of the floor's brightness under a full shadow

export function applyMask(p: Painter, m: Mask, shade = SHADE): void {
  const d = p.data
  const rim = 1 - (1 - shade) / 2
  for (let j = 0; j < m.idx.length; j++) {
    const i = (m.idx[j] as number) * 4
    if (d[i + 3] === 0) continue
    const k = m.val[j] === FULL ? shade : rim
    d[i] = (d[i] as number) * k
    d[i + 1] = (d[i + 1] as number) * k
    d[i + 2] = (d[i + 2] as number) * k
  }
}

// A moving shadow, centred on the feet: an ellipse, darker in its core, kept on the floor.
export function avatarShadow(p: Painter, x: number, y: number, rx: number, ry: number, shade = SHADE): void {
  const rim = 1 - (1 - shade) / 2
  for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
    for (let dx = -Math.ceil(rx); dx <= Math.ceil(rx); dx++) {
      const n = (dx / rx) ** 2 + (dy / ry) ** 2
      if (n > 1) continue
      const px = Math.round(x) + dx, py = Math.round(y) + dy
      if (onFloor(px, py)) p.dim(px, py, n < 0.45 ? shade : rim)
    }
  }
}
```

- [ ] **Step 4: Run them, expect pass**

Run: `bun test web/light.spec.ts web/shadows.spec.ts`
Expected: `0 fail`.

### Task 12: The sky (`web/sky.ts`) and its render check

Layers, back to front: a gradient from `light.top` to `light.bottom` (one `rect` per row), stars when `night > 0.3`, the sun on its arc between 6 and 18 or the moon between 18 and 6, clouds when `night < 0.6`, two skyline layers with lit windows (`#ffd76a`) at night and a few antennas.

**Files:**
- Create: `web/sky.ts`, `web/sky.spec.ts`
- Create (scratch): `r-sky.ts`

- [ ] **Step 1: Write the failing test**

`web/sky.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { lightAt } from './daycycle'
import { drawSky } from './sky'
import { Painter } from './sprites'

const sky = (h: number, m = 0) => {
  const p = new Painter(320, 180)
  drawSky(p, lightAt(h * 60 + m))
  return p
}
const count = (p: Painter, rgb: [number, number, number]) => {
  let n = 0
  for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === rgb[0] && p.data[i + 1] === rgb[1] && p.data[i + 2] === rgb[2]) n++
  return n
}
const LAMP: [number, number, number] = [0xff, 0xd7, 0x6a]

describe('sky', () => {
  test('every pixel is painted, and the same light draws the same sky', () => {
    const a = sky(13)
    expect(a.data.filter((_, i) => i % 4 === 3).every((v) => v === 255)).toBe(true)
    expect(sky(13).data).toEqual(a.data)
  })
  test('the sky is a gradient: the top and the bottom of the page differ, and day differs from night', () => {
    const d = sky(13), n = sky(3)
    expect([...d.data.slice(0, 3)]).not.toEqual([...d.data.slice(((180 - 1) * 320) * 4, ((180 - 1) * 320) * 4 + 3)])
    expect([...d.data.slice(0, 3)]).not.toEqual([...n.data.slice(0, 3)])
  })
  test('the windows of the city are lit at night and dark by day', () => {
    expect(count(sky(13), LAMP)).toBe(0)
    expect(count(sky(3), LAMP)).toBeGreaterThan(50)
    expect(count(sky(19, 30), LAMP)).toBeGreaterThan(0)
    expect(count(sky(19, 30), LAMP)).toBeLessThan(count(sky(3), LAMP))
  })
  test('the skyline stands on the bottom row and leaves the top of the page to the sky', () => {
    const p = sky(13)
    const bottom = [...p.data.slice(((180 - 1) * 320) * 4, ((180 - 1) * 320) * 4 + 3)]
    const gradientBottom = lightAt(13 * 60).bottom
    expect(bottom).not.toEqual([parseInt(gradientBottom.slice(1, 3), 16), parseInt(gradientBottom.slice(3, 5), 16), parseInt(gradientBottom.slice(5, 7), 16)])
  })
})
```

- [ ] **Step 2: Run it, expect failure**

Run: `bun test web/sky.spec.ts`
Expected: FAIL, `Cannot find module './sky'`.

- [ ] **Step 3: Implement**

`web/sky.ts` (new):
```ts
// The backdrop of the page: a sky that follows the day cycle, with a flat pixel city along the bottom. Drawn into a buffer once per light change or resize, never per frame.
import { fnv1a } from '../shared/hash'
import { mixHex, moonT, sunT, type Light } from './daycycle'
import type { Painter } from './sprites'

const h32 = (a: number, b = 0): number => fnv1a(`sky:${a}:${b}`)

function disc(p: Painter, cx: number, cy: number, r: number, c: string): void {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r / 2) p.px(cx + x, cy + y, c)
}

function skyline(p: Painter, light: Light, near: boolean): void {
  const dark = mixHex(near ? '#56658f' : '#8d9dc4', near ? '#0e1230' : '#1a2148', light.night)
  const c = near ? dark : mixHex(dark, light.bottom, 0.25 * (1 - light.night))
  const lamp = near && light.night > 0.3
  let x = near ? 0 : -5
  for (let i = 0; x < p.w; i++) {
    const hh = h32(i, near ? 1 : 2)
    const w = 7 + (hh % 9)
    const h = (near ? 22 : 34) + ((hh >>> 8) % (near ? 30 : 36))
    p.rect(x, p.h - h, w, h, c)
    if (near && (hh >>> 16) % 4 === 0) p.rect(x + (w >> 1), p.h - h - 3, 1, 3, c) // an antenna
    if (lamp) {
      for (let wy = p.h - h + 3; wy < p.h - 3; wy += 4) {
        for (let wx = x + 2; wx < x + w - 2; wx += 3) if (h32(wx, wy) % 100 < 55 * light.night) p.px(wx, wy, '#ffd76a')
      }
    }
    x += w + (near ? 1 : 0)
  }
}

export function drawSky(p: Painter, light: Light): void {
  for (let y = 0; y < p.h; y++) p.rect(0, y, p.w, 1, mixHex(light.top, light.bottom, Math.min(1, (y / p.h) * 1.15)))
  if (light.night > 0.3) {
    const n = Math.floor(light.night * (p.w * p.h) / 900)
    for (let i = 0; i < n; i++) {
      const x = h32(i, 1) % p.w, y = h32(i, 2) % Math.floor(p.h * 0.65)
      p.px(x, y, h32(i, 3) % 5 === 0 ? '#ffffff' : '#b9c4ee')
    }
  }
  const sun = sunT(light.minutes), moon = moonT(light.minutes)
  const arc = (t: number) => ({ x: Math.round(p.w * (0.12 + 0.76 * t)), y: Math.round(p.h * 0.5 - Math.sin(Math.PI * t) * p.h * 0.3) })
  if (sun !== null) {
    const { x, y } = arc(sun)
    p.alpha = 0.25
    disc(p, x, y, 10, '#fff2a0')
    p.alpha = 1
    disc(p, x, y, 6, '#fff2a0')
  }
  if (moon !== null) {
    const { x, y } = arc(moon)
    disc(p, x, y, 6, '#f4f1d0')
    disc(p, x + 3, y - 2, 5, mixHex(light.top, light.bottom, Math.min(1, (y / p.h) * 1.15))) // the crescent: a bite of sky
  }
  if (light.night < 0.6) {
    const c = mixHex('#ffffff', light.bottom, 0.45 * light.night * 2)
    for (let i = 0; i < 5; i++) {
      const x = h32(i, 7) % p.w, y = Math.floor(p.h * (0.1 + 0.3 * ((h32(i, 8) % 100) / 100)))
      p.rect(x + 2, y, 14, 2, c)
      p.rect(x, y + 2, 20, 2, c)
      p.rect(x + 5, y - 2, 8, 2, c)
    }
  }
  skyline(p, light, false)
  skyline(p, light, true)
}
```

- [ ] **Step 4: Run it, expect pass**

Run: `bun test web/sky.spec.ts`
Expected: `0 fail`.

- [ ] **Step 5: Render at four hours and look**

Write the sheet script:

`<scratchpad>/v3-render/r-sky.ts`:
```ts
// B3 contact sheet: the sky at four hours, the light tint on a swatch row, and the furniture shadow mask on a bare floor.
// Usage: OS_WEB=<web dir>/ OS_OUT=<dir>/ bun r-sky.ts HH:MM ...   ->  <OUT>/sky-HHMM.png and <OUT>/shadow-mask.png
import { savePng } from './png'
const B = process.env.OS_WEB!
const OUT = process.env.OS_OUT!
const { Painter } = await import(B + 'sprites')
const { lightAt } = await import(B + 'daycycle')
const { drawSky } = await import(B + 'sky')
const { buildMask, applyMask } = await import(B + 'shadows')
const { tint } = await import(B + 'light')
const { CANVAS_H, CANVAS_W } = await import(B + 'layout')
const hours = process.argv.slice(2).length ? process.argv.slice(2) : ['03:00', '07:00', '13:00', '19:30']
const W = 320, H = 180
for (const hm of hours) {
  const [h, m] = hm.split(':').map(Number) as [number, number]
  const light = lightAt(h * 60 + m)
  const p = new Painter(W, H)
  drawSky(p, light)
  for (let i = 0; i < 8; i++) { p.rect(10 + i * 38, 150, 30, 20, ['#c8653a', '#f4c430', '#3cb371', '#3d7be0', '#8a5cc4', '#e8e6ef', '#8d96a8', '#2f8a3e'][i] as string) }
  tint(p, light.mul) // the swatches show what the room multiply does to colours
  savePng(OUT + `sky-${hm.replace(':', '')}.png`, p.data, W, [0, 0, W, H], 3)
}
const p = new Painter(CANVAS_W, CANVAS_H)
for (let y = 0; y < CANVAS_H; y++) for (let x = 0; x < CANVAS_W; x++) p.px(x, y, '#d8b98a')
applyMask(p, buildMask())
savePng(OUT + 'shadow-mask.png', p.data, CANVAS_W, [0, 0, CANVAS_W, CANVAS_H], 3)
```

Run:
```bash
OS_WEB=~/ghq/github.com/hokanosekai/openspace/web/ OS_OUT=<scratchpad>/v3-render/out/ bun <scratchpad>/v3-render/r-sky.ts
```
(no argument means `03:00 07:00 13:00 19:30`; it also writes `shadow-mask.png`.) Open `sky-0300.png`, `sky-0700.png`, `sky-1300.png`, `sky-1930.png` and `shadow-mask.png` with the Read tool and check:
- 03:00: deep blue gradient, stars, a moon, skyline with lit windows, no clouds worth speaking of.
- 07:00: dawn, violet to peach, a low sun on its arc, clouds, few or no stars, skyline dark with fewer lit windows.
- 13:00: light blue, sun high, clouds, no stars, no lit windows.
- 19:30: dusk, purple to orange, the moon rising, a few stars appearing, lit windows starting.
- The 8 swatches at the bottom change colour with the tint (night swatches are dark and blue, day swatches true).
- `shadow-mask.png`: dark soft shapes under the desks (two rows of 8), the shelf, the machine and the three plants, nothing elsewhere.

Fix `sky.ts` or `shadows.ts` and rerun until each hour reads as its time of day. Do not commit before that.

- [ ] **Step 6: Gates and commit**

```bash
bun test daemon shared web && bunx tsc --noEmit -p . && bun build web/main.ts --outdir <scratchpad>/v3-build --target browser
claude plugin test . && claude plugin validate .
```
Expected: `0 fail` everywhere, tsc prints nothing, the bundle builds, validation passes.

```bash
cd ~/ghq/github.com/hokanosekai/openspace
git add web
git commit -m "feat(openspace): day cycle, tint, furniture shadows and the sky"
```

---

## Batch 4: desks, effects, labels, icons

All pure modules plus art that draws on a `Painter`. The wiring into `drawFrame` is Batch 5.

### Task 13: Label visibility and the phase icons (`web/labels.ts`, `web/icons.ts`)

Name tags are quiet: `labelVisible` is true for a session when the pointer is on it, when it is the selected one, when it waits for permission, and for everyone while Alt is held. Its subagents follow it; a hovered subagent always shows its own tag and bubble. `icons.ts` holds three 9 by 9 pixel maps (sun, moon, low sun) for the HUD chip.

**Files:**
- Create: `web/labels.ts`, `web/labels.spec.ts`, `web/icons.ts`, `web/icons.spec.ts`

- [ ] **Step 1: Write the failing tests**

`web/labels.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { labelVisible, pickHit, type LabelCtx, type Tag } from './labels'

const ses = (pid: number, status: Tag['status'] = 'idle'): Tag => ({ key: `session:${pid}`, kind: 'session', pid, status })
const agent = (pid: number, id = 'a', status: Tag['status'] = 'working'): Tag => ({ key: `agent:${pid}:${id}`, kind: 'agent', pid, status })
const ctx = (over: Partial<LabelCtx> = {}): LabelCtx => ({ selected: null, hover: null, alt: false, ...over })
const over = (t: Tag) => ({ key: t.key, kind: t.kind, pid: t.pid })

describe('labelVisible', () => {
  test('a plain session shows nothing', () => {
    expect(labelVisible(ses(1), ctx())).toBe(false)
    expect(labelVisible(agent(1), ctx())).toBe(false)
  })
  test('hover shows the tag of the avatar under the pointer and no other', () => {
    expect(labelVisible(ses(1), ctx({ hover: over(ses(1)) }))).toBe(true)
    expect(labelVisible(ses(2), ctx({ hover: over(ses(1)) }))).toBe(false)
  })
  test('the selected session shows, and its subagents with it', () => {
    expect(labelVisible(ses(1), ctx({ selected: 1 }))).toBe(true)
    expect(labelVisible(agent(1), ctx({ selected: 1 }))).toBe(true)
    expect(labelVisible(ses(2), ctx({ selected: 1 }))).toBe(false)
    expect(labelVisible(agent(2), ctx({ selected: 1 }))).toBe(false)
  })
  test('a session waiting for permission always shows, and its subagents (whose status is the session status)', () => {
    expect(labelVisible(ses(1, 'waiting_perm'), ctx())).toBe(true)
    expect(labelVisible(agent(1, 'a', 'waiting_perm'), ctx())).toBe(true)
    expect(labelVisible(ses(1, 'working'), ctx())).toBe(false)
  })
  test('Alt shows everything', () => {
    for (const t of [ses(1), agent(1), ses(2, 'stale')]) expect(labelVisible(t, ctx({ alt: true }))).toBe(true)
  })
  test('hovering a session shows its subagents, hovering one subagent shows that one (tag and bubble) and not its siblings', () => {
    expect(labelVisible(agent(1, 'a'), ctx({ hover: over(ses(1)) }))).toBe(true)
    expect(labelVisible(agent(2, 'a'), ctx({ hover: over(ses(1)) }))).toBe(false)
    expect(labelVisible(agent(1, 'a'), ctx({ hover: over(agent(1, 'a')) }))).toBe(true)
    expect(labelVisible(agent(1, 'b'), ctx({ hover: over(agent(1, 'a')) }))).toBe(false)
    expect(labelVisible(ses(1), ctx({ hover: over(agent(1, 'a')) }))).toBe(false)
  })
})

describe('pickHit', () => {
  const hits = [{ id: 'under', box: { x: 0, y: 0, w: 10, h: 10 } }, { id: 'over', box: { x: 5, y: 5, w: 10, h: 10 } }]
  test('the last drawn avatar wins, the edges are half open, nothing outside', () => {
    expect(pickHit(hits, 6, 6)?.id).toBe('over')
    expect(pickHit(hits, 1, 1)?.id).toBe('under')
    expect(pickHit(hits, 10, 10)?.id).toBe('over')
    expect(pickHit(hits, 15, 15)).toBeUndefined()
    expect(pickHit(hits, -1, 0)).toBeUndefined()
    expect(pickHit([], 1, 1)).toBeUndefined()
  })
})
```

`web/icons.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { HORIZON, iconFor, MOON, SUN } from './icons'

describe('icons', () => {
  test('every icon is 9 rows of 9', () => {
    for (const m of [SUN, MOON, HORIZON]) {
      expect(m.length).toBe(9)
      for (const r of m) expect(r.length).toBe(9)
    }
  })
  test('the moon by night, the sun by day, a low sun at dawn and dusk', () => {
    expect(iconFor('night')).toBe(MOON)
    expect(iconFor('day')).toBe(SUN)
    expect(iconFor('dawn')).toBe(HORIZON)
    expect(iconFor('dusk')).toBe(HORIZON)
  })
})
```

- [ ] **Step 2: Run them, expect failure**

Run: `bun test web/labels.spec.ts web/icons.spec.ts`
Expected: FAIL, `Cannot find module './labels'` and `'./icons'`.

- [ ] **Step 3: Implement**

`web/labels.ts` (new):
```ts
// Which name tags and task bubbles show. Pure: the page keeps the hover, the selection and the Alt key and asks here.
import type { Status } from '../shared/wire'

export type Tag = { key: string; kind: 'session' | 'agent'; pid: number; status: Status }
export type LabelCtx = { selected: number | null; hover: { key: string; kind: 'session' | 'agent'; pid: number } | null; alt: boolean }

// A session's tag shows while the pointer is on its avatar, while it is the selected one, while it waits for permission, and for everyone while Alt is held.
// Its subagents follow it (their task bubble too), and a subagent under the pointer shows its own, bubble included.
export function labelVisible(t: Tag, c: LabelCtx): boolean {
  if (c.alt || t.status === 'waiting_perm' || t.pid === c.selected) return true
  if (c.hover === null) return false
  if (c.hover.key === t.key) return true
  return t.kind === 'agent' && c.hover.kind === 'session' && c.hover.pid === t.pid
}

type Box = { x: number; y: number; w: number; h: number }
// The topmost avatar under a point of the canvas (the last drawn wins), in canvas pixels.
export function pickHit<T extends { box: Box }>(hits: readonly T[], x: number, y: number): T | undefined {
  for (let i = hits.length - 1; i >= 0; i--) {
    const b = (hits[i] as T).box
    if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return hits[i]
  }
  return undefined
}
```

`web/icons.ts` (new):
```ts
// The phase icon of the HUD: 9 by 9 pixel maps. M moon, Y sun, y sun core, R low sun, o horizon.
import type { Phase } from './daycycle'

export const SUN = ['....Y....', '.Y..Y..Y.', '..YYYYY..', '..YYYYY..', 'YYYYyYYYY', '..YYYYY..', '..YYYYY..', '.Y..Y..Y.', '....Y....']
export const MOON = ['....M....', '..MM.....', '.MM......', 'MMM......', 'MMM......', 'MMMM.....', '.MMMM....', '.MMMMMMM.', '...MMM...']
export const HORIZON = ['....R....', '.R..R..R.', '..RRRRR..', '.RRRRRRR.', 'RRRRRRRRR', 'ooooooooo', '.........', '.........', '.........']
const COLORS: Record<string, string> = { M: '#f4f1d0', Y: '#f4c430', y: '#fff2a0', R: '#ff9a4d', o: '#ffbf80' }

export const iconFor = (phase: Phase): string[] => (phase === 'night' ? MOON : phase === 'day' ? SUN : HORIZON)

export function drawIcon(ctx: CanvasRenderingContext2D, rows: readonly string[]): void {
  ctx.clearRect(0, 0, 9, 9)
  rows.forEach((r, y) => [...r].forEach((ch, x) => { const c = COLORS[ch]; if (c) { ctx.fillStyle = c; ctx.fillRect(x, y, 1, 1) } }))
}
```

- [ ] **Step 4: Run them, expect pass**

Run: `bun test web/labels.spec.ts web/icons.spec.ts`
Expected: `0 fail`.

### Task 14: Desk items and monitor screens (`web/desk.ts`)

Items: `deskItems(seat)` gives 0 to 2 distinct items from mug, plant, paper, sticky, lamp, seeded by `fnv1a('desk:' + seat)`, so a desk keeps its things when its session leaves. Each kind has one fixed slot on the desk (mug `(1.05, 0.58)`, paper `(0.3, 0.55)`, sticky `(0.78, 0.66)`, plant `(1.6, 0.55)`, lamp `(0.95, 0.14)`, in desk-local grid units), so two items never overlap. The old fixed red cup is replaced by the seeded mug.

Screens: `screenMode(view)` is `code` for Edit, MultiEdit, Write, NotebookEdit; `term` for Bash, BashOutput, PowerShell; `web` for web tools; `scroll` for any other working tool or none; `saver` when idle or waiting for permission; `off` for a stale session or an empty desk. It reads the session's own `tool` only (the main thread): a subagent's tools never reach it. The screen is drawn on the monitor's +gy face, an area of about 5 by 6 pixels anchored at `at(gx + 1.45, gy + 0.27, 24)` that leans one pixel down every two across.

**Files:**
- Create: `web/desk.ts`, `web/desk.spec.ts`

- [ ] **Step 1: Write the failing test**

`web/desk.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { DESK_ITEMS, deskItems, mugColor, MUGS, screenMode } from './desk'
import { SEATS } from '../shared/wire'

describe('deskItems', () => {
  test('0 to 2 distinct known items, the same every time', () => {
    for (let seat = 0; seat < SEATS; seat++) {
      const a = deskItems(seat)
      expect(a).toEqual(deskItems(seat))
      expect(a.length).toBeLessThanOrEqual(2)
      expect(new Set(a).size).toBe(a.length)
      for (const it of a) expect(DESK_ITEMS).toContain(it)
    }
  })
  test('across the 16 desks every count and every item shows up', () => {
    const all = Array.from({ length: SEATS }, (_, i) => deskItems(i))
    expect(new Set(all.map((a) => a.length))).toEqual(new Set([0, 1, 2]))
    expect(new Set(all.flat())).toEqual(new Set(DESK_ITEMS))
  })
  test('a mug has one of the mug colours, stable per seat', () => {
    for (let seat = 0; seat < SEATS; seat++) expect(MUGS).toContain(mugColor(seat))
    expect(mugColor(3)).toBe(mugColor(3))
  })
})

describe('screenMode', () => {
  const m = (status: 'working' | 'idle' | 'waiting_perm' | 'stale', tool?: string) => screenMode({ status, ...(tool ? { tool } : {}) })
  test('code for edits, a terminal for shells, a page for web tools', () => {
    for (const t of ['Edit', 'Write', 'NotebookEdit', 'MultiEdit']) expect(m('working', t)).toBe('code')
    for (const t of ['Bash', 'BashOutput', 'PowerShell']) expect(m('working', t)).toBe('term')
    for (const t of ['WebFetch', 'WebSearch', 'mcp__claude-in-chrome__navigate']) expect(m('working', t)).toBe('web')
  })
  test('any other work, or thinking, scrolls', () => {
    for (const t of ['Read', 'Grep', 'TodoWrite', 'mcp__x__y', 'Task']) expect(m('working', t)).toBe('scroll')
    expect(m('working')).toBe('scroll')
  })
  test('idle and waiting for permission show the screensaver, a stale session and an empty desk are off', () => {
    expect(m('idle')).toBe('saver')
    expect(m('idle', 'Edit')).toBe('saver')
    expect(m('waiting_perm', 'Bash')).toBe('saver')
    expect(m('stale', 'Bash')).toBe('off')
    expect(screenMode(undefined)).toBe('off')
  })
  test('the screen reads the session tool only: a subagent tool on the view changes nothing', () => {
    const view = { status: 'working' as const, tool: undefined, agents: [{ id: 'a', type: 'Explore', desc: '', tool: 'Edit', startedAt: 0 }] }
    expect(screenMode(view)).toBe('scroll')
  })
})
```

- [ ] **Step 2: Run it, expect failure**

Run: `bun test web/desk.spec.ts`
Expected: FAIL, `Cannot find module './desk'`.

- [ ] **Step 3: Implement**

`web/desk.ts` (new):
```ts
// Living desks: the few things on a desk (seeded by seat), and what its monitor shows (by the tool of the session that sits there).
import { fnv1a } from '../shared/hash'
import { toolKind } from '../shared/tools'
import type { SessionView } from '../shared/wire'
import { at } from './proj'
import type { Painter } from './sprites'

export const DESK_ITEMS = ['mug', 'plant', 'paper', 'sticky', 'lamp'] as const
export type DeskItem = (typeof DESK_ITEMS)[number]

// 0 to 2 distinct items, stable per desk (the seat), not per session: a desk keeps its mug when its session leaves.
export function deskItems(seat: number): DeskItem[] {
  const h = fnv1a(`desk:${seat}`)
  const n = h % 3
  const out: DeskItem[] = []
  for (let i = 0; out.length < n; i++) {
    const it = DESK_ITEMS[fnv1a(`desk:${seat}:${i}`) % DESK_ITEMS.length] as DeskItem
    if (!out.includes(it)) out.push(it)
  }
  return out
}
export const MUGS = ['#e24b4b', '#3d7be0', '#3cb371', '#f4c430', '#e07bd1']
export const mugColor = (seat: number): string => MUGS[fnv1a(`mug:${seat}`) % MUGS.length] as string

export type ScreenMode = 'off' | 'saver' | 'scroll' | 'code' | 'term' | 'web'

// The monitor follows the session's own tool (the main thread): a subagent's tools never reach SessionView.tool.
export function screenMode(s: Pick<SessionView, 'status' | 'tool'> | undefined): ScreenMode {
  if (!s || s.status === 'stale') return 'off'
  if (s.status !== 'working') return 'saver'
  const t = s.tool
  if (!t) return 'scroll'
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(t)) return 'code'
  if (t === 'Bash' || t === 'BashOutput' || t === 'PowerShell') return 'term'
  if (toolKind(t) === 'web') return 'web'
  return 'scroll'
}

// ---------- art ----------
export function deskItem(p: Painter, gx: number, gy: number, item: DeskItem, seat: number, lit: boolean): void {
  switch (item) {
    case 'mug': {
      const c = mugColor(seat)
      p.box(gx + 1.05, gy + 0.58, 0.18, 0.18, 12, 4, '#ffffff', c, c)
      const [x, y] = at(gx + 1.27, gy + 0.68, 14)
      p.px(x, y, '#ffffff')
      p.px(x + 1, y + 1, '#ffffff')
      break
    }
    case 'plant': {
      p.box(gx + 1.62, gy + 0.52, 0.22, 0.22, 12, 3, '#7a3f22', '#c8653a', '#a84f2a')
      const [x, y] = at(gx + 1.73, gy + 0.63, 15)
      for (const [dx, dy, c] of [[0, -1, '#2f8a3e'], [-1, -2, '#3fa34d'], [1, -2, '#3fa34d'], [0, -2, '#57bd5f'], [0, -3, '#57bd5f'], [-1, -1, '#2f8a3e'], [1, -1, '#2f8a3e']] as const) p.px(x + dx, y + dy, c)
      break
    }
    case 'paper': {
      p.box(gx + 0.3, gy + 0.52, 0.42, 0.3, 12, 2, '#ffffff', '#dcdce6', '#c4c4d0')
      const [x, y] = at(gx + 0.36, gy + 0.6, 14)
      for (let i = 0; i < 4; i++) p.px(x + i, y + (i >> 1), '#9a9aae')
      break
    }
    case 'sticky': {
      p.box(gx + 0.78, gy + 0.62, 0.14, 0.14, 12, 1, '#fff6a8', '#e0d487', '#c8bc70')
      p.box(gx + 0.88, gy + 0.7, 0.14, 0.14, 12, 1, '#ffb3c7', '#e098ac', '#c8849a')
      break
    }
    case 'lamp': {
      p.box(gx + 0.95, gy + 0.14, 0.18, 0.18, 12, 1, '#5a5148', '#3a3d4a', '#2c2f3b')
      const [x, y] = at(gx + 1.04, gy + 0.23, 13)
      for (let i = 0; i < 6; i++) p.px(x, y - i, '#3a3d4a')
      p.box(gx + 0.9, gy + 0.1, 0.3, 0.2, 19, 2, lit ? '#fff3a0' : '#f4c430', lit ? '#ffe27a' : '#d9a81c', lit ? '#ffd84a' : '#b88e15')
      break
    }
  }
}

const CODE = ['#ff7ab6', '#7dd3fc', '#ffd84a', '#a3e635']
const SAVER_PATH: [number, number][] = [[2, 2], [3, 3], [4, 4], [3, 5], [2, 4], [2, 3]]
const BG: Record<Exclude<ScreenMode, 'off'>, string> = { saver: '#10142b', scroll: '#171a26', code: '#1e2233', term: '#0b120c', web: '#e9eef7' }

// The monitor face is 5 pixels wide and 7 tall inside its outline. (u, v) = (1..5, 1..7) from the top left of the face; the face leans 1 pixel down every 2 across.
export function screen(p: Painter, gx: number, gy: number, mode: ScreenMode, t: number): void {
  if (mode === 'off') return
  const [bx, by] = at(gx + 1.45, gy + 0.27, 24)
  const dot = (u: number, v: number, c: string) => p.px(bx + u, by + v + ((u + 1) >> 1), c)
  const bar = (u0: number, u1: number, v: number, c: string) => { for (let u = u0; u <= u1; u++) dot(u, v, c) }
  for (let v = 1; v <= 7; v++) bar(1, 5, v, BG[mode])
  switch (mode) {
    case 'scroll': {
      const sc = Math.floor(t / 140) % 6
      for (let i = 0; i < 3; i++) bar(1 + (i % 2), 3 + (i % 2) + (i === 1 ? 1 : 0), 1 + ((i * 2 + sc) % 7), '#7dff9a')
      break
    }
    case 'code': {
      const sc = Math.floor(t / 260) % 7
      for (let k = 0; k < 4; k++) {
        const v = 1 + ((k * 2 + sc) % 8)
        if (v > 7) continue
        const ind = (k * 2) % 3
        bar(1 + ind, 2 + ind, v, CODE[k % 4] as string)
        bar(3 + ind, Math.min(5, 3 + ind + (k % 2)), v, CODE[(k + 1) % 4] as string)
      }
      break
    }
    case 'term': {
      const sc = Math.floor(t / 600) % 3
      for (let k = 0; k < 3; k++) bar(1, 1 + [3, 1, 2][(k + sc) % 3]!, 1 + k * 2, '#7dff9a')
      dot(1, 7, '#ffffff')
      if (Math.floor(t / 400) % 2 === 0) bar(3, 4, 7, '#ffffff')
      break
    }
    case 'web': {
      bar(1, 5, 1, '#3d7be0')
      for (let v = 2; v <= 4; v++) bar(1, 3, v, '#cfd8ff')
      dot(2, 3, '#7a8fdc')
      bar(4, 5, 3, '#9aa3b8')
      bar(4, 5, 5, '#9aa3b8')
      bar(1, 1 + (Math.floor(t / 250) % 5), 7, '#3cb371')
      break
    }
    case 'saver': {
      const i = Math.floor(t / 700) % SAVER_PATH.length
      const prev = SAVER_PATH[(i + SAVER_PATH.length - 1) % SAVER_PATH.length] as [number, number]
      const cur = SAVER_PATH[i] as [number, number]
      dot(prev[0], prev[1], '#2a3366')
      dot(cur[0], cur[1], '#8da2ff')
      break
    }
  }
}
```

- [ ] **Step 4: Run it, expect pass**

Run: `bun test web/desk.spec.ts`
Expected: `0 fail` (across seats 0 to 15 every count 0, 1, 2 and every item kind shows up).

### Task 15: Effects (`web/effects.ts`) and the render check of Batch 4

Rules (one effect per avatar at a time, each shorter than `EFFECT_MS = 1400`):
- sparkle: the previous view was `working`, the next is `idle`;
- confetti: same transition, when this page saw the turn start (`idle` to `working`) at least `LONG_TURN_MS = 10 minutes` ago; it replaces the sparkle;
- smoke: `lastToolFailedAt` changed to a number while a previous view exists;
- first sight of a session triggers nothing (a page load or a snapshot is not an event).

**Files:**
- Create: `web/effects.ts`, `web/effects.spec.ts`
- Create (scratch): `r-desk.ts`

- [ ] **Step 1: Write the failing test**

`web/effects.spec.ts` (new):
```ts
import { describe, expect, test } from 'bun:test'

import { drawEffect, EFFECT_MS, Effects, LONG_TURN_MS } from './effects'
import { sv } from './fixtures'
import { Painter } from './sprites'

const S = (over = {}) => sv(1, 0, over)
const MIN = 60_000

describe('Effects', () => {
  test('a turn that ends sparkles over the avatar', () => {
    const e = new Effects()
    e.observe(S({ status: 'working' }), S({ status: 'idle' }), 1000, 5_000_000)
    expect(e.of(1, 1000)).toEqual({ kind: 'sparkle', age: 0 })
    expect(e.of(1, 1000 + EFFECT_MS / 2)).toEqual({ kind: 'sparkle', age: 0.5 })
    expect(e.of(1, 1000 + EFFECT_MS)).toBeNull()
    expect(e.of(2, 1000)).toBeNull()
  })
  test('a turn this page saw start more than 10 minutes ago ends in confetti, a shorter one or one it did not see start in a sparkle', () => {
    const run = (startWall: number | null, endWall: number) => {
      const e = new Effects()
      if (startWall !== null) e.observe(S({ status: 'idle' }), S({ status: 'working' }), 0, startWall)
      else e.observe(undefined, S({ status: 'working' }), 0, 0)
      e.observe(S({ status: 'working' }), S({ status: 'idle' }), 10, endWall)
      return e.of(1, 10)!.kind
    }
    expect(run(1000, 1000 + LONG_TURN_MS)).toBe('confetti')
    expect(run(1000, 1000 + LONG_TURN_MS - 1)).toBe('sparkle')
    expect(run(null, 99 * MIN)).toBe('sparkle')
  })
  test('a permission wait in the middle of a turn does not restart its clock', () => {
    const e = new Effects()
    e.observe(S({ status: 'idle' }), S({ status: 'working' }), 0, 0)
    e.observe(S({ status: 'working' }), S({ status: 'waiting_perm' }), 1, 5 * MIN)
    e.observe(S({ status: 'waiting_perm' }), S({ status: 'working' }), 2, 6 * MIN)
    e.observe(S({ status: 'working' }), S({ status: 'idle' }), 3, 11 * MIN)
    expect(e.of(1, 3)!.kind).toBe('confetti')
  })
  test('a new failure stamp puffs smoke, the same stamp, no stamp or a first sight do not', () => {
    const e = new Effects()
    e.observe(S({ status: 'working' }), S({ status: 'working', lastToolFailedAt: 7 }), 100, 0)
    expect(e.of(1, 100)!.kind).toBe('smoke')
    const f = new Effects()
    f.observe(S({ lastToolFailedAt: 7 }), S({ lastToolFailedAt: 7 }), 100, 0)
    f.observe(S(), S(), 100, 0)
    f.observe(undefined, S({ lastToolFailedAt: 9 }), 100, 0)
    expect(f.of(1, 100)).toBeNull()
    f.observe(S({ lastToolFailedAt: 7 }), S({ lastToolFailedAt: 8 }), 100, 0)
    expect(f.of(1, 100)!.kind).toBe('smoke')
  })
  test('only one effect per avatar: the latest replaces the one running', () => {
    const e = new Effects()
    e.observe(S({ status: 'working' }), S({ status: 'working', lastToolFailedAt: 1 }), 0, 0)
    e.observe(S({ status: 'working' }), S({ status: 'idle' }), 300, 0)
    expect(e.of(1, 300)).toEqual({ kind: 'sparkle', age: 0 })
    expect(e.of(1, 0)).toBeNull() // before its start: nothing
  })
  test('nothing for the other transitions', () => {
    const e = new Effects()
    for (const [a, b] of [['idle', 'working'], ['idle', 'waiting_perm'], ['waiting_perm', 'idle'], ['working', 'stale'], ['stale', 'idle'], ['idle', 'idle']] as const) e.observe(S({ status: a }), S({ status: b }), 0, 0)
    expect(e.of(1, 0)).toBeNull()
  })
  test('prune and forget clear it', () => {
    const e = new Effects()
    e.observe(S({ status: 'working' }), S({ status: 'idle' }), 0, 0)
    e.prune(EFFECT_MS - 1)
    expect(e.of(1, 0)).not.toBeNull()
    e.prune(EFFECT_MS)
    expect(e.of(1, 0)).toBeNull()
    e.observe(S({ status: 'working' }), S({ status: 'idle' }), 0, 0)
    e.forget(1)
    expect(e.of(1, 0)).toBeNull()
  })
})

describe('drawEffect', () => {
  const paint = (kind: 'sparkle' | 'smoke' | 'confetti', age: number) => {
    const p = new Painter(60, 60)
    drawEffect(p, kind, age, 30, 40)
    return p
  }
  const painted = (p: Painter) => { let n = 0; for (let i = 3; i < p.data.length; i += 4) if (p.data[i]! > 0) n++; return n }
  test('every effect paints something at the start and the middle, moves, and leaves the alpha at 1', () => {
    for (const kind of ['sparkle', 'smoke', 'confetti'] as const) {
      const a = paint(kind, 0.3), b = paint(kind, 0.6)
      expect(painted(a)).toBeGreaterThan(3)
      expect(painted(b)).toBeGreaterThan(3)
      expect(a.data).not.toEqual(b.data)
      const p = new Painter(60, 60)
      drawEffect(p, kind, 0.5, 30, 40)
      expect(p.alpha).toBe(1)
    }
  })
  test('they stay inside a 60 pixel square around their anchor for the whole life', () => {
    for (const kind of ['sparkle', 'smoke', 'confetti'] as const) for (let age = 0; age < 1; age += 0.05) {
      const p = paint(kind, age)
      for (let y = 0; y < 60; y++) for (const x of [0, 59]) expect(p.data[(y * 60 + x) * 4 + 3]).toBe(0)
    }
  })
})
```

- [ ] **Step 2: Run it, expect failure**

Run: `bun test web/effects.spec.ts`
Expected: FAIL, `Cannot find module './effects'`.

- [ ] **Step 3: Implement**

`web/effects.ts` (new):
```ts
// Small effects, from transitions between two patches of a session: a sparkle when a turn ends, a smoke puff when a tool failed, confetti when a long turn ends.
// Pure state and timing here, drawing in drawEffect. One effect per avatar at a time, each under EFFECT_MS.
import type { SessionView } from '../shared/wire'
import type { Painter } from './sprites'

export type EffectKind = 'sparkle' | 'smoke' | 'confetti'
export const EFFECT_MS = 1400
export const LONG_TURN_MS = 10 * 60_000

export class Effects {
  private active = new Map<number, { kind: EffectKind; t0: number }>()
  private turnStart = new Map<number, number>() // wall clock ms of the turns this page saw begin

  // prev is the view this page held before the patch, undefined for a session it had not seen: first sight triggers nothing.
  // now is the frame clock (performance.now), wall is Date.now().
  observe(prev: SessionView | undefined, next: SessionView, now: number, wall: number): void {
    const pid = next.pid
    if (prev && prev.status === 'working' && next.status === 'idle') {
      const start = this.turnStart.get(pid)
      this.active.set(pid, { kind: start !== undefined && wall - start >= LONG_TURN_MS ? 'confetti' : 'sparkle', t0: now })
    } else if (prev && next.lastToolFailedAt !== null && next.lastToolFailedAt !== prev.lastToolFailedAt) {
      this.active.set(pid, { kind: 'smoke', t0: now })
    }
    if (next.status === 'idle') this.turnStart.delete(pid)
    else if (prev && prev.status === 'idle' && next.status !== 'stale') this.turnStart.set(pid, wall)
  }

  // The running effect of an avatar and how far along it is, 0 to 1; null when none.
  of(pid: number, now: number): { kind: EffectKind; age: number } | null {
    const e = this.active.get(pid)
    if (!e) return null
    const age = (now - e.t0) / EFFECT_MS
    if (age >= 1 || age < 0) return null
    return { kind: e.kind, age }
  }

  prune(now: number): void {
    for (const [pid, e] of this.active) if (now - e.t0 >= EFFECT_MS) this.active.delete(pid)
  }

  forget(pid: number): void {
    this.active.delete(pid)
    this.turnStart.delete(pid)
  }
}

const CONFETTI = ['#ff5c5c', '#ffd84a', '#5cd6ff', '#7dff9a', '#ff9af0', '#ffffff']
const STARS: [number, number][] = [[-6, -2], [5, -6], [0, -9], [8, 0], [-8, -8]]

// (x, y) is where it happens: the top of the head for a sparkle or confetti, the top of the monitor for smoke.
export function drawEffect(p: Painter, kind: EffectKind, age: number, x: number, y: number): void {
  if (kind === 'sparkle') {
    STARS.forEach(([dx, dy], i) => {
      if ((age * 6 + i * 0.7) % 1 > 0.7) return // twinkle
      const sx = x + dx, sy = y + dy - Math.round(age * 6)
      p.alpha = 1 - age * 0.6
      p.px(sx, sy, '#ffffff')
      for (const [ax, ay] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) p.px(sx + ax, sy + ay, '#ffe45c')
    })
    p.alpha = 1
  } else if (kind === 'smoke') {
    for (let i = 0; i < 3; i++) {
      const a = age - i * 0.12
      if (a <= 0 || a >= 1) continue
      const r = 1 + Math.round(a * 3), cx = x + (i - 1) * 2 + Math.round(Math.sin(a * 6 + i) * 1.5), cy = y - Math.round(a * 14)
      p.alpha = 0.85 * (1 - a)
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + 1) p.px(cx + dx, cy + dy, i === 1 ? '#8d8d9a' : '#b8b8c4')
    }
    p.alpha = 1
  } else {
    for (let i = 0; i < 14; i++) {
      const vx = ((i * 7) % 15) - 7, vy = -8 - ((i * 5) % 7)
      const px = x + Math.round(vx * age * 1.4), py = y + Math.round(vy * age * 1.2 + 16 * age * age)
      p.alpha = 1 - age * age
      p.px(px, py, CONFETTI[i % CONFETTI.length] as string)
      if (i % 2 === 0) p.px(px + 1, py, CONFETTI[(i + 2) % CONFETTI.length] as string)
    }
    p.alpha = 1
  }
}
```

- [ ] **Step 4: Run it, expect pass**

Run: `bun test web/effects.spec.ts`
Expected: `0 fail`.

- [ ] **Step 5: Render the desk sheets and look**

Write:

`<scratchpad>/v3-render/r-desk.ts`:
```ts
// B4 contact sheet: every desk item, every screen mode (three animation times) and the three effects (four ages), on a bare desk.
// Usage: OS_WEB=<web dir>/ OS_OUT=<dir>/ bun r-desk.ts   ->  <OUT>/desk-items.png, desk-screens.png, desk-effects.png
import { savePng } from './png'
const B = process.env.OS_WEB!
const OUT = process.env.OS_OUT!
const { Painter } = await import(B + 'sprites')
const { at } = await import(B + 'proj')
const { DESK_ITEMS, deskItem, screen } = await import(B + 'desk')
const { drawEffect } = await import(B + 'effects')
const { CANVAS_H, CANVAS_W, DESKS } = await import(B + 'layout')
const D = DESKS[0]
// One bare desk drawn at the first real desk position, then cropped around it: (cw, ch) pixels centred on the desk top.
function cell(cw: number, ch: number, mode: string | null, t: number, items: string[], night: boolean): Painter {
  const p = new Painter(CANVAS_W, CANVAS_H)
  const { gx, gy } = D
  p.box(gx, gy, 2, 0.95, 9, 3, '#f1ebdd', '#cfc7b3', '#b5ad99')
  p.box(gx + 1.5, gy + 0.12, 0.45, 0.25, 12, 1, '#2a2f45', '#2a2f45', '#1c2033')
  p.box(gx + 1.45, gy + 0.15, 0.55, 0.12, 16, 8, '#2a2f45', '#1c2033', '#14172a')
  if (mode) screen(p, gx, gy, mode as any, t)
  items.forEach((it, i) => deskItem(p, gx, gy, it as any, i + 1, night))
  const [cx, cy] = at(gx + 1, gy + 0.5, 14)
  const q = new Painter(cw, ch)
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const j = ((Math.round(cy) - ch / 2 + y) * CANVAS_W + Math.round(cx) - cw / 2 + x) * 4; for (let k = 0; k < 4; k++) q.data[(y * cw + x) * 4 + k] = p.data[j + k]! }
  return q
}
function grid(name: string, rows: Painter[][], cw: number, ch: number, S: number) {
  const W = Math.max(...rows.map((r) => r.length)) * cw, H = rows.length * ch
  const out = new Painter(W, H)
  rows.forEach((r, ri) => r.forEach((q, ci) => { for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const j = (y * cw + x) * 4; if (q.data[j + 3]) for (let k = 0; k < 4; k++) out.data[((ri * ch + y) * W + ci * cw + x) * 4 + k] = q.data[j + k]! } }))
  savePng(OUT + name, out.data, W, [0, 0, W, H], S)
}
grid('desk-items.png', [false, true].map((night) => DESK_ITEMS.map((it: string) => cell(44, 30, null, 0, [it], night))), 44, 30, 8)
const modes = ['scroll', 'code', 'term', 'web', 'saver']
grid('desk-screens.png', [1000, 1450, 1900].map((t) => modes.map((m) => cell(44, 30, m, t, [], false))), 44, 30, 8)
{ // effects
  const kinds = ['sparkle', 'smoke', 'confetti'] as const
  const ages = [0.1, 0.35, 0.6, 0.85]
  const CW = 50, CH = 50
  const W = ages.length * CW, H = kinds.length * CH
  const p = new Painter(W, H)
  kinds.forEach((k, r) => ages.forEach((a, i) => { for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) p.px(i * CW + x, r * CH + y, '#7fb3b0'); drawEffect(p, k, a, i * CW + 25, r * CH + 38) }))
  savePng(OUT + 'desk-effects.png', p.data, W, [0, 0, W, H], 6)
}
```

Run:
```bash
OS_WEB=~/ghq/github.com/hokanosekai/openspace/web/ OS_OUT=<scratchpad>/v3-render/out/ bun <scratchpad>/v3-render/r-desk.ts
```
Open `desk-items.png`, `desk-screens.png` and `desk-effects.png` with the Read tool and check:
- `desk-items.png`: top row day, bottom row night; five columns mug, plant, paper, sticky notes, lamp; each reads as what it is at this size, sits on the desk top and clear of the monitor; the lamp head is yellow, lighter at night.
- `desk-screens.png`: rows are three animation times, columns scroll, code, term, web, saver; scroll is green lines moving, code is coloured short bars moving, term is green lines with a white prompt and a blinking cursor, web is a light page with a blue bar, saver is a single bright dot walking a loop; the content stays inside the monitor face.
- `desk-effects.png`: rows sparkle, smoke, confetti; columns at 10, 35, 60 and 85 percent of the life; sparkle rises and twinkles, smoke grows and fades, confetti bursts then falls and fades; everything fades out by the last column.

Fix `desk.ts` or `effects.ts` offsets until each reads right, rerun the Batch 4 tests and render again.

- [ ] **Step 6: Gates and commit**

```bash
bun test daemon shared web && bunx tsc --noEmit -p . && bun build web/main.ts --outdir <scratchpad>/v3-build --target browser
claude plugin test . && claude plugin validate .
```
Expected: `0 fail` everywhere, tsc prints nothing, the bundle builds, validation passes.

```bash
cd ~/ghq/github.com/hokanosekai/openspace
git add web
git commit -m "feat(openspace): desk items, monitor screens, effects, label rules and phase icons"
```

---

## Batch 5: integration into the page

One implementer applies the wiring in `sprites.ts`, `main.ts`, `index.html` and `style.css`, with the integration tests first. The patches are the exact diffs of the verified implementation, against the state the previous batches leave (`sprites.ts` after Batch 3, everything else against `19eea76`).

What the patches do, so a failing hunk can be understood:
- `sprites.ts`: the old `lookOf`, `HAIR`, `SKIN`, `SHIRT`, `faceFlip` and the `AV` sprite are gone; `sprite()` blits `avatarRows(...)` through a `WeakMap`-cached palette and takes `halo, haloAlpha` for the selection outline; helpers use `miniRows`, `miniLook` (darker pants) and `chestBadge`; `drawRoom(p, light)` bakes windows with sky (`windowSky`, `lit()`) and the clock hands; `drawFrame(..., opts: FrameOpts)` with `FrameOpts = { light?, effects?, selected? }` applies the furniture mask after the rugs, draws avatar shadows before the depth-sorted items, tints after the items and before the overlays, then `nightLights`; desks are `desk(p, gx, gy, DeskState)` with items and screen.
- `main.ts`: `?time=`, `minutesNow()`, `tickLight()` (re-bakes the room per light key, repaints `#sky`), `tickPhase()`, `Effects` observed in `apply()` only for live patches, hover and Alt for `labelVisible`, `pickHit` for click and hover.
- `index.html`, `style.css`: the `#sky` canvas before `#stage`, the `#c-phase` chip.

### Task 16: Integration tests first (`web/sprites.spec.ts`)

**Files:**
- Modify (test): `web/sprites.spec.ts`

- [ ] **Step 1: Apply the test patch**

`web/sprites.spec.ts`:
```diff
--- a/web/sprites.spec.ts
+++ b/web/sprites.spec.ts
@@ -1,10 +1,14 @@
 import { describe, expect, test } from 'bun:test'
 
 import type { SessionView } from '../shared/wire'
-import { CANVAS_H, CANVAS_W } from './layout'
+import { CANVAS_H, CANVAS_W, rugColor } from './layout'
 import { Scene } from './scene'
 import { phaseOf, type Pose } from './anim'
-import { at, drawFrame, drawRoom, glyphOf, lookOf, overlay, Painter } from './sprites'
+import { lightAt } from './daycycle'
+import { deskItems } from './desk'
+import { Effects } from './effects'
+import { lookOf } from './look'
+import { at, drawFrame, drawRoom, glyphOf, overlay, Painter } from './sprites'
 
 import { sv as fixture } from './fixtures'
 const sv = (pid: number, seat: number, over: Partial<SessionView> = {}): SessionView => fixture(pid, seat, { status: 'working', ...over })
@@ -25,8 +29,7 @@
     expect(hits.filter((h) => h.kind === 'session').length).toBe(2)
     expect(hits.filter((h) => h.kind === 'agent').length).toBe(1)
   })
-  test('looks are stable per pid', () => expect(lookOf(1234)).toEqual(lookOf(1234)))
-  test('tools map to glyphs', () => {
+    test('tools map to glyphs', () => {
     expect(glyphOf('Bash')).toBe('bash')
     expect(glyphOf('MultiEdit')).toBe('edit')
     expect(glyphOf('WebFetch')).toBe('web')
@@ -126,7 +129,7 @@
 }
 const paint = (pose: Pose, t: number, flip = false) => {
   const p = new Painter(40, 40)
-  overlay(p, pose, t, 10, 5, lookOf(1), flip)
+  overlay(p, pose, t, 10, 5, lookOf('sid-1'), flip)
   return p.data
 }
 const blank = (d: Uint8ClampedArray) => d.every((v) => v === 0)
@@ -174,3 +177,232 @@
     expect(sigs.size).toBeGreaterThan(1)
   })
 })
+
+describe('look by model', () => {
+  const torso = (model: string) => {
+    const p = new Painter(CANVAS_W, CANVAS_H)
+    const sc = new Scene()
+    const m = new Map([[1, sv(1, 0, { model, status: 'idle' })]])
+    sc.sync(m.values(), true)
+    sc.actors.get(1)!.pos = { gx: 8, gy: 6.5 } // in the aisle, away from any desk
+    const box = drawFrame(p, sc, m, 0).find((h) => h.kind === 'session')!.box
+    const i = ((box.y + 13) * p.w + box.x + 6) * 4
+    return [p.data[i], p.data[i + 1], p.data[i + 2]]
+  }
+  test('the top of an avatar takes the colour of its model family', () => {
+    expect(torso('claude-opus-4-1')).toEqual([0x8a, 0x5c, 0xc4])
+    expect(torso('claude-sonnet-4-5')).toEqual([0x3d, 0x7b, 0xe0])
+    expect(torso('claude-haiku-4-5')).toEqual([0x3c, 0xb3, 0x71])
+    expect(torso('')).toEqual([0x8d, 0x96, 0xa8])
+  })
+})
+
+describe('walk, back view, badge', () => {
+  const pix = (p: Painter, x: number, y: number) => [...p.data.slice((y * p.w + x) * 4, (y * p.w + x) * 4 + 3)]
+  const INK_RGB = [0x1c, 0x1a, 0x24]
+  const walkerAt = (t: number) => {
+    const p = new Painter(CANVAS_W, CANVAS_H)
+    const sc = new Scene()
+    const m = new Map([[1, sv(1, 5)]])
+    sc.sync(m.values())
+    const box = drawFrame(p, sc, m, t).find((h) => h.kind === 'session')!.box // the avatar only: the monitors of the room animate too
+    let h = 0
+    for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) for (let k = 0; k < 3; k++) h = (Math.imul(h, 31) + (p.data[(y * p.w + x) * 4 + k] as number)) | 0
+    return h
+  }
+  test('the four walk frames are three different pictures: stand, left step, stand, right step', () => {
+    expect(new Set([0, 150, 300, 450].map(walkerAt)).size).toBe(3)
+    expect(walkerAt(0)).toBe(walkerAt(300))
+    expect(walkerAt(0)).toBe(walkerAt(600))
+  })
+  test('walking towards the back walls shows the back of the head, towards the viewer the face', () => {
+    const eyes = (to: { gx: number; gy: number }) => {
+      const p = new Painter(CANVAS_W, CANVAS_H)
+      const sc = new Scene()
+      const m = new Map([[1, sv(1, 5)]])
+      sc.sync(m.values(), true)
+      const a = sc.actors.get(1)!
+      a.pos = { gx: 8, gy: 6 }
+      a.path = [to]
+      const box = drawFrame(p, sc, m, 0).find((h) => h.kind === 'session')!.box
+      return pix(p, box.x + 4, box.y + 6)
+    }
+    expect(eyes({ gx: 8, gy: 7 })).toEqual(INK_RGB)
+    expect(eyes({ gx: 8, gy: 5 })).not.toEqual(INK_RGB)
+  })
+  test('a subagent wears a badge in the colour of its session rug', () => {
+    const p = new Painter(CANVAS_W, CANVAS_H)
+    const sc = new Scene()
+    const m = new Map([[1, sv(1, 0, { repo: 'infra', agents: [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }] })]])
+    sc.sync(m.values(), true)
+    const box = drawFrame(p, sc, m, 0).find((h) => h.kind === 'agent')!.box
+    const c = rugColor('infra')
+    expect(pix(p, box.x + 4, box.y + 9)).toEqual([parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)])
+    expect(pix(p, box.x + 3, box.y + 9)).toEqual(INK_RGB)
+  })
+  test('a session at the whiteboard writes with a raised arm, at the shelf it shows its back', () => {
+    const at = (tool: string, t: number) => {
+      const p = new Painter(CANVAS_W, CANVAS_H)
+      const sc = new Scene()
+      const m = new Map([[1, sv(1, 5, { tool, repo: 'r' })]])
+      sc.sync(m.values(), true)
+      for (let i = 0; i < 120; i++) { sc.tick(m, 100_000 + i * 100); sc.step(100) }
+      const hit = drawFrame(p, sc, m, t).find((h) => h.kind === 'session')!
+      return { hit, sig: sig(p.data) }
+    }
+    expect(at('TodoWrite', 0).hit.box.w).toBe(16)
+    expect(at('TodoWrite', 0).sig).not.toBe(at('TodoWrite', 160).sig)
+    expect(at('Read', 0).hit.box.w).toBe(14)
+  })
+})
+
+describe('light and shadow', () => {
+  const room = (minutes: number) => {
+    const p = new Painter(CANVAS_W, CANVAS_H)
+    drawRoom(p, lightAt(minutes))
+    return p.data
+  }
+  test('the default room is the daylight room', () => {
+    const p = new Painter(CANVAS_W, CANVAS_H)
+    drawRoom(p)
+    expect(p.data).toEqual(room(12 * 60))
+  })
+  test('the windows follow the day, the clock follows the minute', () => {
+    expect(sig(room(13 * 60))).not.toBe(sig(room(3 * 60)))
+    expect(sig(room(13 * 60))).not.toBe(sig(room(19 * 60 + 30)))
+    expect(sig(room(13 * 60))).toBe(sig(room(13 * 60)))
+    expect(sig(room(13 * 60))).not.toBe(sig(room(13 * 60 + 5)))
+  })
+  test('a night frame is darker than a day frame, but only when it is given the light', () => {
+    const s = sv(1, 0, { tool: 'Bash' })
+    const sc = new Scene()
+    const m = new Map([[1, s]])
+    sc.sync(m.values(), true)
+    const lum = (d: Uint8ClampedArray) => { let t = 0; for (let i = 0; i < d.length; i += 4) t += d[i] as number; return t }
+    const day = new Painter(CANVAS_W, CANVAS_H), night = new Painter(CANVAS_W, CANVAS_H), plain = new Painter(CANVAS_W, CANVAS_H)
+    drawRoom(day); drawFrame(day, sc, m, 0, new Map(), { light: lightAt(13 * 60) })
+    drawRoom(night, lightAt(3 * 60)); drawFrame(night, sc, m, 0, new Map(), { light: lightAt(3 * 60) })
+    drawRoom(plain); drawFrame(plain, sc, m, 0)
+    expect(lum(night.data)).toBeLessThan(lum(day.data) * 0.7)
+    expect(day.data).toEqual(plain.data)
+  })
+  test('an avatar casts a shadow on the floor that moves with it', () => {
+    const at2 = (gx: number, gy: number) => {
+      const p = new Painter(CANVAS_W, CANVAS_H)
+      drawRoom(p)
+      const sc = new Scene()
+      const m = new Map([[1, sv(1, 5)]])
+      sc.sync(m.values(), true)
+      const a = sc.actors.get(1)!
+      a.pos = { gx, gy }
+      drawFrame(p, sc, m, 0)
+      const empty = new Painter(CANVAS_W, CANVAS_H)
+      drawRoom(empty)
+      drawFrame(empty, new Scene(), new Map(), 0)
+      const [x, y] = at(gx, gy)
+      const i = ((Math.round(y) + 1) * p.w + Math.round(x)) * 4
+      return [p.data[i] as number, empty.data[i] as number]
+    }
+    const [withActor, without] = at2(8, 6.5)
+    expect(withActor).toBeLessThan(without)
+    const [elsewhere, elsewhereEmpty] = at2(11.5, 6.5)
+    expect(elsewhere).toBeLessThan(elsewhereEmpty)
+  })
+})
+
+describe('living desks', () => {
+  const frame = (views: SessionView[], now = 0, opts: Parameters<typeof drawFrame>[5] = {}) => {
+    const p = new Painter(CANVAS_W, CANVAS_H)
+    const sc = new Scene()
+    const m = new Map(views.map((v) => [v.pid, v]))
+    sc.sync(m.values(), true)
+    drawRoom(p)
+    drawFrame(p, sc, m, now, new Map(), opts)
+    return p
+  }
+  const has = (p: Painter, hex: string) => {
+    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16)
+    for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === r && p.data[i + 1] === g && p.data[i + 2] === b && p.data[i + 3] === 255) return true
+    return false
+  }
+  test('the monitor shows what the session is doing', () => {
+    const on = (over: Partial<SessionView>) => frame([sv(1, 0, { repo: 'r', ...over })])
+    expect(has(on({ status: 'working', tool: 'Bash' }), '#7dff9a')).toBe(true)
+    expect(has(on({ status: 'working', tool: 'Edit' }), '#7dd3fc')).toBe(true)
+    expect(has(on({ status: 'working', tool: 'Edit' }), '#7dff9a')).toBe(false)
+    expect(has(on({ status: 'working', tool: 'WebFetch' }), '#e9eef7')).toBe(true)
+    expect(has(on({ status: 'idle' }), '#8da2ff')).toBe(true)
+    expect(has(on({ status: 'idle' }), '#7dff9a')).toBe(false)
+    expect(has(frame([]), '#8da2ff')).toBe(false)
+    expect(has(on({ status: 'stale' }), '#8da2ff')).toBe(false)
+  })
+  test('a desk keeps its items, with or without a session', () => {
+    const seatWith = (item: string) => Array.from({ length: 16 }, (_, i) => i).find((i) => (deskItems(i) as string[]).includes(item))!
+    const paper = seatWith('paper')
+    const without = Array.from({ length: 16 }, (_, i) => i).find((i) => !(deskItems(i) as string[]).includes('paper'))!
+    expect(has(frame([sv(1, paper, { repo: 'r' })]), '#9a9aae')).toBe(true)
+    expect(has(frame([sv(1, without, { repo: 'r' })]), '#9a9aae')).toBe(true) // the other desks still have theirs
+    expect(has(frame([]), '#9a9aae')).toBe(true)
+  })
+  test('a lamp is lit at night and not by day', () => {
+    const night = { ...lightAt(3 * 60), mul: [1, 1, 1] as [number, number, number] } // no tint: the colours can be read back
+    expect(has(frame([], 0, { light: night }), '#fff3a0')).toBe(true)
+    expect(has(frame([], 0, { light: lightAt(13 * 60) }), '#fff3a0')).toBe(false)
+    expect(has(frame([], 0, { light: lightAt(13 * 60) }), '#f4c430')).toBe(true)
+  })
+  test('by night a typing avatar lights its face and its desk, by day nothing is added', () => {
+    const typist = [sv(1, 5, { repo: 'r', status: 'working', tool: 'Bash' })]
+    const noTint = (minutes: number) => ({ ...lightAt(minutes), mul: [1, 1, 1] as [number, number, number] })
+    const lit = frame(typist, 0, { light: noTint(3 * 60) }).data
+    const dark = frame(typist, 0, { light: { ...noTint(3 * 60), night: 0 } }).data
+    expect(lit).not.toEqual(dark)
+    expect(frame(typist, 0, { light: noTint(13 * 60) }).data).toEqual(dark)
+  })
+})
+
+describe('effects in the frame', () => {
+  test('a sparkle, a puff of smoke and confetti are drawn over the avatar they belong to', () => {
+    const s = sv(1, 0, { repo: 'r', status: 'idle' })
+    const draw = (effects?: Effects) => {
+      const p = new Painter(CANVAS_W, CANVAS_H)
+      const sc = new Scene()
+      const m = new Map([[1, s]])
+      sc.sync(m.values(), true)
+      drawFrame(p, sc, m, 100, new Map(), { effects })
+      let h = 0 // every byte: an effect is a handful of pixels
+      for (const b of p.data) h = (Math.imul(h, 31) + b) | 0
+      return h
+    }
+    const base = draw()
+    const spark = new Effects()
+    spark.observe(sv(1, 0, { status: 'working' }), s, 0, 0)
+    expect(draw(spark)).not.toBe(base)
+    const smoke = new Effects()
+    smoke.observe(sv(1, 0, { status: 'idle' }), sv(1, 0, { status: 'idle', lastToolFailedAt: 4 }), 0, 0)
+    expect(draw(smoke)).not.toBe(base)
+    const confetti = new Effects()
+    confetti.observe(sv(1, 0, { status: 'idle' }), sv(1, 0, { status: 'working' }), 0, 0)
+    confetti.observe(sv(1, 0, { status: 'working' }), s, 0, 11 * 60_000)
+    expect(draw(confetti)).not.toBe(base)
+    expect(draw(confetti)).not.toBe(draw(spark))
+    expect(draw(new Effects())).toBe(base)
+  })
+})
+
+describe('selection outline', () => {
+  test('the selected avatar gets a light outline, its subagents a dimmer one, the others none', () => {
+    const view = { ...sv(1, 0, { repo: 'r' }), agents: [{ id: 'a', type: 'Explore', desc: 'x', tool: 'Read', startedAt: 0 }] } as SessionView
+    const run = (selected: number | null) => {
+      const p = new Painter(CANVAS_W, CANVAS_H)
+      const sc = new Scene()
+      const m = new Map([[1, view]])
+      sc.sync(m.values(), true)
+      drawFrame(p, sc, m, 0, new Map(), { selected })
+      return p
+    }
+    const count = (p: Painter) => { let n = 0; for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === 0xff && p.data[i + 1] === 0xf3 && p.data[i + 2] === 0xa0) n++; return n }
+    expect(count(run(null))).toBe(0)
+    expect(count(run(2))).toBe(0)
+    expect(count(run(1))).toBeGreaterThan(15) // a seated avatar is half behind its desk
+  })
+})
```

- [ ] **Step 2: Run it, expect failures**

Run: `bun test web/sprites.spec.ts`
Expected: FAIL at import or at the first call: `lookOf` is no longer exported from `./sprites` (it now comes from `./look`), then `drawFrame` ignores `opts.light`, `opts.effects`, `opts.selected` (the groups `look by model`, `walk, back view, badge`, `light and shadow`, `living desks`, `effects in the frame`, `selection outline`).

### Task 17: `sprites.ts`

**Files:**
- Modify: `web/sprites.ts`

- [ ] **Step 1: Apply the patch**

`web/sprites.ts`:
```diff
--- a/web/sprites.ts
+++ b/web/sprites.ts
@@ -1,10 +1,20 @@
 // All pixel art, drawn by code into an RGBA buffer: room, furniture, avatars, bubbles, planes. Original sprites.
+import { fnv1a } from '../shared/hash'
 import type { AgentView, SessionView, Status } from '../shared/wire'
-import { blinking, dots, idleAct, keyLit, lean, pageFrame, phaseOf, poseOf, scroll, sipping, steam, typingHand, waveHand, type Pose } from './anim'
+import { blinking, dots, gaitOf, idleAct, keyLit, lean, pageFrame, phaseOf, phaseOfKey, poseOf, scroll, sipping, steam, typingHand, waveHand, type Pose } from './anim'
+import { avatarRows, miniRows } from './art'
+import { handAngles } from './clock'
+import { DAY_LIGHT, lit, mixHex, moonT, sunT, type Light } from './daycycle'
 import { at, type P } from './proj'
+import { islandOf } from '../shared/wire'
+import { deskItem, deskItems, screen, screenMode, type DeskItem, type ScreenMode } from './desk'
+import { drawEffect, type Effects } from './effects'
+import { glow, tint } from './light'
 import { DESKS, ISLAND_RECTS, ORIGIN, RD, RW, rugColor, rugRepos, seatSpots, WALL } from './layout'
-import { FLIGHT_MS, type Scene, type Walker } from './scene'
-import { SPOTS } from './spots'
+import { facingOf } from './facing'
+import { lookOf, type Look } from './look'
+import { FLIGHT_MS, type Actor, type Scene } from './scene'
+import { applyMask, avatarShadow, buildMask, type Mask } from './shadows'
 
 export const INK = '#1c1a24'
 const C = {
@@ -125,7 +135,53 @@
 }
 
 // ---------- room (static) ----------
-export function drawRoom(p: Painter): void {
+const WINDOWS = [[1.4, 3.2], [4.6, 6.4], [7.6, 9.0]] as const
+const WIN_Z0 = 16
+const WIN_Z1 = 38
+// The height on the right wall of the screen pixel (x, y): the wall is the plane gy = 0.
+const winZ = (x: number, y: number): number => ORIGIN.y + ((x - ORIGIN.x) / 12) * 6 - y
+function inWindow(x: number, y: number): boolean {
+  const gx = (x - ORIGIN.x) / 12
+  const z = winZ(x, y)
+  if (z < WIN_Z0 || z > WIN_Z1) return false
+  for (const [a, b] of WINDOWS) if (gx >= a && gx <= b) return true
+  return false
+}
+
+// What shows in the windows: the sun or the moon on their arc across the wall (hidden between two windows), stars by night, clouds by day.
+function windowSky(p: Painter, light: Light): void {
+  const dot = (x: number, y: number, c: string) => { if (inWindow(x, y)) p.px(x, y, c) }
+  const body = (t: number, c: string, bite: boolean) => {
+    const [bx, by] = at(1.4 + t * 7.6, 0, 24 + 9 * Math.sin(Math.PI * t))
+    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
+      if (x * x + y * y > 9 + 1) continue
+      if (bite && (x - 2) ** 2 + (y + 1) ** 2 <= 6) continue
+      dot(Math.round(bx) + x, Math.round(by) + y, c)
+    }
+  }
+  const sun = sunT(light.minutes), moon = moonT(light.minutes)
+  if (sun !== null) body(sun, lit('#fff2a0', light.mul), false)
+  if (moon !== null) body(moon, lit('#f4f1d0', light.mul), true)
+  if (light.night > 0.45) {
+    const n = Math.ceil(light.night * 4)
+    for (const [a, b] of WINDOWS) {
+      for (let i = 0; i < n; i++) {
+        const h = fnv1a(`star:${a}:${i}`)
+        const [x, y] = at(a + (b - a) * ((h % 100) / 100), 0, WIN_Z0 + 3 + ((h >>> 8) % (WIN_Z1 - WIN_Z0 - 6)))
+        dot(Math.round(x), Math.round(y), lit('#ffffff', light.mul))
+      }
+    }
+  }
+  if (light.night < 0.6) {
+    const c = lit(mixHex('#ffffff', light.bottom, light.night), light.mul)
+    for (const u of [2.2, 5.6, 8.4]) {
+      const [x, y] = at(u, 0, 32)
+      for (const [dx, dy, len] of [[-3, 0, 7], [-2, -1, 4], [-4, 1, 9]] as const) for (let i = 0; i < len; i++) dot(Math.round(x) + dx + i, Math.round(y) + dy, c)
+    }
+  }
+}
+
+export function drawRoom(p: Painter, light: Light = DAY_LIGHT): void {
   const fA = at(0, 0), fB = at(RW, 0), fC = at(RW, RD), fD = at(0, RD)
   p.fillPoly([fD, fC, [fC[0], fC[1] + 6], [fD[0], fD[1] + 6]], C.slabL)
   p.fillPoly([fC, fB, [fB[0], fB[1] + 6], [fC[0], fC[1] + 6]], C.slabR)
@@ -143,11 +199,15 @@
   p.fillPoly([at(0, 0), at(0, RD), at(0, RD, 3), at(0, 0, 3)], C.base)
   p.fillPoly([at(0, 0), at(RW, 0), at(RW, 0, 3), at(0, 0, 3)], C.base)
 
-  for (const [a, b] of [[1.4, 3.2], [4.6, 6.4], [7.6, 9.0]]) {
-    const w: P[] = [at(a, 0, 16), at(b, 0, 16), at(b, 0, 38), at(a, 0, 38)]
-    p.fillPoly(w, C.glass)
+  const grad = Array.from({ length: WIN_Z1 - WIN_Z0 + 1 }, (_, i) => lit(mixHex(light.top, light.bottom, i / (WIN_Z1 - WIN_Z0)), light.mul))
+  for (const [a, b] of WINDOWS) {
+    p.fillPoly([at(a, 0, WIN_Z0), at(b, 0, WIN_Z0), at(b, 0, WIN_Z1), at(a, 0, WIN_Z1)], (x, y) => grad[Math.max(0, Math.min(grad.length - 1, Math.round(WIN_Z1 - winZ(x, y))))] as string)
+  }
+  windowSky(p, light)
+  for (const [a, b] of WINDOWS) {
+    const w: P[] = [at(a, 0, WIN_Z0), at(b, 0, WIN_Z0), at(b, 0, WIN_Z1), at(a, 0, WIN_Z1)]
     p.line(...at(a + 0.3, 0, 36), ...at(a + 0.9, 0, 24), C.glassHi)
-    p.line(...at((a + b) / 2, 0, 16), ...at((a + b) / 2, 0, 38), C.frame)
+    p.line(...at((a + b) / 2, 0, WIN_Z0), ...at((a + b) / 2, 0, WIN_Z1), C.frame)
     p.line(...at(a, 0, 27), ...at(b, 0, 27), C.frame)
     p.strokePoly(w, C.frame)
     p.line(...at(a, 0, 15), ...at(b, 0, 15), C.trimd)
@@ -175,8 +235,9 @@
   const c = at(0, 4.5, 33)
   for (let a = 0; a < 6.28; a += 0.2) p.px(c[0] + Math.cos(a) * 4, c[1] + Math.sin(a) * 4, INK)
   p.fillPoly([[c[0] - 3, c[1] - 2], [c[0] + 3, c[1] - 2], [c[0] + 3, c[1] + 3], [c[0] - 3, c[1] + 3]], '#fffdf3')
-  p.line(c[0], c[1], c[0], c[1] - 3, INK)
-  p.line(c[0], c[1], c[0] + 2, c[1], INK)
+  const hands = handAngles(light.minutes)
+  p.line(c[0], c[1], c[0] + Math.sin(hands.minute) * 3, c[1] - Math.cos(hands.minute) * 3, INK)
+  p.line(c[0], c[1], c[0] + Math.sin(hands.hour) * 2, c[1] - Math.cos(hands.hour) * 2, '#c0392b')
 
   p.fillPoly([at(0, 0, WALL), at(0, RD, WALL), at(-0.35, RD, WALL), at(-0.35, -0.35, WALL), at(0, -0.35, WALL)], C.trim)
   p.fillPoly([at(0, 0, WALL), at(RW, 0, WALL), at(RW, -0.35, WALL), at(0, -0.35, WALL)], C.trim)
@@ -206,16 +267,23 @@
 }
 
 // ---------- furniture ----------
-function desk(p: Painter, gx: number, gy: number, t: number | null = null, skin = ''): void {
+const SEAT_ITEMS = DESKS.map((_, i) => deskItems(i))
+type DeskState = { seat: number; mode: ScreenMode; clock: number; night: boolean; typing: { t: number; skin: string } | null }
+
+function desk(p: Painter, gx: number, gy: number, o: DeskState): void {
+  const items = SEAT_ITEMS[o.seat] as DeskItem[]
   for (const [lx, ly] of [[0.05, 0.75], [1.8, 0.75], [1.8, 0.05]]) p.box(gx + lx, gy + ly, 0.15, 0.15, 0, 9, C.leg, C.leg, C.leg)
   p.box(gx, gy, 2, 0.95, 9, 3, C.deskTop, C.deskL, C.deskR)
+  p.box(gx + 0.2, gy + 0.15, 0.6, 0.22, 12, 1, '#e8e6ef', '#a9a7b4', '#8d8b98')
+  if (items.includes('lamp')) deskItem(p, gx, gy, 'lamp', o.seat, o.night)
   p.box(gx + 1.5, gy + 0.12, 0.45, 0.25, 12, 1, C.monL, C.monL, C.monR)
   p.box(gx + 1.65, gy + 0.2, 0.15, 0.1, 13, 3, C.mon, C.mon, C.monR)
   p.box(gx + 1.45, gy + 0.15, 0.55, 0.12, 16, 8, C.monL, C.mon, C.monR)
-  p.box(gx + 0.2, gy + 0.15, 0.6, 0.22, 12, 1, '#e8e6ef', '#a9a7b4', '#8d8b98')
-  p.box(gx + 1.0, gy + 0.6, 0.18, 0.18, 12, 4, '#ffffff', '#e24b4b', '#c23a3a')
-  if (t === null) return
+  screen(p, gx, gy, o.mode, o.clock)
+  for (const it of items) if (it !== 'lamp') deskItem(p, gx, gy, it, o.seat, o.night)
+  if (!o.typing) return
   // the typist's forearms come from behind the monitor side of the desk: the hands hover over the back of the keyboard, one up while the other is down
+  const { t, skin } = o.typing
   const f = typingHand(t)
   for (const [u, up] of [[0.33, f === 0], [0.68, f === 1]] as const) {
     const [hx, hy] = at(gx + u, gy + 0.1, 14)
@@ -229,12 +297,6 @@
     const [x, y] = at(gx + 0.25 + lit * 0.09, gy + 0.22, 13)
     p.px(x, y, GOLD)
   }
-  const sc = scroll(t)
-  for (let i = 0; i < 3; i++) {
-    const z = 17 + ((i * 2 + sc) % 6)
-    const a = at(gx + 1.55, gy + 0.27, z), b = at(gx + 1.75 + (i % 2) * 0.1, gy + 0.27, z)
-    p.line(a[0], a[1], b[0], b[1], '#7dff9a')
-  }
 }
 
 function plant(p: Painter, gx: number, gy: number, big: boolean): void {
@@ -288,44 +350,57 @@
 ]
 
 // ---------- characters ----------
-const AV = [
-  '....OOOOOO....', '...OHHHHHHO...', '..OHHHHHHHHO..', '.OHHHHHHHHHhO.', '.OHHSSSSSSHhO.', '.OHSSSSSSSShO.',
-  '.OSSESSSSESsO.', '.OSSESSSSESsO.', '.OSSSSSSSSSsO.', '.OsSSSSmmSSsO.', '..OsSSSSSSsO..', '...OOsSSsOO...',
-  '..OTTTSSTTTO..', '.OTTTTTTTTTtO.', '.OTTTTTTTTTtO.', 'OSOTTTTTTTtOSO', 'OSOTTTTTTTtOSO', 'OsOTTTTTTTtOsO',
-  '.OOPPPPPPPPOO.', '..OPPPPPPPPO..', '..OPPPPOPPPO..', '..OPPPO.OPPO..', '..OPPPO.OPPO..', '..OBBBO.OBBO..',
-  '.OBBBBO.OBBBO.', '.OOOOOO.OOOOO.',
-]
-const MINI = [
-  '..OOOOOO..', '.OHHHHHHO.', 'OHHHHHHHhO', 'OHSSSSSShO', 'OSESSSSESO', 'OSSSSSSSsO', '.OsSmmSsO.', '..OOSSOO..',
-  '.OTTTTTTO.', 'OSTTTTTtSO', 'OSTTTTTtSO', '.OPPPPPPO.', '.OPPOOPPO.', '.OPO..OPO.', '.OBO..OBO.', '.OOO..OOO.',
-]
+export type Box = { x: number; y: number; w: number; h: number }
 
-export type Look = { hair: string; skin: string; shirt: string; pants?: string }
-const HAIR = ['#2b1d14', '#e8c547', '#7a4bd1', '#c2452d', '#eeeeee', '#3b2a20', '#1f6fb2', '#e07bd1']
-const SKIN = ['#f3cfa6', '#d9a06e', '#9a6440', '#f0c094']
-const SHIRT = ['#3d7be0', '#e64c3c', '#3cb371', '#f4c430', '#e07bd1', '#ff8c2b', '#2ec4b6', '#8a5cc4']
-
-export function lookOf(pid: number): Look {
-  const h = Math.imul(pid, 2654435761) >>> 0
-  return { hair: HAIR[h % HAIR.length], skin: SKIN[(h >>> 8) % SKIN.length], shirt: SHIRT[(h >>> 16) % SHIRT.length] }
+const PALS = new WeakMap<Look, Record<string, string>>()
+function palOf(look: Look): Record<string, string> {
+  let pal = PALS.get(look)
+  if (!pal) {
+    pal = {
+      O: INK, E: INK, H: look.hair, h: shade(look.hair, 0.75), S: look.skin, s: shade(look.skin, 0.85), m: shade(look.skin, 0.7),
+      T: look.shirt, t: shade(look.shirt, 0.78), P: look.pants ?? '#34406a', B: '#2a2a33',
+      A: look.accent, a: shade(look.accent, 0.75), K: '#3a3d4a', W: '#ffffff', U: '#f1e7cf', D: shade(look.hair, 0.6), L: '#bfe9ff',
+    }
+    PALS.set(look, pal)
+  }
+  return pal
 }
 
-export type Box = { x: number; y: number; w: number; h: number }
+const MINIS = new WeakMap<Look, Look>()
+// A subagent wears the look of its agent id with darker pants: one object per look, so its palette is cached too.
+const miniLook = (look: Look): Look => {
+  let m = MINIS.get(look)
+  if (!m) { m = { ...look, pants: '#4a4f63' }; MINIS.set(look, m) }
+  return m
+}
 
-export function sprite(p: Painter, rows: string[], fx: number, fy: number, look: Look, raise = false, flip = false, hand: 0 | 1 = 0, stretch = false): Box {
-  const pal: Record<string, string> = {
-    O: INK, E: INK, H: look.hair, h: shade(look.hair, 0.75), S: look.skin, s: shade(look.skin, 0.85), m: shade(look.skin, 0.7),
-    T: look.shirt, t: shade(look.shirt, 0.78), P: look.pants ?? '#34406a', B: '#2a2a33',
-  }
-  const w = rows[0].length, h = rows.length
+export function sprite(p: Painter, rows: string[], fx: number, fy: number, look: Look, raise = false, flip = false, hand: 0 | 1 = 0, stretch = false, halo = '', haloAlpha = 1): Box {
+  const pal = palOf(look)
+  const w = (rows[0] as string).length, h = rows.length
   // A raised hand or a stretch takes the arm off the side: the overlay draws it up in the air instead.
   const lift = (r: string, i: number, both: boolean) => {
     if (i === 18) return `${both ? `${r[0]}.${r.slice(2, 12)}` : r.slice(0, 12)}${r.slice(12).replace('O', '.')}` // the bottom of the arm's outline goes with it
     return i >= 15 && i <= 17 ? `${both ? '..O' : r.slice(0, 3)}${r.slice(3, 11)}O..` : r
   }
-  const rs = raise || stretch ? rows.map((r, i) => lift(r, i, stretch)) : rows
   const x0 = Math.round(fx - w / 2), y0 = Math.round(fy - h + 1)
-  rs.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') p.px(x0 + (flip ? w - 1 - x : x), y0 + y, pal[ch]) }))
+  const arms = (raise || stretch) && h === 26
+  if (halo) { // the selection outline: one pixel around every filled cell, under the sprite
+    const a = p.alpha
+    p.alpha = haloAlpha
+    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
+      if ((rows[y] as string)[x] === '.') continue
+      const dx = x0 + (flip ? w - 1 - x : x), dy = y0 + y
+      p.px(dx - 1, dy, halo); p.px(dx + 1, dy, halo); p.px(dx, dy - 1, halo); p.px(dx, dy + 1, halo)
+    }
+    p.alpha = a
+  }
+  for (let y = 0; y < h; y++) {
+    const r = arms ? lift(rows[y] as string, y, stretch) : (rows[y] as string)
+    for (let x = 0; x < w; x++) {
+      const ch = r[x] as string
+      if (ch !== '.') p.px(x0 + (flip ? w - 1 - x : x), y0 + y, pal[ch] as string)
+    }
+  }
   if (raise) {
     for (let y = 7; y <= 15; y++) { p.px(x0 + 12, y0 + y, INK); p.px(x0 + 13, y0 + y, look.skin); p.px(x0 + 14, y0 + y, INK) }
     const sx = hand === 1 ? -1 : 0 // the hand tilts toward the body on the second frame, staying inside the box
@@ -388,7 +463,8 @@
 }
 
 // Frame-dependent pixels drawn over the base avatar. x0,y0 is the sprite's top-left, flip mirrors it like the sprite.
-export function overlay(p: Painter, pose: Pose, t: number, x0: number, y0: number, look: Look, flip: boolean): void {
+export function overlay(p: Painter, pose: Pose, t: number, x0: number, y0: number, look: Look, flip: boolean, back = false): void {
+  if (back) return // seen from behind there is no face and no hand in front of the body: writing on the board is the raised arm of the sprite itself
   const q = (dx: number, dy: number, c: string) => p.px(x0 + (flip ? 13 - dx : dx), y0 + dy, c)
   const skin = look.skin
   const eyes = (shift: number) => {
@@ -466,6 +542,13 @@
   return ''
 }
 
+// A subagent wears a badge on its chest in the colour of its session's rug: a 4 by 3 patch, outlined so it shows on a top of any colour.
+function chestBadge(p: Painter, x0: number, y0: number, c: string): void {
+  for (let x = 3; x <= 6; x++) p.px(x0 + x, y0 + 8, INK)
+  for (let y = 9; y <= 10; y++) { p.px(x0 + 3, y0 + y, INK); p.px(x0 + 6, y0 + y, INK); p.px(x0 + 4, y0 + y, c); p.px(x0 + 5, y0 + y, c) }
+}
+const rugColorOf = (repo: string | null | undefined): string | null => (repo ? rugColor(repo) : null)
+
 function plane(p: Painter, x: number, y: number, left: boolean): void {
   const rows = ['O.......', 'OWO.....', 'OWWOO...', 'OWWWWOO.', 'OWWwwwwO', 'OWwwOO..', 'OwO.....', 'O.......']
   rows.forEach((r, yy) => [...r].forEach((ch, xx) => { if (ch !== '.') p.px(x + (left ? 7 - xx : xx), y + yy, ch === 'O' ? INK : ch === 'W' ? '#ffffff' : '#c9d6e8') }))
@@ -476,46 +559,77 @@
 
 export type Hit = { key: string; pid: number; box: Box; label: { x: number; y: number }; name: string; kind: 'session' | 'agent'; status: Status; task?: string }
 
-// The sprite is a single front view: facing is a mirror. Walking, it faces where it goes; standing at a spot, the furniture.
-function faceFlip(w: Pick<Walker, 'pos' | 'path' | 'spot'>): boolean {
-  const next = w.path[0]
-  if (next !== undefined) return next.gx - w.pos.gx - (next.gy - w.pos.gy) < 0
-  return w.spot !== null ? (SPOTS[w.spot] as (typeof SPOTS)[number]).flip : false
+let mask: Mask | null = null // the furniture's shadows, baked on first use
+export type FrameOpts = { light?: Light; effects?: Effects; selected?: number | null }
+export const HALO = '#fff3a0'
+
+// By night the monitor of a typist lights the face and the desk, and a lit lamp the desk top. Drawn after the tint, so it stays bright.
+function nightLights(p: Painter, typists: Map<number, Actor>, night: number): void {
+  for (const [seat, a] of typists) {
+    const d = DESKS[seat] as (typeof DESKS)[number]
+    const [fx, fy] = at(a.pos.gx, a.pos.gy)
+    glow(p, fx, fy - 17, 5, 5, '#8fd8ff', 0.16 * night)
+    glow(p, ...at(d.gx + 0.8, d.gy + 0.45, 12), 11, 4, '#8fd8ff', 0.14 * night)
+  }
+  SEAT_ITEMS.forEach((its, seat) => {
+    if (!its.includes('lamp')) return
+    const d = DESKS[seat] as (typeof DESKS)[number]
+    glow(p, ...at(d.gx + 1.04, d.gy + 0.45, 12), 12, 5, '#ffd27a', 0.22 * night)
+  })
 }
 
-export function drawFrame(p: Painter, scene: Scene, sessions: Map<number, SessionView>, now: number, names: ReadonlyMap<number, string> = new Map()): Hit[] {
+export function drawFrame(p: Painter, scene: Scene, sessions: Map<number, SessionView>, now: number, names: ReadonlyMap<number, string> = new Map(), opts: FrameOpts = {}): Hit[] {
   const items: Item[] = []
   const overlays: (() => void)[] = []
   const hits: Hit[] = []
-  drawRugs(p, rugRepos(sessions.values()))
-  const typists = new Map<number, number>() // seat -> pid of whoever types at that desk
+  const repos = rugRepos(sessions.values())
+  drawRugs(p, repos)
+  applyMask(p, (mask ??= buildMask()))
+  const typists = new Map<number, Actor>() // seat -> whoever types at that desk
   let sipper = false
   for (const a of scene.actors.values()) {
     const s = sessions.get(a.pid)
     if (!s || s.seat === null || a.path.length > 0 || a.leaving) continue
     if (a.place === 'coffee') sipper = true
-    if (a.place === 'desk' && poseOf({ status: s.status, tool: s.tool, place: a.place, walking: false }) === 'type') typists.set(s.seat, a.pid)
+    if (a.place === 'desk' && poseOf({ status: s.status, tool: s.tool, place: a.place, walking: false }) === 'type') typists.set(s.seat, a)
   }
-  DESKS.forEach((d, i) => items.push({ depth: deskDepth(d), draw: () => { const pid = typists.get(i); if (pid === undefined) desk(p, d.gx, d.gy); else desk(p, d.gx, d.gy, now + phaseOf(pid), lookOf(pid).skin) } }))
+  const bySeat = new Map<number, SessionView>()
+  for (const s of sessions.values()) if (s.seat !== null) bySeat.set(s.seat, s)
+  const night = opts.light?.night ?? 0
+  DESKS.forEach((d, i) => items.push({ depth: deskDepth(d), draw: () => {
+    const typist = typists.get(i)
+    const s = bySeat.get(i)
+    desk(p, d.gx, d.gy, {
+      seat: i, mode: screenMode(s), clock: now + (s ? phaseOf(s.pid) : 0), night: night > 0.35,
+      typing: typist === undefined ? null : { t: now + phaseOf(typist.pid), skin: lookOf(typist.key, typist.family).skin },
+    })
+  } }))
   for (const make of DECOR) items.push(make(p, sipper ? steam(now) : null))
   for (const a of scene.actors.values()) {
     const s = sessions.get(a.pid)
-    const look = lookOf(a.pid)
+    const look = lookOf(a.key, a.family)
     const status: Status = s?.status ?? 'idle'
     const walking = a.path.length > 0
-    const flip = faceFlip(a)
+    const { flip, back } = facingOf(a)
+    avatarShadow(p, ...at(a.pos.gx, a.pos.gy), 6, 2)
     items.push({ depth: a.pos.gx + a.pos.gy, draw: () => {
       const [fx, fy] = at(a.pos.gx, a.pos.gy)
       if (status === 'stale') { p.alpha = 0.55; p.grey = true }
       const t = now + phaseOf(a.pid)
       const pose = poseOf({ status, tool: s?.tool, place: a.place, walking })
       const lx = pose === 'web' ? lean(t) * (flip ? -1 : 1) : 0
-      const bob = walking ? Math.floor(now / 150) % 2 : 0
-      const box = sprite(p, AV, fx + lx, fy - bob, look, pose === 'wave', flip, waveHand(t), pose === 'idle' && idleAct(t) === 'stretch')
-      overlay(p, pose, t, box.x, box.y, look, flip)
+      const rows = avatarRows(look, back ? 'back' : 'front', walking ? gaitOf(t) : 'stand')
+      const writing = pose === 'type' && back
+      const box = sprite(p, rows, fx + lx, fy, look, pose === 'wave' || writing, flip, writing ? typingHand(t) : waveHand(t), pose === 'idle' && idleAct(t) === 'stretch', opts.selected === a.pid ? HALO : '', 1)
+      overlay(p, pose, t, box.x, box.y, look, flip, back)
       p.alpha = 1
       p.grey = false
       hits.push({ key: `session:${a.pid}`, pid: a.pid, box, label: { x: fx + 5, y: box.y - 1 }, name: names.get(a.pid) ?? s?.displayName ?? '', kind: 'session', status })
+      const eff = opts.effects?.of(a.pid, now)
+      if (eff && s) {
+        if (eff.kind !== 'smoke') overlays.push(() => drawEffect(p, eff.kind, eff.age, box.x + 7, box.y))
+        else if (s.seat !== null) { const d = DESKS[s.seat] as (typeof DESKS)[number]; const [mx, my] = at(d.gx + 1.7, d.gy + 0.2, 26); overlays.push(() => drawEffect(p, 'smoke', eff.age, mx, my)) }
+      }
       if (walking || !s) return
       if (status === 'working') { const g = s.tool ? glyphOf(s.tool) : `think${dots(t)}`; overlays.push(() => bubble(p, fx + 10, box.y + 2, g)) }
       if (status === 'waiting_perm' && Math.floor(now / 400) % 3 !== 2) overlays.push(() => bubble(p, fx + 13, box.y - 1, 'bang', '#ff9a1f', INK, '#ffffff'))
@@ -526,13 +640,18 @@
     const s = sessions.get(h.pid)
     const ag: AgentView | undefined = s?.agents.find((x) => x.id === h.agentId) ?? (h.leaving ? { id: h.agentId, type: h.type, desc: '', startedAt: 0 } : undefined)
     if (!ag || (!s && !h.leaving)) continue
-    const look = lookOf(h.pid)
+    const look = miniLook(lookOf(h.agentId, h.family))
+    const { flip, back } = facingOf(h)
+    const walking = h.path.length > 0
+    avatarShadow(p, ...at(h.pos.gx, h.pos.gy), 4, 1.5)
+    const badge = s && s.seat !== null ? rugColorOf(repos[islandOf(s.seat)]) ?? look.shirt : look.shirt
     // The left-side spots sort before their own desk: at home, a subagent is drawn just after the desk so its top cannot cover it.
     const desk = s && s.seat !== null && h.place === 'desk' ? (DESKS[s.seat] as (typeof DESKS)[number]) : null
     const depth = desk ? Math.max(h.pos.gx + h.pos.gy, deskDepth(desk) + 0.01) : h.pos.gx + h.pos.gy
     items.push({ depth, draw: () => {
       const [x, y] = at(h.pos.gx, h.pos.gy)
-      const box = sprite(p, MINI, x, y, { ...look, pants: '#4a4f63' })
+      const box = sprite(p, miniRows(back ? 'back' : 'front', walking ? gaitOf(now + phaseOfKey(h.agentId)) : 'stand'), x, y, look, false, flip, 0, false, opts.selected === h.pid ? HALO : '', 0.55)
+      chestBadge(p, box.x, box.y, badge)
       const kind = kindOf(ag.type)
       accessory(p, kind, box.x + box.w - 1, box.y + 8)
       if (kind) box.w += 4
@@ -541,6 +660,10 @@
     } })
   }
   items.sort((a, b) => a.depth - b.depth).forEach((i) => i.draw())
+  if (opts.light) {
+    tint(p, opts.light.mul)
+    if (night > 0.35) nightLights(p, typists, night)
+  }
   overlays.forEach((f) => f())
   for (const f of scene.flights) {
     if (now - f.t0 > FLIGHT_MS) continue
```

- [ ] **Step 2: Run the page tests, expect pass**

Run: `bun test daemon shared web`
Expected: `0 fail`.

- [ ] **Step 3: Commit**

Commit in the public repo, on `feat/openspace`, **locally only** (every push there is public). Conventional Commit, scope `openspace`, no ticket id, no trailer or attribution line of any kind.

```bash
cd ~/ghq/github.com/hokanosekai/openspace
git add web/sprites.ts web/sprites.spec.ts
git commit -m "feat(openspace): draw looks, light, shadows, desks and effects in the room"
```

### Task 18: `main.ts`, `index.html`, `style.css`

**Files:**
- Modify: `web/main.ts`, `web/index.html`, `web/style.css`

- [ ] **Step 1: Apply the patch**

`web/main.ts`:
```diff
--- a/web/main.ts
+++ b/web/main.ts
@@ -1,12 +1,18 @@
 // Page glue: state from the daemon, the render loop, labels, selection and the HUD.
 import { Pseudos } from '../shared/pseudo'
 import type { Patch, SessionView } from '../shared/wire'
+import { minutesOf, parseTimeParam } from './clock'
+import { lightAt, lightKey, phaseNow, type Phase } from './daycycle'
+import { Effects } from './effects'
+import { drawIcon, iconFor } from './icons'
+import { labelVisible, pickHit } from './labels'
 import { fitScale } from './iso'
 import { CANVAS_H, CANVAS_W, DOOR_POS, seatSpots, type GridPt } from './layout'
 import { renderPanel } from './panel'
 import { Scene } from './scene'
 import { placeBubbles, type Rect } from './place'
 import { drawFrame, drawRoom, Painter, type Hit } from './sprites'
+import { drawSky } from './sky'
 import { clip } from './text'
 
 const sessions = new Map<number, SessionView>()
@@ -18,6 +24,13 @@
 let selected: number | null = null
 let scale = 3
 let hits: Hit[] = []
+const effects = new Effects()
+let hover: { key: string; kind: 'session' | 'agent'; pid: number } | null = null
+let alt = false
+let phase: Phase | null = null
+const phaseChip = document.getElementById('c-phase') as HTMLElement
+const phaseIcon = (document.getElementById('phase-icon') as HTMLCanvasElement).getContext('2d') as CanvasRenderingContext2D
+const PHASE_NAME: Record<Phase, string> = { night: 'night', dawn: 'dawn', day: 'day', dusk: 'dusk' }
 
 const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
 const stage = $<HTMLDivElement>('stage')
@@ -29,17 +42,61 @@
 canvas.height = CANVAS_H
 const ctx = canvas.getContext('2d')!
 const painter = new Painter(CANVAS_W, CANVAS_H)
-drawRoom(painter)
-const background = painter.data.slice()
+const background = new Uint8ClampedArray(painter.data.length)
+const skyCanvas = $<HTMLCanvasElement>('sky')
+const skyCtx = skyCanvas.getContext('2d')!
+let skyPainter = new Painter(1, 1)
+
+// ?time=HH:MM fixes the hour of the page (sky, tint, clock). Page only: the daemon never sees it.
+const fixedMinutes = parseTimeParam(new URLSearchParams(location.search).get('time'))
+const minutesNow = (): number => fixedMinutes ?? minutesOf(new Date())
+let light = lightAt(minutesNow())
+let lightK = lightKey(minutesNow())
+let lastMinute = minutesNow()
+
+// The sky behind the room is as big as the page, in the room's own pixels, and is drawn only when the light changes or the page is resized.
+function paintSky(): void {
+  const w = Math.ceil(innerWidth / scale), h = Math.ceil(innerHeight / scale)
+  if (skyPainter.w !== w || skyPainter.h !== h) {
+    skyPainter = new Painter(w, h)
+    skyCanvas.width = w
+    skyCanvas.height = h
+    skyCanvas.style.width = `${w * scale}px`
+    skyCanvas.style.height = `${h * scale}px`
+  }
+  drawSky(skyPainter, light)
+  skyCtx.putImageData(new ImageData(skyPainter.data, w, h), 0, 0)
+}
+// The room's windows and clock are baked into `background`: redone when the light changes and at each minute, never per frame.
+function bakeRoom(): void {
+  painter.data.fill(0)
+  drawRoom(painter, light)
+  background.set(painter.data)
+}
+bakeRoom()
 
 function resize(): void {
   scale = fitScale(stage.clientWidth, stage.clientHeight, CANVAS_W, CANVAS_H)
   wrap.style.width = `${CANVAS_W * scale}px`
   wrap.style.height = `${CANVAS_H * scale}px`
+  paintSky()
 }
 addEventListener('resize', resize)
 resize()
 
+function tickLight(): void {
+  const m = minutesNow()
+  if (m === lastMinute) return
+  lastMinute = m
+  const k = lightKey(m)
+  light = lightAt(m)
+  bakeRoom()
+  if (k !== lightK) {
+    lightK = k
+    paintSky()
+  }
+}
+
 const nameOf = (pid: number): string => names.get(pid) ?? sessions.get(pid)?.displayName ?? ''
 const rename = (): void => {
   names = pseudos.assign(sessions.values())
@@ -80,9 +137,12 @@
 }
 
 function apply(p: Patch): void {
-  if (p.kind === 'session') sessions.set(p.session.pid, p.session)
-  else if (p.kind === 'removed') {
+  if (p.kind === 'session') {
+    effects.observe(sessions.get(p.session.pid), p.session, performance.now(), Date.now())
+    sessions.set(p.session.pid, p.session)
+  } else if (p.kind === 'removed') {
     sessions.delete(p.pid)
+    effects.forget(p.pid)
     if (selected === p.pid) select(null)
   } else scene.addFlight(posOf(p.flight.from), p.flight.to === null ? DOOR_POS : posOf(p.flight.to), performance.now())
   rename()
@@ -175,6 +235,7 @@
   const fixed: HTMLSpanElement[] = []
   const bubbles: { el: HTMLSpanElement; top: number }[] = []
   for (const h of hits) {
+    if (!labelVisible({ key: h.key, kind: h.kind, pid: h.pid, status: h.status }, { selected, hover, alt })) continue
     fixed.push(tag(h.key, h.name, `tag ${h.kind}${h.kind === 'session' && h.pid === selected ? ' picked' : ''}${h.status === 'stale' ? ' stale' : ''}`, h.label.x * scale, h.label.y * scale))
     if (h.kind === 'agent' && h.task) {
       const top = h.label.y * scale - 26
@@ -198,14 +259,30 @@
 }
 
 canvas.addEventListener('click', (ev) => {
-  const x = ev.offsetX / scale
-  const y = ev.offsetY / scale
-  const hit = [...hits].reverse().find((h) => x >= h.box.x && x < h.box.x + h.box.w && y >= h.box.y && y < h.box.y + h.box.h)
+  const hit = pickHit(hits, ev.offsetX / scale, ev.offsetY / scale)
   select(hit ? hit.pid : null)
 })
+canvas.addEventListener('mousemove', (ev) => {
+  const h = pickHit(hits, ev.offsetX / scale, ev.offsetY / scale)
+  hover = h ? { key: h.key, kind: h.kind, pid: h.pid } : null
+})
+canvas.addEventListener('mouseleave', () => { hover = null })
 addEventListener('keydown', (ev) => {
   if (ev.key === 'Escape' && selected !== null) select(null)
+  if (ev.key === 'Alt') alt = true
 })
+addEventListener('keyup', (ev) => { if (ev.key === 'Alt') alt = false })
+addEventListener('blur', () => { alt = false })
+
+function tickPhase(): void {
+  const ph = phaseNow(minutesNow())
+  if (ph === phase) return
+  phase = ph
+  drawIcon(phaseIcon, iconFor(ph))
+  phaseChip.title = PHASE_NAME[ph]
+  ;(document.getElementById('phase-text') as HTMLElement).textContent = PHASE_NAME[ph]
+  phaseChip.hidden = false
+}
 
 let last = performance.now()
 setInterval(() => {
@@ -213,9 +290,12 @@
   scene.tick(sessions, Date.now(), now)
   scene.step(now - last)
   scene.prune(now)
+  effects.prune(now)
   last = now
+  tickLight()
+  tickPhase()
   painter.data.set(background)
-  hits = drawFrame(painter, scene, sessions, now, names)
+  hits = drawFrame(painter, scene, sessions, now, names, { light, effects, selected })
   ctx.putImageData(new ImageData(painter.data, CANVAS_W, CANVAS_H), 0, 0)
   renderLabels()
 }, 100)
```

`web/index.html`:
```diff
--- a/web/index.html
+++ b/web/index.html
@@ -7,6 +7,7 @@
 <link rel="stylesheet" href="/style.css">
 </head>
 <body>
+<canvas id="sky" aria-hidden="true"></canvas>
 <div id="stage">
   <div id="room-wrap">
     <canvas id="room" aria-label="Isometric office of the Claude Code sessions on this machine"></canvas>
@@ -18,6 +19,7 @@
     <svg width="24" height="24" viewBox="0 0 14 14" aria-hidden="true" shape-rendering="crispEdges"><path d="M7 1 13 4 13 10 7 13 1 10 1 4Z" fill="#f4c430" stroke="#07080d"/><path d="M7 1 7 7 13 4M7 7 1 4M7 7 7 13" fill="none" stroke="#07080d"/></svg>
     <h1>openspace</h1>
   </div>
+  <span class="chip phase" id="c-phase" title="" hidden><canvas id="phase-icon" width="9" height="9" aria-hidden="true"></canvas><span id="phase-text"></span></span>
   <span class="chip" id="c-sessions">0 sessions</span>
   <span class="chip" id="c-agents">0 subagents</span>
   <span class="chip alert" id="c-perms" hidden></span>
```

`web/style.css`:
```diff
--- a/web/style.css
+++ b/web/style.css
@@ -1,4 +1,5 @@
 body { margin: 0; background: #0f121b; color: #e9e6f2; font-family: system-ui, sans-serif; overflow: hidden; }
+#sky { position: fixed; top: 0; left: 0; display: block; image-rendering: pixelated; image-rendering: crisp-edges; }
 #stage { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; }
 #room-wrap { position: relative; flex-shrink: 0; }
 #room { width: 100%; height: 100%; display: block; image-rendering: pixelated; image-rendering: crisp-edges; cursor: pointer; }
@@ -39,3 +40,6 @@
 @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
 .tag.task { transform: translate(-50%, -100%); font: 500 11px ui-monospace, monospace; padding: 3px 8px; border-radius: 10px; background: #fff; color: #1c1a24; }
 .agent-task { flex-basis: 100%; font-size: 12px; color: #5d5970; overflow-wrap: anywhere; }
+
+.chip.phase { display: inline-flex; align-items: center; gap: 8px; }
+#phase-icon { width: 18px; height: 18px; image-rendering: pixelated; image-rendering: crisp-edges; }
```

- [ ] **Step 2: Build and test**

Run: `bun test daemon shared web && bun build web/main.ts --outdir <scratchpad>/v3-build --target browser`
Expected: `0 fail`, the bundle builds.

- [ ] **Step 3: Commit**

```bash
cd ~/ghq/github.com/hokanosekai/openspace
git add web/main.ts web/index.html web/style.css
git commit -m "feat(openspace): sky canvas, local time, hover and Alt labels, phase chip"
```

### Task 19: Render checks of the integrated room (look, fix, commit fixes)

The five scripts below render the real `drawFrame`. Create them:

`<scratchpad>/v3-render/r-poses.ts`:
```ts
// Contact sheet of every pose state on the real draw path, plus a full frame. Usage: OS_WEB=<web dir>/ bun render-v3b.ts [outPrefix]
import { savePng } from './png'
const B = process.env.OS_WEB!
const PFX = process.argv[2] ?? 'v3b'
const OUT = process.env.OS_OUT!
const { CANVAS_H, CANVAS_W } = await import(B + 'layout')
const { Scene } = await import(B + 'scene')
const { drawFrame, drawRoom, Painter } = await import(B + 'sprites')
const { phaseOf } = await import(B + 'anim')
const { sv } = await import(B + 'fixtures')

function settle(view: any, ms = 30000) {
  const m = new Map([[view.pid, view]])
  const sc = new Scene(); sc.sync([view], true)
  let t = 100000
  for (let i = 0; i < ms / 100; i++) { t += 100; sc.tick(m, t); sc.step(100) }
  return { m, sc }
}
function shot(view: any, T: number, w: number, h: number, dx: number, dy: number, walk = false) {
  const m = new Map([[view.pid, view]])
  const sc = new Scene()
  let t = 100000
  if (walk) { sc.sync([view]); for (let i = 0; i < 12; i++) { t += 100; sc.tick(m, t); sc.step(100) } } else { const r = settle(view); return render(r.sc, r.m, view, T, w, h, dx, dy) }
  return render(sc, m, view, T, w, h, dx, dy)
}
function render(sc: any, m: any, view: any, T: number, w: number, h: number, dx: number, dy: number) {
  const p = new Painter(CANVAS_W, CANVAS_H); drawRoom(p)
  const now = T - phaseOf(view.pid) + 24000
  const hits = drawFrame(p, sc, m, now)
  const b = hits.find((x: any) => x.kind === 'session').box
  return { p, crop: [Math.round(b.x + 7 + dx - w / 2), Math.round(b.y + 12 + dy - h / 2), w, h] as [number, number, number, number] }
}
const base = { repo: 'infra', status: 'working' as const, model: 'claude-opus-4-1' }
const rows: { name: string; view: any; ts: number[]; walk?: boolean }[] = [
  { name: 'read (back, shelf)', view: sv(3, 1, { ...base, tool: 'Read', sid: 'a3' }), ts: [0, 600, 1200] },
  { name: 'web (back, window)', view: sv(4, 2, { ...base, tool: 'WebFetch', sid: 'b4', model: 'claude-sonnet-4-5' }), ts: [0, 1100] },
  { name: 'plan (back, board)', view: sv(5, 3, { ...base, tool: 'TodoWrite', sid: 'c5', model: 'claude-haiku-4-5' }), ts: [0, 160, 320] },
  { name: 'wave (back at shelf)', view: sv(6, 4, { ...base, status: 'waiting_perm', tool: 'Read', sid: 'd6' }), ts: [0, 220] },
  { name: 'type (front)', view: sv(1, 0, { ...base, tool: 'Bash', sid: 'e1' }), ts: [0, 160] },
  { name: 'walk in', view: sv(7, 5, { ...base, sid: 'f7' }), ts: [0, 150, 300, 450], walk: true },
]
const COLS = 4, cw = 50, ch = 44, S = 5
const W = COLS * cw, H = rows.length * ch
const sheet = new Uint8ClampedArray(W * H * 4)
rows.forEach((r, ri) => r.ts.forEach((T, ci) => {
  const { p, crop } = shot(r.view, T, cw - 4, ch - 4, 4, 2, r.walk)
  for (let y = 0; y < ch - 4; y++) for (let x = 0; x < cw - 4; x++) {
    const sx = crop[0] + x, sy = crop[1] + y
    if (sx < 0 || sy < 0 || sx >= CANVAS_W || sy >= CANVAS_H) continue
    const i = (sy * CANVAS_W + sx) * 4, o = ((ri * ch + y) * W + ci * cw + x) * 4
    for (let k = 0; k < 4; k++) sheet[o + k] = p.data[i + k]!
  }
}))
savePng(OUT + PFX + '-sheet.png', sheet, W, [0, 0, W, H], S)
const views = [
  sv(1, 0, { ...base, tool: 'Bash', sid: 'e1', agents: [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }, { id: 'b', type: 'builder', desc: '', startedAt: 0 }] }), sv(2, 1, { ...base, sid: 'a2' }), sv(3, 4, { ...base, tool: 'Read', sid: 'a3' }),
  sv(4, 5, { ...base, tool: 'WebFetch', sid: 'b4', model: 'claude-sonnet-4-5' }), sv(5, 8, { status: 'idle', sid: 'c5', model: 'claude-haiku-4-5' }), sv(6, 9, { status: 'waiting_perm', sid: 'd6' }),
  sv(7, 12, { status: 'idle', idleSince: -900000, sid: 'f7' }), sv(8, 13, { ...base, tool: 'Edit', sid: 'g8', model: '' }), sv(9, 2, { ...base, tool: 'TodoWrite', sid: 'h9' }),
].map((v) => ({ ...v, repo: 'infra' }))
const m = new Map(views.map((v: any) => [v.pid, v]))
const sc = new Scene(); sc.sync(views, true)
let t = 100000
for (let i = 0; i < 400; i++) { t += 100; sc.tick(m as any, t); sc.step(100) }
const p = new Painter(CANVAS_W, CANVAS_H); drawRoom(p); drawFrame(p, sc, m as any, 1000)
savePng(OUT + PFX + '-frame.png', p.data, CANVAS_W, [0, 0, CANVAS_W, CANVAS_H], 3)
```

`<scratchpad>/v3-render/r-light.ts`:
```ts
// Full page look at given hours: sky + skyline behind the room. Usage: OS_WEB=<web dir>/ bun render-v3c.ts <prefix> HH:MM [HH:MM ...]
import { savePng } from './png'
const B = process.env.OS_WEB!
const [PFX, ...hours] = process.argv.slice(2)
const OUT = process.env.OS_OUT!
const { CANVAS_H, CANVAS_W } = await import(B + 'layout')
const { Scene } = await import(B + 'scene')
const { drawFrame, drawRoom, Painter } = await import(B + 'sprites')
const { sv } = await import(B + 'fixtures')
const { lightAt } = await import(B + 'daycycle')
const { drawSky } = await import(B + 'sky')
const base = { repo: 'infra', status: 'working' as const, model: 'claude-opus-4-1' }
const views = [
  sv(1, 0, { ...base, tool: 'Bash', sid: 'e1', agents: [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }, { id: 'b', type: 'builder', desc: '', startedAt: 0 }] }), sv(2, 1, { ...base, sid: 'a2' }), sv(3, 4, { ...base, tool: 'Read', sid: 'a3' }),
  sv(4, 5, { ...base, tool: 'WebFetch', sid: 'b4', model: 'claude-sonnet-4-5' }), sv(5, 8, { status: 'idle', sid: 'c5', model: 'claude-haiku-4-5' }), sv(6, 9, { status: 'waiting_perm', sid: 'd6' }),
  sv(7, 12, { status: 'idle', idleSince: -900000, sid: 'f7' }), sv(8, 13, { ...base, tool: 'Edit', sid: 'g8', model: '' }), sv(9, 2, { ...base, tool: 'TodoWrite', sid: 'h9' }),
].map((v: any) => ({ ...v, repo: 'infra' }))
const m = new Map(views.map((v: any) => [v.pid, v]))
const sc = new Scene(); sc.sync(views, true)
let t = 100000
for (let i = 0; i < 400; i++) { t += 100; sc.tick(m as any, t); sc.step(100) }
for (const hhmm of hours) {
  const [h, mi] = hhmm.split(':').map(Number)
  const minutes = h! * 60 + mi!
  const light = lightAt(minutes)
  const room = new Painter(CANVAS_W, CANVAS_H); drawRoom(room, light)
  drawFrame(room, sc, m as any, 1000, new Map(), { light })
  const M = 70, W = CANVAS_W + 2 * M, H = CANVAS_H + 2 * M
  const sky = new Painter(W, H); drawSky(sky, light)
  for (let y = 0; y < CANVAS_H; y++) for (let x = 0; x < CANVAS_W; x++) {
    const i = (y * CANVAS_W + x) * 4, a = room.data[i + 3]! / 255
    if (a === 0) continue
    const o = ((y + M) * W + x + M) * 4
    for (let k = 0; k < 3; k++) sky.data[o + k] = room.data[i + k]! * a + sky.data[o + k]! * (1 - a)
  }
  savePng(OUT + `${PFX}-${hhmm.replace(':', '')}.png`, sky.data, W, [0, 0, W, H], 2)
}
```

`<scratchpad>/v3-render/r-desks.ts`:
```ts
// Desks close up: every screen mode and the desk items, by day and at night, and the effects. Usage: OS_WEB=<web dir>/ bun render-v3d.ts <prefix>
import { savePng } from './png'
const B = process.env.OS_WEB!
const PFX = process.argv[2] ?? 'v3d'
const OUT = process.env.OS_OUT!
const { CANVAS_H, CANVAS_W } = await import(B + 'layout')
const { Scene } = await import(B + 'scene')
const { at, drawFrame, drawRoom, Painter } = await import(B + 'sprites')
const { sv } = await import(B + 'fixtures')
const { lightAt } = await import(B + 'daycycle')
let Effects: any = null
try { Effects = (await import(B + 'effects')).Effects } catch {}
const mk = (pid: number, seat: number, over: any) => ({ ...sv(pid, seat, { repo: 'infra', sid: `d${pid}`, model: 'claude-sonnet-4-5', ...over }) })
const views = [
  mk(1, 0, { status: 'working', tool: 'Edit' }), mk(2, 1, { status: 'working', tool: 'Bash' }), mk(3, 2, { status: 'working', tool: 'WebFetch' }), mk(4, 3, { status: 'idle' }),
  mk(5, 4, { status: 'working', tool: 'mcp__x__y' }), mk(6, 5, { status: 'working' }), mk(7, 6, { status: 'stale' }), mk(8, 7, { status: 'idle' }),
]
const m = new Map(views.map((v: any) => [v.pid, v]))
const sc = new Scene(); sc.sync(views, true)
let t = 100000
for (let i = 0; i < 300; i++) { t += 100; sc.tick(m as any, t); sc.step(100) }
const region = (g0x: number, g0y: number, g1x: number, g1y: number): [number, number, number, number] => {
  const x0 = at(g0x, g1y)[0] - 4, x1 = at(g1x, g0y)[0] + 4, y0 = at(g0x, g0y, 40)[1] - 6, y1 = at(g1x, g1y, 0)[1] + 4
  return [Math.round(x0), Math.round(y0), Math.round(x1 - x0), Math.round(y1 - y0)]
}
for (const [name, minutes, T] of [['day', 13 * 60, 1000], ['night', 3 * 60, 1000], ['day2', 13 * 60, 1700]] as const) {
  const light = lightAt(minutes)
  const p = new Painter(CANVAS_W, CANVAS_H); drawRoom(p, light)
  drawFrame(p, sc, m as any, T, new Map(), { light })
  const r = region(3, 2, 7.2, 5.2)
  savePng(OUT + `${PFX}-${name}-a.png`, p.data, CANVAS_W, r, 8)
  const r2 = region(10, 2, 14.2, 5.2)
  savePng(OUT + `${PFX}-${name}-b.png`, p.data, CANVAS_W, r2, 8)
}

// monitor close-ups, seats 0..7, two animation times
{
  const { DESKS } = await import(B + 'layout')
  const cw = 16, ch = 18, S = 10
  const times = [1000, 1450, 1900]
  const W = cw * 8, H = ch * times.length
  const sheet = new Uint8ClampedArray(W * H * 4)
  times.forEach((T, ti) => {
    const p = new Painter(CANVAS_W, CANVAS_H); drawRoom(p)
    drawFrame(p, sc, m as any, T)
    for (let seat = 0; seat < 8; seat++) {
      const d = DESKS[seat]; const [cx, cy] = at(d.gx + 1.72, d.gy + 0.27, 19)
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
        const sx = Math.round(cx) - cw / 2 + x, sy = Math.round(cy) - ch / 2 + y
        const i = (sy * CANVAS_W + sx) * 4, o = (ti * ch + y) * W * 4 + (seat * cw + x) * 4
        for (let k = 0; k < 4; k++) sheet[o + k] = p.data[i + k]!
      }
    }
  })
  savePng(OUT + `${PFX}-screens.png`, sheet, W, [0, 0, W, H], 9)
}
```

`<scratchpad>/v3-render/r-effects.ts`:
```ts
// The three effects over three avatars at four moments. Usage: OS_WEB=<web dir>/ bun render-v3e.ts <prefix>
import { savePng } from './png'
const B = process.env.OS_WEB!
const PFX = process.argv[2] ?? 'v3e'
const OUT = process.env.OS_OUT!
const { CANVAS_H, CANVAS_W } = await import(B + 'layout')
const { Scene } = await import(B + 'scene')
const { drawFrame, drawRoom, Painter } = await import(B + 'sprites')
const { sv } = await import(B + 'fixtures')
const { Effects } = await import(B + 'effects')
const mk = (pid: number, seat: number, over: any) => ({ ...sv(pid, seat, { repo: 'infra', sid: `e${pid}`, model: 'claude-opus-4-1', ...over }) })
const idle = [mk(1, 0, { status: 'idle' }), mk(2, 1, { status: 'working', tool: 'Bash' }), mk(3, 4, { status: 'idle' })]
const m = new Map(idle.map((v: any) => [v.pid, v]))
const sc = new Scene(); sc.sync(idle, true)
const fx = new Effects()
const w = (s: any, over: any) => ({ ...s, ...over })
fx.observe(w(idle[0], { status: 'working' }), idle[0], 0, 100_000)
fx.observe(w(idle[1], { lastToolFailedAt: null }), w(idle[1], { lastToolFailedAt: 5 }), 0, 100_000)
fx.observe(w(idle[2], { status: 'idle' }), w(idle[2], { status: 'working' }), 0, 0)
fx.observe(w(idle[2], { status: 'working' }), idle[2], 0, 11 * 60_000)
const times = [150, 450, 800, 1200]
const cw = 56, ch = 60, S = 6
const W = cw * times.length, H = ch * 3
const sheet = new Uint8ClampedArray(W * H * 4)
times.forEach((T, ti) => {
  const p = new Painter(CANVAS_W, CANVAS_H); drawRoom(p)
  const hits = drawFrame(p, sc, m as any, T, new Map(), { effects: fx })
  ;[1, 2, 3].forEach((pid, ri) => {
    const b = hits.find((h: any) => h.pid === pid && h.kind === 'session').box
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const sx = b.x + 7 - cw / 2 + x, sy = b.y - 14 + y
      const i = (sy * CANVAS_W + sx) * 4, o = ((ri * ch + y) * W + ti * cw + x) * 4
      for (let k = 0; k < 4; k++) sheet[o + k] = p.data[i + k]!
    }
  })
})
savePng(OUT + `${PFX}-effects.png`, sheet, W, [0, 0, W, H], S)
```

`<scratchpad>/v3-render/r-select.ts`:
```ts
// Selection outline close-up. OS_WEB=<web dir>/ bun render-v3f.ts <prefix>
import { savePng } from './png'
const B = process.env.OS_WEB!
const OUT = process.env.OS_OUT!
const { CANVAS_H, CANVAS_W } = await import(B + 'layout')
const { Scene } = await import(B + 'scene'); const { drawFrame, drawRoom, Painter } = await import(B + 'sprites'); const { sv } = await import(B + 'fixtures')
const v = [sv(1, 0, { repo: 'r', status: 'idle' }), sv(2, 5, { repo: 'r', status: 'working', tool: 'Edit' })]
const m = new Map(v.map((x: any) => [x.pid, x])); const sc = new Scene(); sc.sync(v, true)
const p = new Painter(CANVAS_W, CANVAS_H); drawRoom(p)
const hits = drawFrame(p, sc, m as any, 1000, new Map(), { selected: 2 })
const b = hits.find((h: any) => h.pid === 2).box
savePng(OUT + `${process.argv[2] ?? 'v3f'}-select.png`, p.data, CANVAS_W, [b.x - 12, b.y - 8, 40, 50], 10)
```

- [ ] **Step 1: Poses and a full frame**

Run:
```bash
OS_WEB=~/ghq/github.com/hokanosekai/openspace/web/ OS_OUT=<scratchpad>/v3-render/out/ bun <scratchpad>/v3-render/r-poses.ts v3b
```
Open `v3b-sheet.png` and `v3b-frame.png`. Check: avatars sitting, typing, thinking, waving (permission), reading at the shelf, at the window, writing at the board and walking are all in the sheet; seated avatars face the room and type with alternating hands; at the shelf, the windows and the board the avatar shows its back; walking up the screen shows the back, walking down shows the front; the subagent mini has a chest badge that reads on its top colour; no two avatars are identical in the full frame (hair, skin, accessories, top vary) and tops follow the model colour (Opus purple, Sonnet blue, Haiku green, other grey).

- [ ] **Step 2: The room at four hours**

Run:
```bash
OS_WEB=~/ghq/github.com/hokanosekai/openspace/web/ OS_OUT=<scratchpad>/v3-render/out/ bun <scratchpad>/v3-render/r-light.ts v3c 03:00 07:00 13:00 19:30
```
Open `v3c-0300.png`, `v3c-0700.png`, `v3c-1300.png`, `v3c-1930.png`. Check: windows show the sky of that hour (moon and stars at 03:00, low sun at 07:00, sun at 13:00, dusk at 19:30); the room is tinted (blue and dark at night, warm at dusk, true by day) while the windows stay bright; shadows sit under desks, shelf, machine and plants and under every avatar; the wall clock hands match the hour; at night the monitors of typing avatars light their face and desk and desk lamps are on.

- [ ] **Step 3: Desks**

Run:
```bash
OS_WEB=~/ghq/github.com/hokanosekai/openspace/web/ OS_OUT=<scratchpad>/v3-render/out/ bun <scratchpad>/v3-render/r-desks.ts v3d
```
Open `v3d-day-a.png`, `v3d-night-a.png` and `v3d-screens.png`. Check: the monitor of each of the 8 desks shows the mode of its session (code for Edit, terminal for Bash, a page for WebFetch, scrolling lines for an unlisted tool and for thinking, a screensaver when idle, dark when stale), the three rows of `v3d-screens.png` differ (animation), items sit on the desks without covering the monitor or the hands, the night sheet has a light cone on faces and desks.

- [ ] **Step 4: Effects and selection**

Run:
```bash
OS_WEB=~/ghq/github.com/hokanosekai/openspace/web/ OS_OUT=<scratchpad>/v3-render/out/ bun <scratchpad>/v3-render/r-effects.ts v3e
OS_WEB=~/ghq/github.com/hokanosekai/openspace/web/ OS_OUT=<scratchpad>/v3-render/out/ bun <scratchpad>/v3-render/r-select.ts v3f
```
Open `v3e-effects.png` (rows: sparkle, smoke, confetti; four moments) and `v3f-select.png`. Check: the sparkle rises over the head of the avatar whose turn ended, the smoke leaves the top of the monitor of the session whose tool failed, the confetti bursts over the head after a long turn; the selected avatar has a one pixel light yellow outline all around, not clipped.

If any check fails: fix the code, add or extend a test that would have caught it, rerun the gates, render again, then commit the fix on its own (`fix(openspace): ...`).

- [ ] **Step 5: Frame time and allocations**

This script stays in the scratchpad, it is not added to the repo. Write `<scratchpad>/v3-render/bench.ts`:
```ts
import { CANVAS_H, CANVAS_W } from '~/ghq/github.com/hokanosekai/openspace/web/layout'
import { lightAt } from '~/ghq/github.com/hokanosekai/openspace/web/daycycle'
import { Effects } from '~/ghq/github.com/hokanosekai/openspace/web/effects'
import { sv } from '~/ghq/github.com/hokanosekai/openspace/web/fixtures'
import { Scene } from '~/ghq/github.com/hokanosekai/openspace/web/scene'
import { drawFrame, drawRoom, Painter } from '~/ghq/github.com/hokanosekai/openspace/web/sprites'

const views = Array.from({ length: 16 }, (_, i) => sv(i + 1, i, { repo: `r${i % 4}`, status: i % 3 ? 'working' : 'idle', tool: ['Bash', 'Edit', 'WebFetch', 'Read'][i % 4], model: ['claude-opus-4-1', 'claude-sonnet-4-5', 'claude-haiku-4-5'][i % 3] }))
const m = new Map(views.map((v) => [v.pid, v]))
const sc = new Scene()
sc.sync(views, true)
const light = lightAt(3 * 60)
const bg = new Painter(CANVAS_W, CANVAS_H)
drawRoom(bg, light)
const p = new Painter(CANVAS_W, CANVAS_H)
const names = new Map<number, string>()
const effects = new Effects()
const run = (n: number) => { for (let i = 0; i < n; i++) { p.data.set(bg.data); drawFrame(p, sc, m, i * 100, names, { light, effects, selected: 3 }) } }
run(30)
const t0 = performance.now()
run(300)
const ms = (performance.now() - t0) / 300
console.log(`drawFrame + tint: ${ms.toFixed(2)} ms per frame`)
if (ms > 20) { console.error('too slow'); process.exit(1) }
```
Run: `bun <scratchpad>/v3-render/bench.ts`
Expected: prints `drawFrame + tint: N ms per frame` with N under 20 (the budget is 100). If it fails, find the per-frame allocation or the full-buffer pass that should be baked (see Performance notes) and fix it.

- [ ] **Step 6: Final gates**

```bash
bun test daemon shared web && bunx tsc --noEmit -p . && bun build web/main.ts --outdir <scratchpad>/v3-build --target browser
claude plugin test . && claude plugin validate .
```
Expected: `0 fail` everywhere, tsc prints nothing, the bundle builds, validation passes.

---

## Batch 6: docs, version, live check

### Task 20: README and version

**Files:**
- Modify: `README.md`, `.claude-plugin/plugin.json`

- [ ] **Step 1: Apply**

`README.md`:
```diff
--- a/README.md
+++ b/README.md
@@ -28,7 +28,7 @@
 - project folder name, session id
 - model names (session and subagents)
 - session cost, context tokens and context window
-- tool names and their status
+- tool names and their status, and one flag when a tool call failed or was refused (`ok: false`, never the error text)
 - subagent types, with a description redacted and cut to 80 characters
 - the repo name: the folder that holds the nearest `.git`, else the project folder name
 - a one-line progress text of each running subagent (what it is doing), redacted and cut to 80 characters
@@ -51,7 +51,13 @@
 - Coffee: a session idle for 10 minutes walks to the coffee machine and goes back to its desk when it works again.
 - Subagents appear at their desk when they start and leave when they finish; they walk out with their session when it leaves.
 - Subagent bubbles: above each subagent, the first 24 characters of its task.
-- Debug: open the page with `?coffee=<seconds>` (1 to 600) to shorten the 10 minutes. It is a page parameter only, the daemon never sees it.
+- Looks: each avatar has its own hair, skin, accessory (glasses, headphones, beanie, beard) and top (tee, hoodie, shirt), derived from its session id. The top takes the colour of the model family (Opus purple, Sonnet blue, Haiku green, other grey). Subagents wear their session's colour, with a small chest badge in the repo colour.
+- Walking and facing: avatars walk with a three-pose step, and turn their back to the room at the bookshelf, the windows and the whiteboard.
+- Light: the windows and a sky behind the room follow your local time (night 21 to 6, dawn, day, dusk), with shadows under the furniture and the avatars. A small sun or moon chip in the header shows the phase.
+- Desks: each desk keeps a few things on it (mug, plant, paper, sticky notes, lamp). The monitor shows code while a session edits, a terminal for Bash, a page for web tools, scrolling lines for other tools and a screensaver when idle. By night a typing avatar is lit by its screen and lamps turn on.
+- Effects: a sparkle when a turn ends, confetti when it ran 10 minutes or more, a puff of smoke when a tool call failed. Page loads do not trigger them.
+- Names: tags show on hover, for the selected session, for sessions waiting for permission, and for everyone while Alt is held. The selected session gets a light outline, its subagents a dimmer one.
+- Debug: `?time=HH:MM` fixes the time of day (sky, light and wall clock). Open the page with `?coffee=<seconds>` (1 to 600) to shorten the 10 minutes. It is a page parameter only, the daemon never sees it.
 
 ## Security
 
```

`.claude-plugin/plugin.json`:
```diff
--- a/.claude-plugin/plugin.json
+++ b/.claude-plugin/plugin.json
@@ -1,6 +1,6 @@
 {
   "name": "openspace",
-  "version": "0.2.0",
+  "version": "0.3.0",
   "description": "Every Claude Code session on this machine, and its subagents, live in a pixel-art isometric office in your browser. Sends only metadata (tool names, statuses) to a local daemon on 127.0.0.1.",
   "author": { "name": "Hokanosekai", "url": "https://github.com/hokanosekai" },
   "userConfig": {
```

- [ ] **Step 2: Validate**

Run: `claude plugin validate .`
Expected: `Validation passed`. `.claude-plugin/plugin.json` says `0.3.0`.

- [ ] **Step 3: Commit**

```bash
cd ~/ghq/github.com/hokanosekai/openspace
git add README.md .claude-plugin/plugin.json
git commit -m "docs(openspace): describe the v3 room and bump to 0.3.0"
```

### Task 21: Final live check

**Files:** none changed unless a check fails (then fix, add a test for it, commit the fix on its own).

Rules: no push. Permission prompts that a check provokes are **declined** (send `n` or `Escape`), never approved. Use folders the user already trusts; if a trust dialog shows, stop and ask. Save every screenshot under `<scratchpad>/v3-render/out/` and show them to the user.

- [ ] **Step 1: Everything green**

From the public repo root:
```bash
bun test daemon shared web && bunx tsc --noEmit -p . && bun build web/main.ts --outdir <scratchpad>/v3-build --target browser && claude plugin test . && claude plugin validate . && claude plugin validate .
```
Expected: everything passes, tsc and the bundle build clean.

- [ ] **Step 2: Install from the working tree**

Run: `bash install.sh`
Expected: `systemctl --user status openspaced` active, a pairing link printed. Check the shared files were copied: `ls ~/.local/share/openspace/shared` lists `hash.ts pseudo.ts tools.ts wire.ts`. Open the pairing link once in a browser.

- [ ] **Step 3: Real sessions**

Start three sessions in folders the user already trusts (two different git repos, one subfolder of the first), each in tmux:
```bash
tmux new-session -d -s os-live-a -x 200 -y 50 -c <repo A> 'claude --plugin-dir ~/ghq/github.com/hokanosekai/openspace --permission-mode default --allowedTools "WebFetch(domain:example.com)"'
tmux new-session -d -s os-live-b -x 200 -y 50 -c <repo B> 'claude --plugin-dir ~/ghq/github.com/hokanosekai/openspace --permission-mode default'
tmux new-session -d -s os-live-c -x 200 -y 50 -c <subfolder of repo A> 'claude --plugin-dir ~/ghq/github.com/hokanosekai/openspace --permission-mode default'
```
Drive them with `tmux send-keys`. Check, one screenshot each:
1. **Looks and model colours:** the three avatars differ (hair, skin, accessory, top); switch one session's model (`/model`) and its top changes colour within a few seconds; a subagent wears its session's colour and a chest badge in the repo colour.
2. **Walking and back view:** in session B: `read every file in docs/ one at a time, no summary yet`. The avatar walks to the shelf with a step cycle (legs alternate), arrives with its back to the room, and walks back showing its front. In session A: `fetch https://example.com with WebFetch and tell me the title`: back to the room at the window. `make a 3 item todo list with TodoWrite`: back to the room at the board, writing with the raised arm.
3. **Light and shadows, real time:** the sky behind the room and the windows match the local time; shadows under furniture and avatars; the HUD chip shows a sun or a moon and its title names the phase. Then reload with `?time=03:00`, `?time=07:00`, `?time=13:00`, `?time=19:30`: sky, tint, wall clock and chip follow, monitors glow at night, lamps on.
4. **Desk screens by tool:** `run sleep 6 in Bash` shows the terminal; `edit a scratch file` shows the code view; a web tool shows the page; thinking shows scrolling lines; idle shows the screensaver; a session that ended leaves its desk items but a dark monitor.
5. **Effects:** a turn that ends sparkles over the avatar. Failure: ask `run false in Bash`; the mod must send `ok: false` (check the daemon view, `lastToolFailedAt` is set) and a puff of smoke leaves the monitor. A turn that ran 10 minutes or more ends in confetti (use `?`-free real wait, or shorten by temporarily editing `LONG_TURN_MS` in a scratch copy only, never in the repo). Reloading the page shows none of these.
6. **Labels and selection:** no name tags at rest; hover an avatar shows its tag; a session waiting for permission (ask `run ls -la in Bash` in default mode, then **decline**) shows its tag without hover; holding Alt shows every tag; click selects: light outline on the avatar, dimmer on its subagents, tag stays; Escape clears.
7. **No regressions:** planes still fly on a `SendMessage` between two sessions; `/openspace` prints `daemon: running`, `token: read`; coffee, islands, pseudos and the panel still work.
8. **Failure flag really arrives:** in the page, open the browser devtools network or run `curl` on the daemon snapshot with the pairing cookie and confirm a `lastToolFailedAt` number after the failing Bash and `null` after the next turn ends.

- [ ] **Step 4: Clean up, report, stop**

```bash
tmux kill-session -t os-live-a; tmux kill-session -t os-live-b; tmux kill-session -t os-live-c
```
Do not push. Report to the user: the screenshots, the test output, anything tuned by eye, and ask whether to push `feat/openspace` to the public repo.

---

## Self-review notes

**Spec coverage.**
- Looks (hair, skin, accessory, top, model colour, subagent badge): Batch 2 (`look`, `art`), Batch 5 (`sprites.ts`).
- Walking, back view: Batch 2 (`facing`, gait), Batch 5 (draw).
- Light, sky, shadows, clock, `?time=`: Batch 3, wired in Batch 5.
- Desks (items, screens by tool, night lights), effects, tool failure: Batch 4 and Batch 1, wired in Batch 5.
- Quiet labels, selection outline, HUD icon: Batch 4 (`labels`, `icons`), Batch 5 (`main.ts`, `sprites.ts`).
- Docs and version: Batch 6. Live check: Batch 6.

**Name and type consistency (checked across batches).**
- `Look = { hair, skin, shirt, pants?, style, acc, top, accent }`; `lookOf(key: string, family: Family = 'other')`, memoised, one object per key; `lookKey({ sid, pid })`; `modelFamily(model)`. Used by `scene.ts` (`Actor.key`, `Actor.family`, `Helper.family`), `art.ts` (`avatarRows(look, view, gait)`), `sprites.ts` (`palOf(look)`, `miniLook(look)`).
- `Gait = 'stand' | 'stepL' | 'stepR'`, `GAITS`, `gaitOf(t)`, `phaseOfKey(key)`; `View = 'front' | 'back'`. `facingOf({ pos, path, spot }) -> { flip, back }` feeds `avatarRows(..., back ? 'back' : 'front', ...)` and `miniRows(...)`.
- `Phase = 'night' | 'dawn' | 'day' | 'dusk'`, `Light = { top, bottom, mul, night, minutes }`, `lightAt(minutes)`, `lightKey(minutes)`, `phaseNow(minutes)` (takes minutes, not a Date), `DAY_LIGHT`; `lit(c, mul)`. `drawRoom(p, light = DAY_LIGHT)`, `drawFrame(p, scene, sessions, now, names, opts: FrameOpts = {})` with `FrameOpts = { light?, effects?, selected? }`.
- `Painter.dim`, `Painter.rect` (Batch 3) are used by `shadows.ts`, `sky.ts`, `light.ts`; `at` comes from `proj.ts` in `desk.ts` and `sprites.ts`.
- `ok?: false` on the tool `end` body and `SessionView.lastToolFailedAt: number | null` (Batch 1) are read by `effects.ts` (`next.lastToolFailedAt !== prev.lastToolFailedAt`) and by `fixtures.ts` (`lastToolFailedAt: null`).
- `Effects.observe(prev, next, now, wall)`, `Effects.of(pid, now) -> { kind, age } | null`, `prune(now)`, `forget(pid)`; `drawEffect(p, kind, age, x, y)`. `main.ts` calls `observe` only in `apply()` for a `session` patch (live), never on snapshot.
- `labelVisible(tag, ctx)`, `pickHit(hits, x, y)`, `iconFor(phase)`, `drawIcon(ctx, rows)`: used by `main.ts` only.
- Commands: bun tests `bun test daemon shared web`; mod tests `claude plugin test .`; validation `claude plugin validate .`.

