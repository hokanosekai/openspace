# openspace: the building seen from outside

Third of the three projects that rethink how the office fills up (the dynamic building shipped in 0.7.0, the idle life in 0.8.0). Today the floor you look at floats over a flat pixel city, and nothing tells you it sits in a building. This project draws the building around it:

- the **facade** of the floors below the shown one, with a window per desk that tells what its session does;
- a **backdrop** that moves with the height: the higher the floor, the lower the city and the more sky;
- the **street** at the foot of the building, with passers-by and cars, seen from the low floors;
- a **construction** scene when a floor is born, and **movers** who bring or take away the desks of an island.

The room keeps its size and its place on the screen. Everything is on the page: the daemon does not change and no wire field is added.

## 1. Layers and framing

The page stacks these layers, back to front:

1. **Sky and city** (`#sky`, `web/sky.ts`, the existing layer, outside the room wrapper). Its city moves down with the shown floor (section 2).
2. **Facade and street** (new pure module `web/facade.ts`, new canvas `#facade`). It sits **inside** `#room-wrap`, absolutely positioned under the room canvas and overflowing the wrapper downwards: nothing clips it today (only `body` has `overflow: hidden`). It slides and fades with the room on a floor change. It is tall enough to reach the bottom of the page plus the slide distance, so the slide never shows a gap under it.
3. **Street life** (new module `web/street.ts`, new canvas `#street`, also inside `#room-wrap`, between the facade and the room canvas): passers-by and cars. It slides with the room too.
4. **Room** (`#room`): unchanged size and position.
5. Rain, as today.

Both new canvases are `aria-hidden` and `pointer-events: none`: nothing on the facade or in the street is clickable, the clicks keep going to `#room`.

The camera does not move with the floor. Under the room, the facade fills whatever space the page leaves below the room. That space depends on the window size: `fitScale` picks an integer scale and centres the room, so on a page just taller than a multiple of the room height there is almost no space, and the facade shows only along the two diagonal edges at the sides (or not at all). This is accepted: no minimum is enforced and the room never shrinks for it. On a typical page it is about one floor under the front corner and three or four floors at the sides. The street shows only when the shown floor is low enough for it to fit (always from the hall, from floor 1 on most pages, from floor 2 on a tall one).

## 2. Sky and city

- The two city layers of `web/sky.ts` move down by an offset that grows with the shown floor. The near layer moves more than the far one (parallax).
- From about floor 6 only a strip of horizon is left at the bottom, under a lot of sky. The exact offsets are constants chosen in the plan.
- On a floor change with a slide, the city offset moves from the old value to the new one over the slide (`SLIDE_MS`), so the city does not jump while the building slides. This is the only time the sky is redrawn per frame. Otherwise it is drawn only on a light change, a resize or a floor change without a slide.
- The shown floor also changes without a slide (in `setMeta` when floors are renumbered, in `load()` on a snapshot, with reduced motion). Those paths set the offset at once and redraw the sky, the facade and the street.

## 3. The facade (`web/facade.ts`, pure)

### Geometry

- A facade floor is as high as a real floor: the room's wall plus its slab. Its two faces follow the two front edges of the room's slab.
- The floors under the shown one are drawn from the nearest down to the hall. The hall is the ground floor: its facade has the street door and the "openspace" sign (section 4), and the street lies directly under its slab. There is nothing below the hall.
- When the hall itself is shown, the room is the hall's interior, so its door and sign are not visible: the street is drawn directly under the room's slab.
- Floors that would start below the page are not drawn.

### Windows

- One window per desk: 12 for a repo floor (6 per face), 8 for the hall (4 per face). The mapping is fixed and does not follow the room's geometry: seats 0 to 5 of a repo floor are the windows of the left face from left to right, seats 6 to 11 those of the right face; for the hall, seats 0 to 3 on the left face, 4 to 7 on the right. The hall has no window for island 2, which it does not have.
- The state of a window comes from the session sitting at that seat:

| Session at the seat | Window |
|---|---|
| working, waiting on a permission, asking | lit, with the dark shadow of a figure |
| idle | blue (a screen saver) |
| stale | dark |
| nobody | dark |

- There is no attention signal on the facade: the mini building on the right already shows it.
- A floor that sleeps (every session stale, the 0.8.0 rule) has a darker facade, as its slab in the mini building is darker.
- The window colours follow the day cycle like the room's tint. At night a lit window is the brightest thing on the facade.

### Signs

- Each repo floor has a small sign on its cornice with its repo name (the last path segment, as the mini building label shows it) in pixel letters.
- The letters come from a new bitmap font module `web/font.ts`, 3 by 5 pixels: A to Z, 0 to 9, and `- _ .`. Lowercase letters are drawn as capitals; any other character is skipped.
- A name longer than the cornice (its length in letters is computed from the face length) is cut and ends with an ellipsis glyph.
- The hall has no cornice sign. Its sign is over the street door (section 4).

### When it is redrawn

On every change of the shown floor (with or without a slide, section 2), a light change, a resize, or when a window changes state (a session of a floor below changes status, arrives or leaves). Never per frame.

## 4. The street

### Fixed part (in the facade layer)

- The pavement, the kerb, the road with its markings.
- Street lamps, lit at night with the same day cycle as the rest.
- Across the road, the bottom of the opposite buildings, in the colour of the city.
- The entrance of the hall: a glass door and an "openspace" sign in pixel letters above it.

### Life (`web/street.ts`)

- **Passers-by**: small generic figures, smaller than the avatars, with their own looks. They are never sessions. They walk along the pavement both ways at slightly different speeds. When the weather is rain or storm they carry an umbrella.
- **Cars**: a few simple models in varied colours, crossing the road. Headlights on at night.
- **Density** follows the hour of the page (`minutesNow()`, so `?time=` changes it): about a passer-by every few seconds by day, almost nobody in the middle of the night. Cars are rarer than passers-by.
- **Determinism**: the street is a pure function of the real time, `state(t)`: who passes and where they are is drawn from seeds on time slots of the real clock, not from a live random source. Two tabs show the same street, and the tests are reproducible.
- **Load**: nothing pops in. Since the state is a function of the time, the passers-by already on their way are drawn where they are.
- **Cost**: the layer ticks only while the street is on the page, and stops otherwise. With reduced motion it stays still and empty (the fixed part of the street is still drawn).
- Out of scope: passers-by entering the building, any link with the sessions.

## 5. Holds and kept islands in the scene

The construction and the movers need two things `Scene` (`web/scene.ts`) does not have today. Both live in `Scene`, never in `drawFrame`, and both are skipped with reduced motion.

### Holding an avatar in the lift

- A per-actor `holdUntil` (monotonic time). While `mono < holdUntil`, the avatar stays inside the lift on its floor: it is not drawn, has no path, and `reconcileFloors` and the idle plan leave it alone. When the hold ends, it comes out of the lift as a live arrival does today.
- A hold is set only for an avatar whose floor is the shown floor at that moment, on a live patch, without reduced motion. On another floor, on a load or a reconnect, nothing is held (the avatar is placed as today).
- If the shown floor changes while an avatar is held, its hold ends at once and it is placed as on any floor that is not shown.
- A session that leaves while held is removed as today.
- A hold never lasts longer than the scene that set it (section 6 or 7), and a guard caps it at `BUILD_MS` plus one second.

### Kept islands

- `Scene` keeps, per floor and per island, the state of each of its two tables: `absent`, `in` (carried in by a mover), `set`, `out` (carried away by a mover). `drawFrame` draws the desks, the rug and the collision mask of an island from this state, not directly from the seated sessions.
- Without a scene the state follows the data at once: a table is `set` when its island has a seated session, `absent` otherwise.
- The rug appears with the first table set down and goes with the last table carried away. The collision mask is keyed by the set tables.
- The island fades of `web/fade.ts` go; `Fades` stays for the second meeting room. Its keys use the floor number, so a renumber during a room fade makes it jump to its state: accepted.

## 6. Construction of a new floor

### When

- Repo floors are numbered by birth order in the daemon (`daemon/floors.ts`), so a new floor is always the top floor.
- The page keeps the set of repos it knows. `load()` (a snapshot) sets it without any construction, and so does a reconnect. Patches buffered during `load()` are applied after it against that set.
- A floor is **born** when, on a live patch, a repo that is not in the set shows up, in the floors of a meta patch or as the repo of a session patch, whichever comes first: a session patch can arrive before the meta patch of the same batch. The repo is then added to the set.
- A repo that only changes number (a lower floor dissolved) is already in the set: no construction.

### How long

About 4 s from the birth (`BUILD_MS`, chosen in the plan).

### In the mini building

During those 4 s the new slab carries a small pixel crane, whatever floor is shown. With reduced motion the crane is still drawn, still.

### On the floor itself

If the new floor is shown during those 4 s (for example the user clicks its slab), the scene plays from where it is:

1. a bare slab with a scaffold and two workers in hard hats;
2. the walls rise from the floor;
3. the furniture lands: the first island, the lounge, the bookshelf;
4. the scaffold and the workers go.

The sessions of that floor that are on the shown floor during the scene are held in the lift until its end (section 5), then come out as today. When the floor is not shown, nothing is held. A new floor is never under the shown one, so the facade never shows a construction.

### Reduced motion

No scene and no hold. The crane stays still during the 4 s.

## 7. Movers

### When

- The trigger is, for each island the floor has (`islandOnFloor`), the change of "island k of floor f has a seated session". Seats are the lowest free seat and nobody moves to fill a gap, so island 0 can empty while island 1 is still used: each island is handled on its own.
- A scene plays only on the **shown** floor, on a live patch, without reduced motion. On another floor, on a load or a reconnect, the kept state follows the data at once (section 5).

### Arrival

- Two movers in overalls come out of the lift, each carrying one table of the island (two desks), walk to a free stand cell beside the table's place (the table's own cells are blocked), set it down (`in` then `set`), and go back into the lift. About 3 to 4 s.
- The sessions that need a seat of that island are held in the lift (section 5) until their table is `set`, then come out and walk to their seat.

### Departure

When an island empties, its tables stay `set` until the movers come for them. They come out of the lift, pick up the tables (`out`), and carry them into the lift; the tables are `absent` when the movers are inside.

### Edge cases

- A session that needs the island during a departure: the tables being carried go back to `set` (the movers put them down and leave), and the session comes out of the lift when they are.
- A floor change during a scene: the scene ends at once, the island is in the state of the data.
- Movers are not sessions: no hit box, no idle place, no meeting. They walk with `route` of the floor, between the lift and the stand cells. They may overlap idle walkers and meeting participants in the corridors: accepted, as for the avatars today.
- Movers and their tables are drawn as items of the depth sort, like the avatars.

### Reduced motion

No scene and no hold: the kept state follows the data at once.

## 8. Tests

- **Facade**: window state from the session at each seat (table of section 3); the fixed seat-to-window mapping for a repo floor and the hall; the number of facade floors drawn for a given shown floor and page height, including a page with no space under the room; the street drawn only when low enough; the hall door and sign on the hall facade, not when the hall is shown; the cornice sign cut with an ellipsis; a sleeping floor darker; nothing below the hall.
- **Font**: the glyphs of `web/font.ts` render, lowercase as capitals, other characters skipped.
- **Sky**: the city offset grows with the shown floor; near moves more than far; the offset moves over the slide and jumps without one.
- **Street**: the same time gives the same passers-by and cars; more people by day than at night with `?time=`; umbrellas only in rain or storm; nothing moves with reduced motion; the layer does not tick when the street is off the page.
- **Construction**: a new repo from a meta patch or from a session patch triggers it; a renumber does not; a load, a reconnect and patches buffered during a load do not; the crane on the slab during `BUILD_MS` only; a session of the shown new floor is held in the lift until the end; a floor change ends the hold; no hold with reduced motion.
- **Movers**: arrival on the shown floor, the session held until its table is set; departure keeps the tables until carried away; a departure turned back by an arrival; each island on its own (island 0 empties while island 1 stays); nothing on a load, a reconnect or a floor that is not shown; a floor change ends the scene; movers have no hit box.
- **Drawing**: compared pictures (they differ, or are equal), as in 0.8.0; bounds measured before being written down.

## 9. Version and live check

Ships as **0.9.0**. Live check on a throwaway daemon (never the user's, never port 7477):

1. The facade and its windows from the hall, floor 1, floor 3 and floor 7 of a building with enough floors: lit, blue and dark windows match the sessions; a sleeping floor is darker; the hall door and sign from floor 1.
2. The street with passers-by and cars from floor 1, day and night (`?time=`).
3. A floor born live while shown: the crane on the slab, the construction scene, then the session leaves the lift.
4. An island arriving then leaving live on the shown floor: movers both ways.
5. A reload replays nothing: no construction, no movers, no passers-by popping in.
