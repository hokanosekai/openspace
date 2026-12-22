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
| Session name | `<config>/sessions/<pid>.json`: `name` | `~/.codex/session_index.jsonl`: last `thread_name` of the id | `conversation_summaries.db`: `title` where `conversation_id` is the root |
| Cost | yes | "plan" | "plan" |
| Context used | yes | `token_usage.total_tokens` of the `PostModelRequest` hook, main thread only | last step of the transcript that has them: `input_tokens + cache_read_tokens` |
| Context window | yes | rollout, last `token_count`: `model_context_window` | not found: tokens with no gauge |
| Quota | yes | rollout, last `token_count`: `rate_limits` (percent, reset) | not found |
| Effort | open, see section 7 | rollout, last `turn_context`: `effort` | part of the model name |
| Permission mode | open, see section 7 | hook: `permission_mode` | not found |
| Git branch | `HEAD` of the repo the session folder is in | same | same, with a workspace open |

For everyone, from what the daemon already sees: time in the current turn, arrival time, turns and tool calls since arrival. These counters restart with the daemon.

Antigravity's `input_tokens` leaves the cached part out: on consecutive steps, the cache of one is the cache plus the input of the one before. The output holds thinking that is not sent back, so it stays out of the sum.

Branch: the walk that finds the repo already finds `.git`. In a worktree it is a file: follow its `gitdir:` line, then read `HEAD` there. A detached HEAD shows the first 7 characters of the commit.

## 3. Reading the logs

- Who reads: the Codex and Antigravity adapters, and the Claude Code mod for its own `sessions/<pid>.json`. The daemon opens no log.
- When, main thread only, never for a subagent and never on a tool event:
  - Codex: `SessionStart`, `PostModelRequest`, `Stop`.
  - Antigravity: `PreInvocation` and `Stop`. From the second model call of a turn, `PreInvocation` sees the numbers of the call before, so no new hook is needed.
- Which file: the path the hook gives, when it is a regular `.jsonl` file. For Antigravity, `transcript.jsonl` is preferred to `transcript_full.jsonl`: same token lines, half the size.
- How much: the last 512 KB of the log, in one read. In a 6 MB rollout the longest gap between two `token_count` lines is 232 KB. Between two `turn_context` lines it is 1.4 MB, so the effort is not always there. Nothing found means nothing sent, and the daemon keeps the last value.
- What: a fixed list of fields. A line is parsed only when it contains the name of the record looked for. Numbers must be finite. Effort and mode must be in a short list of known words. The session name and the branch are the only free texts, both go through `redact`.
- The SQLite file of Antigravity is in WAL mode. Open read only, `busy_timeout` 50 ms, one row by `conversation_id`, closed in a `finally`.
- Time: 50 ms for the local reads, measured on a 6 MB rollout. The POST keeps its own 500 ms limit, and the tool stops the hook after 2 s.
- A missing file, a locked database or a new format gives no value. It never fails the hook.
- A test feeds logs full of marked text in every other field and checks that none of it comes out.

## 4. Wire

New optional fields, dropped when invalid:

- `session`: `title`, `branch`, `effort`, `mode`, `limits`.
- `hb`: `title`, `branch`, `effort`, `mode` (it already carries `limits`).
- `step` already carries the context.
- `SessionView`: `title`, `branch`, `effort`, `mode`, `limits`, `turnStartedAt`, `turns`, `toolCalls`.

A missing field keeps the value the daemon has. A new session id under the same key (`/clear`) starts from nothing.

Codex quota: `window_minutes` 300 is `five_hour`, 10080 is `seven_day`, any other window is dropped. `resets_at` is in seconds, the wire wants milliseconds.

The weather keeps following the Claude Code quota: mixing two plans in one sky would say nothing true. `weatherOf` reads every session today, so it has to skip the other tools. Their quota is a line of the panel.

A paper plane finds its target by label or folder today. It tries the session name first, which is what `SendMessage` uses.

## 5. Telling the tools apart

One colour per tool, used everywhere: Claude Code burnt orange `#c4623a`, Codex teal `#1fb5a3`, Antigravity violet `#8a5cf0`.

- Desk: the foot, the back and the top edge of the monitor take the colour, with the dark outline. A thin frame around the screen would be lost at 7 by 8 pixels. So the desk says it while its owner is at the coffee machine.
- Avatar: the badge beside the head, now for Claude Code too. Original glyph, no brand logo.
- Panel: badge and tool name in the title bar.
- Hover label: the tool name for the three.
- The orange must not read as the alert orange (`#ff9a1f`) nor sink into the wood floor. The final shade is picked on screenshots, by day and by night.
- Shirts follow the model family. GPT and Gemini get their own colour, today both are "other".

## 6. Panel

- Title: the session name, else the folder, else the avatar's name.
- Rows, only when known: avatar, tool, model and effort, repo and branch, folder when it differs from the repo, status with the time in the turn, permission mode, cost or "plan", quota, and one line for the stay: "here 1h 20m · 4 turns · 38 tools".
- Context: the gauge when the window is known, else "207k tokens".
- `Recent events` stays, and says "nothing yet" when empty.

Avatars get a real name, first name then surname ("Camille Moreau", "Hugo Lambert"), picked from the session id as today. Two lists of 80, first names from several countries and never drawn from the look of the avatar. Two live sessions with the same name: the second takes another surname instead of "#2".

## 7. Open

- The path the Antigravity hook really gives in `transcriptPath` (the recording hides it). To be checked first: without it, no tokens.
- Effort and permission mode of Claude Code: the hook types carry both on some events. To be checked in a live session. Not shown if absent.
- Whether the daemon should poll the name: a `/rename` shows at the next heartbeat for Claude Code, at the next turn for the others. No polling planned.

## 8. Order of work

1. Names of avatars, false cost, hidden rows, durations and counters (no new data).
2. Colours, badge, monitors, shirts.
3. Session names and branch.
4. Codex numbers, then Antigravity numbers.
5. README: what leaves a session, updated with the names and the logs read.

Live check on a scratch daemon with one session of each tool.
