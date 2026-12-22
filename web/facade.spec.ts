import { describe, expect, test } from 'bun:test'

import { HALL_SEATS, SEATS, type FloorInfo } from '../shared/wire'
import { lightAt } from './daycycle'
import { ARM, bandTop, drawFacade, drawStreet, EDGES, facadeFloors, facadeKey, FLOOR_H, groundZ, lanePoint, laneLength, repoLabel, SIGN, SLAB, SLIDE_PAD, streetFits, windowCount, windowSlot, windowStates, type FacadeIn } from './facade'
import { SLIDE_PCT } from './floors'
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
  test('it only keys the floors that are drawn', () => {
    const fl = floorsOf(4), s = (floor: number, status: 'idle' | 'working' = 'idle') => [{ floor, seat: 0, status }]
    expect(facadeKey(3, fl, s(0, 'idle'), 2)).toBe(facadeKey(3, fl, s(0, 'working'), 2)) // floor 0 is off the page
    expect(facadeKey(3, fl, s(1, 'idle'), 2)).not.toBe(facadeKey(3, fl, s(1, 'working'), 2))
    expect(facadeKey(3, fl, [], 2)).not.toBe(facadeKey(3, floorsOf(4, [0]), [], 3))
    expect(facadeKey(3, floorsOf(4, [0]), [], 2)).toBe(facadeKey(3, fl, [], 2))
  })
  })

describe('SLIDE_PAD', () => {
  test('it covers the slide of the building with a margin', () => {
    expect(SLIDE_PAD).toBeGreaterThan((CANVAS_H * SLIDE_PCT) / 100 + 1)
  })
})
