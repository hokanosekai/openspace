import { describe, expect, test } from 'bun:test'

import type { Outcome, Plan, PlanIn } from './idle'
import { LIFT_IN, LIFT_POS, seatSpots } from './layout'
import { napOf } from './idle'
import { BOOK_MS, HOLD_CAP_MS, STARTLE_MS, FLIGHT_MS, route, RUN, Scene, SPEED, type Actor, type Helper, type PlanFn } from './scene'
import { SPOTS, meetingSpot, placeGroups } from './spots'
import type { SessionView } from '../shared/wire'

import { sv } from './fixtures'

describe('Scene', () => {
  test('a new session steps out of the lift and walks to its seat', () => {
    const sc = new Scene()
    sc.sync([sv(1, 0)])
    const a = sc.actors.get(1)!
    expect(a.pos).toEqual(LIFT_IN)
    for (let i = 0; i < 200; i++) sc.step(100)
    expect(a.path.length).toBe(0)
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('sessions present at load are placed directly', () => {
    const sc = new Scene()
    sc.sync([sv(1, 3)], true)
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(3).stand)
  })
  test('an instant sync drops a session that is gone, no walk to the lift', () => {
    const sc = new Scene()
    sc.sync([sv(1, 0), sv(2, 1)], true)
    sc.sync([sv(2, 1)], true)
    expect(sc.actors.has(1)).toBe(false)
    expect(sc.actors.has(2)).toBe(true)
  })
  test('a session that leaves walks into the lift and disappears', () => {
    const sc = new Scene()
    sc.sync([sv(1, 0)], true)
    sc.sync([])
    expect(sc.actors.get(1)!.leaving).toBe(true)
    expect(sc.actors.get(1)!.target).toEqual(LIFT_POS)
    for (let i = 0; i < 200; i++) sc.step(100)
    expect(sc.actors.has(1)).toBe(false)
  })
  test('a corridor session has no actor until it gets a seat', () => {
    const sc = new Scene()
    sc.sync([sv(1, null)])
    expect(sc.actors.has(1)).toBe(false)
    sc.sync([sv(1, 2)])
    expect(sc.actors.get(1)!.path.at(-1)).toEqual(seatSpots(2).stand)
  })
  test('a flight lives FLIGHT_MS then goes', () => {
    const sc = new Scene()
    sc.addFlight({ gx: 1, gy: 1 }, { gx: 5, gy: 1 }, 0)
    sc.prune(FLIGHT_MS - 1)
    expect(sc.flights.length).toBe(1)
    sc.prune(FLIGHT_MS + 1)
    expect(sc.flights.length).toBe(0)
  })
  test('route ends exactly on the target', () => {
    const r = route(LIFT_POS, seatSpots(5).stand, 1)
    expect(r.at(-1)).toEqual(seatSpots(5).stand)
  })
})

let now = 100_000
const run = (sc: Scene, m: Map<number, SessionView>, ms: number) => {
  for (let t = 0; t < ms; t += 100) {
    now += 100
    sc.tick(m, now)
    sc.step(100)
  }
}
const world = (...list: SessionView[]) => worldWith({}, ...list)
const worldWith = (opts: ConstructorParameters<typeof Scene>[0], ...list: SessionView[]) => {
  const m = new Map(list.map((s) => [s.id, s]))
  const sc = new Scene(opts)
  sc.sync(m.values(), true)
  return { sc, m }
}
// A world that is not a load: the avatars come out of the lift and walk (a load, an instant sync, places them at once).
const liveWith = (opts: ConstructorParameters<typeof Scene>[0], ...list: SessionView[]) => {
  const m = new Map(list.map((s) => [s.id, s]))
  const sc = new Scene(opts)
  sc.sync(m.values())
  return { sc, m }
}
const MIN = 60_000
// Runs until the condition holds (and fails the test if it never does), in steps of 100 ms.
const until = (sc: Scene, m: Map<number, SessionView>, cond: () => boolean, limit = 120_000): void => {
  for (let t = 0; t < limit && !cond(); t += 100) run(sc, m, 100)
  expect(cond()).toBe(true)
}
const there = (w: Actor | Helper) => w.path.length === 0 && w.spot !== null && w.pos.gx === SPOTS[w.spot]!.at.gx && w.pos.gy === SPOTS[w.spot]!.at.gy
const working = (id: number, seat: number, tool?: string, over: Partial<SessionView> = {}) => sv(id, seat, { status: 'working', ...(tool ? { tool } : {}), ...over })

describe('moves by tool', () => {
  test('a read held for 2 s sends the actor to the shelf, 5 s without one brings it back', () => {
    const { sc, m } = world(working(1, 0, 'Read'))
    const a = sc.actors.get(1)!
    run(sc, m, 1500)
    expect(a.place).toBe('desk')
    run(sc, m, 1000)
    expect(a.place).toBe('read')
    run(sc, m, 8000)
    expect(there(a)).toBe(true)
    m.set(1, working(1, 0))
    run(sc, m, 4500)
    expect(a.place).toBe('read')
    run(sc, m, 1000)
    expect(a.place).toBe('desk')
    run(sc, m, 8000)
    expect(a.pos).toEqual(seatSpots(0).stand)
    expect(a.spot).toBeNull()
  })
  test('web goes to a window, plan to the whiteboard, Bash stays at the desk', () => {
    const { sc, m } = world(working(1, 0, 'WebFetch'), working(2, 1, 'TodoWrite'), working(3, 2, 'Bash'))
    run(sc, m, 3000)
    expect(sc.actors.get(1)!.place).toBe('web')
    expect(sc.actors.get(2)!.place).toBe('plan')
    expect(sc.actors.get(3)!.place).toBe('desk')
    expect(SPOTS[sc.actors.get(1)!.spot!]!.kind).toBe('web')
    expect(SPOTS[sc.actors.get(2)!.spot!]!.kind).toBe('plan')
  })
  test('the nearest free spot is taken, two actors never share one', () => {
    const { sc, m } = world(working(1, 0, 'Grep'), working(2, 2, 'Glob'))
    run(sc, m, 3000)
    const [a, b] = [sc.actors.get(1)!, sc.actors.get(2)!]
    expect(a.place).toBe('read')
    expect(b.place).toBe('read')
    expect(a.spot).not.toBe(b.spot)
  })
  test('with no free spot of the kind the actor stays at its desk, and gets one when it frees up', () => {
    const { sc, m } = world(working(1, 0, 'Read'), working(2, 1, 'Read'), working(3, 2, 'Read'), working(4, 3, 'Read'))
    run(sc, m, 3500)
    const places = [1, 2, 3, 4].map((p) => sc.actors.get(p)!.place)
    expect(places.filter((p) => p === 'read').length).toBe(3)
    expect(places.filter((p) => p === 'desk').length).toBe(1)
    m.delete(1)
    sc.sync(m.values())
    run(sc, m, 6000)
    expect([2, 3, 4].map((p) => sc.actors.get(p)!.place)).toEqual(['read', 'read', 'read'])
  })
  test('a stale session leaves the shelf to nap, at its desk or on the sofa', () => {
    const { sc, m } = world(working(1, 0, 'Read'))
    run(sc, m, 3000)
    const a = sc.actors.get(1)!
    m.set(1, sv(1, 0, { status: 'stale' }))
    run(sc, m, 10_000)
    expect(['desk', 'sofa']).toContain(a.place)
    expect(a.nap).not.toBeNull()
  })
  test('a permission wait sends the actor back to its desk at once', () => {
    const { sc, m } = world(working(1, 0, 'Read'))
    run(sc, m, 3000)
    m.set(1, sv(1, 0, { status: 'waiting_perm', tool: 'Read' }))
    run(sc, m, 300)
    expect(sc.actors.get(1)!.place).toBe('desk')
  })
})

describe('subagent walkers', () => {
  const agent = (id: string, tool?: string) => ({ id, type: 'Explore', desc: 'd', startedAt: 0, ...(tool ? { tool } : {}) })
  test('a subagent stands at its home, goes to the window on its own tool, the owner stays', () => {
    const { sc, m } = world(working(1, 0, 'Bash', { agents: [agent('a1', 'WebFetch')] }))
    const h = sc.helpers.get('1:a1')!
    expect(h.pos).toEqual(seatSpots(0).agents[0]!)
    run(sc, m, 3000)
    expect(h.place).toBe('web')
    expect(sc.actors.get(1)!.place).toBe('desk')
    run(sc, m, 8000)
    expect(there(h)).toBe(true)
    m.set(1, working(1, 0, 'Bash', { agents: [agent('a1')] }))
    run(sc, m, 5500)
    expect(h.place).toBe('desk')
  })
  test('a subagent that ends frees its spot and disappears', () => {
    const { sc, m } = world(working(1, 0, 'Bash', { agents: [agent('a1', 'Read')] }))
    run(sc, m, 3000)
    expect(sc.helpers.get('1:a1')!.place).toBe('read')
    m.set(1, working(1, 0))
    run(sc, m, 200)
    expect(sc.helpers.size).toBe(0)
    // the three shelf spots are all free again: three readers get one each
    for (const [id, seat] of [[2, 4], [3, 5], [4, 6]] as const) m.set(id, working(id, seat, 'Read'))
    sc.sync(m.values(), true)
    run(sc, m, 3000)
    expect([2, 3, 4].map((p) => sc.actors.get(p)!.place)).toEqual(['read', 'read', 'read'])
  })
  test('no subagent is drawn while its owner is still walking in', () => {
    const m = new Map([[1, working(1, 0, 'Bash', { agents: [agent('a1')] })]])
    const sc = new Scene()
    sc.sync(m.values())
    expect(sc.helpers.size).toBe(0)
    run(sc, m, 10_000)
    expect(sc.helpers.size).toBe(1)
  })
  test('a second subagent takes the second home spot', () => {
    const { sc } = world(working(1, 0, 'Bash', { agents: [agent('a1'), agent('a2')] }))
    expect(sc.helpers.get('1:a2')!.home).toEqual(seatSpots(0).agents[1]!)
  })
})

// The plan of a slot, given by the spec: id -> what it does.
const planOf = (m: Record<number, Outcome>) => (): Plan => new Map(Object.entries(m).map(([k, v]) => [Number(k), v]))
// A plan that changes with the slot (90 s of the wall clock). first() moves the clock just into a new slot and returns its number: the test then runs 80 s or more to reach the next one.
const bySlot = (f: (slot: number) => Record<number, Outcome>) => (i: PlanIn): Plan => planOf(f(i.slot))()
const first = (): number => {
  now = (Math.floor(now / 90_000) + 1) * 90_000 + 1000
  return Math.floor(now / 90_000)
}
const SOFA = (floor: number) => placeGroups('sofa', floor)[0]![0]!
const visit = (floor: number): Outcome => ({ act: 'sofa', floor, spot: SOFA(floor), variant: 'magazine' })

describe('the plan in the scene', () => {
  test('the plan is asked once per slot, from the sessions frozen at its start, and the avatars take it', () => {
    const asked: { slot: number; ids: number[]; idleFor: number[]; floors: number[] }[] = []
    const sc = new Scene({ plan: (i) => { asked.push({ slot: i.slot, ids: i.sessions.map((x) => x.id), idleFor: i.sessions.map((x) => x.idleFor), floors: [...i.floors] }); return new Map([[1, { act: 'window', floor: 0, spot: placeGroups('window', 0)[0]![0]! }]]) } })
    const m = new Map([[1, sv(1, 0, { idleSince: 90_000 - 5 * MIN })], [2, sv(2, 1, { idleSince: 100_000 })], [3, sv(3, 2, { floor: 2, idleSince: null })]])
    sc.sync(m.values(), true)
    sc.tick(m, 100_000, 100_000)
    sc.tick(m, 170_000, 170_000)
    expect(asked).toEqual([{ slot: 1, ids: [1], idleFor: [5 * MIN], floors: [0, 2] }])
    expect(sc.actors.get(1)!.act).toMatchObject({ act: 'window' })
    expect(sc.actors.get(2)!.act).toBeNull()
    sc.tick(m, 180_000, 180_000)
    expect(asked.map((x) => x.slot)).toEqual([1, 2])
  })
  test('a desk outcome and a session with no outcome leave the act empty', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: { act: 'desk', floor: 0, spot: null } }) }, sv(1, 0), sv(2, 1))
    run(sc, m, 300)
    expect(sc.actors.get(1)!.act).toBeNull()
    expect(sc.actors.get(2)!.act).toBeNull()
  })
  test('an act holds while the session is idle, and ends when it works, waits or asks', () => {
    for (const over of [{ status: 'working' }, { status: 'waiting_perm' }, { status: 'stale' }] as const) {
      const { sc, m } = worldWith({ plan: planOf({ 1: { act: 'stretch', floor: 0, spot: null } }) }, sv(1, 0))
      run(sc, m, 300)
      expect(sc.actors.get(1)!.act).not.toBeNull()
      m.set(1, sv(1, 0, over))
      run(sc, m, 300)
      expect(sc.actors.get(1)!.act).toBeNull()
    }
  })
  test('a meeting wins over an act, and frees its place at once', () => {
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    const { sc, m } = worldWith({ plan: planOf({ 1: { act: 'stretch', floor: 0, spot: null } }) }, sv(1, 0, { agents: ag }))
    run(sc, m, 300)
    expect(sc.actors.get(1)!.act).toBeNull()
    expect(sc.actors.get(1)!.place).toBe('meeting')
  })
})

describe('going to a place and back', () => {
  const W = placeGroups('window', 0).map((g) => g[0]!)
  const C = placeGroups('coffee', 0).map((g) => g[0]!)
  const out = (act: Outcome['act'], spot: number | null, floor = 0): Outcome => ({ act, floor, spot })
  test('the avatar walks to the place of the plan and stays there', () => {
    const { sc, m } = liveWith({ plan: planOf({ 1: out('window', W[0]!) }) }, sv(1, 0))
    const a = sc.actors.get(1)!
    run(sc, m, 300)
    expect(a.place).toBe('look')
    expect(a.path.length).toBeGreaterThan(0)
    run(sc, m, 20_000)
    expect(a.spot).toBe(W[0]!)
    expect(there(a)).toBe(true)
  })
  test('two avatars take the two places they were given', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: out('coffee', C[1]!), 2: out('coffee', C[0]!) }) }, sv(1, 0), sv(2, 1))
    run(sc, m, 30_000)
    expect([1, 2].map((i) => sc.actors.get(i)!.spot)).toEqual([C[1]!, C[0]!])
    expect([1, 2].every((i) => there(sc.actors.get(i)!))).toBe(true)
    expect([1, 2].map((i) => sc.actors.get(i)!.place)).toEqual(['coffee', 'coffee'])
  })
  test('a stretch is at the desk', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: out('stretch', null) }) }, sv(1, 0))
    run(sc, m, 5_000)
    const a = sc.actors.get(1)!
    expect(a.place).toBe('desk')
    expect(a.pos).toEqual(seatSpots(0).stand)
    expect(a.act!.act).toBe('stretch')
  })
  test('when the outcome of the next slot is the desk, the avatar walks back at normal speed', () => {
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k ? { 1: out('window', W[0]!) } : {})) }, sv(1, 0))
    run(sc, m, 20_000)
    const a = sc.actors.get(1)!
    expect(there(a)).toBe(true)
    run(sc, m, 80_000) // the next slot
    expect(a.act).toBeNull()
    expect(a.place).toBe('desk')
    expect(a.run).toBe(false)
    run(sc, m, 20_000)
    expect(a.pos).toEqual(seatSpots(0).stand)
    expect(a.spot).toBeNull()
  })
  test('the places swap between two slots without anybody waiting for the other', () => {
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k ? { 1: out('window', W[0]!), 2: out('window', W[1]!) } : { 1: out('window', W[1]!), 2: out('window', W[0]!) })) }, sv(1, 0), sv(2, 1))
    run(sc, m, 20_000)
    expect([1, 2].map((i) => sc.actors.get(i)!.spot)).toEqual([W[0]!, W[1]!])
    run(sc, m, 80_000)
    run(sc, m, 20_000)
    expect([1, 2].map((i) => sc.actors.get(i)!.spot)).toEqual([W[1]!, W[0]!])
    expect([1, 2].every((i) => there(sc.actors.get(i)!))).toBe(true)
  })
  test('the same place in the next slot is kept: the avatar does not move', () => {
    first()
    const { sc, m } = worldWith({ plan: planOf({ 1: out('window', W[0]!) }) }, sv(1, 0))
    run(sc, m, 20_000)
    const a = sc.actors.get(1)!
    const pos = { ...a.pos }
    run(sc, m, 90_000)
    expect(a.pos).toEqual(pos)
    expect(a.spot).toBe(W[0]!)
  })
  test('a meeting frees the place at once, and the next slot gives it to somebody else', () => {
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k ? { 1: out('coffee', C[0]!) } : { 2: out('coffee', C[0]!) })) }, sv(1, 0), sv(2, 1))
    run(sc, m, 20_000)
    expect(there(sc.actors.get(1)!)).toBe(true)
    m.set(1, sv(1, 0, { agents: ag }))
    run(sc, m, 3_000)
    expect(sc.actors.get(1)!.place).toBe('meeting')
    run(sc, m, 80_000)
    run(sc, m, 20_000)
    expect(sc.actors.get(2)!.spot).toBe(C[0]!)
    expect(there(sc.actors.get(2)!)).toBe(true)
  })
  test('a visit rides the lift, walks to the place on the other floor, and comes back when the slot ends', () => {
    const o = (floor: number): Outcome => ({ act: 'sofa', floor, spot: SOFA(floor), variant: 'magazine' })
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k ? { 1: o(2) } : {})) }, sv(1, 0, { floor: 1, repo: 'a' }), sv(2, 0, { floor: 2, repo: 'b' }))
    sc.setView(2)
    const a = sc.actors.get(1)!
    run(sc, m, 20_000)
    expect(a.floor).toBe(2)
    expect(a.spot).toBe(SOFA(2))
    expect(there(a)).toBe(true)
    run(sc, m, 80_000)
    run(sc, m, 20_000)
    expect(a.floor).toBe(1)
    expect(a.place).toBe('desk')
  })
})

describe('the arcade', () => {
  const [[A]] = placeGroups('arcade', 0) as [[number]]
  const play: Outcome = { act: 'arcade', floor: 0, spot: A }
  test('a hall session walks to the cabinet, plays there, and walks back when the slot ends', () => {
    const k = first()
    const { sc, m } = liveWith({ plan: bySlot((slot) => (slot === k ? { 1: play } : {})) }, sv(1, 0))
    const a = sc.actors.get(1)!
    run(sc, m, 300)
    expect(a.place).toBe('arcade')
    expect(a.path.length).toBeGreaterThan(0)
    run(sc, m, 20_000)
    expect(a.spot).toBe(A)
    expect(there(a)).toBe(true)
    run(sc, m, 80_000)
    expect(a.act).toBeNull()
    run(sc, m, 20_000)
    expect(a.place).toBe('desk')
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('a session of a repo floor rides the lift to the hall to play, and back', () => {
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k ? { 1: play } : {})) }, sv(1, 0, { floor: 1, repo: 'a' }), sv(2, 0, { floor: 2, repo: 'b' }))
    sc.setView(0)
    const a = sc.actors.get(1)!
    run(sc, m, 30_000)
    expect(a.floor).toBe(0)
    expect(a.spot).toBe(A)
    expect(there(a)).toBe(true)
    run(sc, m, 80_000)
    run(sc, m, 30_000)
    expect(a.floor).toBe(1)
    expect(a.place).toBe('desk')
  })
  test('on a load the player is at the cabinet at once', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: play }) }, sv(1, 0))
    run(sc, m, 100)
    const a = sc.actors.get(1)!
    expect(a.spot).toBe(A)
    expect(a.place).toBe('arcade')
    expect(a.path.length).toBe(0)
    expect(a.pos).toEqual(SPOTS[A]!.at)
  })
  test('a session that works again runs back to its desk, and the cabinet is free for the next slot', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: play }) }, sv(1, 0))
    run(sc, m, 20_000)
    const a = sc.actors.get(1)!
    expect(there(a)).toBe(true)
    m.set(1, working(1, 0, 'Bash'))
    sc.tick(m, (now += 100), now)
    expect(a.run).toBe(true)
    expect(a.place).toBe('desk')
    run(sc, m, 20_000)
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('a meeting frees the cabinet at once', () => {
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    const { sc, m } = worldWith({ plan: planOf({ 1: play }) }, sv(1, 0), sv(2, 1))
    run(sc, m, 20_000)
    expect(there(sc.actors.get(1)!)).toBe(true)
    m.set(1, sv(1, 0, { agents: ag }))
    run(sc, m, 3_000)
    expect(sc.actors.get(1)!.place).toBe('meeting')
    expect(sc.actors.get(1)!.act).toBeNull()
  })
})

describe('running back', () => {
  const far = (floor = 0): Outcome => ({ act: 'sofa', floor, spot: SOFA(floor), variant: 'magazine' })
  const awayAt = (over: Partial<SessionView> = {}) => {
    const w = worldWith({ plan: planOf({ 1: far() }) }, sv(1, 0, over))
    run(w.sc, w.m, 30_000)
    expect(there(w.sc.actors.get(1)!)).toBe(true)
    return w
  }
  test('a session that works again calls its avatar back: it runs at twice the speed', () => {
    const { sc, m } = awayAt()
    const a = sc.actors.get(1)!
    expect(a.run).toBe(false)
    m.set(1, working(1, 0))
    sc.tick(m, (now += 100), now)
    expect(a.run).toBe(true)
    expect(a.place).toBe('desk')
    const from = { ...a.pos }
    sc.step(100)
    expect(Math.hypot(a.pos.gx - from.gx, a.pos.gy - from.gy)).toBeCloseTo((SPEED * RUN * 100) / 1000, 5)
  })
  test('a walk that is not a run goes at the normal speed', () => {
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k ? { 1: far() } : {})) }, sv(1, 0))
    run(sc, m, 30_000)
    const a = sc.actors.get(1)!
    until(sc, m, () => a.act === null) // up to the start of the next slot
    const from = { ...a.pos }
    run(sc, m, 100)
    expect(a.run).toBe(false)
    expect(Math.hypot(a.pos.gx - from.gx, a.pos.gy - from.gy)).toBeCloseTo((SPEED * 100) / 1000, 5)
  })
  test('it keeps running until it sits, and the working poses wait for that: no trip to the shelf on the way', () => {
    const { sc, m } = awayAt()
    const a = sc.actors.get(1)!
    m.set(1, working(1, 0, 'Read'))
    for (let i = 0; i < 10; i++) {
      run(sc, m, 100)
      if (a.run) expect(a.place).toBe('desk')
    }
    expect(a.run).toBe(true)
    until(sc, m, () => !a.run)
    expect(a.pos).toEqual(seatSpots(0).stand)
    run(sc, m, 5_000)
    expect(a.place).toBe('read') // seated, the work goes on as usual
  })
  test('a permission wait and a question to the user call it back too', () => {
    for (const over of [{ status: 'waiting_perm' }, { status: 'working', tool: 'AskUserQuestion' }] as const) {
      const { sc, m } = awayAt()
      m.set(1, sv(1, 0, over))
      run(sc, m, 100)
      expect(sc.actors.get(1)!.run).toBe(true)
    }
  })
  test('from another floor: it runs to the lift, rides, and runs to its desk', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: far(2) }) }, sv(1, 0, { floor: 1, repo: 'a' }), sv(2, 0, { floor: 2, repo: 'b' }))
    sc.setView(2)
    run(sc, m, 30_000)
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(2)
    m.set(1, sv(1, 0, { floor: 1, repo: 'a', status: 'working' }))
    sc.tick(m, (now += 100), now)
    expect(a.run).toBe(true)
    expect(a.riding).toBe(1)
    run(sc, m, 30_000)
    expect(a.floor).toBe(1)
    expect(a.run).toBe(false)
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('a session at its desk that starts to work does not run, and neither does one at the shelf for its work', () => {
    const { sc, m } = world(sv(1, 0), sv(2, 1))
    run(sc, m, 1000)
    m.set(1, working(1, 0, 'Bash'))
    m.set(2, working(2, 1, 'Read'))
    run(sc, m, 10_000)
    expect(sc.actors.get(1)!.run).toBe(false)
    expect(sc.actors.get(2)!.run).toBe(false)
    expect(sc.actors.get(2)!.place).toBe('read')
  })
  test('a meeting that ends while the session works is a normal walk back, not a run', () => {
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    const { sc, m } = world(sv(1, 0, { floor: 1, repo: 'x', status: 'working', tool: 'Agent', agents: ag }))
    run(sc, m, 10_000)
    expect(sc.actors.get(1)!.place).toBe('meeting')
    m.set(1, sv(1, 0, { floor: 1, repo: 'x', status: 'working', tool: 'Bash', agents: ag }))
    run(sc, m, 4_000)
    expect(sc.actors.get(1)!.run).toBe(false)
  })
})

describe('partners and sitters', () => {
  const [c0, c1] = placeGroups('chat', 0)[0] as [number, number]
  const [p0, p1] = placeGroups('pingpong', 0)[0] as [number, number]
  const chat = (spot: number, partner: number): Outcome => ({ act: 'chat', floor: 0, spot, with: partner })
  const game = (spot: number, partner: number, floor = 0): Outcome => ({ act: 'game', floor, spot, with: partner, variant: 'pingpong' })
  test('a chat pair is a pair once both are at their cells', () => {
    const { sc, m } = liveWith({ plan: planOf({ 1: chat(c0, 2), 2: chat(c1, 1) }) }, sv(1, 0), sv(2, 1))
    const [a, b] = [sc.actors.get(1)!, sc.actors.get(2)!]
    run(sc, m, 300)
    expect(sc.partnerOf(a)).toBeNull()
    run(sc, m, 30_000)
    expect(sc.partnerOf(a)).toBe(b)
    expect(sc.partnerOf(b)).toBe(a)
  })
  test('a game starts only when both players are at the table', () => {
    // 1 is a hall session, 2 comes from floor 1 and steps out of the lift: they reach the table at different times
    const { sc, m } = liveWith({ plan: planOf({ 1: game(p0, 2), 2: game(p1, 1) }) }, sv(1, 7), sv(2, 0, { floor: 1, repo: 'a' }))
    sc.setView(0)
    const [a, b] = [sc.actors.get(1)!, sc.actors.get(2)!]
    let early = false
    for (let t = 0; t < 40_000; t += 100) {
      run(sc, m, 100)
      if (there(a) !== there(b)) {
        early = true
        expect(sc.partnerOf(a)).toBeNull() // the first one waits at its end
        expect(sc.partnerOf(b)).toBeNull()
      }
    }
    expect(early).toBe(true)
    expect(sc.partnerOf(a)).toBe(b)
  })
  test('a partner whose session works again leaves: the other goes on alone at its place', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: chat(c0, 2), 2: chat(c1, 1) }) }, sv(1, 0), sv(2, 1))
    run(sc, m, 30_000)
    m.set(2, working(2, 1))
    run(sc, m, 300)
    const a = sc.actors.get(1)!
    expect(sc.partnerOf(a)).toBeNull()
    expect(a.place).toBe('chat')
    expect(a.spot).toBe(c0)
    run(sc, m, 20_000)
    expect(there(a)).toBe(true)
  })
  test('a partner whose session is gone leaves the same way', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: game(p0, 2), 2: game(p1, 1) }) }, sv(1, 0), sv(2, 1))
    run(sc, m, 30_000)
    expect(sc.partnerOf(sc.actors.get(1)!)).not.toBeNull()
    m.delete(2)
    sc.sync(m.values())
    run(sc, m, 300)
    expect(sc.partnerOf(sc.actors.get(1)!)).toBeNull()
    expect(sc.actors.get(1)!.spot).toBe(p0)
  })
  test('the sitters of a sofa are the awake avatars seated there, by id', () => {
    const seats = placeGroups('sofa', 0).map((g) => g[0]!)
    const s = (spot: number): Outcome => ({ act: 'sofa', floor: 0, spot, variant: 'phone' })
    const { sc, m } = liveWith({ plan: planOf({ 3: s(seats[0]!), 1: s(seats[1]!), 2: s(seats[2]!) }) }, sv(1, 0), sv(2, 1), sv(3, 2), sv(4, 3))
    run(sc, m, 300)
    expect(sc.sitters(0)).toEqual([])
    run(sc, m, 40_000)
    expect(sc.sitters(0)).toEqual([1, 2, 3])
    expect(sc.sitters(1)).toEqual([])
  })
})

describe('the book', () => {
  const seats = placeGroups('sofa', 0).map((g) => g[0]!)
  const shelves = placeGroups('shelf', 0).map((g) => g[0]!)
  const live = (plan: PlanFn, ...list: SessionView[]) => liveWith({ plan }, ...list)
  const reader = (seat = 0): Outcome => ({ act: 'sofa', floor: 0, spot: seats[seat]!, variant: 'book', shelf: shelves[seat]! })
  test('the reader first takes a book at the shelf, then carries it to the sofa and reads there', () => {
    const { sc, m } = live(planOf({ 1: reader() }), sv(1, 0))
    const a = sc.actors.get(1)!
    let stopped = 0
    let carried = false
    for (let t = 0; t < 40_000; t += 100) {
      run(sc, m, 100)
      if (a.spot === shelves[0] && a.path.length === 0) {
        stopped += 100
        expect(a.book).toBe(false) // the book is taken at the end of the stop
      }
      if (a.book && a.path.length > 0) carried = true
    }
    expect(stopped).toBeGreaterThanOrEqual(BOOK_MS - 200)
    expect(carried).toBe(true)
    expect(a.spot).toBe(seats[0]!)
    expect(a.book).toBe(true)
    expect(there(a)).toBe(true)
  })
  test('when its slot ends it puts the book on the shelf, then goes to its desk', () => {
    const k = first()
    const { sc, m } = live(bySlot((slot) => (slot === k ? { 1: reader() } : {})), sv(1, 0))
    const a = sc.actors.get(1)!
    run(sc, m, 40_000)
    expect(a.book).toBe(true)
    until(sc, m, () => a.act === null)
    run(sc, m, 300)
    expect(a.place).toBe('read')
    expect(a.book).toBe(true) // on its way to the shelf
    run(sc, m, 15_000)
    expect(a.book).toBe(false)
    expect(a.place).toBe('desk')
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('when it runs back the book vanishes at once and the shelf is not visited', () => {
    const { sc, m } = live(planOf({ 1: reader() }), sv(1, 0))
    run(sc, m, 40_000)
    const a = sc.actors.get(1)!
    m.set(1, working(1, 0, 'Bash'))
    run(sc, m, 100)
    expect(a.book).toBe(false)
    expect(a.run).toBe(true)
    for (let t = 0; t < 20_000; t += 100) {
      run(sc, m, 100)
      expect(a.place).not.toBe('read')
    }
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('a shelf place a working session reads at is skipped: the book is taken without the stop', () => {
    const k = first()
    let shelf = 0
    const plan = (i: PlanIn): Plan => (i.slot === k + 1 ? new Map([[1, { act: 'sofa', floor: 0, spot: seats[1]!, variant: 'book', shelf } as Outcome]]) : new Map())
    const { sc, m } = live(plan, sv(1, 5), working(2, 0, 'Read'))
    run(sc, m, 20_000)
    shelf = sc.actors.get(2)!.spot as number // the worker reads at a shelf place; the plan of the next slot gives the reader that very place
    expect(SPOTS[shelf]!.kind).toBe('read')
    const a = sc.actors.get(1)!
    until(sc, m, () => a.act !== null)
    run(sc, m, 300)
    expect(a.book).toBe(true) // taken without a stop
    expect(a.place).not.toBe('read')
    run(sc, m, 30_000)
    expect(a.spot).toBe(seats[1]!)
    expect(sc.actors.get(2)!.spot).toBe(shelf)
  })
  test('a working session that needs a shelf place takes it from a reader still fetching', () => {
    const o: Outcome = { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'book', shelf: shelves[0]! }
    const { sc, m } = live(planOf({ 1: o }), sv(1, 6))
    const a = sc.actors.get(1)!
    until(sc, m, () => a.spot === shelves[0] && a.path.length === 0)
    expect(a.book).toBe(false)
    // three workers want the three shelf places: the third takes the reader's
    for (const [id, seat] of [[2, 0], [3, 1], [4, 2]] as const) m.set(id, working(id, seat, 'Read'))
    sc.sync(m.values())
    run(sc, m, 10_000)
    expect([2, 3, 4].map((i) => sc.actors.get(i)!.place)).toEqual(['read', 'read', 'read'])
    expect(a.book).toBe(true)
    expect(a.spot).not.toBe(shelves[0]!)
    run(sc, m, 20_000)
    expect(a.spot).toBe(seats[0]!)
  })
})

describe('naps', () => {
  const free = () => true
  const sofaId = [1, 2, 3, 4, 5, 6, 7, 8].find((i) => napOf(i, 0, free) !== null)!
  const deskId = [1, 2, 3, 4, 5, 6, 7, 8].find((i) => napOf(i, 0, free) === null)!
  const stale = (id: number, seat = 0): SessionView => sv(id, seat, { status: 'stale' })
  test('both kinds of nap exist among the first ids (the seed decides)', () => {
    expect(sofaId).toBeDefined()
    expect(deskId).toBeDefined()
  })
  test('a stale session whose seed says desk naps at its desk', () => {
    const { sc, m } = world(stale(deskId))
    run(sc, m, 5_000)
    const a = sc.actors.get(deskId)!
    expect(a.nap).toBe('desk')
    expect(a.place).toBe('desk')
  })
  test('a stale session whose seed says sofa lies down on two seats side by side and holds both', () => {
    const { sc, m } = world(stale(sofaId))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    expect(a.nap).toBe('sofa')
    expect(a.napSpots.length).toBe(2)
    expect(a.spot).toBe(a.napSpots[0]!)
    expect(a.path.length).toBe(0)
    const taken = (sc as unknown as { taken: Map<string, Actor> }).taken
    for (const sp of a.napSpots) expect(taken.get(`0:${sp}`)).toBe(a)
  })
  test('the nap choice holds for the whole period', () => {
    const { sc, m } = world(stale(sofaId))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    const spots = [...a.napSpots]
    run(sc, m, 200_000)
    expect(a.nap).toBe('sofa')
    expect(a.napSpots).toEqual(spots)
  })
  test('a sofa that is full at that moment means the desk', () => {
    const seats = placeGroups('sofa', 0).map((g) => g[0]!)
    const hold = seats.map((spot, i): [number, Outcome] => [100 + i, { act: 'sofa', floor: 0, spot, variant: 'phone' }])
    const { sc, m } = worldWith({ plan: planOf(Object.fromEntries(hold)) }, ...hold.map(([id], i) => sv(id, 1 + i)), stale(sofaId))
    run(sc, m, 30_000)
    expect(sc.actors.get(sofaId)!.nap).toBe('desk')
  })
  test('a session that goes stale while away walks home first, then naps', () => {
    const w = worldWith({ plan: planOf({ [deskId]: { act: 'sofa', floor: 0, spot: placeGroups('sofa', 0)[0]![0]!, variant: 'phone' } }) }, sv(deskId, 0))
    run(w.sc, w.m, 30_000)
    const a = w.sc.actors.get(deskId)!
    expect(a.place).toBe('sofa')
    w.m.set(deskId, stale(deskId))
    run(w.sc, w.m, 100)
    expect(a.run).toBe(false)
    expect(a.nap).toBeNull() // still walking home: the nap is decided at the desk
    run(w.sc, w.m, 30_000)
    expect(a.nap).toBe('desk')
    expect(a.place).toBe('desk')
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('it wakes with a start, holds still, then goes back to its desk', () => {
    const { sc, m } = world(stale(sofaId))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    m.set(sofaId, sv(sofaId, 0))
    run(sc, m, 100)
    expect(a.nap).toBeNull()
    expect(a.startle).toBeGreaterThan(0)
    const at = { ...a.pos }
    run(sc, m, STARTLE_MS - 300)
    expect(a.pos).toEqual(at)
    run(sc, m, 30_000)
    expect(a.pos).toEqual(seatSpots(0).stand)
    expect(a.place).toBe('desk')
  })
  test('woken by work, it runs back after the start', () => {
    const { sc, m } = world(stale(sofaId))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    m.set(sofaId, working(sofaId, 0, 'Bash'))
    run(sc, m, 100)
    expect(a.nap).toBeNull()
    run(sc, m, STARTLE_MS + 300)
    expect(a.run).toBe(true)
    until(sc, m, () => !a.run)
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('the seats of a nap are free again once it wakes', () => {
    const { sc, m } = world(stale(sofaId))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    const spots = [...a.napSpots]
    m.set(sofaId, sv(sofaId, 0))
    run(sc, m, 100)
    const taken = (sc as unknown as { taken: Map<string, Actor> }).taken
    for (const sp of spots) expect(taken.get(`0:${sp}`)).not.toBe(a)
  })
})

describe('a load places every place at once', () => {
  const seats = placeGroups('sofa', 0).map((g) => g[0]!)
  const shelves = placeGroups('shelf', 0).map((g) => g[0]!)
  const [c0, c1] = placeGroups('chat', 0)[0] as [number, number]
  const [p0, p1] = placeGroups('pingpong', 0)[0] as [number, number]
  const free = () => true
  const settled = (a: Actor) => a.path.length === 0 && a.riding === null
  test('a place of the idle life: no walk', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'phone' } }) }, sv(1, 0))
    run(sc, m, 100)
    const a = sc.actors.get(1)!
    expect(a.spot).toBe(seats[0]!)
    expect(settled(a)).toBe(true)
    expect(a.pos).toEqual(SPOTS[seats[0]!]!.at)
  })
  test('a place on another floor: no ride either', () => {
    const o: Outcome = { act: 'sofa', floor: 2, spot: placeGroups('sofa', 2)[0]![0]!, variant: 'phone' }
    const { sc, m } = worldWith({ plan: planOf({ 1: o }) }, sv(1, 0, { floor: 1, repo: 'a' }), sv(2, 0, { floor: 2, repo: 'b' }))
    run(sc, m, 100)
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(2)
    expect(settled(a)).toBe(true)
    expect(a.spot).toBe(o.spot as number)
  })
  test('a reader is shown reading, book in hand, with no trip to the shelf', () => {
    const o: Outcome = { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'book', shelf: shelves[0]! }
    const { sc, m } = worldWith({ plan: planOf({ 1: o }) }, sv(1, 0))
    run(sc, m, 100)
    const a = sc.actors.get(1)!
    expect(a.book).toBe(true)
    expect(a.spot).toBe(seats[0]!)
    expect(settled(a)).toBe(true)
  })
  test('both players of a game are at the table, and both of a chat at their cells', () => {
    const plan = planOf({
      1: { act: 'game', floor: 0, spot: p0, with: 2, variant: 'pingpong' },
      2: { act: 'game', floor: 0, spot: p1, with: 1, variant: 'pingpong' },
      3: { act: 'chat', floor: 0, spot: c0, with: 4 },
      4: { act: 'chat', floor: 0, spot: c1, with: 3 },
    })
    const { sc, m } = worldWith({ plan }, sv(1, 0), sv(2, 1), sv(3, 2), sv(4, 3))
    run(sc, m, 100)
    expect(sc.partnerOf(sc.actors.get(1)!)).toBe(sc.actors.get(2)!)
    expect(sc.partnerOf(sc.actors.get(3)!)).toBe(sc.actors.get(4)!)
  })
  test('a sleeper is lying down at once', () => {
    const id = [1, 2, 3, 4, 5, 6, 7, 8].find((i) => napOf(i, 0, free) !== null)!
    const { sc, m } = world(sv(id, 0, { status: 'stale' }))
    run(sc, m, 100)
    const a = sc.actors.get(id)!
    expect(a.nap).toBe('sofa')
    expect(settled(a)).toBe(true)
    expect(a.pos).toEqual(SPOTS[a.napSpots[0]!]!.at)
  })
  test('a session that is not at a place of the idle life is untouched: it sits at its desk', () => {
    const { sc, m } = world(sv(1, 0))
    run(sc, m, 100)
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(0).stand)
    expect(sc.actors.get(1)!.place).toBe('desk')
  })
  test('what comes after a load walks as usual', () => {
    const k = first()
    const { sc, m } = worldWith({ plan: bySlot((slot) => (slot === k + 1 ? { 1: { act: 'sofa', floor: 0, spot: seats[0]!, variant: 'phone' } } : {})) }, sv(1, 0))
    run(sc, m, 100)
    until(sc, m, () => sc.actors.get(1)!.act !== null)
    run(sc, m, 300)
    expect(sc.actors.get(1)!.path.length).toBeGreaterThan(0)
  })
})

describe('the empty desk', () => {
  test('a session whose avatar is on another floor is away, with that floor, until it is back on its own', () => {
    const o: Outcome = { act: 'sofa', floor: 2, spot: placeGroups('sofa', 2)[0]![0]!, variant: 'phone' }
    const k = first()
    const { sc, m } = liveWith({ plan: bySlot((slot) => (slot === k ? { 1: o } : {})) }, sv(1, 0, { floor: 1, repo: 'a' }), sv(2, 0, { floor: 2, repo: 'b' }))
    sc.setView(1)
    expect(sc.away(m).size).toBe(0)
    until(sc, m, () => sc.actors.get(1)!.riding === 2)
    expect(sc.away(m).size).toBe(0) // on the lift of its own floor: still here
    until(sc, m, () => sc.actors.get(1)!.floor === 2)
    expect(sc.away(m).get(1)).toBe(2)
    sc.setView(2) // a lift ride plays only on the floor on screen
    until(sc, m, () => sc.actors.get(1)!.riding === 1) // the way back: still away until it comes out of the lift
    expect(sc.away(m).get(1)).toBe(2)
    until(sc, m, () => sc.actors.get(1)!.floor === 1)
    expect(sc.away(m).size).toBe(0)
  })
  test('on its own floor, at the sofa or the window, it is not away: only another floor counts', () => {
    const { sc, m } = liveWith({ plan: planOf({ 1: { act: 'sofa', floor: 0, spot: placeGroups('sofa', 0)[0]![0]!, variant: 'phone' } }) }, sv(1, 0))
    run(sc, m, 30_000)
    expect(sc.away(m).size).toBe(0)
  })
  test('a hall session in a meeting upstairs is away too, and a session with no seat never is', () => {
    const { sc, m } = world(sv(1, 0, { floor: 1, repo: 'x' }), sv(2, null, { floor: 1, repo: 'x' }))
    expect(sc.away(m).size).toBe(0)
  })
})

describe('the floor of an act', () => {
  const homeAt = (id: number, floor: number, repo: string, over: Partial<SessionView> = {}) => sv(id, 0, { floor, repo, ...over })
  const settleOn = (sc: Scene, m: Map<number, SessionView>) => run(sc, m, 7000)
  test('an act on another floor rides the lift there, and the session keeps its own floor', () => {
    const { sc, m } = liveWith({ plan: planOf({ 1: visit(2) }) }, homeAt(1, 1, 'a'), homeAt(2, 2, 'b'))
    sc.setView(1)
    const a = sc.actors.get(1)!
    run(sc, m, 100)
    expect(a.riding).toBe(2)
    expect(a.base).toBe(1)
    settleOn(sc, m)
    expect(a.floor).toBe(2)
    expect(a.riding).toBeNull()
    expect(m.get(1)!.floor).toBe(1)
  })
  test('the act ends: the avatar rides back to the floor of its session', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: visit(2) }) }, homeAt(1, 1, 'a'), homeAt(2, 2, 'b'))
    sc.setView(1)
    settleOn(sc, m)
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(2)
    m.set(1, homeAt(1, 1, 'a', { status: 'working' }))
    run(sc, m, 100)
    expect(a.act).toBeNull()
    expect(a.floor).toBe(1) // the visited floor is not on screen: it arrives at once
  })
  test('a subagent that starts while the avatar is away appears at the desk, not on the visited floor', () => {
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    const { sc, m } = worldWith({ plan: planOf({ 1: visit(2) }) }, homeAt(1, 1, 'a'), homeAt(2, 2, 'b'))
    sc.setView(1)
    settleOn(sc, m)
    expect(sc.actors.get(1)!.floor).toBe(2)
    m.set(1, homeAt(1, 1, 'a', { status: 'working', tool: 'Bash', agents: ag }))
    sc.sync(m.values())
    run(sc, m, 100)
    expect(sc.helpers.get('1:a')!.floor).toBe(1)
    expect(sc.actors.get(1)!.act).toBeNull()
  })
  describe('renumbers and dissolutions during a visit', () => {
    // floors 1 (a), 2 (b), 3 (c); the avatar of c, home on floor 3, visits floor 2
    const three = () => new Map<number, SessionView>([[1, homeAt(1, 3, 'c')], [2, homeAt(2, 2, 'b')], [3, homeAt(3, 1, 'a')]])
    const start = () => {
      const m = three()
      const sc = new Scene({ plan: planOf({ 1: visit(2) }) })
      sc.sync(m.values(), true)
      sc.setView(2)
      run(sc, m, 6000)
      expect(sc.actors.get(1)!.floor).toBe(2)
      return { sc, m }
    }
    test('the visited floor is renumbered: the avatar follows it, nobody walks', () => {
      const { sc, m } = start()
      const a = sc.actors.get(1)!
      const pos = { ...a.pos }
      m.delete(3) // floor 1 dissolves: b is 1, c is 2
      m.set(2, homeAt(2, 1, 'b'))
      m.set(1, homeAt(1, 2, 'c'))
      sc.sync(m.values())
      expect(a.floor).toBe(1)
      expect(a.act!.floor).toBe(1)
      expect(a.base).toBe(2)
      expect(a.riding).toBeNull()
      expect(a.pos).toEqual(pos)
    })
    test('the home floor is renumbered during the visit: it comes back to the new number', () => {
      const { sc, m } = start()
      m.delete(3)
      m.set(2, homeAt(2, 1, 'b'))
      m.set(1, homeAt(1, 2, 'c', { status: 'working' }))
      sc.sync(m.values())
      sc.setView(1, false)
      run(sc, m, 100)
      const a = sc.actors.get(1)!
      expect(a.act).toBeNull()
      expect(a.riding ?? a.floor).toBe(2)
    })
    test('the visited floor dissolves: the activity is dropped, the avatar is back at the lift of its own floor', () => {
      const { sc, m } = start()
      m.delete(2)
      sc.sync(m.values())
      const a = sc.actors.get(1)!
      expect(a.act).toBeNull()
      expect(a.floor).toBe(3)
      expect(a.riding).toBeNull()
      expect(a.place).toBe('desk')
    })
    test('its home floor dissolves (its repo is gone): it leaves as today', () => {
      const { sc, m } = start()
      m.delete(1)
      sc.sync(m.values())
      const a = sc.actors.get(1)!
      expect(a.leaving).toBe(true)
      expect(a.act).toBeNull()
      expect(a.target).toEqual(LIFT_POS)
    })
    test('an act in the hall does not care about the repo floors moving', () => {
      const m = three()
      const sc = new Scene({ plan: planOf({ 1: { act: 'bar', floor: 0, spot: placeGroups('bar', 0)[0]![0]! } }) })
      sc.sync(m.values(), true)
      sc.setView(0)
      run(sc, m, 6000)
      m.delete(3)
      m.set(2, homeAt(2, 1, 'b'))
      m.set(1, homeAt(1, 2, 'c'))
      sc.sync(m.values())
      const a = sc.actors.get(1)!
      expect(a.floor).toBe(0)
      expect(a.act!.floor).toBe(0)
    })
  })
})

describe('review fixes', () => {
  const agent = (id: string, tool?: string) => ({ id, type: 'Explore', desc: 'd', startedAt: 0, ...(tool ? { tool } : {}) })
  test('re-seating after a leave starts a fresh hysteresis', () => {
    const { sc, m } = world(working(1, 0, 'Read'))
    run(sc, m, 3000)
    expect(sc.actors.get(1)!.hyst.settled).toBe('read')
    sc.sync([])
    sc.sync(m.values())
    expect(sc.actors.get(1)!.hyst.settled).toBe('desk')
  })
  test('subagents of a leaving owner walk into the lift with it', () => {
    const { sc, m } = world(working(1, 0, 'Bash', { agents: [agent('a1')] }))
    sc.sync([])
    expect(sc.helpers.size).toBe(1)
    const h = sc.helpers.get('1:a1')!
    expect(h.leaving).toBe(true)
    run(sc, new Map(), 200)
    expect(sc.helpers.size).toBe(1)
    run(sc, new Map(), 15_000)
    expect(sc.helpers.size).toBe(0)
    expect(sc.actors.size).toBe(0)
  })
  test('a subagent tool counts only while the owner works on its own: an owner that waits for its subagents holds a meeting instead', () => {
    const { sc, m } = world(sv(1, 0, { status: 'idle', agents: [agent('a1', 'Read')] }))
    run(sc, m, 4000)
    expect(sc.helpers.get('1:a1')!.place).toBe('meeting')
    m.set(1, sv(1, 0, { status: 'waiting_perm', agents: [agent('a1', 'Read')] }))
    run(sc, m, 4000)
    expect(sc.helpers.get('1:a1')!.place).toBe('meeting')
    m.set(1, sv(1, 0, { status: 'working', tool: 'Bash', agents: [agent('a1', 'Read')] }))
    run(sc, m, 10_000)
    expect(sc.helpers.get('1:a1')!.place).toBe('read')
  })
  test('a permission wait resets the hold: the actor must hold the kind again', () => {
    const { sc, m } = world(working(1, 0, 'Read'))
    run(sc, m, 3000)
    m.set(1, sv(1, 0, { status: 'waiting_perm', tool: 'Read' }))
    run(sc, m, 200)
    expect(sc.actors.get(1)!.place).toBe('desk')
    m.set(1, working(1, 0, 'Read'))
    run(sc, m, 1000)
    expect(sc.actors.get(1)!.place).toBe('desk')
  })
  test('hysteresis runs on the monotonic clock, not the wall clock', () => {
    const { sc, m } = world(working(1, 0, 'Read'))
    // wall jumps 10 s per frame (a clock step), the monotonic clock moves 100 ms
    for (let i = 0; i < 10; i++) { sc.tick(m, 1e12 + i * 10_000, 5000 + i * 100); sc.step(100) }
    expect(sc.actors.get(1)!.place).toBe('desk')
    for (let i = 10; i < 30; i++) { sc.tick(m, 1e12 + i * 10_000, 5000 + i * 100); sc.step(100) }
    expect(sc.actors.get(1)!.place).toBe('read')
  })
})

describe('look keys', () => {
  test('an actor keeps the session id and the model family, and keeps them while it walks out', () => {
    const sc = new Scene()
    sc.sync([sv(1, 0, { sid: 'abc', model: 'claude-opus-4-1' })], true)
    const a = sc.actors.get(1)!
    expect([a.key, a.family]).toEqual(['abc', 'opus'])
    sc.sync([sv(1, 0, { sid: 'abc', model: 'claude-haiku-4-5' })])
    expect(a.family).toBe('haiku')
    sc.sync([])
    expect(a.leaving).toBe(true)
    expect([a.key, a.family]).toEqual(['abc', 'haiku'])
  })
  test('without a session id the key is the id', () => {
    const sc = new Scene()
    sc.sync([sv(9, 0, { sid: '' })], true)
    expect(sc.actors.get(9)!.key).toBe('9')
  })
  test('a subagent takes the model family of its session', () => {
    const sc = new Scene()
    const s = (model: string) => sv(1, 0, { model, agents: [{ id: 'g1', type: 'Explore', desc: '', startedAt: 0 }] })
    sc.sync([s('claude-sonnet-4-5')], true)
    expect(sc.helpers.get('1:g1')!.family).toBe('sonnet')
    sc.sync([s('claude-opus-4-1')])
    expect(sc.helpers.get('1:g1')!.family).toBe('opus')
  })
})

describe('pinned look key', () => {
  test('a session id arriving late re-keys once, then the key stays', () => {
    const sc = new Scene()
    sc.sync([sv(5, 0, { sid: '' })], true)
    const a = sc.actors.get(5)!
    expect(a.key).toBe('5')
    sc.sync([sv(5, 0, { sid: 'late-1' })])
    expect(a.key).toBe('late-1')
    sc.sync([sv(5, 0, { sid: 'other' })])
    expect(a.key).toBe('late-1')
    sc.sync([sv(5, 0, { sid: '' })])
    expect(a.key).toBe('late-1')
  })
  test('a session that starts with an id never falls back to the id', () => {
    const sc = new Scene()
    sc.sync([sv(6, 0, { sid: 'first' })], true)
    sc.sync([sv(6, 0, { sid: '' })])
    expect(sc.actors.get(6)!.key).toBe('first')
  })
})

describe('floors', () => {
  test('two sessions on different floors take the same spot index: the spots are per floor', () => {
    const sc = new Scene()
    const sessions = new Map([
      [1, sv(1, 0, { status: 'working', tool: 'Read', floor: 0 })],
      [2, sv(2, 0, { status: 'working', tool: 'Read', floor: 1 })],
    ])
    sc.sync(sessions.values(), true)
    for (let t = 0; t <= 3000; t += 100) sc.tick(sessions, t, t)
    const a = sc.actors.get(1)!, b = sc.actors.get(2)!
    expect(a.spot).not.toBeNull()
    expect(b.spot).toBe(a.spot)
  })
  test('a session that changes floor is placed at its new seat', () => {
    const sc = new Scene()
    sc.setView(2) // neither floor is on screen
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(1)
    expect(a.pos).toEqual(seatSpots(5).stand)
    expect(a.path.length).toBe(0)
  })
  test('its subagent follows it', () => {
    const sc = new Scene()
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    sc.sync([sv(1, 0, { floor: 0, agents: ag })], true)
    sc.tick(new Map([[1, sv(1, 0, { floor: 0, agents: ag })]]), 0, 0)
    sc.sync([sv(1, 5, { floor: 1, agents: ag })])
    for (let i = 0; i < 300; i++) sc.step(100)
    expect(sc.helpers.get('1:a')!.floor).toBe(1)
  })
  test('settle snaps the walkers of the shown floor and leaves the others walking', () => {
    const sc = new Scene()
    sc.sync([sv(1, 0, { floor: 0 })])
    expect(sc.actors.get(1)!.path.length).toBeGreaterThan(0)
    sc.setView(1)
    expect(sc.actors.get(1)!.path.length).toBeGreaterThan(0)
    sc.setView(0)
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(0).stand)
    expect(sc.actors.get(1)!.path.length).toBe(0)
  })
})

describe('the lift', () => {
  const run = (sc: Scene, n = 300) => { for (let i = 0; i < n; i++) sc.step(100) }
  test('on screen, a session that changes floor walks to the lift and is gone from its floor on arrival', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(0)
    expect(a.riding).toBe(1)
    expect(a.target).toEqual(LIFT_POS)
    expect(a.path.length).toBeGreaterThan(0)
    run(sc)
    expect(a.floor).toBe(1)
    expect(a.riding).toBeNull()
    expect(a.pos).toEqual(seatSpots(5).stand) // the new floor is off screen: it is simply there
    expect(a.path.length).toBe(0)
  })
  test('when the new floor is on screen it comes out of the lift and walks to its seat', () => {
    const sc = new Scene()
    sc.setView(1)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(1)
    expect(a.pos).toEqual(LIFT_IN)
    expect(a.path.length).toBeGreaterThan(0)
    run(sc)
    expect(a.pos).toEqual(seatSpots(5).stand)
  })
  test('a floor not on screen plays nothing: both floors off screen, the avatar is at its seat at once', () => {
    const sc = new Scene()
    sc.setView(2)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(1)
    expect(a.pos).toEqual(seatSpots(5).stand)
    expect(a.path.length).toBe(0)
  })
  test('a session that arrives on a floor not on screen is at its seat at once, no walk from the lift', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([sv(1, 0, { floor: 1 })])
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(0).stand)
    expect(sc.actors.get(1)!.path.length).toBe(0)
  })
  test('the subagents ride with their session', () => {
    const sc = new Scene()
    sc.setView(0)
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    sc.sync([sv(1, 0, { floor: 0, agents: ag })], true)
    sc.tick(new Map([[1, sv(1, 0, { floor: 0, agents: ag })]]), 0, 0)
    sc.sync([sv(1, 5, { floor: 1, agents: ag })])
    const h = sc.helpers.get('1:a')!
    expect(h.riding).toBe(1)
    expect(h.target).toEqual(LIFT_POS)
    run(sc)
    expect(h.floor).toBe(1)
  })
  test('while it rides the avatar takes no tool spot', () => {
    const sc = new Scene()
    sc.setView(0)
    const s0 = sv(1, 0, { floor: 0 })
    sc.sync([s0], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    sc.tick(new Map([[1, sv(1, 5, { floor: 1, status: 'working', tool: 'Read' })]]), 5000, 5000)
    expect(sc.actors.get(1)!.place).toBe('desk')
  })
  test('the viewer changing floor while it rides lets it arrive where it is going', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    sc.setView(1)
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(1)
    expect(a.riding).toBeNull()
    expect(a.pos).toEqual(seatSpots(5).stand)
  })
  test('a session that leaves while it rides walks to the lift', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    sc.sync([])
    const a = sc.actors.get(1)!
    expect(a.leaving).toBe(true)
    expect(a.riding).toBeNull()
    expect(a.target).toEqual(LIFT_POS)
    expect(a.path.length).toBeGreaterThan(0)
  })
  test('a quick 0 to 1 to 0 before arrival stops the ride and walks back to the seat', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 0, { floor: 1 })])
    sc.sync([sv(1, 0, { floor: 0 })])
    const a = sc.actors.get(1)!
    expect(a.riding).toBeNull()
    run(sc)
    expect(a.floor).toBe(0)
    expect(a.riding).toBeNull()
    expect(a.pos).toEqual(seatSpots(0).stand)
  })
  test('a riding subagent of a departing session stops riding', () => {
    const sc = new Scene()
    sc.setView(0)
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    sc.sync([sv(1, 0, { floor: 0, agents: ag })], true)
    sc.tick(new Map([[1, sv(1, 0, { floor: 0, agents: ag })]]), 0, 0)
    sc.sync([sv(1, 5, { floor: 1, agents: ag })])
    sc.sync([])
    const h = sc.helpers.get('1:a')!
    expect(h.riding).toBeNull()
    run(sc)
    expect(sc.helpers.size).toBe(0)
  })
  test('a seat remap while riding does not redirect the rider', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })])
    sc.sync([sv(1, 6, { floor: 1 })])
    const a = sc.actors.get(1)!
    expect(a.riding).toBe(1)
    expect(a.target).toEqual(LIFT_POS)
    run(sc)
    expect(a.floor).toBe(1)
    expect(a.pos).toEqual(seatSpots(6).stand)
  })
  test('an instant sync places a floor change directly, no ride', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([sv(1, 0, { floor: 0 })], true)
    sc.sync([sv(1, 5, { floor: 1 })], true)
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(1)
    expect(a.riding).toBeNull()
    expect(a.pos).toEqual(seatSpots(5).stand)
    expect(a.path.length).toBe(0)
  })
})

describe('meetings', () => {
  const agents = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, type: 'Explore', desc: '', startedAt: i }))
  const mk = (id: number, seat: number, over: object = {}) => sv(id, seat, { status: 'working', tool: 'Agent', agents: agents(2), ...over })
  const settleAll = (sc: Scene, m: Map<number, SessionView>, from = 0) => { for (let i = 0; i < 200; i++) { sc.tick(m, from + i * 100, from + i * 100); sc.step(100) } }
  test('a session waiting on its subagents sits at the head of a table, its subagents around it', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0)]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    const a = sc.actors.get(1)!
    expect(a.place).toBe('meeting')
    expect(a.spot).toBe(meetingSpot(0, 0))
    expect(sc.helpers.get('1:a0')!.spot).toBe(meetingSpot(0, 1))
    expect(sc.helpers.get('1:a1')!.spot).toBe(meetingSpot(0, 2))
  })
  test('after an instant sync the first tick seats a running meeting directly, nobody walks', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0)]])
    sc.sync(m.values(), true)
    sc.tick(m, 0, 0)
    for (const w of [sc.actors.get(1)!, sc.helpers.get('1:a0')!, sc.helpers.get('1:a1')!]) {
      expect(w.place).toBe('meeting')
      expect(w.path.length).toBe(0)
      expect(w.pos).toEqual(w.target)
    }
    sc.tick(m, 100, 100)
    sc.sync(m.values())
    sc.tick(m, 200, 200)
    expect(sc.actors.get(1)!.path.length).toBe(0)
  })
  test('when the meeting ends everyone walks back to their desk', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0)]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    m.set(1, mk(1, 0, { tool: 'Bash' }))
    settleAll(sc, m, 100_000)
    expect(sc.actors.get(1)!.place).toBe('desk')
    expect(sc.actors.get(1)!.pos).toEqual(seatSpots(0).stand)
    expect(sc.helpers.get('1:a0')!.place).toBe('desk')
    expect(sc.helpers.get('1:a0')!.pos).toEqual(seatSpots(0).agents[0]!)
  })
  test('a subagent that starts during the meeting walks straight to the table', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { agents: agents(1) })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    m.set(1, mk(1, 0, { agents: agents(2) }))
    sc.sync(m.values())
    settleAll(sc, m, 100_000)
    expect(sc.helpers.get('1:a1')!.spot).toBe(meetingSpot(0, 2))
  })
  test('two meetings in the hall take its two rooms, a third waits at its desk with its subagents beside it', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { arrivedAt: 1 })], [2, mk(2, 4, { arrivedAt: 2 })], [3, mk(3, 8, { arrivedAt: 3 })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    expect(sc.actors.get(1)!.spot).toBe(meetingSpot(0, 0))
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(1, 0))
    expect(sc.actors.get(3)!.spot).toBeNull()
    expect(sc.actors.get(3)!.place).toBe('desk')
    expect(sc.actors.get(3)!.pos).toEqual(seatSpots(8).stand)
    expect(sc.helpers.get('3:a0')!.place).toBe('desk')
    expect(sc.helpers.get('3:a0')!.pos).toEqual(seatSpots(8).agents[0]!)
  })
  test('a repo floor has two rooms: the first meeting takes the first, the second meeting the second', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = new Map([[1, mk(1, 0, { floor: 1, arrivedAt: 1 })], [2, mk(2, 4, { floor: 1, arrivedAt: 2 })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    expect(sc.actors.get(1)!.spot).toBe(meetingSpot(0, 0))
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(1, 0))
    expect([...sc.roomsInUse(1)]).toEqual([0, 1])
    expect([...sc.roomsInUse(0)]).toEqual([])
  })
  test('a repo floor with one meeting draws one room only', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = new Map([[1, mk(1, 0, { floor: 1, arrivedAt: 1 })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    expect([...sc.roomsInUse(1)]).toEqual([0])
  })
  test('helpers are capped by the desk homes (3), so a lone meeting always seats everybody', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { agents: agents(7) })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    const spots = [...sc.helpers.values()].map((h) => h.spot)
    expect(spots.length).toBe(3)
    expect(new Set(spots).size).toBe(3)
    expect(spots.includes(null)).toBe(false)
  })
  test('a meeting wins over a tool spot', () => {
    const sc = new Scene()
    const read = new Map([[1, sv(1, 0, { status: 'working', tool: 'Read' })]])
    sc.sync(read.values(), true)
    settleAll(sc, read)
    expect(sc.actors.get(1)!.place).toBe('read')
    const m = new Map([[1, mk(1, 0)]])
    settleAll(sc, m, 100_000)
    expect(sc.actors.get(1)!.place).toBe('meeting')
  })
  test('a permission asked during the meeting keeps the session at the table', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0)]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    m.set(1, mk(1, 0, { status: 'waiting_perm' }))
    settleAll(sc, m, 100_000)
    expect(sc.actors.get(1)!.place).toBe('meeting')
  })
  test('the table is free again once its meeting is over', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { arrivedAt: 1 })]])
    sc.sync(m.values(), true)
    settleAll(sc, m)
    m.set(1, mk(1, 0, { tool: undefined, status: 'idle', arrivedAt: 1 }))
    settleAll(sc, m, 100_000)
    m.set(1, mk(1, 0, { arrivedAt: 1 }))
    settleAll(sc, m, 200_000)
    expect(sc.actors.get(1)!.spot).toBe(meetingSpot(0, 0))
  })
})

describe('floor renumbering', () => {
  const at = (floor: number, over: Partial<SessionView> = {}) => sv(1, 5, { floor, repo: 'mono', ...over })
  test('2 -> 1 of the same repo on the viewed floor: silent, no ride, seated where it was', () => {
    const sc = new Scene()
    sc.setView(2)
    sc.sync([at(2)], true)
    sc.sync([at(1)])
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(1)
    expect(a.riding).toBeNull()
    expect(a.path).toEqual([])
    expect(a.pos).toEqual(seatSpots(5).stand)
  })
  test('a real move 0 -> 1 still rides', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([at(0)], true)
    sc.sync([at(1)])
    expect(sc.actors.get(1)!.riding).toBe(1)
  })
  test('a repo change between two repo floors rides', () => {
    const sc = new Scene()
    sc.setView(2)
    sc.sync([at(2)], true)
    sc.sync([at(1, { repo: 'infra' })])
    expect(sc.actors.get(1)!.riding).toBe(1)
  })
  test('a spot taken keeps its place under the new floor key and the old key is free', () => {
    const sc = new Scene()
    sc.setView(2)
    const s = (floor: number) => new Map([[1, sv(1, 5, { floor, repo: 'mono', status: 'working', tool: 'Read' })]])
    let m = s(2)
    sc.sync(m.values(), true)
    sc.tick(m, 0, 0)
    sc.tick(m, 5000, 5000)
    const spot = sc.actors.get(1)!.spot
    expect(spot).not.toBeNull()
    m = s(1)
    sc.sync(m.values())
    sc.tick(m, 5100, 5100)
    expect(sc.actors.get(1)!.spot).toBe(spot)
    // another walker of the old floor 2 (renumbered from 3) can take the same kind of spot without a collision
    const m2 = new Map([[1, m.get(1)!], [2, sv(2, 9, { floor: 2, repo: 'infra', status: 'working', tool: 'Read' })]])
    sc.sync(m2.values(), true)
    sc.tick(m2, 5200, 5200)
    sc.tick(m2, 10_200, 10_200)
    expect(sc.actors.get(2)!.spot).not.toBeNull()
    expect(sc.actors.get(2)!.spot).not.toBe(sc.actors.get(1)!.spot)
  })
  test('a rider heading to a renumbered floor retargets without turning around', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([at(0)], true)
    sc.sync([at(2)])
    expect(sc.actors.get(1)!.riding).toBe(2)
    sc.sync([at(1)])
    const a = sc.actors.get(1)!
    expect(a.riding).toBe(1)
    expect(a.target).toEqual(LIFT_POS)
  })
  test('a subagent follows its owner silently', () => {
    const ag = [{ id: 'a', type: 'Explore', desc: '', startedAt: 0 }]
    const sc = new Scene()
    sc.setView(2)
    sc.sync([at(2, { agents: ag })], true)
    sc.tick(new Map([[1, at(2, { agents: ag })]]), 0, 0)
    sc.sync([at(1, { agents: ag })])
    const h = sc.helpers.get('1:a')!
    expect(h.floor).toBe(1)
    expect(h.riding).toBeNull()
  })
  test('a renumbering walker and one leaving the dissolved floor share a spot index: no key stuck, none freed by the other', () => {
    const sc = new Scene()
    sc.setView(1)
    const w = (id: number, seat: number, floor: number, repo: string) => sv(id, seat, { floor, repo, status: 'working', tool: 'Read' })
    let m = new Map([[1, w(1, 0, 1, 'a')], [2, w(2, 4, 2, 'b')]])
    sc.sync(m.values(), true)
    sc.tick(m, 0, 0)
    sc.tick(m, 5000, 5000)
    const s1 = sc.actors.get(1)!.spot
    const s2 = sc.actors.get(2)!.spot
    expect(s1).toBe(s2) // same index, floors 1 and 2
    m = new Map([[1, w(1, 0, 0, 'a')], [2, w(2, 4, 1, 'b')]]) // a dissolves, b moves down
    sc.sync(m.values())
    sc.tick(m, 5100, 5100)
    const keys = (sc as unknown as { taken: Map<string, unknown> }).taken
    expect(keys.get(`1:${s2}`)).toBe(sc.actors.get(2)!)
    expect(keys.has(`2:${s2}`)).toBe(false)
    for (let i = 0; i < 100; i++) sc.step(100)
    sc.tick(m, 20_000, 20_000)
    for (const [k, o] of keys) expect([...sc.actors.values()].some((a) => a === o && k === `${a.floor}:${a.spot}`)).toBe(true)
  })
  test('a rider 0 -> 2 arrives on floor 1 at its seat when floor 2 becomes 1', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([at(0)], true)
    sc.sync([at(2)])
    sc.sync([at(1)])
    for (let i = 0; i < 100; i++) sc.step(100)
    const a = sc.actors.get(1)!
    expect(a.floor).toBe(1)
    expect(a.riding).toBeNull()
  })
  test('a renumbered view with settle off leaves its walkers walking', () => {
    const sc = new Scene()
    sc.setView(0)
    sc.sync([at(0)], true)
    sc.sync([at(0, { seat: 9 })])
    const a = sc.actors.get(1)!
    const before = { ...a.pos }
    expect(a.path.length).toBeGreaterThan(0)
    sc.setView(0, false)
    expect(a.pos).toEqual(before)
    expect(a.path.length).toBeGreaterThan(0)
    sc.setView(0)
    expect(a.path.length).toBe(0)
  })
  test('the meeting continues across a renumber', () => {
    const mk = (floor: number) => sv(1, 0, { floor, repo: 'mono', status: 'working', tool: 'Agent', arrivedAt: 1, agents: [{ id: 'a0', type: 'Explore', desc: '', startedAt: 0 }, { id: 'a1', type: 'Explore', desc: '', startedAt: 1 }] })
    const sc = new Scene()
    sc.setView(2)
    let m = new Map([[1, mk(2)]])
    sc.sync(m.values(), true)
    for (let i = 0; i < 50; i++) { sc.tick(m, i * 100, i * 100); sc.step(100) }
    const slot = (sc as unknown as { meets: Map<number, { floor: number }> }).meets
    expect(slot.get(1)?.floor).toBe(2)
    m = new Map([[1, mk(1)]])
    sc.sync(m.values())
    for (let i = 50; i < 100; i++) { sc.tick(m, i * 100, i * 100); sc.step(100) }
    expect(slot.get(1)?.floor).toBe(1)
    const a = sc.actors.get(1)!
    expect(a.riding).toBeNull()
    expect(a.place).toBe('meeting')
  })
})

describe('meetings, lifecycle', () => {
  const agents = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, type: 'Explore', desc: '', startedAt: i }))
  const mk = (id: number, seat: number, over: object = {}) => sv(id, seat, { status: 'working', tool: 'Agent', agents: agents(2), ...over })
  const run = (sc: Scene, m: Map<number, SessionView>, from: number, ticks: number) => { for (let i = 0; i < ticks; i++) { sc.tick(m, from + i * 100, from + i * 100); sc.step(100) } }
  test('a session gone stale mid-meeting frees its room: the next meeting takes it', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { arrivedAt: 1 })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    m.set(1, mk(1, 0, { arrivedAt: 1, status: 'stale' }))
    run(sc, m, 10_000, 100)
    m.set(2, mk(2, 4, { arrivedAt: 2 }))
    sc.sync(m.values(), true)
    run(sc, m, 20_000, 100)
    expect(['desk', 'sofa']).toContain(sc.actors.get(1)!.place)
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(0, 0))
  })
  test('on a repo floor the next meeting takes the first room once a stale avatar freed it', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = new Map([[1, mk(1, 0, { floor: 1, arrivedAt: 1 })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    m.set(1, mk(1, 0, { floor: 1, arrivedAt: 1, status: 'stale' }))
    run(sc, m, 10_000, 100)
    m.set(2, mk(2, 4, { floor: 1, arrivedAt: 2 }))
    sc.sync(m.values(), true)
    run(sc, m, 20_000, 100)
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(0, 0))
    expect(sc.actors.get(2)!.place).toBe('meeting')
  })
  test('a walker leaving a meeting with no free spot of its next kind walks to its desk', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0)]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    const priv = sc as unknown as { taken: Map<string, unknown>; go: (w: unknown, want: string) => void }
    SPOTS.forEach((s, i) => { if (s.kind === 'read') priv.taken.set(`0:${i}`, {}) })
    priv.go(sc.actors.get(1)!, 'read')
    expect(sc.actors.get(1)!.place).toBe('desk')
    expect(sc.actors.get(1)!.spot).toBeNull()
  })
  test('a parallel tool that interrupts the meeting for 1 s does not end it, 3 s does', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0)]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    m.set(1, mk(1, 0, { tool: 'Read' }))
    run(sc, m, 10_000, 10)
    expect(sc.actors.get(1)!.place).toBe('meeting')
    m.set(1, mk(1, 0))
    run(sc, m, 11_000, 10)
    expect(sc.actors.get(1)!.place).toBe('meeting')
    expect(sc.actors.get(1)!.spot).toBe(meetingSpot(0, 0))
    m.set(1, mk(1, 0, { tool: 'Read' }))
    run(sc, m, 12_000, 30)
    expect(sc.actors.get(1)!.place).not.toBe('meeting')
  })
  test('a waiting meeting takes a room when one frees on its floor', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { arrivedAt: 1 })], [2, mk(2, 4, { arrivedAt: 2 })], [3, mk(3, 8, { arrivedAt: 3 })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    expect(sc.actors.get(3)!.spot).toBeNull()
    expect(sc.actors.get(3)!.place).toBe('desk')
    m.set(1, mk(1, 0, { arrivedAt: 1, tool: 'Bash' }))
    run(sc, m, 10_000, 100)
    expect(sc.actors.get(3)!.spot).toBe(meetingSpot(0, 0))
  })
  test('a floor change mid-meeting frees the table and the avatar rides', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { arrivedAt: 1 })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    m.set(1, mk(1, 0, { arrivedAt: 1, floor: 1 }))
    sc.sync(m.values())
    sc.tick(m, 10_000, 10_000)
    expect(sc.actors.get(1)!.riding).toBe(1)
    expect(sc.actors.get(1)!.place).toBe('desk')
    m.set(2, mk(2, 4, { arrivedAt: 2 }))
    sc.sync(m.values(), true)
    run(sc, m, 10_100, 100)
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(0, 0))
  })
  test('a subagent ending mid-meeting leaves, the others stay seated', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { agents: agents(3) })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    m.set(1, mk(1, 0, { agents: [agents(3)[0]!, agents(3)[2]!] }))
    sc.sync(m.values())
    run(sc, m, 10_000, 100)
    expect(sc.helpers.has('1:a1')).toBe(false)
    expect(sc.helpers.get('1:a0')!.spot).toBe(meetingSpot(0, 1))
    expect(sc.helpers.get('1:a2')!.spot).toBe(meetingSpot(0, 2))
    expect(sc.actors.get(1)!.spot).toBe(meetingSpot(0, 0))
  })
  test('the owner leaving mid-meeting: everybody walks off and the table is free', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { arrivedAt: 1 })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    m.delete(1)
    sc.sync(m.values())
    run(sc, m, 10_000, 200)
    expect(sc.actors.size).toBe(0)
    expect(sc.helpers.size).toBe(0)
    m.set(2, mk(2, 4, { arrivedAt: 2 }))
    sc.sync(m.values(), true)
    run(sc, m, 30_000, 100)
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(0, 0))
  })
})

describe('meetings, the hall', () => {
  const agents = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, type: 'Explore', desc: '', startedAt: i }))
  const mk = (id: number, seat: number, over: object = {}) => sv(id, seat, { status: 'working', tool: 'Agent', floor: 1, repo: 'mono', agents: agents(2), ...over })
  const run = (sc: Scene, m: Map<number, SessionView>, from: number, ticks: number) => { for (let i = 0; i < ticks; i++) { sc.tick(m, from + i * 100, from + i * 100); sc.step(100) } }
  const three = () => new Map([[1, mk(1, 0, { arrivedAt: 1 })], [2, mk(2, 4, { arrivedAt: 2 })], [3, mk(3, 8, { arrivedAt: 3 })]])
  describe('doors', () => {
    const m1 = () => new Map([[1, mk(1, 0, { arrivedAt: 1 })]])
    test('open while the group walks in, shut once everybody sits, open again when the meeting ends', () => {
      const sc = new Scene()
      sc.setView(1)
      const m = m1()
      expect([...sc.closedDoors(1)]).toEqual([])
      sc.sync(m.values(), false)
      sc.tick(m, 0, 0)
      expect([...sc.closedDoors(1)]).toEqual([]) // somebody is still walking in
      run(sc, m, 100, 200)
      expect([...sc.closedDoors(1)]).toEqual([0])
      expect([...sc.closedDoors(0)]).toEqual([])
      m.set(1, mk(1, 0, { arrivedAt: 1, tool: 'Bash' }))
      run(sc, m, 30_000, 100)
      expect([...sc.closedDoors(1)]).toEqual([])
    })
    test('a loaded meeting shows its door shut at once', () => {
      const sc = new Scene()
      sc.setView(1)
      const m = m1()
      sc.sync(m.values(), true)
      run(sc, m, 0, 3)
      expect([...sc.closedDoors(1)]).toEqual([0])
    })
  })
  test('both rooms of the floor taken: the group rides to a free hall room, with its subagents, and sits there', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = three()
    sc.sync(m.values(), true)
    run(sc, m, 0, 200)
    const a = sc.actors.get(3)!
    expect(a.floor).toBe(0)
    expect(a.riding).toBeNull()
    expect(a.place).toBe('meeting')
    expect(a.spot).toBe(meetingSpot(0, 0))
    expect(sc.helpers.get('3:a0')!.floor).toBe(0)
    expect(sc.helpers.get('3:a0')!.spot).toBe(meetingSpot(0, 1))
    expect(sc.helpers.get('3:a1')!.spot).toBe(meetingSpot(0, 2))
    expect([...sc.roomsInUse(0)]).toEqual([0])
  })
  test('on screen the group walks to the lift first and is gone from its floor once it arrived', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = three()
    sc.sync(m.values(), true)
    sc.tick(m, 0, 0)
    const a = sc.actors.get(3)!
    expect(a.riding).toBe(0)
    expect(a.target).toEqual(LIFT_POS)
    expect(a.floor).toBe(1)
    run(sc, m, 100, 100)
    expect(a.floor).toBe(0)
  })
  test('the meeting over, the group rides back and everybody is at the desk of the session again', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = three()
    sc.sync(m.values(), true)
    run(sc, m, 0, 200)
    m.set(3, mk(3, 8, { arrivedAt: 3, tool: 'Bash' }))
    run(sc, m, 20_000, 300)
    const a = sc.actors.get(3)!
    expect(a.floor).toBe(1)
    expect(a.riding).toBeNull()
    expect(a.place).toBe('desk')
    expect(a.pos).toEqual(seatSpots(8).stand)
    const h = sc.helpers.get('3:a0')!
    expect(h.floor).toBe(1)
    expect(h.pos).toEqual(seatSpots(8).agents[0]!)
    expect([...sc.roomsInUse(0)]).toEqual([])
  })
  test('a running meeting keeps its hall room when a room of its own floor frees', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = three()
    sc.sync(m.values(), true)
    run(sc, m, 0, 200)
    m.set(1, mk(1, 0, { arrivedAt: 1, tool: 'Bash' }))
    run(sc, m, 20_000, 200)
    expect(sc.actors.get(3)!.floor).toBe(0)
    expect(sc.actors.get(3)!.spot).toBe(meetingSpot(0, 0))
  })
  test('everything taken: the session waits at its desk with its subagents, and the longest waiting takes the first room that frees, in the hall or on its floor', () => {
    const sc = new Scene()
    sc.setView(1)
    // floor 1 has two meetings, the hall has two (floor 2 sessions), floor 1 has two more waiting: 7 arrives before 6
    const m = new Map<number, SessionView>([
      [1, mk(1, 0, { arrivedAt: 1 })], [2, mk(2, 4, { arrivedAt: 2 })],
      [3, mk(3, 0, { floor: 0, repo: '', arrivedAt: 3 })], [4, mk(4, 4, { floor: 0, repo: '', arrivedAt: 4 })],
      [7, mk(7, 8, { arrivedAt: 5 })], [6, mk(6, 9, { arrivedAt: 6 })],
    ])
    sc.sync(m.values(), true)
    run(sc, m, 0, 200)
    expect(sc.actors.get(7)!.place).toBe('desk')
    expect(sc.actors.get(6)!.place).toBe('desk')
    expect(sc.helpers.get('7:a0')!.place).toBe('desk')
    m.set(4, mk(4, 4, { floor: 0, repo: '', arrivedAt: 4, tool: 'Bash' })) // a hall room frees
    run(sc, m, 20_000, 200)
    expect(sc.actors.get(7)!.place).toBe('meeting')
    expect(sc.actors.get(7)!.floor).toBe(0)
    expect(sc.actors.get(6)!.place).toBe('desk')
  })
  test('a session with its own tool running and subagents beside it holds no meeting', () => {
    const sc = new Scene()
    const m = new Map([[1, sv(1, 0, { status: 'working', tool: 'Read', agents: agents(2) })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    expect(sc.actors.get(1)!.place).not.toBe('meeting')
    expect([...sc.roomsInUse(0)]).toEqual([])
  })
  test('a hall meeting is cut short when the session changes floor', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = three()
    sc.sync(m.values(), true)
    run(sc, m, 0, 200)
    m.set(3, mk(3, 0, { arrivedAt: 3, floor: 2, repo: 'other' }))
    sc.sync(m.values())
    run(sc, m, 20_000, 300)
    expect(sc.actors.get(3)!.floor).toBe(2)
    expect([...sc.roomsInUse(0)]).toEqual([])
  })
})

describe('meetings, renumbers, stale sessions and ordering', () => {
  const agents = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, type: 'Explore', desc: '', startedAt: i }))
  const mk = (id: number, seat: number, over: object = {}) => sv(id, seat, { status: 'working', tool: 'Agent', floor: 1, repo: 'mono', agents: agents(2), ...over })
  const run = (sc: Scene, m: Map<number, SessionView>, from: number, ticks: number) => { for (let i = 0; i < ticks; i++) { sc.tick(m, from + i * 100, from + i * 100); sc.step(100) } }
  const slots = (sc: Scene) => (sc as unknown as { meets: Map<number, { table: number; floor: number; home: number }> }).meets
  const three = (floor: number, over: object = {}) => new Map([[1, mk(1, 0, { floor, arrivedAt: 1, ...over })], [2, mk(2, 4, { floor, arrivedAt: 2, ...over })], [3, mk(3, 8, { floor, arrivedAt: 3, ...over })]])
  test('a floor renumbered during a hall trip does not end the meeting, the group returns to the new floor', () => {
    const sc = new Scene()
    sc.setView(0)
    let m = three(2)
    sc.sync(m.values(), true)
    run(sc, m, 0, 200)
    expect(sc.actors.get(3)!.floor).toBe(0)
    m = three(1)
    sc.sync(m.values())
    run(sc, m, 1_000, 100)
    expect(sc.actors.get(3)!.place).toBe('meeting')
    expect(sc.actors.get(3)!.floor).toBe(0)
    expect(sc.actors.get(3)!.spot).toBe(meetingSpot(0, 0)) // the same room, not another one
    expect(slots(sc).get(3)).toEqual({ table: 0, floor: 0, home: 1 })
    m.set(3, mk(3, 8, { floor: 1, arrivedAt: 3, tool: 'Bash' }))
    run(sc, m, 20_000, 300)
    expect(sc.actors.get(3)!.floor).toBe(1)
    expect(sc.actors.get(3)!.place).toBe('desk')
    expect([...sc.roomsInUse(0)]).toEqual([])
  })
  test('a group riding to the hall while its floor is renumbered still holds its meeting there', () => {
    const sc = new Scene()
    sc.setView(2)
    let m = three(2)
    sc.sync(m.values(), true)
    sc.tick(m, 0, 0)
    expect(sc.actors.get(3)!.riding).toBe(0)
    m = three(1)
    sc.sync(m.values())
    run(sc, m, 100, 1)
    expect(sc.actors.get(3)!.riding).toBe(0)
    expect(slots(sc).get(3)).toEqual({ table: 0, floor: 0, home: 1 })
    run(sc, m, 200, 300)
    const a = sc.actors.get(3)!
    expect(a.floor).toBe(0)
    expect(a.riding).toBeNull()
    expect(a.place).toBe('meeting')
    expect(a.spot).toBe(meetingSpot(0, 0))
  })
  test('a session that loses its seat ends its meeting and frees its room', () => {
    const sc = new Scene()
    sc.setView(1)
    let m = three(1)
    sc.sync(m.values(), true)
    run(sc, m, 0, 200)
    m = new Map([[1, m.get(1)!], [2, m.get(2)!], [3, { ...m.get(3)!, seat: null }]])
    sc.sync(m.values())
    run(sc, m, 1_000, 10)
    expect([...sc.roomsInUse(0)]).toEqual([])
    expect((sc as unknown as { meets: Map<number, unknown> }).meets.has(3)).toBe(false)
  })
  test('a stale session leaves its meeting room at once and naps', () => {
    const sc = new Scene()
    const m = new Map([[1, mk(1, 0, { floor: 0, arrivedAt: 1 })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    expect(sc.actors.get(1)!.spot).toBe(meetingSpot(0, 0))
    m.set(1, mk(1, 0, { floor: 0, arrivedAt: 1, status: 'stale' }))
    run(sc, m, 10_000, 100)
    expect(['desk', 'sofa']).toContain(sc.actors.get(1)!.place)
    expect(sc.helpers.get('1:a0')!.place).toBe('desk')
    expect([...sc.roomsInUse(0)]).toEqual([])
    m.set(2, mk(2, 4, { floor: 0, arrivedAt: 2 }))
    sc.sync(m.values(), true)
    run(sc, m, 20_000, 100)
    expect(sc.actors.get(2)!.spot).toBe(meetingSpot(0, 0))
  })
  test('the same sessions in another map order get the same rooms', () => {
    const rooms = (order: number[]) => {
      const sc = new Scene()
      const all = new Map([[1, mk(1, 0, { floor: 0, arrivedAt: 1 })], [2, mk(2, 4, { floor: 0, arrivedAt: 2 })], [3, mk(3, 8, { floor: 0, arrivedAt: 3 })]])
      const m = new Map(order.map((id) => [id, all.get(id)!] as const))
      sc.sync(m.values(), true)
      run(sc, m, 0, 100)
      return [1, 2, 3].map((id) => sc.actors.get(id)!.spot)
    }
    expect(rooms([3, 2, 1])).toEqual(rooms([1, 2, 3]))
    expect(rooms([2, 3, 1])).toEqual([meetingSpot(0, 0), meetingSpot(1, 0), null])
  })
  test('the longest waiting takes the room, whatever the ids: arrival decides, then the id breaks a tie', () => {
    const first = (a: number, b: number) => {
      const sc = new Scene()
      const m = new Map([
        [1, mk(1, 0, { floor: 0, arrivedAt: 1 })], [2, mk(2, 4, { floor: 0, arrivedAt: 2 })],
        [9, mk(9, 8, { floor: 0, arrivedAt: a })], [5, mk(5, 9, { floor: 0, arrivedAt: b })],
      ])
      sc.sync(m.values(), true)
      run(sc, m, 0, 100)
      m.set(1, mk(1, 0, { floor: 0, arrivedAt: 1, tool: 'Bash' }))
      run(sc, m, 10_000, 100)
      return [sc.actors.get(9)!.place, sc.actors.get(5)!.place]
    }
    expect(first(3, 4)).toEqual(['meeting', 'desk']) // id 9 arrived first although its id is higher
    expect(first(4, 3)).toEqual(['desk', 'meeting'])
    expect(first(3, 3)).toEqual(['desk', 'meeting']) // a tie: the lower id
  })
  test('roomsInUse follows the meetings: two rooms, then one once a meeting ended, and a hall with both', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = new Map([[1, mk(1, 0, { arrivedAt: 1 })], [2, mk(2, 4, { arrivedAt: 2 })]])
    sc.sync(m.values(), true)
    run(sc, m, 0, 100)
    expect([...sc.roomsInUse(1)]).toEqual([0, 1])
    m.set(2, mk(2, 4, { arrivedAt: 2, tool: 'Bash' }))
    run(sc, m, 10_000, 100)
    expect([...sc.roomsInUse(1)]).toEqual([0])
    const hall = new Scene()
    const h = new Map([[1, mk(1, 0, { floor: 0, arrivedAt: 1 })], [2, mk(2, 4, { floor: 0, arrivedAt: 2 })]])
    hall.sync(h.values(), true)
    run(hall, h, 0, 100)
    expect([...hall.roomsInUse(0)].sort()).toEqual([0, 1])
  })
})

describe('identity by id', () => {
  test('the fixture identifies a session by id only', () => {
    const s = sv(7, 0)
    expect(s.id).toBe(7)
    expect('pid' in s).toBe(false)
    expect(s.agent).toBe('claude-code')
  })
  test('an id above the id range is a normal actor and a normal helper owner', () => {
    const sc = new Scene()
    const s = sv(4194305, 0, { agent: 'codex', agents: [{ id: 'g1', type: 'subagent', desc: '', startedAt: 0 }] })
    sc.sync([s], true)
    expect(sc.actors.get(4194305)!.id).toBe(4194305)
    expect(sc.helpers.get('4194305:g1')!.id).toBe(4194305)
  })
})

describe('nap seats follow the avatar, and sitters hold their seat', () => {
  const free = () => true
  const sofaId = [1, 2, 3, 4, 5, 6, 7, 8].find((i) => napOf(i, 0, free) !== null)!
  const takenOf = (sc: Scene) => (sc as unknown as { taken: Map<string, unknown> }).taken
  const heldBy = (sc: Scene, a: Actor): string[] => [...takenOf(sc)].filter(([, w]) => w === a).map(([k]) => k)
  const napper = (floor: number, repo: string, over: Partial<SessionView> = {}) => sv(sofaId, 5, { floor, repo, status: 'stale', ...over })
  test('an instant sync that drops a napper frees both seats', () => {
    const { sc, m } = world(sv(sofaId, 0, { status: 'stale' }))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    expect(a.nap).toBe('sofa')
    sc.sync([], true)
    expect(sc.actors.has(sofaId)).toBe(false)
    expect(heldBy(sc, a)).toEqual([])
  })
  test('a renumber of the floor of a sofa napper moves both seats', () => {
    const sc = new Scene()
    sc.setView(2)
    const m = new Map([[sofaId, napper(2, 'mono')]])
    sc.sync(m.values(), true)
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    expect(a.nap).toBe('sofa')
    const spots = [...a.napSpots]
    m.set(sofaId, napper(1, 'mono'))
    sc.sync(m.values())
    expect(a.floor).toBe(1)
    expect(heldBy(sc, a).sort()).toEqual(spots.map((sp) => `1:${sp}`).sort())
  })
  test('a floor change ends the nap: the seats are free and the nap is decided again', () => {
    const sc = new Scene()
    sc.setView(1)
    const m = new Map([[sofaId, napper(1, 'a')]])
    sc.sync(m.values(), true)
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    expect(a.nap).toBe('sofa')
    m.set(sofaId, napper(2, 'b'))
    sc.sync(m.values())
    expect(a.nap).toBeNull()
    expect(a.napSpots).toEqual([])
    expect(heldBy(sc, a)).toEqual([])
  })
  test('a second seat held by somebody else is not taken: the nap falls back to the desk', () => {
    const { sc, m } = world(sv(sofaId, 0, { status: 'stale' }))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    const second = a.napSpots[1]!
    const other = { fake: true }
    takenOf(sc).set(`0:${second}`, other)
    run(sc, m, 300)
    expect(takenOf(sc).get(`0:${second}`)).toBe(other)
    expect(a.nap).toBe('desk')
  })
  test('an avatar that woke and let its seat go is not a sitter', () => {
    const { sc, m } = world(sv(sofaId, 0, { status: 'stale' }))
    run(sc, m, 30_000)
    m.set(sofaId, sv(sofaId, 0))
    run(sc, m, 100)
    const a = sc.actors.get(sofaId)!
    expect(a.place).toBe('sofa')
    expect(a.spot).toBeNull()
    expect(sc.sitters(0)).toEqual([])
  })
  test('a meeting that starts during the start of a waker wins at once', () => {
    const { sc, m } = world(sv(sofaId, 0, { status: 'stale' }))
    run(sc, m, 30_000)
    const a = sc.actors.get(sofaId)!
    m.set(sofaId, sv(sofaId, 0))
    run(sc, m, 100)
    expect(a.startle).toBeGreaterThan(now)
    m.set(sofaId, sv(sofaId, 0, { agents: [{ id: 'g', type: 'Explore', desc: 'd', startedAt: 0 }] }))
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
    expect(b.pos).not.toEqual(LIFT_POS) // the other one is not held: it has walked away from the lift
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
    expect(a.pos).toEqual(LIFT_IN)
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

describe('holds and kept tables stay out of the idle life', () => {
  const agents = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, type: 'Explore', desc: '', startedAt: i }))
  const meetS = (id: number, seat: number, over: Partial<SessionView> = {}) => sv(id, seat, { status: 'working', tool: 'Agent', agents: agents(2), ...over })
  const [c0, c1] = placeGroups('chat', 0)[0] as [number, number]
  const chat = (spot: number, partner: number): Outcome => ({ act: 'chat', floor: 0, spot, with: partner })
  const lie = (sc: Scene, id: number, spot: number) => Object.assign(sc.actors.get(id)!, { act: { act: 'sofa', floor: 0, spot, variant: 'phone' } as Outcome })

  test('a held session gets no meeting room until its hold is over', () => {
    const { sc, m } = liveWith({}, meetS(1, 0))
    sc.hold([1], now + 3000, now)
    run(sc, m, 2000)
    expect(sc.roomsInUse(0).size).toBe(0)
    expect(sc.actors.get(1)!.place).toBe('desk')
    until(sc, m, () => sc.actors.get(1)!.place === 'meeting')
    expect(sc.held(1)).toBe(false)
  })
  test('a held session does not take the room a waiting session needs', () => {
    const { sc, m } = liveWith({}, meetS(1, 0), meetS(2, 4))
    sc.hold([1], now + 3000, now)
    run(sc, m, 500)
    expect(sc.actors.get(2)!.place).toBe('meeting')
    expect(sc.roomsInUse(0)).toEqual(new Set([0])) // room 0 is taken by session 2 alone
  })
  test('reconcileFloors does not ride a held avatar to the floor of its act', () => {
    const { sc, m } = world(sv(1, 0, { floor: 1, repo: 'a' }))
    sc.setView(1)
    lie(sc, 1, SPOTS.findIndex((s) => s.kind === 'sofa'))
    sc.hold([1], now + 3000, now)
    run(sc, m, 1000)
    const a = sc.actors.get(1)!
    expect(a.riding).toBeNull()
    expect(a.floor).toBe(1)
  })
  test('the idle plan leaves a held session out: no act, nothing reserved for it', () => {
    const seen: PlanIn[] = []
    const plan: PlanFn = (i) => (seen.push(i), new Map<number, Outcome>(i.sessions.map((s) => [s.id, { act: 'sofa', floor: 0, spot: 1, variant: 'phone' }])))
    const idle = (id: number, seat: number) => sv(id, seat, { idleSince: 0 })
    const { sc, m } = liveWith({ plan }, idle(1, 0), idle(2, 1))
    sc.hold([1], now + 4000, now)
    const napper = sc.actors.get(1)!
    Object.assign(napper, { nap: 'sofa', napSpots: [3, 4] })
    run(sc, m, 200)
    expect(seen.length).toBeGreaterThan(0)
    for (const i of seen) {
      expect(i.sessions.map((s) => s.id)).toEqual([2])
      expect(i.napping).toEqual([])
    }
    expect(napper.act).toBeNull()
    expect(napper.idleAway).toBe(false)
  })
  test('a held avatar is not a chat partner, a game partner or a sofa sitter', () => {
    const { sc, m } = worldWith({ plan: planOf({ 1: chat(c0, 2), 2: chat(c1, 1) }) }, sv(1, 0), sv(2, 1))
    run(sc, m, 30_000)
    const [a, b] = [sc.actors.get(1)!, sc.actors.get(2)!]
    expect(sc.partnerOf(a)).toBe(b)
    sc.hold([2], now + 3000, now)
    expect(sc.partnerOf(a)).toBeNull()
    expect(sc.partnerOf(b)).toBeNull()
  })
  test('a held avatar does not count among the sitters of the sofa', () => {
    const sofa = SPOTS.map((s, k) => [s, k] as const).filter(([s]) => s.kind === 'sofa').map(([, k]) => k)
    const plan = planOf({ 1: { act: 'sofa', floor: 0, spot: sofa[0]!, variant: 'phone' }, 2: { act: 'sofa', floor: 0, spot: sofa[1]!, variant: 'phone' } })
    const { sc, m } = worldWith({ plan }, sv(1, 0), sv(2, 1))
    run(sc, m, 30_000)
    expect(sc.sitters(0)).toEqual([1, 2])
    sc.hold([2], now + 3000, now)
    expect(sc.sitters(0)).toEqual([1])
  })
  test('a held avatar is not called back by its session working: it stays where it is', () => {
    const { sc, m } = world(sv(1, 0))
    const a = sc.actors.get(1)!
    a.idleAway = true
    sc.hold([1], now + 3000, now)
    m.set(1, working(1, 0, 'Bash'))
    run(sc, m, 1000)
    expect(a.run).toBe(false)
    expect(a.idleAway).toBe(true)
  })
  test('a session that leaves while held is gone from the scene, not stuck in the lift', () => {
    const { sc, m } = liveWith({}, sv(1, 0, { agents: agents(1) }))
    sc.hold([1], now + 4000, now)
    m.delete(1)
    sc.sync(m.values())
    run(sc, m, 300)
    expect(sc.actors.has(1)).toBe(false)
    expect(sc.helpers.size).toBe(0)
    expect(sc.held(1)).toBe(false)
  })
  test('an instant sync (load, reconnect) ends every hold and every kept table', () => {
    const { sc, m } = liveWith({}, sv(1, 0), sv(2, 1))
    sc.hold([1, 2], now + 4000, now)
    sc.keepTable(1, 0, 0, 'set')
    m.delete(2)
    sc.sync(m.values(), true)
    expect(sc.held(1)).toBe(false)
    expect(sc.held(2)).toBe(false)
    expect(sc.tableState(1, 0, 0, false)).toBe('absent')
  })
  test('a hold of a session that is not there any more is dropped', () => {
    const { sc, m } = liveWith({}, sv(1, 0))
    sc.hold([1, 99], now + 4000, now)
    run(sc, m, 100)
    expect(sc.held(99)).toBe(false)
    expect(sc.held(1)).toBe(true)
  })
  test('a renumber (setView without settling) keeps the holds and nobody moves', () => {
    const { sc, m } = liveWith({}, sv(1, 0, { floor: 2, repo: 'a' }))
    sc.setView(2)
    sc.hold([1], now + 4000, now)
    sc.setView(1, false)
    expect(sc.held(1)).toBe(true)
    run(sc, m, 500)
    expect(sc.held(1)).toBe(true)
    sc.setView(3)
    expect(sc.held(1)).toBe(false)
  })
  test('a renumber never lets another floor inherit a kept table', () => {
    const sc = new Scene()
    sc.setView(2)
    sc.keepTable(2, 0, 0, 'set')
    sc.setView(1, false) // the floor 2 dissolved under it: the shown one is now 1
    expect(sc.tableState(1, 0, 0, false)).toBe('absent')
    expect(sc.tableState(2, 0, 0, false)).toBe('absent')
  })
  test('the end of a hold sends the avatar out of the lift to where it was going, its subagents with it', () => {
    const { sc, m } = liveWith({}, working(1, 0, 'Bash', { agents: agents(1) }))
    run(sc, m, 20_000)
    const a = sc.actors.get(1)!
    const h = sc.helpers.get('1:a0')!
    sc.hold([1], now + 2000, now)
    run(sc, m, 2000)
    expect(sc.held(1)).toBe(false)
    run(sc, m, 100)
    expect(a.target).toEqual(a.home)
    expect(a.path.length).toBeGreaterThan(0)
    expect(Math.hypot(h.pos.gx - h.home.gx, h.pos.gy - h.home.gy)).toBeGreaterThan(0.5) // out of the lift too, walking to its place
  })
})
