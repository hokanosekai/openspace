# openspace 0.11.0: alerts, and a daemon that remembers

Goal: see a session that waits for you without looking at the page, and keep the office full when the daemon restarts.

Ideas 1 and 2 of [ideas.md](../ideas.md). The two parts share no code: each one can ship alone.

## 1. Decisions

- Alerts come from the page. The daemon sends nothing to the desktop.
- Browser notifications are off until you turn them on.
- A permission notifies only when it is still waiting after 10 s. Most are answered in the terminal at once, and those must stay silent.
- "Not looking" means the tab is hidden **or** its window has no focus. Idea 1 said hidden only: a page open on a second screen or behind the terminal is not hidden, and would never notify.
- The state file holds what the page already shows, nothing more. It is a cache: losing it costs what a restart costs today.

## 2. Alerts

### Tab

- Title: `(2!) openspace` while two sessions wait, `openspace` otherwise.
- Icon: the cube of the header, with an orange dot while at least one session waits. The page has no icon today. Both are SVG in `data:` URLs, which the CSP allows for images, so `install.sh` has no new file to copy.

### Chip

"2 waiting for permission" becomes a button, and says "2 waiting for you".

Added after the first live test: a running `AskUserQuestion` or `ExitPlanMode` counts as waiting everywhere, like a permission. The question of a mod (`$.ui.ask`) comes as an `AskUserQuestion` call. The daemon decides it from the running tools, so the open sessions need no reload. A question asked outside a turn is only seen until the next heartbeat.

- A click shows the floor of the session that has waited the longest and opens its panel.
- The next click goes to the next one, then back to the first. The position is the selected session: no index to keep.
- A click when the selected session is not waiting starts from the first.
- A session in the corridor has no desk: its floor and its panel still open.

The order needs a time the page does not have. `SessionView` gets `waitingSince`: set when the first pending permission appears, `null` when none is left. Four events change the pending permissions (`perm`, `hb`, end of turn, `/clear`), so it is computed once, after the event is applied.

### Notifications

A second chip turns them on and off: `alerts off`, `alerts on`, `alerts blocked` when the browser refuses. The browser asks for its permission on the click that turns them on, never on page load. `localStorage` keeps on or off only: blocked is always read from the browser. No chip in a browser without notifications.

| When | Text | Condition |
|---|---|---|
| A permission waits | session name, "waits for your permission", repo | not looking, still waiting after 10 s |
| A turn ends | session name, "turn over after 4m", repo | not looking, turn of a minute or more, no subagent running |

- Focus and status are read when the 10 s end, not when the permission arrives.
- The length of a turn comes from the session as it was before the patch: once a turn is over, `turnStartedAt` is `null`. No known start, no notification.
- One notification per session, by its `tag`: a new one replaces the old one. It closes when the permission is answered.
- A click opens the right floor and the panel, and asks for the page to come to the front. A Wayland compositor can ignore that last part.
- A snapshot (page load, reconnect) never notifies. Only a live change does.
- The text says "over", not "done": the wire does not tell a turn that failed from one that worked. A session that goes stale notifies nothing.
- The desktop may keep the text in its history. It is the session name (already redacted) and the repo name: no command, no tool input, no question.

The events drive this, not the 100 ms loop: the browser slows the timers of a hidden tab, not the event stream. The 10 s wait is one fresh timer per permission. To check live: a tab hidden for more than 5 minutes, and two tabs open at once.

A tab the browser has unloaded says nothing. That is a limit, written in the README.

## 3. State across a restart

### File

`state.json` next to the token, mode 0600, written to a temporary file then renamed, like the token.

```
{ "v": 1, "boot": "<boot id>", "savedAt": 0, "nextId": 0, "floorBorn": [], "sessions": [] }
```

A session is saved whole: identity, seat, floor, name, model, context, cost, quota, counters, subagents, running tools, pending permissions, last 20 events. Paper planes in flight are not saved.

- `epoch` and `lastSeq` are saved too: they are what drops a late event of an older load of the mod. Claude Code only: the other agents have no epoch (`NaN` in memory, which JSON writes as `null`), so the file leaves it out and the load puts `NaN` back.
- The ids above the pid range (Codex, Antigravity) and `nextId` are saved, so an open page sees the same avatars at the same desks after its reconnect, and nobody walks in again.

### Writing

- After a change, at most once every 5 s. With no change, every 20 s: `savedAt` must say when the daemon was last up, even after a crash in a quiet office.
- On `SIGTERM` and `SIGINT`, at once, then exit. This is the path of `install.sh`.
- A failed write logs one line and changes nothing else. A crash loses 5 s at most.

### Reading, once, before the port opens

1. Another `v`, another boot id, more than 4 MB, or JSON that does not parse: ignored, the office starts empty.
2. Every field is checked, like an event of the wire. A session with a wrong field is dropped alone.
3. A session is kept only if its process is alive **and** is the same process. A pid can be given to another program, even without a reboot: the file holds the start time of each process (field 22 of `/proc/<pid>/stat`, counted after the last `)`: the name of the program can hold spaces). For Codex and Antigravity it is the host process, which lives as long as the tool.
4. Two sessions with the same id or key: the first stays, the other is dropped. Two sessions at one desk, or a desk that does not exist: the second loses the desk, not its place in the office, and gets a free one.
5. `byKey` is built again from the sessions, and `nextId` is at least one more than the highest id. Else the next Codex event would make a double.
6. `floorKey` is set before `relayout` runs. Without it `relayout` believes everybody changed repo and takes all the desks away.

Without `/proc` there is no store, and the daemon works as today.

### Time spent down

The daemon was not listening, so its absence is not silence from the sessions. `lastSeen` and `staleSince` move forward by the time it was down, never backward if the clock was set back. The time of the quota reading does not move: the reading did get older.

What a session did meanwhile is lost:

- Claude Code corrects itself with its next heartbeat, 15 s at most.
- Codex and Antigravity have none. After a short stop (under a minute) their state is kept as it was. After a longer one, their turn, tools, permissions and subagents are dropped, and they come back idle from now.
- A Codex turn that ends during a short stop stays "working" until its next event, or until it goes stale after 15 minutes. Accepted: a restart takes about a second.

### Privacy

New: session names, branches and the short texts of subagents are now on disk, where they were only in memory. They are the redacted texts the page shows, in a 0700 folder, and the uninstall command of the README already removes it. The README says so.

## 4. Files

| File | Change |
|---|---|
| `daemon/store.ts` (new) | `save`, `load`, checks, boot id and process start time |
| `daemon/server.ts` | loads before listening, marks the state as changed, saves on a timer and on `stop` |
| `daemon/main.ts` | path of the file, signals |
| `daemon/reduce.ts`, `shared/wire.ts` | `waitingSince` |
| `web/notify.ts` (new) | title, order of the waiting sessions, when to notify. No DOM: the browser calls are given to it |
| `web/main.ts`, `web/index.html`, `web/style.css` | chips, icon, wiring |
| README, `docs/room.md`, `CHANGELOG.md`, three manifests | 0.11.0 |

The store is an option of `startServer`: without a path nothing is read or written, so no test touches the real file.

## 5. Tests

- Store: a full state saved then loaded gives the same `view` for every session. One test each for the wrong version, the wrong boot id, a cut file, a file too big, a dead pid, a pid given to another process, a program name with a space and a `)`, a bad field, two sessions at one desk.
- Three Codex sessions behind one process: all back, at the same desks, and their next event makes no double.
- Down 10 s, down 1 h, and a clock set back: stale times moved, quota time not moved, Codex kept busy then idle.
- After a load, an older `seq` of the same epoch is still dropped and the next one is accepted.
- The file is 0600 and no temporary file is left.
- A real daemon process: events, `SIGTERM`, start again, same `/state`.
- Notify, with a fake clock: answered at 9 s says nothing, still waiting at 10 s says it once, looking at the page when it arrives but not at 10 s says it, a timer that fires late after the answer says nothing, a snapshot says nothing, a turn of 59 s says nothing, a turn that leaves subagents running says nothing, focus on the page says nothing.
- Chip: oldest first, then the next, then back to the first, and a waiting session that leaves between two clicks.

By eye: `install.sh` with a Codex session open, and one notification of each kind.

## 6. Not in this version

- A sound, or a notification from the daemon with the page closed.
- Answering a permission from the page: it stays read only.
- History over several days.

The first update to 0.11.0 still empties the office once: 0.10.1 leaves no file behind.
