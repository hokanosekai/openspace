// The idle life: what an idle session's avatar does, slot after slot. Pure: ids, floors and the wall clock in, outcomes out; nothing here moves.
import { fnv1a } from '../shared/hash'
import { placeGroups } from './spots'

export const SLOT_MS = 90_000 // the plan changes every slot, and holds for all of it
export type Levels = { near: number; floor: number; building: number } // idle time at which each level starts
export const LEVELS: Levels = { near: 2 * 60_000, floor: 10 * 60_000, building: 30 * 60_000 }
export type Config = { slotMs: number; levels: Levels }
export const DEFAULTS: Config = { slotMs: SLOT_MS, levels: LEVELS }

// A debug setting: the idle time of the first level in seconds, every duration scaled by the same ratio (slot 90 s, levels 2, 10, 30 min at the default 120).
export function scaled(nearSec: number): Config {
  const k = (nearSec * 1000) / LEVELS.near
  const r = (ms: number): number => Math.max(1, Math.round(ms * k))
  return { slotMs: r(SLOT_MS), levels: { near: r(LEVELS.near), floor: r(LEVELS.floor), building: r(LEVELS.building) } }
}

export type Level = 'none' | 'near' | 'floor' | 'building'
export function levelOf(idleFor: number, cfg: Config = DEFAULTS): Level {
  if (idleFor >= cfg.levels.building) return 'building'
  if (idleFor >= cfg.levels.floor) return 'floor'
  if (idleFor >= cfg.levels.near) return 'near'
  return 'none'
}

export type Act = 'desk' | 'stretch' | 'coffee' | 'window' | 'sofa' | 'plant' | 'chat' | 'game' | 'bar' | 'arcade'
export type Drawn = Act | 'visit' // a visit is drawn first, and becomes the bar or a sofa once its destination is known
export type Variant = 'magazine' | 'phone' | 'book' | 'pingpong' | 'football'
// floor is the floor of the place (the session's own, or another one for a visit), spot its index in SPOTS (null at the desk), with the partner of a chat or a game, shelf the spot where a book is fetched.
export type Outcome = { act: Act; floor: number; spot: number | null; variant?: Variant; with?: number; shelf?: number }

type Weights = readonly (readonly [Drawn, number])[]
// Each level adds activities to the previous one; every table sums to 100, so a weight is a percentage.
const NEAR: Weights = [['desk', 60], ['stretch', 12], ['coffee', 14], ['window', 14]]
const FLOOR: Weights = [['desk', 35], ['stretch', 5], ['coffee', 8], ['window', 8], ['sofa', 13], ['plant', 8], ['chat', 17], ['arcade', 6]]
const BUILDING: Weights = [['desk', 25], ['stretch', 3], ['coffee', 6], ['window', 7], ['sofa', 10], ['plant', 6], ['chat', 15], ['game', 14], ['visit', 8], ['arcade', 6]]
export const WEIGHTS: Record<Exclude<Level, 'none'>, Weights> = { near: NEAR, floor: FLOOR, building: BUILDING }

// The first draw of a session in a slot, then (attempt above 0) the redraws of a session whose place was full: those are among the solo activities only, and may end at the desk.
export function drawAct(id: number, slot: number, level: Level, attempt = 0): Drawn {
  if (level === 'none') return 'desk'
  const all = WEIGHTS[level]
  const w = attempt === 0 ? all : all.filter(([a]) => a !== 'chat' && a !== 'game')
  const total = w.reduce((n, [, x]) => n + x, 0)
  let r = fnv1a(attempt === 0 ? `${id}:${slot}` : `${id}:${slot}:${attempt}`) % total
  for (const [a, x] of w) {
    if (r < x) return a
    r -= x
  }
  return 'desk'
}

export const slotOf = (wall: number, cfg: Config = DEFAULTS): number => Math.floor(wall / cfg.slotMs)
export const slotStart = (slot: number, cfg: Config = DEFAULTS): number => slot * cfg.slotMs

export type PlanSession = { id: number; floor: number; idleFor: number }
type Idler = { id: number; floor: number; seat: number | null; status: string; idleSince: number | null }

// The input of a slot, frozen at its start: the idle sessions that have an avatar and have been idle since the start of the slot, with their idle time at that moment.
export function freeze(slot: number, sessions: Iterable<Idler>, cfg: Config = DEFAULTS): PlanSession[] {
  const t = slotStart(slot, cfg)
  const out: PlanSession[] = []
  for (const s of sessions) {
    if (s.status !== 'idle' || s.seat === null || s.idleSince === null || s.idleSince > t) continue
    out.push({ id: s.id, floor: s.floor, idleFor: t - s.idleSince })
  }
  return out.sort((a, b) => a.id - b.id)
}

export type Held = { floor: number; spot: number } // a sofa spot a sleeping avatar lies on
export type PlanIn = { slot: number; sessions: readonly PlanSession[]; floors: readonly number[]; napping: readonly Held[]; cfg?: Config }
export type Plan = ReadonlyMap<number, Outcome>

const VARIANTS = ['magazine', 'phone', 'book'] as const
const MAX_ATTEMPTS = 3

// Two by two in id order: the pairs, and the odd one out (the highest id).
export function pairUp(ids: readonly number[]): { pairs: [number, number][]; odd: number | null } {
  const s = [...ids].sort((a, b) => a - b)
  const pairs: [number, number][] = []
  for (let i = 0; i + 1 < s.length; i += 2) pairs.push([s[i] as number, s[i + 1] as number])
  return { pairs, odd: s.length % 2 === 1 ? (s[s.length - 1] as number) : null }
}

// Gives every session its place, from what each of them drew. The order is fixed so the result is: chat pairs per floor, game pairs over the building, then the solo activities, a floor's own sessions before visitors, each by id.
// A session whose place is full redraws among the solo activities (same seed, shifted) and ends at its desk after MAX_ATTEMPTS.
export function place(input: PlanIn, drawn: ReadonlyMap<number, Drawn>): Plan {
  const cfg = input.cfg ?? DEFAULTS
  const out = new Map<number, Outcome>()
  const used = new Set<string>()
  for (const h of input.napping) used.add(`${h.floor}:${h.spot}`)
  const sessions = [...input.sessions].sort((a, b) => a.id - b.id)
  const byId = new Map(sessions.map((s) => [s.id, s]))
  const levelOfS = (s: PlanSession): Level => levelOf(s.idleFor, cfg)
  const free = (floor: number, spot: number): boolean => !used.has(`${floor}:${spot}`)
  const take = (floor: number, spot: number): void => void used.add(`${floor}:${spot}`)
  const deskOf = (s: PlanSession): Outcome => ({ act: 'desk', floor: s.floor, spot: null })
  const fell: { s: PlanSession }[] = []

  // chat: on one floor, the sessions that drew it, two by two
  const chatters = new Map<number, number[]>()
  for (const s of sessions) if (drawn.get(s.id) === 'chat') chatters.set(s.floor, [...(chatters.get(s.floor) ?? []), s.id])
  for (const [floor, ids] of [...chatters].sort((a, b) => a[0] - b[0])) {
    const { pairs, odd } = pairUp(ids)
    const groups = placeGroups('chat', floor)
    pairs.forEach(([a, b], k) => {
      const g = groups[k]
      if (!g || g.length < 2 || !free(floor, g[0] as number) || !free(floor, g[1] as number)) {
        fell.push({ s: byId.get(a) as PlanSession }, { s: byId.get(b) as PlanSession })
        return
      }
      take(floor, g[0] as number)
      take(floor, g[1] as number)
      out.set(a, { act: 'chat', floor, spot: g[0] as number, with: b })
      out.set(b, { act: 'chat', floor, spot: g[1] as number, with: a })
    })
    if (odd !== null) fell.push({ s: byId.get(odd) as PlanSession })
  }

  // game: over the building, the first pair at the ping-pong table, the second at the table football
  const players = sessions.filter((s) => drawn.get(s.id) === 'game').map((s) => s.id)
  const { pairs: duos, odd: oddPlayer } = pairUp(players)
  const tables = [['pingpong', placeGroups('pingpong', 0)[0]], ['football', placeGroups('football', 0)[0]]] as const
  duos.forEach(([a, b], k) => {
    const t = tables[k]
    if (!t || !t[1] || t[1].length < 2 || !free(0, t[1][0] as number) || !free(0, t[1][1] as number)) {
      fell.push({ s: byId.get(a) as PlanSession }, { s: byId.get(b) as PlanSession })
      return
    }
    take(0, t[1][0] as number)
    take(0, t[1][1] as number)
    out.set(a, { act: 'game', floor: 0, spot: t[1][0] as number, variant: t[0], with: b })
    out.set(b, { act: 'game', floor: 0, spot: t[1][1] as number, variant: t[0], with: a })
  })
  if (oddPlayer !== null) fell.push({ s: byId.get(oddPlayer) as PlanSession })

  // the solo activities
  const firstFree = (floor: number, kind: 'coffee' | 'window' | 'plant' | 'bar' | 'arcade'): number | null => {
    for (const g of placeGroups(kind, floor)) if (free(floor, g[0] as number)) return g[0] as number
    return null
  }
  const sofaSeat = (floor: number): { spot: number; seat: number } | null => {
    const gs = placeGroups('sofa', floor)
    for (let k = 0; k < gs.length; k++) if (free(floor, (gs[k] as number[])[0] as number)) return { spot: (gs[k] as number[])[0] as number, seat: k }
    return null
  }
  const sofaOutcome = (s: PlanSession, floor: number): Outcome | null => {
    const seat = sofaSeat(floor)
    if (!seat) return null
    take(floor, seat.spot)
    const variant = VARIANTS[fnv1a(`${s.id}:${input.slot}:variant`) % VARIANTS.length] as (typeof VARIANTS)[number]
    // a book comes from the shelf place of the same number as the seat, so two readers never fight for one
    return { act: 'sofa', floor, spot: seat.spot, variant, ...(variant === 'book' ? { shelf: (placeGroups('shelf', floor)[seat.seat] as number[])[0] as number } : {}) }
  }
  const visitOutcome = (s: PlanSession): Outcome | null => {
    const dest: { floor: number; bar: boolean }[] = []
    if (s.floor !== 0) dest.push({ floor: 0, bar: true })
    for (const f of [...input.floors].sort((a, b) => a - b)) if (f !== 0 && f !== s.floor) dest.push({ floor: f, bar: false })
    if (dest.length === 0) return null
    const start = fnv1a(`${s.id}:${input.slot}:visit`) % dest.length
    for (let i = 0; i < dest.length; i++) {
      const d = dest[(start + i) % dest.length] as { floor: number; bar: boolean }
      if (d.bar) {
        const spot = firstFree(0, 'bar')
        if (spot !== null) {
          take(0, spot)
          return { act: 'bar', floor: 0, spot }
        }
      } else {
        const o = sofaOutcome(s, d.floor)
        if (o) return o
      }
    }
    return null
  }
  const solo = (s: PlanSession, act: Drawn): Outcome | null => {
    switch (act) {
      case 'desk':
        return deskOf(s)
      case 'stretch':
        return { act: 'stretch', floor: s.floor, spot: null }
      case 'coffee':
      case 'window':
      case 'plant': {
        const spot = firstFree(s.floor, act)
        if (spot === null) return null
        take(s.floor, spot)
        return { act, floor: s.floor, spot }
      }
      case 'arcade': {
        // the one cabinet is in the hall: a session of a repo floor rides the lift to play, as for the bar
        const spot = firstFree(0, 'arcade')
        if (spot === null) return null
        take(0, spot)
        return { act, floor: 0, spot }
      }
      case 'sofa':
        return sofaOutcome(s, s.floor)
      case 'visit':
        return visitOutcome(s)
      default:
        return null // chat, game and bar are never drawn alone
    }
  }
  const visits: { s: PlanSession; attempt: number }[] = []
  const resolve = (s: PlanSession, first: Drawn, attempt: number, visitsNow: boolean): void => {
    let act = first
    let n = attempt
    for (;;) {
      if (act === 'visit' && !visitsNow) {
        visits.push({ s, attempt: n })
        return
      }
      const o = solo(s, act)
      if (o) {
        out.set(s.id, o)
        return
      }
      n++
      if (n > MAX_ATTEMPTS) {
        out.set(s.id, deskOf(s))
        return
      }
      act = drawAct(s.id, input.slot, levelOfS(s), n)
    }
  }
  const queue = new Map<number, { s: PlanSession; act: Drawn; attempt: number }>()
  for (const s of sessions) {
    if (out.has(s.id)) continue
    const d = drawn.get(s.id) ?? 'desk'
    if (d === 'chat' || d === 'game') continue // placed above, or fell back below
    queue.set(s.id, { s, act: d, attempt: 0 })
  }
  for (const { s } of fell) queue.set(s.id, { s, act: drawAct(s.id, input.slot, levelOfS(s), 1), attempt: 1 })
  for (const q of [...queue.values()].sort((a, b) => a.s.id - b.s.id)) resolve(q.s, q.act, q.attempt, false)
  for (const v of visits.sort((a, b) => a.s.id - b.s.id)) resolve(v.s, 'visit', v.attempt, true)
  return out
}

export function planSlot(input: PlanIn): Plan {
  const cfg = input.cfg ?? DEFAULTS
  const drawn = new Map<number, Drawn>()
  for (const s of input.sessions) drawn.set(s.id, drawAct(s.id, input.slot, levelOf(s.idleFor, cfg)))
  return place(input, drawn)
}

// A slot's plan is computed once: the same slot and the same frozen input give the same plan object back.
export class Planner {
  private key = ''
  private plan: Plan = new Map()
  at(input: PlanIn): Plan {
    const key = JSON.stringify([input.slot, input.sessions, input.floors, input.napping, input.cfg ?? null])
    if (key !== this.key) {
      this.key = key
      this.plan = planSlot(input)
    }
    return this.plan
  }
}

// Where a stale session naps: its seed decides between its desk (null) and lying on the sofa of its floor, which takes two seats side by side. `free` says whether a sofa spot is free now; a sofa without two free seats means the desk.
export function napOf(id: number, floor: number, free: (spot: number) => boolean): number[] | null {
  const h = fnv1a(`nap:${id}`)
  if (h % 2 === 0) return null
  const seats = placeGroups('sofa', floor).map((g) => g[0] as number)
  const pairs: number[][] = [[seats[0] as number, seats[1] as number], [seats[1] as number, seats[2] as number]]
  const first = Math.floor(h / 2) % 2
  for (let i = 0; i < pairs.length; i++) {
    const p = pairs[(first + i) % 2] as number[]
    if (p.every(free)) return p
  }
  return null
}
