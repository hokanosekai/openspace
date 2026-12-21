# openspace: idle life

Second of the three projects that rethink how the office fills up (the first, the dynamic building, shipped in 0.7.0; the third is the building seen from outside). Today an idle session only takes a coffee break after ten minutes; the rest of the time it sits still. This project gives idle and stale sessions a life of their own while keeping the office readable: the further an avatar is from its desk, the longer its session has been idle.

The daemon does not change. Everything here is page logic, split in two:

- a **plan**, pure functions of the session id, its idle duration and the wall clock, so a reload gives the same choices;
- an **execution** in the scene, which walks avatars to their activity with the existing machinery (paths, lift, seats, instant placement on load).

## 1. Who gets a plan

- Only **idle** sessions. A session that works, waits on a permission, asks the user (AskUserQuestion, ExitPlanMode) or is in a meeting has no idle activity; a meeting always wins over an idle activity.
- A **stale** session naps and does nothing else (section 4).
- A session keeps its desk whatever it does.

## 2. The plan (`web/idle.ts`, pure)

### Slots and levels

Wall-clock time is cut into **slots of 90 s**. For each idle session and each slot, a seed made of the session id and the slot number picks the kind of activity, among the activities of the level its idle duration has reached:

| Idle for | Level | Activities | Stays at the desk |
|---|---|---|---|
| under 2 min | none | none | 100 % |
| 2 to 10 min | near | stretch (at the desk), coffee machine, window | about 60 % |
| 10 to 30 min | floor | the above, plus sofa (magazine, phone or book), water a plant, chat | about 35 % |
| over 30 min | building | the above, plus ping-pong or table football in the hall, visit | about 25 % |

The weights inside a level are constants in `web/idle.ts`. This plan replaces today's coffee-break rule (`COFFEE_MS`, `onBreak`).

### Pairs

Recomputed for every slot by a fixed rule:

- **Chat**: on one floor, the sessions that drew "chat" are sorted by id and paired two by two.
- **Games**: over the whole building, the sessions that drew a game are sorted by id and paired two by two, one pair per table (ping-pong, table football): at most two pairs.
- A session left without a partner does a solo activity of its level instead. Nobody stands alone at an empty game table.

### Places

Capacities:

| Place | Capacity |
|---|---|
| Sofa | 3 per lounge |
| Coffee machine | 2 |
| Window | 2 per floor |
| Plant | 1 per plant |
| Hall coffee bar | 2 |

Places are given in id order. A session whose place is taken falls back to another activity of its level, else stays at its desk. Same inputs, same result.

### Activity details

- **Sofa**: one of three variants, drawn from the seed: magazine, phone or book. **Book**: the avatar first walks to the bookshelf, takes a book, then sits and reads.
- **Visit**: the destination is drawn among the hall coffee bar and the lounge of another existing floor.

### Interface

The plan module exposes one function that takes the idle sessions (id, floor, idle duration) and the wall clock, and returns for each session its activity for the current slot: kind, variant, place, partner if any, and destination floor.

## 3. Execution in the scene (`web/scene.ts`)

- **Going**: at each new slot the avatar walks to its activity, through the lift for the hall or a visit. When its next slot says "desk", it walks back at normal speed.
- **Running back**: as soon as its session works again, waits on a permission or asks the user, the avatar walks back at about twice the normal speed, through the lift if it was on another floor. A napping avatar first gives a small start. It shows a "…" bubble until it sits; the work is drawn as starting once it is seated.
- **Empty desk**: while its avatar is on another floor, the desk shows its chair pushed back and turned, its screen in standby, and a label saying where the avatar is ("hall", "floor 3"). The label goes when it comes back. The name badge stays on hover.
- **Load and reconnect**: every avatar appears directly at its activity of the current slot, with no walk replayed, as for meetings. An avatar between two floors is shown on the floor where its activity is.
- **Games**: the two players walk on their own; the game starts once both are there. The first one waits at its end of the table, racket or hands ready.
- **Book**: when the reader stands up, it puts the book back on the shelf if the bookshelf is on its way, else the book vanishes once it sits at its desk.
- **Sofa talk**: when two or more awake sessions sit on the same sofa, they now and then exchange talk bubbles in turn. A napping session on the sofa keeps its "zzz" and is left out.

## 4. Nap

- This replaces the 0.7.0 rule "a stale session stays at its desk": it still keeps its desk, but its avatar may nap on the sofa.
- A stale session naps. Its seed decides once and for all whether it naps at its desk (head on its arms) or on the sofa (lying down). If the sofa is full, it naps at its desk.
- On waking (its session leaves the stale state), it gives a small start, then goes back to its desk, running if its session works.

## 5. Drawing (`web/anim.ts`, `web/sprites.ts`)

### New poses

Seated on the sofa:

- with a magazine;
- with a phone;
- with a book whose page turns now and then.

Standing:

- stretching, arms up then a yawn;
- at the window, seen from the back;
- holding a watering can over a plant, with a few drops;
- talking, face to face;
- playing ping-pong (racket, ball going back and forth);
- playing table football (hands on the rods, the ball moving).

Napping:

- at the desk, head on its arms;
- on the sofa, lying down.

Running: the walk, faster and leaning forward.

### Props and decor

- a book in the reader's hands;
- the empty desk: chair pushed back and turned, screen in standby;
- the "hall" or "floor N" label, in the pixel style of the small building's floor label;
- plants that grow through the day: three sizes from the time of day, recomputed from the clock, never stored.

### Bubbles

- Talking (chat or sofa talk): "…" bubbles taken in turn, now and then a small symbol (a bulb, a heart, an exclamation mark).
- A napping avatar: "zzz".
- An avatar running back: "…".

## 6. Tests

- **Plan**:
  - nothing under 2 min, and levels widen with the idle duration;
  - same inputs give the same result;
  - pairs follow the fixed rule (sorted by id, two by two, two game tables at most);
  - a solo fallback without a partner;
  - capacities and the fallback when a place is taken;
  - the nap place is fixed by the seed, and a full sofa means the desk;
  - the visit destination is among existing floors.
- **Scene**:
  - the walk to an activity and back;
  - running back on a prompt, from the same floor and from another floor;
  - a meeting wins over an activity;
  - the empty desk and its label;
  - a game starts only when both players are there;
  - instant placement at the current activity on load;
  - the book put back or vanishing;
  - sofa talk between awake sitters only.
- **Drawing**: each new pose and prop checked by pixels, following the existing pose and sprite specs.
- Existing tests of the coffee break (`onBreak`, `COFFEE_MS`) are rewritten to the new plan.

## 7. Version and success

0.8.0. Success, checked live:

1. A session idle for less than 2 minutes does not move. After about ten minutes, it is seen at the coffee machine, on the sofa or at the window.
2. Two idle sessions of one floor end up chatting. Two sessions idle for a long time, on different floors, meet at the hall ping-pong table.
3. A prompt sent to a session away from its desk makes it run back.
4. A stale session naps at its desk or on the sofa, always at the same place.
5. Reloading the page gives the same scene, with no walk replayed.
