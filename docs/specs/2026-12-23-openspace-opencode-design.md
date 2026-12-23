# openspace 0.12.0: OpenCode

Goal: OpenCode sessions in the office, with as much detail as Claude Code. And adding the agent after it gets cheap.

Based on `docs/spikes/opencode.md`, recorded on OpenCode 2.6.6.

## 1. What you see

- One avatar per terminal that has a session open, on the floor of its repo.
- It works during a turn, raises its hand for a permission or a question (alerts included), and shows its tools and its subagents.
- The panel gives title, model, effort, repo, branch, context gauge and cost in dollars. No plan quota: OpenCode has none to give.
- It leaves by the lift on `/exit`, when the terminal closes, and when the client is killed.
- Colour: pink `#e2559b`. Badge: two upright bars, an original shape.

Not shown: `opencode run`, `opencode mini`, the desktop app and the web page. No plugin of ours runs there.

## 2. Rules

| Case | What happens |
|---|---|
| OpenCode open on its home screen, no session yet | nobody |
| A session is opened or resumed | it arrives |
| `/new`, then a first prompt | the old session leaves, the new one arrives |
| Another session is opened while a turn still runs | the first one stays until its turn and its subagents end |
| Back to the home screen | the session stays until another one opens: the terminal is still there |
| A subagent asks for a permission | its session raises its hand |
| A subagent goes on after the main turn | it stays drawn, the session is idle |
| The daemon restarts | everybody is back within 15 s, in the right state |

## 3. How

- **One plugin, terminal part only.** It runs in the terminal, so its pid is the terminal's. The daemon already removes a session whose pid is gone.
- **It follows its own sessions.** The plugin hears the events of every terminal. It keeps those of the session on its screen and of its subagents, and drops the rest.
- **A heartbeat every 15 s**, as the Claude Code mod sends. It repairs whatever was lost. For that it also lists the running calls.
- **OpenCode's own state wins.** Every 500 ms the plugin compares the turn, the subagents, the permissions and the questions it follows with what the terminal holds. A cut between the terminal and its server loses events, and nothing else would tell.
- **One new rule in the daemon.** The table of the agents says who sends a heartbeat: those get the short silence windows, and keep their turn across a long stop of the daemon. It also learns that `question` is a tool that waits for the user.
- **Never in the way.** Sending has a 500 ms timeout and no retry, nothing waits for it, and every error is swallowed. No toast, no command, no key.

### Privacy

The plugin runs where prompts and answers are in reach. It reads the fields listed in the spike and nothing else: never a prompt, an answer, a tool input or output, a question or a permission resource. The title and a subagent's description go through `redact`, as for the other agents. A test feeds it events with a marker in every other field and fails if one gets out.

### Install

`./install.sh --opencode` builds the plugin into one `tui.js`, puts the port and the path of the token file next to it, and links `~/.config/opencode/plugins/openspace` to that folder. Something else already there is left alone. The token itself is not copied. A terminal that is already open needs a restart.

A later `./install.sh` without the option rebuilds the plugin too, so that it follows the daemon.

## 4. One table per agent

Today the name of an agent is in `shared/wire.ts`, its colour and badge in `web/agents.ts`, and the daemon refuses a name it does not know.

- `shared/agents.ts` holds one row per agent: id, name, colour, badge. The wire and the page read it.
- An unknown agent with a well-formed id (`a-z`, `0-9`, `-`, 24 characters at most) is accepted. It is grey, with a question mark as its badge and its id as its name.

The next agent is then a row, an adapter and an installer option.

## 5. No agent is required

The token and the saved office were in `~/.claude/openspace`, so an office for Codex and OpenCode alone still made a folder for Claude Code.

- They live in `~/.local/state/openspace`, or in `OPENSPACE_DIR`. `install.sh` stops the daemon, moves the old files, starts it: same token, same office, the browser stays paired.
- The Claude Code mod looks in the new folder, then in the old one, because it can be updated before the script runs again.
- `./install.sh --claude` installs the Claude Code plugin from the clone, `--all` the plugin of every agent found on the machine. Without an option, the daemon alone, and a line that names the agents not followed yet with the command to add them: a plugin is never added to an agent without being asked.

## 6. Files

| File | Change |
|---|---|
| `shared/agents.ts` (new) | the table, the neutral row |
| `shared/wire.ts`, `web/agents.ts`, `web/panel.ts`, `web/sprites.ts`, `daemon/store.ts` | read the table |
| `shared/tools.ts` | `question` waits. OpenCode's `read`, `grep`, `glob`, `webfetch` and `websearch` send the avatar where Claude Code's do, and its edits and shell calls show the same bubble and screen |
| `adapters/opencode.ts` (new) | events to wire events. Pure |
| `agents/opencode/tui.ts` (new) | the plugin: listens, reads the screen, sends |
| `install.sh`, `scripts/` | `--opencode`, `--claude`, the move of the state folder |
| `daemon/token.ts`, `hooks/register.ts` | the state folder |
| `README.md`, `docs/ideas.md`, `CHANGELOG.md`, `scripts/screenshots.ts`, three manifests | 0.12.0 |

## 7. Tests

- Mapper, on sanitised recordings: turn, tools, refused permission, question, interrupted turn, background subagent.
- Two terminals on one server: each reports its own session only.
- `/new`, going home, changing session in the middle of a turn.
- Privacy: the marker test of section 3.
- Wire: an unknown id is accepted and neutral, a malformed one is refused. A saved state with an unknown agent loads.
- `install.sh` in a temporary home: link made, link kept, foreign folder left alone.
- The move: files moved once, a folder in use left alone, nothing foreign deleted.
- Live: a real session in the office, with a permission, a question, a subagent, `/exit` and a killed client.

## 8. Limits

- The same session open in two terminals is one avatar. When one of them closes, it leaves, then comes back at the next heartbeat of the other.
- OpenCode's plugin API is young: 2.0 replaced the one of 1.x. The README names the version tested.
