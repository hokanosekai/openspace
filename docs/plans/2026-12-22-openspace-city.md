# openspace city Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the flat backdrop with a real isometric city at the scale of the building: thirteen neighbours with their shops and roofs, two streets before us and two behind, generated blocks as far as the page goes, a hazy horizon, the light of the hour and of the weather, and passers-by and cars that pass behind what stands in front of them. Ships in 0.9.0, with the building seen from outside.

**Architecture:** The daemon and the wire do not change. Everything is on the page. `web/city/` holds small pure modules: a software brush, the props, the houses, the authored plan and the ground, the generated blocks, the three still layers, the offsets and the redraw key, the life of the streets. `web/backdrop.ts` owns four canvases (`#horizon`, `#city`, `#life`, `#front`) around the room. The still ones are drawn for floor 0 in tall buffers and a floor change only moves them with a CSS translate.

**Tech Stack:** Bun, TypeScript, canvas 2D (software drawing into RGBA buffers), bun:test.

**Spec:** `docs/specs/2026-12-22-openspace-city-design.md`, which amends `docs/specs/2026-12-22-openspace-building-outside-design.md` (already implemented).

---

## Conventions

- Every path and command is relative to the repository root. Run commands from there.
- Commits: Conventional Commits, no ticket id, no trailer of any kind (no `Co-Authored-By`, no `Claude-Session`). Never push.
- Prefix `rtk` on `bun test`, `bunx tsc`, `git`, `grep`. Single spec files need a leading `./`.
- The machine overheats: one gate at a time, never in a loop, about a minute between two gates. Inside a task run only the spec files the task names. Do not pass `--parallel`.
- Under load the pixel specs can pass the default 5 s of a test: rerun with `--timeout 60000` before suspecting the code.
- The repository is public: no personal names, home paths, emails or machine names in code, tests, docs or commit messages.
- Prose rule: no em-dash anywhere.
- Edit instructions are exact. `Create` writes a whole file. `Replace in ... with:` shows a text that occurs exactly once in the file at that point (after the earlier edits of the same task) and its replacement. An empty replacement deletes it.
- Never change the size, shape or position of the furniture, the room, the facade windows, the movers or the construction.

## Gates

```bash
rtk bun test daemon shared web adapters
rtk bunx tsc --noEmit -p .
~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify
claude plugin test .
claude plugin validate .
```

`dist-ci/` is git-ignored. This plan was written and replayed on `b05f0cd`, where the first command passes with 995 tests. Commit `a599146` (daemon and hooks only, no file of this plan) adds daemon tests on top: the totals below are given for both.

## Verified facts the tasks rely on

- `rtk bunx tsc --noEmit -p .` checks `hooks/`, `tests/` and what they import. It does **not** include `web/`. The Bun specs and the page build are the net for this plan. A throwaway `tsc` with the DOM library over `web/` showed no new error in the files of this plan.
- The projection is the one of the room: `x = ORIGIN.x + (gx - gy) * 12`, `y = ORIGIN.y + (gx + gy) * 6 - z`, `ORIGIN = (212, 60)`, canvas 412 by 272, one floor 52 px, the ground at z = -6, the room 16 by 17 cells.
- Before any adaptation the ported layers were compared with the mockup generator at 500 by 332, origin (256, 90), floors 0, 3 and 7, by day and by night. With the generator's own letters put into `web/font.ts` for the run: 0 different pixel in the city and the camera side, on every floor, day and night. With `web/font.ts` as it is: 16 to 41 pixels differ, all of them letters of the shop signs. The horizon differs only by what the port adds below it (filled to the bottom, as the spec asks).
- `#labels` cannot stay inside `#room-wrap`: the camera side must be above the facade and the room and below the tags. It is now a sibling after `#front`, positioned from the same numbers as the room.
- A headless Chrome can be driven over the DevTools protocol from a Bun script. A load can fail when the machine changes networks: the check scripts wait for the daemon link and retry.
- Measured in headless Chrome on a 22-thread machine, the three still layers with generated blocks: 111 to 193 ms at 500 by 334, 323 to 499 ms at 1280 by 720, the higher ends under heavy load. Canvas memory, the sum of every canvas: 7.7 MB at 1500 by 1000, 28.7 MB at 5120 by 2880. The life layer draws in 0.5 to 16 ms.
- Two things made the ground slow in V8 and are already fixed in the code below: the distance to the nearest road as a loop over all roads for every pixel, and a string key per lit pixel.

## Where the spec leaves a choice, and what this plan chose

A value marked "guess" was not measured against a reference: change it if it reads badly, and keep the test that holds its shape.

- **Changes to the authored plan.** Two buildings of the mockup generator stood on a road: they are pushed back (to y -1.2..8.8 and x -1.2..7.3). Trees that stood on a road or in a building are moved or removed. The six parked cars on our four streets go (spec 5), and with them the seven painted people on the pavements, since real ones walk there. The one in the square stays.
- **Camera side** (spec 3): a block is on it when it starts at the far pavement of the street before us (`y >= 21.575`) or when the sum of its centre is over 20 cells. It holds a square, a car park, a sports court or single-storey shops, in turn along the roads so that no two blocks that touch are alike.
- **Generated blocks**: four buildings of 7.6 cells each, 2 to 6 floors, never higher than the canvas of the city takes (`CITY_TOP = -640`). Two lamps a block.
- **Signs** use `web/font.ts` (spec 3): the letters are not those of the mockups (N, S and a few others differ).
- **Haze**: the foot colour of the sky (spec 4). By day it is a little lighter than the generator's own.
- **Horizon**: a solid band under the foot of the far prisms, so that no sky shows however high the floor; the prisms thin out into it over 56 px with the same dithering as the ground.
- **Lit windows by hour** (`SHARE` in `web/city/view.ts`, guess): 6 % of the neighbour windows at 3 am, 44 % at 8 and 9 pm, 30 % at 11 pm (the night mockups show 36 %).
- **Life**: the back streets are walked on their far pavement, since the near one is our own, hidden by the walls. Cars may cross each other at a crossing: there is no collision. Lanes are 90 cells each way.
- **Cover map**: one `Uint16` per city pixel says what stands there; a walker or a car is hidden where that thing has its near corner beyond them both in x and in y.
- **Reduced motion**: the life canvas stays empty and floor changes jump.

## Spec coverage

| Spec | Tasks |
|---|---|
| 1. Reference (faithful port, then adaptations) | 1 to 6 (see "Verified facts") |
| 2. One world, layers, moving between floors | 6, 7, 9, 10 |
| 3. The plan of the city, camera side, large pages, signs | 3, 4, 5 |
| 4. Light | 1, 3, 4, 6, 7 |
| 5. Street life, hidden by buildings, the new car | 2, 6, 8, 9 |
| 6. What goes away | 9, 10 |
| 7. Cost | 4, 9, 12 |
| 8. Tests: plan | 4, 5 |
| 8. Tests: drawing | 1, 3, 6 |
| 8. Tests: offsets, redraw key | 7 |
| 8. Tests: life | 2, 8 |
| 9. Live check | 12 |

## File structure

**Created**

| File | Responsibility |
|---|---|
| `web/city/brush.ts` | the drawing primitives: faces, boxes, light, haze, halo, cover map |
| `web/city/props.ts` | tree, lamp, bench, car, person |
| `web/city/house.ts` | the buildings, their roofs and shopfronts, the single-storey shop |
| `web/city/plan.ts` | the authored plan |
| `web/city/ground.ts` | roads, pavements, crossings, pools of light, the end in the haze |
| `web/city/generate.ts` | the blocks beyond the plan |
| `web/city/layers.ts` | horizon, city and camera side as buffers |
| `web/city/view.ts` | frame of the canvases, offsets and slide, light of the page, redraw key |
| `web/city/life.ts` | passers-by and cars (from `web/street.ts`) |
| their `*.spec.ts` | the tests |
| `web/backdrop.ts` | the four canvases on the page |

**Modified or removed**

| File | Change |
|---|---|
| `web/main.ts`, `web/index.html`, `web/style.css` | the new canvases, one offset for every layer, no more fade |
| `web/sky.ts` | the skyline and its drop go, `skyColours` |
| `web/facade.ts` | the street and the opposite blocks go |
| `web/floors.ts` | the old slide of the room goes |
| `web/street.ts`, `web/street.spec.ts` | removed |
| `README.md` | the bullet about the building from outside |

---

### Task 1: The brush of the city

One software brush for everything outside the room: the projection of the room, the faces and boxes, the continuous light (multiply, glow blend, haze) and the cover map that hides what passes behind. Ported from the drawing core of the mockup generator.

**Files:** `web/city/brush.spec.ts`, `web/city/brush.ts`

- [ ] **Step 1: Write the failing test**

Create `web/city/brush.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { FLOOR_H } from '../facade'
import { ORIGIN } from '../layout'
import { at } from '../proj'
import { Brush, draw, FLOOR, hazeAt, rgb, shade, type Look } from './brush'

const LOOK: Look = { mul: [1, 1, 1], glow: 0, haze: [200, 100, 0], share: 0.36, shutters: false }
const brush = (o: Partial<Look> = {}) => new Brush(40, 40, 20, 20, { ...LOOK, ...o })
const px = (b: Brush, x: number, y: number) => [...b.buf.slice((y * b.w + x) * 4, (y * b.w + x) * 4 + 4)]

describe('brush', () => {
  test('colours are read and shaded, and a draw is the same every time, in [0, 1)', () => {
    expect(rgb('#ff8000')).toEqual([255, 128, 0])
    expect(shade('#ff8000', 0.5)).toEqual([127, 64, 0])
    expect(draw(3, 4, 5)).toBe(draw(3, 4, 5))
    expect(draw(3, 4, 5)).not.toBe(draw(3, 4, 6))
    for (let i = 0; i < 200; i++) { const v = draw(i, -i); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1) }
  })
  test('the floor of the city is the floor of our facade', () => {
    expect(FLOOR).toBe(FLOOR_H)
  })
  test('a place on the grid lands where the room would put it, from the origin of the buffer', () => {
    const b = brush()
    const [x, y] = at(3, 5, 7)
    expect([b.X(3, 5), b.Y(3, 5, 7)]).toEqual([b.ox + x - ORIGIN.x, b.oy + y - ORIGIN.y])
  })
  test('every pixel is multiplied by the light', () => {
    const b = brush({ mul: [0.5, 0.25, 1] })
    b.put(1, 1, '#c8c8c8')
    expect(px(b, 1, 1)).toEqual([100, 50, 200, 255])
  })
  test('what glows goes from its day colour to its lit colour with the night, and keeps out of the light', () => {
    const paint = { day: '#646464', lit: '#c80000' }
    for (const [glow, want] of [[0, [50, 50, 50]], [1, [200, 0, 0]], [0.5, [125, 25, 25]]] as const) {
      const b = brush({ mul: [0.5, 0.5, 0.5], glow })
      b.put(1, 1, paint)
      expect(px(b, 1, 1).slice(0, 3)).toEqual([...want])
    }
  })
  test('haze pulls a pixel towards the colour of the sky, a glowing one less', () => {
    const b = brush({ glow: 1 })
    b.hz = 0.5
    b.put(1, 1, '#000000')
    b.put(2, 1, { day: '#000000', lit: '#000000' })
    expect(px(b, 1, 1).slice(0, 3)).toEqual([100, 50, 0])
    expect(px(b, 2, 1)[0]).toBeLessThan(px(b, 1, 1)[0]!)
    expect([0, -8, -12.96, -70, 40].map(hazeAt).map((v) => +v.toFixed(2))).toEqual([0, 0, 0.08, 0.88, 0])
  })
  test('a halo shows at night only, blends over what is there, and covers nothing', () => {
    const day = brush()
    day.halo(1, 1, '#ffffff')
    expect(px(day, 1, 1)).toEqual([0, 0, 0, 0])
    const b = brush({ glow: 0.5 })
    b.cover = new Uint16Array(b.w * b.h)
    b.item = 3
    b.put(1, 1, '#000000')
    b.item = 4
    b.halo(1, 1, '#c8c8c8')
    expect(px(b, 1, 1)).toEqual([100, 100, 100, 255])
    expect(b.cover[1 * b.w + 1]).toBe(3)
  })
  test('a hidden pixel is not drawn, and nothing is drawn outside the buffer', () => {
    const b = brush()
    b.hidden = (_, x) => x > 5
    b.put(5, 1, '#ffffff')
    b.put(6, 1, '#ffffff')
    b.put(-1, 0, '#ffffff')
    b.put(40, 0, '#ffffff')
    expect(px(b, 5, 1)[3]).toBe(255)
    expect(px(b, 6, 1)[3]).toBe(0)
    expect(b.buf.filter((_, i) => i % 4 === 3).filter((a) => a > 0).length).toBe(1)
  })
  test('a box has a top and its two front faces, each in its own shade', () => {
    const b = brush()
    b.box(0, 1, 0, 1, 0, 10, '#c8c8c8', { ink: '#000000' })
    const seen = new Set<number>()
    for (let i = 0; i < b.buf.length; i += 4) if (b.buf[i + 3]) seen.add(b.buf[i]!)
    expect([...seen].sort((p, q) => p - q)).toEqual([0, 140, 172, 200])
  })
})
```

- [ ] **Step 2: Run it, it fails**

Run: `rtk bun test ./web/city/brush.spec.ts`
Expected (red): 0 pass, 1 fail, 1 error.

- [ ] **Step 3: Write the code**

Create `web/city/brush.ts`:

```ts
// The drawing primitives of the city: boxes in the projection of the room, drawn into an RGBA buffer under one look (light and haze).
// The world is the room's own: x = (gx - gy) * 12 and y = (gx + gy) * 6 - z from the room's origin, which sits at (ox, oy) of the buffer.

export type RGB = readonly [number, number, number]
export type Colour = string | RGB
// A pixel that glows goes from its day colour to its lit colour with the night. `always` keeps it out of the haze a little by day too (the letters of a sign).
export type Glow = { day: Colour; lit: Colour; always?: boolean }
export type Paint = Colour | Glow
export type Tex = Paint | ((u: number, v: number, w: number) => Paint | null)

export type Look = {
  mul: RGB // the light of the day cycle: every pixel is multiplied by it, except what glows
  glow: number // 0 by day, 1 at night: how far a glowing pixel is on its way to its lit colour
  haze: RGB // the colour the far away fades into
  share: number // the share of the neighbour windows that are lit
  shutters: boolean // some shops have their shutters down
}

export const FLOOR = 52 // the height of a floor, slab included
export const GZ = -6 // the height of the street: under the slab of the hall
export const INK = '#1c1a24'
export const SOFT = '#393543'

const parsed = new Map<string, RGB>()
export function rgb(c: Colour): RGB {
  if (typeof c !== 'string') return c
  let v = parsed.get(c)
  if (!v) {
    v = [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]
    parsed.set(c, v)
  }
  return v
}
export const shade = (c: Colour, k: number): RGB => {
  const v = rgb(c)
  return [(v[0] * k) | 0, (v[1] * k) | 0, (v[2] * k) | 0]
}
// A draw in [0, 1) from whole numbers: the same in every runtime, so the city is the same for everybody.
export const draw = (...a: number[]): number => {
  let h = 2166136261
  for (const v of a) {
    h ^= (v * 7919) | 0
    h = Math.imul(h, 16777619)
    h ^= h >>> 13
  }
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  h ^= h >>> 13
  return (h >>> 0) / 4294967296
}

// The haze of a place, by steps of 8 %, from how far it is towards the back (s = gx + gy).
export const hazeAt = (s: number): number => Math.max(0, Math.min(0.88, Math.round((-s - 8) / 62 / 0.08) * 0.08))

export class Brush {
  readonly buf: Uint8ClampedArray
  hz = 0 // the haze of what is being drawn
  item = 0 // what is being drawn, written into `cover`
  cover: Uint16Array | null = null // for each pixel, which thing covers it (0: the ground or nothing)
  hidden: ((i: number, x: number, y: number) => boolean) | null = null // a pixel that something in front covers is not drawn

  constructor(readonly w: number, readonly h: number, readonly ox: number, readonly oy: number, readonly look: Look) {
    this.buf = new Uint8ClampedArray(w * h * 4)
  }

  X(gx: number, gy: number): number {
    return this.ox + Math.round((gx - gy) * 12)
  }

  Y(gx: number, gy: number, z: number): number {
    return this.oy + Math.round((gx + gy) * 6 - z)
  }

  put(x: number, y: number, c: Paint): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const at = y * this.w + x
    if (this.hidden?.(at, x, y)) return
    const { mul, glow, haze } = this.look
    let r: number, g: number, b: number
    let h = this.hz
    if (typeof c === 'object' && 'lit' in c) {
      const d = rgb(c.day), l = rgb(c.lit)
      r = d[0] * mul[0]
      g = d[1] * mul[1]
      b = d[2] * mul[2]
      r += (l[0] - r) * glow
      g += (l[1] - g) * glow
      b += (l[2] - b) * glow
      h *= 1 - 0.45 * (c.always ? 1 : glow)
    } else {
      const v = rgb(c)
      r = v[0] * mul[0]
      g = v[1] * mul[1]
      b = v[2] * mul[2]
    }
    if (h) {
      r += (haze[0] - r) * h
      g += (haze[1] - g) * h
      b += (haze[2] - b) * h
    }
    const i = at * 4, B = this.buf
    B[i] = r
    B[i + 1] = g
    B[i + 2] = b
    B[i + 3] = 255
    if (this.cover) this.cover[at] = this.item
  }

  // Light around a lamp: blended over what is there, stronger with the night. It covers nothing.
  halo(x: number, y: number, c: Colour, a = 1): void {
    const k = a * this.look.glow
    if (k <= 0 || x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const at = y * this.w + x
    if (this.hidden?.(at, x, y)) return
    const v = rgb(c), h = this.hz * 0.55, haze = this.look.haze
    const i = at * 4, B = this.buf
    const under = B[i + 3] as number
    for (let n = 0; n < 3; n++) {
      const lit = (v[n] as number) + ((haze[n] as number) - (v[n] as number)) * h
      B[i + n] = under === 0 ? lit : (B[i + n] as number) + (lit - (B[i + n] as number)) * k
    }
    B[i + 3] = Math.max(under, Math.round(255 * k))
  }

  // The front left face of a box (the plane at gy): the texture is sheared down to the right.
  faceL(gx0: number, gx1: number, gy: number, z0: number, z1: number, tex: Tex): void {
    const X0 = this.X(gx0, gy), W = Math.round((gx1 - gx0) * 12), Y0 = this.Y(gx0, gy, z0)
    if (X0 >= this.w || X0 + W <= 0) return
    for (let u = 0; u < W; u++) for (let v = 0; v < z1 - z0; v++) this.tx(X0 + u, Y0 + (u >> 1) - 1 - v, tex, u, v, W)
  }

  // The front right face (the plane at gx), sheared up to the right.
  faceR(gx: number, gy0: number, gy1: number, z0: number, z1: number, tex: Tex): void {
    const X0 = this.X(gx, gy1), W = Math.round((gy1 - gy0) * 12), Y0 = this.Y(gx, gy1, z0)
    if (X0 >= this.w || X0 + W <= 0) return
    for (let u = 0; u < W; u++) for (let v = 0; v < z1 - z0; v++) this.tx(X0 + u, Y0 - (u >> 1) - 1 - v, tex, u, v, W)
  }

  private tx(x: number, y: number, tex: Tex, u: number, v: number, w: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return
    const c = typeof tex === 'function' ? tex(u, v, w) : tex
    if (c) this.put(x, y, c)
  }

  // A horizontal plane; a texture function is given the place on the grid.
  top(gx0: number, gx1: number, gy0: number, gy1: number, z: number, tex: Tex): void {
    const xa = this.X(gx0, gy1), xb = this.X(gx1, gy0), ya = this.Y(gx0, gy0, z), yb = this.Y(gx1, gy1, z)
    const oy = this.oy - z, e = 0.04
    for (let y = Math.max(0, ya - 1); y <= Math.min(this.h - 1, yb); y++) {
      for (let x = Math.max(0, xa); x <= Math.min(this.w - 1, xb); x++) {
        const c = (x + 0.5 - this.ox) / 12, s = (y + 0.5 - oy) / 6, gx = (s + c) / 2, gy = (s - c) / 2
        if (gx < gx0 - e || gx > gx1 + e || gy < gy0 - e || gy > gy1 + e) continue
        this.tx(x, y, tex, gx, gy, 0)
      }
    }
  }

  // The inked edges of a box.
  edges(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, ink: Colour = SOFT): void {
    const L = this.X(x0, y1), M = this.X(x1, y1), R = this.X(x1, y0)
    const yl = this.Y(x0, y1, 0), ym = this.Y(x1, y1, 0), yr = this.Y(x1, y0, 0), yt = this.Y(x0, y0, 0), T = this.X(x0, y0)
    for (let v = z0; v < z1; v++) {
      this.put(L, yl - 1 - v, ink)
      this.put(M, ym - 1 - v, ink)
      this.put(R - 1, yr - v, ink)
    }
    for (let u = 0; u < M - L; u++) {
      this.put(L + u, yl + (u >> 1) - z1, ink)
      this.put(L + u, yl + (u >> 1) - z0 - 1, ink)
    }
    for (let u = 0; u < R - M; u++) {
      this.put(M + u, ym - (u >> 1) - z1, ink)
      this.put(M + u, ym - (u >> 1) - z0 - 1, ink)
    }
    for (let u = 0; u < T - L; u++) this.put(L + u, yl - (u >> 1) - z1, ink)
    for (let u = 0; u < R - T; u++) this.put(T + u, yt + (u >> 1) - z1, ink)
  }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: Colour, o: { top?: Tex; L?: Tex; R?: Tex; ink?: Colour } = {}): void {
    this.top(x0, x1, y0, y1, z1, o.top ?? col)
    this.faceL(x0, x1, y1, z0, z1, o.L ?? shade(col, 0.86))
    this.faceR(x1, y0, y1, z0, z1, o.R ?? shade(col, 0.7))
    this.edges(x0, x1, y0, y1, z0, z1, o.ink)
  }
}
```

- [ ] **Step 4: Run it, it passes**

Run: `rtk bun test ./web/city/brush.spec.ts`
Expected (green): 9 pass, 0 fail.

- [ ] **Step 5: Commit**

```bash
rtk git add web/city/brush.spec.ts web/city/brush.ts
rtk git commit -m "feat(web): brush of the city"
```


---

### Task 2: Props: tree, lamp, bench, car, person

The new car (2.9 cells) is one drawing for the parked and the moving ones.

**Files:** `web/city/props.spec.ts`, `web/city/props.ts`

- [ ] **Step 1: Write the failing test**

Create `web/city/props.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { Brush, type Look } from './brush'
import { bench, car, CAR_LEN, CAR_WID, lamp, person, tree } from './props'

const DAY: Look = { mul: [1, 1, 1], glow: 0, haze: [176, 222, 246], share: 0, shutters: false }
const NIGHT: Look = { ...DAY, mul: [0.56, 0.62, 0.86], glow: 1 }
const on = (look: Look, f: (b: Brush) => void): Brush => {
  const b = new Brush(120, 120, 60, 60, look)
  f(b)
  return b
}
const box = (b: Brush) => {
  let x0 = b.w, x1 = 0, y0 = b.h, y1 = 0, n = 0
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (b.buf[(y * b.w + x) * 4 + 3]) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  return { n, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}
const count = (b: Brush, hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  let n = 0
  for (let i = 0; i < b.buf.length; i += 4) if (b.buf[i + 3] === 255 && c.every((v, k) => b.buf[i + k] === v)) n++
  return n
}

describe('props', () => {
  test('a tree is about two floors of a person high, in three kinds', () => {
    const kinds = [0, 1, 2].map((k) => box(on(DAY, (b) => tree(b, 0, 0, undefined, k))))
    for (const k of kinds) expect(k.h).toBeGreaterThan(14)
    expect(new Set(kinds.map((k) => k.n)).size).toBe(3)
  })
  test('a lamp is a post with a head that lights up, with a halo at night', () => {
    const day = on(DAY, (b) => lamp(b, 0, 0)), night = on(NIGHT, (b) => lamp(b, 0, 0))
    expect(box(day).h).toBeGreaterThan(24)
    expect(box(night).n).toBeGreaterThan(box(day).n) // the halo
    expect(count(day, '#fff0b8')).toBe(0)
    expect(count(night, '#fff0b8')).toBe(3)
  })
  test('a car is nearly three cells long, along either axis', () => {
    expect(CAR_LEN).toBe(2.9)
    const x = box(on(DAY, (b) => car(b, 0, 0, 'x', '#3f78c9', 1))), y = box(on(DAY, (b) => car(b, 0, 0, 'y', '#3f78c9', 1)))
    expect(x.w).toBeGreaterThan((CAR_LEN + CAR_WID) * 12 - 3)
    expect(x.w).toBeLessThan((CAR_LEN + CAR_WID) * 12 + 3)
    expect(Math.abs(y.w - x.w)).toBeLessThanOrEqual(1)
  })
  test('the end of a car we see shows white lights when it comes our way and red ones when it goes', () => {
    for (const axis of ['x', 'y'] as const) {
      const coming = on(NIGHT, (b) => car(b, 0, 0, axis, '#3cb371', 1)), going = on(NIGHT, (b) => car(b, 0, 0, axis, '#3cb371', -1))
      expect(count(coming, '#ffd9a0')).toBeGreaterThan(0)
      expect(count(coming, '#ff6a50')).toBe(0)
      expect(count(going, '#ff6a50')).toBeGreaterThan(0)
      expect(count(going, '#ffd9a0')).toBe(0)
    }
  })
  test('a person and a bench stand on the street', () => {
    expect(box(on(DAY, (b) => person(b, 0, 0, '#c8452f', '#2fb8a8')))).toEqual({ n: expect.any(Number), w: 6, h: 13 })
    expect(box(on(DAY, (b) => bench(b, 0, 0))).n).toBeGreaterThan(40)
  })
})
```

- [ ] **Step 2: Run it, it fails**

Run: `rtk bun test ./web/city/props.spec.ts`
Expected (red): 0 pass, 1 fail, 1 error.

- [ ] **Step 3: Write the code**

Create `web/city/props.ts`:

```ts
// What stands in the street: trees, lamps, benches, cars and people.
import { draw, GZ, INK, shade, type Brush, type Colour, type Paint } from './brush'

export function tree(b: Brush, gx: number, gy: number, z = GZ, kind = 0, seed = 0): void {
  const X = b.X(gx, gy), Y = b.Y(gx, gy, z), ink = '#1d3a2c', c = ['#2f7d3e', '#3f9a48', '#5cba5a'] as const
  const blobs: readonly (readonly [number, number, number])[] = kind === 1 ? [[0, -13, 6], [0, -20, 6], [0, -27, 4]] : kind === 2 ? [[0, -11, 6]] : [[-4, -15, 7], [4, -15, 7], [0, -21, 7]]
  if (z === GZ) for (let d = -5; d <= 5; d++) for (let e = -2; e <= 2; e++) if (Math.abs(d) + Math.abs(e) * 2 <= 6) b.put(X + d + 1, Y + e, '#6f6a62')
  for (let v = 0; v < 10; v++) {
    b.put(X - 1, Y - v, '#5a3d2b')
    b.put(X, Y - v, '#7d5538')
  }
  const inside = (x: number, y: number, g: number): boolean => blobs.some(([a, c2, r]) => (x - a) ** 2 + (y - c2) ** 2 <= (r + g) ** 2)
  for (let y = -34; y < 0; y++) {
    for (let x = -13; x < 13; x++) {
      if (!inside(x, y, 0.4)) continue
      const edge = !inside(x - 1, y, 0.4) || !inside(x + 1, y, 0.4) || !inside(x, y - 1, 0.4) || !inside(x, y + 1, 0.4)
      const l = blobs.some(([a, c2, r]) => (x - a + 2.4) ** 2 + (y - c2 + 2.4) ** 2 <= (r - 3) ** 2)
      const m = blobs.some(([a, c2, r]) => (x - a + 1.2) ** 2 + (y - c2 + 1.6) ** 2 <= (r - 1) ** 2)
      b.put(X + x, Y + y, edge ? ink : l ? c[2] : m || draw(x, y, seed) < 0.1 ? c[1] : c[0])
    }
  }
}

export function lamp(b: Brush, gx: number, gy: number): void {
  const X = b.X(gx, gy), Y = b.Y(gx, gy, GZ)
  for (let v = 0; v < 25; v++) b.put(X, Y - v, '#3a3a4a')
  b.put(X - 1, Y, '#3a3a4a')
  b.put(X + 1, Y, '#3a3a4a')
  for (let d = -1; d <= 1; d++) {
    b.put(X + d, Y - 26, { day: '#8a90a6', lit: '#c98f45' })
    b.put(X + d, Y - 25, { day: '#8a90a6', lit: '#fff0b8' })
  }
  for (const [dx, dy] of [[-2, -25], [2, -25], [0, -24], [-1, -24], [1, -24], [0, -27]] as const) b.halo(X + dx, Y + dy, '#d9a352')
}

export function bench(b: Brush, gx: number, gy: number): void {
  b.box(gx, gx + 1.6, gy, gy + 0.5, GZ + 3, GZ + 5, '#a56a44')
}

export const CAR_LEN = 2.9
export const CAR_WID = 1.35

// A car from its far corner, lying along `axis`, driving towards dir: the end we see is its front when it comes our way, so it shows the white lights, else the red ones.
export function car(b: Brush, gx: number, gy: number, axis: 'x' | 'y', col: Colour, dir: 1 | -1): void {
  const x1 = gx + (axis === 'x' ? CAR_LEN : CAR_WID), y1 = gy + (axis === 'x' ? CAR_WID : CAR_LEN)
  const lamp: Paint = { day: '#ffe9b0', lit: dir === 1 ? '#ffd9a0' : '#ff6a50' }
  const side = (f: number) => (u: number, v: number, w: number): Paint =>
    v < 2 && ((u > 4 && u < 10) || (u > w - 11 && u < w - 5)) && w > 25 ? INK : v < 1 ? '#2b2a36' : w <= 25 && v > 3 && v < 6 && (u < 4 || u > w - 5) ? lamp : shade(col, f)
  b.box(gx, x1, gy, y1, GZ, GZ + 9, col, { L: side(0.86), R: side(0.68), ink: INK })
  const i = 0.55, cx0 = gx + (axis === 'x' ? i + 0.2 : 0.12), cx1 = x1 - (axis === 'x' ? i : 0.12), cy0 = gy + (axis === 'x' ? 0.12 : i + 0.2), cy1 = y1 - (axis === 'x' ? 0.12 : i)
  const win = (u: number, v: number, w: number) => (u < 1 || u > w - 2 || v > 4 || (w > 15 && u === w >> 1) ? shade(col, 0.8) : '#8ec7dc')
  b.box(cx0, cx1, cy0, cy1, GZ + 9, GZ + 15, shade(col, 1.05), { L: win, R: (u, v, w) => shade(win(u, v, w), 0.85), ink: INK })
}

const MAN = ['.hhhh.', '.hhhh.', '.hhhh.', '.ssss.', '.ssss.', '.tttt.', 'tttttt', 'tttttt', '.tttt.', '.llll.', '.l..l.', '.l..l.', '.k..k.']
export function person(b: Brush, gx: number, gy: number, hair: string, shirt: string): void {
  const X = b.X(gx, gy), Y = b.Y(gx, gy, GZ)
  const p: Record<string, string> = { h: hair, s: '#e8b48c', t: shirt, l: '#2b3a5a', k: INK }
  MAN.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] !== '.') b.put(X - 3 + i, Y - 12 + j, p[row[i] as string] as string)
  })
}
```

- [ ] **Step 4: Run it, it passes**

Run: `rtk bun test ./web/city/props.spec.ts`
Expected (green): 5 pass, 0 fail.

- [ ] **Step 5: Commit**

```bash
rtk git add web/city/props.spec.ts web/city/props.ts
rtk git commit -m "feat(web): trees, lamps, cars and people of the city"
```


---

### Task 3: Houses and shops

Six styles, four roofs, shopfronts with their signs written with `web/font.ts`, shutters at night.

**Files:** `web/city/house.spec.ts`, `web/city/house.ts`

- [ ] **Step 1: Write the failing test**

Create `web/city/house.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { glyphOf } from '../font'
import { Brush, type Look } from './brush'
import { house, NAMES, shop, type House, type RoofName } from './house'

const DAY: Look = { mul: [1, 1, 1], glow: 0, haze: [176, 222, 246], share: 0.36, shutters: false }
const NIGHT: Look = { ...DAY, mul: [0.56, 0.62, 0.86], glow: 1, shutters: true }
const H: House = { x0: 0, x1: 10, y0: 0, y1: 10, f: 4, style: 'brick', roof: 'tank', seed: 11, shop: 'R' }
const paint = (look: Look, f: (b: Brush) => void): Uint8ClampedArray => {
  const b = new Brush(280, 400, 140, 260, look)
  f(b)
  return b.buf
}
const changed = (a: Uint8ClampedArray, b: Uint8ClampedArray): Set<number> => {
  const out = new Set<number>()
  for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) out.add(i)
  return out
}

describe('house', () => {
  test('the same house is the same picture', () => {
    expect(paint(NIGHT, (b) => house(b, H))).toEqual(paint(NIGHT, (b) => house(b, H)))
  })
  test('by day no window of a neighbour is lit, whatever the share', () => {
    const plain: House = { ...H, style: 'cream', shop: undefined } // a style without a window bar
    expect(paint({ ...DAY, share: 1 }, (b) => house(b, plain))).toEqual(paint({ ...DAY, share: 0 }, (b) => house(b, plain)))
  })
  test('at night a larger share lights more windows, and never puts one out', () => {
    const dark = paint({ ...NIGHT, share: 0 }, (b) => house(b, H))
    const few = changed(dark, paint({ ...NIGHT, share: 0.06 }, (b) => house(b, H))), many = changed(dark, paint({ ...NIGHT, share: 0.44 }, (b) => house(b, H)))
    expect(few.size).toBeGreaterThan(0)
    expect(many.size).toBeGreaterThan(few.size * 2)
    for (const i of few) expect(many.has(i)).toBe(true)
  })
  test('some shops have their shutters down when asked', () => {
    let differ = 0
    for (const seed of [1, 2, 3, 4, 5, 6]) differ += changed(paint({ ...NIGHT, shutters: false }, (b) => house(b, { ...H, seed })), paint(NIGHT, (b) => house(b, { ...H, seed }))).size
    expect(differ).toBeGreaterThan(0)
  })
  test('the four roofs differ', () => {
    const roofs: RoofName[] = ['technical', 'tank', 'aerials', 'garden']
    expect(new Set(roofs.map((roof) => Bun.hash(paint(DAY, (b) => house(b, { ...H, roof }))))).size).toBe(4)
  })
  test('the signs are generic trades, all written with the font of the page', () => {
    for (const name of [...NAMES, 'BAR']) for (const c of name) expect(glyphOf(c)).not.toBeNull()
  })
  test('a shop of one storey is much lower than a house', () => {
    const top = (buf: Uint8ClampedArray) => { for (let i = 3; i < buf.length; i += 4) if (buf[i]) return Math.floor(i / 4 / 280); return 400 }
    const s = paint(DAY, (b) => shop(b, { x0: 0, x1: 4.6, y0: 0, y1: 4.4, wall: '#dfe0dc', band: '#3f6f73', roofc: '#5f9a98', seed: 8 }))
    expect(top(s)).toBeGreaterThan(top(paint(DAY, (b) => house(b, { ...H, x1: 4.6, y1: 4.4, f: 2, roof: 'garden' }))) + 40)
  })
})
```

- [ ] **Step 2: Run it, it fails**

Run: `rtk bun test ./web/city/house.spec.ts`
Expected (red): 0 pass, 1 fail, 1 error.

- [ ] **Step 3: Write the code**

Create `web/city/house.ts`:

```ts
// The buildings of the neighbours: walls with their windows, shops at street level, roofs and what stands on them.
import { clean, glyphOf } from '../font'
import { draw, FLOOR, GZ, INK, shade, SOFT, type Brush, type Colour, type Paint, type Tex } from './brush'
import { tree } from './props'

export type StyleName = 'brick' | 'slate' | 'cream' | 'sage' | 'pink' | 'concrete'
export type RoofName = 'technical' | 'tank' | 'aerials' | 'garden'
export type House = { x0: number; x1: number; y0: number; y1: number; f: number; style: StyleName; roof: RoofName; seed: number; shop?: 'L' | 'R' | 'RL'; tank?: readonly [number, number] }
export type Shop = { x0: number; x1: number; y0: number; y1: number; wall: string; band: string; roofc: string; seed: number }

type Style = { wall: string; band: string; frame: string; roof: string; tex: 'brick' | 'panel' | 'plain' | 'balcony' }
export const STYLES: Record<StyleName, Style> = {
  brick: { wall: '#b5806a', band: '#d9c9ae', frame: '#6b4a44', roof: '#8d8983', tex: 'brick' },
  slate: { wall: '#8791a6', band: '#626b83', frame: '#4c546b', roof: '#8b8e95', tex: 'panel' },
  cream: { wall: '#d6c8a6', band: '#a98a63', frame: '#7c6a54', roof: '#a19b90', tex: 'plain' },
  sage: { wall: '#9aab93', band: '#6e8069', frame: '#55654f', roof: '#8f9189', tex: 'plain' },
  pink: { wall: '#c79d92', band: '#e0d0ba', frame: '#80594f', roof: '#94908a', tex: 'balcony' },
  concrete: { wall: '#a9abad', band: '#808388', frame: '#5f6269', roof: '#8b8b8b', tex: 'panel' },
}
const GLASS = '#26324f'
const GLINT = '#3d4f7a'
const LIT = ['#ffd66b', '#ffd66b', '#f7bd5a', '#ffe7a3', '#a9cdf5']
const AWNINGS = ['#d8493f', '#2f9e8f', '#e0a02c', '#4f6fd0', '#b2559a']
export const NAMES = ['CAFE', 'PAIN', 'LIVRES', 'VELOS', 'FLEURS', 'DISQUES', 'PRESSE', 'THE', 'KEBAB', 'OPTIQUE']

const glow = (day: Colour, lit: Colour): Paint => ({ day, lit })

// Whether the letter of a sign has a pixel at column x, row y (0 at the top).
const lettered = (name: string, x: number, y: number): boolean => {
  const i = Math.floor(x / 4)
  const g = x >= 0 && x % 4 < 3 && i < name.length ? glyphOf(name[i] as string) : null
  return g !== null && g !== undefined && g[y]?.[x % 4] === '#'
}

// The ground floor of a shop: sign, awning, window and door. `u` runs along the wall of width `w`, `q` up from the pavement.
function shopfront(b: Brush, u: number, q: number, w: number, seed: number, k: number, wall: string, band: string, frame: string): Paint | null {
  const m = Math.max(1, Math.round(w / 42))
  const j = Math.min(m - 1, Math.floor((u * m) / w)), a = Math.floor((j * w) / m), wide = Math.floor(((j + 1) * w) / m) - a, d = u - a
  const col = AWNINGS[Math.floor(draw(seed, j) * 5)] as string
  if (d < 2 || d >= wide - 2) return shade(wall, k * 0.95)
  if (q >= 36) {
    if (q === 36 || q === 45) return shade(col, 0.6)
    let name = NAMES[(seed * 3 + j) % NAMES.length] as string
    if (name.length * 4 + 4 > wide - 4) name = 'BAR'
    name = clean(name)
    const on = q >= 39 && q <= 43 && lettered(name, d - ((wide - name.length * 4 + 1) >> 1), 43 - q)
    return on ? { day: '#fff6e0', lit: '#fff0c0', always: true } : glow(shade(col, k), shade(col, 0.62))
  }
  if (q >= 28) {
    const stripe = Math.floor(d / 4) % 2
    if (q === 28 && d % 4 === 3) return null
    return shade(stripe ? '#f3ede0' : col, k * (q < 31 ? 0.85 : 1))
  }
  if (q < 4) return shade(band, k * 0.75)
  const door = d > wide - 15 && d < wide - 4
  if (d % 20 === 3 || (door && (d === wide - 14 || d === wide - 5))) return shade(frame, k)
  if (b.look.shutters && draw(seed, j, 31) < 0.22) return shade(q % 3 === 0 ? '#7f8694' : '#9aa1ae', k)
  const o = Math.floor((d - 4) / 5), obj = !door && (d - 4) % 5 !== 4 && q < 7 + Math.floor(draw(seed, j, o) * 8)
  const day = obj ? shade(AWNINGS[Math.floor(draw(seed, o, 2) * 5)] as string, 0.8) : q > 23 ? '#c4e2ec' : '#7fb0c8'
  return glow(day, obj ? (q % 3 ? '#8f6236' : '#a87742') : q === 17 && !door ? '#b98a4c' : q > 23 ? '#ffe9ab' : q > 12 ? '#f3cd7e' : '#e2b566')
}

// The wall of a neighbour as a texture: the same rhythm as ours, a floor of 46 and a slab of 6, windows of 19 by 23 about every 32 px.
export function wallTex(b: Brush, h: House, side: 'L' | 'R'): Tex {
  const st = STYLES[h.style], k = side === 'R' ? 0.845 : 1, seed = h.seed + (side === 'R' ? 50 : 0)
  const wall = shade(st.wall, k), band = shade(st.band, k), frame = shade(st.frame, k), dark = shade(st.wall, k * 0.9), light = shade(st.wall, Math.min(1.15, k * 1.08))
  const top = h.f * FLOOR + 6, shop = h.shop?.includes(side) === true
  return (u, v, w) => {
    const zz = v - 6
    if (zz < 0) return shade(st.band, k * 0.8)
    if (v >= top) return v >= top + 5 ? shade(st.band, k * 1.12) : v === top ? dark : band
    const i = Math.floor(zz / FLOOR), q = zz - i * FLOOR
    if (q >= 46) return q === 46 ? shade(st.band, k * 0.82) : band
    const n = Math.max(1, Math.round(w / 32)), j = Math.min(n - 1, Math.floor((u * n) / w))
    const a = Math.floor((j * w) / n), du = u - a - ((Math.floor(w / n) - 19) >> 1), r = 34 - q // r: 0 at the top of the window
    if (i === 0 && shop) return shopfront(b, u, q, w, seed, k, st.wall, st.band, st.frame)
    if (i === 0 && j === seed % n && du >= 2 && du < 17 && q < 31) {
      if (du === 2 || du === 16 || q === 30 || du === 9) return frame
      return glow(q > 24 ? '#a9cfe0' : '#3a4663', q > 24 ? '#ffe7a3' : '#f3cb74')
    }
    if (du >= 0 && du < 19 && r >= 0 && r < 23) {
      if (du === 0 || du === 18 || r === 0 || r === 22) return frame
      const lot = draw(seed, i, j)
      const day = (): Colour => {
        if (lot > 0.9 && r < 12) return shade(r % 3 === 2 ? '#b9b3a2' : '#d8d2c0', k) // a blind
        if (du === 9 && st.tex !== 'plain') return frame
        const g = 2 + Math.floor((r - 2) * 1.4)
        return r > 2 && r < 10 && (du === g || du === g + 1) ? GLINT : GLASS
      }
      if (lot >= b.look.share) return day()
      if (du === 9 && st.tex !== 'plain') return frame
      const c = LIT[Math.floor(draw(seed, i, j, 3) * LIT.length)] as string, t = draw(seed, i, j, 4)
      if (t < 0.3 && r < 9) return glow(day(), shade(c, 0.82))
      if (t > 0.82 && r > 10 && ((du > 5 && du < 13 && r > 15) || (du > 6 && du < 12 && r < 15))) return glow(day(), '#4a3418') // somebody
      return glow(day(), c)
    }
    if (du >= -1 && du < 20 && r === 23) return light
    if (st.tex === 'balcony' && i > 0 && du >= -3 && du < 22 && q >= 3 && q < 11) return q === 10 || q === 3 ? SOFT : (du + 3) % 3 === 0 ? SOFT : wall
    if (i > 0 && draw(seed, i, j, 9) < 0.12 && du > 4 && du < 15 && q > 3 && q < 10) return q === 9 || q === 4 ? shade('#c9ced3', k) : q % 2 ? shade('#8c949c', k) : shade('#c9ced3', k)
    if (st.tex === 'brick' && q % 6 === 0 && (u + (q % 12 ? 0 : 6)) % 12 < 4) return dark
    if (st.tex === 'panel' && u === a && j) return dark
    if (u < 2) return light
    return wall
  }
}

// ---------- roofs ----------
// The roof: a parapet and a floor under it, in one plane.
function roofPlane(b: Brush, h: House): void {
  const st = STYLES[h.style], z = h.f * FLOOR, H = 7, rim = 0.42, { x0, x1, y0, y1 } = h
  const cop = shade(st.band, 1.12), inL = shade(st.band, 0.74), inR = shade(st.band, 0.6), fl2 = shade(st.roof, 0.94), sh = shade(st.roof, 0.8)
  b.top(x0, x1, y0, y1, z + H, (gx, gy) => {
    if (gx < x0 + rim || gx > x1 - rim || gy < y0 + rim || gy > y1 - rim) return cop
    const d = H / 12, X = gx - d, Y = gy - d // the ray goes H px down
    if (X < x0 + rim || Y < y0 + rim) return X - x0 < Y - y0 ? inR : inL
    if (X < x0 + rim + 0.55) return sh
    if (h.roof === 'garden') return Math.floor(X * 3) % 2 ? '#b98d5c' : '#ad8152'
    return (Math.floor(X / 2) + Math.floor(Y / 2)) & 1 ? st.roof : fl2
  })
}
function airUnit(b: Brush, x: number, y: number, z: number, k = 1): void {
  b.box(x, x + 1.7 * k, y, y + 1.3 * k, z, z + Math.round(10 * k), '#d3d7da', {
    top: (a, c) => {
      const r = Math.hypot(a - x - 0.85 * k, c - y - 0.65 * k)
      return r < 0.5 * k ? (r < 0.14 ? '#c9ced3' : '#59616b') : '#d3d7da'
    },
    L: (u, v) => shade(v % 2 && u > 2 && u < 17 && v < 8 ? '#8c949c' : '#c3c8cc', 0.95),
  })
}
function hut(b: Brush, x: number, y: number, z: number, col = '#c9c2b4'): void {
  b.box(x, x + 3, y, y + 2.4, z, z + 26, col, {
    L: (u, v) => (u > 12 && u < 24 && v < 21 ? (u === 13 || u === 23 || v === 20 ? shade(col, 0.5) : u === 21 && v === 9 ? '#f4c430' : '#7d5a48') : shade(col, 0.86)),
  })
  b.top(x + 0.3, x + 2.7, y + 0.3, y + 2.1, z + 26, shade(col, 0.92))
}
function waterTank(b: Brush, x: number, y: number, z: number): void {
  const cx = b.X(x, y), cy = b.Y(x, y, z), R = 14, tone = ['#6f4630', '#a56a44', '#b87a50', '#a0643f', '#855236', '#6a4029']
  for (const [dx, dy] of [[-10, 0], [0, 5], [10, 0], [0, -5]] as const) {
    for (let v = 0; v < 18; v++) {
      b.put(cx + dx, cy + dy - v, SOFT)
      b.put(cx + dx + 1, cy + dy - v, '#5a5560')
    }
  }
  for (let i = -10; i <= 10; i++) b.put(cx + i, cy - 9 + Math.round((10 - Math.abs(i)) / 2), SOFT)
  const e = (d: number): number => Math.round(7 * Math.sqrt(Math.max(0, 1 - (d / (R + 0.5)) ** 2)))
  for (let d = -R; d <= R; d++) {
    const lo = cy - 15 + e(d), hi = cy - 41 + e(d)
    for (let yy = hi; yy <= lo; yy++) {
      const v = lo - yy, t = tone[Math.min(5, Math.floor(((d + R) / (2 * R + 1)) * 6))] as string
      b.put(cx + d, yy, Math.abs(d) === R || v === 0 ? INK : v === 6 || v === 18 ? '#4d4a55' : d % 5 === 0 ? shade(t, 0.86) : t)
    }
  }
  for (let d = -R - 1; d <= R + 1; d++) {
    const lo = cy - 41 + Math.round(7 * Math.sqrt(Math.max(0, 1 - (d / (R + 1.5)) ** 2))), hi = cy - 41 - 13 + Math.round((Math.abs(d) * 13) / (R + 1))
    for (let yy = hi; yy <= lo; yy++) b.put(cx + d, yy, yy === hi || yy === lo ? INK : d < -4 ? '#7b8290' : d < 5 ? '#666d7c' : '#535967')
  }
}
function aerial(b: Brush, x: number, y: number, z: number, h: number): void {
  const X = b.X(x, y), Y = b.Y(x, y, z)
  b.box(x - 0.4, x + 0.4, y - 0.4, y + 0.4, z, z + 4, '#8c949c')
  for (let v = 3; v < h; v++) b.put(X, Y - v, v % 6 < 3 ? '#d9dbe0' : '#c9473c')
  for (const [v, w] of [[h - 6, 3], [h - 11, 5], [h - 16, 4]] as const) for (let d = -w; d <= w; d++) b.put(X + d, Y - v, SOFT)
  const red: Paint = { day: '#ff4d3d', lit: '#ff4d3d', always: true }
  b.put(X, Y - h, red)
  b.put(X, Y - h - 1, red)
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -2]] as const) b.halo(X + dx, Y - h + dy, '#8a2f3c')
}
function dish(b: Brush, x: number, y: number, z: number): void {
  const X = b.X(x, y), Y = b.Y(x, y, z)
  for (let v = 0; v < 8; v++) b.put(X, Y - v, SOFT)
  const rows = ['..ooo..', '.owwwo.', 'owwwwwo', 'owwsswo', 'owssswo', '.osswo.', '..ooo..']
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] !== '.') b.put(X - 4 + i, Y - 14 + j, row[i] === 'o' ? SOFT : row[i] === 'w' ? '#e6e9ec' : '#aab2ba')
  })
}
function solar(b: Brush, x: number, y: number, z: number): void {
  for (let i = 0; i < 3; i++) {
    b.box(x + i * 1.5, x + i * 1.5 + 1.15, y, y + 3, z + 2, z + 5, '#2f4f8f', {
      top: (a, c) => (Math.floor((c - y) * 2.2) !== Math.floor((c - y - 0.1) * 2.2) ? '#8fb0dd' : Math.floor((a - x - i * 1.5) * 1.8) ? '#2f4f8f' : '#3b60a6'),
    })
  }
}
function skylight(b: Brush, x: number, y: number, z: number): void {
  b.box(x, x + 2.2, y, y + 1.7, z, z + 5, '#c9ced3', { top: (a, c) => ((a - x) % 0.75 < 0.1 || (c - y) % 0.85 < 0.1 ? '#e6e9ec' : { day: '#86bcd6', lit: '#ffdf8e' }) })
}
function chimney(b: Brush, x: number, y: number, z: number): void {
  b.box(x, x + 0.8, y, y + 0.8, z, z + 15, '#a5644e')
  b.box(x - 0.1, x + 0.9, y - 0.1, y + 0.9, z + 15, z + 17, '#d9c9ae')
}
function planter(b: Brush, x0: number, x1: number, y0: number, y1: number, z: number): void {
  b.box(x0, x1, y0, y1, z, z + 6, '#4f9a4c', { L: '#a55a38', R: '#84452b', top: (a, c) => (draw(Math.floor(a * 5), Math.floor(c * 5)) < 0.3 ? '#6dbd5e' : '#4f9a4c') })
}

const ROOFS: Record<RoofName, (b: Brush, h: House, z: number) => void> = {
  technical(b, h, z) {
    hut(b, h.x0 + 1, h.y0 + 1, z)
    b.box(h.x0 + 4.4, h.x1 - 1.4, h.y0 + 1.6, h.y0 + 2.15, z, z + 6, '#b9bec3')
    airUnit(b, h.x1 - 3, h.y0 + 2.6, z)
    airUnit(b, h.x1 - 5.4, h.y0 + 3.2, z)
    airUnit(b, h.x1 - 3, h.y0 + 4.6, z)
    if (h.y1 - h.y0 > 7) {
      skylight(b, h.x0 + 1.6, h.y1 - 3, z)
      dish(b, h.x1 - 1.6, h.y1 - 1.6, z)
    }
  },
  tank(b, h, z) {
    aerial(b, h.x0 + 1.2, h.y0 + (h.y1 - h.y0) * 0.55, z, 30)
    const [x, y] = h.tank ?? [h.x0 + (h.x1 - h.x0) * 0.46, h.y0 + (h.y1 - h.y0) * 0.4]
    waterTank(b, x, y, z)
    chimney(b, h.x1 - 1.8, h.y0 + (h.tank ? 5.2 : 3.4), z)
    airUnit(b, h.x0 + 1.2, h.y1 - 2.6, z)
    airUnit(b, h.x0 + 3.4, h.y1 - 2.6, z)
  },
  aerials(b, h, z) {
    hut(b, h.x0 + 1.2, h.y0 + 1, z, '#b9bec6')
    aerial(b, h.x0 + 5.6, h.y0 + 1.6, z, 52)
    aerial(b, h.x0 + 7.4, h.y0 + 2.6, z, 36)
    dish(b, h.x0 + 2, h.y1 - 2.6, z)
    dish(b, h.x0 + 4, h.y1 - 1.8, z)
    solar(b, h.x1 - 5.4, h.y1 - 4.4, z)
  },
  garden(b, h, z) {
    planter(b, h.x0 + 0.8, h.x1 - 0.8, h.y0 + 0.8, h.y0 + 1.9, z)
    tree(b, h.x0 + 2, h.y0 + 1.5, z + 5, 2, 1)
    tree(b, h.x0 + 4.6, h.y0 + 1.5, z + 5, 1, 2)
    tree(b, h.x1 - 2, h.y0 + 1.5, z + 5, 2, 3)
    planter(b, h.x0 + 0.8, h.x0 + 1.9, h.y0 + 3, h.y1 - 1, z)
    tree(b, h.x0 + 1.4, h.y1 - 2, z + 5, 2, 5)
    hut(b, h.x1 - 4, h.y0 + 2.6, z, '#d9cdb6')
    b.box(h.x0 + 3.4, h.x0 + 4.8, h.y1 - 2.4, h.y1 - 1.4, z + 5, z + 7, '#e6dcc2')
  },
}

export function house(b: Brush, h: House): void {
  const top = h.f * FLOOR + 7
  roofPlane(b, h)
  b.faceL(h.x0, h.x1, h.y1, GZ, top, wallTex(b, h, 'L'))
  b.faceR(h.x1, h.y0, h.y1, GZ, top, wallTex(b, h, 'R'))
  b.edges(h.x0, h.x1, h.y0, h.y1, GZ, top)
  ROOFS[h.roof](b, h, h.f * FLOOR)
  // the front parapets pass again in front of what stands on the roof
  const cop = STYLES[h.style].band
  b.faceL(h.x0, h.x1, h.y1, top - 2, top, shade(cop, 1.12))
  b.faceR(h.x1, h.y0, h.y1, top - 2, top, shade(cop, 0.95))
}

// A shop of one storey.
export function shop(b: Brush, s: Shop): void {
  const q0 = GZ
  const front = (k: number): Tex => (u, v, w) =>
    v >= 38 ? shade(s.band, k * (v >= 41 ? 1.1 : 0.95)) : v < 2 ? shade(s.band, k * 0.7) : (shopfront(b, u, v < 28 ? v + 1 : Math.min(45, v + 7 - (v < 30 ? 7 : 0) + (v < 30 ? 0 : 1)), w, s.seed, k, s.wall, s.band, '#5b4a44') ?? shade('#7fb0c8', k))
  b.top(s.x0, s.x1, s.y0, s.y1, q0 + 43, (gx, gy) => {
    if (gx < s.x0 + 0.35 || gx > s.x1 - 0.35 || gy < s.y0 + 0.35 || gy > s.y1 - 0.35) return shade(s.band, 1.1)
    const X = gx - 0.4, Y = gy - 0.4
    if (X < s.x0 + 0.35 || Y < s.y0 + 0.35) return shade(s.band, 0.7)
    return Math.floor(X * 1.5) & 1 ? s.roofc : shade(s.roofc, 0.92)
  })
  b.faceL(s.x0, s.x1, s.y1, q0, q0 + 43, front(1))
  b.faceR(s.x1, s.y0, s.y1, q0, q0 + 43, front(0.85))
  b.edges(s.x0, s.x1, s.y0, s.y1, q0, q0 + 43, INK)
  airUnit(b, s.x0 + 0.8, s.y0 + 0.9, q0 + 39, 0.75)
  airUnit(b, s.x0 + 2.6, s.y0 + 0.9, q0 + 39, 0.75)
  chimney(b, s.x0 + 0.9, s.y1 - 1.6, q0 + 39)
}
```

- [ ] **Step 4: Run it, it passes**

Run: `rtk bun test ./web/city/house.spec.ts`
Expected (green): 7 pass, 0 fail.

- [ ] **Step 5: Commit**

```bash
rtk git add web/city/house.spec.ts web/city/house.ts
rtk git commit -m "feat(web): neighbour buildings and shops"
```


---

### Task 4: The authored plan and the ground

The plan of the mockups (with the changes listed under "Where the spec leaves a choice") and the ground: roads every 24 cells, pavements, crossings, pools of light found by ground cell, a dithered end in the haze.

**Files:** `web/city/ground.spec.ts`, `web/city/plan.ts`, `web/city/ground.ts`

- [ ] **Step 1: Write the failing test**

Create `web/city/ground.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { RD, RW } from '../layout'
import { Brush, type Look } from './brush'
import { CITY_END, CURB, ground, groundAt, HALF, Lights, ROADS_X, ROADS_Y } from './ground'
import { HOUSES, PROPS, SHOPS } from './plan'

const DAY: Look = { mul: [1, 1, 1], glow: 0, haze: [176, 222, 246], share: 0, shutters: false }
const onRoad = (v: number, roads: readonly number[], half: number): boolean => roads.some((r) => Math.abs(v - r) < half)
const boxes = [...HOUSES, ...SHOPS]

describe('plan', () => {
  test('no two buildings overlap', () => {
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!
      expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true)
    }
  })
  test('no building stands on a road or its kerb, or on our plot', () => {
    for (const b of boxes) {
      for (const r of ROADS_X) expect(b.x1 <= r - HALF - CURB || b.x0 >= r + HALF + CURB).toBe(true)
      for (const r of ROADS_Y) expect(b.y1 <= r - HALF - CURB || b.y0 >= r + HALF + CURB).toBe(true)
      expect(b.x1 <= 0 || b.x0 >= RW || b.y1 <= 0 || b.y0 >= RD).toBe(true)
    }
  })
  test('nothing tall stands on the camera side', () => {
    for (const h of HOUSES) expect(h.x0 > 18 || h.y0 > 19).toBe(false)
  })
  test('nothing of the plan stands on a road, and no car or person stays on the four streets around us', () => {
    const streets = { x: [-5.175, 20.575], y: [-5.175, 21.575] }
    for (const p of PROPS) {
      expect(onRoad(p.x, ROADS_X, HALF) && p.t !== 'car').toBe(false)
      expect(onRoad(p.y, ROADS_Y, HALF) && p.t !== 'car').toBe(false)
      if (p.t === 'car') expect(onRoad(p.axis === 'y' ? p.x : p.y, p.axis === 'y' ? streets.x : streets.y, HALF)).toBe(false)
      if (p.t === 'man') expect(p.x > 2 && p.x < 16 && p.y > 26).toBe(true) // only the one in the square
    }
  })
})

describe('ground', () => {
  test('the two streets before us and the two behind are roads, our pavement is around the building', () => {
    for (const [x, y] of [[20.575, 8], [8, 21.575], [-5.175, 8], [8, -5.175]] as const) expect(groundAt(x, y)).toMatch(/#4a4d5a|#e6dfb8/)
    for (const [x, y] of [[8, 17.5], [16.5, 8], [-1, 8], [8, -1]] as const) expect(['#bfb9aa', '#c8c2b4']).toContain(groundAt(x, y))
  })
  test('the crossings are behind us only', () => {
    const colours = (y: number) => new Set(Array.from({ length: 40 }, (_, i) => groundAt(-7 + i * 0.1, y)))
    expect(colours(-2.4).has('#d6d3c8')).toBe(true)
    expect(colours(19).has('#d6d3c8')).toBe(false)
  })
  test('the roads go on every 24 cells, on both sides', () => {
    for (const roads of [ROADS_X, ROADS_Y]) for (let i = 1; i < roads.length; i++) expect(Math.abs(roads[i]! - roads[i - 1]! - 24)).toBeLessThan(2.8)
    expect(groundAt(44.575, 60)).toMatch(/#4a4d5a|#e6dfb8/)
  })
  test('a lamp lights the ground under it and around it, a shop window the pavement before it', () => {
    const l = new Lights([[0, 0]], [[10, 12, 0, 4]])
    expect([l.at(0.2, 0.2, 0), l.at(2, 0, 0), l.at(2.6, 0, 1), l.at(2.6, 0, 0), l.at(4, 0, 1)]).toEqual([2, 1, 1, 0, 0])
    expect([l.at(10.5, 2, 0), l.at(11.5, 2, 0), l.at(11.5, 2, 1), l.at(13, 2, 1)]).toEqual([1, 0, 1, 0])
  })
  test('the ground ends in the haze and covers every pixel nearer than that', () => {
    const b = new Brush(300, 500, 150, 420, DAY)
    ground(b, new Lights([], []))
    const alpha = (y: number) => Array.from({ length: b.w }, (_, x) => b.buf[(y * b.w + x) * 4 + 3]!)
    const end = b.oy + 6 + CITY_END * 6
    expect(alpha(end - 45).every((a) => a === 0)).toBe(true)
    for (const y of [end + 1, end + 80, 499]) expect(alpha(y).every((a) => a === 255)).toBe(true)
  })
})
```

- [ ] **Step 2: Run it, it fails**

Run: `rtk bun test ./web/city/ground.spec.ts`
Expected (red): 0 pass, 1 fail, 1 error.

- [ ] **Step 3: Write the code**

Create `web/city/plan.ts`:

```ts
// The plan of the city around our building, in cells. Our building stands on 0..16 by 0..17; the viewer is towards +gx and +gy.
import type { House, Shop } from './house'

export const HOUSES: readonly House[] = [
  // the block on the left, across the lane
  { x0: -19, x1: -9, y0: 7.4, y1: 17.4, f: 4, style: 'brick', roof: 'tank', seed: 11, shop: 'R', tank: [-11.2, 9.8] },
  { x0: -18, x1: -9, y0: -1.2, y1: 7, f: 2, style: 'cream', roof: 'garden', seed: 23, shop: 'R' },
  { x0: -25, x1: -19.6, y0: -1.2, y1: 11, f: 4, style: 'slate', roof: 'technical', seed: 37 },
  // the corner behind us
  { x0: -17, x1: -9, y0: -17.5, y1: -9, f: 2, style: 'sage', roof: 'technical', seed: 41, shop: 'RL' },
  { x0: -25.2, x1: -17.6, y0: -17, y1: -9, f: 3, style: 'pink', roof: 'tank', seed: 53 },
  { x0: -18, x1: -9, y0: -25.2, y1: -18, f: 4, style: 'concrete', roof: 'aerials', seed: 61 },
  // the block on the right
  { x0: 6.2, x1: 16.4, y0: -19, y1: -9, f: 7, style: 'slate', roof: 'aerials', seed: 71, shop: 'L' },
  { x0: -1.2, x1: 5.8, y0: -17, y1: -9, f: 3, style: 'pink', roof: 'garden', seed: 83, shop: 'L' },
  { x0: -1.2, x1: 7, y0: -25.2, y1: -19.6, f: 9, style: 'cream', roof: 'tank', seed: 97 },
  // the second row
  { x0: -43, x1: -33, y0: -1.2, y1: 8.8, f: 2, style: 'concrete', roof: 'aerials', seed: 101 },
  { x0: -42, x1: -33, y0: -24, y1: -16, f: 2, style: 'brick', roof: 'technical', seed: 113 },
  { x0: -25, x1: -16, y0: -42, y1: -33, f: 2, style: 'cream', roof: 'tank', seed: 127 },
  { x0: -1.2, x1: 7.3, y0: -42, y1: -33, f: 3, style: 'brick', roof: 'technical', seed: 131 },
]
export const SHOPS: readonly Shop[] = [{ x0: 25.8, x1: 30.4, y0: 7.2, y1: 11.6, wall: '#dfe0dc', band: '#3f6f73', roofc: '#5f9a98', seed: 8 }]

export const LAMPS: readonly (readonly [number, number])[] = [
  [-7.9, 3.2], [-7.9, 11.4], [-7.9, -2.2], [3, -7.9], [11.6, -7.9], [-2.2, -7.9], [-25.6, -7.9], [-14, -7.9], [-7.9, -14], [-7.9, -22], [2, -26.6], [-26.6, 3], [-26.6, -14],
  [1.5, 24.5], [12.5, 24.5], [23.5, 0.5], [23.5, 11.5],
]

// `front` is what stands on the camera side of the street: it is drawn over our building and over the life of the street.
export type Prop =
  | { t: 'tree'; x: number; y: number; k: number; front?: boolean }
  | { t: 'bench'; x: number; y: number; front?: boolean }
  | { t: 'lamp'; x: number; y: number; front?: boolean }
  | { t: 'car'; x: number; y: number; axis: 'x' | 'y'; c: string; front?: boolean }
  | { t: 'man'; x: number; y: number; h: string; c: string; front?: boolean }

const tree = (x: number, y: number, k: number, front = false): Prop => ({ t: 'tree', x, y, k, front })
const parked = (x: number, y: number, axis: 'x' | 'y', c: string, front = false): Prop => ({ t: 'car', x, y, axis, c, front })
const man = (x: number, y: number, h: string, c: string, front = false): Prop => ({ t: 'man', x, y, h, c, front })

// No car is parked and nobody stands on the four streets around us: the life of the street is there.
export const PROPS: readonly Prop[] = [
  ...LAMPS.map(([x, y]): Prop => ({ t: 'lamp', x, y, front: y > 24 || x > 23 })),
  // the streets on the left and at the back
  ...[0.6, 5.6, 8.8, 14.2, 17].map((y, i) => tree(-8.1, y, i % 2)),
  ...[0.4, 5.8, 9, 14.4].map((x, i) => tree(x, -8.1, (i + 1) % 2)),
  ...[-11, -17, -23].map((x) => tree(x, -8.1, 0)),
  ...[-11, -17.6, -23].map((y) => tree(-8.1, y, 1)),
  tree(-22, 14, 0), tree(-23, 16, 1), tree(-36, 11, 0), tree(-40, 13, 0), tree(-35, 15, 1),
  tree(-2.3, -31.8, 0), tree(10, -36, 0), tree(13, -34, 1), tree(12, -40, 0),
  parked(-30.8, 2, 'y', '#3f78c9'), parked(-29, -13, 'y', '#d8493f'), parked(-13, -30.6, 'x', '#f0b030'), parked(3, -29, 'x', '#e9e4d8'),
  // the camera side: a square on the left, a car park on the right, nothing higher than a tree
  tree(4.4, 26.2, 0, true), tree(3.2, 25.8, 1, true), tree(7, 26, 2, true), tree(13.4, 26.4, 0, true), tree(10.4, 25.9, 1, true), tree(11.4, 29.6, 0, true), tree(8, 30, 0, true),
  { t: 'bench', x: 8, y: 26.9, front: true },
  man(9.6, 28.1, '#c8452f', '#2fb8a8', true), // somebody in the square: those who walk the streets are alive, in street.ts
  tree(25.2, 5.6, 0, true), tree(24.9, 3.2, 1, true), tree(26.6, 4.4, 0, true),
  parked(25.1, 12.75, 'x', '#3f78c9', true), parked(25.1, 14.75, 'x', '#d8493f', true),
]
```

Create `web/city/ground.ts`:

```ts
// The ground of the city: roads and pavements on two axes, then what fills the blocks. Each pixel is found on the grid, faded by its distance, and lit by the lamps and the shop windows.
import { draw, GZ, rgb, type Brush, type Paint } from './brush'

// The middle of the roads, on the two axes. Our two streets are those at 20.575 and 21.575, the two behind are at -5.175; they go on every 24 cells.
export const ROADS_X = [-101.2, -77.2, -53.2, -29.2, -5.175, 20.575, 44.575, 68.575, 92.575] as const
export const ROADS_Y = [-101.2, -77.2, -53.2, -29.2, -5.175, 21.575, 45.575, 69.575, 93.575] as const
export const HALF = 1.825 // half a road
export const CURB = 0.35
export const WALK = 1.65

// The distance to the nearest road: the roads are in order, so the middles between two of them say which one. Asked twice for every pixel of the ground.
const middles = (roads: readonly number[]): Float64Array => Float64Array.from(roads.slice(1), (r, i) => (r + (roads[i] as number)) / 2)
const AT_X = Float64Array.from(ROADS_X), AT_Y = Float64Array.from(ROADS_Y), MID_X = middles(ROADS_X), MID_Y = middles(ROADS_Y)
const near = (v: number, roads: Float64Array, mids: Float64Array): number => {
  let i = 0
  while (i < mids.length && v > (mids[i] as number)) i++
  return v - (roads[i] as number)
}
const chess = (gx: number, gy: number): number => (Math.floor(gx) + Math.floor(gy)) & 1

function square(gx: number, gy: number): string {
  if (gy < 25.35) return '#4d8a48'
  if (Math.abs(gx - 5.6) < 0.6 || Math.abs(gy - 28) < 0.55 || (gx > 14.6 && gx < 15.4)) return '#d9c8a0'
  if (gx > 15.4) return chess(gx, gy) ? '#bfb9aa' : '#c8c2b4'
  return draw(Math.floor(gx * 3), Math.floor(gy * 3)) < 0.1 ? '#92c26a' : chess(gx, gy) ? '#76a857' : '#7eb05d'
}
function parking(gx: number, gy: number): string {
  if (gx < 24.35) return '#4d8a48'
  if (gy < 12.2 && gy > 6.6) return chess(gx, gy) ? '#bfb9aa' : '#c8c2b4'
  if (gy >= 12.2) {
    const m = (gy - 12.4) % 2
    return gx > 24.8 && gx < 28.3 && m < 0.1 ? '#d6d3c8' : '#5b5e6b'
  }
  return chess(gx, gy) ? '#76a857' : '#7eb05d'
}

// The colour of the ground at a place. `block` gives the ground of a generated block, null on the authored plan.
export function groundAt(gx: number, gy: number, block: (gx: number, gy: number) => string | null = () => null): string {
  const dx = near(gx, AT_X, MID_X), dy = near(gy, AT_Y, MID_Y), ax = Math.abs(dx), ay = Math.abs(dy)
  const ours = gx > -3 && gy > -3 // our own pavement, around the building
  const inX = ax < HALF, inY = ay < HALF, back = gx < 18.4 && gy < 19.4
  if (inX || inY) {
    if (inX && inY) return '#4a4d5a'
    const d = inX ? dx : dy, t = inX ? gy : gx, o = inX ? ay : ax
    if (o > HALF + CURB + 0.1 && o < HALF + CURB + 1.5 && !(gx > 17 || gy > 18)) return Math.floor((d + 9) * 2.2) & 1 ? '#d6d3c8' : '#4a4d5a' // a crossing
    if (Math.abs(d) < 0.085 && o > HALF + 2 && (((t + 100.1) % 2) + 2) % 2 < 1.1) return '#e6dfb8'
    return '#4a4d5a'
  }
  if ((ax < HALF + CURB && ay >= HALF) || (ay < HALF + CURB && ax >= HALF)) return '#e8e3d6'
  const walk = ax < HALF + CURB + WALK || ay < HALF + CURB + WALK || (ours && back)
  if (walk) return chess(gx, gy) ? '#bfb9aa' : '#c8c2b4'
  const own = block(gx, gy)
  if (own !== null) return own
  if (gy > 24 && gx < 18) return square(gx, gy)
  if (gx > 24) return parking(gx, gy)
  if ((gx < -9 && gx > -25.4 && gy < 18 && gy > -25.4) || (gy < -9 && gy > -25.4 && gx > -9 && gx < 17)) return chess(gx, gy) ? '#a9a396' : '#b2ac9f' // a yard
  return draw(Math.floor(gx * 2), Math.floor(gy * 2)) < 0.14 ? '#83b060' : chess(gx, gy) ? '#739f56' : '#7aa75b' // gardens
}

// ---------- the light on the ground ----------
export type Spill = readonly [number, number, number, number] // the pool in front of a shop window: x0, x1, y0, y1
// The lamps and pools that can reach a cell, so a pixel looks at a few of them and not at all of them.
export class Lights {
  private lamps = new Map<number, (readonly [number, number])[]>()
  private spills = new Map<number, Spill[]>()

  constructor(lamps: Iterable<readonly [number, number]>, spills: Iterable<Spill>) {
    const R = Math.sqrt(7.4)
    for (const l of lamps) this.file(this.lamps, l, l[0] - R, l[0] + R, l[1] - R, l[1] + R)
    for (const s of spills) this.file(this.spills, s, s[0], s[1], s[2], s[3])
  }

  private file<T>(map: Map<number, T[]>, v: T, x0: number, x1: number, y0: number, y1: number): void {
    for (let x = Math.floor(x0); x <= Math.floor(x1); x++) {
      for (let y = Math.floor(y0); y <= Math.floor(y1); y++) {
        const k = x * 4096 + y
        const list = map.get(k)
        if (list) list.push(v)
        else map.set(k, [v])
      }
    }
  }

  // 2 under a lamp, 1 near one or before a shop window, 0 in the dark. `odd` is the checkerboard that dithers the edges.
  at(gx: number, gy: number, odd: number): 0 | 1 | 2 {
    const k = Math.floor(gx) * 4096 + Math.floor(gy)
    let p: 0 | 1 | 2 = 0
    for (const [lx, ly] of this.lamps.get(k) ?? []) {
      const d = (gx - lx) ** 2 + (gy - ly) ** 2
      if (d < 2.2) p = 2
      else if (p < 1 && (d < 6.2 || (d < 7.4 && odd))) p = 1
    }
    if (p) return p
    for (const [a, b, c, d] of this.spills.get(k) ?? []) if (gx > a && gx < b && gy > c && gy < d && (gx - a <= b - gx || odd)) return 1
    return 0
  }
}

export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
export const CITY_END = -56 // the ground ends here (gx + gy), dithered into the haze

export function ground(b: Brush, lights: Lights, block?: (gx: number, gy: number) => string | null): void {
  const oy = b.oy - GZ
  for (let y = Math.max(0, oy + (CITY_END - 6) * 6 - 2); y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const c = (x + 0.99 - b.ox) / 12, s = (y + 0.99 - oy) / 6, gx = (s + c) / 2, gy = (s - c) / 2
      // the dither follows the world, not the buffer, so every page draws the same ground
      const wx = x - b.ox, wy = y - b.oy + 90
      const bayer = ((BAYER[(wy & 3) * 4 + (wx & 3)] as number) + 0.5) / 16
      if (s < CITY_END - bayer * 6) continue
      const l = Math.max(0, Math.min(0.88, (-s - 8) / 62))
      b.hz = Math.floor(l / 0.08 + bayer * 0.5 + 0.25) * 0.08
      const col = groundAt(gx, gy, block)
      const p = b.look.glow > 0 ? lights.at(gx, gy, (x - b.ox + y - b.oy) & 1) : 0
      b.put(x, y, p ? pool(col, p) : col)
    }
  }
  b.hz = 0
}

const pools = [new Map<string, Paint>(), new Map<string, Paint>()] as const
function pool(col: string, p: 1 | 2): Paint {
  const seen = pools[p - 1] as Map<string, Paint>
  let v = seen.get(col)
  if (!v) {
    const k = p === 2 ? [0.98, 0.84, 0.62] : [0.72, 0.7, 0.74]
    const [r, g, b] = rgb(col)
    v = { day: col, lit: [r * (k[0] as number), g * (k[1] as number), b * (k[2] as number)] }
    seen.set(col, v)
  }
  return v
}
```

- [ ] **Step 4: Run it, it passes**

Run: `rtk bun test ./web/city/ground.spec.ts`
Expected (green): 9 pass, 0 fail.

- [ ] **Step 5: Commit**

```bash
rtk git add web/city/ground.spec.ts web/city/plan.ts web/city/ground.ts
rtk git commit -m "feat(web): plan and ground of the city"
```


---

### Task 5: Generated blocks

What lies beyond the authored plan on a large page, from the position of each block alone.

**Files:** `web/city/generate.spec.ts`, `web/city/generate.ts`

- [ ] **Step 1: Write the failing test**

Create `web/city/generate.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { FLOOR } from './brush'
import { CURB, HALF, ROADS_X, ROADS_Y } from './ground'
import { authored, blockGround, blocksIn, cameraSide, CITY_TOP, generate, inside } from './generate'

const ALL = ROADS_X.slice(1).flatMap((_, i) => ROADS_Y.slice(1).map((_2, j) => [i, j] as const)).filter(([i, j]) => !authored(i, j))

describe('generated blocks', () => {
  test('the same block is always the same', () => {
    for (const [i, j] of ALL) expect(generate(i, j)).toEqual(generate(i, j))
  })
  test('the camera side holds only squares, car parks, courts and shops of one storey', () => {
    let low = 0
    for (const [i, j] of ALL) {
      const b = generate(i, j)
      if (!cameraSide(i, j)) { expect(b.kind).toBe('tall'); continue }
      low++
      expect(b.houses).toEqual([])
      expect(['square', 'carpark', 'court', 'shops']).toContain(b.kind)
      for (const s of b.shops) expect(s.x1 - s.x0).toBeLessThan(5)
    }
    expect(low).toBeGreaterThan(20)
    expect(new Set(ALL.filter(([i, j]) => cameraSide(i, j)).map(([i, j]) => generate(i, j).kind)).size).toBe(4)
  })
  test('two blocks of the camera side that touch are never alike', () => {
    for (const [i, j] of ALL) {
      if (!cameraSide(i, j)) continue
      for (const [a, b] of [[i + 1, j], [i, j + 1], [i + 1, j + 1], [i + 1, j - 1]] as const) {
        if (ALL.some(([p, q]) => p === a && q === b) && cameraSide(a, b)) expect(generate(a, b).kind).not.toBe(generate(i, j).kind)
      }
    }
  })
  test('nothing generated stands higher than the canvas of the city takes', () => {
    for (const [i, j] of ALL) for (const h of generate(i, j).houses) expect((h.x0 + h.y0) * 6 - h.f * FLOOR - 64).toBeGreaterThanOrEqual(CITY_TOP)
  })
  test('generated buildings keep inside their block: none on a road, none into another', () => {
    for (const [i, j] of ALL) {
      const { houses, shops } = generate(i, j), all = [...houses, ...shops], k = inside(i, j)
      for (const a of all) {
        expect(a.x0 >= k.x0 - 0.01 && a.x1 <= k.x1 + 0.01 && a.y0 >= k.y0 - 0.01 && a.y1 <= k.y1 + 0.01).toBe(true)
        for (const r of ROADS_X) expect(a.x1 <= r - HALF - CURB || a.x0 >= r + HALF + CURB).toBe(true)
        for (const b of all) if (a !== b) expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0).toBe(true)
      }
    }
  })
  test('the blocks of the plan are left to it', () => {
    expect(ALL.length).toBe((ROADS_X.length - 1) * (ROADS_Y.length - 1) - 10)
    expect(blockGround(8, 8)).toBeNull()
    expect(blockGround(8, 33)).toBeNull()
    expect(blockGround(56, 33)).not.toBeNull()
  })
  test('a larger buffer shows every block a smaller one shows, and more', () => {
    const small = blocksIn(500, 900, 256, 640), large = blocksIn(1280, 1076, 646, 640)
    for (const b of small) expect(large).toContainEqual(b)
    expect(large.length).toBeGreaterThan(small.length)
  })
})
```

- [ ] **Step 2: Run it, it fails**

Run: `rtk bun test ./web/city/generate.spec.ts`
Expected (red): 0 pass, 1 fail, 1 error.

- [ ] **Step 3: Write the code**

Create `web/city/generate.ts`:

```ts
// What lies beyond the authored plan, for large pages: the streets go on every 24 cells, and each block between them is filled from its own position, so every page and every day see the same city.
import { draw } from './brush'
import { CITY_END, CURB, HALF, ROADS_X, ROADS_Y, WALK } from './ground'
import type { House, RoofName, Shop, StyleName } from './house'
import type { Prop } from './plan'

export const CITY_TOP = -640 // nothing of the city stands higher than this above the room's origin

export type Kind = 'tall' | 'square' | 'carpark' | 'court' | 'shops'
export type Block = { kind: Kind; houses: House[]; shops: Shop[]; props: Prop[] }

// The blocks that the authored plan fills, by the two roads they start at: ours, and those of HOUSES and of the square and the car park.
// a table and not a set of names: the ground asks for every pixel
const AUTHORED = new Uint8Array(ROADS_X.length * ROADS_Y.length)
for (const [x, y] of [[-5.175, -5.175], [-29.2, -5.175], [-29.2, -29.2], [-5.175, -29.2], [-53.2, -5.175], [-53.2, -29.2], [-29.2, -53.2], [-5.175, -53.2], [-5.175, 21.575], [20.575, -5.175]] as const) AUTHORED[ROADS_X.indexOf(x) * ROADS_Y.length + ROADS_Y.indexOf(y)] = 1
export const authored = (i: number, j: number): boolean => AUTHORED[i * ROADS_Y.length + j] === 1

// The camera side: what is in front of the far pavement of the street before us, or towards the viewer of us. It stays low.
export const cameraSide = (i: number, j: number): boolean => {
  const x0 = ROADS_X[i] as number, y0 = ROADS_Y[j] as number
  return y0 >= 21.575 || (x0 + (ROADS_X[i + 1] as number) + y0 + (ROADS_Y[j + 1] as number)) / 2 > 20
}

// A block of the camera side is one of four, in turn along the roads, so no two that touch are alike.
const LOW = ['square', 'carpark', 'court', 'shops'] as const
const lowKind = (i: number, j: number): Kind => LOW[(i + 2 * j) % LOW.length] as Kind

const STYLE: readonly StyleName[] = ['brick', 'slate', 'cream', 'sage', 'pink', 'concrete']
const ROOF: readonly RoofName[] = ['technical', 'tank', 'aerials', 'garden']
const SHOPFRONTS = [['#dfe0dc', '#3f6f73', '#5f9a98'], ['#d6c8a6', '#8a5a44', '#b5806a'], ['#c9ced9', '#4c546b', '#8791a6']] as const
const CARS = ['#d8493f', '#3f78c9', '#e9e4d8', '#f0b030', '#3f9a7a']
const LOT = 7.6 // the side of a building: four to a block, with a lane of one cell between them
const ROOF_RISE = 64 // how far above its walls the things on a roof reach
const at = <T>(list: readonly T[], k: number): T => list[Math.floor(k * list.length)] as T

// The inside of a block, within its pavements.
export const inside = (i: number, j: number): { x0: number; x1: number; y0: number; y1: number } => {
  const edge = HALF + CURB + WALK
  return { x0: (ROADS_X[i] as number) + edge, x1: (ROADS_X[i + 1] as number) - edge, y0: (ROADS_Y[j] as number) + edge, y1: (ROADS_Y[j + 1] as number) - edge }
}

export function generate(i: number, j: number): Block {
  const r = (...k: number[]): number => draw(i, j, ...k)
  const { x0, x1, y0, y1 } = inside(i, j)
  const low = cameraSide(i, j)
  const kind: Kind = low ? lowKind(i, j) : 'tall'
  const out: Block = { kind, houses: [], shops: [], props: [] }
  const seen = (x: number, y: number): boolean => x + y > CITY_END // nothing stands beyond the end of the ground
  const tree = (x: number, y: number, k: number): void => { if (seen(x, y)) out.props.push({ t: 'tree', x, y, k, front: low }) }
  const lamp = (x: number, y: number): void => { if (seen(x, y)) out.props.push({ t: 'lamp', x, y, front: low }) }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  if (kind === 'tall') {
    for (let q = 0; q < 4; q++) {
      const lx = q % 2 ? x1 - LOT : x0, ly = q > 1 ? y1 - LOT : y0
      const room = Math.floor((-CITY_TOP - ROOF_RISE + (lx + ly) * 6) / 52) // as high as the canvas of the city takes
      const f = Math.min(room, 2 + Math.floor(r(q, 2) * 5))
      if (!seen(lx + LOT / 2, ly + LOT / 2)) continue
      if (r(q, 1) < 0.15 || f < 2) {
        tree(lx + 2, ly + 3, 0)
        tree(lx + 5, ly + 5, 1)
        continue
      }
      const s = r(q, 5)
      out.houses.push({ x0: lx, x1: lx + LOT, y0: ly, y1: ly + LOT, f, style: at(STYLE, r(q, 3)), roof: at(ROOF, r(q, 4)), seed: 200 + Math.floor(r(q, 6) * 9000), ...(s < 0.25 ? { shop: 'L' as const } : s < 0.45 ? { shop: 'R' as const } : {}) })
    }
  } else if (kind === 'square') {
    for (let q = 0; q < 7; q++) tree(x0 + 1 + r(q, 1) * (x1 - x0 - 2), q % 2 ? y0 + 1 + r(q, 2) * 4 : y1 - 1 - r(q, 2) * 4, Math.floor(r(q, 3) * 3))
    if (seen(cx, cy)) out.props.push({ t: 'bench', x: cx - 2.5, y: cy - 1.4, front: true })
  } else if (kind === 'carpark') {
    for (let q = 0; q < 6; q++) {
      const x = q % 2 ? x1 - 4.4 : x0 + 1.4, y = y0 + 1.6 + Math.floor(q / 2) * 4.6
      if (r(q, 1) < 0.65 && seen(x, y)) out.props.push({ t: 'car', x, y, axis: 'x', c: at(CARS, r(q, 2)), front: true })
    }
  } else if (kind === 'court') {
    for (const [dx, dy] of [[0.5, 0.5], [0.5, 8], [14.5, 0.5], [14.5, 14.5], [8, 14.8]] as const) tree(x0 + dx, y0 + dy, 1)
  } else {
    for (let q = 0; q < 3; q++) {
      const [wall, band, roofc] = at(SHOPFRONTS, r(q, 1))
      const x = x0 + (q % 2) * 9.5 + 1, y = y0 + (q > 1 ? 9.5 : 1)
      if (seen(x, y)) out.shops.push({ x0: x, x1: x + 4.6, y0: y, y1: y + 4.4, wall, band, roofc, seed: 300 + Math.floor(r(q, 2) * 9000) })
    }
    tree(x1 - 2, y1 - 2, 0)
  }
  lamp((ROADS_X[i + 1] as number) - 2.72, cy)
  lamp(cx, (ROADS_Y[j + 1] as number) - 2.72)
  return out
}

const indexOf = (v: number, roads: readonly number[]): number => {
  let i = 0
  while (i < roads.length - 2 && v >= (roads[i + 1] as number)) i++
  return i
}

// The ground inside a generated block, null where the plan has its own.
export function blockGround(gx: number, gy: number): string | null {
  const i = indexOf(gx, ROADS_X), j = indexOf(gy, ROADS_Y)
  if (authored(i, j)) return null
  const { x0, x1, y0, y1 } = inside(i, j)
  const chess = (Math.floor(gx) + Math.floor(gy)) & 1
  const u = gx - x0, v = gy - y0, w = x1 - x0, d = y1 - y0
  if (!cameraSide(i, j)) return chess ? '#a9a396' : '#b2ac9f' // a yard
  const kind = lowKind(i, j)
  if (kind === 'square') return Math.abs(u - w / 2) < 0.6 || Math.abs(v - d / 2) < 0.6 ? '#d9c8a0' : chess ? '#76a857' : '#7eb05d'
  if (kind === 'carpark') return (v - 1.2) % 2.3 < 0.12 && (u < 5 || u > w - 5) ? '#d6d3c8' : '#5b5e6b'
  if (kind === 'shops') return chess ? '#bfb9aa' : '#c8c2b4'
  if (u < 1.5 || u > w - 1.5 || v < 1.5 || v > d - 1.5) return chess ? '#76a857' : '#7eb05d'
  const line = u < 1.7 || u > w - 1.7 || v < 1.7 || v > d - 1.7 || Math.abs(v - d / 2) < 0.1 || Math.abs(Math.hypot(u - w / 2, v - d / 2) - 2) < 0.1
  return line ? '#e8e3d6' : '#c4714f' // a court
}

// The blocks that can show in a buffer of w by h pixels with the room's origin at (ox, oy), authored ones left out.
export function blocksIn(w: number, h: number, ox: number, oy: number): Block[] {
  const out: Block[] = []
  for (let i = 0; i < ROADS_X.length - 1; i++) {
    for (let j = 0; j < ROADS_Y.length - 1; j++) {
      if (authored(i, j)) continue
      const { x0, x1, y0, y1 } = inside(i, j)
      const left = (x0 - y1) * 12, right = (x1 - y0) * 12, up = (x0 + y0) * 6 + CITY_TOP, down = (x1 + y1) * 6 + 40
      if (x1 + y1 <= CITY_END || right < -ox || left > w - ox || down < -oy || up > h - oy) continue
      out.push(generate(i, j))
    }
  }
  return out
}
```

- [ ] **Step 4: Run it, it passes**

Run: `rtk bun test ./web/city/generate.spec.ts`
Expected (green): 7 pass, 0 fail.

- [ ] **Step 5: Commit**

```bash
rtk git add web/city/generate.spec.ts web/city/generate.ts
rtk git commit -m "feat(web): generated blocks for large pages"
```


---

### Task 6: The three still layers

Horizon, city (with its cover map) and camera side, each drawn into a plain RGBA buffer.

**Files:** `web/city/layers.spec.ts`, `web/city/layers.ts`

- [ ] **Step 1: Write the failing test**

Create `web/city/layers.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { Brush, type Look } from './brush'
import { drawCity, drawFront, drawHorizon, HORIZON_BASE, sortIso, standing, type Area } from './layers'
import { HOUSES } from './plan'

const DAY: Look = { mul: [1, 1, 1], glow: 0, haze: [176, 222, 246], share: 0.36, shutters: false }
const NIGHT: Look = { mul: [0.56, 0.62, 0.86], glow: 1, haze: [38, 50, 98], share: 0.36, shutters: true }
const DUSK: Look = { mul: [1, 0.82, 0.7], glow: 0.71, haze: [255, 138, 92], share: 0.36, shutters: false }
const SMALL: Area = { w: 500, h: 883, ox: 256, oy: 640 }
const px = (buf: Uint8ClampedArray, a: Area, x: number, y: number) => [...buf.slice((y * a.w + x) * 4, (y * a.w + x) * 4 + 4)]

describe('layers', () => {
  test('the order of the painter puts what is behind first', () => {
    const near = { x0: 4, x1: 6, y0: 4, y1: 6 }, far = { x0: 0, x1: 2, y0: 0, y1: 2 }, left = { x0: 0, x1: 2, y0: 4, y1: 6 }
    expect(sortIso([near, left, far])).toEqual([far, left, near])
  })
  test('the same input draws the same picture, and day, dusk and night differ', () => {
    const hashes = [DAY, DUSK, NIGHT].map((look) => [Bun.hash(drawCity(SMALL, look).buf), Bun.hash(drawCity(SMALL, look).buf)])
    for (const [a, b] of hashes) expect(a).toBe(b)
    expect(new Set(hashes.map(([a]) => a)).size).toBe(3)
  })
  test('a small page shows the middle of a large one: the city does not depend on the page', () => {
    const large: Area = { w: 900, h: 1000, ox: 456, oy: 640 }
    const a = drawCity(SMALL, NIGHT).buf, b = drawCity(large, NIGHT).buf
    let differ = 0
    for (let y = 0; y < SMALL.h; y++) for (let x = 0; x < SMALL.w; x++) if (px(a, SMALL, x, y).join() !== px(b, large, x + 200, y).join()) differ++
    expect(differ).toBe(0)
  })
  test('no sky shows under the end of the city on the largest page, from the hall and from floor 12', () => {
    const v = { w: 1280, h: 720, ox: 646, oy: 284 }
    const city: Area = { w: v.w, h: v.h - v.oy + 640, ox: v.ox, oy: 640 }, far: Area = { w: v.w, h: v.h - v.oy + 260, ox: v.ox, oy: 260 }
    const c = drawCity(city, DAY).buf, h = drawHorizon(far, DAY)
    for (const floor of [0, 12]) {
      let holes = 0
      for (let y = Math.max(0, v.oy + HORIZON_BASE + 26 * floor); y < v.h; y++) {
        for (let x = 0; x < v.w; x++) {
          const cy = y - v.oy - 52 * floor + city.oy, hy = y - v.oy - 26 * floor + far.oy
          const ground = cy >= 0 && c[(cy * city.w + x) * 4 + 3] === 255, horizon = hy >= 0 && h[(hy * far.w + x) * 4 + 3] === 255
          if (!ground && !horizon) holes++
        }
      }
      expect(holes).toBe(0)
    }
  })
  test('the pavement is where the facade of the hall stands', () => {
    const c = drawCity(SMALL, DAY).buf, b = new Brush(1, 1, SMALL.ox, SMALL.oy, DAY)
    const pavement = [[191, 185, 170], [200, 194, 180]].map(String)
    for (const gx of [1, 5, 9, 13]) expect(pavement).toContain(String(px(c, SMALL, b.X(gx, 17.6), b.Y(gx, 17.6, -6)).slice(0, 3)))
  })
  test('the horizon takes the colour of the haze', () => {
    const a: Area = { w: 500, h: 300, ox: 256, oy: 260 }
    const day = drawHorizon(a, DAY), dusk = drawHorizon(a, DUSK)
    expect(px(day, a, 10, 299)).toEqual([165, 216, 241, 255]) // by day, over the haze of city.js, its own colours
    expect(px(dusk, a, 10, 299)[0]).toBeGreaterThan(px(dusk, a, 10, 299)[2]!)
    expect(px(day, a, 10, 0)[3]).toBe(0)
  })
  test('the cover says what stands on each pixel', () => {
    const { cover, corners } = drawCity(SMALL, DAY)
    const b = new Brush(1, 1, SMALL.ox, SMALL.oy, DAY), h = HOUSES[1]!
    const k = cover[b.Y(h.x1, (h.y0 + h.y1) / 2, 10) * SMALL.w + b.X(h.x1, (h.y0 + h.y1) / 2)]!
    expect(k).toBeGreaterThan(0)
    expect([corners[k * 2], corners[k * 2 + 1]]).toEqual([Math.fround(h.x1), Math.fround(h.y1)])
    expect(cover[b.Y(8, 17.6, -6) * SMALL.w + b.X(8, 17.6)]).toBe(0)
  })
  test('the camera side is drawn apart, and stays under the walls of our hall', () => {
    const buf = drawFront(SMALL, DAY)
    const b = new Brush(1, 1, SMALL.ox, SMALL.oy, DAY)
    let drawn = 0
    for (let y = 0; y < SMALL.h; y++) for (let x = b.X(0, 17); x < b.X(16, 0); x++) if (px(buf, SMALL, x, y)[3]) { drawn++; expect(y).toBeGreaterThan(SMALL.oy) }
    expect(drawn).toBeGreaterThan(0)
    expect(standing(SMALL).props.some((p) => p.front)).toBe(true)
  })
})
```

- [ ] **Step 2: Run it, it fails**

Run: `rtk bun test ./web/city/layers.spec.ts`
Expected (red): 0 pass, 1 fail, 1 error.

- [ ] **Step 3: Write the code**

Create `web/city/layers.ts`:

```ts
// The three layers of the city: the far prisms of the horizon, the neighbours behind and beside our building, and what stands on the camera side. Each is drawn once, for the hall, into a buffer as large as asked.
import { Brush, draw, hazeAt, rgb, type Look, type RGB } from './brush'
import { blockGround, blocksIn, type Block } from './generate'
import { BAYER, ground, Lights, type Spill } from './ground'
import { house, shop, type House, type Shop } from './house'
import { HOUSES, LAMPS, PROPS, SHOPS, type Prop } from './plan'
import { bench, car, CAR_LEN, CAR_WID, lamp, person, tree } from './props'

// Where the world sits in a buffer: its size, and the pixel of the room's origin on the hall.
export type Area = { w: number; h: number; ox: number; oy: number }
// What stands on the ground: its footprint, and how to draw it.
export type Item = { x0: number; x1: number; y0: number; y1: number; paint: (b: Brush) => void }

// Painter's order: A is behind B when A ends before B begins on an axis.
export function sortIso<T extends { x0: number; x1: number; y0: number; y1: number }>(items: readonly T[]): T[] {
  const e = 1e-6
  const behind = (p: T, q: T): boolean => p.x1 <= q.x0 + e || p.y1 <= q.y0 + e
  const out: T[] = [], done = new Array<boolean>(items.length).fill(false)
  const deps = items.map((q, i) => items.map((_, j) => j).filter((j) => j !== i && behind(items[j] as T, q) && !behind(q, items[j] as T)))
  const visit = (i: number): void => {
    if (done[i]) return
    done[i] = true
    ;(deps[i] as number[]).forEach(visit)
    out.push(items[i] as T)
  }
  items.forEach((_, i) => visit(i))
  return out
}

const houseItem = (h: House): Item => ({ x0: h.x0, x1: h.x1, y0: h.y0, y1: h.y1, paint: (b) => { b.hz = hazeAt((h.x0 + h.x1 + h.y0 + h.y1) / 2); house(b, h) } })
const shopItem = (s: Shop): Item => ({ x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1, paint: (b) => { b.hz = 0; shop(b, s) } })
function propItem(p: Prop): Item {
  const w = p.t === 'car' ? (p.axis === 'x' ? CAR_LEN : CAR_WID) : 0.2
  const d = p.t === 'car' ? (p.axis === 'x' ? CAR_WID : CAR_LEN) : 0.2
  return {
    x0: p.x, x1: p.x + w, y0: p.y, y1: p.y + d, paint: (b) => {
      b.hz = p.front ? 0 : hazeAt(p.x + p.y)
      if (p.t === 'tree') tree(b, p.x, p.y, undefined, p.k, (p.x * 7) | 0)
      else if (p.t === 'lamp') lamp(b, p.x, p.y)
      else if (p.t === 'bench') bench(b, p.x, p.y)
      else if (p.t === 'man') person(b, p.x, p.y, p.h, p.c)
      else car(b, p.x, p.y, p.axis, p.c, p.axis === 'x' ? 1 : -1) // parked: along x they face us, along y they face away
    },
  }
}

const spillsOf = (houses: readonly House[], shops: readonly Shop[]): Spill[] => [
  ...houses.flatMap((h): Spill[] => [
    ...(h.shop?.includes('R') ? [[h.x1, h.x1 + 1.5, h.y0 + 0.3, h.y1 - 0.3] as const] : []),
    ...(h.shop?.includes('L') ? [[h.x0 + 0.3, h.x1 - 0.3, h.y1, h.y1 + 1.5] as const] : []),
  ]),
  ...shops.flatMap((s): Spill[] => [[s.x1, s.x1 + 1.4, s.y0 + 0.3, s.y1 - 0.3], [s.x0 + 0.3, s.x1 - 0.3, s.y1, s.y1 + 1.4]]),
]

// Everything that stands in a buffer: the authored plan, then the generated blocks around it.
export function standing(a: Area): { houses: House[]; shops: Shop[]; props: Prop[] } {
  const blocks: readonly Block[] = blocksIn(a.w, a.h, a.ox, a.oy)
  return { houses: [...HOUSES, ...blocks.flatMap((k) => k.houses)], shops: [...SHOPS, ...blocks.flatMap((k) => k.shops)], props: [...PROPS, ...blocks.flatMap((k) => k.props)] }
}
const lightsOf = (s: ReturnType<typeof standing>): Lights => new Lights([...LAMPS, ...s.props.flatMap((p) => (p.t === 'lamp' ? [[p.x, p.y] as const] : []))], spillsOf(s.houses, s.shops))

export type Drawn = { buf: Uint8ClampedArray; cover: Uint16Array; corners: Float32Array }

// The ground and everything behind or beside our building. For each pixel, `cover` says what stands there (an index from 1 into `corners`, the near corner x1, y1 of its footprint).
export function drawCity(a: Area, look: Look): Drawn {
  const b = new Brush(a.w, a.h, a.ox, a.oy, look)
  b.cover = new Uint16Array(a.w * a.h)
  const all = standing(a)
  // the shops of the generated blocks are on the camera side, with the front
  const items = sortIso([...all.houses.map(houseItem), ...all.props.filter((p) => !p.front).map(propItem)])
  ground(b, lightsOf(all), blockGround)
  const corners = new Float32Array((items.length + 1) * 2)
  items.forEach((it, i) => {
    b.item = i + 1
    corners[(i + 1) * 2] = it.x1
    corners[(i + 1) * 2 + 1] = it.y1
    it.paint(b)
  })
  return { buf: b.buf, cover: b.cover, corners }
}

export function drawFront(a: Area, look: Look): Uint8ClampedArray {
  const b = new Brush(a.w, a.h, a.ox, a.oy, look)
  const all = standing(a)
  for (const it of sortIso([...all.shops.map(shopItem), ...all.props.filter((p) => p.front).map(propItem)])) it.paint(b)
  return b.buf
}

// ---------- the horizon ----------
export const HORIZON_BASE = -154 // the foot of the far prisms, from the room's origin
export const HORIZON_TOP = -260 // nothing of the horizon stands higher
const HORIZON_FOOT = 56 // the prisms thin out into the band over this far under their foot
// The colours of the prisms as they were settled by day and by night, over the haze of those hours: they follow the haze of the page, so they stay lost in it at dusk or under a storm.
const DAY_HAZE = [176, 222, 246] as const
const NIGHT_HAZE = [38, 50, 98] as const
const PRISMS = [
  { amp: 1, off: 0, faces: [['#95d0ef', '#1a2351'], ['#8dcaeb', '#172049'], ['#a0d6f3', '#1e285a']] },
  { amp: 0.7, off: 13, faces: [['#a5d8f1', '#212c60'], ['#9cd2ee', '#1d2757'], ['#b0def5', '#26326a']] },
] as const

const inHaze = (look: Look, [day, night]: readonly [string, string]): RGB => {
  const d = rgb(day), n = rgb(night)
  const v = (i: 0 | 1 | 2): number => {
    const k = d[i] / DAY_HAZE[i]
    return Math.round(look.haze[i] * (k + (n[i] / NIGHT_HAZE[i] - k) * look.glow))
  }
  return [v(0), v(1), v(2)]
}

// Faint prisms where the city ends, over a band filled down to the bottom of the buffer.
export function drawHorizon(a: Area, look: Look): Uint8ClampedArray {
  const b = new Brush(a.w, a.h, a.ox, a.oy, { ...look, mul: [1, 1, 1] })
  const base = a.oy + HORIZON_BASE
  const at = (x: number): number => a.ox + x - 256 // the prisms are counted from 256 px left of the origin
  // no sky between the prisms and the ground, however high the floor
  const floor = inHaze(look, PRISMS[1].faces[0])
  for (let y = Math.max(0, base); y < a.h; y++) for (let x = 0; x < a.w; x++) b.put(x, y, floor)
  for (const { amp, off, faces } of PRISMS) {
    const [left, right, top] = faces.map((f) => inHaze(look, f)) as [RGB, RGB, RGB]
    for (let i = Math.floor((256 - a.ox) / 20) - 2; at(i * 20 + off) < a.w + 20; i++) {
      const w = 7 + Math.floor(draw(i, off, 5) * 6), h = Math.floor((26 + draw(i, off, 6) * 62) * amp), x = at(i * 20 + off + Math.floor(draw(i, off, 7) * 8))
      if (draw(i, off, 8) < 0.18) continue
      for (let d = -w; d < w; d++) {
        const e = (w - Math.abs(d)) >> 1, yt = base - h
        for (let y = Math.max(0, yt - e); y < Math.min(a.h, base + HORIZON_FOOT); y++) {
          const thin = ((BAYER[((y - a.oy) & 3) * 4 + ((x + d - a.ox) & 3)] as number) + 0.5) / 16
          if ((y - base) / HORIZON_FOOT < thin) b.put(x + d, y, y < yt + e ? top : d < 0 ? left : right)
        }
      }
      for (let k = 0; k < 5; k++) if (draw(i, k, 11) < 0.4) b.halo(x - w + 2 + Math.floor(draw(i, k, 12) * (2 * w - 4)), base - h + 10 + k * 7, '#7d7a80')
    }
  }
  return b.buf
}
```

- [ ] **Step 4: Run it, it passes**

Run: `rtk bun test ./web/city/layers.spec.ts`
Expected (green): 8 pass, 0 fail.

- [ ] **Step 5: Commit**

```bash
rtk git add web/city/layers.spec.ts web/city/layers.ts
rtk git commit -m "feat(web): still layers of the city"
```


---

### Task 7: Offsets, redraw key and light of the page

The pure part of the page: the frame of the canvases on the grid of the room, the one offset that moves everything, the share of lit windows by half hour, the look and the redraw key. The sky gives its foot colour, which is the haze.

**Files:** `web/city/view.spec.ts`, `web/sky.ts`, `web/city/view.ts`

- [ ] **Step 1: Write the failing test**

Create `web/city/view.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { lightAt } from '../daycycle'
import { SLIDE_MS } from '../floors'
import { skyColours } from '../sky'
import { rgb } from './brush'
import { cityArea, cityKey, cssTop, horizonArea, lookOf, offsets, Slide, viewOf, windowShare, windowStep } from './view'

const PAGE = viewOf(1500, 1000, 132, 92, 3)

describe('view', () => {
  test('the buffer covers the page on the grid of the room, half pixels included', () => {
    for (const [w, h, scale] of [[1500, 1000, 3], [1365, 767, 2], [5120, 2880, 4], [700, 500, 2]] as const) {
      const left = (w - 412 * scale) / 2, top = (h - 272 * scale) / 2
      const v = viewOf(w, h, left, top, scale)
      expect(Number.isInteger((left - v.left) / scale)).toBe(true)
      expect(Number.isInteger((top - v.top) / scale)).toBe(true)
      expect(v.left).toBeLessThanOrEqual(0)
      expect(v.left).toBeGreaterThan(-scale)
      expect(v.left + v.w * scale).toBeGreaterThanOrEqual(w)
      expect(v.top + v.h * scale).toBeGreaterThanOrEqual(h)
      expect(v.left + v.ox * scale).toBeCloseTo(left + 212 * scale)
      expect(v.top + v.oy * scale).toBeCloseTo(top + 60 * scale)
    }
  })
  test('the canvas of the city is never taller than the page plus 640 px, and starts that high', () => {
    const a = cityArea(PAGE)
    expect(a.h).toBeLessThanOrEqual(PAGE.h + 640)
    expect(cssTop(PAGE, a)).toBe(PAGE.top + (PAGE.oy - 640) * 3)
    expect(horizonArea(PAGE).h).toBeLessThan(a.h)
  })
  test('on the largest page the canvases stay under 60 MB', () => {
    const v = viewOf(5120, 2880, (5120 - 412 * 4) / 2, (2880 - 272 * 4) / 2, 4)
    const page = v.w * v.h * 4, city = cityArea(v), far = horizonArea(v)
    const facade = (v.w + 2) * (v.h - v.oy + 60 + 52 * 30) * 4 // a jump of thirty floors
    expect(3 * page + 2 * city.w * city.h * 4 + far.w * far.h * 4 + facade).toBeLessThan(60e6)
  })
})

describe('slide', () => {
  test('one floor is 52 px for the city, the room and the facade, and 26 for the horizon', () => {
    expect(offsets(1, 1)).toEqual({ city: 52, room: 0, horizon: 26 })
    expect(offsets(0, 1)).toEqual({ city: 0, room: -52, horizon: 0 }) // going up: the new floor comes from above
    expect(offsets(2, 1)).toEqual({ city: 104, room: 52, horizon: 52 }) // going down: from below
  })
  test('it goes to the new floor over SLIDE_MS and a jump of three floors moves everything by the same distance', () => {
    const s = new Slide()
    s.set(1, 0, false)
    expect(s.pos(0)).toBe(1)
    s.set(4, 1000, true)
    expect(s.pos(1000)).toBe(1)
    expect(s.moving(1000)).toBe(true)
    let last = 1
    for (let t = 0; t <= SLIDE_MS; t += 30) {
      const o = offsets(s.pos(1000 + t), 4)
      expect(o.city - o.room).toBe(4 * 52)
      expect(s.pos(1000 + t)).toBeGreaterThanOrEqual(last)
      last = s.pos(1000 + t)
    }
    expect(s.pos(1000 + SLIDE_MS)).toBe(4)
    expect(s.moving(1000 + SLIDE_MS)).toBe(false)
  })
  test('a change during a slide starts from where the picture is', () => {
    const s = new Slide()
    s.set(0, 0, false)
    s.set(3, 0, true)
    const mid = s.pos(SLIDE_MS / 3)
    s.set(1, SLIDE_MS / 3, true)
    expect(s.pos(SLIDE_MS / 3)).toBe(mid)
    expect(s.pos(SLIDE_MS / 3 + SLIDE_MS)).toBe(1)
  })
  test('a renumber jumps', () => {
    const s = new Slide()
    s.set(2, 0, false)
    s.set(5, 10, false)
    expect(s.pos(10)).toBe(5)
    expect(s.moving(10)).toBe(false)
  })
  test('the facade is drawn further down by the distance the building has to go up', () => {
    const s = new Slide()
    s.set(0, 0, false)
    s.set(3, 0, true)
    expect(s.reach(10)).toBe(156)
    expect(s.reach(SLIDE_MS)).toBe(0)
    s.set(0, 1000, true)
    expect(s.reach(1010)).toBe(0) // going down the facade only comes up from under the page
  })
})

describe('the light of the neighbours', () => {
  test('many windows in the evening, few at 3 am, by steps of half an hour', () => {
    const share = (h: number) => windowShare(windowStep(h * 60))
    expect(share(21)).toBeGreaterThan(share(3) * 5)
    expect(share(3)).toBeGreaterThan(0)
    expect(windowStep(29)).toBe(0)
    expect(windowStep(30)).toBe(1)
    expect(windowShare(1)).toBeCloseTo((windowShare(0) + windowShare(2)) / 2)
  })
  test('what glows is off by day, on at night, partly at dusk and barely at dawn', () => {
    const glow = (m: number) => lookOf(lightAt(m), 'clear', m).glow
    expect(glow(13 * 60)).toBe(0)
    expect(glow(23 * 60)).toBe(1)
    expect(glow(19 * 60)).toBeGreaterThan(0.6)
    expect(glow(7 * 60)).toBeGreaterThan(0)
    expect(glow(7 * 60)).toBeLessThan(0.4)
  })
  test('the haze is the foot of the sky, weather included, and the shutters come down at night only', () => {
    const l = lightAt(19 * 60)
    expect(lookOf(l, 'storm', 1140).haze).toEqual(rgb(skyColours(l, 'storm').bottom))
    expect(lookOf(l, 'storm', 1140).haze).not.toEqual(lookOf(l, 'clear', 1140).haze)
    expect([13, 19, 23].map((h) => lookOf(lightAt(h * 60), 'clear', h * 60).shutters)).toEqual([false, false, true])
  })
  test('the still layers are drawn again for the light step, the weather, the window step and the size, not for a minute', () => {
    const key = cityKey(PAGE, 'clear', 13 * 60)
    expect(cityKey(PAGE, 'clear', 13 * 60 + 1)).toBe(key)
    expect(cityKey(PAGE, 'clear', 13 * 60 + 30)).not.toBe(key) // the window step
    expect(cityKey(PAGE, 'clear', 18 * 60)).not.toBe(cityKey(PAGE, 'clear', 18 * 60 + 8)) // the light step
    expect(cityKey(PAGE, 'rain', 13 * 60)).not.toBe(key)
    expect(cityKey(viewOf(1400, 1000, 82, 92, 3), 'clear', 13 * 60)).not.toBe(key)
  })
})
```

- [ ] **Step 2: Run it, it fails**

Run: `rtk bun test ./web/city/view.spec.ts`
Expected (red): 0 pass, 1 fail, 1 error.

- [ ] **Step 3: Write the code**

Replace in `web/sky.ts`:

```ts

export function drawSky(p: Painter, light: Light, kind: WeatherKind = 'clear', drop: Drop = { far: 0, near: 0 }): void {
```

with:

```ts

// The colours of the sky at its top and at its foot, weather included. The foot is also the haze of the city.
export const skyColours = (light: Light, kind: WeatherKind): { top: string; bottom: string } => {
  const k = WX[kind].dark * 0.5
  return { top: mixHex(light.top, OVERCAST, k), bottom: mixHex(light.bottom, OVERCAST, k) }
}

export function drawSky(p: Painter, light: Light, kind: WeatherKind = 'clear', drop: Drop = { far: 0, near: 0 }): void {
```

Replace in `web/sky.ts`:

```ts
  const top = mixHex(light.top, OVERCAST, wx.dark * 0.5), bottom = mixHex(light.bottom, OVERCAST, wx.dark * 0.5)
```

with:

```ts
  const { top, bottom } = skyColours(light, kind)
```

Create `web/city/view.ts`:

```ts
// Where the layers of the city go on the page, how they move between floors, and when they are drawn again. Pure.
import { lightKey, type Light } from '../daycycle'
import { SLIDE_MS } from '../floors'
import { ORIGIN } from '../layout'
import { skyColours } from '../sky'
import type { WeatherKind } from '../weather'
import { FLOOR, rgb, type Look } from './brush'
import { CITY_TOP } from './generate'
import { HORIZON_TOP, type Area } from './layers'

// The page in the pixels of the room: a buffer of w by h that covers it, the room's origin at (ox, oy) in it, its corner at (left, top) CSS px (0 or less).
export type View = { scale: number; w: number; h: number; ox: number; oy: number; left: number; top: number }

// The grid of the buffer is the grid of the room, half pixels included: the room's corner at (roomLeft, roomTop) is a whole number of pixels from the buffer's.
export function viewOf(pageW: number, pageH: number, roomLeft: number, roomTop: number, scale: number): View {
  const kx = Math.ceil(roomLeft / scale), ky = Math.ceil(roomTop / scale)
  return { scale, left: roomLeft - kx * scale, top: roomTop - ky * scale, ox: kx + ORIGIN.x, oy: ky + ORIGIN.y, w: kx + Math.ceil((pageW - roomLeft) / scale), h: ky + Math.ceil((pageH - roomTop) / scale) }
}

// The buffer of a layer: as wide as the page, from `from` px above the room's origin (negative) down to the bottom of the page on the hall. Going up only moves it down.
const areaOf = (v: View, from: number): Area => ({ w: v.w, h: v.h - v.oy - from, ox: v.ox, oy: -from })
export const cityArea = (v: View): Area => areaOf(v, CITY_TOP)
export const horizonArea = (v: View): Area => areaOf(v, HORIZON_TOP)
// The CSS top of the canvas of a layer.
export const cssTop = (v: View, a: Area): number => v.top + (v.oy - a.oy) * v.scale

// ---------- the slide ----------
export const HORIZON_FLOOR = 26 // the horizon moves half as far as the city

// How far each thing is from its place, in whole pixels of the room, when the picture stands at floor `pos` while `shown` is the floor of the room.
export const offsets = (pos: number, shown: number): { city: number; room: number; horizon: number } => {
  const city = Math.round(pos * FLOOR)
  return { city, room: city - shown * FLOOR, horizon: Math.round(pos * HORIZON_FLOOR) }
}

// The floor the picture stands at: it goes to the shown floor over SLIDE_MS. One value drives every layer.
export class Slide {
  private from = 0
  private to = 0
  private t0 = Number.NEGATIVE_INFINITY

  set(floor: number, now: number, slide: boolean): void {
    this.from = slide ? this.pos(now) : floor
    this.to = floor
    this.t0 = now
  }

  pos(now: number): number {
    const t = Math.min(1, Math.max(0, (now - this.t0) / SLIDE_MS))
    return this.from + (this.to - this.from) * (1 - (1 - t) * (1 - t))
  }

  moving(now: number): boolean {
    return this.from !== this.to && now - this.t0 < SLIDE_MS
  }

  // How far up the room and the facade go from their place during this move, in pixels: the facade is drawn that much further down.
  reach(now: number): number {
    return this.moving(now) ? Math.ceil(Math.max(0, this.to - this.from) * FLOOR) : 0
  }
}

// ---------- the light of the neighbours ----------
export const windowStep = (minutes: number): number => Math.floor((((minutes % 1440) + 1440) % 1440) / 30)
// The share of the neighbour windows that are lit, at each hour: many in the evening, few at 3 am.
const SHARE = [0.22, 0.14, 0.09, 0.06, 0.06, 0.09, 0.16, 0.24, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.34, 0.4, 0.44, 0.44, 0.4, 0.36, 0.3]
export const windowShare = (step: number): number => {
  const h = Math.floor(step / 2), a = SHARE[h % 24] as number, b = SHARE[(h + 1) % 24] as number
  return step % 2 ? (a + b) / 2 : a
}

export function lookOf(light: Light, weather: WeatherKind, minutes: number): Look {
  return {
    mul: light.mul,
    glow: Math.min(1, Math.max(0, (light.night - 0.15) / 0.35)),
    haze: rgb(skyColours(light, weather).bottom),
    share: windowShare(windowStep(minutes)),
    shutters: light.night > 0.7,
  }
}

// What the still layers show, as a string: they are drawn again when it changes. The shown floor is not in it.
export const cityKey = (v: View, weather: WeatherKind, minutes: number): string => `${v.w}|${v.h}|${v.ox}|${v.oy}|${lightKey(minutes)}|${weather}|${windowStep(minutes)}`
```

- [ ] **Step 4: Run it, it passes**

Run: `rtk bun test ./web/city/view.spec.ts`
Expected (green): 12 pass, 0 fail.

- [ ] **Step 5: Commit**

```bash
rtk git add web/city/view.spec.ts web/sky.ts web/city/view.ts
rtk git commit -m "feat(web): offsets, redraw key and light of the city"
```


---

### Task 8: Life on the four streets

The life of `web/street.ts`, on four straight streets, hidden by what stands in front. It is a new module; the old one goes with the page switch in the next task.

**Files:** `web/city/life.spec.ts`, `web/city/life.ts`

- [ ] **Step 1: Write the failing test**

Create `web/city/life.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { lightAt } from '../daycycle'
import { drawCity, type Area } from './layers'
import { CAR_SLOT_MS, carRate, drawLife, LANE_END, LANE_OFF, PEOPLE_SLOT_MS, peopleRate, reachSlots, streetActive, streetAt, STREETS, StreetTick, type Cover } from './life'
import { lookOf } from './view'

const T0 = 1_700_000_000_000
const DAY = 13 * 60
const NIGHT = 3 * 60
const CITY: Area = { w: 500, h: 883, ox: 256, oy: 640 }
const PAGE: Area = { w: 500, h: 334, ox: 256, oy: 91 }
const look = (m: number) => lookOf(lightAt(m), 'clear', m)
const real = (): Cover => ({ area: CITY, ...drawCity(CITY, look(DAY)) })
const none = (): Cover => ({ area: CITY, cover: new Uint16Array(CITY.w * CITY.h), corners: new Float32Array(2) })
const opaque = (buf: Uint8ClampedArray): number => { let n = 0; for (let i = 3; i < buf.length; i += 4) if (buf[i] === 255) n++; return n }
const life = (t: number, city: Cover, o: { minutes?: number; weather?: 'clear' | 'rain'; area?: Area } = {}) => drawLife({ area: o.area ?? PAGE, city, look: look(o.minutes ?? DAY), t, minutes: o.minutes ?? DAY, weather: o.weather ?? 'clear' })
const crowd = (minutes: number): { people: number; cars: number } => {
  let people = 0, cars = 0
  for (let i = 0; i < 60; i++) {
    const st = streetAt(T0 + i * 7_300, minutes, false)
    people += st.people.length
    cars += st.cars.length
  }
  return { people, cars }
}

describe('street life', () => {
  test('the same time gives the same street, another time another one', () => {
    expect(streetAt(T0, DAY, false)).toEqual(streetAt(T0, DAY, false))
    expect(streetAt(T0, DAY, false)).not.toEqual(streetAt(T0 + 20_000, DAY, false))
  })
  test('the four streets are used, both ways: people on their lines, cars on their side of the road', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 60; i++) {
      const st = streetAt(T0 + i * 5_000, DAY, false)
      for (const w of st.people) {
        const s = STREETS[w.street]!
        seen.add(`p${w.street}${w.dir}`)
        expect(s.axis === 'x' ? w.gy : w.gx).toBe(s.walk[w.dir === 1 ? 0 : 1])
        expect(Math.abs(s.axis === 'x' ? w.gx : w.gy)).toBeLessThanOrEqual(LANE_END)
      }
      for (const c of st.cars) {
        const s = STREETS[c.street]!
        seen.add(`c${c.street}${c.dir}`)
        expect((s.axis === 'x' ? c.gy : c.gx) - s.at).toBeCloseTo((s.axis === 'x' ? c.dir : -c.dir) * LANE_OFF)
      }
    }
    expect(seen.size).toBe(16)
  })
  test('people walk at about a cell a second, cars are faster, each along its street', () => {
    const a = streetAt(T0, DAY, false), b = streetAt(T0 + 1000, DAY, false)
    for (const [before, after, slow, fast] of [[a.people, b.people, 0.75, 1.6], [a.cars, b.cars, 2.9, 4.6]] as const) {
      let checked = 0
      for (const x of before) {
        const y = after.find((z) => z.id === x.id)
        if (!y) continue
        const axis = STREETS[x.street]!.axis
        const moved = (axis === 'x' ? y.gx - x.gx : y.gy - x.gy) * x.dir
        expect(moved).toBeGreaterThan(slow)
        expect(moved).toBeLessThan(fast)
        checked++
      }
      expect(checked).toBeGreaterThan(3)
    }
  })
  test('there are more people by day than at night, and cars are rarer than people', () => {
    const day = crowd(DAY), night = crowd(NIGHT)
    expect(day.people).toBeGreaterThan(night.people * 8)
    expect(day.cars).toBeGreaterThan(night.cars * 4)
    expect(day.cars).toBeLessThan(day.people / 2)
    for (const m of [0, 180, 420, 720, 1080, 1320]) expect(carRate(m)).toBeLessThan(peopleRate(m))
    for (let m = 0; m < 1440; m++) expect(Math.abs(peopleRate(m + 1) - peopleRate(m))).toBeLessThan(0.02)
  })
  test('umbrellas only in the rain', () => {
    expect(streetAt(T0, DAY, false).people.every((w) => w.umbrella === null)).toBe(true)
    expect(streetAt(T0, DAY, true).people.every((w) => w.umbrella !== null)).toBe(true)
    expect(opaque(life(T0, none(), { weather: 'rain' }).buf)).toBeGreaterThan(opaque(life(T0, none()).buf))
  })
  test('nobody pops in: a newcomer starts at an end of its lane', () => {
    for (let i = 0; i < 30; i++) {
      const now = streetAt(T0 + i * 3_700, DAY, false), before = streetAt(T0 + i * 3_700 - 2_000, DAY, false)
      for (const w of now.people) {
        if (before.people.some((x) => x.id === w.id)) continue
        const s = STREETS[w.street]!.axis === 'x' ? w.gx : w.gy
        expect(LANE_END + s * w.dir).toBeLessThan(1.6 * 2.2)
      }
    }
  })
  test('the slots looked at cover the whole lane for the slowest', () => {
    expect(reachSlots(0.8, PEOPLE_SLOT_MS) * (PEOPLE_SLOT_MS / 1000)).toBeGreaterThanOrEqual((2 * LANE_END) / 0.8)
    expect(reachSlots(3, CAR_SLOT_MS) * (CAR_SLOT_MS / 1000)).toBeGreaterThanOrEqual((2 * LANE_END) / 3)
  })
  test('the street is the same on a larger page', () => {
    const large: Area = { w: 700, h: 434, ox: 356, oy: 91 }
    const a = life(T0, none()).buf, b = life(T0, none(), { area: large }).buf
    let differ = 0
    for (let y = 0; y < PAGE.h; y++) for (let x = 0; x < PAGE.w; x++) for (let k = 0; k < 4; k++) if (a[(y * PAGE.w + x) * 4 + k] !== b[(y * large.w + x + 100) * 4 + k]) differ++
    expect(differ).toBe(0)
    expect(life(T0, none()).count).toBeGreaterThan(0)
  })
  test('what stands in front hides a walker or a car, what stands behind does not', () => {
    const cover = new Uint16Array(CITY.w * CITY.h).fill(1)
    const all = opaque(life(T0, none()).buf)
    expect(all).toBeGreaterThan(0)
    expect(opaque(life(T0, { area: CITY, cover, corners: Float32Array.of(0, 0, 999, 999) }).buf)).toBe(0)
    expect(opaque(life(T0, { area: CITY, cover, corners: Float32Array.of(0, 0, -999, -999) }).buf)).toBe(all)
  })
  test('in the city a neighbour hides part of what passes behind it', () => {
    const city = real()
    let hidden = 0, shown = 0
    for (let i = 0; i < 20; i++) {
      const a = opaque(life(T0 + i * 4_000, none()).buf), b = opaque(life(T0 + i * 4_000, city).buf)
      expect(b).toBeLessThanOrEqual(a)
      hidden += a - b
      shown += b
    }
    expect(hidden).toBeGreaterThan(0)
    expect(shown).toBeGreaterThan(hidden)
  })
})

describe('street layer', () => {
  test('the layer is on while the ground is on the page and motion is wanted', () => {
    expect(streetActive(0, 242, false)).toBe(true)
    expect(streetActive(7 * 52, 242, false)).toBe(true)
    expect(streetActive(12 * 52, 242, false)).toBe(false)
    expect(streetActive(0, 242, true)).toBe(false)
  })
  test('it ticks while on, clears once when it leaves, and does nothing at all while off', () => {
    const t = new StreetTick()
    expect([false, false, true, true, false, false, true].map((a) => t.next(a))).toEqual(['idle', 'idle', 'draw', 'draw', 'clear', 'idle', 'draw'])
  })
})
```

- [ ] **Step 2: Run it, it fails**

Run: `rtk bun test ./web/city/life.spec.ts`
Expected (red): 0 pass, 1 fail, 1 error.

- [ ] **Step 3: Write the code**

Create `web/city/life.ts`:

```ts
// The life of the four streets around our building: passers-by on the pavements, cars on the roads. Everything is a pure function of the real time: who passes and where they are comes from seeds on slots of the real clock, never from a live random source,
// so two tabs show the same street, a page that loads finds everybody already on their way, whatever its size, and the specs are reproducible.
import { fnv1a } from '../../shared/hash'
import type { WeatherKind } from '../weather'
import { Brush, hazeAt, INK, type Look } from './brush'
import { CITY_END } from './ground'
import type { Area } from './layers'
import { car, CAR_LEN, CAR_WID } from './props'

export const PEOPLE_SLOT_MS = 3000 // a passer-by may start every slot, on each street
export const CAR_SLOT_MS = 6000

// A street runs along `axis`, its road centred at `at` on the other axis. People walk on two lines, `walk`, of one of its pavements.
export type Street = { axis: 'x' | 'y'; at: number; walk: readonly [number, number] }
export const STREETS: readonly Street[] = [
  { axis: 'x', at: 21.575, walk: [18.7, 19.1] }, // before us, on the left: our pavement
  { axis: 'y', at: 20.575, walk: [17.7, 18.1] }, // before us, on the right: our pavement
  { axis: 'x', at: -5.175, walk: [-8.6, -7.7] }, // behind us: the far pavement, ours is hidden by the building
  { axis: 'y', at: -5.175, walk: [-8.6, -7.7] },
]
export const LANE_END = 90 // a lane goes from -LANE_END to LANE_END cells: longer than the largest page, and into the haze at the far end
export const LANE_OFF = 0.9 // a car drives this far from the middle of the road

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

// On street `street`, `gx` and `gy` on the grid, going towards the growing (1) or falling (-1) end of its axis.
export type Mover = { id: string; street: number; gx: number; gy: number; dir: 1 | -1 }
export type Person = Mover & { skin: string; hair: string; shirt: string; pants: string; umbrella: string | null; stride: number }
export type Car = Mover & { color: string }
export type StreetState = { people: Person[]; cars: Car[] }

const unit = (h: number): number => (h % 10_000) / 10_000
const pick = <T>(list: readonly T[], h: number): T => list[h % list.length] as T

// The slots before now that can still hold somebody: the slowest one takes this many to go the whole lane.
export const reachSlots = (slowest: number, slotMs: number): number => Math.ceil((2 * LANE_END) / slowest / (slotMs / 1000)) + 1
const WALK_SLOW = 0.8
const CAR_SLOW = 3

// Somebody born in a slot is there while their way lasts: they are at their end of the lane plus their speed times their age.
// The hour of the start is the hour of the page minus the age, so the rate somebody was born under never changes while they are there.
function along(t: number, minutes: number, slotMs: number, slowest: number, fast: number, rate: (m: number) => number, salt: string, each: (m: { id: string; dir: 1 | -1; s: number; h: (n: string) => number }) => void): void {
  const last = Math.floor(t / slotMs), reach = reachSlots(slowest, slotMs)
  for (let k = last; k > last - reach; k--) {
    const h = (n: string): number => fnv1a(`street:${salt}:${k}:${n}`)
    const born = k * slotMs
    if (unit(h('on')) >= rate(minutes - (t - born) / 60_000)) continue
    const dir: 1 | -1 = h('dir') % 2 === 0 ? 1 : -1
    const gone = ((slowest + unit(h('v')) * fast) * (t - born)) / 1000
    if (gone > 2 * LANE_END) continue
    each({ id: `${salt}:${k}`, dir, s: dir * (gone - LANE_END), h })
  }
}

export function streetAt(t: number, minutes: number, rainy: boolean): StreetState {
  const people: Person[] = [], cars: Car[] = []
  STREETS.forEach((st, n) => {
    const place = (s: number, across: number): { gx: number; gy: number } => (st.axis === 'x' ? { gx: s, gy: across } : { gx: across, gy: s })
    along(t, minutes, PEOPLE_SLOT_MS, WALK_SLOW, 0.7, peopleRate, `p${n}`, ({ id, dir, s, h }) => {
      people.push({ id, street: n, dir, ...place(s, st.walk[dir === 1 ? 0 : 1]), skin: pick(SKIN, h('skin')), hair: pick(HAIR, h('hair')), shirt: pick(SHIRT, h('shirt')), pants: pick(PANTS, h('pants')), umbrella: rainy ? pick(UMBRELLA, h('umb')) : null, stride: Math.floor((s * dir * 2 + (h('phase') % 4) + 400) % 2) })
    })
    along(t, minutes, CAR_SLOT_MS, CAR_SLOW, 1.5, carRate, `c${n}`, ({ id, dir, s, h }) => {
      // each way keeps its side of the road
      cars.push({ id, street: n, dir, ...place(s, st.at + (st.axis === 'x' ? dir : -dir) * LANE_OFF), color: pick(CARS, h('color')) })
    })
  })
  return { people, cars }
}

// ---------- drawing ----------
// Six columns by thirteen rows, h hair, s skin, e eyes, t shirt, p pants, b shoes; two frames of legs.
const FRONT = ['..hh..', '.hhhh.', '.ssss.', '.sess.', '..ss..', '.tttt.', 'tttttt', '.tttt.', '.tttt.', '.pppp.']
const BACK = ['..hh..', '.hhhh.', '.hhhh.', '.hhhh.', '..ss..', '.tttt.', 'tttttt', '.tttt.', '.tttt.', '.pppp.']
const LEGS = [['.p..p.', '.p..p.', '.b..b.'], ['..pp..', '..pp..', '..bb..']]

function walker(b: Brush, who: Person): void {
  const pal: Record<string, string> = { h: who.hair, s: who.skin, e: INK, t: who.shirt, p: who.pants, b: INK }
  const rows = [...(who.dir === 1 ? FRONT : BACK), ...(LEGS[who.stride] as string[])] // towards us when walking down the screen
  const x = b.X(who.gx, who.gy) - 3, y = b.Y(who.gx, who.gy, -6) - rows.length
  rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== '.') b.put(x + i, y + j, pal[r[i] as string] as string) })
  if (who.umbrella === null) return
  for (const [dx, dy, w] of [[-1, -3, 9], [-3, -2, 13], [-4, -1, 15]] as const) for (let i = 0; i < w; i++) b.put(x + dx + i, y + dy, who.umbrella)
  for (let j = -1; j <= 6; j++) b.put(x + 6, y + j, INK) // held in the hand, beside the head
}

function driven(b: Brush, c: Car, axis: 'x' | 'y'): void {
  car(b, c.gx - (axis === 'x' ? CAR_LEN : CAR_WID) / 2, c.gy - (axis === 'x' ? CAR_WID : CAR_LEN) / 2, axis, c.color, c.dir)
  if (c.dir !== 1) return // the headlights show when it comes our way
  const x = b.X(c.gx + (axis === 'x' ? 2.1 : 0), c.gy + (axis === 'y' ? 2.1 : 0)), y = b.Y(c.gx + (axis === 'x' ? 2.1 : 0), c.gy + (axis === 'y' ? 2.1 : 0), -6)
  for (let dy = -5; dy <= 5; dy++) for (let dx = -9; dx <= 9; dx++) if ((dx / 9) ** 2 + (dy / 5) ** 2 <= 1) b.halo(x + dx, y + dy, '#fff3a0', 0.25)
}

// What the city drawing says covers each of its pixels: a walker or a car is not drawn where something in front of it stands.
export type Cover = { area: Area; cover: Uint16Array; corners: Float32Array }
export type LifeIn = { area: Area; city: Cover; look: Look; t: number; minutes: number; weather: WeatherKind }

// Draws the streets into a buffer as large as `area`, whose origin is the room's where the city stands now. Returns the buffer and how many it drew.
export function drawLife(o: LifeIn): { buf: Uint8ClampedArray; count: number } {
  const st = streetAt(o.t, o.minutes, o.weather === 'rain' || o.weather === 'storm')
  const b = new Brush(o.area.w, o.area.h, o.area.ox, o.area.oy, o.look)
  const { area: c, cover, corners } = o.city
  const dx = c.ox - o.area.ox, dy = c.oy - o.area.oy
  let gx = 0, gy = 0
  b.hidden = (_, x, y) => {
    const cx = x + dx, cy = y + dy
    if (cx < 0 || cy < 0 || cx >= c.w || cy >= c.h) return false
    const k = cover[cy * c.w + cx] as number
    return k > 0 && (corners[k * 2] as number) > gx && (corners[k * 2 + 1] as number) > gy
  }
  const items = [
    ...st.people.map((w) => ({ m: w as Mover, paint: () => walker(b, w) })),
    ...st.cars.map((w) => ({ m: w as Mover, paint: () => driven(b, w, (STREETS[w.street] as Street).axis) })),
  ].filter(({ m }) => {
    const x = b.X(m.gx, m.gy), y = b.Y(m.gx, m.gy, -6)
    return m.gx + m.gy > CITY_END && x > -40 && x < b.w + 40 && y > -10 && y < b.h + 40
  })
  items.sort((p, q) => p.m.gx + p.m.gy - (q.m.gx + q.m.gy)).forEach(({ m, paint }) => {
    gx = m.gx
    gy = m.gy
    b.hz = hazeAt(m.gx + m.gy)
    paint()
  })
  return { buf: b.buf, count: items.length }
}

// The layer is on while the ground of the city is on the page and the user wants motion. `bottom` is the bottom of the page under the room's origin, `shift` how far the city has moved down.
export const streetActive = (shift: number, bottom: number, reduced: boolean): boolean => !reduced && CITY_END * 6 - 24 + shift < bottom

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

- [ ] **Step 4: Run it, it passes**

Run: `rtk bun test ./web/city/life.spec.ts`
Expected (green): 12 pass, 0 fail.

- [ ] **Step 5: Commit**

```bash
rtk git add web/city/life.spec.ts web/city/life.ts
rtk git commit -m "feat(web): passers-by and cars on the four streets"
```


---

### Task 9: The page shows the city

`web/backdrop.ts` owns the four canvases. `main.ts` drives them with one `Slide`, draws the room at once on a floor change (no more fade) and places the session tags over the camera side. The old street module goes. Nothing here has a unit test: the build is the check, and the live check of Task 12.

**Files:** `web/backdrop.ts`, `web/main.ts`, `web/index.html`, `web/style.css`, delete `web/street.ts` and `web/street.spec.ts`

- [ ] **Step 1: Write the backdrop**

Create `web/backdrop.ts`:

```ts
// The canvases of the city on the page: the horizon, the neighbours, the life of the streets and the camera side. The still ones are drawn when their key changes, and only moved otherwise.
import type { Light } from './daycycle'
import { drawCity, drawFront, drawHorizon, type Area } from './city/layers'
import { cityArea, cityKey, cssTop, horizonArea, lookOf, offsets, type View } from './city/view'
import { drawLife, StreetTick, streetActive, type Cover } from './city/life'
import type { WeatherKind } from './weather'

type Layer = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }
const layer = (id: string): Layer => {
  const canvas = document.getElementById(id) as HTMLCanvasElement
  return { canvas, ctx: canvas.getContext('2d') as CanvasRenderingContext2D }
}

export class Backdrop {
  private horizon = layer('horizon')
  private city = layer('city')
  private life = layer('life')
  private front = layer('front')
  private key = ''
  private cover: Cover | null = null
  private view: View | null = null
  private streets = new StreetTick()

  private fit(l: Layer, v: View, a: Area): void {
    if (l.canvas.width !== a.w || l.canvas.height !== a.h) {
      l.canvas.width = a.w
      l.canvas.height = a.h
    }
    Object.assign(l.canvas.style, { left: `${v.left}px`, top: `${cssTop(v, a)}px`, width: `${a.w * v.scale}px`, height: `${a.h * v.scale}px` })
  }

  private show(l: Layer, v: View, a: Area, buf: Uint8ClampedArray): void {
    this.fit(l, v, a)
    l.ctx.putImageData(new ImageData(buf as Uint8ClampedArray<ArrayBuffer>, a.w, a.h), 0, 0)
  }

  // Draws the still layers for this page, light, weather and hour, unless they already show it. The buffers are dropped once copied; only what covers what is kept.
  paint(v: View, light: Light, weather: WeatherKind, minutes: number): void {
    this.view = v
    const key = cityKey(v, weather, minutes)
    const city = cityArea(v), far = horizonArea(v)
    if (key === this.key) {
      // the same picture, maybe half a pixel further
      this.fit(this.horizon, v, far)
      this.fit(this.city, v, city)
      this.fit(this.front, v, city)
      return
    }
    this.key = key
    const look = lookOf(light, weather, minutes)
    this.show(this.horizon, v, far, drawHorizon(far, look))
    const drawn = drawCity(city, look)
    this.show(this.city, v, city, drawn.buf)
    this.cover = { area: city, cover: drawn.cover, corners: drawn.corners }
    this.show(this.front, v, city, drawFront(city, look))
  }

  // Moves every layer to where the picture stands: `pos` floors up.
  move(pos: number): void {
    const v = this.view
    if (!v) return
    const o = offsets(pos, 0)
    this.horizon.canvas.style.transform = `translateY(${o.horizon * v.scale}px)`
    for (const l of [this.city, this.front]) l.canvas.style.transform = `translateY(${o.city * v.scale}px)`
  }

  // The passers-by and the cars: drawn while a street is on the page, cleared once when it leaves, never drawn with reduced motion.
  tick(pos: number, light: Light, weather: WeatherKind, minutes: number, reduced: boolean): void {
    const v = this.view, city = this.cover
    if (!v || !city) return
    const shift = offsets(pos, 0).city
    const todo = this.streets.next(streetActive(shift, v.h - v.oy, reduced))
    if (todo === 'idle') return
    const area: Area = { w: v.w, h: v.h, ox: v.ox, oy: v.oy + shift }
    Object.assign(this.life.canvas.style, { left: `${v.left}px`, top: `${v.top}px`, width: `${v.w * v.scale}px`, height: `${v.h * v.scale}px` })
    if (this.life.canvas.width !== v.w || this.life.canvas.height !== v.h) {
      this.life.canvas.width = v.w
      this.life.canvas.height = v.h
    }
    if (todo === 'clear') this.life.ctx.clearRect(0, 0, v.w, v.h)
    else {
      const { buf } = drawLife({ area, city, look: lookOf(light, weather, minutes), t: Date.now(), minutes, weather })
      this.life.ctx.putImageData(new ImageData(buf as Uint8ClampedArray<ArrayBuffer>, v.w, v.h), 0, 0)
    }
  }
}
```

- [ ] **Step 2: Switch the page**

Replace in `web/index.html`:

```html
<canvas id="sky" aria-hidden="true"></canvas>
<div id="stage">
```

with:

```html
<canvas id="sky" aria-hidden="true"></canvas>
<canvas id="horizon" class="city" aria-hidden="true"></canvas>
<canvas id="city" class="city" aria-hidden="true"></canvas>
<canvas id="life" class="city" aria-hidden="true"></canvas>
<div id="stage">
```

Replace in `web/index.html`:

```html
    <canvas id="street" aria-hidden="true"></canvas>
```

with:

```
```

Replace in `web/index.html`:

```html
    <div id="labels" aria-hidden="true"></div>
```

with:

```
```

Replace in `web/index.html`:

```html
</div>
<nav id="building" aria-label="Floors" hidden></nav>
```

with:

```html
</div>
<canvas id="front" class="city" aria-hidden="true"></canvas>
<div id="labels" aria-hidden="true"></div>
<nav id="building" aria-label="Floors" hidden></nav>
```

Replace in `web/style.css`:

```css
#facade, #street { position: absolute; top: 0; display: block; pointer-events: none; image-rendering: pixelated; image-rendering: crisp-edges; }
```

with:

```css
#facade { position: absolute; top: 0; display: block; pointer-events: none; image-rendering: pixelated; image-rendering: crisp-edges; }
.city { position: fixed; display: block; pointer-events: none; image-rendering: pixelated; image-rendering: crisp-edges; }
```

Replace in `web/style.css`:

```css
#labels { position: absolute; inset: 0; pointer-events: none; }
```

with:

```css
#labels { position: fixed; pointer-events: none; }
```

Replace in `web/main.ts`:

```ts
import { awayLabel, FLOOR_KEY, FloorMemory, flightFloors, repoChoice, repoOfFloor, resolveView, slabsOf, SLIDE_MS, slideFrames, stepFloor, viewKey } from './floors'
```

with:

```ts
import { awayLabel, FLOOR_KEY, FloorMemory, flightFloors, repoChoice, repoOfFloor, resolveView, slabsOf, stepFloor, viewKey } from './floors'
```

Replace in `web/main.ts`:

```ts
import { drawFacade, drawStreet, facadeFloors, facadeKey, SLIDE_PAD } from './facade'
```

with:

```ts
import { Backdrop } from './backdrop'
import { offsets, Slide, viewOf } from './city/view'
import { drawFacade, facadeFloors, facadeKey } from './facade'
```

Replace in `web/main.ts`:

```ts
import { drawLife, streetActive, StreetTick } from './street'
```

with:

```
```

Replace in `web/main.ts`:

```ts
import { CityDrop, cityDrop, drawSky, groundLine } from './sky'
```

with:

```ts
import { drawSky } from './sky'
```

Replace in `web/main.ts`:

```ts
const city = new CityDrop() // how far the city of the sky sits below its place on the hall: it follows the shown floor
let skyRun = false
// The facade and the street are drawn in the room's own pixels into a layer under the room, as wide as the page and as tall as its bottom: `ox` is where the room starts in it.
```

with:

```ts
// The city around the building, and the one value that moves it, the facade and the room between floors.
const backdrop = new Backdrop()
const slide = new Slide()
let sliding = false
// The facade is drawn in the room's own pixels into a layer under the room, as wide as the page and as tall as its bottom: `ox` is where the room starts in it.
```

Replace in `web/main.ts`:

```ts
// The street life (passers-by, cars) has its own layer of the same size, between the facade and the room.
const streetCanvas = $<HTMLCanvasElement>('street')
const streetCtx = streetCanvas.getContext('2d')!
let streetPainter = new Painter(1, 1)
const streetTick = new StreetTick()
let layer = { w: 1, h: 1, ox: 0, bottom: 0 } // the size of the two layers, where the room starts in them and where the page ends
```

with:

```
```

Replace in `web/main.ts`:

```ts
// Where the city of the sky stands for the shown floor: its base follows the ground behind the building (room pixels, moved down by the top of the room in the page) while that is on the page.
const cityTarget = () => cityDrop((stage.clientHeight - CANVAS_H * scale) / 2 / scale + groundLine(viewFloor), Math.ceil(innerHeight / scale))
// The sky behind the room is as big as the page, in the room's own pixels, and is drawn only when the light changes, the page is resized or the shown floor changes.
```

with:

```ts
// The sky behind everything is as big as the page, in the room's own pixels, and is drawn only when the light, the weather or the page changes.
```

Replace in `web/main.ts`:

```ts
  drawSky(skyPainter, light, skyKind, city.at(performance.now()))
  skyCtx.putImageData(new ImageData(skyPainter.data, w, h), 0, 0)
}
```

with:

```ts
  drawSky(skyPainter, light, skyKind)
  skyCtx.putImageData(new ImageData(skyPainter.data, w, h), 0, 0)
}
// Where the room's corner is on the page.
const roomCorner = (): { left: number; top: number } => ({ left: (stage.clientWidth - CANVAS_W * scale) / 2, top: (stage.clientHeight - CANVAS_H * scale) / 2 })
// The still layers of the city: nothing is done while their key is the same, whatever the floor.
function paintCity(): void {
  const { left, top } = roomCorner()
  backdrop.paint(viewOf(stage.clientWidth, stage.clientHeight, left, top, scale), light, skyKind, minutesNow())
}
```

Replace in `web/main.ts`:

```ts
  const left = (sw - CANVAS_W * scale) / 2, top = (sh - CANVAS_H * scale) / 2
```

with:

```ts
  const { left, top } = roomCorner()
```

Replace in `web/main.ts`:

```ts
  const bottom = Math.floor((sh - top) / scale)
  const h = Math.max(CANVAS_H, bottom) + SLIDE_PAD
```

with:

```ts
  const bottom = Math.floor((sh - top) / scale) + slide.reach(performance.now()) // further down while the building slides up
  const h = Math.max(CANVAS_H, bottom) + 4
```

Replace in `web/main.ts`:

```ts
  layer = { w, h, ox, bottom }
```

with:

```
```

Replace in `web/main.ts`:

```ts
    streetPainter = new Painter(w, h)
    for (const c of [facadeCanvas, streetCanvas]) {
      c.width = w
      c.height = h
    }
```

with:

```ts
    facadeCanvas.width = w
    facadeCanvas.height = h
```

Replace in `web/main.ts`:

```ts
  for (const c of [facadeCanvas, streetCanvas]) {
    c.style.left = `${-ox * scale}px`
    c.style.width = `${w * scale}px`
    c.style.height = `${h * scale}px`
  }
```

with:

```ts
  facadeCanvas.style.left = `${-ox * scale}px`
  facadeCanvas.style.width = `${w * scale}px`
  facadeCanvas.style.height = `${h * scale}px`
```

Replace in `web/main.ts`:

```ts
  drawStreet(facadePainter, { shown: viewFloor, light, ox, bottom })
```

with:

```
```

Replace in `web/main.ts`:

```ts
  tickStreet() // the street layer was cleared and moved with the facade: it is drawn again now, never a frame late
}

// The passers-by and the cars: drawn every tick while the street is on the page, cleared once when it leaves, never touched otherwise (and never drawn with reduced motion).
function tickStreet(): void {
  const todo = streetTick.next(streetActive(viewFloor, layer.bottom, reduced))
  if (todo === 'idle') return
  streetPainter.data.fill(0)
  if (todo === 'draw') drawLife(streetPainter, { shown: viewFloor, light, ox: layer.ox, t: Date.now(), minutes: minutesNow(), weather: skyKind })
  streetCtx.putImageData(new ImageData(streetPainter.data, layer.w, layer.h), 0, 0)
```

with:

```ts
}
const tickLife = (): void => backdrop.tick(slide.pos(performance.now()), light, skyKind, minutesNow(), reduced)

// Puts the city, the room with its facade and the tags where the slide stands.
function place(): void {
  const pos = slide.pos(performance.now())
  const lift = `translateY(${offsets(pos, viewFloor).room * scale}px)`
  wrap.style.transform = lift
  labels.style.transform = lift
  backdrop.move(pos)
```

Replace in `web/main.ts`:

```ts

// The only time the sky is drawn per frame: the city follows the slide of the building.
function followSky(): void {
  paintSky()
  if (city.moving(performance.now())) requestAnimationFrame(followSky)
  else skyRun = false
```

with:

```ts
// The only thing drawn per frame: the life of the street moves with the city while it slides.
function follow(): void {
  place()
  tickLife()
  if (slide.moving(performance.now())) requestAnimationFrame(follow)
  else sliding = false
```

Replace in `web/main.ts`:

```ts
// The shown floor changed: the facade and the street are redrawn at once, and the city of the sky slides with the building, or jumps when nothing slides.
function floorChanged(slide: boolean): void {
```

with:

```ts
// The shown floor changed: the new room and its facade replace the old ones at once, where the move starts from, then everything slides together, or jumps.
function floorChanged(animate: boolean): void {
  slide.set(viewFloor, performance.now(), animate)
```

Replace in `web/main.ts`:

```ts
  tickStreet() // the walkers are those of the new floor from the first frame, even when the facade picture did not change
  city.set(cityTarget(), performance.now(), slide)
  if (!slide) {
    paintSky()
    return
  }
  if (!skyRun) {
    skyRun = true
    followSky()
```

with:

```ts
  renderRoom(performance.now())
  place()
  tickLife()
  if (slide.moving(performance.now()) && !sliding) {
    sliding = true
    requestAnimationFrame(follow)
```

Replace in `web/main.ts`:

```ts
  city.set(cityTarget(), performance.now(), false)
  paintSky()
  paintFacade(true)
}
```

with:

```ts
  const { left, top } = roomCorner()
  Object.assign(labels.style, { left: `${left}px`, top: `${top}px`, width: `${CANVAS_W * scale}px`, height: `${CANVAS_H * scale}px` })
  paintSky()
  paintCity()
  paintFacade(true)
  place()
  tickLife()
}
```

Replace in `web/main.ts`:

```ts
resize()
```

with:

```
```

Replace in `web/main.ts`:

```ts
function showFloor(n: number, slide = true): void {
```

with:

```ts
function showFloor(n: number, animate = true): void {
```

Replace in `web/main.ts`:

```ts
  const dir = n > viewFloor ? 1 : -1
```

with:

```
```

Replace in `web/main.ts`:

```ts
  floorChanged(slide && !reduced)
  if (slide && !reduced) wrap.animate(slideFrames(dir), { duration: SLIDE_MS, easing: 'ease-out' })
```

with:

```ts
  floorChanged(animate && !reduced)
```

Replace in `web/main.ts`:

```ts
    skyKind = k
    paintSky()
  }
  const w = currentWeather()
```

with:

```ts
    skyKind = k
    paintSky()
    paintCity()
  }
  const w = currentWeather()
```

Replace in `web/main.ts`:

```ts
let last = performance.now()
setInterval(() => {
  const now = performance.now()
  scene.tick(sessions, Date.now(), now)
  scene.step(now - last)
  scene.prune(now)
  effects.prune(now)
  last = now
  tickLight()
  paintFacade()
  tickStreet()
  tickPhase()
  tickWeather(now)
```

with:

```ts
// The room, the mini building and the tags of the shown floor.
function renderRoom(now: number): void {
```

Replace in `web/main.ts`:

```ts
  renderLabels()
}, 100)

hud('down')
```

with:

```ts
  renderLabels()
}

let last = performance.now()
setInterval(() => {
  const now = performance.now()
  scene.tick(sessions, Date.now(), now)
  scene.step(now - last)
  scene.prune(now)
  effects.prune(now)
  last = now
  tickLight()
  paintCity()
  paintFacade()
  tickLife()
  tickPhase()
  tickWeather(now)
  renderRoom(now)
}, 100)

resize()
hud('down')
```

- [ ] **Step 3: Remove the old street**

Delete with `rtk git rm web/street.ts web/street.spec.ts`.

- [ ] **Step 4: Build the page**

Run: `~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify`
Expected (build): the build succeeds, one `main.js`.

- [ ] **Step 5: Commit**

```bash
rtk git add web/backdrop.ts web/main.ts web/index.html web/style.css
rtk git commit -m "feat(web): the city around the building on the page"
```


---

### Task 10: Remove what the city replaces

The flat skyline and its drop, the street of the facade layer and the old slide of the room.

**Files:** `web/sky.ts`, `web/facade.ts`, `web/floors.ts` and their specs

- [ ] **Step 1: Change the tests**

Replace the whole of `web/sky.spec.ts`. Create `web/sky.spec.ts`:

```ts
import { describe, expect, test } from 'bun:test'

import { lightAt } from './daycycle'
import { drawSky, skyColours } from './sky'
import { Painter } from './sprites'

const sky = (h: number, m = 0) => {
  const p = new Painter(320, 180)
  drawSky(p, lightAt(h * 60 + m))
  return p
}
const count = (p: Painter, rgb: [number, number, number]) => {
  let n = 0
  for (let i = 0; i < p.data.length; i += 4) if (p.data[i] === rgb[0] && p.data[i + 1] === rgb[1] && p.data[i + 2] === rgb[2]) n++
  return n
}

describe('sky', () => {
  test('every pixel is painted, and the same light draws the same sky', () => {
    const a = sky(13)
    expect(a.data.filter((_, i) => i % 4 === 3).every((v) => v === 255)).toBe(true)
    expect(sky(13).data).toEqual(a.data)
  })
  test('the sky is a gradient: the top and the bottom of the page differ, and day differs from night', () => {
    const d = sky(13), n = sky(3)
    expect([...d.data.slice(0, 3)]).not.toEqual([...d.data.slice(((180 - 1) * 320) * 4, ((180 - 1) * 320) * 4 + 3)])
    expect([...d.data.slice(0, 3)]).not.toEqual([...n.data.slice(0, 3)])
  })
  test('the sky is the gradient alone down to the bottom row, whose colour the city takes for its haze', () => {
    const p = sky(13)
    const row = p.data.slice((180 - 1) * 320 * 4)
    const colours = new Set(Array.from({ length: 320 }, (_, x) => [...row.slice(x * 4, x * 4 + 3)].join()))
    const { bottom } = skyColours(lightAt(13 * 60), 'clear')
    expect(colours).toEqual(new Set([[1, 3, 5].map((i) => parseInt(bottom.slice(i, i + 2), 16)).join()]))
  })
  test('the painter alpha of the caller is restored, and the sky is opaque whatever it was', () => {
    const p = new Painter(320, 180)
    p.alpha = 0.3
    drawSky(p, lightAt(13 * 60))
    expect(p.alpha).toBe(0.3)
    expect(p.data.filter((_, i) => i % 4 === 3).every((v) => v === 255)).toBe(true)
    const q = new Painter(320, 180)
    drawSky(q, lightAt(13 * 60))
    expect(p.data).toEqual(q.data)
  })
})

describe('sky weather', () => {
  const noon = (kind?: 'clear' | 'cloudy' | 'rain' | 'storm') => {
    const p = new Painter(320, 180)
    drawSky(p, lightAt(12 * 60), kind)
    return p
  }
  const sum = (p: Painter) => { let n = 0; for (let i = 0; i < p.data.length; i += 4) n += p.data[i]! + p.data[i + 1]! + p.data[i + 2]!; return n }
  const SUN: [number, number, number] = [0xff, 0xf2, 0xa0]
  test('the default is the clear sky of before', () => expect(noon().data).toEqual(noon('clear').data))
  test('the worse the weather the darker the sky', () => {
    expect(sum(noon('cloudy'))).toBeLessThan(sum(noon('clear')))
    expect(sum(noon('rain'))).toBeLessThan(sum(noon('cloudy')))
    expect(sum(noon('storm'))).toBeLessThan(sum(noon('rain')))
  })
  test('the sun is there when clear and gone in a storm', () => {
    expect(count(noon('clear'), SUN)).toBeGreaterThan(0)
    expect(count(noon('storm'), SUN)).toBe(0)
  })
  test('clouds show at night when it is not clear, and the same light gives the same sky', () => {
    const night = (k: 'clear' | 'storm') => { const p = new Painter(320, 180); drawSky(p, lightAt(2 * 60), k); return p }
    expect(night('storm').data).not.toEqual(night('clear').data)
    const CLOUD: [number, number, number] = [0x4a, 0x51, 0x63] // CLOUD_DARK at its full strength is never reached, so look at the darkest cloud tone family below
    const cloudy = (p: Painter) => { let n = 0; for (let i = 0; i < p.data.length; i += 4) if (Math.abs(p.data[i]! - CLOUD[0]) < 14 && Math.abs(p.data[i + 1]! - CLOUD[1]) < 14 && Math.abs(p.data[i + 2]! - CLOUD[2]) < 14) n++; return n }
    expect(cloudy(night('storm'))).toBeGreaterThan(0)
    expect(cloudy(night('clear'))).toBe(0)
    expect(noon('rain').data).toEqual(noon('rain').data)
  })
})

describe('sky weather at night', () => {
  const at = (m: number, k: 'clear' | 'rain' | 'storm') => { const p = new Painter(320, 180); drawSky(p, lightAt(m), k); return p }
  const STAR = [[0xff, 0xff, 0xff], [0xb9, 0xc4, 0xee]] as const
  const stars = (p: Painter) => STAR.reduce((n, c) => n + count(p, c as unknown as [number, number, number]), 0)
  test('a storm hides the stars', () => {
    expect(stars(at(2 * 60, 'storm'))).toBeLessThan(stars(at(2 * 60, 'clear')) * 0.4)
    expect(stars(at(2 * 60, 'rain'))).toBeLessThan(stars(at(2 * 60, 'clear')))
  })
  test('a storm dims the moon and the caller alpha is kept', () => {
    const moon = (p: Painter) => { let m = 0; for (let i = 0; i < p.data.length; i += 4) { const s = p.data[i]! + p.data[i + 1]! + p.data[i + 2]!; if (s < 765) m = Math.max(m, s) } return m }
    // find a minute where the moon is up
    let t = 0
    for (let m = 0; m < 1440 && !t; m += 30) if (lightAt(m).night > 0.9 && count(at(m, 'clear'), [0xf4, 0xf1, 0xd0]) > 0) t = m
    expect(t).toBeGreaterThan(0)
    expect(count(at(t, 'storm'), [0xf4, 0xf1, 0xd0])).toBe(0)
    const clear = at(t, 'clear'), storm = at(t, 'storm')
    expect(moon(storm)).toBeLessThan(moon(clear))
    const p = new Painter(320, 180)
    p.alpha = 0.5
    drawSky(p, lightAt(t), 'storm')
    expect(p.alpha).toBe(0.5)
  })
})
```

Replace in `web/facade.spec.ts`:

```ts
import { ARM, bandTop, drawFacade, drawStreet, EDGES, facadeFloors, facadeKey, FLOOR_H, groundZ, lanePoint, laneLength, repoLabel, SIGN, SLAB, SLIDE_PAD, streetFits, windowCount, windowSlot, windowStates, type FacadeIn } from './facade'
import { SLIDE_PCT } from './floors'
```

with:

```ts
import { bandTop, drawFacade, facadeFloors, facadeKey, FLOOR_H, repoLabel, SIGN, SLAB, windowCount, windowSlot, windowStates, type FacadeIn } from './facade'
```

Replace in `web/facade.spec.ts`:

```ts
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
```

with:

```ts
    expect(p.oy).toBe(0)
```

Replace in `web/facade.spec.ts`:

```ts

describe('SLIDE_PAD', () => {
  test('it covers the slide of the building with a margin', () => {
    expect(SLIDE_PAD).toBeGreaterThan((CANVAS_H * SLIDE_PCT) / 100 + 1)
  })
})
```

with:

```
```

Replace in `web/floors.spec.ts`:

```ts
import { awayLabel, FAIL_ALERT_MS, FloorMemory, flightFloors, repoChoice, repoOfFloor, resolveView, slabsOf, slabTitle, slideFrames, stepFloor, viewKey } from './floors'
```

with:

```ts
import { awayLabel, FAIL_ALERT_MS, FloorMemory, flightFloors, repoChoice, repoOfFloor, resolveView, slabsOf, slabTitle, stepFloor, viewKey } from './floors'
```

Replace in `web/floors.spec.ts`:

```ts
describe('labels and slide', () => {
```

with:

```ts
describe('labels', () => {
```

Replace in `web/floors.spec.ts`:

```ts
  })
  test('the new floor slides in from below when going up and from above when going down', () => {
    expect(slideFrames(1)[0]!.transform).toBe('translateY(14%)')
    expect(slideFrames(-1)[0]!.transform).toBe('translateY(-14%)')
    expect(slideFrames(1).at(-1)).toEqual({ transform: 'none', opacity: 1 })
```

with:

```
```

- [ ] **Step 2: Run them, one fails (the skyline is still on the bottom row)**

Run: `rtk bun test ./web/sky.spec.ts ./web/facade.spec.ts ./web/floors.spec.ts`
Expected (red): 56 pass, 1 fail.

- [ ] **Step 3: Remove the code**

Replace the whole of `web/sky.ts`. Create `web/sky.ts`:

```ts
// The sky of the page: it follows the day cycle and the weather. Drawn into a buffer once per light change or resize, never per frame.
import { fnv1a } from '../shared/hash'
import { mixHex, moonT, sunT, type Light } from './daycycle'
import type { Painter } from './sprites'
import type { WeatherKind } from './weather'

const h32 = (a: number, b = 0): number => fnv1a(`sky:${a}:${b}`)

function disc(p: Painter, cx: number, cy: number, r: number, c: string): void {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r / 2) p.px(cx + x, cy + y, c)
}

// By weather: how many clouds, how dark they are (and how grey the sky goes), how much of the sun is left.
const WX: Record<WeatherKind, { clouds: number; dark: number; sun: number }> = {
  clear: { clouds: 5, dark: 0, sun: 1 },
  cloudy: { clouds: 9, dark: 0.3, sun: 0.55 },
  rain: { clouds: 13, dark: 0.6, sun: 0.2 },
  storm: { clouds: 17, dark: 0.85, sun: 0 },
}
const OVERCAST = '#5d6475'
const CLOUD_DARK = '#4a5163'

// The colours of the sky at its top and at its foot, weather included. The foot is also the haze of the city.
export const skyColours = (light: Light, kind: WeatherKind): { top: string; bottom: string } => {
  const k = WX[kind].dark * 0.5
  return { top: mixHex(light.top, OVERCAST, k), bottom: mixHex(light.bottom, OVERCAST, k) }
}

export function drawSky(p: Painter, light: Light, kind: WeatherKind = 'clear'): void {
  const keep = p.alpha // the caller's alpha is restored; the sky itself is drawn opaque
  p.alpha = 1
  const wx = WX[kind]
  const { top, bottom } = skyColours(light, kind)
  for (let y = 0; y < p.h; y++) p.rect(0, y, p.w, 1, mixHex(top, bottom, Math.min(1, (y / p.h) * 1.15)))
  if (light.night > 0.3) {
    const n = Math.floor(light.night * (1 - wx.dark) * (p.w * p.h) / 900) // a storm hides the stars
    for (let i = 0; i < n; i++) {
      const x = h32(i, 1) % p.w, y = h32(i, 2) % Math.floor(p.h * 0.65)
      p.px(x, y, h32(i, 3) % 5 === 0 ? '#ffffff' : '#b9c4ee')
    }
  }
  const sun = sunT(light.minutes), moon = moonT(light.minutes)
  const arc = (t: number) => ({ x: Math.round(p.w * (0.12 + 0.76 * t)), y: Math.round(p.h * 0.5 - Math.sin(Math.PI * t) * p.h * 0.3) })
  if (sun !== null && wx.sun > 0) {
    const { x, y } = arc(sun)
    p.alpha = 0.25 * wx.sun
    disc(p, x, y, 10, '#fff2a0')
    p.alpha = wx.sun
    disc(p, x, y, 6, '#fff2a0')
    p.alpha = 1
  }
  if (moon !== null) {
    const { x, y } = arc(moon)
    p.alpha = 1 - wx.dark // the moon fades behind the clouds
    // the crescent: a disc minus a shifted disc, so no sky colour is painted over the stars or the gradient
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        if (dx * dx + dy * dy > 36 + 3) continue
        if ((dx - 3) ** 2 + (dy + 2) ** 2 <= 25 + 2) continue
        p.px(x + dx, y + dy, '#f4f1d0')
      }
    }
    p.alpha = 1
  }
  if (light.night < 0.6 || kind !== 'clear') {
    const c = mixHex(mixHex('#ffffff', light.bottom, Math.min(1, 0.45 * light.night * 2)), CLOUD_DARK, wx.dark)
    for (let i = 0; i < wx.clouds; i++) {
      const x = h32(i, 7) % p.w, y = Math.floor(p.h * (0.1 + 0.3 * ((h32(i, 8) % 100) / 100)))
      p.rect(x + 2, y, 14, 2, c)
      p.rect(x, y + 2, 20, 2, c)
      p.rect(x + 5, y - 2, 8, 2, c)
    }
  }
  p.alpha = keep
}
```

Replace the whole of `web/facade.ts`. Create `web/facade.ts`:

```ts
// The building seen from outside: the facade of the floors under the shown one, one window per desk. Pure: floors, sessions and a light in, pixels in a Painter out.
// The layer is drawn in the room's own pixels, with its left edge `ox` pixels before the left edge of the room, so a point of the building is `at(gx, gy, z)` shifted by `ox`.
import { HALL_SEATS, SEATS, type FloorInfo, type SessionView } from '../shared/wire'
import { mixHex, type Light } from './daycycle'
import { drawText, fitText, textWidth } from './font'
import { RD, RW, WALL } from './layout'
import { at } from './proj'
import { ASLEEP_MUL, INK, type Painter } from './sprites'

export const SLAB = 6 // the thickness of the slab of a floor, as the room draws it
export const FLOOR_H = WALL + SLAB // from the slab of a floor to the slab of the next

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

// What the facade shows, as a string: the floors it draws under the shown one (`count` of them, all by default) with their number, repo, asleep and the state of each window. The page draws the facade again when it changes, never per frame.
export function facadeKey(shown: number, floors: readonly FloorInfo[], sessions: Iterable<FacadeSession>, count = shown): string {
  const low = shown - count
  const list = [...sessions].filter((s) => s.floor < shown && s.floor >= low)
  const below = floors.filter((f) => f.n < shown && f.n >= low).sort((a, b) => a.n - b.n)
  return `${shown}|${below.map((f) => `${f.n}:${f.repo ?? ''}:${f.asleep ? 1 : 0}:${windowStates(list, f.n).map((w) => w[0]).join('')}`).join(',')}`
}
```

Replace in `web/floors.ts`:

```ts
// dir +1 when the viewer goes up (the new floor comes in from below), -1 when it goes down.
export const SLIDE_PCT = 14 // the building starts this far (percent of the room) from its place and slides in
export const slideFrames = (dir: 1 | -1): { transform: string; opacity: number }[] => [
  { transform: `translateY(${dir * SLIDE_PCT}%)`, opacity: 0.2 },
  { transform: 'none', opacity: 1 },
]

```

with:

```
```

- [ ] **Step 4: Run them, they pass**

Run: `rtk bun test ./web/sky.spec.ts ./web/facade.spec.ts ./web/floors.spec.ts`
Expected (green): 57 pass, 0 fail.

- [ ] **Step 5: Build the page**

Run: `~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify`
Expected (build): the build succeeds, one `main.js`.

- [ ] **Step 6: Commit**

```bash
rtk git add web/sky.ts web/sky.spec.ts web/facade.ts web/facade.spec.ts web/floors.ts web/floors.spec.ts
rtk git commit -m "refactor(web): remove the flat skyline and the painted street"
```


---

### Task 11: The README

The version stays 0.9.0: this ships with the building seen from outside.

**Files:** `README.md`

- [ ] **Step 1: Update the bullet**

Replace in `README.md`:

```markdown
- The building from outside: under the floor you look at, the floors below it show their facade, one window per seat (lit with a head in it for a working or waiting session, blue for an idle one, dark for a stale or empty seat), the repo name on a sign, the hall with its door and the OPENSPACE sign, and the street at the foot with passers-by and cars that follow the real clock (umbrellas when it rains, few at night). The city behind sinks as you go up. A new repo gets its floor built live: a crane on its slab in the mini building, and on the floor itself a scaffold, workers, rising walls and furniture that lands, while its sessions wait in the lift. When an island of desks fills or empties, two movers carry its tables in or out. A reload replays none of it, and reduced motion keeps only the still crane.
```

with:

```markdown
- The building from outside: under the floor you look at, the floors below it show their facade, one window per seat (lit with a head in it for a working or waiting session, blue for an idle one, dark for a stale or empty seat), the repo name on a sign, and the hall with its door and the OPENSPACE sign. Around it stands a pixel-art city: two streets before us and two behind, neighbours with their shops and roof gardens, a square, a court and car parks, generated blocks as far as the page goes, and a hazy horizon. It follows the hour of your machine (dusk, lamps and shop windows at night, more lit flats in the evening than at 3am) and the sky's weather, and passers-by and cars walk and drive the four streets (umbrellas when it rains, few at night), hidden when a building or a tree stands before them. Going up or down a floor moves the city, the facade and the room together. A new repo gets its floor built live: a crane on its slab in the mini building, and on the floor itself a scaffold, workers, rising walls and furniture that lands, while its sessions wait in the lift. When an island of desks fills or empties, two movers carry its tables in or out. A reload replays none of it, and reduced motion keeps only the still crane and an empty street.
```

- [ ] **Step 2: Commit**

```bash
rtk git add README.md
rtk git commit -m "docs: the city around the building"
```


---

### Task 12: Final gates and the live check

**Files:** none committed. The scripts live in `dist-ci/city-check/`, which git ignores.

- [ ] **Step 1: Run the gates, one at a time, about a minute apart**

Run: `rtk bun test daemon shared web adapters --timeout 60000`
Expected (suite): 1028 pass, 0 fail on `a599146` or later without other changes (1022 on `b05f0cd`).

Run: `rtk bunx tsc --noEmit -p .`
Expected: no error.

Run: `~/.local/bin/bun build web/main.ts --outdir dist-ci --target browser --minify`
Expected: one `main.js` of about 143 KB.

Run: `claude plugin test .`
Expected: all pass.

Run: `claude plugin validate .`
Expected: validation passed.

- [ ] **Step 2: Write the check scripts**

A throwaway daemon on port 7581 with its own state and HOME, and a headless Chrome on port 9333. Never port 7477, never the real HOME, never `install.sh`.

Create `dist-ci/city-check/lib.ts`:

```ts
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
// waits for the page to be connected: the machine may change networks under Chrome, which fails a load
export const open = async (search = '', w = 1500, h = 1000) => {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await cdp('Page.enable')
  for (let attempt = 0; attempt < 6; attempt++) {
    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/pair?t=${token}` })
    await sleep(800)
    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/${search}` })
    for (let i = 0; i < 40; i++) {
      await sleep(250)
      if (await ev(`(document.getElementById('daemon-text')||{}).textContent?.startsWith('daemon 127') && document.querySelectorAll('.slab').length > 1`)) {
        await sleep(600)
        return
      }
    }
    console.log('retry', search)
  }
  throw new Error(`no connection for ${search}`)
}
export const shot = async (name: string) => {
  const r = await cdp('Page.captureScreenshot', { format: 'png' })
  await Bun.write(join(dir, 'shots', `${name}.png`), Buffer.from(r.result.data, 'base64'))
  console.log('shot', name)
}
export const floor = (sub: string) => ev(`(()=>{const b=[...document.querySelectorAll('.slab')].find(b=>(b.getAttribute('data-tip')||'').startsWith(${JSON.stringify(sub)}));if(b)b.click();return !!b})()`)
export const cranes = () => ev(`document.querySelectorAll('.slab.building').length`) as Promise<number>
```

Create `dist-ci/city-check/daemon.ts`:

```ts
import { join } from 'node:path'
const repo = process.env.REPO as string
const dir = process.env.CHECK_DIR as string
const { startServer } = await import(join(repo, 'daemon/server'))
const { ensureToken } = await import(join(repo, 'daemon/token'))
startServer({ port: Number(process.env.PORT), token: ensureToken(join(dir, 'state')), publicDir: join(dir, 'dist'), alive: () => true })
console.log('up')
```

Create `dist-ci/city-check/start.sh`:

```bash
#!/bin/bash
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

Create `dist-ci/city-check/stop.sh`:

```bash
#!/bin/bash
DIR=$1
[ -f "$DIR/daemon.pid" ] && kill "$(cat "$DIR/daemon.pid")" 2>/dev/null
[ -f "$DIR/chrome.pid" ] && kill "$(cat "$DIR/chrome.pid")" 2>/dev/null
sleep 1
pkill -f "user-data-dir=$DIR/chrome" 2>/dev/null
rm -f "$DIR/daemon.pid" "$DIR/chrome.pid"
echo stopped
```

Create `dist-ci/city-check/scene.ts`:

```ts
// the sessions of the mockups: seven repos, floors 1 to 7, one hall session
import { join_, turn, sleep } from './lib'
const repos = ['alpha', 'beta', 'gamma', 'delta', 'eps', 'zeta', 'eta']
for (const [i, r] of repos.entries()) { await join_(2000 + i, r); if (i % 2 === 0) await turn(2000 + i, 'start'); await sleep(120) }
await join_(1, '')
process.exit(0)
```

Create `dist-ci/city-check/views.ts`:

```ts
import { cdp, ev, floor, open, shot, sleep } from './lib'
const pick = async (name: string) => { if (name === 'hall') await ev(`[...document.querySelectorAll('.slab')].pop().click()`); else await floor(name) }
for (const [time, list] of [['13:00', [['1-hall-jour', 'hall'], ['2-etage3-jour', 'gamma'], ['3-etage7-jour', 'eta']]], ['23:00', [['4-hall-nuit', 'hall'], ['5-etage7-nuit', 'eta']]]] as const) {
  await open(`?time=${time}`)
  for (const [n, f] of list) { await pick(f); await sleep(1600); await shot(n) }
}
process.exit(0)
```

Create `dist-ci/city-check/more.ts`:

```ts
import { cdp, ev, floor, open, shot, sleep, join_ } from './lib'
const hall = () => ev(`[...document.querySelectorAll('.slab')].pop().click()`)
const freeze = (ms: number, click: string) => ev(`(()=>{const real=performance.now.bind(performance);window.__now=real;const t0=real();${click};performance.now=()=>t0+${ms}})()`)
const thaw = () => ev(`performance.now=window.__now`)
const slab = (name: string) => `[...document.querySelectorAll('.slab')].find(b=>(b.getAttribute('data-tip')||'').startsWith('${name}')).click()`

await open('?time=19:30'); await floor('alpha'); await sleep(1600); await shot('dusk-floor1')
await hall(); await sleep(1600); await shot('dusk-hall')
await open('?time=13:00&usage=80'); await floor('alpha'); await sleep(1600); await shot('rain-floor1')
await open('?time=20:00&usage=95'); await floor('eta'); await sleep(1600); await shot('storm-floor7')

await open('?time=13:00'); await floor('beta'); await sleep(1500)
await freeze(88, slab('gamma')); await sleep(400); await shot('slide-up-halfway'); await thaw(); await sleep(600)
await freeze(88, slab('beta')); await sleep(400); await shot('slide-down-halfway'); await thaw(); await sleep(600)
await floor('alpha'); await sleep(1500)
await freeze(88, slab('delta')); await sleep(400); await shot('jump-three-halfway'); await thaw(); await sleep(600)
await shot('jump-three-after')


await open('?time=13:00', 5120, 2880); await sleep(2500); await hall(); await sleep(2500); await shot('large-hall-day')
await open('?time=23:00', 5120, 2880); await sleep(2500); await floor('gamma'); await sleep(2500); await shot('large-floor3-night')
await open('?time=13:00', 760, 520); await sleep(1500); await hall(); await sleep(1500); await shot('small-hall')
await floor('gamma'); await sleep(1500); await shot('small-floor3')

for (const [i, r] of ['theta', 'iota', 'kappa', 'lambda', 'mu'].entries()) { await join_(2100 + i, r); await sleep(120) }
await open('?time=13:00'); await sleep(6000); await floor('mu'); await sleep(2000); await shot('floor12-day')
await open('?time=23:00'); await sleep(500); await floor('mu'); await sleep(2000); await shot('floor12-night')
await open('?time=13:00', 5120, 2880); await sleep(2500); await floor('mu'); await sleep(2500); await shot('large-floor12')
process.exit(0)
```

Create `dist-ci/city-check/occ.ts`:

```ts
// Two moments, at 1500x1000 and 13:00, where a car on a back street is half behind a neighbour: the clock of the streets is set, half a second apart.
import { cdp, ev, floor, open, sleep } from './lib'
await open('?time=13:00')
await floor('alpha')
await sleep(1500)
for (const [name, T, x] of [['a', 1797941151300, 1044], ['b', 1797941443200, 492]] as const) {
  for (const [n, d] of [[1, -500], [2, 0], [3, 500], [4, 1000]] as const) {
    await ev(`Date.now=()=>${T + d}`)
    await sleep(350)
    const r = await cdp('Page.captureScreenshot', { format: 'png', clip: { x: x - 130, y: 55, width: 260, height: 180, scale: 2 } })
    await Bun.write(`${process.env.CHECK_DIR}/shots/occlusion-${name}${n}.png`, Buffer.from(r.result.data, 'base64'))
  }
}
console.log('done')
process.exit(0)
```

Create `dist-ci/city-check/bench.ts`:

```ts
// Drawing times in the browser, generated blocks included. Built into bench.js and injected in a blank page.
import { drawCity, drawFront, drawHorizon } from '../../web/city/layers'
import { cityArea, horizonArea, lookOf, viewOf } from '../../web/city/view'
import { lightAt } from '../../web/daycycle'
;(globalThis as unknown as { bench: unknown }).bench = (pw: number, ph: number, scale: number, minutes: number) => {
  const v = viewOf(pw, ph, (pw - 412 * scale) / 2, (ph - 272 * scale) / 2, scale)
  const look = lookOf(lightAt(minutes), 'clear', minutes)
  const t0 = performance.now()
  drawHorizon(horizonArea(v), look)
  drawCity(cityArea(v), look)
  drawFront(cityArea(v), look)
  return { w: v.w, h: v.h, ms: Math.round(performance.now() - t0) }
}
```

Create `dist-ci/city-check/bench-run.ts`:

```ts
const targets = (await (await fetch('http://127.0.0.1:9333/json/list')).json()) as { type: string; webSocketDebuggerUrl: string }[]
const ws = new WebSocket(targets.find((t) => t.type === 'page')!.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r))
let id = 0
const ev = (expression: string) => new Promise<any>((res) => { const i = ++id; const h = (e: any) => { const m = JSON.parse(String(e.data)); if (m.id === i) { ws.removeEventListener('message', h); res(m.result?.result?.value) } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })) })
await ev(await Bun.file(`${process.env.CHECK_DIR}/bench.js`).text())
for (const [w, h, s] of [[1500, 1000, 3], [5120, 2880, 4]]) for (const m of [780, 1380]) {
  let best: { ms: number } | undefined
  for (let i = 0; i < 6; i++) {
    const r = JSON.parse(await ev(`JSON.stringify(bench(${w},${h},${s},${m}))`))
    if (!best || r.ms < best.ms) best = r
    await new Promise((x) => setTimeout(x, 500))
  }
  console.log(m, JSON.stringify(best))
}
process.exit(0)
```

- [ ] **Step 3: Take the pictures**

From the repository root, one command at a time:

```bash
bash dist-ci/city-check/start.sh $PWD/dist-ci/city-check
CHECK_DIR=$PWD/dist-ci/city-check ~/.local/bin/bun dist-ci/city-check/scene.ts
CHECK_DIR=$PWD/dist-ci/city-check ~/.local/bin/bun dist-ci/city-check/views.ts
CHECK_DIR=$PWD/dist-ci/city-check ~/.local/bin/bun dist-ci/city-check/occ.ts
CHECK_DIR=$PWD/dist-ci/city-check ~/.local/bin/bun dist-ci/city-check/more.ts
```

`more.ts` takes several minutes on a loaded machine: run it in the background. The pictures are in `dist-ci/city-check/shots/`. If a page stays unconnected the scripts retry, and a run that gives up can be started again (run `scene.ts` first if the daemon was restarted).

- [ ] **Step 4: Look at every picture**

- `1-` to `5-`: set each beside its mockup. Same streets, buildings, shops, colours and light. Expected differences: the letters of the signs, live walkers and cars instead of painted ones, fewer lit windows at 23:00.
- `dusk-*`: orange sky and haze, lamps and shop windows lit. `rain-*`, `storm-*`: grey haze, umbrellas.
- `slide-*-halfway`, `jump-three-halfway`: the room, the facade, the city and the horizon have moved together, no gap under the facade.
- `occlusion-*`: a car goes in and out from behind a building, never drawn over it.
- `floor12-*`, `large-*`: no sky between the horizon and the ground, the camera side stays low, no two neighbouring blocks alike in front.
- `small-*`: the middle of the same city.

- [ ] **Step 5: Measure**

```bash
~/.local/bin/bun build dist-ci/city-check/bench.ts --outfile dist-ci/city-check/bench.js --target browser --format iife
CHECK_DIR=$PWD/dist-ci/city-check ~/.local/bin/bun dist-ci/city-check/bench-run.ts
```

Run it right after `start.sh`, on a blank page. Targets: under 200 ms at 500 by 332 (500 by 334 in the output), under 600 ms at 1280 by 720. Measured on a 22-thread machine: 111 to 193 ms and 323 to 499 ms, the higher ends under heavy load. On a slower machine compare with the load in mind before changing code.

- [ ] **Step 6: Stop everything**

```bash
bash dist-ci/city-check/stop.sh $PWD/dist-ci/city-check
rtk ss -ltn
```

Expected: nothing listens on 7581 or 9333. Show the pictures to the user before they are asked to install.


---
