# openspace building outside Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the building from outside. Under the floor you look at, the floors below it show their facade (one window per seat, lit, blue or dark from the session that sits there, the repo name on a sign, the street door and the OPENSPACE sign on the hall), the street lies at the foot of it with passers-by and cars that follow the real clock, and the city behind sinks as you go up. A floor born while the page is open is built in front of you (a crane on its slab in the mini building, a scaffold, workers, rising walls, furniture that lands), and when an island of desks fills or empties on the shown floor, two movers carry its tables in or out. Ships as 0.9.0.

**Architecture:** The daemon and the wire do not change. Everything is on the page. `web/font.ts` is a 3 by 5 pixel font. `web/facade.ts` is a pure module: windows from the sessions, signs, the fixed street, drawn in the room's own pixels into a new canvas `#facade` that sits under the room inside `#room-wrap`. `web/street.ts` is the pure life of the street (a function of the real time) drawn into `#street`, between the facade and the room. `web/sky.ts` moves its city down with the shown floor. `Painter` gets a draw offset (`ox`, `oy`). `web/births.ts` tells which repos are new on a live patch, `web/construction.ts` draws a floor being built. `Scene` gains holds (an avatar waits in the lift), kept tables (the state of each table of each island) and movers; `drawFrame` draws the desks, the rug and the shadow mask from the kept tables and the islands lose their fade.

**Tech Stack:** Bun, TypeScript, canvas 2D (software `Painter` into an RGBA buffer), bun:test (daemon, shared, web, adapters), Claude Code mod tests (`claude plugin test`).

**Spec:** `docs/specs/2026-12-22-openspace-building-outside-design.md`.

---

## Conventions

- Every path and command is relative to the repository root. Run commands from there.
- Commits: Conventional Commits, no ticket id, no trailer of any kind (no `Co-Authored-By`, no `Claude-Session`). Never push.
- Prefix `rtk` on `bun test`, `bunx tsc`, `git`, `grep`. Avoid shell variables and `$(...)` in commands typed one by one. Single spec files need a leading `./` (`rtk bun test ./web/font.spec.ts`), a bare `web/font.spec.ts` is read as a filter.
- The machine overheats: run one gate at a time, never in a loop, and wait about a minute between two gates. Inside a task run the spec files the task names, then the suite once. Do not pass `--parallel`.
- Under load the pixel specs (`web/sprites.spec.ts`, `web/facade.spec.ts`, 5 s default timeout per test) can time out although nothing is wrong: rerun that file alone with `rtk bun test ./web/sprites.spec.ts --timeout 60000` before suspecting the code.
- The repository is public: no personal names, home paths, emails or machine names in code, tests, docs or commit messages. Fake paths only.
- Prose rule: no em-dash anywhere (comma, colon, parentheses instead).
- Edit instructions below come in two forms, both exact. `Create` writes a whole file. `Replace in ... with:` shows the text to find (it occurs exactly once in the file at that point, after the earlier edits of the same task) and its replacement. Text that is not shown is not to be touched.
- Pixel assertions: where a test compares a colour, a count or a bound, it was measured on the code of this plan, and the task says so. Most pixel tests compare two pictures (they differ, or they are equal). If a bound fails, measure the real value with a throwaway script before changing the bound.
- Pictures: every drawing of this plan was rendered with the software `Painter` (or in a real headless Chrome) and looked at before its code was written down. Task 12 does the same on the finished build.

## Gates

```bash
rtk bun test daemon shared web adapters
rtk bunx tsc --noEmit -p .
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
claude plugin test .
claude plugin validate .
```

`dist-ci/` is git-ignored. Baseline before this plan (0.8.0 plus the spec commits): `rtk bun test daemon shared web adapters` passes with 836 tests, `claude plugin test .` passes with 94, `tsc` is clean, `validate` passes. This plan adds no plugin test.

## Verified facts the tasks rely on

- `rtk bunx tsc --noEmit -p .` type-checks `hooks/`, `tests/` and what they import (`shared/`). It does **not** include `daemon/`, `web/` or `adapters/`. This plan touches only `web/`, `adapters/`, manifests and the README, so `tsc` is a no-op check here: the Bun specs and the page build (Gate 3, the only check that loads `web/main.ts`) are the net.
- The projection is `toScreen` of `web/iso.ts`: `x = ORIGIN.x + (gx - gy) * 12`, `y = ORIGIN.y + (gx + gy) * 6 - z`, with `ORIGIN = (212, 60)`. The room is `RW = 16` by `RD = 17` cells, its walls `WALL = 46` px high, its slab 6 px thick, the canvas 412 by 272.
- The page ticks every 100 ms (`setInterval` in `web/main.ts`): `scene.tick(sessions, Date.now(), now)` with `now = performance.now()` (the monotonic clock of every hold and mover), then `scene.step`. `sync(sessions, instant)` runs on every patch, and an instant sync (page load or reconnect) never animates.
- `fitScale` picks an integer scale and centres the room, so the space under the room depends on the window. `#room-wrap` has no `overflow` set and only `body` clips, so a canvas inside it can reach under the room.
- Repo floors are numbered by birth order by the daemon (`daemon/floors.ts`, `repoKey = repo || cwdName`), so a new floor is always the top one. Seats are the lowest free seat: island `k` is seats `4k` to `4k + 3`, and a table is one desk row, two desks: `[4k + 2t, 4k + 2t + 1]`. The hall has islands 0 and 1 only (`islandOnFloor`).
- `lit()` in `web/sprites.ts` divides by the light multiplier (it pre-compensates for the tint applied later); the facade and the street are not tinted afterwards, so they multiply (`mulHex` in `web/facade.ts`).
- The page parameter `?time=HH:MM` fixes the hour of the sky, the tint and, from this plan, the density of the street. The daemon never sees it.
- The `Fades` of `web/fade.ts` stay for the second meeting room. Their keys use the floor number.
- Headless Chrome can be driven over the DevTools protocol from a Bun script (`--remote-debugging-port`, a `WebSocket` client): set the pairing cookie by loading `/pair?t=<token>`, navigate, take `Page.captureScreenshot`, evaluate an expression.
- Measured on the finished facade: the top edge of the facade of the floor just under the shown one lies within one pixel of the lowest pixel of the room's slab, in every column (histogram of `top - lowest` over the columns: -1: 101, 0: 197, 1: 96), never a gap.

## Where the spec leaves a choice, and what this plan chose

The spec names the behaviour and leaves the numbers. Everything below is a choice of this plan, with its reason. A value marked "guess" was not measured against a reference: change it if it reads badly on screen, and keep the test that holds its shape.

- **City drop** (`web/sky.ts`): 7 px per floor for the far layer, 9 for the near one, capped at 6 floors (`DROP_FLOORS`). Past floor 6 only a strip of horizon is left, as the spec asks. The move over a slide is `1 - (1 - t)^2` over `SLIDE_MS`.
- **Facade geometry** (`web/facade.ts`): a facade floor is `FLOOR_H = WALL + SLAB = 52` px. The layer is drawn at the room's own scale, `ox` pixels left of the room (so a point is `at(gx, gy, z)` shifted by `ox`), and reaches `SLIDE_PAD = 40` px under the page. `Painter` gets `ox` and `oy` (whole pixels, 0 by default, callers restore them) so the facade and the street are drawn with the room's own `at()`.
- **Windows**: 1.5 cells wide (1.6 on the hall, which has four a face), from 12 to 34 px above the floor. Lit is pale yellow by day and `#ffd76a` by night, with an upright bust of 8 by 10 px in `#3a2612`. Blue is the screen saver. Dark has a glint. Seat to window is fixed: seats 0 to 5 left face, 6 to 11 right face (hall: 0 to 3 and 4 to 7). A floor that sleeps is multiplied by `ASLEEP_MUL`.
- **Signs**: the cornice board is on the left face, 7 px high, at 37 to 44 px above the floor, letters cut by `fitText` to `RW * 12 - 24` px. The hall door and the yellow OPENSPACE sign are on its left face, centred at 8 cells (guess, they read well in the pictures).
- **The street** is an isometric L under the two faces (`ARM = 3` cells past the ends: with 14 and 7 it looked like a V-shaped ravine, 3 reads as a street corner). From the building out, in cells: pavement 2.4, kerb 0.3, road 3.6, kerb 0.3, far pavement 1.5, 8 px of edge, and low blocks of the opposite buildings (9 to 14 px) with shop windows that light up at night. Lamps stand on the far pavement (at the wall they were hidden by the room layer), three an arm.
- **When the street shows**: `STREET_MIN = 72`, the street is drawn when its highest corner leaves at least 72 px of the page. On a typical page that is the hall and floor 1, on a tall one floor 2 as well (guess).
- **Street life** (`web/street.ts`): slots of the real clock, 3 s for passers-by and 6 s for cars, each slot may start one walker or one car (a seeded draw against a rate that follows the hour, linear between hours). People walk 0.8 to 1.5 cells a second on two lines of the pavement (one a way), cars 3 to 4.5 on two lanes. The rate of a walker is the one of the hour it was born under, so a page that loads finds them where they are.
- **Holds** (`Scene.hold`): `Map<id, mono until>` instead of a field on the actor, with the same meaning as the spec's `holdUntil`. The guard is `HOLD_CAP_MS = 5000`, `BUILD_MS` plus one second. A hold ends at once on `setView`.
- **`BUILD_MS = 4000`**, in this order: 0.7 s of bare slab, walls up from 0.7 to 1.9 s (smoothstep), the three groups of furniture (first island and its rug, the lounge and the plants, the bookshelf) fall one after the other from 2.0 s, 0.45 s apart, each fall 0.35 s from 46 px up, scaffold and workers leave from 3.3 s (the workers walk to the lift). The walls are the finished room cut at the height reached (`clipWalls`), so the rise costs one pass over the pixels. The second meeting room is drawn from the start (guess: spec lists only the island, the lounge and the shelf).
- **Births** (`web/births.ts`): the page keeps the set of repos it knows (`load()` resets it and builds nothing), a live patch adds the repo of a session patch or the repos of a meta patch, and a new one is built until `mono + BUILD_MS`. `Scene.build(floor, end)` is asked every frame by the page, the first ask counts. If the floor is renumbered during the 4 s the entry of the old number stays until its end (at most 5 s): accepted.
- **Kept tables**: the key is `floor:island:table`. A kept state wins over the data. The rug is drawn while a table is `set`. The shadow mask key is one bit per desk.
- **Movers** (`Scene.movers`): one per table, independent. Arrival: out of the lift carrying the table (`in`), to a stand cell in front of the table (`standOf`: `(o.gx + 1.5, o.gy + 3t + 1.6)`), 0.4 s to set it down, back to the lift. Departure: walk empty, 0.4 s to pick it up (`out`), carry it to the lift (`absent`). An arrival while they walk to a table turns them back, while they carry it they return it. A scene is started only on the shown floor, on a live tick (not the first tick after an instant sync), without `still` (reduced motion) and not on a floor being built. A floor change drops every scene.
- **Mover look**: the worker sprite of the construction (hard hat, orange overalls) at twice the size of its 6 by 13 bitmap, the table held behind him at 4 px, drawn as items of the depth sort.
- **The hold at a floor change during a build**: when the user clicks a slab whose floor is being built, the scene plays from where it is and the sessions of that floor are held until the end (spec 6), so an avatar already seated there disappears into the lift for the rest of the 4 s. This is the reading of the spec this plan took.

## Spec coverage

| Spec | Tasks |
|---|---|
| 1. Layers and framing (`#facade`, `#street` inside `#room-wrap`, aria-hidden, no pointer events) | 4, 5 |
| 2. Sky and city (offsets, slide, redraw paths) | 2, 4 |
| 3. The facade (geometry, windows, signs, redraw rule) | 1, 3, 4 |
| 4. The street (fixed part, life, determinism, load, cost, reduced motion) | 3, 5 |
| 5. Holds and kept islands | 6, 7 |
| 6. Construction (births, duration, crane, scene, reduced motion) | 8, 9 |
| 7. Movers (arrival, departure, edge cases, reduced motion) | 10 |
| 8. Tests | each task lists the tests it adds and the old ones it changes |
| 9. Version 0.9.0 and the live check | 11, 12 |

## File structure

**Created**

| File | Responsibility |
|---|---|
| `web/font.ts` | the 3 by 5 pixel font, `fitText`, `drawText` |
| `web/facade.ts` | the pure facade and fixed street, `facadeKey` |
| `web/street.ts` | the pure life of the street, its drawing, `StreetTick` |
| `web/births.ts` | which floors are being built |
| `web/construction.ts` | the steps of a construction, the rising walls, the scaffold, the workers, the movers' drawing |
| their `*.spec.ts` | the tests |
| `web/movers.spec.ts` | the movers |

**Modified**

| File | Change |
|---|---|
| `web/sprites.ts` | `Painter.ox` and `oy`, tables from the scene, the construction and the movers in `drawFrame` |
| `web/sky.ts` | the city drop and `CityDrop` |
| `web/scene.ts` | holds, kept tables, builds, movers, `still` |
| `web/floors.ts`, `web/building.ts` | `Slab.building`, the crane |
| `web/main.ts`, `web/index.html`, `web/style.css` | the two canvases, the births, the construction clip, `still` |
| `web/sprites.spec.ts`, `web/painter.spec.ts`, `web/sky.spec.ts`, `web/scene.spec.ts`, `web/floors.spec.ts`, `web/building.spec.ts` | the new tests, the island fade tests rewritten |
| `adapters/manifests.spec.ts`, the three manifests, `README.md` | 0.9.0 |

---

### Task 1: A pixel font for the signs

**Files:**

- Create: `web/font.spec.ts`
- Create: `web/font.ts`

A 3 by 5 bitmap font: A to Z, 0 to 9 and `- _ .`, plus a 5 wide ellipsis. `glyphOf` folds lowercase to capitals and returns null for any other character, `textWidth` counts one blank column between glyphs, `fitText` cuts a name to a width and ends it with the ellipsis, `drawText` draws it (an optional slope shears the columns, so a sign can follow the edge of a face).

**Tests this task adds or rewrites:**

- A to Z, 0 to 9 and - _ . have a glyph five rows high, three columns wide
- a glyph is drawn where its rows say
- lowercase letters are drawn as capitals
- any other character is skipped
- a text is four columns per letter, less the last gap
- a name that fits is kept, a longer one is cut and ends with an ellipsis
- the ellipsis is drawn as three dots on the last row
- a slope shears the text: the right end sits lower for +1/2, higher for -1/2

**Old tests that change, and why:** None.

- [ ] **Step 1: Write the failing tests**

Create `web/font.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { clean, drawText, fitText, glyphOf, textWidth } from './font'
import { Painter } from './sprites'

const on = (p: Painter, x: number, y: number): boolean => (p.data[(y * p.w + x) * 4 + 3] as number) > 0
const count = (p: Painter): number => {
  let n = 0
  for (let i = 3; i < p.data.length; i += 4) if ((p.data[i] as number) > 0) n++
  return n
}
const draw = (s: string, slope = 0): Painter => {
  const p = new Painter(80, 20)
  drawText(p, s, 2, 2, '#ffffff', slope)
  return p
}

describe('font', () => {
  test('A to Z, 0 to 9 and - _ . have a glyph five rows high, three columns wide', () => {
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.') {
      const g = glyphOf(ch)
      expect(g).not.toBeNull()
      expect(g!.length).toBe(5)
      expect(g!.every((r) => r.length === 3)).toBe(true)
    }
  })
  test('a glyph is drawn where its rows say', () => {
    const p = draw('I')
    expect(count(p)).toBe(9)
    for (const x of [2, 3, 4]) expect([on(p, x, 2), on(p, x, 6)]).toEqual([true, true])
    expect([on(p, 2, 4), on(p, 3, 4), on(p, 4, 4)]).toEqual([false, true, false])
    expect(count(draw('A'))).toBe(10)
  })
  test('lowercase letters are drawn as capitals', () => {
    expect(draw('openspace-1').data).toEqual(draw('OPENSPACE-1').data)
  })
  test('any other character is skipped', () => {
    expect(clean('my repo/v2!')).toBe('MYREPOV2')
    expect(glyphOf('/')).toBeNull()
    expect(draw('a b/c!').data).toEqual(draw('abc').data)
  })
  test('a text is four columns per letter, less the last gap', () => {
    expect(textWidth('')).toBe(0)
    expect(textWidth('A')).toBe(3)
    expect(textWidth('AB')).toBe(7)
    expect(textWidth('a b')).toBe(7)
    const p = new Painter(80, 20)
    expect(drawText(p, 'openspace', 0, 0, '#ffffff')).toBe(35)
  })
  test('a name that fits is kept, a longer one is cut and ends with an ellipsis', () => {
    expect(fitText('api', 20)).toBe('API')
    const cut = fitText('a-very-long-repository-name', 30)
    expect(cut.endsWith('…')).toBe(true)
    expect(textWidth(cut)).toBeLessThanOrEqual(30)
    expect(textWidth(cut)).toBeGreaterThan(20)
    expect(cut.length).toBeLessThan('a-very-long-repository-name'.length)
    expect(fitText('abc', 0)).toBe('')
  })
  test('the ellipsis is drawn as three dots on the last row', () => {
    const p = new Painter(20, 10)
    expect(drawText(p, '…', 0, 0, '#ffffff')).toBe(5)
    expect(count(p)).toBe(3)
    expect([on(p, 0, 4), on(p, 2, 4), on(p, 4, 4)]).toEqual([true, true, true])
  })
  test('a slope shears the text: the right end sits lower for +1/2, higher for -1/2', () => {
    const rows = (p: Painter, x: number): number[] => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((y) => on(p, x, y))
    const flat = rows(draw('AAA'), 12)
    expect(Math.min(...rows(draw('AAA', 0.5), 12))).toBeGreaterThan(Math.min(...flat))
    expect(Math.min(...rows(draw('AAA', -0.5), 12))).toBeLessThan(Math.min(...flat))
  })
})
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/font.spec.ts
```

Expected: FAIL, `0 pass 1 fail 1 error` for `./web/font.spec.ts`. The spec cannot load or its new tests fail, and every failing test is a test this task adds or rewrites; the tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Create `web/font.ts`:

```ts
// A bitmap font of 3 by 5 pixels for the signs of the page: A to Z, 0 to 9 and - _ . Lowercase letters are drawn as capitals, any other character is skipped.
import type { Painter } from './sprites'

export const GLYPH_H = 5
export const ELLIPSIS = '…'

const ROWS: Record<string, string> = {
  A: '.#.|#.#|###|#.#|#.#', B: '##.|#.#|##.|#.#|##.', C: '.##|#..|#..|#..|.##', D: '##.|#.#|#.#|#.#|##.', E: '###|#..|##.|#..|###',
  F: '###|#..|##.|#..|#..', G: '.##|#..|#.#|#.#|.##', H: '#.#|#.#|###|#.#|#.#', I: '###|.#.|.#.|.#.|###', J: '..#|..#|..#|#.#|.#.',
  K: '#.#|#.#|##.|#.#|#.#', L: '#..|#..|#..|#..|###', M: '#.#|###|###|#.#|#.#', N: '###|#.#|#.#|#.#|#.#', O: '.#.|#.#|#.#|#.#|.#.',
  P: '##.|#.#|##.|#..|#..', Q: '.#.|#.#|#.#|##.|.##', R: '##.|#.#|##.|#.#|#.#', S: '.##|#..|.#.|..#|##.', T: '###|.#.|.#.|.#.|.#.',
  U: '#.#|#.#|#.#|#.#|###', V: '#.#|#.#|#.#|#.#|.#.', W: '#.#|#.#|###|###|#.#', X: '#.#|#.#|.#.|#.#|#.#', Y: '#.#|#.#|.#.|.#.|.#.',
  Z: '###|..#|.#.|#..|###',
  0: '###|#.#|#.#|#.#|###', 1: '.#.|##.|.#.|.#.|###', 2: '##.|..#|.#.|#..|###', 3: '##.|..#|.##|..#|##.', 4: '#.#|#.#|###|..#|..#',
  5: '###|#..|##.|..#|##.', 6: '.##|#..|###|#.#|###', 7: '###|..#|.#.|.#.|.#.', 8: '###|#.#|###|#.#|###', 9: '###|#.#|###|..#|##.',
  '-': '...|...|###|...|...', _: '...|...|...|...|###', '.': '...|...|...|...|.#.',
  [ELLIPSIS]: '.....|.....|.....|.....|#.#.#',
}
const GLYPHS = new Map<string, string[]>(Object.entries(ROWS).map(([k, v]) => [k, v.split('|')]))

// The rows of a character, lowercase folded to capitals; null when the font does not have it.
export function glyphOf(ch: string): string[] | null {
  return GLYPHS.get(ch.toUpperCase()) ?? null
}

// Only the characters the font draws, as capitals.
export function clean(s: string): string {
  return Array.from(s).filter((c) => glyphOf(c) !== null).join('').toUpperCase()
}

const glyphW = (ch: string): number => (glyphOf(ch) as string[])[0]!.length

// Columns taken by a text: its glyphs and one blank column between two.
export function textWidth(s: string): number {
  const cs = Array.from(clean(s))
  return cs.reduce((n, c) => n + glyphW(c), 0) + Math.max(0, cs.length - 1)
}

// The name cut to fit `max` columns: a name that is too long ends with the ellipsis.
export function fitText(s: string, max: number): string {
  const t = clean(s)
  if (textWidth(t) <= max) return t
  const cs = Array.from(t)
  while (cs.length > 0 && textWidth(cs.join('') + ELLIPSIS) > max) cs.pop()
  return cs.length === 0 ? '' : cs.join('') + ELLIPSIS
}

// Draws `s` with its top left corner at (x, y) and returns its width. A slope shears the text for a wall that runs up or down (+1/2 for a wall that goes down to the right).
export function drawText(p: Painter, s: string, x: number, y: number, c: string, slope = 0): number {
  let col = 0
  for (const ch of Array.from(clean(s))) {
    const g = glyphOf(ch) as string[]
    for (let i = 0; i < g[0]!.length; i++) {
      const dy = Math.round((col + i) * slope)
      for (let j = 0; j < GLYPH_H; j++) if (g[j]![i] === '#') p.px(x + col + i, y + j + dy, c)
    }
    col += g[0]!.length + 1
  }
  return Math.max(0, col - 1)
}
```

- [ ] **Step 4: Run the tests and see them pass**

```bash
rtk bun test ./web/font.spec.ts
```

Expected: PASS, `8 pass 0 fail`.

Then the suite, once:

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, `844 pass 0 fail`.

- [ ] **Step 5: Commit**

```bash
rtk git add web/font.spec.ts web/font.ts
rtk git commit -m "feat(web): a 3 by 5 pixel font for the signs"
```

---

### Task 2: The city sinks with the shown floor

**Files:**

- Modify: `web/main.ts`
- Modify: `web/sky.spec.ts`
- Modify: `web/sky.ts`

The two layers of the city move down with the shown floor: 7 px a floor for the far one, 9 for the near one, capped at six floors. `CityDrop` eases from the current offset to the new one over `SLIDE_MS` when the floor changes with a slide, and jumps without one. `main.ts` redraws the sky per frame only while it moves; `showFloor`, `setMeta` and `load()` all go through `floorChanged`.

**Tests this task adds or rewrites:**

- no drop is the sky of before
- the city moves down with the shown floor, the near layer more than the far one
- from about floor 6 only a strip of horizon is left, and it stays there
- the lit windows go down with the city
- the far layer and the near layer drop on their own
- it starts on the hall
- a slide moves the city from the old drop to the new one over SLIDE_MS
- the drop only grows on the way up and only shrinks on the way down
- a change of floor without a slide jumps at once
- a new floor in the middle of a slide starts from where the city is

**Old tests that change, and why:** None.

- [ ] **Step 1: Write the failing tests**

Replace in `web/sky.spec.ts`:

```ts
import { drawSky } from './sky'
```

with:

```ts
import { SLIDE_MS } from './floors'
import { cityDrop, CityDrop, drawSky } from './sky'
```

Replace in `web/sky.spec.ts`:

```ts
    expect(p.alpha).toBe(0.5)
  })
})

```

with:

```ts
    expect(p.alpha).toBe(0.5)
  })
})

describe('sky city drop', () => {
  const NONE = { far: 400, near: 400 }
  const city = (drop: { far: number; near: number }, lamps = false): number => {
    const p = new Painter(320, 180)
    drawSky(p, lightAt(lamps ? 3 * 60 : 13 * 60), 'clear', drop)
    const q = new Painter(320, 180)
    drawSky(q, lightAt(lamps ? 3 * 60 : 13 * 60), 'clear', NONE)
    let n = 0
    for (let i = 0; i < p.data.length; i += 4) if (p.data[i] !== q.data[i] || p.data[i + 1] !== q.data[i + 1] || p.data[i + 2] !== q.data[i + 2]) n++
    return n
  }
  test('no drop is the sky of before', () => {
    const a = new Painter(320, 180)
    drawSky(a, lightAt(13 * 60))
    const b = new Painter(320, 180)
    drawSky(b, lightAt(13 * 60), 'clear', { far: 0, near: 0 })
    expect(b.data).toEqual(a.data)
  })
  test('the city moves down with the shown floor, the near layer more than the far one', () => {
    for (let f = 0; f < 8; f++) {
      expect(cityDrop(f + 1).far).toBeGreaterThanOrEqual(cityDrop(f).far)
      expect(cityDrop(f + 1).near).toBeGreaterThanOrEqual(cityDrop(f).near)
    }
    expect(cityDrop(0)).toEqual({ far: 0, near: 0 })
    for (const f of [1, 2, 3, 4, 5, 6]) expect(cityDrop(f).near).toBeGreaterThan(cityDrop(f).far)
    expect(cityDrop(3).far).toBeGreaterThan(cityDrop(1).far)
  })
  test('from about floor 6 only a strip of horizon is left, and it stays there', () => {
    expect(cityDrop(9)).toEqual(cityDrop(6))
    expect(city(cityDrop(0))).toBeGreaterThan(city(cityDrop(2)))
    expect(city(cityDrop(2))).toBeGreaterThan(city(cityDrop(4)))
    expect(city(cityDrop(4))).toBeGreaterThan(city(cityDrop(6)))
    expect(city(cityDrop(6))).toBeGreaterThan(0)
    expect(city(cityDrop(6))).toBeLessThan(city(cityDrop(0)) / 3)
  })
  test('the lit windows go down with the city', () => {
    expect(city(cityDrop(0), true)).toBeGreaterThan(city(cityDrop(4), true))
  })
  test('the far layer and the near layer drop on their own', () => {
    const far = city({ far: 0, near: 400 })
    const near = city({ far: 400, near: 0 })
    expect(far).toBeGreaterThan(0)
    expect(near).toBeGreaterThan(0)
    expect(city({ far: 0, near: 0 })).toBeGreaterThan(far)
  })
})

describe('CityDrop', () => {
  test('it starts on the hall', () => {
    expect(new CityDrop().at(0)).toEqual(cityDrop(0))
  })
  test('a slide moves the city from the old drop to the new one over SLIDE_MS', () => {
    const c = new CityDrop()
    c.set(4, 1000, true)
    expect(c.at(1000)).toEqual(cityDrop(0))
    expect(c.moving(1000)).toBe(true)
    const mid = c.at(1000 + SLIDE_MS / 2)
    expect(mid.near).toBeGreaterThan(0)
    expect(mid.near).toBeLessThan(cityDrop(4).near)
    expect(c.at(1000 + SLIDE_MS)).toEqual(cityDrop(4))
    expect(c.moving(1000 + SLIDE_MS)).toBe(false)
    expect(c.at(1000 + 10 * SLIDE_MS)).toEqual(cityDrop(4))
  })
  test('the drop only grows on the way up and only shrinks on the way down', () => {
    const c = new CityDrop()
    c.set(3, 0, true)
    let last = -1
    for (let t = 0; t <= SLIDE_MS; t += 30) {
      const n = c.at(t).near
      expect(n).toBeGreaterThanOrEqual(last)
      last = n
    }
    c.set(0, SLIDE_MS, true)
    last = Infinity
    for (let t = SLIDE_MS; t <= 2 * SLIDE_MS; t += 30) {
      const n = c.at(t).near
      expect(n).toBeLessThanOrEqual(last)
      last = n
    }
    expect(c.at(2 * SLIDE_MS)).toEqual(cityDrop(0))
  })
  test('a change of floor without a slide jumps at once', () => {
    const c = new CityDrop()
    c.set(5, 1000, false)
    expect(c.at(1000)).toEqual(cityDrop(5))
    expect(c.moving(1000)).toBe(false)
  })
  test('a new floor in the middle of a slide starts from where the city is', () => {
    const c = new CityDrop()
    c.set(4, 0, true)
    const mid = c.at(SLIDE_MS / 2)
    c.set(0, SLIDE_MS / 2, true)
    expect(c.at(SLIDE_MS / 2)).toEqual(mid)
    expect(c.at(SLIDE_MS / 2 + SLIDE_MS)).toEqual(cityDrop(0))
  })
})

```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/sky.spec.ts
```

Expected: FAIL, `0 pass 1 fail 1 error` for `./web/sky.spec.ts`. The spec cannot load or its new tests fail, and every failing test is a test this task adds or rewrites; the tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `web/main.ts`:

```ts
import { drawSky } from './sky'
```

with:

```ts
import { CityDrop, drawSky } from './sky'
```

Replace in `web/main.ts`:

```ts
let skyPainter = new Painter(1, 1)
const rainCanvas = $<HTMLCanvasElement>('rain')
```

with:

```ts
let skyPainter = new Painter(1, 1)
const city = new CityDrop() // how far the city of the sky sits below its place on the hall: it follows the shown floor
let skyRun = false
const rainCanvas = $<HTMLCanvasElement>('rain')
```

Replace in `web/main.ts`:

```ts
// The sky behind the room is as big as the page, in the room's own pixels, and is drawn only when the light changes or the page is resized.
```

with:

```ts
// The sky behind the room is as big as the page, in the room's own pixels, and is drawn only when the light changes, the page is resized or the shown floor changes.
```

Replace in `web/main.ts`:

```ts
  drawSky(skyPainter, light, skyKind)
```

with:

```ts
  drawSky(skyPainter, light, skyKind, city.at(performance.now()))
```

Replace in `web/main.ts`:

```ts
}
// The room's windows and clock are baked into `background`: redone when the light changes and at each minute, never per frame.
```

with:

```ts
}
// The only time the sky is drawn per frame: the city follows the slide of the building.
function followSky(): void {
  paintSky()
  if (city.moving(performance.now())) requestAnimationFrame(followSky)
  else skyRun = false
}
function moveSky(slide: boolean): void {
  city.set(viewFloor, performance.now(), slide)
  if (!slide) {
    paintSky()
    return
  }
  if (!skyRun) {
    skyRun = true
    followSky()
  }
}
// The room's windows and clock are baked into `background`: redone when the light changes and at each minute, never per frame.
```

Replace in `web/main.ts`:

```ts
  scene.setView(n)
  if (slide && !reduced) wrap.animate(slideFrames(dir), { duration: SLIDE_MS, easing: 'ease-out' })
```

with:

```ts
  scene.setView(n)
  moveSky(slide && !reduced)
  if (slide && !reduced) wrap.animate(slideFrames(dir), { duration: SLIDE_MS, easing: 'ease-out' })
```

Replace in `web/main.ts`:

```ts
  scene.setView(v.n, !renumbered)
}
```

with:

```ts
  scene.setView(v.n, !renumbered)
  moveSky(false)
}
```

Replace in `web/main.ts`:

```ts
    scene.setView(viewFloor, !kept)
    effects.prune(performance.now(), new Set(sessions.keys())) // nothing held for a session that left while the page was away
```

with:

```ts
    scene.setView(viewFloor, !kept)
    moveSky(false)
    effects.prune(performance.now(), new Set(sessions.keys())) // nothing held for a session that left while the page was away
```

Replace in `web/sky.ts`:

```ts
import { mixHex, moonT, sunT, type Light } from './daycycle'
import type { Painter } from './sprites'
```

with:

```ts
import { mixHex, moonT, sunT, type Light } from './daycycle'
import { SLIDE_MS } from './floors'
import type { Painter } from './sprites'
```

Replace in `web/sky.ts`:

```ts
function skyline(p: Painter, light: Light, near: boolean): void {
```

with:

```ts
// How far the two layers of the city sit below their place on the hall. The higher the floor, the lower the city, the near layer faster than the far one (parallax):
// from floor 6 on the near layer is gone and only the tops of the far one are left, a strip of horizon under a lot of sky.
export type Drop = { far: number; near: number }
export const DROP_FLOORS = 6
export const DROP_FAR = 7
export const DROP_NEAR = 9
export const cityDrop = (floor: number): Drop => {
  const f = Math.max(0, Math.min(DROP_FLOORS, floor))
  return { far: f * DROP_FAR, near: f * DROP_NEAR }
}

// The drop the page shows: it moves from where it is to the drop of the new floor over SLIDE_MS (the slide of the building), or jumps.
export class CityDrop {
  private from: Drop = cityDrop(0)
  private to: Drop = cityDrop(0)
  private t0 = 0

  set(floor: number, now: number, slide: boolean): void {
    this.from = slide ? this.at(now) : cityDrop(floor)
    this.to = cityDrop(floor)
    this.t0 = slide ? now : now - SLIDE_MS // no slide: the move is already over
  }

  at(now: number): Drop {
    const t = Math.min(1, Math.max(0, (now - this.t0) / SLIDE_MS))
    const k = 1 - (1 - t) * (1 - t) // the ease-out of the slide of the room
    return { far: Math.round(this.from.far + (this.to.far - this.from.far) * k), near: Math.round(this.from.near + (this.to.near - this.from.near) * k) }
  }

  moving(now: number): boolean {
    return now - this.t0 < SLIDE_MS
  }
}

function skyline(p: Painter, light: Light, near: boolean, drop: number): void {
```

Replace in `web/sky.ts`:

```ts
    p.rect(x, p.h - h, w, h, c)
    if (near && (hh >>> 16) % 4 === 0) p.rect(x + (w >> 1), p.h - h - 3, 1, 3, c) // an antenna
```

with:

```ts
    p.rect(x, p.h - h + drop, w, h, c)
    if (near && (hh >>> 16) % 4 === 0) p.rect(x + (w >> 1), p.h - h - 3 + drop, 1, 3, c) // an antenna
```

Replace in `web/sky.ts`:

```ts
      for (let wy = p.h - h + 3; wy < p.h - 3; wy += 4) {
```

with:

```ts
      for (let wy = p.h - h + 3 + drop; wy < p.h - 3 + drop; wy += 4) {
```

Replace in `web/sky.ts`:

```ts
export function drawSky(p: Painter, light: Light, kind: WeatherKind = 'clear'): void {
```

with:

```ts
export function drawSky(p: Painter, light: Light, kind: WeatherKind = 'clear', drop: Drop = { far: 0, near: 0 }): void {
```

Replace in `web/sky.ts`:

```ts
  skyline(p, light, false)
  skyline(p, light, true)
```

with:

```ts
  skyline(p, light, false, drop.far)
  skyline(p, light, true, drop.near)
```

- [ ] **Step 4: Run the tests and see them pass**

```bash
rtk bun test ./web/sky.spec.ts
```

Expected: PASS, `21 pass 0 fail`.

Then the suite, once:

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, `854 pass 0 fail`.

The page build loads `web/main.ts`, run it too:

```bash
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
```

Expected: `main.js` is written, no error.

- [ ] **Step 5: Commit**

```bash
rtk git add web/main.ts web/sky.spec.ts web/sky.ts
rtk git commit -m "feat(web): the city of the sky sinks with the shown floor"
```

---

### Task 3: The facade and the fixed street

**Files:**

- Create: `web/facade.spec.ts`
- Create: `web/facade.ts`
- Modify: `web/painter.spec.ts`
- Modify: `web/sprites.ts`

`Painter` gains a draw offset (`ox`, `oy`). `web/facade.ts` draws the floors under the shown one on their two faces (alignment under the slab edges, windows from the sessions, cornice signs, the hall door and sign, darker when asleep or at night) and the street (an isometric L with pavement, kerbs, road, opposite blocks and lamps). Pure: floors, sessions and a light in, pixels out.

**Tests this task adds or rewrites:**

- a repo floor has twelve windows and the hall eight, one per desk
- the window of a seat is fixed: six a face on a repo floor, four a face in the hall, from left to right
- the state comes from the session at the seat: busy is lit, idle blue, stale and nobody dark
- the hall ignores a seat it does not have
- the pictures differ for lit, blue and dark
- a window changes on the face of its seat only: seat 0 on the left face, seat 6 on the right
- the floors drawn are those that start above the bottom of the page, never more than there are under the shown one
- a page with no space under the room still shows the floors along its two edges
- a floor is as high as the wall of the room plus its slab
- the number of floors drawn is what drawFacade says it drew, and the hall draws none
- nothing is drawn below the hall
- the facade sits exactly under the slab edges of the room
- the facade is as wide as the room: it starts at its left edge and ends at its right edge
- a cornice carries the last segment of the repo, as the mini building shows it
- the name is a sign: another repo draws another picture, a longer one is cut
- a floor without a repo has no sign
- the hall has the door and the sign when a floor above is shown, and the cornice has no sign
- when the hall itself is shown there is no facade at all, so no door and no sign
- a sleeping floor is darker
- night is darker than day, and a lit window is the brightest thing on the facade
- the same light draws the same facade
- the painter offset is restored
- the street is drawn only when the shown floor is low enough for it to fit: always from the hall, sooner on a tall page
- a street that does not fit draws nothing
- the ground is under the slab of the hall
- the street goes lower with the floor, and the hall facade stands on it
- the street is lit at night and the day and the night differ
- the bands of the street: pavement, kerb, road, kerb, pavement of the other side
- a lane runs along the left face, round the corner and along the right face
- ox and oy move everything that is drawn, whole pixels, and are 0 by default
- what leaves the buffer after the move is dropped

**Old tests that change, and why:** None.

- [ ] **Step 1: Write the failing tests**

Create `web/facade.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { HALL_SEATS, SEATS, type FloorInfo } from '../shared/wire'
import { lightAt } from './daycycle'
import { ARM, bandTop, drawFacade, drawStreet, EDGES, facadeFloors, FLOOR_H, groundZ, lanePoint, laneLength, repoLabel, SIGN, SLAB, streetFits, windowCount, windowSlot, windowStates, type FacadeIn } from './facade'
import { sv } from './fixtures'
import { CANVAS_H, CANVAS_W, RD, RW } from './layout'
import { at } from './proj'
import { drawRoom, Painter } from './sprites'

const DAY = lightAt(13 * 60)
const NIGHT = lightAt(2 * 60)
const opaque = (p: Painter): number => { let n = 0; for (let i = 3; i < p.data.length; i += 4) if ((p.data[i] as number) > 0) n++; return n }
const sum = (p: Painter): number => { let n = 0; for (let i = 0; i < p.data.length; i += 4) if ((p.data[i + 3] as number) > 0) n += (p.data[i] as number) + (p.data[i + 1] as number) + (p.data[i + 2] as number); return n }
const same = (a: Painter, b: Painter): boolean => a.data.every((v, i) => v === b.data[i])
const floorsOf = (n: number, asleep: number[] = []): FloorInfo[] => [{ n: 0, repo: null, count: 0, asleep: false }, ...Array.from({ length: n }, (_, i) => ({ n: i + 1, repo: `repo-${i + 1}`, count: 1, asleep: asleep.includes(i + 1) }))]
const OX = 30
const layer = (o: Partial<FacadeIn> & { shown: number }, h = 400): { p: Painter; n: number } => {
  const p = new Painter(CANVAS_W + 2 * OX, h)
  const n = drawFacade(p, { floors: floorsOf(8), sessions: [], light: DAY, ox: OX, bottom: h - 40, ...o })
  return { p, n }
}

describe('windows', () => {
  test('a repo floor has twelve windows and the hall eight, one per desk', () => {
    expect(windowCount(3)).toBe(SEATS)
    expect(windowCount(0)).toBe(HALL_SEATS)
    expect(SEATS).toBe(12)
    expect(HALL_SEATS).toBe(8)
  })
  test('the window of a seat is fixed: six a face on a repo floor, four a face in the hall, from left to right', () => {
    for (let i = 0; i < 12; i++) expect(windowSlot(i, 2)).toEqual({ face: i < 6 ? 'left' : 'right', slot: i % 6, of: 6 })
    for (let i = 0; i < 8; i++) expect(windowSlot(i, 0)).toEqual({ face: i < 4 ? 'left' : 'right', slot: i % 4, of: 4 })
  })
  test('the state comes from the session at the seat: busy is lit, idle blue, stale and nobody dark', () => {
    const list = [
      { floor: 2, seat: 0, status: 'working' as const }, { floor: 2, seat: 1, status: 'waiting_perm' as const }, { floor: 2, seat: 2, status: 'idle' as const },
      { floor: 2, seat: 3, status: 'stale' as const }, { floor: 2, seat: 11, status: 'working' as const }, { floor: 3, seat: 5, status: 'working' as const }, { floor: 2, seat: null, status: 'working' as const },
    ]
    expect(windowStates(list, 2)).toEqual(['lit', 'lit', 'blue', 'dark', 'dark', 'dark', 'dark', 'dark', 'dark', 'dark', 'dark', 'lit'])
    expect(windowStates(list, 3)).toEqual(['dark', 'dark', 'dark', 'dark', 'dark', 'lit', 'dark', 'dark', 'dark', 'dark', 'dark', 'dark'])
    expect(windowStates([], 0)).toEqual(Array(8).fill('dark'))
  })
  test('the hall ignores a seat it does not have', () => {
    expect(windowStates([{ floor: 0, seat: 9, status: 'working' }, { floor: 0, seat: 7, status: 'working' }], 0)).toEqual([...Array(7).fill('dark'), 'lit'])
  })
  test('the pictures differ for lit, blue and dark', () => {
    const at0 = (status: 'working' | 'idle' | 'stale' | null) => layer({ shown: 2, sessions: status ? [{ floor: 1, seat: 0, status }] : [] }).p
    expect(same(at0('working'), at0('idle'))).toBe(false)
    expect(same(at0('idle'), at0('stale'))).toBe(false)
    expect(same(at0('stale'), at0(null))).toBe(true)
    expect(same(at0('working'), at0('working'))).toBe(true)
  })
  test('a window changes on the face of its seat only: seat 0 on the left face, seat 6 on the right', () => {
    const base = layer({ shown: 2 }).p
    const left = layer({ shown: 2, sessions: [{ floor: 1, seat: 0, status: 'working' }] }).p
    const right = layer({ shown: 2, sessions: [{ floor: 1, seat: 6, status: 'working' }] }).p
    const mid = at(RW, RD, 0)[0] + OX
    const side = (a: Painter, b: Painter, left: boolean): boolean => { for (let y = 0; y < a.h; y++) for (let x = left ? 0 : mid + 1; x < (left ? mid : a.w); x++) { const i = (y * a.w + x) * 4; if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1]) return true } return false }
    expect(side(base, left, true)).toBe(true)
    expect(side(base, left, false)).toBe(false)
    expect(side(base, right, true)).toBe(false)
    expect(side(base, right, false)).toBe(true)
  })
})

describe('facade floors', () => {
  test('the floors drawn are those that start above the bottom of the page, never more than there are under the shown one', () => {
    expect(facadeFloors(0, 1000)).toBe(0)
    expect(facadeFloors(1, 1000)).toBe(1)
    expect(facadeFloors(5, 1000)).toBe(5)
    expect(facadeFloors(9, 1000)).toBe(9)
    const top = (k: number) => at(RW, 0, bandTop(k))[1]
    expect(facadeFloors(9, top(4) + 1)).toBe(4)
    expect(facadeFloors(9, top(4))).toBe(3)
    expect(facadeFloors(2, top(4) + 1)).toBe(2)
  })
  test('a page with no space under the room still shows the floors along its two edges', () => {
    expect(facadeFloors(9, CANVAS_H)).toBe(3)
    expect(facadeFloors(1, CANVAS_H)).toBe(1)
  })
  test('a floor is as high as the wall of the room plus its slab', () => {
    expect(FLOOR_H).toBe(52)
    expect(SLAB).toBe(6)
    expect(bandTop(2) - bandTop(1)).toBe(-FLOOR_H)
  })
  test('the number of floors drawn is what drawFacade says it drew, and the hall draws none', () => {
    expect(layer({ shown: 4 }).n).toBe(facadeFloors(4, 360))
    expect(opaque(layer({ shown: 0 }).p)).toBe(0)
    expect(layer({ shown: 0 }).n).toBe(0)
  })
  test('nothing is drawn below the hall', () => {
    const { p } = layer({ shown: 2 }, 600)
    const foot = at(RW, RD, bandTop(2) - FLOOR_H)[1]
    let lowest = 0
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if ((p.data[(y * p.w + x) * 4 + 3] as number) > 0) lowest = Math.max(lowest, y)
    expect(lowest).toBeLessThanOrEqual(Math.ceil(foot))
  })
  test('the facade sits exactly under the slab edges of the room', () => {
    const room = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(room, DAY)
    const { p } = layer({ shown: 3 }, 500)
    const lowestRoom = (x: number): number => { for (let y = CANVAS_H - 1; y >= 0; y--) if ((room.data[(y * CANVAS_W + x) * 4 + 3] as number) > 0) return y; return -1 }
    const topFacade = (x: number): number => { for (let y = 0; y < p.h; y++) if ((p.data[(y * p.w + x + OX) * 4 + 3] as number) > 0) return y; return -1 }
    const x0 = at(0, RD)[0], x1 = at(RW, 0)[0]
    // no gap in any column (the facade starts at the row under the slab or at most two rows into it, where the room covers it) and never further up
    for (let x = Math.ceil(x0) + 1; x < x1 - 1; x++) {
      expect(topFacade(x)).toBeLessThanOrEqual(lowestRoom(x) + 1)
      expect(topFacade(x)).toBeGreaterThanOrEqual(lowestRoom(x) - 1)
    }
  })
  test('the facade is as wide as the room: it starts at its left edge and ends at its right edge', () => {
    const { p } = layer({ shown: 3 })
    let min = Infinity, max = -Infinity
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if ((p.data[(y * p.w + x) * 4 + 3] as number) > 0) { min = Math.min(min, x); max = Math.max(max, x) }
    expect(min).toBe(Math.round(at(0, RD)[0]) + OX)
    expect(max).toBe(Math.round(at(RW, 0)[0]) + OX)
  })
})

describe('signs and the door', () => {
  test('a cornice carries the last segment of the repo, as the mini building shows it', () => {
    expect(repoLabel('api')).toBe('api')
    expect(repoLabel('work/api')).toBe('api')
    expect(repoLabel('/home/dev/work/api/')).toBe('api')
    expect(SIGN).toBe('openspace')
  })
  test('the name is a sign: another repo draws another picture, a longer one is cut', () => {
    const named = (repo: string) => layer({ shown: 2, floors: [{ n: 0, repo: null, count: 0, asleep: false }, { n: 1, repo, count: 1, asleep: false }] }).p
    expect(same(named('api'), named('web'))).toBe(false)
    expect(same(named('api'), named('work/api'))).toBe(true)
    expect(same(named('a'.repeat(60)), named('a'.repeat(80)))).toBe(true)
    expect(same(named('a'.repeat(60)), named('a'.repeat(30)))).toBe(false)
  })
  test('a floor without a repo has no sign', () => {
    const f = (repo: string | null) => layer({ shown: 2, floors: [{ n: 0, repo: null, count: 0, asleep: false }, { n: 1, repo, count: 1, asleep: false }] }).p
    expect(same(f(null), f('web'))).toBe(false)
  })
  test('the hall has the door and the sign when a floor above is shown, and the cornice has no sign', () => {
    const noDoor = layer({ shown: 2, floors: [{ n: 0, repo: null, count: 0, asleep: false }, { n: 1, repo: 'web', count: 1, asleep: false }] }, 600).p
    const lowFloor = layer({ shown: 1, floors: [{ n: 0, repo: null, count: 0, asleep: false }, { n: 1, repo: 'web', count: 1, asleep: false }] }, 600).p
    expect(opaque(lowFloor)).toBeGreaterThan(0)
    expect(opaque(noDoor)).toBeGreaterThan(opaque(lowFloor))
    // the hall of floor 1: the sign is yellow, the door is glass
    const count = (p: Painter, r: number, g: number, b: number): number => { let n = 0; for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === r && p.data[i + 1] === g && p.data[i + 2] === b && p.data[i + 3] === 255) n++; return n }
    expect(count(lowFloor, 0xf4, 0xc4, 0x30)).toBeGreaterThan(20)
    expect(count(noDoor, 0xf4, 0xc4, 0x30)).toBe(count(lowFloor, 0xf4, 0xc4, 0x30))
  })
  test('when the hall itself is shown there is no facade at all, so no door and no sign', () => {
    expect(opaque(layer({ shown: 0 }).p)).toBe(0)
  })
})

describe('light', () => {
  test('a sleeping floor is darker', () => {
    const awake = layer({ shown: 3, floors: floorsOf(3) }).p
    const asleep = layer({ shown: 3, floors: floorsOf(3, [2]) }).p
    expect(sum(asleep)).toBeLessThan(sum(awake))
    expect(opaque(asleep)).toBe(opaque(awake))
  })
  test('night is darker than day, and a lit window is the brightest thing on the facade', () => {
    const night = layer({ shown: 3, light: NIGHT, sessions: [{ floor: 1, seat: 2, status: 'working' }, { floor: 0, seat: 1, status: 'working' }, { floor: 2, seat: 8, status: 'idle' }] }).p
    const day = layer({ shown: 3, light: DAY, sessions: [{ floor: 1, seat: 2, status: 'working' }, { floor: 0, seat: 1, status: 'working' }, { floor: 2, seat: 8, status: 'idle' }] }).p
    expect(sum(night)).toBeLessThan(sum(day))
    const luma = (p: Painter, i: number): number => 0.3 * (p.data[i] as number) + 0.59 * (p.data[i + 1] as number) + 0.11 * (p.data[i + 2] as number)
    let best = 0, bestAt = 0
    for (let i = 0; i < night.data.length; i += 4) if ((night.data[i + 3] as number) > 0 && luma(night, i) > best) { best = luma(night, i); bestAt = i }
    expect([night.data[bestAt], night.data[bestAt + 1], night.data[bestAt + 2]]).toEqual([0xff, 0xd7, 0x6a])
  })
  test('the same light draws the same facade', () => {
    expect(same(layer({ shown: 3, light: NIGHT }).p, layer({ shown: 3, light: NIGHT }).p)).toBe(true)
    expect(same(layer({ shown: 3, light: NIGHT }).p, layer({ shown: 3, light: DAY }).p)).toBe(false)
  })
  test('the painter offset is restored', () => {
    const p = new Painter(CANVAS_W + 2 * OX, 400)
    p.ox = 5
    drawFacade(p, { shown: 3, floors: floorsOf(3), sessions: [], light: DAY, ox: OX, bottom: 360 })
    expect(p.ox).toBe(5)
    drawStreet(p, { shown: 0, light: DAY, ox: OX, bottom: 360 })
    expect([p.ox, p.oy]).toEqual([5, 0])
  })
})

describe('street', () => {
  const street = (shown: number, bottom: number, light = DAY): { p: Painter; drawn: boolean } => {
    const p = new Painter(CANVAS_W + 2 * OX, 500)
    return { p, drawn: drawStreet(p, { shown, light, ox: OX, bottom }) }
  }
  test('the street is drawn only when the shown floor is low enough for it to fit: always from the hall, sooner on a tall page', () => {
    expect(streetFits(0, CANVAS_H)).toBe(true)
    expect(streetFits(1, CANVAS_H + 44)).toBe(true)
    expect(streetFits(2, CANVAS_H + 44)).toBe(false)
    expect(streetFits(2, CANVAS_H + 134)).toBe(true)
    expect(streetFits(5, CANVAS_H + 44)).toBe(false)
    expect(streetFits(0, 100)).toBe(false)
  })
  test('a street that does not fit draws nothing', () => {
    const a = street(3, CANVAS_H + 44)
    expect(a.drawn).toBe(false)
    expect(opaque(a.p)).toBe(0)
    const b = street(0, CANVAS_H + 44)
    expect(b.drawn).toBe(true)
    expect(opaque(b.p)).toBeGreaterThan(5000)
  })
  test('the ground is under the slab of the hall', () => {
    expect(groundZ(0)).toBe(-SLAB)
    expect(groundZ(3)).toBe(-SLAB - 3 * FLOOR_H)
    expect(groundZ(3)).toBe(bandTop(3) - FLOOR_H)
  })
  test('the street goes lower with the floor, and the hall facade stands on it', () => {
    const top = (p: Painter): number => { for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if ((p.data[(y * p.w + x) * 4 + 3] as number) > 0) return y; return -1 }
    expect(top(street(1, 400).p) - top(street(0, 400).p)).toBe(FLOOR_H)
  })
  test('the street is lit at night and the day and the night differ', () => {
    expect(same(street(0, 360).p, street(0, 360, NIGHT).p)).toBe(false)
    expect(same(street(0, 360).p, street(0, 360).p)).toBe(true)
  })
  test('the bands of the street: pavement, kerb, road, kerb, pavement of the other side', () => {
    expect(EDGES.length).toBe(6)
    for (let i = 1; i < EDGES.length; i++) expect(EDGES[i]).toBeGreaterThan(EDGES[i - 1] as number)
    expect(EDGES[3] - EDGES[2]).toBeGreaterThan(3)
  })
  test('a lane runs along the left face, round the corner and along the right face', () => {
    const d = 3.6
    expect(laneLength(d)).toBe(RW + d + ARM + RD + d + ARM)
    expect(lanePoint(d, 0)).toEqual({ gx: -ARM, gy: RD + d, dx: 1, dy: 0 })
    const corner = lanePoint(d, RW + d + ARM)
    expect([corner.gx, corner.gy]).toEqual([RW + d, RD + d])
    expect(lanePoint(d, laneLength(d))).toEqual({ gx: RW + d, gy: -ARM, dx: 0, dy: -1 })
  })
})
```

Replace in `web/painter.spec.ts`:

```ts
  })
})

```

with:

```ts
  })
})

describe('Painter offset', () => {
  test('ox and oy move everything that is drawn, whole pixels, and are 0 by default', () => {
    const p = new Painter(10, 10)
    expect([p.ox, p.oy]).toEqual([0, 0])
    p.ox = 3
    p.oy = 2
    p.px(1, 1, '#ff0000')
    p.rect(5, 5, 2, 2, '#00ff00')
    expect(px(p, 4, 3)).toEqual([255, 0, 0, 255])
    expect(px(p, 1, 1)[3]).toBe(0)
    expect(px(p, 8, 7)).toEqual([0, 255, 0, 255])
    expect(px(p, 5, 5)[3]).toBe(0)
  })
  test('what leaves the buffer after the move is dropped', () => {
    const p = new Painter(4, 4)
    p.ox = 3
    p.px(1, 0, '#ff0000')
    expect([...p.data].every((v) => v === 0)).toBe(true)
  })
})

```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/facade.spec.ts ./web/painter.spec.ts
```

Expected: FAIL, `3 pass 3 fail 1 error` for `./web/facade.spec.ts ./web/painter.spec.ts`. The spec cannot load or its new tests fail, and every failing test is a test this task adds or rewrites; the tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Create `web/facade.ts`:

```ts
// The building seen from outside: the facade of the floors under the shown one, one window per desk, and the street at its foot. Pure: floors, sessions and a light in, pixels in a Painter out.
// The layer is drawn in the room's own pixels, with its left edge `ox` pixels before the left edge of the room, so a point of the building is `at(gx, gy, z)` shifted by `ox`.
import { HALL_SEATS, SEATS, type FloorInfo, type SessionView } from '../shared/wire'
import { fnv1a } from '../shared/hash'
import { mixHex, type Light } from './daycycle'
import { drawText, fitText, textWidth } from './font'
import { RD, RW, WALL } from './layout'
import { glow } from './light'
import { at } from './proj'
import { toGrid } from './iso'
import { ORIGIN } from './layout'
import { ASLEEP_MUL, INK, type Painter } from './sprites'

export const SLAB = 6 // the thickness of the slab of a floor, as the room draws it
export const FLOOR_H = WALL + SLAB // from the slab of a floor to the slab of the next
export const SLIDE_PAD = 40 // the layer reaches this far under the page, so the slide of the building never shows a gap

export type Face = 'left' | 'right'
// The left face runs along the front edge of the slab on the left (RW cells), the right face along the one on the right (RD cells). A position on a face is counted in cells from its left end on the screen.
export const FACE_LEN: Record<Face, number> = { left: RW, right: RD }
const SLOPE: Record<Face, number> = { left: 0.5, right: -0.5 }

export type WindowState = 'lit' | 'blue' | 'dark'
export type FacadeSession = Pick<SessionView, 'floor' | 'seat' | 'status'>

export const windowCount = (floor: number): number => (floor === 0 ? HALL_SEATS : SEATS)

// The window of a seat is fixed: the first half of the seats on the left face from left to right, the others on the right face. The hall has no island 2, so it has four windows a face.
export function windowSlot(i: number, floor: number): { face: Face; slot: number; of: number } {
  const of = windowCount(floor) / 2
  return { face: i < of ? 'left' : 'right', slot: i % of, of }
}

// What each window says about the session at its seat: busy or asking is lit, idle is a blue screen saver, a stale session and an empty seat are dark.
export function windowStates(sessions: Iterable<FacadeSession>, floor: number): WindowState[] {
  const out: WindowState[] = Array.from({ length: windowCount(floor) }, () => 'dark')
  for (const s of sessions) {
    if (s.floor !== floor || s.seat === null || s.seat >= out.length) continue
    out[s.seat] = s.status === 'working' || s.status === 'waiting_perm' ? 'lit' : s.status === 'idle' ? 'blue' : 'dark'
  }
  return out
}

// The z of the top of the wall of the k-th floor under the shown one (k from 1), counted from the floor of the shown one: it starts under the slab of the floor above.
export const bandTop = (k: number): number => -SLAB - FLOOR_H * (k - 1)

// How many floors under the shown one are drawn: those that start above the bottom of the page (their highest corner, on the right edge).
export function facadeFloors(shown: number, bottom: number): number {
  let n = 0
  while (n < shown && at(RW, 0, bandTop(n + 1))[1] < bottom) n++
  return n
}

// The last path segment of a repo, as the cornice shows it.
export const repoLabel = (repo: string): string => repo.split('/').filter((s) => s !== '').pop() ?? repo

const ARR = [0, 1, 2] as const
const hv = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
export const mulHex = (c: string, m: readonly [number, number, number]): string => `#${ARR.map((i) => Math.max(0, Math.min(255, Math.round(hv(c, i) * (m[i] as number)))).toString(16).padStart(2, '0')).join('')}`

const WALL_C = { left: '#b9b3a8', right: '#9c968c' }
const SLAB_C = { left: '#9c6d43', right: '#7d5333' }
const BOARD = '#2a2f44'
const LETTERS = '#f1e7cf'
const WIN = { dark: '#202a46', glint: '#34426b', frame: '#6f6a62' }
const LIT = { day: '#e6cf86', night: '#ffd76a', figure: '#3a2612' }
const BLUE = { day: '#6f94dc', night: '#4f8cff' }
export const SIGN = 'openspace'
const FIG = ['..####..', '.######.', '.######.', '.######.', '..####..', '...##...', '.######.', '########', '########', '########']

export type FacadeIn = {
  shown: number
  floors: readonly FloorInfo[]
  sessions: Iterable<FacadeSession>
  light: Light
  ox: number // the left edge of the room in this layer
  bottom: number // the bottom of the page in this layer
}

export function drawFacade(p: Painter, o: FacadeIn): number {
  const count = facadeFloors(o.shown, o.bottom)
  const list = [...o.sessions]
  const keep = p.ox
  p.ox = o.ox
  const P = (face: Face, u: number, z: number): [number, number] => (face === 'left' ? at(u, RD, z) : at(RW, RD - u, z))
  const quad = (face: Face, u0: number, u1: number, z0: number, z1: number, c: string): void => p.fillPoly([P(face, u0, z0), P(face, u1, z0), P(face, u1, z1), P(face, u0, z1)], c)
  const bits = (rows: readonly string[], x: number, y: number, c: string): void => {
    rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '#') p.px(x + i, y + j, c) })
  }
  // The entrance of the hall, on the left face: a glass door and the sign of the building over it.
  const door = (zf: number, m: readonly [number, number, number], night: number): void => {
    const u0 = 7.1, u1 = 8.9
    quad('left', u0, u1, zf + 30, zf, mulHex('#3b3d4a', m))
    quad('left', u0 + 0.15, u1 - 0.15, zf + 28, zf, mixHex('#a9e2f5', '#f5cf7a', night))
    p.line(...P('left', 8, zf + 28), ...P('left', 8, zf), mulHex('#3b3d4a', m))
    p.line(...P('left', 7.8, zf + 14), ...P('left', 7.8, zf + 10), mulHex('#f1e7cf', m))
    p.line(...P('left', 8.2, zf + 14), ...P('left', 8.2, zf + 10), mulHex('#f1e7cf', m))
    const w = textWidth(SIGN)
    const [x, y] = P('left', 8, zf + 44)
    quad('left', 8 - (w / 2 + 2) / 12, 8 + (w / 2 + 2) / 12, zf + 44, zf + 37, mulHex(BOARD, m))
    drawText(p, SIGN, Math.round(x - w / 2), Math.round(y + 1 + (-w / 2) * SLOPE.left), '#f4c430', SLOPE.left)
  }
  for (let k = 1; k <= count; k++) {
    const n = o.shown - k
    const info = o.floors.find((f) => f.n === n)
    const asleep = info?.asleep === true
    const m: readonly [number, number, number] = asleep ? [o.light.mul[0] * ASLEEP_MUL[0], o.light.mul[1] * ASLEEP_MUL[1], o.light.mul[2] * ASLEEP_MUL[2]] : o.light.mul
    const wins = windowStates(list, n)
    const zf = -FLOOR_H * k // the floor of this level, seen from the shown floor
    for (const face of ['left', 'right'] as const) {
      const len = FACE_LEN[face]
      quad(face, 0, len, zf + WALL, zf, mulHex(WALL_C[face], m))
      quad(face, 0, len, zf, zf - SLAB, mulHex(SLAB_C[face], m))
      const wide = n === 0 ? 1.6 : 1.5
      wins.forEach((state, i) => {
        const w = windowSlot(i, n)
        if (w.face !== face) return
        const c = ((w.slot + 0.5) * len) / w.of
        const u0 = c - wide / 2, u1 = c + wide / 2
        const z0 = zf + 34, z1 = zf + 12
        const night = o.light.night
        quad(face, u0, u1, z0, z1, state === 'lit' ? mixHex(LIT.day, LIT.night, night) : state === 'blue' ? mixHex(BLUE.day, BLUE.night, night) : mulHex(WIN.dark, m))
        if (state === 'dark') p.line(...P(face, u0 + 0.2, z0 - 3), ...P(face, u0 + 0.7, z0 - 9), mulHex(WIN.glint, m))
        if (state === 'lit') {
          const [x, y] = P(face, c, z1 + 1)
          bits(FIG, Math.round(x) - 4, Math.round(y) - FIG.length, LIT.figure) // upright: a figure does not slope with the wall
        }
        p.strokePoly([P(face, u0, z0), P(face, u1, z0), P(face, u1, z1), P(face, u0, z1)], mulHex(WIN.frame, m))
      })
      if (n === 0 && face === 'left') door(zf, m, o.light.night)
      if (n !== 0 && info?.repo) {
        const name = fitText(repoLabel(info.repo), FACE_LEN.left * 12 - 24)
        if (face === 'left' && name !== '') {
          const w = textWidth(name)
          const u = FACE_LEN.left / 2
          const [x, y] = P('left', u, zf + 44)
          quad('left', u - (w / 2 + 2) / 12, u + (w / 2 + 2) / 12, zf + 44, zf + 37, mulHex(BOARD, m))
          drawText(p, name, Math.round(x - w / 2), Math.round(y + 1 + (-w / 2) * SLOPE.left), mulHex(LETTERS, m), SLOPE.left)
        }
      }
    }
  }
  if (count > 0) {
    const top = bandTop(1), foot = bandTop(count) - FLOOR_H
    for (let k = 1; k <= count; k++) for (const face of ['left', 'right'] as const) p.line(...P(face, 0, bandTop(k)), ...P(face, FACE_LEN[face], bandTop(k)), INK)
    for (const face of ['left', 'right'] as const) p.line(...P(face, 0, foot), ...P(face, FACE_LEN[face], foot), INK)
    p.line(...P('left', 0, top), ...P('left', 0, foot), INK)
    p.line(...P('left', RW, top), ...P('left', RW, foot), INK)
    p.line(...P('right', RD, top), ...P('right', RD, foot), INK)
  }
  p.ox = keep
  return count
}

// ---------- the street ----------
// A block of the city at the foot of the building, drawn as an L under its two faces: a pavement, a kerb, a road, a kerb and the pavement of the other side, where the bottoms of the opposite buildings stand.
// Everything is counted in cells from the footprint of the building: a point is at distance d of it when d is the larger of its gap to the right face and to the left face.
export const ARM = 3 // how far the two arms run past the ends of the building
const PAV = 2.4
const KERB = 0.3
const ROAD = 3.6
const FAR = 1.5
export const EDGES = [0, PAV, PAV + KERB, PAV + KERB + ROAD, PAV + 2 * KERB + ROAD, PAV + 2 * KERB + ROAD + FAR] as const
const DEPTH = EDGES[5]
const THICK = 8 // the edge of the block, in pixels

export const groundZ = (shown: number): number => -SLAB - FLOOR_H * shown
export const STREET_MIN = 72 // the street is drawn when at least this many pixels of the page are left under its highest corner
export const streetFits = (shown: number, bottom: number): boolean => at(RW, 0, groundZ(shown))[1] + STREET_MIN < bottom

// A lane is a line at distance d from the building that goes along the left face, round the corner and along the right face: the way people walk and cars drive.
export const laneLength = (d: number): number => RW + d + ARM + (RD + d + ARM)
export function lanePoint(d: number, s: number): { gx: number; gy: number; dx: number; dy: number } {
  const a = RW + d + ARM
  if (s <= a) return { gx: -ARM + s, gy: RD + d, dx: 1, dy: 0 }
  return { gx: RW + d, gy: RD + d - (s - a), dx: 0, dy: -1 }
}

const STREET = {
  pav: ['#c8c2b4', '#bfb9aa'], kerb: '#e8e3d6', road: '#4a4d5a', mark: '#e6dfb8', edgeL: '#7d7869', edgeR: '#656155',
  block: { top: '#6d7ba6', left: '#56658f', right: '#44527a' }, lamp: '#2b2e3a',
}

export type StreetIn = { shown: number; light: Light; ox: number; bottom: number }

export function drawStreet(p: Painter, o: StreetIn): boolean {
  if (!streetFits(o.shown, o.bottom)) return false
  const zg = groundZ(o.shown)
  const m = o.light.mul
  const night = o.light.night
  const keepX = p.ox, keepY = p.oy
  p.ox = o.ox
  const g = (gx: number, gy: number, z = zg): [number, number] => at(gx, gy, z)
  // the L between distance a and distance b
  const strip = (a: number, b: number, c: string | ((x: number, y: number) => string)): void => {
    p.fillPoly([g(-ARM, RD + a), g(RW + a, RD + a), g(RW + a, -ARM), g(RW + b, -ARM), g(RW + b, RD + b), g(-ARM, RD + b)], c)
  }
  const checker = (base: readonly string[]): ((x: number, y: number) => string) => (x, y) => {
    const q = toGrid(x - o.ox, y + zg, ORIGIN)
    return mulHex(base[(Math.floor(q.gx) + Math.floor(q.gy)) & 1] as string, m)
  }
  // the edge of the block under the outer kerb
  p.fillPoly([g(-ARM, RD + DEPTH), g(RW + DEPTH, RD + DEPTH), g(RW + DEPTH, RD + DEPTH, zg - THICK), g(-ARM, RD + DEPTH, zg - THICK)], mulHex(STREET.edgeL, m))
  p.fillPoly([g(RW + DEPTH, RD + DEPTH), g(RW + DEPTH, -ARM), g(RW + DEPTH, -ARM, zg - THICK), g(RW + DEPTH, RD + DEPTH, zg - THICK)], mulHex(STREET.edgeR, m))
  strip(EDGES[0], EDGES[1], checker(STREET.pav))
  strip(EDGES[1], EDGES[2], mulHex(STREET.kerb, m))
  strip(EDGES[2], EDGES[3], mulHex(STREET.road, m))
  strip(EDGES[3], EDGES[4], mulHex(STREET.kerb, m))
  strip(EDGES[4], EDGES[5], checker(STREET.pav))
  // the dashes of the middle of the road, one cell in two, none in the crossing
  const mid = (EDGES[2] + EDGES[3]) / 2
  for (let x = -ARM + 1; x < RW + EDGES[2]; x += 2) p.fillPoly([g(x, RD + mid - 0.07), g(x + 1, RD + mid - 0.07), g(x + 1, RD + mid + 0.07), g(x, RD + mid + 0.07)], mulHex(STREET.mark, m))
  for (let y = RD + EDGES[2] - 1; y > -ARM; y -= 2) p.fillPoly([g(RW + mid - 0.07, y), g(RW + mid + 0.07, y), g(RW + mid + 0.07, y - 1), g(RW + mid - 0.07, y - 1)], mulHex(STREET.mark, m))
  p.line(...g(-ARM, RD + DEPTH), ...g(RW + DEPTH, RD + DEPTH), INK)
  p.line(...g(RW + DEPTH, RD + DEPTH), ...g(RW + DEPTH, -ARM), INK)
  p.line(...g(-ARM, RD), ...g(-ARM, RD + DEPTH), INK)
  p.line(...g(RW, -ARM), ...g(RW + DEPTH, -ARM), INK)
  // the bottoms of the opposite buildings, in the colour of the city, along the far pavement
  const blocks: { gx: number; gy: number; w: number; d: number; h: number }[] = []
  const y0 = RD + EDGES[4] + 0.15, y1 = RD + EDGES[5] - 0.15, x0 = RW + EDGES[4] + 0.15, x1 = RW + EDGES[5] - 0.15
  for (let x = -ARM + 1, i = 0; x < RW + EDGES[4] - 3; i++) {
    const h = fnv1a(`block:L:${i}`)
    const w = 3 + (h % 3)
    blocks.push({ gx: x, gy: y0, w, d: y1 - y0, h: 9 + ((h >>> 8) % 6) })
    x += w + 0.3
  }
  for (let y = -ARM + 1, i = 0; y < RD + EDGES[4] - 3; i++) {
    const h = fnv1a(`block:R:${i}`)
    const w = 3 + (h % 3)
    blocks.push({ gx: x0, gy: y, w: x1 - x0, d: w, h: 9 + ((h >>> 8) % 6) })
    y += w + 0.3
  }
  blocks.push({ gx: x0, gy: y0, w: x1 - x0, d: y1 - y0, h: 12 })
  const city = { top: mulHex(mixHex(STREET.block.top, '#1a2148', night * 0.8), m), left: mulHex(mixHex(STREET.block.left, '#0e1230', night * 0.8), m), right: mulHex(mixHex(STREET.block.right, '#0a0e26', night * 0.8), m), window: mulHex(mixHex('#37426a', '#0a0e26', night * 0.8), m) }
  blocks.sort((a, b) => a.gx + a.gy - (b.gx + b.gy)).forEach((b) => {
    p.box(b.gx, b.gy, b.w, b.d, 0, b.h, city.top, city.left, city.right)
    const shop = (gx: number, gy: number, key: string): void => {
      const [x, y] = g(gx, gy, b.h - 4)
      p.px(x, y, fnv1a(`win:${key}`) % 100 < 70 * night ? '#ffd76a' : city.window)
      p.px(x + 1, y + 1 - (key.includes(':r') ? 1 : 0) * 0, fnv1a(`win:${key}`) % 100 < 70 * night ? '#ffd76a' : city.window)
    }
    for (let i = 0; i < b.w - 0.5; i += 1) shop(b.gx + i + 0.5, b.gy + b.d, `${b.gx}:${b.gy}:${i}`)
    for (let i = 0; i < b.d - 0.5; i += 1) shop(b.gx + b.w, b.gy + i + 0.5, `${b.gx}:${b.gy}:r${i}`)
  })
  // the lamps stand on the pavement of the other side, in front of the opposite buildings
  const lamp = (gx: number, gy: number): void => {
    const [x0, y0] = g(gx, gy, zg), [x1, y1] = g(gx, gy, zg + 26)
    p.line(x0, y0, x1, y1, mulHex(STREET.lamp, m))
    p.rect(Math.round(x1) - 1, Math.round(y1) - 2, 3, 2, night > 0.3 ? '#ffe9a8' : mulHex('#8d96a8', m))
    if (night > 0.3) glow(p, x1, y1 + 3, 10, 7, '#ffd27a', 0.32 * night)
  }
  const lampD = (EDGES[4] + EDGES[5]) / 2
  for (const gx of [-2, 7, 16]) lamp(gx, RD + lampD)
  for (const gy of [-2, 7, 16]) lamp(RW + lampD, gy)
  p.ox = keepX
  p.oy = keepY
  return true
}
```

Replace in `web/sprites.ts`:

```ts
  grey = false

  constructor(readonly w: number, readonly h: number) {
```

with:

```ts
  grey = false
  ox = 0 // everything is drawn this far to the right and down: whole pixels, 0 by default
  oy = 0

  constructor(readonly w: number, readonly h: number) {
```

Replace in `web/sprites.ts`:

```ts
  px(x: number, y: number, c: string): void {
    x = Math.round(x)
    y = Math.round(y)
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
```

with:

```ts
  px(x: number, y: number, c: string): void {
    x = Math.round(x) + this.ox
    y = Math.round(y) + this.oy
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
```

- [ ] **Step 4: Run the tests and see them pass**

```bash
rtk bun test ./web/facade.spec.ts ./web/painter.spec.ts
```

Expected: PASS, `34 pass 0 fail`.

Then the suite, once:

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, `885 pass 0 fail`.

- [ ] **Step 5: Commit**

```bash
rtk git add web/facade.spec.ts web/facade.ts web/painter.spec.ts web/sprites.ts
rtk git commit -m "feat(web): the facade of the floors under the shown one, and the street at its foot"
```

---

### Task 4: The facade layer of the page

**Files:**

- Modify: `web/facade.spec.ts`
- Modify: `web/facade.ts`
- Modify: `web/index.html`
- Modify: `web/main.ts`
- Modify: `web/style.css`

`facadeKey` is the string that says when the layer must be redrawn (dimensions, light, shown floor, window states). The page gets `<canvas id="facade">` inside `#room-wrap`, before `#room`, redrawn from `resize()`, from `floorChanged` and from the 100 ms tick when the key changes.

**Tests this task adds or rewrites:**

- it changes when a window of a floor under the shown one changes state, arrives or leaves
- it does not change for what the facade does not show
- it changes with the shown floor, a sleeping floor and a renamed repo

**Old tests that change, and why:** None.

- [ ] **Step 1: Write the failing tests**

Replace in `web/facade.spec.ts`:

```ts
import { ARM, bandTop, drawFacade, drawStreet, EDGES, facadeFloors, FLOOR_H, groundZ, lanePoint, laneLength, repoLabel, SIGN, SLAB, streetFits, windowCount, windowSlot, windowStates, type FacadeIn } from './facade'
```

with:

```ts
import { ARM, bandTop, drawFacade, drawStreet, EDGES, facadeFloors, facadeKey, FLOOR_H, groundZ, lanePoint, laneLength, repoLabel, SIGN, SLAB, streetFits, windowCount, windowSlot, windowStates, type FacadeIn } from './facade'
```

Replace in `web/facade.spec.ts`:

```ts
    expect(lanePoint(d, laneLength(d))).toEqual({ gx: RW + d, gy: -ARM, dx: 0, dy: -1 })
  })
})

```

with:

```ts
    expect(lanePoint(d, laneLength(d))).toEqual({ gx: RW + d, gy: -ARM, dx: 0, dy: -1 })
  })
})

describe('facadeKey', () => {
  const key = (shown: number, sessions: { floor: number; seat: number | null; status: 'working' | 'waiting_perm' | 'idle' | 'stale' }[], floors = floorsOf(4)): string => facadeKey(shown, floors, sessions)
  test('it changes when a window of a floor under the shown one changes state, arrives or leaves', () => {
    const base = key(3, [{ floor: 1, seat: 0, status: 'idle' }])
    expect(key(3, [{ floor: 1, seat: 0, status: 'working' }])).not.toBe(base)
    expect(key(3, [{ floor: 1, seat: 0, status: 'stale' }])).not.toBe(base)
    expect(key(3, [])).not.toBe(base)
    expect(key(3, [{ floor: 1, seat: 0, status: 'idle' }, { floor: 0, seat: 2, status: 'idle' }])).not.toBe(base)
  })
  test('it does not change for what the facade does not show', () => {
    const base = key(3, [{ floor: 1, seat: 0, status: 'working' }])
    expect(key(3, [{ floor: 1, seat: 0, status: 'waiting_perm' }])).toBe(base) // lit either way
    expect(key(3, [{ floor: 1, seat: 0, status: 'working' }, { floor: 3, seat: 1, status: 'working' }, { floor: 4, seat: 1, status: 'idle' }])).toBe(base)
  })
  test('it changes with the shown floor, a sleeping floor and a renamed repo', () => {
    expect(key(2, [])).not.toBe(key(3, []))
    expect(key(3, [], floorsOf(4, [2]))).not.toBe(key(3, []))
    expect(key(3, [], floorsOf(4).map((f) => (f.n === 1 ? { ...f, repo: 'other' } : f)))).not.toBe(key(3, []))
    expect(key(3, [], floorsOf(6))).toBe(key(3, []))
  })
})

```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/facade.spec.ts
```

Expected: FAIL, `0 pass 1 fail 1 error` for `./web/facade.spec.ts`. The spec cannot load or its new tests fail, and every failing test is a test this task adds or rewrites; the tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `web/facade.ts`:

```ts
  return true
}

```

with:

```ts
  return true
}

// What the facade shows, as a string: the floors under the shown one (number, repo, asleep) and the state of each of their windows. The page draws the facade again when it changes, never per frame.
export function facadeKey(shown: number, floors: readonly FloorInfo[], sessions: Iterable<FacadeSession>): string {
  const list = [...sessions].filter((s) => s.floor < shown)
  const below = floors.filter((f) => f.n < shown).sort((a, b) => a.n - b.n)
  return `${shown}|${below.map((f) => `${f.n}:${f.repo ?? ''}:${f.asleep ? 1 : 0}:${windowStates(list, f.n).map((w) => w[0]).join('')}`).join(',')}`
}

```

Replace in `web/index.html`:

```html
  <div id="room-wrap">
    <canvas id="room" aria-label="Isometric office of the Claude Code, Codex and Antigravity sessions on this machine"></canvas>
```

with:

```html
  <div id="room-wrap">
    <canvas id="facade" aria-hidden="true"></canvas>
    <canvas id="room" aria-label="Isometric office of the Claude Code, Codex and Antigravity sessions on this machine"></canvas>
```

Replace in `web/main.ts`:

```ts
import { Fades } from './fade'
import { drawIcon, iconFor } from './icons'
```

with:

```ts
import { Fades } from './fade'
import { drawFacade, drawStreet, facadeKey, SLIDE_PAD } from './facade'
import { drawIcon, iconFor } from './icons'
```

Replace in `web/main.ts`:

```ts
let skyRun = false
const rainCanvas = $<HTMLCanvasElement>('rain')
```

with:

```ts
let skyRun = false
// The facade and the street are drawn in the room's own pixels into a layer under the room, as wide as the page and as tall as its bottom: `ox` is where the room starts in it.
const facadeCanvas = $<HTMLCanvasElement>('facade')
const facadeCtx = facadeCanvas.getContext('2d')!
let facadePainter = new Painter(1, 1)
let facadeLast = ''
const rainCanvas = $<HTMLCanvasElement>('rain')
```

Replace in `web/main.ts`:

```ts
}
// The only time the sky is drawn per frame: the city follows the slide of the building.
```

with:

```ts
}
// Redrawn when the shown floor, the light, the page or a window of a floor under the shown one changes: never per frame, and nothing is done when the picture would be the same.
function paintFacade(force = false): void {
  const sw = stage.clientWidth, sh = stage.clientHeight
  const left = (sw - CANVAS_W * scale) / 2, top = (sh - CANVAS_H * scale) / 2
  const ox = Math.max(0, Math.ceil(left / scale)) + 1
  const w = ox + CANVAS_W + Math.max(0, Math.ceil((sw - left - CANVAS_W * scale) / scale)) + 1
  const bottom = Math.floor((sh - top) / scale)
  const h = Math.max(CANVAS_H, bottom) + SLIDE_PAD
  const key = `${w}|${h}|${ox}|${bottom}|${lightK}|${facadeKey(viewFloor, floors, sessions.values())}`
  if (!force && key === facadeLast) return
  facadeLast = key
  if (facadePainter.w !== w || facadePainter.h !== h) {
    facadePainter = new Painter(w, h)
    facadeCanvas.width = w
    facadeCanvas.height = h
  }
  facadeCanvas.style.left = `${-ox * scale}px`
  facadeCanvas.style.width = `${w * scale}px`
  facadeCanvas.style.height = `${h * scale}px`
  facadePainter.data.fill(0)
  drawStreet(facadePainter, { shown: viewFloor, light, ox, bottom })
  drawFacade(facadePainter, { shown: viewFloor, floors, sessions: sessions.values(), light, ox, bottom })
  facadeCtx.putImageData(new ImageData(facadePainter.data, w, h), 0, 0)
}

// The only time the sky is drawn per frame: the city follows the slide of the building.
```

Replace in `web/main.ts`:

```ts
function moveSky(slide: boolean): void {
```

with:

```ts
// The shown floor changed: the facade and the street are redrawn at once, and the city of the sky slides with the building, or jumps when nothing slides.
function floorChanged(slide: boolean): void {
  paintFacade()
```

Replace in `web/main.ts`:

```ts
  paintSky()
}
```

with:

```ts
  paintSky()
  paintFacade(true)
}
```

Replace in `web/main.ts`:

```ts
  moveSky(slide && !reduced)
```

with:

```ts
  floorChanged(slide && !reduced)
```

Replace in `web/main.ts`:

```ts
  scene.setView(v.n, !renumbered)
  moveSky(false)
}
```

with:

```ts
  scene.setView(v.n, !renumbered)
  floorChanged(false)
}
```

Replace in `web/main.ts`:

```ts
    moveSky(false)
```

with:

```ts
    floorChanged(false)
```

Replace in `web/main.ts`:

```ts
  tickLight()
  tickPhase()
```

with:

```ts
  tickLight()
  paintFacade()
  tickPhase()
```

Replace in `web/style.css`:

```css
#room { width: 100%; height: 100%; display: block; image-rendering: pixelated; image-rendering: crisp-edges; cursor: pointer; }
```

with:

```css
#facade { position: absolute; top: 0; display: block; pointer-events: none; image-rendering: pixelated; image-rendering: crisp-edges; }
#room { position: relative; width: 100%; height: 100%; display: block; image-rendering: pixelated; image-rendering: crisp-edges; cursor: pointer; }
```

- [ ] **Step 4: Run the tests and see them pass**

```bash
rtk bun test ./web/facade.spec.ts
```

Expected: PASS, `32 pass 0 fail`.

Then the suite, once:

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, `888 pass 0 fail`.

The page build loads `web/main.ts`, run it too:

```bash
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
```

Expected: `main.js` is written, no error.

- [ ] **Step 5: Commit**

```bash
rtk git add web/facade.spec.ts web/facade.ts web/index.html web/main.ts web/style.css
rtk git commit -m "feat(web): the facade layer of the page"
```

---

### Task 5: Passers-by and cars

**Files:**

- Create: `web/street.spec.ts`
- Create: `web/street.ts`
- Modify: `web/index.html`
- Modify: `web/main.ts`
- Modify: `web/style.css`

`web/street.ts` is the life of the street: a pure `streetAt(t, minutes, rainy)` of the real clock, the drawing of the people (umbrellas in rain or storm) and of the cars (headlights at night), `streetActive` and `StreetTick`, which says when the layer draws, clears once, or does nothing. The page gets `<canvas id="street">` between the facade and the room and ticks it only while the street is on the page.

**Tests this task adds or rewrites:**

- the same time gives the same passers-by and cars, and another time another street
- people walk both ways, on their own line of the pavement, and cars drive both ways, in their own lane
- the pavement and the road are where the lanes are
- people walk at about a cell a second and cars are faster
- there are more people by day than at night, and cars are rarer than people
- the rate follows the hour smoothly: no jump from a minute to the next
- umbrellas only in rain or storm
- nobody pops in: those who walk now were on their way before, and a newcomer starts at an end of the street
- a person is in the same place whenever you ask: a page that loads finds them where they are
- the hour of the start is the hour of the page minus the age: the same walker keeps their rate as the minutes go by
- the slots are the ones of the real clock
- a car has headlights at night and none by day
- the people and the cars of a state are what drawLife draws
- the painter offset is restored, and the street follows the shown floor down
- the layer is on while the street is on the page and motion is wanted
- it ticks while on, clears once when it leaves, and does nothing at all while off

**Old tests that change, and why:** None.

- [ ] **Step 1: Write the failing tests**

Create `web/street.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { lightAt } from './daycycle'
import { EDGES, laneLength } from './facade'
import { CANVAS_H, CANVAS_W } from './layout'
import { CAR_D, CAR_SLOT_MS, carRate, drawLife, PEOPLE_SLOT_MS, peopleRate, streetActive, StreetTick, streetAt, WALK_D } from './street'
import { Painter } from './sprites'

const T0 = 1_700_000_000_000
const DAY = 13 * 60
const NIGHT = 3 * 60
const opaque = (p: Painter): number => { let n = 0; for (let i = 3; i < p.data.length; i += 4) if ((p.data[i] as number) > 0) n++; return n }
const same = (a: Painter, b: Painter): boolean => a.data.every((v, i) => v === b.data[i])
// how many are on the street, summed over `n` instants spread over the time
const crowd = (minutes: number, rainy = false, n = 120): { people: number; cars: number } => {
  let people = 0, cars = 0
  for (let i = 0; i < n; i++) {
    const st = streetAt(T0 + i * 7_300, minutes, rainy)
    people += st.people.length
    cars += st.cars.length
  }
  return { people, cars }
}
const life = (t: number, minutes = DAY, weather: 'clear' | 'rain' | 'storm' | 'cloudy' = 'clear'): Painter => {
  const p = new Painter(CANVAS_W + 120, 420)
  drawLife(p, { shown: 0, light: lightAt(minutes), ox: 60, t, minutes, weather })
  return p
}

describe('street life', () => {
  test('the same time gives the same passers-by and cars, and another time another street', () => {
    expect(streetAt(T0, DAY, false)).toEqual(streetAt(T0, DAY, false))
    expect(streetAt(T0, DAY, false)).not.toEqual(streetAt(T0 + 20_000, DAY, false))
    expect(same(life(T0), life(T0))).toBe(true)
    expect(same(life(T0), life(T0 + 20_000))).toBe(false)
  })
  test('people walk both ways, on their own line of the pavement, and cars drive both ways, in their own lane', () => {
    const seen = { people: new Set<number>(), cars: new Set<number>() }
    for (let i = 0; i < 200; i++) {
      const st = streetAt(T0 + i * 5_000, DAY, false)
      for (const w of st.people) {
        seen.people.add(w.dir)
        expect(w.d).toBe(WALK_D[w.dir === 1 ? 0 : 1])
        expect(w.s).toBeGreaterThanOrEqual(0)
        expect(w.s).toBeLessThanOrEqual(laneLength(w.d))
      }
      for (const c of st.cars) {
        seen.cars.add(c.dir)
        expect(c.d).toBe(CAR_D[c.dir === 1 ? 0 : 1])
        expect(c.s).toBeGreaterThanOrEqual(0)
        expect(c.s).toBeLessThanOrEqual(laneLength(c.d))
      }
    }
    expect([...seen.people].sort()).toEqual([-1, 1])
    expect([...seen.cars].sort()).toEqual([-1, 1])
  })
  test('the pavement and the road are where the lanes are', () => {
    for (const d of WALK_D) { expect(d).toBeGreaterThan(EDGES[0]); expect(d).toBeLessThan(EDGES[1]) }
    for (const d of CAR_D) { expect(d).toBeGreaterThan(EDGES[2]); expect(d).toBeLessThan(EDGES[3]) }
  })
  test('people walk at about a cell a second and cars are faster', () => {
    const a = streetAt(T0, DAY, false), b = streetAt(T0 + 1000, DAY, false)
    const speed = (before: { id: number; s: number }[], after: { id: number; s: number }[]): number[] => before.flatMap((x) => { const y = after.find((z) => z.id === x.id); return y ? [Math.abs(y.s - x.s)] : [] })
    const walk = speed(a.people, b.people)
    expect(walk.length).toBeGreaterThan(3)
    for (const v of walk) { expect(v).toBeGreaterThan(0.75); expect(v).toBeLessThan(1.6) }
    const drive = speed(a.cars, b.cars)
    for (const v of drive) expect(v).toBeGreaterThan(2.9)
  })
  test('there are more people by day than at night, and cars are rarer than people', () => {
    const day = crowd(DAY), night = crowd(NIGHT)
    expect(day.people).toBeGreaterThan(night.people * 8)
    expect(day.cars).toBeGreaterThan(night.cars * 4)
    expect(day.cars).toBeLessThan(day.people / 2)
    expect(night.people).toBeLessThan(60)
    expect(peopleRate(DAY)).toBeGreaterThan(0.7)
    expect(peopleRate(NIGHT)).toBeLessThan(0.05)
    for (const m of [0, 180, 420, 720, 1080, 1320]) expect(carRate(m)).toBeLessThan(peopleRate(m))
  })
  test('the rate follows the hour smoothly: no jump from a minute to the next', () => {
    for (let m = 0; m < 1440; m++) expect(Math.abs(peopleRate(m + 1) - peopleRate(m))).toBeLessThan(0.02)
    expect(peopleRate(1440)).toBeCloseTo(peopleRate(0))
  })
  test('umbrellas only in rain or storm', () => {
    const withUmb = (rainy: boolean): number => { let n = 0; for (let i = 0; i < 80; i++) for (const w of streetAt(T0 + i * 4_100, DAY, rainy).people) if (w.umbrella !== null) n++; return n }
    expect(withUmb(false)).toBe(0)
    expect(withUmb(true)).toBeGreaterThan(40)
    expect(opaque(life(T0, DAY, 'rain'))).toBeGreaterThan(opaque(life(T0, DAY, 'clear')))
    expect(same(life(T0, DAY, 'rain'), life(T0, DAY, 'storm'))).toBe(true)
    expect(same(life(T0, DAY, 'cloudy'), life(T0, DAY, 'clear'))).toBe(true)
  })
  test('nobody pops in: those who walk now were on their way before, and a newcomer starts at an end of the street', () => {
    for (let i = 0; i < 60; i++) {
      const t = T0 + i * 3_700
      const now = streetAt(t, DAY, false)
      const before = streetAt(t - 2_000, DAY, false)
      for (const w of now.people) {
        const was = before.people.find((x) => x.id === w.id)
        if (was) continue
        const L = laneLength(w.d)
        expect(w.dir === 1 ? w.s : L - w.s).toBeLessThan(1.6 * 2.2) // born in the last two seconds: still at the end it came from
      }
    }
  })
  test('a person is in the same place whenever you ask: a page that loads finds them where they are', () => {
    const a = streetAt(T0 + 10_000, DAY, false)
    const b = streetAt(T0 + 10_000, DAY, false)
    expect(a.people.map((w) => w.s)).toEqual(b.people.map((w) => w.s))
    expect(a.people.length).toBeGreaterThan(2)
    // many are mid-street the moment the page opens
    expect(a.people.filter((w) => w.s > 3 && w.s < laneLength(w.d) - 3).length).toBeGreaterThan(2)
  })
  test('the hour of the start is the hour of the page minus the age: the same walker keeps their rate as the minutes go by', () => {
    const t = T0 + 33_000
    const at1 = streetAt(t, DAY, false).people.map((w) => w.id)
    const at2 = streetAt(t + 60_000, DAY + 1, false).people.map((w) => w.id)
    // whoever is on the street a minute later and was born before `t` was already there
    const lastSlot = Math.floor(t / PEOPLE_SLOT_MS)
    for (const id of at2.filter((i) => i <= lastSlot)) expect(at1).toContain(id)
  })
  test('the slots are the ones of the real clock', () => {
    expect(PEOPLE_SLOT_MS).toBe(3000)
    expect(CAR_SLOT_MS).toBe(6000)
  })
  test('a car has headlights at night and none by day', () => {
    const count = (p: Painter, r: number, g: number, b: number): number => { let n = 0; for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === r && p.data[i + 1] === g && p.data[i + 2] === b && p.data[i + 3] === 255) n++; return n }
    let t = T0
    while (streetAt(t, 20 * 60, false).cars.length === 0) t += 1_000
    expect(count(life(t, 20 * 60), 0xff, 0x3b, 0x30) + count(life(t, 20 * 60), 0xff, 0xf3, 0xa0)).toBeGreaterThan(0)
    t = T0
    while (streetAt(t, DAY, false).cars.length === 0) t += 1_000
    expect(count(life(t, DAY), 0xff, 0xf3, 0xa0)).toBe(0)
  })
  test('the people and the cars of a state are what drawLife draws', () => {
    const p = new Painter(CANVAS_W + 120, 420)
    const n = drawLife(p, { shown: 0, light: lightAt(DAY), ox: 60, t: T0, minutes: DAY, weather: 'clear' })
    const st = streetAt(T0, DAY, false)
    expect(n).toBe(st.people.length + st.cars.length)
    expect(opaque(p)).toBeGreaterThan(0)
  })
  test('the painter offset is restored, and the street follows the shown floor down', () => {
    const p = new Painter(CANVAS_W + 120, 600)
    p.ox = 3
    drawLife(p, { shown: 1, light: lightAt(DAY), ox: 60, t: T0, minutes: DAY, weather: 'clear' })
    expect([p.ox, p.oy]).toEqual([3, 0])
    const top = (q: Painter): number => { for (let y = 0; y < q.h; y++) for (let x = 0; x < q.w; x++) if ((q.data[(y * q.w + x) * 4 + 3] as number) > 0) return y; return -1 }
    const a = new Painter(CANVAS_W + 120, 600), b = new Painter(CANVAS_W + 120, 600)
    drawLife(a, { shown: 0, light: lightAt(DAY), ox: 60, t: T0, minutes: DAY, weather: 'clear' })
    drawLife(b, { shown: 1, light: lightAt(DAY), ox: 60, t: T0, minutes: DAY, weather: 'clear' })
    expect(top(b) - top(a)).toBe(52)
  })
})

describe('street layer', () => {
  test('the layer is on while the street is on the page and motion is wanted', () => {
    expect(streetActive(0, CANVAS_H + 44, false)).toBe(true)
    expect(streetActive(1, CANVAS_H + 44, false)).toBe(true)
    expect(streetActive(4, CANVAS_H + 44, false)).toBe(false)
    expect(streetActive(0, CANVAS_H + 44, true)).toBe(false)
  })
  test('it ticks while on, clears once when it leaves, and does nothing at all while off', () => {
    const t = new StreetTick()
    expect(t.next(false)).toBe('idle')
    expect(t.next(false)).toBe('idle')
    expect(t.next(true)).toBe('draw')
    expect(t.next(true)).toBe('draw')
    expect(t.next(false)).toBe('clear')
    expect(t.next(false)).toBe('idle')
    expect(t.next(true)).toBe('draw')
  })
})
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/street.spec.ts
```

Expected: FAIL, `0 pass 1 fail 1 error` for `./web/street.spec.ts`. The spec cannot load or its new tests fail, and every failing test is a test this task adds or rewrites; the tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `web/index.html`:

```html
    <canvas id="facade" aria-hidden="true"></canvas>
    <canvas id="room" aria-label="Isometric office of the Claude Code, Codex and Antigravity sessions on this machine"></canvas>
```

with:

```html
    <canvas id="facade" aria-hidden="true"></canvas>
    <canvas id="street" aria-hidden="true"></canvas>
    <canvas id="room" aria-label="Isometric office of the Claude Code, Codex and Antigravity sessions on this machine"></canvas>
```

Replace in `web/main.ts`:

```ts
import { labelVisible, pickHit } from './labels'
import { fitScale } from './iso'
```

with:

```ts
import { labelVisible, pickHit } from './labels'
import { drawLife, streetActive, StreetTick } from './street'
import { fitScale } from './iso'
```

Replace in `web/main.ts`:

```ts
let facadeLast = ''
const rainCanvas = $<HTMLCanvasElement>('rain')
```

with:

```ts
let facadeLast = ''
// The street life (passers-by, cars) has its own layer of the same size, between the facade and the room.
const streetCanvas = $<HTMLCanvasElement>('street')
const streetCtx = streetCanvas.getContext('2d')!
let streetPainter = new Painter(1, 1)
const streetTick = new StreetTick()
let layer = { w: 1, h: 1, ox: 0, bottom: 0 } // the size of the two layers, where the room starts in them and where the page ends
const rainCanvas = $<HTMLCanvasElement>('rain')
```

Replace in `web/main.ts`:

```ts
  facadeLast = key
  if (facadePainter.w !== w || facadePainter.h !== h) {
```

with:

```ts
  facadeLast = key
  layer = { w, h, ox, bottom }
  if (facadePainter.w !== w || facadePainter.h !== h) {
```

Replace in `web/main.ts`:

```ts
    facadeCanvas.width = w
    facadeCanvas.height = h
```

with:

```ts
    streetPainter = new Painter(w, h)
    for (const c of [facadeCanvas, streetCanvas]) {
      c.width = w
      c.height = h
    }
  }
  for (const c of [facadeCanvas, streetCanvas]) {
    c.style.left = `${-ox * scale}px`
    c.style.width = `${w * scale}px`
    c.style.height = `${h * scale}px`
```

Replace in `web/main.ts`:

```ts
  }
  facadeCanvas.style.left = `${-ox * scale}px`
  facadeCanvas.style.width = `${w * scale}px`
  facadeCanvas.style.height = `${h * scale}px`
```

with:

```ts
  }
```

Replace in `web/main.ts`:

```ts
}

// The only time the sky is drawn per frame: the city follows the slide of the building.
```

with:

```ts
}

// The passers-by and the cars: drawn every tick while the street is on the page, cleared once when it leaves, never touched otherwise (and never drawn with reduced motion).
function tickStreet(): void {
  const todo = streetTick.next(streetActive(viewFloor, layer.bottom, reduced))
  if (todo === 'idle') return
  streetPainter.data.fill(0)
  if (todo === 'draw') drawLife(streetPainter, { shown: viewFloor, light, ox: layer.ox, t: Date.now(), minutes: minutesNow(), weather: skyKind })
  streetCtx.putImageData(new ImageData(streetPainter.data, layer.w, layer.h), 0, 0)
}

// The only time the sky is drawn per frame: the city follows the slide of the building.
```

Replace in `web/main.ts`:

```ts
  paintFacade()
  tickPhase()
```

with:

```ts
  paintFacade()
  tickStreet()
  tickPhase()
```

Create `web/street.ts`:

```ts
// The life of the street: passers-by on the pavement, cars on the road. Everything is a pure function of the real time: who passes and where they are comes from seeds on slots of the real clock, never from a live random source,
// so two tabs show the same street, a page that loads finds everybody already on their way, and the specs are reproducible.
import { fnv1a } from '../shared/hash'
import { mixHex, type Light } from './daycycle'
import { EDGES, groundZ, lanePoint, laneLength, mulHex, streetFits } from './facade'
import { glow } from './light'
import { at } from './proj'
import { INK, type Painter } from './sprites'
import type { WeatherKind } from './weather'

export const PEOPLE_SLOT_MS = 3000 // a passer-by may start every slot
export const CAR_SLOT_MS = 6000
export const WALK_D = [EDGES[1] - 0.7, EDGES[1] - 0.3] as const // the two lines people walk on, one for each way, on the kerb side of the pavement: their heads stay clear of the slab of the hall
export const CAR_D = [EDGES[2] + 0.25 * (EDGES[3] - EDGES[2]), EDGES[2] + 0.75 * (EDGES[3] - EDGES[2])] as const // the two lanes of the road

// The share of slots that start somebody, by the hour: a passer-by every few seconds by day, almost nobody in the middle of the night. Linear between the hours.
const PEOPLE_BY_HOUR = [0.03, 0.02, 0.02, 0.02, 0.03, 0.08, 0.25, 0.6, 0.8, 0.85, 0.85, 0.85, 0.9, 0.85, 0.85, 0.85, 0.85, 0.85, 0.7, 0.5, 0.35, 0.25, 0.12, 0.06]
const CARS_BY_HOUR = [0.02, 0.01, 0.01, 0.01, 0.02, 0.06, 0.2, 0.5, 0.6, 0.45, 0.4, 0.4, 0.5, 0.4, 0.4, 0.45, 0.55, 0.6, 0.5, 0.35, 0.25, 0.15, 0.08, 0.04]
const byHour = (table: readonly number[], minutes: number): number => {
  const m = ((minutes % 1440) + 1440) % 1440
  const h = Math.floor(m / 60), k = (m % 60) / 60
  return (table[h] as number) * (1 - k) + (table[(h + 1) % 24] as number) * k
}
export const peopleRate = (minutes: number): number => byHour(PEOPLE_BY_HOUR, minutes)
export const carRate = (minutes: number): number => byHour(CARS_BY_HOUR, minutes)

const SKIN = ['#f3cfa6', '#d9a06e', '#9a6440', '#f0c094']
const HAIR = ['#2b1d14', '#e8c547', '#7a4bd1', '#c2452d', '#eeeeee', '#3b2a20', '#1f6fb2', '#e07bd1']
const SHIRT = ['#e64c3c', '#3d7be0', '#3cb371', '#f4c430', '#8a5cc4', '#ff8c2b', '#2ec4b6', '#e07bd1']
const PANTS = ['#2c3a5a', '#3b3b46', '#5a4a3a', '#27403a']
const UMBRELLA = ['#e64c3c', '#3d7be0', '#f4c430', '#2c3a5a', '#8a5cc4', '#3cb371']
const CARS = ['#e64c3c', '#3d7be0', '#f4c430', '#3cb371', '#eeeeee', '#2c3a5a', '#ff8c2b', '#8a5cc4']

export type Person = { id: number; d: number; s: number; dir: 1 | -1; skin: string; hair: string; shirt: string; pants: string; umbrella: string | null; stride: number }
export type Car = { id: number; d: number; s: number; dir: 1 | -1; color: string; model: 0 | 1 | 2 }
export type StreetState = { people: Person[]; cars: Car[] }

const unit = (h: number): number => (h % 10_000) / 10_000
const pick = <T>(list: readonly T[], h: number): T => list[h % list.length] as T

// Somebody born in a slot is there while their walk lasts: the slots before `t` that can still hold a walker are looked at, a walker is at its start plus its speed times its age.
// The hour of the start is the hour of the page minus the age, so the rate a walker was born under never changes while they walk.
function along<T>(t: number, minutes: number, slotMs: number, rate: (m: number) => number, salt: string, length: (d: number) => number, make: (k: number, h: (n: string) => number) => { d: number; v: number; dir: 1 | -1; extra: T }): { k: number; d: number; s: number; dir: 1 | -1; extra: T }[] {
  const out: { k: number; d: number; s: number; dir: 1 | -1; extra: T }[] = []
  const last = Math.floor(t / slotMs)
  const reach = Math.ceil(length(0) / 0.8 / (slotMs / 1000)) + 1 // the slowest walker takes this many slots to cross
  for (let k = last; k > last - reach; k--) {
    const h = (n: string): number => fnv1a(`street:${salt}:${k}:${n}`)
    const born = k * slotMs
    if (unit(h('on')) >= rate(minutes - (t - born) / 60_000)) continue
    const m = make(k, h)
    const s0 = m.dir === 1 ? 0 : length(m.d)
    const s = s0 + (m.dir * m.v * (t - born)) / 1000
    if (s < 0 || s > length(m.d)) continue
    out.push({ k, d: m.d, s, dir: m.dir, extra: m.extra })
  }
  return out
}

export function streetAt(t: number, minutes: number, rainy: boolean): StreetState {
  const people = along(t, minutes, PEOPLE_SLOT_MS, peopleRate, 'p', laneLength, (k, h) => {
    const dir: 1 | -1 = h('dir') % 2 === 0 ? 1 : -1
    return { d: WALK_D[dir === 1 ? 0 : 1], v: 0.8 + unit(h('v')) * 0.7, dir, extra: { skin: pick(SKIN, h('skin')), hair: pick(HAIR, h('hair')), shirt: pick(SHIRT, h('shirt')), pants: pick(PANTS, h('pants')), umbrella: rainy ? pick(UMBRELLA, h('umb')) : null, phase: h('phase') % 4 } }
  }).map((w): Person => ({ id: w.k, d: w.d, s: w.s, dir: w.dir, skin: w.extra.skin, hair: w.extra.hair, shirt: w.extra.shirt, pants: w.extra.pants, umbrella: w.extra.umbrella, stride: Math.floor((w.s * 2 + w.extra.phase) % 2) }))
  const cars = along(t, minutes, CAR_SLOT_MS, carRate, 'c', laneLength, (k, h) => {
    const dir: 1 | -1 = h('dir') % 2 === 0 ? 1 : -1
    return { d: CAR_D[dir === 1 ? 0 : 1], v: 3 + unit(h('v')) * 1.5, dir, extra: { color: pick(CARS, h('color')), model: (h('model') % 3) as 0 | 1 | 2 } }
  }).map((w): Car => ({ id: w.k, d: w.d, s: w.s, dir: w.dir, color: w.extra.color, model: w.extra.model }))
  return { people, cars }
}

// ---------- drawing ----------
// Six columns by thirteen rows, h hair, s skin, e eyes, t shirt, p pants, b shoes; two frames of legs.
const FRONT = ['..hh..', '.hhhh.', '.ssss.', '.sess.', '..ss..', '.tttt.', 'tttttt', '.tttt.', '.tttt.', '.pppp.']
const BACK = ['..hh..', '.hhhh.', '.hhhh.', '.hhhh.', '..ss..', '.tttt.', 'tttttt', '.tttt.', '.tttt.', '.pppp.']
const LEGS = [['.p..p.', '.p..p.', '.b..b.'], ['..pp..', '..pp..', '..bb..']]

function person(p: Painter, who: Person, light: Light): { depth: number; draw: () => void } {
  const lane = lanePoint(who.d, who.s)
  const front = (lane.dx * who.dir > 0 || lane.dy * who.dir > 0) // walking towards the viewer: down on the screen
  const [x0, y0] = at(lane.gx, lane.gy, 0)
  const m = light.mul
  return {
    depth: lane.gx + lane.gy,
    draw: () => {
      const pal: Record<string, string> = { h: mulHex(who.hair, m), s: mulHex(who.skin, m), e: INK, t: mulHex(who.shirt, m), p: mulHex(who.pants, m), b: INK }
      const rows = [...(front ? FRONT : BACK), ...(LEGS[who.stride] as string[])]
      const x = Math.round(x0) - 3, y = Math.round(y0) - rows.length
      rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== '.') p.px(x + i, y + j, pal[r[i] as string] as string) })
      if (who.umbrella !== null) {
        const c = mulHex(who.umbrella, m)
        p.rect(x - 1, y - 3, 9, 1, c)
        p.rect(x - 3, y - 2, 13, 1, c)
        p.rect(x - 4, y - 1, 15, 1, c)
        p.line(x + 6, y - 1, x + 6, y + 6, INK) // held in the hand, beside the head
      }
    },
  }
}

// Three models: a sedan, a hatchback and a van, drawn as boxes lying along the way, so the same drawing serves the two arms of the road.
const MODELS = [{ len: 1.8, cabin: [0.45, 0.8], h: 3.5, ch: 3 }, { len: 1.4, cabin: [0.15, 0.95], h: 3.5, ch: 3.5 }, { len: 2.1, cabin: [0.05, 1], h: 6, ch: 2 }] as const

function car(p: Painter, c: Car, light: Light): { depth: number; draw: () => void } {
  const lane = lanePoint(c.d, c.s)
  const md = MODELS[c.model]
  const along = lane.dx !== 0
  const w = 0.85
  const gx = lane.gx - (along ? md.len / 2 : w / 2), gy = lane.gy - (along ? w / 2 : md.len / 2)
  const bw = along ? md.len : w, bd = along ? w : md.len
  const m = light.mul
  const night = light.night
  const top = mulHex(c.color, m), left = mulHex(mixHex(c.color, '#000000', 0.2), m), right = mulHex(mixHex(c.color, '#000000', 0.35), m)
  const glass = [mulHex(mixHex('#bfe8f6', '#0e1a30', night), m), mulHex(mixHex('#8dc4da', '#0a1426', night), m)]
  return {
    depth: lane.gx + lane.gy,
    draw: () => {
      p.box(gx + 0.1, gy + 0.1, bw - 0.2, bd - 0.2, 0, 1.5, '#23252e', '#23252e', '#181a22') // the wheels and the floor of the car
      p.box(gx, gy, bw, bd, 1.5, md.h, top, left, right)
      const [a, b] = md.cabin
      const cx = along ? gx + md.len * a : gx + 0.1, cw = along ? md.len * (b - a) : w - 0.2
      const cy = along ? gy + 0.1 : gy + md.len * a, cd = along ? w - 0.2 : md.len * (b - a)
      p.box(cx, cy, cw, cd, 1.5 + md.h, md.ch, top, glass[0] as string, glass[1] as string)
      if (night > 0.3) {
        // the visible end is the front when the car comes towards the viewer: head lights, or the red lights of its back
        const forward = (lane.dx > 0 || lane.dy > 0 ? 1 : -1) * c.dir > 0
        const ex = along ? gx + bw : gx, ey = along ? gy : gy + bd
        for (const k of [0.2, 0.65]) {
          const [x, y] = along ? at(ex, ey + k, 3.5) : at(ex + k, ey, 3.5)
          p.rect(Math.round(x), Math.round(y), 2, 1, forward ? '#fff3a0' : '#ff3b30')
          if (forward) glow(p, x + 1, y + 2, 9, 5, '#fff3a0', 0.3 * night)
        }
      }
    },
  }
}

export type LifeIn = { shown: number; light: Light; ox: number; t: number; minutes: number; weather: WeatherKind }

// Draws the passers-by and the cars of the street at the foot of the building into a layer that is cleared by the caller. Returns how many it drew.
export function drawLife(p: Painter, o: LifeIn): number {
  const st = streetAt(o.t, o.minutes, o.weather === 'rain' || o.weather === 'storm')
  const items = [...st.people.map((w) => person(p, w, o.light)), ...st.cars.map((c) => car(p, c, o.light))]
  const keepX = p.ox, keepY = p.oy
  p.ox = o.ox
  p.oy = -groundZ(o.shown)
  items.sort((a, b) => a.depth - b.depth).forEach((i) => i.draw())
  p.ox = keepX
  p.oy = keepY
  return items.length
}

// The layer is on while the street is on the page and the user wants motion; a still street (reduced motion) is only the fixed part, drawn with the facade.
export const streetActive = (shown: number, bottom: number, reduced: boolean): boolean => !reduced && streetFits(shown, bottom)

// What the page does at a tick: draw while the street is on the page, clear once when it leaves, do nothing at all in between.
export class StreetTick {
  private on = false

  next(active: boolean): 'draw' | 'clear' | 'idle' {
    if (active) {
      this.on = true
      return 'draw'
    }
    if (!this.on) return 'idle'
    this.on = false
    return 'clear'
  }
}
```

Replace in `web/style.css`:

```css
#facade { position: absolute; top: 0; display: block; pointer-events: none; image-rendering: pixelated; image-rendering: crisp-edges; }
```

with:

```css
#facade, #street { position: absolute; top: 0; display: block; pointer-events: none; image-rendering: pixelated; image-rendering: crisp-edges; }
```

- [ ] **Step 4: Run the tests and see them pass**

```bash
rtk bun test ./web/street.spec.ts
```

Expected: PASS, `16 pass 0 fail`.

Then the suite, once:

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, `904 pass 0 fail`.

The page build loads `web/main.ts`, run it too:

```bash
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
```

Expected: `main.js` is written, no error.

- [ ] **Step 5: Commit**

```bash
rtk git add web/index.html web/main.ts web/street.spec.ts web/street.ts web/style.css
rtk git commit -m "feat(web): passers-by and cars in the street, from the real time"
```

---

### Task 6: Holds: an avatar waits in the lift

**Files:**

- Modify: `web/scene.spec.ts`
- Modify: `web/scene.ts`
- Modify: `web/sprites.ts`

`Scene.hold(ids, until, mono)` keeps avatars inside the lift: not drawn, not planned, not walking, and their subagents with them. A hold ends at `until`, at the cap (`HOLD_CAP_MS`) or at `setView`; the avatar then comes out of the lift and walks to its place as on a live arrival.

**Tests this task adds or rewrites:**

- a held avatar stays in the lift: not walking, not planned, until the hold is over, then it walks out to its desk
- a hold never outlasts its cap
- showing another floor ends every hold: the avatar is out of the lift and on its way to its desk
- a held session is not planned: its tool sends nobody anywhere until the hold is over

**Old tests that change, and why:** None.

- [ ] **Step 1: Write the failing tests**

Replace in `web/scene.spec.ts`:

```ts
import { BOOK_MS, STARTLE_MS, FLIGHT_MS, route, RUN, Scene, SPEED, type Actor, type Helper, type PlanFn } from './scene'
```

with:

```ts
import { BOOK_MS, HOLD_CAP_MS, STARTLE_MS, FLIGHT_MS, route, RUN, Scene, SPEED, type Actor, type Helper, type PlanFn } from './scene'
```

Replace in `web/scene.spec.ts`:

```ts
    run(sc, m, 300)
    expect(a.place).toBe('meeting')
  })
})

```

with:

```ts
    run(sc, m, 300)
    expect(a.place).toBe('meeting')
  })
})

describe('holds', () => {
  test('a held avatar stays in the lift: not walking, not planned, until the hold is over, then it walks out to its desk', () => {
    const { sc, m } = liveWith({}, sv(1, 0), sv(2, 1))
    sc.hold([1], now + 3000, now)
    const a = sc.actors.get(1)!
    const b = sc.actors.get(2)!
    const before = { ...a.pos }
    run(sc, m, 2000)
    expect(sc.held(1)).toBe(true)
    expect(a.pos).toEqual(before)
    expect(b.path.length === 0 || b.pos.gx !== LIFT_POS.gx || b.pos.gy !== LIFT_POS.gy).toBe(true)
    run(sc, m, 1200)
    expect(sc.held(1)).toBe(false)
    expect(Math.abs(a.pos.gx - LIFT_POS.gx) + Math.abs(a.pos.gy - LIFT_POS.gy)).toBeLessThan(1) // it has just come out of the lift
    until(sc, m, () => a.path.length === 0 && a.pos.gx === a.home.gx && a.pos.gy === a.home.gy)
    expect(a.place).toBe('desk')
  })
  test('a hold never outlasts its cap', () => {
    const { sc, m } = liveWith({}, sv(1, 0))
    sc.hold([1], now + 1_000_000, now)
    run(sc, m, HOLD_CAP_MS - 100)
    expect(sc.held(1)).toBe(true)
    run(sc, m, 300)
    expect(sc.held(1)).toBe(false)
  })
  test('showing another floor ends every hold: the avatar is out of the lift and on its way to its desk', () => {
    const { sc } = liveWith({}, sv(1, 0))
    sc.hold([1], now + 4000, now)
    sc.setView(1)
    const a = sc.actors.get(1)!
    expect(sc.held(1)).toBe(false)
    expect(a.pos).toEqual(LIFT_POS)
    expect(a.path.length).toBeGreaterThan(0)
  })
  test('a held session is not planned: its tool sends nobody anywhere until the hold is over', () => {
    const { sc, m } = world(working(1, 0, 'Read'))
    sc.hold([1], now + 3000, now)
    const a = sc.actors.get(1)!
    run(sc, m, 2500)
    expect(a.place).toBe('desk')
    expect(a.path).toEqual([])
  })
})

```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: FAIL, `0 pass 1 fail 1 error` for `./web/scene.spec.ts`. The spec cannot load or its new tests fail, and every failing test is a test this task adds or rewrites; the tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `web/scene.ts`:

```ts
export const BOOK_MS = 1500 // taking a book from the shelf, or putting it back, takes this long
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)
```

with:

```ts
export const BOOK_MS = 1500 // taking a book from the shelf, or putting it back, takes this long
export const HOLD_CAP_MS = 5000 // no hold lasts longer than this, whatever asked for it
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)
```

Replace in `web/scene.ts`:

```ts
  private metRepo = new Map<number, string>() // id -> the repo of the session when its meeting got a room: a floor change within it is a renumber
  private snap = false // an instant sync is pending its first tick: the meetings and the idle places it finds are joined directly, with no walk and no ride
```

with:

```ts
  private metRepo = new Map<number, string>() // id -> the repo of the session when its meeting got a room: a floor change within it is a renumber
  private holds = new Map<number, number>() // id -> the clock time (mono) until which its avatar is not on the floor (it waits in the lift while the floor is built)
  private snap = false // an instant sync is pending its first tick: the meetings and the idle places it finds are joined directly, with no walk and no ride
```

Replace in `web/scene.ts`:

```ts
  tick(sessions: ReadonlyMap<number, SessionView>, wall: number, mono: number = wall): void {
    this.syncHelpers(sessions.values())
```

with:

```ts
  tick(sessions: ReadonlyMap<number, SessionView>, wall: number, mono: number = wall): void {
    this.releaseHolds(mono)
    this.syncHelpers(sessions.values())
```

Replace in `web/scene.ts`:

```ts
      if (a.leaving || a.riding !== null || !s) continue
```

with:

```ts
      if (a.leaving || a.riding !== null || !s || this.holds.has(a.id)) continue
```

Replace in `web/scene.ts`:

```ts
      if (h.leaving || h.riding !== null || !s || !ag) continue
```

with:

```ts
      if (h.leaving || h.riding !== null || !s || !ag || this.holds.has(h.id)) continue
```

Replace in `web/scene.ts`:

```ts
    for (const a of [...this.actors.values()]) {
      this.advance(a, a.run ? d * RUN : d)
```

with:

```ts
    for (const a of [...this.actors.values()]) {
      if (this.holds.has(a.id)) continue
      this.advance(a, a.run ? d * RUN : d)
```

Replace in `web/scene.ts`:

```ts
    for (const [key, h] of [...this.helpers]) {
      this.advance(h, d)
```

with:

```ts
    for (const [key, h] of [...this.helpers]) {
      if (this.holds.has(h.id)) continue
      this.advance(h, d)
```

Replace in `web/scene.ts`:

```ts
  }

  addFlight(from: GridPt, to: GridPt, now: number, fromFloor = 0, toFloor = fromFloor): void {
```

with:

```ts
  }

  // The avatars of these sessions are kept off the floor until `until` (the clock of the ticks): they are in the lift, not drawn, not planned, not walking.
  // The guard is a cap on the wait: a hold never outlasts `cap` ms, whatever asked for it.
  hold(ids: Iterable<number>, until: number, mono: number, cap = HOLD_CAP_MS): void {
    const end = Math.min(until, mono + cap)
    for (const id of ids) this.holds.set(id, end)
  }

  held(id: number): boolean {
    return this.holds.has(id)
  }

  // A hold that is over: the avatar comes out of the lift and walks to its place, like one that has just arrived.
  private releaseHolds(mono: number): void {
    for (const [id, until] of [...this.holds]) {
      if (until > mono) continue
      this.endHold(id)
    }
  }

  private endHold(id: number): void {
    this.holds.delete(id)
    const a = this.actors.get(id)
    if (!a || a.leaving) return
    a.pos = { ...LIFT_POS }
    a.path = route(LIFT_POS, a.home, a.floor)
    a.target = a.home
  }

  addFlight(from: GridPt, to: GridPt, now: number, fromFloor = 0, toFloor = fromFloor): void {
```

Replace in `web/scene.ts`:

```ts
  setView(floor: number, settle = true): void {
    this.view = floor
```

with:

```ts
  setView(floor: number, settle = true): void {
    for (const id of [...this.holds.keys()]) this.endHold(id) // another floor on screen: the builders are done, everybody is where they belong
    this.view = floor
```

Replace in `web/sprites.ts`:

```ts
    if (!s || s.seat === null || a.path.length > 0 || a.leaving || a.floor !== floor) continue
```

with:

```ts
    if (!s || s.seat === null || a.path.length > 0 || a.leaving || a.floor !== floor || scene.held(a.id)) continue
```

Replace in `web/sprites.ts`:

```ts
    if (a.floor !== floor) continue
```

with:

```ts
    if (a.floor !== floor || scene.held(a.id)) continue
```

Replace in `web/sprites.ts`:

```ts
    if (h.floor !== floor) continue
```

with:

```ts
    if (h.floor !== floor || scene.held(h.id)) continue
```

- [ ] **Step 4: Run the tests and see them pass**

```bash
rtk bun test ./web/scene.spec.ts
```

Expected: PASS, `161 pass 0 fail`.

Then the suite, once:

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, `908 pass 0 fail`.

- [ ] **Step 5: Commit**

```bash
rtk git add web/scene.spec.ts web/scene.ts web/sprites.ts
rtk git commit -m "feat(web): hold avatars in the lift while their floor is built"
```

---

### Task 7: The scene keeps the tables of each island

**Files:**

- Modify: `web/scene.ts`
- Modify: `web/sprites.spec.ts`
- Modify: `web/sprites.ts`

`Scene.tableState(floor, island, table, used)` is what a scene keeps, or the data when it keeps nothing (`set` with a seated session, `absent` without). `drawFrame` draws the desks, the rug and the shadow mask from it. The islands no longer fade: `Fades` stays for the second meeting room.

**Tests this task adds or rewrites:**

- an island is no longer faded: it is there at once when its session comes, and gone at once when it goes
- without a scene the state follows the data: set with a seated session, absent without
- a kept table wins over the data, until it is dropped
- a table kept set on an empty island is drawn, with the rug of its island
- a table that is absent, carried in or carried away is not drawn, even on a used island: the three look the same, and not like the island set
- the rug goes with the last table: one table set keeps it, none removes it

**Old tests that change, and why:** The two island tests of the `fades` block of `web/sprites.spec.ts` (a second island fades in, an island that goes fades out) are replaced by one test that says an island is there at once when its session comes and gone at once when it goes. The two others of the block (first frame, reset) are unchanged.

- [ ] **Step 1: Write the failing tests**

Replace in `web/sprites.spec.ts`:

```ts
  test('a second island fades in over FADE_MS, then it is drawn as it is', () => {
```

with:

```ts
  test('an island is no longer faded: it is there at once when its session comes, and gone at once when it goes', () => {
```

Replace in `web/sprites.spec.ts`:

```ts
    const mid = frame(two, 1000 + FADE_MS / 2, f)
    expect(mid.data).not.toEqual(frame(two, 1000 + FADE_MS / 2, undefined).data)
    expect(mid.data).not.toEqual(frame(one, 1000 + FADE_MS / 2, undefined).data)
    expect(frame(two, 1000 + FADE_MS * 2, f).data).toEqual(frame(two, 1000 + FADE_MS * 2, undefined).data)
  })
  test('an island that goes fades out, then it is gone', () => {
    const f = new Fades()
    frame(two, 1000, f)
    expect(frame(one, 1000 + FADE_MS / 2, f).data).not.toEqual(frame(one, 1000 + FADE_MS / 2, undefined).data)
    expect(frame(one, 1000 + FADE_MS * 2, f).data).toEqual(frame(one, 1000 + FADE_MS * 2, undefined).data)
```

with:

```ts
    expect(frame(two, 1000 + FADE_MS / 2, f).data).toEqual(frame(two, 1000 + FADE_MS / 2, undefined).data)
    expect(frame(one, 1000 + FADE_MS, f).data).toEqual(frame(one, 1000 + FADE_MS, undefined).data)
```

Replace in `web/sprites.spec.ts`:

```ts
    expect(sig(p.data)).not.toBe(sig(still.data))
  })
})

```

with:

```ts
    expect(sig(p.data)).not.toBe(sig(still.data))
  })
})

describe('kept tables', () => {
  const frame = (list: SessionView[], keep: (sc: Scene) => void = () => undefined): Painter => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    const sc = new Scene()
    const m = new Map(list.map((x) => [x.id, x]))
    sc.sync(m.values(), true)
    keep(sc)
    drawRoom(p)
    drawFrame(p, sc, m, 0, new Map())
    return p
  }
  const same = (a: Painter, b: Painter): boolean => a.data.every((v, i) => v === b.data[i])
  const one = [sv(1, 0, { repo: 'r' })]
  const none: SessionView[] = []
  test('without a scene the state follows the data: set with a seated session, absent without', () => {
    const sc = new Scene()
    expect(sc.tableState(1, 0, 0, true)).toBe('set')
    expect(sc.tableState(1, 0, 0, false)).toBe('absent')
  })
  test('a kept table wins over the data, until it is dropped', () => {
    const sc = new Scene()
    sc.keepTable(1, 0, 0, 'set')
    expect(sc.tableState(1, 0, 0, false)).toBe('set')
    expect(sc.tableState(1, 0, 1, false)).toBe('absent')
    sc.keepTable(1, 0, 0, null)
    expect(sc.tableState(1, 0, 0, false)).toBe('absent')
  })
  test('a table kept set on an empty island is drawn, with the rug of its island', () => {
    const kept = frame(none, (sc) => sc.keepTable(0, 0, 0, 'set'))
    expect(same(kept, frame(none))).toBe(false)
    expect(same(kept, frame(one))).toBe(false) // one table, not the two of a used island
  })
  const gone = (state: 'absent' | 'in' | 'out') => frame(one, (sc) => { sc.keepTable(0, 0, 0, state); sc.keepTable(0, 0, 1, state) })
  test('a table that is absent, carried in or carried away is not drawn, even on a used island: the three look the same, and not like the island set', () => {
    expect(same(gone('absent'), gone('in'))).toBe(true)
    expect(same(gone('absent'), gone('out'))).toBe(true)
    expect(same(gone('absent'), frame(one))).toBe(false)
  })
  test('the rug goes with the last table: one table set keeps it, none removes it', () => {
    const rug = rugColor('r')
    const count = (p: Painter): number => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(rug.slice(i, i + 2), 16))
      let n = 0
      for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === r && p.data[i + 1] === g && p.data[i + 2] === b) n++
      return n
    }
    const half = frame(one, (sc) => sc.keepTable(0, 0, 1, 'absent'))
    expect(count(frame(one))).toBeGreaterThan(200)
    expect(count(half)).toBeGreaterThanOrEqual(count(frame(one))) // less desk on it
    expect(count(gone('absent'))).toBe(0)
  })
})

```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/sprites.spec.ts
```

Expected: FAIL, `81 pass 6 fail` for `./web/sprites.spec.ts`. The spec cannot load or its new tests fail, and every failing test is a test this task adds or rewrites; the tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `web/scene.ts`:

```ts
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)

export type Walker = { pos: GridPt; path: GridPt[]; target: GridPt; home: GridPt; place: Place; spot: number | null; hyst: Hysteresis; floor: number; riding: number | null; repo: string }
```

with:

```ts
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)

// The state of one table of an island (a desk row: two desks): not there, carried in by a mover, set down, carried away.
export type TableState = 'absent' | 'in' | 'set' | 'out'
export const tableKey = (floor: number, island: number, table: number): string => `${floor}:${island}:${table}`

export type Walker = { pos: GridPt; path: GridPt[]; target: GridPt; home: GridPt; place: Place; spot: number | null; hyst: Hysteresis; floor: number; riding: number | null; repo: string }
```

Replace in `web/scene.ts`:

```ts
  private holds = new Map<number, number>() // id -> the clock time (mono) until which its avatar is not on the floor (it waits in the lift while the floor is built)
  private snap = false // an instant sync is pending its first tick: the meetings and the idle places it finds are joined directly, with no walk and no ride
```

with:

```ts
  private holds = new Map<number, number>() // id -> the clock time (mono) until which its avatar is not on the floor (it waits in the lift while the floor is built)
  private tables = new Map<string, TableState>() // the tables a scene keeps in a state that is not the data's: a table set while its island is empty, absent while its island is used
  private snap = false // an instant sync is pending its first tick: the meetings and the idle places it finds are joined directly, with no walk and no ride
```

Replace in `web/scene.ts`:

```ts
  }

  held(id: number): boolean {
```

with:

```ts
  }

  // The state of a table: what a scene keeps, and without one the data's (set when its island has a seated session).
  tableState(floor: number, island: number, table: number, used: boolean): TableState {
    return this.tables.get(tableKey(floor, island, table)) ?? (used ? 'set' : 'absent')
  }

  keepTable(floor: number, island: number, table: number, state: TableState | null): void {
    if (state === null) this.tables.delete(tableKey(floor, island, table))
    else this.tables.set(tableKey(floor, island, table), state)
  }

  held(id: number): boolean {
```

Replace in `web/sprites.ts`:

```ts
import { islandOf } from '../shared/wire'
```

with:

```ts
import { islandOf, ISLAND_SIZE } from '../shared/wire'
```

Replace in `web/sprites.ts`:

```ts
  // Only the islands somebody sits in are drawn; each fades in or out through `fades`.
```

with:

```ts
  // The second meeting room fades in and out through `fades`.
```

Replace in `web/sprites.ts`:

```ts
  const islands = ISLAND_ORIGINS.map((_, k) => level(`island:${k}`, sat.has(k) && islandOnFloor(floor, k)))
```

with:

```ts
  // The desks are drawn from the state of their table, which a scene keeps (movers carry the tables in and out) or the data gives at once. The rug goes with the first table set and the last carried away.
  const tableSet = (i: number): boolean => {
    const k = islandOf(i)
    return scene.tableState(floor, k, Math.floor((i % ISLAND_SIZE) / 2), sat.has(k) && islandOnFloor(floor, k)) === 'set'
  }
  const setNow = DESKS.map((_, i) => tableSet(i))
  const islands = ISLAND_ORIGINS.map((_, k) => (setNow.some((v, i) => v && islandOf(i) === k) ? 1 : 0))
```

Replace in `web/sprites.ts`:

```ts
  const feet = [...DECOR_FOOTPRINTS, ...LOUNGE_FOOTPRINTS, ...(floor === 0 ? HALL_FOOTPRINTS : []), ...DESK_FOOTPRINTS.filter((_, i) => (islands[islandOf(i)] as number) > 0), ...TABLE_FOOTPRINTS.filter((_, r) => (rooms[r] as number) > 0)]
  const maskKey = `${floor === 0 ? 'h' : 'f'}:${islands.map((v) => (v > 0 ? 1 : 0)).join('')}:${rooms.map((v) => (v > 0 ? 1 : 0)).join('')}`
```

with:

```ts
  const feet = [...DECOR_FOOTPRINTS, ...LOUNGE_FOOTPRINTS, ...(floor === 0 ? HALL_FOOTPRINTS : []), ...DESK_FOOTPRINTS.filter((_, i) => setNow[i]), ...TABLE_FOOTPRINTS.filter((_, r) => (rooms[r] as number) > 0)]
  const maskKey = `${floor === 0 ? 'h' : 'f'}:${setNow.map((v) => (v ? 1 : 0)).join('')}:${rooms.map((v) => (v > 0 ? 1 : 0)).join('')}`
```

Replace in `web/sprites.ts`:

```ts
    const lv = islands[islandOf(i)] as number
    if (lv <= 0) return
```

with:

```ts
    if (!setNow[i]) return
    const lv = 1
```

- [ ] **Step 4: Run the tests and see them pass**

```bash
rtk bun test ./web/sprites.spec.ts
```

Expected: PASS, `87 pass 0 fail`.

Then the suite, once:

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, `912 pass 0 fail`.

- [ ] **Step 5: Commit**

```bash
rtk git add web/scene.ts web/sprites.spec.ts web/sprites.ts
rtk git commit -m "feat(web): the scene keeps the tables of each island"
```

---

### Task 8: Births and the crane

**Files:**

- Create: `web/births.spec.ts`
- Create: `web/births.ts`
- Modify: `web/building.spec.ts`
- Modify: `web/building.ts`
- Modify: `web/floors.spec.ts`
- Modify: `web/floors.ts`
- Modify: `web/main.ts`
- Modify: `web/style.css`

`Births` tells which repos are new on a live patch (a snapshot only teaches it what exists). `slabsOf` flags the floors being built, `renderBuilding` puts a small pixel crane (mast, jib, counterweight, cable and hook, the hook swings unless reduced motion asks for still) on their slab. `main.ts` wires the births: `load()` resets them, a session patch or a meta patch adds the repos it shows.

**Tests this task adds or rewrites:**

- a repo the page did not know is born on a live patch, once, and its floor is built for BUILD_MS
- a snapshot builds nothing, and forgets what was under construction
- a repo that only changes number is already known: the page sees the same repos again
- a session without a repo name is no floor
- two repos in one patch are both born, and each ends BUILD_MS after the page saw it
- a slab under construction carries a crane, a mast, a jib and a hook on a cable, and the others none
- a floor whose repo is under construction is flagged, the hall never

**Old tests that change, and why:** `web/building.spec.ts` builds its slabs with `building: false` now that `Slab` has the field.

- [ ] **Step 1: Write the failing tests**

Create `web/births.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { Births, BUILD_MS } from './births'

describe('Births', () => {
  test('a repo the page did not know is born on a live patch, once, and its floor is built for BUILD_MS', () => {
    const b = new Births()
    b.load(['a'])
    expect(b.see(['a', 'b'], 1000)).toEqual(['b'])
    expect(b.see(['a', 'b'], 1100)).toEqual([])
    expect(b.active(1000 + BUILD_MS - 1)).toEqual([{ repo: 'b', end: 1000 + BUILD_MS }])
    expect(b.active(1000 + BUILD_MS)).toEqual([])
  })
  test('a snapshot builds nothing, and forgets what was under construction', () => {
    const b = new Births()
    b.load([])
    b.see(['x'], 0)
    b.load(['x', 'y'])
    expect(b.active(10)).toEqual([])
    expect(b.see(['x', 'y'], 20)).toEqual([])
  })
  test('a repo that only changes number is already known: the page sees the same repos again', () => {
    const b = new Births()
    b.load(['a', 'b'])
    expect(b.see(['b'], 5)).toEqual([])
  })
  test('a session without a repo name is no floor', () => {
    const b = new Births()
    b.load([])
    expect(b.see([''], 5)).toEqual([])
  })
  test('two repos in one patch are both born, and each ends BUILD_MS after the page saw it', () => {
    const b = new Births()
    b.load([])
    expect(b.see(['a', 'b'], 0)).toEqual(['a', 'b'])
    b.see(['c'], 1500)
    expect(b.active(BUILD_MS - 1).map((x) => x.repo)).toEqual(['a', 'b', 'c'])
    expect(b.active(BUILD_MS + 1).map((x) => x.repo)).toEqual(['c'])
  })
})
```

Replace in `web/building.spec.ts`:

```ts
const S = (n: number, repo: string | null, count: number, asleep = false): Slab => ({ n, repo, count, asleep, current: false, alert: false })
```

with:

```ts
const S = (n: number, repo: string | null, count: number, asleep = false): Slab => ({ n, repo, count, asleep, current: false, alert: false, building: false })
```

Replace in `web/building.spec.ts`:

```ts
  })
  test('a slab carries its label for the hover tip: repo, count, asleep', () => {
```

with:

```ts
  })
  test('a slab under construction carries a crane, a mast, a jib and a hook on a cable, and the others none', () => {
    const root = new El('div')
    renderBuilding(root as never, [{ ...S(2, 'new', 1), building: true }, S(0, null, 1)], () => {})
    const [built, calm] = root.children.map((b) => b.children[0]!.children.filter((e) => e.attrs.class?.startsWith('crane')))
    expect(calm).toEqual([])
    expect(built!.length).toBe(5)
    expect(root.children[0]!.className).toContain('building')
    expect(root.children[1]!.className).not.toContain('building')
  })
  test('a slab carries its label for the hover tip: repo, count, asleep', () => {
```

Replace in `web/floors.spec.ts`:

```ts
})

describe('slabsOf', () => {
```

with:

```ts
})

describe('slabsOf building', () => {
  test('a floor whose repo is under construction is flagged, the hall never', () => {
    const fl = [F(0), F(1, 'mono', 2), F(2, 'infra', 3)]
    expect(slabsOf(fl, [], 0, 0, new Set(['infra'])).map((s) => s.building)).toEqual([true, false, false])
    expect(slabsOf(fl, [], 0, 0).map((s) => s.building)).toEqual([false, false, false])
  })
})

describe('slabsOf', () => {
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/births.spec.ts ./web/building.spec.ts ./web/floors.spec.ts
```

Expected: FAIL, `24 pass 3 fail 1 error` for `./web/births.spec.ts ./web/building.spec.ts ./web/floors.spec.ts`. The spec cannot load or its new tests fail, and every failing test is a test this task adds or rewrites; the tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Create `web/births.ts`:

```ts
// Which repos have a floor being built. A floor is born when, on a live patch, a repo shows up that the page did not know; a snapshot (page load, reconnect) only tells the page what exists.
export const BUILD_MS = 4000 // from the birth of a floor to the end of its construction

export type Born = { repo: string; end: number }

export class Births {
  private known = new Set<string>()
  private born = new Map<string, number>() // repo -> the clock time (mono) its construction ends

  // A snapshot: these repos exist, nothing is under construction.
  load(repos: Iterable<string>): void {
    this.known = new Set(repos)
    this.born.clear()
  }

  // The repos of a live patch (the floors of a meta patch, the repo of a session patch). Returns the ones that are new: their construction starts now.
  see(repos: Iterable<string>, mono: number): string[] {
    const fresh: string[] = []
    for (const r of repos) {
      if (r === '' || this.known.has(r)) continue
      this.known.add(r)
      this.born.set(r, mono + BUILD_MS)
      fresh.push(r)
    }
    return fresh
  }

  // The floors being built at this time.
  active(mono: number): Born[] {
    const out: Born[] = []
    for (const [repo, end] of [...this.born]) {
      if (end <= mono) this.born.delete(repo)
      else out.push({ repo, end })
    }
    return out
  }
}
```

Replace in `web/building.ts`:

```ts
    b.className = `slab${s.asleep ? ' asleep' : ''}${s.current ? ' current' : ''}${s.alert ? ' alert' : ''}`
```

with:

```ts
    b.className = `slab${s.asleep ? ' asleep' : ''}${s.current ? ' current' : ''}${s.alert ? ' alert' : ''}${s.building ? ' building' : ''}`
```

Replace in `web/building.ts`:

```ts
    )
    if (s.alert) {
```

with:

```ts
    )
    if (s.building) {
      // a small crane on the new slab while its floor is built: a mast, a jib with its counterweight, a cable and a hook
      svg.append(
        node('rect', { class: 'crane', x: '20', y: '-8', width: '2', height: '17' }),
        node('rect', { class: 'crane', x: '11', y: '-10', width: '24', height: '2' }),
        node('rect', { class: 'crane', x: '31', y: '-8', width: '4', height: '3' }),
        node('rect', { class: 'crane hook', x: '13', y: '-8', width: '1', height: '8' }),
        node('rect', { class: 'crane hook', x: '12', y: '0', width: '3', height: '3' }),
      )
    }
    if (s.alert) {
```

Replace in `web/floors.ts`:

```ts
export type Slab = { n: number; repo: string | null; count: number; asleep: boolean; current: boolean; alert: boolean }
```

with:

```ts
export type Slab = { n: number; repo: string | null; count: number; asleep: boolean; current: boolean; alert: boolean; building: boolean }
```

Replace in `web/floors.ts`:

```ts
export function slabsOf(floors: readonly FloorInfo[], sessions: Iterable<Pick<SessionView, 'floor' | 'status' | 'lastToolFailedAt'>>, current: number, now: number): Slab[] {
```

with:

```ts
export function slabsOf(floors: readonly FloorInfo[], sessions: Iterable<Pick<SessionView, 'floor' | 'status' | 'lastToolFailedAt'>>, current: number, now: number, building: ReadonlySet<string> = new Set()): Slab[] {
```

Replace in `web/floors.ts`:

```ts
  return [...floors].sort((a, b) => b.n - a.n).map((f) => ({ n: f.n, repo: f.repo, count: f.count, asleep: f.asleep, current: f.n === current, alert: alert.has(f.n) }))
```

with:

```ts
  return [...floors].sort((a, b) => b.n - a.n).map((f) => ({ n: f.n, repo: f.repo, count: f.count, asleep: f.asleep, current: f.n === current, alert: alert.has(f.n), building: f.repo !== null && building.has(f.repo) }))
```

Replace in `web/main.ts`:

```ts
import { labelVisible, pickHit } from './labels'
import { drawLife, streetActive, StreetTick } from './street'
```

with:

```ts
import { labelVisible, pickHit } from './labels'
import { Births } from './births'
import { drawLife, streetActive, StreetTick } from './street'
```

Replace in `web/main.ts`:

```ts
const effects = new Effects()
const fades = new Fades() // islands and meeting rooms that appear or go fade; a snapshot (page load, reconnect) animates nothing
```

with:

```ts
const effects = new Effects()
const births = new Births() // the floors being built: a repo the page did not know, seen on a live patch
const repoOf = (s: Pick<SessionView, 'repo' | 'cwdName'>): string => s.repo || s.cwdName
const fades = new Fades() // islands and meeting rooms that appear or go fade; a snapshot (page load, reconnect) animates nothing
```

Replace in `web/main.ts`:

```ts
  if (p.kind === 'session') {
    effects.observe(sessions.get(p.session.id), p.session, performance.now())
```

with:

```ts
  if (p.kind === 'session') {
    births.see([repoOf(p.session)], performance.now())
    effects.observe(sessions.get(p.session.id), p.session, performance.now())
```

Replace in `web/main.ts`:

```ts
  } else if (p.kind === 'meta') setMeta(p.floors, p.weather)
```

with:

```ts
  } else if (p.kind === 'meta') {
    births.see(p.floors.flatMap((f) => (f.repo === null ? [] : [f.repo])), performance.now())
    setMeta(p.floors, p.weather)
  }
```

Replace in `web/main.ts`:

```ts
    weather = j.weather ?? null
    const want = firstLoad ? repoChoice(store.get(FLOOR_KEY), floors) : viewRepo
```

with:

```ts
    weather = j.weather ?? null
    births.load([...floors.flatMap((f) => (f.repo === null ? [] : [f.repo])), ...[...sessions.values()].map(repoOf)])
    const want = firstLoad ? repoChoice(store.get(FLOOR_KEY), floors) : viewRepo
```

Replace in `web/main.ts`:

```ts
  renderBuilding(building, slabsOf(floors, sessions.values(), viewFloor, Date.now()), (n) => showFloor(n))
```

with:

```ts
  renderBuilding(building, slabsOf(floors, sessions.values(), viewFloor, Date.now(), new Set(births.active(now).map((b) => b.repo))), (n) => showFloor(n))
```

Replace in `web/style.css`:

```css
.slab .r { fill: #222a44; }
.slab.asleep .top { fill: #1a1f33; }
```

with:

```css
.slab .r { fill: #222a44; }
.slab .crane { fill: #f4c430; stroke: none; }
.slab .crane.hook { fill: #e8e2d0; }
@media (prefers-reduced-motion: no-preference) { .slab .crane.hook { animation: crane-swing 1.6s ease-in-out infinite alternate; } }
@keyframes crane-swing { from { transform: translateX(-3px); } to { transform: translateX(10px); } }
.slab.asleep .top { fill: #1a1f33; }
```

- [ ] **Step 4: Run the tests and see them pass**

```bash
rtk bun test ./web/births.spec.ts ./web/building.spec.ts ./web/floors.spec.ts
```

Expected: PASS, `31 pass 0 fail`.

Then the suite, once:

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, `919 pass 0 fail`.

The page build loads `web/main.ts`, run it too:

```bash
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
```

Expected: `main.js` is written, no error.

- [ ] **Step 5: Commit**

```bash
rtk git add web/births.spec.ts web/births.ts web/building.spec.ts web/building.ts web/floors.spec.ts web/floors.ts web/main.ts web/style.css
rtk git commit -m "feat(web): a crane on the slab of a floor being built"
```

---

### Task 9: A new floor is built in front of the viewer

**Files:**

- Create: `web/construction.spec.ts`
- Create: `web/construction.ts`
- Modify: `web/main.ts`
- Modify: `web/scene.ts`
- Modify: `web/sprites.ts`

`web/construction.ts` holds the steps of the 4 s (bare slab, walls rise, furniture lands, scaffold and workers go), `clipWalls` (the finished room cut at the height reached), the scaffold and the workers. `drawFrame` takes a `build` age: the furniture lands piece by piece (the first island with its rug, the lounge with the plants, the bookshelf) and the shadows wait for the last. `Scene.build(floor, end)` keeps the first island set and holds the sessions of the shown floor in the lift until the end. The page asks for the build every frame while the floor is under construction and never with reduced motion.

**Tests this task adds or rewrites:**

- the slab is bare at first, the walls rise, are full when the furniture starts to land
- the pieces land one after the other: not there, falling from DROP_H, in place
- everything is down before the scaffold goes, and the workers are gone at the end
- the construction lasts BUILD_MS
- full walls are left alone, a low wall keeps only a foundation and the floor
- the floor is never cut: the pixels under the foot of the walls are the room's
- a floor in construction does not look like the floor, and the end of it does
- the scaffold and the workers are drawn while the floor is built, and gone at the end
- the workers move: another time, another picture
- furniture falls: halfway down it is not where it lands
- the sessions of the shown floor wait in the lift until the end, then come out
- the first island is kept set while it is built, then follows the data
- a floor that is not shown holds nobody, and showing another floor ends the holds
- a hold from a construction never outlasts the guard, whatever the end asked

**Old tests that change, and why:** None.

- [ ] **Step 1: Write the failing tests**

Create `web/construction.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { BUILD_MS } from './births'
import { building, clipWalls, constructionItems, DROP_GAP_MS, DROP_H, DROP_MS, DROP_START_MS, GROUPS, LEAVE_MS, PRE_MS, RISE_END_MS, stepAt, wallHeight, workerItems } from './construction'
import { sv } from './fixtures'
import { CANVAS_H, CANVAS_W, WALL } from './layout'
import { Scene } from './scene'
import { drawFrame, drawRoom, Painter } from './sprites'

const opaque = (p: Painter): number => { let n = 0; for (let i = 3; i < p.data.length; i += 4) if ((p.data[i] as number) > 0) n++; return n }
const same = (a: Painter, b: Painter): boolean => a.data.every((v, i) => v === b.data[i])

describe('steps of a construction', () => {
  test('the slab is bare at first, the walls rise, are full when the furniture starts to land', () => {
    expect(stepAt(0).rise).toBe(0)
    expect(stepAt(PRE_MS).rise).toBe(0)
    expect(stepAt((PRE_MS + RISE_END_MS) / 2).rise).toBeGreaterThan(0.3)
    expect(stepAt((PRE_MS + RISE_END_MS) / 2).rise).toBeLessThan(0.7)
    expect(stepAt(RISE_END_MS).rise).toBe(1)
    expect(stepAt(DROP_START_MS).rise).toBe(1)
    let prev = 0
    for (let a = 0; a <= RISE_END_MS; a += 50) { const r = stepAt(a).rise; expect(r).toBeGreaterThanOrEqual(prev); prev = r }
  })
  test('the pieces land one after the other: not there, falling from DROP_H, in place', () => {
    expect(stepAt(DROP_START_MS - 1).drops).toEqual([null, null, null])
    expect(stepAt(DROP_START_MS).drops[0]).toBe(DROP_H)
    expect(stepAt(DROP_START_MS).drops[1]).toBeNull()
    const mid = stepAt(DROP_START_MS + DROP_MS / 2).drops[0] as number
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(DROP_H)
    expect(stepAt(DROP_START_MS + DROP_MS).drops[0]).toBe(0)
    expect(stepAt(DROP_START_MS + DROP_GAP_MS).drops[1]).toBe(DROP_H)
    expect(stepAt(DROP_START_MS + (GROUPS - 1) * DROP_GAP_MS + DROP_MS).drops).toEqual([0, 0, 0])
  })
  test('everything is down before the scaffold goes, and the workers are gone at the end', () => {
    expect(DROP_START_MS + (GROUPS - 1) * DROP_GAP_MS + DROP_MS).toBeLessThanOrEqual(LEAVE_MS)
    expect(stepAt(LEAVE_MS - 1).leave).toBe(0)
    expect(stepAt(BUILD_MS).leave).toBe(1)
  })
  test('the construction lasts BUILD_MS', () => {
    expect(building(0)).toBe(true)
    expect(building(BUILD_MS - 1)).toBe(true)
    expect(building(BUILD_MS)).toBe(false)
    expect(building(-1)).toBe(false)
  })
})

describe('walls rising', () => {
  const room = (): Painter => { const p = new Painter(CANVAS_W, CANVAS_H); drawRoom(p); return p }
  test('full walls are left alone, a low wall keeps only a foundation and the floor', () => {
    const full = room()
    clipWalls(full, 1)
    expect(same(full, room())).toBe(true)
    const low = room(), half = room()
    clipWalls(low, 0)
    clipWalls(half, 0.5)
    expect(opaque(low)).toBeLessThan(opaque(half))
    expect(opaque(half)).toBeLessThan(opaque(full))
    expect(wallHeight(0)).toBe(3)
    expect(wallHeight(1)).toBe(WALL)
  })
  test('the floor is never cut: the pixels under the foot of the walls are the room\'s', () => {
    const low = room(), full = room()
    clipWalls(low, 0)
    const y = CANVAS_H - 40
    for (let x = 150; x < 260; x++) expect(low.data[(y * CANVAS_W + x) * 4 + 3]).toBe(full.data[(y * CANVAS_W + x) * 4 + 3])
  })
})

describe('the floor being built', () => {
  const sc = (): { s: Scene; m: Map<number, ReturnType<typeof sv>> } => {
    const m = new Map([[1, sv(1, 0, { repo: 'new', floor: 1 })]])
    const s = new Scene()
    s.sync(m.values(), true)
    for (const t of [0, 1]) s.keepTable(1, 0, t, 'set')
    return { s, m }
  }
  const frame = (build?: number): Painter => {
    const { s, m } = sc()
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p)
    drawFrame(p, s, m, 0, new Map(), { floor: 1, ...(build === undefined ? {} : { build }) })
    return p
  }
  test('a floor in construction does not look like the floor, and the end of it does', () => {
    expect(same(frame(0), frame())).toBe(false)
    expect(same(frame(1500), frame())).toBe(false)
    expect(same(frame(3400), frame())).toBe(false)
    expect(same(frame(BUILD_MS - 1), frame())).toBe(false) // the last workers are still at the lift
  })
  test('the scaffold and the workers are drawn while the floor is built, and gone at the end', () => {
    const p = new Painter(CANVAS_W, CANVAS_H)
    expect(constructionItems(p, 100).length).toBeGreaterThanOrEqual(3)
    expect(constructionItems(p, BUILD_MS).length).toBe(0)
    expect(workerItems(p, 100, 0).length).toBe(3) // two workers and a plank
  })
  test('the workers move: another time, another picture', () => {
    expect(same(frame(300), frame(900))).toBe(false)
  })
  test('furniture falls: halfway down it is not where it lands', () => {
    expect(same(frame(DROP_START_MS + 100), frame(DROP_START_MS + DROP_MS))).toBe(false)
  })
})

describe('a floor being built in the scene', () => {
  const setup = () => {
    const m = new Map([[1, sv(1, 0, { repo: 'new', floor: 1 }), ], [2, sv(2, 4, { repo: 'new', floor: 1 })]])
    const s = new Scene()
    s.sync(m.values(), true)
    s.setView(1)
    return { s, m }
  }
  test('the sessions of the shown floor wait in the lift until the end, then come out', () => {
    const { s, m } = setup()
    s.build(1, 4000)
    s.tick(m, 0, 100)
    expect(s.held(1)).toBe(true)
    expect(s.held(2)).toBe(true)
    s.tick(m, 0, 3900)
    expect(s.held(1)).toBe(true)
    s.tick(m, 0, 4000)
    expect(s.held(1)).toBe(false)
    expect(s.held(2)).toBe(false)
    expect(s.actors.get(1)!.path.length).toBeGreaterThan(0)
  })
  test('the first island is kept set while it is built, then follows the data', () => {
    const { s, m } = setup()
    s.build(1, 4000)
    s.tick(m, 0, 100)
    expect(s.tableState(1, 0, 0, false)).toBe('set')
    expect(s.tableState(1, 0, 1, false)).toBe('set')
    s.tick(m, 0, 4000)
    expect(s.tableState(1, 0, 0, false)).toBe('absent')
  })
  test('a floor that is not shown holds nobody, and showing another floor ends the holds', () => {
    const { s, m } = setup()
    s.setView(0)
    s.build(1, 4000)
    s.tick(m, 0, 100)
    expect(s.held(1)).toBe(false)
    s.setView(1)
    s.tick(m, 0, 200)
    expect(s.held(1)).toBe(true)
    s.setView(0)
    expect(s.held(1)).toBe(false)
  })
  test('a hold from a construction never outlasts the guard, whatever the end asked', () => {
    const { s, m } = setup()
    s.build(1, 1_000_000)
    s.tick(m, 0, 100)
    s.tick(m, 0, 5200)
    expect(s.held(1)).toBe(false)
  })
})
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/construction.spec.ts
```

Expected: FAIL, `0 pass 1 fail 1 error` for `./web/construction.spec.ts`. The spec cannot load or its new tests fail, and every failing test is a test this task adds or rewrites; the tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Create `web/construction.ts`:

```ts
// The construction of a new floor, as the shown floor plays it from its birth: a bare slab with a scaffold and two workers, the walls rise, the furniture lands, the scaffold and the workers go.
// Pure: the age of the construction (ms since the birth) in, what to draw out.
import { BUILD_MS } from './births'
import { LIFT_POS, ORIGIN, CANVAS_H, CANVAS_W, RD, RW, WALL } from './layout'
import { at } from './proj'
import type { Painter } from './sprites'

export const PRE_MS = 700 // the bare slab, before the walls start to rise
export const RISE_END_MS = 1900
export const DROP_START_MS = 2000 // the first piece of furniture lands, the others follow every DROP_GAP_MS
export const DROP_GAP_MS = 450
export const DROP_MS = 350 // a fall
export const DROP_H = 46 // px above its place a piece starts to fall
export const LEAVE_MS = 3300 // the scaffold and the workers go from here to the end
export const GROUPS = 3 // the first island, the lounge, the bookshelf

export type Step = { rise: number; drops: (number | null)[]; leave: number }

const unit = (x: number): number => Math.max(0, Math.min(1, x))

// rise: the height of the walls, 0 to 1. drops[k]: how many px above its place the piece k is, null while it has not started to fall. leave: 0 while the scaffold and the workers stay, to 1 when they are gone.
export function stepAt(age: number): Step {
  const r = unit((age - PRE_MS) / (RISE_END_MS - PRE_MS))
  const drops = Array.from({ length: GROUPS }, (_, k) => {
    const t = (age - (DROP_START_MS + k * DROP_GAP_MS)) / DROP_MS
    return t < 0 ? null : t >= 1 ? 0 : Math.round(DROP_H * (1 - t * t))
  })
  return { rise: r * r * (3 - 2 * r), drops, leave: unit((age - LEAVE_MS) / (BUILD_MS - LEAVE_MS)) }
}

export const building = (age: number): boolean => age >= 0 && age < BUILD_MS

// The walls only reach this high (px above the floor edge): the foundation strip is always there.
export const wallHeight = (rise: number): number => 3 + (WALL - 3) * rise

// The room is drawn once with its full walls; while they rise, what is above the height reached is cut away, along the line of each wall's foot.
export function clipWalls(p: Painter, rise: number): void {
  if (rise >= 1) return
  const h = wallHeight(rise)
  for (let y = 0; y < CANVAS_H; y++) {
    for (let x = 0; x < CANVAS_W; x++) {
      const edge = ORIGIN.y + Math.abs(x + 0.5 - ORIGIN.x) / 2
      if (y + 0.5 < edge - h) p.data[(y * CANVAS_W + x) * 4 + 3] = 0
    }
  }
  const top = [at(0, RD, h), at(0, 0, h), at(RW, 0, h)]
  p.line(...top[0]!, ...top[1]!, CUT)
  p.line(...top[1]!, ...top[2]!, CUT)
}

const CUT = '#1a1020'
const WOOD = ['#d9b27c', '#b98d58', '#8f6a3f'] as const // plank top, left, right
const STEEL = '#8a93a6'

// The scaffold stands against the back wall on the right: three planks high on four posts, with cross braces.
const SC = { gx: 6, gy: 0.3, w: 4.5, d: 1, levels: [11, 24] }

type Item = { depth: number; draw: () => void }

function scaffold(p: Painter): Item {
  return {
    depth: SC.gx + SC.w / 2 + SC.gy + 0.4,
    draw: () => {
      const posts = [SC.gx + 0.1, SC.gx + SC.w / 3, SC.gx + (2 * SC.w) / 3, SC.gx + SC.w - 0.2]
      for (const x of posts) for (const y of [SC.gy + 0.1, SC.gy + SC.d - 0.2]) p.box(x, y, 0.14, 0.14, 0, SC.levels[1]! + 8, STEEL, '#6d7588', '#565d70')
      for (let k = 0; k < posts.length - 1; k++) p.line(...at(posts[k]!, SC.gy + SC.d - 0.1, 0), ...at(posts[k + 1]!, SC.gy + SC.d - 0.1, SC.levels[1]!), '#6d7588')
      for (const z of SC.levels) p.box(SC.gx, SC.gy, SC.w, SC.d, z, 1.6, WOOD[0], WOOD[1], WOOD[2])
    },
  }
}

// Six columns, thirteen rows: y hard hat, s skin, t overalls, p trousers, b boots.
const FRONT = ['.yyyy.', 'yyyyyy', '.ssss.', '.sess.', '..ss..', '.tttt.', 'tttttt', '.tttt.', '.tttt.', '.tppt.']
const BACK = ['.yyyy.', 'yyyyyy', '.tttt.', '.tttt.', '..ss..', '.tttt.', 'tttttt', '.tttt.', '.tttt.', '.tppt.']
const LEGS = [['.p..p.', '.p..p.', '.b..b.'], ['..pp..', '..pp..', '..bb..']]
const PAL: Record<string, string> = { y: '#f4c430', s: '#f0c094', e: '#1a1020', t: '#e8892b', p: '#3b3b46', b: '#1a1020' }

function worker(p: Painter, gx: number, gy: number, front: boolean, stride: number, hammer: 0 | 1 | null): Item {
  return {
    depth: gx + gy,
    draw: () => {
      const [x0, y0] = at(gx, gy)
      const rows = [...(front ? FRONT : BACK), ...(LEGS[stride] as string[])]
      // drawn at twice the size of its bitmap: as tall as the avatars
      const x = Math.round(x0) - 6, y = Math.round(y0) - rows.length * 2
      rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== '.') p.rect(x + i * 2, y + j * 2, 2, 2, PAL[r[i] as string] as string) })
      if (hammer !== null) {
        // an arm raised over the head with a hammer, or swung down in front
        const hy = hammer === 0 ? y - 6 : y + 10
        p.rect(x + 12, hy, 2, 8, '#8f6a3f')
        p.rect(x + 10, hy, 6, 4, '#9aa3b5')
      }
    },
  }
}

// The two workers: one hammers on the scaffold, the other carries a plank across the floor and back. At the end they walk to the lift.
export function workerItems(p: Painter, age: number, leave: number): Item[] {
  const lift = (a: { gx: number; gy: number }): { gx: number; gy: number } => ({ gx: a.gx + (LIFT_POS.gx - a.gx) * leave, gy: a.gy + (LIFT_POS.gy - a.gy) * leave })
  if (leave >= 1) return []
  const a = lift({ gx: 7.5, gy: 2.4 })
  const phase = (age / 1800) % 2
  const along = phase < 1 ? phase : 2 - phase
  const b = lift({ gx: 9 + along * 4.5, gy: 7 })
  const items = [worker(p, a.gx, a.gy, false, 0, leave > 0 ? null : (Math.floor(age / 250) % 2) as 0 | 1), worker(p, b.gx, b.gy, phase < 1, Math.floor(age / 220) % 2, null)]
  const plank = (): void => { const [px, py] = at(b.gx, b.gy); p.rect(Math.round(px) - 9, Math.round(py) - 14, 18, 3, WOOD[0]); p.rect(Math.round(px) - 9, Math.round(py) - 11, 18, 1, WOOD[2]) }
  items.push({ depth: b.gx + b.gy + 0.01, draw: plank })
  return items
}

// What the bare floor shows besides the furniture: the scaffold, until the end of the construction, and the workers.
export function constructionItems(p: Painter, age: number): Item[] {
  const s = stepAt(age)
  const out: Item[] = workerItems(p, age, s.leave)
  if (s.leave < 1) out.push({ ...scaffold(p), draw: ((d) => () => { p.alpha = 1 - s.leave; d(); p.alpha = 1 })(scaffold(p).draw) })
  return out
}
```

Replace in `web/main.ts`:

```ts
import { Births } from './births'
```

with:

```ts
import { Births, BUILD_MS } from './births'
import { clipWalls, stepAt } from './construction'
```

Replace in `web/main.ts`:

```ts
  tickWeather(now)
  painter.data.set(background)
```

with:

```ts
  tickWeather(now)
  const underway = reduced ? [] : births.active(now) // the floors being built (the crane stays with reduced motion, nothing else)
  for (const b of underway) {
    const f = floors.find((x) => x.repo === b.repo)
    if (f) scene.build(f.n, b.end)
  }
  const shown = underway.find((b) => floors.find((x) => x.repo === b.repo)?.n === viewFloor)
  const age = shown === undefined ? undefined : BUILD_MS - (shown.end - now)
  painter.data.set(background)
```

Replace in `web/main.ts`:

```ts
  painter.data.set(background)
  awayNow = scene.away(sessions)
```

with:

```ts
  painter.data.set(background)
  if (age !== undefined) clipWalls(painter, stepAt(age).rise)
  awayNow = scene.away(sessions)
```

Replace in `web/main.ts`:

```ts
  hits = drawFrame(painter, scene, sessions, now, names, { light, effects, selected, floor: viewFloor, fades: reduced ? undefined : fades, asleep: floors.find((f) => f.n === viewFloor)?.asleep === true, away: new Set(awayNow.keys()) })
```

with:

```ts
  hits = drawFrame(painter, scene, sessions, now, names, { light, effects, selected, floor: viewFloor, ...(age === undefined ? {} : { build: age }), fades: reduced ? undefined : fades, asleep: floors.find((f) => f.n === viewFloor)?.asleep === true, away: new Set(awayNow.keys()) })
```

Replace in `web/scene.ts`:

```ts
  private tables = new Map<string, TableState>() // the tables a scene keeps in a state that is not the data's: a table set while its island is empty, absent while its island is used
  private snap = false // an instant sync is pending its first tick: the meetings and the idle places it finds are joined directly, with no walk and no ride
```

with:

```ts
  private tables = new Map<string, TableState>() // the tables a scene keeps in a state that is not the data's: a table set while its island is empty, absent while its island is used
  private mono = 0 // the clock of the last tick
  private builds = new Map<number, number>() // floor -> the clock time (mono) its construction ends
  private snap = false // an instant sync is pending its first tick: the meetings and the idle places it finds are joined directly, with no walk and no ride
```

Replace in `web/scene.ts`:

```ts
  tick(sessions: ReadonlyMap<number, SessionView>, wall: number, mono: number = wall): void {
    this.releaseHolds(mono)
```

with:

```ts
  tick(sessions: ReadonlyMap<number, SessionView>, wall: number, mono: number = wall): void {
    this.mono = mono
    this.releaseHolds(mono)
```

Replace in `web/scene.ts`:

```ts
    this.releaseHolds(mono)
    this.syncHelpers(sessions.values())
```

with:

```ts
    this.releaseHolds(mono)
    this.runBuilds(sessions, mono)
    this.syncHelpers(sessions.values())
```

Replace in `web/scene.ts`:

```ts
  }

  held(id: number): boolean {
```

with:

```ts
  }

  // A floor is being built until `end`. Played on the shown floor only: its first island is kept set (the furniture lands in the drawing) and the sessions there wait in the lift.
  build(floor: number, end: number): void {
    if (!this.builds.has(floor)) this.builds.set(floor, Math.min(end, this.mono + HOLD_CAP_MS)) // asked every frame: the first ask counts, and a construction never outlasts the guard
  }

  private runBuilds(sessions: ReadonlyMap<number, SessionView>, mono: number): void {
    for (const [floor, end] of [...this.builds]) {
      if (end <= mono) {
        this.builds.delete(floor)
        for (const t of [0, 1]) this.keepTable(floor, 0, t, null)
        continue
      }
      if (floor !== this.view) continue
      for (const t of [0, 1]) this.keepTable(floor, 0, t, 'set')
      for (const a of this.actors.values()) {
        const s = sessions.get(a.id)
        if (s && s.floor === floor && !a.leaving && !this.holds.has(a.id)) this.hold([a.id], end, mono)
      }
    }
  }

  held(id: number): boolean {
```

Replace in `web/sprites.ts`:

```ts
import type { Fades } from './fade'
import { applyMask, avatarShadow, buildMask, DECOR_FOOTPRINTS, DESK_FOOTPRINTS, HALL_FOOTPRINTS, LOUNGE_FOOTPRINTS, TABLE_FOOTPRINTS, type Mask } from './shadows'
```

with:

```ts
import type { Fades } from './fade'
import { constructionItems, stepAt } from './construction'
import { applyMask, avatarShadow, buildMask, DECOR_FOOTPRINTS, DESK_FOOTPRINTS, HALL_FOOTPRINTS, LOUNGE_FOOTPRINTS, TABLE_FOOTPRINTS, type Mask } from './shadows'
```

Replace in `web/sprites.ts`:

```ts
export type FrameOpts = { light?: Light; effects?: Effects; selected?: number | null; floor?: number; fades?: Fades; asleep?: boolean; away?: ReadonlySet<number> }
```

with:

```ts
export type FrameOpts = { light?: Light; effects?: Effects; selected?: number | null; floor?: number; fades?: Fades; asleep?: boolean; away?: ReadonlySet<number>; build?: number }
```

Replace in `web/sprites.ts`:

```ts
  const islands = ISLAND_ORIGINS.map((_, k) => (setNow.some((v, i) => v && islandOf(i) === k) ? 1 : 0))
  drawRugs(p, floor, repos, islands)
```

with:

```ts
  const islands = ISLAND_ORIGINS.map((_, k) => (setNow.some((v, i) => v && islandOf(i) === k) ? 1 : 0))
  if (opts.build !== undefined && stepAt(opts.build).drops[0] === null) islands.fill(0) // the rug comes with the first island
  drawRugs(p, floor, repos, islands)
```

Replace in `web/sprites.ts`:

```ts
  applyMask(p, mask)
```

with:

```ts
  // A floor being built: its furniture lands piece by piece (the age is the time since the birth), and its shadows wait for the last piece.
  const step = opts.build === undefined ? null : stepAt(opts.build)
  const landed = (g: number, draw: () => void): (() => void) => (step === null ? draw : () => {
    const dz = step.drops[g]
    if (dz === null || dz === undefined) return
    p.oy -= dz
    draw()
    p.oy += dz
  })
  if (step === null || step.drops.every((d) => d === 0)) applyMask(p, mask)
  if (opts.build !== undefined) items.push(...constructionItems(p, opts.build))
```

Replace in `web/sprites.ts`:

```ts
    items.push({ depth: deskDepth(d), draw: () => {
```

with:

```ts
    items.push({ depth: deskDepth(d), draw: landed(0, () => {
```

Replace in `web/sprites.ts`:

```ts
      p.alpha = 1
    } })
    const gone = bySeat.get(i)
```

with:

```ts
      p.alpha = 1
    }) })
    const gone = bySeat.get(i)
```

Replace in `web/sprites.ts`:

```ts
  for (const make of DECOR) items.push(make(p, sipper ? steam(now) : null))
```

with:

```ts
  for (const make of DECOR) {
    const it = make(p, sipper ? steam(now) : null)
    items.push({ depth: it.depth, draw: landed(make === DECOR[0] ? 2 : 1, it.draw) })
  }
```

Replace in `web/sprites.ts`:

```ts
  for (const a of scene.actors.values()) if (a.floor === 0 && a.place === 'arcade' && a.path.length === 0 && a.riding === null && !a.leaving) playing = arcadeGame(a.id, scene.slot)
  loungeItems(p, floor, items, now, playing)
```

with:

```ts
  for (const a of scene.actors.values()) if (a.floor === 0 && a.place === 'arcade' && a.path.length === 0 && a.riding === null && !a.leaving) playing = arcadeGame(a.id, scene.slot)
  const lounge = items.length
  loungeItems(p, floor, items, now, playing)
```

Replace in `web/sprites.ts`:

```ts
  loungeItems(p, floor, items, now, playing)
  rooms.forEach((lv, r) => {
```

with:

```ts
  loungeItems(p, floor, items, now, playing)
  for (let k = lounge; k < items.length; k++) items[k] = { depth: (items[k] as Item).depth, draw: landed(1, (items[k] as Item).draw) }
  rooms.forEach((lv, r) => {
```

- [ ] **Step 4: Run the tests and see them pass**

```bash
rtk bun test ./web/construction.spec.ts
```

Expected: PASS, `14 pass 0 fail`.

Then the suite, once:

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, `933 pass 0 fail`.

The page build loads `web/main.ts`, run it too:

```bash
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
```

Expected: `main.js` is written, no error.

- [ ] **Step 5: Commit**

```bash
rtk git add web/construction.spec.ts web/construction.ts web/main.ts web/scene.ts web/sprites.ts
rtk git commit -m "feat(web): a new floor is built in front of the viewer"
```

---

### Task 10: Movers carry the tables in and out

**Files:**

- Create: `web/movers.spec.ts`
- Modify: `web/construction.ts`
- Modify: `web/main.ts`
- Modify: `web/scene.ts`
- Modify: `web/sprites.ts`

When an island of the shown floor gains or loses its seated sessions on a live tick, one mover per table (two movers) carries it in from the lift or out to it. The session that needs the island waits in the lift until its table is set. Arrivals and departures can reverse each other, each island is handled on its own, and a floor change drops every scene. `Scene` takes a `still` option (reduced motion): no scene, no hold.

**Tests this task adds or rewrites:**

- a session on an empty island of the shown floor: two movers come out of the lift with a table each, the session waits, then it sits at its desk
- the whole thing takes 3 to 4 seconds before the table is set, and a few more for the movers to be back in the lift
- they stand in front of the table, on the side of the viewer
- the tables stay set until the movers pick them up, are carried, and are gone when the movers are in the lift
- an arrival while they walk to the table: they turn back, the tables stay set, the session is not held for long
- an arrival while they carry the tables: they put them down again, and the session comes out when they have
- an arrival in progress that is left by its session finishes, then the movers come back for the table
- island 0 empties while island 1 stays used: only island 0 is carried away
- a session on a second island brings movers for that island only
- a second session on an island that is set needs no mover
- a load and a reconnect place the tables at once: no movers, no hold
- a floor that is not shown plays nothing: the tables follow the data
- reduced motion plays nothing
- a floor change ends the scene at once: movers gone, nobody held, the tables as the data has them
- a floor under construction has no movers: the construction keeps its island
- movers are not sessions: they have no hit box

**Old tests that change, and why:** None.

- [ ] **Step 1: Write the failing tests**

Create `web/movers.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { sv } from './fixtures'
import { LIFT_POS } from './layout'
import { MOVER_DWELL_MS, Scene, standOf } from './scene'
import { drawFrame, drawRoom, Painter } from './sprites'
import { CANVAS_H, CANVAS_W } from './layout'
import type { SessionView } from '../shared/wire'

let now = 10_000
const run = (sc: Scene, m: Map<number, SessionView>, ms: number): void => {
  for (let t = 0; t < ms; t += 100) {
    now += 100
    sc.tick(m, now, now)
    sc.step(100)
  }
}
const until = (sc: Scene, m: Map<number, SessionView>, cond: () => boolean, limit = 30_000): void => {
  for (let t = 0; t < limit && !cond(); t += 100) run(sc, m, 100)
  expect(cond()).toBe(true)
}
const tab = (sc: Scene, k: number, t: number, used: boolean, floor = 1): string => sc.tableState(floor, k, t, used)
// a floor 1 with nobody, shown, and loaded (a load is an instant sync)
const floor1 = (opts: ConstructorParameters<typeof Scene>[0] = {}): { sc: Scene; m: Map<number, SessionView> } => {
  const m = new Map<number, SessionView>()
  const sc = new Scene(opts)
  sc.setView(1)
  sc.sync(m.values(), true)
  run(sc, m, 200)
  return { sc, m }
}
const join = (sc: Scene, m: Map<number, SessionView>, id: number, seat: number): void => {
  m.set(id, sv(id, seat, { repo: 'r', floor: 1 }))
  sc.sync(m.values())
  run(sc, m, 100) // the next tick sees the change
}
const leave = (sc: Scene, m: Map<number, SessionView>, id: number): void => {
  m.delete(id)
  sc.sync(m.values())
  run(sc, m, 100)
}

describe('movers: arrival', () => {
  test('a session on an empty island of the shown floor: two movers come out of the lift with a table each, the session waits, then it sits at its desk', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    run(sc, m, 100)
    expect(sc.movers.length).toBe(2)
    expect(sc.movers.every((v) => v.kind === 'arrive' && v.carrying)).toBe(true)
    expect(sc.movers.map((v) => v.table).sort()).toEqual([0, 1])
    expect(tab(sc, 0, 0, true)).toBe('in')
    expect(sc.held(1)).toBe(true)
    run(sc, m, 500)
    for (const v of sc.movers) expect(Math.hypot(v.pos.gx - LIFT_POS.gx, v.pos.gy - LIFT_POS.gy)).toBeGreaterThan(0.5)
    until(sc, m, () => tab(sc, 0, 0, true) === 'set' && tab(sc, 0, 1, true) === 'set')
    until(sc, m, () => !sc.held(1))
    until(sc, m, () => sc.movers.length === 0)
    until(sc, m, () => sc.actors.get(1)!.path.length === 0 && sc.actors.get(1)!.pos.gx === sc.actors.get(1)!.home.gx)
    expect(tab(sc, 0, 0, true)).toBe('set')
  })
  test('the whole thing takes 3 to 4 seconds before the table is set, and a few more for the movers to be back in the lift', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    let t = 0
    while (sc.tableState(1, 0, 0, false) !== 'set' && t < 20_000) { run(sc, m, 100); t += 100 }
    expect(t).toBeGreaterThan(2000)
    expect(t).toBeLessThan(6000)
    expect(MOVER_DWELL_MS).toBeGreaterThan(0)
  })
  test('they stand in front of the table, on the side of the viewer', () => {
    const a = standOf(0, 0), b = standOf(0, 1)
    expect(b.gy - a.gy).toBeCloseTo(3)
    expect(a.gy).toBeGreaterThan(2 + 1)
  })
})

describe('movers: departure', () => {
  const settled = () => {
    const f = floor1()
    join(f.sc, f.m, 1, 0)
    until(f.sc, f.m, () => f.sc.movers.length === 0 && !f.sc.held(1))
    return f
  }
  test('the tables stay set until the movers pick them up, are carried, and are gone when the movers are in the lift', () => {
    const { sc, m } = settled()
    leave(sc, m, 1)
    run(sc, m, 100)
    expect(sc.movers.length).toBe(2)
    expect(sc.movers.every((v) => v.kind === 'depart' && !v.carrying)).toBe(true)
    expect(tab(sc, 0, 0, false)).toBe('set')
    until(sc, m, () => tab(sc, 0, 0, false) === 'out' && tab(sc, 0, 1, false) === 'out')
    expect(sc.movers.every((v) => v.carrying)).toBe(true)
    until(sc, m, () => sc.movers.length === 0)
    run(sc, m, 200)
    expect(tab(sc, 0, 0, false)).toBe('absent')
    expect(tab(sc, 0, 1, false)).toBe('absent')
  })
  test('an arrival while they walk to the table: they turn back, the tables stay set, the session is not held for long', () => {
    const { sc, m } = settled()
    leave(sc, m, 1)
    run(sc, m, 300)
    join(sc, m, 2, 1)
    run(sc, m, 100)
    expect(sc.movers.every((v) => v.kind === 'arrive' && !v.carrying)).toBe(true)
    until(sc, m, () => sc.movers.length === 0)
    expect(tab(sc, 0, 0, true)).toBe('set')
    expect(tab(sc, 0, 1, true)).toBe('set')
    until(sc, m, () => !sc.held(2))
  })
  test('an arrival while they carry the tables: they put them down again, and the session comes out when they have', () => {
    const { sc, m } = settled()
    leave(sc, m, 1)
    until(sc, m, () => tab(sc, 0, 0, false) === 'out')
    join(sc, m, 2, 1)
    run(sc, m, 100)
    expect(sc.held(2)).toBe(true)
    until(sc, m, () => tab(sc, 0, 0, true) === 'set' && tab(sc, 0, 1, true) === 'set')
    until(sc, m, () => !sc.held(2))
    until(sc, m, () => sc.movers.length === 0)
    expect(tab(sc, 0, 0, true)).toBe('set')
  })
  test('an arrival in progress that is left by its session finishes, then the movers come back for the table', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    run(sc, m, 800)
    leave(sc, m, 1)
    until(sc, m, () => sc.movers.length > 0 && sc.movers.every((v) => v.kind === 'depart'), 60_000)
    until(sc, m, () => sc.movers.length === 0, 60_000)
    expect(tab(sc, 0, 0, false)).toBe('absent')
  })
})

describe('movers: each island on its own', () => {
  test('island 0 empties while island 1 stays used: only island 0 is carried away', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    join(sc, m, 2, 4)
    until(sc, m, () => sc.movers.length === 0 && !sc.held(1) && !sc.held(2))
    leave(sc, m, 1)
    run(sc, m, 100)
    expect(sc.movers.every((v) => v.island === 0)).toBe(true)
    expect(tab(sc, 1, 0, true)).toBe('set')
    until(sc, m, () => sc.movers.length === 0)
    expect(tab(sc, 0, 0, false)).toBe('absent')
    expect(tab(sc, 1, 0, true)).toBe('set')
  })
  test('a session on a second island brings movers for that island only', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    until(sc, m, () => sc.movers.length === 0 && !sc.held(1))
    join(sc, m, 2, 4)
    run(sc, m, 100)
    expect(sc.movers.length).toBe(2)
    expect(sc.movers.every((v) => v.island === 1)).toBe(true)
    expect(sc.held(1)).toBe(false)
    expect(sc.held(2)).toBe(true)
  })
  test('a second session on an island that is set needs no mover', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    until(sc, m, () => sc.movers.length === 0 && !sc.held(1))
    join(sc, m, 2, 1)
    run(sc, m, 100)
    expect(sc.movers.length).toBe(0)
    expect(sc.held(2)).toBe(false)
  })
})

describe('movers: when nothing is played', () => {
  test('a load and a reconnect place the tables at once: no movers, no hold', () => {
    const m = new Map([[1, sv(1, 0, { repo: 'r', floor: 1 })]])
    const sc = new Scene()
    sc.setView(1)
    sc.sync(m.values(), true)
    run(sc, m, 300)
    expect(sc.movers.length).toBe(0)
    expect(sc.held(1)).toBe(false)
    expect(tab(sc, 0, 0, true)).toBe('set')
  })
  test('a floor that is not shown plays nothing: the tables follow the data', () => {
    const { sc, m } = floor1()
    sc.setView(0)
    join(sc, m, 1, 0)
    run(sc, m, 300)
    expect(sc.movers.length).toBe(0)
    expect(sc.held(1)).toBe(false)
  })
  test('reduced motion plays nothing', () => {
    const { sc, m } = floor1({ still: true })
    join(sc, m, 1, 0)
    run(sc, m, 300)
    expect(sc.movers.length).toBe(0)
    expect(sc.held(1)).toBe(false)
  })
  test('a floor change ends the scene at once: movers gone, nobody held, the tables as the data has them', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    run(sc, m, 500)
    expect(sc.movers.length).toBe(2)
    sc.setView(0)
    expect(sc.movers.length).toBe(0)
    expect(sc.held(1)).toBe(false)
    expect(tab(sc, 0, 0, true)).toBe('set')
    expect(tab(sc, 0, 0, false)).toBe('absent')
  })
  test('a floor under construction has no movers: the construction keeps its island', () => {
    const { sc, m } = floor1()
    sc.build(1, now + 4000)
    join(sc, m, 1, 0)
    run(sc, m, 500)
    expect(sc.movers.length).toBe(0)
  })
})

describe('movers: drawing', () => {
  test('movers are not sessions: they have no hit box', () => {
    const { sc, m } = floor1()
    join(sc, m, 1, 0)
    run(sc, m, 800)
    expect(sc.movers.length).toBe(2)
    const p = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(p)
    const hits = drawFrame(p, sc, m, now, new Map(), { floor: 1 })
    expect(hits.every((h) => m.has(h.id))).toBe(true)
    const q = new Painter(CANVAS_W, CANVAS_H)
    drawRoom(q)
    const bare = new Scene()
    drawFrame(q, bare, new Map(), now, new Map(), { floor: 1 })
    expect(p.data.some((v, i) => v !== q.data[i])).toBe(true)
  })
})
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./web/movers.spec.ts
```

Expected: FAIL, `0 pass 1 fail 1 error` for `./web/movers.spec.ts`. The spec cannot load or its new tests fail, and every failing test is a test this task adds or rewrites; the tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `web/construction.ts`:

```ts
}

export const building = (age: number): boolean => age >= 0 && age < BUILD_MS
```

with:

```ts
}

// A mover in overalls, and the table he carries (lifted a little, in front of him): items of the depth sort like the avatars.
export function moverItems(p: Painter, m: { pos: { gx: number; gy: number }; path: { gx: number; gy: number }[]; carrying: boolean }, now: number): Item[] {
  const next = m.path[0]
  const front = next === undefined ? true : next.gx - m.pos.gx + (next.gy - m.pos.gy) > 0
  const out = [worker(p, m.pos.gx, m.pos.gy, front, next === undefined ? 0 : Math.floor(now / 220) % 2, null)]
  if (m.carrying) {
    out.push({
      depth: m.pos.gx + m.pos.gy - 0.3, // behind him: he holds it from the front end, his head and legs stay in view
      draw: () => {
        p.oy -= 4
        p.box(m.pos.gx - 2.2, m.pos.gy - 1.3, 2.8, 1.1, 8, 3, '#d9c7a0', '#b39e74', '#97835d')
        p.oy += 4
      },
    })
  }
  return out
}

export const building = (age: number): boolean => age >= 0 && age < BUILD_MS
```

Replace in `web/construction.ts`:

```ts
function worker(p: Painter, gx: number, gy: number, front: boolean, stride: number, hammer: 0 | 1 | null): Item {
```

with:

```ts
export function worker(p: Painter, gx: number, gy: number, front: boolean, stride: number, hammer: 0 | 1 | null): Item {
```

Replace in `web/main.ts`:

```ts
const scene = new Scene(idleSec >= 1 && idleSec <= 600 ? { idle: scaled(idleSec) } : {})
```

with:

```ts
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const scene = new Scene({ ...(idleSec >= 1 && idleSec <= 600 ? { idle: scaled(idleSec) } : {}), still: reduced })
```

Replace in `web/main.ts`:

```ts
const lastFloor = new FloorMemory() // last known floor per id, kept after `removed` so its last plane keeps it
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const store = {
```

with:

```ts
const lastFloor = new FloorMemory() // last known floor per id, kept after `removed` so its last plane keeps it
const store = {
```

Replace in `web/scene.ts`:

```ts
import type { SessionView } from '../shared/wire'
```

with:

```ts
import { islandOf, type SessionView } from '../shared/wire'
```

Replace in `web/scene.ts`:

```ts
import { LIFT_POS, seatSpots, walkableOn, type GridPt } from './layout'
```

with:

```ts
import { ISLAND_ORIGINS, islandOnFloor, LIFT_POS, seatSpots, walkableOn, type GridPt } from './layout'
```

Replace in `web/scene.ts`:

```ts
export const BOOK_MS = 1500 // taking a book from the shelf, or putting it back, takes this long
export const HOLD_CAP_MS = 5000 // no hold lasts longer than this, whatever asked for it
```

with:

```ts
export const BOOK_MS = 1500 // taking a book from the shelf, or putting it back, takes this long
export const MOVER_DWELL_MS = 400 // putting a table down, or taking it up
export const HOLD_CAP_MS = 5000 // no hold lasts longer than this, whatever asked for it
```

Replace in `web/scene.ts`:

```ts
export const tableKey = (floor: number, island: number, table: number): string => `${floor}:${island}:${table}`

export type Walker = { pos: GridPt; path: GridPt[]; target: GridPt; home: GridPt; place: Place; spot: number | null; hyst: Hysteresis; floor: number; riding: number | null; repo: string }
```

with:

```ts
export const tableKey = (floor: number, island: number, table: number): string => `${floor}:${island}:${table}`

// A mover in overalls: he carries one table of an island into the floor or out of it. arrive: lift, stand (carrying), set down, lift. depart: lift, stand, take up, lift (carrying).
// 'return' is a carrier that was asked to bring the table back.
export type Mover = { floor: number; island: number; table: number; pos: GridPt; path: GridPt[]; kind: 'arrive' | 'depart'; phase: 'walk' | 'dwell' | 'back' | 'carry' | 'return'; wait: number; carrying: boolean }

export const standOf = (island: number, table: number): GridPt => {
  const o = ISLAND_ORIGINS[island] as (typeof ISLAND_ORIGINS)[number]
  return { gx: o.gx + 1.5, gy: o.gy + 3 * table + 1.6 }
}

export type Walker = { pos: GridPt; path: GridPt[]; target: GridPt; home: GridPt; place: Place; spot: number | null; hyst: Hysteresis; floor: number; riding: number | null; repo: string }
```

Replace in `web/scene.ts`:

```ts
  private mono = 0 // the clock of the last tick
  private builds = new Map<number, number>() // floor -> the clock time (mono) its construction ends
```

with:

```ts
  private mono = 0 // the clock of the last tick
  movers: Mover[] = [] // on the shown floor only
  private usedPrev = new Map<string, boolean>() // floor:island -> whether it had a seated session at the last tick
  private moverHeld = new Set<number>() // the sessions that wait in the lift for the table of their island
  private still: boolean
  private builds = new Map<number, number>() // floor -> the clock time (mono) its construction ends
```

Replace in `web/scene.ts`:

```ts
  constructor(opts: { idle?: Config; plan?: PlanFn } = {}) {
```

with:

```ts
  // still: no scene at all (reduced motion): the tables follow the data at once.
  constructor(opts: { idle?: Config; plan?: PlanFn; still?: boolean } = {}) {
    this.still = opts.still === true
```

Replace in `web/scene.ts`:

```ts
    this.runBuilds(sessions, mono)
    this.syncHelpers(sessions.values())
```

with:

```ts
    this.runBuilds(sessions, mono)
    this.runMovers(sessions, mono)
    this.syncHelpers(sessions.values())
```

Replace in `web/scene.ts`:

```ts
  step(dtMs: number): void {
    const d = (SPEED * dtMs) / 1000
```

with:

```ts
  step(dtMs: number): void {
    this.stepMovers(dtMs)
    const d = (SPEED * dtMs) / 1000
```

Replace in `web/scene.ts`:

```ts
  }

  held(id: number): boolean {
```

with:

```ts
  }

  // Every island of the shown floor is handled on its own: when it gains or loses its seated sessions on a live patch, one mover per table brings or takes it. The tables stay in the state a scene keeps until the movers are done.
  private runMovers(sessions: ReadonlyMap<number, SessionView>, mono: number): void {
    const floor = this.view
    const live = !this.still && !this.snap && !this.builds.has(floor)
    const usedBy = new Map<number, number[]>()
    for (const s of sessions.values()) if (s.floor === floor && s.seat !== null) usedBy.set(islandOf(s.seat), [...(usedBy.get(islandOf(s.seat)) ?? []), s.id])
    ISLAND_ORIGINS.forEach((_, k) => {
      if (!islandOnFloor(floor, k) || this.builds.has(floor)) return
      const used = usedBy.has(k)
      const pk = `${floor}:${k}`
      const prev = this.usedPrev.get(pk)
      this.usedPrev.set(pk, used)
      for (const t of [0, 1]) this.moveTable(floor, k, t, used, prev, live)
      const keys = [0, 1].map((t) => this.tables.get(tableKey(floor, k, t)))
      const seated = used && keys.some((v) => v !== undefined) && keys.some((v) => v !== undefined && v !== 'set')
      for (const id of usedBy.get(k) ?? []) {
        if (seated && !this.moverHeld.has(id)) {
          this.moverHeld.add(id)
          if (!this.holds.has(id)) this.hold([id], mono + HOLD_CAP_MS, mono)
        }
        if (!seated && this.moverHeld.has(id)) {
          this.moverHeld.delete(id)
          if (this.holds.has(id)) this.endHold(id)
        }
      }
    })
  }

  private moveTable(floor: number, k: number, t: number, used: boolean, prev: boolean | undefined, live: boolean): void {
    const key = tableKey(floor, k, t)
    const state = this.tables.get(key)
    const mover = this.movers.find((m) => m.island === k && m.table === t && m.floor === floor)
    if (state === undefined) {
      if (!live || prev === undefined || prev === used) return
      // the island changed hands: its tables are still as they were until a mover comes
      this.tables.set(key, prev ? 'set' : 'absent')
      this.startMover(floor, k, t, used ? 'arrive' : 'depart')
      return
    }
    if (mover === undefined) {
      if ((state === 'set') === used && (state === 'set' || state === 'absent')) this.tables.delete(key) // done, and the data agrees
      else if (state === 'set' || state === 'absent') this.startMover(floor, k, t, used ? 'arrive' : 'depart')
      return
    }
    if (mover.kind === 'depart' && used) {
      // an arrival while they come for the table: not yet carrying, they turn back; carrying, they put it down again
      mover.kind = 'arrive'
      if (mover.carrying) {
        mover.phase = 'return'
        mover.path = route(mover.pos, standOf(k, t), floor)
      } else {
        mover.phase = 'back'
        mover.path = route(mover.pos, LIFT_POS, floor)
      }
    }
  }

  private startMover(floor: number, k: number, t: number, kind: 'arrive' | 'depart'): void {
    const carrying = kind === 'arrive'
    if (carrying) this.tables.set(tableKey(floor, k, t), 'in')
    this.movers.push({ floor, island: k, table: t, pos: { ...LIFT_POS }, path: route(LIFT_POS, standOf(k, t), floor), kind, phase: 'walk', wait: 0, carrying })
  }

  private stepMovers(dtMs: number): void {
    const d = (SPEED * dtMs) / 1000
    for (const m of [...this.movers]) {
      this.advance(m as unknown as Walker, d)
      if (m.path.length > 0) continue
      const key = tableKey(m.floor, m.island, m.table)
      if (m.phase === 'dwell') {
        m.wait -= dtMs
        if (m.wait > 0) continue
        if (m.kind === 'arrive') {
          this.tables.set(key, 'set')
          m.carrying = false
          m.phase = 'back'
        } else {
          this.tables.set(key, 'out')
          m.carrying = true
          m.phase = 'carry'
        }
        m.path = route(m.pos, LIFT_POS, m.floor)
      } else if (m.phase === 'walk' || m.phase === 'return') {
        m.phase = 'dwell'
        m.wait = MOVER_DWELL_MS
      } else {
        // in the lift: the carrier took the table away, the others are done
        if (m.phase === 'carry') this.tables.set(key, 'absent')
        this.movers.splice(this.movers.indexOf(m), 1)
      }
    }
  }

  // A floor change ends every scene at once: the tables are in the state of the data, the movers are gone, nobody waits.
  private dropScenes(): void {
    this.movers = []
    this.usedPrev.clear()
    this.moverHeld.clear()
    for (const key of [...this.tables.keys()]) if (!this.builds.has(Number(key.split(':')[0]))) this.tables.delete(key)
  }

  held(id: number): boolean {
```

Replace in `web/scene.ts`:

```ts
    this.view = floor
    if (settle) this.settle(floor)
```

with:

```ts
    this.view = floor
    this.dropScenes()
    if (settle) this.settle(floor)
```

Replace in `web/sprites.ts`:

```ts
import { constructionItems, stepAt } from './construction'
```

with:

```ts
import { constructionItems, moverItems, stepAt } from './construction'
```

Replace in `web/sprites.ts`:

```ts
  if (opts.build !== undefined) items.push(...constructionItems(p, opts.build))
  const typists = new Map<number, Actor>() // seat -> whoever types at that desk
```

with:

```ts
  if (opts.build !== undefined) items.push(...constructionItems(p, opts.build))
  for (const m of scene.movers) if (m.floor === floor) items.push(...moverItems(p, m, now))
  const typists = new Map<number, Actor>() // seat -> whoever types at that desk
```

- [ ] **Step 4: Run the tests and see them pass**

```bash
rtk bun test ./web/movers.spec.ts
```

Expected: PASS, `16 pass 0 fail`.

Then the suite, once:

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, `949 pass 0 fail`.

The page build loads `web/main.ts`, run it too:

```bash
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
```

Expected: `main.js` is written, no error.

- [ ] **Step 5: Commit**

```bash
rtk git add web/construction.ts web/main.ts web/movers.spec.ts web/scene.ts web/sprites.ts
rtk git commit -m "feat(web): movers carry the tables of an island in and out"
```

---

### Task 11: Version 0.9.0 and the README

**Files:**

- Modify: `.claude-plugin/plugin.json`
- Modify: `README.md`
- Modify: `adapters/manifests.spec.ts`
- Modify: `agents/antigravity/plugin.json`
- Modify: `agents/codex/plugins/openspace/.codex-plugin/plugin.json`

The three manifests and `adapters/manifests.spec.ts` go to 0.9.0. The README describes the building from outside.

**Tests this task adds or rewrites:**

- the Claude Code plugin and both agent plugins share one version, 0.9.0

**Old tests that change, and why:** `the Claude Code plugin and both agent plugins share one version, 0.8.0` becomes 0.9.0 in its name and its expectation.

- [ ] **Step 1: Write the failing tests**

Replace in `adapters/manifests.spec.ts`:

```ts
  test('the Claude Code plugin and both agent plugins share one version, 0.8.0', () => {
```

with:

```ts
  test('the Claude Code plugin and both agent plugins share one version, 0.9.0', () => {
```

Replace in `adapters/manifests.spec.ts`:

```ts
    expect(v).toEqual(['0.8.0', '0.8.0', '0.8.0'])
```

with:

```ts
    expect(v).toEqual(['0.9.0', '0.9.0', '0.9.0'])
```

- [ ] **Step 2: Run them and see them fail**

```bash
rtk bun test ./adapters/manifests.spec.ts
```

Expected: FAIL, `9 pass 1 fail` for `./adapters/manifests.spec.ts`. The spec cannot load or its new tests fail, and every failing test is a test this task adds or rewrites; the tests that already existed keep passing.

- [ ] **Step 3: Write the implementation**

Replace in `.claude-plugin/plugin.json`:

```json
  "version": "0.8.0",
```

with:

```json
  "version": "0.9.0",
```

Replace in `README.md`:

```markdown
- Floors: floor 0 is the hall, where sessions with no repo sit. Every repo with at least one live session, stale ones included, has its own floor above it, ordered by arrival and numbered with no gap; the floor goes with the last session of its repo, and a floor that is renumbered keeps its running meeting. The floor key is the repo folder name, so two repos with the same folder name share a floor. A repo floor whose sessions are all stale falls asleep: it is drawn dark with its screens and lamps off, and wakes when one of them is back. A floor with an idle session stays lit, and its avatars live their idle life in the light. A small building on the right edge has one slab per floor (the hall at the bottom): the current one is yellow, a sleeping one is dark, a slab turns orange with a "!" when a session there waits on a permission or just had a failed tool call, hover shows the repo and the session count, click goes there. PageUp and PageDown move one floor. Sessions arrive and leave through the lift, and a session that changes floor walks to the lift and comes out on the new floor.
- Meetings: a session with live subagents and nothing running of its own (it ended its turn and waits, or it waits on the `Agent`, `Task` or Codex `collaborationwait_agent` tool) walks to a glass-walled meeting room and sits at the head, its subagents sit around it. A repo floor has one room and opens a second one while a second meeting runs; the hall has two. When both rooms of a floor are taken, the group takes the lift to a free room in the hall and rides back when the meeting ends. Sessions that wait are served in the order they arrived. A meeting also ends when its session goes stale, and the session goes back to its desk. A session that runs a tool of its own keeps its subagents beside it, at its desk.
```

with:

```markdown
- Floors: floor 0 is the hall, where sessions with no repo sit. Every repo with at least one live session, stale ones included, has its own floor above it, ordered by arrival and numbered with no gap; the floor goes with the last session of its repo, and a floor that is renumbered keeps its running meeting. The floor key is the repo folder name, so two repos with the same folder name share a floor. A repo floor whose sessions are all stale falls asleep: it is drawn dark with its screens and lamps off, and wakes when one of them is back. A floor with an idle session stays lit, and its avatars live their idle life in the light. A small building on the right edge has one slab per floor (the hall at the bottom): the current one is yellow, a sleeping one is dark, a slab turns orange with a "!" when a session there waits on a permission or just had a failed tool call, hover shows the repo and the session count, click goes there. PageUp and PageDown move one floor. Sessions arrive and leave through the lift, and a session that changes floor walks to the lift and comes out on the new floor.
- The building from outside: under the floor you look at, the floors below it show their facade, one window per seat (lit with a head in it for a working or waiting session, blue for an idle one, dark for a stale or empty seat), the repo name on a sign, the hall with its door and the OPENSPACE sign, and the street at the foot with passers-by and cars that follow the real clock (umbrellas when it rains, few at night). The city behind sinks as you go up. A new repo gets its floor built live: a crane on its slab in the mini building, and on the floor itself a scaffold, workers, rising walls and furniture that lands, while its sessions wait in the lift. When an island of desks fills or empties, two movers carry its tables in or out. A reload replays none of it, and reduced motion keeps only the still crane.
- Meetings: a session with live subagents and nothing running of its own (it ended its turn and waits, or it waits on the `Agent`, `Task` or Codex `collaborationwait_agent` tool) walks to a glass-walled meeting room and sits at the head, its subagents sit around it. A repo floor has one room and opens a second one while a second meeting runs; the hall has two. When both rooms of a floor are taken, the group takes the lift to a free room in the hall and rides back when the meeting ends. Sessions that wait are served in the order they arrived. A meeting also ends when its session goes stale, and the session goes back to its desk. A session that runs a tool of its own keeps its subagents beside it, at its desk.
```

Replace in `agents/antigravity/plugin.json`:

```json
  "version": "0.8.0",
```

with:

```json
  "version": "0.9.0",
```

Replace in `agents/codex/plugins/openspace/.codex-plugin/plugin.json`:

```json
  "version": "0.8.0",
```

with:

```json
  "version": "0.9.0",
```

- [ ] **Step 4: Run the tests and see them pass**

```bash
rtk bun test ./adapters/manifests.spec.ts
```

Expected: PASS, `10 pass 0 fail`.

Then the suite, once:

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, `949 pass 0 fail`.

- [ ] **Step 5: Commit**

```bash
rtk git add .claude-plugin/plugin.json README.md adapters/manifests.spec.ts agents/antigravity/plugin.json agents/codex/plugins/openspace/.codex-plugin/plugin.json
rtk git commit -m "chore: version 0.9.0"
```

---

### Task 12: Final gates and the live check

**Files:** none. Nothing is committed in this task unless a gate shows a defect, in which case the fix is its own commit with a Conventional Commits message.

- [ ] **Step 1: Gate 1, the unit tests**

```bash
rtk bun test daemon shared web adapters
```

Expected: PASS, no failure. The count is the 836 of the baseline plus the tests this plan adds (949 when the plan was written). If a pixel spec times out, see Conventions.

Wait about a minute before the next gate.

- [ ] **Step 2: Gate 2, the type check**

```bash
rtk bunx tsc --noEmit -p .
```

Expected: no output. It does not see `daemon/`, `web/` or `adapters/` (see Verified facts), so a clean run says little here: Gate 1 and Gate 3 are the net.

- [ ] **Step 3: Gate 3, the page build**

```bash
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
```

Expected: `main.js` is written (about 120 KB), no error.

- [ ] **Step 4: Gate 4, the plugin tests**

```bash
claude plugin test .
```

Expected: 94 pass, as at the baseline.

- [ ] **Step 5: Gate 5, the plugin validation**

```bash
claude plugin validate .
```

Expected: passes.

- [ ] **Step 6: Search for what must be gone**

```bash
rtk grep -rnE "level\(.island|times\(|ISLAND_FADE|TODO|FIXME" web
rtk grep -rnP "\x{2014}" web/births.ts web/construction.ts web/facade.ts web/font.ts web/street.ts web/sky.ts web/scene.ts web/sprites.ts web/main.ts web/building.ts web/floors.ts README.md
```

Expected: nothing for both. The first looks for the island fade, the old name of the facade's colour helper and leftovers; the second for an em-dash in the files this plan wrote or changed (older files of the repository such as `web/panel.ts` have some, they are not touched).

- [ ] **Step 7: The live check (spec section 9)**

Everything below is throwaway. The scripts live in `/tmp/os-check-outside`, outside the repository, and import the repository's daemon by path. Nothing here is committed. The check runs a scratch daemon on port 7581 with its own state directory and its own `HOME`, and a headless Chrome on port 9333 with its own profile: never the real daemon on port 7477, never the real token, never the real `HOME`. Save these files (`CHROME` names your Chrome binary when it is not `google-chrome-stable`).

Save as `/tmp/os-check-outside/daemon.ts`:

```ts
// Scratch daemon for the live check: the real daemon code, on its own port, with its own state directory and the public files of a fresh build.
import { join } from 'node:path'

const repo = process.env.REPO as string
const dir = process.env.CHECK_DIR as string
const { startServer } = await import(join(repo, 'daemon/server'))
const { ensureToken } = await import(join(repo, 'daemon/token'))
startServer({ port: Number(process.env.PORT), token: ensureToken(join(dir, 'state')), publicDir: join(dir, 'dist'), alive: () => true })
console.log('up')
```

Save as `/tmp/os-check-outside/lib.ts`:

```ts
// Remote control of the scratch daemon (fake sessions over its ingest route) and of the headless Chrome (DevTools protocol).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const dir = process.env.CHECK_DIR as string
export const port = Number(process.env.PORT ?? 7581)
const token = readFileSync(join(dir, 'state/token'), 'utf8').trim()
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let seq = 0
export const send = async (pid: number, body: Record<string, unknown>) => {
  const r = await fetch(`http://127.0.0.1:${port}/ingest`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Openspace-Token': token }, body: JSON.stringify([{ pid, sid: `s${pid}`, epoch: 1, seq: seq++, ...body }]) })
  if (!r.ok) throw new Error(`ingest ${r.status}`)
}
export const join_ = (pid: number, repo: string) => send(pid, { kind: 'session', cwdName: repo, repo })
export const turn = (pid: number, phase: 'start' | 'end') => send(pid, { kind: 'turn', phase })
export const bye = (pid: number) => send(pid, { kind: 'bye', reason: 'exit' })
const targets = (await (await fetch('http://127.0.0.1:9333/json/list')).json()) as { type: string; webSocketDebuggerUrl: string }[]
const ws = new WebSocket((targets.find((t) => t.type === 'page') as { webSocketDebuggerUrl: string }).webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r))
let id = 0
const pend = new Map<number, (v: any) => void>()
ws.addEventListener('message', (e) => { const m = JSON.parse(String(e.data)); if (m.id && pend.has(m.id)) pend.get(m.id)!(m) })
export const cdp = (method: string, params: object = {}) => new Promise<any>((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
export const ev = async (expr: string) => (await cdp('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.result?.value
export const open = async (search = '', w = 1500, h = 1000) => {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await cdp('Page.enable')
  await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/pair?t=${token}` }) // sets the pairing cookie
  await sleep(2500)
  await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/${search}` })
  await sleep(1500)
}
export const shot = async (name: string) => {
  const r = await cdp('Page.captureScreenshot', { format: 'png' })
  await Bun.write(join(dir, 'shots', `${name}.png`), Buffer.from(r.result.data, 'base64'))
  console.log('shot', name)
}
// Clicks the slab of the building whose hover label starts with `sub` (the repo name).
export const floor = (sub: string) => ev(`(()=>{const b=[...document.querySelectorAll('.slab')].find(b=>(b.getAttribute('data-tip')||'').startsWith(${JSON.stringify(sub)}));if(b)b.click();return !!b})()`)
export const cranes = () => ev(`document.querySelectorAll('.slab.building').length`) as Promise<number>
```

Save as `/tmp/os-check-outside/check.ts`:

```ts
// The live check of the building seen from outside: facade, street, a floor born live, movers, a reload. It prints what it asserts and leaves pictures in $CHECK_DIR/shots.
import { bye, cdp, cranes, floor, join_, open, shot, sleep, turn } from './lib'

let bad = 0
const expect = (what: string, ok: boolean) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) bad++ }

// 1 and 2. A building of seven floors, by day then by night: the facade from the hall, floor 1, 3 and 7, and the street.
await open('?time=13:00')
const repos = ['alpha', 'beta', 'gamma', 'delta', 'eps', 'zeta', 'eta']
for (const [i, r] of repos.entries()) { await join_(2000 + i, r); if (i % 2 === 0) await turn(2000 + i, 'start') }
await join_(1, '')
await sleep(3500)
await shot('1-hall-day')
for (const [n, r] of [[1, 'alpha'], [3, 'gamma'], [7, 'eta']] as const) { await floor(r); await sleep(1500); await shot(`1-floor${n}-day`) }
await cdp('Page.navigate', { url: `http://127.0.0.1:${process.env.PORT ?? 7581}/?time=23:30` })
await sleep(2500)
await floor('beta'); await sleep(1500); await shot('2-floor2-night')
await (await import('./lib')).ev(`[...document.querySelectorAll('.slab')].pop().click()`)
await sleep(1500); await shot('2-hall-night')

// 3. A floor born while the page is open: the crane in the mini building, then the construction on the floor, then the session leaves the lift.
await open('?time=13:00')
await join_(3001, 'old1'); await join_(3002, 'old2')
await sleep(2500)
await join_(3003, 'fresh')
await sleep(300)
expect('a crane on the slab of a new floor', (await cranes()) >= 1)
await shot('3-crane')
await floor('fresh')
await sleep(500); await shot('3-bare-slab')
await sleep(900); await shot('3-walls-rising')
await sleep(900); await shot('3-furniture-lands')
await sleep(900); await shot('3-scaffold-leaves')
await sleep(1500); await shot('3-built')
expect('no crane once the floor is built', (await cranes()) === 0)

// 4. An island that fills and empties on the shown floor: the fifth session of the repo takes the second island.
for (const i of [1, 2, 3]) await join_(3010 + i, 'fresh')
await sleep(6000)
await join_(3020, 'fresh')
await sleep(1200); await shot('4-movers-arrive')
await sleep(1500); await shot('4-movers-carry')
await sleep(5000); await shot('4-table-set')
await bye(3020)
await sleep(1800); await shot('4-movers-come-back')
await sleep(1800); await shot('4-movers-carry-away')
await sleep(5000); await shot('4-table-gone')

// 5. A reload replays nothing.
await join_(3030, 'newer')
await sleep(600)
await cdp('Page.navigate', { url: `http://127.0.0.1:${process.env.PORT ?? 7581}/?time=13:00` })
await sleep(1500)
expect('no crane after a reload', (await cranes()) === 0)
await floor('newer'); await sleep(300); await shot('5-reload-newer')
console.log(bad === 0 ? 'ALL OK' : `${bad} FAILED`)
process.exit(bad === 0 ? 0 : 1)
```

Save as `/tmp/os-check-outside/start.sh`:

```bash
#!/bin/bash
# Usage: start.sh <check dir>, run from the repository root (CHROME names the Chrome binary, default google-chrome-stable). Builds the page, starts the scratch daemon on port 7581 and a headless Chrome on port 9333.
set -e
REPO=$(pwd)
DIR=$1
mkdir -p "$DIR/state" "$DIR/shots" "$DIR/chrome" "$DIR/home"
rm -rf "$DIR/dist"
~/.local/bin/bun build "$REPO/web/main.ts" --outdir "$DIR/dist" --target browser --minify > /dev/null
cp "$REPO/web/index.html" "$REPO/web/style.css" "$DIR/dist/"
HOME="$DIR/home" REPO="$REPO" CHECK_DIR="$DIR" PORT=7581 nohup ~/.local/bin/bun "$DIR/daemon.ts" > "$DIR/daemon.log" 2>&1 &
echo $! > "$DIR/daemon.pid"
HOME="$DIR/home" nohup "${CHROME:-google-chrome-stable}" --headless=new --no-sandbox --disable-gpu --remote-debugging-port=9333 --user-data-dir="$DIR/chrome" --window-size=1500,1000 about:blank > "$DIR/chrome.log" 2>&1 &
echo $! > "$DIR/chrome.pid"
sleep 3
curl -s http://127.0.0.1:9333/json/version | head -3
```

Save as `/tmp/os-check-outside/stop.sh`:

```bash
#!/bin/bash
# Usage: stop.sh <check dir>. Kills the scratch daemon and the headless Chrome this check started, nothing else.
DIR=$1
[ -f "$DIR/daemon.pid" ] && kill "$(cat "$DIR/daemon.pid")" 2>/dev/null
[ -f "$DIR/chrome.pid" ] && kill "$(cat "$DIR/chrome.pid")" 2>/dev/null
sleep 1
pkill -f "user-data-dir=$DIR/chrome" 2>/dev/null
rm -f "$DIR/daemon.pid" "$DIR/chrome.pid"
echo stopped
```

Start it from the repository root, run the check, then stop it:

```bash
chmod +x /tmp/os-check-outside/start.sh /tmp/os-check-outside/stop.sh
/tmp/os-check-outside/start.sh /tmp/os-check-outside
```

Expected: the version of Chrome is printed.

```bash
cd /tmp/os-check-outside && CHECK_DIR=/tmp/os-check-outside PORT=7581 bun check.ts
```

Expected: `ok` lines for the cranes and `ALL OK` at the end, pictures in `/tmp/os-check-outside/shots`.

Look at the pictures, the check passes only if they read as follows:

1. `1-hall-day.png`, `1-floor1-day.png`, `1-floor3-day.png`, `1-floor7-day.png`: the city sinks as the floor goes up, only a strip of it is left from floor 6. Under the room the facade of the floors below shows its windows (lit with a head for a working session, blue for an idle one, dark otherwise, a sleeping floor darker), the repo name on a sign, and the facade starts exactly under the slab edges, with no gap. From floor 1 the hall door and the OPENSPACE sign are on the hall's facade.
2. `1-hall-day.png` and `2-hall-night.png`: the street at the foot of the hall, with passers-by (few at night) and cars (headlights at night), lamps lit at night, shop windows of the opposite blocks lit at night; `2-floor2-night.png`: a lit window is the brightest thing on the facade.
3. `3-crane.png`: a small crane on the new slab of the mini building, whatever floor is shown. `3-bare-slab.png` to `3-built.png`: the bare slab with a scaffold and two workers in hard hats, the walls rising, the furniture landing, the scaffold and the workers leaving; the sessions of the floor then come out of the lift and walk to their desks.
4. `4-movers-arrive.png` to `4-table-gone.png`: two movers come out of the lift with a table each, set them down, go back; the fifth session comes out of the lift when the tables are set. When it leaves, the movers come back for the tables and carry them away, and the rug goes.
5. `5-reload-newer.png` and the printed `no crane after a reload`: a reload replays nothing.

Stop everything this check started, and look at what is left:

```bash
/tmp/os-check-outside/stop.sh /tmp/os-check-outside
rtk ps aux
```

Expected: `stopped`, and no process of the check (no daemon on port 7581, no Chrome with `/tmp/os-check-outside/chrome`) in the list. Then remove `/tmp/os-check-outside` and `dist-ci`. The repository has no change left to commit.
