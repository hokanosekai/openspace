# openspace 0.13.0: context on the desk

Goal: see from across the room which sessions carry a lot of context, without opening the panel.

Sheets pile up on the desk as the context grows. A compaction or a `/clear` takes them away.

## 1. Why not a percentage of the window

The idea was a pile from 75 % of the context window. On real sessions it would almost never show.

Measured on one machine, numbers only:

| | Window | Compacts at |
|---|---|---|
| Claude Code, 258 sessions over 30 days, 213 compactions | 1M | 200k to 380k for nearly all, median 366k |
| Codex, 93 sessions, 37 compactions | 258k | 181k to 245k |
| OpenCode, 3 sessions | 1M | none seen |
| Antigravity | not given | none looked for, up to 528k seen |

One Claude Code session in 258 went over 75 % of 1M. The 13 sessions open while this was written were all at 50 % or less.

Claude Code can tell a mod where it will compact (`autoCompactThreshold`). It answers 967k, in a script and in a terminal, for the models tried. The sessions of the same version compact near 367k. The cause was not found, so this number is not used.

## 2. The rule

What counts is how full the context is against `min(window, 400k)`, or 400k when the window is not known.

| Pile | From | On a 1M window | On Codex (258k) |
|---|---|---|---|
| none | 0 | 0 | 0 |
| 1, a few sheets | 25 % | 100k | 65k |
| 2 | 50 % | 200k | 129k |
| 3 | 75 % | 300k | 194k |
| 4, a tall pile | 90 % | 360k | 233k |

- 400k is where the sessions measured here compact, plus the reserve kept for it. It is one constant in `web/desk.ts`.
- The Claude Code requests of the last 30 days fall at 9 % below 100k, 42 % from 100k to 200k, 30 % from 200k to 300k, and 19 % above. So the piles do differ from desk to desk.
- A session that goes on to 900k keeps the tall pile. The pile says "this one carries a lot", not "this one compacts next". The panel keeps the exact figures.
- Antigravity gets a pile too, although it gives no window.

## 3. When it changes

- It grows with the next answer of the session: every agent already sends its context then. Nothing new on the wire.
- After a compaction it falls with the first answer that follows, not at the moment of the compaction.
- `/clear` empties the desk at once. Today the daemon keeps the old number until the next heartbeat, up to 15 s: it goes to 0 with the `/clear`.
- The pile belongs to the session, not to the desk. It stays while the session is at the coffee machine or in a meeting, and leaves with it.
- Subagents have no pile.

## 4. The drawing

Tried on a throwaway copy, four heights, day and night, on the twelve seats.

- **Place:** the front left corner of the desk, beside the keyboard. On the right, in front of the monitor, a tall pile hides the screen.
- **Look:** one white block with one outline, and a grey line every 2 pixels for the sheets. An outline around each sheet reads as a zebra.
- **Heights:** 2, 4, 7 and 10 pixels. At 10 it covers the edge of the neighbour's monitor. If that bothers by eye, 9.
- A desk whose decoration is a sheet of paper loses it while there is a pile: they stand in the same place.
- The pile is a stamp, one per seat and height, like the rest of the desk.

No colour, no alert, no sound: a full context is not a problem to solve, and orange already means "waiting for you".

## 5. Files

| File | Change |
|---|---|
| `web/desk.ts` | `pileOf(tokens, window)`: 0 to 4, and the drawing |
| `web/sprites.ts` | the pile on the desk, the paper that gives way |
| `daemon/reduce.ts` | `/clear` puts the context at 0 |
| `README.md` and its images, `docs/ideas.md`, `CHANGELOG.md`, three manifests | 0.13.0 |

The mods do not change: `./install.sh`, no `/reload-plugins`.

## 6. Tests

- `pileOf`: each edge of the table, window unknown, window of 200k, 258k and 1M, 0 tokens, more tokens than the window.
- Each height gives a different picture, on every seat, and nothing changes outside the area of the desk and what stands above it.
- Height 0 gives the picture of 0.12.1, to the byte.
- The pile never overlaps the mug, the plant, the notes or the lamp. The paper is gone when there is a pile, and back after.
- Frames with and without stamps stay the same, with piles.
- Daemon: `/clear` sends a view with 0 tokens. The next heartbeat still wins.
- `scripts/perf.ts` against `v0.12.1`: no scene slower than the noise.

By eye: the office as it is, by day and by night.

## 7. Not in this version

- **The real compaction limit of each session.** To look at again if the figure Claude Code gives starts to match what it does.
- **Sheets that fly away at a compaction.** Nice, but it needs an event that only some agents give.
