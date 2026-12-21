// Who is where in the room: actors and subagents walking to their desk, to a spot by kind of work, or to the lift; paper planes in flight.
import { fnv1a } from '../shared/hash'
import { toolKind } from '../shared/tools'
import type { SessionView } from '../shared/wire'
import { asking } from './anim'
import { LIFT_POS, seatSpots, walkable, type GridPt } from './layout'
import { lookKey, modelFamily, type Family } from './look'
import { assignRooms, destOf, inMeeting, roomKey, type Slot } from './meeting'
import { Hysteresis } from './moves'
import { bfs } from './path'
import { SPOTS, type Place } from './spots'

export const SPEED = 2.5 // cells per second
export const FLIGHT_MS = 1500
export const COFFEE_MS = 10 * 60_000 // an idle session this old may take its first coffee break (plus a per-session jitter)
export const JITTER_MS = 5 * 60_000 // each session starts its first break 0 to JITTER_MS later, so they do not all leave together
export const BREAK_MS = 3 * 60_000 // a break lasts this long, then the avatar walks back to its desk
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)
export const PERIOD_MS = 45 * 60_000 // further breaks start this long after the previous start

// When the first break of a session starts, in idle time: COFFEE_MS plus a stable jitter drawn from the id. scale shrinks every duration alike (debug).
export function breakStart(id: number, scale = 1): number {
  return Math.round((COFFEE_MS + (fnv1a(String(id)) % JITTER_MS)) * scale)
}

// Pure function of how long the session has been idle: true during a break, false before the first one and between breaks.
export function onBreak(idleFor: number, id: number, scale = 1): boolean {
  const t = idleFor - breakStart(id, scale)
  if (t < 0) return false
  return t % Math.round(PERIOD_MS * scale) < Math.round(BREAK_MS * scale)
}

export type Walker = { pos: GridPt; path: GridPt[]; target: GridPt; home: GridPt; place: Place; spot: number | null; hyst: Hysteresis; floor: number; riding: number | null; repo: string }
// key and family feed the look (see look.ts); they are kept here so an avatar that is walking out after its session is gone keeps its look.
export type Actor = Walker & { id: number; leaving: boolean; key: string; keyPinned: boolean; family: Family }
export type Helper = Walker & { id: number; agentId: string; type: string; leaving: boolean; family: Family }
export type PlaneFlight = { from: GridPt; to: GridPt; t0: number; fromFloor: number; toFloor: number }

const cellOf = (p: GridPt) => ({ x: Math.floor(p.gx), y: Math.floor(p.gy) })
const same = (a: GridPt, b: GridPt) => a.gx === b.gx && a.gy === b.gy
const spotKey = (floor: number, i: number): string => `${floor}:${i}`

export function route(from: GridPt, to: GridPt): GridPt[] {
  const cells = bfs(walkable, cellOf(from), cellOf(to))
  if (!cells) return [{ ...to }]
  const pts = cells.slice(1).map((c) => ({ gx: c.x + 0.5, gy: c.y + 0.5 }))
  pts.pop()
  pts.push({ ...to })
  return pts
}

export class Scene {
  actors = new Map<number, Actor>()
  helpers = new Map<string, Helper>() // subagents, key "<id>:<agentId>"
  flights: PlaneFlight[] = []
  private taken = new Map<string, Walker>() // floor:index into SPOTS -> who holds it
  private view = 0 // floor on screen: only there walks are played
  private meets = new Map<number, Slot>() // id -> the room its meeting holds
  private metOff = new Map<number, number>() // id -> since when its meeting condition is false
  private metRepo = new Map<number, string>() // id -> the repo of the session when its meeting got a room: a floor change within it is a renumber
  private coffeeMs: number
  private snap = false // an instant sync is pending its first tick: the meetings it finds running are joined directly

  constructor(opts: { coffeeMs?: number } = {}) {
    this.coffeeMs = opts.coffeeMs ?? COFFEE_MS
  }

  sync(sessions: Iterable<SessionView>, instant = false): void {
    if (instant) this.snap = true
    const list = [...sessions]
    const seen = new Set<number>()
    for (const s of list) {
      if (s.seat === null) continue
      seen.add(s.id)
      const spot = seatSpots(s.seat).stand
      const a = this.actors.get(s.id)
      const inst = instant || s.floor !== this.view
      if (a) {
        // The look never changes mid-session: the key is the id until the first session id arrives, then that id for good.
        if (!a.keyPinned && s.sid) {
          a.key = s.sid
          a.keyPinned = true
        }
        a.family = modelFamily(s.model)
        const want = this.floorWanted(s)
        if ((a.riding ?? a.floor) !== want) {
          a.leaving = false
          if (!instant && this.renumbered(a, want, s.repo)) this.renumber(a, want, s.id)
          else this.changeFloor(a, want, spot, instant)
        }
        a.repo = s.repo
      }
      if (!a) {
        this.actors.set(s.id, {
          id: s.id, key: lookKey(s), keyPinned: s.sid !== '', family: modelFamily(s.model), pos: inst ? { ...spot } : { ...LIFT_POS }, path: inst ? [] : route(LIFT_POS, spot), target: spot, home: spot,
          place: 'desk', spot: null, hyst: new Hysteresis(), leaving: false, floor: s.floor, riding: null, repo: s.repo,
        })
      } else if (a.riding !== null) {
        a.home = spot // a rider keeps walking to the lift; arrive uses the new home
      } else if (a.leaving || !same(a.home, spot)) {
        this.release(a)
        a.hyst = new Hysteresis()
        a.leaving = false
        a.home = spot
        a.place = 'desk'
        a.target = spot
        a.path = route(a.pos, spot)
      }
    }
    for (const a of this.actors.values()) {
      if (!seen.has(a.id) && !a.leaving) {
        this.release(a)
        if (instant) {
          this.actors.delete(a.id) // gone while the page was away: no walk to the lift
          continue
        }
        a.riding = null
        a.leaving = true
        a.target = LIFT_POS
        a.path = route(a.pos, LIFT_POS)
      }
    }
    this.syncHelpers(list, instant)
  }

  // Called once per frame with the epoch clock: each walker's tool feeds its hysteresis and may change where it goes.
  tick(sessions: ReadonlyMap<number, SessionView>, wall: number, mono: number = wall): void {
    this.syncHelpers(sessions.values())
    this.syncMeetings(sessions, mono)
    this.reconcileFloors(sessions)
    for (const a of this.actors.values()) {
      const s = sessions.get(a.id)
      if (a.leaving || a.riding !== null || !s) continue
      if (s.status === 'stale') {
        if (a.place === 'meeting') this.go(a, 'desk') // a stale session never meets: it frees its seat and goes back to its desk
        continue
      }
      const slot = this.meets.get(a.id)
      if (slot) {
        this.meetGo(a, slot, 0)
        continue
      }
      if (s.status === 'waiting_perm' || (s.status === 'working' && asking(s.tool))) {
        a.hyst = new Hysteresis()
        this.go(a, 'desk')
        continue
      }
      const kind = s.status === 'working' && s.tool ? toolKind(s.tool) : null
      const settled = a.hyst.observe(kind, mono)
      const coffee = s.status === 'idle' && s.idleSince !== null && onBreak(wall - s.idleSince, a.id, this.coffeeMs / COFFEE_MS)
      this.go(a, coffee ? 'coffee' : settled)
    }
    for (const h of this.helpers.values()) {
      const s = sessions.get(h.id)
      const ag = s?.agents.find((x) => x.id === h.agentId)
      if (h.leaving || h.riding !== null || !s || !ag) continue
      if (s.status === 'stale') {
        if (h.place === 'meeting') this.go(h, 'desk')
        continue
      }
      const slot = this.meets.get(h.id)
      if (slot) {
        this.meetGo(h, slot, 1 + s.agents.findIndex((x) => x.id === h.agentId))
        continue
      }
      this.go(h, h.hyst.observe(s.status === 'working' && ag.tool ? toolKind(ag.tool) : null, mono))
    }
    if (this.snap) {
      this.snap = false
      for (const w of [...this.actors.values(), ...this.helpers.values()]) {
        if (w.place !== 'meeting' || w.leaving || w.riding !== null) continue
        w.pos = { ...w.target }
        w.path = []
      }
    }
  }

  step(dtMs: number): void {
    const d = (SPEED * dtMs) / 1000
    for (const a of [...this.actors.values()]) {
      this.advance(a, d)
      if (a.riding !== null && a.path.length === 0) this.arrive(a, a.riding)
      if (a.leaving && a.path.length === 0) this.actors.delete(a.id)
    }
    for (const [key, h] of [...this.helpers]) {
      this.advance(h, d)
      if (h.riding !== null && h.path.length === 0) this.arrive(h, h.riding)
      if (h.leaving && h.path.length === 0) this.helpers.delete(key)
    }
  }

  addFlight(from: GridPt, to: GridPt, now: number, fromFloor = 0, toFloor = fromFloor): void {
    this.flights.push({ from: { ...from }, to: { ...to }, t0: now, fromFloor, toFloor })
  }

  prune(now: number): void {
    this.flights = this.flights.filter((f) => now - f.t0 <= FLIGHT_MS)
  }

  private advance(w: Walker, d: number): void {
    let left = d
    while (left > 0 && w.path.length > 0) {
      const t = w.path[0] as GridPt
      const dx = t.gx - w.pos.gx
      const dy = t.gy - w.pos.gy
      const dist = Math.hypot(dx, dy)
      if (dist <= left) {
        w.pos = { ...t }
        w.path.shift()
        left -= dist
      } else {
        w.pos = { gx: w.pos.gx + (dx / dist) * left, gy: w.pos.gy + (dy / dist) * left }
        left = 0
      }
    }
  }

  // The page shows another floor: its walkers stop where they were going, so nothing is caught mid-way between two furniture.
  // settle false: the floor on screen was only renumbered (a lower floor dissolved), nothing moves.
  setView(floor: number, settle = true): void {
    this.view = floor
    if (settle) this.settle(floor)
  }

  settle(floor: number): void {
    for (const w of [...this.actors.values(), ...this.helpers.values()]) {
      if (w.riding === floor) this.arrive(w, floor) // arrives where it was going
      if (w.floor !== floor) continue
      w.pos = { ...w.target }
      w.path = []
    }
  }

  // A pure renumber: the walker was on a repo floor (or is riding to one) and still is, of the same repo. The sessions arrive before the floor list of the same batch, so only the walker's own repo tells.
  private renumbered(w: Walker, to: number, repo: string): boolean {
    return (w.riding ?? w.floor) !== 0 && to !== 0 && w.repo === repo
  }

  // The same floor under another number: nothing walks. Its spot key, a riding target and its meeting slot follow.
  private renumber(w: Walker, to: number, id: number): void {
    if (w.riding !== null) {
      w.riding = to
      return
    }
    if (w.spot !== null) {
      const old = spotKey(w.floor, w.spot)
      if (this.taken.get(old) === w) this.taken.delete(old)
      this.taken.set(spotKey(to, w.spot), w)
    }
    w.floor = to
    const slot = this.meets.get(id)
    if (slot) this.meets.set(id, { ...slot, floor: slot.floor === slot.home ? to : slot.floor, home: to })
  }

  // The floor of a session changed. On screen the avatar walks to the lift and is gone from its floor on arrival; the new floor, if it is on screen, shows it coming out of the lift.
  // A floor not on screen plays nothing.
  private changeFloor(w: Walker, to: number, home: GridPt, instant = false): void {
    this.release(w)
    w.hyst = new Hysteresis()
    w.home = home
    w.place = 'desk'
    if (instant) {
      // reload or reconnect: no ride
      w.floor = to
      w.riding = null
      w.target = home
      w.pos = { ...home }
      w.path = []
      return
    }
    if (to === w.floor) {
      // it came back before the lift took it
      w.riding = null
      w.target = home
      w.path = route(w.pos, home)
      return
    }
    if (w.floor === this.view) {
      if (w.riding === null) {
        w.target = LIFT_POS
        w.path = route(w.pos, LIFT_POS)
      }
      w.riding = to
      return
    }
    this.arrive(w, to)
  }

  private arrive(w: Walker, to: number): void {
    w.floor = to
    w.riding = null
    w.target = w.home
    if (to === this.view) {
      w.pos = { ...LIFT_POS }
      w.path = route(LIFT_POS, w.home)
    } else {
      w.pos = { ...w.home }
      w.path = []
    }
  }

  private release(w: Walker): void {
    if (w.spot !== null && this.taken.get(spotKey(w.floor, w.spot)) === w) this.taken.delete(spotKey(w.floor, w.spot))
    w.spot = null
  }

  private nearestFree(kind: Place, from: GridPt, floor: number): number | null {
    let best: number | null = null
    let bestD = Infinity
    SPOTS.forEach((s, i) => {
      if (s.kind !== kind || this.taken.has(spotKey(floor, i))) return
      const d = Math.hypot(s.at.gx - from.gx, s.at.gy - from.gy)
      if (d < bestD) {
        best = i
        bestD = d
      }
    })
    return best
  }

  // Send a walker to a place: back to its home, or to the nearest free spot of that kind (none free: it stays, and the next tick tries again).
  private go(w: Walker, want: Place): void {
    if (want === 'desk') {
      if (w.place === 'desk') return
      this.release(w)
      w.place = 'desk'
      w.target = w.home
      w.path = route(w.pos, w.home)
      return
    }
    if (w.place === want && w.spot !== null) return
    const i = this.nearestFree(want, w.pos, w.floor)
    if (i === null) {
      if (w.place === 'meeting') this.go(w, 'desk') // leaving a table with nowhere else to go
      return
    }
    this.release(w)
    this.taken.set(spotKey(w.floor, i), w)
    w.spot = i
    w.place = want
    w.target = (SPOTS[i] as (typeof SPOTS)[number]).at
    w.path = route(w.pos, w.target)
  }

  // The floor an avatar of this session is meant to be on: its own, or the hall while its meeting holds a hall room.
  private floorWanted(s: Pick<SessionView, 'id' | 'floor'>): number {
    const slot = this.meets.get(s.id)
    return slot && slot.floor !== slot.home ? slot.floor : s.floor
  }

  // A meeting trip changes the wanted floor between two patches, so the walkers are reconciled every tick too: they ride to the hall and back.
  private reconcileFloors(sessions: ReadonlyMap<number, SessionView>): void {
    for (const a of this.actors.values()) {
      const s = sessions.get(a.id)
      if (!s || s.seat === null || a.leaving) continue
      const want = this.floorWanted(s)
      if ((a.riding ?? a.floor) !== want) this.changeFloor(a, want, seatSpots(s.seat).stand)
    }
    for (const h of this.helpers.values()) {
      const s = sessions.get(h.id)
      if (!s || h.leaving) continue
      const want = this.floorWanted(s)
      if ((h.riding ?? h.floor) !== want) this.changeFloor(h, want, h.home)
    }
  }

  // The rooms nobody may take: the ones a meeting holds, and the ones somebody still sits in (a meeting that just ended frees its room as soon as each avatar starts walking back to its desk).
  private takenRooms(): Set<string> {
    const used = new Set<string>()
    for (const slot of this.meets.values()) used.add(roomKey(slot.floor, slot.table))
    for (const w of [...this.actors.values(), ...this.helpers.values()]) {
      const sp = w.spot === null ? undefined : SPOTS[w.spot]
      if (w.place === 'meeting' && sp && sp.table !== undefined) used.add(roomKey(w.floor, sp.table))
    }
    return used
  }

  // The rooms of a floor that are in use (drawn on a repo floor: the first always, the second only while it is taken).
  roomsInUse(floor: number): Set<number> {
    const rooms = new Set<number>()
    for (const key of this.takenRooms()) {
      const [f, t] = key.split(':').map(Number) as [number, number]
      if (f === floor) rooms.add(t)
    }
    return rooms
  }

  // The rooms of a floor whose door is shut: a meeting holds the room and every participant (the session, its subagents) sits at its seat. Otherwise the door is open, so avatars walk through it.
  closedDoors(floor: number): Set<number> {
    const closed = new Set<number>()
    for (const [id, slot] of this.meets) {
      if (slot.floor !== floor) continue
      const a = this.actors.get(id)
      if (!a) continue
      const group: (Actor | Helper)[] = [a, ...[...this.helpers.values()].filter((h) => h.id === id)]
      if (group.every((w) => w.place === 'meeting' && w.path.length === 0 && w.riding === null && !w.leaving && w.floor === floor)) closed.add(slot.table)
    }
    return closed
  }

  // A meeting starts with the session and its live subagents and ends once either condition has failed for MEETING_GRACE_MS (or at once if the session is gone or changed floor).
  // It takes the lowest free room of its floor, else a free room of the hall; a room is free only when nobody still sits in it. A session with no room waits at its desk, served in the order they arrived in the office (arrivedAt, id breaks ties), and keeps the room it got until its meeting ends.
  private syncMeetings(sessions: ReadonlyMap<number, SessionView>, mono: number): void {
    for (const [id, slot] of [...this.meets]) {
      const s = sessions.get(id)
      const a = this.actors.get(id)
      let over = !s || s.seat === null || s.status === 'stale' || a === undefined || a.leaving
      if (s && !over && s.floor !== slot.home) {
        // A renumber (a lower floor dissolved, same repo) moves the home of the meeting, whatever the walkers are doing; any other floor change ends it.
        if (slot.home !== 0 && s.floor !== 0 && this.metRepo.get(id) === s.repo) this.meets.set(id, { ...slot, floor: slot.floor === slot.home ? s.floor : slot.floor, home: s.floor })
        else over = true
      }
      if (s && !over) {
        if (inMeeting(s)) this.metOff.delete(id)
        else {
          const since = this.metOff.get(id) ?? mono
          this.metOff.set(id, since)
          over = mono - since >= MEETING_GRACE_MS
        }
      }
      if (over) {
        this.meets.delete(id)
        this.metOff.delete(id)
        this.metRepo.delete(id)
      }
    }
    const waiting = [...sessions.values()]
      .filter((s) => {
        const a = this.actors.get(s.id)
        return inMeeting(s) && !this.meets.has(s.id) && a !== undefined && !a.leaving && a.riding === null
      })
      .map((s) => ({ id: s.id, floor: s.floor, arrivedAt: s.arrivedAt }))
    for (const [id, slot] of assignRooms(waiting, this.takenRooms())) {
      this.meets.set(id, slot)
      this.metRepo.set(id, sessions.get(id)?.repo ?? '')
    }
  }

  // Participant k (0 is the session) of a meeting goes to its seat.
  private meetGo(w: Walker, slot: Slot, k: number): void {
    const d = destOf(slot, k)
    if (w.place === 'meeting' && w.spot === d.spot && same(w.target, d.at)) return
    this.release(w)
    w.hyst = new Hysteresis()
    w.place = 'meeting'
    w.spot = d.spot
    w.target = d.at
    w.path = route(w.pos, d.at)
  }

  private syncHelpers(sessions: Iterable<SessionView>, instant = false): void {
    const want = new Map<string, { owner: Actor; id: number; agentId: string; type: string; home: GridPt; floor: number; deskFloor: number; repo: string }>()
    for (const s of sessions) {
      const owner = this.actors.get(s.id)
      if (!owner || owner.leaving || s.seat === null) continue
      const homes = seatSpots(s.seat).agents
      s.agents.slice(0, homes.length).forEach((ag, i) => want.set(`${s.id}:${ag.id}`, { owner, id: s.id, agentId: ag.id, type: ag.type, home: homes[i] as GridPt, floor: this.floorWanted(s), deskFloor: s.floor, repo: s.repo }))
    }
    for (const [key, h] of [...this.helpers]) {
      if (want.has(key) || h.leaving) continue
      this.release(h)
      if (this.actors.get(h.id)?.leaving) {
        h.riding = null
        h.leaving = true
        h.place = 'desk'
        h.target = LIFT_POS
        h.path = route(h.pos, LIFT_POS)
      } else this.helpers.delete(key)
    }
    for (const [key, w] of want) {
      const h = this.helpers.get(key)
      if (h) h.family = w.owner.family
      if (h && (h.riding ?? h.floor) !== w.floor) {
        h.leaving = false
        if (!instant && this.renumbered(h, w.floor, w.repo)) this.renumber(h, w.floor, h.id)
        else this.changeFloor(h, w.floor, w.home, instant)
      }
      if (h) h.repo = w.repo
      if (!h) {
        if (w.owner.path.length > 0) continue
        this.helpers.set(key, { id: w.id, agentId: w.agentId, type: w.type, family: w.owner.family, leaving: false, pos: { ...w.home }, path: [], target: w.home, home: w.home, place: 'desk', spot: null, hyst: new Hysteresis(), floor: w.deskFloor, riding: null, repo: w.repo })
      } else if (h.riding !== null) {
        h.home = w.home
      } else if (h.leaving) {
        h.leaving = false
        h.hyst = new Hysteresis()
        h.home = w.home
        h.target = w.home
        h.path = route(h.pos, w.home)
      } else if (!same(h.home, w.home)) {
        h.home = w.home
        if (h.place === 'desk') {
          h.target = w.home
          h.path = route(h.pos, w.home)
        }
      }
    }
  }
}
