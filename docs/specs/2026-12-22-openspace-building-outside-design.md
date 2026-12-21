# openspace: the building seen from outside

Third of the three projects that rethink how the office fills up (the dynamic building shipped in 0.7.0, the idle life in 0.8.0). Today the floor you look at floats over a flat pixel city, and nothing tells you it sits in a building. This project draws the building around it:

- the **facade** of the floors below the shown one, with a window per desk that tells what its session does;
- a **backdrop** that moves with the height: the higher the floor, the lower the city and the more sky;
- the **street** at the foot of the building, with passers-by and cars, seen from the low floors;
- a **construction** scene when a floor is born, and **movers** who bring or take away the desks of an island.

The room keeps its size and its place on the screen. Everything is on the page: the daemon does not change and no wire field is added.

## 1. Layers and framing

The page stacks these layers, back to front:

1. **Sky and city** (`web/sky.ts`, the existing layer). Its city moves down with the shown floor (section 2).
2. **Facade and street** (new pure module `web/facade.ts`, its own canvas). It hangs under the room inside the same wrapper, so it slides with the room on a floor change, and it reaches the bottom of the page.
3. **Street life** (new module `web/street.ts`, a small canvas at street level): passers-by and cars.
4. **Room** (`web/main.ts`, `web/sprites.ts`): unchanged size and position.
5. Rain, as today.

The camera does not move with the floor. Under the room, the facade goes down as far as the page allows. With today's room size that is about one floor under the front corner of the room and three or four floors at the sides, along the two diagonal edges. The street shows only when the shown floor is low enough (the hall, floor 1, floor 2 on a tall page). From higher floors the facade leaves the page at the bottom.

## 2. Sky and city

- The two city layers of `web/sky.ts` move down by an offset that grows with the shown floor. The near layer moves more than the far one (parallax).
- From about floor 6 only a strip of horizon is left at the bottom, under a lot of sky. The exact offsets are constants chosen in the plan.
- The sky stays drawn only on a light change, a resize or a floor change, never per frame.

## 3. The facade (`web/facade.ts`, pure)

### Geometry

- A facade floor is as high as a real floor: the room's wall plus its slab. Its two faces follow the two front edges of the room's slab.
- The floors under the shown one are drawn from the nearest down to the hall, then the ground floor of the street (section 4). Floors that would start below the page are not drawn.

### Windows

- One window per desk: 12 for a repo floor (six per face), 8 for the hall. Window i shows seat i of that floor.
- The state of a window comes from the session sitting at that seat:

| Session at the seat | Window |
|---|---|
| working, waiting on a permission, asking | lit, with the dark shadow of a figure |
| idle | blue (a screen saver) |
| stale | dark |
| nobody, or an island the floor does not have | dark |

- There is no attention signal on the facade: the mini building on the right already shows it.
- A floor that sleeps (every session stale, the 0.8.0 rule) has a darker facade, as its slab in the mini building is darker.
- The window colours follow the day cycle like the room's tint. At night a lit window is the brightest thing on the facade.

### Signs

- Each repo floor has a small sign on its cornice with its repo name in pixel letters, cut with an ellipsis when it does not fit.
- The hall has no cornice sign. Its sign is over the street door (section 4).

### When it is redrawn

On a floor change, a light change, a resize, or when a window changes state (a session of a floor below changes status, arrives or leaves). Never per frame.

## 4. The street

### Fixed part (in the facade layer)

- The pavement, the kerb, the road with its markings.
- Street lamps, lit at night with the same day cycle as the rest.
- Across the road, the bottom of the opposite buildings, in the colour of the city.
- The entrance of the hall: a glass door and an "openspace" sign in pixel letters above it.

### Life (`web/street.ts`)

- **Passers-by**: small generic figures, smaller than the avatars, with their own looks. They are never sessions. They walk along the pavement both ways at slightly different speeds. When the weather is rain or storm they carry an umbrella.
- **Cars**: a few simple models in varied colours, crossing the road. Headlights on at night.
- **Density** follows the hour: about a passer-by every few seconds by day, almost nobody in the middle of the night. Cars are rarer than passers-by.
- **Determinism**: who passes and when is drawn from a seed on the wall clock, not from a live random source. Two tabs show the same street, and the tests are reproducible.
- **Load**: nothing pops in. The passers-by already on their way are drawn where they are.
- **Cost**: the layer ticks only while the street is on the page, and stops otherwise. With reduced motion it stays still and empty.
- Out of scope: passers-by entering the building, any link with the sessions.

## 5. Construction of a new floor

### When

- A floor is **born** when a live patch shows a floor whose repo was not in the floors of the previous patch.
- A repo that only changes number (a lower floor dissolved) is not a new floor.
- A page load and a reconnect never show a construction: the floor is drawn as it is.
- The page decides this by comparing two patches. The daemon does not change.

### How long

About 4 s from the birth (`BUILD_MS`, chosen in the plan).

### In the mini building

During those 4 s the new slab carries a small pixel crane, whatever floor is shown.

### On the floor itself

If the new floor is shown during those 4 s (for example the user clicks its slab), the scene plays from where it is:

1. a bare slab with a scaffold and two workers in hard hats;
2. the walls rise from the floor;
3. the furniture lands: the first island, the lounge, the bookshelf;
4. the scaffold and the workers go.

The session that made the floor waits in the lift during the construction, then comes out as today. When the floor is not shown, nothing changes for that session.

### On the facade

If the new floor is under the shown one and visible on its facade, it carries a scaffold during the construction and its windows stay dark.

### Reduced motion

No scene. The crane stays still during the 4 s.

## 6. Movers

### When

- On the **shown** floor, a live patch makes an island appear (a floor goes over 4 or 8 sessions) or leaves an island empty.
- On another floor, on a page load or a reconnect, the island appears or goes at once, with no scene.
- This replaces the fade of the islands (`web/fade.ts` keys of islands). The second meeting room keeps its fade.

### Arrival

- Two movers in overalls come out of the lift, each carrying a table of two desks, set it down at its place, then go back into the lift. About 3 to 4 s.
- The session that needs a seat of that island comes out behind them and sits once its desk is set down.

### Departure

When an island empties, the movers come, pick up its tables and carry them into the lift.

### Edge cases

- A session that arrives during a departure: the movers put the table back down.
- A floor change during a scene: the scene ends at once and the island is in its final state.
- Movers are not sessions: no hit box, no idle place, no meeting. They walk on the same paths as the avatars (`route` of the floor).

### Reduced motion

No scene: the island is at its state at once.

## 7. Tests

- **Facade**: window state from the session at each seat (table of section 3); the number of facade floors drawn for a given shown floor and page height; the street drawn only when low enough; the cornice sign cut with an ellipsis; a sleeping floor darker; no facade floor below the hall.
- **Sky**: the city offset grows with the shown floor; near moves more than far.
- **Street**: the same time gives the same passers-by and cars; more people by day than at night; umbrellas only in rain or storm; nothing moves with reduced motion; the layer does not tick when the street is off the page.
- **Construction**: a new repo triggers it; a renumber does not; a load or reconnect does not; the crane on the slab during `BUILD_MS` only; the session waits in the lift while the shown floor is under construction; the facade scaffold on a floor below.
- **Movers**: arrival on the shown floor, the session sits after its desk is set down; departure; a departure cancelled by an arrival; nothing on a load, a reconnect or a floor that is not shown; a floor change ends the scene; movers have no hit box.
- **Drawing**: compared pictures (they differ, or are equal), as in 0.8.0; bounds measured before being written down.

## 8. Version and live check

Ships as **0.9.0**. Live check on a throwaway daemon (never the user's, never port 7477):

1. The facade and its windows from the hall, floor 1, floor 3 and floor 7 of a building with enough floors: lit, blue and dark windows match the sessions; a sleeping floor is darker.
2. The street with passers-by and cars from floor 1, day and night (`?time=`).
3. A floor born live while shown: the crane on the slab, the construction scene, then the session leaves the lift.
4. An island arriving then leaving live on the shown floor: movers both ways.
5. A reload replays nothing: no construction, no movers, no passers-by popping in.
