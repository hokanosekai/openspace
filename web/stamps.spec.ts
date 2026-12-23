import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { AGENT_KINDS } from '../shared/agents'
import { HALL_SEATS, SEATS, type SessionView, type Status } from '../shared/wire'
import { BUILD_MS } from './births'
import { lightAt } from './daycycle'
import { FADE_MS, Fades } from './fade'
import { sv } from './fixtures'
import { CANVAS_H, CANVAS_W } from './layout'
import { Scene } from './scene'
import { drawFrame, drawRoom, Painter, stamps, type FrameOpts } from './sprites'

const FEW = stamps.perFrame
const forget = (): void => { stamps.kept.clear(); stamps.perFrame = FEW; stamps.left = 0 }
beforeEach(forget)
afterEach(forget)

const ST: Status[] = ['working', 'idle', 'stale', 'waiting_perm']
const crew = (floor: number, shift = 0) => new Map<number, SessionView>(Array.from({ length: floor === 0 ? HALL_SEATS : SEATS }, (_, i) => [i + 1, sv(i + 1, i, { floor, repo: floor === 0 ? '' : 'r', status: ST[(i + shift) % 4] as Status, tool: 'Bash', agent: AGENT_KINDS[(i + shift) % AGENT_KINDS.length] as string })]))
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
