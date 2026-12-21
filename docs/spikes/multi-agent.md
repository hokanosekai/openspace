# Multi-agent spike: Codex and Antigravity hooks

Date: 2026-12-21. Codex CLI 0.179.0, Antigravity desktop app. One recorder script (Bun) registered on every hook event of each tool, writing one JSON line per call: event, payload with text fields redacted, parent process chain, env var names, time spent in the script. Sanitised copies of both logs live in `tests/fixtures/agents/` (allowlisted keys only; text fields keep their key with the value `<redacted>`, paths are fake).

Sessions recorded:

- Antigravity: one conversation, no workspace open. Prompt 1 wrote a file with a tool. Prompt 2 asked a subagent to write a second file. 30 events.
- Codex: one session started before a usage limit (prompts failed at the model request), then reused after the reset. Prompt 1 wrote a file with a shell command. Prompt 2 asked a subagent to write a second file. Then `/exit`. 45 events.
- Second round: a Codex session writing outside the sandbox (permission asked and approved), a second Codex session in parallel, `/exit` then `codex resume` of the first; an Antigravity conversation with a workspace open. 31 more Codex events, 8 more Antigravity events.

Not observed: a denied Codex permission.

## 1. Install and trust

**Codex.** A local marketplace is a directory with `.agents/plugins/marketplace.json`; Codex reads that file alone. `codex plugin marketplace add <dir>` then `codex plugin add <name>@<marketplace>` installs it. The plugin keeps its hooks in `hooks/hooks.json`. The hooks stay inert until the user trusts them in `/hooks`; once trusted they fire in every new session. Run `codex plugin add` with stdin closed and a timeout (`codex plugin list` hung for more than two minutes on this machine).

**Antigravity.** A plugin is a directory in `~/.gemini/config/plugins/` holding `plugin.json` and `hooks.json`. A symlink to a directory elsewhere works. No trust step.

## 2. Latency

| | in-script | cold start |
|---|---|---|
| Codex | 0.7 to 7 ms | not measured |
| Antigravity | about 1 ms | about 20 ms |

Antigravity hooks are synchronous and must print `{}`. At these numbers a blocking hook that posts to the local daemon with a short timeout is fine on both tools.

## 3. Identity and liveness

**Codex.** `session_id` is stable for the life of a session, including across prompts after a failed turn and across `codex resume` (`SessionStart` with `source: "resume"` and the same `session_id`). Every event carries it. `SessionEnd` (`reason: "other"`) fired on every `/exit`.

The hook's direct parent is a `codex app-server` process, not the TUI. Here it is a background daemon started under the user's systemd, alive for more than an hour and shared by every session, the parallel and resumed ones included: all hooks of both rounds had the same parent pid. So the Codex pid says whether the app-server runs, nothing about one session, as for Antigravity. A session leaves on `SessionEnd`; a killed TUI sends none and needs a quiet timeout.

A `SessionEnd` arrived for a session id never seen at `SessionStart` (the session where the hooks were trusted: hooks were not active yet when it started). The daemon must ignore a `bye` for an unknown key.

**Antigravity.** `conversationId` identifies a conversation, `rootConversationId` its top-level parent (equal to `conversationId` for a top-level one). Every hook runs under one `language_server` process shared by all conversations. Its pid says whether Antigravity is running, nothing about one conversation. No end-of-conversation event exists.

Env: Antigravity sets `ANTIGRAVITY_CONVERSATION_ID`, `PLUGIN_ROOT` and `PLUGIN_DATA` for the hook. Codex sets nothing specific.

## 4. Repo (cwd)

**Codex.** `cwd` on every event, the directory Codex was started in.

**Antigravity.** `cwd` on every event, but with no workspace open it is a per-conversation scratch directory under `~/.gemini/antigravity/brain/<conversationId>/scratch`, and `workspacePaths` is empty. With a workspace open, `workspacePaths` holds one path and `cwd` equals it. Rule: repo from `workspacePaths[0]` when present, else from `cwd` unless it is under `/antigravity/brain/`, else no repo.

## 5. Turns

**Codex.** `UserPromptSubmit` starts a turn and carries `turn_id`; `Stop` ends it with the same `turn_id`. In between: `PreModelRequest`/`PostModelRequest` pairs (with `thread_id`, `request_id`, `status`, `token_usage`) and tool events.

When the model request fails (usage limit), `PostModelRequest` has `status: "failed"` and no `Stop` follows. The turn must end on a failed `PostModelRequest`, or the avatar stays busy.

**Antigravity.** A turn is `PreInvocation` with `invocationNum: 0` through `Stop`. Each model call inside the turn is one `PreInvocation`/`PostInvocation` pair, `invocationNum` counting from 0. `Stop` carries `terminationReason` (`NO_TOOL_CALL` here), `executionNum`, `fullyIdle` (true only when no other conversation of the tree is running) and `continuationActive` (boolean, `false` in every `Stop` seen). `modelName` is the real model, not `auto`.

## 6. Tools

**Codex.** `PreToolUse`/`PostToolUse` carry `tool_name`, `tool_use_id` (same id on both sides: `exec-…` for shell, `call_…` for others), `tool_input` and on Post `tool_response`. Tool names seen: `Bash`, `collaborationspawn_agent`, `collaborationwait_agent`.

**Codex permission.** `PermissionRequest` fires after the tool's `PreToolUse`, with `tool_name`, `tool_input`, `turn_id` and `permission_mode`, but no `tool_use_id`. Once approved, `PostToolUse` follows (12 s later here). No event marks the answer itself.

**Antigravity.** `PreToolUse`/`PostToolUse` carry `toolCall` with `id`, `name` and `args`, plus `stepIdx`. Post adds `result` and `error`. Tool names seen: `write_file`, `invoke_subagent`, `send_message`, `run_command`.

Privacy: `tool_input`, `tool_response`, `toolCall.args`, `result`, `error`, `prompt`, `lastUserInput` and `last_assistant_message` hold user text. The adapters never forward them.

## 7. Subagents

**Codex.** A subagent stays inside the parent session: same `session_id`, its own `turn_id`. `SubagentStart` and `SubagentStop` carry `agent_id` and `agent_type`; every tool event of the subagent carries them too, so attribution is direct. The subagent fires no `SessionStart` and no `Stop` of its own. The parent calls `collaborationspawn_agent` (returns in about 90 ms) then `collaborationwait_agent`, which stays open until the subagent stops: the parent shows as working the whole time.

Sequence seen: parent `PreToolUse spawn_agent`, `PostToolUse spawn_agent`, `SubagentStart`, child model request, parent `PreToolUse wait_agent`, child `Bash` pre/post, `SubagentStop`, parent `PostToolUse wait_agent`, parent `Bash`, parent `Stop`.

**Antigravity.** A subagent is a child conversation: own `conversationId`, `rootConversationId` = parent. It fires its own `SessionStart`, `PreInvocation`, tool events, `PostInvocation` and `Stop`. `invoke_subagent` pre/post completes in about 100 ms (the spawn is asynchronous) and the parent's `Stop` can come before the child is done. A `send_message` from the child back to the parent starts a new parent turn (`PreInvocation 0`).

So: child `SessionStart` = subagent start under the root conversation, child `Stop` = subagent end, child tool events = subagent activity. No ghost session if the daemon keys children on the root.

## 8. Consequences for the spec

1. Key = `codex:<session_id>` and `antigravity:<rootConversationId>`; Antigravity children are subagents of the root, keyed by their `conversationId`.
2. Liveness, both tools: no pid per session. `SessionEnd` for Codex, quiet timeouts for both, plus removal of every session of a tool when its host process (`codex app-server`, `language_server`) dies.
3. Codex turn end: `Stop`, or `PostModelRequest` with `status: "failed"`.
4. Antigravity turn start: `PreInvocation` with `invocationNum == 0`.
5. Codex subagent attribution from `agent_id` on events; Antigravity from `rootConversationId != conversationId`.
6. `bye` for an unknown key is ignored.
7. Repo rule for Antigravity scratch directories (section 4).
8. Codex perm id: `turn_id` plus `tool_name` (no `tool_use_id` on the ask), settled on `PostToolUse` or turn end.
9. Codex resume keeps the key: same `session_id`.
10. Still open: whether a denied Codex permission fires `PostToolUse`. Turn end clears the ask either way.
