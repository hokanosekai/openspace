# openspace spike (Task 0)

Date: 2026-12-20. Claude Code v2.1.339, spike mod loaded with `--plugin-dir /tmp/openspace-spike --permission-mode default`, driven through tmux. Echo server on `127.0.0.1:7499` (Bun). Timestamps `at` are epoch ms from `$.clock.now()`.

The mod loaded without error. Note: the session also ran the user's other mods and hooks (an `rtk` rewrite hook turns `ls` into a `( rtk ls ) 2>&1 | ...` pipeline, which is why Bash calls triggered an `ask` even for `ls`).

## 1. `$.http.fetch` to 127.0.0.1:7499

**Finding:** works, both from handlers and from a `$.clock.every(1000, ...)` callback. Host header seen by the server: `127.0.0.1:7499`. The custom header `X-Openspace-Token` arrives intact.

**Evidence:**
```
127.0.0.1:7499 probe {"tag":"session.start","at":1797769652192,...}
127.0.0.1:7499 probe {"tag":"tick","at":1797769653441,"data":{"ticks":1}}
127.0.0.1:7499 probe {"tag":"tick","at":1797769654442,"data":{"ticks":2}}
127.0.0.1:7499 probe {"tag":"tick","at":1797769655450,"data":{"ticks":3}}
```

**Consequence:** gate "1 fails" does not fire. HTTP push to the daemon is viable, including from timers. `session.start` event keys are only `cwd`, `surface`, `isInteractive`; the session id comes from `$.process.hookEnv()` (`CLAUDE_CODE_SESSION_ID`, plus `CLAUDE_PROJECT_DIR`, `CLAUDE_PID`, `CLAUDE_PLUGIN_DATA`).

## 2. `$.fs.read` of `~/.claude/openspace/token`

**Finding:** allowed. Returned the value `spike` (no `REFUSED`). Path built from `HOME` (`CLAUDE_CONFIG_DIR` unset here).

**Evidence:** `session.start` data: `"token":"spike"`.

**Consequence:** gate "2 fails" does not fire. No `token` userConfig option needed; Task 11 reads the file.

## 3. Permission order

**Finding:** `tool.call:before` fires BEFORE the permission prompt, not after approval. Sequence for `run ls in Bash`: `tool.call:before` (660215), `tool.check:before` (660490), `tool.check:after` with `decision: "ask"` (660538), prompt shown, approved at ~679592 (10 s wait plus polling), `tool.call:after` (684257). So the wait is settled after `next` in `tool.call`, as flightdeck does.

**Evidence:**
```
tool.call:before   at 1797769660215
tool.check:before  at 1797769660490
tool.check:after   at 1797769660538  v={"decision":"ask","reason":"..."}
(approval keypress at about 1797769679592)
tool.call:after    at 1797769684257
```

**Consequence:** gate "3 says after approval" does NOT fire. Keep `perm settled` on `callEnd` in Task 9. Also: `tool.check:after` with `decision: "ask"` is the reliable signal that a prompt is now pending (use it for `perm asked`). Event shapes differ: the `tool.call` event has the tool input flattened at top level (`command`, `description`, `to`, `message`...), while `tool.check` has `input` plus `approver` and `isReadOnly`.

## 4. Refused call

**Finding:** `tool.check:after` reports `v.decision = "ask"` (the refusal is not visible there, there is no `deny` decision). After the user selects "No", `tool.call:after` NEVER fires. Only `turn.complete` follows (about 600 ms later). `deny` is not observable.

**Evidence:**
```
tool.call:before  at 1797769703567
tool.check:before at 1797769703624
tool.check:after  at 1797769703639  v={"decision":"ask",...}
turn.complete     at 1797769704237  {"reason":"answer","durationMs":1583}
(no tool.call:after for toolu_016LX4yfn7TnuRtcCSG96UdQ)
```

**Consequence:** no gate in Step 5 covers this, but Task 9 must not assume `callEnd` always arrives. A pending ask must also be cleared on `turn.complete` (for the same `agentId`, or main when absent) and on `session.end`, otherwise a refused call leaves a stuck pending ask. The `deny` field of `tool.call:after` is useless for detecting refusals; treat "call started, ask seen, no end before turn.complete" as refused.

## 5. `agent.spawn` and `turn.complete.agentId`

**Finding:** `agent.spawn` event keys: `tool_use_id, prompt, description, subagentType, provider, model, parentModel, permissionMode, background, fork, name, cwd`. Result `r` keys: `model`, `agentId` (e.g. `a24fc9502fa5c76a5`). `turn.complete.agentId` equals `r.agentId` for the subagent's turn. The main turn's `turn.complete` has no `agentId` (undefined). Subagent tool events carry `agentId` too (`tool.call` and `tool.check` events), main-thread ones do not.

**Evidence:**
```
agent.spawn  r={"model":"claude-opus-5-5","agentId":"a24fc9502fa5c76a5"}
tool.call:before agentId=a24fc9502fa5c76a5 (Bash inside the Explore agent)
turn.complete {"agentId":"a24fc9502fa5c76a5","reason":"answer","durationMs":21696}
turn.complete {"reason":"answer","durationMs":2169}   <- main
```

**Consequence:** the spawn-to-turn mapping works as planned. Caveat: the main `turn.complete` can fire while a background subagent is still running (seen at 723239, 2 s after the spawn, subagent finished at 742879), so main turn end must not clear subagent state. `agent.spawn` fires after `next` returns, and the subagent's first `tool.call` can arrive in the same instant (event order: `agent.spawn` 721205, first subagent `tool.call:before` 723157), so the daemon must tolerate a subagent id seen before or just after its spawn.

## 6. `SendMessage` target field

**Finding:** the `tool.call` event has the input flattened: `e.to` is present (`"to":"nobody"`, keys `to, message, summary, tool, tool_use_id`). There is no `e.input` on `tool.call`. (On `tool.check` the input is under `e.input`.)

**Evidence:** `tool.call:before` keys `["to","message","summary","tool","tool_use_id"]`, `"to":"nobody"`.

**Consequence:** gate "6 says e.to" fires: nothing to change, `toOf` in Task 11 reads both (`e.to` first on `tool.call`, `e.input.to` on `tool.check`).

## 7. `session.end.reason`

**Finding:** `/clear` gives `reason: "clear"`; exiting with `/exit` gives `reason: "prompt_input_exit"`. After `/clear` NO new `session.start` fired (only one `session.start` in the whole run), and the `$.clock.every` timer from the first `session.start` kept its registration (the spike capped output at 3 ticks, so persistence is not proven).

**Evidence:**
```
session.end at 1797769765894 {"reason":"clear"}
turn.complete at 1797769773382   (the "hello" after /clear)
session.end at 1797769783258 {"reason":"prompt_input_exit"}
```
`grep -c session.start` on the log: 1.

**Consequence:** no gate in Step 5 covers it, but Task 11 must not treat `session.end` as "session is over for good": after `reason: "clear"` the session continues with no `session.start`. Either reset the session's state on `clear` and keep it registered (and re-emit `session.start` data on the next event), or have the daemon accept events for a known session id without a preceding start. Also check whether the session id from `hookEnv()` changes after `/clear` (not verified here).

## Gate decisions (Step 5)

| Gate | Fires? | Action |
|------|--------|--------|
| 1 fails (http) | No | Keep HTTP push |
| 2 fails (fs.read token) | No | Keep reading `~/.claude/openspace/token`, no `token` userConfig |
| 3 "after approval" | No (`tool.call:before` precedes the prompt) | Keep `perm settled` on `callEnd`; do not move it to `callStart` |
| 6 `e.to` | Yes | Nothing to change, `toOf` reads both |

Extra findings not covered by the gates: refused calls produce no `tool.call:after` (Q4), the main `turn.complete` can precede subagent completion (Q5), `/clear` ends the session without a new `session.start` (Q7).

## v2 spike: session title (2026-12-20)

`classic.SessionStart` and `classic.UserPromptSubmit` are both skipped for a user-tier mod on this machine: the managed plugin `cc-plugin-sec-default` runs first and sends the event on past user hooks (engine notice "its classic.<Hook> hook was skipped"). No title reached the probe. The mod API has no session title getter. Decision: DROP, plan Task 14 skipped; the panel shows folder then pseudo.
