# openspace: Codex and Antigravity sessions

Second project of the standalone openspace (after `2026-12-21-openspace-own-repo-design.md`).
Multi-machine comes later, in its own spec.

Goal: the office shows Codex and Antigravity sessions next to Claude Code ones, live,
with the same invariants: local only, read only, observe-only hooks, no message text.

## 1. Decisions

- Scope: Claude Code, Codex, Antigravity. The format stays open for more agents.
- Capture: each tool's own hooks, one plugin per tool. No passive watcher of session
  files in this version.
- Everything lives in this repo.
- Hook commands are Bun/TypeScript, behind one installed command.
- One office, floors stay per repo; each agent gets its own mark.

## 2. What each tool offers

Sources: Codex hooks and plugins docs (learn.chatgpt.com/docs/hooks,
developers.openai.com/codex/plugins/build); Antigravity's built-in docs
(`~/.gemini/antigravity/builtin/skills/agy-customizations/docs/{hooks,plugins}.md`).

| | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Hook form | mods API (TS) | `hooks/hooks.json`, command handlers, JSON on stdin | `hooks.json` at plugin root, command handlers, JSON on stdin |
| Session start / end | yes / yes | `SessionStart` / `SessionEnd` (1 s default timeout, 3 s max) | `SessionStart` / none |
| Turn | yes | `UserPromptSubmit`, `Stop` | `PreInvocation` with `invocationNum == 1`, `Stop` |
| Tool start / end | yes | `PreToolUse` / `PostToolUse` (`tool_name`, `tool_use_id`) | `PreToolUse` / `PostToolUse` (`toolCall.id`, `toolCall.name`) |
| Permission ask | ask and outcome | `PermissionRequest` (ask only) | none |
| Subagents | yes | `SubagentStart` / `SubagentStop` (`agent_id`, `agent_type`) | `PostToolUse` on `invoke_subagent` (`args.TypeName`) |
| Model | yes | `model` | `modelName`, often `auto` |
| Session id | pid + sid | `session_id` | `conversationId` |
| Cwd | yes | `cwd` | `cwd`, else `workspacePaths[0]` |
| Hooks block the agent | no | sync by default, `async: true` available | always sync |
| Trust | none | each non-managed hook must be trusted once (`/hooks`), re-trusted when it changes | enabled by default |

Codex reads Claude Code marketplaces (`.claude-plugin/marketplace.json`) and their
`hooks/hooks.json`. The openspace root plugin is the Claude Code mod, whose
`hooks/hooks.json` is in mods API form: the Codex plugin must live elsewhere and Codex
must be pointed at its own marketplace file.

## 3. Wire format (`shared/wire.ts`)

- `Base` gains `agent: AgentKind`, with
  `type AgentKind = 'claude-code' | 'codex' | 'antigravity'`.
  An event without `agent` is `claude-code`, so an older mod keeps working.
- `pid` becomes optional in `Base`. The Claude Code mod still sends it.
- Session key: `key = agent + ':' + id`, where `id` is the pid for Claude Code (current
  behaviour kept) and the tool's session id for the others (`session_id`,
  `conversationId`), cut to `MAX_STR`.
- The key replaces `pid` as the session identity everywhere: daemon maps, effects,
  patches (`removed` carries `key`), page scene and selection. `SessionView` gains
  `key: string` and `agent: AgentKind`; `pid` stays as an optional field for display.
- No new event kinds. Codex and Antigravity send the existing `session`, `turn`,
  `tool`, `perm`, `agent`, `bye` bodies. They never send `hb` or `limits`.

## 4. Liveness (`daemon/sweep.ts`)

- Claude Code: unchanged (dead pid leaves at once, silent turns stale after
  `STALE_MS`, leaves after `GONE_MS`).
- A session with a pid (Claude Code, and Codex if the spike finds the Codex pid, see
  section 8): the dead-pid rule applies.
- A session without a pid: no heartbeat exists, so silence means nothing while the
  agent waits for the user. It turns `stale` after `QUIET_STALE_MS = 15 min` without
  any event and leaves `QUIET_GONE_MS = 30 min` after that.
- Codex `SessionEnd` sends `bye` and the session leaves at once.

## 5. Adapters (`adapters/`)

- `adapters/hook.ts`: entry of `openspace-hook <agent> <event>`. Reads stdin (capped at
  1 MiB), calls the agent's mapper, sends, answers the tool, exits 0. Never fails the
  tool: any error is swallowed and the answer is still given.
- `adapters/codex.ts`, `adapters/antigravity.ts`: pure mappers
  `(event: string, payload: unknown, now: number) => WireEvent[]`. They read only the
  fields listed in the tables below and drop the rest.
- `adapters/send.ts`: reads the daemon port and token the same way the mod does,
  POSTs to `/ingest` with a 500 ms timeout, no retry, no outbox.
- Answer to the tool: `{}` on stdout for Antigravity; nothing, exit 0, for Codex.
- Invariants: no prompt, no assistant message, no tool input or output content. Tool
  names go through the existing tool-name normalisation (`shared/tools.ts`); the cwd
  name and repo through `redact` and `lastSegment`, moved from `hooks/redact.ts` to
  `shared/` so hooks and adapters share them.
- `seq`: the mappers have no process that lives across hooks, so `seq` is the event
  time in ms and `epoch` is fixed per session (first event time is unknown, so `0`).
  The daemon already orders by arrival; it must accept a non-contiguous `seq`.

### Codex mapping

| Codex event | openspace body |
|---|---|
| `SessionStart` | `session` (`cwdName`, `repo`, `model`) |
| `UserPromptSubmit` | `turn` start |
| `Stop` | settle pending perms (`denied: false`), then `turn` end |
| `PreToolUse` | `tool` start (`id = tool_use_id`, `tool = tool_name`) |
| `PostToolUse` | settle a pending perm for that tool, then `tool` end |
| `PermissionRequest` | `perm` ask (`id` derived from `tool_name` and turn) |
| `SubagentStart` / `SubagentStop` | `agent` start / end (`agentId = agent_id`, `type = agent_type`) |
| `SessionEnd` | `bye` (`reason: 'end'`) |

### Antigravity mapping

| Antigravity event | openspace body |
|---|---|
| `SessionStart` | `session` (`cwdName` from `cwd` or `workspacePaths[0]`, `model = modelName`) |
| `PreInvocation`, `invocationNum == 1` | `turn` start |
| `Stop` | `turn` end (`reason = terminationReason`) |
| `PreToolUse` | `tool` start (`id = toolCall.id`, `tool = toolCall.name`) |
| `PostToolUse` | `tool` end (`ok: false` when `error` is set); on `invoke_subagent`, also `agent` start (`type = args.TypeName`) |

The model shows as given; `auto` stays `auto`. Reading the transcript for the real
model is out of scope.

## 6. Plugins and install

```
openspace/
├── .claude-plugin/              Claude Code mod (root plugin, unchanged)
├── .agents/plugins/
│   └── marketplace.json         Codex marketplace: one plugin, source ./plugins/codex
├── plugins/
│   ├── codex/
│   │   ├── plugin.json
│   │   └── hooks/hooks.json     every event above, command "openspace-hook codex <Event>", async true
│   └── antigravity/
│       ├── plugin.json
│       └── hooks.json           every event above, command "openspace-hook antigravity <Event>", timeout 2
├── adapters/
└── ...
```

- `install.sh` also writes `~/.local/bin/openspace-hook`, a wrapper around the resolved
  Bun binary, like `openspaced`.
- `install.sh --codex`: adds the Codex marketplace from the repo checkout. The user then
  trusts the hooks in Codex (`/hooks`). The script prints that step; it never trusts
  hooks itself.
- `install.sh --antigravity`: symlinks `~/.gemini/config/plugins/openspace` to
  `plugins/antigravity`.
- README: one section per agent.

## 7. Page

- Each agent has an original pixel mark (small glyph plus an accent colour) on the
  avatar's badge and on the desk. No brand logo is copied.
- Detail panel and hover label show the agent ("Codex", "Antigravity", "Claude Code").
- Floors, seats, meetings: unchanged rules, keyed by session key. A Codex and a Claude
  Code session on the same repo share the floor.
- Weather: unchanged, from the Claude Code plan limits only.

## 8. Spike first

Before the plan, a spike in `docs/spikes/multi-agent.md` answers, on the real tools:

1. Codex CLI: do hooks from a plugin installed through a local marketplace run once
   trusted? Which events fire in a normal session, with which fields?
2. Codex: does a subagent's thread fire its own `SessionStart` and tool hooks (it would
   show twice: as a subagent and as a session)? If yes, how to tell (a field in the
   payload, the transcript path)?
3. Codex: can the hook process find the Codex pid (parent chain)? If yes, Codex
   sessions get the dead-pid rule.
4. Antigravity: do the hooks fire as documented, and do child conversations fire their
   own hooks?
5. Antigravity: how long does a hook hold the agent with the Bun command (cold start
   plus send)?
6. Payload samples for each event, sanitised, kept as test fixtures.

The plan follows the spike's answers; a "no" may change a mapping row, not the design.

## 9. Tests

- Mappers: one test per event row, from the sanitised spike fixtures, plus unknown
  events and malformed payloads (no event out, no throw).
- `hook.ts`: answer always given, exit 0, even when the daemon is down.
- Wire: `agent` parsing and default, optional `pid`, key building.
- Daemon: two agents with the same id do not collide; quiet-session liveness;
  `bye` from Codex.
- Page: key-based identity (selection survives updates), the mark per agent.

## 10. Version

0.6.0. Success: a Codex session and an Antigravity conversation appear in the office
while they run, with their mark, and leave per section 4.
