# openspace v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each session a stable pseudo (and its title when the engine lets the mod read it), show what each subagent is doing, send actors to the bookshelf, the windows, a whiteboard or the coffee machine by tool and idle time, group desks in four islands by git repo with a rug, and animate the avatars.

**Architecture:** Same three parts as v1 (spec `docs/specs/2026-12-20-openspace-v2-design.md`, builds on `2026-12-20-openspace-mod-design.md` and the code of branch `feat/openspace`). The mod adds two things to the wire (`repo` once at start, a subagent `task` text on change, optionally a session `title`). The daemon seats a session by repo island, tracks `idleSince`, stores the new strings, and exposes them on the views. The page does the rest by itself: pseudo from the session id, hysteresis of moves, spot allocation, coffee after 10 min, procedural frames. No new endpoint, no new dependency.

**Tech Stack:** TypeScript, Claude Code mod API (`claude-code` types, `claude-code/testing`), Bun (daemon, `bun test`, `bun build`), Canvas 2D.

**Test commands** (all from the public repo root `~/ghq/github.com/hokanosekai/openspace`, branch `feat/openspace`):
- Bun tests: `bun test daemon shared web`
- Mod tests: `claude plugin test .`
- Validation: `claude plugin validate .`
- Types of the mod side (hooks, tests, shared/wire): `bunx tsc --noEmit -p .` (no output means clean; it does not cover `web/` and `daemon/`, `bun test` and `bun build` do)
- Page compiles: `bun build web/main.ts --outdir <any scratch dir> --target browser`

---

## Where things live

- Code: public repo `~/ghq/github.com/hokanosekai/openspace`, folder ``, branch `feat/openspace`. **Every push there is public: commit locally, never push unless the user says so.**
- Spike notes: private repo `~/ghq/github.com/hokanosekai/claude-code-mods`, `docs/spikes/openspace.md` (append a section).
- Commits: Conventional Commits, scope `openspace`, no ticket id, no trailer or attribution line of any kind.
- State of the branch when this plan was written: `register.ts` and `tracker.ts` no longer have the classic `PermissionRequest` and `Notification` hooks (commit `0e56cd2`, managed plugins skip them). Plan against what is on the branch, and do not bring those two hooks back.

## v1 invariants that every task keeps

1. **Observe only.** Every hook ends with `return next(e)` (or returns what `next` returned) and wraps its own work in `try/catch` or `guard`. The mod never answers, delays or alters an event. A hook that turns out to be skipped by the engine is not registered, since each skip prints an engine notice.
2. **Redaction.** Every string that leaves the mod goes through `redact(s, max)` in `hooks/redact.ts`. New strings: `repo` (60), subagent `task` (80), `title` (80). The daemon also cuts every string in `parseEvent`.
3. **Caps.** Strings are cut by code point. Agents stay capped at 50 per session, pending asks at 50, the outbox at 500 events. A new body kind adds at most one event per agent per change (task) or per change (title), once at start (repo).
4. **No message text.** No prompt, no tool input, no tool output, no file content leaves a session. The subagent progress label is the one model-written text that now goes out, because the spec asks for it: it is redacted, flattened to one line and cut to 80 code points, and it goes to `127.0.0.1` only. The prompt of `UserPromptSubmit` is never read.
5. **Page text is `textContent`.** Pseudo, title, repo, task are never put in `innerHTML`.

## File structure (changes only)

```

  shared/hash.ts            NEW  fnv1a (page and daemon-free helpers)
  shared/pseudo.ts          NEW  word lists, pseudoOf, Pseudos (stable names, #2 rule)
  shared/tools.ts           NEW  ToolKind, toolKind
  shared/wire.ts            SEATS 16, islands, repo, agent task, views (sid, repo, idleSince, task)
  daemon/reduce.ts          seat by repo island, idleSince, agent task
  hooks/repo.ts             NEW  repoName: nearest ancestor with .git
  hooks/tracker.ts          repo, agent task, (title)
  hooks/register.ts         repo at boot, (title hooks)
  web/layout.ts             4 islands, RW 16, rugs helpers
  web/spots.ts              NEW  read / web / plan / coffee spots
  web/moves.ts              NEW  Hysteresis
  web/scene.ts              tick, helpers (subagents as walkers), spots, coffee
  web/anim.ts               NEW  pose and frame timing, pure
  web/text.ts               NEW  clip
  web/fixtures.ts           NEW  SessionView fixture for specs
  web/sprites.ts            islands, rugs, whiteboard, coffee move, animations
  web/panel.ts, web/main.ts, web/style.css   pseudo, task, panel rows
  tests/repo.test.ts        NEW
  README.md, .claude-plugin/plugin.json   data list, debug parameter, version
```

---

### Task 0: Spike, does `session_title` reach the mod? (gates Task 14)

Done by someone with a terminal (an agent can drive tmux). About 15 minutes. It decides whether Task 14 runs at all. It touches nothing in the repo.

What the types say (`.claude-plugin/types/claude-code/index.d.ts`): `session_title?: string` exists on `SessionStartHookInput` (line 18307) and on `UserPromptSubmitHookInput` (line 23570), both classic hook inputs, so the mod would read them from `classic.SessionStart` and `classic.UserPromptSubmit`. `sessionTitle` at lines 1930, 1997 and 1999 is the hook's *output* (a way to set the title), not a getter. There is no `$.session.*` call that returns the title. So these two hooks are the only possible source, and on this machine managed plugins already skip user-tier classic hooks (`PermissionRequest`, `Notification` were skipped, commit `0e56cd2`).

**Rule for the whole spike: never approve a permission or trust prompt.** The prompts used below need no tool, so none should appear. If any dialog shows (trust, permission, anything with "Do you want"), send `Escape` only, write down what it was, and stop.

**Files (all throwaway):**
- Create: `/tmp/openspace-spike-v2/.claude-plugin/plugin.json`
- Create: `/tmp/openspace-spike-v2/hooks/hooks.json`
- Create: `/tmp/openspace-spike-v2/hooks/register.ts`
- Modify (append a section): `~/ghq/github.com/hokanosekai/claude-code-mods/docs/spikes/openspace.md`

- [ ] **Step 1: Write the spike mod, two observe-only classic hooks**

`/tmp/openspace-spike-v2/.claude-plugin/plugin.json`:
```json
{ "name": "openspace-spike-v2", "version": "0.0.0", "description": "throwaway probe for session_title" }
```

`/tmp/openspace-spike-v2/hooks/hooks.json`:
```json
{ "modules": ["./register.ts"] }
```

`/tmp/openspace-spike-v2/hooks/register.ts` (it logs the title and the key names, never the prompt):
```ts
import type { Register } from 'claude-code'

async function log($: any, tag: string, data: unknown): Promise<void> {
  try {
    await $.http.fetch('http://127.0.0.1:7499/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tag, at: await $.clock.now(), data }), timeoutMs: 2000 })
  } catch {
    // the probe must not disturb the session
  }
}

export const register: Register = (on) => {
  on('classic.SessionStart', (async ($: any, e: any, next: any) => {
    await log($, 'SessionStart', { keys: Object.keys(e), source: e.source, title: e.session_title ?? null })
    return next(e)
  }) as any)
  on('classic.UserPromptSubmit', (async ($: any, e: any, next: any) => {
    await log($, 'UserPromptSubmit', { keys: Object.keys(e).filter((k) => k !== 'prompt'), title: e.session_title ?? null })
    return next(e)
  }) as any)
}
```

- [ ] **Step 2: Start the echo server and check the scratch folder is already trusted**

```bash
mkdir -p /tmp/openspace-spike-v2/out /tmp/openspace-spike-v2-work
bun -e 'Bun.serve({ hostname: "127.0.0.1", port: 7499, async fetch(r) { console.log(await r.text()); return new Response(null, { status: 204 }) } })' > /tmp/openspace-spike-v2/out/echo.log 2>&1 &
jq -r '.projects["/tmp/openspace-spike-v2-work"].hasTrustDialogAccepted // false' ~/.claude.json
```
If the last command prints `false`, stop and ask the user to run `claude` once in `/tmp/openspace-spike-v2-work` and accept the trust dialog themselves (or to name another folder they already trust, then use it everywhere below). Do not answer the dialog.

- [ ] **Step 3: Run a named session in tmux, ask for nothing that needs a tool**

```bash
tmux new-session -d -s os-spike2 -x 200 -y 50 -c /tmp/openspace-spike-v2-work 'claude --plugin-dir /tmp/openspace-spike-v2 --permission-mode default --name spike-title-1'
sleep 10
tmux capture-pane -t os-spike2 -p -S -100 > /tmp/openspace-spike-v2/out/pane-0.txt
tmux send-keys -t os-spike2 'reply with the single word ok' Enter
sleep 20
tmux capture-pane -t os-spike2 -p -S -100 > /tmp/openspace-spike-v2/out/pane-1.txt
tmux send-keys -t os-spike2 '/rename spike-title-2' Enter
sleep 3
tmux send-keys -t os-spike2 'reply with the single word fine' Enter
sleep 20
tmux capture-pane -t os-spike2 -p -S -200 > /tmp/openspace-spike-v2/out/pane-2.txt
tmux send-keys -t os-spike2 '/exit' Enter
sleep 3
tmux kill-session -t os-spike2 2>/dev/null
```
If `pane-0.txt` shows a trust or permission dialog, apply the rule above and stop. If `--name` is refused, drop it and rely on the auto title and `/rename`.

- [ ] **Step 4: Read the result**

```bash
cat /tmp/openspace-spike-v2/out/echo.log
grep -i -n 'skipped' /tmp/openspace-spike-v2/out/pane-*.txt
```
Record for each of `SessionStart` and `UserPromptSubmit`: did a log line arrive (the echo log), what `title` it held (`spike-title-1` at start, an auto title or `spike-title-2` on the later prompts), and whether a "hook was skipped" notice appears in the panes naming either hook. Also run the types check once: `grep -n -i 'session.\{0,12\}title' .claude-plugin/types/claude-code/index.d.ts` and confirm it still shows no getter (only the lines listed above).

- [ ] **Step 5: Apply the decision rule, write the notes, clean up**

| Observation | Decision |
|---|---|
| Both hooks logged, no "skipped" notice for them, at least one log line has a non-null `title` | **KEEP**: run Task 14 as written |
| One hook logged with a title, the other skipped or silent | **KEEP, one event**: in Task 14 register only the event that delivered (delete the other name from the `for` list) |
| A "skipped" notice names them, or no log line arrived | **DROP**: skip Task 14; the panel keeps showing the folder, then the pseudo |
| Both hooks run but every `title` is null | **DROP**, same as above |

Append to `~/ghq/github.com/hokanosekai/claude-code-mods/docs/spikes/openspace.md` a section `## v2: session_title` with Finding / Evidence (the echo lines, the grep of the panes) / Consequence (KEEP or DROP, which Task 14 variant). Then:

```bash
pkill -f 'port: 7499' || true
rm -rf /tmp/openspace-spike-v2 /tmp/openspace-spike-v2-work
cd ~/ghq/github.com/hokanosekai/claude-code-mods
git add docs/spikes/openspace.md
git commit -m "docs(openspace): session_title spike"
```

---

## Batch A: wire and daemon

### Task 1: Shared helpers (`shared/hash.ts`, `shared/pseudo.ts`, `shared/tools.ts`)

Pure code used by the page (and tests). No I/O.

**Files:**
- Create: `shared/hash.ts`
- Create: `shared/pseudo.ts`
- Create: `shared/tools.ts`
- Create: `shared/pseudo.spec.ts`
- Create: `shared/tools.spec.ts`

- [ ] **Step 1: Write the failing tests**

`shared/pseudo.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { fnv1a } from './hash'
import { ADJ, NOUN, Pseudos, pseudoOf } from './pseudo'

describe('fnv1a', () => {
  test('matches the reference vectors', () => {
    expect(fnv1a('')).toBe(2166136261)
    expect(fnv1a('a')).toBe(3826002220)
  })
})

describe('pseudoOf', () => {
  test('two lists of 40 distinct words, none shared', () => {
    expect(ADJ.length).toBe(40)
    expect(NOUN.length).toBe(40)
    expect(new Set(ADJ).size).toBe(40)
    expect(new Set(NOUN).size).toBe(40)
    expect(ADJ.filter((w) => NOUN.includes(w))).toEqual([])
  })
  test('same id, same pseudo, shaped adjective then noun', () => {
    const a = pseudoOf('3f2c9d1e-0000-4000-8000-000000000001')
    expect(pseudoOf('3f2c9d1e-0000-4000-8000-000000000001')).toBe(a)
    const [adj, noun, ...rest] = a.split(' ')
    expect(rest).toEqual([])
    expect(ADJ).toContain(adj as string)
    expect(NOUN).toContain(noun as string)
  })
  test('ids spread over the lists', () => {
    const seen = new Set(Array.from({ length: 400 }, (_, i) => pseudoOf(`sid-${i}`)))
    expect(seen.size).toBeGreaterThan(200)
  })
})

describe('Pseudos', () => {
  const s = (pid: number, sid: string, arrivedAt: number) => ({ pid, sid, arrivedAt })
  test('a session keeps its pseudo across calls', () => {
    const book = new Pseudos()
    const first = book.assign([s(1, 'x1', 10)]).get(1)
    expect(book.assign([s(1, 'x1', 10)]).get(1)).toBe(first as string)
    expect(first).toBe(pseudoOf('x1'))
  })
  test('two live sessions with the same pseudo: the older keeps it, the other gets #2', () => {
    const book = new Pseudos()
    const names = book.assign([s(2, 'same', 20), s(1, 'same', 10)])
    expect(names.get(1)).toBe(pseudoOf('same'))
    expect(names.get(2)).toBe(`${pseudoOf('same')} #2`)
  })
  test('the #2 stays when the older one leaves, and a third becomes #3', () => {
    const book = new Pseudos()
    book.assign([s(1, 'same', 10), s(2, 'same', 20)])
    expect(book.assign([s(2, 'same', 20)]).get(2)).toBe(`${pseudoOf('same')} #2`)
    expect(book.assign([s(2, 'same', 20), s(3, 'same', 30)]).get(3)).toBe(pseudoOf('same'))
    expect(book.assign([s(2, 'same', 20), s(3, 'same', 30), s(4, 'same', 40)]).get(4)).toBe(`${pseudoOf('same')} #3`)
  })
  test('a name is free again once its holder is gone', () => {
    const book = new Pseudos()
    book.assign([s(1, 'same', 10)])
    book.assign([])
    expect(book.assign([s(5, 'same', 50)]).get(5)).toBe(pseudoOf('same'))
  })
  test('an empty session id falls back to the pid, and a new id renames', () => {
    const book = new Pseudos()
    expect(book.assign([s(7, '', 1)]).get(7)).toBe(pseudoOf('7'))
    expect(book.assign([s(7, 'real-id', 1)]).get(7)).toBe(pseudoOf('real-id'))
  })
})
```

`shared/tools.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { toolKind } from './tools'

describe('toolKind', () => {
  test('read tools', () => {
    for (const t of ['Read', 'Grep', 'Glob', 'LS', 'NotebookRead']) expect(toolKind(t)).toBe('read')
  })
  test('web tools, browser mcp included', () => {
    for (const t of ['WebFetch', 'WebSearch', 'mcp__claude-in-chrome__navigate', 'mcp__playwright__browser_click', 'mcp__x__Browser_open']) expect(toolKind(t)).toBe('web')
  })
  test('planning tools', () => {
    for (const t of ['EnterPlanMode', 'ExitPlanMode', 'TaskCreate', 'TaskUpdate', 'TodoWrite']) expect(toolKind(t)).toBe('plan')
  })
  test('everything else, and no tool, is desk work', () => {
    for (const t of ['Bash', 'Edit', 'Write', 'MultiEdit', 'SendMessage', 'Agent', 'mcp__bambu__bambu_status', 'browser_like_but_not_mcp']) expect(toolKind(t)).toBe('desk')
    expect(toolKind(undefined)).toBe('desk')
    expect(toolKind('')).toBe('desk')
  })
})
```

- [ ] **Step 2: Run them, expect failure**

Run: `bun test shared`
Expected: FAIL, `Cannot find module './hash'` (and `./tools`).

- [ ] **Step 3: Implement**

`shared/hash.ts`:
```ts
// FNV-1a over UTF-16 code units, 32 bits: the same number in every runtime, which a stable pseudo and a stable rug colour need.
export function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}
```

`shared/pseudo.ts`:
```ts
// A readable stable name for a session, derived from its id: "amber otter". Original word lists.
import { fnv1a } from './hash'

export const ADJ = [
  'amber', 'brisk', 'calm', 'dusty', 'eager', 'faint', 'gentle', 'hazy', 'icy', 'jolly',
  'keen', 'lazy', 'mellow', 'nimble', 'odd', 'plucky', 'quiet', 'rusty', 'sleepy', 'tidy',
  'upbeat', 'vivid', 'witty', 'zesty', 'bold', 'cosy', 'dizzy', 'fuzzy', 'giddy', 'humble',
  'ivory', 'jaunty', 'lucky', 'misty', 'noble', 'proud', 'rapid', 'sunny', 'tame', 'wild',
]
export const NOUN = [
  'otter', 'heron', 'lynx', 'panda', 'moth', 'newt', 'owl', 'pika', 'quail', 'robin',
  'seal', 'tern', 'vole', 'wren', 'yak', 'zebu', 'badger', 'crane', 'dingo', 'egret',
  'finch', 'gecko', 'hare', 'ibex', 'koala', 'lemur', 'mole', 'narwhal', 'ocelot', 'puffin',
  'raven', 'stoat', 'tapir', 'urchin', 'viper', 'walrus', 'xerus', 'bison', 'civet', 'drake',
]

export function pseudoOf(sid: string): string {
  return `${ADJ[fnv1a(`a:${sid}`) % ADJ.length]} ${NOUN[fnv1a(`n:${sid}`) % NOUN.length]}`
}

export type Named = { pid: number; sid: string; arrivedAt: number }

// Names are given once and kept while the session lives: the older of two equal pseudos keeps the plain one, the other gets "#2",
// and the "#2" does not turn plain when the older leaves (same rule as the v1 display name).
export class Pseudos {
  private kept = new Map<number, { key: string; name: string }>()

  assign(sessions: Iterable<Named>): Map<number, string> {
    const list = [...sessions].sort((a, b) => a.arrivedAt - b.arrivedAt || a.pid - b.pid)
    const live = new Set(list.map((s) => s.pid))
    for (const pid of [...this.kept.keys()]) if (!live.has(pid)) this.kept.delete(pid)
    for (const s of list) {
      const key = s.sid || String(s.pid)
      if (this.kept.get(s.pid)?.key === key) continue
      this.kept.delete(s.pid)
      const base = pseudoOf(key)
      const taken = new Set([...this.kept.values()].map((k) => k.name))
      let name = base
      for (let n = 2; taken.has(name); n++) name = `${base} #${n}`
      this.kept.set(s.pid, { key, name })
    }
    return new Map([...this.kept].map(([pid, k]) => [pid, k.name]))
  }
}
```

`shared/tools.ts`:
```ts
// Where a tool call sends the actor: shared by the page and its tests.
export type ToolKind = 'read' | 'web' | 'plan' | 'desk'

const READ = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead'])
const PLAN = new Set(['EnterPlanMode', 'ExitPlanMode', 'TaskCreate', 'TaskUpdate', 'TodoWrite'])

export function toolKind(tool: string | undefined): ToolKind {
  if (!tool) return 'desk'
  if (READ.has(tool)) return 'read'
  if (PLAN.has(tool)) return 'plan'
  if (tool === 'WebFetch' || tool === 'WebSearch' || tool.startsWith('mcp__claude-in-chrome__') || /^mcp__.*browser/i.test(tool)) return 'web'
  return 'desk'
}
```

- [ ] **Step 4: Run, expect pass**

Run: `bun test shared`
Expected: all pass, 0 fail.

- [ ] **Step 5: Commit**

```bash
git add shared
git commit -m "feat(openspace): shared hash, pseudo names and tool kinds"
```

---

### Task 2: Wire format (`shared/wire.ts`)

Adds `repo` (session, heartbeat), the `agent task` body, the agent `task` field in heartbeat snapshots, 16 seats in 4 islands, and the new view fields. `title` is not here: it lives in Task 14 so a DROP leaves no dead code.

**Files:**
- Modify: `shared/wire.ts`
- Modify: `shared/wire.spec.ts`

- [ ] **Step 1: Write the failing tests**

Append to `shared/wire.spec.ts` (add `islandOf, ISLANDS, ISLAND_SIZE, SEATS, TASK_MAX` to the existing import from `./wire`):
```ts
describe('v2 bodies', () => {
  test('a session event keeps its repo, cut to 60 code points', () => {
    expect(parseEvent({ ...base, kind: 'session', cwdName: 'app', repo: 'mono' })).toEqual({ ...base, kind: 'session', cwdName: 'app', repo: 'mono' })
    const e: any = parseEvent({ ...base, kind: 'session', cwdName: 'app', repo: 'r'.repeat(90) })
    expect(Array.from(e.repo).length).toBe(60)
  })
  test('an agent task needs an agent id and a text, cut to TASK_MAX', () => {
    expect(parseEvent({ ...base, kind: 'agent', phase: 'task', agentId: 'a1', text: 'reading the router' })).toEqual({ ...base, kind: 'agent', phase: 'task', agentId: 'a1', text: 'reading the router' })
    expect(parseEvent({ ...base, kind: 'agent', phase: 'task', agentId: 'a1' })).toBeNull()
    expect(parseEvent({ ...base, kind: 'agent', phase: 'task', text: 'x' })).toBeNull()
    const e: any = parseEvent({ ...base, kind: 'agent', phase: 'task', agentId: 'a1', text: 'y'.repeat(200) })
    expect(Array.from(e.text).length).toBe(TASK_MAX)
  })
  test('a heartbeat keeps the repo and the task of its agents', () => {
    const e: any = parseEvent({ ...base, kind: 'hb', agents: [{ agentId: 'a1', type: 'Explore', desc: 'find', task: 'reading' }], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'app', model: '', repo: 'mono' })
    expect(e.repo).toBe('mono')
    expect(e.agents).toEqual([{ agentId: 'a1', type: 'Explore', desc: 'find', task: 'reading' }])
  })
})

describe('seats and islands', () => {
  test('16 seats in 4 islands of 4', () => {
    expect(SEATS).toBe(16)
    expect(ISLANDS).toBe(4)
    expect(ISLAND_SIZE).toBe(4)
    expect([0, 3, 4, 7, 8, 15].map(islandOf)).toEqual([0, 0, 1, 1, 2, 3])
  })
})
```

- [ ] **Step 2: Run, expect failure**

Run: `bun test shared`
Expected: FAIL (`TASK_MAX` / `islandOf` not exported, the `agent task` event returns null).

- [ ] **Step 3: Implement**

In `shared/wire.ts`:

Replace the first lines (constants and the first types):
```ts
// Wire format between the mod and the daemon, and the views the daemon sends to the page.
export const MAX_STR = 120
export const TASK_MAX = 80
export const REPO_MAX = 60
export const SEATS = 16
export const ISLANDS = 4
export const ISLAND_SIZE = SEATS / ISLANDS
export const islandOf = (seat: number): number => Math.floor(seat / ISLAND_SIZE)

export type AgentSnap = { agentId: string; type: string; desc: string; tool?: string; task?: string }
```

In `Body`, change the `session`, `agent` and `hb` lines to:
```ts
  | { kind: 'session'; cwdName: string; repo?: string; model?: string; label?: string }
```
```ts
  | { kind: 'agent'; phase: 'end'; agentId: string; reason?: string }
  | { kind: 'agent'; phase: 'task'; agentId: string; text: string }
```
```ts
  | { kind: 'hb'; agents: AgentSnap[]; turnActive: boolean; pendingPerms: string[]; ctxTokens: number; ctxWindow: number; cost: number; cwdName: string; repo?: string; model: string; label?: string }
```

Replace the view types:
```ts
export type AgentView = { id: string; type: string; desc: string; tool?: string; task?: string; startedAt: number }
export type RecentEvent = { at: number; text: string }
export type SessionView = {
  pid: number; sid: string; displayName: string; cwdName: string; repo: string; model: string; status: Status; seat: number | null
  agents: AgentView[]; tool?: string; ctxTokens: number; ctxWindow: number; cost: number; arrivedAt: number
  idleSince: number | null // ms epoch of the last turn end (or arrival) while the session is idle, null otherwise
  recent: RecentEvent[]
}
```

In `agentsOf`, replace the returned object line:
```ts
    return [{ agentId, type: str(r.type) ?? 'agent', desc: str(r.desc) ?? '', ...opt('tool', str(r.tool)), ...opt('task', str(r.task, TASK_MAX)) } as AgentSnap]
```

In `bodyOf`: session case:
```ts
      return cwdName === undefined ? null : { kind: 'session', cwdName, ...opt('repo', str(o.repo, REPO_MAX)), ...opt('model', str(o.model)), ...opt('label', str(o.label)) }
```
agent case, replace the `end` line and add the `task` line before `return null`:
```ts
      if (o.phase === 'end') return { kind: 'agent', phase: 'end', agentId, ...opt('reason', str(o.reason)) }
      if (o.phase === 'task') {
        const text = str(o.text, TASK_MAX)
        return text === undefined ? null : { kind: 'agent', phase: 'task', agentId, text }
      }
      return null
```
hb case, the last property line:
```ts
        cwdName: str(o.cwdName) ?? '', ...opt('repo', str(o.repo, REPO_MAX)), model: str(o.model) ?? '', ...opt('label', str(o.label)),
```

- [ ] **Step 4: Run, expect pass; check types**

Run: `bun test shared && bunx tsc --noEmit -p .`
Expected: tests pass; tsc prints nothing. (If tsc reports `tracker.ts` errors about `SessionView`, there are none: the mod only imports `Body` and `AgentSnap`.)

- [ ] **Step 5: Commit**

```bash
git add shared/wire.ts shared/wire.spec.ts
git commit -m "feat(openspace): wire format for repo, agent task and 16 seats"
```

---

### Task 3: Daemon (`daemon/reduce.ts`)

Seat by repo island, `idleSince`, agent task, and the new view fields.

**Files:**
- Modify: `daemon/reduce.ts`
- Modify: `daemon/reduce.spec.ts`
- Modify: `daemon/server.spec.ts` (one added test)

**Design points (resolved here, the spec is silent):**
- A session is **placed** (given a seat or the corridor) by its first `session` or `hb` event, because only those carry the repo. A session first seen through another event kind (daemon restarted mid-session) has `seat: null` and no actor for at most one heartbeat, 15 s. `reseat` only considers placed sessions.
- `repo` falls back to the folder name when the mod sent none (older mod).
- `idleSince` is set at arrival and every time a session stops being busy (a turn ends with no ask pending, or the last ask settles). The view shows it only while the status is `idle`.

- [ ] **Step 1: Write the failing tests**

In `daemon/reduce.spec.ts`: add `view` to the import from `./reduce`. **Replace** the test `'the 13th session waits in the corridor and takes the first seat freed'` with the block below, and append the new `describe`s at the end of the file.

Replacement for the 13th-session test (keep it inside `describe('leaving, seats and messages', ...)`):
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

Appended:
```ts
describe('seats by repo island', () => {
  const join = (st: State, pid: number, repo: string) => feed(st, ev({ kind: 'session', cwdName: repo, repo }, { pid }))
  const seatOf = (st: State, pid: number) => st.sessions.get(pid)!.seat

  test('the first session takes island 0, another repo an empty island', () => {
    const st = emptyState()
    join(st, 1, 'a')
    join(st, 2, 'b')
    expect([seatOf(st, 1), seatOf(st, 2)]).toEqual([0, 4])
  })
  test('the same repo fills its island, then spills to the next empty island', () => {
    const st = emptyState()
    join(st, 1, 'a')
    join(st, 2, 'b')
    for (const pid of [3, 4, 5]) join(st, pid, 'a')
    expect([3, 4, 5].map((p) => seatOf(st, p))).toEqual([1, 2, 3])
    join(st, 6, 'a')
    expect(seatOf(st, 6)).toBe(8)
  })
  test('with no empty island left, any free seat, lowest first', () => {
    const st = emptyState()
    for (let p = 1; p <= 16; p++) join(st, p, `r${p}`)
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((p) => seatOf(st, p))).toEqual([0, 4, 8, 12, 1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15])
  })
  test('a session joins the island of its repo even when it is not the lowest one', () => {
    const st = emptyState()
    join(st, 1, 'a')
    join(st, 2, 'b')
    join(st, 3, 'c')
    join(st, 4, 'b')
    expect(seatOf(st, 4)).toBe(5)
  })
  test('the repo falls back to the folder name', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'infra' }))
    expect(one(st).repo).toBe('infra')
    expect(view(one(st)).repo).toBe('infra')
  })
  test('a session first seen through a turn event has no seat until a heartbeat names its repo', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'turn', phase: 'start' }))
    expect(one(st).seat).toBeNull()
    feed(st, ev({ kind: 'hb', agents: [], turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'infra', model: '', repo: 'mono' }))
    expect(one(st).seat).toBe(0)
    expect(one(st).repo).toBe('mono')
  })
  test('an unplaced session does not take a freed seat before it is placed', () => {
    const st = emptyState()
    for (let p = 1; p <= 16; p++) join(st, p, `r${p}`)
    feed(st, ev({ kind: 'turn', phase: 'start' }, { pid: 99 }))
    feed(st, ev({ kind: 'bye', reason: 'exit' }, { pid: 1 }))
    expect(one(st, 99).seat).toBeNull()
    feed(st, ev({ kind: 'hb', agents: [], turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'z', model: '', repo: 'z' }, { pid: 99 }))
    expect(one(st, 99).seat).toBe(0)
  })
  test('the view carries sid and repo', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'app', repo: 'mono' }))
    expect(view(one(st))).toMatchObject({ sid: 's1', repo: 'mono' })
  })
})

describe('idleSince', () => {
  test('arrival, then the end of the last turn, null while busy', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a' }), 1000)
    expect(view(one(st)).idleSince).toBe(1000)
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 2000)
    expect(view(one(st)).idleSince).toBeNull()
    reduce(st, ev({ kind: 'turn', phase: 'end' }), 5000)
    expect(view(one(st)).idleSince).toBe(5000)
  })
  test('a pending ask keeps the session busy until it settles', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a' }), 1000)
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 2000)
    reduce(st, ev({ kind: 'perm', phase: 'ask', id: 'p1', tool: 'Bash' }), 2500)
    reduce(st, ev({ kind: 'turn', phase: 'end' }), 3000)
    expect(view(one(st)).idleSince).toBeNull()
    reduce(st, ev({ kind: 'perm', phase: 'settled', id: 'p1', denied: true }), 4000)
    expect(view(one(st)).idleSince).toBe(4000)
  })
  test('a heartbeat that ends the turn, and /clear, also start the idle time', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a' }), 1000)
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 2000)
    reduce(st, ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '' }), 6000)
    expect(view(one(st)).idleSince).toBe(6000)
    reduce(st, ev({ kind: 'turn', phase: 'start' }), 7000)
    reduce(st, ev({ kind: 'bye', reason: 'clear' }), 8000)
    expect(view(one(st)).idleSince).toBe(8000)
  })
  test('a stale session shows no idle time', () => {
    const st = emptyState()
    reduce(st, ev({ kind: 'session', cwdName: 'a' }), 1000)
    one(st).stale = true
    expect(view(one(st)).idleSince).toBeNull()
  })
})

describe('agent task', () => {
  test('a task body sets the text on that agent only, an unknown agent is ignored', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'agent', phase: 'start', agentId: 'a1', type: 'Explore', desc: 'find walls' }), ev({ kind: 'agent', phase: 'task', agentId: 'a1', text: 'reading 3 files' }), ev({ kind: 'agent', phase: 'task', agentId: 'ghost', text: 'x' }))
    expect(view(one(st)).agents).toEqual([{ id: 'a1', type: 'Explore', desc: 'find walls', task: 'reading 3 files', startedAt: 1000 }])
  })
  test('a heartbeat takes the task it carries and keeps the one it omits', () => {
    const st = emptyState()
    const hb = (agents: object[]) => ev({ kind: 'hb', agents, turnActive: true, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '' } as any)
    feed(st, ev({ kind: 'agent', phase: 'start', agentId: 'a1', type: 'Explore', desc: 'd' }), ev({ kind: 'agent', phase: 'task', agentId: 'a1', text: 'first' }))
    feed(st, hb([{ agentId: 'a1', type: 'Explore', desc: 'd' }]))
    expect(one(st).agents.get('a1')!.task).toBe('first')
    feed(st, hb([{ agentId: 'a1', type: 'Explore', desc: 'd', task: 'second' }]))
    expect(one(st).agents.get('a1')!.task).toBe('second')
  })
  test('a task change adds nothing to the recent events', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'agent', phase: 'start', agentId: 'a1', type: 'x', desc: '' }))
    const before = one(st).recent.length
    feed(st, ev({ kind: 'agent', phase: 'task', agentId: 'a1', text: 'busy' }))
    expect(one(st).recent.length).toBe(before)
  })
})
```

In `daemon/server.spec.ts`, add inside `describe('ingest', ...)`:
```ts
  test('the new bodies land in the state: repo, agent task, idle time', async () => {
    await post([
      ev({ kind: 'session', cwdName: 'app', repo: 'mono' }),
      ev({ kind: 'agent', phase: 'start', agentId: 'a1', type: 'Explore', desc: 'find' }),
      ev({ kind: 'agent', phase: 'task', agentId: 'a1', text: 'reading the router' }),
    ])
    const j: any = await (await fetch(`${base}/state`, { headers: cookie })).json()
    expect(j.sessions[0]).toMatchObject({ repo: 'mono', sid: 's', seat: 0, agents: [{ id: 'a1', task: 'reading the router' }] })
    expect(typeof j.sessions[0].idleSince).toBe('number')
  })
```

- [ ] **Step 2: Run, expect failure**

Run: `bun test daemon`
Expected: FAIL (`repo` undefined, `idleSince` undefined, seats wrong, 17th test).

- [ ] **Step 3: Implement**

In `daemon/reduce.ts`:

Import line:
```ts
import { ISLAND_SIZE, ISLANDS, SEATS, islandOf, type AgentView, type Flight, type Patch, type RecentEvent, type SessionView, type Status, type WireEvent } from '../shared/wire'
```

`Session` type, add three fields:
```ts
export type Session = {
  pid: number; sid: string; epoch: number; lastSeq: number
  label: string; cwdName: string; repo: string; displayName: string; named: boolean
  model: string; seat: number | null; placed: boolean; arrivedAt: number; idleSince: number
  agents: Map<string, AgentView>; tools: Map<string, string>; tool?: string
  ctxTokens: number; ctxWindow: number; cost: number
  pendingPerms: Set<string>; turnActive: boolean
  stale: boolean; staleSince: number | null; lastSeen: number
  recent: RecentEvent[]
}
```

Replace `view`:
```ts
export function view(s: Session): SessionView {
  const status = statusOf(s)
  return {
    pid: s.pid, sid: s.sid, displayName: s.displayName, cwdName: s.cwdName, repo: s.repo, model: s.model, status, seat: s.seat,
    agents: [...s.agents.values()].map((a) => ({ ...a })), ...(s.tool ? { tool: s.tool } : {}),
    ctxTokens: s.ctxTokens, ctxWindow: s.ctxWindow, cost: s.cost, arrivedAt: s.arrivedAt,
    idleSince: status === 'idle' ? s.idleSince : null, recent: [...s.recent],
  }
}

const busy = (s: Session): boolean => s.turnActive || s.pendingPerms.size > 0
```

Replace `freeSeat` with:
```ts
// A new session sits in an island already used by its repo, else in an empty island, else on any free seat; null when the room is full.
export function seatFor(state: State, repo: string): number | null {
  const seated = [...state.sessions.values()].filter((s) => s.seat !== null)
  const used = new Set(seated.map((s) => s.seat as number))
  const freeIn = (island: number): number | null => {
    for (let i = island * ISLAND_SIZE; i < (island + 1) * ISLAND_SIZE; i++) if (!used.has(i)) return i
    return null
  }
  if (repo) {
    for (let k = 0; k < ISLANDS; k++) {
      if (!seated.some((s) => islandOf(s.seat as number) === k && s.repo === repo)) continue
      const seat = freeIn(k)
      if (seat !== null) return seat
    }
  }
  for (let k = 0; k < ISLANDS; k++) if (!seated.some((s) => islandOf(s.seat as number) === k)) return k * ISLAND_SIZE
  for (let i = 0; i < SEATS; i++) if (!used.has(i)) return i
  return null
}
```

In `create`, the object: replace `cwdName: '', displayName: '', named: false,` and the next line:
```ts
    pid, sid: '', epoch: Number.NaN, lastSeq: -1, label: '', cwdName: '', repo: '', displayName: '', named: false,
    model: '', seat: null, placed: false, arrivedAt: now, idleSince: now, agents: new Map(), tools: new Map(), ctxTokens: 0, ctxWindow: 0, cost: 0,
```

Replace `identify`:
```ts
// The display name is set once, from the first label or folder seen, and never recomputed. The repo is the mod's, else the folder.
function identify(state: State, s: Session, cwdName: string, label: string | undefined, repo?: string): void {
  if (cwdName) s.cwdName = cwdName
  if (label !== undefined) s.label = label
  if (repo) s.repo = repo
  else if (!s.repo && cwdName) s.repo = cwdName
  if (!s.named && (s.label || s.cwdName)) {
    s.displayName = nameFor(state, s.label || s.cwdName, s.pid)
    s.named = true
  }
}
```

Replace `reseat`:
```ts
function reseat(state: State, fx: Effects): void {
  const waiting = [...state.sessions.values()].filter((s) => s.placed && s.seat === null).sort((a, b) => a.arrivedAt - b.arrivedAt)
  for (const s of waiting) {
    const seat = seatFor(state, s.repo)
    if (seat === null) return
    s.seat = seat
    fx.changed.add(s.pid)
  }
}
```

In `reduce`: right after `fx.changed.add(s.pid)` add `const wasBusy = busy(s)`. Change the `session` case and the `hb` case calls of `identify` to pass `e.repo`:
```ts
    case 'session':
      identify(state, s, e.cwdName, e.label, e.repo)
```
```ts
    case 'hb': {
      identify(state, s, e.cwdName, e.label, e.repo)
```
Replace the `agent` case:
```ts
    case 'agent':
      if (e.phase === 'start') {
        if (s.agents.size < CAP || s.agents.has(e.agentId)) s.agents.set(e.agentId, { id: e.agentId, type: e.type, desc: e.desc, startedAt: now })
        note(s, now, `subagent ${e.type} started`)
      } else if (e.phase === 'task') {
        const a = s.agents.get(e.agentId)
        if (a) a.task = e.text
      } else {
        const a = s.agents.get(e.agentId)
        s.agents.delete(e.agentId)
        if (a) note(s, now, `subagent ${a.type} done`)
      }
      break
```
In the `hb` case, the agents line becomes:
```ts
      s.agents = new Map(e.agents.slice(0, CAP).map((a) => {
        const task = a.task ?? prev.get(a.agentId)?.task
        return [a.agentId, { id: a.agentId, type: a.type, desc: a.desc, ...(a.tool ? { tool: a.tool } : {}), ...(task ? { task } : {}), startedAt: prev.get(a.agentId)?.startedAt ?? now }] as [string, AgentView]
      }))
```
Last, before `return fx` at the end of `reduce`:
```ts
  if (!s.placed && (e.kind === 'session' || e.kind === 'hb')) {
    s.seat = seatFor(state, s.repo)
    s.placed = true
  }
  if (wasBusy && !busy(s)) s.idleSince = now
  return fx
```

- [ ] **Step 4: Run, expect pass**

Run: `bun test daemon shared`
Expected: all pass. If an older test elsewhere compares a whole view with `toEqual`, add the new fields to its expectation (none are expected: `server.spec.ts` uses field checks).

- [ ] **Step 5: Commit**

```bash
git add daemon shared
git commit -m "feat(openspace): seat by repo island, idle time and agent task in the daemon"
```

---

## Batch B: mod

### Task 4: Repo name from the nearest `.git` (`hooks/repo.ts`, tracker, register)

Types relied on: `$.fs.exists(path): Promise<boolean>` (the `fs` API of `$`, `index.d.ts` line 4771: "Whether it exists; rejects when refused"). `.git` is a folder in a clone and a file in a worktree, `exists` is true for both. The walk is done once per `session.start`, at most 64 levels.

**Files:**
- Create: `hooks/repo.ts`
- Create: `tests/repo.test.ts`
- Modify: `hooks/tracker.ts`
- Modify: `hooks/register.ts`
- Modify: `tests/tracker.test.ts`
- Modify: `tests/register.test.ts`

- [ ] **Step 1: Write the failing tests**

`tests/repo.test.ts`:
```ts
import { describe, expect, test } from 'claude-code/testing'

import { repoName } from '../hooks/repo'

const has = (...found: string[]) => async (p: string) => found.includes(p)

describe('repoName', () => {
  test('the nearest ancestor holding .git names the repo', async () => {
    expect(await repoName(has('/work/mono/.git'), '/work/mono/pkg/app')).toBe('mono')
  })
  test('the nearest wins over a farther one, and the cwd itself counts', async () => {
    expect(await repoName(has('/work/.git', '/work/mono/.git'), '/work/mono/pkg')).toBe('mono')
    expect(await repoName(has('/work/mono/pkg/.git'), '/work/mono/pkg')).toBe('pkg')
  })
  test('no .git anywhere: the base name of the cwd', async () => {
    expect(await repoName(has(), '/tmp/scratch')).toBe('scratch')
    expect(await repoName(has(), '/work/mono/')).toBe('mono')
  })
  test('a refused probe is a miss, never an error', async () => {
    expect(await repoName(async () => { throw new Error('refused') }, '/a/b')).toBe('b')
  })
  test('a .git at the filesystem root falls back to the cwd name', async () => {
    expect(await repoName(has('/.git'), '/work/app')).toBe('app')
  })
  test('windows separators and a drive root', async () => {
    expect(await repoName(has('C:\\code\\app/.git'), 'C:\\code\\app\\src')).toBe('app')
    expect(await repoName(has(), 'C:\\code')).toBe('code')
  })
  test('a very deep path is walked at most 64 levels', async () => {
    let probes = 0
    const deep = `/${Array.from({ length: 200 }, (_, i) => `d${i}`).join('/')}`
    await repoName(async () => (probes++, false), deep)
    expect(probes).toBeLessThanOrEqual(64)
  })
})
```

In `tests/tracker.test.ts`, **replace** the test `'start sends the folder name only, redacted, and the label'` and add one:
```ts
  test('start sends the folder name and the repo, redacted, and the label', () => {
    const t = new Tracker()
    expect(t.start('/Users/me/code/infra', 'lead')).toEqual({ kind: 'session', cwdName: 'infra', repo: 'infra', label: 'lead' })
    expect(new Tracker().start('/Users/me/code/infra/app', undefined, 'infra')).toEqual({ kind: 'session', cwdName: 'app', repo: 'infra' })
  })
  test('the repo is redacted and cut to 60, and rides on the heartbeat', () => {
    const t = new Tracker()
    t.start('/w/app', undefined, 'mono token=abc123')
    expect((t.heartbeat() as any).repo).toBe('mono ***')
    expect(Array.from((new Tracker().start('/w/app', undefined, 'r'.repeat(90)) as any).repo).length).toBe(60)
  })
```

In `tests/register.test.ts`, append:
```ts
test('the session event carries the repo found with $.fs.exists', async () => {
  const posts: any[] = []
  const probed: string[] = []
  const $: any = {
    process: { hookEnv: async () => ({ CLAUDE_PID: '4301', CLAUDE_CODE_SESSION_ID: 's21' }) },
    env: { get: async () => undefined },
    fs: { read: async () => 't', exists: async (p: string) => (probed.push(p), p === '/work/mono/.git') },
    clock: { now: async () => 1, every: () => {} },
    command: { register: async () => {} },
    session: { id: async () => 's21', cwd: async () => '/work/mono/app', usage: async () => ({}) },
    http: { fetch: async (_u: string, init: any) => (posts.push(JSON.parse(init.body)), { status: 204 }) },
    store: { get: async () => 0, set: async () => {} },
  }
  const m = hooks()
  const seen: unknown[] = []
  await m.get('session.start')!($, { cwd: '/work/mono/app' }, async (x: unknown) => (seen.push(x), {}))
  expect(seen.length).toBe(1)
  await m.get('session.end')!($, { reason: 'exit' }, async () => ({}))
  await wait(20)
  const all = posts.flat()
  expect(all.find((b: any) => b.kind === 'session')).toMatchObject({ cwdName: 'app', repo: 'mono' })
  expect(all.find((b: any) => b.kind === 'hb')).toMatchObject({ repo: 'mono' })
  expect(probed).toEqual(['/work/mono/app/.git', '/work/mono/.git'])
})
```
(The other register tests have a `$.fs` with no `exists`: the probe throws a `TypeError` inside `repoName`'s `try`, counts as a miss, and they keep passing. That is intended: the repo is best effort.)

- [ ] **Step 2: Run, expect failure**

Run: `claude plugin test .`
Expected: FAIL (`../hooks/repo` not found; tracker `start` output has no `repo`).

- [ ] **Step 3: Implement**

`hooks/repo.ts`:
```ts
// The repo of a session: the base name of the nearest ancestor of its folder that holds a .git (a folder in a clone, a file in a worktree).
import { lastSegment } from './redact'

const MAX_UP = 64

function parentOf(dir: string): string | null {
  const t = dir.length > 1 ? dir.replace(/[\\/]+$/, '') : dir
  const cut = Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\'))
  if (cut < 0) return null
  if (cut === 0) return t.length > 1 ? t.slice(0, 1) : null
  const up = t.slice(0, cut)
  return /^[A-Za-z]:$/.test(up) ? `${up}/` : up
}

// `exists` is `$.fs.exists`; a probe that rejects (refused path, missing API) counts as a miss. Falls back to the folder name.
export async function repoName(exists: (path: string) => Promise<boolean>, cwd: string): Promise<string> {
  let dir: string | null = cwd
  let steps = 0
  while (dir !== null && steps < MAX_UP) {
    let found = false
    try {
      found = await exists(`${dir.replace(/[\\/]+$/, '')}/.git`)
    } catch {
      found = false
    }
    if (found) return lastSegment(dir) || lastSegment(cwd)
    dir = parentOf(dir)
    steps++
  }
  return lastSegment(cwd)
}
```

`hooks/tracker.ts`: add the field and change `start` and `heartbeat`.
```ts
  cwdName = ''
  repo = ''
```
```ts
  start(cwd: string, label?: string, repo?: string): Body {
    this.cwdName = redact(lastSegment(cwd), 60)
    this.repo = redact(repo || lastSegment(cwd), 60)
    this.label = label ? redact(label, 60) : undefined
    return { kind: 'session', cwdName: this.cwdName, repo: this.repo, ...(this.model ? { model: this.model } : {}), ...(this.label ? { label: this.label } : {}) }
  }
```
In `heartbeat()`, after `cwdName: this.cwdName,` add `...(this.repo ? { repo: this.repo } : {}),`:
```ts
      ctxTokens: this.ctxTokens, ctxWindow: this.ctxWindow, cost: this.cost, cwdName: this.cwdName, ...(this.repo ? { repo: this.repo } : {}), model: this.model,
```

`hooks/register.ts`: import and use in `boot`.
```ts
import { repoName } from './repo'
```
Replace the last two lines of `boot`:
```ts
  const cwd = String(e?.cwd ?? (await $.session.cwd()) ?? '')
  const repo = await repoName((p) => $.fs.exists(p), cwd)
  emit([ctx.tracker.start(cwd, label ? String(label) : undefined, repo), ctx.tracker.heartbeat()])
```

- [ ] **Step 4: Run, expect pass; types**

Run: `claude plugin test . && bunx tsc --noEmit -p .`
Expected: all pass; tsc prints nothing.

- [ ] **Step 5: Commit**

```bash
git add hooks tests
git commit -m "feat(openspace): repo name from the nearest .git"
```

---

### Task 5: Subagent task from the agent list (`tracker.reconcile`)

Types relied on: `AgentInfo.label` in `$.agent.list()` rows (`index.d.ts` line 268: "What it is doing: its latest progress summary as stored, line breaks and all, else `description`. The summary is a model's text."). The engine already falls back to `description`, so the mod reads `label`, then `description` for an older engine. It is model-written text: redaction (secrets, control characters, one line) and the 80 code point cut are what make it acceptable, and the README says so (Task 15).

Rule (spec section 2): send `task` only when it differs from what was last known for that agent, where "known" is the last task sent, else the `desc` already sent at `agent start`. No change, no event.

**Files:**
- Modify: `hooks/tracker.ts`
- Modify: `tests/tracker.test.ts`
- Modify: `tests/register.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `tests/tracker.test.ts` inside `describe('Tracker', ...)`:
```ts
  test('a progress label different from the description becomes one task body, only when it changes', () => {
    const t = new Tracker()
    const row = (label: string) => [{ id: 'a1', type: 'Explore', description: 'find walls', label, status: 'running' }]
    expect(t.reconcile(row('find walls'))).toEqual([{ kind: 'agent', phase: 'start', agentId: 'a1', type: 'Explore', desc: 'find walls' }])
    expect(t.reconcile(row('Reading the router and its tests'))).toEqual([{ kind: 'agent', phase: 'task', agentId: 'a1', text: 'Reading the router and its tests' }])
    expect(t.reconcile(row('Reading the router and its tests'))).toEqual([])
    expect(t.reconcile(row('Writing the summary'))).toEqual([{ kind: 'agent', phase: 'task', agentId: 'a1', text: 'Writing the summary' }])
    expect((t.heartbeat() as any).agents[0].task).toBe('Writing the summary')
  })
  test('the task is redacted, flattened to one line and cut to 80 code points', () => {
    const t = new Tracker()
    t.agentStart('a1', 'Explore', 'd')
    const out: any = t.reconcile([{ id: 'a1', type: 'Explore', description: 'd', label: 'calling the api\nwith token=abc123 now', status: 'running' }])
    expect(out[0].text).toBe('calling the api with *** now')
    const long: any = t.reconcile([{ id: 'a1', type: 'Explore', description: 'd', label: 'z'.repeat(200), status: 'running' }])
    expect(Array.from(long[0].text).length).toBe(80)
    expect(long[0].text.endsWith('…')).toBe(true)
  })
  test('an agent with no label or description sends no task, and the label wins over a missing description', () => {
    const t = new Tracker()
    t.agentStart('a1', 'x', '')
    expect(t.reconcile([{ id: 'a1', type: 'x', description: '', status: 'running' }])).toEqual([])
    expect(t.reconcile([{ id: 'a1', type: 'x', description: '', label: 'doing it', status: 'running' }])).toEqual([{ kind: 'agent', phase: 'task', agentId: 'a1', text: 'doing it' }])
  })
  test('an ended or unknown agent gets no task', () => {
    const t = new Tracker()
    t.agentEnd('done', 'answer')
    expect(t.reconcile([{ id: 'done', type: 'x', description: 'd', label: 'late text', status: 'running' }])).toEqual([])
  })
```

Append to `tests/register.test.ts`:
```ts
test('the heartbeat sends a subagent task once per change, never its prompt or input', async () => {
  const posts: any[] = []
  const timers: (() => void)[] = []
  let label = 'reading the router'
  const $: any = {
    process: { hookEnv: async () => ({ CLAUDE_PID: '4302', CLAUDE_CODE_SESSION_ID: 's22' }) },
    env: { get: async () => undefined },
    fs: { read: async () => 't', exists: async () => false },
    clock: { now: async () => 1, every: (_ms: number, cb: () => void) => void timers.push(cb) },
    command: { register: async () => {} },
    session: { id: async () => 's22', cwd: async () => '/w', usage: async () => ({}) },
    agent: { list: async () => [{ id: 'a1', type: 'Explore', description: 'find walls', status: 'running', label }] },
    http: { fetch: async (_u: string, init: any) => (posts.push(JSON.parse(init.body)), { status: 204 }) },
    store: { get: async () => 0, set: async () => {} },
  }
  const m = hooks()
  await m.get('session.start')!($, { cwd: '/w' }, async () => ({}))
  // timers: 0 is the flush, 1 the heartbeat
  timers[1]?.()
  await wait(20)
  timers[1]?.()
  await wait(20)
  label = 'writing the summary'
  timers[1]?.()
  await wait(20)
  timers[0]?.()
  await wait(20)
  const all = posts.flat()
  expect(all.filter((b: any) => b.kind === 'agent' && b.phase === 'task').map((b: any) => b.text)).toEqual(['reading the router', 'writing the summary'])
  const lastHb = all.filter((b: any) => b.kind === 'hb').at(-1)
  expect(lastHb.agents[0]).toMatchObject({ agentId: 'a1', task: 'writing the summary' })
})
```

- [ ] **Step 2: Run, expect failure**

Run: `claude plugin test .`
Expected: FAIL (no task bodies).

- [ ] **Step 3: Implement**

In `hooks/tracker.ts`:

`ListedAgent` type:
```ts
export type ListedAgent = { id: string; type?: string; name?: string; description?: string; label?: string; status?: string }
```
Add near the top (below `ENDED_MAX`): `const TASK_MAX = 80`.

Replace `reconcile`:
```ts
  // The listed running agents become the agent set: missing ones start, vanished ones end (their asks and calls settle).
  // A running agent whose progress label (AgentInfo.label, else its description) differs from what was last sent gets one task body.
  reconcile(list: ListedAgent[]): Body[] {
    const active = list.filter((a) => a && typeof a.id === 'string' && a.id && ACTIVE.has(String(a.status)))
    const out: Body[] = []
    const ids = new Set(active.map((a) => a.id))
    for (const id of [...this.agents.keys()]) if (!ids.has(id)) out.push(...this.agentEnd(id, 'gone'))
    for (const a of active) if (!this.agents.has(a.id)) {
      const b = startOf(this, a)
      if (b) out.push(b)
    }
    for (const a of active) {
      const snap = this.agents.get(a.id)
      if (!snap) continue
      const text = redact(a.label || a.description || '', TASK_MAX)
      if (text && text !== (snap.task ?? snap.desc)) {
        snap.task = text
        out.push({ kind: 'agent', phase: 'task', agentId: a.id, text })
      }
    }
    return out
  }
```
(`snap` is the same `AgentSnap` object the heartbeat copies, so `task` rides on the next heartbeat.)

- [ ] **Step 4: Run, expect pass; types**

Run: `claude plugin test . && bunx tsc --noEmit -p . && claude plugin validate .`
Expected: all pass, tsc clean, validate ok.

- [ ] **Step 5: Commit**

```bash
git add hooks tests
git commit -m "feat(openspace): subagent task from the agent progress label"
```

---
## Batch C: page layout, islands, rugs

Room geometry used from here on (cells, `gx` right-down, `gy` left-down as in v1):

```
RW 16, RD 13 (was 13 x 13), canvas 364 x 248 (was 328 x 230)
island 0 desks at (3,2) (5,2) (3,5) (5,5)      island 1 desks at (10,2) (12,2) (10,5) (12,5)
island 2 desks at (3,8) (5,8) (3,11) (5,11)    island 3 desks at (10,8) (12,8) (10,11) (12,11)
seat i: island = floor(i / 4), j = i % 4, desk = island origin + ((j % 2) * 2, floor(j / 2) * 3)
a desk covers cells (gx, gy) and (gx + 1, gy); its stand spot is (gx + 0.35, gy - 0.45), cell (gx, gy - 1)
subagent spots: beside the desk, on the outer side of the island (left of the left desk, right of the right desk),
                at gy + 0.05, gy + 0.95, gy + 1.85
aisles: column 8 and row 6 are free of desks and subagent spots; column 1 and column 15 are free
```

### Task 6: Layout of four islands (`web/layout.ts`, `web/sprites.ts` room, fixtures)

**Files:**
- Modify: `web/layout.ts`
- Modify: `web/sprites.ts` (drop the old front rug in `drawRoom`)
- Create: `web/fixtures.ts`
- Modify: `web/geometry.spec.ts`
- Modify: `web/scene.spec.ts`, `web/sprites.spec.ts` (use the fixture)

- [ ] **Step 1: Write the fixture and the failing tests**

`web/fixtures.ts`:
```ts
// A SessionView for the specs: idle at a seat, override what the test is about.
import type { SessionView } from '../shared/wire'

export const sv = (pid: number, seat: number | null, over: Partial<SessionView> = {}): SessionView => ({
  pid, sid: `sid-${pid}`, displayName: `s${pid}`, cwdName: '', repo: '', model: '', status: 'idle', seat, agents: [],
  ctxTokens: 0, ctxWindow: 0, cost: 0, arrivedAt: 0, idleSince: null, recent: [], ...over,
})
```

In `web/scene.spec.ts`: delete the local `const sv = ...` line and the `SessionView` type import, add `import { sv } from './fixtures'`.

In `web/sprites.spec.ts`: replace the local `sv` line with
```ts
import { sv as fixture } from './fixtures'
const sv = (pid: number, seat: number, over: Partial<SessionView> = {}): SessionView => fixture(pid, seat, { status: 'working', ...over })
```
(keep the `SessionView` type import).

In `web/geometry.spec.ts`: replace the imports and the whole `describe('layout', ...)` block:
```ts
import { fitScale, toGrid, toScreen } from './iso'
import { CANVAS_H, CANVAS_W, DESKS, DOOR_CELL, seatSpots, walkable, RD, RW } from './layout'
import { bfs } from './path'
import { ISLAND_SIZE, SEATS, islandOf } from '../shared/wire'
```
```ts
describe('layout', () => {
  const cell = (p: { gx: number; gy: number }) => `${Math.floor(p.gx)},${Math.floor(p.gy)}`
  test('sixteen desks, none on the same cells', () => {
    expect(DESKS.length).toBe(16)
    const cells = DESKS.flatMap((d) => [`${d.gx},${d.gy}`, `${d.gx + 1},${d.gy}`])
    expect(new Set(cells).size).toBe(32)
  })
  test('the four desks of an island form a 2 by 2 block, islands are apart', () => {
    for (let k = 0; k < 4; k++) {
      const ds = DESKS.slice(k * ISLAND_SIZE, (k + 1) * ISLAND_SIZE)
      expect(new Set(ds.map((d) => d.gx)).size).toBe(2)
      expect(new Set(ds.map((d) => d.gy)).size).toBe(2)
      expect(Math.max(...ds.map((d) => d.gx)) - Math.min(...ds.map((d) => d.gx))).toBe(2)
      expect(Math.max(...ds.map((d) => d.gy)) - Math.min(...ds.map((d) => d.gy))).toBe(3)
    }
    expect(islandOf(5)).toBe(1)
    expect(DESKS[4]).toEqual({ gx: 10, gy: 2 })
    expect(DESKS[15]).toEqual({ gx: 12, gy: 11 })
  })
  test('every stand spot is on its own free cell and reachable from the door', () => {
    const cells = new Set<string>()
    for (let i = 0; i < SEATS; i++) {
      const s = seatSpots(i).stand
      expect(walkable(Math.floor(s.gx), Math.floor(s.gy))).toBe(true)
      expect(bfs(walkable, DOOR_CELL, { x: Math.floor(s.gx), y: Math.floor(s.gy) })).not.toBeNull()
      cells.add(cell(s))
    }
    expect(cells.size).toBe(SEATS)
  })
  test('agent spots stay inside the room, on free cells, and apart from each other', () => {
    const all = Array.from({ length: SEATS }, (_, i) => seatSpots(i).agents).flat()
    expect(all.length).toBe(SEATS * 3)
    for (const a of all) {
      expect(a.gx).toBeGreaterThan(0)
      expect(a.gx).toBeLessThan(RW)
      expect(a.gy).toBeGreaterThan(0)
      expect(a.gy).toBeLessThan(RD)
      expect(walkable(Math.floor(a.gx), Math.floor(a.gy))).toBe(true)
    }
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      expect(Math.hypot(all[i]!.gx - all[j]!.gx, all[i]!.gy - all[j]!.gy)).toBeGreaterThan(0.85)
    }
  })
  test('subagent spots sit on the outer side of the island, away from the aisle', () => {
    expect(seatSpots(0).agents[0]!.gx).toBeCloseTo(2.45)
    expect(seatSpots(1).agents[0]!.gx).toBeCloseTo(7.45)
    expect(seatSpots(4).agents[0]!.gx).toBeCloseTo(9.45)
    expect(seatSpots(5).agents[0]!.gx).toBeCloseTo(14.45)
  })
  test('the canvas holds the room', () => {
    expect(CANVAS_W).toBe(364)
    expect(CANVAS_H).toBe(248)
  })
})
```

- [ ] **Step 2: Run, expect failure**

Run: `bun test web`
Expected: FAIL (12 desks, old canvas size).

- [ ] **Step 3: Implement**

Replace `web/layout.ts` entirely:
```ts
// The room: 16x13 cells, 16 desks in four islands of 2 by 2, a door on the left wall, decor along the walls.
import { islandOf, ISLAND_SIZE, SEATS } from '../shared/wire'
import type { Pt } from './iso'

export const RW = 16
export const RD = 13
export const WALL = 46
export const ORIGIN: Pt = { x: RD * 12 + 8, y: WALL + 14 }
export const CANVAS_W = (RW + RD) * 12 + 16
export const CANVAS_H = ORIGIN.y + (RW + RD) * 6 + 14
export const DOOR_CELL = { x: 0, y: 10 }
export const DOOR_POS = { gx: 0.5, gy: 10.5 }

export type GridPt = { gx: number; gy: number }
export type Desk = { gx: number; gy: number }

// Top-left desk of each island: 0 and 1 on the back row, 2 and 3 in front.
export const ISLAND_ORIGINS: Desk[] = [{ gx: 3, gy: 2 }, { gx: 10, gy: 2 }, { gx: 3, gy: 8 }, { gx: 10, gy: 8 }]

export const DESKS: Desk[] = Array.from({ length: SEATS }, (_, i) => {
  const o = ISLAND_ORIGINS[islandOf(i)] as Desk
  const j = i % ISLAND_SIZE
  return { gx: o.gx + (j % 2) * 2, gy: o.gy + Math.floor(j / 2) * 3 }
})

// The actor stands behind its desk. A subagent stands beside it, on the island's outer side: left of the left desks, right of the right ones.
export function seatSpots(seat: number): { desk: Desk; stand: GridPt; agents: GridPt[] } {
  const d = DESKS[seat] as Desk
  const x = seat % 2 === 1 ? d.gx + 2.45 : d.gx - 0.55
  return {
    desk: d,
    stand: { gx: d.gx + 0.35, gy: d.gy - 0.45 },
    agents: [0.05, 0.95, 1.85].map((dy) => ({ gx: x, gy: d.gy + dy })),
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

In `web/sprites.ts`, `drawRoom`: delete the front rug (these four lines):
```ts
  const rug: P[] = [at(2, 12.1), at(11, 12.1), at(11, 12.9), at(2, 12.9)]
  p.fillPoly(rug, C.rug)
  p.strokePoly(rug, C.rugB)
  p.strokePoly([at(2.4, 12.3), at(10.6, 12.3), at(10.6, 12.7), at(2.4, 12.7)], C.rugIn)
```
Remove `rug: '#8a5cc4', rugB: '#6d46a1', rugIn: '#b38ae6',` from the `C` palette too (Task 7 brings rugs back, per repo).

- [ ] **Step 4: Run, expect pass; the page still builds**

Run: `bun test daemon shared web && bun build web/main.ts --outdir /tmp/os-build-check --target browser`
Expected: tests pass; the build prints the bundle size. (`web/main.ts` still compiles: it only uses `seatSpots`, `DOOR_POS`, `CANVAS_*`.)

- [ ] **Step 5: Commit**

```bash
git add web
git commit -m "feat(openspace): four islands of four desks in a wider room"
```

---

### Task 7: Rugs by repo (`web/layout.ts`, `web/sprites.ts`)

Each island lies on a rug whose colour is `fnv1a(repo)` of the repo of its first occupant (the one with the oldest `arrivedAt` among the sessions currently seated there). An empty island has no rug. The page computes it from the views (`seat`, `arrivedAt`, `repo`), no new data.

**Files:**
- Modify: `web/layout.ts`
- Modify: `web/sprites.ts`
- Modify: `web/geometry.spec.ts`
- Modify: `web/sprites.spec.ts`

- [ ] **Step 1: Write the failing tests**

Append to `web/geometry.spec.ts` (add `ISLAND_RECTS, RUGS, rugColor, rugRepos` to the layout import):
```ts
describe('rugs', () => {
  test('rugRepos gives the repo of the oldest occupant of each island, null when empty', () => {
    const r = rugRepos([
      { seat: 1, arrivedAt: 50, repo: 'b' },
      { seat: 0, arrivedAt: 10, repo: 'a' },
      { seat: 5, arrivedAt: 5, repo: 'c' },
      { seat: null, arrivedAt: 0, repo: 'z' },
    ])
    expect(r).toEqual(['a', 'c', null, null])
  })
  test('the colour is stable per repo and comes from the palette', () => {
    expect(rugColor('infra')).toBe(rugColor('infra'))
    expect(RUGS).toContain(rugColor('infra'))
    expect(new Set(['a', 'b', 'c', 'd', 'e'].map(rugColor)).size).toBeGreaterThan(2)
  })
  test('the four rugs are apart, inside the room, and cover their own desks', () => {
    expect(ISLAND_RECTS.length).toBe(4)
    ISLAND_RECTS.forEach((r, k) => {
      expect(r.x0).toBeGreaterThan(0)
      expect(r.x1).toBeLessThan(RW)
      expect(r.y0).toBeGreaterThan(0)
      expect(r.y1).toBeLessThan(RD)
      for (const d of DESKS.slice(k * 4, k * 4 + 4)) {
        expect(d.gx).toBeGreaterThanOrEqual(r.x0)
        expect(d.gx + 2).toBeLessThanOrEqual(r.x1)
        expect(d.gy).toBeGreaterThanOrEqual(r.y0)
        expect(d.gy + 1).toBeLessThanOrEqual(r.y1)
      }
    })
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      const a = ISLAND_RECTS[i]!, b = ISLAND_RECTS[j]!
      expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true)
    }
  })
})
```

Append to `web/sprites.spec.ts` (add `at` to the sprites import):
```ts
describe('rugs', () => {
  const centre = (repo: string | null): number[] => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawFrame(p, new Scene(), new Map(repo === null ? [] : [[1, sv(1, 0, { repo })]]), 0)
    const [x, y] = at(5, 3.5)
    const i = (Math.round(y) * p.w + Math.round(x)) * 4
    return [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!, p.data[i + 3]!]
  }
  test('an empty island has no rug, an occupied one has the colour of its repo', () => {
    expect(centre(null)).toEqual([0, 0, 0, 0])
    expect(centre('a')[3]).toBe(255)
    expect(centre('a')).not.toEqual(centre('b'))
    expect(centre('a')).toEqual(centre('a'))
  })
})
```

- [ ] **Step 2: Run, expect failure**

Run: `bun test web`
Expected: FAIL (`rugRepos` not exported, no rug pixels).

- [ ] **Step 3: Implement**

In `web/layout.ts`: add the import `import { fnv1a } from '../shared/hash'` and `ISLANDS` to the wire import (`import { islandOf, ISLAND_SIZE, ISLANDS, SEATS } from '../shared/wire'`), then append:
```ts
// The floor patch under each island, a little wider than its desks and the subagent spots.
export const ISLAND_RECTS = ISLAND_ORIGINS.map((o) => ({ x0: o.gx - 0.9, x1: o.gx + 4.9, y0: o.gy - 0.9, y1: o.gy + 4.2 }))

export const RUGS = ['#8a5cc4', '#c4685c', '#4f9d8a', '#d6a23c', '#5c86c4', '#b56a9a', '#7a9a3c', '#8a7a6a']
export const rugColor = (repo: string): string => RUGS[fnv1a(repo) % RUGS.length] as string

// Per island, the repo of the occupant who came first, null when nobody sits there.
export function rugRepos(sessions: Iterable<{ seat: number | null; arrivedAt: number; repo: string }>): (string | null)[] {
  const first: ({ at: number; repo: string } | null)[] = Array.from({ length: ISLANDS }, () => null)
  for (const s of sessions) {
    if (s.seat === null) continue
    const k = islandOf(s.seat)
    const cur = first[k]
    if (!cur || s.arrivedAt < cur.at) first[k] = { at: s.arrivedAt, repo: s.repo }
  }
  return first.map((f) => (f ? f.repo : null))
}
```

In `web/sprites.ts`: extend the layout import with `ISLAND_RECTS, rugColor, rugRepos`, then add (after `drawRoom`, before the furniture section):
```ts
// ---------- rugs (they depend on who sits where, so they are drawn each frame under the furniture) ----------
function drawRugs(p: Painter, repos: (string | null)[]): void {
  repos.forEach((repo, k) => {
    if (repo === null) return
    const r = ISLAND_RECTS[k] as (typeof ISLAND_RECTS)[number]
    const base = rugColor(repo)
    const poly: P[] = [at(r.x0, r.y0), at(r.x1, r.y0), at(r.x1, r.y1), at(r.x0, r.y1)]
    p.fillPoly(poly, base)
    p.strokePoly(poly, shade(base, 0.7))
    p.strokePoly([at(r.x0 + 0.35, r.y0 + 0.35), at(r.x1 - 0.35, r.y0 + 0.35), at(r.x1 - 0.35, r.y1 - 0.35), at(r.x0 + 0.35, r.y1 - 0.35)], shade(base, 1.25))
  })
}
```
and in `drawFrame`, right after the three `const` declarations (`items`, `overlays`, `hits`):
```ts
  drawRugs(p, rugRepos(sessions.values()))
```

- [ ] **Step 4: Run, expect pass**

Run: `bun test daemon shared web`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add web
git commit -m "feat(openspace): a rug under each island, coloured by repo"
```

---

## Batch D: moves by tool

### Task 8: Spots, whiteboard and hysteresis (`web/spots.ts`, `web/moves.ts`)

Spots are cells near furniture where an actor stands facing it. `flip` is the mirror of the avatar sprite (the sprite is a single front view): the left wall and the whiteboard are on the screen's left, so `flip: true`; the windows are on the right wall, so `false`. Coffee spots come in Task 10.

Hysteresis (spec section 3): leave for a kind only after the same kind has held for `HOLD_MS = 2000`; return to the desk after `BACK_MS = 3000` with no tool of the settled kind. One refinement the spec does not state, resolved here: the daemon clears `tool` between two calls (a chain of `Read` calls shows a `tool` that flips to nothing for a moment), so a gap shorter than `GAP_MS = 800` does not break the hold.

**Files:**
- Create: `web/spots.ts`
- Create: `web/moves.ts`
- Create: `web/spots.spec.ts`
- Create: `web/moves.spec.ts`
- Modify: `web/sprites.ts` (draw the whiteboard)

- [ ] **Step 1: Write the failing tests**

`web/spots.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { SEATS } from '../shared/wire'
import { DESKS, DOOR_CELL, RD, RW, seatSpots, walkable, type GridPt } from './layout'
import { bfs } from './path'
import { SPOTS, type SpotKind } from './spots'

const cell = (p: GridPt) => `${Math.floor(p.gx)},${Math.floor(p.gy)}`
const ofKind = (k: SpotKind) => SPOTS.filter((s) => s.kind === k)

describe('spots', () => {
  test('three at the bookshelf, four at the windows, four at the whiteboard', () => {
    expect(ofKind('read').length).toBe(3)
    expect(ofKind('web').length).toBe(4)
    expect(ofKind('plan').length).toBe(4)
  })
  test('every spot is inside the room, walkable and reachable from the door', () => {
    for (const s of SPOTS) {
      expect(s.at.gx).toBeGreaterThan(0)
      expect(s.at.gx).toBeLessThan(RW)
      expect(s.at.gy).toBeGreaterThan(0)
      expect(s.at.gy).toBeLessThan(RD)
      const c = { x: Math.floor(s.at.gx), y: Math.floor(s.at.gy) }
      expect(walkable(c.x, c.y)).toBe(true)
      expect(bfs(walkable, DOOR_CELL, c)).not.toBeNull()
    }
  })
  test('a spot is never a desk cell, nor the cell of a seat stand or of a subagent spot, nor another spot', () => {
    const desks = new Set(DESKS.flatMap((d) => [`${d.gx},${d.gy}`, `${d.gx + 1},${d.gy}`]))
    const stands = new Set(Array.from({ length: SEATS }, (_, i) => cell(seatSpots(i).stand)))
    const agents = new Set(Array.from({ length: SEATS }, (_, i) => seatSpots(i).agents.map(cell)).flat())
    const seen = new Set<string>()
    for (const s of SPOTS) {
      const c = cell(s.at)
      expect(desks.has(c)).toBe(false)
      expect(stands.has(c)).toBe(false)
      expect(agents.has(c)).toBe(false)
      expect(seen.has(c)).toBe(false)
      seen.add(c)
    }
  })
  test('the bookshelf and the whiteboard are on the left wall, the windows on the right wall', () => {
    for (const s of ofKind('read')) expect(s.flip).toBe(true)
    for (const s of ofKind('plan')) expect(s.flip).toBe(true)
    for (const s of ofKind('web')) expect(s.flip).toBe(false)
  })
})
```

`web/moves.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { BACK_MS, GAP_MS, HOLD_MS, Hysteresis } from './moves'

// feed `kind` every 100 ms from t0 to t1 and return the settled place at the end
const feed = (h: Hysteresis, kind: Parameters<Hysteresis['observe']>[0], t0: number, t1: number) => {
  let out = h.settled
  for (let t = t0; t <= t1; t += 100) out = h.observe(kind, t)
  return out
}

describe('Hysteresis', () => {
  test('the constants are the spec ones', () => {
    expect([HOLD_MS, BACK_MS, GAP_MS]).toEqual([2000, 3000, 800])
  })
  test('a kind must hold for 2 s before the actor leaves the desk', () => {
    const h = new Hysteresis()
    expect(feed(h, 'read', 1000, 2900)).toBe('desk')
    expect(feed(h, 'read', 3000, 3000)).toBe('read')
  })
  test('desk tools and no tool never send the actor anywhere', () => {
    const h = new Hysteresis()
    expect(feed(h, 'desk', 0, 10_000)).toBe('desk')
    expect(feed(h, null, 10_100, 20_000)).toBe('desk')
  })
  test('back to the desk 3 s after the last tool of the settled kind', () => {
    const h = new Hysteresis()
    feed(h, 'web', 0, 2500)
    expect(h.settled).toBe('web')
    expect(feed(h, null, 2600, 5400)).toBe('web')
    expect(feed(h, null, 5500, 5500)).toBe('desk')
  })
  test('a desk tool in between does not count as the settled kind', () => {
    const h = new Hysteresis()
    feed(h, 'read', 0, 2500)
    expect(feed(h, 'desk', 2600, 5400)).toBe('read')
    expect(feed(h, 'desk', 5500, 5500)).toBe('desk')
  })
  test('a short gap between two calls of one kind keeps the hold, a long one restarts it', () => {
    const h = new Hysteresis()
    feed(h, 'read', 0, 1000)
    feed(h, null, 1100, 1700) // 700 ms of nothing, under GAP_MS
    expect(feed(h, 'read', 1800, 2000)).toBe('read')
    const g = new Hysteresis()
    feed(g, 'read', 0, 1000)
    feed(g, null, 1100, 2100) // 1000 ms of nothing, over GAP_MS
    expect(feed(g, 'read', 2200, 3900)).toBe('desk')
    expect(feed(g, 'read', 4000, 4200)).toBe('read')
  })
  test('another kind held for 2 s moves the actor straight to it', () => {
    const h = new Hysteresis()
    feed(h, 'read', 0, 2500)
    expect(feed(h, 'web', 2600, 4500)).toBe('read')
    expect(feed(h, 'web', 4600, 4700)).toBe('web')
  })
  test('returning to the settled kind during a switch cancels the switch', () => {
    const h = new Hysteresis()
    feed(h, 'read', 0, 2500)
    feed(h, 'web', 2600, 3600)
    feed(h, 'read', 3700, 3800)
    expect(feed(h, 'web', 3900, 5700)).toBe('read')
  })
})
```
Timeline check for "short gap": read observed 0..1000 (cand since 0), null 1100..1700 (cand kept: 1700 - candSeen 1000 = 700 <= 800), read again 1800: k === cand, candSince stays 0, `now - candSince >= 2000` at 2000 → settled read. For the long gap: null until 2100: at 1900 (900 > 800) cand cleared; read at 2200 restarts since 2200; at 3900 held 1700 → desk; at 4200 held 2000 -> read (the loop's last feed 4000..4200: at 4200 now - 2200 = 2000 → read) ✓.

- [ ] **Step 2: Run, expect failure**

Run: `bun test web`
Expected: FAIL (`./spots`, `./moves` not found).

- [ ] **Step 3: Implement**

`web/spots.ts`:
```ts
// Where an actor goes for a kind of work: cells near furniture, each facing it. A spot is never a desk cell.
import type { GridPt } from './layout'

export type SpotKind = 'read' | 'web' | 'plan' | 'coffee'
export type Place = 'desk' | SpotKind
export type Spot = { kind: SpotKind; at: GridPt; flip: boolean }

export const SPOTS: Spot[] = [
  // bookshelf, left wall
  { kind: 'read', at: { gx: 1.5, gy: 0.6 }, flip: true },
  { kind: 'read', at: { gx: 1.5, gy: 1.5 }, flip: true },
  { kind: 'read', at: { gx: 1.5, gy: 2.5 }, flip: true },
  // windows, right wall
  { kind: 'web', at: { gx: 4.5, gy: 1.2 }, flip: false },
  { kind: 'web', at: { gx: 6.5, gy: 1.2 }, flip: false },
  { kind: 'web', at: { gx: 7.5, gy: 1.2 }, flip: false },
  { kind: 'web', at: { gx: 8.5, gy: 1.2 }, flip: false },
  // whiteboard, left wall
  { kind: 'plan', at: { gx: 1.5, gy: 5.5 }, flip: true },
  { kind: 'plan', at: { gx: 1.5, gy: 6.5 }, flip: true },
  { kind: 'plan', at: { gx: 1.5, gy: 7.5 }, flip: true },
  { kind: 'plan', at: { gx: 1.5, gy: 8.5 }, flip: true },
]
```

`web/moves.ts`:
```ts
// When an actor leaves its desk for a kind of work and when it comes back. Pure: the clock is an argument.
import type { ToolKind } from '../shared/tools'

export const HOLD_MS = 2000 // the same kind must hold this long before the actor leaves
export const BACK_MS = 3000 // no tool of the settled kind for this long: back to the desk
export const GAP_MS = 800 // the daemon clears the tool between two calls; a gap this short does not break a hold

type Kind = Exclude<ToolKind, 'desk'>
export type Settled = 'desk' | Kind

export class Hysteresis {
  settled: Settled = 'desk'
  private cand: Kind | null = null
  private candSince = 0
  private candSeen = 0
  private seen = 0 // last time a tool of the settled kind was running

  // kind: the kind of the tool running now, null when none. Returns the place the actor should be at.
  observe(kind: ToolKind | null, now: number): Settled {
    const k: Kind | null = kind === null || kind === 'desk' ? null : kind
    if (k !== null) {
      if (k !== this.cand) {
        this.cand = k
        this.candSince = now
      }
      this.candSeen = now
      if (k === this.settled) this.seen = now
      else if (now - this.candSince >= HOLD_MS) {
        this.settled = k
        this.seen = now
      }
    } else if (this.cand !== null && now - this.candSeen > GAP_MS) this.cand = null
    if (this.settled !== 'desk' && now - this.seen >= BACK_MS) this.settled = 'desk'
    return this.settled
  }
}
```

In `web/sprites.ts` `drawRoom`, after the noticeboard block (after the line drawing the pink note `p.fillPoly([at(11.8, 0, 22), ...], '#ffb3c7')`), add the whiteboard on the left wall:
```ts
  const wb: P[] = [at(0, 5.4, 15), at(0, 8.6, 15), at(0, 8.6, 37), at(0, 5.4, 37)]
  p.fillPoly(wb, '#f7f7f2')
  p.strokePoly(wb, INK)
  p.line(...at(0, 5.5, 14), ...at(0, 8.5, 14), C.trimd)
  for (const [a, b, z, col] of [[5.8, 7.4, 31, '#3d7be0'], [5.8, 6.8, 27, '#e64c3c'], [6.2, 8.0, 23, '#3cb371'], [5.8, 7.0, 19, '#3d7be0']] as const) p.line(...at(0, a, z), ...at(0, b, z), col)
```

- [ ] **Step 4: Run, expect pass**

Run: `bun test daemon shared web`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add web
git commit -m "feat(openspace): bookshelf, window and whiteboard spots with move hysteresis"
```

---

### Task 9: Scene moves and subagent walkers (`web/scene.ts`, `drawFrame`)

`Scene` keeps its v1 jobs (arrival from the door, leaving, flights) and gains `tick(sessions, wall)`, called each frame before `step`: it feeds each actor's and each subagent's tool to a `Hysteresis`, picks the nearest free spot of the wanted kind, and walks there; releases the spot when the actor goes back. Subagents become walkers too (`scene.helpers`, key `"<pid>:<agentId>"`), starting at their `seatSpots(seat).agents[i]` home. A subagent exists as a walker only once its owner has sat down (v1 hid subagents while the owner walked in). If no spot of the kind is free, the walker stays where it is and retries on the next tick. A stale session is frozen where it is.

`wall` is epoch milliseconds (`Date.now()`); flights and animations keep the `performance.now()` clock of v1.

**Files:**
- Modify: `web/scene.ts` (rewrite)
- Modify: `web/sprites.ts` (`Hit`, `drawFrame`)
- Modify: `web/scene.spec.ts`, `web/sprites.spec.ts`

- [ ] **Step 1: Write the failing tests**

Append to `web/scene.spec.ts`. Imports: change the scene import to `import { FLIGHT_MS, route, Scene, type Actor, type Helper } from './scene'`, and add `import { SPOTS } from './spots'` and `import type { SessionView } from '../shared/wire'` (`seatSpots`, `sv` are already imported):
```ts
let now = 100_000
const run = (sc: Scene, m: Map<number, SessionView>, ms: number) => {
  for (let t = 0; t < ms; t += 100) {
    now += 100
    sc.tick(m, now)
    sc.step(100)
  }
}
const world = (...list: SessionView[]) => {
  const m = new Map(list.map((s) => [s.pid, s]))
  const sc = new Scene()
  sc.sync(m.values(), true)
  return { sc, m }
}
const there = (w: Actor | Helper) => w.path.length === 0 && w.spot !== null && w.pos.gx === SPOTS[w.spot]!.at.gx && w.pos.gy === SPOTS[w.spot]!.at.gy
const working = (pid: number, seat: number, tool?: string, over: Partial<SessionView> = {}) => sv(pid, seat, { status: 'working', ...(tool ? { tool } : {}), ...over })

describe('moves by tool', () => {
  test('a read held for 2 s sends the actor to the shelf, 3 s without one brings it back', () => {
    const { sc, m } = world(working(1, 0, 'Read'))
    const a = sc.actors.get(1)!
    run(sc, m, 1500)
    expect(a.place).toBe('desk')
    run(sc, m, 1000)
    expect(a.place).toBe('read')
    run(sc, m, 8000)
    expect(there(a)).toBe(true)
    m.set(1, working(1, 0))
    run(sc, m, 2500)
    expect(a.place).toBe('read')
    run(sc, m, 1000)
    expect(a.place).toBe('desk')
    run(sc, m, 8000)
    expect(a.pos).toEqual(seatSpots(0).stand)
    expect(a.spot).toBeNull()
  })
  test('web goes to a window, plan to the whiteboard, Bash stays at the desk', () => {
    const { sc, m } = world(working(1, 0, 'WebFetch'), working(2, 1, 'TodoWrite'), working(3, 2, 'Bash'))
    run(sc, m, 3000)
    expect(sc.actors.get(1)!.place).toBe('web')
    expect(sc.actors.get(2)!.place).toBe('plan')
    expect(sc.actors.get(3)!.place).toBe('desk')
    expect(SPOTS[sc.actors.get(1)!.spot!]!.kind).toBe('web')
    expect(SPOTS[sc.actors.get(2)!.spot!]!.kind).toBe('plan')
  })
  test('the nearest free spot is taken, two actors never share one', () => {
    const { sc, m } = world(working(1, 0, 'Grep'), working(2, 2, 'Glob'))
    run(sc, m, 3000)
    const [a, b] = [sc.actors.get(1)!, sc.actors.get(2)!]
    expect(a.place).toBe('read')
    expect(b.place).toBe('read')
    expect(a.spot).not.toBe(b.spot)
  })
  test('with no free spot of the kind the actor stays at its desk, and gets one when it frees up', () => {
    const { sc, m } = world(working(1, 0, 'Read'), working(2, 1, 'Read'), working(3, 2, 'Read'), working(4, 3, 'Read'))
    run(sc, m, 3500)
    const places = [1, 2, 3, 4].map((p) => sc.actors.get(p)!.place)
    expect(places.filter((p) => p === 'read').length).toBe(3)
    expect(places.filter((p) => p === 'desk').length).toBe(1)
    m.delete(1)
    sc.sync(m.values())
    run(sc, m, 6000)
    expect([2, 3, 4].map((p) => sc.actors.get(p)!.place)).toEqual(['read', 'read', 'read'])
  })
  test('a stale session is frozen where it is', () => {
    const { sc, m } = world(working(1, 0, 'Read'))
    run(sc, m, 3000)
    const a = sc.actors.get(1)!
    m.set(1, sv(1, 0, { status: 'stale' }))
    run(sc, m, 10_000)
    expect(a.place).toBe('read')
  })
  test('a permission wait counts as no tool: after 3 s the actor is back at its desk', () => {
    const { sc, m } = world(working(1, 0, 'Read'))
    run(sc, m, 3000)
    m.set(1, sv(1, 0, { status: 'waiting_perm', tool: 'Read' }))
    run(sc, m, 3500)
    expect(sc.actors.get(1)!.place).toBe('desk')
  })
})

describe('subagent walkers', () => {
  const agent = (id: string, tool?: string) => ({ id, type: 'Explore', desc: 'd', startedAt: 0, ...(tool ? { tool } : {}) })
  test('a subagent stands at its home, goes to the window on its own tool, the owner stays', () => {
    const { sc, m } = world(working(1, 0, undefined, { agents: [agent('a1', 'WebFetch')] }))
    const h = sc.helpers.get('1:a1')!
    expect(h.pos).toEqual(seatSpots(0).agents[0]!)
    run(sc, m, 3000)
    expect(h.place).toBe('web')
    expect(sc.actors.get(1)!.place).toBe('desk')
    run(sc, m, 8000)
    expect(there(h)).toBe(true)
    m.set(1, working(1, 0, undefined, { agents: [agent('a1')] }))
    run(sc, m, 4000)
    expect(h.place).toBe('desk')
  })
  test('a subagent that ends frees its spot and disappears', () => {
    const { sc, m } = world(working(1, 0, undefined, { agents: [agent('a1', 'Read')] }))
    run(sc, m, 3000)
    expect(sc.helpers.get('1:a1')!.place).toBe('read')
    m.set(1, working(1, 0))
    run(sc, m, 200)
    expect(sc.helpers.size).toBe(0)
    // the three shelf spots are all free again: three readers get one each
    for (const [pid, seat] of [[2, 4], [3, 5], [4, 6]] as const) m.set(pid, working(pid, seat, 'Read'))
    sc.sync(m.values(), true)
    run(sc, m, 3000)
    expect([2, 3, 4].map((p) => sc.actors.get(p)!.place)).toEqual(['read', 'read', 'read'])
  })
  test('no subagent is drawn while its owner is still walking in', () => {
    const m = new Map([[1, working(1, 0, undefined, { agents: [agent('a1')] })]])
    const sc = new Scene()
    sc.sync(m.values())
    expect(sc.helpers.size).toBe(0)
    run(sc, m, 10_000)
    expect(sc.helpers.size).toBe(1)
  })
  test('a second subagent takes the second home spot', () => {
    const { sc } = world(working(1, 0, undefined, { agents: [agent('a1'), agent('a2')] }))
    expect(sc.helpers.get('1:a2')!.home).toEqual(seatSpots(0).agents[1]!)
  })
})
```

Append to `web/sprites.spec.ts`:
```ts
describe('hits', () => {
  test('two subagents of one type have their own hit, key and task, a session shows its given name', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const agents = [
      { id: 'a', type: 'Explore', desc: 'd1', task: 't1', startedAt: 0 },
      { id: 'b', type: 'Explore', desc: 'd2', startedAt: 0 },
    ]
    const sessions = new Map([[1, sv(1, 0, { agents })]])
    sc.sync(sessions.values(), true)
    const hits = drawFrame(p, sc, sessions, 0, new Map([[1, 'amber otter']]))
    const ag = hits.filter((h) => h.kind === 'agent')
    expect(ag.map((h) => h.key)).toEqual(['agent:1:a', 'agent:1:b'])
    expect(ag.map((h) => h.task)).toEqual(['t1', 'd2'])
    expect(hits.find((h) => h.kind === 'session')).toMatchObject({ key: 'session:1', name: 'amber otter' })
    expect(drawFrame(new Painter(CANVAS_W, CANVAS_H), sc, sessions, 0).find((h) => h.kind === 'session')!.name).toBe('s1')
  })
})
```

- [ ] **Step 2: Run, expect failure**

Run: `bun test web`
Expected: FAIL (`sc.tick` is not a function, `place` undefined).

- [ ] **Step 3: Implement**

Replace `web/scene.ts` entirely:
```ts
// Who is where in the room: actors and subagents walking to their desk, to a spot by kind of work, or to the door; paper planes in flight.
import { toolKind } from '../shared/tools'
import type { SessionView } from '../shared/wire'
import { DOOR_POS, seatSpots, walkable, type GridPt } from './layout'
import { Hysteresis } from './moves'
import { bfs } from './path'
import { SPOTS, type Place } from './spots'

export const SPEED = 2.5 // cells per second
export const FLIGHT_MS = 1500

export type Walker = { pos: GridPt; path: GridPt[]; target: GridPt; home: GridPt; place: Place; spot: number | null; hyst: Hysteresis }
export type Actor = Walker & { pid: number; leaving: boolean }
export type Helper = Walker & { pid: number; agentId: string }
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
  helpers = new Map<string, Helper>() // subagents, key "<pid>:<agentId>"
  flights: PlaneFlight[] = []
  private taken = new Set<number>() // indexes into SPOTS

  sync(sessions: Iterable<SessionView>, instant = false): void {
    const list = [...sessions]
    const seen = new Set<number>()
    for (const s of list) {
      if (s.seat === null) continue
      seen.add(s.pid)
      const spot = seatSpots(s.seat).stand
      const a = this.actors.get(s.pid)
      if (!a) {
        this.actors.set(s.pid, {
          pid: s.pid, pos: instant ? { ...spot } : { ...DOOR_POS }, path: instant ? [] : route(DOOR_POS, spot), target: spot, home: spot,
          place: 'desk', spot: null, hyst: new Hysteresis(), leaving: false,
        })
      } else if (a.leaving || !same(a.home, spot)) {
        this.release(a)
        a.leaving = false
        a.home = spot
        a.place = 'desk'
        a.target = spot
        a.path = route(a.pos, spot)
      }
    }
    for (const a of this.actors.values()) {
      if (!seen.has(a.pid) && !a.leaving) {
        this.release(a)
        a.leaving = true
        a.target = DOOR_POS
        a.path = route(a.pos, DOOR_POS)
      }
    }
    this.syncHelpers(list)
  }

  // Called once per frame with the epoch clock: each walker's tool feeds its hysteresis and may change where it goes.
  tick(sessions: ReadonlyMap<number, SessionView>, wall: number): void {
    this.syncHelpers(sessions.values())
    for (const a of this.actors.values()) {
      const s = sessions.get(a.pid)
      if (a.leaving || !s || s.status === 'stale') continue
      const kind = s.status === 'working' && s.tool ? toolKind(s.tool) : null
      this.go(a, a.hyst.observe(kind, wall))
    }
    for (const h of this.helpers.values()) {
      const s = sessions.get(h.pid)
      const ag = s?.agents.find((x) => x.id === h.agentId)
      if (!s || !ag || s.status === 'stale') continue
      this.go(h, h.hyst.observe(ag.tool ? toolKind(ag.tool) : null, wall))
    }
  }

  step(dtMs: number): void {
    const d = (SPEED * dtMs) / 1000
    for (const a of [...this.actors.values()]) {
      this.advance(a, d)
      if (a.leaving && a.path.length === 0) this.actors.delete(a.pid)
    }
    for (const h of this.helpers.values()) this.advance(h, d)
  }

  addFlight(from: GridPt, to: GridPt, now: number): void {
    this.flights.push({ from: { ...from }, to: { ...to }, t0: now })
  }

  prune(now: number): void {
    this.flights = this.flights.filter((f) => now - f.t0 <= FLIGHT_MS)
  }

  private advance(w: Walker, d: number): void {
    let left = d
    while (left > 0 && w.path.length > 0) {
      const t = w.path[0] as GridPt
      const dx = t.gx - w.pos.gx
      const dy = t.gy - w.pos.gy
      const dist = Math.hypot(dx, dy)
      if (dist <= left) {
        w.pos = { ...t }
        w.path.shift()
        left -= dist
      } else {
        w.pos = { gx: w.pos.gx + (dx / dist) * left, gy: w.pos.gy + (dy / dist) * left }
        left = 0
      }
    }
  }

  private release(w: Walker): void {
    if (w.spot !== null) this.taken.delete(w.spot)
    w.spot = null
  }

  private nearestFree(kind: Place, from: GridPt): number | null {
    let best: number | null = null
    let bestD = Infinity
    SPOTS.forEach((s, i) => {
      if (s.kind !== kind || this.taken.has(i)) return
      const d = Math.hypot(s.at.gx - from.gx, s.at.gy - from.gy)
      if (d < bestD) {
        best = i
        bestD = d
      }
    })
    return best
  }

  // Send a walker to a place: back to its home, or to the nearest free spot of that kind (none free: it stays, and the next tick tries again).
  private go(w: Walker, want: Place): void {
    if (want === 'desk') {
      if (w.place === 'desk') return
      this.release(w)
      w.place = 'desk'
      w.target = w.home
      w.path = route(w.pos, w.home)
      return
    }
    if (w.place === want && w.spot !== null) return
    const i = this.nearestFree(want, w.pos)
    if (i === null) return
    this.release(w)
    this.taken.add(i)
    w.spot = i
    w.place = want
    w.target = (SPOTS[i] as (typeof SPOTS)[number]).at
    w.path = route(w.pos, w.target)
  }

  private syncHelpers(sessions: Iterable<SessionView>): void {
    const want = new Map<string, { owner: Actor; pid: number; agentId: string; home: GridPt }>()
    for (const s of sessions) {
      const owner = this.actors.get(s.pid)
      if (!owner || owner.leaving || s.seat === null) continue
      const homes = seatSpots(s.seat).agents
      s.agents.slice(0, homes.length).forEach((ag, i) => want.set(`${s.pid}:${ag.id}`, { owner, pid: s.pid, agentId: ag.id, home: homes[i] as GridPt }))
    }
    for (const [key, h] of [...this.helpers]) {
      if (want.has(key)) continue
      this.release(h)
      this.helpers.delete(key)
    }
    for (const [key, w] of want) {
      const h = this.helpers.get(key)
      if (!h) {
        if (w.owner.path.length > 0) continue
        this.helpers.set(key, { pid: w.pid, agentId: w.agentId, pos: { ...w.home }, path: [], target: w.home, home: w.home, place: 'desk', spot: null, hyst: new Hysteresis() })
      } else if (!same(h.home, w.home)) {
        h.home = w.home
        if (h.place === 'desk') {
          h.target = w.home
          h.path = route(h.pos, w.home)
        }
      }
    }
  }
}
```

In `web/sprites.ts`:

Imports: add `import { SPOTS } from './spots'` and change the scene import to `import { FLIGHT_MS, type Scene, type Walker } from './scene'`.

Add before `drawFrame` (replacing the old `Hit` type):
```ts
export type Hit = { key: string; pid: number; box: Box; label: { x: number; y: number }; name: string; kind: 'session' | 'agent'; status: Status; task?: string }

// The sprite is a single front view: facing is a mirror. Walking, it faces where it goes; standing at a spot, the furniture.
function faceFlip(w: Pick<Walker, 'pos' | 'path' | 'spot'>): boolean {
  const next = w.path[0]
  if (next !== undefined) return next.gx - w.pos.gx - (next.gy - w.pos.gy) < 0
  return w.spot !== null ? (SPOTS[w.spot] as (typeof SPOTS)[number]).flip : false
}
```
Replace the signature, the actor loop and the subagent code of `drawFrame` (everything from `export function drawFrame` down to the line `items.sort(...)`; the sort, overlays and flights tail stays as it is):
```ts
export function drawFrame(p: Painter, scene: Scene, sessions: Map<number, SessionView>, now: number, names: ReadonlyMap<number, string> = new Map()): Hit[] {
  const items: Item[] = []
  const overlays: (() => void)[] = []
  const hits: Hit[] = []
  drawRugs(p, rugRepos(sessions.values()))
  for (const d of DESKS) items.push({ depth: d.gx + 1 + d.gy + 0.5, draw: () => desk(p, d.gx, d.gy) })
  for (const make of DECOR) items.push(make(p))
  for (const a of scene.actors.values()) {
    const s = sessions.get(a.pid)
    const look = lookOf(a.pid)
    const status: Status = s?.status ?? 'idle'
    const walking = a.path.length > 0
    const flip = faceFlip(a)
    items.push({ depth: a.pos.gx + a.pos.gy, draw: () => {
      const [fx, fy] = at(a.pos.gx, a.pos.gy)
      if (status === 'stale') { p.alpha = 0.55; p.grey = true }
      const bob = walking ? Math.floor(now / 150) % 2 : 0
      const box = sprite(p, AV, fx, fy - bob, look, !walking && status === 'waiting_perm', flip)
      p.alpha = 1
      p.grey = false
      hits.push({ key: `session:${a.pid}`, pid: a.pid, box, label: { x: fx + 5, y: box.y - 1 }, name: names.get(a.pid) ?? s?.displayName ?? '', kind: 'session', status })
      if (walking || !s) return
      if (status === 'working') { const g = glyphOf(s.tool ?? ''); overlays.push(() => bubble(p, fx + 10, box.y + 2, g)) }
      if (status === 'waiting_perm' && Math.floor(now / 400) % 3 !== 2) overlays.push(() => bubble(p, fx + 13, box.y - 1, 'bang', '#ff9a1f', INK, '#ffffff'))
      if (status === 'idle' && a.place === 'desk') { const lift = Math.floor(now / 300) % 3; overlays.push(() => zz(p, fx + 8, box.y - 2 - lift)) }
    } })
  }
  for (const h of scene.helpers.values()) {
    const s = sessions.get(h.pid)
    const ag = s?.agents.find((x) => x.id === h.agentId)
    if (!s || !ag) continue
    const look = lookOf(h.pid)
    items.push({ depth: h.pos.gx + h.pos.gy, draw: () => {
      const [x, y] = at(h.pos.gx, h.pos.gy)
      const box = sprite(p, MINI, x, y, { ...look, pants: '#4a4f63' })
      const kind = kindOf(ag.type)
      accessory(p, kind, box.x + box.w - 1, box.y + 8)
      if (kind) box.w += 4
      if (ag.tool) { const g = glyphOf(ag.tool); overlays.push(() => bubble(p, x + 8, box.y + 1, g)) }
      hits.push({ key: `agent:${h.pid}:${h.agentId}`, pid: h.pid, box, label: { x: x + 5, y: box.y - 1 }, name: ag.type, kind: 'agent', status: s.status, task: ag.task || ag.desc })
    } })
  }
```
(Two small v1 changes ride in this block: the idle `zz` shows only while the actor sits at its desk, and `sprite()` mirrors by `faceFlip` instead of the walking-only test.)

In `web/main.ts` make the minimum so the page keeps working until Task 13 rewrites it: in the render interval, call tick before step, and pass nothing else:
```ts
setInterval(() => {
  const now = performance.now()
  scene.tick(sessions, Date.now())
  scene.step(now - last)
```
and the hit labels still use `h.name` / `h.kind`, which exist. (Its tag key is rebuilt in Task 13.)

- [ ] **Step 4: Run, expect pass; the page builds**

Run: `bun test daemon shared web && bun build web/main.ts --outdir /tmp/os-build-check --target browser`
Expected: all pass; the bundle builds. If a v1 test in `scene.spec.ts` fails because `Actor` now needs the new fields, it constructs actors only through `sync`, so it should not.

- [ ] **Step 5: Commit**

```bash
git add web
git commit -m "feat(openspace): actors and subagents walk to a spot by tool, with hysteresis"
```

---

## Batch E: coffee

### Task 10: Coffee machine and the idle walk (`web/layout.ts`, `web/spots.ts`, `web/scene.ts`, `web/sprites.ts`)

v1 already draws a static decorative coffee machine on the right wall at `gx` 9.1. It is moved to the far end of the same wall (`gx` 14.1, cells `(14,0)` and `(15,0)`), where the free cells in front of it do not collide with a seat stand or a subagent spot, and it becomes the destination. Five spots: `(13,1) (14,1) (15,1) (15,2) (15,3)`.

Rule: an `idle` session whose `idleSince` is at least `COFFEE_MS` (10 min) old goes to the machine; it comes back when its status leaves `idle`. Debug: the page accepts `?coffee=<seconds>` (1 to 600) to shorten the delay; the daemon never sees it (Task 13 reads the parameter in `main.ts`).

**Files:**
- Modify: `web/layout.ts` (blocked cells)
- Modify: `web/spots.ts`, `web/spots.spec.ts`
- Modify: `web/scene.ts`, `web/scene.spec.ts`
- Modify: `web/sprites.ts` (machine position)

- [ ] **Step 1: Write the failing tests**

In `web/spots.spec.ts`, change the first test and add one:
```ts
  test('three at the bookshelf, four at the windows, four at the whiteboard, five at the coffee machine', () => {
    expect(ofKind('read').length).toBe(3)
    expect(ofKind('web').length).toBe(4)
    expect(ofKind('plan').length).toBe(4)
    expect(ofKind('coffee').length).toBe(5)
  })
  test('the coffee machine is against the right wall, its own cells are not walkable', () => {
    for (const s of ofKind('coffee')) expect(s.flip).toBe(false)
    expect(walkable(14, 0)).toBe(false)
    expect(walkable(15, 0)).toBe(false)
    expect(walkable(9, 0)).toBe(true)
    expect(walkable(10, 0)).toBe(true)
  })
```

Append to `web/scene.spec.ts` (the helpers `now`, `run`, `world`, `there`, `working` are from Task 9; change `world` so it accepts options: replace its definition with the one below):
```ts
const world = (...list: SessionView[]) => worldWith({}, ...list)
const worldWith = (opts: { coffeeMs?: number }, ...list: SessionView[]) => {
  const m = new Map(list.map((s) => [s.pid, s]))
  const sc = new Scene(opts)
  sc.sync(m.values(), true)
  return { sc, m }
}
const MIN = 60_000

describe('coffee', () => {
  test('an idle session goes for coffee after 10 minutes and comes back when it works again', () => {
    const { sc, m } = world(sv(1, 0, { idleSince: now - 9 * MIN }))
    const a = sc.actors.get(1)!
    run(sc, m, 30_000)
    expect(a.place).toBe('desk')
    run(sc, m, 60_000)
    expect(a.place).toBe('coffee')
    expect(there(a)).toBe(true)
    m.set(1, working(1, 0))
    run(sc, m, 10_000)
    expect(a.place).toBe('desk')
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('five share the machine, the sixth stays at its desk until a place is free', () => {
    const { sc, m } = world(...[0, 1, 2, 3, 4, 5].map((i) => sv(i + 1, i, { idleSince: now - 11 * MIN })))
    run(sc, m, 60_000)
    const at = [1, 2, 3, 4, 5, 6].map((p) => sc.actors.get(p)!)
    expect(at.filter((a) => a.place === 'coffee').length).toBe(5)
    expect(new Set(at.filter((a) => a.place === 'coffee').map((a) => a.spot)).size).toBe(5)
    expect(at.filter((a) => a.place === 'desk').length).toBe(1)
  })
  test('the delay is a Scene option', () => {
    const { sc, m } = worldWith({ coffeeMs: 20_000 }, sv(1, 0, { idleSince: now - 25_000 }))
    run(sc, m, 300)
    expect(sc.actors.get(1)!.place).toBe('coffee')
    const late = worldWith({ coffeeMs: 20_000 }, sv(1, 0, { idleSince: now - 5_000 }))
    run(late.sc, late.m, 300)
    expect(late.sc.actors.get(1)!.place).toBe('desk')
  })
  test('never for a working session, a waiting one, one with no idle time, or a stale one', () => {
    const { sc, m } = world(working(1, 0, undefined, { idleSince: now - 99 * MIN }), sv(2, 1, { status: 'waiting_perm', idleSince: now - 99 * MIN }), sv(3, 2, { idleSince: null }))
    run(sc, m, 5000)
    expect([1, 2, 3].map((p) => sc.actors.get(p)!.place)).toEqual(['desk', 'desk', 'desk'])
    const g = world(sv(1, 0, { idleSince: now - 11 * MIN }))
    run(g.sc, g.m, 60_000)
    g.m.set(1, sv(1, 0, { status: 'stale', idleSince: null }))
    run(g.sc, g.m, 20_000)
    expect(g.sc.actors.get(1)!.place).toBe('coffee')
  })
  test('a session that leaves frees its place at the machine', () => {
    const { sc, m } = world(...[0, 1, 2, 3, 4, 5].map((i) => sv(i + 1, i, { idleSince: now - 11 * MIN })))
    run(sc, m, 60_000)
    m.delete(1)
    sc.sync(m.values())
    run(sc, m, 60_000)
    expect([2, 3, 4, 5, 6].map((p) => sc.actors.get(p)!.place)).toEqual(['coffee', 'coffee', 'coffee', 'coffee', 'coffee'])
  })
})
```

- [ ] **Step 2: Run, expect failure**

Run: `bun test web`
Expected: FAIL (no coffee spots, `Scene` takes no options).

- [ ] **Step 3: Implement**

`web/spots.ts`: append to `SPOTS` (before the closing bracket):
```ts
  // coffee machine, right wall
  { kind: 'coffee', at: { gx: 13.5, gy: 1.3 }, flip: false },
  { kind: 'coffee', at: { gx: 14.5, gy: 1.3 }, flip: false },
  { kind: 'coffee', at: { gx: 15.5, gy: 1.3 }, flip: false },
  { kind: 'coffee', at: { gx: 15.5, gy: 2.4 }, flip: false },
  { kind: 'coffee', at: { gx: 15.5, gy: 3.4 }, flip: false },
```

`web/layout.ts`: in `BLOCKED`, remove `'9,0', '10,0'` (the old machine) and add the new one:
```ts
const BLOCKED = new Set<string>(['0,0', '0,1', '14,0', '15,0', '12,0', '4,0', '0,12'])
```

`web/sprites.ts`: in `DECOR`, replace the coffee entry:
```ts
  (p) => ({ depth: 14.9, draw: () => coffee(p, 14.1, 0.15) }),
```

`web/scene.ts`:
```ts
export const COFFEE_MS = 10 * 60_000 // an idle session this old goes for coffee
```
In the class, add a constructor and the option:
```ts
  private coffeeMs: number

  constructor(opts: { coffeeMs?: number } = {}) {
    this.coffeeMs = opts.coffeeMs ?? COFFEE_MS
  }
```
and in `tick`, in the actor loop, replace the two lines `const kind = ...` and `this.go(a, a.hyst.observe(kind, wall))` with:
```ts
      const kind = s.status === 'working' && s.tool ? toolKind(s.tool) : null
      const settled = a.hyst.observe(kind, wall)
      const coffee = s.status === 'idle' && s.idleSince !== null && wall - s.idleSince >= this.coffeeMs
      this.go(a, coffee ? 'coffee' : settled)
```
(The hysteresis keeps being fed while idle, so a session that wakes up with a `Read` goes to the shelf only after its 2 s, not straight from the machine.)

- [ ] **Step 4: Run, expect pass**

Run: `bun test daemon shared web`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add web
git commit -m "feat(openspace): idle sessions walk to the coffee machine after 10 minutes"
```

---
## Batch F: micro-animations

All procedural, 2 to 4 frames, driven by the page clock `now` (`performance.now()`) plus a per-actor phase so two avatars never move in step. No new data. The pixel offsets below are exact and deterministic, but they are drawn on a sprite nobody has seen animated yet: the final live check (Task 16) is where they get tuned by eye. All the offsets live in `overlay()` and in the constants of `web/anim.ts`, nowhere else.

Avatar-local pixels (the `AV` sprite is 14 wide by 26 tall, `x0,y0` its top-left): eyes at `(4,6) (9,6) (4,7) (9,7)`, mouth `(7,9) (8,9)`, chin rows 10 to 11, shirt rows 12 to 17, hands (skin) at `(1,15..17)` and `(12,15..17)`. The desk hides the avatar's legs.

### Task 11: Poses and frame timing (`web/anim.ts`)

**Files:**
- Create: `web/anim.ts`
- Create: `web/anim.spec.ts`

- [ ] **Step 1: Write the failing tests**

`web/anim.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import type { Status } from '../shared/wire'
import { blinking, dots, idleAct, keyLit, lean, pageFrame, phaseOf, poseOf, scroll, sipping, steam, typingHand, waveHand } from './anim'
import type { Place } from './spots'

const pose = (over: { status?: Status; tool?: string; place?: Place; walking?: boolean }) => poseOf({ status: 'idle', place: 'desk', walking: false, ...over })

describe('poseOf', () => {
  test('at the desk: idle, typing with a tool, thinking without one', () => {
    expect(pose({})).toBe('idle')
    expect(pose({ status: 'working', tool: 'Bash' })).toBe('type')
    expect(pose({ status: 'working', tool: 'Edit' })).toBe('type')
    expect(pose({ status: 'working' })).toBe('think')
  })
  test('at a spot, the spot decides', () => {
    expect(pose({ status: 'working', tool: 'Read', place: 'read' })).toBe('read')
    expect(pose({ status: 'working', tool: 'WebFetch', place: 'web' })).toBe('web')
    expect(pose({ status: 'working', tool: 'TodoWrite', place: 'plan' })).toBe('type')
    expect(pose({ place: 'coffee' })).toBe('sip')
  })
  test('a permission wait waves, wherever the actor stands', () => {
    expect(pose({ status: 'waiting_perm' })).toBe('wave')
    expect(pose({ status: 'waiting_perm', place: 'read' })).toBe('wave')
  })
  test('walking beats everything but silence; a stale session does not move at all', () => {
    expect(pose({ status: 'working', tool: 'Bash', walking: true })).toBe('walk')
    expect(pose({ status: 'waiting_perm', walking: true })).toBe('walk')
    expect(pose({ status: 'stale' })).toBe('still')
    expect(pose({ status: 'stale', walking: true })).toBe('still')
  })
})

describe('frame timing', () => {
  test('typing hands alternate every 160 ms, one to six keys, monitor text scrolls', () => {
    expect([0, 160, 320, 480].map(typingHand)).toEqual([0, 1, 0, 1])
    for (let t = 0; t < 2000; t += 37) {
      expect(keyLit(t)).toBeGreaterThanOrEqual(0)
      expect(keyLit(t)).toBeLessThan(6)
      expect(scroll(t)).toBeGreaterThanOrEqual(0)
      expect(scroll(t)).toBeLessThan(6)
    }
    expect(new Set(Array.from({ length: 30 }, (_, i) => scroll(i * 140))).size).toBe(6)
  })
  test('a blink lasts 140 ms every 3.4 s', () => {
    expect([0, 139, 140, 3399, 3400, 3539, 3540].map(blinking)).toEqual([true, true, false, false, true, true, false])
  })
  test('the idle cycle is 12 s: a stretch, then a look left and a look right, otherwise nothing', () => {
    expect([0, 7999, 8000, 8899, 8900, 9999, 10000, 10449, 10450, 10899, 10900, 11999].map(idleAct)).toEqual(['none', 'none', 'stretch', 'stretch', 'none', 'none', 'left', 'left', 'right', 'right', 'none', 'none'])
    expect(idleAct(20_000)).toBe('stretch')
  })
  test('pages flip, steam rises, a sip is a short moment, the hand waves, dots count to three', () => {
    expect([0, 600, 1200, 1800, 2400].map(pageFrame)).toEqual([0, 1, 2, 3, 0])
    expect([0, 260, 520, 780].map(steam)).toEqual([0, 1, 2, 0])
    expect([0, 799, 800, 5999, 6000].map(sipping)).toEqual([true, true, false, false, true])
    expect([0, 220, 440].map(waveHand)).toEqual([0, 1, 0])
    expect([0, 380, 760, 1140].map(dots)).toEqual([1, 2, 3, 1])
    expect([0, 1100].map(lean)).toEqual([0, 1])
  })
  test('the phase is stable per pid, inside one cycle, and differs between pids', () => {
    expect(phaseOf(42)).toBe(phaseOf(42))
    const phases = Array.from({ length: 20 }, (_, i) => phaseOf(1000 + i))
    for (const f of phases) {
      expect(f).toBeGreaterThanOrEqual(0)
      expect(f).toBeLessThan(12_000)
    }
    expect(new Set(phases).size).toBeGreaterThan(15)
  })
})
```

- [ ] **Step 2: Run, expect failure**

Run: `bun test web`
Expected: FAIL (`./anim` not found).

- [ ] **Step 3: Implement**

`web/anim.ts`:
```ts
// Which pose an avatar is in and which frame of it, from state and the page clock. Pure: `t` is `now + phaseOf(pid)`.
import { fnv1a } from '../shared/hash'
import type { Status } from '../shared/wire'
import type { Place } from './spots'

export type Pose = 'still' | 'walk' | 'wave' | 'type' | 'think' | 'read' | 'web' | 'sip' | 'idle'
export type PoseIn = { status: Status; tool?: string; place: Place; walking: boolean }

export function poseOf(i: PoseIn): Pose {
  if (i.status === 'stale') return 'still'
  if (i.walking) return 'walk'
  if (i.status === 'waiting_perm') return 'wave'
  if (i.place === 'coffee') return 'sip'
  if (i.place === 'read') return 'read'
  if (i.place === 'web') return 'web'
  if (i.place === 'plan') return 'type' // writing on the board: the same hand motion, without monitor or keys
  if (i.status === 'working') return i.tool ? 'type' : 'think'
  return 'idle'
}

export const phaseOf = (pid: number): number => fnv1a(`phase:${pid}`) % 12_000

export const typingHand = (t: number): 0 | 1 => (Math.floor(t / 160) % 2) as 0 | 1
export const keyLit = (t: number): number => Math.floor(t / 110) % 6
export const scroll = (t: number): number => Math.floor(t / 140) % 6
export const pageFrame = (t: number): number => Math.floor(t / 600) % 4
export const lean = (t: number): 0 | 1 => (Math.floor(t / 1100) % 2) as 0 | 1
export const blinking = (t: number): boolean => t % 3400 < 140
export const steam = (t: number): number => Math.floor(t / 260) % 3
export const sipping = (t: number): boolean => t % 6000 < 800
export const waveHand = (t: number): 0 | 1 => (Math.floor(t / 220) % 2) as 0 | 1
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

- [ ] **Step 4: Run, expect pass**

Run: `bun test web`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add web/anim.ts web/anim.spec.ts
git commit -m "feat(openspace): poses and frame timing for the avatars"
```

---

### Task 12: Draw the animations (`web/sprites.ts`)

What is drawn, per pose (spec section 6):
- `type` at a desk: hands alternate on the keyboard (two skin blocks at waist height, one up and one down, swapping), one or two keys of the desk's keyboard light up, three green lines scroll on the monitor. At the whiteboard (`plan`) only the hand motion.
- `think`: a hand on the chin and a bubble of one, two, three dots that follows `dots(t)`.
- `read` at the shelf: a book held at chest height, the page flips through 4 frames. `web` at a window: the avatar leans by one pixel toward the window, 1.1 s each way.
- `idle` at the desk: blink, now and then a stretch (both arms up) or a look to the left then the right. The v1 `zz` bubble stays while idle at the desk.
- `sip` at the machine: a cup in hand, raised toward the mouth for 0.8 s every 6 s, steam above it, steam above the machine's own cup while someone stands there.
- `wave` (permission wait): the raised hand alternates between two positions every 220 ms.

**Files:**
- Modify: `web/sprites.ts`
- Modify: `web/sprites.spec.ts`

- [ ] **Step 1: Write the failing tests**

In `web/sprites.spec.ts`, extend the imports: `import { phaseOf, type Pose } from './anim'` and add `overlay` to the sprites import. Append:
```ts
const sig = (d: Uint8ClampedArray) => {
  let h = 0
  for (let i = 0; i < d.length; i += 3) h = (Math.imul(h, 31) + (d[i] as number)) | 0
  return h
}
const frameOf = (s: SessionView, now: number) => {
  const p = new Painter(CANVAS_W, CANVAS_H)
  const sc = new Scene()
  const m = new Map([[s.pid, s]])
  sc.sync(m.values(), true)
  drawFrame(p, sc, m, now)
  return p.data
}
const paint = (pose: Pose, t: number, flip = false) => {
  const p = new Painter(40, 40)
  overlay(p, pose, t, 10, 5, lookOf(1), flip)
  return p.data
}
const blank = (d: Uint8ClampedArray) => d.every((v) => v === 0)

describe('micro-animations', () => {
  test('idle: a blink paints the lids, open eyes paint nothing', () => {
    expect(blank(paint('idle', 0))).toBe(false)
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
    expect(sig(paint('type', 0))).not.toBe(sig(paint('type', 160)))
    expect(sig(paint('type', 0))).not.toBe(sig(paint('type', 0, true)))
  })
  test('read: the page flips; sip: the cup rises for a moment and the steam moves; think: the hand is on the chin', () => {
    expect(sig(paint('read', 0))).not.toBe(sig(paint('read', 600)))
    expect(sig(paint('sip', 0))).not.toBe(sig(paint('sip', 3000)))
    expect(sig(paint('sip', 3000))).not.toBe(sig(paint('sip', 3260)))
    expect(blank(paint('think', 0))).toBe(false)
  })
  test('walking, a stale session and a plain web stand paint no overlay', () => {
    for (const pose of ['walk', 'still', 'wave'] as const) expect(blank(paint(pose, 0))).toBe(true)
  })
  test('a session typing at its desk animates the hands, the keys and the monitor', () => {
    const s = sv(1, 0, { tool: 'Bash' })
    const sigs = new Set<number>()
    for (let t = 0; t < 1000; t += 40) sigs.add(sig(frameOf(s, t)))
    expect(sigs.size).toBeGreaterThan(2)
  })
  test('a session waiting for permission waves its raised hand', () => {
    const s = sv(1, 0, { status: 'waiting_perm' })
    expect(sig(frameOf(s, 0))).not.toBe(sig(frameOf(s, 220)))
    expect(phaseOf(1)).toBeGreaterThanOrEqual(0)
  })
  test('a working session without a tool shows a thinking bubble whose dots count', () => {
    const s = sv(1, 0)
    const sigs = new Set<number>()
    for (let t = 0; t < 1200; t += 380) sigs.add(sig(frameOf(s, t)))
    expect(sigs.size).toBeGreaterThan(1)
  })
})
```
(`lookOf` is already imported by the file's first import line.)

- [ ] **Step 2: Run, expect failure**

Run: `bun test web`
Expected: FAIL (`overlay` is not exported).

- [ ] **Step 3: Implement**

In `web/sprites.ts`:

(a) Import:
```ts
import { blinking, dots, idleAct, keyLit, lean, pageFrame, phaseOf, poseOf, scroll, sipping, steam, typingHand, waveHand, type Pose } from './anim'
```

(b) Add three glyphs to `GLYPH` (the existing `dots` stays for unknown tools):
```ts
  think1: ['.....', '.....', '..#..', '.....', '.....'],
  think2: ['.....', '.....', '.#.#.', '.....', '.....'],
  think3: ['.....', '.....', '#.#.#', '.....', '.....'],
```

(c) Replace `sprite()` with a version whose raised hand has two positions, and export it with its rows:
```ts
export function sprite(p: Painter, rows: string[], fx: number, fy: number, look: Look, raise = false, flip = false, hand: 0 | 1 = 0): Box {
  const pal: Record<string, string> = {
    O: INK, E: INK, H: look.hair, h: shade(look.hair, 0.75), S: look.skin, s: shade(look.skin, 0.85), m: shade(look.skin, 0.7),
    T: look.shirt, t: shade(look.shirt, 0.78), P: look.pants ?? '#34406a', B: '#2a2a33',
  }
  const w = rows[0]!.length, h = rows.length
  const rs = raise ? rows.map((r, i) => (i >= 15 && i <= 17 ? `${r.slice(0, 11)}O..` : r)) : rows
  const x0 = Math.round(fx - w / 2), y0 = Math.round(fy - h + 1)
  rs.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') p.px(x0 + (flip ? w - 1 - x : x), y0 + y, pal[ch]!) }))
  if (raise) {
    for (let y = 7; y <= 15; y++) { p.px(x0 + 12, y0 + y, INK); p.px(x0 + 13, y0 + y, look.skin); p.px(x0 + 14, y0 + y, INK) }
    const sx = hand === 1 ? -1 : 0 // the hand tilts toward the body on the second frame, staying inside the box
    for (const [dx, dy] of [[12, 4], [13, 4], [14, 4], [11, 5], [15, 5], [11, 6], [15, 6]]) p.px(x0 + dx + sx, y0 + dy, INK)
    for (const [dx, dy] of [[12, 5], [13, 5], [14, 5], [12, 6], [13, 6], [14, 6]]) p.px(x0 + dx + sx, y0 + dy, look.skin)
  }
  return { x: x0, y: y0, w: raise ? w + 2 : w, h }
}
```
(Delete the old `function sprite`; its callers keep the same first seven arguments.)

(d) Add the overlay painter after `zz`:
```ts
const GOLD = '#ffd84a'
const EYES: [number, number][] = [[4, 6], [9, 6], [4, 7], [9, 7]]

// An arm held up, centred on column cx of the avatar (13 is the right arm, 0 the left): same drawing as the raised hand of a permission wait.
function armUp(q: (dx: number, dy: number, c: string) => void, cx: number, skin: string): void {
  for (let y = 7; y <= 15; y++) { q(cx - 1, y, INK); q(cx, y, skin); q(cx + 1, y, INK) }
  for (const [dx, dy] of [[-1, 4], [0, 4], [1, 4], [-2, 5], [2, 5], [-2, 6], [2, 6]]) q(cx + dx, dy, INK)
  for (const [dx, dy] of [[-1, 5], [0, 5], [1, 5], [-1, 6], [0, 6], [1, 6]]) q(cx + dx, dy, skin)
}

// Frame-dependent pixels drawn over the base avatar. x0,y0 is the sprite's top-left, flip mirrors it like the sprite.
export function overlay(p: Painter, pose: Pose, t: number, x0: number, y0: number, look: Look, flip: boolean): void {
  const q = (dx: number, dy: number, c: string) => p.px(x0 + (flip ? 13 - dx : dx), y0 + dy, c)
  const skin = look.skin
  const eyes = (shift: number) => {
    for (const [x, y] of EYES) q(x, y, skin)
    for (const x of [4, 9]) { q(x + shift, 6, INK); q(x + shift, 7, INK) }
  }
  switch (pose) {
    case 'idle': {
      if (blinking(t)) { for (const [x, y] of EYES) q(x, y, skin); q(4, 7, INK); q(9, 7, INK) }
      const act = idleAct(t)
      if (act === 'left') eyes(-1)
      else if (act === 'right') eyes(1)
      else if (act === 'stretch') { armUp(q, 13, skin); armUp(q, 0, skin) }
      break
    }
    case 'type': {
      const f = typingHand(t)
      for (const [bx, up] of [[3, f === 0], [9, f === 1]] as const) {
        const y = up ? 15 : 16
        for (let dx = 0; dx < 2; dx++) { q(bx + dx, y, skin); q(bx + dx, y + 1, skin); q(bx + dx, y + 2, INK) }
      }
      break
    }
    case 'think':
      for (const [x, y] of [[9, 10], [10, 10], [9, 11], [10, 11]]) q(x, y, skin)
      for (const [x, y] of [[11, 10], [11, 11], [9, 12], [10, 12]]) q(x, y, INK)
      break
    case 'read': {
      for (let y = 13; y <= 17; y++) for (let x = 4; x <= 9; x++) q(x, y, y === 13 || y === 17 || x === 4 || x === 9 ? INK : '#e8dcc0')
      for (let y = 14; y <= 16; y++) q(6, y, '#8a5a36')
      const page = pageFrame(t)
      for (let y = 14; y <= 15; y++) q(7 + (page % 2), y, '#ffffff')
      if (page >= 2) q(5, 16, '#ffffff')
      break
    }
    case 'sip': {
      const dx = sipping(t) ? -2 : 0
      for (const [x, y] of [[10, 8], [11, 8], [10, 9], [11, 9]]) q(x + dx, y, '#ffffff')
      for (const [x, y] of [[9, 8], [9, 9], [12, 8], [12, 9], [10, 7], [11, 7], [10, 10], [11, 10]]) q(x + dx, y, INK)
      q(10 + dx, 11, skin)
      q(11 + dx, 11, skin)
      const s = steam(t)
      p.alpha = 0.8
      q(10 + dx, 6 - (s % 3), '#ffffff')
      q(11 + dx, 4 - ((s + 1) % 3), '#ffffff')
      p.alpha = 1
      break
    }
    default:
      break // walk, still, wave (the raised hand is the sprite's own) and web (a one pixel lean) draw nothing here
  }
}
```

(e) `desk()` gets an optional animation time (it is the typist's `now + phase`, `null` when nobody types there). Change its signature and append the animation at the end of the function body:
```ts
function desk(p: Painter, gx: number, gy: number, t: number | null = null): void {
```
```ts
  if (t === null) return
  const k = keyLit(t)
  for (const lit of [k, (k + 3) % 6]) {
    const [x, y] = at(gx + 0.25 + lit * 0.09, gy + 0.22, 13)
    p.px(x, y, GOLD)
  }
  const sc = scroll(t)
  for (let i = 0; i < 3; i++) {
    const z = 17 + ((i * 2 + sc) % 6)
    const a = at(gx + 1.55, gy + 0.27, z), b = at(gx + 1.75 + (i % 2) * 0.1, gy + 0.27, z)
    p.line(a[0], a[1], b[0], b[1], '#7dff9a')
  }
```
(`GOLD` is declared further down the file than `desk`; move the `const GOLD` line above `desk` so it is initialised before use at call time, or keep it where it is: it is only read when `desk` runs, after module load, so either works.)

(f) Steam on the machine's cup: change `coffee`'s signature and add at its end, and make `DECOR` entries receive the steam frame:
```ts
function coffee(p: Painter, gx: number, gy: number, steamFrame: number | null = null): void {
```
```ts
  if (steamFrame === null) return
  const [sx, sy] = at(gx + 0.95, gy + 0.35, 17 + steamFrame * 2)
  p.alpha = 0.8
  p.px(sx, sy, '#ffffff')
  p.px(sx + 1, sy - 2, '#ffffff')
  p.px(sx - 1, sy - 4, '#ffffff')
  p.alpha = 1
```
```ts
const DECOR: ((p: Painter, steamFrame: number | null) => Item)[] = [
  (p) => ({ depth: 1.2, draw: () => shelf(p, 0.05, 0.1) }),
  (p, steamFrame) => ({ depth: 14.9, draw: () => coffee(p, 14.1, 0.15, steamFrame) }),
  (p) => ({ depth: 13.5, draw: () => plant(p, 12.2, 0.3, false) }),
  (p) => ({ depth: 5.5, draw: () => plant(p, 4.2, 0.25, false) }),
  (p) => ({ depth: 13.5, draw: () => plant(p, 0.25, 12.2, true) }),
]
```
(Keep whatever depths and positions the `DECOR` entries have after Tasks 6 to 10; only the two signatures change.)

(g) In `drawFrame`: compute the typists and the machine's steam, and use the pose in the actor block. Replace the two `for` lines that push desks and decor:
```ts
  const typists = new Map<number, number>() // seat -> animation time of whoever types at that desk
  let sipper = false
  for (const a of scene.actors.values()) {
    const s = sessions.get(a.pid)
    if (!s || s.seat === null || a.path.length > 0 || a.leaving) continue
    if (a.place === 'coffee') sipper = true
    if (a.place === 'desk' && poseOf({ status: s.status, tool: s.tool, place: a.place, walking: false }) === 'type') typists.set(s.seat, now + phaseOf(a.pid))
  }
  DESKS.forEach((d, i) => items.push({ depth: d.gx + 1 + d.gy + 0.5, draw: () => desk(p, d.gx, d.gy, typists.get(i) ?? null) }))
  for (const make of DECOR) items.push(make(p, sipper ? steam(now) : null))
```
and in the actor block replace the `const bob = ...` and `const box = sprite(...)` lines (they sit before the `p.alpha = 1` reset, so a stale avatar's overlay is greyed too) with:
```ts
      const t = now + phaseOf(a.pid)
      const pose = poseOf({ status, tool: s?.tool, place: a.place, walking })
      const lx = pose === 'web' ? lean(t) * (flip ? -1 : 1) : 0
      const bob = walking ? Math.floor(now / 150) % 2 : 0
      const box = sprite(p, AV, fx + lx, fy - bob, look, pose === 'wave', flip, waveHand(t))
      overlay(p, pose, t, box.x, box.y, look, flip)
```
and replace the `if (status === 'working') ...` line after the `hits.push` with:
```ts
      if (status === 'working') { const g = s.tool ? glyphOf(s.tool) : `think${dots(t)}`; overlays.push(() => bubble(p, fx + 10, box.y + 2, g)) }
```
(`t` is declared in the draw closure above, so it is in scope. A stale session gets pose `still`: no overlay and no raised hand, as in v1 where `waiting_perm` never applied to a stale status.)

- [ ] **Step 4: Run, expect pass; the page builds**

Run: `bun test daemon shared web && bun build web/main.ts --outdir /tmp/os-build-check --target browser`
Expected: all pass; builds. If the existing test `hit boxes cover the raised arm and the accessory` fails on width 16, the hand shift went the wrong way: `sx` must be `-1` or `0`, never positive.

- [ ] **Step 5: Commit**

```bash
git add web
git commit -m "feat(openspace): typing, thinking, reading, blinking, sipping and waving frames"
```

---

## Batch G: pseudo, panel, title, docs

### Task 13: Pseudo names, subagent task bubbles and panel (`web/text.ts`, `web/panel.ts`, `web/main.ts`, `web/style.css`)

The page derives a pseudo per session from `sid` (`Pseudos`, Task 1) and shows it on the avatar's tag, in the HUD corridor chip and in the panel. The panel heading is the session name (label or folder) when it has one, else the pseudo; the panel also lists the repo and, under each subagent row, its whole task text. Above each subagent the page puts a bubble with the first 24 characters of its task (its description before the first task arrives). Bubbles and tags are DOM spans filled with `textContent`: no pixel font, no `innerHTML`.

**Files:**
- Create: `web/text.ts`, `web/text.spec.ts`, `web/panel.spec.ts`
- Modify: `web/panel.ts`, `web/main.ts`, `web/style.css`

- [ ] **Step 1: Write the failing tests**

`web/text.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { clip } from './text'

describe('clip', () => {
  test('short text is untouched', () => expect(clip('reading the router', 24)).toBe('reading the router'))
  test('long text is cut by code point with an ellipsis', () => {
    const c = clip('x'.repeat(40), 24)
    expect(Array.from(c).length).toBe(25)
    expect(c.endsWith('…')).toBe(true)
  })
  test('no trailing space before the ellipsis, and no split emoji', () => {
    expect(clip('abcdefghij klmnopqrstuvwx yz', 11)).toBe('abcdefghij…')
    expect(clip('😀'.repeat(30), 24)).toBe(`${'😀'.repeat(24)}…`)
  })
})
```

`web/panel.spec.ts`:
```ts
import { describe, expect, test } from 'bun:test'

import { headingOf } from './panel'

describe('headingOf', () => {
  test('the session name when it has a folder or a label, else the pseudo', () => {
    expect(headingOf({ cwdName: 'infra', displayName: 'lead' }, 'amber otter')).toBe('lead')
    expect(headingOf({ cwdName: '', displayName: 'pid 42' }, 'amber otter')).toBe('amber otter')
  })
})
```

- [ ] **Step 2: Run, expect failure**

Run: `bun test web`
Expected: FAIL (`./text` not found, `headingOf` not exported).

- [ ] **Step 3: Implement**

`web/text.ts`:
```ts
// The first `max` code points of a text, with an ellipsis when it was cut.
export function clip(text: string, max: number): string {
  const cps = Array.from(text)
  return cps.length > max ? `${cps.slice(0, max).join('').trimEnd()}…` : text
}
```

Replace `web/panel.ts`:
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

// The name a session goes by: its label or folder when it has one, else the pseudo from its id.
export function headingOf(s: Pick<SessionView, 'cwdName' | 'displayName'>, pseudo: string): string {
  return s.cwdName ? s.displayName : pseudo
}

export function renderPanel(root: HTMLElement, s: SessionView | null, pseudo: string, onClose: () => void): void {
  root.replaceChildren()
  root.hidden = s === null
  if (!s) return
  const head = el('div', 'panel-head')
  head.append(el('h2', '', headingOf(s, pseudo)))
  const close = el('button', 'close', 'x')
  close.setAttribute('aria-label', 'Close the panel')
  close.addEventListener('click', onClose)
  head.append(close)

  const body = el('div', 'panel-body')
  const dl = el('dl')
  for (const [k, v] of [['Pseudo', pseudo || '—'], ['Folder', s.cwdName || '—'], ['Repo', s.repo || '—'], ['Model', s.model || '—'], ['Status', s.tool && s.status === 'working' ? `${STATUS[s.status]} · ${s.tool}` : STATUS[s.status]], ['Cost', `$${s.cost.toFixed(2)}`]] as const) {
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
    if (a.task) row.append(el('div', 'agent-task', a.task))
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

`web/style.css`: append, and add `flex-wrap: wrap;` to the existing `.agent` rule:
```css
.tag.task { transform: translate(-50%, -100%); font: 500 11px ui-monospace, monospace; padding: 3px 8px; border-radius: 10px; background: #fff; color: #1c1a24; }
.agent-task { flex-basis: 100%; font-size: 12px; color: #5d5970; overflow-wrap: anywhere; }
```

Replace `web/main.ts` (v1 file with the pseudo, the debug parameter, the tick and the task bubbles added; the connection, HUD and selection logic is unchanged):
```ts
// Page glue: state from the daemon, the render loop, labels, selection and the HUD.
import { Pseudos } from '../shared/pseudo'
import type { Patch, SessionView } from '../shared/wire'
import { fitScale } from './iso'
import { CANVAS_H, CANVAS_W, DOOR_POS, seatSpots, type GridPt } from './layout'
import { renderPanel } from './panel'
import { Scene } from './scene'
import { drawFrame, drawRoom, Painter, type Hit } from './sprites'
import { clip } from './text'

const sessions = new Map<number, SessionView>()
const pseudos = new Pseudos()
let names = new Map<number, string>()
// ?coffee=<seconds>, 1 to 600, shortens the 10 minute coffee delay so the machine can be checked by eye. Page only: the daemon never sees it.
const coffeeSec = Number(new URLSearchParams(location.search).get('coffee'))
const scene = new Scene(coffeeSec >= 1 && coffeeSec <= 600 ? { coffeeMs: coffeeSec * 1000 } : {})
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

const nameOf = (pid: number): string => names.get(pid) ?? sessions.get(pid)?.displayName ?? ''
const rename = (): void => {
  names = pseudos.assign(sessions.values())
}

function posOf(pid: number): GridPt {
  const a = scene.actors.get(pid)
  if (a) return a.pos
  const s = sessions.get(pid)
  return s && s.seat !== null ? seatSpots(s.seat).stand : DOOR_POS
}

function select(pid: number | null): void {
  const same = pid !== null && pid === selected
  const top = panel.scrollTop
  selected = pid
  renderPanel(panel, pid === null ? null : sessions.get(pid) ?? null, pid === null ? '' : nameOf(pid), () => select(null))
  if (same) panel.scrollTop = top
}

type Link = 'up' | 'down' | 'retrying' | 'unpaired'
function hud(link: Link): void {
  const all = [...sessions.values()]
  $('c-sessions').textContent = `${all.length} session${all.length === 1 ? '' : 's'}`
  const agents = all.reduce((n, s) => n + s.agents.length, 0)
  $('c-agents').textContent = `${agents} subagent${agents === 1 ? '' : 's'}`
  const perms = all.filter((s) => s.status === 'waiting_perm').length
  const pe = $('c-perms')
  pe.hidden = perms === 0
  pe.textContent = `${perms} waiting for permission`
  const corridor = all.filter((s) => s.seat === null).map((s) => nameOf(s.pid))
  const ce = $('corridor')
  ce.hidden = corridor.length === 0
  ce.textContent = `corridor: ${corridor.join(', ')}`
  $('daemon').classList.toggle('down', link !== 'up')
  $('daemon-text').textContent =
    link === 'up' ? `daemon ${location.host}` : link === 'unpaired' ? 'not paired: run "openspaced pair"' : link === 'retrying' ? 'daemon unreachable, retrying' : 'connecting'
}

function apply(p: Patch): void {
  if (p.kind === 'session') sessions.set(p.session.pid, p.session)
  else if (p.kind === 'removed') {
    sessions.delete(p.pid)
    if (selected === p.pid) select(null)
  } else scene.addFlight(posOf(p.flight.from), p.flight.to === null ? DOOR_POS : posOf(p.flight.to), performance.now())
  rename()
  scene.sync(sessions.values())
  if (selected !== null) select(selected)
}

let loading = false
let buffered: Patch[] = []
let unpaired = false

// Snapshot first, then the patches that arrived while it was loading.
async function load(): Promise<boolean> {
  loading = true
  buffered = []
  try {
    const r = await fetch('/state')
    unpaired = r.status === 401
    if (!r.ok) return false
    const j = (await r.json()) as { sessions: SessionView[] }
    sessions.clear()
    for (const s of j.sessions) sessions.set(s.pid, s)
    rename()
    scene.sync(sessions.values(), scene.actors.size === 0)
    if (selected !== null && !sessions.has(selected)) select(null)
    for (const p of buffered) apply(p)
    return true
  } catch {
    return false
  } finally {
    loading = false
    buffered = []
  }
}

let delay = 1000
let retryTimer: ReturnType<typeof setTimeout> | null = null
function connect(): void {
  const es = new EventSource('/events')
  es.addEventListener('open', () => {
    delay = 1000
    void load().then((ok) => hud(ok ? 'up' : unpaired ? 'unpaired' : 'down'))
  })
  es.addEventListener('patch', (ev) => {
    let p: Patch
    try {
      p = JSON.parse((ev as MessageEvent).data) as Patch
    } catch {
      return
    }
    if (loading) buffered.push(p)
    else {
      apply(p)
      hud('up')
    }
  })
  es.addEventListener('error', () => {
    if (es.readyState !== EventSource.CLOSED) {
      hud('retrying')
      return
    }
    es.close()
    if (retryTimer !== null) return
    hud(unpaired ? 'unpaired' : 'retrying')
    retryTimer = setTimeout(() => {
      retryTimer = null
      connect()
    }, delay)
    delay = Math.min(delay * 2, 15000)
  })
}

const tags = new Map<string, HTMLSpanElement>()
function renderLabels(): void {
  const live = new Set<string>()
  const tag = (key: string, text: string, cls: string, x: number, y: number): void => {
    live.add(key)
    let t = tags.get(key)
    if (!t) {
      t = document.createElement('span')
      tags.set(key, t)
      labels.append(t)
    }
    t.textContent = text
    t.className = cls
    t.style.left = `${x}px`
    t.style.top = `${y}px`
  }
  for (const h of hits) {
    tag(h.key, h.name, `tag ${h.kind}${h.kind === 'session' && h.pid === selected ? ' picked' : ''}${h.status === 'stale' ? ' stale' : ''}`, h.label.x * scale, h.label.y * scale)
    if (h.kind === 'agent' && h.task) tag(`${h.key}:task`, clip(h.task, 24), 'tag task', (h.box.x + h.box.w / 2) * scale, h.label.y * scale - 26)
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
  scene.tick(sessions, Date.now())
  scene.step(now - last)
  scene.prune(now)
  last = now
  painter.data.set(background)
  hits = drawFrame(painter, scene, sessions, now, names)
  ctx.putImageData(new ImageData(painter.data, CANVAS_W, CANVAS_H), 0, 0)
  renderLabels()
}, 100)

hud('down')
connect()
```

- [ ] **Step 4: Run, expect pass; the page builds**

Run: `bun test daemon shared web && bun build web/main.ts --outdir /tmp/os-build-check --target browser`
Expected: all pass; builds. Check by grep that no new `innerHTML` was introduced: `grep -n innerHTML web/*.ts` prints nothing.

- [ ] **Step 5: Commit**

```bash
git add web
git commit -m "feat(openspace): pseudo names, subagent task bubbles and a richer panel"
```

---

### Task 14: Session title, end to end (only if Task 0 says KEEP)

**Skip this whole task on DROP.** On "KEEP, one event", register only the event that delivered (remove the other name from the `for` list in Step 3). Types: `session_title?: string` on `SessionStartHookInput` (`index.d.ts` 18307) and `UserPromptSubmitHookInput` (23570), read from `classic.SessionStart` and `classic.UserPromptSubmit`. Both hooks are observe only: they read one field, never `prompt`, and end with `return next(e)`. The title is redacted and cut to 80 code points, sent in the `session` body at start and in a `title` body when it changes, and carried by the heartbeat so a daemon that restarted learns it again within 15 s.

**Files:**
- Modify: `shared/wire.ts`, `shared/wire.spec.ts`
- Modify: `daemon/reduce.ts`, `daemon/reduce.spec.ts`
- Modify: `hooks/tracker.ts`, `hooks/register.ts`
- Modify: `tests/tracker.test.ts`, `tests/register.test.ts`
- Modify: `web/panel.ts`, `web/panel.spec.ts`, `web/fixtures.ts`

- [ ] **Step 1: Write the failing tests**

`wire.spec.ts` (add `TITLE_MAX` to the import):
```ts
describe('title', () => {
  test('a title body, and a title on the session event and the heartbeat, cut to TITLE_MAX', () => {
    expect(parseEvent({ ...base, kind: 'title', title: 'fix the login' })).toEqual({ ...base, kind: 'title', title: 'fix the login' })
    expect(parseEvent({ ...base, kind: 'title' })).toBeNull()
    const e: any = parseEvent({ ...base, kind: 'title', title: 't'.repeat(200) })
    expect(Array.from(e.title).length).toBe(TITLE_MAX)
    expect((parseEvent({ ...base, kind: 'session', cwdName: 'a', title: 'x' }) as any).title).toBe('x')
    expect((parseEvent({ ...base, kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '', title: 'x' }) as any).title).toBe('x')
  })
})
```

`reduce.spec.ts`:
```ts
describe('title', () => {
  test('the session event, a title body and a heartbeat set it, the view shows it', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a', title: 'first' }))
    expect(view(one(st)).title).toBe('first')
    feed(st, ev({ kind: 'title', title: 'second' }))
    expect(view(one(st)).title).toBe('second')
    feed(st, ev({ kind: 'hb', agents: [], turnActive: false, pendingPerms: [], ctxTokens: 0, ctxWindow: 0, cost: 0, cwdName: 'a', model: '', title: 'third' }))
    expect(view(one(st)).title).toBe('third')
  })
  test('no title is an empty string, and a title never touches the recent events', () => {
    const st = emptyState()
    feed(st, ev({ kind: 'session', cwdName: 'a' }))
    expect(view(one(st)).title).toBe('')
    const n = one(st).recent.length
    feed(st, ev({ kind: 'title', title: 'x' }))
    expect(one(st).recent.length).toBe(n)
  })
})
```

`tests/tracker.test.ts`:
```ts
  test('the title is redacted, cut to 80, sent once per change, and rides on the start and the heartbeat', () => {
    const t = new Tracker()
    expect(t.setTitle(undefined)).toBeNull()
    expect(t.setTitle(42)).toBeNull()
    expect(t.setTitle('   ')).toBeNull()
    expect(t.setTitle('fix the login token=abc123')).toEqual({ kind: 'title', title: 'fix the login ***' })
    expect(t.setTitle('fix the login token=abc123')).toBeNull()
    expect(Array.from((t.setTitle('t'.repeat(200)) as any).title).length).toBe(80)
    expect((t.heartbeat() as any).title.length).toBeGreaterThan(0)
    expect((new Tracker().start('/w/app') as any).title).toBeUndefined()
    const u = new Tracker()
    u.setTitle('named')
    expect(u.start('/w/app')).toMatchObject({ title: 'named' })
  })
```

`tests/register.test.ts`:
```ts
test('the classic session hooks send the title, never the prompt, and always go on', async () => {
  const posts: any[] = []
  const $: any = {
    process: { hookEnv: async () => ({ CLAUDE_PID: '4303', CLAUDE_CODE_SESSION_ID: 's23' }) },
    env: { get: async () => undefined },
    fs: { read: async () => 't', exists: async () => false },
    clock: { now: async () => 1, every: () => {} },
    command: { register: async () => {} },
    session: { id: async () => 's23', cwd: async () => '/w', usage: async () => ({}) },
    http: { fetch: async (_u: string, init: any) => (posts.push(JSON.parse(init.body)), { status: 204 }) },
    store: { get: async () => 0, set: async () => {} },
  }
  const m = hooks()
  expect(m.has('classic.SessionStart')).toBe(true)
  expect(m.has('classic.UserPromptSubmit')).toBe(true)
  const seen: unknown[] = []
  const next = async (x: unknown) => (seen.push(x), {})
  // the title can arrive before the mod booted: it is kept and sent at boot
  await m.get('classic.SessionStart')!($, { session_title: 'early title' }, next)
  await m.get('session.start')!($, { cwd: '/w' }, async () => ({}))
  await m.get('classic.UserPromptSubmit')!($, { prompt: 'my secret prompt', session_title: 'deploy token=abc123' }, next)
  await m.get('classic.UserPromptSubmit')!($, { prompt: 'again', session_title: 'deploy token=abc123' }, next)
  await m.get('classic.UserPromptSubmit')!($, { prompt: 'no title here' }, next)
  expect(seen.length).toBe(4)
  await m.get('session.end')!($, { reason: 'exit' }, async () => ({}))
  await wait(20)
  const all = posts.flat()
  expect(all.filter((b: any) => b.kind === 'title').map((b: any) => b.title)).toEqual(['early title', 'deploy ***'])
  expect(JSON.stringify(all)).not.toContain('secret prompt')
  expect(JSON.stringify(all)).not.toContain('abc123')
})
```

`web/fixtures.ts`: add `title: '',` to the object; `web/panel.spec.ts`: replace the test with
```ts
describe('headingOf', () => {
  test('the title first, then the session name when it has one, else the pseudo', () => {
    expect(headingOf({ title: 'fix the login', cwdName: 'infra', displayName: 'lead' }, 'amber otter')).toBe('fix the login')
    expect(headingOf({ title: '', cwdName: 'infra', displayName: 'lead' }, 'amber otter')).toBe('lead')
    expect(headingOf({ title: '', cwdName: '', displayName: 'pid 42' }, 'amber otter')).toBe('amber otter')
  })
})
```

- [ ] **Step 2: Run, expect failure**

Run: `bun test daemon shared web && claude plugin test .`
Expected: FAIL (no `title` anywhere).

- [ ] **Step 3: Implement**

`shared/wire.ts`: add `export const TITLE_MAX = 80`; in `Body` add `| { kind: 'title'; title: string }` and `title?: string` to the `session` and `hb` members; in `SessionView` add `title: string`; in `bodyOf` add the case, and `...opt('title', str(o.title, TITLE_MAX))` to the `session` return and the `hb` return:
```ts
    case 'title': {
      const title = str(o.title, TITLE_MAX)
      return title === undefined ? null : { kind: 'title', title }
    }
```

`daemon/reduce.ts`: `Session` gets `title: string` (`''` in `create`); `view` adds `title: s.title`; in `reduce`: `case 'session':` add `if (e.title !== undefined) s.title = e.title`; add
```ts
    case 'title':
      s.title = e.title
      break
```
and in `case 'hb':` add `if (e.title !== undefined) s.title = e.title`.

`hooks/tracker.ts`: field `title = ''`; method
```ts
  // Called with the raw session_title of a classic hook input; a body only when the redacted title is new.
  setTitle(raw: unknown): Body | null {
    if (typeof raw !== 'string') return null
    const t = redact(raw, 80)
    if (!t || t === this.title) return null
    this.title = t
    return { kind: 'title', title: t }
  }
```
`start` body gets `...(this.title ? { title: this.title } : {})`, and so does `heartbeat()`.

`hooks/register.ts`: module state and the hooks.
```ts
let seenTitle: unknown // a title that arrived before the mod booted, sent at boot
```
```ts
function titled(e: any): void {
  if (!ctx) {
    seenTitle = e?.session_title
    return
  }
  emit([ctx.tracker.setTitle(e?.session_title)])
}
```
At the end of `boot`, after the `emit([... start ..., heartbeat()])` line:
```ts
  if (seenTitle !== undefined) {
    emit([ctx.tracker.setTitle(seenTitle)])
    seenTitle = undefined
  }
```
In `register`, before the `command.run` line (the two events come from Task 0; on "one event" keep only the one that delivered):
```ts
  for (const name of ['classic.SessionStart', 'classic.UserPromptSubmit'] as const) {
    on(name, (async (_$: any, e: any, next: any) => {
      try {
        titled(e)
      } catch {
        // reporting must never disturb the session
      }
      return next(e)
    }) as any)
  }
```
(`e.prompt` is never read.)

`web/panel.ts`: `headingOf` and the rows:
```ts
export function headingOf(s: Pick<SessionView, 'title' | 'cwdName' | 'displayName'>, pseudo: string): string {
  return s.title || (s.cwdName ? s.displayName : pseudo)
}
```
and add `['Title', s.title || '—']` as the first row of the `dl` list.

- [ ] **Step 4: Run, expect pass**

Run: `bun test daemon shared web && claude plugin test . && bunx tsc --noEmit -p . && claude plugin validate .`
Expected: all pass, tsc clean.

- [ ] **Step 5: Commit**

```bash
git add .
git commit -m "feat(openspace): session title from the classic session hooks"
```

---

### Task 15: README and version

**Files:**
- Modify: `README.md`
- Modify: `.claude-plugin/plugin.json`

- [ ] **Step 1: Update the README**

In the intro paragraph add one sentence after the first one: `Sessions get a stable pseudo, sit in islands by git repo on a rug, walk to the bookshelf, the windows or a whiteboard by the tool they use, and go for coffee after 10 minutes idle.`

In the list under `## What leaves the session`, add these bullets (keep the existing ones; the existing line about subagent types stays):
```
- the repo name: the folder that holds the nearest `.git`, else the project folder name
- a one-line progress text of each running subagent (what it is doing), redacted and cut to 80 characters
```
and, only if Task 14 ran: `- the session title, redacted and cut to 80 characters (only when the engine passes it to the classic session hooks)`.

Under `## What leaves the session`, after the "Never sent" line, add: `The progress text of a subagent is written by a model: it is the one such text that leaves a session, and only to 127.0.0.1. It goes through the same redaction as every other string (secrets masked, control characters and line breaks removed).`

Add a short section before `## Security`:
```
## In the room

- Pseudo: each session shows a name like "amber otter", derived from its session id, so it stays the same across reloads. Two live sessions with the same pseudo get `#2`.
- Islands: four islands of four desks. A new session sits in an island already used by its repo, else in an empty one, else anywhere free. The rug under an island takes its colour from the repo of its first occupant.
- Moves: after 2 s of reading tools (Read, Grep, Glob, LS) an avatar goes to the bookshelf, after 2 s of web tools (WebFetch, WebSearch, browser MCP) to the windows, after 2 s of planning tools (TodoWrite, plan mode, tasks) to the whiteboard. It goes back to its desk 3 s after the last such tool. Subagents do the same with their own tool.
- Coffee: a session idle for 10 minutes walks to the coffee machine and goes back to its desk when it works again.
- Debug: open the page with `?coffee=<seconds>` (1 to 600) to shorten the 10 minutes. It is a page parameter only, the daemon never sees it.
```

- [ ] **Step 2: Bump the version, check where else it is pinned**

In `.claude-plugin/plugin.json` set `"version": "0.2.0"` (the wire gained new bodies: after updating, re-run `install.sh` so the daemon and the mod match; an old daemon ignores the new bodies, an old mod works with the new daemon).

Run: `grep -rn '0\.1\.0' .claude-plugin .claude-plugin/plugin.json 2>/dev/null`
If the repo's marketplace file pins the openspace version, bump that entry to `0.2.0` as well.

- [ ] **Step 3: Validate and commit**

Run: `claude plugin validate . && claude plugin validate .`
Expected: both ok.

```bash
git add .
# plus the marketplace file, only if the grep above showed a pinned version and you bumped it:
# git add .claude-plugin/marketplace.json
git commit -m "docs(openspace): v2 data list, room behaviour and version 0.2.0"
```

---

## Batch H: live check

### Task 16: Final live check

**Files:** none changed unless a check fails (then fix, add a test for it, and commit the fix on its own).

Rules: no push. Permission prompts that a check provokes are **declined** (send `n` or `Escape`), never approved. Use folders already trusted by the user; if a trust dialog shows, stop and ask. Save every screenshot under the session scratchpad directory and show them to the user.

- [ ] **Step 1: Everything green**

Run (from the public repo root):
```bash
bun test daemon shared web && bunx tsc --noEmit -p . && bun build web/main.ts --outdir /tmp/os-build-check --target browser && claude plugin test . && claude plugin validate . && claude plugin validate .
```
Expected: everything passes, tsc and the bundle build clean.

- [ ] **Step 2: Install from the working tree**

Run: `bash install.sh`
Expected: `systemctl --user status openspaced` active; a pairing link printed. Check the new shared files were copied: `ls ~/.local/share/openspace/shared` lists `hash.ts pseudo.ts tools.ts wire.ts`. Open the pairing link once in a browser.

- [ ] **Step 3: Two real sessions in two repos, a third in a subfolder**

Pick two folders the user already trusts that sit in two different git repos (for example two checkouts under `~/ghq/github.com/hokanosekai/`), and a subfolder of the first. Start each in tmux:
```bash
tmux new-session -d -s os-live-a -x 200 -y 50 -c <repo A> 'claude --plugin-dir ~/ghq/github.com/hokanosekai/openspace --permission-mode default --allowedTools "WebFetch(domain:example.com)"'
tmux new-session -d -s os-live-b -x 200 -y 50 -c <repo B> 'claude --plugin-dir ~/ghq/github.com/hokanosekai/openspace --permission-mode default'
tmux new-session -d -s os-live-c -x 200 -y 50 -c <subfolder of repo A> 'claude --plugin-dir ~/ghq/github.com/hokanosekai/openspace --permission-mode default'
```
Drive them with `tmux send-keys`. Check, one screenshot each:
1. **Pseudo (spec 1):** each avatar's tag is an "adjective noun" pseudo, not the folder. Restart the daemon (`systemctl --user restart openspaced`), wait 15 s: the same sessions come back with the same pseudos. The panel heading is the folder (or title if Task 14 ran), the `Pseudo` row shows the pseudo.
2. **Islands and rugs (spec 5):** A and B sit in different islands with rugs of different colours; the third session (subfolder of A) sits in A's island, same rug. Quit it: the island keeps its rug while A stays. Quit A and B: the rugs disappear.
3. **Subagent task (spec 2):** in session A: `use the Explore agent to list the files in this folder and say what each is`. A mini character appears beside the desk; within 15 s a bubble with the first ~24 characters of its progress appears above it; the panel shows the whole text under its row. Check with the panel that no secret-looking text is shown (the redaction test covers it, this is a sanity look).
4. **Long read (spec 3):** in session B: `read every file in docs/ one at a time, no summary yet`. After about 2 s the avatar walks to the bookshelf and stands facing it; about 3 s after the reads stop it walks back to its desk.
5. **Web (spec 3):** in session A: `fetch https://example.com with WebFetch and tell me the title` (allowed by the `--allowedTools` rule, so no prompt). The avatar goes to a window.
6. **Plan (spec 3):** `make a 3 item todo list with TodoWrite`. The avatar goes to the whiteboard.
7. **Subagent move (spec 3):** a subagent that reads files walks to the bookshelf on its own; its owner stays at the desk.
8. **Coffee (spec 4):** reload the page as `http://127.0.0.1:7477/?coffee=20` (the page keeps its cookie). Leave session B idle: 20 s after its turn ended it walks to the coffee machine on the right wall and stands there, steam above the cup, a sip now and then. Send it a prompt: it walks back as soon as it is working. With three idle sessions, they share the cells around the machine. Reload the page while one is at the machine: it is placed back at the machine (the daemon's `idleSince` makes a late page right).
9. **Micro-animations (spec 6):** typing (`run sleep 6 in Bash`): hands alternate, keys light, monitor lines scroll. Thinking (right after a prompt, before the first tool): hand on chin and a bubble with 1 to 3 dots. Idle at the desk: blink every few seconds, an occasional stretch or sideways look, the three avatars never in step. Permission wait (ask `run ls -la in Bash` in default mode, then **decline**): the raised hand waves between two positions, then goes back to work. Look at each by eye and adjust the offsets in `overlay()` (`web/sprites.ts`) if a pose looks wrong; keep the tests passing.
10. **No regressions from v1:** planes still fly on a `SendMessage` between two sessions; `/openspace` in a session prints `daemon: running`, `token: read`.

- [ ] **Step 4: Clean up, report, stop**

```bash
tmux kill-session -t os-live-a; tmux kill-session -t os-live-b; tmux kill-session -t os-live-c
```
Do not push. Report to the user: the screenshots, the test output, anything tuned by eye, and ask whether to push `feat/openspace` to the public repo.

---

## Self-review notes

**Spec coverage.** Section 1 pseudo: Tasks 1, 13 (title: 0, 14). Section 2 task: 2, 3, 5, 13. Section 3 moves: 1 (kinds), 8, 9. Section 4 coffee: 3 (`idleSince`), 10, 13 (`?coffee`). Section 5 zones: 2, 3, 4, 6, 7. Section 6 animations: 11, 12. Testing list of the spec: shared mapping and pseudo (1), daemon seating, `idleSince`, `title`/`agent task` bodies and wire parsing (2, 3, 14), mod title, repo with a fake `$.fs`, task only on change, redaction (4, 5, 14), page hysteresis with a fake clock, spot allocation, coffee after 10 min, frame selection (8, 9, 10, 11, 12), live check with the debug parameter (16).

**Spec ambiguities resolved here.**
- The AgentInfo field "What it is doing" is `AgentInfo.label`; the engine already falls back to `description`. A task body is sent only when it differs from the last task, or from the `desc` sent at start.
- v1 already draws a decorative coffee machine on the right wall at `gx` 9.1. The spec calls the machine "new furniture": it is that machine, moved to the wall's far end (`gx` 14.1) so the cells in front of it are clear of seats, and made the destination.
- The room grows from 13 to 16 cells in width (islands need it), not in depth: canvas 364 x 248.
- "First occupant" of an island is the oldest `arrivedAt` among its current occupants.
- The `#2` rule runs on the page (`Pseudos`) and keeps a name once given, like v1's display name. The daemon's `displayName` (label or folder) is untouched: `SendMessage` targets still resolve against it.
- The panel heading is title, else the session name when it has a folder or label, else the pseudo, and the pseudo is always a row. The avatar tag is always the pseudo.
- A session is seated by its first `session` or `hb` event (the only ones with the repo); one first seen through another event waits at most one heartbeat without a seat.
- Hysteresis tolerates a gap of 800 ms between two calls of one kind (`GAP_MS`), because the daemon clears `tool` between calls and the literal "held for 2 s" would almost never trigger on a chain of reads.
- A subagent exists as a walker only once its owner has sat down; the whiteboard spot uses the typing hand motion; a stale session is frozen where it stands.
- The v1 `zz` bubble stays for an idle avatar at its desk and is dropped at the coffee machine.
- A title feature is isolated in Task 14 so a DROP from the spike leaves no dead code in the wire, the daemon, the tracker or the panel.

**Name and type consistency (checked across tasks).**
- `SEATS` 16, `ISLANDS` 4, `ISLAND_SIZE` 4, `islandOf(seat)`, `TASK_MAX` 80, `REPO_MAX` 60 (`TITLE_MAX` 80 in Task 14): defined in Task 2, used by Tasks 3, 6, 7.
- Wire: `{ kind: 'session'; cwdName; repo?; model?; label?; title? }`, `{ kind: 'agent'; phase: 'task'; agentId; text }`, `hb.repo?`, `AgentSnap.task?`, `{ kind: 'title'; title }` (Task 14). Views: `SessionView.{sid, repo, idleSince, title}`, `AgentView.task?`. Tracker emits exactly these (`start(cwd, label?, repo?)`, `reconcile`, `setTitle`), the daemon folds exactly these (`seatFor`, `identify(..., repo)`, `case 'agent'` task, `case 'title'`).
- `fnv1a` (shared/hash) is used by `shared/pseudo`, `web/layout` (`rugColor`), `web/anim` (`phaseOf`).
- `toolKind` / `ToolKind` (shared/tools) used by `web/moves` (type) and `web/scene`. `Place` and `SpotKind` live in `web/spots`; `Settled` in `web/moves` is a subset of `Place`.
- `Scene`: `actors: Map<number, Actor>`, `helpers: Map<string, Helper>` keyed `"<pid>:<agentId>"`, `sync(sessions, instant?)`, `tick(sessions, wallEpochMs)`, `step(dtMs)`, constructor option `{ coffeeMs? }`, constant `COFFEE_MS`. `Walker` fields: `pos, path, target, home, place, spot, hyst`.
- `drawFrame(p, scene, sessions, now, names?)` returns `Hit[]` with `{ key, pid, box, label, name, kind, status, task? }`; `main.ts` and the specs use exactly that. `overlay(p, pose, t, x0, y0, look, flip)` and `sprite(p, rows, fx, fy, look, raise, flip, hand)` are exported from `web/sprites`.
- `renderPanel(root, s, pseudo, onClose)` and `headingOf(s, pseudo)`; `Pseudos.assign(Iterable<{ pid, sid, arrivedAt }>)` takes a `SessionView` as is.
- Commands: bun tests `bun test daemon shared web`; mod tests `claude plugin test .`; validation `claude plugin validate .`.
