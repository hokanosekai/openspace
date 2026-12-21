# openspace multi-agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show Codex and Antigravity sessions in the office next to Claude Code ones, live, with the same invariants: local only, read only, observe-only hooks, no message text. Ships as 0.6.0.

**Architecture:** One command, `openspace-hook <agent> <event>` (Bun, `adapters/hook.ts`), is registered on each tool's hook events by a per-tool plugin under `agents/`. It maps the hook payload to existing wire events (new optional `agent` field, `pid` is the tool's host process) and posts them to the local daemon. The daemon identifies a session by a number `id` instead of the pid: the pid for Claude Code, a counter above the pid range for the others, found through a `byKey` map (`agent:sid`). Liveness for agents without a heartbeat is a quiet timeout plus the death of the host process. The page keys everything on `id` and draws a small original mark per agent.

**Tech Stack:** Bun, TypeScript, bun:test (daemon, shared, web, adapters), Claude Code mod tests (`claude plugin test`), bash (install), systemd `--user`.

**Spec:** `docs/specs/2026-12-21-openspace-multi-agent-design.md` (revision 2). **Spike:** `docs/spikes/multi-agent.md`. **Fixtures:** `tests/fixtures/agents/codex.jsonl` and `antigravity.jsonl` (one `{agent, event, ts, payload}` per line).

---

## Conventions

- Every path and command is relative to the repository root. Run commands from there.
- Commits: Conventional Commits, no ticket id, no trailer of any kind (no `Co-Authored-By`, no `Claude-Session`). Never push.
- Prefix `rtk` on `bun test`, `bunx tsc`, `git`, `grep`, `ls`. No shell variables, no `$(...)`.
- The machine overheats. Run one gate at a time, never in a loop. `bun test` runs files one after the other unless `--parallel` is passed, so no worker flag is needed: do not pass `--parallel`. Inside a task, run only the spec files the task touches. The full gate runs in Tasks 4, 14 and 18.
- The repository is public: no personal names, home paths, emails or machine names in code, tests, fixtures, docs or commit messages. Fake paths only (`/w/app`, `/fixture/repo/openspace`).
- Prose rule: no em-dash anywhere (comma, colon, parentheses instead).
- Adapters never read or forward: `prompt`, `lastUserInput`, `last_assistant_message`, `tool_input`, `tool_response`, `toolCall.args`, `result`, `error` (only tested for emptiness), transcript and artifact paths.
- Never trust Codex hooks, never run `codex` or Antigravity commands while implementing. Tasks 14 and 18 describe commands the user runs by hand.

## Gates

```bash
rtk bun test daemon shared web adapters
rtk bunx tsc --noEmit -p .
bun build web/main.ts --outdir dist-ci --target browser --minify
claude plugin test .
claude plugin validate .
```

`dist-ci/` is git-ignored. Baseline before this plan (0.5.0): record the `claude plugin test .` count at the start of Task 1 (88 at the time of writing) and keep it as the baseline; `bun test daemon shared web` passes, `tsc` is clean, `validate` passes.

## Verified facts the tasks rely on

- `rtk bunx tsc --noEmit -p .` type-checks `hooks/`, `tests/` and what they import, which includes `shared/`. It does **not** include `daemon/`, `web/` or `adapters/` (checked with `--listFilesOnly`). The pid to id rename in `daemon/` and `web/` therefore has no compiler safety net: the safety nets are the specs and the grep gates written into Task 3 and Task 4. Do not skip them.
- `claude plugin validate .` still passes with an `agents/` directory that holds only JSON files (checked on a scratch copy). Claude Code treats `agents/*.md` as subagent definitions; there is no `.md` file under our `agents/`.
- The root `tsconfig.json` extends a generated config. Nothing in this plan edits it.
- CI runs `bun test daemon shared web` and the page build. Task 8 adds `adapters`.
- `.claude-plugin/marketplace.json` carries no version field, so the 0.6.0 bump touches `.claude-plugin/plugin.json` and the two new agent plugin manifests (Task 17).
- Codex hooks live in `hooks/hooks.json` of a plugin (the spike, and the trust state keys in a Codex config, shaped `plugin@marketplace:hooks/hooks.json:event:group:handler`). Codex also loads Claude-style plugins, which is why the Codex marketplace sits in `agents/codex/` and never at the repo root.

---

## File structure

**Created**

| File | Responsibility |
|---|---|
| `shared/redact.ts` | `redact` and `lastSegment`, moved from `hooks/` so the adapters share them |
| `adapters/common.ts` | `rec`, `str`, `nonEmpty`, `stamp`, `repoFromDir`, the `Mapper` and `RepoOf` types |
| `adapters/codex.ts` | `mapCodex`: Codex hook payload to wire events |
| `adapters/antigravity.ts` | `mapAntigravity`: Antigravity hook payload to wire events |
| `adapters/send.ts` | port, token and the 500 ms POST to `/ingest` |
| `adapters/hook.ts` | entry of `openspace-hook`: stdin, mapper, post, answer, exit 0 |
| `adapters/testkit.ts` | fixture loader for the specs (not installed) |
| `adapters/common.spec.ts`, `codex.spec.ts`, `antigravity.spec.ts`, `privacy.spec.ts`, `send.spec.ts`, `hook.spec.ts`, `manifests.spec.ts`, `wrapper.spec.ts` | tests |
| `agents/codex/.agents/plugins/marketplace.json` | Codex marketplace `openspace` |
| `agents/codex/plugins/openspace/.codex-plugin/plugin.json` | Codex plugin manifest |
| `agents/codex/plugins/openspace/hooks/hooks.json` | the ten Codex hook registrations |
| `agents/antigravity/plugin.json`, `agents/antigravity/hooks.json` | Antigravity plugin and its five hook registrations |
| `scripts/hook-wrapper.sh` | writes the `openspace-hook` wrapper (exec Bun, port, token file) |
| `web/agents.ts`, `web/agents.spec.ts` | agent marks, names, label text |

**Modified**

| File | Change |
|---|---|
| `hooks/tracker.ts`, `hooks/repo.ts`, `tests/redact.test.ts`, `tests/redact-more.test.ts` | import `redact` from `shared/` |
| `shared/wire.ts`, `shared/wire.spec.ts` | `AgentKind`, `AGENT_NAMES`, `PID_MAX`, `Base.agent`, `SessionView.id/agent`, `Patch removed id`, then drop `pid` from views |
| `shared/pseudo.ts`, `shared/pseudo.spec.ts` | `Named.pid` becomes `id` |
| `daemon/reduce.ts`, `daemon/reduce.spec.ts` | ids, `byKey`, agent in `Session`, seq dedup for Claude Code only, turn end clears perms |
| `daemon/sweep.ts`, `daemon/sweep.spec.ts` | ids, quiet timeouts, host pid death |
| `daemon/server.spec.ts` | codex session over `/ingest` |
| `web/anim.ts`, `effects.ts`, `labels.ts`, `floors.ts`, `look.ts`, `main.ts`, `scene.ts`, `sprites.ts` and their specs, `web/fixtures.ts` | `pid` identity becomes `id` |
| `web/sprites.ts`, `web/panel.ts`, `web/main.ts`, `web/index.html` | agent mark, agent row in the panel, agent name in the hover label |
| `install.sh` | adapters copied, `openspace-hook` wrapper, `--codex`, `--antigravity` |
| `.github/workflows/ci.yml` | `bun test` includes `adapters` |
| `README.md` | Codex and Antigravity sections, what leaves, marks, limits, uninstall |
| `.claude-plugin/plugin.json` | version 0.6.0 |

---

### Task 1: Move redact and lastSegment to shared

**Files:**
- Move: `hooks/redact.ts` to `shared/redact.ts`
- Modify: `hooks/tracker.ts:3`, `hooks/repo.ts:2`, `tests/redact.test.ts:3`, `tests/redact-more.test.ts:3`

- [ ] **Step 1: Record the baseline**

```bash
claude plugin test .
```

Expected: all plugin tests pass. Note the count (88 at the time of writing); it must be the same at the end of this task.

- [ ] **Step 2: Point the tests at the new path (failing test)**

In `tests/redact.test.ts` line 3, replace:

```ts
import { lastSegment, redact } from '../hooks/redact'
```

with:

```ts
import { lastSegment, redact } from '../shared/redact'
```

In `tests/redact-more.test.ts` line 3, replace:

```ts
import { redact } from '../hooks/redact'
```

with:

```ts
import { redact } from '../shared/redact'
```

- [ ] **Step 3: Run to see them fail**

```bash
claude plugin test .
```

Expected: FAIL, `tests/redact.test.ts` and `tests/redact-more.test.ts` cannot resolve `../shared/redact`.

- [ ] **Step 4: Move the module and fix the two importers**

```bash
rtk git mv hooks/redact.ts shared/redact.ts
```

In `shared/redact.ts`, line 1, replace:

```ts
// Everything text-like that leaves the mod goes through here: no control characters, no secrets, bounded length.
```

with:

```ts
// Everything text-like that leaves a session (the Claude Code mod or an adapter) goes through here: no control characters, no secrets, bounded length.
```

In `hooks/tracker.ts` line 3, replace `import { lastSegment, redact } from './redact'` with:

```ts
import { lastSegment, redact } from '../shared/redact'
```

In `hooks/repo.ts` line 2, replace `import { lastSegment } from './redact'` with:

```ts
import { lastSegment } from '../shared/redact'
```

- [ ] **Step 5: Run the gates**

```bash
claude plugin test .
```

Expected: PASS, same count as Step 1.

```bash
rtk bunx tsc --noEmit -p .
```

Expected: no output.

- [ ] **Step 6: Commit**

```bash
rtk git add shared/redact.ts hooks/tracker.ts hooks/repo.ts tests/redact.test.ts tests/redact-more.test.ts && rtk git commit -m "refactor: move redact and lastSegment to shared"
```

---

### Task 2: Wire format, the agent field

**Files:**
- Modify: `shared/wire.ts`
- Test: `shared/wire.spec.ts`

- [ ] **Step 1: Write the failing tests**

In `shared/wire.spec.ts` line 3, replace:

```ts
import { ISLAND_SIZE, ISLANDS, MAX_STR, SEATS, TASK_MAX, islandOf, parseEvent } from './wire'
```

with:

```ts
import { AGENT_KINDS, AGENT_NAMES, ISLAND_SIZE, ISLANDS, MAX_STR, PID_MAX, SEATS, TASK_MAX, islandOf, parseEvent } from './wire'
```

Append at the end of the file:

```ts
describe('agent field', () => {
  const bye = { ...base, kind: 'bye', reason: 'x' }
  test('a missing agent stays missing, a known one is kept', () => {
    expect('agent' in (parseEvent(bye) as object)).toBe(false)
    for (const agent of AGENT_KINDS) expect((parseEvent({ ...bye, agent }) as { agent: string }).agent).toBe(agent)
  })
  test('an unknown or non-string agent rejects the event', () => {
    for (const agent of ['gemini', '', 'Codex', 7, null, {}, ['codex']]) expect(parseEvent({ ...bye, agent })).toBeNull()
  })
  test('every kind has a display name', () => {
    expect(AGENT_NAMES).toEqual({ 'claude-code': 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' })
  })
  test('PID_MAX is the largest pid the wire accepts', () => {
    expect(PID_MAX).toBe(4194304)
    expect(parseEvent({ ...bye, pid: PID_MAX })).not.toBeNull()
    expect(parseEvent({ ...bye, pid: PID_MAX + 1 })).toBeNull()
  })
})
```

- [ ] **Step 2: Run to see it fail**

```bash
rtk bun test shared/wire.spec.ts
```

Expected: FAIL, the import of `AGENT_KINDS` (or `AGENT_NAMES`, `PID_MAX`) from `./wire` is not found.

- [ ] **Step 3: Implement**

In `shared/wire.ts`, replace the `Base` line:

```ts
export type Base = { pid: number; sid: string; epoch: number; seq: number }
```

with:

```ts
export const PID_MAX = 4194304 // the largest pid Linux hands out: ids above it belong to the daemon
export const AGENT_KINDS = ['claude-code', 'codex', 'antigravity'] as const
export type AgentKind = (typeof AGENT_KINDS)[number]
export const AGENT_NAMES: Readonly<Record<AgentKind, string>> = { 'claude-code': 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' }
const isAgentKind = (v: unknown): v is AgentKind => AGENT_KINDS.some((k) => k === v)

// agent missing means claude-code, so an older mod keeps working. pid is the process the hook saw: the session's own for Claude Code, the tool's host process for the others.
export type Base = { pid: number; sid: string; epoch: number; seq: number; agent?: AgentKind }
```

In `parseEvent`, replace:

```ts
  const sid = str(o.sid, 64)
  if (pid === undefined || pid <= 0 || pid > 4194304 || epoch === undefined || seq === undefined || sid === undefined) return null
  const body = bodyOf(o)
  return body ? ({ pid, sid, epoch, seq, ...body } as WireEvent) : null
```

with:

```ts
  const sid = str(o.sid, 64)
  if (pid === undefined || pid <= 0 || pid > PID_MAX || epoch === undefined || seq === undefined || sid === undefined) return null
  if (o.agent !== undefined && !isAgentKind(o.agent)) return null
  const body = bodyOf(o)
  return body ? ({ pid, sid, epoch, seq, ...opt('agent', o.agent), ...body } as WireEvent) : null
```

- [ ] **Step 4: Run to see it pass**

```bash
rtk bun test shared/wire.spec.ts
```

Expected: PASS.

```bash
rtk bunx tsc --noEmit -p .
```

Expected: no output.

- [ ] **Step 5: Commit**

```bash
rtk git add shared/wire.ts shared/wire.spec.ts && rtk git commit -m "feat(wire): optional agent field"
```

---

### Task 3: Daemon identity by id (compat step, the page still reads pid)

The daemon starts to identify sessions by `id` and sends `id` and `agent` in every view. `SessionView.pid` and the `pid` of `removed` stay for now, so the page keeps working: Task 4 moves the page and removes them. Every commit stays green.

**Files:**
- Modify: `shared/wire.ts`, `daemon/reduce.ts`, `daemon/sweep.ts`, `web/fixtures.ts`
- Test: `daemon/reduce.spec.ts`, `daemon/server.spec.ts`

- [ ] **Step 1: Write the failing tests**

In `daemon/reduce.spec.ts` line 3, replace:

```ts
import { TASK_MAX, parseEvent, type Body, type WireEvent } from '../shared/wire'
```

with:

```ts
import { PID_MAX, TASK_MAX, parseEvent, type Body, type WireEvent } from '../shared/wire'
```

At line 113 of the same file, replace:

```ts
    expect(patches(st, fx)).toEqual([{ kind: 'removed', pid: 42 }])
```

with:

```ts
    expect(patches(st, fx)).toEqual([{ kind: 'removed', id: 42, pid: 42 }])
```

Append at the end of `daemon/reduce.spec.ts`:

```ts
describe('agents and ids', () => {
  // seq comes from the shared counter of ev(), so these tests do not depend on the dedup rule of Task 5
  const codex = (body: Body, over: Partial<WireEvent> = {}) => ev(body, { agent: 'codex', pid: 900, sid: 'c1', ...over })
  const byAgent = (st: State, agent: string, sid: string) => [...st.sessions.values()].find((s) => s.agent === agent && s.sid === sid)

  test('a Codex session gets the first id above PID_MAX and keeps it across events', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'session', cwdName: 'repo' }))
    const s = byAgent(st, 'codex', 'c1')!
    expect(s.id).toBe(PID_MAX + 1)
    expect(s.pid).toBe(900)
    feed(st, codex({ kind: 'turn', phase: 'start' }))
    expect(st.sessions.size).toBe(1)
    expect(s.turnActive).toBe(true)
  })
  test('two sessions behind one host pid are two sessions, ids are never reused', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'session', cwdName: 'a' }), codex({ kind: 'session', cwdName: 'b' }, { sid: 'c2' }))
    expect([...st.sessions.keys()]).toEqual([PID_MAX + 1, PID_MAX + 2])
    feed(st, codex({ kind: 'bye', reason: 'end' }))
    feed(st, codex({ kind: 'session', cwdName: 'c' }, { sid: 'c3' }))
    expect(byAgent(st, 'codex', 'c3')!.id).toBe(PID_MAX + 3)
  })
  test('the same sid under two agents, and under Claude Code, gives three sessions', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }, { sid: 's' }), codex({ kind: 'session', cwdName: 'a' }, { sid: 's' }), ev({ kind: 'session', cwdName: 'a' }, { agent: 'antigravity', pid: 901, sid: 's' }))
    expect(st.sessions.size).toBe(3)
    expect([...st.sessions.values()].map((s) => s.agent).sort()).toEqual(['antigravity', 'claude-code', 'codex'])
  })
  test('a Claude Code pid is its own id and can never be an allocated one', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }, { pid: PID_MAX }), codex({ kind: 'session', cwdName: 'b' }))
    expect(one(st, PID_MAX).agent).toBe('claude-code')
    expect(byAgent(st, 'codex', 'c1')!.id).toBe(PID_MAX + 1)
  })
  test('a bye for an unknown key creates nothing; a bye for a known key removes it and frees the key', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'bye', reason: 'end' }))
    expect(st.sessions.size).toBe(0)
    expect(st.nextId).toBe(PID_MAX + 1)
    feed(st, codex({ kind: 'session', cwdName: 'r' }))
    expect(st.byKey.get('codex:c1')).toBe(PID_MAX + 1)
    const fx = feed(st, codex({ kind: 'bye', reason: 'end' }))
    expect(st.sessions.size).toBe(0)
    expect(st.byKey.size).toBe(0)
    expect(fx.removed).toEqual([PID_MAX + 1])
    feed(st, codex({ kind: 'session', cwdName: 'r' }))
    expect(byAgent(st, 'codex', 'c1')!.id).toBe(PID_MAX + 2)
  })
  test('an agent other than Claude Code with an empty sid is ignored', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'session', cwdName: 'r' }, { sid: '' }))
    expect(st.sessions.size).toBe(0)
  })
  test('without a folder the default name is the agent name, then #2', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'turn', phase: 'start' }), codex({ kind: 'turn', phase: 'start' }, { sid: 'c2' }), ev({ kind: 'turn', phase: 'start' }, { agent: 'antigravity', pid: 901, sid: 'g1' }))
    expect(byAgent(st, 'codex', 'c1')!.displayName).toBe('codex')
    expect(byAgent(st, 'codex', 'c2')!.displayName).toBe('codex #2')
    expect(byAgent(st, 'antigravity', 'g1')!.displayName).toBe('antigravity')
  })
  test('the view carries id, agent and a legacy pid equal to the id', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'session', cwdName: 'r' }))
    expect(view(byAgent(st, 'codex', 'c1')!)).toMatchObject({ id: PID_MAX + 1, pid: PID_MAX + 1, agent: 'codex', sid: 'c1' })
  })
  test('the host pid follows the latest event of the session', () => {
    const st = emptyState()
    feed(st, codex({ kind: 'session', cwdName: 'r' }), codex({ kind: 'turn', phase: 'start' }, { pid: 901 }))
    expect(st.sessions.size).toBe(1)
    expect(byAgent(st, 'codex', 'c1')!.pid).toBe(901)
  })
})
```

In `daemon/server.spec.ts`, replace:

```ts
    expect(j.sessions[0].displayName).toBe('infra')
  })
  test('the new bodies land in the state: repo, agent task, idle time', async () => {
```

with:

```ts
    expect(j.sessions[0].displayName).toBe('infra')
  })
  test('a Codex session lands with its agent and an id above the pid range', async () => {
    expect((await post([ev({ agent: 'codex', pid: 900, sid: 'cx', epoch: 0, seq: 0, kind: 'session', cwdName: 'x', repo: 'x' })])).status).toBe(204)
    const j: any = await (await fetch(`${base}/state`, { headers: cookie })).json()
    expect(j.sessions[0]).toMatchObject({ agent: 'codex', id: 4194305, sid: 'cx' })
  })
  test('the new bodies land in the state: repo, agent task, idle time', async () => {
```

- [ ] **Step 2: Run to see them fail**

```bash
rtk bun test daemon/reduce.spec.ts daemon/server.spec.ts
```

Expected: FAIL, in `agents and ids` (`nextId`, `byKey`, `agent` undefined), in the codex server test, and in `bye exit removes the session and reports it`.

- [ ] **Step 3: Wire types**

In `shared/wire.ts`, in `SessionView`, replace the first line of the type body:

```ts
  pid: number; sid: string; displayName: string; cwdName: string; repo: string; model: string; status: Status; seat: number | null
```

with:

```ts
  id: number; agent: AgentKind // id is the daemon's identity of the session (the pid for Claude Code)
  pid: number; sid: string; displayName: string; cwdName: string; repo: string; model: string; status: Status; seat: number | null // pid: legacy, removed in Task 4
```

In `Patch`, replace:

```ts
  | { kind: 'removed'; pid: number }
```

with:

```ts
  | { kind: 'removed'; id: number; pid: number } // pid: legacy copy of id, removed in Task 4
```

- [ ] **Step 4: Daemon reduce, mechanical part**

```bash
sed -i -E 's/\bs\.pid\b/s.id/g' daemon/reduce.ts daemon/sweep.ts
```

Then in `daemon/sweep.ts` put back the one use that is a real process id. Replace:

```ts
    if (!alive(s.id)) {
```

with:

```ts
    if (!alive(s.pid)) {
```

- [ ] **Step 5: Daemon reduce, the edits the sed cannot do**

In `daemon/reduce.ts`, replace the import line:

```ts
import { ISLAND_SIZE, ISLANDS, MAX_SESSIONS, SEATS, islandOf, type AgentView, type Flight, type Limit, type Patch, type RecentEvent, type SessionView, type Status, type WireEvent } from '../shared/wire'
```

with:

```ts
import { ISLAND_SIZE, ISLANDS, MAX_SESSIONS, PID_MAX, SEATS, islandOf, type AgentKind, type AgentView, type Flight, type Limit, type Patch, type RecentEvent, type SessionView, type Status, type WireEvent } from '../shared/wire'
```

Replace the first line of the `Session` type body:

```ts
  pid: number; sid: string; epoch: number; lastSeq: number
```

with:

```ts
  id: number // the daemon's identity: the pid for Claude Code, a number above PID_MAX for the other agents
  pid: number // the process the last hook saw: the session's own for Claude Code, the tool's host process for the others
  agent: AgentKind
  key: string | null // agent:sid for the other agents, null for Claude Code
  sid: string; epoch: number; lastSeq: number
```

Replace the `State` type and `emptyState`:

```ts
export type State = { sessions: Map<number, Session>; outbound: Outbound[]; floorBorn: Map<string, number> }
```

with:

```ts
export type State = { sessions: Map<number, Session>; byKey: Map<string, number>; nextId: number; outbound: Outbound[]; floorBorn: Map<string, number> }
```

```ts
export const emptyState = (): State => ({ sessions: new Map(), outbound: [], floorBorn: new Map() })
```

with:

```ts
export const emptyState = (): State => ({ sessions: new Map(), byKey: new Map(), nextId: PID_MAX + 1, outbound: [], floorBorn: new Map() })
```

In `view`, replace the start of the returned object (after the sed it reads `pid: s.id`):

```ts
    pid: s.id, sid: s.sid,
```

with:

```ts
    id: s.id, pid: s.id /* legacy copy of id for the page, removed in Task 4 */, agent: s.agent, sid: s.sid,
```

Replace the head of `create`:

```ts
function create(state: State, pid: number, now: number): Session {
  const s: Session = {
    pid, sid: '', epoch:
```

with:

```ts
const keyOf = (agent: AgentKind, sid: string): string => `${agent}:${sid}`

function create(state: State, e: WireEvent, now: number): Session {
  const agent = e.agent ?? 'claude-code'
  const id = agent === 'claude-code' ? e.pid : state.nextId++
  const s: Session = {
    id, pid: e.pid, agent, key: agent === 'claude-code' ? null : keyOf(agent, e.sid), sid: '', epoch:
```

and its tail:

```ts
  s.displayName = nameFor(state, `pid ${pid}`, pid)
  state.sessions.set(pid, s)
  return s
```

with:

```ts
  s.displayName = nameFor(state, agent === 'claude-code' ? `pid ${e.pid}` : agent, id)
  state.sessions.set(id, s)
  if (s.key !== null) state.byKey.set(s.key, id)
  return s
```

Replace `remove`:

```ts
export function remove(state: State, pid: number, fx: Effects): void {
  if (!state.sessions.delete(pid)) return
  state.outbound = state.outbound.filter((o) => o.from !== pid)
  fx.removed.push(pid)
  fx.changed.delete(pid)
  relayout(state, fx)
}
```

with:

```ts
export function remove(state: State, id: number, fx: Effects): void {
  const s = state.sessions.get(id)
  if (!s) return
  state.sessions.delete(id)
  if (s.key !== null) state.byKey.delete(s.key)
  state.outbound = state.outbound.filter((o) => o.from !== id)
  fx.removed.push(id)
  fx.changed.delete(id)
  relayout(state, fx)
}
```

In `resolveTo`, replace `if (hit) return hit.pid` with:

```ts
    if (hit) return hit.id
```

Replace the head of `reduce`:

```ts
  let s = state.sessions.get(e.pid)
  if (!s) {
    if (e.kind === 'bye' || state.sessions.size >= MAX_SESSIONS) return fx
    s = create(state, e.pid, now)
  }
```

with:

```ts
  const agent = e.agent ?? 'claude-code'
  if (agent !== 'claude-code' && e.sid === '') return fx
  const known = agent === 'claude-code' ? e.pid : state.byKey.get(keyOf(agent, e.sid))
  let s = known === undefined ? undefined : state.sessions.get(known)
  if (!s) {
    if (e.kind === 'bye' || state.sessions.size >= MAX_SESSIONS) return fx
    s = create(state, e, now)
  }
```

and, a few lines below, replace:

```ts
  s.lastSeq = e.seq
  s.sid = e.sid
```

with:

```ts
  s.lastSeq = e.seq
  s.pid = e.pid
  s.sid = e.sid
```

Replace the body of `patches`:

```ts
  const out: Patch[] = fx.removed.map((pid) => ({ kind: 'removed', pid }))
  for (const pid of fx.changed) {
    const s = state.sessions.get(pid)
```

with:

```ts
  const out: Patch[] = fx.removed.map((id) => ({ kind: 'removed', id, pid: id }))
  for (const id of fx.changed) {
    const s = state.sessions.get(id)
```

- [ ] **Step 6: The page fixture keeps matching the compat type**

In `web/fixtures.ts`, replace:

```ts
  pid, sid: `sid-${pid}`, displayName:
```

with:

```ts
  id: pid, agent: 'claude-code', pid, sid: `sid-${pid}`, displayName:
```

- [ ] **Step 7: Grep gate (there is no compiler for daemon/)**

```bash
rtk grep -nw pid daemon/reduce.ts daemon/sweep.ts
```

Expected hits in `daemon/reduce.ts`: the `Session.pid` field, `create` (`pid: e.pid` and the `pid ${e.pid}` name), the two `e.pid` reads in `reduce` (`known` and `s.pid = e.pid`), `view` (`pid: s.id`, no `s.pid`) and `patches` (`pid: id`). In `daemon/sweep.ts`: `isAlive(pid)`, `process.kill(pid, 0)`, the `Alive` type, and `alive(s.pid)`. Any other `s.pid` means the sed missed a spot.

```bash
rtk grep -n "state.sessions.get(e.pid)\|create(state, e.pid" daemon/reduce.ts
```

Expected: no output.

- [ ] **Step 8: Run**

```bash
rtk bun test daemon shared
```

Expected: PASS (all existing daemon and shared tests, plus the new ones).

```bash
rtk bunx tsc --noEmit -p .
```

Expected: no output.

- [ ] **Step 9: Commit**

```bash
rtk git add shared/wire.ts daemon/reduce.ts daemon/sweep.ts daemon/reduce.spec.ts daemon/server.spec.ts web/fixtures.ts && rtk git commit -m "feat(daemon): identify sessions by id, key other agents by agent and sid"
```

---

### Task 4: The page identifies sessions by id, drop the pid copies

**Files:**
- Modify: `web/anim.ts`, `web/effects.ts`, `web/labels.ts`, `web/floors.ts`, `web/look.ts`, `web/main.ts`, `web/scene.ts`, `web/sprites.ts`, `web/fixtures.ts`, `shared/pseudo.ts`, `shared/wire.ts`, `daemon/reduce.ts`
- Test: `web/anim.spec.ts`, `web/floors.spec.ts`, `web/look.spec.ts`, `web/scene.spec.ts`, `web/sprites.spec.ts`, `web/labels.spec.ts`, `shared/pseudo.spec.ts`, `daemon/reduce.spec.ts`, `daemon/server.spec.ts`

- [ ] **Step 1: Write the failing tests**

In `daemon/reduce.spec.ts`, replace the line changed in Task 3:

```ts
    expect(patches(st, fx)).toEqual([{ kind: 'removed', id: 42, pid: 42 }])
```

with:

```ts
    expect(patches(st, fx)).toEqual([{ kind: 'removed', id: 42 }])
```

and, in the test `a floor change shows in the patch of every moved session`, replace `p.session.pid + ':' + p.session.floor` with:

```ts
p.session.id + ':' + p.session.floor
```

In `daemon/server.spec.ts`, in the test added in Task 3, add one assertion after the `toMatchObject` line:

```ts
    expect(j.sessions[0].pid).toBeUndefined()
```

In `web/scene.spec.ts`, append:

```ts
describe('identity by id', () => {
  test('the fixture identifies a session by id only', () => {
    const s = sv(7, 0)
    expect(s.id).toBe(7)
    expect('pid' in s).toBe(false)
    expect(s.agent).toBe('claude-code')
  })
  test('an id above the pid range is a normal actor and a normal helper owner', () => {
    const sc = new Scene()
    const s = sv(4194305, 0, { agent: 'codex', agents: [{ id: 'g1', type: 'subagent', desc: '', startedAt: 0 }] })
    sc.sync([s], true)
    expect(sc.actors.get(4194305)!.id).toBe(4194305)
    expect(sc.helpers.get('4194305:g1')!.id).toBe(4194305)
  })
})
```

- [ ] **Step 2: Run to see them fail**

```bash
rtk bun test daemon/reduce.spec.ts daemon/server.spec.ts web/scene.spec.ts
```

Expected: FAIL, the patch still has `pid`, the fixture still has `pid`, `Actor.id` is undefined.

- [ ] **Step 3: Mechanical rename in the page and the pseudo book**

```bash
sed -i -E 's/\bpid\b/id/g' web/anim.ts web/effects.ts web/labels.ts web/floors.ts web/look.ts web/main.ts web/scene.ts web/sprites.ts shared/pseudo.ts web/anim.spec.ts web/floors.spec.ts web/look.spec.ts web/scene.spec.ts web/sprites.spec.ts shared/pseudo.spec.ts
```

Not in the list on purpose: `web/fixtures.ts` and `web/labels.spec.ts` (edited by hand below), `web/panel.spec.ts` (its `'pid 42'` is a display name, not an identity), `shared/wire.ts` and `daemon/` (edited by hand).

- [ ] **Step 4: The fixture, by hand**

Replace the whole of `web/fixtures.ts` with:

```ts
// A SessionView for the specs: idle at a seat, override what the test is about.
import type { SessionView } from '../shared/wire'

export const sv = (id: number, seat: number | null, over: Partial<SessionView> = {}): SessionView => ({
  id, agent: 'claude-code', sid: `sid-${id}`, displayName: `s${id}`, cwdName: '', repo: '', model: '', status: 'idle', seat, floor: 0, agents: [],
  ctxTokens: 0, ctxWindow: 0, cost: 0, arrivedAt: 0, idleSince: null, lastToolFailedAt: null, recent: [], ...over,
})
```

- [ ] **Step 5: The label spec, by hand (it already has a parameter named `id`)**

In `web/labels.spec.ts`, replace lines 5 and 6:

```ts
const ses = (pid: number, status: Tag['status'] = 'idle'): Tag => ({ key: `session:${pid}`, kind: 'session', pid, status })
const agent = (pid: number, id = 'a', status: Tag['status'] = 'working'): Tag => ({ key: `agent:${pid}:${id}`, kind: 'agent', pid, status })
```

with:

```ts
const ses = (id: number, status: Tag['status'] = 'idle'): Tag => ({ key: `session:${id}`, kind: 'session', id, status })
const agent = (owner: number, id = 'a', status: Tag['status'] = 'working'): Tag => ({ key: `agent:${owner}:${id}`, kind: 'agent', id: owner, status })
```

and line 8:

```ts
const over = (t: Tag) => ({ key: t.key, kind: t.kind, pid: t.pid })
```

with:

```ts
const over = (t: Tag) => ({ key: t.key, kind: t.kind, id: t.id })
```

- [ ] **Step 6: Drop the legacy copies**

In `shared/wire.ts`, replace:

```ts
  id: number; agent: AgentKind // id is the daemon's identity of the session (the pid for Claude Code)
  pid: number; sid: string; displayName: string; cwdName: string; repo: string; model: string; status: Status; seat: number | null // pid: legacy, removed in Task 4
```

with:

```ts
  id: number; agent: AgentKind // id is the daemon's identity of the session (the pid for Claude Code)
  sid: string; displayName: string; cwdName: string; repo: string; model: string; status: Status; seat: number | null
```

and:

```ts
  | { kind: 'removed'; id: number; pid: number } // pid: legacy copy of id, removed in Task 4
```

with:

```ts
  | { kind: 'removed'; id: number }
```

In `daemon/reduce.ts`, in `view`, replace `id: s.id, pid: s.id /* legacy copy of id for the page, removed in Task 4 */, agent: s.agent, sid: s.sid,` with:

```ts
    id: s.id, agent: s.agent, sid: s.sid,
```

and in `patches` replace `({ kind: 'removed', id, pid: id })` with:

```ts
({ kind: 'removed', id })
```

- [ ] **Step 7: Grep gates (no compiler covers web/ or daemon/)**

```bash
rtk grep -rnw pid web shared
```

Expected: exactly these, and nothing else: `web/panel.spec.ts` (`'pid 42'`), `shared/wire.ts` (the wire `Base`, the `pid` in `parseEvent`, comments), `shared/wire.spec.ts` (wire events). No hit in `shared/pseudo*`.

```bash
rtk grep -rnE "\.pid\b" web shared/pseudo.ts shared/pseudo.spec.ts
```

Expected: no output.

```bash
rtk grep -rnE "\b(session|p\.session|hit|h|a|s|v|x)\.pid\b" daemon --include=*.ts
```

Expected: only `s.pid` in `daemon/sweep.ts` (`alive(s.pid)`) and `daemon/reduce.ts` (`s.pid = e.pid`).

- [ ] **Step 8: Run the full gate once**

```bash
rtk bun test daemon shared web
```

Expected: PASS.

```bash
rtk bunx tsc --noEmit -p .
```

Expected: no output.

```bash
bun build web/main.ts --outdir dist-ci --target browser --minify
```

Expected: a bundle is written to `dist-ci/`, no error.

- [ ] **Step 9: Commit**

```bash
rtk git add -A web shared daemon && rtk git commit -m "refactor(web): identify sessions by id"
```

---

### Task 5: Sequence dedup for Claude Code only

**Files:**
- Modify: `daemon/reduce.ts`
- Test: `daemon/reduce.spec.ts`

- [ ] **Step 1: Write the failing test**

Append to `daemon/reduce.spec.ts`:

```ts
describe('order for the other agents', () => {
  const same = (body: Body, agent: 'codex' | 'antigravity' = 'codex') => ev(body, { agent, pid: 900, sid: 'x1', epoch: 0, seq: 0 })
  test('Codex events that all carry epoch 0 and seq 0 are all applied', () => {
    const st = emptyState()
    feed(st, same({ kind: 'session', cwdName: 'r' }), same({ kind: 'turn', phase: 'start' }), same({ kind: 'tool', phase: 'start', id: 't1', tool: 'Bash' }))
    const s = [...st.sessions.values()][0]!
    expect(s.turnActive).toBe(true)
    expect(s.tool).toBe('Bash')
  })
  test('the same holds for Antigravity', () => {
    const st = emptyState()
    feed(st, same({ kind: 'session', cwdName: 'r' }, 'antigravity'), same({ kind: 'turn', phase: 'start' }, 'antigravity'))
    expect([...st.sessions.values()][0]!.turnActive).toBe(true)
  })
  test('Claude Code still drops a replayed seq', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }, { seq: 5 }), ev({ kind: 'turn', phase: 'start' }, { seq: 5 }))
    expect(one(st).turnActive).toBe(false)
  })
})
```

- [ ] **Step 2: Run to see it fail**

```bash
rtk bun test daemon/reduce.spec.ts
```

Expected: FAIL, `Codex events that all carry epoch 0 and seq 0` (only the first event is applied: `s.turnActive` is `false`).

- [ ] **Step 3: Implement**

In `daemon/reduce.ts`, replace:

```ts
  if (e.epoch < s.epoch) return fx
  if (e.epoch !== s.epoch) {
    s.epoch = e.epoch
    s.lastSeq = -1
  }
  if (e.seq <= s.lastSeq) return fx
  s.lastSeq = e.seq
  s.pid = e.pid
```

with:

```ts
  // Claude Code stamps epoch and seq from its own outbox. The adapters of the other agents post synchronously and send 0 and 0: arrival order is the event order.
  if (s.agent === 'claude-code') {
    if (e.epoch < s.epoch) return fx
    if (e.epoch !== s.epoch) {
      s.epoch = e.epoch
      s.lastSeq = -1
    }
    if (e.seq <= s.lastSeq) return fx
    s.lastSeq = e.seq
  }
  s.pid = e.pid
```

- [ ] **Step 4: Run to see it pass**

```bash
rtk bun test daemon/reduce.spec.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
rtk git add daemon/reduce.ts daemon/reduce.spec.ts && rtk git commit -m "fix(daemon): sequence dedup for Claude Code only"
```

---

### Task 6: A turn end clears pending permissions of the other agents

The `bye` for an unknown key already creates nothing: the guard `e.kind === 'bye'` in `reduce` runs before `create`, for the pid path and the key path alike, and Task 3 tests it. This task adds the turn-end rule for the non-Claude-Code agents and keeps the settle rule under test. Claude Code keeps its 0.5.0 behaviour: a background subagent can ask a permission after the main turn ended, so a Claude Code turn end leaves pending asks alone (two older tests pin this).

**Files:**
- Modify: `daemon/reduce.ts`
- Test: `daemon/reduce.spec.ts`

- [ ] **Step 1: Write the failing tests**

Append to `daemon/reduce.spec.ts` (`ask` is a function so its `seq` comes after the `turn start` of each test):

```ts
describe('turn end and permissions', () => {
  const ask = () => ev({ kind: 'perm', phase: 'ask', id: 't1:Bash', tool: 'Bash' })
  const viaCodex = (body: Body) => ev(body, { agent: 'codex', pid: 900, sid: 'c1' })
  test('a turn end clears every pending permission of a Codex session', () => {
    const st = emptyState()
    feed(st, viaCodex({ kind: 'session', cwdName: 'r' }), viaCodex({ kind: 'turn', phase: 'start' }), viaCodex({ kind: 'perm', phase: 'ask', id: 't1:Bash', tool: 'Bash' }), viaCodex({ kind: 'perm', phase: 'ask', id: 't1:Edit', tool: 'Edit' }))
    const s = [...st.sessions.values()][0]!
    expect(statusOf(s)).toBe('waiting_perm')
    feed(st, viaCodex({ kind: 'turn', phase: 'end', reason: 'failed' }))
    expect(s.pendingPerms.size).toBe(0)
    expect(statusOf(s)).toBe('idle')
  })
  test('a Claude Code turn end keeps the pending ask: a background agent may still be asking', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }), ask())
    expect(statusOf(one(st))).toBe('waiting_perm')
    feed(st, ev({ kind: 'turn', phase: 'end' }))
    expect(one(st).pendingPerms.size).toBe(1)
    expect(statusOf(one(st))).toBe('waiting_perm')
  })
  test('a settle for an unknown permission id is a no-op', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }), ask())
    feed(st, ev({ kind: 'perm', phase: 'settled', id: 'nope', denied: false }))
    expect(one(st).pendingPerms.size).toBe(1)
    feed(st, ev({ kind: 'perm', phase: 'settled', id: 't1:Bash', denied: false }))
    expect(one(st).pendingPerms.size).toBe(0)
  })
  test('a session is placed from a non-start event once a session body came with it', () => {
    const st = emptyState()
    feed(st, viaCodex({ kind: 'session', cwdName: 'app', repo: 'app' }), viaCodex({ kind: 'tool', phase: 'start', id: 'u1', tool: 'Bash' }))
    const s = [...st.sessions.values()][0]!
    expect(s.placed).toBe(true)
    expect(s.seat).toBe(0)
  })
})
```

- [ ] **Step 2: Run to see them fail**

```bash
rtk bun test daemon/reduce.spec.ts
```

Expected: FAIL on the Codex turn-end test (`pendingPerms.size` is 2, status `waiting_perm`). The Claude Code, settle and placement tests already pass: they pin existing behaviour.

- [ ] **Step 3: Implement**

In `daemon/reduce.ts`, in the `turn` case, in the `else` branch (turn end), replace:

```ts
        s.turnActive = false
        s.failedAt = null
        clearTools(s)
        if (e.cost !== undefined) s.cost = e.cost
```

with:

```ts
        s.turnActive = false
        s.failedAt = null
        // Claude Code background agents can still ask after the main turn ends; the other agents have no such case and may lose the settle
        if (s.agent !== 'claude-code') s.pendingPerms.clear()
        clearTools(s)
        if (e.cost !== undefined) s.cost = e.cost
```

- [ ] **Step 4: Run to see them pass**

```bash
rtk bun test daemon/reduce.spec.ts
```

Expected: PASS, including the older Claude Code tests `a turn end does not settle asks, only a settled event does` and `a pending ask keeps the session busy until it settles`, which stay unchanged.

- [ ] **Step 5: Commit**

```bash
rtk git add daemon/reduce.ts daemon/reduce.spec.ts && rtk git commit -m "fix(daemon): a turn end clears pending permissions"
```

---

### Task 7: Quiet timeouts and host death

**Files:**
- Modify: `daemon/sweep.ts`
- Test: `daemon/sweep.spec.ts`

- [ ] **Step 1: Write the failing tests**

In `daemon/sweep.spec.ts`, replace the two import lines:

```ts
import { emptyState, PAIR_MS, reduce, statusOf } from './reduce'
import { GONE_MS, isAlive, STALE_MS, sweep } from './sweep'
```

with:

```ts
import { emptyState, PAIR_MS, reduce, statusOf, type State } from './reduce'
import { GONE_MS, isAlive, QUIET_GONE_MS, QUIET_STALE_MS, STALE_MS, sweep } from './sweep'
```

Append at the end of the file:

```ts
describe('agents without a heartbeat', () => {
  const hosted = (st: State, agent: 'codex' | 'antigravity', sid: string, hostPid: number, at: number) =>
    reduce(st, { agent, pid: hostPid, sid, epoch: 0, seq: 0, kind: 'session', cwdName: 'r' } as WireEvent, at)
  const sessionOf = (st: State, sid: string) => [...st.sessions.values()].find((s) => s.sid === sid)!

  test('silence past the Claude Code window means nothing; 15 min makes it stale; 30 min later it leaves', () => {
    const st = emptyState()
    hosted(st, 'codex', 'c1', 900, 0)
    sweep(st, STALE_MS + 1, STALE_MS - 4000, () => true)
    expect(statusOf(sessionOf(st, 'c1'))).toBe('idle')
    let t = QUIET_STALE_MS + 1
    sweep(st, t, t - 5000, () => true)
    expect(statusOf(sessionOf(st, 'c1'))).toBe('stale')
    t += GONE_MS + 1
    sweep(st, t, t - 5000, () => true)
    expect(st.sessions.size).toBe(1)
    t += QUIET_GONE_MS
    sweep(st, t, t - 5000, () => true)
    expect(st.sessions.size).toBe(0)
  })
  test('the same quiet rule holds for Antigravity', () => {
    const st = emptyState()
    hosted(st, 'antigravity', 'g1', 901, 0)
    const t = QUIET_STALE_MS + 1
    sweep(st, t, t - 5000, () => true)
    expect(statusOf(sessionOf(st, 'g1'))).toBe('stale')
  })
  test('a dead host pid removes every session of that host, and only those', () => {
    const st = emptyState()
    hosted(st, 'codex', 'c1', 900, 0)
    hosted(st, 'codex', 'c2', 900, 0)
    hosted(st, 'antigravity', 'g1', 901, 0)
    reduce(st, { pid: 42, sid: 's', epoch: 1, seq: 0, kind: 'session', cwdName: 'a' } as WireEvent, 0)
    const fx = sweep(st, 5000, 0, (pid) => pid !== 900)
    expect(fx.removed.length).toBe(2)
    expect([...st.sessions.values()].map((s) => s.agent).sort()).toEqual(['antigravity', 'claude-code'])
    expect(st.byKey.size).toBe(1)
  })
  test('a live host keeps its sessions', () => {
    const st = emptyState()
    hosted(st, 'codex', 'c1', 900, 0)
    hosted(st, 'codex', 'c2', 900, 0)
    const fx = sweep(st, 5000, 0, () => true)
    expect(fx.removed).toEqual([])
    expect(st.sessions.size).toBe(2)
  })
  test('Claude Code keeps its 60 s and 10 min windows', () => {
    const st = start(42, 0)
    sweep(st, STALE_MS + 1, STALE_MS - 4000, () => true)
    expect(statusOf(st.sessions.get(42)!)).toBe('stale')
  })
})
```

- [ ] **Step 2: Run to see them fail**

```bash
rtk bun test daemon/sweep.spec.ts
```

Expected: FAIL, `QUIET_STALE_MS` and `QUIET_GONE_MS` are not exported.

- [ ] **Step 3: Implement**

In `daemon/sweep.ts`, replace the first lines up to `LATE_MS`:

```ts
import { noEffects, PAIR_MS, relayout, remove, resolveTo, type Effects, type State } from './reduce'

export const STALE_MS = 60_000
export const GONE_MS = 10 * 60_000
export const LATE_MS = 30_000
```

with:

```ts
import { noEffects, PAIR_MS, relayout, remove, resolveTo, type Effects, type Session, type State } from './reduce'

export const STALE_MS = 60_000
export const GONE_MS = 10 * 60_000
// Codex and Antigravity send no heartbeat: silence only means the agent waits for the user, so the windows are long.
export const QUIET_STALE_MS = 15 * 60_000
export const QUIET_GONE_MS = 30 * 60_000
export const LATE_MS = 30_000

const staleAfter = (s: Session): number => (s.agent === 'claude-code' ? STALE_MS : QUIET_STALE_MS)
const goneAfter = (s: Session): number => (s.agent === 'claude-code' ? GONE_MS : QUIET_GONE_MS)
```

Replace:

```ts
    if (!s.stale && now - s.lastSeen > STALE_MS) {
```

with:

```ts
    if (!s.stale && now - s.lastSeen > staleAfter(s)) {
```

and:

```ts
    } else if (s.stale && s.staleSince !== null && now - s.staleSince > GONE_MS) remove(state, s.id, fx)
```

with:

```ts
    } else if (s.stale && s.staleSince !== null && now - s.staleSince > goneAfter(s)) remove(state, s.id, fx)
```

(The dead-pid rule, `if (!alive(s.pid))`, already removes every session of a dead host: each session carries the host pid.)

- [ ] **Step 4: Run to see them pass**

```bash
rtk bun test daemon/sweep.spec.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
rtk git add daemon/sweep.ts daemon/sweep.spec.ts && rtk git commit -m "feat(daemon): quiet timeouts for agents without a heartbeat"
```

---

### Task 8: adapters/send.ts and CI

**Files:**
- Create: `adapters/send.ts`
- Test: `adapters/send.spec.ts`
- Modify: `.github/workflows/ci.yml`

- [ ] **Step 1: Write the failing test**

`adapters/send.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { startServer } from '../daemon/server'
import type { WireEvent } from '../shared/wire'
import { portOf, post, tokenOf } from './send'

const TOKEN = 'a'.repeat(64)
const ev = (over: object = {}): WireEvent => ({ agent: 'codex', pid: 900, sid: 'c1', epoch: 0, seq: 0, kind: 'session', cwdName: 'repo', repo: 'repo', ...over }) as WireEvent
const tmp = () => mkdtempSync(join(tmpdir(), 'os-send-'))

describe('portOf', () => {
  test('OPENSPACE_PORT, else 7477, and 7477 again for a bad value', () => {
    expect(portOf({ OPENSPACE_PORT: '8123' })).toBe(8123)
    expect(portOf({})).toBe(7477)
    expect(portOf({ OPENSPACE_PORT: 'x' })).toBe(7477)
    expect(portOf({ OPENSPACE_PORT: '70000' })).toBe(7477)
    expect(portOf({ OPENSPACE_PORT: '0' })).toBe(7477)
  })
})

describe('tokenOf', () => {
  test('reads OPENSPACE_TOKEN_FILE, trimmed', () => {
    const file = join(tmp(), 'tok')
    writeFileSync(file, `${TOKEN}\n`)
    expect(tokenOf({ OPENSPACE_TOKEN_FILE: file })).toBe(TOKEN)
  })
  test('falls back to <config dir>/openspace/token', () => {
    const dir = tmp()
    mkdirSync(join(dir, 'openspace'))
    writeFileSync(join(dir, 'openspace', 'token'), `${TOKEN}\n`)
    expect(tokenOf({ CLAUDE_CONFIG_DIR: dir })).toBe(TOKEN)
  })
  test('an unreadable file gives an empty token, never a throw', () => {
    expect(tokenOf({ OPENSPACE_TOKEN_FILE: join(tmp(), 'missing') })).toBe('')
  })
})

describe('post', () => {
  test('sends the batch as JSON with the token header to 127.0.0.1', async () => {
    const seen: { url: string; init: any }[] = []
    const fake = (async (url: string, init: any) => { seen.push({ url, init }); return new Response(null, { status: 204 }) }) as unknown as typeof fetch
    expect(await post([ev()], { port: 7777, token: TOKEN, fetch: fake })).toBe(true)
    expect(seen[0]?.url).toBe('http://127.0.0.1:7777/ingest')
    expect(seen[0]?.init.method).toBe('POST')
    expect(seen[0]?.init.headers).toEqual({ 'Content-Type': 'application/json', 'X-Openspace-Token': TOKEN })
    expect(JSON.parse(seen[0]?.init.body)[0].kind).toBe('session')
  })
  test('false, no throw, when fetch rejects', async () => {
    const fake = (async () => { throw new Error('refused') }) as unknown as typeof fetch
    expect(await post([ev()], { port: 7777, token: TOKEN, fetch: fake })).toBe(false)
  })
  test('false when the daemon does not answer 204', async () => {
    const fake = (async () => new Response(null, { status: 401 })) as unknown as typeof fetch
    expect(await post([ev()], { port: 7777, token: TOKEN, fetch: fake })).toBe(false)
  })
  test('nothing is sent without events or without a token', async () => {
    let calls = 0
    const fake = (async () => { calls++; return new Response(null, { status: 204 }) }) as unknown as typeof fetch
    expect(await post([], { port: 7777, token: TOKEN, fetch: fake })).toBe(false)
    expect(await post([ev()], { port: 7777, token: '', fetch: fake })).toBe(false)
    expect(calls).toBe(0)
  })
  test('reaches a real daemon', async () => {
    const pub = tmp()
    writeFileSync(join(pub, 'index.html'), '<p>room</p>')
    const srv = startServer({ port: 0, token: TOKEN, publicDir: pub, alive: () => true, sweepMs: 60_000, pingMs: 60_000 })
    try {
      expect(await post([ev()], { port: srv.server.port, token: TOKEN })).toBe(true)
      expect(srv.state.sessions.size).toBe(1)
      expect([...srv.state.sessions.values()][0]).toMatchObject({ agent: 'codex', pid: 900, sid: 'c1' })
    } finally {
      srv.stop()
    }
  })
})
```

- [ ] **Step 2: Run to see it fail**

```bash
rtk bun test adapters/send.spec.ts
```

Expected: FAIL, `./send` cannot be resolved.

- [ ] **Step 3: Implement**

`adapters/send.ts`:

```ts
// Posts adapter events to the local daemon. Port and token come from the wrapper's environment, else from the same place the daemon uses. No retry, no outbox: a lost batch is repaired by the next event.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { configDir } from '../daemon/token'
import type { WireEvent } from '../shared/wire'

export const TIMEOUT_MS = 500

type Env = Record<string, string | undefined>

export function portOf(env: Env = process.env): number {
  const n = Number(env.OPENSPACE_PORT ?? 7477)
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : 7477
}

export function tokenOf(env: Env = process.env): string {
  const file = env.OPENSPACE_TOKEN_FILE || join(configDir(env), 'token')
  try {
    return readFileSync(file, 'utf8').trim()
  } catch {
    return ''
  }
}

export async function post(events: WireEvent[], o: { port: number; token: string; fetch?: typeof fetch }): Promise<boolean> {
  if (events.length === 0 || o.token === '') return false
  try {
    const r = await (o.fetch ?? fetch)(`http://127.0.0.1:${o.port}/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': o.token },
      body: JSON.stringify(events),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return r.status === 204
  } catch {
    return false
  }
}
```

- [ ] **Step 4: CI runs the adapter specs**

In `.github/workflows/ci.yml`, replace:

```yaml
        run: bun test daemon shared web
```

with:

```yaml
        run: bun test daemon shared web adapters
```

- [ ] **Step 5: Run to see it pass**

```bash
rtk bun test adapters/send.spec.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
rtk git add adapters/send.ts adapters/send.spec.ts .github/workflows/ci.yml && rtk git commit -m "feat(adapters): local daemon sender"
```

---

### Task 9: adapters/common.ts, the test kit and the Codex mapper

**Files:**
- Create: `adapters/common.ts`, `adapters/testkit.ts`, `adapters/codex.ts`
- Test: `adapters/common.spec.ts`, `adapters/codex.spec.ts`

- [ ] **Step 1: Write the failing tests for the helpers**

`adapters/common.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { nonEmpty, rec, repoFromDir, stamp, str } from './common'

describe('rec and str', () => {
  test('rec accepts plain objects only', () => {
    expect(rec({ a: 1 })).toEqual({ a: 1 })
    for (const v of [null, undefined, 'x', 3, [], [1]]) expect(rec(v)).toBeNull()
  })
  test('str accepts non-empty strings only', () => {
    expect(str('a')).toBe('a')
    for (const v of ['', null, undefined, 3, {}, ['a']]) expect(str(v)).toBeUndefined()
  })
})

describe('nonEmpty', () => {
  test('true for a filled string, array or object, and for true', () => {
    expect(nonEmpty('boom')).toBe(true)
    expect(nonEmpty(['x'])).toBe(true)
    expect(nonEmpty({ message: 'x' })).toBe(true)
    expect(nonEmpty(true)).toBe(true)
  })
  test('false for everything that says no error', () => {
    for (const v of ['', [], {}, null, undefined, false, 0]) expect(nonEmpty(v)).toBe(false)
  })
})

describe('stamp', () => {
  test('adds agent, host pid, session id and the two zero counters to every body', () => {
    expect(stamp('codex', 'c1', 900, [{ kind: 'turn', phase: 'start' }, { kind: 'bye', reason: 'end' }])).toEqual([
      { kind: 'turn', phase: 'start', agent: 'codex', pid: 900, sid: 'c1', epoch: 0, seq: 0 },
      { kind: 'bye', reason: 'end', agent: 'codex', pid: 900, sid: 'c1', epoch: 0, seq: 0 },
    ])
  })
})

describe('repoFromDir', () => {
  test('the base name of the nearest ancestor that holds a .git', () => {
    expect(repoFromDir('/w/app/src/lib', (p) => p === '/w/app/.git')).toBe('app')
    expect(repoFromDir('/w/app', (p) => p === '/w/app/.git')).toBe('app')
  })
  test('the folder itself when no ancestor holds one', () => {
    expect(repoFromDir('/w/app/src', () => false)).toBe('src')
    expect(repoFromDir('/w/app/', () => false)).toBe('app')
    expect(repoFromDir('/', () => false)).toBe('')
  })
  test('a probe that throws counts as a miss', () => {
    expect(repoFromDir('/w/app', () => { throw new Error('denied') })).toBe('app')
  })
})
```

- [ ] **Step 2: Run to see it fail**

```bash
rtk bun test adapters/common.spec.ts
```

Expected: FAIL, `./common` cannot be resolved.

- [ ] **Step 3: Implement the helpers**

`adapters/common.ts`:

```ts
// Helpers shared by the mappers. Nothing here reads a text field of a payload.
import { existsSync } from 'node:fs'

import { lastSegment } from '../shared/redact'
import type { AgentKind, Body, WireEvent } from '../shared/wire'

export type RepoOf = (dir: string) => string
export type Mapper = (event: string, payload: unknown, ppid: number, repoOf?: RepoOf) => WireEvent[]

const MAX_UP = 64

export const rec = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
export const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined)

// An error field is tested for emptiness only: its value is never read into an event.
export function nonEmpty(v: unknown): boolean {
  if (typeof v === 'string') return v !== ''
  if (Array.isArray(v)) return v.length > 0
  if (v !== null && typeof v === 'object') return Object.keys(v).length > 0
  return v === true
}

// epoch and seq are 0 and 0: the daemon ignores them for every agent but Claude Code. pid is the tool's host process (the wrapper execs Bun, so the parent stays the host).
export function stamp(agent: AgentKind, sid: string, ppid: number, bodies: Body[]): WireEvent[] {
  return bodies.map((b) => ({ ...b, agent, pid: ppid, sid, epoch: 0, seq: 0 }) as WireEvent)
}

// The base name of the nearest ancestor of dir that holds a .git, else of dir itself. Same rule as the Claude Code mod, so one repo is one floor.
export function repoFromDir(dir: string, exists: (path: string) => boolean = existsSync): string {
  let cur = dir.length > 1 ? dir.replace(/[\\/]+$/, '') : dir
  for (let i = 0; i < MAX_UP && cur !== ''; i++) {
    let found = false
    try {
      found = exists(`${cur}/.git`)
    } catch {
      found = false
    }
    if (found) return lastSegment(cur) || lastSegment(dir)
    const cut = Math.max(cur.lastIndexOf('/'), cur.lastIndexOf('\\'))
    if (cut <= 0) break
    cur = cur.slice(0, cut)
  }
  return lastSegment(dir)
}
```

- [ ] **Step 4: Run to see it pass**

```bash
rtk bun test adapters/common.spec.ts
```

Expected: PASS.

- [ ] **Step 5: The fixture kit**

`adapters/testkit.ts`:

```ts
// Loads the sanitised hook recordings of tests/fixtures/agents for the specs. Not installed.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export type Rec = { agent: string; event: string; ts: number; payload: Record<string, unknown> }

export const load = (name: 'codex' | 'antigravity'): Rec[] =>
  readFileSync(join(import.meta.dir, '..', 'tests', 'fixtures', 'agents', `${name}.jsonl`), 'utf8')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Rec)

// The first record of an event that satisfies the predicate; throws when the fixture has none, so a test never passes on nothing.
export function find(recs: Rec[], event: string, where: (p: Record<string, unknown>) => boolean = () => true): Rec {
  const r = recs.find((x) => x.event === event && where(x.payload))
  if (!r) throw new Error(`no ${event} record matches`)
  return r
}
```

- [ ] **Step 6: Write the failing Codex mapper tests**

`adapters/codex.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { parseEvent, type WireEvent } from '../shared/wire'
import { emptyState, reduce, statusOf, type State } from '../daemon/reduce'
import { mapCodex } from './codex'
import { find, load, type Rec } from './testkit'

const recs = load('codex')
const PPID = 4321
const repoOf = (d: string) => d.split('/').pop() as string
const run = (r: Rec, over: Record<string, unknown> = {}) => mapCodex(r.event, { ...r.payload, ...over }, PPID, repoOf)
const stamped = (sid: unknown) => ({ agent: 'codex', pid: PPID, sid, epoch: 0, seq: 0 })
const SESSION = { kind: 'session', cwdName: 'openspace', repo: 'openspace', model: 'gpt-6-luna' }
const sidOf = (r: Rec) => r.payload.session_id as string
const noAgent = (p: Record<string, unknown>) => p.agent_id === undefined
const withAgent = (p: Record<string, unknown>) => typeof p.agent_id === 'string'

describe('mapCodex, one test per row', () => {
  test('SessionStart gives the session body', () => {
    const r = find(recs, 'SessionStart')
    expect(run(r)).toEqual([{ ...SESSION, ...stamped(sidOf(r)) }])
  })
  test('UserPromptSubmit gives session then turn start', () => {
    const r = find(recs, 'UserPromptSubmit')
    expect(run(r)).toEqual([{ ...SESSION, ...stamped(sidOf(r)) }, { kind: 'turn', phase: 'start', ...stamped(sidOf(r)) }])
  })
  test('a failed PostModelRequest ends the turn with reason failed', () => {
    const r = find(recs, 'PostModelRequest', (p) => p.status === 'failed')
    expect(run(r)).toEqual([{ ...SESSION, ...stamped(sidOf(r)) }, { kind: 'turn', phase: 'end', reason: 'failed', ...stamped(sidOf(r)) }])
  })
  test('a failed PostModelRequest of a subagent does not end the main turn', () => {
    const r = find(recs, 'PostModelRequest', withAgent)
    expect(run(r, { status: 'failed' })).toEqual([{ ...SESSION, ...stamped(sidOf(r)) }])
  })
  test('a completed PostModelRequest only refreshes the session', () => {
    const r = find(recs, 'PostModelRequest', (p) => p.status === 'completed' && noAgent(p))
    expect(run(r)).toEqual([{ ...SESSION, ...stamped(sidOf(r)) }])
  })
  test('Stop gives session then turn end', () => {
    const r = find(recs, 'Stop')
    expect(run(r)).toEqual([{ ...SESSION, ...stamped(sidOf(r)) }, { kind: 'turn', phase: 'end', ...stamped(sidOf(r)) }])
  })
  test('PreToolUse of the main thread gives a tool start without agentId', () => {
    const r = find(recs, 'PreToolUse', noAgent)
    expect(run(r)).toEqual([{ ...SESSION, ...stamped(sidOf(r)) }, { kind: 'tool', phase: 'start', id: r.payload.tool_use_id, tool: r.payload.tool_name, ...stamped(sidOf(r)) }])
  })
  test('PreToolUse of a subagent carries its agentId', () => {
    const r = find(recs, 'PreToolUse', withAgent)
    expect(run(r)).toEqual([{ ...SESSION, ...stamped(sidOf(r)) }, { kind: 'tool', phase: 'start', id: r.payload.tool_use_id, tool: r.payload.tool_name, agentId: r.payload.agent_id, ...stamped(sidOf(r)) }])
  })
  test('PostToolUse settles the permission of the turn and the tool, then ends the tool', () => {
    const r = find(recs, 'PostToolUse', noAgent)
    expect(run(r)).toEqual([
      { ...SESSION, ...stamped(sidOf(r)) },
      { kind: 'perm', phase: 'settled', id: `${r.payload.turn_id}:${r.payload.tool_name}`, denied: false, ...stamped(sidOf(r)) },
      { kind: 'tool', phase: 'end', id: r.payload.tool_use_id, tool: r.payload.tool_name, ...stamped(sidOf(r)) },
    ])
  })
  test('PostToolUse of a subagent ends its tool and settles nothing: the ask is the main thread\'s', () => {
    const out = mapCodex('PostToolUse', { session_id: 's', cwd: '/w/app', turn_id: 't1', tool_name: 'Bash', tool_use_id: 'u1', agent_id: 'a1' }, PPID, repoOf)
    expect(out.map((e) => e.kind)).toEqual(['session', 'tool'])
    expect(out[1]).toMatchObject({ kind: 'tool', phase: 'end', id: 'u1', agentId: 'a1' })
  })
  test('PermissionRequest asks with the turn id and the tool name', () => {
    const r = find(recs, 'PermissionRequest')
    expect(run(r)).toEqual([{ ...SESSION, ...stamped(sidOf(r)) }, { kind: 'perm', phase: 'ask', id: `${r.payload.turn_id}:${r.payload.tool_name}`, tool: r.payload.tool_name, ...stamped(sidOf(r)) }])
  })
  test('SubagentStart and SubagentStop give agent start and end', () => {
    const a = find(recs, 'SubagentStart')
    expect(run(a)).toEqual([{ ...SESSION, ...stamped(sidOf(a)) }, { kind: 'agent', phase: 'start', agentId: a.payload.agent_id, type: a.payload.agent_type, desc: '', ...stamped(sidOf(a)) }])
    const b = find(recs, 'SubagentStop')
    expect(run(b)).toEqual([{ ...SESSION, ...stamped(sidOf(b)) }, { kind: 'agent', phase: 'end', agentId: b.payload.agent_id, ...stamped(sidOf(b)) }])
  })
  test('SessionEnd gives a bye and no session body (an unknown key must not be created by it)', () => {
    const r = find(recs, 'SessionEnd')
    expect(run(r)).toEqual([{ kind: 'bye', reason: 'end', ...stamped(sidOf(r)) }])
  })
})

describe('mapCodex, edges', () => {
  test('events the plugin never registers, and unknown ones, give nothing', () => {
    expect(run(find(recs, 'PreModelRequest'))).toEqual([])
    expect(mapCodex('Nope', { session_id: 's', cwd: '/w/app' }, PPID, repoOf)).toEqual([])
  })
  test('malformed payloads give nothing and never throw', () => {
    for (const p of [null, undefined, 'x', 7, [], {}, { session_id: 7 }, { session_id: '' }, { cwd: '/w/app' }]) expect(mapCodex('Stop', p, PPID, repoOf)).toEqual([])
  })
  test('a tool event without a tool name or id gives only the session body', () => {
    expect(mapCodex('PreToolUse', { session_id: 's', cwd: '/w/app' }, PPID, repoOf)).toEqual([{ kind: 'session', cwdName: 'app', repo: 'app', ...stamped('s') }])
  })
  test('a call without cwd sends no session body', () => {
    expect(mapCodex('Stop', { session_id: 's' }, PPID, repoOf)).toEqual([{ kind: 'turn', phase: 'end', ...stamped('s') }])
  })
  test('a subagent type is redacted and cut to 40 characters, a missing one is "subagent"', () => {
    const long = mapCodex('SubagentStart', { session_id: 's', agent_id: 'a1', agent_type: 'x'.repeat(100) }, PPID, repoOf)
    expect((long[0] as { type: string }).type.length).toBe(40)
    const none = mapCodex('SubagentStart', { session_id: 's', agent_id: 'a1' }, PPID, repoOf)
    expect((none[0] as { type: string }).type).toBe('subagent')
  })
  test('the repo comes from the injected resolver, the folder name from the last segment', () => {
    const out = mapCodex('SessionStart', { session_id: 's', cwd: '/w/mono/pkg/app' }, PPID, () => 'mono')
    expect(out[0]).toMatchObject({ kind: 'session', cwdName: 'app', repo: 'mono' })
  })
})

describe('mapCodex into the daemon', () => {
  const feed = (st: State, rs: Rec[]) => {
    for (const r of rs) for (const e of mapCodex(r.event, r.payload, PPID, repoOf)) {
      const parsed = parseEvent(e)
      expect(parsed).not.toBeNull()
      reduce(st, parsed as WireEvent, 1000)
    }
  }
  const mine = (sid: string) => recs.filter((r) => r.payload.session_id === sid)
  const sessionOf = (st: State) => [...st.sessions.values()][0]!

  test('a permission ask is cleared by the next PostToolUse, and the turn ends idle', () => {
    const sid = sidOf(find(recs, 'PermissionRequest'))
    const rs = mine(sid)
    const ask = rs.findIndex((r) => r.event === 'PermissionRequest')
    const settle = rs.findIndex((r, i) => i > ask && r.event === 'PostToolUse')
    const stop = rs.findIndex((r, i) => i > settle && r.event === 'Stop')
    const st = emptyState()
    feed(st, rs.slice(0, ask + 1))
    expect(statusOf(sessionOf(st))).toBe('waiting_perm')
    feed(st, rs.slice(ask + 1, settle + 1))
    expect(statusOf(sessionOf(st))).toBe('working')
    feed(st, rs.slice(settle + 1, stop + 1))
    expect(statusOf(sessionOf(st))).toBe('idle')
  })
  test('a subagent shows from SubagentStart to SubagentStop and its tool is its own', () => {
    const sid = sidOf(find(recs, 'SubagentStart'))
    const rs = mine(sid)
    const start = rs.findIndex((r) => r.event === 'SubagentStart')
    const tool = rs.findIndex((r, i) => i > start && r.event === 'PreToolUse' && withAgent(r.payload))
    const stop = rs.findIndex((r) => r.event === 'SubagentStop')
    const st = emptyState()
    feed(st, rs.slice(0, start + 1))
    expect(sessionOf(st).agents.size).toBe(1)
    feed(st, rs.slice(start + 1, tool + 1))
    expect([...sessionOf(st).agents.values()][0]!.tool).toBe(find(recs, 'PreToolUse', withAgent).payload.tool_name as string)
    feed(st, rs.slice(tool + 1, stop + 1))
    expect(sessionOf(st).agents.size).toBe(0)
  })
  test('a failed model request ends the turn: the avatar does not stay busy', () => {
    const sid = sidOf(find(recs, 'PostModelRequest', (p) => p.status === 'failed'))
    const rs = mine(sid)
    const failed = rs.findIndex((r) => r.event === 'PostModelRequest' && r.payload.status === 'failed')
    const st = emptyState()
    feed(st, rs.slice(0, failed))
    expect(statusOf(sessionOf(st))).toBe('working')
    feed(st, rs.slice(failed, failed + 1))
    expect(statusOf(sessionOf(st))).toBe('idle')
  })
  test('SessionEnd removes the session, and one for an unseen session creates nothing', () => {
    const st = emptyState()
    feed(st, [find(recs, 'SessionStart')])
    expect(st.sessions.size).toBe(1)
    feed(st, [find(recs, 'SessionEnd', (p) => p.session_id === sidOf(find(recs, 'SessionStart')))])
    expect(st.sessions.size).toBe(0)
    feed(st, [find(recs, 'SessionEnd')])
    expect(st.sessions.size).toBe(0)
  })
})
```

- [ ] **Step 7: Run to see it fail**

```bash
rtk bun test adapters/codex.spec.ts
```

Expected: FAIL, `./codex` cannot be resolved.

- [ ] **Step 8: Implement the Codex mapper**

`adapters/codex.ts`:

```ts
// Codex hook payload to wire events. It reads only the fields named below and never a text field (prompt, tool_input, tool_response, last_assistant_message, error, transcript_path).
import { lastSegment, redact } from '../shared/redact'
import type { Body, WireEvent } from '../shared/wire'
import { rec, repoFromDir, stamp, str, type RepoOf } from './common'

function sessionBody(p: Record<string, unknown>, repoOf: RepoOf): Body[] {
  const cwd = str(p.cwd)
  if (!cwd) return []
  const model = str(p.model)
  return [{ kind: 'session', cwdName: redact(lastSegment(cwd), 60), repo: redact(repoOf(cwd), 60), ...(model ? { model: redact(model, 60) } : {}) }]
}

// null: not an event of this adapter. [] : a known event with nothing to say beyond the session body.
function bodiesOf(event: string, p: Record<string, unknown>): Body[] | null {
  const tool = str(p.tool_name)
  const toolId = str(p.tool_use_id)
  const agentId = str(p.agent_id)
  const permId = `${str(p.turn_id) ?? ''}:${tool ?? ''}` // Codex gives the ask no tool_use_id: the turn and the tool name stand for it
  switch (event) {
    case 'SessionStart':
      return []
    case 'UserPromptSubmit':
      return [{ kind: 'turn', phase: 'start' }]
    case 'PostModelRequest':
      // a failed request ends the turn without a Stop; a subagent's failure is not the main turn's
      return p.status === 'failed' && !agentId ? [{ kind: 'turn', phase: 'end', reason: 'failed' }] : []
    case 'Stop':
      return [{ kind: 'turn', phase: 'end' }]
    case 'PreToolUse':
      return tool && toolId ? [{ kind: 'tool', phase: 'start', id: toolId, tool: redact(tool, 60), ...(agentId ? { agentId } : {}) }] : []
    case 'PostToolUse': {
      if (!tool || !toolId) return []
      const end: Body = { kind: 'tool', phase: 'end', id: toolId, tool: redact(tool, 60), ...(agentId ? { agentId } : {}) }
      // the ask belongs to the main thread: a subagent's tool end, same turn and same tool name, must not clear it
      return agentId ? [end] : [{ kind: 'perm', phase: 'settled', id: permId, denied: false }, end]
    }
    case 'PermissionRequest':
      return tool ? [{ kind: 'perm', phase: 'ask', id: permId, tool: redact(tool, 60) }] : []
    case 'SubagentStart':
      return agentId ? [{ kind: 'agent', phase: 'start', agentId, type: redact(str(p.agent_type) ?? 'subagent', 40), desc: '' }] : []
    case 'SubagentStop':
      return agentId ? [{ kind: 'agent', phase: 'end', agentId }] : []
    case 'SessionEnd':
      return [{ kind: 'bye', reason: 'end' }]
    default:
      return null
  }
}

export function mapCodex(event: string, payload: unknown, ppid: number, repoOf: RepoOf = repoFromDir): WireEvent[] {
  const p = rec(payload)
  const sid = p ? str(p.session_id) : undefined
  if (!p || !sid) return []
  const bodies = bodiesOf(event, p)
  if (bodies === null) return []
  // A bye must not carry a session body: for a session the daemon never saw, it would create it just to remove it.
  const all = [...(event === 'SessionEnd' ? [] : sessionBody(p, repoOf)), ...bodies]
  return all.length === 0 ? [] : stamp('codex', sid, ppid, all)
}
```

- [ ] **Step 9: Run to see it pass**

```bash
rtk bun test adapters/codex.spec.ts adapters/common.spec.ts
```

Expected: PASS.

- [ ] **Step 10: Commit**

```bash
rtk git add adapters/common.ts adapters/common.spec.ts adapters/testkit.ts adapters/codex.ts adapters/codex.spec.ts && rtk git commit -m "feat(adapters): Codex hook mapper"
```

---

### Task 10: The Antigravity mapper

**Files:**
- Create: `adapters/antigravity.ts`
- Test: `adapters/antigravity.spec.ts`

- [ ] **Step 1: Write the failing tests**

`adapters/antigravity.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { emptyState, reduce, statusOf, type State } from '../daemon/reduce'
import { parseEvent, type WireEvent } from '../shared/wire'
import { mapAntigravity } from './antigravity'
import { find, load, type Rec } from './testkit'

const recs = load('antigravity')
const PPID = 4321
const repoOf = (d: string) => d.split('/').pop() as string
const run = (r: Rec, over: Record<string, unknown> = {}) => mapAntigravity(r.event, { ...r.payload, ...over }, PPID, repoOf)
const stamped = (sid: unknown) => ({ agent: 'antigravity', pid: PPID, sid, epoch: 0, seq: 0 })
const MODEL = 'gemini-4-neon-medium'
const isRoot = (p: Record<string, unknown>) => p.conversationId === p.rootConversationId
const isChild = (p: Record<string, unknown>) => !isRoot(p)
const scratch = (p: Record<string, unknown>) => isRoot(p) && (p.workspacePaths as unknown[]).length === 0
const inWorkspace = (p: Record<string, unknown>) => isRoot(p) && (p.workspacePaths as unknown[]).length === 1
const rootOf = (r: Rec) => r.payload.rootConversationId as string
const SCRATCH_SESSION = { kind: 'session', cwdName: '', label: 'antigravity', model: MODEL }
const WS_SESSION = { kind: 'session', cwdName: 'openspace', repo: 'openspace', model: MODEL }

describe('mapAntigravity, one test per row', () => {
  test('SessionStart of a root conversation without a workspace: session named antigravity, no repo', () => {
    const r = find(recs, 'SessionStart', scratch)
    const out = run(r)
    expect(out).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }])
    expect('repo' in (out[0] as object)).toBe(false)
  })
  test('SessionStart of a root conversation in a workspace: repo from workspacePaths[0]', () => {
    const r = find(recs, 'SessionStart', inWorkspace)
    expect(run(r)).toEqual([{ ...WS_SESSION, ...stamped(rootOf(r)) }])
  })
  test('SessionStart of a child conversation: an agent start under the root, no session body', () => {
    const r = find(recs, 'SessionStart', isChild)
    expect(run(r)).toEqual([{ kind: 'agent', phase: 'start', agentId: r.payload.conversationId, type: 'subagent', desc: '', ...stamped(rootOf(r)) }])
  })
  test('PreInvocation 0 of the root starts the turn; later invocations only refresh the session', () => {
    const first = find(recs, 'PreInvocation', (p) => isRoot(p) && p.invocationNum === 0 && scratch(p))
    expect(run(first)).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(first)) }, { kind: 'turn', phase: 'start', ...stamped(rootOf(first)) }])
    const later = find(recs, 'PreInvocation', (p) => isRoot(p) && p.invocationNum === 1 && scratch(p))
    expect(run(later)).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(later)) }])
  })
  test('PreInvocation of a child gives nothing', () => {
    expect(run(find(recs, 'PreInvocation', (p) => isChild(p) && p.invocationNum === 0))).toEqual([])
  })
  test('PreToolUse of the root: session then tool start', () => {
    const r = find(recs, 'PreToolUse', scratch)
    const call = r.payload.toolCall as { id: string; name: string }
    expect(run(r)).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }, { kind: 'tool', phase: 'start', id: call.id, tool: call.name, ...stamped(rootOf(r)) }])
  })
  test('PreToolUse of a child: a tool start with agentId, no session body', () => {
    const r = find(recs, 'PreToolUse', isChild)
    const call = r.payload.toolCall as { id: string; name: string }
    expect(run(r)).toEqual([{ kind: 'tool', phase: 'start', id: call.id, tool: call.name, agentId: r.payload.conversationId, ...stamped(rootOf(r)) }])
  })
  test('PostToolUse: ok false only when error is non-empty, its value never read', () => {
    const r = find(recs, 'PostToolUse', scratch)
    const call = r.payload.toolCall as { id: string; name: string }
    const end = { kind: 'tool', phase: 'end', id: call.id, tool: call.name, ...stamped(rootOf(r)) }
    expect(run(r, { error: 'boom' })).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }, { ...end, ok: false }])
    for (const error of ['', null, [], {}]) expect(run(r, { error })).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }, end])
    const { error: _gone, ...without } = r.payload
    expect(mapAntigravity('PostToolUse', without, PPID, repoOf)).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }, end])
  })
  test('PostToolUse of a child carries agentId', () => {
    const r = find(recs, 'PostToolUse', isChild)
    expect(run(r, { error: '' })).toEqual([{ kind: 'tool', phase: 'end', id: (r.payload.toolCall as { id: string }).id, tool: (r.payload.toolCall as { name: string }).name, agentId: r.payload.conversationId, ...stamped(rootOf(r)) }])
  })
  test('Stop of the root ends the turn, unless continuationActive is true', () => {
    const r = find(recs, 'Stop', scratch)
    expect(run(r)).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }, { kind: 'turn', phase: 'end', ...stamped(rootOf(r)) }])
    expect(run(r, { continuationActive: true })).toEqual([{ ...SCRATCH_SESSION, ...stamped(rootOf(r)) }])
  })
  test('Stop of a child ends the agent', () => {
    const r = find(recs, 'Stop', isChild)
    expect(run(r)).toEqual([{ kind: 'agent', phase: 'end', agentId: r.payload.conversationId, ...stamped(rootOf(r)) }])
  })
})

describe('mapAntigravity, edges', () => {
  test('PostInvocation and unknown events give nothing', () => {
    expect(run(find(recs, 'PostInvocation'))).toEqual([])
    expect(mapAntigravity('Nope', { conversationId: 'c', rootConversationId: 'c' }, PPID, repoOf)).toEqual([])
  })
  test('malformed payloads give nothing and never throw', () => {
    for (const p of [null, undefined, 'x', 7, [], {}, { conversationId: 7 }, { conversationId: '' }]) expect(mapAntigravity('Stop', p, PPID, repoOf)).toEqual([])
  })
  test('a tool event without a tool call gives only the session body', () => {
    const out = mapAntigravity('PreToolUse', { conversationId: 'c', rootConversationId: 'c', workspacePaths: ['/w/app'] }, PPID, repoOf)
    expect(out).toEqual([{ kind: 'session', cwdName: 'app', repo: 'app', ...stamped('c') }])
  })
  test('a missing rootConversationId means the conversation is its own root', () => {
    expect(mapAntigravity('Stop', { conversationId: 'c' }, PPID, repoOf)).toEqual([{ kind: 'session', cwdName: '', label: 'antigravity', ...stamped('c') }, { kind: 'turn', phase: 'end', ...stamped('c') }])
  })
  test('with no workspace, a cwd outside the scratch tree is the repo source', () => {
    const out = mapAntigravity('SessionStart', { conversationId: 'c', rootConversationId: 'c', workspacePaths: [], cwd: '/w/app/src' }, PPID, repoOf)
    expect(out[0]).toMatchObject({ cwdName: 'src', repo: 'src' })
  })
  test('a scratch cwd is never the repo source, with either separator', () => {
    for (const cwd of ['/h/.gemini/antigravity/brain/abc/scratch', 'C:\\h\\.gemini\\antigravity\\brain\\abc\\scratch']) {
      const out = mapAntigravity('SessionStart', { conversationId: 'c', rootConversationId: 'c', workspacePaths: [], cwd }, PPID, repoOf)
      expect(out).toEqual([{ kind: 'session', cwdName: '', label: 'antigravity', ...stamped('c') }])
    }
  })
})

describe('mapAntigravity into the daemon', () => {
  const feed = (st: State, rs: Rec[]) => {
    for (const r of rs) for (const e of mapAntigravity(r.event, r.payload, PPID, repoOf)) {
      const parsed = parseEvent(e)
      expect(parsed).not.toBeNull()
      reduce(st, parsed as WireEvent, 1000)
    }
  }
  const childStart = recs.findIndex((r) => r.event === 'SessionStart' && isChild(r.payload))

  test('a subagent conversation is an agent of the root, never a second session', () => {
    const st = emptyState()
    feed(st, recs.slice(0, childStart + 1))
    expect(st.sessions.size).toBe(1)
    expect([...st.sessions.values()][0]!.agents.size).toBe(1)
  })
  test('the whole recording ends with two sessions, both idle, no agent left', () => {
    const st = emptyState()
    feed(st, recs)
    expect(st.sessions.size).toBe(2)
    for (const s of st.sessions.values()) {
      expect(s.agent).toBe('antigravity')
      expect(s.agents.size).toBe(0)
      expect(statusOf(s)).toBe('idle')
    }
  })
  test('the first conversation is placed on its first event even when SessionStart is skipped', () => {
    const st = emptyState()
    const rs = recs.filter((r) => rootOf(r) === rootOf(find(recs, 'SessionStart', scratch)) && r.event !== 'SessionStart')
    feed(st, rs)
    const s = [...st.sessions.values()][0]!
    expect(s.placed).toBe(true)
    expect(s.seat).not.toBeNull()
  })
})
```

- [ ] **Step 2: Run to see it fail**

```bash
rtk bun test adapters/antigravity.spec.ts
```

Expected: FAIL, `./antigravity` cannot be resolved.

- [ ] **Step 3: Implement**

`adapters/antigravity.ts`:

```ts
// Antigravity hook payload to wire events. It reads only the fields named below and never a text field (lastUserInput, toolCall.args, result, error, transcriptPath, artifactDirectoryPath).
import { lastSegment, redact } from '../shared/redact'
import type { Body, WireEvent } from '../shared/wire'
import { nonEmpty, rec, repoFromDir, stamp, str, type RepoOf } from './common'

const SCRATCH = /[\\/]antigravity[\\/]brain[\\/]/ // the per-conversation folder Antigravity uses when no workspace is open

// workspacePaths[0] when there is one, else the cwd unless it is a scratch folder, else nothing.
function dirOf(p: Record<string, unknown>): string | undefined {
  const ws = Array.isArray(p.workspacePaths) ? str(p.workspacePaths[0]) : undefined
  if (ws) return ws
  const cwd = str(p.cwd)
  return cwd && !SCRATCH.test(cwd) ? cwd : undefined
}

function sessionBody(p: Record<string, unknown>, repoOf: RepoOf): Body[] {
  const dir = dirOf(p)
  const model = str(p.modelName)
  return [{
    kind: 'session',
    cwdName: dir ? redact(lastSegment(dir), 60) : '',
    ...(dir ? {} : { label: 'antigravity' }),
    ...(dir ? { repo: redact(repoOf(dir), 60) } : {}),
    ...(model ? { model: redact(model, 60) } : {}),
  }]
}

// Events are stamped with the root conversation id: a child conversation is a subagent of its root, never a session of its own.
export function mapAntigravity(event: string, payload: unknown, ppid: number, repoOf: RepoOf = repoFromDir): WireEvent[] {
  const p = rec(payload)
  const conv = p ? str(p.conversationId) : undefined
  if (!p || !conv) return []
  const root = str(p.rootConversationId) ?? conv
  const isRoot = conv === root
  const call = rec(p.toolCall)
  const toolId = call ? str(call.id) : undefined
  const toolName = call ? str(call.name) : undefined
  const who = isRoot ? {} : { agentId: conv }
  let bodies: Body[]
  switch (event) {
    case 'SessionStart':
      bodies = isRoot ? [] : [{ kind: 'agent', phase: 'start', agentId: conv, type: 'subagent', desc: '' }]
      break
    case 'PreInvocation':
      bodies = isRoot && p.invocationNum === 0 ? [{ kind: 'turn', phase: 'start' }] : []
      break
    case 'PreToolUse':
      bodies = toolId && toolName ? [{ kind: 'tool', phase: 'start', id: toolId, tool: redact(toolName, 60), ...who }] : []
      break
    case 'PostToolUse':
      bodies = toolId && toolName ? [{ kind: 'tool', phase: 'end', id: toolId, tool: redact(toolName, 60), ...who, ...(nonEmpty(p.error) ? { ok: false as const } : {}) }] : []
      break
    case 'Stop':
      bodies = isRoot ? (p.continuationActive === true ? [] : [{ kind: 'turn', phase: 'end' }]) : [{ kind: 'agent', phase: 'end', agentId: conv }]
      break
    default:
      return []
  }
  const all = [...(isRoot ? sessionBody(p, repoOf) : []), ...bodies]
  return all.length === 0 ? [] : stamp('antigravity', root, ppid, all)
}
```

- [ ] **Step 4: Run to see it pass**

```bash
rtk bun test adapters/antigravity.spec.ts
```

Expected: PASS. If `the whole recording ends with two sessions` fails on the count, list the roots of the fixture with `jq -r '.payload.rootConversationId' tests/fixtures/agents/antigravity.jsonl | sort -u` and set the number to the count of distinct roots (the spike names two: the scratch conversation and the workspace one).

- [ ] **Step 5: Commit**

```bash
rtk git add adapters/antigravity.ts adapters/antigravity.spec.ts && rtk git commit -m "feat(adapters): Antigravity hook mapper"
```

---

### Task 11: Privacy test over the fixtures

**Files:**
- Test: `adapters/privacy.spec.ts`

- [ ] **Step 1: Write the test**

`adapters/privacy.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { mapAntigravity } from './antigravity'
import { mapCodex } from './codex'
import { load, type Rec } from './testkit'

const FORBIDDEN_KEYS = new Set(['prompt', 'lastUserInput', 'last_assistant_message', 'tool_input', 'tool_response', 'args', 'result', 'error', 'transcript_path', 'transcriptPath', 'artifactDirectoryPath'])
const CANARY = 'CANARY-7f3a91'
const repoOf = (d: string) => d.split('/').pop() as string

// every string found under a forbidden key
function secretsOf(v: unknown, under = false, out: string[] = []): string[] {
  if (typeof v === 'string') {
    if (under && v.length >= 4) out.push(v)
  } else if (Array.isArray(v)) v.forEach((x) => secretsOf(x, under, out))
  else if (v !== null && typeof v === 'object') for (const [k, x] of Object.entries(v)) secretsOf(x, under || FORBIDDEN_KEYS.has(k), out)
  return out
}

const codexOut = (r: Rec) => mapCodex(r.event, r.payload, 1, repoOf)
const antigravityOut = (r: Rec) => mapAntigravity(r.event, r.payload, 1, repoOf)

describe('privacy over the recordings', () => {
  for (const [name, map] of [['codex', codexOut], ['antigravity', antigravityOut]] as const) {
    test(`${name}: no output string holds a forbidden value, a path or a transcript`, () => {
      const recs = load(name)
      let events = 0
      for (const r of recs) {
        const out = map(r)
        const text = JSON.stringify(out)
        events += out.length
        for (const s of secretsOf(r.payload)) expect(text).not.toContain(s)
        expect(text).not.toContain('/fixture')
        expect(text).not.toContain('.gemini')
        expect(text).not.toContain('brain')
        expect(text).not.toContain('transcript')
      }
      expect(events).toBeGreaterThan(20)
    })
  }
})

describe('privacy with canary values in every forbidden field', () => {
  const codexPayload = (extra: Record<string, unknown> = {}) => ({
    session_id: 's1', turn_id: 't1', cwd: '/w/app', model: 'm', tool_name: 'Bash', tool_use_id: 'u1', status: 'failed',
    prompt: `${CANARY}-prompt`, last_assistant_message: `${CANARY}-reply`, tool_input: { command: `${CANARY}-cmd` }, tool_response: { output: `${CANARY}-out` },
    error: `${CANARY}-err`, transcript_path: `/t/${CANARY}-tp`, ...extra,
  })
  const antigravityPayload = (extra: Record<string, unknown> = {}) => ({
    conversationId: 'c1', rootConversationId: 'c1', modelName: 'm', cwd: '/w/app', workspacePaths: ['/w/app'], invocationNum: 0, stepIdx: 1,
    toolCall: { id: 'i1', name: 'write_file', args: { path: `${CANARY}-arg` } }, result: `${CANARY}-result`, error: `${CANARY}-err`,
    lastUserInput: `${CANARY}-prompt`, transcriptPath: `/t/${CANARY}-tp`, artifactDirectoryPath: `/a/${CANARY}-art`, continuationActive: false, ...extra,
  })

  test('Codex: ten events, with and without a subagent, carry no canary', () => {
    const events = ['SessionStart', 'UserPromptSubmit', 'PostModelRequest', 'Stop', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'SubagentStart', 'SubagentStop', 'SessionEnd']
    let produced = 0
    for (const extra of [{}, { agent_id: 'a1', agent_type: 'default' }]) {
      for (const e of events) {
        const out = mapCodex(e, codexPayload(extra), 1, repoOf)
        produced += out.length
        expect(JSON.stringify(out)).not.toContain(CANARY)
      }
    }
    expect(produced).toBeGreaterThan(20)
  })
  test('Antigravity: five events, root and child, carry no canary', () => {
    const events = ['SessionStart', 'PreInvocation', 'PreToolUse', 'PostToolUse', 'Stop']
    let produced = 0
    for (const extra of [{}, { conversationId: 'c2', cwd: '/h/.gemini/antigravity/brain/c2/scratch', workspacePaths: [] }]) {
      for (const e of events) {
        const out = mapAntigravity(e, antigravityPayload(extra), 1, repoOf)
        produced += out.length
        expect(JSON.stringify(out)).not.toContain(CANARY)
      }
    }
    expect(produced).toBeGreaterThan(8)
  })
  test('an error value never reaches the event, only the ok flag', () => {
    const out = mapAntigravity('PostToolUse', antigravityPayload(), 1, repoOf)
    expect(out.some((e) => (e as { ok?: boolean }).ok === false)).toBe(true)
    expect(JSON.stringify(out)).not.toContain('err')
  })
})

describe('Antigravity recordings: a successful tool is not marked failed', () => {
  test('every PostToolUse fixture has an empty error and maps to a tool end without ok: false', () => {
    const posts = load('antigravity').filter((r) => r.event === 'PostToolUse')
    expect(posts.length).toBeGreaterThan(0)
    for (const r of posts) {
      expect(r.payload.error).toBe('')
      const ends = antigravityOut(r).filter((e) => (e as { kind?: string; phase?: string }).kind === 'tool' && (e as { phase?: string }).phase === 'end')
      expect(ends.length).toBeGreaterThan(0)
      for (const e of ends) expect((e as { ok?: boolean }).ok).not.toBe(false)
    }
  })
})
```

- [ ] **Step 2: Run**

```bash
rtk bun test adapters/privacy.spec.ts
```

Expected: PASS (the mappers already comply; this test pins it). If it fails, a mapper leaks a field: fix the mapper, not the test.

- [ ] **Step 3: Prove the test can fail**

Temporarily edit `adapters/codex.ts`: in the `UserPromptSubmit` case, replace `[{ kind: 'turn', phase: 'start' }]` with `[{ kind: 'turn', phase: 'start', reason: String(p.prompt) } as never]`. Run:

```bash
rtk bun test adapters/privacy.spec.ts
```

Expected: FAIL on the canary test and on the Codex recording test. Revert the edit with `rtk git checkout adapters/codex.ts` and re-run: PASS.

- [ ] **Step 4: Commit**

```bash
rtk git add adapters/privacy.spec.ts && rtk git commit -m "test(adapters): privacy over the recordings and canary values"
```

---

### Task 12: adapters/hook.ts, the entry point

**Files:**
- Create: `adapters/hook.ts`
- Test: `adapters/hook.spec.ts`

- [ ] **Step 1: Write the failing tests**

`adapters/hook.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { startServer } from '../daemon/server'
import { answerFor, eventsFor, main, MAX_STDIN, readCapped } from './hook'
import { find, load } from './testkit'

const TOKEN = 'a'.repeat(64)
const HOOK = join(import.meta.dir, 'hook.ts')
const tmp = () => mkdtempSync(join(tmpdir(), 'os-hook-'))
async function* once(s: string) { yield new TextEncoder().encode(s) }
const tokenFile = () => { const f = join(tmp(), 'token'); writeFileSync(f, `${TOKEN}\n`); return f }
const daemon = () => {
  const pub = tmp()
  writeFileSync(join(pub, 'index.html'), '<p>room</p>')
  return startServer({ port: 0, token: TOKEN, publicDir: pub, alive: () => true, sweepMs: 60_000, pingMs: 60_000 })
}
const run = async (argv: string[], stdin: AsyncIterable<Uint8Array>, env: Record<string, string>) => {
  const out: string[] = []
  const code = await main(argv, stdin, { env, ppid: 4321, write: (s) => { out.push(s) } })
  return { code, out: out.join('') }
}

describe('answers', () => {
  test('Antigravity must print {}, Codex prints nothing', () => {
    expect(answerFor('antigravity')).toBe('{}\n')
    expect(answerFor('codex')).toBe('')
    expect(answerFor('whatever')).toBe('')
  })
})

describe('readCapped', () => {
  test('returns the text, and null past the cap', async () => {
    expect(await readCapped(once('{"a":1}'))).toBe('{"a":1}')
    async function* big() { yield new Uint8Array(MAX_STDIN + 1) }
    expect(await readCapped(big())).toBeNull()
  })
})

describe('eventsFor', () => {
  test('routes to the mapper of the agent, nothing for an unknown agent or bad JSON', () => {
    const r = find(load('codex'), 'Stop')
    expect(eventsFor('codex', 'Stop', JSON.stringify(r.payload), 7).length).toBe(2)
    expect(eventsFor('nope', 'Stop', JSON.stringify(r.payload), 7)).toEqual([])
    expect(eventsFor('codex', 'Stop', 'not json', 7)).toEqual([])
    expect(eventsFor('codex', 'Stop', '', 7)).toEqual([])
  })
})

describe('main', () => {
  test('the answer is given and the code is 0 on garbage input, for every agent', async () => {
    for (const [agent, answer] of [['antigravity', '{}\n'], ['codex', ''], ['unknown', '']] as const) {
      const r = await run([agent, 'Stop'], once('not json'), { OPENSPACE_PORT: '9', OPENSPACE_TOKEN_FILE: tokenFile() })
      expect(r).toEqual({ code: 0, out: answer })
    }
  })
  test('oversized input is dropped without a post, the answer still given', async () => {
    let posts = 0
    async function* big() { yield new Uint8Array(MAX_STDIN + 1) }
    const out: string[] = []
    const code = await main(['antigravity', 'Stop'], big(), { env: {}, ppid: 1, write: (s) => { out.push(s) }, send: async () => { posts++; return true } })
    expect([code, out.join(''), posts]).toEqual([0, '{}\n', 0])
  })
  test('the answer is given when the daemon is down', async () => {
    const payload = JSON.stringify(find(load('antigravity'), 'Stop').payload)
    const r = await run(['antigravity', 'Stop'], once(payload), { OPENSPACE_PORT: '9', OPENSPACE_TOKEN_FILE: tokenFile() })
    expect(r).toEqual({ code: 0, out: '{}\n' })
  })
  test('the answer is given within the timeout when the daemon is slow', async () => {
    const slow = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: async () => { await Bun.sleep(2500); return new Response(null, { status: 204 }) } })
    try {
      const payload = JSON.stringify(find(load('antigravity'), 'Stop').payload)
      const t0 = Date.now()
      const r = await run(['antigravity', 'Stop'], once(payload), { OPENSPACE_PORT: String(slow.port), OPENSPACE_TOKEN_FILE: tokenFile() })
      expect(r).toEqual({ code: 0, out: '{}\n' })
      expect(Date.now() - t0).toBeLessThan(1500)
    } finally {
      slow.stop(true)
    }
  })
  test('a write that throws does not change the exit code', async () => {
    const code = await main(['antigravity', 'Stop'], once('{}'), { env: {}, ppid: 1, write: () => { throw new Error('EPIPE') } })
    expect(code).toBe(0)
  })
})

describe('the real entry point', () => {
  test('delivers an event to the daemon with the parent pid, and answers', async () => {
    const srv = daemon()
    try {
      const payload = JSON.stringify({ session_id: 'e2e-1', cwd: '/w/app', model: 'm' })
      const proc = Bun.spawn([process.execPath, HOOK, 'codex', 'SessionStart'], {
        stdin: new Blob([payload]), stdout: 'pipe', env: { ...process.env, OPENSPACE_PORT: String(srv.server.port), OPENSPACE_TOKEN_FILE: tokenFile() },
      })
      expect(await new Response(proc.stdout).text()).toBe('')
      expect(await proc.exited).toBe(0)
      expect([...srv.state.sessions.values()][0]).toMatchObject({ agent: 'codex', sid: 'e2e-1', pid: process.pid, cwdName: 'app', model: 'm' })
    } finally {
      srv.stop()
    }
  })
  test('prints {} for Antigravity and exits 0 even with the daemon down', async () => {
    const proc = Bun.spawn([process.execPath, HOOK, 'antigravity', 'Stop'], {
      stdin: new Blob(['{}']), stdout: 'pipe', env: { ...process.env, OPENSPACE_PORT: '9', OPENSPACE_TOKEN_FILE: tokenFile() },
    })
    expect(await new Response(proc.stdout).text()).toBe('{}\n')
    expect(await proc.exited).toBe(0)
  })
})
```

- [ ] **Step 2: Run to see it fail**

```bash
rtk bun test adapters/hook.spec.ts
```

Expected: FAIL, `./hook` cannot be resolved.

- [ ] **Step 3: Implement**

`adapters/hook.ts`:

```ts
// openspace-hook <agent> <event>: one hook call in (JSON on stdin), events out to the local daemon, the tool answered.
// It never fails the tool: any error is swallowed, the answer is always given, the exit code is always 0.
import type { WireEvent } from '../shared/wire'
import { mapAntigravity } from './antigravity'
import { mapCodex } from './codex'
import { portOf, post, tokenOf } from './send'

export const MAX_STDIN = 1024 * 1024

export type Deps = { env: Record<string, string | undefined>; ppid: number; write: (s: string) => void; send?: typeof post }

// Antigravity wants {} on stdout, Codex wants nothing.
export const answerFor = (agent: string): string => (agent === 'antigravity' ? '{}\n' : '')

// Past the cap the input is dropped whole: a payload that big is not one of ours.
export async function readCapped(stream: AsyncIterable<Uint8Array>, max = MAX_STDIN): Promise<string | null> {
  const chunks: Uint8Array[] = []
  let total = 0
  for await (const c of stream) {
    total += c.byteLength
    if (total > max) return null
    chunks.push(c)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export function eventsFor(agent: string, event: string, raw: string, ppid: number): WireEvent[] {
  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    return []
  }
  if (agent === 'codex') return mapCodex(event, payload, ppid)
  if (agent === 'antigravity') return mapAntigravity(event, payload, ppid)
  return []
}

export async function main(argv: string[], stdin: AsyncIterable<Uint8Array>, d: Deps): Promise<number> {
  const [agent = '', event = ''] = argv
  try {
    const raw = await readCapped(stdin)
    const events = raw === null ? [] : eventsFor(agent, event, raw, d.ppid)
    if (events.length > 0) await (d.send ?? post)(events, { port: portOf(d.env), token: tokenOf(d.env) })
  } catch {
    // a hook must never fail the tool
  }
  try {
    d.write(answerFor(agent))
  } catch {
    // the pipe may be closed: nothing to do
  }
  return 0
}

if (import.meta.main) {
  const out: string[] = []
  const code = await main(process.argv.slice(2), Bun.stdin.stream(), { env: process.env, ppid: process.ppid, write: (s) => { out.push(s) } })
  await Bun.write(Bun.stdout, out.join(''))
  process.exit(code)
}
```

- [ ] **Step 4: Run to see it pass**

```bash
rtk bun test adapters/hook.spec.ts
```

Expected: PASS. The slow-daemon test takes about 0.6 s: the 500 ms post timeout, then the answer.

- [ ] **Step 5: Commit**

```bash
rtk git add adapters/hook.ts adapters/hook.spec.ts && rtk git commit -m "feat(adapters): openspace-hook entry point"
```

---

### Task 13: The Codex and Antigravity plugins

**Files:**
- Create: `agents/codex/.agents/plugins/marketplace.json`, `agents/codex/plugins/openspace/.codex-plugin/plugin.json`, `agents/codex/plugins/openspace/hooks/hooks.json`, `agents/antigravity/plugin.json`, `agents/antigravity/hooks.json`
- Test: `adapters/manifests.spec.ts`

- [ ] **Step 1: Write the failing test**

`adapters/manifests.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { mapAntigravity } from './antigravity'
import { mapCodex } from './codex'

const root = join(import.meta.dir, '..')
const json = (p: string): any => JSON.parse(readFileSync(join(root, p), 'utf8'))

const CODEX_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PostModelRequest', 'Stop', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'SubagentStart', 'SubagentStop', 'SessionEnd']
const ANTIGRAVITY_EVENTS = ['SessionStart', 'PreInvocation', 'PreToolUse', 'PostToolUse', 'Stop']
const ANTIGRAVITY_TOOL_EVENTS = ['PreToolUse', 'PostToolUse']

describe('agents folder', () => {
  test('no markdown file under agents/, Claude Code would load it as a subagent definition', () => {
    const files = readdirSync(join(root, 'agents'), { recursive: true }).map(String)
    expect(files.filter((f) => f.endsWith('.md'))).toEqual([])
  })
})

describe('Codex plugin', () => {
  test('the marketplace lists the plugin by a local path that holds its manifest', () => {
    const m = json('agents/codex/.agents/plugins/marketplace.json')
    expect(m.name).toBe('openspace')
    expect(m.plugins.length).toBe(1)
    expect(m.plugins[0].name).toBe('openspace')
    expect(m.plugins[0].source).toBe('./plugins/openspace')
    expect(existsSync(join(root, 'agents/codex', m.plugins[0].source, '.codex-plugin/plugin.json'))).toBe(true)
  })
  test('the manifest names the plugin', () => {
    const p = json('agents/codex/plugins/openspace/.codex-plugin/plugin.json')
    expect(p.name).toBe('openspace')
    expect(typeof p.version).toBe('string')
    expect(typeof p.description).toBe('string')
  })
  test('one synchronous command per event, timeout 2, exactly the ten events', () => {
    const h = json('agents/codex/plugins/openspace/hooks/hooks.json').hooks
    expect(Object.keys(h).sort()).toEqual([...CODEX_EVENTS].sort())
    const TOOL = ['PreToolUse', 'PostToolUse', 'PermissionRequest']
    for (const e of CODEX_EVENTS) {
      const group = { hooks: [{ type: 'command', command: `openspace-hook codex ${e}`, timeout: 2 }] }
      expect(h[e]).toEqual([TOOL.includes(e) ? { matcher: '.*', ...group } : group])
    }
  })
  test('the root Claude Code plugin is not inside the Codex marketplace', () => {
    expect(existsSync(join(root, 'agents/codex/.claude-plugin'))).toBe(false)
  })
  test('the mapper knows every registered event', () => {
    const payload = { session_id: 's', turn_id: 't', tool_name: 'Bash', tool_use_id: 'u', agent_id: 'a', agent_type: 'default', status: 'failed', cwd: '/w/app', model: 'm' }
    for (const e of CODEX_EVENTS) expect(mapCodex(e, payload, 1).length).toBeGreaterThan(0)
  })
})

describe('Antigravity plugin', () => {
  test('the manifest names the plugin', () => {
    const p = json('agents/antigravity/plugin.json')
    expect(p.name).toBe('openspace')
    expect(typeof p.version).toBe('string')
    expect(typeof p.description).toBe('string')
  })
  test('hooks sit under the plugin name, exactly the five events, timeout 2', () => {
    const all = json('agents/antigravity/hooks.json')
    expect(Object.keys(all)).toEqual(['openspace'])
    const h = all.openspace
    expect(Object.keys(h).sort()).toEqual([...ANTIGRAVITY_EVENTS].sort())
    for (const e of ANTIGRAVITY_EVENTS) {
      const handler = { type: 'command', command: `openspace-hook antigravity ${e}`, timeout: 2 }
      expect(h[e]).toEqual(ANTIGRAVITY_TOOL_EVENTS.includes(e) ? [{ matcher: '*', hooks: [handler] }] : [handler])
    }
  })
  test('the mapper knows every registered event', () => {
    const payload = { conversationId: 'c', rootConversationId: 'c', invocationNum: 0, toolCall: { id: 'i', name: 'n' }, workspacePaths: ['/w/app'], modelName: 'm' }
    for (const e of ANTIGRAVITY_EVENTS) expect(mapAntigravity(e, payload, 1).length).toBeGreaterThan(0)
  })
})
```

- [ ] **Step 2: Run to see it fail**

```bash
rtk bun test adapters/manifests.spec.ts
```

Expected: FAIL, the JSON files do not exist (`ENOENT`).

- [ ] **Step 3: Create the Codex marketplace and plugin**

`agents/codex/.agents/plugins/marketplace.json`:

```json
{
  "name": "openspace",
  "owner": {
    "name": "openspace"
  },
  "plugins": [
    {
      "name": "openspace",
      "source": "./plugins/openspace",
      "description": "Shows Codex sessions in the openspace office",
      "category": "development"
    }
  ]
}
```

`agents/codex/plugins/openspace/.codex-plugin/plugin.json`:

```json
{
  "name": "openspace",
  "version": "0.6.0",
  "description": "Shows this Codex session in the openspace office on 127.0.0.1. Observe only: sends tool names and statuses, never prompts or tool input.",
  "license": "MIT",
  "keywords": ["openspace", "observability", "local"],
  "interface": {
    "displayName": "openspace",
    "shortDescription": "Live office view of local agent sessions",
    "category": "Developer Tools"
  }
}
```

`agents/codex/plugins/openspace/hooks/hooks.json`:

```json
{
  "hooks": {
    "SessionStart": [{ "hooks": [{ "type": "command", "command": "openspace-hook codex SessionStart", "timeout": 2 }] }],
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "openspace-hook codex UserPromptSubmit", "timeout": 2 }] }],
    "PostModelRequest": [{ "hooks": [{ "type": "command", "command": "openspace-hook codex PostModelRequest", "timeout": 2 }] }],
    "Stop": [{ "hooks": [{ "type": "command", "command": "openspace-hook codex Stop", "timeout": 2 }] }],
    "PreToolUse": [{ "matcher": ".*", "hooks": [{ "type": "command", "command": "openspace-hook codex PreToolUse", "timeout": 2 }] }],
    "PostToolUse": [{ "matcher": ".*", "hooks": [{ "type": "command", "command": "openspace-hook codex PostToolUse", "timeout": 2 }] }],
    "PermissionRequest": [{ "matcher": ".*", "hooks": [{ "type": "command", "command": "openspace-hook codex PermissionRequest", "timeout": 2 }] }],
    "SubagentStart": [{ "hooks": [{ "type": "command", "command": "openspace-hook codex SubagentStart", "timeout": 2 }] }],
    "SubagentStop": [{ "hooks": [{ "type": "command", "command": "openspace-hook codex SubagentStop", "timeout": 2 }] }],
    "SessionEnd": [{ "hooks": [{ "type": "command", "command": "openspace-hook codex SessionEnd", "timeout": 2 }] }]
  }
}
```

- [ ] **Step 4: Create the Antigravity plugin**

`agents/antigravity/plugin.json`:

```json
{
  "name": "openspace",
  "displayName": "openspace",
  "version": "0.6.0",
  "description": "Shows this Antigravity conversation in the openspace office on 127.0.0.1. Observe only: sends tool names and statuses, never prompts, tool arguments or results."
}
```

`agents/antigravity/hooks.json`:

```json
{
  "openspace": {
    "SessionStart": [{ "type": "command", "command": "openspace-hook antigravity SessionStart", "timeout": 2 }],
    "PreInvocation": [{ "type": "command", "command": "openspace-hook antigravity PreInvocation", "timeout": 2 }],
    "PreToolUse": [{ "matcher": "*", "hooks": [{ "type": "command", "command": "openspace-hook antigravity PreToolUse", "timeout": 2 }] }],
    "PostToolUse": [{ "matcher": "*", "hooks": [{ "type": "command", "command": "openspace-hook antigravity PostToolUse", "timeout": 2 }] }],
    "Stop": [{ "type": "command", "command": "openspace-hook antigravity Stop", "timeout": 2 }]
  }
}
```

The handler shape (flat for plain events, `matcher` plus `hooks` for tool events, top-level key = plugin name, `plugin.json` at the plugin root) is the one the spike plugin used, and every registered event fired with it, tool events included. The Codex files above copy the spike plugin too: marketplace `source` as a plain relative path, `matcher: ".*"` on the tool and permission events, manifest in `.codex-plugin/plugin.json`. Task 18 still checks both tools by hand.

- [ ] **Step 5: Run to see it pass**

```bash
rtk bun test adapters/manifests.spec.ts
```

Expected: PASS.

- [ ] **Step 6: The Claude Code plugin still validates with an `agents/` folder**

```bash
claude plugin validate .
```

Expected: `Validation passed` (the icon warning is old and harmless). If the validator rejects `agents/`, stop: rename the folder to `integrations/` in this task, in `install.sh` (Task 14), in the README and in the spec, and say so in the hand-off.

- [ ] **Step 7: Commit**

```bash
rtk git add agents adapters/manifests.spec.ts && rtk git commit -m "feat(agents): Codex and Antigravity plugins"
```

---

### Task 14: The `openspace-hook` wrapper and `install.sh`

**Files:**
- Create: `scripts/hook-wrapper.sh`
- Test: `adapters/wrapper.spec.ts`
- Modify: `install.sh`

- [ ] **Step 1: Write the failing test**

`adapters/wrapper.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SCRIPT = join(import.meta.dir, '..', 'scripts', 'hook-wrapper.sh')

describe('hook-wrapper.sh', () => {
  test('writes an executable wrapper that execs Bun on the hook with the port and the token file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'os-wrap-'))
    const fakeBun = join(dir, 'fake bun') // a space in the path checks the quoting
    writeFileSync(fakeBun, '#!/usr/bin/env bash\nprintf "%s|%s|%s|%s\\n" "$$" "$OPENSPACE_PORT" "$OPENSPACE_TOKEN_FILE" "$*"\n', { mode: 0o755 })
    const out = join(dir, 'bin', 'openspace-hook')
    const w = Bun.spawnSync(['bash', SCRIPT, out, fakeBun, '/opt/os dir/adapters/hook.ts', '7999', '/c dir/openspace/token'])
    expect(w.exitCode).toBe(0)
    expect(statSync(out).mode & 0o777).toBe(0o755)

    const run = Bun.spawn([out, 'codex', 'Stop'], { stdout: 'pipe' })
    const text = await new Response(run.stdout).text()
    await run.exited
    const [pid, port, token, args] = text.trim().split('|')
    expect(Number(pid)).toBe(run.pid) // exec: the process Bun runs in is the one the host started, so its parent stays the host
    expect(port).toBe('7999')
    expect(token).toBe('/c dir/openspace/token')
    expect(args).toBe('/opt/os dir/adapters/hook.ts codex Stop')
  })
  test('refuses a call with missing arguments', () => {
    expect(Bun.spawnSync(['bash', SCRIPT, '/tmp/x']).exitCode).not.toBe(0)
  })
})
```

- [ ] **Step 2: Run to see it fail**

```bash
rtk bun test adapters/wrapper.spec.ts
```

Expected: FAIL, the script does not exist (exit code 127 from `bash`).

- [ ] **Step 3: Implement the script**

`scripts/hook-wrapper.sh`:

```bash
#!/usr/bin/env bash
# Writes the openspace-hook wrapper. Usage: hook-wrapper.sh <out> <bun> <hook.ts> <port> <token-file>
# The wrapper must `exec` Bun: the hook's parent process is the tool's host (codex app-server, language_server), and the daemon uses its pid for liveness.
set -euo pipefail
[ "$#" -eq 5 ] || { echo "usage: hook-wrapper.sh <out> <bun> <hook.ts> <port> <token-file>" >&2; exit 2; }
OUT="$1"
BUN="$2"
HOOK="$3"
PORT="$4"
TOKEN_FILE="$5"
mkdir -p "$(dirname "$OUT")"
{
  echo '#!/usr/bin/env bash'
  printf 'export OPENSPACE_PORT=%q\n' "$PORT"
  printf 'export OPENSPACE_TOKEN_FILE=%q\n' "$TOKEN_FILE"
  printf 'exec %q %q "$@"\n' "$BUN" "$HOOK"
} > "$OUT"
chmod 755 "$OUT"
```

```bash
chmod +x scripts/hook-wrapper.sh
```

- [ ] **Step 4: Run to see it pass**

```bash
rtk bun test adapters/wrapper.spec.ts
```

Expected: PASS.

- [ ] **Step 5: install.sh, option parsing**

In `install.sh`, replace the header comment:

```bash
# Installs the openspace daemon for this user: ~/.local/share/openspace, ~/.local/bin/openspaced and a
# systemd --user unit, then starts it. Run it again after a mod update or a bun upgrade.
```

with:

```bash
# Installs the openspace daemon for this user: ~/.local/share/openspace, ~/.local/bin/openspaced,
# ~/.local/bin/openspace-hook (the command the Codex and Antigravity hooks call) and a systemd --user unit,
# then starts it. Run it again after a mod update or a bun upgrade.
# Options: --codex adds the Codex plugin, --antigravity adds the Antigravity plugin.
```

Replace the line `UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"` with:

```bash
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
HOOK_BIN="$HOME/.local/bin/openspace-hook"

WITH_CODEX=0
WITH_ANTIGRAVITY=0
for ARG in "$@"; do
  case "$ARG" in
    --codex) WITH_CODEX=1 ;;
    --antigravity) WITH_ANTIGRAVITY=1 ;;
    *) echo "openspace: unknown option $ARG (known: --codex, --antigravity)" >&2; exit 2 ;;
  esac
done
```

- [ ] **Step 6: install.sh, copy the adapters**

Replace:

```bash
cp -R "$SRC/daemon" "$SRC/shared" "$DEST.new/"
find "$DEST.new" -name '*.spec.ts' -delete
```

with:

```bash
cp -R "$SRC/daemon" "$SRC/shared" "$SRC/adapters" "$DEST.new/"
find "$DEST.new" -name '*.spec.ts' -delete
rm -f "$DEST.new/adapters/testkit.ts"
```

- [ ] **Step 7: install.sh, the wrapper**

Replace:

```bash
chmod 755 "$BIN"
```

with:

```bash
chmod 755 "$BIN"

# The command the Codex and Antigravity hooks call. They do not inherit CLAUDE_CONFIG_DIR, so the port and the token file are written into it.
bash "$SRC/scripts/hook-wrapper.sh" "$HOOK_BIN" "$BUN" "$DEST/adapters/hook.ts" "${OPENSPACE_PORT:-7477}" "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/openspace/token"
```

- [ ] **Step 8: install.sh, the two plugins**

Replace the last three lines:

```bash
systemctl --user restart openspaced.service
echo "openspace installed. Open this link once in your browser:"
"$BIN" pair
```

with:

```bash
systemctl --user restart openspaced.service

if [ "$WITH_CODEX" = 1 ]; then
  if command -v codex >/dev/null 2>&1; then
    # stdin closed and a timeout: `codex plugin` has been seen to hang
    # marketplace add fails when the marketplace is already there: plugin add decides the outcome
    timeout 60 codex plugin marketplace add "$SRC/agents/codex" </dev/null || echo "openspace: codex plugin marketplace add failed (already added?), trying plugin add anyway." >&2
    if timeout 60 codex plugin add openspace@openspace </dev/null; then
      echo "Codex: plugin added. Open /hooks in Codex and trust the openspace hooks: they stay inert until you do."
    else
      echo "openspace: the Codex plugin could not be added (see above). The daemon is installed." >&2
    fi
  else
    echo "openspace: --codex given but codex is not on PATH, skipped." >&2
  fi
fi

if [ "$WITH_ANTIGRAVITY" = 1 ]; then
  PLUGINS="$HOME/.gemini/config/plugins"
  mkdir -p "$PLUGINS"
  if [ -e "$PLUGINS/openspace" ] && [ ! -L "$PLUGINS/openspace" ]; then
    echo "openspace: $PLUGINS/openspace exists and is not a link, left alone." >&2
  else
    ln -sfn "$SRC/agents/antigravity" "$PLUGINS/openspace"
    echo "Antigravity: plugin linked at $PLUGINS/openspace. Restart Antigravity to load it."
  fi
fi

echo "openspace installed. Open this link once in your browser:"
"$BIN" pair
```

- [ ] **Step 9: Check the script**

```bash
bash -n install.sh
```

Expected: no output.

```bash
rtk grep -n "openspace-hook\|--codex\|--antigravity\|adapters" install.sh
```

Expected: hits in the header, option parsing, the copy, the wrapper call, and both plugin blocks.

- [ ] **Step 10: Run the gate once, then commit**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS.

```bash
rtk git add scripts/hook-wrapper.sh adapters/wrapper.spec.ts install.sh && rtk git commit -m "feat(install): openspace-hook wrapper, --codex and --antigravity"
```

---

### Task 15: The page shows the agent

An avatar has no badge of its own (only subagents wear a chest badge), and a seated avatar's chest is mostly hidden by the desk. The mark is therefore a small outlined patch drawn as an overlay (on top of the desk) beside the head, on the side opposite to the tool bubble. Claude Code avatars are unchanged.

**Files:**
- Create: `web/agents.ts`
- Test: `web/agents.spec.ts`, `web/sprites.spec.ts`, `web/panel.spec.ts`
- Modify: `web/sprites.ts`, `web/panel.ts`, `web/main.ts`, `web/index.html`

- [ ] **Step 1: Write the failing tests**

`web/agents.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { AGENT_NAMES } from '../shared/wire'
import { drawMark, labelText, markOf, MARKS } from './agents'
import { Painter } from './sprites'

const opaque = (p: Painter) => { let n = 0; for (let i = 3; i < p.data.length; i += 4) if (p.data[i] > 0) n++; return n }

describe('marks', () => {
  test('Codex and Antigravity have a 4 by 3 glyph with lit cells and an accent colour; Claude Code has none', () => {
    expect(markOf('claude-code')).toBeNull()
    for (const a of ['codex', 'antigravity'] as const) {
      const m = markOf(a)!
      expect(m.rows.length).toBe(3)
      for (const r of m.rows) expect(r).toMatch(/^[#.]{4}$/)
      expect(m.rows.join('')).toContain('#')
      expect(m.accent).toMatch(/^#[0-9a-f]{6}$/)
    }
  })
  test('the two marks differ in glyph and in colour', () => {
    expect(MARKS.codex.rows).not.toEqual(MARKS.antigravity.rows)
    expect(MARKS.codex.accent).not.toBe(MARKS.antigravity.accent)
  })
  test('a mark paints exactly its 6 by 5 patch, at the given corner', () => {
    const p = new Painter(30, 30)
    drawMark(p, 'codex', 3, 4)
    expect(opaque(p)).toBe(30)
    const px = (x: number, y: number) => p.data[(y * p.w + x) * 4 + 3] as number
    expect(px(3, 4)).toBe(255)
    expect(px(8, 8)).toBe(255)
    expect(px(2, 4)).toBe(0)
    expect(px(9, 4)).toBe(0)
    expect(px(3, 3)).toBe(0)
    expect(px(3, 9)).toBe(0)
  })
  test('Claude Code draws nothing', () => {
    const p = new Painter(30, 30)
    drawMark(p, 'claude-code', 3, 4)
    expect(opaque(p)).toBe(0)
  })
})

describe('labelText', () => {
  test('a session of another agent names it, Claude Code and subagents keep today\'s text', () => {
    expect(labelText('amber otter', 'session', 'codex')).toBe(`amber otter · ${AGENT_NAMES.codex}`)
    expect(labelText('lead', 'session', 'antigravity')).toBe(`lead · ${AGENT_NAMES.antigravity}`)
    expect(labelText('lead', 'session', 'claude-code')).toBe('lead')
    expect(labelText('lead', 'session', undefined)).toBe('lead')
    expect(labelText('Explore', 'agent', 'codex')).toBe('Explore')
  })
})
```

In `web/panel.spec.ts`, replace the import line:

```ts
import { headingOf } from './panel'
```

with:

```ts
import { sv } from './fixtures'
import { detailsOf, headingOf } from './panel'
```

and append:

```ts
describe('detailsOf', () => {
  test('the first row names the agent', () => {
    expect(detailsOf(sv(1, 0), 'amber otter')[0]).toEqual(['Agent', 'Claude Code'])
    expect(detailsOf(sv(1, 0, { agent: 'codex' }), 'amber otter')[0]).toEqual(['Agent', 'Codex'])
    expect(detailsOf(sv(1, 0, { agent: 'antigravity' }), 'amber otter')[0]).toEqual(['Agent', 'Antigravity'])
  })
  test('the other rows keep their order and their text', () => {
    const rows = detailsOf(sv(1, 0, { cwdName: 'app', repo: 'mono', model: 'm', cost: 1.5, status: 'working', tool: 'Bash' }), 'amber otter')
    expect(rows.slice(1)).toEqual([['Pseudo', 'amber otter'], ['Folder', 'app'], ['Repo', 'mono'], ['Model', 'm'], ['Status', 'working · Bash'], ['Cost', '$1.50']])
  })
})
```

Append to `web/sprites.spec.ts`:

```ts
describe('agent marks in a frame', () => {
  const drawn = (agent: SessionView['agent']) => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0, { agent })]])
    sc.sync(m.values(), true)
    const hits = drawFrame(p, sc, m, 0)
    return { data: p.data, hits }
  }
  test('a Codex avatar differs from the Claude Code one by its mark only', () => {
    const a = drawn('claude-code').data
    const b = drawn('codex').data
    let diff = 0
    for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) diff++
    expect(diff).toBeGreaterThan(10)
    expect(diff).toBeLessThanOrEqual(30)
  })
  test('the session hit carries the agent, a subagent hit does not', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0, { agent: 'antigravity', agents: [{ id: 'a', type: 'subagent', desc: '', startedAt: 0 }] })]])
    sc.sync(m.values(), true)
    const hits = drawFrame(p, sc, m, 0)
    expect(hits.find((h) => h.kind === 'session')!.agent).toBe('antigravity')
    expect(hits.find((h) => h.kind === 'agent')!.agent).toBeUndefined()
  })
})
```

- [ ] **Step 2: Run to see them fail**

```bash
rtk bun test web/agents.spec.ts web/panel.spec.ts web/sprites.spec.ts
```

Expected: FAIL, `./agents` cannot be resolved, `detailsOf` is not exported, no `agent` on hits.

- [ ] **Step 3: The marks module**

`web/agents.ts`:

```ts
// What tells the agents apart on the page: a name, and for the agents other than Claude Code a small original mark beside the avatar's head.
import { AGENT_NAMES, type AgentKind } from '../shared/wire'
import type { Painter } from './sprites'

export type Mark = { accent: string; rows: readonly [string, string, string] }

// 4 by 3 glyphs, '#' in the accent colour on cream, outlined: a 6 by 5 patch that shows on any background. Original shapes, no brand logo.
// Codex: a prompt and a cursor line. Antigravity: an arch with a base.
export const MARKS: Readonly<Record<Exclude<AgentKind, 'claude-code'>, Mark>> = {
  codex: { accent: '#1fb5a3', rows: ['#...', '.#..', '#.##'] },
  antigravity: { accent: '#8a5cf0', rows: ['.##.', '#..#', '####'] },
}

export const markOf = (agent: AgentKind): Mark | null => (agent === 'claude-code' ? null : MARKS[agent])

const INK = '#1c1a24'
const PAPER = '#f1e7cf'

// (x0, y0) is the top left corner of the patch.
export function drawMark(p: Painter, agent: AgentKind, x0: number, y0: number): void {
  const m = markOf(agent)
  if (!m) return
  for (let dy = 0; dy < 5; dy++) {
    for (let dx = 0; dx < 6; dx++) {
      const edge = dx === 0 || dx === 5 || dy === 0 || dy === 4
      const lit = !edge && (m.rows[dy - 1] as string)[dx - 1] === '#'
      p.px(x0 + dx, y0 + dy, edge ? INK : lit ? m.accent : PAPER)
    }
  }
}

// A session of another agent names it in its hover label; Claude Code sessions and subagents keep their text.
export function labelText(name: string, kind: 'session' | 'agent', agent: AgentKind | undefined): string {
  return kind === 'session' && agent !== undefined && agent !== 'claude-code' ? `${name} · ${AGENT_NAMES[agent]}` : name
}
```

- [ ] **Step 4: The frame**

In `web/sprites.ts`, replace:

```ts
import type { AgentView, SessionView, Status } from '../shared/wire'
```

with:

```ts
import type { AgentKind, AgentView, SessionView, Status } from '../shared/wire'
import { drawMark } from './agents'
```

Replace the `Hit` type:

```ts
export type Hit = { key: string; id: number; box: Box; label: { x: number; y: number }; name: string; kind: 'session' | 'agent'; status: Status; task?: string }
```

with:

```ts
export type Hit = { key: string; id: number; box: Box; label: { x: number; y: number }; name: string; kind: 'session' | 'agent'; status: Status; task?: string; agent?: AgentKind }
```

In the session loop of `drawFrame`, replace:

```ts
      hits.push({ key: `session:${a.id}`, id: a.id, box, label: { x: fx + 5, y: box.y - 1 }, name: names.get(a.id) ?? s?.displayName ?? '', kind: 'session', status })
```

with:

```ts
      hits.push({ key: `session:${a.id}`, id: a.id, box, label: { x: fx + 5, y: box.y - 1 }, name: names.get(a.id) ?? s?.displayName ?? '', kind: 'session', status, agent: s?.agent ?? 'claude-code' })
      // An overlay, so the desk cannot cover it; on the left of the head, the tool bubble and the effects are on the right and above.
      if (s && s.agent !== 'claude-code') overlays.push(() => { if (status === 'stale') { p.alpha = 0.55; p.grey = true } drawMark(p, s.agent, box.x - 7, box.y + 2); p.alpha = 1; p.grey = false })
```

- [ ] **Step 5: The panel**

In `web/panel.ts`, replace:

```ts
import type { SessionView } from '../shared/wire'
```

with:

```ts
import { AGENT_NAMES, type SessionView } from '../shared/wire'
```

Above `renderPanel`, add:

```ts
// The rows of the first block of the panel: who, where, what, how much.
export function detailsOf(s: SessionView, pseudo: string): [string, string][] {
  return [
    ['Agent', AGENT_NAMES[s.agent]], ['Pseudo', pseudo || '\u2014'], ['Folder', s.cwdName || '\u2014'], ['Repo', s.repo || '\u2014'], ['Model', s.model || '\u2014'],
    ['Status', s.tool && s.status === 'working' ? `${STATUS[s.status]} · ${s.tool}` : STATUS[s.status]], ['Cost', `$${s.cost.toFixed(2)}`],
  ]
}
```

and replace the whole `for (const [k, v] of [[...]] as const) {` line of `renderPanel` (the one that starts with `for (const [k, v] of [['Pseudo'`, abbreviated here) by:

```ts
  for (const [k, v] of [['Pseudo', ... the whole array literal ...] as const) {
```

with:

```ts
  for (const [k, v] of detailsOf(s, pseudo)) {
```

(The new rows use the escape `\u2014` for the placeholder dash, which prints the same character as the old literal.)

- [ ] **Step 6: The hover label and the page title**

In `web/main.ts`, add to the imports (next to the other `./` imports):

```ts
import { labelText } from './agents'
```

and replace:

```ts
    fixed.push(tag(h.key, h.name, `tag ${h.kind}
```

with:

```ts
    fixed.push(tag(h.key, labelText(h.name, h.kind, h.agent), `tag ${h.kind}
```

In `web/index.html`, replace:

```html
    <canvas id="room" aria-label="Isometric office of the Claude Code sessions on this machine"></canvas>
```

with:

```html
    <canvas id="room" aria-label="Isometric office of the Claude Code, Codex and Antigravity sessions on this machine"></canvas>
```

- [ ] **Step 7: Run**

```bash
rtk bun test web/agents.spec.ts web/panel.spec.ts web/sprites.spec.ts
```

Expected: PASS. If `a Codex avatar differs ... by its mark only` reports a diff below 11, the patch is hidden or clipped: check that the overlay runs after the items (it is pushed into `overlays`, drawn after `items.sort(...)`), and that `box.x - 7` is inside the canvas for seat 0.

```bash
rtk grep -n "h.name" web/main.ts
```

Expected: the only remaining `h.name` is the argument of `labelText`.

- [ ] **Step 8: Build and commit**

```bash
bun build web/main.ts --outdir dist-ci --target browser --minify
```

Expected: a bundle, no error.

```bash
rtk git add web/agents.ts web/agents.spec.ts web/sprites.ts web/sprites.spec.ts web/panel.ts web/panel.spec.ts web/main.ts web/index.html && rtk git commit -m "feat(web): agent marks, agent name in the panel and the hover label"
```

---

### Task 16: README

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Intro**

Replace the first paragraph's opening, `Every Claude Code session on this machine, and its subagents, drawn live`, with:

```
Every Claude Code, Codex and Antigravity session on this machine, and its subagents, drawn live
```

Replace the paragraph `Two parts: a small mod in each session that sends metadata to a local daemon (...), and a page served by that daemon.` with:

```
Two parts: a small mod in each Claude Code session (and, for Codex and Antigravity, one hook command, `openspace-hook`) that sends metadata to a local daemon (`openspaced`, Bun, 127.0.0.1:7477), and a page served by that daemon.
```

- [ ] **Step 2: The two sections**

Insert before `## What leaves the session`:

````markdown
## Codex

Needs the Codex CLI with plugin support (hooks recorded with 0.179.0). After the daemon is installed:

```
./install.sh --codex
```

This writes `~/.local/bin/openspace-hook`, adds `agents/codex` as a local marketplace named `openspace` and installs `openspace@openspace`, with stdin closed and a 60 s timeout.

The hook files call `openspace-hook` by name, so `~/.local/bin` must be on the `PATH` of the process that runs the hooks. That process is `codex app-server`, which can be a background service: if it was started without `~/.local/bin` in its `PATH`, the hooks do not find the command. Restart it from an environment that has it.

Codex keeps the plugin's hooks inert until you trust them. Open `/hooks` in Codex and trust the openspace hooks once. After an update that changes them, Codex asks again and you trust them again. The script never does this for you.

A Codex session shows up when it starts, works during a turn, waits when Codex asks for a permission, shows its subagents, and leaves on `/exit`. A turn that fails at the model request (usage limit) ends instead of staying busy. Codex gives no heartbeat: a session that is quiet for 15 minutes shows as no signal, and leaves 30 minutes later (a killed terminal sends no exit).

To remove it:

```
codex plugin remove openspace@openspace
codex plugin marketplace remove openspace
```

## Antigravity

After the daemon is installed:

```
./install.sh --antigravity
```

This writes `~/.local/bin/openspace-hook` and links `~/.gemini/config/plugins/openspace` to `agents/antigravity`. Restart Antigravity.

The hook files call `openspace-hook` by name, so `~/.local/bin` must be on the `PATH` Antigravity runs its hooks with. If you start Antigravity from a launcher that does not load your shell profile, add it there.

A conversation appears on its first event; with a workspace open it sits on the floor of that workspace's repo, without one it is named `antigravity` and sits on the shared floor. A subagent conversation shows as a subagent of its root conversation, not as a session. Antigravity has no end-of-conversation event: a quiet conversation shows as no signal after 15 minutes and leaves 30 minutes later, and all of them leave when Antigravity quits.

To remove it: `rm ~/.gemini/config/plugins/openspace` (the link only) and restart Antigravity.

Codex and Antigravity sessions have no cost, no context gauge and no quota: those come from the Claude Code mod only, and the weather still follows Claude Code plan limits only.

````

- [ ] **Step 3: What leaves the session**

In `## What leaves the session`, after the line `Never sent: prompts, tool input, tool output, file contents.` add:

```
Codex and Antigravity send the same kind of data through `openspace-hook`: the session or conversation id, the folder and repo names, the model name, tool names with a failed flag (Antigravity only, from whether its error field is empty, never its text), turn start and end, permission asks (Codex), and subagent ids and types. Never read: prompts, the model's replies, tool arguments, tool input and output, results, error text, transcript and artifact paths.
```

- [ ] **Step 4: In the room**

After the bullet starting `- Looks:` add:

```
- Agents: a Codex session wears a small teal mark (a prompt glyph) beside its head, an Antigravity one a violet mark (an arch). Claude Code avatars have none. The panel starts with an Agent row, and the name tag of a Codex or Antigravity session ends with the agent's name.
```

- [ ] **Step 5: Security, uninstall, limits**

In `## Security`, after the token line add:

```
- `openspace-hook` holds the path of the token file and the port, never the token itself, and posts to 127.0.0.1 only, with a 500 ms timeout. It never fails a tool: the hook answer is always given and the exit code is 0, even with the daemon down.
```

In `## Uninstall`, replace the `rm -rf` line with:

```
rm -rf ~/.local/share/openspace ~/.local/bin/openspaced ~/.local/bin/openspace-hook ~/.config/systemd/user/openspaced.service ~/.claude/openspace
```

and after the paragraph that starts `Then ` add:

```
Remove the Codex and Antigravity plugins as described in their sections.
```

In `## Limits`, replace `- Local only. No remote machines, no sync.` with:

```
- Local only. No remote machines, no sync.
- Codex and Antigravity: one session per Codex `session_id` and per root Antigravity conversation. A Codex permission that is denied may keep the avatar waiting until the turn ends. Sessions behind one host process (`codex app-server`, `language_server`) all leave when that process dies.
```

- [ ] **Step 6: Check and commit**

```bash
grep -cP "\x{2014}" README.md
```

Expected: the count it had before this task (the README has none today: `0`). Any new hit is an em-dash to remove.

```bash
rtk git add README.md && rtk git commit -m "docs: Codex and Antigravity in the README"
```

---

### Task 17: Version 0.6.0

**Files:**
- Modify: `.claude-plugin/plugin.json`
- Test: `adapters/manifests.spec.ts`

- [ ] **Step 1: Write the failing test**

Append to `adapters/manifests.spec.ts`:

```ts
describe('versions', () => {
  test('the Claude Code plugin and both agent plugins share one version, 0.6.0', () => {
    const v = [json('.claude-plugin/plugin.json'), json('agents/codex/plugins/openspace/.codex-plugin/plugin.json'), json('agents/antigravity/plugin.json')].map((p) => p.version)
    expect(v).toEqual(['0.6.0', '0.6.0', '0.6.0'])
  })
})
```

- [ ] **Step 2: Run to see it fail**

```bash
rtk bun test adapters/manifests.spec.ts
```

Expected: FAIL, received `['0.5.0', '0.6.0', '0.6.0']`.

- [ ] **Step 3: Bump**

In `.claude-plugin/plugin.json`, replace `"version": "0.5.0",` with:

```json
  "version": "0.6.0",
```

`.claude-plugin/marketplace.json` has no version field and needs no change.

- [ ] **Step 4: Run and commit**

```bash
rtk bun test adapters/manifests.spec.ts
```

Expected: PASS.

```bash
rtk git diff --stat
```

Expected: `.claude-plugin/plugin.json` (one line) and `adapters/manifests.spec.ts` only.

```bash
rtk git add .claude-plugin/plugin.json adapters/manifests.spec.ts && rtk git commit -m "chore: 0.6.0"
```

---

### Task 18: Final gate and manual check

**Files:** none.

- [ ] **Step 1: Run the gates, one at a time**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure.

```bash
rtk bunx tsc --noEmit -p .
```

Expected: no output.

```bash
bun build web/main.ts --outdir dist-ci --target browser --minify
```

Expected: a bundle, no error.

```bash
claude plugin test .
```

Expected: PASS, same count as the baseline of Task 1.

```bash
claude plugin validate .
```

Expected: `Validation passed`.

- [ ] **Step 2: Repository checks**

```bash
rtk grep -rnw pid web shared/pseudo.ts shared/pseudo.spec.ts
```

Expected: only `web/panel.spec.ts` (`'pid 42'`).

```bash
rtk git status -s
```

Expected: clean (`dist-ci/` is ignored).

- [ ] **Step 3: Manual check on the machine (the user runs it, spec section 10)**

Run `./install.sh --codex --antigravity`, open the pairing link it prints, then:

1. **PATH.** `command -v openspace-hook` resolves from a shell started the way Codex and Antigravity start theirs (a systemd user service for the Codex app-server, the Antigravity app). If either host does not have `~/.local/bin` on its `PATH`, the hooks do nothing: add it to that host's environment and report it.
2. **Codex trust and start.** In Codex, open `/hooks`, trust the openspace hooks, start a session in a repo. Within 1 s an avatar appears, with the teal mark, on the floor of that repo (two sessions in one repo, Codex plus Claude Code, share its floor).
3. **Codex turn.** It shows working during a turn and idle after. Run a command that needs a permission: the avatar waves, then works again once approved. A turn that fails at the model request goes back to idle. Ask for a subagent: it shows during its run and leaves after.
4. **Codex exit.** `/exit` removes the avatar within 1 s. `codex resume` brings back the same pseudo.
5. **Host pid and ids.** Read `/state` with the pairing cookie: the Codex session's `id` is above 4194304, and it shows up on its first hook even if `SessionStart` was missed (start the daemon after the Codex session began to check).
6. **Antigravity.** Start a conversation with no workspace: an avatar named `antigravity`, violet mark, on its first event. Open a workspace: the avatar sits on that repo. Ask for a subagent: it shows as a subagent of the root avatar, never as a second session. Quit Antigravity: every avatar leaves within one sweep (about 5 s).
7. **Antigravity hooks.** Confirm `PreToolUse` and `PostToolUse` both fire (a tool bubble appears and clears). If they do not, the `"matcher": "*"` form is not accepted: change the two tool entries of `agents/antigravity/hooks.json` to the flat handler form (no `matcher`), and update `adapters/manifests.spec.ts` to match.
8. **Daemon down.** `systemctl --user stop openspaced`, use both tools: neither slows down or shows an error. Start it again.
9. **Claude Code.** A Claude Code session behaves as in 0.5.0: avatar, subagents, permission wave, weather, floors, no mark, same name tags.
10. **Privacy.** With a Codex prompt and an Antigravity prompt that contain a recognisable word, read `/state`: the word appears nowhere in the JSON.

Report any failed item with the exact observation. Nothing to commit.
