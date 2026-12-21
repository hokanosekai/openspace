# openspace v2: names, tasks, room life

Builds on `2026-12-20-openspace-mod-design.md` and the code on branch
`feat/openspace` of `hokanosekai/openspace`. Everything
from v1 stays: local only, read only, live only, no message text leaves a
session, the mod never answers or delays a hook it observes.

## 1. Pseudo and session title

- The page derives a pseudo from the session id: two original word lists
  (adjective-like and noun-like, about 40 each), picked by a stable hash of the
  id. Same id, same pseudo, across reloads and daemon restarts. Shown on the
  avatar's label instead of the folder name.
- The `#2` suffix rule moves to pseudos: two live sessions with the same pseudo
  get `#2`.
- The mod reads `session_title` from the classic `SessionStart` and
  `UserPromptSubmit` hook inputs (observe only, `return next(e)`) and sends it
  redacted, 80 code points max, on `hello` and on a new `title` body when it
  changes. The daemon stores it, the panel shows title, then folder, then pseudo.
- Spike first: managed plugins on this machine skip user-tier classic hooks
  (`PermissionRequest`, `Notification` were skipped). If these two are skipped
  too, look for another source of the title in the types; if none, the panel
  shows the folder and the feature is dropped. A hook that turns out to be
  skipped is not registered, since every skip prints an engine notice.
- The session id needed for the pseudo already reaches the daemon (`sid`); the
  view gains `sid` only as a hash input, never shown.

## 2. Subagent task

- The 15 s heartbeat already reads `$.agent.list()`. It now also sends, per
  active agent, `description` and the latest progress summary when present
  (types: the AgentInfo field described as "What it is doing"), redacted and cut
  to 80 code points, as an `agent task` body only when it changed.
- The page draws a small bubble above the subagent with the first ~24
  characters; the panel shows the whole text under the agent's row.

## 3. Moves by tool

- Tool kinds: `read` (Read, Grep, Glob, LS, NotebookRead), `web` (WebFetch,
  WebSearch, `mcp__claude-in-chrome__*`, any `mcp__*browser*`), `plan`
  (EnterPlanMode, ExitPlanMode, TaskCreate, TaskUpdate, TodoWrite), `desk`
  (everything else). The mapping lives in `shared/` so the page and tests share
  it.
- Spots: `read` the bookshelf, `web` the windows, `plan` a new whiteboard on the
  left wall, `desk` the actor's own desk. Each spot has several free cells; actors
  take the nearest free one and stand facing the furniture.
- Hysteresis on the page: an actor leaves for a spot only when the same kind
  has held for 2 s, and returns to its desk after 3 s with no tool of that kind.
  Works for sessions (main thread tool) and subagents (their own tool, already
  in `AgentView.tool`).
- Paths use the existing BFS; a spot cell is never a desk cell.

## 4. Coffee machine

- New furniture against the right wall.
- A session idle for 10 min (`idle` status, time from the daemon's last turn end
  or arrival) walks to it and stands there; it walks back when its status leaves
  `idle`. Several sessions share the free cells around it.
- The daemon exposes `idleSince` on the session view so a page opened late knows.

## 5. Zones by repo

- The mod sends `repo`: the base name of the nearest ancestor of the session
  cwd that holds `.git` (file or folder, so worktrees count), found once at
  start with `$.fs`, else the cwd base name. Redacted like other names.
- Desks become 4 islands of 4 (2 by 2 desks each), so `SEATS` goes from 12 to
  16; the room keeps its size or grows only as much as the islands need.
- Each island lies on a rug whose colour comes from a hash of the repo of its
  first occupant; an empty island has no rug.
- Seating in the daemon: a new session takes a free desk in an island already
  used by its repo; else a desk in an empty island; else any free desk. Sessions
  beyond 16 wait as in v1.

## 6. Micro-animations

All procedural, 2 to 4 frames, driven by the page clock, no new data:

- typing (`desk` tool or Edit/Write/Bash running): hands alternate on the
  keyboard, a key or two light up, the monitor shows scrolling lines;
- thinking (turn active, no tool): hand on chin and a `…` bubble;
- reading at the bookshelf: page flip; at the window: slight lean;
- idle at the desk: blink every few seconds, an occasional stretch or look
  around, desynchronised per actor;
- coffee: steam above the cup, a sip now and then;
- waiting for permission: the raised hand waves.

## Out of scope

Links between a lead and its teammates (a crew link would make openspace
depend on another mod); history or replay; acting on a session from the page.

## Testing

- Shared: tool-kind mapping, pseudo generation (stable, `#2` rule).
- Daemon: seating by repo (same repo island, empty island, overflow),
  `idleSince`, `title` and `agent task` bodies, wire parsing of the new bodies.
- Mod: title from the classic hooks (if kept), repo detection with a fake `$.fs`,
  agent task only on change, redaction of all new strings.
- Page: hysteresis timing of moves with a fake clock, spot allocation, coffee
  after 10 min, frame selection per state.
- Live check at the end: two real sessions in two repos, a subagent, a long read,
  a web call, an idle session past the coffee delay (shortened by a debug query
  parameter on the page, never in the daemon).
