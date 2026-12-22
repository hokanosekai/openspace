# Ideas

What comes next, in order. An idea gets its own spec in `docs/specs/` before any code.
Size: S is a few hours, M a day or two, L a project.

Every idea keeps the rules of the project: local only, hooks that observe and never block, no conversation, command or error text out of a session, no dependency in the page.

## 1. Alerts (S)

A session that waits for a permission two floors away goes unseen today, unless you look at the mini building.

- Tab title: `(2!) openspace` while two sessions wait. An orange dot on the tab icon.
- A click on the "waiting for permission" chip goes to the floor and opens the panel. The next click goes to the next waiting session.
- Browser notifications, off by default, only while the tab is hidden: a permission asked, or the end of a turn longer than a minute.

Files: `web/main.ts`, `web/index.html`, `web/style.css`, a new `web/notify.ts`.

## 2. Keep the state across a restart (S)

The daemon forgets everything when it restarts, so every `install.sh` empties the office. Claude Code sessions come back with their next heartbeat (15 s). Codex and Antigravity have no heartbeat: they stay away until their next event.

- The daemon writes its sessions, seats and floor order to a file next to the token (mode 0600, atomic write, versioned).
- At start it reads the file and drops the sessions whose process is gone.
- A file it cannot read is ignored. Losing the state is what happens today anyway.

Open question: a pid can be reused after a reboot. Store the boot id and drop the file when it differs.

Files: `daemon/main.ts`, `daemon/server.ts`, a new `daemon/store.ts`.

## 3. Context on the desk (S)

The context gauge is only in the panel, one session at a time.

- From 75 % of the context window, sheets pile up on the desk. The pile grows until compaction.
- `/clear` or a compaction empties the desk.

It needs the context size and the window of the session, so it depends on what each agent gives (Claude Code gives both).

Files: `web/desk.ts`, `web/sprites.ts`.

## 4. Cheaper rendering (M)

Measured on 2026-12-22 with 8 sessions at 1920x1080: 16 to 19 % of a core, all the time, nearly all of it in script.

In a profile, the room (`drawFrame`) takes about 41 % of the samples and the street (`drawLife`) about 26 %. The room comes first.

- Bake the furniture that does not move into the background instead of drawing it ten times a second. The hard part is depth: an avatar walks behind a sofa and in front of a table.
- Skip a frame when nothing moved.
- Draw the street less often, and stop it when the tab is hidden. Chrome already slows the timers of a hidden tab, so expect little there.

Measure before and after with the same scene. No target until the first step is measured.

Files: `web/sprites.ts`, `web/main.ts`, `web/city/life.ts`, `web/backdrop.ts`.

## 5. Several machines (L)

The sessions of every machine in one building.

What blocks it today:

- A Claude Code session is identified by its pid. Two machines can have the same one: the wire needs a machine id.
- A session is alive when its pid is. That check means nothing for another machine: a relay on each machine has to vouch for its own sessions.
- Two repos with the same folder name share a floor. Fine for one repo cloned twice, wrong for two different ones.

Security, before the first remote byte:

- The daemon stays on 127.0.0.1. Machines reach it through Tailscale, WireGuard or SSH, never on the open LAN.
- One ingest token per machine, each one revocable. Renew the current token at that point.
- Cap the open connections and the SSE clients. A slow client must not fill the memory of the daemon.
- `install.sh` must handle a path with a space.
