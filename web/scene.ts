// Who is where in the room: actors and subagents walking to their desk, to a spot by kind of work, or to the lift; paper planes in flight.
import { asking, toolKind } from '../shared/tools'
import { islandOf, type SessionView } from '../shared/wire'
import { Doors, DOORS_AHEAD_MS } from './doors'
import { ISLAND_ORIGINS, islandOnFloor, LIFT_IN, LIFT_POS, RD, RW, seatSpots, walkableOn, type GridPt } from './layout'
import { lookKey, modelFamily, type Family } from './look'
import { assignRooms, destOf, inMeeting, roomKey, type Slot } from './meeting'
import { DEFAULTS, freeze, napOf, Planner, slotOf, type Config, type Held, type Outcome, type Plan, type PlanIn } from './idle'
import { Hysteresis } from './moves'
import { bfs } from './path'
import { SPOTS, type Place, type Spot } from './spots'

export const SPEED = 2.5 // cells per second
export const FLIGHT_MS = 1500
export const RUN = 2 // the walk back to the desk of a session that works again goes this much faster
export const STARTLE_MS = 700 // a sleeper that wakes sits up and holds still this long before it moves
export const BOOK_MS = 1500 // taking a book from the shelf, or putting it back, takes this long
export const MOVER_DWELL_MS = 400 // putting a table down, or taking it up
export const MOVER_SPEED = 5.5 // cells per second: the movers hurry, the farthest table of a floor is set within about 4.8 s of the arrival
export const HOLD_CAP_MS = 5000 // no hold lasts longer than this, whatever asked for it
export const MOVER_LAG_MS = 500 // the second mover of an island leaves the lift this long after the first, so the two are never one on top of the other
export const MOVER_CAP_MS = 12_000 // the guard of a session that waits in the lift for its table: it comes out when the table is set, or at the latest then
export const MEETING_GRACE_MS = 2000 // a meeting ends once its condition has been false this long (a parallel tool call must not break it)

// The state of one table of an island (a desk row: two desks): not there, carried in by a mover, set down, carried away.
export type TableState = 'absent' | 'in' | 'set' | 'out'
export const tableKey = (floor: number, island: number, table: number): string => `${floor}:${island}:${table}`

// A mover in overalls: he carries one table of an island into the floor or out of it. arrive: lift, stand (carrying), set down, lift. depart: lift, stand, take up, lift (carrying).
// 'return' is a carrier that was asked to bring the table back.
export type Mover = { lag?: number; floor: number; island: number; table: number; pos: GridPt; path: GridPt[]; kind: 'arrive' | 'depart'; phase: 'walk' | 'dwell' | 'back' | 'carry' | 'return'; wait: number; carrying: boolean }

// Where a mover stands to set a table down or take it up: the ideal point is in front of the table, and the stand is the nearest floor cell to it that the lift can reach (on some floors the ideal point is a wall or a piece of furniture).
const stands = new Map<string, GridPt>()
export const standOf = (island: number, table: number, floor = 1): GridPt => {
  const key = `${floor}:${island}:${table}`
  const hit = stands.get(key)
  if (hit) return hit
  const o = ISLAND_ORIGINS[island] as (typeof ISLAND_ORIGINS)[number]
  const ideal = { gx: o.gx + 1.5, gy: o.gy + 3 * table + 1.6 }
  const from = cellOf(LIFT_POS)
  let best: GridPt = ideal
  let bestD = Infinity
  for (let x = 0; x < RW; x++) {
    for (let y = 0; y < RD; y++) {
      if (!walkableOn(floor, x, y)) continue
      const d = Math.hypot(x + 0.5 - ideal.gx, y + 0.5 - ideal.gy)
      if (d >= bestD || !bfs((a, b) => walkableOn(floor, a, b), from, { x, y })) continue
      best = { gx: x + 0.5, gy: y + 0.5 }
      bestD = d
    }
  }
  const out = walkableOn(floor, Math.floor(ideal.gx), Math.floor(ideal.gy)) ? ideal : best
  stands.set(key, out)
  return out
}

export type Walker = { pos: GridPt; path: GridPt[]; target: GridPt; home: GridPt; place: Place; spot: number | null; hyst: Hysteresis; floor: number; riding: number | null; repo: string }
// key and family feed the look (see look.ts); they are kept here so an avatar that is walking out after its session is gone keeps its look.
// The idle life: base is the floor of the session (home), whatever floor the avatar is on; act is what the plan gave it for this slot (null: its desk) and actRepo the repo of the floor of that act (null for the hall),
// which is how a renumber of that floor is followed; idleAway tells it left its desk for the idle life and is not back yet; run is the walk back at twice the speed; book a book in hand; nap where a stale avatar sleeps; startle and dwell hold it still until that time (a start on waking, a book being taken).
export type Actor = Walker & {
  id: number; leaving: boolean; key: string; keyPinned: boolean; family: Family
  base: number; act: Outcome | null; actRepo: string | null; idleAway: boolean; run: boolean; book: boolean; nap: 'desk' | 'sofa' | null; napSpots: number[]; startle: number; dwell: number
}
export type Helper = Walker & { id: number; agentId: string; type: string; leaving: boolean; family: Family }
export type PlaneFlight = { from: GridPt; to: GridPt; t0: number; fromFloor: number; toFloor: number }

export type PlanFn = (input: PlanIn) => Plan

// The floors of a set of sessions, by repo: a repo floor is told by the repo of its sessions, and a renumber only ever moves a floor down, so the lowest number of a repo is its current one.
const repoKey = (s: Pick<SessionView, 'repo' | 'cwdName'>): string => s.repo || s.cwdName
function floorOfRepos(list: readonly SessionView[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const s of list) {
    const k = repoKey(s)
    if (k === '' || s.floor === 0) continue
    m.set(k, Math.min(s.floor, m.get(k) ?? s.floor))
  }
  return m
}

const cellOf = (p: GridPt) => ({ x: Math.floor(p.gx), y: Math.floor(p.gy) })
const same = (a: GridPt, b: GridPt) => a.gx === b.gx && a.gy === b.gy
const spotKey = (floor: number, i: number): string => `${floor}:${i}`

// The way between two points on a floor: the hall walks over the cells of the desks it has no seats for. A way to the lift goes on into its cabin.
export function route(from: GridPt, to: GridPt, floor: number): GridPt[] {
  const cells = bfs((x, y) => walkableOn(floor, x, y), cellOf(from), cellOf(to))
  if (!cells) return [{ ...to }]
  const pts = cells.slice(1).map((c) => ({ gx: c.x + 0.5, gy: c.y + 0.5 }))
  pts.pop()
  pts.push({ ...to })
  if (same(to, LIFT_POS)) pts.push({ ...LIFT_IN })
  return pts
}

const lengthOf = (w: { pos: GridPt; path: GridPt[] }): number => {
  let sum = 0
  let from = w.pos
  for (const p of w.path) {
    sum += Math.hypot(p.gx - from.gx, p.gy - from.gy)
    from = p
  }
  return sum
}
// It goes to the lift, or it is in the cabin or a cell away from its doors, coming out. Nobody else gets that close (a test walks every way).
const takesLift = (w: { pos: GridPt; path: GridPt[] }, goingIn: boolean, speed: number): boolean =>
  goingIn ? lengthOf(w) - (LIFT_POS.gx - LIFT_IN.gx) < (speed * DOORS_AHEAD_MS) / 1000 : w.pos.gx < 0 || Math.hypot(w.pos.gx - LIFT_POS.gx, w.pos.gy - LIFT_POS.gy) < 1

export class Scene {
  actors = new Map<number, Actor>()
  helpers = new Map<string, Helper>() // subagents, key "<id>:<agentId>"
  flights: PlaneFlight[] = []
  private taken = new Map<string, Walker>() // floor:index into SPOTS -> who holds it
  private view = 0 // floor on screen: only there walks are played
  private meets = new Map<number, Slot>() // id -> the room its meeting holds
  private metOff = new Map<number, number>() // id -> since when its meeting condition is false
  private metRepo = new Map<number, string>() // id -> the repo of the session when its meeting got a room: a floor change within it is a renumber
  private holds = new Map<number, number>() // id -> the clock time (mono) until which its avatar is not on the floor (it waits in the lift while the floor is built)
  private tables = new Map<string, TableState>() // the tables a scene keeps in a state that is not the data's: a table set while its island is empty, absent while its island is used
  private mono = 0 // the clock of the last tick
  movers: Mover[] = [] // on the shown floor only
  doors: Doors // of the lift, on the shown floor
  private usedPrev = new Map<string, boolean>() // floor:island -> whether it had a seated session at the last tick
  private moverHeld = new Set<number>() // the sessions that wait in the lift for the table of their island
  private still: boolean
  private builds = new Map<number, number>() // floor -> the clock time (mono) its construction ends
  private snap = false // an instant sync is pending its first tick: the meetings and the idle places it finds are joined directly, with no walk and no ride
  private cfg: Config
  private planner = new Planner()
  private planFn: PlanFn
  slot = Number.NaN // the slot whose plan the avatars hold

  // idle: the slot length and the levels of the idle life (debug scale); plan: replaces the plan (the specs give their own).
  // still: no scene at all (reduced motion): the tables follow the data at once.
  constructor(opts: { idle?: Config; plan?: PlanFn; still?: boolean } = {}) {
    this.still = opts.still === true
    this.doors = new Doors(this.still)
    this.cfg = opts.idle ?? DEFAULTS
    this.planFn = opts.plan ?? ((i) => this.planner.at(i))
  }

  sync(sessions: Iterable<SessionView>, instant = false): void {
    if (instant) {
      this.snap = true
      this.holds.clear() // a snapshot (load, reconnect) places everybody at once: nobody waits in a lift
      this.tables.clear()
      this.dropMovers()
    }
    const list = [...sessions]
    this.followFloors(list)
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
        const was = a.base
        a.base = s.floor
        if ((a.riding ?? a.floor) !== want) {
          a.leaving = false
          // a pure renumber: the avatar stands on its home floor (under the old number), which is still the floor of its repo
          if (!instant && was !== s.floor && (a.riding ?? a.floor) === was && this.renumbered(a, want, s.repo)) this.renumber(a, want, s.id)
          else this.changeFloor(a, want, spot, instant)
        }
        a.repo = s.repo
      }
      if (!a) {
        this.actors.set(s.id, {
          id: s.id, key: lookKey(s), keyPinned: s.sid !== '', family: modelFamily(s.model), pos: inst ? { ...spot } : { ...LIFT_IN }, path: inst ? [] : route(LIFT_IN, spot, s.floor), target: spot, home: spot,
          place: 'desk', spot: null, hyst: new Hysteresis(), leaving: false, floor: s.floor, riding: null, repo: s.repo,
          base: s.floor, act: null, actRepo: null, idleAway: false, run: false, book: false, nap: null, napSpots: [], startle: 0, dwell: 0,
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
        a.path = route(a.pos, spot, a.floor)
      }
    }
    for (const a of this.actors.values()) {
      if (!seen.has(a.id) && !a.leaving) {
        this.release(a)
        if (instant) {
          this.unnap(a)
          this.actors.delete(a.id) // gone while the page was away: no walk to the lift
          continue
        }
        a.riding = null
        a.leaving = true
        a.act = null
        a.book = false
        a.run = false
        a.idleAway = false
        this.unnap(a)
        a.target = LIFT_POS
        a.path = route(a.pos, LIFT_POS, a.floor)
      }
    }
    this.syncHelpers(list, instant)
  }

  // Called once per frame with the epoch clock: each walker's tool feeds its hysteresis and may change where it goes.
  tick(sessions: ReadonlyMap<number, SessionView>, wall: number, mono: number = wall): void {
    this.mono = mono
    this.releaseHolds(mono)
    this.runBuilds(sessions, mono)
    this.runMovers(sessions, mono)
    this.syncHelpers(sessions.values())
    this.syncMeetings(sessions, mono)
    this.syncPlan(sessions, wall)
    this.settleActs(sessions, mono)
    this.reconcileFloors(sessions)
    for (const a of this.actors.values()) {
      const s = sessions.get(a.id)
      if (a.leaving || a.riding !== null || !s || this.holds.has(a.id)) continue
      if (s.status === 'stale') {
        this.sleep(a, s) // a stale session never meets: it frees its seat and naps
        continue
      }
      if (a.startle > mono && !this.meets.has(a.id)) continue // it sits up and holds still (a meeting wins)
      if (a.nap !== null) {
        this.wake(a, mono)
        continue
      }
      const slot = this.meets.get(a.id)
      if (slot) {
        a.run = false
        a.book = false
        a.dwell = 0
        this.meetGo(a, slot, 0)
        continue
      }
      if (a.idleAway && a.act === null && !a.book && this.seated(a, s)) a.idleAway = false
      if (a.run) {
        // the working poses apply only once it sits at its desk
        if (!this.seated(a, s)) continue
        a.run = false
      }
      if (s.status === 'waiting_perm' || (s.status === 'working' && asking(s.tool))) {
        a.hyst = new Hysteresis()
        this.go(a, 'desk')
        continue
      }
      // a book in hand goes back on the shelf before the avatar goes anywhere that is not a book on a sofa
      if (a.book && a.act?.variant !== 'book' && this.putBack(a, mono)) continue
      if (a.act !== null && a.act.act !== 'stretch') {
        // an idle activity: the place the plan gave, on the floor of the act (an avatar still on the lift is brought there by reconcileFloors)
        if (a.floor === a.act.floor) this.visitPlace(a, a.act, mono)
        continue
      }
      const kind = s.status === 'working' && s.tool ? toolKind(s.tool) : null
      this.go(a, a.hyst.observe(kind, mono))
    }
    for (const h of this.helpers.values()) {
      const s = sessions.get(h.id)
      const ag = s?.agents.find((x) => x.id === h.agentId)
      if (h.leaving || h.riding !== null || !s || !ag || this.holds.has(h.id)) continue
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
        if (w.leaving || w.riding !== null) continue
        const idle = 'idleAway' in w && ((w as Actor).idleAway || (w as Actor).nap !== null)
        if (w.place !== 'meeting' && !idle) continue
        w.pos = { ...w.target }
        w.path = []
      }
    }
  }

  // Somebody goes through the doors of the lift on the shown floor. The builders of a new floor are not walkers of the scene: they get to the lift when the construction ends.
  private liftBusy(): boolean {
    const end = this.builds.get(this.view)
    if (end !== undefined && end - this.mono < DOORS_AHEAD_MS) return true
    if (this.movers.some((m) => takesLift(m, m.phase === 'back' || m.phase === 'carry', MOVER_SPEED))) return true
    const on = (w: Actor | Helper): boolean => w.floor === this.view && !this.holds.has(w.id) && takesLift(w, w.leaving || w.riding !== null, 'run' in w && w.run ? SPEED * RUN : SPEED)
    return [...this.actors.values()].some(on) || [...this.helpers.values()].some(on)
  }

  // In the cabin, on its way out, with the doors not open yet.
  private shutIn(w: { pos: GridPt; floor: number }, goingIn: boolean): boolean {
    return !goingIn && w.pos.gx < 0 && w.floor === this.view && this.doors.open < 1
  }

  step(dtMs: number): void {
    this.doors.step(dtMs, this.liftBusy())
    this.stepMovers(dtMs)
    const d = (SPEED * dtMs) / 1000
    for (const a of [...this.actors.values()]) {
      if (this.holds.has(a.id)) {
        if (a.leaving) this.actors.delete(a.id) // it left while waiting in the lift: it is invisible, nothing to walk
        continue
      }
      if (this.shutIn(a, a.leaving || a.riding !== null)) continue
      this.advance(a, a.run ? d * RUN : d)
      if (a.riding !== null && a.path.length === 0) this.arrive(a, a.riding)
      if (a.leaving && a.path.length === 0) this.actors.delete(a.id)
    }
    for (const [key, h] of [...this.helpers]) {
      if (this.holds.has(h.id)) {
        if (h.leaving) this.helpers.delete(key)
        continue
      }
      if (this.shutIn(h, h.leaving || h.riding !== null)) continue
      this.advance(h, d)
      if (h.riding !== null && h.path.length === 0) this.arrive(h, h.riding)
      if (h.leaving && h.path.length === 0) this.helpers.delete(key)
    }
  }

  // The avatars of these sessions are kept off the floor until `until` (the clock of the ticks): they are in the lift, not drawn, not planned, not walking.
  // The guard is a cap on the wait: a hold never outlasts `cap` ms, whatever asked for it.
  hold(ids: Iterable<number>, until: number, mono: number, cap = HOLD_CAP_MS): void {
    const end = Math.min(until, mono + cap)
    for (const id of ids) this.holds.set(id, end)
  }

  // The state of a table: what a scene keeps, and without one the data's (set when its island has a seated session).
  tableState(floor: number, island: number, table: number, used: boolean): TableState {
    return this.tables.get(tableKey(floor, island, table)) ?? (used ? 'set' : 'absent')
  }

  keepTable(floor: number, island: number, table: number, state: TableState | null): void {
    if (state === null) this.tables.delete(tableKey(floor, island, table))
    else this.tables.set(tableKey(floor, island, table), state)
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
        // the first island was built in front of the viewer: it counts as used, so that with nobody on it the movers carry it away and it does not vanish at once
        if (floor === this.view) this.usedPrev.set(`${floor}:0`, true)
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

  // Every island of the shown floor is handled on its own: when it gains or loses its seated sessions on a live patch, one mover per table brings or takes it. The tables stay in the state a scene keeps until the movers are done.
  private runMovers(sessions: ReadonlyMap<number, SessionView>, mono: number): void {
    const floor = this.view
    const live = !this.still && !this.snap && !this.builds.has(floor)
    const usedBy = new Map<number, number[]>()
    for (const s of sessions.values()) if (s.floor === floor && s.seat !== null) usedBy.set(islandOf(s.seat), [...(usedBy.get(islandOf(s.seat)) ?? []), s.id])
    const waiting = new Set<number>()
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
        if (seated) waiting.add(id)
        if (seated && !this.moverHeld.has(id)) {
          this.moverHeld.add(id)
          if (!this.holds.has(id)) this.hold([id], mono + MOVER_CAP_MS, mono, MOVER_CAP_MS)
        }
        if (!seated && this.moverHeld.has(id)) {
          this.moverHeld.delete(id)
          if (this.holds.has(id)) this.endHold(id)
        }
      }
    })
    // an id that no longer waits (its table is set, its hold is over, the session is gone) is forgotten, so that it can be held again for another scene
    for (const id of [...this.moverHeld]) if (!waiting.has(id) || !sessions.has(id)) this.moverHeld.delete(id)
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
        mover.path = route(mover.pos, standOf(k, t, floor), floor)
      } else {
        mover.phase = 'back'
        mover.path = route(mover.pos, LIFT_POS, floor)
      }
    }
  }

  private startMover(floor: number, k: number, t: number, kind: 'arrive' | 'depart'): void {
    const carrying = kind === 'arrive'
    if (carrying) this.tables.set(tableKey(floor, k, t), 'in')
    this.movers.push({ floor, island: k, table: t, pos: { ...LIFT_IN }, path: route(LIFT_IN, standOf(k, t, floor), floor), kind, phase: 'walk', wait: 0, carrying, lag: t * MOVER_LAG_MS })
  }

  private stepMovers(dtMs: number): void {
    const d = (MOVER_SPEED * dtMs) / 1000
    for (const m of [...this.movers]) {
      if (m.lag !== undefined && m.lag > 0) {
        m.lag -= dtMs
        continue
      }
      if (this.shutIn(m, m.phase === 'back' || m.phase === 'carry')) continue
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
  private dropMovers(): void {
    this.movers = []
    this.usedPrev.clear()
    this.moverHeld.clear()
  }

  private dropScenes(): void {
    for (const id of [...this.moverHeld]) if (this.holds.has(id)) this.endHold(id) // a renumber keeps holds: those that wait for a table do not wait for a scene that is gone
    this.dropMovers()
    for (const key of [...this.tables.keys()]) if (!this.builds.has(Number(key.split(':')[0]))) this.tables.delete(key)
  }

  held(id: number): boolean {
    return this.holds.has(id)
  }

  // A hold that is over: the avatar comes out of the lift and walks to its place, like one that has just arrived.
  private releaseHolds(mono: number): void {
    for (const [id, until] of [...this.holds]) {
      if (!this.actors.has(id)) this.holds.delete(id) // nobody to hold any more
      else if (until <= mono) this.endHold(id)
    }
  }

  private endHold(id: number): void {
    this.holds.delete(id)
    const a = this.actors.get(id)
    if (!a || a.leaving) return
    // out of the lift, to where it was going (its desk, or the place it had been given), subagents too
    if (a.riding === null) {
      a.pos = { ...LIFT_IN }
      a.path = route(LIFT_IN, a.target, a.floor)
    }
    for (const h of this.helpers.values()) {
      if (h.id !== id || h.leaving || h.riding !== null) continue
      h.pos = { ...LIFT_IN }
      h.path = route(LIFT_IN, h.target, h.floor)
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
    // another floor on screen: the builders are done, everybody is where they belong. A pure renumber (settle false) moves nothing: holds and their avatars stay.
    if (settle) for (const id of [...this.holds.keys()]) this.endHold(id)
    this.tables.clear() // a kept table belongs to the floor under its old number: no floor inherits it
    this.view = floor
    this.dropScenes()
    if (!settle) return
    this.settle(floor)
    this.doors.reset(this.liftBusy())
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
    if ('napSpots' in w) {
      // the second seat of a sofa nap follows too (the first one is the spot, moved below)
      for (const sp of (w as Actor).napSpots.slice(1)) {
        const old = spotKey(w.floor, sp)
        if (this.taken.get(old) === w) this.taken.delete(old)
        this.taken.set(spotKey(to, sp), w)
      }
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
    if ('napSpots' in w) this.unnap(w as Actor) // the nap is decided again on the new floor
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
      w.path = route(w.pos, home, w.floor)
      return
    }
    if (w.floor === this.view) {
      if (w.riding === null) {
        w.target = LIFT_POS
        w.path = route(w.pos, LIFT_POS, w.floor)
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
      w.pos = { ...LIFT_IN }
      w.path = route(LIFT_IN, w.home, to)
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

  // A working session needs a spot and none is free: an avatar of the idle life that holds one gives it up (it takes its book and goes on, or leaves the book where it stands).
  private yielded(kind: Place, floor: number): number | null {
    for (const [key, h] of this.taken) {
      const [f, i] = key.split(':').map(Number) as [number, number]
      if (f !== floor || (SPOTS[i] as Spot).kind !== kind || !('idleAway' in h) || !(h as Actor).idleAway) continue
      const a = h as Actor
      this.release(a)
      a.dwell = 0
      a.book = a.act?.variant === 'book'
      a.place = 'desk'
      return i
    }
    return null
  }

  // Send a walker to a place: back to its home, or to the nearest free spot of that kind (none free: it stays, and the next tick tries again).
  private go(w: Walker, want: Place): void {
    if (want === 'desk') {
      if (w.place === 'desk') return
      this.release(w)
      w.place = 'desk'
      w.target = w.home
      w.path = route(w.pos, w.home, w.floor)
      return
    }
    if (w.place === want && w.spot !== null) return
    const i = this.nearestFree(want, w.pos, w.floor) ?? this.yielded(want, w.floor)
    if (i === null) {
      if (w.place === 'meeting') this.go(w, 'desk') // leaving a table with nowhere else to go
      return
    }
    this.release(w)
    this.taken.set(spotKey(w.floor, i), w)
    w.spot = i
    w.place = want
    w.target = (SPOTS[i] as (typeof SPOTS)[number]).at
    w.path = route(w.pos, w.target, w.floor)
  }

  // The place of an act. A book is fetched first: the avatar walks to the shelf place of the plan, takes a book (a short while there), and carries it to the sofa.
  private visitPlace(a: Actor, o: Outcome, mono: number): void {
    if (o.variant === 'book' && !a.book && !(this.snap || this.fetched(a, o.shelf as number, mono))) return
    if (o.variant === 'book') a.book = true
    this.goSpot(a, o.spot as number)
  }

  // True once the book is in hand. A shelf place a working session is reading at is skipped: the book is taken without the stop. One an avatar of the idle life still holds is waited for.
  private fetched(a: Actor, shelf: number, mono: number): boolean {
    const holder = this.taken.get(spotKey(a.floor, shelf))
    if (holder !== undefined && holder !== a) return !('idleAway' in holder && (holder as Actor).idleAway)
    this.goSpot(a, shelf)
    if (a.path.length > 0) return false
    if (a.dwell === 0) a.dwell = mono + BOOK_MS
    if (mono < a.dwell) return false
    a.dwell = 0
    return true
  }

  // True while the book is on its way back to a shelf place; false once it is back (or no place is free: it is put down where it stands).
  private putBack(a: Actor, mono: number): boolean {
    const i = a.place === 'read' && a.spot !== null ? a.spot : this.nearestFree('read', a.pos, a.floor)
    if (i === null) {
      a.book = false
      return false
    }
    this.goSpot(a, i)
    if (a.path.length > 0) return true
    if (a.dwell === 0) a.dwell = mono + BOOK_MS
    if (mono < a.dwell) return true
    a.dwell = 0
    a.book = false
    return false
  }

  // Send a walker to the spot the plan named, on the floor it is on. A spot somebody still holds (the avatar that was there in the last slot is leaving it) is tried again at the next tick.
  private goSpot(w: Walker, idx: number): void {
    const key = spotKey(w.floor, idx)
    const holder = this.taken.get(key)
    if (w.spot === idx && holder === w) return
    if (holder !== undefined && holder !== w) return
    const sp = SPOTS[idx] as Spot
    this.release(w)
    w.hyst = new Hysteresis()
    this.taken.set(key, w)
    if ('dwell' in w) (w as Actor).dwell = 0
    w.spot = idx
    w.place = sp.kind
    w.target = { ...sp.at }
    w.path = route(w.pos, w.target, w.floor)
  }

  // The floor a session's subagents are meant to be on: their own, or the hall while the meeting of the session holds a hall room.
  private meetFloor(s: Pick<SessionView, 'id' | 'floor'>): number {
    const slot = this.meets.get(s.id)
    return slot && slot.floor !== slot.home ? slot.floor : s.floor
  }

  // The floor an avatar of this session is meant to be on: the hall for a meeting held there, else the floor of its act (an idle activity on another floor), else its own.
  // The lift rides, the floor reconciliation, the arrivals and the renumbers all read this one rule.
  private floorWanted(s: Pick<SessionView, 'id' | 'floor'>): number {
    const slot = this.meets.get(s.id)
    if (slot && slot.floor !== slot.home) return slot.floor
    return this.actors.get(s.id)?.act?.floor ?? s.floor
  }

  // At the start of a slot the avatars take the plan of the slot, computed once from the sessions as they are then.
  private syncPlan(sessions: ReadonlyMap<number, SessionView>, wall: number): void {
    const slot = slotOf(wall, this.cfg)
    if (slot === this.slot) return
    this.slot = slot
    const list = [...sessions.values()]
    const held: Held[] = []
    for (const a of this.actors.values()) if (a.nap === 'sofa' && !this.holds.has(a.id)) for (const spot of a.napSpots) held.push({ floor: a.floor, spot })
    const plan = this.planFn({ slot, sessions: freeze(slot, list.filter((s) => !this.holds.has(s.id)), this.cfg), floors: [...new Set([0, ...list.map((s) => s.floor)])], napping: held, cfg: this.cfg })
    const repos = new Map<number, string>()
    for (const [k, f] of floorOfRepos(list)) repos.set(f, k)
    for (const a of this.actors.values()) {
      if (this.holds.has(a.id)) continue // in the lift: desk only, no act
      const o = plan.get(a.id)
      const away = a.idleAway
      a.act = o && o.act !== 'desk' ? o : null
      a.dwell = 0
      if (a.act !== null && a.act.act !== 'stretch') a.idleAway = true
      a.actRepo = a.act && a.act.floor !== 0 ? (repos.get(a.act.floor) ?? null) : null
      // a place of the idle life that is not the one of the new slot is let go now, so two avatars that swap places do not wait for each other
      if (away && a.spot !== null && a.act?.spot !== a.spot) this.release(a)
    }
  }

  // An act holds while its session is idle and not in a meeting: anything else ends it (a meeting frees the place at once).
  // A session that works, waits on a permission or asks the user while its avatar is away from its desk calls it back: it runs.
  private settleActs(sessions: ReadonlyMap<number, SessionView>, mono: number): void {
    for (const a of this.actors.values()) {
      if (this.holds.has(a.id)) continue
      const s = sessions.get(a.id)
      if (a.act && (!s || a.leaving || s.status !== 'idle' || this.meets.has(a.id) || inMeeting(s))) {
        a.act = null
        a.actRepo = null
        if (s && a.idleAway && !a.book && a.spot === null && this.seated(a, s)) a.idleAway = false // dropped before it ever left its desk
      }
      if (s && !a.leaving && a.idleAway && !a.run && a.startle <= mono && (s.status === 'working' || s.status === 'waiting_perm') && !this.meets.has(a.id)) this.hurry(a)
    }
  }

  // A stale session naps. Where is decided once it is on its own floor (a session that went stale while away first walks back), from its seed: at its desk, or lying on the sofa, which takes two seats side by side.
  // The sofa full at that moment means the desk, for the whole period. The seats are held for as long as the session is stale.
  private sleep(a: Actor, s: SessionView): void {
    a.run = false
    a.book = false
    a.dwell = 0
    a.startle = 0
    a.idleAway = false
    if (a.floor !== s.floor || a.riding !== null) return // reconcileFloors rides it home first
    if (a.nap === null && !this.seated(a, s)) {
      this.go(a, 'desk') // away from its desk (the shelf, a place of the idle life): home first, the nap is decided there
      return
    }
    if (a.nap === null) {
      const spots = napOf(a.id, a.floor, (sp) => this.napFree(a, sp))
      a.nap = spots === null ? 'desk' : 'sofa'
      a.napSpots = spots ?? []
    }
    if (a.nap === 'desk') {
      this.go(a, 'desk')
      return
    }
    this.goSpot(a, a.napSpots[0] as number)
    for (const sp of a.napSpots.slice(1)) {
      const h = this.taken.get(spotKey(a.floor, sp))
      if (h !== undefined && h !== a) {
        this.unnap(a) // somebody else holds the second seat: no sofa nap, it sleeps at its desk
        a.nap = 'desk'
        this.go(a, 'desk')
        return
      }
      this.taken.set(spotKey(a.floor, sp), a)
    }
  }

  // A sofa seat is free for a nap when nobody holds it and the plan of the slot has not given it to somebody.
  private napFree(a: Actor, spot: number): boolean {
    const h = this.taken.get(spotKey(a.floor, spot))
    if (h !== undefined && h !== a) return false
    for (const o of this.actors.values()) if (o !== a && o.act !== null && o.act.floor === a.floor && o.act.spot === spot) return false
    return true
  }

  private unnap(a: Actor): void {
    for (const sp of a.napSpots.slice(1)) if (this.taken.get(spotKey(a.floor, sp)) === a) this.taken.delete(spotKey(a.floor, sp))
    a.napSpots = []
    a.nap = null
  }

  // The session is not stale any more: the avatar sits up with a small start, and then goes about its day (running, if its session works: it left its desk).
  private wake(a: Actor, mono: number): void {
    a.idleAway = a.nap === 'sofa'
    if (a.nap === 'sofa') this.release(a)
    this.unnap(a)
    a.startle = mono + STARTLE_MS
  }

  // Back to the desk, running: whatever it held, a book or a place, is let go at once. From another floor the lift ride is the floor reconciliation's.
  private hurry(a: Actor): void {
    a.run = true
    a.idleAway = false
    a.book = false
    a.dwell = 0
    a.hyst = new Hysteresis()
    this.release(a)
    a.place = 'desk'
    a.target = a.home
    a.path = route(a.pos, a.home, a.floor)
  }

  // Sitting at its desk, on the floor of its session: not walking, not on the lift.
  private seated(a: Actor, s: Pick<SessionView, 'floor'>): boolean {
    return a.floor === s.floor && a.riding === null && a.path.length === 0 && same(a.pos, a.home)
  }

  // The floors of the sessions changed: the floor of an act is renumbered with its repo, and an act whose floor is gone is dropped and its avatar sent back to the lift of its own floor.
  private followFloors(list: readonly SessionView[]): void {
    const floors = floorOfRepos(list)
    for (const a of this.actors.values()) {
      const o = a.act
      if (!o || o.floor === 0 || a.actRepo === null) continue
      const f = floors.get(a.actRepo)
      if (f === undefined) {
        a.act = null
        a.actRepo = null
        a.book = false
        if (a.floor === o.floor || a.riding === o.floor) {
          this.release(a)
          a.riding = null
          a.place = 'desk'
          this.arrive(a, a.base)
        }
      } else if (f !== o.floor) {
        a.act = { ...o, floor: f }
        if (a.riding === o.floor) a.riding = f
        else if (a.floor === o.floor) this.renumber(a, f, a.id)
      }
    }
  }

  // A meeting trip changes the wanted floor between two patches, so the walkers are reconciled every tick too: they ride to the hall and back.
  private reconcileFloors(sessions: ReadonlyMap<number, SessionView>): void {
    for (const a of this.actors.values()) {
      const s = sessions.get(a.id)
      if (!s || s.seat === null || a.leaving || this.holds.has(a.id)) continue
      const want = this.floorWanted(s)
      if ((a.riding ?? a.floor) !== want) this.changeFloor(a, want, seatSpots(s.seat).stand, this.snap && a.act !== null && want === a.act.floor)
    }
    for (const h of this.helpers.values()) {
      const s = sessions.get(h.id)
      if (!s || h.leaving || this.holds.has(h.id)) continue
      const want = this.meetFloor(s)
      if ((h.riding ?? h.floor) !== want) this.changeFloor(h, want, h.home)
    }
  }

  // The sessions whose avatar is not on their own floor: id to the floor it is on. An avatar riding the lift is on the floor it left until it comes out, so its desk stays empty on the way back too.
  away(sessions: ReadonlyMap<number, SessionView>): Map<number, number> {
    const out = new Map<number, number>()
    for (const a of this.actors.values()) {
      const s = sessions.get(a.id)
      if (s && !a.leaving && s.seat !== null && a.floor !== s.floor) out.set(a.id, a.floor)
    }
    return out
  }

  // The partner of a chat or a game, once both avatars are at their places on the floor of the act: the pair talks, the game starts.
  // Null while one of them is still walking, and for the one left behind when the other goes (its act is gone): it goes on alone until the end of the slot.
  partnerOf(a: Actor): Actor | null {
    const o = a.act
    if (!o || o.with === undefined || !this.atPlace(a, o)) return null
    const p = this.actors.get(o.with)
    if (!p || p.act === null || p.act.with !== a.id || !this.atPlace(p, p.act)) return null
    return p
  }

  private atPlace(a: Actor, o: Outcome): boolean {
    return !a.leaving && !this.holds.has(a.id) && a.riding === null && a.floor === o.floor && a.spot === o.spot && a.path.length === 0
  }

  // The awake avatars sitting on the sofa of a floor, by id: those who talk to each other.
  sitters(floor: number): number[] {
    const out: number[] = []
    for (const a of this.actors.values()) if (a.place === 'sofa' && a.floor === floor && a.riding === null && !a.leaving && !this.holds.has(a.id) && a.path.length === 0 && a.nap === null && a.spot !== null && this.taken.get(spotKey(a.floor, a.spot)) === a) out.push(a.id)
    return out.sort((x, y) => x - y)
  }

  // The rooms nobody may take: the ones a meeting holds, and the ones somebody still sits in (a meeting that just ended frees its room as soon as each avatar starts walking back to its desk).
  private takenRooms(): Set<string> {
    const used = new Set<string>()
    for (const slot of this.meets.values()) used.add(roomKey(slot.floor, slot.table))
    for (const w of [...this.actors.values(), ...this.helpers.values()]) {
      const sp = w.spot === null ? undefined : SPOTS[w.spot]
      if (w.place === 'meeting' && sp && sp.table !== undefined && !this.holds.has(w.id)) used.add(roomKey(w.floor, sp.table))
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
        return inMeeting(s) && !this.meets.has(s.id) && a !== undefined && !a.leaving && a.riding === null && !this.holds.has(s.id)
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
    w.path = route(w.pos, d.at, w.floor)
  }

  private syncHelpers(sessions: Iterable<SessionView>, instant = false): void {
    const want = new Map<string, { owner: Actor; id: number; agentId: string; type: string; home: GridPt; floor: number; deskFloor: number; repo: string }>()
    for (const s of sessions) {
      const owner = this.actors.get(s.id)
      if (!owner || owner.leaving || s.seat === null) continue
      const homes = seatSpots(s.seat).agents
      s.agents.slice(0, homes.length).forEach((ag, i) => want.set(`${s.id}:${ag.id}`, { owner, id: s.id, agentId: ag.id, type: ag.type, home: homes[i] as GridPt, floor: this.meetFloor(s), deskFloor: s.floor, repo: s.repo }))
    }
    for (const [key, h] of [...this.helpers]) {
      if (want.has(key) || h.leaving) continue
      this.release(h)
      if (this.actors.get(h.id)?.leaving) {
        h.riding = null
        h.leaving = true
        h.place = 'desk'
        h.target = LIFT_POS
        h.path = route(h.pos, LIFT_POS, h.floor)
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
        h.path = route(h.pos, w.home, h.floor)
      } else if (!same(h.home, w.home)) {
        h.home = w.home
        if (h.place === 'desk') {
          h.target = w.home
          h.path = route(h.pos, w.home, h.floor)
        }
      }
    }
  }
}
