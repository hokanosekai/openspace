# Changelog

## 0.10.1

- A session keeps the floor of the folder it was started in when plugins are reloaded. It used to follow the last `cd` of its shell.
- The model shows again right after a plugin reload.
- A session started from the home folder goes back to the hall.
- The turn that runs when the daemon starts is counted.
- New README, with pictures.

## 0.10.0

- The panel shows the session name, the git branch, the effort, the plan quota, the time in the turn and what the session did so far, for Claude Code, Codex and Antigravity as far as each one gives it.
- Codex has a context gauge, Antigravity its context tokens. `openspace-hook` reads them in the local logs of the two tools: a fixed list of fields, never the conversation.
- No more false `$0.00` for tools that run on a plan. A value that is not known has no row.
- One colour per tool, on the monitor, the badge and the panel.
- Avatars have a first name and a surname.
- The quota chip is gone from the header, the sky still follows the Claude Code quota.

## 0.9.2

- A Codex session stays on its floor when a tool runs in another folder.
- The figures behind the windows stand on the sill.

## 0.9.1

- The pairing link works once, for 10 minutes, and the browser cookie cannot send events.
- More secret shapes are masked before anything leaves a session.
- The page reconnects by itself, and the panel is redrawn only when it changes.
- The mouse wheel changes floor.
