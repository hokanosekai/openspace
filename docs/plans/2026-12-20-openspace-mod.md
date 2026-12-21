# openspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Claude Code mod plus a local Bun daemon and web page that show every local Claude Code session and its subagents live, as an isometric pixel-art office.

**Architecture:** A tiny emitter mod in each session turns engine events into compact wire events and POSTs them every 250 ms to `openspaced` on `127.0.0.1:7477`. The daemon folds them into an in-memory state with a deterministic `reduce`, checks liveness by pid, and streams patches over SSE to a page that draws the room on a Canvas 2D at an integer zoom. Spec: `docs/specs/2026-12-20-openspace-mod-design.md` (this private repo). Visual reference: artifact « Openspace sessions, maquette » and its generator `<scratchpad>/openspace-mock/gen.ts` (scratch copy; the drawing code below already ports it).

**Tech Stack:** TypeScript, Claude Code mod API (`claude-code` types, `claude-code/testing`), Bun (daemon, `bun test`, `bun build`), Canvas 2D, systemd `--user`.

---

## Where things live

- Code: public repo `~/ghq/github.com/hokanosekai/openspace`, folder ``. **Every push there is public: commit locally, push only after the user says so.**
- Spike notes: this private repo, `docs/spikes/openspace.md`.
- Commits: Conventional Commits, scope `openspace`, no ticket id, no attribution trailer.

## File structure

```

  .claude-plugin/plugin.json     manifest, userConfig port
  hooks/hooks.json               { "modules": ["./register.ts"] }
  hooks/register.ts              wiring of engine events, tickers, /openspace
  hooks/tracker.ts               pure: engine facts -> wire bodies, heartbeat snapshot
  hooks/redact.ts                pure: control chars, secrets, truncation
  hooks/send.ts                  Outbox (stamping, cap) + flush over $.http.fetch, Ctx type
  hooks/command.ts               /openspace status text
  shared/wire.ts                 wire events, parseEvent, views and patches (mod, daemon, page)
  daemon/reduce.ts               state, reduce, view, patches, resolveTo
  daemon/sweep.ts                liveness by pid, stale, removal, late sweep
  daemon/token.ts                token file, constant-time compare
  daemon/guard.ts                Host check, cookie, security headers, limits
  daemon/sse.ts                  Hub of SSE clients
  daemon/server.ts               Bun.serve routes
  daemon/main.ts                 entry point, `openspaced pair`
  web/iso.ts                     projection, inverse, fit scale
  web/layout.ts                  room size, desks, seats, spots, walkable grid
  web/path.ts                    BFS on cells
  web/scene.ts                   actors walking in and out, paper planes
  web/sprites.ts                 Painter, room, furniture, avatars, bubbles, drawFrame
  web/panel.ts                   detail panel DOM
  web/main.ts                    page glue: state, SSE, render loop, labels, clicks, HUD
  web/index.html, web/style.css  page shell
  install.sh                     copies daemon + built page, writes openspaced and the systemd unit
  tests/*.test.ts                mod tests, run by `claude plugin test .`
  daemon/*.spec.ts, shared/*.spec.ts, web/*.spec.ts   bun tests, run by `bun test` (named .spec.ts so the mod runner skips them)
  README.md, LICENSE, tsconfig.json
```

Commands used throughout (run from `~/ghq/github.com/hokanosekai/openspace`):
- Bun tests: `bun test daemon shared web`
- Mod tests: `claude plugin test .`

---

### Task 0: Spike (gates the rest)

Done by someone at an interactive terminal (a person, or an agent driving kitty/tmux). About 20 minutes. Results go to `docs/spikes/openspace.md` in the private repo.

**Files:**
- Create: `/tmp/openspace-spike/.claude-plugin/plugin.json`
- Create: `/tmp/openspace-spike/hooks/hooks.json`
- Create: `/tmp/openspace-spike/hooks/register.ts`
- Create: `~/ghq/github.com/hokanosekai/claude-code-mods/docs/spikes/openspace.md`

- [ ] **Step 1: Write the spike mod**

`/tmp/openspace-spike/.claude-plugin/plugin.json`:
```json
{ "name": "openspace-spike", "version": "0.0.0", "description": "throwaway probes for openspace" }
```

`/tmp/openspace-spike/hooks/hooks.json`:
```json
{ "modules": ["./register.ts"] }
```

`/tmp/openspace-spike/hooks/register.ts`:
```ts
import type { Register } from 'claude-code'

async function log($: any, tag: string, data: unknown): Promise<void> {
  try {
    const at = await $.clock.now()
    await $.http.fetch('http://127.0.0.1:7499/log', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': 'probe' }, body: JSON.stringify({ tag, at, data }), timeoutMs: 2000 })
  } catch (err) {
    await $.ui.log(`spike: fetch failed ${err instanceof Error ? err.message : String(err)}`, { to: 'debug' })
  }
}

async function readToken($: any): Promise<string> {
  try {
    const dir = (await $.env.get('CLAUDE_CONFIG_DIR')) || `${await $.env.get('HOME')}/.claude`
    return String(await $.fs.read(`${dir}/openspace/token`)).trim()
  } catch (err) {
    return `REFUSED: ${err instanceof Error ? err.message : String(err)}`
  }
}

let ticks = 0

export const register: Register = (on) => {
  on('session.start', async ($: any, e: any, next: any) => {
    await log($, 'session.start', { keys: Object.keys(e), cwd: e.cwd, env: await $.process.hookEnv(), token: await readToken($) })
    $.clock.every(1000, () => { if (ticks++ < 3) void log($, 'tick', { ticks }) })
    return next(e)
  })
  on('tool.check', async ($: any, e: any, next: any) => {
    await log($, 'tool.check:before', { keys: Object.keys(e), tool: e.tool, id: e.tool_use_id })
    const v = await next(e)
    await log($, 'tool.check:after', { tool: e.tool, id: e.tool_use_id, v })
    return v
  })
  on('tool.call', async ($: any, e: any, next: any) => {
    await log($, 'tool.call:before', { keys: Object.keys(e), tool: e.tool, id: e.tool_use_id, agentId: e.agentId, input: e.tool === 'SendMessage' ? e.input : undefined, to: e.to })
    const ran = await next(e)
    await log($, 'tool.call:after', { tool: e.tool, id: e.tool_use_id, deny: ran?.deny, keys: Object.keys(ran ?? {}) })
    return ran
  })
  on('agent.spawn', async ($: any, e: any, next: any) => {
    const r = await next(e)
    await log($, 'agent.spawn', { keys: Object.keys(e), subagentType: e.subagentType, name: e.name, description: e.description, r })
    return r
  })
  on('turn.complete', async ($: any, e: any, next: any) => {
    const r = await next(e)
    await log($, 'turn.complete', { agentId: e.agentId, reason: e.reason, durationMs: e.durationMs })
    return r
  })
  on('session.end', async ($: any, e: any, next: any) => {
    await log($, 'session.end', { reason: e.reason })
    return next(e)
  })
}
```

- [ ] **Step 2: Start the echo server and a token**

```bash
mkdir -p ~/.claude/openspace && chmod 700 ~/.claude/openspace
printf 'spike\n' > ~/.claude/openspace/token && chmod 600 ~/.claude/openspace/token
bun -e 'Bun.serve({ hostname: "127.0.0.1", port: 7499, async fetch(r) { console.log(r.headers.get("host"), await r.text()); return new Response(null, { status: 204 }) } })'
```
Leave it running in its own terminal.

- [ ] **Step 3: Run a session with the spike mod, in default permission mode**

In a scratch folder already trusted (for example `/tmp/crew-spike-work-A`):
```bash
claude --plugin-dir /tmp/openspace-spike --permission-mode default
```
Then, in order:
1. Ask: `run ls in Bash` and wait at the permission prompt for 10 seconds before approving. Note whether `tool.call:before` printed before or after you approved.
2. Ask: `run ls -la in Bash` and refuse it. Note `tool.check:after` and `tool.call:after` (`deny`?).
3. Ask: `use the Explore agent to list the files here`. Note `agent.spawn` keys, `r.agentId`, and `turn.complete` with that `agentId`.
4. Ask: `send a message with SendMessage to "nobody"`. Note where `to` appears (`input.to` or `to`).
5. Type `/clear`, then `hello`. Note `session.end` reason.
6. Exit.

- [ ] **Step 4: Write the findings**

Create `docs/spikes/openspace.md` in the private repo with one section per question, each with Finding / Evidence (the echo lines) / Consequence:
1. `$.http.fetch` to `127.0.0.1:7499` works? From the `$.clock.every` callback (`tick` lines)? Host header seen.
2. `$.fs.read` of `~/.claude/openspace/token`: value or `REFUSED`.
3. Permission order: does `tool.call:before` come after the approval (then the wait is settled at call start) or before it (settled after `next`, as flightdeck does)?
4. Refused call: `tool.check:after` `v.decision`, `tool.call:after` `deny`.
5. `agent.spawn` result keys; `turn.complete.agentId` equals it.
6. `SendMessage` target field: `e.input.to` or `e.to`.
7. `session.end.reason` on `/clear` and on exit.

- [ ] **Step 5: Apply the gates, then commit the notes**

- If 1 fails: stop and ask the user; the fallback (spool files) needs its own plan.
- If 2 fails: in Task 1 add a sensitive `token` userConfig option, and in Task 11 read it from `options.token` instead of the file.
- If 3 says "after approval": in Task 9 move the `perm settled` emission from `callEnd` to `callStart` (the test `a call settles its pending ask` moves with it).
- If 6 says `e.to`: nothing to change, `toOf` in Task 11 reads both.

```bash
cd ~/ghq/github.com/hokanosekai/claude-code-mods
git add docs/spikes/openspace.md
git commit -m "docs(openspace): spike findings"
```

---

### Task 1: Scaffold the mod

**Files:**
- Create: `.claude-plugin/plugin.json`
- Create: `hooks/hooks.json`
- Create: `hooks/register.ts` (stub, replaced in Task 11)
- Create: `tsconfig.json`, `LICENSE`, `README.md` (stub, finished in Task 16)
- Create: `shared/smoke.spec.ts`, `tests/smoke.test.ts`
- Modify: `.claude-plugin/marketplace.json` (add the entry), `.gitignore` (add `dist/`)

- [ ] **Step 1: Manifest, hooks list, tsconfig, license**

`.claude-plugin/plugin.json`:
```json
{
  "name": "openspace",
  "version": "0.1.0",
  "description": "Every Claude Code session on this machine, and its subagents, live in a pixel-art isometric office in your browser. Sends only metadata (tool names, statuses) to a local daemon on 127.0.0.1.",
  "author": { "name": "Hokanosekai", "url": "https://github.com/hokanosekai" },
  "userConfig": {
    "port": {
      "title": "Daemon port",
      "type": "string",
      "default": "7477",
      "description": "Port of the local openspaced daemon on 127.0.0.1."
    }
  }
}
```

`hooks/hooks.json`:
```json
{ "modules": ["./register.ts"] }
```

`hooks/register.ts` (stub):
```ts
import type { Register } from 'claude-code'

export const register: Register = () => {}
```

`tsconfig.json`:
```json
{
  "extends": "./.claude-plugin/types/tsconfig.json"
}
```

```bash
cp mods/remind/LICENSE LICENSE
printf '# openspace\n\nWork in progress.\n' > README.md
```

- [ ] **Step 2: Marketplace entry and gitignore**

In `.claude-plugin/marketplace.json`, append to `plugins` (copy the shape of the `remind` entry, same keys):
```json
{ "name": "openspace", "source": "./", "description": "Live isometric office of your local Claude Code sessions and subagents." }
```
Append `dist/` to `.gitignore`.

- [ ] **Step 3: One test of each kind, to see which runner picks up what**

`shared/smoke.spec.ts`:
```ts
import { expect, test } from 'bun:test'

test('bun runs spec files', () => expect(1 + 1).toBe(2))
```

`tests/smoke.test.ts`:
```ts
import { describe, expect, test } from 'claude-code/testing'

describe('smoke', () => {
  test('the mod loads and a session starts with it', async ($) => {
    const r: any = await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' })
    expect(r).toBeDefined()
  })
})
```

- [ ] **Step 4: Run both runners and validate**

Run: `bun test daemon shared web`
Expected: `1 pass` (only `shared/smoke.spec.ts`; it must not pick `tests/smoke.test.ts` because the paths given are `daemon shared web`).

Run: `claude plugin test .`
Expected: the `smoke` test passes and `shared/smoke.spec.ts` is NOT listed. If it is listed and fails on `bun:test`, rename all bun tests in this plan from `.spec.ts` to `.bun.ts` and run them with `bun test --test-name-pattern '' ./daemon/*.bun.ts ...` instead; note the change at the top of this plan.

Run: `claude plugin validate . && claude plugin validate .`
Expected: both valid.

- [ ] **Step 5: Commit**

```bash
git add .claude-plugin/marketplace.json .gitignore
git commit -m "feat(openspace): scaffold the mod"
```

---

### Task 2: Wire format (`shared/wire.ts`)

**Files:**
- Create: `shared/wire.ts`
- Test: `shared/wire.spec.ts` (replaces `shared/smoke.spec.ts`)

- [ ] **Step 1: Write the failing tests**

`shared/wire.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { MAX_STR, parseEvent } from './wire'

const base = { pid: 42, sid: 's1', epoch: 1, seq: 0 }

describe('parseEvent', () => {
  test('a session event keeps its fields', () => {
    expect(parseEvent({ ...base, kind: 'session', cwdName: 'infra', model: 'opus', label: 'lead' })).toEqual({ ...base, kind: 'session', cwdName: 'infra', model: 'opus', label: 'lead' })
  })
  test('a bad pid, a missing seq or an unknown kind is refused', () => {
    expect(parseEvent({ ...base, pid: 0, kind: 'bye', reason: 'exit' })).toBeNull()
    expect(parseEvent({ pid: 42, sid: 's', epoch: 1, kind: 'bye' })).toBeNull()
    expect(parseEvent({ ...base, kind: 'nope' })).toBeNull()
    expect(parseEvent('x')).toBeNull()
  })
  test('strings are cut to MAX_STR', () => {
    const e: any = parseEvent({ ...base, kind: 'session', cwdName: 'x'.repeat(500) })
    expect(e.cwdName.length).toBe(MAX_STR)
  })
  test('a tool event needs id, tool and a phase', () => {
    expect(parseEvent({ ...base, kind: 'tool', phase: 'start', id: 't1', tool: 'Bash' })).toEqual({ ...base, kind: 'tool', phase: 'start', id: 't1', tool: 'Bash' })
    expect(parseEvent({ ...base, kind: 'tool', phase: 'middle', id: 't1', tool: 'Bash' })).toBeNull()
  })
  test('a heartbeat drops malformed agents and keeps the rest', () => {
    const e: any = parseEvent({ ...base, kind: 'hb', agents: [{ agentId: 'a1', type: 'Explore', desc: 'find' }, { type: 'x' }, 7], turnActive: true, pendingPerms: ['p1', 3], ctxTokens: 10, ctxWindow: 200, cost: 1.5, cwdName: 'infra', model: 'opus' })
    expect(e.agents).toEqual([{ agentId: 'a1', type: 'Explore', desc: 'find' }])
    expect(e.pendingPerms).toEqual(['p1'])
    expect(e.turnActive).toBe(true)
  })
  test('perm settled reads denied strictly', () => {
    const e: any = parseEvent({ ...base, kind: 'perm', phase: 'settled', id: 'p1', denied: 'yes' })
    expect(e.denied).toBe(false)
  })
})
```

```bash
rm shared/smoke.spec.ts
```

- [ ] **Step 2: Run to see it fail**

Run: `bun test shared`
Expected: FAIL, `Cannot find module './wire'`.

- [ ] **Step 3: Implement**

`shared/wire.ts`:
```ts
// Wire format between the mod and the daemon, and the views the daemon sends to the page.
export const MAX_STR = 120
export const SEATS = 12

export type AgentSnap = { agentId: string; type: string; desc: string; tool?: string }
export type Base = { pid: number; sid: string; epoch: number; seq: number }
export type Body =
  | { kind: 'session'; cwdName: string; model?: string; label?: string }
  | { kind: 'turn'; phase: 'start' }
  | { kind: 'turn'; phase: 'end'; reason?: string; costAdded?: number }
  | { kind: 'step'; agentId?: string; ctxTokens?: number; ctxWindow?: number; model?: string }
  | { kind: 'agent'; phase: 'start'; agentId: string; type: string; desc: string; model?: string }
  | { kind: 'agent'; phase: 'end'; agentId: string; reason?: string }
  | { kind: 'perm'; phase: 'ask'; id: string; tool: string }
  | { kind: 'perm'; phase: 'settled'; id: string; denied: boolean }
  | { kind: 'tool'; phase: 'start' | 'end'; id: string; tool: string; agentId?: string; to?: string }
  | { kind: 'bye'; reason: string }
  | { kind: 'hb'; agents: AgentSnap[]; turnActive: boolean; pendingPerms: string[]; ctxTokens: number; ctxWindow: number; cost: number; cwdName: string; model: string; label?: string }
export type WireEvent = Base & Body

export type Status = 'working' | 'waiting_perm' | 'idle' | 'stale'
export type AgentView = { id: string; type: string; desc: string; tool?: string; startedAt: number }
export type RecentEvent = { at: number; text: string }
export type SessionView = {
  pid: number; displayName: string; cwdName: string; model: string; status: Status; seat: number | null
  agents: AgentView[]; tool?: string; ctxTokens: number; ctxWindow: number; cost: number; arrivedAt: number; recent: RecentEvent[]
}
export type Flight = { from: number; to: number | null; at: number }
export type Patch = { kind: 'session'; session: SessionView } | { kind: 'removed'; pid: number } | { kind: 'flight'; flight: Flight }

const str = (v: unknown, max = MAX_STR): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const opt = (k: string, v: unknown): Record<string, unknown> => (v === undefined ? {} : { [k]: v })

function agentsOf(v: unknown): AgentSnap[] {
  if (!Array.isArray(v)) return []
  return v.slice(0, 50).flatMap((a) => {
    if (!a || typeof a !== 'object') return []
    const r = a as Record<string, unknown>
    const agentId = str(r.agentId)
    if (!agentId) return []
    return [{ agentId, type: str(r.type) ?? 'agent', desc: str(r.desc) ?? '', ...opt('tool', str(r.tool)) } as AgentSnap]
  })
}

function bodyOf(o: Record<string, unknown>): Record<string, unknown> | null {
  switch (o.kind) {
    case 'session': {
      const cwdName = str(o.cwdName)
      return cwdName === undefined ? null : { kind: 'session', cwdName, ...opt('model', str(o.model)), ...opt('label', str(o.label)) }
    }
    case 'turn':
      if (o.phase === 'start') return { kind: 'turn', phase: 'start' }
      if (o.phase === 'end') return { kind: 'turn', phase: 'end', ...opt('reason', str(o.reason)), ...opt('costAdded', num(o.costAdded)) }
      return null
    case 'step':
      return { kind: 'step', ...opt('agentId', str(o.agentId)), ...opt('ctxTokens', num(o.ctxTokens)), ...opt('ctxWindow', num(o.ctxWindow)), ...opt('model', str(o.model)) }
    case 'agent': {
      const agentId = str(o.agentId)
      if (!agentId) return null
      if (o.phase === 'start') return { kind: 'agent', phase: 'start', agentId, type: str(o.type) ?? 'agent', desc: str(o.desc) ?? '', ...opt('model', str(o.model)) }
      if (o.phase === 'end') return { kind: 'agent', phase: 'end', agentId, ...opt('reason', str(o.reason)) }
      return null
    }
    case 'perm': {
      const id = str(o.id)
      if (!id) return null
      if (o.phase === 'ask') return { kind: 'perm', phase: 'ask', id, tool: str(o.tool) ?? '?' }
      if (o.phase === 'settled') return { kind: 'perm', phase: 'settled', id, denied: o.denied === true }
      return null
    }
    case 'tool': {
      const id = str(o.id)
      const tool = str(o.tool)
      if (!id || !tool || (o.phase !== 'start' && o.phase !== 'end')) return null
      return { kind: 'tool', phase: o.phase, id, tool, ...opt('agentId', str(o.agentId)), ...opt('to', str(o.to)) }
    }
    case 'bye':
      return { kind: 'bye', reason: str(o.reason) ?? 'other' }
    case 'hb': {
      const pendingPerms = Array.isArray(o.pendingPerms) ? o.pendingPerms.slice(0, 50).flatMap((p) => (typeof p === 'string' && p ? [p.slice(0, MAX_STR)] : [])) : []
      return {
        kind: 'hb', agents: agentsOf(o.agents), turnActive: o.turnActive === true, pendingPerms,
        ctxTokens: num(o.ctxTokens) ?? 0, ctxWindow: num(o.ctxWindow) ?? 0, cost: num(o.cost) ?? 0,
        cwdName: str(o.cwdName) ?? '', model: str(o.model) ?? '', ...opt('label', str(o.label)),
      }
    }
    default:
      return null
  }
}

// Validates and trims one untrusted wire event; null when it is not one.
export function parseEvent(x: unknown): WireEvent | null {
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  const pid = num(o.pid)
  const epoch = num(o.epoch)
  const seq = num(o.seq)
  const sid = str(o.sid, 64)
  if (pid === undefined || !Number.isInteger(pid) || pid <= 0 || epoch === undefined || seq === undefined || sid === undefined) return null
  const body = bodyOf(o)
  return body ? ({ pid, sid, epoch, seq, ...body } as WireEvent) : null
}
```

- [ ] **Step 4: Run to see it pass**

Run: `bun test shared`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add shared
git commit -m "feat(openspace): wire format shared by mod, daemon and page"
```

---

### Task 3: State and `reduce` (`daemon/reduce.ts`)

**Files:**
- Create: `daemon/reduce.ts`
- Test: `daemon/reduce.spec.ts`

- [ ] **Step 1: Write the failing tests**

`daemon/reduce.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import type { Body, WireEvent } from '../shared/wire'
import { emptyState, noEffects, patches, reduce, resolveTo, statusOf, type State } from './reduce'

let seq = 0
const ev = (body: Body, over: Partial<WireEvent> = {}): WireEvent => ({ pid: 42, sid: 's1', epoch: 1, seq: seq++, ...body, ...over } as WireEvent)
const feed = (state: State, ...es: WireEvent[]) => { const fx = noEffects(); for (const e of es) reduce(state, e, 1000, fx); return fx }
const one = (state: State, pid = 42) => state.sessions.get(pid)!

describe('identity and order', () => {
  test('a session event creates a named session on seat 0', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'infra', model: 'opus' }))
    expect(one(st).displayName).toBe('infra')
    expect(one(st).seat).toBe(0)
    expect(statusOf(one(st))).toBe('idle')
  })
  test('the label wins over the folder, and a second session with the same name gets #2', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'repo', label: 'lead' }), ev({ kind: 'session', cwdName: 'lead' }, { pid: 43 }))
    expect(one(st).displayName).toBe('lead')
    expect(one(st, 43).displayName).toBe('lead #2')
  })
  test('the display name stays when the other session leaves', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'x' }), ev({ kind: 'session', cwdName: 'x' }, { pid: 43 }), ev({ kind: 'bye', reason: 'exit' }))
    expect(one(st, 43).displayName).toBe('x #2')
  })
  test('an unknown session is created as "pid N" and named by its first heartbeat', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }))
    expect(one(st).displayName).toBe('pid 42')
    feed(st, ev({ kind: 'hb', agents: [], turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'infra', model: 'opus' }))
    expect(one(st).displayName).toBe('infra')
  })
  test('a replayed seq is ignored, a new epoch starts over', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }, { seq: 5 }), ev({ kind: 'turn', phase: 'start' }, { seq: 5 }))
    expect(one(st).turnActive).toBe(false)
    feed(st, ev({ kind: 'turn', phase: 'start' }, { seq: 0, epoch: 2 }))
    expect(one(st).turnActive).toBe(true)
  })
  test('a bye from an unknown session creates nothing', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'bye', reason: 'exit' }))
    expect(st.sessions.size).toBe(0)
  })
})

describe('activity', () => {
  test('turn start then end; the end clears permissions and the tool, adds the cost', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'perm', phase: 'ask', id: 'p1', tool: 'Bash' }), ev({ kind: 'tool', phase: 'start', id: 't1', tool: 'Bash' }))
    expect(statusOf(one(st))).toBe('waiting_perm')
    expect(one(st).tool).toBe('Bash')
    feed(st, ev({ kind: 'turn', phase: 'end', reason: 'answer', costAdded: 0.25 }))
    expect(statusOf(one(st))).toBe('idle')
    expect(one(st).tool).toBeUndefined()
    expect(one(st).cost).toBe(0.25)
  })
  test('a settled permission goes back to working', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }), ev({ kind: 'perm', phase: 'ask', id: 'p1', tool: 'Bash' }), ev({ kind: 'perm', phase: 'settled', id: 'p1', denied: false }))
    expect(statusOf(one(st))).toBe('working')
  })
  test('subagents start, use tools and end', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'agent', phase: 'start', agentId: 'a1', type: 'Explore', desc: 'find walls' }), ev({ kind: 'tool', phase: 'start', id: 't1', tool: 'Grep', agentId: 'a1' }))
    expect(one(st).agents.get('a1')!.tool).toBe('Grep')
    expect(one(st).tool).toBeUndefined()
    feed(st, ev({ kind: 'tool', phase: 'end', id: 't1', tool: 'Grep', agentId: 'a1' }))
    expect(one(st).agents.get('a1')!.tool).toBeUndefined()
    feed(st, ev({ kind: 'agent', phase: 'end', agentId: 'a1', reason: 'answer' }))
    expect(one(st).agents.size).toBe(0)
    expect(one(st).recent[0].text).toBe('subagent Explore done')
  })
  test('a heartbeat replaces agents, permissions, turn and figures', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'agent', phase: 'start', agentId: 'old', type: 'builder', desc: '' }))
    feed(st, ev({ kind: 'hb', agents: [{ agentId: 'a2', type: 'Explore', desc: 'x', tool: 'Read' }], turnActive: true, pendingPerms: ['p9'], ctxTokens: 120, ctxWindow: 200, cost: 3, cwdName: 'infra', model: 'opus' }))
    expect([...one(st).agents.keys()]).toEqual(['a2'])
    expect(statusOf(one(st))).toBe('waiting_perm')
    expect(one(st).cost).toBe(3)
    expect(one(st).ctxTokens).toBe(120)
  })
  test('recent keeps the last 20 events, newest first', () => {
    const st = emptyState()
    for (let i = 0; i < 25; i++) feed(st, ev({ kind: 'tool', phase: 'start', id: `t${i}`, tool: `T${i}` }))
    expect(one(st).recent.length).toBe(20)
    expect(one(st).recent[0].text).toBe('T24')
  })
})

describe('leaving, seats and messages', () => {
  test('bye clear keeps the session and its seat, empties agents', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }), ev({ kind: 'agent', phase: 'start', agentId: 'a1', type: 'x', desc: '' }), ev({ kind: 'bye', reason: 'clear' }))
    expect(one(st).seat).toBe(0)
    expect(one(st).agents.size).toBe(0)
  })
  test('bye exit removes the session and reports it', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }))
    const fx = feed(st, ev({ kind: 'bye', reason: 'exit' }))
    expect(st.sessions.size).toBe(0)
    expect(patches(st, fx)).toEqual([{ kind: 'removed', pid: 42 }])
  })
  test('the 13th session waits in the corridor and takes the first seat freed', () => {
    const st = emptyState()
    for (let p = 1; p <= 13; p++) feed(st, ev({ kind: 'session', cwdName: `s${p}` }, { pid: p }))
    expect(one(st, 13).seat).toBeNull()
    const fx = feed(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 5 }))
    expect(one(st, 13).seat).toBe(4)
    expect(fx.changed.has(13)).toBe(true)
  })
  test('SendMessage makes a flight to the matching session, or to the door', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'infra' }, { pid: 1 }), ev({ kind: 'session', cwdName: 'my-app' }, { pid: 2 }))
    const fx = feed(st, ev({ kind: 'tool', phase: 'start', id: 'm1', tool: 'SendMessage', to: 'My-app' }, { pid: 1 }))
    expect(fx.flights).toEqual([{ from: 1, to: 2, at: 1000 }])
    expect(resolveTo(st, 1, 'nobody')).toBeNull()
  })
})
```

- [ ] **Step 2: Run to see it fail**

Run: `bun test daemon`
Expected: FAIL, `Cannot find module './reduce'`.

- [ ] **Step 3: Implement**

`daemon/reduce.ts`:
```ts
// The daemon's state and the deterministic fold of wire events into it (no I/O, the clock is an argument).
import { SEATS, type AgentView, type Flight, type Patch, type RecentEvent, type SessionView, type Status, type WireEvent } from '../shared/wire'

export type Session = {
  pid: number; sid: string; epoch: number; lastSeq: number
  label: string; cwdName: string; displayName: string; named: boolean
  model: string; seat: number | null; arrivedAt: number
  agents: Map<string, AgentView>; tool?: string
  ctxTokens: number; ctxWindow: number; cost: number
  pendingPerms: Set<string>; turnActive: boolean
  stale: boolean; staleSince: number | null; lastSeen: number
  recent: RecentEvent[]
}
export type State = { sessions: Map<number, Session> }
export type Effects = { changed: Set<number>; removed: number[]; flights: Flight[] }

const RECENT = 20

export const emptyState = (): State => ({ sessions: new Map() })
export const noEffects = (): Effects => ({ changed: new Set(), removed: [], flights: [] })

export function statusOf(s: Session): Status {
  if (s.stale) return 'stale'
  if (s.pendingPerms.size > 0) return 'waiting_perm'
  if (s.turnActive) return 'working'
  return 'idle'
}

export function view(s: Session): SessionView {
  return {
    pid: s.pid, displayName: s.displayName, cwdName: s.cwdName, model: s.model, status: statusOf(s), seat: s.seat,
    agents: [...s.agents.values()].map((a) => ({ ...a })), ...(s.tool ? { tool: s.tool } : {}),
    ctxTokens: s.ctxTokens, ctxWindow: s.ctxWindow, cost: s.cost, arrivedAt: s.arrivedAt, recent: [...s.recent],
  }
}

function freeSeat(state: State): number | null {
  const used = new Set([...state.sessions.values()].map((s) => s.seat))
  for (let i = 0; i < SEATS; i++) if (!used.has(i)) return i
  return null
}

function nameFor(state: State, base: string, self: number): string {
  const taken = new Set([...state.sessions.values()].filter((s) => s.pid !== self).map((s) => s.displayName))
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base} #${n}`)) return `${base} #${n}`
}

function create(state: State, pid: number, now: number): Session {
  const s: Session = {
    pid, sid: '', epoch: Number.NaN, lastSeq: -1, label: '', cwdName: '', displayName: '', named: false,
    model: '', seat: freeSeat(state), arrivedAt: now, agents: new Map(), ctxTokens: 0, ctxWindow: 0, cost: 0,
    pendingPerms: new Set(), turnActive: false, stale: false, staleSince: null, lastSeen: now, recent: [],
  }
  s.displayName = nameFor(state, `pid ${pid}`, pid)
  state.sessions.set(pid, s)
  return s
}

// The display name is set once, from the first label or folder seen, and never recomputed.
function identify(state: State, s: Session, cwdName: string, label: string | undefined): void {
  if (cwdName) s.cwdName = cwdName
  if (label !== undefined) s.label = label
  if (!s.named && (s.label || s.cwdName)) {
    s.displayName = nameFor(state, s.label || s.cwdName, s.pid)
    s.named = true
  }
}

function note(s: Session, now: number, text: string): void {
  s.recent.unshift({ at: now, text })
  if (s.recent.length > RECENT) s.recent.length = RECENT
}

function reseat(state: State, fx: Effects): void {
  const waiting = [...state.sessions.values()].filter((s) => s.seat === null).sort((a, b) => a.arrivedAt - b.arrivedAt)
  for (const s of waiting) {
    const seat = freeSeat(state)
    if (seat === null) return
    s.seat = seat
    fx.changed.add(s.pid)
  }
}

export function remove(state: State, pid: number, fx: Effects): void {
  if (!state.sessions.delete(pid)) return
  fx.removed.push(pid)
  fx.changed.delete(pid)
  reseat(state, fx)
}

export function resolveTo(state: State, from: number, to: string): number | null {
  const t = to.trim().toLowerCase()
  const others = [...state.sessions.values()].filter((s) => s.pid !== from)
  for (const key of ['displayName', 'label', 'cwdName'] as const) {
    const hit = others.find((s) => s[key] !== '' && s[key].toLowerCase() === t)
    if (hit) return hit.pid
  }
  return null
}

export function reduce(state: State, e: WireEvent, now: number, fx: Effects = noEffects()): Effects {
  let s = state.sessions.get(e.pid)
  if (!s) {
    if (e.kind === 'bye') return fx
    s = create(state, e.pid, now)
  }
  if (e.epoch !== s.epoch) {
    s.epoch = e.epoch
    s.lastSeq = -1
  }
  if (e.seq <= s.lastSeq) return fx
  s.lastSeq = e.seq
  s.sid = e.sid
  s.lastSeen = now
  s.stale = false
  s.staleSince = null
  fx.changed.add(s.pid)
  switch (e.kind) {
    case 'session':
      identify(state, s, e.cwdName, e.label)
      if (e.model) s.model = e.model
      break
    case 'turn':
      if (e.phase === 'start') {
        s.turnActive = true
        note(s, now, 'turn started')
      } else {
        s.turnActive = false
        s.pendingPerms.clear()
        s.tool = undefined
        if (e.costAdded) s.cost += e.costAdded
        note(s, now, e.costAdded ? `turn done · +$${e.costAdded.toFixed(2)}` : 'turn done')
      }
      break
    case 'step':
      if (!e.agentId) {
        if (e.ctxTokens !== undefined) s.ctxTokens = e.ctxTokens
        if (e.ctxWindow) s.ctxWindow = e.ctxWindow
        if (e.model) s.model = e.model
      }
      break
    case 'agent':
      if (e.phase === 'start') {
        s.agents.set(e.agentId, { id: e.agentId, type: e.type, desc: e.desc, startedAt: now })
        note(s, now, `subagent ${e.type} started`)
      } else {
        const a = s.agents.get(e.agentId)
        s.agents.delete(e.agentId)
        if (a) note(s, now, `subagent ${a.type} done`)
      }
      break
    case 'perm':
      if (e.phase === 'ask') {
        s.pendingPerms.add(e.id)
        note(s, now, `permission asked · ${e.tool}`)
      } else s.pendingPerms.delete(e.id)
      break
    case 'tool': {
      const a = e.agentId ? s.agents.get(e.agentId) : undefined
      if (e.phase === 'start') {
        if (a) a.tool = e.tool
        else if (!e.agentId) s.tool = e.tool
        note(s, now, a ? `${e.tool} · ${a.type}` : e.tool)
        if (e.tool === 'SendMessage' && e.to) fx.flights.push({ from: s.pid, to: resolveTo(state, s.pid, e.to), at: now })
      } else if (a) {
        if (a.tool === e.tool) a.tool = undefined
      } else if (!e.agentId && s.tool === e.tool) s.tool = undefined
      break
    }
    case 'bye':
      if (e.reason === 'clear') {
        s.agents.clear()
        s.pendingPerms.clear()
        s.turnActive = false
        s.tool = undefined
        note(s, now, '/clear')
      } else remove(state, s.pid, fx)
      break
    case 'hb': {
      identify(state, s, e.cwdName, e.label)
      if (e.model) s.model = e.model
      s.turnActive = e.turnActive
      s.pendingPerms = new Set(e.pendingPerms)
      s.ctxTokens = e.ctxTokens
      if (e.ctxWindow) s.ctxWindow = e.ctxWindow
      s.cost = e.cost
      const prev = s.agents
      s.agents = new Map(e.agents.map((a) => [a.agentId, { id: a.agentId, type: a.type, desc: a.desc, ...(a.tool ? { tool: a.tool } : {}), startedAt: prev.get(a.agentId)?.startedAt ?? now }]))
      break
    }
  }
  return fx
}

export function patches(state: State, fx: Effects): Patch[] {
  const out: Patch[] = fx.removed.map((pid) => ({ kind: 'removed', pid }))
  for (const pid of fx.changed) {
    const s = state.sessions.get(pid)
    if (s) out.push({ kind: 'session', session: view(s) })
  }
  for (const flight of fx.flights) out.push({ kind: 'flight', flight })
  return out
}
```

- [ ] **Step 4: Run to see it pass**

Run: `bun test daemon`
Expected: PASS, 15 tests.

- [ ] **Step 5: Commit**

```bash
git add daemon/reduce.ts daemon/reduce.spec.ts
git commit -m "feat(openspace): daemon state and reduce"
```

---

### Task 4: Liveness sweep (`daemon/sweep.ts`)

**Files:**
- Create: `daemon/sweep.ts`
- Test: `daemon/sweep.spec.ts`

- [ ] **Step 1: Write the failing tests**

`daemon/sweep.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import type { WireEvent } from '../shared/wire'
import { emptyState, reduce, statusOf } from './reduce'
import { GONE_MS, isAlive, STALE_MS, sweep } from './sweep'

const start = (pid: number, at: number) => {
  const st = emptyState()
  reduce(st, { pid, sid: 's', epoch: 1, seq: 0, kind: 'session', cwdName: 'a' } as WireEvent, at)
  return st
}

describe('sweep', () => {
  test('a dead pid leaves at once', () => {
    const st = start(42, 0)
    const fx = sweep(st, 5000, 0, () => false)
    expect(st.sessions.size).toBe(0)
    expect(fx.removed).toEqual([42])
  })
  test('a live pid silent for 60 s turns stale, then leaves 10 min later', () => {
    const st = start(42, 0)
    let t = STALE_MS + 1
    sweep(st, t, t - 5000, () => true)
    expect(statusOf(st.sessions.get(42)!)).toBe('stale')
    t += GONE_MS + 1
    sweep(st, t, t - 5000, () => true)
    expect(st.sessions.size).toBe(0)
  })
  test('a late sweep (laptop asleep) only refreshes lastSeen', () => {
    const st = start(42, 0)
    const fx = sweep(st, 3_600_000, 0, () => false)
    expect(st.sessions.size).toBe(1)
    expect(st.sessions.get(42)!.lastSeen).toBe(3_600_000)
    expect(fx.removed).toEqual([])
  })
  test('isAlive is true for this process, false for an unused pid', () => {
    expect(isAlive(process.pid)).toBe(true)
    expect(isAlive(2 ** 22 + 12345)).toBe(false)
  })
})
```

- [ ] **Step 2: Run to see it fail**

Run: `bun test daemon/sweep.spec.ts`
Expected: FAIL, `Cannot find module './sweep'`.

- [ ] **Step 3: Implement**

`daemon/sweep.ts`:
```ts
// Liveness: a dead pid leaves at once, a silent live one turns stale and leaves later. The daemon's clock decides.
import { noEffects, remove, type Effects, type State } from './reduce'

export const STALE_MS = 60_000
export const GONE_MS = 10 * 60_000
export const LATE_MS = 30_000

export type Alive = (pid: number) => boolean

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as { code?: string }).code === 'EPERM'
  }
}

export function sweep(state: State, now: number, lastSweep: number, alive: Alive, fx: Effects = noEffects()): Effects {
  if (now - lastSweep > LATE_MS) {
    for (const s of state.sessions.values()) s.lastSeen = now
    return fx
  }
  for (const s of [...state.sessions.values()]) {
    if (!alive(s.pid)) {
      remove(state, s.pid, fx)
      continue
    }
    if (!s.stale && now - s.lastSeen > STALE_MS) {
      s.stale = true
      s.staleSince = now
      fx.changed.add(s.pid)
    } else if (s.stale && s.staleSince !== null && now - s.staleSince > GONE_MS) remove(state, s.pid, fx)
  }
  return fx
}
```

- [ ] **Step 4: Run to see it pass**

Run: `bun test daemon/sweep.spec.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Commit**

```bash
git add daemon/sweep.ts daemon/sweep.spec.ts
git commit -m "feat(openspace): liveness sweep by pid"
```

---

### Task 5: Token and request guards (`daemon/token.ts`, `daemon/guard.ts`)

**Files:**
- Create: `daemon/token.ts`, `daemon/guard.ts`
- Test: `daemon/token.spec.ts`, `daemon/guard.spec.ts`

- [ ] **Step 1: Write the failing tests**

`daemon/token.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { configDir, ensureToken, sameToken } from './token'

describe('token', () => {
  test('created once with 0600 in a 0700 folder, then reused', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'os-tok-')), 'openspace')
    const a = ensureToken(dir)
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(statSync(join(dir, 'token')).mode & 0o777).toBe(0o600)
    expect(statSync(dir).mode & 0o777).toBe(0o700)
    expect(ensureToken(dir)).toBe(a)
  })
  test('configDir follows CLAUDE_CONFIG_DIR, else ~/.claude', () => {
    expect(configDir({ CLAUDE_CONFIG_DIR: '/c', HOME: '/h' })).toBe('/c/openspace')
    expect(configDir({ HOME: '/h' })).toBe('/h/.claude/openspace')
  })
  test('sameToken refuses null, other lengths and other values', () => {
    const t = 'a'.repeat(64)
    expect(sameToken(t, t)).toBe(true)
    expect(sameToken(null, t)).toBe(false)
    expect(sameToken('a', t)).toBe(false)
    expect(sameToken('b'.repeat(64), t)).toBe(false)
  })
})
```

`daemon/guard.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { cookieToken, hostOk } from './guard'

const req = (headers: Record<string, string>) => new Request('http://127.0.0.1:7477/state', { headers })

describe('guard', () => {
  test('only 127.0.0.1 and localhost on our port pass', () => {
    expect(hostOk(req({ host: '127.0.0.1:7477' }), 7477)).toBe(true)
    expect(hostOk(req({ host: 'localhost:7477' }), 7477)).toBe(true)
    expect(hostOk(req({ host: 'evil.example:7477' }), 7477)).toBe(false)
    expect(hostOk(req({ host: '127.0.0.1:9999' }), 7477)).toBe(false)
  })
  test('the openspace cookie is read among others', () => {
    expect(cookieToken(req({ cookie: 'a=1; openspace=abc=; b=2' }))).toBe('abc=')
    expect(cookieToken(req({}))).toBeNull()
  })
})
```

- [ ] **Step 2: Run to see them fail**

Run: `bun test daemon/token.spec.ts daemon/guard.spec.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement**

`daemon/token.ts`:
```ts
// The shared secret between the mods and the daemon: one file, 0600, in a 0700 folder.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function configDir(env: Record<string, string | undefined> = process.env): string {
  return join(env.CLAUDE_CONFIG_DIR || join(env.HOME ?? '', '.claude'), 'openspace')
}

export function ensureToken(dir: string): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  const file = join(dir, 'token')
  if (existsSync(file)) {
    const t = readFileSync(file, 'utf8').trim()
    if (/^[0-9a-f]{64}$/.test(t)) {
      chmodSync(file, 0o600)
      return t
    }
  }
  const t = randomBytes(32).toString('hex')
  writeFileSync(file, `${t}\n`, { mode: 0o600 })
  chmodSync(file, 0o600)
  return t
}

export function sameToken(given: string | null | undefined, token: string): boolean {
  if (typeof given !== 'string' || given.length !== token.length) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(token))
}
```

`daemon/guard.ts`:
```ts
// Request checks shared by the routes.
export const MAX_BODY = 256 * 1024
export const MAX_EVENTS = 1000

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'",
}

export function hostOk(req: Request, port: number): boolean {
  const h = req.headers.get('host')
  return h === `127.0.0.1:${port}` || h === `localhost:${port}`
}

export function cookieToken(req: Request): string | null {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === 'openspace') return v.join('=')
  }
  return null
}
```

- [ ] **Step 4: Run to see them pass**

Run: `bun test daemon/token.spec.ts daemon/guard.spec.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add daemon/token.ts daemon/token.spec.ts daemon/guard.ts daemon/guard.spec.ts
git commit -m "feat(openspace): daemon token and request guards"
```

---

### Task 6: Server, SSE and entry point

**Files:**
- Create: `daemon/sse.ts`, `daemon/server.ts`, `daemon/main.ts`
- Test: `daemon/server.spec.ts`

- [ ] **Step 1: Write the failing tests**

`daemon/server.spec.ts`:
```ts
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { startServer } from './server'

const TOKEN = 'a'.repeat(64)
let srv: ReturnType<typeof startServer>
let base = ''
let seq = 0

beforeEach(() => {
  const pub = mkdtempSync(join(tmpdir(), 'os-pub-'))
  writeFileSync(join(pub, 'index.html'), '<p>room</p>')
  srv = startServer({ port: 0, token: TOKEN, publicDir: pub, alive: () => true, sweepMs: 60_000, pingMs: 60_000 })
  base = `http://127.0.0.1:${srv.server.port}`
})
afterEach(() => srv.stop())

const ev = (o: object) => ({ pid: 42, sid: 's', epoch: 1, seq: seq++, ...o })
const post = (body: unknown, h: Record<string, string> = {}) =>
  fetch(`${base}/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': TOKEN, ...h }, body: JSON.stringify(body) })
const cookie = { Cookie: `openspace=${TOKEN}` }

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, needle: string, ms = 2000): Promise<string> {
  const dec = new TextDecoder()
  let acc = ''
  const end = Date.now() + ms
  while (Date.now() < end && !acc.includes(needle)) {
    const r = (await Promise.race([reader.read(), Bun.sleep(end - Date.now()).then(() => ({ done: true, value: undefined }))])) as ReadableStreamReadResult<Uint8Array>
    if (r.done) break
    acc += dec.decode(r.value)
  }
  return acc
}

describe('ingest', () => {
  test('events land in the state', async () => {
    expect((await post([ev({ kind: 'session', cwdName: 'infra' })])).status).toBe(204)
    const j: any = await (await fetch(`${base}/state`, { headers: cookie })).json()
    expect(j.sessions[0].displayName).toBe('infra')
  })
  test('401 without the token', async () => expect((await post([], { 'X-Openspace-Token': 'b'.repeat(64) })).status).toBe(401))
  test('415 when not application/json', async () => expect((await post([], { 'Content-Type': 'text/plain' })).status).toBe(415))
  test('403 when an Origin is sent', async () => expect((await post([], { Origin: 'https://evil.example' })).status).toBe(403))
  test('413 past 256 KiB', async () => expect((await post(['x'.repeat(300 * 1024)])).status).toBe(413))
  test('malformed events are skipped, the rest applied', async () => {
    expect((await post([{ nope: 1 }, ev({ kind: 'session', cwdName: 'ok' })])).status).toBe(204)
    const j: any = await (await fetch(`${base}/state`, { headers: cookie })).json()
    expect(j.sessions.length).toBe(1)
  })
})

describe('page routes', () => {
  test('state and page need the cookie', async () => {
    expect((await fetch(`${base}/state`)).status).toBe(401)
    expect((await fetch(`${base}/`)).status).toBe(401)
  })
  test('pair sets an HttpOnly SameSite=Strict cookie and redirects', async () => {
    const r = await fetch(`${base}/pair?t=${TOKEN}`, { redirect: 'manual' })
    expect(r.status).toBe(303)
    expect(r.headers.get('set-cookie')).toContain('HttpOnly')
    expect(r.headers.get('set-cookie')).toContain('SameSite=Strict')
    expect((await fetch(`${base}/pair?t=nope`, { redirect: 'manual' })).status).toBe(401)
  })
  test('the page is served with a CSP', async () => {
    const r = await fetch(`${base}/`, { headers: cookie })
    expect(await r.text()).toBe('<p>room</p>')
    expect(r.headers.get('content-security-policy')).toContain("default-src 'self'")
  })
  test('a path outside the public folder is 404', async () => expect((await fetch(`${base}/..%2f..%2fetc%2fpasswd`, { headers: cookie })).status).toBe(404))
  test('SSE sends a patch after an ingest', async () => {
    const r = await fetch(`${base}/events`, { headers: cookie })
    const reader = r.body!.getReader()
    await readUntil(reader, ': open')
    await post([ev({ kind: 'session', cwdName: 'live' })])
    const text = await readUntil(reader, 'live')
    expect(text).toContain('event: patch')
    expect(text).toContain('"displayName":"live"')
    await reader.cancel()
  })
})
```

- [ ] **Step 2: Run to see it fail**

Run: `bun test daemon/server.spec.ts`
Expected: FAIL, `Cannot find module './server'`.

- [ ] **Step 3: Implement the SSE hub**

`daemon/sse.ts`:
```ts
// Server-sent events to every open page.
export class Hub {
  private clients = new Set<ReadableStreamDefaultController<Uint8Array>>()
  private enc = new TextEncoder()

  stream(): ReadableStream<Uint8Array> {
    let ctrl: ReadableStreamDefaultController<Uint8Array> | undefined
    return new ReadableStream<Uint8Array>({
      start: (c) => {
        ctrl = c
        this.clients.add(c)
        c.enqueue(this.enc.encode(': open\n\n'))
      },
      cancel: () => {
        if (ctrl) this.clients.delete(ctrl)
      },
    })
  }

  send(event: string, data: unknown): void {
    const msg = this.enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    for (const c of this.clients) {
      try {
        c.enqueue(msg)
      } catch {
        this.clients.delete(c)
      }
    }
  }

  get size(): number {
    return this.clients.size
  }
}
```

- [ ] **Step 4: Implement the server**

`daemon/server.ts`:
```ts
// openspaced's routes: ingest from the mods, pairing, state, SSE and the page.
import { join, normalize, sep } from 'node:path'

import { parseEvent, type Patch } from '../shared/wire'
import { cookieToken, hostOk, MAX_BODY, MAX_EVENTS, SECURITY_HEADERS } from './guard'
import { emptyState, noEffects, patches, reduce, view, type State } from './reduce'
import { Hub } from './sse'
import { isAlive, sweep, type Alive } from './sweep'
import { sameToken } from './token'

export type Options = { port: number; token: string; publicDir: string; now?: () => number; alive?: Alive; sweepMs?: number; pingMs?: number }

const HELP = '<!doctype html><meta charset="utf-8"><title>openspace</title><p>Run <code>openspaced pair</code> in a terminal and open the link it prints.</p>'

export function startServer(o: Options) {
  const now = o.now ?? Date.now
  const state: State = emptyState()
  const hub = new Hub()
  const root = normalize(o.publicDir)
  const headers = (extra: Record<string, string> = {}) => ({ ...SECURITY_HEADERS, ...extra })
  const text = (status: number, body = '') => new Response(body, { status, headers: headers({ 'Content-Type': 'text/plain; charset=utf-8' }) })
  const publish = (ps: Patch[]) => {
    for (const p of ps) hub.send('patch', p)
  }

  let lastSweep = now()
  const sweeper = setInterval(() => {
    const t = now()
    const fx = sweep(state, t, lastSweep, o.alive ?? isAlive)
    lastSweep = t
    publish(patches(state, fx))
  }, o.sweepMs ?? 5000)
  const pinger = setInterval(() => hub.send('ping', {}), o.pingMs ?? 20_000)

  async function ingest(req: Request): Promise<Response> {
    if (req.method !== 'POST') return text(405)
    if (!sameToken(req.headers.get('x-openspace-token'), o.token)) return text(401)
    if (req.headers.get('content-type') !== 'application/json') return text(415)
    if (req.headers.get('origin') !== null) return text(403)
    if (Number(req.headers.get('content-length') ?? '0') > MAX_BODY) return text(413)
    const raw = await req.text()
    if (raw.length > MAX_BODY) return text(413)
    let list: unknown
    try {
      list = JSON.parse(raw)
    } catch {
      return text(400)
    }
    if (!Array.isArray(list) || list.length > MAX_EVENTS) return text(400)
    const fx = noEffects()
    const t = now()
    for (const x of list) {
      const e = parseEvent(x)
      if (e) reduce(state, e, t, fx)
    }
    publish(patches(state, fx))
    return new Response(null, { status: 204, headers: headers() })
  }

  async function serveStatic(path: string): Promise<Response> {
    let rel: string
    try {
      rel = decodeURIComponent(path === '/' ? 'index.html' : path.replace(/^\/+/, ''))
    } catch {
      return text(404)
    }
    const full = normalize(join(root, rel))
    if (!full.startsWith(root + sep)) return text(404)
    const f = Bun.file(full)
    if (!(await f.exists())) return text(404)
    return new Response(f, { headers: headers() })
  }

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: o.port,
    idleTimeout: 0,
    async fetch(req) {
      if (!hostOk(req, server.port)) return text(421, 'misdirected request')
      const url = new URL(req.url)
      if (url.pathname === '/ingest') return ingest(req)
      if (req.method !== 'GET') return text(405)
      if (url.pathname === '/pair') {
        if (!sameToken(url.searchParams.get('t'), o.token)) return text(401, 'bad pairing link')
        return new Response(null, { status: 303, headers: headers({ Location: '/', 'Set-Cookie': `openspace=${o.token}; HttpOnly; SameSite=Strict; Path=/` }) })
      }
      if (!sameToken(cookieToken(req), o.token)) {
        return url.pathname === '/' ? new Response(HELP, { status: 401, headers: headers({ 'Content-Type': 'text/html; charset=utf-8' }) }) : text(401)
      }
      if (url.pathname === '/state') return Response.json({ sessions: [...state.sessions.values()].map(view) }, { headers: headers() })
      if (url.pathname === '/events') return new Response(hub.stream(), { headers: headers({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }) })
      return serveStatic(url.pathname)
    },
  })

  return {
    server,
    state,
    hub,
    stop: () => {
      clearInterval(sweeper)
      clearInterval(pinger)
      server.stop(true)
    },
  }
}
```

- [ ] **Step 5: Implement the entry point**

`daemon/main.ts`:
```ts
// openspaced: `openspaced` runs the daemon, `openspaced pair` prints the pairing link.
import { join } from 'node:path'

import { startServer } from './server'
import { configDir, ensureToken } from './token'

const port = Number(process.env.OPENSPACE_PORT ?? 7477)
const token = ensureToken(configDir())

if (process.argv[2] === 'pair') {
  console.log(`http://127.0.0.1:${port}/pair?t=${token}`)
  process.exit(0)
}

const publicDir = process.env.OPENSPACE_PUBLIC ?? join(import.meta.dir, '..', 'dist')
startServer({ port, token, publicDir })
console.log(`openspaced listening on http://127.0.0.1:${port} (run "openspaced pair" for the page link)`)
```

- [ ] **Step 6: Run all daemon tests**

Run: `bun test daemon shared`
Expected: PASS (all tests of Tasks 2 to 6).

- [ ] **Step 7: Commit**

```bash
git add daemon
git commit -m "feat(openspace): daemon server with pairing, SSE and guarded ingest"
```

---

### Task 7: Redaction (`hooks/redact.ts`)

**Files:**
- Create: `hooks/redact.ts`
- Test: `tests/redact.test.ts`

- [ ] **Step 1: Write the failing tests**

`tests/redact.test.ts`:
```ts
import { describe, expect, test } from 'claude-code/testing'

import { lastSegment, redact } from '../hooks/redact'

describe('redact', () => {
  test('control characters become spaces and runs of space collapse', () => expect(redact('a\u0000\nb\t\tc')).toBe('a b c'))
  test('API keys, GitHub tokens and JWTs are masked', () => {
    expect(redact('use sk-ant-abcdefghijklmnopqrstu now')).toBe('use *** now')
    expect(redact('ghp_abcdefghijklmnopqrstuvwxyz0123')).toBe('***')
    expect(redact('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.abcdefghijklmn')).toBe('***')
  })
  test('credentials in URLs and key=value secrets are masked', () => {
    expect(redact('clone https://bob:hunter2@git.example/x')).toBe('clone https://***@git.example/x')
    expect(redact('password=hunter2 then')).toBe('*** then')
  })
  test('long hex strings are masked', () => expect(redact('id 0123456789abcdef0123456789abcdef')).toBe('id ***'))
  test('cut to the limit with an ellipsis', () => expect(redact('x'.repeat(100), 10)).toBe(`${'x'.repeat(9)}…`))
  test('lastSegment keeps the folder name only', () => {
    expect(lastSegment('/Users/me/code/infra/')).toBe('infra')
    expect(lastSegment('C:\\work\\my-app')).toBe('my-app')
    expect(lastSegment('')).toBe('')
  })
})
```

- [ ] **Step 2: Run to see it fail**

Run: `claude plugin test .`
Expected: FAIL in `redact.test.ts`, module `../hooks/redact` not found.

- [ ] **Step 3: Implement**

`hooks/redact.ts`:
```ts
// Everything text-like that leaves the mod goes through here: no control characters, no secrets, bounded length.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g
const URL_CREDS = /([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi
const SECRETS: RegExp[] = [
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /\b(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S+/gi,
  /\b[A-Fa-f0-9]{32,}\b/g,
]

export function redact(s: string, max = 80): string {
  let out = s.replace(CONTROL, ' ').replace(URL_CREDS, '$1***@')
  for (const re of SECRETS) out = out.replace(re, '***')
  out = out.replace(/\s+/g, ' ').trim()
  return out.length > max ? `${out.slice(0, max - 1)}…` : out
}

export function lastSegment(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] ?? ''
}
```

- [ ] **Step 4: Run to see it pass**

Run: `claude plugin test .`
Expected: PASS (`smoke` and `redact`).

- [ ] **Step 5: Commit**

```bash
git add hooks/redact.ts tests/redact.test.ts
git commit -m "feat(openspace): redact text before it leaves the mod"
```

---

### Task 8: Outbox and flush (`hooks/send.ts`)

Task 9 needs the `Tracker` type that `Ctx` names; to keep the order buildable, `send.ts` imports it as a type only and Task 9 creates it. Do Task 9 Step 3 first if your editor refuses a missing type import; the tests here do not touch it.

**Files:**
- Create: `hooks/send.ts`
- Test: `tests/send.test.ts`

- [ ] **Step 1: Write the failing tests**

`tests/send.test.ts`:
```ts
import { describe, expect, test } from 'claude-code/testing'

import { CAP, flush, Outbox, type Ctx } from '../hooks/send'

function fake(status = 204, fail = false) {
  const calls: { url: string; init: any }[] = []
  const store = new Map<string, unknown>()
  const $ = {
    http: { fetch: async (url: string, init: any) => { calls.push({ url, init }); if (fail) throw new Error('refused'); return { status, ok: status < 300, headers: {}, text: '' } } },
    store: { get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => { store.set(k, v) } },
  }
  return { $, calls, store }
}
const ctxOf = (outbox: Outbox): Ctx => ({ tracker: null as any, outbox, port: 7477, token: 't0k', lastOk: null, flushing: false })

describe('Outbox', () => {
  test('stamps pid, sid, epoch and a growing seq; skips null', () => {
    const o = new Outbox(42, 9)
    o.push('s1', { kind: 'turn', phase: 'start' })
    o.push('s1', null)
    o.push('s2', { kind: 'bye', reason: 'exit' })
    expect(o.take()).toEqual([
      { kind: 'turn', phase: 'start', pid: 42, sid: 's1', epoch: 9, seq: 0 },
      { kind: 'bye', reason: 'exit', pid: 42, sid: 's2', epoch: 9, seq: 1 },
    ])
    expect(o.size).toBe(0)
  })
  test('keeps the newest CAP events and counts the rest as dropped', () => {
    const o = new Outbox(1, 1)
    for (let i = 0; i < CAP + 7; i++) o.push('s', { kind: 'turn', phase: 'start' })
    expect(o.size).toBe(CAP)
    expect(o.overflow).toBe(7)
  })
})

describe('flush', () => {
  test('POSTs JSON with the token to the daemon', async () => {
    const { $, calls } = fake()
    const o = new Outbox(42, 1)
    o.push('s', { kind: 'turn', phase: 'start' })
    const ctx = ctxOf(o)
    await flush($, ctx)
    expect(calls[0].url).toBe('http://127.0.0.1:7477/ingest')
    expect(calls[0].init.method).toBe('POST')
    expect(calls[0].init.headers).toEqual({ 'Content-Type': 'application/json', 'X-Openspace-Token': 't0k' })
    expect(JSON.parse(calls[0].init.body)[0].kind).toBe('turn')
    expect(ctx.lastOk).toBe(true)
  })
  test('nothing to send, nothing sent', async () => {
    const { $, calls } = fake()
    await flush($, ctxOf(new Outbox(1, 1)))
    expect(calls.length).toBe(0)
  })
  test('a refused fetch drops the batch, counts it, never throws', async () => {
    const { $, store } = fake(204, true)
    const o = new Outbox(1, 1)
    o.push('s', { kind: 'turn', phase: 'start' })
    o.push('s', { kind: 'turn', phase: 'start' })
    const ctx = ctxOf(o)
    await flush($, ctx)
    expect(ctx.lastOk).toBe(false)
    expect(store.get('dropped')).toBe(2)
    expect(o.size).toBe(0)
  })
})
```

- [ ] **Step 2: Run to see it fail**

Run: `claude plugin test .`
Expected: FAIL in `send.test.ts`, module `../hooks/send` not found.

- [ ] **Step 3: Implement**

`hooks/send.ts`:
```ts
// Buffers wire events and sends them to the daemon. A failure drops the batch: the next heartbeat resynchronises.
import type { Body, WireEvent } from '../shared/wire'
import type { Tracker } from './tracker'

export const CAP = 500

export type Ctx = { tracker: Tracker; outbox: Outbox; port: number; token: string; lastOk: boolean | null; flushing: boolean }

export class Outbox {
  private buf: WireEvent[] = []
  private seq = 0
  overflow = 0

  constructor(readonly pid: number, readonly epoch: number) {}

  push(sid: string, b: Body | null): void {
    if (!b) return
    this.buf.push({ ...b, pid: this.pid, sid, epoch: this.epoch, seq: this.seq++ } as WireEvent)
    if (this.buf.length > CAP) {
      const extra = this.buf.length - CAP
      this.buf.splice(0, extra)
      this.overflow += extra
    }
  }

  take(): WireEvent[] {
    const out = this.buf
    this.buf = []
    return out
  }

  get size(): number {
    return this.buf.length
  }
}

export async function addDropped($: any, n: number): Promise<void> {
  try {
    const v = Number((await $.store.get('dropped')) ?? 0)
    await $.store.set('dropped', (Number.isFinite(v) ? v : 0) + n)
  } catch {
    // a counter that cannot be stored is not worth a failure
  }
}

export async function flush($: any, ctx: Ctx): Promise<void> {
  if (ctx.flushing || ctx.outbox.size === 0) return
  ctx.flushing = true
  const batch = ctx.outbox.take()
  try {
    const r = await $.http.fetch(`http://127.0.0.1:${ctx.port}/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': ctx.token },
      body: JSON.stringify(batch),
      timeoutMs: 2000,
    })
    ctx.lastOk = r.status === 204
    if (!ctx.lastOk) await addDropped($, batch.length)
  } catch {
    ctx.lastOk = false
    await addDropped($, batch.length)
  } finally {
    ctx.flushing = false
  }
}
```

- [ ] **Step 4: Run to see it pass** (after Task 9 Step 3 exists if the type import blocks loading)

Run: `claude plugin test .`
Expected: PASS (`send` tests).

- [ ] **Step 5: Commit**

```bash
git add hooks/send.ts tests/send.test.ts
git commit -m "feat(openspace): outbox and flush to the daemon"
```

---

### Task 9: Tracker (`hooks/tracker.ts`)

**Files:**
- Create: `hooks/tracker.ts`
- Test: `tests/tracker.test.ts`

- [ ] **Step 1: Write the failing tests**

`tests/tracker.test.ts`:
```ts
import { describe, expect, test } from 'claude-code/testing'

import { Tracker } from '../hooks/tracker'

describe('Tracker', () => {
  test('start sends the folder name only, redacted, and the label', () => {
    const t = new Tracker()
    expect(t.start('/Users/me/code/infra', 'lead')).toEqual({ kind: 'session', cwdName: 'infra', label: 'lead' })
  })
  test('a turn end reports the cost added since its start and clears pending asks', () => {
    const t = new Tracker()
    t.turnStart(1.0)
    t.check('p1', 'Bash', 'ask')
    expect(t.turnEnd('answer', 1.234)).toEqual({ kind: 'turn', phase: 'end', reason: 'answer', costAdded: 0.23 })
    expect(t.heartbeat()).toMatchObject({ pendingPerms: [], turnActive: false, cost: 1.234 })
  })
  test('only an ask becomes a perm event', () => {
    const t = new Tracker()
    expect(t.check('p1', 'Bash', 'allow')).toBeNull()
    expect(t.check('p2', 'Bash', 'deny')).toBeNull()
    expect(t.check('p3', 'Bash', 'ask')).toEqual({ kind: 'perm', phase: 'ask', id: 'p3', tool: 'Bash' })
  })
  test('a call settles its pending ask and reports whether it was refused', () => {
    const t = new Tracker()
    t.check('c1', 'Bash', 'ask')
    t.callStart('c1', 'Bash', undefined, undefined)
    expect(t.callEnd('c1', true)).toEqual([
      { kind: 'perm', phase: 'settled', id: 'c1', denied: true },
      { kind: 'tool', phase: 'end', id: 'c1', tool: 'Bash' },
    ])
  })
  test('a subagent tool is tracked on the agent and cleared at the end', () => {
    const t = new Tracker()
    t.agentStart('a1', 'Explore', 'find walls')
    t.callStart('c1', 'Grep', 'a1', undefined)
    expect(t.heartbeat()).toMatchObject({ agents: [{ agentId: 'a1', type: 'Explore', desc: 'find walls', tool: 'Grep' }] })
    t.callEnd('c1', false)
    expect((t.heartbeat() as any).agents[0].tool).toBeUndefined()
    expect(t.agentEnd('a1', 'answer')).toEqual({ kind: 'agent', phase: 'end', agentId: 'a1', reason: 'answer' })
    expect(t.agentEnd('a1', 'answer')).toBeNull()
  })
  test('SendMessage carries its target, other tools never carry input', () => {
    const t = new Tracker()
    expect(t.callStart('m1', 'SendMessage', undefined, 'my-app')).toEqual([{ kind: 'tool', phase: 'start', id: 'm1', tool: 'SendMessage', to: 'my-app' }])
    expect(t.callStart('b1', 'Bash', undefined, 'ignored')).toEqual([{ kind: 'tool', phase: 'start', id: 'b1', tool: 'Bash' }])
  })
  test('subagent steps are ignored, main steps carry model and context', () => {
    const t = new Tracker()
    expect(t.step('a1', 'haiku', 10, 200)).toBeNull()
    expect(t.step(undefined, 'opus', 1200, 200000)).toEqual({ kind: 'step', model: 'opus', ctxTokens: 1200, ctxWindow: 200000 })
  })
  test('bye clear forgets agents and asks', () => {
    const t = new Tracker()
    t.agentStart('a1', 'x', '')
    t.check('p1', 'Bash', 'ask')
    expect(t.bye('clear')).toEqual({ kind: 'bye', reason: 'clear' })
    expect(t.heartbeat()).toMatchObject({ agents: [], pendingPerms: [] })
  })
  test('descriptions are redacted and cut to 80', () => {
    const t = new Tracker()
    const b: any = t.agentStart('a1', 'builder', `deploy with token=abc ${'x'.repeat(200)}`)
    expect(b.desc.startsWith('deploy with ***')).toBe(true)
    expect(b.desc.length).toBe(80)
  })
})
```

- [ ] **Step 2: Run to see it fail**

Run: `claude plugin test .`
Expected: FAIL in `tracker.test.ts`, module `../hooks/tracker` not found.

- [ ] **Step 3: Implement**

`hooks/tracker.ts`:
```ts
// What the mod knows about its session, and the wire bodies each engine fact turns into. No engine calls here.
import type { AgentSnap, Body } from '../shared/wire'
import { lastSegment, redact } from './redact'

export class Tracker {
  cwdName = ''
  model = ''
  label: string | undefined
  turnActive = false
  cost = 0
  ctxTokens = 0
  ctxWindow = 0
  private costAtTurnStart = 0
  private agents = new Map<string, AgentSnap>()
  private pending = new Set<string>()
  private calls = new Map<string, { tool: string; agentId?: string }>()

  start(cwd: string, label?: string): Body {
    this.cwdName = redact(lastSegment(cwd), 60)
    this.label = label ? redact(label, 60) : undefined
    return { kind: 'session', cwdName: this.cwdName, ...(this.model ? { model: this.model } : {}), ...(this.label ? { label: this.label } : {}) }
  }

  turnStart(cost: number): Body {
    this.turnActive = true
    this.costAtTurnStart = cost
    this.cost = cost
    return { kind: 'turn', phase: 'start' }
  }

  turnEnd(reason: string, cost: number): Body {
    this.turnActive = false
    this.pending.clear()
    const added = Math.max(0, cost - this.costAtTurnStart)
    this.cost = cost
    return { kind: 'turn', phase: 'end', reason, costAdded: Math.round(added * 100) / 100 }
  }

  step(agentId: string | undefined, model: string | undefined, ctxTokens: number | undefined, ctxWindow: number | undefined): Body | null {
    if (agentId) return null
    if (model) this.model = model
    if (ctxTokens !== undefined) this.ctxTokens = ctxTokens
    if (ctxWindow) this.ctxWindow = ctxWindow
    return { kind: 'step', ...(model ? { model } : {}), ...(ctxTokens !== undefined ? { ctxTokens } : {}), ...(ctxWindow ? { ctxWindow } : {}) }
  }

  agentStart(agentId: string, type: string, desc: string, model?: string): Body {
    const a: AgentSnap = { agentId, type: redact(type, 40), desc: redact(desc, 80) }
    this.agents.set(agentId, a)
    return { kind: 'agent', phase: 'start', agentId, type: a.type, desc: a.desc, ...(model ? { model } : {}) }
  }

  agentEnd(agentId: string, reason: string): Body | null {
    if (!this.agents.delete(agentId)) return null
    return { kind: 'agent', phase: 'end', agentId, reason }
  }

  check(id: string, tool: string, decision: unknown): Body | null {
    if (decision !== 'ask' || !id) return null
    this.pending.add(id)
    return { kind: 'perm', phase: 'ask', id, tool }
  }

  callStart(id: string, tool: string, agentId: string | undefined, to: string | undefined): Body[] {
    this.calls.set(id, { tool, ...(agentId ? { agentId } : {}) })
    const a = agentId ? this.agents.get(agentId) : undefined
    if (a) a.tool = tool
    return [{ kind: 'tool', phase: 'start', id, tool, ...(agentId ? { agentId } : {}), ...(tool === 'SendMessage' && to ? { to: redact(to, 60) } : {}) }]
  }

  callEnd(id: string, denied: boolean): Body[] {
    const out: Body[] = []
    if (this.pending.delete(id)) out.push({ kind: 'perm', phase: 'settled', id, denied })
    const c = this.calls.get(id)
    this.calls.delete(id)
    if (c) {
      const a = c.agentId ? this.agents.get(c.agentId) : undefined
      if (a && a.tool === c.tool) delete a.tool
      out.push({ kind: 'tool', phase: 'end', id, tool: c.tool, ...(c.agentId ? { agentId: c.agentId } : {}) })
    }
    return out
  }

  bye(reason: string): Body {
    if (reason === 'clear') {
      this.agents.clear()
      this.pending.clear()
      this.calls.clear()
      this.turnActive = false
    }
    return { kind: 'bye', reason }
  }

  heartbeat(): Body {
    return {
      kind: 'hb', agents: [...this.agents.values()].map((a) => ({ ...a })), turnActive: this.turnActive, pendingPerms: [...this.pending],
      ctxTokens: this.ctxTokens, ctxWindow: this.ctxWindow, cost: this.cost, cwdName: this.cwdName, model: this.model,
      ...(this.label ? { label: this.label } : {}),
    }
  }
}
```

- [ ] **Step 4: Run to see it pass**

Run: `claude plugin test .`
Expected: PASS (`smoke`, `redact`, `send`, `tracker`).

- [ ] **Step 5: Commit**

```bash
git add hooks/tracker.ts tests/tracker.test.ts
git commit -m "feat(openspace): tracker turning engine facts into wire events"
```

---

### Task 10: `/openspace` text (`hooks/command.ts`)

**Files:**
- Create: `hooks/command.ts`
- Test: `tests/command.test.ts`

- [ ] **Step 1: Write the failing tests**

`tests/command.test.ts`:
```ts
import { describe, expect, test } from 'claude-code/testing'

import { commandText } from '../hooks/command'
import { Outbox } from '../hooks/send'

const $of = (status: number | null, dropped = 0) => ({
  http: { fetch: async () => { if (status === null) throw new Error('refused'); return { status, ok: false, headers: {}, text: '' } } },
  store: { get: async () => dropped },
})
const ctx = (token: string) => ({ tracker: null as any, outbox: new Outbox(1, 1), port: 7477, token, lastOk: null, flushing: false })

describe('/openspace', () => {
  test('a 401 from /state means the daemon runs', async () => {
    const text = await commandText($of(401, 3), ctx('abc'))
    expect(text).toContain('daemon: running on 127.0.0.1:7477')
    expect(text).toContain('token: read')
    expect(text).toContain('events dropped: 3')
  })
  test('never prints the token or a pairing link', async () => {
    const text = await commandText($of(401), ctx('secret-token-value'))
    expect(text).not.toContain('secret-token-value')
    expect(text).not.toContain('/pair')
  })
  test('unreachable daemon and missing token are said plainly', async () => {
    const text = await commandText($of(null), ctx(''))
    expect(text).toContain('daemon: unreachable')
    expect(text).toContain('token: missing')
  })
  test('no context: the mod did not start here', async () => expect(await commandText($of(401), null)).toContain('not running in this session'))
})
```

- [ ] **Step 2: Run to see it fail**

Run: `claude plugin test .`
Expected: FAIL in `command.test.ts`, module not found.

- [ ] **Step 3: Implement**

`hooks/command.ts`:
```ts
// /openspace: health of the link to the daemon. Never shows the token: command output can reach the model.
import type { Ctx } from './send'

export async function commandText($: any, ctx: Ctx | null): Promise<string> {
  if (!ctx) return 'openspace: not running in this session (no CLAUDE_PID).'
  let daemon = 'unreachable'
  try {
    const r = await $.http.fetch(`http://127.0.0.1:${ctx.port}/state`, { timeoutMs: 1500 })
    daemon = r.status === 401 || r.status === 200 ? 'running' : `answered ${r.status}`
  } catch {
    daemon = 'unreachable'
  }
  let dropped = 0
  try {
    dropped = Number((await $.store.get('dropped')) ?? 0) || 0
  } catch {
    dropped = 0
  }
  return [
    `openspace daemon: ${daemon} on 127.0.0.1:${ctx.port}`,
    `token: ${ctx.token ? 'read' : 'missing (run install.sh from the mod folder, then /reload-plugins)'}`,
    `events dropped: ${dropped}`,
    'Page: run `openspaced pair` in a terminal and open the link it prints.',
  ].join('\n')
}
```

- [ ] **Step 4: Run to see it pass**

Run: `claude plugin test .`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add hooks/command.ts tests/command.test.ts
git commit -m "feat(openspace): /openspace status command"
```

---

### Task 11: Wiring (`hooks/register.ts`)

Rule from the crew spike: a hook module may pass `$` only to functions declared at the top level of a file (or imported ones). No `const f = async ($) => ...` inside `register`.

**Files:**
- Modify: `hooks/register.ts` (replace the stub)
- Test: `tests/smoke.test.ts` (already there)

- [ ] **Step 1: Implement**

`hooks/register.ts`:
```ts
// openspace: report this session's activity to the local openspaced daemon. Observes only: every event goes on untouched.
import type { Register } from 'claude-code'

import type { Body } from '../shared/wire'
import { commandText } from './command'
import { flush, Outbox, type Ctx } from './send'
import { Tracker } from './tracker'

const FLUSH_MS = 250
const HB_MS = 15_000

let ctx: Ctx | null = null
let commandRegistered = false

function portOf(options: any): number {
  const n = Number(options?.port ?? 7477)
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : 7477
}

async function guard(f: () => Promise<void>): Promise<void> {
  try {
    await f()
  } catch {
    // reporting must never disturb the session
  }
}

async function readToken($: any): Promise<string> {
  try {
    const dir = (await $.env.get('CLAUDE_CONFIG_DIR')) || `${await $.env.get('HOME')}/.claude`
    return String(await $.fs.read(`${dir}/openspace/token`)).trim()
  } catch {
    return ''
  }
}

async function sidOf($: any): Promise<string> {
  try {
    return String(await $.session.id())
  } catch {
    return ''
  }
}

async function usageOf($: any): Promise<{ cost: number; ctxTokens?: number; ctxWindow?: number }> {
  try {
    const u = await $.session.usage()
    return { cost: Number(u?.cost?.usd ?? 0) || 0, ctxTokens: u?.context?.tokens, ctxWindow: u?.context?.window }
  } catch {
    return { cost: 0 }
  }
}

async function emit($: any, bodies: (Body | null)[]): Promise<void> {
  if (!ctx) return
  const sid = await sidOf($)
  for (const b of bodies) ctx.outbox.push(sid, b)
}

async function heartbeat($: any): Promise<void> {
  if (!ctx) return
  const u = await usageOf($)
  ctx.tracker.cost = u.cost
  if (u.ctxTokens !== undefined) ctx.tracker.ctxTokens = u.ctxTokens
  if (u.ctxWindow) ctx.tracker.ctxWindow = u.ctxWindow
  await emit($, [ctx.tracker.heartbeat()])
}

async function boot($: any, e: any, options: any): Promise<void> {
  const pid = Number(String((await $.process.hookEnv())?.CLAUDE_PID ?? ''))
  if (!Number.isInteger(pid) || pid <= 0) return
  if (!ctx) {
    const c: Ctx = { tracker: new Tracker(), outbox: new Outbox(pid, Number(await $.clock.now())), port: portOf(options), token: await readToken($), lastOk: null, flushing: false }
    ctx = c
    $.clock.every(FLUSH_MS, () => {
      void flush($, c)
    })
    $.clock.every(HB_MS, () => {
      void heartbeat($)
    })
  }
  if (!commandRegistered) {
    commandRegistered = true
    $.command.register({ name: 'openspace', description: 'Status of the link to the openspace daemon', argumentHint: '' }).catch(() => {})
  }
  const label = (await $.env.get('CREW_SCOPE')) || (await $.env.get('OPENSPACE_LABEL')) || ''
  const cwd = String(e?.cwd ?? (await $.session.cwd()) ?? '')
  await emit($, [ctx.tracker.start(cwd, label ? String(label) : undefined), ctx.tracker.heartbeat()])
}

async function turnStart($: any): Promise<void> {
  if (!ctx) return
  await emit($, [ctx.tracker.turnStart((await usageOf($)).cost)])
}

async function turnEnd($: any, e: any): Promise<void> {
  if (!ctx) return
  if (e.agentId) await emit($, [ctx.tracker.agentEnd(String(e.agentId), String(e.reason ?? ''))])
  else await emit($, [ctx.tracker.turnEnd(String(e.reason ?? ''), (await usageOf($)).cost)])
}

async function step($: any, e: any): Promise<void> {
  if (!ctx || e.agentId) return
  const u = await usageOf($)
  await emit($, [ctx.tracker.step(undefined, e.model ? String(e.model) : undefined, u.ctxTokens, u.ctxWindow)])
}

async function spawned($: any, e: any, started: any): Promise<void> {
  if (!ctx || !started || started.deny !== undefined || !started.agentId) return
  await emit($, [ctx.tracker.agentStart(String(started.agentId), String(e.name ?? e.subagentType ?? 'agent'), String(e.description ?? ''), started.model ? String(started.model) : undefined)])
}

async function checked($: any, e: any, verdict: any): Promise<void> {
  if (!ctx) return
  await emit($, [ctx.tracker.check(String(e.tool_use_id ?? ''), String(e.tool ?? ''), verdict?.decision)])
}

function toOf(e: any): string | undefined {
  const v = e?.input?.to ?? e?.to
  return typeof v === 'string' ? v : undefined
}

async function callStarted($: any, e: any): Promise<void> {
  if (!ctx) return
  await emit($, ctx.tracker.callStart(String(e.tool_use_id ?? ''), String(e.tool ?? ''), e.agentId ? String(e.agentId) : undefined, toOf(e)))
}

async function callEnded($: any, e: any, denied: boolean): Promise<void> {
  if (!ctx) return
  await emit($, ctx.tracker.callEnd(String(e.tool_use_id ?? ''), denied))
}

async function ended($: any, e: any): Promise<void> {
  if (!ctx) return
  await emit($, [ctx.tracker.bye(String(e.reason ?? 'other'))])
  await flush($, ctx)
}

export const register: Register = (on, options) => {
  on('session.start', (async ($: any, e: any, next: any) => {
    await guard(() => boot($, e, options))
    return next(e)
  }) as any)
  on('turn.start', (async ($: any, e: any, next: any) => {
    if (e.agentId === undefined) await guard(() => turnStart($))
    return next(e)
  }) as any)
  on('turn.step', (($: any, e: any, next: any) => {
    void guard(() => step($, e))
    return next(e)
  }) as any)
  on('turn.complete', (async ($: any, e: any, next: any) => {
    const done = await next(e)
    await guard(() => turnEnd($, e))
    return done
  }) as any)
  on('agent.spawn', (async ($: any, e: any, next: any) => {
    const started = await next(e)
    await guard(() => spawned($, e, started))
    return started
  }) as any)
  on('tool.check', (async ($: any, e: any, next: any) => {
    const verdict = await next(e)
    await guard(() => checked($, e, verdict))
    return verdict
  }) as any)
  on('tool.call', (async ($: any, e: any, next: any) => {
    await guard(() => callStarted($, e))
    let denied = false
    try {
      const ran = await next(e)
      denied = ran?.deny !== undefined
      return ran
    } finally {
      await guard(() => callEnded($, e, denied))
    }
  }) as any)
  on('session.end', (async ($: any, e: any, next: any) => {
    await guard(() => ended($, e))
    return next(e)
  }) as any)
  on('command.run', { command: 'openspace' }, (async ($: any) => ({ text: await commandText($, ctx) })) as any)
}
```

- [ ] **Step 2: Run the mod tests (the smoke test loads this module)**

Run: `claude plugin test .`
Expected: PASS. A load error ("$ is passed to …") means a `$` reached a non top-level function: fix by moving that function to the top level.

- [ ] **Step 3: Validate**

Run: `claude plugin validate .`
Expected: valid.

- [ ] **Step 4: Commit**

```bash
git add hooks/register.ts
git commit -m "feat(openspace): wire engine events to the tracker and the outbox"
```

---

### Task 12: Room geometry (`web/iso.ts`, `web/layout.ts`, `web/path.ts`)

**Files:**
- Create: `web/iso.ts`, `web/layout.ts`, `web/path.ts`
- Test: `web/geometry.spec.ts`

- [ ] **Step 1: Write the failing tests**

`web/geometry.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { fitScale, toGrid, toScreen } from './iso'
import { CANVAS_H, CANVAS_W, DESKS, DOOR_CELL, seatSpots, walkable, RD, RW } from './layout'
import { bfs } from './path'

describe('iso', () => {
  test('toGrid inverts toScreen at z = 0', () => {
    const o = { x: 100, y: 50 }
    const p = toScreen(3.5, 2.25, 0, o)
    const g = toGrid(p.x, p.y, o)
    expect(g.gx).toBeCloseTo(3.5)
    expect(g.gy).toBeCloseTo(2.25)
  })
  test('fitScale picks the largest integer zoom that fits, between 2 and 4', () => {
    expect(fitScale(1440, 900, 328, 230)).toBe(3)
    expect(fitScale(4000, 4000, 328, 230)).toBe(4)
    expect(fitScale(300, 200, 328, 230)).toBe(2)
  })
})

describe('layout', () => {
  test('twelve desks, none on the same cells', () => {
    expect(DESKS.length).toBe(12)
    const cells = DESKS.flatMap((d) => [`${d.gx},${d.gy}`, `${d.gx + 1},${d.gy}`])
    expect(new Set(cells).size).toBe(24)
  })
  test('every stand spot is reachable from the door', () => {
    for (let i = 0; i < 12; i++) {
      const s = seatSpots(i).stand
      expect(bfs(walkable, DOOR_CELL, { x: Math.floor(s.gx), y: Math.floor(s.gy) })).not.toBeNull()
    }
  })
  test('agent spots stay inside the room', () => {
    for (let i = 0; i < 12; i++) for (const a of seatSpots(i).agents) {
      expect(a.gx).toBeGreaterThan(0)
      expect(a.gx).toBeLessThan(RW)
      expect(a.gy).toBeGreaterThan(0)
      expect(a.gy).toBeLessThan(RD)
    }
  })
  test('the canvas holds the room', () => {
    expect(CANVAS_W).toBe(328)
    expect(CANVAS_H).toBe(230)
  })
})

describe('bfs', () => {
  test('goes around a wall', () => {
    const wall = new Set(['1,0', '1,1'])
    const walk = (x: number, y: number) => x >= 0 && y >= 0 && x < 3 && y < 3 && !wall.has(`${x},${y}`)
    expect(bfs(walk, { x: 0, y: 0 }, { x: 2, y: 0 })).toEqual([{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 1 }, { x: 2, y: 0 }])
  })
  test('no way, or a blocked target, gives null', () => {
    const walk = (x: number, y: number) => x === 0 && y === 0
    expect(bfs(walk, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeNull()
  })
})
```

- [ ] **Step 2: Run to see it fail**

Run: `bun test web`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement**

`web/iso.ts`:
```ts
// 2:1 isometric projection, tiles of 24x12 px at zoom 1.
export const HALF_W = 12
export const HALF_H = 6

export type Pt = { x: number; y: number }

export function toScreen(gx: number, gy: number, z: number, o: Pt): Pt {
  return { x: o.x + (gx - gy) * HALF_W, y: o.y + (gx + gy) * HALF_H - z }
}

export function toGrid(x: number, y: number, o: Pt): { gx: number; gy: number } {
  const u = (x - o.x) / HALF_W
  const v = (y - o.y) / HALF_H
  return { gx: (u + v) / 2, gy: (v - u) / 2 }
}

export function fitScale(viewW: number, viewH: number, roomW: number, roomH: number): number {
  return Math.max(2, Math.min(4, Math.floor(Math.min(viewW / roomW, viewH / roomH))))
}
```

`web/layout.ts`:
```ts
// The room: 13x13 cells, 12 desks in 4 rows of 3, a door on the left wall, decor along the walls.
import { SEATS } from '../shared/wire'
import type { Pt } from './iso'

export const RW = 13
export const RD = 13
export const WALL = 46
export const ORIGIN: Pt = { x: RD * 12 + 8, y: WALL + 14 }
export const CANVAS_W = (RW + RD) * 12 + 16
export const CANVAS_H = ORIGIN.y + (RW + RD) * 6 + 14
export const DOOR_CELL = { x: 0, y: 10 }
export const DOOR_POS = { gx: 0.5, gy: 10.5 }

export type GridPt = { gx: number; gy: number }
export type Desk = { gx: number; gy: number }

export const DESKS: Desk[] = Array.from({ length: SEATS }, (_, i) => ({ gx: 2 + 4 * (i % 3), gy: 2 + 3 * Math.floor(i / 3) }))

export function seatSpots(seat: number): { desk: Desk; stand: GridPt; agents: GridPt[] } {
  const d = DESKS[seat]
  return {
    desk: d,
    stand: { gx: d.gx + 0.35, gy: d.gy - 0.45 },
    agents: [
      { gx: d.gx + 2.45, gy: d.gy + 0.05 },
      { gx: d.gx + 2.4, gy: d.gy + 1.1 },
      { gx: d.gx + 2.45, gy: d.gy - 0.9 },
    ],
  }
}

const BLOCKED = new Set<string>(['0,0', '0,1', '9,0', '10,0', '12,0', '4,0', '0,12'])
for (const d of DESKS) {
  BLOCKED.add(`${d.gx},${d.gy}`)
  BLOCKED.add(`${d.gx + 1},${d.gy}`)
}

export function walkable(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < RW && y < RD && !BLOCKED.has(`${x},${y}`)
}
```

`web/path.ts`:
```ts
// Shortest path on the cell grid, 4 directions.
export type Cell = { x: number; y: number }

export function bfs(walk: (x: number, y: number) => boolean, from: Cell, to: Cell): Cell[] | null {
  if (!walk(to.x, to.y)) return null
  const key = (c: Cell) => `${c.x},${c.y}`
  const prev = new Map<string, Cell | null>([[key(from), null]])
  const queue: Cell[] = [from]
  while (queue.length > 0) {
    const c = queue.shift()!
    if (c.x === to.x && c.y === to.y) {
      const out: Cell[] = []
      let k: Cell | null = c
      while (k) {
        out.unshift(k)
        k = prev.get(key(k)) ?? null
      }
      return out
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = { x: c.x + dx, y: c.y + dy }
      if (!prev.has(key(n)) && walk(n.x, n.y)) {
        prev.set(key(n), c)
        queue.push(n)
      }
    }
  }
  return null
}
```

- [ ] **Step 4: Run to see it pass**

Run: `bun test web`
Expected: PASS, 8 tests. If `bfs goes around a wall` returns another shortest path of the same length, the 4-direction order above is what fixes the expected one; keep the order.

- [ ] **Step 5: Commit**

```bash
git add web/iso.ts web/layout.ts web/path.ts web/geometry.spec.ts
git commit -m "feat(openspace): room geometry, seats and paths"
```

---

### Task 13: Actors and planes (`web/scene.ts`)

**Files:**
- Create: `web/scene.ts`
- Test: `web/scene.spec.ts`

- [ ] **Step 1: Write the failing tests**

`web/scene.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import type { SessionView } from '../shared/wire'
import { DOOR_POS, seatSpots } from './layout'
import { FLIGHT_MS, route, Scene } from './scene'

const sv = (pid: number, seat: number | null): SessionView => ({ pid, displayName: `s${pid}`, cwdName: '', model: '', status: 'idle', seat, agents: [], ctxTokens: 0, ctxWindow: 0, cost: 0, arrivedAt: 0, recent: [] })

describe('Scene', () => {
  test('a new session walks in from the door to its seat', () => {
    const sc = new Scene()
    sc.sync([sv(1, 0)])
    const a = sc.actors.get(1)!
    expect(a.pos).toEqual(DOOR_POS)
    for (let i = 0; i < 200; i++) sc.step(100)
    expect(a.path.length).toBe(0)
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('sessions present at load are placed directly', () => {
    const sc = new Scene()
    sc.sync([sv(1, 3)], true)
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(3).stand)
  })
  test('a session that leaves walks out and disappears at the door', () => {
    const sc = new Scene()
    sc.sync([sv(1, 0)], true)
    sc.sync([])
    expect(sc.actors.get(1)!.leaving).toBe(true)
    for (let i = 0; i < 200; i++) sc.step(100)
    expect(sc.actors.has(1)).toBe(false)
  })
  test('a corridor session has no actor until it gets a seat', () => {
    const sc = new Scene()
    sc.sync([sv(1, null)])
    expect(sc.actors.has(1)).toBe(false)
    sc.sync([sv(1, 2)])
    expect(sc.actors.get(1)!.path.at(-1)).toEqual(seatSpots(2).stand)
  })
  test('a flight lives FLIGHT_MS then goes', () => {
    const sc = new Scene()
    sc.addFlight({ gx: 1, gy: 1 }, { gx: 5, gy: 1 }, 0)
    sc.prune(FLIGHT_MS - 1)
    expect(sc.flights.length).toBe(1)
    sc.prune(FLIGHT_MS + 1)
    expect(sc.flights.length).toBe(0)
  })
  test('route ends exactly on the target', () => {
    const r = route(DOOR_POS, seatSpots(5).stand)
    expect(r.at(-1)).toEqual(seatSpots(5).stand)
  })
})
```

- [ ] **Step 2: Run to see it fail**

Run: `bun test web/scene.spec.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

`web/scene.ts`:
```ts
// Who is where in the room: avatars walking to their seat or to the door, paper planes in flight.
import type { SessionView } from '../shared/wire'
import { DOOR_POS, seatSpots, walkable, type GridPt } from './layout'
import { bfs } from './path'

export const SPEED = 2.5 // cells per second
export const FLIGHT_MS = 1500

export type Actor = { pid: number; pos: GridPt; path: GridPt[]; target: GridPt; leaving: boolean }
export type PlaneFlight = { from: GridPt; to: GridPt; t0: number }

const cellOf = (p: GridPt) => ({ x: Math.floor(p.gx), y: Math.floor(p.gy) })
const same = (a: GridPt, b: GridPt) => a.gx === b.gx && a.gy === b.gy

export function route(from: GridPt, to: GridPt): GridPt[] {
  const cells = bfs(walkable, cellOf(from), cellOf(to))
  if (!cells) return [{ ...to }]
  const pts = cells.slice(1).map((c) => ({ gx: c.x + 0.5, gy: c.y + 0.5 }))
  pts.pop()
  pts.push({ ...to })
  return pts
}

export class Scene {
  actors = new Map<number, Actor>()
  flights: PlaneFlight[] = []

  sync(sessions: Iterable<SessionView>, instant = false): void {
    const seen = new Set<number>()
    for (const s of sessions) {
      if (s.seat === null) continue
      seen.add(s.pid)
      const spot = seatSpots(s.seat).stand
      const a = this.actors.get(s.pid)
      if (!a) {
        this.actors.set(s.pid, instant
          ? { pid: s.pid, pos: { ...spot }, path: [], target: spot, leaving: false }
          : { pid: s.pid, pos: { ...DOOR_POS }, path: route(DOOR_POS, spot), target: spot, leaving: false })
      } else if (a.leaving || !same(a.target, spot)) {
        a.leaving = false
        a.target = spot
        a.path = route(a.pos, spot)
      }
    }
    for (const a of this.actors.values()) {
      if (!seen.has(a.pid) && !a.leaving) {
        a.leaving = true
        a.target = DOOR_POS
        a.path = route(a.pos, DOOR_POS)
      }
    }
  }

  step(dtMs: number): void {
    const d = (SPEED * dtMs) / 1000
    for (const a of [...this.actors.values()]) {
      let left = d
      while (left > 0 && a.path.length > 0) {
        const t = a.path[0]
        const dx = t.gx - a.pos.gx
        const dy = t.gy - a.pos.gy
        const dist = Math.hypot(dx, dy)
        if (dist <= left) {
          a.pos = { ...t }
          a.path.shift()
          left -= dist
        } else {
          a.pos = { gx: a.pos.gx + (dx / dist) * left, gy: a.pos.gy + (dy / dist) * left }
          left = 0
        }
      }
      if (a.leaving && a.path.length === 0) this.actors.delete(a.pid)
    }
  }

  addFlight(from: GridPt, to: GridPt, now: number): void {
    this.flights.push({ from: { ...from }, to: { ...to }, t0: now })
  }

  prune(now: number): void {
    this.flights = this.flights.filter((f) => now - f.t0 <= FLIGHT_MS)
  }
}
```

- [ ] **Step 4: Run to see it pass**

Run: `bun test web/scene.spec.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add web/scene.ts web/scene.spec.ts
git commit -m "feat(openspace): actors walking in and out, paper planes"
```

---

### Task 14: Pixel art (`web/sprites.ts`)

Port of the mockup generator, generalised to the 13x13 room. Original sprites only.

**Files:**
- Create: `web/sprites.ts`
- Test: `web/sprites.spec.ts`

- [ ] **Step 1: Write the failing tests**

`web/sprites.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import type { SessionView } from '../shared/wire'
import { CANVAS_H, CANVAS_W } from './layout'
import { Scene } from './scene'
import { drawFrame, drawRoom, glyphOf, lookOf, Painter } from './sprites'

const sv = (pid: number, seat: number, over: Partial<SessionView> = {}): SessionView => ({ pid, displayName: `s${pid}`, cwdName: '', model: '', status: 'working', seat, agents: [], ctxTokens: 0, ctxWindow: 0, cost: 0, arrivedAt: 0, recent: [], ...over })
const opaque = (p: Painter) => { let n = 0; for (let i = 3; i < p.data.length; i += 4) if (p.data[i] > 0) n++; return n }

describe('sprites', () => {
  test('the room paints most of the canvas', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p)
    expect(opaque(p)).toBeGreaterThan(CANVAS_W * CANVAS_H * 0.4)
  })
  test('a frame gives one hit per avatar and one per subagent', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const sessions = new Map([[1, sv(1, 0, { tool: 'Bash', agents: [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }] })], [2, sv(2, 4, { status: 'waiting_perm' })]])
    sc.sync(sessions.values(), true)
    const hits = drawFrame(p, sc, sessions, 0)
    expect(hits.filter((h) => h.kind === 'session').length).toBe(2)
    expect(hits.filter((h) => h.kind === 'agent').length).toBe(1)
  })
  test('looks are stable per pid', () => expect(lookOf(1234)).toEqual(lookOf(1234)))
  test('tools map to glyphs', () => {
    expect(glyphOf('Bash')).toBe('bash')
    expect(glyphOf('MultiEdit')).toBe('edit')
    expect(glyphOf('WebFetch')).toBe('web')
    expect(glyphOf('Glob')).toBe('grep')
    expect(glyphOf('mcp__x__y')).toBe('dots')
  })
})
```

- [ ] **Step 2: Run to see it fail**

Run: `bun test web/sprites.spec.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

`web/sprites.ts`:
```ts
// All pixel art, drawn by code into an RGBA buffer: room, furniture, avatars, bubbles, planes. Original sprites.
import type { SessionView, Status } from '../shared/wire'
import { toScreen } from './iso'
import { DESKS, ORIGIN, RD, RW, seatSpots, WALL } from './layout'
import { FLIGHT_MS, type Scene } from './scene'

type P = [number, number]
export const INK = '#1c1a24'
const C = {
  floorA: '#e2bf8f', floorB: '#d6b07d', floorLine: '#bf9563', slabL: '#9c6d43', slabR: '#7d5333',
  wallL: '#4fa39a', wallR: '#67b8ae', wallLd: '#3d8880', wallRd: '#529f96', trim: '#f1e7cf', trimd: '#cfc2a4',
  base: '#2f6660', glass: '#a9e2f5', glassHi: '#e3f7ff', frame: '#f1e7cf', door: '#7a4a2a', doorD: '#5c361d', knob: '#f2c14e',
  deskTop: '#f3ede0', deskL: '#cdbf9f', deskR: '#ad9f80', leg: '#5a5148', mon: '#2c2f3b', monL: '#3b3f4e', monR: '#232631',
  rug: '#8a5cc4', rugB: '#6d46a1', rugIn: '#b38ae6',
}

export const at = (gx: number, gy: number, z = 0): P => {
  const q = toScreen(gx, gy, z, ORIGIN)
  return [q.x, q.y]
}
const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const shade = (c: string, k: number) => {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, '0')
  const [r, g, b] = hex(c)
  return `#${f(r)}${f(g)}${f(b)}`
}

export class Painter {
  data: Uint8ClampedArray
  alpha = 1
  grey = false

  constructor(readonly w: number, readonly h: number) {
    this.data = new Uint8ClampedArray(w * h * 4)
  }

  px(x: number, y: number, c: string): void {
    x = Math.round(x)
    y = Math.round(y)
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    let [r, g, b] = hex(c)
    if (this.grey) {
      const l = Math.round(0.3 * r + 0.59 * g + 0.11 * b)
      r = g = b = Math.round(l * 0.75 + 60)
    }
    const i = (y * this.w + x) * 4
    const a = this.alpha
    const d = this.data
    d[i] = d[i] * (1 - a) + r * a
    d[i + 1] = d[i + 1] * (1 - a) + g * a
    d[i + 2] = d[i + 2] * (1 - a) + b * a
    d[i + 3] = Math.max(d[i + 3], Math.round(255 * a))
  }

  line(x0: number, y0: number, x1: number, y1: number, c: string): void {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1)
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    for (;;) {
      this.px(x0, y0, c)
      if (x0 === x1 && y0 === y1) break
      const e2 = 2 * err
      if (e2 >= dy) { err += dy; x0 += sx }
      if (e2 <= dx) { err += dx; y0 += sy }
    }
  }

  fillPoly(poly: P[], c: string | ((x: number, y: number) => string)): void {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1])
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
      for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)); x++) {
        if (inside(x + 0.5, y + 0.5, poly)) this.px(x, y, typeof c === 'string' ? c : c(x, y))
      }
    }
  }

  strokePoly(poly: P[], c: string): void {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length]
      this.line(a[0], a[1], b[0], b[1], c)
    }
  }

  box(gx: number, gy: number, w: number, d: number, z: number, h: number, top: string, left: string, right: string): void {
    const A = at(gx, gy, z + h), B = at(gx + w, gy, z + h), Cc = at(gx + w, gy + d, z + h), D = at(gx, gy + d, z + h)
    const Cb = at(gx + w, gy + d, z), Db = at(gx, gy + d, z), Bb = at(gx + w, gy, z)
    this.fillPoly([Db, Cb, Cc, D], left)
    this.fillPoly([Cb, Bb, B, Cc], right)
    this.fillPoly([A, B, Cc, D], top)
    this.strokePoly([A, B, Bb, Cb, Db, D], INK)
    this.line(Cc[0], Cc[1], Cb[0], Cb[1], INK)
    this.line(D[0], D[1], Cc[0], Cc[1], INK)
    this.line(Cc[0], Cc[1], B[0], B[1], INK)
  }
}

function inside(px: number, py: number, poly: P[]): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

// ---------- room (static) ----------
export function drawRoom(p: Painter): void {
  const fA = at(0, 0), fB = at(RW, 0), fC = at(RW, RD), fD = at(0, RD)
  p.fillPoly([fD, fC, [fC[0], fC[1] + 6], [fD[0], fD[1] + 6]], C.slabL)
  p.fillPoly([fC, fB, [fB[0], fB[1] + 6], [fC[0], fC[1] + 6]], C.slabR)
  p.fillPoly([fA, fB, fC, fD], (x, y) => {
    const u = (x - ORIGIN.x) / 12, v = (y - ORIGIN.y) / 6
    return (Math.floor((u + v) / 2) + Math.floor((v - u) / 2)) % 2 === 0 ? C.floorA : C.floorB
  })
  for (let g = 1; g < RW; g++) p.line(...at(g, 0), ...at(g, RD), C.floorLine)
  for (let g = 1; g < RD; g++) p.line(...at(0, g), ...at(RW, g), C.floorLine)
  const rug: P[] = [at(2, 12.1), at(11, 12.1), at(11, 12.9), at(2, 12.9)]
  p.fillPoly(rug, C.rug)
  p.strokePoly(rug, C.rugB)
  p.strokePoly([at(2.4, 12.3), at(10.6, 12.3), at(10.6, 12.7), at(2.4, 12.7)], C.rugIn)

  p.fillPoly([at(0, 0), at(0, RD), at(0, RD, WALL), at(0, 0, WALL)], C.wallL)
  p.fillPoly([at(0, 0), at(RW, 0), at(RW, 0, WALL), at(0, 0, WALL)], C.wallR)
  for (let g = 0.5; g < RD; g += 1) p.line(...at(0, g, 4), ...at(0, g, WALL - 4), C.wallLd)
  for (let g = 0.5; g < RW; g += 1) p.line(...at(g, 0, 4), ...at(g, 0, WALL - 4), C.wallRd)
  p.fillPoly([at(0, 0), at(0, RD), at(0, RD, 3), at(0, 0, 3)], C.base)
  p.fillPoly([at(0, 0), at(RW, 0), at(RW, 0, 3), at(0, 0, 3)], C.base)

  for (const [a, b] of [[1.4, 3.2], [4.6, 6.4], [7.6, 9.0]]) {
    const w: P[] = [at(a, 0, 16), at(b, 0, 16), at(b, 0, 38), at(a, 0, 38)]
    p.fillPoly(w, C.glass)
    p.line(...at(a + 0.3, 0, 36), ...at(a + 0.9, 0, 24), C.glassHi)
    p.line(...at((a + b) / 2, 0, 16), ...at((a + b) / 2, 0, 38), C.frame)
    p.line(...at(a, 0, 27), ...at(b, 0, 27), C.frame)
    p.strokePoly(w, C.frame)
    p.line(...at(a, 0, 15), ...at(b, 0, 15), C.trimd)
  }
  const nb: P[] = [at(10.8, 0, 18), at(12.4, 0, 18), at(12.4, 0, 34), at(10.8, 0, 34)]
  p.fillPoly(nb, '#c99a5e')
  p.strokePoly(nb, INK)
  p.fillPoly([at(11.1, 0, 26), at(11.6, 0, 26), at(11.6, 0, 31), at(11.1, 0, 31)], '#fff6a8')
  p.fillPoly([at(11.8, 0, 22), at(12.2, 0, 22), at(12.2, 0, 30), at(11.8, 0, 30)], '#ffb3c7')

  const door: P[] = [at(0, 9.9), at(0, 11.1), at(0, 11.1, 32), at(0, 9.9, 32)]
  p.fillPoly(door, C.door)
  p.strokePoly(door, INK)
  p.fillPoly([at(0, 10.1, 3), at(0, 10.9, 3), at(0, 10.9, 29), at(0, 10.1, 29)], C.doorD)
  const k = at(0, 10.75, 15)
  p.px(k[0], k[1], C.knob)
  p.px(k[0] + 1, k[1], C.knob)
  p.line(...at(0, 9.9, 33), ...at(0, 11.1, 33), C.trim)

  const c = at(0, 4.5, 33)
  for (let a = 0; a < 6.28; a += 0.2) p.px(c[0] + Math.cos(a) * 4, c[1] + Math.sin(a) * 4, INK)
  p.fillPoly([[c[0] - 3, c[1] - 2], [c[0] + 3, c[1] - 2], [c[0] + 3, c[1] + 3], [c[0] - 3, c[1] + 3]], '#fffdf3')
  p.line(c[0], c[1], c[0], c[1] - 3, INK)
  p.line(c[0], c[1], c[0] + 2, c[1], INK)

  p.fillPoly([at(0, 0, WALL), at(0, RD, WALL), at(-0.35, RD, WALL), at(-0.35, -0.35, WALL), at(0, -0.35, WALL)], C.trim)
  p.fillPoly([at(0, 0, WALL), at(RW, 0, WALL), at(RW, -0.35, WALL), at(0, -0.35, WALL)], C.trim)
  p.fillPoly([at(-0.35, RD, WALL), at(0, RD, WALL), at(0, RD, -6), at(-0.35, RD, -6)], C.trimd)
  p.fillPoly([at(RW, -0.35, WALL), at(RW, 0, WALL), at(RW, 0, -6), at(RW, -0.35, -6)], C.trimd)
  p.strokePoly([at(-0.35, -0.35, WALL), at(RW, -0.35, WALL), at(RW, -0.35, -6), at(RW, 0, -6), at(RW, RD, -6), at(0, RD, -6), at(-0.35, RD, -6), at(-0.35, RD, WALL)], INK)
  p.line(...at(RW, 0, WALL), ...at(RW, 0, -6), INK)
  p.line(...at(0, RD, WALL), ...at(0, RD, -6), INK)
  p.line(...at(0, 0, WALL), ...at(0, 0, 0), C.wallLd)
  p.line(...fD, ...fC, INK)
  p.line(...fC, ...fB, INK)
  p.line(...at(0, 0, WALL), ...at(0, RD, WALL), C.trimd)
  p.line(...at(0, 0, WALL), ...at(RW, 0, WALL), C.trimd)
}

// ---------- furniture ----------
function desk(p: Painter, gx: number, gy: number): void {
  for (const [lx, ly] of [[0.05, 0.75], [1.8, 0.75], [1.8, 0.05]]) p.box(gx + lx, gy + ly, 0.15, 0.15, 0, 9, C.leg, C.leg, C.leg)
  p.box(gx, gy, 2, 0.95, 9, 3, C.deskTop, C.deskL, C.deskR)
  p.box(gx + 1.5, gy + 0.12, 0.45, 0.25, 12, 1, C.monL, C.monL, C.monR)
  p.box(gx + 1.65, gy + 0.2, 0.15, 0.1, 13, 3, C.mon, C.mon, C.monR)
  p.box(gx + 1.45, gy + 0.15, 0.55, 0.12, 16, 8, C.monL, C.mon, C.monR)
  p.box(gx + 0.2, gy + 0.15, 0.6, 0.22, 12, 1, '#e8e6ef', '#a9a7b4', '#8d8b98')
  p.box(gx + 1.0, gy + 0.6, 0.18, 0.18, 12, 4, '#ffffff', '#e24b4b', '#c23a3a')
}

function plant(p: Painter, gx: number, gy: number, big: boolean): void {
  const h = big ? 8 : 6
  p.box(gx, gy, 0.6, 0.6, 0, h, '#7a3f22', '#c8653a', '#a84f2a')
  const [cx, cy] = at(gx + 0.3, gy + 0.3, h)
  const blobs: [number, number, number, string][] = big
    ? [[0, -6, 6, '#2f8a3e'], [-5, -12, 5, '#3fa34d'], [5, -13, 5, '#3fa34d'], [0, -18, 5, '#57bd5f'], [-3, -9, 3, '#57bd5f']]
    : [[0, -4, 4, '#2f8a3e'], [-3, -8, 3, '#3fa34d'], [3, -9, 3, '#57bd5f']]
  for (const [bx, by, r] of blobs) for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) p.px(cx + bx + x, cy + by + y, INK)
  for (const [bx, by, r, c] of blobs) for (let y = -r + 1; y < r; y++) for (let x = -r + 1; x < r; x++) if (x * x + y * y < (r - 1) * (r - 1)) p.px(cx + bx + x, cy + by + y, c)
}

function coffee(p: Painter, gx: number, gy: number): void {
  p.box(gx, gy, 1.2, 0.7, 0, 12, '#e9e3d3', '#bfb59d', '#a39a82')
  p.box(gx + 0.15, gy + 0.1, 0.6, 0.5, 12, 14, '#3a3d4a', '#c0392b', '#9c2c21')
  const [x, y] = at(gx + 0.45, gy + 0.6, 18)
  p.px(x, y, '#f9d56e')
  p.px(x + 1, y, '#f9d56e')
  p.box(gx + 0.85, gy + 0.25, 0.2, 0.2, 12, 3, '#ffffff', '#f2f2f2', '#d8d8d8')
}

function shelf(p: Painter, gx: number, gy: number): void {
  p.box(gx, gy, 0.55, 1.8, 0, 30, '#8a5a36', '#a86f43', '#7a4b2b')
  const cols = ['#e64c3c', '#3d7be0', '#f4c430', '#3cb371', '#e07bd1', '#ff8c2b', '#2ec4b6']
  for (const z of [6, 15, 24]) {
    for (let i = 0; i < 7; i++) {
      const g = gy + 0.15 + i * 0.22
      const a = at(gx + 0.55, g, z), b = at(gx + 0.55, g, z + 6 - (i % 3))
      p.line(a[0], a[1], b[0], b[1], cols[(i + z) % 7])
      p.line(a[0] - 1, a[1] + 1, b[0] - 1, b[1] + 1, cols[(i + z) % 7])
    }
    p.line(...at(gx + 0.55, gy, z - 1), ...at(gx + 0.55, gy + 1.8, z - 1), INK)
  }
}

type Item = { depth: number; draw: () => void }
const DECOR: ((p: Painter) => Item)[] = [
  (p) => ({ depth: 1.2, draw: () => shelf(p, 0.05, 0.1) }),
  (p) => ({ depth: 10.2, draw: () => coffee(p, 9.1, 0.15) }),
  (p) => ({ depth: 13.5, draw: () => plant(p, 12.2, 0.3, false) }),
  (p) => ({ depth: 5.5, draw: () => plant(p, 4.2, 0.25, false) }),
  (p) => ({ depth: 13.5, draw: () => plant(p, 0.25, 12.2, true) }),
]

// ---------- characters ----------
const AV = [
  '....OOOOOO....', '...OHHHHHHO...', '..OHHHHHHHHO..', '.OHHHHHHHHHhO.', '.OHHSSSSSSHhO.', '.OHSSSSSSSShO.',
  '.OSSESSSSESsO.', '.OSSESSSSESsO.', '.OSSSSSSSSSsO.', '.OsSSSSmmSSsO.', '..OsSSSSSSsO..', '...OOsSSsOO...',
  '..OTTTSSTTTO..', '.OTTTTTTTTTtO.', '.OTTTTTTTTTtO.', 'OSOTTTTTTTtOSO', 'OSOTTTTTTTtOSO', 'OsOTTTTTTTtOsO',
  '.OOPPPPPPPPOO.', '..OPPPPPPPPO..', '..OPPPPOPPPO..', '..OPPPO.OPPO..', '..OPPPO.OPPO..', '..OBBBO.OBBO..',
  '.OBBBBO.OBBBO.', '.OOOOOO.OOOOO.',
]
const MINI = [
  '..OOOOOO..', '.OHHHHHHO.', 'OHHHHHHHhO', 'OHSSSSSShO', 'OSESSSSESO', 'OSSSSSSSsO', '.OsSmmSsO.', '..OOSSOO..',
  '.OTTTTTTO.', 'OSTTTTTtSO', 'OSTTTTTtSO', '.OPPPPPPO.', '.OPPOOPPO.', '.OPO..OPO.', '.OBO..OBO.', '.OOO..OOO.',
]

export type Look = { hair: string; skin: string; shirt: string; pants?: string }
const HAIR = ['#2b1d14', '#e8c547', '#7a4bd1', '#c2452d', '#eeeeee', '#3b2a20', '#1f6fb2', '#e07bd1']
const SKIN = ['#f3cfa6', '#d9a06e', '#9a6440', '#f0c094']
const SHIRT = ['#3d7be0', '#e64c3c', '#3cb371', '#f4c430', '#e07bd1', '#ff8c2b', '#2ec4b6', '#8a5cc4']

export function lookOf(pid: number): Look {
  const h = Math.imul(pid, 2654435761) >>> 0
  return { hair: HAIR[h % HAIR.length], skin: SKIN[(h >>> 8) % SKIN.length], shirt: SHIRT[(h >>> 16) % SHIRT.length] }
}

export type Box = { x: number; y: number; w: number; h: number }

function sprite(p: Painter, rows: string[], fx: number, fy: number, look: Look, raise = false, flip = false): Box {
  const pal: Record<string, string> = {
    O: INK, E: INK, H: look.hair, h: shade(look.hair, 0.75), S: look.skin, s: shade(look.skin, 0.85), m: shade(look.skin, 0.7),
    T: look.shirt, t: shade(look.shirt, 0.78), P: look.pants ?? '#34406a', B: '#2a2a33',
  }
  const w = rows[0].length, h = rows.length
  const rs = raise ? rows.map((r, i) => (i >= 15 && i <= 17 ? `${r.slice(0, 11)}O..` : r)) : rows
  const x0 = Math.round(fx - w / 2), y0 = Math.round(fy - h + 1)
  rs.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') p.px(x0 + (flip ? w - 1 - x : x), y0 + y, pal[ch]) }))
  if (raise) {
    for (let y = 7; y <= 15; y++) { p.px(x0 + 12, y0 + y, INK); p.px(x0 + 13, y0 + y, look.skin); p.px(x0 + 14, y0 + y, INK) }
    for (const [dx, dy] of [[12, 4], [13, 4], [14, 4], [11, 5], [15, 5], [11, 6], [15, 6]]) p.px(x0 + dx, y0 + dy, INK)
    for (const [dx, dy] of [[12, 5], [13, 5], [14, 5], [12, 6], [13, 6], [14, 6]]) p.px(x0 + dx, y0 + dy, look.skin)
  }
  return { x: x0, y: y0, w, h }
}

const GLYPH: Record<string, string[]> = {
  bash: ['#####', '#.###', '##.##', '#.#..', '#####'],
  edit: ['...##', '..###', '.###.', '###..', '#....'],
  read: ['####.', '#..##', '#...#', '#...#', '#####'],
  web: ['.###.', '#.#.#', '#####', '#.#.#', '.###.'],
  grep: ['.##..', '#..#.', '#..#.', '.##..', '....#'],
  dots: ['.....', '.....', '#.#.#', '.....', '.....'],
  bang: ['..#..', '..#..', '..#..', '.....', '..#..'],
}

export function glyphOf(tool: string): string {
  if (tool === 'Bash' || tool === 'BashOutput' || tool === 'PowerShell') return 'bash'
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(tool)) return 'edit'
  if (tool === 'Read') return 'read'
  if (/^Web(Fetch|Search)$/.test(tool)) return 'web'
  if (tool === 'Grep' || tool === 'Glob') return 'grep'
  return 'dots'
}

function bubble(p: Painter, cx: number, by: number, glyph: string, fill = '#ffffff', ink = INK, gl = INK): void {
  const w = 11, h = 9, x0 = cx - 5, y0 = by - h - 3
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ((x === 0 || x === w - 1) && (y === 0 || y === h - 1)) continue
    p.px(x0 + x, y0 + y, x === 0 || y === 0 || x === w - 1 || y === h - 1 ? ink : fill)
  }
  p.px(x0 + 3, y0 + h - 1, fill); p.px(x0 + 4, y0 + h - 1, fill); p.px(x0 + 3, y0 + h, fill)
  p.px(x0 + 2, y0 + h, ink); p.px(x0 + 4, y0 + h, ink); p.px(x0 + 3, y0 + h + 1, ink)
  GLYPH[glyph].forEach((r, y) => [...r].forEach((ch, x) => { if (ch === '#') p.px(x0 + 3 + x, y0 + 2 + y, gl) }))
}

function zz(p: Painter, x: number, y: number): void {
  const Z = ['###', '..#', '.#.', '#..', '###']
  for (const [dx, dy, a] of [[0, 0, 1], [5, -7, 0.7], [9, -13, 0.45]] as const) {
    p.alpha = a
    Z.forEach((r, yy) => [...r].forEach((ch, xx) => { if (ch === '#') p.px(x + dx + xx, y + dy + yy, '#5b7bd5') }))
  }
  p.alpha = 1
}

function accessory(p: Painter, kind: string, x: number, y: number): void {
  const A: Record<string, [string[], Record<string, string>]> = {
    explore: [['.##..', '#..#.', '#..#.', '.##..', '...##'], { '#': INK }],
    builder: [['#.#..', '###..', '.#...', '.#...', '.#...'], { '#': '#8d96a8' }],
    researcher: [['####.', '#ww#.', '#ww#.', '####.'], { '#': '#c0392b', w: '#fff6e0' }],
  }
  const a = A[kind]
  if (!a) return
  a[0].forEach((r, yy) => [...r].forEach((ch, xx) => { if (ch !== '.') p.px(x + xx, y + yy, a[1][ch]) }))
}

function kindOf(type: string): string {
  const t = type.toLowerCase()
  if (t.includes('explore')) return 'explore'
  if (t.includes('build')) return 'builder'
  if (t.includes('research')) return 'researcher'
  return ''
}

function plane(p: Painter, x: number, y: number, left: boolean): void {
  const rows = ['O.......', 'OWO.....', 'OWWOO...', 'OWWWWOO.', 'OWWwwwwO', 'OWwwOO..', 'OwO.....', 'O.......']
  rows.forEach((r, yy) => [...r].forEach((ch, xx) => { if (ch !== '.') p.px(x + (left ? 7 - xx : xx), y + yy, ch === 'O' ? INK : ch === 'W' ? '#ffffff' : '#c9d6e8') }))
}

// ---------- one frame ----------
export type Hit = { pid: number; box: Box; label: { x: number; y: number }; name: string; kind: 'session' | 'agent'; status: Status }

export function drawFrame(p: Painter, scene: Scene, sessions: Map<number, SessionView>, now: number): Hit[] {
  const items: Item[] = []
  const overlays: (() => void)[] = []
  const hits: Hit[] = []
  for (const d of DESKS) items.push({ depth: d.gx + 1 + d.gy + 0.5, draw: () => desk(p, d.gx, d.gy) })
  for (const make of DECOR) items.push(make(p))
  for (const a of scene.actors.values()) {
    const s = sessions.get(a.pid)
    const look = lookOf(a.pid)
    const status: Status = s?.status ?? 'idle'
    const walking = a.path.length > 0
    const next = a.path[0]
    const flip = walking && next !== undefined && (next.gx - a.pos.gx) - (next.gy - a.pos.gy) < 0
    items.push({ depth: a.pos.gx + a.pos.gy, draw: () => {
      const [fx, fy] = at(a.pos.gx, a.pos.gy)
      if (status === 'stale') { p.alpha = 0.55; p.grey = true }
      const bob = walking ? Math.floor(now / 150) % 2 : 0
      const box = sprite(p, AV, fx, fy - bob, look, !walking && status === 'waiting_perm', flip)
      p.alpha = 1
      p.grey = false
      hits.push({ pid: a.pid, box, label: { x: fx + 5, y: box.y - 1 }, name: s?.displayName ?? '', kind: 'session', status })
      if (walking || !s) return
      if (status === 'working') { const g = glyphOf(s.tool ?? ''); overlays.push(() => bubble(p, fx + 10, box.y + 2, g)) }
      if (status === 'waiting_perm' && Math.floor(now / 400) % 3 !== 2) overlays.push(() => bubble(p, fx + 13, box.y - 1, 'bang', '#ff9a1f', INK, '#ffffff'))
      if (status === 'idle') { const lift = Math.floor(now / 300) % 3; overlays.push(() => zz(p, fx + 8, box.y - 2 - lift)) }
    } })
    if (s && s.seat !== null && !walking && !a.leaving) {
      const spots = seatSpots(s.seat).agents
      s.agents.slice(0, spots.length).forEach((ag, i) => {
        const sp = spots[i]
        items.push({ depth: sp.gx + sp.gy, draw: () => {
          const [x, y] = at(sp.gx, sp.gy)
          const box = sprite(p, MINI, x, y, { ...look, pants: '#4a4f63' })
          accessory(p, kindOf(ag.type), box.x + box.w - 1, box.y + 8)
          if (ag.tool) { const g = glyphOf(ag.tool); overlays.push(() => bubble(p, x + 8, box.y + 1, g)) }
          hits.push({ pid: a.pid, box, label: { x: x + 5, y: box.y - 1 }, name: ag.type, kind: 'agent', status })
        } })
      })
    }
  }
  items.sort((a, b) => a.depth - b.depth).forEach((i) => i.draw())
  overlays.forEach((f) => f())
  for (const f of scene.flights) {
    const t = Math.min(1, Math.max(0, (now - f.t0) / FLIGHT_MS))
    const a = at(f.from.gx, f.from.gy, 34), b = at(f.to.gx, f.to.gy, 34)
    const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * 12
    for (let k = 1; k <= 4; k++) {
      const tt = Math.max(0, t - k * 0.05)
      p.px(a[0] + (b[0] - a[0]) * tt, a[1] + (b[1] - a[1]) * tt - Math.sin(Math.PI * tt) * 12, '#ffffff')
    }
    plane(p, x - 4, y - 4, b[0] < a[0])
  }
  return hits
}
```

- [ ] **Step 4: Run to see it pass**

Run: `bun test web`
Expected: PASS (geometry, scene, sprites).

- [ ] **Step 5: Commit**

```bash
git add web/sprites.ts web/sprites.spec.ts
git commit -m "feat(openspace): pixel-art room, furniture, avatars and bubbles"
```

---

### Task 15: Page (`web/panel.ts`, `web/main.ts`, `web/index.html`, `web/style.css`)

No unit tests here (DOM glue); checked in the browser at Task 17.

**Files:**
- Create: `web/panel.ts`, `web/main.ts`, `web/index.html`, `web/style.css`

- [ ] **Step 1: Panel**

`web/panel.ts`:
```ts
// The floating detail panel. Text only through textContent.
import type { SessionView } from '../shared/wire'

const STATUS: Record<SessionView['status'], string> = { working: 'working', waiting_perm: 'waiting for permission', idle: 'idle', stale: 'no signal' }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

function time(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function renderPanel(root: HTMLElement, s: SessionView | null, onClose: () => void): void {
  root.replaceChildren()
  root.hidden = s === null
  if (!s) return
  const head = el('div', 'panel-head')
  head.append(el('h2', '', s.displayName))
  const close = el('button', 'close', 'x')
  close.setAttribute('aria-label', 'Close the panel')
  close.addEventListener('click', onClose)
  head.append(close)

  const body = el('div', 'panel-body')
  const dl = el('dl')
  for (const [k, v] of [['Folder', s.cwdName || '—'], ['Model', s.model || '—'], ['Status', s.tool && s.status === 'working' ? `${STATUS[s.status]} · ${s.tool}` : STATUS[s.status]], ['Cost', `$${s.cost.toFixed(2)}`]] as const) {
    dl.append(el('dt', '', k), el('dd', '', v))
  }
  body.append(dl)

  if (s.ctxWindow > 0) {
    const gauge = el('div', 'gauge')
    const pct = Math.min(100, Math.round((s.ctxTokens / s.ctxWindow) * 100))
    const top = el('div', 'gauge-top')
    top.append(el('span', '', 'Context'), el('span', '', `${Math.round(s.ctxTokens / 1000)}k / ${Math.round(s.ctxWindow / 1000)}k`))
    const bar = el('div', 'gauge-bar')
    const fill = el('div', 'gauge-fill')
    fill.style.width = `${pct}%`
    bar.append(fill)
    gauge.append(top, bar)
    body.append(gauge)
  }

  body.append(el('h3', '', `Subagents (${s.agents.length})`))
  for (const a of s.agents) {
    const row = el('div', 'agent')
    row.append(el('span', 'agent-type', a.type), el('span', 'agent-desc', a.desc), el('span', 'agent-tool', a.tool ?? ''))
    body.append(row)
  }

  body.append(el('h3', '', 'Recent events'))
  const ol = el('ol', 'recent')
  for (const r of s.recent) {
    const li = el('li')
    li.append(el('span', 'at', time(r.at)), el('span', '', r.text))
    ol.append(li)
  }
  body.append(ol, el('p', 'note', 'Read only: this page drives no session.'))
  root.append(head, body)
}
```

- [ ] **Step 2: Main**

`web/main.ts`:
```ts
// Page glue: state from the daemon, the render loop, labels, selection and the HUD.
import type { Patch, SessionView } from '../shared/wire'
import { fitScale } from './iso'
import { CANVAS_H, CANVAS_W, DOOR_POS, seatSpots, type GridPt } from './layout'
import { renderPanel } from './panel'
import { Scene } from './scene'
import { drawFrame, drawRoom, Painter, type Hit } from './sprites'

const sessions = new Map<number, SessionView>()
const scene = new Scene()
let selected: number | null = null
let scale = 3
let hits: Hit[] = []

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const stage = $<HTMLDivElement>('stage')
const wrap = $<HTMLDivElement>('room-wrap')
const canvas = $<HTMLCanvasElement>('room')
const labels = $<HTMLDivElement>('labels')
const panel = $<HTMLElement>('panel')
canvas.width = CANVAS_W
canvas.height = CANVAS_H
const ctx = canvas.getContext('2d')!
const painter = new Painter(CANVAS_W, CANVAS_H)
drawRoom(painter)
const background = painter.data.slice()

function resize(): void {
  scale = fitScale(stage.clientWidth, stage.clientHeight, CANVAS_W, CANVAS_H)
  wrap.style.width = `${CANVAS_W * scale}px`
  wrap.style.height = `${CANVAS_H * scale}px`
}
addEventListener('resize', resize)
resize()

function posOf(pid: number): GridPt {
  const a = scene.actors.get(pid)
  if (a) return a.pos
  const s = sessions.get(pid)
  return s && s.seat !== null ? seatSpots(s.seat).stand : DOOR_POS
}

function select(pid: number | null): void {
  selected = pid
  renderPanel(panel, pid === null ? null : sessions.get(pid) ?? null, () => select(null))
}

function hud(connected: boolean): void {
  const all = [...sessions.values()]
  $('c-sessions').textContent = `${all.length} session${all.length === 1 ? '' : 's'}`
  const agents = all.reduce((n, s) => n + s.agents.length, 0)
  $('c-agents').textContent = `${agents} subagent${agents === 1 ? '' : 's'}`
  const perms = all.filter((s) => s.status === 'waiting_perm').length
  const pe = $('c-perms')
  pe.hidden = perms === 0
  pe.textContent = `${perms} waiting for permission`
  const corridor = all.filter((s) => s.seat === null).map((s) => s.displayName)
  const ce = $('corridor')
  ce.hidden = corridor.length === 0
  ce.textContent = `corridor: ${corridor.join(', ')}`
  $('daemon').classList.toggle('down', !connected)
  $('daemon-text').textContent = connected ? `daemon ${location.host}` : 'daemon unreachable, retrying'
}

function apply(p: Patch): void {
  if (p.kind === 'session') sessions.set(p.session.pid, p.session)
  else if (p.kind === 'removed') {
    sessions.delete(p.pid)
    if (selected === p.pid) select(null)
  } else scene.addFlight(posOf(p.flight.from), p.flight.to === null ? DOOR_POS : posOf(p.flight.to), performance.now())
  scene.sync(sessions.values())
  if (selected !== null) select(selected)
}

async function load(): Promise<void> {
  const r = await fetch('/state')
  if (!r.ok) return
  const j = (await r.json()) as { sessions: SessionView[] }
  sessions.clear()
  for (const s of j.sessions) sessions.set(s.pid, s)
  scene.sync(sessions.values(), scene.actors.size === 0)
  if (selected !== null && !sessions.has(selected)) select(null)
}

function connect(): void {
  const es = new EventSource('/events')
  es.addEventListener('open', () => {
    void load().then(() => hud(true))
  })
  es.addEventListener('patch', (ev) => {
    apply(JSON.parse((ev as MessageEvent).data) as Patch)
    hud(true)
  })
  es.addEventListener('error', () => hud(false))
}

const tags = new Map<string, HTMLSpanElement>()
function renderLabels(): void {
  const live = new Set<string>()
  for (const h of hits) {
    const key = `${h.kind}:${h.pid}:${h.name}`
    live.add(key)
    let t = tags.get(key)
    if (!t) {
      t = document.createElement('span')
      tags.set(key, t)
      labels.append(t)
    }
    t.textContent = h.name
    t.className = `tag ${h.kind}${h.kind === 'session' && h.pid === selected ? ' picked' : ''}${h.status === 'stale' ? ' stale' : ''}`
    t.style.left = `${h.label.x * scale}px`
    t.style.top = `${h.label.y * scale}px`
  }
  for (const [k, t] of tags) if (!live.has(k)) { t.remove(); tags.delete(k) }
}

canvas.addEventListener('click', (ev) => {
  const x = ev.offsetX / scale
  const y = ev.offsetY / scale
  const hit = [...hits].reverse().find((h) => x >= h.box.x && x < h.box.x + h.box.w && y >= h.box.y && y < h.box.y + h.box.h)
  select(hit ? hit.pid : null)
})
addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && selected !== null) select(null)
})

let last = performance.now()
setInterval(() => {
  const now = performance.now()
  scene.step(now - last)
  scene.prune(now)
  last = now
  painter.data.set(background)
  hits = drawFrame(painter, scene, sessions, now)
  ctx.putImageData(new ImageData(painter.data, CANVAS_W, CANVAS_H), 0, 0)
  renderLabels()
}, 100)

hud(false)
connect()
```

- [ ] **Step 3: Shell and styles**

`web/index.html`:
```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>openspace</title>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<div id="stage">
  <div id="room-wrap">
    <canvas id="room" aria-label="Isometric office of the Claude Code sessions on this machine"></canvas>
    <div id="labels" aria-hidden="true"></div>
  </div>
</div>
<header id="hud">
  <div class="brand">
    <svg width="24" height="24" viewBox="0 0 14 14" aria-hidden="true" shape-rendering="crispEdges"><path d="M7 1 13 4 13 10 7 13 1 10 1 4Z" fill="#f4c430" stroke="#07080d"/><path d="M7 1 7 7 13 4M7 7 1 4M7 7 7 13" fill="none" stroke="#07080d"/></svg>
    <h1>openspace</h1>
  </div>
  <span class="chip" id="c-sessions">0 sessions</span>
  <span class="chip" id="c-agents">0 subagents</span>
  <span class="chip alert" id="c-perms" hidden></span>
  <span class="chip" id="corridor" hidden></span>
  <span class="chip" id="daemon"><i class="dot"></i><span id="daemon-text">connecting</span></span>
</header>
<aside id="panel" aria-label="Session detail" hidden></aside>
<script type="module" src="/main.js"></script>
</body>
</html>
```

`web/style.css`:
```css
body { margin: 0; background: #0f121b; color: #e9e6f2; font-family: system-ui, sans-serif; overflow: hidden; }
#stage { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; }
#room-wrap { position: relative; flex-shrink: 0; }
#room { width: 100%; height: 100%; display: block; image-rendering: pixelated; image-rendering: crisp-edges; cursor: pointer; }
#labels { position: absolute; inset: 0; pointer-events: none; }
.tag { position: absolute; transform: translate(-100%, -100%); white-space: nowrap; font: 600 14px ui-monospace, monospace; line-height: 1; padding: 4px 7px; border: 2px solid #07080d; border-radius: 4px; background: rgba(28, 26, 36, 0.88); color: #fff; }
.tag.agent { font-size: 11px; padding: 3px 6px; background: rgba(255, 255, 255, 0.92); color: #1c1a24; }
.tag.picked { background: #f4c430; color: #1c1a24; }
.tag.stale { opacity: 0.55; }
#hud { position: fixed; top: 16px; left: 16px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; max-width: calc(100% - 420px); }
.brand { display: flex; align-items: center; gap: 10px; padding: 6px 12px; background: #181c2a; border: 3px solid #07080d; border-radius: 6px; }
.brand h1 { margin: 0; font: 700 20px ui-monospace, monospace; color: #fff; }
.chip { font: 14px ui-monospace, monospace; padding: 6px 10px; border-radius: 6px; background: #262c40; border: 3px solid #07080d; }
.chip.alert { background: #ff9a1f; color: #1c1a24; font-weight: 700; }
#panel { position: fixed; top: 16px; right: 16px; width: 340px; max-width: calc(100% - 32px); max-height: calc(100% - 100px); overflow: auto; border: 3px solid #07080d; border-radius: 8px; background: #f4efe3; color: #1c1a24; box-shadow: 0 6px 0 rgba(7, 8, 13, 0.6); }
.panel-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px 6px 14px; background: #2e3a55; color: #fff; border-bottom: 3px solid #07080d; }
.panel-head h2 { margin: 0; font: 600 18px ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; }
.close { min-width: 44px; height: 32px; border-radius: 4px; border: 2px solid #07080d; background: #e64c3c; color: #fff; font: 16px ui-monospace, monospace; cursor: pointer; }
.panel-body { padding: 14px; display: flex; flex-direction: column; gap: 12px; }
.panel-body dl { margin: 0; display: grid; grid-template-columns: 80px minmax(0, 1fr); gap: 6px 10px; font-size: 13px; }
.panel-body dt { color: #5d5970; }
.panel-body dd { margin: 0; font-weight: 500; overflow-wrap: anywhere; }
.panel-body h3 { margin: 0; font: 600 15px ui-monospace, monospace; }
.gauge-top { display: flex; justify-content: space-between; font-size: 12px; color: #5d5970; margin-bottom: 6px; }
.gauge-bar { height: 14px; border: 2px solid #07080d; background: #fff; border-radius: 3px; overflow: hidden; }
.gauge-fill { height: 100%; background: #3cb371; }
.agent { display: flex; gap: 10px; align-items: center; padding: 8px 10px; background: #fff; border: 2px solid #07080d; border-radius: 4px; font-size: 13px; }
.agent-type { font: 13px ui-monospace, monospace; padding: 2px 6px; background: #1c1a24; color: #fff; border-radius: 3px; }
.agent-desc { flex-grow: 1; min-width: 0; overflow-wrap: anywhere; }
.agent-tool { font-size: 12px; color: #5d5970; }
.recent { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-variant-numeric: tabular-nums; }
.recent li { display: flex; gap: 10px; }
.recent .at { color: #5d5970; }
.note { margin: 0; font-size: 12px; color: #5d5970; }
#daemon { display: flex; align-items: center; gap: 8px; color: #b9b6c8; background: #181c2a; }
.dot { width: 10px; height: 10px; border: 2px solid #07080d; background: #48d17a; display: inline-block; }
#daemon.down .dot { background: #e64c3c; }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
```

- [ ] **Step 4: Type-check the page build**

Run: `bun build web/main.ts --outdir dist --target browser && cp web/index.html web/style.css dist/ && ls dist`
Expected: `index.html  main.js  style.css`, no build error.

- [ ] **Step 5: Commit**

```bash
git add web/panel.ts web/main.ts web/index.html web/style.css
git commit -m "feat(openspace): full-page room with floating detail panel"
```

---

### Task 16: Installer and README

**Files:**
- Create: `install.sh`
- Modify: `README.md` (replace the stub)

- [ ] **Step 1: Installer**

`install.sh`:
```bash
#!/usr/bin/env bash
# Installs the openspace daemon for this user: ~/.local/share/openspace, ~/.local/bin/openspaced and a
# systemd --user unit, then starts it. Run it again after a mod update or a bun upgrade.
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/openspace"
BIN="$HOME/.local/bin/openspaced"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"

BUN="$(mise which bun 2>/dev/null || command -v bun || true)"
if [ -z "$BUN" ] || [ ! -x "$BUN" ]; then
  echo "openspace: bun not found. Install bun, or run this from a folder where mise provides it." >&2
  exit 1
fi
BUN="$(readlink -f "$BUN")"
case "$BUN" in
  */shims/*) echo "openspace: $BUN is a shim; run from a folder where 'mise which bun' answers." >&2; exit 1 ;;
esac

rm -rf "$DEST.new"
mkdir -p "$DEST.new"
cp -r "$SRC/daemon" "$SRC/shared" "$DEST.new/"
find "$DEST.new" -name '*.spec.ts' -delete
"$BUN" build "$SRC/web/main.ts" --outdir "$DEST.new/dist" --target browser --minify
cp "$SRC/web/index.html" "$SRC/web/style.css" "$DEST.new/dist/"
rm -rf "$DEST"
mv "$DEST.new" "$DEST"

mkdir -p "$(dirname "$BIN")" "$UNIT_DIR"
cat > "$BIN" <<EOF
#!/usr/bin/env bash
exec "$BUN" "$DEST/daemon/main.ts" "\$@"
EOF
chmod 755 "$BIN"

cat > "$UNIT_DIR/openspaced.service" <<EOF
[Unit]
Description=openspace: live view of local Claude Code sessions

[Service]
ExecStart=$BUN $DEST/daemon/main.ts
Restart=on-failure
NoNewPrivileges=yes
PrivateTmp=yes

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable openspaced.service
systemctl --user restart openspaced.service
echo "openspace installed. Open this link once in your browser:"
"$BIN" pair
```

```bash
chmod +x install.sh
```

- [ ] **Step 2: README**

Load the `toolbox:writing-voice` skill first (README for others). Content, in English, sections in this order: what it is (one paragraph + a screenshot placeholder line `![openspace](docs/screenshot.png)` only once a real screenshot exists, otherwise no image); install (`/plugin install openspace@hokanosekai-mods`, then `bash ~/.claude/plugins/cache/hokanosekai-<version>/install.sh` and open the printed link); what leaves the session (folder name, model, tool names, subagent types and redacted 80-char descriptions, SendMessage target names; never prompts, tool input or output, file contents); security (127.0.0.1 only, token file 0600, pairing cookie HttpOnly SameSite=Strict, Host check, no CORS, CSP); `/openspace`; uninstall (`systemctl --user disable --now openspaced`, remove `~/.local/share/openspace`, `~/.local/bin/openspaced`, the unit and `~/.claude/openspace`); limits (local only, 12 desks then a corridor list, read only).

- [ ] **Step 3: Shellcheck and commit**

Run: `shellcheck install.sh`
Expected: no warning (install shellcheck with the system package manager if missing).

```bash
git add install.sh README.md
git commit -m "feat(openspace): installer and README"
```

---

### Task 17: End-to-end check

- [ ] **Step 1: All tests**

Run: `bun test daemon shared web && claude plugin test . && claude plugin validate . && claude plugin validate .`
Expected: everything passes.

- [ ] **Step 2: Install from the working tree**

Run: `bash install.sh`
Expected: `systemctl --user status openspaced` active; a pairing link printed.

- [ ] **Step 3: Load the mod in two sessions**

```bash
claude --plugin-dir ~/ghq/github.com/hokanosekai/openspace
```
In two terminals, two different folders. Open the pairing link in the browser.

Check, with a screenshot of each (save under the scratchpad, show them to the user):
1. Both sessions walk in from the door and sit at desks 0 and 1, labels above heads.
2. Ask one session to run a long Bash: white bubble with the terminal glyph.
3. In default permission mode, a Bash that asks: hand raised, orange `!`, HUD chip `1 waiting for permission`; approve, it goes back to working.
4. Ask for an Explore subagent: a mini character with a magnifier next to the desk, its label `Explore`.
5. Click an avatar: yellow label, panel top right; Escape closes it.
6. `/openspace` in a session: `daemon: running`, `token: read`, no token shown.
7. Quit one session: it walks to the door and disappears within 5 s.
8. `systemctl --user stop openspaced`: the daemon chip (top left) says `daemon unreachable, retrying`; start it again: sessions come back within 15 s (heartbeat).

- [ ] **Step 4: Fix what fails, then bump nothing (0.1.0 is the first version) and stop**

Do not push. Report to the user: the screenshots, the test output, and ask whether to push to the public repo.

---

## Self-review notes

- Spec coverage: identity by pid, epoch/seq, hb merge, perm lifecycle, clear vs exit, seats and corridor, displayName frozen, SendMessage flights, liveness by pid and stale, late sweep, token, pairing cookie, Host/Origin/Content-Type/size guards, CSP, redaction, /openspace without token, full-page stage at integer zoom, floating panel, BFS walks, install via script: each has a task above.
- Deliberate deviations from the spec text, to fix there if kept: UI copy in English (public mod, like remind); `hooks/map.ts` is named `hooks/tracker.ts`; no `systemd/` folder, the unit is generated by `install.sh`; no web font (system monospace), so `font-src 'self'` stays unused.
- Gates from the spike: Task 0 Step 5.

## Adjustments from the spike (2026-12-20, `docs/spikes/openspace.md`)

- A refused call never reaches `tool.call` after `next`: no `callEnd`. Tracker keeps the `agentId` of each pending ask and each call. Main `turnEnd` emits `perm settled {denied: true}` for the main thread's pending asks and drops its open calls (emitting `tool end`); `agentEnd` does the same for that agent. Subagent asks and calls survive the main turn end (a background subagent can outlive it). `turnEnd` and `agentEnd` return `Body[]`.
- Daemon: `turn end` no longer clears `pendingPerms`; `perm settled` events and the heartbeat do.
- `tool.check` carries `agentId` for subagent calls: `check(id, tool, decision, agentId?)`.
- Subagent display type: `e.subagentType ?? e.name ?? 'agent'`.
- Session id: `$.session.id()`, fallback `hookEnv().CLAUDE_CODE_SESSION_ID`.
- `/clear` gives `session.end` reason `clear` and no new `session.start`: the mod keeps its context and timers (already the plan); `/exit` gives `prompt_input_exit`, treated as leaving.
