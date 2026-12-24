import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { AGENT_KINDS } from '../shared/agents'
import { HALL_SEATS, SEATS, type SessionView, type Status } from '../shared/wire'
import { BUILD_MS } from './births'
import { lightAt } from './daycycle'
import { FADE_MS, Fades } from './fade'
import { sv } from './fixtures'
import { CANVAS_H, CANVAS_W, DESKS } from './layout'
import { at as project } from './proj'
import { Scene } from './scene'
import { drawFrame, drawRoom, Painter, stamps, type FrameOpts } from './sprites'

const FEW = stamps.perFrame
const toX = (gx: number, gy: number): number => project(gx, gy)[0]
const toY = (gx: number, gy: number, z: number): number => project(gx, gy, z)[1]
const forget = (): void => { stamps.kept.clear(); stamps.perFrame = FEW; stamps.left = 0 }
beforeEach(forget)
afterEach(forget)

const ST: Status[] = ['working', 'idle', 'stale', 'waiting_perm']
const crew = (floor: number, shift = 0) => new Map<number, SessionView>(Array.from({ length: floor === 0 ? HALL_SEATS : SEATS }, (_, i) => [i + 1, sv(i + 1, i, { floor, repo: floor === 0 ? '' : 'r', status: ST[(i + shift) % 4] as Status, tool: 'Bash', agent: AGENT_KINDS[(i + shift) % AGENT_KINDS.length] as string, ctxTokens: shift * 100_000 })]))
function shot(floor: number, m: Map<number, SessionView>, opts: FrameOpts = {}, scene?: Scene, now = 5000): string {
  const sc = scene ?? new Scene()
  if (!scene) { sc.setView(floor); sc.sync(m.values(), true) }
  const p = new Painter(CANVAS_W, CANVAS_H)
  drawRoom(p, opts.light ?? lightAt(840))
  drawFrame(p, sc, m, now, new Map(), { floor, ...opts })
  return Bun.hash(p.data).toString(36)
}
// The same frame drawn with no stamp at all.
function plain(...a: Parameters<typeof shot>): string {
  const kept = new Map(stamps.kept)
  stamps.kept.clear()
  stamps.perFrame = stamps.left = 0
  const h = shot(...a)
  expect(stamps.kept.size).toBe(0)
  for (const [k, v] of kept) stamps.kept.set(k, v)
  stamps.perFrame = stamps.left = FEW
  return h
}

describe('stamps', () => {
  test('a frame is the same with and without them: hall and floor, day and night, every agent on every seat', () => {
    for (const floor of [0, 1]) for (const minutes of [840, 1350]) for (let shift = 0; shift < AGENT_KINDS.length; shift++) {
      const m = crew(floor, shift), o = { light: lightAt(minutes) }
      const want = plain(floor, m, o)
      stamps.perFrame = stamps.left = 999
      expect(shot(floor, m, o)).toBe(want) // the frame that makes them
      const made = stamps.kept.size
      expect(shot(floor, m, o)).toBe(want) // the frame that uses them
      expect(stamps.kept.size).toBe(made)
    }
  })
  test('none is made in the first frame, one in each of the next, and the picture does not change while they come', () => {
    const m = crew(1), want = plain(1, m)
    stamps.left = 0 // as on a page that loads
    expect(shot(1, m)).toBe(want)
    expect(stamps.kept.size).toBe(0)
    for (let i = 1; i <= 60; i++) {
      const before = stamps.kept.size
      expect(shot(1, m)).toBe(want)
      expect(stamps.kept.size - before).toBeLessThanOrEqual(FEW)
    }
    const all = stamps.kept.size
    shot(1, m)
    expect(stamps.kept.size).toBe(all)
  })
  test('piles of sheets: the same with and without stamps, a new picture at each height, nothing changed below 25 %', () => {
    const at = (ctxTokens: number) => new Map([...crew(1)].map(([id, s]) => [id, { ...s, ctxTokens }]))
    const heights = [0, 100_000, 200_000, 300_000, 360_000]
    const want = heights.map((t) => plain(1, at(t)))
    expect(new Set(want).size).toBe(heights.length)
    expect(plain(1, at(99_999))).toBe(want[0] as string)
    stamps.perFrame = stamps.left = 999
    for (let turn = 0; turn < 2; turn++) expect(heights.map((t) => { stamps.left = 999; return shot(1, at(t)) })).toEqual(want) // up, then back to nothing: the paper returns
  })
  test('a pile changes its own desk only, and every seat shows each height', () => {
    const pixels = (m: Map<number, SessionView>): Uint32Array => {
      const sc = new Scene(), p = new Painter(CANVAS_W, CANVAS_H)
      sc.setView(1)
      sc.sync(m.values(), true)
      drawFrame(p, sc, m, 5000, new Map(), { floor: 1 })
      return p.words
    }
    const base = pixels(crew(1))
    for (let seat = 0; seat < SEATS; seat++) {
      const seen = new Set<string>(), d = DESKS[seat] as (typeof DESKS)[number]
      const left = toX(d.gx - 0.1, d.gy + 0.95), right = toX(d.gx + 0.95, d.gy), top = toY(d.gx, d.gy, 26), bottom = toY(d.gx + 0.95, d.gy + 0.95, 9)
      for (const ctxTokens of [100_000, 200_000, 300_000, 360_000]) {
        const m = crew(1)
        m.set(seat + 1, { ...(m.get(seat + 1) as SessionView), ctxTokens })
        const now = pixels(m), changed: number[] = []
        now.forEach((v, i) => { if (v !== base[i]) changed.push(i) })
        expect(changed.length).toBeGreaterThan(0)
        for (const i of changed) {
          const x = i % CANVAS_W, y = Math.floor(i / CANVAS_W)
          expect(x >= left && x <= right && y >= top && y <= bottom).toBe(true)
        }
        seen.add(changed.map((i) => `${i}:${now[i]}`).join())
      }
      expect(seen.size).toBe(4)
    }
  })
  test('a floor being built and a room that fades look the same, whether the stamps were made during it or before', () => {
    const m = crew(1)
    const run = (frame: (o: FrameOpts, now: number) => string): string[] => {
      const out: string[] = []
      for (let age = 0; age <= BUILD_MS; age += 300) out.push(frame({ build: age }, 5000))
      const fades = new Fades()
      for (let k = 0; k <= 8; k++) out.push(frame({ fades }, 5000 + (k * FADE_MS) / 6))
      return out
    }
    const want = run((o, now) => plain(1, m, o, undefined, now))
    stamps.perFrame = stamps.left = 999
    expect(run((o, now) => shot(1, m, o, undefined, now))).toEqual(want)
    expect(shot(1, m)).toBe(plain(1, m)) // and none of these moments stayed in a stamp
    expect(run((o, now) => { stamps.perFrame = stamps.left = 999; return shot(1, m, o, undefined, now) })).toEqual(want)
  })
  test('open lift doors do not get into a stamp', () => {
    const m = crew(1), sc = new Scene()
    sc.setView(1)
    sc.sync(m.values(), true)
    Object.defineProperty(sc, 'doors', { value: { open: 0.67 } })
    stamps.perFrame = stamps.left = 999
    const first = shot(1, m, {}, sc)
    expect(plain(1, m, {}, sc)).toBe(first)
    expect(shot(1, m)).toBe(plain(1, m))
  })
})
