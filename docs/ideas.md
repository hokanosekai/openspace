# Ideas

What comes next, in order. An idea gets its own spec in `docs/specs/` before any code.
Size: S is a few hours, M a day or two, L a project.

Every idea keeps the rules of the project: local only, hooks that observe and never block, no conversation, command or error text out of a session, no dependency in the page.

## 1. Alerts (S)

Done in 0.11.0.

A session that waits for a permission two floors away goes unseen today, unless you look at the mini building.

- Tab title: `(2!) openspace` while two sessions wait. An orange dot on the tab icon.
- A click on the "waiting for permission" chip goes to the floor and opens the panel. The next click goes to the next waiting session.
- Browser notifications, off by default, only while the tab is hidden: a permission asked, or the end of a turn longer than a minute.

Files: `web/main.ts`, `web/index.html`, `web/style.css`, a new `web/notify.ts`.

## 2. Keep the state across a restart (S)

Done in 0.11.0.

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

## 6. More agents (M for the first, S to M for each next one)

Every coding agent in the office, not only three.

Read in the official docs on 2026-12-22. Only OpenCode was also checked in its own binary (2.6.6). Nothing has been recorded from a live session yet, and a doc can be wrong: each agent starts with a spike, as Codex and Antigravity did.

| Agent | How it plugs in | Permission asked | Subagents | Context | Notes |
|---|---|---|---|---|---|
| [OpenCode](https://opencode.ai/docs/build/plugins/server/) | server plugin, event stream | `permission.asked` | child sessions | tokens and cost per session | title and model too |
| [Qwen Code](https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/hooks.md) | command hooks | `PermissionRequest` | start and stop | tokens and window, on `Stop` | the closest to Claude Code |
| [Copilot CLI](https://docs.github.com/en/copilot/reference/hooks-reference) | command hooks, `~/.copilot/hooks/` | `notification` | start and stop, not for `general-purpose` | not in the hooks, tokens in its local database | |
| [Pi](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/extensions.md) | TypeScript extension | only prompts of extensions | none seen | `getContextUsage()` | session name, model, thinking level |
| [Grok Build](https://docs.x.ai/build/features/hooks), terminal | command hooks, `~/.grok/hooks/` | `Notification`, content to check | start and stop | not seen | also reads the hooks of Claude Code: beware of doubles |
| [Cursor](https://cursor.com/docs/hooks), desktop | command hooks, `~/.cursor/hooks.json` | none seen | start and stop | only at compaction | its docs now share pages with Grok Build |
| [Gemini CLI](https://geminicli.com/docs/hooks/reference/) | command hooks | `Notification` | none seen | total tokens, but in a hook that runs on every chunk | read the transcript instead |
| [Droid](https://docs.factory.ai/reference/hooks-reference) | command hooks | `Notification` | a session with `calling_session_id` | only at compaction | permission mode |
| [Kiro CLI](https://kiro.dev/docs/hooks/types/) | command hooks, `~/.kiro/hooks/` | from 3.4.0 | stop only | not seen | V3 only for the session events |
| [Amp](https://ampcode.com/manual/plugin-api) | TypeScript plugin | not seen | parent thread | tokens per message | thread title |
| [Goose](https://github.com/block/goose/blob/main/documentation/docs/guides/context-engineering/hooks.md) | command hooks, `~/.agents/plugins/` | none | documented as not sent | none | folder only known on tool events |
| [Crush](https://crush.charm.land/integrations/hooks/reference) | command hooks | not checked | not checked | not checked | tool, turn and session events |
| [Cline](https://docs.cline.bot/sdk/plugins) | SDK plugin | not seen | not checked | usage in the snapshot | |
| [Aider](https://aider.chat/docs/usage/notifications.html) | one command when a reply is ready | no | no | no | too little: no start, no tool, no end |

Order: OpenCode, then Qwen Code and Copilot CLI, then the others when somebody uses them.

Before the second new agent, make adding one cheap: today the name, the colour, the badge, the adapter and the installer option of an agent live in different files. One table per agent, and an unknown agent gets a neutral colour instead of being refused.

Open questions:

- OpenCode runs its sessions in one server, so the process says nothing about one session. Use its own end events.
- With fourteen agents, colours stop being enough. The badge has to do the work.
- An agent that also reads Claude Code's hooks could announce the same session twice.

Files: `adapters/`, `agents/`, `shared/wire.ts`, `web/agents.ts`, `install.sh`.
