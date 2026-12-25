# openspace

[![ci](https://github.com/hokanosekai/openspace/actions/workflows/ci.yml/badge.svg)](https://github.com/hokanosekai/openspace/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/hokanosekai/openspace)](https://github.com/hokanosekai/openspace/releases)
[![license](https://img.shields.io/github/license/hokanosekai/openspace)](LICENSE)

Your Claude Code, Codex, Antigravity and OpenCode sessions, live in a pixel-art office in your browser. See who works, who is idle and who waits for you.

![A floor of the office by day: seven sessions of four tools, one waits for a permission, one is in a meeting with its subagents](docs/images/office-day.png)

- One desk per session, one floor per repo. A colour per tool: orange for Claude Code, teal for Codex, violet for Antigravity, pink for OpenCode.
- An orange bubble when a session waits for you: a permission, a question, a plan to approve.
- Subagents walk in when they start and leave when they finish. A session that waits for them holds a meeting.
- Avatars move with the work: bookshelf to read, windows for the web, whiteboard to plan. When idle they get a coffee, sit on the sofa or play ping-pong.
- Sheets pile up on a desk as the context of its session grows. The desk is clear again after a compaction or a `/clear`.
- Outside, it is the time and the season of where you are: the real sunrise and sunset, bare trees in winter. With `openspaced weather <city>`, the real weather too.

![Another floor at night in the rain, with the lit windows of the floor below](docs/images/office-night.png)

Everything runs on your machine. The one exception is the weather, off until you ask for it. The page is read only: it never acts on a session.

## The detail panel

Click an avatar to see its session.

| Claude Code | Codex | Antigravity | OpenCode |
|---|---|---|---|
| ![Panel of a Claude Code session](docs/images/panel-claude.png) | ![Panel of a Codex session](docs/images/panel-codex.png) | ![Panel of an Antigravity session](docs/images/panel-antigravity.png) | ![Panel of an OpenCode session](docs/images/panel-opencode.png) |

Each tool gives what it can, and a value it does not give has no row:

| | Claude Code | Codex | Antigravity | OpenCode |
|---|---|---|---|---|
| Session name, model | yes | yes | yes | yes |
| Repo, branch | yes | yes | with a workspace open | yes |
| Context | gauge | gauge | tokens only | gauge |
| Plan quota | yes | yes | no | no |
| Cost | dollars | "plan" | "plan" | dollars |
| Effort | yes | yes | in the model name | yes |
| Permission mode | no | yes | no | no |

## Install

Linux, with [Bun](https://bun.sh) (found through `mise which bun`, then `PATH`) and systemd `--user`. Clone the repo and run the script:

```
git clone https://github.com/hokanosekai/openspace
cd openspace
./install.sh --all
```

`--all` adds the openspace plugin to every agent found on the machine. To choose, use one option per agent instead: `--claude`, `--codex`, `--antigravity`, `--opencode`. No agent needs another one. Without an option, the script installs the daemon alone and tells you which agents are not in the office yet.

Keep the clone: the Claude Code and Antigravity plugins are loaded from it.

The script copies the daemon, builds the page into `~/.local/share/openspace`, writes `~/.local/bin/openspaced` and a user unit, starts it, and prints a pairing link. Open that link in your browser: it works once, for 10 minutes. Run the script again after an update or a Bun upgrade; the options are only needed the first time. Codex keeps its own copy of the plugin: run `--codex` again when the changelog says that its hooks changed.

`OPENSPACE_PORT` and `OPENSPACE_DIR` (where the token and the saved office live, `~/.local/state/openspace` by default), if set when you run the script, are written into the unit, the `openspaced` wrapper and the Codex, Antigravity and OpenCode plugins. For Claude Code, set the plugin option `port` too, and keep `OPENSPACE_DIR` in the environment of its sessions.

## Agents

### Claude Code

Requires Claude Code 2.1.339 or later. The mods API can change between releases.

`./install.sh --claude` adds the clone as a marketplace and installs the plugin. You can do it from Claude Code instead, without a clone:

```
/plugin marketplace add hokanosekai/openspace
/plugin install openspace@openspace
```

The daemon's script is then in the plugin's folder: `bash ~/.claude/plugins/cache/openspace/openspace/<version>/install.sh`.

### Codex

Needs the Codex CLI with plugin support (hooks recorded with 0.179.0). After the daemon is installed:

```
./install.sh --codex
```

This writes `~/.local/bin/openspace-hook`, adds `agents/codex` as a local marketplace named `openspace` and installs `openspace@openspace`, with stdin closed and a 60 s timeout.

The hook files call `openspace-hook` by name, so `~/.local/bin` must be on the `PATH` of the process that runs the hooks. That process is `codex app-server`, which can be a background service: if it was started without `~/.local/bin` in its `PATH`, the hooks do not find the command. Restart it from an environment that has it.

Codex keeps the plugin's hooks inert until you trust them. Open `/hooks` in Codex and trust the openspace hooks once. After an update that changes them, Codex asks again and you trust them again. The script never does this for you.

A Codex session shows up when it starts, works during a turn, waits when Codex asks for a permission, shows its subagents, and leaves on `/exit`. A turn that fails at the model request (usage limit) ends instead of staying busy. Codex gives no heartbeat: a session that is quiet for 15 minutes shows as no signal, and leaves 30 minutes later (a killed terminal sends no exit).

To remove it:

```
codex plugin remove openspace@openspace
codex plugin marketplace remove openspace
```

### Antigravity

After the daemon is installed:

```
./install.sh --antigravity
```

This writes `~/.local/bin/openspace-hook` and links `~/.gemini/config/plugins/openspace` to `agents/antigravity`. Restart Antigravity.

The hook files call `openspace-hook` by name, so `~/.local/bin` must be on the `PATH` Antigravity runs its hooks with. If you start Antigravity from a launcher that does not load your shell profile, add it there.

A conversation appears on its first event; with a workspace open it sits on the floor of that workspace's repo, without one it is named `antigravity` and sits in the hall. A subagent conversation shows as a subagent of its root conversation, not as a session. Antigravity has no end-of-conversation event: a quiet conversation shows as no signal after 15 minutes and leaves 30 minutes later, and all of them leave when Antigravity quits.

To remove it: `rm ~/.gemini/config/plugins/openspace` (the link only) and restart Antigravity.

### OpenCode

Needs OpenCode 2 (tested with 2.6.6). After the daemon is installed:

```
./install.sh --opencode
```

This links `~/.config/opencode/plugins/openspace` to the plugin built in `~/.local/share/openspace/opencode`. No OpenCode config file is changed. Restart the terminals that are already open.

One avatar per terminal with a session open. It works during a turn, waits for a permission or a question, shows its subagents, and leaves when the terminal closes. After `/new`, the old session leaves once the new one starts. The same session open in two terminals is one avatar: when one of them closes, it leaves and comes back within 15 seconds.

`opencode run` and `opencode mini` do not load the plugin, so they do not show. The desktop app and the web page are not supported.

To remove it: `rm ~/.config/opencode/plugins/openspace` (the link only) and restart OpenCode.

## Usage

- `openspaced pair` in a terminal prints a new link to the page.
- `openspaced weather Rennes` turns the real weather on for a city, `openspaced weather off` turns it off. See [The weather](#the-weather).
- `/openspace` in Claude Code says whether the session reaches the daemon.
- The mouse wheel, PageUp and PageDown change floor, and so does a click on the small building on the right.
- Hold Alt to see every name.
- The orange "waiting for you" button opens the session that has waited the longest, then the next one at each click. The tab says it too: `(2!) openspace`, with an orange dot on its icon.
- The `alerts` button turns on the browser notifications, off by default. You get one when a permission or a question still waits after 10 seconds, and when a turn of a minute or more ends, only while you are not looking at the page. A click on it opens the session.

[docs/room.md](docs/room.md) explains every detail of the room.

## The weather

Off by default. The sun and the seasons work without it: they come from the date and from the city of your time zone, with no network.

| Command | Effect |
|---|---|
| `openspaced weather <city>` | looks the city up, says which one it took, turns the weather on |
| `openspaced weather 48.1, -1.7` | the same with coordinates, when the city found is not the right one |
| `openspaced weather auto` | the weather of the city of your time zone |
| `openspaced weather off` | no more calls |
| `openspaced weather` | the place, the last reading and its age |

The data comes from [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), whose free API is for non-commercial use. The daemon asks it, never the page: one call every 15 minutes at most, only while a page is open. Open-Meteo gets the name of the city when you run the command, then its coordinates rounded to 0.1 degree (about 10 km), and your IP address as with any request. It says it keeps its logs for 90 days. Nothing about your sessions is sent.

The choice is saved in `~/.local/state/openspace/weather.json`, so a new `./install.sh` keeps it.

## How it works

A small mod in each Claude Code session sends metadata to a local daemon, `openspaced` (Bun, 127.0.0.1:7477). Codex and Antigravity do the same through one hook command, `openspace-hook`, and OpenCode through a plugin in its terminal. The daemon keeps the state, serves the page, and saves the state to a file so that the office is still full after a restart.

## What leaves the session

Sent to the daemon, on your machine only:

- project folder name, session id
- the session name: the one you gave, or the title the tool made from the conversation, redacted and cut to 80 characters
- the git branch of the session folder, redacted and cut to 60 characters
- model names (session and subagents), the effort level, and the permission mode (Codex)
- session cost (Claude Code, OpenCode), context tokens and context window
- tool names and their status, and one flag when a tool call failed or was refused (`ok: false`, never the error text)
- subagent types, with a description redacted and cut to 80 characters
- the repo name: the folder that holds the nearest `.git`, else the project folder name
- the plan quota windows (the 5 hour and 7 day ones): percent used and reset time, nothing else
- a one-line progress text of each running subagent (what it is doing), redacted and cut to 80 characters
- `SendMessage` target names
- an optional label: `OPENSPACE_LABEL`, or `CREW_SCOPE` when the crew mod is used

Never sent: prompts, tool input, tool output, file contents.

Codex and Antigravity send the same kind of data through `openspace-hook`: the session or conversation id, the folder and repo names, the model name, tool names with a failed flag (Antigravity only, from whether its error field is empty, never its text), turn start and end, permission asks (Codex), and subagent ids and types. Never read from a hook call: prompts, the model's replies, tool arguments, tool input and output, results, error text, artifact paths.

Some facts are not in the hook calls, so `openspace-hook` also opens local files, read only, at the start of a session, after a model request and at the end of a turn:

- Codex: the end (512 KB) of the session's rollout for the context window, the quota percentages and reset times, and the effort. `~/.codex/session_index.jsonl` for the session name.
- Antigravity: the end (512 KB) of the conversation's transcript for two token counts. `conversation_summaries.db` for the conversation title.

Those files hold your conversations. Only the fields above are taken out of them, and a test checks that no other text gets through. The Claude Code mod reads one field, the name, of `~/.claude/sessions/<pid>.json`. The daemon reads two ids in the same file, the background job a process runs and the one it is parked on, to show a session sent to the background only once.

The OpenCode plugin runs in the terminal, where the whole conversation is in reach. It takes the session id and title, the folder, the branch, the model, the token counts and the cost, the names of the tools with a failed flag, the ids and actions of the permissions ("shell", never the command), and the type and title of the subagents. Never a prompt, an answer, a tool input or output, or the text of a question. A test checks it.

The progress text of a subagent is the model's own progress label. With the session title, it is the only model-written text that leaves a session, and only to 127.0.0.1. It goes through the same redaction as every other string (secret shapes masked, control characters and line breaks removed) and is cut to 80 characters, so it can still show file names.

A `SendMessage` to a name that matches no session flies into the lift.

What the page shows (session names, branches, subagent texts, last events) is also on disk, in `~/.local/state/openspace/state.json`, mode 0600 in a 0700 folder. It holds the redacted texts above with their ids, times and counters, never a prompt, a tool input or an output. It is only used after a restart of the daemon, for the sessions whose process still runs, and never after a reboot. The uninstall command below removes it.

## Security

- The daemon listens on 127.0.0.1 only.
- The token lives in `~/.local/state/openspace/token` (`OPENSPACE_DIR` if set), mode 0600.
- The OpenCode plugin and `openspace-hook` hold the path of the token file and the port, never the token itself, and post to 127.0.0.1 only, with a 500 ms timeout. `openspace-hook` never fails a tool: the hook answer is always given and the exit code is 0, even with the daemon down.
- The pairing link carries a code that works once, for 10 minutes, never the token. It gives the browser a cookie (HttpOnly, SameSite=Strict) that opens the page and its data, and cannot send events.
- To renew the token: delete the token file, run `systemctl --user restart openspaced`, then pair the browser again. Open sessions read the new token within 15 seconds.
- The Host header is checked. No CORS headers. The page ships with a CSP.
- `/openspace` prints the daemon status and never the token, since command output can reach the model.

## Uninstall

```
systemctl --user disable --now openspaced
rm -rf ~/.local/share/openspace ~/.local/bin/openspaced ~/.local/bin/openspace-hook ~/.config/systemd/user/openspaced.service ~/.local/state/openspace ~/.claude/openspace
systemctl --user daemon-reload
```

Then `/plugin uninstall openspace@openspace`. `~/.claude/openspace` is there only if you had 0.11 or older. The paths above are the defaults: `XDG_DATA_HOME`, `XDG_CONFIG_HOME` and `OPENSPACE_DIR` move them.

Remove the Codex, Antigravity and OpenCode plugins as described in their sections.

## Limits

- Local only. No remote machines, no sync.
- Codex and Antigravity: one session per Codex `session_id` and per root Antigravity conversation. A Codex permission that is denied may keep the avatar waiting until the turn ends. Sessions behind one host process (`codex app-server`, `language_server`) all leave when that process dies.
- 12 desks per floor, the rest go in a corridor list.
- Read only: the page cannot act on a session.
- The page sends the notifications: none when it is closed, or when the browser has unloaded its tab.
- After a stop of a minute or more, Codex and Antigravity sessions come back idle until their next event. Without `/proc` (not Linux) the state is not saved.

## Development

```
bun test --timeout 60000 daemon shared web adapters
claude plugin test .
bunx tsc --noEmit -p .
bun scripts/screenshots.ts
bun scripts/perf.ts <checkout of another version>
```

The last two use made-up sessions in a headless Chrome. One takes the pictures of this page again, the other measures what the page costs next to another version. The type check needs the mod API types, which Claude Code writes when it loads the mod.

To release: set the version in the three `plugin.json` files, add its section to [CHANGELOG.md](CHANGELOG.md), push to `main`, then push the tag `v<version>`. The release workflow runs the CI again and publishes.

[docs/ideas.md](docs/ideas.md) lists what comes next, and [docs/specs](docs/specs) how each version was designed.

## License

[MIT](LICENSE)
