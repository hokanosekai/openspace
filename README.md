# openspace

Every Claude Code, Codex and Antigravity session on this machine, and its subagents, drawn live in a pixel-art isometric office in your browser. One desk per session, subagents walk in when they start and leave when they finish, messages between agents fly across the room as paper planes. Sessions get a stable pseudo, sit in islands by git repo on a rug, walk to the bookshelf, the windows or a whiteboard by the tool they use, and live a small life when idle: a stretch, a coffee, the window, the sofa, a chat, a game of ping-pong. Every repo with a live session gets its own floor above the hall, a floor goes dark when every session on it is stale, a session waiting on its subagents holds a meeting in a glass-walled room, and the sky shows how much of your usage quota is left.

Two parts: a small mod in each Claude Code session (and, for Codex and Antigravity, one hook command, `openspace-hook`) that sends metadata to a local daemon (`openspaced`, Bun, 127.0.0.1:7477), and a page served by that daemon.

## Install

Requires Claude Code 2.1.339 or later. The mods API can change between releases.

```
/plugin marketplace add hokanosekai/openspace
/plugin install openspace@openspace
```

The shell equivalents are `claude plugin marketplace add hokanosekai/openspace` and `claude plugin install openspace@openspace`.

Then install the daemon. It needs Bun (found through `mise which bun`, then `PATH`) and systemd `--user`:

```
bash ~/.claude/plugins/cache/openspace/openspace/<version>/install.sh
```

On a machine without Claude Code, clone the repo and run `./install.sh` from it.

The script copies the daemon, builds the page into `~/.local/share/openspace`, writes `~/.local/bin/openspaced` and a user unit, starts it, and prints a pairing link. Open that link in your browser: it works once, for 10 minutes. Run the script again after a mod update or a Bun upgrade.

`CLAUDE_CONFIG_DIR` and `OPENSPACE_PORT`, if set when you run the script, are written into the unit and the `openspaced` wrapper so the daemon, `openspaced pair` and the mod agree. To change the port: set the plugin option `port` and re-run the script with `OPENSPACE_PORT=<n>`.

## Codex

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

## Antigravity

After the daemon is installed:

```
./install.sh --antigravity
```

This writes `~/.local/bin/openspace-hook` and links `~/.gemini/config/plugins/openspace` to `agents/antigravity`. Restart Antigravity.

The hook files call `openspace-hook` by name, so `~/.local/bin` must be on the `PATH` Antigravity runs its hooks with. If you start Antigravity from a launcher that does not load your shell profile, add it there.

A conversation appears on its first event; with a workspace open it sits on the floor of that workspace's repo, without one it is named `antigravity` and sits in the hall. A subagent conversation shows as a subagent of its root conversation, not as a session. Antigravity has no end-of-conversation event: a quiet conversation shows as no signal after 15 minutes and leaves 30 minutes later, and all of them leave when Antigravity quits.

To remove it: `rm ~/.gemini/config/plugins/openspace` (the link only) and restart Antigravity.

What the panel shows depends on what each tool gives. Codex: session name, effort, context gauge and plan quota. Antigravity: session name and context tokens, with no gauge (it does not say how big the window is) and no quota. Both show "plan" as their cost. The weather follows the Claude Code plan limits only.

## What leaves the session

Sent to the daemon, on your machine only:

- project folder name, session id
- the session name: the one you gave, or the title the tool made from the conversation, redacted and cut to 80 characters
- the git branch of the session folder, redacted and cut to 60 characters
- model names (session and subagents), the effort level, and the permission mode (Codex)
- session cost, context tokens and context window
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

Those files hold your conversations. Only the fields above are taken out of them, and a test checks that no other text gets through. The Claude Code mod reads one field, the name, of `~/.claude/sessions/<pid>.json`.

The progress text of a subagent is the model's own progress label. With the session title, it is the only model-written text that leaves a session, and only to 127.0.0.1. It goes through the same redaction as every other string (secret shapes masked, control characters and line breaks removed) and is cut to 80 characters, so it can still show file names.

A `SendMessage` to a name that matches no session flies into the lift.

## In the room

- Avatar names: each session gets a first name and a surname ("Camille Moreau"), derived from its session id, so it stays the same across reloads. When two live sessions draw the same name, the second takes another surname.
- Islands: three islands of four desks on a repo floor, two in the hall. A new session takes the lowest free seat of its floor, so the islands fill in order, and a session that leaves leaves a gap that nobody fills. Only the islands somebody sits in are drawn, and they fade in and out. The rug under an island takes its colour from the repo of the oldest session currently on that island. The front right corner is a lounge with a sofa; the hall also has a reception counter, a coffee bar, a ping-pong table, a table football and an arcade cabinet.
- Moves: after 2 s of reading tools (Read, Grep, Glob, LS) an avatar goes to the bookshelf, after 2 s of web tools (WebFetch, WebSearch, browser MCP) to the windows, after 2 s of planning tools (TodoWrite, plan mode, tasks) to the whiteboard. It goes back to its desk 3 s after the last such tool. Subagents do the same with their own tool.
- Idle life: a session idle for less than 2 minutes stays at its desk. After that, every 90 seconds on the wall clock, it draws what to do next, and the longer it has been idle the more it can do: at 2 minutes a stretch at the desk, the coffee machine or a window; at 10 minutes the sofa (a magazine, a phone, or a book fetched from the shelf and put back), watering a plant, a chat with another idle session, or a turn at the arcade cabinet in the hall; at 30 minutes a game of ping-pong or table football in the hall with a partner, or a visit to another floor. Two idle sessions that chat or play walk to their places on their own and the talk or the game starts when both are there. The draw only depends on the sessions and the wall clock, so a reload shows the same scene, with every avatar already in its place. A session that gets a prompt, waits on a permission or asks you a question runs back to its desk, from any floor. While its avatar is on another floor, its desk shows an empty chair, the screen in standby and a label saying where it is.
- Naps: a stale session naps, at its desk with its head on its arms, or lying on two seats of the sofa, at the same place for its whole nap. A session that goes stale while away walks home first. It sits up with a start when it wakes.
- Subagents appear at their desk when they start and leave when they finish; they walk out with their session when it leaves.
- Subagent bubbles: above each subagent, the first 24 characters of its task.
- Looks: each avatar has its own hair, skin, accessory (glasses, headphones, beanie, beard) and top (tee, hoodie, shirt), derived from its session id. The top takes the colour of the model family (Opus purple, Sonnet blue, Haiku green, GPT pink, Gemini yellow, other grey). Subagents wear their session's colour, with a small chest badge in the repo colour.
- Agents: one colour per tool, orange for Claude Code, teal for Codex, violet for Antigravity. It is on the frame of the monitor, on the small mark beside the avatar's head and in the title bar of the panel. The name tag of a session ends with the name of its tool.
- Walking and facing: avatars walk with a three-pose step, and turn their back to the room at the bookshelf, the windows and the whiteboard.
- Light: the windows and a sky behind the room follow your local time (night 21 to 6, dawn, day, dusk), with shadows under the furniture and the avatars. A small sun or moon chip in the header shows the phase.
- Desks: each desk keeps a few things on it (mug, plant, paper, sticky notes, lamp). The monitor shows code while a session edits, a terminal for Bash, a page for web tools, scrolling lines for other tools and a screensaver when idle. By night a typing avatar is lit by its screen and lamps turn on.
- Effects: a sparkle when a turn ends, confetti when it ran 10 minutes or more, a puff of smoke when a tool call failed. Page loads do not trigger them.
- Names: tags show on hover, for the selected session, for sessions waiting for permission, and for everyone while Alt is held. The selected session gets a light outline, its subagents a dimmer one.
- Floors: floor 0 is the hall, where sessions with no repo sit. Every repo with at least one live session, stale ones included, has its own floor above it, ordered by arrival and numbered with no gap; the floor goes with the last session of its repo, and a floor that is renumbered keeps its running meeting. The floor key is the repo folder name, so two repos with the same folder name share a floor. A repo floor whose sessions are all stale falls asleep: it is drawn dark with its screens and lamps off, and wakes when one of them is back. A floor with an idle session stays lit, and its avatars live their idle life in the light. A small building on the right edge has one slab per floor (the hall at the bottom): the current one is yellow, a sleeping one is dark, a slab turns orange with a "!" when a session there waits on a permission or just had a failed tool call, hover shows the repo and the session count, click goes there. The mouse wheel, or PageUp and PageDown, move one floor. Sessions arrive and leave through the lift, and a session that changes floor walks to the lift and comes out on the new floor.
- The building from outside: under the floor you look at, the floors below it show their facade, one window per seat (lit with a head in it for a working or waiting session, blue for an idle one, dark for a stale or empty seat), the repo name on a sign, and the hall with its door and the OPENSPACE sign. Around it stands a pixel-art city: two streets before us and two behind, neighbours with their shops and roof gardens, a square, a court and car parks, generated blocks as far as the page goes, and a hazy horizon. It follows the hour of your machine (dusk, lamps and shop windows at night, more lit flats in the evening than at 3am) and the sky's weather, and passers-by and cars walk and drive the four streets (umbrellas when it rains, few at night), hidden when a building or a tree stands before them; traffic lights run the four intersections, where cars queue at red and walkers wait at the kerb. Going up or down a floor moves the city, the facade and the room together. A new repo gets its floor built live: a crane on its slab in the mini building, and on the floor itself a scaffold, workers, rising walls and furniture that lands, while its sessions wait in the lift. When an island of desks fills or empties, two movers carry its tables in or out. A reload replays none of it, and reduced motion keeps only the still crane and an empty street.
- Meetings: a session with live subagents and nothing running of its own (it ended its turn and waits, or it waits on the `Agent`, `Task` or Codex `collaborationwait_agent` tool) walks to a glass-walled meeting room and sits at the head, its subagents sit around it. A repo floor has one room and opens a second one while a second meeting runs; the hall has two. When both rooms of a floor are taken, the group takes the lift to a free room in the hall and rides back when the meeting ends. Sessions that wait are served in the order they arrived. A meeting also ends when its session goes stale, and the session goes back to its desk. A session that runs a tool of its own keeps its subagents beside it, at its desk.
- Weather: the sky shows the quota of the most used window across the live Claude Code sessions: clear under 50 %, cloudy from 50, rain from 75, storm from 90 (rain falls, lightning flashes now and then; reduced motion turns lightning off and slows the rain). The numbers are in the panel of each session. A mod that cannot read the quota leaves the sky clear.
- Panel: the title is the session name, else its folder, else the avatar's name. A value the tool does not give has no row, and the quota goes when the session has been idle for 10 minutes: its number would be old. "Here" counts the time, the turns and the main-thread tool calls since the daemon first saw the session. The detail panel opens top left, move it by its title bar (it stays on screen and remembers where you left it), double-click the title bar to put it back.
- Debug: `?time=HH:MM` fixes the time of day (sky, light and wall clock), `?usage=<0..100>` forces the quota percentage of the weather, `?idle=<seconds>` (1 to 600) replaces the 2 minutes before an idle session starts to move, the other thresholds and the 90 second slot scale by the same ratio. They are page parameters only, the daemon never sees them.

## Security

- The daemon listens on 127.0.0.1 only.
- The token lives in `~/.claude/openspace/token` (`CLAUDE_CONFIG_DIR` if set), mode 0600.
- `openspace-hook` holds the path of the token file and the port, never the token itself, and posts to 127.0.0.1 only, with a 500 ms timeout. It never fails a tool: the hook answer is always given and the exit code is 0, even with the daemon down.
- The pairing link carries a code that works once, for 10 minutes, never the token. It gives the browser a cookie (HttpOnly, SameSite=Strict) that opens the page and its data, and cannot send events.
- To renew the token: delete the token file, run `systemctl --user restart openspaced`, then pair the browser again. Open sessions read the new token within 15 seconds.
- The Host header is checked. No CORS headers. The page ships with a CSP.
- `/openspace` prints the daemon status and never the token, since command output can reach the model.

## Usage

`/openspace` shows whether the session reaches the daemon. To get a page link at any time, run `openspaced pair` in a terminal.

## Uninstall

```
systemctl --user disable --now openspaced
rm -rf ~/.local/share/openspace ~/.local/bin/openspaced ~/.local/bin/openspace-hook ~/.config/systemd/user/openspaced.service ~/.claude/openspace
systemctl --user daemon-reload
```

Then `/plugin uninstall openspace@openspace`. The paths above are the defaults: `XDG_DATA_HOME`, `XDG_CONFIG_HOME` and `CLAUDE_CONFIG_DIR` move them.

Remove the Codex and Antigravity plugins as described in their sections.

## Limits

- Local only. No remote machines, no sync.
- Codex and Antigravity: one session per Codex `session_id` and per root Antigravity conversation. A Codex permission that is denied may keep the avatar waiting until the turn ends. Sessions behind one host process (`codex app-server`, `language_server`) all leave when that process dies.
- 12 desks per floor, the rest go in a corridor list.
- Read only: the page cannot act on a session.
