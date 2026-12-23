# openspace 0.12.1: the same picture for a third of the work

Goal: the page uses at least 2.5 times less script time, and not one pixel changes.

The page draws ten times a second for as long as it is open. Most of that work gives the same result as the time before.

## 1. What it costs today

Measured on 0.12.0 in a headless Chrome at 1920x1080, on a made-up office. "Script" is the CPU time of the page's own code, in % of one core. "A tick" is the median time of one drawing.

| Scene | Script | A tick |
|---|---|---|
| A floor with 8 sessions at work, by day | 20.8 % | 23.2 ms |
| The same by night, with rain | 12.8 % | 12.1 ms |
| The same by day, all 8 idle | 18.7 % | 19.2 ms |
| The hall, nobody there | 10.8 % | 10.2 ms |
| Tab hidden (Chrome slows it to one tick a second) | 1.7 % | 16.4 ms |

The machine was busy with something else, and that moves these numbers: the first scene gave 18 to 28 ms from one run to the next. So rows do not compare with each other. Only two versions run at the same time do, and the target is a ratio for that reason.

Where the time goes, first scene:

- **`fillPoly`, 47 %.** For each pixel of the box around a shape, it asks whether the pixel is inside. Then it looks the colour up again, pixel by pixel.
- **The furniture.** The same sofa, plants, shelves and desks are drawn again each time. This is most of what calls `fillPoly`.
- **The street, 20 %.** Nearly half of it is working out who walks and who drives, again at each tick, although nobody new sets out more than once every 3 seconds. The rest is drawing them.

An empty hall costs more than half of a busy floor. The avatars are not the problem.

## 2. What changes

**1. Fill by rows.** `fillPoly` works out where each row enters and leaves the shape, and fills between the two in one go. An opaque colour is written as one 32-bit value. A see-through colour (the glass walls) is blended row by row too. Clipped or textured fills keep going through `px`.

**2. Stamps.** A piece of furniture that does not move is drawn once, alone, and its pixels are kept. After that it is copied. It keeps its place in the depth order, so an avatar still walks behind the sofa and in front of the table. This is why nothing is baked into the background.

- Stamped: shelf, plants, sofa, tables, chairs, counter, bar, coffee machine without steam, games, and the body of a desk with what lies on it.
- Drawn each time, because they change or let the floor show through: screens, hands, arcade cabinet, steam, glass walls, avatars, bubbles.
- A desk has one stamp per seat, colour of agent, and day or night.
- The first frame of a page makes no stamp, and each later one makes one at most. All are there after a few seconds, and nobody waits for them.
- A piece that falls into place on a new floor, fades, or is cut by the lift doors is drawn the old way for that moment.

**3. The street's plan.** Who is on the way, their colours and their stops are worked out when a new slot or a new minute starts. Each tick only works out where they are.

**4. The light.** At night every pixel is multiplied by the colour of the hour. A table gives the result for each of the 256 values, rounded the same way.

**5. Hidden tab.** Nothing is drawn. The scene goes on, so everybody is in the right place when the tab comes back, and it is drawn at once.

The daemon, the wire and the mods do not change: `./install.sh`, no `/reload-plugins`.

## 3. What the trial gave

All but the light were tried on a throwaway copy, run at the same time as 0.12.0:

| Scene | Script, before and after | A tick, before and after | Script divided by |
|---|---|---|---|
| 8 at work, by day | 20.8 % to 6.2 % | 23.2 to 6.7 ms | 3.4 |
| Night and rain | 12.8 % to 4.7 % | 12.1 to 4.4 ms | 2.7 |
| 8 idle | 18.7 % to 6.1 % | 19.2 to 6.2 ms | 3.1 |
| Empty hall | 10.8 % to 4.2 % | 10.2 to 3.9 ms | 2.6 |
| Hidden tab | 1.7 % to 0 % | 16.4 to 0.2 ms | |

Filling by rows does most of it: alone, it halves the script time.

The picture is the same. 192 frames of the copy (hall and floor, day and night, 0 to 12 sessions, asleep or not) match 0.12.0 to the byte. So does the street at 1 200 moments, with 98 926 walkers and cars. The drawing specs pass on the copy too.

**Not measured:** the share of the graphics card. This Chrome composites without one, so its number says nothing about a real screen. The page still sends as many pictures as before, so expect no gain there.

## 4. Target

- Script time divided by at least 2.5 in each of the four visible scenes, both versions run side by side.
- Nothing drawn when the tab is hidden.
- The same picture as 0.12.0, to the byte.
- The first picture is not slower than today. The copy fails this one: making all the stamps took the first frame from about 170 to 420 ms (one run, in Bun). It scans the whole canvas for each piece. Scanning only the box around the piece is the fix to try first.

## 5. What the code gives

`scripts/perf.ts` against the `v0.12.0` tag, last run:

| Scene | Script | A tick | Script divided by |
|---|---|---|---|
| 8 at work, by day | 19.7 % to 6.5 % | 21.8 to 7.4 ms | 3.0 |
| Night and rain | 14.2 % to 4.8 % | 15.8 to 5.2 ms | 2.9 |
| 8 idle | 16.7 % to 5.5 % | 16.8 to 6.2 ms | 3.0 |
| Empty hall | 16.9 % to 6.3 % | 19.3 to 6.7 ms | 2.7 |
| Hidden tab | 1.5 % to 0 % | 14.5 to 0.3 ms | |

The first drawing, median of 15 loads: 55 to 38 ms on a busy floor, 47 to 44 ms in the hall.

## 6. Files

| File | Change |
|---|---|
| `web/sprites.ts` | fill by rows, 32-bit colours, stamps |
| `web/light.ts` | the light through a table |
| `web/city/life.ts` | the plan of the street |
| `web/main.ts` | nothing drawn when hidden, one drawing when the tab comes back |
| `scripts/perf.ts` (new) | the measure above: two versions side by side, one line per scene |
| `README.md`, `docs/ideas.md`, `CHANGELOG.md`, three manifests | 0.12.1 |

## 7. Tests

- Fill: random shapes, some of them half outside the canvas, give the same pixels as the present test of each pixel, which moves into the spec file as the reference.
- Stamps: a frame with stamps and one without are the same, for each seat, agent colour, day and night, in the hall and on a floor.
- Stamps: a piece that falls, fades or stands behind the lift doors never leaves a stamp of that moment.
- Light: each of the 256 values gives what multiplying it gives.
- Street: asking for moments in any order, back in time included, gives what a fresh page gives.
- Hidden: no drawing while hidden, one at once on return.
- Once, before the merge: frames compared with the `v0.12.0` tag, and `scripts/perf.ts` on both.

By eye: a new floor being built, a change of floor, somebody in the lift, day turning to night.

## 8. Not in this version

- **Fewer pictures a second**, for the room or the street. It shows, and there is little left to win.
- **Skipping a frame when nothing moved.** Cars, screens and typing hands move nearly all the time.
- **WebGL or a worker.** A rewrite, for what is now about 5 % of a core.
