# openspace 0.10.0: who runs what

Goal: tell Claude Code, Codex and Antigravity apart at a glance, and fill the detail panel with true values for the three of them.

Today the panel shows `$0.00` for Codex and Antigravity (false), no context for either, no session name for anyone, and pseudos like "odd newt" that name nobody.

## 1. Decisions

- The adapters may now read local logs of Codex and Antigravity. This changes the rule of the multi-agent spec ("never the transcript"), with the limits of section 3.
- The session name is shown. It is the name the user gave, or the title the tool made from the conversation: text, so it is redacted, cut to 80 characters and sent to 127.0.0.1 only.
- A value a tool does not give is not shown. No zero, no dash in its place.
- No dollar estimate for Codex or Antigravity: both run on a plan, a price would be invented.

## 2. What each tool gives

| Field | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Session name | `<config>/sessions/<pid>.json`: `name` | `~/.codex/session_index.jsonl`: last `thread_name` of the id | `conversation_summaries.db`: `title` of the id |
| Cost | yes | "plan" | "plan" |
| Context used | yes | `token_usage.total_tokens` of the `PostModelRequest` hook, main thread only | last step of the transcript: `input_tokens + cache_read_tokens + output_tokens` |
| Context window | yes | rollout, last `token_count`: `model_context_window` | not found: tokens with no gauge |
| Quota | yes | rollout, last `token_count`: `rate_limits` (percent, reset) | not found |
| Effort | open, see section 7 | rollout, last `turn_context`: `effort` | part of the model name |
| Permission mode | open, see section 7 | hook: `permission_mode` | not found |
| Git branch | `.git/HEAD` of the session folder | same | same, with a workspace open |

For everyone, from what the daemon already sees: time in the current turn, turns and tool calls since arrival, arrival time, last activity.

## 3. Reading the logs

- Who reads: the Codex and Antigravity adapters, and the Claude Code mod for its own `sessions/<pid>.json`. The daemon opens no log.
- When: on the start of a session, after a model request and at the end of a turn. Not on tool events.
- How much: the last 512 KB of the log, in one read. In a 6 MB rollout the longest gap between two `token_count` lines is 232 KB. Nothing found means nothing sent, and the page keeps the last value.
- What: a fixed list of fields. Numbers must be finite numbers, the effort must be a short known word. The name is the only text.
- The SQLite file of Antigravity is opened read only, for one row by id.
- A missing file, a locked database or a new format gives no value. It never fails the hook, and the whole hook stays under its 500 ms limit.
- A test feeds logs full of marked text in every other field and checks that none of it comes out.

## 4. Wire

New optional fields, dropped when invalid: `title` and `branch` on `session` and `hb`, `effort` and `mode` on `session`. `step` already carries the context. `limits` moves to `session` too, for Codex.

The weather keeps following the Claude Code quota. The Codex quota is a line of the panel: mixing two plans in one sky would say nothing true.

## 5. Telling the tools apart

One colour per tool, used everywhere: Claude Code orange `#d97a4a`, Codex teal `#1fb5a3`, Antigravity violet `#8a5cf0`.

- Desk: the shell of the monitor takes the colour, so the desk says it while its owner is at the coffee machine.
- Avatar: the badge beside the head, now for Claude Code too. Original glyph, no brand logo.
- Panel: badge and tool name in the title bar.
- Hover label: the tool name for the three.
- Shirts follow the model family. GPT and Gemini get their own colour, today both are "other".

## 6. Panel

- Title: the session name, else the folder, else the avatar's name.
- Rows, only when known: avatar, tool, model and effort, repo and branch, folder when it differs from the repo, status with the time in the turn, permission mode, cost or "plan", quota, turns and tool calls, arrival.
- Context: the gauge when the window is known, else "207k tokens".
- `Recent events` stays, and says "nothing yet" when empty.

Avatars get a real name, first name then surname ("Camille Moreau", "Hugo Lambert"), picked from the session id as today. Two lists of 80, first names from several countries and never drawn from the look of the avatar. Two live sessions with the same name: the second takes another surname instead of "#2".

## 7. Open

- Effort and permission mode of Claude Code: the hook types carry both on some events. To be checked in a live session. Not shown if absent.
- Whether the daemon should poll the name: a `/rename` shows at the next heartbeat for Claude Code, at the next turn for the others. No polling planned.

## 8. Order of work

1. Names of avatars, false cost, hidden rows, durations and counters (no new data).
2. Colours, badge, monitors, shirts.
3. Session names and branch.
4. Codex numbers, then Antigravity numbers.
5. README: what leaves a session, updated with the names and the logs read.

Live check on a scratch daemon with one session of each tool.
