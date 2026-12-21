# openspace: idle life

Second of the three projects that rethink how the office fills up (the first, the dynamic building, shipped in 0.7.0; the third is the building seen from outside). Today an idle session only takes a coffee break after ten minutes; the rest of the time it sits still. This project gives idle and stale sessions a life of their own while keeping the office readable: the further an avatar is from its desk, the longer its session has been idle.

Two parts:

- a **plan**, a pure function of the idle sessions, the floors and the wall clock, frozen per time slot, so a reload gives the same choices;
- an **execution** in the scene, which walks avatars to their activity with the existing machinery (paths, lift, places, instant placement on load).

The only daemon change is the asleep rule (section 6).

## 1. Who gets a plan

- Only **idle** sessions that have an avatar (a seat). Sessions in the corridor (seat null) have no avatar and are left out of the plan.
- A session that works, waits on a permission, asks the user (AskUserQuestion, ExitPlanMode) or is in a meeting has no idle activity. A meeting always wins over an idle activity.
- A **stale** session naps and does nothing else (section 5).
- A session keeps its desk whatever its avatar does.

## 2. The plan (`web/idle.ts`, pure)

### Slots and freezing

- Wall-clock time is cut into **slots of 90 s**.
- The plan of slot S is computed once per slot, from the sessions that are idle, have a seat, and have `idleSince <= start(S)`. Its level is taken from `start(S) - idleSince`.
- A session that becomes idle during a slot waits for the next slot. A session that stops being idle during a slot is not replanned: it leaves, and the others keep their plan (section 3, partners).
- The slot length and the level thresholds are parameters with these defaults, so a debug setting can shrink them (as the coffee break's scale does today).
- The plan is memoized by slot number and the frozen input; the scene does not recompute it per frame.

### Levels and draw

For each planned session, a seed made of the session id and the slot number draws one outcome among the outcomes of its level. "Desk" is one of the outcomes. Each level adds activities to the previous one; the weights are constants in `web/idle.ts`, chosen so that the desk share is about the one in the table.

| Idle for | Level | Activities | Desk share |
|---|---|---|---|
| under 2 min | none | none | 100 % |
| 2 to 10 min | near | stretch (at the desk), coffee machine, window | about 60 % |
| 10 to 30 min | floor | the above, plus sofa (magazine, phone or book), water a plant, chat, arcade (in the hall) | about 35 % |
| over 30 min | building | the above, plus game (ping-pong or table football, in the hall), visit | about 25 % |

This plan replaces today's coffee-break rule (`COFFEE_MS`, `onBreak`). Stretching reuses the existing stretch frame of the idle animation instead of adding a second one.

### Pairs

Formed for every slot by a fixed rule:

- **Chat**: on one floor, the sessions that drew "chat" are sorted by id and paired two by two. The odd one out (highest id) falls back.
- **Game**: over the whole building, the sessions that drew "game" are sorted by id and paired two by two. The first pair gets the ping-pong table, the second the table football. Players beyond two pairs, and the odd one out, fall back.
- A session that falls back draws again among the solo activities of its level, with the same seed shifted, and may end at its desk.

### Places

Every activity happens at a place. A place is a set of walkable cells next to the piece of furniture, with a facing, defined per floor kind in `web/spots.ts` (repo floor, hall). The plan assigns places itself, in this order: the floor's own sessions before visitors, then by id. A session whose place is full falls back as above. The scene uses the place the plan gave and does not pick another one.

| Place | Where | Capacity |
|---|---|---|
| Coffee machine | 2 of the coffee spots on the back wall | 2 |
| Window | cells in front of the windows, separate from the web work spots | 2 per floor |
| Sofa | sitting places in front of the lounge sofa (every floor, hall included) | 3, a lying nap takes 2 |
| Plant | one cell in front of each lounge plant (the other decor plants are not watered) | 1 per plant |
| Chat | two facing cells in the lounge, per pair | 2 pairs per floor |
| Bookshelf | the existing read spots, to fetch a book | 3 |
| Hall coffee bar | cells in front of the bar | 2 |
| Ping-pong | one cell at each end of the table, hall only: the two players face each other along its length | 1 pair |
| Table football | one cell on each long side, at the handles, hall only: the two players face each other across the table | 1 pair |
| Arcade cabinet | the cell in front of the cabinet (its screen side), hall only, back to the viewer | 1 |

Working sessions keep their own spots (read, web, plan, coffee): an idle activity never takes a spot a working session uses at that time, and gives it up if a working session needs it.

### Activity details

- **Arcade**: solo, one player in front of the one cabinet of the hall, hands moving on the controls while the screen flickers. Drawn from the floor level up, 6 % in the floor and building tables (taken from the sofa, coffee machine and window at the floor level, from the sofa, coffee machine and visit at the building level, so every table still sums to 100 and the desk share stays). The cabinet is in the hall only, so a session of a repo floor rides the lift to play, as for the bar. When the cabinet is taken, the session redraws among the solo activities like any solo place.
- **Sofa**: one of three variants, drawn from the seed: magazine, phone or book.
- **Book**: the avatar first walks to a bookshelf place, takes a book, then sits on the sofa and reads.
- **Visit**: the destination is drawn among the floors that exist at the start of the slot, other than the session's own: the hall coffee bar, or the lounge sofa of another repo floor. A hall session (no repo) visits the lounge of a repo floor, or stays home if there is none.

### Interface

`planSlot(input)` takes the slot number, the frozen idle sessions (id, floor, seat, idle duration), the list of floors, and the stale sessions (for the sofa), and returns for each session its outcome for the slot: kind, variant, floor, place and partner if any.

## 3. Execution in the scene (`web/scene.ts`)

### Where an avatar is

- An actor gains an `away` target: the floor and place of its activity when that floor is not its session's floor.
- The floor an actor wants is: the hall for a meeting held there, else its `away` floor, else its session's floor. The lift rides, floor reconciliation, arrivals and renumbering all read this one rule.
- A floor renumber moves the `away` floor through the same remap as the session floors.
- The visited floor dissolves during a visit: the activity is dropped and the avatar goes back to its desk.
- The home floor is renumbered during a visit: the avatar comes back to the new number. Its home floor dissolves (its repo is gone): it leaves as today.

### Moving

- **Going**: at each new slot the avatar walks to its activity, riding the lift for the hall or a visit. When its outcome for the slot is "desk", it walks back at normal speed.
- **Running back**: as soon as its session works again, waits on a permission or asks the user, the avatar walks back at about twice the normal speed (a run flag on the actor, cleared on arrival), riding the lift if it is on another floor. A napping avatar first gives a small start. It shows a "…" bubble until it sits; working poses apply only once it is seated at its desk.

### Partners

- A partner who leaves (its session works again, goes stale, or the session is gone) frees its place. The one left continues alone until the end of the slot: a chatter stands and looks around, a player waits at its end of the table.
- The two players walk on their own; the game starts once both are at the table. The first one waits at its end, racket or hands ready. If the partner never arrives before the end of the slot, there is no game.

### The book

When the reader's slot ends and it walks back, it first puts the book on the shelf, then goes to its desk. When it runs back, the book vanishes at once.

### Sofa talk

When two or more awake sessions sit on the same sofa, they exchange talk bubbles in turn. The timing is a function of the wall clock and the ids, so a reload shows the same bubbles. A napping session keeps its "zzz" and is left out.

### Empty desk

- While its avatar is on another floor, the desk shows its chair pushed back and turned, its screen in standby, and a label saying where the avatar is ("hall", "floor 3"). The label goes when it comes back.
- A visitor on a foreign floor is drawn like any avatar; its name badge on hover tells its own floor.

### Load and reconnect

Every avatar is placed directly at its current outcome, on the right floor, with no walk replayed, whatever the place: an activity, a nap, a running-back target, a book being read (shown seated, reading), a game (shown playing if both players are planned there). This extends today's instant placement of meetings to every place.

## 4. Meetings

A meeting frees the session's idle place at once. Its partner continues alone as above. Rooms are still only taken by meetings.

## 5. Nap

- A stale session naps. Its seed decides whether it naps at its desk (head on its arms) or on the sofa (lying down). The choice is made when the session goes stale and kept for the whole stale period. If the sofa is full at that moment, it naps at its desk for the whole period.
- This replaces the 0.7.0 rule "a stale session stays at its desk": it keeps its desk, but its avatar may nap on the sofa.
- A session that goes stale while its avatar is away first walks back to its own floor, then naps.
- On waking (its session leaves the stale state), it gives a small start, then goes back to its desk, running if its session works.

## 6. Asleep floors (daemon)

- A repo floor is asleep when **every** session on it is stale. Idle sessions keep the floor lit, and their avatars live their activities in the light.
- This replaces the 0.7.0 rule (asleep after 5 minutes of all idle or stale). `ASLEEP_MS` and the special case of a session that went stale while busy go.
- Visitors do not count: a visitor never wakes a floor, and an asleep floor's own sessions are the ones napping.
- The hall never sleeps (unchanged). `FloorInfo.asleep` keeps its meaning and its place in the wire.

## 7. Drawing (`web/anim.ts`, `web/sprites.ts`)

### New poses

Seated on the sofa:

- with a magazine;
- with a phone;
- with a book whose page turns now and then.

Standing:

- at the window, seen from the back;
- holding a watering can over a plant, with a few drops;
- talking, face to face;
- playing ping-pong (racket, ball going back and forth);
- playing table football (hands on the rods, the ball moving).

Napping:

- at the desk, head on its arms;
- on the sofa, lying down.

Running: the walk, faster and leaning forward.

The pose order is reworked so that a stale session gets its nap pose instead of standing still.

### Props

- a book in the reader's hands;
- the empty desk: chair pushed back and turned, screen in standby (the painter gets the ids of the away owners);
- the "hall" or "floor N" label, in the pixel style of the small building's floor label.

### Bubbles

- Talking (chat or sofa talk): "…" bubbles taken in turn, now and then a small symbol (a bulb, a heart, an exclamation mark), timed by the clock.
- A napping avatar: "zzz".
- An avatar running back: "…".

## 8. Tests

- **Plan**:
  - nothing under 2 min, and levels widen with the idle duration;
  - same input gives the same result; the input is frozen at the slot start (a session idle since after the start is not planned);
  - pairs follow the fixed rule (sorted by id, two by two, ping-pong then football, the odd one out falls back);
  - places: capacities, own sessions before visitors, fallback when full, never a spot a working session uses;
  - the visit destination is among existing floors other than the own one; a hall session visits a repo floor;
  - seat-null sessions are left out;
  - the slot length and thresholds can be shrunk.
- **Scene**:
  - the walk to an activity and back;
  - running back on a prompt, from the same floor and from another floor;
  - a meeting wins over an activity and frees its place;
  - a partner who leaves: the other continues alone;
  - a game starts only when both players are there;
  - the empty desk and its label;
  - renumber during a visit, dissolution of the visited floor;
  - instant placement at the current outcome on load, for every kind of place;
  - the book put back on walking, gone on running;
  - sofa talk between awake sitters only;
  - nap place kept for the whole stale period; going stale while away walks home first.
- **Daemon**: a floor is asleep only when all its sessions are stale; an idle session keeps it lit; the hall never sleeps.
- **Drawing**: each new pose and prop checked by pixels, following the existing pose and sprite specs.
- Existing tests of the coffee break (`onBreak`, `COFFEE_MS`) and of the 0.7.0 asleep rule are rewritten to the new rules.

## 9. Version and success

0.8.0. Success, checked live:

1. A session idle for less than 2 minutes does not move. After a few minutes, it is seen stretching, at the coffee machine or at the window; later on the sofa, at a plant or chatting.
2. Two idle sessions of one floor end up chatting. Two sessions idle for a long time, on different floors, meet at the hall ping-pong table.
3. A prompt sent to a session away from its desk makes it run back.
4. A stale session naps at its desk or on the sofa, at the same place for its whole nap; its floor goes dark only when all its sessions nap.
5. Reloading the page gives the same scene, with no walk replayed.
