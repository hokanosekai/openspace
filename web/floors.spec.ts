import { describe, expect, test } from 'bun:test'

import type { FloorInfo } from '../shared/wire'
import { MAX_SESSIONS } from '../shared/wire'
import { awayLabel, FAIL_ALERT_MS, FloorMemory, flightFloors, repoChoice, repoOfFloor, resolveView, slabsOf, slabTitle, slideFrames, stepFloor, viewKey } from './floors'

const F = (n: number, repo: string | null = null, count = 1, asleep = false): FloorInfo => ({ n, repo, count, asleep })
const floors = [F(0), F(1, 'mono', 2), F(2, 'infra', 3)]

describe('repoChoice', () => {
  test('the stored repo when it still has a floor, else the hall', () => {
    expect(repoChoice(viewKey('infra'), floors)).toBe('infra')
    expect(repoChoice(viewKey('gone'), floors)).toBeNull()
    expect(repoChoice(viewKey(null), floors)).toBeNull()
    expect(repoChoice(null, floors)).toBeNull()
    expect(repoChoice('{', floors)).toBeNull()
  })
  test('a legacy numeric value is ignored, even when a floor has that number', () => {
    expect(repoChoice('2', floors)).toBeNull()
    expect(repoChoice('1', floors)).toBeNull()
  })
  test('a repo folder named like a number round-trips', () => {
    expect(repoChoice(viewKey('2024'), [F(0), F(1, '2024')])).toBe('2024')
  })
})

describe('repoOfFloor', () => {
  test('the repo of a floor number, null for the hall or an unknown number', () => {
    expect(repoOfFloor(2, floors)).toBe('infra')
    expect(repoOfFloor(0, floors)).toBeNull()
    expect(repoOfFloor(9, floors)).toBeNull()
  })
})

describe('stepFloor', () => {
  test('PageUp goes one floor up, PageDown one down, never past the ends', () => {
    expect(stepFloor(0, floors, 1)).toBe(1)
    expect(stepFloor(1, floors, 1)).toBe(2)
    expect(stepFloor(2, floors, 1)).toBe(2)
    expect(stepFloor(1, floors, -1)).toBe(0)
    expect(stepFloor(0, floors, -1)).toBe(0)
  })
  test('a floor that is not there steps to the hall', () => expect(stepFloor(7, floors, 1)).toBe(0))
})

describe('slabsOf building', () => {
  test('a floor whose repo is under construction is flagged, the hall never', () => {
    const fl = [F(0), F(1, 'mono', 2), F(2, 'infra', 3)]
    expect(slabsOf(fl, [], 0, 0, new Set(['infra'])).map((s) => s.building)).toEqual([true, false, false])
    expect(slabsOf(fl, [], 0, 0).map((s) => s.building)).toEqual([false, false, false])
  })
})

describe('slabsOf', () => {
  const sv = (floor: number, over: object = {}) => ({ floor, status: 'working' as const, lastToolFailedAt: null as number | null, ...over })
  test('top floor first, the current one flagged, counts and repos carried over', () => {
    const slabs = slabsOf(floors, [], 1, 0)
    expect(slabs.map((s) => s.n)).toEqual([2, 1, 0])
    expect(slabs.map((s) => s.current)).toEqual([false, true, false])
    expect(slabs[1]).toMatchObject({ repo: 'mono', count: 2 })
  })
  test('a slab carries the asleep state of its floor', () => {
    const slabs = slabsOf([F(0), F(1, 'mono', 2, true), F(2, 'infra', 3)], [], 0, 0)
    expect(slabs.map((s) => s.asleep)).toEqual([false, true, false])
  })
  test('a slab is in alert while a session there waits on a permission', () => {
    const slabs = slabsOf(floors, [sv(2, { status: 'waiting_perm' }), sv(1)], 0, 1000)
    expect(slabs.map((s) => s.alert)).toEqual([true, false, false])
  })
  test('a failed tool call alerts for 10 seconds, then no more', () => {
    expect(slabsOf(floors, [sv(1, { lastToolFailedAt: 1000 })], 0, 1000 + FAIL_ALERT_MS - 1).find((s) => s.n === 1)!.alert).toBe(true)
    expect(slabsOf(floors, [sv(1, { lastToolFailedAt: 1000 })], 0, 1000 + FAIL_ALERT_MS).find((s) => s.n === 1)!.alert).toBe(false)
  })
})

describe('labels and slide', () => {
  test('the title is the repo and the session count', () => {
    expect(slabTitle({ repo: 'mono', count: 2, asleep: false })).toBe('mono · 2 sessions')
    expect(slabTitle({ repo: null, count: 1, asleep: false })).toBe('hall · 1 session')
    expect(slabTitle({ repo: 'mono', count: 1, asleep: true })).toBe('mono · 1 session · asleep')
  })
  test('the new floor slides in from below when going up and from above when going down', () => {
    expect(slideFrames(1)[0]!.transform).toBe('translateY(14%)')
    expect(slideFrames(-1)[0]!.transform).toBe('translateY(-14%)')
    expect(slideFrames(1).at(-1)).toEqual({ transform: 'none', opacity: 1 })
  })
})

describe('resolveView', () => {
  test('the viewed repo maps to its current number', () => {
    expect(resolveView('infra', floors)).toEqual({ repo: 'infra', n: 2 })
    expect(resolveView(null, floors)).toEqual({ repo: null, n: 0 })
  })
  test('a lower floor dissolving renumbers the view but keeps its repo', () => {
    const after = [F(0), F(1, 'infra', 3)]
    expect(resolveView('infra', after)).toEqual({ repo: 'infra', n: 1 })
  })
  test('a repo with no floor any more falls back to the hall', () => {
    expect(resolveView('mono', [F(0), F(1, 'infra')])).toEqual({ repo: null, n: 0 })
  })
})

describe('FloorMemory', () => {
  test('keeps the last floor per id and the most recent ones past the cap', () => {
    const m = new FloorMemory(2)
    m.remember({ id: 1, floor: 1 })
    m.remember({ id: 2, floor: 2 })
    m.remember({ id: 3, floor: 0 })
    expect(m.get(1)).toBeUndefined()
    expect(m.get(2)).toBe(2)
    expect(m.get(3)).toBe(0)
  })
  test('the default cap is the daemon session cap', () => {
    const m = new FloorMemory()
    for (let p = 1; p <= MAX_SESSIONS; p++) m.remember({ id: p, floor: 1 })
    expect(m.get(1)).toBe(1)
    expect(m.size).toBe(MAX_SESSIONS)
  })
  test('rebuild drops what the snapshot no longer holds', () => {
    const m = new FloorMemory()
    m.remember({ id: 1, floor: 1 })
    m.remember({ id: 2, floor: 2 })
    m.rebuild([{ id: 2, floor: 1 }, { id: 3, floor: 0 }])
    expect(m.get(1)).toBeUndefined()
    expect(m.get(2)).toBe(1)
    expect(m.get(3)).toBe(0)
  })
})

describe('flightFloors', () => {
  const known = new Map([[1, 0], [2, 1], [3, 1]])
  const of = (id: number) => known.get(id)
  test('each end takes its last known floor, so a session that just left keeps its own', () => {
    expect(flightFloors(2, 3, of)).toEqual([1, 1])
    expect(flightFloors(1, 2, of)).toEqual([0, 1])
  })
  test('a flight to the lift (a name that matches nobody) uses the sender floor, an unknown sender the hall', () => {
    expect(flightFloors(2, null, of)).toEqual([1, 1])
    expect(flightFloors(9, null, of)).toEqual([0, 0])
    expect(flightFloors(2, 9, of)).toEqual([1, 1])
  })
})

describe('the label of an empty desk', () => {
  test('the hall, or the floor number', () => {
    expect(awayLabel(0)).toBe('hall')
    expect(awayLabel(3)).toBe('floor 3')
  })
})
