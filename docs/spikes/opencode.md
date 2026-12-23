# OpenCode spike

Date: 2026-12-23. OpenCode 2.6.6, model DeepSeek V4 Pro, throwaway repos. A recorder plugin wrote event types, field names, ids, numbers and text lengths, never a text. The terminals were driven through tmux.

Seen: a turn with tools, a subagent, a permission asked then allowed, one refused, a question, an interrupted turn, `/new`, `/exit`, a terminal closed, a client killed.

Not seen: a compaction, a failed model request, the same session open in two terminals, the desktop app, the web page.

## 1. Two places for a plugin

| | Server part (`index.ts`) | Terminal part (`tui.ts`) |
|---|---|---|
| Runs in | the background server, one process for every terminal | the terminal itself |
| Gets events of | every folder, once per loaded copy: two folders open, each event twice | every session of the server, once |
| `/exit`, terminal closed | **nothing is sent** | its cleanup function runs |
| Client killed | nothing is sent | nothing runs, but its pid is gone |
| Knows the session on screen | no | yes, `ui.router.current()` |

The server part alone cannot tell when somebody leaves. The terminal part alone gives all we show.

## 2. What the terminal part gets

| We need | Where it is |
|---|---|
| Session on screen | `ui.router.current()`: `home`, or `session` with its id. No event when it changes: read it on a timer |
| Turn | `session.execution.started`, then `.succeeded`, `.failed` or `.interrupted` |
| Tool | `session.tool.input.started` has the name and the call id. `.called`, `.success` and `.failed` have the call id only |
| Permission | `permission.asked` (`id`, `action`), `permission.replied` (`requestID`, `reply`) |
| Question | the tool `question`, and `form.created` (`form.sessionID`), then `form.replied` |
| Subagent | `session.created` with `parentID`, `agent` and `title`, then the turn events of that child session |
| Context | `tokens` of `session.step.ended`, and `limit.context` of the model in `data.location.model.list()` |
| Title, model, effort, cost | `data.session.get(id)`: `title`, `model.id`, `model.variant`, `cost` in dollars |
| Folder, branch | `location.directory`, `data.location.vcs.info()` |

- A subagent can run in the background: the main turn ends, the subagent goes on, then a new main turn starts by itself.
- `ui.tabs.list()` keeps the tabs of earlier runs: it does not say what is open now.
- `data.session.get()` does not know a child session yet when its `session.created` comes. Take the parent from the event.

## 3. Install

- A link `~/.config/opencode/plugins/<name>` to a folder that holds only a `tui.ts` or a `tui.js` is found and loaded. No config file to edit, no trust step.
- The plugin can read a file next to it (`import.meta.dir`) and has `fetch`.
- `opencode run` and `opencode mini` do not load it.
