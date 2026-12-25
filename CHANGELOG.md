# Changelog

## 0.14.0

- The real weather outside: `openspaced weather <city>` turns it on, from Open-Meteo. Off by default, and then nothing leaves the machine. New skies: overcast, fog and snow, and light or heavy rain.
- The real sun: day and night follow the sunrise and sunset of the place, or of the city of your time zone.
- The seasons: blossom in spring, orange and red trees in autumn, bare ones in winter, white roofs and pavements when there is snow on the ground.
- A decorated tree and lights in the hall, from 1 December to 6 January.
- The sky no longer shows the Claude Code quota. It is still in the panel of each session.
- `?usage=` is gone. `?weather=`, `?season=` and `?date=` force what is outside.
- Going back and forth between pages no longer leaves the office on "connecting" after a few times.

## 0.13.1

- A Claude Code session sent to the background no longer shows twice. The process left in the terminal gives up its desk, and gets one again when the session comes back to it.

## 0.13.0

- Sheets pile up on the desk of a session as its context grows, in four heights: 100k, 200k, 300k and 360k tokens, or 25, 50, 75 and 90 % of a window smaller than 400k. A compaction takes them away.
- `/clear` puts the context back to 0 at once, on the desk and in the panel.

## 0.12.1

- The page draws the same picture with about a third of the work: 2.7 to 3 times less script time than 0.12.0, depending on the scene.
- A hidden tab draws nothing. It catches up as soon as you come back.
- `scripts/perf.ts` measures the page against another version of it.

## 0.12.0

- OpenCode sessions in the office, in pink: tools, subagents, permissions and questions, title, model, effort, branch, context and cost. Install it with `./install.sh --opencode`.
- openspace no longer needs Claude Code. The token and the saved office move from `~/.claude/openspace` to `~/.local/state/openspace` (`install.sh` does it). A link stays in the old folder, so a Claude Code plugin that is still at 0.11 keeps working until you update it.
- `./install.sh --claude` installs the Claude Code plugin, as the other options do for their agent.
- `./install.sh --all` adds every agent found on the machine. Without an option, the script says which ones are not in the office yet.
- `OPENSPACE_DIR` replaces `CLAUDE_CONFIG_DIR` as the way to move that folder.
- An agent the page does not know shows in grey under its own id. It used to be refused.

## 0.11.1

- The lift opens its doors when somebody takes it or comes out of it, with a lit cabin behind them.

## 0.11.0

- The tab shows how many sessions wait for you, in its title and on its new icon.
- A question (`AskUserQuestion`, or one asked by a mod) and a plan to approve count as waiting, like a permission: orange bubble, chip, alerts.
- The orange chip is a button: each click opens the next session that waits, the longest wait first.
- Browser notifications, off by default: a permission or a question that still waits after 10 seconds, and the end of a turn of a minute or more.
- The office is still full after a restart of the daemon. What the page shows is saved in `~/.claude/openspace/state.json`. This update still empties it once.
- First install: the daemon and the pairing link always use the same token.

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
