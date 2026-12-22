# openspace: Codex and Antigravity sessions

Second project of the standalone openspace (after `2026-12-21-openspace-own-repo-design.md`).
Multi-machine comes later, in its own spec.

Goal: the office shows Codex and Antigravity sessions next to Claude Code ones, live,
with the same invariants: local only, read only, observe-only hooks, no message text.

Revision 2: rewritten after a review (REQUEST_CHANGES) and the hook spike
(`docs/spikes/multi-agent.md`, fixtures in `tests/fixtures/agents/`).

## 1. Decisions

- Scope: Claude Code, Codex, Antigravity. The wire stays open for more agents.
- Capture: each tool's own hooks, one plugin per tool. No passive watcher of session
  files in this version.
- Everything lives in this repo.
- Hook commands are Bun/TypeScript, behind one installed command.
- One office, floors stay per repo; each agent gets its own mark.

## 2. What each tool offers (from the spike)

| | Claude Code | Codex CLI | Antigravity |
|---|---|---|---|
| Hook form | mods API (TS) | `hooks/hooks.json` in a plugin, command, JSON on stdin | `hooks.json` at plugin root, command, JSON on stdin, must print `{}` |
| Session id | pid + `sid` | `session_id` | `conversationId`; `rootConversationId` for the tree |
| Process | the Claude Code pid | hook's parent is a `codex app-server`, shared by all sessions and possibly outliving them | hook's parent is `language_server`, one for all conversations |
| Session start / end | yes / yes | `SessionStart` (`source` `startup` or `resume`, same `session_id` on resume) / `SessionEnd` on every exit | `SessionStart` / none |
| Turn | yes | `UserPromptSubmit` to `Stop` (`turn_id`); a failed model request ends with `PostModelRequest status: "failed"` and no `Stop` | `PreInvocation invocationNum: 0` to `Stop` |
| Tools | yes | `PreToolUse`/`PostToolUse`, `tool_use_id` on both | `PreToolUse`/`PostToolUse`, `toolCall.id` on both |
| Permission ask | ask and outcome | `PermissionRequest` after `PreToolUse`, with `turn_id` and `tool_name`, no `tool_use_id`; `PostToolUse` once approved | none |
| Subagents | yes | same session, `SubagentStart`/`SubagentStop` with `agent_id`; subagent tool events carry `agent_id` | child conversation with its own hooks, `rootConversationId` = parent |
| Model | yes | `model` | `modelName` (real name) |
| Cwd | yes | `cwd` on every event | `cwd` on every event, equal to `workspacePaths[0]` when a workspace is open, a scratch dir under `antigravity/brain/` otherwise |
| Latency in the hook | n/a | 0.7 to 7 ms | about 1 ms, 20 ms cold start |
| Trust | none | trusted once by the user in `/hooks` | none |

## 3. Wire format (`shared/wire.ts`)

- `Base` gains `agent?: AgentKind`, `type AgentKind = 'claude-code' | 'codex' | 'antigravity'`.
  Missing means `claude-code`, so an older mod keeps working. An unknown value rejects the
  event.
- `pid` stays required for every agent: the real process id the hook can see. Claude
  Code sends its own; the adapters send `process.ppid`, the tool's host process
  (`codex app-server`, `language_server`), shared by all sessions of that tool. The
  wrapper must `exec` Bun so the parent stays the host.
- `sid` carries the tool's session id for Codex (`session_id`) and Antigravity
  (`rootConversationId`). Its existing 64-character limit applies; UUIDs fit.
- `epoch` and `seq` stay required. The adapters send `0` and `0`; the daemon ignores
  them for any agent other than Claude Code (section 4).
- No new body kinds. The adapters send `session`, `turn`, `tool`, `perm`, `agent` and
  `bye`. They never send `hb`, `limits`, `step`, `msg`, or a tool `to`.

## 4. Daemon

### Session identity

- Identity is a number, `id`, no longer the pid:
  - Claude Code: `id = pid`, as today.
  - Others: the daemon keeps `byKey: Map<string, number>`, key `agent + ':' + sid`. A new
    key gets the next id from a counter starting at `PID_MAX + 1` (4194305), never reused
    while the daemon runs.
- `parseEvent` keeps its checks; `reduce` resolves the id first, then works on ids.
- Rename, all type-checked, numbers stay numbers:

| File | Change |
|---|---|
| `shared/wire.ts` | `SessionView.pid` becomes `id`, plus `agent: AgentKind`; `Patch removed` carries `id`; `Flight.from/to` are ids |
| `daemon/reduce.ts` | `Session` gains `id` and `agent`; `State.sessions` keyed by id, plus `byKey`; `Outbound.from`, `Effects.changed/removed`, `create`, `remove`, `resolveTo`, the patch builder use ids; `nameFor` default label `pid N` stays for Claude Code, the agent name (`codex`, `antigravity`) for others |
| `daemon/sweep.ts` | iterates ids, checks `alive(s.pid)` |
| `shared/pseudo.ts` | `Named.pid` becomes `id` (its key already prefers `sid`) |
| `web/main.ts`, `scene.ts`, `effects.ts`, `sprites.ts`, `floors.ts`, `labels.ts`, `look.ts`, `anim.ts`, `fixtures.ts` | `pid` as identity becomes `id` |

  Page storage holds the floor choice and the panel position only: no migration.

### Sequence

- `seq`/`epoch` dedup (`reduce.ts`, drop when `seq <= lastSeq`, reset on epoch change)
  runs for Claude Code only. Codex and Antigravity hooks are synchronous and post before
  they return, so arrival order is the event order.

### Liveness (`daemon/sweep.ts`)

- Claude Code: unchanged.
- Every session: a dead pid leaves at once. For Codex and Antigravity the pid is the
  host, so its death removes every session of that host. Exiting one session leaves the
  host alive: Codex sessions leave on `SessionEnd` (`bye`), Antigravity ones on the quiet
  timeouts below.
- Codex and Antigravity have no heartbeat, so silence means nothing while the agent waits
  for the user. They turn `stale` after `QUIET_STALE_MS = 15 min` without any event and
  leave `QUIET_GONE_MS = 30 min` after that.
- A `bye` for an unknown key or pid is ignored: it never creates a session (seen in the
  spike: `SessionEnd` for a session whose start predates the trust).

### Turns and permissions

- On turn end, every pending permission of a Codex or Antigravity session is cleared. A
  lost `Stop` leaves a busy avatar until the quiet stale rule; the Codex failed-request
  rule (section 5) covers the case seen in the spike. Claude Code keeps its 0.5.0
  behaviour: a background subagent can still ask after the main turn ends.
- `perm settled` for an unknown id is a no-op (already true, kept by a test).

### Placement

- A session is placed once it has a `session` body. The adapters send one with every
  hook call (section 5), so a session is placed on its first event, even when the start
  event was missed.

## 5. Adapters (`adapters/`)

- `adapters/hook.ts`: entry of `openspace-hook <agent> <event>`. Reads stdin (capped at
  1 MiB), calls the agent's mapper, posts the events in one `/ingest` call, answers the
  tool, exits 0. Never fails the tool: any error is swallowed and the answer still
  given.
- `adapters/codex.ts`, `adapters/antigravity.ts`: pure mappers
  `(event: string, payload: unknown, ppid: number) => WireEvent[]`. They read only the
  fields in the tables below, never the text fields.
- `adapters/send.ts`: port from `OPENSPACE_PORT`, else 7477; token from the file at
  `OPENSPACE_TOKEN_FILE`, else `<configDir>/token` (`daemon/token.ts`). `install.sh`
  writes both values into the wrapper, because Codex and Antigravity do not inherit
  `CLAUDE_CONFIG_DIR`. POST with a 500 ms timeout, no retry, no outbox.
- Answer: `{}` on stdout for Antigravity; nothing, exit 0, for Codex.
- `redact` and `lastSegment` move from `hooks/redact.ts` to `shared/`. Tool names go
  through `shared/tools.ts` as for Claude Code.

### Session body on every call

Each mapper prepends `session` (`cwdName`, `repo`, `model`) to the events of every hook
call that has the fields. For Antigravity, only events of the root conversation
(`conversationId == rootConversationId`) send it: a child's scratch cwd must not move
the session.

Repo and cwd name:

- Codex: from `cwd`, on the events of the main thread only. Tool events carry the folder of their
  command and subagents may work elsewhere, so neither sends `session` (since 0.9.2).
- Antigravity: `workspacePaths[0]` when present, else `cwd` unless it contains
  `/antigravity/brain/`, else no repo and label `antigravity` (cwd name empty). A session with no repo
  sits on the shared floor, as today.

### Codex mapping

| Codex event | openspace body |
|---|---|
| `SessionStart` | `session` |
| `UserPromptSubmit` | `turn` start |
| `PostModelRequest`, `status == "failed"` | `turn` end (`reason: 'failed'`) |
| `Stop` | `turn` end |
| `PreToolUse` | `tool` start (`id = tool_use_id`, `tool = tool_name`, `agentId = agent_id` when set) |
| `PostToolUse` | `perm settled` (`id = turn_id + ':' + tool_name`, `denied: false`, main thread only: not when `agent_id` is set), then `tool` end |
| `PermissionRequest` | `perm` ask (`id = turn_id + ':' + tool_name`, `tool = tool_name`) |
| `SubagentStart` / `SubagentStop` | `agent` start / end (`agentId = agent_id`, `type = agent_type`, `desc: ''`) |
| `SessionEnd` | `bye` (`reason: 'end'`) |

`PreModelRequest` and successful `PostModelRequest` are not registered. Two parallel
asks for the same tool in one turn share an id: the first settle clears both, the turn
end clears the rest. Accepted.

### Antigravity mapping

Root means `conversationId == rootConversationId`; `sid` is always `rootConversationId`.

| Antigravity event | Root conversation | Child conversation |
|---|---|---|
| `SessionStart` | `session` | `agent` start (`agentId = conversationId`, `type: 'subagent'`, `desc: ''`) |
| `PreInvocation`, `invocationNum == 0` | `turn` start | nothing |
| `PreToolUse` | `tool` start (`id = toolCall.id`, `tool = toolCall.name`) | same, with `agentId = conversationId` |
| `PostToolUse` | `tool` end (`ok: false` when `error` is non-empty, value never read) | same, with `agentId` |
| `Stop` | `turn` end, unless `continuationActive` is `true` | `agent` end |

`PostInvocation` is not registered. The parent's `Stop` can come before its child ends:
the child stays shown as an agent of the idle session until its own `Stop`.

### Privacy

Never read or forwarded: `prompt`, `lastUserInput`, `last_assistant_message`,
`tool_input`, `tool_response`, `toolCall.args`, `result`, `error` (only tested for
emptiness), transcript and artifact paths. A test feeds the fixtures through each mapper
and checks that no output string contains any of these values or a fixture path.

## 6. Plugins and install

```
openspace/
├── .claude-plugin/                  Claude Code mod (root plugin, unchanged)
├── agents/
│   ├── codex/                       Codex marketplace root, added with `codex plugin marketplace add`
│   │   ├── .agents/plugins/marketplace.json
│   │   └── plugins/openspace/
│   │       ├── .codex-plugin/plugin.json
│   │       └── hooks/hooks.json     events of section 5, "openspace-hook codex <Event>", timeout 2, synchronous
│   └── antigravity/                 Antigravity plugin
│       ├── plugin.json
│       └── hooks.json               events of section 5, "openspace-hook antigravity <Event>", timeout 2
├── adapters/
└── ...
```

The Codex marketplace sits in its own directory so Codex never sees the root
`.claude-plugin/` or the mod's `hooks/hooks.json`.

- `install.sh` writes `~/.local/bin/openspace-hook`: `exec` of the resolved Bun on
  `adapters/hook.ts`, with `OPENSPACE_PORT` and `OPENSPACE_TOKEN_FILE` set.
- `install.sh --codex`: `codex plugin marketplace add <repo>/agents/codex`, then
  `codex plugin add openspace@openspace`, stdin closed, under a timeout. It prints the
  trust step (`/hooks` in Codex); it never trusts hooks itself.
- `install.sh --antigravity`: symlink `~/.gemini/config/plugins/openspace` to
  `agents/antigravity`.
- README: one section per agent, with how to remove it.

## 7. Page

- Each agent has an original pixel mark (small glyph plus an accent colour) on the
  avatar's badge. No brand logo is copied. Claude Code keeps today's look.
- Detail panel and hover label name the agent ("Claude Code", "Codex", "Antigravity").
- Floors, seats, meetings: unchanged rules, on ids. A Codex and a Claude Code session on
  the same repo share the floor.
- Weather: unchanged, from the Claude Code plan limits only.

## 8. Still open

Not seen in the spike; the design does not depend on it: whether a denied Codex
permission fires `PostToolUse`. If not, the ask stays until the turn ends, which clears
it.

## 9. Tests

- Mappers: one test per row, from the fixtures; unknown events and malformed payloads
  give no event and no throw; the privacy test of section 5.
- `hook.ts`: answer given and exit 0 when the daemon is down or slow.
- Wire: `agent` parsing, default and rejection of unknown values.
- Daemon: same `sid` under two agents gives two sessions; Claude Code pid equal to an
  allocated id cannot happen (ids start above `PID_MAX`); no seq dedup for others;
  quiet stale and gone; a dead host pid removes all its sessions, a live one keeps them; `bye`
  for an unknown key creates nothing; turn end clears perms for Codex and Antigravity only; a session placed from a
  non-start event.
- Page: id-based identity (selection survives updates), the mark per agent.

## 10. Version and success

0.6.0. Success, checked by hand on this machine after install:

1. A Codex session appears within 1 s of its start, on the floor of its repo, with the
   Codex mark; working during a turn, idle after; a subagent shows during its run; it
   leaves within 1 s of `/exit`.
2. An Antigravity conversation appears on its first event, with the Antigravity mark; a
   subagent shows as an agent of the root, not as a second session; all leave within one
   sweep after the app quits.
3. Claude Code sessions behave as in 0.5.0 (existing tests pass unchanged apart from the
   rename).
