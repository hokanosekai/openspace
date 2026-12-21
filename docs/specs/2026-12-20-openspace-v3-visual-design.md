# openspace v3: visual pass

Builds on v1 and v2 (`2026-12-20-openspace-mod-design.md`,
`2026-12-20-openspace-v2-design.md`), branch `feat/openspace` of
`hokanosekai/openspace`. Page-side work: no new data from the
mod except where stated, no new hook. All art stays original and procedural, in
the existing palette and outline style. Invariants from v1/v2 hold (local only,
read only, observe-only hooks, no message text).

## 1. Avatars

- **Walk cycle**: 4 frames (legs and arms alternate), replacing the bob while a
  walker has a path. ~150 ms per frame.
- **Back view**: a second sprite seen from behind, used while walking away from the
  viewer (towards the back walls, i.e. the step decreases gx + gy) and while standing
  at the bookshelf, the windows and the whiteboard (facing the furniture). Front
  view otherwise. Left/right still by mirroring.
- **Variety**, from the same stable hash as the pseudo (session id; agent id for
  subagents): 6 hair styles (short, long, bun, curly, buzz, mohawk-ish quiff), hair
  colour as today, skin as today, optional accessory (none, glasses, headphones,
  beanie, beard; at most one), top style (t-shirt, hoodie with strings, shirt with
  collar). Same look across reloads and restarts.
- **Top colour by model**: the session's model family sets the top colour (opus
  violet, sonnet blue, haiku green, other grey), read from the model string the
  daemon already has. Subagents use their own model if the view carries it, else
  their session's.
- **Subagents**: smaller as today, plus a badge on the chest in the colour of their
  session's rug island (or of the session's top when not seated), so a subagent at
  the bookshelf still reads as belonging to someone.

## 2. Depth and light

- **Drop shadows**: an ellipse of darkened floor under every avatar, desk, chair,
  plant, bookshelf, machine, whiteboard. Drawn on the floor layer, before objects.
  Avatars' shadows move with them; desk shadows are baked in the room background.
- **Day cycle from the browser's local time**: phases night (21:00 to 6:00), dawn
  (6 to 8), day (8 to 18), dusk (18 to 21), blended over 30 min. Windows show sky
  colour, sun/clouds by day, stars and a moon by night. The room gets a tint
  (warm at dusk, dark blue at night, with walls and floor darker). At night the
  monitors of typing avatars cast a small light cone on the face and desk.
- **Debug**: `?time=HH:MM` on the page fixes the hour (page only).
- **Wall clock**: hands show the real local time, updated each minute.

## 3. Living desks

- **Desk items**, seeded from the seat index (stable per desk, not per session): 0 to
  2 of mug, small plant, paper stack, sticky notes, desk lamp (the lamp lights at
  night).
- **Screen by tool** of the session seated there: code lines in colour for
  Edit/Write/NotebookEdit, green terminal lines for Bash, a web page block layout for
  web kinds, a slow screensaver for idle, the existing scroll for anything else
  working. Subagent tools do not drive the desk screen.
- **Small effects** (page only, from transitions already in the patches):
  - turn end (status leaves `working` to `idle`): a short sparkle over the head;
  - tool failure: a grey smoke puff over the desk. Needs a flag: the mod's
    `tool end` body already carries `ok`? If not, add `ok: boolean` to `tool end`
    (tool.call resolved without deny vs threw/denied), wire + daemon pass it on in
    a short-lived `lastToolFailedAt` on the session view; no error text ever;
  - a turn longer than 10 min ending: a few confetti.
  Each effect lasts under 1.5 s and never stacks more than one per avatar.

## 4. Readability and background

- **Labels**: name tags show only on hover of the avatar, for the selected
  session, for sessions in `waiting_perm`, and for everyone while Alt is held.
  Subagent tags and task bubbles follow their session's tag rule; the task bubble of
  a hovered subagent always shows.
- **Selection**: a 1 px light outline around the selected avatar's sprite (and its
  subagents get a dimmer one).
- **Background**: the canvas area around the room becomes a sky matching the day
  cycle (gradient, stars at night) with a flat pixel city skyline along the bottom,
  windows lit at night. Drawn once per phase change into an offscreen canvas.
- The HUD and panel keep their current style; the HUD gets a small icon of the
  current phase (sun/moon).

## Out of scope

Non-integer zoom, sound, new furniture beyond desk items, per-user custom avatars.

## Testing

- Pure modules get unit tests: look generation (stable, distribution covers all
  styles), facing/back-view choice, walk frame index, day phase and blend for given
  hours, desk item seeding, screen mode per tool, effect triggers from patch
  transitions, label visibility rule.
- Render contact sheets for every new sprite state, and full frames at four hours
  (03:00, 07:00, 13:00, 19:30), checked by eye before each commit.
- Live check at the end with real sessions: walking, back view at the bookshelf,
  varied looks, model colours, shadows, time of day (real and `?time=`), desk
  screens by tool, sparkle on turn end, label rule with hover and Alt.
